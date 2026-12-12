import * as T from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const $ = (id) => document.getElementById(id);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const DEG = Math.PI / 180;

// ------------------------------------------------------------------ data
const info = window.HEAD_INFO;
const raw = Uint8Array.from(atob(window.HEAD_BIN), (c) => c.charCodeAt(0)).buffer;
const TYPES = { Float32Array, Uint16Array, Int16Array, Uint8Array, Uint32Array };
const arr = (name) => { const a = info.arrays[name]; return new TYPES[a.t](raw, a.o, a.n); };
const unq = (name) => { const s = info.arrays[name].s, a = arr(name), o = new Float32Array(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] * s; return o; };
const loadTex = (uri, srgb) => new Promise((res, rej) => new T.TextureLoader().load(uri, (t) => {
  t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace; t.anisotropy = 8; res(t);
}, undefined, rej));

// ------------------------------------------------------------------ head turning on the neck (shared by every shader)
const U = { turn: { value: 0 }, nod: { value: 0 }, time: { value: 0 }, led: { value: 1 }, wind: { value: new T.Vector2() }, thick: { value: 1 }, view: { value: new T.Vector3(0, 0, 0) }, side: { value: 0 }, inside: { value: 0 } };
const PIVOT = new T.Vector3(0, -5, 0);
const TURN = /* glsl */`
uniform float uTurn; uniform float uNod;
float headW(float y){ return smoothstep(-13.5, -5.0, y); }
vec3 turnDir(vec3 v, float w){
  float a = uNod * w, b = uTurn * w; float ca = cos(a), sa = sin(a), cb = cos(b), sb = sin(b);
  v = vec3(v.x, ca * v.y - sa * v.z, sa * v.y + ca * v.z);
  return vec3(cb * v.x + sb * v.z, v.y, -sb * v.x + cb * v.z);
}
vec3 turnPos(vec3 p){ vec3 c = vec3(0., -5., 0.); return turnDir(p - c, headW(p.y)) + c; }
`;
// The back of the head is sliced off behind the ears, along a plane that leans forward towards the chest.
// Everything with cutD < 0 (measured on the unturned model) is gone.
const CUT = { slope: .312, off: 2.733 };
const cutD = (y, z) => z + CUT.slope * y + CUT.off;
const CUTG = `float cutD(vec3 p){ return p.z + ${CUT.slope.toFixed(4)} * p.y + ${CUT.off.toFixed(4)}; }\n`;
function withTurn(sh) {
  sh.uniforms.uTurn = U.turn; sh.uniforms.uNod = U.nod;
  sh.vertexShader = TURN + sh.vertexShader
    .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n objectNormal = turnDir(objectNormal, headW(position.y));')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed = turnPos(transformed);');
}
// Light measured from the film: irradiance as a function of the camera-space normal
const LIGHT = (() => { const n = Math.sqrt(info.light.length / 3), d = new Uint16Array(n * n * 4); for (let i = 0; i < n * n; i++) { for (let c = 0; c < 3; c++) d[i * 4 + c] = T.DataUtils.toHalfFloat(info.light[i * 3 + c]); d[i * 4 + 3] = T.DataUtils.toHalfFloat(1); }
  const t = new T.DataTexture(d, n, n, T.RGBAFormat, T.HalfFloatType); t.minFilter = t.magFilter = T.LinearFilter; t.needsUpdate = true; return { value: t }; })();
const FILM = 'uniform sampler2D uLight; vec3 film(vec3 n){ float l = length(n.xy); vec2 q = n.xy * min(1., .95 / max(l, 1e-4)); if (n.z < 0.) q = normalize(n.xy + 1e-5) * .95; return texture2D(uLight, q * .5 + .5).rgb * 1.38; }\n';
function depthMat() { const m = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.DoubleSide }); m.onBeforeCompile = withTurn; return m; }

// ------------------------------------------------------------------ skin
// wrapped, colour-dependent diffuse: light bleeds further into the shadow in red, like blood under skin
const SSS = T.ShaderChunk.lights_physical_pars_fragment.replace(
  'vec3 irradiance = dotNL * directLight.color;',
  `float ndl = dot( geometryNormal, directLight.direction );
   vec3 wr = uSkin * vec3(.34, .13, .07);
   vec3 irradiance = pow( clamp( (vec3(ndl) + wr) / (1. + wr), 0., 1. ), 1. + wr ) * directLight.color;`);
function skinMaterial(map, mask, kind) {
  const m = new T.MeshPhysicalMaterial({ side: kind === 'relief' ? T.FrontSide : T.DoubleSide, map, roughness: .5, metalness: 0, bumpMap: kind === 'back' ? null : mask, bumpScale: .8, specularIntensity: .75, envMapIntensity: .55 });
  if (kind === 'back') m.map = null;
  m.onBeforeCompile = (sh) => {
    withTurn(sh);
    sh.uniforms.uLed = U.led; sh.uniforms.uTime = U.time; sh.uniforms.uMask = { value: mask }; sh.uniforms.uSkin = { value: 1 }; sh.uniforms.uLight = LIGHT; sh.uniforms.uTone = U.tone; sh.uniforms.uView = U.view; sh.uniforms.uSide = U.side; sh.uniforms.uInside = U.inside;
    sh.vertexShader = sh.vertexShader.replace('void main() {', 'attribute vec2 aux; varying vec2 vAux; varying vec3 vP;\nvoid main() {\n vAux = aux; vP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        ${FILM} uniform float uLed, uTime, uSkin; uniform sampler2D uMask, uTone; uniform vec3 uView; uniform float uSide, uInside;
        vec3 tone(float i, vec2 uv){ float n = ${info.angles.length.toFixed(1)}, e = .5 / 128.; vec2 q = vec2((i + clamp(uv.x, e, 1. - e)) / n, uv.y); return (texture2D(uTone, q).rgb - .5) * 3.; } varying vec2 vAux; varying vec3 vP;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
        vec3 gMask; float gHard;`)
      .replace('#include <bumpmap_pars_fragment>', T.ShaderChunk.bumpmap_pars_fragment.replace(/ \)\.x/g, ' ).z'))
      .replace('#include <lights_physical_pars_fragment>', SSS)
      .replace('#include <map_fragment>', `#include <map_fragment>
        ${kind === 'back' ? 'gMask = vec3(0., 0., .5); diffuseColor.rgb = mix(vec3(.375, .245, .185), vec3(.0045, .0046, .0055), smoothstep(-7.5, -5.5, vP.y - .35 * max(0., -vP.z)));' : 'gMask = texture2D(uMask, vMapUv).rgb;'}
        gHard = ${kind === 'relief' ? 'smoothstep(.15, .6, gMask.g)' : 'smoothstep(.3, .8, gMask.g)'};
        if (vP.z + ${CUT.slope.toFixed(4)} * vP.y + ${CUT.off.toFixed(4)} < 0.) discard;
        if (!gl_FrontFacing && uInside < .5) discard;      // the hollow is only drawn when the opening faces the viewer
        float ao = clamp(vAux.y, .02, 1.);
        float sc = ${kind === 'back' ? 'smoothstep(-7.5, -5.5, vP.y - .35 * max(0., -vP.z))' : kind === 'relief' ? '0.' : 'smoothstep(.45, .95, vAux.x) * (1. - gHard)'};
        ${kind === 'face' ? 'diffuseColor.rgb = mix(diffuseColor.rgb, min(diffuseColor.rgb, vec3(.0045, .0046, .0055)), sc);' : ''}
        // black top
        float neckline = -14.6 - 2.6 * smoothstep(8.5, 0., abs(vP.x)) * smoothstep(-4., 4., vP.z) + 1.1 * smoothstep(6.4, 8.2, abs(vP.x)) ;
        float cloth = smoothstep(.06, -.06, vP.y - neckline);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.006, .007, .009), cloth);`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness;
        roughnessFactor = mix(roughnessFactor, .44, gHard); roughnessFactor = mix(roughnessFactor, .85, max(sc, cloth));
        roughnessFactor += (.5 - gMask.b) * .35 * (1. - gHard);`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gHard * .25;')
      .replace('#include <opaque_fragment>', `vec3 sp = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
        // mirror terms overflow at grazing silhouettes: drop those instead of letting them sparkle
        float grz = smoothstep(.02, .16, dot(normalize(vNormal), normalize(vViewPosition)));
        for (int i = 0; i < 3; i++) if (!(sp[i] >= 0. && sp[i] < 2.5)) sp = vec3(0.);
        vec3 L = film(normal); vec3 Ls = film(normalize(vNormal));
        float occ = smoothstep(.0, .55, ao);
        vec3 tint = mix(vec3(.62, .24, .17), vec3(1.), occ);   // folds glow a little red instead of going grey
        vec3 skinC = diffuseColor.rgb * mix(L, Ls, vec3(.45, .2, .1)) * mix(tint * occ, vec3(1.), .12);
        skinC = mix(skinC, min(skinC, vec3(.030, .014, .011)), smoothstep(.42, .18, ao));
        float nk_ = mix(smoothstep(-2.5, 2.5, vP.z), 1., smoothstep(-8., -5.5, vP.y)) * smoothstep(-12.5, -9., vP.y); skinC *= mix(vec3(.43, .52, .55), vec3(1.), max(nk_, sc));
        ${kind === 'back' ? '' : 'if (uView.z > 0.) skinC *= exp(mix(mix(tone(uView.x, vMapUv), tone(uView.x + 1., vMapUv), uView.y), .5 * (tone(uView.x + 1., vMapUv) + tone(uView.x + 1., vec2(1. - vMapUv.x, vMapUv.y))), uSide) * uView.z * smoothstep(.08, .5, ao) * nk_);'}
        vec3 hardC = diffuseColor.rgb * (Ls * .55 + .10) * mix(.35, 1., occ) + min(sp, vec3(.5)) * grz * .30;
        outgoingLight = mix(skinC + min(sp, vec3(.5)) * grz * occ * .05 * (1. - max(sc, cloth)), hardC, gHard) + totalEmissiveRadiance;
        if (!gl_FrontFacing) {      // edge of the shell, between the skin and the lining
          float deep = vP.z + ${CUT.slope.toFixed(4)} * vP.y + ${CUT.off.toFixed(4)};
          vec3 nI = -normalize(vNormal);
          outgoingLight = vec3(.30, .205, .165) * (film(nI) * .8 + .05) * mix(1., .30, smoothstep(0., 15., deep)) * mix(.55, 1., max(0., dot(nI, normalize(vViewPosition))));
        }
        #include <opaque_fragment>`)
      .replace('#include <emissivemap_fragment>', `
        ${kind === 'back' ? '' : `float seed = floor(vMapUv.x * 46.) + floor(vMapUv.y * 46.) * 7.;
        float pulse = .62 + .38 * sin(uTime * (1.4 + mod(seed, 5.) * .55) + seed);
        totalEmissiveRadiance += gMask.r * pow(diffuseColor.rgb, vec3(1.3)) * 2.2 * pulse * uLed;
        `}`);
  };
  return m;
}

// ------------------------------------------------------------------ eyes
const IRIS = .61;                       // cm
function eyeGeometry(R) {
  const g = new T.SphereGeometry(1, 72, 48); g.rotateX(Math.PI / 2);   // pole towards +z
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) * R, y = p.getY(i) * R, z = p.getZ(i) * R, r = Math.hypot(x, y);
    const bulge = z > 0 ? .13 * Math.pow(Math.max(0, 1 - (r / (IRIS * 1.12)) ** 2), 1.15) : 0;
    p.setXYZ(i, x, y, z + bulge);
  }
  g.computeVertexNormals(); return g;
}
function eyeMaterial(lid) {
  return new T.ShaderMaterial({ uniforms: { uLid: lid, uLight: LIGHT },
    vertexShader: `varying vec3 vL, vVL, vN, vE; void main(){ vL = position; vec3 camL = (inverse(modelMatrix) * vec4(cameraPosition, 1.)).xyz; vVL = normalize(position - camL);
      vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.); vE = mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */`varying vec3 vL, vVL, vN, vE; uniform vec4 uLid; ${FILM}
      float h1(float n){ return fract(sin(n) * 43758.5453); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); float a = dot(i, vec2(1., 57.)); return mix(mix(h1(a), h1(a+1.), f.x), mix(h1(a+57.), h1(a+58.), f.x), f.y); }
      void main(){
        if (vL.z < -.05) {                     // the back of the ball, seen from inside the shell: no iris
          vec3 nb = normalize(vN); float fb = max(0., -dot(nb, normalize(vE)));
          gl_FragColor = vec4(vec3(.36, .29, .26) * (film(nb) * .75 + .035) * .62 * mix(.3, 1., fb), 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          return; }
        float r0 = length(vL.xy);
        // refraction: look through the cornea onto an iris plane that lies deeper
        vec3 rd = refract(normalize(vVL), normalize(vec3(vL.xy * .55, 1.)), 1. / 1.336);
        float depth = max(0., .16 + .10 * (1. - smoothstep(0., ${IRIS}, r0)));
        vec2 q = vL.xy + rd.xy / max(.35, -rd.z) * depth * step(.0, vL.z);
        float r = length(q) / ${IRIS}, a = atan(q.y, q.x);
        float fib = n2(vec2(a * 22., r * 3.)) * .6 + n2(vec2(a * 55. + 9., r * 5.)) * .4, crypt = n2(vec2(a * 7., r * 6.));
        vec3 iris = mix(vec3(.030, .0125, .0075), vec3(.0075, .005, .0045), smoothstep(.45, 1., r));
        iris *= .55 + .95 * fib; iris += vec3(.018, .007, .003) * smoothstep(.66, .38, r) * crypt;
        iris *= 1. - .88 * smoothstep(.74, 1.02, r);
        iris *= .75 + 1.3 * smoothstep(-.2, 1., dot(q / ${IRIS}, normalize(vec2(.45, -.85))));
        iris = mix(vec3(.003), iris, smoothstep(.37, .45, r));
        vec3 scl = vec3(.175, .140, .130);
        float vein = smoothstep(.60, .78, n2(vec2(a * 9. + n2(vL.xy * 9.) * 2., r0 * 5.))) * smoothstep(.75, 1.15, r0);
        scl = mix(scl, vec3(.42, .15, .12), vein * .25 + .5 * smoothstep(.85, 1.2, r0));
        vec3 c = mix(iris, scl, smoothstep(.90, 1.10, r0 / ${IRIS}));
        float y = vL.y;                        // heights of the lids are given in the eyeball frame
        float sh_ = smoothstep(uLid.x + .04, uLid.x - .40, y) * smoothstep(uLid.y - .02, uLid.y + .14, y);
        c *= mix(vec3(.10, .065, .06), vec3(1.), sh_) * mix(.35, 1., smoothstep(1.22, .75, r0));
        vec3 N = normalize(vN), V = normalize(vE), R = reflect(V, N);
        c *= film(normalize(N * vec3(.6, .6, 1.)));
        // catch lights: the lamp up left and the weak wall opposite
        float lid_ = smoothstep(uLid.x + .02, uLid.x - .12, y);
        vec3 k = normalize(vec3(-.36, .60, .74)); vec3 d = R - k * dot(R, k);
        float box = smoothstep(.085, .04, abs(d.x)) * smoothstep(.075, .035, abs(d.y - d.x * .2)) * step(0., dot(R, k));
        c += vec3(.46, .52, .56) * box * lid_ * .6 + vec3(.05, .10, .12) * smoothstep(.9, .99, dot(R, normalize(vec3(.6, .1, .8)))) * .2 * lid_;
        c += film(N) * .02 * pow(1. - max(0., -dot(N, V)), 3.);
        gl_FragColor = vec4(c, 1.);
      }` });
}

// ------------------------------------------------------------------ hair
function hairMesh(lights) {
  const P = unq('hair'), M = arr('hmeta'), G = info.SEG, n = M.length / 4;
  const pos = new Float32Array(n * G * 6), tan = new Float32Array(n * G * 6), at = new Float32Array(n * G * 8), idx = new Uint32Array(n * (G - 1) * 6);
  let k = 0; const ends = []; const order = []; for (let s = 0; s < n; s++) if (M[s * 4 + 3]) order.push(s); for (let s = 0; s < n; s++) if (!M[s * 4 + 3]) order.push(s);
  for (const s of order) { for (let j = 0; j < G; j++) {
    const o = (s * G + j) * 3, a = (s * G + Math.max(0, j - 1)) * 3, b = (s * G + Math.min(G - 1, j + 1)) * 3;
    for (let e = 0; e < 2; e++) {
      const v = (s * G + j) * 2 + e;
      for (let c = 0; c < 3; c++) { pos[v * 3 + c] = P[o + c]; tan[v * 3 + c] = P[b + c] - P[a + c]; }
      at[v * 4] = (e ? 1 : -1) * M[s * 4]; at[v * 4 + 1] = j / (G - 1); at[v * 4 + 2] = M[s * 4 + 1]; at[v * 4 + 3] = M[s * 4 + 2] + (M[s * 4 + 3] ? 2 : 0);
    }
    if (j < G - 1 && Math.max(cutD(P[o + 1], P[o + 2]), cutD(P[o + 4], P[o + 5])) > 0) { const v = (s * G + j) * 2; idx.set([v, v + 1, v + 2, v + 2, v + 1, v + 3], k); k += 6; }
  } ends.push(k); }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('tang', new T.BufferAttribute(tan, 3)); g.setAttribute('at', new T.BufferAttribute(at, 4)); g.setIndex(new T.BufferAttribute(idx.slice(0, k), 1));
  const body = /* glsl */`
    attribute vec3 tang; attribute vec4 at; uniform float uTime; uniform vec2 uWind; uniform float uThick;
    varying vec3 vT; varying vec3 vW; varying vec4 vA; varying vec3 vN; varying float vC;
    ${TURN} ${CUTG}
    vec4 strand(){
      float loose = step(1.5, at.w), t = at.y;
      vec3 p = turnPos(position); vC = cutD(position);
      float f = t * t * (.35 + .65 * at.z) * (loose > .5 ? 1.5 : 1.);
      float ph = at.z * 6.28 + position.y * .12;
      p.x += f * (sin(uTime * .9 + ph) * .16 + sin(uTime * 2.1 + ph * 1.7) * .06 + uWind.x);
      p.z += f * (cos(uTime * .7 + ph) * .12 + uWind.y);
      vT = normalize((modelMatrix * vec4(turnDir(tang, headW(position.y)), 0.)).xyz);
      vN = normalize((modelMatrix * vec4(turnDir(normalize(vec3(position.x, max(0., position.y - 4.) * .9, position.z - 1.)), headW(position.y)), 0.)).xyz);
      vA = at;
      vec4 wp = modelMatrix * vec4(p, 1.); vW = wp.xyz;
      vec4 mv = viewMatrix * wp; vec3 tv = normalize((viewMatrix * vec4(vT, 0.)).xyz);
      vec3 sd = cross(tv, normalize(mv.xyz)); sd /= max(.2, length(sd));
      float w = at.x * mix(uThick, 1., loose) * (1. - .8 * pow(t, 3.)) * smoothstep(-.012, .03, t);
      mv.xyz += sd * w; return mv;
    }`;
  const uni = { uTurn: U.turn, uNod: U.nod, uTime: U.time, uWind: U.wind, uThick: U.thick, uKey: { value: lights.key }, uRim: { value: lights.rim }, uRed: { value: lights.red }, uLight: LIGHT };
  const m = new T.ShaderMaterial({
    uniforms: uni, side: T.DoubleSide,
    vertexShader: body + 'void main(){ gl_Position = projectionMatrix * strand(); }',
    fragmentShader: /* glsl */`
      varying vec3 vT; varying vec3 vW; varying vec4 vA; varying vec3 vN; varying float vC; uniform vec3 uKey, uRim, uRed; ${FILM}
      float spec(vec3 T, vec3 V, vec3 L, float e){ float d = dot(T, normalize(V + L)); return pow(max(0., 1. - d * d), e * .5) * smoothstep(-1., 0., d); }
      void main(){
        if (vC < 0.) discard;
        vec3 V = normalize(cameraPosition - vW); float loose = step(1.5, vA.w), lay = vA.w - 2. * loose;
        vec3 T1 = normalize(vT + vN * (vA.z - .5) * .22), T2 = normalize(vT + vN * ((vA.z - .5) * .3 - .10));
        float occ = mix(.25, 1., lay * lay) * mix(.6, 1., smoothstep(0., .12, vA.y)); occ = max(occ, loose * .9);
        vec3 N = normalize((viewMatrix * vec4(vN, 0.)).xyz), L = film(N);
        vec3 base = mix(vec3(.0022, .0023, .0028), vec3(.0045, .0041, .0044), vA.z * vA.z);
        vec3 K = normalize(uKey), R = normalize(uRim), D = normalize(uRed);
        float wk = smoothstep(-.35, .7, dot(vN, K)), wr = smoothstep(-.1, .7, dot(vN, R));
        vec3 c = base * (.25 + L * 1.1);
        c += vec3(.017, .023, .028) * spec(T1, V, K, 170.) * wk * (.35 + .65 * vA.z) + vec3(.0042, .0042, .0048) * spec(T2, V, K, 40.) * wk;
        c += vec3(.004, .020, .030) * spec(T1, V, R, 60.) * wr;
        gl_FragColor = vec4(c * occ, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new T.Mesh(g, m); mesh.frustumCulled = false; mesh.castShadow = true;
  mesh.customDepthMaterial = new T.ShaderMaterial({ uniforms: uni, side: T.DoubleSide, vertexShader: body + 'varying vec2 vZ; void main(){ gl_Position = projectionMatrix * strand(); vZ = gl_Position.zw; }',
    fragmentShader: '#include <packing>\nvarying vec2 vZ; varying vec4 vA; void main(){ if (vA.w > 1.5) discard; gl_FragColor = packDepthToRGBA(.5 * vZ.x / vZ.y + .5); }' });
  mesh.userData.amount = (f) => g.setDrawRange(0, ends[Math.max(0, Math.round(n * f) - 1)]);
  return mesh;
}

// ------------------------------------------------------------------ the hollow behind the face
function liningMesh(geo) {            // inner wall of the shell: the same surface, moved inwards, seen from behind
  const m = new T.ShaderMaterial({ side: T.BackSide, uniforms: { uTurn: U.turn, uNod: U.nod, uLight: LIGHT },
    vertexShader: TURN + CUTG + 'varying vec3 vN, vV; varying float vC; void main(){ vec3 q = position - normal * .2; vC = cutD(q); float w = headW(position.y); vec4 p = modelViewMatrix * vec4(turnPos(q), 1.); vV = -p.xyz; vN = normalMatrix * turnDir(-normal, w); gl_Position = projectionMatrix * p; }',
    fragmentShader: FILM + /* glsl */`varying vec3 vN, vV; varying float vC;
      void main(){ if (vC < 0.) discard; vec3 N = normalize(vN), V = normalize(vV);
        float deep = smoothstep(0., 16., vC), f = max(0., dot(N, V));
        vec3 c = vec3(.30, .205, .165) * (film(N) * .75 + .035) * mix(1., .42, deep) * mix(.45, 1., f);
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const q = new T.Mesh(geo, m); q.frustumCulled = false; return q;
}

// ------------------------------------------------------------------ surroundings
function studio(renderer) {           // reflections: a softbox, a window and two neon tubes
  const s = new T.Scene(); s.background = new T.Color(0x020406);
  const box = (c, i, w, h, p) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(i), side: T.DoubleSide })); m.position.set(...p); m.lookAt(0, 0, 0); s.add(m); };
  box(0xdfeaff, 9, 5, 6.5, [-7, 6, 8]); box(0x9fc4d8, 1.1, 14, 8, [0, 3, 12]); box(0x27c4ff, 7, 1.6, 9, [10, 2, -5]); box(0xff2036, 2.4, .8, 6, [9, -3, -3]); box(0x1a3a40, 1.2, 30, 30, [0, 0, -14]); box(0x3a3330, .8, 30, 30, [0, -12, 0]);
  const g = new T.PMREMGenerator(renderer); const t = g.fromScene(s, .02).texture; g.dispose(); return t;
}
function backdrop() {
  const m = new T.ShaderMaterial({ depthWrite: false, depthTest: false, uniforms: { uTime: U.time, uAsp: { value: 1 }, uYaw: { value: 0 } },
    vertexShader: 'varying vec2 v; void main(){ v = position.xy; gl_Position = vec4(position.xy, 1., 1.); }',
    fragmentShader: /* glsl */`varying vec2 v; uniform float uTime, uAsp, uYaw;
      float bo(vec2 p, vec2 c, float r){ return (smoothstep(r * 1.25, r * .5, length(p - c)) * .7); }
      float panel(vec2 p, vec2 c, vec2 h, float b){ vec2 d = abs(p - c) - h; return smoothstep(b, -b, max(d.x, d.y)); }
      void main(){ vec2 p = vec2(v.x * uAsp, v.y); float s = uYaw * .25;
        vec3 c = mix(vec3(.004, .008, .010), vec3(.014, .034, .038), smoothstep(-1.1, .9, p.y) * smoothstep(2.4, .2, abs(p.x)));
        vec2 q = p + vec2(s, 0.);
        for (int i = 0; i < 7; i++) { float f = float(i); c += vec3(.010, .026, .028) * panel(q, vec2(-2.7 + f * .92, .28 + .18 * sin(f * 2.3)), vec2(.36, .34 + .1 * sin(f * 5.)), .05); c -= vec3(.003, .008, .009) * panel(q, vec2(-2.7 + f * .92, -.62), vec2(.40, .2), .04); }
        float k = .75 + .25 * sin(uTime * 1.3);
        c += vec3(.55, .02, .04) * (bo(q, vec2(1.16, -.12), .055) + .7 * bo(q, vec2(1.10, -.30), .036) + .7 * bo(q, vec2(.98, -.47), .036)) * k;
        c += vec3(.02, .22, .36) * .5 * (bo(q, vec2(-1.42, .34), .05) + bo(q, vec2(-1.62, .10), .035) * .8);
        c *= 1. - .35 * smoothstep(.5, 1.6, length(p * vec2(.6, .9)));
        gl_FragColor = vec4(max(c, 0.) * .42, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const q = new T.Mesh(new T.PlaneGeometry(2, 2), m); q.frustumCulled = false; q.renderOrder = -10; return q;
}

// ------------------------------------------------------------------ main
async function main() {
  const [skin, mask, tone] = await Promise.all([loadTex(window.SKIN_URI, true), loadTex(window.MASK_URI, false), loadTex(window.TONE_URI, false)]);
  tone.generateMipmaps = false; tone.minFilter = T.LinearFilter; U.tone = { value: tone };
  const renderer = new T.WebGLRenderer({ canvas: $('gl'), antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!window.__KEEP });
  renderer.toneMapping = T.NoToneMapping;
  
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(24, 1, 5, 300);
  scene.environment = studio(renderer); scene.environmentIntensity = .34;
  const bd = backdrop(); scene.add(bd);

  const key = new T.DirectionalLight(0xfff6ee, 2.2); key.position.set(-26, 26, 38); 
  Object.assign(key.shadow.camera, { left: -17, right: 17, top: 18, bottom: -20, near: 10, far: 100 }); key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -.0006; key.shadow.normalBias = .09; key.shadow.radius = 5;
  const rim = new T.DirectionalLight(0x2fb4ff, 2.2); rim.position.set(34, 12, -20);
  const red = new T.DirectionalLight(0xff2a3c, .38); red.position.set(30, -14, 8);
  const fill = new T.DirectionalLight(0xa9c4d2, .62); fill.position.set(20, 2, 34);
  scene.add(key, rim, fill);

  // ---- model
  const bust = new T.Group(); scene.add(bust);
  const S = info.S, base = arr('pos'), VN = base.length / 3, cur = base.slice(), nrm = new Float32Array(S * 3);
  const rv = arr('rv'), fi = arr('fi'), bi = arr('bi'), ao = arr('ao'), scalp = arr('scalp');
  const triV = new Uint16Array(fi.length + bi.length); for (let i = 0; i < fi.length; i++) triV[i] = rv[fi[i]]; for (let i = 0; i < bi.length; i++) triV[fi.length + i] = rv[bi[i]];
  const morphs = info.morphs.map((name) => ({ name, idx: arr('mi_' + name), val: unq('mv_' + name), w: 0 }));
  const W = Object.fromEntries(morphs.map((m) => [m.name, m]));

  const headG = new T.BufferGeometry(), hp = new Float32Array(rv.length * 3), hn = new Float32Array(rv.length * 3), aux = new Float32Array(rv.length * 2);
  for (let i = 0; i < rv.length; i++) { aux[i * 2] = scalp[rv[i]] / 255; aux[i * 2 + 1] = ao[rv[i]] / 255; }
  headG.setAttribute('position', new T.BufferAttribute(hp, 3)); headG.setAttribute('normal', new T.BufferAttribute(hn, 3)); headG.setAttribute('uv', new T.BufferAttribute(arr('ruv').slice(), 2)); headG.setAttribute('aux', new T.BufferAttribute(aux, 2));
  const all = new Uint16Array(fi.length + bi.length); all.set(fi); all.set(bi, fi.length); headG.setIndex(new T.BufferAttribute(all, 1)); headG.addGroup(0, fi.length, 0); headG.addGroup(fi.length, bi.length, 1);
  const head = new T.Mesh(headG, [skinMaterial(skin, mask, 'face'), skinMaterial(skin, mask, 'back')]); head.castShadow = head.receiveShadow = true; head.customDepthMaterial = depthMat(); head.frustumCulled = false; bust.add(head);

  const rt = arr('rt'), rb = arr('rb'), rh = arr('rh'), ri = arr('ri'), RN = rh.length;
  const relG = new T.BufferGeometry(), rp = new Float32Array(RN * 3), rn = new Float32Array(RN * 3), raux = new Float32Array(RN * 2); for (let i = 0; i < RN; i++) { raux[i * 2 + 1] = rh[i] <= 0 ? .45 : .75 + .25 * smooth(.02, .2, rh[i]); }
  relG.setAttribute('position', new T.BufferAttribute(rp, 3)); relG.setAttribute('normal', new T.BufferAttribute(rn, 3)); relG.setAttribute('uv', new T.BufferAttribute(arr('ruv2').slice(), 2)); relG.setAttribute('aux', new T.BufferAttribute(raux, 2)); relG.setIndex(new T.BufferAttribute(ri.slice(), 1));
  const relief = new T.Mesh(relG, skinMaterial(skin, mask, 'relief')); relief.castShadow = relief.receiveShadow = true; relief.customDepthMaterial = depthMat(); relief.frustumCulled = false; bust.add(relief);

  const lashG = new T.BufferGeometry(), lp = new Float32Array(info.LN * 3); lashG.setAttribute('position', new T.BufferAttribute(lp, 3)); lashG.setAttribute('uv', new T.BufferAttribute(arr('luv').slice(), 2)); lashG.setIndex(new T.BufferAttribute(arr('li').slice(), 1));
  const lash = new T.Mesh(lashG, new T.ShaderMaterial({ side: T.DoubleSide, transparent: true, depthWrite: false, uniforms: { uTurn: U.turn, uNod: U.nod },
    vertexShader: TURN + 'varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(turnPos(position), 1.); }',
    fragmentShader: /* glsl */`varying vec2 v; float h(float n){ return fract(sin(n * 12.9898) * 43758.5453); }
      void main(){ float lower = step(50., v.x); float s = v.x - lower * 100.; float strip = floor(s * .5 + .001); s = clamp(s - strip * 2., 0., 1.); float t = v.y;
        float n = mix(30., 22., lower), a = 0.;
        for (int k = -1; k <= 1; k++) { float id = floor(s * n) + float(k), r = h(id + strip * 37.); float L = mix(.50 + .32 * r, .30 + .2 * r, lower); L *= smoothstep(0., .12, s) * smoothstep(1., .9, s) * .6 + .4;
          float x = (id + .5 + (r - .5) * .7 + (h(id * 3.1 + strip) - .5) * 1.5 * t) / n; float w = (.115 * (1. - t / L) + .015) / n * step(t, L); a = max(a, smoothstep(w + fwidth(s) * .8, w * .4, abs(s - x)) * step(.0001, w)); }
        a *= mix(.85, .42, lower); if (a < .02) discard; gl_FragColor = vec4(vec3(.006, .005, .006), a); }` }));
  lash.frustumCulled = false; lash.renderOrder = 3; bust.add(lash);

  // dark oral cavity, so nothing shows through between the lips
  const cav = new T.Mesh(new T.SphereGeometry(1, 24, 16), new T.MeshBasicMaterial({ color: 0x050202 })); cav.scale.set(2.6, 2.2, 3.4); cav.position.set(0, -3.6, 5.2).sub(PIVOT);
  const headPivot = new T.Group(); headPivot.add(cav); bust.add(headPivot);
  const eyes = info.eyes.map((e, i) => {
    const lid = { value: new T.Vector4(.5, -.5, 0, 1) };
    const m = new T.Mesh(eyeGeometry(e.R), eyeMaterial(lid)); m.position.set(...e.c).sub(PIVOT); m.receiveShadow = true; headPivot.add(m);
    return { m, lid, c: new T.Vector3(...e.c), R: e.R, side: i ? -1 : 1, yaw: 0, pitch: 0 };
  });
  // lid rims, for the contact shadow on the eyeballs
  for (const e of eyes) { let up = -1, lo = -1, bu = 1e9, bl = 1e9; for (let i = 0; i < S; i++) { const x = base[i * 3] - e.c.x, y = base[i * 3 + 1] - e.c.y, z = base[i * 3 + 2] - e.c.z, d = Math.hypot(x, y, z) - e.R; if (z < .6 || Math.abs(x) > .22 || d > .22) continue; if (y > .02 && y < bu) { bu = y; up = i; } if (y < .02 && -y < bl) { bl = -y; lo = i; } } e.up = up; e.lo = lo; }
  const lining = liningMesh(headG); bust.add(lining);
  const hair = hairMesh({ key: key.position, rim: rim.position, red: red.position }); bust.add(hair);

  // The fitted mesh has a kinked fold above each eye that turns into a dark diagonal band when the lid
  // moves: light the upper lids with softened normals instead, and drop the occlusion baked for the open eye.
  const lidV = [], lidW = [], lidN = [], lidE = [];
  { const w = new Float32Array(S), drop = new Float32Array(S); for (const q of morphs) if (/^blink/.test(q.name)) for (let i = 0; i < q.idx.length; i++) if (q.idx[i] < S) drop[q.idx[i]] = Math.max(drop[q.idx[i]], -q.val[i * 3 + 1]);
    for (const e of eyes) for (let i = 0; i < S; i++) { const x = (base[i * 3] - e.c.x) * e.side, y = base[i * 3 + 1] - e.c.y, z = base[i * 3 + 2] - e.c.z; if (z < -.2) continue;
      w[i] = Math.max(w[i], Math.max(smooth(-.05, .12, y), smooth(.04, .16, drop[i])) * smooth(2.6, 1.1, y) * smooth(3.1, 1.3, Math.abs(x))); }
    const id = new Map(); for (let i = 0; i < S; i++) if (w[i] > .01) { id.set(i, lidV.length); lidV.push(i); lidW.push(w[i]); lidE.push(base[i * 3] * eyes[0].c.x > 0 ? 0 : 1); lidN.push(new Set()); }
    for (let t = 0; t < triV.length; t += 3) for (let k = 0; k < 3; k++) { const a = id.get(triV[t + k]); if (a !== undefined) { lidN[a].add(triV[t + (k + 1) % 3]); lidN[a].add(triV[t + (k + 2) % 3]); } }
    for (let i = 0; i < lidN.length; i++) lidN[i] = [...lidN[i]];
    for (let i = 0; i < rv.length; i++) { const k = w[rv[i]]; if (k > 0) aux[i * 2 + 1] = aux[i * 2 + 1] + (Math.max(aux[i * 2 + 1], .55) - aux[i * 2 + 1]) * k; } headG.attributes.aux.needsUpdate = true; }
  const lidT = new Float32Array(lidV.length * 3);
  function smoothLids() {
    for (let it = 0; it < 16; it++) {
      for (let j = 0; j < lidV.length; j++) { let x = 0, y = 0, z = 0; for (const n of lidN[j]) { x += nrm[n * 3]; y += nrm[n * 3 + 1]; z += nrm[n * 3 + 2]; } const l = Math.hypot(x, y, z) || 1, o = lidV[j] * 3, k = lidW[j] * .7; lidT[j * 3] = nrm[o] * (1 - k) + x / l * k; lidT[j * 3 + 1] = nrm[o + 1] * (1 - k) + y / l * k; lidT[j * 3 + 2] = nrm[o + 2] * (1 - k) + z / l * k; }
      for (let j = 0; j < lidV.length; j++) { const o = lidV[j] * 3, l = Math.hypot(lidT[j * 3], lidT[j * 3 + 1], lidT[j * 3 + 2]) || 1; nrm[o] = lidT[j * 3] / l; nrm[o + 1] = lidT[j * 3 + 1] / l; nrm[o + 2] = lidT[j * 3 + 2] / l; }
    }
    // ... and mostly as one surface, so that the strip over the eyeball does not catch the key light on its own
    const M = [[0, 0, 0], [0, 0, 0]]; for (let j = 0; j < lidV.length; j++) for (let k = 0; k < 3; k++) M[lidE[j]][k] += nrm[lidV[j] * 3 + k] * lidW[j];
    for (const v of M) { const l = Math.hypot(...v) || 1; for (let k = 0; k < 3; k++) v[k] /= l; }
    for (let j = 0; j < lidV.length; j++) { const o = lidV[j] * 3, v = M[lidE[j]], k = lidW[j] ** 1.5 * .5, x = nrm[o] * (1 - k) + v[0] * k, y = nrm[o + 1] * (1 - k) + v[1] * k, z = nrm[o + 2] * (1 - k) + v[2] * k, l = Math.hypot(x, y, z) || 1; nrm[o] = x / l; nrm[o + 1] = y / l; nrm[o + 2] = z / l; }
  }

  // ---- deformation on the CPU: 11k vertices, only when an expression changes
  let last = '';
  function deform() {
    const sig = morphs.map((m) => Math.round(m.w * 250)).join(); if (sig === last) return; last = sig;
    cur.set(base); for (const m of morphs) if (Math.abs(m.w) > 1e-3) { const { idx, val, w } = m; for (let i = 0; i < idx.length; i++) { const o = idx[i] * 3; cur[o] += val[i * 3] * w; cur[o + 1] += val[i * 3 + 1] * w; cur[o + 2] += val[i * 3 + 2] * w; } }
    // lids never sink into the eyeball
    for (const e of eyes) for (const i of e.near) { const x = cur[i * 3] - e.c.x, y = cur[i * 3 + 1] - e.c.y, z = cur[i * 3 + 2] - e.c.z, d = Math.hypot(x, y, z), r = e.R + .055 + .15 * Math.max(0, 1 - ((x - Math.sin(e.yaw) * e.R) ** 2 + (y - Math.sin(e.pitch) * e.R) ** 2) / .5); if (d < r) { const k = r / d; cur[i * 3] = e.c.x + x * k; cur[i * 3 + 1] = e.c.y + y * k; cur[i * 3 + 2] = e.c.z + z * k; } }
    nrm.fill(0); const c = cur;
    for (let t = 0; t < triV.length; t += 3) { const a = triV[t] * 3, b = triV[t + 1] * 3, d = triV[t + 2] * 3; const ux = c[b] - c[a], uy = c[b + 1] - c[a + 1], uz = c[b + 2] - c[a + 2], vx = c[d] - c[a], vy = c[d + 1] - c[a + 1], vz = c[d + 2] - c[a + 2]; const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; nrm[a] += x; nrm[a + 1] += y; nrm[a + 2] += z; nrm[b] += x; nrm[b + 1] += y; nrm[b + 2] += z; nrm[d] += x; nrm[d + 1] += y; nrm[d + 2] += z; }
    for (let i = 0; i < S; i++) { const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1; nrm[i * 3] /= l; nrm[i * 3 + 1] /= l; nrm[i * 3 + 2] /= l; }
    smoothLids();
    for (let i = 0; i < rv.length; i++) { const v = rv[i] * 3; hp[i * 3] = c[v]; hp[i * 3 + 1] = c[v + 1]; hp[i * 3 + 2] = c[v + 2]; hn[i * 3] = nrm[v]; hn[i * 3 + 1] = nrm[v + 1]; hn[i * 3 + 2] = nrm[v + 2]; }
    for (let i = 0; i < RN; i++) { const a = rt[i * 3] * 3, b = rt[i * 3 + 1] * 3, d = rt[i * 3 + 2] * 3, l = rb[i * 2], m = rb[i * 2 + 1], n = 1 - l - m, h = rh[i]; for (let k = 0; k < 3; k++) rp[i * 3 + k] = l * (c[a + k] + nrm[a + k] * h) + m * (c[b + k] + nrm[b + k] * h) + n * (c[d + k] + nrm[d + k] * h); }
    rn.fill(0); for (let t = 0; t < ri.length; t += 3) { const a = ri[t] * 3, b = ri[t + 1] * 3, d = ri[t + 2] * 3; const ux = rp[b] - rp[a], uy = rp[b + 1] - rp[a + 1], uz = rp[b + 2] - rp[a + 2], vx = rp[d] - rp[a], vy = rp[d + 1] - rp[a + 1], vz = rp[d + 2] - rp[a + 2]; const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const o of [a, b, d]) { rn[o] += x; rn[o + 1] += y; rn[o + 2] += z; } }
    for (let i = 0; i < RN * 3; i += 3) { const l = Math.hypot(rn[i], rn[i + 1], rn[i + 2]) || 1; rn[i] /= l; rn[i + 1] /= l; rn[i + 2] /= l; }
    lp.set(cur.subarray(S * 3));
    for (const g of [headG, relG]) { g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true; } lashG.attributes.position.needsUpdate = true;
  }
  for (const e of eyes) { e.near = []; for (let i = 0; i < S; i++) { const x = base[i * 3] - e.c.x, y = base[i * 3 + 1] - e.c.y, z = base[i * 3 + 2] - e.c.z; if (z > 0 && Math.hypot(x, y, z) < e.R + .6) e.near.push(i); } }

  // ---- post
  const rtarget = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rtarget); composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new T.Vector2(4, 4), .30, .5, 1.05); composer.addPass(bloom); composer.addPass(new OutputPass());
  // quality steps, picked at run time from the measured frame rate
  const LEVELS = [{ dpr: 2, hair: 1, thick: 1, samples: 4, shadow: 2048, every: 1, bloom: .5 }, { dpr: 1.25, hair: .6, thick: 1.4, samples: 4, shadow: 1024, every: 3, bloom: .35 }, { dpr: 1, hair: .42, thick: 1.75, samples: 2, shadow: 1024, every: 5, bloom: .25 }, { dpr: .75, hair: .3, thick: 2.1, samples: 2, shadow: 1024, every: 8, bloom: 0 }];
  let Q = LEVELS[0], level = 0, frameNo = 0; renderer.shadowMap.autoUpdate = false;
  function setQuality(i) {
    level = i; Q = LEVELS[i]; U.thick.value = Q.thick; hair.userData.amount(Q.hair); bloom.enabled = Q.bloom > 0;
    for (const t of [composer.renderTarget1, composer.renderTarget2]) if (t.samples !== Q.samples) { t.samples = Q.samples; t.dispose(); }
    if (key.shadow.mapSize.x !== Q.shadow) { key.shadow.mapSize.set(Q.shadow, Q.shadow); if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; } }
    resize(); renderer.shadowMap.needsUpdate = true;
  }
  function draw() { if (frameNo++ % Q.every === 0) renderer.shadowMap.needsUpdate = true; composer.render(); }

  // ---- interaction
  const NOD = [-.42, .42];         // how far the neck bends back and forward, radians
  const st = window.__head = { yaw: 0, yawT: 0, vel: 0, zoom: 1, zoomT: 1, mx: 0, my: 0, follow: true, px: 0, py: 0, smileOn: false, smile: 0, nod: null, holdV: 0, blinkT: -1, nextBlink: 2, dbl: false, hold: 0, auto: true, freeze: false, W, eyes, T };
  const setMouse = (e) => { st.mx = e.clientX / innerWidth * 2 - 1; st.my = 1 - e.clientY / innerHeight * 2; };
  let drag = null; const cv = $('gl');
  addEventListener('pointermove', (e) => { setMouse(e); if (drag) { const dx = e.clientX - drag.x; drag.x = e.clientX; drag.m += Math.abs(dx); st.yawT += dx * .0085; } });
  cv.addEventListener('pointerdown', (e) => { setMouse(e); drag = { x: e.clientX, m: 0 }; cv.setPointerCapture(e.pointerId); document.body.classList.add('drag'); });
  const end = () => { if (drag && drag.m < 4) blink(); drag = null; document.body.classList.remove('drag'); };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', () => { drag = null; document.body.classList.remove('drag'); });
  cv.addEventListener('wheel', (e) => { e.preventDefault(); st.zoomT = clamp(st.zoomT * Math.exp(e.deltaY * .001), .45, 1.12); }, { passive: false });
  const blink = () => { if (st.blinkT < 0) st.blinkT = 0; };
  const toggleSmile = () => { st.smileOn = !st.smileOn; $('b-smile').classList.toggle('on', st.smileOn); $('b-smile').setAttribute('aria-pressed', st.smileOn); };
  // the pointer disappears over the picture; she keeps looking at where it is
  const toggleCursor = () => { const on = document.body.classList.toggle('nocursor'); $('b-cursor').classList.toggle('on', on); $('b-cursor').setAttribute('aria-pressed', on); };
  // gaze pad: a miniature of the page that steers the eyes while they do not follow the pointer
  const pad = $('pad'), dot = pad.firstElementChild;
  const aim = (x, y) => { st.px = clamp(x, -1, 1); st.py = clamp(y, -1, 1); dot.style.left = (st.px * .5 + .5) * 100 + '%'; dot.style.top = (.5 - st.py * .5) * 100 + '%'; };
  const padMove = (e) => { const r = pad.getBoundingClientRect(); aim((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); };
  pad.addEventListener('pointermove', padMove); pad.addEventListener('pointerdown', (e) => { pad.setPointerCapture(e.pointerId); padMove(e); }); pad.addEventListener('dblclick', () => aim(0, 0));
  const layoutPad = () => {              // same proportions as the page; above the buttons when there is no room beside them
    const k = Math.min(220 / innerWidth, 150 / innerHeight), w = innerWidth * k, b = $('bar').getBoundingClientRect(), beside = innerWidth - b.right > w + 24 + 16;
    pad.style.width = w + 'px'; pad.style.height = innerHeight * k + 'px'; pad.style.bottom = (beside ? innerHeight - b.bottom : innerHeight - b.top + 14) + 'px'; pad.style.right = innerWidth > 880 ? '24px' : '10px'; };
  const toggleFollow = () => { st.follow = !st.follow; $('b-follow').classList.toggle('on', st.follow); $('b-follow').setAttribute('aria-pressed', st.follow); pad.hidden = st.follow; aim(0, 0); layoutPad(); };
  const reset = () => { aim(0, 0); st.yawT = Math.round(st.yaw / (2 * Math.PI)) * 2 * Math.PI; st.zoomT = 1; st.nod = null; };
  // raising or lowering the head by hand pins it there; until then (and after a reset) it follows the cursor a little
  const tilt = (d) => { st.nod = clamp((st.nod ?? U.nod.value) + d, NOD[0], NOD[1]); };
  const holdBtn = (id, key, dir, nudge) => { const b = $(id); b.addEventListener('pointerdown', () => { st[key] = dir; }); for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) b.addEventListener(ev, () => { if (st[key] === dir) st[key] = 0; }); b.addEventListener('click', (e) => { if (e.detail === 0) nudge(); }); };
  holdBtn('b-left', 'hold', -1, () => { st.yawT -= .4; }); holdBtn('b-right', 'hold', 1, () => { st.yawT += .4; }); holdBtn('b-up', 'holdV', -1, () => tilt(-.12)); holdBtn('b-down', 'holdV', 1, () => tilt(.12)); $('b-blink').onclick = blink; $('b-smile').onclick = toggleSmile; $('b-reset').onclick = reset; $('b-cursor').onclick = toggleCursor; $('b-follow').onclick = toggleFollow;
  addEventListener('keydown', (e) => { if (e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key.toLowerCase(); if (k === 'arrowleft') st.hold = -1; else if (k === 'arrowright') st.hold = 1; else if (k === 'arrowup') { st.holdV = -1; e.preventDefault(); } else if (k === 'arrowdown') { st.holdV = 1; e.preventDefault(); } else if (k === 'b') blink(); else if (k === 's' && !e.repeat) toggleSmile(); else if (k === 'h' && !e.repeat) toggleCursor(); else if (k === 'g' && !e.repeat) toggleFollow(); else if (k === 'r') reset(); });
  addEventListener('keyup', (e) => { if (/^Arrow(Left|Right)$/.test(e.key)) st.hold = 0; if (/^Arrow(Up|Down)$/.test(e.key)) st.holdV = 0; });
  addEventListener('blur', () => { st.hold = st.holdV = 0; });

  function resize() {
    const w = innerWidth, h = innerHeight, dpr = Math.min(window.__DPR || devicePixelRatio || 1, Q.dpr); renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); composer.setPixelRatio(dpr); composer.setSize(w, h); if (Q.bloom) bloom.setSize(w * dpr * Q.bloom * 2, h * dpr * Q.bloom * 2);
    camera.aspect = w / h; camera.updateProjectionMatrix(); bd.material.uniforms.uAsp.value = w / h; layoutPad();
  }
  addEventListener('resize', resize); setQuality(0);

  // ---- frame
  const ray = new T.Vector3(), tgt = new T.Vector3(), loc = new T.Vector3(), inv = new T.Matrix4(), qe = new T.Euler(0, 0, 0, 'YXZ');
  let clock = 0, prev = performance.now(), turnPrev = 0;
  const blinkCurve = (t) => t < .09 ? smooth(0, .09, t) : t < .13 ? 1 : 1 - smooth(.13, .33, t);
  function step(dt) {
    clock += dt; U.time.value = clock;
    // turntable
    st.yawT += st.hold * dt * 1.4; if (st.holdV) tilt(st.holdV * dt * .6); st.yaw = damp(st.yaw, st.yawT, 9, dt); st.zoom = damp(st.zoom, st.zoomT, 8, dt);
    bust.rotation.y = st.yaw; bd.material.uniforms.uYaw.value = Math.sin(st.yaw);
    const portrait = clamp(.82 / camera.aspect, 1, 1.32); const dist = 79 * st.zoom * portrait; const ty = T.MathUtils.lerp(1.8, -1.0, clamp((st.zoom - .45) / .55, 0, 1)) + (portrait - 1) * 11; camera.position.set(0, ty + .4, dist); camera.lookAt(0, ty, 0); camera.updateMatrixWorld(); if (st.view) st.view(bust, camera); for (const o of [hair, relief, lash, ...eyes.map((e) => e.m)]) o.visible = !st.bare;

    // the point she looks at: under the cursor, floating between her and the viewer
    ray.set(st.mx, st.my, .5).unproject(camera).sub(camera.position).normalize(); const plane = 8 + dist * .16; tgt.copy(camera.position).addScaledVector(ray, (plane - camera.position.z) / ray.z);
    bust.updateMatrixWorld();
    // not following: a point one metre (100 units) in front of her at eye level, moved around by the pad
    if (!st.follow) { const a = st.px * .68, p = st.py * (st.py > 0 ? .42 : .50), c = eyes[0].c; tgt.set(Math.sin(a) * Math.cos(p), Math.sin(p), Math.cos(a) * Math.cos(p)).multiplyScalar(100).add(loc.set(0, c.y, c.z)); bust.localToWorld(tgt); }
    // head follows the pointer a little on the neck, the eyes do the rest
    loc.copy(tgt); bust.worldToLocal(loc); loc.sub(new T.Vector3(0, 3.5, 4));
    let ay = Math.atan2(loc.x, loc.z), ap = Math.atan2(loc.y, Math.hypot(loc.x, loc.z)); const behind = smooth(1.9, 2.7, Math.abs(ay));
    const fw = st.follow ? 1 - behind : 0, ht = clamp(ay * .42, -.42, .42) * fw + Math.sin(clock * .43) * .012, hn_ = -clamp(ap * .38, -.16, .2) * fw + Math.sin(clock * .61) * .008;
    U.turn.value = damp(U.turn.value, st.noTurn ? 0 : ht, 3.2, dt); U.nod.value = damp(U.nod.value, st.noTurn ? 0 : st.nod ?? hn_, st.nod === null ? 3.2 : 9, dt);
    const tv = (U.turn.value + st.yaw - turnPrev) / Math.max(dt, 1e-3); turnPrev = U.turn.value + st.yaw; U.wind.value.x = damp(U.wind.value.x, clamp(-tv * .35, -1.2, 1.2), 5, dt);
    headPivot.position.copy(PIVOT); headPivot.rotation.set(U.nod.value, U.turn.value, 0, 'YXZ'); headPivot.updateMatrixWorld(true);

    // can the viewer see into the cut? (the plane bends with the neck, so ask both ends of it)
    { const a = loc.copy(camera.position).applyMatrix4(inv.copy(headPivot.matrixWorld).invert()).add(PIVOT), da = cutD(a.y, a.z); const b = bust.worldToLocal(loc.copy(camera.position)), db = cutD(b.y, b.z); U.inside.value = Math.min(da, db) < 0 ? 1 : 0; cav.visible = !U.inside.value; lining.visible = !cav.visible; }

    // blink
    if (!st.freeze) { if (st.blinkT < 0 && clock > st.nextBlink) st.blinkT = 0; }
    let bl = 0; if (st.blinkT >= 0) { bl = blinkCurve(st.blinkT); st.blinkT += dt; if (st.blinkT > .34) { st.blinkT = -1; if (!st.dbl && Math.random() < .2) { st.dbl = true; st.nextBlink = clock + .08; } else { st.dbl = false; st.nextBlink = clock + 2 + Math.random() * 4; } } }
    if (st.forceBlink != null) bl = st.forceBlink;
    // closed-lip smile: only while the button is on
    st.smile = damp(st.smile, st.smileOn ? 1 : 0, 4.2, dt);

    // which of the filmed angles is nearest to this one
    { const c = loc.copy(camera.position).applyMatrix4(inv.copy(headPivot.matrixWorld).invert()), a = -Math.atan2(c.x, c.z), A = info.angles; let i = 0; while (i < A.length - 2 && a > A[i + 1]) i++;
      U.view.value.set(i, clamp((a - A[i]) / (A[i + 1] - A[i]), 0, 1), st.bare === 2 ? 0 : (a > 0 ? 1 - .6 * smooth(0, .9, a) : 1) * (1 - smooth(1.9, 2.5, Math.abs(a)))); U.side.value = smooth(.05, .6, a); }
    // gaze
    inv.copy(headPivot.matrixWorld).invert(); loc.copy(tgt).applyMatrix4(inv);
    for (const e of eyes) {
      // both eyes share most of one direction, so close targets do not make her cross-eyed
      const dx = loc.x - e.m.position.x * .35, dy = loc.y - e.m.position.y, dz = loc.z - e.m.position.z; let y = Math.atan2(dx, dz), p = Math.atan2(dy, Math.hypot(dx, dz)); const bh = smooth(2, 2.8, Math.abs(y));
      y = clamp(y, e.side > 0 ? -.68 : -.72, e.side > 0 ? .72 : .68) * (1 - bh); p = clamp(p, -.50, .42) * (1 - bh);
      const j = st.freeze ? 0 : .006; y += Math.sin(Math.floor(clock * 2.3) * 12.9) * j; p += Math.sin(Math.floor(clock * 1.9) * 7.7) * j;
      e.yaw = damp(e.yaw, y, 26, dt); e.pitch = damp(e.pitch, p, 26, dt); qe.set(-e.pitch, e.yaw, 0); e.m.quaternion.setFromEuler(qe);
      const L = e.side > 0 ? 'L' : 'R', out = e.yaw * e.side / .72, d = e.pitch; const open = 1 - bl;
      W['up' + L].w = clamp(d / .5, 0, 1) * open; W['down' + L].w = clamp(-d / .6, 0, 1) * open; W['out' + L].w = clamp(out, 0, 1) * open * .8; W['in' + L].w = clamp(-out, 0, 1) * open * .8; W['blink' + L].w = bl + (.25 + st.smile * .05) * open;
    }
    W.smile.w = st.smile; W.squint.w = st.smile * .35 * (1 - bl); W.brow.w = clamp((eyes[0].pitch + eyes[1].pitch) * .6, 0, .35) + st.smile * .12;
    deform();
    for (const e of eyes) { if (e.up < 0) continue; const f = (i) => { const v = new T.Vector3(cur[i * 3] - e.c.x, cur[i * 3 + 1] - e.c.y, cur[i * 3 + 2] - e.c.z).applyQuaternion(e.m.quaternion.clone().invert()); return v.y; }; e.lid.value.set(f(e.up), f(e.lo), 0, 1); }
  }
  const hud = $('hud-gaze'), hud2 = $('hud-yaw'), hud3 = $('hud-nod'); let ht = 0, prevRaw = performance.now(), acc = 0, cnt = 0;
  function govern(ms) {           // step down while the picture is not smooth; background tabs do not count
    if (document.hidden || ms > 1500) { acc = cnt = 0; return; }
    acc += ms; cnt++; if (cnt < 12 || acc < 700) return;
    const avg = acc / cnt; acc = cnt = 0; st.fps = 1000 / avg; if (avg > 27 && level < LEVELS.length - 1 && !st.lockQ) setQuality(level + 1);
  }
  function frame(now) {
    const dt = Math.min(.05, (now - prev) / 1000); prev = now; const raw = now - prevRaw; prevRaw = now; step(dt); draw(); govern(raw);
    if (now - ht > 100) { ht = now; const d = (x) => (x >= 0 ? '+' : '−') + Math.abs(x).toFixed(1).padStart(4, '0') + '°'; hud.textContent = `${d(eyes[0].yaw / DEG)} ${d(eyes[0].pitch / DEG)}`; let y = (st.yaw / DEG) % 360; if (y > 180) y -= 360; if (y < -180) y += 360; hud2.textContent = d(y); hud3.textContent = d(-U.nod.value / DEG) + (st.nod === null ? '' : '  已固定'); }
    requestAnimationFrame(frame);
  }
  window.__step = (n, dt = 1 / 30) => { for (let i = 0; i < n; i++) step(dt); renderer.shadowMap.needsUpdate = true; composer.render(); };
  step(1 / 60); draw(); st.setQuality = setQuality; st.level = () => level; $('loading').classList.add('done'); window.__ready = true;
  if (!window.__MANUAL) requestAnimationFrame((t) => { prev = t; frame(t); });
}
main().catch((e) => { console.error(e); $('loading').classList.add('done'); $('err').textContent = '无法启动 3D 渲染：' + (e && e.message || e) + '。请用支持 WebGL2 的浏览器打开，并开启硬件加速。'; $('err').style.display = 'flex'; });
