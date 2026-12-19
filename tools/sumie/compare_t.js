// Pixel art vs sumi-e on the Forest Walk: identical camera paths, geometry and internal rows.
// Frame time (SwiftShader: relative only, not a Quest number), draw calls, triangles, memory, stereo consistency
// (left eye reprojected into the right with the distance buffer), temporal stability (slow walk), and sumi-e at more
// aggressive tree LOD (image change against sumi-e at the normal LOD). Output JSON = argv[2]; images argv[2]_*.jpg
process.env.SCENE = 'forest';
const fs = require('fs');
const { open, measure } = require('../cell/pf_lib_r.js');
const POSES = (process.env.POSES || 'trail,dense,glade').split(',');
const ROWS = (process.env.ROWS || '540,810').split(',').map(Number);
(async () => {
  const { b, p, logs } = await open(500);
  await p.evaluate(() => {
    const a = window.__app, R = a.R, gl = R.gl, PF = window.__pf;
    Object.defineProperty(a.S, 'time', { get: () => 0, set() {}, configurable: true });
    const grab = () => { const w = R.targets.w, h = R.targets.h, px = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, R.targets.cfb); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return { px, w, h }; };
    const mul = (A, B) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += A[k * 4 + r] * B[c * 4 + k]; o[c * 4 + r] = s; } return o; };
    const decode = (px) => { const o = new Float32Array(px.length / 4); for (let k = 0; k < o.length; k++) { const r = px[k * 4], g = px[k * 4 + 1], bb = px[k * 4 + 2]; o[k] = (r === 255 && g === 255 && bb === 255) ? 1e9 : (r / 255 + g / 65025 + bb / 16581375) * 500; } return o; };
    const stereo = (P) => {
      const v = PF.eyes(P); a.S.debug = 0; R.render(v, PF.fb, a.S); const C = grab(); a.S.debug = 12; R.render(v, PF.fb, a.S); const D = grab(); a.S.debug = 0;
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
    // temporal: 7 frames, 3 cm forward per frame: change % between frames, flicker % (differs from both neighbours, which agree)
    const temporal = (P) => { const fr = []; for (let k = 0; k < 7; k++) { const f = Math.sin(P.yaw), c = Math.cos(P.yaw); PF.frame({ ...P, pos: [P.pos[0] - f * 0.03 * k, P.pos[1], P.pos[2] - c * 0.03 * k] }); fr.push(grab().px); }
      let ch = 0, fl = 0; const n = fr[0].length / 4;
      for (let k = 1; k < fr.length; k++) { let c = 0; const A = fr[k - 1], B = fr[k]; for (let i = 0; i < A.length; i += 4) if (Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]) > 24) c++; ch += c / n; }
      for (let k = 1; k < fr.length - 1; k++) { let c = 0; const A = fr[k - 1], B = fr[k], Cc = fr[k + 1];
        for (let i = 0; i < A.length; i += 4) { const ac = Math.abs(A[i] - Cc[i]) + Math.abs(A[i + 1] - Cc[i + 1]) + Math.abs(A[i + 2] - Cc[i + 2]) <= 24; if (ac && Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]) > 24) c++; } fl += c / n; }
      return { change: +(100 * ch / (fr.length - 1)).toFixed(2), flicker: +(100 * fl / (fr.length - 2)).toFixed(2) }; };
    // image difference against a reference frame (luminance): mean |d| and % of pixels with |d| > 24
    const diff = (A, B) => { let s = 0, big = 0; const n = A.length / 4; for (let i = 0; i < A.length; i += 4) { const d = Math.abs((A[i] * 0.3 + A[i + 1] * 0.59 + A[i + 2] * 0.11) - (B[i] * 0.3 + B[i + 1] * 0.59 + B[i + 2] * 0.11)); s += d; if (d > 24) big++; } return { mean: +(s / n).toFixed(2), pct: +(100 * big / n).toFixed(2) }; };
    window.__cmp = { stereo, temporal, grab, diff };
  });
  const SETS = process.env.SET === 'blots'; // sumi-e foliage study: pixel, sumi-e leaf cards, sumi-e blots (+ blots at coarser LOD)
  const cfg = (style, rows, lodRows, fol) => style === 'pixel'
    ? { style, align: 1, alignSS: rows / 270, artRows: 270, pixelHeight: rows, lodRows: lodRows || 0 }
    : { style, align: 1, alignSS: rows / 270, artRows: 270, pixelHeight: rows, lodRows: lodRows || 0, inkFoliage: fol || (SETS ? 'cards' : 'cards') }; // sumi-e ignores alignment: rows = pixelHeight
  const res = { note: 'SwiftShader (software GL) timings: relative only, not Quest numbers', rows: ROWS, poses: {} };
  for (const pose of POSES) {
    const r = res.poses[pose] = {};
    const LIST = (rows) => SETS ? [['pixel', cfg('pixel', rows)], ['sumie_cards', cfg('sumie', rows, 0, 'cards')], ['sumie_blots', cfg('sumie', rows, 0, 'blots')], ['sumie_blots_lod135', cfg('sumie', rows, 135, 'blots')]] : null;
    for (const rows of ROWS) for (const [k, c] of LIST(rows) || [['pixel', cfg('pixel', rows)], ['sumie', cfg('sumie', rows)], ...(rows === ROWS[0] ? [['sumie_lod135', cfg('sumie', rows, 135)], ['sumie_lod90', cfg('sumie', rows, 90)], ['pixel_lod135', cfg('pixel', rows, 135)]] : [])]) {
      const m = await measure(p, pose, c, 5);
      const extra = await p.evaluate(({ pose, c, k, rows, first }) => {
        const a = window.__app, S = a.S, R = a.R, PF = window.__pf, X = window.__cmp, P = R.scene.presets[pose];
        const keep = {}; for (const q of Object.keys(c)) keep[q] = S[q]; Object.assign(S, c);
        const f = PF.frame(P); PF.frame(P); const img = X.grab();
        const o = { marks: S.style === 'sumie' && S.inkFoliage === 'blots' ? R.blotMarks : undefined, lh: f.info.h, w: f.info.w, texMB: +(R.texBytesEstimate() / 1048576).toFixed(1), bakedMB: +(R.bfTexBytes() / 1048576).toFixed(1), targetMB: +((f.info.gbytes || 0) / 1048576).toFixed(1) };
        if (!k.includes('lod')) { o.stereo = X.stereo(P); o.temporal = X.temporal(P); }
        window.__ref = window.__ref || {}; const rk = c.style + (c.inkFoliage || '') + rows;
        if (!k.includes('lod')) window.__ref[rk] = img.px; else if (window.__ref[rk]) o.vsNormalLod = X.diff(window.__ref[rk], img.px);
        o.png = PF.png(0.88);
        Object.assign(S, keep); return o;
      }, { pose, c, k, rows });
      fs.writeFileSync(`${process.argv[2]}_${pose}_${k}_${rows}.jpg`, Buffer.from(extra.png.split(',')[1], 'base64')); delete extra.png;
      r[k + '_' + rows] = { ms: m.ms, cpu: m.cpu, dc: m.dc, tris: m.tris, seg: m.seg, ...extra };
      console.log(pose, k, rows, JSON.stringify(r[k + '_' + rows]).slice(0, 300));
    }
  }
  fs.writeFileSync(process.argv[2], JSON.stringify(res, null, 1)); console.log('logs', logs.slice(0, 6)); await b.close();
})();
