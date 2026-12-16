// the existing Forest Walk frames (trail, dense, glade): hashes to compare between code versions (ROOT)
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  await p.waitForTimeout(+(process.env.SETTLE || 20000)); // the understory and any async work settle
  const h = await p.evaluate(() => { const a = window.__app, PR = a.R.scene.presets, out = [];
    for (let rep = 0; rep < 2; rep++) for (const k of ['trail', 'dense', 'glade']) { a.S.time = 0; for (let j = 0; j < 3; j++) window.__pf.frame(PR[k]); const d = window.__pf.png(1); let h = 0; for (let i = 0; i < d.length; i++) h = (h * 31 + d.charCodeAt(i)) | 0; out.push(h); } return out; });
  console.log(process.env.ROOT, JSON.stringify(h), JSON.stringify(logs)); await b.close();
})();
