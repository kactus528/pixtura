// The Arcade stages run with automatic internal resolution (the Zombie Lab sandbox keeps its own setting), and the
// stage log carries the frame rate and the resolution.
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'ravine';
  const { b, p } = await open(100);
  await p.waitForFunction(() => window.__app.zl().active, null, { timeout: 300000 });
  const r = await p.evaluate(async () => { const a = window.__app, zl = a.zl(), saved = [];
    window.claude = { use: async () => ({ doc: () => ({ set: async (d) => { saved.push(d.text); } }) }) };
    zl.campLog('check'); await new Promise((r) => setTimeout(r, 300));
    return { mode: a.AR.cfg.mode, hz: a.AR.cfg.hz, camp: !!zl.state.camp, last: saved.length ? saved[0].split('\n').pop() : null }; });
  console.log(JSON.stringify(r));
  console.log(r.mode === 'auto' && r.hz === 36 && r.last && r.last.startsWith('frames:') ? 'OK' : 'FAIL');
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
