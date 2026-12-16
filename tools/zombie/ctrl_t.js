// control: does a scene round trip (Forest Walk -> another scene -> Forest Walk) alone change the frames? (no Zombie Lab)
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  const hash = async () => { await p.waitForTimeout(20000); return p.evaluate(() => { const a = window.__app, PR = a.R.scene.presets, out = [], R = a.R;
    R.bfLevelPrev = null; R.bfImpDirs = null; R.vecPrev = null; R.vimpPrev = null;
    for (let rep = 0; rep < 2; rep++) for (const k of ['trail', 'dense', 'glade']) { a.S.time = 0; for (let j = 0; j < 3; j++) window.__pf.frame(PR[k]); const d = window.__pf.png(1); let h = 0; for (let i = 0; i < d.length; i++) h = (h * 31 + d.charCodeAt(i)) | 0; out.push(h); } return out.slice(3); }); };
  console.log('before', JSON.stringify(await hash()));
  await p.evaluate(() => { const a = window.__app; a.switchScene('battlefield'); });
  await p.waitForTimeout(3000);
  await p.evaluate(() => { const a = window.__app; a.switchScene('forest'); a.S.mode = 4; a.S.arch = 'direct'; a.S.align = 1; a.S.alignSS = 3; a.S.artRows = 270; a.S.surfPerFrame = 60; a.S.wind = 0; a.setPopulation(500);
    const PR = a.R.scene.presets; for (let i = 0; i < 400; i++) { const f = window.__pf.frame(PR.trail); if (!f.info.bake || f.info.bake.done >= f.info.bake.total) break; } });
  console.log('after round trip', JSON.stringify(await hash()), JSON.stringify(logs)); await b.close();
})();
