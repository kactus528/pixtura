// Terrain Lab trees: placement stats, edits re-seat or hide trees, trunk collision, population steps, frame cost.
const { open } = require('../cell/pf_lib_r.js');
(async () => {
  process.env.SCENE = 'terrain';
  const { b, p, logs } = await open(100);
  const r = await p.evaluate(() => {
    const a = window.__app, sc = a.scene(), bf = sc.bf, tl = a.tl(), m = sc.terrain.map, out = {};
    const sp = {}; for (const t of bf.trees) sp[t.species] = (sp[t.species] || 0) + 1;
    out.stand = { n: bf.trees.length, protos: bf.protos.length, ms: Math.round(bf.ms), sp, pops: bf.populations };
    // every standing tree sits on the surface (within 10 cm) and not in rock
    let off = 0; for (const t of bf.trees) { const g = m.ground(t.pos[0], t.pos[1] + 1, t.pos[2], 0.5, 3); if (g == null || Math.abs(g - 0.04 - t.pos[1]) > 0.1) off++; }
    out.offGround = off;
    // carve a hole under one tree: it must disappear; its neighbours outside the edit keep their height
    const t0 = bf.trees.find((t) => !t.hidden && Math.abs(t.pos[0]) < 30 && Math.abs(t.pos[2]) < 30);
    const far = bf.trees.filter((t) => Math.hypot(t.pos[0] - t0.pos[0], t.pos[2] - t0.pos[2]) > 20).slice(0, 5).map((t) => [t, t.pos[1]]);
    const e = tl.edit('carve', { p: [t0.pos[0], t0.pos[1], t0.pos[2]], d: [0, -1, 0] });
    out.carve = { hiddenTree: t0.hidden === true, report: e.trees, farUnchanged: far.every(([t, y]) => t.pos[1] === y), ms: +e.totalMs.toFixed(0) };
    tl.undo(); out.undoBack = t0.hidden === false;
    // trunk collision: walk straight at trunks over flat ground (sloped approaches are stopped by the slope limit first)
    out.trunk = [];
    for (const tt of bf.trees) {
      if (tt.hidden || out.trunk.length >= 3) continue;
      const sx = tt.pos[0] - 1.5, g = m.ground(sx, tt.pos[1] + 0.5, tt.pos[2], 0.8, 2); if (g == null || m.grad(sx, g + 0.05, tt.pos[2])[1] < 0.97) continue;
      const feet = [sx, g, tt.pos[2]]; let minD = 9;
      for (let i = 0; i < 60; i++) { tl.walkTest(feet, 0.05, 0); minD = Math.min(minD, Math.hypot(feet[0] - tt.pos[0], feet[2] - tt.pos[2])); }
      out.trunk.push({ minDist: +minD.toFixed(2), radius: +(0.3 + 0.28 * tt.scale).toFixed(2), passedThrough: feet[0] > tt.pos[0] });
    }
    // full regenerate: trees re-seat on the new ground
    document.getElementById('tlSeed').value = 99; const rg = tl.regen(false); out.regen = { report: rg.trees, standing: bf.trees.filter((t) => !t.hidden).length };
    let off2 = 0; for (const t of bf.trees) { if (t.hidden) continue; const g = m.ground(t.pos[0], t.pos[1] + 1, t.pos[2], 0.5, 3); if (g == null || Math.abs(g - 0.04 - t.pos[1]) > 0.1) off2++; }
    out.regen.offGround = off2;
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
  // frame cost at the start view with 0 and all trees (SwiftShader: relative only)
  for (const pop of [0, 'all']) {
    const f = await p.evaluate((pop) => { const a = window.__app, sc = a.scene(), n = pop === 'all' ? sc.bf.trees.length : 0; a.R.bfSetPopulation(n); const P0 = sc.presets.start, P = { ...P0, pitch: -P0.pitch }; window.__pf.frame(P); const f = window.__pf.frame(P); return { n, ms: +f.ms.toFixed(0), tris: Math.round(a.R.tris), dc: a.R.dc }; }, pop);
    console.log('trees', f.n, f.ms + ' ms (SwiftShader)', f.tris + ' tris', f.dc + ' draws');
  }
  console.log('errors', JSON.stringify(logs)); await b.close();
})();
