// stills of one view at several internal tiers (left eye), for the report
process.env.SCENE = process.env.SCENE || 'forest';
process.env.EW = process.env.EW || '720'; process.env.EH = process.env.EH || '792';
const fs = require('fs');
const { open } = require('../cell/pf_lib_r.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/adaptive';
const VIEW = process.env.VIEW || 'dense', TIERS = (process.env.TIERS || '792,518,270').split(',').map(Number);
(async () => {
  const { b, p, logs } = await open(500);
  for (const r of TIERS) {
    const j = await p.evaluate(({ r, VIEW }) => { const a = window.__app, P = a.R.scene.presets[VIEW]; a.S.rtRows = r; window.__pf.frame(P); window.__pf.frame(P); return window.__pf.png(0.92); }, { r, VIEW });
    fs.writeFileSync(`${OUT}/img_${process.env.SCENE}_${VIEW}_${r}.jpg`, Buffer.from(j.split(',')[1], 'base64'));
  }
  console.log('done', logs.slice(0, 5)); await b.close();
})();
