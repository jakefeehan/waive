// The water: a dense mesh shaped by sea.js, wind ripples, a small fluid simulation that carries the foam,
// and a surface shader that traces reflection and refraction rays.
import * as THREE from "./vendor/three.min.js";
import { Pass, PingPong, rt, HEAD } from "./gfx.js";
import { SEA_GLSL } from "./sea.js";
import { LIGHT_GLSL } from "./sky.js";
import { BODY_GLSL } from "./body.js";
import { FIELD_GLSL } from "./light.js";

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/* ---------- wind ripples and chop: three tiling patches of random waves whose steepness follows the wind ---------- */
const NW = 40, TILES = [47, 11.3, 2.7];
export const CHOP_GLSL = /* glsl */`
uniform sampler2D tC0, tC1, tC2; uniform float uCalm; uniform vec3 uCalmAt;
const vec3 TL = vec3(${TILES.map(v => v.toFixed(2)).join(", ")});
`;
export class Chop {
  constructor(renderer, size) {
    this.r = renderer; this.t = TILES.map(() => rt(size, size, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8 }));
    this.pass = new Pass(`uniform vec4 w[${NW}]; uniform float uL; out vec4 o; void main() { vec3 s = vec3(0.0); for (int i = 0; i < ${NW}; i++) { float a = 2.0 * PI * dot(w[i].xy, vUv) + w[i].w, c = cos(a); s += vec3(sin(a), c * w[i].xy * (2.0 * PI / uL)) * w[i].z; } o = vec4(s, dot(s.yz, s.yz)); }`,
      { w: { value: Array.from({ length: NW }, () => new THREE.Vector4()) }, uL: { value: 1 } });
    this.uniforms = { tC0: { value: this.t[0].texture }, tC1: { value: this.t[1].texture }, tC2: { value: this.t[2].texture }, uCalm: { value: 0.75 }, uCalmAt: { value: new THREE.Vector3(0, 0, 1.5) } };
  }
  /** wind in m/s blowing toward angle (radians, from +X toward +Z), chop: height of the short waves in metres */
  set(wind, toward, chop) {
    const mss = 0.0028 + 0.0044 * wind, share = [0.16, 0.34, 0.5], R = rng(11); this.mss = mss;
    this.waves = TILES.map((L, c) => {
      const lo = [3, 3, 3][c], hi = [12, 14, 24][c], list = [];
      for (let i = 0; i < NW; i++) {
        const n = lo * Math.pow(hi / lo, (i + R()) / NW), spread = [0.8, 1.2, 2.2][c], th = toward + (R() + R() + R() - 1.5) * spread + (R() < (c === 2 ? 0.28 : 0.1) ? Math.PI : 0);
        let x = Math.round(n * Math.cos(th)), y = Math.round(n * Math.sin(th)); if (!x && !y) x = lo; const k = 2 * Math.PI * Math.hypot(x, y) / L;
        list.push({ x, y, k, w: Math.sqrt(9.81 * k * Math.tanh(k * 2) + 7.4e-5 * k * k * k), ph: R() * 6.283, a: Math.pow(k, [-1.9, -1.6, -1.35][c]) * (0.5 + R()) });
      }
      let sl = list.reduce((s, q) => s + q.a * q.a * q.k * q.k / 2, 0), sc = Math.sqrt(mss * share[c] / sl);
      if (c === 0) { const hv = list.reduce((s, q) => s + q.a * q.a / 2, 0), want = Math.max(chop, 0.02) / 4; sc = Math.max(sc * 0.6, Math.min(want / Math.sqrt(hv), Math.sqrt(0.02 / sl))); }
      list.forEach(q => q.a *= sc); return list;
    });
  }
  update(t) {
    this.waves.forEach((l, c) => { l.forEach((q, i) => this.pass.uniforms.w.value[i].set(q.x, q.y, q.a, (q.ph - q.w * t) % (2 * Math.PI))); this.pass.uniforms.uL.value = TILES[c]; this.pass.render(this.r, this.t[c]); });
  }
  dispose() { this.t.forEach(x => x.dispose()); this.pass.dispose(); }
}

/* ---------- the mesh, and the function that puts each point of it on the water ---------- */
const POINT_GLSL = /* glsl */`
uniform float uZ0; uniform sampler2D tN2;
struct SP { vec3 p; float foam, ph, s; };
SP seaPoint(float u, float o, float z, float lod) {
  SP r; float ze = seaZeta(z, uT), ph = seaPhase(ze), A = seaAmp(ze, uT, z), xc = seaCrestX(z, uT);
  float br = smoothstep(1.15, 2.2, ph), j = textureLod(tN2, vec2(z / (5.5 * uH) + 0.13, uT * 0.05), 3.0).r - 0.5, j2 = textureLod(tN2, vec2(z / (1.7 * uH), uT * 0.16 + 0.4), 3.0).r - 0.5;
  ph += br * (j * 1.7 + j2 * 1.1); ph = clamp(ph, 0.0, 5.0);
  vec3 t = seaTab(u, ph); float x = xc + uH * t.x;
  if (u <= 0.0) x -= o; if (u >= 1.0) x = mix(x, max(x + 1.0, 14.0), o);
  vec2 bg = seaBg(x, z, uT); float y = uH * A * t.y + bg.x, f = max(t.z, bg.y);
  // wind on the face: the lip crumbles in patches before its turn
  if (uCrumb > 0.01) f = max(f, 0.9 * smoothstep(0.62 - 0.22 * uCrumb, 0.80 - 0.18 * uCrumb, textureLod(tN2, vec2(z / (6.5 * uH) + 0.37, uT * 0.035), 2.5).r) * uCrumb * smoothstep(0.50, 0.92, ph) * smoothstep(-1.1, -0.2, t.x) * (1.0 - smoothstep(0.08, 0.50 + 0.2 * uCrumb, t.x)));
  // chop, flattened a little on the steep face and right around the board
  float cd = length(vec2(x, z) - uCalmAt.xy), calm = 1.0 - uCalm * exp(-cd * cd / (uCalmAt.z * uCalmAt.z)), sh = smoothstep(2.0, -14.0, x);
  float c0 = textureLod(tC0, vec2(x, z) / TL.x, max(0.0, lod - 2.2)).x, c1 = textureLod(tC1, vec2(x, z) / TL.y, max(0.0, lod)).x;
  y += (c0 + c1) * calm * sh * (1.0 - 0.6 * f);
  // whitewater: churning lumps that roll forward down the front
  if (f > 0.01) {
    vec2 q = vec2(z, uH * (t.x - 0.7 * t.y) + uT * uC * 0.16); float a1 = textureLod(tN2, q / (4.6 * uH) + vec2(uT * 0.02, 0.0), 4.6).g, a2 = textureLod(tN2, q.yx / (2.7 * uH) + vec2(0.0, uT * 0.05), 4.5).g, a3 = textureLod(tN2, q / (1.6 * uH) - vec2(uT * 0.04, 0.0), 4.4).g;
    vec3 ra = smoothstep(0.18, 0.72, vec3(a1, a2, a3)); // rounded tops, like cauliflower. Nothing finer than the mesh can carry: the shader adds the small bubbles
    float n = (ra.x - 0.45) * 0.52 + (ra.y - 0.45) * 0.36 + (ra.z - 0.45) * 0.17, m = f * f * smoothstep(0.0, 0.5, f), front = smoothstep(-0.9, 0.35, t.x);
    vec2 d = normalize(vec2(0.10 + 0.55 * front * (1.0 - smoothstep(0.9, 2.0, t.x)), 1.0)); float am = uH * m * mix(0.26, 0.46, front) * n; x += d.x * am; y += d.y * am;
  }
  r.p = vec3(x, y, z); r.foam = f; r.ph = ph; r.s = (x - xc) / uH; return r;
}
`;
// The whole surface is worked out once per frame into a texture (one texel per mesh point).
// The mesh, its slopes, the height map used for ray tracing and the spray all read from that texture.
function layout(nu, nsea, nshore, ncore, nside, core) {
  const rows = [], zs = [], dz = 2 * core / ncore, solve = (first, n, want) => { let a = 1.0001, b = 2; for (let k = 0; k < 60; k++) { const m = (a + b) / 2; if (first * (Math.pow(m, n) - 1) / (m - 1) < want) a = m; else b = m; } return a; };
  const r = solve(0.2, nsea, 9000), q = solve(dz, nside, 9000), k = solve(0.26, nshore, 214);
  for (let i = nsea; i > 0; i--) rows.push([0, 0.2 * (Math.pow(r, i) - 1) / (r - 1)]);
  for (let i = 0; i < nu; i++) rows.push([i / (nu - 1), 0]);
  for (let i = 1; i <= nshore; i++) rows.push([1, (Math.pow(k, i) - 1) / (Math.pow(k, nshore) - 1)]);
  for (let i = nside; i > 0; i--) zs.push(-core - dz * (Math.pow(q, i) - 1) / (q - 1));
  for (let i = 0; i <= ncore; i++) zs.push(-core + i * dz);
  for (let i = 1; i <= nside; i++) zs.push(core + dz * (Math.pow(q, i) - 1) / (q - 1));
  const tex = (a, f) => { const d = new Float32Array(a.length * 4); a.forEach((v, i) => f(d, i * 4, v)); const t = new THREE.DataTexture(d, a.length, 1, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; };
  return { A: rows.length, B: zs.length, dz, rows: tex(rows, (d, o, v) => { d[o] = v[0]; d[o + 1] = v[1]; }), cols: tex(zs, (d, o, v) => { d[o] = v; }) };
}
function gridIndex(L, step) {
  const pick = (n, step) => { const a = []; for (let i = 0; i < n - 1; i += step) a.push(i); a.push(n - 1); return a; }, I = pick(L.A, 1), J = pick(L.B, step), ix = new Uint32Array((I.length - 1) * (J.length - 1) * 6); let o = 0;
  for (let i = 0; i < I.length - 1; i++) for (let j = 0; j < J.length - 1; j++) { const a = I[i] * L.B + J[j], b = I[i] * L.B + J[j + 1], c = I[i + 1] * L.B + J[j], d = I[i + 1] * L.B + J[j + 1]; ix[o++] = a; ix[o++] = b; ix[o++] = c; ix[o++] = b; ix[o++] = d; ix[o++] = c; }
  const g = new THREE.BufferGeometry(); g.setIndex(new THREE.BufferAttribute(ix, 1)); g.userData = { tris: ix.length / 3 }; return g;
}
const VERT = L => /* glsl */`
out vec3 vP, vN; out float vF; uniform highp sampler2D tGeo; vec4 G;
void place() {
  int B = ${L.B}, A = ${L.A}; ivec2 c = ivec2(gl_VertexID % B, gl_VertexID / B); G = texelFetch(tGeo, c, 0);
  vec3 a = texelFetch(tGeo, ivec2(c.x, min(c.y + 1, A - 1)), 0).xyz - texelFetch(tGeo, ivec2(c.x, max(c.y - 1, 0)), 0).xyz, b = texelFetch(tGeo, ivec2(min(c.x + 1, B - 1), c.y), 0).xyz - texelFetch(tGeo, ivec2(max(c.x - 1, 0), c.y), 0).xyz;
  vN = normalize(cross(b, a)); vP = G.xyz; vF = G.w;
}
`;

const FRAG = q => HEAD + `#define RSTEPS ${q.rsteps}\n#define TSTEPS ${q.tsteps}\n#define TRACE ${q.off && q.off.rays ? 0 : 1}\n` + SEA_GLSL + LIGHT_GLSL + CHOP_GLSL + BODY_GLSL + FIELD_GLSL + /* glsl */`
in vec2 vUv; layout(location = 0) out vec4 o; uniform sampler2D tG; uniform highp sampler2D tGD; uniform mat4 uVP, uIVP;
uniform vec3 uCam; uniform sampler2D tN2, tFoam; uniform vec4 uFW; uniform float uMss, uTime, uClear;
vec3 litBody(vec3 p, vec3 n, vec3 col) { return col * (gi(p, n) + uSunCol * sat(dot(n, uSunDir)) / PI * sunMap(p).x); }
float lace(vec2 p, float lod) { return textureLod(tN2, p, lod).b; }
float ssun(vec3 p) { vec2 e = vec2(0.09, 0.0); return 0.34 * sunMap(p).x + 0.165 * (sunMap(p + e.xyy).x + sunMap(p - e.xyy).x + sunMap(p + e.yyx).x + sunMap(p - e.yyx).x); } // the wave shades itself: looked up in the traced sun map
vec3 caustic(vec2 p) { vec2 a = texture(tN2, p / 2.7 + uTime * vec2(0.021, 0.013)).rg, b = texture(tN2, p / 3.9 - uTime * vec2(0.017, 0.024)).rg; float c = pow(1.0 - abs(a.r - b.r) * 2.4, 9.0); return vec3(0.55 + 1.5 * c); }
vec3 bedColor(vec2 p) { // cobble and reef with sandy patches
  float a = texture(tN2, p / 23.0).r, b = texture(tN2, p / 3.1).g, c = texture(tN2, p / 7.3).r; vec3 rock = mix(vec3(0.045, 0.050, 0.035), vec3(0.15, 0.135, 0.095), b * b * 1.4), sand = vec3(0.33, 0.28, 0.19) * (0.8 + 0.4 * c); return mix(rock, sand, smoothstep(0.42, 0.60, a + 0.25 * (c - 0.5)));
}
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy); float zb = texelFetch(tGD, px, 0).r; if (zb >= 1.0) discard; vec4 gb = texelFetch(tG, px, 0); vec3 vN = gb.xyz; float vF = gb.w;
  vec4 wp = uIVP * vec4(vec3(vUv, zb) * 2.0 - 1.0, 1.0); vec3 vP = wp.xyz / wp.w; gl_FragDepth = zb;
  vec3 P = vP, V = uCam - P; float dist = length(V); V /= dist; vec3 rd = -V; vec3 Ng = normalize(vN);
  float foamV = vF, ph = seaPhase(seaZeta(P.z, uT)), s = (P.x - seaCrestX(P.z, uT)) / uH;
  // ripples
  float cd = length(P.xz - uCalmAt.xy), calm = 1.0 - uCalm * 0.75 * exp(-cd * cd / (uCalmAt.z * uCalmAt.z)), sh = smoothstep(2.0, -14.0, P.x);
  vec4 c0 = texture(tC0, P.xz / TL.x), c1 = texture(tC1, P.xz / TL.y), c2 = texture(tC2, P.xz / TL.z), c3 = texture(tC2, P.zx * vec2(0.83, -0.83) / TL.z * 2.63 + 0.31);
  // gusts: patches of rougher and smoother water
  float gust = 0.55 + 0.9 * smoothstep(0.32, 0.68, texture(tN2, P.xz / 95.0 + uTime * 0.004).r * 0.6 + texture(tN2, P.xz / 31.0 - uTime * 0.006).r * 0.4);
  vec2 sl = (c1.yz + (c2.yz + c3.zy * vec2(-0.55, 0.55)) * gust) * calm + c0.yz * 0.35; // the largest ripples are already in the mesh
  float var = max(0.0, c0.w - dot(c0.yz, c0.yz)) + max(0.0, c1.w - dot(c1.yz, c1.yz)) + (max(0.0, c2.w - dot(c2.yz, c2.yz)) + 0.3 * max(0.0, c3.w - dot(c3.yz, c3.yz))) * gust * gust;
  sl *= sh; vec3 N = normalize(vec3(Ng.x - sl.x, Ng.y, Ng.z - sl.y));

  // foam on the surface, carried by the fluid simulation
  vec2 fu = (P.xz - uFW.xy) / uFW.z + 0.5; vec4 fd = texture(tFoam, fu); vec2 fe = min(fu, 1.0 - fu); float fin = smoothstep(0.0, 0.05, min(fe.x, fe.y));
  float ze = seaZeta(P.z, uT) / uH, trail = smoothstep(1.7, 2.8, ph) * smoothstep(-9.0, -0.5, s) * (1.0 - smoothstep(0.6, 1.4, s)) * (0.75 + 0.25 * sin(P.z * 0.31));
  float after = smoothstep(-0.4, -2.5, s) * smoothstep(2.0, 3.5, ph) * exp((s + 2.5) / 26.0) * 0.62; after *= smoothstep(0.2, 0.75, texture(tN2, P.xz / vec2(38.0, 17.0)).r + 0.15);
  float fresh = mix(trail * 0.9, fd.r, fin), old = mix(after, fd.g, fin); vec2 fdsp = fd.ba * fin;
  float swash = smoothstep(-26.0, -3.0, P.x) * smoothstep(0.38, 0.62, texture(tN2, vec2(P.x * 0.05 - uT * 0.06, P.z / 60.0)).r); old = max(old, swash * 0.8);
  vec2 lp = P.xz - fdsp; float fw = max(length(fwidth(lp)), 1e-4);
  float l1 = lace(lp / 5.2, log2(fw / 5.2 * 1024.0)), l2 = lace(lp.yx / 1.9 + 0.37, log2(fw / 1.9 * 1024.0)), bub = textureLod(tN2, lp / 0.62, log2(fw / 0.62 * 1024.0)).a;
  float L = l1 * 0.62 + l2 * 0.38, d = sat(max(fresh, old * 0.8)), soft = 0.10 + 0.25 * smoothstep(0.004, 0.10, fw);
  float cov = smoothstep(1.0 - d, 1.0 - d + soft + 0.12, L * 0.82 + 0.10) ; cov = mix(cov, 1.0, smoothstep(0.75, 1.05, fresh)); cov *= 0.62 + 0.38 * sat(bub + fresh);
  float thick = smoothstep(0.28, 0.72, foamV + (L - 0.5) * 0.75 + (bub - 0.5) * 0.12); float F0 = sat(max(cov * smoothstep(0.03, 0.16, d), thick));

  // sun shadow: the wave itself, then the surfer
  float shw = 1.0; bool inHM = max(abs(P.x - uHM.x), abs(P.z - uHM.y)) < uHM.z * 0.48; if (inHM) shw = ssun(P + Ng * 0.05);
  float shb = bodyShadow(P + Ng * 0.01, uSunDir), sun = shw * shb;

  vec3 col = vec3(0.0); float a2 = clamp(var * 1.6 + 0.0006 + 0.35 * smoothstep(60.0, 1500.0, dist) * uMss, 0.0004, 0.25);
  if (TRACE == 0) sun = 1.0;
  if (F0 < 0.995 && TRACE == 0) { float nv = max(dot(N, V), 0.02), fr = 0.02 + 0.98 * pow(sat(1.0 - nv), 5.0); col = mix(uSca / (uAbs + uSca) * (irr(vec3(0, 1, 0)) * 0.5 + uSunCol * sat(uSunDir.y) * 0.1), irr(vec3(0, 1, 0)), fr); }
  else if (F0 < 0.995) {
    if (dot(N, V) < 0.02) N = normalize(N + V * (0.03 - dot(N, V)));
    float nv = max(dot(N, V), 0.02), rough = sqrt(a2), fr = 0.02 + 0.98 * pow(sat(1.0 - nv), 5.0) / (1.0 + 11.0 * rough);
    // --- reflection ray, traced over the height map ---
    vec3 R = reflect(rd, N); if (R.y < 0.02) { R.y = 0.02 + 0.35 * abs(R.y); R = normalize(R); } vec3 refl; bool hit = false; vec3 bn, bc;
    float tb = traceBody(P + Ng * 0.02, R, bn, bc);
    if (inHM && dist < 60.0) { float t = 0.10, pt = 0.02; for (int i = 0; i < RSTEPS; i++) { vec3 q = P + Ng * 0.03 + R * t; if (q.y > uH * 1.5 + 0.5) break; vec4 h = hmap(q.xz); if (q.y < h.x - 0.02 - 0.012 * t) { float a = pt, b = t; for (int k = 0; k < 4; k++) { float m = 0.5 * (a + b); vec3 w = P + Ng * 0.03 + R * m; if (w.y < hmap(w.xz).x) b = m; else a = m; } vec3 w = P + R * b; h = hmap(w.xz); if (tb < 0.0 || b < tb) { refl = waterBounce(w, hn(h), R, h.w, sunMap(w + vec3(0.0, 0.12, 0.0)).x, 2.0); hit = true; } break; } pt = t; t = t * 1.32 + 0.05; } }
    if (!hit) { if (tb > 0.0) refl = litBody(P + R * tb, bn, bc) + 0.03 * irr(reflect(R, bn)); else refl = textureLod(tEnv, R, clamp(log2(rough * 90.0), 2.4, 6.0)).rgb; }
    // sun glitter
    vec3 Hh = normalize(V + uSunDir); float nh = max(dot(N, Hh), 0.0), nl = max(dot(N, uSunDir), 0.0), den = nh * nh * (a2 - 1.0) + 1.0, D = a2 / (PI * den * den), k = rough * 0.5 + 0.02, Gs = 1.0 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)) * 0.25;
    vec3 spec = uSunCol * nl * min(D * Gs, 900.0) * (0.02 + 0.98 * pow(1.0 - sat(dot(V, Hh)), 5.0)) * sun;
    // --- refraction ray, marched through the water: absorbs, scatters sunlight, and can come out the far side of a thin crest or hit the reef ---
    vec3 T = refract(rd, N, 1.0 / 1.333), Ls = -refract(-uSunDir, vec3(0, 1, 0), 1.0 / 1.333); vec3 sca = uSca * (1.0 + 5.0 * sat(old * 0.5 + fresh * 0.9) + 2.5 * foamV), ext = uAbs + sca; vec3 Tr = vec3(1.0), Lw = vec3(0.0); float phs = hg(dot(T, Ls), 0.55) * 0.75 + 0.25 / (4.0 * PI);
    vec3 up = irr(vec3(0, 1, 0)), sT = uSunCol * 0.96 * uClear; float t = 0.0, dt = 0.07 + 0.02 * dist * 0.1; bool done = false; float pd = 0.0; const float TM = 0.07 * (pow(1.45, float(TSTEPS)) - 1.0) / 0.45; vec3 deep = sca / ext * (up * 0.22 + sT * phs * 0.5) * 0.7; float tb2 = dist < 40.0 ? traceBody(P - Ng * 0.02, T, bn, bc) : -1.0;
    for (int i = 0; i < TSTEPS; i++) {
      float t1 = t + dt; if (tb2 > 0.0 && t1 > tb2) { vec3 hp = P + T * tb2; float dp = max(0.0, (inHM ? hmap(hp.xz).x : P.y) - hp.y); Lw += Tr * exp(-ext * (tb2 - t)) * bc * 0.8 * (up * 0.8 + sT * sat(dot(bn, uSunDir)) / PI * sun * (0.55 + 0.6 * caustic(hp.xz * 1.6))) * exp(-ext * (dp * 1.3 + 0.12)) + sca / ext * (1.0 - exp(-ext * (tb2 + dp))) * up * 0.20; done = true; break; }
      vec3 q = P + T * (t + 0.5 * dt); vec4 h = inHM ? hmap(q.xz) : vec4(P.y, 0, 0, 0); if (h.x < -40.0) h = vec4(P.y, 0, 0, 0); float dep = h.x - q.y;
      if (dep < -0.055 - 0.02 * t && t > 0.03) { vec3 e = normalize(T + vec3(0.0, 0.18, 0.0)); if (e.y < 0.03) e.y = 0.03; float th = -0.055 - 0.02 * t, te = t + 0.5 * dt - 0.72 * dt * sat((th - dep) / max(1e-3, pd - dep)); vec3 st = exp(-ext * max(0.0, te - t)); float thin = exp(-te * 1.1) * (1.0 - smoothstep(0.25, 0.75, te / TM)); Lw += Tr * st * mix(deep, textureLod(tEnv, normalize(e), 4.0).rgb * 0.85, thin); done = true; break; } pd = dep;
      float bed = seaBed(q.x); if (q.y < bed) { float w = max(0.0, -bed); vec3 cs = caustic(q.xz + Ls.xz * w); vec3 bc2 = bedColor(q.xz); Lw += Tr * bc2 * (up * exp(-ext * w * 0.8) + sT * sat(uSunDir.y) * exp(-ext * w / max(Ls.y, 0.4)) / PI * cs * sun); done = true; break; }
      vec2 g = h.x > -40.0 ? -h.yz / sqrt(max(0.05, 1.0 - dot(h.yz, h.yz))) : vec2(0.0); float ls = max(dep, 0.0) / max(0.12, Ls.y - dot(g, Ls.xz)); // way out toward the sun
      vec3 st = exp(-ext * dt); Lw += Tr * (1.0 - st) / ext * sca * (sT * exp(-ext * ls) * phs * (0.3 + 0.7 * shb) + up * exp(-ext * max(dep, 0.0) * 0.8) * 0.26); Tr *= st; t = t1; dt *= 1.45;
    }
    if (!done) Lw += Tr * deep;
    col = mix(Lw, refl, fr) + spec;
    // milky glow of bubbles just under the surface around foam
    col += sat(d * 0.55) * (1.0 - fr) * vec3(0.10, 0.17, 0.165) * (up + sT * sat(uSunDir.y + 0.1) / PI * sun) * 0.35;
  }
  if (F0 > 0.004) {
    // whitewater: lumps at two sizes plus a fine grain of bubbles, projected from above and from the front so nothing smears
    float roll = uT * uC * 0.3, wy = smoothstep(0.25, 0.75, abs(Ng.y)) , sc = 1.15 * max(uH, 0.8); vec2 qa = mix(lp, vec2(P.x - 0.86 * seaCrestX(P.z, uT), P.z) + (texture(tN2, P.zx / 9.0 + uT * 0.02).rg - 0.5) * 0.7, smoothstep(0.35, 0.8, foamV)), qb = vec2(P.z - fdsp.y * 0.5, P.y + roll); float lod = max(log2(max(fw / sc * 1024.0, 1.0)), 2.2), e = max(0.02, fw);
    #define LUMP(o) mix(textureLod(tN2, (qb + (o)) / sc, lod).g, textureLod(tN2, (qa.yx + (o)) / sc, lod).g, wy)
    float b0 = LUMP(vec2(0.0)), bx = LUMP(vec2(e, 0.0)), bz = LUMP(vec2(0.0, e)), gr = mix(textureLod(tN2, qb / 0.55, max(0.0, lod - 1.0)).a, textureLod(tN2, qa / 0.55, max(0.0, lod - 1.0)).a, wy), g2r = mix(textureLod(tN2, qb / 0.23, lod + 2.3).r, textureLod(tN2, qa / 0.23, lod + 2.3).r, wy);
    vec3 t1 = normalize(cross(Ng, vec3(1.0, 0.2, 0.0))), t2 = cross(t1, Ng); vec2 g = vec2(bx - b0, bz - b0) / e * sc * 0.15 + (vec2(gr, g2r) - vec2(0.42, 0.5)) * 0.55; vec3 Nf = normalize(Ng - t1 * g.x * 0.62 - t2 * g.y * 0.62);
    float ao = mix(1.0, smoothstep(0.0, 0.55, b0), 0.36 * smoothstep(0.2, 0.9, thick)) * (0.80 + 0.24 * gr) * (0.86 + 0.28 * g2r); float nl = dot(Nf, uSunDir), wrap = sat((nl + 0.35) / 1.35), back = 0.22 * pow(sat(dot(rd, uSunDir)), 3.0);
    vec3 alb = mix(vec3(0.70, 0.78, 0.79), vec3(0.93, 0.945, 0.95), sat(F0 * 0.6 + thick * 0.5)); vec3 fc = alb * (gi(P, Nf) * ao + uSunCol * (wrap * wrap * mix(0.8, 1.0, ao) + back) / PI * mix(0.12, 1.0, sun)); fc += alb * vec3(0.05, 0.085, 0.09) * irr(vec3(0, 1, 0)) * (1.0 - ao);
    // the wet film on the bubbles: a rough, physically based gloss
    if (uPBR > 0.5) { vec3 Hf = normalize(V + uSunDir); float nh = max(dot(Nf, Hf), 0.0), d2 = nh * nh * (0.09 - 1.0) + 1.0, nv = max(dot(Nf, V), 0.1), nlf = max(nl, 0.0); fc += uSunCol * nlf * sun * 0.09 / (PI * d2 * d2) * 0.25 / ((nlf * 0.68 + 0.32) * (nv * 0.68 + 0.32)) * (0.02 + 0.98 * pow(1.0 - sat(dot(V, Hf)), 5.0)); fc += textureLod(tEnv, reflect(rd, Nf), 4.5).rgb * (0.02 + 0.28 * pow(sat(1.0 - nv), 5.0)) * ao; }
    col = mix(col, fc, F0);
  }
  col = aerial(col, rd, dist); o = vec4(col, 0.0);
}`;

export class Water {
  constructor(renderer, sea, sky, noise, body, q) {
    this.r = renderer; this.sea = sea; this.q = q; this.chop = new Chop(renderer, q.chop);
    const L = this.L = layout(...q.mesh); this.geo = gridIndex(L, 1); this.geoLow = gridIndex(L, 2);
    this.gi = new THREE.WebGLRenderTarget(L.B, L.A, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this.hm = rt(q.hm, q.hm, { depthBuffer: true }); this.foam = new Foam(renderer, sea, noise, q);
    const V3 = THREE.Vector3; this.field = { tHM: { value: this.hm.texture }, uHM: { value: new THREE.Vector4(0, 0, q.hmSize, 0) }, tSM: { value: null }, tGI: { value: null }, uGO: { value: new V3() }, uGS: { value: new V3(1, 1, 1) }, uGN: { value: new V3(8, 5, 8) }, uGI: { value: 0 }, uAbs: { value: new V3(0.46, 0.105, 0.088) }, uSca: { value: new V3(0.060, 0.130, 0.165) } };
    const U = this.uniforms = Object.assign({ uZ0: { value: 0 }, tGeo: { value: this.gi.texture }, tRow: { value: L.rows }, tCol: { value: L.cols }, tN2: { value: noise.n2.texture }, uCam: { value: new THREE.Vector3() }, tFoam: { value: null }, uFW: this.foam.uFW, uMss: { value: 0.01 }, uTime: { value: 0 }, uClear: { value: 1 } }, this.field, sea.uniforms, sky.uniforms, this.chop.uniforms, body);
    this.giPass = new Pass(SEA_GLSL + CHOP_GLSL + POINT_GLSL + `uniform highp sampler2D tRow, tCol; out vec4 o; void main() { ivec2 c = ivec2(gl_FragCoord.xy); vec2 r = texelFetch(tRow, ivec2(c.y, 0), 0).xy; float z = texelFetch(tCol, ivec2(c.x, 0), 0).x;
      float lod = log2(max(1.0, (abs(z) * 0.08 + r.y * (r.x <= 0.0 ? 0.05 : 0.0)) / 0.18)); SP s = seaPoint(r.x, r.y, z + uZ0, lod); o = vec4(s.p, s.foam); }`, U);
    const vs = HEAD + VERT(L);
    // step 1: the mesh writes only its slope, foam and depth. step 2: one full-screen pass does the expensive shading, once per pixel.
    Object.assign(U, { tG: { value: null }, tGD: { value: null }, uVP: { value: new THREE.Matrix4() }, uIVP: { value: new THREE.Matrix4() } });
    this.gMat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { tGeo: U.tGeo, uVP: U.uVP }, side: THREE.DoubleSide, vertexShader: vs + `uniform mat4 uVP; void main() { place(); gl_Position = uVP * vec4(vP, 1.0); }`, fragmentShader: HEAD + `in vec3 vP, vN; in float vF; out vec4 o; void main() { vec3 n = normalize(vN); o = vec4(n, vF); }` });
    this.gScene = new THREE.Scene(); const gm = new THREE.Mesh(this.geo, this.gMat); gm.frustumCulled = false; this.gScene.add(gm);
    const tri = new THREE.BufferGeometry(); tri.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.mat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: U, vertexShader: HEAD + `in vec3 position; out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`, fragmentShader: FRAG(q) });
    this.mesh = new THREE.Mesh(tri, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = -5;
    this.hmMat = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: U, side: THREE.DoubleSide, vertexShader: vs + `uniform vec4 uHM; void main() { place(); gl_Position = vec4((vP.xz - uHM.xy) / uHM.z * 2.0, -vP.y / 20.0, 1.0); }`, fragmentShader: HEAD + `in vec3 vP, vN; in float vF; out vec4 o; void main() { vec3 n = normalize(vN); if (n.y < 0.0) n = -n; o = vec4(vP.y, n.x, n.z, vF); }` });
    this.hmScene = new THREE.Scene(); const m = new THREE.Mesh(this.geoLow, this.hmMat); m.frustumCulled = false; this.hmScene.add(m); this.hmCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }
  size(w, h) { if (this.g) { this.g.depthTexture.dispose(); this.g.dispose(); } const d = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); this.g = rt(w, h, { depthBuffer: true, depthTexture: d, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); }
  prepare(cam) { const U = this.uniforms; U.uVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); U.uIVP.value.copy(U.uVP.value).invert(); this.r.setRenderTarget(this.g); this.r.setClearColor(0x000000, 0); this.r.clear(true, true, false); this.r.render(this.gScene, cam); U.tG.value = this.g.texture; U.tGD.value = this.g.depthTexture; }
  /** focus: where detail matters (the surfer). */
  update(t, dt, focus, cam, wake, jumped) {
    const U = this.uniforms, d = this.L.dz; this.sea.uniforms.uT.value = t; U.uTime.value = t; U.uCam.value.copy(cam); U.uZ0.value = Math.round(focus.z / d) * d; U.uMss.value = this.chop.mss;
    const s = this.q.hmSize; U.uHM.value.set(focus.x + 3, focus.z, s, 0); this.chop.update(t);
    this.foam.step(t, dt, focus, wake, jumped); U.tFoam.value = this.foam.tex;
    this.giPass.render(this.r, this.gi); const keep = U.tHM.value; U.tHM.value = null; this.r.setRenderTarget(this.hm); this.r.setClearColor(0x000000, 0); this.r.clear(true, true, false); this.r.render(this.hmScene, this.hmCam); U.tHM.value = keep;
  }
  dispose() { this.geo.dispose(); this.geoLow.dispose(); this.gi.dispose(); this.g && this.g.dispose(); this.gMat.dispose(); this.giPass.dispose(); this.L.rows.dispose(); this.L.cols.dispose(); this.mat.dispose(); this.hmMat.dispose(); this.hm.dispose(); this.chop.dispose(); this.foam.dispose(); }
}

/* ---------- fluid simulation: water moving across the surface, carrying foam with it ---------- */
class Foam {
  constructor(renderer, sea, noise, q) {
    this.r = renderer; this.n = q.sim; this.size = 46; this.jac = q.jacobi; this.uFW = { value: new THREE.Vector4(0, 0, this.size, 0) };
    this.vel = new PingPong(this.n, this.n); this.prs = new PingPong(this.n, this.n); this.dye = new PingPong(this.n, this.n); this.div = rt(this.n, this.n);
    const C = { uShift: { value: new THREE.Vector2() }, uDt: { value: 0.016 }, uFW: this.uFW, tV: { value: null }, tP: { value: null }, tD: { value: null }, tDiv: { value: null }, tN2: { value: noise.n2.texture }, uWk: { value: new THREE.Vector4() }, uWk2: { value: new THREE.Vector4() }, uWk3: { value: new THREE.Vector4() } };
    this.u = C; const U = Object.assign({}, C, sea.uniforms), px = (1 / this.n).toFixed(8), cell = (this.size / this.n).toFixed(6);
    const pre = SEA_GLSL + `uniform sampler2D tV, tP, tD, tDiv, tN2; uniform vec2 uShift; uniform vec4 uFW, uWk, uWk2, uWk3; uniform float uDt; out vec4 o; const float PX = ${px}, CELL = ${cell};
      vec2 W(vec2 u) { return (u - 0.5) * uFW.z + uFW.xy; }
      vec4 sim; // the breaking wave's own water at this spot
      float front(vec2 p, out float ph, out float s) { float ze = seaZeta(p.y, uT); ph = seaPhase(ze); s = (p.x - seaCrestX(p.y, uT)) / uH; float j = texture(tN2, p / 6.0 + uT * 0.05).r - 0.5; sim = seaTop(s, clamp(ph + j * 0.6, 0.0, 5.0)); return smoothstep(0.35, 0.85, sim.z) * smoothstep(-2.2, -0.4, s) * smoothstep(1.3, 1.9, ph + j); }
      vec4 smp(sampler2D t, vec2 u) { vec2 e = min(u, 1.0 - u); return e.x < 0.0 || e.y < 0.0 ? vec4(0.0) : texture(t, u); }\n`;
    this.adv = new Pass(pre + `void main() { vec2 p = W(vUv), v0 = smp(tV, vUv + uShift).xy, u = vUv + uShift - v0 * uDt / uFW.z; vec2 v = smp(tV, u).xy; float ph, s, f = front(p, ph, s);
      vec2 q = p / 2.6 + vec2(0.0, uT * 0.23); float e = 0.02, a = texture(tN2, q).r, b = texture(tN2, q + vec2(e, 0.0)).r, c = texture(tN2, q + vec2(0.0, e)).r; vec2 curl = vec2(c - a, a - b) / e;
      v += (vec2(uC * clamp(sim.x, 0.0, 1.1), uVp * 0.06 * clamp(seaZeta(p.y + 0.5, uT) - seaZeta(p.y - 0.5, uT), -1.0, 1.0)) + curl * uC * 0.30 - v) * (1.0 - exp(-uDt * 7.0 * f)); v += curl * uDt * 0.7 * smoothstep(0.1, 0.6, smp(tD, u).r);
      vec2 d = p - uWk.xy; float w = exp(-dot(d, d) / 0.10) * uWk2.x; v += (uWk.zw * 0.35 + normalize(d + 1e-4) * uWk2.y) * w * uDt * 9.0; o = vec4(v * exp(-uDt * 0.55), 0.0, 0.0); }`, U);
    this.dv = new Pass(pre + `void main() { float l = texture(tV, vUv - vec2(PX, 0)).x, r = texture(tV, vUv + vec2(PX, 0)).x, b = texture(tV, vUv - vec2(0, PX)).y, t = texture(tV, vUv + vec2(0, PX)).y; o = vec4(0.5 * (r - l + t - b) / CELL, 0, 0, 0); }`, U);
    this.jc = new Pass(pre + `void main() { float l = texture(tP, vUv - vec2(PX, 0)).x, r = texture(tP, vUv + vec2(PX, 0)).x, b = texture(tP, vUv - vec2(0, PX)).x, t = texture(tP, vUv + vec2(0, PX)).x; o = vec4((l + r + b + t - texture(tDiv, vUv).x * CELL * CELL) * 0.25, 0, 0, 0); }`, U);
    this.pj = new Pass(pre + `void main() { float l = texture(tP, vUv - vec2(PX, 0)).x, r = texture(tP, vUv + vec2(PX, 0)).x, b = texture(tP, vUv - vec2(0, PX)).x, t = texture(tP, vUv + vec2(0, PX)).x; o = vec4(texture(tV, vUv).xy - 0.5 * vec2(r - l, t - b) / CELL, 0, 0); }`, U);
    this.dy = new Pass(pre + `void main() { vec2 p = W(vUv), v = texture(tV, vUv).xy, u = vUv + uShift - v * uDt / uFW.z; vec4 d = smp(tD, u); float ph, s, f = front(p, ph, s);
      float boil = 0.45 + 1.1 * texture(tN2, p / 3.3 + uT * 0.04).g; d.g += d.r * uDt * 0.95; d.r *= exp(-uDt * 0.85); d.g *= exp(-uDt * 0.13); d.g = min(d.g, 0.98); d.r = mix(d.r, max(d.r, 1.15 * boil), 1.0 - exp(-uDt * 9.0 * f)); d.r *= 1.0 - 0.0 * s;
      vec2 sg = uWk3.xy - uWk.xy, k = p - uWk.xy - sg * clamp(dot(p - uWk.xy, sg) / max(dot(sg, sg), 1e-6), 0.0, 1.0); float w = exp(-dot(k, k) / (0.022 + 0.05 * uWk2.z)) * min(1.0, uWk2.x); d.r = max(d.r, w * min(1.1, uWk2.z * 0.95) * (0.55 + 0.9 * texture(tN2, p / 1.7).g));
      d.ba = (d.ba + v * uDt) * exp(-uDt * 0.4); o = d; }`, U);
    this.first = true; this.seaT = sea.uniforms.uT;
  }
  one(t, dt, cx, cz, wake) {
    const u = this.u, C = this.uFW.value, cell = this.size / this.n, r = this.r; const nx = Math.round(cx / cell) * cell, nz = Math.round(cz / cell) * cell;
    u.uShift.value.set((nx - C.x) / this.size, (nz - C.y) / this.size); C.x = nx; C.y = nz; u.uDt.value = dt; this.seaT.value = t;
    if (wake) { u.uWk.value.set(wake.x, wake.z, wake.vx, wake.vz); u.uWk2.value.set(wake.s, wake.push, wake.foam, 0); const l = this.lw; u.uWk3.value.set(l ? l.x : wake.x, l ? l.z : wake.z, 0, 0); this.lw = wake; } else { u.uWk2.value.set(0, 0, 0, 0); this.lw = null; }
    u.tV.value = this.vel.a.texture; u.tD.value = this.dye.a.texture; this.adv.render(r, this.vel.b); this.vel.swap(); u.tV.value = this.vel.a.texture;
    this.dv.render(r, this.div); u.tDiv.value = this.div.texture;
    for (let i = 0; i < this.jac; i++) { u.tP.value = this.prs.a.texture; this.jc.render(r, this.prs.b); this.prs.swap(); }
    u.tP.value = this.prs.a.texture; this.pj.render(r, this.vel.b); this.vel.swap(); u.tV.value = this.vel.a.texture; this.dy.render(r, this.dye.b); this.dye.swap();
  }
  step(t, dt, focus, wake, jumped) {

    const r = this.r; r.setClearColor(0x000000, 0);
    if (jumped || this.first) { this.first = false; this.lw = null; for (const x of [this.vel.a, this.vel.b, this.prs.a, this.prs.b, this.dye.a, this.dye.b]) { r.setRenderTarget(x); r.clear(true, false, false); }
      const n = jumped === "fast" ? 26 : 64, span = jumped === "fast" ? 4 : 7, h = span / n, keep = this.jac; this.jac = 4; for (let i = 1; i <= n; i++) { const tt = t - span + i * h; this.one(tt, h, focus.x - 5, focus.z, this.wakeAt ? this.wakeAt(tt) : null); } this.jac = keep; this.seaT.value = t; }
    else if (dt > 0) this.one(t, Math.min(dt, 0.05), focus.x - 5, focus.z, wake); this.seaT.value = t;
  }
  get tex() { return this.dye.a.texture; }
  dispose() { [this.vel, this.prs, this.dye].forEach(x => x.dispose()); this.div.dispose(); [this.adv, this.dv, this.jc, this.pj, this.dy].forEach(p => p.dispose()); }
}
