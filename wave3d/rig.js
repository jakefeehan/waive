// Moves the surfer: works out where every joint goes for sitting, paddling, popping up and riding.
// Poses are written for a regular-footer in the board's own frame: +X to the nose, +Y up out of the deck, +Z to the right rail.
import * as THREE from "./vendor/three.min.js";
import { J, BONES, TALL, ARM } from "./skeleton.js";

const V = (x, y, z) => new THREE.Vector3(x, y, z), Qz = a => new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), a), Qy = a => new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), a), Qx = a => new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), a);
const D = Math.PI / 180, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), lerp = (a, b, t) => a + (b - a) * t, sm = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
/** body direction: a = degrees the chest is turned from the nose toward the right rail, f = degrees leaning forward, r = degrees tipping to its right */
export const face = (a, f = 0, r = 0) => Qy(-a * D).multiply(Qx(r * D)).multiply(Qz(-f * D));
const v3 = a => V(a[0], a[1], a[2]), R = Object.fromEntries(Object.entries(J).map(([k, a]) => [k, v3(a)]));
const off = (a, b) => R[a].clone().sub(R[b]);
const O = { spine: off("spine", "pelvis"), chest: off("chest", "spine"), neck: off("neck", "chest"), head: off("head", "neck"), sh: off("shoulder", "chest"), hip: off("hip", "pelvis") };
const L1 = R.shoulder.distanceTo(R.elbow), L2 = R.elbow.distanceTo(R.wrist), L3 = R.hip.distanceTo(R.knee), L4 = R.knee.distanceTo(R.ankle);
const basis = (d, ref) => { const y = d.clone().normalize(), x = ref.clone().addScaledVector(y, -ref.dot(y)).normalize(), z = V().crossVectors(x, y); return new THREE.Matrix4().makeBasis(x, y, z); };
const flip = v => V(v.x, v.y, -v.z);
const REST = {}; for (const s of [1, -1]) { const m = v => s > 0 ? v : flip(v); REST[s] = { up: basis(m(R.elbow.clone().sub(R.shoulder)), V(-1, 0, 0)).invert(), fo: basis(m(R.wrist.clone().sub(R.elbow)), V(-1, 0, 0)).invert(), th: basis(m(R.knee.clone().sub(R.hip)), V(1, 0, 0)).invert(), sh: basis(m(R.ankle.clone().sub(R.knee)), V(1, 0, 0)).invert() }; }
const quatFrom = (d, ref, inv) => new THREE.Quaternion().setFromRotationMatrix(basis(d, ref).multiply(inv));

export function mirror(p) { // regular to goofy: swap left and right and flip across the stringer
  const mq = q => new THREE.Quaternion(-q.x, -q.y, q.z, q.w);
  return { pel: flip(p.pel), qp: mq(p.qp), qc: mq(p.qc), qh: mq(p.qh), hR: flip(p.hL), hL: flip(p.hR), eR: flip(p.eL), eL: flip(p.eR), fR: flip(p.fL), fL: flip(p.fR), qfR: mq(p.qfL), qfL: mq(p.qfR), kR: flip(p.kL), kL: flip(p.kR), wR: p.wL && mq(p.wL), wL: p.wR && mq(p.wR) };
}
export function blend(a, b, t) {
  if (t <= 0) return a; if (t >= 1) return b; const o = {};
  for (const k in a) { const x = a[k], y = b[k]; if (!x || !y) { o[k] = t < 0.5 ? x : y; continue; } o[k] = x.isQuaternion ? x.clone().slerp(y, t) : x.clone().lerp(y, t); } return o;
}
/** where the shoulders are for a given body position (used to place the hands) */
export function shoulders(pel, qp, qc, k) {
  const qs = qp.clone().slerp(qc, 0.5), s = pel.clone().addScaledVector(O.spine.clone().applyQuaternion(qp), k), c = s.addScaledVector(O.chest.clone().applyQuaternion(qs), k);
  return { R: c.clone().addScaledVector(O.sh.clone().applyQuaternion(qc), k), L: c.clone().addScaledVector(flip(O.sh).applyQuaternion(qc), k), C: c };
}

export class Rig {
  constructor() {
    this.m = BONES.map(() => new THREE.Matrix4()); this.arr = new Float32Array(16 * BONES.length); this.jw = {};
    this.uniforms = { uBones: { value: this.m } };
    const v4 = () => Array.from({ length: 16 }, () => new THREE.Vector4());
    this.body = { uCapA: { value: v4() }, uCapB: { value: v4() }, uCapC: { value: v4() }, uBound: { value: new THREE.Vector4(0, -99, 0, 0.1) }, uBoardInv: { value: new THREE.Matrix4() }, uBoardHalf: { value: V(1.4, 0.045, 0.28) }, uBoardCol: { value: V(0.72, 0.66, 0.52) } };
  }
  /** p: pose in the board frame, B: board to world matrix, k: body size relative to 1.78 m */
  solve(p, B, k) {
    const J2 = this.jw, set = (i, q, joint, rest) => { const m = this.m[i]; m.makeRotationFromQuaternion(q).scale(V(k, k, k)); const o = rest.clone().applyMatrix4(m); m.setPosition(joint.x - o.x, joint.y - o.y, joint.z - o.z); m.premultiply(B); };
    const qs = p.qp.clone().slerp(p.qc, 0.5), qn = p.qc.clone().slerp(p.qh, 0.55), P = p.pel, sp = P.clone().addScaledVector(O.spine.clone().applyQuaternion(p.qp), k), ch = sp.clone().addScaledVector(O.chest.clone().applyQuaternion(qs), k), ne = ch.clone().addScaledVector(O.neck.clone().applyQuaternion(p.qc), k), he = ne.clone().addScaledVector(O.head.clone().applyQuaternion(qn), k);
    set(0, p.qp, P, R.pelvis); set(1, qs, sp, R.spine); set(2, p.qc, ch, R.chest); set(3, qn, ne, R.neck); set(4, p.qh, he, R.head); const pts = { pel: P, ch, ne, he, top: he.clone().add(V(0.0, 0.115 * k, 0).applyQuaternion(p.qh)) };
    const limb = (a, tgt, pole, l1, l2) => { let d = tgt.clone().sub(a), L = d.length(); const mx = (l1 + l2) * k * 0.998, mn = Math.abs(l1 - l2) * k * 1.1; if (L > mx) { d.multiplyScalar(mx / L); L = mx; } if (L < mn) { d.multiplyScalar(mn / (L || 1)); L = mn; } const u = d.clone().normalize(), A = l1 * k, C = l2 * k, x = (A * A - C * C + L * L) / (2 * L), h = Math.sqrt(Math.max(0, A * A - x * x)), n = pole.clone().addScaledVector(u, -pole.dot(u)); if (n.lengthSq() < 1e-6) n.set(0, 1, 0).addScaledVector(u, -u.y); n.normalize(); return { mid: a.clone().addScaledVector(u, x).addScaledVector(n, h), end: a.clone().add(d), n }; };
    for (const [s, S, a0, l0] of [[1, "R", 5, 11], [-1, "L", 8, 14]]) {
      const m = v => s > 0 ? v.clone() : flip(v), hand = p["h" + S], sh0 = ch.clone().addScaledVector(m(O.sh).applyQuaternion(p.qc), k), rd = hand.clone().sub(sh0), rel = rd.clone().normalize().applyQuaternion(p.qc.clone().invert());
      // the shoulder itself slides up and forward when the arm reaches
      const sh = sh0.addScaledVector(V(0.028 * clamp(rel.x, -0.6, 1), 0.075 * clamp(rel.y + 0.35, 0, 1), -s * 0.035 * clamp(rel.y, 0, 1)).applyQuaternion(p.qc), k), arm = limb(sh, hand, p["e" + S], L1, L2);
      const qu = quatFrom(arm.mid.clone().sub(sh), arm.n, REST[s].up), qf = quatFrom(arm.end.clone().sub(arm.mid), arm.n, REST[s].fo); set(a0, qu, sh, m(R.shoulder)); set(a0 + 1, qf, arm.mid, m(R.elbow)); const qw = p["w" + S] ? p["w" + S] : qf; set(a0 + 2, qw, arm.end, m(R.wrist));
      const hp = P.clone().addScaledVector(m(O.hip).applyQuaternion(p.qp), k), leg = limb(hp, p["f" + S], p["k" + S], L3, L4); set(l0, quatFrom(leg.mid.clone().sub(hp), leg.n, REST[s].th), hp, m(R.hip)); set(l0 + 1, quatFrom(leg.end.clone().sub(leg.mid), leg.n, REST[s].sh), leg.mid, m(R.knee)); set(l0 + 2, p["qf" + S], leg.end, m(R.ankle));
      pts["sh" + S] = sh; pts["el" + S] = arm.mid; pts["wr" + S] = arm.end; pts["fi" + S] = arm.end.clone().addScaledVector(m(v3(ARM)).applyQuaternion(qw), 0.13 * k); pts["hp" + S] = hp; pts["kn" + S] = leg.mid; pts["an" + S] = leg.end; pts["to" + S] = leg.end.clone().addScaledVector(V(0.15, -0.055, 0).applyQuaternion(p["qf" + S]), k);
    }
    for (const n in pts) J2[n] = pts[n].applyMatrix4(B); this.capsules(k); return J2;
  }
  capsules(k) {
    const j = this.jw, A = this.body.uCapA.value, B = this.body.uCapB.value, C = this.body.uCapC.value, col = this.cols; let i = 0; const put = (a, b, r, c) => { A[i].set(a.x, a.y, a.z, r * k); B[i].set(b.x, b.y, b.z, 0); if (a.distanceToSquared(b) < 1e-6) B[i].y += 0.01; C[i].set(c[0], c[1], c[2], 0); i++; };
    const mid = (a, b, t) => a.clone().lerp(b, t); put(j.he, j.top, 0.088, col.hair); put(mid(j.shR, j.ch, 0.35), j.hpR, 0.095, col.suit); put(mid(j.shL, j.ch, 0.35), j.hpL, 0.095, col.suit); put(j.hpR, j.hpL, 0.105, col.suit);
    for (const s of ["R", "L"]) { put(j["sh" + s], j["el" + s], 0.047, col.suit); put(j["el" + s], j["wr" + s], 0.036, col.arm); put(j["wr" + s], j["fi" + s], 0.030, col.skin); put(j["hp" + s], j["kn" + s], 0.075, col.suit); put(j["kn" + s], j["an" + s], 0.047, col.leg); put(j["an" + s], j["to" + s], 0.034, col.skin); }
  }
  cols = { suit: [0.012, 0.03, 0.038], arm: [0.012, 0.03, 0.038], leg: [0.012, 0.03, 0.038], skin: [0.55, 0.30, 0.18], hair: [0.03, 0.018, 0.012] };
}

/* ---------- poses ---------- */
const loop = (pts, u) => { const n = pts.length; u = ((u % 1) + 1) % 1 * n; const i = Math.floor(u), t = u - i, g = j => pts[(i + j + n) % n]; return [0, 1, 2].map(a => { const p0 = g(-1)[a], p1 = g(0)[a], p2 = g(1)[a], p3 = g(2)[a]; return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t); }); };
// one arm's path through a paddling stroke, measured from the shoulder: reach, catch, pull, push, lift out, swing forward
const STROKE = [[0.50, -0.06, 0.05], [0.43, -0.27, 0.07], [0.20, -0.46, 0.09], [-0.10, -0.45, 0.11], [-0.35, -0.24, 0.12], [-0.36, 0.02, 0.17], [-0.05, 0.15, 0.27], [0.32, 0.10, 0.17]];
const LEGS = { kR: V(0, -1, 0.25), kL: V(0, -1, -0.25) };

/** o: k body size, L board length, W board width, look (degrees), stroke phase, etc. */
export const Pose = {
  sit(o) {
    const k = o.k, x = -0.07 * o.L, w = Math.max(o.W / 2 + 0.05, 0.27), pel = V(x, 0.115 * k, 0), breathe = Math.sin(o.t * 1.5) * 1.2, qp = face(0, -6 + breathe * 0.4), qc = face(o.look * 0.30, 13 + breathe, o.sway), qh = face(o.look, 2, 0), eb = Math.sin(o.t * 1.9) * 0.05, ec = Math.sin(o.t * 1.9 + 1.4) * 0.05, e = o.kick || 0, a = o.t * 7;
    const fR = V(x + (0.27 + eb + e * 0.14 * Math.cos(a)) * k, (-0.40 + e * 0.03 * Math.sin(a)) * k, w + (0.05 + e * 0.12 * Math.sin(a)) * k), fL = V(x + (0.24 + ec + e * 0.14 * Math.cos(a + 3)) * k, (-0.40 + e * 0.03 * Math.sin(a + 3)) * k, -w - (0.05 + e * 0.12 * Math.sin(a + 3)) * k);
    return { pel, qp, qc, qh, hR: V(x + 0.335 * k, 0.215 * k, w * 0.72), hL: V(x + 0.325 * k, 0.215 * k, -w * 0.72), eR: V(-0.6, -0.2, 0.8), eL: V(-0.6, -0.2, -0.8), fR, fL, qfR: face(12, 35), qfL: face(-12, 35), kR: V(0.8, 0.75, 0.5), kL: V(0.8, 0.75, -0.5), wR: null, wL: null };
  },
  prone(o) {
    const k = o.k, x = -0.055 * o.L - 0.13, p = o.stroke, roll = Math.sin(p * 2 * Math.PI) * 9 * o.pull, pel = V(x, 0.115 * k, 0), q0 = (deg, r = 0, y = 0) => Qy(-y * D).multiply(Qx(r * D)).multiply(Qz(-deg * D)), qp = q0(91, roll * 0.35), qc = q0(90 - 30 - 4 * o.pull, roll), qh = q0(16, roll * 0.2, o.look), s = shoulders(pel, qp, qc, k), hand = (S, sg, ph) => { const a = loop(STROKE, ph), h = s[S].clone().add(V(a[0] * k, a[1] * k, sg * (a[2] * k + 0.02))); const near = Math.abs(h.z), rail = o.W / 2 + 0.045; if (near < rail && h.y < 0.05) h.z = sg * lerp(rail, near, clamp((h.y + 0.02) / 0.07, 0, 1)); return h; };
    const hR = hand("R", 1, p), hL = hand("L", -1, p + 0.5), kick = Math.sin(p * 4 * Math.PI) * 0.03 * o.pull, up = ph => { ph = ((ph % 1) + 1) % 1; return ph > 0.52 && ph < 0.98 ? 1 : 0.55; };
    return { pel, qp, qc, qh, hR, hL, eR: V(-0.35, up(p), 0.75), eL: V(-0.35, up(p + 0.5), -0.75), fR: V(x - 0.865 * k, 0.075 * k + kick, 0.075 * k), fL: V(x - 0.865 * k, 0.075 * k - kick, -0.075 * k), qfR: q0(146), qfL: q0(146), ...LEGS, wR: null, wL: null };
  },
  push(o) {
    const k = o.k, x = -0.055 * o.L - 0.13, q0 = d => Qz(-d * D), pel = V(x + 0.03, 0.30 * k, 0), qp = q0(78), qc = q0(52), s = shoulders(pel, qp, qc, k), hx = s.C.x + 0.13 * k, w = Math.min(0.21 * k, o.W / 2 - 0.03), flat = q0(0);
    return { pel, qp, qc, qh: q0(12), hR: V(hx, 0.045 * k, w), hL: V(hx, 0.045 * k, -w), eR: V(-1, 0.15, 0.55), eL: V(-1, 0.15, -0.55), fR: V(x - 0.82 * k, 0.10 * k, 0.09 * k), fL: V(x - 0.82 * k, 0.10 * k, -0.09 * k), qfR: q0(78), qfL: q0(78), kR: V(0.2, -1, 0.2), kL: V(0.2, -1, -0.2), wR: null, wL: null };
  },
  /** crouch: 0 tall .. 1 low. up: which way "up" feels to the rider, in board space. turn: -1..1 carve. look: degrees from the nose */
  ride(o) {
    const k = o.k, c = o.crouch, cx = -0.10 * o.L - 0.04, st = lerp(0.29, 0.33, c) * k, fFx = cx + st, fBx = cx - st, an = 0.088 * k, tilt = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), o.up.clone().normalize()), T = o.turn, w = o.wob;
    const h = lerp(0.80, 0.52, c) * k, rel = V((0.03 + 0.05 * T * T) * k, h, lerp(-0.05, -0.17, c) * k + 0.05 * T * k).applyQuaternion(tilt), pel = V(cx, 0, 0.01).add(rel), qp = tilt.clone().multiply(face(58 - 10 * T, lerp(8, 30, c), 0)), qc = tilt.clone().multiply(face(44 - 26 * T, lerp(17, 40, c) + w * 2, -4 - 9 * T)), qh = face(o.look, lerp(3, 9, c) + (o.nod || 0), 0), s = shoulders(pel, qp, qc, k);
    const A = v => v.applyQuaternion(tilt).multiplyScalar(k), hL = s.L.clone().add(A(V(0.40 + 0.03 * w, -0.17 - 0.06 * T - 0.05 * c + 0.03 * w, 0.17 + 0.13 * T))), hR = s.R.clone().add(A(V(-0.27 + 0.10 * T, -0.17 + 0.11 * T - 0.04 * w - 0.03 * c, 0.27 - 0.12 * T)));
    return { pel, qp, qc, qh, hR, hL, eR: A(V(-0.5, -0.75, -0.35)), eL: A(V(-0.1, -0.85, -0.45)), fL: V(fFx, an, 0.015), fR: V(fBx, an, -0.005), qfL: face(52), qfR: face(84), kL: V(0.75, 0.25, 0.75), kR: V(0.30, 0.1, 1), wR: null, wL: null };
  },
};
/** the hop from lying to standing: u runs 0..1 */
export function popUp(from, o, u) {
  const push = Pose.push(o), land = Pose.ride(Object.assign({}, o, { crouch: 1 })), a = sm(u / 0.40), b = sm((u - 0.36) / 0.40);
  let p = blend(from, push, a); if (b <= 0) return p; const q = blend(p, land, b), arc = Math.sin(b * Math.PI);
  // the back foot plants first, then the front foot slides through under the chest
  const bf = sm((u - 0.34) / 0.30), bb = sm((u - 0.42) / 0.36); q.fR = p.fR.clone().lerp(land.fR, bf); q.fL = p.fL.clone().lerp(land.fL, bb); q.fR.y += 0.05 * Math.sin(bf * Math.PI) * o.k; q.fL.y += 0.05 * Math.sin(bb * Math.PI) * o.k; q.pel.y += 0.17 * arc * o.k;
  const hh = sm((u - 0.60) / 0.34); q.hR = p.hR.clone().lerp(land.hR, hh); q.hL = p.hL.clone().lerp(land.hL, hh); return q;
}
export const bodyScale = inches => inches * 0.0254 / TALL;
export { sm, lerp, clamp };
