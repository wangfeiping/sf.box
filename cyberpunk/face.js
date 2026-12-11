/*
 * Cyberpunk girl — interactive 3D head (WebGL2, no dependencies).
 *
 * Geometry: MediaPipe's canonical face mesh fitted to the reference frame (assets/face-mesh.js),
 * subdivided twice with PN-triangle midpoints and extended with a skirt toward the back of the head.
 * The model is a complete, left-right symmetric face: the video shows her right side, so the fitted
 * right half is mirrored onto the left half (tools/build-mesh.mjs).
 * Texture: the frame itself (assets/face-data.js) projected from the original camera, so at the
 * rest pose the render matches the video frame (pores, lip texture, circuit implant); the side the
 * video does not show uses a full UV skin map (assets/skin-data.js, MediaPipe's canonical UV layout)
 * baked from the frame with the right side mirrored onto the left.
 *
 * Everything that moves is real 3D:
 *   - the head rotates around the neck (yaw / pitch / roll) and turns hard toward the far left
 *   - eyeballs are spheres ray-traced inside the eye openings; the iris is built from the photo and
 *     the cornea reflects a window and two neon lights, so the catch-lights move as the eye turns
 *   - blinks move the upper-lid vertices down over the eyeball; lip presses move the lip vertices
 *   - hair is a curtain of simulated strands (verlet) lying over the side of the head; the loose
 *     strands across her nose and cheek are lifted off the skin texture and moved by the wind
 * The second mode renders the same animated model as a 3D point cloud.
 */
(() => {
  'use strict';

  const MESH = window.FACE_MESH;
  const IMG_W = MESH.imgW, IMG_H = MESH.imgH;
  const ZS = 300;     // shift so the front of the face sits near z = 0
  const D = 2600;     // camera distance (= focal length in image px)

  // ------------------------------------------------------------------ math
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = (a) => Math.hypot(a[0], a[1], a[2]);
  const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const rand = (a, b) => a + Math.random() * (b - a);

  const M4 = {
    mul(a, b) { const o = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; },
    trans(x, y, z) { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]; },
    rotX(a) { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]; },
    rotY(a) { const c = Math.cos(a), s = Math.sin(a); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]; },
    rotZ(a) { const c = Math.cos(a), s = Math.sin(a); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; },
    persp(fovy, aspect, n, f) { const t = 1 / Math.tan(fovy / 2); return [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]; },
    pt(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]; },
    dir(m, p) { return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]]; },
  };

  // image px (+ depth toward the camera) -> world (y up); the inverse of projImg() in the shaders
  function toWorld(x, y, z) { const zw = z - ZS; const k = (D - zw) / D; return [(x - IMG_W / 2) * k, (IMG_H / 2 - y) * k, zw]; }

  // the edge of the skin in the source frame: hair / background starts right of it
  function faceEdge(y) {
    const mix = (a, b, t) => a + (b - a) * t;
    let e = 560;
    e = mix(e, 590, smooth(0, 300, y)); e = mix(e, 572, smooth(300, 520, y)); e = mix(e, 528, smooth(720, 900, y));
    e = mix(e, 478, smooth(900, 1000, y)); e = mix(e, 450, smooth(1000, 1100, y)); e = mix(e, 405, smooth(1100, 1280, y));
    return e;
  }

  // the gold circuit band on her right cheek (image px), used to keep it off the mirrored side
  const CIRCUIT = [[0, 640], [60, 655], [140, 630], [190, 602], [230, 592], [270, 572], [310, 560], [360, 546], [410, 520], [470, 500], [492, 505]];
  function distToCircuit(x, y) {
    let best = 1e9;
    for (let k = 0; k < CIRCUIT.length - 1; k++) {
      const [ax, ay] = CIRCUIT[k], [bx, by] = CIRCUIT[k + 1];
      const t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2), 0, 1);
      best = Math.min(best, Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t));
    }
    return best;
  }

  // ------------------------------------------------------------------ model building
  const CW = MESH.canonToWorld;                          // canonical units -> world px
  const canon = (v) => [0, 1, 2].map(r => CW[r][0] * v[0] + CW[r][1] * v[1] + CW[r][2] * v[2]);
  const FWD = norm(canon([0, 0, 1]));                    // head forward at rest
  const UP = norm(canon([0, 1, 0]));
  const PIVOT = (() => { const c = toWorld(150, 571, 0); return [c[0], c[1] - 150, c[2]]; })();  // neck

  function buildModel() {
    const n0 = MESH.verts.length;
    const m = {
      pos: MESH.verts.map(v => toWorld(v[0], v[1], v[2])),
      blink: Array.from({ length: n0 }, () => [0, 0, 0]),
      press: Array.from({ length: n0 }, () => [0, 0, 0]),
      misc: Array.from({ length: n0 }, () => [0, 0, 0, 0]),   // lid weight, lip weight, rim (skirt: ring), kind (1 = skirt)
      alt: Array.from({ length: n0 }, () => [0, 0, 0]),       // skin-map UV + weight of the skin map
      tris: MESH.tris.map(t => t.slice()),
    };
    orientTris(m);

    // --- her left side is not in the video: it uses the symmetric skin map (so does anything
    //     the camera saw only edge-on); her right side keeps the frame itself
    const C0 = MESH.canonical, N0 = vertexNormals(m.pos, m.tris);
    for (let i = 0; i < n0; i++) {
      const w = Math.max(smooth(-0.7, 0.7, C0[i][0]), smooth(0.3, 0.05, N0[i][2]));   // same ramp as the bake: no seam
      m.alt[i] = [MESH.uv[i][0], MESH.uv[i][1], w];
    }

    // --- blink: the upper-lid contour (and two rings above it) slide down onto the lower lid
    const EYE_RINGS = [
      { up: [246, 161, 160, 159, 158, 157, 173], lo: [7, 163, 144, 145, 153, 154, 155], r2: [247, 30, 29, 27, 28, 56, 190], r3: [113, 225, 224, 223, 222, 221, 189] },
      { up: [466, 388, 387, 386, 385, 384, 398], lo: [249, 390, 373, 374, 380, 381, 382], r2: [467, 260, 259, 257, 258, 286, 414], r3: [342, 445, 444, 443, 442, 441, 413] },
    ];
    for (const e of EYE_RINGS) {
      for (let k = 0; k < e.up.length; k++) {
        const d = sub(m.pos[e.lo[k]], m.pos[e.up[k]]), g = len(d);
        m.blink[e.up[k]] = add(mul(d, 0.97), mul(FWD, g * 0.10));   // the lid rides over the eyeball
        m.blink[e.r2[k]] = add(mul(d, 0.58), mul(FWD, g * 0.08));
        m.blink[e.r3[k]] = mul(d, 0.2);
        m.blink[e.lo[k]] = mul(d, -0.06);
        m.misc[e.up[k]][0] = 0.15; m.misc[e.r2[k]][0] = 1.0; m.misc[e.r3[k]][0] = 0.45;
      }
    }

    // --- lip press, defined in canonical (symmetric) face space
    MESH.canonical.forEach((c, i) => {
      const fx = Math.exp(-Math.pow(c[0] / 2.3, 4));
      const seam = -4.27;
      const lower = c[1] < seam ? Math.exp(-Math.pow((c[1] + 4.95) / 0.75, 2)) * fx : 0;
      const upper = c[1] >= seam ? Math.exp(-Math.pow((c[1] + 3.85) / 0.6, 2)) * fx : 0;
      const corner = Math.exp(-Math.pow((c[1] + 4.3) / 0.8, 2)) * Math.exp(-Math.pow((Math.abs(c[0]) - 2.5) / 1.2, 2));
      m.press[i] = canon([-c[0] * 0.035 * corner, lower * 0.14 - upper * 0.05, -0.03 * lower - 0.02 * upper - 0.05 * corner]);
      m.misc[i][1] = clamp(lower + upper, 0, 1);
    });

    subdivide(m); subdivide(m);

    // --- openings and outer rim
    const loops = boundaryLoops(m.tris);
    const centroid = (l, P = m.pos) => mul(l.reduce((a, i) => add(a, P[i]), [0, 0, 0]), 1 / l.length);
    const baseC = { eyeR: centroid(MESH.loops.eyeR), eyeL: centroid(MESH.loops.eyeL), mouth: centroid(MESH.loops.mouth) };
    loops.sort((a, b) => b.length - a.length);
    const outer = loops[0];
    const named = {};
    for (const l of loops.slice(1)) {
      const c = centroid(l); let best = null, bd = 1e9;
      for (const k in baseC) { const dd = len(sub(c, baseC[k])); if (dd < bd) { bd = dd; best = k; } }
      if (!named[best] || l.length > named[best].length) named[best] = l;
    }
    const faceTris = m.tris.slice();

    // caps over the openings (a fan from the centroid); rim = 1 on the contour, 0 in the middle
    const capTris = {};
    for (const k of ['eyeR', 'eyeL', 'mouth']) {
      const l = named[k]; if (!l) continue;
      const ci = m.pos.length;
      m.pos.push(centroid(l)); m.blink.push(centroid(l, m.blink)); m.press.push(centroid(l, m.press)); m.alt.push(centroid(l, m.alt));
      const mi = l.reduce((a, i) => a.map((v, j) => v + m.misc[i][j] / l.length), [0, 0, 0, 0]);
      m.misc.push([mi[0], mi[1], 0, 0]);
      for (const i of l) m.misc[i][2] = 1;
      capTris[k] = l.map((v, j) => [ci, v, l[(j + 1) % l.length]]);
    }

    // skirt: rings stepping outward and back from the outer rim of the face (sides of the head)
    const fc = centroid(outer);
    const R_OUT = [18, 45, 85, 135, 195, 270], R_BACK = [10, 35, 80, 140, 215, 300];
    const skirtStart = m.pos.length, nO = outer.length;
    for (let r = 0; r < R_OUT.length; r++) {
      for (const b of outer) {
        const p = m.pos[b], o = norm([p[0] - fc[0], p[1] - fc[1], 0]);
        m.pos.push(add(add(p, mul(o, R_OUT[r])), mul(FWD, -R_BACK[r])));
        m.blink.push([0, 0, 0]); m.press.push([0, 0, 0]); m.misc.push([0, 0, (r + 1) / R_OUT.length, 1]);
        m.alt.push(m.alt[b].slice());                                  // her left side: edge of the skin map
      }
    }
    const skirtTris = [];
    const ring = (r, j) => (r < 0 ? outer[j % nO] : skirtStart + r * nO + (j % nO));
    for (let r = 0; r < R_OUT.length; r++) for (let j = 0; j < nO; j++) {
      const a = ring(r - 1, j), b = ring(r - 1, j + 1), c = ring(r, j), d = ring(r, j + 1);
      skirtTris.push([a, b, c], [b, d, c]);
    }

    // normals: face from the face triangles; skirt ones pointing away from the head centre
    const nrm = vertexNormals(m.pos, [...faceTris, ...(capTris.mouth || [])]);
    const sk = vertexNormals(m.pos, skirtTris);
    const hc = add(PIVOT, [0, 150, 0]);
    for (let i = skirtStart; i < m.pos.length; i++) {
      const n = sk[i]; nrm[i] = dot(n, sub(m.pos[i], hc)) < 0 ? mul(n, -1) : n;
    }
    return {
      pos: m.pos, nrm, blink: m.blink, press: m.press, misc: m.misc, alt: m.alt,
      faceTris: [...faceTris, ...(capTris.mouth || []), ...skirtTris], eyeR: capTris.eyeR || [], eyeL: capTris.eyeL || [],
    };
  }

  function faceNormal(P, t) { return cross(sub(P[t[1]], P[t[0]]), sub(P[t[2]], P[t[0]])); }
  function vertexNormals(P, tris) {
    const N = P.map(() => [0, 0, 0]);
    for (const t of tris) { const n = faceNormal(P, t); for (const i of t) { N[i][0] += n[0]; N[i][1] += n[1]; N[i][2] += n[2]; } }
    return N.map(n => (len(n) > 0 ? norm(n) : [0, 0, 1]));
  }
  // make the winding face the camera (+z) on average, so the normals point out of the face
  function orientTris(m) {
    let s = 0; for (const t of m.tris) s += faceNormal(m.pos, t)[2];
    if (s < 0) m.tris = m.tris.map(t => [t[0], t[2], t[1]]);
  }
  // one level of PN-triangle subdivision: cubic edge midpoints, attributes interpolated linearly
  function subdivide(m) {
    const N = vertexNormals(m.pos, m.tris);
    const mids = new Map();
    const avg = (a, b) => a.map((v, i) => (v + b[i]) / 2);
    const mid = (a, b) => {
      const key = a < b ? a * 65536 + b : b * 65536 + a;
      let i = mids.get(key); if (i !== undefined) return i;
      const P1 = m.pos[a], P2 = m.pos[b], N1 = N[a], N2 = N[b];
      const b210 = mul(sub(add(mul(P1, 2), P2), mul(N1, dot(sub(P2, P1), N1))), 1 / 3);
      const b120 = mul(sub(add(mul(P2, 2), P1), mul(N2, dot(sub(P1, P2), N2))), 1 / 3);
      i = m.pos.length;
      m.pos.push(mul(add(add(P1, P2), mul(add(b210, b120), 3)), 1 / 8));
      m.blink.push(avg(m.blink[a], m.blink[b])); m.press.push(avg(m.press[a], m.press[b])); m.misc.push(avg(m.misc[a], m.misc[b])); m.alt.push(avg(m.alt[a], m.alt[b]));
      mids.set(key, i); return i;
    };
    const out = [];
    for (const [a, b, c] of m.tris) {
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      out.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]);
    }
    m.tris = out;
  }
  function boundaryLoops(tris) {
    const E = new Map();
    for (const t of tris) for (let k = 0; k < 3; k++) {
      const a = t[k], b = t[(k + 1) % 3], key = a < b ? a * 65536 + b : b * 65536 + a;
      E.set(key, (E.get(key) || 0) + 1);
    }
    const adj = new Map();
    for (const [key, c] of E) {
      if (c !== 1) continue;
      const a = Math.floor(key / 65536), b = key % 65536;
      if (!adj.has(a)) adj.set(a, []); if (!adj.has(b)) adj.set(b, []);
      adj.get(a).push(b); adj.get(b).push(a);
    }
    const seen = new Set(), loops = [];
    for (const s of adj.keys()) {
      if (seen.has(s)) continue;
      const loop = [s]; seen.add(s); let prev = -1, cur = s;
      for (;;) { const nx = adj.get(cur).find(x => x !== prev && !seen.has(x)); if (nx === undefined) break; loop.push(nx); seen.add(nx); prev = cur; cur = nx; }
      loops.push(loop);
    }
    return loops;
  }

  // depth of the face at an image position (rest pose), from the base mesh
  function depthAtImage(x, y) {
    const V = MESH.verts; let best = null;
    for (const [a, b, c] of MESH.tris) {
      const A = V[a], B = V[b], C = V[c];
      const det = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
      if (Math.abs(det) < 1e-6) continue;
      const l1 = ((B[1] - C[1]) * (x - C[0]) + (C[0] - B[0]) * (y - C[1])) / det;
      const l2 = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (y - C[1])) / det;
      const l3 = 1 - l1 - l2;
      if (l1 < 0 || l2 < 0 || l3 < 0) continue;
      const z = l1 * A[2] + l2 * B[2] + l3 * C[2];
      if (best === null || z > best) best = z;
    }
    return best;
  }

  // ------------------------------------------------------------------ eyes
  const G0 = norm(add(mul(FWD, 0.55), [0, 0, 0.45]));            // rest gaze: roughly at the camera
  const EYES = [
    { iris: MESH.irises[0], loop: MESH.loops.eyeR, R: 74, r: 39 },   // subject's right eye (image left)
    { iris: MESH.irises[1], loop: MESH.loops.eyeL, R: 74, r: 39 },   // subject's left eye: its mirror image
  ].map(e => {
    const front = toWorld(e.iris[0], e.iris[1], e.iris[2]);
    return { ...e, C: sub(front, mul(G0, e.R)) };                // eyeball centre (rest, head space)
  });

  // ------------------------------------------------------------------ hair strands
  const HAIR = [];
  function buildHair() {
    // hair lies on the head: depth of the mesh surface under it, extrapolated backward past the mesh
    const rimZ = [];
    for (let y = -200; y <= 1500; y += 20) {
      const yy = clamp(y, 20, 1260); let z = null;
      for (let dx = 0; dx < 200 && z === null; dx += 6) z = depthAtImage(faceEdge(yy) + 40 - dx, yy);
      rimZ.push(z === null ? (rimZ.length ? rimZ[rimZ.length - 1] : 0) : z);
    }
    const zRim = (y) => rimZ[clamp(Math.round((y + 200) / 20), 0, rimZ.length - 1)];
    const zHair = (x, y) => {
      const z = (y > 0 && y < 1280) ? depthAtImage(x, y) : null;
      const est = zRim(y) - Math.max(0, x - faceEdge(clamp(y, 0, 1280)) - 40) * 0.6;
      return z === null ? est : Math.max(z, est);
    };
    // curtain falling along her left side (image right), just in front of the head's side
    for (let i = 0; i < 240; i++) {
      const a = Math.pow(Math.random(), 0.8);
      const rootY = rand(-140, 380);
      const S = 14, L = 1480 - rootY + rand(0, 120);
      const curl = rand(-25, 25), ph = rand(0, 6.28);
      const pts = [];
      for (let j = 0; j <= S; j++) {
        const t = j / S, y = rootY + t * L;
        const x = faceEdge(clamp(y, 0, 1280)) + 4 + a * 150 + curl * Math.sin(t * 3 + ph) * t + t * a * 40;
        pts.push(toWorld(x, y, zHair(x, y) + 10 + a * 14));
      }
      const shade = Math.random() < 0.12 ? rand(0.12, 0.2) : rand(0.025, 0.06);
      HAIR.push({ rest: pts, col: [shade, shade * 0.9, shade * 0.85, rand(0.55, 0.95)], stiff: 0.10, wind: 1 });
    }
    for (const h of HAIR) {
      h.p = h.rest.map(p => p.slice()); h.pp = h.rest.map(p => p.slice());
      h.seg = h.rest.slice(1).map((p, j) => len(sub(p, h.rest[j])));
      h.phase = rand(0, 6.28);
    }
  }
  function simulateHair(model, dt, t) {
    const g = -900 * dt * dt;
    for (const h of HAIR) {
      const n = h.p.length;
      h.p[0] = M4.pt(model, h.rest[0]); h.pp[0] = h.p[0];
      for (let j = 1; j < n; j++) {
        const p = h.p[j], q = h.pp[j], tg = M4.pt(model, h.rest[j]);
        const f = j / (n - 1);
        const w = (Math.sin(t * 0.9 + h.phase + j * 0.25) * 0.6 + Math.sin(t * 2.3 + h.phase * 1.7 + j * 0.4) * 0.4) * 160 * h.wind * f;
        const nx = p[0] + (p[0] - q[0]) * 0.95 + w * dt * dt;
        const ny = p[1] + (p[1] - q[1]) * 0.95 + g;
        const nz = p[2] + (p[2] - q[2]) * 0.95 + w * 0.4 * dt * dt;
        h.pp[j] = p;
        const k = h.stiff * (1 - f * 0.8) + 0.012;           // pull toward the styled shape
        h.p[j] = [nx + (tg[0] - nx) * k, ny + (tg[1] - ny) * k, nz + (tg[2] - nz) * k];
      }
      for (let it = 0; it < 2; it++) for (let j = 1; j < n; j++) {
        const a = h.p[j - 1], b = h.p[j], d = sub(b, a), l = len(d) || 1;
        h.p[j] = add(a, mul(d, h.seg[j - 1] / l));
      }
    }
  }

  // ------------------------------------------------------------------ shaders
  const COMMON = `
  precision highp float;
  uniform sampler2D uTex, uSkin;
  const float UVPX = ${MESH.uvPerPx.toFixed(6)};          // skin-map UV units per image px
  vec3 skin(vec2 st){ return texture(uSkin, vec2(st.x, 1.0 - st.y)).rgb; }
  uniform float uTime;
  const vec2 IMG = vec2(${IMG_W}.0, ${IMG_H}.0);
  const float CAMD = ${D}.0;
  vec3 samp(vec2 p){ return texture(uTex, p / IMG).rgb; }
  vec3 sampL(vec2 p, float lod){ return textureLod(uTex, p / IMG, lod).rgb; }
  float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
  float g2(vec2 p, vec2 c, vec2 r){ vec2 d = (p - c) / r; return exp(-dot(d, d)); }
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float fall(float a, float b, float x){ return 1.0 - smoothstep(a, b, x); }
  vec2 projImg(vec3 p){ float k = CAMD / (CAMD - p.z); return vec2(p.x * k + IMG.x * 0.5, IMG.y * 0.5 - p.y * k); }
  float faceEdge(float y){
    float e = 560.0;
    e = mix(e, 590.0, smoothstep(0.0, 300.0, y)); e = mix(e, 572.0, smoothstep(300.0, 520.0, y));
    e = mix(e, 528.0, smoothstep(720.0, 900.0, y)); e = mix(e, 478.0, smoothstep(900.0, 1000.0, y));
    e = mix(e, 450.0, smoothstep(1000.0, 1100.0, y)); e = mix(e, 405.0, smoothstep(1100.0, 1280.0, y));
    return e;
  }
  vec2 segInfo(vec2 p, vec2 a, vec2 b){
    vec2 ab = b - a; float h = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
    return vec2(length(p - a - ab * h), h);
  }

  // circuit implant: pulsing LEDs + a data pulse along the gold traces (image px)
  const int NL = 11;
  const vec2 LEDS[NL] = vec2[](vec2(5.0, 611.0), vec2(171.0, 615.0), vec2(105.0, 696.0), vec2(80.0, 708.0),
    vec2(330.0, 564.0), vec2(350.0, 556.0), vec2(385.0, 560.0), vec2(415.0, 509.0), vec2(436.0, 506.0),
    vec2(422.0, 494.0), vec2(4.0, 848.0));
  const vec3 LEDC[NL] = vec3[](vec3(0.25, 0.55, 1.0), vec3(1.0, 0.2, 0.15), vec3(0.25, 0.55, 1.0), vec3(1.0, 0.25, 0.15),
    vec3(0.25, 0.55, 1.0), vec3(1.0, 0.2, 0.15), vec3(0.25, 0.55, 1.0), vec3(1.0, 0.2, 0.15), vec3(0.25, 0.6, 1.0),
    vec3(0.25, 0.6, 1.0), vec3(0.3, 0.5, 1.0));
  const int NP = 11;
  const vec2 PATH[NP] = vec2[](vec2(0.0, 640.0), vec2(60.0, 655.0), vec2(140.0, 630.0), vec2(190.0, 602.0),
    vec2(230.0, 592.0), vec2(270.0, 572.0), vec2(310.0, 560.0), vec2(360.0, 546.0), vec2(410.0, 520.0),
    vec2(470.0, 500.0), vec2(492.0, 505.0));
  vec3 circuit(vec2 p, vec3 col){
    if (p.y < 440.0 || p.y > 900.0 || p.x > 540.0 || p.x < -20.0) return col;
    vec3 glow = vec3(0.0);
    for (int i = 0; i < NL; i++){
      float pulse = 0.55 + 0.45 * sin(uTime * (1.3 + float(i) * 0.37) + float(i) * 1.7);
      pulse *= step(0.08, fract(uTime * 0.21 + float(i) * 0.13));
      float dd = length(p - LEDS[i]);
      glow += LEDC[i] * pulse * (0.75 * exp(-dd * dd / 9.0) + 0.22 * exp(-dd * dd / 120.0));
    }
    float best = 1e5, s = 0.0, acc = 0.0;
    for (int i = 0; i < NP - 1; i++){
      vec2 si = segInfo(p, PATH[i], PATH[i + 1]);
      float l = length(PATH[i + 1] - PATH[i]);
      if (si.x < best){ best = si.x; s = acc + si.y * l; }
      acc += l;
    }
    float band = fall(18.0, 34.0, best);
    float gold = smoothstep(0.06, 0.2, col.r - col.b) * smoothstep(0.25, 0.45, col.r);
    float head = mod(uTime * 170.0, acc + 300.0) - 150.0;
    float pd = exp(-pow((s - head) / 28.0, 2.0)) + 0.5 * exp(-pow((s - head + 260.0) / 40.0, 2.0));
    glow += vec3(1.0, 0.72, 0.3) * gold * band * pd * 0.55 + vec3(0.2, 0.6, 1.0) * band * pd * 0.05;
    return col + glow;
  }
  `;

  // ray-traced eyeball, shared by the eye caps (fragment shader) and the eye points (vertex shader)
  const EYE_FN = `
  uniform vec3 uCam, uEyeC, uEyeG, uEyeUp;
  uniform float uEyeR, uIrisR, uPupil;
  float windowLight(vec3 R){
    vec3 Lw = normalize(vec3(-0.45, 0.5, 0.74));
    vec3 wr = normalize(cross(vec3(0.0, 1.0, 0.0), Lw)), wu = cross(Lw, wr);
    float c = dot(R, Lw); if (c <= 0.2) return 0.0;
    vec2 q = vec2(dot(R, wr), dot(R, wu)) / c;
    float rect = fall(0.21, 0.25, abs(q.x)) * fall(0.13, 0.17, abs(q.y));
    float mull = smoothstep(0.006, 0.014, abs(q.x)) * smoothstep(0.006, 0.014, abs(q.y + 0.02));
    return rect * mull;
  }
  vec3 shadeEye(vec3 P, float rim){
    vec3 rd = normalize(P - uCam);
    vec3 oc = uCam - uEyeC;
    float b = dot(oc, rd), c = dot(oc, oc) - uEyeR * uEyeR, h = b * b - c;
    vec3 n; float hit = 1.0;
    if (h < 0.0) { n = normalize(P - uEyeC); hit = 0.4; }
    else { vec3 H = uCam + rd * (-b - sqrt(h)); n = (H - uEyeC) / uEyeR; }
    vec3 g = uEyeG;
    vec3 er = normalize(cross(uEyeUp, g)), eu = cross(g, er);
    float ct = dot(n, g);
    float rho = acos(clamp(ct, -1.0, 1.0)) / asin(uIrisR / uEyeR);
    float phi = atan(dot(n, eu), dot(n, er));
    // iris from the photo, mirrored from its clean lower half (the upper half holds lid shadow + reflection)
    vec2 iuv = vec2(210.0, 366.0) + vec2(cos(phi), abs(sin(phi))) * min(rho, 1.0) * 34.0;
    vec3 iris = texture(uTex, iuv / IMG).rgb * 1.12;
    iris *= mix(0.15, 1.0, smoothstep(uPupil, uPupil + 0.08, rho));               // pupil
    iris *= 1.0 - 0.45 * smoothstep(0.82, 1.0, rho);                                // limbal ring
    vec3 scl = vec3(0.66, 0.63, 0.64) * (0.7 + 0.3 * clamp(ct, 0.0, 1.0));
    scl = mix(scl, vec3(0.78, 0.6, 0.6), 0.35 * fall(0.0, 0.6, ct));                 // pinker toward the corners
    vec3 col = mix(iris, scl, smoothstep(0.98, 1.06, rho));
    // lids: occlusion near the rim and shadow from the upper lid
    float ao = 1.0 - 0.55 * smoothstep(0.35, 1.0, rim);
    ao *= 1.0 - 0.5 * smoothstep(-0.12, 0.25, dot(n, uEyeUp));
    col *= ao * hit;
    // cornea: bulged normal over the iris, reflecting a window and two neon signs
    vec3 nc = normalize(n + g * 0.55 * max(0.0, 1.0 - rho * rho * 0.8));
    vec3 R = reflect(rd, nc);
    float fres = 0.04 + 0.96 * pow(1.0 - max(dot(-rd, nc), 0.0), 5.0);
    vec3 env = vec3(0.92, 0.97, 1.0) * windowLight(R);
    env += vec3(1.0, 0.25, 0.75) * smoothstep(0.9965, 0.9985, dot(R, normalize(vec3(0.62, 0.12, 0.78)))) * (0.8 + 0.2 * sin(uTime * 9.0));
    env += vec3(0.2, 0.85, 1.0) * 0.6 * smoothstep(0.997, 0.999, dot(R, normalize(vec3(-0.15, -0.42, 0.9))));
    float wet = rho < 1.08 ? 0.95 : 0.4;
    col += env * (wet + fres) * (0.4 + 0.6 * ao);
    return col;
  }
  `;

  const VS_MESH = `#version 300 es
  layout(location = 0) in vec3 aPos;
  layout(location = 1) in vec3 aNrm;
  layout(location = 2) in vec3 aBlink;
  layout(location = 3) in vec3 aPress;
  layout(location = 4) in vec4 aMisc;
  layout(location = 5) in vec3 aAlt;
  uniform mat4 uProj, uView, uModel;
  uniform float uLid, uPress;
  out vec3 vRest; out vec3 vNw; out vec3 vNr; out vec4 vMisc; out vec3 vWorld; out vec3 vAlt;
  void main(){
    vec3 p = aPos + aBlink * uLid + aPress * uPress;
    vec4 w = uModel * vec4(p, 1.0);
    vWorld = w.xyz; vRest = aPos; vNr = aNrm; vNw = mat3(uModel) * aNrm; vMisc = aMisc; vAlt = aAlt;
    gl_Position = uProj * uView * w;
  }`;

  const FS_FACE = `#version 300 es
  ${COMMON}
  uniform float uBlink, uPress, uMix, uDpr, uSway;
  in vec3 vRest; in vec3 vNw; in vec3 vNr; in vec4 vMisc; in vec3 vWorld; in vec3 vAlt;
  out vec4 outColor;

  float hairMask(vec2 p){ return smoothstep(faceEdge(p.y) + 5.0, faceEdge(p.y) + 55.0, p.x); }
  vec2 hairSway(vec2 p){
    float grow = 0.35 + 0.65 * smoothstep(0.0, 1000.0, p.y);
    float dx = sin(uTime * 0.9 + p.y * 0.007) * 4.0 + sin(uTime * 2.3 + p.y * 0.021 + 1.3) * 1.5 + uSway * 8.0;
    return vec2(dx, sin(uTime * 0.7 + p.x * 0.01) * 1.2) * hairMask(p) * grow;
  }
  // the photo's own loose strands are lifted off the skin and put back displaced by the wind
  float strandZone(vec2 p){
    vec2 s = segInfo(p, vec2(600.0, 520.0), vec2(415.0, 1000.0));
    float z = fall(55.0, 95.0, s.x);
    z *= fall(560.0, 585.0, p.x);
    z *= 1.0 - g2(p, vec2(415.0, 782.0), vec2(48.0, 30.0));
    z *= fall(945.0, 985.0, p.y);
    return z;
  }
  float strandness(vec2 p){
    vec3 bl = sampL(p, 2.3);
    return smoothstep(0.035, 0.10, luma(bl) - luma(samp(p))) * smoothstep(0.28, 0.42, luma(bl));
  }
  vec3 strands(vec2 p, vec3 col){
    float z0 = strandZone(p); if (z0 <= 0.001) return col;
    vec2 perp = normalize(vec2(0.93, 0.37));
    float amp = 1.6 + 4.2 * smoothstep(560.0, 960.0, p.y);
    float w = sin(uTime * 1.25 + p.y * 0.011) * 0.75 + sin(uTime * 2.7 + p.y * 0.035) * 0.25;
    vec2 ps = p - perp * amp * (w + uSway * 0.8);
    vec3 cleaned = mix(col, sampL(p, 2.0) * 0.985, strandness(p) * z0);
    return mix(cleaned, samp(ps), strandness(ps) * strandZone(ps));
  }
  void main(){
    if (uMix > 0.0 && hash(floor(gl_FragCoord.xy / (3.0 * uDpr)) + 0.37) < uMix) discard;
    vec2 uv = projImg(vRest);
    uv.x = min(uv.x, IMG.x - 4.0);                    // right of the frame is only hair
    vec2 wp = uv + hairSway(uv) * (vMisc.w > 0.5 ? 1.0 : 0.6);
    vec3 col = samp(wp);
    col = strands(wp, col);
    float mir = clamp(vAlt.z, 0.0, 1.0);
    vec3 sk = mir > 0.001 ? skin(vAlt.xy) : col;    // the complete symmetric skin map
    // closing lid: the stretched lid band takes clean skin from just above it
    float lb = clamp(vMisc.x, 0.0, 1.0) * smoothstep(0.15, 0.7, uBlink);
    if (lb > 0.001) {
      vec2 up = wp + vec2(0.0, -24.0);
      vec3 lid = samp(up) * mix(vec3(1.0), sampL(wp, 3.0) / max(sampL(up, 3.0), vec3(0.03)), 0.5);
      col = mix(col, lid * vec3(0.95, 0.89, 0.89), lb);
      if (mir > 0.001) {
        vec2 su = vAlt.xy + vec2(0.0, 24.0 * UVPX);
        vec3 ss = skin(su) * mix(vec3(1.0), texture(uSkin, vec2(vAlt.x, 1.0 - vAlt.y), 3.0).rgb / max(texture(uSkin, vec2(su.x, 1.0 - su.y), 3.0).rgb, vec3(0.03)), 0.5);
        sk = mix(sk, ss * vec3(0.95, 0.89, 0.89), lb);
      }
    }
    col = mix(col, sk, mir);
    if (vMisc.w > 0.5) {                               // sides of the head: hair
      float hairy = smoothstep(0.1, 0.7, vMisc.z) * max(smoothstep(faceEdge(uv.y) + 10.0, faceEdge(uv.y) + 80.0, uv.x), mir);
      col = mix(col, min(col, vec3(0.045, 0.04, 0.042)), hairy);
    }
    // pressed lips lose a little blood colour
    col = mix(col, vec3(luma(col)) * vec3(1.06, 0.97, 0.95), vMisc.y * uPress * 0.3);
    col = mix(circuit(wp, col), col, mir);
    // relight: the photo's light stays in the room while the head turns
    vec3 L = normalize(vec3(-0.5, 0.45, 0.75));
    col *= 1.0 + 0.45 * (max(dot(normalize(vNw), L), 0.0) - max(dot(normalize(vNr), L), 0.0));
    outColor = vec4(col, 1.0);
  }`;

  const FS_EYE = `#version 300 es
  ${COMMON}
  ${EYE_FN}
  uniform float uMix, uDpr;
  in vec3 vRest; in vec3 vNw; in vec3 vNr; in vec4 vMisc; in vec3 vWorld; in vec3 vAlt;
  out vec4 outColor;
  void main(){
    if (uMix > 0.0 && hash(floor(gl_FragCoord.xy / (3.0 * uDpr)) + 0.37) < uMix) discard;
    outColor = vec4(shadeEye(vWorld, vMisc.z), 1.0);
  }`;

  const VS_POINTS = `#version 300 es
  ${COMMON}
  ${EYE_FN}
  layout(location = 0) in vec3 aPos;
  layout(location = 1) in vec3 aNrm;
  layout(location = 2) in vec3 aBlink;
  layout(location = 3) in vec3 aPress;
  layout(location = 4) in vec4 aMisc;
  layout(location = 5) in vec3 aAlt;
  layout(location = 6) in float aRand;
  uniform mat4 uProj, uView, uModel;
  uniform float uLid, uPress, uMix, uPt, uIsEye;
  out vec3 vCol;
  void main(){
    if (aRand > uMix) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; vCol = vec3(0.0); return; }
    vec3 p = aPos + aBlink * uLid + aPress * uPress;
    float burst = 1.0 - uMix;
    p += aNrm * burst * burst * 90.0 * aRand;            // points fly in along the normals
    vec4 w = uModel * vec4(p, 1.0);
    vec4 v = uView * w;
    gl_Position = uProj * v;
    vec3 c;
    if (uIsEye > 0.5) {
      c = shadeEye(w.xyz, aMisc.z);
      c = mix(vec3(0.1, 0.8, 1.0) * luma(c) * 1.6, c * 1.4, 0.5);
    } else {
      vec2 uv = projImg(aPos);
      uv.x = min(uv.x, IMG.x - 4.0);
      vec3 base = mix(samp(uv), skin(aAlt.xy), clamp(aAlt.z, 0.0, 1.0));
      float l = luma(base);
      c = circuit(uv, base);
      vec3 pal = mix(vec3(0.55, 0.05, 0.55), vec3(0.05, 0.85, 1.0), smoothstep(0.08, 0.45, l));
      pal = mix(pal, vec3(0.9, 1.0, 1.0), smoothstep(0.6, 0.9, l));
      float sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
      c = mix(pal * (0.35 + l * 1.3), c * 1.8, smoothstep(0.25, 0.5, sat) * 0.85 + 0.05);
      vec3 nw = normalize(mat3(uModel) * aNrm);
      c *= 0.45 + 0.75 * max(nw.z, 0.0);                 // brighter where the surface faces us
      if (aMisc.w > 0.5) c *= 0.3 * (1.0 - aMisc.z * 0.7);  // sides of the head dimmer
    }
    float scanY = 1100.0 - mod(uTime * 260.0, 2200.0);  // a scan plane sweeping down the head
    float scan = exp(-pow((w.y - scanY) / 14.0, 2.0));
    vCol = c * 0.42 + vec3(0.3, 1.0, 1.0) * scan * 0.35;
    gl_PointSize = uPt * (CAMD / max(-v.z, 1.0));
  }`;

  const FS_POINTS = `#version 300 es
  precision highp float;
  in vec3 vCol;
  out vec4 outColor;
  void main(){
    float a = 1.0 - smoothstep(0.3, 0.5, length(gl_PointCoord - 0.5));
    outColor = vec4(vCol * a, 1.0);
  }`;

  const VS_LINES = `#version 300 es
  layout(location = 0) in vec3 aPos;
  layout(location = 1) in vec4 aCol;
  uniform mat4 uProj, uView;
  out vec4 vCol;
  void main(){ vCol = aCol; gl_Position = uProj * uView * vec4(aPos, 1.0); }`;
  const FS_LINES = `#version 300 es
  precision highp float;
  uniform float uMix;
  in vec4 vCol;
  out vec4 outColor;
  void main(){
    vec3 neon = mix(vec3(0.6, 0.1, 0.7), vec3(0.2, 0.9, 1.0), clamp(vCol.r * 6.0, 0.0, 1.0));
    outColor = vec4(mix(vCol.rgb, neon * 0.6, uMix), vCol.a * mix(1.0, 0.5, uMix));
  }`;

  const VS_QUAD = `#version 300 es
  layout(location = 0) in vec2 aPos;
  void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }`;

  // background: the photo's own backdrop where nothing of her covers it, dark elsewhere
  const FS_BG = `#version 300 es
  ${COMMON}
  uniform vec2 uScreen; uniform vec3 uFit; uniform float uMix;
  out vec4 outColor;
  void main(){
    vec2 fc = vec2(gl_FragCoord.x, uScreen.y - gl_FragCoord.y);
    vec2 p = (fc - uFit.xy) * uFit.z;
    vec2 uvs = gl_FragCoord.xy / uScreen;
    vec3 dark = vec3(0.012, 0.02, 0.03) + vec3(0.0, 0.035, 0.05) * (1.0 - length(uvs - vec2(0.5, 0.45)));
    float m = smoothstep(faceEdge(p.y) + 90.0, faceEdge(p.y) + 170.0, p.x);
    vec3 col = mix(dark, sampL(clamp(p, vec2(0.0), IMG), 2.0), m);
    vec2 cell = mod(gl_FragCoord.xy, 14.0) - 7.0;       // point-cloud mode: a faint lattice
    vec3 grid = dark * 0.6 + vec3(0.0, 0.25, 0.3) * fall(0.3, 1.3, length(cell)) * 0.25;
    outColor = vec4(mix(col, grid, uMix), 1.0);
  }`;

  // frame fade + vignette + grain (alpha blended over the scene)
  const FS_OVER = `#version 300 es
  precision highp float;
  uniform vec2 uScreen; uniform vec3 uFit; uniform float uTime, uMix;
  out vec4 outColor;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main(){
    vec2 fc = vec2(gl_FragCoord.x, uScreen.y - gl_FragCoord.y);
    vec2 p = (fc - uFit.xy) * uFit.z;
    float fade = smoothstep(-10.0, 70.0, p.x) * (1.0 - smoothstep(670.0, 730.0, p.x))
               * smoothstep(-10.0, 60.0, p.y) * (1.0 - smoothstep(1210.0, 1290.0, p.y));
    vec2 dc = gl_FragCoord.xy / uScreen - 0.5;
    float vig = 0.35 * pow(length(dc * vec2(0.9, 0.7)) * 1.3, 2.5);
    float a = clamp(max(1.0 - fade, vig), 0.0, 1.0);
    float grain = (hash(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) * 0.05 * (1.0 - uMix);
    outColor = vec4(vec3(0.012, 0.02, 0.03) + grain, max(a, abs(grain) * 0.6));
  }`;

  // ------------------------------------------------------------------ GL setup
  const canvas = document.getElementById('gl');
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, premultipliedAlpha: false });
  const errBox = document.getElementById('err');
  const fail = (msg) => { errBox.style.display = 'flex'; errBox.textContent = msg; const ld = document.getElementById('loading'); if (ld) ld.style.display = 'none'; };
  if (!gl) { fail('需要支持 WebGL2 的浏览器 / WebGL2 is required.'); return; }

  function compile(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error((type === gl.VERTEX_SHADER ? 'VS: ' : 'FS: ') + gl.getShaderInfoLog(s));
    return s;
  }
  function program(vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, info.name); }
    return { p, u };
  }
  // set float / vec / mat4 uniforms by name, skipping ones the compiler optimised away
  function uni(prog, vals) {
    for (const k in vals) {
      const loc = prog.u[k]; if (!loc) continue; const v = vals[k];
      if (typeof v === 'number') gl.uniform1f(loc, v);
      else if (v.length === 2) gl.uniform2fv(loc, v);
      else if (v.length === 3) gl.uniform3fv(loc, v);
      else if (v.length === 16) gl.uniformMatrix4fv(loc, false, v);
    }
  }

  const P = {};
  try {
    P.face = program(VS_MESH, FS_FACE);
    P.eye = program(VS_MESH, FS_EYE);
    P.points = program(VS_POINTS, FS_POINTS);
    P.lines = program(VS_LINES, FS_LINES);
    P.bg = program(VS_QUAD, FS_BG);
    P.over = program(VS_QUAD, FS_OVER);
  } catch (e) { console.error(e); fail('Shader error: ' + e.message); return; }

  function buffer(data, target = gl.ARRAY_BUFFER, usage = gl.STATIC_DRAW) {
    const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, usage); return b;
  }
  function vao(attribs, indices) {
    const v = gl.createVertexArray(); gl.bindVertexArray(v);
    for (const [loc, data, size] of attribs) { buffer(data); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); }
    if (indices) buffer(indices, gl.ELEMENT_ARRAY_BUFFER);
    gl.bindVertexArray(null);
    return v;
  }
  const flat = (arr, n) => { const o = new Float32Array(arr.length * n); arr.forEach((v, i) => { for (let j = 0; j < n; j++) o[i * n + j] = v[j]; }); return o; };

  // ------------------------------------------------------------------ build everything
  const model = buildModel();
  buildHair();

  const meshAttribs = [[0, flat(model.pos, 3), 3], [1, flat(model.nrm, 3), 3], [2, flat(model.blink, 3), 3], [3, flat(model.press, 3), 3], [4, flat(model.misc, 4), 4], [5, flat(model.alt, 3), 3]];
  const idx = (tris) => new Uint32Array(tris.flat());
  const vaoFace = vao(meshAttribs, idx(model.faceTris));
  const vaoEyeR = vao(meshAttribs, idx(model.eyeR));
  const vaoEyeL = vao(meshAttribs, idx(model.eyeL));
  const counts = { face: model.faceTris.length * 3, eyeR: model.eyeR.length * 3, eyeL: model.eyeL.length * 3 };

  // point cloud: samples spread evenly (by area in the image) over the surface and the eye caps
  function samplePoints(tris, count) {
    const area = tris.map(t => {
      const a = model.pos[t[0]], b = model.pos[t[1]], c = model.pos[t[2]];
      return Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) * 0.5 + 1e-6;
    });
    const cdf = []; let s = 0; for (const a of area) { s += a; cdf.push(s); }
    const out = { pos: [], nrm: [], blink: [], press: [], misc: [], alt: [], rnd: new Float32Array(count) };
    const lerp3 = (arr, t, u, v, w) => arr[t[0]].map((x, i) => x * u + arr[t[1]][i] * v + arr[t[2]][i] * w);
    for (let k = 0; k < count; k++) {
      const r = Math.random() * s; let lo = 0, hi = cdf.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cdf[mid] < r) lo = mid + 1; else hi = mid; }
      const t = tris[lo]; let u = Math.random(), v = Math.random(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const w = 1 - u - v;
      out.pos.push(lerp3(model.pos, t, w, u, v)); out.nrm.push(lerp3(model.nrm, t, w, u, v));
      out.blink.push(lerp3(model.blink, t, w, u, v)); out.press.push(lerp3(model.press, t, w, u, v));
      out.misc.push(lerp3(model.misc, t, w, u, v)); out.alt.push(lerp3(model.alt, t, w, u, v)); out.rnd[k] = Math.random();
    }
    return vao([[0, flat(out.pos, 3), 3], [1, flat(out.nrm, 3), 3], [2, flat(out.blink, 3), 3], [3, flat(out.press, 3), 3], [4, flat(out.misc, 4), 4], [5, flat(out.alt, 3), 3], [6, out.rnd, 1]]);
  }
  const N_SURF = 150000, N_EYE = 4000;
  const vaoPtsSurf = samplePoints(model.faceTris, N_SURF);
  const vaoPtsEyeR = samplePoints(model.eyeR, N_EYE);
  const vaoPtsEyeL = samplePoints(model.eyeL, N_EYE);

  // hair lines (positions rewritten every frame)
  const segCount = HAIR.reduce((a, h) => a + h.rest.length - 1, 0);
  const hairPos = new Float32Array(segCount * 2 * 3), hairCol = new Float32Array(segCount * 2 * 4);
  {
    let o = 0;
    for (const h of HAIR) for (let j = 0; j < h.rest.length - 1; j++) for (let e = 0; e < 2; e++) {
      const f = (j + e) / (h.rest.length - 1);
      hairCol.set([h.col[0], h.col[1], h.col[2], h.col[3] * (1 - Math.pow(f, 3) * 0.6)], o * 4); o++;
    }
  }
  const vaoHair = gl.createVertexArray(); gl.bindVertexArray(vaoHair);
  const hairPosBuf = buffer(hairPos, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  buffer(hairCol); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);

  const vaoQuad = vao([[0, new Float32Array([-1, -1, 3, -1, -1, 3]), 2]]);

  const tex = gl.createTexture();
  let W = 0, H = 0, dpr = 1, proj = null, fovy = 1, aspect = 1;
  const fit = { x: 0, y: 0, s: 1 };
  const view = M4.trans(0, 0, -D);
  const CAM = [0, 0, D];

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.floor(innerWidth * dpr); H = Math.floor(innerHeight * dpr);
    canvas.width = W; canvas.height = H;
    const s = Math.max(IMG_W / W, IMG_H / H);           // image px per device px ("contain")
    fit.s = s; fit.x = (W - IMG_W / s) / 2; fit.y = (H - IMG_H / s) / 2;
    aspect = W / H; fovy = 2 * Math.atan((H / 2) * s / D);
    proj = M4.persp(fovy, aspect, 200, 8000);
  }

  // ------------------------------------------------------------------ behaviour
  const mouse = { x: innerWidth * 0.5, y: innerHeight * 0.42, last: 0, inside: false };
  const st = {
    eyes: [{ yaw: 0, pitch: 0, cw: [0, 0, 0], g: G0 }, { yaw: 0, pitch: 0, cw: [0, 0, 0], g: G0 }], micro: [0, 0], nextMicro: 0, up: UP,
    head: { yaw: 0, pitch: 0, vy: 0, vp: 0 }, roll: 0, sway: 0,
    blink: 0, blinkStart: -1, nextBlink: 1.5, doubleBlink: false, lid: 0,
    press: 0, pressPhase: 0, pressStart: 0, pressHold: 0.8, nextPress: 3.5,
    turnedHard: false, mix: 0, mixT: 0, pupil: 0.3,
  };
  window.__cyberFace = st; // handy for poking at the state from the console (e.g. hideHair = true)

  function onMove(x, y) { mouse.x = x; mouse.y = y; mouse.last = performance.now() / 1000; mouse.inside = true; }
  addEventListener('mousemove', (e) => onMove(e.clientX, e.clientY));
  addEventListener('touchmove', (e) => { const t = e.touches[0]; if (t) onMove(t.clientX, t.clientY); }, { passive: true });
  addEventListener('touchstart', (e) => { const t = e.touches[0]; if (t) onMove(t.clientX, t.clientY); }, { passive: true });
  document.addEventListener('mouseleave', () => { mouse.inside = false; });

  const btn = document.getElementById('toggle');
  function toggle() {
    st.mixT = st.mixT > 0.5 ? 0 : 1;
    btn.classList.toggle('dots', st.mixT > 0.5);
    btn.firstChild.nodeValue = st.mixT > 0.5 ? 'MODE: POINT CLOUD' : 'MODE: REAL';
  }
  btn.addEventListener('click', (e) => { e.stopPropagation(); toggle(); });
  addEventListener('keydown', (e) => { if (e.key === 'd' || e.key === 'D') toggle(); });
  const triggerBlink = (t) => { if (st.blinkStart < 0) { st.blinkStart = t; st.doubleBlink = Math.random() < 0.15; } };

  function headMatrix() {
    const r = M4.mul(M4.rotZ(st.roll), M4.mul(M4.rotX(st.head.pitch), M4.rotY(st.head.yaw)));
    return M4.mul(M4.trans(PIVOT[0], PIVOT[1], PIVOT[2]), M4.mul(r, M4.trans(-PIVOT[0], -PIVOT[1], -PIVOT[2])));
  }
  // the mouse as a point in front of her face
  function mouseTarget(mx, my) {
    const nx = (mx * dpr / W) * 2 - 1, ny = 1 - (my * dpr / H) * 2;
    const ty = Math.tan(fovy / 2), tx = ty * aspect, zt = 650, t = D - zt;
    return [nx * tx * t, ny * ty * t, zt];
  }

  function update(t, dt, Mh) {
    let mx = mouse.x, my = mouse.y;
    if (!mouse.inside && t - mouse.last > 1.5) {                // idle: let her gaze wander
      mx = innerWidth * (0.5 + 0.18 * Math.sin(t * 0.23) + 0.06 * Math.sin(t * 0.71));
      my = innerHeight * (0.42 + 0.06 * Math.sin(t * 0.31));
    }
    const nx = clamp(mx / innerWidth * 2 - 1, -1, 1), ny = clamp(my / innerHeight * 2 - 1, -1, 1);

    // head (radians): follows a little everywhere, turns hard toward the far left edge
    const yawT = (nx * 0.12 - smooth(-0.45, -0.95, nx) * 0.9 + smooth(0.6, 0.98, nx) * 0.25) * 0.55;   // up to ~30° left
    const pitchT = ny * 0.13;
    const k = 30, c = 2 * Math.sqrt(k) * 0.85;
    st.head.vy += (k * (yawT - st.head.yaw) - c * st.head.vy) * dt;
    st.head.vp += (k * (pitchT - st.head.pitch) - c * st.head.vp) * dt;
    st.head.yaw += st.head.vy * dt; st.head.pitch += st.head.vp * dt;
    st.roll += ((st.head.yaw * 0.12 + Math.sin(t * 0.4) * 0.006) - st.roll) * Math.min(1, dt * 4);
    st.sway += (clamp(-st.head.vy * 0.8, -1, 1) - st.sway) * Math.min(1, dt * 3);
    const hard = yawT < -0.2;
    if (hard && !st.turnedHard && Math.random() < 0.7) triggerBlink(t);   // people blink on a big turn
    st.turnedHard = hard;

    // eyes: each eyeball aims at the mouse point, clamped inside the orbit
    const target = mouseTarget(mx, my);
    if (t > st.nextMicro) { st.micro = [rand(-0.02, 0.02), rand(-0.02, 0.02)]; st.nextMicro = t + rand(0.4, 1.6); }
    const g0 = norm(M4.dir(Mh, G0)), up = norm(M4.dir(Mh, UP));
    const right = norm(cross(up, g0)), up2 = cross(g0, right);
    const cws = EYES.map(e => M4.pt(Mh, e.C));
    const dMid = norm(sub(target, mul(add(cws[0], cws[1]), 0.5)));   // shared direction: no cross-eyed look
    EYES.forEach((e, i) => {
      const cw = cws[i];
      const d = norm(add(dMid, mul(sub(cws[1 - i], cw), 0.00012))), fz = dot(d, g0);   // a touch of vergence
      const ty = clamp(Math.atan2(dot(d, right), fz) + st.micro[0], -0.62, 0.62);
      const tp = clamp(Math.atan2(dot(d, up2), fz) + st.micro[1], -0.28, 0.3);
      const s = st.eyes[i];
      const rate = Math.hypot(ty - s.yaw, tp - s.pitch) > 0.06 ? 28 : 12;   // saccade vs. smooth pursuit
      s.yaw += (ty - s.yaw) * Math.min(1, dt * rate);
      s.pitch += (tp - s.pitch) * Math.min(1, dt * rate);
      s.cw = cw;
      s.g = norm(add(add(g0, mul(right, Math.tan(s.yaw))), mul(up2, Math.tan(s.pitch))));
    });
    st.up = up;

    // blink: fast close, short hold, slower open
    if (t > st.nextBlink) { triggerBlink(t); st.nextBlink = t + rand(2.2, 6.0); }
    if (st.blinkStart >= 0) {
      const e = t - st.blinkStart, cl = 0.075, h = 0.045, o = 0.17;
      if (e < 0) st.blink = 0;
      else if (e < cl) st.blink = smooth(0, 1, e / cl);
      else if (e < cl + h) st.blink = 1;
      else if (e < cl + h + o) st.blink = 1 - smooth(0, 1, (e - cl - h) / o);
      else { st.blink = 0; if (st.doubleBlink) { st.doubleBlink = false; st.blinkStart = t + 0.08; } else st.blinkStart = -1; }
    }
    const down = clamp(-(st.eyes[0].pitch + st.eyes[1].pitch) / 2 / 0.28, 0, 1);
    st.lid = Math.max(st.blink, down * 0.22);                    // upper lids follow a downward gaze

    // lip press: ease in, hold, ease out
    if (st.pressPhase === 0 && t > st.nextPress) { st.pressPhase = 1; st.pressStart = t; st.pressHold = rand(0.5, 1.6); }
    if (st.pressPhase === 1) {
      const e = t - st.pressStart, ein = 0.35, eout = 0.55;
      if (e < ein) st.press = smooth(0, 1, e / ein);
      else if (e < ein + st.pressHold) st.press = 1;
      else if (e < ein + st.pressHold + eout) st.press = 1 - smooth(0, 1, (e - ein - st.pressHold) / eout);
      else { st.press = 0; st.pressPhase = 0; st.nextPress = t + rand(3, 8); }
    }
    st.pupil = 0.3 + 0.03 * Math.sin(t * 0.5);
    st.mix += (st.mixT - st.mix) * Math.min(1, dt * 2.2);
    if (Math.abs(st.mix - st.mixT) < 0.002) st.mix = st.mixT;
  }

  const hudGaze = document.getElementById('hud-gaze');
  const hudHead = document.getElementById('hud-head');
  const hudState = document.getElementById('hud-state');
  const deg = (r) => { const d = Math.round(r * 180 / Math.PI); return (d >= 0 ? '+' : '') + d + '°'; };

  const t0 = performance.now() / 1000; let prev = t0, hairAcc = 0;
  function frame() {
    const now = performance.now() / 1000;
    const dt = Math.min(0.05, now - prev); prev = now;
    const t = now - t0;
    update(t, dt, headMatrix());
    const Mh = headMatrix();

    hairAcc += dt;
    while (hairAcc > 1 / 60) { simulateHair(Mh, 1 / 60, t); hairAcc -= 1 / 60; }
    let o = 0;
    for (const h of HAIR) for (let j = 0; j < h.p.length - 1; j++) { hairPos.set(h.p[j], o); hairPos.set(h.p[j + 1], o + 3); o += 6; }
    gl.bindBuffer(gl.ARRAY_BUFFER, hairPosBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, hairPos);

    gl.viewport(0, 0, W, H);
    gl.clearColor(0.01, 0.015, 0.02, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, skinTex);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
    const common = { uTime: t, uScreen: [W, H], uFit: [fit.x, fit.y, fit.s], uMix: st.mix, uDpr: dpr };
    const use = (prog) => { gl.useProgram(prog.p); if (prog.u.uTex) gl.uniform1i(prog.u.uTex, 0); if (prog.u.uSkin) gl.uniform1i(prog.u.uSkin, 1); uni(prog, common); };

    // background
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    use(P.bg); gl.bindVertexArray(vaoQuad); gl.drawArrays(gl.TRIANGLES, 0, 3);

    const meshU = { uProj: proj, uView: view, uModel: Mh, uLid: st.lid, uPress: st.press, uBlink: st.blink, uSway: st.sway };
    const eyeU = (i) => ({ uCam: CAM, uEyeC: st.eyes[i].cw, uEyeG: st.eyes[i].g, uEyeUp: st.up, uEyeR: EYES[i].R, uIrisR: EYES[i].r, uPupil: st.pupil });

    if (st.mix < 0.999) {
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
      use(P.face); uni(P.face, meshU);
      gl.bindVertexArray(vaoFace); gl.drawElements(gl.TRIANGLES, counts.face, gl.UNSIGNED_INT, 0);
      use(P.eye); uni(P.eye, meshU);
      uni(P.eye, eyeU(0)); gl.bindVertexArray(vaoEyeR); gl.drawElements(gl.TRIANGLES, counts.eyeR, gl.UNSIGNED_INT, 0);
      uni(P.eye, eyeU(1)); gl.bindVertexArray(vaoEyeL); gl.drawElements(gl.TRIANGLES, counts.eyeL, gl.UNSIGNED_INT, 0);
    }

    // hair strands
    gl.enable(gl.DEPTH_TEST); gl.depthMask(false);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (!st.hideHair) {
      gl.useProgram(P.lines.p); uni(P.lines, { uProj: proj, uView: view, uMix: st.mix });
      gl.bindVertexArray(vaoHair); gl.drawArrays(gl.LINES, 0, segCount * 2);
    }

    // point cloud
    if (st.mix > 0.001) {
      gl.disable(gl.DEPTH_TEST); gl.blendFunc(gl.ONE, gl.ONE);
      use(P.points); uni(P.points, meshU); uni(P.points, { uPt: 2.1 * dpr, uIsEye: 0 });
      gl.bindVertexArray(vaoPtsSurf); gl.drawArrays(gl.POINTS, 0, N_SURF);
      uni(P.points, { uIsEye: 1, ...eyeU(0) }); gl.bindVertexArray(vaoPtsEyeR); gl.drawArrays(gl.POINTS, 0, N_EYE);
      uni(P.points, eyeU(1)); gl.bindVertexArray(vaoPtsEyeL); gl.drawArrays(gl.POINTS, 0, N_EYE);
    }

    // frame fade, vignette, grain
    gl.disable(gl.DEPTH_TEST); gl.depthMask(true); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    use(P.over); gl.bindVertexArray(vaoQuad); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);

    hudGaze.textContent = `GAZE  ${deg(st.eyes[0].yaw)} ${deg(st.eyes[0].pitch)}`;
    hudHead.textContent = `HEAD  YAW ${deg(st.head.yaw)}  PITCH ${deg(st.head.pitch)}`;
    hudState.textContent = `BLINK ${st.blink > 0.02 ? '▮▮▮' : '---'} // LIP ${st.press > 0.02 ? 'PRESS' : 'REST '}`;
    requestAnimationFrame(frame);
  }

  const skinTex = gl.createTexture();
  function upload(t, im, wrap) {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, im);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  }
  const load = (src, what) => new Promise((ok, no) => {
    const im = new Image(); im.onload = () => ok(im); im.onerror = () => no(what); im.src = src;
  });
  Promise.all([
    load(window.FACE_DATA_URI || 'assets/face.jpg', 'assets/face-data.js'),
    load(window.SKIN_DATA_URI || 'assets/face-skin.jpg', 'assets/skin-data.js'),
  ]).then(([photo, skinImg]) => {
    upload(tex, photo, gl.MIRRORED_REPEAT);          // beyond the frame: mirrored skin / hair
    upload(skinTex, skinImg, gl.CLAMP_TO_EDGE);
    resize();
    addEventListener('resize', resize);
    const ld = document.getElementById('loading');
    ld.style.opacity = '0'; setTimeout(() => ld.remove(), 700);
    requestAnimationFrame(frame);
  }, (what) => fail('无法加载人脸贴图 ' + what));
})();
