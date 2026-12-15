// walking: temporal stability (pixels that change between consecutive frames, 3 cm steps) and LOD transitions (automatic
// mode walking in from 70 m to 6 m: size of the change on the frames where the level switches vs ordinary frames)
const { open, EW, EH } = require('../cell/pf_lib_r.js');
const fs = require('fs');
(async () => {
  process.env.SCENE = 'forest';
  const { b, p, logs } = await open(500);
  const r = await p.evaluate(({ EW, EH }) => { const a = window.__app, R = a.R, S = a.S, gl = R.gl, bf = R.scene.bf;
    S.bfOpt.vec = true; S.vimpWarm = true; S.bfOpt.understory = false; S.bfDiag = S.bfDiag || {};
    for (let i = 0; i < 60; i++) window.__pf.frame(R.scene.presets.trail);
    const best = 100, T = bf.trees[best], pr = bf.protos[T.variant], cy = pr.height * 0.45 * T.scale;
    S.bfDiag.onlyTree = best; S.bfOpt.ground = false; S.bfOpt.sky = false;
    const raw = new Uint8Array(2 * EW * EH * 4), grab = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, window.__pf.fb); gl.readPixels(0, 0, 2 * EW, EH, gl.RGBA, gl.UNSIGNED_BYTE, raw); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return raw.slice(); };
    const isBg = (d, i) => Math.abs(d[i] - 41) < 4 && Math.abs(d[i + 1] - 38) < 4 && Math.abs(d[i + 2] - 51) < 4;
    const diff = (A, B) => { let ch = 0, un = 0; for (let i = 0; i < A.length; i += 4) { const fa = !isBg(A, i), fb = !isBg(B, i); if (fa || fb) { un++; if (A[i] !== B[i] || A[i + 1] !== B[i + 1] || A[i + 2] !== B[i + 2]) ch++; } } return un ? ch / un : 0; };
    const az = 0.6, pose = (d) => { const ex = T.pos[0] + Math.sin(az) * d, ez = T.pos[2] + Math.cos(az) * d, ey = T.pos[1] + 1.6; return { pos: [ex, ey, ez], yaw: Math.atan2(-(T.pos[0] - ex), -(T.pos[2] - ez)), pitch: Math.atan2(T.pos[1] + cy - ey, d) }; };
    const set = (d) => { S.bfDiag.forceVec = null; S.bfDiag.forceLevel = null; S.bfDiag.forceVimp = false; Object.assign(S.bfDiag, d); };
    const out = { temporal: [], walk: [] };
    // temporal: 12 m and 30 m, 20 frames of 3 cm steps toward the tree
    for (const d0 of [12, 30]) for (const [name, d] of [['real', { forceVec: -1 }], ['texture imp', { forceVec: -1, forceLevel: 4 }], ['eye sprite', { forceVec: -1, forceVimp: true }], ['V0', { forceVec: 0 }], ['V1', { forceVec: 1 }], ['V2', { forceVec: 2 }], ['V3', { forceVec: 3 }]]) {
      set(d); let prev = null; const ch = [];
      for (let k = 0; k < 20; k++) { S.time = 0; window.__pf.frame(pose(d0 - k * 0.03)); const px = grab(); if (prev) ch.push(diff(prev, px)); prev = px; }
      ch.sort((x, y) => x - y); out.temporal.push({ dist: d0, name, median: +ch[ch.length >> 1].toFixed(3), max: +ch[ch.length - 1].toFixed(3) });
    }
    // automatic walk 70 m -> 6 m, 0.25 m per frame
    set({}); R.vecPrev = null; let prev = null, lvPrev = null;
    for (let d = 70; d >= 6; d -= 0.25) { S.time = 0; window.__pf.frame(pose(d)); const px = grab(), st = R.vecStats ? R.vecStats.indexOf(1) - 1 : -9;
      const ch = prev ? diff(prev, px) : 0; out.walk.push({ d, lv: st, ch: +ch.toFixed(3), sw: lvPrev !== null && st !== lvPrev }); prev = px; lvPrev = st; }
    S.bfDiag.onlyTree = null; S.bfOpt.ground = true; S.bfOpt.sky = true; set({});
    return out; }, { EW, EH });
  fs.writeFileSync('/tmp/claude-0/s/584321757176/scratchpad/vec/motion.json', JSON.stringify(r, null, 1));
  console.log(r.temporal.map((x) => [x.dist, x.name, x.median, x.max].join('\t')).join('\n'));
  const sw = r.walk.filter((w) => w.sw), ord = r.walk.filter((w) => !w.sw && w.ch).map((w) => w.ch).sort((x, y) => x - y);
  console.log('switches', JSON.stringify(sw), 'ordinary median', ord[ord.length >> 1], 'p90', ord[Math.floor(ord.length * 0.9)], 'errors', logs);
  await b.close();
})();
