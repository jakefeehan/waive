// Spray and mist: thousands of droplets thrown off the lip, the whitewater and the board, each following simple physics
// (thrown, slowed by the air, pushed by the wind, pulled down). Position is a pure function of time, so scrubbing works.
import * as THREE from "./vendor/three.min.js";
import { HEAD } from "./gfx.js";
import { SEA_GLSL } from "./sea.js";
import { LIGHT_GLSL } from "./sky.js";
import { FIELD_GLSL } from "./light.js";
// Where drops are born: for each moment of the movie, the stretch of wave that is breaking then, spread out evenly for the drops to pick from.
const BW = 128, BR = 200;
export function bornTable(spray, sea, movie) {
  const d = new Float32Array(BW * BR * 4), T = movie.dur + 1, n = 400, half = 42, H = sea.H, want = (e) => e > 0.9 || e < -15 ? 0 : Math.pow((0.95 - e) / 15.9, -0.41), full = 27 * H; // full: what one steady curl adds up to
  for (let r = 0; r < BR; r++) {
    const t = r / (BR - 1) * T, c = sea.peel * movie.at(movie.z, t), cum = new Float32Array(n + 1), dw = 2 * half / n; for (let i = 0; i < n; i++) { const w = c - half + (i + 0.5) * dw, edge = Math.min(1, (half - Math.abs(w - c)) / 8); cum[i + 1] = cum[i] + want(sea.zeta(sea.peel * w, t) / H) * edge * dw; }
    const sum = cum[n]; let k = 0; for (let i = 0; i < BW; i++) { const v = i / (BW - 1) * sum; while (k < n - 1 && cum[k + 1] < v) k++; const o = (r * BW + i) * 4; d[o] = c - half + (k + Math.min(1, Math.max(0, (v - cum[k]) / Math.max(1e-6, cum[k + 1] - cum[k])))) * dw; d[o + 1] = Math.min(1, sum / full); }
  }
  const U = spray.userData.uniforms; if (U.tBorn.value) U.tBorn.value.dispose(); const t = new THREE.DataTexture(d, BW, BR, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; U.tBorn.value = t; U.uBornT.value = T;
}
export function makeSpray(sea, sky, q, field) {
  const N = q.spray, a = new Float32Array(N * 4); let s = 7; const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; for (let i = 0; i < N * 4; i++) a[i] = r();
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3)); g.setAttribute("aR", new THREE.BufferAttribute(a, 4)); const id = new Float32Array(N); for (let i = 0; i < N; i++) id[i] = i / N; g.setAttribute("aI", new THREE.BufferAttribute(id, 1));
  const U = Object.assign({ uCam: { value: new THREE.Vector3() }, uPx: { value: 800 }, uWind: { value: new THREE.Vector3() }, uWakeP: { value: Array.from({ length: 12 }, () => new THREE.Vector4()) }, uWakeV: { value: Array.from({ length: 12 }, () => new THREE.Vector4()) }, uOff: { value: 0 }, tBorn: { value: null }, uBornT: { value: 30 } }, sea.uniforms, sky.uniforms, field);
  const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: U, transparent: true, depthWrite: false, depthTest: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    vertexShader: HEAD + SEA_GLSL + LIGHT_GLSL + FIELD_GLSL + `in vec3 position; in vec4 aR; in float aI; uniform mat4 projectionMatrix, viewMatrix; uniform vec3 uCam, uWind; uniform float uPx, uOff, uBornT; uniform highp sampler2D tBorn; uniform vec4 uWakeP[12], uWakeV[12]; out vec4 vC; out vec3 vP, vL; out float vS;
      float h1(float n) { return fract(sin(n * 91.345 + 47.853) * 43758.5453); }
      void main() {
        float board = step(aI, 0.16), mist = step(0.86, aR.w) * (1.0 - board), life = mist > 0.5 ? 1.5 + aR.x : 0.55 + 0.75 * aR.x, k = uT / life + aR.y, cyc = floor(k), age = fract(k) * life, tb = uT - age; float s1 = h1(cyc + aR.z * 731.0), s2 = h1(cyc * 1.7 + aR.x * 517.0), s3 = h1(cyc * 2.3 + aR.y * 913.0), s4 = h1(cyc * 3.1 + aR.w * 377.0);
        vec3 p0, v0; float al = 1.0, rad;
        if (board > 0.5) { // off the board: age picks one of the last few board positions
          float f = clamp(age / 0.08, 0.0, 10.99); int i = int(f); vec4 a = mix(uWakeP[i], uWakeP[i + 1], fract(f)), b = mix(uWakeV[i], uWakeV[i + 1], fract(f)); p0 = a.xyz + vec3(s1 - 0.5, 0.0, s2 - 0.5) * 0.25; v0 = b.xyz * (0.35 + 0.9 * s3) + vec3(s1 - 0.5, 0.5 * s4, s2 - 0.5) * (0.6 + 1.6 * a.w); al = step(s3 * 1.05, a.w) * step(age, 0.86); rad = 0.004 + 0.009 * s4 * s4;
        } else {
          float qx = s1 * 127.0 * 0.9999, qi = floor(qx); int row = int(clamp(tb / uBornT, 0.0, 1.0) * 199.0 + 0.5); vec2 ba = texelFetch(tBorn, ivec2(int(qi), row), 0).xy, bb = texelFetch(tBorn, ivec2(int(qi) + 1, row), 0).xy; float z = uPeel * (abs(bb.x - ba.x) > 2.5 ? ba.x : mix(ba.x, bb.x, qx - qi)), e = seaZeta(z, tb) / uH, ph = seaPhase(e * uH), A = seaAmp(e * uH, tb, z), xc = seaCrestX(z, tb); float u = mix(${(0.40).toFixed(2)}, 0.71, s2 * s2 * smoothstep(1.4, 3.0, ph) + 0.10 * s3); vec3 t = seaTab(u, ph); p0 = vec3(xc + uH * t.x, uH * A * t.y + seaBg(xc, z, tb).x + 0.10 * uH * t.z, z); al = step(0.35, t.z + 0.25 * s4) * step(e, 0.95) * step(fract(s3 * 7.13 + s4 * 3.7), ba.y);
          float pow_ = exp(-pow((ph - 2.4) / 1.1, 2.0)) * 0.9 + 0.35, up = (0.5 + 1.5 * s3 * s3) * sqrt(9.81 * uH) * 0.50 * pow_; vec4 sim = seaTop(t.x, ph); v0 = vec3(uC * max(0.35, sim.x * 0.9 + 0.25 * s4), up + uC * 0.5 * max(0.0, sim.y), (s2 - 0.5) * 1.2 * sqrt(uH)); rad = mist > 0.5 ? (0.08 + 0.17 * s4) * (0.6 + 0.4 * uH) : 0.003 + 0.011 * s4 * s4 * s4;
          // feathering: wind blowing off the land lifts spray from the lip and carries it out the back
          if (uOff > 0.05 && s4 < uOff && e > -3.0) { v0 = vec3(uC * 0.55, up * 1.25, 0.0); }
        }
        float kd = mist > 0.5 ? 2.6 : 0.55 + 0.006 / rad * 0.5, g = mist > 0.5 ? 1.2 : 9.81; vec3 vt = uWind * 0.8 + vec3(0.0, -g / kd, 0.0), p = p0 + vt * age + (v0 - vt) * (1.0 - exp(-kd * age)) / kd; float f = age / life; al *= smoothstep(0.0, 0.06, f) * (1.0 - smoothstep(0.55, 1.0, f)); if (mist > 0.5) { rad *= 1.0 + 1.6 * f; al *= 0.030; }
        vec4 v = viewMatrix * vec4(p, 1.0); float px = 2.0 * rad * uPx / max(-v.z, 0.05); if (mist < 0.5) { al *= min(1.0, px * px / 2.2 + 0.05); px = max(px, 1.5); px = min(px, 26.0); al *= smoothstep(0.35, 0.9, -v.z); } else { px = min(px, 420.0); al *= smoothstep(0.7, 2.6, -v.z); }
        vP = p; vS = mist; vC = vec4(1.0, 1.0, 1.0, al); // drops stop where they meet the moving surface; the light reaching each one accounts for the shadow of the wave
        vec4 hw = hmap(p.xz); if (hw.x > -40.0) al *= smoothstep(-0.02 - rad * 2.0 * mist, 0.03, p.y - hw.x); float c = dot(normalize(p - uCam), uSunDir); vL = gi(p, vec3(0, 1, 0)) * 0.95 + uSunCol * (0.16 + (mist > 0.5 ? 0.55 : 0.9) * hg(c, 0.72)) * (0.06 + 0.94 * sunMap(p).x);
        gl_Position = al > 0.002 ? projectionMatrix * v : vec4(0.0, 0.0, 9.0, 1.0); gl_PointSize = px; }`,
    fragmentShader: HEAD + LIGHT_GLSL + `in vec4 vC; in vec3 vP, vL; in float vS; uniform vec3 uCam; out vec4 o; void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard; vec3 rd = normalize(vP - uCam); float a = vC.a * (vS > 0.5 ? (1.0 - r) * (1.0 - r) : 1.0 - r * r);
      o = vec4(aerial(vL, rd, length(vP - uCam)) * a, a); }` });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 10; p.userData.uniforms = U; return p;
}
