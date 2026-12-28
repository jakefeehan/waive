// The ride, start to finish: wait, turn, paddle, pop up, ride, kick out.
// The whole path is worked out once, so any moment can be shown instantly when you scrub.
import * as THREE from "./vendor/three.min.js";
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
    this.tTurn = tc - 6.6; this.tPad = tc - 4.9; this.tPop = tc + 0.15; this.tRide = tc + 1.25; this.tKick = tc + 11.2; this.dur = tc + 14.6;
    this.chapters = [["Wait", 0], ["Paddle", this.tTurn], ["Pop up", this.tPop - 0.35], ["Ride", this.tRide], ["Kick out", this.tKick]];
    const n = this.n = Math.ceil((this.dur + 1.5) * HZ) + 2, sp = sea.peel, arr = () => new Float32Array(n);
    // how fast the surfer moves toward the beach: drift, paddle, then the wave takes over
    const pad = 1.55 + 0.25 * (o.board.len - 1.8), vx = t => { const p = pad * sm((t - this.tPad + 0.3) / 1.4) * (1 + 0.25 * sm((t - tc + 2.2) / 1.0)); return lerp(p, c, sm((t - (tc - 1.25)) / 1.55)); };
    // where on the face (1 = top, 0 = bottom) and how far ahead of the whitewater, during the ride
    const R = this.tPop, face = key([[tc, 0.70], [R + 0.6, 0.60], [R + 1.9, 0.17], [R + 3.1, 0.34], [R + 4.3, 0.52], [R + 5.5, 0.32], [R + 6.5, 0.27], [R + 7.8, 0.56], [R + 9.0, 0.31], [R + 10.0, 0.30], [R + 11.2, 0.70], [R + 12.1, 1.0]]);
    const ahead = key([[tc + 1.6, 1.35], [tc + 3, 1.25], [tc + 5, 1.05], [tc + 7, 1.5], [tc + 9.2, 1.15], [tc + 11, 1.9], [tc + 13, 4.4], [tc + 14.6, 5.6]]);
    const along = t => sm((t - (tc - 0.1)) / 1.75); // the surfer picks up speed down the line after catching the wave
    const ze = arr(), xs = arr(); let gap = 0; const iE = Math.min(n - 1, Math.round((tc + 1.65) * HZ));
    for (let i = n - 1; i >= 0; i--) { const t = i / HZ; if (i < iE) gap += sea.vp * (1 - along(t)) / HZ; ze[i] = ahead(t) * H + gap; }
    const over = t => sm((t - (this.tKick + 0.95)) / 2.2) * 3.6 * H;                  // going over the back at the end
    const sAt = i => { const t = i / HZ; return sea.faceX(clamp(face(t), 0, 1), ze[i]) - over(t); }, iC = Math.round(tc * HZ); let g2 = 0; for (let i = n - 1; i >= 0; i--) { const t = i / HZ; if (i >= iC) xs[i] = sAt(i); else { g2 += (c - vx(t)) / HZ; xs[i] = sAt(iC) + g2; } }
    const zeS = blur(blur(ze, 9), 9), xsS = xs; const X = this.x = arr(), Z = this.z = arr(), Y = this.y = arr(), HD = this.hd = arr(), PT = this.pt = arr(), RL = this.rl = arr(), LN = this.ln = arr(), CR = this.cr = arr(), SP = this.sp = arr();
    for (let i = 0; i < n; i++) { const t = i / HZ; Z[i] = sp * (sea.zp0 + sea.vp * (t - tc) + zeS[i]); X[i] = sea.crestX(Z[i], t) + xsS[i]; }
    X.set(blur(blur(X, 11), 9));
    const z0 = Z[Math.round(this.tTurn * HZ)]; for (let i = 0; i < n; i++) if (i / HZ < tc - 0.4) Z[i] = lerp(z0, Z[i], sm((i / HZ - this.tTurn) / 2)); // hold still along the beach while waiting
    // heading: facing out to sea, spinning around, then wherever the board is actually going
    const raw = arr(); let last = 0; for (let i = 0; i < n; i++) { const t = i / HZ, a = Math.max(0, i - 6), b = Math.min(n - 1, i + 6), dx = X[b] - X[a], dz = Z[b] - Z[a], v = Math.hypot(dx, dz) / ((b - a) / HZ); SP[i] = v; let h = v > 0.4 ? Math.atan2(dz, dx) : 0; h *= sm((t - (tc - 1.0)) / 1.6); last = last + wrap(h - last); raw[i] = last; }
    const hs = blur(blur(raw, 10), 8), out = Math.PI * 0.94 * -sp; for (let i = 0; i < n; i++) { const t = i / HZ, tu = sm((t - this.tTurn) / 1.75); HD[i] = lerp(out + 0.10 * Math.sin(t * 0.5) + 0.05 * Math.sin(t * 1.23), hs[i], tu); }
    const L = o.board.len; const pr = arr(), rr = arr();
    for (let i = 0; i < n; i++) { const t = i / HZ, ch = Math.cos(HD[i]), sh = Math.sin(HD[i]), h = (f, r) => sea.height(X[i] + ch * f - sh * r, Z[i] + sh * f + ch * r, t), tail = h(-0.36 * L, 0), mid = h(0, 0), nose = h(0.30 * L, 0), w = 0.22, l = h(0, -w), rt = h(0, w); Y[i] = lerp(mid, (tail + nose) / 2, 0.35); pr[i] = Math.atan2(nose - tail, 0.66 * L); rr[i] = Math.atan2(rt - l, 2 * w); let pen = 0; for (const f of [-0.3, -0.15, 0, 0.15]) pen = Math.max(pen, h(f * L, 0) - Y[i] - f * L * Math.tan(pr[i])); Y[i] += Math.max(0, pen - 0.045); }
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
    if (t < a) p = sit(); else if (t < b) { const u = sm((t - a) / (b - a)); p = blend(sit(), prone(), u); const o = Math.sin(u * Math.PI); p.fR.x -= 0.1 * o; p.fL.x -= 0.1 * o; p.fR.y += 0.08 * o; p.fL.y += 0.08 * o; } else if (t < this.tPop) p = prone(); else if (t < this.tPop + 0.95) p = popUp(prone(), ride(1), (t - this.tPop) / 0.95); else { const e = sm((t - this.tPop - 0.95) / 0.9); p = Pose.ride(ride(lerp(1, this.at(this.cr, t), e))); }
    return goofy ? mirror(p) : p;
  }
  /** where the eyes point, as an angle from the board's nose (radians, positive to the right) */
  look(t) {
    const tc = this.sea.tc, sp = this.sea.peel, h = this.at(this.hd, t); // world angle to look along
    const sea = Math.PI * sp * -1 + 0.38 * Math.sin(t * 0.55) + 0.15 * Math.sin(t * 1.3 + 2), shore = 0, back = -sp * 1.75, line = sp * (1.24 + 0.13 * Math.sin(t * 0.9)); let a = sea;
    const u1 = sm((t - this.tTurn + 0.1) / 2.3); a = lerp(sea, shore, u1); const g = sm((t - (tc - 3.9)) / 0.85) * (1 - sm((t - (tc - 2.7)) / 0.85)); a = lerp(a, back, g * 0.62); a = lerp(a, line, sm((t - (tc - 0.7)) / 1.3)); a = lerp(a, h, sm((t - this.tKick - 0.8) / 1.5)); return wrap(a - h);
  }
  /** water thrown by the board: position, direction and strength */
  wake(t) {
    const sp = this.at(this.sp, t), ride = sm((t - this.tPop + 0.2) / 0.6), ln = Math.abs(this.at(this.ln, t)), L = this.o.board.len, h = this.at(this.hd, t), p = this.spot(t); if (t < this.tPad) return null;
    return { x: p.x - Math.cos(h) * L * 0.36, z: p.z - Math.sin(h) * L * 0.36, vx: Math.cos(h) * sp * 0.4, vz: Math.sin(h) * sp * 0.4, s: clamp(sp / 5, 0, 1.4), push: 0.6 + 2.5 * ln, foam: lerp(0.22, 0.55 + 1.7 * ln, ride) };
  }
}
