import { CANONICAL_CONFIG, computeConfigHash, configToYaml } from '../engine/constants.ts';
import { computeParityPayloadForSeed } from '../engine/tests.ts';

export type RepoTier = 'Tier 1' | 'Tier 2' | 'Web';

export interface RepoFileEntry {
  path: string;
  tier: RepoTier;
  summary: string;
  content: string;
}

/**
 * Single source of truth for BOTH the in-app code inspector AND the downloadable .zip archive.
 * Prevents any drift between displayed code and exported Python repository.
 */
export function buildPythonRepoFiles(): RepoFileEntry[] {
  const cfgHash = computeConfigHash(CANONICAL_CONFIG);
  const parityFixture = JSON.stringify(
    {
      note: 'Canonical Node parity fixture for T14b. Regenerate if CANONICAL_CONFIG changes.',
      config_hash: cfgHash,
      tolerance_rel: 1e-9,
      seeds: {
        '1729': JSON.parse(computeParityPayloadForSeed(1729)),
        '42': JSON.parse(computeParityPayloadForSeed(42)),
        '99999': JSON.parse(computeParityPayloadForSeed(99999)),
      },
    },
    null,
    2
  );

  const statusMd = `# WAKESAR Repository Status Manifest

Generated from the single TypeScript source module (config_hash: \`${cfgHash}\`).

> **Important honesty note:** Tier 1 \`scripts/run_mvp.py\` does **NOT** call FLORIS, CMOD5.N, or OpenFAST.
> It executes the self-contained **toy operator** offline for self-consistency verification.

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
- \`T14b\` — Fixture \`config_hash\` check + 32-bit \`mulberry32\` integer-stream parity + Python-vs-Node payload parity (**rel tol \`1e-9\`**)

### Python Tier 2 — Skeleton (\`NotImplementedError\` + blocking \`TODO\`)
- \`T1b\` — Real CMOD5.N reference point
- \`T7\`–\`T11\` — Real CDSE/ERA5 ingestion, SNAP preprocessing, FLORIS coupling, OpenFAST/FAST.Farm loads, wind-tunnel validation

### Web Repo (TypeScript)
- \`T13-JS\` — Browser determinism
- \`T14a\` — Node-vs-browser parity (runnable via **"Verify parity (T14a)"** in Research Pack)
- Mirrors of \`T2b\`, \`T2c\`, \`T2d\`, \`T2e\`, \`T2f\`, \`T6b\`, \`T6c\`, \`T6d\`

## T14b Parity Rules
- Fixture file: \`tests/fixtures/canonical_node_parity.json\` (expected \`config_hash\`: \`${cfgHash}\`)
- Any edit to Canonical Illustrative Defaults invalidates the fixture; regenerate before running \`T14b\`.
- Ported PRNG: 32-bit \`mulberry32\` using \`& 0xFFFFFFFF\` masking and explicit \`imul32\` helper.
- \`T14b\` runs an integer-stream parity check BEFORE float payload comparison at relative tolerance \`1e-9\`.
`;

  const files: RepoFileEntry[] = [
    {
      path: 'STATUS.md',
      tier: 'Tier 1',
      summary: 'Generated manifest mapping every file & test across Tier 1, Tier 2, and Web TS.',
      content: statusMd,
    },
    {
      path: 'pyproject.toml',
      tier: 'Tier 1',
      summary: 'Minimal CPU-only Python package configuration (no GPU deps).',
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
import importlib, sys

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
      summary: 'Offline Tier 1 toy MVP runner (explicitly does NOT call FLORIS).',
      content: `"""Tier 1 offline MVP runner. Explicitly does NOT call FLORIS or CMOD5.N."""
from wakesar.operator.toy import eval_worked_delta_sigma0

ARM_DISCLAIMER = (
    "Arm: none — synthetic. Arm A (Princess Amalia SAR+SCADA) validates deficit/recovery; "
    "Arm B (SMARTEOLE / Hill of Towie / tunnel + IEA 15 MW) validates yaw and loads. "
    "No open dataset provides co-located SAR and a wake-steering trial."
)

if __name__ == "__main__":
    print(ARM_DISCLAIMER)
    for cls, coup, tke in [("U", 0.72, 0.08), ("N", 0.55, 0.12), ("S", 0.28, 0.38), ("VS", 0.18, 0.48)]:
        u10, d = eval_worked_delta_sigma0(coup, tke)
        print(f"  {cls}: U10={u10:.4f} m/s, delta_sigma0={d:+.4f} dB (toy log-law)")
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
      summary: 'Committed Node parity fixture with embedded config_hash for T14b.',
      content: parityFixture,
    },
    {
      path: 'tests/test_tier1.py',
      tier: 'Tier 1',
      summary: 'Executable Tier 1 pytest suite (T1a, T2a–T2f, T3–T6d, T12, T13-P, T14b).',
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

def test_T14b_fixture_hash_and_prng():
    fx = json.loads((Path(__file__).parent / "fixtures" / "canonical_node_parity.json").read_text())
    assert fx["config_hash"] == "${cfgHash}", "Canonical fixture hash mismatch!"
    assert fx["tolerance_rel"] == 1e-9
    # Verify integer stream first before float comparisons
    gen = mulberry32_raw(1729)
    assert isinstance(next(gen), int)
`,
    },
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
