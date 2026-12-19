// Battlefield Lab renderer additions (Phase 1). Installed onto Renderer so renderer.js stays as it was for every
// other scene: instanced trees (bark per tree, leaf cards per tree x card), CPU frustum culling shared by both eyes,
// three geometry tiers by distance, and the direct-mode bake: one shared prototype atlas + a static ground mip chain
// + two camera-centred fine ground layers refreshed in strips as the viewer moves.
import * as SH from './shaders.js';
import { m4, v3 } from './math.js';
import { FLOATS } from './scene.js';
import { BF, understoryFor } from './battlefield.js';
import { UG } from './understory.js';
import { WIND_DIR } from './ecology.js';
import { installVis, visSig } from './visbake.js';
import { buildVector, VEC } from './vecimp.js';
import { BF_INK_FS } from './sumie.js';
import { installInkBlots } from './inkblots.js';

// programs that draw scene geometry get a battlefield twin linked with the instancing vertex shader
const BF_FS = { depth: SH.DEPTH_FS, gpass: SH.GPASS_FS, forward: SH.FORWARD_FS, conv: SH.CONV_FS, direct: SH.BF_DIRECT_FS, sbake: SH.SBAKE_FS, ink: BF_INK_FS };
const IDENT = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const GROUND_N = 1536; // static ground chain: 16 texels/m over the 96 m map at mip 0 (art level 0), 4 mips (levels 0..3)
const NOCLIP = [1 << 29, 1 << 29, 1 << 29, 1 << 29];

export function installBattlefield(Renderer, Prog, PROGS) {
  const P = Renderer.prototype;
  installVis(Renderer);
  installInkBlots(Renderer, Prog);

  P.bfProgs = function () {
    if (this.progBF) return this.progBF;
    const gl = this.gl, cache = {};
    this.progBF = new Proxy(this.progBase, {
      get: (t, k) => {
        if (k === 'directMV') { // multiview experiment: the current build's direct shaders, both eyes at once
          if (!cache[k]) { cache[k] = new Prog(gl, SH.BF_VS_MV, SH.BF_DIRECT_FS_MV, 'battlefield direct multiview'); cache[k].cellPass = true; }
          return cache[k];
        }
        if (k === 'swMV') { // Space Warp experiment: motion vectors + depth, both eyes
          if (!cache[k]) { cache[k] = new Prog(gl, SH.BF_VS_SW, SH.BF_SW_FS, 'battlefield space warp'); cache[k].cellPass = true; }
          return cache[k];
        }
        if (k === 'cellVisMV') {
          if (!cache[k]) { cache[k] = new Prog(gl, SH.BF_VS_CELL_MV, SH.BF_CELL_VIS_FS_MV, 'battlefield multiview visibility'); cache[k].cellPass = true; }
          return cache[k];
        }
        if (k === 'treeId') {
          if (!cache[k]) { cache[k] = new Prog(gl, SH.BF_VS_TID, SH.BF_CELL_VIS_FS, 'battlefield tree id'); cache[k].cellPass = true; }
          return cache[k];
        }
        if (k === 'cellVis' || k === 'cellShade') { // per-art-cell shading experiment: id-writing vertex shader
          if (!cache[k]) { cache[k] = new Prog(gl, SH.BF_VS_CELL, k === 'cellVis' ? SH.BF_CELL_VIS_FS : SH.BF_CELL_SHADE_FS, 'battlefield ' + k); cache[k].cellPass = true; }
          return cache[k];
        }
        if (k === 'directSpec') { // fix 4: one direct program per forest pass (0 ground .. 5 understory), compiled on first use;
          // samplers keep the general program's texture units, so the textures it bound stay valid across the switch
          if (!cache[k]) { const base = this.progBF.direct; cache[k] = [0, 1, 2, 3, 4, 5].map((n) => {
            const s = SH.bfSpec(n), pr = new Prog(gl, s.vs, s.fs, 'battlefield direct pass ' + n); pr.seen = 0;
            for (const nm of Object.keys(pr.units)) pr.units[nm] = base.units[nm];
            return pr; }); }
          return cache[k];
        }
        if (!(k in BF_FS)) return t[k];
        if (!cache[k]) cache[k] = new Prog(gl, SH.BF_VS, BF_FS[k], 'battlefield ' + k);
        return cache[k];
      },
    });
    return this.progBF;
  };

  P.bfSetup = function (scene) {
    const gl = this.gl;
    if (this.bfR) {
      const R = this.bfR;
      [R.barkBuf, R.atlBuf, R.instBuf, R.gndBuf, R.qIdx].forEach((b) => b && gl.deleteBuffer(b));
      [R.barkVao, R.leafVao].forEach((v) => gl.deleteVertexArray(v));
      if (R.barkI) { R.barkI.bufs.forEach((b) => gl.deleteBuffer(b)); gl.deleteVertexArray(R.barkI.vao); }
      [R.cards, R.hm, R.idx, R.cluRec, R.hulls].forEach((t) => t && gl.deleteTexture(t));
      if (R.ug) { const U = R.ug; gl.deleteBuffer(U.buf); gl.deleteVertexArray(U.vao); [U.cards, U.under, U.dummy, ...Object.values(U.eco)].forEach((t) => t && gl.deleteTexture(t)); }
      this.bfR = null;
    }
    this.bfK = null; this.bfClipO = null; this.bfUploaded = null; this.bfAllKey = null;
    if (this.bfT) { // the atlas, impostor and cluster sizes depend on the scene's prototype set: rebuild them per scene
      const T = this.bfT; this.bfFreeScratch();
      for (const A of [T.atlas, T.ground, T.imp, T.clu, ...(this.vimpT ? [this.vimpT] : [])]) { A.fbs.forEach((f) => gl.deleteFramebuffer(f)); gl.deleteTexture(A.t); (A.depth || []).forEach((d) => gl.deleteRenderbuffer(d)); }
      T.clipFb.forEach((f) => gl.deleteFramebuffer(f)); gl.deleteTexture(T.clip);
      this.bfT = null; this.bfImpReady = false; this.bfCluReady = false;
    }
    this.vimpT = null; this.vimpK = null; this.vimpReady = false; this.vimpSunV = null; this.vimpBox = null; this.vimpPrev = null; this.vimpSeen = null;
    if (!scene.bf) { this.prog = this.progBase; return; }
    this.prog = this.bfProgs();
    const b = scene.bf, R = {};
    const buf = (data, usage = gl.STATIC_DRAW) => { const x = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, x); gl.bufferData(gl.ARRAY_BUFFER, data, usage); return x; };
    R.barkBuf = buf(b.barkData); R.atlBuf = buf(b.atlasVert);
    // instance data: this frame's visible trees, all trees (shadow passes), one tree (prototype bake)
    R.inst = new Float32Array(8 * Math.max(b.trees.length, 1)); R.instAll = new Float32Array(R.inst.length); R.instOne = new Float32Array(8);
    R.instBuf = buf(R.inst.byteLength, gl.DYNAMIC_DRAW);
    R.barkVao = gl.createVertexArray(); gl.bindVertexArray(R.barkVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, R.barkBuf);
    for (const [loc, size, off] of [[0, 3, 0], [1, 3, 12], [2, 3, 24], [3, 3, 36], [4, 2, 48], [5, 4, 56], [6, 3, 72]]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, FLOATS * 4, off); }
    gl.bindBuffer(gl.ARRAY_BUFFER, R.atlBuf); gl.enableVertexAttribArray(11); gl.vertexAttribPointer(11, 4, gl.FLOAT, false, 16, 0);
    R.gndBuf = buf(b.barkGnd); gl.enableVertexAttribArray(14); gl.vertexAttribPointer(14, 2, gl.FLOAT, false, 8, 0); // roots: ground fit
    gl.bindBuffer(gl.ARRAY_BUFFER, R.instBuf);
    for (const loc of [12, 13]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, (loc - 12) * 16); gl.vertexAttribDivisor(loc, 1); }
    R.leafVao = gl.createVertexArray(); gl.bindVertexArray(R.leafVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, R.instBuf);
    for (const loc of [12, 13]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, (loc - 12) * 16); gl.vertexAttribDivisor(loc, 1); }
    // indexed cards (fix 2): a rectangle = 4 distinct corners (offset 0), an 8-point outline fan (offset 6); kept in the VAO
    R.qIdx = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, R.qIdx);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array([0, 1, 2, 0, 2, 3, 0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5, 0, 5, 6, 0, 6, 7]), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    R.cards = this.texture(4096, b.cardRows, gl.RGBA32F, gl.RGBA, gl.FLOAT, b.cardTex, gl.NEAREST);
    R.hm = this.texture(b.hm.n, b.hm.n, gl.R32F, gl.RED, gl.FLOAT, b.hm.hm, gl.NEAREST);
    const F = b.foliage; // foliage levels: index lists, cluster records, sprite outlines
    R.idx = this.texture(4096, F.idxRows, gl.R32F, gl.RED, gl.FLOAT, F.idxTex, gl.NEAREST);
    R.cluRec = this.texture(4096, F.cluRows, gl.RGBA32F, gl.RGBA, gl.FLOAT, F.cluTex, gl.NEAREST);
    R.hulls = this.texture(F.hulls.texels, 1, gl.RGBA32F, gl.RGBA, gl.FLOAT, F.hulls.data, gl.NEAREST);
    R.texBytes = b.cardTex.byteLength + b.hm.hm.byteLength + F.idxTex.byteLength + F.cluTex.byteLength + F.hulls.data.byteLength;
    this.bfLevelPrev = null; this.bfCluReady = false;
    R.ug = null; this.ugSig = null; this.ugData = null; this.ugDraws = null;
    if (b.understoryOn) { // understory: buffers now, data on the first frame (it depends on the population and the controls)
      const U = R.ug = { eco: {} };
      U.buf = buf(64 * 1024, gl.DYNAMIC_DRAW); U.cap = 64 * 1024 / 32;
      U.vao = gl.createVertexArray(); gl.bindVertexArray(U.vao); gl.bindBuffer(gl.ARRAY_BUFFER, U.buf);
      for (const loc of [12, 13]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, (loc - 12) * 16); gl.vertexAttribDivisor(loc, 1); }
      gl.bindVertexArray(null);
    }
    this.bfR = R;
    this.bfFrameGroups = [];
  };

  // instance record: pos.xyz, scale | turn, mirror, tint, 0
  const writeInst = (arr, k, t, vary, dir = 0) => { // dir: impostor direction (elevation row * 16 + azimuth)
    arr[k] = t.pos[0]; arr[k + 1] = t.pos[1]; arr[k + 2] = t.pos[2]; arr[k + 3] = vary ? t.scale : 1;
    arr[k + 4] = vary ? t.turn : 0; arr[k + 5] = vary ? t.mirror : 0; arr[k + 6] = vary ? t.tint : 0; arr[k + 7] = dir;
  };
  // leaf codes (g.f): 0..2 classic card tiers (prefix of the shuffled cards, enlarged), 3 impostor, 4 interior-culled cards,
  // 5..7 clusters at 50 / 25 / 10 % of the card count. g.t is the bark tier.
  const group = (b, list, inst, vary, ids = false) => { // ids: the tree's index + 1 in the last float (tree-id pass) // list of [treeIndex, barkTier, dist, dir, leafCode] -> groups, instance data in group order
    const buckets = new Map();
    for (const e of list) { const key = (e[1] * 16 + (e[4] ?? e[1])) * 32 + b.trees[e[0]].variant; /* up to 32 prototypes; near tiers first */ if (!buckets.has(key)) buckets.set(key, []); buckets.get(key).push(e); }
    const groups = []; let k = 0;
    for (const key of [...buckets.keys()].sort((a, c) => a - c)) {
      const es = buckets.get(key); groups.push({ v: key & 31, f: (key >> 5) & 15, t: key >> 9, start: k, n: es.length });
      for (const e of es) { writeInst(inst, k * 8, b.trees[e[0]], vary, ids ? e[0] + 1 : e[3] || 0); k++; }
    }
    return groups;
  };
  // impostor direction for a tree seen from the head, in the prototype's own frame (undo the turn, then the mirror),
  // snapped to 16 azimuths x 3 elevations with a little hysteresis so a tree does not flicker between two images
  const TAU = Math.PI * 2, AZ = TAU / 16, HYST = 3 * Math.PI / 180;
  const impDir = (prev, h, t, vary, mirAz) => {
    let az = Math.atan2(h[0], h[2]) - (vary ? t.turn : 0);
    if (vary && t.mirror) az = 2 * mirAz + Math.PI - az;
    const el = Math.atan2(h[1], Math.hypot(h[0], h[2])) * 180 / Math.PI;
    const wrap = (x) => ((x % TAU) + TAU) % TAU; az = wrap(az);
    let a = Math.round(az / AZ) % 16, e = el < 15 ? 0 : el < 45 ? 1 : 2;
    if (prev >= 0) {
      const pa = prev % 16, pe = prev >> 4, da = Math.abs(((az - pa * AZ + Math.PI) % TAU + TAU) % TAU - Math.PI);
      if (da < AZ / 2 + HYST) a = pa;
      const lo = [-90, 15, 45][pe] - 3, hi = [15, 45, 90][pe] + 3; if (el >= lo && el < hi) e = pe;
    }
    return e * 16 + a;
  };
  const planes = (m) => { // frustum planes from a column-major view-projection matrix
    const r = (i) => [m[i], m[4 + i], m[8 + i], m[12 + i]], R0 = r(0), R1 = r(1), R2 = r(2), R3 = r(3);
    return [[1, R0], [-1, R0], [1, R1], [-1, R1], [1, R2], [-1, R2]].map(([s, q]) => { const p = [R3[0] + s * q[0], R3[1] + s * q[1], R3[2] + s * q[2], R3[3] + s * q[3]]; const l = Math.hypot(p[0], p[1], p[2]); return p.map((x) => x / l); });
  };

  // once per frame, for both eyes together: cull against either eye's frustum, choose each tree's tier from the head
  P.bfFrame = function (S, views, head) {
    const b = this.scene.bf, R = this.bfR, opt = S.bfOpt || {}; this.bfOpts = opt; this.bfDiag = S.bfDiag || {}; this.bfS = S;
    const n = Math.min(b.population, b.trees.length), vary = opt.vary !== false, cull = opt.cull !== false, lod = opt.lod !== false;
    const fr = views.map((v) => planes(v.vpm)), list = [], tiers = [0, 0, 0, 0, 0, 0, 0, 0, 0], bark = [0, 0, 0];
    const direct = S.mode === 4 && S.arch === 'direct', adaptive = lod && opt.fol !== 'classic';
    // impostors are an optional last level (off by default; direct mode only, once baked)
    const imp = opt.imp === true && lod && this.bfImpReady && direct && b.imp.ok !== false, impD = S.bfImpDist || BF.imp.dist;
    const clu = adaptive && direct && this.bfCluReady && opt.clusters !== false, cullIn = opt.interior !== false;
    // projected size: art pixels per metre at the tree = kArt * scale / distance, from the cyclopean head (both eyes agree)
    const P0 = views[0].proj, kArt = (S.lodRows || S.artRows || 270) * (P0 ? P0[5] : 1) / 2; // S.lodRows (test only): choose tree/plant detail as if at that many art rows
    const L = S.bfLod || BF.lod, H0 = 1 - BF.lod.hyst, H1 = 1 + BF.lod.hyst, D = this.bfDiag || {};
    if (!this.bfLevelPrev || this.bfLevelPrev.length !== b.trees.length) this.bfLevelPrev = new Int8Array(b.trees.length).fill(-1);
    const sun = this.tod ? this.tod.sunDir : [0, 1, 0], mirAz = Math.atan2(-sun[2], sun[0]); // azimuth of uMirrorN = (-sun.z, 0, sun.x)
    if (!this.bfImpDirs || this.bfImpDirs.length !== b.trees.length) this.bfImpDirs = new Int16Array(b.trees.length).fill(-1);
    // a level from thresholds (descending art px per metre) with hysteresis against the previous level
    const pick = (ppm, th, prev) => {
      const at = (k) => { let l = 0; while (l < th.length && ppm < th[l] * k) l++; return l; };
      if (prev < 0) return at(1);
      const coarser = at(H0), finer = at(H1);
      return coarser > prev ? coarser : finer < prev ? finer : prev;
    };
    // baked visibility ("the forest has eyes", bfOpt.vis): only the trees the head's cell can see, each at its baked tier
    const visOn = opt.vis === true && opt.reference !== true && !this.bfIds && !this.bfOnly && !this.bfAll;
    if (visOn) this.visEnsure(b);
    const vc = visOn && this.vis && this.vis.nT === n ? this.visCell(head.pos) : null, cnt = vc ? vc.idx.length : n;
    const vt0 = [0, 0, 0, 0]; this.visTiers = vc ? vt0 : null;
    // visibility-driven impostors (experiment, bfOpt.vimp): a tree the cell's table rates as obscured (tier 1 or 2) and far
    // enough for its tier becomes one eye-level sprite, bark and leaves together (never both, no crossfade); exposed trees
    // stay geometry. Conservative uses the safe tiers and longer distances; aggressive the aggressive tiers, shorter ones.
    const vimp = !!vc && opt.vimp === true && this.vimpReady && direct && adaptive && b.vimp && b.vimp.ok, VI = BF.vimp, vAgg = opt.vimpAgg === true, vth = vAgg ? VI.agg : VI.cons;
    if (!this.vimpPrev || this.vimpPrev.length !== b.trees.length) { this.vimpPrev = new Uint8Array(b.trees.length); this.vimpSeen = new Uint32Array(b.trees.length); }
    const vF = this.vimpFrame = (this.vimpFrame || 0) + 1, vst = { n: 0, swaps: 0, dirSw: 0, geo: 0 };
    // vector impostors (experiment, bfOpt.vec): a tree drawn as the generator's own painted shapes (leaf code 8, bark tier
    // 5 + vector level). Auto picks the level by projected size; D.forceVec -1 keeps geometry, 0..3 forces a level.
    const vecOn = opt.vec === true && this.vecReady && direct && adaptive && !this.bfIds;
    if (vecOn && (!this.vecPrev || this.vecPrev.length !== b.trees.length)) this.vecPrev = new Int8Array(b.trees.length).fill(-1);
    const vecSt = vecOn ? [0, 0, 0, 0, 0] : null;
    for (let q = 0; q < cnt; q++) {
      const i = vc ? vc.idx[q] : q, vt = vc ? (opt.visAgg === true ? vc.tier[q] >> 2 : vc.tier[q] & 3) : 3;
      if (D.onlyTree != null && i !== D.onlyTree) continue; // diagnostics: one tree alone
      const t = b.trees[i], pr = b.protos[t.variant], s = vary ? t.scale : 1;
      const c = [t.pos[0], t.pos[1] + pr.height * 0.5 * s, t.pos[2]], rad = Math.max(pr.radius, pr.height * 0.6) * s;
      if (cull && !fr.some((pl) => pl.every((p) => p[0] * c[0] + p[1] * c[1] + p[2] * c[2] + p[3] >= -rad))) { this.bfLevelPrev[i] = -1; continue; }
      const dw = Math.hypot(c[0] - head.pos[0], c[1] - head.pos[1], c[2] - head.pos[2]), d = dw / s;
      let tier, f, dir = 0;
      if (!adaptive) { // classic: distance tiers (Phase 1)
        tier = !lod ? 0 : imp && d >= impD - (this.bfImpDirs[i] >= 0 ? 1 : 0) ? 3 : d < BF.tiers[0][0] ? 0 : d < BF.tiers[1][0] ? 1 : 2; f = tier;
      } else { // adaptive: by projected size, leaves and bark separately
        const ppm = kArt * s / Math.max(dw, 0.1) / (pr.form === 'conifer' ? opt.coniferLod || 1 : 1), prev = this.bfLevelPrev[i]; // conifer LOD bias (> 1: plates sooner)
        let lv = D.forceLevel != null ? D.forceLevel : pick(ppm, [...L.fol, imp ? L.imp : -1], prev >> 2);
        let bt = D.forceBark != null ? D.forceBark : pick(ppm, L.bark, prev >= 0 ? prev & 3 : -1);
        this.bfLevelPrev[i] = lv * 4 + bt;
        if (vc) { vt0[vt]++; if (vt === 1) { lv = Math.max(lv, 3); bt = 2; } else if (vt === 2) { if (lv < 3) lv++; bt = Math.min(bt + 1, 2); } } // baked tier: coarser where little is seen
        tier = bt;
        f = lv === 0 ? (cullIn ? 4 : 0) : lv === 4 ? 3 : clu ? 4 + lv : lv === 1 ? 1 : 2;
        if (f === 3) tier = 2;
        if (vimp) {
          const st = vAgg ? vc.tier[q] >> 2 : vc.tier[q] & 3, was = this.vimpPrev[i] === 1 && this.vimpSeen[i] === vF - 1;
          const want = (st === 1 || st === 2) && dw >= vth[st] - (was ? VI.hyst : 0);
          if (want !== was && this.vimpSeen[i] === vF - 1) vst.swaps++;
          this.vimpPrev[i] = want ? 1 : 0; this.vimpSeen[i] = vF;
          if (want) { f = 3; tier = 4; vst.n++; } else vst.geo++;
        }
      }
      if (D.forceVimp && this.vimpReady && b.vimp && b.vimp.ok && adaptive && direct) { f = 3; tier = 4; } // diagnostics: eye-level sprite
      if (vecOn && D.forceVec !== -1 && this.vec.ranges[t.variant] && this.vec.ranges[t.variant][0].count) {
        let vl = -1;
        if (D.forceVec != null) vl = D.forceVec;
        else { const ppm = kArt * s / Math.max(dw, 0.1), pv = this.vecPrev[i]; // geometry above VEC.ppm[0]; finer -> coarser below
          vl = pick(ppm, opt.vecPpm || VEC.ppm, pv < 0 ? -1 : pv) - 1;
          if (opt.vecDist) { vl = -1; for (let k = 0; k < 4; k++) if (opt.vecDist[k] != null && dw >= opt.vecDist[k] * (pv === k + 1 ? 0.95 : 1)) vl = k; } // the Zombie Lab: levels by distance (m)
          // the Zombie Lab's distance controls (absent elsewhere): real trees nearer than vecNear m, levels clamped to [vecMin, vecMax]
          if (opt.vecNear > 0 && dw < opt.vecNear) vl = -1;
          else if (vl >= 0 || opt.vecNear > 0) { if (opt.vecMin != null) vl = Math.max(vl, opt.vecMin); if (opt.vecMax != null) vl = Math.min(vl, opt.vecMax); } }
        this.vecPrev[i] = vl < 0 ? 0 : vl + 1; vecSt[vl + 1]++;
        if (vl >= 0) { f = 8; tier = 5 + vl; }
      }
      if (f === 3 && tier === 4) { // eye-level sprite: azimuth only (16 directions), in the prototype's own frame
        const cy = b.vimp.cells[t.variant].cy * s, pd = this.bfImpDirs[i];
        dir = impDir(pd >= 0 && pd < 16 ? pd : -1, [head.pos[0] - t.pos[0], head.pos[1] - t.pos[1] - cy, head.pos[2] - t.pos[2]], t, vary, mirAz) % 16;
        if (pd >= 0 && pd < 16 && pd !== dir) vst.dirSw++;
        this.bfImpDirs[i] = dir;
      } else if (f === 3) { const cy = b.imp.cells[t.variant].cy * s; dir = impDir(this.bfImpDirs[i], [head.pos[0] - t.pos[0], head.pos[1] - t.pos[1] - cy, head.pos[2] - t.pos[2]], t, vary, mirAz); this.bfImpDirs[i] = dir; }
      else this.bfImpDirs[i] = -1;
      tiers[f]++; bark[Math.min(tier, 2)]++; list.push([i, tier, d * s, dir, f]);
    }
    if (opt.sort !== false) list.sort((x, y) => x[2] - y[2]); // front to back: nearer leaves can hide farther ones before shading
    this.bfFrameGroups = group(b, list, R.inst, vary, this.bfIds === true);
    this.bfFrameList = list;
    this.bfUploaded = null;
    this.bfStats = { visible: list.length, total: n, tiers, bark, vis: vc ? { listed: cnt, tiers: vt0, cell: this.vis.cur } : null, vimp: vimp ? vst : null };
    this.vimpStats = vimp ? vst : null; this.vecStats = vecSt;
    if (R.ug && direct && (S.bfOpt || {}).understory !== false) { this.ugEnsure(S); this.ugFrame(S, fr, head, kArt); } else this.ugDraws = null;
  };

  // ---- understory (Forest Walk): (re)generate when the population or an ecological control changes; upload its tables
  P.ugEnsure = function (S) {
    const R = this.bfR, b = this.scene.bf, gl = this.gl; if (!R || !R.ug) return null;
    const o = S.ug || {}, eco = { density: o.density, clustering: o.clustering, moisture: o.moisture, canopy: o.canopy, sizeVar: o.sizeVar, diversity: o.diversity, seed: o.seed, layers: o.layers };
    const sig = JSON.stringify([eco, b.population]);
    if (this.ugSig === sig) return this.ugData;
    const U = R.ug, u = understoryFor(b, eco); this.ugSig = sig; this.ugData = u; this.ugDraws = null; this.ugKey = null;
    if (!U.under) { // sprites and cards are the same for every generation
      const SP = u.sprites; U.under = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, U.under); gl.texStorage2D(gl.TEXTURE_2D, UG.levels, gl.RGBA8, SP.W, SP.H);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      SP.mips.forEach((m, k) => gl.texSubImage2D(gl.TEXTURE_2D, k, 0, 0, m.w, m.h, gl.RGBA, gl.UNSIGNED_BYTE, m.d));
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_MAX_LEVEL, UG.levels - 1]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      U.cards = this.texture(4096, u.protos.cardRows, gl.RGBA32F, gl.RGBA, gl.FLOAT, u.protos.cardTex, gl.NEAREST);
      U.texBytes = SP.W * SP.H * 4 * 4 / 3 + u.protos.cardTex.byteLength + 4 * u.tex.n * u.tex.n * 4; R.texBytes += U.texBytes;
    }
    for (const k of ['A', 'B', 'C', 'S', 'D']) {
      if (!U.eco[k]) U.eco[k] = this.texture(u.tex.n, u.tex.n, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, u.tex[k], gl.LINEAR);
      else { gl.bindTexture(gl.TEXTURE_2D, U.eco[k]); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, u.tex.n, u.tex.n, gl.RGBA, gl.UNSIGNED_BYTE, u.tex[k]); }
    }
    const total = Object.values(u.fam).reduce((a, f) => a + f.n, 0);
    if (total > U.cap) { U.cap = Math.ceil(total * 1.25); gl.bindBuffer(gl.ARRAY_BUFFER, U.buf); gl.bufferData(gl.ARRAY_BUFFER, U.cap * 32, gl.DYNAMIC_DRAW); }
    U.inst = new Float32Array(U.cap * 8);
    return u;
  };
  P.ugBind = function (p) { // understory samplers on any program that declares them (a 1x1 stand-in until generated)
    const R = this.bfR, gl = this.gl; if (!R) return p;
    if (!this.ugDummy) this.ugDummy = this.texture(1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4), gl.NEAREST);
    const U = R.ug, d = this.ugDummy, e = (U && U.eco) || {}, n = this.ugData ? this.ugData.tex.n : 1;
    return p.tex('uUnder', (U && U.under) || d).tex('uEcoA', e.A || d).tex('uEcoB', e.B || d).tex('uEcoC', e.C || d).tex('uEcoS', e.S || d).tex('uEcoD', e.D || d).tex('uUgCards', (U && U.cards) || d).set('uEcoN', n);
  };
  // once per frame for both eyes: visible chunks, and how much of each (a prefix by rank) at its distance
  P.ugFrame = function (S, fr, head, kArt) {
    const R = this.bfR, U = R && R.ug, u = this.ugData; this.ugStats = null;
    if (!U || !u || (S.bfOpt || {}).understory === false) { this.ugDraws = null; return; }
    const o = S.ug || {}, lodK = o.lod || 1, layers = o.layers || {}, draws = [], st = { plants: 0, cards: 0, chunks: 0 };
    let k = 0; const key = [];
    for (const [f, fam] of Object.entries(u.fam)) {
      if (layers[f] === false || !fam.n) continue;
      const [size, full, gone] = UG.lod[f], start = k;
      for (const c of fam.chunks) {
        if (!fr.some((pl) => pl.every((p) => p[0] * c.c[0] + p[1] * c.c[1] + p[2] * c.c[2] + p[3] >= -c.r))) continue;
        const dx = Math.max(Math.abs(head.pos[0] - c.c[0]) - (c.x1 - c.x0) / 2, 0), dz = Math.max(Math.abs(head.pos[2] - c.c[2]) - (c.z1 - c.z0) / 2, 0);
        const dmin = Math.max(Math.hypot(dx, dz, Math.max(Math.abs(head.pos[1] - c.c[1]) - 1, 0)), 0.1);
        const px = kArt * size * c.smax / dmin, keep = Math.min(1, Math.max(0, (px - gone / lodK) / ((full - gone) / lodK)));
        const m = Math.min(c.count, Math.ceil(c.count * Math.min(1, keep * 1.12 + 0.02))); if (m <= 0 || keep <= 0) continue;
        if ((k + m) > U.cap) break;
        U.inst.set(fam.inst.subarray(c.start * 8, (c.start + m) * 8), k * 8); k += m; st.chunks++; key.push(c.start, m);
      }
      if (k > start) { draws.push({ f, start, n: k - start, K: UG.K[f], lod: [size, full / lodK, gone / lodK] }); st.plants += k - start; st.cards += (k - start) * UG.K[f]; }
    }
    const kk = key.join(',');
    if (kk !== this.ugKey) { const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, U.buf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, U.inst.subarray(0, k * 8)); this.ugKey = kk; }
    this.ugDraws = draws; this.ugStats = st; this.ugKArt = kArt;
  };
  P.ugDraw = function (S, prog) {
    const gl = this.gl, U = this.bfR.ug, o = S.ug || {};
    prog.set('uBfPass', 5).set('uUgKArt', this.ugKArt).set('uUgWind', (S.wind || 0) * (o.wind ?? 1)).set('uUgWindDir', WIND_DIR).set('uUgTime', S.time || 0).set('uUgDetail', o.detail || 1);
    gl.bindVertexArray(U.vao); gl.bindBuffer(gl.ARRAY_BUFFER, U.buf);
    for (const d of this.ugDraws) {
      prog.set('uUgK', d.K).set('uUgLod', d.lod);
      gl.vertexAttribPointer(12, 4, gl.FLOAT, false, 32, d.start * 32); gl.vertexAttribPointer(13, 4, gl.FLOAT, false, 32, d.start * 32 + 16);
      gl.vertexAttribDivisor(12, d.K); gl.vertexAttribDivisor(13, d.K);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, d.n * d.K); this.tris += 2 * d.n * d.K;
    }
  };

  // indexed bark (fix 3, built on first use): the bark meshes are triangle soups in which every ring vertex is repeated by
  // up to 6 triangles; vertices identical in every attribute (bit for bit) are stored once and drawn through an index
  // list, per geometry tier, in the original triangle order. Same triangles, same vertex values: the same image.
  P.bfBuildBarkIdx = function () {
    const gl = this.gl, b = this.scene.bf, R = this.bfR, t0 = performance.now();
    const D = new Uint32Array(b.barkData.buffer, b.barkData.byteOffset, b.barkData.length), A = new Uint32Array(b.atlasVert.buffer, b.atlasVert.byteOffset, b.atlasVert.length);
    const G = new Uint32Array(b.barkGnd.buffer, b.barkGnd.byteOffset, b.barkGnd.length), nV = D.length / FLOATS, W = FLOATS + 6;
    const key = (i, o) => { for (let k = 0; k < FLOATS; k++) o[k] = D[i * FLOATS + k]; for (let k = 0; k < 4; k++) o[FLOATS + k] = A[i * 4 + k]; o[FLOATS + 4] = G[i * 2]; o[FLOATS + 5] = G[i * 2 + 1]; return o; };
    const out = new Uint32Array(nV * W), idx = new Uint32Array(nV), kb = new Uint32Array(W); let nU = 0;
    const ranges = []; for (const pr of b.protos) for (const tr of pr.tiers) if (tr.count) ranges.push(tr);
    for (const tr of ranges) {
      const map = new Map(); tr.iFirst = tr.first; // index i of the soup -> one stored vertex (dedup within the tier's range only)
      for (let i = tr.first; i < tr.first + tr.count; i++) {
        key(i, kb); let h = 2166136261; for (let k = 0; k < W; k++) h = Math.imul(h ^ kb[k], 16777619);
        let list = map.get(h), hit = -1;
        if (list) for (const u of list) { let eq = true; for (let k = 0; k < W; k++) if (out[u * W + k] !== kb[k]) { eq = false; break; } if (eq) { hit = u; break; } }
        if (hit < 0) { hit = nU++; out.set(kb, hit * W); if (list) list.push(hit); else map.set(h, [hit]); }
        idx[i] = hit;
      }
    }
    const fo = new Float32Array(out.buffer, 0, nU * W), d = new Float32Array(nU * FLOATS), at = new Float32Array(nU * 4), gn = new Float32Array(nU * 2);
    for (let u = 0; u < nU; u++) { d.set(fo.subarray(u * W, u * W + FLOATS), u * FLOATS); at.set(fo.subarray(u * W + FLOATS, u * W + FLOATS + 4), u * 4); gn.set(fo.subarray(u * W + FLOATS + 4, u * W + W), u * 2); }
    const buf = (tg, data) => { const x = gl.createBuffer(); gl.bindBuffer(tg, x); gl.bufferData(tg, data, gl.STATIC_DRAW); return x; };
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const bd = buf(gl.ARRAY_BUFFER, d);
    for (const [loc, size, off] of [[0, 3, 0], [1, 3, 12], [2, 3, 24], [3, 3, 36], [4, 2, 48], [5, 4, 56], [6, 3, 72]]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, FLOATS * 4, off); }
    const ba = buf(gl.ARRAY_BUFFER, at); gl.enableVertexAttribArray(11); gl.vertexAttribPointer(11, 4, gl.FLOAT, false, 16, 0);
    const bg = buf(gl.ARRAY_BUFFER, gn); gl.enableVertexAttribArray(14); gl.vertexAttribPointer(14, 2, gl.FLOAT, false, 8, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, R.instBuf);
    for (const loc of [12, 13]) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 32, (loc - 12) * 16); gl.vertexAttribDivisor(loc, 1); }
    const bi = buf(gl.ELEMENT_ARRAY_BUFFER, idx);
    gl.bindVertexArray(null);
    R.barkI = { vao, bufs: [bd, ba, bg, bi], verts: nV, unique: nU, ms: performance.now() - t0 };
    return R.barkI;
  };

  // the baked table for this forest: assets/vis/forest-<signature>.txt (base64), fetched once per signature (none: drawn as before)
  P.visEnsure = function (b) {
    const sig = visSig(b, b.population);
    if (this.vis && this.vis.sig === sig) return;
    if (this.vis && this.vis.sig !== sig) this.vis = null;
    if (this.visTried === sig) return; this.visTried = sig; this.visStatus = 'loading';
    fetch(`assets/vis/forest-${sig}.txt`).then((r) => (r.ok ? r.text() : Promise.reject(new Error('no table baked for this forest')))) // base64 of the binary table
      .then((t) => { const bin = atob(t.trim()), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const B = this.visDecode(u.buffer); if (B.sig !== sig || this.scene.bf !== b) throw new Error('table is for another forest'); this.visSetBake(B); this.visStatus = 'loaded'; })
      .catch((e) => { this.visStatus = e.message; });
  };
  // tree-id pass (visibility probe and bake): the frame's trees again, each writing its index + 1 where it is the nearest
  // surface after the same cut-outs as the image; read back as visible pixels per tree (this.treeIdHist, index + 1)
  P.bfTreeIdPass = function (S, T, eyes, x, lh, alignU, BT) {
    const gl = this.gl, nT = this.scene.bf.trees.length;
    if (!T.tid) { const id = this.texture(T.w, T.h, gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT, null, gl.NEAREST); T.tid = { id, fb: this.fbo([id], null, T.rb, true) }; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.tid.fb); gl.viewport(0, 0, x, lh);
    gl.depthMask(true); gl.clearBufferuiv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS);
    const vp = this.prog.treeId.use();
    for (const e of eyes) {
      gl.viewport(e.x, 0, e.w, lh);
      vp.tex('uAtlas', BT.atlas.t).tex('uGroundS', BT.ground.t).tex('uClip', BT.clip).tex('uImp', BT.imp.t).tex('uClu', BT.clu.t).set('uClipO', this.bfClipUniform()).set('uImpBake', 0);
      alignU(this.common(vp, S, e.v).set('uVP', e.v.vpm).set('uViewport', [e.x, 0, e.w, lh]).set('uLeafCols', 256).set('uBakeTo', 0)); vp.set('uEarlyCut', 1);
      this.drawScene();
    }
    gl.disable(gl.DEPTH_TEST);
    const px = new Uint32Array(x * lh * 4); gl.readPixels(0, 0, x, lh, gl.RGBA_INTEGER, gl.UNSIGNED_INT, px);
    const h = new Uint32Array(nT + 1); for (let i = 0; i < px.length; i += 4) { const v = px[i]; if (v <= nT) h[v]++; }
    this.treeIdHist = h; this.treeIdPx = x * lh;
  };

  // the samplers of a bf program, each on its own unit with its texture bound (a draw with a stale or mismatched texture
  // on a sampler's unit fails); the terrain depth pre-pass binds them before its draw
  P.bfSamplers = function (p) {
    const R = this.bfR; if (!R) return p; this.ugBind(p);
    return p.tex('uCards', R.cards).tex('uCardIdx', R.idx).tex('uHulls', R.hulls).tex('uCluRec', R.cluRec).tex('uTerrHM', R.hm);
  };
  P.bfDraw = function () {
    const gl = this.gl, b = this.scene.bf, R = this.bfR, opt = this.bfOpts || {};
    let prog = PROGS.get(gl.getParameter(gl.CURRENT_PROGRAM)); if (!prog || !R) return;
    // fix 4: in the frame pass of the general direct program, draw each pass with its specialised variant. A stand-in for
    // the program logs every value (on the general program, without GL) and forwards it to the variant in use; setting
    // uBfPass switches variant and brings it up to date from the log.
    const base = prog, spec = !this.bfOnly && !this.bfAll && opt.spec === true && opt.reference !== true && base === this.prog.direct && base.rec;
    if (spec) {
      const V = this.prog.directSpec; let cur = null;
      prog = { u: base.u, units: base.units, base,
        set(n, v) {
          if (n === 'uBfPass') { const vp = V[v]; if (vp !== cur) { cur = vp; gl.useProgram(vp.p);
            for (const [k, [ty, x, sq]] of base.rec) if (sq > vp.seen) { if (ty) vp.tex(k, x); else vp.set(k, x); } vp.seen = base.seq; } return prog; }
          base.note(n, 0, v); if (cur) cur.set(n, v); return prog; },
        tex(n, t) { base.note(n, 1, t); if (cur) cur.tex(n, t); else { const u = base.units[n]; if (u !== undefined) { const ty = base.u[n].type; gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(ty === gl.SAMPLER_3D ? gl.TEXTURE_3D : ty === gl.SAMPLER_2D_ARRAY ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, t); } } return prog; },
      };
    }
    let groups, key, data;
    if (this.bfOnly) { // one prototype at the bake origin (prototype bake and its shadow)
      key = 'one'; groups = [{ v: this.bfOnly.v, t: 0, f: 0, start: 0, n: 1 }]; data = R.instOne;
      writeInst(data, 0, { pos: b.bakeO, scale: 1, turn: 0, mirror: 0, tint: 0 }, false);
    } else if (this.bfAll) { // shadow and sky-exposure maps: every tree of the population, middle tier
      const vary = opt.vary !== false, n = Math.min(b.population, b.trees.length);
      key = `all${n}${vary}`; data = R.instAll;
      if (this.bfAllKey !== key) { this.bfAllGroups = group(b, [...Array(n).keys()].map((i) => [i, 1, 0, 0, 1]), data, vary); this.bfAllKey = key; }
      groups = this.bfAllGroups;
    } else { key = 'frame'; groups = this.bfFrameGroups; data = R.inst; } // written by bfFrame
    if (this.bfUploaded !== key) { gl.bindBuffer(gl.ARRAY_BUFFER, R.instBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data); this.bfUploaded = key; }
    const sun = this.tod ? this.tod.sunDir : [0, 1, 0], mn = v3.norm([-sun[2], 0, sun[0]]); this.bfMirrorN = mn;
    // sumi-e blots (experiment): broadleaf crowns as ink marks from the branching hierarchy, in the ink frame pass only
    const blots = !this.bfOnly && !this.bfAll && this.inkBlots && base === this.prog.ink && !!this.inkBlotReady();
    this.ugBind(prog);
    prog.set('uLeafBrush', opt.leafBrush === false ? 0 : 1).set('uMirrorN', mn).set('uLeafCols', BF.leafCols).tex('uCards', R.cards).tex('uCardIdx', R.idx).tex('uHulls', R.hulls).tex('uCluRec', R.cluRec).set('uUseIdx', 0).set('uTight', 0)
      .tex('uTerrHM', R.hm).set('uRootFit', !this.bfOnly && opt.rootFit !== false ? 1 : 0); // before any draw: every sampler needs its own unit
    const timed = !this.bfOnly && !this.bfAll && this.segName != null, D = this.bfDiag || {}; // per-pass GPU segments in the frame pass only
    if (timed) this.seg('ground');
    if (!this.bfOnly && opt.ground !== false) { prog.set('uBfPass', 0); gl.bindVertexArray(this.vao);
      if (this.ebo) { if (this.zPreOn) { gl.depthMask(false); gl.depthFunc(gl.LEQUAL); } this.tris += this.drawIdx() / 3; if (this.zPreOn) { gl.depthMask(true); gl.depthFunc(gl.LESS); } } // indexed ground (Terrain Lab volume), culled by chunk; after the depth pre-pass: test only
      else { gl.drawArrays(gl.TRIANGLES, 0, this.count); this.tris += this.count / 3; } }
    if (this.bfGroundOnly) return; // sky-exposure map of a scene whose floors go bare under rock: trees are not a roof
    const ptr = (i, div) => { gl.vertexAttribPointer(12, 4, gl.FLOAT, false, 32, i * 32); gl.vertexAttribPointer(13, 4, gl.FLOAT, false, 32, i * 32 + 16); if (div) { gl.vertexAttribDivisor(12, div); gl.vertexAttribDivisor(13, div); } };
    const inst = opt.inst !== false;
    // image-identical fixes, frame pass only: indexed cards (fix 2), indexed bark (fix 3)
    const frameFix = !this.bfOnly && !this.bfAll && opt.reference !== true, idxd = frameFix && opt.idxCards === true && inst;
    const drawQ = (nv, count) => { if (idxd) gl.drawElementsInstanced(gl.TRIANGLES, nv, gl.UNSIGNED_BYTE, nv === 18 ? 6 : 0, count); else gl.drawArraysInstanced(gl.TRIANGLES, 0, nv, count); };
    prog.set('uIdxd', idxd ? 1 : 0);
    if (timed) this.seg('bark');
    if (opt.bark !== false) {
      const bI = frameFix && opt.idxBark === true && inst ? R.barkI || this.bfBuildBarkIdx() : null;
      prog.set('uBfPass', 1); gl.bindVertexArray(bI ? bI.vao : R.barkVao); gl.bindBuffer(gl.ARRAY_BUFFER, R.instBuf);
      for (const g of groups) {
        if (g.f === 3 || g.f === 8) continue;
        const tr = b.protos[g.v].tiers[g.t]; if (timed && D.barkTiers != null && !(D.barkTiers >> g.t & 1)) continue;
        if (bI) { ptr(g.start); gl.drawElementsInstanced(gl.TRIANGLES, tr.count, gl.UNSIGNED_INT, tr.iFirst * 4, g.n); }
        else if (inst) { ptr(g.start); gl.drawArraysInstanced(gl.TRIANGLES, tr.first, tr.count, g.n); }
        else for (let k = 0; k < g.n; k++) { ptr(g.start + k); gl.drawArraysInstanced(gl.TRIANGLES, tr.first, tr.count, 1); }
        this.tris += tr.count / 3 * g.n;
      }
    }
    if (timed) this.seg('understory');
    if (this.ugDraws && this.ugDraws.length && !this.bfOnly && !this.bfAll && (base === this.prog.direct || base === this.prog.ink || prog.cellPass) && prog.u.uUgK) this.ugDraw(this.bfS || {}, prog);
    if (timed) this.seg('leaves');
    if (opt.leaves !== false) {
      gl.bindVertexArray(R.leafVao); gl.bindBuffer(gl.ARRAY_BUFFER, R.instBuf);
      const tightAll = opt.tight === true && !this.bfOnly && !this.bfAll, tightNear = opt.tight !== false && !this.bfOnly && !this.bfAll, tightKAll = opt.tightClu === true;
      for (const g of groups) {
        if (g.f === 3 || g.f === 8) continue;
        if (blots && this.blotHas(g)) continue;
        if (timed && D.leafTiers != null && !(D.leafTiers >> g.f & 1)) continue;
        const pr = b.protos[g.v], F = pr.fol;
        if (g.f >= 5) { // clusters
          const lr = F.levelRange[g.f - 5];
          const tightK = tightKAll || (opt.tightClu !== false && g.t === 0 && !this.bfOnly && !this.bfAll), nvK = tightK ? 18 : 6; // outlines on near trees only
          prog.set('uBfPass', 4).set('uCluStart', lr.start).set('uCluCount', lr.count).set('uCluMpp', F.mpp1 / 2).set('uTight', tightK ? 1 : 0);
          ptr(g.start, lr.count); drawQ(nvK, g.n * lr.count); this.tris += nvK / 3 * lr.count * g.n;
          continue;
        }
        let cards;
        if (g.f === 4) { cards = F.idxCount; prog.set('uUseIdx', 1).set('uIdxStart', F.idxStart).set('uCardCount', cards).set('uLeafScale', 1); }
        else { const tr = pr.tiers[g.f]; cards = tr.cards; prog.set('uUseIdx', 0).set('uCardStart', pr.cardStart).set('uCardCount', cards).set('uLeafScale', tr.leafScale); }
        // tight outlines pay for themselves only on near trees (fewer fragments vs 3x the vertices): bark tier 0 by default
        const tightC = tightAll || (tightNear && g.t === 0 && g.f >= 4), nvC = tightC ? 18 : 6;
        prog.set('uBfPass', 2).set('uTight', tightC ? 1 : 0);
        if (inst) { ptr(g.start, cards); drawQ(nvC, g.n * cards); }
        else for (let k = 0; k < g.n; k++) { ptr(g.start + k, cards); gl.drawArraysInstanced(gl.TRIANGLES, 0, nvC, cards); }
        this.tris += nvC / 3 * cards * g.n;
      }
      prog.set('uUseIdx', 0).set('uTight', 0);
    }
    if (timed) this.seg('impostors');
    if (groups.some((g) => g.f === 3) && (D.leafTiers == null || D.leafTiers >> 3 & 1)) { // one quad per distant tree
      prog.set('uBfPass', 3).set('uImpEl', BF.imp.els); gl.bindVertexArray(R.leafVao); gl.bindBuffer(gl.ARRAY_BUFFER, R.instBuf);
      let vOn = false; // eye-level sprites (bark tier code 4) come after the distance impostors (groups are sorted)
      for (const g of groups) {
        if (g.f !== 3) continue;
        if (g.t === 4) {
          const c = b.vimp.cells[g.v]; if (!this.vimpT) continue;
          if (!vOn) { vOn = true; prog.tex('uImp', this.vimpT.t).set('uVimp', this.vimpT.withN && opt.vimpRelight === true ? 2 : 1).set('uVimpH', b.vimp.h); }
          prog.set('uImpEl', [c.el, 0, 0]).set('uImpGeo', [c.cy, c.rho]).set('uImpCell', [c.x, c.y, c.n]).set('uImpBox', (this.vimpBox && this.vimpBox[g.v]) || [0, 0, 0, 0]).set('uVimpSun', (this.vimpSunV && this.vimpSunV[g.v]) || sun);
          ptr(g.start, 1); drawQ(6, g.n); this.tris += 2 * g.n;
          continue;
        }
        if (blots && this.blotHas(g)) continue;
        const c = b.imp.cells[g.v]; prog.set('uImpGeo', [c.cy, c.rho]).set('uImpCell', [c.x, c.y, c.n]);
        ptr(g.start, 1); drawQ(6, g.n); this.tris += 2 * g.n;
      }
      if (vOn) prog.set('uVimp', 0).set('uImpEl', BF.imp.els).set('uImpBox', [0, 0, 0, 0]).tex('uImp', this.bfT.imp.t);
    }
    prog.set('uIdxd', 0);
    if (blots) { if (timed) this.seg('blots'); this.inkBlotDraw(base, groups, ptr); }
    if (groups.some((g) => g.f === 8) && this.vecReady && base === this.prog.direct && !this.bfOnly && !this.bfAll) { if (timed) this.seg('vector'); this.vecDraw(base, groups, ptr); }
    if (this.actors && this.actors.n && base === this.prog.direct && !this.bfOnly && !this.bfAll) { if (timed) this.seg('actors'); this.actorDraw(base); }
    if (spec) gl.useProgram(base.p); // callers continue with the general program
    gl.bindVertexArray(null);
    if (timed) this.seg('scene');
  };

  // ---- vector impostors (experiment, bfOpt.vec): "bake the painting, not the pixels". The generator's own composition
  // (limbs, masses, clumps, tufts) becomes flat-toned shapes in a float table; a separate program draws them as camera-facing
  // discs and limb ribbons, and the pixel grammar (gravity cells, art-texel lattice, shadow, haze) is applied at runtime.
  P.vecBuild = function (S) {
    const gl = this.gl, b = this.scene.bf, T = this.bfT, W1 = BF.atlasW >> 1, H1 = b.atlas.h >> 1, t0 = performance.now();
    const px = new Uint8Array(W1 * H1 * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, T.atlas.fbs[1]); gl.readPixels(0, 0, W1, H1, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const V = buildVector(b, px, W1);
    if (this.vecT) gl.deleteTexture(this.vecT);
    const t = this.vecT = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 4096, V.rows, 0, gl.RGBA, gl.FLOAT, V.data);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    V.buildMs = performance.now() - t0; V.texBytes = 4096 * V.rows * 16;
    this.vec = V; this.vecReady = true;
    return V;
  };
  P.vecDraw = function (base, groups, ptr) {
    const gl = this.gl, b = this.scene.bf, R = this.bfR;
    if (!this.vecProg) { // shared samplers keep the direct program's units (its bound textures stay valid); our own go after them
      const vp = this.vecProg = new Prog(gl, SH.VEC_VS, SH.VEC_FS, 'vector impostors'); vp.seen = 0;
      let top = Math.max(-1, ...Object.values(base.units));
      for (const nm of Object.keys(vp.units)) vp.units[nm] = nm in base.units ? base.units[nm] : ++top;
    }
    const vp = this.vecProg;
    if (!base.rec) { base.startLog(); vp.seen = 0; }
    gl.useProgram(vp.p);
    if (vp.logOf !== base.rec) { vp.logOf = base.rec; vp.seen = 0; }
    for (const [k, [ty, x, sq]] of base.rec) if (sq > vp.seen) { if (ty) vp.tex(k, x); else vp.set(k, x); }
    vp.seen = base.seq;
    vp.tex('uVecShapes', this.vecT).set('uVecPush', VEC.push);
    gl.bindVertexArray(R.leafVao); gl.bindBuffer(gl.ARRAY_BUFFER, R.instBuf);
    for (const g of groups) {
      if (g.f !== 8) continue;
      const rg = this.vec.ranges[g.v] && this.vec.ranges[g.v][g.t - 5]; if (!rg || !rg.count) continue;
      vp.set('uVecStart', rg.start).set('uVecCount', rg.count).set('uVecMpp', b.protos[g.v].params.leafSize / 16).set('uVecDab', VEC.dab[g.t - 5]);
      ptr(g.start, rg.count); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, g.n * rg.count); this.tris += 2 * rg.count * g.n;
    }
    gl.useProgram(base.p);
  };

  // ---- Zombie Lab actors: capsules (zombies, gun, hands, muzzle flash) handed over each frame as this.actors =
  // { data: Float32Array (5 texels per shape), n }; drawn with the direct program's state, after the trees
  P.actorDraw = function (base) {
    const gl = this.gl, A = this.actors;
    if (!this.actorProg) {
      const ap = this.actorProg = new Prog(gl, SH.ACTOR_VS, SH.ACTOR_FS, 'actors'); ap.seen = 0;
      let top = Math.max(-1, ...Object.values(base.units));
      for (const nm of Object.keys(ap.units)) ap.units[nm] = nm in base.units ? base.units[nm] : ++top;
      this.actorVao = gl.createVertexArray();
    }
    const ap = this.actorProg, rows = Math.max(1, Math.ceil(A.n * 5 / 1024));
    if (!this.actorT || this.actorRows < rows) {
      if (this.actorT) gl.deleteTexture(this.actorT);
      this.actorRows = Math.max(rows, 2); const t = this.actorT = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, 1024, this.actorRows);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    }
    if (A.uploaded !== A.seq) { // once per frame (both eyes share it)
      gl.bindTexture(gl.TEXTURE_2D, this.actorT); const need = rows * 1024 * 4;
      if (!this.actorBuf || this.actorBuf.length < need) this.actorBuf = new Float32Array(need);
      this.actorBuf.set(A.data.subarray(0, A.n * 20)); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1024, rows, gl.RGBA, gl.FLOAT, this.actorBuf.subarray(0, need));
      A.uploaded = A.seq;
    }
    if (!base.rec) { base.startLog(); ap.seen = 0; }
    gl.useProgram(ap.p);
    if (ap.logOf !== base.rec) { ap.logOf = base.rec; ap.seen = 0; }
    for (const [k, [ty, x, sq]] of base.rec) if (sq > ap.seen) { if (ty) ap.tex(k, x); else ap.set(k, x); }
    ap.seen = base.seq;
    ap.tex('uActShapes', this.actorT);
    gl.bindVertexArray(this.actorVao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, A.n); this.tris += 2 * A.n; this.actorFrames = (this.actorFrames || 0) + 1;
    gl.useProgram(base.p);
  };

  // ---- textures for the direct mode
  P.bfEnsureTex = function () {
    if (this.bfT) return this.bfT;
    const gl = this.gl, W = BF.atlasW, H = this.scene.bf.atlas.h; // atlas height follows the scene's prototype set
    const mipTex = (w, h, levels) => {
      const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, w, h);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAX_LEVEL, levels - 1]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      const fbs = []; for (let k = 0; k < levels; k++) { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, k); fbs.push(f); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { t, fbs };
    };
    const atlas = mipTex(W, H, 6), ground = mipTex(GROUND_N, GROUND_N, 4);
    const clip = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, clip); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, 1024, 1024, 2);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
    const clipFb = [0, 1].map((k) => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, clip, 0, k); return f; });
    const atlasBytes = Math.round(W * H * 4 * 4 / 3), groundBytes = Math.round(GROUND_N * GROUND_N * 4 * 4 / 3), clipBytes = 1024 * 1024 * 4 * 2;
    // impostor atlas: mip k = art level k + 1; one depth buffer the size of mip 0 serves all three levels
    const I = this.scene.bf.imp.ok === false ? { w: 4, h: 4 } : this.scene.bf.imp, impT = mipTex(I.w, I.h, BF.imp.levels); // too large for tall conifers: no impostors
    const impBytes = Math.round(I.w * I.h * 4 * (1 + 1 / 4 + 1 / 16));
    const CA = this.scene.bf.foliage.atlas, cluT = mipTex(CA.w, CA.h, 3), cluBytes = Math.round(CA.w * CA.h * 4 * (1 + 1 / 4 + 1 / 16));
    this.bfT = { atlas, ground, clip, clipFb, shTex: null, shFb: null, imp: { t: impT.t, fbs: impT.fbs, depth: null, w: I.w, h: I.h }, clu: { t: cluT.t, fbs: cluT.fbs, depth: null, w: CA.w, h: CA.h },
      atlasBytes, groundBytes, clipBytes, impBytes, cluBytes, bytes: atlasBytes + groundBytes + clipBytes + impBytes + cluBytes };
    return this.bfT;
  };
  P.bfFreeScratch = function () { // scratch chain and the prototypes' own shadow map exist only while the atlas bakes
    const gl = this.gl, s = this.bfScratch, T = this.bfT;
    if (T && T.shTex) { gl.deleteFramebuffer(T.shFb); gl.deleteTexture(T.shTex); T.shTex = T.shFb = null; }
    if (!s) return;
    s.fbs.forEach((f) => gl.deleteFramebuffer(f)); gl.deleteTexture(s.t); this.bfScratch = null;
  };
  P.bfProg = function (key, fs, vs) { this.bfLazy = this.bfLazy || {}; if (!this.bfLazy[key]) this.bfLazy[key] = new Prog(this.gl, vs, fs, key); return this.bfLazy[key]; };

  // ground: static chain levels 0..3 (uGMode 0) or a fine layer k (level k - 2), whole or in scissored strips
  P.bfGroundPass = function (S, ev, mode, L, fb, size, clipO, rects) {
    const gl = this.gl, b = this.scene.bf, gp = this.bfProg('battlefield ground bake', SH.BFG_FS, SH.FULL_VS);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, size, size);
    gp.use(); this.common(gp, S, { cam: [0, 0, 0], artPix: ev.artPix, pixAngle: ev.artPix, cellK: [1, 1] })
      .set('uFixedL', L).set('uGL', L).set('uGMode', mode).set('uGClipO', clipO || [0, 0]).set('uHMN', b.hm.n).set('uHMStep', BF.hmStep).tex('uHM', this.bfR.hm).set('uBakeLeafLv', -1);
    this.ugBind(gp).set('uEcoOn', this.ugEcoOn || 0);
    gl.bindVertexArray(this.emptyVao);
    if (!rects) { gl.drawArrays(gl.TRIANGLES, 0, 3); this.bfGroundTexels += size * size; return; }
    gl.enable(gl.SCISSOR_TEST);
    for (const [x, y, w, h] of rects) { gl.scissor(x, y, w, h); gl.drawArrays(gl.TRIANGLES, 0, 3); this.bfGroundTexels += w * h; }
    gl.disable(gl.SCISSOR_TEST);
  };
  const clipOrigin = (head, k) => { const tpm = 16 * 2 ** (2 - k); return [Math.floor(head.pos[0] * tpm / 16) * 16 - 512, Math.floor(-head.pos[2] * tpm / 16) * 16 - 512]; };
  // world texel range [a, a + len) -> layer rectangles along one axis (a layer slot is the world index mod 1024)
  const wrapSpans = (a, len) => { const s = a & 1023; return s + len <= 1024 ? [[s, len]] : [[s, 1024 - s], [0, len - (1024 - s)]]; };

  P.bfSurfStep = function (S, eyes, head) {
    const gl = this.gl, b = this.scene.bf, ev = eyes[0].v, T = this.bfEnsureTex(), opt = S.bfOpt || {};
    const sigA = JSON.stringify([S.mode, S.stages, S.hour, S.snow, S.overcast, S.harmony, S.palSize, S.levels, S.cluster, S.detail, S.dither, S.strokes, S.strokeScale, S.cacheScene, this.tod && this.tod.sunDir]);
    const ugOn = !!(this.bfR.ug && opt.understory !== false), L = (S.ug || {}).layers || {};
    if (ugOn) this.ugEnsure(S);
    this.ugEcoOn = ugOn && this.ugData ? 8 | (L.moss !== false ? 1 : 0) | (L.litter !== false ? 2 : 0) | (L.herb !== false ? 4 : 0) | (b.biome ? 16 : 0) : 0;
    const sigG = sigA + JSON.stringify([b.population, opt.vary !== false, this.ugEcoOn, this.ugEcoOn ? this.ugSig : 0]);
    let K = this.bfK;
    if (!K || K.sigA !== sigA) {
      const steps = []; for (let lv = 0; lv < 6; lv++) for (let v = 0; v < b.protos.length; v++) steps.push([v, lv]);
      const isteps = []; if (b.imp.ok !== false) for (let v = 0; v < b.protos.length; v++) for (let k = 0; k < BF.imp.levels; k++) isteps.push([v, k]);
      const csteps = []; for (let v = 0; v < b.protos.length; v++) for (let k = 0; k < 3; k++) csteps.push([v, k]);
      K = this.bfK = { sigA, sigG: null, steps, isteps, csteps, ci: 0, ii: 0, i: 0, gi: 0, ms: 0, atlasTexels: 0 }; this.bfImpReady = false; this.bfCluReady = false;
      this.bakeSky(S, ev);
      this.bfFreeScratch();
      // scratch mip chain for the atlas: prototypes accumulate here, a dilation pass copies each level into the atlas
      const W = BF.atlasW, H = b.atlas.h, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 6, gl.RGBA8, W, H);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_MAX_LEVEL, 5]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      const fbs = []; for (let k = 0; k < 6; k++) { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, k); gl.clearBufferfv(gl.COLOR, 0, new Float32Array(4)); fbs.push(f); }
      for (const f of T.atlas.fbs) { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.clearBufferfv(gl.COLOR, 0, new Float32Array(4)); }
      this.bfScratch = { t, fbs };
    }
    const gsteps = [['s', 0], ['s', 1], ['s', 2], ['s', 3], ['c', 0], ['c', 1]];
    if (K.sigG !== sigG) { K.sigG = sigG; K.gi = 0; this.bfClipO = null; }
    const t0 = performance.now(); this.bfGroundTexels = 0;
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    let done = 0; const per = S.surfPerFrame || 1;
    while (done < per && K.i < K.steps.length) { // prototype atlas: one prototype at one level per step
      const [v, lv] = K.steps[K.i++], pr = b.protos[v], O = b.bakeO, W = BF.atlasW >> lv, H = b.atlas.h >> lv;
      const c = [O[0], O[1] + pr.height * 0.5, O[2]], e = Math.max(pr.radius, pr.height) * 1.15, sun = this.tod.sunDir;
      const up = Math.abs(sun[1]) > 0.98 ? [0, 0, 1] : [0, 1, 0];
      const vp = m4.mul(m4.ortho(-e, e, -e, e, 1, 160), m4.lookAt(v3.add(c, v3.scale(sun, 70)), c, up));
      this.bfOnly = { v };
      if (!T.shTex) { T.shTex = this.texture(2048, 2048, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null, gl.NEAREST); T.shFb = this.fbo([], T.shTex); }
      this.renderDepth(T.shFb, 2048, vp); // the prototype's own shadow (it is baked alone)
      gl.disable(gl.DEPTH_TEST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.bfScratch.fbs[lv]); gl.viewport(0, 0, W, H);
      const bp = this.prog.sbake.use(), keep = [this.shadowTex, this.lightVP];
      this.shadowTex = T.shTex; this.lightVP = vp;
      this.common(bp, S, { cam: [0, 0, 0], artPix: ev.artPix, pixAngle: ev.artPix, cellK: [1, 1] })
        .set('uBakeTo', 1).set('uBakeLv', lv).set('uBakeDst', [W, H]).set('uFixedL', lv - 2).set('uBakeLeafLv', Math.min(lv, 3)).set('uBakeEye', c).set('uVP', IDENT)
        .set('uPalOvr', pr.palOvr || [0, 0]); // species ramps for conifer needles and bark (0: the slot's own palette)
      [this.shadowTex, this.lightVP] = keep;
      this.drawScene();
      bp.set('uBakeTo', 0).set('uPalOvr', [0, 0]); this.bfOnly = null;
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.atlas.fbs[lv]); gl.viewport(0, 0, W, H);
      this.prog.sdil.use().tex('uSrc', this.bfScratch.t).set('uSrcLv', lv);
      gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
      K.atlasTexels += W * H / b.protos.length; done++;
      if (K.i >= K.steps.length) this.bfFreeScratch();
    }
    while (done < per && K.i >= K.steps.length && K.ci < K.csteps.length) { // foliage clusters: one prototype at one level per step
      const [v, k] = K.csteps[K.ci++]; this.bfCluBake(S, T, v, k); done++;
      if (K.ci >= K.csteps.length) { this.bfCluReady = true; this.bfBakeDepth(T.clu, false); }
    }
    while (done < per && K.ci >= K.csteps.length && K.ii < K.isteps.length) { // impostors: each prototype from 48 directions, one art level per step
      const [v, k] = K.isteps[K.ii++]; this.bfImpBake(S, T, v, k); done++;
      if (K.ii >= K.isteps.length) { this.bfImpReady = true; this.bfImpDepth(false); }
    }
    while (done < per && K.ci >= K.csteps.length && K.ii >= K.isteps.length && K.gi < gsteps.length) { // ground: uses the full-population shadow map
      const [kind, k] = gsteps[K.gi++];
      if (kind === 's') this.bfGroundPass(S, ev, 0, k, T.ground.fbs[k], GROUND_N >> k);
      else { const o = clipOrigin(head, k); this.bfClipO = this.bfClipO || [null, null]; this.bfClipO[k] = o; this.bfGroundPass(S, ev, 1, k - 2, T.clipFb[k], 1024, o); }
      done++;
    }
    // visibility-driven impostors (experiment): once the atlas is complete, one prototype per frame (16 directions x 3 levels,
    // colour then normal); only while bfOpt.vimp is on, so the other modes bake and draw exactly as before
    if ((opt.vimp === true || S.vimpWarm === true) && K.gi >= gsteps.length && done < per) { if (this.vimpStep(S, sigA)) done++; }
    // vector impostors (experiment): shapes and tones from the finished atlas, once per atlas signature, only while bfOpt.vec is on
    if ((opt.vec === true || S.vecWarm === true) && K.i >= K.steps.length && this.vecSig !== sigA && done < per) { this.vecSig = sigA; this.vecReady = false; this.vecBuild(S); done++; }
    // after the bake: the fine layers follow the viewer, refreshing only the strips that came into range
    if (K.gi >= gsteps.length && this.bfClipO && !(this.bfDiag || {}).freezeStrips) {
      for (let k = 0; k < 2; k++) {
        const o = this.bfClipO[k], n = clipOrigin(head, k); if (o[0] === n[0] && o[1] === n[1]) continue;
        const dx = n[0] - o[0], dy = n[1] - o[1], rects = [];
        if (Math.abs(dx) >= 1024 || Math.abs(dy) >= 1024) rects.push([0, 0, 1024, 1024]);
        else {
          if (dx) for (const [s, l] of wrapSpans(dx > 0 ? o[0] + 1024 : n[0], Math.abs(dx))) rects.push([s, 0, l, 1024]);
          if (dy) for (const [s, l] of wrapSpans(dy > 0 ? o[1] + 1024 : n[1], Math.abs(dy))) rects.push([0, s, 1024, l]);
        }
        this.bfClipO[k] = n; this.bfGroundPass(S, ev, 1, k - 2, T.clipFb[k], 1024, n, rects);
      }
    }
    if (done && (S.profile || K.gi >= gsteps.length)) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    if (done) K.ms += performance.now() - t0;
    K.groundTexels = (K.groundTexels || 0) + this.bfGroundTexels;
    return { done: K.i + K.ci + K.ii + K.gi, total: K.steps.length + K.csteps.length + K.isteps.length + gsteps.length, ms: K.ms, surface: true, groundUpdate: this.bfGroundTexels };
  };
  // one impostor level of one prototype: 16 azimuths x 3 elevations, orthographic, shaded by the direct shader itself
  // (so impostor texels are exactly what the cards and bark show at that art level), without haze; alpha marks foliage
  // impostor depth: one renderbuffer per mip level (WebGL 2 needs attachments of equal size); exists only while baking
  P.bfBakeDepth = function (A, on) { // A: { fbs, w, h, depth }; adds/removes its bytes from the texture total
    const gl = this.gl, bytes = Math.round(A.w * A.h * 4 * (1 + 1 / 4 + 1 / 16));
    if (on && !A.depth) {
      A.depth = A.fbs.map((f, k) => { const d = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, d); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, A.w >> k, A.h >> k);
        gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d); return d; });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); this.bfT.bytes += bytes;
    } else if (!on && A.depth) {
      A.fbs.forEach((f) => { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, null); });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); A.depth.forEach((d) => gl.deleteRenderbuffer(d)); A.depth = null; this.bfT.bytes -= bytes;
    }
  };
  P.bfImpDepth = function (on) { this.bfBakeDepth(this.bfT.imp, on); };
  // foliage clusters of one prototype (all three levels) at cluster-atlas mip k = sprite level k + 1: each cluster's member
  // cards, orthographic along the cluster normal from outside the crown, shaded by the direct shader (no haze)
  P.bfCluBake = function (S, T, v, k) {
    const gl = this.gl, b = this.scene.bf, R = this.bfR, pr = b.protos[v], F = pr.fol, O = b.bakeO, A = T.clu, dp = this.prog.direct.use(), D = 1000;
    this.bfBakeDepth(A, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, A.fbs[k]); gl.enable(gl.SCISSOR_TEST); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
    writeInst(R.instOne, 0, { pos: O, scale: 1, turn: 0, mirror: 0, tint: 0 }, false);
    gl.bindBuffer(gl.ARRAY_BUFFER, R.instBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, R.instOne); this.bfUploaded = 'one';
    const keepLod = S.lodOrigin, foot = 0.78 * F.mpp * 2 ** (k + 1); // leaf level k + 1 for every card size (0.8 .. 1.25 x leafSize)
    this.common(dp, S, { cam: O, artPix: foot / D, pixAngle: foot / D, cellK: [1, 1] });
    const sun = this.tod ? this.tod.sunDir : [0, 1, 0];
    dp.tex('uAtlas', T.atlas.t).tex('uGroundS', T.ground.t).tex('uClip', T.clip).tex('uImp', T.atlas.t).tex('uClu', T.atlas.t).set('uClipO', NOCLIP)
      .set('uAlign', 0).set('uImpBake', 1).set('uBakeTo', 0).set('uDebug', 0).set('uProbe', 0).set('uLeafCols', BF.leafCols)
      .set('uMirrorN', v3.norm([-sun[2], 0, sun[0]])).tex('uCards', R.cards).tex('uCardIdx', R.idx).tex('uHulls', R.hulls).tex('uCluRec', R.cluRec)
      .set('uBfPass', 2).set('uUseIdx', 1).set('uTight', 0).set('uLeafScale', 1);
    gl.bindVertexArray(R.leafVao);
    for (const L of F.clu) for (const c of L) {
      const x0 = c.x >> k, y0 = c.y >> k, w = c.tw >> k, h = c.th >> k;
      gl.viewport(x0, y0, w, h); gl.scissor(x0, y0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const C = v3.add(O, c.c), eye = v3.add(C, v3.scale(c.N, D));
      const vp = m4.mul(m4.ortho(-c.hw, c.hw, -c.hh, c.hh, D - c.d[1] - 0.5, D - c.d[0] + 0.5), m4.lookAt(eye, C, c.B));
      S.lodOrigin = eye;
      dp.set('uVP', vp).set('uViewport', [x0, y0, w, h]).set('uCam', eye).set('uLodOrigin', eye).set('uIdxStart', c.memberStart).set('uCardCount', c.members);
      gl.vertexAttribPointer(12, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribPointer(13, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(12, 65536); gl.vertexAttribDivisor(13, 65536);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, c.members);
    }
    S.lodOrigin = keepLod;
    dp.set('uImpBake', 0).set('uUseIdx', 0); gl.bindVertexArray(null);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };
  P.bfImpBake = function (S, T, v, k) {
    const gl = this.gl, b = this.scene.bf, I = BF.imp, c = b.imp.cells[v], n = c.n >> k, rho = c.rho, O = b.bakeO;
    this.bfImpDepth(true);
    const C = [O[0], O[1] + c.cy, O[2]], texel = (1 << k) / I.tpm, dp = this.prog.direct.use(), BT = this.bfT;
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.imp.fbs[k]); gl.enable(gl.SCISSOR_TEST); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
    dp.tex('uAtlas', BT.atlas.t).tex('uGroundS', BT.ground.t).tex('uClip', BT.clip).tex('uImp', BT.atlas.t).tex('uClu', BT.atlas.t).set('uClipO', NOCLIP);
    this.bfOnly = { v };
    I.els.forEach((eDeg, ei) => {
      for (let a = 0; a < I.dirs; a++) {
        const th = a * Math.PI * 2 / I.dirs, e = eDeg * Math.PI / 180, dir = [Math.cos(e) * Math.sin(th), Math.sin(e), Math.cos(e) * Math.cos(th)];
        const x0 = (c.x + a * c.n) >> k, y0 = (c.y + ei * c.n) >> k;
        gl.viewport(x0, y0, n, n); gl.scissor(x0, y0, n, n); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        const eye = v3.add(C, v3.scale(dir, rho * 3)), vp = m4.mul(m4.ortho(-rho, rho, -rho, rho, rho, rho * 5), m4.lookAt(eye, C, [0, 1, 0]));
        // shading viewer at the orthographic eye; the pixel angle is set so the art level follows this level's texel size
        // (a viewer far along the direction picks levels past what bark stores, and trunks bake flat grey)
        const keepLod = S.lodOrigin; S.lodOrigin = eye;
        this.common(dp, S, { cam: eye, artPix: texel / (rho * 3), pixAngle: texel / (rho * 3), cellK: [1, 1] })
          .set('uVP', vp).set('uViewport', [x0, y0, n, n]).set('uAlign', 0).set('uImpBake', 1).set('uBakeTo', 0).set('uDebug', S.impDebug ? 15 : 0).set('uProbe', 0).set('uLeafCols', BF.leafCols);
        this.drawScene(); S.lodOrigin = keepLod;
      }
    });
    dp.set('uImpBake', 0); this.bfOnly = null;
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };
  // ---- visibility-driven impostors: the eye-level sprite atlas (colour rows, then the same layout again for normal + rim)
  P.vimpEnsureTex = function (withN) { // withN: also the normal rows (bfOpt.vimpRelight)
    if (this.vimpT && this.vimpT.withN === withN) return this.vimpT;
    if (this.vimpT) { const gl = this.gl, A = this.vimpT; this.bfBakeDepth(A, false); A.fbs.forEach((f) => gl.deleteFramebuffer(f)); gl.deleteTexture(A.t); this.bfT.bytes -= A.bytes; this.vimpT = null; }
    const gl = this.gl, L = this.scene.bf.vimp, lv = BF.vimp.levels, H = L.h * (withN ? 2 : 1), t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, lv, gl.RGBA8, L.w, H);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAX_LEVEL, lv - 1]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const fbs = []; for (let k = 0; k < lv; k++) { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, k); gl.clearBufferfv(gl.COLOR, 0, new Float32Array(4)); fbs.push(f); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const bytes = Math.round(L.w * H * 4 * (1 + 1 / 4 + 1 / 16));
    this.vimpT = { t, fbs, w: L.w, h: H, depth: null, bytes, withN }; this.bfT.bytes += bytes; this.bfT.vimpBytes = bytes;
    return this.vimpT;
  };
  // one bake step: prototype v, every direction and level (and its normal rows with bfOpt.vimpRelight). A new atlas
  // signature (time of day, palette, art settings) starts a rebake from the new atlas, one prototype per frame; the old
  // sprites stay in use meanwhile. Returns true when it baked. S.vimpFreeze (test only): keep the sprites through a change.
  P.vimpStep = function (S, sig) {
    const b = this.scene.bf; if (!b.vimp || !b.vimp.ok) return false;
    const withN = (S.bfOpt || {}).vimpRelight === true; sig += withN ? '|n' : '';
    if (this.vimpT && this.vimpT.withN !== withN) { this.vimpK = null; this.vimpSunV = null; this.vimpReady = false; }
    let V = this.vimpK;
    if (!V || V.sig !== sig) {
      if (V && S.vimpFreeze && this.vimpReady) return false;
      V = this.vimpK = { sig, i: 0, ms: 0, steps: b.protos.map((_, v) => v) };
      if (!this.vimpSunV) this.vimpReady = false;
    }
    if (V.i >= V.steps.length) return false;
    const t0 = performance.now(); this.vimpEnsureTex(withN); this.vimpBake(S, V.steps[V.i++], withN);
    if (V.i >= V.steps.length) { this.vimpReady = true; this.bfBakeDepth(this.vimpT, false); V.done = true; }
    V.ms += performance.now() - t0;
    return true;
  };
  P.vimpBake = function (S, v, withN) {
    const gl = this.gl, b = this.scene.bf, I = BF.vimp, L = b.vimp, c = L.cells[v], O = b.bakeO, VT = this.vimpT, BT = this.bfT, rho = c.rho;
    this.bfBakeDepth(VT, true);
    const C = [O[0], O[1] + c.cy, O[2]], dp = this.prog.direct.use(), e = c.el * Math.PI / 180, sun = this.tod ? this.tod.sunDir : [0, 1, 0];
    gl.enable(gl.SCISSOR_TEST); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
    dp.tex('uAtlas', BT.atlas.t).tex('uGroundS', BT.ground.t).tex('uClip', BT.clip).tex('uImp', BT.atlas.t).tex('uClu', BT.atlas.t).set('uClipO', NOCLIP);
    this.bfOnly = { v };
    for (let k = 0; k < I.levels; k++) for (const pass of withN ? [1, 2] : [1]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, VT.fbs[k]); const n = c.n >> k, texel = (1 << k) / I.tpm;
      for (let a = 0; a < I.dirs; a++) {
        const th = a * Math.PI * 2 / I.dirs, dir = [Math.cos(e) * Math.sin(th), Math.sin(e), Math.cos(e) * Math.cos(th)];
        const x0 = (c.x + a * c.n) >> k, y0 = (c.y + (pass === 2 ? L.h : 0)) >> k;
        gl.viewport(x0, y0, n, n); gl.scissor(x0, y0, n, n); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        const eye = v3.add(C, v3.scale(dir, rho * 3)), vp = m4.mul(m4.ortho(-rho, rho, -rho, rho, rho, rho * 5), m4.lookAt(eye, C, [0, 1, 0]));
        const keepLod = S.lodOrigin; S.lodOrigin = eye;
        this.common(dp, S, { cam: eye, artPix: texel / (rho * 3), pixAngle: texel / (rho * 3), cellK: [1, 1] })
          .set('uVP', vp).set('uViewport', [x0, y0, n, n]).set('uAlign', 0).set('uImpBake', pass).set('uVimpC', [...C, rho]).set('uBakeTo', 0).set('uDebug', 0).set('uProbe', 0).set('uLeafCols', BF.leafCols);
        this.drawScene(); S.lodOrigin = keepLod;
      }
    }
    dp.set('uImpBake', 0); this.bfOnly = null;
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST);
    // the silhouette's extent over all 16 directions (level 0, read back once per bake): the drawn quad covers only that
    const W = c.n * I.dirs, px = new Uint8Array(W * c.n * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, VT.fbs[0]); gl.readPixels(c.x, c.y, W, c.n, gl.RGBA, gl.UNSIGNED_BYTE, px);
    let x0 = c.n, x1 = -1, y0 = c.n, y1 = -1;
    for (let y = 0; y < c.n; y++) for (let x = 0; x < W; x++) if (px[(y * W + x) * 4 + 3] >= 77) { const u = x % c.n; if (u < x0) x0 = u; if (u > x1) x1 = u; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const m = (t) => t / I.tpm - rho; // texel edge -> metres from the crown centre (one texel of margin each side)
    (this.vimpBox = this.vimpBox || [])[v] = x1 < 0 ? [0, 0, 0, 0] : [m(Math.max(0, x0 - 1)), m(Math.min(c.n, x1 + 2)), m(Math.max(0, y0 - 1)), m(Math.min(c.n, y1 + 2))];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    (this.vimpSunV = this.vimpSunV || [])[v] = [...sun];
  };
  // fragment counters: render the frame twice with additive per-category counts (R ground, G bark, B leaves) and read them back.
  // raster = every fragment rasterised (no depth test): an upper bound on shader invocations.
  // out = fragments that pass the depth test and every discard (front to back, as drawn): the lower bound.
  P.bfCountFragments = function (views, S) {
    const gl = this.gl, keep = S.debug, res = {};
    for (const [k, d] of [['raster', 30], ['out', 31], ['survive', 32]]) {
      S.debug = d; const info = this.render(views, null, S); S.debug = keep;
      const T = this.targets, w = info.w, h = info.h, px = new Uint8Array(w * h * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.cfb); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const c = { ground: 0, bark: 0, leaves: 0, understory: 0, covered: 0 };
      for (let i = 0; i < px.length; i += 4) { c.ground += px[i]; c.bark += px[i + 1]; c.leaves += px[i + 2]; c.understory += px[i + 3]; if (px[i] + px[i + 1] + px[i + 2] + px[i + 3]) c.covered++; }
      c.pixels = w * h; res[k] = c;
    }
    this.render(views, null, S); // leave a normal frame in the targets
    return res;
  };
  P.bfClipUniform = function () { const o = this.bfClipO; return o && o[0] && o[1] ? [...o[0], ...o[1]] : NOCLIP; };

  P.bfSetPopulation = function (n) {
    if (!this.scene.bf) return;
    this.scene.bf.population = n; this.bfUploaded = null; this.bfAllKey = null;
    this.renderTop(); if (this.tod) this.renderShadow(this.tod);
  };
  P.bfTexBytes = function () { return (this.bfT ? this.bfT.bytes : 0) + (this.bfR ? this.bfR.texBytes : 0) + (this.bfScratch ? this.bfT.atlasBytes : 0) + (this.bfT && this.bfT.shTex ? 2048 * 2048 * 4 : 0); };
}
