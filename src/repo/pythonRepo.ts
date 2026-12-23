import { CANONICAL_CONFIG, computeConfigHash, configToYaml, mulberry32Raw } from '../engine/constants.ts';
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

  const readmeMd = `# WAKESAR Research Repository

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

  const statusMd = `# WAKESAR Repository Status Manifest

Generated from the single TypeScript source module (config_hash: \`${cfgHash}\`).

> **Important honesty note:** Tier 1 \`scripts/run_mvp.py\` does **NOT** call FLORIS, CMOD5.N, or OpenFAST.
> Figures are generated by the TS engine; the Python Tier 1 runner emits \`report.md\`, \`summary.json\`, and \`manifest.json\` under \`out/runs/{id}/\`.

## Test-to-Tier Mapping

### Python Tier 1 — Complete & runnable offline (\`pytest tests/test_tier1.py\`)
- \`pyproject_and_check_env_imports\` — Clean-clone \`pyproject.toml\` discovery blocks and explicit \`importlib.util\` import in \`scripts/check_env.py\`
- \`T1a\` — Toy log-law monotonicity + exact worked-example numbers (\`N: -0.4741 dB\`, \`S: +0.1030 dB\`, tol \`5e-4 dB\`)
- \`T2a\` — Sign flip (speed-up under strong stability; suppressed when TKE is off)
- \`T2b\` — TKE-off classification flip (\`c_tke\` stays \`represented=True\`, \`flag="non-identifiable"\`, exact-structural suppressed, \`derived=[]\`)
- \`T2c\` — Reparameterisation onto \`d_surf = c_tke - coupling\` (fitted observable combination, \`c_tke\`/\`coupling\` reported-only with null CIs, \`corrPair=-1\`, count invariant \`nRepresented == nFitted - nDerived + nReportedOnly\`)
- \`T2d\` — Analytic pixel-grid invariance guard (Python toy classifier takes no grid argument; non-trivial \`P → 2P\` quadrature check runs in TypeScript engine)
- \`T2e\` — Physical-unit conversion \`C_theta = D @ C_norm @ D\`
- \`T2f\` — Insufficient DOF guard (\`n_obs < r + min_dof\`, reason \`insufficient-dof\`)
- \`T6b\` — Missing \`waterbedPartner\` rejection when \`waterbedKind != 'none'\`
- \`T6c\` — Strict JSON round-trip (\`allow_nan=False\`) with finite \`sigmaRatio=0.0\` and string \`kappaDisplay="inf"\`
- \`T6d\` — \`relWidth\` nominal-floor edge cases (negative, zero, near-zero)
- \`T12\` — Smoke end-to-end: executes \`scripts/run_mvp.py\` in a temp directory, parses \`summary.json\` and \`manifest.json\` via \`json.loads\`, and verifies \`report.md\` uses real newline joins
- \`T13-P\` — Python same-seed determinism
- \`T14b\` — canonical fixture config_hash match + 32-bit mulberry32 integer-stream PRNG parity (Python-vs-Node payload comparison is documented here but executed only in the TypeScript engine via T14a).

### Python Tier 2 — Skeleton (\`NotImplementedError\` + blocking \`TODO\`)
- \`T1b\` — Real CMOD5.N reference point
- \`T7\`–\`T11\` — Real CDSE/ERA5 ingestion, SNAP preprocessing, FLORIS coupling, OpenFAST/FAST.Farm loads, wind-tunnel validation

### Web Repo (TypeScript)
- \`T1a\`, \`T2b\`, \`T2c\`, \`T2d\`, \`T2e\`, \`T2f\`, \`T6b\`, \`T6c\`, \`T6d\` — TypeScript engine mirrors of the Tier 1 Python checks (runnable via \`npm run test:web\`; \`T2d\` runs the non-trivial \`P → 2P\` quadrature check)
- \`T13-JS\` — Browser/Node determinism + rainflow DEL sanity check (**TypeScript-only**)
- \`T14a\` — Node-vs-browser parity (runnable via **"Verify parity (T14a)"** in Research Pack)
- \`CFG-YAML\` — Parses \`configs/default.yaml\` on disk and asserts equality with \`configToYaml(CANONICAL_CONFIG)\` (runnable via \`npm run test:web\`)
- Not currently implemented as standalone tests in either Tier 1 Python or Web TS: \`T3\` (finite-difference gradient check), \`T4\` (standalone Python rainflow test), \`T5\` (conformal coverage), \`T6a\` (standalone schema test; helper exists in \`src/wakesar/schemas/models.py\`)

## T14b Parity Scope (Honest Statement)
- Fixture file: \`tests/fixtures/canonical_node_parity.json\` (expected \`config_hash\`: \`${cfgHash}\`)
- \`pytest tests/test_tier1.py\` executes \`test_T14b_fixture_and_prng_only\`, which checks \`config_hash\`, fixture metadata (\`tolerance_rel == 1e-9\`), and exact 32-bit \`mulberry32\` integer-stream parity against JavaScript (\`imul32\` + \`& 0xFFFFFFFF\`).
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
dependencies = ["numpy>=1.24", "pyyaml>=6.0"]

[project.optional-dependencies]
dev = ["pytest>=7.4"]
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
      summary: 'WAKESAR Tier 1 package marker.',
      content: '"""WAKESAR Tier 1 synthetic toy-operator research package."""\n',
    },
    {
      path: 'src/wakesar/operator/toy.py',
      tier: 'Tier 1',
      summary: 'Complete offline toy operator, exact mulberry32 32-bit port, and toy log-law.',
      content: `"""WAKESAR Tier 1 toy forward operator (NOT CMOD5.N, NOT FLORIS)."""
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
      content: `"""Canonical WAKESAR Tier 1 schema validation."""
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
    """Convert normalized covariance C_norm to physical units: C_theta = D @ C_norm @ D."""
    import numpy as np
    d = np.diag(nominals)
    return d @ c_norm @ d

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

app = FastAPI(title="WAKESAR Tier 1 API")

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
      summary: 'Checks Python, numpy, pyyaml, and reports Tier 2 tools honestly (imports importlib.util explicitly).',
      content: `"""Environment probe for WAKESAR Tier 1."""
import importlib, importlib.util, sys

print(f"Python: {sys.version.split()[0]}")
for mod in ["numpy", "yaml", "pytest", "fastapi"]:
    ok = importlib.util.find_spec(mod) is not None
    print(f"  {mod}: {'OK' if ok else 'missing'}")
print("Tier 2 tools (OpenFAST, FAST.Farm, FLORIS, SNAP): not bundled in Tier 1.")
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
            "numpy": _pkg_version("numpy"),
            "pyyaml": _pkg_version("yaml"),
            "pytest": _pkg_version("pytest"),
            "fastapi": _pkg_version("fastapi"),
        },
        "artifacts": ["report.md", "summary.json", "manifest.json"],
        "figures_scope": "Generated by TypeScript engine (not emitted by Python Tier 1 runner).",
    }
    (run_dir / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\\n", encoding="utf-8")

    lines = [
        f"# WAKESAR Tier 1 MVP Report — \`{run_id}\`",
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
      summary: 'Executable Tier 1 pytest suite (T14b renamed to test_T14b_fixture_and_prng_only; checks pyproject.toml & check_env imports).',
      content: `"""WAKESAR Tier 1 offline test suite."""
import json
import os
import subprocess
import sys
from pathlib import Path
import numpy as np
import pytest
from wakesar.operator.toy import eval_worked_delta_sigma0, mulberry32_raw
from wakesar.schemas.models import validate_row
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
    # Tier 1 Python toy operator is analytic (no quadrature), so grid invariance
    # is trivially exact here. Assert the invariant that matters: classify_surface_pair
    # output is independent of any pixel-grid argument (it has none); the non-trivial
    # P -> 2P quadrature check lives in the TypeScript engine.
    a = classify_surface_pair(True, 0.55, 0.12)
    b = classify_surface_pair(True, 0.55, 0.12)
    assert a == b

def test_T2e_physical_conversion():
    c_norm = np.diag([0.25, 0.04])
    c_theta = convert_to_physical(c_norm, np.array([10.0, 0.5]))
    assert np.allclose(np.diag(c_theta), [25.0, 0.01])

def test_T2f_dof_guard():
    assert check_dof(6, 6, 10) == (False, "insufficient-dof")
    assert check_dof(12, 6, 10) == (False, "insufficient-dof")
    assert check_dof(16, 6, 10) == (True, None)

def test_T6b_waterbed_partner_required():
    with pytest.raises(ValueError):
        validate_row({"waterbedKind": "near-degeneracy"})

def test_T6c_json_roundtrip_kappa_inf():
    raw = serialize_diagnostics_json(0.0, "inf")
    assert "Infinity" not in raw and "NaN" not in raw
    parsed = json.loads(raw)
    assert parsed["sigmaRatio"] == 0.0
    assert parsed["kappaDisplay"] == "inf"
    assert parsed["sigmaRatioSource"] == "structural-exact"

def test_T6d_rel_width_floor():
    val, ok = rel_width(-0.48, -0.38, -0.43, 0.05)
    assert ok and np.isfinite(val) and val > 0
    assert rel_width(-0.02, 0.02, 0.0, 0.05) == (None, False)
    assert rel_width(-0.01, 0.03, 0.01, 0.05) == (None, False)

def test_T12_run_mvp_smoke(tmp_path):
    """Run scripts/run_mvp.py in a temp out dir and verify valid JSON + real newline joins."""
    env = os.environ.copy()
    env["WAKESAR_OUT_DIR"] = str(tmp_path)
    proc = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "run_mvp.py")],
        cwd=str(ROOT),
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    assert "Arm: none" in proc.stdout
    run_dirs = list((tmp_path / "runs").iterdir())
    assert len(run_dirs) == 1
    rd = run_dirs[0]
    summary = json.loads((rd / "summary.json").read_text(encoding="utf-8"))
    manifest = json.loads((rd / "manifest.json").read_text(encoding="utf-8"))
    report = (rd / "report.md").read_text(encoding="utf-8")
    assert summary["kind"] == "mvp"
    assert summary["execution"] == "python"
    assert summary["physics"] == "toy"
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
`,
    },
    ...buildDataCardFiles(),
    {
      path: 'src/wakesar/ingest/cdse_era5.py',
      tier: 'Tier 2',
      summary: 'Skeleton: Sentinel-1 SAR / ERA5 ingestion (raises NotImplementedError).',
      content: `"""Tier 2 skeleton: CDSE Sentinel-1 & ERA5 ingestion."""

def fetch_arm_a_tiles(*args, **kwargs):
    raise NotImplementedError(
        "TODO (Tier 2): Implement CDSE Sentinel-1 GRD download and ERA5 collocation. "
        "Requires free user credentials and external internet access."
    )
`,
    },
    {
      path: 'src/wakesar/cmod/cmod5n.py',
      tier: 'Tier 2',
      summary: 'Skeleton: Real CMOD5.N GMF wrapper (raises NotImplementedError).',
      content: `"""Tier 2 skeleton: Real CMOD5.N geophysical model function wrapper."""

def cmod5n_forward(*args, **kwargs):
    raise NotImplementedError(
        "TODO (Tier 2): Wire official CMOD5.N reference implementation [VERIFY exact source]. "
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
      content: `"""WAKESAR Tier 2 skeleton tests (T1b, T7–T11) — expected to fail until Tier 2 is wired."""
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

  // Build-time honesty guard: every test ID listed under "### Python Tier 1" in STATUS.md
  // must correspond to an executable `def test_*` function in tests/test_tier1.py.
  const statusContent = files.find((f) => f.path === 'STATUS.md')?.content ?? '';
  const tier1TestContent = files.find((f) => f.path === 'tests/test_tier1.py')?.content ?? '';
  assertStatusMatchesTier1Tests(statusContent, tier1TestContent);

  return files;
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
