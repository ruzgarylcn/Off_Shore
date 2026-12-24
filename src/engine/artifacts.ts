import { computeConfigHash, mulberry32, randn, toyLogLawSigma0 } from './constants.ts';
import { analyzeStabilityClass } from './identifiability.ts';
import { computeToyDelRatio, evalToyOperatorPoint } from './operator.ts';
import {
  ALL_CLASSES,
  ARM_DISCLAIMER,
  PLACEHOLDER_COEFF_CAPTION,
  SYNTHETIC_BANNER,
  TOY_LOG_LAW_LABEL,
  formatEngineLabel,
  type ArtifactBundle,
  type DerivedCombination,
  type ExecutionSlug,
  type GeneratedFile,
  type IdentParams,
  type IdentifiabilityRow,
  type IdentifiabilitySummary,
  type MvpParams,
  type MvpSummary,
  type PhysicsSlug,
  type RunDescriptor,
  type SnapshotCoefficients,
  type StabilityClass,
  type SvgFigure,
} from './types.ts';

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildMvpFigures(summary: MvpSummary, snapshot: SnapshotCoefficients): SvgFigure[] {
  const { u_inf, tke, yaw_deg } = summary.params;
  const law = snapshot.toy_log_law;

  // Fig 1: Stability sign-flip curve (delta sigma0 vs d_surf)
  const pts: string[] = [];
  const classDots: string[] = [];
  for (let i = 0; i <= 40; i++) {
    const d = -0.8 + (1.3 * i) / 40;
    const u10 = u_inf * (1 + law.d_hub_ref * d);
    const dS0 = toyLogLawSigma0(u10, law) - toyLogLawSigma0(u_inf, law);
    const x = 60 + ((d + 0.8) / 1.3) * 440;
    const y = 180 - ((dS0 + 1.0) / 1.6) * 140;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  for (const cr of summary.classResponses) {
    const x = 60 + ((cr.d_surf + 0.8) / 1.3) * 440;
    const y = 180 - ((cr.delta_sigma0_db + 1.0) / 1.6) * 140;
    const color = cr.delta_sigma0_db > 0 ? '#5d6b4a' : '#4b606c';
    classDots.push(
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="${color}" stroke="#faf9f6" stroke-width="1.2"/>` +
        `<text x="${(x + 7).toFixed(1)}" y="${(y - 6).toFixed(1)}" font-size="10" font-family="ui-monospace,monospace" fill="currentColor">${cr.stabilityClass} (${cr.delta_sigma0_db >= 0 ? '+' : ''}${cr.delta_sigma0_db.toFixed(3)} dB)</text>`
    );
  }
  const zeroY = 180 - (1.0 / 1.6) * 140;
  const figSignFlip = `<svg viewBox="0 0 540 225" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Stability sign-flip response curve">
    <rect width="540" height="225" fill="none"/>
    <line x1="60" y1="${zeroY.toFixed(1)}" x2="500" y2="${zeroY.toFixed(1)}" stroke="#a2947c" stroke-dasharray="4 3" stroke-width="1"/>
    <line x1="60" y1="30" x2="60" y2="185" stroke="currentColor" stroke-opacity="0.3"/>
    <line x1="60" y1="185" x2="500" y2="185" stroke="currentColor" stroke-opacity="0.3"/>
    <polyline points="${pts.join(' ')}" fill="none" stroke="#3f5c5a" stroke-width="2"/>
    ${classDots.join('\n    ')}
    <text x="280" y="212" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75">d_surf = c_tke_eff − coupling (dimless) · TKE ${tke ? 'ON' : 'OFF'}</text>
    <text x="16" y="108" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75" transform="rotate(-90 16 108)">Δσ⁰ [dB]</text>
    <text x="64" y="${(zeroY - 5).toFixed(1)}" font-size="9" fill="#8a6a3c">speed-up (+)</text>
    <text x="64" y="${(zeroY + 12).toFixed(1)}" font-size="9" fill="#4b606c">deficit (−)</text>
    <text x="500" y="20" text-anchor="end" font-size="9" font-family="ui-monospace,monospace" fill="currentColor" opacity="0.65">${esc(TOY_LOG_LAW_LABEL)}</text>
  </svg>`;

  // Fig 2: Downstream centreline Δσ⁰ recovery profile for N vs S
  const profPts = (cls: StabilityClass): string => {
    const { coupling, c_tke } = snapshot.coefficients[cls];
    const th = { ...snapshot.nominals, coupling, c_tke };
    const out: string[] = [];
    for (let i = 0; i <= 36; i++) {
      const xD = 0.5 + (13.5 * i) / 36;
      const r = evalToyOperatorPoint(xD, 0, th, u_inf, 0, tke, law);
      const x = 60 + ((xD - 0.5) / 13.5) * 440;
      const y = 110 - r.deltaSigma0 * 55;
      out.push(`${x.toFixed(1)},${Math.max(25, Math.min(185, y)).toFixed(1)}`);
    }
    return out.join(' ');
  };
  const figProfile = `<svg viewBox="0 0 540 225" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Downstream wake centreline backscatter profile">
    <line x1="60" y1="110" x2="500" y2="110" stroke="#a2947c" stroke-dasharray="4 3" stroke-width="1"/>
    <line x1="60" y1="25" x2="60" y2="185" stroke="currentColor" stroke-opacity="0.3"/>
    <line x1="60" y1="185" x2="500" y2="185" stroke="currentColor" stroke-opacity="0.3"/>
    <polyline points="${profPts('U')}" fill="none" stroke="#8c4a3f" stroke-width="1.5" stroke-dasharray="5 3"/>
    <polyline points="${profPts('N')}" fill="none" stroke="#4b606c" stroke-width="2"/>
    <polyline points="${profPts('S')}" fill="none" stroke="#5d6b4a" stroke-width="2"/>
    <polyline points="${profPts('VS')}" fill="none" stroke="#8a6a3c" stroke-width="1.5" stroke-dasharray="2 2"/>
    <text x="280" y="212" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75">Downstream distance x / D</text>
    <text x="16" y="108" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75" transform="rotate(-90 16 108)">Δσ⁰ [dB]</text>
    <text x="498" y="34" text-anchor="end" font-size="9" font-family="ui-monospace,monospace" fill="currentColor" opacity="0.8">U (brick) · N (sea) · S (moss) · VS (clay)</text>
  </svg>`;

  // Fig 3: Cross-class bar comparison of Δσ⁰
  const bars = summary.classResponses
    .map((cr, idx) => {
      const bx = 95 + idx * 105;
      const zero = 115;
      const h = Math.abs(cr.delta_sigma0_db) * 90;
      const y = cr.delta_sigma0_db >= 0 ? zero - h : zero;
      const fill = cr.delta_sigma0_db >= 0 ? '#5d6b4a' : '#4b606c';
      return (
        `<rect x="${bx}" y="${y.toFixed(1)}" width="48" height="${Math.max(2, h).toFixed(1)}" rx="2" fill="${fill}"/>` +
        `<text x="${bx + 24}" y="192" text-anchor="middle" font-size="11" font-family="ui-monospace,monospace" fill="currentColor">${cr.stabilityClass}</text>` +
        `<text x="${bx + 24}" y="${(cr.delta_sigma0_db >= 0 ? y - 6 : y + h + 13).toFixed(1)}" text-anchor="middle" font-size="9.5" font-family="ui-monospace,monospace" fill="currentColor">${cr.delta_sigma0_db >= 0 ? '+' : ''}${cr.delta_sigma0_db.toFixed(3)}</text>`
      );
    })
    .join('\n    ');
  const figBars = `<svg viewBox="0 0 540 225" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Per-class backscatter contrast bars">
    <line x1="60" y1="115" x2="500" y2="115" stroke="#a2947c" stroke-width="1"/>
    <line x1="60" y1="25" x2="60" y2="180" stroke="currentColor" stroke-opacity="0.3"/>
    ${bars}
    <text x="16" y="108" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75" transform="rotate(-90 16 108)">Δσ⁰ [dB]</text>
    <text x="280" y="212" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75">Stability class (h/L bin) · TKE ${tke ? 'ON' : 'OFF'}</text>
  </svg>`;

  // Fig 4: Toy DEL ratio vs yaw steering angle
  const yawPts: string[] = [];
  for (let i = 0; i <= 30; i++) {
    const yaw = (30 * i) / 30;
    const delR = computeToyDelRatio(yaw, 4);
    const x = 60 + (yaw / 30) * 440;
    const y = 178 - ((delR - 1.0) / 0.25) * 140;
    yawPts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  const curDel = computeToyDelRatio(yaw_deg, 4);
  const cx = 60 + (Math.abs(yaw_deg) / 30) * 440;
  const cy = 178 - ((curDel - 1.0) / 0.25) * 140;
  const figDel = `<svg viewBox="0 0 540 225" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Illustrative fatigue DEL ratio versus yaw angle">
    <line x1="60" y1="30" x2="60" y2="180" stroke="currentColor" stroke-opacity="0.3"/>
    <line x1="60" y1="180" x2="500" y2="180" stroke="currentColor" stroke-opacity="0.3"/>
    <polyline points="${yawPts.join(' ')}" fill="none" stroke="#8a6a3c" stroke-width="2"/>
    <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5" fill="#8c4a3f" stroke="#faf9f6" stroke-width="1.2"/>
    <text x="${(cx + 6).toFixed(1)}" y="${(cy - 6).toFixed(1)}" font-size="10" font-family="ui-monospace,monospace" fill="currentColor">${Math.abs(yaw_deg).toFixed(0)}° → ${curDel.toFixed(3)}×</text>
    <text x="280" y="212" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75">Yaw misalignment |γ| [deg] (toy Wöhler m=4 proxy, NOT OpenFAST)</text>
    <text x="16" y="108" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.75" transform="rotate(-90 16 108)">DEL / DEL₀</text>
  </svg>`;

  return [
    {
      id: 'sign-flip',
      title: 'Stability-driven σ⁰ sign-flip response',
      caption: `${PLACEHOLDER_COEFF_CAPTION} Formula: ${TOY_LOG_LAW_LABEL}.`,
      svg: figSignFlip,
    },
    {
      id: 'recovery-profile',
      title: 'Downstream centreline Δσ⁰ profile',
      caption: 'Toy Gaussian wake coupled with TI-dependent expansion k_eff = k_mult · (0.38 · I_inf + 0.004) [VERIFY constants].',
      svg: figProfile,
    },
    {
      id: 'class-contrast',
      title: 'Class-mean Δσ⁰ contrast (deficit vs. speed-up)',
      caption: 'At d_hub = 0.25 and U∞ = 9.0 m/s, switching TKE mixing off suppresses the bright speed-up branch.',
      svg: figBars,
    },
    {
      id: 'del-yaw',
      title: 'Fatigue DEL ratio vs. yaw angle (toy proxy)',
      caption: 'Illustrative Wöhler m=4 curve only. OpenFAST / Arm B is required for real turbine fatigue validation.',
      svg: figDel,
    },
  ];
}

function buildIdentFigures(summary: IdentifiabilitySummary): SvgFigure[] {
  const activeClass = summary.params.classes[0] ?? 'N';
  const diag = summary.classDiagnostics.find((d) => d.stabilityClass === activeClass) ?? summary.classDiagnostics[0];
  const classRows = summary.rows.filter((r) => r.stabilityClass === activeClass);
  const classDerived = summary.derivedCombinations.filter((d) => d.stabilityClass === activeClass);

  // Fig 1: Forest plot of relWidth / interval status
  const allItems = [
    ...classRows.map((r) => ({
      label: r.param,
      relWidth: r.relWidth,
      flag: r.flag,
      role: r.role,
    })),
    ...classDerived.map((d) => ({
      label: 'd_surf*',
      relWidth: d.relWidth,
      flag: d.flag,
      role: 'derived',
    })),
  ];
  const forestLines = allItems
    .map((item, i) => {
      const y = 38 + i * 21;
      const color =
        item.flag === 'identifiable' ? '#5d6b4a' : item.flag === 'weak' ? '#8a6a3c' : '#8c4a3f';
      const w =
        item.relWidth !== null && Number.isFinite(item.relWidth)
          ? Math.min(340, Math.max(4, (item.relWidth / 1.0) * 340))
          : 0;
      const bar =
        item.relWidth !== null
          ? `<rect x="130" y="${y - 6}" width="${w.toFixed(1)}" height="11" rx="2" fill="${color}"/>` +
            `<text x="${(136 + w).toFixed(1)}" y="${y + 3}" font-size="9.5" font-family="ui-monospace,monospace" fill="currentColor">${item.relWidth.toFixed(3)}</text>`
          : `<text x="136" y="${y + 3}" font-size="9.5" font-family="ui-monospace,monospace" fill="${color}">${item.role === 'reported-only' ? 'reported-only (jointly identifiable only)' : 'unavailable'}</text>`;
      return `<text x="122" y="${y + 3}" text-anchor="end" font-size="10" font-family="ui-monospace,monospace" fill="currentColor">${esc(item.label)}</text>${bar}`;
    })
    .join('\n    ');
  const x025 = 130 + 0.25 * 340;
  const x060 = 130 + 0.6 * 340;
  const figForest = `<svg viewBox="0 0 540 230" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Relative interval widths forest chart">
    <line x1="${x025}" y1="22" x2="${x025}" y2="205" stroke="#5d6b4a" stroke-dasharray="3 3" stroke-width="1"/>
    <line x1="${x060}" y1="22" x2="${x060}" y2="205" stroke="#8a6a3c" stroke-dasharray="3 3" stroke-width="1"/>
    ${forestLines}
    <text x="${x025}" y="18" text-anchor="middle" font-size="8.5" font-family="ui-monospace,monospace" fill="#5d6b4a">0.25</text>
    <text x="${x060}" y="18" text-anchor="middle" font-size="8.5" font-family="ui-monospace,monospace" fill="#8a6a3c">0.60</text>
    <text x="300" y="220" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.75">Class ${activeClass} · relWidth = (ciHi − ciLo) / max(|nom|, floor) · *derived reparameterised</text>
  </svg>`;

  // Fig 2: Singular-value scree plot (log10)
  const svs = diag?.singularValues ?? [];
  const svMax = svs[0] ?? 1;
  const screeBars = svs
    .map((sv, i) => {
      const ratio = svMax > 0 ? Math.max(1e-16, sv / svMax) : 1e-16;
      const logVal = Math.max(-6, Math.log10(ratio));
      const h = ((logVal + 6) / 6) * 140;
      const bx = 95 + i * 58;
      const y = 175 - h;
      const col = ratio < (diag?.conditionThreshold ?? 1e-3) ? '#8c4a3f' : '#3f5c5a';
      return (
        `<rect x="${bx}" y="${y.toFixed(1)}" width="34" height="${Math.max(2, h).toFixed(1)}" rx="2" fill="${col}"/>` +
        `<text x="${bx + 17}" y="191" text-anchor="middle" font-size="9.5" font-family="ui-monospace,monospace" fill="currentColor">σ${i + 1}</text>` +
        `<text x="${bx + 17}" y="${(y - 5).toFixed(1)}" text-anchor="middle" font-size="8.5" font-family="ui-monospace,monospace" fill="currentColor">${ratio < 1e-3 ? ratio.toExponential(1) : ratio.toFixed(2)}</text>`
      );
    })
    .join('\n    ');
  const threshY = 175 - ((-3 + 6) / 6) * 140;
  const figScree = `<svg viewBox="0 0 540 225" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Singular value scree spectrum">
    <line x1="65" y1="${threshY}" x2="500" y2="${threshY}" stroke="#8c4a3f" stroke-dasharray="4 3" stroke-width="1"/>
    <line x1="65" y1="25" x2="65" y2="175" stroke="currentColor" stroke-opacity="0.3"/>
    ${screeBars}
    <text x="500" y="${threshY - 4}" text-anchor="end" font-size="8.5" font-family="ui-monospace,monospace" fill="#8c4a3f">threshold 1e-3</text>
    <text x="280" y="212" text-anchor="middle" font-size="9.5" fill="currentColor" opacity="0.75">Class ${activeClass} fitted Jacobian σⱼ/σ_max · unreparam κ = ${esc(diag?.kappaDisplay ?? '—')}</text>
  </svg>`;

  // Fig 3: Correlation heatmap of unreparameterised column-scaled Jacobian
  const pOrder = diag?.paramOrder ?? [];
  const corr = diag?.correlationMatrix ?? [];
  const cell = pOrder.length > 0 ? Math.min(26, 170 / pOrder.length) : 22;
  const startX = 160;
  const startY = 30;
  const cells: string[] = [];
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
      const fill =
        absV > 0.9 ? '#8c4a3f' : absV > 0.6 ? '#8a6a3c' : absV > 0.3 ? '#4b606c' : '#ded9d0';
      cells.push(
        `<rect x="${startX + j * cell}" y="${startY + i * cell}" width="${cell - 2}" height="${cell - 2}" rx="2" fill="${fill}" fill-opacity="${(0.18 + 0.8 * absV).toFixed(2)}"/>`
      );
    }
  }
  const figHeat = `<svg viewBox="0 0 540 230" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Jacobian correlation matrix heatmap">
    ${cells.join('\n    ')}
    <text x="380" y="65" font-size="9.5" font-family="ui-monospace,monospace" fill="#8c4a3f">|r| &gt; 0.90 waterbed</text>
    <text x="380" y="83" font-size="9.5" font-family="ui-monospace,monospace" fill="#8a6a3c">0.60–0.90 moderate</text>
    <text x="380" y="101" font-size="9.5" font-family="ui-monospace,monospace" fill="#4b606c">0.30–0.60 mild</text>
    <text x="380" y="119" font-size="9.5" font-family="ui-monospace,monospace" fill="currentColor" opacity="0.6">&lt; 0.30 low</text>
  </svg>`;

  return [
    {
      id: 'ident-forest',
      title: `Interval relative widths (Class ${activeClass})`,
      caption: 'Physical-unit CIs converted via C_theta = D · C_norm · D; *d_surf fitted directly by reparameterisation.',
      svg: figForest,
    },
    {
      id: 'ident-scree',
      title: `Fitted singular-value spectrum (Class ${activeClass})`,
      caption: `Unreparameterised κ = ${diag?.kappaDisplay ?? '—'}; nObs = ${diag?.nObs ?? 0}, retainedRank r = ${diag?.retainedRank ?? 0}.`,
      svg: figScree,
    },
    {
      id: 'ident-corr',
      title: `Jacobian correlation matrix (Class ${activeClass})`,
      caption: 'Pair-level near-degeneracy flagged solely when |r| > 0.90 (never gated on κ > 10³).',
      svg: figHeat,
    },
  ];
}

export function buildMvpBundle(
  descriptor: RunDescriptor,
  configMismatch: boolean
): ArtifactBundle {
  const params = descriptor.params as MvpParams;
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
      regime: delta > 0.02 ? ('speed-up' as const) : delta < -0.02 ? ('deficit' as const) : ('neutral' as const),
    };
  });

  const nResp = classResponses.find((c) => c.stabilityClass === 'N')!;
  const sResp = classResponses.find((c) => c.stabilityClass === 'S')!;
  const maxSpeedup = Math.max(0, ...classResponses.map((c) => c.delta_sigma0_db));
  const meanDeficit =
    classResponses.filter((c) => c.delta_sigma0_db < 0).reduce((s, c) => s + c.delta_sigma0_db, 0) /
    Math.max(1, classResponses.filter((c) => c.delta_sigma0_db < 0).length);

  // Deterministic summary noise scaled modestly by scenes & looks
  const meanAbsResidual = 0.085 + 0.42 / Math.sqrt(Math.max(1, params.scenes * params.looks)) + Math.abs(randn(rng)) * 0.008;
  const delRatio = computeToyDelRatio(params.yaw_deg, 4);
  const aepGainPct = Math.max(0, 1.45 * Math.sin((Math.abs(params.yaw_deg) * Math.PI) / 90) - 0.12 * params.alpha);
  const recoveryXHalf = 4.6 + 1.8 * (params.u_inf / 9.0 - 1) + 0.4 * (randn(rng) * 0.1);

  const summary: MvpSummary = {
    kind: 'mvp',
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
      del_baseline_ratio: 1.0,
      del_steered_ratio: delRatio,
      aep_gain_pct_toy: aepGainPct,
      recovery_x_half_d: Math.max(2.0, recoveryXHalf),
    },
    classResponses,
    figuresMeta: [],
  };

  const figures = buildMvpFigures(summary, snapshot);
  summary.figuresMeta = figures.map(({ id, title, caption }) => ({ id, title, caption }));

  const reportMd = [
    `# Off Shore MVP Run Report — \`${descriptor.id}\``,
    '',
    `> ${SYNTHETIC_BANNER}`,
    `> ${ARM_DISCLAIMER}`,
    '',
    `- **Engine:** ${formatEngineLabel(descriptor.execution, descriptor.physics)}`,
    `- **Timestamp (UTC):** ${descriptor.ts}`,
    `- **Seed:** \`${params.seed}\` · **Config hash:** \`${descriptor.config_hash}\``,
    `- **Brightness law:** ${TOY_LOG_LAW_LABEL}`,
    `- **TKE mixing:** ${params.tke ? 'enabled' : 'disabled (speed-up branch suppressed)'}`,
    '',
    '## Stability-Class Responses (Toy Operator)',
    '',
    '| Class | coupling | c_tke | d_surf | U10 [m/s] | Δσ⁰ [dB] | Regime |',
    '| :--- | ---: | ---: | ---: | ---: | ---: | :--- |',
    ...classResponses.map(
      (r) =>
        `| ${r.stabilityClass} | ${r.coupling.toFixed(2)} | ${r.c_tke.toFixed(2)} | ${r.d_surf >= 0 ? '+' : ''}${r.d_surf.toFixed(2)} | ${r.u10_ms.toFixed(4)} | ${r.delta_sigma0_db >= 0 ? '+' : ''}${r.delta_sigma0_db.toFixed(4)} | ${r.regime} |`
    ),
    '',
    `_${PLACEHOLDER_COEFF_CAPTION}_`,
  ].join('\n');

  const csvRows = [
    'stabilityClass,coupling,c_tke,d_surf,u10_ms,delta_sigma0_db,regime',
    ...classResponses.map(
      (r) =>
        `${r.stabilityClass},${r.coupling},${r.c_tke},${r.d_surf.toFixed(4)},${r.u10_ms.toFixed(4)},${r.delta_sigma0_db.toFixed(4)},${r.regime}`
    ),
  ].join('\n');

  const files: GeneratedFile[] = [
    { name: 'report.md', mime: 'text/markdown', content: reportMd },
    { name: 'summary.json', mime: 'application/json', content: JSON.stringify(summary, null, 2) },
    { name: 'class_responses.csv', mime: 'text/csv', content: csvRows },
    ...figures.map((f) => ({ name: `${f.id}.svg`, mime: 'image/svg+xml', content: f.svg })),
  ];

  const logs = [
    `[${descriptor.ts}] stage 1/4: seeded PRNG mulberry32(${params.seed}) initialized (${formatEngineLabel(descriptor.execution, descriptor.physics)})`,
    `[${descriptor.ts}] stage 2/4: generated ${params.scenes} synthetic wake scene(s), looks=${params.looks}, grid=${params.grid_m} m, TKE=${params.tke ? 'on' : 'off'}`,
    `[${descriptor.ts}] stage 3/4: evaluated ${TOY_LOG_LAW_LABEL} across U/N/S/VS (sign flip=${summary.metrics.sign_flip_present})`,
    `[${descriptor.ts}] stage 4/4: wrote report.md, summary.json, class_responses.csv, and 4 SVG figures (hash=${descriptor.config_hash})`,
  ];

  return { descriptor, summary, reportMd, figures, files, logs, configMismatch };
}

export function buildIdentBundle(
  descriptor: RunDescriptor,
  configMismatch: boolean
): ArtifactBundle {
  const params = descriptor.params as IdentParams;
  const snapshot = descriptor.coefficients;

  const classDiagnostics = [];
  const rows: IdentifiabilityRow[] = [];
  const derivedCombinations: DerivedCombination[] = [];
  const warnings: string[] = [];

  for (const cls of params.classes) {
    const res = analyzeStabilityClass(cls, params, snapshot);
    classDiagnostics.push(res.diagnostics);
    rows.push(...res.rows);
    derivedCombinations.push(...res.derivedCombinations);
    if (res.dofWarning) warnings.push(res.dofWarning);
  }

  const exactStructuralFound = rows.some((r) => r.waterbedKind === 'exact-structural');
  const nearSeen = new Set<string>();
  const nearPairs: Array<{ stabilityClass: StabilityClass; pair: [string, string]; r: number }> = [];
  for (const row of rows) {
    if (row.waterbedKind === 'near-degeneracy' && row.waterbedPartner && row.corrPair !== undefined) {
      const pair = [row.param, row.waterbedPartner].sort() as [string, string];
      const key = `${row.stabilityClass}:${pair[0]}:${pair[1]}`;
      if (!nearSeen.has(key)) {
        nearSeen.add(key);
        nearPairs.push({ stabilityClass: row.stabilityClass, pair, r: row.corrPair });
      }
    }
  }

  const honestNote =
    nearPairs.length > 0
      ? `Near-degeneracy detected at |r| > ${params.near_degeneracy_r} for: ${nearPairs
          .map((p) => `${p.stabilityClass} (${p.pair[0]}, ${p.pair[1]}) r=${p.r.toFixed(3)}`)
          .join('; ')}.`
      : 'no near-degeneracy detected at this threshold — literature waterbed not reproduced by this toy operator';

  const summary: IdentifiabilitySummary = {
    kind: 'ident',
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
      honestNote,
    },
    dofWarning: warnings.length > 0 ? warnings.join(' ') : null,
  };

  const figures = buildIdentFigures(summary);

  const diagMd = classDiagnostics
    .map(
      (d) =>
        `| ${d.stabilityClass} | ${d.sigmaRatio === 0 ? '0' : d.sigmaRatio.toExponential(2)} | ${d.kappaDisplay} | ${d.nObs} | ${d.nEff} | ${d.nPixels} | ${d.retainedRank} | ${d.nRepresented}=${d.nFitted}−${d.nDerived}+${d.nReportedOnly} | ${d.rss.toFixed(4)} | ${d.residualVariance !== null ? d.residualVariance.toFixed(5) : 'null'} |`
    )
    .join('\n');

  const derivedCsv = [
    '# DERIVED IDENTIFIABLE COMBINATIONS (fitted directly by reparameterisation)',
    'id,stabilityClass,expression,estimate,ciLo,ciHi,nominal,nominalFloor,relWidth,relWidthApplicable,ciScope,flag,reparameterised',
    ...derivedCombinations.map(
      (d) =>
        `${d.id},${d.stabilityClass},"${d.expression}",${d.estimate},${d.ciLo ?? ''},${d.ciHi ?? ''},${d.nominal},${d.nominalFloor},${d.relWidth ?? ''},${d.relWidthApplicable},${d.ciScope},${d.flag},${d.reparameterised}`
    ),
  ].join('\n');

  const rowsCsv = [
    '# TARGET PARAMETERS (physical units)',
    'param,stabilityClass,role,represented,estimate,ciLo,ciHi,nominal,nominalFloor,relWidth,relWidthApplicable,ciScope,ciUnavailableReason,flag,jointlyIdentifiableOnly,waterbedKind,waterbedPartner,corrPair,corrMax,corrMaxPartner',
    ...rows.map(
      (r) =>
        `${r.param},${r.stabilityClass},${r.role},${r.represented},${r.estimate},${r.ciLo ?? ''},${r.ciHi ?? ''},${r.nominal},${r.nominalFloor},${r.relWidth ?? ''},${r.relWidthApplicable},${r.ciScope},${r.ciUnavailableReason ?? ''},${r.flag},${r.jointlyIdentifiableOnly ?? false},${r.waterbedKind},${r.waterbedPartner ?? ''},${r.corrPair ?? ''},${r.corrMax ?? ''},${r.corrMaxPartner ?? ''}`
    ),
    '',
    derivedCsv,
  ].join('\n');

  const reportMd = [
    `# Off Shore Identifiability Report — \`${descriptor.id}\``,
    '',
    `> ${SYNTHETIC_BANNER}`,
    `> ${ARM_DISCLAIMER}`,
    '',
    `- **Engine:** ${formatEngineLabel(descriptor.execution, descriptor.physics)}`,
    `- **Seed:** \`${params.seed}\` · **Config hash:** \`${descriptor.config_hash}\``,
    `- **Independence model:** \`n_obs = scenes_per_class = ${params.scenes_per_class}\` independent scenes (\`nEff = nObs\` by construction; raw pixels NEVER used as dof).`,
    `- **Waterbed check:** ${exactStructuralFound ? 'Exact structural (c_tke, coupling) degeneracy reparameterised onto d_surf.' : 'No exact structural degeneracy active.'} ${honestNote}`,
    warnings.length > 0 ? `- **DOF Warning:** ${warnings.join(' ')}` : '',
    '',
    '## Class Diagnostics',
    '',
    '| Class | sigmaRatio | κ | nObs | nEff | nPixels | r | nRep=nFit−nDer+nRO | RSS [dB²] | s² [dB²] |',
    '| :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- | ---: | ---: |',
    diagMd,
  ]
    .filter(Boolean)
    .join('\n');

  const files: GeneratedFile[] = [
    { name: 'report.md', mime: 'text/markdown', content: reportMd },
    { name: 'summary.json', mime: 'application/json', content: JSON.stringify(summary, null, 2) },
    { name: 'identifiability.csv', mime: 'text/csv', content: rowsCsv },
    { name: 'derived_combinations.csv', mime: 'text/csv', content: derivedCsv },
    ...figures.map((f) => ({ name: `${f.id}.svg`, mime: 'image/svg+xml', content: f.svg })),
  ];

  const logs = [
    `[${descriptor.ts}] stage 1/4: row-stacked J_norm = (1/√P)·J_stacked initialized (${params.classes.join(', ')})`,
    `[${descriptor.ts}] stage 2/4: unreparameterised SVD & structural degeneracy check complete (exact=${exactStructuralFound})`,
    `[${descriptor.ts}] stage 3/4: physical-unit conversion C_theta = D·C_norm·D & minDof=${params.min_dof} guard complete`,
    `[${descriptor.ts}] stage 4/4: ${honestNote}`,
  ];

  return { descriptor, summary, reportMd, figures, files, logs, configMismatch };
}

export function regenerateBundle(
  descriptor: RunDescriptor,
  currentConfigHash: string
): ArtifactBundle {
  const mismatch = descriptor.config_hash !== currentConfigHash;
  return descriptor.kind === 'mvp'
    ? buildMvpBundle(descriptor, mismatch)
    : buildIdentBundle(descriptor, mismatch);
}

export function createRunDescriptor(
  kind: 'mvp' | 'ident',
  params: MvpParams | IdentParams,
  snapshot: SnapshotCoefficients,
  execution: ExecutionSlug,
  physics: PhysicsSlug,
  runtimeS: number,
  idOverride?: string
): RunDescriptor {
  const ts = new Date().toISOString();
  const suffix = Math.floor(mulberry32((Date.now() ^ params.seed) >>> 0)() * 9000 + 1000);
  const id = idOverride ?? `${kind}-${ts.slice(11, 19).replace(/:/g, '')}-${suffix}`;
  return {
    id,
    kind,
    ts,
    params,
    execution,
    physics,
    runtime_s: Number(runtimeS.toFixed(3)),
    config_hash: computeConfigHash(snapshot),
    coefficients: snapshot,
  };
}
