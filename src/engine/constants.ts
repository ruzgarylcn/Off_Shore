import { dump as yamlDump, load as yamlLoad } from 'js-yaml';
import {
  ALL_CLASSES,
  ALL_PARAMS,
  type ClassCoeffs,
  type IdentParams,
  type MvpParams,
  type SnapshotCoefficients,
  type StabilityClass,
  type WakesarConfig,
} from './types.ts';

export const CANONICAL_CONFIG: WakesarConfig = {
  project: {
    name: 'wakesar',
    version: '0.4.2',
    physics: 'toy',
    arm: 'none',
  },
  site: {
    id: 'synthetic-north-sea',
    label: 'Synthetic North Sea Array (toy)',
    rotor_diameter_m: 120.0,
    hub_height_m: 90.0,
  },
  mvp: {
    scenes: 12,
    looks: 4,
    seed: 1729,
    u_inf: 9.0,
    stability_mix: { U: 0.25, N: 0.35, S: 0.25, VS: 0.15 },
    tke: true,
    alpha: 0.08,
    grid_m: 120.0,
    yaw_deg: 18.0,
  },
  identifiability: {
    scenes_per_class: 24,
    seed: 1729,
    ci: 0.95,
    method: 'reparameterised-ols',
    classes: ['U', 'N', 'S', 'VS'],
    params: ['k_mult', 'I_inf', 'sigma_wd', 'a_defl', 'x_nw', 'c_tke', 'coupling'],
    waterbed_check: true,
    tke: true,
    u_inf: 9.0,
    grid_m: 120.0,
    yaw_deg: 18.0,
    min_dof: 10,
    condition_threshold: 0.001,
    sigma_snap_epsilon: 1e-12,
    null_space_tol: 1e-6,
    near_degeneracy_r: 0.9,
    t2d_grid_tol: 1e-3,
    rel_cutoffs: {
      identifiable: 0.25,
      weak: 0.6,
    },
  },
  toy_log_law: {
    a_db: -22.4,
    b_db_per_dec: 9.6,
    u_ref_ms: 6.0,
    d_hub_ref: 0.25,
    warn_min_db: -30.0,
    warn_max_db: -5.0,
  },
  nominals: {
    k_mult: 1.0,
    I_inf: 0.08,
    sigma_wd: 3.0,
    a_defl: 0.35,
    x_nw: 2.0,
  },
  nominal_floors: {
    k_mult: 0.13,
    I_inf: 0.01,
    sigma_wd: 0.5,
    a_defl: 0.05,
    x_nw: 0.25,
    c_tke: 0.05,
    coupling: 0.05,
    d_surf: 0.05,
  },
  stability_thresholds_h_over_L: {
    U_max: -0.1,
    N_max: 0.05,
    S_max: 0.3,
  },
  coefficients: {
    U: { coupling: 0.72, c_tke: 0.08 },
    N: { coupling: 0.55, c_tke: 0.12 },
    S: { coupling: 0.28, c_tke: 0.38 },
    VS: { coupling: 0.18, c_tke: 0.48 },
  },
};

export function cloneConfig(cfg: WakesarConfig): WakesarConfig {
  return JSON.parse(JSON.stringify(cfg)) as WakesarConfig;
}

export function extractSnapshot(cfg: WakesarConfig): SnapshotCoefficients {
  return {
    coefficients: {
      U: { ...cfg.coefficients.U },
      N: { ...cfg.coefficients.N },
      S: { ...cfg.coefficients.S },
      VS: { ...cfg.coefficients.VS },
    },
    nominals: { ...cfg.nominals },
    nominal_floors: { ...cfg.nominal_floors },
    toy_log_law: { ...cfg.toy_log_law },
  };
}

/** Deterministic 32-bit seeded PRNG matching Python port using 0xFFFFFFFF & Math.imul. */
export function mulberry32Raw(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

export function mulberry32(seed: number): () => number {
  const nextRaw = mulberry32Raw(seed);
  return () => nextRaw() / 4294967296;
}

export function randn(rng: () => number): number {
  let u1 = rng();
  if (u1 < 1e-12) u1 = 1e-12;
  const u2 = rng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

/** Recursively sort object keys and round numbers to 6 sig figs; reject Infinity/NaN. */
export function normalizeForCanonical(value: unknown, sigFigs = 6): unknown {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error(`Non-finite number encountered in canonical payload: ${value}`);
    }
    if (value === 0) return 0;
    return Number(value.toPrecision(sigFigs));
  }
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeForCanonical(item, sigFigs));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const keys = Object.keys(value as Record<string, unknown>).sort();
    for (const k of keys) {
      if (k === 'runtime_s' || k === 'execution' || k === 'physics' || k === 'ts' || k === 'host') {
        continue;
      }
      const v = (value as Record<string, unknown>)[k];
      if (v !== undefined) {
        out[k] = normalizeForCanonical(v, sigFigs);
      }
    }
    return out;
  }
  return value;
}

export function canonicalJson(value: unknown, sigFigs = 6): string {
  return JSON.stringify(normalizeForCanonical(value, sigFigs));
}

/** Pure-JS FNV-1a 64-bit hex hash (identical across browser & Node without WebCrypto async). */
export function fnv1aHex(str: string): string {
  let h1 = 0xdeadbeef ^ str.length;
  let h2 = 0x41c6ce57 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export function computeConfigHash(cfg: WakesarConfig | SnapshotCoefficients): string {
  const relevant = {
    coefficients: cfg.coefficients,
    nominals: cfg.nominals,
    nominal_floors: cfg.nominal_floors,
    toy_log_law: cfg.toy_log_law,
  };
  return fnv1aHex(canonicalJson(relevant, 6));
}

export function toyLogLawSigma0(u10: number, law = CANONICAL_CONFIG.toy_log_law): number {
  const safeU = Math.max(u10, 0.1);
  return law.a_db + law.b_db_per_dec * Math.log10(safeU / law.u_ref_ms);
}

export function validateCoefficients(
  coeffs: Record<StabilityClass, ClassCoeffs>,
  uInf: number,
  law = CANONICAL_CONFIG.toy_log_law
): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const cls of ALL_CLASSES) {
    const c = coeffs[cls];
    if (!c || !Number.isFinite(c.coupling) || !Number.isFinite(c.c_tke)) {
      errors.push(`Class ${cls}: coupling and c_tke must be finite numbers.`);
      continue;
    }
    if (c.coupling < 0 || c.coupling > 1) {
      errors.push(`Class ${cls}: coupling (${c.coupling}) must be within [0.0, 1.0].`);
    }
    if (c.c_tke < 0 || c.c_tke > 1) {
      errors.push(`Class ${cls}: c_tke (${c.c_tke}) must be within [0.0, 1.0].`);
    }
    const u10 = uInf * (1 + law.d_hub_ref * (c.c_tke - c.coupling));
    const s0 = toyLogLawSigma0(u10, law);
    if (s0 < law.warn_min_db || s0 > law.warn_max_db) {
      warnings.push(
        `Class ${cls}: resulting σ⁰ (${s0.toFixed(2)} dB) falls outside [${law.warn_min_db}, ${law.warn_max_db}] dB.`
      );
    }
  }
  return { errors, warnings };
}

export function configToYaml(cfg: WakesarConfig): string {
  const header = [
    '# WAKESAR v3.0 Configuration',
    '# Physics: toy operator (NOT CMOD5.N, NOT FLORIS, NOT OpenFAST)',
    '# Any edit to canonical defaults invalidates the T14b Node parity fixture.',
    '',
  ].join('\n');
  return header + yamlDump(cfg, { lineWidth: 100, noRefs: true });
}

export function parseAndValidateConfig(
  yamlText: string
): { config?: WakesarConfig; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  let parsed: unknown;
  try {
    parsed = yamlLoad(yamlText);
  } catch (err) {
    return {
      errors: [`YAML syntax error: ${err instanceof Error ? err.message : String(err)}`],
      warnings: [],
    };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { errors: ['YAML root must be a mapping object.'], warnings: [] };
  }
  const obj = parsed as Partial<WakesarConfig>;
  const base = cloneConfig(CANONICAL_CONFIG);

  const merged: WakesarConfig = {
    project: { ...base.project, ...(obj.project ?? {}), physics: 'toy' },
    site: { ...base.site, ...(obj.site ?? {}) },
    mvp: {
      ...base.mvp,
      ...(obj.mvp ?? {}),
      stability_mix: { ...base.mvp.stability_mix, ...(obj.mvp?.stability_mix ?? {}) },
    },
    identifiability: {
      ...base.identifiability,
      ...(obj.identifiability ?? {}),
      rel_cutoffs: {
        ...base.identifiability.rel_cutoffs,
        ...(obj.identifiability?.rel_cutoffs ?? {}),
      },
    },
    toy_log_law: { ...base.toy_log_law, ...(obj.toy_log_law ?? {}) },
    nominals: { ...base.nominals, ...(obj.nominals ?? {}) },
    nominal_floors: { ...base.nominal_floors, ...(obj.nominal_floors ?? {}) },
    stability_thresholds_h_over_L: {
      ...base.stability_thresholds_h_over_L,
      ...(obj.stability_thresholds_h_over_L ?? {}),
    },
    coefficients: {
      U: { ...base.coefficients.U, ...(obj.coefficients?.U ?? {}) },
      N: { ...base.coefficients.N, ...(obj.coefficients?.N ?? {}) },
      S: { ...base.coefficients.S, ...(obj.coefficients?.S ?? {}) },
      VS: { ...base.coefficients.VS, ...(obj.coefficients?.VS ?? {}) },
    },
  };

  if (merged.mvp.u_inf < 2 || merged.mvp.u_inf > 25) {
    errors.push('mvp.u_inf must be between 2 and 25 m/s.');
  }
  if (merged.mvp.scenes < 1 || merged.mvp.scenes > 200) {
    errors.push('mvp.scenes must be between 1 and 200.');
  }
  if (merged.mvp.looks < 1 || merged.mvp.looks > 64) {
    errors.push('mvp.looks must be between 1 and 64.');
  }
  if (merged.mvp.grid_m < 20 || merged.mvp.grid_m > 400) {
    errors.push('mvp.grid_m must be between 20 and 400 m.');
  }
  if (merged.identifiability.scenes_per_class < 2 || merged.identifiability.scenes_per_class > 500) {
    errors.push('identifiability.scenes_per_class must be between 2 and 500.');
  }
  if (merged.nominals.k_mult <= 0 || merged.nominals.I_inf <= 0 || merged.nominals.sigma_wd <= 0) {
    errors.push('nominals k_mult, I_inf, and sigma_wd must be positive.');
  }
  for (const p of ALL_PARAMS) {
    if (!(merged.nominal_floors[p] > 0)) {
      errors.push(`nominal_floors.${p} must be > 0.`);
    }
  }

  const coeffCheck = validateCoefficients(merged.coefficients, merged.mvp.u_inf, merged.toy_log_law);
  errors.push(...coeffCheck.errors);

  if (errors.length > 0) {
    return { errors, warnings: coeffCheck.warnings };
  }
  return { config: merged, errors: [], warnings: coeffCheck.warnings };
}

export function sanitizeMvpParams(input: Partial<MvpParams>, fallback: MvpParams): MvpParams {
  return {
    scenes: clampInt(input.scenes ?? fallback.scenes, 1, 200),
    looks: clampInt(input.looks ?? fallback.looks, 1, 64),
    seed: clampInt(input.seed ?? fallback.seed, 1, 2_147_483_647),
    u_inf: clampFloat(input.u_inf ?? fallback.u_inf, 2, 25),
    stability_mix: input.stability_mix ?? { ...fallback.stability_mix },
    tke: typeof input.tke === 'boolean' ? input.tke : fallback.tke,
    alpha: clampFloat(input.alpha ?? fallback.alpha, 0, 2),
    grid_m: clampFloat(input.grid_m ?? fallback.grid_m, 20, 400),
    yaw_deg: clampFloat(input.yaw_deg ?? fallback.yaw_deg, -35, 35),
  };
}

export function sanitizeIdentParams(input: Partial<IdentParams>, fallback: IdentParams): IdentParams {
  const validClasses = (input.classes ?? fallback.classes).filter((c): c is StabilityClass =>
    ALL_CLASSES.includes(c)
  );
  const validParams = (input.params ?? fallback.params).filter((p) => ALL_PARAMS.includes(p));
  return {
    scenes_per_class: clampInt(input.scenes_per_class ?? fallback.scenes_per_class, 2, 500),
    seed: clampInt(input.seed ?? fallback.seed, 1, 2_147_483_647),
    ci: clampFloat(input.ci ?? fallback.ci, 0.5, 0.995),
    method: 'reparameterised-ols',
    classes: validClasses.length > 0 ? validClasses : [...ALL_CLASSES],
    params: validParams.length > 0 ? validParams : [...ALL_PARAMS],
    waterbed_check:
      typeof input.waterbed_check === 'boolean' ? input.waterbed_check : fallback.waterbed_check,
    tke: typeof input.tke === 'boolean' ? input.tke : fallback.tke ?? true,
    u_inf: clampFloat(input.u_inf ?? fallback.u_inf ?? 9.0, 2, 25),
    grid_m: clampFloat(input.grid_m ?? fallback.grid_m ?? 120.0, 20, 400),
    yaw_deg: clampFloat(input.yaw_deg ?? fallback.yaw_deg ?? 18.0, -35, 35),
    min_dof: clampInt(input.min_dof ?? fallback.min_dof, 1, 100),
    condition_threshold: clampFloat(input.condition_threshold ?? fallback.condition_threshold, 1e-10, 0.1),
    sigma_snap_epsilon: clampFloat(input.sigma_snap_epsilon ?? fallback.sigma_snap_epsilon, 1e-15, 1e-6),
    null_space_tol: clampFloat(input.null_space_tol ?? fallback.null_space_tol, 1e-12, 1e-2),
    near_degeneracy_r: clampFloat(input.near_degeneracy_r ?? fallback.near_degeneracy_r, 0.5, 0.999),
    t2d_grid_tol: clampFloat(input.t2d_grid_tol ?? fallback.t2d_grid_tol, 1e-6, 0.1),
    rel_cutoffs: {
      identifiable: fallback.rel_cutoffs.identifiable,
      weak: fallback.rel_cutoffs.weak,
    },
  };
}

function clampInt(v: number, min: number, max: number): number {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function clampFloat(v: number, min: number, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

export const PARITY_SEEDS = [1729, 42, 99999];
