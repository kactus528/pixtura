const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
(async () => { const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }); const p = await b.newPage();
  const ROOT = '/home/user/pixel-art-renderer';
  await p.route('http://localhost:8765/**', (rt) => { const u = new URL(rt.request().url()), f = path.join(ROOT, decodeURIComponent(u.pathname)); if (!fs.existsSync(f)) return rt.fulfill({ status: 404, body: '' }); rt.fulfill({ status: 200, contentType: f.endsWith('.js') ? 'text/javascript' : 'text/html', body: fs.readFileSync(f) }); });
  p.on('pageerror', (e) => console.log('PE', e.message, e.stack)); p.on('console', (m) => console.log('C', m.type(), m.text().slice(0, 300)));
  await p.goto('http://localhost:8765/index.html?scene=' + (process.env.SCENE || 'castle'));
  await p.waitForTimeout(+(process.env.WAIT || 20000)); console.log('app', await p.evaluate(() => !!window.__app)); await b.close(); })();
