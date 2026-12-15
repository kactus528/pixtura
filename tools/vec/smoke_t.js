// vector impostors: build, compile, draw every level on the Forest Walk without errors
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  const r = await p.evaluate(() => { const a = window.__app, R = a.R, PR = R.scene.presets, out = {};
    a.S.bfOpt.vec = true; a.S.bfDiag = a.S.bfDiag || {};
    for (let i = 0; i < 5; i++) window.__pf.frame(PR.trail);
    out.ready = R.vecReady; out.stats = R.vec && { count: R.vec.count, bytes: R.vec.bytes, rows: R.vec.rows, ms: R.vec.buildMs, per: R.vec.stats };
    for (const lv of [null, -1, 0, 1, 2, 3]) { a.S.bfDiag.forceVec = lv; const f = window.__pf.frame(PR.trail); out['lv' + lv] = { tiers: R.bfStats.tiers.join('/'), vec: R.vecStats && R.vecStats.join('/'), tris: Math.round(R.tris), err: R.gl.getError() }; }
    return out; });
  console.log(JSON.stringify(r, null, 1).slice(0, 3000), '\nerrors', logs);
  await b.close();
})();
