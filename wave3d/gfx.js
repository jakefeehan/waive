// Small helpers for full-screen graphics passes, plus the noise textures everything else is built from.
import * as THREE from "./vendor/three.min.js";

export const HEAD = /* glsl */`precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D; precision highp samplerCube;
#define PI 3.14159265359
#define sat(x) clamp(x, 0.0, 1.0)
`;
const TRI = new THREE.BufferGeometry();
TRI.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
const VS = HEAD + `in vec3 position; out vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const CAM = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

export class Pass {
  constructor(frag, uniforms = {}, opt = {}) {
    this.uniforms = uniforms;
    this.mat = new THREE.RawShaderMaterial(Object.assign({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: HEAD + "in vec2 vUv;\n" + frag, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending }, opt));
    this.mesh = new THREE.Mesh(TRI, this.mat); this.mesh.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.mesh); this.scene.matrixWorldAutoUpdate = false;
  }
  render(r, target, layer) { r.setRenderTarget(target || null, layer || 0); r.render(this.scene, CAM); }
  dispose() { this.mat.dispose(); }
}
export function rt(w, h, o = {}) {
  return new THREE.WebGLRenderTarget(w, h, Object.assign({ type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, depthBuffer: false, stencilBuffer: false, generateMipmaps: false, colorSpace: THREE.NoColorSpace }, o));
}
export class PingPong {
  constructor(w, h, o) { this.a = rt(w, h, o); this.b = rt(w, h, o); }
  swap() { const t = this.a; this.a = this.b; this.b = t; }
  dispose() { this.a.dispose(); this.b.dispose(); }
}

// tileable value, gradient and cell noise
export const TILE_NOISE = /* glsl */`
uvec3 pcg3(uvec3 v) { v = v * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return v; }
vec3 h3(ivec3 p, int per, int seed) { p = ((p % per) + per) % per; return vec3(pcg3(uvec3(p + ivec3(seed * 71, seed * 37, seed * 13)))) / 4294967295.0; }
float gnoise(vec3 p, int per, int seed) {
  ivec3 i = ivec3(floor(p)); vec3 f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); float r[8];
  for (int k = 0; k < 8; k++) { ivec3 o = ivec3(k & 1, (k >> 1) & 1, (k >> 2) & 1); r[k] = dot(normalize(h3(i + o, per, seed) * 2.0 - 1.0 + 1e-4), f - vec3(o)); }
  return mix(mix(mix(r[0], r[1], u.x), mix(r[2], r[3], u.x), u.y), mix(mix(r[4], r[5], u.x), mix(r[6], r[7], u.x), u.y), u.z);
}
vec2 cells(vec3 p, int per, int seed) {
  ivec3 i = ivec3(floor(p)); vec3 f = fract(p); vec2 d = vec2(9.0);
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec3 o = ivec3(x, y, z); vec3 q = vec3(o) + h3(i + o, per, seed) - f; float e = dot(q, q); if (e < d.x) d = vec2(e, d.x); else if (e < d.y) d.y = e; }
  return sqrt(d);
}
vec2 cells2(vec2 p, int per, int seed) {
  ivec2 i = ivec2(floor(p)); vec2 f = fract(p); vec2 d = vec2(9.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { ivec2 o = ivec2(x, y); vec2 q = vec2(o) + h3(ivec3(i + o, 0), per, seed).xy - f; float e = dot(q, q); if (e < d.x) d = vec2(e, d.x); else if (e < d.y) d.y = e; }
  return sqrt(d);
}
float gfbm(vec3 p, int per, int oct, int seed) { float a = 0.5, s = 0.0; for (int i = 0; i < oct; i++) { s += a * gnoise(p, per, seed + i); p *= 2.0; per *= 2; a *= 0.5; } return s; }
`;

/** 2D: r = soft noise, g = lumpy cells, b = foam lace height, a = fine bubbles.  3D: cloud noise. */
export function makeNoise(renderer, size2 = 1024, size3 = 96, flat) {
  const n2 = rt(size2, size2, { type: THREE.UnsignedByteType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8 });
  const p2 = new Pass(TILE_NOISE + `out vec4 o;
    float wall(vec2 p, int per, int seed, float w) { vec2 c = cells2(p, per, seed); return 1.0 - smoothstep(0.0, w, c.y - c.x); }
    void main() {
      vec2 u = vUv; float soft = gfbm(vec3(u * 8.0, 0.5), 8, 6, 1) * 0.9 + 0.5;
      float bill = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { int p = 8 << i; vec2 c = cells2(u * float(p), p, 20 + i); bill += a * (1.0 - c.x); a *= 0.5; }
      vec2 w = vec2(gfbm(vec3(u * 6.0, 1.5), 6, 4, 5), gfbm(vec3(u * 6.0, 2.5), 6, 4, 9)) * 0.16, w2 = vec2(gfbm(vec3(u * 24.0, 1.5), 24, 3, 15), gfbm(vec3(u * 24.0, 2.5), 24, 3, 19)) * 0.03;
      vec2 q = u + w + w2;
      float l = 0.46 * wall(q * 7.0, 7, 31, 0.34) + 0.36 * wall(q * 15.0, 15, 32, 0.36) + 0.26 * wall(q * 34.0, 34, 33, 0.42) + 0.16 * wall(q * 80.0, 80, 34, 0.5);
      l = l * (0.75 + 0.7 * gfbm(vec3(u * 5.0, 7.5), 5, 4, 41)) + 0.16 * gfbm(vec3(u * 60.0, 3.5), 60, 2, 44);
      vec2 b1 = cells2(q * 64.0, 64, 51), b2 = cells2(q * 150.0, 150, 52); float bub = 0.55 * smoothstep(0.62, 0.12, b1.x) + 0.45 * smoothstep(0.62, 0.12, b2.x);
      o = vec4(sat(soft), sat(bill), sat(l), sat(bub));${flat ? " o = vec4(0.5);" : ""}
    }`);
  p2.render(renderer, n2);
  const n3 = new THREE.WebGL3DRenderTarget(size3, size3, size3, { type: THREE.UnsignedByteType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
  n3.texture.wrapS = n3.texture.wrapT = n3.texture.wrapR = THREE.RepeatWrapping;
  const p3 = new Pass(TILE_NOISE + `uniform float uZ; out vec4 o;
    float wf(vec3 p, int per, int s) { return 1.0 - (0.62 * min(1.0, cells(p * float(per), per, s).x) + 0.26 * min(1.0, cells(p * float(per * 2), per * 2, s + 1).x) + 0.12 * min(1.0, cells(p * float(per * 4), per * 4, s + 2).x)); }
    void main() { vec3 p = vec3(vUv, uZ); float w1 = wf(p, 4, 3), w2 = wf(p, 8, 7), w3 = wf(p, 14, 11), n = gfbm(p * 4.0, 4, 5, 60) * 1.1 + 0.5;
      float pw = sat((n - (w1 - 1.0)) / (2.0 - w1) * 1.0); o = vec4(sat(mix(n, pw, 0.75)), w1, w2, w3); }`, { uZ: { value: 0 } });
  for (let i = 0; i < size3; i++) { p3.uniforms.uZ.value = (i + 0.5) / size3; p3.render(renderer, n3, i); }
  renderer.setRenderTarget(null); p2.dispose(); p3.dispose();
  return { n2, n3 };
}
