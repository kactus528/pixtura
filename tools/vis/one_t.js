process.env.SCENE = 'forest'; process.env.EW = '720'; process.env.EH = '792';
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  const { b, p, logs } = await open(500);
  const r = await p.evaluate(() => { const a = window.__app, S = a.S, R = a.R, P = R.scene.presets.dense.pos, out = [];
    for (let k = 0; k < 3; k++) { const t = performance.now(); const m = R.visSample(S, [P[0], P[1] - 0.05, P[2]]); out.push({ ms: Math.round(performance.now() - t), seen: m ? m.size : null, top: m ? Math.max(...m.values()) : 0 }); }
    const { visSig } = { visSig: null }; return { out, tris: R.tris, pop: R.scene.bf.population, n: R.scene.bf.trees.length }; });
  console.log(JSON.stringify(r)); console.log('logs', logs.slice(0, 5)); await b.close();
})();
