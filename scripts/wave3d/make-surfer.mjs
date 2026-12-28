// Builds surfer.bin: a smooth human body, sculpted from blended shapes and turned into a triangle mesh.
// Run with: node scripts/wave3d/make-surfer.mjs   (only needed when the body shape changes)
import fs from "fs"; import { J, ARM, LEN } from "../../wave3d/skeleton.js";
const V = { sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len: a => Math.hypot(a[0], a[1], a[2]) };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), ss = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }, mix = (a, b, t) => a + (b - a) * t;
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * h * k / 6; }, smax = (a, b, k) => -smin(-a, -b, k);
const cone = (p, a, b, r1, r2) => { const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = p[0] - a[0], py = p[1] - a[1], pz = p[2] - a[2], h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1); return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - mix(r1, r2, h); };
const ell = (p, c, r) => { const x = p[0] - c[0], y = p[1] - c[1], z = p[2] - c[2], k0 = Math.hypot(x / r[0], y / r[1], z / r[2]), k1 = Math.hypot(x / (r[0] * r[0]), y / (r[1] * r[1]), z / (r[2] * r[2])); return k1 < 1e-9 ? -Math.min(...r) : k0 * (k0 - 1) / k1; };
const at = (a, d, k, o = [0, 0, 0]) => [a[0] + d[0] * k + o[0], a[1] + d[1] * k + o[1], a[2] + d[2] * k + o[2]];
// torso: height, half width side to side, half depth, centre offset
const T = [[0.84, 0.10, 0.075, 0], [0.90, 0.150, 0.100, 0], [0.96, 0.168, 0.112, -0.004], [1.03, 0.157, 0.102, 0.0], [1.11, 0.138, 0.090, 0.006], [1.18, 0.140, 0.094, 0.006], [1.26, 0.154, 0.106, 0.002], [1.34, 0.166, 0.114, -0.004], [1.41, 0.160, 0.102, -0.012], [1.46, 0.120, 0.080, -0.018], [1.50, 0.076, 0.069, -0.019], [1.54, 0.0635, 0.0635, -0.0165]];
function torso(p, az) { const y = clamp(p[1], 0.84, 1.54); let i = 0; while (i < T.length - 2 && y > T[i + 1][0]) i++; const a = T[i], b = T[i + 1], z = T[Math.max(0, i - 1)], e = T[Math.min(T.length - 1, i + 2)], t = (y - a[0]) / (b[0] - a[0]);
  const c = k => { const m0 = (b[k] - z[k]) / Math.max(1e-6, b[0] - z[0]) * (b[0] - a[0]), m1 = (e[k] - a[k]) / Math.max(1e-6, e[0] - a[0]) * (b[0] - a[0]), t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * a[k] + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * b[k] + (t3 - t2) * m1; };
  const wz = c(1), wx = c(2), q = Math.pow(Math.pow(Math.abs(p[0] - c(3)) / wx, 2.35) + Math.pow(az / wz, 2.35), 1 / 2.35), d = (q - 1) * Math.min(wx, wz) * 0.9, dy = Math.max(0.84 - p[1], p[1] - 1.54, 0); return Math.hypot(Math.max(d, 0), dy) + Math.min(d, 0); }
const S = J.shoulder, E = J.elbow, W = J.wrist, H = J.hip, K = J.knee, A = J.ankle;
function bodyD(p0) { const az = Math.abs(p0[2]), p = [p0[0], p0[1], az]; let d = torso(p, az);
  d = smin(d, ell(p, [0.066, 1.335, 0.074], [0.052, 0.062, 0.080]), 0.05);  // chest
  d = smin(d, ell(p, [-0.055, 1.33, 0.105], [0.052, 0.125, 0.062]), 0.06);  // back and shoulder blades
  d = smin(d, ell(p, [0.045, 1.13, 0.045], [0.050, 0.11, 0.048]), 0.05);    // stomach
  d = smin(d, cone(p, [-0.03, 1.525, 0.03], [-0.028, 1.462, 0.135], 0.040, 0.042), 0.05); // neck to shoulder
  d = smax(d, -(cone(p, [-0.128, 1.02, 0], [-0.126, 1.36, 0], 0.012, 0.012)), 0.04);      // groove of the spine
  d = smin(d, ell(p, [-0.066, 0.925, 0.078], [0.078, 0.088, 0.080]), 0.045); // glutes
  let arm = cone(p, S, E, 0.050, 0.041); arm = smin(arm, ell(p, at(S, ARM, 0.03, [0, 0.008, 0.006]), [0.058, 0.066, 0.056]), 0.035); arm = smin(arm, ell(p, at(S, ARM, 0.155, [0.010, 0, 0]), [0.036, 0.072, 0.047]), 0.035); arm = smin(arm, ell(p, at(S, ARM, 0.15, [-0.015, 0, 0]), [0.034, 0.072, 0.046]), 0.035);
  arm = smin(arm, cone(p, E, W, 0.041, 0.0285), 0.02); arm = smin(arm, ell(p, at(E, ARM, 0.07, [0.006, 0, 0]), [0.043, 0.058, 0.048]), 0.035);
  d = smin(d, arm, 0.045);
  let leg = cone(p, H, K, 0.080, 0.054); leg = smin(leg, ell(p, [0.028, 0.735, 0.108], [0.066, 0.155, 0.066]), 0.05); leg = smin(leg, ell(p, [-0.034, 0.72, 0.098], [0.056, 0.15, 0.062]), 0.05); leg = smin(leg, ell(p, [0.036, 0.505, 0.112], [0.030, 0.040, 0.036]), 0.03);
  leg = smin(leg, cone(p, K, A, 0.050, 0.034), 0.03); leg = smin(leg, ell(p, [-0.030, 0.365, 0.113], [0.047, 0.115, 0.051]), 0.05);
  leg = Math.max(leg, 0.082 - p[1]); arm = arm; d = smin(d, leg, 0.05);
  // cuffs: stop at the wrists and ankles, slightly thicker than the skin underneath
  const w = V.dot(V.sub(p, W), ARM); if (az > 0.3) d = Math.max(d, w + 0.004);
  return Math.max(d, 0.085 - p[1], p[1] - 1.535); }
function headD(p0) { const az = Math.abs(p0[2]), p = [p0[0], p0[1], az]; let d = ell(p, [-0.012, 1.683, 0], [0.098, 0.094, 0.076]);
  d = smin(d, ell(p, [0.032, 1.628, 0], [0.062, 0.066, 0.056]), 0.04); d = smin(d, ell(p, [0.066, 1.583, 0], [0.026, 0.020, 0.026]), 0.03); d = smin(d, cone(p, [0.012, 1.592, 0.050], [0.060, 1.578, 0.016], 0.012, 0.012), 0.03);
  d = smin(d, cone(p, [0.074, 1.695, 0], [0.066, 1.694, 0.042], 0.016, 0.014), 0.02); d = smin(d, ell(p, [0.055, 1.645, 0.040], [0.026, 0.022, 0.022]), 0.03);
  d = smax(d, -ell(p, [0.100, 1.670, 0.032], [0.020, 0.013, 0.019]), 0.016); d = Math.min(d, ell(p, [0.069, 1.6705, 0.031], [0.0135, 0.0125, 0.0135]));
  d = smin(d, cone(p, [0.086, 1.685, 0], [0.108, 1.643, 0], 0.0075, 0.0115), 0.012); d = smin(d, ell(p, [0.096, 1.639, 0.010], [0.010, 0.008, 0.009]), 0.008);
  d = smin(d, cone(p, [0.090, 1.617, 0], [0.080, 1.6155, 0.020], 0.0075, 0.004), 0.008); d = smin(d, cone(p, [0.088, 1.605, 0], [0.079, 1.606, 0.017], 0.0078, 0.004), 0.008); d = smax(d, -cone(p, [0.100, 1.611, 0], [0.086, 1.611, 0.022], 0.0022, 0.0015), 0.004);
  const ear = Math.max(ell(p, [-0.008, 1.660, 0.077], [0.021, 0.032, 0.013]), -ell(p, [-0.004, 1.661, 0.090], [0.012, 0.021, 0.010])); d = smin(d, ear, 0.008);
  d = smin(d, cone(p, [-0.022, 1.47, 0], [-0.012, 1.60, 0], 0.056, 0.051), 0.035); d = smin(d, cone(p, [0.0, 1.49, 0.012], [-0.02, 1.62, 0.052], 0.016, 0.016), 0.03);
  return Math.max(d, 1.485 - p[1]); }
const n3 = (x, y, z) => Math.sin(x) * Math.sin(y * 1.1 + 1.3) * Math.sin(z * 0.9 + 0.7);
function hairD(p0) { const az = Math.abs(p0[2]), p = [p0[0], p0[1], az]; let d = ell(p, [-0.018, 1.689, 0], [0.106, 0.1015, 0.0845]); d = smin(d, ell(p, [-0.068, 1.625, 0], [0.042, 0.062, 0.060]), 0.04);
  // hairline: off the forehead, around the ears, down to the nape
  const line = mix(1.722, 1.565, ss(0.075, -0.085, p[0])) + 0.012 * ss(0.03, 0.07, az) * ss(0.0, 0.06, p[0]); d = smax(d, line - p[1], 0.012); d = smax(d, -ell(p, [-0.004, 1.655, 0.092], [0.030, 0.038, 0.030]), 0.008);
  const a = Math.atan2(p0[2], p0[1] - 1.66); return d + 0.0007 * Math.sin(a * 46 + 2.2 * Math.sin(p[0] * 38)) + 0.0016 * n3(p[0] * 95, p[1] * 70, p0[2] * 120); }
function handD(p0) { const p = [p0[0], p0[1], Math.abs(p0[2])], q = V.sub(p, W), y = V.dot(q, ARM), nrm = [0, 0.694, 0.72], z = V.dot(q, nrm), x = q[0], P = [x, y, z];  // y along the hand, x across the knuckles, z out of the back of the hand
  let d = cone(P, [0, -0.03, 0], [0, 0.012, 0], 0.0255, 0.024); d = smin(d, ell(P, [0.001, 0.050, 0.001], [0.041, 0.052, 0.0155]), 0.02);
  [[0.031, 0.078, 0.006], [0.011, 0.088, 0.004], [-0.010, 0.082, 0.001], [-0.029, 0.064, -0.004]].forEach(([fx, L, sp], i) => { const b = [fx, 0.086 - Math.abs(fx - 0.005) * 0.18, 0], m = [fx + sp * 0.6, b[1] + L * 0.5, -0.006], e = [fx + sp, b[1] + L * 0.96, -0.021]; let f = Math.min(cone(P, b, m, 0.0098, 0.0088), cone(P, m, e, 0.0088, 0.0072)); d = smin(d, f, 0.007); });
  let th = Math.min(cone(P, [0.026, 0.018, -0.004], [0.052, 0.052, -0.012], 0.0145, 0.0115), cone(P, [0.052, 0.052, -0.012], [0.060, 0.084, -0.018], 0.0112, 0.0085)); d = smin(d, th, 0.014); return Math.max(d, -0.034 - y); }
function footD(p0) { const p = [p0[0], p0[1], Math.abs(p0[2])], c = 0.122; let d = cone(p, [-0.016, 0.13, 0.119], [-0.016, 0.075, c], 0.0335, 0.036); d = smin(d, ell(p, [-0.052, 0.036, c - 0.002], [0.036, 0.040, 0.033]), 0.03); d = smin(d, cone(p, [-0.01, 0.062, c], [0.115, 0.026, c + 0.008], 0.036, 0.024), 0.03); d = smin(d, ell(p, [0.100, 0.022, c + 0.005], [0.048, 0.021, 0.046]), 0.025);
  d = smin(d, ell(p, [-0.012, 0.088, c - 0.034], [0.013, 0.013, 0.010]), 0.012); d = smin(d, ell(p, [-0.018, 0.080, c + 0.034], [0.013, 0.013, 0.010]), 0.012); d = smax(d, -ell(p, [0.03, -0.002, c - 0.040], [0.05, 0.022, 0.026]), 0.02);
  [[-0.029, 0.058, 0.0135], [-0.008, 0.056, 0.0098], [0.010, 0.050, 0.0092], [0.026, 0.042, 0.0088], [0.041, 0.031, 0.0082]].forEach(([z, L, r]) => { d = smin(d, cone(p, [0.115, 0.018, c + 0.004 + z], [0.112 + L, r + 0.001, c + 0.006 + z * 1.06], r, r), 0.006); });
  return Math.max(smax(d, 0.002 - p[1], 0.008), p[1] - 0.118); }

function nets(f, lo, hi, h) {
  const n = lo.map((v, i) => Math.ceil((hi[i] - v) / h) + 1), N = n[0] * n[1] * n[2], g = new Float32Array(N), id = (i, j, k) => i + n[0] * (j + n[1] * k);
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) g[id(i, j, k)] = f([lo[0] + i * h, lo[1] + j * h, lo[2] + k * h]);
  const vi = new Int32Array(N).fill(-1), pos = [], idx = [], C = []; for (let c = 0; c < 8; c++) C.push([c & 1, c >> 1 & 1, c >> 2 & 1]); const ED = []; for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) { const x = a ^ b; if (x === 1 || x === 2 || x === 4) ED.push([a, b]); }
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) { const v = C.map(c => g[id(i + c[0], j + c[1], k + c[2])]); let m = 0; v.forEach((x, q) => { if (x < 0) m |= 1 << q; }); if (m === 0 || m === 255) continue; let s = [0, 0, 0], ct = 0; for (const [a, b] of ED) if ((v[a] < 0) !== (v[b] < 0)) { const t = v[a] / (v[a] - v[b]); for (let q = 0; q < 3; q++) s[q] += C[a][q] + (C[b][q] - C[a][q]) * t; ct++; } vi[id(i, j, k)] = pos.length; pos.push([lo[0] + (i + s[0] / ct) * h, lo[1] + (j + s[1] / ct) * h, lo[2] + (k + s[2] / ct) * h]); }
  const quad = (a, b, c, d, fl) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (fl) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) { const a = g[id(i, j, k)] < 0;
    if (a !== (g[id(i + 1, j, k)] < 0)) quad(vi[id(i, j - 1, k - 1)], vi[id(i, j, k - 1)], vi[id(i, j, k)], vi[id(i, j - 1, k)], !a); if (a !== (g[id(i, j + 1, k)] < 0)) quad(vi[id(i - 1, j, k - 1)], vi[id(i - 1, j, k)], vi[id(i, j, k)], vi[id(i, j, k - 1)], !a); if (a !== (g[id(i, j, k + 1)] < 0)) quad(vi[id(i - 1, j - 1, k)], vi[id(i, j - 1, k)], vi[id(i, j, k)], vi[id(i - 1, j, k)], !a); }
  const e = h * 0.35, nr = pos.map((p, q) => { for (let it = 0; it < 2; it++) { const G = [0, 1, 2].map(a => { const u = p.slice(), w = p.slice(); u[a] += e; w[a] -= e; return f(u) - f(w); }), L = V.len(G) || 1, d = f(p); for (let a = 0; a < 3; a++) p[a] -= G[a] / L * d * 0.8; if (it) return G.map(x => x / L); } });
  return { pos, idx, nr };
}
const wt = p => { const az = Math.abs(p[2]), R = p[2] >= 0, w = new Array(17).fill(0), q = [p[0], p[1], az], v = V.sub(q, S), ta = V.dot(v, ARM), perp = Math.hypot(v[0] - ARM[0] * ta, v[1] - ARM[1] * ta, v[2] - ARM[2] * ta);
  let arm = ss(-0.045, 0.075, ta) * (1 - ss(0.070, 0.115, perp)); if (ta > 0.2 && perp < 0.12) arm = 1; const aL = LEN.upper, fo = ss(aL - 0.035, aL + 0.035, ta), ha = ss(aL + LEN.fore - 0.02, aL + LEN.fore + 0.02, ta);
  let leg = arm > 0.5 ? 0 : ss(-0.055, 0.075, H[1] - p[1] + 0.30 * (az - 0.09) + 0.25 * p[0]) * ss(0.0, 0.035, az); if (p[1] < 0.80 && arm < 0.5) leg = 1; const kn = 1 - ss(K[1] - 0.05, K[1] + 0.05, p[1]), ft = 1 - ss(A[1] - 0.02, A[1] + 0.035, p[1]);
  const o = R ? 0 : 3; w[5 + o] = arm * (1 - fo); w[6 + o] = arm * fo * (1 - ha); w[7 + o] = arm * fo * ha; w[11 + o] = leg * (1 - kn); w[12 + o] = leg * kn * (1 - ft); w[13 + o] = leg * kn * ft; const r = 1 - arm - leg, s = ss(1.0, 1.13, p[1]), c = ss(1.14, 1.29, p[1]), n = ss(1.47, 1.515, p[1]), h = ss(1.545, 1.60, p[1]); w[0] = r * (1 - s); w[1] = r * s * (1 - c); w[2] = r * s * c * (1 - n); w[3] = r * s * c * n * (1 - h); w[4] = r * s * c * n * h; return w; };
const parts = [ { f: bodyD, lo: [-0.2, 0.06, -0.66], hi: [0.2, 1.57, 0.66], h: 0.0112, mat: 0 }, { f: headD, lo: [-0.13, 1.46, -0.11], hi: [0.14, 1.80, 0.11], h: 0.0052, mat: 1 }, { f: hairD, lo: [-0.14, 1.53, -0.11], hi: [0.12, 1.81, 0.11], h: 0.0060, mat: 2 },
  { f: handD, lo: [-0.06, 0.82, 0.48], hi: [0.085, 1.09, 0.74], h: 0.0046, mat: 3, mirror: true }, { f: footD, lo: [-0.11, -0.01, 0.06], hi: [0.20, 0.14, 0.19], h: 0.0060, mat: 4, mirror: true } ];
const P = [], N = [], M = [], I = [], Wt = [];
for (const q of parts) { const m = nets(q.f, q.lo, q.hi, q.h); let w = m.pos.map(wt); if (q.mat === 1 || q.mat === 2) w = m.pos.map(p => { const a = new Array(17).fill(0), h = ss(1.53, 1.585, p[1]); a[4] = h; a[3] = 1 - h; return a; });
  // smooth the joint weights across the mesh so elbows, knees and hips bend softly
  const nb = m.pos.map(() => new Set()); for (let i = 0; i < m.idx.length; i += 3) { const [a, b, c] = m.idx.slice(i, i + 3); nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); } if (q.mat === 0) for (let it = 0; it < 7; it++) w = w.map((x, i) => { const s = x.slice(); for (const j of nb[i]) for (let b = 0; b < 17; b++) s[b] += w[j][b]; const k = nb[i].size + 1; return s.map(v => v / k); });
  for (const sd of q.mirror ? [1, -1] : [1]) { const o = P.length; m.pos.forEach((p, i) => { P.push([p[0], p[1], p[2] * sd]); N.push([m.nr[i][0], m.nr[i][1], m.nr[i][2] * sd]); M.push(q.mat); let x = w[i]; if (sd < 0) { x = x.slice(); for (const k of [5, 6, 7, 11, 12, 13]) { x[k + 3] = x[k]; x[k] = 0; } } Wt.push(x); }); for (let i = 0; i < m.idx.length; i += 3) sd > 0 ? I.push(m.idx[i] + o, m.idx[i + 1] + o, m.idx[i + 2] + o) : I.push(m.idx[i] + o, m.idx[i + 2] + o, m.idx[i + 1] + o); }
  console.log("part", q.mat, "vertices", m.pos.length); }
const n = P.length, pos = new Int16Array(n * 3 + (n & 1)), nor = new Int8Array(n * 4), bi = new Uint8Array(n * 4), bw = new Uint8Array(n * 4); if (n > 65535) throw new Error("too many vertices " + n);
P.forEach((p, i) => { for (let a = 0; a < 3; a++) { pos[i * 3 + a] = Math.round(p[a] * 16000); nor[i * 4 + a] = Math.round(N[i][a] * 127); } nor[i * 4 + 3] = M[i]; const t = Wt[i].map((v, b) => [v, b]).sort((a, b) => b[0] - a[0]).slice(0, 4), s = t.reduce((a, v) => a + v[0], 0); let left = 255; t.forEach(([v, b], k) => { bi[i * 4 + k] = b; const q = k === 3 ? 0 : Math.round(v / s * 255); bw[i * 4 + k] = q; left -= q; }); bw[i * 4] += left; });
const head = new Uint32Array([0x57565331, n, I.length, 0]), idx = new Uint16Array(I.length + (I.length & 1)); idx.set(I);
const out = Buffer.concat([head, pos, nor, bi, bw, idx].map(a => Buffer.from(a.buffer, a.byteOffset, a.byteLength))); fs.writeFileSync(new URL("../../wave3d/surfer.bin", import.meta.url), out); console.log("vertices", n, "triangles", I.length / 3, "bytes", out.length);
