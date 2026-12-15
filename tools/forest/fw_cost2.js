process.env.SCENE = 'forest';
const { open, measure } = require('./pf_lib.js'); const fs = require('fs');
(async () => {
  const { b, p, logs } = await open(500); const out = [];
  const opt = await p.evaluate(() => JSON.parse(JSON.stringify(window.__app.S.bfOpt)));
  const V = { head810: { arch: 'direct', align: 0, pixelHeight: 810 }, gravA: { arch: 'direct', align: 1, cellAnchor: 0.5 }, gravA2: { arch: 'direct', align: 1, cellAnchor: 0.5, alignSS: 2 }, gravA15: { arch: 'direct', align: 1, cellAnchor: 0.5, alignSS: 1.5 } };
  for (const pose of ['trail', 'dense'])
    for (const [k, s] of Object.entries(V)) { const t = await measure(p, pose, { ...s, bfOpt: opt }, 5);
      const r = { pose, v: k, ms: t.ms, seg: t.seg, internal: t.internal }; out.push(r); console.log(JSON.stringify(r)); }
  fs.writeFileSync('fw/cost2.json', JSON.stringify(out, null, 1)); console.log('errors', logs.length); await b.close();
})();
