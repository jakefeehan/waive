// Draws the surfer, the board, the leash, and their soft self-shadowing.
import * as THREE from "./vendor/three.min.js";
import { HEAD, rt } from "./gfx.js";
import { LIGHT_GLSL } from "./sky.js";
import { BODY_GLSL } from "./body.js";
import { FIELD_GLSL } from "./light.js";
import { BONES } from "./skeleton.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), lerp = (a, b, t) => a + (b - a) * t;
export async function loadBody(url) {
  const b = await (await fetch(url)).arrayBuffer(), h = new Uint32Array(b, 0, 4); if (h[0] !== 0x57565331) throw new Error("surfer.bin is not readable"); const n = h[1], m = h[2]; let o = 16;
  const pos = new Int16Array(b, o, n * 3); o += (n * 3 + (n & 1)) * 2; const nor = new Int8Array(b, o, n * 4); o += n * 4; const bi = new Uint8Array(b, o, n * 4); o += n * 4; const bw = new Uint8Array(b, o, n * 4); o += n * 4; const ix = new Uint16Array(b, o, m), P = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) P[i] = pos[i] / 16000;
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(P, 3)); g.setAttribute("aN", new THREE.BufferAttribute(nor, 4, true)); g.setAttribute("aB", new THREE.BufferAttribute(bi, 4)); g.setAttribute("aW", new THREE.BufferAttribute(bw, 4, true)); g.setIndex(new THREE.BufferAttribute(ix, 1)); return g;
}

/* ---------- surfboards, shaped from an outline, a rocker curve and a foil ---------- */
const SHAPES = { // half-width along the board from tail (0) to nose (1), as a share of the widest point
  longboard: { out: [[0, 0.44], [0.03, 0.56], [0.12, 0.74], [0.30, 0.93], [0.5, 1], [0.70, 0.965], [0.85, 0.82], [0.94, 0.58], [0.985, 0.30], [1, 0]], thick: 0.076, nose: 0.105, tail: 0.055, fins: "single" },
  funboard: { out: [[0, 0.36], [0.03, 0.50], [0.12, 0.71], [0.30, 0.93], [0.48, 1], [0.68, 0.94], [0.84, 0.74], [0.94, 0.47], [0.985, 0.24], [1, 0]], thick: 0.070, nose: 0.110, tail: 0.045, fins: "thruster" },
  shortboard: { out: [[0, 0.34], [0.03, 0.49], [0.12, 0.70], [0.30, 0.93], [0.48, 1], [0.66, 0.92], [0.82, 0.66], [0.93, 0.32], [0.985, 0.09], [1, 0]], thick: 0.060, nose: 0.125, tail: 0.055, fins: "thruster", pad: true },
  fish: { out: [[0, 0.52], [0.03, 0.62], [0.12, 0.78], [0.30, 0.95], [0.5, 1], [0.68, 0.955], [0.84, 0.76], [0.94, 0.48], [0.985, 0.22], [1, 0]], thick: 0.064, nose: 0.085, tail: 0.030, fins: "twin", swallow: 0.13 },
  wavestorm: { out: [[0, 0.60], [0.02, 0.68], [0.12, 0.82], [0.30, 0.96], [0.5, 1], [0.70, 0.975], [0.86, 0.83], [0.95, 0.55], [0.988, 0.26], [1, 0]], thick: 0.082, nose: 0.120, tail: 0.040, fins: "thruster" },
};
const curve = (p, x) => { let i = 0; while (i < p.length - 2 && x > p[i + 1][0]) i++; const a = p[i], b = p[i + 1], z = p[Math.max(0, i - 1)], e = p[Math.min(p.length - 1, i + 2)], t = clamp((x - a[0]) / (b[0] - a[0]), 0, 1), w = b[0] - a[0], m0 = i ? (b[1] - z[1]) / (b[0] - z[0]) * w : (b[1] - a[1]) * 1.4, m1 = i < p.length - 2 ? (e[1] - a[1]) / (e[0] - a[0]) * w : (b[1] - a[1]) * 2.2, t2 = t * t, t3 = t2 * t; return Math.max(0, (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * b[1] + (t3 - t2) * m1); };
export function boardShape(key, len, width) {
  const S = SHAPES[key] || SHAPES.longboard, th = S.thick * Math.min(1, 0.62 + 0.38 * len / 2.2), rock = x => { const s = x / (len / 2); return s > 0 ? S.nose * Math.pow(s, 2.7) * Math.min(1, len / 2.4) : S.tail * Math.pow(-s, 2.2) * Math.min(1, len / 2.4); }, foil = u => th * Math.min(1, 0.36 + 2.6 * Math.min(u, 1 - u) * (1.2 - Math.min(u, 1 - u)));
  return { S, th, rock, foil, half: u => width / 2 * curve(S.out, u), deck: x => rock(x) };
}
export function makeBoard(key, len, width) {
  const B = boardShape(key, len, width), NX = 260, NR = 96, pos = [], uv = [], id = [], idx = [];
  for (let i = 0; i <= NX; i++) { const u = 0.5 - 0.5 * Math.cos(i / NX * Math.PI), x = (u - 0.5) * len, w = Math.max(B.half(u), 0.0005), t = B.foil(u) * Math.min(1, Math.pow(w / 0.05, 0.6)), y0 = B.rock(x), sw = B.S.swallow && u < 0.16 ? B.S.swallow * (1 - u / 0.16) : 0;
    for (let j = 0; j <= NR; j++) { const a = j / NR * 2 * Math.PI, ca = Math.cos(a), sa = Math.sin(a), z = w * Math.sign(ca) * Math.pow(Math.abs(ca), 0.62), dome = sa > 0 ? Math.pow(sa, 0.75) * 0.52 : -Math.pow(-sa, 0.55) * 0.48; pos.push(x + sw * 0.7 * Math.max(0, 1 - Math.abs(z) / (w * 0.75)), y0 + t * (dome - 0.52), z); uv.push(u, z / (width / 2)); id.push(sa > 0 ? 10 : 11); } }
  for (let i = 0; i < NX; i++) for (let j = 0; j < NR; j++) { const a = i * (NR + 1) + j, b = a + NR + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const cap = pos.length / 3; { const u0 = 0; pos.push(-len / 2, B.rock(-len / 2) - B.foil(0) * 0.5, 0); uv.push(u0, 0); id.push(11); for (let j = 0; j < NR; j++) idx.push(cap, j, j + 1); }
  const fin = (x, z, h, base, cant, toe) => { const n = 14, m = 5, o = pos.length / 3; for (const s of [1, -1]) for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) { const v = i / n, c = j / m, ch = base * (1 - Math.pow(v, 2.2) * 0.78), xb = base * 0.5 - v * v * base * 0.75 - v * base * 0.22, xx = xb - ch * c + (v > 0.97 ? -0.0 : 0), yy = -h * v, tk = 0.0045 * Math.sin(Math.PI * Math.pow(c, 0.7)) * (1 - 0.6 * v), zz = s * tk + z + Math.sin(cant) * h * v; pos.push(x + xx + zz * 0 , B.rock(x) - B.foil((x / len) + 0.5) * 0.97 + yy * Math.cos(cant), zz + toe * (xx) * -Math.sign(z || 1)); uv.push(0, v); id.push(12); }
    for (let s = 0; s < 2; s++) for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = o + s * (n + 1) * (m + 1) + i * (m + 1) + j, b = a + m + 1; s ? idx.push(a, a + 1, b, b, a + 1, b + 1) : idx.push(a, b, a + 1, b, b + 1, a + 1); } };
  const f = B.S.fins, bx = -len / 2; if (f === "single") { fin(bx + 0.30, 0, 0.23, 0.19, 0, 0); fin(bx + 0.42, width * 0.33, 0.09, 0.09, 0.12, 0.05); fin(bx + 0.42, -width * 0.33, 0.09, 0.09, -0.12, 0.05); } else if (f === "twin") { fin(bx + 0.24, width * 0.33, 0.135, 0.14, 0.1, 0.05); fin(bx + 0.24, -width * 0.33, 0.135, 0.14, -0.1, 0.05); } else { fin(bx + 0.12, 0, 0.115, 0.11, 0, 0); fin(bx + 0.29, width * 0.31, 0.115, 0.115, 0.1, 0.05); fin(bx + 0.29, -width * 0.31, 0.115, 0.115, -0.1, 0.05); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("aUv", new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute("aId", new THREE.Float32BufferAttribute(id, 1)); g.setIndex(idx); g.computeVertexNormals();
  // close the seam where each ring meets itself
  const N = g.attributes.normal; for (let i = 0; i <= NX; i++) { const a = i * (NR + 1), b = a + NR, n = V(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize(); N.setXYZ(a, n.x, n.y, n.z); N.setXYZ(b, n.x, n.y, n.z); } g.userData = B; return g;
}

const SHADE = HEAD + LIGHT_GLSL + BODY_GLSL + FIELD_GLSL + /* glsl */`
uniform sampler2D tN2; uniform highp sampler2D tShadow; uniform mat4 uShM; uniform vec3 uCam, uC1, uC2, uC3; uniform float uWaveSh, uWet, uSleeve, uLeg, uFirst, uWaterY; float gMetal = 0.0, gGloss = 0.0; // gGloss: 1 for the board, which mirrors the surfer standing on it
float shadow(vec3 p, vec3 n) { vec4 q = uShM * vec4(p + n * 0.010, 1.0); vec3 c = q.xyz * 0.5 + 0.5; if (min(c.x, c.y) < 0.0 || max(c.x, c.y) > 1.0) return 1.0; float s = 0.0; for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) s += smoothstep(-0.0012, 0.0, texture(tShadow, c.xy + vec2(i, j) * 1.3 / 1024.0).r - c.z + 0.0016); return s / 9.0; }
// soft darkening where limbs and body come close together
float occl(vec3 p, vec3 n) { float o = 1.0; for (int i = 1; i < 16; i++) { vec3 a = uCapA[i].xyz, b = uCapB[i].xyz - a; vec3 d = a + b * clamp(dot(p - a, b) / dot(b, b), 0.0, 1.0) - p; float l = length(d), r = uCapA[i].w; if (l < r * 1.25) continue; float k = r * r / (l * l), c = dot(n, d) / l; o *= 1.0 - sat(k * (0.35 + 0.65 * c) * step(-0.4, c)) * 0.62; } return o; }
// what a mirror ray from the surfer or board sees: the wave (traced over the height map), the surfer's own body, or the sky and shore
vec3 seen(vec3 P, vec3 N, vec3 R, float lod) {
  float t = 0.12, best = 1e5; vec3 c = vec3(0.0), o = P + N * 0.03; bool hit = false; if (R.y < 0.45) for (int i = 0; i < 7; i++) { vec3 w = o + R * t; vec4 h = hmap(w.xz); if (w.y < h.x) { c = waterBounce(w, hn(h), R, h.w, sunMap(w + vec3(0.0, 0.12, 0.0)).x, max(lod, 2.0)); best = t; hit = true; break; } t = t * 1.75 + 0.05; }
  if (gGloss > 0.5 && nearBody(o, R)) for (int i = 1; i < 16; i++) { float r = uCapA[i].w; if (r <= 0.0) continue; float q = iCap(o, R, uCapA[i].xyz, uCapB[i].xyz, r); if (q > 0.0 && q < best) { best = q; vec3 w = o + R * q, a = uCapA[i].xyz, b = uCapB[i].xyz - a, n = normalize(w - a - b * clamp(dot(w - a, b) / dot(b, b), 0.0, 1.0)); c = uCapC[i].rgb * (gi(w, n) + uSunCol * sat(dot(n, uSunDir)) / PI * uWaveSh); hit = true; } }
  if (hit) return c; return textureLod(tEnv, vec3(R.x, max(R.y, 0.015), R.z), lod).rgb;
}
// physically based surface: roughness, metalness and Fresnel, lit by the sun, by bounced light and by what it mirrors. coat: a film of water on top.
vec3 pbr(vec3 P, vec3 N, vec3 Ng, vec3 alb, float rough, float f, float coat, float sss) {
  if (uPBR < 0.5) return alb * (gi(P, N) + uSunCol * max(dot(N, uSunDir), 0.0) / PI * shadow(P, Ng) * uWaveSh);
  vec3 V = normalize(uCam - P), L = uSunDir, H = normalize(V + L); vec3 f0 = mix(vec3(f), alb, gMetal); alb *= 1.0 - gMetal; float nv = max(dot(N, V), 0.10), nl = dot(N, L), nh = max(dot(N, H), 0.0), vh = max(dot(V, H), 0.0), a2 = rough * rough * rough * rough, sh = shadow(P, Ng) * uWaveSh, ao = uGI > 0.5 ? mix(1.0, occl(P, Ng), 0.8) : 1.0;
  float d = nh * nh * (a2 - 1.0) + 1.0, Dg = a2 / (PI * d * d), k = (rough + 1.0) * (rough + 1.0) / 8.0, G = 0.25 / ((max(nl, 0.0) * (1.0 - k) + k) * (nv * (1.0 - k) + k)); vec3 F = f0 + (1.0 - f0) * pow(sat(1.0 - vh), 5.0);
  vec3 dif = vec3(max(nl, 0.0)); if (sss > 0.0) { vec3 w = vec3(0.45, 0.18, 0.08) * sss; dif = max(vec3(0.0), (vec3(nl) + w) / (1.0 + w)); sh = mix(sh, 1.0, 0.08); }
  vec3 col = alb * (gi(P, N) * ao + uSunCol * dif / PI * sh) + uSunCol * max(nl, 0.0) * Dg * G * F * sh; vec3 R = reflect(-V, N); vec3 Fe = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(sat(1.0 - nv), 5.0); vec3 e = seen(P, Ng, R, rough * 6.5); col += e * Fe * ao * ao;
  if (coat > 0.0) { float c2 = 0.0036, dd = nh * nh * (c2 - 1.0) + 1.0; float Fc = 0.02 + 0.98 * pow(sat(1.0 - nv), 5.0); vec3 ec = e; col += coat * (ec * Fc * ao * ao + uSunCol * max(nl, 0.0) * sh * min(c2 / (PI * dd * dd), 40.0) * 0.25 * (0.02 + 0.98 * pow(sat(1.0 - vh), 5.0)) / max(nl * nv, 0.08)); }
  return col;
}
`;
const SKIN_VS = /* glsl */`in vec3 position; in vec4 aN; in vec4 aB; in vec4 aW; uniform mat4 uBones[${BONES.length}]; uniform float uFirst; out vec3 vP, vN, vR; flat out float vM; out float vHead;
vec4 skin() { mat4 m = uBones[int(aB.x + 0.5)] * aW.x + uBones[int(aB.y + 0.5)] * aW.y + uBones[int(aB.z + 0.5)] * aW.z + uBones[int(aB.w + 0.5)] * aW.w; vN = normalize(mat3(m) * aN.xyz); vR = position; vM = floor(aN.w * 127.0 + 0.5); vHead = (aB.x == 4.0 ? aW.x : 0.0) + (aB.x == 3.0 ? aW.x : 0.0) + (aB.y == 4.0 ? aW.y : 0.0) + (aB.y == 3.0 ? aW.y : 0.0); vec4 p = m * vec4(position, 1.0); vP = p.xyz; return p; }`;

export class Surfer {
  constructor(renderer, bodyGeo, rig, sky, noise, field) {
    this.r = renderer; this.rig = rig; this.group = new THREE.Group(); this.sh = rt(1024, 1024, { depthBuffer: true, type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const col = h => { const c = new THREE.Color(h); return V(c.r, c.g, c.b); };
    const U = this.uniforms = Object.assign({ tN2: { value: noise.n2.texture }, tShadow: { value: this.sh.texture }, uShM: { value: new THREE.Matrix4() }, uCam: { value: V() }, uC1: { value: col("#14333f") }, uC2: { value: col("#e0b866") }, uC3: { value: col("#0b6f86") }, uWaveSh: { value: 1 }, uWet: { value: 1 }, uSleeve: { value: 1 }, uLeg: { value: 1 }, uFirst: { value: 0 }, uWaterY: { value: 0 }, uModel: { value: new THREE.Matrix4() } }, rig.uniforms, rig.body, sky.uniforms, field);
    const vp = `uniform mat4 projectionMatrix, viewMatrix;`;
    const mk = (vs, fs) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: U, vertexShader: vs, fragmentShader: fs, side: THREE.DoubleSide });
    this.bodyMat = mk(HEAD + SKIN_VS + vp + `void main() { gl_Position = projectionMatrix * viewMatrix * skin(); }`, SHADE + /* glsl */`in vec3 vP, vN, vR; flat in float vM; in float vHead; out vec4 o;
      float line(float d, float w) { return 1.0 - smoothstep(w * 0.5, w * 0.5 + max(fwidth(d), 0.0006), abs(d)); }
      void main() { if (uFirst > 0.5 && (vM == 1.0 || vM == 2.0 || vHead > 0.4)) discard; vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N; vec3 Ng = N, r = vR; float az = abs(r.z), rough = 0.5, f0 = 0.04, coat = 0.0, sss = 0.0; vec3 alb;
        const vec3 S = vec3(-0.02, 1.435, 0.185), A = vec3(0.0, -0.72, 0.694); float ta = dot(vec3(r.x, r.y, az) - S, A), arm = smoothstep(0.02, 0.05, ta) * step(0.21, az + 0.02 * step(r.y, 1.36));
        vec3 skin = vec3(0.56, 0.31, 0.19); float mott = texture(tN2, r.xy * 6.0 + r.z).r; skin *= 0.90 + 0.2 * mott; bool isSkin = vM == 1.0 || vM == 3.0 || vM == 4.0; float cuff = 0.0;
        if (vM == 0.0) { float sl = mix(0.20, 0.60, uSleeve), lg = mix(0.60, 0.0, uLeg); if (arm > 0.5 && ta > sl) isSkin = true; if (r.y < lg) isSkin = true; cuff = max(arm * line(ta - sl + 0.012, 0.012), line(r.y - lg - 0.012, 0.012)); }
        if (isSkin) { alb = skin; rough = 0.46; f0 = 0.028; sss = 1.0; coat = 0.45 * uWet;
          if (vM == 1.0) { // face
            float blush = smoothstep(0.035, 0.0, length(vec3(r.x - 0.068, r.y - 1.636, az - 0.040))) + smoothstep(0.02, 0.0, length(vec3(r.x - 0.112, r.y - 1.644, az))); alb = mix(alb, alb * vec3(1.12, 0.82, 0.78), blush * 0.6);
            float lip = smoothstep(0.0125, 0.007, length(vec2(r.y - 1.611, az * 0.42))) * step(0.076, r.x); alb = mix(alb, vec3(0.44, 0.16, 0.12), lip * 0.8);
            float brow = smoothstep(0.0055, 0.003, abs(r.y - 1.6895 - 0.004 * sin(az * 80.0))) * smoothstep(0.010, 0.016, az) * (1.0 - smoothstep(0.042, 0.052, az)) * step(0.05, r.x); alb = mix(alb, vec3(0.035, 0.02, 0.012), brow * 0.85);
            vec3 ec = vec3(r.x - 0.069, r.y - 1.6705, az - 0.031); float ed = length(ec); if (ed < 0.0146 && r.x > 0.068) { float ir = length(ec.yz - vec2(0.0, -0.001)); alb = mix(vec3(0.42, 0.39, 0.36), vec3(0.10, 0.055, 0.03), smoothstep(0.0072, 0.0060, ir)); alb = mix(alb, vec3(0.004), smoothstep(0.0034, 0.0026, ir)); float lid = smoothstep(0.0024, 0.0040, ec.y) + smoothstep(0.0038, 0.0052, -ec.y); alb = mix(alb, skin * 0.55, sat(lid)); rough = 0.2; coat = 1.0; sss = 0.0; }
            float stub = smoothstep(1.625, 1.59, r.y) * smoothstep(-0.02, 0.03, r.x); alb = mix(alb, alb * vec3(0.72, 0.72, 0.74), stub * 0.45); } }
        else if (vM == 2.0) { float a = atan(r.z, r.y - 1.66), s = texture(tN2, vec2(a * 2.6, r.x * 1.7 + r.y)).r; alb = mix(vec3(0.030, 0.017, 0.010), vec3(0.085, 0.048, 0.026), s); rough = 0.62; f0 = 0.04; coat = 0.10 * uWet; N = normalize(N + 0.35 * (s - 0.5) * vec3(0.3, 0.2, 1.0)); }
        else { // neoprene, with panels and glued seams
          alb = uC1 * 0.42; rough = 0.62; coat = 0.07 * uWet; float fine = texture(tN2, r.zy * 9.0).a; N = normalize(N + (fine - 0.4) * 0.05);
          float sh = smoothstep(1.375, 1.385, r.y - 0.12 * az) * (1.0 - step(0.10, ta)); alb = mix(alb, uC3 * 0.62, sh); // shoulder yoke
          float knee = smoothstep(0.012, 0.0, length(max(abs(vec3(r.x - 0.05, (r.y - 0.50) * 0.6, az - 0.112)) - vec3(0.05, 0.05, 0.028), 0.0))) * step(r.y, 0.72); alb = mix(alb, vec3(0.012), knee * 0.75); rough = mix(rough, 0.8, knee * 0.6);
          float yoke = line(r.y - 0.12 * az - 1.38, 0.006) * (1.0 - step(0.10, ta)), seam = max(line(r.x + 0.005, 0.005) * step(0.12, az) * step(0.90, r.y) * step(r.y, 1.34), arm * line(r.x + 0.02, 0.004)); seam = max(seam, line(r.y - 1.0 - 0.35 * az, 0.004) * step(az, 0.17)); seam = max(seam, line(r.x - 0.002, 0.004) * step(r.y, 0.88));
          alb = mix(alb, uC2 * 0.55, yoke * 0.8); alb = mix(alb, uC3 * 0.30, seam * 0.55); alb = mix(alb, vec3(0.01), cuff); float zip = line(r.z, 0.009) * step(1.30, r.y) * step(r.y, 1.50) * step(r.x, -0.05); alb = mix(alb, vec3(0.02), zip); rough = mix(rough, 0.3, zip); gMetal = zip; alb = mix(alb, vec3(0.42, 0.42, 0.43), zip);
          float wr = texture(tN2, vec2(r.z * 1.3, r.y * 5.0)).r - 0.5; float bend = exp(-pow((r.y - 0.50) / 0.06, 2.0)) + exp(-pow((r.y - 1.08) / 0.05, 2.0)) + exp(-pow((ta - 0.285) / 0.045, 2.0)) * arm; N = normalize(N + vec3(0.0, wr * 1.6 * sat(bend), 0.0)); }
        o = vec4(aerial(pbr(vP, N, Ng, alb, rough, f0, coat, sss), normalize(vP - uCam), length(vP - uCam)), -length(vP - uCam)); }`);
    this.body = new THREE.Mesh(bodyGeo, this.bodyMat); this.body.frustumCulled = false;
    this.boardMat = mk(HEAD + vp + `in vec3 position, normal; in vec2 aUv; in float aId; uniform mat4 uModel; out vec3 vP, vN, vL; out vec2 vU; flat out float vI; void main() { vec4 p = uModel * vec4(position, 1.0); vP = p.xyz; vN = mat3(uModel) * normal; vL = position; vU = aUv; vI = aId; gl_Position = projectionMatrix * viewMatrix * p; }`, SHADE + /* glsl */`in vec3 vP, vN, vL; in vec2 vU; flat in float vI; out vec4 o; uniform vec3 uB1, uB2; uniform float uFoamy, uPad, uLen;
      float band(float d, float w) { float f = max(fwidth(d), 1e-4); return 1.0 - smoothstep(w * 0.5 - f, w * 0.5 + f, abs(d)); }
      void main() { vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N; vec3 Ng = N, alb = uB1; gGloss = 1.0; float rough = 0.18, coat = 0.8, az = abs(vL.z);
        if (vI > 11.5) { alb = vec3(0.02, 0.045, 0.055); rough = 0.25; } else { float deck = step(vI, 10.5), wood = 0.85 + 0.3 * texture(tN2, vec2(vL.x * 0.35, vL.z * 40.0)).r;
          if (uFoamy > 0.5) { alb = deck > 0.5 ? vec3(0.80, 0.83, 0.84) : uB2; alb = mix(alb, uB2, deck * (band(az - 0.115, 0.032) + band(az - 0.170, 0.014))); rough = 0.62; coat = 0.35; float ch = texture(tN2, vL.xz * 3.2).a; N = normalize(N + (ch - 0.4) * 0.10 * deck); }
          else { alb = mix(alb, vec3(0.20, 0.11, 0.055) * wood, band(vL.z, 0.007)); float s = (vU.x - 0.5) * uLen; alb = mix(alb, uB2, band(s - uLen * 0.27 - az * 0.55, 0.15)); alb = mix(alb, vec3(0.055, 0.20, 0.25), band(s - uLen * 0.27 + 0.125 - az * 0.55, 0.030)); }
          if (deck > 0.5 && uFoamy < 0.5) { float wx = smoothstep(0.50, 0.70, texture(tN2, vL.xz * 1.9).a * 0.7 + 0.3 * texture(tN2, vL.xz * 0.8).r) * smoothstep(0.46 * uLen, 0.36 * uLen, abs(vL.x)) * smoothstep(0.24, 0.16, az); alb = mix(alb, vec3(0.72, 0.73, 0.70), wx * 0.45); rough = mix(rough, 0.75, wx); coat *= 1.0 - 0.8 * wx; }
          if (deck > 0.5 && uPad > 0.5 && vL.x < -uLen * 0.5 + 0.40 && vL.x > -uLen * 0.5 + 0.07 && az < 0.145) { alb = vec3(0.03); rough = 0.85; coat = 0.1; vec2 g = abs(fract(vL.xz * 60.0) - 0.5); N = normalize(N + vec3(g.x - 0.25, 0.0, g.y - 0.25) * 0.4); } }
        o = vec4(aerial(pbr(vP, N, Ng, alb, rough, 0.045, coat, 0.0), normalize(vP - uCam), length(vP - uCam)), -length(vP - uCam)); }`);
    Object.assign(U, { uB1: { value: V(0.80, 0.74, 0.60) }, uB2: { value: V(0.62, 0.25, 0.10) }, uFoamy: { value: 0 }, uPad: { value: 0 }, uLen: { value: 2.9 } });
    this.board = new THREE.Mesh(new THREE.BufferGeometry(), this.boardMat); this.board.frustumCulled = false;
    // leash
    this.NL = 30; const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array((this.NL + 1) * 7 * 3), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array((this.NL + 1) * 7 * 3), 3).setUsage(THREE.DynamicDrawUsage)); const ix = []; for (let i = 0; i < this.NL; i++) for (let j = 0; j < 6; j++) { const a = i * 7 + j, b = a + 7; ix.push(a, b, a + 1, b, b + 1, a + 1); } g.setIndex(ix);
    this.leash = new THREE.Mesh(g, mk(HEAD + vp + `in vec3 position, normal; out vec3 vP, vN; void main() { vP = position; vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`, SHADE + `in vec3 vP, vN; out vec4 o; void main() { o = vec4(pbr(vP, normalize(vN), normalize(vN), vec3(0.02, 0.05, 0.06), 0.3, 0.04, 0.6, 0.0), -length(vP - uCam)); }`)); this.leash.frustumCulled = false;
    this.group.add(this.board, this.body, this.leash);
    const dfs = HEAD + `out vec4 o; void main() { o = vec4(gl_FragCoord.z, 0.0, 0.0, 1.0); }`; this.shScene = new THREE.Scene(); this.shBody = new THREE.Mesh(bodyGeo, mk(HEAD + SKIN_VS + `uniform mat4 uShM; void main() { gl_Position = uShM * skin(); }`, dfs)); this.shBoard = new THREE.Mesh(this.board.geometry, mk(HEAD + `in vec3 position; uniform mat4 uShM, uModel; void main() { gl_Position = uShM * uModel * vec4(position, 1.0); }`, dfs)); for (const m of [this.shBody, this.shBoard]) { m.frustumCulled = false; this.shScene.add(m); }
    this.cam = new THREE.OrthographicCamera(-1.7, 1.7, 1.7, -1.7, 0.1, 8);
  }
  setBoard(key, len, width) {
    this.board.geometry.dispose(); const g = makeBoard(key, len, width); this.board.geometry = this.shBoard.geometry = g; this.shape = g.userData; const U = this.uniforms, foam = key === "wavestorm"; U.uFoamy.value = foam ? 1 : 0; U.uPad.value = this.shape.S.pad ? 1 : 0; U.uLen.value = len;
    U.uB1.value.set(...({ shortboard: [0.86, 0.87, 0.86], fish: [0.80, 0.74, 0.60], funboard: [0.86, 0.85, 0.80] }[key] || [0.80, 0.74, 0.60])); U.uB2.value.set(...(foam ? [0.03, 0.22, 0.50] : { shortboard: [0.05, 0.30, 0.38], fish: [0.06, 0.32, 0.30], funboard: [0.72, 0.50, 0.12] }[key] || [0.62, 0.25, 0.10]));
    this.rig.body.uBoardHalf.value.set(len / 2, 0.045, width / 2); const c = foam ? [0.75, 0.79, 0.82] : U.uB1.value.toArray(); this.rig.body.uBoardCol.value.set(...c);
  }
  setSuit(sleeve, leg) { const u = this.uniforms, c = this.rig.cols; u.uSleeve.value = sleeve; u.uLeg.value = leg; c.arm = sleeve > 0.5 ? c.suit : c.skin; c.leg = leg > 0.5 ? c.suit : c.skin; }
  /** place everything for this frame, then draw the shadow map */
  update(M, foot, cam, first, waveShade) {
    const U = this.uniforms; U.uModel.value.copy(M); U.uCam.value.copy(cam); U.uFirst.value = first ? 1 : 0; U.uWaveSh.value = waveShade; const b = this.rig.body, j = this.rig.jw; b.uBoardInv.value.copy(M).invert(); { const e = new THREE.Matrix4().makeTranslation(0, 0.02, 0); b.uBoardInv.value.premultiply(e); }
    const c = j.pel.clone().lerp(j.ch, 0.35), L = U.uLen.value; b.uBound.value.set(c.x, c.y, c.z, Math.max(1.15, L * 0.62));
    const d = U.uSunDir.value; this.cam.position.copy(c).addScaledVector(d, 4); this.cam.up.set(0, 1, 0.01); this.cam.lookAt(c); this.cam.updateMatrixWorld(true); U.uShM.value.multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse);
    const keep = U.tShadow.value; U.tShadow.value = null; this.r.setRenderTarget(this.sh); this.r.setClearColor(0xffffff, 1); this.r.clear(true, true, false); this.r.render(this.shScene, this.cam); U.tShadow.value = keep; this.rope(M, foot);
  }
  rope(M, foot) {
    const L = this.uniforms.uLen.value, a = V(-L / 2 + 0.07, this.shape.rock(-L / 2 + 0.07) + 0.01, 0).applyMatrix4(M), b = foot, n = this.NL, p = this.leash.geometry.attributes.position, q = this.leash.geometry.attributes.normal, len = a.distanceTo(b), side = V(0, 0, 1).transformDirection(M), up = V(0, 1, 0).transformDirection(M), back = V(-1, 0, 0).transformDirection(M), slack = clamp(1.3 - len, 0, 1), pt = t => { const s = Math.sin(t * Math.PI); return a.clone().lerp(b, t).addScaledVector(side, 0.16 * s * slack + 0.05 * Math.sin(t * 9) * s * slack).addScaledVector(up, 0.03 * s).addScaledVector(back, 0.22 * s * slack); };
    for (let i = 0; i <= n; i++) { const t = i / n, c = pt(t), d = pt(Math.min(1, t + 0.02)).sub(pt(Math.max(0, t - 0.02))).normalize(), u = V().crossVectors(d, V(0.1, 1, 0.2)).normalize(), v = V().crossVectors(d, u), r = i > n - 2 ? 0.012 : 0.0042; for (let j = 0; j < 7; j++) { const A = j / 6 * 2 * Math.PI, x = Math.cos(A), y = Math.sin(A), k = i * 7 + j; q.setXYZ(k, u.x * x + v.x * y, u.y * x + v.y * y, u.z * x + v.z * y); p.setXYZ(k, c.x + q.getX(k) * r, c.y + q.getY(k) * r, c.z + q.getZ(k) * r); } } p.needsUpdate = q.needsUpdate = true;
  }
  dispose() { this.sh.dispose(); this.body.geometry.dispose(); this.board.geometry.dispose(); this.leash.geometry.dispose(); [this.bodyMat, this.boardMat, this.leash.material, this.shBody.material, this.shBoard.material].forEach(m => m.dispose()); }
}
