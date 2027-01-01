// Light that depends on the wave and the surfer: where the sun reaches, light bouncing between water, board and body
// (global illumination, by tracing rays from a moving grid of probes), and light scattered by haze and spray in the air.
import * as THREE from "./vendor/three.min.js";
import { Pass, PingPong, rt } from "./gfx.js";
import { LIGHT_GLSL } from "./sky.js";
import { BODY_GLSL } from "./body.js";

// Anything lit near the surfer includes this. hmap: the wave as a height map. tSM: how high you must be above each spot to see the sun.
export const FIELD_GLSL = /* glsl */`
uniform sampler2D tHM, tSM, tGI; uniform vec4 uHM; uniform vec3 uGO, uGS, uGN; uniform float uGI;
vec4 hmap(vec2 xz) { vec2 u = (xz - uHM.xy) / uHM.z + 0.5; vec4 h = textureLod(tHM, u, 0.0); vec2 e = min(u, 1.0 - u); return e.x < 0.004 || e.y < 0.004 ? vec4(-50.0, 0.0, 0.0, 0.0) : h; }
vec3 hn(vec4 h) { return vec3(h.y, sqrt(max(0.02, 1.0 - h.y * h.y - h.z * h.z)), h.z); }
vec2 sunMap(vec3 p) { vec2 u = (p.xz - uHM.xy) / uHM.z + 0.5; vec2 e = min(u, 1.0 - u); float w = smoothstep(0.0, 0.03, min(e.x, e.y)); vec2 s = textureLod(tSM, u, 0.0).rg; return vec2(mix(1.0, smoothstep(-0.10, 0.10, p.y - s.x), w), s.y * w); }
// light arriving at a point from every direction except straight from the sun, divided by pi
vec4 giTex(vec2 c, float y, float k) { return textureLod(tGI, vec2(c.x + k * uGN.x, c.y + y * uGN.z) / vec2(3.0 * uGN.x, uGN.y * uGN.z), 0.0); }
vec3 gi(vec3 p, vec3 n) {
  vec3 sky = irr(n); if (uGI < 0.5) return sky; vec3 g = (p + n * uGS * 0.30 - uGO) / uGS, e = min(g + 0.5, uGN - 0.5 - g) ; float w = smoothstep(0.0, 1.6, min(e.x, min(e.y, e.z))); if (w <= 0.0) return sky;
  vec2 c = clamp(g.xz + 0.5, vec2(0.5), uGN.xz - 0.5); float y = clamp(g.y, 0.0, uGN.y - 1.001), f = fract(y); y = floor(y); vec4 q = vec4(1.0, n * 0.6667);
  vec3 b = vec3(dot(mix(giTex(c, y, 0.0), giTex(c, y + 1.0, 0.0), f), q), dot(mix(giTex(c, y, 1.0), giTex(c, y + 1.0, 1.0), f), q), dot(mix(giTex(c, y, 2.0), giTex(c, y + 1.0, 2.0), f), q));
  vec3 flat1 = uSH[0] + uSH[1] * n.y + uSH[2] * n.z + uSH[3] * n.x; return max(sky * 0.02, sky + (b - flat1) * w);
}
// a quick version of the water's colour, for water seen in a reflection or by a bounced ray
uniform vec3 uAbs, uSca;
vec3 waterBounce(vec3 p, vec3 n, vec3 rd, float foam, float sun, float lod) {
  float f = 0.02 + 0.98 * pow(1.0 - sat(dot(n, -rd)), 5.0); vec3 r = reflect(rd, n); r.y = abs(r.y); vec3 body = uSca / (uAbs + uSca) * (irr(vec3(0, 1, 0)) * 0.5 + uSunCol * sat(uSunDir.y) * 0.10 * (0.4 + 0.6 * sun));
  vec3 c = mix(body, textureLod(tEnv, r, lod).rgb, f); return foam < 0.125 ? c : mix(c, 0.86 * (gi(p, n) + uSunCol * sat(dot(n, uSunDir)) / PI * sun), sat(foam * 1.2 - 0.15));
}
`;

export class Light {
  constructor(renderer, water, sky, rig, noise, q, off) {
    this.r = renderer; this.q = q; this.off = off; const [gx, gy, gz] = q.probes, n = this.n = gx * gy * gz, rays = this.rays = q.giRays, U = this.uniforms = water.field;
    this.sm = rt(q.sunMap, q.sunMap); U.tSM.value = this.sm.texture; U.uGN.value.set(gx, gy, gz); U.uGI.value = off.gi ? 0 : 1; this.gi = new PingPong(3 * gx, gy * gz); this.rad = rt(rays, n, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    const A = Object.assign({ uRot: { value: new THREE.Matrix3() }, tRad: { value: this.rad.texture }, tOld: { value: null }, uMix: { value: 1 }, uH: water.uniforms.uH, tN2: { value: noise.n2.texture }, uTime: water.uniforms.uTime }, U, sky.uniforms, rig.body); this.A = A;
    // 1. walk from every spot toward the sun over the wave: the highest thing in the way decides where the shadow ends. Also: how much spray hangs in the air.
    this.pSun = new Pass(LIGHT_GLSL + BODY_GLSL + FIELD_GLSL + `uniform float uH; out vec4 o; void main() { vec2 p = (vUv - 0.5) * uHM.z + uHM.xy; float t = 0.10, s = -50.0; for (int i = 0; i < ${q.sunSteps}; i++) { s = max(s, hmap(p + uSunDir.xz * t).x - uSunDir.y * t); t *= ${(Math.pow(200, 1 / q.sunSteps)).toFixed(4)}; }
      float m = 0.0; for (int i = 0; i < 14; i++) { float a = float(i) * 2.39996, r = sqrt((float(i) + 0.5) / 14.0) * 0.85 * uH; m += smoothstep(0.25, 0.9, hmap(p + vec2(cos(a), sin(a)) * r).w); } o = vec4(s, m / 14.0, 0.0, 1.0); }`, A);
    // 2. from every probe, trace rays: they hit the wave, the surfer, the board or the sky. What they hit is lit by the sun and by last frame's bounced light, so light keeps bouncing.
    const grid = `const ivec3 N = ivec3(${gx}, ${gy}, ${gz}); const int RAYS = ${rays}; uniform mat3 uRot; vec3 dir(int i) { float y = 1.0 - 2.0 * (float(i) + 0.5) / float(RAYS), a = float(i) * 2.399963; float r = sqrt(max(0.0, 1.0 - y * y)); return uRot * vec3(cos(a) * r, y, sin(a) * r); }\n`;
    this.pRay = new Pass(LIGHT_GLSL + BODY_GLSL + FIELD_GLSL + grid + `out vec4 o; void main() {
      ivec2 px = ivec2(gl_FragCoord.xy); int k = px.y; ivec3 c = ivec3(k % N.x, k / (N.x * N.z), (k / N.x) % N.z); vec3 P = uGO + vec3(c) * uGS, d = dir(px.x); vec4 h0 = hmap(P.xz); P.y = max(P.y, h0.x + 0.10); // probes that would be under water sit just above it
      vec3 n, col, L; float tb = traceBody(P, d, n, col), t = 0.10, pt = 0.0, th = -1.0; vec4 h; for (int i = 0; i < ${q.giSteps}; i++) { vec3 w = P + d * t; h = hmap(w.xz); if (w.y < h.x) { float a = pt, b = t; for (int j = 0; j < 4; j++) { float m = 0.5 * (a + b); vec3 e = P + d * m; if (e.y < hmap(e.xz).x) b = m; else a = m; } th = b; break; } pt = t; t = t * 1.34 + 0.06; }
      if (tb > 0.0 && (th < 0.0 || tb < th)) { vec3 w = P + d * tb; L = col * (gi(w, n) + uSunCol * sat(dot(n, uSunDir)) / PI * sunMap(w).x * bodyShadow(w + n * 0.02, uSunDir)); }
      else if (th > 0.0) { vec3 w = P + d * th; h = hmap(w.xz); n = hn(h); float s = sunMap(w + vec3(0.0, 0.12, 0.0)).x * bodyShadow(w + n * 0.02, uSunDir); L = waterBounce(w, n, d, h.w, s, 3.0);
        vec3 H = normalize(uSunDir - d); float nh = max(dot(n, H), 0.0), e = nh * nh * (0.03 - 1.0) + 1.0, F = 0.02 + 0.98 * pow(1.0 - sat(dot(H, uSunDir)), 5.0); L += (1.0 - h.w) * uSunCol * s * F * min(0.03 / (PI * e * e), 6.0) * 0.25 / max(0.25, -d.y); }
      else if (d.y < 0.0) L = waterBounce(P + d * 6.0, vec3(0, 1, 0), d, 0.0, 1.0, 3.0); else L = textureLod(tEnv, d, 3.0).rgb;
      o = vec4(min(L, vec3(40.0)), 1.0); }`, A);
    // 3. boil each probe's rays down to an average and a direction, and blend with the frames before
    this.pSum = new Pass(grid + `uniform sampler2D tRad, tOld; uniform float uMix; out vec4 o; void main() { ivec2 px = ivec2(gl_FragCoord.xy); int ch = px.x / N.x, k = px.y / N.z * (N.x * N.z) + (px.y % N.z) * N.x + px.x % N.x; vec4 s = vec4(0.0); for (int i = 0; i < RAYS; i++) { float L = texelFetch(tRad, ivec2(i, k), 0)[ch]; s += L * vec4(1.0, 3.0 * dir(i)); } s /= float(RAYS); o = mix(texelFetch(tOld, px, 0), s, uMix); }`, A);
    this.q1 = new THREE.Quaternion(); this.m4 = new THREE.Matrix4(); this.seed = 1;
  }
  rnd() { this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0; return this.seed / 4294967296; }
  update(focus, H, jumped) {
    const U = this.uniforms, A = this.A, r = this.r, N = U.uGN.value; if (jumped) this.seed = 1; r.setClearColor(0, 0);
    this.pSun.render(r, this.sm); if (this.off.gi) return; const k = Math.max(0.7, Math.min(1.5, 0.5 + H * 0.32)) * 11 / (N.x - 1); U.uGS.value.set(0.80 * k, 2.9 / (N.y - 1) * Math.max(1, k * 0.8), 0.80 * k); U.uGO.value.set(focus.x - (N.x - 1) / 2 * U.uGS.value.x, focus.y - 1.0, focus.z - (N.z - 1) / 2 * U.uGS.value.z);
    // the grid rides along with the surfer, so its memory of earlier frames stays valid while the wave runs
    const n = jumped ? 14 : 1; for (let i = 0; i < n; i++) {
      const a = this.rnd(), b = this.rnd() * 2 * Math.PI, c = this.rnd() * 2 * Math.PI, s = Math.sqrt(1 - a), t = Math.sqrt(a); this.q1.set(s * Math.sin(b), s * Math.cos(b), t * Math.sin(c), t * Math.cos(c)); A.uRot.value.setFromMatrix4(this.m4.makeRotationFromQuaternion(this.q1));
      A.uMix.value = jumped ? 1 / (i + 1) > 0.12 && i < 3 ? (i ? 0.6 : 1) : 0.2 : 0.07; U.tGI.value = this.gi.a.texture; if (jumped && !i) U.uGI.value = 0; this.pRay.render(r, this.rad); U.uGI.value = 1; A.tOld.value = this.gi.a.texture; U.tGI.value = null; this.pSum.render(r, this.gi.b); this.gi.swap(); U.tGI.value = this.gi.a.texture; }
  }
  dispose() { this.sm.dispose(); this.gi.dispose(); this.rad.dispose(); [this.pSun, this.pRay, this.pSum].forEach(p => p.dispose()); }
}

/* ---------- light in the air ---------- */
// Every view ray is walked through the haze and spray in front of it. At each step: how thick the mist is there, whether the sun
// reaches that spot past the wave and the surfer (and the clouds), and how much light gets scattered toward the eye.
export class Air {
  constructor(renderer, water, sky, rig, noise, q) {
    this.r = renderer; this.div = q.airDiv; const U = this.U = Object.assign({ tD: { value: null }, uIVP: { value: new THREE.Matrix4() }, uCam: water.uniforms.uCam, tN3: { value: noise.n3.texture }, uH: water.uniforms.uH, uTime: water.uniforms.uTime, uWind: { value: new THREE.Vector3() }, uMist: { value: 1 }, tA: { value: null }, uPx: { value: new THREE.Vector2() }, uNF: { value: new THREE.Vector2() } }, water.field, sky.uniforms, rig.body);
    this.march = new Pass(LIGHT_GLSL + BODY_GLSL + FIELD_GLSL + `uniform highp sampler2D tD; uniform sampler3D tN3; uniform mat4 uIVP; uniform vec3 uCam, uWind; uniform float uH, uTime, uMist; out vec4 o;
      const int BAYER[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
      void main() { ivec2 px = ivec2(gl_FragCoord.xy); float z = texelFetch(tD, min(px * ${q.airDiv} + ${q.airDiv >> 1}, textureSize(tD, 0) - 1), 0).r; vec4 w = uIVP * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0); vec3 rd = w.xyz / w.w - uCam; float far = length(rd); rd /= far; { vec3 bn, bc; float tb = traceBody(uCam + rd * 0.4, rd, bn, bc); if (tb > 0.0) far = min(far, tb + 0.4); } // stop at the water or the surfer
        float M = 46.0, tm = min(far, M), j = (float(BAYER[(px.y & 3) * 4 + (px.x & 3)]) + 0.5) / 16.0, c = dot(rd, uSunDir), ph = 0.70 * hg(c, 0.74) + 0.30 * hg(c, 0.05), T = 1.0, pt = 0.0; vec3 L = vec3(0.0), amb = uSH[0]; const float S = ${q.airSteps}.0;
        float base = 0.0007 + 5.0 * uHaze; vec3 ax = cross(rd, uSunDir); bool body = abs(dot(ax, uBound.xyz - uCam)) < uBound.w * max(length(ax), 1e-3); // can this ray cross the surfer's shadow at all?
        for (float i = 0.0; i < S; i++) { float t = tm * pow((i + j) / S, 1.5), t1 = tm * pow((i + 1.0) / S, 1.5), dt = t1 - pt; pt = t1; vec3 p = uCam + rd * t; vec4 h = hmap(p.xz); vec2 s = sunMap(p); float up = max(0.0, p.y - max(h.x, -1.0)), d = base * exp(-max(p.y, 0.0) / 6.0);
          if (s.y > 0.01) { vec3 q = texture(tN3, (p - uWind * uTime * 0.7) / 2.2).rgb; float n = q.g * 0.7 + q.b * 0.45; d += uMist * s.y * (0.15 * exp(-up / (0.34 * uH + 0.05)) + 0.030 * exp(-up / (0.95 * uH + 0.2))) * smoothstep(0.32, 0.85, n + 0.12 * s.y); }
          float sh = s.x; if (body && sh > 0.01 && dot(p - uBound.xyz, uSunDir) < 0.5 && distance(p, uBound.xyz) < 7.0) sh *= bodyShadow(p, uSunDir); float tr = exp(-d * dt); L += T * (1.0 - tr) * (uSunCol * ph * sh + amb); T *= tr; }
        o = vec4(L, T); }`, U);
    // four soft taps cover exactly the 4 x 4 pattern of start points used above, so the grain cancels out; a depth check keeps mist from leaking over edges
    this.blur = new Pass(`uniform sampler2D tA; uniform highp sampler2D tD; uniform vec2 uPx, uNF; out vec4 o; float lin(vec2 u) { float z = textureLod(tD, u, 0.0).r; return min(46.0, uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x))); }
      void main() { float d0 = lin(vUv), w = 0.0; vec4 s = vec4(0.0); for (int i = 0; i < 4; i++) { vec2 u = vUv + (vec2(i & 1, i >> 1) * 2.0 - 1.0) * uPx; float k = exp(-abs(lin(u) - d0) / (0.10 * d0 + 0.05)) + 1e-3; s += texture(tA, u) * k; w += k; } o = s / w; }`, U);
  }
  size(w, h) { this.free(); const a = Math.max(2, Math.ceil(w / this.div)), b = Math.max(2, Math.ceil(h / this.div)); this.a = rt(a, b); this.b = rt(a, b); this.U.uPx.value.set(1 / a, 1 / b); }
  render(cam, depth, wind) { const U = this.U; U.tD.value = depth; U.uIVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert(); U.uWind.value.copy(wind); U.uNF.value.set(cam.near, cam.far); this.march.render(this.r, this.a); U.tA.value = this.a.texture; this.blur.render(this.r, this.b); U.tD.value = null; return this.b.texture; }
  free() { if (this.a) { this.a.dispose(); this.b.dispose(); } }
  dispose() { this.free(); this.march.dispose(); this.blur.dispose(); }
}
