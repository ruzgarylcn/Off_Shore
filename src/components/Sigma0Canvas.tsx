import React, { useEffect, useRef, useState } from 'react';
import type { Sigma0Field } from '../engine/operator.ts';
import { TOY_LOG_LAW_LABEL } from '../engine/types.ts';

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
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-line text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-medium text-ink">Live σ⁰ wake field · Class {stabilityClass}</span>
          <span className="text-ink-muted font-mono tabular-nums">
            ({field.nx}×{field.ny}, Δx={field.gridM} m)
          </span>
        </div>
        <div className="flex items-center gap-3 font-mono tabular-nums text-[11px] text-ink-muted">
          <span>
            regime:{' '}
            <strong
              className={
                field.regime === 'speed-up'
                  ? 'text-moss font-medium'
                  : field.regime === 'deficit'
                  ? 'text-sea font-medium'
                  : 'text-ink font-medium'
              }
            >
              {field.regime}
            </strong>
          </span>
          <span>
            wake Δσ⁰: {field.wakeCenterDeltaDb >= 0 ? '+' : ''}
            {field.wakeCenterDeltaDb.toFixed(3)} dB
          </span>
          <span>TKE: {tkeOn ? 'ON' : 'OFF'}</span>
        </div>
      </div>

      <div className="relative bg-[#232729] select-none">
        <canvas
          ref={canvasRef}
          onMouseMove={handleMove}
          onMouseLeave={() => setHover(null)}
          className="w-full h-[220px] sm:h-[260px] block cursor-crosshair"
          style={{ imageRendering: 'pixelated' }}
          aria-label={`Interactive synthetic sigma-zero wake raster for stability class ${stabilityClass}`}
        />
        {hover && (
          <>
            <div
              className="pointer-events-none absolute top-0 bottom-0 w-px bg-surface/60"
              style={{ left: `${hover.px}%` }}
            />
            <div
              className="pointer-events-none absolute left-0 right-0 h-px bg-surface/60"
              style={{ top: `${hover.py}%` }}
            />
          </>
        )}
        <div className="absolute bottom-2 left-2 px-2 py-1 rounded-[4px] bg-ink/80 text-paper font-mono text-[10px] tabular-nums pointer-events-none">
          {hover ? (
            <span>
              x/D={hover.xD.toFixed(2)} · y/D={hover.yD.toFixed(2)} · U10={hover.u10.toFixed(2)} m/s · σ⁰={hover.sigma0.toFixed(2)} dB · Δσ⁰=
              {hover.deltaSigma0 >= 0 ? '+' : ''}
              {hover.deltaSigma0.toFixed(3)} dB ({hover.regime})
            </span>
          ) : (
            <span>Hover raster to probe (x/D, y/D, U10, σ⁰, Δσ⁰)</span>
          )}
        </div>
        <div className="absolute bottom-2 right-2 flex items-center gap-1.5 px-2 py-1 rounded-[4px] bg-ink/80 text-paper font-mono text-[10px] tabular-nums pointer-events-none">
          <span>{field.minDb.toFixed(1)}</span>
          <span
            className="inline-block w-14 h-2 rounded-[1px]"
            style={{ background: 'linear-gradient(90deg, #232729 0%, #e8e3d9 100%)' }}
          />
          <span>{field.maxDb.toFixed(1)} dB</span>
        </div>
      </div>

      <div className="px-3 py-1.5 border-t border-line bg-surface-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
        <span>{TOY_LOG_LAW_LABEL} · darker = wind deficit, brighter = speed-up</span>
        <span className="font-mono tabular-nums">
          U10 range: {field.u10Min.toFixed(2)}–{field.u10Max.toFixed(2)} m/s
        </span>
      </div>
    </div>
  );
};
