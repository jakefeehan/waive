// Ties everything together: builds the scene for the current conditions, runs the movie clock, places the camera, draws each frame.
import * as THREE from "./vendor/three.min.js";
import { makeNoise } from "./gfx.js";
import { Sea, loadWave } from "./sea.js";
import { Sky } from "./sky.js";
import { Water } from "./water.js";
import { Light, Air } from "./light.js";
import { Post } from "./post.js";
import { Rig, sm, lerp, clamp } from "./rig.js";
import { Surfer, loadBody, boardShape } from "./surfer.js";
import { Movie } from "./movie.js";
import { makeShore } from "./shore.js";
import { makeSpray, bornTable } from "./spray.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z), D = Math.PI / 180, FACING = 250, SHOREWARD = 70;
// mesh: across the wave, out to sea, in to shore, along the wave (dense part), along the wave (each side), half-width of the dense part in metres
export const TIERS = {
  high: { sky: 4096, cloudSteps: 44, env: 256, chop: 256, mesh: [280, 150, 150, 440, 64, 18], hm: 512, hmSize: 48, sim: 256, jacobi: 14, rsteps: 17, tsteps: 9, msaa: 4, spray: 26000, noise: 1024, noise3: 96, mp: 1.3, probes: [12, 6, 12], giRays: 64, giSteps: 13, sunMap: 320, sunSteps: 30, airDiv: 3, airSteps: 13 },
  mid: { sky: 3072, cloudSteps: 30, env: 128, chop: 256, mesh: [210, 104, 104, 300, 52, 16], hm: 384, hmSize: 44, sim: 192, jacobi: 9, rsteps: 13, tsteps: 7, msaa: 4, spray: 14000, noise: 1024, noise3: 64, mp: 0.95, probes: [10, 5, 10], giRays: 48, giSteps: 11, sunMap: 192, sunSteps: 24, airDiv: 3, airSteps: 13 },
  low: { sky: 2048, cloudSteps: 20, env: 128, chop: 128, mesh: [150, 72, 70, 210, 44, 15], hm: 256, hmSize: 40, sim: 128, jacobi: 6, rsteps: 8, tsteps: 5, msaa: 0, spray: 7000, noise: 512, noise3: 48, mp: 0.5, probes: [8, 5, 8], giRays: 32, giSteps: 9, sunMap: 128, sunSteps: 18, airDiv: 3, airSteps: 11 },
};
/** height and compass bearing of the sun, in degrees (NOAA's short formulas) */
export function sunAt(ms, lat = 32.8045, lon = -117.264) {
  const d = ms / 86400000 + 2440587.5 - 2451545, g = (357.529 + 0.98560028 * d) * D, q = 280.459 + 0.98564736 * d, L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * D, e = (23.439 - 0.00000036 * d) * D, ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L)), H = (280.46061837 + 360.98564736629 * d + lon) * D - ra, f = lat * D;
  const alt = Math.asin(Math.sin(f) * Math.sin(dec) + Math.cos(f) * Math.cos(dec) * Math.cos(H)), az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(f) - Math.sin(f) * Math.cos(H)); return { alt: alt / D, az: ((az / D) % 360 + 360) % 360 };
}
// in darkness, borrow the light from the nearest morning, when the sun is about 18 degrees up
function lightFor(ms) {
  const s = sunAt(ms); if (s.alt > 2.5) return { sun: s, borrowed: false }; const day = 86400000, start = Math.floor((ms - 8 * 3600e3) / day) * day + 8 * 3600e3; // midnight in San Diego (winter clock is close enough)
  let best = null; for (let m = 5 * 60; m < 13 * 60; m += 5) { const x = sunAt(start + m * 60e3); if (x.alt >= 18) { best = x; break; } } return { sun: best || { alt: 18, az: 118 }, borrowed: true };
}

export class Engine {
  static async create(canvas, o) { const e = new Engine(canvas, o); [e.bodyGeo] = await Promise.all([loadBody(new URL("./surfer.bin", import.meta.url)), loadWave(new URL("./wave.bin", import.meta.url))]); await e.build(); return e; }
  constructor(canvas, o) {
    this.cv = canvas; this.o = Object.assign({ view: "side", heightIn: 70, goofy: false, tier: "high", size: "set" }, o); this.t = 0; this.yaw = 0; this.pitch = 0; this.zoom = 1; this.jump = true; this.off = Object.fromEntries((this.o.off || []).map(k => [k, true])); /* developer switch, ?w3doff=rays,poly,pbr,gi,procedural,clouds,fluid,air: turn single features off to compare */
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: !!this.o.keep }); r.outputColorSpace = THREE.LinearSRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.autoClear = false; r.info.autoReset = false; if (!this.o.debug) r.debug.checkShaderErrors = false;
    if (!r.getContext().getExtension("EXT_color_buffer_float")) throw new Error("This graphics chip can't store the numbers the wave needs");
    this.cam = new THREE.PerspectiveCamera(50, 1.6, 0.06, 14000); this.focus = V(0, 0, 0); this.budget = null;
  }
  async build() {
    const q = this.q = Object.assign({ off: this.off }, TIERS[this.o.tier], this.off.poly ? { mesh: [22, 10, 12, 26, 10, 18] } : {}), pause = () => new Promise(r => setTimeout(r, 0)); this.free(); const r = this.r;
    this.noise = makeNoise(r, q.noise, q.noise3, this.off.procedural); await pause(); this.sky = new Sky(r, this.noise, q); this.sky.uniforms.uPBR.value = this.off.pbr ? 0 : 1; this.sky.cloud.uniforms.uBeams.value = this.off.air ? 0 : 1; this.sea = new Sea({ H: 1.2, T: 12 }, this.off.fluid); this.rig = new Rig();
    this.water = new Water(r, this.sea, this.sky, this.noise, this.rig.body, q); this.surfer = new Surfer(r, this.bodyGeo, this.rig, this.sky, this.noise, this.water.field); this.light = new Light(r, this.water, this.sky, this.rig, this.noise, q, this.off); this.air = new Air(r, this.water, this.sky, this.rig, this.noise, q); this.shore = makeShore(this.sky, this.noise, q); this.spray = makeSpray(this.sea, this.sky, q, this.water.field); this.post = new Post(r, this.noise, q);
    this.scene = new THREE.Scene(); if (this.off.procedural) this.shore.children.slice(1).forEach(m => m.visible = false); this.scene.add(this.sky.mesh, this.shore, this.water.mesh, this.surfer.group, this.spray); if (this.budget == null) this.budget = q.mp; this.w = 0; await pause(); if (this.c) this.setConditions(this.c, true);
  }
  free() { if (!this.scene) return; for (const x of [this.water, this.surfer && { dispose: () => { this.surfer.body.geometry = new THREE.BufferGeometry(); this.surfer.dispose(); } }, this.light, this.air, this.sky, this.post, this.shore.userData]) x.dispose(); this.noise.n2.dispose(); this.noise.n3.dispose(); this.spray.geometry.dispose(); this.spray.material.dispose(); { const b = this.spray.userData.uniforms.tBorn.value; if (b) b.dispose(); } if (this.sea && this.sea.brk) { this.sea.brk.dispose(); this.sea.tex.dispose(); this.sea.top.dispose(); } this.scene = null; }
  /** c: { t, faceFt, setFt, period, dir, windDir, mph, chopM, low, high, waterF } */
  setConditions(c, force) {
    if (this.off.clouds) c = Object.assign({}, c, { low: 0, high: 0 }); if (this.off.procedural) c = Object.assign({}, c, { mph: 0, chopM: 0 });
    const L = lightFor(c.t), key = [L.sun.alt.toFixed(1), L.sun.az.toFixed(0), c.low.toFixed(2), c.high.toFixed(2)].join(); this.c = c; this.borrowed = L.borrowed; const a = (L.sun.az - SHOREWARD) * D, e = L.sun.alt * D, w = (c.windDir + 180 - SHOREWARD) * D, ms = c.mph * 0.447; this.wind = V(Math.cos(w) * ms, 0, Math.sin(w) * ms);
    if (force || key !== this.skyKey) { this.skyKey = key; this.sky.set({ sunDir: V(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)), low: c.low, high: c.high, hazy: clamp(0.22 + 0.35 * c.low, 0, 1), windX: this.wind.x + 1.5, windZ: this.wind.z + 1 }); this.sky.full(); this.sky.updateEnv(this.scene, V(-170, 2.5, 0), this.shore); }
    this.water.chop.set(ms, w, c.chopM); this.spray.userData.uniforms.uWind.value.copy(this.wind); this.spray.userData.uniforms.uOff.value = clamp(-this.wind.x / 9, 0, 0.6); const f = c.waterF == null ? 62 : c.waterF; this.surfer.setSuit(f >= 68 ? 0 : 1, f >= 68 ? 0 : 1); this.recast();
  }
  /** rebuild the wave and the ride after a change of wave size, surfer or board, keeping the same moment of the movie */
  recast() {
    if (!this.c) return; const c = this.c, ft = this.o.size === "set" ? c.setFt : c.faceFt, H = clamp(ft * 0.3048, 0.25, 6), old = this.movie && [this.movie.stage(this.t), this.movie.dur, this.t]; this.sea.set({ H, T: clamp(c.period || 10, 5, 22), info: Object.assign({ facing: FACING }, c.brk, { dir: c.dir, period: c.period, faceFt: ft / 1.2 }) });
    const b = this.o.board; if (this.bk !== [b.key, b.len, b.width].join()) { this.bk = [b.key, b.len, b.width].join(); this.surfer.setBoard(b.key, b.len, b.width); }
    this.movie = new Movie(this.sea, this.surfer.shape, { heightIn: this.o.heightIn, board: b, goofy: this.o.goofy }); this.water.foam.wakeAt = t => this.movie.wake(t); bornTable(this.spray, this.sea, this.movie); this.air.U.uMist.value = this.sea.plan.wall ? 0.45 : 1; /* a whole wall of whitewater would otherwise fog the view */ if (old) { const s = old[0], ch = this.movie.chapters; const a = ch[Math.min(s, ch.length - 1)], b = ch[s + 1]; this.t = clamp(old[2], a[1], (b ? b[1] : this.movie.dur) - 0.05); } this.jump = true;
  }
  set(k, v) { this.o[k] = v; if (["size", "heightIn", "goofy", "board"].includes(k)) this.recast(); if (k === "view") { this.yaw = this.pitch = 0; this.zoom = 1; } }
  seek(t, fast) { this.t = clamp(t, 0, this.movie.dur); this.jump = fast ? "fast" : true; }
  resize(cssW, cssH, dpr) {
    const full = cssW * cssH * dpr * dpr, s = Math.min(1, Math.sqrt(this.budget * 1e6 / full)), w = Math.max(160, Math.round(cssW * dpr * s / 2) * 2), h = Math.max(120, Math.round(cssH * dpr * s / 2) * 2); if (w === this.w && h === this.h) return; this.w = w; this.h = h;
    this.r.setSize(w, h, false); this.post.size(w, h); this.water.size(w, h); this.air.size(w, h); this.cam.aspect = w / h; this.dirty = true;
  }
  camera(t) {
    const m = this.movie, j = this.rig.jw, k = m.k, cam = this.cam, asp = cam.aspect, wide = asp < 1 ? 1.32 : asp < 1.4 ? 1.12 : 1, avg = (a, b, n = 7) => { const s = V(0, 0, 0), p = V(); for (let i = 0; i < n; i++) s.add(m.spot(clamp(t + lerp(a, b, i / (n - 1)), 0, m.dur + 1.2), p)); return s.multiplyScalar(1 / n); }, ride = sm((t - m.tPop) / 1.2), H = this.sea.H, sp = this.sea.peel;
    let eye, yaw, pit, roll = 0, fov; const above = (p, h) => { const y = this.sea.height(p.x, p.z, t) + h, d = p.y - y, k = 0.4; if (d < k) p.y = y + (d < -k ? 0 : (d + k) * (d + k) / (4 * k)); return p; /* eases over the water instead of bumping into it */ };
    if (this.o.view === "eyes") {
      const h = m.heading(t), g = m.look(t); yaw = h + g + this.yaw; const cl = m.close ? sm((t - m.tKick + 0.5) / 0.7) : 0; pit = lerp(lerp(-0.03, -0.37, ride), lerp(0.02, -0.24, sm((t - m.tHit - 0.9) / 1.0)), cl) - 0.09 * sm((t - m.tPad) / 0.8) * (1 - ride) + 0.02 * Math.sin(t * 1.7) * (1 - ride) + this.pitch; const f = V(Math.cos(yaw), 0, Math.sin(yaw)); eye = j.he.clone().addScaledVector(j.top.clone().sub(j.he).normalize(), 0.085 * k).addScaledVector(f, 0.085 * k); roll = m.at(m.ln, t) * 0.22; fov = lerp(64, 72, ride) * (asp < 1 ? 1.2 : 1); above(eye, 0.12);
    } else if (this.o.view === "behind") {
      let s = 0, c = 0; for (let i = 0; i < 11; i++) { const a = m.heading(clamp(t - 1.5 + i * 0.2, 0, m.dur + 1.2)); s += Math.sin(a); c += Math.cos(a); } if (Math.hypot(s, c) < 0.5) { s = 1; c = 0; } const h = lerp(Math.atan2(s, c), sp * 1.90, sm((t - m.tPop + 0.4) / 2.4) * (1 - 0.35 * sm((t - m.tKick) / 2))) + this.yaw, d = lerp(4.3, 4.4 + 0.45 * H, ride) * this.zoom * wide, p = avg(-0.35, 0.25), pp = 0.23 + this.pitch * -1; p.y += lerp(0.62, 0.92, ride) * k; eye = p.clone().add(V(-Math.cos(h) * Math.cos(pp) * d, Math.sin(pp) * d, -Math.sin(h) * Math.cos(pp) * d)); above(eye, 0.42); const v = p.addScaledVector(V(Math.cos(h), 0, Math.sin(h)), 0.8).sub(eye); yaw = Math.atan2(v.z, v.x); pit = Math.atan2(v.y, Math.hypot(v.x, v.z)); fov = 50;
    } else {
      const p = avg(-0.8, 0.8, 9), shut = m.close ? sm((t - m.tKick + 1.5) / 1.7) : 0, a = lerp(lerp(0.42, 0.66, ride), 0.30, shut) * sp + this.yaw; // in a close-out it pulls back and looks down the line, so the whole wall is seen falling
       let d = (lerp(6.4, 8.4, sm((t - m.tPad) / 3.5)) + 1.75 * H) * this.zoom * wide; const pp = 0.115 - this.pitch; p.y = lerp(p.y, 0.35 * H, 0.5) + 0.35; d *= 1 + 0.55 * shut; eye = p.clone().add(V(Math.cos(a) * Math.cos(pp) * d, Math.sin(pp) * d + 0.25, Math.sin(a) * Math.cos(pp) * d)); above(eye, 0.55); p.z -= sp * lerp(lerp(0.2, 1.25, ride) * Math.min(1.6, 0.6 + 0.4 * H), -(1.6 + 1.1 * H) * Math.min(1, asp / 1.5), shut); const v = p.sub(eye); yaw = Math.atan2(v.z, v.x); pit = Math.atan2(v.y, Math.hypot(v.x, v.z)); fov = 40;
    }
    pit = clamp(pit, -1.45, 1.45); cam.fov = fov; cam.near = this.o.view === "eyes" ? 0.05 : 0.15; cam.position.copy(eye); cam.up.set(0, 1, 0); cam.lookAt(eye.x + Math.cos(yaw) * Math.cos(pit), eye.y + Math.sin(pit), eye.z + Math.sin(yaw) * Math.cos(pit)); cam.rotateZ(roll); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
  }
  // is the surfer standing in the shadow of the wave?
  waveShade(p) { const d = this.sky.uniforms.uSunDir.value; let s = 1, r = 0.5; for (let i = 0; i < 9; i++) { const x = p.x + d.x * r, z = p.z + d.z * r, h = this.sea.height(x, z, this.t) - (p.y + d.y * r); s = Math.min(s, 1 - clamp(h / 0.25 + 0.5, 0, 1)); r *= 1.5; } return s; }
  frame(dt) {
    const t = this.t, m = this.movie, r = this.r, j = this.jump; r.info.reset(); const M = m.boardAt(t); this.rig.solve(m.poseAt(t), M, m.k); this.camera(t); const cam = this.cam, p = m.spot(t);
    this.focus.lerpVectors(p, cam.position, this.o.view === "side" ? 0.12 : 0.05); const u = this.water.uniforms; u.uCalmAt.value.set(p.x, p.z, 1.6); this.surfer.update(M, this.rig.jw[this.o.goofy ? "anL" : "anR"], cam.position, this.o.view === "eyes", this.waveShade(this.rig.jw.ch));
    this.water.update(t, dt, this.focus, cam.position, m.wake(t), j); this.light.update(p, this.sea.H, j); this.jump = false; const s = this.spray.userData.uniforms; s.uCam.value.copy(cam.position); s.uPx.value = this.h / (2 * Math.tan(cam.fov * D / 2));
    for (let i = 0; i < 12; i++) { const tb = Math.max(0, t - i * 0.08), sp = m.at(m.sp, tb), h = m.heading(tb), ln = m.at(m.ln, tb), on = sm((tb - m.tPop) / 0.5), w = m.wake(tb), q = m.spot(tb), a = Math.min(1, Math.abs(ln) * 2.1) * on; const side = -Math.sign(ln || 1); s.uWakeP.value[i].set(w ? w.x : q.x, q.y + 0.03, w ? w.z : q.z, w ? clamp(0.10 * on + a, 0, 1) * clamp(sp / 5, 0, 1) : 0); s.uWakeV.value[i].set(Math.cos(h) * sp * 0.45 + -Math.sin(h) * side * (0.6 + 3.6 * a), 0.7 + 3.0 * a, Math.sin(h) * sp * 0.45 + Math.cos(h) * side * (0.6 + 3.6 * a), 0); }
    const S = this.shore.userData.uniforms; S.uCam.value.copy(cam.position); S.uH.value = t; if (dt > 0) this.sky.update(dt, false); this.sky.updateEnv(this.scene, V(cam.position.x, 2.5, cam.position.z), this.shore);
    this.water.prepare(cam); r.setRenderTarget(this.post.hdr); r.setClearColor(0x000000, 1); r.clear(true, true, false); r.render(this.scene, cam); this.post.air = this.off.air ? null : this.air.render(cam, this.water.g.depthTexture, this.wind); this.post.airRaw = this.off.air ? null : this.air.a.texture;
    const end = Math.min(sm(t / 0.35 + 0.25), sm((m.dur - t) / 0.5)); this.post.out.uniforms.uFade.value = this.o.noFade ? 1 : end; this.post.render(null, (0.61 + 0.30 * sm((this.sky.uniforms.uSunDir.value.y - 0.3) / 0.35) * this.sky.sunVis) / this.sky.key, t);
  }
  project(p) { const v = p.clone().project(this.cam); return { x: v.x * 0.5 + 0.5, y: 0.5 - v.y * 0.5, front: v.z < 1 && v.z > -1 }; }
  dispose() { this.free(); this.bodyGeo && this.bodyGeo.dispose(); this.r.dispose(); }
}
export { V as vec };
