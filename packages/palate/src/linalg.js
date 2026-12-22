// Cholesky without surprises: a pivot that is not safely positive is treated as "no information" (zero column),
// so nothing here can divide by ~0 or take the root of a negative number. No matrix is ever inverted.
const EPS = 1e-10;

/** Lower-triangular L with L Lᵀ ≈ A, for symmetric positive semi-definite A (array of rows). */
export function cholesky(A) {
  const L = A.map((row) => new Array(row.length).fill(0));
  for (let j = 0; j < A.length; j++) {
    let d = A[j][j];
    for (let k = 0; k < j; k++) d -= L[j][k] ** 2;
    if (!(d > EPS)) continue;
    L[j][j] = Math.sqrt(d);
    for (let i = j + 1; i < A.length; i++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = s / L[j][j];
    }
  }
  return L;
}

/** Solves L x = b. */
export function forward(L, b) {
  const x = new Array(b.length).fill(0);
  for (let i = 0; i < b.length; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i][k] * x[k];
    x[i] = L[i][i] > 0 ? s / L[i][i] : 0;
  }
  return x;
}

export const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
