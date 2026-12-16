// Node test of the volume core: generation, seams (watertight across chunks), winding, collision paths, local edit.
import { TerrainMap, CH } from '../../src/terrain/field.js';
import { meshChunk } from '../../src/terrain/mesh.js';
import { protoDoc, placePrototype } from '../../src/terrain/protomap.js';
import { FLOATS } from '../../src/scene.js';
const t0 = performance.now();
const { doc, presets, chamber, junction } = placePrototype(protoDoc(7));
const map = new TerrainMap(doc);
const t1 = performance.now(); const u = map.update(); const t2 = performance.now();
const meshes = new Map(); let tris = 0, mt = 0, verts = 0;
const meshAll = (keys) => { const s = performance.now(); for (const K of keys) { const [x, y, z] = K.split(',').map(Number); const m = meshChunk(map, x, y, z, { keepQuads: true }); meshes.set(K, m); } map.dirtyM.clear(); return performance.now() - s; };
mt = meshAll([...map.dirtyM]);
for (const m of meshes.values()) { tris += m.tris; verts += m.verts; }
console.log(`indexed: ${verts} shared vertices for ${tris} triangles = ${((verts * 84 + tris * 12) / 1048576).toFixed(1)} MB (non-indexed would be ${(tris * 3 * 84 / 1048576).toFixed(1)} MB)`);
console.log(`generate ${map.stats.genMs.toFixed(0)} ms, construct ${(t1 - t0).toFixed(0)} ms, evaluate ${u.evaluated} chunks ${(t2 - t1).toFixed(0)} ms (${map.stats.evals} samples), mesh ${u.remesh} chunks ${mt.toFixed(0)} ms, ${tris} tris`);
const mem = map.memory(); console.log(`chunks: ${mem.dense} dense, ${mem.uniform} uniform, ${(mem.bytes / 1024).toFixed(0)} KB samples; nonempty meshes ${[...meshes.values()].filter((m) => m.verts).length}`);
// seams + winding: weld positions globally, count edge uses; check triangle normal vs vertex normal
const key = (x, y, z) => `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
const edges = new Map(); let flipped = 0, total = 0;
for (const m of meshes.values()) { const d = m.data, I = m.idx; for (let t = 0; t < I.length; t += 3) {
  const p = [0, 1, 2].map((k) => [d[I[t + k] * FLOATS], d[I[t + k] * FLOATS + 1], d[I[t + k] * FLOATS + 2]]);
  const e1 = p[1].map((v, i) => v - p[0][i]), e2 = p[2].map((v, i) => v - p[0][i]);
  const c = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const n = [0, 1, 2].map((k) => d[I[t] * FLOATS + 3 + k]);
  if (Math.hypot(...c) > 1e-9) { total++; if (c[0] * n[0] + c[1] * n[1] + c[2] * n[2] < 0) flipped++; }
  const ks = p.map((q) => key(...q));
  for (let k = 0; k < 3; k++) { const a = ks[k], b = ks[(k + 1) % 3], e = a < b ? a + '|' + b : b + '|' + a; edges.set(e, (edges.get(e) || 0) + 1); }
} }
let open = 0, openInner = 0, over = 0;
for (const [e, c] of edges) { if (c === 1) { open++; const pts = e.split('|').map((s) => s.split(',').map((v) => v / 1000)); if (pts.every((p) => Math.abs(p[0]) < 47.4 && Math.abs(p[2]) < 47.4)) openInner++; } if (c > 2) over++; }
console.log(`winding: ${flipped}/${total} triangles face against the field normal`);
console.log(`seams: ${edges.size} edges, open ${open} (inside the world border: ${openInner}), over-shared ${over}`);
// collision: ground under the arch, in the chamber, in tunnels, and the arch top above the walker
const P = (n) => presets[n].pos;
for (const n of ['start', 'arch', 'mouth', 'chamber', 'tunnel']) { const p = P(n), g = ['chamber', 'tunnel'].includes(n) ? map.ground(p[0], p[1] - 1.2, p[2], 0.6, 4) : map.ground(p[0], 40, p[2], 0, 60); console.log(`ground at ${n}: ${g == null ? 'none' : g.toFixed(2)}, head clearance ${g == null ? '-' : map.d(p[0], g + 1.7, p[2]).toFixed(2)} m`); }
// walk the cave: from the mouth to the chamber, then along the east tunnel, checking ground continuity and headroom
function walk(pts, label) {
  let feet = [...pts[0]]; feet[1] = map.ground(feet[0], feet[1] + 0.5, feet[2]); let minHead = 99, maxStep = 0, fails = 0, steps = 0;
  for (let s = 1; s < pts.length; s++) { const a = pts[s - 1], b = pts[s], L = Math.hypot(b[0] - a[0], b[2] - a[2]);
    for (let t = 0; t < L; t += 0.25) { const x = a[0] + (b[0] - a[0]) * t / L, z = a[2] + (b[2] - a[2]) * t / L; const g = map.ground(x, feet[1], z);
      steps++; if (g == null) { fails++; continue; } maxStep = Math.max(maxStep, Math.abs(g - feet[1])); feet = [x, g, z]; minHead = Math.min(minHead, map.d(x, g + 1.7, z)); } }
  console.log(`walk ${label}: ${steps} steps, ${fails} without ground, largest step ${maxStep.toFixed(2)} m, least head clearance ${minHead.toFixed(2)} m, ends at y ${feet[1].toFixed(2)}`);
}
const f = Object.fromEntries(doc.features.map((q) => [q.id, q]));
walk([[-12, f.mouth.path[0][1], 3], ...f.mouth.path.slice(1), [-12, chamber[1], -20], [-8, f.east.path[0][1], -23], ...f.east.path.slice(1, 5)], 'mouth -> chamber -> east exit');
walk([junction, ...f.north.path.slice(1, 3)], 'junction -> north exit');
// localized edit: carve a sphere in the hillside, re-evaluate and re-mesh only what changed
const e0 = performance.now(); map.addFeature({ id: 'test', op: 'blob', mode: 'sub', c: [-20, map.heightAt(-20, -10), -10], r: 2.5, seed: 2 });
const ue = map.update(); const me = meshAll([...map.dirtyM]); console.log(`edit (carve r 2.5 m): ${ue.evaluated} chunks re-evaluated, ${ue.remesh} re-meshed, ${(performance.now() - e0).toFixed(1)} ms total (mesh ${me.toFixed(1)} ms) of ${map.nc[0] * map.nc[1] * map.nc[2]} chunks`);
const s0 = performance.now(); const n = map.sculptBox([-4, 0, 10], [4, 10, 22], (x, y, z, d) => { const r = Math.hypot(x, z - 16); return r < 3 ? d + 0.4 * (1 - r / 3) : undefined; });
const us = map.update(); meshAll([...map.dirtyM]); console.log(`sculpt (raise r 3 m): ${n} samples, ${us.evaluated} chunks re-evaluated, ${us.remesh} re-meshed, ${(performance.now() - s0).toFixed(1)} ms`);
const js = JSON.stringify(map.toJSON()); console.log(`saved map: ${(js.length / 1024).toFixed(1)} KB (${doc.features.length} features, ${Object.keys(map.toJSON().sculpt.chunks).length} sculpt chunks)`);
// reload determinism
const m2 = new TerrainMap(JSON.parse(js)); m2.update(); let diff = 0; for (const [k, c] of map.chunks) { const o = m2.chunks.get(k); if (!o) { diff++; continue; } if (!!c.q !== !!o.q) { diff++; continue; } if (c.q) { for (let i = 0; i < c.q.length; i++) if (c.q[i] !== o.q[i]) { diff++; break; } } else if (c.u !== o.u) diff++; }
console.log(`reload: ${diff} chunks differ`);
