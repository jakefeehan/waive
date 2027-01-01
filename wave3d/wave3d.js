// The 3D wave on the Today tab: buttons, movie controls, looking around, and keeping it smooth on slower devices.
// index.html calls mount(box, api) the first time the section scrolls into view.
import { Engine, TIERS } from "./engine.js";
import { breakWords } from "./break.js";

const FT = 0.3048, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), VIEWS = [["eyes", "Your eyes"], ["behind", "Behind you"], ["side", "From the side"]];
const ICON = { play: '<path d="M8 5.5v13l11-6.500z" fill="currentColor"/>', pause: '<path d="M8 5.500v13M16 5.500v13" stroke="currentColor" stroke-width="3.400" stroke-linecap="round"/>', again: '<path d="M5 12a7 7 0 1 0 2.300-5.200M5 4.500v3.800h3.800" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/>', big: '<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/>', close: '<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.400" stroke-linecap="round"/>' };
const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;

const HTML = `
<div class="w3d-stage">
  <canvas tabindex="0" role="img"></canvas>
  <svg class="w3d-mark" aria-hidden="true"><path/><g><rect rx="6" height="24"/><text></text></g><g><rect rx="6" height="24"/><text></text></g></svg>
  <div class="w3d-cap"><b></b><span></span></div>
  <div class="w3d-wind" role="img" hidden><svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="12.5" fill="none" stroke="currentColor" stroke-opacity=".35"/><path d="M14 4.500l5.500 8h-3.700v10.500h-3.600v-10.500h-3.700z" fill="currentColor"/></svg><span><b></b><span></span></span></div>
  <button type="button" class="w3d-ic w3d-big" aria-label="Fill the screen" title="Fill the screen"></button>
  <button type="button" class="w3d-reset" hidden>Look ahead again</button>
  <div class="w3d-msg"><p>Building your wave…</p><button type="button" hidden>Try again</button></div>
</div>
<div class="w3d-bar">
  <button type="button" class="w3d-ic w3d-play" aria-label="Play"></button>
  <div class="w3d-track"><input type="range" min="0" max="1" step="0.001" value="0" aria-label="Moment in the ride"><div class="w3d-chap"></div></div>
</div>
<div class="w3d-opts">
  <div class="runseg w3d-views" role="group" aria-label="Where to watch from"></div>
  <div class="runseg w3d-sizes" role="group" aria-label="Wave size"></div>
  <div class="runseg w3d-stance" role="group" aria-label="Your stance"><button type="button" data-k="regular" title="Left foot forward">Regular</button><button type="button" data-k="goofy" title="Right foot forward">Goofy</button></div>
  <button type="button" class="w3d-slow" aria-pressed="false">Slow-mo</button>
  <label class="w3d-h">Your height <select></select></label>
</div>
<p class="muted w3d-note" hidden></p>
<details class="w3d-real"><summary>How real is this?</summary>
  <p><b>From the forecast:</b> the wave's height, period and direction, the wind and chop, the clouds, where the sun is, and the wetsuit for today's water temperature. The surfer is your height on your board, so what you see next to the wave is to scale.</p>
  <p><b>The breaking wave:</b> its shape and the speed of its water come from a real water simulation of a wave running up a gentle reef until it breaks. That was run ahead of time on a computer, because it takes far too long to run in a web page. What you see is its result, stretched to today's wave size.</p>
  <p><b>How it breaks:</b> this follows the wave's rating at Tourmaline, taken for the board that suits it best, so picking another board doesn't change the ocean. In good conditions the wave peels left or right at a speed a surfer can keep up with. In fair conditions it has faster sections to race. In poor conditions a long wall comes down almost at once, which surfers call a close-out. Size, tide, wind and swell change how that looks. The speeds come from published surf research.</p>
  <p><b>Worked out live on your device:</b> rays of light are traced through the water for reflections, the color of the wave and the glow at the lip. Light is also traced as it bounces between the water, the board and the surfer, and as it passes through clouds, haze and spray. Foam is carried by a fluid simulation running on the water's surface.</p>
  <p><b>Simplified so it runs smoothly:</b> the simulation is a slice through the wave, and the 3D wave is that slice repeated along its length at different moments. The rays see a simpler version of the surfer. Bounced light is traced only around the surfer and the wave, and estimated on shore. The lumps in the whitewater and the drops of spray are generated, not simulated.</p>
  <p><b>Not measured:</b> the exact reef under the wave. How and which way it breaks is an estimate from the rating, wind, tide, swell and that research, so a real wave can do something else. Also not measured: other surfers, and the buildings on shore, which are made up. The coastline itself follows the real one.</p>
</details>`;

export async function mount(box, api) {
  box.innerHTML = HTML; const q = s => box.querySelector(s), stage = q(".w3d-stage"), msg = q(".w3d-msg"), msgP = q(".w3d-msg p"), msgB = q(".w3d-msg button"), range = q("input"), chap = q(".w3d-chap"), play = q(".w3d-play"), mark = q(".w3d-mark"), reset = q(".w3d-reset"), windEl = q(".w3d-wind"), windA = q(".w3d-wind path"), bigB = q(".w3d-big"), slowB = q(".w3d-slow");
  let cv = q("canvas"), e = null, raf = 0, last = 0, seen = true, dirty = true, dead = false, scrub = false, full = false, times = [], slow = false, settled = 0;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches; let playing = !calm;
  const st = { view: "side", size: "set" }; { const v = api.load("waive.view3d"); if (VIEWS.some(x => x[0] === v)) st.view = v; }
  const phone = matchMedia("(max-width: 760px)").matches || matchMedia("(pointer: coarse)").matches, weak = (navigator.deviceMemory || 8) <= 3; let tier = weak ? "low" : phone ? "mid" : "high";
  const say = (t, retry) => { msg.hidden = !t; if (t) msgP.textContent = t; msgB.hidden = !retry; };
  // developer switches: ?w3dq=0..10 forces how good the wave is, ?w3dside=left or right forces which way it breaks
  const ask = new URLSearchParams(location.search), force = ask.get("w3dq"), side = { left: -1, right: 1 }[ask.get("w3dside")], read = () => { const c = api.conditions(); if (force != null && force !== "" && isFinite(force)) c.brk = Object.assign({}, c.brk, { quality: clamp(+force, 0, 10), forced: true }); if (side) c.brk = Object.assign({}, c.brk, { peel: side }); return c; };
  let C = read();
  const board = () => { const b = api.board(); return { key: b.key, len: b.lenFt * FT, width: b.widthFt * FT }; };

  async function start() {
    say("Building your wave…"); cancelAnimationFrame(raf); raf = 0; if (e) { try { e.dispose(); } catch (x) {} e = null; const n = cv.cloneNode(); cv.replaceWith(n); cv = n; } wire();
    const t = document.createElement("canvas").getContext("webgl2"); if (!t) { dead = true; say("This browser can't show 3D graphics (it needs WebGL 2). The rest of the forecast works as normal."); return; } const lose = t.getExtension("WEBGL_lose_context"); if (lose) lose.loseContext();
    try { e = await Engine.create(cv, { view: st.view, size: st.size, heightIn: api.height(), goofy: api.stance() === "goofy", tier, board: board(), off: (ask.get("w3doff") || "").split(",").filter(Boolean) }); }
    catch (x) { console.warn("3D wave:", x); dead = true; say("The 3D wave couldn't start on this device. The rest of the forecast works as normal.", true); return; }
    dead = false; e.setConditions(C); fit(); if (calm) e.seek(Math.min(e.movie.tRide + 3.4, e.movie.tHit + 0.5)); chapters(); paint(); draw(0); say(""); times = []; settled = 0; kick();
  }
  function wire() {
    cv.addEventListener("webglcontextlost", ev => { ev.preventDefault(); dead = true; cancelAnimationFrame(raf); raf = 0; say("The 3D wave stopped because the graphics chip was needed elsewhere.", true); });
    let p = null; cv.addEventListener("pointerdown", ev => { if (!e || ev.button) return; p = { x: ev.clientX, y: ev.clientY, id: ev.pointerId }; cv.setPointerCapture(ev.pointerId); cv.classList.add("grab"); });
    cv.addEventListener("pointermove", ev => { if (!p || ev.pointerId !== p.id) return; look(ev.clientX - p.x, ev.clientY - p.y); p.x = ev.clientX; p.y = ev.clientY; }); const up = () => { p = null; cv.classList.remove("grab"); }; cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    cv.addEventListener("keydown", ev => { const k = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 25], ArrowDown: [0, -25] }[ev.key]; if (k) { look(...k); ev.preventDefault(); } else if (ev.key === " ") { toggle(); ev.preventDefault(); } });
    cv.addEventListener("wheel", ev => { if (!full || !e || st.view === "eyes") return; ev.preventDefault(); e.zoom = clamp(e.zoom * Math.exp(ev.deltaY * 0.0012), 0.45, 3); reset.hidden = false; poke(); }, { passive: false });
  }
  function look(dx, dy) { if (!e) return; const s = (st.view === "eyes" ? 1.5 : 3) / Math.max(320, stage.clientWidth); e.yaw -= dx * s; e.pitch = st.view === "eyes" ? clamp(e.pitch + dy * s, -0.9, 0.9) : clamp(e.pitch - dy * s, -1.1, 0.2); reset.hidden = false; poke(); }
  const poke = () => { dirty = true; kick(); }, kick = () => { if (!raf && e && !dead && seen && !document.hidden && (playing || dirty)) { last = 0; raf = requestAnimationFrame(tick); } };
  function fit() { const r = stage.getBoundingClientRect(); if (r.width < 10 || !e) return; e.resize(r.width, r.height, Math.min(window.devicePixelRatio || 1, 2)); }
  function draw(dt) { if (dt) { e.t += dt; if (e.t >= e.movie.dur) e.seek(0); } e.frame(dt); if (!scrub) range.value = e.t / e.movie.dur; const s = e.movie.stage(e.t); if (s !== draw.s) { draw.s = s; chap.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-current", i === s)); range.setAttribute("aria-valuetext", e.movie.chapters[s][0]); } marker(); wind(); }
  function tick(now) {
    raf = 0; if (!e || dead || !seen || document.hidden) return; const ms = last ? now - last : 16.7; last = now; dirty = false; draw(playing ? Math.min(ms, 60) / 1000 * (slow ? 0.35 : 1) : 0); if (playing && !scrub) pace(ms); if (playing) raf = requestAnimationFrame(tick);
  }
  // Keep it smooth: if frames take too long, draw fewer pixels first, then switch to a simpler scene.
  function pace(ms) {
    if (ms > 400) return; times.push(ms); if (times.length < 45) return; const s = times.slice().sort((a, b) => a - b), mid = s[22]; box.dataset.fps = Math.round(1000 / mid); times = [];
    if (mid < 21) { settled++; return; } const floor = TIERS[tier].mp * 0.5; if (e.budget > floor * 1.05) { e.budget = Math.max(floor, e.budget * clamp(17 / mid, 0.55, 0.88)); fit(); }
    else if (tier !== "low") { tier = tier === "high" ? "mid" : "low"; const t = e.t, y = [e.yaw, e.pitch, e.zoom]; start().then(() => { if (e) { e.seek(t, true); [e.yaw, e.pitch, e.zoom] = y; } }); }
    else if (e.budget > 0.17) { e.budget *= 0.8; fit(); } else if (mid > 110) { setPlay(false); note("This device is too slow to play the movie smoothly, so it is paused. You can still drag the slider and look around."); }
  }
  // a ruler beside the surfer in the side view: the wave next to you standing up straight, both measured from the bottom of the wave
  function marker() {
    const m = e.movie, S = e.sea, on = st.view === "side" && e.t > m.tPop + 0.5 && e.t < m.tKick + 0.2; mark.style.display = on ? "" : "none"; if (!on) return;
    const p = m.spot(e.t), cx = S.crestX(p.z, e.t); let hi = -9, hx = cx, lo = 9; for (let x = cx - 1.5 * S.H; x < cx + 2 * S.H; x += 0.1) { const h = S.height(x, p.z, e.t); if (h > hi) { hi = h; hx = x; } } for (let x = hx; x < hx + 6 * S.H; x += 0.1) lo = Math.min(lo, S.height(x, p.z, e.t));
    const W = stage.clientWidth, H = stage.clientHeight, P = (y, z) => { const a = e.project({ clone() { return new p.constructor(p.x, y, z); } }); return [a.x * W, a.y * H, a.front]; }, z1 = p.z + S.peel * 1.75, z2 = z1 + S.peel * Math.max(0.75, 64 / W * 6.5), a = P(lo, z1), b = P(hi, z1), c = P(lo, z2), d = P(lo + api.height() * 0.0254, z2);
    if (![a, b, c, d].every(v => v[2])) { mark.style.display = "none"; return; } const f = v => v.toFixed(1), bar = (u, v) => `M${f(u[0])} ${f(u[1])}L${f(v[0])} ${f(v[1])}M${f(v[0] - 7)} ${f(v[1])}h14`; mark.firstElementChild.setAttribute("d", bar(a, b) + bar(c, d) + `M${f(a[0])} ${f(a[1])}L${f(c[0])} ${f(c[1])}`);
    [[b, `Wave ${(S.H / FT).toFixed(1)} ft`], [d, `You ${api.fmtIn(api.height())}`]].forEach(([at, t], i) => { const g = mark.children[i + 1], tx = g.children[1]; if (tx.textContent !== t) { tx.textContent = t; g.w = tx.getComputedTextLength() + 16; g.children[0].setAttribute("width", g.w); } const x = a[0] < e.project(p).x * W ? at[0] - g.w + 14 : at[0] - 14, y = i ? Math.max(a[1], c[1]) + 9 : at[1] - 32; g.setAttribute("transform", `translate(${f(clamp(x, 6, W - g.w - 6))} ${f(y)})`); });
  }
  // the wind arrow points where the wind is blowing to, as if laid flat on the water: up is away from you, down is toward you. It turns as the view turns.
  function wind() {
    const w = C.wind; if (!w || !w.from) return; const m = e.cam.matrixWorld.elements, to = (C.windDir + 180 - 70) * Math.PI / 180, a = Math.round((to - Math.atan2(-m[10], -m[8])) * 180 / Math.PI); // +x is toward the beach (70 degrees), +z is south
    if (a !== wind.a) { wind.a = a; windA.setAttribute("transform", `rotate(${a} 14 14)`); }
  }
  function windWords() {
    const w = C.wind; windEl.hidden = !w; if (!w) return; windA.style.display = w.from ? "" : "none"; const top = w.mph < 1 ? "No wind" : `${w.mph} mph${w.from ? " from " + w.from : ""}`, low = w.kind; windEl.querySelector("b").textContent = top; const s = windEl.querySelector("span span"); s.textContent = low; s.hidden = !low;
    windEl.setAttribute("aria-label", w.mph < 1 ? "No wind" : `Wind ${w.mph} miles an hour${w.from ? " from the " + w.from : ""}${low ? ", " + low.toLowerCase() : ""}`);
  }
  const note = t => { const n = q(".w3d-note"); n.hidden = !t; n.textContent = t || ""; };
  function seg(sel, items, cur, fn) { const el = q(sel); el.innerHTML = items.map(([k, l]) => `<button type="button" data-k="${k}" aria-pressed="${k === cur}">${l}</button>`).join(""); el.querySelectorAll("button").forEach(b => b.onclick = () => fn(b.dataset.k)); }
  function chapters() { const m = e.movie; chap.innerHTML = m.chapters.map((c, i) => `<button type="button" style="flex:${((m.chapters[i + 1] ? m.chapters[i + 1][1] : m.dur) - c[1]).toFixed(2)} 1 0">${c[0]}</button>`).join(""); draw.s = -1; chap.querySelectorAll("button").forEach((b, i) => b.onclick = () => { e.seek(e.movie.chapters[i][1] + 0.02); poke(); }); }
  function setPlay(v) { playing = v; play.innerHTML = svg(v ? "pause" : "play"); play.setAttribute("aria-label", v ? "Pause" : "Play"); times = []; kick(); }
  const toggle = () => { if (!playing && e && e.t >= e.movie.dur - 0.05) e.seek(0); setPlay(!playing); };
  // a good wave can still be wrong for the board you picked, and the other way round: say so, because the wave is drawn the same either way
  function boardFit() {
    const b = C.brk, B = api.board(); if (!b || b.mine == null || b.forced || b.quality < 5 || b.quality - b.mine < 2) return ""; const why = C.faceFt < B.likes[0] ? "small" : C.faceFt > B.likes[1] ? "big" : "";
    const who = B.skill === "intermediate" ? `your ${B.name}` : `${B.skill === "advanced" ? "an" : "a"} ${B.skill} surfer on a ${B.name}`; return `${b.quality >= 7 ? "Good" : "Decent"} wave, but ${why ? `${why} for ${who}` : `not the best match for ${who}`}.`;
  }
  function paint() {
    windWords();
    const ft = st.size === "set" ? C.setFt : C.faceFt, f = x => x.toFixed(1), r = ft * 12 / api.height();
    seg(".w3d-views", VIEWS, st.view, k => { st.view = k; api.save("waive.view3d", k); if (e) e.set("view", k); reset.hidden = true; paint(); poke(); });
    seg(".w3d-sizes", [["typical", `Typical ${f(C.faceFt)} ft`], ["set", `Set wave ${f(C.setFt)} ft`]], st.size, k => { st.size = k; if (e) { e.set("size", k); chapters(); } paint(); poke(); });
    box.querySelectorAll(".w3d-stance button").forEach(b => { b.setAttribute("aria-pressed", b.dataset.k === api.stance()); b.onclick = () => { api.setStance(b.dataset.k); if (e) e.set("goofy", b.dataset.k === "goofy"); paint(); poke(); }; });
    const h = q(".w3d-h select"); if (!h.length) for (let i = 54; i <= 80; i++) h.add(new Option(api.fmtIn(i), i)); h.value = api.height(); h.onchange = () => api.setHeight(+h.value);
    q(".w3d-cap b").textContent = `${st.size === "set" ? "Set wave" : "Typical wave"}, ${f(ft)} ft`; const rel = r < 0.2 ? "ankle high on you" : r < 0.34 ? "knee high on you" : r < 0.47 ? "thigh high on you" : r < 0.6 ? "waist high on you" : r < 0.74 ? "chest high on you" : r < 0.87 ? "shoulder high on you" : r < 1.08 ? "about as tall as you" : `${r.toFixed(1)} times your height`;
    q(".w3d-cap span").textContent = rel; cv.setAttribute("aria-label", `3D wave at Tourmaline, ${f(ft)} feet, ${rel}. ${C.text}. Drag or use the arrow keys to look around, space to play or pause.`);
    const n = [C.text + "."], P = e && e.sea && e.sea.plan; if (P) n.push(breakWords(P)); const fit = boardFit(); if (fit) n.push(fit); if (C.sample) n.push("These are made-up sample numbers because the live wave forecast didn't load."); if (ft * FT < 0.25) n.push("That is almost flat, so it is drawn a little bigger than it is."); if (e && e.borrowed) n.push(C.now ? "It's dark right now, so this uses morning light." : "It's dark at that hour, so this uses morning light."); if (!C.cloudsKnown) n.push("The cloud forecast didn't load, so the clouds are a guess."); note(n.join(" "));
  }
  play.onclick = toggle; range.oninput = () => { scrub = true; if (e) { e.seek(range.value * e.movie.dur, true); poke(); } }; range.onchange = () => { scrub = false; if (e) { e.seek(range.value * e.movie.dur); poke(); } };
  slowB.onclick = () => { slow = !slow; slowB.setAttribute("aria-pressed", slow); }; reset.onclick = () => { e.yaw = e.pitch = 0; e.zoom = 1; reset.hidden = true; poke(); }; msgB.onclick = () => start();
  const hold = document.createElement("div"); // keeps the gap in the page while the panel is moved out to cover the screen
  const setFull = v => { if (v && !full) { hold.style.height = box.offsetHeight + "px"; box.replaceWith(hold); document.body.append(box); } else if (!v && full) { hold.replaceWith(box); } full = v; box.classList.toggle("w3d-full", v); document.documentElement.classList.toggle("w3d-lock", v); bigB.innerHTML = svg(v ? "close" : "big"); const l = v ? "Back to the page" : "Fill the screen"; bigB.title = l; bigB.setAttribute("aria-label", l); fit(); poke(); };
  bigB.onclick = () => { const y = scrollY; setFull(!full); if (!full) scrollTo(0, y); bigB.focus({ preventScroll: true }); }; addEventListener("keydown", ev => { if (full && ev.key === "Escape") setFull(false); });
  new ResizeObserver(() => { fit(); poke(); }).observe(stage); new IntersectionObserver(es => { seen = es[es.length - 1].isIntersecting; if (seen) poke(); }, { rootMargin: "60px" }).observe(stage); document.addEventListener("visibilitychange", () => { times = []; kick(); });
  setFull(false); setPlay(playing); paint(); await start();
  return {
    /** the forecast, the hour, the board, the height or the stance changed on the page */
    update() { C = read(); if (e && !dead) { const b = board(), o = e.o; if (JSON.stringify(o.board) !== JSON.stringify(b)) o.board = b; o.heightIn = api.height(); o.goofy = api.stance() === "goofy"; e.setConditions(C); chapters(); } paint(); poke(); },
    get engine() { return e; }, get state() { return { playing, tier, seen, dead, w: e && e.w, h: e && e.h, budget: e && e.budget, fps: box.dataset.fps }; }, pause: () => setPlay(false), play: () => setPlay(true)
  };
}
