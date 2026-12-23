import React, { useMemo, useState } from 'react';
import { Play, Square, Download, AlertTriangle, ArrowUpDown, Search } from 'lucide-react';
import {
  ALL_CLASSES,
  ALL_PARAMS,
  ARM_DISCLAIMER,
  PARAM_META,
  type ArtifactBundle,
  type IdentFlag,
  type IdentParams,
  type IdentifiabilityRow,
  type IdentifiabilitySummary,
  type ParamId,
  type StabilityClass,
  type SvgFigure,
} from '../engine/types.ts';
import { downloadTextFile } from '../lib/api.ts';
import { FigureGrid } from './SvgLightbox.tsx';

interface IdentifiabilityTabProps {
  params: IdentParams;
  onChangeParams: (next: IdentParams) => void;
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

type SortKey = 'param' | 'stabilityClass' | 'estimate' | 'relWidth' | 'flag';

const FLAG_OPTIONS: IdentFlag[] = ['identifiable', 'weak', 'non-identifiable', 'not-represented'];

function flagColor(flag: IdentFlag): string {
  if (flag === 'identifiable') return 'text-moss border-moss/40 bg-moss/10';
  if (flag === 'weak') return 'text-clay border-clay/40 bg-clay/10';
  if (flag === 'non-identifiable') return 'text-brick border-brick/40 bg-brick/10';
  return 'text-ink-muted border-line bg-surface-2';
}

export const IdentifiabilityTab: React.FC<IdentifiabilityTabProps> = ({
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
  const [activeFlags, setActiveFlags] = useState<Set<IdentFlag>>(new Set(FLAG_OPTIONS));
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState<StabilityClass | 'ALL'>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('stabilityClass');
  const [sortAsc, setSortAsc] = useState(true);

  const summary = bundle?.summary.kind === 'ident' ? (bundle.summary as IdentifiabilitySummary) : null;

  const toggleClass = (cls: StabilityClass) => {
    const exists = params.classes.includes(cls);
    const next = exists ? params.classes.filter((c) => c !== cls) : [...params.classes, cls];
    if (next.length > 0) onChangeParams({ ...params, classes: next });
  };

  const toggleParam = (p: ParamId) => {
    const exists = params.params.includes(p);
    const next = exists ? params.params.filter((x) => x !== p) : [...params.params, p];
    if (next.length > 0) onChangeParams({ ...params, params: next });
  };

  const toggleFlag = (f: IdentFlag) => {
    const next = new Set(activeFlags);
    if (next.has(f)) {
      if (next.size > 1) next.delete(f);
    } else {
      next.add(f);
    }
    setActiveFlags(next);
  };

  const flagCounts = useMemo(() => {
    const counts: Record<IdentFlag, number> = {
      identifiable: 0,
      weak: 0,
      'non-identifiable': 0,
      'not-represented': 0,
    };
    if (!summary) return counts;
    for (const r of summary.rows) {
      counts[r.flag]++;
    }
    return counts;
  }, [summary]);

  const filteredRows = useMemo(() => {
    if (!summary) return [];
    const q = search.trim().toLowerCase();
    return summary.rows
      .filter((r) => activeFlags.has(r.flag))
      .filter((r) => classFilter === 'ALL' || r.stabilityClass === classFilter)
      .filter(
        (r) =>
          !q ||
          r.param.toLowerCase().includes(q) ||
          r.stabilityClass.toLowerCase().includes(q) ||
          (r.waterbedPartner ?? '').toLowerCase().includes(q) ||
          r.flag.toLowerCase().includes(q)
      )
      .sort((a: IdentifiabilityRow, b: IdentifiabilityRow) => {
        let cmp = 0;
        if (sortKey === 'param') cmp = a.param.localeCompare(b.param);
        else if (sortKey === 'stabilityClass')
          cmp = ALL_CLASSES.indexOf(a.stabilityClass) - ALL_CLASSES.indexOf(b.stabilityClass);
        else if (sortKey === 'estimate') cmp = a.estimate - b.estimate;
        else if (sortKey === 'relWidth') cmp = (a.relWidth ?? 999) - (b.relWidth ?? 999);
        else cmp = a.flag.localeCompare(b.flag);
        return sortAsc ? cmp : -cmp;
      });
  }, [summary, activeFlags, classFilter, search, sortKey, sortAsc]);

  const filteredDerived = useMemo(() => {
    if (!summary) return [];
    const q = search.trim().toLowerCase();
    return summary.derivedCombinations
      .filter((d) => classFilter === 'ALL' || d.stabilityClass === classFilter)
      .filter(
        (d) =>
          !q ||
          d.id.toLowerCase().includes(q) ||
          d.expression.toLowerCase().includes(q) ||
          d.stabilityClass.toLowerCase().includes(q)
      )
      .sort(
        (a, b) =>
          ALL_CLASSES.indexOf(a.stabilityClass) - ALL_CLASSES.indexOf(b.stabilityClass) ||
          a.id.localeCompare(b.id)
      );
  }, [summary, classFilter, search]);

  const onSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[310px_1fr] gap-4 items-start">
      {/* Control Rail */}
      <aside className="border border-line rounded-[6px] bg-surface p-3.5 space-y-3.5">
        <div className="flex items-center justify-between border-b border-line pb-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-ink">Identifiability Controls</h2>
          <span className="font-mono text-[10px] text-ink-muted">Ctrl+Enter</span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block text-[11px] text-ink-muted">
            Scenes / class (n_obs)
            <input
              type="number"
              min={2}
              max={500}
              value={params.scenes_per_class}
              onChange={(e) =>
                onChangeParams({ ...params, scenes_per_class: Math.max(2, Number(e.target.value) || 2) })
              }
              className="mt-1 w-full px-2 py-1.5 text-xs font-mono tabular-nums border border-line rounded-[4px] bg-paper text-ink"
            />
          </label>
          <label className="block text-[11px] text-ink-muted">
            Seed
            <input
              type="number"
              min={1}
              value={params.seed}
              onChange={(e) =>
                onChangeParams({ ...params, seed: Math.max(1, Math.round(Number(e.target.value) || 1729)) })
              }
              className="mt-1 w-full px-2 py-1.5 text-xs font-mono tabular-nums border border-line rounded-[4px] bg-paper text-ink"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block text-[11px] text-ink-muted">
            CI level
            <select
              value={params.ci}
              onChange={(e) => onChangeParams({ ...params, ci: Number(e.target.value) })}
              className="mt-1 w-full px-2 py-1.5 text-xs font-mono border border-line rounded-[4px] bg-paper text-ink"
            >
              <option value={0.9}>90%</option>
              <option value={0.95}>95%</option>
              <option value={0.99}>99%</option>
            </select>
          </label>
          <label className="block text-[11px] text-ink-muted">
            Grid Δx [m]
            <input
              type="number"
              min={40}
              max={300}
              step={20}
              value={params.grid_m ?? 120}
              onChange={(e) =>
                onChangeParams({ ...params, grid_m: Math.max(40, Math.min(300, Number(e.target.value) || 120)) })
              }
              className="mt-1 w-full px-2 py-1.5 text-xs font-mono tabular-nums border border-line rounded-[4px] bg-paper text-ink"
            />
          </label>
        </div>

        <div>
          <span className="block text-[11px] text-ink-muted mb-1.5">Stability classes</span>
          <div className="grid grid-cols-4 gap-1">
            {ALL_CLASSES.map((cls) => {
              const on = params.classes.includes(cls);
              return (
                <button
                  key={cls}
                  type="button"
                  onClick={() => toggleClass(cls)}
                  className={`py-1.5 text-xs font-mono rounded-[4px] border transition-colors ${
                    on
                      ? 'bg-slate-accent text-paper border-slate-accent font-medium'
                      : 'bg-paper text-ink-muted border-line hover:bg-surface-2'
                  }`}
                >
                  {cls}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <span className="text-[11px] text-ink-muted">Target parameters (explicit selection)</span>
            <span className="font-mono text-[10px] text-ink-muted">{params.params.length}/7</span>
          </div>
          <div className="space-y-1">
            {ALL_PARAMS.map((p) => {
              const checked = params.params.includes(p);
              return (
                <label
                  key={p}
                  title={PARAM_META[p].description}
                  className="flex items-center justify-between gap-2 px-2 py-1 rounded-[4px] border border-line bg-paper text-[11px] cursor-pointer hover:bg-surface-2/60"
                >
                  <span className="flex items-center gap-2 font-mono text-ink">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleParam(p)}
                      className="accent-slate-accent"
                    />
                    {p}
                  </span>
                  <span className="text-[10px] text-ink-muted">{PARAM_META[p].unit}</span>
                </label>
              );
            })}
          </div>
          <p className="mt-1.5 text-[10px] text-ink-muted leading-snug">
            Deselecting or locking a member of (c_tke, coupling) is explicit; otherwise the surface block is reparameterised onto d_surf = c_tke − coupling.
          </p>
        </div>

        <label className="flex items-center gap-2 text-[11px] text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={params.tke ?? true}
            onChange={(e) => onChangeParams({ ...params, tke: e.target.checked })}
            className="accent-slate-accent"
          />
          TKE surface mixing enabled
        </label>

        <label className="flex items-center gap-2 text-[11px] text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={params.waterbed_check}
            onChange={(e) => onChangeParams({ ...params, waterbed_check: e.target.checked })}
            className="accent-slate-accent"
          />
          Run computed near-degeneracy check (|r| &gt; {params.near_degeneracy_r})
        </label>

        <div className="pt-1 flex gap-2">
          {!running ? (
            <button
              type="button"
              disabled={runningElsewhere}
              onClick={onStart}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-[4px] bg-slate-accent text-paper text-xs font-medium hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              {runningElsewhere ? 'Run active…' : 'Analyze identifiability'}
            </button>
          ) : (
            <button
              type="button"
              onClick={onStop}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-[4px] bg-brick text-paper text-xs font-medium hover:opacity-90 whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5" />
              Stop (Esc)
            </button>
          )}
        </div>
      </aside>

      {/* Main Results Stage */}
      <section className="space-y-4 min-w-0">
        {(running || logs.length > 0) && !summary && (
          <div className="border border-line rounded-[6px] bg-surface p-3 text-xs">
            <div className="font-medium text-ink mb-1">
              {running ? `Stage ${stage}/${totalStages}: ${stageLabel}` : stageLabel}
            </div>
            <div className="h-1 bg-surface-2 mb-2">
              <div
                className="h-full bg-slate-accent transition-all duration-200"
                style={{ width: `${Math.min(100, (stage / Math.max(1, totalStages)) * 100)}%` }}
              />
            </div>
            <div className="font-mono text-[11px] text-ink-muted" aria-live="polite">
              {logs[logs.length - 1] ?? 'Waiting…'}
            </div>
          </div>
        )}

        {!summary && !running && (
          <div className="border border-line rounded-[6px] bg-surface p-6 text-center space-y-2">
            <h3 className="text-sm font-medium text-ink">No identifiability analysis yet</h3>
            <p className="text-xs text-ink-muted max-w-md mx-auto">
              Run the analysis to inspect the row-stacked Jacobian SVD, reparameterised d_surf = c_tke − coupling interval, physical-unit covariance C_theta = D · C_norm · D, and pair-level waterbed checks.
            </p>
          </div>
        )}

        {summary && bundle && (
          <>
            {/* Plain-English Headline Findings */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3.5 border border-line rounded-[6px] bg-surface">
                <div className="text-[11px] text-ink-muted">Exact structural degeneracy</div>
                <div className={`mt-1 text-sm font-semibold ${summary.waterbedSummary.exactStructuralFound ? 'text-brick' : 'text-moss'}`}>
                  {summary.waterbedSummary.exactStructuralFound ? 'Detected (c_tke, coupling)' : 'Not active (e.g. TKE off)'}
                </div>
                <p className="text-[11px] text-ink-muted mt-1 leading-snug">
                  {summary.waterbedSummary.exactStructuralFound
                    ? 'Only the difference d_surf = c_tke − coupling is observable from σ⁰.'
                    : 'Surface mixing column is excluded or fixed explicitly.'}
                </p>
              </div>
              <div className="p-3.5 border border-line rounded-[6px] bg-surface">
                <div className="text-[11px] text-ink-muted">Observable combination (d_surf)</div>
                <div className="mt-1 text-sm font-semibold text-ink font-mono tabular-nums">
                  {summary.derivedCombinations.length} reparameterised row(s)
                </div>
                <p className="text-[11px] text-ink-muted mt-1 leading-snug">
                  Reported separately below so individual c_tke &amp; coupling keep honest null CIs.
                </p>
              </div>
              <div className="p-3.5 border border-line rounded-[6px] bg-surface">
                <div className="text-[11px] text-ink-muted">Near-degeneracy pairs (|r| &gt; {params.near_degeneracy_r})</div>
                <div className={`mt-1 text-sm font-semibold font-mono tabular-nums ${summary.waterbedSummary.nearDegeneracyPairs.length > 0 ? 'text-clay' : 'text-moss'}`}>
                  {summary.waterbedSummary.nearDegeneracyPairs.length} pair(s)
                </div>
                <p className="text-[11px] text-ink-muted mt-1 leading-snug">
                  {summary.waterbedSummary.nearDegeneracyPairs.length > 0
                    ? `Example: ${summary.waterbedSummary.nearDegeneracyPairs[0].pair.join(' ↔ ')} (r=${summary.waterbedSummary.nearDegeneracyPairs[0].r.toFixed(2)})`
                    : 'No strong collinear pairs flagged above threshold.'}
                </p>
              </div>
            </div>

            {summary.dofWarning && (
              <div className="flex items-start gap-2.5 p-3 border border-brick/40 bg-brick/10 rounded-[6px] text-xs text-brick">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <strong className="font-semibold">Insufficient degrees of freedom — intervals refused: </strong>
                  {summary.dofWarning}
                </div>
              </div>
            )}

            {/* Class Diagnostics Strip */}
            <div className="border border-line rounded-[6px] bg-surface overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-line">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium text-ink">Class Diagnostics</span>
                  <span
                    className="font-mono text-[10px] px-1.5 py-0.5 rounded-[4px] border border-line bg-surface-2 text-ink-muted"
                    title="nRepresented = nFitted − nDerived + nReportedOnly (TKE on: 7 = 6 − 1 + 2; TKE off: 7 = 6 − 0 + 1)"
                  >
                    nRepresented = nFitted − nDerived + nReportedOnly
                  </span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const csv = bundle.files.find((f) => f.name === 'identifiability.csv');
                      if (csv) downloadTextFile(`${bundle.descriptor.id}-identifiability.csv`, csv.content, 'text/csv');
                    }}
                    className="flex items-center gap-1 px-2.5 py-1 text-[11px] border border-line rounded-[4px] bg-paper hover:bg-surface-2 text-ink"
                  >
                    <Download className="w-3 h-3" /> CSV
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        `${bundle.descriptor.id}-identifiability.json`,
                        JSON.stringify(summary, null, 2),
                        'application/json'
                      )
                    }
                    className="flex items-center gap-1 px-2.5 py-1 text-[11px] border border-line rounded-[4px] bg-paper hover:bg-surface-2 text-ink"
                  >
                    <Download className="w-3 h-3" /> JSON
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-[11px] font-mono tabular-nums">
                  <thead className="bg-surface-2 text-ink-muted">
                    <tr>
                      <th className="text-left px-3 py-1.5 font-medium">Class</th>
                      <th className="text-right px-3 py-1.5 font-medium">sigmaRatio</th>
                      <th className="text-right px-3 py-1.5 font-medium">κ</th>
                      <th className="text-right px-3 py-1.5 font-medium">nObs / nEff</th>
                      <th className="text-right px-3 py-1.5 font-medium">nPixels</th>
                      <th className="text-right px-3 py-1.5 font-medium">r</th>
                      <th
                        className="text-right px-3 py-1.5 font-medium"
                        title="nRepresented = nFitted − nDerived + nReportedOnly"
                      >
                        Fit / Der / RO
                      </th>
                      <th className="text-right px-3 py-1.5 font-medium">RSS [dB²]</th>
                      <th className="text-right px-3 py-1.5 font-medium">s² [dB²]</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {summary.classDiagnostics.map((d) => (
                      <tr key={d.stabilityClass} className="bg-paper">
                        <td className="px-3 py-1.5 font-semibold text-ink">{d.stabilityClass}</td>
                        <td className="px-3 py-1.5 text-right">
                          {d.sigmaRatio === 0 ? '0' : d.sigmaRatio.toExponential(2)}
                          {d.sigmaRatioSnapped ? '*' : ''}
                        </td>
                        <td className="px-3 py-1.5 text-right text-brick font-medium">{d.kappaDisplay}</td>
                        <td className="px-3 py-1.5 text-right">
                          {d.nObs} / {d.nEff}
                        </td>
                        <td className="px-3 py-1.5 text-right text-ink-muted">{d.nPixels}</td>
                        <td className="px-3 py-1.5 text-right">{d.retainedRank}</td>
                        <td className="px-3 py-1.5 text-right">
                          {d.nFitted} / {d.nDerived} / {d.nReportedOnly}
                          <span className="text-ink-muted"> ({d.nRepresented})</span>
                        </td>
                        <td className="px-3 py-1.5 text-right">{d.rss.toFixed(4)}</td>
                        <td className="px-3 py-1.5 text-right">
                          {d.residualVariance !== null ? d.residualVariance.toFixed(5) : 'null'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="px-3.5 py-2 border-t border-line bg-surface-2 text-[11px] text-ink-muted space-y-1">
                <div>
                  <strong className="text-ink font-medium">Independence model:</strong> intervals assume{' '}
                  <span className="font-mono">n_obs = scenes_per_class</span> independent scenes (
                  <span className="font-mono">nEff = nObs</span> by construction); treating correlated wake pixels as independent observations would be wrong.
                </div>
                <div>
                  <strong className="text-ink font-medium">Waterbed check:</strong> {summary.waterbedSummary.honestNote}
                </div>
              </div>
            </div>

            {/* Filter Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {FLAG_OPTIONS.map((f) => {
                  const active = activeFlags.has(f);
                  return (
                    <button
                      key={f}
                      type="button"
                      onClick={() => toggleFlag(f)}
                      title={
                        f === 'not-represented'
                          ? 'Expected count is 0 in the current fully-wired 7-parameter configuration — a zero is not a defect.'
                          : undefined
                      }
                      className={`px-2.5 py-1 text-[11px] rounded-[4px] border transition-colors whitespace-nowrap font-mono ${
                        active ? flagColor(f) + ' font-medium' : 'border-line bg-surface text-ink-muted opacity-65'
                      }`}
                    >
                      {f}: {flagCounts[f]}
                    </button>
                  );
                })}
                <span className="text-[10px] text-ink-muted ml-1">
                  (expected count 0 in this fully-wired configuration — a zero is not a defect.)
                </span>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={classFilter}
                  onChange={(e) => setClassFilter(e.target.value as StabilityClass | 'ALL')}
                  className="px-2 py-1 text-[11px] font-mono border border-line rounded-[4px] bg-surface text-ink"
                  aria-label="Filter by stability class"
                >
                  <option value="ALL">All classes</option>
                  {ALL_CLASSES.map((cls) => (
                    <option key={cls} value={cls}>
                      Class {cls}
                    </option>
                  ))}
                </select>
                <label className="relative">
                  <Search className="w-3 h-3 text-ink-muted absolute left-2 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter table…"
                    className="pl-6 pr-2 py-1 text-[11px] border border-line rounded-[4px] bg-surface text-ink w-36"
                  />
                </label>
              </div>
            </div>

            {/* Target-Parameter Identifiability Table */}
            <div className="border border-line rounded-[6px] bg-surface overflow-x-auto">
              <table className="w-full text-xs tabular-nums">
                <thead className="bg-surface-2 text-ink-muted text-[11px] border-b border-line">
                  <tr>
                    {(
                      [
                        ['stabilityClass', 'Class'],
                        ['param', 'Parameter'],
                        ['estimate', 'Estimate (phys)'],
                        ['relWidth', 'relWidth / width'],
                        ['flag', 'Flag & scope'],
                      ] as Array<[SortKey, string]>
                    ).map(([k, label]) => (
                      <th key={k} className="text-left px-3 py-2 font-medium whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onSort(k)}
                          className="inline-flex items-center gap-1 hover:text-ink"
                        >
                          {label}
                          <ArrowUpDown className="w-3 h-3 opacity-60" />
                        </button>
                      </th>
                    ))}
                    <th className="text-left px-3 py-2 font-medium whitespace-nowrap">95% CI (phys)</th>
                    <th className="text-left px-3 py-2 font-medium whitespace-nowrap">Waterbed / corr</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredRows.map((r) => (
                    <tr key={`${r.stabilityClass}-${r.param}`} className="bg-paper hover:bg-surface-2/50">
                      <td className="px-3 py-2 font-mono font-medium text-ink">{r.stabilityClass}</td>
                      <td className="px-3 py-2 font-mono">
                        <span className="text-ink">{r.param}</span>
                        <span className="ml-1.5 text-[10px] text-ink-muted">({r.role})</span>
                      </td>
                      <td className="px-3 py-2 font-mono text-ink">
                        {r.represented ? r.estimate.toFixed(4) : '—'}
                      </td>
                      <td className="px-3 py-2 font-mono text-ink-muted">
                        {r.relWidth !== null && r.relWidthApplicable
                          ? r.relWidth.toFixed(3)
                          : r.ciLo !== null && r.ciHi !== null
                          ? `abs ${(r.ciHi - r.ciLo).toFixed(4)}`
                          : '—'}
                      </td>
                      <td className="px-3 py-2">
                        <span className={`inline-block px-1.5 py-0.5 text-[10px] font-mono rounded-[4px] border ${flagColor(r.flag)}`}>
                          {r.jointlyIdentifiableOnly ? 'non-identifiable (jointly identifiable only)' : r.flag}
                        </span>
                        {r.ciScope === 'conditional-on-nullspace' && (
                          <span className="block text-[10px] text-ink-muted mt-0.5">conditional on null space</span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-ink-muted whitespace-nowrap">
                        {r.ciLo !== null && r.ciHi !== null
                          ? `[${r.ciLo.toFixed(4)}, ${r.ciHi.toFixed(4)}]`
                          : r.ciUnavailableReason === 'insufficient-dof'
                          ? 'insufficient-dof'
                          : 'null'}
                      </td>
                      <td className="px-3 py-2 text-[11px] text-ink-muted">
                        {r.waterbedKind !== 'none' ? (
                          <span className="font-mono text-brick">
                            {r.waterbedKind}: {r.waterbedPartner} (r={r.corrPair?.toFixed(2)})
                          </span>
                        ) : r.corrMaxPartner ? (
                          <span className="font-mono">
                            max |r|={r.corrMax?.toFixed(2)} ({r.corrMaxPartner})
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                  {filteredRows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-3 py-6 text-center text-ink-muted">
                        No target parameters match the active filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Separate Derived Identifiable Combinations Section */}
            <div className="border border-line rounded-[6px] bg-surface overflow-hidden">
              <div className="px-3.5 py-2.5 border-b border-line flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                    Derived Identifiable Combinations
                  </h3>
                  <p className="text-[11px] text-ink-muted">
                    Fitted directly as single observable parameters after reparameterisation (never mixed into target-parameter rows or selector).
                  </p>
                </div>
                <span className="font-mono text-[11px] text-ink-muted">{filteredDerived.length} row(s)</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs tabular-nums">
                  <thead className="bg-surface-2 text-ink-muted text-[11px] border-b border-line">
                    <tr>
                      <th className="text-left px-3 py-1.5 font-medium">Class</th>
                      <th className="text-left px-3 py-1.5 font-medium">Expression</th>
                      <th className="text-left px-3 py-1.5 font-medium">Estimate (phys)</th>
                      <th className="text-left px-3 py-1.5 font-medium">95% CI (phys)</th>
                      <th className="text-left px-3 py-1.5 font-medium">relWidth / width</th>
                      <th className="text-left px-3 py-1.5 font-medium">Flag</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {filteredDerived.map((d) => (
                      <tr key={d.id} className="bg-paper">
                        <td className="px-3 py-2 font-mono font-medium text-ink">{d.stabilityClass}</td>
                        <td className="px-3 py-2 font-mono text-ink">{d.expression}</td>
                        <td className="px-3 py-2 font-mono">
                          {d.estimate >= 0 ? '+' : ''}
                          {d.estimate.toFixed(4)}
                        </td>
                        <td className="px-3 py-2 font-mono text-ink-muted">
                          {d.ciLo !== null && d.ciHi !== null
                            ? `[${d.ciLo.toFixed(4)}, ${d.ciHi.toFixed(4)}]`
                            : d.ciUnavailableReason === 'insufficient-dof'
                            ? 'insufficient-dof'
                            : 'null'}
                        </td>
                        <td className="px-3 py-2 font-mono text-ink-muted">
                          {d.relWidth !== null && d.relWidthApplicable
                            ? d.relWidth.toFixed(3)
                            : d.ciLo !== null && d.ciHi !== null
                            ? `abs ${(d.ciHi - d.ciLo).toFixed(4)}`
                            : '—'}
                        </td>
                        <td className="px-3 py-2">
                          <span className={`inline-block px-1.5 py-0.5 text-[10px] font-mono rounded-[4px] border ${flagColor(d.flag)}`}>
                            {d.flag}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {filteredDerived.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-3 py-4 text-center text-ink-muted text-[11px]">
                          No reparameterised combinations active for this configuration (e.g., TKE is off or one member was explicitly deselected).
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <FigureGrid figures={bundle.figures} onOpen={onOpenFigure} />

            <p className="text-[11px] text-ink-muted bg-surface-2 px-3 py-2 rounded-[4px] border border-line">
              {ARM_DISCLAIMER}
            </p>
          </>
        )}
      </section>
    </div>
  );
};
