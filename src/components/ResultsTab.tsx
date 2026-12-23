import React, { useMemo, useState } from 'react';
import { Trash2, Download, FileText, Image as ImageIcon, FolderOpen, Code2, Info } from 'lucide-react';
import { regenerateBundle } from '../engine/artifacts.ts';
import {
  ARM_DISCLAIMER,
  formatEngineLabel,
  type RunDescriptor,
  type SvgFigure,
} from '../engine/types.ts';
import { downloadTextFile } from '../lib/api.ts';
import { FigureGrid } from './SvgLightbox.tsx';

interface ResultsTabProps {
  localRuns: RunDescriptor[];
  serverRuns: RunDescriptor[];
  online: boolean;
  currentConfigHash: string;
  selectedRunId: string | null;
  onSelectRun: (id: string) => void;
  onDeleteRun: (run: RunDescriptor) => void;
  onOpenFigure: (fig: SvgFigure) => void;
}

type SubTab = 'report' | 'figures' | 'files' | 'json';

export const ResultsTab: React.FC<ResultsTabProps> = ({
  localRuns,
  serverRuns,
  online,
  currentConfigHash,
  selectedRunId,
  onSelectRun,
  onDeleteRun,
  onOpenFigure,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('report');

  // Merge server (cap 30) and local descriptor cache (cap 14) without duplicates
  const allRuns = useMemo(() => {
    const map = new Map<string, { run: RunDescriptor; source: 'local' | 'server' }>();
    for (const r of serverRuns) map.set(r.id, { run: r, source: 'server' });
    for (const r of localRuns) map.set(r.id, { run: r, source: 'local' });
    return Array.from(map.values()).sort((a, b) => b.run.ts.localeCompare(a.run.ts));
  }, [localRuns, serverRuns]);

  const activeEntry =
    allRuns.find((e) => e.run.id === selectedRunId) ?? allRuns[0] ?? null;

  const bundle = useMemo(() => {
    if (!activeEntry) return null;
    return regenerateBundle(activeEntry.run, currentConfigHash);
  }, [activeEntry, currentConfigHash]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[310px_1fr] gap-4 items-start">
      {/* Run History Sidebar */}
      <aside className="border border-line rounded-[6px] bg-surface overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-line flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-ink">Run History</h2>
          <span className="font-mono text-[10px] text-ink-muted">
            {localRuns.length}/14 local{online ? ` · ${serverRuns.length}/30 server` : ''}
          </span>
        </div>

        {!online && (
          <div className="px-3 py-2 border-b border-line bg-surface-2 text-[10px] text-ink-muted">
            Offline cache shows up to 14 descriptors. Any additional server runs (15–30) remain on disk under out/runs/.
          </div>
        )}

        <div className="divide-y divide-line max-h-[540px] overflow-y-auto">
          {allRuns.map(({ run, source }) => {
            const active = activeEntry?.run.id === run.id;
            return (
              <div
                key={run.id}
                className={`flex items-start justify-between gap-2 px-3 py-2.5 transition-colors ${
                  active ? 'bg-surface-2' : 'bg-paper hover:bg-surface-2/60'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectRun(run.id)}
                  className="text-left min-w-0 flex-1"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[10px] px-1 py-0.5 border border-line rounded-[3px] bg-surface text-ink-muted uppercase">
                      {run.kind}
                    </span>
                    <span className="font-mono text-xs text-ink truncate">{run.id}</span>
                  </div>
                  <div className="text-[10px] text-ink-muted mt-1 font-mono tabular-nums">
                    seed {run.params.seed} · {run.config_hash.slice(0, 8)} · {source}
                  </div>
                  <div className="text-[10px] text-ink-muted mt-0.5">
                    {formatEngineLabel(run.execution, run.physics)}
                  </div>
                </button>
                {source === 'local' && (
                  <button
                    type="button"
                    onClick={() => onDeleteRun(run)}
                    className="p-1 text-ink-muted hover:text-brick rounded-[4px]"
                    aria-label={`Delete run ${run.id}`}
                    title="Delete local descriptor"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
          {allRuns.length === 0 && (
            <div className="px-4 py-8 text-center text-xs text-ink-muted">
              No completed runs yet. Start an MVP or Identifiability run to populate history.
            </div>
          )}
        </div>
      </aside>

      {/* Regenerated Artifact Viewer */}
      <section className="space-y-3 min-w-0">
        {!bundle && (
          <div className="border border-line rounded-[6px] bg-surface p-8 text-center text-xs text-ink-muted">
            Select a stored run descriptor to regenerate its report, figures, CSV files, and summary JSON from its runtime snapshot.
          </div>
        )}

        {bundle && (
          <div className="border border-line rounded-[6px] bg-surface overflow-hidden">
            <div className="px-4 py-3 border-b border-line flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-medium text-ink font-mono">{bundle.descriptor.id}</h3>
                <p className="text-[11px] text-ink-muted">
                  {formatEngineLabel(bundle.descriptor.execution, bundle.descriptor.physics)} ·{' '}
                  {new Date(bundle.descriptor.ts).toUTCString()} · hash{' '}
                  <span className="font-mono">{bundle.descriptor.config_hash}</span>
                </p>
              </div>
              <div className="flex gap-1 border border-line rounded-[4px] p-0.5 bg-paper">
                {(
                  [
                    ['report', 'Report', FileText],
                    ['figures', 'Figures', ImageIcon],
                    ['files', 'Files', FolderOpen],
                    ['json', 'Summary JSON', Code2],
                  ] as const
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSubTab(id)}
                    className={`flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-[3px] whitespace-nowrap transition-colors ${
                      subTab === id
                        ? 'bg-slate-accent text-paper font-medium'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {bundle.configMismatch && (
              <div className="flex items-center gap-2 px-4 py-2 border-b border-line bg-clay/10 text-[11px] text-clay">
                <Info className="w-3.5 h-3.5 shrink-0" />
                Regenerated with the configuration stored at run time (differs from current Config).
              </div>
            )}

            <div className="px-4 py-2 border-b border-line bg-surface-2 text-[11px] text-ink-muted">
              {ARM_DISCLAIMER}
            </div>

            <div className="p-4">
              {subTab === 'report' && (
                <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-ink bg-paper p-3.5 rounded-[4px] border border-line overflow-x-auto">
                  {bundle.reportMd}
                </pre>
              )}

              {subTab === 'figures' && (
                <FigureGrid figures={bundle.figures} onOpen={onOpenFigure} />
              )}

              {subTab === 'files' && (
                <div className="divide-y divide-line border border-line rounded-[4px] overflow-hidden">
                  {bundle.files.map((f) => (
                    <div
                      key={f.name}
                      className="flex items-center justify-between gap-2 px-3 py-2 bg-paper text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-mono text-ink">{f.name}</span>
                        <span className="ml-2 text-[10px] text-ink-muted font-mono">
                          {f.content.length} B · {f.mime}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => downloadTextFile(`${bundle.descriptor.id}-${f.name}`, f.content, f.mime)}
                        className="flex items-center gap-1 px-2 py-1 text-[11px] border border-line rounded-[4px] bg-surface hover:bg-surface-2 text-ink"
                      >
                        <Download className="w-3 h-3" /> Download
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {subTab === 'json' && (
                <pre className="font-mono text-[11px] leading-relaxed text-ink bg-paper p-3.5 rounded-[4px] border border-line overflow-x-auto max-h-[520px]">
                  {JSON.stringify(bundle.summary, null, 2)}
                </pre>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
