import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Moon, Sun, Undo2, X } from 'lucide-react';
import { ConfigTab } from './components/ConfigTab.tsx';
import { IdentifiabilityTab } from './components/IdentifiabilityTab.tsx';
import { MvpRunTab } from './components/MvpRunTab.tsx';
import { ResearchPackTab } from './components/ResearchPackTab.tsx';
import { ResultsTab } from './components/ResultsTab.tsx';
import { SvgLightbox } from './components/SvgLightbox.tsx';
import {
  buildIdentBundle,
  buildMvpBundle,
  createRunDescriptor,
} from './engine/artifacts.ts';
import {
  computeConfigHash,
  extractSnapshot,
  sanitizeIdentParams,
  sanitizeMvpParams,
} from './engine/constants.ts';
import {
  SYNTHETIC_BANNER,
  formatEngineLabel,
  type ArtifactBundle,
  type HealthPayload,
  type IdentParams,
  type MvpParams,
  type RunDescriptor,
  type RunKind,
  type SvgFigure,
  type WakesarConfig,
} from './engine/types.ts';
import { fetchServerResults, probeHealth } from './lib/api.ts';
import {
  applyTheme,
  loadApiBase,
  loadLocalConfig,
  loadLocalRuns,
  readTheme,
  saveApiBase,
  saveLocalConfig,
  saveLocalRuns,
} from './lib/storage.ts';

type TabId = 'mvp' | 'ident' | 'results' | 'config' | 'pack';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'mvp', label: 'MVP run' },
  { id: 'ident', label: 'Identifiability' },
  { id: 'results', label: 'Results' },
  { id: 'config', label: 'Config' },
  { id: 'pack', label: 'Research pack' },
];

const MVP_STAGES = [
  'Building stability-binned synthetic grid',
  'Evaluating 7-parameter toy operator & TKE branch',
  'Sampling multi-look speckle & residuals',
  'Computing toy yaw-steering DEL proxy',
  'Rendering SVG figures & report.md',
];

const IDENT_STAGES = [
  'Stacking pixel-normalized scene Jacobians',
  'Computing unreparameterised SVD & sigmaRatio',
  'Reparameterising onto d_surf = c_tke − coupling',
  'Inverting normal equations & scaling D·C_norm·D',
  'Checking waterbed pairs & rendering SVGs',
];

export function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => readTheme());
  const [activeTab, setActiveTab] = useState<TabId>('mvp');
  const [apiBase, setApiBase] = useState<string>(() => loadApiBase());
  const [healthState, setHealthState] = useState<'checking' | 'online' | 'offline'>('checking');
  const [health, setHealth] = useState<HealthPayload | null>(null);

  const [config, setConfig] = useState<WakesarConfig>(() => loadLocalConfig());
  const [mvpParams, setMvpParams] = useState<MvpParams>(() => ({ ...loadLocalConfig().mvp }));
  const [identParams, setIdentParams] = useState<IdentParams>(() => ({ ...loadLocalConfig().identifiability }));

  const [localRuns, setLocalRuns] = useState<RunDescriptor[]>(() => loadLocalRuns());
  const [serverRuns, setServerRuns] = useState<RunDescriptor[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);

  const [mvpBundle, setMvpBundle] = useState<ArtifactBundle | null>(null);
  const [identBundle, setIdentBundle] = useState<ArtifactBundle | null>(null);

  // Global cross-engine single-run lock spanning BOTH node and browser runs
  const [activeRunKind, setActiveRunKind] = useState<RunKind | null>(null);
  const [mvpProgress, setMvpProgress] = useState({ stage: 0, label: '', logs: [] as string[] });
  const [identProgress, setIdentProgress] = useState({ stage: 0, label: '', logs: [] as string[] });

  const [lightboxFig, setLightboxFig] = useState<SvgFigure | null>(null);
  const [toast, setToast] = useState<{ message: string; undoRun?: RunDescriptor } | null>(null);

  const cancelRef = useRef(false);
  const serverRunIdRef = useRef<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const currentConfigHash = useMemo(() => computeConfigHash(config), [config]);

  const showToast = useCallback((message: string, undoRun?: RunDescriptor) => {
    setToast({ message, undoRun });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 5000);
  }, []);

  const refreshServerRuns = useCallback(async (base: string) => {
    const [mvps, idents] = await Promise.all([
      fetchServerResults(base, 'mvp'),
      fetchServerResults(base, 'ident'),
    ]);
    const merged = [...mvps, ...idents].sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 30);
    setServerRuns(merged);
  }, []);

  const runHealthProbe = useCallback(
    async (base: string) => {
      setHealthState('checking');
      const payload = await probeHealth(base, 1600);
      if (payload) {
        setHealth(payload);
        setHealthState('online');
        void refreshServerRuns(base);
      } else {
        setHealth(null);
        setHealthState('offline');
        setServerRuns([]);
      }
    },
    [refreshServerRuns]
  );

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    void runHealthProbe(apiBase);
    return () => {
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [apiBase, runHealthProbe]);

  const recordRun = useCallback((desc: RunDescriptor) => {
    setLocalRuns((prev) => {
      const next = saveLocalRuns([desc, ...prev.filter((r) => r.id !== desc.id)]);
      return next;
    });
    setSelectedRunId(desc.id);
  }, []);

  const setProgress = useCallback(
    (kind: RunKind, stage: number, label: string, logLine?: string) => {
      const updater = (prev: { stage: number; label: string; logs: string[] }) => ({
        stage,
        label,
        logs: logLine ? [...prev.logs, logLine] : prev.logs,
      });
      if (kind === 'mvp') setMvpProgress(updater);
      else setIdentProgress(updater);
    },
    []
  );

  const resetProgress = useCallback((kind: RunKind, firstLog: string) => {
    const state = { stage: 0, label: 'Starting…', logs: [firstLog] };
    if (kind === 'mvp') setMvpProgress(state);
    else setIdentProgress(state);
  }, []);

  const stopActiveRun = useCallback(async () => {
    if (!activeRunKind) return;
    cancelRef.current = true;
    const kind = activeRunKind;
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    const srvId = serverRunIdRef.current;
    if (srvId && healthState === 'online') {
      serverRunIdRef.current = null;
      try {
        await fetch(`${apiBase}/api/run/${encodeURIComponent(srvId)}/stop`, { method: 'POST' });
      } catch {
        // Ignore network error on stop
      }
    }
    setProgress(kind, 0, 'Stopped by user', `[stop] Run cancelled by user.`);
    setActiveRunKind(null);
  }, [activeRunKind, apiBase, healthState, setProgress]);

  const runBrowserFallback = useCallback(
    async (kind: RunKind, params: MvpParams | IdentParams) => {
      const stages = kind === 'mvp' ? MVP_STAGES : IDENT_STAGES;
      const snap = extractSnapshot(config);
      const t0 = performance.now();
      resetProgress(kind, `[browser · toy] Starting ${kind} run (seed=${params.seed})`);

      for (let i = 0; i < stages.length; i++) {
        if (cancelRef.current) return;
        setProgress(kind, i + 1, stages[i], `[stage ${i + 1}/${stages.length}] ${stages[i]}`);
        await new Promise((r) => window.setTimeout(r, 90));
      }
      if (cancelRef.current) return;

      const elapsed = Number(((performance.now() - t0) / 1000).toFixed(3));
      const desc = createRunDescriptor(kind, params, snap, 'browser', 'toy', elapsed);
      const bundle = kind === 'mvp' ? buildMvpBundle(desc, false) : buildIdentBundle(desc, false);
      if (kind === 'mvp') setMvpBundle(bundle);
      else setIdentBundle(bundle);
      recordRun(bundle.descriptor);
      setProgress(kind, stages.length, `Done (${elapsed.toFixed(2)}s)`, `[done] ${desc.id} (${elapsed.toFixed(2)}s)`);
      setActiveRunKind(null);
    },
    [config, recordRun, resetProgress, setProgress]
  );

  const startRun = useCallback(
    async (kind: RunKind) => {
      if (activeRunKind) return;
      cancelRef.current = false;
      setActiveRunKind(kind);

      const cleanParams =
        kind === 'mvp'
          ? sanitizeMvpParams(mvpParams, config.mvp)
          : sanitizeIdentParams(identParams, config.identifiability);

      if (healthState === 'online' && health) {
        const endpoint = kind === 'mvp' ? '/api/run/mvp' : '/api/run/identifiability';
        resetProgress(kind, `[${health.execution} · ${health.physics}] Submitting ${kind} run…`);
        try {
          const res = await fetch(`${apiBase}${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ params: cleanParams, snapshot: extractSnapshot(config) }),
          });
          if (res.status === 409) {
            const err = await res.json();
            showToast(err?.error?.message ?? 'Another run is already active on the server.');
            setActiveRunKind(null);
            return;
          }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = (await res.json()) as { id: string };
          serverRunIdRef.current = data.id;

          let logCursor = 0;
          const totalStages = kind === 'mvp' ? MVP_STAGES.length : IDENT_STAGES.length;
          pollTimerRef.current = window.setInterval(async () => {
            if (cancelRef.current || !serverRunIdRef.current) return;
            try {
              const [stRes, lgRes] = await Promise.all([
                fetch(`${apiBase}/api/run/${encodeURIComponent(data.id)}/status`, { cache: 'no-store' }),
                fetch(`${apiBase}/api/run/${encodeURIComponent(data.id)}/log?since=${logCursor}`, {
                  cache: 'no-store',
                }),
              ]);
              if (lgRes.ok) {
                const lg = (await lgRes.json()) as { lines?: string[]; next?: number };
                if (Array.isArray(lg.lines) && lg.lines.length > 0) {
                  for (const line of lg.lines) {
                    setProgress(kind, 0, 'Running…', line);
                  }
                  logCursor = lg.next ?? logCursor + lg.lines.length;
                }
              }
              if (stRes.ok) {
                const st = (await stRes.json()) as {
                  status: string;
                  stage?: number;
                  total?: number;
                  stageLabel?: string;
                };
                if (typeof st.stage === 'number') {
                  if (kind === 'mvp') {
                    setMvpProgress((p) => ({
                      ...p,
                      stage: st.stage ?? p.stage,
                      label: st.stageLabel ?? p.label,
                    }));
                  } else {
                    setIdentProgress((p) => ({
                      ...p,
                      stage: st.stage ?? p.stage,
                      label: st.stageLabel ?? p.label,
                    }));
                  }
                }
                if (st.status === 'done' || st.status === 'stopped' || st.status === 'error') {
                  if (pollTimerRef.current) {
                    window.clearInterval(pollTimerRef.current);
                    pollTimerRef.current = null;
                  }
                  serverRunIdRef.current = null;
                  if (st.status === 'done') {
                    const sumRes = await fetch(`${apiBase}/api/run/${encodeURIComponent(data.id)}/summary`, {
                      cache: 'no-store',
                    });
                    if (sumRes.ok) {
                      const payload = (await sumRes.json()) as { descriptor: RunDescriptor };
                      const desc = payload.descriptor;
                      const bundle =
                        kind === 'mvp' ? buildMvpBundle(desc, false) : buildIdentBundle(desc, false);
                      if (kind === 'mvp') setMvpBundle(bundle);
                      else setIdentBundle(bundle);
                      recordRun(desc);
                      setProgress(
                        kind,
                        st.total ?? totalStages,
                        `Done (${desc.runtime_s.toFixed(2)}s)`,
                        `[done] ${desc.id}`
                      );
                    }
                    void refreshServerRuns(apiBase);
                  } else {
                    setProgress(kind, 0, st.status, `[${st.status}] Run ended with status: ${st.status}`);
                  }
                  setActiveRunKind(null);
                }
              }
            } catch {
              // Keep polling briefly until user stops or server recovers
            }
          }, 200);
          return;
        } catch {
          showToast('Server unreachable — falling back to browser · toy operator.');
          setHealthState('offline');
          setHealth(null);
        }
      }

      await runBrowserFallback(kind, cleanParams);
    },
    [
      activeRunKind,
      apiBase,
      config,
      health,
      healthState,
      identParams,
      mvpParams,
      recordRun,
      refreshServerRuns,
      resetProgress,
      runBrowserFallback,
      setProgress,
      showToast,
    ]
  );

  const handleDeleteLocalRun = (run: RunDescriptor) => {
    setLocalRuns((prev) => saveLocalRuns(prev.filter((r) => r.id !== run.id)));
    showToast(`Deleted local descriptor ${run.id}`, run);
  };

  const handleUndoDelete = () => {
    if (!toast?.undoRun) return;
    const restored = toast.undoRun;
    setLocalRuns((prev) => saveLocalRuns([restored, ...prev.filter((r) => r.id !== restored.id)]));
    setSelectedRunId(restored.id);
    setToast(null);
  };

  const handleSaveConfig = (next: WakesarConfig) => {
    setConfig(next);
    saveLocalConfig(next);
  };

  const handleApplyToForms = (next: WakesarConfig) => {
    setMvpParams({ ...next.mvp });
    setIdentParams({ ...next.identifiability });
    showToast('Applied Config defaults to MVP run and Identifiability forms.');
  };

  // Global keyboard shortcuts: Ctrl/Cmd+Enter, Esc, Arrow keys
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (activeTab === 'mvp' && !activeRunKind) {
          e.preventDefault();
          void startRun('mvp');
        } else if (activeTab === 'ident' && !activeRunKind) {
          e.preventDefault();
          void startRun('ident');
        }
        return;
      }
      if (e.key === 'Escape') {
        if (lightboxFig) {
          setLightboxFig(null);
          return;
        }
        if (activeRunKind) {
          e.preventDefault();
          void stopActiveRun();
        }
        return;
      }
      if (!inField && !lightboxFig && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        const idx = TABS.findIndex((t) => t.id === activeTab);
        const nextIdx =
          e.key === 'ArrowRight' ? (idx + 1) % TABS.length : (idx - 1 + TABS.length) % TABS.length;
        setActiveTab(TABS[nextIdx].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeRunKind, activeTab, lightboxFig, startRun, stopActiveRun]);

  const executionBadgeText =
    healthState === 'checking'
      ? 'checking…'
      : healthState === 'online' && health
      ? formatEngineLabel(health.execution, health.physics)
      : formatEngineLabel('browser', 'toy');

  const executionTooltip =
    healthState === 'online' && health
      ? `execution: ${health.execution}\nphysics: ${health.physics}\npython: ${String(health.python)}\nopenfast: ${String(health.openfast)}\nfast_farm: ${String(health.fast_farm)}\nfloris: ${String(health.floris)}`
      : 'execution: browser\nphysics: toy\npython: null\nopenfast: false\nfast_farm: false\nfloris: false';

  const showSyntheticBanner = activeTab === 'mvp' || activeTab === 'ident';

  return (
    <div className="min-h-screen bg-paper text-ink flex flex-col">
      {/* Single-Row Top Bar */}
      <header className="sticky top-0 z-30 border-b border-line bg-surface">
        <div className="max-w-[1400px] mx-auto px-5 h-14 flex items-center justify-between gap-6 overflow-x-auto">
          <div className="flex items-center gap-8 min-w-0 shrink-0">
            <span className="font-mono text-[15px] font-semibold tracking-tight text-ink whitespace-nowrap">
              Off Shore
            </span>
            <nav className="flex items-center gap-5" aria-label="Primary workbench tabs">
              {TABS.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`relative h-14 inline-flex items-center text-[13px] whitespace-nowrap transition-colors ${
                      active
                        ? 'text-ink font-semibold'
                        : 'text-ink-muted hover:text-ink font-medium'
                    }`}
                  >
                    {tab.label}
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 left-0 right-0 h-[2px] bg-slate-accent"
                      />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span
              title={executionTooltip}
              className="hidden sm:inline font-mono text-[11px] text-ink-muted whitespace-nowrap"
            >
              {executionBadgeText}
            </span>
            <span
              title={executionTooltip}
              className="font-mono text-[11px] px-2 py-0.5 rounded-[4px] border border-clay/40 bg-clay/10 text-clay font-medium whitespace-nowrap"
            >
              physics: toy
            </span>
            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              className="p-2 rounded-[4px] border border-line bg-paper text-ink-muted hover:text-ink hover:bg-surface-2 transition-colors"
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} theme`}
              title={`Theme: ${theme}`}
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {showSyntheticBanner && (
          <div className="border-t border-line bg-surface-2/80 px-5 py-1.5 text-center text-[11px] text-ink-muted">
            {SYNTHETIC_BANNER}
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto px-5 py-6">
        {activeTab === 'mvp' && (
          <MvpRunTab
            config={config}
            params={mvpParams}
            onChangeParams={setMvpParams}
            running={activeRunKind === 'mvp'}
            runningElsewhere={activeRunKind === 'ident'}
            stage={mvpProgress.stage}
            totalStages={MVP_STAGES.length}
            stageLabel={mvpProgress.label}
            logs={mvpProgress.logs}
            bundle={mvpBundle}
            onStart={() => void startRun('mvp')}
            onStop={() => void stopActiveRun()}
            onOpenFigure={setLightboxFig}
          />
        )}

        {activeTab === 'ident' && (
          <IdentifiabilityTab
            params={identParams}
            onChangeParams={setIdentParams}
            running={activeRunKind === 'ident'}
            runningElsewhere={activeRunKind === 'mvp'}
            stage={identProgress.stage}
            totalStages={IDENT_STAGES.length}
            stageLabel={identProgress.label}
            logs={identProgress.logs}
            bundle={identBundle}
            onStart={() => void startRun('ident')}
            onStop={() => void stopActiveRun()}
            onOpenFigure={setLightboxFig}
          />
        )}

        {activeTab === 'results' && (
          <ResultsTab
            localRuns={localRuns}
            serverRuns={serverRuns}
            online={healthState === 'online'}
            currentConfigHash={currentConfigHash}
            selectedRunId={selectedRunId}
            onSelectRun={setSelectedRunId}
            onDeleteRun={handleDeleteLocalRun}
            onOpenFigure={setLightboxFig}
          />
        )}

        {activeTab === 'config' && (
          <ConfigTab
            config={config}
            online={healthState === 'online'}
            apiBase={apiBase}
            onSaveConfig={handleSaveConfig}
            onApplyToForms={handleApplyToForms}
          />
        )}

        {activeTab === 'pack' && (
          <ResearchPackTab
            apiBase={apiBase}
            online={healthState === 'online'}
            onSaveApiBase={(next) => {
              setApiBase(next);
              saveApiBase(next);
            }}
            onReprobeHealth={(base) => void runHealthProbe(base)}
          />
        )}
      </main>

      {/* Toast with Undo */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-40 flex items-center gap-3 px-3.5 py-2.5 border border-line rounded-[6px] bg-surface text-xs text-ink"
        >
          <span>{toast.message}</span>
          {toast.undoRun && (
            <button
              type="button"
              onClick={handleUndoDelete}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium border border-line rounded-[4px] bg-paper hover:bg-surface-2 text-slate-accent"
            >
              <Undo2 className="w-3 h-3" /> Undo
            </button>
          )}
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-ink-muted hover:text-ink"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <SvgLightbox figure={lightboxFig} onClose={() => setLightboxFig(null)} />
    </div>
  );
}

export default App;
