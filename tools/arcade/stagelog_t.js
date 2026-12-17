// The stage log: built from the campaign's state, saved through app.saveLog (stubbed here) when the stage makes no
// progress for 2 minutes and when the stage is left.
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'village';
  const { b, p, logs } = await open(100);
  await p.waitForFunction(() => window.__app.zl().active, null, { timeout: 300000 });
  await p.keyboard.press('p');
  const r = await p.evaluate(() => {
    const a = window.__app, zl = a.zl(), Z = zl.state, cam = a.cam, saved = [];
    window.__saved = saved; window.claude = { use: async () => ({ doc: (path) => ({ set: async (d) => { saved.push({ path, kind: d.kind, text: d.text }); } }) }) };
    const step = (s) => { for (let i = 0; i < s * 20; i++) { cam.yaw = Z.pl.rig.yaw; zl.deskStep(0.05); } };
    step(125); // standing at the start, the pistol not taken: two minutes with no progress
    zl.campLog('manual check');
    return { n: saved.length };
  });
  await new Promise((r) => setTimeout(r, 500));
  const saved = await p.evaluate(() => window.__saved);
  console.log(JSON.stringify(r), saved.length); for (const s of saved) console.log('---', s.path, s.kind, '\n' + s.text);
  console.log(logs.filter((l) => /error/i.test(l)).slice(0, 5).join('\n'));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
