// editor check: Biome section present, preset change + Apply regrows the stand, conifer detail select, no page errors
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
(async () => { const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); const p = await b.newPage({ viewport: { width: 1400, height: 1000 } });
  const ROOT = '/home/user/pixel-art-renderer', MT = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json' };
  await p.route('http://localhost:8765/**', (rt) => { const u = new URL(rt.request().url()), f = path.join(ROOT, decodeURIComponent(u.pathname)); if (!fs.existsSync(f)) return rt.fulfill({ status: 404, body: '' }); rt.fulfill({ status: 200, contentType: MT[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) }); });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await p.goto('http://localhost:8765/index.html?scene=biome&biome=dense', { timeout: 180000 });
  await p.waitForFunction(() => window.__app && document.getElementById('bfBiome'), null, { timeout: 180000 });
  await p.waitForTimeout(3000);
  const r1 = await p.evaluate(() => ({ trees: window.__app.scene().bf.trees.length, stand: (document.getElementById('bfStand') || {}).textContent, opts: [...document.querySelectorAll('#bfBiome option')].map((o) => o.textContent) }));
  await p.click('#tabF'); await p.waitForTimeout(500); await p.selectOption('#bfBiome', 'sparse'); await p.evaluate(() => document.getElementById('bfBiomeGo').click());
  await p.waitForTimeout(8000);
  const r2 = await p.evaluate(() => ({ trees: window.__app.scene().bf.trees.length, preset: window.__app.S.biome.preset, stand: (document.getElementById('bfStand') || {}).textContent, lodSel: !!document.querySelector('select[id*=onifer], select[id*=Lod]'), qt: !!document.getElementById('qtConBtn') }));
  const sec = await p.$('#bfBiome'); if (sec) { await sec.scrollIntoViewIfNeeded(); }
  await p.screenshot({ path: '/tmp/claude-0/s/584321757176/scratchpad/conifer/ui.png' });
  console.log(JSON.stringify({ r1, r2, errs: errs.slice(0, 5) })); await b.close(); })();
