// Terrain Lab verification: walking + collision (desktop step), lighting in and out of the cave, stereo pair, localized edit
// (chunks touched, bytes uploaded, image change confined), undo identity, lock + regional regeneration, frame timings.
// SwiftShader: timings are for comparison only, not Quest numbers.
const { open } = require('../cell/pf_lib_r.js');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/terrain';
const save = (name, url) => fs.writeFileSync(`${OUT}/${name}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
(async () => {
  process.env.SCENE = 'terrain';
  const { b, p, logs } = await open(100);
  await p.evaluate(() => {
    const a = window.__app; a.S.arch = 'deferred'; a.S.align = 0; a.S.alignSS = 1;
    window.__V = (k, o = {}) => { const P = typeof k === 'string' ? a.scene().presets[k] : k; return { ...P, ...o, pitch: -(o.pitch ?? P.pitch) }; };
    window.__lum = () => { const gl = a.R.gl, f = window.__pf.fb, W = 2880, H = 1584; gl.bindFramebuffer(gl.FRAMEBUFFER, f); const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      let L = 0, R = 0, diff = 0, n = 0; for (let y = 0; y < H; y += 4) for (let x = 0; x < W / 2; x += 4) { const i = (y * W + x) * 4, j = (y * W + x + W / 2) * 4; const l = px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11, r = px[j] * 0.3 + px[j + 1] * 0.59 + px[j + 2] * 0.11; L += l; R += r; if (Math.abs(l - r) > 24) diff++; n++; }
      return { left: +(L / n).toFixed(1), right: +(R / n).toFixed(1), eyesDiffer: +(diff / n).toFixed(3), px }; };
  });
  // 1. walking: mouth -> into the chamber (desktop walk step, real keys), then turn east into the tunnel
  const walk = await p.evaluate(() => {
    const a = window.__app, tl = a.tl(), m = a.scene().terrain.map, P = a.scene().presets.mouth, cam = a.cam;
    cam.pos = [...P.pos]; cam.yaw = 0; cam.pitch = 0; tl.setWalk(true); tl.state.feet = null;
    const log = []; let minHead = 99, inside = 0, maxDy = 0, prevY = null;
    const run = (secs, yaw) => { cam.yaw = yaw; a.keys.add('KeyW'); for (let t = 0; t < secs; t += 1 / 30) { tl.deskStep(1 / 30, () => {}); const f = tl.state.feet; const hd = m.d(f[0], f[1] + 1.7, f[2]); minHead = Math.min(minHead, hd); if (m.d(f[0], f[1] + 0.9, f[2]) < 0) inside++; if (prevY != null) maxDy = Math.max(maxDy, Math.abs(f[1] - prevY)); prevY = f[1]; } a.keys.delete('KeyW'); const f = tl.state.feet; log.push(f.map((v) => +v.toFixed(2))); };
    run(5.5, 0); // north through the mouth tunnel into the chamber
    const f0 = tl.state.feet, inChamber = !!m.raycast([f0[0], f0[1] + 1.7, f0[2]], [0, 1, 0], 12); // rock overhead: underground
    run(3, -Math.PI / 2 + 0.55); // toward the east tunnel
    run(4, -Math.PI / 2 + 0.25);
    return { path: log, inChamber, minHeadClear: +minHead.toFixed(2), bodyInsideRockFrames: inside, maxStepPerFrame: +maxDy.toFixed(3) };
  });
  console.log('walk', JSON.stringify(walk));
  // 1b. VR step (what xrStep does after the stick moved player.pos): walk into the cave at 2 m/s, then push into the tunnel wall
  const vr = await p.evaluate(() => {
    const a = window.__app, tl = a.tl(), m = a.scene().terrain.map, P = a.scene().presets.mouth; tl.setWalk(true);
    a.player.pos = [P.pos[0], P.pos[1] - 1.7, P.pos[2]]; tl.state.vrPrev = null; tl.xrStep(1 / 72);
    let inside = 0, minHead = 99; const chk = () => { const f = a.player.pos; if (m.d(f[0], f[1] + 0.9, f[2]) < 0) inside++; minHead = Math.min(minHead, m.d(f[0], f[1] + 1.7, f[2])); };
    for (let i = 0; i < 72 * 6; i++) { a.player.pos[2] -= 2 / 72; tl.xrStep(1 / 72); chk(); }
    const inCave = a.player.pos.map((v) => +v.toFixed(2));
    a.player.pos = [-12, m.ground(-12, 6, -6, 0.6, 4), -6]; tl.state.vrPrev = null; tl.xrStep(1 / 72);
    for (let i = 0; i < 72 * 3; i++) { a.player.pos[0] -= 2 / 72; tl.xrStep(1 / 72); chk(); }
    return { afterWalkIn: inCave, wallPushStopsAtX: +a.player.pos[0].toFixed(2), bodyInsideRockFrames: inside, minHeadClear: +minHead.toFixed(2) };
  });
  console.log('vr step', JSON.stringify(vr));
  // 2. lighting: open clearing vs cave chamber vs tunnel vs arch underside (mean luminance, left eye), mode 4 and mode 3
  const light = await p.evaluate(() => { const a = window.__app, out = {};
    for (const mode of [4, 3]) { a.S.mode = mode; for (const k of ['start', 'chamber', 'tunnel', 'arch']) { window.__pf.frame(window.__V(k)); window.__pf.frame(window.__V(k)); const l = window.__lum(); out[mode + ':' + k] = l.left; } }
    a.S.mode = 4; return out; });
  console.log('lighting (mean luminance 0-255)', JSON.stringify(light));
  // 3. stereo: the arch from 8 m, both eyes
  const st = await p.evaluate(() => { const a = window.__app, f = window.__pf.frame(window.__V('arch', { pitch: 0.12 })); const l = window.__lum(); return { left: l.left, right: l.right, eyesDiffer: l.eyesDiffer, ms: +f.ms.toFixed(0) }; });
  console.log('stereo', JSON.stringify(st));
  // 4. localized edit: carve into the hill face beside the cave mouth, measure what was touched; then undo
  const ed = await p.evaluate(() => {
    const a = window.__app, tl = a.tl(), T = a.scene().terrain, m = T.map, V = window.__V('mouth', { pitch: 0.1 });
    window.__pf.frame(V); const before = window.__lum().px.slice(); const before0 = window.__pf.png(0.85);
    const o = [-12, V.pos[1], 6], d = [0.28, -0.05, -1]; const L = Math.hypot(...d); const dir = d.map((x) => x / L); const hit = m.raycast(o, dir, 40);
    tl.state.brush = 3; const st = tl.edit('carve', { p: hit.p, d: dir });
    window.__pf.frame(V); const after = window.__lum().px; const after0 = window.__pf.png(0.85);
    let ch = 0, n = 0, x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1; const W = 2880, H = 1584;
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W / 2; x += 2) { const i = (y * W + x) * 4; n++; if (Math.abs(before[i] - after[i]) + Math.abs(before[i + 1] - after[i + 1]) > 30) { ch++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
    tl.undo(); window.__pf.frame(V); const und = window.__lum().px; let back = 0; for (let k = 0; k < und.length; k += 4) if (und[k] !== before[k] || und[k + 1] !== before[k + 1]) back++;
    return { hit: hit.p.map((v) => +v.toFixed(1)), edit: Object.fromEntries(Object.entries(st).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(1) : v])), totalChunks: m.nc[0] * m.nc[1] * m.nc[2], changedPixels: +(ch / n).toFixed(3), changedBox: [x0, y0, x1, y1], afterUndoPixelsDiffer: back, before0, after0 };
  });
  save('edit_before', ed.before0); save('edit_after', ed.after0); delete ed.before0; delete ed.after0;
  console.log('local edit', JSON.stringify(ed));
  // 5. lock the arch, regenerate the map with another seed and higher mountains: the locked arch keeps its shape; then a 20 m region only
  const rg = await p.evaluate(() => {
    const a = window.__app, tl = a.tl(), T = a.scene().terrain, m = T.map, f = m.doc.features.find((q) => q.id === 'arch');
    const mid = [(f.a[0] + f.b[0]) / 2, f.a[1] + 4, f.a[2]]; tl.lock([mid[0] - 10, mid[1] - 8, mid[2] - 6], [mid[0] + 10, mid[1] + 10, mid[2] + 6]);
    const probe = []; for (let i = 0; i < 40; i++) probe.push([mid[0] - 8 + (i % 8) * 2, mid[1] - 5 + Math.floor(i / 8) * 2.5, mid[2] + ((i * 7) % 5) - 2]);
    const pin = probe.map((q) => m.d(...q)), outside = [[0, 2, 16], [-12, 6, -20], [-30, 5, 20], [30, 5, -30]], pout = outside.map((q) => m.d(q[0], m.heightAt(q[0], q[2]), q[2]));
    const root = document.getElementById('tTerrain'); root.querySelector('#tlSeed').value = 99; root.querySelector('#tlMount').value = 0.8;
    const full = tl.regen(false);
    const lockedSame = probe.filter((q, i) => Math.abs(m.d(...q) - pin[i]) < 1e-6).length, outChanged = outside.filter((q, i) => Math.abs(m.d(q[0], m.heightAt(q[0], q[2]) - 0, q[2]) - pout[i]) > 0.01).length;
    // regional: aim at the start clearing from above, regenerate 20 m there with seed 5
    a.cam.pos = [0, 30, 16]; a.cam.yaw = 0; a.cam.pitch = -1.5; root.querySelector('#tlSeed').value = 5;
    const far = [[-30, 0, -30], [30, 0, -35]].map((q) => [q[0], m.heightAt(q[0], q[2]), q[2]]), fv = far.map((q) => m.d(...q));
    const reg = tl.regen(true); const farSame = far.filter((q, i) => Math.abs(m.d(...q) - fv[i]) < 1e-6).length;
    const js = JSON.stringify(m.toJSON());
    const r = (o) => ({ evaluated: o.evaluated, remeshed: o.remeshed, ms: +o.totalMs.toFixed(0), uploadKB: +o.uploadKB.toFixed(0) });
    return { full: r(full), lockedSamplesKept: lockedSame + '/' + probe.length, unlockedPointsChanged: outChanged + '/' + outside.length, region: r(reg), farPointsUntouched: farSame + '/' + far.length, patches: m.doc.generator.patches.length, savedKB: +(js.length / 1024).toFixed(1), frozenChunks: Object.keys(JSON.parse(js).frozen).length };
  });
  console.log('regenerate', JSON.stringify(rg));
  const shot = await p.evaluate(() => { window.__pf.frame(window.__V('arch')); return window.__pf.png(0.85); }); save('regen_arch', shot);
  // 6. timings and memory
  const perf = await p.evaluate(() => { const a = window.__app, T = a.scene().terrain, out = {};
    for (const k of ['start', 'chamber', 'over']) { const v = window.__V(k); window.__pf.frame(v); const ms = []; for (let i = 0; i < 3; i++) ms.push(window.__pf.frame(v).ms); ms.sort((x, y) => x - y); out[k] = +ms[1].toFixed(0); }
    const mem = T.map.memory(); return { frameMsSwiftShader: out, tris: Math.round(T.tris), gpuMB: +((T.buf.V.end * 84 + T.buf.I.end * 4) / 1048576).toFixed(1), drawnIndices: a.R.icount, vertices: T.buf.used().v, samplesKB: Math.round(mem.bytes / 1024), stored: mem.dense, uniform: mem.uniform }; });
  console.log('perf', JSON.stringify(perf));
  console.log('errors', JSON.stringify(logs)); await b.close();
})();
