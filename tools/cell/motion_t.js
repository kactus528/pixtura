// per-art-cell shading vs reference under motion: frame-to-frame change (temporal stability) and per-frame difference
const { open } = require('./pf_lib_r.js'); const fs = require('fs');
(async () => {
  const { b, p, logs } = await open(500);
  const res = await p.evaluate(() => {
    const a = window.__app, S = a.S, R = a.R, gl = R.gl, PR = R.scene.presets;
    const grab = () => { const w = R.targets.w, h = R.targets.h, px = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, R.targets.cfb); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return px; };
    const ch = (A, B) => { let c = 0; for (let i = 0; i < A.length; i += 4) if (A[i] !== B[i] || A[i + 1] !== B[i + 1] || A[i + 2] !== B[i + 2]) c++; return 100 * c / (A.length / 4); };
    // a near-trunk pose: the tree closest to the trail preset, 1.6 m from it, looking at it
    const T = R.scene.bf.trees, tp = PR.trail.pos; let best = null, bd = 1e9;
    for (const t of T.slice(0, 500)) { const d = Math.hypot(t.pos[0] - tp[0], t.pos[2] - tp[2]); if (d < bd && d > 3) { bd = d; best = t; } }
    const dx = best.pos[0] - tp[0], dz = best.pos[2] - tp[2], L = Math.hypot(dx, dz), yaw = Math.atan2(-dx, -dz);
    const near = { pos: [best.pos[0] - dx / L * 1.6, best.pos[1] + 1.7, best.pos[2] - dz / L * 1.6], yaw, pitch: 0.25 };
    const fwd = (P, k) => ({ ...P, pos: [P.pos[0] - Math.sin(P.yaw) * 0.04 * k, P.pos[1], P.pos[2] - Math.cos(P.yaw) * 0.04 * k] }); // 4 cm per frame (~2.9 m/s at 72 Hz)
    const seqs = {
      'stationary (wind)': (k) => ({ P: PR.dense, t: 10 + k / 72 }),
      'walking': (k) => ({ P: fwd(PR.trail, k), t: 10 + k / 72 }),
      'head rotation': (k) => ({ P: { ...PR.glade, yaw: PR.glade.yaw + k * 0.006 }, t: 10 + k / 72 }), // 0.34 deg per frame (~25 deg/s)
      'close foliage': (k) => ({ P: { ...near, yaw: near.yaw + k * 0.002 }, t: 10 + k / 72 }),
    };
    const out = {}; const base = { ...S.bfOpt }; S.wind = 0.6;
    for (const [name, f] of Object.entries(seqs)) {
      const run = (cell) => { S.bfOpt = { ...base, cellShade: cell }; const fr = [];
        for (let k = 0; k < 7; k++) { const q = f(k); S.time = q.t; window.__pf.frame(q.P); fr.push(grab()); }
        return fr; };
      const A = run(false), B = run(true);
      const chA = [], chB = [], d = [];
      for (let k = 1; k < A.length; k++) { chA.push(ch(A[k - 1], A[k])); chB.push(ch(B[k - 1], B[k])); }
      for (let k = 0; k < A.length; k++) d.push(ch(A[k], B[k]));
      const m = (x) => +(x.reduce((s, v) => s + v, 0) / x.length).toFixed(2);
      out[name] = { changeRef: m(chA), changeCell: m(chB), diff: m(d) };
      S.bfOpt = { ...base, cellShade: false }; window.__pf.frame(f(3).P); out[name].jA = window.__pf.png(0.92);
      S.bfOpt = { ...base, cellShade: true }; window.__pf.frame(f(3).P); out[name].jB = window.__pf.png(0.92);
    }
    S.bfOpt = base; S.wind = 0;
    return out;
  });
  for (const [k, v] of Object.entries(res)) { const n = k.split(' ')[0]; fs.writeFileSync(`cell/m_${n}_ref.jpg`, Buffer.from(v.jA.split(',')[1], 'base64')); fs.writeFileSync(`cell/m_${n}_cell.jpg`, Buffer.from(v.jB.split(',')[1], 'base64')); delete v.jA; delete v.jB; console.log(k, JSON.stringify(v)); }
  console.log('logs', logs.slice(0, 5)); await b.close();
})();
