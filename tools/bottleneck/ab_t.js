// the bottleneck study's settings in the browser (SwiftShader, Quest-sized stereo): each renders without errors, with
// triangles, draw calls, internal size and a relative time (SwiftShader ms are not Quest ms)
process.env.SCENE = 'forest'; process.env.EW = process.env.EW || '1440'; process.env.EH = process.env.EH || '1584';
const fs = require('fs'), path = require('path');
const { open } = require('../cell/pf_lib_r.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/bneck';
(async () => {
  const { b, p, logs } = await open(500);
  const src = fs.readFileSync(path.join(__dirname, '../../src/questtest.js'), 'utf8');
  const res = await p.evaluate(async () => {
    const { QT_ABLATE } = await import('/src/questtest.js');
    const a = window.__app, S = a.S, R = a.R, PF = window.__pf, PR = R.scene.presets, base = { ...S.bfOpt }, out = {};
    for (const c of QT_ABLATE) {
      out[c.k] = {};
      for (const v of ['trail', 'dense', 'glade']) {
        S.bfOpt = { ...base, sky: true, interior: true, imp: false, mvDirect: false, earlyCut: false }; S.lodRows = 0; S.rtRows = 0; S.profile = false; S.artRows = 270; S.alignSS = 3;
        if (c.apply) c.apply(S);
        const P = PR[v]; PF.frame(P); PF.frame(P); const m = []; let f; for (let i = 0; i < 3; i++) { f = PF.frame(P); m.push(f.ms); } m.sort((x, y) => x - y);
        out[c.k][v] = { ms: +m[1].toFixed(0), tris: Math.round(R.tris / 1000), dc: R.dc, internal: `${f.info.w}x${f.info.h}`, mv: !!R.mvDirectOk, seg: c.prof ? f.info.segMs : undefined };
      }
    }
    S.bfOpt = base; S.lodRows = 0; S.rtRows = 0; S.profile = false; return out;
  });
  fs.writeFileSync(`${OUT}/ab_sw.json`, JSON.stringify(res, null, 1));
  for (const [k, r] of Object.entries(res)) console.log(k.padEnd(9), ['trail', 'dense', 'glade'].map((v) => `${r[v].ms}ms ${r[v].tris}k ${r[v].dc}dc ${r[v].internal}${r[v].mv ? ' mv' : ''}`).join(' | '));
  console.log('logs', logs.slice(0, 8)); await b.close();
})();
