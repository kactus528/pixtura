// The Abandoned Village: the map of the Arcade Campaign's first stage, composed on the Battlefield's grammar (the same
// height field, ground bake, tree stand, understory and lighting as the Forest Walk) with cottages built from the
// castle's architectural parts (Builder boxes, quads and cylinders in the wall, plinth, timber, door and roof slots).
//
//   layout   a dirt road comes down from a rise in the south (the start), runs north between two rows of cottages (the
//            street), opens into a courtyard ringed by buildings round a well, and leaves north along a quieter passage
//            into the forest. x east, z south; the road runs toward -z.
//   houses   gabled cottages: a ground storey of coursed stone over a rubble footing, quoins at the corners, a stone
//            lintel and step at the door; a half-timbered, plastered upper storey; shuttered windows with stone sills; a
//            shingle roof laid in courses with a sagging ridge, eaves and barge boards, moss, sometimes a chimney. Some
//            have a broken roof (a hole with bare rafters), some are roofless ruins; some doors stand open on the dark
//            (zombies come out of them). Each is one oriented box for collision, sight and bullets. See the
//            architecture section below for why the detail is built rather than painted.
//   props    a well, crates, barrels, carts, fences, kitchen gardens, woodpiles, hay, a barrow, a bench: circles or
//            boxes for collision.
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
  // open: the door thrown back on a dark doorway (something comes out of it: see doorSpawn); ivy: { face 0..3 (+z, +x, -z, -x), u 0..1 }
  houses: [
    { id: 'h1', c: [-7.2, 24], w: 3.4, d: 2.6, yaw: Math.PI / 2 + 0.06, h: 2.7, kind: 'house', door: -1, chimney: true, ivy: { face: 1, u: 0.3 } },
    { id: 'h2', c: [7.6, 19.6], w: 3.0, d: 2.4, yaw: Math.PI / 2 - 0.05, h: 2.6, kind: 'house', door: -1 },
    { id: 'h3', c: [-7.6, 11], w: 3.6, d: 2.6, yaw: Math.PI / 2 + 0.03, h: 2.8, kind: 'broken', door: 1, open: true },
    { id: 'h4', c: [-7.4, -0.6], w: 3.0, d: 2.4, yaw: Math.PI / 2 - 0.04, h: 2.6, kind: 'ruin', door: 1 },
    { id: 'h5', c: [7.6, 9.4], w: 3.4, d: 2.6, yaw: Math.PI / 2 - 0.02, h: 2.7, kind: 'house', door: -1, chimney: true, ivy: { face: 3, u: 0.75 } },
    { id: 'h6', c: [8, -1.2], w: 2.9, d: 2.5, yaw: Math.PI / 2 + 0.07, h: 2.6, kind: 'broken', door: -1, open: true },
    { id: 'h7', c: [-11.6, -10.2], w: 3.0, d: 2.4, yaw: 2.04, h: 2.6, kind: 'house', door: 1, open: true, ivy: { face: 2, u: 0.2 } },
    { id: 'h8', c: [-13, -22.4], w: 3.2, d: 2.5, yaw: 1.12, h: 2.7, kind: 'house', door: 1, chimney: true, open: true },
    { id: 'h9', c: [11.8, -11.6], w: 3.2, d: 2.4, yaw: -1.93, h: 2.6, kind: 'broken', door: 1, open: true },
    { id: 'h10', c: [11, -25.2], w: 3.0, d: 2.4, yaw: 0.5, h: 2.5, kind: 'ruin', door: 1 },
    { id: 'h11', c: [-4.4, -29.4], w: 4.6, d: 3.2, yaw: 0.08, h: 3.4, kind: 'house', door: 1, barn: true, open: true, ivy: { face: 1, u: 0.6 } },
  ],

  // props: kind, position, size or radius, turn
  props: [
    { k: 'crate', c: [5, 39.6], s: [0.42, 0.42, 0.42], yaw: 0.3, gun: true },
    { k: 'crate', c: [5.9, 38.7], s: [0.36, 0.3, 0.36], yaw: -0.2, ammo: true },
    { k: 'barrel', c: [4.2, 38.4], r: 0.32 },
    { k: 'fence', a: [5.6, 35], b: [6.4, 28] }, { k: 'fence', a: [-3, 36], b: [-4.4, 29.5] },
    { k: 'cart', c: [-3.2, 16.6], yaw: 0.35 },
    // signs of life before: kitchen gardens gone to seed, woodpiles against the gables, hay by the barn, a barrow tipped
    // over, a bench by a door, a cart on its side at the courtyard's edge, more fencing (much of it fallen)
    { k: 'garden', c: [8.6, 29.6], w: 2.2, d: 2.9, yaw: 0.1 }, { k: 'garden', c: [-6.9, 31.4], w: 2.0, d: 2.5, yaw: -0.15 }, { k: 'garden', c: [-17.6, -15.2], w: 2.0, d: 1.8, yaw: 0.5 },
    { k: 'woodpile', c: [-7.3, 28.1], len: 2.0, yaw: 0.06 }, { k: 'woodpile', c: [7.8, 5.5], len: 1.8, yaw: -0.02 }, { k: 'woodpile', c: [1.0, -25.6], len: 1.7, yaw: 0.08 },
    { k: 'hay', c: [-11.3, -30.4], r: 1.0 }, { k: 'hay', c: [-10.2, -32.4], r: 0.72 },
    { k: 'barrow', c: [4.3, 5.4], yaw: 0.8 }, { k: 'bench', c: [5.0, 21.2], yaw: Math.PI / 2 }, { k: 'tipcart', c: [9.0, -19.4], yaw: 1.2 },
    { k: 'fence', a: [14.6, 25], b: [14.2, 14.5], broken: true }, { k: 'fence', a: [-14.6, 18.5], b: [-14.2, 5.5], broken: true }, { k: 'fence', a: [-16, -26.5], b: [-20.5, -19.5], broken: true },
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
    streetE: [12.6, 4.4], streetFar: [1.2, -8.4], courtS: [13, 1], // the rest come out of doorways (doorOf)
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
// a cottage's doorway: the threshold (x, z), its outward normal (nx, nz), and a point just inside (ix, iz): where a zombie
// that comes out of the house starts (inside the wall, hidden by it and by the dark doorway it steps through)
export function doorOf(id) {
  const h = VILLAGE.houses.find((q) => q.id === id), o = rectOf(h.c[0], h.c[1], h.w, h.d, h.yaw, 0, 0), lx = h.barn ? 0 : h.w * 0.35;
  const [x, z] = toWorld(o, lx, h.door * (h.d + 0.05)), [ix, iz] = toWorld(o, lx, h.door * (h.d - 0.55));
  return { x, z, ix, iz, nx: h.door * o.s, nz: h.door * o.c };
}
// the trodden floor: the courtyard and footpaths from the doors to the road, worn
// in places and overgrown in others (a slow ripple decides which)
const FP = footprints();
const DOORS = VILLAGE.houses.map((h) => doorOf(h.id));
const overgrown = (x, z) => 0.5 + 0.5 * Math.sin(x * 1.3 + 2.1 * Math.sin(z * 0.7)) * Math.sin(z * 1.1 + 1.7 * Math.sin(x * 0.9));
export function floorDist(x, z) {
  let d = Math.max(0, Math.hypot(x - VILLAGE.court.c[0], z - VILLAGE.court.c[1]) - VILLAGE.court.r + 1.5);
  for (const q of DOORS) { const e = [q.x + q.nx * 3.2, q.z + q.nz * 3.2]; d = Math.min(d, Math.max(0, segD(x, z, [q.x, q.z], e) + 0.35 + 2.2 * Math.max(0, overgrown(x, z) - 0.45))); }
  return d;
}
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
  buildProps(b, H, VILLAGE.props, r, rects, circles);
  return { rects, circles };
}
// props of any stage (the village, the woods): into the Builder; rects and circles collect their collision shapes
export function buildProps(b, H, props, r, rects, circles) {
  for (const p of props) {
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
      b.box([p.c[0] + 0.18, g + 1.0, p.c[1] - 0.012], [p.c[0] + 0.2, g + 1.62, p.c[1] + 0.012], SLOT.GATE, { faces: 'nsew' }); // the rope
      b.cylinder([p.c[0] + 0.19, 0, p.c[1]], 0.15, g + 0.72, g + 1.0, 8, SLOT.TIMBER, { vertGrain: true, capTop: false }); b.cylinder([p.c[0] + 0.19, 0, p.c[1]], 0.16, g + 0.95, g + 0.99, 8, SLOT.IRON, {}); // the bucket on its rope
      b.cylinder([p.c[0] - 0.85, 0, p.c[1] + 0.85], 0.16, g - 0.02, g + 0.26, 8, SLOT.TIMBER, { vertGrain: true, capTop: true }); // another, dropped
      circles.push({ x: p.c[0], z: p.c[1], r: p.r + 0.06, h: 0.8 }); }
    else if (p.k === 'fence') fence(b, H, p.a, p.b, r, circles, p.broken ? 0.35 : 0);
    else if (p.k === 'garden') garden(b, H, p, r, circles);
    else if (p.k === 'woodpile') { const g = H(p.c[0], p.c[1]), s = b.count; let k = 0; // logs stacked in a ridge, their ends toward the path
      for (let row = 0; row < 4; row++) for (let i = 0; i < 4 - row; i++) { const lr = 0.1 + 0.025 * r(), x = (i - (3 - row) / 2) * 0.23, y = 0.11 + row * 0.19, L = p.len * (0.85 + 0.15 * r()), w0 = b.count;
        b.cylinder([0, 0, 0], lr, -L / 2, L / 2, 7, SLOT.BARK, { capTop: true, capBottom: true }); b.xform(w0, (q) => [p.c[0] + q[1], g + y + q[2], p.c[1] + x + q[0]], (n) => [n[1], n[2], n[0]]); k++; }
      b.rotY(s, p.yaw, [p.c[0], 0, p.c[1]]); const o = rectOf(p.c[0], p.c[1], p.len / 2, 0.5, p.yaw, g, g + 0.8); o.prop = 'logs'; rects.push(o); }
    else if (p.k === 'hay') { const g = H(p.c[0], p.c[1]);
      b.blob([p.c[0], g + p.r * 0.55, p.c[1]], p.r, SLOT.GOLD, { seedInt: 61 + Math.round(p.r * 10), scale: [1.1, 0.85, 1.05], jitter: 0.18, cullBelow: g - 0.1, subdiv: 2 });
      b.blob([p.c[0] + 0.2, g + p.r * 1.25, p.c[1] - 0.1], p.r * 0.55, SLOT.GOLD, { seedInt: 62, scale: [1, 0.7, 1], jitter: 0.25 });
      circles.push({ x: p.c[0], z: p.c[1], r: p.r * 1.05, h: p.r * 1.6 }); }
    else if (p.k === 'barrow') { const g = H(p.c[0], p.c[1]), s = b.count; // on its side: the tray, the wheel, the handles in the air
      b.box([-0.35, 0.05, -0.5], [0.35, 0.55, 0.5], SLOT.GATE, { faces: 'tnsew', seed: r() });
      const w0 = b.count; b.cylinder([0, 0, 0], 0.24, -0.04, 0.04, 10, SLOT.TIMBER, { capTop: true, capBottom: true }); b.xform(w0, (q) => [q[1] - 0.1, 0.3 + q[2], 0.72 + q[0]], (n) => [n[1], n[2], n[0]]);
      for (const sx of [-1, 1]) b.box([sx * 0.25 - 0.03, 0.35, -1.1], [sx * 0.25 + 0.03, 0.41, 0.6], SLOT.TIMBER, { faces: 'tbnsew' });
      b.xform(s, (q) => [q[0] * Math.cos(1.3) - q[1] * Math.sin(1.3) * 0.8 + 0.35, Math.max(q[0] * Math.sin(1.3) + q[1] * Math.cos(1.3), -0.05) + 0.35, q[2]], (n) => [n[0] * Math.cos(1.3) - n[1] * Math.sin(1.3), n[0] * Math.sin(1.3) + n[1] * Math.cos(1.3), n[2]]);
      b.xform(s, (q) => [p.c[0] + q[0], g + q[1], p.c[1] + q[2]], (n) => n); b.rotY(s, p.yaw, [p.c[0], 0, p.c[1]]);
      const o = rectOf(p.c[0], p.c[1], 0.45, 0.8, p.yaw, g, g + 0.9); o.prop = 'barrow'; rects.push(o); }
    else if (p.k === 'bench') { const g = H(p.c[0], p.c[1]), s = b.count;
      b.box([p.c[0] - 0.8, g + 0.42, p.c[1] - 0.17], [p.c[0] + 0.8, g + 0.49, p.c[1] + 0.17], SLOT.GATE, { faces: 'tbnsew', seed: r() });
      for (const sx of [-0.62, 0.62]) b.box([p.c[0] + sx - 0.05, g - 0.1, p.c[1] - 0.14], [p.c[0] + sx + 0.05, g + 0.42, p.c[1] + 0.14], SLOT.TIMBER, { faces: 'nsew' });
      b.rotY(s, p.yaw, [p.c[0], 0, p.c[1]]); circles.push({ x: p.c[0], z: p.c[1], r: 0.5, h: 0.5 }); }
    else if (p.k === 'tipcart') { const g = H(p.c[0], p.c[1]), s = b.count; // a cart rolled onto its side, one wheel off and lying in the grass
      b.box([-0.75, -0.25, -1.3], [0.75, 0.25, 1.3], SLOT.TIMBER, { seed: r() });
      b.box([-0.08, -0.05, 1.3], [0.08, 0.05, 2.7], SLOT.TIMBER, { faces: 'tbnsew' });
      const w0 = b.count; b.cylinder([0, 0, 0], 0.5, -0.05, 0.05, 12, SLOT.TIMBER, { capTop: true, capBottom: true }); b.xform(w0, (q) => [-0.82 + q[1], q[2], -0.3 + q[0]], (n) => [n[1], n[2], n[0]]);
      b.xform(s, (q) => [q[1] + 0.27, -q[0] + 0.75, q[2]], (n) => [n[1], -n[0], n[2]]); // turned onto its side
      b.cylinder([1.4, 0, 0.8], 0.5, 0.0, 0.08, 12, SLOT.TIMBER, { capTop: true }); // the loose wheel, flat
      b.xform(s, (q) => [p.c[0] + q[0], g + q[1] - 0.05, p.c[1] + q[2]], (n) => n); b.rotY(s, p.yaw, [p.c[0], 0, p.c[1]]);
      const o = rectOf(p.c[0], p.c[1], 0.6, 1.4, p.yaw, g, g + 1.6); o.prop = 'cart'; rects.push(o); }
    // the woods (src/woods.js): boulders, fallen logs, stumps, a cold fire ring
    else if (p.k === 'rock') { const g = H(p.c[0], p.c[1]), sy = p.sy ?? 0.75, R = p.r;
      b.blob([p.c[0], g + R * sy * 0.3, p.c[1]], R, SLOT.ROCK, { seedInt: 500 + Math.round(p.c[0] * 7 + p.c[1] * 13), scale: [1, sy, p.sz ?? 0.85], jitter: 0.24, cullBelow: g - 0.35, subdiv: R > 0.8 ? 2 : 1, wrapUV: true });
      if (p.moss !== false && R > 0.5) b.blob([p.c[0] - R * 0.15, g + R * sy * 1.12, p.c[1] + R * 0.1], R * 0.42, SLOT.FOLIAGE, { seedInt: 520 + Math.round(p.c[0] * 3), scale: [1.3, 0.28, 1.1], jitter: 0.3 });
      circles.push({ x: p.c[0], z: p.c[1], r: R * 0.92, h: g + R * sy * 1.25 - H(p.c[0], p.c[1]) }); }
    else if (p.k === 'log') { const L = Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]), ux = (p.b[0] - p.a[0]) / L, uz = (p.b[1] - p.a[1]) / L, mx = (p.a[0] + p.b[0]) / 2, mz = (p.a[1] + p.b[1]) / 2;
      const ga = H(p.a[0], p.a[1]), gb = H(p.b[0], p.b[1]), R = p.r, w0 = b.count;
      b.cylinder([0, 0, 0], R, -L / 2, L / 2, 9, SLOT.BARK, { capTop: true, capBottom: true });
      b.xform(w0, (q) => [mx + ux * q[1] - uz * q[0], ga + (gb - ga) * (q[1] / L + 0.5) + R * 0.72 + q[2], mz + uz * q[1] + ux * q[0]], (n) => [ux * n[1] - uz * n[0], n[2], uz * n[1] + ux * n[0]]);
      for (let i = 0; i < 3; i++) { const t = 0.2 + 0.3 * i + 0.1 * r(), x = p.a[0] + ux * L * t, z = p.a[1] + uz * L * t; // moss along its back
        b.blob([x, ga + (gb - ga) * t + R * 1.62, z], R * (0.5 + 0.3 * r()), SLOT.FOLIAGE, { seedInt: 540 + i + Math.round(x * 5), scale: [1.5, 0.3, 1.2], jitter: 0.3 }); }
      for (let t = 0; t <= 1.001; t += 0.7 / L) circles.push({ x: p.a[0] + ux * L * t, z: p.a[1] + uz * L * t, r: R + 0.04, h: R * 1.7 }); }
    else if (p.k === 'stump') { const g = H(p.c[0], p.c[1]);
      b.cylinder([p.c[0], 0, p.c[1]], p.r, g - 0.15, g + (p.h ?? 0.5), 9, SLOT.BARK, { vertGrain: true, capTop: false });
      b.disc([p.c[0], 0, p.c[1]], p.r, g + (p.h ?? 0.5), 9, SLOT.TIMBER, 0.3, 1);
      circles.push({ x: p.c[0], z: p.c[1], r: p.r + 0.03, h: p.h ?? 0.5 }); }
    else if (p.k === 'firering') { const g = H(p.c[0], p.c[1]); // a hunters' fire, long cold: a ring of stones, ash, two half-burnt sticks
      for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2 + r() * 0.3, x = p.c[0] + Math.cos(a) * 0.55, z = p.c[1] + Math.sin(a) * 0.55;
        b.blob([x, g + 0.04, z], 0.12 + 0.05 * r(), SLOT.ROCK, { seedInt: 560 + i, scale: [1.1, 0.7, 1], jitter: 0.3, cullBelow: g - 0.05 }); }
      b.disc([p.c[0], 0, p.c[1]], 0.45, g + 0.02, 10, SLOT.STEEL, 0.5, 1);
      for (let i = 0; i < 2; i++) { const w0 = b.count, a = 0.6 + i * 2.1; b.cylinder([0, 0, 0], 0.045, -0.3, 0.3, 6, SLOT.BARK, { capTop: true, capBottom: true });
        b.xform(w0, (q) => [p.c[0] + Math.cos(a) * q[1] - Math.sin(a) * q[0], g + 0.07 + q[2] + q[1] * 0.1, p.c[1] + Math.sin(a) * q[1] + Math.cos(a) * q[0]], (n) => [Math.cos(a) * n[1] - Math.sin(a) * n[0], n[2], Math.sin(a) * n[1] + Math.cos(a) * n[0]]); } }
    else if (p.k === 'cart') { const g = H(p.c[0], p.c[1]), s = b.count;
      b.box([p.c[0] - 0.75, g + 0.45, p.c[1] - 1.3], [p.c[0] + 0.75, g + 0.95, p.c[1] + 1.3], SLOT.TIMBER, { seed: r() });
      b.box([p.c[0] - 0.08, g + 0.55, p.c[1] + 1.3], [p.c[0] + 0.08, g + 0.65, p.c[1] + 2.9], SLOT.TIMBER, { faces: 'tbnsew' }); // the shaft, resting on the ground at its end
      for (const sx of [-1, 1]) { const w0 = b.count; b.cylinder([0, 0, 0], 0.5, -0.05, 0.05, 12, SLOT.TIMBER, { capTop: true, capBottom: true });
        b.xform(w0, (q) => [p.c[0] + sx * 0.82 + q[1], g + 0.5 + q[2], p.c[1] - 0.3 + q[0]], (n) => [n[1], n[2], n[0]]); }
      b.rotY(s, p.yaw, [p.c[0], 0, p.c[1]]); const o = rectOf(p.c[0], p.c[1], 0.95, 1.35, p.yaw, g, g + 1); o.prop = 'cart'; rects.push(o); }
  }
  return { rects, circles };
}

// ---- architecture. The Battlefield's renderer paints only trees and ground; built surfaces take one palette colour per
// lighting band. So the cottages' character is built: every stone, joint, beam and shingle course is its own face, and
// the parts draw from different palettes (WALL, PLINTH and STAIRS stones over a dark FRIEZE-slot mortar, TOWER plaster,
// TIMBER beams, ROOF shingles, FOLIAGE moss and ivy).
const UP = [0, 1, 0];
const along = (s, t, u, y, n, off) => [s[0] + t[0] * u + n[0] * off, y, s[2] + t[2] * u + n[2] * off];
// a flat strip on a wall from p0 to p1 (width wd, a little proud along the outward normal n): beams, braces, studs
function strip(b, p0, p1, n, wd, slot, seed, off = 0.045) {
  const du = v3.sub(p1, p0), dv = v3.scale(v3.norm(v3.cross(n, du)), wd), p = v3.add(v3.add(p0, v3.scale(dv, -0.5)), v3.scale(n, off));
  b.quad(p, du, dv, slot, { seed });
}
// coursed stones on one face (s: the face's start corner, t: along it, n: outward), between the corner quoins; holes:
// [u0, u1, y0, y1] kept clear (a door); each stone a little proud of the mortar, of one of three stones' palettes
function stoneFace(b, r, F, courses, quoin) {
  const { s, t, n, L } = F;
  courses.forEach(([y, ch], k) => {
    const qa = quoin ? (k % 2 ? 0.55 : 0.3) : 0, qb = quoin ? (k % 2 ? 0.3 : 0.55) : 0, uEnd = L - qb - 0.02; let u = qa + 0.02;
    while (u < uEnd - 0.12) {
      let len = 0.3 + 0.45 * r(); if (uEnd - u - len < 0.25) len = uEnd - u;
      const a = u + 0.025, e = Math.min(u + len, uEnd) - 0.025, yb = y + 0.022, yt = y + ch - 0.022; u += len;
      if (F.holes.some(([h0, h1, hy0, hy1]) => e > h0 && a < h1 && yt > hy0 && yb < hy1)) continue;
      if (F.top != null && yt > F.top(a, e) ) continue; // a ruin's broken top
      const q = r(), slot = q < 0.13 ? SLOT.PLINTH : q < 0.25 ? SLOT.STAIRS : SLOT.WALL, off = 0.018 + 0.03 * r(), tilt = (r() - 0.5) * 0.03;
      b.quad(along(s, t, a, yb + tilt, n, off), v3.scale(t, e - a), [0, yt - yb, 0], slot, { seed: r() });
    }
  });
}
function courseList(y0, y1, r) { const out = []; let y = y0; while (y < y1 - 0.05) { let h = 0.24 + 0.12 * r(); if (y1 - y - h < 0.14) h = y1 - y; out.push([y, h]); y += h; } return out; }
// half-timbering over plaster on one face's upper storey: studs beside the openings, braces across the free panels
function frameFace(b, r, F, y0, y1, gaps) {
  const { s, t, n, L } = F, free = []; let u = 0.14;
  for (const [g0, g1] of gaps.slice().sort((a, c) => a[0] - c[0])) { if (g0 - u > 0.45) free.push([u, g0]); u = Math.max(u, g1); }
  if (L - 0.14 - u > 0.45) free.push([u, L - 0.14]);
  const P = (uu, yy) => along(s, t, uu, yy, n, 0);
  for (const [a, e] of free) {
    for (const uu of [a, e]) if (uu > 0.2 && uu < L - 0.2) strip(b, P(uu, y0), P(uu, y1), n, 0.13, SLOT.TIMBER, r());
    const np = e - a > 1.8 ? 2 : 1;
    for (let i = 0; i < np; i++) { const a0 = a + (e - a) * i / np, a1 = a + (e - a) * (i + 1) / np; if (i > 0) strip(b, P(a0, y0), P(a0, y1), n, 0.13, SLOT.TIMBER, r());
      const fl = (i + (r() < 0.5 ? 1 : 0)) % 2; strip(b, P(fl ? a1 - 0.07 : a0 + 0.07, y0), P(fl ? a0 + 0.07 : a1 - 0.07, y1), n, 0.12, SLOT.TIMBER, r(), 0.04); }
  }
}
// a gabled roof over a footprint (centre c, half length w along the ridge, half depth d), eaves at yE, ridge yE + rise,
// laid in shingle courses (each course's lower edge lifted, so every course draws a line), its ridge sagging in the
// middle; bare boards underneath, fascia boards at the eaves, barge boards up the gables, moss in patches.
// hole: [x0, x1, keep] along the ridge on the +z side (a broken roof: the lower part keeps its shingles) or null
function gable(b, c, w, d, yE, rise, yaw, slot, hole, start = b.count, o = {}) {
  const s0 = start, x0 = c[0], z0 = c[1], yR = yE + rise, sag = o.sag || 0, r = o.r || (() => 0.5), Ls = Math.hypot(d, rise);
  const at = (sg, x, v, lift) => { const q = x / w, dy = -sag * (1 - q * q) * v; return [x0 + x, yE + rise * v + dy + d / Ls * lift, z0 + sg * d * (1 - v) + sg * rise / Ls * lift]; };
  const N = Math.max(3, Math.round(Ls / 0.32)), xs = [];
  for (let k = 0, M = Math.max(2, Math.round(2 * w / 0.85)); k <= M; k++) xs.push(-w + 2 * w * k / M);
  if (hole) xs.push(hole[0], hole[1]); xs.sort((a, bb) => a - bb);
  const inHole = (xa, xb) => hole && xa >= hole[0] - 1e-6 && xb <= hole[1] + 1e-6;
  for (const sg of [1, -1]) for (let j = 0; j + 1 < xs.length; j++) {
    const [xa, xb] = sg > 0 ? [xs[j], xs[j + 1]] : [xs[j + 1], xs[j]]; if (Math.abs(xb - xa) < 0.05) continue;
    const hl = sg > 0 && inHole(Math.min(xa, xb), Math.max(xa, xb)), vMax = hl ? hole[2] : 1;
    for (let k = 0; k < N; k++) { const v0 = k / N, v1 = Math.min(vMax, (k + 1) / N); if (v0 >= vMax - 1e-6) break;
      if (o.gaps && k > 0 && r() < o.gaps) continue; // a few shingles gone: the boards show through
      const lift = 0.045, p = at(sg, xa, v0, lift); b.quad(p, v3.sub(at(sg, xb, v0, lift), p), v3.sub(at(sg, xa, v1, 0), p), slot, { seed: r() });
      if (k > 0) { const q = at(sg, xa, v0, 0); b.quad(q, v3.sub(at(sg, xb, v0, 0), q), v3.sub(at(sg, xa, v0, lift), q), slot, { seed: r() }); } }
    const u0 = at(sg, xb, 0, -0.02); b.quad(u0, v3.sub(at(sg, xa, 0, -0.02), u0), v3.sub(at(sg, xb, vMax, -0.02), u0), SLOT.TIMBER, { seed: 0.6, noEdge: true }); // underside: bare boards
  }
  if (hole) for (let x = hole[0] + 0.35; x < hole[1]; x += 0.6) { const st = b.count; // bare rafters across the hole
    b.box([x0 + x - 0.05, -0.05, 0], [x0 + x + 0.05, 0.05, Ls], SLOT.TIMBER, { faces: 'tnsew' });
    const a = Math.atan2(rise, d); b.xform(st, (q) => [q[0], yR - q[2] * Math.sin(a) + q[1] * Math.cos(a) - 0.06, z0 + q[2] * Math.cos(a) + q[1] * Math.sin(a)], (nn) => [nn[0], -nn[2] * Math.sin(a) + nn[1] * Math.cos(a), nn[2] * Math.cos(a) + nn[1] * Math.sin(a)]); }
  for (let j = 0; j + 1 < xs.length; j++) { const xa = xs[j], xb = xs[j + 1], xm = (xa + xb) / 2; if (xb - xa < 0.05) continue; // the ridge board, following the sag
    const y = yR - sag * (1 - (xm / w) ** 2); b.box([x0 + xa, y - 0.06, z0 - 0.1], [x0 + xb, y + 0.08, z0 + 0.1], SLOT.TIMBER, { faces: 'tnsew' }); }
  if (o.trim) { for (const sg of [1, -1]) b.box([x0 - w, yE - 0.17, z0 + sg * d - 0.04], [x0 + w, yE + 0.02, z0 + sg * d + 0.04], SLOT.TIMBER, { faces: 'tbnsew' }); // fascia boards
    for (const sx of [1, -1]) for (const sg of [1, -1]) strip(b, [x0 + sx * w, yE - 0.05, z0 + sg * d], [x0 + sx * w, yR, z0], [sx, 0, 0], 0.22, SLOT.TIMBER, r(), 0.03); } // barge boards
  for (let i = 0; i < (o.moss || 0); i++) { const sg = r() < 0.5 ? 1 : -1, x = (r() * 2 - 1) * w * 0.85, v = 0.08 + 0.75 * r(); // moss on the shingles
    b.blob(at(sg, x, v, 0.03), 0.16 + 0.16 * r(), SLOT.FOLIAGE, { seedInt: 300 + i + Math.round(x * 13), scale: [1.5, 0.16, 1.1], jitter: 0.3 }); }
  if (yaw) b.rotY(s0, yaw, [x0, 0, z0]);
}
// a triangle (gable end) with a world-projected frame
function tri(b, a, bb, c, n, slot) {
  const T = v3.norm(v3.cross([0, 1, 0], n)), B = [0, 1, 0];
  for (const p of [a, bb, c]) b.v(p, n, T, B, [v3.dot(p, T), p[1]], [499, 499], [999, 999], slot, 1, 0.45);
}
function house(b, h, yF, y0, r) {
  const s0 = b.count, [cx, cz] = h.c, w = h.w, d = h.d, ruin = h.kind === 'ruin', yW = yF + 0.35, yT = yF + h.h, yM = yF + 1.45;
  const faces = [{ n: [0, 0, 1], t: [1, 0, 0], s: [cx - w, 0, cz + d], L: 2 * w }, { n: [1, 0, 0], t: [0, 0, -1], s: [cx + w, 0, cz + d], L: 2 * d },
    { n: [0, 0, -1], t: [-1, 0, 0], s: [cx + w, 0, cz - d], L: 2 * w }, { n: [-1, 0, 0], t: [0, 0, 1], s: [cx - w, 0, cz - d], L: 2 * d }];
  const uOf = (F, x, z) => (x - F.s[0]) * F.t[0] + (z - F.s[2]) * F.t[2];
  const faceOf = (nx, nz) => faces.find((F) => F.n[0] === nx && F.n[2] === nz);
  b.box([cx - w - 0.1, y0, cz - d - 0.1], [cx + w + 0.1, yW, cz + d + 0.1], SLOT.PLINTH, { faces: 'tnsew', loop: 'self', aoBottom: 0.5, seed: r() }); // rubble footing
  for (const F of faces) for (let i = 0, n = Math.round(F.L / 1.1); i < n; i++) { const u = (i + 0.2 + 0.6 * r()) / n * F.L; // stones heaped at the foot
    b.blob(along(F.s, F.t, u, yF + 0.02, F.n, 0.2 + 0.1 * r()), 0.14 + 0.14 * r(), r() < 0.5 ? SLOT.ROCK : SLOT.PLINTH, { seedInt: 40 + i + Math.round(u * 17 + cx * 5), scale: [1.3, 0.6, 1], jitter: 0.35, cullBelow: yF - 0.25 }); }
  let top = yT;
  const sg = h.door, dw = h.barn ? 1.3 : 0.55, dh = h.barn ? 2.6 : 2.0, dx = cx + (h.barn ? 0 : w * 0.35), dz = cz + sg * d;
  if (!ruin) {
    b.box([cx - w, yW, cz - d], [cx + w, yM, cz + d], SLOT.FRIEZE, { faces: 'nsew', seed: r() }); // mortar behind the stones
    b.box([cx - w, yM, cz - d], [cx + w, yT, cz + d], SLOT.TOWER, { faces: 'nsew', seed: r() }); // the upper storey's plaster
    const courses = courseList(yW, yM, r), wins = [];
    for (const sg2 of [-1, 1]) { const xs = h.barn ? [-w * 0.6, w * 0.6] : sg2 === sg ? [-w * 0.45] : [-w * 0.45, w * 0.45]; for (const x of xs) wins.push([cx + x, cz + sg2 * d, 0, sg2]); }
    wins.push([cx + w, cz, 1, 0]);
    faces.forEach((F, i) => {
      const doorHere = F.n[2] === sg && F.n[0] === 0, du = doorHere ? uOf(F, dx, dz) : 0;
      F.holes = doorHere ? [[du - dw - 0.16, du + dw + 0.16, yW - 1, yW + dh + 0.3]] : [];
      stoneFace(b, r, F, courses, true);
      const gaps = wins.filter((q) => q[2] === F.n[0] && q[3] === F.n[2]).map((q) => { const u = uOf(F, q[0], q[1]); return [u - 0.52, u + 0.52]; });
      if (doorHere && yW + dh > yM) gaps.push([du - dw - 0.14, du + dw + 0.14]);
      frameFace(b, r, F, yM + 0.16, yT - 0.14, gaps);
      // quoins: dressed stones alternating long and short round the corner at this face's start
      const P = faces[(i + 3) % 4]; courses.forEach(([y, ch], k) => { const qa = k % 2 ? 0.55 : 0.3, qb = k % 2 ? 0.3 : 0.55, C = F.s;
        const p0 = [C[0] + 0.05 * (F.n[0] + P.n[0]), C[2] + 0.05 * (F.n[2] + P.n[2])], p1 = [C[0] - qa * P.n[0] - qb * F.n[0], C[2] - qa * P.n[2] - qb * F.n[2]];
        b.box([Math.min(p0[0], p1[0]), y + 0.015, Math.min(p0[1], p1[1])], [Math.max(p0[0], p1[0]), y + ch - 0.015, Math.max(p0[1], p1[1])], SLOT.STAIRS, { faces: 'tnsew', seed: r() }); });
    });
    // timber: corner posts on the upper storey, the mid rail and the top plate
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box([cx + sx * w - 0.12, yM, cz + sz * d - 0.12], [cx + sx * w + 0.12, yT + 0.02, cz + sz * d + 0.12], SLOT.TIMBER, { faces: 'nsew', seed: r() });
    for (const y of [yM, yT - 0.14]) { b.box([cx - w - 0.05, y, cz + d - 0.02], [cx + w + 0.05, y + 0.16, cz + d + 0.07], SLOT.TIMBER, { faces: 'tbs' }); b.box([cx - w - 0.05, y, cz - d - 0.07], [cx + w + 0.05, y + 0.16, cz - d + 0.02], SLOT.TIMBER, { faces: 'tbn' });
      b.box([cx + w - 0.02, y, cz - d], [cx + w + 0.07, y + 0.16, cz + d], SLOT.TIMBER, { faces: 'tbe' }); b.box([cx - w - 0.07, y, cz - d], [cx - w + 0.02, y + 0.16, cz + d], SLOT.TIMBER, { faces: 'tbw' }); }
    // the door: planks (or, where something waits inside, thrown open on the dark), a timber frame, a stone lintel and step
    const z0 = Math.min(dz, dz + sg * 0.06), z1 = Math.max(dz, dz + sg * 0.06);
    if (h.open) { b.quad([dx - sg * dw, yW - 0.05, dz + sg * 0.03], [2 * sg * dw, 0, 0], [0, dh + 0.05, 0], SLOT.STEEL, { seed: 0.1, noEdge: true });
      const hx = dx - sg * dw, a = 1.95, ux = sg * Math.cos(a), uz = sg * Math.sin(a), st = b.count; // the leaf swung outward on its hinge
      b.box([0, 0, 0], [2 * dw * (h.barn ? 0.5 : 1), dh, 0.06], SLOT.GATE, { faces: 'tnsew', seed: r() });
      b.xform(st, (q) => [hx + ux * q[0] - uz * q[2], yW - 0.03 + q[1], dz + sg * 0.05 + uz * q[0] + ux * q[2]], (v) => [ux * v[0] - uz * v[2], v[1], uz * v[0] + ux * v[2]]);
      if (h.barn) { const hx2 = dx + sg * dw, st2 = b.count; b.box([0, 0, 0], [dw, dh, 0.06], SLOT.GATE, { faces: 'tnsew', seed: r() });
        b.xform(st2, (q) => [hx2 - ux * q[0] - uz * q[2], yW - 0.03 + q[1], dz + sg * 0.05 + uz * q[0] - ux * q[2]], (v) => [-ux * v[0] - uz * v[2], v[1], uz * v[0] - ux * v[2]]); } }
    else b.box([dx - dw, yW - 0.05, z0], [dx + dw, yW + dh, z1], SLOT.GATE, { faces: sg > 0 ? 'tsew' : 'tnew', seed: r() });
    const f0 = Math.min(dz, dz + sg * 0.1), f1 = Math.max(dz, dz + sg * 0.1);
    b.box([dx - dw - 0.12, yW, f0], [dx - dw, yW + dh + 0.12, f1], SLOT.TIMBER, { faces: 'tnsew' });
    b.box([dx + dw, yW, f0], [dx + dw + 0.12, yW + dh + 0.12, f1], SLOT.TIMBER, { faces: 'tnsew' });
    b.box([dx - dw - 0.22, yW + dh + 0.1, Math.min(dz, dz + sg * 0.14)], [dx + dw + 0.22, yW + dh + 0.32, Math.max(dz, dz + sg * 0.14)], SLOT.STAIRS, { faces: 'tbnsew', seed: r() }); // lintel
    b.box([dx - dw - 0.15, yF - 0.1, Math.min(dz, dz + sg * 0.55)], [dx + dw + 0.15, yW - 0.04, Math.max(dz, dz + sg * 0.55)], SLOT.STAIRS, { faces: 'tnsew', seed: r(), aoBottom: 0.5 }); // the step
    const win = (x, z, nx, nz) => { const y = yF + 1.75, hw = 0.38, open = r() < 0.4; // frame, dark opening (the STEEL slot: a near-black palette), shutters (one hanging loose on some)
      const t = [nz, 0, -nx], p = [x + nx * 0.05, y, z + nz * 0.05];
      b.quad(v3.add(p, v3.scale(t, -hw)), v3.scale(t, 2 * hw), [0, 0.72, 0], SLOT.STEEL, { seed: 0.2, noEdge: true });
      for (const k of [-1, 1]) { const q = v3.add(p, v3.scale(t, k * hw)); const e = v3.add(q, [nx * 0.03, 0, nz * 0.03]);
        if (open && k > 0) b.quad(v3.add(e, [nx * 0.02, 0, nz * 0.02]), [nx * 0.62 + t[0] * 0.18 * k, -0.08, nz * 0.62 + t[2] * 0.18 * k], [0, 0.72, 0], SLOT.GATE, { seed: r() });
        else b.quad(k < 0 ? e : v3.add(e, v3.scale(t, -hw)), v3.scale(t, hw), [0, 0.72, 0], SLOT.GATE, { seed: r() }); }
      const bx = (hw0, y0b, y1b, out, slot) => b.box([Math.min(p[0] - t[0] * hw0, p[0] + t[0] * hw0) - Math.abs(nx) * 0.02, y0b, Math.min(p[2] - t[2] * hw0, p[2] + t[2] * hw0) - Math.abs(nz) * 0.02],
        [Math.max(p[0] - t[0] * hw0, p[0] + t[0] * hw0) + Math.abs(nx) * out, y1b, Math.max(p[2] - t[2] * hw0, p[2] + t[2] * hw0) + Math.abs(nz) * out], slot, { faces: 'tbnsew', seed: r() });
      bx(hw + 0.12, y - 0.12, y - 0.02, 0.12, SLOT.STAIRS); // stone sill
      bx(hw + 0.16, y + 0.74, y + 0.88, 0.08, SLOT.TIMBER); // timber head
      if (r() < 0.35) { bx(hw - 0.02, y - 0.34, y - 0.13, 0.26, SLOT.GATE); // a window box, overgrown
        for (let i = 0; i < 3; i++) b.blob([p[0] + t[0] * (i - 1) * 0.24 + nx * 0.2, y - 0.08, p[2] + t[2] * (i - 1) * 0.24 + nz * 0.2], 0.13 + 0.06 * r(), SLOT.FOLIAGE, { seedInt: 70 + i + Math.round(x * 31), scale: [1.2, 0.9, 1], jitter: 0.4 }); } };
    for (const q of wins) win(...q);
    // gables: plaster with a king post, a collar and two braces; the roof, a chimney with a cap and a pot
    const rise = d * (h.barn ? 0.85 : 0.78);
    for (const sx of [1, -1]) { const X = cx + sx * w, n = [sx, 0, 0];
      tri(b, [X, yT, cz + sx * d], [X, yT, cz - sx * d], [X, yT + rise, cz], n, SLOT.TOWER);
      strip(b, [X, yT, cz], [X, yT + rise - 0.08, cz], n, 0.13, SLOT.TIMBER, r());
      strip(b, [X, yT + rise * 0.45, cz - d * 0.55], [X, yT + rise * 0.45, cz + d * 0.55], n, 0.12, SLOT.TIMBER, r());
      for (const k of [-1, 1]) strip(b, [X, yT + 0.05, cz + k * d * 0.85], [X, yT + rise * 0.72, cz + k * 0.06], n, 0.11, SLOT.TIMBER, r(), 0.04); }
    const oe = 0.38, og = 0.32, k = (d + oe) / d;
    gable(b, [cx, cz], w + og, d + oe, yT - rise * (k - 1), rise * k, 0, SLOT.ROOF, h.kind === 'broken' ? [-w * 0.1, w * 0.62, 0.42] : null, b.count, { sag: 0.06 + 0.1 * r(), r, gaps: h.kind === 'broken' ? 0.08 : 0.025, trim: true, moss: 3 + Math.floor(4 * r()) });
    top = yT + rise;
    if (h.chimney) { const ccx = cx - w * 0.55, ccz = cz - d * 0.35, yc = yT + rise + 0.9;
      b.box([ccx - 0.32, yT, ccz - 0.3], [ccx + 0.32, yc, ccz + 0.3], SLOT.WALL, { faces: 'nsew', seed: r() });
      b.box([ccx - 0.38, yc, ccz - 0.36], [ccx + 0.38, yc + 0.1, ccz + 0.36], SLOT.STAIRS, { faces: 'tbnsew', seed: r() });
      b.cylinder([ccx + 0.1, 0, ccz], 0.1, yc + 0.1, yc + 0.36, 8, SLOT.PLINTH, { capTop: false });
      for (let y = yT + 0.15; y < yc - 0.1; y += 0.28) for (const [ax, az] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) // the chimney's courses
        strip(b, [ccx + ax * 0.32 - az * 0.3, y, ccz + az * 0.3 + ax * 0.3], [ccx + ax * 0.32 + az * 0.3, y, ccz + az * 0.3 - ax * 0.3], [ax, 0, az], 0.03, SLOT.FRIEZE, 0.3, 0.005);
      top = yc + 0.36; }
    if (h.ivy) { const F = faces[h.ivy.face], u0 = h.ivy.u * F.L; // ivy climbing from the foot of a wall
      for (let i = 0; i < 26; i++) { const y = yF + 0.1 + (yT - yF + 0.2) * Math.pow(r(), 0.8), spread = 0.3 + 0.9 * (1 - (y - yF) / (h.h + 0.3)), u = u0 + (r() - 0.5) * 2 * spread;
        if (u < 0.1 || u > F.L - 0.1) continue; b.blob(along(F.s, F.t, u, y, F.n, 0.08), 0.18 + 0.14 * r(), SLOT.FOLIAGE, { seedInt: 500 + i + Math.round(cx * 3), scale: [1, 1.1, 0.45], jitter: 0.4 }); } }
  } else {
    // a ruin: broken walls in short runs of uneven height (mortar cores faced with stones), a gap where the door was,
    // rubble and fallen beams inside and out
    const run = (F, gapAt) => { const n = Math.max(2, Math.round(F.L / 0.8));
      for (let i = 0; i < n; i++) { const s = i / n * F.L, e = (i + 1) / n * F.L; if (gapAt != null && Math.abs((s + e) / 2 - gapAt) < 0.7) continue;
        const ht = yW + (0.5 + 0.5 * r()) * (h.h - 0.35) * (0.35 + 0.65 * Math.abs(Math.sin(i * 1.7 + r()))), p0 = along(F.s, F.t, s, 0, F.n, 0), p1 = along(F.s, F.t, e, 0, F.n, 0), nx = Math.abs(F.n[0]), nz = Math.abs(F.n[2]);
        b.box([Math.min(p0[0], p1[0]) - nx * 0.25, yW, Math.min(p0[2], p1[2]) - nz * 0.25], [Math.max(p0[0], p1[0]) + nx * 0.25, ht, Math.max(p0[2], p1[2]) + nz * 0.25], SLOT.FRIEZE, { faces: 'tnsew', seed: r(), aoBottom: 0.6 });
        const G = { s: along(F.s, F.t, s, 0, F.n, 0.25), t: F.t, n: F.n, L: e - s, holes: [], top: () => ht - 0.02 }; stoneFace(b, r, G, courseList(yW, ht, r), false); } };
    const gd = (F) => (F.n[2] === sg && F.n[0] === 0 ? uOf(F, dx, dz) : null);
    for (const F of faces) run(F, gd(F));
    for (let i = 0; i < 9; i++) { const a = r() * 6.283, rr = (0.3 + 0.7 * r()) * (i < 5 ? 0.9 : 1.15), x = cx + Math.cos(a) * w * rr, z = cz + Math.sin(a) * d * rr;
      b.blob([x, yF + 0.05, z], 0.25 + 0.3 * r(), SLOT.ROCK, { seedInt: 900 + i + Math.round(cx * 7), scale: [1.2, 0.55, 1], jitter: 0.3, cullBelow: yF - 0.3 }); }
    for (let i = 0; i < 3; i++) { const st = b.count, L = 2 + 1.5 * r(); b.box([-L / 2, -0.09, -0.09], [L / 2, 0.09, 0.09], SLOT.TIMBER, { faces: 'tbnsew', seed: r() });
      const a = r() * 3.14, tilt = 0.25 * r(), px = cx + (r() - 0.5) * w, pz = cz + (r() - 0.5) * d; b.xform(st, (q) => { const y = q[1] + q[0] * tilt; return [px + q[0] * Math.cos(a) - q[2] * Math.sin(a), yF + 0.35 + y, pz + q[0] * Math.sin(a) + q[2] * Math.cos(a)]; }, (n) => [n[0] * Math.cos(a) - n[2] * Math.sin(a), n[1], n[0] * Math.sin(a) + n[2] * Math.cos(a)]); }
    top = yT;
  }
  b.rotY(s0, h.yaw, [cx, 0, cz]);
  return top;
}
function fence(b, H, a, c, r, circles, broken = 0) {
  const L = Math.hypot(c[0] - a[0], c[1] - a[1]), n = Math.max(1, Math.round(L / 2)), ux = (c[0] - a[0]) / L, uz = (c[1] - a[1]) / L;
  for (let i = 0; i <= n; i++) { if (r() < 0.12 + broken * 0.4) continue; const x = a[0] + ux * L * i / n, z = a[1] + uz * L * i / n, g = H(x, z), lean = (r() - 0.5) * (0.12 + broken * 0.8);
    const st = b.count; b.box([-0.06, -0.3, -0.06], [0.06, 1.05, 0.06], SLOT.TIMBER, { faces: 'tnsew', seed: r() });
    b.xform(st, (q) => [x + q[0] + q[1] * lean, g + q[1], z + q[2]], (v) => v); circles.push({ x, z, r: 0.1, h: 1.05 }); }
  for (let i = 0; i < n; i++) { if (r() < 0.2 + broken) { if (broken && r() < 0.6) { const x = a[0] + ux * L * (i + 0.5) / n, z = a[1] + uz * L * (i + 0.5) / n, st = b.count, l = L / n; // a fallen rail in the grass
        b.box([-l / 2, -0.04, -0.03], [l / 2, 0.04, 0.03], SLOT.TIMBER, { faces: 'tnsew', seed: r() }); const aa = Math.atan2(uz, ux) + (r() - 0.5) * 0.9, g = H(x, z) + 0.05;
        b.xform(st, (q) => [x + q[0] * Math.cos(aa) - q[2] * Math.sin(aa), g + q[1], z + q[0] * Math.sin(aa) + q[2] * Math.cos(aa)], (v) => [v[0] * Math.cos(aa) - v[2] * Math.sin(aa), v[1], v[0] * Math.sin(aa) + v[2] * Math.cos(aa)]); } continue; } // rails (some missing)
    const x0 = a[0] + ux * L * i / n, z0 = a[1] + uz * L * i / n, x1 = a[0] + ux * L * (i + 1) / n, z1 = a[1] + uz * L * (i + 1) / n, l = L / n;
    for (const y of [0.45, 0.85]) { if (r() < 0.15) continue; const st = b.count, g0 = H(x0, z0), g1 = H(x1, z1), sag = (r() - 0.5) * 0.1;
      b.box([0, -0.045, -0.03], [l, 0.045, 0.03], SLOT.TIMBER, { faces: 'tbnsew', seed: r() });
      b.xform(st, (q) => { const u = q[0] / l; return [x0 + ux * q[0] - uz * q[2], g0 + (g1 - g0) * u + y + q[1] + sag * Math.sin(Math.PI * u), z0 + uz * q[0] + ux * q[2]]; }, (v) => [ux * v[0] - uz * v[2], v[1], uz * v[0] + ux * v[2]]); } }
}
// a kitchen garden gone to seed: a low fence of posts and rails round it (a gap for the gate), raised beds of loose soil,
// what still grows in them (cabbages run wild), canes leaning every way
function garden(b, H, p, r, circles) {
  const o = rectOf(p.c[0], p.c[1], p.w, p.d, p.yaw, 0, 0), C = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => toWorld(o, i * p.w, j * p.d));
  for (let k = 0; k < 4; k++) { const A = C[k], B = C[(k + 1) % 4];
    if (k === 0) { const m = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], ux = (B[0] - A[0]), uz = (B[1] - A[1]), l = Math.hypot(ux, uz);
      fence(b, H, A, [m[0] - ux / l * 0.6, m[1] - uz / l * 0.6], r, circles, 0.1); fence(b, H, [m[0] + ux / l * 0.6, m[1] + uz / l * 0.6], B, r, circles, 0.1); } // the gate gap
    else fence(b, H, A, B, r, circles, 0.15); }
  const rows = Math.max(2, Math.floor(p.w * 2 / 0.9));
  for (let i = 0; i < rows; i++) { const lx = -p.w + 0.45 + i * (2 * p.w - 0.9) / Math.max(1, rows - 1), s = b.count, g = H(p.c[0], p.c[1]);
    b.box([lx - 0.28, g - 0.15, -p.d + 0.4], [lx + 0.28, g + 0.12 + 0.05 * r(), p.d - 0.4], SLOT.BRONZE, { faces: 'tnsew', seed: r(), aoBottom: 0.6 });
    for (let zz = -p.d + 0.6; zz < p.d - 0.5; zz += 0.42 + 0.2 * r()) { if (r() < 0.3) continue;
      if (r() < 0.75) b.blob([lx + (r() - 0.5) * 0.15, g + 0.2, zz], 0.13 + 0.09 * r(), SLOT.FOLIAGE, { seedInt: 800 + i * 37 + Math.round(zz * 11), scale: [1.1, 0.75, 1.1], jitter: 0.45 });
      else { const st = b.count, lean = (r() - 0.5) * 0.7, lz = (r() - 0.5) * 0.5; b.box([-0.015, 0, -0.015], [0.015, 0.9 + 0.4 * r(), 0.015], SLOT.TIMBER, { faces: 'nsew' }); // a cane
        b.xform(st, (q) => [lx + q[0] + q[1] * lean, g + q[1], zz + q[2] + q[1] * lz], (v) => v); } }
    b.xform(s, (q) => { const [x, z] = toWorld(o, q[0], q[2]); return [x, q[1] + (H(x, z) - g) * 0.6, z]; }, (v) => [v[0] * o.c + v[2] * o.s, v[1], -v[0] * o.s + v[2] * o.c]); }
}
