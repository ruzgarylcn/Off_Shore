import React, { useMemo, useState } from 'react';
import { Download, Play, CheckCircle2, XCircle, RefreshCw, FileCode2, FolderArchive } from 'lucide-react';
import { CANONICAL_CONFIG, computeConfigHash } from '../engine/constants.ts';
import { computeWorkedExample } from '../engine/operator.ts';
import { runWebScientificTests, type TestCaseResult } from '../engine/tests.ts';
import {
  ARM_DISCLAIMER,
  PLACEHOLDER_COEFF_CAPTION,
  TOY_LOG_LAW_LABEL,
} from '../engine/types.ts';
import {
  downloadPythonRepoZip,
  downloadTextFile,
  runParityCheckT14a,
  type ParityCheckSeedResult,
} from '../lib/api.ts';
import { buildPythonRepoFiles, type RepoTier } from '../repo/pythonRepo.ts';

interface ResearchPackTabProps {
  apiBase: string;
  online: boolean;
  onSaveApiBase: (next: string) => void;
  onReprobeHealth: (base: string) => void;
}

type SectionId = 'brief' | 'validation' | 'schedule' | 'parity' | 'qa' | 'code';

const SECTIONS: Array<{ id: SectionId; label: string }> = [
  { id: 'brief', label: 'Brief & Sign-Flip' },
  { id: 'validation', label: 'Validation & Refs' },
  { id: 'schedule', label: 'Schedule & Risks' },
  { id: 'parity', label: 'Parity & Tests' },
  { id: 'qa', label: 'Jury Q&A' },
  { id: 'code', label: 'Code & ZIP' },
];

const REFERENCES: Array<{ label: string; topic: string; status: 'VERIFIED' | '[VERIFY]'; note: string }> = [
  {
    label: 'CMOD5.N GMF (Hersbach et al., 2007)',
    topic: 'SAR C-band backscatter model',
    status: '[VERIFY]',
    note: 'Verify exact journal volume/pages/DOI via search: "Hersbach 2007 CMOD5.N ECMWF".',
  },
  {
    label: 'Princess Amalia SAR + SCADA (Arm A)',
    topic: 'Offshore deficit & recovery validation',
    status: '[VERIFY]',
    note: 'Verify open dataset portal & exact scene dates via search: "Princess Amalia wind farm Sentinel-1 SCADA wake".',
  },
  {
    label: 'SMARTEOLE / Hill of Towie (Arm B)',
    topic: 'Wake-steering yaw & load trials',
    status: '[VERIFY]',
    note: 'Verify public archive terms via search: "SMARTEOLE wake steering open dataset NREL".',
  },
  {
    label: 'IEA Wind 15 MW Reference Turbine',
    topic: 'OpenFAST / FAST.Farm structural reference',
    status: 'VERIFIED',
    note: 'NREL/IEA open reference model for single-turbine (OpenFAST) and farm (FAST.Farm) load studies.',
  },
  {
    label: 'FLORIS (NREL)',
    topic: 'Engineering farm wake model',
    status: 'VERIFIED',
    note: 'Not executed inside Tier 1 toy scripts; reserved for Tier 2 Python calibration.',
  },
  {
    label: 'Wake expansion k = 0.38 · I_inf + 0.004',
    topic: 'TI-coupled wake expansion formula',
    status: '[VERIFY]',
    note: 'Verify original calibration dataset via search: "Niayifar Porte-Agel 2016 0.38 I 0.004".',
  },
  {
    label: 'Near-wake onset x_nw ≈ 1.5–4 D',
    topic: 'Near-wake to far-wake transition',
    status: '[VERIFY]',
    note: 'Verify stability-dependent range via search: "Bastankhah Porte-Agel near wake onset stability".',
  },
];

const JURY_QA: Array<{ q: string; a: string }> = [
  {
    q: 'Are you claiming SAR directly observes turbine structural loads?',
    a: 'No. SAR observes sea-surface roughness (σ⁰), which is only an indirect proxy for 10 m wind speed. Structural DEL loads must be validated separately in Arm B (OpenFAST/FAST.Farm + IEA 15 MW + yaw trial data).',
  },
  {
    q: 'Why can c_tke and coupling never be individually identified from σ⁰ alone?',
    a: 'In the toy operator H(θ), both enter strictly through the difference d_surf = c_tke − coupling. Shifting both by the same constant δ leaves every pixel unchanged, yielding an exact structural null space (σ_min = 0, σ_min/σ_max = 0, κ = "inf").',
  },
  {
    q: 'How do you give d_surf a sound confidence interval when the Jacobian is singular?',
    a: 'We reparameterise (c_tke, coupling) onto the single free observable coordinate d_surf = c_tke − coupling before inverting the normal equations. Individual c_tke and coupling stay reported-only with flag non-identifiable and null CIs.',
  },
  {
    q: 'What prevents inflated confidence from counting correlated wake pixels as independent?',
    a: 'We normalize the stacked Jacobian by 1/√P and set n_obs = scenes_per_class (not pixel count). Refining the pixel grid (P → 2P) keeps CI widths invariant within tolerance (test T2d).',
  },
  {
    q: 'What happens if someone asks for CIs with only 6 or 12 scenes?',
    a: 'The DOF guard enforces n_obs ≥ r + min_dof (min_dof = 10). When violated, residualVariance and all CI bounds return null with ciUnavailableReason = "insufficient-dof".',
  },
  {
    q: 'Does the Tier 1 MVP runner call FLORIS, CMOD5.N, or OpenFAST?',
    a: 'No. Every execution mode in this container uses physics: toy with the toy log-law (CMOD5.N-inspired, NOT CMOD5.N). Real FLORIS, CMOD5.N, and OpenFAST adapters live in Tier 2 Python skeletons that explicitly raise NotImplementedError.',
  },
  {
    q: 'Why is the Node server not simply called "the backend"?',
    a: 'To prevent confusing a TypeScript HTTP wrapper with a Python physics stack. We track two independent axes: execution (browser | node | python) and physics (toy | calibrated). This server honestly reports python: null.',
  },
  {
    q: 'Why is Infinity never serialized in summary JSON?',
    a: 'JSON.stringify(Infinity) silently produces null. We persist finite sigmaRatio = σ_min / σ_max in [0, 1] (0 for exact degeneracy) and derive kappaDisplay = "inf" strictly as a string.',
  },
  {
    q: 'Why is TKE-off flagged as non-identifiable instead of not-represented for c_tke?',
    a: 'When TKE mixing is off, c_tke is still part of the operator schema (represented = true) with an identically zero sensitivity column. It cannot be estimated from data, so it is non-identifiable with structural degeneracy suppressed (T2b).',
  },
  {
    q: 'What guarantees the downloadable Python ZIP matches the code shown in the UI?',
    a: 'Both the Code Inspector and the ZIP exporter read from the single TypeScript generator module src/repo/pythonRepo.ts, including generated STATUS.md and tests/fixtures/canonical_node_parity.json.',
  },
  {
    q: 'What if someone edits Config defaults and runs Python test T14b?',
    a: 'The committed parity fixture embeds config_hash. test_T14b_fixture_and_prng_only checks config_hash, tolerance metadata, and 32-bit mulberry32 integer-stream parity; Python-vs-Node payload comparison is performed only by the TypeScript engine (T14a) and is documented here, not executed in Tier 1.',
  },
  {
    q: 'Can this tool control real wind turbines?',
    a: 'Never. It is a CPU-only, offline scientific research workbench for synthetic self-consistency checks and experimental planning.',
  },
];

function tierBadgeClass(tier: RepoTier): string {
  if (tier === 'Tier 1') return 'border-moss/40 bg-moss/10 text-moss';
  if (tier === 'Tier 2') return 'border-clay/40 bg-clay/10 text-clay';
  return 'border-line bg-surface-2 text-ink-muted';
}

export const ResearchPackTab: React.FC<ResearchPackTabProps> = ({
  apiBase,
  online,
  onSaveApiBase,
  onReprobeHealth,
}) => {
  const [section, setSection] = useState<SectionId>('brief');
  const [apiInput, setApiInput] = useState(apiBase);
  const [parityResults, setParityResults] = useState<ParityCheckSeedResult[] | null>(null);
  const [parityRunning, setParityRunning] = useState(false);
  const [testResults, setTestResults] = useState<TestCaseResult[] | null>(null);
  const [selectedRepoPath, setSelectedRepoPath] = useState('STATUS.md');

  // Pinned canonical worked example — deliberately independent of live Config edits
  const worked = useMemo(() => computeWorkedExample(), []);
  const canonicalHash = useMemo(() => computeConfigHash(CANONICAL_CONFIG), []);

  // Lazy-memoized single source of truth for Python repo inspector & ZIP
  const repoFiles = useMemo(() => {
    if (section !== 'code') return [];
    return buildPythonRepoFiles();
  }, [section]);

  const activeFile = repoFiles.find((f) => f.path === selectedRepoPath) ?? repoFiles[0] ?? null;

  const handleRunParity = async () => {
    setParityRunning(true);
    const out = await runParityCheckT14a(apiBase);
    setParityResults(out);
    setParityRunning(false);
  };

  const handleRunTests = () => {
    setTestResults(runWebScientificTests());
  };

  const handleApplyApiBase = () => {
    const cleaned = apiInput.trim().replace(/\/+$/, '');
    onSaveApiBase(cleaned);
    onReprobeHealth(cleaned);
  };

  return (
    <div className="space-y-4">
      {/* Sub-navigation */}
      <nav
        aria-label="Research pack sections"
        className="flex flex-wrap gap-1 border-b border-line pb-2"
      >
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSection(s.id)}
            className={`px-3 py-1.5 text-xs rounded-[4px] border whitespace-nowrap transition-colors ${
              section === s.id
                ? 'bg-slate-accent text-paper border-slate-accent font-medium'
                : 'bg-surface text-ink-muted border-line hover:text-ink hover:bg-surface-2'
            }`}
          >
            {s.label}
          </button>
        ))}
      </nav>

      {/* (a) Brief & Pinned Worked Example */}
      {section === 'brief' && (
        <div className="space-y-4">
          <div className="border border-line rounded-[6px] bg-surface p-4 space-y-2.5">
            <h2 className="text-sm font-medium text-ink">Executive Brief (Plain English)</h2>
            <p className="text-xs text-ink leading-relaxed max-w-[78ch]">
              Off Shore tests whether atmospheric stability can invert a wind turbine wake&apos;s satellite radar signature — from a dark deficit under neutral/unstable mixing to a bright speed-up stripe under stable stratification — and quantifies which physical model parameters can actually be recovered from backscatter alone.
            </p>
            <p className="text-[11px] text-ink-muted bg-surface-2 px-3 py-2 rounded-[4px] border border-line">
              {ARM_DISCLAIMER}
            </p>
          </div>

          <div className="border border-line rounded-[6px] bg-surface overflow-hidden">
            <div className="px-4 py-3 border-b border-line flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                  Pinned Canonical Worked Example (Sign Flip)
                </h3>
                <p className="text-[11px] text-ink-muted mt-0.5">
                  Always computed from canonical defaults (hash <span className="font-mono">{canonicalHash}</span>), independent of live Config edits.
                </p>
              </div>
              <span className="font-mono text-[10px] px-2 py-0.5 rounded-[4px] border border-line bg-surface-2 text-ink-muted">
                {TOY_LOG_LAW_LABEL}
              </span>
            </div>

            <div className="p-4 space-y-3">
              <div className="font-mono text-xs bg-paper border border-line rounded-[4px] px-3 py-2 text-ink">
                {worked.formula}
                {' · '}
                U10 = {worked.uInf.toFixed(1)} · (1 + {worked.dHub} · (c_tke − coupling))
              </div>

              <div className="overflow-x-auto border border-line rounded-[4px]">
                <table className="w-full text-xs font-mono tabular-nums">
                  <thead className="bg-surface-2 text-ink-muted text-[11px] border-b border-line">
                    <tr>
                      <th className="text-left px-3 py-1.5 font-medium">Class</th>
                      <th className="text-right px-3 py-1.5 font-medium">coupling / c_tke</th>
                      <th className="text-right px-3 py-1.5 font-medium">d_surf</th>
                      <th className="text-right px-3 py-1.5 font-medium">Exact U10 [m/s]</th>
                      <th className="text-right px-3 py-1.5 font-medium">Exact Δσ⁰ [dB]</th>
                      <th className="text-right px-3 py-1.5 font-medium">Rendered</th>
                      <th className="text-left px-3 py-1.5 font-medium">Sign</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {worked.rows.map((r) => (
                      <tr key={r.stabilityClass} className="bg-paper">
                        <td className="px-3 py-2 font-semibold text-ink">{r.stabilityClass}</td>
                        <td className="px-3 py-2 text-right">
                          {r.coupling.toFixed(2)} / {r.c_tke.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {r.dSurf >= 0 ? '+' : ''}
                          {r.dSurf.toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right text-ink">{r.u10.toFixed(4)}</td>
                        <td className="px-3 py-2 text-right text-ink">
                          {r.deltaSigma0 >= 0 ? '+' : ''}
                          {r.deltaSigma0.toFixed(4)}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-medium ${
                            r.deltaSigma0 > 0 ? 'text-moss' : 'text-sea'
                          }`}
                        >
                          {r.deltaSigma0 >= 0 ? '+' : ''}
                          {r.deltaSigma0.toFixed(3)} dB
                        </td>
                        <td className="px-3 py-2">{r.deltaSigma0 > 0 ? 'speed-up' : 'deficit'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="text-[11px] text-ink-muted">{PLACEHOLDER_COEFF_CAPTION}</p>
            </div>
          </div>

          <div className="border border-line rounded-[6px] bg-surface p-4 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
              Identifiability Explainer (Implementation Order)
            </h3>
            <p className="text-[11px] text-ink-muted leading-relaxed">
              <strong className="text-ink">ClassDiagnostics provenance split:</strong>{' '}
              <span className="font-mono">sigmaRatio</span>, <span className="font-mono">sigmaRatioSnapped</span>,{' '}
              <span className="font-mono">sigmaRatioSource</span>, and <span className="font-mono">kappaDisplay</span>{' '}
              describe the <strong>unreparameterised</strong> operator (hence <span className="font-mono">kappaDisplay = &quot;inf&quot;</span> under exact degeneracy), while{' '}
              <span className="font-mono">retainedRank</span>, <span className="font-mono">nullSpaceBasis</span>,{' '}
              <span className="font-mono">residualVariance</span>, and <span className="font-mono">ciScope</span>{' '}
              describe the <strong>reparameterised fitted</strong> system.
            </p>
            <p className="text-[11px] text-ink-muted leading-relaxed">
              <strong className="text-ink">Correlation-source rule:</strong>{' '}
              <span className="font-mono">corrPair</span>/<span className="font-mono">corrMax</span>/<span className="font-mono">corrMaxPartner</span>{' '}
              for <strong>fitted</strong> rows come from the fitted (reparameterised) column-scaled Jacobian; for{' '}
              <strong>reported-only</strong> rows they come from the unreparameterised Jacobian; for the exact structural pair{' '}
              <span className="font-mono">corrPair</span> remains the analytic <span className="font-mono">-1</span>.
            </p>
            <ol className="list-decimal list-inside space-y-1.5 text-xs text-ink-muted leading-relaxed">
              <li>
                <strong className="text-ink">Structural degeneracy detection:</strong> identify exact rank-deficiency from the unreparameterised operator (anti-parallel <span className="font-mono">(c_tke, coupling)</span> columns or zero <span className="font-mono">c_tke</span> column when TKE is off) and record finite <span className="font-mono">sigmaRatio</span> with string <span className="font-mono">kappaDisplay = &quot;inf&quot;</span>.
              </li>
              <li>
                <strong className="text-ink">Recursive reparameterisation onto observable combinations:</strong> map the surface block onto the single free coordinate <span className="font-mono">d_surf = c_tke − coupling</span>; if any residual direction remains below <span className="font-mono">conditionThreshold</span>, reparameterise again or mark participants <span className="font-mono">jointlyIdentifiableOnly</span> with no extra combination reported.
              </li>
              <li>
                <strong className="text-ink"><span className="font-mono">n_obs &gt;= r + minDof</span> guard:</strong> treat <span className="font-mono">n_obs = scenes_per_class</span> as independent scenes (pixel-normalized Jacobian); when degrees of freedom fall short, return <span className="font-mono">null</span> variance and intervals with <span className="font-mono">insufficient-dof</span>.
              </li>
              <li>
                <strong className="text-ink">Physical-unit conversion <span className="font-mono">C_theta = D · C_norm · D</span>:</strong> scale normalized covariance back to physical parameter units before computing Student-<span className="font-mono">t</span> confidence intervals.
              </li>
              <li>
                <strong className="text-ink"><span className="font-mono">relWidth</span> floor rule:</strong> evaluate relative CI width using per-parameter <span className="font-mono">nominalFloor</span>; mark <span className="font-mono">relWidthApplicable = false</span> when <span className="font-mono">|nominal| &lt; floor</span>.
              </li>
              <li>
                <strong className="text-ink">Table rendering, filtering and export:</strong> keep target-parameter rows separate from Derived Identifiable Combinations, enforce the count invariant <span className="font-mono">nRepresented = nFitted − nDerived + nReportedOnly</span>, note that <span className="font-mono">not-represented</span> has expected count <span className="font-mono">0</span> in the fully-wired 7-parameter configuration, and export CSV/JSON/SVG artifacts without <span className="font-mono">Infinity</span> or <span className="font-mono">NaN</span>.
              </li>
            </ol>
          </div>
        </div>
      )}

      {/* (b) Validation Matrix & References */}
      {section === 'validation' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="border border-line rounded-[6px] bg-surface p-3.5 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">Two-Arm Validation Matrix</h3>
              <ul className="text-xs text-ink-muted space-y-1.5 leading-relaxed">
                <li>
                  <strong className="text-ink">Arm A (Deficit / Recovery):</strong> Princess Amalia SAR + SCADA co-location for stability-binned backscatter verification.
                </li>
                <li>
                  <strong className="text-ink">Arm B (Yaw / Loads):</strong> SMARTEOLE / Hill of Towie / tunnel measurements + IEA 15 MW OpenFAST / FAST.Farm.
                </li>
                <li>
                  <strong className="text-ink">Current Workbench:</strong> Arm: none — synthetic toy operator only.
                </li>
              </ul>
            </div>
            <div className="border border-line rounded-[6px] bg-surface p-3.5 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">Wording Discipline</h3>
              <p className="text-[11px] text-moss">
                Approved: &ldquo;synthetic self-consistency test&rdquo;, &ldquo;toy log-law (CMOD5.N-inspired, NOT CMOD5.N)&rdquo;, &ldquo;jointly identifiable only via d_surf&rdquo;.
              </p>
              <p className="text-[11px] text-brick">
                Forbidden: &ldquo;validated against Sentinel-1&rdquo;, &ldquo;runs FLORIS/OpenFAST&rdquo;, &ldquo;CMOD5.N inversion&rdquo;, &ldquo;calibrated physics&rdquo;, unqualified &ldquo;backend&rdquo;.
              </p>
            </div>
          </div>

          <div className="border border-line rounded-[6px] bg-surface overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-surface-2 text-ink-muted text-[11px] border-b border-line">
                <tr>
                  <th className="text-left px-3 py-2 font-medium">Reference / Constant</th>
                  <th className="text-left px-3 py-2 font-medium">Role</th>
                  <th className="text-left px-3 py-2 font-medium">Status</th>
                  <th className="text-left px-3 py-2 font-medium">Verification note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {REFERENCES.map((ref) => (
                  <tr key={ref.label} className="bg-paper">
                    <td className="px-3 py-2 font-medium text-ink">{ref.label}</td>
                    <td className="px-3 py-2 text-ink-muted">{ref.topic}</td>
                    <td className="px-3 py-2 font-mono text-[10px]">
                      <span
                        className={`px-1.5 py-0.5 rounded-[4px] border ${
                          ref.status === 'VERIFIED'
                            ? 'border-moss/40 bg-moss/10 text-moss'
                            : 'border-clay/40 bg-clay/10 text-clay'
                        }`}
                      >
                        {ref.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-[11px] text-ink-muted">{ref.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* (c) Schedule, Gates & Risks */}
      {section === 'schedule' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="border border-line rounded-[6px] bg-surface p-3.5 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">20-Week Primary Schedule</h3>
              <ul className="text-xs text-ink-muted space-y-1 font-mono">
                <li>W01–W03: Tier 1 synthetic MVP &amp; binding gates G1–G5</li>
                <li>W04–W07: Arm A SAR + ERA5 ingestion &amp; preprocessing</li>
                <li>W08–W12: Real CMOD5.N + FLORIS Tier 2 coupling</li>
                <li>W13–W17: Arm B yaw / IEA 15 MW OpenFAST / FAST.Farm</li>
                <li>W18–W20: Uncertainty audit, manuscript &amp; replication ZIP</li>
              </ul>
            </div>
            <div className="border border-line rounded-[6px] bg-surface p-3.5 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">12-Week Compressed Track</h3>
              <ul className="text-xs text-ink-muted space-y-1 font-mono">
                <li>W01–W02: Tier 1 MVP, reparameterised SVD &amp; G1–G5</li>
                <li>W03–W06: Arm A subset (20–40 clean SAR tiles)</li>
                <li>W07–W09: Arm B benchmark comparison (no farm-wide FAST.Farm)</li>
                <li>W10–W12: Identifiability paper &amp; open artifact release</li>
              </ul>
            </div>
          </div>

          <div className="border border-line rounded-[6px] bg-surface p-3.5 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">Binding Week-3 Gates (G1–G5)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 text-[11px]">
              {[
                ['G1', 'Worked arithmetic passes T1a within 5e-4 dB.'],
                ['G2', 'd_surf reparameterised CI sound; T2c & T2e green.'],
                ['G3', 'Grid invariance passes T2d (no 1/√P collapse).'],
                ['G4', 'Node/browser parity T14a byte-identical on 3 seeds.'],
                ['G5', 'External Python env passes test_T14b_fixture_and_prng_only.'],
              ].map(([id, desc]) => (
                <div key={id} className="p-2.5 border border-line rounded-[4px] bg-paper">
                  <div className="font-mono font-semibold text-ink">{id}</div>
                  <div className="text-ink-muted mt-1 leading-snug">{desc}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="border border-line rounded-[6px] bg-surface overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-surface-2 text-ink-muted text-[11px] border-b border-line">
                <tr>
                  <th className="text-left px-3 py-2 font-medium">Risk</th>
                  <th className="text-left px-3 py-2 font-medium">Symptom</th>
                  <th className="text-left px-3 py-2 font-medium">Mitigation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                <tr className="bg-paper">
                  <td className="px-3 py-2 font-medium text-ink">Correlated-pixel optimism</td>
                  <td className="px-3 py-2 text-ink-muted">CIs shrink as 1/√P on finer grids</td>
                  <td className="px-3 py-2 text-ink-muted">Normalize J by 1/√P, set n_obs = scenes_per_class (T2d)</td>
                </tr>
                <tr className="bg-paper">
                  <td className="px-3 py-2 font-medium text-ink">Collinear (k_mult, I_inf)</td>
                  <td className="px-3 py-2 text-ink-muted">|r| &gt; 0.9 in correlation matrix</td>
                  <td className="px-3 py-2 text-ink-muted">Explicit pair-level near-degeneracy flag with waterbedPartner</td>
                </tr>
                <tr className="bg-paper">
                  <td className="px-3 py-2 font-medium text-ink">Small-sample overfitting</td>
                  <td className="px-3 py-2 text-ink-muted">n_obs &lt; r + 10</td>
                  <td className="px-3 py-2 text-ink-muted">Refuse intervals, return null + insufficient-dof warning (T2f)</td>
                </tr>
                <tr className="bg-paper">
                  <td className="px-3 py-2 font-medium text-ink">JSON Infinity loss</td>
                  <td className="px-3 py-2 text-ink-muted">κ silently serializes as null</td>
                  <td className="px-3 py-2 text-ink-muted">Store finite sigmaRatio ∈ [0,1]; render kappaDisplay as &quot;inf&quot; (T6c)</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* (d) Parity, Tests & API Base URL */}
      {section === 'parity' && (
        <div className="space-y-4">
          <div className="border border-line rounded-[6px] bg-surface p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                  API Server Connection (wakesar.api)
                </h3>
                <p className="text-[11px] text-ink-muted mt-0.5">
                  Leave blank to probe same-origin <span className="font-mono">/api/health</span> (1.6 s timeout, auto-fallback to browser execution).
                </p>
              </div>
              <span
                className={`font-mono text-[10px] px-2 py-0.5 rounded-[4px] border ${
                  online ? 'border-moss/40 bg-moss/10 text-moss' : 'border-clay/40 bg-clay/10 text-clay'
                }`}
              >
                {online ? 'server reachable' : 'offline fallback'}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={apiInput}
                onChange={(e) => setApiInput(e.target.value)}
                placeholder="Same origin (empty) or http://127.0.0.1:8000"
                className="flex-1 min-w-[240px] px-2.5 py-1.5 text-xs font-mono border border-line rounded-[4px] bg-paper text-ink"
              />
              <button
                type="button"
                onClick={handleApplyApiBase}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-line rounded-[4px] bg-paper hover:bg-surface-2 text-ink"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Save &amp; re-probe
              </button>
            </div>
          </div>

          <div className="border border-line rounded-[6px] bg-surface p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={parityRunning}
                onClick={handleRunParity}
                className="flex items-center gap-1.5 px-3 py-2 text-xs rounded-[4px] bg-slate-accent text-paper font-medium hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                Verify parity (T14a)
              </button>
              <span className="text-[11px] text-ink-muted">
                T14b requires local Python; documented here, not runnable in this container.
              </span>
            </div>

            <div className="text-[11px] text-ink-muted bg-surface-2 border border-line rounded-[4px] p-3 space-y-1">
              <div>
                <strong className="text-ink">Determinism scope:</strong> Node ↔ Browser parity (<span className="font-mono">T14a</span>) checks byte-identical canonical JSON across seeds <span className="font-mono">{'{1729, 42, 99999}'}</span> (ECMA-262 IEEE-754 double, sorted keys, 6 sig figs, excludes <span className="font-mono">runtime_s/execution/physics/ts/host</span>).
              </div>
              <div>
                <strong className="text-ink">Python <span className="font-mono">T14b</span> scope:</strong> Fixture <span className="font-mono">tests/fixtures/canonical_node_parity.json</span> embeds <span className="font-mono">config_hash = {canonicalHash}</span>. <span className="font-mono">test_T14b_fixture_and_prng_only</span> checks <span className="font-mono">config_hash</span>, <span className="font-mono">tolerance_rel = 1e-9</span> metadata, and exact 32-bit <span className="font-mono">mulberry32</span> integer-stream parity; Python-vs-Node payload comparison is performed only by the TypeScript engine (<span className="font-mono">T14a</span>) and is documented here, not executed in Tier 1.
              </div>
            </div>

            {parityResults && (
              <div className="divide-y divide-line border border-line rounded-[4px] overflow-hidden">
                {parityResults.map((r) => (
                  <div
                    key={r.seed}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-paper text-xs"
                  >
                    <span className="font-mono text-ink">seed = {r.seed}</span>
                    <span className="font-mono text-[11px] text-ink-muted">{r.detail}</span>
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-[11px] ${
                        r.match ? 'text-moss' : 'text-brick'
                      }`}
                    >
                      {r.match ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                      {r.match ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border border-line rounded-[6px] bg-surface p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                  Executable Web (TS) Scientific Self-Tests
                </h3>
                <p className="text-[11px] text-ink-muted mt-0.5">
                  Runs T1a, T2b–T2f, T6b–T6d, and T13-JS live against the shared deterministic engine.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRunTests}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-line rounded-[4px] bg-paper hover:bg-surface-2 text-ink"
              >
                <Play className="w-3.5 h-3.5" />
                Run scientific tests
              </button>
            </div>

            {testResults && (
              <div className="divide-y divide-line border border-line rounded-[4px] overflow-hidden">
                {testResults.map((t) => (
                  <div
                    key={t.id}
                    className="grid grid-cols-1 md:grid-cols-[72px_1fr_auto] gap-2 px-3 py-2 bg-paper text-xs items-center"
                  >
                    <span className="font-mono font-semibold text-ink">{t.id}</span>
                    <div className="min-w-0">
                      <div className="text-ink">{t.title}</div>
                      <div className="font-mono text-[10px] text-ink-muted truncate">{t.detail}</div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-[11px] ${
                        t.pass ? 'text-moss' : 'text-brick'
                      }`}
                    >
                      {t.pass ? <CheckCircle2 className="w-3.5 h-3.5" /> : <XCircle className="w-3.5 h-3.5" />}
                      {t.pass ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* (e) Jury Q&A */}
      {section === 'qa' && (
        <div className="space-y-2">
          {JURY_QA.map((item, idx) => (
            <details
              key={idx}
              className="border border-line rounded-[6px] bg-surface overflow-hidden group"
            >
              <summary className="px-4 py-3 text-xs font-medium text-ink cursor-pointer list-none flex items-center justify-between gap-2 hover:bg-surface-2/60">
                <span>
                  <span className="font-mono text-ink-muted mr-2">Q{String(idx + 1).padStart(2, '0')}</span>
                  {item.q}
                </span>
                <span className="text-ink-muted text-[11px] group-open:hidden">+</span>
                <span className="text-ink-muted text-[11px] hidden group-open:inline">−</span>
              </summary>
              <div className="px-4 py-3 border-t border-line bg-paper text-xs text-ink-muted leading-relaxed">
                {item.a}
              </div>
            </details>
          ))}
        </div>
      )}

      {/* (f) Single-Source Code Inspector & ZIP Export */}
      {section === 'code' && (
        <div className="space-y-3">
          <div className="border border-line rounded-[6px] bg-surface p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink">
                Two-Tier Python Research Repository
              </h3>
              <p className="text-[11px] text-ink-muted mt-0.5">
                Single source of truth: inspector and ZIP archive are generated from the exact same file array (includes generated STATUS.md and parity fixture).
              </p>
            </div>
            <button
              type="button"
              onClick={downloadPythonRepoZip}
              className="flex items-center gap-1.5 px-3 py-2 text-xs rounded-[4px] bg-slate-accent text-paper font-medium hover:opacity-90 whitespace-nowrap"
            >
              <FolderArchive className="w-3.5 h-3.5" />
              Download Python Repository (.zip)
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[290px_1fr] gap-3 items-start">
            <aside className="border border-line rounded-[6px] bg-surface divide-y divide-line max-h-[540px] overflow-y-auto">
              {repoFiles.map((f) => {
                const active = activeFile?.path === f.path;
                return (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => setSelectedRepoPath(f.path)}
                    className={`w-full text-left px-3 py-2 transition-colors ${
                      active ? 'bg-surface-2' : 'bg-paper hover:bg-surface-2/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] text-ink truncate">{f.path}</span>
                      <span
                        className={`font-mono text-[9px] px-1.5 py-0.5 rounded-[3px] border shrink-0 ${tierBadgeClass(
                          f.tier
                        )}`}
                      >
                        {f.tier}
                      </span>
                    </div>
                    <p className="text-[10px] text-ink-muted mt-0.5 line-clamp-2">{f.summary}</p>
                  </button>
                );
              })}
            </aside>

            {activeFile && (
              <div className="border border-line rounded-[6px] bg-surface overflow-hidden min-w-0">
                <div className="px-3.5 py-2.5 border-b border-line flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileCode2 className="w-3.5 h-3.5 text-ink-muted shrink-0" />
                    <span className="font-mono text-xs text-ink truncate">{activeFile.path}</span>
                    <span
                      className={`font-mono text-[10px] px-1.5 py-0.5 rounded-[3px] border ${tierBadgeClass(
                        activeFile.tier
                      )}`}
                    >
                      {activeFile.tier}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        activeFile.path.split('/').pop() ?? 'file.txt',
                        activeFile.content,
                        'text/plain;charset=utf-8'
                      )
                    }
                    className="flex items-center gap-1 px-2 py-1 text-[11px] border border-line rounded-[4px] bg-paper hover:bg-surface-2 text-ink"
                  >
                    <Download className="w-3 h-3" /> File
                  </button>
                </div>
                <pre className="p-3.5 bg-paper font-mono text-[11px] leading-relaxed text-ink overflow-x-auto max-h-[500px]">
                  {activeFile.content}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
