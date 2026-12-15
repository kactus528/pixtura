// one tree alone: real vs texture impostor vs eye-level sprite vs vector levels V0..V3 at several distances
// images + silhouette IoU vs the real tree + colour difference + stereo (left/right) agreement
const { open, EW, EH } = require('../cell/pf_lib_r.js');
const fs = require('fs'), OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/vec';
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  const r = await p.evaluate(({ EW, EH, DISTS }) => { const a = window.__app, R = a.R, S = a.S, gl = R.gl, bf = R.scene.bf;
    S.bfOpt.vec = true; S.vimpWarm = true; S.bfOpt.understory = false; S.bfDiag = S.bfDiag || {};
    // a broadleaf tree with open ground around it (fewest neighbours within 6 m)
    let best = -1, bn = 1e9; for (let i = 0; i < Math.min(bf.population, bf.trees.length); i++) { const t = bf.trees[i]; if (bf.protos[t.variant].form !== 'broadleaf') continue;
      let n = 0; for (const u of bf.trees) if (Math.hypot(u.pos[0] - t.pos[0], u.pos[2] - t.pos[2]) < 6) n++; if (n < bn) { bn = n; best = i; } }
    const T = bf.trees[best], pr = bf.protos[T.variant], s = T.scale;
    for (let i = 0; i < 60; i++) window.__pf.frame(R.scene.presets.trail); // vimp + vector bakes
    S.bfDiag.onlyTree = best; S.bfOpt.ground = false; S.bfOpt.sky = false;
    const raw = new Uint8Array(2 * EW * EH * 4);
    const grab = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, window.__pf.fb); gl.readPixels(0, 0, 2 * EW, EH, gl.RGBA, gl.UNSIGNED_BYTE, raw); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return raw.slice(); };
    const bg = (d, i) => Math.abs(d[i] - 41) < 4 && Math.abs(d[i + 1] - 38) < 4 && Math.abs(d[i + 2] - 51) < 4;
    const mask = (d, eye) => { const m = new Uint8Array(EW * EH); for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) { const i = (y * 2 * EW + eye * EW + x) * 4; m[y * EW + x] = bg(d, i) ? 0 : 1; } return m; };
    const iou = (A, B) => { let i = 0, u = 0; for (let k = 0; k < A.length; k++) { i += A[k] & B[k]; u += A[k] | B[k]; } return u ? i / u : 1; };
    const shiftIoU = (L, Rm) => { let bestI = 0, bs = 0; for (let sh = -60; sh <= 60; sh++) { let i = 0, u = 0; for (let y = 0; y < EH; y += 2) for (let x = 60; x < EW - 60; x++) { const l = L[y * EW + x], r = Rm[y * EW + x + sh]; i += l & r; u += l | r; } const v = u ? i / u : 0; if (v > bestI) { bestI = v; bs = sh; } } return [bestI, bs]; };
    const stats = (d, m, eye) => { const h = new Map(); let n = 0, L = 0; for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) { if (!m[y * EW + x]) continue; const i = (y * 2 * EW + eye * EW + x) * 4, k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4; h.set(k, (h.get(k) || 0) + 1); n++; L += 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; } return { h, n, L: L / Math.max(n, 1) }; };
    const histD = (A, B) => { let s = 0; const ks = new Set([...A.h.keys(), ...B.h.keys()]); for (const k of ks) s += Math.abs((A.h.get(k) || 0) / A.n - (B.h.get(k) || 0) / B.n); return s / 2; };
    const cy = pr.height * 0.45 * s, kinds = [['real', { forceVec: -1 }], ['texture imp', { forceVec: -1, forceLevel: 4 }], ['eye sprite', { forceVec: -1, forceVimp: true }], ['V0', { forceVec: 0 }], ['V1', { forceVec: 1 }], ['V2', { forceVec: 2 }], ['V3', { forceVec: 3 }]];
    const out = { tree: best, variant: T.variant, height: +(pr.height * s).toFixed(1), neighbours: bn, rows: [], shots: {} };
    for (const dist of DISTS) for (const az of [0.6, 2.4]) {
      const ex = T.pos[0] + Math.sin(az) * dist, ez = T.pos[2] + Math.cos(az) * dist, ey = T.pos[1] + 1.6;
      const dx = T.pos[0] - ex, dz = T.pos[2] - ez, P = { pos: [ex, ey, ez], yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(T.pos[1] + cy - ey, dist) };
      let ref = null;
      for (const [name, d] of kinds) {
        S.bfDiag.forceVec = null; S.bfDiag.forceLevel = null; S.bfDiag.forceVimp = false; Object.assign(S.bfDiag, d);
        S.time = 0; window.__pf.frame(P); window.__pf.frame(P); const px = grab();
        const mL = mask(px, 0), mR = mask(px, 1), st = stats(px, mL, 0);
        if (!ref) ref = { mL, st };
        const [sIoU, disp] = shiftIoU(mL, mR);
        out.rows.push({ dist, az, name, iou: +iou(mL, ref.mL).toFixed(3), area: +(st.n / ref.st.n).toFixed(3), hist: +histD(st, ref.st).toFixed(3), dL: +(st.L - ref.st.L).toFixed(1), stereo: +sIoU.toFixed(3), disp, tris: Math.round(R.tris) });
        if (az === 0.6) out.shots[`${dist}_${name}`] = window.__pf.png(0.9);
      }
    }
    S.bfDiag.onlyTree = null; S.bfDiag.forceVec = null; S.bfDiag.forceLevel = null; S.bfDiag.forceVimp = false; S.bfOpt.ground = true; S.bfOpt.sky = true;
    out.mem = { vecBytes: R.vec.texBytes, vecShapes: R.vec.count, vecBuildMs: +R.vec.buildMs.toFixed(1), impBytes: R.bfT.impBytes, vimpBytes: R.vimpT && R.vimpT.bytes, per: R.vec.stats[T.variant] };
    return out; }, { EW, EH, DISTS: (process.env.DISTS || '6,12,24,48').split(',').map(Number) });
  for (const [k, v] of Object.entries(r.shots)) fs.writeFileSync(`${OUT}/${k.replace(/ /g, '_')}.jpg`, Buffer.from(v.split(',')[1], 'base64'));
  delete r.shots; fs.writeFileSync(`${OUT}/tree.json`, JSON.stringify(r, null, 1));
  console.log(JSON.stringify({ ...r, rows: undefined }), '\n' + r.rows.map((x) => [x.dist, x.az, x.name, x.iou, x.area, x.hist, x.dL, x.stereo, x.disp, x.tris].join('\t')).join('\n'), '\nerrors', logs);
  await b.close();
})();
