// default renderer unchanged: hashes at trail/dense/glade with defaults (vec off); run once per ROOT and compare
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  const r = await p.evaluate(() => { const a = window.__app, PR = a.R.scene.presets;
    const shot = () => ['trail', 'dense', 'glade'].map((k) => { a.S.time = 0; window.__pf.frame(PR[k]); const d = window.__pf.png(1); let x = 0; for (let i = 0; i < d.length; i++) x = (x * 31 + d.charCodeAt(i)) | 0; return x; });
    shot(); return shot(); });
  console.log(JSON.stringify(r), 'errors', logs.length);
  await b.close();
})();
