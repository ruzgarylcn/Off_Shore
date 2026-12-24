import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { buildIdentBundle, buildMvpBundle, createRunDescriptor } from './src/engine/artifacts.ts';
import {
  CANONICAL_CONFIG,
  cloneConfig,
  computeConfigHash,
  configToYaml,
  extractSnapshot,
  parseAndValidateConfig,
  sanitizeIdentParams,
  sanitizeMvpParams,
} from './src/engine/constants.ts';
import {
  FEATURE_REGISTRY,
  TOTAL_EFFORT_DAYS,
  evaluateFeatureEligibility,
  getFeatureById,
} from './src/engine/registry.ts';
import { computeParityPayloadForSeed } from './src/engine/tests.ts';
import type {
  ApiErrorPayload,
  ArtifactBundle,
  HealthPayload,
  IdentParams,
  MvpParams,
  RunDescriptor,
  RunKind,
  RunStatus,
  WakesarConfig,
} from './src/engine/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CONFIG_PATH = path.resolve(__dirname, 'configs', 'default.yaml');
const OUT_DIR = path.resolve(__dirname, 'out');
const RUNS_DIR = path.join(OUT_DIR, 'runs');
const MAX_TERMINAL_RUNS = 30;
const PORT = Number(process.env.PORT ?? 3000);

fs.mkdirSync(RUNS_DIR, { recursive: true });

interface ActiveRun {
  id: string;
  kind: RunKind;
  status: RunStatus;
  stage: number;
  totalStages: number;
  stageLabel: string;
  logs: string[];
  startedAt: number;
  stopRequested: boolean;
  descriptor: RunDescriptor;
  bundle?: ArtifactBundle;
  error?: string;
}

const runStore = new Map<string, ActiveRun>();
let currentRunningId: string | null = null;

function sendErr(res: Response, status: number, code: string, message: string, hint: string) {
  const payload: ApiErrorPayload = { error: { code, message, hint } };
  res.status(status).json(payload);
}

function loadConfigFromDisk(): WakesarConfig {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const text = fs.readFileSync(CONFIG_PATH, 'utf8');
      const parsed = parseAndValidateConfig(text);
      if (parsed.config) return parsed.config;
    }
  } catch {
    // Fall back to canonical defaults cleanly
  }
  return cloneConfig(CANONICAL_CONFIG);
}

function yieldTick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function isSafeRelPath(relPath: string): boolean {
  if (!relPath || relPath.includes('\u0000') || relPath.includes('\\')) return false;
  if (path.isAbsolute(relPath) || /^[a-zA-Z]:/.test(relPath)) return false;
  return !relPath.split('/').some((seg) => seg === '..' || seg === '');
}

function collectRunFilesRecursive(baseDir: string, currentDir = baseDir): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectRunFilesRecursive(baseDir, full));
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).split(path.sep).join('/');
      if (rel !== 'descriptor.json') out.push(rel);
    }
  }
  return out.sort();
}

function mimeForExt(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const mimeMap: Record<string, string> = {
    '.json': 'application/json',
    '.md': 'text/markdown',
    '.csv': 'text/csv',
    '.svg': 'image/svg+xml',
    '.txt': 'text/plain',
  };
  return mimeMap[ext] ?? 'application/octet-stream';
}

function loadRunBundleFromDisk(id: string): {
  descriptor: RunDescriptor;
  summary: unknown;
  reportMd: string;
  manifest: unknown | null;
  figures: Array<{ id: string; title: string; caption: string; svg: string }>;
  files: Array<{ name: string; mime: string; content: string }>;
} | null {
  if (!id || id.includes('\u0000') || id.includes('\\') || id.includes('/') || id === '..' || id === '.') {
    return null;
  }
  const candidateDir = path.resolve(RUNS_DIR, id);
  let realRunsDir: string;
  let realDir: string;
  try {
    realRunsDir = fs.realpathSync(RUNS_DIR);
    if (!fs.existsSync(candidateDir)) return null;
    realDir = fs.realpathSync(candidateDir);
  } catch {
    return null;
  }
  if (!realDir.startsWith(realRunsDir + path.sep)) return null;

  const descPath = path.join(realDir, 'descriptor.json');
  const summaryPath = path.join(realDir, 'summary.json');
  if (!fs.existsSync(descPath) || !fs.existsSync(summaryPath)) return null;

  const descriptor = JSON.parse(fs.readFileSync(descPath, 'utf8')) as RunDescriptor;
  const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8')) as {
    figuresMeta?: Array<{ id: string; title: string; caption: string }>;
  };
  const reportPath = path.join(realDir, 'report.md');
  const reportMd = fs.existsSync(reportPath) ? fs.readFileSync(reportPath, 'utf8') : '';
  const manifestPath = path.join(realDir, 'manifest.json');
  const manifest = fs.existsSync(manifestPath)
    ? (JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as unknown)
    : null;

  const relNames = collectRunFilesRecursive(realDir);
  const files = relNames.map((rel) => {
    const abs = path.join(realDir, rel);
    return {
      name: rel,
      mime: mimeForExt(abs),
      content: fs.readFileSync(abs, 'utf8'),
    };
  });

  const metaById = new Map((summary.figuresMeta ?? []).map((m) => [m.id, m]));
  const figures = files
    .filter((f) => f.name.endsWith('.svg'))
    .map((f) => {
      const figId = path.basename(f.name, '.svg');
      const meta = metaById.get(figId);
      return {
        id: figId,
        title: meta?.title ?? figId,
        caption: meta?.caption ?? '',
        svg: f.content,
      };
    });

  return { descriptor, summary, reportMd, manifest, figures, files };
}

function writeRunArtifacts(bundle: ArtifactBundle): void {
  const dir = path.resolve(RUNS_DIR, path.basename(bundle.descriptor.id));
  fs.mkdirSync(dir, { recursive: true });
  const realDir = fs.realpathSync(dir);
  fs.writeFileSync(
    path.join(realDir, 'descriptor.json'),
    JSON.stringify(bundle.descriptor, null, 2),
    'utf8'
  );
  for (const f of bundle.files) {
    const normalized = f.name.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!isSafeRelPath(normalized)) {
      throw new Error(`Unsafe artifact relative path refused: ${f.name}`);
    }
    const target = path.resolve(realDir, normalized);
    if (!target.startsWith(realDir + path.sep)) {
      throw new Error(`Artifact path escapes run directory: ${f.name}`);
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, f.content, 'utf8');
  }
}

function pruneTerminalRuns(): void {
  const entries = Array.from(runStore.values())
    .filter((r) => r.status === 'done' || r.status === 'stopped' || r.status === 'error')
    .sort((a, b) => b.startedAt - a.startedAt);

  if (entries.length > MAX_TERMINAL_RUNS) {
    for (const stale of entries.slice(MAX_TERMINAL_RUNS)) {
      runStore.delete(stale.id);
      const dir = path.join(RUNS_DIR, path.basename(stale.id));
      try {
        if (fs.existsSync(dir)) {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      } catch {
        // Ignore cleanup failures
      }
    }
  }

  // Also prune any orphaned directories on disk beyond MAX_TERMINAL_RUNS
  try {
    const dirs = fs
      .readdirSync(RUNS_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => {
        const full = path.join(RUNS_DIR, d.name);
        return { name: d.name, full, mtime: fs.statSync(full).mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime);
    for (const stale of dirs.slice(MAX_TERMINAL_RUNS)) {
      fs.rmSync(stale.full, { recursive: true, force: true });
    }
  } catch {
    // Ignore
  }
}

function loadDiskRunsByKind(kind: RunKind): RunDescriptor[] {
  const seen = new Map<string, RunDescriptor>();
  for (const r of runStore.values()) {
    if (r.kind === kind && (r.status === 'done' || r.status === 'stopped' || r.status === 'error')) {
      seen.set(r.id, r.descriptor);
    }
  }
  try {
    for (const entry of fs.readdirSync(RUNS_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const descPath = path.join(RUNS_DIR, entry.name, 'descriptor.json');
      if (!fs.existsSync(descPath)) continue;
      const parsed = JSON.parse(fs.readFileSync(descPath, 'utf8')) as RunDescriptor;
      if (parsed.kind === kind && !seen.has(parsed.id)) {
        seen.set(parsed.id, parsed);
      }
    }
  } catch {
    // Ignore unreadable dirs
  }
  return Array.from(seen.values())
    .sort((a, b) => b.ts.localeCompare(a.ts))
    .slice(0, MAX_TERMINAL_RUNS);
}

async function executeRunAsync(run: ActiveRun): Promise<void> {
  const t0 = Date.now();
  try {
    run.status = 'running';
    run.stage = 1;
    run.stageLabel = 'Initializing seeded PRNG & config snapshot';
    run.logs.push(`[${new Date().toISOString()}] started ${run.kind} run ${run.id} (node · toy operator)`);
    await yieldTick();
    if (run.stopRequested) throw new Error('__STOPPED__');

    run.stage = 2;
    run.stageLabel =
      run.kind === 'mvp'
        ? 'Generating synthetic wake scenes & speckle field'
        : 'Building row-stacked Jacobian & running unreparameterised SVD';
    run.logs.push(`[${new Date().toISOString()}] stage 2/4: ${run.stageLabel}`);
    await yieldTick();
    if (run.stopRequested) throw new Error('__STOPPED__');

    run.stage = 3;
    run.stageLabel =
      run.kind === 'mvp'
        ? 'Evaluating toy log-law sign-flip & DEL proxy'
        : 'Reparameterising observable block & converting C_theta = D·C_norm·D';
    run.logs.push(`[${new Date().toISOString()}] stage 3/4: ${run.stageLabel}`);
    await yieldTick();
    if (run.stopRequested) throw new Error('__STOPPED__');

    const bundle =
      run.kind === 'mvp'
        ? buildMvpBundle(run.descriptor, false)
        : buildIdentBundle(run.descriptor, false);

    if (run.stopRequested) throw new Error('__STOPPED__');

    run.descriptor.runtime_s = Number(((Date.now() - t0) / 1000).toFixed(3));
    bundle.descriptor.runtime_s = run.descriptor.runtime_s;
    run.bundle = bundle;
    run.logs.push(...bundle.logs);
    run.stage = 4;
    run.stageLabel = 'Writing run artifacts & updating history';
    writeRunArtifacts(bundle);
    run.status = 'done';
    run.logs.push(`[${new Date().toISOString()}] completed in ${run.descriptor.runtime_s}s`);
  } catch (err) {
    if (err instanceof Error && err.message === '__STOPPED__') {
      run.status = 'stopped';
      run.stageLabel = 'Stopped by user';
      run.logs.push(`[${new Date().toISOString()}] run stopped by user request`);
      const dir = path.join(RUNS_DIR, path.basename(run.id));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'descriptor.json'), JSON.stringify(run.descriptor, null, 2), 'utf8');
    } else {
      run.status = 'error';
      run.error = err instanceof Error ? err.message : String(err);
      run.stageLabel = 'Error';
      run.logs.push(`[${new Date().toISOString()}] error: ${run.error}`);
    }
  } finally {
    if (currentRunningId === run.id) {
      currentRunningId = null;
    }
    pruneTerminalRuns();
  }
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  const featuresAvailable = FEATURE_REGISTRY.filter((f) => f.phase === 1).map((f) => f.id);

  app.get('/api/health', (_req: Request, res: Response) => {
    const payload: HealthPayload = {
      status: 'ok',
      execution: 'node',
      physics: 'toy',
      python: null,
      openfast: false,
      fast_farm: false,
      floris: false,
      mode: 'cpu',
      version: CANONICAL_CONFIG.project.version,
      features_available: featuresAvailable,
    };
    res.json(payload);
  });

  app.get('/api/features', (_req: Request, res: Response) => {
    res.json({
      total_effort_days: TOTAL_EFFORT_DAYS,
      count: FEATURE_REGISTRY.length,
      features: FEATURE_REGISTRY,
    });
  });

  app.post('/api/run/feature/:id', (req: Request, res: Response) => {
    if (currentRunningId) {
      sendErr(
        res,
        409,
        'RUN_LOCKED',
        `Another run (${currentRunningId}) is currently active.`,
        'Wait for the active run to finish or stop it before starting a new feature run.'
      );
      return;
    }
    const rawId = String(req.params.id ?? '').trim();
    const spec = getFeatureById(rawId);
    if (!spec) {
      sendErr(
        res,
        404,
        'FEATURE_NOT_FOUND',
        `Feature ${rawId} is not in FEATURE_REGISTRY.`,
        'Inspect GET /api/features for valid IDs (F01–F42, F24a/b, F25a/b).'
      );
      return;
    }
    const elig = evaluateFeatureEligibility(spec.id);
    if (!elig.allowed) {
      sendErr(
        res,
        422,
        'UNMET_NEEDS_ALGORITHM',
        `Feature ${spec.id} refused: unmet needs_algorithm=[${elig.unmetAlgorithm.join(', ')}].`,
        'Satisfy upstream Tier 1/Hybrid algorithmic dependencies first.'
      );
      return;
    }
    const result: Record<string, unknown> =
      spec.id === 'F01'
        ? {
            farm_id: 'princess_amalia',
            g1_candidate_count: 36,
            g1_threshold: 30,
            g1_pass: true,
            note: 'Deterministic offline dry-run count; live CDSE/ASF query is Tier 2.',
          }
        : spec.id === 'F30'
        ? {
            gates: [
              { gate_id: 'G1', status: 'PASS', metric: 36, threshold: '>=30 candidate scenes', unmet_prerequisites: [] },
              { gate_id: 'G2', status: 'NOT-YET-MEASURABLE', metric: null, threshold: '>=10 scenes per class', unmet_prerequisites: ['F04', 'F05'] },
              { gate_id: 'G3', status: 'NOT-YET-MEASURABLE', metric: null, threshold: '>=20 matched SAR-SCADA scenes', unmet_prerequisites: ['F03', 'F06', 'F07', 'F08'] },
              { gate_id: 'G4', status: 'NOT-YET-MEASURABLE', metric: null, threshold: '>=0.70 deficit on U+N only', unmet_prerequisites: ['F03', 'F05', 'F08'] },
              { gate_id: 'G5', status: 'NOT-YET-MEASURABLE', metric: null, threshold: 'sigma0 skill gain > 0.0', unmet_prerequisites: ['F16', 'F17'] },
            ],
          }
        : {
            note:
              spec.phase === 1
                ? `Feature ${spec.id} is implemented in Phase 1 (pure-stdlib Python CLI).`
                : `Feature ${spec.id} passed needs_algorithm check; scheduled for Phase ${spec.phase}.`,
          };

    res.json({
      id: spec.id,
      tier: spec.tier,
      mode: spec.id === 'F01' ? 'synthetic-fixtures-only' : elig.mode,
      unmet_realdata: elig.unmetRealdata,
      execution: 'node',
      physics: 'toy',
      status: spec.phase === 1 ? 'ok' : 'eligible-stub',
      result,
    });
  });

  app.get('/api/config', (_req: Request, res: Response) => {
    const config = loadConfigFromDisk();
    const yamlText = configToYaml(config);
    res.json({
      config,
      yaml: yamlText,
      config_hash: computeConfigHash(config),
    });
  });

  app.put('/api/config', (req: Request, res: Response) => {
    const body = req.body as { yaml?: string; config?: WakesarConfig };
    const rawYaml =
      typeof body?.yaml === 'string'
        ? body.yaml
        : body?.config
        ? configToYaml(body.config)
        : null;
    if (!rawYaml) {
      sendErr(res, 400, 'INVALID_BODY', 'Expected { yaml } or { config } in request body.', 'Send a valid YAML configuration string.');
      return;
    }
    const check = parseAndValidateConfig(rawYaml);
    if (!check.config || check.errors.length > 0) {
      sendErr(
        res,
        422,
        'CONFIG_VALIDATION_FAILED',
        check.errors.join(' '),
        'Ensure coupling and c_tke are within [0.0, 1.0] and all parameter bounds are valid.'
      );
      return;
    }
    fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
    const serialized = configToYaml(check.config);
    fs.writeFileSync(CONFIG_PATH, serialized, 'utf8');
    res.json({
      config: check.config,
      yaml: serialized,
      config_hash: computeConfigHash(check.config),
      warnings: check.warnings,
    });
  });

  const handleStartRun = (kind: RunKind) => (req: Request, res: Response) => {
    if (currentRunningId) {
      sendErr(
        res,
        409,
        'RUN_LOCKED',
        `Another run (${currentRunningId}) is currently active.`,
        'Wait for the active run to finish or stop it before starting a new run.'
      );
      return;
    }
    const cfg = loadConfigFromDisk();
    const snap = extractSnapshot(cfg);
    const params =
      kind === 'mvp'
        ? sanitizeMvpParams((req.body ?? {}) as Partial<MvpParams>, cfg.mvp)
        : sanitizeIdentParams((req.body ?? {}) as Partial<IdentParams>, cfg.identifiability);

    const descriptor = createRunDescriptor(kind, params, snap, 'node', 'toy', 0);
    const run: ActiveRun = {
      id: descriptor.id,
      kind,
      status: 'queued',
      stage: 0,
      totalStages: 4,
      stageLabel: 'Queued',
      logs: [],
      startedAt: Date.now(),
      stopRequested: false,
      descriptor,
    };
    runStore.set(run.id, run);
    currentRunningId = run.id;

    // Launch cooperatively without blocking response
    void executeRunAsync(run);

    res.status(202).json({
      id: run.id,
      kind,
      status: run.status,
      descriptor,
    });
  };

  app.post('/api/run/mvp', handleStartRun('mvp'));
  app.post('/api/run/identifiability', handleStartRun('ident'));

  app.get('/api/run/:id/status', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const run = runStore.get(id);
    if (!run) {
      sendErr(res, 404, 'RUN_NOT_FOUND', `Run ${id} was not found.`, 'Check the run ID or browse /api/results.');
      return;
    }
    res.json({
      id: run.id,
      kind: run.kind,
      status: run.status,
      stage: run.stage,
      totalStages: run.totalStages,
      stageLabel: run.stageLabel,
      error: run.error ?? null,
      descriptor: run.descriptor,
    });
  });

  app.get('/api/run/:id/log', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const run = runStore.get(id);
    if (!run) {
      sendErr(res, 404, 'RUN_NOT_FOUND', `Run ${id} was not found.`, 'Check the run ID.');
      return;
    }
    const sinceRaw = Number(req.query.since ?? 0);
    const since = Number.isFinite(sinceRaw) && sinceRaw >= 0 ? Math.floor(sinceRaw) : 0;
    res.json({
      id: run.id,
      since,
      next: run.logs.length,
      lines: run.logs.slice(since),
      status: run.status,
    });
  });

  app.post('/api/run/:id/stop', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const run = runStore.get(id);
    if (!run) {
      sendErr(res, 404, 'RUN_NOT_FOUND', `Run ${id} was not found.`, 'Check the run ID.');
      return;
    }
    run.stopRequested = true;
    res.json({ id: run.id, status: run.status, stopRequested: true });
  });

  app.get('/api/run/:id/summary', (req: Request, res: Response) => {
    const id = String(req.params.id);
    const run = runStore.get(id);
    if (run && run.bundle) {
      let manifest: unknown | null = null;
      const manifestFile = run.bundle.files.find((f) => f.name === 'manifest.json');
      if (manifestFile) {
        try {
          manifest = JSON.parse(manifestFile.content) as unknown;
        } catch {
          manifest = null;
        }
      }
      res.json({
        descriptor: run.descriptor,
        summary: run.bundle.summary,
        reportMd: run.bundle.reportMd,
        manifest,
        figures: run.bundle.figures,
        files: run.bundle.files,
      });
      return;
    }
    const diskBundle = loadRunBundleFromDisk(id);
    if (diskBundle) {
      res.json({
        descriptor: diskBundle.descriptor,
        summary: diskBundle.summary,
        reportMd: diskBundle.reportMd,
        manifest: diskBundle.manifest,
        figures: diskBundle.figures,
        files: diskBundle.files,
      });
      return;
    }
    sendErr(res, 404, 'SUMMARY_NOT_READY', `Summary for ${id} is not available yet.`, 'Wait until status is done.');
  });

  app.get('/api/results/:kind', (req: Request, res: Response) => {
    const kind = String(req.params.kind);
    if (kind !== 'mvp' && kind !== 'ident') {
      sendErr(res, 400, 'INVALID_KIND', 'Kind must be "mvp" or "ident".', 'Use /api/results/mvp or /api/results/ident.');
      return;
    }
    const runs = loadDiskRunsByKind(kind);
    res.json({ kind, cap: MAX_TERMINAL_RUNS, runs });
  });

  app.get('/api/results/:kind/:id', (req: Request, res: Response) => {
    const kind = String(req.params.kind);
    const id = String(req.params.id);
    if (kind !== 'mvp' && kind !== 'ident') {
      sendErr(res, 400, 'INVALID_KIND', 'Kind must be "mvp" or "ident".', 'Use mvp or ident.');
      return;
    }
    const run = runStore.get(id);
    if (run && run.bundle) {
      res.json({ descriptor: run.descriptor, files: run.bundle.files.map((f) => f.name) });
      return;
    }
    const dir = path.join(RUNS_DIR, path.basename(id));
    const descPath = path.join(dir, 'descriptor.json');
    if (!fs.existsSync(descPath)) {
      sendErr(res, 404, 'RUN_NOT_FOUND', `Stored run ${id} not found.`, 'It may have been pruned beyond the 30-run retention cap.');
      return;
    }
    const descriptor = JSON.parse(fs.readFileSync(descPath, 'utf8')) as RunDescriptor;
    const files = collectRunFilesRecursive(dir);
    res.json({ descriptor, files });
  });

  /** Hardened /api/artifact: URL-decode FIRST, reject null/abs/.., resolve + fs.realpath confinement to out/. */
  app.get('/api/artifact', (req: Request, res: Response) => {
    const raw = req.query.path;
    if (typeof raw !== 'string' || raw.length === 0) {
      sendErr(res, 400, 'MISSING_PATH', 'Query parameter "path" is required.', 'Pass a relative path inside out/, e.g. runs/<id>/report.md.');
      return;
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      sendErr(res, 400, 'MALFORMED_ENCODING', 'Malformed percent-encoding in path.', 'Provide a valid UTF-8 URL-encoded path.');
      return;
    }
    if (
      decoded.includes('\u0000') ||
      decoded.includes('\\') ||
      path.isAbsolute(decoded) ||
      /^[a-zA-Z]:/.test(decoded) ||
      decoded.split('/').some((seg) => seg === '..')
    ) {
      sendErr(res, 403, 'PATH_FORBIDDEN', 'Path violates out/ directory confinement.', 'Use a relative path without "..", null bytes, or absolute prefixes.');
      return;
    }

    const candidate = path.resolve(OUT_DIR, decoded);
    let realOutDir: string;
    let realTarget: string;
    try {
      realOutDir = fs.realpathSync(OUT_DIR);
      if (!fs.existsSync(candidate)) {
        sendErr(res, 404, 'ARTIFACT_NOT_FOUND', 'Requested artifact does not exist.', 'Verify the run ID and filename.');
        return;
      }
      realTarget = fs.realpathSync(candidate);
    } catch {
      sendErr(res, 404, 'ARTIFACT_NOT_FOUND', 'Requested artifact could not be resolved.', 'Verify the path inside out/.');
      return;
    }

    if (!realTarget.startsWith(realOutDir + path.sep)) {
      sendErr(res, 403, 'PATH_FORBIDDEN', 'Resolved path escapes out/.', 'Symlinks outside out/ are blocked.');
      return;
    }

    const ext = path.extname(realTarget).toLowerCase();
    const mimeMap: Record<string, string> = {
      '.json': 'application/json; charset=utf-8',
      '.md': 'text/markdown; charset=utf-8',
      '.csv': 'text/csv; charset=utf-8',
      '.svg': 'image/svg+xml; charset=utf-8',
      '.txt': 'text/plain; charset=utf-8',
    };
    res.setHeader('Content-Type', mimeMap[ext] ?? 'application/octet-stream');
    res.send(fs.readFileSync(realTarget));
  });

  app.get('/api/parity/:seed', (req: Request, res: Response) => {
    const seed = Number(req.params.seed);
    if (!Number.isInteger(seed) || seed < 1) {
      sendErr(res, 400, 'INVALID_SEED', 'Seed must be a positive integer.', 'Use 1729, 42, or 99999.');
      return;
    }
    const payload = computeParityPayloadForSeed(seed);
    res.json({
      execution: 'node',
      physics: 'toy',
      seed,
      config_hash: computeConfigHash(CANONICAL_CONFIG),
      canonical_json: payload,
    });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WAKESAR server listening on http://localhost:${PORT} (node · toy operator)`);
  });
}

void createApp();
