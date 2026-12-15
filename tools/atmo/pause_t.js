// the pause button: no frames while paused, sound suspended, everything back on resume
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  await p.evaluate(() => { window.__n = 0; const r = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => r((t) => { window.__n++; f(t); }); });
  await p.evaluate(async () => { const a = window.__app; await a.atmo.enable(a.scene(), a.R, a.S); });
  const count = async (ms) => { await p.evaluate(() => { window.__n = 0; }); await p.waitForTimeout(ms); return p.evaluate(() => window.__n); };
  console.log('running: frames in 2 s', await count(2000));
  await p.click('#pauseBtn');
  console.log('paused: button', await p.textContent('#pauseBtn'), '· veil', await p.evaluate(() => document.getElementById('pausedVeil').classList.contains('on')), '· sound', await p.evaluate(() => window.__app.atmo.state + '/' + window.__app.atmo.ctx.state));
  console.log('paused: frames in 2 s', await count(2000));
  const t0 = await p.evaluate(() => window.__app.atmo.stats().t);
  await p.waitForTimeout(1000);
  console.log('paused: sound clock advanced', (await p.evaluate(() => window.__app.atmo.stats().t)) - t0);
  await p.keyboard.press('p');
  console.log('resumed (P): button', await p.textContent('#pauseBtn'), '· sound', await p.evaluate(() => window.__app.atmo.state + '/' + window.__app.atmo.ctx.state));
  console.log('resumed: frames in 2 s', await count(2000));
  await p.click('#pauseBtn'); await p.click('#pausedVeil');
  console.log('veil click resumes:', await p.textContent('#pauseBtn'), 'frames in 1 s', await count(1000));
  await p.screenshot({ path: '/tmp/claude-0/s/584321757176/scratchpad/pause.png' });
  console.log('errors', logs);
  await b.close();
})();
