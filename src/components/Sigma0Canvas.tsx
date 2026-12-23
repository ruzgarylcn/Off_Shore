import React, { useEffect, useRef, useState } from 'react';
import type { Sigma0Field } from '../engine/operator.ts';
import { CLASS_META, TOY_LOG_LAW_LABEL, type StabilityClass } from '../engine/types.ts';

interface Sigma0CanvasProps {
  field: Sigma0Field;
  stabilityClass: string;
  tkeOn: boolean;
}

interface HoverInfo {
  xD: number;
  yD: number;
  u10: number;
  sigma0: number;
  deltaSigma0: number;
  regime: 'deficit' | 'speed-up' | 'neutral';
  px: number;
  py: number;
}

// Quiet greyscale σ⁰ raster ramp: #232729 -> #e8e3d9
const RAMP_LOW = [0x23, 0x27, 0x29];
const RAMP_HIGH = [0xe8, 0xe3, 0xd9];

export const Sigma0Canvas: React.FC<Sigma0CanvasProps> = ({ field, stabilityClass, tkeOn }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hover, setHover] = useState<HoverInfo | null>(null);

  const meta = CLASS_META[stabilityClass as StabilityClass];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { nx, ny, sigma0, minDb, maxDb } = field;
    canvas.width = nx;
    canvas.height = ny;
    const img = ctx.createImageData(nx, ny);
    const span = Math.max(0.5, maxDb - minDb);

    for (let i = 0; i < nx * ny; i++) {
      const t = Math.max(0, Math.min(1, (sigma0[i] - minDb) / span));
      const r = Math.round(RAMP_LOW[0] + (RAMP_HIGH[0] - RAMP_LOW[0]) * t);
      const g = Math.round(RAMP_LOW[1] + (RAMP_HIGH[1] - RAMP_LOW[1]) * t);
      const b = Math.round(RAMP_LOW[2] + (RAMP_HIGH[2] - RAMP_LOW[2]) * t);
      const p = i * 4;
      img.data[p] = r;
      img.data[p + 1] = g;
      img.data[p + 2] = b;
      img.data[p + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, [field]);

  const handleMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const rx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ry = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const ix = Math.min(field.nx - 1, Math.floor(rx * field.nx));
    const iy = Math.min(field.ny - 1, Math.floor(ry * field.ny));
    const idx = iy * field.nx + ix;
    const delta = field.deltaSigma0[idx];
    setHover({
      xD: field.xD[ix],
      yD: field.yD[iy],
      u10: field.u10[idx],
      sigma0: field.sigma0[idx],
      deltaSigma0: delta,
      regime: delta > 0.02 ? 'speed-up' : delta < -0.02 ? 'deficit' : 'neutral',
      px: rx * 100,
      py: ry * 100,
    });
  };

  return (
    <div className="border border-line rounded-[6px] bg-surface overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 border-b border-line">
        <div>
          <h3 className="text-sm font-semibold text-ink">
            Simulated Radar Backscatter (σ⁰) — {meta ? `${meta.label} (${stabilityClass})` : `Class ${stabilityClass}`}
          </h3>
          <p className="text-xs text-ink-muted mt-0.5">
            Wind flows left to right past the turbine rotor at x = 0 D · {field.nx}×{field.ny} grid (Δx = {field.gridM} m) · TKE mixing {tkeOn ? 'on' : 'off'}
          </p>
        </div>
        <span className="text-[11px] font-mono text-ink-muted">{TOY_LOG_LAW_LABEL}</span>
      </div>

      <div className="relative bg-[#232729] select-none">
        <canvas
          ref={canvasRef}
          onMouseMove={handleMove}
          onMouseLeave={() => setHover(null)}
          className="w-full h-[250px] sm:h-[290px] block cursor-crosshair"
          style={{ imageRendering: 'pixelated' }}
          aria-label={`Interactive synthetic sigma-zero wake raster for stability class ${stabilityClass}`}
        />

        {/* Subtle axis & inflow labels */}
        <div className="pointer-events-none absolute top-2.5 left-3 text-[10px] font-mono text-paper/80 bg-ink/60 px-2 py-0.5 rounded-[3px]">
          +3 D cross-wind
        </div>
        <div className="pointer-events-none absolute bottom-10 left-3 text-[10px] font-mono text-paper/80 bg-ink/60 px-2 py-0.5 rounded-[3px]">
          −3 D cross-wind
        </div>
        <div className="pointer-events-none absolute top-2.5 right-3 text-[10px] font-mono text-paper/80 bg-ink/60 px-2 py-0.5 rounded-[3px]">
          0.5 D → 14.0 D downstream
        </div>

        {hover && (
          <>
            <div
              className="pointer-events-none absolute top-0 bottom-0 w-px bg-surface/70"
              style={{ left: `${hover.px}%` }}
            />
            <div
              className="pointer-events-none absolute left-0 right-0 h-px bg-surface/70"
              style={{ top: `${hover.py}%` }}
            />
          </>
        )}

        <div className="absolute bottom-2.5 left-3 px-2.5 py-1 rounded-[4px] bg-ink/85 text-paper font-mono text-[11px] tabular-nums pointer-events-none">
          {hover ? (
            <span>
              x={hover.xD.toFixed(1)}D, y={hover.yD.toFixed(1)}D · U10={hover.u10.toFixed(2)} m/s · Δσ⁰=
              {hover.deltaSigma0 >= 0 ? '+' : ''}
              {hover.deltaSigma0.toFixed(3)} dB ({hover.regime})
            </span>
          ) : (
            <span>Move cursor over the map to inspect wind speed and radar backscatter</span>
          )}
        </div>
        <div className="hidden sm:flex absolute bottom-2.5 right-3 items-center gap-2 px-2.5 py-1 rounded-[4px] bg-ink/85 text-paper font-mono text-[10px] tabular-nums pointer-events-none">
          <span>{field.minDb.toFixed(1)} dB</span>
          <span
            className="inline-block w-16 h-2.5 rounded-[2px]"
            style={{ background: 'linear-gradient(90deg, #232729 0%, #e8e3d9 100%)' }}
          />
          <span>{field.maxDb.toFixed(1)} dB</span>
        </div>
      </div>

      <div className="px-4 py-2.5 border-t border-line bg-surface-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        <span>
          <strong className="text-ink font-medium">How to read:</strong> Darker streaks mean slower surface wind (deficit, negative Δσ⁰). Brighter streaks mean faster surface wind (speed-up, positive Δσ⁰).
        </span>
        <span className="font-mono text-[11px] tabular-nums">
          U10: {field.u10Min.toFixed(2)}–{field.u10Max.toFixed(2)} m/s
        </span>
      </div>
    </div>
  );
};
