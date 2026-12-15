const { chromium } = require('playwright');
const arch = process.argv[2] || 'direct', pop = +(process.argv[3] || 50), wait = +(process.argv[4] || 30000);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1000, height: 640 } });
  const logs = []; p.on('pageerror', (e) => logs.push('PE ' + e.message + '\n' + (e.stack || '').slice(0, 600))); p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.text().slice(0, 2000)); });
  await p.goto('http://localhost:8765/index.html?scene=forest', { timeout: 180000 });
  await p.waitForFunction(() => window.__app, null, { timeout: 180000 });
  await p.evaluate(([arch, pop]) => { const A = window.__app; A.S.align = 1; A.S.surfPerFrame = 40; A.setPopulation(pop); const r = document.querySelector(`[name=arch][value=${arch}]`); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }, [arch, pop]);
  await p.waitForTimeout(wait);
  console.log('hud', await p.evaluate(() => document.getElementById('hudMode').textContent + ' | ' + document.getElementById('hudStats').textContent));
  console.log('bf', await p.evaluate(() => (document.getElementById('bfStats') || {}).innerHTML));
  await p.screenshot({ path: `fw/smoke_${arch}_${pop}.png` });
  console.log('errors', logs.length, logs.slice(0, 4).join('\n---\n'));
  await b.close();
})();
