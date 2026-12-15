process.env.SCENE = 'forest';
const { open, measure } = require('./pf_lib.js'); const fs = require('fs');
(async () => { const { b, p, logs } = await open(500);
  const opt = await p.evaluate(() => JSON.parse(JSON.stringify(window.__app.S.bfOpt)));
  const out = {};
  for (const pose of ['dense', 'glade']) {
    await measure(p, pose, { arch: 'direct', align: 1, alignSS: 3, cellAnchor: 0.5, wind: 0, bfOpt: { ...opt } }, 3); // warm
    for (const [name, mask] of [['all', 255], ['near cards (f0..4)', 0b11111], ['clusters (f5..7)', 0b11100000], ['none', 0]]) {
      const t = await measure(p, pose, { arch: 'direct', align: 1, alignSS: 3, cellAnchor: 0.5, wind: 0, bfDiag: { leafTiers: mask }, bfOpt: { ...opt } }, 3);
      out[pose + ' ' + name] = { ms: t.ms, leaves: t.seg.leaves, tris: t.tris };
      console.log(pose, name, t.ms, 'leaves', t.seg.leaves, 'tris', t.tris);
    }
  }
  fs.writeFileSync('prof/tiers.json', JSON.stringify(out, null, 1)); console.log('errors', logs.length); await b.close(); })();
