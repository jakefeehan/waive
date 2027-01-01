// How today's wave breaks: peeling left or right, racing through sections, or closing out.
// Turns the conditions into one table: for every spot along the wave, when it breaks and how tall it stands there.
// The angles come from published surf research (see README.md). The reef itself isn't measured, so this is an estimate.
//
// Peel angle = the angle between the trail of whitewater and the unbroken crest. 0 degrees is a close-out, 90 is very slow.
// The break runs along the crest at c / tan(angle), and a surfer needs about c / sin(angle) to stay ahead of it.
export const NB = 2048, SPAN = 204.8; // table entries, and metres covered each way from the take-off peak

const D = Math.PI / 180, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), lerp = (a, b, t) => a + (b - a) * t, ss = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const rng = seed => { let s = hash(seed); return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
// average peel angle (degrees) for a wave rated 0 to 10
const ANGLE = [[0, 11], [1.5, 12], [3, 31], [5, 42], [7, 52], [9, 62], [10, 64]];
export function angleFor(q) { for (let i = 0; i < ANGLE.length - 1; i++) { const [a, x] = ANGLE[i], [b, y] = ANGLE[i + 1]; if (q <= b) return lerp(x, y, clamp((q - a) / (b - a), 0, 1)); } return 64; }
export const kindFor = q => q >= 7 ? "clean" : q >= 5 ? "fair" : q >= 3 ? "short" : "closeout";
/** the fastest a surfer can go on a wave moving at c (m/s) */
export const topSpeed = c => Math.min(1.75 * c, 11.5);

/** what stands out about the day, strongest first: each is [name, how strong 0..1] */
export function causes(i) {
  const f = i.faceFt || 0, T = i.period || 10, parts = (i.parts || []).filter(p => p.hs > 0), a = parts[0], b = parts[1], cross = a && b ? Math.abs(((a.dir - b.dir) % 360 + 540) % 360 - 180) : 0;
  const on = i.onshore || 0, straight = i.dir == null ? 0 : 1 - clamp(Math.abs(i.dir - i.facing) / 20, 0, 1);
  return [
    ["big", ss(5.8, 8, f)], ["small", ss(1.8, 0.8, f)], ["onshore", Math.max(ss(5, 14, on), 0.8 * ss(0.15, 0.45, i.chopFrac || 0))], ["lowtide", i.tide == null ? 0 : ss(1.8, 0.2, i.tide)],
    ["lines", ss(13, 16, T) * (0.35 + 0.65 * straight) * ss(2, 3.5, f)], ["crossing", a && b ? ss(0.25, 0.6, b.hs * b.hs / (a.hs * a.hs)) * ss(18, 40, cross) : 0], ["offshore", ss(2, 9, -on)],
  ].sort((x, y) => y[1] - x[1]);
}

/**
 * i: quality 0..10, faceFt, period, dir, facing, tide, onshore (mph toward the beach), chopFrac, parts, day, hour, peel (to force a side)
 * w: H face height (m), c wave speed (m/s), tc the moment the surfer catches the wave, tStand when they are up
 */
export function planBreak(i, { H, c, stand }) {
  const q = clamp(i.quality == null ? 7.5 : i.quality, 0, 10), kind = kindFor(q), why = causes(i), by = Object.fromEntries(why), off = i.dir == null ? 0 : ((i.dir - i.facing) % 360 + 540) % 360 - 180;
  const day = rng(`tourmaline ${i.day}`), R = rng(`tourmaline ${i.day} ${i.hour}`); for (let k = 0; k < 3; k++) { day(); R(); }
  const peel = i.peel || (Math.abs(off) <= 3 ? (day() < 0.5 ? 1 : -1) : off > 0 ? 1 : -1);     // swell from the north side of straight on runs south: a right
  // the target, nudged a few degrees by what the day is like, but never across the line between makeable and not
  let A = angleFor(q) + 3 * by.offshore - 2.5 * by.lines - 2.5 * by.big - 2 * by.lowtide + 1.5 * by.crossing; const need = Math.asin(Math.min(1, c / Math.min(11, 0.97 * topSpeed(c)))) / D;
  A = kind === "clean" ? clamp(A, Math.max(46, need), 66) : kind === "fair" ? clamp(A, Math.max(37, need - 2), 50) : kind === "short" ? clamp(A, 25, 40) : clamp(A, 8, 24);
  const tan = a => Math.tan(a * D), first = -0.3;                                                 // the peak starts to spill just before the surfer is up
  const dw = 2 * SPAN / (NB - 1), slope = new Float64Array(NB), W = k => -SPAN + k * dw, segs = []; let wall = null, ride, base = A, farA = 38;
  if (kind === "clean") { ride = 9.95 + 0.6 * ss(8, 9.5, q); segs.push([0, 1e9, A]); }
  else if (kind === "fair") {
    ride = lerp(6.6, 8.6, ss(5, 7, q)); const V = c / tan(A), len = V * (ride + 1), n = q < 6 ? 2 : 1, list = []; let fast = 0;
    for (let k = 0; k < n; k++) { const L = clamp(lerp(5, 12, R()), 5, Math.max(5, 3.6 * H)), a = lerp(24, 32, R()), at = len * (n === 1 ? lerp(0.45, 0.62, R()) : lerp(0.34, 0.42, R()) + 0.36 * k); list.push([at, at + L, a]); fast += L * tan(a); }
    const slow = list.reduce((s, x) => s - (x[1] - x[0]), len); base = clamp(Math.atan((len * tan(A) - fast) / slow) / D, A, 58); let p = 0; for (const s of list) { segs.push([p, s[0], base], s); p = s[1]; } segs.push([p, 1e9, base]);
  } else {
    // a little open face, then a wall that comes down almost at once
    const short = kind === "short", up = short ? lerp(3.1, 5, clamp((q - 3) / 2, 0, 1)) : lerp(1.35, 2.4, clamp((q - 0.5) / 2.3, 0, 1)) * (1 - 0.15 * by.lowtide); base = Math.max(short ? 43 : 41, need); ride = up;
    const tFall = stand + up, V = c / tan(base), w1 = V * (tFall - first) - 0.5 * H, L = Math.max(20, 8 * H, lerp(40, 24, clamp(q / 4, 0, 1)) * (1 + 0.25 * by.big)); wall = { a: w1, b: w1 + L, t: tFall, L };
    segs.push([0, w1, base], [w1, w1 + L, "wall"], [w1 + L, 1e9, short ? 17 : 9]); farA = short ? 22 : 10;
  }
  const at = w => { if (w < 0) return tan(farA); for (const [a, b, g] of segs) if (w >= a && w < b) return g === "wall" ? 0.12 * c / wall.L : tan(g) * (kind === "clean" ? 1 + 0.05 * Math.sin(w / (13 * H) + 1) : 1); return tan(base); };
  const soft = Math.max(0.45, 0.8 * H); for (let k = 0; k < NB; k++) { const w = W(k); slope[k] = at(w) / c * Math.tanh(w / soft); }
  const r = Math.max(2, Math.round(0.5 * Math.max(H, 0.8) / dw)); for (let pass = 0; pass < 2; pass++) { const s = slope.slice(); let sum = 0; for (let k = -r; k <= r; k++) sum += s[clamp(k, 0, NB - 1)]; for (let k = 0; k < NB; k++) { slope[k] = sum / (2 * r + 1); sum += s[clamp(k + r + 1, 0, NB - 1)] - s[clamp(k - r, 0, NB - 1)]; } }
  // small unevenness, so a wall is never a ruler line: bumps 1 to 3 wave heights long, seeded by the hour
  const amp = kind === "clean" ? 0.012 : kind === "fair" ? 0.03 : 0.075 + 0.02 * Math.max(by.onshore, by.crossing), bumps = Array.from({ length: 5 }, (_, k) => [2 * Math.PI / (Math.max(H, 0.7) * lerp(1.6, by.crossing > 0.4 ? 6 : 3.6, (k + R()) / 5)), R() * 6.283, 0.55 + 0.45 * R()]), rough = w => bumps.reduce((s, b) => s + b[2] * Math.sin(w * b[0] + b[1]), 0) / 1.9;
  const mid = (NB - 1) / 2, tb = new Float64Array(NB); let s = 0; for (let k = Math.ceil(mid); k < NB; k++) { s += slope[k] * dw; tb[k] = s; } s = 0; for (let k = Math.floor(mid); k >= 0; k--) { s -= slope[k] * dw; tb[k] = s; }
  const out = new Float32Array(NB * 4); for (let k = 0; k < NB; k++) {
    const w = W(k), edge = ss(0.5 * H, 3 * H, Math.abs(w)); out[k * 4] = first + Math.max(0, tb[k] + amp * rough(w) * edge);
    // height: 1 where the surfer rides, a touch taller at the peak behind them, lumpier when swells cross, lower past the end of a wall
    const end = wall ? wall.b : 1e9; out[k * 4 + 1] = (1 + 0.05 * Math.exp(-Math.pow((w + 2.5 * H) / (3 * H), 2))) * (1 - (0.05 * by.crossing + 0.02 * by.onshore) * (0.5 + 0.5 * Math.sin(w * bumps[3][0] * 0.55 + bumps[3][1])) * ss(wall ? wall.a : 3 * H, (wall ? wall.a : 3 * H) + 4 * H, w)) * (1 - (0.10 + 0.12 * by.small) * ss(end, end + 9 * H, w)); out[k * 4 + 3] = 1;
  }
  const tAt = w => { const x = clamp((w + SPAN) / dw, 0, NB - 1.001), k = Math.floor(x), f = x - k; return lerp(out[k * 4], out[k * 4 + 4], f); }, far = wall ? wall.b : c / tan(A) * ride, avg = Math.atan(c * (tAt(far) - tAt(0)) / far) / D;
  if (wall) { let lo = 1e9, hi = -1e9; for (let w = wall.a + 0.5 * H; w < wall.b - 0.5 * H; w += 0.2) { const t = tAt(w); lo = Math.min(lo, t); hi = Math.max(hi, t); } wall.span = hi - lo; wall.first = lo; }
  return { q, kind, peel, side: peel > 0 ? "right" : "left", target: A, avg, base, ride, wall, first, tb: out, why, sections: segs.filter(x => x[2] !== "wall" && x[2] <= 32 && kind === "fair"),
    throwing: 0.16 * by.offshore + (wall ? 0.14 * Math.max(by.big, by.lowtide, by.lines) : 0) - 0.3 * by.onshore, crumble: clamp(by.onshore * (wall ? 1 : 0.6) + (wall ? 0.35 * by.small : 0), 0, 1), sweep: Math.min(1, 1 / tan(wall ? 47 : A) / 0.92) };
}

/** one plain sentence about how the wave breaks */
export function breakWords(p) {
  const top = p.why.find(x => x[1] > 0.45 && x[0] !== "offshore"), k = top && top[0], s = p.side;
  if (p.kind === "clean") return p.q >= 8.5 ? `Likely breaks ${s} with a long, open face all the way in.` : `Likely breaks ${s} with a long open face.`;
  if (p.kind === "fair") return `Likely breaks ${s}, with ${p.sections.length > 1 ? "a couple of fast sections" : "one fast section"} you have to race.`;
  const why = { big: "it's bigger than this reef usually holds", lines: "the swell comes in long straight lines, so the whole wall breaks at once", lowtide: "the tide is low, so it breaks fast and steep", onshore: "wind and chop make it crumble all along the line", crossing: "swells from different directions break it into short peaks", small: "there isn't enough swell to hold a shape" }[k];
  return p.kind === "short" ? `Likely a short ride to the ${s}, then the wall ahead closes out${why ? ": " + why : ""}.` : `Likely closes out fast${why ? ": " + why : ", with very little open face to ride"}.`;
}
