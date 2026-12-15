// one bird call from 4 directions, nothing else: interaural level (dB) and time (us) differences from the rendered output
const { open, render } = require('./lib.js');
(async () => {
  const { b, p } = await open();
  for (const az of [0, 90, 180, -90, 45]) {
    const a = az * Math.PI / 180, x = 10 + Math.sin(a) * 8, z = -14 - Math.cos(a) * 8;
    const r = await render(p, { dur: 3, hour: 12, wind: 0, birds: false, insects: false, windOn: false, steps: false, reverb: false, path: `((t, H) => { const g = H(10, -14); return { pos: [10, g + 1.65, -14], yaw: 0, pitch: 0, feet: null }; })`,
      events: `((t, at) => { if (t > 0.3 && !at.__p) { at.__p = 1; at.play('warbler', { x: ${x}, y: at.A.H(10, -14) + 1.65, z: ${z} }, 80, { variant: 0, prio: 99 }); } })` });
    const L = Buffer.from(r.L, 'base64'), R = Buffer.from(r.R, 'base64'), n = L.length / 2, l = new Float32Array(n), rr = new Float32Array(n);
    for (let i = 0; i < n; i++) { l[i] = L.readInt16LE(i * 2); rr[i] = R.readInt16LE(i * 2); }
    let el = 0, er = 0; for (let i = 0; i < n; i++) { el += l[i] * l[i]; er += rr[i] * rr[i]; }
    let best = 0, lag = 0; for (let k = -48; k <= 48; k++) { let s = 0; for (let i = 48; i < n - 48; i += 2) s += l[i] * rr[i + k]; if (s > best) { best = s; lag = k; } }
    console.log(`az ${String(az).padStart(4)}°: ILD (R-L) ${(10 * Math.log10(er / el)).toFixed(1)} dB · ITD ${(lag / 48000 * 1e6).toFixed(0)} us (right ear later when positive)`);
  }
  await b.close();
})();
