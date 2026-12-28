// Final picture: light scattered by haze and spray (from light.js), glow around bright spots, exposure and film-like colour.
import * as THREE from "./vendor/three.min.js";
import { Pass, rt } from "./gfx.js";
export class Post {
  constructor(renderer, noise, q) {
    this.r = renderer; this.q = q; this.levels = 5;
    this.down = new Pass(`uniform sampler2D t, tA; uniform vec2 px; uniform float uFirst; out vec4 o; void main() { vec4 c = texture(t, vUv) * 0.25; for (int i = 0; i < 4; i++) { vec2 d = vec2(i & 1, i >> 1) * 2.0 - 1.0; c += texture(t, vUv + d * px) * 0.125 + texture(t, vUv + d * px * vec2(2.0, 0.0)) * 0.03125 + texture(t, vUv + d * px * vec2(0.0, 2.0)) * 0.03125; } if (uFirst > 0.5) { vec4 A = texture(tA, vUv); c.rgb = min(c.rgb * A.a + A.rgb, vec3(60.0)); } o = c; }`, { t: { value: null }, px: { value: new THREE.Vector2() }, uFirst: { value: 0 }, tA: { value: null } });
    this.up = new Pass(`uniform sampler2D t, tB; uniform vec2 px; out vec4 o; void main() { vec4 c = vec4(0.0); for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) c += texture(t, vUv + vec2(i, j) * px) * float((2 - abs(i)) * (2 - abs(j))) / 16.0; o = mix(texture(tB, vUv), c, 0.58); }`, { t: { value: null }, tB: { value: null }, px: { value: new THREE.Vector2() } });
    this.out = new Pass(`uniform sampler2D t, tB, tA, tRaw; uniform float uExp, uBloom, uT, uFade; uniform vec2 uRes; out vec4 o;
      vec3 agx(vec3 v) { const mat3 M = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104);
        v = M * v; v = clamp(log2(max(v, 1e-10)), -12.47393, 4.026069); v = (v + 12.47393) / 16.5; vec3 x2 = v * v, x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * v + 31.96 * x4 - 6.868 * x2 * v + 0.4298 * x2 + 0.1191 * v - 0.00232; }
      vec3 agxEnd(vec3 v) { const mat3 M = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116); return M * v; }
      void main() { vec4 A = texture(tA, vUv), c0 = texture(t, vUv); if (c0.a < -0.05) { /* the surfer: only the haze in front, not what drifts behind */ ivec2 n = textureSize(tRaw, 0), q = ivec2(vUv * vec2(n)); A.a = 0.0; for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec4 h = texelFetch(tRaw, clamp(q + ivec2(i, j), ivec2(0), n - 1), 0); if (h.a > A.a) A = h; } } vec3 c = c0.rgb * A.a + A.rgb, b = texture(tB, vUv).rgb; c = mix(c, b, uBloom); c *= uExp; vec2 q = vUv - 0.5; c *= 1.0 - dot(q, q) * 0.38;
        c = agx(c); float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = pow(max(c, 0.0), vec3(1.28)) * 1.09; c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.24); c = agxEnd(c); c = sat(c);
        float g = fract(sin(dot(gl_FragCoord.xy + fract(uT) * 91.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5; c += g * 0.012; o = vec4(c * uFade, 1.0); }`,
      { t: { value: null }, tB: { value: null }, tA: { value: null }, tRaw: { value: null }, uExp: { value: 1 }, uBloom: { value: 0.07 }, uT: { value: 0 }, uFade: { value: 1 }, uRes: { value: new THREE.Vector2() } });
    this.none = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); this.none.needsUpdate = true;
  }
  size(w, h) {
    this.free(); this.w = w; this.h = h; this.hdr = rt(w, h, { depthBuffer: true, samples: this.q.msaa }); this.b = []; this.ub = []; let a = w, b = h;
    for (let i = 0; i < this.levels; i++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); this.b.push(rt(a, b)); this.ub.push(rt(a, b)); }
  }
  render(target, exposure, t) {
    let src = this.hdr; const d = this.down.uniforms, u = this.up.uniforms, o = this.out.uniforms; d.tA.value = o.tA.value = this.air || this.none; o.tRaw.value = this.airRaw || this.none;
    for (let i = 0; i < this.levels; i++) { d.t.value = src.texture; d.px.value.set(1 / src.width, 1 / src.height); d.uFirst.value = i ? 0 : 1; this.down.render(this.r, this.b[i]); src = this.b[i]; }
    let low = this.b[this.levels - 1]; for (let i = this.levels - 2; i >= 0; i--) { u.t.value = low.texture; u.tB.value = this.b[i].texture; u.px.value.set(1 / low.width, 1 / low.height); this.up.render(this.r, this.ub[i]); low = this.ub[i]; }
    o.t.value = this.hdr.texture; o.tB.value = low.texture; o.uExp.value = exposure; o.uT.value = t % 10; this.out.render(this.r, target);
  }
  free() { if (this.hdr) { this.hdr.dispose(); this.b.forEach(x => x.dispose()); this.ub.forEach(x => x.dispose()); } }
  dispose() { this.free(); this.none.dispose(); [this.down, this.up, this.out].forEach(p => p.dispose()); }
}
