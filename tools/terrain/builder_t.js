// The builder in the headset, driven with simulated controllers (SwiftShader: correctness only, not Quest timings).
// Build mode on (left X), aim the right ray at the ground, hold the trigger with each tool, undo / redo, the brush size
// on the stick, the marker drawn by the actor pass, the board only in build mode, and the marker gone when it is off.
const { open } = require('../cell/pf_lib_r.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/builder';
require('fs').mkdirSync(OUT, { recursive: true });
(async () => {
  process.env.SCENE = 'terrain';
  const { b, p, logs } = await open(100);
  await p.waitForFunction(() => window.__app.scene() && window.__app.scene().terrain, null, { timeout: 300000 });
  const r = await p.evaluate(() => {
    const a = window.__app, B = a.builder(), tl = a.tl(), sc = a.scene(), m = sc.terrain.map, st = sc.presets.start, out = {};
    a.player.pos = [st.pos[0], st.pos[1] - 1.7, st.pos[2]]; a.player.yaw = st.yaw;
    const pads = { left: { buttons: Array.from({ length: 6 }, () => ({ pressed: false })), axes: [0, 0, 0, 0] }, right: { buttons: Array.from({ length: 6 }, () => ({ pressed: false })), axes: [0, 0, 0, 0] } };
    const pitch = -0.6, q = [Math.sin(pitch / 2), 0, 0, Math.cos(pitch / 2)]; // the right hand points 34 degrees down, straight ahead
    const session = { inputSources: ['left', 'right'].map((h) => ({ handedness: h, gamepad: pads[h], targetRaySpace: h })) };
    const xf = { getPose: () => ({ transform: { position: { x: 0.2, y: 1.3, z: -0.2 }, orientation: { x: q[0], y: q[1], z: q[2], w: q[3] } } }) };
    let now = 0; const step = (n = 1) => { for (let i = 0; i < n; i++) { now += 1000 / 72; B.xr(xf, null, session, 1 / 72, now); } };
    const press = (h, i, frames = 1) => { pads[h].buttons[i].pressed = true; step(frames); pads[h].buttons[i].pressed = false; step(); };
    step(); out.offAtStart = { on: B.on, actors: a.R.actors === null || !a.R.actors, board: B.board(now) };
    press('left', 4); out.on = B.on;
    const hit = B.state.hit; out.aim = hit ? hit.p.map((v) => +v.toFixed(2)) : null;
    const gy = () => { const g = m.ground(hit.p[0], hit.p[1] + 3, hit.p[2], 0, 8); return g == null ? null : +g.toFixed(2); };
    const y0 = gy(); out.groundAtAim = y0;
    out.tools = {};
    for (let k = 0; k < tl.TOOLS.length; k++) {
      const name = tl.TOOLS[B.state.tool], u0 = tl.state.undo.length, f0 = (m.doc.features || []).length, before = gy();
      const t0 = performance.now(); press('right', 0, 72); const ms = performance.now() - t0; // a one-second stroke
      out.tools[name] = { dy: +(gy() - before).toFixed(2), undoSteps: tl.state.undo.length - u0, blobs: (m.doc.features || []).length - f0, strokeMs: Math.round(ms) };
      tl.undo(); out.tools[name].undone = gy() === before; tl.redo(); out.tools[name].redone = gy() !== before || name === 'smooth' || name === 'flatten'; tl.undo(); // each tool on the same untouched ground
      press('right', 1); // next tool
    }
    out.toolBack = tl.TOOLS[B.state.tool];
    // the A / B buttons: undo and redo of the last stroke
    const u1 = tl.state.undo.length; press('right', 4); out.undoA = tl.state.undo.length === u1 - 1; press('right', 5); out.redoB = tl.state.undo.length === u1;
    // brush size on the stick
    const r0 = tl.state.brush; pads.right.axes[3] = -1; step(72); pads.right.axes[3] = 0; out.brush = { from: r0, up: +tl.state.brush.toFixed(2) };
    pads.right.axes[3] = 1; step(200); pads.right.axes[3] = 0; out.brush.min = +tl.state.brush.toFixed(2); tl.state.brush = 2.2; step();
    out.marker = { shapes: a.R.actors && a.R.actors.n }; out.board = B.board(now);
    press('left', 5); out.boardHidden = B.board(now) === null; press('left', 5);
    window.__mk = { pos: [st.pos[0], st.pos[1], st.pos[2]], yaw: st.yaw, pitch: 0.55 };
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
  const sh = await p.evaluate(() => { const a = window.__app, f0 = a.R.actorFrames || 0; window.__pf.frame(window.__mk); window.__pf.frame(window.__mk); return { actorFrames: (a.R.actorFrames || 0) - f0, png: window.__pf.png(0.9) }; });
  require('fs').writeFileSync(OUT + '/marker.jpg', Buffer.from(sh.png.split(',')[1], 'base64'));
  const off = await p.evaluate(() => { const a = window.__app, B = a.builder(); const pads = { buttons: Array.from({ length: 6 }, (_, i) => ({ pressed: i === 4 })), axes: [0, 0, 0, 0] };
    B.xr({ getPose: () => null }, null, { inputSources: [{ handedness: 'left', gamepad: pads }] }, 1 / 72, 1e6); return { on: B.on, actors: a.R.actors }; });
  console.log('marker frames', sh.actorFrames, OUT + '/marker.jpg', 'off again', JSON.stringify(off));
  console.log('errors', JSON.stringify(logs)); await b.close();
})();
