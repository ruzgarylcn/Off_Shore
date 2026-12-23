import { mulberry32, randn } from './constants.ts';
import {
  computeRightSVD,
  convertCovarianceToPhysical,
  dot,
  jacobianCorrelationMatrix,
  tQuantile,
  truncatedCovariance,
} from './linalg.ts';
import { buildGrid, evalToyOperatorPoint, type GridPoint, type WakeEvalParams } from './operator.ts';
import {
  ALL_PARAMS,
  type ClassDiagnostics,
  type DerivedCombination,
  type IdentFlag,
  type IdentParams,
  type IdentifiabilityRow,
  type ParamId,
  type SigmaRatioSource,
  type SnapshotCoefficients,
  type StabilityClass,
} from './types.ts';

export interface ClassIdentResult {
  diagnostics: ClassDiagnostics;
  rows: IdentifiabilityRow[];
  derivedCombinations: DerivedCombination[];
  dofWarning: string | null;
}

interface ScenePerturbation {
  uScale: number;
  yawShiftDeg: number;
  bgBiasDb: number;
  waveAmp: number;
  wavePhaseX: number;
  wavePhaseY: number;
}

function generateScenePerturbations(seed: number, stabilityClass: StabilityClass, nObs: number): ScenePerturbation[] {
  const rng = mulberry32((seed + stabilityClass.charCodeAt(0) * 997) >>> 0);
  const out: ScenePerturbation[] = [];
  for (let i = 0; i < nObs; i++) {
    out.push({
      uScale: 1 + randn(rng) * 0.045,
      yawShiftDeg: randn(rng) * 2.2,
      bgBiasDb: randn(rng) * 0.14,
      waveAmp: randn(rng) * 0.09,
      wavePhaseX: rng() * Math.PI * 2,
      wavePhaseY: rng() * Math.PI * 2,
    });
  }
  return out;
}

function evalSceneResidualDb(
  pt: GridPoint,
  scene: ScenePerturbation,
  baseUInf: number,
  baseYawDeg: number,
  theta: WakeEvalParams,
  tkeOn: boolean,
  law: SnapshotCoefficients['toy_log_law']
): number {
  const uScene = baseUInf * scene.uScale;
  const yawScene = baseYawDeg + scene.yawShiftDeg;
  const clean = evalToyOperatorPoint(pt.xD, pt.yD, theta, uScene, yawScene, tkeOn, law).sigma0;
  // Smooth continuous spatial residual field so refining pixel count P->2P leaves mean-squared RSS invariant
  const wave =
    scene.waveAmp *
    Math.sin(0.55 * pt.xD + scene.wavePhaseX) *
    Math.cos(0.95 * pt.yD + scene.wavePhaseY);
  return clean + scene.bgBiasDb + wave - clean;
}

function classifyRelWidth(relWidth: number | null, cutoffs: IdentParams['rel_cutoffs']): IdentFlag {
  if (relWidth === null || !Number.isFinite(relWidth)) return 'non-identifiable';
  if (relWidth < cutoffs.identifiable) return 'identifiable';
  if (relWidth < cutoffs.weak) return 'weak';
  return 'non-identifiable';
}

function computeRelWidth(
  ciLo: number | null,
  ciHi: number | null,
  nominal: number,
  nominalFloor: number
): { relWidth: number | null; relWidthApplicable: boolean } {
  if (ciLo === null || ciHi === null || !Number.isFinite(ciLo) || !Number.isFinite(ciHi)) {
    return { relWidth: null, relWidthApplicable: false };
  }
  const absNom = Math.abs(nominal);
  if (absNom < nominalFloor) {
    return { relWidth: null, relWidthApplicable: false };
  }
  const denom = Math.max(absNom, nominalFloor);
  const val = (ciHi - ciLo) / denom;
  return Number.isFinite(val) ? { relWidth: val, relWidthApplicable: true } : { relWidth: null, relWidthApplicable: false };
}

function evalColumnScaledJacobianForParam(
  points: GridPoint[],
  scenes: ScenePerturbation[],
  param: ParamId | 'd_surf',
  thetaBase: WakeEvalParams,
  nominalVal: number,
  uInf: number,
  yawDeg: number,
  tkeOn: boolean,
  law: SnapshotCoefficients['toy_log_law']
): number[] {
  const nObs = scenes.length;
  const P = points.length;
  const scaleFactor = 1 / Math.sqrt(P);
  const stepRel = 1e-4;
  const effNom = Math.abs(nominalVal) > 1e-9 ? nominalVal : 1.0;
  const h = effNom * stepRel;

  const col = new Array<number>(nObs * P);

  const evalWithShift = (pt: GridPoint, sc: ScenePerturbation, shift: number): number => {
    const uScene = uInf * sc.uScale;
    const yawScene = yawDeg + sc.yawShiftDeg;
    const th: WakeEvalParams = { ...thetaBase };
    if (param === 'd_surf') {
      // Shift c_tke directly with coupling fixed so d_surf changes by +shift
      th.c_tke = thetaBase.c_tke + shift;
      return evalToyOperatorPoint(pt.xD, pt.yD, th, uScene, yawScene, true, law).sigma0;
    }
    th[param] = thetaBase[param] + shift;
    return evalToyOperatorPoint(pt.xD, pt.yD, th, uScene, yawScene, tkeOn, law).sigma0;
  };

  let rowIdx = 0;
  for (let si = 0; si < nObs; si++) {
    const sc = scenes[si];
    for (let pi = 0; pi < P; pi++) {
      const pt = points[pi];
      const fPlus = evalWithShift(pt, sc, +h);
      const fMinus = evalWithShift(pt, sc, -h);
      // Column-scaled wrt (theta / theta_nom) and pixel-normalized by 1/sqrt(P)
      col[rowIdx++] = ((fPlus - fMinus) / (2 * stepRel)) * scaleFactor;
    }
  }
  return col;
}

function transposeColsToRows(cols: number[][]): number[][] {
  const m = cols.length;
  const n = cols[0]?.length ?? 0;
  const rows: number[][] = Array.from({ length: n }, () => new Array(m).fill(0));
  for (let j = 0; j < m; j++) {
    const c = cols[j];
    for (let i = 0; i < n; i++) {
      rows[i][j] = c[i];
    }
  }
  return rows;
}

function formatKappa(sigmaRatio: number): string {
  if (sigmaRatio === 0) return 'inf';
  const k = 1 / sigmaRatio;
  if (!Number.isFinite(k)) return 'inf';
  if (k >= 1e5) return k.toExponential(2);
  if (k >= 100) return k.toFixed(0);
  return k.toFixed(2);
}

export function analyzeStabilityClass(
  stabilityClass: StabilityClass,
  params: IdentParams,
  snapshot: SnapshotCoefficients
): ClassIdentResult {
  const tkeOn = params.tke ?? true;
  const uInf = params.u_inf ?? 9.0;
  const yawDeg = params.yaw_deg ?? 18.0;
  const gridM = params.grid_m ?? 120.0;
  const nObs = params.scenes_per_class;
  const minDof = params.min_dof;
  const condThresh = params.condition_threshold;
  const snapEps = params.sigma_snap_epsilon;
  const nullTol = params.null_space_tol;
  const nearR = params.near_degeneracy_r;

  const { points } = buildGrid(gridM);
  const P = points.length;
  const scenes = generateScenePerturbations(params.seed, stabilityClass, nObs);

  const clsC = snapshot.coefficients[stabilityClass];
  const thetaBase: WakeEvalParams = {
    k_mult: snapshot.nominals.k_mult,
    I_inf: snapshot.nominals.I_inf,
    sigma_wd: snapshot.nominals.sigma_wd,
    a_defl: snapshot.nominals.a_defl,
    x_nw: snapshot.nominals.x_nw,
    c_tke: clsC.c_tke,
    coupling: clsC.coupling,
  };

  // Pixel-normalized RSS across nObs independent scenes in dB^2
  let rss = 0;
  for (let si = 0; si < nObs; si++) {
    const sc = scenes[si];
    let sceneSqSum = 0;
    for (let pi = 0; pi < P; pi++) {
      const r = evalSceneResidualDb(points[pi], sc, uInf, yawDeg, thetaBase, tkeOn, snapshot.toy_log_law);
      sceneSqSum += r * r;
    }
    rss += sceneSqSum / P;
  }

  const selectedSet = new Set<ParamId>(params.params);
  const representedParams = ALL_PARAMS.filter((p) => selectedSet.has(p));
  const notRepresentedParams = ALL_PARAMS.filter((p) => !selectedSet.has(p));

  const nominalOf = (p: ParamId | 'd_surf'): number => {
    if (p === 'd_surf') return clsC.c_tke - clsC.coupling;
    return thetaBase[p];
  };

  // --- Step 1: Unreparameterised row-stacked Jacobian & SVD ---
  const unreparamCols = representedParams.map((p) =>
    evalColumnScaledJacobianForParam(
      points,
      scenes,
      p,
      thetaBase,
      nominalOf(p),
      uInf,
      yawDeg,
      tkeOn,
      snapshot.toy_log_law
    )
  );
  const unreparamJ = transposeColsToRows(unreparamCols);
  const unreparamSVD = computeRightSVD(unreparamJ);
  const unreparamCorr = jacobianCorrelationMatrix(unreparamJ);

  const hasBothSurface = selectedSet.has('c_tke') && selectedSet.has('coupling');
  const exactSurfaceDegeneracy = tkeOn && hasBothSurface;
  const zeroCTkeColumn = !tkeOn && selectedSet.has('c_tke');

  const sMaxUn = unreparamSVD.singularValues[0] ?? 0;
  const sMinUn = unreparamSVD.singularValues[unreparamSVD.singularValues.length - 1] ?? 0;
  let sigmaRatio: number;
  let sigmaRatioSnapped = false;
  let sigmaRatioSource: SigmaRatioSource = 'numerical';

  if (exactSurfaceDegeneracy || zeroCTkeColumn) {
    // Structural fact, not a floating-point measurement
    sigmaRatio = 0;
    sigmaRatioSnapped = false;
    sigmaRatioSource = 'structural-exact';
  } else if (sMaxUn <= 0) {
    sigmaRatio = 0;
    sigmaRatioSnapped = true;
    sigmaRatioSource = 'snapped-epsilon';
  } else {
    const rawRatio = sMinUn / sMaxUn;
    if (rawRatio < snapEps) {
      sigmaRatio = 0;
      sigmaRatioSnapped = true;
      sigmaRatioSource = 'snapped-epsilon';
    } else {
      sigmaRatio = Math.min(1, Math.max(0, rawRatio));
    }
  }

  const unreparamNullSpaceBasis: number[][] = [];
  for (let j = 0; j < unreparamSVD.singularValues.length; j++) {
    const ratio = sMaxUn > 0 ? unreparamSVD.singularValues[j] / sMaxUn : 0;
    if (ratio < condThresh || (exactSurfaceDegeneracy && j === unreparamSVD.singularValues.length - 1)) {
      unreparamNullSpaceBasis.push(unreparamSVD.vVectors[j]);
    }
  }

  // --- Step 2: Reparameterise exact degeneracies onto observable combinations ---
  const reparamNotes: string[] = [];
  const reportedOnlyParams = new Set<ParamId>();
  let fittedNames: Array<ParamId | 'd_surf'> = [...representedParams];
  let reparameterised = false;
  let hasDerivedDSurf = false;

  if (exactSurfaceDegeneracy) {
    fittedNames = fittedNames.filter((p) => p !== 'c_tke' && p !== 'coupling');
    fittedNames.push('d_surf');
    reportedOnlyParams.add('c_tke');
    reportedOnlyParams.add('coupling');
    reparameterised = true;
    hasDerivedDSurf = true;
    reparamNotes.push(
      'Exact structural degeneracy (c_tke, coupling) detected (anti-parallel columns, r = −1). Surface block reparameterised onto single free observable parameter d_surf = c_tke − coupling; c_tke and coupling retained as reported-only rows.'
    );
  } else if (zeroCTkeColumn) {
    fittedNames = fittedNames.filter((p) => p !== 'c_tke');
    reportedOnlyParams.add('c_tke');
    reparamNotes.push(
      'TKE mixing is off: c_tke column is structurally zero (classified non-identifiable, NOT not-represented) and excluded from fitting. Exact (c_tke, coupling) degeneracy does not occur.'
    );
  }

  // Build fitted Jacobian & recursively check for any residual discarded direction
  const fittedCols = fittedNames.map((p) =>
    evalColumnScaledJacobianForParam(
      points,
      scenes,
      p,
      thetaBase,
      nominalOf(p),
      uInf,
      yawDeg,
      tkeOn,
      snapshot.toy_log_law
    )
  );
  const fittedJ = transposeColsToRows(fittedCols);
  const fittedSVD = computeRightSVD(fittedJ);
  const sMaxFit = fittedSVD.singularValues[0] ?? 0;

  let retainedRank = 0;
  const nullSpaceBasis: number[][] = [];
  for (let j = 0; j < fittedSVD.singularValues.length; j++) {
    const ratio = sMaxFit > 0 ? fittedSVD.singularValues[j] / sMaxFit : 0;
    if (ratio >= condThresh && sMaxFit > 0) {
      retainedRank++;
    } else {
      nullSpaceBasis.push(fittedSVD.vVectors[j]);
    }
  }

  // Check recursive reparameterisation note if residual null space persists
  if (nullSpaceBasis.length > 0) {
    reparamNotes.push(
      `Residual near-null direction detected in reparameterised Jacobian (retainedRank = ${retainedRank} < nFitted = ${fittedNames.length}); orthogonal directions receive conditional CIs and participating parameters are marked jointlyIdentifiableOnly with no extra combination reported.`
    );
  }

  const nRepresented = representedParams.length;
  const nFitted = fittedNames.length;
  const nDerived = hasDerivedDSurf ? 1 : 0;
  const nReportedOnly = reportedOnlyParams.size;

  // Enforce count invariant: nRepresented = nFitted - nDerived + nReportedOnly
  if (nRepresented !== nFitted - nDerived + nReportedOnly) {
    throw new Error(
      `Count invariant violated for class ${stabilityClass}: ${nRepresented} !== ${nFitted} - ${nDerived} + ${nReportedOnly}`
    );
  }

  // --- Step 3: Degrees-of-freedom guard (n_obs >= r + minDof) ---
  const insufficientDof = nObs < retainedRank + minDof;
  const ciUnavailableReason = insufficientDof ? ('insufficient-dof' as const) : null;
  const dofWarning = insufficientDof
    ? `Class ${stabilityClass}: insufficient degrees of freedom (n_obs = ${nObs}, retainedRank r = ${retainedRank}, required minimum r + minDof = ${retainedRank + minDof}). Intervals refused.`
    : null;

  const dof = nObs - retainedRank;
  const residualVariance = !insufficientDof && dof > 0 ? rss / dof : null;

  // --- Step 4: Physical-unit covariance C_theta = D * C_norm * D ---
  const fittedNominals = fittedNames.map((p) => {
    const nom = nominalOf(p);
    return Math.abs(nom) > 1e-9 ? nom : 1.0;
  });
  let cTheta: number[][] | null = null;
  let tCrit = 1.96;
  if (residualVariance !== null && retainedRank > 0) {
    const cNorm = truncatedCovariance(fittedSVD.singularValues, fittedSVD.vVectors, retainedRank, residualVariance);
    cTheta = convertCovarianceToPhysical(cNorm, fittedNominals);
    tCrit = tQuantile(0.5 + params.ci / 2, dof);
  }

  // --- Step 5: Pair-level near-degeneracy |r| > 0.9 on unreparameterised Jacobian ---
  const getMaxCorr = (idx: number): { maxR: number; partner?: string } => {
    let best = -1;
    let partner: string | undefined;
    for (let j = 0; j < representedParams.length; j++) {
      if (j === idx) continue;
      // Ignore zero-column parameters
      const r = unreparamCorr[idx][j];
      const absR = Math.abs(r);
      if (absR > best) {
        best = absR;
        partner = representedParams[j];
      }
    }
    return best >= 0 ? { maxR: best, partner } : { maxR: 0 };
  };

  // --- Step 6: Build Identifiability Rows & DerivedCombination ---
  const rows: IdentifiabilityRow[] = [];
  const derivedCombinations: DerivedCombination[] = [];

  for (const p of ALL_PARAMS) {
    if (!selectedSet.has(p)) {
      rows.push({
        param: p,
        stabilityClass,
        role: 'not-represented',
        represented: false,
        estimate: 0,
        ciLo: null,
        ciHi: null,
        nominal: nominalOf(p),
        nominalFloor: snapshot.nominal_floors[p],
        relWidth: null,
        relWidthApplicable: false,
        ciScope: 'none',
        ciUnavailableReason: null,
        flag: 'not-represented',
        waterbedKind: 'none',
        note: 'Excluded from operator parameter selection (not-represented).',
      });
      continue;
    }

    const unIdx = representedParams.indexOf(p);
    const { maxR, partner: maxPartner } = getMaxCorr(unIdx);
    const nom = nominalOf(p);
    const floor = snapshot.nominal_floors[p];

    // Exact-structural reported-only members (c_tke, coupling)
    if (reportedOnlyParams.has(p)) {
      const isSurfacePair = exactSurfaceDegeneracy && (p === 'c_tke' || p === 'coupling');
      const partner = isSurfacePair ? (p === 'c_tke' ? 'coupling' : 'c_tke') : undefined;
      rows.push({
        param: p,
        stabilityClass,
        role: 'reported-only',
        represented: true,
        estimate: nom,
        ciLo: null,
        ciHi: null,
        nominal: nom,
        nominalFloor: floor,
        relWidth: null,
        relWidthApplicable: false,
        ciScope: 'none',
        ciUnavailableReason,
        flag: 'non-identifiable',
        jointlyIdentifiableOnly: isSurfacePair ? true : undefined,
        nullSpaceComponents: isSurfacePair ? [p === 'c_tke' ? 0.7071 : 0.7071] : undefined,
        waterbedKind: isSurfacePair ? 'exact-structural' : 'none',
        waterbedPartner: partner,
        corrPair: isSurfacePair ? -1 : undefined,
        corrMax: isSurfacePair ? 1 : maxR,
        corrMaxPartner: isSurfacePair ? partner : maxPartner,
        note: isSurfacePair
          ? 'Only the difference (c_tke − coupling) is observable; individual values are not constrained by this observation.'
          : 'TKE mixing is off: Jacobian column is structurally zero (non-identifiable, NOT not-represented).',
      });
      continue;
    }

    // Fitted parameter
    const fitIdx = fittedNames.indexOf(p);
    const nullComps = nullSpaceBasis.map((v) => v[fitIdx] ?? 0);
    const nullNorm = Math.sqrt(dot(nullComps, nullComps));
    const inNullSpace = nullSpaceBasis.length > 0 && nullNorm >= nullTol;

    let ciLo: number | null = null;
    let ciHi: number | null = null;
    let ciScope: IdentifiabilityRow['ciScope'] = 'none';
    let relWidth: number | null = null;
    let relWidthApplicable = false;
    let flag: IdentFlag = 'non-identifiable';

    if (inNullSpace) {
      ciScope = 'none';
      flag = 'non-identifiable';
    } else if (!insufficientDof && cTheta) {
      const se = Math.sqrt(Math.max(0, cTheta[fitIdx][fitIdx]));
      ciLo = nom - tCrit * se;
      ciHi = nom + tCrit * se;
      ciScope = nullSpaceBasis.length === 0 ? 'full-rank' : 'conditional-on-nullspace';
      const rw = computeRelWidth(ciLo, ciHi, nom, floor);
      relWidth = rw.relWidth;
      relWidthApplicable = rw.relWidthApplicable;
      flag = relWidthApplicable
        ? classifyRelWidth(relWidth, params.rel_cutoffs)
        : (ciHi - ciLo) / floor < params.rel_cutoffs.identifiable
        ? 'identifiable'
        : (ciHi - ciLo) / floor < params.rel_cutoffs.weak
        ? 'weak'
        : 'non-identifiable';
    }

    // Pair-level near-degeneracy check (|r| > 0.9, NOT gated on kappa)
    let waterbedKind: IdentifiabilityRow['waterbedKind'] = 'none';
    let waterbedPartner: string | undefined;
    let corrPair: number | undefined;
    if (params.waterbed_check && maxR > nearR && maxPartner && !reportedOnlyParams.has(maxPartner as ParamId)) {
      const partnerIdx = representedParams.indexOf(maxPartner as ParamId);
      waterbedKind = 'near-degeneracy';
      waterbedPartner = maxPartner;
      corrPair = unreparamCorr[unIdx][partnerIdx];
    }

    rows.push({
      param: p,
      stabilityClass,
      role: 'fitted',
      represented: true,
      estimate: nom,
      ciLo,
      ciHi,
      nominal: nom,
      nominalFloor: floor,
      relWidth,
      relWidthApplicable,
      ciScope,
      ciUnavailableReason,
      flag,
      jointlyIdentifiableOnly: inNullSpace ? true : undefined,
      nullSpaceComponents: nullSpaceBasis.length > 0 ? nullComps : undefined,
      waterbedKind,
      waterbedPartner,
      corrPair,
      corrMax: maxR,
      corrMaxPartner: maxPartner,
      note: inNullSpace
        ? 'Participates in residual null space; no uncontaminated combination reported.'
        : ciScope === 'conditional-on-nullspace'
        ? 'Conditional on discarded residual null-space directions being held fixed.'
        : undefined,
    });
  }

  // DerivedCombination: d_surf = c_tke - coupling (fitted directly!)
  if (hasDerivedDSurf) {
    const fitIdx = fittedNames.indexOf('d_surf');
    const nom = nominalOf('d_surf');
    const floor = snapshot.nominal_floors.d_surf;
    const nullComps = nullSpaceBasis.map((v) => v[fitIdx] ?? 0);
    const maxNullProjection = nullComps.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

    let ciLo: number | null = null;
    let ciHi: number | null = null;
    let ciScope: DerivedCombination['ciScope'] = 'none';
    let relWidth: number | null = null;
    let relWidthApplicable = false;
    let flag: IdentFlag = 'non-identifiable';

    if (!insufficientDof && cTheta && maxNullProjection < 1e-6) {
      const se = Math.sqrt(Math.max(0, cTheta[fitIdx][fitIdx]));
      ciLo = nom - tCrit * se;
      ciHi = nom + tCrit * se;
      ciScope = nullSpaceBasis.length === 0 ? 'full-rank' : 'conditional-on-nullspace';
      const rw = computeRelWidth(ciLo, ciHi, nom, floor);
      relWidth = rw.relWidth;
      relWidthApplicable = rw.relWidthApplicable;
      flag = relWidthApplicable
        ? classifyRelWidth(relWidth, params.rel_cutoffs)
        : (ciHi - ciLo) / floor < params.rel_cutoffs.identifiable
        ? 'identifiable'
        : (ciHi - ciLo) / floor < params.rel_cutoffs.weak
        ? 'weak'
        : 'non-identifiable';
    }

    derivedCombinations.push({
      id: `d_surf_${stabilityClass}`,
      expression: 'd_surf = c_tke − coupling',
      stabilityClass,
      estimate: nom,
      ciLo,
      ciHi,
      nominal: nom,
      nominalFloor: floor,
      relWidth,
      relWidthApplicable,
      ciScope,
      ciUnavailableReason,
      reparameterised: true,
      maxNullProjection,
      flag,
      members: ['c_tke', 'coupling'],
      note: 'Fitted directly as a single observable parameter after reparameterising the surface block (unconditional marginal CI in physical units).',
    });
  }

  const diagnostics: ClassDiagnostics = {
    stabilityClass,
    sigmaRatio,
    sigmaRatioSnapped,
    sigmaRatioSource,
    kappaDisplay: formatKappa(sigmaRatio),
    nObs,
    nEff: nObs, // Equals nObs by construction under the independent-scene model
    nPixels: P,
    nRepresented,
    nFitted,
    nDerived,
    nReportedOnly,
    retainedRank,
    minDof,
    reparameterised,
    rss,
    residualVariance,
    ciUnavailableReason,
    unreparamNullSpaceBasis,
    nullSpaceBasis,
    nullSpaceTol: nullTol,
    conditionThreshold: condThresh,
    singularValues: fittedSVD.singularValues,
    paramOrder: representedParams,
    correlationMatrix: unreparamCorr,
    reparamNotes,
  };

  return { diagnostics, rows, derivedCombinations, dofWarning };
}
