export type FeatureTier = 'Tier 1' | 'Tier 2' | 'Hybrid';
export type FeatureStatus = 'implemented' | 'skeleton' | 'planned';
export type ExecutionTarget = 'python' | 'node';

export interface FeatureSpec {
  id: string;
  name: string;
  group: number;
  phase: number;
  tier: FeatureTier;
  status: FeatureStatus;
  executable_in: ExecutionTarget[];
  accept_tests_present: boolean;
  modulePath: string;
  cliEntrypoint: string;
  inputs: string[];
  outputs: string[];
  /** Must be Tier 1/Hybrid and satisfied before execution; DAG refuses if unmet. */
  needs_algorithm: string[];
  /** May be Tier 2 and unmet; triggers structured "synthetic-fixtures-only" mode instead of refusal. */
  needs_realdata: string[];
  accept_test_ids: string[];
  effort_days: number;
  gate_id?: 'G1' | 'G2' | 'G3' | 'G4' | 'G5';
  honest_limit: string;
  status_note?: string;
}

/**
 * Single Source of Truth (C1 / N-2) for F01–F42 (with F24a/b and F25a/b splits => 44 entries).
 * Both the TypeScript API/UI and the generated Python `src/wakesar/registry.py` are produced
 * directly from this array and checked at build time for exact equality.
 */
export const FEATURE_REGISTRY: readonly FeatureSpec[] = [
  // Group 1 — Real data ingestion & preprocessing
  {
    id: 'F01',
    name: 'Sentinel-1 scene discovery & G1 count',
    group: 1,
    phase: 1,
    tier: 'Hybrid',
    status: 'implemented',
    executable_in: ['python', 'node'],
    accept_tests_present: true,
    modulePath: 'src/wakesar/ingest/sentinel1_discovery.py',
    cliEntrypoint: 'python -m wakesar run F01 --dry-run',
    inputs: ['farm_polygon', 'date_window'],
    outputs: ['data/manifests/sentinel1_candidates.json'],
    needs_algorithm: [],
    needs_realdata: [],
    accept_test_ids: ['test_F01_discovery_dryrun'],
    effort_days: 2,
    gate_id: 'G1',
    honest_limit: 'Candidate count only; does not prove cloud/front-free usability or hub-height wind.',
    status_note: '--dry-run runs offline stdlib; live CDSE/ASF query is Tier 2.',
  },
  {
    id: 'F02',
    name: 'Scene download, crop & content-addressed cache',
    group: 1,
    phase: 2,
    tier: 'Tier 2',
    status: 'skeleton',
    executable_in: ['python'],
    accept_tests_present: true,
    modulePath: 'src/wakesar/ingest/cdse_era5.py',
    cliEntrypoint: 'python -m wakesar run F02',
    inputs: ['sentinel1_candidates'],
    outputs: ['data/cache/{sha256[:12]}/'],
    needs_algorithm: ['F01'],
    needs_realdata: ['F01'],
    accept_test_ids: ['test_F02_cache_contract'],
    effort_days: 3,
    honest_limit: 'Strict Tier 2 skeleton (NotImplementedError); only cache contract is verified offline.',
  },
  {
    id: 'F03',
    name: 'SAR preprocessing chain (sigma0 analysis-ready tiles)',
    group: 1,
    phase: 2,
    tier: 'Tier 2',
    status: 'skeleton',
    executable_in: ['python'],
    accept_tests_present: true,
    modulePath: 'src/wakesar/ingest/sar_preprocess.py',
    cliEntrypoint: 'python -m wakesar run F03',
    inputs: ['raw_grd_scene'],
    outputs: ['sar_tile'],
    needs_algorithm: [],
    needs_realdata: ['F02'],
    accept_test_ids: ['test_F03_tile_schema_contract'],
    effort_days: 5,
    honest_limit: 'Strict Tier 2 skeleton (NotImplementedError); produces 10 m roughness-proxy sigma0, not hub wind.',
  },
  {
    id: 'F04',
    name: 'ERA5 retrieval & collocation',
    group: 1,
    phase: 1,
    tier: 'Hybrid',
    status: 'implemented',
    executable_in: ['python'],
    accept_tests_present: true,
    modulePath: 'src/wakesar/ingest/era5_collocate.py',
    cliEntrypoint: 'python -m wakesar run F04 --dry-run',
    inputs: ['sentinel1_candidates'],
    outputs: ['collocated_era5'],
    needs_algorithm: ['F01'],
    needs_realdata: ['F01'],
    accept_test_ids: ['test_F04_collocation_offsets'],
    effort_days: 3,
    honest_limit: 'Reanalysis grid context (~25–31 km); misses sub-grid offshore boundary-layer transients.',
    status_note: 'Pure-stdlib collocation core runs in Python CLI only; live cdsapi retrieval is Tier 2.',
  },
  {
    id: 'F05',
    name: 'Atmospheric stability classification (h/L, Ri fallback)',
    group: 1,
    phase: 1,
    tier: 'Tier 1',
    status: 'implemented',
    executable_in: ['python'],
    accept_tests_present: true,
    modulePath: 'src/wakesar/stability/classify.py',
    cliEntrypoint: 'python -m wakesar run F05 --dry-run',
    inputs: ['collocated_era5'],
    outputs: ['stability'],
    needs_algorithm: ['F04'],
    needs_realdata: [],
    accept_test_ids: ['test_F05_stability_and_sensitivity'],
    effort_days: 3,
    gate_id: 'G2',
    honest_limit: 'Declared convention for class edges; does not establish causality of sign flip alone.',
  },
  {
    id: 'F06',
    name: 'SCADA ingestion & cleaning (Princess Amalia)',
    group: 1,
    phase: 2,
    tier: 'Hybrid',
    status: 'implemented',
    executable_in: ['python'],
    accept_tests_present: true,
    modulePath: 'src/wakesar/ingest/scada_amalia.py',
    cliEntrypoint: 'python -m wakesar run F06 --dry-run',
    inputs: ['tno_scada_csvs'],
    outputs: ['scada_10min'],
    needs_algorithm: [],
    needs_realdata: [],
    accept_test_ids: ['test_F06_scada_cleaning_rules'],
    effort_days: 4,
    honest_limit: 'Normal operation only (no yaw trial, no met mast, no OEM curve); cannot validate yaw.',
    status_note: 'Pure-stdlib cleaning core handles all 8 artefact classes with per-class counts; TNO CSV download is Tier 2.',
  },
  {
    id: 'F07',
    name: 'Nacelle heading calibration to true north',
    group: 1,
    phase: 2,
    tier: 'Hybrid',
    status: 'implemented',
    executable_in: ['python'],
    accept_tests_present: true,
    modulePath: 'src/wakesar/ingest/heading_cal.py',
    cliEntrypoint: 'python -m wakesar run F07 --dry-run',
    inputs: ['scada_10min'],
    outputs: ['heading_offsets'],
    needs_algorithm: ['F06'],
    needs_realdata: ['F06'],
    accept_test_ids: ['test_F07_heading_bias_recovery'],
    effort_days: 3,
    honest_limit: 'Estimates static direction bias only; cannot remove time-varying veer or shear.',
  },
  {
    id: 'F08',
    name: 'SAR–SCADA time matching with advection lag',
    group: 1,
    phase: 2,
    tier: 'Tier 1',
    status: 'implemented',
    executable_in: ['python'],
    accept_tests_present: true,
    modulePath: 'src/wakesar/ingest/advection_match.py',
    cliEntrypoint: 'python -m wakesar run F08 --dry-run',
    inputs: ['sar_tile', 'scada_10min', 'heading_offsets'],
    outputs: ['sar_scada_matches'],
    needs_algorithm: ['F06', 'F07'],
    needs_realdata: ['F03'],
    accept_test_ids: ['test_F08_advection_match'],
    effort_days: 3,
    gate_id: 'G3',
    honest_limit: 'Quasi-stationary advection proxy (t - x/U, no DTW); cannot prove wake-steering response.',
    status_note: 'Runs on synthetic fixtures when F03 real SAR tiles are unmet.',
  },
  {
    id: 'F09',
    name: 'Open SAR wake labels ingestion (SAR_WAKE)',
    group: 1,
    phase: 2,
    tier: 'Tier 2',
    status: 'skeleton',
    executable_in: ['python'],
    accept_tests_present: true,
    modulePath: 'src/wakesar/ingest/sar_wake_labels.py',
    cliEntrypoint: 'python -m wakesar run F09',
    inputs: ['sar_tile'],
    outputs: ['wake_labels'],
    needs_algorithm: [],
    needs_realdata: ['F03'],
    accept_test_ids: ['test_F09_label_alignment_contract'],
    effort_days: 2,
    honest_limit: 'Strict Tier 2 skeleton (NotImplementedError); 500 m region-growing masks carry algorithm bias.',
  },
  {
    id: 'F10',
    name: 'Arm B dataset ingestion (SMARTEOLE, HoT, Campagnolo)',
    group: 1,
    phase: 2,
    tier: 'Tier 2',
    status: 'skeleton',
    executable_in: ['python'],
    accept_tests_present: true,
    modulePath: 'src/wakesar/ingest/arm_b.py',
    cliEntrypoint: 'python -m wakesar run F10',
    inputs: ['arm_b_archives'],
    outputs: ['arm_b_frames'],
    needs_algorithm: [],
    needs_realdata: [],
    accept_test_ids: ['test_F10_arm_b_schema_contract'],
    effort_days: 5,
    honest_limit: 'Strict Tier 2 skeleton (NotImplementedError); onshore/tunnel yaw & loads only, never merges with Arm A.',
  },
  {
    id: 'F11',
    name: 'Data cards & licence registry (D01–D10)',
    group: 1,
    phase: 2,
    tier: 'Tier 1',
    status: 'implemented',
    executable_in: ['python'],
    accept_tests_present: true,
    modulePath: 'src/wakesar/data_cards_guard.py',
    cliEntrypoint: 'python -m wakesar run F11',
    inputs: ['dataset_registry'],
    outputs: ['data_cards/README.md', 'data_cards/D01..D10.md'],
    needs_algorithm: [],
    needs_realdata: [],
    accept_test_ids: ['test_F11_loader_has_card'],
    effort_days: 2,
    honest_limit: 'Tracks provenance and [VERIFY] items; does not verify upstream link permanence.',
    status_note: 'Build-time guard fails if any loader in src/wakesar/ingest/ lacks a valid D01–D10 data card.',
  },

  // Group 2 — Real physics & observation operator
  {
    id: 'F12',
    name: 'Real CMOD5.N geophysical model function',
    group: 2,
    phase: 3,
    tier: 'Tier 2',
    status: 'skeleton',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/cmod/cmod5n.py',
    cliEntrypoint: 'python -m wakesar run F12',
    inputs: ['u10', 'incidence_angle', 'azimuth_look'],
    outputs: ['sigma0_vv'],
    needs_algorithm: [],
    needs_realdata: ['F03'],
    accept_test_ids: ['test_T1b_real_cmod5n_reference'],
    effort_days: 3,
    honest_limit: 'Strict Tier 2 skeleton (no invented coefficients); maps sigma0 to 10 m neutral wind only.',
  },
  {
    id: 'F13',
    name: 'Stability-dependent surface response with TKE mixing',
    group: 2,
    phase: 3,
    tier: 'Hybrid',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/operator/toy.py',
    cliEntrypoint: 'python -m wakesar run F13 --dry-run',
    inputs: ['stability', 'theta'],
    outputs: ['u10_delta_sigma0'],
    needs_algorithm: ['F05'],
    needs_realdata: ['F12'],
    accept_test_ids: ['test_T2a_sign_flip', 'test_T2b_tke_off_classification'],
    effort_days: 4,
    honest_limit: 'Structural (c_tke - coupling) difference only; individual knobs remain non-identifiable.',
  },
  {
    id: 'F14',
    name: 'Full forward observation operator H(theta)',
    group: 2,
    phase: 3,
    tier: 'Hybrid',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/operator/toy.py',
    cliEntrypoint: 'python -m wakesar run F14 --dry-run',
    inputs: ['theta', 'stability'],
    outputs: ['wake_obs'],
    needs_algorithm: ['F13'],
    needs_realdata: ['F12', 'F15'],
    accept_test_ids: ['test_T1a_worked_example'],
    effort_days: 5,
    honest_limit: 'Toy log-law until F12+F15 land; cannot replace LES or physical measurements.',
  },
  {
    id: 'F15',
    name: 'Real FLORIS coupling (Gauss/GCH)',
    group: 2,
    phase: 3,
    tier: 'Tier 2',
    status: 'skeleton',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/wake/floris_adapter.py',
    cliEntrypoint: 'python -m wakesar run F15',
    inputs: ['farm_layout', 'theta'],
    outputs: ['hub_velocity_field'],
    needs_algorithm: [],
    needs_realdata: [],
    accept_test_ids: ['test_T8_floris_coupling'],
    effort_days: 4,
    honest_limit: 'Engineering steady wake model; never used to generate SAR segmentation labels (R6).',
  },

  // Group 3 — Inference, identifiability & uncertainty
  {
    id: 'F16',
    name: 'Physics-regularized wake segmentation (R1–R4)',
    group: 3,
    phase: 4,
    tier: 'Tier 2',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/segmentation/model.py',
    cliEntrypoint: 'python -m wakesar run F16',
    inputs: ['sar_tile', 'wake_labels'],
    outputs: ['wake_obs'],
    needs_algorithm: [],
    needs_realdata: ['F09'],
    accept_test_ids: ['test_T8_floris_coupling'],
    effort_days: 8,
    honest_limit: 'Regularized segmentation (not a 3D Navier-Stokes PINN); IoU proves no wind accuracy.',
  },
  {
    id: 'F17',
    name: 'Inverse calibration in sigma0 space',
    group: 3,
    phase: 4,
    tier: 'Tier 2',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/inference/invert.py',
    cliEntrypoint: 'python -m wakesar run F17',
    inputs: ['wake_obs', 'sar_tile'],
    outputs: ['theta_post'],
    needs_algorithm: ['F14'],
    needs_realdata: ['F14', 'F16'],
    accept_test_ids: ['test_T8_floris_coupling'],
    effort_days: 6,
    gate_id: 'G5',
    honest_limit: 'Residual reduction in sigma0 space does not by itself prove hub-height wind recovery.',
  },
  {
    id: 'F18',
    name: 'Identifiability / observability engine',
    group: 3,
    phase: 4,
    tier: 'Hybrid',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/identifiability/svd_check.py',
    cliEntrypoint: 'python -m wakesar run F18 --dry-run',
    inputs: ['theta_post', 'stability'],
    outputs: ['class_diagnostics', 'derived_combination', 'identifiability_row'],
    needs_algorithm: ['F14'],
    needs_realdata: ['F17'],
    accept_test_ids: [
      'test_T2c_reparameterisation_d_surf',
      'test_T2d_pixel_grid_invariance',
      'test_T2e_physical_conversion',
      'test_T2f_dof_guard',
      'test_T6b_waterbed_partner_required',
      'test_T6c_json_roundtrip_kappa_inf',
      'test_T6d_rel_width_floor',
    ],
    effort_days: 5,
    honest_limit: 'Linear local SVD (TS) + stdlib structural checks (Py); cannot rule out non-local optima.',
  },
  {
    id: 'F19',
    name: 'Two-arm validation harness (time-blocked splits)',
    group: 3,
    phase: 4,
    tier: 'Tier 1',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/validation/harness.py',
    cliEntrypoint: 'python -m wakesar run F19 --dry-run',
    inputs: ['scada_10min', 'sar_scada_matches', 'theta_post'],
    outputs: ['validation_matrix'],
    needs_algorithm: ['F06', 'F08', 'F18'],
    needs_realdata: ['F17'],
    accept_test_ids: ['test_F19_no_random_shuffle'],
    effort_days: 5,
    honest_limit: 'Evaluates Arm A and Arm B separately; cannot prove co-located SAR-to-steering gain.',
  },
  {
    id: 'F20',
    name: 'Conformal uncertainty with block calibration',
    group: 3,
    phase: 4,
    tier: 'Hybrid',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/uncertainty/conformal.py',
    cliEntrypoint: 'python -m wakesar run F20 --dry-run',
    inputs: ['class_diagnostics', 'validation_matrix'],
    outputs: ['conformal_intervals'],
    needs_algorithm: ['F18', 'F19'],
    needs_realdata: ['F19'],
    accept_test_ids: ['test_T5_conformal_coverage'],
    effort_days: 5,
    honest_limit: 'Coverage depends on approximate exchangeability; does not guarantee energy gain.',
  },

  // Group 4 — Decision layer & loads (C-C split: F24a/F24b, F25a/F25b)
  {
    id: 'F21',
    name: 'Fatigue-constrained yaw optimisation',
    group: 4,
    phase: 5,
    tier: 'Tier 1',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/decision/yaw_opt.py',
    cliEntrypoint: 'python -m wakesar run F21 --dry-run',
    inputs: ['identifiability_row', 'conformal_intervals', 'del_table'],
    outputs: ['yaw_policy'],
    needs_algorithm: ['F18', 'F20', 'F24a', 'F25a'],
    needs_realdata: [],
    accept_test_ids: ['test_F21_del_budget_and_abstain'],
    effort_days: 6,
    honest_limit: 'DEL budget enforced against synthetic load proxy until F24b/F25b land; never commands turbines.',
  },
  {
    id: 'F22',
    name: 'Wind-direction bias robustness test (+/-2 deg, +/-5 deg)',
    group: 4,
    phase: 5,
    tier: 'Tier 1',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/decision/bias_robustness.py',
    cliEntrypoint: 'python -m wakesar run F22 --dry-run',
    inputs: ['yaw_policy', 'heading_offsets'],
    outputs: ['robustness_table'],
    needs_algorithm: ['F21'],
    needs_realdata: [],
    accept_test_ids: ['test_F22_bias_sign_reversal'],
    effort_days: 2,
    honest_limit: 'Static bias sensitivity only; excludes dynamic gusts and sensor drift.',
  },
  {
    id: 'F23',
    name: 'FAST.Farm + OpenFAST load campaign (IEA 15 MW)',
    group: 4,
    phase: 5,
    tier: 'Tier 2',
    status: 'skeleton',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/loads/openfast_driver.py',
    cliEntrypoint: 'python -m wakesar run F23',
    inputs: ['yaw_policy', 'hub_velocity_field'],
    outputs: ['load_case'],
    needs_algorithm: ['F21'],
    needs_realdata: ['F15'],
    accept_test_ids: ['test_T9_T11_openfast_loads'],
    effort_days: 8,
    honest_limit: 'Reference turbine simulation (not site-specific); OpenFAST is single-turbine only (R7).',
  },
  {
    id: 'F24a',
    name: 'Rainflow DEL on analytic & synthetic proxy signals',
    group: 4,
    phase: 5,
    tier: 'Tier 1',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/loads/rainflow_proxy.py',
    cliEntrypoint: 'python -m wakesar run F24a --dry-run',
    inputs: ['synthetic_stress_series'],
    outputs: ['del_table'],
    needs_algorithm: [],
    needs_realdata: [],
    accept_test_ids: ['test_T4_rainflow_del_analytic'],
    effort_days: 2,
    honest_limit: 'Analytic/synthetic load proxy only — not real OpenFAST channels or component life.',
  },
  {
    id: 'F24b',
    name: 'Rainflow DEL on real OpenFAST channels',
    group: 4,
    phase: 5,
    tier: 'Tier 2',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/loads/openfast_driver.py',
    cliEntrypoint: 'python -m wakesar run F24b',
    inputs: ['load_case'],
    outputs: ['del_table'],
    needs_algorithm: ['F24a'],
    needs_realdata: ['F23'],
    accept_test_ids: ['test_T9_T11_openfast_loads'],
    effort_days: 1,
    honest_limit: 'Equivalent fatigue load index on simulated reference channels; not field certification.',
  },
  {
    id: 'F25a',
    name: 'Load surrogate interface & synthetic proxy trainer',
    group: 4,
    phase: 5,
    tier: 'Tier 1',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/loads/surrogate_proxy.py',
    cliEntrypoint: 'python -m wakesar run F25a --dry-run',
    inputs: ['del_table'],
    outputs: ['synthetic_load_surrogate'],
    needs_algorithm: ['F24a'],
    needs_realdata: [],
    accept_test_ids: ['test_F25a_synthetic_proxy_label'],
    effort_days: 3,
    honest_limit: 'Synthetic load proxy — not a validated fatigue load.',
  },
  {
    id: 'F25b',
    name: 'Load surrogate validation on Campagnolo tunnel data',
    group: 4,
    phase: 5,
    tier: 'Tier 2',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/loads/surrogate_tunnel.py',
    cliEntrypoint: 'python -m wakesar run F25b',
    inputs: ['load_case', 'arm_b_frames'],
    outputs: ['validated_surrogate'],
    needs_algorithm: ['F25a'],
    needs_realdata: ['F10', 'F23'],
    accept_test_ids: ['test_T9_T11_openfast_loads'],
    effort_days: 3,
    honest_limit: 'Scale-model wind-tunnel consistency only; cannot prove full-scale structural reliability.',
  },

  // Group 5 — Validation without intervention
  {
    id: 'F26',
    name: 'Offline policy evaluation on Arm B toggles',
    group: 5,
    phase: 6,
    tier: 'Tier 1',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/eval/ope.py',
    cliEntrypoint: 'python -m wakesar run F26 --dry-run',
    inputs: ['yaw_policy', 'arm_b_frames'],
    outputs: ['ope_result'],
    needs_algorithm: ['F21'],
    needs_realdata: ['F10'],
    accept_test_ids: ['test_F26_ope_refuses_amalia'],
    effort_days: 5,
    honest_limit: 'Validates logged policy on HoT/SMARTEOLE only; refused on Amalia (no overlap); not SAR gain.',
  },
  {
    id: 'F27',
    name: 'Natural-experiment yaw response (confounded)',
    group: 5,
    phase: 6,
    tier: 'Tier 1',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/eval/natural_yaw.py',
    cliEntrypoint: 'python -m wakesar run F27 --dry-run',
    inputs: ['scada_10min', 'heading_offsets'],
    outputs: ['natural_yaw_curve'],
    needs_algorithm: ['F06', 'F07'],
    needs_realdata: ['F06'],
    accept_test_ids: ['test_F27_confounded_warning'],
    effort_days: 3,
    honest_limit: 'Observational and confounded (controller, shear, TI); NOT causal.',
  },
  {
    id: 'F28',
    name: 'Cross-farm transfer test (leave-one-farm-out)',
    group: 5,
    phase: 6,
    tier: 'Hybrid',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/eval/transfer.py',
    cliEntrypoint: 'python -m wakesar run F28 --dry-run',
    inputs: ['validation_matrix', 'theta_post'],
    outputs: ['transfer_matrix'],
    needs_algorithm: ['F19'],
    needs_realdata: ['F17'],
    accept_test_ids: ['test_F28_transfer_matrix'],
    effort_days: 3,
    honest_limit: 'Measures out-of-farm generalisation limits; does not prove causal efficacy.',
  },
  {
    id: 'F29',
    name: 'Ablation & sensitivity suite (ablations.md)',
    group: 5,
    phase: 6,
    tier: 'Hybrid',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/eval/ablations.py',
    cliEntrypoint: 'python -m wakesar run F29 --dry-run',
    inputs: ['class_diagnostics', 'conformal_intervals', 'yaw_policy'],
    outputs: ['ablations.md'],
    needs_algorithm: ['F18', 'F19', 'F20', 'F21'],
    needs_realdata: ['F16', 'F17'],
    accept_test_ids: ['test_F29_ablations_runner'],
    effort_days: 5,
    honest_limit: 'Compares internal variants under chosen seeds; not an external field validation.',
  },
  {
    id: 'F30',
    name: 'Binding data gates G1–G5 & pivot path',
    group: 5,
    phase: 1,
    tier: 'Tier 1',
    status: 'implemented',
    executable_in: ['python', 'node'],
    accept_tests_present: true,
    modulePath: 'src/wakesar/gates.py',
    cliEntrypoint: 'python -m wakesar run gate-check',
    inputs: ['sentinel1_candidates', 'stability', 'sar_scada_matches', 'theta_post'],
    outputs: ['gate_result'],
    needs_algorithm: ['F01', 'F05'],
    needs_realdata: ['F08', 'F17'],
    accept_test_ids: ['test_F30_gates_and_g4_pivot'],
    effort_days: 2,
    honest_limit: 'Reports PASS/FAIL/NOT-YET-MEASURABLE honestly; cannot rescue missing open data.',
    status_note: 'Always executes; --pivot-test runs in Python CLI only (HTTP 501 PYTHON_REQUIRED on Node).',
  },

  // Group 6 — Reproducibility, provenance & hygiene
  {
    id: 'F31',
    name: 'Environment probe & zero-install stdlib setup',
    group: 6,
    phase: 1,
    tier: 'Tier 1',
    status: 'implemented',
    executable_in: ['python'],
    accept_tests_present: true,
    modulePath: 'scripts/check_env.py',
    cliEntrypoint: 'python scripts/check_env.py',
    inputs: [],
    outputs: ['env_table'],
    needs_algorithm: [],
    needs_realdata: [],
    accept_test_ids: ['test_pyproject_and_check_env_imports', 'test_zero_third_party_imports'],
    effort_days: 2,
    honest_limit: 'Confirms local Python/tool presence only; does not validate external credentials.',
  },
  {
    id: 'F32',
    name: 'Provenance manifest & config hashing',
    group: 6,
    phase: 7,
    tier: 'Tier 1',
    status: 'implemented',
    executable_in: ['python', 'node'],
    accept_tests_present: true,
    modulePath: 'src/engine/artifacts.ts',
    cliEntrypoint: 'python scripts/run_mvp.py',
    inputs: ['configs/default.yaml'],
    outputs: ['provenance_manifest'],
    needs_algorithm: [],
    needs_realdata: [],
    accept_test_ids: ['test_T14b_fixture_and_prng_only'],
    effort_days: 2,
    honest_limit: 'Guarantees internal traceability; does not guarantee external data immutability.',
  },
  {
    id: 'F33',
    name: 'Single-source Python repo export with honest tiers',
    group: 6,
    phase: 7,
    tier: 'Tier 1',
    status: 'implemented',
    executable_in: ['python', 'node'],
    accept_tests_present: true,
    modulePath: 'src/repo/pythonRepo.ts',
    cliEntrypoint: 'npm run build',
    inputs: ['src/engine/registry.ts'],
    outputs: ['wakesar-repo.zip', 'STATUS.md'],
    needs_algorithm: ['F31'],
    needs_realdata: [],
    accept_test_ids: ['test_T13P_prng_determinism'],
    effort_days: 3,
    honest_limit: 'Prevents doc/test drift; cannot prove unrun Tier 2 modules work on external machines.',
  },
  {
    id: 'F34',
    name: 'Embedded-Python escape audit (T12)',
    group: 6,
    phase: 1,
    tier: 'Tier 1',
    status: 'implemented',
    executable_in: ['python'],
    accept_tests_present: true,
    modulePath: 'scripts/run_mvp.py',
    cliEntrypoint: 'python scripts/run_mvp.py',
    inputs: ['src/repo/pythonRepo.ts'],
    outputs: ['report.md', 'summary.json', 'manifest.json'],
    needs_algorithm: ['F33'],
    needs_realdata: [],
    accept_test_ids: ['test_T12_run_mvp_smoke'],
    effort_days: 1,
    honest_limit: 'Guards generated Python syntax & newlines; not a substitute for full CI.',
    status_note: 'Pulled forward to Phase 1 (C-B).',
  },
  {
    id: 'F35',
    name: 'CI & nightly slow job definitions',
    group: 6,
    phase: 7,
    tier: 'Tier 1',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: '.github/workflows/ci.yml',
    cliEntrypoint: 'npm run lint && npm run test:web',
    inputs: ['pyproject.toml', 'package.json'],
    outputs: ['ci_workflow'],
    needs_algorithm: ['F31', 'F33'],
    needs_realdata: [],
    accept_test_ids: ['test_F35_ci_workflow_valid'],
    effort_days: 2,
    honest_limit: 'Workflow runs externally on GitHub Actions; unexecuted inside this container.',
  },
  {
    id: 'F36',
    name: 'Resource budget & 30-run retention accounting',
    group: 6,
    phase: 7,
    tier: 'Tier 1',
    status: 'planned',
    executable_in: ['node'],
    accept_tests_present: false,
    modulePath: 'server.ts',
    cliEntrypoint: 'npm run start',
    inputs: ['out/runs/'],
    outputs: ['disk_budget_table'],
    needs_algorithm: [],
    needs_realdata: ['F02', 'F23'],
    accept_test_ids: ['test_F36_retention_35_to_30'],
    effort_days: 1,
    honest_limit: 'Estimates disk usage & caps run dirs; does not manage external cloud storage.',
  },

  // Group 7 — Workbench, communication & claims discipline
  {
    id: 'F37',
    name: 'High-quality sigma0 render (display-only)',
    group: 7,
    phase: 8,
    tier: 'Tier 1',
    status: 'planned',
    executable_in: ['node'],
    accept_tests_present: false,
    modulePath: 'src/components/Sigma0Canvas.tsx',
    cliEntrypoint: 'npm run dev',
    inputs: ['sigma0_field'],
    outputs: ['canvas_render'],
    needs_algorithm: [],
    needs_realdata: [],
    accept_test_ids: ['test_F37_render_invariance'],
    effort_days: 3,
    honest_limit: 'Display-only visualization aid; exaggeration/palette never enters any statistic.',
    status_note: 'Absolute view = quiet greyscale (#232729->#e8e3d9); delta view = muted brick->paper->slate + gamma speckle + x1/x3/x8.',
  },
  {
    id: 'F38',
    name: 'Plain/Expert mode & 4-station guided explainer',
    group: 7,
    phase: 8,
    tier: 'Tier 1',
    status: 'planned',
    executable_in: ['node'],
    accept_tests_present: false,
    modulePath: 'src/components/ResearchPackTab.tsx',
    cliEntrypoint: 'npm run dev',
    inputs: ['class_diagnostics'],
    outputs: ['guided_ui'],
    needs_algorithm: ['F37'],
    needs_realdata: [],
    accept_test_ids: ['test_F38_plain_expert_parity'],
    effort_days: 4,
    honest_limit: 'Presentation layer only; identical underlying numbers in both modes.',
  },
  {
    id: 'F39',
    name: 'Research pack completion (schedules, Q&A, claims)',
    group: 7,
    phase: 8,
    tier: 'Tier 1',
    status: 'planned',
    executable_in: ['node'],
    accept_tests_present: false,
    modulePath: 'src/components/ResearchPackTab.tsx',
    cliEntrypoint: 'npm run dev',
    inputs: ['configs/default.yaml'],
    outputs: ['research_pack_ui'],
    needs_algorithm: ['F19', 'F30', 'F32'],
    needs_realdata: [],
    accept_test_ids: ['test_F39_pack_completeness'],
    effort_days: 5,
    honest_limit: 'Documentation & jury Q&A only; external references marked [VERIFY] need human check.',
  },
  {
    id: 'F40',
    name: 'Claim calibration enforcement (build-time lint)',
    group: 7,
    phase: 8,
    tier: 'Tier 1',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/claims_lint.py',
    cliEntrypoint: 'python -m wakesar run F40',
    inputs: ['README.md', 'report.md'],
    outputs: ['claims_lint_report'],
    needs_algorithm: ['F39'],
    needs_realdata: [],
    accept_test_ids: ['test_F40_forbidden_claims_lint'],
    effort_days: 2,
    honest_limit: 'Catches listed forbidden strings; cannot replace human scientific peer review.',
  },
  {
    id: 'F41',
    name: 'Print-ready A4 HTML + plain LaTeX + SVG report bundle',
    group: 7,
    phase: 8,
    tier: 'Tier 1',
    status: 'planned',
    executable_in: ['python'],
    accept_tests_present: false,
    modulePath: 'src/wakesar/report/export_a4.py',
    cliEntrypoint: 'python -m wakesar run report',
    inputs: ['validation_matrix', 'ablations.md'],
    outputs: ['report_a4.html', 'report.tex', 'figures/*.svg'],
    needs_algorithm: ['F19', 'F29'],
    needs_realdata: [],
    accept_test_ids: ['test_F41_report_commands_complete'],
    effort_days: 4,
    honest_limit: 'Print-ready A4 HTML (browser Save as PDF) + .tex + SVG; no PDF generated inside this container.',
  },
  {
    id: 'F42',
    name: 'Troubleshooting & failure-path table',
    group: 7,
    phase: 8,
    tier: 'Tier 1',
    status: 'planned',
    executable_in: ['python', 'node'],
    accept_tests_present: false,
    modulePath: 'src/components/ResearchPackTab.tsx',
    cliEntrypoint: 'python -m wakesar run F42',
    inputs: ['gate_result'],
    outputs: ['troubleshooting_table'],
    needs_algorithm: ['F30', 'F39'],
    needs_realdata: [],
    accept_test_ids: ['test_F42_fallbacks_reachable'],
    effort_days: 2,
    honest_limit: 'Documents known failure modes & fallbacks; cannot prevent upstream portal outages.',
  },
];

export const TOTAL_EFFORT_DAYS = FEATURE_REGISTRY.reduce((sum, f) => sum + f.effort_days, 0);

/** Features explicitly dropped in the 12-week compressed track (N-1 honesty). */
export const COMPRESSED_12WK_DROP_LIST: ReadonlyArray<{ id: string; removed_claim: string }> = [
  { id: 'F09', removed_claim: 'SAR_WAKE benchmark label ingestion & IoU comparison' },
  { id: 'F16', removed_claim: 'Physics-regularized ML wake segmentation / IoU claims' },
  { id: 'F22', removed_claim: 'Wind-direction bias robustness table (±2° / ±5°)' },
  { id: 'F23', removed_claim: 'FAST.Farm + OpenFAST IEA 15 MW structural load campaign' },
  { id: 'F24b', removed_claim: 'Rainflow DEL computed on real OpenFAST channels' },
  { id: 'F25b', removed_claim: 'Wind-tunnel load surrogate validation (Campagnolo)' },
  { id: 'F26', removed_claim: 'Offline policy evaluation (OPE) on Arm B toggles' },
  { id: 'F27', removed_claim: 'Observational natural-experiment yaw response curve' },
  { id: 'F28', removed_claim: 'Cross-farm leave-one-farm-out transfer matrix' },
  { id: 'F29', removed_claim: 'Full multi-seed ablation suite (ablations.md)' },
  { id: 'F35', removed_claim: 'Automated GitHub Actions CI & nightly slow-job claim' },
  { id: 'F41', removed_claim: 'Print-ready A4 HTML / plain pdflatex bundle export' },
];

export function getFeatureById(id: string): FeatureSpec | undefined {
  return FEATURE_REGISTRY.find((f) => f.id.toLowerCase() === id.toLowerCase());
}

/** Generate canonical Python `src/wakesar/registry.py` from FEATURE_REGISTRY (N-2 single source). */
export function generateRegistryPy(): string {
  const pyJson = JSON.stringify(FEATURE_REGISTRY, null, 2);
  return `"""Single-source Off Shore feature registry (generated from src/engine/registry.ts).

Do NOT edit by hand — build-time check asserts exact parity for id, tier, status,
executable_in, accept_tests_present, needs_algorithm, needs_realdata, accept_test_ids.
"""
from __future__ import annotations
import json

FEATURES: list[dict] = json.loads(r'''${pyJson}''')

FEATURES_BY_ID: dict[str, dict] = {f["id"]: f for f in FEATURES}

def get_feature(feature_id: str) -> dict | None:
    key = feature_id.strip().upper()
    if key in FEATURES_BY_ID:
        return FEATURES_BY_ID[key]
    for fid, spec in FEATURES_BY_ID.items():
        if fid.upper() == key:
            return spec
    return None

def total_effort_days() -> int:
    return sum(int(f["effort_days"]) for f in FEATURES)
`;
}

/** Build-time drift assertion (N-2 / FIX B / FIX C): verify TS and generated Python registries match exactly. */
export function assertRegistriesIdentical(registryPyContent: string): void {
  const m = registryPyContent.match(/json\.loads\(r'''([\s\S]*?)'''\)/);
  if (!m) {
    throw new Error('registry.py missing embedded JSON payload.');
  }
  const pyList = JSON.parse(m[1]) as FeatureSpec[];
  if (pyList.length !== FEATURE_REGISTRY.length) {
    throw new Error(`Registry length mismatch: TS=${FEATURE_REGISTRY.length}, PY=${pyList.length}`);
  }
  for (let i = 0; i < FEATURE_REGISTRY.length; i++) {
    const a = FEATURE_REGISTRY[i];
    const b = pyList[i];
    const same =
      a.id === b.id &&
      a.tier === b.tier &&
      a.status === b.status &&
      a.accept_tests_present === b.accept_tests_present &&
      JSON.stringify(a.executable_in) === JSON.stringify(b.executable_in) &&
      JSON.stringify(a.needs_algorithm) === JSON.stringify(b.needs_algorithm) &&
      JSON.stringify(a.needs_realdata) === JSON.stringify(b.needs_realdata) &&
      JSON.stringify(a.accept_test_ids) === JSON.stringify(b.accept_test_ids);
    if (!same) {
      throw new Error(`Registry mismatch at index ${i} (${a.id} vs ${b.id}).`);
    }
  }
}

export const DEFAULT_SATISFIED_PHASE2: Set<string> = new Set([
  'F01',
  'F04',
  'F05',
  'F06',
  'F07',
  'F08',
  'F11',
  'F30',
  'F31',
  'F32',
  'F33',
  'F34',
]);

/** Evaluate DAG eligibility for a feature: refuse ONLY on unmet needs_algorithm; flag synthetic mode on unmet needs_realdata. */
export function evaluateFeatureEligibility(
  featureId: string,
  satisfiedIds: Set<string> = DEFAULT_SATISFIED_PHASE2
): {
  allowed: boolean;
  mode: 'real-data' | 'synthetic-fixtures-only';
  unmetAlgorithm: string[];
  unmetRealdata: string[];
  feature: FeatureSpec | null;
} {
  const feature = getFeatureById(featureId) ?? null;
  if (!feature) {
    return {
      allowed: false,
      mode: 'synthetic-fixtures-only',
      unmetAlgorithm: [],
      unmetRealdata: [],
      feature: null,
    };
  }
  const unmetAlgorithm = feature.needs_algorithm.filter((dep) => !satisfiedIds.has(dep));
  const unmetRealdata = feature.needs_realdata.filter((dep) => !satisfiedIds.has(dep));
  return {
    allowed: unmetAlgorithm.length === 0,
    mode: unmetRealdata.length > 0 ? 'synthetic-fixtures-only' : 'real-data',
    unmetAlgorithm,
    unmetRealdata,
    feature,
  };
}

/** Shared HTTP 501 / DAG decision helper used by both Express server.ts and run_web_tests.ts (FIX C). */
export function resolveApiFeatureExecution(
  featureId: string,
  opts?: { pivotTest?: boolean; satisfiedIds?: Set<string> }
):
  | { httpStatus: 404; error: { code: 'FEATURE_NOT_FOUND'; message: string; hint: string } }
  | { httpStatus: 422; error: { code: 'UNMET_NEEDS_ALGORITHM'; message: string; hint: string } }
  | { httpStatus: 501; error: { code: 'PYTHON_REQUIRED'; message: string; hint: string } }
  | { httpStatus: 200; elig: ReturnType<typeof evaluateFeatureEligibility> & { feature: FeatureSpec } } {
  const spec = getFeatureById(featureId);
  if (!spec) {
    return {
      httpStatus: 404,
      error: {
        code: 'FEATURE_NOT_FOUND',
        message: `Feature ${featureId} is not in FEATURE_REGISTRY.`,
        hint: 'Inspect GET /api/features for valid IDs (F01–F42, F24a/b, F25a/b).',
      },
    };
  }
  if (spec.id === 'F30' && opts?.pivotTest) {
    return {
      httpStatus: 501,
      error: {
        code: 'PYTHON_REQUIRED',
        message: 'F30 --pivot-test executes only in the Python engine in this container.',
        hint: 'python -m wakesar run F30 --pivot-test',
      },
    };
  }
  if (!spec.executable_in.includes('node')) {
    return {
      httpStatus: 501,
      error: {
        code: 'PYTHON_REQUIRED',
        message: `${spec.id} executes only in the Python engine in this container.`,
        hint: spec.cliEntrypoint,
      },
    };
  }
  const elig = evaluateFeatureEligibility(spec.id, opts?.satisfiedIds);
  if (!elig.allowed || !elig.feature) {
    return {
      httpStatus: 422,
      error: {
        code: 'UNMET_NEEDS_ALGORITHM',
        message: `Feature ${spec.id} refused: unmet needs_algorithm=[${elig.unmetAlgorithm.join(', ')}].`,
        hint: 'Satisfy upstream Tier 1/Hybrid algorithmic dependencies first.',
      },
    };
  }
  return { httpStatus: 200, elig: { ...elig, feature: elig.feature } };
}
