// Turns the results of wavesim.cpp into the small table the page uses: wave3d/wave.bin.
// Usage: node make-wave.mjs spill.bin plunge.bin out.bin [preview.ppm]
// Every row of the table is the simulated water surface at one moment, from well before breaking to spent whitewater.
// Along the surface each point keeps: distance from the crest, height, whitewater, and the water's own speed (across, up).
import fs from "fs";
export const NU = 256, NP = 101, PMAX = 5, UC = 0.462, UT = 0.857; // where the crest and the trough sit along a row
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), lerp = (a, b, t) => a + (b - a) * t, ss = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
function load(f) {
  const fd = fs.openSync(f, "r"), size = fs.fstatSync(fd).size, H = Buffer.alloc(32); fs.readSync(fd, H, 0, 32, 0); const h = i => H.readFloatLE(i * 4), s = { nx: h(0), ny: h(1), dx: h(2), slope: h(3), H: h(4), xs: h(5), X0: h(6), Y0: h(7), fr: [] }, q = Buffer.alloc(16); let o = 32;
  while (o + 16 <= size) { fs.readSync(fd, q, 0, 16, o); o += 16; const w = q.readFloatLE(8) - q.readFloatLE(4), n = w * s.ny * 8; if (o + n > size) break; s.fr.push({ t: q.readFloatLE(0), i0: q.readFloatLE(4), w, mx: q.readFloatLE(12), at: o, n }); o += n; }
  s.get = k => { const f = s.fr[k]; if (!f.d) { const b = Buffer.alloc(f.n); fs.readSync(fd, b, 0, f.n, f.at); f.d = new Int16Array(b.buffer, b.byteOffset, f.n / 2); } return f; }; return s;
}
// the outline of the main body of water in one frame (drops and trapped bubbles are left out)
function outline(s, k, blur) {
  const f = s.get(k), W = f.w, H = s.ny; let a = new Float32Array(W * H), b = new Float32Array(W * H); for (let c = 0; c < W * H; c++) a[c] = clamp(f.d[c * 4] / 8000, -3, 3);
  for (let n = 0; n < blur; n++) { for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) b[j * W + i] = 0.25 * (a[j * W + Math.max(0, i - 1)] + a[j * W + Math.min(W - 1, i + 1)]) + 0.5 * a[j * W + i]; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) a[j * W + i] = 0.25 * (b[Math.max(0, j - 1) * W + i] + b[Math.min(H - 1, j + 1) * W + i]) + 0.5 * b[j * W + i]; }
  // walk along the zero line from the left edge to the right edge
  const X = i => s.X0 + (f.i0 + i + 0.5) * s.dx, Y = j => s.Y0 + (j + 0.5) * s.dx, v = (i, j) => a[j * W + i]; let j = H - 2; while (j > 0 && v(0, j) >= 0) j--; let i = 0, side = 0, pts = [], guard = 0;
  while (i >= 0 && i < W - 1 && j >= 0 && j < H - 1 && guard++ < 40000) { // cell corners: bl br tl tr ; sides: 0 left 1 bottom 2 right 3 top
    const bl = v(i, j), br = v(i + 1, j), tl = v(i, j + 1), tr = v(i + 1, j + 1), cut = [bl < 0 !== tl < 0, bl < 0 !== br < 0, br < 0 !== tr < 0, tl < 0 !== tr < 0]; let out = -1; const ex = [0, 1, 2, 3].filter(q => q !== side && cut[q]); if (!ex.length) break;
    if (ex.length === 1) out = ex[0]; else { const water = (bl + br + tl + tr) < 0; const pair = water ? { 0: 3, 3: 0, 1: 2, 2: 1 } : { 0: 1, 1: 0, 2: 3, 3: 2 }; out = (bl < 0) === water ? pair[side] : { 0: water ? 1 : 3, 1: water ? 0 : 2, 2: water ? 3 : 1, 3: water ? 2 : 0 }[side]; if (!cut[out]) out = ex[0]; }
    const z = (p, q) => p / (p - q), p = out === 0 ? [X(i), lerp(Y(j), Y(j + 1), z(bl, tl))] : out === 1 ? [lerp(X(i), X(i + 1), z(bl, br)), Y(j)] : out === 2 ? [X(i + 1), lerp(Y(j), Y(j + 1), z(br, tr))] : [lerp(X(i), X(i + 1), z(tl, tr)), Y(j + 1)]; pts.push(p); if (out === 0) { i--; side = 2; } else if (out === 1) { j--; side = 3; } else if (out === 2) { i++; side = 0; } else { j++; side = 1; } }
  const at = (x, y, c) => { let bi = Math.round((x - s.X0) / s.dx - 0.5) - f.i0, bj = Math.round((y - s.Y0) / s.dx - 0.5), n = 0, t = 0; for (let q = -3; q <= 1; q++) for (let p = -2; p <= 2; p++) { const ii = bi + p, jj = bj + q; if (ii < 0 || jj < 0 || ii >= W || jj >= H) continue; const o = (jj * W + ii) * 4; if (f.d[o] >= 0) continue; t += f.d[o + c]; n++; } return n ? t / n : 0; };
  return pts.map(p => [p[0], p[1], at(p[0], p[1], 3) / 20000, at(p[0], p[1], 1) / 6000, at(p[0], p[1], 2) / 6000]);
}
/** surface rows for one simulation: times are measured from the moment the lip goes over */
function rows(file) {
  const s = load(file), n = s.fr.length; let tb = 0, Hb = 0; const top = s.fr.map((f, k) => { const o = outline(s, k, 2); let m = 0; o.forEach((p, i) => { if (p[1] > o[m][1]) m = i; }); let st = 0; for (let i = m; i < o.length - 6; i++) { const dx = o[i + 6][0] - o[i][0], dy = o[i + 6][1] - o[i][1]; if (o[i][1] > 0.35) st = Math.max(st, Math.atan2(-dy, dx)); } delete f.d; return { x: o[m] ? o[m][0] : f.mx, y: o[m] ? o[m][1] : 0, st }; });
  for (let k = 0; k < n; k++) if (s.fr[k].t > 8 && top[k].st > Math.PI * 0.5) { tb = s.fr[k].t; Hb = Math.max(...top.slice(0, k + 1).map(p => p.y)); break; }
  // steady path of the crest: exact until it breaks, then carried on at the speed of the whitewater front
  const kb = s.fr.findIndex(f => f.t >= tb), fit = (a, b) => { let n = 0, sx = 0, sy = 0, xx = 0, xy = 0; for (let k = a; k < b; k++) { const x = s.fr[k].t, y = top[k].x; n++; sx += x; sy += y; xx += x * x; xy += x * y; } const m = (n * xy - sx * sy) / (n * xx - sx * sx); return [m, (sy - m * sx) / n]; }, v1 = fit(kb - 12, kb + 1)[0], cEnd = 0.86 * v1, xAt = t => { const x0 = fit(kb - 12, kb + 1)[1] + v1 * tb, d = t - tb; if (d <= 0) { const k = clamp((t - s.fr[0].t) / 0.1, 0, n - 1), i = Math.min(n - 2, Math.floor(k)); let a = 0, w = 0; for (let q = -4; q <= 4; q++) { const z = clamp(i + q, 0, kb), g = Math.exp(-q * q / 8); a += top[z].x * g; w += g; } return lerp(a / w + v1 * 0.1 * (k - i), x0 + v1 * d, ss(-0.8, 0, d)); } return x0 + cEnd * d + (v1 - cEnd) * 1.2 * (1 - Math.exp(-d / 1.2)); };
  console.log(file, "breaks at t", tb.toFixed(2), "height", Hb.toFixed(3), "depth", (1 - (top[kb].x - s.xs) * s.slope).toFixed(3), "crest speed", v1.toFixed(3), "last t", s.fr.at(-1).t.toFixed(1), "whitewater speed", fit(Math.min(n - 20, kb + 20), n)[0].toFixed(3));
  const row = tau => { // tau in units of sqrt(height / gravity)
    const t = clamp(tb + tau * Math.sqrt(Hb), s.fr[0].t, s.fr.at(-1).t - 0.01), late = ss(0.4, 3.5, tau), k = Math.round((t - s.fr[0].t) / 0.1), o = outline(s, clamp(k, 0, n - 1), Math.round(lerp(4, 16, late))), xr = xAt(t);
    return o.map(p => [(p[0] - xr) / Hb, p[1] / Hb, p[2], p[3] / v1, p[4] / v1]); }; // speeds are in units of the wave's own speed
  return { row, Hb, c: v1 / Math.sqrt(Hb), last: (s.fr.at(-1).t - tb) / Math.sqrt(Hb) };
}
const PH = (() => { const sp = (x, k) => x * k > 30 ? x : Math.log(1 + Math.exp(x * k)) / k, ph = e => { const b = sp(-e, 3), a = e + b; return Math.exp(-a / 4.2) + 4 * (1 - Math.exp(-b / 4.3)); }; return p => { let a = -40, b = 40; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; if (ph(m) < p) b = m; else a = m; } return (a + b) / 2; }; })();
/** one row, resampled so the crest, the trough and the ends always sit at the same place along it */
function resample(o, tau, W = 9) {
  // ease to flat water at both ends, and lower the water in front of the wave the way a real train of waves does
  const L = o.filter(p => p[0] > -W - 1 && p[0] < W + 1); if (L.length < 20) throw new Error("empty row"); let lim = tau < 1.2 ? 0.35 : 1.6, m = 0; L.forEach((p, i) => { if (Math.abs(p[0]) < lim && (L[m][1] < p[1] || Math.abs(L[m][0]) >= lim)) m = i; });
  const base = L.slice(-40).reduce((a, p) => a + p[1], 0) / Math.min(40, L.length); const drop = 0.12 * (1 - 0.55 * ss(1, 9, tau)); for (const p of L) { const r = Math.exp(-Math.pow((p[0] - 1.6) / (p[0] < 1.6 ? 2.6 : 3.0), 2)); p[1] = (p[1] - base * ss(1, 6, p[0])) * ss(W, W * 0.62, Math.abs(p[0])) - drop * r; }
  let tr = m; for (let i = m; i < L.length; i++) if (L[i][0] < 3.4 && L[i][1] < L[tr][1]) tr = i; const xT = clamp(L[tr][0], 1.7, 3.0); for (tr = m; tr < L.length - 2 && !(L[tr][0] >= xT); tr++); for (let i = tr; i < L.length; i++) if (L[i][0] < xT) tr = i;
  const out = [], seg = (a, b, n, w) => { const q = L.slice(a, b + 1), S = [0]; for (let i = 1; i < q.length; i++) S.push(S[i - 1] + Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1])); const T = S.at(-1); let k = 0; for (let i = 0; i < n; i++) { const d = w(i / n) * T; while (k < S.length - 2 && S[k + 1] < d) k++; const f = clamp((d - S[k]) / Math.max(1e-9, S[k + 1] - S[k]), 0, 1), g = k + 1 < q.length ? k + 1 : k; out.push(q[k].map((v, c) => lerp(v, q[g][c], f))); } };
  const nc = Math.round(UC * (NU - 1)), nt = Math.round(UT * (NU - 1)); let a = 0, b = L.length - 1; while (L[a][0] < -W) a++; while (L[b][0] > W) b--;
  seg(a, m, nc, x => 1 - Math.pow(1 - x, 1.75)); seg(m, tr, nt - nc, x => lerp(x, x * x, 0.25)); seg(tr, b, NU - nt - 1, x => Math.pow(x, 1.7)); out.push(L[b].slice()); out[0][0] = -W; out[NU - 1][0] = W; out[0][1] = out[NU - 1][1] = 0; return out;
}
function table(R, R2) {
  const T = []; for (let j = 0; j < NP; j++) { const ph = clamp(j / (NP - 1) * PMAX, 0.22, 4.93), tau = -PH(ph) / 1.25; T.push({ tau, r: null }); }
  // average neighbouring moments once the wave has broken, so single splashes don't turn into ridges
  for (const q of T) { const one = t => resample((t > R.last - 0.2 && R2 ? R2 : R).row(Math.min(t, (t > R.last - 0.2 && R2 ? R2 : R).last - 0.2)), t), late = ss(0.5, 3.0, q.tau), N = late > 0 ? 4 : 0; let acc = null, w = 0; for (let i = -N; i <= N; i++) { const r = one(q.tau + i * 0.22 * late), g = Math.exp(-i * i / 6); if (!acc) acc = r.map(p => p.map(v => v * g)); else r.forEach((p, k) => p.forEach((v, c) => acc[k][c] += v * g)); w += g; } q.r = acc.map(p => p.map(v => v / w)); }
  // smooth each row and across rows, gently
  for (let pass = 0; pass < 2; pass++) { const c = T.map(q => q.r.map(p => p.slice())); T.forEach((q, j) => { const la = ss(0.3, 3, q.tau), a = c[Math.max(0, j - 1)], b = c[Math.min(NP - 1, j + 1)]; q.r.forEach((p, i) => p.forEach((v, k) => { p[k] = lerp(v, 0.25 * a[i][k] + 0.5 * v + 0.25 * b[i][k], 0.6); })); }); }
  for (const q of T) { const n = Math.round(lerp(3, 26, ss(0.4, 3, q.tau))); for (let k = 0; k < n * 0.3; k++) { const c = q.r.map(p => p.slice()); for (let i = 1; i < NU - 1; i++) for (let e = 0; e < 5; e++) q.r[i][e] = 0.25 * c[i - 1][e] + 0.5 * c[i][e] + 0.25 * c[i + 1][e]; } }
  // crest to trough is exactly one face height while the wave is being ridden
  const pk = T.map(q => { let a = -9, b = 9; q.r.forEach((p, i) => { if (Math.abs(p[0]) < 4) { if (p[1] > a) a = p[1]; if (i > UC * NU && p[1] < b) b = p[1]; } }); return [a, b]; }); T.forEach((q, j) => { const [a, b] = pk[j], k = lerp(0.88 / a, 1, ss(1.2, 3, q.tau)); q.r.forEach(p => { if (p[1] > 0) p[1] *= lerp(0.88 / a, k, 1); else if (q.tau < 1.2) p[1] *= lerp(1, -0.12 / b, clamp(1, 0, 1)); }); q.peak = a; });
  return T;
}
const [, , A, Bf, out, prev] = process.argv, sp = rows(A), pl = rows(Bf), Ts = table(sp, null), Tp = table(pl, sp), D = new Int16Array(2 * NU * NP * 5); [Ts, Tp].forEach((T, m) => T.forEach((q, j) => q.r.forEach((p, i) => { const o = (m * NP + j) * NU * 5 + i * 5; D[o] = Math.round(p[0] * 3000); D[o + 1] = Math.round(clamp(p[1], -2, 2) * 12000); D[o + 2] = Math.round(clamp(p[2], 0, 1.2) * 20000); D[o + 3] = Math.round(clamp(p[3], -3, 3) * 8000); D[o + 4] = Math.round(clamp(p[4], -3, 3) * 8000); }))); fs.writeFileSync(out, Buffer.from(D.buffer)); console.log("wrote", out, D.byteLength);
if (prev) { const W = 1000, rh = 86, js = [0, 6, 10, 14, 17, 20, 23, 26, 30, 34, 38, 44, 50, 60, 70, 80, 90, 100], H = rh * js.length, px = Buffer.alloc(W * 2 * H * 3, 18); [Ts, Tp].forEach((T, m) => js.forEach((j, r) => { const q = T[j]; q.r.forEach((p, i) => { if (!i) return; const a = q.r[i - 1], n = 6; for (let k = 0; k <= n; k++) { const x = Math.round((lerp(a[0], p[0], k / n) + 5) / 10 * W), y = Math.round(r * rh + 66 - lerp(a[1], p[1], k / n) * 60); if (x < 0 || x >= W || y < 0 || y >= H) continue; for (let e = 0; e < 2; e++) { const o = ((y + e) * W * 2 + x + m * W) * 3, f = clamp(p[2], 0, 1); if (o + 2 < px.length) { px[o] = 60 + 195 * f; px[o + 1] = 170 + 85 * f; px[o + 2] = 230; } } } }); })); fs.writeFileSync(prev, Buffer.concat([Buffer.from(`P6 ${W * 2} ${H} 255\n`), px])); }
