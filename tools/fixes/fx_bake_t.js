process.env.SCENE = 'forest'; process.env.EW = '720'; process.env.EH = '792';
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  const { b, p } = await open(500);
  const r = await p.evaluate(() => { const a = window.__app, S = a.S, R = a.R, PF = window.__pf, P = R.scene.presets.dense, out = [];
    for (const [ar, lr] of [[90, 270], [270, 0]]) { S.artRows = ar; S.lodRows = lr; S.rtRows = ar === 90 ? 90 : 0; const seq = [];
      for (let i = 0; i < 12; i++) { const f = PF.frame(P); const bk = f.info.bake || {}; seq.push(`${bk.done}/${bk.total}`); } out.push(ar + ': ' + seq.join(' ')); }
    return out; });
  console.log(r.join('\n')); await b.close();
})();
