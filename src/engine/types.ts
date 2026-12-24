export type ExecutionSlug = 'browser' | 'node' | 'python';
export type PhysicsSlug = 'toy' | 'calibrated';
export type StabilityClass = 'U' | 'N' | 'S' | 'VS';
export type ParamId =
  | 'k_mult'
  | 'I_inf'
  | 'sigma_wd'
  | 'a_defl'
  | 'x_nw'
  | 'c_tke'
  | 'coupling';

export type IdentFlag = 'identifiable' | 'weak' | 'non-identifiable' | 'not-represented';
export type CiScope = 'full-rank' | 'conditional-on-nullspace' | 'none';
export type CiUnavailableReason = 'insufficient-dof' | null;
export type SigmaRatioSource = 'structural-exact' | 'snapped-epsilon' | 'numerical';
export type WaterbedKind = 'none' | 'exact-structural' | 'near-degeneracy';
export type ParamRole = 'fitted' | 'reported-only' | 'not-represented';
export type RunKind = 'mvp' | 'ident';
export type RunStatus = 'queued' | 'running' | 'done' | 'stopped' | 'error';

export const EXECUTION_LABEL: Record<ExecutionSlug, string> = {
  browser: 'browser',
  node: 'node',
  python: 'python',
};

export const PHYSICS_LABEL: Record<PhysicsSlug, string> = {
  toy: 'toy operator',
  calibrated: 'calibrated operator (unreachable in this container)',
};

export function formatEngineLabel(execution: ExecutionSlug, physics: PhysicsSlug): string {
  return `${EXECUTION_LABEL[execution]} · ${PHYSICS_LABEL[physics]}`;
}

export const SYNTHETIC_BANNER =
  'Synthetic self-consistency test · toy operator · not a measurement of the atmosphere.';

export const ARM_DISCLAIMER =
  'Arm: none — synthetic. Arm A (Princess Amalia SAR+SCADA) validates deficit/recovery; Arm B (SMARTEOLE / Hill of Towie / tunnel + IEA 15 MW) validates yaw and loads. No open dataset provides co-located SAR and a wake-steering trial.';

export const TOY_LOG_LAW_LABEL = 'toy log-law (CMOD5.N-inspired, NOT CMOD5.N)';

export const PLACEHOLDER_COEFF_CAPTION =
  'Illustrative placeholder coefficients — NOT calibrated to SAR or SCADA observations. Edit bounds in Config to test sensitivity.';

export const ALL_PARAMS: ParamId[] = [
  'k_mult',
  'I_inf',
  'sigma_wd',
  'a_defl',
  'x_nw',
  'c_tke',
  'coupling',
];

export const ALL_CLASSES: StabilityClass[] = ['U', 'N', 'S', 'VS'];

export const CLASS_META: Record<StabilityClass, { label: string; hOverL: string; description: string }> = {
  U: { label: 'Unstable', hOverL: 'h/L < −0.1', description: 'Strong convective mixing; deep surface deficit.' },
  N: { label: 'Near-neutral', hOverL: '−0.1 ≤ h/L < 0.05', description: 'Standard boundary layer; clear dark wake.' },
  S: { label: 'Stable', hOverL: '0.05 ≤ h/L < 0.3', description: 'Weak mixing; TKE transport creates bright speed-up.' },
  VS: { label: 'Very stable', hOverL: 'h/L ≥ 0.3', description: 'Strong stratification; pronounced bright wake branch.' },
};

export const PARAM_META: Record<ParamId, { label: string; unit: string; description: string }> = {
  k_mult: {
    label: 'k_mult',
    unit: 'dimless',
    description: 'Dimensionless wake-expansion multiplier scaling k_eff = k_mult · (0.38 · I_inf + 0.004) [VERIFY constants].',
  },
  I_inf: {
    label: 'I_inf',
    unit: 'frac',
    description: 'Ambient turbulence intensity controlling both downstream recovery and cross-wind expansion via k_eff.',
  },
  sigma_wd: {
    label: 'sigma_wd',
    unit: 'deg',
    description: 'Cross-wind direction smearing width contributing to effective Gaussian wake spread.',
  },
  a_defl: {
    label: 'a_defl',
    unit: 'dimless',
    description: 'Lateral wake-centreline deflection factor under rotor yaw (distinct from near-wake onset x_nw).',
  },
  x_nw: {
    label: 'x_nw',
    unit: 'D',
    description: 'Near-wake onset length before self-similar far-wake Gaussian applies (literature range ~1.5–4 D [VERIFY]).',
  },
  c_tke: {
    label: 'c_tke',
    unit: 'dimless',
    description: 'Surface TKE-mixing brightening coefficient entering H(θ) only via (c_tke − coupling).',
  },
  coupling: {
    label: 'coupling',
    unit: 'dimless',
    description: 'Hub-to-10 m momentum coupling coefficient entering H(θ) only via (c_tke − coupling).',
  },
};

export interface ClassCoeffs {
  coupling: number;
  c_tke: number;
}

export interface WakesarConfig {
  project: {
    name: string;
    version: string;
    physics: PhysicsSlug;
    arm: string;
  };
  site: {
    id: string;
    label: string;
    rotor_diameter_m: number;
    hub_height_m: number;
  };
  mvp: MvpParams;
  identifiability: IdentParams;
  toy_log_law: {
    a_db: number;
    b_db_per_dec: number;
    u_ref_ms: number;
    d_hub_ref: number;
    warn_min_db: number;
    warn_max_db: number;
  };
  nominals: Record<'k_mult' | 'I_inf' | 'sigma_wd' | 'a_defl' | 'x_nw', number>;
  nominal_floors: Record<ParamId | 'd_surf', number>;
  stability_thresholds_h_over_L: {
    U_max: number;
    N_max: number;
    S_max: number;
  };
  coefficients: Record<StabilityClass, ClassCoeffs>;
}

export interface MvpParams {
  scenes: number;
  looks: number;
  seed: number;
  u_inf: number;
  stability_mix: Record<StabilityClass, number>;
  tke: boolean;
  alpha: number;
  grid_m: number;
  yaw_deg: number;
}

export interface IdentParams {
  scenes_per_class: number;
  seed: number;
  ci: number;
  method: string;
  classes: StabilityClass[];
  params: ParamId[];
  waterbed_check: boolean;
  tke?: boolean;
  u_inf?: number;
  grid_m?: number;
  yaw_deg?: number;
  min_dof: number;
  condition_threshold: number;
  sigma_snap_epsilon: number;
  null_space_tol: number;
  near_degeneracy_r: number;
  t2d_grid_tol: number;
  rel_cutoffs: {
    identifiable: number;
    weak: number;
  };
}

export interface SnapshotCoefficients {
  coefficients: Record<StabilityClass, ClassCoeffs>;
  nominals: Record<'k_mult' | 'I_inf' | 'sigma_wd' | 'a_defl' | 'x_nw', number>;
  nominal_floors: Record<ParamId | 'd_surf', number>;
  toy_log_law: WakesarConfig['toy_log_law'];
}

export interface RunDescriptor {
  id: string;
  kind: RunKind;
  ts: string;
  params: MvpParams | IdentParams;
  execution: ExecutionSlug;
  physics: PhysicsSlug;
  runtime_s: number;
  config_hash: string;
  coefficients: SnapshotCoefficients;
}

export interface ClassDiagnostics {
  stabilityClass: StabilityClass;
  sigmaRatio: number;
  sigmaRatioSnapped: boolean;
  sigmaRatioSource: SigmaRatioSource;
  kappaDisplay: string;
  nObs: number;
  nEff: number;
  nPixels: number;
  nRepresented: number;
  nFitted: number;
  nDerived: number;
  nReportedOnly: number;
  retainedRank: number;
  minDof: number;
  reparameterised: boolean;
  rss: number;
  residualVariance: number | null;
  ciUnavailableReason: CiUnavailableReason;
  unreparamNullSpaceBasis: number[][];
  nullSpaceBasis: number[][];
  nullSpaceTol: number;
  conditionThreshold: number;
  singularValues: number[];
  paramOrder: string[];
  correlationMatrix: number[][];
  reparamNotes: string[];
}

export interface DerivedCombination {
  id: string;
  expression: string;
  stabilityClass: StabilityClass;
  estimate: number;
  ciLo: number | null;
  ciHi: number | null;
  nominal: number;
  nominalFloor: number;
  relWidth: number | null;
  relWidthApplicable: boolean;
  ciScope: CiScope;
  ciUnavailableReason: CiUnavailableReason;
  reparameterised: boolean;
  maxNullProjection: number;
  flag: IdentFlag;
  members: string[];
  note: string;
}

export interface IdentifiabilityRow {
  param: ParamId;
  stabilityClass: StabilityClass;
  role: ParamRole;
  represented: boolean;
  estimate: number;
  ciLo: number | null;
  ciHi: number | null;
  nominal: number;
  nominalFloor: number;
  relWidth: number | null;
  relWidthApplicable: boolean;
  ciScope: CiScope;
  ciUnavailableReason: CiUnavailableReason;
  flag: IdentFlag;
  jointlyIdentifiableOnly?: boolean;
  nullSpaceComponents?: number[];
  waterbedKind: WaterbedKind;
  waterbedPartner?: string;
  corrPair?: number;
  corrMax?: number;
  corrMaxPartner?: string;
  note?: string;
}

export interface IdentifiabilitySummary {
  kind: 'ident';
  execution: ExecutionSlug;
  physics: PhysicsSlug;
  config_hash: string;
  ts: string;
  seed: number;
  arm_disclaimer: string;
  synthetic_banner: string;
  params: IdentParams;
  classDiagnostics: ClassDiagnostics[];
  rows: IdentifiabilityRow[];
  derivedCombinations: DerivedCombination[];
  waterbedSummary: {
    exactStructuralFound: boolean;
    nearDegeneracyPairs: Array<{ stabilityClass: StabilityClass; pair: [string, string]; r: number }>;
    honestNote: string;
  };
  dofWarning: string | null;
}

export interface MvpSummary {
  kind: 'mvp';
  execution: ExecutionSlug;
  physics: PhysicsSlug;
  config_hash: string;
  ts: string;
  seed: number;
  arm_disclaimer: string;
  synthetic_banner: string;
  params: MvpParams;
  metrics: {
    mean_deficit_db: number;
    max_speedup_db: number;
    neutral_delta_sigma0_db: number;
    stable_delta_sigma0_db: number;
    sign_flip_present: boolean;
    mean_abs_residual_db: number;
    speckle_enl: number;
    del_baseline_ratio: number;
    del_steered_ratio: number;
    aep_gain_pct_toy: number;
    recovery_x_half_d: number;
  };
  classResponses: Array<{
    stabilityClass: StabilityClass;
    coupling: number;
    c_tke: number;
    d_surf: number;
    u10_ms: number;
    delta_sigma0_db: number;
    regime: 'deficit' | 'speed-up' | 'neutral';
  }>;
  figuresMeta: Array<{ id: string; title: string; caption: string }>;
}

export interface SvgFigure {
  id: string;
  title: string;
  caption: string;
  svg: string;
}

export interface GeneratedFile {
  name: string;
  mime: string;
  content: string;
}

export interface ArtifactBundle {
  descriptor: RunDescriptor;
  summary: MvpSummary | IdentifiabilitySummary;
  reportMd: string;
  figures: SvgFigure[];
  files: GeneratedFile[];
  logs: string[];
  configMismatch: boolean;
}

export interface HealthPayload {
  status: 'ok';
  execution: ExecutionSlug;
  physics: PhysicsSlug;
  python: null;
  openfast: false;
  fast_farm: false;
  floris: false;
  mode: 'cpu';
  version: string;
  features_available?: string[];
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    hint: string;
  };
}
