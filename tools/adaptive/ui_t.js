// page check: loads, adaptive controls work in auto mode on the desktop loop, overlay text appears, no errors
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 640, height: 400 } }); const ROOT = '/home/user/pixel-art-renderer';
  await p.route('http://localhost:8765/**', (rt) => { const f = path.join(ROOT, decodeURIComponent(new URL(rt.request().url()).pathname)); if (!fs.existsSync(f)) return rt.fulfill({ status: 404, body: '' }); rt.fulfill({ status: 200, contentType: f.endsWith('.js') ? 'text/javascript' : f.endsWith('.html') ? 'text/html' : 'application/octet-stream', body: fs.readFileSync(f) }); });
  const logs = []; p.on('pageerror', (e) => logs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') logs.push(m.text().slice(0, 300)); });
  await p.goto('http://localhost:8765/index.html?scene=forest&res=auto&hz=60', { timeout: 180000 }); await p.waitForFunction(() => window.__app, null, { timeout: 180000 });
  await p.waitForTimeout(20000);
  const r = await p.evaluate(() => ({ st: window.__app.AR.status(), stat: document.getElementById('resStat').textContent.slice(0, 400), sel: document.getElementById('resModeSel').value, rt: window.__app.S.rtRows, allocs: window.__app.R.targetAllocs, btn: document.getElementById('qtResBtn').textContent }));
  console.log(JSON.stringify(r, null, 1)); console.log('errors', logs); await b.close();
})();
