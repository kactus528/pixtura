// Pixel-alignment evaluation: stereo pairs rendered through R.render, reprojection consistency per motion.
const { chromium } = require('playwright');
const fs = require('fs');
const SCENES = ['forest'];
const VARIANTS = (process.env.VARIANTS || 'head,texB,vol,gravS,gravD,gravWT,gravWS,gravW,gravA,gravA25,gravA1,gravA2,gravA15').split(',');
const W = +(process.env.W || 720), ART = +(process.env.ART || 270);
const VIEWS = { forest: 'trail',  castle: { pos: [6.5, 4.2, 33.4], yaw: 0.17, pitch: -0.04 }, spire: { pos: [24.5, 9, 39], yaw: 0.5, pitch: 0.2 }, tree: { orbit: { az: 0.35, el: 0.1, r: 11.5 } } };
const OUT = __dirname + '/fw/'; fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const results = fs.existsSync(OUT + 'eval.json') && !process.env.FRESH ? JSON.parse(fs.readFileSync(OUT + 'eval.json')) : {};
  for (const scene of SCENES) {
    const p = await b.newPage({ viewport: { width: 800, height: 500 } });
    const logs = []; p.on('pageerror', (e) => logs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') logs.push(m.text().slice(0, 800)); });
    await p.goto(`http://localhost:8765/index.html?scene=${scene}`, { timeout: 180000 });
    await p.waitForFunction(() => window.__app, null, { timeout: 180000 }).catch(() => { console.log('TIMEOUT', logs.join('\n')); process.exit(1); });
    await p.evaluate(({ W }) => {
      const a = window.__app, gl = a.R.gl;
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 2 * W, W, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, 2 * W, W);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const inv = (m) => { // generic 4x4 inverse (column-major)
        const o = new Float32Array(16), a0 = m;
        const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = a0;
        const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12,
          b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
        const det = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
        o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det; o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
        o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det; o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
        o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det; o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
        o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det; o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
        return o;
      };
      const mul = (A, B) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += A[k * 4 + r] * B[c * 4 + k]; o[c * 4 + r] = s; } return o; };
      const yp = (pos, yaw, pitch) => { const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch); return new Float32Array([cy, 0, -sy, 0, sy * sp, cp, cy * sp, 0, sy * cp, -sp, cy * cp, 0, pos[0], pos[1], pos[2], 1]); };
      const rz = (r) => { const c = Math.cos(r), s = Math.sin(r); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); };
      const tr = (x) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1]);
      const fov = 1.6, tn = 1 / Math.tan(fov / 2), n = 0.08, f = 400;
      const proj = new Float32Array([tn, 0, 0, 0, 0, tn, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
      // pose: {pos,yaw,pitch,roll}; returns two eye views side by side
      const eyes = (P) => { const H = mul(yp(P.pos, P.yaw, P.pitch), rz(P.roll || 0));
        return [-0.032, 0.032].map((dx, i) => { const E = mul(H, tr(dx)); return { proj: new Float32Array(proj), view: inv(E), world: E, cam: [E[12], E[13], E[14]], vp: [i * W, 0, W, W] }; }); };
      const grab = () => { const raw = new Uint8Array(2 * W * W * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.readPixels(0, 0, 2 * W, W, gl.RGBA, gl.UNSIGNED_BYTE, raw); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return raw; };
      const shot = (P, dbg) => { const v = eyes(P); a.S.debug = dbg; a.S.time = 3; const info = a.R.render(v, fb, a.S); const raw = grab(); a.S.debug = 0; return { v, raw, info }; };
      const frame = (P) => { if (a.S.cache) for (let i = 0; i < 5; i++) shot(P, 0); if (a.S.arch === 'baked') { let n = 0, inf; do { inf = a.R.render(eyes(P), fb, a.S); n++; } while (inf.bake && inf.bake.done < inf.bake.total && n < 100); } const c = shot(P, 0), d = shot(P, 12); return { v: c.v, col: c.raw, dist: decode(d.raw), info: c.info }; };
      const decode = (raw) => { const o = new Float32Array(raw.length / 4); for (let k = 0; k < o.length; k++) { const r = raw[k * 4], g = raw[k * 4 + 1], bb = raw[k * 4 + 2]; o[k] = (r === 255 && g === 255 && bb === 255) ? 1e9 : (r / 255 + g / 65025 + bb / 16581375) * 500; } return o; };
      // reprojection consistency of eye ea in frame A against eye eb in frame B
      const consist = (A, ea, B, eb, tol = 12, map = null) => {
        const va = A.v[ea], vb = B.v[eb], vpm = mul(vb.proj, vb.view);
        let ok = 0, tot = 0, edge = 0;
        for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
          const ka = y * 2 * W + x + ea * W, da = A.dist[ka];
          const nx = (x + 0.5) / W * 2 - 1, ny = (y + 0.5) / W * 2 - 1;
          const dx = nx / va.proj[0], dy = ny / va.proj[5], wm = va.world;
          let d = [wm[0] * dx + wm[4] * dy - wm[8], wm[1] * dx + wm[5] * dy - wm[9], wm[2] * dx + wm[6] * dy - wm[10]];
          const l = Math.hypot(...d); d = d.map((c) => c / l);
          const sky = da > 1e8, t = sky ? 1e4 : da;
          const P = [va.cam[0] + d[0] * t, va.cam[1] + d[1] * t, va.cam[2] + d[2] * t];
          const cx = vpm[0] * P[0] + vpm[4] * P[1] + vpm[8] * P[2] + vpm[12], cy = vpm[1] * P[0] + vpm[5] * P[1] + vpm[9] * P[2] + vpm[13], cw = vpm[3] * P[0] + vpm[7] * P[1] + vpm[11] * P[2] + vpm[15];
          if (cw <= 0) continue;
          const bx = Math.floor((cx / cw * 0.5 + 0.5) * W), by = Math.floor((cy / cw * 0.5 + 0.5) * W);
          if (bx < 2 || by < 2 || bx >= W - 2 || by >= W - 2) continue;
          const kb = by * 2 * W + bx + eb * W, db = B.dist[kb];
          if (sky) { if (db < 1e8) continue; }
          else { const ex = Math.hypot(P[0] - vb.cam[0], P[1] - vb.cam[1], P[2] - vb.cam[2]); if (db > 1e8 || Math.abs(db - ex) > ex * 0.03 + 0.05) continue; }
          tot++;
          const m = Math.max(Math.abs(A.col[ka * 4] - B.col[kb * 4]), Math.abs(A.col[ka * 4 + 1] - B.col[kb * 4 + 1]), Math.abs(A.col[ka * 4 + 2] - B.col[kb * 4 + 2]));
          if (m <= tol) ok++; else if (map) map[ka] = 1;
          if (map && m <= tol) map[ka] = 2;
        }
        return tot ? ok / tot * 100 : null;
      };
      const png = (raw, eye = 0) => { const cv = document.createElement('canvas'); cv.width = W; cv.height = W; const cx = cv.getContext('2d'), img = cx.createImageData(W, W);
        for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const s = ((W - 1 - y) * 2 * W + x + eye * W) * 4, d = (y * W + x) * 4; img.data[d] = raw[s]; img.data[d + 1] = raw[s + 1]; img.data[d + 2] = raw[s + 2]; img.data[d + 3] = 255; }
        cx.putImageData(img, 0, 0); return cv.toDataURL('image/png'); };
      window.__al = { eyes, shot, frame, consist, png, fb };
    }, { W });
    await p.evaluate(() => { const a = window.__app; Object.assign(a.S, { mode: 4, arch: 'direct', align: 1, alignSS: 3, artRows: 270, surfPerFrame: 60, wind: 0 }); a.setPopulation(+(window.__POP || 500)); const L = window.__al; for (let i = 0; i < 300; i++) { const inf = a.R.render(L.eyes({ ...a.R.scene.presets.trail, roll: 0 }), L.fb, a.S); if (!inf.bake || inf.bake.done >= inf.bake.total) break; } });
    for (const vk of VARIANTS) {
      const t0 = Date.now();
      const r = await p.evaluate(async ({ vk, V, ART, EXTRA, W, LONG }) => {
        const a = window.__app, L = window.__al;
        const cfg = { head: { arch: 'direct', align: 0, pixelHeight: ART }, texB: { arch: 'direct', align: 0, pixelHeight: 3 * ART },
          gravW: { arch: 'direct', align: 1 }, gravWT: { arch: 'direct', align: 1, gravWorld: false }, gravWS: { arch: 'direct', align: 1, alignSil: true },
          gravD: { arch: 'deferred', align: 1 }, gravS: { arch: 'deferred', align: 1, alignSil: true }, gravA: { arch: 'direct', align: 1, cellAnchor: 0.5 }, gravA2: { arch: 'direct', align: 1, cellAnchor: 0.5, alignSS: 2 }, gravA15: { arch: 'direct', align: 1, cellAnchor: 0.5, alignSS: 1.5 }, gravA25: { arch: 'direct', align: 1, cellAnchor: 0.25 }, gravA1: { arch: 'direct', align: 1, cellAnchor: 1.0 }, vol: { arch: 'deferred', align: 3 } }[vk];
        a.R.cellO = null; a.R.cellJumps = 0; Object.assign(a.S, { cellAnchor: 0, resMode: 'A', artRows: ART, alignSS: 3, pixelHeight: ART, gravWorld: true, alignSil: false, stages: 127, mode: 4, badgeUntil: 0, cache: false }, cfg, EXTRA);
                const base = a.R.scene.presets[V];
        const P0 = { ...base, pos: [...base.pos], roll: 0 };
        const F0 = L.frame(P0);
        const fw = [-Math.sin(P0.yaw), 0, -Math.cos(P0.yaw)], rt = [Math.cos(P0.yaw), 0, -Math.sin(P0.yaw)];
        const poses = { roll: { ...P0, roll: 4 * Math.PI / 180 }, yaw: { ...P0, yaw: P0.yaw + 1.5 * Math.PI / 180 },
          strafe: { ...P0, pos: P0.pos.map((c, i) => c + rt[i] * 0.03) }, dolly: { ...P0, pos: P0.pos.map((c, i) => c + fw[i] * 0.05) } };
        const out = { info: F0.info, stereo: L.consist(F0, 0, F0, 1), stereoRL: L.consist(F0, 1, F0, 0) };
        const imgs = { base: L.png(F0.col, 0), baseR: L.png(F0.col, 1) };
        for (const [k, P] of Object.entries(poses)) { const mp = k === 'roll' || k === 'strafe' ? new Uint8Array(F0.dist.length) : null; const F = L.frame(P); out[k] = L.consist(F0, 0, F, 0, 12, mp);
          if (k === 'roll') imgs.roll = L.png(F.col, 0);
          if (mp) { const raw = new Uint8Array(mp.length * 4); for (let i = 0; i < mp.length; i++) { const c = mp[i] === 1 ? [235, 40, 40] : mp[i] === 2 ? F0.col.slice(i * 4, i * 4 + 3).map((v) => v * 0.35) : [40, 40, 90]; raw.set([...c, 255], i * 4); } imgs['miss_' + k] = L.png(raw, 0); } }
        { let prev = F0, acc = 0, mn = 100; const j0 = a.R.cellJumps || 0; for (let k = 1; k <= 30; k++) { const F = L.frame({ ...P0, pos: P0.pos.map((c, i) => c + fw[i] * 0.02 * k) }); const c = L.consist(prev, 0, F, 0); acc += c; mn = Math.min(mn, c); prev = F; } out.walk = acc / 30; out.walkMin = mn; out.jumps = (a.R.cellJumps || 0) - j0; a.R.cellO = null; L.frame(P0); }
        if (LONG) { let prev = L.frame(P0), acc = 0, mn = 100, lo = 0; const j0 = a.R.cellJumps || 0; for (let k = 1; k <= 60; k++) { const F = L.frame({ ...P0, pos: P0.pos.map((c, i) => c + fw[i] * 0.05 * k + (i === 1 ? 0.015 * Math.sin(k * 0.9) : 0)) }); const c = L.consist(prev, 0, F, 0); acc += c; mn = Math.min(mn, c); if (c < 93) lo++; prev = F; }
          out.long = { mean: acc / 60, min: mn, below93: lo, jumps: (a.R.cellJumps || 0) - j0 }; a.R.cellO = null; L.frame(P0); }
        { // apparent cell shape: mean run length of one cell identity along rows and columns (debug 11), in framebuffer pixels
          const raw = L.shot(P0, 11).raw; let rh = 0, nh = 0, rv = 0, nv = 0; const same = (i, j) => raw[i] === raw[j] && raw[i + 1] === raw[j + 1] && raw[i + 2] === raw[j + 2], bad = (i) => (raw[i] > 250 && raw[i + 1] > 250 && raw[i + 2] > 250) || (raw[i] > 220 && raw[i + 1] < 20 && raw[i + 2] < 20);
          for (let y = 0; y < W; y += 3) { let run = 0; for (let x = 0; x < W; x++) { const i = (y * 2 * W + x) * 4; if (bad(i)) { run = 0; continue; } run++; if (x === W - 1 || !same(i, i + 4)) { if (run < W / 4) { rh += run; nh++; } run = 0; } } }
          for (let x = 0; x < W; x += 3) { let run = 0; for (let y = 0; y < W; y++) { const i = (y * 2 * W + x) * 4; if (bad(i)) { run = 0; continue; } run++; if (y === W - 1 || !same(i, i + 8 * W)) { if (run < W / 4) { rv += run; nv++; } run = 0; } } }
          out.cellW = rh / nh; out.cellH = rv / nv; }
        { const raw = L.shot(P0, 9).raw, k = Math.round(W / ART); let sh = 0, sv = 0, n = 0;
          for (let y = 0; y < W - k; y++) for (let x = 0; x < W - k; x++) { const i = (y * 2 * W + x) * 4; if (raw[i] === 255 && raw[i + 1] === 255 && raw[i + 2] === 255) continue;
            const r = (j) => raw[j] === raw[i] && raw[j + 1] === raw[i + 1] && raw[j + 2] === raw[i + 2]; n++; if (r(i + 4 * k)) sh++; if (r(i + 4 * k * 2 * W)) sv++; }
          out.dupH = sh / n * 100; out.dupV = sv / n * 100; imgs.texel = L.png(raw, 0); }
        imgs.cells = L.png(L.shot(P0, 11).raw, 0); imgs.cellsRoll = L.png(L.shot(poses.roll, 11).raw, 0);
        // frame cost (SwiftShader; relative only): 3 synced renders
        const gl = a.R.gl, px = new Uint8Array(4), ts = [];
        for (let i = 0; i < 3; i++) { const t = performance.now(); a.R.render(L.eyes(P0), L.fb, a.S); gl.bindFramebuffer(gl.FRAMEBUFFER, L.fb); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); ts.push(performance.now() - t); }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        out.ms = ts.sort((x, y) => x - y)[1];
        // fraction of pixels without a placeable sample (debug 11 red)
        const c = L.shot(P0, 11).raw; let red = 0; for (let k = 0; k < c.length; k += 4) if (c[k] > 220 && c[k + 1] < 20 && c[k + 2] < 20) red++; out.noSample = red / (c.length / 4) * 100;
        return { out, imgs };
      }, { vk, W, LONG: process.env.LONG !== '0', V: VIEWS[scene], ART, EXTRA: JSON.parse(process.env.EXTRA || '{}') });
      for (const [k, d] of Object.entries(r.imgs)) fs.writeFileSync(`${OUT}${scene}_${vk}_${k}.png`, Buffer.from(d.split(',')[1], 'base64'));
      results[`${scene}_${vk}`] = r.out;
      fs.writeFileSync(OUT + 'eval.json', JSON.stringify(results, null, 1));
      const o = r.out; console.log(scene, vk, `${((Date.now() - t0) / 1000).toFixed(0)}s`, ['stereo', 'roll', 'yaw', 'strafe', 'dolly', 'walk', 'walkMin', 'jumps', 'cellW', 'cellH', 'dupH', 'dupV'].map((k) => `${k} ${o[k]?.toFixed(1)}`).join(' '), `long ${JSON.stringify(o.long || {})} ms ${o.ms.toFixed(0)} nosamp ${o.noSample.toFixed(2)} rows ${o.info.h}`);
    }
    if (logs.length) console.log(logs.slice(0, 5).join('\n'));
    await p.close();
  }
  await b.close();
})();
