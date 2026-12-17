// The builder: editing the volume in the headset, with the controllers. Off by default; nothing of it shows while you walk.
//
//   left X        build mode on / off (two pulses on, one off). Off: the controllers do what they always did.
//   left Y        the builder board (a panel ahead of you: tool, brush size, undo count, the controls) on / off
//   right ray     points at the ground: a ring the size of the brush lies on the surface, a thin beam from the controller
//   right trigger hold to apply the tool; one held stroke is one undo step
//   right grip    next tool (dig, fill, raise, lower, smooth, flatten; pulses = its number)
//   right A / B   undo / redo
//   right stick   up / down: brush size (0.8 to 6 m); left / right still turns
//
// Dig and fill place rock blobs (as Carve / Fill on the page), so you can tunnel as deep as you like; raise, lower, smooth
// and flatten paint the sculpt layer (at most 2 m from the generated ground). In build mode the right trigger no longer
// switches Space Warp, and the left X / Y no longer change the art rows. The marker is drawn by the actor pass, so it
// needs the trees on (they bring the program that draws it).
const COL = { dig: [0.95, 0.55, 0.3], fill: [0.55, 0.8, 0.95], raise: [0.6, 0.95, 0.45], lower: [0.95, 0.85, 0.35], smooth: [0.85, 0.75, 0.95], flatten: [0.95, 0.95, 0.85] };
const NAME = { dig: 'Dig', fill: 'Fill', raise: 'Raise', lower: 'Lower', smooth: 'Smooth', flatten: 'Flatten' };

export function makeBuilder({ tl, R, player, m4 }) {
  const B = { on: false, board: true, tool: 0, ray: null, hit: null, held: false, prev: {}, msg: '', msgAt: -9, strokes: 0, data: null, seq: 0 };
  const tool = () => tl.TOOLS[B.tool];
  const pulse = (gp, n) => { const h = gp && gp.hapticActuators && gp.hapticActuators[0]; if (!h || !h.pulse) return; for (let i = 0; i < n; i++) setTimeout(() => { try { h.pulse(0.5, 50); } catch (e) { /* unsupported */ } }, i * 150); };
  const say = (m, now) => { B.msg = m; B.msgAt = now; };
  function setOn(on) { B.on = on; if (!on) { if (B.held) { tl.stroke('end'); B.held = false; } B.hit = null; R.actors = null; } }
  // once per XR frame, before the general controller handling; returns the hands whose buttons it used ({ left, right })
  function xr(xf, ref, session, dt, now) {
    const used = { left: false, right: false }, map = tl.map(); if (!map) return used;
    const M = m4.fromYawPitch(player.pos, player.yaw, 0), xp = (v, w) => [0, 1, 2].map((k) => M[k] * v[0] + M[4 + k] * v[1] + M[8 + k] * v[2] + w * M[12 + k]);
    let ray = null;
    for (const src of session.inputSources) {
      const gp = src.gamepad, key = src.handedness; if (!gp) continue;
      const btn = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed), prev = B.prev[key] || [], edge = (i) => btn(i) && !prev[i];
      if (key === 'left') {
        if (edge(4)) { setOn(!B.on); pulse(gp, B.on ? 2 : 1); say(B.on ? 'build mode' : 'walking', now); }
        if (B.on && edge(5)) { B.board = !B.board; pulse(gp, 1); }
        if (B.on || edge(4)) used.left = true; // X and Y belong to the builder in the Terrain Lab while it is on
      } else if (key === 'right' && B.on) {
        used.right = true;
        const pose = src.targetRaySpace && xf.getPose(src.targetRaySpace, ref);
        if (pose) { const o = pose.transform.position, q = pose.transform.orientation, f = rot([q.x, q.y, q.z, q.w], [0, 0, -1]); ray = { o: xp([o.x, o.y, o.z], 1), d: xp(f, 0), gp }; }
        if (edge(1)) { B.tool = (B.tool + 1) % tl.TOOLS.length; pulse(gp, B.tool + 1); say(NAME[tool()], now); }
        if (edge(4)) { tl.undo(); pulse(gp, 1); say('undo', now); }
        if (edge(5)) { tl.redo(); pulse(gp, 1); say('redo', now); }
        const ay = gp.axes.length >= 4 ? gp.axes[3] : 0;
        if (Math.abs(ay) > 0.3) { const L = tl.state; L.brush = Math.max(0.8, Math.min(6, L.brush * Math.exp(-ay * 0.9 * dt))); }
      }
      B.prev[key] = gp.buttons.map((b) => b.pressed);
    }
    if (!B.on) return used;
    B.ray = ray; B.hit = null;
    if (ray) { const l = Math.hypot(...ray.d), d = ray.d.map((v) => v / l), h = map.raycast(ray.o, d, 60); if (h) B.hit = { ...h, d }; }
    const trig = !!(ray && ray.gp.buttons[0] && ray.gp.buttons[0].pressed);
    if (trig && !B.held && B.hit) { B.held = true; tl.stroke('begin', tool(), B.hit); B.strokes++; }
    if (B.held) { if (trig) tl.stroke('apply', tool(), B.hit, dt); else { tl.stroke('end'); B.held = false; } }
    marker(map);
    return used;
  }
  // the beam and the ring, as actor capsules (emissive, so they read in shadow and in caves)
  function marker(map) {
    const sh = [];
    const cap = (a, b, r, c) => sh.push([a, b, r, c]);
    const c = COL[tool()];
    if (B.ray) { const end = B.hit ? B.hit.p : B.ray.o.map((v, k) => v + B.ray.d[k] * 8); cap(B.ray.o, end, 0.004, c.map((v) => v * 0.8)); }
    if (B.hit) {
      const p = B.hit.p, n = map.grad(p[0], p[1], p[2]), r = tl.state.brush;
      let u = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; u = norm(cross(n, u)); const w = cross(n, u), N = 24;
      const at = (i) => { const a = (i / N) * 2 * Math.PI, x = p[0] + (u[0] * Math.cos(a) + w[0] * Math.sin(a)) * r, z = p[2] + (u[2] * Math.cos(a) + w[2] * Math.sin(a)) * r;
        const y = p[1] + (u[1] * Math.cos(a) + w[1] * Math.sin(a)) * r; const g = map.ground(x, y + 0.6, z, 0.6, 1.6); return [x, (g ?? y) + 0.06, z]; };
      let a0 = at(0); for (let i = 1; i <= N; i++) { const a1 = at(i); cap(a0, a1, 0.03, B.held ? [1, 1, 1] : c); a0 = a1; }
      cap(p.map((v, k) => v + n[k] * 0.05), p.map((v, k) => v + n[k] * 0.05), 0.06, c); // the centre
    }
    const need = Math.max(64, sh.length) * 20; if (!B.data || B.data.length < need) B.data = new Float32Array(need * 2);
    const D = B.data; sh.forEach(([a, b, r, col], i) => { const o = i * 20; D.set([a[0], a[1], a[2], r, b[0], b[1], b[2], r, col[0], col[1], col[2], 1, col[0], col[1], col[2], 0, col[0], col[1], col[2], 0], o); });
    R.actors = { data: D, n: sh.length, seq: ++B.seq };
  }
  // the board: only in build mode, only when asked for (left Y)
  function board(now) {
    if (!B.on || !B.board) return null;
    const L = tl.state, t = tool(), recent = now - B.msgAt < 1800 ? B.msg : '';
    return [`H BUILD · ${NAME[t]}`, `brush ${L.brush.toFixed(1)} m · ${L.undo.length} to undo${L.last ? ` · last ${L.last.totalMs.toFixed(0)} ms` : ''}`,
      'trigger: apply · grip: next tool', 'A undo · B redo · stick up/down: size', 'left X: walk · left Y: hide board', recent ? 'H ' + recent : ''].filter(Boolean);
  }
  return { state: B, xr, board, setOn, get on() { return B.on; } };
}
function rot(q, v) { const [x, y, z, w] = q, [vx, vy, vz] = v, ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function norm(a) { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); }
