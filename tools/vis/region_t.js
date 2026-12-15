// phase 1 check on part of the map: bake the samples within R m of the study spots, then at random positions and headings
// inside that area compare the image with and without the baked table (pixels changed, triangles, relative time)
process.env.SCENE = 'forest'; process.env.EW = process.env.EW || '1440'; process.env.EH = process.env.EH || '1584';
const fs = require('fs');
const { open } = require('../cell/pf_lib_r.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/vis', RAD = +(process.env.RAD || 6), NPOS = +(process.env.NPOS || 4);
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { b, p, logs } = await open(500);
  const res = await p.evaluate(async ({ RAD, NPOS, T, CACHE }) => {
    const { VIS, visSig } = await import('/src/visbake.js');
    const a = window.__app, S = a.S, R = a.R, gl = R.gl, PF = window.__pf, PR = R.scene.presets, bf = R.scene.bf, H = R.scene.height;
    const n = Math.round(2 * VIS.ext / VIS.step) + 1, B = { sig: visSig(bf, bf.population), n, x0: -VIS.ext, step: VIS.step, eye: VIS.eye, face: VIS.face, samples: new Array(n * n), ms: 0 };
    const spots = ['trail', 'dense', 'glade'], t0 = performance.now(); let nS = 0;
    if (CACHE) B.samples = CACHE.map((x) => (x === 'u' ? undefined : x === null ? null : new Map(x)));
    if (!CACHE) for (const v of spots) { const P = PR[v].pos;
      for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) { const x = B.x0 + ix * B.step, z = B.x0 + iz * B.step;
        if (Math.abs(x - P[0]) > RAD + 2 || Math.abs(z - P[2]) > RAD + 2 || B.samples[iz * n + ix] !== undefined) continue;
        B.samples[iz * n + ix] = R.visSample(S, [x, H(x, z) + B.eye, z]); nS++; } }
    B.ms = performance.now() - t0;
    if (T) Object.assign(VIS, T);
    const V = R.visSetBake(B, T || {}); R.visTried = B.sig;
    const grab = () => { const w = R.targets.w, h = R.targets.h, px = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, R.targets.cfb); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return px; };
    const base = { ...S.bfOpt, imp: false }; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const run = (P, vis) => { S.bfOpt = { ...base, vis }; R.vis.cur = -1; PF.frame(P); PF.frame(P); const m = []; for (let i = 0; i < 2; i++) m.push(PF.frame(P).ms); return { ms: Math.round(Math.min(...m)), tris: Math.round(R.tris / 1000), px: grab(), st: R.bfStats }; };
    const out = [];
    for (const v of spots) for (let k = 0; k < NPOS; k++) {
      const P0 = PR[v], dx = k ? (rnd() * 2 - 1) * RAD * 0.8 : 0, dz = k ? (rnd() * 2 - 1) * RAD * 0.8 : 0, x = P0.pos[0] + dx, z = P0.pos[2] + dz;
      const P = { pos: [x, H(x, z) + 1.7, z], yaw: k ? rnd() * Math.PI * 2 : P0.yaw, pitch: k ? (rnd() - 0.5) * 0.5 : P0.pitch };
      const A = run(P, false), Bv = run(P, true); let diff = 0, big = 0;
      for (let i = 0; i < A.px.length; i += 4) { const d = Math.abs(A.px[i] - Bv.px[i]) + Math.abs(A.px[i + 1] - Bv.px[i + 1]) + Math.abs(A.px[i + 2] - Bv.px[i + 2]); if (d) diff++; if (d > 60) big++; }
      out.push({ v, k, pos: P.pos.map((c) => +c.toFixed(1)), yaw: +P.yaw.toFixed(2), refMs: A.ms, visMs: Bv.ms, refTris: A.tris, visTris: Bv.tris, drawn: [A.st.visible, Bv.st.visible], visTiers: Bv.st.vis && Bv.st.vis.tiers, diffPct: +(100 * diff / (A.px.length / 4)).toFixed(2), bigPct: +(100 * big / (A.px.length / 4)).toFixed(3) });
      if (k === 0) window['__img_' + v] = [PF.png()];
    }
    S.bfOpt = base;
    return { nS, bakeS: +(B.ms / 1000).toFixed(0), stats: V.stats, out, cache: CACHE ? null : Array.from(B.samples, (m) => (m === undefined ? 'u' : m === null ? null : [...m])) };
  }, { RAD, NPOS, T: process.env.T ? JSON.parse(process.env.T) : null, CACHE: fs.existsSync(`${OUT}/region_cache.json`) ? JSON.parse(fs.readFileSync(`${OUT}/region_cache.json`)) : null });
  if (res.cache) { fs.writeFileSync(`${OUT}/region_cache.json`, JSON.stringify(res.cache)); } delete res.cache;
  fs.writeFileSync(`${OUT}/region${process.env.TAG || ''}.json`, JSON.stringify(res, null, 1));
  console.log(`samples ${res.nS} in ${res.bakeS}s; cells baked ${res.stats.baked}, mean listed ${res.stats.meanTrees.toFixed(0)} trees, culled ${res.stats.meanCulled.toFixed(0)}, bad ${res.stats.bad}`);
  for (const r of res.out) console.log(`${r.v.padEnd(6)}#${r.k} ms ${r.refMs}->${r.visMs} tris ${r.refTris}k->${r.visTris}k drawn ${r.drawn.join('->')} tiers ${JSON.stringify(r.visTiers)} diff ${r.diffPct}% (>60: ${r.bigPct}%)`);
  console.log('logs', logs.slice(0, 6)); await b.close();
})();
