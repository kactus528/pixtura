// quick look: the same pose in pixel art and in sumi-e, left eye images side by side (out prefix = argv[2])
process.env.SCENE = 'forest'; process.env.EW = process.env.EW || '720'; process.env.EH = process.env.EH || '792';
const fs = require('fs');
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  const { b, p, logs } = await open(500);
  const res = await p.evaluate(() => {
    const a = window.__app, S = a.S, R = a.R, PF = window.__pf, PR = R.scene.presets, out = {};
    S.pixelHeight = 540;
    for (const nm of (globalThis.POSES || ['trail', 'glade', 'dense'])) {
      S.style = 'pixel'; PF.frame(PR[nm]); out[nm + '_pixel'] = PF.png(0.9);
      S.style = 'sumie'; PF.frame(PR[nm]); PF.frame(PR[nm]); out[nm + '_sumie'] = PF.png(0.9);
    }
    S.style = 'pixel'; return out;
  });
  for (const [k, v] of Object.entries(res)) fs.writeFileSync(`${process.argv[2]}_${k}.jpg`, Buffer.from(v.split(',')[1], 'base64'));
  console.log('logs', logs.slice(0, 6)); await b.close();
})();
