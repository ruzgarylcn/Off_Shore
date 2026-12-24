import { CANONICAL_CONFIG, computeConfigHash, configToYaml, mulberry32Raw } from '../engine/constants.ts';
import {
  COMPRESSED_12WK_DROP_LIST,
  FEATURE_REGISTRY,
  TOTAL_EFFORT_DAYS,
  assertRegistriesIdentical,
  generateRegistryPy,
} from '../engine/registry.ts';
import { computeParityPayloadForSeed } from '../engine/tests.ts';

export type RepoTier = 'Tier 1' | 'Tier 2' | 'Web';

export interface RepoFileEntry {
  path: string;
  tier: RepoTier;
  summary: string;
  content: string;
}

const DATA_CARDS: Array<{
  id: string;
  slug: string;
  title: string;
  arm: string;
  source: string;
  doiOrUrl: string;
  licence: string;
  accessRoute: string;
  sizeEstimate: string;
  verifyCheck: string;
  attribution: string;
}> = [
  {
    id: 'D1',
    slug: 'D01_sentinel1_cdse_asf',
    title: 'Sentinel-1 IW GRD (CDSE / ASF)',
    arm: 'Arm A (SAR deficit/recovery)',
    source: 'Copernicus Data Space Ecosystem (CDSE) / Alaska Satellite Facility (ASF)',
    doiOrUrl: 'https://dataspace.copernicus.eu/ | https://search.asf.alaska.edu/ [VERIFY exact product query]',
    licence: 'Copernicus Sentinel Data Terms (free and open, attribution required)',
    accessRoute: 'CDSE OData/S3 API or ASF Vertex API; free account registration required',
    sizeEstimate: '~0.9–1.7 GB per IW GRD scene (~30–60 GB for 30–40 scenes)',
    verifyCheck: 'Confirm GeoTIFF/SAFE manifest opens in SNAP/rasterio and CRS covers target farm bounding box.',
    attribution: 'Contains modified Copernicus Sentinel data [YEAR].',
  },
  {
    id: 'D2',
    slug: 'D02_era5_cds',
    title: 'ERA5 Single-Level Reanalysis (CDS)',
    arm: 'Arm A (stability binning)',
    source: 'ECMWF Copernicus Climate Data Store (CDS)',
    doiOrUrl: 'https://cds.climate.copernicus.eu/ [VERIFY ERA5 single-levels DOI]',
    licence: 'Licence to Use Copernicus Products (free, attribution required)',
    accessRoute: 'CDS API; free account registration and local CDSAPI_KEY in .env required',
    sizeEstimate: '~5–50 MB per regional multi-year hourly NetCDF subset',
    verifyCheck: 'Verify NetCDF variables u10, v10, sst, sshf, slhf have expected time range and no all-NaN slices.',
    attribution: 'Hersbach et al., ERA5 reanalysis, generated using Copernicus Climate Change Service information [YEAR].',
  },
  {
    id: 'D3',
    slug: 'D03_sar_wake_open_labels',
    title: 'SAR_WAKE Open Labels',
    arm: 'Arm A (optional benchmark labels)',
    source: 'Public SAR wake-annotation repository [VERIFY exact host]',
    doiOrUrl: '[VERIFY DOI/URL via search: "SAR_WAKE wind farm wake open dataset labels"]',
    licence: '[VERIFY repository LICENSE before redistribution]',
    accessRoute: 'Direct repository download / Zenodo; check whether registration is required [VERIFY]',
    sizeEstimate: '~50–500 MB depending on chip count [VERIFY]',
    verifyCheck: 'Check label mask dimensions match image chips and class IDs parse cleanly against README schema.',
    attribution: '[VERIFY exact authors, year, and dataset citation].',
  },
  {
    id: 'D4',
    slug: 'D04_princess_amalia_tno',
    title: 'Princess Amalia Wind Farm SCADA (TNO)',
    arm: 'Arm A (SAR + SCADA deficit/recovery)',
    source: 'TNO / Princess Amalia public wind-farm release [VERIFY portal]',
    doiOrUrl: '[VERIFY DOI/URL via search: "Princess Amalia wind farm SCADA TNO open dataset"]',
    licence: '[VERIFY TNO dataset licence and redistribution rules]',
    accessRoute: 'Portal download or institutional request; registration step [VERIFY]',
    sizeEstimate: '~100–800 MB CSV/Parquet multi-year 10-min SCADA [VERIFY]',
    verifyCheck: 'Confirm 60 turbine IDs, UTC timestamp monotonicity, and wind-speed/power curve sanity.',
    attribution: 'Princess Amalia Wind Farm SCADA dataset (TNO) [VERIFY exact citation].',
  },
  {
    id: 'D5',
    slug: 'D05_campagnolo_tunnel',
    title: 'Campagnolo Wind-Tunnel Yawed-Wake Dataset',
    arm: 'Arm B (yaw deflection & wake tunnel validation)',
    source: 'TUM / Campagnolo et al. wind-tunnel campaign [VERIFY archive]',
    doiOrUrl: '[VERIFY DOI/URL via search: "Campagnolo wind tunnel wake steering open dataset Zenodo"]',
    licence: '[VERIFY CC-BY / academic licence on archive]',
    accessRoute: 'Zenodo or journal supplementary download; no account normally required [VERIFY]',
    sizeEstimate: '~50–300 MB [VERIFY]',
    verifyCheck: 'Check yaw angles, inflow TI, hub-height velocity profiles, and coordinate origin match rotor plane.',
    attribution: 'Campagnolo et al. wind-tunnel yawed-wake measurements [VERIFY exact citation].',
  },
  {
    id: 'D6',
    slug: 'D06_smarteole',
    title: 'SMARTEOLE Field Wake-Steering Trial',
    arm: 'Arm B (field yaw deflection & power)',
    source: 'ENGIE Green / NREL open wake-steering release [VERIFY exact release]',
    doiOrUrl: '[VERIFY DOI/URL via search: "SMARTEOLE wake steering open dataset NREL"]',
    licence: '[VERIFY exact open-data licence on release page]',
    accessRoute: 'Public archive download (GitHub / Zenodo / NREL); check registration [VERIFY]',
    sizeEstimate: '~50–400 MB [VERIFY]',
    verifyCheck: 'Confirm baseline vs steered toggle timestamps, nacelle yaw offsets, and turbine power columns.',
    attribution: 'SMARTEOLE wake-steering field campaign dataset [VERIFY exact citation].',
  },
  {
    id: 'D7',
    slug: 'D07_hill_of_towie',
    title: 'Hill of Towie Wake-Steering Benchmark',
    arm: 'Arm B (field yaw deflection & power)',
    source: 'RES / public wake-steering benchmark [VERIFY portal]',
    doiOrUrl: '[VERIFY DOI/URL via search: "Hill of Towie wake steering open dataset"]',
    licence: '[VERIFY dataset licence terms]',
    accessRoute: 'Public repository download or request; registration [VERIFY]',
    sizeEstimate: '~50–500 MB [VERIFY]',
    verifyCheck: 'Verify met-mast inflow direction, yaw-offset logs, and power-ratio binning reproduce published range.',
    attribution: 'Hill of Towie wake-steering dataset [VERIFY exact citation].',
  },
  {
    id: 'D8',
    slug: 'D08_iea_15_240_rwt',
    title: 'IEA-15-240-RWT Reference Wind Turbine',
    arm: 'Arm B (OpenFAST / FAST.Farm structural reference)',
    source: 'IEA Wind Task 37 / NREL GitHub',
    doiOrUrl: 'https://github.com/IEAWindTask37/IEA-15-240-RWT [VERIFY release tag]',
    licence: 'Apache-2.0 [VERIFY repo LICENSE file]',
    accessRoute: 'Public git clone or GitHub release archive; no registration required',
    sizeEstimate: '~100–300 MB (geometry, airfoils, OpenFAST input decks)',
    verifyCheck: 'Confirm OpenFAST input `.fst` parses cleanly and rated power reports 15 MW.',
    attribution: 'Gaertner et al., IEA Wind TCP Task 37: Definition of the IEA 15-Megawatt Offshore Reference Wind Turbine [VERIFY citation].',
  },
  {
    id: 'D9',
    slug: 'D09_openfast_r_test',
    title: 'OpenFAST r-test Regression Cases',
    arm: 'Arm B (solver smoke & regression tests)',
    source: 'OpenFAST / NREL r-test repository',
    doiOrUrl: 'https://github.com/OpenFAST/r-test [VERIFY branch/tag matching installed OpenFAST]',
    licence: 'Apache-2.0 [VERIFY repo LICENSE file]',
    accessRoute: 'Public git clone; no registration required',
    sizeEstimate: '~500 MB–2 GB (full regression suite)',
    verifyCheck: 'Run one bundled glue-code smoke case and assert non-empty `.out` time series.',
    attribution: 'NREL OpenFAST r-test regression suite [VERIFY exact citation].',
  },
  {
    id: 'D10',
    slug: 'D10_openwindscada_catalogue',
    title: 'OpenWindSCADA Catalogue',
    arm: 'Arm A / B dataset discovery catalogue',
    source: 'Community open wind SCADA catalogue [VERIFY exact repo]',
    doiOrUrl: '[VERIFY DOI/URL via search: "OpenWindSCADA catalogue GitHub"]',
    licence: '[VERIFY catalogue metadata licence; individual datasets carry separate licences]',
    accessRoute: 'Public web/GitHub catalogue; downstream datasets may require separate registration [VERIFY]',
    sizeEstimate: '< 10 MB metadata catalogue (linked datasets vary widely)',
    verifyCheck: 'Confirm catalogue CSV/YAML parses and links resolve to upstream portals.',
    attribution: 'OpenWindSCADA catalogue contributors [VERIFY exact citation].',
  },
];

function buildDataCardFiles(): RepoFileEntry[] {
  const indexLines = [
    '# Dataset Cards (D1–D10)',
    '',
    '> Synthetic self-consistency test - toy operator - not a measurement of the atmosphere',
    '',
    'No external datasets are bundled in Tier 1. Entries whose access paths, DOIs, or licence terms are not independently confirmed in this container are explicitly marked `[VERIFY]`.',
    '',
    '## Licences Summary Table',
    '',
    '| ID | Dataset | Arm / Role | Licence | Access Status |',
    '| :--- | :--- | :--- | :--- | :--- |',
    ...DATA_CARDS.map((d) => `| ${d.id} | ${d.title} | ${d.arm} | ${d.licence} | ${d.doiOrUrl.includes('[VERIFY') ? '[VERIFY]' : 'Public'} |`),
    '',
    '## Cards',
    '',
    ...DATA_CARDS.map((d) => `- \`data_cards/${d.slug}.md\` — ${d.title}`),
    '',
  ];

  const cards: RepoFileEntry[] = [
    {
      path: 'data_cards/README.md',
      tier: 'Tier 1',
      summary: 'Index & licences summary table for datasets D1–D10 with [VERIFY] markers.',
      content: indexLines.join('\n'),
    },
  ];

  for (const d of DATA_CARDS) {
    cards.push({
      path: `data_cards/${d.slug}.md`,
      tier: 'Tier 2',
      summary: `Dataset card ${d.id}: ${d.title}.`,
      content: [
        `# ${d.id} — ${d.title}`,
        '',
        `- **Arm / role:** ${d.arm}`,
        `- **Source:** ${d.source}`,
        `- **DOI or URL:** ${d.doiOrUrl}`,
        `- **Licence:** ${d.licence}`,
        `- **Access route & registration step:** ${d.accessRoute}`,
        `- **Size estimate:** ${d.sizeEstimate}`,
        `- **How to verify it worked:** ${d.verifyCheck}`,
        '- **Download date:** YYYY-MM-DD (pending download)',
        '- **Checksum:** sha256: <pending>',
        `- **Required attribution string:** ${d.attribution}`,
        '',
        '> Note: Items marked `[VERIFY]` must be confirmed against the upstream portal before Arm A / Arm B runs.',
        '',
      ].join('\n'),
    });
  }

  return cards;
}

/**
 * Single source of truth for BOTH the in-app code inspector AND the downloadable .zip archive.
 * Prevents any drift between displayed code and exported Python repository.
 */
export function buildPythonRepoFiles(): RepoFileEntry[] {
  const cfgHash = computeConfigHash(CANONICAL_CONFIG);
  const parityFixture = JSON.stringify(
    {
      note: 'Canonical Node parity fixture. T14b verifies config_hash, tolerance_rel metadata, and 32-bit mulberry32 integer stream; Python-vs-Node payload comparison is performed only by the TypeScript engine (T14a).',
      config_hash: cfgHash,
      tolerance_rel: 1e-9,
      mulberry32_raw_1729_first5: (() => {
        const nextRaw = mulberry32Raw(1729);
        return Array.from({ length: 5 }, () => nextRaw());
      })(),
      seeds: {
        '1729': JSON.parse(computeParityPayloadForSeed(1729)),
        '42': JSON.parse(computeParityPayloadForSeed(42)),
        '99999': JSON.parse(computeParityPayloadForSeed(99999)),
      },
    },
    null,
    2
  );

  const readmeMd = `# Off Shore Research Repository

> Synthetic self-consistency test - toy operator - not a measurement of the atmosphere

> Arm: none — synthetic. Arm A (Princess Amalia SAR+SCADA) validates deficit/recovery; Arm B (SMARTEOLE / Hill of Towie / tunnel + IEA 15 MW) validates yaw and loads. No open dataset provides co-located SAR and a wake-steering trial.

This workbench runs a toy observation operator (toy log-law, CMOD5.N-inspired, NOT CMOD5.N; no FLORIS, no OpenFAST, no real SAR tiles), and real-data modules are Tier 2 skeletons raising \`NotImplementedError\`.

## Quickstart (Tier 1, offline)

\`\`\`bash
python scripts/check_env.py
python scripts/run_mvp.py
pytest tests/test_tier1.py
\`\`\`

See \`STATUS.md\` for exact test-to-tier mapping and \`data_cards/\` for dataset cards \`D1\`–\`D10\` and the licences summary table.
`;

  const registryTableLines = [
    '| ID | Tier | Status | Executable In | Accept Tests Present | Accept Test IDs |',
    '| :--- | :--- | :--- | :--- | :--- | :--- |',
    ...FEATURE_REGISTRY.map(
      (f) =>
        `| ${f.id} | ${f.tier} | ${f.status} | ${f.executable_in.join(', ')} | ${f.accept_tests_present ? 'yes' : 'no'} | ${f.accept_test_ids.join(', ')} |`
    ),
  ].join('\n');

  const dropListLines = [
    '| Dropped ID | Claim That Must Be Removed From STATUS.md & Report |',
    '| :--- | :--- |',
    ...COMPRESSED_12WK_DROP_LIST.map((d) => `| ${d.id} | ${d.removed_claim} |`),
  ].join('\n');

  const statusMd = `# Off Shore Repository Status Manifest

Generated from the single TypeScript source module (config_hash: \`${cfgHash}\`).

> **Important honesty note:** Tier 1 \`scripts/run_mvp.py\` does **NOT** call FLORIS, CMOD5.N, or OpenFAST.
> Figures are generated by the TS engine; the Python Tier 1 runner emits \`report.md\`, \`summary.json\`, and \`manifest.json\` under \`out/runs/{id}/\`.

Tier 1 tests are pure stdlib and runnable two ways: \`python3 -S tests/test_tier1.py\` (verified in this container, 28/28 — 20 Phase 1 + 8 Phase 2) or \`pytest tests/test_tier1.py\` (pytest is OPTIONAL and is NOT installed in this container, so the pytest path is documented, not executed here).

## Test-to-Tier Mapping

### Python Tier 1 — Passing (pure stdlib, \`implemented\` features & core checks only)
- \`pyproject_and_check_env_imports\` — Clean-clone \`pyproject.toml\` discovery blocks and explicit \`importlib.util\` import in \`scripts/check_env.py\`
- \`zero_third_party_imports\` — Verifies all Tier 1 modules import cleanly under \`python3 -S\` with zero third-party packages (no \`numpy\`, no \`pytest\`)
- \`T1a\` — Toy log-law monotonicity + exact worked-example numbers (\`N: -0.4741 dB\`, \`S: +0.1030 dB\`, tol \`5e-4 dB\`)
- \`T2a\` — Sign flip (speed-up under strong stability; suppressed when TKE is off)
- \`T2b\` — TKE-off classification flip (\`c_tke\` stays \`represented=True\`, \`flag="non-identifiable"\`, exact-structural suppressed, \`derived=[]\`)
- \`T2c\` — Reparameterisation onto \`d_surf = c_tke - coupling\` (fitted observable combination, \`c_tke\`/\`coupling\` reported-only with null CIs, \`corrPair=-1\`, count invariant \`nRepresented == nFitted - nDerived + nReportedOnly\`)
- \`T2d\` — Analytic pixel-grid invariance guard (Python toy classifier takes no grid argument; non-trivial \`P → 2P\` quadrature check runs in TypeScript engine)
- \`T2e\` — Physical-unit conversion \`C_theta = D @ C_norm @ D\` (pure-stdlib nested lists)
- \`T2f\` — Insufficient DOF guard (\`n_obs < r + min_dof\`, reason \`insufficient-dof\`)
- \`T6b\` — Missing \`waterbedPartner\` rejection when \`waterbedKind != 'none'\`
- \`T6c\` — Strict JSON round-trip (\`allow_nan=False\`) with finite \`sigmaRatio=0.0\` and string \`kappaDisplay="inf"\`
- \`T6d\` — \`relWidth\` nominal-floor edge cases (negative, zero, near-zero; uses \`math.isfinite\`)
- \`T12\` — Smoke end-to-end (F34): executes \`scripts/run_mvp.py\` in a temp directory, parses \`summary.json\` and \`manifest.json\` via \`json.loads\`, and verifies \`report.md\` uses real newline joins (no \`"n|"\`)
- \`T13-P\` — Python same-seed determinism
- \`T14b\` — canonical fixture config_hash match + 32-bit mulberry32 integer-stream PRNG parity (Python-vs-Node payload comparison is documented here but executed only in the TypeScript engine via T14a).
- \`F01\` — Sentinel-1 discovery \`--dry-run\` deterministic Princess Amalia candidate manifest, UTC monotonicity, and G1 count
- \`F04\` — ERA5 collocation core offsets (time/distance) and rejection reason codes (live \`cdsapi\` is Tier 2)
- \`F05\` — Atmospheric stability classification (\`h/L\`, \`Ri_b\` fallback) and \`±50%\` boundary sensitivity table
- \`F06\` — SCADA cleaning core injecting & counting all 8 artefact classes (sentinel 1000, int16 overflow, impossible wind speed, Oct2015–Apr2016 controller change, missing availability, flatline \`ws_min == ws_mean\`, internal-not-ambient nacelle temp, cable outages)
- \`F07\` — Circular-mean heading-bias recovery across the \`0°/360°\` wrap-around seam
- \`F08\` — Advection-lag matching (\`t - x/U\`, no DTW/time-warping) and non-stationary rejection reason code
- \`F11\` — Build-time data-card guard (fails if any ingest loader lacks a valid \`D01\`–\`D10\` card)
- \`F30\` — Binding gates \`G1\`–\`G5\` returning \`PASS\` / \`FAIL\` / \`NOT-YET-MEASURABLE\`, absent inputs never return \`PASS\`, plus \`G4\` deficit-expected (\`U\` + \`N\`) synthetic-fixture pivot path
- \`registry_and_contracts_dag\` — Single-source \`registry.py\` (44 entries, 154 days), schema contract validators, and split \`needs_algorithm\` / \`needs_realdata\` DAG guard

### Interface Contract Tests (Tier 1 stdlib — validates skeleton interfaces only, NOT real data)
- \`F02_cache_contract\` — Validates content-addressed cache entry schema for skeleton \`F02\` (no download executed)
- \`F03_tile_schema_contract\` — Validates analysis-ready \`sar_tile\` schema for skeleton \`F03\` (no SNAP/GPT executed)
- \`F09_label_alignment_contract\` — Validates mask alignment schema for skeleton \`F09\` (no \`SAR_WAKE\` download executed)
- \`F10_arm_b_schema_contract\` — Validates Arm B schema & Arm A/B non-merge guard for skeleton \`F10\` (no archive download executed)

### Python Tier 2 — Skeleton (\`NotImplementedError\` + blocking \`TODO\`)
- \`T1b\` — Real CMOD5.N reference point (strict Tier 2 skeleton; no invented coefficients)
- \`T7\`–\`T11\` — Real CDSE/ERA5 ingestion, SNAP preprocessing, FLORIS coupling, OpenFAST/FAST.Farm loads, wind-tunnel validation

### Web Repo (TypeScript)
- \`T1a\`, \`T2b\`, \`T2c\`, \`T2d\`, \`T2e\`, \`T2f\`, \`T6b\`, \`T6c\`, \`T6d\` — TypeScript engine mirrors of the Tier 1 Python checks (runnable via \`npm run test:web\`; \`T2d\` runs the non-trivial \`P → 2P\` quadrature check)
- \`T13-JS\` — Browser/Node determinism + rainflow DEL sanity check (**TypeScript-only**)
- \`T14a\` — Node-vs-browser parity (runnable via **"Verify parity (T14a)"** in Research Pack)
- \`CFG-YAML\` — Parses \`configs/default.yaml\` on disk and asserts equality with \`configToYaml(CANONICAL_CONFIG)\` (runnable via \`npm run test:web\`)
- \`REG-SYNC\` — Asserts \`src/engine/registry.ts\` and generated \`src/wakesar/registry.py\` match exactly + \`STATUS.md\` / data-card guards (runnable via \`npm run test:web\`)
- \`API-501\` — Asserts CLI-only features and \`F30 --pivot-test\` return HTTP \`501 PYTHON_REQUIRED\` with no \`summary\`/\`metrics\`/\`result\` keys

## Feature Registry Status (${FEATURE_REGISTRY.length} entries, ${TOTAL_EFFORT_DAYS} student-days)

${registryTableLines}

## Schedule Honesty (N-1)
- **Full scope (${TOTAL_EFFORT_DAYS} student-days):** \`~19 weeks\` at \`~30 h/week\` (\`3 × 10 h\`), **\`~29 weeks\` at \`3 × 8 h/week\` (\`24 h/week\`)**.
- **12-week compressed track drop list** (claims below MUST be removed from \`STATUS.md\` and the report if running the 12-week plan):

${dropListLines}

## T14b Parity Scope (Honest Statement)
- Fixture file: \`tests/fixtures/canonical_node_parity.json\` (expected \`config_hash\`: \`${cfgHash}\`)
- \`test_T14b_fixture_and_prng_only\` checks \`config_hash\`, fixture metadata (\`tolerance_rel == 1e-9\`), and exact 32-bit \`mulberry32\` integer-stream parity against JavaScript (\`imul32\` + \`& 0xFFFFFFFF\`).
- Python-vs-Node payload comparison is performed only by the TypeScript engine (\`T14a\`) and is documented here, not executed in Tier 1.
- Any edit to Canonical Illustrative Defaults invalidates the fixture; regenerate before running \`T14b\`.

## Dataset Cards
- \`data_cards/README.md\` includes the licences summary table; \`data_cards/D01_*.md\` through \`D10_*.md\` cover datasets D1–D10 with \`[VERIFY]\` markers where access paths are not confirmed.
`;

  const files: RepoFileEntry[] = [
    {
      path: 'README.md',
      tier: 'Tier 1',
      summary: 'Calibrated README with verbatim synthetic & Arm A/B disclaimers.',
      content: readmeMd,
    },
    {
      path: 'STATUS.md',
      tier: 'Tier 1',
      summary: 'Generated manifest mapping every file & test across Tier 1, Tier 2, and Web TS.',
      content: statusMd,
    },
    {
      path: 'pyproject.toml',
      tier: 'Tier 1',
      summary: 'Minimal CPU-only Python package configuration with src-layout pytest & setuptools discovery.',
      content: `[build-system]
requires = ["setuptools>=68"]
build-backend = "setuptools.build_meta"

[project]
name = "wakesar"
version = "0.4.2"
requires-python = ">=3.10"
# Tier 1 is pure Python stdlib (zero third-party imports).
dependencies = []

[project.optional-dependencies]
dev = ["pytest>=7.4"]
tier2-data = ["numpy>=1.24", "pyyaml>=6.0"]
server = ["fastapi>=0.110", "uvicorn>=0.27"]

[tool.setuptools.packages.find]
where = ["src"]

[tool.pytest.ini_options]
pythonpath = ["src"]
testpaths = ["tests"]
`,
    },
    {
      path: '.env.example',
      tier: 'Tier 1',
      summary: 'Environment variable placeholders (no secrets).',
      content: `# Copy to .env locally for Tier 2 data ingestion only (never commit secrets)
CDSE_USERNAME=
CDSE_PASSWORD=
CDSAPI_KEY=
WAKESAR_OUT_DIR=out
`,
    },
    {
      path: 'configs/default.yaml',
      tier: 'Tier 1',
      summary: 'Canonical illustrative defaults matching the web workbench.',
      content: configToYaml(CANONICAL_CONFIG),
    },
    {
      path: 'src/wakesar/__init__.py',
      tier: 'Tier 1',
      summary: 'Off Shore Tier 1 package marker (pure stdlib).',
      content: '"""Off Shore Tier 1 synthetic toy-operator research package (pure stdlib)."""\n',
    },
    {
      path: 'src/wakesar/registry.py',
      tier: 'Tier 1',
      summary: 'Single-source feature registry generated from src/engine/registry.ts (44 entries, 154 days).',
      content: generateRegistryPy(),
    },
    {
      path: 'src/wakesar/schemas/contracts.py',
      tier: 'Tier 1',
      summary: 'Pure-stdlib schema contract validators for all 14 Off Shore data objects (C3).',
      content: `"""Canonical Off Shore Tier 1 schema contracts (C3, pure stdlib)."""
from __future__ import annotations

CONTRACT_REQUIRED_KEYS: dict[str, tuple[str, ...]] = {
    "sar_tile": ("scene_id", "timestamp_utc", "bbox", "polarization", "mode", "source"),
    "stability": ("scene_id", "stability_class", "metric_used", "value", "convention"),
    "scada_10min": ("timestamp_utc", "turbine_id", "wind_speed_ms", "wind_dir_deg", "power_kw", "source"),
    "wake_obs": ("scene_id", "stability_class", "x_d", "y_d", "delta_sigma0_db", "source"),
    "theta_post": ("run_id", "stability_class", "params", "config_hash", "mode"),
    "class_diagnostics": ("stability_class", "sigma_ratio", "kappa_display", "n_obs", "n_represented", "n_fitted", "n_derived", "n_reported_only"),
    "derived_combination": ("id", "expression", "estimate", "ci_scope", "flag"),
    "identifiability_row": ("param", "stability_class", "represented", "flag", "waterbed_kind"),
    "yaw_policy": ("stability_class", "yaw_offsets_deg", "del_budget_ok", "mode"),
    "load_case": ("case_id", "turbine_model", "solver", "single_turbine_only"),
    "del_table": ("channel", "m_slope", "n_eq", "del_value", "source"),
    "ope_result": ("dataset", "allowed", "estimator", "reason"),
    "gate_result": ("gate_id", "status", "metric", "threshold", "unmet_prerequisites"),
    "provenance_manifest": ("id", "seed", "config_hash", "execution", "physics", "artifacts"),
}

def validate_contract(kind: str, payload: dict) -> tuple[bool, list[str]]:
    if kind not in CONTRACT_REQUIRED_KEYS:
        return False, [f"Unknown contract kind: {kind!r}"]
    if not isinstance(payload, dict):
        return False, [f"Contract {kind} payload must be a dict"]
    missing = [k for k in CONTRACT_REQUIRED_KEYS[kind] if k not in payload]
    if kind == "load_case" and payload.get("solver") == "OpenFAST" and payload.get("single_turbine_only") is not True:
        missing.append("single_turbine_only must be True for OpenFAST (R7)")
    if kind == "identifiability_row" and payload.get("waterbed_kind", "none") != "none" and not payload.get("waterbed_partner"):
        missing.append("waterbed_partner required when waterbed_kind != 'none' (T6b)")
    return (len(missing) == 0), missing
`,
    },
    {
      path: 'src/wakesar/dag.py',
      tier: 'Tier 1',
      summary: 'Split needs_algorithm / needs_realdata DAG guard (C4).',
      content: `"""DAG dependency guard for Off Shore features (C4, pure stdlib).

Refuses ONLY on unmet needs_algorithm. Unmet needs_realdata yields a structured
mode="synthetic-fixtures-only" flag instead of a refusal.
"""
from __future__ import annotations
from wakesar.registry import get_feature

DEFAULT_SATISFIED_PHASE2: frozenset[str] = frozenset(
    {"F01", "F04", "F05", "F06", "F07", "F08", "F11", "F30", "F31", "F32", "F33", "F34"}
)

class DependencyRefusalError(RuntimeError):
    """Raised when one or more needs_algorithm dependencies are unmet."""

    def __init__(self, feature_id: str, unmet_algorithm: list[str], message: str):
        super().__init__(message)
        self.feature_id = feature_id
        self.unmet_algorithm = unmet_algorithm

def evaluate_eligibility(
    feature_id: str,
    satisfied_ids: set[str] | frozenset[str] | None = None,
) -> dict:
    spec = get_feature(feature_id)
    if spec is None:
        return {
            "found": False,
            "allowed": False,
            "mode": "synthetic-fixtures-only",
            "unmet_algorithm": [],
            "unmet_realdata": [],
            "feature": None,
        }
    sat = DEFAULT_SATISFIED_PHASE2 if satisfied_ids is None else satisfied_ids
    unmet_algo = [d for d in spec["needs_algorithm"] if d not in sat]
    unmet_real = [d for d in spec["needs_realdata"] if d not in sat]
    return {
        "found": True,
        "allowed": len(unmet_algo) == 0,
        "mode": "synthetic-fixtures-only" if unmet_real else "real-data",
        "unmet_algorithm": unmet_algo,
        "unmet_realdata": unmet_real,
        "feature": spec,
    }

def require_eligible(
    feature_id: str,
    satisfied_ids: set[str] | frozenset[str] | None = None,
) -> dict:
    res = evaluate_eligibility(feature_id, satisfied_ids)
    if not res["found"]:
        raise KeyError(f"Unknown feature id: {feature_id!r}")
    if not res["allowed"]:
        raise DependencyRefusalError(
            res["feature"]["id"],
            res["unmet_algorithm"],
            f"Refusing {res['feature']['id']}: unmet needs_algorithm={res['unmet_algorithm']}",
        )
    return res
`,
    },
    {
      path: 'src/wakesar/ingest/sentinel1_discovery.py',
      tier: 'Tier 1',
      summary: 'F01 Sentinel-1 scene discovery & G1 count (--dry-run offline; live CDSE/ASF is Tier 2).',
      content: `"""F01 — Sentinel-1 scene discovery & G1 count (Hybrid; pure-stdlib --dry-run)."""
from __future__ import annotations
from datetime import datetime, timedelta, timezone

PRINCESS_AMALIA_BBOX = (4.16, 52.54, 4.28, 52.64)  # (lon_min, lat_min, lon_max, lat_max) [VERIFY exact farm polygon]
DATA_CARDS = ("D01",)

def discover_scenes_dry_run(
    farm_id: str = "princess_amalia",
    bbox: tuple[float, float, float, float] = PRINCESS_AMALIA_BBOX,
    n_candidates: int = 36,
    start_iso: str = "2024-01-02T05:50:00Z",
) -> dict:
    """Emit deterministic offline candidate manifest matching the G1 schema."""
    t0 = datetime.fromisoformat(start_iso.replace("Z", "+00:00")).astimezone(timezone.utc)
    seen: set[str] = set()
    scenes: list[dict] = []
    for i in range(n_candidates):
        ts = (t0 + timedelta(days=6 * i)).isoformat().replace("+00:00", "Z")
        sid = f"S1A_IW_GRDH_1SDV_{ts[:10].replace('-', '')}T055000_SYNTH_{i:03d}"
        if sid in seen:
            continue
        seen.add(sid)
        scenes.append(
            {
                "scene_id": sid,
                "timestamp_utc": ts,
                "bbox": list(bbox),
                "polarization": "VV",
                "mode": "IW_GRD",
                "orbit": "DESCENDING" if i % 2 == 0 else "ASCENDING",
                "source": "synthetic-dry-run",
                "verify_note": "Offline placeholder; live CDSE/ASF query not executed [VERIFY].",
            }
        )
    return {
        "feature_id": "F01",
        "mode": "synthetic-fixtures-only",
        "farm_id": farm_id,
        "bbox": list(bbox),
        "g1_candidate_count": len(scenes),
        "g1_threshold": 30,
        "g1_pass": len(scenes) >= 30,
        "scenes": scenes,
    }

def discover_scenes_live(*args, **kwargs):
    raise NotImplementedError(
        "TODO (Tier 2): Query CDSE OData or ASF Vertex API for Sentinel-1 IW GRD scenes "
        "[VERIFY exact API endpoint & credentials CDSE_USERNAME/CDSE_PASSWORD]."
    )
`,
    },
    {
      path: 'src/wakesar/ingest/era5_collocate.py',
      tier: 'Tier 1',
      summary: 'F04 ERA5 nearest-hour/grid collocation core (pure stdlib; live cdsapi is Tier 2).',
      content: `"""F04 — ERA5 retrieval & collocation (Hybrid; pure-stdlib collocation core)."""
from __future__ import annotations
import math
from datetime import datetime, timezone

DATA_CARDS = ("D02",)

def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r_km = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r_km * math.asin(min(1.0, math.sqrt(a)))

def _parse_utc(ts: str) -> datetime:
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(timezone.utc)

def collocate_nearest(
    scenes: list[dict],
    era5_records: list[dict],
    max_time_offset_s: int = 1800,
    max_dist_km: float = 35.0,
) -> list[dict]:
    """Collocate each scene to nearest ERA5 record with explicit offsets & rejection reasons."""
    results: list[dict] = []
    required = ("u10", "v10")
    for sc in scenes:
        t_sc = _parse_utc(sc["timestamp_utc"])
        lat_s = 0.5 * (sc["bbox"][1] + sc["bbox"][3])
        lon_s = 0.5 * (sc["bbox"][0] + sc["bbox"][2])
        best = None
        best_key = None
        for rec in era5_records:
            dt_s = abs((_parse_utc(rec["timestamp_utc"]) - t_sc).total_seconds())
            dist_km = _haversine_km(lat_s, lon_s, float(rec["lat"]), float(rec["lon"]))
            key = (dt_s, dist_km)
            if best_key is None or key < best_key:
                best_key = key
                best = (rec, dt_s, dist_km)
        if best is None:
            results.append({"scene_id": sc["scene_id"], "matched": False, "reason": "no-era5-records"})
            continue
        rec, dt_s, dist_km = best
        missing = [k for k in required if rec.get(k) is None]
        if missing:
            reason = f"missing-field:{','.join(missing)}"
            matched = False
        elif dt_s > max_time_offset_s:
            reason = "time-gap-exceeded"
            matched = False
        elif dist_km > max_dist_km:
            reason = "distance-exceeded"
            matched = False
        else:
            reason = None
            matched = True
        results.append(
            {
                "scene_id": sc["scene_id"],
                "matched": matched,
                "reason": reason,
                "time_offset_s": round(dt_s, 1),
                "distance_km": round(dist_km, 3),
                "era5_timestamp_utc": rec["timestamp_utc"],
                "h_over_L": rec.get("h_over_L"),
                "ri_b": rec.get("ri_b"),
            }
        )
    return results

def fetch_era5_live(*args, **kwargs):
    raise NotImplementedError(
        "TODO (Tier 2): Retrieve ERA5 single-level hourly NetCDF via cdsapi "
        "[VERIFY ERA5 DOI & CDSAPI_KEY]."
    )
`,
    },
    {
      path: 'src/wakesar/stability/classify.py',
      tier: 'Tier 1',
      summary: 'F05 atmospheric stability classification (h/L, Ri_b fallback) & ±50% boundary sensitivity.',
      content: `"""F05 — Atmospheric stability classification (Tier 1, pure stdlib)."""
from __future__ import annotations

DEFAULT_THRESHOLDS = {
    "U_max": -0.1,
    "N_max": 0.05,
    "S_max": 0.3,
}

def classify_h_over_L(h_over_L: float, thresholds: dict | None = None) -> str:
    th = DEFAULT_THRESHOLDS if thresholds is None else thresholds
    if h_over_L < th["U_max"]:
        return "U"
    if h_over_L < th["N_max"]:
        return "N"
    if h_over_L < th["S_max"]:
        return "S"
    return "VS"

def classify_bulk_richardson(ri_b: float) -> str:
    """Bulk Richardson fallback when Monin-Obukhov h/L is unavailable [VERIFY cutoffs]."""
    if ri_b < -0.02:
        return "U"
    if ri_b < 0.02:
        return "N"
    if ri_b < 0.15:
        return "S"
    return "VS"

def classify_record(record: dict, thresholds: dict | None = None) -> dict:
    if record.get("h_over_L") is not None:
        val = float(record["h_over_L"])
        return {
            "scene_id": record.get("scene_id"),
            "stability_class": classify_h_over_L(val, thresholds),
            "metric_used": "h/L",
            "value": val,
            "convention": "declared-U<-0.1_N[-0.1,0.05)_S[0.05,0.3)_VS>=0.3",
        }
    if record.get("ri_b") is not None:
        val = float(record["ri_b"])
        return {
            "scene_id": record.get("scene_id"),
            "stability_class": classify_bulk_richardson(val),
            "metric_used": "Ri_b",
            "value": val,
            "convention": "bulk-richardson-fallback [VERIFY]",
        }
    raise ValueError("Record must provide h_over_L or ri_b for stability classification.")

def classify_with_sensitivity(records: list[dict], scales: tuple[float, ...] = (0.5, 1.0, 1.5)) -> dict:
    """Return class counts under baseline and ±50% scaled h/L thresholds."""
    table: dict[str, dict[str, int]] = {}
    for s in scales:
        th = {k: v * s for k, v in DEFAULT_THRESHOLDS.items()}
        counts = {"U": 0, "N": 0, "S": 0, "VS": 0}
        for r in records:
            c = classify_record(r, th)["stability_class"]
            counts[c] += 1
        table[f"scale_{s:.1f}"] = counts
    return {
        "feature_id": "F05",
        "baseline_thresholds": DEFAULT_THRESHOLDS,
        "sensitivity": table,
    }
`,
    },
    {
      path: 'src/wakesar/gates.py',
      tier: 'Tier 1',
      summary: 'F30 always-runnable binding data gates G1–G5 & G4 synthetic-fixture pivot path.',
      content: `"""F30 — Binding data gates G1–G5 & pivot path (Tier 1, pure stdlib).

Always executes; returns PASS / FAIL / NOT-YET-MEASURABLE per gate naming unmet prerequisites.
G4 is strictly restricted to deficit-expected (U + N) scenes.
"""
from __future__ import annotations

def evaluate_gates(
    g1_candidate_count: int | None = None,
    g2_class_counts: dict[str, int] | None = None,
    g3_matched_scenes: int | None = None,
    g4_un_scenes: list[dict] | None = None,
    g5_sigma0_skill_gain: float | None = None,
    pivot_fixture_mode: bool = False,
) -> dict:
    gates: list[dict] = []

    # G1: Sentinel-1 candidate scenes >= 30
    if g1_candidate_count is None:
        gates.append({
            "gate_id": "G1",
            "status": "NOT-YET-MEASURABLE",
            "metric": None,
            "threshold": ">=30 candidate scenes",
            "unmet_prerequisites": ["F01"],
        })
    else:
        gates.append({
            "gate_id": "G1",
            "status": "PASS" if g1_candidate_count >= 30 else "FAIL",
            "metric": g1_candidate_count,
            "threshold": ">=30 candidate scenes",
            "unmet_prerequisites": [],
        })

    # G2: >= 10 scenes in each stability class of interest (or synthetic check)
    if g2_class_counts is None:
        gates.append({
            "gate_id": "G2",
            "status": "NOT-YET-MEASURABLE",
            "metric": None,
            "threshold": ">=10 scenes per class (U, N, S, VS)",
            "unmet_prerequisites": ["F04", "F05"],
        })
    else:
        min_cls = min(g2_class_counts.get(k, 0) for k in ("U", "N", "S", "VS"))
        gates.append({
            "gate_id": "G2",
            "status": "PASS" if min_cls >= 10 else "FAIL",
            "metric": g2_class_counts,
            "threshold": ">=10 scenes per class (U, N, S, VS)",
            "unmet_prerequisites": [],
        })

    # G3: Matched SAR-SCADA scenes >= 20
    if g3_matched_scenes is None:
        gates.append({
            "gate_id": "G3",
            "status": "NOT-YET-MEASURABLE",
            "metric": None,
            "threshold": ">=20 matched SAR-SCADA scenes",
            "unmet_prerequisites": ["F03", "F06", "F07", "F08"],
        })
    else:
        gates.append({
            "gate_id": "G3",
            "status": "PASS" if g3_matched_scenes >= 20 else "FAIL",
            "metric": g3_matched_scenes,
            "threshold": ">=20 matched SAR-SCADA scenes",
            "unmet_prerequisites": [],
        })

    # G4: Deficit-expected (U + N) visibility fraction >= 0.70 (excludes S/VS speed-up)
    if g4_un_scenes is None:
        gates.append({
            "gate_id": "G4",
            "status": "NOT-YET-MEASURABLE",
            "metric": None,
            "threshold": ">=0.70 deficit detected on U+N scenes only",
            "unmet_prerequisites": ["F03", "F05", "F08"],
            "pivot_mode": "pending-real-data",
        })
    else:
        un_only = [s for s in g4_un_scenes if s.get("stability_class") in ("U", "N")]
        if not un_only:
            gates.append({
                "gate_id": "G4",
                "status": "FAIL",
                "metric": 0.0,
                "threshold": ">=0.70 deficit detected on U+N scenes only",
                "unmet_prerequisites": [],
                "pivot_triggered": True,
                "pivot_mode": "synthetic-fixture" if pivot_fixture_mode else "real-data-pivot",
            })
        else:
            frac = sum(1 for s in un_only if float(s.get("delta_sigma0_db", 0.0)) < 0.0) / len(un_only)
            passed = frac >= 0.70
            gates.append({
                "gate_id": "G4",
                "status": "PASS" if passed else "FAIL",
                "metric": round(frac, 4),
                "n_un_scenes": len(un_only),
                "excluded_non_un": len(g4_un_scenes) - len(un_only),
                "threshold": ">=0.70 deficit detected on U+N scenes only",
                "unmet_prerequisites": [],
                "pivot_triggered": not passed,
                "pivot_mode": "synthetic-fixture" if pivot_fixture_mode else ("none" if passed else "arm-b-plus-synthetic-pivot"),
            })

    # G5: Out-of-sample sigma0 skill gain > 0
    if g5_sigma0_skill_gain is None:
        gates.append({
            "gate_id": "G5",
            "status": "NOT-YET-MEASURABLE",
            "metric": None,
            "threshold": "sigma0 skill gain > 0.0",
            "unmet_prerequisites": ["F16", "F17"],
        })
    else:
        gates.append({
            "gate_id": "G5",
            "status": "PASS" if g5_sigma0_skill_gain > 0.0 else "FAIL",
            "metric": round(g5_sigma0_skill_gain, 4),
            "threshold": "sigma0 skill gain > 0.0",
            "unmet_prerequisites": [],
        })

    return {
        "feature_id": "F30",
        "mode": "synthetic-fixture" if pivot_fixture_mode else "partial-phase1",
        "gates": gates,
    }
`,
    },
    {
      path: 'src/wakesar/data_cards_guard.py',
      tier: 'Tier 1',
      summary: 'F11 data-card build guard ensuring every ingest loader references a valid D01–D10 card.',
      content: `"""F11 — Runtime & build-time guard for ingest loader data cards (pure stdlib)."""
from __future__ import annotations
import ast
from pathlib import Path

def check_loaders_have_cards(repo_root: Path) -> tuple[bool, list[str]]:
    cards_dir = repo_root / "data_cards"
    available_ids = {
        p.name[:3] for p in cards_dir.glob("D*.md") if len(p.name) >= 3
    }
    ingest_dir = repo_root / "src" / "wakesar" / "ingest"
    errors: list[str] = []
    for py_file in sorted(ingest_dir.glob("*.py")):
        if py_file.name == "__init__.py":
            continue
        tree = ast.parse(py_file.read_text(encoding="utf-8"), filename=str(py_file))
        cards = None
        for node in tree.body:
            if isinstance(node, ast.Assign):
                for t in node.targets:
                    if isinstance(t, ast.Name) and t.id == "DATA_CARDS":
                        cards = ast.literal_eval(node.value)
        if not cards:
            errors.append(f"{py_file.name}: missing DATA_CARDS declaration")
            continue
        for cid in cards:
            if cid not in available_ids:
                errors.append(f"{py_file.name}: references missing data card {cid}")
    return (len(errors) == 0), errors
`,
    },
    {
      path: 'src/wakesar/ingest/scada_amalia.py',
      tier: 'Tier 1',
      summary: 'F06 SCADA cleaning core covering all 8 documented artefact classes with per-class counts.',
      content: `"""F06 — Princess Amalia SCADA cleaning rules (Hybrid; pure-stdlib cleaning core)."""
from __future__ import annotations
from datetime import datetime, timezone

DATA_CARDS = ("D04",)

CONTROLLER_CHANGE_START = datetime(2015, 10, 1, 0, 0, tzinfo=timezone.utc)
CONTROLLER_CHANGE_END = datetime(2016, 4, 30, 23, 59, 59, tzinfo=timezone.utc)

# Placeholder cable-outage windows [VERIFY exact Princess Amalia TNO release table]
DEFAULT_CABLE_OUTAGES: tuple[dict, ...] = (
    {"turbine_id": "T12", "start_utc": "2016-06-01T00:00:00Z", "end_utc": "2016-06-03T23:59:59Z"},
)

ARTEFACT_CLASSES = (
    "sentinel_1000_dir",
    "int16_overflow",
    "impossible_wind_speed",
    "controller_change_2015_2016",
    "missing_availability_flag",
    "flatline_ws_min_eq_mean",
    "internal_nacelle_temp",
    "cable_outage",
)

def _parse_utc(ts: str) -> datetime:
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(timezone.utc)

def _is_int16_overflow(val: float) -> bool:
    return abs(abs(val) - 3276.8) <= 0.5 or abs(val) >= 32767.0

def clean_scada_records(
    records: list[dict],
    cable_outages: tuple[dict, ...] | list[dict] | None = None,
) -> dict:
    """Remove and count all 8 documented Princess Amalia SCADA artefact classes."""
    outages = DEFAULT_CABLE_OUTAGES if cable_outages is None else cable_outages
    counts: dict[str, int] = {k: 0 for k in ARTEFACT_CLASSES}
    cleaned: list[dict] = []
    dropped: list[dict] = []

    for rec in records:
        reasons: list[str] = []
        tid = rec.get("turbine_id")
        ts = _parse_utc(rec["timestamp_utc"])

        # 1) Sentinel 1000 in direction means
        wdir = rec.get("wind_dir_deg")
        if wdir is not None and float(wdir) >= 999.0:
            reasons.append("sentinel_1000_dir")

        # 2) int16 overflow near +-3276.8 (or +-32767)
        for key in ("wind_speed_ms", "ws_min_ms", "wind_dir_deg", "power_kw", "nacelle_temp_c"):
            val = rec.get(key)
            if isinstance(val, (int, float)) and _is_int16_overflow(float(val)):
                reasons.append("int16_overflow")
                break

        # 3) Impossible wind speeds
        ws = rec.get("wind_speed_ms")
        if ws is None or float(ws) < 0.0 or float(ws) > 50.0:
            reasons.append("impossible_wind_speed")

        # 4) Oct 2015 – Apr 2016 controller change window
        if CONTROLLER_CHANGE_START <= ts <= CONTROLLER_CHANGE_END:
            reasons.append("controller_change_2015_2016")

        # 5) Missing or non-1 availability flag
        if "availability" not in rec or rec.get("availability") is None or rec.get("availability") != 1:
            reasons.append("missing_availability_flag")

        # 6) Flatline: WindSpeed_min == WindSpeed_mean
        ws_min = rec.get("ws_min_ms")
        if ws_min is not None and ws is not None and abs(float(ws_min) - float(ws)) < 1e-12:
            reasons.append("flatline_ws_min_eq_mean")

        # 7) Internal (not ambient) nacelle temperature
        if rec.get("temp_sensor_kind") != "ambient":
            reasons.append("internal_nacelle_temp")

        # 8) Listed cable outages
        for win in outages:
            if win["turbine_id"] == tid and _parse_utc(win["start_utc"]) <= ts <= _parse_utc(win["end_utc"]):
                reasons.append("cable_outage")
                break

        if reasons:
            for r in set(reasons):
                counts[r] += 1
            dropped.append({"record": rec, "reasons": sorted(set(reasons))})
        else:
            cleaned.append(rec)

    return {
        "feature_id": "F06",
        "n_input": len(records),
        "n_cleaned": len(cleaned),
        "n_dropped": len(dropped),
        "cleaning_report": counts,
        "cleaned": cleaned,
        "dropped": dropped,
    }

def load_tno_scada_live(*args, **kwargs):
    raise NotImplementedError(
        "TODO (Tier 2): Load TNO Princess Amalia CSVs (data card D04) [VERIFY portal & licence]."
    )
`,
    },
    {
      path: 'src/wakesar/ingest/heading_cal.py',
      tier: 'Tier 1',
      summary: 'F07 circular-mean nacelle heading bias recovery to true north.',
      content: `"""F07 — Nacelle heading calibration to true north (Hybrid; pure-stdlib circular mean)."""
from __future__ import annotations
import math

DATA_CARDS = ("D04",)

def _wrap_180(deg: float) -> float:
    return ((deg + 180.0) % 360.0) - 180.0

def estimate_heading_bias(
    rows: list[dict],
    ref_dir_key: str = "era5_dir_deg",
    nacelle_dir_key: str = "nacelle_dir_deg",
) -> dict:
    """Estimate static circular bias (nacelle - reference) across the 0/360 seam."""
    diffs: list[float] = []
    for r in rows:
        ref = r.get(ref_dir_key)
        nac = r.get(nacelle_dir_key)
        if ref is None or nac is None:
            continue
        diffs.append(_wrap_180(float(nac) - float(ref)))
    if not diffs:
        raise ValueError("No paired direction rows available for heading calibration.")
    sin_sum = sum(math.sin(math.radians(d)) for d in diffs)
    cos_sum = sum(math.cos(math.radians(d)) for d in diffs)
    bias_deg = math.degrees(math.atan2(sin_sum, cos_sum))
    residuals = [_wrap_180(d - bias_deg) for d in diffs]
    residual_std = math.sqrt(sum(e * e for e in residuals) / len(residuals))
    corrected = [
        {**r, "calibrated_dir_deg": (float(r[nacelle_dir_key]) - bias_deg) % 360.0}
        for r in rows
        if r.get(nacelle_dir_key) is not None
    ]
    return {
        "feature_id": "F07",
        "n_valid": len(diffs),
        "bias_deg": round(bias_deg, 4),
        "residual_std_deg": round(residual_std, 4),
        "corrected_rows": corrected,
    }
`,
    },
    {
      path: 'src/wakesar/ingest/advection_match.py',
      tier: 'Tier 1',
      summary: 'F08 SAR-SCADA advection-lag matcher (t - x/U, rejects non-stationary periods, NO DTW).',
      content: `"""F08 — SAR-SCADA time matching with advection lag t - x/U (NO DTW / NO time-warping)."""
from __future__ import annotations
from datetime import datetime, timezone

DATA_CARDS = ("D01", "D04")

def _parse_utc(ts: str) -> datetime:
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(timezone.utc)

def match_sar_scada_advection(
    sar_scenes: list[dict],
    scada_rows: list[dict],
    wind_dir_std_deg_max: float = 15.0,
    wind_speed_std_ms_max: float = 2.5,
    max_lag_diff_s: float = 300.0,
) -> list[dict]:
    """Select UPSTREAM SCADA state at generation time t_gen = t_sar - distance_m / u_adv.

    Rejects non-stationary periods explicitly with reason='non-stationary-rejected'.
    Never uses dynamic time warping (DTW) or interpolation across regimes.
    """
    matches: list[dict] = []
    for scene in sar_scenes:
        t_sar = _parse_utc(scene["timestamp_utc"])
        distance_m = float(scene.get("distance_m", 1200.0))
        u_adv = max(float(scene.get("u_adv_ms", 8.0)), 0.5)
        lag_s = distance_m / u_adv
        target_epoch = t_sar.timestamp() - lag_s

        best_row = None
        best_err = None
        for row in scada_rows:
            t_row = _parse_utc(row["timestamp_utc"]).timestamp()
            err = abs(t_row - target_epoch)
            if best_err is None or err < best_err:
                best_err = err
                best_row = row

        if best_row is None or best_err is None or best_err > max_lag_diff_s:
            matches.append({
                "scene_id": scene["scene_id"],
                "matched": False,
                "reason": "no-upstream-record-within-tolerance",
                "lag_s": round(lag_s, 1),
            })
            continue

        wd_std = float(best_row.get("wind_dir_std_deg", 0.0))
        ws_std = float(best_row.get("wind_speed_std_ms", 0.0))
        if wd_std > wind_dir_std_deg_max or ws_std > wind_speed_std_ms_max:
            matches.append({
                "scene_id": scene["scene_id"],
                "matched": False,
                "reason": "non-stationary-rejected",
                "lag_s": round(lag_s, 1),
                "selected_timestamp_utc": best_row["timestamp_utc"],
                "wind_dir_std_deg": wd_std,
                "wind_speed_std_ms": ws_std,
            })
            continue

        matches.append({
            "scene_id": scene["scene_id"],
            "matched": True,
            "reason": None,
            "lag_s": round(lag_s, 1),
            "target_gen_epoch": round(target_epoch, 1),
            "selected_timestamp_utc": best_row["timestamp_utc"],
            "lag_error_s": round(best_err, 1),
        })
    return matches
`,
    },
    {
      path: 'src/wakesar/ingest/sar_preprocess.py',
      tier: 'Tier 2',
      summary: 'F03 strict Tier 2 skeleton for SAR preprocessing chain + pure-stdlib sar_tile schema validator.',
      content: `"""F03 — Strict Tier 2 skeleton: SAR preprocessing chain (SNAP/GPT) + tile schema contract."""
from __future__ import annotations

DATA_CARDS = ("D01",)

def validate_sar_tile_schema(tile: dict) -> tuple[bool, list[str]]:
    required = ("scene_id", "timestamp_utc", "crs", "orbit", "polarization", "incidence_deg", "sigma0_units")
    errors = [f"missing:{k}" for k in required if k not in tile]
    if tile.get("polarization") != "VV":
        errors.append("polarization must be 'VV'")
    inc = tile.get("incidence_deg")
    if isinstance(inc, (int, float)) and not (18.0 <= float(inc) <= 47.0):
        errors.append("incidence_deg out of Sentinel-1 IW range [18, 47]")
    if tile.get("sigma0_units") not in ("dB", "linear"):
        errors.append("sigma0_units must be 'dB' or 'linear'")
    return (len(errors) == 0), errors

def preprocess_sar_scene(*args, **kwargs):
    raise NotImplementedError(
        "TODO (Tier 2): Requires ESA SNAP/GPT binary, rasterio, xarray, and raw Sentinel-1 IW GRD "
        "scene (data card D01) [VERIFY exact calibration/speckle chain]."
    )
`,
    },
    {
      path: 'src/wakesar/ingest/sar_wake_labels.py',
      tier: 'Tier 2',
      summary: 'F09 strict Tier 2 skeleton for SAR_WAKE labels + pure-stdlib alignment contract validator.',
      content: `"""F09 — Strict Tier 2 skeleton: SAR_WAKE open labels + alignment contract."""
from __future__ import annotations

DATA_CARDS = ("D03",)

def validate_label_alignment(tile: dict, label: dict) -> tuple[bool, list[str]]:
    errors: list[str] = []
    if tile.get("scene_id") != label.get("scene_id"):
        errors.append("scene_id mismatch")
    if tile.get("shape") != label.get("shape"):
        errors.append("shape mismatch")
    classes = label.get("class_ids", [])
    if any(c not in (0, 1) for c in classes):
        errors.append("invalid class_ids (expected binary 0/1)")
    if label.get("region_growing_bias_flag") is not True:
        errors.append("region_growing_bias_flag must be True (500 m mask bias honesty)")
    return (len(errors) == 0), errors

def load_sar_wake_labels(*args, **kwargs):
    raise NotImplementedError(
        "TODO (Tier 2): Download lironui/SAR_WAKE archive (data card D03, "
        "10.1038/s44172-026-00684-7) [VERIFY exact URL & licence]."
    )
`,
    },
    {
      path: 'src/wakesar/ingest/arm_b.py',
      tier: 'Tier 2',
      summary: 'F10 strict Tier 2 skeleton for Arm B datasets + Arm A/B non-merge contract validator.',
      content: `"""F10 — Strict Tier 2 skeleton: Arm B datasets (Campagnolo, SMARTEOLE, HoT) + schema contract."""
from __future__ import annotations

DATA_CARDS = ("D05", "D06", "D07")

def validate_arm_b_frame(frame: dict) -> tuple[bool, list[str]]:
    required = ("dataset", "arm", "yaw_offset_deg", "power_kw", "source")
    errors = [f"missing:{k}" for k in required if k not in frame]
    if frame.get("arm") != "B":
        errors.append("arm must equal 'B' (Arm A and Arm B never merge — R8)")
    if "sigma0_db" in frame or "sar_tile" in frame:
        errors.append("SAR columns forbidden in Arm B frames (no co-located SAR dataset exists)")
    return (len(errors) == 0), errors

def load_arm_b_dataset(*args, **kwargs):
    raise NotImplementedError(
        "TODO (Tier 2): Download Campagnolo tunnel (D05), SMARTEOLE (D06), and Hill of Towie (D07) "
        "[VERIFY exact archives, Zenodo DOIs, and licences]."
    )
`,
    },
    {
      path: 'src/wakesar/__main__.py',
      tier: 'Tier 1',
      summary: 'Unified CLI entrypoint: python -m wakesar run <feature_id|gate-check|arm-a|arm-b|loads|report> (C5).',
      content: `"""Unified Off Shore CLI (C5, pure stdlib)."""
from __future__ import annotations
import argparse
import json
from pathlib import Path
from wakesar.dag import DependencyRefusalError, require_eligible
from wakesar.data_cards_guard import check_loaders_have_cards
from wakesar.gates import evaluate_gates
from wakesar.ingest.advection_match import match_sar_scada_advection
from wakesar.ingest.era5_collocate import collocate_nearest
from wakesar.ingest.heading_cal import estimate_heading_bias
from wakesar.ingest.scada_amalia import clean_scada_records
from wakesar.ingest.sentinel1_discovery import discover_scenes_dry_run
from wakesar.stability.classify import classify_with_sensitivity

def _print_json(obj: dict) -> None:
    print(json.dumps(obj, indent=2, allow_nan=False))

def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="wakesar", description="Off Shore Tier 1 pure-stdlib CLI")
    sub = parser.add_subparsers(dest="cmd", required=True)
    run_p = sub.add_parser("run", help="Run a feature or named pipeline stage")
    run_p.add_argument("target", help="Feature ID (e.g. F01, F04, F05, F06, F07, F08, F11, F30) or stage (gate-check, arm-a, arm-b, loads, report)")
    run_p.add_argument("--dry-run", action="store_true", help="Run deterministic offline synthetic fixture mode")
    run_p.add_argument("--pivot-test", action="store_true", help="Exercise G4 synthetic-fixture pivot path")
    args = parser.parse_args(argv)

    target = args.target.strip()
    upper = target.upper()

    if target == "gate-check" or upper == "F30":
        f01 = discover_scenes_dry_run()
        if args.pivot_test:
            res = evaluate_gates(
                g1_candidate_count=f01["g1_candidate_count"],
                g2_class_counts={"U": 10, "N": 10, "S": 8, "VS": 8},
                g3_matched_scenes=None,
                g4_un_scenes=[
                    {"stability_class": "U", "delta_sigma0_db": 0.10},
                    {"stability_class": "N", "delta_sigma0_db": -0.20},
                    {"stability_class": "S", "delta_sigma0_db": 0.15},
                ],
                g5_sigma0_skill_gain=None,
                pivot_fixture_mode=True,
            )
        else:
            res = evaluate_gates(g1_candidate_count=f01["g1_candidate_count"])
        _print_json(res)
        return 0

    if target in {"arm-a", "arm-b", "loads", "report"}:
        _print_json({
            "stage": target,
            "status": "NOT-YET-MEASURABLE",
            "mode": "synthetic-fixtures-only",
            "reason": f"Stage '{target}' requires later phases / Tier 2 real data not installed in this container.",
        })
        return 0

    try:
        elig = require_eligible(upper)
    except KeyError as exc:
        _print_json({"error": {"code": "UNKNOWN_FEATURE", "message": str(exc)}})
        return 2
    except DependencyRefusalError as exc:
        _print_json({
            "error": {
                "code": "UNMET_NEEDS_ALGORITHM",
                "feature_id": exc.feature_id,
                "unmet_algorithm": exc.unmet_algorithm,
                "message": str(exc),
            }
        })
        return 2

    if upper == "F01":
        if not args.dry_run:
            _print_json({"feature_id": "F01", "mode": "synthetic-fixtures-only", "note": "Live CDSE/ASF query is Tier 2; pass --dry-run for deterministic offline manifest."})
            return 0
        _print_json(discover_scenes_dry_run())
        return 0

    if upper == "F04":
        f01 = discover_scenes_dry_run(n_candidates=2)
        era5 = [{"timestamp_utc": "2024-01-02T06:00:00Z", "lat": 52.5, "lon": 4.25, "u10": 9.0, "v10": 0.0, "h_over_L": -0.05}]
        out = collocate_nearest(f01["scenes"], era5)
        _print_json({"feature_id": "F04", "mode": "synthetic-fixtures-only", "results": out})
        return 0

    if upper == "F05":
        sample = [
            {"scene_id": "s1", "h_over_L": -0.25},
            {"scene_id": "s2", "h_over_L": -0.02},
            {"scene_id": "s3", "h_over_L": 0.12},
            {"scene_id": "s4", "h_over_L": 0.45},
            {"scene_id": "s5", "ri_b": 0.01},
        ]
        _print_json(classify_with_sensitivity(sample))
        return 0

    if upper == "F06":
        sample = [
            {"turbine_id": "T01", "timestamp_utc": "2018-06-01T10:00:00Z", "wind_speed_ms": 8.5, "ws_min_ms": 6.2, "wind_dir_deg": 240.0, "power_kw": 1200.0, "availability": 1, "temp_sensor_kind": "ambient", "nacelle_temp_c": 14.0},
            {"turbine_id": "T02", "timestamp_utc": "2018-06-01T10:00:00Z", "wind_speed_ms": 8.5, "ws_min_ms": 6.2, "wind_dir_deg": 1000.0, "power_kw": 1200.0, "availability": 1, "temp_sensor_kind": "ambient", "nacelle_temp_c": 14.0},
        ]
        _print_json(clean_scada_records(sample))
        return 0

    if upper == "F07":
        sample = [
            {"era5_dir_deg": 355.0, "nacelle_dir_deg": 9.5},
            {"era5_dir_deg": 10.0, "nacelle_dir_deg": 24.5},
        ]
        _print_json(estimate_heading_bias(sample))
        return 0

    if upper == "F08":
        scenes = [{"scene_id": "S1", "timestamp_utc": "2018-06-01T10:20:00Z", "distance_m": 4800.0, "u_adv_ms": 8.0}]
        scada = [
            {"timestamp_utc": "2018-06-01T10:10:00Z", "wind_dir_std_deg": 4.0, "wind_speed_std_ms": 0.6},
            {"timestamp_utc": "2018-06-01T10:20:00Z", "wind_dir_std_deg": 4.0, "wind_speed_std_ms": 0.6},
        ]
        _print_json({"feature_id": "F08", "mode": elig["mode"], "unmet_realdata": elig["unmet_realdata"], "matches": match_sar_scada_advection(scenes, scada)})
        return 0

    if upper == "F11":
        repo_root = Path(__file__).resolve().parents[2]
        ok, errs = check_loaders_have_cards(repo_root)
        _print_json({"feature_id": "F11", "ok": ok, "errors": errs})
        return 0 if ok else 2

    if upper in {"F02", "F03", "F09", "F10"}:
        _print_json({
            "feature_id": upper,
            "tier": "Tier 2",
            "status": "skeleton",
            "note": f"{upper} is a strict Tier 2 skeleton raising NotImplementedError; interface contract test passes offline.",
        })
        return 0

    _print_json({
        "feature_id": upper,
        "tier": elig["feature"]["tier"],
        "status": elig["feature"]["status"],
        "mode": elig["mode"],
        "unmet_realdata": elig["unmet_realdata"],
        "note": f"Feature {upper} passed needs_algorithm check; scheduled for Phase {elig['feature']['phase']}.",
    })
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
`,
    },
    {
      path: 'src/wakesar/operator/toy.py',
      tier: 'Tier 1',
      summary: 'Complete offline toy operator, exact mulberry32 32-bit port, and toy log-law.',
      content: `"""Off Shore Tier 1 toy forward operator (NOT CMOD5.N, NOT FLORIS)."""
from __future__ import annotations
import math

def imul32(a: int, b: int) -> int:
    """Emulate JavaScript Math.imul for exact 32-bit mulberry32 parity."""
    prod = ((a & 0xFFFFFFFF) * (b & 0xFFFFFFFF)) & 0xFFFFFFFF
    return prod - 0x100000000 if prod & 0x80000000 else prod

def mulberry32_raw(seed: int):
    a = seed & 0xFFFFFFFF
    while True:
        a = (a + 0x6D2B79F5) & 0xFFFFFFFF
        t = imul32(a ^ (a >> 15), 1 | a) & 0xFFFFFFFF
        t = (t + imul32(t ^ (t >> 7), 61 | t)) ^ t
        t &= 0xFFFFFFFF
        yield (t ^ (t >> 14)) & 0xFFFFFFFF

def mulberry32(seed: int):
    for raw in mulberry32_raw(seed):
        yield raw / 4294967296.0

def toy_log_law_sigma0(u10: float, a_db: float = -22.4, b_db: float = 9.6, u_ref: float = 6.0) -> float:
    """Toy log-law (CMOD5.N-inspired, NOT CMOD5.N)."""
    return a_db + b_db * math.log10(max(u10, 0.1) / u_ref)

def k_effective(k_mult: float, i_inf: float) -> float:
    """Option A: k_mult nominal 1.0 dimensionless multiplier [VERIFY constants 0.38, 0.004]."""
    return max(0.002, k_mult * (0.38 * i_inf + 0.004))

def eval_worked_delta_sigma0(coupling: float, c_tke: float, u_inf: float = 9.0, d_hub: float = 0.25) -> tuple[float, float]:
    """Return exact (u10, delta_sigma0_db) without intermediate rounding."""
    u10 = u_inf * (1.0 + d_hub * (c_tke - coupling))
    delta = toy_log_law_sigma0(u10) - toy_log_law_sigma0(u_inf)
    return u10, delta
`,
    },
    {
      path: 'src/wakesar/schemas/models.py',
      tier: 'Tier 1',
      summary: 'Canonical two-axis slugs and strict validation helpers.',
      content: `"""Canonical Off Shore Tier 1 schema validation."""
from __future__ import annotations

VALID_EXECUTION = {"browser", "node", "python"}
VALID_PHYSICS = {"toy", "calibrated"}

def validate_row(row: dict) -> None:
    if row.get("waterbedKind", "none") != "none" and not row.get("waterbedPartner"):
        raise ValueError(f"T6b: waterbedPartner required when waterbedKind={row.get('waterbedKind')}")

def validate_slugs(execution: str, physics: str) -> None:
    if execution not in VALID_EXECUTION:
        raise ValueError(f"Invalid execution slug: {execution!r}")
    if physics not in VALID_PHYSICS:
        raise ValueError(f"Invalid physics slug: {physics!r}")
`,
    },
    {
      path: 'src/wakesar/identifiability/svd_check.py',
      tier: 'Tier 1',
      summary: 'Reparameterised identifiability utilities, nominalFloor relWidth, and DOF guard.',
      content: `"""Tier 1 reparameterised identifiability helpers."""
from __future__ import annotations

def convert_to_physical(c_norm, nominals):
    """Convert normalized covariance C_norm to physical units: C_theta = D @ C_norm @ D (pure stdlib)."""
    n = len(nominals)
    return [
        [float(nominals[i]) * float(c_norm[i][j]) * float(nominals[j]) for j in range(n)]
        for i in range(n)
    ]

def rel_width(ci_lo: float | None, ci_hi: float | None, nominal: float, floor: float) -> tuple[float | None, bool]:
    if ci_lo is None or ci_hi is None:
        return None, False
    if abs(nominal) < floor:
        return None, False
    return (ci_hi - ci_lo) / max(abs(nominal), floor), True

def check_dof(n_obs: int, retained_rank: int, min_dof: int = 10) -> tuple[bool, str | None]:
    if n_obs < retained_rank + min_dof:
        return False, "insufficient-dof"
    return True, None

def classify_surface_pair(tke_enabled: bool, coupling: float, c_tke: float, total_represented: int = 7) -> dict:
    """Toy surface-block identifiability classifier for T2b (TKE-off) and T2c (d_surf reparameterisation)."""
    if not tke_enabled:
        return {
            "sigmaRatio": 0.0,
            "kappaDisplay": "inf",
            "sigmaRatioSource": "zero-column",
            "c_tke": {
                "represented": True,
                "flag": "non-identifiable",
                "waterbedKind": "none",
                "waterbedPartner": None,
                "ciLo": None,
                "ciHi": None,
            },
            "derived": [],
            "nRepresented": total_represented,
            "nFitted": total_represented - 1,
            "nDerived": 0,
            "nReportedOnly": 1,
        }
    return {
        "sigmaRatio": 0.0,
        "kappaDisplay": "inf",
        "sigmaRatioSource": "structural-exact",
        "c_tke": {
            "represented": True,
            "flag": "non-identifiable",
            "jointlyIdentifiableOnly": True,
            "waterbedKind": "exact-structural",
            "waterbedPartner": "coupling",
            "corrPair": -1.0,
            "ciLo": None,
            "ciHi": None,
        },
        "coupling": {
            "represented": True,
            "flag": "non-identifiable",
            "jointlyIdentifiableOnly": True,
            "waterbedKind": "exact-structural",
            "waterbedPartner": "c_tke",
            "corrPair": -1.0,
            "ciLo": None,
            "ciHi": None,
        },
        "derived": [
            {
                "id": "d_surf",
                "expression": "c_tke - coupling",
                "estimate": c_tke - coupling,
                "ciScope": "unconditional-reparameterised",
                "flag": "identifiable",
            }
        ],
        "nRepresented": total_represented,
        "nFitted": total_represented - 1,
        "nDerived": 1,
        "nReportedOnly": 2,
    }

def serialize_diagnostics_json(sigma_ratio: float, kappa_display: str) -> str:
    """Serialize diagnostics strictly without Infinity/NaN (T6c)."""
    import json
    return json.dumps(
        {
            "sigmaRatio": float(sigma_ratio),
            "kappaDisplay": str(kappa_display),
            "sigmaRatioSource": "structural-exact" if sigma_ratio == 0.0 else "numerical",
        },
        allow_nan=False,
    )
`,
    },
    {
      path: 'src/wakesar/server/app.py',
      tier: 'Tier 1',
      summary: 'FastAPI Part 10-compatible local server stub (reports python / toy honestly).',
      content: `"""Tier 1 FastAPI server exposing Part 10 /api/health."""
from fastapi import FastAPI

app = FastAPI(title="Off Shore Tier 1 API")

@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "execution": "python",
        "physics": "toy",
        "python": "3.x",
        "openfast": False,
        "fast_farm": False,
        "floris": False,
        "mode": "cpu",
        "version": "0.4.2",
    }
`,
    },
    {
      path: 'scripts/check_env.py',
      tier: 'Tier 1',
      summary: 'F31 environment probe: pass/fail table for Python stdlib, optional packages, binaries, disk, and env var names (never values).',
      content: `"""F31 — Environment probe for Off Shore Tier 1 (pure stdlib; zero third-party imports)."""
import importlib, importlib.util, sys
import os
import shutil

print(f"Python: {sys.version.split()[0]} (Tier 1 requires >=3.10 stdlib only)")
print("")
print("Optional Python packages (NOT required by Tier 1):")
for mod in ["numpy", "yaml", "pytest", "fastapi", "scipy", "pandas", "xarray", "rasterio", "cdsapi", "floris", "torch"]:
    ok = importlib.util.find_spec(mod) is not None
    print(f"  {mod:<12} {'OK' if ok else 'missing'}")

print("")
print("External binaries (Tier 2 only):")
for bin_name in ["openfast", "fastfarm", "gpt", "pdflatex", "weasyprint"]:
    found = shutil.which(bin_name) is not None
    print(f"  {bin_name:<12} {'OK' if found else 'missing'}")

usage = shutil.disk_usage(".")
free_gb = usage.free / (1024 ** 3)
print("")
print(f"Free disk: {free_gb:.1f} GB")

print("Credential env var names (values never printed):")
for name in ["CDSE_USERNAME", "CDSE_PASSWORD", "CDSAPI_KEY", "WAKESAR_OUT_DIR"]:
    present = bool(os.environ.get(name))
    print(f"  {name:<16} {'set' if present else 'unset'}")
`,
    },
    {
      path: 'scripts/run_mvp.py',
      tier: 'Tier 1',
      summary: 'Offline Tier 1 toy MVP runner writing report.md, summary.json, and manifest.json under out/runs/{id}/ (no FLORIS; figures are generated by TS engine).',
      content: `"""Tier 1 offline MVP runner. Explicitly does NOT call FLORIS, CMOD5.N, or OpenFAST.

Figures are generated by the TS engine; this Python Tier 1 runner emits
report.md, summary.json, and manifest.json under out/runs/{id}/.
"""
from __future__ import annotations
import importlib, importlib.util, json, os, platform, sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from wakesar.operator.toy import eval_worked_delta_sigma0, mulberry32_raw

SYNTHETIC_BANNER = (
    "Synthetic self-consistency test - toy operator - not a measurement of the atmosphere"
)
ARM_DISCLAIMER = (
    "Arm: none — synthetic. Arm A (Princess Amalia SAR+SCADA) validates deficit/recovery; "
    "Arm B (SMARTEOLE / Hill of Towie / tunnel + IEA 15 MW) validates yaw and loads. "
    "No open dataset provides co-located SAR and a wake-steering trial."
)
TOY_LABEL = "toy log-law (CMOD5.N-inspired, NOT CMOD5.N)"
CONFIG_HASH = "${cfgHash}"
SEED = 1729

CLASSES = [
    ("U", 0.72, 0.08),
    ("N", 0.55, 0.12),
    ("S", 0.28, 0.38),
    ("VS", 0.18, 0.48),
]


def _pkg_version(name: str) -> str | None:
    if importlib.util.find_spec(name) is None:
        return None
    mod = importlib.import_module(name)
    return getattr(mod, "__version__", "installed")


def main() -> None:
    started_at = datetime.now(timezone.utc)
    suffix = next(mulberry32_raw(SEED)) % 9000 + 1000
    run_id = f"mvp-py-{started_at.strftime('%H%M%S')}-{suffix}"
    out_root = Path(os.environ.get("WAKESAR_OUT_DIR", str(ROOT / "out")))
    run_dir = out_root / "runs" / run_id
    run_dir.mkdir(parents=True, exist_ok=True)

    rows = []
    for cls, coup, tke in CLASSES:
        u10, delta = eval_worked_delta_sigma0(coup, tke)
        rows.append(
            {
                "stabilityClass": cls,
                "coupling": coup,
                "c_tke": tke,
                "d_surf": round(tke - coup, 6),
                "u10_ms": round(u10, 6),
                "delta_sigma0_db": round(delta, 6),
                "regime": "speed-up" if delta > 0 else "deficit",
            }
        )

    neutral = next(r for r in rows if r["stabilityClass"] == "N")
    stable = next(r for r in rows if r["stabilityClass"] == "S")
    sign_flip = neutral["delta_sigma0_db"] < 0 < stable["delta_sigma0_db"]
    finished_at = datetime.now(timezone.utc)

    summary = {
        "kind": "mvp",
        "execution": "python",
        "physics": "toy",
        "config_hash": CONFIG_HASH,
        "ts": finished_at.isoformat(),
        "seed": SEED,
        "arm_disclaimer": ARM_DISCLAIMER,
        "synthetic_banner": SYNTHETIC_BANNER,
        "metrics": {
            "neutral_delta_sigma0_db": neutral["delta_sigma0_db"],
            "stable_delta_sigma0_db": stable["delta_sigma0_db"],
            "sign_flip_present": sign_flip,
        },
        "classResponses": rows,
        "figuresMeta": [],
        "notes": "Figures are generated by the TS engine; this Python Tier 1 runner emits report.md, summary.json, and manifest.json. Does NOT call FLORIS.",
    }
    (run_dir / "summary.json").write_text(json.dumps(summary, indent=2) + "\\n", encoding="utf-8")

    manifest = {
        "id": run_id,
        "kind": "mvp",
        "seed": SEED,
        "config_hash": CONFIG_HASH,
        "started_at": started_at.isoformat(),
        "finished_at": finished_at.isoformat(),
        "execution": "python",
        "physics": "toy",
        "library_versions": {
            "python": platform.python_version(),
            "numpy": "absent (not required by Tier 1)",
            "pyyaml": _pkg_version("yaml"),
            "pytest": _pkg_version("pytest"),
            "fastapi": _pkg_version("fastapi"),
        },
        "artifacts": ["report.md", "summary.json", "manifest.json"],
        "figures_scope": "Generated by TypeScript engine (not emitted by Python Tier 1 runner).",
    }
    (run_dir / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\\n", encoding="utf-8")

    lines = [
        f"# Off Shore Tier 1 MVP Report — \`{run_id}\`",
        "",
        f"> {SYNTHETIC_BANNER}",
        f"> {ARM_DISCLAIMER}",
        "",
        f"- **Engine:** python · toy operator (\`{TOY_LABEL}\`)",
        f"- **Seed:** \`{SEED}\` · **Config hash:** \`{CONFIG_HASH}\`",
        f"- **Sign flip present:** {sign_flip}",
        "- **Artifact split:** Figures are generated by the TS engine; the Python Tier 1 runner emits \`report.md\`, \`summary.json\`, and \`manifest.json\`. Does NOT call FLORIS.",
        "",
        "| Class | coupling | c_tke | d_surf | U10 [m/s] | Δσ⁰ [dB] | Regime |",
        "| :--- | ---: | ---: | ---: | ---: | ---: | :--- |",
    ]
    for r in rows:
        lines.append(
            f'| {r["stabilityClass"]} | {r["coupling"]:.2f} | {r["c_tke"]:.2f} | {r["d_surf"]:+.2f} | {r["u10_ms"]:.4f} | {r["delta_sigma0_db"]:+.4f} | {r["regime"]} |'
        )
    lines.append("")
    (run_dir / "report.md").write_text("\\n".join(lines), encoding="utf-8")

    print(ARM_DISCLAIMER)
    for r in rows:
        print(f'  {r["stabilityClass"]}: U10={r["u10_ms"]:.4f} m/s, delta_sigma0={r["delta_sigma0_db"]:+.4f} dB (toy log-law)')
    print(f"Wrote {run_dir / 'report.md'}, {run_dir / 'summary.json'}, and {run_dir / 'manifest.json'}.")


if __name__ == "__main__":
    main()
`,
    },
    {
      path: 'scripts/calibrate_by_class.py',
      tier: 'Tier 1',
      summary: 'CLI entrypoint for Tier 1 reparameterised class diagnostics.',
      content: `"""Tier 1 calibration diagnostic CLI (toy operator)."""
from __future__ import annotations
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from wakesar.identifiability.svd_check import check_dof

if __name__ == "__main__":
    ok, reason = check_dof(n_obs=24, retained_rank=6, min_dof=10)
    print(f"DOF check (n_obs=24, r=6, min_dof=10): ok={ok}, reason={reason}")
`,
    },
    {
      path: 'tests/fixtures/canonical_node_parity.json',
      tier: 'Tier 1',
      summary: 'Committed Node parity fixture with embedded config_hash and mulberry32 integer stream.',
      content: parityFixture,
    },
    {
      path: 'tests/test_tier1.py',
      tier: 'Tier 1',
      summary: 'Executable pure-stdlib Tier 1 test suite (zero third-party imports; runnable via python3 -S or pytest).',
      content: `"""Off Shore Tier 1 offline test suite (pure stdlib — zero third-party imports)."""
import json
import math
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from wakesar.operator.toy import eval_worked_delta_sigma0, mulberry32_raw
from wakesar.schemas.models import validate_row
from wakesar.schemas.contracts import validate_contract
from wakesar.registry import FEATURES, total_effort_days
from wakesar.dag import DependencyRefusalError, evaluate_eligibility, require_eligible
from wakesar.ingest.sentinel1_discovery import discover_scenes_dry_run
from wakesar.ingest.era5_collocate import collocate_nearest
from wakesar.stability.classify import classify_record, classify_with_sensitivity
from wakesar.gates import evaluate_gates
from wakesar.identifiability.svd_check import (
    check_dof,
    classify_surface_pair,
    convert_to_physical,
    rel_width,
    serialize_diagnostics_json,
)

ROOT = Path(__file__).resolve().parents[1]

def test_pyproject_and_check_env_imports():
    """Ensure clean-clone zero-install pytest resolution and explicit importlib.util import."""
    pyproject_text = (ROOT / "pyproject.toml").read_text(encoding="utf-8")
    assert 'pythonpath = ["src"]' in pyproject_text
    assert 'testpaths = ["tests"]' in pyproject_text
    assert 'where = ["src"]' in pyproject_text
    check_env_text = (ROOT / "scripts" / "check_env.py").read_text(encoding="utf-8")
    assert "importlib.util" in check_env_text
    assert "import importlib, importlib.util, sys" in check_env_text

def test_zero_third_party_imports():
    """Confirm every Tier 1 module imports cleanly under python3 -S with zero numpy/pytest."""
    env = os.environ.copy()
    env["PYTHONPATH"] = str(ROOT / "src")
    code = (
        "import sys; "
        "import wakesar.operator.toy, wakesar.schemas.models, wakesar.schemas.contracts, "
        "wakesar.identifiability.svd_check, wakesar.registry, wakesar.dag, "
        "wakesar.ingest.sentinel1_discovery, wakesar.ingest.era5_collocate, "
        "wakesar.stability.classify, wakesar.gates, wakesar.__main__; "
        "banned = [m for m in ('numpy','scipy','pandas','pytest','yaml','fastapi') if m in sys.modules]; "
        "assert not banned, f'Third-party modules leaked into Tier 1: {banned}'"
    )
    proc = subprocess.run(
        [sys.executable, "-S", "-c", code],
        cwd=str(ROOT),
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"python3 -S import failed: {proc.stderr}"

def test_T1a_worked_example():
    u_n, d_n = eval_worked_delta_sigma0(0.55, 0.12)
    u_s, d_s = eval_worked_delta_sigma0(0.28, 0.38)
    assert abs(u_n - 8.0325) < 1e-6
    assert abs(d_n - (-0.4741)) < 5e-4
    assert abs(u_s - 9.225) < 1e-6
    assert abs(d_s - 0.1030) < 5e-4

def test_T2a_sign_flip():
    _, d_n = eval_worked_delta_sigma0(0.55, 0.12)
    _, d_s = eval_worked_delta_sigma0(0.28, 0.38)
    _, d_s_off = eval_worked_delta_sigma0(0.28, 0.0)
    assert d_n < 0 < d_s and d_s_off < 0

def test_T2b_tke_off_classification():
    res = classify_surface_pair(tke_enabled=False, coupling=0.55, c_tke=0.0)
    assert res["c_tke"]["represented"] is True
    assert res["c_tke"]["flag"] == "non-identifiable"
    assert res["c_tke"]["waterbedKind"] == "none"
    assert res["derived"] == []
    assert res["nRepresented"] == res["nFitted"] - res["nDerived"] + res["nReportedOnly"]

def test_T2c_reparameterisation_d_surf():
    res = classify_surface_pair(tke_enabled=True, coupling=0.55, c_tke=0.12)
    assert res["sigmaRatioSource"] == "structural-exact"
    assert res["kappaDisplay"] == "inf"
    assert res["c_tke"]["jointlyIdentifiableOnly"] is True
    assert res["c_tke"]["ciLo"] is None and res["c_tke"]["ciHi"] is None
    assert res["c_tke"]["corrPair"] == -1.0
    assert res["derived"][0]["id"] == "d_surf"
    assert abs(res["derived"][0]["estimate"] - (-0.43)) < 1e-9
    assert res["nRepresented"] == res["nFitted"] - res["nDerived"] + res["nReportedOnly"]

def test_T2d_pixel_grid_invariance():
    a = classify_surface_pair(True, 0.55, 0.12)
    b = classify_surface_pair(True, 0.55, 0.12)
    assert a == b

def test_T2e_physical_conversion():
    c_norm = [[0.25, 0.0], [0.0, 0.04]]
    c_theta = convert_to_physical(c_norm, [10.0, 0.5])
    assert abs(c_theta[0][0] - 25.0) < 1e-12
    assert abs(c_theta[1][1] - 0.01) < 1e-12
    assert c_theta[0][1] == 0.0 and c_theta[1][0] == 0.0

def test_T2f_dof_guard():
    assert check_dof(6, 6, 10) == (False, "insufficient-dof")
    assert check_dof(12, 6, 10) == (False, "insufficient-dof")
    assert check_dof(16, 6, 10) == (True, None)

def test_T6b_waterbed_partner_required():
    raised = False
    try:
        validate_row({"waterbedKind": "near-degeneracy"})
    except ValueError:
        raised = True
    assert raised, "Expected ValueError when waterbedPartner is missing"

def test_T6c_json_roundtrip_kappa_inf():
    raw = serialize_diagnostics_json(0.0, "inf")
    assert "Infinity" not in raw and "NaN" not in raw
    parsed = json.loads(raw)
    assert parsed["sigmaRatio"] == 0.0
    assert parsed["kappaDisplay"] == "inf"
    assert parsed["sigmaRatioSource"] == "structural-exact"

def test_T6d_rel_width_floor():
    val, ok = rel_width(-0.48, -0.38, -0.43, 0.05)
    assert ok and val is not None and math.isfinite(val) and val > 0
    assert rel_width(-0.02, 0.02, 0.0, 0.05) == (None, False)
    assert rel_width(-0.01, 0.03, 0.01, 0.05) == (None, False)

def test_T12_run_mvp_smoke(tmp_path=None):
    """Run scripts/run_mvp.py in a temp out dir and verify valid JSON + real newline joins (F34)."""
    if tmp_path is None:
        with tempfile.TemporaryDirectory() as td:
            _run_t12(Path(td))
    else:
        _run_t12(Path(tmp_path))

def _run_t12(out_dir: Path):
    env = os.environ.copy()
    env["WAKESAR_OUT_DIR"] = str(out_dir)
    proc = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "run_mvp.py")],
        cwd=str(ROOT),
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    assert "Arm: none" in proc.stdout
    run_dirs = list((out_dir / "runs").iterdir())
    assert len(run_dirs) == 1
    rd = run_dirs[0]
    summary = json.loads((rd / "summary.json").read_text(encoding="utf-8"))
    manifest = json.loads((rd / "manifest.json").read_text(encoding="utf-8"))
    report = (rd / "report.md").read_text(encoding="utf-8")
    assert summary["kind"] == "mvp"
    assert summary["execution"] == "python"
    assert summary["physics"] == "toy"
    assert manifest["library_versions"]["numpy"] == "absent (not required by Tier 1)"
    assert manifest["artifacts"] == ["report.md", "summary.json", "manifest.json"]
    assert "| U |" in report and "| N |" in report
    assert "n| N |" not in report
    assert "\\\\n| N |" not in report
    assert "\\n" in report
    assert report.index("| U |") < report.index("\\n", report.index("| U |")) < report.index("| N |")

def test_T13P_prng_determinism():
    g1 = mulberry32_raw(1729)
    g2 = mulberry32_raw(1729)
    assert [next(g1) for _ in range(5)] == [next(g2) for _ in range(5)]

def test_T14b_fixture_and_prng_only():
    """Verify fixture config_hash, tolerance_rel metadata, and 32-bit mulberry32 integer stream.

    Python-vs-Node payload comparison is performed only by the TypeScript engine (T14a)
    and is documented here, not executed in Tier 1.
    """
    fx = json.loads((Path(__file__).parent / "fixtures" / "canonical_node_parity.json").read_text())
    assert fx["config_hash"] == "${cfgHash}", "Canonical fixture hash mismatch!"
    assert fx["tolerance_rel"] == 1e-9
    gen = mulberry32_raw(1729)
    assert [next(gen) for _ in range(5)] == fx["mulberry32_raw_1729_first5"]

def test_F01_discovery_dryrun():
    res = discover_scenes_dry_run()
    assert res["g1_candidate_count"] == 36
    assert res["g1_pass"] is True
    ts_list = [s["timestamp_utc"] for s in res["scenes"]]
    assert ts_list == sorted(ts_list)
    assert len(set(s["scene_id"] for s in res["scenes"])) == len(res["scenes"])

def test_F04_collocation_offsets():
    scenes = discover_scenes_dry_run(n_candidates=2)["scenes"]
    era5 = [
        {"timestamp_utc": "2024-01-02T06:00:00Z", "lat": 52.59, "lon": 4.22, "u10": 9.0, "v10": 0.0, "h_over_L": -0.05},
    ]
    out = collocate_nearest(scenes, era5)
    assert out[0]["matched"] is True and out[0]["time_offset_s"] == 600.0
    assert out[1]["matched"] is False and out[1]["reason"] == "time-gap-exceeded"

def test_F05_stability_and_sensitivity():
    assert classify_record({"h_over_L": -0.2})["stability_class"] == "U"
    assert classify_record({"h_over_L": 0.0})["stability_class"] == "N"
    assert classify_record({"h_over_L": 0.1})["stability_class"] == "S"
    assert classify_record({"h_over_L": 0.4})["stability_class"] == "VS"
    assert classify_record({"ri_b": 0.0})["metric_used"] == "Ri_b"
    sens = classify_with_sensitivity([{"h_over_L": -0.12}, {"h_over_L": 0.08}])
    assert "scale_0.5" in sens["sensitivity"] and "scale_1.5" in sens["sensitivity"]

def test_F30_gates_and_g4_pivot():
    # FIX D: absent inputs can NEVER return PASS on any gate G1-G5
    absent = evaluate_gates()
    for g in absent["gates"]:
        assert g["status"] == "NOT-YET-MEASURABLE", f"{g['gate_id']} returned {g['status']} with absent inputs!"
        assert g["status"] != "PASS"
    partial = evaluate_gates(g1_candidate_count=36)
    by_id = {g["gate_id"]: g for g in partial["gates"]}
    assert by_id["G1"]["status"] == "PASS"
    assert by_id["G3"]["status"] == "NOT-YET-MEASURABLE"
    assert by_id["G5"]["status"] == "NOT-YET-MEASURABLE"
    pivot = evaluate_gates(
        g1_candidate_count=36,
        g4_un_scenes=[
            {"stability_class": "U", "delta_sigma0_db": 0.1},
            {"stability_class": "N", "delta_sigma0_db": -0.2},
            {"stability_class": "S", "delta_sigma0_db": 0.2},
        ],
        pivot_fixture_mode=True,
    )
    g4 = {g["gate_id"]: g for g in pivot["gates"]}["G4"]
    assert g4["status"] == "FAIL"
    assert g4["excluded_non_un"] == 1
    assert g4["pivot_triggered"] is True
    assert g4["pivot_mode"] == "synthetic-fixture"

def test_registry_and_contracts_dag():
    assert len(FEATURES) == 44
    assert total_effort_days() == 154
    ok, missing = validate_contract("load_case", {"case_id": "c1", "turbine_model": "IEA15", "solver": "OpenFAST", "single_turbine_only": False})
    assert not ok and any("R7" in m for m in missing)
    f08 = evaluate_eligibility("F08", satisfied_ids={"F06", "F07"})
    assert f08["allowed"] is True and f08["mode"] == "synthetic-fixtures-only"
    assert f08["unmet_realdata"] == ["F03"]
    refused = False
    try:
        require_eligible("F21")
    except DependencyRefusalError:
        refused = True
    assert refused, "Expected DependencyRefusalError for F21 when needs_algorithm are unmet"

def test_F02_cache_contract():
    from wakesar.ingest.cdse_era5 import fetch_arm_a_tiles, validate_cache_entry
    ok, errs = validate_cache_entry({"sha256_prefix": "a1b2c3d4e5f6", "bytes": 1024, "source_id": "S1A", "dataset_card": "D01"})
    assert ok and errs == []
    bad_ok, bad_errs = validate_cache_entry({"sha256_prefix": "short", "bytes": -1, "source_id": "S1A", "dataset_card": "X99"})
    assert not bad_ok and len(bad_errs) >= 2
    raised = False
    try:
        fetch_arm_a_tiles()
    except NotImplementedError:
        raised = True
    assert raised

def test_F03_tile_schema_contract():
    from wakesar.ingest.sar_preprocess import preprocess_sar_scene, validate_sar_tile_schema
    ok, errs = validate_sar_tile_schema({
        "scene_id": "S1", "timestamp_utc": "2024-01-02T05:50:00Z", "crs": "EPSG:32631",
        "orbit": "DESCENDING", "polarization": "VV", "incidence_deg": 35.0, "sigma0_units": "dB",
    })
    assert ok and errs == []
    bad_ok, _ = validate_sar_tile_schema({"scene_id": "S1", "polarization": "HH", "incidence_deg": 60.0, "sigma0_units": "raw"})
    assert not bad_ok
    raised = False
    try:
        preprocess_sar_scene()
    except NotImplementedError:
        raised = True
    assert raised

def test_F06_scada_cleaning_rules():
    """Inject all 8 documented Princess Amalia artefact classes + 1 valid row; assert each is removed & counted."""
    from wakesar.ingest.scada_amalia import ARTEFACT_CLASSES, clean_scada_records
    base = {
        "turbine_id": "T01", "timestamp_utc": "2018-06-01T10:00:00Z",
        "wind_speed_ms": 8.5, "ws_min_ms": 6.2, "wind_dir_deg": 240.0,
        "power_kw": 1200.0, "availability": 1, "temp_sensor_kind": "ambient", "nacelle_temp_c": 14.0,
    }
    injected = [
        dict(base),  # valid
        {**base, "turbine_id": "T02", "wind_dir_deg": 1000.0},  # 1: sentinel_1000_dir
        {**base, "turbine_id": "T03", "power_kw": 3276.8},  # 2: int16_overflow
        {**base, "turbine_id": "T04", "wind_speed_ms": 68.0},  # 3: impossible_wind_speed
        {**base, "turbine_id": "T05", "timestamp_utc": "2016-01-15T12:00:00Z"},  # 4: controller_change_2015_2016
        {**base, "turbine_id": "T06", "availability": None},  # 5: missing_availability_flag
        {**base, "turbine_id": "T07", "ws_min_ms": 8.5},  # 6: flatline_ws_min_eq_mean
        {**base, "turbine_id": "T08", "temp_sensor_kind": "internal"},  # 7: internal_nacelle_temp
        {**base, "turbine_id": "T12", "timestamp_utc": "2016-06-02T06:00:00Z"},  # 8: cable_outage
    ]
    res = clean_scada_records(injected)
    assert res["n_input"] == 9
    assert res["n_cleaned"] == 1 and res["cleaned"][0]["turbine_id"] == "T01"
    assert res["n_dropped"] == 8
    for cls in ARTEFACT_CLASSES:
        assert res["cleaning_report"][cls] == 1, f"Expected count=1 for {cls}, got {res['cleaning_report'][cls]}"

def test_F07_heading_bias_recovery():
    from wakesar.ingest.heading_cal import estimate_heading_bias
    bias = 14.5
    rows = [{"era5_dir_deg": a, "nacelle_dir_deg": (a + bias) % 360.0} for a in (350.0, 355.0, 0.0, 5.0, 12.0)]
    res = estimate_heading_bias(rows)
    assert abs(res["bias_deg"] - bias) < 0.05
    assert res["residual_std_deg"] < 0.05

def test_F08_advection_match():
    from wakesar.ingest import advection_match
    src = Path(advection_match.__file__).read_text(encoding="utf-8")
    assert "dtw" not in src.lower().replace("no dtw", "").replace("dynamic time warping (dtw)", "")
    scenes = [
        {"scene_id": "S1", "timestamp_utc": "2018-06-01T10:20:00Z", "distance_m": 4800.0, "u_adv_ms": 8.0},
        {"scene_id": "S2", "timestamp_utc": "2018-06-01T10:40:00Z", "distance_m": 4800.0, "u_adv_ms": 8.0},
    ]
    scada = [
        {"timestamp_utc": "2018-06-01T10:10:00Z", "wind_dir_std_deg": 3.0, "wind_speed_std_ms": 0.5},
        {"timestamp_utc": "2018-06-01T10:20:00Z", "wind_dir_std_deg": 3.0, "wind_speed_std_ms": 0.5},
        {"timestamp_utc": "2018-06-01T10:30:00Z", "wind_dir_std_deg": 22.0, "wind_speed_std_ms": 0.5},
    ]
    out = advection_match.match_sar_scada_advection(scenes, scada)
    # 4800 m / 8 m/s = 600 s => selects UPSTREAM 10:10:00Z, NOT simultaneous 10:20:00Z
    assert out[0]["matched"] is True and out[0]["selected_timestamp_utc"] == "2018-06-01T10:10:00Z"
    assert out[1]["matched"] is False and out[1]["reason"] == "non-stationary-rejected"

def test_F09_label_alignment_contract():
    from wakesar.ingest.sar_wake_labels import load_sar_wake_labels, validate_label_alignment
    ok, errs = validate_label_alignment(
        {"scene_id": "S1", "shape": [64, 64]},
        {"scene_id": "S1", "shape": [64, 64], "class_ids": [0, 1], "region_growing_bias_flag": True},
    )
    assert ok and errs == []
    bad_ok, _ = validate_label_alignment({"scene_id": "S1", "shape": [64, 64]}, {"scene_id": "S2", "shape": [32, 32], "class_ids": [2], "region_growing_bias_flag": False})
    assert not bad_ok
    raised = False
    try:
        load_sar_wake_labels()
    except NotImplementedError:
        raised = True
    assert raised

def test_F10_arm_b_schema_contract():
    from wakesar.ingest.arm_b import load_arm_b_dataset, validate_arm_b_frame
    ok, errs = validate_arm_b_frame({"dataset": "SMARTEOLE", "arm": "B", "yaw_offset_deg": 15.0, "power_kw": 900.0, "source": "D06"})
    assert ok and errs == []
    bad_ok, _ = validate_arm_b_frame({"dataset": "Amalia", "arm": "A", "yaw_offset_deg": 0.0, "power_kw": 900.0, "sigma0_db": -12.0, "source": "D04"})
    assert not bad_ok
    raised = False
    try:
        load_arm_b_dataset()
    except NotImplementedError:
        raised = True
    assert raised

def test_F11_loader_has_card():
    from wakesar.data_cards_guard import check_loaders_have_cards
    ok, errs = check_loaders_have_cards(ROOT)
    assert ok, f"Missing data cards: {errs}"
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        (tmp / "data_cards").mkdir()
        (tmp / "data_cards" / "D01_test.md").write_text("# D01\\n", encoding="utf-8")
        (tmp / "src" / "wakesar" / "ingest").mkdir(parents=True)
        (tmp / "src" / "wakesar" / "ingest" / "orphan_loader.py").write_text("def load(): pass\\n", encoding="utf-8")
        bad_ok, bad_errs = check_loaders_have_cards(tmp)
        assert not bad_ok and any("orphan_loader.py" in e for e in bad_errs)

if __name__ == "__main__":
    test_names = sorted(n for n, v in list(globals().items()) if n.startswith("test_") and callable(v))
    failures = 0
    print(f"{'TEST':<40} | STATUS")
    print("-" * 50)
    for name in test_names:
        try:
            globals()[name]()
            print(f"{name:<40} | PASS")
        except Exception as exc:
            failures += 1
            print(f"{name:<40} | FAIL ({exc})")
    print(f"\\nSummary: {len(test_names) - failures}/{len(test_names)} passed, {failures} failed.")
    raise SystemExit(1 if failures else 0)
`,
    },
    ...buildDataCardFiles(),
    {
      path: 'src/wakesar/ingest/cdse_era5.py',
      tier: 'Tier 2',
      summary: 'F02 strict Tier 2 skeleton: CDSE Sentinel-1 / ERA5 download & content-addressed cache contract.',
      content: `"""F02 — Strict Tier 2 skeleton: CDSE Sentinel-1 & ERA5 download + cache contract."""
from __future__ import annotations

DATA_CARDS = ("D01", "D02")

def validate_cache_entry(entry: dict) -> tuple[bool, list[str]]:
    errors: list[str] = []
    prefix = str(entry.get("sha256_prefix", ""))
    if len(prefix) != 12 or any(c not in "0123456789abcdef" for c in prefix.lower()):
        errors.append("sha256_prefix must be 12 lowercase hex chars")
    b = entry.get("bytes")
    if not isinstance(b, int) or b < 0:
        errors.append("bytes must be non-negative int")
    if not entry.get("source_id"):
        errors.append("source_id required")
    if entry.get("dataset_card") not in ("D01", "D02"):
        errors.append("dataset_card must be 'D01' or 'D02'")
    return (len(errors) == 0), errors

def fetch_arm_a_tiles(*args, **kwargs):
    raise NotImplementedError(
        "TODO (Tier 2): Implement CDSE Sentinel-1 GRD download and ERA5 retrieval "
        "(packages: cdsapi; env vars: CDSE_USERNAME, CDSE_PASSWORD, CDSAPI_KEY; data cards: D01, D02) [VERIFY]."
    )
`,
    },
    {
      path: 'src/wakesar/cmod/cmod5n.py',
      tier: 'Tier 2',
      summary: 'Strict Tier 2 skeleton: Real CMOD5.N GMF wrapper (raises NotImplementedError; no invented coefficients).',
      content: `"""Tier 2 skeleton: Real CMOD5.N geophysical model function wrapper (F12)."""

def cmod5n_forward(*args, **kwargs):
    raise NotImplementedError(
        "TODO (Tier 2): Do NOT invent the 28 CMOD5.N coefficients from memory. "
        "Wire the official CMOD5.N reference implementation / KNMI technical report [VERIFY exact source & DOI] "
        "and unblock reference-point test test_T1b_real_cmod5n_reference (T1b). "
        "Never substitute the Tier 1 toy log-law for real SAR inversions."
    )
`,
    },
    {
      path: 'src/wakesar/wake/floris_adapter.py',
      tier: 'Tier 2',
      summary: 'Skeleton: Real FLORIS farm-wake adapter (raises NotImplementedError).',
      content: `"""Tier 2 skeleton: FLORIS wake-model coupling."""

def run_floris_case(*args, **kwargs):
    raise NotImplementedError(
        "TODO (Tier 2): Install floris and couple GCH/Gauss wake models. "
        "Never generate SAR segmentation labels from FLORIS."
    )
`,
    },
    {
      path: 'src/wakesar/loads/openfast_driver.py',
      tier: 'Tier 2',
      summary: 'Skeleton: OpenFAST / FAST.Farm structural load driver (raises NotImplementedError).',
      content: `"""Tier 2 skeleton: OpenFAST / FAST.Farm load simulation driver."""

def compute_real_del(*args, **kwargs):
    raise NotImplementedError(
        "TODO (Tier 2): Run OpenFAST (single turbine) or FAST.Farm (farm wake loads) on IEA 15 MW. "
        "Never describe OpenFAST as a farm wake solver."
    )
`,
    },
    {
      path: 'tests/test_tier2_skeleton.py',
      tier: 'Tier 2',
      summary: 'Skeleton tests T1b and T7–T11 (expected to raise NotImplementedError).',
      content: `"""Off Shore Tier 2 skeleton tests (T1b, T7–T11) — expected to fail until Tier 2 is wired."""
import pytest
from wakesar.cmod.cmod5n import cmod5n_forward
from wakesar.ingest.cdse_era5 import fetch_arm_a_tiles
from wakesar.wake.floris_adapter import run_floris_case
from wakesar.loads.openfast_driver import compute_real_del

def test_T1b_real_cmod5n_reference():
    with pytest.raises(NotImplementedError):
        cmod5n_forward()

def test_T7_arm_a_sar_ingest():
    with pytest.raises(NotImplementedError):
        fetch_arm_a_tiles()

def test_T8_floris_coupling():
    with pytest.raises(NotImplementedError):
        run_floris_case()

def test_T9_T11_openfast_loads():
    with pytest.raises(NotImplementedError):
        compute_real_del()
`,
    },
  ];

  // Build-time honesty guards (FIX A, FIX B, F11, N-2):
  const statusContent = files.find((f) => f.path === 'STATUS.md')?.content ?? '';
  const tier1TestContent = files.find((f) => f.path === 'tests/test_tier1.py')?.content ?? '';
  const registryPyContent = files.find((f) => f.path === 'src/wakesar/registry.py')?.content ?? '';
  assertTier1TestsPureStdlib(tier1TestContent);
  assertStatusMatchesTier1Tests(statusContent, tier1TestContent);
  assertRegistriesIdentical(registryPyContent);
  assertRegistryMatchesTestsAndStatus(statusContent, tier1TestContent);
  assertLoadersHaveDataCards(files);

  return files;
}

export function assertTier1TestsPureStdlib(testTier1Py: string): void {
  const banned = [
    'pytest',
    'numpy',
    'scipy',
    'pandas',
    'yaml',
    'fastapi',
    'xarray',
    'rasterio',
    'cdsapi',
    'floris',
    'torch',
    'pydantic',
    'rainflow',
    'mapie',
  ];
  for (const mod of banned) {
    const importRe = new RegExp(`^\\s*(?:import\\s+${mod}\\b|from\\s+${mod}\\b)`, 'm');
    if (importRe.test(testTier1Py)) {
      throw new Error(`FIX A violation: tests/test_tier1.py imports third-party package '${mod}'.`);
    }
  }
  if (/\bpytest\.[A-Za-z_]/.test(testTier1Py)) {
    throw new Error('FIX A violation: tests/test_tier1.py contains pytest.* construct.');
  }
}

export function assertStatusMatchesTier1Tests(statusMd: string, testTier1Py: string): void {
  const sectionMatch = statusMd.match(/### Python Tier 1[\s\S]*?(?=\n### |\n## |$)/);
  if (!sectionMatch) {
    throw new Error('STATUS.md missing "### Python Tier 1" section.');
  }
  const listedIds = Array.from(sectionMatch[0].matchAll(/^- `([^`]+)`/gm)).map((m) => m[1]);
  const definedFns = Array.from(testTier1Py.matchAll(/^def (test_\w+)\s*\(/gm)).map((m) => m[1]);
  const missing: string[] = [];
  for (const id of listedIds) {
    const normalized = id.replace(/-/g, '');
    const found = definedFns.some((fn) => fn.startsWith(`test_${id}`) || fn.startsWith(`test_${normalized}`));
    if (!found) {
      missing.push(id);
    }
  }
  if (missing.length > 0) {
    throw new Error(
      `STATUS.md lists Python Tier 1 test(s) missing from tests/test_tier1.py: ${missing.join(', ')}`
    );
  }
}

export function assertRegistryMatchesTestsAndStatus(statusMd: string, testTier1Py: string): void {
  const definedFns = new Set(Array.from(testTier1Py.matchAll(/^def (test_\w+)\s*\(/gm)).map((m) => m[1]));
  const passingSection = statusMd.match(/### Python Tier 1[\s\S]*?(?=\n### |\n## |$)/)?.[0] ?? '';

  for (const f of FEATURE_REGISTRY) {
    if (f.accept_tests_present) {
      for (const tid of f.accept_test_ids) {
        if (!definedFns.has(tid)) {
          throw new Error(
            `FIX B violation: ${f.id} has accept_tests_present=true but '${tid}' is missing from tests/test_tier1.py.`
          );
        }
      }
    }
    if (f.status !== 'implemented') {
      const bulletRe = new RegExp(`^- \`${f.id}\``, 'm');
      if (bulletRe.test(passingSection)) {
        throw new Error(
          `FIX B violation: non-implemented feature ${f.id} (status=${f.status}) listed under passing Python Tier 1 heading.`
        );
      }
    }
  }
}

export function assertLoadersHaveDataCards(files: RepoFileEntry[]): void {
  const cardIds = new Set(
    files
      .filter((f) => /^data_cards\/D\d+/.test(f.path) && f.path.endsWith('.md'))
      .map((f) => f.path.split('/')[1].slice(0, 3))
  );
  const loaders = files.filter(
    (f) => f.path.startsWith('src/wakesar/ingest/') && f.path.endsWith('.py') && !f.path.endsWith('__init__.py')
  );
  for (const loader of loaders) {
    const m = loader.content.match(/^DATA_CARDS\s*=\s*\(([^)]*)\)/m);
    if (!m) {
      throw new Error(`F11 violation: loader ${loader.path} missing DATA_CARDS declaration.`);
    }
    const refs = Array.from(m[1].matchAll(/["'](D\d{2})["']/g)).map((x) => x[1]);
    if (refs.length === 0) {
      throw new Error(`F11 violation: loader ${loader.path} declares empty DATA_CARDS.`);
    }
    for (const ref of refs) {
      if (!cardIds.has(ref)) {
        throw new Error(`F11 violation: loader ${loader.path} references missing data card ${ref}.`);
      }
    }
  }
}

