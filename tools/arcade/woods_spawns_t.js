// Arcade Campaign, stage 2: search for spawn points hidden from the places that release them (sight below 0.05 from
// each vantage, a finite flow-field path to it, inside the stage's bounds, off the trail). Prints the best candidate
// near each wanted spot; the chosen points go into WOODS.spawns (src/woods.js) by hand.
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'woods';
  const { b, p } = await open(500);
  await p.keyboard.press('p');
  await p.evaluate((o) => { window.__only = o; }, process.env.ONLY || '');
  const res = await p.evaluate(async () => {
    const a = window.__app, Z = a.zl().state, W = Z.world, { WOODS, trailAt, trailS, rimZ } = await import('./src/woods.js');
    const C = [-21.5, -9.5], CL = [[-22, -10], [-21.5, -9.5], [-19.6, -8.2], [-24.6, -3.6], [-17, -14]];
    const want = { // spot, vantage points, search radius, minimum distance from the vantages
      flankS: [[-2.6, 38.4], [trailAt(45)], 4, 7], flankN: [[-12.6, 19.8], [trailAt(45)], 4, 7], ahead: [[-35.4, 9.6], [trailAt(62), trailAt(70)], 4, 12],
      ringW: [[-38, -11], CL, 5, 13], ringN: [[-34, -2], CL, 5, 13], ringSW: [[-33, -24], CL, 5, 13],
      ringE: [[-4.5, -5], CL, 5, 13], ringSE: [[-8, -20.5], CL, 5, 13], ringS: [[-19, -27], CL, 5, 13],
      bend1: [[6.5, -10.5], [trailAt(113), trailAt(117)], 5, 9], bend2: [[-5.5, -24], [trailAt(124), trailAt(127)], 4, 8],
      bend3: [[16.5, -21.5], [trailAt(133), trailAt(136)], 4, 8], bend4: [[20.5, -24], [trailAt(143), trailAt(141)], 4, 8],
    }, out = {};
    const only = (window.__only || '').split(',').filter(Boolean);
    for (const [k, [c, vs, R, dmin]] of Object.entries(want)) { if (only.length && !only.includes(k)) continue;
      let best = null;
      for (let dz = -R; dz <= R; dz += 0.5) for (let dx = -R; dx <= R; dx += 0.5) { const x = c[0] + dx, z = c[1] + dz; if (Math.hypot(dx, dz) > R || z < rimZ(x) + 2) continue;
        const [cx, cz] = W.collide(x, z, 0.35); if (Math.hypot(cx - x, cz - z) > 0.01) continue;
        if (trailS(x, z)[1] < 2.2) continue;
        let seen = 0, ok = true; for (const v of vs) { const hy = W.H(v[0], v[1]) + 1.65, zy = W.H(x, z); if (Math.hypot(x - v[0], z - v[1]) < dmin) ok = false;
          seen = Math.max(seen, W.sight(x, zy + 1.6, z, v[0], hy, v[1], 80), W.sight(x, zy + 1.0, z, v[0], hy, v[1], 80)); }
        if (!ok) continue;
        const F = W.flow(vs[0][0], vs[0][1], 99), ci = Math.floor((z + W.A.half) / W.A.cs) * W.A.n + Math.floor((x + W.A.half) / W.A.cs); if (!isFinite(F.d[ci])) continue;
        const score = seen * 10 + Math.hypot(dx, dz) * 0.15 + F.d[ci] * 0.02;
        if (!best || score < best.score) best = { at: [x, z], seen: +seen.toFixed(2), path: +F.d[ci].toFixed(0), score }; }
      out[k] = best && { at: best.at, seen: best.seen, path: best.path };
    }
    return out; });
  for (const [k, v] of Object.entries(res)) console.log(k, JSON.stringify(v));
  await b.close();
})();
