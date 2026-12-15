const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
(async () => { const b = await chromium.launch(); const p = await b.newPage(); const ROOT = '/home/user/pixel-art-renderer';
  await p.route('http://localhost:8765/**', (rt) => { const u = new URL(rt.request().url()), f = path.join(ROOT, decodeURIComponent(u.pathname)); if (!fs.existsSync(f)) return rt.fulfill({ status: 404, body: '' }); rt.fulfill({ status: 200, contentType: f.endsWith('.js') ? 'text/javascript' : 'text/html', body: fs.readFileSync(f) }); });
  await p.goto('http://localhost:8765/tools/conifer/blank.html');
  for (const m of fs.readdirSync(ROOT + '/src')) console.log(m, await p.evaluate((m) => import('/src/' + m).then(() => 'ok', (e) => 'ERR ' + e.message), m));
  await b.close(); })();
