// The settings finder's result applies to every scene: with a profile saved, the Forest Walk, the Zombie Lab sandbox
// and an Arcade stage all use its art rows, multiplier, frame-rate target and automatic resolution; once forgotten, the
// page's own settings come back.
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(100);
  await p.waitForFunction(() => window.__app, null, { timeout: 300000 });
  const st = () => p.evaluate(() => { const a = window.__app; return { scene: a.scene().name, art: a.S.artRows, ss: a.S.alignSS, hz: a.AR.cfg.hz, mode: a.AR.cfg.mode }; });
  const go = async (name, zl) => { await p.evaluate((n) => new Promise((r) => window.__app.loadScene(n, r)), name); if (zl) await p.waitForFunction(() => window.__app.zl().active, null, { timeout: 300000 }); return st(); };
  const before = await st();
  await p.evaluate(() => window.__app.saveProfile({ art: 320, ss: 2, rows: 640, hz: 72 }));
  const r = { before, forest: await go('forest'), zombie: await go('zombie', true), village: await go('village', true) };
  await p.evaluate(() => { document.getElementById('finderClear').click(); });
  r.forgot = await st(); r.forest2 = await go('forest');
  console.log(JSON.stringify(r, null, 0));
  const P = (x) => x.art === 320 && x.ss === 2 && x.hz === 72 && x.mode === 'auto';
  const ok = P(r.forest) && P(r.zombie) && P(r.village) && r.forest2.art === before.art && r.forest2.ss === before.ss && r.forest2.hz === before.hz && r.forest2.mode === before.mode;
  console.log(ok ? 'OK' : 'FAIL');
  const errs = logs.filter((l) => /error/i.test(l)); if (errs.length) console.log('page errors:', errs.slice(0, 5).join('\n'));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
