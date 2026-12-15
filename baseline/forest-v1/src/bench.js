// Benchmark: frame cost, temporal stability (shimmer) and palette discipline for each mode.
const $ = (id) => document.getElementById(id);

const CONFIGS = [
  { key: 'm1', label: '1 · Conventional 3D', mode: 1 },
  { key: 'm2', label: '2 · Conventional + pixelation', mode: 2 },
  { key: 'm3', label: '3 · Authored tiles (deferred)', mode: 3, arch: 'deferred' },
  { key: 'm4d', label: '4 · Grammar · deferred G-buffer', mode: 4, arch: 'deferred' },
  { key: 'm4f', label: '4 · Grammar · forward texel-space', mode: 4, arch: 'forward' },
  // artistic-intelligence stages, cumulative (deferred)
  { key: 's0', label: 'Stages off (v1 material grammar)', mode: 4, arch: 'deferred', stages: 0 },
  { key: 's1', label: '+ structural grammar', mode: 4, arch: 'deferred', stages: 1 },
  { key: 's3', label: '+ hierarchical detail', mode: 4, arch: 'deferred', stages: 3 },
  { key: 's7', label: '+ compositional grammar', mode: 4, arch: 'deferred', stages: 7 },
  // phase 3 (artistic fidelity), cumulative on top of the round-2 grammar (deferred); stereo metric included
  { key: 'p0', label: 'P3 · current grammar', mode: 4, arch: 'deferred', stages: 7, stereo: true },
  { key: 'p1', label: 'P3 · + sculpture', mode: 4, arch: 'deferred', stages: 15, stereo: true },
  { key: 'p2', label: 'P3 · + brushstrokes', mode: 4, arch: 'deferred', stages: 31, stereo: true },
  { key: 'p3', label: 'P3 · + artistic lighting', mode: 4, arch: 'deferred', stages: 63, stereo: true },
  { key: 'p4', label: 'P3 · all combined (+ abstraction)', mode: 4, arch: 'deferred', stages: 127, stereo: true },
];

export function initBench({ gl, R, S, desktopViews, cam, PRESETS, isXR, refresh = () => {} }) {
  const state = { running: false };
  let W = 960, H = 540;
  let fb = null, fbW = 0, fbH = 0;
  function target() {
    if (fb && fbW === W && fbH === H) return fb;
    fbW = W; fbH = H;
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, W, H);
    fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return fb;
  }
  const px1 = new Uint8Array(4);
  const sync = (f) => { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px1); };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  async function measure(cfg, base, progress) {
    W = cfg.W || 960; H = cfg.H || 540;
    const f = target();
    const S2 = Object.assign(S, base, { mode: cfg.mode, arch: cfg.arch || S.arch, debug: 0, stages: cfg.stages ?? base.stages });
    refresh(); // palettes depend on the lighting stage: identical time of day, re-packed per configuration
    const p0 = cfg.view || PRESETS.gate;
    const fw = cfg.view ? [-Math.sin(p0.yaw) * 0.08, 0, -Math.cos(p0.yaw) * 0.08] : [-0.06, 0, -0.12]; // dolly along the view (tree) or the castle path
    // 1) frame cost along a short dolly (GPU-synchronised so costs are comparable)
    const times = [], nT = cfg.nTime || 70, warm = Math.min(10, Math.floor(nT / 4));
    let info = null;
    for (let i = 0; i < nT; i++) {
      const c = { pos: [p0.pos[0] + i * fw[0], p0.pos[1], p0.pos[2] + i * fw[2]], yaw: p0.yaw, pitch: p0.pitch };
      S2.time = i / 60;
      const t0 = performance.now();
      info = R.render(desktopViews(W, H, c), f, S2); sync(f);
      if (i >= warm) times.push(performance.now() - t0);
      if (i % 20 === 0) { progress(`${cfg.label}: timing…`); await tick(); }
    }
    times.sort((a, b) => a - b);
    // 2) temporal stability: slow sub-pixel camera drift with animation frozen
    const N = cfg.nDrift || 40, buf = [new Uint32Array(W * H), new Uint32Array(W * H), new Uint32Array(W * H)];
    const raw = new Uint8Array(W * H * 4);
    let flick = 0, change = 0, cnt = 0, colours = 0;
    S2.time = 3.0;
    for (let i = 0; i < N; i++) {
      const c = { pos: [p0.pos[0] + i * 0.015, p0.pos[1] + i * 0.004, p0.pos[2]], yaw: p0.yaw + i * 0.0004, pitch: p0.pitch };
      R.render(desktopViews(W, H, c), f, S2);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, raw);
      const cur = buf[i % 3], u32 = new Uint32Array(raw.buffer);
      for (let k = 0; k < W * H; k++) cur[k] = u32[k] & 0xffffff;
      if (i >= 1) { const prev = buf[(i - 1) % 3]; let ch = 0; for (let k = 0; k < W * H; k++) if (cur[k] !== prev[k]) ch++; change += ch / (W * H); }
      if (i >= 2) {
        const a = buf[(i - 2) % 3], b = buf[(i - 1) % 3]; let fl = 0;
        for (let k = 0; k < W * H; k++) if (a[k] === cur[k] && b[k] !== a[k]) fl++;
        flick += fl / (W * H); cnt++;
      }
      if (i % 10 === 0) { progress(`${cfg.label}: stability…`); await tick(); }
    }
    // 3) continuous movement: a walk along the view with a slow turn (~4.5 m/s, ~10 deg/s at 90 Hz), animation frozen.
    // Shimmer here = pixels that flip back to their colour of two frames earlier (crawl / pop), not ordinary motion.
    let wFlick = 0, wChange = 0, wCnt = 0;
    if (cfg.walk) {
      const NW = cfg.walk, wb = [new Uint32Array(W * H), new Uint32Array(W * H), new Uint32Array(W * H)];
      for (let i = 0; i < NW; i++) {
        const yaw = p0.yaw + i * 0.0019, d = i * 0.05;
        const c = { pos: [p0.pos[0] - Math.sin(p0.yaw) * d, p0.pos[1], p0.pos[2] - Math.cos(p0.yaw) * d], yaw, pitch: p0.pitch };
        R.render(desktopViews(W, H, c), f, S2);
        gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, raw);
        const cur = wb[i % 3], u32 = new Uint32Array(raw.buffer);
        for (let k = 0; k < W * H; k++) cur[k] = u32[k] & 0xffffff;
        if (i >= 1) { const prev = wb[(i - 1) % 3]; let ch = 0; for (let k = 0; k < W * H; k++) if (cur[k] !== prev[k]) ch++; wChange += ch / (W * H); }
        if (i >= 2) { const a = wb[(i - 2) % 3], b = wb[(i - 1) % 3]; let fl = 0; for (let k = 0; k < W * H; k++) if (a[k] === cur[k] && b[k] !== a[k]) fl++; wFlick += fl / (W * H); wCnt++; }
        if (i % 6 === 0) await tick();
      }
    }
    const last = buf[(N - 1) % 3];
    const set = new Set(); for (let k = 0; k < W * H; k += 3) set.add(last[k]); colours = set.size;
    // thumbnail (flip Y)
    const cv = document.createElement('canvas'); cv.width = 320; cv.height = 180;
    const cx = cv.getContext('2d'), img = cx.createImageData(320, 180);
    for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) {
      const sx = Math.floor(x * W / 320), sy = H - 1 - Math.floor(y * H / 180), v = last[sy * W + sx], o = (y * 320 + x) * 4;
      img.data[o] = v & 255; img.data[o + 1] = (v >> 8) & 255; img.data[o + 2] = (v >> 16) & 255; img.data[o + 3] = 255;
    }
    cx.putImageData(img, 0, 0);
    const stereo = cfg.stereo ? await stereoCheck(S2, p0) : null;
    S2.debug = 0;
    return {
      cfg, stereo, med: times[times.length >> 1], p90: times[Math.floor(times.length * 0.9)],
      flicker: (flick / cnt) * 100, change: (change / (N - 1)) * 100, colours, thumb: cv.toDataURL('image/png'), info,
      walkFlicker: wCnt ? (wFlick / wCnt) * 100 : null, walkChange: cfg.walk ? (wChange / (cfg.walk - 1)) * 100 : null,
    };
  }

  // Stereo consistency: both eyes (IPD 64 mm) are rendered in one call, so they share the LOD origin, exactly as
  // in VR. A texel-ID pass (debug 9: slot + texel coordinates) finds, for each left-eye pixel, the right-eye
  // pixel showing the same art texel on the same row (disparity search). We report how many visible texels
  // were matched and how many of those have the identical final colour in both eyes.
  async function stereoCheck(S2, p0) {
    const f = target(), HW = W >> 1;
    const world = { pos: p0.pos, yaw: p0.yaw, pitch: p0.pitch };
    const v0 = desktopViews(HW, H, world)[0];
    const rx = Math.cos(world.yaw), rz = -Math.sin(world.yaw); // camera right vector in the horizontal plane
    const eye = (sgn, x) => { const c = { ...world, pos: [world.pos[0] + rx * 0.032 * sgn, world.pos[1], world.pos[2] + rz * 0.032 * sgn] }; const v = desktopViews(HW, H, c)[0]; v.vp = [x, 0, HW, H]; return v; };
    const views = [eye(-1, 0), eye(1, HW)];
    void v0;
    const grab = () => { const raw = new Uint8Array(W * H * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, raw); return new Uint32Array(raw.buffer); };
    S2.time = 3.0; S2.debug = 0; R.render(views, f, S2); const col = grab().slice();
    S2.debug = 9; R.render(views, f, S2); const id = grab().slice(); S2.debug = 0;
    await tick();
    let vis = 0, matched = 0, same = 0, maxD = 0;
    for (let y = 0; y < H; y++) {
      const row = y * W;
      for (let x = 0; x < HW; x++) {
        const a = id[row + x] & 0xffffff; if (!a) continue;
        vis++;
        for (let d = 0; d <= 90; d++) { // right eye sits to the right: features shift left
          const xr = x - d; if (xr < 0) break;
          if ((id[row + HW + xr] & 0xffffff) === a) {
            matched++; maxD = Math.max(maxD, d);
            if ((col[row + x] & 0xffffff) === (col[row + HW + xr] & 0xffffff)) same++;
            break;
          }
        }
      }
    }
    return { matched: matched / Math.max(vis, 1) * 100, consistent: same / Math.max(matched, 1) * 100 };
  }

  function show(results, base) {
    const maxMs = Math.max(...results.map((r) => r.p90)), maxF = Math.max(0.01, ...results.map((r) => r.flicker));
    $('benchOut').innerHTML = `
      <p class="note">${W}×${H} output · ${base.pixelHeight} internal rows · ${base.palSize} colours · ${base.levels} bands. Frame cost is GPU-synchronised on this device (readback after each frame), so treat it as relative. Shimmer = pixels that flip A→B→A across three frames during a slow sub-pixel camera drift (animation frozen): lower is more stable.</p>
      <div class="bench">${results.map((r) => `
        <figure>
          <img src="${r.thumb}" alt="${r.cfg.label} frame" width="320" height="180">
          <figcaption><b>${r.cfg.label}</b>
            <div class="bar"><span style="width:${(r.med / maxMs) * 100}%"></span></div><small>${r.med.toFixed(2)} ms median · ${r.p90.toFixed(2)} ms p90</small>
            <div class="bar warn"><span style="width:${(r.flicker / maxF) * 100}%"></span></div><small>${r.flicker.toFixed(3)}% shimmer · ${r.change.toFixed(1)}% pixels changed/frame</small>
            <small>${r.colours.toLocaleString()} distinct colours on screen</small>
            ${r.stereo ? `<small>stereo: ${r.stereo.consistent.toFixed(1)}% of matched texels identical in both eyes (${r.stereo.matched.toFixed(0)}% matched)</small>` : ''}
          </figcaption>
        </figure>`).join('')}</div>`;
  }

  $('benchRun').addEventListener('click', async () => {
    if (state.running || isXR()) return;
    state.running = true;
    const btn = $('benchRun'); btn.disabled = true;
    const saved = { ...S }, savedCam = JSON.parse(JSON.stringify(cam));
    const base = { pixelHeight: S.pixelHeight, palSize: S.palSize, levels: S.levels, stages: S.stages };
    const results = [];
    try {
      for (const cfg of CONFIGS.filter((c) => !S.benchOnly || S.benchOnly.includes(c.key))) results.push(await measure(cfg, base, (t) => { $('benchOut').innerHTML = `<p class="note">${t}</p>`; }));
      show(results, base);
      window.__bench = results.map(({ thumb, ...r }) => ({ ...r, cfg: r.cfg.key }));
    } catch (e) {
      $('benchOut').innerHTML = `<p class="note err">Benchmark failed: ${String(e.message).replace(/</g, '&lt;')}</p>`;
    } finally {
      Object.assign(S, saved); Object.assign(cam, savedCam); refresh();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      btn.disabled = false; state.running = false;
    }
  });
  // offscreen capture (resolution study): render one view at an exact output size, return PNG + the renderer's info
  state.capture = async (view, base, w = 1280, h = 720, debug = 0) => {
    state.running = true;
    try {
      W = w; H = h; const f = target();
      const S2 = Object.assign(S, base); S2.debug = debug; refresh();
      const info = R.render(desktopViews(W, H, view), f, S2);
      const raw = new Uint8Array(W * H * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, raw);
      S2.debug = 0;
      let red = 0, geo = 0;
      if (debug === 10) for (let k = 0; k < W * H; k++) { const r = raw[k * 4], g = raw[k * 4 + 1], b = raw[k * 4 + 2]; if (r > 200 && g < 80) red++; if ((r > 200 && g < 80) || (g > 150 && b < 100)) geo++; }
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const cx = cv.getContext('2d'), img = cx.createImageData(W, H);
      for (let y = 0; y < H; y++) img.data.set(raw.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
      for (let k = 3; k < img.data.length; k += 4) img.data[k] = 255;
      cx.putImageData(img, 0, 0);
      return { png: cv.toDataURL('image/png'), info, fallback: geo ? red / geo * 100 : null, fallbackPx: red };
    } finally { gl.bindFramebuffer(gl.FRAMEBUFFER, null); state.running = false; }
  };
  // programmatic access (Tree Lab evaluation): one configuration, one view
  state.measure = async (cfg, base) => {
    state.running = true;
    try { const r = await measure(cfg, base, () => {}); return { ...r, cfg: cfg.key }; }
    finally { gl.bindFramebuffer(gl.FRAMEBUFFER, null); state.running = false; }
  };
  return state;
}
