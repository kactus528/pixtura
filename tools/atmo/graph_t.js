const { open, render } = require('./lib.js');
(async () => {
  const { b, p } = await open();
  const still = `((t, H) => { const g = H(-12, 18); return { pos: [-12, g + 1.65, 18], yaw: 0.9, pitch: 0, feet: [-12, g, 18] }; })`;
  const base = { dur: 20, path: still, seed: 3, hour: 9.5, wind: 0.6 };
  for (const [name, v] of [['default', {}], ['again', {}], ['no reverb', { reverb: false }], ['4 voices', { voices: 4 }], ['16 voices', { voices: 16 }], ['no birds/insects', { birds: false, insects: false }], ['no wind', { windOn: false }], ['nothing (graph idle)', { birds: false, insects: false, windOn: false, steps: false, reverb: false }]]) {
    const r = await render(p, { ...base, ...v });
    console.log(`${name.padEnd(22)} ${(r.renderMs / base.dur).toFixed(0)} ms per audio second · beds ${r.stats.beds} · plays ${r.stats.plays}`);
  }
  await b.close();
})();
