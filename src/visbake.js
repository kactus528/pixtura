// "The forest has eyes", phase 1: tree-level visibility baked at scene generation, looked up at runtime.
//
// Bake: on a grid of sample points over the walkable map (every 2 m, at standing eye height), the forest is rendered in
// all six cube directions as tree ids, with the image's own leaf cut-outs and the LOD the runtime would draw from there.
// Each sample keeps, for every tree it saw, how many pixels of it were visible (the face resolution, 256 per 90 degrees,
// is about one art pixel at the reference 270 rows). Trees are static (no wind moves their geometry), so nothing
// assumes moving foliage blocks the view.
//
// Cells: a 2 m cell takes the maximum over the 4 x 4 samples around it (its own corners and the next ring), so the
// set holds for anywhere in the cell plus a metre and more of movement in any direction (head movement, stereo,
// the next cell before the switch). Each tree in a cell gets one of four tiers:
//   3 full detail, 2 one level coarser (at most ~160 art pixels seen), 1 the coarsest foliage masses and bark (16 or fewer),
//   0 culled. An aggressive set (bfOpt.visAgg) also takes trees less than 15 % exposed one level coarser.
// Runtime: one lookup per frame (the head's cell, with hysteresis at the borders); bfFrame walks that cell's list only.
import { m4 } from './math.js';

export const VIS = { face: 256, step: 2, ext: 44, eye: 1.65, t1: 16, t2: 160, frac: 0.15, ring: 1, hyst: 0.5 };
const ART = 2 / (270 / 1.11); // art pixel angle at the reference (rad): what the runtime's LOD and cut-outs use

export function visSig(bf, pop) { // scene identity: the trees a table belongs to
  let h = 2166136261 >>> 0; const n = Math.min(pop, bf.trees.length);
  const mix = (x) => { h = Math.imul(h ^ (Math.round(x * 1000) | 0), 16777619) >>> 0; };
  for (let i = 0; i < n; i++) { const t = bf.trees[i]; mix(t.pos[0]); mix(t.pos[1]); mix(t.pos[2]); mix(t.variant); mix(t.scale); mix(t.turn); mix(t.mirror ? 1 : 0); }
  return `${n}-${h.toString(16)}`;
}

const cubeViews = (pos, F) => {
  const proj = m4.perspective(Math.PI / 2, 1, 0.08, 400);
  const D = [[1, 0, 0, 0, 1, 0], [-1, 0, 0, 0, 1, 0], [0, 0, 1, 0, 1, 0], [0, 0, -1, 0, 1, 0], [0, 1, 0, 0, 0, -1], [0, -1, 0, 0, 0, 1]];
  return D.map(([x, y, z, ux, uy, uz], k) => {
    const view = m4.lookAt(pos, [pos[0] + x, pos[1] + y, pos[2] + z], [ux, uy, uz]), vpm = m4.mul(proj, view);
    return { view, proj, vpm, inv: m4.invert(vpm), cam: pos, vp: [k * F, 0, F, F], artPix: ART, pixAngle: ART, cellK: [1, 1] };
  });
};

export function installVis(Renderer) {
  const P = Renderer.prototype;

  // one sample: visible pixels per tree over the six directions (Map index -> px), or null when the point is inside a
  // trunk or a crown's own mesh (one tree fills most of the sphere: the cells around it rely on their other samples)
  P.visSample = function (S, pos) {
    const gl = this.gl, F = VIS.face, nT = Math.min(this.scene.bf.population, this.scene.bf.trees.length), BT = this.bfT;
    if (!this.visT) {
      const id = this.texture(6 * F, F, gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT, null, gl.NEAREST);
      const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, 6 * F, F);
      this.visT = { id, rb, fb: this.fbo([id], null, rb, true), px: new Uint32Array(6 * F * F * 4) };
    }
    const keep = { opt: S.bfOpt, lod: S.lodOrigin, lodRows: S.lodRows };
    S.bfOpt = { ...S.bfOpt, understory: false, imp: false, cull: true, spec: false, reference: false }; // trees and ground only (plants sway)
    S.lodOrigin = pos; S.lodRows = 0; this.bfLevelPrev = null; this.bfIds = true;
    const views = cubeViews(pos, F), head = { pos, R: [1, 0, 0], U: [0, 1, 0], F: [0, 0, -1] };
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.visT.fb); gl.viewport(0, 0, 6 * F, F);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.depthMask(true); gl.clearBufferuiv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS);
    const vp = this.prog.treeId.use();
    for (const v of views) {
      this.bfLevelPrev = null; this.bfFrame(S, [v], head); // each face draws only what its own frustum holds (same LOD: same point)
      vp.use(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.visT.fb); gl.enable(gl.DEPTH_TEST);
      gl.viewport(...v.vp);
      vp.tex('uAtlas', BT.atlas.t).tex('uGroundS', BT.ground.t).tex('uClip', BT.clip).tex('uImp', BT.imp.t).tex('uClu', BT.clu.t).set('uClipO', this.bfClipUniform()).set('uImpBake', 0);
      this.common(vp, S, v).set('uVP', v.vpm).set('uViewport', v.vp).set('uLeafCols', 256).set('uBakeTo', 0).set('uEarlyCut', 1)
        .set('uAlign', 0).set('uAlignSil', 0).set('uGravWorld', 1).set('uHead', pos).set('uHeadR', head.R).set('uHeadU', head.U).set('uHeadF', head.F).set('uDebug', 0).set('uProbe', 0);
      this.drawScene();
    }
    gl.disable(gl.DEPTH_TEST);
    const px = this.visT.px; gl.readPixels(0, 0, 6 * F, F, gl.RGBA_INTEGER, gl.UNSIGNED_INT, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    S.bfOpt = keep.opt; S.lodOrigin = keep.lod; S.lodRows = keep.lodRows; this.bfIds = false; this.bfLevelPrev = null; this.bfUploaded = null;
    const h = new Uint32Array(nT + 1); for (let i = 0; i < px.length; i += 4) { const v = px[i]; if (v <= nT) h[v]++; }
    const m = new Map(); let top = 0;
    for (let i = 1; i <= nT; i++) if (h[i]) { m.set(i - 1, h[i]); top = Math.max(top, h[i]); }
    return top > 0.5 * 6 * F * F ? null : m;
  };

  // the whole bake, a few samples per call (call until done); progress in this.visBakeState
  P.visBakeStep = function (S, budgetMs = 200) {
    const bf = this.scene.bf, H = this.scene.height;
    let B = this.visBakeState;
    if (!B) {
      const n = Math.round(2 * VIS.ext / VIS.step) + 1;
      B = this.visBakeState = { sig: visSig(bf, bf.population), n, x0: -VIS.ext, step: VIS.step, eye: VIS.eye, face: VIS.face, i: 0, samples: new Array(n * n), t0: performance.now(), ms: 0 };
    }
    const t0 = performance.now();
    while (B.i < B.n * B.n && performance.now() - t0 < budgetMs) {
      const ix = B.i % B.n, iz = Math.floor(B.i / B.n), x = B.x0 + ix * B.step, z = B.x0 + iz * B.step;
      B.samples[B.i] = this.visSample(S, [x, H(x, z) + B.eye, z]); B.i++;
    }
    B.ms += performance.now() - t0;
    if (B.i >= B.n * B.n && !B.done) { B.done = true; this.visSetBake(B); }
    return B;
  };

  // per-cell tiers from the samples; this.vis = { cells: [{ idx: Uint16Array, tier: Uint8Array }], ... }
  P.visSetBake = function (B, o = {}) {
    const bf = this.scene.bf, t1 = o.t1 ?? VIS.t1, t2 = o.t2 ?? VIS.t2, frac = o.frac ?? VIS.frac, ring = o.ring ?? VIS.ring, H = this.scene.height;
    const nc = B.n - 1, cells = new Array(nc * nc), F = B.face, pxSr = (Math.PI / 2 / F) ** 2; // solid angle of one bake pixel
    const nT = Math.min(bf.population, bf.trees.length), best = new Uint32Array(nT), seen = [];
    let entries = 0, culled = 0;
    for (let cz = 0; cz < nc; cz++) for (let cx = 0; cx < nc; cx++) {
      seen.length = 0; let miss = false, valid = 0;
      for (let dz = -ring; dz <= 1 + ring; dz++) for (let dx = -ring; dx <= 1 + ring; dx++) {
        const sx = cx + dx, sz = cz + dz; if (sx < 0 || sz < 0 || sx >= B.n || sz >= B.n) continue;
        const m = B.samples[sz * B.n + sx]; if (m === undefined) miss = true; if (!m) continue; valid++;
        for (const [i, p] of m) { if (!best[i]) seen.push(i); if (p > best[i]) best[i] = p; }
      }
      if (miss || !valid) { for (const i of seen) best[i] = 0; cells[cz * nc + cx] = null; continue; } // not (fully) baked: drawn as before
      // exposure against the tree's whole crown from the cell centre: mostly hidden trees go one level coarser
      const x = B.x0 + (cx + 0.5) * B.step, z = B.x0 + (cz + 0.5) * B.step, y = H(x, z) + B.eye;
      const idx = new Uint16Array(seen.length), tier = new Uint8Array(seen.length);
      seen.sort((a, b) => a - b);
      seen.forEach((i, k) => {
        const t = bf.trees[i], pr = bf.protos[t.variant], s = t.scale || 1, r = Math.max(pr.radius, pr.height * 0.5) * s;
        const d = Math.max(Math.hypot(t.pos[0] - x, t.pos[1] + pr.height * 0.5 * s - y, t.pos[2] - z), r * 1.05);
        const full = Math.PI * (r / d) ** 2 / pxSr, p = best[i];
        idx[k] = i; const safe = p <= t1 ? 1 : p <= t2 ? 2 : 3; tier[k] = safe | (safe === 3 && p < frac * full ? 2 : safe) << 2; best[i] = 0; // bits 0-1 safe, 2-3 aggressive
      });
      entries += seen.length; culled += nT - seen.length;
      cells[cz * nc + cx] = { idx, tier };
    }
    this.vis = { sig: B.sig, n: nc, x0: B.x0, step: B.step, cells, nT, cur: -1, stats: { cells: nc * nc, meanTrees: entries / Math.max(1, cells.filter(Boolean).length), meanCulled: culled / Math.max(1, cells.filter(Boolean).length), baked: cells.filter(Boolean).length, bakeMs: B.ms, samples: B.n * B.n, bad: B.samples.filter((s) => !s).length } };
    return this.vis;
  };

  // the head's cell, kept until the head is more than VIS.hyst m past its border (both eyes share it)
  P.visCell = function (pos) {
    const V = this.vis; if (!V) return null;
    const fx = (pos[0] - V.x0) / V.step, fz = (pos[2] - V.x0) / V.step;
    if (V.cur >= 0 && V.cells[V.cur]) { const cx = V.cur % V.n, cz = Math.floor(V.cur / V.n), m = VIS.hyst / V.step;
      if (fx >= cx - m && fx <= cx + 1 + m && fz >= cz - m && fz <= cz + 1 + m) return V.cells[V.cur]; }
    const cx = Math.floor(fx), cz = Math.floor(fz);
    if (cx < 0 || cz < 0 || cx >= V.n || cz >= V.n) { V.cur = -1; return null; } // off the baked area: everything, as before
    V.cur = cz * V.n + cx; V.switches = (V.switches || 0) + 1; return V.cells[V.cur];
  };

  // compact file: header JSON line, then per sample a count and (u16 tree, u16 px) pairs; px clipped to 65535
  P.visEncode = function (B) {
    let total = 0; for (const s of B.samples) total += s ? s.size : 0;
    const head = new TextEncoder().encode(JSON.stringify({ v: 1, sig: B.sig, n: B.n, x0: B.x0, step: B.step, eye: B.eye, face: B.face, ms: Math.round(B.ms) }) + '\n');
    const body = new Uint16Array(B.samples.length + total * 2); let k = 0;
    for (const s of B.samples) { if (!s) { body[k++] = 0xffff; continue; } body[k++] = s.size; for (const [i, p] of s) { body[k++] = i; body[k++] = Math.min(p, 65535); } }
    const out = new Uint8Array(head.length + (head.length & 1) + body.byteLength); out.set(head); out.set(new Uint8Array(body.buffer), head.length + (head.length & 1));
    return out;
  };
  P.visDecode = function (buf) {
    const u8 = new Uint8Array(buf), nl = u8.indexOf(10), H = JSON.parse(new TextDecoder().decode(u8.subarray(0, nl)));
    const off = nl + 1 + ((nl + 1) & 1), body = new Uint16Array(u8.buffer.slice(u8.byteOffset + off, u8.byteOffset + u8.length));
    const samples = new Array(H.n * H.n); let k = 0;
    for (let s = 0; s < samples.length; s++) { const c = body[k++]; if (c === 0xffff) { samples[s] = null; continue; } const m = new Map(); for (let j = 0; j < c; j++) { m.set(body[k], body[k + 1]); k += 2; } samples[s] = m; }
    return { ...H, samples, done: true };
  };
}
