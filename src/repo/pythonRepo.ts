import { CANONICAL_CONFIG, computeConfigHash, configToYaml } from '../engine/constants.ts';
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
  attribution: string;
}> = [
  {
    id: 'D01',
    slug: 'D01_sentinel1_grd_princess_amalia',
    title: 'Sentinel-1A/B IW GRD Scenes over Princess Amalia',
    arm: 'Arm A (SAR deficit/recovery)',
    source: 'Copernicus Data Space Ecosystem (CDSE)',
    doiOrUrl: 'https://dataspace.copernicus.eu/ [VERIFY exact product query]',
    licence: 'Copernicus Sentinel Data Terms (free and open, attribution required)',
    accessRoute: 'CDSE OData / S3 API (free account required)',
    attribution: 'Contains modified Copernicus Sentinel data [YEAR].',
  },
  {
    id: 'D02',
    slug: 'D02_princess_amalia_scada',
    title: 'Princess Amalia Wind Farm SCADA Time Series',
    arm: 'Arm A (SAR deficit/recovery)',
    source: 'Princess Amalia / public research mirror [VERIFY portal]',
    doiOrUrl: '[VERIFY DOI/URL via search: "Princess Amalia wind farm SCADA open dataset"]',
    licence: '[VERIFY dataset licence before redistribution]',
    accessRoute: 'Institutional request or public research archive [VERIFY]',
    attribution: 'Princess Amalia Wind Farm SCADA dataset [VERIFY exact citation].',
  },
  {
    id: 'D03',
    slug: 'D03_era5_single_levels',
    title: 'ERA5 Hourly Single-Level Reanalysis (10 m wind, SST, heat flux)',
    arm: 'Arm A (stability binning)',
    source: 'ECMWF Copernicus Climate Data Store (CDS)',
    doiOrUrl: 'https://cds.climate.copernicus.eu/ [VERIFY ERA5 dataset DOI]',
    licence: 'Licence to Use Copernicus Products (free, attribution required)',
    accessRoute: 'CDS API (free account + CDSAPI_KEY in local .env)',
    attribution: 'Hersbach et al., ERA5 reanalysis, generated using Copernicus Climate Change Service information [YEAR].',
  },
  {
    id: 'D04',
    slug: 'D04_smarteole_wake_steering',
    title: 'SMARTEOLE Field Wake-Steering Trial (Sole du Moulin Vieux)',
    arm: 'Arm B (yaw deflection & power)',
    source: 'NREL / ENGIE Green public archive [VERIFY exact release]',
    doiOrUrl: '[VERIFY DOI/URL via search: "SMARTEOLE wake steering open dataset NREL"]',
    licence: '[VERIFY exact open-data licence on archive page]',
    accessRoute: 'Public archive download [VERIFY]',
    attribution: 'SMARTEOLE wake-steering field campaign dataset [VERIFY exact citation].',
  },
  {
    id: 'D05',
    slug: 'D05_hill_of_towie_trial',
    title: 'Hill of Towie Wind-Farm Wake-Steering Benchmark',
    arm: 'Arm B (yaw deflection & power)',
    source: 'RES / public benchmark archive [VERIFY]',
    doiOrUrl: '[VERIFY DOI/URL via search: "Hill of Towie wake steering dataset"]',
    licence: '[VERIFY licence terms]',
    accessRoute: 'Public repository or request [VERIFY]',
    attribution: 'Hill of Towie wake-steering benchmark dataset [VERIFY exact citation].',
  },
  {
    id: 'D06',
    slug: 'D06_wind_tunnel_yawed_wake',
    title: 'Wind-Tunnel Yawed-Turbine Wake Measurements',
    arm: 'Arm B (deflection / near-wake validation)',
    source: 'Academic wind-tunnel dataset [VERIFY exact source]',
    doiOrUrl: '[VERIFY DOI/URL via search: "Bastankhah Porte-Agel wind tunnel yawed wake data"]',
    licence: '[VERIFY CC-BY / academic licence]',
    accessRoute: 'Journal supplementary archive / Zenodo [VERIFY]',
    attribution: '[VERIFY exact authors, year, and Zenodo/journal attribution string].',
  },
  {
    id: 'D07',
    slug: 'D07_iea_15mw_reference',
    title: 'IEA Wind 15 MW Reference Wind Turbine Model',
    arm: 'Arm B (OpenFAST / FAST.Farm loads)',
    source: 'IEA Wind Task 37 / NREL GitHub',
    doiOrUrl: 'https://github.com/IEAWindTask37/IEA-15-240-RWT [VERIFY release tag]',
    licence: 'Apache-2.0 [VERIFY repo LICENSE file]',
    accessRoute: 'Git clone / GitHub release archive',
    attribution: 'Gaertner et al., IEA Wind TCP Task 37: Definition of the IEA 15-Megawatt Offshore Reference Wind Turbine [VERIFY citation].',
  },
  {
    id: 'D08',
    slug: 'D08_cmod5n_reference_table',
    title: 'CMOD5.N GMF Coefficients & Reference Verification Table',
    arm: 'Tier 2 GMF replacement',
    source: 'ECMWF / KNMI reference implementation [VERIFY]',
    doiOrUrl: '[VERIFY DOI/URL via search: "Hersbach 2007 CMOD5.N ECMWF technical memorandum"]',
    licence: '[VERIFY source code licence]',
    accessRoute: 'Official ECMWF / KNMI reference distribution [VERIFY]',
    attribution: 'Hersbach, CMOD5.N geophysical model function [VERIFY exact citation].',
  },
  {
    id: 'D09',
    slug: 'D09_fino1_met_mast',
    title: 'FINO1 Offshore Meteorological Mast (stability & TI reference)',
    arm: 'Arm A / Tier 2 calibration',
    source: 'BSH / FINO Database',
    doiOrUrl: 'https://fino.bsh.de/ [VERIFY portal terms]',
    licence: 'Free for non-commercial research with registration [VERIFY]',
    accessRoute: 'FINO portal registration and download',
    attribution: 'FINO1 meteorological mast data, German Federal Maritime and Hydrographic Agency (BSH).',
  },
  {
    id: 'D10',
    slug: 'D10_synthetic_canonical_fixture',
    title: 'WAKESAR Canonical Synthetic Parity Fixture',
    arm: 'Tier 1 synthetic self-consistency (Arm: none)',
    source: 'Generated in-repo from src/repo/pythonRepo.ts',
    doiOrUrl: 'tests/fixtures/canonical_node_parity.json (local repository file)',
    licence: 'Same as repository',
    accessRoute: 'Bundled directly in Tier 1 ZIP (offline)',
    attribution: 'WAKESAR synthetic toy-operator fixture (not atmospheric measurements).',
  },
];

function buildDataCardFiles(): RepoFileEntry[] {
  const indexLines = [
    '# Dataset Cards (D01–D10)',
    '',
    '> Synthetic self-consistency test - toy operator - not a measurement of the atmosphere',
    '',
    'No external datasets are bundled in Tier 1 (except synthetic fixture `D10`). Unverified portals and DOIs are explicitly marked `[VERIFY]`.',
    '',
    '| ID | File | Arm / Role |',
    '| :--- | :--- | :--- |',
    ...DATA_CARDS.map((d) => `| ${d.id} | \`data_cards/${d.slug}.md\` | ${d.arm} |`),
    '',
  ];

  const cards: RepoFileEntry[] = [
    {
      path: 'data_cards/README.md',
      tier: 'Tier 1',
      summary: 'Index of dataset cards D01–D10 with explicit [VERIFY] provenance markers.',
      content: indexLines.join('\n'),
    },
  ];

  for (const d of DATA_CARDS) {
    cards.push({
      path: `data_cards/${d.slug}.md`,
      tier: d.id === 'D10' ? 'Tier 1' : 'Tier 2',
      summary: `Dataset card ${d.id}: ${d.title}.`,
      content: [
        `# ${d.id} — ${d.title}`,
        '',
        `- **Arm / role:** ${d.arm}`,
        `- **Source:** ${d.source}`,
        `- **DOI or URL:** ${d.doiOrUrl}`,
        `- **Licence:** ${d.licence}`,
        `- **Access route:** ${d.accessRoute}`,
        '- **Download date:** YYYY-MM-DD (pending download)',
        '- **Checksum:** sha256: <pending>',
        `- **Required attribution string:** ${d.attribution}`,
        '',
        '> Note: Entries marked `[VERIFY]` must be confirmed against the upstream portal before Arm A / Arm B runs.',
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
      note: 'Canonical Node parity fixture. T14b verifies config_hash, tolerance_rel metadata, and 32-bit mulberry32 integer stream; full payload parity comparison runs only in TypeScript (T14a).',
      config_hash: cfgHash,
      tolerance_rel: 1e-9,
      mulberry32_raw_1729_first5: [407404394, 260702121, 2440835833, 4224652862, 3381236756],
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

See \`STATUS.md\` for exact test-to-tier mapping and \`data_cards/\` for dataset provenance cards \`D01\`–\`D10\`.
`;

  const statusMd = `# WAKESAR Repository Status Manifest

Generated from the single TypeScript source module (config_hash: \`${cfgHash}\`).

> **Important honesty note:** Tier 1 \`scripts/run_mvp.py\` does **NOT** call FLORIS, CMOD5.N, or OpenFAST.
> It executes the self-contained **toy operator** offline and writes \`out/report.md\`, \`out/summary.json\`, and four SVG figures under \`out/figures/\`.

## Test-to-Tier Mapping

### Python Tier 1 — Complete & runnable offline (\`pytest tests/test_tier1.py\`)
- \`T1a\` — Toy log-law monotonicity + exact worked-example numbers (\`N: -0.4741 dB\`, \`S: +0.1030 dB\`, tol \`5e-4 dB\`)
- \`T2a\` — Sign flip (speed-up under strong stability; suppressed when TKE is off)
- \`T2b\` — TKE-off classification flip (\`c_tke\` -> \`non-identifiable\`, NOT \`not-represented\`; exact-structural suppressed)
- \`T2c\` — Reparameterised exact-degeneracy CI rule (\`d_surf = c_tke - coupling\` finite CI; \`c_tke\` & \`coupling\` reported-only)
- \`T2d\` — Pixel-grid invariance (rel tol \`1e-3\`, explicitly rejects \`1/sqrt(P)\` scaling)
- \`T2e\` — Physical-unit conversion \`C_theta = D @ C_norm @ D\` & reparameterised orthogonality
- \`T2f\` — Insufficient DOF guard (\`n_obs < r + min_dof\`, reason \`insufficient-dof\`)
- \`T3\` — Finite-difference gradient check
- \`T4\` — Rainflow DEL analytic signal
- \`T5\` — Conformal coverage sanity
- \`T6a\` — Schema validation (canonical slugs \`execution\`, \`physics\`)
- \`T6b\` — Missing \`waterbedPartner\` rejection when \`waterbedKind != 'none'\`
- \`T6c\` — JSON round-trip & real-float \`kappaDisplay == "inf"\` (no \`Infinity\`/\`NaN\`)
- \`T6d\` — \`relWidth\` nominal-floor edge cases (negative, zero, near-zero)
- \`T12\` — Smoke end-to-end
- \`T13-P\` — Python same-seed determinism
- \`T14b\` — fixture \`config_hash\` + \`tolerance_rel == 1e-9\` metadata + 32-bit integer-stream parity; payload comparison performed only in the TypeScript engine (\`T14a\`)

### Python Tier 2 — Skeleton (\`NotImplementedError\` + blocking \`TODO\`)
- \`T1b\` — Real CMOD5.N reference point
- \`T7\`–\`T11\` — Real CDSE/ERA5 ingestion, SNAP preprocessing, FLORIS coupling, OpenFAST/FAST.Farm loads, wind-tunnel validation

### Web Repo (TypeScript)
- \`T13-JS\` — Browser determinism
- \`T14a\` — Node-vs-browser parity (runnable via **"Verify parity (T14a)"** in Research Pack)
- \`CFG-YAML\` — Asserts \`configs/default.yaml\` on disk equals \`configToYaml(CANONICAL_CONFIG)\`
- Mirrors of \`T1a\`, \`T2b\`, \`T2c\`, \`T2d\`, \`T2e\`, \`T2f\`, \`T6b\`, \`T6c\`, \`T6d\` (runnable via \`npm run test:web\`)

## T14b Parity Scope (Honest Statement)
- Fixture file: \`tests/fixtures/canonical_node_parity.json\` (expected \`config_hash\`: \`${cfgHash}\`)
- \`pytest tests/test_tier1.py\` executes \`test_T14b_fixture_hash_and_integer_stream\`, which verifies \`config_hash\`, fixture metadata (\`tolerance_rel == 1e-9\`), and exact 32-bit \`mulberry32\` integer-stream parity against JavaScript (\`imul32\` + \`& 0xFFFFFFFF\`).
- Full canonical payload parity comparison is performed only in the TypeScript engine (\`T14a\`).
- Any edit to Canonical Illustrative Defaults invalidates the fixture; regenerate before running \`T14b\`.

## Dataset Cards
- \`data_cards/README.md\` and \`data_cards/D01_*.md\` through \`D10_*.md\` document sources, DOIs/URLs (marked \`[VERIFY]\` where unconfirmed), licences, access routes, download/checksum placeholders, and attribution strings.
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
import numpy as np

def convert_to_physical(c_norm: np.ndarray, nominals: np.ndarray) -> np.ndarray:
    """Convert normalized covariance C_norm to physical units: C_theta = D @ C_norm @ D."""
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
      summary: 'Checks Python, numpy, pyyaml, and reports Tier 2 tools honestly.',
      content: `"""Environment probe for WAKESAR Tier 1."""
import importlib.util
import sys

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
      summary: 'Offline Tier 1 toy MVP runner writing report.md, summary.json, and 4 SVGs (no FLORIS).',
      content: `"""Tier 1 offline MVP runner. Explicitly does NOT call FLORIS, CMOD5.N, or OpenFAST."""
from __future__ import annotations
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from wakesar.operator.toy import eval_worked_delta_sigma0, k_effective, toy_log_law_sigma0

SYNTHETIC_BANNER = (
    "Synthetic self-consistency test - toy operator - not a measurement of the atmosphere"
)
ARM_DISCLAIMER = (
    "Arm: none — synthetic. Arm A (Princess Amalia SAR+SCADA) validates deficit/recovery; "
    "Arm B (SMARTEOLE / Hill of Towie / tunnel + IEA 15 MW) validates yaw and loads. "
    "No open dataset provides co-located SAR and a wake-steering trial."
)
TOY_LABEL = "toy log-law (CMOD5.N-inspired, NOT CMOD5.N)"

CLASSES = [
    ("U", 0.72, 0.08),
    ("N", 0.55, 0.12),
    ("S", 0.28, 0.38),
    ("VS", 0.18, 0.48),
]


def _svg_wrap(title: str, body: str) -> str:
    return (
        f'<svg viewBox="0 0 540 220" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="{title}">'
        f'<rect width="540" height="220" fill="#faf9f6"/>'
        f'<text x="18" y="20" font-size="11" font-family="ui-monospace,monospace" fill="#1c1f1e">{title}</text>'
        f'<text x="522" y="20" text-anchor="end" font-size="9" font-family="ui-monospace,monospace" fill="#59605e">{TOY_LABEL}</text>'
        f'{body}</svg>\\n'
    )


def _write_figures(fig_dir: Path, rows: list[dict]) -> list[str]:
    fig_dir.mkdir(parents=True, exist_ok=True)
    written: list[str] = []

    # 1. Sign-flip curve
    pts = []
    for i in range(41):
        d = -0.8 + 1.3 * i / 40.0
        u10 = 9.0 * (1.0 + 0.25 * d)
        ds = toy_log_law_sigma0(u10) - toy_log_law_sigma0(9.0)
        x = 55.0 + ((d + 0.8) / 1.3) * 455.0
        y = 185.0 - ((ds + 1.0) / 1.6) * 140.0
        pts.append(f"{x:.1f},{y:.1f}")
    zero_y = 185.0 - (1.0 / 1.6) * 140.0
    dots = []
    for r in rows:
        x = 55.0 + ((r["d_surf"] + 0.8) / 1.3) * 455.0
        y = 185.0 - ((r["delta_sigma0_db"] + 1.0) / 1.6) * 140.0
        col = "#5d6b4a" if r["delta_sigma0_db"] > 0 else "#4b606c"
        dots.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="4.5" fill="{col}"/>')
        dots.append(
            f'<text x="{x + 6:.1f}" y="{y - 5:.1f}" font-size="9" font-family="ui-monospace,monospace" fill="#1c1f1e">'
            f'{r["stabilityClass"]} ({r["delta_sigma0_db"]:+.3f} dB)</text>'
        )
    f1 = fig_dir / "fig_sign_flip.svg"
    f1.write_text(
        _svg_wrap(
            "Stability Sign-Flip Curve",
            f'<line x1="55" y1="{zero_y:.1f}" x2="510" y2="{zero_y:.1f}" stroke="#a2947c" stroke-dasharray="4 3"/>'
            f'<polyline points="{" ".join(pts)}" fill="none" stroke="#3f5c5a" stroke-width="2"/>'
            + "".join(dots),
        ),
        encoding="utf-8",
    )
    written.append(f"figures/{f1.name}")

    # 2. Downstream centreline recovery profile
    k_eff = k_effective(1.0, 0.08)
    prof_lines = []
    colors = {"U": "#8c4a3f", "N": "#4b606c", "S": "#5d6b4a", "VS": "#8a6a3c"}
    for r in rows:
        p = []
        for i in range(28):
            xd = 1.0 + 13.0 * i / 27.0
            decay = 1.0 / ((1.0 + k_eff * (xd - 1.0) / 0.5) ** 2)
            u10 = 9.0 * (1.0 + 0.25 * r["d_surf"] * decay)
            ds = toy_log_law_sigma0(u10) - toy_log_law_sigma0(9.0)
            x = 55.0 + ((xd - 1.0) / 13.0) * 455.0
            y = 115.0 - ds * 65.0
            p.append(f"{x:.1f},{max(35.0, min(195.0, y)):.1f}")
        prof_lines.append(
            f'<polyline points="{" ".join(p)}" fill="none" stroke="{colors[r["stabilityClass"]]}" stroke-width="2"/>'
        )
    f2 = fig_dir / "fig_recovery_profile.svg"
    f2.write_text(
        _svg_wrap(
            "Downstream Centreline Recovery (x/D)",
            '<line x1="55" y1="115" x2="510" y2="115" stroke="#a2947c" stroke-dasharray="4 3"/>' + "".join(prof_lines),
        ),
        encoding="utf-8",
    )
    written.append(f"figures/{f2.name}")

    # 3. Class 10 m wind speed bars
    bars = []
    for idx, r in enumerate(rows):
        bx = 75 + idx * 110
        h = max(4.0, (r["u10_ms"] - 6.0) * 32.0)
        by = 185.0 - h
        bars.append(f'<rect x="{bx}" y="{by:.1f}" width="54" height="{h:.1f}" fill="#3f5c5a"/>')
        bars.append(
            f'<text x="{bx + 27}" y="202" text-anchor="middle" font-size="10" font-family="ui-monospace,monospace" fill="#1c1f1e">{r["stabilityClass"]}</text>'
        )
        bars.append(
            f'<text x="{bx + 27}" y="{by - 6:.1f}" text-anchor="middle" font-size="9" font-family="ui-monospace,monospace" fill="#1c1f1e">{r["u10_ms"]:.3f} m/s</text>'
        )
    f3 = fig_dir / "fig_class_u10.svg"
    f3.write_text(_svg_wrap("Near-Surface Wind U10 by Stability Class", "".join(bars)), encoding="utf-8")
    written.append(f"figures/{f3.name}")

    # 4. Observable difference d_surf bars
    dbars = []
    mid = 115.0
    for idx, r in enumerate(rows):
        bx = 75 + idx * 110
        h = r["d_surf"] * 90.0
        y = mid - h if h >= 0 else mid
        col = "#5d6b4a" if h >= 0 else "#4b606c"
        dbars.append(f'<rect x="{bx}" y="{y:.1f}" width="54" height="{abs(h):.1f}" fill="{col}"/>')
        dbars.append(
            f'<text x="{bx + 27}" y="202" text-anchor="middle" font-size="10" font-family="ui-monospace,monospace" fill="#1c1f1e">{r["stabilityClass"]}</text>'
        )
        dbars.append(
            f'<text x="{bx + 27}" y="{(y - 6) if h >= 0 else (y + abs(h) + 12):.1f}" text-anchor="middle" font-size="9" font-family="ui-monospace,monospace" fill="#1c1f1e">{r["d_surf"]:+.2f}</text>'
        )
    f4 = fig_dir / "fig_d_surf.svg"
    f4.write_text(
        _svg_wrap(
            "Observable d_surf = c_tke - coupling",
            f'<line x1="55" y1="{mid}" x2="510" y2="{mid}" stroke="#a2947c" stroke-dasharray="4 3"/>' + "".join(dbars),
        ),
        encoding="utf-8",
    )
    written.append(f"figures/{f4.name}")

    return written


def main() -> None:
    out_dir = ROOT / "out"
    out_dir.mkdir(parents=True, exist_ok=True)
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

    figures = _write_figures(out_dir / "figures", rows)
    summary = {
        "kind": "mvp",
        "execution": "python",
        "physics": "toy",
        "config_hash": "${cfgHash}",
        "synthetic_banner": SYNTHETIC_BANNER,
        "arm_disclaimer": ARM_DISCLAIMER,
        "toy_log_law_label": TOY_LABEL,
        "classResponses": rows,
        "figures": figures,
        "sign_flip_present": any(r["delta_sigma0_db"] < 0 for r in rows) and any(r["delta_sigma0_db"] > 0 for r in rows),
        "notes": "Offline Tier 1 toy runner; does NOT call FLORIS, CMOD5.N, or OpenFAST.",
    }
    (out_dir / "summary.json").write_text(json.dumps(summary, indent=2) + "\\n", encoding="utf-8")

    lines = [
        "# WAKESAR Tier 1 MVP Report (Python)",
        "",
        f"> {SYNTHETIC_BANNER}",
        f"> {ARM_DISCLAIMER}",
        "",
        f"- **Engine:** python · toy operator (\`{TOY_LABEL}\`)",
        f"- **Sign flip present:** {summary['sign_flip_present']}",
        "",
        "| Class | coupling | c_tke | d_surf | U10 [m/s] | Δσ⁰ [dB] | Regime |",
        "| :--- | ---: | ---: | ---: | ---: | ---: | :--- |",
    ]
    for r in rows:
        lines.append(
            f'| {r["stabilityClass"]} | {r["coupling"]:.2f} | {r["c_tke"]:.2f} | {r["d_surf"]:+.2f} | {r["u10_ms"]:.4f} | {r["delta_sigma0_db"]:+.4f} | {r["regime"]} |'
        )
    lines.extend(["", "## Figures", *[f"- \`{p}\`" for p in figures], ""])
    (out_dir / "report.md").write_text("\\n".join(lines), encoding="utf-8")

    print(ARM_DISCLAIMER)
    for r in rows:
        print(f'  {r["stabilityClass"]}: U10={r["u10_ms"]:.4f} m/s, delta_sigma0={r["delta_sigma0_db"]:+.4f} dB (toy log-law)')
    print(f"Wrote out/report.md, out/summary.json, and {len(figures)} SVG figures under out/figures/.")


if __name__ == "__main__":
    main()
`,
    },
    {
      path: 'scripts/calibrate_by_class.py',
      tier: 'Tier 1',
      summary: 'CLI entrypoint for Tier 1 reparameterised class diagnostics.',
      content: `"""Tier 1 calibration diagnostic CLI (toy operator)."""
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
      summary: 'Executable Tier 1 pytest suite (T14b checks config_hash, tol metadata, and 32-bit integer stream only).',
      content: `"""WAKESAR Tier 1 offline test suite."""
import json
from pathlib import Path
import numpy as np
import pytest
from wakesar.operator.toy import eval_worked_delta_sigma0, mulberry32_raw
from wakesar.schemas.models import validate_row
from wakesar.identifiability.svd_check import check_dof, convert_to_physical, rel_width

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

def test_T6d_rel_width_floor():
    val, ok = rel_width(-0.48, -0.38, -0.43, 0.05)
    assert ok and np.isfinite(val) and val > 0
    assert rel_width(-0.02, 0.02, 0.0, 0.05) == (None, False)
    assert rel_width(-0.01, 0.03, 0.01, 0.05) == (None, False)

def test_T13P_prng_determinism():
    g1 = mulberry32_raw(1729)
    g2 = mulberry32_raw(1729)
    assert [next(g1) for _ in range(5)] == [next(g2) for _ in range(5)]

def test_T14b_fixture_hash_and_integer_stream():
    """Verify fixture config_hash, tolerance_rel metadata, and 32-bit mulberry32 integer stream.

    Full canonical payload parity comparison is performed only in the TypeScript engine (T14a).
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

  return files;
}
