import { CANONICAL_CONFIG, mulberry32, randn, toyLogLawSigma0 } from './constants.ts';
import type { SnapshotCoefficients, StabilityClass } from './types.ts';

export interface WakeEvalParams {
  k_mult: number;
  I_inf: number;
  sigma_wd: number;
  a_defl: number;
  x_nw: number;
  c_tke: number;
  coupling: number;
}

export interface GridPoint {
  xD: number;
  yD: number;
}

export interface Sigma0Field {
  nx: number;
  ny: number;
  xD: number[];
  yD: number[];
  u10: Float32Array;
  sigma0: Float32Array;
  deltaSigma0: Float32Array;
  minDb: number;
  maxDb: number;
  wakeCenterDeltaDb: number;
  regime: 'deficit' | 'speed-up' | 'neutral';
  u10Min: number;
  u10Max: number;
  gridM: number;
}

export function buildGrid(gridM: number, rotorD = 120): { nx: number; ny: number; xD: number[]; yD: number[]; points: GridPoint[] } {
  const xMin = 0.5;
  const xMax = 14.0;
  const yMin = -3.0;
  const yMax = 3.0;
  const dxD = Math.max(0.16, Math.min(1.5, gridM / rotorD));
  const dyD = Math.max(0.12, Math.min(1.0, (gridM / rotorD) * 0.75));
  const nx = Math.max(10, Math.round((xMax - xMin) / dxD) + 1);
  const ny = Math.max(8, Math.round((yMax - yMin) / dyD) + 1);
  const xD: number[] = [];
  const yD: number[] = [];
  for (let ix = 0; ix < nx; ix++) {
    xD.push(xMin + ((xMax - xMin) * ix) / (nx - 1));
  }
  for (let iy = 0; iy < ny; iy++) {
    yD.push(yMin + ((yMax - yMin) * iy) / (ny - 1));
  }
  const points: GridPoint[] = [];
  for (let ix = 0; ix < nx; ix++) {
    for (let iy = 0; iy < ny; iy++) {
      points.push({ xD: xD[ix], yD: yD[iy] });
    }
  }
  return { nx, ny, xD, yD, points };
}

/**
 * Evaluate the 7-parameter toy forward operator H(theta) at (xD, yD), returning sigma0 [dB].
 *
 * Physical wiring:
 * - k_mult: true dimensionless wake-expansion multiplier (Option A, nominal 1.0)
 *   k_eff = k_mult * (0.38 * I_inf + 0.004)  [VERIFY exact constants]
 * - I_inf: ambient turbulence intensity (drives BOTH downstream recovery AND expansion via k_eff)
 * - sigma_wd: cross-wind wind-direction smearing width [deg]
 * - a_defl: lateral wake-centreline deflection factor under rotor yaw (distinct from x_nw)
 * - x_nw: near-wake onset length [D] before self-similar far-wake Gaussian applies
 * - c_tke, coupling: surface response entering strictly as (c_tke_eff - coupling)
 */
export function evalToyOperatorPoint(
  xD: number,
  yD: number,
  theta: WakeEvalParams,
  uInf: number,
  yawDeg: number,
  tkeOn: boolean,
  law = CANONICAL_CONFIG.toy_log_law
): { u10: number; sigma0: number; deltaSigma0: number; dHub: number; shape: number } {
  const kEff = Math.max(0.002, theta.k_mult * (0.38 * theta.I_inf + 0.004));
  const dx = Math.max(0, xD - theta.x_nw);
  const nearSmooth = 1 / (1 + Math.exp(-(xD - theta.x_nw) / 0.65));

  // Self-similar wake width sigma(x) combined in quadrature with cross-wind direction smearing
  const sigma0Wake = 0.28 + kEff * dx;
  const wdRad = (Math.max(0.1, theta.sigma_wd) * Math.PI) / 180;
  const sigmaWdY = Math.max(0.01, xD * Math.tan(wdRad));
  const sigmaEff = Math.sqrt(sigma0Wake * sigma0Wake + sigmaWdY * sigmaWdY);

  // Lateral deflection under yaw
  const yawRad = (yawDeg * Math.PI) / 180;
  const yc = theta.a_defl * Math.sin(yawRad) * Math.pow(Math.max(xD, 0.2), 0.55);

  // Downstream hub-height deficit with I_inf-accelerated recovery and x_nw smooth onset
  const ct = 0.78;
  const ampBase = 1 - Math.sqrt(Math.max(0.05, 1 - ct / (8 * sigma0Wake * sigma0Wake)));
  const recFactor = Math.exp(-theta.I_inf * 0.42 * dx);
  const gauss = Math.exp(-0.5 * Math.pow((yD - yc) / sigmaEff, 2));
  const onsetBlend = 0.35 + 0.65 * nearSmooth;
  const shape = Math.min(1.0, Math.max(0, ampBase * recFactor * (sigma0Wake / sigmaEff) * onsetBlend * gauss * 1.15));
  const dHub = shape * 0.65;

  // Surface response enters ONLY via (c_tke_eff - coupling)
  const cTkeEff = tkeOn ? theta.c_tke : 0.0;
  const dSurf = cTkeEff - theta.coupling;

  const u10 = uInf * (1 + dHub * dSurf);
  const sigmaBg = toyLogLawSigma0(uInf, law);
  const sigma0 = toyLogLawSigma0(u10, law);
  return {
    u10,
    sigma0,
    deltaSigma0: sigma0 - sigmaBg,
    dHub,
    shape,
  };
}

/** Generate interactive 2D sigma0 raster preview for the live canvas. */
export function generateSigma0Field(
  stabilityClass: StabilityClass,
  uInf: number,
  looks: number,
  seed: number,
  tkeOn: boolean,
  gridM: number,
  yawDeg: number,
  snapshot: SnapshotCoefficients
): Sigma0Field {
  const { nx, ny, xD, yD } = buildGrid(Math.max(35, gridM * 0.85));
  const clsC = snapshot.coefficients[stabilityClass];
  const theta: WakeEvalParams = {
    ...snapshot.nominals,
    c_tke: clsC.c_tke,
    coupling: clsC.coupling,
  };

  const u10Arr = new Float32Array(nx * ny);
  const s0Arr = new Float32Array(nx * ny);
  const dS0Arr = new Float32Array(nx * ny);
  const rng = mulberry32((seed ^ stabilityClass.charCodeAt(0) ^ (tkeOn ? 0x55aa : 0xaa55)) >>> 0);

  let minDb = Infinity;
  let maxDb = -Infinity;
  let u10Min = Infinity;
  let u10Max = -Infinity;
  let wakeCenterDeltaDb = 0;

  // Multiplicative speckle noise variance in dB scales as 4.34 / sqrt(looks)
  const speckleStdDb = 1.65 / Math.sqrt(Math.max(1, looks));

  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const res = evalToyOperatorPoint(xD[ix], yD[iy], theta, uInf, yawDeg, tkeOn, snapshot.toy_log_law);
      const noiseDb = randn(rng) * speckleStdDb * 0.45;
      const s0 = res.sigma0 + noiseDb;
      const idx = iy * nx + ix;
      u10Arr[idx] = res.u10;
      s0Arr[idx] = s0;
      dS0Arr[idx] = res.deltaSigma0;
      if (s0 < minDb) minDb = s0;
      if (s0 > maxDb) maxDb = s0;
      if (res.u10 < u10Min) u10Min = res.u10;
      if (res.u10 > u10Max) u10Max = res.u10;
      if (ix === Math.floor(nx * 0.4) && iy === Math.floor(ny / 2)) {
        wakeCenterDeltaDb = res.deltaSigma0;
      }
    }
  }

  const regime: 'deficit' | 'speed-up' | 'neutral' =
    wakeCenterDeltaDb > 0.02 ? 'speed-up' : wakeCenterDeltaDb < -0.02 ? 'deficit' : 'neutral';

  return {
    nx,
    ny,
    xD,
    yD,
    u10: u10Arr,
    sigma0: s0Arr,
    deltaSigma0: dS0Arr,
    minDb: Number.isFinite(minDb) ? minDb : -26,
    maxDb: Number.isFinite(maxDb) ? maxDb : -14,
    wakeCenterDeltaDb,
    regime,
    u10Min,
    u10Max,
    gridM,
  };
}

/**
 * Compute exact unrounded pinned worked sign-flip example directly from CANONICAL_CONFIG.
 * N: coupling 0.55, c_tke 0.12 => U10 = 8.0325 m/s => deltaSigma0 = -0.4741 dB
 * S: coupling 0.28, c_tke 0.38 => U10 = 9.225 m/s  => deltaSigma0 = +0.1030 dB
 */
export function computeWorkedExample() {
  const law = CANONICAL_CONFIG.toy_log_law;
  const uInf = CANONICAL_CONFIG.mvp.u_inf; // 9.0
  const dHub = law.d_hub_ref; // 0.25
  const sBg = toyLogLawSigma0(uInf, law);

  const classes: StabilityClass[] = ['U', 'N', 'S', 'VS'];
  return {
    uInf,
    dHub,
    sigmaBgDb: sBg,
    formula: 'σ⁰[dB] = -22.4 + 9.6 · log10(U10 / 6.0)',
    rows: classes.map((cls) => {
      const { coupling, c_tke } = CANONICAL_CONFIG.coefficients[cls];
      const dSurf = c_tke - coupling;
      const u10 = uInf * (1 + dHub * dSurf);
      const sigma0 = toyLogLawSigma0(u10, law);
      const deltaSigma0 = sigma0 - sBg;
      return {
        stabilityClass: cls,
        coupling,
        c_tke,
        dSurf,
        u10,
        sigma0,
        deltaSigma0,
        regime: deltaSigma0 > 0 ? ('speed-up' as const) : ('deficit' as const),
      };
    }),
  };
}

/** Simple analytic Palmgren-Miner / Wöhler DEL ratio proxy for yaw trade-off figure. */
export function computeToyDelRatio(yawDeg: number, wohlerM = 4): number {
  const yawRad = (yawDeg * Math.PI) / 180;
  // Illustrative symmetric yaw fatigue load curve (toy proxy, NOT OpenFAST)
  const rel = 1 + 0.38 * Math.pow(Math.abs(Math.sin(yawRad)), 1.6) * (wohlerM / 4);
  return rel;
}

/** Simple rainflow cycle-count DEL for a scalar stress series (used by T4). */
export function rainflowDel(signal: number[], wohlerM = 4): number {
  if (signal.length < 3) return 0;
  // Extract turning points
  const pts: number[] = [signal[0]];
  for (let i = 1; i < signal.length - 1; i++) {
    const prev = signal[i - 1];
    const curr = signal[i];
    const next = signal[i + 1];
    if ((curr >= prev && curr >= next) || (curr <= prev && curr <= next)) {
      pts.push(curr);
    }
  }
  pts.push(signal[signal.length - 1]);
  const ranges: Array<{ r: number; count: number }> = [];
  const stack: number[] = [];
  for (const x of pts) {
    stack.push(x);
    while (stack.length >= 3) {
      const x1 = Math.abs(stack[stack.length - 2] - stack[stack.length - 3]);
      const x2 = Math.abs(stack[stack.length - 1] - stack[stack.length - 2]);
      if (x2 >= x1) {
        if (stack.length === 3) {
          ranges.push({ r: x1, count: 0.5 });
          stack.shift();
        } else {
          ranges.push({ r: x1, count: 1.0 });
          const last = stack.pop()!;
          stack.pop();
          stack.pop();
          stack.push(last);
        }
      } else {
        break;
      }
    }
  }
  for (let i = 0; i < stack.length - 1; i++) {
    ranges.push({ r: Math.abs(stack[i + 1] - stack[i]), count: 0.5 });
  }
  let sum = 0;
  let totalCycles = 0;
  for (const item of ranges) {
    sum += item.count * Math.pow(item.r, wohlerM);
    totalCycles += item.count;
  }
  return totalCycles > 0 ? Math.pow(sum / Math.max(1, totalCycles), 1 / wohlerM) : 0;
}
