// Loading bar: load scenes through the app's progress path; the page must stay responsive (polls answered while it
// builds), the bar must move forward through named stages and disappear when the scene is ready.
const { open } = require('./cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'spire';
  const { b, p, logs } = await open(100);
  for (const name of (process.env.SC || 'terrain,forest,tree').split(',')) {
    await p.evaluate(() => { window.__app.S.surfPerFrame = 1; }); // the app's own setting (the harness bakes 60 steps a frame)
    await p.evaluate((n) => { window.__ld = window.__app.loadScene(n).then(() => { window.__ldDone = performance.now(); }); window.__ldDone = 0; window.__ld0 = performance.now(); }, name);
    const seen = [], gaps = []; let last = Date.now(), prevPct = -1, backwards = 0;
    for (;;) {
      const st = await p.evaluate(() => { const el = document.querySelector('.loading'); return { done: window.__ldDone, hidden: el.hidden, stage: el.querySelector('.ls').textContent, pct: +el.getAttribute('aria-valuenow') }; });
      const now = Date.now(); gaps.push(now - last); last = now;
      if (st.done) { seen.push(`hidden=${st.hidden}`); break; }
      if (st.pct < prevPct) backwards++; prevPct = st.pct;
      const lab = `${st.pct}% ${st.stage}`; if (!seen.length || seen[seen.length - 1].replace(/^\d+% /, '').replace(/\d+/g, '#') !== lab.replace(/^\d+% /, '').replace(/\d+/g, '#')) seen.push(lab);
      await new Promise((r) => setTimeout(r, 200));
      if (gaps.length > 3000) break;
    }
    const ms = await p.evaluate(() => Math.round(window.__ldDone - window.__ld0)), sc = await p.evaluate(() => window.__app.scene().name);
    gaps.sort((x, y) => x - y);
    console.log(`${name}: ${ms} ms (SwiftShader) -> scene ${sc}; polls ${gaps.length}, longest wait for the page ${gaps[gaps.length - 1]} ms, median ${gaps[gaps.length >> 1]} ms; bar went backwards ${backwards}x`);
    console.log('  ' + seen.join('\n  '));
  }
  console.log('errors', JSON.stringify(logs)); await b.close();
})();
