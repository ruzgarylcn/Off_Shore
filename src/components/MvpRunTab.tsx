import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Play, Square, Download } from 'lucide-react';
import { extractSnapshot } from '../engine/constants.ts';
import { generateSigma0Field } from '../engine/operator.ts';
import {
  ALL_CLASSES,
  ARM_DISCLAIMER,
  CLASS_META,
  formatEngineLabel,
  type ArtifactBundle,
  type MvpParams,
  type MvpSummary,
  type StabilityClass,
  type SvgFigure,
  type WakesarConfig,
} from '../engine/types.ts';
import { downloadTextFile } from '../lib/api.ts';
import { Sigma0Canvas } from './Sigma0Canvas.tsx';
import { FigureGrid } from './SvgLightbox.tsx';

interface MvpRunTabProps {
  config: WakesarConfig;
  params: MvpParams;
  onChangeParams: (next: MvpParams) => void;
  running: boolean;
  runningElsewhere: boolean;
  stage: number;
  totalStages: number;
  stageLabel: string;
  logs: string[];
  bundle: ArtifactBundle | null;
  onStart: () => void;
  onStop: () => void;
  onOpenFigure: (fig: SvgFigure) => void;
}

export const MvpRunTab: React.FC<MvpRunTabProps> = ({
  config,
  params,
  onChangeParams,
  running,
  runningElsewhere,
  stage,
  totalStages,
  stageLabel,
  logs,
  bundle,
  onStart,
  onStop,
  onOpenFigure,
}) => {
  const [previewClass, setPreviewClass] = useState<StabilityClass>('S');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showAllValues, setShowAllValues] = useState(false);

  const snapshot = useMemo(() => extractSnapshot(config), [config]);
  const liveField = useMemo(
    () =>
      generateSigma0Field(
        previewClass,
        params.u_inf,
        params.looks,
        params.seed,
        params.tke,
        params.grid_m,
        params.yaw_deg,
        snapshot
      ),
    [previewClass, params.u_inf, params.looks, params.seed, params.tke, params.grid_m, params.yaw_deg, snapshot]
  );

  const summary = bundle?.summary.kind === 'mvp' ? (bundle.summary as MvpSummary) : null;

  const update = <K extends keyof MvpParams>(key: K, val: MvpParams[K]) => {
    onChangeParams({ ...params, [key]: val });
  };

  const applyPreset = (cls: StabilityClass, tke: boolean, yawDeg: number) => {
    setPreviewClass(cls);
    onChangeParams({ ...params, tke, yaw_deg: yawDeg });
  };

  return (
    <div className="space-y-6">
      {/* Clear Plain-Language Intro & Quick Presets */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-line pb-4">
        <div className="max-w-2xl">
          <h1 className="text-xl font-semibold tracking-tight text-ink">
            Synthetic Wake Sign-Flip Simulator
          </h1>
          <p className="text-sm text-ink-muted mt-1 leading-relaxed">
            Explore how atmospheric stability shifts a turbine wake&apos;s simulated radar signature from a <strong className="text-sea font-medium">dark wind deficit (− dB)</strong> to a <strong className="text-moss font-medium">bright speed-up (+ dB)</strong>. Adjust controls on the left to update the map live, then press Run to generate full curves and reports.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="text-xs text-ink-muted mr-1">Try preset:</span>
          <button
            type="button"
            onClick={() => applyPreset('N', true, 0)}
            className="px-3 py-1.5 text-xs rounded-[4px] border border-line bg-surface hover:bg-surface-2 text-ink whitespace-nowrap"
          >
            Neutral deficit
          </button>
          <button
            type="button"
            onClick={() => applyPreset('S', true, 18)}
            className="px-3 py-1.5 text-xs rounded-[4px] border border-line bg-surface hover:bg-surface-2 text-ink whitespace-nowrap"
          >
            Stable speed-up
          </button>
          <button
            type="button"
            onClick={() => applyPreset('S', false, 18)}
            className="px-3 py-1.5 text-xs rounded-[4px] border border-line bg-surface hover:bg-surface-2 text-ink whitespace-nowrap"
          >
            TKE off (no flip)
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-6 items-start">
        {/* Clean Grouped Control Rail */}
        <aside className="border border-line rounded-[6px] bg-surface p-4 space-y-5">
          {/* Group 1: Atmosphere */}
          <div className="space-y-3">
            <h2 className="text-xs font-semibold text-ink">1. Atmosphere &amp; Surface Mixing</h2>
            <div className="grid grid-cols-2 gap-1.5">
              {ALL_CLASSES.map((cls) => (
                <button
                  key={cls}
                  type="button"
                  onClick={() => setPreviewClass(cls)}
                  title={`${CLASS_META[cls].label} (${CLASS_META[cls].hOverL})`}
                  className={`px-2.5 py-2 text-left rounded-[4px] border transition-colors ${
                    previewClass === cls
                      ? 'bg-slate-accent text-paper border-slate-accent'
                      : 'bg-paper text-ink border-line hover:bg-surface-2'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span>{CLASS_META[cls].label}</span>
                    <span className="font-mono opacity-80">{cls}</span>
                  </div>
                  <div
                    className={`text-[10px] mt-0.5 font-mono ${
                      previewClass === cls ? 'text-paper/80' : 'text-ink-muted'
                    }`}
                  >
                    {CLASS_META[cls].hOverL}
                  </div>
                </button>
              ))}
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-[4px] border border-line bg-paper cursor-pointer">
              <input
                type="checkbox"
                checked={params.tke}
                onChange={(e) => update('tke', e.target.checked)}
                className="mt-0.5 accent-slate-accent"
              />
              <span className="text-xs leading-snug">
                <strong className="text-ink font-medium block">TKE surface mixing</strong>
                <span className="text-[11px] text-ink-muted">
                  {params.tke
                    ? 'On: stable classes can produce a bright speed-up stripe.'
                    : 'Off: removes the speed-up branch so wakes always show deficit.'}
                </span>
              </span>
            </label>
          </div>

          {/* Group 2: Wind & Steering */}
          <div className="space-y-3 border-t border-line pt-4">
            <h2 className="text-xs font-semibold text-ink">2. Wind &amp; Rotor Yaw</h2>
            <label className="block text-xs text-ink-muted">
              <span className="flex justify-between">
                <span>Ambient wind speed (U∞)</span>
                <span className="font-mono tabular-nums text-ink font-medium">{params.u_inf.toFixed(1)} m/s</span>
              </span>
              <input
                type="range"
                min={4}
                max={20}
                step={0.5}
                value={params.u_inf}
                onChange={(e) => update('u_inf', Number(e.target.value))}
                className="mt-1.5 w-full accent-slate-accent"
              />
            </label>

            <label className="block text-xs text-ink-muted">
              <span className="flex justify-between">
                <span>Yaw steering angle (γ)</span>
                <span className="font-mono tabular-nums text-ink font-medium">{params.yaw_deg}°</span>
              </span>
              <input
                type="range"
                min={-30}
                max={30}
                step={1}
                value={params.yaw_deg}
                onChange={(e) => update('yaw_deg', Number(e.target.value))}
                className="mt-1.5 w-full accent-slate-accent"
              />
              <span className="block text-[10px] text-ink-muted mt-0.5">
                Deflects the wake sideways downstream.
              </span>
            </label>
          </div>

          {/* Group 3: Collapsible Advanced Settings */}
          <div className="border-t border-line pt-3">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="flex items-center justify-between w-full text-xs font-medium text-ink-muted hover:text-ink py-1"
            >
              <span>Advanced settings (grid &amp; seed)</span>
              {showAdvanced ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>

            {showAdvanced && (
              <div className="grid grid-cols-2 gap-2.5 mt-3">
                <label className="block text-[11px] text-ink-muted">
                  Scenes
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={params.scenes}
                    onChange={(e) => update('scenes', Math.max(1, Number(e.target.value) || 1))}
                    className="mt-1 w-full px-2 py-1.5 text-xs font-mono tabular-nums border border-line rounded-[4px] bg-paper text-ink"
                  />
                </label>
                <label className="block text-[11px] text-ink-muted">
                  Speckle looks
                  <input
                    type="number"
                    min={1}
                    max={64}
                    value={params.looks}
                    onChange={(e) => update('looks', Math.max(1, Number(e.target.value) || 1))}
                    className="mt-1 w-full px-2 py-1.5 text-xs font-mono tabular-nums border border-line rounded-[4px] bg-paper text-ink"
                  />
                </label>
                <label className="block text-[11px] text-ink-muted">
                  Grid spacing [m]
                  <input
                    type="number"
                    min={20}
                    max={400}
                    step={10}
                    value={params.grid_m}
                    onChange={(e) => update('grid_m', Math.max(20, Math.min(400, Number(e.target.value) || 120)))}
                    className="mt-1 w-full px-2 py-1.5 text-xs font-mono tabular-nums border border-line rounded-[4px] bg-paper text-ink"
                  />
                </label>
                <label className="block text-[11px] text-ink-muted">
                  Reg. α
                  <input
                    type="number"
                    step={0.01}
                    min={0}
                    max={2}
                    value={params.alpha}
                    onChange={(e) => update('alpha', Math.max(0, Math.min(2, Number(e.target.value) || 0)))}
                    className="mt-1 w-full px-2 py-1.5 text-xs font-mono tabular-nums border border-line rounded-[4px] bg-paper text-ink"
                  />
                </label>
                <label className="col-span-2 block text-[11px] text-ink-muted">
                  Random seed (for reproducibility)
                  <input
                    type="number"
                    min={1}
                    value={params.seed}
                    onChange={(e) => update('seed', Math.max(1, Math.round(Number(e.target.value) || 1729)))}
                    className="mt-1 w-full px-2 py-1.5 text-xs font-mono tabular-nums border border-line rounded-[4px] bg-paper text-ink"
                  />
                </label>
              </div>
            )}
          </div>

          <div className="pt-1">
            {!running ? (
              <button
                type="button"
                disabled={runningElsewhere}
                onClick={onStart}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-[4px] bg-slate-accent text-paper text-xs font-semibold hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                {runningElsewhere ? 'Another run is active…' : 'Run simulation & generate report'}
              </button>
            ) : (
              <button
                type="button"
                onClick={onStop}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-[4px] bg-brick text-paper text-xs font-semibold hover:opacity-90 whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5" />
                Stop simulation (Esc)
              </button>
            )}
            <p className="text-[10px] text-ink-muted text-center mt-1.5">
              Shortcut: Ctrl/Cmd + Enter to run · Esc to stop
            </p>
          </div>
        </aside>

        {/* Main Scientific Stage */}
        <section className="space-y-5 min-w-0">
          <Sigma0Canvas
            field={liveField}
            stabilityClass={previewClass}
            tkeOn={params.tke}
            uInf={params.u_inf}
            looks={params.looks}
            seed={params.seed}
            yawDeg={params.yaw_deg}
            snapshot={snapshot}
          />

          {/* Live Readout Row — Always visible immediately */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 border border-line rounded-[6px] bg-surface">
              <div className="text-[11px] text-ink-muted">Active stability class</div>
              <div className="mt-1 text-base font-semibold text-ink">
                {CLASS_META[previewClass].label}{' '}
                <span className="font-mono text-xs text-ink-muted">({previewClass})</span>
              </div>
              <div className="text-[11px] text-ink-muted mt-0.5 font-mono">{CLASS_META[previewClass].hOverL}</div>
            </div>
            <div className="p-3.5 border border-line rounded-[6px] bg-surface">
              <div className="text-[11px] text-ink-muted">Wake center Δσ⁰</div>
              <div
                className={`mt-1 text-base font-mono font-semibold tabular-nums ${
                  liveField.wakeCenterDeltaDb > 0 ? 'text-moss' : 'text-sea'
                }`}
              >
                {liveField.wakeCenterDeltaDb >= 0 ? '+' : ''}
                {liveField.wakeCenterDeltaDb.toFixed(3)} dB
              </div>
              <div className="text-[11px] text-ink-muted mt-0.5">Relative to free-stream</div>
            </div>
            <div className="p-3.5 border border-line rounded-[6px] bg-surface">
              <div className="text-[11px] text-ink-muted">Observed regime</div>
              <div
                className={`mt-1 text-base font-semibold ${
                  liveField.regime === 'speed-up'
                    ? 'text-moss'
                    : liveField.regime === 'deficit'
                    ? 'text-sea'
                    : 'text-ink'
                }`}
              >
                {liveField.regime === 'speed-up'
                  ? 'Bright speed-up'
                  : liveField.regime === 'deficit'
                  ? 'Dark deficit'
                  : 'Near-neutral'}
              </div>
              <div className="text-[11px] text-ink-muted mt-0.5">TKE mixing {params.tke ? 'enabled' : 'disabled'}</div>
            </div>
            <div className="p-3.5 border border-line rounded-[6px] bg-surface">
              <div className="text-[11px] text-ink-muted">Surface wind range</div>
              <div className="mt-1 text-base font-mono font-semibold tabular-nums text-ink">
                {liveField.u10Min.toFixed(2)}–{liveField.u10Max.toFixed(2)}
                <span className="text-xs font-normal text-ink-muted ml-1">m/s</span>
              </div>
              <div className="text-[11px] text-ink-muted mt-0.5">Ambient U∞ = {params.u_inf.toFixed(1)} m/s</div>
            </div>
          </div>

          {/* Progress & Streaming Log */}
          {(running || logs.length > 0) && (
            <div className="border border-line rounded-[6px] bg-surface overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-line text-xs">
                <span className="font-medium text-ink">
                  {running ? `Step ${stage} of ${totalStages}: ${stageLabel}` : stageLabel || 'Simulation log'}
                </span>
                <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                  {running ? 'Running…' : `${logs.length} log entries`}
                </span>
              </div>
              <div className="h-1 bg-surface-2">
                <div
                  className="h-full bg-slate-accent transition-all duration-200"
                  style={{ width: `${Math.min(100, (stage / Math.max(1, totalStages)) * 100)}%` }}
                />
              </div>
              <div
                className="p-3 max-h-32 overflow-y-auto font-mono text-[11px] leading-relaxed text-ink-muted space-y-0.5 bg-paper"
                aria-live="polite"
              >
                {logs.map((line, i) => (
                  <div key={i} className="break-all">
                    {line}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Full Run Summary & Figures */}
          {summary && bundle && (
            <div className="space-y-5">
              <div className="border border-line rounded-[6px] bg-surface p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-ink">
                      Completed Run Summary · <span className="font-mono font-normal">{bundle.descriptor.id}</span>
                    </h3>
                    <p className="text-xs text-ink-muted mt-0.5">
                      {formatEngineLabel(bundle.descriptor.execution, bundle.descriptor.physics)} · hash{' '}
                      <span className="font-mono">{bundle.descriptor.config_hash}</span> · seed{' '}
                      <span className="font-mono">{bundle.descriptor.params.seed}</span>
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => downloadTextFile(`${bundle.descriptor.id}-report.md`, bundle.reportMd, 'text/markdown')}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-line rounded-[4px] bg-paper hover:bg-surface-2 text-ink whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" /> report.md
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadTextFile(
                          `${bundle.descriptor.id}-summary.json`,
                          JSON.stringify(summary, null, 2),
                          'application/json'
                        )
                      }
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-line rounded-[4px] bg-paper hover:bg-surface-2 text-ink whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5" /> summary.json
                    </button>
                  </div>
                </div>

                <p className="text-xs text-ink-muted bg-surface-2 px-3.5 py-2.5 rounded-[4px] border border-line leading-relaxed">
                  {ARM_DISCLAIMER}
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 border border-line rounded-[4px] bg-paper">
                    <div className="text-[11px] text-ink-muted">Near-neutral (N)</div>
                    <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-sea">
                      {summary.metrics.neutral_delta_sigma0_db >= 0 ? '+' : ''}
                      {summary.metrics.neutral_delta_sigma0_db.toFixed(3)} dB
                    </div>
                  </div>
                  <div className="p-3 border border-line rounded-[4px] bg-paper">
                    <div className="text-[11px] text-ink-muted">Stable (S)</div>
                    <div
                      className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                        summary.metrics.stable_delta_sigma0_db > 0 ? 'text-moss' : 'text-sea'
                      }`}
                    >
                      {summary.metrics.stable_delta_sigma0_db >= 0 ? '+' : ''}
                      {summary.metrics.stable_delta_sigma0_db.toFixed(3)} dB
                    </div>
                  </div>
                  <div className="p-3 border border-line rounded-[4px] bg-paper">
                    <div className="text-[11px] text-ink-muted">Sign flip detected</div>
                    <div
                      className={`mt-1 text-sm font-semibold ${
                        summary.metrics.sign_flip_present ? 'text-moss' : 'text-clay'
                      }`}
                    >
                      {summary.metrics.sign_flip_present ? 'Yes (observed)' : 'No (suppressed)'}
                    </div>
                  </div>
                  <div className="p-3 border border-line rounded-[4px] bg-paper">
                    <div className="text-[11px] text-ink-muted">DEL proxy ({Math.abs(params.yaw_deg)}° yaw)</div>
                    <div className="mt-1 font-mono text-sm font-semibold tabular-nums text-ink">
                      {summary.metrics.del_steered_ratio.toFixed(3)}×
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowAllValues((v) => !v)}
                  className="flex items-center gap-1 text-xs font-medium text-slate-accent hover:underline"
                >
                  {showAllValues ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                  {showAllValues ? 'Hide full class table' : 'Show full class table (U, N, S, VS)'}
                </button>

                {showAllValues && (
                  <div className="overflow-x-auto border border-line rounded-[4px]">
                    <table className="w-full text-xs font-mono tabular-nums">
                      <thead className="bg-surface-2 text-ink-muted text-[11px]">
                        <tr>
                          <th className="text-left px-3 py-2 font-medium">Class</th>
                          <th className="text-right px-3 py-2 font-medium">coupling</th>
                          <th className="text-right px-3 py-2 font-medium">c_tke</th>
                          <th className="text-right px-3 py-2 font-medium">d_surf</th>
                          <th className="text-right px-3 py-2 font-medium">U10 [m/s]</th>
                          <th className="text-right px-3 py-2 font-medium">Δσ⁰ [dB]</th>
                          <th className="text-left px-3 py-2 font-medium">Regime</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {summary.classResponses.map((r) => (
                          <tr key={r.stabilityClass} className="bg-paper">
                            <td className="px-3 py-2 text-ink">{r.stabilityClass}</td>
                            <td className="px-3 py-2 text-right">{r.coupling.toFixed(2)}</td>
                            <td className="px-3 py-2 text-right">{r.c_tke.toFixed(2)}</td>
                            <td className="px-3 py-2 text-right">
                              {r.d_surf >= 0 ? '+' : ''}
                              {r.d_surf.toFixed(2)}
                            </td>
                            <td className="px-3 py-2 text-right">{r.u10_ms.toFixed(4)}</td>
                            <td className="px-3 py-2 text-right">
                              {r.delta_sigma0_db >= 0 ? '+' : ''}
                              {r.delta_sigma0_db.toFixed(4)}
                            </td>
                            <td className="px-3 py-2">{r.regime}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <FigureGrid figures={bundle.figures} onOpen={onOpenFigure} />
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
