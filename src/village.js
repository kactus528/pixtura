// The Abandoned Village: the map of the Arcade Campaign's first stage, composed on the Battlefield's grammar (the same
// height field, ground bake, tree stand, understory and lighting as the Forest Walk) with cottages built from the
// castle's architectural parts (Builder boxes, quads and cylinders in the wall, plinth, timber, door and roof slots).
//
//   layout   a dirt road comes down from a rise in the south (the start), runs north between two rows of cottages (the
//            street), opens into a courtyard ringed by buildings round a well, and leaves north along a quieter passage
//            into the forest. x east, z south; the road runs toward -z.
//   houses   gabled cottages (stone walls on a rubble plinth, timber corner posts and beams, a door, shuttered windows,
//            a shingle roof with eaves, sometimes a chimney); some have a broken roof (a hole with bare rafters), some are
//            roofless ruins (broken walls, rubble). Each is one oriented box for collision, sight and bullets.
//   props    a well, crates, barrels, a cart, fences: circles or boxes for collision.
//   spawns   named hidden points the campaign script uses (see src/zombie/campaign.js).
import { v3, rng } from './math.js';
import { SLOT } from './scene.js';

export const VILLAGE = {
  road: [[4, 48], [3.2, 41], [0.5, 33], [0, 25], [0.4, 15], [0, 5], [-0.3, -5], [0, -16]],
  depart: [[0, -16], [3, -23], [3.8, -31], [6, -38], [9, -44], [11.5, -50]],
  court: { c: [0, -16], r: 8.5 },
  start: { x: 3.4, z: 41.5, yaw: 0.12 },
  // cottages: centre, half length along the ridge (w), half depth (d), turn (rad; 0 = ridge along x), wall height,
  // kind (house, broken: a hole in the roof, ruin: no roof), door side (+1 / -1: the local +z / -z face)
  houses: [
    { id: 'h1', c: [-7.2, 24], w: 3.4, d: 2.6, yaw: Math.PI / 2 + 0.06, h: 2.7, kind: 'house', door: -1, chimney: true },
    { id: 'h2', c: [7.6, 19.6], w: 3.0, d: 2.4, yaw: Math.PI / 2 - 0.05, h: 2.6, kind: 'house', door: 1 },
    { id: 'h3', c: [-7.6, 11], w: 3.6, d: 2.6, yaw: Math.PI / 2 + 0.03, h: 2.8, kind: 'broken', door: -1 },
    { id: 'h4', c: [-7.4, -0.6], w: 3.0, d: 2.4, yaw: Math.PI / 2 - 0.04, h: 2.6, kind: 'ruin', door: -1 },
    { id: 'h5', c: [7.6, 9.4], w: 3.4, d: 2.6, yaw: Math.PI / 2 - 0.02, h: 2.7, kind: 'house', door: 1, chimney: true },
    { id: 'h6', c: [8, -1.2], w: 2.9, d: 2.5, yaw: Math.PI / 2 + 0.07, h: 2.6, kind: 'broken', door: 1 },
    { id: 'h7', c: [-11.6, -10.2], w: 3.0, d: 2.4, yaw: 0.62, h: 2.6, kind: 'house', door: 1 },
    { id: 'h8', c: [-13, -22.4], w: 3.2, d: 2.5, yaw: -0.5, h: 2.7, kind: 'house', door: 1, chimney: true },
    { id: 'h9', c: [11.8, -11.6], w: 3.2, d: 2.4, yaw: -0.42, h: 2.6, kind: 'broken', door: 1 },
    { id: 'h10', c: [11, -25.2], w: 3.0, d: 2.4, yaw: 0.5, h: 2.5, kind: 'ruin', door: 1 },
    { id: 'h11', c: [-4.4, -29.4], w: 4.6, d: 3.2, yaw: 0.08, h: 3.4, kind: 'house', door: 1, barn: true },
  ],
  // props: kind, position, size or radius, turn
  props: [
    { k: 'crate', c: [5, 39.6], s: [0.42, 0.42, 0.42], yaw: 0.3, gun: true },
    { k: 'crate', c: [5.9, 38.7], s: [0.36, 0.3, 0.36], yaw: -0.2, ammo: true },
    { k: 'barrel', c: [4.2, 38.4], r: 0.32 },
    { k: 'fence', a: [5.6, 35], b: [6.4, 28] }, { k: 'fence', a: [-3, 36], b: [-4.4, 29.5] },
    { k: 'cart', c: [-3.2, 16.6], yaw: 0.35 },
    { k: 'barrel', c: [4.1, 13.9], r: 0.32 }, { k: 'barrel', c: [4.5, 14.6], r: 0.3 }, { k: 'crate', c: [-4.3, 6.3], s: [0.4, 0.4, 0.4], yaw: 0.5 },
    { k: 'crate', c: [4.3, 2.8], s: [0.45, 0.36, 0.45], yaw: 0.1, ammo: true }, { k: 'barrel', c: [-4.2, -4.4], r: 0.32 },
    { k: 'well', c: [0, -16], r: 1.0 },
    { k: 'crate', c: [2.3, -14.2], s: [0.4, 0.36, 0.4], yaw: 0.4, ammo: true },
    { k: 'barrel', c: [-6.6, -19.6], r: 0.32 }, { k: 'crate', c: [6.6, -20.8], s: [0.42, 0.42, 0.42], yaw: -0.3 },
    { k: 'fence', a: [-8.4, -33.6], b: [-1, -36.2] }, { k: 'fence', a: [7.8, -31.2], b: [13.6, -30.4] },
  ],
  // where the campaign's zombies come from: each out of sight of the trigger that releases it (tools/arcade/village_t.js checks)
  spawns: {
    first: [-8.6, 19.2], // behind the first cottage's north side, seen from the road above
    streetW: [-12.4, 5.2], streetE: [12.6, 4.4], streetFar: [1.2, -8.4], behind: [12.4, 15],
    courtW: [-22, -16.6], courtE: [22, -19.4], courtN: [-3.5, -38], courtNW: [-17, -32], courtS: [13, 1],
  },
  checkpoints: { start: [3.4, 41.5, 0.12], street: [0.3, 21, 0], court: [0, -5.5, 0] },
};

// ---- oriented boxes: local x along the ridge (Builder.rotY's convention: local x -> world (c, -s), local z -> (s, c))
export const toLocal = (o, x, z) => { const dx = x - o.cx, dz = z - o.cz; return [dx * o.c - dz * o.s, dx * o.s + dz * o.c]; };
export const toWorld = (o, lx, lz) => [o.cx + lx * o.c + lz * o.s, o.cz - lx * o.s + lz * o.c];
export function rectOf(cx, cz, w, d, yaw, y0, top) { return { cx, cz, w, d, c: Math.cos(yaw), s: Math.sin(yaw), y0, top }; }
// signed distance from (x, z) to the footprint (negative inside)
export function rectDist(o, x, z) { const [lx, lz] = toLocal(o, x, z), qx = Math.abs(lx) - o.w, qz = Math.abs(lz) - o.d; return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0); }
const footprints = () => VILLAGE.houses.map((h) => rectOf(h.c[0], h.c[1], h.w, h.d, h.yaw, 0, 0));
const segD = (px, pz, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz))); return Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t); };
// the trodden floor: the courtyard and the ground round each cottage's walls count as path (dirt, no plants)
export function floorDist(x, z) {
  let d = Math.max(0, Math.hypot(x - VILLAGE.court.c[0], z - VILLAGE.court.c[1]) - VILLAGE.court.r + 1.5);
  for (const f of FP) d = Math.min(d, Math.max(0, rectDist(f, x, z) - 0.6));
  return d;
}
const FP = footprints();
// level pads under the cottages: weight 1 within 0.8 m of the walls, fading out by 3.5 m
export function padK(x, z) { let k = 0, at = -1; FP.forEach((f, i) => { const d = rectDist(f, x, z), w = 1 - Math.max(0, Math.min(1, (d - 0.8) / 2.7)); if (w > k) { k = w * w * (3 - 2 * w); at = i; } }); return [k, at]; }
// trees: none near the cottages, few in the village, the forest closing in round it and thick to the north
export function treeK(x, z) {
  for (const f of FP) if (rectDist(f, x, z) < 3.2) return 0;
  if (Math.hypot(x - VILLAGE.court.c[0], z - VILLAGE.court.c[1]) < VILLAGE.court.r + 3) return 0;
  for (const p of VILLAGE.props) { const c = p.c || p.a; if (Math.hypot(x - c[0], z - c[1]) < 2.2) return 0; }
  if (z < -33) return 1; // the forest the stage leaves into
  const core = Math.max(0, 1 - Math.max(Math.abs(x) - 13, 0) / 8) * (z > -33 && z < 31 ? 1 : 0.25);
  return 1 - 0.9 * core;
}

// ---- the build: everything into the battlefield's static Builder (slots map to the scene's materials)
export function buildVillage(b, H) {
  const r = rng(4711), rects = [], circles = [];
  const groundMax = (o) => Math.max(...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const [x, z] = toWorld(o, i * o.w, j * o.d); return H(x, z); }));
  const groundMin = (o) => Math.min(...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => { const [x, z] = toWorld(o, i * o.w, j * o.d); return H(x, z); }));
  for (const h of VILLAGE.houses) {
    const o = rectOf(h.c[0], h.c[1], h.w, h.d, h.yaw, 0, 0), yF = groundMax(o) + 0.12, y0 = groundMin(o) - 0.9;
    const top = house(b, h, yF, y0, r);
    o.y0 = y0; o.top = top; o.id = h.id; rects.push(o);
  }
  for (const p of VILLAGE.props) {
    if (p.k === 'crate') { const g = H(p.c[0], p.c[1]), o = rectOf(p.c[0], p.c[1], p.s[0], p.s[2], p.yaw || 0, g - 0.2, g + p.s[1] * 2);
      const s = b.count; b.box([p.c[0] - p.s[0], g - 0.2, p.c[1] - p.s[2]], [p.c[0] + p.s[0], g + p.s[1] * 2, p.c[1] + p.s[2]], SLOT.TIMBER, { faces: 'tnsew', seed: r(), aoBottom: 0.55 });
      b.rotY(s, p.yaw || 0, [p.c[0], 0, p.c[1]]); o.top = g + p.s[1] * 2; o.prop = 'crate'; o.gun = !!p.gun; o.ammo = !!p.ammo; rects.push(o); }
    else if (p.k === 'barrel') { const g = H(p.c[0], p.c[1]) - 0.08;
      b.cylinder([p.c[0], 0, p.c[1]], p.r, g, g + 0.92, 10, SLOT.TIMBER, { vertGrain: true, capTop: true });
      for (const y of [0.18, 0.72]) b.cylinder([p.c[0], 0, p.c[1]], p.r + 0.015, g + y, g + y + 0.06, 10, SLOT.IRON, {});
      circles.push({ x: p.c[0], z: p.c[1], r: p.r + 0.03, h: 0.95 }); }
    else if (p.k === 'well') { const g = H(p.c[0], p.c[1]);
      b.cylinder([p.c[0], 0, p.c[1]], p.r, g - 0.3, g + 0.78, 14, SLOT.PLINTH, { capTop: false });
      b.cylinder([p.c[0], 0, p.c[1]], p.r - 0.22, g - 0.3, g + 0.78, 14, SLOT.PLINTH, { inward: true });
      b.disc([p.c[0], 0, p.c[1]], p.r, g + 0.78, 14, SLOT.PLINTH, 0.4, 1); // the rim (the dark shaft below reads through the inner wall)
      b.disc([p.c[0], 0, p.c[1]], p.r - 0.22, g + 0.05, 14, SLOT.IRON, 0.6, 1);
      for (const sx of [-1, 1]) b.box([p.c[0] + sx * (p.r - 0.05) - 0.08, g + 0.6, p.c[1] - 0.08], [p.c[0] + sx * (p.r - 0.05) + 0.08, g + 2.1, p.c[1] + 0.08], SLOT.TIMBER, { faces: 'tnsew' });
      b.box([p.c[0] - p.r - 0.1, g + 1.62, p.c[1] - 0.05], [p.c[0] + p.r + 0.1, g + 1.72, p.c[1] + 0.05], SLOT.TIMBER, { faces: 'tbnsew' }); // the windlass beam
      gable(b, [p.c[0], p.c[1]], p.r + 0.35, 0.72, g + 2.05, 0.55, 0, SLOT.ROOF, null);
      circles.push({ x: p.c[0], z: p.c[1], r: p.r + 0.06, h: 0.8 }); }
    else if (p.k === 'fence') fence(b, H, p.a, p.b, r, circles);
    else if (p.k === 'cart') { const g = H(p.c[0], p.c[1]), s = b.count;
      b.box([p.c[0] - 0.75, g + 0.45, p.c[1] - 1.3], [p.c[0] + 0.75, g + 0.95, p.c[1] + 1.3], SLOT.TIMBER, { seed: r() });
      b.box([p.c[0] - 0.08, g + 0.55, p.c[1] + 1.3], [p.c[0] + 0.08, g + 0.65, p.c[1] + 2.9], SLOT.TIMBER, { faces: 'tbnsew' }); // the shaft, resting on the ground at its end
      for (const sx of [-1, 1]) { const w0 = b.count; b.cylinder([0, 0, 0], 0.5, -0.05, 0.05, 12, SLOT.TIMBER, { capTop: true, capBottom: true });
        b.xform(w0, (q) => [p.c[0] + sx * 0.82 + q[1], g + 0.5 + q[2], p.c[1] - 0.3 + q[0]], (n) => [n[1], n[2], n[0]]); }
      b.rotY(s, p.yaw, [p.c[0], 0, p.c[1]]); const o = rectOf(p.c[0], p.c[1], 0.95, 1.35, p.yaw, g, g + 1); o.prop = 'cart'; rects.push(o); }
  }
  return { rects, circles };
}

// a gabled roof over a footprint (centre c, half length w along the ridge, half depth d), eaves at yE, ridge yE + rise;
// hole: [x0, x1] along the ridge on the +z side (a broken roof) or null
function gable(b, c, w, d, yE, rise, yaw, slot, hole, start = b.count) {
  const s0 = start, x0 = c[0], z0 = c[1], yR = yE + rise, L = 2 * w;
  const side = (sg, a, bb) => { // one slope between local x a..bb (sg: +1 the +z side)
    const p = sg > 0 ? [x0 + a, yE, z0 + d] : [x0 + bb, yE, z0 - d], du = sg > 0 ? [bb - a, 0, 0] : [-(bb - a), 0, 0], dv = [0, rise, -sg * d];
    b.quad(p, du, dv, slot, { seed: 0.4 }); b.quad(v3.add(p, du), v3.scale(du, -1), dv, SLOT.TIMBER, { seed: 0.6, noEdge: true }); // underside: bare boards
  };
  if (hole) { side(1, -w, hole[0]); side(1, hole[1], w);
    const ff = hole[2] || 0.45; // the lower part of the hole's span keeps its shingles (the eaves held)
    b.quad([x0 + hole[0], yE, z0 + d], [hole[1] - hole[0], 0, 0], [0, rise * ff, -d * ff], slot, { seed: 0.4 });
    for (let x = hole[0] + 0.35; x < hole[1]; x += 0.6) { const st = b.count; // bare rafters across the hole
      b.box([x0 + x - 0.05, -0.05, 0], [x0 + x + 0.05, 0.05, Math.hypot(d, rise)], SLOT.TIMBER, { faces: 'tnsew' });
      const a = Math.atan2(rise, d); b.xform(st, (q) => [q[0], yR - q[2] * Math.sin(a) + q[1] * Math.cos(a) - 0.06, z0 + q[2] * Math.cos(a) + q[1] * Math.sin(a)], (n) => [n[0], -n[2] * Math.sin(a) + n[1] * Math.cos(a), n[2] * Math.cos(a) + n[1] * Math.sin(a)]); }
  } else side(1, -w, w);
  side(-1, -w, w);
  b.box([x0 - w, yR - 0.07, z0 - 0.09], [x0 + w, yR + 0.07, z0 + 0.09], SLOT.TIMBER, { faces: 'tnsew' }); // ridge board
  if (yaw) b.rotY(s0, yaw, [x0, 0, z0]);
  void L;
}
// a triangle (gable end) with a world-projected frame
function tri(b, a, bb, c, n, slot) {
  const T = v3.norm(v3.cross([0, 1, 0], n)), B = [0, 1, 0];
  for (const p of [a, bb, c]) b.v(p, n, T, B, [v3.dot(p, T), p[1]], [499, 499], [999, 999], slot, 1, 0.45);
}
function house(b, h, yF, y0, r) {
  const s0 = b.count, [cx, cz] = h.c, w = h.w, d = h.d, ruin = h.kind === 'ruin', yW = yF + 0.35, yT = yF + h.h, o = { loop: 'self', aoBottom: 0.6 };
  b.box([cx - w - 0.1, y0, cz - d - 0.1], [cx + w + 0.1, yW, cz + d + 0.1], SLOT.PLINTH, { faces: 'tnsew', loop: 'self', aoBottom: 0.5, seed: r() }); // rubble footing
  let top = yT;
  if (!ruin) {
    b.box([cx - w, yW, cz - d], [cx + w, yT, cz + d], SLOT.WALL, { ...o, faces: 'nsew', seed: r() });
    // timber: corner posts, a mid rail and the top plate, a little proud of the stone
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box([cx + sx * w - 0.13, yW, cz + sz * d - 0.13], [cx + sx * w + 0.13, yT + 0.02, cz + sz * d + 0.13], SLOT.TIMBER, { faces: 'nsew', seed: r() });
    for (const y of [yF + 1.45, yT - 0.14]) { b.box([cx - w - 0.05, y, cz + d - 0.02], [cx + w + 0.05, y + 0.16, cz + d + 0.06], SLOT.TIMBER, { faces: 'tbs' }); b.box([cx - w - 0.05, y, cz - d - 0.06], [cx + w + 0.05, y + 0.16, cz - d + 0.02], SLOT.TIMBER, { faces: 'tbn' });
      b.box([cx + w - 0.02, y, cz - d], [cx + w + 0.06, y + 0.16, cz + d], SLOT.TIMBER, { faces: 'tbe' }); b.box([cx - w - 0.06, y, cz - d], [cx - w + 0.02, y + 0.16, cz + d], SLOT.TIMBER, { faces: 'tbw' }); }
    // the door (a little ajar on some) and shuttered windows; the barn has a wide double door
    const sg = h.door, dz = cz + sg * (d + 0.04), dw = h.barn ? 1.3 : 0.55, dh = h.barn ? 2.6 : 2.0, dx = cx + (h.barn ? 0 : w * 0.35);
    b.box([dx - dw, yW - 0.05, Math.min(dz, dz + sg * 0.06)], [dx + dw, yW + dh, Math.max(dz, dz + sg * 0.06)], SLOT.GATE, { faces: sg > 0 ? 'tsew' : 'tnew', seed: r() });
    b.box([dx - dw - 0.12, yW, Math.min(dz, dz + sg * 0.1)], [dx - dw, yW + dh + 0.12, Math.max(dz, dz + sg * 0.1)], SLOT.TIMBER, { faces: 'tnsew' });
    b.box([dx + dw, yW, Math.min(dz, dz + sg * 0.1)], [dx + dw + 0.12, yW + dh + 0.12, Math.max(dz, dz + sg * 0.1)], SLOT.TIMBER, { faces: 'tnsew' });
    b.box([dx - dw - 0.12, yW + dh, Math.min(dz, dz + sg * 0.1)], [dx + dw + 0.12, yW + dh + 0.14, Math.max(dz, dz + sg * 0.1)], SLOT.TIMBER, { faces: 'tbnsew' });
    const win = (x, z, nx, nz) => { const y = yF + 1.75, hw = 0.38, open = r() < 0.4; // frame, dark opening (iron slot), shutters (one hanging loose on some)
      const t = [nz, 0, -nx], p = [x + nx * 0.05, y, z + nz * 0.05];
      b.quad(v3.add(p, v3.scale(t, -hw)), v3.scale(t, 2 * hw), [0, 0.72, 0], SLOT.IRON, { seed: 0.2, noEdge: true });
      for (const k of [-1, 1]) { const q = v3.add(p, v3.scale(t, k * hw)); const e = v3.add(q, [nx * 0.03, 0, nz * 0.03]);
        if (open && k > 0) b.quad(v3.add(e, [nx * 0.02, 0, nz * 0.02]), [nx * 0.62 + t[0] * 0.18 * k, -0.08, nz * 0.62 + t[2] * 0.18 * k], [0, 0.72, 0], SLOT.GATE, { seed: r() });
        else b.quad(k < 0 ? e : v3.add(e, v3.scale(t, -hw)), v3.scale(t, hw), [0, 0.72, 0], SLOT.GATE, { seed: r() }); }
      b.box([Math.min(p[0] - t[0] * (hw + 0.1), p[0] + t[0] * (hw + 0.1)) - Math.abs(nx) * 0.02, y - 0.1, Math.min(p[2] - t[2] * (hw + 0.1), p[2] + t[2] * (hw + 0.1)) - Math.abs(nz) * 0.02],
        [Math.max(p[0] - t[0] * (hw + 0.1), p[0] + t[0] * (hw + 0.1)) + Math.abs(nx) * 0.1, y - 0.02, Math.max(p[2] - t[2] * (hw + 0.1), p[2] + t[2] * (hw + 0.1)) + Math.abs(nz) * 0.1], SLOT.TIMBER, { faces: 'tnsew' }); };
    for (const sg2 of [-1, 1]) { const xs = h.barn ? [-w * 0.6, w * 0.6] : sg2 === sg ? [cx - w * 0.45 - cx] : [-w * 0.45, w * 0.45]; for (const x of xs) win(cx + x, cz + sg2 * d, 0, sg2); }
    win(cx + w, cz, 1, 0);
    // gables (timber boards on half of them), the roof, a chimney
    const rise = d * (h.barn ? 0.85 : 0.78), gs = r() < 0.5 ? SLOT.TIMBER : SLOT.WALL;
    tri(b, [cx + w, yT, cz + d], [cx + w, yT, cz - d], [cx + w, yT + rise, cz], [1, 0, 0], gs);
    tri(b, [cx - w, yT, cz - d], [cx - w, yT, cz + d], [cx - w, yT + rise, cz], [-1, 0, 0], gs);
    const oe = 0.38, og = 0.32, k = (d + oe) / d;
    gable(b, [cx, cz], w + og, d + oe, yT - rise * (k - 1), rise * k, 0, SLOT.ROOF, h.kind === 'broken' ? [-w * 0.1, w * 0.62, 0.42] : null, b.count);
    top = yT + rise;
    if (h.chimney) { b.box([cx - w * 0.55 - 0.32, yT, cz - d * 0.35 - 0.3], [cx - w * 0.55 + 0.32, yT + rise + 0.9, cz - d * 0.35 + 0.3], SLOT.WALL, { faces: 'tnsew', loop: 'self', seed: r() }); top = yT + rise + 0.9; }
  } else {
    // a ruin: broken walls in short runs of uneven height, a gap where the door was, rubble and fallen beams inside and out
    const run = (ax, az, bx, bz, nx, nz, gapAt) => { const L = Math.hypot(bx - ax, bz - az), n = Math.max(2, Math.round(L / 0.8)), ux = (bx - ax) / L, uz = (bz - az) / L;
      for (let i = 0; i < n; i++) { const s = i / n * L, e = (i + 1) / n * L; if (gapAt != null && Math.abs((s + e) / 2 - gapAt) < 0.7) continue;
        const ht = yW + (0.5 + 0.5 * r()) * (h.h - 0.35) * (0.35 + 0.65 * Math.abs(Math.sin(i * 1.7 + r()))), x0 = ax + ux * s, z0 = az + uz * s, x1 = ax + ux * e, z1 = az + uz * e;
        b.box([Math.min(x0, x1) - Math.abs(nx) * 0.25, yW, Math.min(z0, z1) - Math.abs(nz) * 0.25], [Math.max(x0, x1) + Math.abs(nx) * 0.25, ht, Math.max(z0, z1) + Math.abs(nz) * 0.25], SLOT.WALL, { faces: 'tnsew', seed: r(), aoBottom: 0.6 }); } };
    const sg = h.door;
    run(cx - w, cz + d, cx + w, cz + d, 0, 1, sg > 0 ? w * 1.2 : null); run(cx - w, cz - d, cx + w, cz - d, 0, 1, sg < 0 ? w * 1.2 : null);
    run(cx + w, cz - d, cx + w, cz + d, 1, 0, null); run(cx - w, cz - d, cx - w, cz + d, 1, 0, null);
    for (let i = 0; i < 9; i++) { const a = r() * 6.283, rr = (0.3 + 0.7 * r()) * (i < 5 ? 0.9 : 1.15), x = cx + Math.cos(a) * w * rr, z = cz + Math.sin(a) * d * rr;
      b.blob([x, yF + 0.05, z], 0.25 + 0.3 * r(), SLOT.ROCK, { seedInt: 900 + i + Math.round(cx * 7), scale: [1.2, 0.55, 1], jitter: 0.3, cullBelow: yF - 0.3 }); }
    for (let i = 0; i < 3; i++) { const st = b.count, L = 2 + 1.5 * r(); b.box([-L / 2, -0.09, -0.09], [L / 2, 0.09, 0.09], SLOT.TIMBER, { faces: 'tbnsew', seed: r() });
      const a = r() * 3.14, tilt = 0.25 * r(), px = cx + (r() - 0.5) * w, pz = cz + (r() - 0.5) * d; b.xform(st, (q) => { const y = q[1] + q[0] * tilt; return [px + q[0] * Math.cos(a) - q[2] * Math.sin(a), yF + 0.35 + y, pz + q[0] * Math.sin(a) + q[2] * Math.cos(a)]; }, (n) => [n[0] * Math.cos(a) - n[2] * Math.sin(a), n[1], n[0] * Math.sin(a) + n[2] * Math.cos(a)]); }
    top = yT;
  }
  b.rotY(s0, h.yaw, [cx, 0, cz]);
  return top;
}
function fence(b, H, a, c, r, circles) {
  const L = Math.hypot(c[0] - a[0], c[1] - a[1]), n = Math.max(1, Math.round(L / 2)), ux = (c[0] - a[0]) / L, uz = (c[1] - a[1]) / L;
  for (let i = 0; i <= n; i++) { if (r() < 0.12) continue; const x = a[0] + ux * L * i / n, z = a[1] + uz * L * i / n, g = H(x, z), lean = (r() - 0.5) * 0.12;
    const st = b.count; b.box([-0.06, -0.3, -0.06], [0.06, 1.05, 0.06], SLOT.TIMBER, { faces: 'tnsew', seed: r() });
    b.xform(st, (q) => [x + q[0] + q[1] * lean, g + q[1], z + q[2]], (v) => v); circles.push({ x, z, r: 0.1, h: 1.05 }); }
  for (let i = 0; i < n; i++) { if (r() < 0.2) continue; // rails (some missing)
    const x0 = a[0] + ux * L * i / n, z0 = a[1] + uz * L * i / n, x1 = a[0] + ux * L * (i + 1) / n, z1 = a[1] + uz * L * (i + 1) / n, l = L / n;
    for (const y of [0.45, 0.85]) { if (r() < 0.15) continue; const st = b.count, g0 = H(x0, z0), g1 = H(x1, z1), sag = (r() - 0.5) * 0.1;
      b.box([0, -0.045, -0.03], [l, 0.045, 0.03], SLOT.TIMBER, { faces: 'tbnsew', seed: r() });
      b.xform(st, (q) => { const u = q[0] / l; return [x0 + ux * q[0] - uz * q[2], g0 + (g1 - g0) * u + y + q[1] + sag * Math.sin(Math.PI * u), z0 + uz * q[0] + ux * q[2]]; }, (v) => [ux * v[0] - uz * v[2], v[1], uz * v[0] + ux * v[2]]); } }
}
