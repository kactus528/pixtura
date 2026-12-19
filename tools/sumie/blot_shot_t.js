// sumi-e foliage: leaf cards (previous) vs ink blots from the branch hierarchy (new), same poses; out prefix = argv[2]
process.env.SCENE = 'forest'; process.env.EW = process.env.EW || '720'; process.env.EH = process.env.EH || '792';
const fs = require('fs');
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  const { b, p, logs } = await open(500);
  const res = await p.evaluate((poses) => {
    const a = window.__app, S = a.S, R = a.R, PF = window.__pf, PR = R.scene.presets, out = {};
    S.pixelHeight = 540; S.style = 'sumie';
    for (const nm of poses) for (const f of ['cards', 'blots']) { S.inkFoliage = f; PF.frame(PR[nm]); PF.frame(PR[nm]); out[nm + '_' + f] = PF.png(0.9); }
    const B = R.blots; out.stats = JSON.stringify({ marks: B && B.count, kb: B && B.bytes / 1024, ms: B && B.ms, protos: B && B.stats.filter(Boolean).slice(0, 4) });
    S.style = 'pixel'; return out;
  }, (process.env.POSES || 'trail,glade,dense').split(','));
  console.log(res.stats); delete res.stats;
  for (const [k, v] of Object.entries(res)) fs.writeFileSync(`${process.argv[2]}_${k}.jpg`, Buffer.from(v.split(',')[1], 'base64'));
  console.log('logs', logs.slice(0, 6)); await b.close();
})();
