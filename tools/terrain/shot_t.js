// plain page screenshot (the app's own render loop and default settings), for a scene and preset
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/terrain', ROOT = process.env.ROOT || '/home/user/pixtura';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 960, height: 600 } });
  await p.route('http://localhost:8765/**', (rt) => { const u = new URL(rt.request().url()), f = path.join(ROOT, decodeURIComponent(u.pathname)); if (!f.startsWith(ROOT) || !fs.existsSync(f)) return rt.fulfill({ status: 404, body: '' }); rt.fulfill({ status: 200, contentType: { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) }); });
  const logs = []; p.on('pageerror', (e) => logs.push(e.message));
  for (const [sc, pr] of (process.env.SHOTS || 'castle:gate,terrain:start').split(',').map((s) => s.split(':'))) {
    await p.goto('http://localhost:8765/index.html?scene=' + sc, { timeout: 180000 }); await p.waitForFunction(() => window.__app, null, { timeout: 180000 });
    await p.evaluate((pr) => { const a = window.__app; const P = (a.scene().presets || {})[pr]; if (P) { a.cam.pos = [...P.pos]; a.cam.yaw = P.yaw; a.cam.pitch = P.pitch; } }, pr);
    await p.waitForTimeout(6000);
    await p.locator('canvas').first().screenshot({ path: `${OUT}/shot_${sc}_${pr}.png` });
    console.log(sc, pr, JSON.stringify(await p.evaluate(() => ({ mode: window.__app.S.mode, arch: window.__app.S.arch, align: window.__app.S.align }))));
  }
  console.log('errors', JSON.stringify(logs)); await b.close();
})();
