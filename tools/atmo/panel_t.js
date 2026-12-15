const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  await p.setViewportSize({ width: 1300, height: 900 });
  await p.evaluate(async () => { const a = window.__app; a.cam.pos = [...a.R.scene.presets.dense.pos]; a.cam.yaw = a.R.scene.presets.dense.yaw; a.atmo.cfg.walker = true; await a.atmo.enable(a.scene(), a.R, a.S); document.getElementById('tabS').click(); });
  await p.waitForTimeout(9000);
  await p.evaluate(() => window.__app.atmo.snap());
  await p.waitForTimeout(5000);
  const aside = await p.$('aside');
  await aside.screenshot({ path: '/tmp/claude-0/s/584321757176/scratchpad/atmo/panel.png' });
  await p.evaluate(() => document.querySelector('#tSound canvas').scrollIntoView());
  const box = await p.evaluate(() => { const c = document.querySelector('#tSound canvas'), r = c.getBoundingClientRect(), n = c.nextElementSibling.nextElementSibling; const r2 = n.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r2.bottom - r.y }; });
  await p.screenshot({ path: '/tmp/claude-0/s/584321757176/scratchpad/atmo/map.png', clip: { x: box.x - 4, y: box.y - 4, width: box.w + 8, height: Math.min(900 - box.y, box.h + 8) } });
  const tm = await p.evaluate(() => { const st = window.__app.atmo.st; return { fast: st.fastMs, slow: st.slowMs }; });
  console.log(JSON.stringify(tm), logs);
  await b.close();
})();
