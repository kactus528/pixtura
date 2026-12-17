// The Deep Woods: the map of the Arcade Campaign's second stage, composed on the Battlefield's grammar like the village
// (the same height field, ground bake, tree stand, understory and lighting as the Forest Walk). Golden evening light.
//
//   layout   x east, z south. The stage starts on a rise in the south-east and a narrow trail winds down west into the
//            densest woods on the map, bends south-west and comes out into a clearing (an old oak, a hunters' cold fire,
//            a crate). From the clearing it climbs east and north in tight bends between boulders and fallen trunks to
//            an overlook on the rim of a rocky ravine that cuts across the north edge of the map (the next stage).
//   ground   rawHeight's 'woods' terrain (woodsHeight below): the rise, the valley floor, the climb toward the rim and the
//            ravine itself (sand and gravel at the bottom, strata cliffs for walls: the terrain shader's own classes).
//   props    boulders, logs, stumps, the fire ring and crates (village.js buildProps): circles and boxes for collision.
//            Along the ravine's rim a guard of boulders joined by invisible capsules keeps you out of the drop.
//   spawns   named hidden points the campaign script uses (src/zombie/campaign.js); tools/arcade/woods_t.js checks them.
import { rng, vnoise, smooth } from './math.js';
import { buildProps } from './village.js';

const ascent = [[-16.5, -14.5], [-10.5, -12.5], [-4.5, -12.8], [1.2, -15.8], [-1.2, -20.6], [4.4, -23.6], [10.2, -22.4], [14.6, -26.2], [16.6, -30.6]];
export const WOODS = {
  // one trail from the start to the overlook (arc length along it = the beats' progress); the clearing sits on it
  trail: [[36, 41.5], [31, 37.8], [25.5, 38.6], [19.5, 35], [13.5, 36.6], [7.5, 33.2], [1.5, 31.2], [-4.5, 29.6], [-10, 27], [-15.5, 28.4], [-20.5, 25.4],
    [-25.2, 20.4], [-28.8, 14], [-29.8, 7.5], [-27.8, 1.4], [-24.6, -3.6], [-21.5, -9.5], ...ascent],
  clearing: { c: [-22, -10], r: 9 },
  oak: [-27.2, -13.8], // the clearing's old oak (the layout's first tree: it stands at every population)
  overlook: [16.6, -31.4],
  start: { x: 35.6, z: 41.2, yaw: 1.0 },
  props: [
    // beat 1: the way down, under the first trees
    { k: 'rock', c: [27.8, 41.6], r: 1.1, sy: 0.7 }, { k: 'rock', c: [22.4, 32.4], r: 0.7 }, { k: 'log', a: [16.5, 39.6], b: [21.6, 41.4], r: 0.3 },
    { k: 'stump', c: [10.6, 30.4], r: 0.38, h: 0.6 }, { k: 'rock', c: [4.4, 36.4], r: 0.9, sy: 0.8 },
    // beat 2: the valley floor (a hunter's crate left by the trail)
    { k: 'crate', c: [-12.0, 26.0], s: [0.34, 0.3, 0.34], yaw: 0.2, ammo: true },
    { k: 'log', a: [-7.6, 33.2], b: [-2.6, 35.6], r: 0.34 }, { k: 'rock', c: [-13.4, 22.6], r: 0.8 }, { k: 'stump', c: [-17.6, 31.6], r: 0.42, h: 0.45 },
    // beat 3: the long bend south-west
    { k: 'rock', c: [-33.2, 17.2], r: 1.2, sy: 0.8 }, { k: 'log', a: [-25.6, 9.2], b: [-24.0, 15.0], r: 0.3 }, { k: 'rock', c: [-33.8, 4.4], r: 0.8 },
    // beat 4: the clearing (a hunters' camp: the fire, a log to sit on, a crate of ammunition). Crates stand on the corners
    // of the 2 m navigation cells: a box over a cell's centre closes the cell to the zombies (src/zombie/world.js navGrid)
    { k: 'firering', c: [-21, -11.4] }, { k: 'log', a: [-23.6, -9.2], b: [-21.6, -8.4], r: 0.24 },
    { k: 'crate', c: [-20.0, -8.0], s: [0.4, 0.36, 0.4], yaw: 0.35, ammo: true }, { k: 'crate', c: [-18.0, -10.0], s: [0.3, 0.26, 0.3], yaw: -0.4 },
    { k: 'rock', c: [-30.4, -6.4], r: 1.0, sy: 0.7 }, { k: 'stump', c: [-14.4, -4.6], r: 0.36 },
    // beat 6: the climb, its bends closed by boulders and trunks (they hide what waits round them)
    { k: 'rock', c: [3.2, -13.4], r: 1.3, sy: 0.85 }, { k: 'rock', c: [4.4, -15.6], r: 0.8 },
    { k: 'rock', c: [-4.4, -20.0], r: 1.25, sy: 0.9 }, { k: 'log', a: [-6.6, -17.4], b: [-3.4, -15.8], r: 0.32 },
    { k: 'rock', c: [7.0, -26.4], r: 1.1, sy: 0.8 }, { k: 'rock', c: [11.8, -19.6], r: 1.35, sy: 0.85 }, { k: 'log', a: [6.6, -19.8], b: [9.0, -18.6], r: 0.34 },
    { k: 'crate', c: [10.0, -24.0], s: [0.34, 0.3, 0.34], yaw: 0.6, ammo: true }, { k: 'crate', c: [-12.0, -10.0], s: [0.36, 0.32, 0.36], yaw: -0.3, ammo: true }, // at the foot of the climb, and half way up
    { k: 'rock', c: [18.6, -26.4], r: 1.2, sy: 0.9 }, { k: 'rock', c: [12.4, -28.6], r: 0.9 },
  ],
  // where the campaign's zombies come from (each out of sight of the cue that releases it; woods_t.js checks)
  spawns: {
    flankS: [-2.6, 37.9], flankN: [-12.6, 19.8], // beat 2: either side of the trail, in the understory
    ahead: [-35.4, 9.6], // beat 3: one waiting farther on, behind the big boulder by the bend
    ringW: [-41, -10.5], ringN: [-38.5, -1], ringSW: [-29, -21], ringE: [-4.5, -8.5], ringSE: [-8.5, -24.5], ringS: [-15, -27], // beat 5: deep in the tree line
    bend1: [3.5, -7.5], bend2: [-7.5, -24], bend3: [14.5, -18.5], bend4: [20.5, -26], // beat 6: round the bends, behind rocks and trunks
  },
  checkpoints: { start: [35.6, 41.2, 1.0], valley: [7.5, 33.2, 1.25], clearing: [-24.6, -3.6, -0.41], climb: [-10.5, -12.5, -1.6] },
};

// ---- the trail as a curve: arc length and points along it
const SEG = []; let LEN = 0;
for (let i = 0; i + 1 < WOODS.trail.length; i++) { const a = WOODS.trail[i], b = WOODS.trail[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]); SEG.push({ a, b, l, s: LEN }); LEN += l; }
export const TRAIL_LEN = LEN;
export function trailS(x, z) { // arc length of the nearest point on the trail, and the distance to it
  let best = 1e9, s = 0;
  for (const g of SEG) { const dx = g.b[0] - g.a[0], dz = g.b[1] - g.a[1], t = Math.max(0, Math.min(1, ((x - g.a[0]) * dx + (z - g.a[1]) * dz) / (g.l * g.l))), d = Math.hypot(x - g.a[0] - dx * t, z - g.a[1] - dz * t);
    if (d < best) { best = d; s = g.s + g.l * t; } }
  return [s, best];
}
export function trailAt(s, off = 0) { // the point at arc length s, moved off to the right of the way forward by off
  s = Math.max(0, Math.min(LEN - 1e-3, s)); const g = SEG.find((q) => s <= q.s + q.l) || SEG[SEG.length - 1], t = (s - g.s) / g.l;
  const ux = (g.b[0] - g.a[0]) / g.l, uz = (g.b[1] - g.a[1]) / g.l;
  return [g.a[0] + (g.b[0] - g.a[0]) * t - uz * off, g.a[1] + (g.b[1] - g.a[1]) * t + ux * off];
}

// ---- the ground (battlefield.js rawHeight, terrain 'woods'); stays within the shader's -4..28 m height range
export const ravineC = (x) => -40.2 + 1.6 * Math.sin(x / 9 + 1) + 1.0 * Math.sin(x / 4.3 + 2);
const floorW = (x) => 2.5 + 1.2 * vnoise(x / 6 + 0.4, 3.1), wallS = (x) => 3.3 + 1.0 * vnoise(x / 5 + 1.3, 7.2), wallN = (x) => 2.6 + 0.8 * vnoise(x / 5 + 4.4, 11.3);
export const rimZ = (x) => ravineC(x) + floorW(x) + wallS(x); // the south rim's edge
function land(x, z) { // the woods without the ravine
  let h = 1.5 + 1.5 * vnoise(x / 23 + 5.3, z / 23 + 1.7) + 0.8 * vnoise(x / 9.5 + 2.1, z / 9.5 + 8.4) + 0.22 * vnoise(x / 3.3, z / 3.3);
  h += 5.4 * smooth(22, 44, z) * smooth(2, 38, x); // the rise in the south-east where the stage begins
  h += smooth(-12.5, -33, z) * (3.0 + 4.8 * smooth(-36, 22, x)); // the climb toward the rim, higher in the east
  h += 0.6 * Math.exp(-((x - WOODS.overlook[0]) ** 2 + (z - WOODS.overlook[1] + 0.6) ** 2) / 14); // the overlook's knoll
  return h;
}
// a wall's profile across its width (t 0 at the floor, 1 at the rim): steep, with a broken ledge part way up
const prof = (t) => 0.55 * smooth(0, 0.42, t) + 0.45 * smooth(0.6, 1, t);
export function woodsHeight(x, z) {
  const zc = ravineC(x), wf = floorW(x), hf = 0.1 + 0.26 * vnoise(x / 2.5, z / 2.5); // a bed of sand and gravel
  if (z >= zc) { const d = z - zc - wf, ws = wallS(x), out = land(x, z); if (d >= ws) return out;
    if (d <= 0) return hf; const t = Math.min(1, Math.max(0, d / ws + 0.1 * (vnoise(x / 1.7, z / 1.7) - 0.5))); return hf + (out - hf) * prof(t); }
  const d = zc - z - wf, wn = wallN(x), top = 12.6 + 2.6 * vnoise(x / 8 + 2, 4.4) + 0.25 * Math.max(0, zc - wf - wn - z); // the far side stands higher
  if (d <= 0) return hf; const t = Math.min(1, Math.max(0, d / wn + 0.1 * (vnoise(x / 1.7, z / 1.7) - 0.5))); return hf + (top - hf) * prof(t);
}

// ---- trees: thick along the first half, thinner on the climb; none in the ravine, on its walls or by the props
export function woodsTreeK(x, z) {
  const zc = ravineC(x);
  if (z < zc + floorW(x) + wallS(x) + 1.6 && z > zc - floorW(x) - wallN(x) - 1.2) return 0;
  for (const p of WOODS.props) { const c = p.c || p.a; if (Math.hypot(x - c[0], z - c[1]) < (p.r || 0.5) + 1.1) return 0; }
  if (Math.hypot(x - WOODS.overlook[0], z - WOODS.overlook[1]) < 5.5) return 0; // the overlook stays open to the view
  return z > -12 ? 1 : 0.8;
}

// ---- the build: props into the battlefield's static Builder, and the rim's guard
export function buildWoods(b, H) {
  const r = rng(2207), rects = [], circles = [], caps = [];
  const props = [...WOODS.props];
  // the ravine: boulders on its floor and along both rims
  const rr = rng(77);
  for (let x = -44; x <= 44; x += 5.5 + 3 * rr()) { const zc = ravineC(x), w = floorW(x); props.push({ k: 'rock', c: [x, zc + (rr() - 0.5) * w * 1.4], r: 0.5 + 0.7 * rr(), sy: 0.7, moss: false }); }
  // the south rim's guard: boulders every few metres, with logs fallen between some, joined by capsules you cannot pass
  const guard = [];
  for (let x = -45.5; x <= 45.5; x += 3.2 + 1.6 * rr()) guard.push([x, rimZ(x) + 1.0 + 0.4 * rr()]);
  guard.forEach((g, i) => { const near = Math.abs(g[0] - WOODS.overlook[0]) < 6; if (i % 2 === 0 || near) props.push({ k: 'rock', c: g, r: near ? 0.55 + 0.2 * rr() : 0.6 + 0.5 * rr(), sy: 0.8 }); });
  for (let i = 0; i + 1 < guard.length; i++) { const a = guard[i], c = guard[i + 1];
    if (i % 3 === 1 && Math.abs(a[0] - WOODS.overlook[0]) > 8) props.push({ k: 'log', a: [a[0] + 0.3, a[1] + 0.2], b: [c[0] - 0.3, c[1] + 0.1], r: 0.28 });
    caps.push({ ax: a[0], az: a[1], bx: c[0], bz: c[1], r: 0.35, top: 50 }); }
  buildProps(b, H, props, r, rects, circles);
  return { rects, circles, caps };
}
