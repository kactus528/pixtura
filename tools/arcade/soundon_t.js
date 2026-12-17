// Turning atmospheric sound on stays in the current scene: in the Ravine it starts there; in a scene without sound
// (the Terrain Lab) it says so and does not load the Forest Walk.
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  for (const sc of ['ravine', 'terrain']) {
    process.env.SCENE = sc;
    const { b, p } = await open(100);
    await p.waitForFunction(() => window.__app && window.__app.scene() && window.__app.scene().count > 0, null, { timeout: 300000 });
    await p.waitForTimeout(1500);
    const before = await p.evaluate(() => window.__app.scene().name || window.__app.scene().title);
    await p.evaluate(() => { const c = document.querySelector('#tSound input[type=checkbox]'); c.checked = true; c.dispatchEvent(new Event('change')); });
    await p.waitForTimeout(4000);
    const r = await p.evaluate(() => ({ scene: window.__app.scene().name || window.__app.scene().title, box: document.querySelector('#tSound input[type=checkbox]').checked, status: (document.getElementById('atmoStatus') || {}).textContent }));
    console.log(sc, 'before', before, '->', JSON.stringify(r));
    await b.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
