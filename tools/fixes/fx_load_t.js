// page loads with the fix check button; the profiled and 90-row fix settings render without errors
process.env.SCENE = 'forest'; process.env.EW = process.env.EW || '720'; process.env.EH = process.env.EH || '792';
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  const { b, p, logs } = await open(500);
  const r = await p.evaluate(async () => {
    const { QT_FIXES } = await import('/src/questtest.js');
    const a = window.__app, S = a.S, R = a.R, PF = window.__pf, base = { ...S.bfOpt }, out = {};
    for (const c of QT_FIXES) { S.bfOpt = { ...base }; S.rtRows = 0; S.lodRows = 0; S.profile = false; if (c.apply) c.apply(S);
      const f = PF.frame(R.scene.presets.dense); out[c.k] = `${f.info.w}x${f.info.h} ${Math.round(R.tris / 1000)}k ${f.info.segMs ? Object.keys(f.info.segMs).join(',') : ''}`; }
    S.bfOpt = base; S.profile = false; S.rtRows = 0; return { out, btn: !!document.getElementById('qtFixBtn'), err: R.gl.getError() };
  });
  console.log(JSON.stringify(r, null, 1)); console.log('logs', logs.slice(0, 8)); await b.close();
})();
