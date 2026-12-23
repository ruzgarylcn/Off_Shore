import React, { useMemo, useState } from 'react';
import { Copy, Check, Download, RotateCcw, Save, Edit3, Eye, AlertTriangle, ArrowRight } from 'lucide-react';
import {
  CANONICAL_CONFIG,
  cloneConfig,
  computeConfigHash,
  configToYaml,
  parseAndValidateConfig,
  toyLogLawSigma0,
  validateCoefficients,
} from '../engine/constants.ts';
import {
  ALL_CLASSES,
  CLASS_META,
  PLACEHOLDER_COEFF_CAPTION,
  type StabilityClass,
  type WakesarConfig,
} from '../engine/types.ts';
import { downloadTextFile, putServerConfig } from '../lib/api.ts';

interface ConfigTabProps {
  config: WakesarConfig;
  online: boolean;
  apiBase: string;
  onSaveConfig: (next: WakesarConfig) => void;
  onApplyToForms: (next: WakesarConfig) => void;
}

/** Safe tokenized YAML renderer using React spans (no raw HTML injection). */
const YamlLine: React.FC<{ line: string }> = ({ line }) => {
  const trimmed = line.trimStart();
  const indent = line.slice(0, line.length - trimmed.length);
  if (trimmed.startsWith('#')) {
    return (
      <span>
        {indent}
        <span className="text-ink-muted italic">{trimmed}</span>
      </span>
    );
  }
  const match = trimmed.match(/^([A-Za-z0-9_.-]+):(.*)$/);
  if (match) {
    const [, key, rest] = match;
    const val = rest.trim();
    const isNumOrBool = /^(true|false|null|-?\d+(\.\d+)?(e[+-]?\d+)?)$/i.test(val);
    return (
      <span>
        {indent}
        <span className="text-slate-accent font-medium">{key}</span>
        <span className="text-ink-muted">:</span>
        {val ? (
          <span className={isNumOrBool ? 'text-moss' : 'text-ink'}>{' ' + val}</span>
        ) : null}
      </span>
    );
  }
  if (trimmed.startsWith('- ')) {
    return (
      <span>
        {indent}
        <span className="text-clay">- </span>
        <span className="text-ink">{trimmed.slice(2)}</span>
      </span>
    );
  }
  return <span className="text-ink">{line}</span>;
};

export const ConfigTab: React.FC<ConfigTabProps> = ({
  config,
  online,
  apiBase,
  onSaveConfig,
  onApplyToForms,
}) => {
  const [editing, setEditing] = useState(false);
  const [draftYaml, setDraftYaml] = useState(() => configToYaml(config));
  const [copied, setCopied] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const canonicalHash = useMemo(() => computeConfigHash(CANONICAL_CONFIG), []);
  const currentYaml = useMemo(() => configToYaml(config), [config]);
  const liveYaml = editing ? draftYaml : currentYaml;

  const validation = useMemo(() => parseAndValidateConfig(liveYaml), [liveYaml]);
  const coeffCheck = useMemo(
    () => validateCoefficients(config.coefficients, config.mvp.u_inf, config.toy_log_law),
    [config]
  );
  const configHash = useMemo(() => computeConfigHash(config), [config]);
  const matchesCanonical = configHash === canonicalHash;

  const handleEnterEdit = () => {
    setDraftYaml(configToYaml(config));
    setEditing(true);
    setStatusMsg(null);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(liveYaml);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setStatusMsg('Clipboard unavailable — use Download default.yaml instead.');
    }
  };

  const handleSave = async () => {
    const check = parseAndValidateConfig(draftYaml);
    if (!check.config) {
      setStatusMsg(`Cannot save: ${check.errors[0] ?? 'validation failed.'}`);
      return;
    }
    setSaving(true);
    onSaveConfig(check.config);
    if (online) {
      const res = await putServerConfig(apiBase, configToYaml(check.config));
      if (res.ok) {
        setStatusMsg('Saved locally (wakesar.cfg.v1) and synced to Node server.');
      } else {
        setStatusMsg(`Saved locally (wakesar.cfg.v1). Server note: ${res.error}`);
      }
    } else {
      setStatusMsg('Saved locally (wakesar.cfg.v1). Offline mode — Node config untouched.');
    }
    setSaving(false);
    setEditing(false);
  };

  const handleCoeffChange = (
    cls: StabilityClass,
    field: 'coupling' | 'c_tke',
    raw: string
  ) => {
    const val = Number(raw);
    if (!Number.isFinite(val)) return;
    const clamped = Math.max(0, Math.min(1, val));
    const next = cloneConfig(config);
    next.coefficients[cls][field] = clamped;
    onSaveConfig(next);
    setDraftYaml(configToYaml(next));
    setStatusMsg(`Updated ${cls}.${field} = ${clamped.toFixed(2)} (saved locally).`);
  };

  const handleRestoreDefaults = async () => {
    const fresh = cloneConfig(CANONICAL_CONFIG);
    onSaveConfig(fresh);
    onApplyToForms(fresh);
    const yaml = configToYaml(fresh);
    setDraftYaml(yaml);
    setEditing(false);
    if (online) {
      await putServerConfig(apiBase, yaml);
    }
    setStatusMsg('Restored canonical illustrative defaults (matches T14b parity fixture).');
  };

  return (
    <div className="space-y-4">
      {/* Header & Hash Bar */}
      <div className="border border-line rounded-[6px] bg-surface p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-medium text-ink">Configuration &amp; Placeholder Coefficients</h2>
          <p className="text-[11px] text-ink-muted mt-0.5">
            Config hash:{' '}
            <span className="font-mono text-ink">{configHash}</span>{' '}
            {matchesCanonical ? (
              <span className="text-moss font-mono">· matches T14b fixture</span>
            ) : (
              <span className="text-clay font-mono">· differs from canonical defaults</span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onApplyToForms(config)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] border border-line rounded-[4px] bg-paper hover:bg-surface-2 text-ink whitespace-nowrap"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            Apply to run forms
          </button>
          <button
            type="button"
            onClick={handleRestoreDefaults}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] border border-line rounded-[4px] bg-paper hover:bg-surface-2 text-ink whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restore illustrative defaults
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] border border-line rounded-[4px] bg-paper hover:bg-surface-2 text-ink whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-moss" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy YAML'}
          </button>
          <button
            type="button"
            onClick={() => downloadTextFile('default.yaml', liveYaml, 'text/yaml;charset=utf-8')}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] border border-line rounded-[4px] bg-paper hover:bg-surface-2 text-ink whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            default.yaml
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="px-3 py-2 text-[11px] border border-line rounded-[4px] bg-surface-2 text-ink">
          {statusMsg}
        </div>
      )}

      {/* Editable Bounded Placeholder Coefficients Table */}
      <section className="border border-line rounded-[6px] bg-surface overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-line flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
              Stability Class Coefficients (Bounded [0, 1])
            </h3>
            <p className="text-[11px] text-ink-muted mt-0.5">{PLACEHOLDER_COEFF_CAPTION}</p>
          </div>
          <span className="font-mono text-[10px] text-ink-muted">
            U∞ = {config.mvp.u_inf.toFixed(1)} m/s · d_hub = {config.toy_log_law.d_hub_ref}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead className="bg-surface-2 text-ink-muted text-[11px] border-b border-line">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Class</th>
                <th className="text-left px-3 py-2 font-medium">coupling ∈ [0, 1]</th>
                <th className="text-left px-3 py-2 font-medium">c_tke ∈ [0, 1]</th>
                <th className="text-right px-3 py-2 font-medium">d_surf = c_tke − coupling</th>
                <th className="text-right px-3 py-2 font-medium">U10 [m/s]</th>
                <th className="text-right px-3 py-2 font-medium">σ⁰ [dB]</th>
                <th className="text-right px-3 py-2 font-medium">Δσ⁰ [dB]</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {ALL_CLASSES.map((cls) => {
                const c = config.coefficients[cls];
                const dSurf = c.c_tke - c.coupling;
                const u10 = config.mvp.u_inf * (1 + config.toy_log_law.d_hub_ref * dSurf);
                const s0 = toyLogLawSigma0(u10, config.toy_log_law);
                const sRef = toyLogLawSigma0(config.mvp.u_inf, config.toy_log_law);
                const delta = s0 - sRef;
                const outOfBounds = s0 < config.toy_log_law.warn_min_db || s0 > config.toy_log_law.warn_max_db;
                return (
                  <tr key={cls} className="bg-paper">
                    <td className="px-3 py-2">
                      <span className="font-mono font-semibold text-ink">{cls}</span>
                      <span className="ml-2 text-[11px] text-ink-muted">{CLASS_META[cls].label}</span>
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min={0}
                        max={1}
                        step={0.01}
                        value={c.coupling}
                        onChange={(e) => handleCoeffChange(cls, 'coupling', e.target.value)}
                        aria-label={`${cls} coupling coefficient`}
                        className="w-24 px-2 py-1 text-xs font-mono border border-line rounded-[4px] bg-surface text-ink"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min={0}
                        max={1}
                        step={0.01}
                        value={c.c_tke}
                        onChange={(e) => handleCoeffChange(cls, 'c_tke', e.target.value)}
                        aria-label={`${cls} c_tke coefficient`}
                        className="w-24 px-2 py-1 text-xs font-mono border border-line rounded-[4px] bg-surface text-ink"
                      />
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {dSurf >= 0 ? '+' : ''}
                      {dSurf.toFixed(2)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">{u10.toFixed(4)}</td>
                    <td
                      className={`px-3 py-2 text-right font-mono ${
                        outOfBounds ? 'text-brick font-medium' : 'text-ink'
                      }`}
                    >
                      {s0.toFixed(3)}
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-mono ${
                        delta > 0 ? 'text-moss' : 'text-sea'
                      }`}
                    >
                      {delta >= 0 ? '+' : ''}
                      {delta.toFixed(4)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {(coeffCheck.errors.length > 0 || coeffCheck.warnings.length > 0) && (
          <div className="px-3.5 py-2.5 border-t border-line bg-clay/10 text-[11px] text-clay space-y-1">
            {[...coeffCheck.errors, ...coeffCheck.warnings].map((msg, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                {msg}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* YAML Viewer / Editor */}
      <section className="border border-line rounded-[6px] bg-surface overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-line flex items-center justify-between gap-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-ink">
            configs/default.yaml {editing ? '(editing)' : '(read-only)'}
          </div>
          <div className="flex items-center gap-2">
            {!editing ? (
              <button
                type="button"
                onClick={handleEnterEdit}
                className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] border border-line rounded-[4px] bg-paper hover:bg-surface-2 text-ink"
              >
                <Edit3 className="w-3 h-3" />
                Edit YAML
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setDraftYaml(currentYaml);
                  }}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] border border-line rounded-[4px] bg-paper hover:bg-surface-2 text-ink"
                >
                  <Eye className="w-3 h-3" />
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving || validation.errors.length > 0}
                  onClick={handleSave}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] rounded-[4px] bg-slate-accent text-paper font-medium hover:opacity-90 disabled:opacity-50"
                >
                  <Save className="w-3 h-3" />
                  Save YAML
                </button>
              </>
            )}
          </div>
        </div>

        {editing ? (
          <div className="p-3 bg-paper space-y-2">
            <textarea
              value={draftYaml}
              onChange={(e) => setDraftYaml(e.target.value)}
              spellCheck={false}
              rows={24}
              aria-label="YAML configuration editor"
              className="w-full p-3 font-mono text-xs leading-relaxed border border-line rounded-[4px] bg-surface text-ink focus:outline-none focus:ring-1 focus:ring-slate-accent"
            />
            {validation.errors.length > 0 && (
              <div className="text-[11px] text-brick space-y-0.5">
                {validation.errors.map((err, i) => (
                  <div key={i}>• {err}</div>
                ))}
              </div>
            )}
            {validation.warnings.length > 0 && (
              <div className="text-[11px] text-clay space-y-0.5">
                {validation.warnings.map((w, i) => (
                  <div key={i}>• {w}</div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <pre className="p-3.5 bg-paper font-mono text-xs leading-relaxed overflow-x-auto max-h-[520px]">
            {currentYaml.split('\n').map((line, i) => (
              <div key={i}>
                <YamlLine line={line} />
              </div>
            ))}
          </pre>
        )}
      </section>
    </div>
  );
};
