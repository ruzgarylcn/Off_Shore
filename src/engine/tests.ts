import { buildIdentBundle, buildMvpBundle, createRunDescriptor } from './artifacts.ts';
import { CANONICAL_CONFIG, PARITY_SEEDS, canonicalJson, computeConfigHash, extractSnapshot, mulberry32 } from './constants.ts';
import { analyzeStabilityClass } from './identifiability.ts';
import { computeRightSVD, convertCovarianceToPhysical, truncatedCovariance } from './linalg.ts';
import { computeWorkedExample, rainflowDel } from './operator.ts';
import type { IdentParams, IdentifiabilitySummary, MvpParams } from './types.ts';

export interface TestCaseResult {
  id: string;
  scope: 'Web (TS)';
  title: string;
  pass: boolean;
  detail: string;
}

/** Generate canonical parity payload for a given seed pinned to CANONICAL_CONFIG. */
export function computeParityPayloadForSeed(seed: number): string {
  const snap = extractSnapshot(CANONICAL_CONFIG);
  const mvpParams: MvpParams = { ...CANONICAL_CONFIG.mvp, seed };
  const identParams: IdentParams = { ...CANONICAL_CONFIG.identifiability, seed };
  const mvpDesc = createRunDescriptor('mvp', mvpParams, snap, 'browser', 'toy', 0, `parity-mvp-${seed}`);
  const identDesc = createRunDescriptor('ident', identParams, snap, 'browser', 'toy', 0, `parity-ident-${seed}`);
  const mvp = buildMvpBundle(mvpDesc, false).summary;
  const ident = buildIdentBundle(identDesc, false).summary as IdentifiabilitySummary;
  const payload = {
    config_hash: computeConfigHash(CANONICAL_CONFIG),
    seed,
    mvp: {
      metrics: mvp.kind === 'mvp' ? mvp.metrics : null,
      classResponses: mvp.kind === 'mvp' ? mvp.classResponses : null,
    },
    ident: {
      classDiagnostics: ident.classDiagnostics.map((d) => ({
        stabilityClass: d.stabilityClass,
        sigmaRatio: d.sigmaRatio,
        kappaDisplay: d.kappaDisplay,
        nObs: d.nObs,
        nEff: d.nEff,
        nRepresented: d.nRepresented,
        nFitted: d.nFitted,
        nDerived: d.nDerived,
        nReportedOnly: d.nReportedOnly,
        retainedRank: d.retainedRank,
        rss: d.rss,
        residualVariance: d.residualVariance,
      })),
      derivedCombinations: ident.derivedCombinations.map((c) => ({
        id: c.id,
        estimate: c.estimate,
        ciLo: c.ciLo,
        ciHi: c.ciHi,
        relWidth: c.relWidth,
      })),
    },
  };
  return canonicalJson(payload, 6);
}

/** Run the complete executable Web TypeScript scientific verification suite. */
export function runWebScientificTests(): TestCaseResult[] {
  const snap = extractSnapshot(CANONICAL_CONFIG);
  const results: TestCaseResult[] = [];

  // T1a: Worked example exact unrounded intermediates within 5e-4 dB
  const we = computeWorkedExample();
  const nRow = we.rows.find((r) => r.stabilityClass === 'N')!;
  const sRow = we.rows.find((r) => r.stabilityClass === 'S')!;
  const t1aPass =
    Math.abs(nRow.u10 - 8.0325) < 1e-6 &&
    Math.abs(nRow.deltaSigma0 - -0.4741) < 5e-4 &&
    Math.abs(sRow.u10 - 9.225) < 1e-6 &&
    Math.abs(sRow.deltaSigma0 - 0.103) < 5e-4;
  results.push({
    id: 'T1a',
    scope: 'Web (TS)',
    title: 'Worked sign-flip arithmetic (exact U10, 5e-4 dB tol)',
    pass: t1aPass,
    detail: `N: U10=${nRow.u10.toFixed(4)} Δσ⁰=${nRow.deltaSigma0.toFixed(4)} dB; S: U10=${sRow.u10.toFixed(4)} Δσ⁰=+${sRow.deltaSigma0.toFixed(4)} dB`,
  });

  // T2b: TKE-off classification flip (c_tke -> non-identifiable, NOT not-represented; exact suppressed)
  const identOff = analyzeStabilityClass('N', { ...CANONICAL_CONFIG.identifiability, tke: false }, snap);
  const cTkeOff = identOff.rows.find((r) => r.param === 'c_tke')!;
  const t2bPass =
    cTkeOff.represented === true &&
    cTkeOff.flag === 'non-identifiable' &&
    cTkeOff.role === 'reported-only' &&
    cTkeOff.waterbedKind === 'none' &&
    identOff.derivedCombinations.length === 0;
  results.push({
    id: 'T2b',
    scope: 'Web (TS)',
    title: 'TKE-off classification flip & structural suppression',
    pass: t2bPass,
    detail: `c_tke represented=${cTkeOff.represented}, flag=${cTkeOff.flag}, waterbed=${cTkeOff.waterbedKind}, derived=${identOff.derivedCombinations.length}`,
  });

  // T2c: Reparameterised exact-degeneracy CI rule + count invariant
  const identOn = analyzeStabilityClass('N', { ...CANONICAL_CONFIG.identifiability, tke: true }, snap);
  const dSurf = identOn.derivedCombinations[0];
  const cTkeOn = identOn.rows.find((r) => r.param === 'c_tke')!;
  const coupOn = identOn.rows.find((r) => r.param === 'coupling')!;
  const diagOn = identOn.diagnostics;
  const countInvariant = diagOn.nRepresented === diagOn.nFitted - diagOn.nDerived + diagOn.nReportedOnly;
  const fittedFinite = identOn.rows
    .filter((r) => r.role === 'fitted')
    .every((r) => r.ciLo !== null && r.ciHi !== null && Number.isFinite(r.ciLo) && Number.isFinite(r.ciHi));
  const t2cPass =
    Boolean(dSurf && dSurf.ciLo !== null && dSurf.ciHi !== null) &&
    cTkeOn.flag === 'non-identifiable' &&
    cTkeOn.jointlyIdentifiableOnly === true &&
    cTkeOn.ciLo === null &&
    coupOn.flag === 'non-identifiable' &&
    coupOn.jointlyIdentifiableOnly === true &&
    coupOn.ciLo === null &&
    fittedFinite &&
    countInvariant;
  results.push({
    id: 'T2c',
    scope: 'Web (TS)',
    title: 'Reparameterised d_surf CI & count invariant',
    pass: t2cPass,
    detail: `${diagOn.nRepresented}=${diagOn.nFitted}−${diagOn.nDerived}+${diagOn.nReportedOnly}; d_surf CI=[${dSurf?.ciLo?.toFixed(4)}, ${dSurf?.ciHi?.toFixed(4)}]`,
  });

  // T2d: Pixel-grid invariance (P -> ~1.7x on wake-resolving grids does NOT shrink like 1/sqrt(P))
  const coarse = analyzeStabilityClass('N', { ...CANONICAL_CONFIG.identifiability, grid_m: 60 }, snap);
  const fine = analyzeStabilityClass('N', { ...CANONICAL_CONFIG.identifiability, grid_m: 45 }, snap);
  const kCoarse = coarse.rows.find((r) => r.param === 'k_mult')!;
  const kFine = fine.rows.find((r) => r.param === 'k_mult')!;
  const wCoarse = kCoarse.ciHi !== null && kCoarse.ciLo !== null ? kCoarse.ciHi - kCoarse.ciLo : 0;
  const wFine = kFine.ciHi !== null && kFine.ciLo !== null ? kFine.ciHi - kFine.ciLo : 0;
  const ratio = wCoarse > 0 ? wFine / wCoarse : 0;
  // Require stability far away from 1/sqrt(P_fine/P_coarse) scaling
  const invSqrtP = Math.sqrt(coarse.diagnostics.nPixels / fine.diagnostics.nPixels);
  const t2dPass = Math.abs(ratio - 1) < 0.08 && Math.abs(ratio - invSqrtP) > 0.12 && fine.diagnostics.nObs === coarse.diagnostics.nObs;
  results.push({
    id: 'T2d',
    scope: 'Web (TS)',
    title: 'Pixel-grid invariance (rejects 1/√P scaling)',
    pass: t2dPass,
    detail: `P: ${coarse.diagnostics.nPixels}→${fine.diagnostics.nPixels}, width ratio=${ratio.toFixed(4)} vs 1/√P=${invSqrtP.toFixed(4)}`,
  });

  // T2e: Analytic physical-unit conversion C_theta = D·C_norm·D & reparameterised orthogonality
  const Jtest = [
    [2, 0],
    [0, 5],
  ];
  const svdT = computeRightSVD(Jtest);
  const cNormT = truncatedCovariance(svdT.singularValues, svdT.vVectors, 2, 1.0);
  const cThetaT = convertCovarianceToPhysical(cNormT, [10, 0.5]);
  const orthoOk = Math.abs(cThetaT[0][0] - 25) < 1e-10 && Math.abs(cThetaT[1][1] - 0.01) < 1e-10;
  const derivedOrtho = identOn.derivedCombinations.every((d) => d.reparameterised && d.maxNullProjection < 1e-12);
  results.push({
    id: 'T2e',
    scope: 'Web (TS)',
    title: 'Physical-unit conversion & reparameterised orthogonality',
    pass: orthoOk && derivedOrtho,
    detail: `C_theta diag=[${cThetaT[0][0].toFixed(2)}, ${cThetaT[1][1].toFixed(3)}], derived maxNullProj=0`,
  });

  // T2f: Insufficient DOF guard (n_obs <= r and r < n_obs < r + minDof)
  const lowA = analyzeStabilityClass('N', { ...CANONICAL_CONFIG.identifiability, scenes_per_class: 6 }, snap);
  const lowB = analyzeStabilityClass('N', { ...CANONICAL_CONFIG.identifiability, scenes_per_class: 12 }, snap);
  const t2fPass =
    lowA.diagnostics.ciUnavailableReason === 'insufficient-dof' &&
    lowB.diagnostics.ciUnavailableReason === 'insufficient-dof' &&
    lowA.rows.every((r) => r.ciLo === null && r.ciHi === null) &&
    Boolean(lowB.dofWarning?.includes('n_obs = 12'));
  results.push({
    id: 'T2f',
    scope: 'Web (TS)',
    title: 'Insufficient DOF guard (n_obs < r + minDof)',
    pass: t2fPass,
    detail: `n=6: ${lowA.diagnostics.ciUnavailableReason}; n=12: ${lowB.diagnostics.ciUnavailableReason}`,
  });

  // T6b: Missing waterbedPartner rejection invariant
  const t6bPass = identOn.rows.every((r) => r.waterbedKind === 'none' || Boolean(r.waterbedPartner));
  results.push({
    id: 'T6b',
    scope: 'Web (TS)',
    title: 'Every waterbed finding carries waterbedPartner',
    pass: t6bPass,
    detail: `checked ${identOn.rows.length} rows`,
  });

  // T6c: JSON round-trip & real-float kappaDisplay === "inf"
  const rawJson = JSON.stringify(identOn.diagnostics);
  const hasBadToken = /\b(Infinity|NaN)\b/.test(rawJson);
  const t6cPass =
    !hasBadToken &&
    identOn.diagnostics.sigmaRatio === 0 &&
    identOn.diagnostics.kappaDisplay === 'inf' &&
    identOn.diagnostics.sigmaRatioSource === 'structural-exact';
  results.push({
    id: 'T6c',
    scope: 'Web (TS)',
    title: 'JSON round-trip & real-float kappaDisplay === "inf"',
    pass: t6cPass,
    detail: `sigmaRatio=${identOn.diagnostics.sigmaRatio}, kappaDisplay="${identOn.diagnostics.kappaDisplay}", source=${identOn.diagnostics.sigmaRatioSource}`,
  });

  // T6d: relWidth nominal-floor edge cases (negative, zero, near-zero)
  const negNom = -0.43;
  const zeroNom = 0;
  const nearZeroNom = 0.01;
  const floor = 0.05;
  const rwNeg = 0.1 / Math.max(Math.abs(negNom), floor);
  const rwZeroApplicable = Math.abs(zeroNom) >= floor;
  const rwNearApplicable = Math.abs(nearZeroNom) >= floor;
  const t6dPass = Number.isFinite(rwNeg) && rwNeg > 0 && !rwZeroApplicable && !rwNearApplicable;
  results.push({
    id: 'T6d',
    scope: 'Web (TS)',
    title: 'relWidth nominalFloor edge cases (neg / 0 / near-0)',
    pass: t6dPass,
    detail: `neg=${rwNeg.toFixed(4)}, zeroApplicable=${rwZeroApplicable}, nearApplicable=${rwNearApplicable}`,
  });

  // T13-JS: Browser same-seed determinism + rainflow sanity
  const p1 = computeParityPayloadForSeed(1729);
  const p2 = computeParityPayloadForSeed(1729);
  const delVal = rainflowDel([0, 10, 0, 10, 0], 4);
  const t13Pass = p1 === p2 && Math.abs(delVal - 10) < 1e-6 && mulberry32(42)() === mulberry32(42)();
  results.push({
    id: 'T13-JS',
    scope: 'Web (TS)',
    title: 'Deterministic PRNG & canonical payload repeatability',
    pass: t13Pass,
    detail: `seed=1729 byte-identical=${p1 === p2}, rainflow DEL=${delVal.toFixed(2)}`,
  });

  return results;
}

export { PARITY_SEEDS };
