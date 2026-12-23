import { zipSync, strToU8 } from 'fflate';
import { PARITY_SEEDS, computeParityPayloadForSeed } from '../engine/tests.ts';
import { buildPythonRepoFiles } from '../repo/pythonRepo.ts';
import type { HealthPayload, RunDescriptor, RunKind, WakesarConfig } from '../engine/types.ts';

function isLocalFileWithoutApi(apiBase: string): boolean {
  return (
    !apiBase &&
    typeof window !== 'undefined' &&
    window.location?.protocol === 'file:'
  );
}

export async function probeHealth(apiBase: string, timeoutMs = 1600): Promise<HealthPayload | null> {
  if (isLocalFileWithoutApi(apiBase)) {
    return null;
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `${apiBase}/api/health`;
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as HealthPayload;
    if (data && data.status === 'ok' && (data.execution === 'node' || data.execution === 'python')) {
      return data;
    }
    return null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function fetchServerResults(apiBase: string, kind: RunKind): Promise<RunDescriptor[]> {
  try {
    const res = await fetch(`${apiBase}/api/results/${kind}`, { cache: 'no-store' });
    if (!res.ok) return [];
    const data = (await res.json()) as { runs?: RunDescriptor[] };
    return Array.isArray(data.runs) ? data.runs : [];
  } catch {
    return [];
  }
}

export async function putServerConfig(
  apiBase: string,
  yamlText: string
): Promise<{ ok: boolean; config?: WakesarConfig; error?: string; warnings?: string[] }> {
  try {
    const res = await fetch(`${apiBase}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ yaml: yamlText }),
    });
    const data = await res.json();
    if (!res.ok) {
      return { ok: false, error: data?.error?.message ?? 'Config update failed.' };
    }
    return { ok: true, config: data.config, warnings: data.warnings ?? [] };
  } catch {
    return { ok: false, error: 'Server unreachable — saved locally only.' };
  }
}

export interface ParityCheckSeedResult {
  seed: number;
  browserHashLen: number;
  nodeAvailable: boolean;
  match: boolean;
  detail: string;
}

export async function runParityCheckT14a(apiBase: string): Promise<ParityCheckSeedResult[]> {
  const results: ParityCheckSeedResult[] = [];
  const skipServer = isLocalFileWithoutApi(apiBase);
  for (const seed of PARITY_SEEDS) {
    const browserJson = computeParityPayloadForSeed(seed);
    if (skipServer) {
      const repeat = computeParityPayloadForSeed(seed);
      const match = repeat === browserJson;
      results.push({
        seed,
        browserHashLen: browserJson.length,
        nodeAvailable: false,
        match,
        detail: `Offline HTML mode (no server); browser self-repeatability ${match ? 'byte-identical' : 'failed'} (${browserJson.length} B)`,
      });
      continue;
    }
    try {
      const res = await fetch(`${apiBase}/api/parity/${seed}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = (await res.json()) as { canonical_json: string };
      const match = data.canonical_json === browserJson;
      results.push({
        seed,
        browserHashLen: browserJson.length,
        nodeAvailable: true,
        match,
        detail: match
          ? `Byte-identical (${browserJson.length} UTF-8 bytes)`
          : `Mismatch (browser=${browserJson.length}B, node=${data.canonical_json.length}B)`,
      });
    } catch {
      const repeat = computeParityPayloadForSeed(seed);
      const match = repeat === browserJson;
      results.push({
        seed,
        browserHashLen: browserJson.length,
        nodeAvailable: false,
        match,
        detail: `Node unreachable; browser self-repeatability ${match ? 'byte-identical' : 'failed'} (${browserJson.length} B)`,
      });
    }
  }
  return results;
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadPythonRepoZip(): void {
  const files = buildPythonRepoFiles();
  const payload: Record<string, Uint8Array> = {};
  for (const f of files) {
    payload[`wakesar/${f.path}`] = strToU8(f.content);
  }
  const zipped = zipSync(payload, { level: 6 });
  const copy = new Uint8Array(zipped.byteLength);
  copy.set(zipped);
  const blob = new Blob([copy], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'wakesar-repo.zip';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
