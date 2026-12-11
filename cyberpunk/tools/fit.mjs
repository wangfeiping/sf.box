// Fit MediaPipe's canonical face mesh to hand-measured landmarks of the video frame.
// Weak-perspective pose fit (yaw/pitch/roll/scale/translation) + thin-plate-spline residual warp.
// usage: node tools/fit.mjs canonical_face_model.obj fit.json
import { readFileSync, writeFileSync } from 'node:fs';
const [objPath, outPath] = process.argv.slice(2);
const V = [], F = [];
for (const line of readFileSync(objPath, 'utf8').split('\n')) {
  const p = line.trim().split(/\s+/);
  if (p[0] === 'v') V.push([+p[1], +p[2], +p[3]]);
  if (p[0] === 'f') F.push(p.slice(1, 4).map(s => +s.split('/')[0] - 1));
}

// landmark index -> [x, y, weight] in source-image pixels (720x1280)
const L = {
  33: [90, 362, 1], 133: [276, 377, 1], 159: [205, 326, 1], 145: [205, 402, 1],
  362: [482, 406, 1], 386: [523, 365, 0.8], 374: [523, 423, 0.8],
  4: [530, 698, 1], 2: [485, 800, 0.7], 6: [450, 400, 0.4],
  61: [213, 990, 1], 291: [455, 963, 0.7], 13: [405, 984, 0.5], 14: [405, 989, 0.5],
  17: [400, 1080, 0.6], 0: [410, 915, 0.5],
};
const ids = Object.keys(L).map(Number);

function rot(yaw, pitch, roll) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  // R = Rz(roll) * Rx(pitch) * Ry(yaw)
  const Ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]];
  const Rx = [[1, 0, 0], [0, cp, -sp], [0, sp, cp]];
  const Rz = [[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]];
  const mul = (A, B) => A.map((r, i) => B[0].map((_, j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
  return mul(Rz, mul(Rx, Ry));
}
// model (y up, z toward camera) -> image (y down); z returned toward camera, in px
function project(prm, v) {
  const [yaw, pitch, roll, s, tx, ty, kx = 1, kz = 1] = prm;
  const R = rot(yaw, pitch, roll);
  v = [v[0] * kx, v[1], v[2] * kz];
  const x = R[0][0] * v[0] + R[0][1] * v[1] + R[0][2] * v[2];
  const y = R[1][0] * v[0] + R[1][1] * v[1] + R[1][2] * v[2];
  const z = R[2][0] * v[0] + R[2][1] * v[1] + R[2][2] * v[2];
  return [tx + s * x, ty - s * y, s * z];
}
function err(prm) {
  let e = 0;
  for (const i of ids) { const [x, y, w] = L[i]; const p = project(prm, V[i]); e += w * ((p[0] - x) ** 2 + (p[1] - y) ** 2); }
  // keep the shape close to the canonical proportions
  const kx = prm[6] ?? 1, kz = prm[7] ?? 1;
  return e + 4000 * ((kx - 1) ** 2 + (kz - 1) ** 2);
}
// Nelder-Mead
function nm(f, x0, step, iters = 20000) {
  const n = x0.length;
  let S = [x0.slice()];
  for (let i = 0; i < n; i++) { const x = x0.slice(); x[i] += step[i]; S.push(x); }
  let fs = S.map(f);
  for (let k = 0; k < iters; k++) {
    const ord = fs.map((v, i) => i).sort((a, b) => fs[a] - fs[b]); S = ord.map(i => S[i]); fs = ord.map(i => fs[i]);
    const c = Array(n).fill(0); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += S[i][j] / n;
    const xr = c.map((v, j) => v + (v - S[n][j])); const fr = f(xr);
    if (fr < fs[0]) { const xe = c.map((v, j) => v + 2 * (v - S[n][j])); const fe = f(xe); if (fe < fr) { S[n] = xe; fs[n] = fe; } else { S[n] = xr; fs[n] = fr; } }
    else if (fr < fs[n - 1]) { S[n] = xr; fs[n] = fr; }
    else { const xc = c.map((v, j) => v + 0.5 * (S[n][j] - v)); const fc = f(xc);
      if (fc < fs[n]) { S[n] = xc; fs[n] = fc; } else { for (let i = 1; i <= n; i++) { S[i] = S[i].map((v, j) => S[0][j] + 0.5 * (v - S[0][j])); fs[i] = f(S[i]); } } }
  }
  return S[0];
}
let best = null;
for (const y0 of [0.2, 0.4, 0.6]) for (const p0 of [-0.2, 0, 0.2]) {
  const r = nm(err, [y0, p0, 0, 75, 300, 600, 1, 1], [0.1, 0.1, 0.05, 5, 20, 20, 0.1, 0.1], 12000);
  if (!best || err(r) < err(best)) best = r;
}
const rms = Math.sqrt((err(best) - 4000 * ((best[6] - 1) ** 2 + (best[7] - 1) ** 2)) / ids.reduce((a, i) => a + L[i][2], 0));
console.log('pose yaw/pitch/roll(deg) scale tx ty kx kz:', best.slice(0, 3).map(v => (v * 180 / Math.PI).toFixed(1)), best.slice(3).map(v => v.toFixed(2)), 'rms px', rms.toFixed(1));
for (const i of ids) { const p = project(best, V[i]); console.log(i, 'fit', p[0].toFixed(0), p[1].toFixed(0), 'want', L[i][0], L[i][1]); }

// thin-plate spline on the residuals so the measured landmarks are hit exactly
const P = ids.map(i => project(best, V[i]));
const D = ids.map((i, k) => [L[i][0] - P[k][0], L[i][1] - P[k][1]]);
const U = (r2) => (r2 < 1e-9 ? 0 : r2 * Math.log(r2) * 0.5);
const n = ids.length, N = n + 3;
const A = Array.from({ length: N }, () => Array(N).fill(0));
for (let a = 0; a < n; a++) {
  for (let b = 0; b < n; b++) A[a][b] = U((P[a][0] - P[b][0]) ** 2 + (P[a][1] - P[b][1]) ** 2) + (a === b ? 400 : 0); // regularised
  A[a][n] = 1; A[a][n + 1] = P[a][0]; A[a][n + 2] = P[a][1];
  A[n][a] = 1; A[n + 1][a] = P[a][0]; A[n + 2][a] = P[a][1];
}
function solve(M, b) {
  const m = M.map((r, i) => [...r, b[i]]); const k = m.length;
  for (let c = 0; c < k; c++) {
    let p = c; for (let r = c + 1; r < k; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < k; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let j = c; j <= k; j++) m[r][j] -= f * m[c][j]; }
  }
  return m.map((r, i) => r[k] / r[i]);
}
const wx = solve(A, [...D.map(d => d[0]), 0, 0, 0]);
const wy = solve(A, [...D.map(d => d[1]), 0, 0, 0]);
const tps = (w, x, y) => { let s = w[n] + w[n + 1] * x + w[n + 2] * y; for (let a = 0; a < n; a++) s += w[a] * U((x - P[a][0]) ** 2 + (y - P[a][1]) ** 2); return s; };
const out = V.map(v => { const p = project(best, v); return [+(p[0] + tps(wx, p[0], p[1])).toFixed(2), +(p[1] + tps(wy, p[0], p[1])).toFixed(2), +p[2].toFixed(2)]; });
writeFileSync(outPath, JSON.stringify({ pose: best, verts: out, tris: F, canonical: V }));
console.log('wrote', out.length, 'verts', F.length, 'tris');
