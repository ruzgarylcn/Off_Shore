/** Pure TypeScript linear algebra for column-scaled Jacobians and small symmetric eigensystems. */

export function gramMatrix(J: number[][]): number[][] {
  const n = J.length;
  const m = J[0]?.length ?? 0;
  const G: number[][] = Array.from({ length: m }, () => new Array(m).fill(0));
  for (let i = 0; i < n; i++) {
    const row = J[i];
    for (let a = 0; a < m; a++) {
      const ra = row[a];
      if (ra === 0) continue;
      for (let b = a; b < m; b++) {
        G[a][b] += ra * row[b];
      }
    }
  }
  for (let a = 0; a < m; a++) {
    for (let b = 0; b < a; b++) {
      G[a][b] = G[b][a];
    }
  }
  return G;
}

/** Deterministic sign orientation: largest-magnitude entry of each vector is positive. */
export function orientVector(v: number[]): number[] {
  let maxIdx = 0;
  let maxAbs = -1;
  for (let i = 0; i < v.length; i++) {
    const a = Math.abs(v[i]);
    if (a > maxAbs + 1e-15) {
      maxAbs = a;
      maxIdx = i;
    }
  }
  const sign = v[maxIdx] < 0 ? -1 : 1;
  return v.map((x) => {
    const val = x * sign;
    return Math.abs(val) < 1e-15 ? 0 : val;
  });
}

/** Symmetric Jacobi eigendecomposition returning eigenvalues descending and column eigenvectors. */
export function jacobiEigenSymmetric(A: number[][], maxSweeps = 120): {
  values: number[];
  vectors: number[][]; // vectors[j] is the j-th eigenvector
} {
  const n = A.length;
  if (n === 0) return { values: [], vectors: [] };
  const mat = A.map((r) => r.slice());
  const V: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))
  );

  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let maxOff = 0;
    let p = 0;
    let q = 1;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const val = Math.abs(mat[i][j]);
        if (val > maxOff) {
          maxOff = val;
          p = i;
          q = j;
        }
      }
    }
    if (maxOff < 1e-14) break;

    const app = mat[p][p];
    const aqq = mat[q][q];
    const apq = mat[p][q];
    const tau = (aqq - app) / (2 * apq);
    const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    mat[p][p] = app - t * apq;
    mat[q][q] = aqq + t * apq;
    mat[p][q] = 0;
    mat[q][p] = 0;

    for (let k = 0; k < n; k++) {
      if (k !== p && k !== q) {
        const mkp = mat[k][p];
        const mkq = mat[k][q];
        mat[k][p] = c * mkp - s * mkq;
        mat[p][k] = mat[k][p];
        mat[k][q] = s * mkp + c * mkq;
        mat[q][k] = mat[k][q];
      }
    }
    for (let k = 0; k < n; k++) {
      const vkp = V[k][p];
      const vkq = V[k][q];
      V[k][p] = c * vkp - s * vkq;
      V[k][q] = s * vkp + c * vkq;
    }
  }

  const pairs = Array.from({ length: n }, (_, j) => ({
    val: mat[j][j],
    vec: orientVector(V.map((row) => row[j])),
  }));
  pairs.sort((a, b) => b.val - a.val);

  return {
    values: pairs.map((p) => p.val),
    vectors: pairs.map((p) => p.vec),
  };
}

/** Right singular vectors and singular values via symmetric eigendecomposition of JᵀJ. */
export function computeRightSVD(J: number[][]): {
  singularValues: number[];
  vVectors: number[][]; // vVectors[j] is right singular vector j (descending σ)
  gram: number[][];
} {
  const G = gramMatrix(J);
  const { values, vectors } = jacobiEigenSymmetric(G);
  const singularValues = values.map((lam) => (lam > 0 ? Math.sqrt(lam) : 0));
  return { singularValues, vVectors: vectors, gram: G };
}

/** Truncated pseudo-inverse covariance C_norm = s² · V_r diag(1/σ_j²) V_rᵀ. */
export function truncatedCovariance(
  singularValues: number[],
  vVectors: number[][],
  retainedRank: number,
  s2: number
): number[][] {
  const m = vVectors[0]?.length ?? singularValues.length;
  const C: number[][] = Array.from({ length: m }, () => new Array(m).fill(0));
  for (let j = 0; j < retainedRank; j++) {
    const sv = singularValues[j];
    if (sv <= 0) continue;
    const w = s2 / (sv * sv);
    const v = vVectors[j];
    for (let a = 0; a < m; a++) {
      for (let b = 0; b < m; b++) {
        C[a][b] += w * v[a] * v[b];
      }
    }
  }
  return C;
}

/** Convert normalized covariance C_norm to physical units: C_theta = D · C_norm · D. */
export function convertCovarianceToPhysical(Cnorm: number[][], nominals: number[]): number[][] {
  const m = nominals.length;
  const Ctheta: number[][] = Array.from({ length: m }, () => new Array(m).fill(0));
  for (let a = 0; a < m; a++) {
    for (let b = 0; b < m; b++) {
      Ctheta[a][b] = nominals[a] * Cnorm[a][b] * nominals[b];
    }
  }
  return Ctheta;
}

/** Pairwise Pearson correlation matrix from column-scaled Jacobian columns. */
export function jacobianCorrelationMatrix(J: number[][]): number[][] {
  const G = gramMatrix(J);
  const m = G.length;
  const R: number[][] = Array.from({ length: m }, () => new Array(m).fill(0));
  const norms = G.map((row, i) => Math.sqrt(Math.max(row[i], 0)));
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < m; j++) {
      if (i === j) {
        R[i][j] = norms[i] > 1e-15 ? 1 : 0;
      } else if (norms[i] > 1e-15 && norms[j] > 1e-15) {
        const val = G[i][j] / (norms[i] * norms[j]);
        R[i][j] = Math.max(-1, Math.min(1, val));
      } else {
        R[i][j] = 0;
      }
    }
  }
  return R;
}

/** Vector dot product. */
export function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** Inverse standard normal CDF (Acklam's approximation, accurate to ~1.15e-9). */
export function normalQuantile(p: number): number {
  if (p <= 0 || p >= 1) return p <= 0 ? -8 : 8;
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.38357751867269e2, -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416,
  ];
  const plow = 0.02425;
  const phigh = 1 - plow;
  if (p < plow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (p <= phigh) {
    const q = p - 0.5;
    const r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return (
    -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  );
}

/** Cornish-Fisher approximation for Student-t quantile with dof df >= 4. */
export function tQuantile(p: number, dof: number): number {
  const z = normalQuantile(p);
  if (!Number.isFinite(dof) || dof > 500) return z;
  const g1 = (z * z * z + z) / (4 * dof);
  const g2 = (5 * Math.pow(z, 5) + 16 * z * z * z + 3 * z) / (96 * dof * dof);
  const g3 =
    (3 * Math.pow(z, 7) + 19 * Math.pow(z, 5) + 17 * z * z * z - 15 * z) /
    (384 * dof * dof * dof);
  return z + g1 + g2 + g3;
}
