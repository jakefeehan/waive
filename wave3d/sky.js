// Sky: the atmosphere from the real sun position, ray marched clouds, and the light they throw on everything else.
import * as THREE from "./vendor/three.min.js";
import { Pass, rt, HEAD } from "./gfx.js";

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const E0 = 12; // sunlight above the atmosphere, in scene units

// Everything that needs the sky or the light includes this.
export const LIGHT_GLSL = /* glsl */`
uniform sampler2D tSkyA, tSkyB; uniform float uSkyMix; uniform vec3 uSunDir, uSunCol, uSH[9]; uniform float uSunVis, uHaze; uniform samplerCube tEnv;
vec2 skyUv(vec3 d) { return vec2(atan(d.z, d.x) / (2.0 * PI) + 0.5, pow(clamp(asin(clamp(d.y, -1.0, 1.0)) / (0.5 * PI), 0.002, 1.0), 1.0 / 1.7)); }
vec4 skyMap(vec3 d, float lod) { vec2 u = skyUv(d); vec4 b = textureLod(tSkyB, u, lod); return uSkyMix >= 1.0 ? b : mix(textureLod(tSkyA, u, lod), b, uSkyMix); }
vec3 irr(vec3 n) { return max(vec3(0.0), uSH[0] + uSH[1] * n.y + uSH[2] * n.z + uSH[3] * n.x + uSH[4] * n.x * n.y + uSH[5] * n.y * n.z + uSH[6] * (3.0 * n.z * n.z - 1.0) + uSH[7] * n.x * n.z + uSH[8] * (n.x * n.x - n.y * n.y)); }
float hg(float c, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * PI * pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5)); }
// distance haze: far things fade toward the colour of the sky low on the horizon behind them
vec3 aerial(vec3 col, vec3 dir, float dist) {
  float k = 1.0 - exp(-dist * uHaze); vec3 d = normalize(vec3(dir.x, 0.035 + max(dir.y, 0.0), dir.z)); return mix(col, skyMap(d, 3.0).rgb, k);
}
uniform float uPBR; // developer switch
// physically based surface for things on land: roughness, metalness and Fresnel (GGX), lit by the sun, the sky, and light coming back up off the ground
vec3 pbrLand(vec3 N, vec3 V, vec3 alb, float rough, float metal, float ao, float sun) {
  vec3 ground = vec3(0.24, 0.20, 0.145) * (irr(vec3(0, 1, 0)) + uSunCol * sat(uSunDir.y) / PI), amb = irr(N) + ground * 0.55 * max(0.0, 0.5 - 0.5 * N.y); float nl = max(dot(N, uSunDir), 0.0);
  if (uPBR < 0.5) return alb * (irr(N) * ao + uSunCol * nl / PI * sun);
  vec3 f0 = mix(vec3(0.04), alb, metal), H = normalize(V + uSunDir); float nv = max(dot(N, V), 0.06), nh = max(dot(N, H), 0.0), a2 = max(rough * rough * rough * rough, 0.0009), d = nh * nh * (a2 - 1.0) + 1.0, k = (rough + 1.0) * (rough + 1.0) / 8.0;
  vec3 F = f0 + (1.0 - f0) * pow(1.0 - sat(dot(V, H)), 5.0), spec = F * min(a2 / (PI * d * d), 200.0) * 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k));
  vec3 R = reflect(-V, N), Fe = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(sat(1.0 - nv), 5.0), e = R.y > 0.0 ? skyMap(normalize(R + vec3(0.0, 0.02, 0.0)), rough * 7.0).rgb : ground; e = mix(ground, e, smoothstep(-0.15, 0.12, R.y));
  return (1.0 - metal) * alb * (amb * ao + uSunCol * nl / PI * sun) * (1.0 - Fe * 0.5) + uSunCol * nl * spec * sun + e * Fe * ao;
}
`;

const ATMOS = /* glsl */`
const float Rg = 6360e3, Rt = 6420e3; const vec3 bR = vec3(5.8e-6, 13.5e-6, 33.1e-6), bO = vec3(0.65e-6, 1.88e-6, 0.085e-6);
uniform float uMie;
vec2 dens(vec3 p) { float h = max(0.0, length(p) - Rg); return vec2(exp(-h / 8000.0), exp(-h / 1200.0)); }
float ozone(vec3 p) { float h = length(p) - Rg; return max(0.0, 1.0 - abs(h - 25000.0) / 15000.0); }
float exitR(vec3 o, vec3 d, float R) { float b = dot(o, d), c = dot(o, o) - R * R; return -b + sqrt(max(0.0, b * b - c)); }
vec3 opt(vec3 o, vec3 d) { float L = exitR(o, d, Rt), dt = L / 8.0; vec3 s = vec3(0.0); for (int i = 0; i < 8; i++) { vec3 p = o + d * dt * (float(i) + 0.5); s += vec3(dens(p), ozone(p)) * dt; } return s; }
vec3 trans(vec3 s) { return exp(-(bR * s.x + uMie * 1.1 * s.y + bO * s.z)); }
vec3 atmosphere(vec3 d, vec3 sun) {
  vec3 o = vec3(0.0, Rg + 20.0, 0.0); d.y = max(d.y, 0.003); d = normalize(d); float L = exitR(o, d, Rt), c = dot(d, sun); vec3 sum = vec3(0.0), od = vec3(0.0); float prev = 0.0;
  float pr = 3.0 / (16.0 * PI) * (1.0 + c * c), g = 0.78, pm = 3.0 / (8.0 * PI) * (1.0 - g * g) * (1.0 + c * c) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * c, 1.5));
  for (int i = 0; i < 28; i++) { float t = L * pow((float(i) + 1.0) / 28.0, 2.6), dt = t - prev; vec3 p = o + d * (prev + 0.5 * dt); prev = t; vec2 e = dens(p); vec3 q = vec3(e, ozone(p)) * dt;
    vec3 T = trans(od + 0.5 * q); od += q; vec3 S = trans(opt(p, sun));
    sum += T * (S * (bR * e.x * pr + uMie * e.y * pm) + S * vec3(0.10, 0.105, 0.11) * (bR * e.x + uMie * e.y) + 0.0018 * bR * e.x) * dt; }
  return sum * ${E0.toFixed(1)};
}
`;

export class Sky {
  constructor(renderer, noise, q) {
    this.r = renderer; this.w = q.sky; this.h = q.sky / 4;
    const mk = () => rt(this.w, this.h, { wrapS: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
    this.maps = [mk(), mk(), mk()]; this.tmp = rt(this.w, this.h, { wrapS: THREE.RepeatWrapping });
    this.tilesX = q.skyTiles || 8; this.tilesY = 4;
    this.env = new THREE.WebGLCubeRenderTarget(q.env, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, colorSpace: THREE.NoColorSpace });
    this.uniforms = {
      tSkyA: { value: this.maps[0].texture }, tSkyB: { value: this.maps[0].texture }, uSkyMix: { value: 1 }, uSunDir: { value: new THREE.Vector3(0.6, 0.4, 0.4).normalize() }, uSunCol: { value: new THREE.Vector3(5, 5, 5) },
      uSH: { value: Array.from({ length: 9 }, () => new THREE.Vector3()) }, uSunVis: { value: 1 }, uHaze: { value: 6e-5 }, tEnv: { value: this.env.texture }, uPBR: { value: 1 },
    };
    this.cloud = new Pass(ATMOS + `
      uniform sampler3D tN3; uniform sampler2D tN2; uniform vec3 uSunDir, uSunC, uAmbT, uAmbB; uniform float uLow, uHigh, uSteps, uJit, uBeams; uniform vec2 uWind; out vec4 o;
      const float B = 750.0; const int BAYER[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
      float hgp(float c, float g) { float g2 = g * g; return (1.0 - g2) / (4.0 * PI * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }
      float thick() { return mix(1250.0, 620.0, smoothstep(0.5, 0.95, uLow)); }
      float cloud(vec3 p, bool fine) {
        float h = (p.y - B) / thick(); if (h < 0.0 || h > 1.0) return 0.0;
        vec3 q = p + vec3(uWind.x, 0.0, uWind.y); float cov = textureLod(tN2, q.xz / 26000.0, 0.0).r, big = texture(tN3, q / 5200.0).r;
        cov = sat(uLow * 1.15 + (cov - 0.5) * 1.5 * (1.0 - 0.75 * smoothstep(0.75, 1.0, uLow)));
        float prof = smoothstep(0.0, 0.12, h) * smoothstep(1.0, 0.45, h), d = big * prof - (1.0 - cov) * 0.92; d = d / max(0.08, cov);
        if (d <= 0.0) return 0.0;
        if (fine) { vec3 w = texture(tN3, q / 1150.0).gba; float er = w.r * 0.55 + w.g * 0.3 + w.b * 0.15; d -= (1.0 - er) * 0.42 * (1.0 - 0.6 * sat(d)); }
        return sat(d * 1.6);
      }
      void main() {
        float az = (vUv.x - 0.5) * 2.0 * PI, el = 0.5 * PI * pow(vUv.y, 1.7); vec3 dir = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az));
        vec3 col = atmosphere(dir, uSunDir); float vis = 1.0, c = dot(dir, uSunDir);
        // high thin cloud
        if (uHigh > 0.01) {
          float t = 8200.0 / max(0.035, dir.y + 0.012); vec2 p = dir.xz * t + uWind * 2.2; p = mat2(0.86, -0.5, 0.5, 0.86) * p; vec2 w = (textureLod(tN2, p / 90000.0, 3.0).rr - 0.5) * vec2(9000.0, 3500.0);
          float a = texture(tN2, (p + w) / vec2(90000.0, 21000.0)).r, b = texture(tN2, (p + w * 1.4) / vec2(30000.0, 5200.0)).r, e = texture(tN2, (p + w) / vec2(9000.0, 3100.0)).r;
          float d = smoothstep(0.62 - 0.42 * uHigh, 1.02 - 0.32 * uHigh, a * 0.55 + b * 0.33 + e * 0.2); d *= smoothstep(0.0, 0.10, dir.y) * (0.35 + 0.65 * uHigh);
          vec3 lit = uSunC * (0.75 * hgp(c, 0.65) + 0.10) + uAmbT * 0.32; float al = 1.0 - exp(-d * 1.25); col = mix(col, lit, al * 0.8); vis *= 1.0 - 0.72 * al;
        }
        if (uLow > 0.02 && dir.y > 0.012) {
          float R = 6360e3, sy = dir.y; // distance to the cloud layer on a curved Earth
          float t0 = -R * sy + sqrt(R * R * sy * sy + 2.0 * R * B), t1 = -R * sy + sqrt(R * R * sy * sy + 2.0 * R * (B + thick()));
          float n = uSteps, dt = min((t1 - t0) / n, 260.0), t = t0 + dt * (float(BAYER[(int(gl_FragCoord.y) & 3) * 4 + (int(gl_FragCoord.x) & 3)]) + 0.5) / 16.0, T = 1.0, dist = 0.0, wsum = 0.0; vec3 S = vec3(0.0);
          float ph = mix(hgp(c, 0.72), hgp(c, -0.18), 0.42);
          for (float i = 0.0; i < n; i++) { if (t > 60000.0) break;
            vec3 p = dir * t; p.y += dot(p.xz, p.xz) / (2.0 * R); float d = cloud(p, true);
            if (d > 0.002) {
              float od = 0.0, s = 38.0; vec3 q = p; for (int k = 0; k < 6; k++) { q += uSunDir * s; od += cloud(q, k < 3) * s; s *= 1.7; }
              float ext = d * 0.036, a = exp(-od * 0.030), ms = 0.42 * exp(-od * 0.0065) , h = sat((p.y - B) / thick());
              vec3 L = uSunC * (a * ph * 1.0 + ms * 0.30) * (1.0 - 0.6 * exp(-ext * 90.0)) * 1.5 + mix(uAmbB, uAmbT, 0.25 + 0.75 * h) * 0.30;
              float tr = exp(-ext * dt); S += T * L * (1.0 - tr); wsum += T * (1.0 - tr); dist += T * (1.0 - tr) * t; T *= tr; if (T < 0.01) break;
            }
            t += dt; }
          // sunbeams: walk through the haze under the clouds and check, spot by spot, whether a cloud stands between it and the sun
          if (uBeams > 0.5 && uLow < 0.97) { float g = 0.72, pm = 3.0 / (8.0 * PI) * (1.0 - g * g) * (1.0 + c * c) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * c, 1.5)), tn = min(t0, 24000.0), lit = 0.0, all = 0.0, rp = 0.75 * thick() / max(uSunDir.y, 0.06), jit = float(BAYER[(int(gl_FragCoord.y) & 3) * 4 + (int(gl_FragCoord.x) & 3)]) / 16.0;
            for (int i = 0; i < 20; i++) { float a = tn * (float(i) + jit) / 20.0; vec3 p = dir * a; p.y += dot(p.xz, p.xz) / (2.0 * R); float up = (B + thick() * 0.10 - p.y) / max(uSunDir.y, 0.06); if (up <= 0.0) break; float w = exp(-p.y / 700.0) * exp(-a / 15000.0), od = cloud(p + uSunDir * up, false) + cloud(p + uSunDir * (up + rp * 0.3), false) + cloud(p + uSunDir * (up + rp * 0.6), false); lit += w * exp(-od * 4.0); all += w; }
            col *= clamp(1.0 + 0.85 * sat(pm * 1.6) * (lit / max(all, 1e-4) - (1.0 - 0.95 * smoothstep(0.0, 0.8, uLow))) * smoothstep(0.0, 0.10, dir.y), 0.66, 1.45); }
          float fade = exp(-(wsum > 0.0 ? dist / wsum : 0.0) / 21000.0); // far clouds melt into the haze
          col = mix(col, col * T + S, fade); vis *= mix(1.0, T, fade);
        }
        o = vec4(col, vis);
      }`, { tN3: { value: noise.n3.texture }, tN2: { value: noise.n2.texture }, uSunDir: this.uniforms.uSunDir, uSunC: { value: new THREE.Vector3() }, uAmbT: { value: new THREE.Vector3() }, uAmbB: { value: new THREE.Vector3() }, uLow: { value: 0 }, uHigh: { value: 0 }, uSteps: { value: q.cloudSteps }, uJit: { value: 0 }, uBeams: { value: 1 }, uWind: { value: new THREE.Vector2() }, uMie: { value: 5e-6 } });
    this.copy = new Pass(`uniform sampler2D t; out vec4 o; void main() { vec2 px = 1.0 / vec2(textureSize(t, 0)); o = 0.25 * (texture(t, vUv + vec2(-0.5, -0.5) * px) + texture(t, vUv + vec2(1.5, -0.5) * px) + texture(t, vUv + vec2(-0.5, 1.5) * px) + texture(t, vUv + vec2(1.5, 1.5) * px)); }`, { t: { value: this.tmp.texture } });
    this.small = rt(48, 24, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.down = new Pass(`uniform sampler2D t; out vec4 o; void main() { vec4 s = vec4(0.0); for (int j = 0; j < 6; j++) for (int i = 0; i < 6; i++) { vec2 u = vUv + (vec2(i, j) / 6.0 - 0.4167) / vec2(48.0, 24.0); s += textureLod(t, vec2(u.x, pow(max(u.y, 0.0), 1.0 / 1.7)), 3.0); } o = s / 36.0; }`, { t: { value: null } });
    this.buf = new Float32Array(48 * 24 * 4); this.tile = 0; this.cur = 0; this.mix = 1; this.wind = new THREE.Vector2();
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 1, 3, -1, 1, -1, 3, 1]), 3));
    this.mesh = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: Object.assign({ uDisc: { value: 1 } }, this.uniforms), depthWrite: false, depthTest: true,
      vertexShader: HEAD + `in vec3 position; uniform mat4 projectionMatrix, viewMatrix; out vec3 vD; void main() { mat4 ip = inverse(projectionMatrix); vec4 v = ip * vec4(position.xy, 1.0, 1.0); vD = transpose(mat3(viewMatrix)) * (v.xyz / v.w); gl_Position = vec4(position.xy, 1.0, 1.0); }`,
      fragmentShader: HEAD + LIGHT_GLSL + `in vec3 vD; uniform float uDisc; out vec4 o; void main() { vec3 d = normalize(vD); vec4 s = skyMap(d, 0.0); float c = dot(d, uSunDir), a = smoothstep(cos(0.0066), cos(0.0044), c);
        o = vec4(s.rgb + uDisc * uSunCol * a * s.a * s.a * 900.0, 1.0); }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -10;
  }
  /** sunDir: direction to the sun. low/high: cloud cover 0..1. hazy: 0 clear .. 1 thick marine layer */
  set({ sunDir, low, high, hazy, windX, windZ }) {
    const u = this.uniforms, c = this.cloud.uniforms; u.uSunDir.value.copy(sunDir).normalize(); c.uLow.value = low; c.uHigh.value = high; c.uMie.value = 4e-6 + 9e-6 * hazy; u.uHaze.value = 3.2e-5 + 1.2e-4 * hazy; this.wind.set(-windX * 1.6, -windZ * 1.6);
    // sunlight at the ground: the same loss through the air as the shader
    const y = Math.max(0.01, u.uSunDir.value.y), am = 1 / (y + 0.15 * Math.pow(93.885 - Math.acos(y) * 180 / Math.PI, -1.253)), bR = [5.8e-6, 13.5e-6, 33.1e-6], bO = [0.65e-6, 1.88e-6, 0.085e-6];
    const T = bR.map((b, i) => Math.exp(-(b * 8000 * am + c.uMie.value * 1.1 * 1200 * am + bO[i] * 15000 * Math.min(am, 9))));
    this.sun0 = T.map(v => v * E0); c.uSunC.value.set(...this.sun0);
    c.uAmbT.value.set(0.75, 1.15, 1.9).multiplyScalar(0.45 + 0.8 * y); c.uAmbB.value.set(0.75, 0.92, 1.15).multiplyScalar(0.35 + 0.6 * y);
    this.tile = 0;
  }
  drawTiles(n) {
    const T = this.tilesX * this.tilesY, tw = this.w / this.tilesX, th = this.h / this.tilesY, t = this.tmp; t.scissorTest = true; this.r.autoClear = false;
    while (n-- > 0 && this.tile < T) { t.scissor.set((this.tile % this.tilesX) * tw, Math.floor(this.tile / this.tilesX) * th, tw, th); this.cloud.render(this.r, t); this.tile++; }
    t.scissorTest = false; return this.tile >= T;
  }
  swap(fade) {
    const nxt = (this.cur + 1) % 3, u = this.uniforms; this.copy.render(this.r, this.maps[nxt]); u.tSkyA.value = this.maps[this.cur].texture; u.tSkyB.value = this.maps[nxt].texture; this.cur = nxt; this.mix = fade ? 0 : 1; u.uSkyMix.value = this.mix;
    this.lightFrom(this.maps[nxt]);
  }
  lightFrom(map) {
    this.down.uniforms.t.value = map.texture; this.down.render(this.r, this.small); this.r.readRenderTargetPixels(this.small, 0, 0, 48, 24, this.buf);
    const sh = Array.from({ length: 9 }, () => [0, 0, 0]), b = this.buf, u = this.uniforms, sd = u.uSunDir.value; let W = 0, up = [0, 0, 0];
    const basis = (x, y, z) => [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z, 0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)];
    const add = (x, y, z, c, w) => { const B = basis(x, y, z); for (let i = 0; i < 9; i++) for (let k = 0; k < 3; k++) sh[i][k] += c[k] * B[i] * w; };
    for (let j = 0; j < 24; j++) { const el = (j + 0.5) / 24 * Math.PI / 2, ce = Math.cos(el), y = Math.sin(el), w = ce * (Math.PI / 48) * (Math.PI / 24);
      for (let i = 0; i < 48; i++) { const o = (j * 48 + i) * 4, az = ((i + 0.5) / 48 - 0.5) * 2 * Math.PI, c = [b[o], b[o + 1], b[o + 2]]; add(ce * Math.cos(az), y, ce * Math.sin(az), c, w); for (let k = 0; k < 3; k++) up[k] += c[k] * w * y; W += w; } }
    // light coming back up from the sea: part mirrored sky, part the green of the water. This is the bounce light on the surfer.
    const vis = this.sunVisible(), E = up.map((v, k) => v + this.sun0[k] * vis * sd.y), alb = [0.035, 0.075, 0.085];
    for (let j = 0; j < 12; j++) { const el = -(j + 0.5) / 12 * Math.PI / 2, ce = Math.cos(el), y = Math.sin(el), w = ce * (Math.PI / 24) * (Math.PI / 12), F = 0.02 + 0.98 * Math.pow(1 + y, 5); for (let i = 0; i < 24; i++) { const az = (i + 0.5) / 24 * 2 * Math.PI, c = E.map((v, k) => v / Math.PI * (alb[k] + F * 0.7)); add(ce * Math.cos(az), y, ce * Math.sin(az), c, w); } }
    const A = [3.141593, 2.094395, 2.094395, 2.094395, 0.785398, 0.785398, 0.785398, 0.785398, 0.785398], N = [0.282095, 0.488603, 0.488603, 0.488603, 1.092548, 1.092548, 0.315392, 1.092548, 0.546274];
    sh.forEach((c, i) => u.uSH.value[i].set(...c.map(v => v * A[i] * N[i] / Math.PI)));   // already divided by pi: multiply by albedo to get radiance
    this.sunVis = vis; u.uSunCol.value.set(...this.sun0).multiplyScalar(vis); u.uSunVis.value = vis;
    this.key = (0.2126 * E[0] + 0.7152 * E[1] + 0.0722 * E[2]) / Math.PI; this.envDirty = true;
  }
  // how much direct sun gets through the clouds, averaged over a patch of sky around the sun
  sunVisible() {
    const d = this.uniforms.uSunDir.value, el = Math.asin(d.y) / (Math.PI / 2) * 24, az = (Math.atan2(d.z, d.x) / (2 * Math.PI) + 0.5) * 48; let s = 0, n = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const y = clamp(Math.floor(el) + j, 0, 23), x = ((Math.floor(az) + i) % 48 + 48) % 48; s += this.buf[(y * 48 + x) * 4 + 3]; n++; }
    const lo = clamp((this.cloud.uniforms.uLow.value - 0.72) / 0.26, 0, 1); return clamp(s / n * (1 - 0.985 * lo * lo * (3 - 2 * lo)), 0.004, 1);
  }
  /** draw the whole sky now (used at start and when the hour changes) */
  full() { this.tile = 0; this.drawTiles(1e9); this.swap(false); }
  update(dt, still) {
    const u = this.uniforms; if (this.mix < 1) { this.mix = Math.min(1, this.mix + dt / 2.5); u.uSkyMix.value = this.mix; return; }
    if (still) return; if (this.tile === 0) this.cloud.uniforms.uWind.value.addScaledVector(this.wind, 5);
    if (this.drawTiles(1)) { this.swap(true); this.tile = 0; }
  }
  updateEnv(scene, cam, shore) {
    if (!this.envDirty) return; this.envDirty = false; if (!this.cubeCam) this.cubeCam = new THREE.CubeCamera(1, 9000, this.env); this.cubeCam.position.copy(cam); this.cubeCam.updateMatrixWorld(true);
    const e = this.envScene || (this.envScene = new THREE.Scene()); const par = this.mesh.parent; const sp = shore && shore.parent; e.add(this.mesh); if (shore) e.add(shore); this.mesh.material.uniforms.uDisc.value = 0; this.r.autoClear = true;
    const keep = this.uniforms.tEnv.value; this.uniforms.tEnv.value = null; this.cubeCam.update(this.r, e); this.uniforms.tEnv.value = keep; this.mesh.material.uniforms.uDisc.value = 1; if (par) par.add(this.mesh); if (sp) sp.add(shore); this.r.autoClear = false; this.r.setRenderTarget(null);
  }
  dispose() { this.maps.forEach(m => m.dispose()); this.tmp.dispose(); this.env.dispose(); this.small.dispose(); this.cloud.dispose(); this.copy.dispose(); this.down.dispose(); }
}
