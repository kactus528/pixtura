process.env.SCENE = 'forest';
const { open, measure } = require('./pf_lib.js'); const fs = require('fs');
(async () => { const { b, p, logs } = await open(500); const opt = await p.evaluate(() => JSON.parse(JSON.stringify(window.__app.S.bfOpt)));
  const out = [];
  for (const rep of [0, 1]) for (const ug of [false, true]) for (const pose of ['trail', 'dense', 'glade']) {
    const t = await measure(p, pose, { arch: 'direct', align: 1, cellAnchor: 0.5, bfOpt: { ...opt, understory: ug } }, 5);
    const st = await p.evaluate(() => window.__app.R.ugStats);
    out.push({ rep, ug, pose, ms: t.ms, seg: t.seg, tris: t.tris, plants: st && st.plants, cards: st && st.cards });
    console.log(rep, ug, pose, t.ms, JSON.stringify(t.seg), t.tris, st && st.plants);
  }
  // fragments per internal pixel, understory on
  const fr = await p.evaluate(() => { const a = window.__app, R = a.R, out = {}; a.S.bfOpt.understory = true;
    for (const k of ['trail', 'dense', 'glade']) { const P = R.scene.presets[k]; window.__pf.frame(P); const v = window.__pf.eyes(P); const r = R.bfCountFragments(v, a.S); const px = r.raster.pixels; out[k] = Object.fromEntries(['ground', 'bark', 'leaves', 'understory'].map((c) => [c, [+(r.raster[c] / px).toFixed(3), +(r.out[c] / px).toFixed(3)]])); }
    return out; });
  console.log(JSON.stringify(fr));
  fs.writeFileSync('ug/cost.json', JSON.stringify({ out, fr }, null, 1));
  console.log('errors', logs.length, logs.slice(0, 2)); await b.close(); })();
