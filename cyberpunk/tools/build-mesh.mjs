// Build the complete, left-right symmetric face model from the fit:
//   - geometry: the fitted right half (the half the video shows) mirrored onto the left half
//   - texture: a full UV skin map (MediaPipe canonical UV layout) baked from the video frame:
//       visible skin is taken from the frame, the hidden left side from the mirrored right side
//       (without copying the circuit implant), and what neither side shows is filled from the
//       surrounding skin (push-pull)
// Outputs assets/face-mesh.js, assets/face-skin.jpg and assets/skin-data.js (data URI of the skin).
//
// usage: node tools/build-mesh.mjs fit.json canonical_face_model.obj assets/face.jpg assets/
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const [fitPath, objPath, imgPath, outDir] = process.argv.slice(2);
const { pose, verts: fitted, tris } = JSON.parse(readFileSync(fitPath, 'utf8'));
const IMG_W = 720, IMG_H = 1280, ATLAS = 2048;

// ---------------------------------------------------------------- canonical model + UVs
const C = [], VT = [], vtOf = [];
for (const line of readFileSync(objPath, 'utf8').split('\n')) {
  const p = line.trim().split(/\s+/);
  if (p[0] === 'v') C.push([+p[1], +p[2], +p[3]]);
  if (p[0] === 'vt') VT.push([+p[1], +p[2]]);
  if (p[0] === 'f') for (const s of p.slice(1)) { const [v, t] = s.split('/').map(n => +n - 1); vtOf[v] = t; }
}
const N = C.length;
const UV = C.map((_, i) => VT[vtOf[i]]);                       // u right, v up
const mirror = C.map((c, i) => {
  let best = -1, bd = 1e9;
  for (let j = 0; j < N; j++) { const d = (C[j][0] + c[0]) ** 2 + (C[j][1] - c[1]) ** 2 + (C[j][2] - c[2]) ** 2; if (d < bd) { bd = d; best = j; } }
  return best;
});

// ---------------------------------------------------------------- pose (weak perspective)
const [yaw, pitch, roll, s, tx, ty, kx = 1, kz = 1] = pose;
const mul3 = (A, B) => A.map(r => B[0].map((_, j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
const R = mul3([[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]], mul3([[1, 0, 0], [0, cp, -sp], [0, sp, cp]], [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]));
const toImg = (c) => {           // canonical -> image px + depth toward the camera
  const v = [c[0] * kx, c[1], c[2] * kz];
  const r = [0, 1, 2].map(k => R[k][0] * v[0] + R[k][1] * v[1] + R[k][2] * v[2]);
  return [tx + s * r[0], ty - s * r[1], s * r[2]];
};
const fromImg = (p) => {         // inverse of toImg
  const q = [(p[0] - tx) / s, -(p[1] - ty) / s, p[2] / s];
  const r = [0, 1, 2].map(k => R[0][k] * q[0] + R[1][k] * q[1] + R[2][k] * q[2]);   // R^T q
  return [r[0] / kx, r[1], r[2] / kz];
};

// ---------------------------------------------------------------- symmetric geometry
const fitC = fitted.map(fromImg);                              // fitted shape in canonical space
const symC = C.map((c, i) => {
  if (Math.abs(c[0]) < 1e-3) return [0, fitC[i][1], fitC[i][2]];               // midline
  if (c[0] < 0) return fitC[i];                                                  // right half: as fitted
  const m = fitC[mirror[i]]; return [-m[0], m[1], m[2]];                         // left half: mirrored
});
const symImg = symC.map(toImg);

// ---------------------------------------------------------------- the frame
const photo = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', imgPath, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 });
const px = (x, y, k) => photo[(y * IMG_W + x) * 3 + k] / 255;
function sample(img, x, y) {
  if (x < 0 || y < 0 || x > IMG_W - 1 || y > IMG_H - 1) return null;
  const x0 = Math.min(Math.floor(x), IMG_W - 2), y0 = Math.min(Math.floor(y), IMG_H - 2), fx = x - x0, fy = y - y0;
  return [0, 1, 2].map(k => (img(x0, y0, k) * (1 - fx) + img(x0 + 1, y0, k) * fx) * (1 - fy) + (img(x0, y0 + 1, k) * (1 - fx) + img(x0 + 1, y0 + 1, k) * fx) * fy);
}
// box-blurred copy (to lift the loose hair strands off the skin)
const blur = new Float32Array(IMG_W * IMG_H * 3);
{
  const r = 4, tmp = new Float32Array(IMG_W * IMG_H * 3);
  for (let y = 0; y < IMG_H; y++) for (let x = 0; x < IMG_W; x++) for (let k = 0; k < 3; k++) {
    let a = 0, n = 0; for (let d = -r; d <= r; d++) { const xx = x + d; if (xx >= 0 && xx < IMG_W) { a += px(xx, y, k); n++; } }
    tmp[(y * IMG_W + x) * 3 + k] = a / n;
  }
  for (let y = 0; y < IMG_H; y++) for (let x = 0; x < IMG_W; x++) for (let k = 0; k < 3; k++) {
    let a = 0, n = 0; for (let d = -r; d <= r; d++) { const yy = y + d; if (yy >= 0 && yy < IMG_H) { a += tmp[(yy * IMG_W + x) * 3 + k]; n++; } }
    blur[(y * IMG_W + x) * 3 + k] = a / n;
  }
}
const pxBlur = (x, y, k) => blur[(y * IMG_W + x) * 3 + k];
const luma = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function faceEdge(y) {
  const mix = (a, b, t) => a + (b - a) * t;
  let e = 560;
  e = mix(e, 590, smooth(0, 300, y)); e = mix(e, 572, smooth(300, 520, y)); e = mix(e, 528, smooth(720, 900, y));
  e = mix(e, 478, smooth(900, 1000, y)); e = mix(e, 450, smooth(1000, 1100, y)); e = mix(e, 405, smooth(1100, 1280, y));
  return e;
}
const CIRCUIT = [[0, 640], [60, 655], [140, 630], [190, 602], [230, 592], [270, 572], [310, 560], [360, 546], [410, 520], [470, 500], [492, 505]];
function distToCircuit(x, y) {
  let best = 1e9;
  for (let k = 0; k < CIRCUIT.length - 1; k++) {
    const [ax, ay] = CIRCUIT[k], [bx, by] = CIRCUIT[k + 1];
    const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    best = Math.min(best, Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t));
  }
  return best;
}
// zone of the loose strands lying across the nose and cheek
function strandZone(x, y) {
  const ax = 600, ay = 520, bx = 415, by = 1000;
  const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
  return 1 - smooth(55, 95, Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t));
}

// ---------------------------------------------------------------- depth buffer of the symmetric mesh
const zbuf = new Float32Array(IMG_W * IMG_H).fill(-1e9);
for (const [a, b, c] of tris) {
  const A = symImg[a], B = symImg[b], Cc = symImg[c];
  const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], Cc[0]))), x1 = Math.min(IMG_W - 1, Math.ceil(Math.max(A[0], B[0], Cc[0])));
  const y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], Cc[1]))), y1 = Math.min(IMG_H - 1, Math.ceil(Math.max(A[1], B[1], Cc[1])));
  const det = (B[1] - Cc[1]) * (A[0] - Cc[0]) + (Cc[0] - B[0]) * (A[1] - Cc[1]); if (Math.abs(det) < 1e-9) continue;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const l1 = ((B[1] - Cc[1]) * (x - Cc[0]) + (Cc[0] - B[0]) * (y - Cc[1])) / det, l2 = ((Cc[1] - A[1]) * (x - Cc[0]) + (A[0] - Cc[0]) * (y - Cc[1])) / det, l3 = 1 - l1 - l2;
    if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
    const z = l1 * A[2] + l2 * B[2] + l3 * Cc[2]; const o = y * IMG_W + x; if (z > zbuf[o]) zbuf[o] = z;
  }
}
const zAt = (x, y) => { const xi = Math.round(x), yi = Math.round(y); return (xi < 0 || yi < 0 || xi >= IMG_W || yi >= IMG_H) ? -1e9 : zbuf[yi * IMG_W + xi]; };

// how trustworthy the frame is at an image point on the surface (0..1) and what colour it has there
function look(p, nz, keepCircuit) {
  const c = sample((x, y, k) => px(x, y, k), p[0], p[1]); if (!c) return [0, null];
  let w = smooth(0.08, 0.3, nz);                                         // faces the camera
  w *= 1 - smooth(4, 14, zAt(p[0], p[1]) - p[2]);                          // not hidden behind the nose
  w *= 1 - smooth(faceEdge(p[1]) - 30, faceEdge(p[1]) + 2, p[0]);          // not under the hair
  if (!keepCircuit) {                                                     // the implant stays on her right cheek
    w *= smooth(52, 80, distToCircuit(p[0], p[1]));
    w *= 1 - (1 - smooth(110, 150, p[0])) * smooth(520, 550, p[1]) * (1 - smooth(940, 970, p[1]));   // wide end of the implant, cracked plate, LEDs
  }
  const sz = strandZone(p[0], p[1]);
  if (sz > 0.01) {                                                         // lift the loose strands off the skin
    const b = sample(pxBlur, p[0], p[1]);
    const s = smooth(0.03, 0.09, luma(b) - luma(c)) * smooth(0.28, 0.42, luma(b)) * sz;
    for (let k = 0; k < 3; k++) c[k] = c[k] * (1 - s) + b[k] * 0.985 * s;
  }
  return [w, c];
}

// ---------------------------------------------------------------- bake the UV atlas
const col = new Float32Array(ATLAS * ATLAS * 3), wgt = new Float32Array(ATLAS * ATLAS);
const triNz = (P, t) => {             // normal z of a triangle in image space (y down -> flip)
  const [A, B, Cc] = t.map(i => [P[i][0], -P[i][1], P[i][2]]);
  const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], v = [Cc[0] - A[0], Cc[1] - A[1], Cc[2] - A[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  return n[2] / (Math.hypot(...n) || 1);
};
// orient: the front of the face should face the camera
let sgn = 0; for (const t of tris) sgn += triNz(symImg, t); sgn = sgn < 0 ? -1 : 1;
for (const t of tris) {
  const [a, b, c] = t;
  const P = t.map(i => [UV[i][0] * ATLAS, (1 - UV[i][1]) * ATLAS]);
  const mt = t.map(i => mirror[i]);
  const nzOwn = sgn * triNz(symImg, t), nzMir = -sgn * triNz(symImg, mt);   // mirroring flips the winding
  const x0 = Math.max(0, Math.floor(Math.min(P[0][0], P[1][0], P[2][0])) - 1), x1 = Math.min(ATLAS - 1, Math.ceil(Math.max(P[0][0], P[1][0], P[2][0])) + 1);
  const y0 = Math.max(0, Math.floor(Math.min(P[0][1], P[1][1], P[2][1])) - 1), y1 = Math.min(ATLAS - 1, Math.ceil(Math.max(P[0][1], P[1][1], P[2][1])) + 1);
  const det = (P[1][1] - P[2][1]) * (P[0][0] - P[2][0]) + (P[2][0] - P[1][0]) * (P[0][1] - P[2][1]); if (Math.abs(det) < 1e-9) continue;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const X = x + 0.5, Y = y + 0.5;
    const l1 = ((P[1][1] - P[2][1]) * (X - P[2][0]) + (P[2][0] - P[1][0]) * (Y - P[2][1])) / det;
    const l2 = ((P[2][1] - P[0][1]) * (X - P[2][0]) + (P[0][0] - P[2][0]) * (Y - P[2][1])) / det;
    const l3 = 1 - l1 - l2;
    if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue;
    const lerp = (Q, ia, ib, ic) => [0, 1, 2].map(k => Q[ia][k] * l1 + Q[ib][k] * l2 + Q[ic][k] * l3);
    const cx = C[a][0] * l1 + C[b][0] * l2 + C[c][0] * l3;                         // canonical x: <0 right, >0 left
    const own = lerp(symImg, a, b, c), mir = lerp(symImg, mt[0], mt[1], mt[2]);
    const [wo0, co] = look(own, nzOwn, cx < 0.3);
    const [wm0, cm] = look(mir, nzMir, false);
    const tm = smooth(-0.5, 0.5, cx);                                              // left half prefers the mirror
    const wo = wo0 * (1 - tm * 0.97), wm = wm0 * (0.03 + tm);
    const ws = wo + wm; if (ws < 0.12) continue;                                 // too unsure: leave it to the fill
    const o = y * ATLAS + x, conf = Math.min(1, (ws - 0.1) * 3);
    if (conf <= wgt[o]) continue;
    for (let k = 0; k < 3; k++) col[o * 3 + k] = ((co ? co[k] * wo : 0) + (cm ? cm[k] * wm : 0)) / ws;
    wgt[o] = conf;
  }
}

// ---------------------------------------------------------------- fill what nothing shows (push-pull)
function pushPull(c, w, n) {
  if (n <= 1) return;
  const h = n >> 1, c2 = new Float32Array(h * h * 3), w2 = new Float32Array(h * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) {
    let ws = 0; const acc = [0, 0, 0];
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const o = (2 * y + dy) * n + 2 * x + dx; ws += w[o]; for (let k = 0; k < 3; k++) acc[k] += c[o * 3 + k] * w[o]; }
    const o2 = y * h + x; w2[o2] = Math.min(1, ws); if (ws > 0) for (let k = 0; k < 3; k++) c2[o2 * 3 + k] = acc[k] / ws;
  }
  pushPull(c2, w2, h);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const o = y * n + x; if (w[o] >= 1) continue;
    // bilinear from the coarser level
    const fx = Math.min(h - 1, Math.max(0, (x - 0.5) / 2)), fy = Math.min(h - 1, Math.max(0, (y - 0.5) / 2));
    const xa = Math.floor(fx), ya = Math.floor(fy), xb = Math.min(h - 1, xa + 1), yb = Math.min(h - 1, ya + 1), ax = fx - xa, ay = fy - ya;
    for (let k = 0; k < 3; k++) {
      const v = (c2[(ya * h + xa) * 3 + k] * (1 - ax) + c2[(ya * h + xb) * 3 + k] * ax) * (1 - ay) + (c2[(yb * h + xa) * 3 + k] * (1 - ax) + c2[(yb * h + xb) * 3 + k] * ax) * ay;
      c[o * 3 + k] = c[o * 3 + k] * w[o] + v * (1 - w[o]);
    }
    w[o] = 1;
  }
}
const covered = wgt.reduce((a, v) => a + (v > 0.5 ? 1 : 0), 0);
const known = Float32Array.from(wgt);
pushPull(col, wgt, ATLAS);

// filled areas are smooth: give them pores, the fine detail of a clean patch of her skin (chin)
function boxBlur(src, r) {
  const tmp = new Float32Array(src.length), dst = new Float32Array(src.length);
  for (let y = 0; y < ATLAS; y++) for (let x = 0; x < ATLAS; x++) for (let k = 0; k < 3; k++) {
    let a = 0, n = 0; for (let d = -r; d <= r; d++) { const xx = x + d; if (xx >= 0 && xx < ATLAS) { a += src[(y * ATLAS + xx) * 3 + k]; n++; } }
    tmp[(y * ATLAS + x) * 3 + k] = a / n;
  }
  for (let y = 0; y < ATLAS; y++) for (let x = 0; x < ATLAS; x++) for (let k = 0; k < 3; k++) {
    let a = 0, n = 0; for (let d = -r; d <= r; d++) { const yy = y + d; if (yy >= 0 && yy < ATLAS) { a += tmp[(yy * ATLAS + x) * 3 + k]; n++; } }
    dst[(y * ATLAS + x) * 3 + k] = a / n;
  }
  return dst;
}
{
  const soft = boxBlur(col, 5);
  const PX = 660, PY = 1560, P = 160;
  const mirrorTile = (v) => { const m = v % (2 * P); return m < P ? m : 2 * P - 1 - m; };
  for (let y = 0; y < ATLAS; y++) for (let x = 0; x < ATLAS; x++) {
    const o = y * ATLAS + x, need = 1 - Math.min(1, known[o] * 1.6); if (need <= 0.01) continue;
    const so = (PY + mirrorTile(y)) * ATLAS + PX + mirrorTile(x);
    for (let k = 0; k < 3; k++) col[o * 3 + k] += (col[so * 3 + k] - soft[so * 3 + k]) * need;
  }
}
const out = Buffer.alloc(ATLAS * ATLAS * 3);
for (let i = 0; i < out.length; i++) out[i] = Math.max(0, Math.min(255, Math.round(col[i] * 255)));
const skinPath = join(outDir, 'face-skin.jpg');
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${ATLAS}x${ATLAS}`, '-i', '-', '-q:v', '3', skinPath], { input: out });
writeFileSync(join(outDir, 'skin-data.js'), '// Generated by tools/build-mesh.mjs: the baked UV skin map (assets/face-skin.jpg) as a data URI.\n' +
  'window.SKIN_DATA_URI = "data:image/jpeg;base64,' + readFileSync(skinPath).toString('base64') + '";\n');

// ---------------------------------------------------------------- mesh asset
const EYE_R = [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7];
const EYE_L = [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382];
const MOUTH = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];
const holes = [EYE_R, EYE_L, MOUTH].map(l => new Set(l));
const kept = tris.filter(t => !holes.some(h => t.every(i => h.has(i))));

// eyeballs: the right iris as measured in the frame, the left one its mirror image
const IRIS_R = [210, 365];
const zEye = EYE_R.reduce((a, i) => a + symImg[i][2], 0) / EYE_R.length + 3;
const irisC = fromImg([IRIS_R[0], IRIS_R[1], zEye]);
const irisL = toImg([-irisC[0], irisC[1], irisC[2]]);

// image px per UV unit (for small offsets in the skin map), measured forehead -> chin
const uvPerPx = Math.hypot(UV[10][0] - UV[152][0], UV[10][1] - UV[152][1]) / Math.hypot(symImg[10][0] - symImg[152][0], symImg[10][1] - symImg[152][1]);
const M = R.map(r => [r[0] * kx * s, r[1] * s, r[2] * kz * s]);   // canonical units -> world px (y up, z to camera)
const data = {
  imgW: IMG_W, imgH: IMG_H,
  verts: symImg.map(v => v.map(x => +x.toFixed(1))),
  uv: UV.map(v => v.map(x => +x.toFixed(5))),
  tris: kept,
  canonical: C.map(v => v.map(x => +x.toFixed(3))),
  canonToWorld: M.map(r => r.map(x => +x.toFixed(4))),
  loops: { eyeR: EYE_R, eyeL: EYE_L, mouth: MOUTH },
  irises: [[IRIS_R[0], IRIS_R[1], +zEye.toFixed(1)], irisL.map(x => +x.toFixed(1))],
  uvPerPx: +uvPerPx.toFixed(6),
};
writeFileSync(join(outDir, 'face-mesh.js'), '// Generated by tools/build-mesh.mjs from MediaPipe\'s canonical face model (Apache-2.0), fitted to the\n' +
  '// reference frame and made left-right symmetric. Vertex = [x, y] in source-image px, z = depth toward the camera in px.\n' +
  'window.FACE_MESH = ' + JSON.stringify(data) + ';\n');
console.log('atlas texels from the frame:', (covered / (ATLAS * ATLAS) * 100).toFixed(1) + '%', '| left iris at', irisL.map(v => v.toFixed(0)).join(','), '| uvPerPx', uvPerPx.toFixed(5));
