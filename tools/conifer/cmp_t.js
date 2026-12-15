// conifer vs deciduous comparison: geometry, fragments/overdraw, SwiftShader frame time, LOD tiers,
// temporal stability while walking/turning, stereo reprojection consistency. Same viewpoints for every stand.
process.env.SCENE = process.env.SCENE || 'forest';
process.env.EW = process.env.EW || '720'; process.env.EH = process.env.EH || '792';
const fs = require('fs');
const { open, measure } = require('../cell/pf_lib_r.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/conifer/cmp';
fs.mkdirSync(OUT, { recursive: true });
const ALL = {
  ref500: { scene: 'forest', pop: 500 },
  ref250: { scene: 'forest', pop: 250 },
  conCover: { biome: { preset: 'dense', canopy: 0.93, density: 700 } },
  conDens: { biome: { preset: 'dense', canopy: 0.95, density: 540 } },
  conCoverLod15: { biome: { preset: 'dense', canopy: 0.93, density: 700 }, lod: 1.5 },
  conCoverLod2: { biome: { preset: 'dense', canopy: 0.93, density: 700 }, lod: 2 },
  conCoverSpray: { biome: { preset: 'dense', canopy: 0.93, density: 700, sprayK: 1.35 } },
  conCoverEco: { biome: { preset: 'dense', canopy: 0.93, density: 700, sprayK: 1.35 }, lod: 1.5 },
  sparse: { biome: { preset: 'sparse' } },
  mixed: { biome: { preset: 'mixed' } },
  meadow: { biome: { preset: 'meadow' } },
  slopes: { biome: { preset: 'slopes' } },
};
const KEYS = (process.env.CFG || Object.keys(ALL).join(',')).split(',');
const VIEWS = (process.env.VIEWS || 'trail,dense,canopy,glade').split(',');
(async () => {
  const { b, p, logs } = await open(500);
  await p.evaluate(() => {
    const a = window.__app, R = a.R, gl = R.gl, PF = window.__pf;
    const grab = () => { const w = R.targets.w, h = R.targets.h, px = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, R.targets.cfb); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return { px, w, h }; };
    const mul = (A, B) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += A[k * 4 + r] * B[c * 4 + k]; o[c * 4 + r] = s; } return o; };
    const decode = (px) => { const o = new Float32Array(px.length / 4); for (let k = 0; k < o.length; k++) { const r = px[k * 4], g = px[k * 4 + 1], bb = px[k * 4 + 2]; o[k] = (r === 255 && g === 255 && bb === 255) ? 1e9 : (r / 255 + g / 65025 + bb / 16581375) * 500; } return o; };
    // stereo: reproject the left eye's internal image into the right eye with its distance buffer
    const stereo = (P) => {
      const v = PF.eyes(P); a.S.debug = 0; a.R.render(v, PF.fb, a.S); const C = grab(); a.S.debug = 12; a.R.render(v, PF.fb, a.S); const D = grab(); a.S.debug = 0;
      const w = C.w, h = C.h, W = w / 2, dist = decode(D.px); let ok = 0, tot = 0;
      const va = v[0], vb = v[1], vpm = mul(vb.proj, vb.view);
      for (let y = 2; y < h - 2; y++) for (let x = 2; x < W - 2; x++) {
        const ka = y * w + x, da = dist[ka]; const nx = (x + 0.5) / W * 2 - 1, ny = (y + 0.5) / h * 2 - 1;
        let d = [nx / va.proj[0], ny / va.proj[5], -1]; const wm = va.world;
        d = [wm[0] * d[0] + wm[4] * d[1] + wm[8] * d[2], wm[1] * d[0] + wm[5] * d[1] + wm[9] * d[2], wm[2] * d[0] + wm[6] * d[1] + wm[10] * d[2]];
        const l = Math.hypot(...d); d = d.map((c) => c / l); const sky = da > 1e8, t = sky ? 1e4 : da;
        const Q = [va.cam[0] + d[0] * t, va.cam[1] + d[1] * t, va.cam[2] + d[2] * t];
        const cx = vpm[0] * Q[0] + vpm[4] * Q[1] + vpm[8] * Q[2] + vpm[12], cy = vpm[1] * Q[0] + vpm[5] * Q[1] + vpm[9] * Q[2] + vpm[13], cw = vpm[3] * Q[0] + vpm[7] * Q[1] + vpm[11] * Q[2] + vpm[15];
        if (cw <= 0) continue; const bx = Math.floor((cx / cw * 0.5 + 0.5) * W), by = Math.floor((cy / cw * 0.5 + 0.5) * h);
        if (bx < 2 || by < 2 || bx >= W - 2 || by >= h - 2) continue;
        const kb = by * w + bx + W, db = dist[kb];
        if (sky) { if (db < 1e8) continue; } else { const ex = Math.hypot(Q[0] - vb.cam[0], Q[1] - vb.cam[1], Q[2] - vb.cam[2]); if (db > 1e8 || Math.abs(db - ex) > ex * 0.03 + 0.05) continue; }
        tot++; const m = Math.max(Math.abs(C.px[ka * 4] - C.px[kb * 4]), Math.abs(C.px[ka * 4 + 1] - C.px[kb * 4 + 1]), Math.abs(C.px[ka * 4 + 2] - C.px[kb * 4 + 2])); if (m <= 12) ok++;
      }
      return tot ? +(ok / tot * 100).toFixed(1) : null;
    };
    // temporal: change % between frames, and flicker % (pixel differs from both neighbours while they agree)
    const temporal = (seq) => { const fr = []; for (let k = 0; k < 7; k++) { PF.frame(seq(k)); fr.push(grab().px); }
      let ch = 0, fl = 0; const n = fr[0].length / 4;
      for (let k = 1; k < fr.length; k++) { let c = 0; const A = fr[k - 1], B = fr[k]; for (let i = 0; i < A.length; i += 4) if (A[i] !== B[i] || A[i + 1] !== B[i + 1] || A[i + 2] !== B[i + 2]) c++; ch += c / n; }
      for (let k = 1; k < fr.length - 1; k++) { let c = 0; const A = fr[k - 1], B = fr[k], Cc = fr[k + 1];
        for (let i = 0; i < A.length; i += 4) { const ac = A[i] === Cc[i] && A[i + 1] === Cc[i + 1] && A[i + 2] === Cc[i + 2]; if (ac && (A[i] !== B[i] || A[i + 1] !== B[i + 1] || A[i + 2] !== B[i + 2])) c++; } fl += c / n; }
      return { change: +(100 * ch / (fr.length - 1)).toFixed(2), flicker: +(100 * fl / (fr.length - 2)).toFixed(2) }; };
    window.__cmp = { stereo, temporal };
  });
  const res = {};
  for (const key of KEYS) {
    const c = ALL[key], t0 = Date.now();
    const info = await p.evaluate((c) => {
      const a = window.__app, S = a.S, R = a.R;
      S.bfOpt = { ...(S.bfOpt || {}), coniferLod: c.lod || 1 };
      if (c.biome) { S.biome = c.biome; a.switchScene('biome'); } else { if (a.scene().name !== 'forest' || a.scene().bf.biome) a.switchScene('forest'); a.setPopulation(c.pop); }
      Object.assign(S, { mode: 4, arch: 'direct', align: 1, alignSS: 3, artRows: 270, surfPerFrame: 60, wind: 0 });
      const PR = R.scene.presets; for (let i = 0; i < 600; i++) { const f = window.__pf.frame(PR.edge || PR.trail); if (!f.info.bake || f.info.bake.done >= f.info.bake.total) break; }
      const bf = a.scene().bf, pop = Math.min(bf.population, bf.trees.length), T = bf.trees.slice(0, pop);
      // per-tree baked geometry of the trees in the population
      let cards = 0, kept = 0, bark0 = 0, logs = 0; const sp = {};
      for (const t of T) { const pr = bf.protos[t.variant]; if (t.log) logs++; sp[pr.species || 'broadleaf'] = (sp[pr.species || 'broadleaf'] || 0) + 1;
        cards += pr.cards; kept += pr.fol.keep.length; bark0 += pr.tiers[0].count; }
      return { trees: pop, logs, species: sp, cardsPerTree: Math.round(cards / pop), keptPerTree: Math.round(kept / pop), bark0PerTree: Math.round(bark0 / pop), atlasH: bf.atlas.h, imp: bf.imp ? bf.imp.ok !== false : null, cover: bf.stand ? +bf.stand.cover.toFixed(3) : null };
    }, c);
    const views = {};
    for (const v of VIEWS) {
      const m = await measure(p, v, {}, 3);
      const fr = await p.evaluate((v) => { const a = window.__app; const r = a.R.bfCountFragments(window.__pf.eyes(a.R.scene.presets[v]), a.S), P = r.raster.pixels, f = (o) => Object.fromEntries(['ground', 'bark', 'leaves', 'understory'].map((k) => [k, +(o[k] / P).toFixed(2)]));
        return { raster: f(r.raster), out: f(r.out), covered: +(r.out.covered / P * 100).toFixed(0) }; }, v);
      views[v] = { ...m, frag: fr };
      if (v === VIEWS[0] || v === 'dense') { const j = await p.evaluate((v) => { window.__pf.frame(window.__app.R.scene.presets[v]); return window.__pf.png(0.85); }, v); fs.writeFileSync(`${OUT}/${key}_${v}.jpg`, Buffer.from(j.split(',')[1], 'base64')); }
    }
    const mot = await p.evaluate(() => { const PR = window.__app.R.scene.presets, C = window.__cmp;
      const fwd = (P, k) => ({ ...P, pos: [P.pos[0] - Math.sin(P.yaw) * 0.04 * k, P.pos[1], P.pos[2] - Math.cos(P.yaw) * 0.04 * k] });
      return { walk: C.temporal((k) => fwd(PR.trail, k)), turn: C.temporal((k) => ({ ...PR.glade, yaw: PR.glade.yaw + k * 0.006 })), walkDense: C.temporal((k) => fwd(PR.dense, k)),
        stereo: Object.fromEntries(['trail', 'dense', 'canopy'].map((v) => [v, C.stereo(PR[v])])) }; });
    res[key] = { info, views, mot, sec: Math.round((Date.now() - t0) / 1000) };
    console.log(key, JSON.stringify(res[key]));
    fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(res, null, 1));
  }
  console.log('logs', logs.slice(0, 8)); await b.close();
})();
