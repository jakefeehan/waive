// The ride, start to finish: wait, turn, paddle, pop up, ride, then kick out or get caught by a close-out.
// The whole path is worked out once, so any moment can be shown instantly when you scrub.
import * as THREE from "./vendor/three.min.js";
import { NB, SPAN, topSpeed } from "./break.js";
import { Pose, popUp, blend, mirror, bodyScale, sm, lerp, clamp } from "./rig.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z), HZ = 60;
// piecewise curve through [time, value] points, smooth and without overshoot
const key = pts => t => { if (t <= pts[0][0]) return pts[0][1]; for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1]; if (t <= b[0]) { const z = pts[Math.max(0, i - 1)], e = pts[Math.min(pts.length - 1, i + 2)], w = b[0] - a[0], s = (b[1] - a[1]) / w, sl = (p, q) => (q[1] - p[1]) / Math.max(1e-6, q[0] - p[0]); let m0 = i ? 0.5 * (sl(z, a) + s) : 0, m1 = i < pts.length - 2 ? 0.5 * (s + sl(b, e)) : 0; if (i && sl(z, a) * s <= 0) m0 = 0; if (i < pts.length - 2 && s * sl(b, e) <= 0) m1 = 0; const u = (t - a[0]) / w, u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * a[1] + (u3 - 2 * u2 + u) * w * m0 + (-2 * u3 + 3 * u2) * b[1] + (u3 - u2) * w * m1; } } return pts[pts.length - 1][1]; };
const blur = (a, n) => { const o = new Float32Array(a.length); let s = 0; const N = a.length, g = i => a[clamp(i, 0, N - 1)]; for (let i = -n; i <= n; i++) s += g(i); for (let i = 0; i < N; i++) { o[i] = s / (2 * n + 1); s += g(i + n + 1) - g(i - n); } return o; };
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export class Movie {
  /** o: heightIn, board {key, len, width}, goofy */
  constructor(sea, shape, o) {
    this.sea = sea; this.shape = shape; this.o = o; this.k = bodyScale(o.heightIn); const tc = sea.tc, H = sea.H, c = sea.c;
    const P = sea.plan, wall = P.wall, R = tc + 0.15; this.close = !!wall;
    // A close-out has no kick out: the surfer sees the wall coming down, points the board at the beach and rides the whitewater in on their belly.
    this.tTurn = tc - 6.6; this.tPad = tc - 4.9; this.tPop = R; this.tRide = tc + 1.25; this.tKick = wall ? tc + wall.first - 0.45 : this.tRide + P.ride; this.dur = this.tKick + (wall ? 6.4 : 3.4); const tK = this.tKick;
    this.chapters = [["Wait", 0], ["Paddle", this.tTurn], ["Pop up", this.tPop - 0.35], ["Ride", this.tRide], [wall ? "Close-out" : "Kick out", tK]];
    const n = this.n = Math.ceil((this.dur + 1.5) * HZ) + 2, sp = sea.peel, arr = () => new Float32Array(n);
    // how fast the surfer moves toward the beach: drift, paddle, then the wave takes over
    const pad = 1.55 + 0.25 * (o.board.len - 1.8), vx = t => { const p = pad * sm((t - this.tPad + 0.3) / 1.4) * (1 + 0.25 * sm((t - tc + 2.2) / 1.0)); return lerp(p, c, sm((t - (tc - 1.25)) / 1.55)); };
    // where on the face (1 = top, 0 = bottom) during the ride, and how far ahead of the whitewater
    const pace = clamp(Math.sqrt(H / 1.7), 0.9, 1.45), turns = [[tc, 0.70], ...[[0.6, 0.60], [1.9, 0.17], [3.1, 0.34], [4.3, 0.52], [5.5, 0.32], [6.5, 0.27], [7.8, 0.56], [9.0, 0.31]].map(p => [R + p[0] * pace, p[1]])].filter(p => p[0] < tK - (wall ? 0.2 : 1.5)), face = key(turns.concat(wall ? [[tK + 1.1, 0.06]] : [[tK - 1.05, 0.30], [tK + 0.15, 0.70], [tK + 1.05, 1.0]]));
    const near = [[tc + 1.6, 1.35], [tc + 3, 1.25], [tc + 5, 1.05], [tc + 7, 1.5], [tc + 9.2, 1.15]].filter(p => p[0] < tK - 1), easy = Math.sqrt(Math.min(1, 0.92 / Math.max(0.3, 1 / Math.tan(P.base * Math.PI / 180)) )), ahead = key(near.length ? near.concat(wall ? [[tK, 1.35]] : [[tK - 0.2, 1.9], [tK + 1.8, 4.4], [tK + 3.4, 5.6]]) : [[tc + 1.6, 1.35], [tK, 1.35]]);
    const along = t => sm((t - (tc - 0.1)) / 1.75); // the surfer picks up speed down the line after catching the wave
    // the path along the wave: stay just ahead of the spot that is breaking, and start early for a fast section, because there is a limit to how fast a board goes
    const top = topSpeed(c) * 0.98, drop = arr(), vz = arr(), tb = P.tb, m0 = NB / 2, open = new Float32Array(NB); let lo = 1e9; for (let k = NB - 1; k >= m0; k--) { lo = Math.min(lo, tb[k * 4]); open[k] = lo; }
    const breaksAt = T => { let a = m0, b = NB - 1; while (b - a > 1) { const m = (a + b) >> 1; if (open[m] < T) a = m; else b = m; } const f = clamp((T - open[a]) / Math.max(1e-5, open[b] - open[a]), 0, 1); return ((a + f) / (NB - 1) * 2 - 1) * SPAN; };
    for (let i = 0; i < n; i++) drop[i] = sea.faceX(clamp(face(i / HZ), 0, 1), 1.3 * H); { const d = blur(blur(drop, 11), 9); for (let i = 0; i < n; i++) { const x = c + (d[Math.min(n - 1, i + 4)] - d[Math.max(0, i - 4)]) / 8 * HZ; vz[i] = Math.sqrt(Math.max(0.12 * c * c, top * top - x * x)); } } // speed left for going along the wave after riding it in and dropping down it
    const ws = arr(), iE = Math.round((tc + 1.65) * HZ), iS = wall ? Math.max(iE + 1, Math.round(tK * HZ)) : n - 1;
    for (let i = iE; i <= iS; i++) { const T = i / HZ - tc + ahead(i / HZ) * easy * H / sea.vp; ws[i] = breaksAt(wall ? Math.min(T, wall.first - 0.03) : T); }
    for (let i = iS - 1; i >= iE; i--) ws[i] = Math.min(ws[i + 1], Math.max(ws[i], ws[i + 1] - vz[i] / HZ));
    const v0 = clamp((ws[Math.min(iS, iE + 20)] - ws[iE]) / (Math.min(iS, iE + 20) - iE) * HZ, 0.35 * c, 2 * c), v1 = iS - iE > 12 ? (ws[iS] - ws[iS - 12]) / 12 * HZ : v0;
    for (let i = iE - 1; i >= 0; i--) ws[i] = ws[i + 1] - Math.min(v0, vz[i]) * along((i + 0.5) / HZ) / HZ;
    for (let i = iS + 1; i < n; i++) if (wall) ws[i] = ws[i - 1] + Math.min(v1, vz[i]) * (1 - sm((i / HZ - tK) / 1.15)) / HZ;
    const wsS = blur(blur(ws, 9), 9), X = this.x = arr(), Z = this.z = arr(), Y = this.y = arr(), HD = this.hd = arr(), PT = this.pt = arr(), RL = this.rl = arr(), LN = this.ln = arr(), CR = this.cr = arr(), SP = this.sp = arr(), xs = arr(); for (let i = 0; i < n; i++) Z[i] = sp * wsS[i];
    // the moment the falling wall reaches the surfer, and where the whitewater then carries them: out in front of it, caught, and pushed along in its front edge
    const hit = this.tHit = wall ? tc + sea.brkAt(wsS[Math.min(n - 1, iS + 40)]) : 1e9, caught = wall && key([[tK, 1.5 * H], [hit + 0.35, 1.85 * H], [hit + 1.1, 1.55 * H], [hit + 2.3, 1.05 * H], [hit + 4, 1.12 * H], [hit + 7, 1.25 * H]]);
    const over = t => wall ? 0 : sm((t - (tK + 0.95)) / 2.2) * 3.6 * H;              // going over the back at the end
    const sAt = i => { const t = i / HZ, s = sea.faceX(clamp(face(t), 0, 1), sea.zeta(Z[i], t)) - over(t); return wall ? lerp(s, caught(t), sm((t - tK) / 1.3)) : s; }, iC = Math.round(tc * HZ); let g2 = 0; for (let i = n - 1; i >= 0; i--) { const t = i / HZ; if (i >= iC) xs[i] = sAt(i); else { g2 += (c - vx(t)) / HZ; xs[i] = sAt(iC) + g2; } }
    for (let i = 0; i < n; i++) X[i] = sea.crestX(Z[i], i / HZ) + xs[i]; X.set(blur(blur(X, 11), 9));
    // heading: facing out to sea, spinning around, then wherever the board is actually going
    const raw = arr(); let last = 0; for (let i = 0; i < n; i++) { const t = i / HZ, a = Math.max(0, i - 6), b = Math.min(n - 1, i + 6), dx = X[b] - X[a], dz = Z[b] - Z[a], v = Math.hypot(dx, dz) / ((b - a) / HZ); SP[i] = v; let h = v > 0.4 ? Math.atan2(dz, dx) : 0; h *= sm((t - (tc - 1.0)) / 1.6); last = last + wrap(h - last); raw[i] = last; }
    const hs = blur(blur(raw, 10), 8), out = Math.PI * 0.94 * -sp; for (let i = 0; i < n; i++) { const t = i / HZ, tu = sm((t - this.tTurn) / 1.75); HD[i] = lerp(out + 0.10 * Math.sin(t * 0.5) + 0.05 * Math.sin(t * 1.23), hs[i], tu); }
    const L = o.board.len; const pr = arr(), rr = arr();
    for (let i = 0; i < n; i++) { const t = i / HZ, ch = Math.cos(HD[i]), sh = Math.sin(HD[i]), h = (f, r) => sea.height(X[i] + ch * f - sh * r, Z[i] + sh * f + ch * r, t), tail = h(-0.36 * L, 0), mid = h(0, 0), nose = h(0.30 * L, 0), w = 0.22, l = h(0, -w), rt = h(0, w); Y[i] = lerp(mid, (tail + nose) / 2, 0.35); pr[i] = Math.atan2(nose - tail, 0.66 * L); rr[i] = Math.atan2(rt - l, 2 * w); let pen = 0; for (const f of [-0.3, -0.15, 0, 0.15]) pen = Math.max(pen, h(f * L, 0) - Y[i] - f * L * Math.tan(pr[i])); Y[i] += Math.max(0, pen - 0.045); }
    if (wall) for (let i = 0; i < n; i++) { const u = sm((i / HZ - hit - 1.0) / 1.1), t = i / HZ; if (u > 0) { Y[i] += u * (0.15 * H + 0.05 + 0.03 * H * Math.sin(t * 5.1) + 0.02 * H * Math.sin(t * 8.3 + 1)); pr[i] = lerp(pr[i], clamp(pr[i], -0.16, 0.1) + 0.05 * Math.sin(t * 5.1 + 1.2), u); rr[i] = lerp(rr[i], rr[i] * 0.3 + 0.07 * Math.sin(t * 3.7), u); } } // carried on top of the foam, bouncing
    const ps = blur(pr, 5), rs = blur(rr, 5), ys = blur(Y, 5); for (let i = 0; i < n; i++) { const t = i / HZ, a = Math.max(0, i - 8), b = Math.min(n - 1, i + 8), w = (HD[b] - HD[a]) / ((b - a) / HZ), on = sm((t - this.tPop) / 0.9); LN[i] = clamp(Math.atan(w * SP[i] / 9.81) * 0.85, -0.62, 0.62) * on; PT[i] = ps[i]; RL[i] = rs[i]; Y[i] = ys[i]; }
    this.ln = blur(blur(LN, 8), 6); for (let i = 0; i < n; i++) { const a = Math.max(0, i - 8), b = Math.min(n - 1, i + 8), vy = (Y[b] - Y[a]) / ((b - a) / HZ); CR[i] = clamp(0.30 + Math.abs(this.ln[i]) * 0.8 - vy * 0.14, 0.1, 0.92); } this.cr = blur(blur(CR, 10), 8);
    this.pos = V(); this.M = new THREE.Matrix4(); this.q = new THREE.Quaternion();
  }
  at(a, t) { const x = clamp(t, 0, this.dur + 1.4) * HZ, i = Math.min(this.n - 2, Math.floor(x)); return lerp(a[i], a[i + 1], x - i); }
  /** where the board is, without solving the body: used by the cameras and the foam */
  spot(t, out = V()) { return out.set(this.at(this.x, t), this.at(this.y, t), this.at(this.z, t)); }
  heading(t) { return this.at(this.hd, t); }
  stage(t) { let s = 0; this.chapters.forEach((c, i) => { if (t >= c[1] - 1e-3) s = i; }); return s; }
  boardAt(t) {
    const h = this.at(this.hd, t), sit = 1 - sm((t - (this.tPad - 0.9)) / 0.8), ride = sm((t - this.tPop) / 0.8), ln = this.at(this.ln, t), bob = Math.sin(t * 1.7) * 0.018 + Math.sin(t * 2.9 + 1) * 0.010;
    const pitch = this.at(this.pt, t) + sit * (0.10 + bob) + (1 - ride) * bob * 0.4 + ride * 0.030, roll = this.at(this.rl, t) * lerp(1, 0.92, ride) + sit * Math.sin(t * 1.15) * 0.035;
    // body axes: X nose, Y deck, Z right rail. A positive lean tips the right rail down.
    const q = this.q.setFromAxisAngle(V(0, 1, 0), -h); q.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), pitch)); q.multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -roll + ln * 0.75));
    const p = this.spot(t, this.pos), th = this.shape.th; p.y += lerp(th * 0.52, th * 0.40, ride) - sit * 0.075; this.M.compose(p, q, V(1, 1, 1)); return this.M;
  }
  poseAt(t, gaze) {
    const k = this.k, L = this.o.board.len, W = this.o.board.width, ln = this.at(this.ln, t), goofy = this.o.goofy, m = goofy ? -1 : 1, base = { k, L, W, t, sway: Math.sin(t * 1.15) * -2, wob: Math.sin(t * 2.3) * 0.5 + Math.sin(t * 3.7 + 1) * 0.5 };
    const strokeRate = 0.85 + 0.45 * sm((t - (this.sea.tc - 2.6)) / 1.0), ph = (t - this.tPad) * strokeRate * 0.9, pull = sm((t - this.tPad + 0.2) / 0.6) * (1 - sm((t - (this.tPop - 0.5)) / 0.35));
    let look = (gaze != null ? gaze : this.look(t)) * 180 / Math.PI; look *= m;
    const sit = () => Pose.sit(Object.assign({ look: clamp(look, -75, 75), kick: sm((t - this.tTurn + 0.2) / 0.3) * (1 - sm((t - this.tTurn - 1.6) / 0.4)) }, base)), prone = () => { const p = Pose.prone(Object.assign({ look: clamp(look, -60, 60), stroke: ph, pull }, base)); if (pull < 1) { const h = Pose.push(Object.assign({}, base)); p.hR = h.hR.clone().lerp(p.hR, pull); p.hL = h.hL.clone().lerp(p.hL, pull); } return p; };
    const up = V(0, 1, 0).applyQuaternion(this.q.clone().invert()), acc = V(-Math.sin(this.at(this.hd, t)), 0, Math.cos(this.at(this.hd, t))).applyQuaternion(this.q.clone().invert()); up.addScaledVector(acc, Math.tan(ln) * 0.85); up.z = clamp(up.z, -0.75, 0.75); up.x = clamp(up.x, -0.5, 0.5); up.normalize(); if (goofy) up.z *= -1;
    const ride = cr => Object.assign({ crouch: cr, up, turn: clamp(ln / 0.42, -1, 1) * m, look: clamp(look, -65, 100) }, base); let p; const a = this.tPad - 0.9, b = this.tPad - 0.05;
    if (t < a) p = sit(); else if (t < b) { const u = sm((t - a) / (b - a)); p = blend(sit(), prone(), u); const o = Math.sin(u * Math.PI); p.fR.x -= 0.1 * o; p.fL.x -= 0.1 * o; p.fR.y += 0.08 * o; p.fL.y += 0.08 * o; } else if (t < this.tPop) p = prone(); else if (t < this.tPop + 0.95) p = popUp(prone(), ride(1), (t - this.tPop) / 0.95); else { const e = sm((t - this.tPop - 0.95) / 0.9); p = Pose.ride(ride(lerp(lerp(1, this.at(this.cr, t), e), 1, this.close ? sm((t - this.tHit + 0.5) / 0.6) : 0))); }
    if (this.close && t > this.tHit + 0.1) { const u = (t - this.tHit - 0.1) / 1.15, hold = () => blend(Pose.push(Object.assign({}, base)), Pose.prone(Object.assign({ look: clamp(look, -60, 60), stroke: 0, pull: 0 }, base)), 0.30 + 0.12 * Math.sin(t * 2.1)); p = u < 1 ? popUp(hold(), ride(1), 1 - u) : hold(); } // down to the belly, hands on the rails
    return goofy ? mirror(p) : p;
  }
  /** where the eyes point, as an angle from the board's nose (radians, positive to the right) */
  look(t) {
    const tc = this.sea.tc, sp = this.sea.peel, h = this.at(this.hd, t); // world angle to look along
    const sea = Math.PI * sp * -1 + 0.38 * Math.sin(t * 0.55) + 0.15 * Math.sin(t * 1.3 + 2), shore = 0, back = -sp * 1.75, line = sp * (1.24 + 0.13 * Math.sin(t * 0.9)); let a = sea;
    const u1 = sm((t - this.tTurn + 0.1) / 2.3); a = lerp(sea, shore, u1); const g = sm((t - (tc - 3.9)) / 0.85) * (1 - sm((t - (tc - 2.7)) / 0.85)); a = lerp(a, back, g * 0.62); a = lerp(a, line, sm((t - (tc - 0.7)) / 1.3)); if (this.close) a = lerp(a, sp * 1.62, sm((t - this.tKick + 0.5) / 0.7)); a = this.close ? lerp(a, sp * (0.30 + 0.16 * Math.sin(t * 1.1)), sm((t - this.tHit - 0.75) / 1.1)) : lerp(a, h, sm((t - this.tKick - 0.8) / 1.5)); return wrap(a - h);
  }
  /** water thrown by the board: position, direction and strength */
  wake(t) {
    const sp = this.at(this.sp, t), ride = sm((t - this.tPop + 0.2) / 0.6), ln = Math.abs(this.at(this.ln, t)), L = this.o.board.len, h = this.at(this.hd, t), p = this.spot(t); if (t < this.tPad) return null;
    return { x: p.x - Math.cos(h) * L * 0.36, z: p.z - Math.sin(h) * L * 0.36, vx: Math.cos(h) * sp * 0.4, vz: Math.sin(h) * sp * 0.4, s: clamp(sp / 5, 0, 1.4), push: 0.6 + 2.5 * ln, foam: lerp(0.22, 0.55 + 1.7 * ln, ride) };
  }
}
