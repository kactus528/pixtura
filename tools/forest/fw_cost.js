// Forest Walk frame cost at Quest-2-like eyes (SwiftShader: relative only) + a still per preset
process.env.SCENE = 'forest';
const { open, measure } = require('./pf_lib.js'); const fs = require('fs');
(async () => {
  const { b, p, logs } = await open(500); const out = [];
  const V = { head: { arch: 'direct', align: 0, pixelHeight: 270 }, gravW: { arch: 'direct', align: 1, cellAnchor: 0 }, gravA: { arch: 'direct', align: 1, cellAnchor: 0.5 },
    gravAclassic: { arch: 'direct', align: 1, cellAnchor: 0.5, bfOpt: null }, gravD: { arch: 'deferred', align: 1 }, vol: { arch: 'deferred', align: 3 } };
  const opt = await p.evaluate(() => JSON.parse(JSON.stringify(window.__app.S.bfOpt)));
  V.gravAclassic.bfOpt = { ...opt, fol: 'classic' };
  for (const pop of [500, 1000]) {
    await p.evaluate((n) => window.__app.setPopulation(n), pop);
    for (const pose of pop === 500 ? ['trail', 'dense', 'canopy', 'glade'] : ['trail', 'dense'])
      for (const [k, s] of Object.entries(V)) {
        if (pop === 1000 && !['head', 'gravA', 'gravAclassic'].includes(k)) continue;
        const t = await measure(p, pose, { ...s, bfOpt: s.bfOpt || opt }, 5);
        const r = { pop, pose, v: k, ms: t.ms, seg: t.seg, tris: t.tris, vis: t.vis, tiers: t.tiers }; out.push(r); console.log(JSON.stringify(r));
        if (pop === 500 && k === 'gravA') { await p.evaluate((pose) => { const a = window.__app; window.__pf.frame(a.R.scene.presets[pose]); }, pose);
          fs.writeFileSync(`fw/still_${pose}.jpg`, Buffer.from((await p.evaluate(() => window.__pf.png(0.9))).split(',')[1], 'base64')); }
      }
  }
  fs.writeFileSync('fw/cost.json', JSON.stringify(out, null, 1)); console.log('errors', logs.length, logs.slice(0, 3).join('\n')); await b.close();
})();
