import { CANONICAL_CONFIG, cloneConfig } from '../engine/constants.ts';
import type { RunDescriptor, WakesarConfig } from '../engine/types.ts';

export const LS_KEYS = {
  theme: 'wakesar.theme',
  runs: 'wakesar.runs.v1',
  cfg: 'wakesar.cfg.v1',
  api: 'wakesar.api',
} as const;

export const MAX_LOCAL_RUNS = 14;

export function readTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(LS_KEYS.theme);
    if (saved === 'dark' || saved === 'light') return saved;
    if (document.documentElement.getAttribute('data-theme') === 'dark') {
      return 'dark';
    }
  } catch {
    // Ignore storage errors
  }
  return 'light';
}

export function applyTheme(theme: 'light' | 'dark'): void {
  const html = document.documentElement;
  if (theme === 'dark') {
    html.classList.add('dark');
    html.setAttribute('data-theme', 'dark');
  } else {
    html.classList.remove('dark');
    html.setAttribute('data-theme', 'light');
  }
  try {
    localStorage.setItem(LS_KEYS.theme, theme);
  } catch {
    // Ignore
  }
}

export function loadLocalRuns(): RunDescriptor[] {
  try {
    const raw = localStorage.getItem(LS_KEYS.runs);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r): r is RunDescriptor => Boolean(r && typeof r === 'object' && 'id' in r && 'kind' in r))
      .slice(0, MAX_LOCAL_RUNS);
  } catch {
    return [];
  }
}

/** Save descriptor-only run records capped at 14 (never SVG strings or logs). */
export function saveLocalRuns(runs: RunDescriptor[]): RunDescriptor[] {
  const trimmed = runs.slice(0, MAX_LOCAL_RUNS).map((r) => ({
    id: r.id,
    kind: r.kind,
    ts: r.ts,
    params: r.params,
    execution: r.execution,
    physics: r.physics,
    runtime_s: r.runtime_s,
    config_hash: r.config_hash,
    coefficients: r.coefficients,
  }));
  try {
    localStorage.setItem(LS_KEYS.runs, JSON.stringify(trimmed));
  } catch {
    // Ignore quota errors gracefully
  }
  return trimmed;
}

export function loadLocalConfig(): WakesarConfig {
  try {
    const raw = localStorage.getItem(LS_KEYS.cfg);
    if (!raw) return cloneConfig(CANONICAL_CONFIG);
    const parsed = JSON.parse(raw) as WakesarConfig;
    if (parsed && parsed.coefficients && parsed.nominals && parsed.mvp && parsed.identifiability) {
      return parsed;
    }
  } catch {
    // Ignore
  }
  return cloneConfig(CANONICAL_CONFIG);
}

export function saveLocalConfig(cfg: WakesarConfig): void {
  try {
    localStorage.setItem(LS_KEYS.cfg, JSON.stringify(cfg));
  } catch {
    // Ignore
  }
}

export function loadApiBase(): string {
  try {
    return localStorage.getItem(LS_KEYS.api) ?? '';
  } catch {
    return '';
  }
}

export function saveApiBase(base: string): void {
  try {
    localStorage.setItem(LS_KEYS.api, base.trim().replace(/\/+$/, ''));
  } catch {
    // Ignore
  }
}
