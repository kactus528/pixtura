// render the report page to check its layout
const { chromium } = require('playwright');
(async () => { const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  await p.goto('file:///home/user/pixtura/report/vector.html'); await p.screenshot({ path: '/tmp/claude-0/s/584321757176/scratchpad/vec/report.png', fullPage: true });
  const p2 = await b.newPage({ viewport: { width: 390, height: 800 } }); await p2.goto('file:///home/user/pixtura/report/vector.html');
  console.log('overflow', await p2.evaluate(() => document.documentElement.scrollWidth)); await b.close(); })();
