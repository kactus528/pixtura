// any benchmark pauses the sound (audio context suspended, no ticks); it resumes afterwards
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  const r = await p.evaluate(async () => {
    const a = window.__app, at = a.atmo, wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = {};
    await at.enable(a.scene(), a.R, a.S); await wait(2500); out.on = { state: at.state, ctx: at.ctx.state };
    const bench = a.bench(), was = bench.running; bench.running = true; const n0 = at.st.tick.length; await wait(2500);
    out.during = { state: at.state, ctx: at.ctx.state, ticksDuring: at.st.tick.length - n0 };
    bench.running = was; await wait(2500); out.after = { state: at.state, ctx: at.ctx.state, ticks: at.st.tick.length - n0 };
    return out;
  });
  console.log(JSON.stringify(r), logs);
  await b.close();
})();
