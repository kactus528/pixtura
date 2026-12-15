// rendering cost, 500 trees, Forest Walk trail/dense/glade (SwiftShader: relative only, not Quest numbers)
const { open, measure } = require('../cell/pf_lib_r.js');
const fs = require('fs');
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  await p.evaluate(() => { const a = window.__app; a.S.vimpWarm = true; a.S.bfOpt.vec = true; for (let i = 0; i < 80; i++) window.__pf.frame(a.R.scene.presets.trail); a.S.bfOpt.vec = false; });
  const O = (o, d = {}) => ({ bfOpt: { ...BASE, ...o }, bfDiag: { leafTiers: 255, barkTiers: 7, ...d } });
  const BASE = await p.evaluate(() => JSON.parse(JSON.stringify(window.__app.S.bfOpt)));
  const ALL = [['current default', O({})], ['texture impostors (far)', O({ imp: true })], ['vector, automatic', O({ vec: true })],
    ['vector V0 all trees', O({ vec: true }, { forceVec: 0 })], ['vector V1 all trees', O({ vec: true }, { forceVec: 1 })], ['vector V2 all trees', O({ vec: true }, { forceVec: 2 })], ['vector V3 all trees', O({ vec: true }, { forceVec: 3 })],
    ['real trees, 10 % clusters all', O({}, { forceLevel: 3 })], ['texture impostors all trees', O({}, { forceLevel: 4 })]];
  const sets = process.env.SETS ? ALL.filter(([n]) => process.env.SETS.split('|').includes(n)) : ALL; const out = [];
  for (const pose of ['trail', 'dense', 'glade']) for (const [name, setup] of sets) {
    const m = await measure(p, pose, setup, 5); out.push({ pose, name, ...m }); console.log(pose, name, m.ms, m.tris, JSON.stringify(m.seg));
  }
  const mem = await p.evaluate(() => { const R = window.__app.R; return { vecBytes: R.vec && R.vec.texBytes, vecShapes: R.vec && R.vec.count, impBytes: R.bfT.impBytes, vimpBytes: R.vimpT && R.vimpT.bytes, atlasBytes: R.bfT.atlasBytes, cluBytes: R.bfT.cluBytes }; });
  fs.writeFileSync('/tmp/claude-0/s/584321757176/scratchpad/vec/' + (process.env.TAG || 'perf') + '.json', JSON.stringify({ out, mem }, null, 1));
  console.log(JSON.stringify(mem), 'errors', logs);
  await b.close();
})();
