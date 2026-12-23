import React, { useEffect, useMemo, useRef, useState } from 'react';
import { mulberry32, randn, toyLogLawSigma0 } from '../engine/constants.ts';
import { evalToyOperatorPoint, type Sigma0Field, type WakeEvalParams } from '../engine/operator.ts';
import {
  CLASS_META,
  TOY_LOG_LAW_LABEL,
  type SnapshotCoefficients,
  type StabilityClass,
} from '../engine/types.ts';

type ViewMode = 'clean' | 'speckle' | 'raw';

interface Sigma0CanvasProps {
  field: Sigma0Field;
  stabilityClass: StabilityClass;
  tkeOn: boolean;
  uInf: number;
  looks: number;
  seed: number;
  yawDeg: number;
  snapshot: SnapshotCoefficients;
}

interface HoverInfo {
  xD: number;
  yD: number;
  u10: number;
  sigma0: number;
  deltaSigma0: number;
  regime: 'deficit' | 'speed-up' | 'ambient';
}

// Display domain includes upstream inflow space (-1.2 D .. 0 D) so the turbine rotor sits cleanly on the map.
const X_MIN = -1.2;
const X_MAX = 14.0;
const Y_MIN = -3.0;
const Y_MAX = 3.0;
const PX_W = 190;
const PX_H = 84;

const X_TICKS = [0, 2, 4, 6, 8, 10, 12, 14];
const Y_TICKS = [3, 2, 1, 0, -1, -2, -3];

// Diverging palette centered strictly at 0.00 dB:
// deficit (-) = deep slate steel-blue (#1f5a78) -> neutral (#f1eee8) -> speed-up (+) = sage moss (#2b6b4c)
const COL_NEG: [number, number, number] = [31, 90, 120];
const COL_MID: [number, number, number] = [241, 238, 232];
const COL_POS: [number, number, number] = [43, 107, 76];

// Raw radar backscatter greyscale ramp (quiet SAR tone)
const RAW_LOW: [number, number, number] = [34, 41, 46];
const RAW_HIGH: [number, number, number] = [232, 228, 220];

function lerp(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function colorDiverging(val: number, absMax: number): [number, number, number] {
  const norm = Math.max(-1, Math.min(1, val / Math.max(0.05, absMax)));
  // Gentle gamma curve keeps subtle far-wake tails clearly legible without clipping peaks.
  const shaped = Math.sign(norm) * Math.pow(Math.abs(norm), 0.82);
  if (shaped < 0) {
    const t = -shaped;
    return [lerp(COL_MID[0], COL_NEG[0], t), lerp(COL_MID[1], COL_NEG[1], t), lerp(COL_MID[2], COL_NEG[2], t)];
  }
  const t = shaped;
  return [lerp(COL_MID[0], COL_POS[0], t), lerp(COL_MID[1], COL_POS[1], t), lerp(COL_MID[2], COL_POS[2], t)];
}

function colorRaw(val: number, minVal: number, maxVal: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, (val - minVal) / Math.max(0.25, maxVal - minVal)));
  return [lerp(RAW_LOW[0], RAW_HIGH[0], t), lerp(RAW_LOW[1], RAW_HIGH[1], t), lerp(RAW_LOW[2], RAW_HIGH[2], t)];
}

function xToPct(xD: number): number {
  return ((xD - X_MIN) / (X_MAX - X_MIN)) * 100;
}

function yToPct(yD: number): number {
  return ((Y_MAX - yD) / (Y_MAX - Y_MIN)) * 100;
}

export const Sigma0Canvas: React.FC<Sigma0CanvasProps> = ({
  field,
  stabilityClass,
  tkeOn,
  uInf,
  looks,
  seed,
  yawDeg,
  snapshot,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mode, setMode] = useState<ViewMode>('clean');
  const [showOverlay, setShowOverlay] = useState(true);
  const [hover, setHover] = useState<HoverInfo | null>(null);

  const meta = CLASS_META[stabilityClass];
  const clsCoeff = snapshot.coefficients[stabilityClass];

  const theta: WakeEvalParams = useMemo(
    () => ({
      ...snapshot.nominals,
      c_tke: clsCoeff.c_tke,
      coupling: clsCoeff.coupling,
    }),
    [snapshot.nominals, clsCoeff.c_tke, clsCoeff.coupling]
  );

  // High-resolution smooth scientific field for visualization (does NOT alter engine grid tests).
  const viz = useMemo(() => {
    const bgDb = toyLogLawSigma0(uInf, snapshot.toy_log_law);
    const deltaClean = new Float32Array(PX_W * PX_H);
    const deltaNoisy = new Float32Array(PX_W * PX_H);
    const u10Grid = new Float32Array(PX_W * PX_H);
    const sigmaRaw = new Float32Array(PX_W * PX_H);

    // Seeded speckle scaled gently by looks so the wake remains scientifically legible alongside noise.
    const rng = mulberry32((seed ^ stabilityClass.charCodeAt(0) ^ (tkeOn ? 0x55aa : 0xaa55)) >>> 0);
    const speckleStdDb = 1.65 / Math.sqrt(Math.max(1, looks));

    let maxAbsClean = 0.08;
    let rawMin = bgDb - 0.35;
    let rawMax = bgDb + 0.35;

    for (let iy = 0; iy < PX_H; iy++) {
      const yD = Y_MAX - ((Y_MAX - Y_MIN) * iy) / (PX_H - 1);
      for (let ix = 0; ix < PX_W; ix++) {
        const xD = X_MIN + ((X_MAX - X_MIN) * ix) / (PX_W - 1);
        const idx = iy * PX_W + ix;
        const noise = randn(rng) * speckleStdDb * 0.28;

        if (xD < 0.05) {
          // Upstream undisturbed inflow
          u10Grid[idx] = uInf;
          deltaClean[idx] = 0;
          deltaNoisy[idx] = noise;
          sigmaRaw[idx] = bgDb + noise;
          continue;
        }

        const res = evalToyOperatorPoint(xD, yD, theta, uInf, yawDeg, tkeOn, snapshot.toy_log_law);
        // Smooth transition just behind the rotor plane (0.05 D .. 0.45 D)
        const ramp = xD < 0.45 ? (xD - 0.05) / 0.4 : 1.0;
        const dClean = res.deltaSigma0 * ramp;
        const uEff = uInf + (res.u10 - uInf) * ramp;

        u10Grid[idx] = uEff;
        deltaClean[idx] = dClean;
        deltaNoisy[idx] = dClean + noise;
        sigmaRaw[idx] = bgDb + dClean + noise;

        if (Math.abs(dClean) > maxAbsClean) maxAbsClean = Math.abs(dClean);
      }
    }

    // Symmetrical scale rounded cleanly so ticks are easy to read.
    const niceMax = Math.max(0.25, Math.ceil((maxAbsClean * 1.15) * 10) / 10);
    const noisyMax = Math.max(niceMax, Math.ceil((maxAbsClean * 1.15 + speckleStdDb * 0.5) * 10) / 10);
    rawMin = bgDb - Math.max(0.6, noisyMax);
    rawMax = bgDb + Math.max(0.6, noisyMax);

    // Downstream wake centreline & ±1σ envelope for overlay and profile sparkline.
    const kEff = Math.max(0.002, theta.k_mult * (0.38 * theta.I_inf + 0.004));
    const wdRad = (Math.max(0.1, theta.sigma_wd) * Math.PI) / 180;
    const yawRad = (yawDeg * Math.PI) / 180;

    const profile: Array<{ xD: number; yc: number; sigma: number; delta: number; u10: number }> = [];
    let peakDelta = 0;
    let peakX = 1.0;

    for (let i = 0; i <= 56; i++) {
      const xD = (X_MAX * i) / 56;
      const yc = xD > 0.05 ? theta.a_defl * Math.sin(yawRad) * Math.pow(Math.max(xD, 0.2), 0.55) : 0;
      const dx = Math.max(0, xD - theta.x_nw);
      const sigmaWake = 0.28 + kEff * dx;
      const sigmaWd = Math.max(0.01, xD * Math.tan(wdRad));
      const sigmaEff = Math.sqrt(sigmaWake * sigmaWake + sigmaWd * sigmaWd);

      let delta = 0;
      let u10 = uInf;
      if (xD >= 0.05) {
        const pt = evalToyOperatorPoint(xD, yc, theta, uInf, yawDeg, tkeOn, snapshot.toy_log_law);
        const ramp = xD < 0.45 ? (xD - 0.05) / 0.4 : 1.0;
        delta = pt.deltaSigma0 * ramp;
        u10 = uInf + (pt.u10 - uInf) * ramp;
      }
      if (Math.abs(delta) > Math.abs(peakDelta)) {
        peakDelta = delta;
        peakX = xD;
      }
      profile.push({ xD, yc, sigma: sigmaEff, delta, u10 });
    }

    return {
      bgDb,
      deltaClean,
      deltaNoisy,
      u10Grid,
      sigmaRaw,
      niceMax,
      noisyMax,
      rawMin,
      rawMax,
      profile,
      peakDelta,
      peakX,
    };
  }, [uInf, looks, seed, yawDeg, tkeOn, stabilityClass, theta, snapshot.toy_log_law]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = PX_W;
    canvas.height = PX_H;
    const img = ctx.createImageData(PX_W, PX_H);

    for (let i = 0; i < PX_W * PX_H; i++) {
      let rgb: [number, number, number];
      if (mode === 'clean') {
        rgb = colorDiverging(viz.deltaClean[i], viz.niceMax);
      } else if (mode === 'speckle') {
        rgb = colorDiverging(viz.deltaNoisy[i], viz.noisyMax);
      } else {
        rgb = colorRaw(viz.sigmaRaw[i], viz.rawMin, viz.rawMax);
      }
      const p = i * 4;
      img.data[p] = rgb[0];
      img.data[p + 1] = rgb[1];
      img.data[p + 2] = rgb[2];
      img.data[p + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, [mode, viz]);

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ry = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const ix = Math.min(PX_W - 1, Math.floor(rx * PX_W));
    const iy = Math.min(PX_H - 1, Math.floor(ry * PX_H));
    const idx = iy * PX_W + ix;
    const xD = X_MIN + ((X_MAX - X_MIN) * ix) / (PX_W - 1);
    const yD = Y_MAX - ((Y_MAX - Y_MIN) * iy) / (PX_H - 1);
    const delta = mode === 'speckle' ? viz.deltaNoisy[idx] : viz.deltaClean[idx];
    const regime: HoverInfo['regime'] =
      delta > 0.015 ? 'speed-up' : delta < -0.015 ? 'deficit' : 'ambient';
    setHover({
      xD,
      yD,
      u10: viz.u10Grid[idx],
      sigma0: viz.sigmaRaw[idx],
      deltaSigma0: delta,
      regime,
    });
  };

  // SVG overlay paths (viewBox matches exact 0..100 coordinates mapped from X_MIN..X_MAX, Y_MIN..Y_MAX).
  const centrePath = useMemo(() => {
    return viz.profile
      .filter((p) => p.xD >= 0.1)
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xToPct(p.xD).toFixed(2)} ${yToPct(p.yc).toFixed(2)}`)
      .join(' ');
  }, [viz.profile]);

  const upperEnvPath = useMemo(() => {
    return viz.profile
      .filter((p) => p.xD >= 0.2)
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xToPct(p.xD).toFixed(2)} ${yToPct(p.yc + p.sigma).toFixed(2)}`)
      .join(' ');
  }, [viz.profile]);

  const lowerEnvPath = useMemo(() => {
    return viz.profile
      .filter((p) => p.xD >= 0.2)
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xToPct(p.xD).toFixed(2)} ${yToPct(p.yc - p.sigma).toFixed(2)}`)
      .join(' ');
  }, [viz.profile]);

  // Rotor disk segment centered at (0, 0), tilted visually by yaw angle.
  const rotorX = xToPct(0);
  const rotorY = yToPct(0);
  const yawRad = (yawDeg * Math.PI) / 180;
  const diskHalfH = 0.52;
  // Project rotor endpoints gently in x/y units so 20° yaw clearly reads as a turned turbine.
  const rDx = Math.sin(yawRad) * diskHalfH;
  const rDy = Math.cos(yawRad) * diskHalfH;

  // Profile sparkline geometry
  const profW = 100;
  const profH = 64;
  const profPadY = 8;
  const profAbs = Math.max(0.15, Math.abs(viz.peakDelta) * 1.25);
  const valToPy = (v: number) => {
    const t = (profAbs - v) / (2 * profAbs);
    return profPadY + t * (profH - 2 * profPadY);
  };
  const zeroPy = valToPy(0);
  const profLine = viz.profile
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xToPct(p.xD).toFixed(2)} ${valToPy(p.delta).toFixed(2)}`)
    .join(' ');
  const profArea =
    `${profLine} L ${xToPct(X_MAX).toFixed(2)} ${zeroPy.toFixed(2)} L ${xToPct(0).toFixed(2)} ${zeroPy.toFixed(2)} Z`;

  const isSpeedUp = viz.peakDelta > 0.015;
  const isDeficit = viz.peakDelta < -0.015;
  const peakColorClass = isSpeedUp ? 'text-moss' : isDeficit ? 'text-sea' : 'text-ink-muted';
  const strokeHex = isSpeedUp ? '#2b6b4c' : isDeficit ? '#1f5a78' : '#6c7270';
  const fillHex = isSpeedUp ? 'rgba(43,107,76,0.18)' : isDeficit ? 'rgba(31,90,120,0.18)' : 'rgba(108,114,112,0.12)';

  const scaleMax = mode === 'speckle' ? viz.noisyMax : viz.niceMax;

  return (
    <div className="border border-line rounded-[6px] bg-surface overflow-hidden">
      {/* Header with Live Verdict & View Mode Toggle */}
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 border-b border-line">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-ink">
              Wake Radar Map — {meta ? `${meta.label} (${stabilityClass})` : `Class ${stabilityClass}`}
            </h3>
            <span
              className={`font-mono text-[11px] font-medium px-2 py-0.5 rounded-[4px] border ${
                isSpeedUp
                  ? 'border-moss/40 bg-moss/10 text-moss'
                  : isDeficit
                  ? 'border-sea/40 bg-sea/10 text-sea'
                  : 'border-line bg-surface-2 text-ink-muted'
              }`}
            >
              {isSpeedUp ? 'Speed-up (+ dB)' : isDeficit ? 'Deficit (− dB)' : 'Neutral (~0 dB)'}
            </span>
          </div>
          <p className="text-xs text-ink-muted mt-0.5">
            Wind flows left to right (U∞ = {uInf.toFixed(1)} m/s, yaw = {yawDeg >= 0 ? `+${yawDeg}` : yawDeg}°, TKE {tkeOn ? 'on' : 'off'}). Peak wake change:{' '}
            <strong className={`font-mono font-medium ${peakColorClass}`}>
              {viz.peakDelta >= 0 ? '+' : ''}
              {viz.peakDelta.toFixed(3)} dB
            </strong>{' '}
            at {viz.peakX.toFixed(1)} D downstream.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-[4px] border border-line bg-paper p-0.5" role="group" aria-label="Map display mode">
            {(
              [
                ['clean', 'Wake Δσ⁰'],
                ['speckle', '+ Speckle'],
                ['raw', 'Raw σ⁰'],
              ] as Array<[ViewMode, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setMode(id)}
                className={`px-2.5 py-1 text-[11px] rounded-[3px] transition-colors whitespace-nowrap ${
                  mode === id
                    ? 'bg-slate-accent text-paper font-medium'
                    : 'text-ink-muted hover:text-ink hover:bg-surface-2'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShowOverlay((v) => !v)}
            className={`px-2.5 py-1 text-[11px] rounded-[4px] border transition-colors whitespace-nowrap ${
              showOverlay
                ? 'border-slate-accent/40 bg-surface-2 text-ink font-medium'
                : 'border-line bg-paper text-ink-muted hover:text-ink'
            }`}
          >
            {showOverlay ? 'Guides on' : 'Guides off'}
          </button>
        </div>
      </div>

      {/* Main Scientific Plot Area: Y-axis | Map Canvas + SVG Overlays | Vertical Colorbar */}
      <div className="p-4 pb-2 space-y-3 bg-paper">
        <div className="grid grid-cols-[44px_1fr_76px] sm:grid-cols-[54px_1fr_88px] gap-2 items-stretch">
          {/* Y-axis ticks */}
          <div className="relative select-none" aria-hidden="true">
            <span className="hidden sm:block absolute -left-5 top-1/2 -translate-y-1/2 -rotate-90 text-[10px] text-ink-muted whitespace-nowrap">
              Cross-wind [D]
            </span>
            {Y_TICKS.map((y) => (
              <span
                key={y}
                className="absolute right-1 -translate-y-1/2 font-mono text-[10px] text-ink-muted tabular-nums"
                style={{ top: `${yToPct(y)}%` }}
              >
                {y > 0 ? `+${y}` : y}D
              </span>
            ))}
          </div>

          {/* 2D Heatmap + crisp SVG turbine/wake overlays */}
          <div
            onMouseMove={handleMove}
            onMouseLeave={() => setHover(null)}
            className="relative h-[240px] sm:h-[280px] rounded-[4px] border border-line overflow-hidden cursor-crosshair select-none bg-[#f1eee8]"
          >
            <canvas
              ref={canvasRef}
              className="w-full h-full block"
              style={{ imageRendering: 'auto' }}
              aria-label={`High-resolution wake radar map for stability class ${stabilityClass}`}
            />

            <svg
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 w-full h-full"
              aria-hidden="true"
            >
              {/* Subtle scientific coordinate grid */}
              {X_TICKS.map((x) => (
                <line
                  key={`gx-${x}`}
                  x1={xToPct(x)}
                  y1={0}
                  x2={xToPct(x)}
                  y2={100}
                  stroke={mode === 'raw' ? 'rgba(255,255,255,0.16)' : 'rgba(28,31,30,0.10)'}
                  strokeWidth={x === 0 ? 0.35 : 0.2}
                  strokeDasharray={x === 0 ? '1.5 1.5' : undefined}
                />
              ))}
              {[-2, -1, 0, 1, 2].map((y) => (
                <line
                  key={`gy-${y}`}
                  x1={0}
                  y1={yToPct(y)}
                  x2={100}
                  y2={yToPct(y)}
                  stroke={mode === 'raw' ? 'rgba(255,255,255,0.16)' : 'rgba(28,31,30,0.10)'}
                  strokeWidth={y === 0 ? 0.3 : 0.18}
                  strokeDasharray={y === 0 ? '1.6 1.6' : undefined}
                />
              ))}

              {/* Wake envelope (±1σ) & centreline deflection curve */}
              {showOverlay && (
                <>
                  <path
                    d={upperEnvPath}
                    fill="none"
                    stroke={mode === 'raw' ? 'rgba(255,255,255,0.55)' : 'rgba(28,31,30,0.38)'}
                    strokeWidth={0.32}
                    strokeDasharray="1.2 1.2"
                  />
                  <path
                    d={lowerEnvPath}
                    fill="none"
                    stroke={mode === 'raw' ? 'rgba(255,255,255,0.55)' : 'rgba(28,31,30,0.38)'}
                    strokeWidth={0.32}
                    strokeDasharray="1.2 1.2"
                  />
                  <path
                    d={centrePath}
                    fill="none"
                    stroke={mode === 'raw' ? '#f5f2ea' : '#1c1f1e'}
                    strokeWidth={0.48}
                    strokeDasharray="2.0 1.4"
                  />
                </>
              )}

              {/* Turbine rotor plane at (0 D, 0 D) tilted by yaw angle */}
              <line
                x1={xToPct(-rDx)}
                y1={yToPct(-rDy)}
                x2={xToPct(rDx)}
                y2={yToPct(rDy)}
                stroke={mode === 'raw' ? '#faf9f6' : '#1c1f1e'}
                strokeWidth={0.85}
                strokeLinecap="round"
              />
              {/* Hover crosshair */}
              {hover && (
                <>
                  <line
                    x1={xToPct(hover.xD)}
                    y1={0}
                    x2={xToPct(hover.xD)}
                    y2={100}
                    stroke={mode === 'raw' ? 'rgba(250,249,246,0.7)' : 'rgba(28,31,30,0.55)'}
                    strokeWidth={0.3}
                  />
                  <line
                    x1={0}
                    y1={yToPct(hover.yD)}
                    x2={100}
                    y2={yToPct(hover.yD)}
                    stroke={mode === 'raw' ? 'rgba(250,249,246,0.7)' : 'rgba(28,31,30,0.55)'}
                    strokeWidth={0.3}
                  />
                </>
              )}
            </svg>

            {/* Crisp HTML annotations so text stays razor-sharp at any aspect ratio */}
            <div
              className="pointer-events-none absolute flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-[3px] bg-surface/90 text-ink border border-line/80"
              style={{ left: `${rotorX}%`, top: `${rotorY + 12}%`, transform: 'translateX(-30%)' }}
            >
              Turbine
            </div>
            <div
              className="pointer-events-none absolute top-2 left-2 text-[10px] font-medium px-1.5 py-0.5 rounded-[3px] bg-surface/85 text-ink border border-line/70"
            >
              Wind →
            </div>
            {showOverlay && Math.abs(yawDeg) >= 5 && (
              <div
                className="pointer-events-none absolute text-[10px] font-mono px-1.5 py-0.5 rounded-[3px] bg-surface/85 text-ink-muted border border-line/70"
                style={{ left: '58%', top: '12%' }}
              >
                — centreline · ⋯ ±1σ wake
              </div>
            )}
            {hover && (
              <span
                className="pointer-events-none absolute w-2.5 h-2.5 rounded-full border-2 border-paper bg-ink -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${xToPct(hover.xD)}%`, top: `${yToPct(hover.yD)}%` }}
              />
            )}
          </div>

          {/* Dedicated Right-Side Vertical Colorbar */}
          <div className="flex items-stretch gap-2 select-none">
            <div
              className="w-3.5 rounded-[3px] border border-line shrink-0"
              style={{
                background:
                  mode === 'raw'
                    ? 'linear-gradient(180deg, #e8e4dc 0%, #22292e 100%)'
                    : 'linear-gradient(180deg, #2b6b4c 0%, #f1eee8 50%, #1f5a78 100%)',
              }}
              aria-hidden="true"
            />
            <div className="flex flex-col justify-between text-[10px] font-mono tabular-nums text-ink-muted py-0.5 leading-tight">
              {mode === 'raw' ? (
                <>
                  <div>
                    <div className="text-ink font-medium">{viz.rawMax.toFixed(1)}</div>
                    <div className="font-sans text-[9px]">Brighter dB</div>
                  </div>
                  <div>{viz.bgDb.toFixed(1)}</div>
                  <div>
                    <div className="text-ink font-medium">{viz.rawMin.toFixed(1)}</div>
                    <div className="font-sans text-[9px]">Darker dB</div>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <div className="text-moss font-semibold">+{scaleMax.toFixed(2)}</div>
                    <div className="font-sans text-[9px] text-moss">Speed-up</div>
                  </div>
                  <div>
                    <div className="text-ink">0.00</div>
                    <div className="font-sans text-[9px]">Ambient</div>
                  </div>
                  <div>
                    <div className="text-sea font-semibold">−{scaleMax.toFixed(2)}</div>
                    <div className="font-sans text-[9px] text-sea">Deficit</div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Synchronized Downstream Centreline Profile (Δσ⁰ vs x) */}
        <div className="grid grid-cols-[44px_1fr_76px] sm:grid-cols-[54px_1fr_88px] gap-2 items-center">
          <div className="text-right pr-1 font-mono text-[9px] leading-tight text-ink-muted select-none">
            <div className="text-ink font-medium">Δσ⁰(x)</div>
            <div>dB</div>
          </div>
          <div className="relative">
            <div className="h-[64px] w-full rounded-[4px] border border-line bg-surface overflow-hidden">
              <svg viewBox={`0 0 ${profW} ${profH}`} preserveAspectRatio="none" className="w-full h-full block" aria-hidden="true">
                {X_TICKS.map((x) => (
                  <line
                    key={`px-${x}`}
                    x1={xToPct(x)}
                    y1={0}
                    x2={xToPct(x)}
                    y2={profH}
                    stroke="rgba(28,31,30,0.08)"
                    strokeWidth={0.25}
                  />
                ))}
                <line x1={0} y1={zeroPy} x2={profW} y2={zeroPy} stroke="rgba(28,31,30,0.38)" strokeWidth={0.45} strokeDasharray="1.5 1.2" />
                <path d={profArea} fill={fillHex} />
                <path d={profLine} fill="none" stroke={strokeHex} strokeWidth={0.8} strokeLinejoin="round" />
                {hover && (
                  <line
                    x1={xToPct(hover.xD)}
                    y1={0}
                    x2={xToPct(hover.xD)}
                    y2={profH}
                    stroke="rgba(28,31,30,0.5)"
                    strokeWidth={0.35}
                  />
                )}
              </svg>
            </div>
            {/* X-axis ticks below the profile */}
            <div className="relative h-5 mt-1 select-none" aria-hidden="true">
              {X_TICKS.map((x) => (
                <span
                  key={`xl-${x}`}
                  className="absolute -translate-x-1/2 font-mono text-[10px] text-ink-muted tabular-nums"
                  style={{ left: `${xToPct(x)}%` }}
                >
                  {x}D
                </span>
              ))}
            </div>
          </div>
          <div className="text-[10px] font-mono text-ink-muted leading-tight select-none">
            <div>+{profAbs.toFixed(2)}</div>
            <div className="my-2">0.00</div>
            <div>−{profAbs.toFixed(2)}</div>
          </div>
        </div>

        <div className="text-center text-[11px] text-ink-muted -mt-2 pb-1">
          Downstream distance from turbine rotor [rotor diameters, D]
        </div>
      </div>

      {/* Dedicated Non-Overlapping Live Hover Probe Bar */}
      <div className="px-4 py-2.5 border-t border-line bg-surface-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="font-mono text-[11px] tabular-nums text-ink">
          {hover ? (
            <span>
              x={hover.xD.toFixed(1)} D, y={hover.yD >= 0 ? `+${hover.yD.toFixed(1)}` : hover.yD.toFixed(1)} D ·{' '}
              U10=<strong>{hover.u10.toFixed(2)} m/s</strong> ·{' '}
              Δσ⁰=
              <strong
                className={
                  hover.regime === 'speed-up' ? 'text-moss' : hover.regime === 'deficit' ? 'text-sea' : 'text-ink'
                }
              >
                {hover.deltaSigma0 >= 0 ? '+' : ''}
                {hover.deltaSigma0.toFixed(3)} dB
              </strong>{' '}
              · σ⁰={hover.sigma0.toFixed(2)} dB ({hover.regime})
            </span>
          ) : (
            <span className="font-sans text-ink-muted">
              Hover over the wake map to read local wind speed (U10) and radar backscatter change (Δσ⁰).
            </span>
          )}
        </div>
        <span className="text-[10px] font-mono text-ink-muted whitespace-nowrap">
          {TOY_LOG_LAW_LABEL} · preview {PX_W}×{PX_H} · run grid {field.nx}×{field.ny}
        </span>
      </div>
    </div>
  );
};
