const { open, render, wav, levels } = require('./lib.js');
const OUT = '/tmp/claude-0/s/584321757176/scratchpad/atmo';
const still = (x, z, yaw) => `((t, H) => { const g = H(${x}, ${z}); return { pos: [${x}, g + 1.65, ${z}], yaw: ${yaw}, pitch: 0, feet: [${x}, g, ${z}] }; })`;
(async () => {
  const { b, p, logs } = await open();
  const runs = [
    ['chain', { dur: 60, hour: 9.5, wind: 0.35, walker: true, seed: 7, path: still(-12, 18, 0.9), events: `((t, at) => { if (t >= 15 && !at.__s) { at.__s = 1; at.snap(undefined, undefined, 'test'); } })` }],
    ['control', { dur: 60, hour: 9.5, wind: 0.35, walker: true, seed: 7, path: still(-12, 18, 0.9) }],
    ['calm', { dur: 60, hour: 9.5, wind: 0.35, walker: false, seed: 7, path: still(10, -14, 2.6) }],
  ];
  for (const [name, sc] of runs) {
    const r = await render(p, sc);
    if (name === 'chain') wav(OUT + '/chain.wav', r);
    const S = r.samples.filter((_, i) => i % 4 === 0);
    console.log(`== ${name}: tick mean ${r.tickMean.toFixed(3)} max ${r.maxTick.toFixed(2)} ms · events ${r.events} · plays ${r.stats.plays} virt ${r.stats.virt} stolen ${r.stats.stolen}`);
    console.log('life%  ', S.map((s) => Math.round(s.life * 100)).join(' '));
    console.log('walker ', S.map((s) => s.w ?? '-').join(' '));
    console.log('sing   ', S.map((s) => s.singing).join(' '));
    console.log('states ', JSON.stringify(r.stats.states));
    console.log(r.log.filter((l) => !/groan/.test(l.text)).slice(0, 30).map((l) => `${l.t.toFixed(1)} ${l.text}`).join('\n'));
  }
  console.log('errors', logs.filter((l) => !l.startsWith('log')));
  await b.close();
})();
