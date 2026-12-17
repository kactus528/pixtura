// The prototype map (brief step 4): ordinary generated terrain, a natural arch, a hillside cave whose chamber joins an
// interconnected tunnel network (one branch through the ridge to the east, one north), and a rock overhang.
// Feature positions are placed on the generated surface, then written into the map document as plain numbers.
import { TerrainMap } from './field.js';

export function protoDoc(seed = 7) {
  return {
    format: 'pixtura.map', version: 1, units: 'm', up: '+y', name: 'Terrain prototype',
    bounds: { min: [-48, -16, -48], max: [48, 32, 48] }, voxel: 0.5, chunk: 16,
    generator: { seed, params: { elevation: [0, 12], mountains: 0.4, ruggedness: 0.55, water: 0, erosion: 0.45, caves: 0.3, geology: 'layered', biome: 'temperate' } },
    features: [],
    constraints: {
      locks: [],
      paint: [
        { kind: 'mountain', p: [-12, -20], r: 20, h: 15 }, // the cave hill
        { kind: 'mountain', p: [14, -24], r: 15, h: 12 }, // the ridge the tunnel goes through
        { kind: 'clearing', p: [0, 16], r: 11, y: 3 }, // the start
        { kind: 'clearing', p: [24, 8], r: 9, y: 3.5 }, // the arch's level ground
      ],
      under: [{ min: [-20, -32], max: [33, -11] }, { min: [-4, -48], max: [6, -32] }], // the arcade walks the cave and tunnels here, not the hill over them (src/terrain/floor.js)
    },
    objects: [], materials: { default: 'terrain.auto' },
  };
}

// place features on the generated ground (deterministic: derived only from the generated height field)
export function placePrototype(doc) {
  const probe = new TerrainMap({ ...doc, features: [] }), g = (x, z) => probe.heightAt(x, z);
  const foot = g(-12, -3), floor = foot + 0.2;
  const ch = [-12, floor + 2.6, -20]; // chamber centre (floor 0.6*ry below)
  const f = [];
  f.push({ id: 'cave', op: 'cave', c: ch, r: [6, 4.2, 6.5], floor: 0.6, seed: 11 });
  f.push({ id: 'mouth', op: 'tunnel', path: [[-12, foot + 1.6, 0], [-12.5, floor + 1.5, -6], [-12, floor + 1.4, -14]], radius: [1.9, 2.3], floor: 0.55, seed: 3 });
  const j = [2, floor + 2.2, -27]; // the junction inside the ridge
  f.push({ id: 'east', op: 'tunnel', path: [[-8, floor + 1.4, -23], [-3, floor + 1.8, -26], j, [12, floor + 2.6, -28], [22, g(30, -30) + 1.6, -30], [31, g(31, -30) + 1.5, -30]], radius: [1.6, 2.1], floor: 0.55, seed: 5 });
  f.push({ id: 'north', op: 'tunnel', path: [j, [3, floor + 3, -34], [1, g(0, -42) + 1.5, -42], [0, g(0, -47) + 1.5, -47]], radius: [1.5, 1.9], floor: 0.55, seed: 9 });
  const ag = Math.min(g(19, 8), g(29, 8));
  f.push({ id: 'arch', op: 'arch', a: [17.5, ag, 8], b: [30.5, ag, 8], height: 9.5, thick: 2.6, seed: 21 });
  f.push({ id: 'overhang', op: 'blob', mode: 'add', c: [-27, g(-27, -10) + 3.6, -10], r: 3.4, seed: 4 });
  doc.features = f;
  const presets = {
    start: { pos: [0, g(0, 16) + 1.7, 16], yaw: 0, pitch: 0.02 },
    arch: { pos: [24, ag + 1.7, 20], yaw: 0, pitch: 0.16 },
    mouth: { pos: [-12, foot + 1.7, 6], yaw: 0, pitch: 0.05 },
    chamber: { pos: [-12, floor + 1.7, -15.5], yaw: 0, pitch: 0.08 },
    tunnel: { pos: [-2, floor + 1.8 + 1.7, -26], yaw: -Math.PI / 2 + 0.2, pitch: 0 },
    over: { pos: [10, 38, 34], yaw: 0.25, pitch: -0.62 },
  };
  return { doc, presets, chamber: ch, junction: j };
}
