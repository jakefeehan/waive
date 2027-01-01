// The wave itself: its size, speed, shape and how it peels.
// The same maths runs twice: here in JavaScript (to place the surfer) and as GLSL (to draw the water).
//
// World axes, in metres: +X points at the beach, +Y is up, +Z runs along the beach to the south (toward Crystal Pier).
// The shoreline is at X = 0, so the lineup is at negative X.
import * as THREE from "./vendor/three.min.js";
import { planBreak, NB, SPAN } from "./break.js";

export const NU = 512, NP = 101, PMAX = 5, NS = 256;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), lerp = (a, b, t) => a + (b - a) * t;
const softplus = (x, k) => x * k > 30 ? x : Math.log(1 + Math.exp(x * k)) / k, sstep = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

// The breaking wave comes from a real water simulation, run ahead of time (build/wavesim.cpp) and stored in wave.bin:
// a slice of ocean running up a gently sloping reef, from swell to spent whitewater, once on a slope like Tourmaline's
// and once on a steeper one. Each slice of the 3D wave is that simulation at a different moment.
const BU = 256; let SIM = null;
export async function loadWave(url) { try { const r = await fetch(url); if (!r.ok) throw 0; const a = new Int16Array(await r.arrayBuffer()); if (a.length === BU * NP * 10) SIM = a; } catch (e) { SIM = null; } return !!SIM; }
const SK = [1 / 3000, 1 / 12000, 1 / 20000, 1 / 8000, 1 / 8000];
/** returns the outline (x, y, whitewater) and the same moment looked up by distance from the crest (speed across, speed up, whitewater, height) */
function simProfile(plunge) {
  const out = new Float32Array(NU * NP * 4), top = new Float32Array(NS * NP * 4), g = (j, i, c) => { i = clamp(i, 0, BU - 1); const o = (j * BU + i) * 5 + c; return lerp(SIM[o], SIM[BU * NP * 5 + o], plunge) * SK[c]; };
  const rows = []; for (let j = 0; j < NP; j++) { const row = []; for (let i = 0; i < NU; i++) { const q = i / (NU - 1) * (BU - 1), k = Math.min(BU - 2, Math.floor(q)), t = q - k, v = []; for (let c = 0; c < 5; c++) v.push(cr(g(j, k - 1, c), g(j, k, c), g(j, k + 1, c), g(j, k + 2, c), t)); row.push(v); } rows.push(row); }
  // Spent whitewater: one slice of the simulation has ragged edges that would turn into folded sheets when repeated along the wave.
  // Keep its rolling body, averaged over nearby moments and neighbouring points, and let the lumps in water.js add the roughness in all directions.
  const calm = rows.map((row, j) => {
    const k = sstep(2.0, 3.3, j / (NP - 1) * PMAX); if (k <= 0) return row; const R = Math.round(2 + 20 * k), J = Math.round(7 * k), s = Array.from({ length: NU }, () => [0, 0, 0, 0, 0]); let w = 0;
    for (let d = -J; d <= J; d++) { const r = rows[clamp(j + d, 0, NP - 1)], a = 1 - Math.abs(d) / (J + 1); w += a; for (let i = 0; i < NU; i++) for (let c = 0; c < 5; c++) s[i][c] += r[i][c] * a; }
    let o = s.map(v => v.map(x => x / w)); for (let pass = 0; pass < 2; pass++) { const p = o, sum = [0, 0, 0, 0, 0], at = i => p[clamp(i, 0, NU - 1)]; for (let i = -R; i <= R; i++) for (let c = 0; c < 5; c++) sum[c] += at(i)[c]; o = p.map((_, i) => { const v = sum.map(x => x / (2 * R + 1)); for (let c = 0; c < 5; c++) sum[c] += at(i + R + 1)[c] - at(i - R)[c]; return v; }); }
    return row.map((v, i) => v.map((x, c) => lerp(x, o[i][c], k)));
  });
  for (let j = 0; j < NP; j++) {
    const row = calm[j]; for (let i = 0; i < NU; i++) { const v = row[i], o = (j * NU + i) * 4; out[o] = v[0]; out[o + 1] = v[1]; out[o + 2] = clamp(v[2] * sstep(-7, -1.6, v[0]) * sstep(6.5, 4.5, v[0]), 0, 1); }
    for (let i = 0; i < NS; i++) { const s = (i / (NS - 1) - 0.5) * 18; let b = -9, w = null; for (let k = 0; k < NU - 1; k++) { const a = row[k], c = row[k + 1]; if ((a[0] - s) * (c[0] - s) > 0) continue; const t = Math.abs(c[0] - a[0]) < 1e-6 ? 0 : (s - a[0]) / (c[0] - a[0]), y = lerp(a[1], c[1], t); if (y > b) { b = y; w = [2, 3, 4].map(e => lerp(a[e], c[e], t)); } } const o = (j * NS + i) * 4; if (w) { top[o] = w[1]; top[o + 1] = w[2]; top[o + 2] = clamp(w[0], 0, 1); top[o + 3] = b; } }
  }
  return { prof: out, top };
}
// The older hand-drawn shape, kept as a stand-in in case the simulation file can't be loaded (and for comparing the two).
// Cross-sections of the wave at six stages of breaking, in units of the face height.
// Each row: 14 points from behind the wave, over the crest (point 5) and down the face to the flat water in front.
// The trough sits at -0.12 and the crest at 0.88, so trough to crest is exactly one face height.
const STAGES = {
  x: [
    [-9, -6.2, -3.9, -2.1, -0.85, 0, 0.42, 0.92, 1.5, 2.2, 3.05, 4.3, 6.4, 9],
    [-9, -6.2, -3.8, -1.95, -0.7, 0, 0.115, 0.235, 0.41, 0.70, 1.18, 2.05, 4.2, 9],
    [-9, -6.2, -3.8, -1.95, -0.7, 0, 0.20, 0.245, 0.345, 0.60, 1.08, 1.95, 4.2, 9],
    [-9, -6.2, -3.8, -1.95, -0.75, 0, 0.30, 0.52, 0.68, 0.88, 1.22, 1.95, 4.2, 9],
    [-9, -6.2, -3.8, -2.0, -0.85, 0, 0.40, 0.68, 0.90, 1.08, 1.30, 1.95, 4.2, 9],
    [-9, -6.2, -3.8, -2.0, -0.9, 0, 0.42, 0.74, 0.98, 1.16, 1.38, 2.0, 4.2, 9],
  ],
  y: [
    [0, 0.10, 0.31, 0.60, 0.83, 0.88, 0.855, 0.76, 0.58, 0.35, 0.10, -0.08, -0.05, 0],
    [0, 0.09, 0.27, 0.54, 0.80, 0.88, 0.848, 0.745, 0.56, 0.325, 0.085, -0.12, -0.06, 0],
    [0, 0.09, 0.26, 0.53, 0.78, 0.87, 0.80, 0.70, 0.535, 0.30, 0.07, -0.12, -0.06, 0],
    [0, 0.09, 0.25, 0.48, 0.70, 0.80, 0.735, 0.585, 0.42, 0.22, 0.03, -0.10, -0.05, 0],
    [0, 0.08, 0.22, 0.41, 0.57, 0.64, 0.60, 0.485, 0.31, 0.13, 0.0, -0.06, -0.03, 0],
    [0, 0.06, 0.15, 0.26, 0.36, 0.40, 0.375, 0.30, 0.19, 0.07, 0.0, -0.03, -0.02, 0],
  ],
  // how much of the surface is whitewater at each point
  f: [
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0.0, 0.0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0.0, 0.12, 0.62, 0.95, 0.75, 0.22, 0, 0, 0, 0, 0],
    [0, 0, 0.02, 0.14, 0.45, 0.92, 1, 1, 0.98, 0.7, 0.16, 0, 0, 0],
    [0, 0.02, 0.10, 0.30, 0.66, 1, 1, 1, 1, 1, 0.62, 0.05, 0, 0],
    [0, 0.05, 0.15, 0.35, 0.66, 0.95, 1, 1, 1, 0.95, 0.5, 0.05, 0, 0],
  ],
};
// A steep, plunging version of stage 2 and 3, mixed in by the breaker type (surf similarity) number.
const PLUNGE = {
  x2: [-9, -6.2, -3.8, -1.95, -0.7, 0, 0.62, 0.48, 0.30, 0.50, 1.0, 1.95, 4.2, 9], y2: [0, 0.09, 0.27, 0.54, 0.80, 0.88, 0.63, 0.66, 0.44, 0.17, 0.0, -0.12, -0.06, 0],
};
const USEG = [0.04, 0.05, 0.07, 0.08, 0.10, 0.09, 0.09, 0.10, 0.11, 0.11, 0.08, 0.05, 0.03];
const KU = USEG.reduce((a, v) => { a.push(a[a.length - 1] + v); return a; }, [0]);
const KS = KU[KU.length - 1];
/** where a control point sits along the 0..1 profile coordinate */
export const uOf = k => { const i = Math.min(12, Math.floor(k)); return (KU[i] + (k - i) * USEG[i]) / KS; };
const kOf = u => { u *= KS; let i = 0; while (i < 12 && u > KU[i + 1]) i++; return i + clamp((u - KU[i]) / USEG[i], 0, 1); };

const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
// centripetal Catmull-Rom through uneven points, so the curve never kinks or bulges at the lip
function cpt(p, i, t, out) {
  const n = p.length, P = j => p[clamp(j, 0, n - 1)];
  let p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
  if (i === 0) p0 = [2 * p1[0] - p2[0], 2 * p1[1] - p2[1], p1[2]];
  if (i + 2 > n - 1) p3 = [2 * p2[0] - p1[0], 2 * p2[1] - p1[1], p2[2]];
  const d = (a, b) => Math.max(1e-4, Math.pow(Math.hypot(a[0] - b[0], a[1] - b[1]), 0.5));
  const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3), T = lerp(t1, t2, t);
  for (let c = 0; c < 2; c++) {
    const a1 = (t1 - T) / (t1 - t0) * p0[c] + (T - t0) / (t1 - t0) * p1[c], a2 = (t2 - T) / (t2 - t1) * p1[c] + (T - t1) / (t2 - t1) * p2[c], a3 = (t3 - T) / (t3 - t2) * p2[c] + (T - t2) / (t3 - t2) * p3[c];
    const b1 = (t2 - T) / (t2 - t0) * a1 + (T - t0) / (t2 - t0) * a2, b2 = (t3 - T) / (t3 - t1) * a2 + (T - t1) / (t3 - t1) * a3;
    out[c] = (t2 - T) / (t2 - t1) * b1 + (T - t1) / (t2 - t1) * b2;
  }
  out[2] = clamp(lerp(p1[2], p2[2], t * t * (3 - 2 * t)), 0, 1);
}
export function buildProfile(plunge, hand) {
  if (SIM && !hand) return simProfile(plunge); const top = new Float32Array(NS * NP * 4);
  const out = new Float32Array(NU * NP * 4), v = [0, 0, 0];
  const at = (key, s, i) => {
    const base = STAGES[key][clamp(s, 0, 5)][i];
    if (clamp(s, 0, 5) === 2 && key !== "f") return lerp(base, (key === "x" ? PLUNGE.x2 : PLUNGE.y2)[i], plunge);
    return base;
  };
  for (let j = 0; j < NP; j++) {
    const ph = j / (NP - 1) * PMAX, s = Math.min(4, Math.floor(ph)), t = ph - s, pts = [];
    for (let i = 0; i < 14; i++) {
      const m = key => s === 0 ? lerp(at(key, 0, i), at(key, 1, i), t) * (1 - t) + t * cr(2 * at(key, 0, i) - at(key, 1, i), at(key, 0, i), at(key, 1, i), at(key, 2, i), t) : cr(at(key, s - 1, i), at(key, s, i), at(key, s + 1, i), at(key, s + 2, i), t);
      pts.push([m("x"), m("y"), clamp(m("f"), 0, 1)]);
    }
    for (let i = 0; i < NU; i++) {
      const k = kOf(i / (NU - 1)), a = Math.min(12, Math.floor(k)); cpt(pts, a, k - a, v);
      const o = (j * NU + i) * 4; out[o] = v[0]; out[o + 1] = v[1]; out[o + 2] = v[2]; out[o + 3] = 0;
      const n = Math.round((v[0] / 18 + 0.5) * (NS - 1)); if (n >= 0 && n < NS) { const q = (j * NS + n) * 4; top[q] = 0.62 * sstep(0.2, 0.8, v[2]); top[q + 2] = v[2]; top[q + 3] = v[1]; }
    }
  }
  return { prof: out, top };
}


export class Sea {
  /** cond: H face height (m), T period (s), info: what break.js needs to work out how the wave breaks */
  constructor(cond, hand) {
    this.hand = !!hand; // true: use the hand-drawn shape instead of the simulated one
    this.uniforms = {
      uT: { value: 0 }, uH: { value: 1 }, uC: { value: 5 }, uVp: { value: 4 }, uTc: { value: 14 }, uPeel: { value: 1 }, uLam: { value: 60 }, uX0: { value: -190 }, uBed: { value: 2 }, uSweep: { value: 1 }, uCrumb: { value: 0 }, uBgT: { value: 8 }, tBreak: { value: null },
      tProf: { value: null }, tTop: { value: null }, uPlunge: { value: 0 },
    };
    this.set(cond);
  }
  set({ H, T, info }) {
    const g = 9.81;
    this.H = H; this.T = T;
    this.depth = Math.max(0.35, H / 0.78);                      // waves break when the water is about 1.3 face heights deep
    this.c = 1.2 * Math.sqrt(g * this.depth);                   // how fast the wave moves toward the beach
    this.vp = 0.92 * this.c;                                    // only a yardstick: turns "seconds since this spot broke" into wave heights. The real speed of the break comes from break.js
    this.lam = this.c * T * 1.06;
    const L0 = g * T * T / (2 * Math.PI), beta = 0.022;         // reef slope at Tourmaline is gentle, roughly 1 in 45
    this.iribarren = beta / Math.sqrt(H / L0);
    this.breaker = this.iribarren < 0.4 ? "spilling" : "plunging";
    this.tc = clamp(T + 3.5, 13, 17);                           // the moment the surfer catches the wave
    this.x0 = -200; this.bgT = 62 / this.c;                     // the smaller waves before and after this one break closer to the beach
    const p = this.plan = planBreak(info || {}, { H, c: this.c, stand: 1.25 }); this.peel = p.peel; this.sweep = p.sweep; this.crumb = p.crumble;
    this.plunge = clamp((this.iribarren - 0.38) / 0.5 + p.throwing, 0, 0.45); // below about 0.4 the wave spills softly, above it starts to throw a lip. Offshore wind helps the lip, onshore wind spoils it
    if (this.brk) this.brk.dispose(); this.brk = new THREE.DataTexture(p.tb, NB, 1, THREE.RGBAFormat, THREE.FloatType); this.brk.minFilter = this.brk.magFilter = THREE.NearestFilter; this.brk.needsUpdate = true;
    if (!this.prof || this.profPlunge !== this.plunge) {
      const b = buildProfile(this.plunge, this.hand), mk = (d, w) => { const t = new THREE.DataTexture(d, w, NP, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; };
      this.prof = b.prof; this.topData = b.top; this.profPlunge = this.plunge; if (this.tex) { this.tex.dispose(); this.top.dispose(); } this.tex = mk(b.prof, NU); this.top = mk(b.top, NS);
    }
    this.sync();
  }
  sync() {
    const u = this.uniforms;
    u.uH.value = this.H; u.uC.value = this.c; u.uVp.value = this.vp; u.uTc.value = this.tc; u.uPeel.value = this.peel; u.uLam.value = this.lam; u.uX0.value = this.x0; u.uBed.value = this.depth; u.uSweep.value = this.sweep; u.uCrumb.value = this.crumb; u.uBgT.value = this.bgT; u.tBreak.value = this.brk;
    u.tProf.value = this.tex; u.tTop.value = this.top; u.uPlunge.value = this.plunge;
  }
  tab(u, ph, out) {
    const a = this.prof, x = clamp(u, 0, 1) * (NU - 1), y = clamp(ph / PMAX, 0, 1) * (NP - 1), i = Math.min(NU - 2, Math.floor(x)), j = Math.min(NP - 2, Math.floor(y)), fx = x - i, fy = y - j;
    const o = (j * NU + i) * 4, q = o + NU * 4;
    for (let c = 0; c < 3; c++) out[c] = lerp(lerp(a[o + c], a[o + 4 + c], fx), lerp(a[q + c], a[q + 4 + c], fx), fy);
    return out;
  }
  /** when the spot w metres along the ride breaks (seconds after the catch), and how tall the wave stands there */
  brkAt(w, i = 0) { const a = this.plan.tb, x = clamp((w / SPAN + 1) * 0.5 * (NB - 1), 0, NB - 1.001), k = Math.floor(x); return lerp(a[k * 4 + i], a[k * 4 + 4 + i], x - k); }
  /** how long until the spot z breaks, written as a distance at the yardstick speed (positive = still unbroken) */
  zeta(z, t) { return this.vp * (this.brkAt(this.peel * z) - (t - this.tc)); }
  phase(ze) { const e = ze / this.H, b = softplus(-e, 3), a = e + b; return Math.exp(-a / 4.2) + 4 * (1 - Math.exp(-b / 4.3)); }
  amp(ze, t, z) { const e = ze / this.H, a = (e + softplus(-e, 3)) * this.sweep, b = softplus(-e - 9, 1); return this.brkAt(this.peel * z, 1) * (0.62 + 0.38 * Math.exp(-a * a / 160)) * lerp(0.62, 1, sstep(-13, -1.5, t - this.tc)) * (1 - 0.35 * (1 - Math.exp(-b / 14))); }
  wig(z) { return 0.16 * Math.sin(z / (4.3 * this.H) + 1.1) + 0.09 * Math.sin(z / (1.9 * this.H) + 4.0); }
  crestX(z, t) { const e = this.zeta(z, t) / this.H, a = (e + softplus(-e, 3)) * this.sweep; return this.x0 + this.c * (t - this.tc) + this.H * (this.wig(z) * 0.8 - 0.05 * a * a / (1 + 0.05 * a)); }
  /** the other waves: later ones out the back, earlier ones already on their way in. They break the same way, along their own stretch of the table. */
  bg(x, z, t) {
    let y = 0; const H = this.H, base = this.x0 + this.c * (t - this.tc);
    for (let n = -2; n <= 4; n++) {
      if (!n) continue;
      const X = base - n * this.lam + H * (0.9 * Math.sin(z / (9 * H) + n * 2.1) + 1.6 * Math.sin(z / (31 * H) + n * 4.7));
      const am = H * (0.44 + 0.17 * Math.sin(n * 2.7 + 0.6)) * (0.8 + 0.2 * Math.sin(z / (22 * H) + n * 1.7)) * sstep(-8, -45, X), s = (x - X) / H, tau = (base - n * this.lam - this.x0) / this.c - this.bgT - this.brkAt(this.peel * z + 17 * Math.sin(n * 2.4)), br = Math.max(sstep(0, 1.3, tau), sstep(-105, -65, X)), w = s < 0 ? 4.6 : lerp(3.4, 2.0, sstep(-4, 0.6, tau));
      const k = s / w; y += am * (1 - 0.3 * br) * Math.exp(-k * k) - 0.05 * am;
    }
    return y;
  }
  /** water height at a point (x, z). Finds the matching point of the cross-section by bisection. */
  height(x, z, t) {
    const v = this._v || (this._v = [0, 0, 0]), ze = this.zeta(z, t), ph = Math.min(this.phase(ze), 1.75), xc = this.crestX(z, t), s = (x - xc) / this.H, A = this.H * this.amp(ze, t, z), real = this.phase(ze);
    let y = this.bg(x, z, t); const q = sstep(1.35, 1.75, real); // once it has broken, the top of the whitewater is looked up straight from the simulation
    if (q > 0 && s > -9 && s < 9) y += q * A * this.surface(s, real);
    if (q < 1 && s > -9 && s < 9) { let a = 0, b = 1; for (let i = 0; i < 22; i++) { const m = (a + b) / 2; this.tab(m, ph, v); if (v[0] < s) a = m; else b = m; } y += (1 - q) * A * v[1]; }
    return y;
  }
  /** height of the water s wave heights from the crest at a given stage of breaking */
  surface(s, ph) {
    const a = this.topData, x = clamp(s / 18 + 0.5, 0, 1) * (NS - 1), y = clamp(ph / PMAX, 0, 1) * (NP - 1), i = Math.min(NS - 2, Math.floor(x)), j = Math.min(NP - 2, Math.floor(y)), o = (j * NS + i) * 4 + 3, r = NS * 4;
    return lerp(lerp(a[o], a[o + 4], x - i), lerp(a[o + r], a[o + r + 4], x - i), y - j);
  }
  /** x offset from the crest (m) for a height fraction q on the face: 1 = crest, 0 = trough */
  faceX(q, ze) {
    const v = [0, 0, 0], ph = Math.min(this.phase(ze), 1.75); let hi = 0, lo = 0, yh = -9, yl = 9; for (let i = 0; i <= 90; i++) { const u = 0.34 + 0.0065 * i; this.tab(u, ph, v); if (v[1] > yh && Math.abs(v[0]) < 1.2) { yh = v[1]; hi = u; } } for (let i = 0; i <= 80; i++) { const u = hi + (0.95 - hi) * i / 80; this.tab(u, ph, v); if (v[1] < yl) { yl = v[1]; lo = u; } }
    const want = lerp(yl, yh, q); let a = hi, b = lo; for (let i = 0; i < 24; i++) { const m = (a + b) / 2; this.tab(m, ph, v); if (v[1] > want) a = m; else b = m; } this.tab((a + b) / 2, ph, v); return v[0] * this.H;
  }
}

// The same functions for the graphics chip.
export const SEA_GLSL = /* glsl */`
uniform float uT, uH, uC, uVp, uTc, uPeel, uLam, uX0, uBed, uSweep, uCrumb, uBgT, uPlunge; uniform highp sampler2D tBreak;
uniform highp sampler2D tProf, tTop;
float softplus(float x, float k) { return x * k > 30.0 ? x : log(1.0 + exp(x * k)) / k; }
// when the spot w metres along the ride breaks (x, seconds after the catch), and how tall the wave stands there (y)
vec2 seaBreak(float w) { float x = clamp((w / ${SPAN.toFixed(1)} + 1.0) * 0.5 * ${NB - 1}.0, 0.0, ${NB - 1}.0 - 0.001); int k = int(floor(x)); return mix(texelFetch(tBreak, ivec2(k, 0), 0).xy, texelFetch(tBreak, ivec2(k + 1, 0), 0).xy, x - float(k)); }
float seaZeta(float z, float t) { return uVp * (seaBreak(uPeel * z).x - (t - uTc)); }
float seaPhase(float ze) { float e = ze / uH, b = softplus(-e, 3.0), a = e + b; return exp(-a / 4.2) + 4.0 * (1.0 - exp(-b / 4.3)); }
float seaAmp(float ze, float t, float z) { float e = ze / uH, a = (e + softplus(-e, 3.0)) * uSweep, b = softplus(-e - 9.0, 1.0); return seaBreak(uPeel * z).y * (0.62 + 0.38 * exp(-a * a / 160.0)) * mix(0.62, 1.0, smoothstep(-13.0, -1.5, t - uTc)) * (1.0 - 0.35 * (1.0 - exp(-b / 14.0))); }
float seaWig(float z) { return 0.16 * sin(z / (4.3 * uH) + 1.1) + 0.09 * sin(z / (1.9 * uH) + 4.0); }
float seaCrestX(float z, float t) { float e = seaZeta(z, t) / uH, a = (e + softplus(-e, 3.0)) * uSweep; return uX0 + uC * (t - uTc) + uH * (seaWig(z) * 0.8 - 0.05 * a * a / (1.0 + 0.05 * a)); }
vec3 seaTab(float u, float ph) {
  float x = clamp(u, 0.0, 1.0) * ${NU - 1}.0, y = clamp(ph / ${PMAX}.0, 0.0, 1.0) * ${NP - 1}.0; ivec2 i = ivec2(min(floor(x), ${NU - 2}.0), min(floor(y), ${NP - 2}.0)); vec2 f = vec2(x, y) - vec2(i);
  return mix(mix(texelFetch(tProf, i, 0).xyz, texelFetch(tProf, i + ivec2(1, 0), 0).xyz, f.x), mix(texelFetch(tProf, i + ivec2(0, 1), 0).xyz, texelFetch(tProf, i + ivec2(1, 1), 0).xyz, f.x), f.y);
}
// what the simulated water is doing at the surface, s wave heights from the crest: speed across and up (1 = the wave's own speed), whitewater, height
vec4 seaTop(float s, float ph) {
  float x = clamp(s / 18.0 + 0.5, 0.0, 1.0) * ${NS - 1}.0, y = clamp(ph / ${PMAX}.0, 0.0, 1.0) * ${NP - 1}.0; ivec2 i = ivec2(min(floor(x), ${NS - 2}.0), min(floor(y), ${NP - 2}.0)); vec2 f = vec2(x, y) - vec2(i);
  return mix(mix(texelFetch(tTop, i, 0), texelFetch(tTop, i + ivec2(1, 0), 0), f.x), mix(texelFetch(tTop, i + ivec2(0, 1), 0), texelFetch(tTop, i + ivec2(1, 1), 0), f.x), f.y);
}
// x: height, y: whitewater amount of the other waves
vec2 seaBg(float x, float z, float t) {
  float y = 0.0, f = 0.0, H = uH, base = uX0 + uC * (t - uTc);
  for (int i = -2; i <= 4; i++) { if (i == 0) continue; float n = float(i);
    float X = base - n * uLam + H * (0.9 * sin(z / (9.0 * H) + n * 2.1) + 1.6 * sin(z / (31.0 * H) + n * 4.7));
    float am = H * (0.44 + 0.17 * sin(n * 2.7 + 0.6)) * (0.8 + 0.2 * sin(z / (22.0 * H) + n * 1.7)) * (1.0 - smoothstep(-45.0, -8.0, X)), s = (x - X) / H;
    float tau = (base - n * uLam - uX0) / uC - uBgT - seaBreak(uPeel * z + 17.0 * sin(n * 2.4)).x, sh = max(smoothstep(0.0, 1.3, tau), smoothstep(-105.0, -65.0, X)), w = s < 0.0 ? 4.6 : mix(3.4, 2.0, smoothstep(-4.0, 0.6, tau)), k = s / w;
    y += am * (1.0 - 0.3 * sh) * exp(-k * k) - 0.05 * am;
    float br = max(smoothstep(0.25, 1.1, tau + 0.25 * sin(z / 3.7 + n * 2.0)), smoothstep(-105.0, -65.0, X + 12.0 * sin(z / 41.0 + n * 3.0) + 6.0 * sin(z / 13.0 + n)));  // broken: when its turn in the table comes, or once it is too close to the beach
    f = max(f, br * smoothstep(-5.5, -0.5, s) * (1.0 - smoothstep(0.9, 1.5, s)) * (1.0 - smoothstep(-6.0, 0.0, X)));
  }
  return vec2(y, f);
}
float seaBed(float x) { return -clamp(-x * uBed / 200.0, -1.2, 14.0); }
`;
