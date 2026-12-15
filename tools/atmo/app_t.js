// the real page: sound on/off must not change a single rendered pixel; the sound runs from the page's own loop
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  const hash = () => p.evaluate(() => { const a = window.__app, PR = a.R.scene.presets, out = [];
    for (const k of ['trail', 'dense', 'glade']) { a.S.time = 0; window.__pf.frame(PR[k]); const d = window.__pf.png(1); let h = 0; for (let i = 0; i < d.length; i++) h = (h * 31 + d.charCodeAt(i)) | 0; out.push(h); } return out; });
  const h0 = await hash();
  const st = await p.evaluate(async () => { const a = window.__app; const ok = await a.atmo.enable(a.scene(), a.R, a.S); return { ok, state: a.atmo.state, status: a.atmo.status, ctx: a.atmo.ctx.state }; });
  console.log('enable', JSON.stringify(st));
  await p.waitForTimeout(6000); // the page's own loop ticks the sound (desktop camera)
  const s1 = await p.evaluate(() => { const a = window.__app, s = a.atmo.stats(); return { ctx: a.atmo.ctx.state, t: s.t, voices: s.voices, beds: s.beds, plays: s.plays, events: s.events, tick: s.tickMean, zone: s.zone, synth: s.synthMs, bake: s.bakeMs, load: a.atmo.loadMs, MB: s.bytes / 1048576 }; });
  console.log('running', JSON.stringify(s1));
  const h1 = await hash();
  console.log('identical frames with sound on:', JSON.stringify(h0) === JSON.stringify(h1), h0, h1);
  // the Sound panel renders its map and stats
  const pan = await p.evaluate(() => { document.getElementById('tabS').click(); return new Promise((r) => setTimeout(() => r(document.getElementById('tSound').innerText.slice(0, 900)), 700)); });
  console.log(pan);
  await p.evaluate(() => { document.getElementById('tabS').click(); });
  await p.screenshot({ path: '/tmp/claude-0/s/584321757176/scratchpad/atmo/panel.png', fullPage: false });
  // off: the context is closed and nothing remains
  const off = await p.evaluate(async () => { const a = window.__app, c = a.atmo.ctx; a.atmo.disable(); await new Promise((r) => setTimeout(r, 300)); return { state: a.atmo.state, ctx: c.state, eco: !!a.atmo.eco }; });
  console.log('off', JSON.stringify(off));
  console.log('errors', logs);
  await b.close();
})();
