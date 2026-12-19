// Sumi-e foliage from the botanical structure (experiment): in sumi-e mode, broadleaf crowns are painted as ink blots
// generated from the tree's own branching hierarchy instead of thousands of leaf cards.
//
// A painter needs very few marks for a tree: the trunk and main limbs as strokes, and one blot for each mass of foliage,
// darker where the mass is deep or shaded, broken at the edge, with paper left between masses. The generator already
// holds that composition: primary limbs -> masses -> clumps (one per twig tip) -> tufts. One blot per clump near the
// viewer, a few per limb further out, the crown as three masses far away:
//   B0  one blot per clump, plus the stray tufts that break the outline (near)
//   B1  clumps merged in threes along each primary limb, half the strays (mid)
//   B2  about one blot per eight clumps of a limb: the limb's mass (far)
//   B3  the crown as three masses, plus trunk and primary limbs as strokes (where no bark is drawn: impostor distance)
// Every blot sits at its real place in the crown, turned toward the head (one plane for both eyes) and pushed to the front
// of its sphere, so parallax, overlap and stereo depth come from the structure itself. Nothing is baked into textures:
// the mark table is a few kilobytes and the fragment program is a dozen lines of ink, with no atlas reads.
import { v3 } from './math.js';
import { PAPER } from './sumie.js';
import * as SH from './shaders.js';

export const BLOT = { levels: 4, names: ['B0 clumps', 'B1 clump groups', 'B2 limb masses', 'B3 crown'], texels: 3,
  // forest foliage tier (bfFrame group code f) -> blot level
  levelOf: { 0: 0, 1: 0, 2: 1, 4: 1, 5: 1, 6: 2, 7: 2, 8: 2, 3: 3 } };

function kmeans(pts, k, iters = 10) {
  if (pts.length <= k) return pts.map((_, i) => i);
  const cen = [pts[0]];
  while (cen.length < k) { let best = pts[0], bd = -1; for (const p of pts) { let d = Infinity; for (const c of cen) d = Math.min(d, v3.len(v3.sub(p, c))); if (d > bd) { bd = d; best = p; } } cen.push(best); }
  let as = [];
  for (let it = 0; it < iters; it++) {
    as = pts.map((p) => { let bi = 0, bd = Infinity; cen.forEach((c, i) => { const d = v3.len(v3.sub(p, c)); if (d < bd) { bd = d; bi = i; } }); return bi; });
    for (let i = 0; i < k; i++) { const m = pts.filter((_, j) => as[j] === i); if (m.length) cen[i] = v3.scale(m.reduce((a, b) => v3.add(a, b), [0, 0, 0]), 1 / m.length); }
  }
  return as;
}
function simplify(pts, tol) { // Douglas-Peucker, keeps indices
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const rec = (a, b) => { let bi = -1, bd = tol; const ab = v3.sub(pts[b], pts[a]), L = v3.len(ab) || 1e-6;
    for (let i = a + 1; i < b; i++) { const ap = v3.sub(pts[i], pts[a]), t = Math.max(0, Math.min(1, v3.dot(ap, ab) / (L * L))), d = v3.len(v3.sub(ap, v3.scale(ab, t))); if (d > bd) { bd = d; bi = i; } }
    if (bi >= 0) { keep[bi] = 1; rec(a, bi); rec(bi, b); } };
  rec(0, pts.length - 1); return [...keep.keys()].filter((i) => keep[i]);
}

// mark table for every broadleaf prototype; others (conifers, logs) keep their leaf cards
export function buildBlots(b) {
  const recs = [], ranges = [], stats = [], t0 = performance.now();
  for (let v = 0; v < b.protos.length; v++) {
    const pr = b.protos[v], G = pr.gen, rv = []; ranges.push(rv);
    if (!G || pr.form !== 'broadleaf' || !G.fol || !G.fol.clumps.length) { for (let l = 0; l < BLOT.levels; l++) rv.push({ start: 0, count: 0 }); stats.push(null); continue; }
    const { sk, fol, g0 } = G, L = (q) => [q[0], q[1] - g0, q[2]];
    // each clump: centre and extent from its tufts, exposure (occ: 1 open, 0.4 buried), outward normal, limb
    const byClump = new Map(); for (const tf of fol.tufts) { if (!byClump.has(tf.clump)) byClump.set(tf.clump, []); byClump.get(tf.clump).push(tf); }
    const cl = [], strays = [];
    for (const [c, ts] of byClump) {
      const body = ts.filter((t) => !t.stray); for (const t of ts) if (t.stray) strays.push(t);
      if (!body.length) continue;
      const ctr = v3.scale(body.reduce((s, t) => v3.add(s, t.p), [0, 0, 0]), 1 / body.length);
      let r = 0; for (const t of body) r = Math.max(r, v3.len(v3.sub(t.p, ctr)) + t.r);
      cl.push({ c: ctr, r: r * 0.58, n: c.massN, occ: body.reduce((s, t) => s + t.occ, 0) / body.length, primary: c.primary });
    }
    let yLo = Infinity, yHi = -Infinity; for (const c of cl) { yLo = Math.min(yLo, c.c[1] - c.r); yHi = Math.max(yHi, c.c[1] + c.r); }
    const hf = (y) => Math.max(0, Math.min(1, (y - yLo) / Math.max(yHi - yLo, 0.1)));
    let seed = v * 0.137;
    const blot = (c, r, n, occ) => { seed = (seed + 0.618034) % 1; return { k: 0, c: L(c), r, n, occ, s: seed, h: hf(c[1]) }; };
    const merge = (m, shrink) => { const c = v3.scale(m.reduce((s, q) => v3.add(s, q.c), [0, 0, 0]), 1 / m.length);
      let r = 0; for (const q of m) r = Math.max(r, v3.len(v3.sub(q.c, c)) + q.r);
      const n = v3.norm(m.reduce((s, q) => v3.add(s, q.n), [0, 0, 0])), occ = m.reduce((s, q) => s + q.occ, 0) / m.length;
      return blot(c, r * shrink, n, occ); };
    const byLimb = (div, shrink) => { const out = [];
      for (const prim of new Set(cl.map((c) => c.primary))) { const cs = cl.filter((c) => c.primary === prim), k = Math.max(1, Math.round(cs.length / div)), as = kmeans(cs.map((c) => c.c), k);
        for (let i = 0; i < k; i++) { const m = cs.filter((_, j) => as[j] === i); if (m.length) out.push(merge(m, shrink)); } }
      return out; };
    const strokes = (pred, tol) => { const out = [];
      for (const br of sk.branches) { if (br.root || !pred(br)) continue; const idx = simplify(br.pts, tol);
        for (let j = 0; j + 1 < idx.length; j++) out.push({ k: 1, a: L(br.pts[idx[j]]), b: L(br.pts[idx[j + 1]]), ra: br.rad[idx[j]], rb: br.rad[idx[j + 1]], s: (seed = (seed + 0.618034) % 1) }); }
      return out; };
    const levels = [
      [...cl.map((c) => blot(c.c, c.r, c.n, c.occ)), ...strays.map((t) => blot(t.p, t.r * 0.85, t.massN, t.occ))],
      [...byLimb(3, 0.62), ...strays.filter((_, i) => i % 2 === 0).map((t) => blot(t.p, t.r * 1.0, t.massN, t.occ))],
      byLimb(8, 0.6),
      [...strokes((br) => br.level <= 1, 0.4), ...(() => { const as = kmeans(cl.map((c) => c.c), 3), out = []; for (let i = 0; i < 3; i++) { const m = cl.filter((_, j) => as[j] === i); if (m.length) out.push(merge(m, 0.62)); } return out; })()],
    ];
    const st = { clumps: cl.length, strays: strays.length, cards: pr.cards, marks: [] };
    for (let l = 0; l < BLOT.levels; l++) { rv.push({ start: recs.length, count: levels[l].length }); recs.push(...levels[l]); st.marks.push(levels[l].length); }
    stats.push(st);
  }
  const T = BLOT.texels, rows = Math.max(1, Math.ceil(recs.length * T / 4096)), data = new Float32Array(4096 * rows * 4);
  recs.forEach((m, i) => { const o = i * T * 4;
    if (m.k === 0) data.set([...m.c, m.r, ...m.n, m.occ, 0, m.s, m.h, 0], o);
    else data.set([...m.a, m.ra, ...m.b, m.rb, 1, m.s, 0, 0], o); });
  return { data, rows, ranges, stats, count: recs.length, bytes: data.byteLength, ms: performance.now() - t0 };
}

// ---- shaders
export const INK_BLOT_VS = SH.BF_VS.slice(0, SH.BF_VS.indexOf('void main(){')) + `
uniform highp sampler2D uBlots; uniform int uBlotStart; uniform int uBlotCount; uniform vec3 uInkHead;
out vec2 vQ; flat out vec4 vM0; flat out vec4 vM1; flat out vec4 vM2; flat out vec3 vR; flat out vec3 vU; flat out vec3 vF;
vec4 mk(int i, int k){ int t = (uBlotStart + i) * 3 + k; return texelFetch(uBlots, ivec2(t % 4096, t / 4096), 0); }
void main(){
  int i = gl_InstanceID % uBlotCount; float sc = iTree0.w;
  vec4 a = mk(i, 0), b = mk(i, 1), c = mk(i, 2); vec2 q2 = QC[gl_VertexID % 6];
  vM2 = vec4(c.xyz, iTree1.z);
  if (c.x < 0.5) { // blot: a disc facing the head (one plane for both eyes), pushed to the front of its sphere
    vec3 C = iTree0.xyz + xf(a.xyz) * sc; float r = a.w * sc;
    vec3 q = normalize(uInkHead - C), R = normalize(cross(vec3(0.0, 1.0, 0.0), q)), U = cross(q, R);
    float h = 1.4; // margin for the ragged edge
    vW = C + q * r * 0.55 + (R * q2.x + U * q2.y) * r * h;
    vQ = q2 * h; vR = R; vU = U; vF = q;
    vM0 = vec4(C, r); vM1 = vec4(normalize(xf(b.xyz)), b.w);
  } else { // stroke (trunk, main limb): a ribbon along the axis, turned toward the head
    vec3 A = iTree0.xyz + xf(a.xyz) * sc, B = iTree0.xyz + xf(b.xyz) * sc;
    float ra = a.w * sc, rb = b.w * sc, len = max(length(B - A), 1e-4); vec3 Ax = (B - A) / len;
    vec3 q = normalize(uInkHead - (A + B) * 0.5), S = cross(Ax, q); float sl = length(S);
    S = sl > 1e-3 ? S / sl : normalize(cross(Ax, vec3(0.31, 0.0, 0.95)));
    float t = q2.y * 0.5 + 0.5, w = max(ra, rb) * 1.1;
    vW = A + Ax * len * t + S * q2.x * w;
    vQ = vec2(q2.x, t); vR = S; vU = Ax; vF = q;
    vM0 = vec4(A, ra / w); vM1 = vec4(B, rb / w); vM2.w = len;
  }
  gl_Position = uVP * vec4(vW, 1.0);
}`;

const FS_HEAD = SH.BF_DIRECT_FS.slice(0, SH.BF_DIRECT_FS.indexOf('\n', SH.BF_DIRECT_FS.indexOf('#define MAXB')) + 1);
export const INK_BLOT_FS = FS_HEAD + `
in vec3 vW; in vec2 vQ; flat in vec4 vM0; flat in vec4 vM1; flat in vec4 vM2; flat in vec3 vR; flat in vec3 vU; flat in vec3 vF;
uniform vec3 uCam; uniform vec3 uSunDir; uniform int uDebug; out vec4 frag;
` + PAPER + `
vec3 inkMix(float a, float dist, float y){ // the same atmosphere as the surfaces: ink dilutes with distance, low mist first
  float fade = exp(-max(dist - 4.0, 0.0) / (22.0 * uInkMist));
  fade *= mix(mix(0.45, 1.0, smoothstep(-1.2, 3.5, y - (uCam.y - 1.6))), 1.0, exp(-dist / 12.0));
  return mix(paperAt(normalize(vW - uCam)), INK, clamp(a * uInkDensity, 0.0, 1.0) * fade);
}
vec4 encD(vec3 W){ float dd = clamp(length(W - uCam) / 500.0, 0.0, 0.999999); vec3 e = fract(dd * vec3(1.0, 255.0, 65025.0)); e -= e.yzz * vec3(1.0 / 255.0, 1.0 / 255.0, 0.0); return vec4(e, 1.0); }
void main(){
  float dist = length(vW - uCam), a, s = vM2.y;
  if (vM2.x < 0.5) { // blot: a "dotted leaf" cluster of six round dabs (one centre, five around); their union is the scalloped edge
    vec2 p = vQ; float near = exp(-dist / (14.0 * uInkLod)), m = 1e9, km = 0.0;
    for (int k = 0; k < 6; k++) {
      float fk = float(k), an = fk * 1.2566 + s * 6.283, hk = fract(sin(fk * 12.9898 + s * 78.233) * 43758.5453);
      vec2 ck = k == 0 ? vec2(0.0, 0.08) : vec2(cos(an), sin(an) * 0.8) * (0.48 + 0.1 * hk);
      float d = length(p - ck) / (k == 0 ? 0.56 : 0.36 + 0.12 * hk);
      if (d < m) { m = d; km = hk; }
    }
    float edge = 1.0 + 0.2 * near * (nz(p * 5.0 + s * 97.0).r - 0.5); // brush hairs break the edge up close
    if (m > edge) discard;
    float rr = min(length(p), 1.0);
    // volume: the visible half of a sphere; light from the sun on the mass, darker underneath, deep in the crown and low down
    vec3 n = normalize(vR * p.x + vU * p.y + vF * sqrt(max(1.0 - rr * rr, 0.0)));
    float lit = dot(normalize(n * 0.6 + vM1.xyz * 0.4), uSunDir);
    float t = 0.4 - 0.3 * lit + 0.4 * (1.0 - vM1.w) + 0.18 * (1.0 - vM2.z) - 0.28 * p.y
            + 0.14 * (km - 0.5) + 0.25 * near * (nz(p * 2.2 + s * 31.0).g - 0.5);
    if (t < 0.22) discard; // the lit top of a cluster is left as paper (and whatever stands behind it)
    // a graded wash, not flat tones: pale where the brush was dry, pooling darker inside; paper grain shows through
    a = 0.22 + 0.66 * smoothstep(0.22, 0.85, t);
    a *= 0.86 + 0.28 * nz(p * 9.0 + s * 53.0).b;
    if (p.y < 0.0) a = min(1.0, a + 0.12 * smoothstep(edge - 0.2, edge, m)); // ink settles along the lower edge of each dab
  } else { // stroke: tapering, dry brush along the limb
    float w = mix(vM0.w, vM1.w, vQ.y);
    if (abs(vQ.x) > w) discard;
    float dry = nz(vec2(vQ.x * 9.0 / max(w, 0.05), vQ.y * vM2.w * 1.5) + s * 41.0).a;
    a = dry > 0.62 ? 0.3 : 0.88;
  }
  if (uDebug == 12) { frag = encD(vW); return; }
  frag = vec4(inkMix(a, dist, vW.y), 1.0);
}`;

// ---- install: build per scene, draw from bfDraw (sumi-e frame pass only)
export function installInkBlots(Renderer, Prog) {
  const P = Renderer.prototype;
  P.inkBlotReady = function () {
    const b = this.scene.bf; if (!b) return null;
    if (this.blots && this.blots.scene === b) return this.blots;
    const gl = this.gl, B = buildBlots(b); B.scene = b;
    if (this.blotT) gl.deleteTexture(this.blotT);
    const t = this.blotT = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 4096, B.rows, 0, gl.RGBA, gl.FLOAT, B.data);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    B.texBytes = 4096 * B.rows * 16;
    return (this.blots = B);
  };
  // does this group's tree have blots (its leaf cards / impostor are then skipped)?
  P.blotHas = function (g) { const B = this.blots; return !!(B && B.ranges[g.v] && B.ranges[g.v][BLOT.levelOf[g.f] ?? 0].count); };
  P.inkBlotDraw = function (base, groups, ptr) {
    const gl = this.gl, B = this.blots, R = this.bfR, E = this.inkEye; if (!B || !E) return;
    if (!this.blotProg) {
      const bp = this.blotProg = new Prog(gl, INK_BLOT_VS, INK_BLOT_FS, 'sumi-e blots');
      let top = Math.max(-1, ...Object.values(base.units)); for (const nm of Object.keys(bp.units)) bp.units[nm] = ++top; // keep the forest program's bound textures
    }
    const bp = this.blotProg.use(), k = this.inkK || {};
    bp.set('uVP', E.vpm).set('uCam', E.cam).set('uInkHead', this.inkHead).set('uSunDir', this.tod ? this.tod.sunDir : [0.3, 0.5, 0.8])
      .set('uMirrorN', this.bfMirrorN || [1, 0, 0]).set('uDebug', this.inkDebug | 0)
      .set('uInkGrain', k.grain ?? 1).set('uInkMist', k.mist ?? 1).set('uInkDensity', k.density ?? 1).set('uInkLod', k.lod ?? 1)
      .tex('uBlots', this.blotT).tex('uInkNoise', this.inkNoise);
    gl.bindVertexArray(R.leafVao); gl.bindBuffer(gl.ARRAY_BUFFER, R.instBuf);
    let marks = 0;
    for (const g of groups) {
      if (g.f === 3 && g.t === 4) continue;
      const rg = B.ranges[g.v] && B.ranges[g.v][BLOT.levelOf[g.f] ?? 0]; if (!rg || !rg.count) continue;
      bp.set('uBlotStart', rg.start).set('uBlotCount', rg.count);
      ptr(g.start, rg.count); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, g.n * rg.count); this.tris += 2 * rg.count * g.n; marks += rg.count * g.n;
    }
    this.blotMarks = marks;
    gl.useProgram(base.p);
  };
}
