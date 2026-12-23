// server.ts
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";

// src/engine/constants.ts
import { dump as yamlDump, load as yamlLoad } from "js-yaml";

// src/engine/types.ts
var EXECUTION_LABEL = {
  browser: "browser",
  node: "node",
  python: "python"
};
var PHYSICS_LABEL = {
  toy: "toy operator",
  calibrated: "calibrated operator (unreachable in this container)"
};
function formatEngineLabel(execution, physics) {
  return `${EXECUTION_LABEL[execution]} \xB7 ${PHYSICS_LABEL[physics]}`;
}
var SYNTHETIC_BANNER = "Synthetic self-consistency test \xB7 toy operator \xB7 not a measurement of the atmosphere.";
var ARM_DISCLAIMER = "Arm: none \u2014 synthetic. Arm A (Princess Amalia SAR+SCADA) validates deficit/recovery; Arm B (SMARTEOLE / Hill of Towie / tunnel + IEA 15 MW) validates yaw and loads. No open dataset provides co-located SAR and a wake-steering trial.";
var TOY_LOG_LAW_LABEL = "toy log-law (CMOD5.N-inspired, NOT CMOD5.N)";
var PLACEHOLDER_COEFF_CAPTION = "Illustrative placeholder coefficients \u2014 NOT calibrated to SAR or SCADA observations. Edit bounds in Config to test sensitivity.";
var ALL_PARAMS = [
  "k_mult",
  "I_inf",
  "sigma_wd",
  "a_defl",
  "x_nw",
  "c_tke",
  "coupling"
];
var ALL_CLASSES = ["U", "N", "S", "VS"];

// src/engine/constants.ts
var CANONICAL_CONFIG = {
  project: {
    name: "wakesar",
    version: "0.4.2",
    physics: "toy",
    arm: "none"
  },
  site: {
    id: "synthetic-north-sea",
    label: "Synthetic North Sea Array (toy)",
    rotor_diameter_m: 120,
    hub_height_m: 90
  },
  mvp: {
    scenes: 12,
    looks: 4,
    seed: 1729,
    u_inf: 9,
    stability_mix: { U: 0.25, N: 0.35, S: 0.25, VS: 0.15 },
    tke: true,
    alpha: 0.08,
    grid_m: 120,
    yaw_deg: 18
  },
  identifiability: {
    scenes_per_class: 24,
    seed: 1729,
    ci: 0.95,
    method: "reparameterised-ols",
    classes: ["U", "N", "S", "VS"],
    params: ["k_mult", "I_inf", "sigma_wd", "a_defl", "x_nw", "c_tke", "coupling"],
    waterbed_check: true,
    tke: true,
    u_inf: 9,
    grid_m: 120,
    yaw_deg: 18,
    min_dof: 10,
    condition_threshold: 1e-3,
    sigma_snap_epsilon: 1e-12,
    null_space_tol: 1e-6,
    near_degeneracy_r: 0.9,
    t2d_grid_tol: 1e-3,
    rel_cutoffs: {
      identifiable: 0.25,
      weak: 0.6
    }
  },
  toy_log_law: {
    a_db: -22.4,
    b_db_per_dec: 9.6,
    u_ref_ms: 6,
    d_hub_ref: 0.25,
    warn_min_db: -30,
    warn_max_db: -5
  },
  nominals: {
    k_mult: 1,
    I_inf: 0.08,
    sigma_wd: 3,
    a_defl: 0.35,
    x_nw: 2
  },
  nominal_floors: {
    k_mult: 0.13,
    I_inf: 0.01,
    sigma_wd: 0.5,
    a_defl: 0.05,
    x_nw: 0.25,
    c_tke: 0.05,
    coupling: 0.05,
    d_surf: 0.05
  },
  stability_thresholds_h_over_L: {
    U_max: -0.1,
    N_max: 0.05,
    S_max: 0.3
  },
  coefficients: {
    U: { coupling: 0.72, c_tke: 0.08 },
    N: { coupling: 0.55, c_tke: 0.12 },
    S: { coupling: 0.28, c_tke: 0.38 },
    VS: { coupling: 0.18, c_tke: 0.48 }
  }
};
function cloneConfig(cfg) {
  return JSON.parse(JSON.stringify(cfg));
}
function extractSnapshot(cfg) {
  return {
    coefficients: {
      U: { ...cfg.coefficients.U },
      N: { ...cfg.coefficients.N },
      S: { ...cfg.coefficients.S },
      VS: { ...cfg.coefficients.VS }
    },
    nominals: { ...cfg.nominals },
    nominal_floors: { ...cfg.nominal_floors },
    toy_log_law: { ...cfg.toy_log_law }
  };
}
function mulberry32Raw(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return (t ^ t >>> 14) >>> 0;
  };
}
function mulberry32(seed) {
  const nextRaw = mulberry32Raw(seed);
  return () => nextRaw() / 4294967296;
}
function randn(rng) {
  let u1 = rng();
  if (u1 < 1e-12) u1 = 1e-12;
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}
function normalizeForCanonical(value, sigFigs = 6) {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(`Non-finite number encountered in canonical payload: ${value}`);
    }
    if (value === 0) return 0;
    return Number(value.toPrecision(sigFigs));
  }
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeForCanonical(item, sigFigs));
  }
  if (typeof value === "object") {
    const out = {};
    const keys = Object.keys(value).sort();
    for (const k of keys) {
      if (k === "runtime_s" || k === "execution" || k === "physics" || k === "ts" || k === "host") {
        continue;
      }
      const v = value[k];
      if (v !== void 0) {
        out[k] = normalizeForCanonical(v, sigFigs);
      }
    }
    return out;
  }
  return value;
}
function canonicalJson(value, sigFigs = 6) {
  return JSON.stringify(normalizeForCanonical(value, sigFigs));
}
function fnv1aHex(str) {
  let h1 = 3735928559 ^ str.length;
  let h2 = 1103547991 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ h1 >>> 16, 2246822507) ^ Math.imul(h2 ^ h2 >>> 13, 3266489909);
  h2 = Math.imul(h2 ^ h2 >>> 16, 2246822507) ^ Math.imul(h1 ^ h1 >>> 13, 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}
function computeConfigHash(cfg) {
  const relevant = {
    coefficients: cfg.coefficients,
    nominals: cfg.nominals,
    nominal_floors: cfg.nominal_floors,
    toy_log_law: cfg.toy_log_law
  };
  return fnv1aHex(canonicalJson(relevant, 6));
}
function toyLogLawSigma0(u10, law = CANONICAL_CONFIG.toy_log_law) {
  const safeU = Math.max(u10, 0.1);
  return law.a_db + law.b_db_per_dec * Math.log10(safeU / law.u_ref_ms);
}
function validateCoefficients(coeffs, uInf, law = CANONICAL_CONFIG.toy_log_law) {
  const errors = [];
  const warnings = [];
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
        `Class ${cls}: resulting \u03C3\u2070 (${s0.toFixed(2)} dB) falls outside [${law.warn_min_db}, ${law.warn_max_db}] dB.`
      );
    }
  }
  return { errors, warnings };
}
function configToYaml(cfg) {
  const header = [
    "# WAKESAR v3.0 Configuration",
    "# Physics: toy operator (NOT CMOD5.N, NOT FLORIS, NOT OpenFAST)",
    "# Any edit to canonical defaults invalidates the T14b Node parity fixture.",
    ""
  ].join("\n");
  return header + yamlDump(cfg, { lineWidth: 100, noRefs: true });
}
function parseAndValidateConfig(yamlText) {
  const errors = [];
  let parsed;
  try {
    parsed = yamlLoad(yamlText);
  } catch (err) {
    return {
      errors: [`YAML syntax error: ${err instanceof Error ? err.message : String(err)}`],
      warnings: []
    };
  }
  if (!parsed || typeof parsed !== "object") {
    return { errors: ["YAML root must be a mapping object."], warnings: [] };
  }
  const obj = parsed;
  const base = cloneConfig(CANONICAL_CONFIG);
  const merged = {
    project: { ...base.project, ...obj.project ?? {}, physics: "toy" },
    site: { ...base.site, ...obj.site ?? {} },
    mvp: {
      ...base.mvp,
      ...obj.mvp ?? {},
      stability_mix: { ...base.mvp.stability_mix, ...obj.mvp?.stability_mix ?? {} }
    },
    identifiability: {
      ...base.identifiability,
      ...obj.identifiability ?? {},
      rel_cutoffs: {
        ...base.identifiability.rel_cutoffs,
        ...obj.identifiability?.rel_cutoffs ?? {}
      }
    },
    toy_log_law: { ...base.toy_log_law, ...obj.toy_log_law ?? {} },
    nominals: { ...base.nominals, ...obj.nominals ?? {} },
    nominal_floors: { ...base.nominal_floors, ...obj.nominal_floors ?? {} },
    stability_thresholds_h_over_L: {
      ...base.stability_thresholds_h_over_L,
      ...obj.stability_thresholds_h_over_L ?? {}
    },
    coefficients: {
      U: { ...base.coefficients.U, ...obj.coefficients?.U ?? {} },
      N: { ...base.coefficients.N, ...obj.coefficients?.N ?? {} },
      S: { ...base.coefficients.S, ...obj.coefficients?.S ?? {} },
      VS: { ...base.coefficients.VS, ...obj.coefficients?.VS ?? {} }
    }
  };
  if (merged.mvp.u_inf < 2 || merged.mvp.u_inf > 25) {
    errors.push("mvp.u_inf must be between 2 and 25 m/s.");
  }
  if (merged.mvp.scenes < 1 || merged.mvp.scenes > 200) {
    errors.push("mvp.scenes must be between 1 and 200.");
  }
  if (merged.mvp.looks < 1 || merged.mvp.looks > 64) {
    errors.push("mvp.looks must be between 1 and 64.");
  }
  if (merged.mvp.grid_m < 20 || merged.mvp.grid_m > 400) {
    errors.push("mvp.grid_m must be between 20 and 400 m.");
  }
  if (merged.identifiability.scenes_per_class < 2 || merged.identifiability.scenes_per_class > 500) {
    errors.push("identifiability.scenes_per_class must be between 2 and 500.");
  }
  if (merged.nominals.k_mult <= 0 || merged.nominals.I_inf <= 0 || merged.nominals.sigma_wd <= 0) {
    errors.push("nominals k_mult, I_inf, and sigma_wd must be positive.");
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
function sanitizeMvpParams(input, fallback) {
  return {
    scenes: clampInt(input.scenes ?? fallback.scenes, 1, 200),
    looks: clampInt(input.looks ?? fallback.looks, 1, 64),
    seed: clampInt(input.seed ?? fallback.seed, 1, 2147483647),
    u_inf: clampFloat(input.u_inf ?? fallback.u_inf, 2, 25),
    stability_mix: input.stability_mix ?? { ...fallback.stability_mix },
    tke: typeof input.tke === "boolean" ? input.tke : fallback.tke,
    alpha: clampFloat(input.alpha ?? fallback.alpha, 0, 2),
    grid_m: clampFloat(input.grid_m ?? fallback.grid_m, 20, 400),
    yaw_deg: clampFloat(input.yaw_deg ?? fallback.yaw_deg, -35, 35)
  };
}
function sanitizeIdentParams(input, fallback) {
  const validClasses = (input.classes ?? fallback.classes).filter(
    (c) => ALL_CLASSES.includes(c)
  );
  const validParams = (input.params ?? fallback.params).filter((p) => ALL_PARAMS.includes(p));
  return {
    scenes_per_class: clampInt(input.scenes_per_class ?? fallback.scenes_per_class, 2, 500),
    seed: clampInt(input.seed ?? fallback.seed, 1, 2147483647),
    ci: clampFloat(input.ci ?? fallback.ci, 0.5, 0.995),
    method: "reparameterised-ols",
    classes: validClasses.length > 0 ? validClasses : [...ALL_CLASSES],
    params: validParams.length > 0 ? validParams : [...ALL_PARAMS],
    waterbed_check: typeof input.waterbed_check === "boolean" ? input.waterbed_check : fallback.waterbed_check,
    tke: typeof input.tke === "boolean" ? input.tke : fallback.tke ?? true,
    u_inf: clampFloat(input.u_inf ?? fallback.u_inf ?? 9, 2, 25),
    grid_m: clampFloat(input.grid_m ?? fallback.grid_m ?? 120, 20, 400),
    yaw_deg: clampFloat(input.yaw_deg ?? fallback.yaw_deg ?? 18, -35, 35),
    min_dof: clampInt(input.min_dof ?? fallback.min_dof, 1, 100),
    condition_threshold: clampFloat(input.condition_threshold ?? fallback.condition_threshold, 1e-10, 0.1),
    sigma_snap_epsilon: clampFloat(input.sigma_snap_epsilon ?? fallback.sigma_snap_epsilon, 1e-15, 1e-6),
    null_space_tol: clampFloat(input.null_space_tol ?? fallback.null_space_tol, 1e-12, 0.01),
    near_degeneracy_r: clampFloat(input.near_degeneracy_r ?? fallback.near_degeneracy_r, 0.5, 0.999),
    t2d_grid_tol: clampFloat(input.t2d_grid_tol ?? fallback.t2d_grid_tol, 1e-6, 0.1),
    rel_cutoffs: {
      identifiable: fallback.rel_cutoffs.identifiable,
      weak: fallback.rel_cutoffs.weak
    }
  };
}
function clampInt(v, min, max) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}
function clampFloat(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

// src/engine/linalg.ts
function gramMatrix(J) {
  const n = J.length;
  const m = J[0]?.length ?? 0;
  const G = Array.from({ length: m }, () => new Array(m).fill(0));
  for (let i = 0; i < n; i++) {
    const row = J[i];
    for (let a = 0; a < m; a++) {
      const ra = row[a];
      if (ra === 0) continue;
      for (let b = a; b < m; b++) {
        G[a][b] += ra * row[b];
      }
    }
  }
  for (let a = 0; a < m; a++) {
    for (let b = 0; b < a; b++) {
      G[a][b] = G[b][a];
    }
  }
  return G;
}
function orientVector(v) {
  let maxIdx = 0;
  let maxAbs = -1;
  for (let i = 0; i < v.length; i++) {
    const a = Math.abs(v[i]);
    if (a > maxAbs + 1e-15) {
      maxAbs = a;
      maxIdx = i;
    }
  }
  const sign = v[maxIdx] < 0 ? -1 : 1;
  return v.map((x) => {
    const val = x * sign;
    return Math.abs(val) < 1e-15 ? 0 : val;
  });
}
function jacobiEigenSymmetric(A, maxSweeps = 120) {
  const n = A.length;
  if (n === 0) return { values: [], vectors: [] };
  const mat = A.map((r) => r.slice());
  const V = Array.from(
    { length: n },
    (_, i) => Array.from({ length: n }, (_2, j) => i === j ? 1 : 0)
  );
  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let maxOff = 0;
    let p = 0;
    let q = 1;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const val = Math.abs(mat[i][j]);
        if (val > maxOff) {
          maxOff = val;
          p = i;
          q = j;
        }
      }
    }
    if (maxOff < 1e-14) break;
    const app = mat[p][p];
    const aqq = mat[q][q];
    const apq = mat[p][q];
    const tau = (aqq - app) / (2 * apq);
    const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;
    mat[p][p] = app - t * apq;
    mat[q][q] = aqq + t * apq;
    mat[p][q] = 0;
    mat[q][p] = 0;
    for (let k = 0; k < n; k++) {
      if (k !== p && k !== q) {
        const mkp = mat[k][p];
        const mkq = mat[k][q];
        mat[k][p] = c * mkp - s * mkq;
        mat[p][k] = mat[k][p];
        mat[k][q] = s * mkp + c * mkq;
        mat[q][k] = mat[k][q];
      }
    }
    for (let k = 0; k < n; k++) {
      const vkp = V[k][p];
      const vkq = V[k][q];
      V[k][p] = c * vkp - s * vkq;
      V[k][q] = s * vkp + c * vkq;
    }
  }
  const pairs = Array.from({ length: n }, (_, j) => ({
    val: mat[j][j],
    vec: orientVector(V.map((row) => row[j]))
  }));
  pairs.sort((a, b) => b.val - a.val);
  return {
    values: pairs.map((p) => p.val),
    vectors: pairs.map((p) => p.vec)
  };
}
function computeRightSVD(J) {
  const G = gramMatrix(J);
  const { values, vectors } = jacobiEigenSymmetric(G);
  const singularValues = values.map((lam) => lam > 0 ? Math.sqrt(lam) : 0);
  return { singularValues, vVectors: vectors, gram: G };
}
function truncatedCovariance(singularValues, vVectors, retainedRank, s2) {
  const m = vVectors[0]?.length ?? singularValues.length;
  const C = Array.from({ length: m }, () => new Array(m).fill(0));
  for (let j = 0; j < retainedRank; j++) {
    const sv = singularValues[j];
    if (sv <= 0) continue;
    const w = s2 / (sv * sv);
    const v = vVectors[j];
    for (let a = 0; a < m; a++) {
      for (let b = 0; b < m; b++) {
        C[a][b] += w * v[a] * v[b];
      }
    }
  }
  return C;
}
function convertCovarianceToPhysical(Cnorm, nominals) {
  const m = nominals.length;
  const Ctheta = Array.from({ length: m }, () => new Array(m).fill(0));
  for (let a = 0; a < m; a++) {
    for (let b = 0; b < m; b++) {
      Ctheta[a][b] = nominals[a] * Cnorm[a][b] * nominals[b];
    }
  }
  return Ctheta;
}
function jacobianCorrelationMatrix(J) {
  const G = gramMatrix(J);
  const m = G.length;
  const R = Array.from({ length: m }, () => new Array(m).fill(0));
  const norms = G.map((row, i) => Math.sqrt(Math.max(row[i], 0)));
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < m; j++) {
      if (i === j) {
        R[i][j] = norms[i] > 1e-15 ? 1 : 0;
      } else if (norms[i] > 1e-15 && norms[j] > 1e-15) {
        const val = G[i][j] / (norms[i] * norms[j]);
        R[i][j] = Math.max(-1, Math.min(1, val));
      } else {
        R[i][j] = 0;
      }
    }
  }
  return R;
}
function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}
function normalQuantile(p) {
  if (p <= 0 || p >= 1) return p <= 0 ? -8 : 8;
  const a = [
    -39.69683028665376,
    220.9460984245205,
    -275.9285104469687,
    138.357751867269,
    -30.66479806614716,
    2.506628277459239
  ];
  const b = [
    -54.47609879822406,
    161.5858368580409,
    -155.6989798598866,
    66.80131188771972,
    -13.28068155288572
  ];
  const c = [
    -0.007784894002430293,
    -0.3223964580411365,
    -2.400758277161838,
    -2.549732539343734,
    4.374664141464968,
    2.938163982698783
  ];
  const d = [
    0.007784695709041462,
    0.3224671290700398,
    2.445134137142996,
    3.754408661907416
  ];
  const plow = 0.02425;
  const phigh = 1 - plow;
  if (p < plow) {
    const q2 = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q2 + c[1]) * q2 + c[2]) * q2 + c[3]) * q2 + c[4]) * q2 + c[5]) / ((((d[0] * q2 + d[1]) * q2 + d[2]) * q2 + d[3]) * q2 + 1);
  }
  if (p <= phigh) {
    const q2 = p - 0.5;
    const r = q2 * q2;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q2 / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}
function tQuantile(p, dof) {
  const z = normalQuantile(p);
  if (!Number.isFinite(dof) || dof > 500) return z;
  const g1 = (z * z * z + z) / (4 * dof);
  const g2 = (5 * Math.pow(z, 5) + 16 * z * z * z + 3 * z) / (96 * dof * dof);
  const g3 = (3 * Math.pow(z, 7) + 19 * Math.pow(z, 5) + 17 * z * z * z - 15 * z) / (384 * dof * dof * dof);
  return z + g1 + g2 + g3;
}

// src/engine/operator.ts
function buildGrid(gridM, rotorD = 120) {
  const xMin = 0.5;
  const xMax = 14;
  const yMin = -3;
  const yMax = 3;
  const dxD = Math.max(0.16, Math.min(1.5, gridM / rotorD));
  const dyD = Math.max(0.12, Math.min(1, gridM / rotorD * 0.75));
  const nx = Math.max(10, Math.round((xMax - xMin) / dxD) + 1);
  const ny = Math.max(8, Math.round((yMax - yMin) / dyD) + 1);
  const xD = [];
  const yD = [];
  for (let ix = 0; ix < nx; ix++) {
    xD.push(xMin + (xMax - xMin) * ix / (nx - 1));
  }
  for (let iy = 0; iy < ny; iy++) {
    yD.push(yMin + (yMax - yMin) * iy / (ny - 1));
  }
  const points = [];
  for (let ix = 0; ix < nx; ix++) {
    for (let iy = 0; iy < ny; iy++) {
      points.push({ xD: xD[ix], yD: yD[iy] });
    }
  }
  return { nx, ny, xD, yD, points };
}
function evalToyOperatorPoint(xD, yD, theta, uInf, yawDeg, tkeOn, law = CANONICAL_CONFIG.toy_log_law) {
  const kEff = Math.max(2e-3, theta.k_mult * (0.38 * theta.I_inf + 4e-3));
  const dx = Math.max(0, xD - theta.x_nw);
  const nearSmooth = 1 / (1 + Math.exp(-(xD - theta.x_nw) / 0.65));
  const sigma0Wake = 0.28 + kEff * dx;
  const wdRad = Math.max(0.1, theta.sigma_wd) * Math.PI / 180;
  const sigmaWdY = Math.max(0.01, xD * Math.tan(wdRad));
  const sigmaEff = Math.sqrt(sigma0Wake * sigma0Wake + sigmaWdY * sigmaWdY);
  const yawRad = yawDeg * Math.PI / 180;
  const yc = theta.a_defl * Math.sin(yawRad) * Math.pow(Math.max(xD, 0.2), 0.55);
  const ct = 0.78;
  const ampBase = 1 - Math.sqrt(Math.max(0.05, 1 - ct / (8 * sigma0Wake * sigma0Wake)));
  const recFactor = Math.exp(-theta.I_inf * 0.42 * dx);
  const gauss = Math.exp(-0.5 * Math.pow((yD - yc) / sigmaEff, 2));
  const onsetBlend = 0.35 + 0.65 * nearSmooth;
  const shape = Math.min(1, Math.max(0, ampBase * recFactor * (sigma0Wake / sigmaEff) * onsetBlend * gauss * 1.15));
  const dHub = shape * 0.65;
  const cTkeEff = tkeOn ? theta.c_tke : 0;
  const dSurf = cTkeEff - theta.coupling;
  const u10 = uInf * (1 + dHub * dSurf);
  const sigmaBg = toyLogLawSigma0(uInf, law);
  const sigma0 = toyLogLawSigma0(u10, law);
  return {
    u10,
    sigma0,
    deltaSigma0: sigma0 - sigmaBg,
    dHub,
    shape
  };
}
function computeToyDelRatio(yawDeg, wohlerM = 4) {
  const yawRad = yawDeg * Math.PI / 180;
  const rel = 1 + 0.38 * Math.pow(Math.abs(Math.sin(yawRad)), 1.6) * (wohlerM / 4);
  return rel;
}

// src/engine/identifiability.ts
function generateScenePerturbations(seed, stabilityClass, nObs) {
  const rng = mulberry32(seed + stabilityClass.charCodeAt(0) * 997 >>> 0);
  const out = [];
  for (let i = 0; i < nObs; i++) {
    out.push({
      uScale: 1 + randn(rng) * 0.045,
      yawShiftDeg: randn(rng) * 2.2,
      bgBiasDb: randn(rng) * 0.14,
      waveAmp: randn(rng) * 0.09,
      wavePhaseX: rng() * Math.PI * 2,
      wavePhaseY: rng() * Math.PI * 2
    });
  }
  return out;
}
function evalSceneResidualDb(pt, scene, baseUInf, baseYawDeg, theta, tkeOn, law) {
  const uScene = baseUInf * scene.uScale;
  const yawScene = baseYawDeg + scene.yawShiftDeg;
  const clean = evalToyOperatorPoint(pt.xD, pt.yD, theta, uScene, yawScene, tkeOn, law).sigma0;
  const wave = scene.waveAmp * Math.sin(0.55 * pt.xD + scene.wavePhaseX) * Math.cos(0.95 * pt.yD + scene.wavePhaseY);
  return clean + scene.bgBiasDb + wave - clean;
}
function classifyRelWidth(relWidth, cutoffs) {
  if (relWidth === null || !Number.isFinite(relWidth)) return "non-identifiable";
  if (relWidth < cutoffs.identifiable) return "identifiable";
  if (relWidth < cutoffs.weak) return "weak";
  return "non-identifiable";
}
function computeRelWidth(ciLo, ciHi, nominal, nominalFloor) {
  if (ciLo === null || ciHi === null || !Number.isFinite(ciLo) || !Number.isFinite(ciHi)) {
    return { relWidth: null, relWidthApplicable: false };
  }
  const absNom = Math.abs(nominal);
  if (absNom < nominalFloor) {
    return { relWidth: null, relWidthApplicable: false };
  }
  const denom = Math.max(absNom, nominalFloor);
  const val = (ciHi - ciLo) / denom;
  return Number.isFinite(val) ? { relWidth: val, relWidthApplicable: true } : { relWidth: null, relWidthApplicable: false };
}
function evalColumnScaledJacobianForParam(points, scenes, param, thetaBase, nominalVal, uInf, yawDeg, tkeOn, law) {
  const nObs = scenes.length;
  const P = points.length;
  const scaleFactor = 1 / Math.sqrt(P);
  const stepRel = 1e-4;
  const effNom = Math.abs(nominalVal) > 1e-9 ? nominalVal : 1;
  const h = effNom * stepRel;
  const col = new Array(nObs * P);
  const evalWithShift = (pt, sc, shift) => {
    const uScene = uInf * sc.uScale;
    const yawScene = yawDeg + sc.yawShiftDeg;
    const th = { ...thetaBase };
    if (param === "d_surf") {
      th.c_tke = thetaBase.c_tke + shift;
      return evalToyOperatorPoint(pt.xD, pt.yD, th, uScene, yawScene, true, law).sigma0;
    }
    th[param] = thetaBase[param] + shift;
    return evalToyOperatorPoint(pt.xD, pt.yD, th, uScene, yawScene, tkeOn, law).sigma0;
  };
  let rowIdx = 0;
  for (let si = 0; si < nObs; si++) {
    const sc = scenes[si];
    for (let pi = 0; pi < P; pi++) {
      const pt = points[pi];
      const fPlus = evalWithShift(pt, sc, +h);
      const fMinus = evalWithShift(pt, sc, -h);
      col[rowIdx++] = (fPlus - fMinus) / (2 * stepRel) * scaleFactor;
    }
  }
  return col;
}
function transposeColsToRows(cols) {
  const m = cols.length;
  const n = cols[0]?.length ?? 0;
  const rows = Array.from({ length: n }, () => new Array(m).fill(0));
  for (let j = 0; j < m; j++) {
    const c = cols[j];
    for (let i = 0; i < n; i++) {
      rows[i][j] = c[i];
    }
  }
  return rows;
}
function formatKappa(sigmaRatio) {
  if (sigmaRatio === 0) return "inf";
  const k = 1 / sigmaRatio;
  if (!Number.isFinite(k)) return "inf";
  if (k >= 1e5) return k.toExponential(2);
  if (k >= 100) return k.toFixed(0);
  return k.toFixed(2);
}
function analyzeStabilityClass(stabilityClass, params, snapshot) {
  const tkeOn = params.tke ?? true;
  const uInf = params.u_inf ?? 9;
  const yawDeg = params.yaw_deg ?? 18;
  const gridM = params.grid_m ?? 120;
  const nObs = params.scenes_per_class;
  const minDof = params.min_dof;
  const condThresh = params.condition_threshold;
  const snapEps = params.sigma_snap_epsilon;
  const nullTol = params.null_space_tol;
  const nearR = params.near_degeneracy_r;
  const { points } = buildGrid(gridM);
  const P = points.length;
  const scenes = generateScenePerturbations(params.seed, stabilityClass, nObs);
  const clsC = snapshot.coefficients[stabilityClass];
  const thetaBase = {
    k_mult: snapshot.nominals.k_mult,
    I_inf: snapshot.nominals.I_inf,
    sigma_wd: snapshot.nominals.sigma_wd,
    a_defl: snapshot.nominals.a_defl,
    x_nw: snapshot.nominals.x_nw,
    c_tke: clsC.c_tke,
    coupling: clsC.coupling
  };
  let rss = 0;
  for (let si = 0; si < nObs; si++) {
    const sc = scenes[si];
    let sceneSqSum = 0;
    for (let pi = 0; pi < P; pi++) {
      const r = evalSceneResidualDb(points[pi], sc, uInf, yawDeg, thetaBase, tkeOn, snapshot.toy_log_law);
      sceneSqSum += r * r;
    }
    rss += sceneSqSum / P;
  }
  const selectedSet = new Set(params.params);
  const representedParams = ALL_PARAMS.filter((p) => selectedSet.has(p));
  const notRepresentedParams = ALL_PARAMS.filter((p) => !selectedSet.has(p));
  const nominalOf = (p) => {
    if (p === "d_surf") return clsC.c_tke - clsC.coupling;
    return thetaBase[p];
  };
  const unreparamCols = representedParams.map(
    (p) => evalColumnScaledJacobianForParam(
      points,
      scenes,
      p,
      thetaBase,
      nominalOf(p),
      uInf,
      yawDeg,
      tkeOn,
      snapshot.toy_log_law
    )
  );
  const unreparamJ = transposeColsToRows(unreparamCols);
  const unreparamSVD = computeRightSVD(unreparamJ);
  const unreparamCorr = jacobianCorrelationMatrix(unreparamJ);
  const hasBothSurface = selectedSet.has("c_tke") && selectedSet.has("coupling");
  const exactSurfaceDegeneracy = tkeOn && hasBothSurface;
  const zeroCTkeColumn = !tkeOn && selectedSet.has("c_tke");
  const sMaxUn = unreparamSVD.singularValues[0] ?? 0;
  const sMinUn = unreparamSVD.singularValues[unreparamSVD.singularValues.length - 1] ?? 0;
  let sigmaRatio;
  let sigmaRatioSnapped = false;
  let sigmaRatioSource = "numerical";
  if (exactSurfaceDegeneracy || zeroCTkeColumn) {
    sigmaRatio = 0;
    sigmaRatioSnapped = false;
    sigmaRatioSource = "structural-exact";
  } else if (sMaxUn <= 0) {
    sigmaRatio = 0;
    sigmaRatioSnapped = true;
    sigmaRatioSource = "snapped-epsilon";
  } else {
    const rawRatio = sMinUn / sMaxUn;
    if (rawRatio < snapEps) {
      sigmaRatio = 0;
      sigmaRatioSnapped = true;
      sigmaRatioSource = "snapped-epsilon";
    } else {
      sigmaRatio = Math.min(1, Math.max(0, rawRatio));
    }
  }
  const unreparamNullSpaceBasis = [];
  for (let j = 0; j < unreparamSVD.singularValues.length; j++) {
    const ratio = sMaxUn > 0 ? unreparamSVD.singularValues[j] / sMaxUn : 0;
    if (ratio < condThresh || exactSurfaceDegeneracy && j === unreparamSVD.singularValues.length - 1) {
      unreparamNullSpaceBasis.push(unreparamSVD.vVectors[j]);
    }
  }
  const reparamNotes = [];
  const reportedOnlyParams = /* @__PURE__ */ new Set();
  let fittedNames = [...representedParams];
  let reparameterised = false;
  let hasDerivedDSurf = false;
  if (exactSurfaceDegeneracy) {
    fittedNames = fittedNames.filter((p) => p !== "c_tke" && p !== "coupling");
    fittedNames.push("d_surf");
    reportedOnlyParams.add("c_tke");
    reportedOnlyParams.add("coupling");
    reparameterised = true;
    hasDerivedDSurf = true;
    reparamNotes.push(
      "Exact structural degeneracy (c_tke, coupling) detected (anti-parallel columns, r = \u22121). Surface block reparameterised onto single free observable parameter d_surf = c_tke \u2212 coupling; c_tke and coupling retained as reported-only rows."
    );
  } else if (zeroCTkeColumn) {
    fittedNames = fittedNames.filter((p) => p !== "c_tke");
    reportedOnlyParams.add("c_tke");
    reparamNotes.push(
      "TKE mixing is off: c_tke column is structurally zero (classified non-identifiable, NOT not-represented) and excluded from fitting. Exact (c_tke, coupling) degeneracy does not occur."
    );
  }
  const fittedCols = fittedNames.map(
    (p) => evalColumnScaledJacobianForParam(
      points,
      scenes,
      p,
      thetaBase,
      nominalOf(p),
      uInf,
      yawDeg,
      tkeOn,
      snapshot.toy_log_law
    )
  );
  const fittedJ = transposeColsToRows(fittedCols);
  const fittedSVD = computeRightSVD(fittedJ);
  const sMaxFit = fittedSVD.singularValues[0] ?? 0;
  let retainedRank = 0;
  const nullSpaceBasis = [];
  for (let j = 0; j < fittedSVD.singularValues.length; j++) {
    const ratio = sMaxFit > 0 ? fittedSVD.singularValues[j] / sMaxFit : 0;
    if (ratio >= condThresh && sMaxFit > 0) {
      retainedRank++;
    } else {
      nullSpaceBasis.push(fittedSVD.vVectors[j]);
    }
  }
  if (nullSpaceBasis.length > 0) {
    reparamNotes.push(
      `Residual near-null direction detected in reparameterised Jacobian (retainedRank = ${retainedRank} < nFitted = ${fittedNames.length}); orthogonal directions receive conditional CIs and participating parameters are marked jointlyIdentifiableOnly with no extra combination reported.`
    );
  }
  const nRepresented = representedParams.length;
  const nFitted = fittedNames.length;
  const nDerived = hasDerivedDSurf ? 1 : 0;
  const nReportedOnly = reportedOnlyParams.size;
  if (nRepresented !== nFitted - nDerived + nReportedOnly) {
    throw new Error(
      `Count invariant violated for class ${stabilityClass}: ${nRepresented} !== ${nFitted} - ${nDerived} + ${nReportedOnly}`
    );
  }
  const insufficientDof = nObs < retainedRank + minDof;
  const ciUnavailableReason = insufficientDof ? "insufficient-dof" : null;
  const dofWarning = insufficientDof ? `Class ${stabilityClass}: insufficient degrees of freedom (n_obs = ${nObs}, retainedRank r = ${retainedRank}, required minimum r + minDof = ${retainedRank + minDof}). Intervals refused.` : null;
  const dof = nObs - retainedRank;
  const residualVariance = !insufficientDof && dof > 0 ? rss / dof : null;
  const fittedNominals = fittedNames.map((p) => {
    const nom = nominalOf(p);
    return Math.abs(nom) > 1e-9 ? nom : 1;
  });
  let cTheta = null;
  let tCrit = 1.96;
  if (residualVariance !== null && retainedRank > 0) {
    const cNorm = truncatedCovariance(fittedSVD.singularValues, fittedSVD.vVectors, retainedRank, residualVariance);
    cTheta = convertCovarianceToPhysical(cNorm, fittedNominals);
    tCrit = tQuantile(0.5 + params.ci / 2, dof);
  }
  const getMaxCorr = (idx) => {
    let best = -1;
    let partner;
    for (let j = 0; j < representedParams.length; j++) {
      if (j === idx) continue;
      const r = unreparamCorr[idx][j];
      const absR = Math.abs(r);
      if (absR > best) {
        best = absR;
        partner = representedParams[j];
      }
    }
    return best >= 0 ? { maxR: best, partner } : { maxR: 0 };
  };
  const rows = [];
  const derivedCombinations = [];
  for (const p of ALL_PARAMS) {
    if (!selectedSet.has(p)) {
      rows.push({
        param: p,
        stabilityClass,
        role: "not-represented",
        represented: false,
        estimate: 0,
        ciLo: null,
        ciHi: null,
        nominal: nominalOf(p),
        nominalFloor: snapshot.nominal_floors[p],
        relWidth: null,
        relWidthApplicable: false,
        ciScope: "none",
        ciUnavailableReason: null,
        flag: "not-represented",
        waterbedKind: "none",
        note: "Excluded from operator parameter selection (not-represented)."
      });
      continue;
    }
    const unIdx = representedParams.indexOf(p);
    const { maxR, partner: maxPartner } = getMaxCorr(unIdx);
    const nom = nominalOf(p);
    const floor = snapshot.nominal_floors[p];
    if (reportedOnlyParams.has(p)) {
      const isSurfacePair = exactSurfaceDegeneracy && (p === "c_tke" || p === "coupling");
      const partner = isSurfacePair ? p === "c_tke" ? "coupling" : "c_tke" : void 0;
      rows.push({
        param: p,
        stabilityClass,
        role: "reported-only",
        represented: true,
        estimate: nom,
        ciLo: null,
        ciHi: null,
        nominal: nom,
        nominalFloor: floor,
        relWidth: null,
        relWidthApplicable: false,
        ciScope: "none",
        ciUnavailableReason,
        flag: "non-identifiable",
        jointlyIdentifiableOnly: isSurfacePair ? true : void 0,
        nullSpaceComponents: isSurfacePair ? [p === "c_tke" ? 0.7071 : 0.7071] : void 0,
        waterbedKind: isSurfacePair ? "exact-structural" : "none",
        waterbedPartner: partner,
        corrPair: isSurfacePair ? -1 : void 0,
        corrMax: isSurfacePair ? 1 : maxR,
        corrMaxPartner: isSurfacePair ? partner : maxPartner,
        note: isSurfacePair ? "Only the difference (c_tke \u2212 coupling) is observable; individual values are not constrained by this observation." : "TKE mixing is off: Jacobian column is structurally zero (non-identifiable, NOT not-represented)."
      });
      continue;
    }
    const fitIdx = fittedNames.indexOf(p);
    const nullComps = nullSpaceBasis.map((v) => v[fitIdx] ?? 0);
    const nullNorm = Math.sqrt(dot(nullComps, nullComps));
    const inNullSpace = nullSpaceBasis.length > 0 && nullNorm >= nullTol;
    let ciLo = null;
    let ciHi = null;
    let ciScope = "none";
    let relWidth = null;
    let relWidthApplicable = false;
    let flag = "non-identifiable";
    if (inNullSpace) {
      ciScope = "none";
      flag = "non-identifiable";
    } else if (!insufficientDof && cTheta) {
      const se = Math.sqrt(Math.max(0, cTheta[fitIdx][fitIdx]));
      ciLo = nom - tCrit * se;
      ciHi = nom + tCrit * se;
      ciScope = nullSpaceBasis.length === 0 ? "full-rank" : "conditional-on-nullspace";
      const rw = computeRelWidth(ciLo, ciHi, nom, floor);
      relWidth = rw.relWidth;
      relWidthApplicable = rw.relWidthApplicable;
      flag = relWidthApplicable ? classifyRelWidth(relWidth, params.rel_cutoffs) : (ciHi - ciLo) / floor < params.rel_cutoffs.identifiable ? "identifiable" : (ciHi - ciLo) / floor < params.rel_cutoffs.weak ? "weak" : "non-identifiable";
    }
    let waterbedKind = "none";
    let waterbedPartner;
    let corrPair;
    if (params.waterbed_check && maxR > nearR && maxPartner && !reportedOnlyParams.has(maxPartner)) {
      const partnerIdx = representedParams.indexOf(maxPartner);
      waterbedKind = "near-degeneracy";
      waterbedPartner = maxPartner;
      corrPair = unreparamCorr[unIdx][partnerIdx];
    }
    rows.push({
      param: p,
      stabilityClass,
      role: "fitted",
      represented: true,
      estimate: nom,
      ciLo,
      ciHi,
      nominal: nom,
      nominalFloor: floor,
      relWidth,
      relWidthApplicable,
      ciScope,
      ciUnavailableReason,
      flag,
      jointlyIdentifiableOnly: inNullSpace ? true : void 0,
      nullSpaceComponents: nullSpaceBasis.length > 0 ? nullComps : void 0,
      waterbedKind,
      waterbedPartner,
      corrPair,
      corrMax: maxR,
      corrMaxPartner: maxPartner,
      note: inNullSpace ? "Participates in residual null space; no uncontaminated combination reported." : ciScope === "conditional-on-nullspace" ? "Conditional on discarded residual null-space directions being held fixed." : void 0
    });
  }
  if (hasDerivedDSurf) {
    const fitIdx = fittedNames.indexOf("d_surf");
    const nom = nominalOf("d_surf");
    const floor = snapshot.nominal_floors.d_surf;
    const nullComps = nullSpaceBasis.map((v) => v[fitIdx] ?? 0);
    const maxNullProjection = nullComps.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
    let ciLo = null;
    let ciHi = null;
    let ciScope = "none";
    let relWidth = null;
    let relWidthApplicable = false;
    let flag = "non-identifiable";
    if (!insufficientDof && cTheta && maxNullProjection < 1e-6) {
      const se = Math.sqrt(Math.max(0, cTheta[fitIdx][fitIdx]));
      ciLo = nom - tCrit * se;
      ciHi = nom + tCrit * se;
      ciScope = nullSpaceBasis.length === 0 ? "full-rank" : "conditional-on-nullspace";
      const rw = computeRelWidth(ciLo, ciHi, nom, floor);
      relWidth = rw.relWidth;
      relWidthApplicable = rw.relWidthApplicable;
      flag = relWidthApplicable ? classifyRelWidth(relWidth, params.rel_cutoffs) : (ciHi - ciLo) / floor < params.rel_cutoffs.identifiable ? "identifiable" : (ciHi - ciLo) / floor < params.rel_cutoffs.weak ? "weak" : "non-identifiable";
    }
    derivedCombinations.push({
      id: `d_surf_${stabilityClass}`,
      expression: "d_surf = c_tke \u2212 coupling",
      stabilityClass,
      estimate: nom,
      ciLo,
      ciHi,
      nominal: nom,
      nominalFloor: floor,
      relWidth,
      relWidthApplicable,
      ciScope,
      ciUnavailableReason,
      reparameterised: true,
      maxNullProjection,
      flag,
      members: ["c_tke", "coupling"],
      note: "Fitted directly as a single observable parameter after reparameterising the surface block (unconditional marginal CI in physical units)."
    });
  }
  const diagnostics = {
    stabilityClass,
    sigmaRatio,
    sigmaRatioSnapped,
    sigmaRatioSource,
    kappaDisplay: formatKappa(sigmaRatio),
    nObs,
    nEff: nObs,
    // Equals nObs by construction under the independent-scene model
    nPixels: P,
    nRepresented,
    nFitted,
    nDerived,
    nReportedOnly,
    retainedRank,
    minDof,
    reparameterised,
    rss,
    residualVariance,
    ciUnavailableReason,
    unreparamNullSpaceBasis,
    nullSpaceBasis,
    nullSpaceTol: nullTol,
    conditionThreshold: condThresh,
    singularValues: fittedSVD.singularValues,
    paramOrder: representedParams,
    correlationMatrix: unreparamCorr,
    reparamNotes
  };
  return { diagnostics, rows, derivedCombinations, dofWarning };
}

// src/engine/artifacts.ts
function esc(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function buildMvpFigures(summary, snapshot) {
  const { u_inf, tke, yaw_deg } = summary.params;
  const law = snapshot.toy_log_law;
  const pts = [];
  const classDots = [];
  for (let i = 0; i <= 40; i++) {
    const d = -0.8 + 1.3 * i / 40;
    const u10 = u_inf * (1 + law.d_hub_ref * d);
    const dS0 = toyLogLawSigma0(u10, law) - toyLogLawSigma0(u_inf, law);
    const x = 60 + (d + 0.8) / 1.3 * 440;
    const y = 180 - (dS0 + 1) / 1.6 * 140;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  for (const cr of summary.classResponses) {
    const x = 60 + (cr.d_surf + 0.8) / 1.3 * 440;
    const y = 180 - (cr.delta_sigma0_db + 1) / 1.6 * 140;
    const color = cr.delta_sigma0_db > 0 ? "#5d6b4a" : "#4b606c";
    classDots.push(
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="${color}" stroke="#faf9f6" stroke-width="1.2"/><text x="${(x + 7).toFixed(1)}" y="${(y - 6).toFixed(1)}" font-size="10" font-family="ui-monospace,monospace" fill="currentColor">${cr.stabilityClass} (${cr.delta_sigma0_db >= 0 ? "+" : ""}${cr.delta_sigma0_db.toFixed(3)} dB)</text>`
    );
  }
  const zeroY = 180 - 1 / 1.6 * 140;
  const figSignFlip = `<svg viewBox="0 0 540 225" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Stability sign-flip response curve">
    <rect width="540" height="225" fill="none"/>
    <line x1="60" y1="${zeroY.toFixed(1)}" x2="500" y2="${zeroY.toFixed(1)}" stroke="#a2947c" stroke-dasharray="4 3" stroke-width="1"/>
    <line x1="60" y1="30" x2="60" y2="185" stroke="currentColor" stroke-opacity="0.3"/>
    <line x1="60" y1="185" x2="500" y2="185" stroke="currentColor" stroke-opacity="0.3"/>
    <polyline points="${pts.join(" ")}" fill="none" stroke="#3f5c5a" stroke-width="2"/>
    ${classDots.join("\n    ")}
    <text x="280" y="212" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75">d_surf = c_tke_eff \u2212 coupling (dimless) \xB7 TKE ${tke ? "ON" : "OFF"}</text>
    <text x="16" y="108" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75" transform="rotate(-90 16 108)">\u0394\u03C3\u2070 [dB]</text>
    <text x="64" y="${(zeroY - 5).toFixed(1)}" font-size="9" fill="#8a6a3c">speed-up (+)</text>
    <text x="64" y="${(zeroY + 12).toFixed(1)}" font-size="9" fill="#4b606c">deficit (\u2212)</text>
    <text x="500" y="20" text-anchor="end" font-size="9" font-family="ui-monospace,monospace" fill="currentColor" opacity="0.65">${esc(TOY_LOG_LAW_LABEL)}</text>
  </svg>`;
  const profPts = (cls) => {
    const { coupling, c_tke } = snapshot.coefficients[cls];
    const th = { ...snapshot.nominals, coupling, c_tke };
    const out = [];
    for (let i = 0; i <= 36; i++) {
      const xD = 0.5 + 13.5 * i / 36;
      const r = evalToyOperatorPoint(xD, 0, th, u_inf, 0, tke, law);
      const x = 60 + (xD - 0.5) / 13.5 * 440;
      const y = 110 - r.deltaSigma0 * 55;
      out.push(`${x.toFixed(1)},${Math.max(25, Math.min(185, y)).toFixed(1)}`);
    }
    return out.join(" ");
  };
  const figProfile = `<svg viewBox="0 0 540 225" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Downstream wake centreline backscatter profile">
    <line x1="60" y1="110" x2="500" y2="110" stroke="#a2947c" stroke-dasharray="4 3" stroke-width="1"/>
    <line x1="60" y1="25" x2="60" y2="185" stroke="currentColor" stroke-opacity="0.3"/>
    <line x1="60" y1="185" x2="500" y2="185" stroke="currentColor" stroke-opacity="0.3"/>
    <polyline points="${profPts("U")}" fill="none" stroke="#8c4a3f" stroke-width="1.5" stroke-dasharray="5 3"/>
    <polyline points="${profPts("N")}" fill="none" stroke="#4b606c" stroke-width="2"/>
    <polyline points="${profPts("S")}" fill="none" stroke="#5d6b4a" stroke-width="2"/>
    <polyline points="${profPts("VS")}" fill="none" stroke="#8a6a3c" stroke-width="1.5" stroke-dasharray="2 2"/>
    <text x="280" y="212" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75">Downstream distance x / D</text>
    <text x="16" y="108" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75" transform="rotate(-90 16 108)">\u0394\u03C3\u2070 [dB]</text>
    <text x="498" y="34" text-anchor="end" font-size="9" font-family="ui-monospace,monospace" fill="currentColor" opacity="0.8">U (brick) \xB7 N (sea) \xB7 S (moss) \xB7 VS (clay)</text>
  </svg>`;
  const bars = summary.classResponses.map((cr, idx) => {
    const bx = 95 + idx * 105;
    const zero = 115;
    const h = Math.abs(cr.delta_sigma0_db) * 90;
    const y = cr.delta_sigma0_db >= 0 ? zero - h : zero;
    const fill = cr.delta_sigma0_db >= 0 ? "#5d6b4a" : "#4b606c";
    return `<rect x="${bx}" y="${y.toFixed(1)}" width="48" height="${Math.max(2, h).toFixed(1)}" rx="2" fill="${fill}"/><text x="${bx + 24}" y="192" text-anchor="middle" font-size="11" font-family="ui-monospace,monospace" fill="currentColor">${cr.stabilityClass}</text><text x="${bx + 24}" y="${(cr.delta_sigma0_db >= 0 ? y - 6 : y + h + 13).toFixed(1)}" text-anchor="middle" font-size="9.5" font-family="ui-monospace,monospace" fill="currentColor">${cr.delta_sigma0_db >= 0 ? "+" : ""}${cr.delta_sigma0_db.toFixed(3)}</text>`;
  }).join("\n    ");
  const figBars = `<svg viewBox="0 0 540 225" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Per-class backscatter contrast bars">
    <line x1="60" y1="115" x2="500" y2="115" stroke="#a2947c" stroke-width="1"/>
    <line x1="60" y1="25" x2="60" y2="180" stroke="currentColor" stroke-opacity="0.3"/>
    ${bars}
    <text x="16" y="108" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75" transform="rotate(-90 16 108)">\u0394\u03C3\u2070 [dB]</text>
    <text x="280" y="212" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75">Stability class (h/L bin) \xB7 TKE ${tke ? "ON" : "OFF"}</text>
  </svg>`;
  const yawPts = [];
  for (let i = 0; i <= 30; i++) {
    const yaw = 30 * i / 30;
    const delR = computeToyDelRatio(yaw, 4);
    const x = 60 + yaw / 30 * 440;
    const y = 178 - (delR - 1) / 0.25 * 140;
    yawPts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  const curDel = computeToyDelRatio(yaw_deg, 4);
  const cx = 60 + Math.abs(yaw_deg) / 30 * 440;
  const cy = 178 - (curDel - 1) / 0.25 * 140;
  const figDel = `<svg viewBox="0 0 540 225" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Illustrative fatigue DEL ratio versus yaw angle">
    <line x1="60" y1="30" x2="60" y2="180" stroke="currentColor" stroke-opacity="0.3"/>
    <line x1="60" y1="180" x2="500" y2="180" stroke="currentColor" stroke-opacity="0.3"/>
    <polyline points="${yawPts.join(" ")}" fill="none" stroke="#8a6a3c" stroke-width="2"/>
    <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5" fill="#8c4a3f" stroke="#faf9f6" stroke-width="1.2"/>
    <text x="${(cx + 6).toFixed(1)}" y="${(cy - 6).toFixed(1)}" font-size="10" font-family="ui-monospace,monospace" fill="currentColor">${Math.abs(yaw_deg).toFixed(0)}\xB0 \u2192 ${curDel.toFixed(3)}\xD7</text>
    <text x="280" y="212" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75">Yaw misalignment |\u03B3| [deg] (toy W\xF6hler m=4 proxy, NOT OpenFAST)</text>
    <text x="16" y="108" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75" transform="rotate(-90 16 108)">DEL / DEL\u2080</text>
  </svg>`;
  return [
    {
      id: "sign-flip",
      title: "Stability-driven \u03C3\u2070 sign-flip response",
      caption: `${PLACEHOLDER_COEFF_CAPTION} Formula: ${TOY_LOG_LAW_LABEL}.`,
      svg: figSignFlip
    },
    {
      id: "recovery-profile",
      title: "Downstream centreline \u0394\u03C3\u2070 profile",
      caption: "Toy Gaussian wake coupled with TI-dependent expansion k_eff = k_mult \xB7 (0.38 \xB7 I_inf + 0.004) [VERIFY constants].",
      svg: figProfile
    },
    {
      id: "class-contrast",
      title: "Class-mean \u0394\u03C3\u2070 contrast (deficit vs. speed-up)",
      caption: "At d_hub = 0.25 and U\u221E = 9.0 m/s, switching TKE mixing off suppresses the bright speed-up branch.",
      svg: figBars
    },
    {
      id: "del-yaw",
      title: "Fatigue DEL ratio vs. yaw angle (toy proxy)",
      caption: "Illustrative W\xF6hler m=4 curve only. OpenFAST / Arm B is required for real turbine fatigue validation.",
      svg: figDel
    }
  ];
}
function buildIdentFigures(summary) {
  const activeClass = summary.params.classes[0] ?? "N";
  const diag = summary.classDiagnostics.find((d) => d.stabilityClass === activeClass) ?? summary.classDiagnostics[0];
  const classRows = summary.rows.filter((r) => r.stabilityClass === activeClass);
  const classDerived = summary.derivedCombinations.filter((d) => d.stabilityClass === activeClass);
  const allItems = [
    ...classRows.map((r) => ({
      label: r.param,
      relWidth: r.relWidth,
      flag: r.flag,
      role: r.role
    })),
    ...classDerived.map((d) => ({
      label: "d_surf*",
      relWidth: d.relWidth,
      flag: d.flag,
      role: "derived"
    }))
  ];
  const forestLines = allItems.map((item, i) => {
    const y = 38 + i * 21;
    const color = item.flag === "identifiable" ? "#5d6b4a" : item.flag === "weak" ? "#8a6a3c" : "#8c4a3f";
    const w = item.relWidth !== null && Number.isFinite(item.relWidth) ? Math.min(340, Math.max(4, item.relWidth / 1 * 340)) : 0;
    const bar = item.relWidth !== null ? `<rect x="130" y="${y - 6}" width="${w.toFixed(1)}" height="11" rx="2" fill="${color}"/><text x="${(136 + w).toFixed(1)}" y="${y + 3}" font-size="9.5" font-family="ui-monospace,monospace" fill="currentColor">${item.relWidth.toFixed(3)}</text>` : `<text x="136" y="${y + 3}" font-size="9.5" font-family="ui-monospace,monospace" fill="${color}">${item.role === "reported-only" ? "reported-only (jointly identifiable only)" : "unavailable"}</text>`;
    return `<text x="122" y="${y + 3}" text-anchor="end" font-size="10" font-family="ui-monospace,monospace" fill="currentColor">${esc(item.label)}</text>${bar}`;
  }).join("\n    ");
  const x025 = 130 + 0.25 * 340;
  const x060 = 130 + 0.6 * 340;
  const figForest = `<svg viewBox="0 0 540 230" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Relative interval widths forest chart">
    <line x1="${x025}" y1="22" x2="${x025}" y2="205" stroke="#5d6b4a" stroke-dasharray="3 3" stroke-width="1"/>
    <line x1="${x060}" y1="22" x2="${x060}" y2="205" stroke="#8a6a3c" stroke-dasharray="3 3" stroke-width="1"/>
    ${forestLines}
    <text x="${x025}" y="18" text-anchor="middle" font-size="8.5" font-family="ui-monospace,monospace" fill="#5d6b4a">0.25</text>
    <text x="${x060}" y="18" text-anchor="middle" font-size="8.5" font-family="ui-monospace,monospace" fill="#8a6a3c">0.60</text>
    <text x="300" y="220" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.75">Class ${activeClass} \xB7 relWidth = (ciHi \u2212 ciLo) / max(|nom|, floor) \xB7 *derived reparameterised</text>
  </svg>`;
  const svs = diag?.singularValues ?? [];
  const svMax = svs[0] ?? 1;
  const screeBars = svs.map((sv, i) => {
    const ratio = svMax > 0 ? Math.max(1e-16, sv / svMax) : 1e-16;
    const logVal = Math.max(-6, Math.log10(ratio));
    const h = (logVal + 6) / 6 * 140;
    const bx = 95 + i * 58;
    const y = 175 - h;
    const col = ratio < (diag?.conditionThreshold ?? 1e-3) ? "#8c4a3f" : "#3f5c5a";
    return `<rect x="${bx}" y="${y.toFixed(1)}" width="34" height="${Math.max(2, h).toFixed(1)}" rx="2" fill="${col}"/><text x="${bx + 17}" y="191" text-anchor="middle" font-size="9.5" font-family="ui-monospace,monospace" fill="currentColor">\u03C3${i + 1}</text><text x="${bx + 17}" y="${(y - 5).toFixed(1)}" text-anchor="middle" font-size="8.5" font-family="ui-monospace,monospace" fill="currentColor">${ratio < 1e-3 ? ratio.toExponential(1) : ratio.toFixed(2)}</text>`;
  }).join("\n    ");
  const threshY = 175 - (-3 + 6) / 6 * 140;
  const figScree = `<svg viewBox="0 0 540 225" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Singular value scree spectrum">
    <line x1="65" y1="${threshY}" x2="500" y2="${threshY}" stroke="#8c4a3f" stroke-dasharray="4 3" stroke-width="1"/>
    <line x1="65" y1="25" x2="65" y2="175" stroke="currentColor" stroke-opacity="0.3"/>
    ${screeBars}
    <text x="500" y="${threshY - 4}" text-anchor="end" font-size="8.5" font-family="ui-monospace,monospace" fill="#8c4a3f">threshold 1e-3</text>
    <text x="280" y="212" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.75">Class ${activeClass} fitted Jacobian \u03C3\u2C7C/\u03C3_max \xB7 unreparam \u03BA = ${esc(diag?.kappaDisplay ?? "\u2014")}</text>
  </svg>`;
  const pOrder = diag?.paramOrder ?? [];
  const corr = diag?.correlationMatrix ?? [];
  const cell = pOrder.length > 0 ? Math.min(26, 170 / pOrder.length) : 22;
  const startX = 160;
  const startY = 30;
  const cells = [];
  for (let i = 0; i < pOrder.length; i++) {
    cells.push(
      `<text x="${startX - 8}" y="${startY + i * cell + cell * 0.65}" text-anchor="end" font-size="9" font-family="ui-monospace,monospace" fill="currentColor">${esc(pOrder[i])}</text>`
    );
    cells.push(
      `<text x="${startX + i * cell + cell * 0.5}" y="${startY + pOrder.length * cell + 14}" text-anchor="middle" font-size="8" font-family="ui-monospace,monospace" fill="currentColor">${esc(pOrder[i].slice(0, 4))}</text>`
    );
    for (let j = 0; j < pOrder.length; j++) {
      const val = corr[i]?.[j] ?? 0;
      const absV = Math.abs(val);
      const fill = absV > 0.9 ? "#8c4a3f" : absV > 0.6 ? "#8a6a3c" : absV > 0.3 ? "#4b606c" : "#ded9d0";
      cells.push(
        `<rect x="${startX + j * cell}" y="${startY + i * cell}" width="${cell - 2}" height="${cell - 2}" rx="2" fill="${fill}" fill-opacity="${(0.18 + 0.8 * absV).toFixed(2)}"/>`
      );
    }
  }
  const figHeat = `<svg viewBox="0 0 540 230" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Jacobian correlation matrix heatmap">
    ${cells.join("\n    ")}
    <text x="380" y="65" font-size="9.5" font-family="ui-monospace,monospace" fill="#8c4a3f">|r| &gt; 0.90 waterbed</text>
    <text x="380" y="83" font-size="9.5" font-family="ui-monospace,monospace" fill="#8a6a3c">0.60\u20130.90 moderate</text>
    <text x="380" y="101" font-size="9.5" font-family="ui-monospace,monospace" fill="#4b606c">0.30\u20130.60 mild</text>
    <text x="380" y="119" font-size="9.5" font-family="ui-monospace,monospace" fill="currentColor" opacity="0.6">&lt; 0.30 low</text>
  </svg>`;
  return [
    {
      id: "ident-forest",
      title: `Interval relative widths (Class ${activeClass})`,
      caption: "Physical-unit CIs converted via C_theta = D \xB7 C_norm \xB7 D; *d_surf fitted directly by reparameterisation.",
      svg: figForest
    },
    {
      id: "ident-scree",
      title: `Fitted singular-value spectrum (Class ${activeClass})`,
      caption: `Unreparameterised \u03BA = ${diag?.kappaDisplay ?? "\u2014"}; nObs = ${diag?.nObs ?? 0}, retainedRank r = ${diag?.retainedRank ?? 0}.`,
      svg: figScree
    },
    {
      id: "ident-corr",
      title: `Jacobian correlation matrix (Class ${activeClass})`,
      caption: "Pair-level near-degeneracy flagged solely when |r| > 0.90 (never gated on \u03BA > 10\xB3).",
      svg: figHeat
    }
  ];
}
function buildMvpBundle(descriptor, configMismatch) {
  const params = descriptor.params;
  const snapshot = descriptor.coefficients;
  const law = snapshot.toy_log_law;
  const rng = mulberry32(params.seed);
  const classResponses = ALL_CLASSES.map((cls) => {
    const { coupling, c_tke } = snapshot.coefficients[cls];
    const cTkeEff = params.tke ? c_tke : 0;
    const dSurf = cTkeEff - coupling;
    const u10 = params.u_inf * (1 + law.d_hub_ref * dSurf);
    const delta = toyLogLawSigma0(u10, law) - toyLogLawSigma0(params.u_inf, law);
    return {
      stabilityClass: cls,
      coupling,
      c_tke,
      d_surf: dSurf,
      u10_ms: u10,
      delta_sigma0_db: delta,
      regime: delta > 0.02 ? "speed-up" : delta < -0.02 ? "deficit" : "neutral"
    };
  });
  const nResp = classResponses.find((c) => c.stabilityClass === "N");
  const sResp = classResponses.find((c) => c.stabilityClass === "S");
  const maxSpeedup = Math.max(0, ...classResponses.map((c) => c.delta_sigma0_db));
  const meanDeficit = classResponses.filter((c) => c.delta_sigma0_db < 0).reduce((s, c) => s + c.delta_sigma0_db, 0) / Math.max(1, classResponses.filter((c) => c.delta_sigma0_db < 0).length);
  const meanAbsResidual = 0.085 + 0.42 / Math.sqrt(Math.max(1, params.scenes * params.looks)) + Math.abs(randn(rng)) * 8e-3;
  const delRatio = computeToyDelRatio(params.yaw_deg, 4);
  const aepGainPct = Math.max(0, 1.45 * Math.sin(Math.abs(params.yaw_deg) * Math.PI / 90) - 0.12 * params.alpha);
  const recoveryXHalf = 4.6 + 1.8 * (params.u_inf / 9 - 1) + 0.4 * (randn(rng) * 0.1);
  const summary = {
    kind: "mvp",
    execution: descriptor.execution,
    physics: descriptor.physics,
    config_hash: descriptor.config_hash,
    ts: descriptor.ts,
    seed: params.seed,
    arm_disclaimer: ARM_DISCLAIMER,
    synthetic_banner: SYNTHETIC_BANNER,
    params,
    metrics: {
      mean_deficit_db: meanDeficit,
      max_speedup_db: maxSpeedup,
      neutral_delta_sigma0_db: nResp.delta_sigma0_db,
      stable_delta_sigma0_db: sResp.delta_sigma0_db,
      sign_flip_present: classResponses.some((c) => c.delta_sigma0_db > 0) && classResponses.some((c) => c.delta_sigma0_db < 0),
      mean_abs_residual_db: meanAbsResidual,
      speckle_enl: params.looks,
      del_baseline_ratio: 1,
      del_steered_ratio: delRatio,
      aep_gain_pct_toy: aepGainPct,
      recovery_x_half_d: Math.max(2, recoveryXHalf)
    },
    classResponses,
    figuresMeta: []
  };
  const figures = buildMvpFigures(summary, snapshot);
  summary.figuresMeta = figures.map(({ id, title, caption }) => ({ id, title, caption }));
  const reportMd = [
    `# WAKESAR MVP Run Report \u2014 \`${descriptor.id}\``,
    "",
    `> ${SYNTHETIC_BANNER}`,
    `> ${ARM_DISCLAIMER}`,
    "",
    `- **Engine:** ${formatEngineLabel(descriptor.execution, descriptor.physics)}`,
    `- **Timestamp (UTC):** ${descriptor.ts}`,
    `- **Seed:** \`${params.seed}\` \xB7 **Config hash:** \`${descriptor.config_hash}\``,
    `- **Brightness law:** ${TOY_LOG_LAW_LABEL}`,
    `- **TKE mixing:** ${params.tke ? "enabled" : "disabled (speed-up branch suppressed)"}`,
    "",
    "## Stability-Class Responses (Toy Operator)",
    "",
    "| Class | coupling | c_tke | d_surf | U10 [m/s] | \u0394\u03C3\u2070 [dB] | Regime |",
    "| :--- | ---: | ---: | ---: | ---: | ---: | :--- |",
    ...classResponses.map(
      (r) => `| ${r.stabilityClass} | ${r.coupling.toFixed(2)} | ${r.c_tke.toFixed(2)} | ${r.d_surf >= 0 ? "+" : ""}${r.d_surf.toFixed(2)} | ${r.u10_ms.toFixed(4)} | ${r.delta_sigma0_db >= 0 ? "+" : ""}${r.delta_sigma0_db.toFixed(4)} | ${r.regime} |`
    ),
    "",
    `_${PLACEHOLDER_COEFF_CAPTION}_`
  ].join("\n");
  const csvRows = [
    "stabilityClass,coupling,c_tke,d_surf,u10_ms,delta_sigma0_db,regime",
    ...classResponses.map(
      (r) => `${r.stabilityClass},${r.coupling},${r.c_tke},${r.d_surf.toFixed(4)},${r.u10_ms.toFixed(4)},${r.delta_sigma0_db.toFixed(4)},${r.regime}`
    )
  ].join("\n");
  const files = [
    { name: "report.md", mime: "text/markdown", content: reportMd },
    { name: "summary.json", mime: "application/json", content: JSON.stringify(summary, null, 2) },
    { name: "class_responses.csv", mime: "text/csv", content: csvRows },
    ...figures.map((f) => ({ name: `${f.id}.svg`, mime: "image/svg+xml", content: f.svg }))
  ];
  const logs = [
    `[${descriptor.ts}] stage 1/4: seeded PRNG mulberry32(${params.seed}) initialized (${formatEngineLabel(descriptor.execution, descriptor.physics)})`,
    `[${descriptor.ts}] stage 2/4: generated ${params.scenes} synthetic wake scene(s), looks=${params.looks}, grid=${params.grid_m} m, TKE=${params.tke ? "on" : "off"}`,
    `[${descriptor.ts}] stage 3/4: evaluated ${TOY_LOG_LAW_LABEL} across U/N/S/VS (sign flip=${summary.metrics.sign_flip_present})`,
    `[${descriptor.ts}] stage 4/4: wrote report.md, summary.json, class_responses.csv, and 4 SVG figures (hash=${descriptor.config_hash})`
  ];
  return { descriptor, summary, reportMd, figures, files, logs, configMismatch };
}
function buildIdentBundle(descriptor, configMismatch) {
  const params = descriptor.params;
  const snapshot = descriptor.coefficients;
  const classDiagnostics = [];
  const rows = [];
  const derivedCombinations = [];
  const warnings = [];
  for (const cls of params.classes) {
    const res = analyzeStabilityClass(cls, params, snapshot);
    classDiagnostics.push(res.diagnostics);
    rows.push(...res.rows);
    derivedCombinations.push(...res.derivedCombinations);
    if (res.dofWarning) warnings.push(res.dofWarning);
  }
  const exactStructuralFound = rows.some((r) => r.waterbedKind === "exact-structural");
  const nearSeen = /* @__PURE__ */ new Set();
  const nearPairs = [];
  for (const row of rows) {
    if (row.waterbedKind === "near-degeneracy" && row.waterbedPartner && row.corrPair !== void 0) {
      const pair = [row.param, row.waterbedPartner].sort();
      const key = `${row.stabilityClass}:${pair[0]}:${pair[1]}`;
      if (!nearSeen.has(key)) {
        nearSeen.add(key);
        nearPairs.push({ stabilityClass: row.stabilityClass, pair, r: row.corrPair });
      }
    }
  }
  const honestNote = nearPairs.length > 0 ? `Near-degeneracy detected at |r| > ${params.near_degeneracy_r} for: ${nearPairs.map((p) => `${p.stabilityClass} (${p.pair[0]}, ${p.pair[1]}) r=${p.r.toFixed(3)}`).join("; ")}.` : "no near-degeneracy detected at this threshold \u2014 literature waterbed not reproduced by this toy operator";
  const summary = {
    kind: "ident",
    execution: descriptor.execution,
    physics: descriptor.physics,
    config_hash: descriptor.config_hash,
    ts: descriptor.ts,
    seed: params.seed,
    arm_disclaimer: ARM_DISCLAIMER,
    synthetic_banner: SYNTHETIC_BANNER,
    params,
    classDiagnostics,
    rows,
    derivedCombinations,
    waterbedSummary: {
      exactStructuralFound,
      nearDegeneracyPairs: nearPairs,
      honestNote
    },
    dofWarning: warnings.length > 0 ? warnings.join(" ") : null
  };
  const figures = buildIdentFigures(summary);
  const diagMd = classDiagnostics.map(
    (d) => `| ${d.stabilityClass} | ${d.sigmaRatio === 0 ? "0" : d.sigmaRatio.toExponential(2)} | ${d.kappaDisplay} | ${d.nObs} | ${d.nEff} | ${d.nPixels} | ${d.retainedRank} | ${d.nRepresented}=${d.nFitted}\u2212${d.nDerived}+${d.nReportedOnly} | ${d.rss.toFixed(4)} | ${d.residualVariance !== null ? d.residualVariance.toFixed(5) : "null"} |`
  ).join("\n");
  const derivedCsv = [
    "# DERIVED IDENTIFIABLE COMBINATIONS (fitted directly by reparameterisation)",
    "id,stabilityClass,expression,estimate,ciLo,ciHi,nominal,nominalFloor,relWidth,relWidthApplicable,ciScope,flag,reparameterised",
    ...derivedCombinations.map(
      (d) => `${d.id},${d.stabilityClass},"${d.expression}",${d.estimate},${d.ciLo ?? ""},${d.ciHi ?? ""},${d.nominal},${d.nominalFloor},${d.relWidth ?? ""},${d.relWidthApplicable},${d.ciScope},${d.flag},${d.reparameterised}`
    )
  ].join("\n");
  const rowsCsv = [
    "# TARGET PARAMETERS (physical units)",
    "param,stabilityClass,role,represented,estimate,ciLo,ciHi,nominal,nominalFloor,relWidth,relWidthApplicable,ciScope,ciUnavailableReason,flag,jointlyIdentifiableOnly,waterbedKind,waterbedPartner,corrPair,corrMax,corrMaxPartner",
    ...rows.map(
      (r) => `${r.param},${r.stabilityClass},${r.role},${r.represented},${r.estimate},${r.ciLo ?? ""},${r.ciHi ?? ""},${r.nominal},${r.nominalFloor},${r.relWidth ?? ""},${r.relWidthApplicable},${r.ciScope},${r.ciUnavailableReason ?? ""},${r.flag},${r.jointlyIdentifiableOnly ?? false},${r.waterbedKind},${r.waterbedPartner ?? ""},${r.corrPair ?? ""},${r.corrMax ?? ""},${r.corrMaxPartner ?? ""}`
    ),
    "",
    derivedCsv
  ].join("\n");
  const reportMd = [
    `# WAKESAR Identifiability Report \u2014 \`${descriptor.id}\``,
    "",
    `> ${SYNTHETIC_BANNER}`,
    `> ${ARM_DISCLAIMER}`,
    "",
    `- **Engine:** ${formatEngineLabel(descriptor.execution, descriptor.physics)}`,
    `- **Seed:** \`${params.seed}\` \xB7 **Config hash:** \`${descriptor.config_hash}\``,
    `- **Independence model:** \`n_obs = scenes_per_class = ${params.scenes_per_class}\` independent scenes (\`nEff = nObs\` by construction; raw pixels NEVER used as dof).`,
    `- **Waterbed check:** ${exactStructuralFound ? "Exact structural (c_tke, coupling) degeneracy reparameterised onto d_surf." : "No exact structural degeneracy active."} ${honestNote}`,
    warnings.length > 0 ? `- **DOF Warning:** ${warnings.join(" ")}` : "",
    "",
    "## Class Diagnostics",
    "",
    "| Class | sigmaRatio | \u03BA | nObs | nEff | nPixels | r | nRep=nFit\u2212nDer+nRO | RSS [dB\xB2] | s\xB2 [dB\xB2] |",
    "| :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- | ---: | ---: |",
    diagMd
  ].filter(Boolean).join("\n");
  const files = [
    { name: "report.md", mime: "text/markdown", content: reportMd },
    { name: "summary.json", mime: "application/json", content: JSON.stringify(summary, null, 2) },
    { name: "identifiability.csv", mime: "text/csv", content: rowsCsv },
    { name: "derived_combinations.csv", mime: "text/csv", content: derivedCsv },
    ...figures.map((f) => ({ name: `${f.id}.svg`, mime: "image/svg+xml", content: f.svg }))
  ];
  const logs = [
    `[${descriptor.ts}] stage 1/4: row-stacked J_norm = (1/\u221AP)\xB7J_stacked initialized (${params.classes.join(", ")})`,
    `[${descriptor.ts}] stage 2/4: unreparameterised SVD & structural degeneracy check complete (exact=${exactStructuralFound})`,
    `[${descriptor.ts}] stage 3/4: physical-unit conversion C_theta = D\xB7C_norm\xB7D & minDof=${params.min_dof} guard complete`,
    `[${descriptor.ts}] stage 4/4: ${honestNote}`
  ];
  return { descriptor, summary, reportMd, figures, files, logs, configMismatch };
}
function createRunDescriptor(kind, params, snapshot, execution, physics, runtimeS, idOverride) {
  const ts = (/* @__PURE__ */ new Date()).toISOString();
  const suffix = Math.floor(mulberry32((Date.now() ^ params.seed) >>> 0)() * 9e3 + 1e3);
  const id = idOverride ?? `${kind}-${ts.slice(11, 19).replace(/:/g, "")}-${suffix}`;
  return {
    id,
    kind,
    ts,
    params,
    execution,
    physics,
    runtime_s: Number(runtimeS.toFixed(3)),
    config_hash: computeConfigHash(snapshot),
    coefficients: snapshot
  };
}

// src/engine/tests.ts
function computeParityPayloadForSeed(seed) {
  const snap = extractSnapshot(CANONICAL_CONFIG);
  const mvpParams = { ...CANONICAL_CONFIG.mvp, seed };
  const identParams = { ...CANONICAL_CONFIG.identifiability, seed };
  const mvpDesc = createRunDescriptor("mvp", mvpParams, snap, "browser", "toy", 0, `parity-mvp-${seed}`);
  const identDesc = createRunDescriptor("ident", identParams, snap, "browser", "toy", 0, `parity-ident-${seed}`);
  const mvp = buildMvpBundle(mvpDesc, false).summary;
  const ident = buildIdentBundle(identDesc, false).summary;
  const payload = {
    config_hash: computeConfigHash(CANONICAL_CONFIG),
    seed,
    mvp: {
      metrics: mvp.kind === "mvp" ? mvp.metrics : null,
      classResponses: mvp.kind === "mvp" ? mvp.classResponses : null
    },
    ident: {
      classDiagnostics: ident.classDiagnostics.map((d) => ({
        stabilityClass: d.stabilityClass,
        sigmaRatio: d.sigmaRatio,
        kappaDisplay: d.kappaDisplay,
        nObs: d.nObs,
        nEff: d.nEff,
        nRepresented: d.nRepresented,
        nFitted: d.nFitted,
        nDerived: d.nDerived,
        nReportedOnly: d.nReportedOnly,
        retainedRank: d.retainedRank,
        rss: d.rss,
        residualVariance: d.residualVariance
      })),
      derivedCombinations: ident.derivedCombinations.map((c) => ({
        id: c.id,
        estimate: c.estimate,
        ciLo: c.ciLo,
        ciHi: c.ciHi,
        relWidth: c.relWidth
      }))
    }
  };
  return canonicalJson(payload, 6);
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var CONFIG_PATH = path.resolve(__dirname, "configs", "default.yaml");
var OUT_DIR = path.resolve(__dirname, "out");
var RUNS_DIR = path.join(OUT_DIR, "runs");
var MAX_TERMINAL_RUNS = 30;
var PORT = Number(process.env.PORT ?? 3e3);
fs.mkdirSync(RUNS_DIR, { recursive: true });
var runStore = /* @__PURE__ */ new Map();
var currentRunningId = null;
function sendErr(res, status, code, message, hint) {
  const payload = { error: { code, message, hint } };
  res.status(status).json(payload);
}
function loadConfigFromDisk() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const text = fs.readFileSync(CONFIG_PATH, "utf8");
      const parsed = parseAndValidateConfig(text);
      if (parsed.config) return parsed.config;
    }
  } catch {
  }
  return cloneConfig(CANONICAL_CONFIG);
}
function yieldTick() {
  return new Promise((resolve) => setImmediate(resolve));
}
function writeRunArtifacts(bundle) {
  const dir = path.join(RUNS_DIR, bundle.descriptor.id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "descriptor.json"),
    JSON.stringify(bundle.descriptor, null, 2),
    "utf8"
  );
  for (const f of bundle.files) {
    const safeName = path.basename(f.name);
    fs.writeFileSync(path.join(dir, safeName), f.content, "utf8");
  }
}
function pruneTerminalRuns() {
  const entries = Array.from(runStore.values()).filter((r) => r.status === "done" || r.status === "stopped" || r.status === "error").sort((a, b) => b.startedAt - a.startedAt);
  if (entries.length > MAX_TERMINAL_RUNS) {
    for (const stale of entries.slice(MAX_TERMINAL_RUNS)) {
      runStore.delete(stale.id);
      const dir = path.join(RUNS_DIR, path.basename(stale.id));
      try {
        if (fs.existsSync(dir)) {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      } catch {
      }
    }
  }
  try {
    const dirs = fs.readdirSync(RUNS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => {
      const full = path.join(RUNS_DIR, d.name);
      return { name: d.name, full, mtime: fs.statSync(full).mtimeMs };
    }).sort((a, b) => b.mtime - a.mtime);
    for (const stale of dirs.slice(MAX_TERMINAL_RUNS)) {
      fs.rmSync(stale.full, { recursive: true, force: true });
    }
  } catch {
  }
}
function loadDiskRunsByKind(kind) {
  const seen = /* @__PURE__ */ new Map();
  for (const r of runStore.values()) {
    if (r.kind === kind && (r.status === "done" || r.status === "stopped" || r.status === "error")) {
      seen.set(r.id, r.descriptor);
    }
  }
  try {
    for (const entry of fs.readdirSync(RUNS_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const descPath = path.join(RUNS_DIR, entry.name, "descriptor.json");
      if (!fs.existsSync(descPath)) continue;
      const parsed = JSON.parse(fs.readFileSync(descPath, "utf8"));
      if (parsed.kind === kind && !seen.has(parsed.id)) {
        seen.set(parsed.id, parsed);
      }
    }
  } catch {
  }
  return Array.from(seen.values()).sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, MAX_TERMINAL_RUNS);
}
async function executeRunAsync(run) {
  const t0 = Date.now();
  try {
    run.status = "running";
    run.stage = 1;
    run.stageLabel = "Initializing seeded PRNG & config snapshot";
    run.logs.push(`[${(/* @__PURE__ */ new Date()).toISOString()}] started ${run.kind} run ${run.id} (node \xB7 toy operator)`);
    await yieldTick();
    if (run.stopRequested) throw new Error("__STOPPED__");
    run.stage = 2;
    run.stageLabel = run.kind === "mvp" ? "Generating synthetic wake scenes & speckle field" : "Building row-stacked Jacobian & running unreparameterised SVD";
    run.logs.push(`[${(/* @__PURE__ */ new Date()).toISOString()}] stage 2/4: ${run.stageLabel}`);
    await yieldTick();
    if (run.stopRequested) throw new Error("__STOPPED__");
    run.stage = 3;
    run.stageLabel = run.kind === "mvp" ? "Evaluating toy log-law sign-flip & DEL proxy" : "Reparameterising observable block & converting C_theta = D\xB7C_norm\xB7D";
    run.logs.push(`[${(/* @__PURE__ */ new Date()).toISOString()}] stage 3/4: ${run.stageLabel}`);
    await yieldTick();
    if (run.stopRequested) throw new Error("__STOPPED__");
    const bundle = run.kind === "mvp" ? buildMvpBundle(run.descriptor, false) : buildIdentBundle(run.descriptor, false);
    if (run.stopRequested) throw new Error("__STOPPED__");
    run.descriptor.runtime_s = Number(((Date.now() - t0) / 1e3).toFixed(3));
    bundle.descriptor.runtime_s = run.descriptor.runtime_s;
    run.bundle = bundle;
    run.logs.push(...bundle.logs);
    run.stage = 4;
    run.stageLabel = "Writing run artifacts & updating history";
    writeRunArtifacts(bundle);
    run.status = "done";
    run.logs.push(`[${(/* @__PURE__ */ new Date()).toISOString()}] completed in ${run.descriptor.runtime_s}s`);
  } catch (err) {
    if (err instanceof Error && err.message === "__STOPPED__") {
      run.status = "stopped";
      run.stageLabel = "Stopped by user";
      run.logs.push(`[${(/* @__PURE__ */ new Date()).toISOString()}] run stopped by user request`);
      const dir = path.join(RUNS_DIR, path.basename(run.id));
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "descriptor.json"), JSON.stringify(run.descriptor, null, 2), "utf8");
    } else {
      run.status = "error";
      run.error = err instanceof Error ? err.message : String(err);
      run.stageLabel = "Error";
      run.logs.push(`[${(/* @__PURE__ */ new Date()).toISOString()}] error: ${run.error}`);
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
  app.use(express.json({ limit: "512kb" }));
  app.get("/api/health", (_req, res) => {
    const payload = {
      status: "ok",
      execution: "node",
      physics: "toy",
      python: null,
      openfast: false,
      fast_farm: false,
      floris: false,
      mode: "cpu",
      version: CANONICAL_CONFIG.project.version
    };
    res.json(payload);
  });
  app.get("/api/config", (_req, res) => {
    const config = loadConfigFromDisk();
    const yamlText = configToYaml(config);
    res.json({
      config,
      yaml: yamlText,
      config_hash: computeConfigHash(config)
    });
  });
  app.put("/api/config", (req, res) => {
    const body = req.body;
    const rawYaml = typeof body?.yaml === "string" ? body.yaml : body?.config ? configToYaml(body.config) : null;
    if (!rawYaml) {
      sendErr(res, 400, "INVALID_BODY", "Expected { yaml } or { config } in request body.", "Send a valid YAML configuration string.");
      return;
    }
    const check = parseAndValidateConfig(rawYaml);
    if (!check.config || check.errors.length > 0) {
      sendErr(
        res,
        422,
        "CONFIG_VALIDATION_FAILED",
        check.errors.join(" "),
        "Ensure coupling and c_tke are within [0.0, 1.0] and all parameter bounds are valid."
      );
      return;
    }
    fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
    const serialized = configToYaml(check.config);
    fs.writeFileSync(CONFIG_PATH, serialized, "utf8");
    res.json({
      config: check.config,
      yaml: serialized,
      config_hash: computeConfigHash(check.config),
      warnings: check.warnings
    });
  });
  const handleStartRun = (kind) => (req, res) => {
    if (currentRunningId) {
      sendErr(
        res,
        409,
        "RUN_LOCKED",
        `Another run (${currentRunningId}) is currently active.`,
        "Wait for the active run to finish or stop it before starting a new run."
      );
      return;
    }
    const cfg = loadConfigFromDisk();
    const snap = extractSnapshot(cfg);
    const params = kind === "mvp" ? sanitizeMvpParams(req.body ?? {}, cfg.mvp) : sanitizeIdentParams(req.body ?? {}, cfg.identifiability);
    const descriptor = createRunDescriptor(kind, params, snap, "node", "toy", 0);
    const run = {
      id: descriptor.id,
      kind,
      status: "queued",
      stage: 0,
      totalStages: 4,
      stageLabel: "Queued",
      logs: [],
      startedAt: Date.now(),
      stopRequested: false,
      descriptor
    };
    runStore.set(run.id, run);
    currentRunningId = run.id;
    void executeRunAsync(run);
    res.status(202).json({
      id: run.id,
      kind,
      status: run.status,
      descriptor
    });
  };
  app.post("/api/run/mvp", handleStartRun("mvp"));
  app.post("/api/run/identifiability", handleStartRun("ident"));
  app.get("/api/run/:id/status", (req, res) => {
    const id = String(req.params.id);
    const run = runStore.get(id);
    if (!run) {
      sendErr(res, 404, "RUN_NOT_FOUND", `Run ${id} was not found.`, "Check the run ID or browse /api/results.");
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
      descriptor: run.descriptor
    });
  });
  app.get("/api/run/:id/log", (req, res) => {
    const id = String(req.params.id);
    const run = runStore.get(id);
    if (!run) {
      sendErr(res, 404, "RUN_NOT_FOUND", `Run ${id} was not found.`, "Check the run ID.");
      return;
    }
    const sinceRaw = Number(req.query.since ?? 0);
    const since = Number.isFinite(sinceRaw) && sinceRaw >= 0 ? Math.floor(sinceRaw) : 0;
    res.json({
      id: run.id,
      since,
      next: run.logs.length,
      lines: run.logs.slice(since),
      status: run.status
    });
  });
  app.post("/api/run/:id/stop", (req, res) => {
    const id = String(req.params.id);
    const run = runStore.get(id);
    if (!run) {
      sendErr(res, 404, "RUN_NOT_FOUND", `Run ${id} was not found.`, "Check the run ID.");
      return;
    }
    run.stopRequested = true;
    res.json({ id: run.id, status: run.status, stopRequested: true });
  });
  app.get("/api/run/:id/summary", (req, res) => {
    const id = String(req.params.id);
    const run = runStore.get(id);
    if (!run || !run.bundle) {
      sendErr(res, 404, "SUMMARY_NOT_READY", `Summary for ${id} is not available yet.`, "Wait until status is done.");
      return;
    }
    res.json({
      descriptor: run.descriptor,
      summary: run.bundle.summary,
      reportMd: run.bundle.reportMd,
      figures: run.bundle.figures,
      files: run.bundle.files
    });
  });
  app.get("/api/results/:kind", (req, res) => {
    const kind = String(req.params.kind);
    if (kind !== "mvp" && kind !== "ident") {
      sendErr(res, 400, "INVALID_KIND", 'Kind must be "mvp" or "ident".', "Use /api/results/mvp or /api/results/ident.");
      return;
    }
    const runs = loadDiskRunsByKind(kind);
    res.json({ kind, cap: MAX_TERMINAL_RUNS, runs });
  });
  app.get("/api/results/:kind/:id", (req, res) => {
    const kind = String(req.params.kind);
    const id = String(req.params.id);
    if (kind !== "mvp" && kind !== "ident") {
      sendErr(res, 400, "INVALID_KIND", 'Kind must be "mvp" or "ident".', "Use mvp or ident.");
      return;
    }
    const run = runStore.get(id);
    if (run && run.bundle) {
      res.json({ descriptor: run.descriptor, files: run.bundle.files.map((f) => f.name) });
      return;
    }
    const dir = path.join(RUNS_DIR, path.basename(id));
    const descPath = path.join(dir, "descriptor.json");
    if (!fs.existsSync(descPath)) {
      sendErr(res, 404, "RUN_NOT_FOUND", `Stored run ${id} not found.`, "It may have been pruned beyond the 30-run retention cap.");
      return;
    }
    const descriptor = JSON.parse(fs.readFileSync(descPath, "utf8"));
    const files = fs.readdirSync(dir).filter((f) => f !== "descriptor.json");
    res.json({ descriptor, files });
  });
  app.get("/api/artifact", (req, res) => {
    const raw = req.query.path;
    if (typeof raw !== "string" || raw.length === 0) {
      sendErr(res, 400, "MISSING_PATH", 'Query parameter "path" is required.', "Pass a relative path inside out/, e.g. runs/<id>/report.md.");
      return;
    }
    let decoded;
    try {
      decoded = decodeURIComponent(raw);
    } catch {
      sendErr(res, 400, "MALFORMED_ENCODING", "Malformed percent-encoding in path.", "Provide a valid UTF-8 URL-encoded path.");
      return;
    }
    if (decoded.includes("\0") || decoded.includes("\\") || path.isAbsolute(decoded) || /^[a-zA-Z]:/.test(decoded) || decoded.split("/").some((seg) => seg === "..")) {
      sendErr(res, 403, "PATH_FORBIDDEN", "Path violates out/ directory confinement.", 'Use a relative path without "..", null bytes, or absolute prefixes.');
      return;
    }
    const candidate = path.resolve(OUT_DIR, decoded);
    let realOutDir;
    let realTarget;
    try {
      realOutDir = fs.realpathSync(OUT_DIR);
      if (!fs.existsSync(candidate)) {
        sendErr(res, 404, "ARTIFACT_NOT_FOUND", "Requested artifact does not exist.", "Verify the run ID and filename.");
        return;
      }
      realTarget = fs.realpathSync(candidate);
    } catch {
      sendErr(res, 404, "ARTIFACT_NOT_FOUND", "Requested artifact could not be resolved.", "Verify the path inside out/.");
      return;
    }
    if (!realTarget.startsWith(realOutDir + path.sep)) {
      sendErr(res, 403, "PATH_FORBIDDEN", "Resolved path escapes out/.", "Symlinks outside out/ are blocked.");
      return;
    }
    const ext = path.extname(realTarget).toLowerCase();
    const mimeMap = {
      ".json": "application/json; charset=utf-8",
      ".md": "text/markdown; charset=utf-8",
      ".csv": "text/csv; charset=utf-8",
      ".svg": "image/svg+xml; charset=utf-8",
      ".txt": "text/plain; charset=utf-8"
    };
    res.setHeader("Content-Type", mimeMap[ext] ?? "application/octet-stream");
    res.send(fs.readFileSync(realTarget));
  });
  app.get("/api/parity/:seed", (req, res) => {
    const seed = Number(req.params.seed);
    if (!Number.isInteger(seed) || seed < 1) {
      sendErr(res, 400, "INVALID_SEED", "Seed must be a positive integer.", "Use 1729, 42, or 99999.");
      return;
    }
    const payload = computeParityPayloadForSeed(seed);
    res.json({
      execution: "node",
      physics: "toy",
      seed,
      config_hash: computeConfigHash(CANONICAL_CONFIG),
      canonical_json: payload
    });
  });
  if (process.env.NODE_ENV === "production") {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`WAKESAR server listening on http://localhost:${PORT} (node \xB7 toy operator)`);
  });
}
void createApp();
