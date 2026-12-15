// visibility-driven impostors in motion and under a moving sun (SwiftShader, Quest-sized stereo):
//  1. movement: 16 teleport jumps of 0.75 m around a 3 m square at each spot (as the Quest Impostor check): per jump the
//     sprite <-> geometry swaps, sprite direction changes, sprites drawn, pixels changed against the existing renderer
//  2. stereo depth: per-pixel distance (debug view 12) of the aggressive set against the existing renderer, where they differ:
//     the depth error as binocular disparity error (arcmin, 64 mm IPD)
//  3. sun: sprites baked at 15:30, then the sun moved to 10:00 (atlas rebaked): sprites relit from their normals (frozen),
//     not relit (stale), and rebaked; colour error on sprite pixels against the rebaked sprites
process.env.SCENE = 'forest'; const ONLYSUN = !!process.env.H1; process.env.EW = process.env.EW || '1440'; process.env.EH = process.env.EH || '1584';
const fs = require('fs');
const { open } = require('../cell/pf_lib_r.js');
const OUT = '/tmp/claude-0/s/584321757176/scratchpad/imp';
(async () => {
  const { b, p, logs } = await open(500);
  const res = await p.evaluate(async ([H1, ONLYSUN]) => {
    const a = window.__app, S = a.S, R = a.R, gl = R.gl, PF = window.__pf, PR = R.scene.presets, H = R.scene.height;
    Object.defineProperty(S, 'time', { get: () => 0, set() {}, configurable: true });
    const base = { ...S.bfOpt, imp: false };
    S.bfOpt = { ...base, vis: true, vimp: true }; PF.frame(PR.trail);
    for (let i = 0; i < 100 && R.visStatus === 'loading'; i++) await new Promise((r) => setTimeout(r, 100));
    for (let k = 0; k < 40 && !R.vimpReady; k++) PF.frame(PR.trail);
    const grab = () => { const w = R.targets.w, h = R.targets.h, px = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, R.targets.cfb); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return px; };
    const dif = (A, B) => { let d = 0; for (let i = 0; i < A.length; i += 4) if (A[i] !== B[i] || A[i + 1] !== B[i + 1] || A[i + 2] !== B[i + 2]) d++; return 100 * d / (A.length / 4); };
    const PATH = [[0, 0], [0.75, 0], [1.5, 0], [2.25, 0], [3, 0], [3, 0.75], [3, 1.5], [3, 2.25], [3, 3], [2.25, 3], [1.5, 3], [0.75, 3], [0, 3], [0, 2.25], [0, 1.5], [0, 0.75], [0, 0]];
    const at = (P, o) => { const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), x = P.pos[0] + fx * o[0] - fz * o[1], z = P.pos[2] + fz * o[0] + fx * o[1]; return { ...P, pos: [x, H(x, z) + 1.7, z] }; };
    const IMPC = { vis: true, vimp: true }, IMPA = { vis: true, visAgg: true, vimp: true, vimpAgg: true };
    const move = {};
    for (const nm of ONLYSUN ? [] : ['trail', 'dense', 'glade']) {
      const rows = [];
      for (const [k, o] of [['impC', IMPC], ['impA', IMPA]]) {
        const st = { swaps: [], dirSw: [], n: [], diff: [], diffVis: [] };
        S.bfOpt = { ...base, ...o }; R.vis.cur = -1; PF.frame(at(PR[nm], PATH[0])); PF.frame(at(PR[nm], PATH[0]));
        for (let j = 1; j < PATH.length; j++) {
          const P = at(PR[nm], PATH[j]);
          S.bfOpt = { ...base, ...o }; PF.frame(P); const v = R.vimpStats || { swaps: 0, dirSw: 0, n: 0 }; const img = grab();
          st.swaps.push(v.swaps); st.dirSw.push(v.dirSw); st.n.push(v.n);
          if (j % 4 === 0) { // against the existing renderer and the same visibility set without sprites, here (then back to the sprite state)
            const keep = [R.vimpPrev.slice(), R.vimpSeen.slice(), R.bfImpDirs.slice(), R.vimpFrame, R.vis.cur];
            S.bfOpt = { ...base }; PF.frame(P); const ref = grab();
            S.bfOpt = { ...base, vis: true, visAgg: o.visAgg === true }; R.vis.cur = -1; PF.frame(P); const vis = grab();
            [R.vimpPrev, R.vimpSeen, R.bfImpDirs, R.vimpFrame, R.vis.cur] = keep;
            st.diff.push(+dif(ref, img).toFixed(2)); st.diffVis.push(+dif(vis, img).toFixed(2));
          }
        }
        rows.push({ k, ...st });
      }
      move[nm] = rows;
    }
    // stereo depth: distance per pixel (debug 12), both eyes
    const dist = () => { const px = grab(), d = new Float32Array(px.length / 4); for (let i = 0; i < d.length; i++) { const r = px[4 * i] / 255, g = px[4 * i + 1] / 255, bb = px[4 * i + 2] / 255; d[i] = (r + g / 255 + bb / 65025) * 500; } return d; };
    const depth = {};
    for (const nm of ONLYSUN ? [] : ['trail', 'dense', 'glade']) {
      const P = PR[nm]; S.debug = 12;
      S.bfOpt = { ...base }; PF.frame(P); PF.frame(P); const A = dist();
      S.bfOpt = { ...base, ...IMPA }; R.vis.cur = -1; PF.frame(P); PF.frame(P); const B = dist(); S.debug = 0;
      const errs = []; let changed = 0;
      for (let i = 0; i < A.length; i++) { if (A[i] > 450 || B[i] > 450) continue; const e = Math.abs(1 / A[i] - 1 / B[i]) * 0.064 * 3437.75; if (Math.abs(A[i] - B[i]) > 0.05) { changed++; errs.push(e); } }
      errs.sort((x, y) => x - y); const q = (f) => +(errs.length ? errs[Math.floor(f * (errs.length - 1))] : 0).toFixed(2);
      depth[nm] = { changedPct: +(100 * changed / A.length).toFixed(2), med: q(0.5), p90: q(0.9), p99: q(0.99) };
    }
    // sun: bake at the current hour, then move the sun
    const sun = {}; const P = PR.glade, h0 = S.hour, h1 = H1;
    const settle = () => { for (let k = 0; k < 200; k++) { const f = PF.frame(P); const bk = f.info.bake; if ((!bk || bk.done >= bk.total) && R.vimpK && R.vimpK.i >= R.vimpK.steps.length && k > 3) break; } };
    S.bfOpt = { ...base, ...IMPA, vimpRelight: true }; settle(); const img0 = grab(), px0 = PF.png(0.9);
    S.vimpFreeze = true; S.hour = h1; a.refreshMaterials(); if (R.renderShadow) R.renderShadow(R.tod); settle(); PF.frame(P);
    const relit = grab(), pxRelit = PF.png(0.9);
    const keepSun = R.vimpSunV.map((x) => x.slice()); R.vimpSunV = R.vimpSunV.map(() => R.tod.sunDir.slice()); PF.frame(P); const stale = grab(), pxStale = PF.png(0.9); R.vimpSunV = keepSun;
    S.vimpFreeze = false; const tr0 = performance.now(); let fr = 0; while (R.vimpK.i < R.vimpK.steps.length || fr === 0) { PF.frame(P); fr++; if (fr > 50) break; } sun.rebake = { frames: fr, wallMs: Math.round(performance.now() - tr0), cpuMs: Math.round(R.vimpK.ms) };
    settle(); PF.frame(P); const fresh = grab(), pxFresh = PF.png(0.9);
    S.bfOpt = { ...base }; PF.frame(P); const geo = grab(); S.bfOpt = { ...base, ...IMPA };
    const err = (X) => { let s = 0, n = 0; for (let i = 0; i < X.length; i += 4) { if (fresh[i] === geo[i] && fresh[i + 1] === geo[i + 1] && fresh[i + 2] === geo[i + 2]) continue; n++; s += (Math.abs(X[i] - fresh[i]) + Math.abs(X[i + 1] - fresh[i + 1]) + Math.abs(X[i + 2] - fresh[i + 2])) / 3; } return { px: n, meanErr: +(s / Math.max(1, n)).toFixed(2) }; };
    const lum = (X) => { let s = 0; for (let i = 0; i < X.length; i += 4) s += X[i] + X[i + 1] + X[i + 2]; return s / (X.length / 4) / 3; };
    sun.hours = [h0, h1]; sun.relit = err(relit); sun.stale = err(stale); sun.meanLum = { before: +lum(img0).toFixed(1), fresh: +lum(fresh).toFixed(1) };
    S.hour = h0; a.refreshMaterials(); S.bfOpt = base;
    return { move, depth, sun, shots: { px0, pxRelit, pxStale, pxFresh } };
  }, [+(process.env.H1 || 10), ONLYSUN]);
  const w = (f, d) => fs.writeFileSync(`${OUT}/${f}`, Buffer.from(d.split(',')[1], 'base64'));
  for (const [k, d] of Object.entries(res.shots)) w(`sun${process.env.H1 || ''}_${k}.jpg`, d); delete res.shots;
  fs.writeFileSync(`${OUT}/move${process.env.H1 || ''}.json`, JSON.stringify(res, null, 1));
  const m = (x) => (x.length ? (x.reduce((s, y) => s + y, 0) / x.length).toFixed(2) : '-');
  for (const [nm, rows] of Object.entries(res.move)) for (const r of rows) console.log(nm.padEnd(6), r.k, 'swaps/jump', m(r.swaps), 'max', Math.max(...r.swaps), 'dirSw/jump', m(r.dirSw), 'sprites', m(r.n), 'diff vs ref', r.diff.join(','), 'vs vis', r.diffVis.join(','));
  console.log('depth', JSON.stringify(res.depth)); console.log('sun', JSON.stringify(res.sun)); console.log('logs', logs.slice(0, 6)); await b.close();
})();
