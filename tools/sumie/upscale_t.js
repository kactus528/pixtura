// sumi-e upscale filters on the same frame (full eye output): soft, sharp, nearest. out prefix = argv[2]
process.env.SCENE = 'forest';
const fs = require('fs');
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  const { b, p, logs } = await open(500);
  const res = await p.evaluate(() => {
    const a = window.__app, S = a.S, R = a.R, PF = window.__pf, P = R.scene.presets.trail, out = {};
    S.pixelHeight = 540; S.style = 'sumie';
    for (const u of ['soft', 'sharp', 'nearest']) { S.inkUpscale = u; PF.frame(P); PF.frame(P); out[u] = PF.png(0.95); }
    S.style = 'pixel'; return out;
  });
  for (const [k, v] of Object.entries(res)) fs.writeFileSync(`${process.argv[2]}_${k}.jpg`, Buffer.from(v.split(',')[1], 'base64'));
  console.log('logs', logs.slice(0, 6)); await b.close();
})();
