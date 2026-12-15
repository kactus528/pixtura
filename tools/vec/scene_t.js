// the whole Forest Walk with vector impostors on (automatic) vs the default: images and how many pixels differ
const { open } = require('../cell/pf_lib_r.js');
const fs = require('fs'), OUT = '/tmp/claude-0/s/584321757176/scratchpad/vec';
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  const r = await p.evaluate(() => { const a = window.__app, R = a.R, S = a.S, PR = R.scene.presets, out = {};
    S.bfOpt.vec = true; for (let i = 0; i < 6; i++) window.__pf.frame(PR.trail);
    for (const k of ['trail', 'dense', 'glade']) for (const on of [false, true]) { S.bfOpt.vec = on; R.vecPrev = null; S.time = 0; window.__pf.frame(PR[k]); window.__pf.frame(PR[k]);
      out[k + (on ? '_vec' : '_def')] = window.__pf.png(0.9); out[k + (on ? '_vst' : '_dst')] = R.vecStats ? R.vecStats.join('/') : ''; }
    S.bfOpt.vec = false; return out; });
  for (const [k, v] of Object.entries(r)) if (v.startsWith('data:')) fs.writeFileSync(`${OUT}/scene_${k}.jpg`, Buffer.from(v.split(',')[1], 'base64'));
  console.log(['trail', 'dense', 'glade'].map((k) => k + ' levels real/V0/V1/V2/V3 ' + r[k + '_vst']).join('\n'), 'errors', logs);
  await b.close();
})();
