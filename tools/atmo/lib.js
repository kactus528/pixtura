// Offline harness for the atmospheric sound experiment: the real modules in Chromium, rendered through an
// OfflineAudioContext (deterministic, faster than real time), stepped every 1/60 s like the frame loop.
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const ROOT = process.env.ROOT || '/home/user/pixel-art-renderer';
async function open() {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage();
  const MT = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.txt': 'text/plain' };
  await p.route('http://localhost:8765/**', (rt) => { const u = new URL(rt.request().url()), f = path.join(ROOT, decodeURIComponent(u.pathname));
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) return rt.fulfill({ status: 404, body: '' });
    rt.fulfill({ status: 200, contentType: MT[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) }); });
  const logs = []; p.on('pageerror', (e) => logs.push(e.message)); p.on('console', (m) => logs.push(m.type() + ': ' + m.text().slice(0, 400)));
  await p.goto('http://localhost:8765/tools/atmo/blank.html');
  await p.evaluate(async () => {
    const E = await import('/src/sound/engine.js'), B = await import('/src/battlefield.js');
    window.__scene = B.buildBattlefieldScene({ layout: 'forest', population: 500 }); window.__E = E;
  });
  return { b, p, logs };
}
// scenario: { dur, hour, wind, overcast, rain, walker, voices, seed, path: 'js source of (t) => ({pos,yaw,pitch,feet})', events: 'js source of (t, at) => void' }
async function render(p, sc) {
  return p.evaluate(async (sc) => {
    const sr = 48000, ctx = new OfflineAudioContext(2, Math.round(sr * sc.dur), sr), scene = window.__scene;
    const at = new window.__E.Atmosphere({ walker: !!sc.walker, voices: sc.voices || 8, rain: sc.rain || 0, seed: sc.seed || 7, reverb: sc.reverb !== false, birds: sc.birds !== false, insects: sc.insects !== false, wind: sc.windOn !== false, steps: sc.steps !== false });
    at.yieldFn = () => Promise.resolve();
    const S = { hour: sc.hour ?? 15.5, wind: sc.wind ?? 0.6, overcast: sc.overcast || 0, snow: 0, population: 500, time: 0 };
    const t0 = performance.now(); await at.enable(scene, null, S, ctx); const loadMs = performance.now() - t0;
    const path = eval(sc.path), ev = sc.events ? eval(sc.events) : null, H = scene.bf.H, log = [], samples = [];
    let tickMs = 0, ticks = 0, maxTick = 0;
    const step = (t) => {
      S.time = t; const P = path(t, H), cy = Math.cos(P.yaw), sy = Math.sin(P.yaw), cp = Math.cos(P.pitch || 0), sp = Math.sin(P.pitch || 0);
      const fwd = [-sy * cp, sp, -cy * cp], up = [sy * sp, cp, cy * sp];
      if (ev) ev(t, at, S);
      const a = performance.now(); at.tick({ pos: P.pos, fwd, up }, P.feet || null, S); const ms = performance.now() - a; tickMs += ms; ticks++; maxTick = Math.max(maxTick, ms);
      if (Math.floor(t * 2) !== Math.floor((t - 1 / 60) * 2)) { const s = at.stats(); samples.push({ t: +t.toFixed(2), life: +s.life.toFixed(2), voices: s.voices, singing: s.singing, iq: s.insectsQuiet, zone: s.zone, mask: +s.mask.toFixed(1), w: s.walker ? +s.walker.d.toFixed(1) : null, ws: s.walker ? s.walker.state : '', surf: s.surf, E: +s.exertion.toFixed(2) }); }
    };
    for (let t = 1 / 60; t < sc.dur - 0.02; t += 1 / 60) { const tt = t; ctx.suspend(tt).then(() => { step(ctx.currentTime); ctx.resume(); }); }
    const r0 = performance.now(), buf = await ctx.startRendering(), renderMs = performance.now() - r0;
    const enc = (a) => { const i16 = new Int16Array(a.length); for (let i = 0; i < a.length; i++) i16[i] = Math.max(-32768, Math.min(32767, Math.round(a[i] * 32767))); let s = ''; const u8 = new Uint8Array(i16.buffer); for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768)); return btoa(s); };
    const st = at.stats(), L = buf.getChannelData(0), R = buf.getChannelData(1);
    return { sr, L: enc(L), R: enc(R), loadMs, renderMs, tickMean: tickMs / ticks, maxTick, ticks, stats: st, log: at.eco.log.slice(-200), samples, synthMs: at.raw.ms, bakeMs: at.bakeMs, events: at.eco.events, fastMs: at.st.fastMs.slice(), slowMs: at.st.slowMs.slice(), allTicks: at.st.tick.slice() };
  }, sc);
}
function wav(file, r) {
  const L = Buffer.from(r.L, 'base64'), R = Buffer.from(r.R, 'base64'), n = L.length / 2, d = Buffer.alloc(n * 4);
  for (let i = 0; i < n; i++) { d.writeInt16LE(L.readInt16LE(i * 2), i * 4); d.writeInt16LE(R.readInt16LE(i * 2), i * 4 + 2); }
  const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + d.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(r.sr, 24); h.writeUInt32LE(r.sr * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(d.length, 40);
  fs.writeFileSync(file, Buffer.concat([h, d]));
}
// levels per window: RMS dBFS L/R and peak
function levels(r, win = 1) {
  const L = Buffer.from(r.L, 'base64'), R = Buffer.from(r.R, 'base64'), n = L.length / 2, W = Math.round(r.sr * win), out = [];
  for (let s = 0; s + W <= n; s += W) { let l = 0, rr = 0, pk = 0; for (let i = s; i < s + W; i++) { const a = L.readInt16LE(i * 2) / 32768, b = R.readInt16LE(i * 2) / 32768; l += a * a; rr += b * b; pk = Math.max(pk, Math.abs(a), Math.abs(b)); }
    out.push({ t: s / r.sr, L: 10 * Math.log10(l / W + 1e-12), R: 10 * Math.log10(rr / W + 1e-12), pk: 20 * Math.log10(pk + 1e-9) }); }
  return out;
}
module.exports = { open, render, wav, levels };
