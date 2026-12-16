// shared page setup for the performance study: Quest-2-like stereo views rendered through R.render
const { chromium } = require('playwright');
const EW = +(process.env.EW || 1440), EH = +(process.env.EH || 1584);
async function open(pop = 500) {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 800, height: 500 } });
  const ROOT = process.env.ROOT || '/home/user/pixel-art-renderer', fs = require('fs'), path = require('path'), MT = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css' };
  await p.route('http://localhost:8765/**', (rt) => { const u = new URL(rt.request().url()), f = path.join(ROOT, decodeURIComponent(u.pathname));
    if (!f.startsWith(ROOT) || !fs.existsSync(f)) return rt.fulfill({ status: 404, body: '' });
    rt.fulfill({ status: 200, contentType: MT[path.extname(f)] || 'application/octet-stream', body: fs.readFileSync(f) }); });
  const logs = []; p.on('pageerror', (e) => logs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') logs.push(m.text().slice(0, 500)); });
  await p.goto('http://localhost:8765/index.html?scene=' + (process.env.SCENE || 'battlefield'), { timeout: 180000 });
  await p.waitForFunction(() => window.__app, null, { timeout: 180000 });
  await p.evaluate(({ EW, EH, pop }) => {
    const a = window.__app, gl = a.R.gl;
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 2 * EW, EH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, 2 * EW, EH);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const mul = (A, B) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += A[k * 4 + r] * B[c * 4 + k]; o[c * 4 + r] = s; } return o; };
    const rigidInv = (m) => { const o = new Float32Array(16); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[j * 4 + i] = m[i * 4 + j]; for (let i = 0; i < 3; i++) o[12 + i] = -(o[i] * m[12] + o[4 + i] * m[13] + o[8 + i] * m[14]); o[15] = 1; return o; };
    const yp = (pos, yaw, pitch) => { const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch); return new Float32Array([cy, 0, -sy, 0, sy * sp, cp, cy * sp, 0, sy * cp, -sp, cy * cp, 0, pos[0], pos[1], pos[2], 1]); };
    const tr = (x) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1]);
    const n = 0.08, f = 400, tx = 1.0, ty = 1.11; // ~90 x 96 degrees per eye
    const proj = new Float32Array([1 / tx, 0, 0, 0, 0, 1 / ty, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]);
    const eyes = (P) => { const H = yp(P.pos, P.yaw, -P.pitch); return [-0.032, 0.032].map((dx, i) => { const E = mul(H, tr(dx)); return { proj: new Float32Array(proj), view: rigidInv(E), world: E, cam: [E[12], E[13], E[14]], vp: [i * EW, 0, EW, EH] }; }); };
    const px = new Uint8Array(4);
    const frame = (P, sync = true) => { const v = eyes(P); const t0 = performance.now(); const info = a.R.render(v, fb, a.S); const cpu = performance.now() - t0; if (sync) { gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null); } return { ms: performance.now() - t0, cpu, info }; };
    const png = (q = 0.88) => { const W = EW, H = EH, raw = new Uint8Array(2 * W * H * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.readPixels(0, 0, 2 * W, H, gl.RGBA, gl.UNSIGNED_BYTE, raw); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const cx = cv.getContext('2d'), img = cx.createImageData(W, H);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const s = ((H - 1 - y) * 2 * W + x) * 4, d = (y * W + x) * 4; img.data[d] = raw[s]; img.data[d + 1] = raw[s + 1]; img.data[d + 2] = raw[s + 2]; img.data[d + 3] = 255; }
      cx.putImageData(img, 0, 0); return cv.toDataURL('image/jpeg', q); };
    // wrap bfFrame to time the CPU culling + grouping
    const R = a.R, orig = R.bfFrame.bind(R); R.bfFrameMs = 0; R.bfFrame = (...x) => { const t = performance.now(); orig(...x); R.bfFrameMs = performance.now() - t; };
    window.__pf = { eyes, frame, png, fb };
    a.S.mode = 4; a.S.arch = 'direct'; a.S.align = 1; a.S.alignSS = 3; a.S.artRows = 270; a.S.surfPerFrame = 60; a.S.wind = 0; a.setPopulation(pop);
  }, { EW, EH, pop });
  // finish the bake
  await p.evaluate(() => { const PR = window.__app.R.scene.presets, P = PR.edge || PR.trail; if (P) for (let i = 0; i < 400; i++) { const f = window.__pf.frame(P); if (!f.info.bake || f.info.bake.done >= f.info.bake.total) break; } });
  return { b, p, logs };
}
// median frame with per-segment (synced) timings
async function measure(p, pose, setup = {}, n = 5) {
  return p.evaluate(({ pose, setup, n }) => {
    const a = window.__app, S = a.S, R = a.R;
    const keep = {}; for (const k of Object.keys(setup)) keep[k] = S[k];
    Object.assign(S, JSON.parse(JSON.stringify(setup)));
    const P = typeof pose === 'string' ? R.scene.presets[pose] : pose;
    window.__pf.frame(P); // warm (bake strips etc.)
    const runs = [];
    for (let i = 0; i < n; i++) { S.profile = false; const f = window.__pf.frame(P); runs.push({ ms: f.ms, cpu: f.cpu }); }
    S.profile = true; const seg = []; for (let i = 0; i < 3; i++) { const f = window.__pf.frame(P); seg.push(f.info.segMs); } S.profile = false;
    runs.sort((x, y) => x.ms - y.ms); const med = runs[n >> 1];
    const segMed = {}; for (const k of Object.keys(seg[0] || {})) { const v = seg.map((s) => s[k] || 0).sort((x, y) => x - y); segMed[k] = +v[1].toFixed(1); }
    const out = { ms: +med.ms.toFixed(1), cpu: +med.cpu.toFixed(2), bfFrameMs: +R.bfFrameMs.toFixed(2), seg: segMed, dc: R.dc, tris: Math.round(R.tris), vis: R.bfStats.visible, tiers: R.bfStats.tiers.join('/'), internal: `${R.targets.w}x${R.targets.h}` };
    Object.assign(S, keep); return out;
  }, { pose, setup, n });
}
module.exports = { open, measure, EW, EH };
