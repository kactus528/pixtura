// Arcade Campaign, stage 3: The Ravine. A volume map (src/terrain/), authored in code: a high, dry plateau of sandstone
// cut by one winding ravine, played from its head to a cave in the cliff of a basin at its foot.
//
//   descent     the ravine starts as a shallow cut in the plateau (the woods' overlook looked down into it) and sinks
//               while the plateau stays level, so the walls rise around you: 2 m at the start, about 12 m at the bend
//   ledges      two ledge paths are cut into the walls of the descent, from the plateau down to the floor: zombies are
//               seen up there first, then come down them (ordinary navigation: the ledges are walkable slopes)
//   bottleneck  the ravine pinches to a slot about 2.5 m wide with walls leaning in, in three tight bends
//   basin       the ravine opens on a wide rocky basin with a natural arch (the landmark; ammunition at its foot);
//               two more passages come down into it from the plateau, north-west and south
//   cave        the exit: a large cave mouth in the basin's south-west cliff
// The floor layer (src/terrain/floor.js) is seeded at the start; nothing walkable lies under anything else here except the
// cave, whose hill keeps its top (the cave is entered only at the stage's end).

// [x, floor y, z, half width]: the ravine from its head (north-east) to the basin
const DESCENT = [[37, 16.6, 45], [36, 15.9, 40], [31, 14.6, 33], [33.5, 13.0, 25], [28, 11.4, 17], [21, 9.8, 14.5], [15, 8.6, 12]];
const SLOT = [[15, 8.6, 12], [10.5, 7.9, 9.5], [8.5, 7.3, 4.5], [3.5, 6.8, 2.5], [0.5, 6.3, -2.5], [-4.5, 5.8, -4.5], [-8.5, 5.3, -8.5]];
const BASIN = [[-8.5, 5.3, -8.5], [-13, 4.8, -13], [-19.5, 4.5, -18.5], [-26, 4.4, -23.5], [-31, 4.6, -29]];

export const RAVINE = {
  trail: [[36.5, 44], [36, 40], [31, 33], [33.5, 25], [28, 17], [21, 14.5], [15, 12], [10.5, 9.5], [8.5, 4.5], [3.5, 2.5], [0.5, -2.5], [-4.5, -4.5], [-8.5, -8.5], [-13, -13], [-19.5, -18.5], [-26, -23.5], [-31, -29], [-35, -33.5]],
  basin: { c: [-19.5, -19], r: 12 },
  arch: { a: [-24.5, -12.5], b: [-13.5, -23.5] },
  ammo: [-17, -15.5], // in front of the arch, on the side you come from
  mouth: [-34.5, -33], // the cave mouth (the stage ends inside it)
  start: { x: 36.6, z: 44.2, yaw: 0.15 },
};

export function ravineDoc(seed = 31) {
  const width = (pts, w) => pts.map((p, i) => [p[0], p[1], p[2], typeof w === 'function' ? w(i, pts.length) : w]);
  const f = [];
  f.push({ id: 'descent', op: 'canyon', path: width(DESCENT, (i) => [2.4, 2.6, 2.9, 3.0, 3.1, 2.8, 2.4][i]), flare: 0.18, bands: 0.5, seed: 3 });
  f.push({ id: 'slot', op: 'canyon', path: width(SLOT, (i) => [2.4, 1.75, 1.6, 1.6, 1.55, 1.7, 2.2][i]), flare: -0.03, bands: 0.4, seed: 5 });
  f.push({ id: 'basin', op: 'canyon', path: width(BASIN, (i) => [2.2, 6, 11, 10, 6][i]), flare: 0.22, bands: 0.55, seed: 7 });
  // ledge paths: cut along the descent's walls, from the plateau down to the floor
  f.push({ id: 'ledgeW', op: 'canyon', path: [[22, 19, 31, 1.3], [26.5, 16.5, 30.5, 1.25], [27.5, 13.8, 26, 1.25], [27.2, 12.4, 21.5, 1.3]], flare: 0.1, bands: 0.35, seed: 11 });
  f.push({ id: 'ledgeE', op: 'canyon', path: [[42, 19, 27, 1.3], [38.5, 16.4, 23.5, 1.25], [34.5, 13.4, 19.5, 1.25], [30.5, 11.8, 18, 1.3]], flare: 0.1, bands: 0.35, seed: 13 });
  // more ways down into the basin
  f.push({ id: 'passNW', op: 'canyon', path: [[-44, 19, 10, 1.6], [-41, 16.5, 3, 1.6], [-37.5, 13, -2.5, 1.6], [-34.5, 9.5, -7, 1.7], [-32, 6.5, -11, 1.9], [-30, 4.5, -14.5, 2.4]], flare: 0.12, bands: 0.45, seed: 17 });
  f.push({ id: 'passS', op: 'canyon', path: [[-8, 19, -44, 1.6], [-10, 15, -38, 1.6], [-13.5, 9.5, -32.5, 1.8], [-16, 5, -28, 2.4]], flare: 0.12, bands: 0.45, seed: 19 });
  // the landmark: a natural arch over the basin floor
  f.push({ id: 'arch', op: 'arch', a: [RAVINE.arch.a[0], 4.3, RAVINE.arch.a[1]], b: [RAVINE.arch.b[0], 4.3, RAVINE.arch.b[1]], height: 8.5, thick: 2.4, seed: 23 });
  f.push({ id: 'ammoRock', op: 'blob', mode: 'add', c: [RAVINE.ammo[0], 3.95, RAVINE.ammo[1]], r: 0.75, seed: 29 });
  // the exit: a cave mouth in the south-west cliff, opening on a chamber
  f.push({ id: 'mouth', op: 'tunnel', path: [[-30, 7.6, -28], [-34.5, 7.5, -33], [-39, 7.5, -38.5]], radius: [3.4, 3.8], floor: 0.62, seed: 31 });
  f.push({ id: 'cave', op: 'cave', c: [-41.5, 8.6, -41.5], r: [5.5, 4.6, 5.5], floor: 0.6, seed: 37 });
  return {
    format: 'pixtura.map', version: 1, units: 'm', up: '+y', name: 'Stage 3: The Ravine',
    bounds: { min: [-48, -16, -48], max: [48, 32, 48] }, voxel: 0.5, chunk: 16,
    generator: { seed, params: { elevation: [16, 21], mountains: 0.15, ruggedness: 0.6, water: 0, erosion: 0.2, caves: 0, geology: 'layered', biome: 'arid' } },
    features: f,
    constraints: {
      locks: [], under: [{ min: [-48, -48], max: [-36, -36] }, { min: [-26, -25], max: [-12, -11] }], // the cave; under the arch
      paint: [
        { kind: 'clearing', p: [38, 46], r: 7, y: 17.4 }, // the head of the ravine: level rim where the woods end
        { kind: 'mountain', p: [-44, -44], r: 16, h: 6 }, // the cliff the cave goes into
        { kind: 'mountain', p: [6, 22], r: 18, h: 3 },
      ],
    },
    objects: [], materials: { default: 'terrain.auto' },
  };
}

// how far along the ravine's trail a point lies (metres from the start), and the point at s, offset sideways
const SEG = []; { let s = 0; for (let i = 0; i < RAVINE.trail.length - 1; i++) { const a = RAVINE.trail[i], b = RAVINE.trail[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); SEG.push([a, b, s, L]); s += L; } }
export const RAVINE_LEN = SEG.reduce((t, q) => t + q[3], 0);
export function ravineS(x, z) {
  let best = [0, 1e9];
  for (const [a, b, s0, L] of SEG) { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (L * L))), d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); if (d < best[1]) best = [s0 + L * t, d]; }
  return best;
}
export function ravineAt(s, off = 0) {
  for (const [a, b, s0, L] of SEG) if (s <= s0 + L || b === RAVINE.trail[RAVINE.trail.length - 1]) { const t = Math.max(0, Math.min(1, (s - s0) / L)), dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L; return [a[0] + (b[0] - a[0]) * t - dz * off, a[1] + (b[1] - a[1]) * t + dx * off]; }
  return RAVINE.trail[RAVINE.trail.length - 1].slice();
}
// spawn spots and checkpoints ([x, z, yaw])
RAVINE.spawns = {
  ledgeW: [22.5, 31], ledgeE: [41.5, 27], rimW: [19, 33.5], // up on the plateau at the heads of the two ledge paths
  slot1: [-4.5, -4.5], slot2: [-8.5, -9], slot3: [-12.5, -12.5], // ahead, beyond the slot's last bends
  nw1: [-36, -4.8], nw2: [-39.5, 0.5], s1: [-10.5, -37.5], s2: [-9, -41], basinW: [-30, -20.5], // the basin's other ways in
};
RAVINE.checkpoints = { start: [36.6, 44.2, 0.15], slot: [17, 13, 1.0], basin: [-9.5, -9.5, 0.75] };

// the scene: the Terrain Lab's build with this map (dry, sparse pines on the plateau, late sun)
export function ravineScene() {
  const doc = ravineDoc();
  const P = (x, z, yaw, pitch = 0.05, y = 30) => ({ pos: [x, y, z], yaw, pitch });
  const presets = { start: P(36.6, 44.2, 0.15, -0.12), descent: P(30.5, 25, 0.6, 0.02), slot: P(12.5, 11, 0.9, 0.08), basin: P(-9.5, -9.5, 0.75, 0.0), mouth: P(-27, -24, 0.7, 0.05), over: { pos: [20, 42, 28], yaw: 0.75, pitch: -0.55 } };
  return { doc, presets, path: RAVINE.trail, moist: 0.22, hour: 17.4, hazeBase: 2, stage: 'ravine', name: 'ravine', trees: true, slots: { CLIFF: 'sandstone', ROCK: 'ravineRock', GRASS: 'dryGrass', DIRT: 'ravineSoil' },
    biome: { mix: { ponderosa: 0.7, douglas: 0.3 }, density: 70, canopy: 0.2, age: 1.1, ageVar: 0.7 }, seed: 3031 };
}
