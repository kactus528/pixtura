// Two finder results per headset, one per map type: with a forest result and a terrain result saved, the Forest Walk,
// the Zombie Lab sandbox and the Woods use the forest one and the Ravine the terrain one; an older single result
// counts as the terrain one; once forgotten, the page's own settings come back.
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(100);
  await p.waitForFunction(() => window.__app, null, { timeout: 300000 });
  const st = () => p.evaluate(() => { const a = window.__app; return { kind: a.kindOf(), art: a.S.artRows, ss: a.S.alignSS, hz: a.AR.cfg.hz, mode: a.AR.cfg.mode }; });
  const go = async (name, zl) => { await p.evaluate((n) => new Promise((r) => window.__app.loadScene(n, r)), name); if (zl) await p.waitForFunction(() => window.__app.zl().active, null, { timeout: 300000 }); return st(); };
  const before = await st();
  const legacy = await p.evaluate(() => { localStorage.setItem('pixtura.finder.v1', JSON.stringify({ [navigator.userAgent]: { art: 200, ss: 2, rows: 400, hz: 36 } }));
    const a = window.__app; return { forest: a.loadProfile('forest'), terrain: a.loadProfile('terrain') }; });
  await p.evaluate(() => { const a = window.__app; a.saveProfile({ art: 320, ss: 2, rows: 640, hz: 72 }, 'forest'); a.saveProfile({ art: 220, ss: 3, rows: 660, hz: 36 }, 'terrain'); });
  const r = { before, legacy, forest: await go('forest'), zombie: await go('zombie', true), woods: await go('woods', true), ravine: await go('ravine', true), forest3: await go('forest') };
  await p.evaluate(() => { document.getElementById('finderClearForest').click(); });
  r.forgot = await st(); r.ravine2 = await go('ravine', true); r.forest2 = await go('forest');
  console.log(JSON.stringify(r));
  const F = (x) => x.kind === 'forest' && x.art === 320 && x.ss === 2 && x.hz === 72 && x.mode === 'auto';
  const T = (x) => x.kind === 'terrain' && x.art === 220 && x.ss === 3 && x.hz === 36 && x.mode === 'auto';
  const back = (x) => x.art === before.art && x.ss === before.ss && x.hz === before.hz && x.mode === before.mode;
  const ok = !r.legacy.forest && r.legacy.terrain && r.legacy.terrain.art === 200 && F(r.forest) && F(r.zombie) && F(r.woods) && T(r.ravine) && F(r.forest3) && back(r.forgot) && T(r.ravine2) && back(r.forest2);
  console.log(ok ? 'OK' : 'FAIL');
  const errs = logs.filter((l) => /error/i.test(l)); if (errs.length) console.log('page errors:', errs.slice(0, 5).join('\n'));
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
