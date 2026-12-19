// GLSL for the geometry-driven pixel-art pipeline.
// Stages:
//   GATHER  : geometry -> per-pixel surface record (material slot, LOD, art-texel coords,
//             normal, texel-centre shadow, AO, edge distances, environment). Packed into 4x RGBA8.
//   DECODE  : unpack that record (identical code used by the deferred and the forward paths).
//   ART     : the artistic material grammar: per-family functions that decide how a pixel
//             artist would draw this art-texel, plus illustrative lighting and palette mapping.
//   RESOLVE : deferred full-screen pass adding screen-space "strokes" anchored to world texels
//             (grass blades, water glints, reflections) and selective outlines.
import { SLOT } from './scene.js';
import { FAMILY, OVERLAY_ROWS } from './materials.js';
import { KINDS, MAXB } from './brushes.js';
import { packLeafSprites, SPRAY_BASE } from './leaves.js';
const LEAFU = packLeafSprites();

const defs = [
  ...Object.entries(SLOT).map(([k, v]) => `#define S_${k} ${v}`),
  ...Object.entries(FAMILY).map(([k, v]) => `#define F_${k.toUpperCase()} ${v}`),
  ...Object.entries(OVERLAY_ROWS).map(([k, v]) => `#define PAL_${k.toUpperCase()} ${v}`),
  ...KINDS.map((k, i) => `#define BK_${k.toUpperCase()} ${i}`), `#define MAXB ${MAXB}`,
].join('\n');
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler3D;
${defs}
`;

const COMMON = `
uint hu(uint x){ x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float h1(ivec2 p){ return float(hu(uint(p.x) * 1973u + hu(uint(p.y) * 9277u + 26699u)) & 0xffffffu) / 16777216.0; }
float h1s(ivec2 p, int s){ return h1(p + ivec2(s * 7919, s * 1047)); }
// foliage card mask (approach B): authored leaf-cluster silhouette on a staggered 2x2 leaf lattice,
// evaluated identically in the G-pass and the shadow/depth pass
bool cardCut(vec2 uv, float rad, float tpm){
  vec2 t = floor(uv * tpm); float row = floor(t.y / 2.0), o = mod(row, 2.0);
  vec2 lc = vec2(floor((t.x + o) / 2.0), row);
  vec2 cc = vec2((lc.x + 0.5) * 2.0 - o, (lc.y + 0.5) * 2.0) / tpm;
  float d = length(cc) / rad, hh = h1(ivec2(lc) + ivec2(37, 11));
  return d + (hh - 0.5) * 0.5 > 0.8 || (d > 0.35 && hh < 0.1);
}
// authored leaf-cluster sprites (approach D): 2-bit roles, LOD levels 16/8/4/2 px (see leaves.js)
const uint LEAF[${LEAFU.length}] = uint[${LEAFU.length}](${LEAFU.map((u) => u + 'u').join(',')});
int leafRole(int spr, int lv, ivec2 p){
  int n = 16 >> lv; p = p & (n - 1);
  int base = spr * 30 + (lv == 0 ? 0 : (lv == 1 ? 16 : (lv == 2 ? 24 : 28)));
  return int((LEAF[base + p.y] >> uint(2 * p.x)) & 3u);
}
float vnoise(vec2 x){
  vec2 i = floor(x), f = x - i; vec2 u = f * f * (3.0 - 2.0 * f); ivec2 I = ivec2(i);
  float a = h1(I), b = h1(I + ivec2(1, 0)), c = h1(I + ivec2(0, 1)), d = h1(I + ivec2(1, 1));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
// cellular clusters in art-pixel space. scale = cell size (px). angular blends euclid -> angular metric.
// returns F1, F2 (px), cell hash, cell-centre offset y (cell units; <0 => pixel is on the upper side)
vec4 cells(vec2 p, vec2 scale, float angular, int seed){
  vec2 q = p / scale; vec2 i = floor(q); vec2 f = q - i;
  float F1 = 1e9, F2 = 1e9; ivec2 best = ivec2(0); vec2 bo = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 c = ivec2(i) + ivec2(x, y);
    vec2 o = vec2(float(x), float(y)) + 0.15 + 0.7 * vec2(h1s(c, seed), h1s(c, seed + 1)) - f;
    vec2 d = o * scale;
    float dist = mix(length(d), max(abs(d.x), abs(d.y)) * 0.9 + 0.35 * min(abs(d.x), abs(d.y)), angular);
    if (dist < F1) { F2 = F1; F1 = dist; best = c; bo = o; } else if (dist < F2) { F2 = dist; }
  }
  return vec4(F1, F2, h1s(best, seed + 2), bo.y);
}
const int BAYER[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
float bayer(ivec2 p){ return (float(BAYER[(p.y & 3) * 4 + (p.x & 3)]) + 0.5) / 16.0; }
vec2 octEnc(vec3 n){
  n /= (abs(n.x) + abs(n.y) + abs(n.z));
  vec2 e = n.xy;
  if (n.z < 0.0) e = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
  return e;
}
vec3 octDec(vec2 e){
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
  return normalize(n);
}
`;

// ---------------------------------------------------------------- geometry VS
export const GEOM_VS = HEAD + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aN; layout(location=2) in vec3 aT;
layout(location=3) in vec3 aB; layout(location=4) in vec2 aUV; layout(location=5) in vec4 aFace;
layout(location=6) in vec3 aMisc;
// instanced leaf cards: one shared quad, per-instance centre+size, axes (+uv offset, occlusion), shading normal (+sprite)
layout(location=7) in vec4 iPos; layout(location=8) in vec4 iT; layout(location=9) in vec4 iB; layout(location=10) in vec4 iN;
uniform mat4 uVP; uniform int uInst;
out vec3 vW; out vec3 vN; out vec3 vT; out vec3 vB; out vec2 vUV; out vec4 vFace;
flat out int vSlot; out float vAO; flat out float vSeed;
const vec2 QC[6] = vec2[6](vec2(-1, -1), vec2(1, -1), vec2(1, 1), vec2(-1, -1), vec2(1, 1), vec2(-1, 1));
void main(){
  if (uInst == 1) {
    vec2 c = QC[gl_VertexID % 6]; float sz = iPos.w;
    vec3 P = iPos.xyz + (iT.xyz * c.x + iB.xyz * c.y) * sz * 0.5;
    vW = P; vN = iN.xyz; vT = iT.xyz; vB = iB.xyz;
    vUV = vec2((c.x * 0.5 + 0.5) * 16.0 + iT.w, (c.y * 0.5 + 0.5) * 16.0) * (sz / 16.0);
    vFace = vec4(floor(iN.w), 0.0, 0.0, -(10.0 + sz)); vSlot = S_FOLIAGE; vAO = iB.w; vSeed = fract(iN.w);
    gl_Position = uVP * vec4(P, 1.0); return;
  }
  vW = aPos; vN = aN; vT = aT; vB = aB; vUV = aUV; vFace = aFace;
  vSlot = int(aMisc.x + 0.5); vAO = aMisc.y; vSeed = aMisc.z;
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

export const DEPTH_FS = HEAD + COMMON + `
in vec2 vUV; in vec4 vFace;
out vec4 o; void main(){
  if (vFace.w < -9.5) { float mpp = (-vFace.w - 10.0) / 16.0; if (leafRole(int(vFace.x + 0.5), 0, ivec2(floor(vUV / mpp))) == 0) discard; } // leaf-shaped shadows
  else if (vFace.w < 0.0 && cardCut(vUV, -vFace.w, 16.0)) discard;
  o = vec4(0.0); }`;

export const FULL_VS = HEAD + `
out vec2 vNdc;
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vNdc = p * 2.0 - 1.0; gl_Position = vec4(vNdc, 0.0, 1.0); }`;
// the G-buffer's depth into another target's depth buffer (actors drawn after the deferred resolve)
export const DEPTH_COPY_FS = HEAD + `
uniform sampler2D uDepth; out vec4 frag;
void main(){ gl_FragDepth = texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r; frag = vec4(0.0); }`;
// the same full-screen triangle on the far plane: drawn after the scene with depth test LEQUAL it shades only the pixels nothing covered
export const FULL_FAR_VS = HEAD + `
out vec2 vNdc;
void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); vNdc = p * 2.0 - 1.0; gl_Position = vec4(vNdc, 1.0, 1.0); }`;

const VARYINGS_IN = `
in vec3 vW; in vec3 vN; in vec3 vT; in vec3 vB; in vec2 vUV; in vec4 vFace;
flat in int vSlot; in float vAO; flat in float vSeed;`;

// ---------------------------------------------------------------- shared uniforms
const UNI = `
uniform sampler2D uParams; uniform sampler2D uPal; uniform sampler2D uTiles;
uniform vec3 uSunDir; uniform float uSun; uniform float uTime; uniform float uWind; uniform float uSnow;
uniform int uLevels; uniform int uPalSize; uniform float uCluster; uniform float uDetail; uniform float uOutline;
uniform int uMode; uniform float uNight; uniform float uDitherG; uniform float uFireBoost; uniform float uAtmos;
uniform vec3 uCam; uniform float uPixAngle; uniform float uArtPix; uniform vec2 uCellK; uniform float uStrokeScale; uniform int uStages; // stage bits: 1 structure, 2 hierarchy, 4 composition, 8 sculpture, 16 brushes, 32 lighting, 64 abstraction
uniform vec3 uLightCol; uniform vec3 uSkyCol; uniform vec3 uBounceCol; uniform vec3 uHazeCol; uniform vec3 uHaze;
vec4 MP(int s, int i){ return texelFetch(uParams, ivec2(i, s), 0); }
int famOf(int s){ return int(MP(s, 5).x + 0.5); }
vec3 palC(int row, int i){ return texelFetch(uPal, ivec2(clamp(i, 0, 7), row), 0).rgb; }
float windWave(vec2 m){ return sin(dot(m, vec2(0.8, 0.6)) * 0.7 - uTime * 2.2 + vnoise(m * 0.25) * 3.0) * uWind; }
`;

// ---------------------------------------------------------------- GATHER (G-buffer construction)
const GATHER = `
uniform highp sampler3D uEmph; uniform vec3 uLodOrigin; uniform mat4 uLightVP; uniform sampler2D uShadowTex;
uniform mat4 uTopVP; uniform sampler2D uTopTex; uniform sampler2D uEnvA; uniform sampler2D uEnvB; uniform int uRoofBare;
uniform vec3 uFirePos; uniform int uFixedL; uniform mat4 uVP; uniform vec4 uViewport;
struct GOut { vec4 o0; vec4 o1; vec4 o2; vec4 o3; bool kill; };
float bedDip(vec2 xz){ return dot(xz, vec2(0.05, 0.035)) + (vnoise(xz * 0.03 + 7.0) - 0.5) * 5.0; }
GOut gather(vec3 W, vec3 Nin, vec3 T, vec3 B, vec2 UV, vec4 face, int slot, float vao){
  GOut g; g.kill = false;
  vec3 N = normalize(Nin);
  vec3 V = normalize(uCam - W);
  bool terrain = slot == S_TERRAIN;
  if (terrain) { // per-pixel planar projection by dominant axis (world anchored)
    vec3 an = abs(N);
    if (an.y > 0.6) { T = vec3(1, 0, 0); B = vec3(0, 0, -1); }
    else if (an.x > an.z) { T = vec3(0, 0, -sign(N.x)); B = vec3(0, 1, 0); }
    else { T = vec3(sign(N.z), 0, 0); B = vec3(0, 1, 0); }
    UV = vec2(dot(W, T), dot(W, B));
    // world-space bedding field: v follows folded strata, continuous across every terrain facet,
    // so beds run unbroken across the hillside (the texel grid itself is aligned to the beds)
    if (an.y <= 0.6) UV.y += bedDip(W.xz);
    face = vec4(499.0, 499.0, 999.0, 999.0);
  }
  int ps = terrain ? S_GRASS : slot;
  // ---- botanical canopy (structures 6 cards / 7 tufts): light the MASS first, the cluster second.
  // face carries the mass normal (tufts) or the card centre and -radius (cards).
  int st0 = terrain ? 0 : int(MP(slot, 6).x + 0.5);
  vec3 Ng = N; bool leaf = face.w < -9.5; bool card = face.w < 0.0 && !leaf; float cardR = -face.w;
  float leafSz = -face.w - 10.0; int leafSpr = int(face.x + 0.5);
  if (leaf) { Ng = normalize(cross(T, B)); face = vec4(499.0, 499.0, 999.0, 999.0); } // N = baked mass-coherent normal
  if (card || st0 == 7) {
    float relief = st0 >= 6 ? MP(slot, 7).x : 1.0;
    vec3 mN = card ? N : normalize(face.xyz);
    if (card) { // sphere-impostor normal across the card, facing the viewer's side of the card
      vec3 cn = normalize(cross(T, B)); if (dot(cn, V) < 0.0) cn = -cn;
      vec3 off = W - face.xyz;
      Ng = normalize(off + cn * sqrt(max(cardR * cardR - dot(off, off), 0.0)));
    } else { // world-anchored leaf lattice: planar projection by the tuft surface's dominant axis
      vec3 an = abs(Ng);
      if (an.y > 0.577) { T = vec3(1, 0, 0); B = vec3(0, 0, -sign(Ng.y)); }
      else if (an.x > an.z) { T = vec3(0, 0, -sign(Ng.x)); B = vec3(0, 1, 0); }
      else { T = vec3(sign(Ng.z), 0, 0); B = vec3(0, 1, 0); }
      UV = vec2(dot(W, T), dot(W, B));
    }
    N = normalize(mix(mN, Ng, relief));
    face = vec4(499.0, 499.0, 999.0, 999.0);
  }
  // ---- artistic LOD: choose art-texel density so one art pixel ~ one screen pixel.
  // Measured from a snapped origin shared by both eyes (stereo-consistent, no per-frame creep).
  float dist = length(W - uLodOrigin);
  float foot = max(dist, 0.05) * uArtPix; // artistic resolution, not framebuffer resolution
  int L = int(clamp(ceil(log2(foot * 16.0 * MP(ps, 2).w / uDetail) - 0.05), -2.0, 3.0)); // art texel >= ~1 screen px
  if (uFixedL > -50) L = uFixedL;
  float tpm = 16.0 * exp2(-float(L));
  int leafLv = 0;
  if (leaf) { // leaf cards: the art texel IS the sprite pixel at the LOD level that keeps it >= 1 screen px
    float mpp = leafSz / 16.0;
    leafLv = int(clamp(ceil(log2(foot / (mpp * uDetail)) - 0.05), 0.0, 3.0));
    tpm = exp2(-float(leafLv)) / mpp; L = leafLv - 1;
  }
  vec2 tx = floor(UV * tpm);
  vec2 d = (tx + 0.5) / tpm - UV;
  vec3 Wc = W + T * d.x + B * d.y; // world position of the art-texel centre
  vec2 euv = (Wc.xz + 48.0) / 96.0;
  vec4 A = texture(uEnvA, euv), Bm = texture(uEnvB, euv);
  float terrH = Bm.r * 32.0 - 4.0;
  int sl = slot;
  float n1 = 0.0;
  if (terrain) { // per-texel substance selection: irregular, deterministic boundaries
    n1 = vnoise(Wc.xz * 0.45) * 0.6 + vnoise(Wc.xz * 1.9) * 0.4;
    float slope = 1.0 - N.y;
    vec4 tq = uTopVP * vec4(Wc + N * 0.12, 1.0); vec3 tcq = tq.xyz / tq.w * 0.5 + 0.5; // sky exposure (same test as below)
    bool roofed = uRoofBare == 1 && all(greaterThan(tcq.xy, vec2(0.0))) && all(lessThan(tcq.xy, vec2(1.0))) && tcq.z > texture(uTopTex, tcq.xy).r + 0.002; // opt-in: tree canopies also roof the ground
    if (slope + n1 * 0.22 > 0.44) sl = S_CLIFF;
    else if (roofed) sl = n1 > 0.62 ? S_ROCK : S_DIRT; // under rock (caves, tunnels, arches): bare floor, no grass
    else if (Wc.y < 0.45 + (n1 - 0.5) * 0.5) sl = S_SAND;
    else if (A.g + (n1 - 0.5) * 0.55 > 0.5) sl = S_DIRT;
    else if (A.r < 0.25 && n1 > 0.78) sl = S_DIRT;
    else sl = S_GRASS;
  }
  int fam = int(MP(sl, 5).x + 0.5);
  // ragged foliage silhouettes, decided per art-texel (world anchored)
  if (fam == F_FOLIAGE && st0 == 7) { // tufts are built from leaves: silhouette and light both break per leaf
    float ndv = abs(dot(Ng, V)), th = 0.8 * MP(sl, 4).x + 0.1;
    float cs = max(2.5, MP(sl, 0).x * 1.6);
    vec4 lc = cells(tx + 0.5, vec2(cs, cs * 0.85), 0.35, 97);
    // whole leaves drop out toward the tuft's rim: a serrated, leaf-built outline
    if (ndv < th && (lc.z > ndv / th || (lc.y - lc.x < 0.6 && ndv < th * 0.5))) g.kill = true;
    // each leaf tilts its own way, so light bands follow leaf edges instead of polygon facets
    float lh = lc.z * 6.2831, tilt = 0.45 * MP(sl, 7).x + 0.12;
    N = normalize(N + (T * cos(lh) + B * sin(lh)) * tilt);
  } else if (fam == F_FOLIAGE && !card && !leaf) {
    float ndv = abs(dot(N, V)), th = 0.5 * MP(sl, 4).x + 0.05;
    if (ndv < th && h1(ivec2(tx)) > ndv / th) g.kill = true;
  }
  if (card && cardCut(UV, cardR, tpm)) g.kill = true;
  int leafR = leaf ? leafRole(leafSpr, leafLv, ivec2(tx)) : 0;
  if (leaf && leafR == 0) g.kill = true;
  if (leaf) { // a card seen edge-on drops out whole (never smears into streaks); threshold varies per card
    float cid = floor(tx.x / float(64 >> leafLv));
    if (abs(dot(Ng, V)) < 0.14 + 0.2 * h1(ivec2(int(cid), 977))) g.kill = true;
    if (length(W - uCam) < 0.6 + 0.5 * h1(ivec2(int(cid), 331))) g.kill = true; // near-camera fade (inside the crown)
  }
  if (card) { float cv = abs(dot(normalize(cross(T, B)), V)); if (cv < 0.3 && h1(ivec2(floor(tx / 2.0)) + ivec2(5, 77)) > cv / 0.3) g.kill = true; } // edge-on cards dissolve by leaf
  // texel-centre sun shadow (hard, pixel-stable)
  float ndl = dot(N, uSunDir);
  float shadow = 0.0;
  if (ndl > 0.0 || leaf) { // leaves are thin: sunlit from either side (transmission when lit from behind)
    vec4 lp = uLightVP * vec4(Wc + (leaf ? uSunDir * 0.08 : N * 0.06), 1.0);
    vec3 lc = lp.xyz / lp.w * 0.5 + 0.5;
    shadow = 1.0;
    if (all(greaterThan(lc.xy, vec2(0.0))) && all(lessThan(lc.xy, vec2(1.0))))
      shadow = lc.z - 0.0012 > texture(uShadowTex, lc.xy).r ? 0.0 : 1.0;
  }
  // sky exposure from a top-down depth map (snow, weathering)
  vec4 tp = uTopVP * vec4(Wc + N * 0.12, 1.0);
  vec3 tc = tp.xyz / tp.w * 0.5 + 0.5;
  float sky = tc.z <= texture(uTopTex, tc.xy).r + 0.002 ? 1.0 : 0.0;
  if (uRoofBare == 1 && (any(lessThan(tc.xy, vec2(0.0))) || any(greaterThan(tc.xy, vec2(1.0))))) sky = 1.0; // beyond the sky map (Terrain Lab backdrop): open sky
  // artistic AO
  float ground = max(Wc.y - terrH, 0.0);
  float ao = vao;
  if (terrain) ao *= 1.0 - Bm.g * 0.45;
  else if (fam != F_WATER && fam != F_FOLIAGE) ao *= mix(0.6, 1.0, smoothstep(0.0, 0.9, ground));
  // environment
  float wetNear = A.r * smoothstep(1.5, 0.05, Wc.y);
  float damp = clamp(A.r * 0.5 + wetNear * 0.7, 0.0, 1.0);
  float wear = fam == F_WATER ? A.b : A.g;
  float soot = A.a * smoothstep(5.0, 1.5, ground) * (terrain ? 0.7 : 1.0);
  if (Wc.y > 6.5) soot = 0.0;
  // edge distances (art px) at the texel centre
  vec2 fc = face.xy + d;
  float eTop = (face.w - fc.y) * tpm, eBot = fc.y * tpm, eSide = min(fc.x, face.z - fc.x) * tpm;
  if (leaf) eTop = float(leafR); // leaf role travels in the (otherwise unused) edge slot
  // point light from the brazier (banded later)
  vec3 toF = uFirePos - Wc; float fd = length(toF);
  float fl = max(0.0, 1.0 - fd / 9.0); fl *= fl * clamp(dot(N, toF / max(fd, 0.01)) * 0.7 + 0.35, 0.0, 1.0);
  if (fam == F_FIRE) fl = 0.0;
  fl *= 0.85 + 0.15 * floor(4.0 * (0.5 + 0.5 * sin(uTime * 7.0) * sin(uTime * 3.1))) / 4.0;
  // dither only where the illustrated light genuinely changes across the surface (curved & sunlit, or curving up/down)
  float curved = ((fwidth(max(ndl, 0.0)) * uCellK.y > 2e-4 && shadow > 0.5) || fwidth(N.y) * uCellK.y > 2e-4) ? 1.0 : 0.0;
  // canonical pixel: the one containing this art-texel's projected centre. Strokes root only there,
  // so each texel roots exactly one stroke regardless of sub-pixel camera motion.
  // stroke-root cell: coarsen the art grid until a cell spans >= 1 screen pixel on both axes
  float tpp = max(length(dFdx(UV)), length(dFdy(UV))) * tpm * max(uCellK.x, uCellK.y); // texels per artistic cell
  int rl = int(clamp(ceil(log2(max(tpp, 1e-3)) - 0.05), 0.0, 3.0));
  float cs = exp2(float(rl));
  vec2 cuv = (floor(tx / cs) + 0.5) * cs / tpm;
  vec3 Wcell = W + T * (cuv.x - UV.x) + B * (cuv.y - UV.y);
  vec4 cp = uVP * vec4(Wcell, 1.0);
  vec2 sp = (cp.xy / cp.w * 0.5 + 0.5) * uViewport.zw + uViewport.xy;
  float canon = all(equal(floor((sp - uViewport.xy) / uCellK), floor((gl_FragCoord.xy - uViewport.xy) / uCellK))) ? 1.0 : 0.0; // canonical artistic cell
  // ---- compositional emphasis at the texel centre: authored masks, architectural edges,
  // material boundaries, curvature, light and distance. Quantised to 4 bits (16 levels).
  float emph = 0.55;
  if ((uStages & 4) != 0) {
  float anch = texture(uEmph, vec3((Wc.x + 48.0) / 96.0, Wc.y / 24.0, (Wc.z + 48.0) / 96.0)).r;
  float edgeM = min(min(fc.x, face.z - fc.x), min(fc.y, face.w - fc.y));
  float bnd = smoothstep(0.8, 0.1, edgeM);
  if (terrain) { // proximity to a substance boundary (rock / soil / grass)
    float mg = 1.0 - N.y + n1 * 0.22 - 0.44;
    bnd = max(bnd, smoothstep(0.05, 0.0, abs(mg)) * 0.8);
    if (sl == S_CLIFF) anch = max(anch, 0.3 + 0.35 * smoothstep(0.1, 0.4, mg)); // exposed rock formations: steeper = stronger
  } else if (ground < 0.8) bnd = max(bnd, 0.6); // where architecture meets the ground
  if (sl == S_ROCK) anch = max(anch, 0.45); // free-standing outcrops / boulders
  emph = 0.1 + anch * 0.68 + bnd * 0.2 + curved * 0.08 + shadow * 0.08;
  emph = clamp(emph, 0.0, 1.0) * mix(0.3, 1.0, smoothstep(75.0, 20.0, dist));
  }
  // pack
  int Lp = L + 2;
  int fq = int(clamp(fl, 0.0, 1.0) * 3.0 + 0.5);
  vec2 on = octEnc(N) * 0.5 + 0.5;
  g.o0 = vec4(float(sl) / 255.0, float(Lp + 8 * int(canon) + 16 * rl + 64 * fq) / 255.0, floor(on * 255.0 + 0.5) / 255.0);
  uint u = uint(int(tx.x) + 32768) & 0xffffu, v = uint(int(tx.y) + 32768) & 0xffffu;
  g.o1 = vec4(float(u & 255u), float(u >> 8), float(v & 255u), float(v >> 8)) / 255.0;
  g.o2 = vec4(float(int(shadow) * 128 + int(curved) * 64 + int(clamp(ao, 0.0, 1.0) * 63.0)), clamp(floor(eTop), 0.0, 255.0),
              clamp(floor(eSide), 0.0, 255.0), clamp(floor(eBot), 0.0, 255.0)) / 255.0;
  g.o3 = vec4(floor(damp * 255.0 + 0.5), floor(wear * 255.0 + 0.5), float(int(sky) * 128 + int(clamp(soot, 0.0, 1.0) * 7.0 + 0.5) * 16 + int(emph * 15.0 + 0.5)),
              floor(clamp(ground / 8.0, 0.0, 1.0) * 255.0)) / 255.0;
  return g;
}`;

// ---------------------------------------------------------------- DECODE
const DECODE = `
struct S { int slot; int L; float tpm; ivec2 t; vec3 N; float shadow; float ao; float eTop; float eSide; float eBot;
  float damp; float wear; float sky; float soot; float ground; float fire; float curved; float canon; int rl; vec3 V; float dist; float E; };
S decode(vec4 a, vec4 b, vec4 c, vec4 d){
  ivec4 A = ivec4(a * 255.0 + 0.5), Bq = ivec4(b * 255.0 + 0.5), C = ivec4(c * 255.0 + 0.5), D = ivec4(d * 255.0 + 0.5);
  S s;
  s.slot = A.x; s.L = (A.y & 7) - 2; s.canon = float((A.y >> 3) & 1); s.rl = (A.y >> 4) & 3; s.fire = float(A.y >> 6) / 3.0;
  s.N = octDec(vec2(A.zw) / 255.0 * 2.0 - 1.0);
  s.t = ivec2((Bq.x | (Bq.y << 8)) - 32768, (Bq.z | (Bq.w << 8)) - 32768);
  s.shadow = float(C.x >> 7); s.curved = float((C.x >> 6) & 1); s.ao = float(C.x & 63) / 63.0;
  s.eTop = float(C.y); s.eSide = float(C.z); s.eBot = float(C.w);
  s.damp = float(D.x) / 255.0; s.wear = float(D.y) / 255.0; s.sky = float(D.z >> 7); s.soot = float((D.z >> 4) & 7) / 7.0; s.E = float(D.z & 15) / 15.0;
  s.ground = float(D.w) / 255.0 * 8.0;
  s.tpm = 16.0 * exp2(-float(s.L));
  s.V = vec3(0.0, 1.0, 0.0); s.dist = 0.0;
  return s;
}`;

// ---------------------------------------------------------------- ART (material grammar)
const ART = `
struct Art { int pal; float tone; int force; };
Art artInit(int slot){ Art a; a.pal = slot; a.tone = 0.0; a.force = -1; return a; }


// =====================================================================================
// STRUCTURAL GRAMMAR: how a substance is CONSTRUCTED (independent of what it is made of).
// Each structure produces coherent large-scale features (stones, beds, facets, motifs) in metres,
// evaluated at the art-texel centre, so identities persist across LOD, frames and both eyes.
// The material grammar then ILLUSTRATES those features with its own palette/edge/cluster rules.
// HIERARCHY: macro fields are sampled at the feature's centre (so whole stones shift together),
// meso = the feature itself, micro = details placed relative to meso features (corners, lips, borders).
// =====================================================================================
bool stageOn(int b){ return (uStages & b) != 0; }
float P3m(int sl){ return MP(sl, 3).x; } // moss affinity
float emphasisOf(S s, float sens){ return stageOn(4) ? mix(0.55, s.E, sens) : 0.55; }
// sun direction projected into the surface's (u, v) plane, blended toward the illustrator's top-left convention
vec2 lightUV(vec3 N){
  vec3 c = cross(vec3(0.0, 1.0, 0.0), N);
  vec3 T = length(c) < 0.2 ? vec3(1.0, 0.0, 0.0) : normalize(c), B = cross(N, T);
  vec2 l = vec2(dot(uSunDir, T), dot(uSunDir, B)) + vec2(-0.25, 0.5);
  return normalize(l);
}
struct Cell { float bd; float bd2; vec2 en; vec2 en2; vec2 toC; vec2 cid; float id; float rad; };
// feature points on a jittered hex lattice: irregular 5-7 sided interlocking polygons, never brick rows
vec2 cellPt(vec2 c, float irr, int seed){
  ivec2 ic = ivec2(c);
  float hx = (ic.y & 1) == 0 ? -0.15 : 0.15;
  return vec2(0.5 + hx, 0.5) + (vec2(h1s(ic, seed), h1s(ic, seed + 1)) - 0.5) * irr * vec2(0.62, 0.84);
}
// Power-weighted Voronoi in metres (stones of varied size that still interlock with straight shared
// borders) with the EXACT distance to the shared border (two-pass), the second-nearest border (corner
// detection), the outward border normal and the vector to the stone centre.
float cellW(vec2 c, float irr, int seed, vec2 sc){ return (h1s(ivec2(c), seed + 5) - 0.5) * irr * 0.5 * sc.x * sc.y; }
Cell polyCells(vec2 m, vec2 sc, float irr, int seed, bool borders){
  vec2 q = m / sc, n = floor(q), f = q - n;
  float md = 1e9, w0 = 0.0; vec2 MR = vec2(0.0), mg = vec2(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 R = (g + cellPt(n + g, irr, seed) - f) * sc;
    float w = cellW(n + g, irr, seed, sc);
    float d = dot(R, R) - w;
    if (d < md) { md = d; MR = R; mg = g; w0 = w; }
  }
  Cell c; c.bd = 1e9; c.bd2 = 1e9; c.en = vec2(0.0, 1.0); c.en2 = vec2(1.0, 0.0);
  if (borders) for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    if (i == 0 && j == 0) continue;
    vec2 g = mg + vec2(float(i), float(j));
    vec2 R = (g + cellPt(n + g, irr, seed) - f) * sc;
    vec2 dR = R - MR; float L2 = dot(dR, dR);
    if (L2 < 1e-8) continue;
    float il = inversesqrt(L2); vec2 e = dR * il;
    float dd = (dot(R, R) - dot(MR, MR) - cellW(n + g, irr, seed, sc) + w0) * 0.5 * il;
    if (dd < c.bd) { c.bd2 = c.bd; c.en2 = c.en; c.bd = dd; c.en = e; } else if (dd < c.bd2) { c.bd2 = dd; c.en2 = e; }
  }
  c.cid = n + mg; c.toC = MR; c.id = h1s(ivec2(c.cid), seed + 2);
  c.rad = 0.5 * min(sc.x, sc.y) * sqrt(max(1.0 + w0 / (0.25 * sc.x * sc.y), 0.3));
  return c;
}
// ashlar coursing expressed as the same feature record (so the illustration code is shared)
Cell rectCells(vec2 m, vec2 sz, float irr, int seed){
  float row = floor(m.y / sz.y); ivec2 ri = ivec2(int(row), seed);
  float bw = sz.x * (0.8 + 0.4 * h1s(ri, 1));
  float off = h1s(ri, 2) * bw, col = floor((m.x + off) / bw);
  vec2 l = vec2(m.x + off - col * bw, m.y - row * sz.y);
  vec2 dd = vec2(min(l.x, bw - l.x), min(l.y, sz.y - l.y));
  Cell c; c.cid = vec2(col, row) + vec2(0.0, float(seed) * 97.0); c.id = h1(ivec2(c.cid));
  vec2 ex = vec2(l.x < bw * 0.5 ? -1.0 : 1.0, 0.0), ey = vec2(0.0, l.y < sz.y * 0.5 ? -1.0 : 1.0);
  if (dd.x < dd.y) { c.bd = dd.x; c.bd2 = dd.y; c.en = ex; c.en2 = ey; }
  else { c.bd = dd.y; c.bd2 = dd.x; c.en = ey; c.en2 = ex; }
  c.toC = vec2(bw * 0.5, sz.y * 0.5) - l; c.rad = 0.5 * min(bw, sz.y);
  return c;
}



// =====================================================================================
// BRUSHSTROKE LIBRARY: authored marks (role-coded) placed by the grammar at structural anchors.
// A mark is evaluated in art-texel space relative to a world-anchored anchor texel, so it is as
// stable as the surface itself; orientation is one of 8 rotations/flips chosen from context.
// =====================================================================================
uniform sampler2D uBrush; uniform vec4 uBrushMeta[MAXB]; uniform vec4 uBrushInfo[MAXB]; uniform vec4 uBrushDir[MAXB]; uniform vec4 uBrushKind[16];
bool brushesOn(){ return (uStages & 16) != 0; }
int brushPick(int kind, float h){ vec4 k = uBrushKind[kind]; return k.y < 0.5 ? -1 : int(k.x) + min(int(h * k.y), int(k.y) - 1); }
vec2 orientFwd(vec2 v, int o){ if (o >= 4) v.x = -v.x; for (int i = 0; i < 3; i++) if (i < (o & 3)) v = vec2(-v.y, v.x); return v; }
ivec2 orientInv(ivec2 v, int o){ for (int i = 0; i < 3; i++) if (i < (o & 3)) v = ivec2(v.y, -v.x); if (o >= 4) v.x = -v.x; return v; }
// choose the rotation/flip that points the mark's authored growth direction along want,
// preferring the variant whose authored (top-left) lighting agrees with the real light
int brushOrient(int idx, vec2 want, vec2 lu, bool rotate){
  vec2 into = uBrushDir[idx].xy; int best = 0; float bs = -1e9;
  for (int o = 0; o < 8; o++) {
    if (!rotate && (o & 3) != 0) continue;
    float sc = dot(orientFwd(into, o), want) + 0.35 * dot(orientFwd(vec2(-0.6, 0.8), o), lu);
    if (sc > bs) { bs = sc; best = o; }
  }
  return best;
}
// role at texel offset w (y up) from the anchor texel; scale >= 1 enlarges the mark in art pixels
int brushRole(int idx, ivec2 w, int o, int scl){
  if (idx < 0) return 0;
  vec4 M = uBrushMeta[idx], I = uBrushInfo[idx];
  ivec2 wv = ivec2(floor(vec2(w) / (float(scl) * uStrokeScale)));
  ivec2 so = orientInv(wv, o);
  ivec2 sp = ivec2(int(I.x), int(M.w) - 1 - int(I.y)) + so;
  if (sp.x < 0 || sp.y < 0 || sp.x >= int(M.z) || sp.y >= int(M.w)) return 0;
  return int(texelFetch(uBrush, ivec2(int(M.x) + sp.x, int(M.y) + int(M.w) - 1 - sp.y), 0).r * 255.0 + 0.5);
}
// paint a role into the illustration
bool applyRole(inout Art a, inout float cav, int role, int idx, int o, vec2 lu){
  if (role <= 0) return false;
  vec4 I = uBrushInfo[idx]; int mode = int(I.w + 0.5);
  if (mode == 0) {
    vec2 into = orientFwd(uBrushDir[idx].xy, o);
    float t = role == 1 ? -2.6 : (role == 2 ? -1.6 : (role == 3 ? -0.7 : (role == 4 ? 0.0 : (role == 5 ? (dot(-into, lu) > 0.1 ? 1.3 : -1.1) : (role == 6 ? 1.0 : 1.8)))));
    a.tone = (role == 4 ? a.tone : a.tone * 0.25) + t;
    if (role <= 2) cav = 1.0;
  } else if (mode == 1) {
    a.pal = int(I.z + 0.5); a.force = -1; a.tone = float(role < 5 ? role - 4 : role - 5);
  } else { a.pal = int(I.z + 0.5); a.force = role; }
  return true;
}
// marks rooted on a regular art-texel cell lattice (ground cover, water): each cell may hold one anchor
// (jittered), decided by a test evaluated AT THE ANCHOR, so a mark is never half-drawn
ivec2 cellAnchor(ivec2 cell, int csz, int seed){ return cell * csz + ivec2(int(h1s(cell, seed) * float(csz - 2)) + 1, int(h1s(cell, seed + 1) * float(csz - 2)) + 1); }

// =====================================================================================
// SCULPTURAL SURFACE RECONSTRUCTION: every stone gets a deterministic virtual height field
// (metres, stone-local, keyed by its persistent id) with an ANALYTIC gradient, evaluated at the
// art-texel centre (so relief never swims). Components: face form (pillowed / flat / dished, elliptic,
// oriented per stone), arrises with irregular per-edge bevel width and rounded-vs-angular profile,
// eroded corners, shallow depressions, chisel tooling, spalled layers, planar fracture faces.
// x = height, yz = gradient (d/du, d/dv).
// =====================================================================================
vec3 sculpt(Cell c, vec2 rel, float relief, float bevelP, float wthr, int kind, ivec2 ci, float tpm){
  float r = c.rad, H = 0.0; vec2 G = vec2(0.0);
  // 1. face form
  float f = h1(ci + ivec2(17, 41));
  float fa = (kind == 2 ? 0.0 : (f < 0.55 ? 1.0 : (f < 0.82 ? 0.3 : -0.55))) * r * 0.24 * relief;
  float th = h1(ci + ivec2(3, 5)) * 3.1416; vec2 ax = vec2(cos(th), sin(th)), ay = vec2(-ax.y, ax.x);
  vec2 sr = r * vec2(1.05, 0.8);
  vec2 k = vec2(dot(rel, ax), dot(rel, ay)) / sr;
  H += fa * (1.0 - dot(k, k)); G += -2.0 * fa * (k.x / sr.x * ax + k.y / sr.y * ay);
  if (kind == 2) { // natural fracture face: a broken plane, often folded along a ridge
    vec2 tl = (vec2(h1(ci + ivec2(31, 7)), h1(ci + ivec2(5, 77))) * 2.0 - 1.0) * 0.55 * relief;
    vec2 tl2 = (vec2(h1(ci + ivec2(8, 31)), h1(ci + ivec2(77, 5))) * 2.0 - 1.0) * 0.55 * relief;
    float side = dot(rel, ay) + (h1(ci + ivec2(9, 9)) - 0.5) * r;
    vec2 tp = side > 0.0 ? tl : tl2;
    H += dot(rel, tp); G += tp;
  }
  // 2. arrises: irregular bevel width per edge, rounded or angular contour
  float sec = floor((atan(c.en.y, c.en.x) + 3.1416) / 6.2832 * 6.0);
  float bw = max(r * bevelP * (0.1 + 0.2 * h1(ci * 5 + ivec2(int(sec), 23))), 0.6 / tpm);
  float rnd = kind == 2 ? 0.0 : h1(ci + ivec2(29, 2));
  float t = clamp(c.bd / bw, 0.0, 1.0);
  float ba = r * 0.22 * relief * (kind == 1 ? 0.6 : 1.0);
  // 3. eroded corners: arrises wear back where two borders meet
  float cor = smoothstep(r * 0.5, 0.0, c.bd2) * (0.3 + wthr);
  float ba2 = ba * (1.0 + cor * 1.5), bw2 = bw * (1.0 + cor);
  t = clamp(c.bd / bw2, 0.0, 1.0);
  float prof = mix(t, 1.0 - (1.0 - t) * (1.0 - t), rnd), dprof = mix(1.0, 2.0 * (1.0 - t), rnd);
  H += ba2 * (prof - 1.0); if (t < 1.0) G += ba2 * dprof / bw2 * (-c.en);
  // 4. shallow depressions (one or two per stone)
  for (int i = 0; i < 2; i++) {
    if (h1(ci + ivec2(i * 13, 77)) < 0.35) {
      vec2 pc = (vec2(h1(ci + ivec2(i * 7, 91)), h1(ci + ivec2(91, i * 7))) - 0.5) * r * 1.1;
      float pr = r * (0.25 + 0.3 * h1(ci + ivec2(i, 101))), dep = r * 0.09 * relief;
      vec2 d = rel - pc; float q = dot(d, d) / (pr * pr);
      if (q < 1.0) { float w = 1.0 - q; H -= dep * w * w; G += dep * 4.0 * w * d / (pr * pr); }
    }
  }
  // 5. chisel tooling on dressed stone: parallel diagonal grooves, only where they can be drawn
  float per = 0.16;
  if (kind == 1 && per * tpm >= 3.0) {
    float ca = (h1(ci + ivec2(61, 3)) > 0.5 ? 0.8 : -0.8); vec2 dir = normalize(vec2(1.0, ca));
    float ph = dot(rel, dir) / per * 6.2832, amp = r * 0.018 * relief;
    H += amp * sin(ph); G += amp * cos(ph) * 6.2832 / per * dir;
  }
  // 6. spalled layer: a flake of the face has broken away, leaving a stepped scar
  if (h1(ci + ivec2(43, 43)) < 0.25 + 0.4 * wthr) {
    vec2 sp = rel / r * 1.6 + vec2(c.id * 13.0, c.id * 7.0);
    float n0 = vnoise(sp), lay = r * 0.1 * relief;
    if (n0 > 0.62) { H -= lay; }
    float e1 = 1.0 / (r * tpm) * 1.6;
    float gx = vnoise(sp + vec2(e1, 0.0)) - n0, gy = vnoise(sp + vec2(0.0, e1)) - n0;
    if (abs(n0 - 0.62) < 0.05 && length(vec2(gx, gy)) > 1e-5) G += normalize(vec2(gx, gy)) * (-lay) * tpm * 0.7; // scar edge
  }
  return vec3(H, G);
}
// light in the surface frame (T, B, N): sun where lit; otherwise the sky, from above and the illustrator's left
vec3 lightTBN(vec3 N, float shadow){
  vec3 cr = cross(vec3(0.0, 1.0, 0.0), N);
  vec3 T = length(cr) < 0.2 ? vec3(1.0, 0.0, 0.0) : normalize(cr), B = cross(N, T);
  vec3 l = vec3(dot(uSunDir, T), dot(uSunDir, B), dot(uSunDir, N));
  if (shadow < 0.5 || l.z <= 0.05) return normalize(vec3(-0.25, 0.8, 0.55));
  return normalize(l + vec3(-0.12, 0.25, 0.0));
}
// translate relief into deliberate tone steps: quantised, with cavity darkening
float reliefTone(vec3 hg, vec3 L, float r, float gain){
  vec3 n = normalize(vec3(-hg.yz, 1.0));
  float dl = dot(n, L) - L.z;
  float cavT = min(hg.x, 0.0) / max(r * 0.2, 1e-3);
  return floor((dl * gain + cavT * 0.3) * 1.5 + 0.5) / 1.5;
}

// MATERIAL ILLUSTRATION of discrete stones / facets supplied by a structure.
// natural = fracture facets (strong tilt relief, partially open joints) instead of laid masonry.
Art illustrateStones(S s, Cell c, vec4 P0, vec4 P1, vec4 P4, vec4 P6, vec4 P7, float e, vec2 lu, bool natural, inout float cav){
  Art a = artInit(s.slot);
  bool hier = stageOn(2);
  vec2 m = (vec2(s.t) + 0.5) / s.tpm;
  float dpx = c.rad * 2.0 * s.tpm;              // stone diameter in art px
  float bdp = c.bd * s.tpm, bd2p = c.bd2 * s.tpm;
  vec2 mc = hier ? m + c.toC : m;               // MACRO sample point: the stone centre
  // macro masses: on walls, weathering streaks run down the architecture; elsewhere broad patches
  float vert = 1.0 - abs(s.N.y);
  float mac = (mix(vnoise(mc * 0.12 + float(s.slot) * 3.7), vnoise(vec2(mc.x * 0.55, mc.y * 0.06) + float(s.slot)), vert * 0.7) - 0.5) * 2.0;
  float q = smoothstep(2.5, 9.0, dpx);          // how much stone articulation this scale allows
  float wthr = clamp(vnoise(mc * 0.2 + 11.0) * 1.2 - 0.3 + P4.w * 0.45 + (1.0 - min(s.ground, 1.0)) * 0.25, 0.0, 1.0);
  float tv = P1.w * mix(0.45, 1.25, e);
  float mic = P7.z * uDetail * mix(0.05, 1.7, e) * (hier ? 0.35 + wthr : 1.0);
  a.tone += mac * P7.y * 1.1;
  ivec2 ci = ivec2(c.cid);
  bool open = !natural || h1(ci + ivec2(57, 3)) < 0.4;
  float ld = dot(c.en, lu);
  // joint (shared boundary). Small stones: implied joints, drawn only on each stone's shadow side.
  // (thinned persistently per stone where the composition is quiet, so distant walls are not hatched)
  float q2 = smoothstep(3.0, 9.0, dpx);
  bool keep = h1(ci + ivec2(71, 29)) < mix(0.35, 1.0, max(e, q2));
  bool jt = dpx >= 9.0 ? bdp < 0.5 : (dpx >= 3.0 ? keep && ld < mix(-0.55, 0.1, q2) && bdp < 1.0 : dpx >= 1.6 && keep && ld < -0.5 && bdp < 1.0);
  if (jt && open) {
    a.tone = mac * P7.y * 0.4 - mix(0.6, 1.0, max(q, e)) * (1.0 + 2.0 * P1.y * mix(0.55, 1.0, e)); cav = 1.0;
    return a;
  }
  if (dpx < 2.5) { a.tone += (c.id - 0.5) * 0.5 * tv * e; return a; } // far: masses + course lines only
  // MESO: stone identity, selective relief (only some stones tilt), bevelled contour lit from lu
  a.tone += (c.id - 0.5) * 1.6 * tv * mix(0.35, 1.0, q);
  if (stageOn(8) && dpx >= 4.0) { // sculptural relief replaces flat tilts and straight bevel lines
    int kind = natural ? 2 : (int(P6.x + 0.5) == 1 ? 1 : 0);
    vec3 hg = sculpt(c, -c.toC, P7.x * mix(0.7, 1.15, e), max(P6.w, 0.3), wthr, kind, ci, s.tpm);
    if (dpx < 8.0) hg.yz *= 0.6; // fewer, broader planes on small stones
    float rt = reliefTone(hg, lightTBN(s.N, s.shadow), c.rad, 3.2 * (s.shadow > 0.5 ? 1.0 : 0.75));
    a.tone += rt;
    if (rt < -0.9 && hg.x < -c.rad * 0.08) cav = max(cav, 0.5);
    if (hier && rt > 0.9 && dpx >= 8.0 && h1s(s.t, 41) < mic * (1.0 - P1.z) * 0.9) a.tone += 0.6; // glint on lit arrises only
  } else {
  vec2 tilt = vec2(h1(ci + ivec2(31, 7)), h1(ci + ivec2(5, 77))) * 2.0 - 1.0;
  float sel = natural ? 1.0 : step(h1(ci + ivec2(13, 3)), P7.x * mix(0.5, 1.2, e));
  a.tone += dot(tilt, lu) * (natural ? 1.4 : 0.9) * P7.x * sel;
  if (hier) a.tone += clamp(dot(-c.toC / c.rad, lu), -1.0, 1.0) * 0.45 * P7.x; // stone volume follows the light
  float bev = P6.w * (dpx >= 6.0 ? 1.0 : 0.5);
  if (bdp < 0.5 + bev && dpx >= 4.0) {
    if (ld > 0.2) a.tone += 1.1 * P1.x;
    else if (ld < -0.2) { a.tone -= 0.9 * P1.y; cav = max(cav, 0.3); }
    // micro highlight that only appears on lit bevels
    if (hier && ld > 0.2 && dpx >= 8.0 && h1s(s.t, 41) < mic * (1.0 - P1.z) * 0.9) a.tone += 0.8;
  }
  }
  if (dpx < 6.0) return a;
  // AUTHORED MARKS (brushstroke library), each with a structural reason:
  if (brushesOn() && dpx >= 8.0) {
    bool hit = false;
    int bsc = clamp(int(dpx / 26.0), 1, 3); // marks grow with the stone, in whole art pixels
    // chips on exposed stone corners: the corner is solved exactly from the two nearest borders
    float det = c.en.x * c.en2.y - c.en.y * c.en2.x;
    if (bd2p < 7.0 && abs(det) > 0.25) {
      vec2 X = vec2(c.bd * c.en2.y - c.bd2 * c.en.y, c.en.x * c.bd2 - c.en2.x * c.bd) / det; // corner rel. to texel
      vec2 cm = m + X; ivec2 ck = ivec2(floor(cm * 8.0));
      vec2 into = normalize(c.toC - X);
      float expo = dot(-into, lu) * 0.5 + 0.5; // arrises facing the weather/light are the ones that break
      if (h1(ck + ivec2(7, 211)) < mic * (0.25 + wthr) * (0.4 + expo)) {
        int bi = brushPick(BK_CHIP, h1(ck + ivec2(3, 97)));
        int o = brushOrient(bi, into, lu, true);
        hit = applyRole(a, cav, brushRole(bi, s.t - ivec2(floor(cm * s.tpm)), o, bsc), bi, o, lu);
      }
    }
    vec2 cen = m + c.toC; ivec2 ct = ivec2(floor(cen * s.tpm));
    // a fracture across large weathered stones, anchored at the stone centre, following its long axis
    if (!hit && dpx >= 12.0 && h1(ci + ivec2(91, 17)) < P0.w * mic * (0.2 + wthr)) {
      int bi = brushPick(BK_FRACTURE, h1(ci + ivec2(4, 4)));
      float th = h1(ci + ivec2(3, 5)) * 3.1416;
      int o = brushOrient(bi, vec2(cos(th), sin(th)), lu, true);
      hit = applyRole(a, cav, brushRole(bi, s.t - ct, o, bsc), bi, o, lu);
    }
    // erosion pitting gathers in the stone's own depressions (same anchors as the sculpted pits)
    if (!hit && wthr > 0.6 && stageOn(8)) for (int i = 0; i < 2; i++) {
      if (hit || h1(ci + ivec2(i * 13, 77)) >= 0.35) continue;
      vec2 pc = (vec2(h1(ci + ivec2(i * 7, 91)), h1(ci + ivec2(91, i * 7))) - 0.5) * c.rad * 1.1;
      int bi = brushPick(BK_EROSION, h1(ci + ivec2(i, 5)));
      hit = applyRole(a, cav, brushRole(bi, s.t - ivec2(floor((cen + pc) * s.tpm)), 0, bsc), bi, 0, lu);
    }
    // moss cushions sit on the lower part of damp, shaded, low stones
    float mossW = P3m(s.slot) * (s.damp * 1.2 + (1.0 - s.shadow) * 0.25 + (s.ground < 1.2 ? 0.35 : 0.0) + wthr * 0.3);
    if (!hit && h1(ci + ivec2(23, 61)) < mossW * 0.55 - 0.1) {
      int bi = brushPick(BK_MOSS, h1(ci + ivec2(61, 23)));
      int o = h1(ci + ivec2(5, 6)) > 0.5 ? 4 : 0;
      hit = applyRole(a, cav, brushRole(bi, s.t - ivec2(floor((cen - vec2(0.0, c.rad * 0.55)) * s.tpm)), o, bsc), bi, o, lu);
    }
    // lime run-off / rain streaks hang from the tops of stones on rain-exposed vertical walls
    if (!hit && s.sky > 0.5 && abs(s.N.y) < 0.3 && h1(ci + ivec2(33, 9)) < wthr * 0.35 * mix(0.4, 1.0, e)) {
      int bi = brushPick(BK_MINERAL, h1(ci + ivec2(9, 33)));
      hit = applyRole(a, cav, brushRole(bi, s.t - ivec2(floor((cen + vec2((h1(ci) - 0.5) * c.rad, c.rad * 0.75)) * s.tpm)), 0, bsc), bi, 0, lu);
    }
    if (hit) return a;
  }
  // MICRO
  if (hier && !(brushesOn() && dpx >= 8.0)) {
    // chips where two borders meet (stone corners), keyed by stone + corner sector: persistent
    if (bd2p < 2.4 && bdp < 1.8) {
      float sec = floor((atan(-c.toC.y, -c.toC.x) + 3.1416) / 6.2832 * 7.0);
      if (h1(ci * 7 + ivec2(int(sec), 19)) < mic * 0.8 * (0.35 + wthr)) { a.tone = -1.0 - 1.5 * P1.y; cav = 1.0; return a; }
    }
    // a crack that starts at the stone border and runs inward, only on weathered stones
    if (dpx >= 10.0 && h1(ci + ivec2(91, 17)) < P0.w * mic * wthr * 1.3) {
      float ang = h1(ci + ivec2(3, 59)) * 6.2832; vec2 dir = vec2(cos(ang), sin(ang)), nrm = vec2(-dir.y, dir.x);
      vec2 rel = -c.toC; float t = dot(rel, dir);
      float wig = (vnoise(vec2(t * s.tpm * 0.4, c.id * 40.0)) - 0.5) * 1.8 / s.tpm;
      float dl = (dot(rel, nrm) - wig) * s.tpm;
      if (t > c.rad * 0.25 && abs(dl) < 0.5) { a.tone = -0.8 - 1.5 * P1.y; cav = 1.0; }
      else if (t > c.rad * 0.25 && abs(dl) < 1.5 && dl * dot(nrm, lu) > 0.0) a.tone += 0.6 * P1.x; // lit lip
    }
  } else if (!hier) {
    // comparison baseline: independent per-texel noise at every scale
    if (h1s(s.t, 43) < mic * 0.05) { a.tone -= 1.5; cav = 1.0; }
    else if (h1s(s.t, 44) < mic * (1.0 - P1.z) * 0.08) a.tone += 0.9;
    vec4 sp = cells(vec2(s.t) + 0.5, vec2(max(1.0, P0.x * uCluster)), 0.8, 13);
    a.tone += (sp.z > 0.86 ? 0.7 : (sp.z < 0.14 ? -0.7 : 0.0)) * tv;
  }
  return a;
}

// GEOLOGICAL STRATA: folded beds of varying thickness and hardness; hard beds protrude (lit lips),
// soft beds recess (undercut shadows); vertical joints split beds into blocks.
Art artStrata(S s, vec4 P0, vec4 P1, vec4 P4, vec4 P6, vec4 P7, float e, vec2 lu, inout float cav){
  Art a = artInit(s.slot);
  bool hier = stageOn(2);
  vec2 m = (vec2(s.t) + 0.5) / s.tpm;
  float bt = max(P6.y, 0.1), irr = P6.z;
  float dip = 0.0; // folding lives in the structural coordinates (world bedding field), not per surface
  float y = m.y;
  float k0 = floor(y / bt);
  float b0 = (k0 + (h1(ivec2(int(k0), 71)) - 0.5) * 0.6 * irr) * bt;
  float b1 = (k0 + 1.0 + (h1(ivec2(int(k0) + 1, 71)) - 0.5) * 0.6 * irr) * bt;
  float bed = y < b0 ? k0 - 1.0 : (y >= b1 ? k0 + 1.0 : k0);
  float yb = (bed + (h1(ivec2(int(bed), 71)) - 0.5) * 0.6 * irr) * bt;
  float yt = (bed + 1.0 + (h1(ivec2(int(bed) + 1, 71)) - 0.5) * 0.6 * irr) * bt;
  int bi = int(bed);
  bool hard = h1(ivec2(bi, 73)) > 0.42, hardAbove = h1(ivec2(bi + 1, 73)) > 0.42;
  float fromTop = (yt - y) * s.tpm, fromBot = (y - yb) * s.tpm, thp = (yt - yb) * s.tpm;
  float js = (yt - yb) * (1.3 + 1.8 * h1(ivec2(bi, 75))) * (hard ? 1.0 : 0.6);
  float xx = m.x + (y - yb) * (h1(ivec2(bi, 77)) - 0.5) * 0.6 + h1(ivec2(bi, 79)) * js;
  float col = floor(xx / js), lx = xx - col * js, jd = min(lx, js - lx) * s.tpm;
  ivec2 bid = ivec2(int(col), bi);
  vec2 mc = hier ? vec2(m.x - lx + js * 0.5, (yb + yt) * 0.5 - dip) : m;
  float mac = (vnoise(mc * 0.1 + 5.0) - 0.5) * 2.0;
  float wthr = clamp(vnoise(mc * 0.2 + 3.0) * 1.2 - 0.25 + P4.w * 0.4, 0.0, 1.0);
  float tv = P1.w * mix(0.45, 1.25, e);
  float mic = P7.z * uDetail * mix(0.05, 1.7, e) * (hier ? 0.35 + wthr : 1.0);
  a.tone += mac * P7.y * 1.2 + (hard ? 0.3 : -0.45) * P7.x + (h1(bid + ivec2(5, 5)) - 0.5) * 0.9 * tv;
  if (thp < 2.5) return a;
  if (hard && fromTop < 1.0 + P6.w * 0.5) a.tone += 1.2 * P1.x * clamp(lu.y * 2.0 + 0.4, 0.0, 1.0);
  if (!hard && hardAbove && fromTop < 1.0 + thp * 0.18 * P7.x) { a.tone -= 1.3 * P1.y; cav = 1.0; }
  if (hard && fromBot < 1.0) a.tone -= 0.5 * P1.y;
  if (thp >= 4.0) {
    if (jd < 0.5 && (hard || h1(bid) > 0.35)) { a.tone = mac * 0.3 - 1.0 - 1.6 * P1.y; cav = 1.0; return a; }
    float ld = (lx < js * 0.5 ? -1.0 : 1.0) * lu.x;
    if (jd < 0.5 + P6.w) a.tone += ld > 0.2 ? 0.9 * P1.x : (ld < -0.2 ? -0.6 * P1.y : 0.0);
  }
  if (thp < 6.0) return a;
  if (hier) {
    if (hard && fromTop < 2.5 && jd < 2.5 && h1(bid + ivec2(9, 1)) < mic) { a.tone = -1.0 - 1.4 * P1.y; cav = 1.0; } // chipped block corner
    else if (hard && fromTop < 2.0 && h1(ivec2(int(floor(m.x * s.tpm / 3.0)), bi * 13)) < mic * 0.25 * wthr) { a.tone -= 1.2; cav = 1.0; } // nicks on the lip
    else if (!hard && h1s(s.t, 47) < mic * 0.06 * wthr) a.tone += 0.8; // grit in soft beds
  } else {
    if (h1s(s.t, 43) < mic * 0.05) { a.tone -= 1.4; cav = 1.0; }
    vec4 sp = cells(vec2(s.t) + 0.5, vec2(max(1.0, P0.x * uCluster)), 0.8, 17);
    a.tone += (sp.z > 0.86 ? 0.7 : (sp.z < 0.14 ? -0.7 : 0.0)) * tv;
  }
  return a;
}

// CARVED ORNAMENT: a height field (fillets, quirks, motifs) shaded by its own gradient (selective relief).
// Composition picks the motif: rosettes where the architecture matters, plain billets where it is quiet.
float ornH(float u, float v, float H, float P, float rich){
  float fil = 0.16 * H, q = 0.06 * H;
  if (v < fil || v > H - fil) return 1.0;
  if (v < fil + q || v > H - fil - q) return 0.0;
  float k = floor(u / P), cu = u / P - k - 0.5;
  float half_ = H * 0.5 - fil - q, vv = v - H * 0.5;
  if (h1(ivec2(int(k), 211)) < rich) {
    vec2 r = vec2(cu * P, vv) / min(P * 0.45, half_);
    float rl = length(r), th = atan(r.y, r.x);
    return rl < 0.32 ? 1.0 : (rl < 0.62 + 0.38 * abs(cos(2.0 * th)) ? 0.7 : 0.0);
  }
  return abs(cu) < 0.26 && abs(vv) < half_ * 0.8 ? 0.85 : 0.0;
}
Art artOrnament(S s, vec4 P0, vec4 P1, vec4 P4, vec4 P6, vec4 P7, float e, vec2 lu, inout float cav){
  Art a = artInit(s.slot);
  float bandPx = s.eTop + s.eBot + 1.0;
  if (abs(s.N.y) > 0.5 || bandPx > 60.0) { // ledge / soffit: a plain dressed surface
    a.tone += (h1(ivec2(s.t.x >> 3, s.t.y >> 3)) - 0.5) * 0.6 * P1.w;
    return a;
  }
  float u = (float(s.t.x) + 0.5) / s.tpm, v = (s.eBot + 0.5) / s.tpm, H = bandPx / s.tpm, P = max(P6.y, 0.08);
  float rich = clamp((e - 0.45) * 2.5, 0.0, 1.0) * (stageOn(4) ? 1.0 : 0.5);
  if (bandPx < 7.0) { // tiny: fillet line + dentil rhythm only
    if (s.eTop < 1.0) a.tone += 1.1 * P1.x;
    else if (s.eBot < 1.0) a.tone -= 0.6 * P1.y;
    else if (P * s.tpm >= 3.0 && fract(u / P) < 0.3) { a.tone -= 0.9 * P1.y; cav = 0.5; }
    return a;
  }
  if (brushesOn() && bandPx >= 9.0) { // carved rosettes from the library, centred on each rich motif
    float k = floor(u / P);
    if (h1(ivec2(int(k), 211)) < rich) {
      int scl = bandPx >= 20.0 ? 2 : 1;
      ivec2 anc = ivec2(int(floor((k + 0.5) * P * s.tpm)), s.t.y - int(s.eBot) + int(bandPx * 0.5));
      int bi = brushPick(BK_CARVING, h1(ivec2(int(k), 213)));
      Art b2 = a; float cv2 = cav;
      if (applyRole(b2, cv2, brushRole(bi, s.t - anc, 0, scl), bi, 0, lu)) { cav = cv2; return b2; }
      float fil = 0.22 * bandPx;
      if (s.eBot > fil && s.eTop > fil) { a.tone -= 0.5 * P1.y; return a; } // quiet field around the rosette
    }
  }
  float d = 1.0 / s.tpm;
  float h = ornH(u, v, H, P, rich);
  vec2 g = vec2(ornH(u + d, v, H, P, rich) - ornH(u - d, v, H, P, rich), ornH(u, v + d, H, P, rich) - ornH(u, v - d, H, P, rich));
  a.tone += (h - 0.5) * 1.2 * P7.x;
  a.tone += clamp(dot(-g, lu), -1.0, 1.0) * 1.4 * P7.x;
  if (h < 0.1) { a.tone -= 0.6 * P1.y; cav = 0.6; }
  // micro: persistent chips on the fillet arrises, only on weathered motifs
  if (stageOn(2) && (s.eTop < 1.0 || s.eBot < 1.0) && h1(ivec2(int(floor(u / P * 2.0)), 223)) < P7.z * e * 0.5 && h1s(s.t, 51) < 0.5) { a.tone -= 1.2; cav = 1.0; }
  return a;
}

// ---------- STONE: masonry courses or natural facets; angular clusters, cracks, chips, moss
Art stoneTail(S s, Art a, float cav, vec4 P1, vec4 P3, vec4 P4, float e);
Art artStone(S s, vec4 P0, vec4 P1, vec4 P3, vec4 P4, vec4 P5){
  vec4 P6 = MP(s.slot, 6), P7 = MP(s.slot, 7);
  int st = int(P6.x + 0.5);
  if (stageOn(1) && st > 0) { // structural grammar -> material illustration
    float e = emphasisOf(s, P7.w), cav = 0.0;
    vec2 lu = lightUV(s.N), m = (vec2(s.t) + 0.5) / s.tpm;
    Art a;
    if (st == 1) a = illustrateStones(s, rectCells(m, vec2(max(P4.x, 0.1), max(P4.y, 0.1)), P6.z, s.slot), P0, P1, P4, P6, P7, e, lu, false, cav);
    else if (st == 2) a = illustrateStones(s, polyCells(m, vec2(P6.y * 1.15, P6.y * 0.85), P6.z, s.slot * 7 + 1, P6.y * 0.85 * s.tpm >= 1.6), P0, P1, P4, P6, P7, e, lu, false, cav);
    else if (st == 3) a = artStrata(s, P0, P1, P4, P6, P7, e, lu, cav);
    else if (st == 4) a = illustrateStones(s, polyCells(m, vec2(P6.y * 1.3, P6.y * 0.75), P6.z, s.slot * 7 + 3, P6.y * 0.75 * s.tpm >= 1.6), P0, P1, P4, P6, P7, e, lu, true, cav);
    else a = artOrnament(s, P0, P1, P4, P6, P7, e, lu, cav);
    return stoneTail(s, a, cav, P1, P3, P4, e);
  }
  Art a = artInit(s.slot);
  vec2 px = vec2(s.t) + 0.5; vec2 m = px / s.tpm;
  float csz = max(1.0, P0.x * uCluster);
  float cav = 0.0;
  if (P4.z > 0.5) {
    float bh = max(P4.y, 0.1), bw0 = max(P4.x, 0.1);
    float row = floor(m.y / bh);
    ivec2 ri = ivec2(int(row), s.slot);
    float bw = bw0 * (0.8 + 0.4 * h1s(ri, 1));
    float off = h1s(ri, 2) * bw;
    float col = floor((m.x + off) / bw);
    ivec2 bid = ivec2(int(col), int(row)) + ivec2(s.slot * 131, 0);
    float bhash = h1(bid);
    vec2 lpx = vec2(m.x + off - col * bw, m.y - row * bh) * s.tpm;
    vec2 bpx = vec2(bw, bh) * s.tpm;
    float bmin = min(bpx.x, bpx.y);
    if (bmin >= 4.0) { // close: mortar, bevels, chips, cracks, clusters
      vec2 cd = min(lpx, bpx - lpx);
      int corner = int(lpx.x > bpx.x * 0.5) + 2 * int(lpx.y > bpx.y * 0.5);
      float cr = P4.w * 3.0 * h1s(bid, corner + 5);
      bool mortar = lpx.x < 1.0 || lpx.y < 1.0 || (cd.x + cd.y < cr);
      if (mortar) { a.tone = -1.0 - 2.0 * P1.y; cav = 1.0; }
      else {
        a.tone += (bhash - 0.5) * 1.8 * P1.w;
        if (lpx.y > bpx.y - 1.0) a.tone += 1.1 * P1.x;
        else if (lpx.y < 2.0) a.tone -= 0.7 * P1.y;
        if (lpx.x > bpx.x - 1.0) a.tone -= 0.5 * P1.y;
        if (bhash < P0.w * uDetail * 0.7) {
          vec4 cc = cells(px, vec2(csz * 2.2), 1.0, 7);
          vec2 o = vec2(h1s(bid, 9), h1s(bid, 10)) * bpx;
          if (cc.y - cc.x < 0.75 && length(lpx - o) < bmin * 0.8) { a.tone = -1.0 - 2.0 * P1.y; cav = 1.0; }
        }
        if (cav < 0.5) {
          vec4 sp = cells(px, vec2(csz * P0.y, csz), P0.z, 11);
          a.tone += (sp.z > 0.86 ? 0.8 : (sp.z < 0.14 ? -0.8 : 0.0)) * P1.w;
        }
      }
    } else if (bmin >= 1.6) { // medium: blocks merge into tone clusters, mortar implied by a 1px course line
      a.tone += (bhash - 0.5) * 1.2 * P1.w;
      if (lpx.y < 1.0 && bpx.y >= 2.0) { a.tone -= 0.8 * P1.y; cav = 0.5; }
    } else { // far: coherent colour masses that still follow the coursing
      a.tone += (vnoise(m * vec2(0.35, 1.1) + float(s.slot)) - 0.5) * 0.9 * P1.w;
    }
  } else {
    float fpx = max(P4.x, 0.1) * s.tpm;
    vec4 f = cells(px, vec2(fpx * 1.25, fpx * 0.8), P0.z, 3);
    a.tone += (f.z - 0.5) * 2.2 * P1.w;
    if (fpx >= 4.0 && f.y - f.x < 1.0) {
      if (f.w < 0.0) a.tone += 1.2 * P1.x; else { a.tone -= 1.0 + 1.5 * P1.y; cav = 1.0; }
    }
    if (fpx >= 8.0) {
      vec4 sp = cells(px, vec2(csz), P0.z, 13);
      a.tone += (sp.z > 0.88 ? 0.8 : (sp.z < 0.1 ? -0.9 : 0.0)) * P1.w;
      if (h1s(s.t, 4) < P0.w * 0.04 * uDetail) { a.tone -= 1.5; cav = 1.0; }
    }
  }
  return stoneTail(s, a, cav, P1, P3, P4, 0.55);
}
Art stoneTail(S s, Art a, float cav, vec4 P1, vec4 P3, vec4 P4, float e){
  vec2 m = (vec2(s.t) + 0.5) / s.tpm;
  // vegetation creeping up from the ground line where masonry meets turf (never on paths)
  if (brushesOn() && abs(s.N.y) < 0.4 && s.eBot < 9.0 && s.ground < 0.5 && s.wear < 0.35 && s.L <= 1 && uSnow < 0.5) {
    int base = s.t.y - int(s.eBot);
    for (int k = -1; k <= 1; k++) {
      int col = (s.t.x >> 3) + k;
      float hh = h1(ivec2(col, base * 3 + s.slot));
      if (hh > (0.2 + s.damp * 0.5) * mix(0.5, 1.2, e) * (1.0 - s.soot)) continue;
      int bi = brushPick(BK_CREEPER, h1(ivec2(col, 77)));
      ivec2 anc = ivec2(col * 8 + int(h1(ivec2(col, 78)) * 6.0), base);
      Art b2 = a; float cv2 = cav;
      if (applyRole(b2, cv2, brushRole(bi, s.t - anc, h1(ivec2(col, 79)) > 0.5 ? 4 : 0, 1), bi, 0, vec2(-0.6, 0.8))) return b2;
    }
  }
  float eMin = min(s.eSide, min(s.eTop, s.eBot));
  if (s.N.y < 0.5) {
    if (s.eTop < 1.0) a.tone += 1.2 * P1.x;
    else if (s.eBot < 1.0 && s.ground > 0.3) a.tone -= 0.8 * P1.y;
  } else if (eMin < 1.0) a.tone += 0.9 * P1.x;
  if (eMin < 2.0 && h1s(s.t, 6) < P4.w * 0.35 * mix(0.3, 1.4, e)) { a.tone -= 1.2; cav = 1.0; }
  // interactions: water darkens, moss grows in crevices first, then across damp shaded faces
  if (s.damp > 0.55) a.tone -= (s.damp - 0.55) * 2.2 * P3.z;
  float mossAmt = P3.x * (s.damp * 1.15 + (1.0 - s.shadow) * 0.15 + max(-s.N.z, 0.0) * 0.15 + max(s.N.y, 0.0) * 0.2 + (s.ground < 1.0 ? 0.25 : 0.0) + P4.w * 0.2);
  float mn = vnoise(m * 1.2 + 17.0) * 0.7 + h1s(s.t, 8) * 0.3;
  if ((cav > 0.4 && mn < mossAmt * 1.2 - 0.12) || (mn + vnoise(m * 3.1) * 0.3 < mossAmt * 0.7 - 0.12)) {
    a.pal = PAL_MOSS; a.tone = a.tone * 0.4 + (cav > 0.4 ? -0.5 : 0.3);
  }
  return a;
}

// ---------- GRASS (ground plane part; blades are drawn as world-rooted strokes in the resolve)
Art artGrass(S s, vec4 P0, vec4 P1, vec4 P3, vec4 P4, vec4 P5){
  Art a = artInit(s.slot);
  vec2 px = vec2(s.t) + 0.5; vec2 m = px / s.tpm;
  float far = float(max(s.L, 0));
  float csz = max(1.0, P0.x * uCluster) * (1.0 + far * 0.6);
  vec4 c = cells(px, vec2(csz), P0.z, 21);
  float e = emphasisOf(s, MP(s.slot, 7).w);
  float tv = P1.w * (1.0 - far * 0.2) * mix(0.6, 1.2, e);
  a.tone += (c.z > 0.7 ? 0.6 : (c.z < 0.3 ? -0.6 : 0.0)) * tv * 1.6;
  if (c.y - c.x < 0.6 && c.w > 0.0 && s.L <= 1) a.tone -= 0.6 * P1.y;
  if (s.L <= 0) { vec4 c2 = cells(px, vec2(csz * 0.5), 0.8, 23); if (c2.z > 0.95) a.tone += 0.8; }
  float dry = (1.0 - s.damp) * s.shadow * P5.w + (P4.z > 0.5 ? 0.6 : 0.0);
  if (vnoise(m * 0.5 + 3.0) * 0.8 + c.z * 0.3 < dry * 0.75 - 0.08) a.pal = PAL_DRYLEAF;
  a.tone -= max(s.damp - 0.6, 0.0) * 1.5 * P3.z;
  if (windWave(m) * P3.w > 0.55) a.tone += 0.9;
  if (brushesOn() && s.L <= 1 && uSnow < 0.45) {
    // ground marks on a 10-texel lattice: flowers inside flower drifts, clumps in lush patches,
    // weeds along worn path edges. The test runs at the anchor, so marks are drawn whole or not at all.
    ivec2 cc = s.t / 10; float cv = 0.0;
    for (int j = 0; j <= 1; j++) for (int i = 0; i <= 1; i++) {
      ivec2 cell = ivec2(floor(vec2(s.t) / 10.0)) - ivec2(i, j);
      ivec2 anc = cellAnchor(cell, 10, 131);
      vec2 am = (vec2(anc) + 0.5) / s.tpm;
      float hh = h1s(cell, 133), kindSel; int kind = -1;
      if (vnoise(am * 0.35 + 11.0) > 0.62 && hh < P0.w * 0.9 * mix(0.4, 1.4, e)) kind = BK_FLOWER;
      else if (vnoise(am * 0.9 + 4.0) > 0.58 && hh < 0.45 * mix(0.5, 1.2, e)) kind = BK_TUFT;
      else if (s.wear > 0.25 && s.wear < 0.6 && hh < 0.3) kind = BK_WEED;
      if (kind < 0) continue;
      int bi = brushPick(kind, h1s(cell, 135));
      int o = h1s(cell, 137) > 0.5 ? 4 : 0;
      if (applyRole(a, cv, brushRole(bi, s.t - anc, o, 1), bi, o, vec2(-0.6, 0.8))) return a;
    }
  } else if (s.L <= 0 && vnoise(m * 0.35 + 11.0) > 0.68 && h1s(s.t, 9) < P0.w * 0.12 * uDetail * mix(0.3, 1.6, e)) { a.pal = PAL_FLOWERS; a.force = 3 + int(h1s(s.t, 10) * 4.0); }
  return a;
}

// ---------- DIRT / SAND: small clusters, pebbles, slope erosion streaks, footprints, wetness
Art artDirt(S s, vec4 P0, vec4 P1, vec4 P3, vec4 P4, vec4 P5){
  Art a = artInit(s.slot);
  vec2 px = vec2(s.t) + 0.5; vec2 m = px / s.tpm;
  float csz = max(1.0, P0.x * uCluster);
  float slope = 1.0 - s.N.y;
  vec2 dn = length(s.N.xz) > 0.02 ? normalize(vec2(s.N.x, -s.N.z)) : vec2(1.0, 0.0);
  vec2 q = vec2(dot(px, dn), dot(px, vec2(-dn.y, dn.x)));
  csz *= 1.0 + float(max(s.L, 0)) * 0.6;
  vec4 c = cells(q, vec2(csz * (1.0 + P4.y * slope * 8.0), csz), P0.z, 31);
  float loose = (P4.z > 0.5 && P4.z < 1.5) ? 1.0 : 1.0 - s.wear * 0.6;
  a.tone += (c.z - 0.5) * 2.0 * P1.w * loose;
  if (P4.z > 1.5 && s.L <= 1) {
    float rp = fract(m.x * 1.7 + vnoise(m * 0.7) * 1.5);
    if (rp < 0.12) a.tone += 0.8; else if (rp < 0.24) a.tone -= 0.5;
  }
  if (s.L <= 1) {
    ivec2 pc = ivec2(floor(px / max(P4.x, 1.0)));
    float pp = P0.w * 0.06 * uDetail * loose;
    if (h1s(pc, 33) < pp) a.tone += 1.6;
    else if (h1s(pc + ivec2(0, 1), 33) < pp) a.tone -= 1.4;
  }
  if (s.L <= 0 && s.wear > 0.7 && P5.w > 0.0) {
    vec2 fm = m / 0.45; ivec2 fcell = ivec2(floor(fm)); vec2 fl = fract(fm) - 0.5;
    if (h1s(fcell, 35) < 0.35 * P5.w && length(fl * vec2(1.0, 0.6)) < 0.22) a.tone -= 0.9;
  }
  if (s.damp > 0.5) a.tone -= (s.damp - 0.5) * 3.0 * P3.z;
  return a;
}

// ---------- WOOD: planks with grain, knots, splits; bark fissures; shingles; weathering
Art artWood(S s, vec4 P0, vec4 P1, vec4 P3, vec4 P4, vec4 P5){
  Art a = artInit(s.slot);
  vec2 px = vec2(s.t) + 0.5; vec2 m = px / s.tpm;
  float csz = max(1.0, P0.x * uCluster);
  int v = int(P4.z + 0.5);
  if (v == 1) {
    vec4 c = cells(px, vec2(csz * P0.y, csz * 1.3), 0.6, 41);
    a.tone += (c.z - 0.5) * 1.6 * P1.w;
    if (c.y - c.x < 0.9) a.tone -= 1.0 + 1.5 * P1.y;
    else if (c.w < -0.15) a.tone += 0.6 * P1.x;
  } else if (v == 3) {
    float rh = max(P4.y, 0.05), sw = max(P4.x, 0.05);
    float row = floor(m.y / rh);
    float off = fract(row * 0.5) * sw;
    float col = floor((m.x + off) / sw);
    ivec2 id = ivec2(int(col), int(row));
    vec2 l = vec2(m.x + off - col * sw, m.y - row * rh) * s.tpm;
    float rpx = rh * s.tpm;
    a.tone += (h1(id) - 0.5) * 1.6 * P1.w;
    if (rpx >= 3.0) {
      if (l.y < 1.0) a.tone -= 1.0 + 1.5 * P1.y;
      else if (l.y > rpx - 1.0) a.tone += 0.6 * P1.x;
      if (l.x < 1.0 && rpx >= 5.0) a.tone -= 0.8;
    }
  } else {
    float pw = max(P4.x, 0.04);
    float row = floor(m.y / pw);
    float ly = (m.y - row * pw) * s.tpm, ppx = pw * s.tpm;
    float rh = h1(ivec2(int(row), s.slot * 17 + 3));
    a.tone += (rh - 0.5) * 1.4 * P1.w;
    float seg = 1.6 + rh * 1.6;
    float sx = m.x + rh * 5.0; float segi = floor(sx / seg); float lx = (sx - segi * seg) * s.tpm;
    ivec2 pid = ivec2(int(segi), int(row));
    if (ppx >= 3.0) {
      if (ly < 1.0 || (lx < 1.0 && ppx >= 4.0)) a.tone -= 1.0 + 1.6 * P1.y;
      else {
        if (ly > ppx - 1.0) a.tone += 1.0 * P1.x;
        vec4 gr = cells(px, vec2(csz * P0.y, csz), 0.2, 43);
        a.tone += (gr.z < 0.22 ? -0.8 : (gr.z > 0.82 ? 0.6 : 0.0)) * P5.w;
        if (s.L <= 0 && h1s(pid, 45) < P4.y) {
          vec2 kc = vec2(h1s(pid, 46) * seg * s.tpm, (0.3 + 0.4 * h1s(pid, 47)) * ppx);
          float kl = length((vec2(lx, ly) - kc) / vec2(2.2, 1.1));
          if (kl < 0.8) a.tone -= 1.6; else if (kl < 1.8) a.tone -= 0.6;
        }
        if (lx < 4.0 && abs(ly - ppx * 0.5) < 0.5 && h1s(pid, 48) < P0.w) a.tone -= 1.4;
      }
    } else {
      a.tone += (vnoise(m * 1.5) - 0.5) * 0.8 * P1.w;
    }
    if (v == 2) {
      vec3 H = normalize(uSunDir + s.V);
      float sp = pow(max(dot(s.N, H), 0.0), 12.0) * s.shadow;
      if (sp > 0.3 && abs(ly - ppx * 0.6) < max(1.0, ppx * 0.15)) a.tone += 1.5;
    }
  }
  if (P4.w > 0.0 && s.sky > 0.5) {
    float w = P4.w * (0.3 + max(s.N.y, 0.0) * 0.8 + (min(s.eTop, s.eSide) < 2.0 ? 0.3 : 0.0));
    if (vnoise(m * 2.0 + 5.0) < w * 0.7) a.pal = PAL_WEATHERED;
  }
  if (s.damp > 0.55) a.tone -= (s.damp - 0.55) * 2.0 * P3.z;
  float mossAmt = P3.x * (s.damp + (1.0 - s.shadow) * 0.3 + max(-s.N.z, 0.0) * 0.3);
  if (v != 2 && vnoise(m * 1.5 + 9.0) * 0.8 + h1s(s.t, 49) * 0.2 < mossAmt * 0.6 - 0.05) a.pal = PAL_MOSS;
  if (brushesOn() && s.L <= 0 && v != 1) { // knots sit on the grain, a few per board, never on joints
    float cv = 0.0;
    for (int jj = 0; jj <= 1; jj++) for (int ii = 0; ii <= 1; ii++) {
      ivec2 cell = ivec2(floor(vec2(s.t) / vec2(22.0, 8.0))) - ivec2(ii, jj);
      ivec2 anc = cell * ivec2(22, 8) + ivec2(3 + int(h1s(cell, 141) * 15.0), 2 + int(h1s(cell, 142) * 4.0));
      if (h1s(cell, 143) > P4.y * 0.5 + P0.w * 0.3) continue;
      int bi = brushPick(BK_KNOT, h1s(cell, 144));
      int o = h1s(cell, 145) > 0.5 ? 4 : 0;
      if (applyRole(a, cv, brushRole(bi, s.t - anc, o, 1), bi, o, vec2(-0.6, 0.8))) break;
    }
  }
  return a;
}

// ---------- METAL: sparse glints, hard edges, rivets, scratches, rust / patina
Art artMetal(S s, vec4 P0, vec4 P1, vec4 P3, vec4 P4, vec4 P5){
  Art a = artInit(s.slot);
  vec2 px = vec2(s.t) + 0.5; vec2 m = px / s.tpm;
  int v = int(P4.z + 0.5);
  a.tone += (vnoise(m * 0.8 + float(s.slot)) - 0.5) * 0.8 * P1.w;
  if (s.eTop < 1.0) a.tone += 1.5 * P1.x;
  else if (s.eBot < 1.0) a.tone -= 1.5 * P1.y;
  else if (s.eSide < 1.0) a.tone -= 0.8 * P1.y;
  vec3 R = reflect(-uSunDir, s.N);
  float sp = pow(max(dot(R, s.V), 0.0), 20.0) * s.shadow * uSun;
  if (sp > 0.3 && h1s(s.t, 51) > P1.z * 0.9) a.force = 7;
  else if (sp > 0.1) a.tone += 1.0;
  float rs = max(P4.x, 0.05) * s.tpm;
  if (s.L <= 0 && P0.w > 0.2 && rs >= 6.0 && min(s.eSide, min(s.eTop, s.eBot)) > 1.0) {
    vec2 rc = (fract(m / max(P4.x, 0.05)) - 0.5) * rs;
    if (length(rc) < 0.75) a.tone += 1.6; else if (length(rc - vec2(0.0, -1.0)) < 0.75) a.tone -= 1.4;
  }
  if (s.L <= 0 && P4.y > 0.0) {
    ivec2 sc = ivec2(floor(px / 12.0));
    if (h1s(sc, 53) < P4.y * 0.5) {
      vec2 l = px - vec2(sc) * 12.0;
      if (abs(l.x - l.y * (0.5 + h1s(sc, 54)) - h1s(sc, 55) * 6.0) < 0.5 && l.y < 8.0) a.tone += 0.9;
    }
  }
  if (v != 3 && P5.w > 0.0) {
    float edge = min(s.eSide, min(s.eTop, s.eBot));
    float amt = P5.w * (0.25 + s.damp * 0.6 + (s.eBot < 3.0 ? 0.35 : 0.0) + (edge < 2.0 ? 0.2 : 0.0) + (1.0 - s.ao) * 0.3) * (0.5 + P4.w);
    vec4 c = cells(px, vec2(max(1.5, P0.x * uCluster * 1.5)), 0.8, 57);
    if (c.z * 0.45 + vnoise(m * 2.5) * 0.55 < amt * 0.75) {
      a.pal = v == 2 ? PAL_PATINA : PAL_RUST; a.tone -= 0.3; if (a.force == 7) a.force = -1;
    }
  }
  return a;
}

// ---------- WATER: depth tone, drifting horizontal ripple clusters, lapping foam, ice
Art artWater(S s, vec4 P0, vec4 P1, vec4 P3, vec4 P4, vec4 P5){
  Art a = artInit(s.slot);
  vec2 px = vec2(s.t) + 0.5; vec2 m = px / s.tpm;
  float shore = s.wear;
  a.tone -= shore * 1.6;
  float an = P3.w;
  if (uSnow > 0.85) {
    a.pal = PAL_ICE; a.tone = (vnoise(m * 0.6) - 0.5) * 1.2;
    float d1 = abs(fract((px.x - px.y * 0.6) / 23.0) - 0.5) * 23.0;
    if (d1 < 0.5 && vnoise(m * 1.3) > 0.5) a.force = 7;
    vec4 c = cells(px, vec2(9.0, 6.0), 1.0, 61); if (c.y - c.x < 0.6) a.tone -= 1.0;
    return a;
  }
  float row = floor(px.y / 2.0);
  float ph = vnoise(vec2(px.x / (max(P0.x * uCluster, 1.0) * P0.y * 1.5) + uTime * 0.5 * an, row * 0.71));
  if (ph > 0.7) a.tone += 1.0; else if (ph < 0.22) a.tone -= 0.8;
  // foam: bands that follow the shoreline contour, lapping in and out together
  float lap = 0.07 + 0.035 * sin(uTime * 1.4 * an + m.x * 0.6 + m.y * 0.4) + vnoise(m * 1.5) * 0.04;
  float fz = shore / lap;
  vec4 fc = cells(px, vec2(4.0, 2.5), 0.3, 63);
  if (brushesOn() && shore < 0.22 && s.L <= 1) { // foam curls ride the lapping band, drifting with it
    ivec2 sh = ivec2(int(uTime * 2.0 * an) % 4096, 0); float cv = 0.0;
    for (int j = 0; j <= 1; j++) for (int i = 0; i <= 1; i++) {
      ivec2 cell = ivec2(floor(vec2(s.t + sh) / vec2(9.0, 5.0))) - ivec2(i, j);
      ivec2 anc = cell * ivec2(9, 5) + ivec2(1 + int(h1s(cell, 151) * 6.0), 1 + int(h1s(cell, 152) * 3.0)) - sh;
      if (h1s(cell, 153) > 0.55 - shore * 2.0) continue;
      int bi = brushPick(BK_FOAM, h1s(cell, 154));
      int o = h1s(cell, 155) > 0.5 ? 4 : 0;
      if (applyRole(a, cv, brushRole(bi, s.t - anc, o, 1), bi, o, vec2(-0.6, 0.8))) return a;
    }
  }
  if (fz + (fc.z - 0.5) * 0.6 < 1.0) { a.pal = PAL_FOAM; a.tone = fz < 0.4 ? 1.5 : (fc.z > 0.5 ? 0.6 : -0.4); }
  return a;
}

// ---------- FOLIAGE: overlapping leaf masses whose light/shadow boundaries follow cluster shapes
Art artFoliage(S s, vec4 P0, vec4 P1, vec4 P3, vec4 P4, vec4 P5){
  Art a = artInit(s.slot);
  vec2 px = vec2(s.t) + 0.5; vec2 m = px / s.tpm;
  float csz = max(1.5, P0.x * uCluster);
  float sway = sin(uTime * 1.3 * P3.w + m.x * 0.25 + m.y * 0.15) * uWind;
  px.x += floor(sway * 1.6 + 0.5); // coordinated 1px sway of whole masses
  vec4 c = cells(px, vec2(csz, csz / P0.y), P0.z, 71);
  a.tone += (c.z - 0.5) * 1.6 * P1.w;
  a.tone += c.w > 0.15 ? -0.7 : 0.5;
  if (c.y - c.x < 0.8 && c.w > 0.0) a.tone -= 1.0 * P1.y;
  float bl = max(dot(-s.V, uSunDir), 0.0);
  if (bl > 0.6 && s.N.y < 0.3 && c.z > 0.6) a.tone += P5.w * 1.2;
  if (s.L <= 0 && c.z < P0.w * 0.12 && c.x < 1.0) { a.pal = PAL_FLOWERS; a.force = 2; }
  return a;
}


// ---------- CANOPY (botanical structures 6/7): pixel-artist leaf grammar on lit masses
// leaf cells (staggered lattice) shift the light threshold, so value boundaries are built from leaves;
// detail only where light falls; quiet, cohesive shadow masses with rare depth gaps; sparse glints.
Art artCanopy(S s, vec4 P0, vec4 P1, vec4 P5){
  Art a = artInit(s.slot);
  float cs = max(2.5, P0.x * 1.6);                 // leaf size (art px)
  vec2 px = vec2(s.t) + 0.5;
  vec4 c = cells(px, vec2(cs, cs * 0.85), 0.35, 97); // overlapping leaf "scales"
  float hc = c.z;
  bool border = c.y - c.x < 0.75;
  bool lower = c.w > 0.12, upper = c.w < -0.22;
  float ndl = dot(s.N, uSunDir);
  bool lit = s.shadow > 0.5 && ndl > 0.05;
  float core = 1.0 - s.ao, tv = P1.w, det = P0.w * (s.L <= 1 ? 1.0 : 0.35);
  vec2 m = px / s.tpm;
  a.tone += (vnoise(m * 0.6 + 3.0) - 0.5) * 0.6 * tv;      // broad patches within a mass
  if (lit) {
    a.tone += (hc - 0.5) * 0.9 * tv;                         // leaf-to-leaf value: band edges follow leaves
    if (border && lower) a.tone -= 1.0 * det;               // each leaf casts a sliver of shadow on the one below
    else if (upper && hc > 0.35) a.tone += 0.45 * det;      // lit upper rim of a leaf
    a.tone += P1.x * 0.8 * smoothstep(0.45, 0.85, ndl) * (0.5 + 0.5 * s.ao);
    if (s.L <= 0 && ndl > 0.5 && s.ao > 0.7 && s.E > 0.4 && upper && h1s(ivec2(floor(px / cs)), 211) > 1.0 - 0.06 * P1.z * P1.x) a.force = 7; // glint
  } else {
    // shadow: quiet and cohesive; only some leaf edges survive, rare deep gaps show depth
    a.tone += (hc - 0.5) * 0.35 * tv;
    if (border && lower && hc > 0.55) a.tone -= 0.6 * det;
    if (core > 0.4 && border && hc < 0.25 * P1.y) a.tone -= 1.2;
    a.tone -= core * 0.5 * P1.y;
    float bl = max(dot(-s.V, uSunDir), 0.0);               // back-light: thin fringe leaves glow
    if (bl > 0.55 && s.ao > 0.75 && upper) a.tone += P5.w * 1.5;
  }
  return a;
}

// ---------- BARK (botanical structure 8): plates and fissures that follow growth (u = along the limb),
// ridge highlights, core shadow past the terminator and reflected light beyond it, moss on top
Art artBark(S s, vec4 P1, vec4 P3, vec4 P4){
  Art a = artInit(s.slot);
  vec2 m = (vec2(s.t) + 0.5) / s.tpm;
  float w = max(P4.x, 0.05);
  float pv = m.y + (vnoise(vec2(m.x * 1.3, m.y * 3.0)) - 0.5) * w * 1.2;
  float plate = floor(pv / w), fx = fract(pv / w);
  float ph = h1(ivec2(int(plate), 41));
  float seglen = w * (2.5 + 2.0 * ph);
  float seg = m.x / seglen + ph * 7.0, fy = fract(seg);
  float hp = h1(ivec2(int(plate), int(floor(seg))));
  float ndl = dot(s.N, uSunDir);
  bool lit = s.shadow > 0.5 && ndl > 0.05;
  float fxp = fx * w * s.tpm;
  bool crack = fy * seglen * s.tpm < 1.0 && hp > 0.35;
  if (s.L <= 1 && (fxp < 1.0 || crack)) a.tone -= 1.6 * P1.y;
  else {
    a.tone += (hp - 0.5) * 0.8 * P1.w;
    if (fxp < 2.0 && s.L <= 1) a.tone += (lit ? 0.7 : 0.35) * P1.x; // plate ridge beside the fissure
    // pixel-scale strokes along the grain: short dark dashes and occasional lit flecks, like hand-pixelled bark
    float colH = h1(ivec2(s.t.y, 613)), segL = 3.0 + floor(colH * 5.0);
    float sh = h1(ivec2(s.t.y, int(floor((float(s.t.x) + colH * 31.0) / segL))) + ivec2(0, 9));
    if (sh < 0.24 * P1.y) a.tone -= 1.0;
    else if (sh > 0.9 && (lit || ndl > 0.2)) a.tone += 0.5;
  }
  if (!lit && ndl > 0.2) a.tone += 0.8;                     // half-light: the sun side still turns toward the light under the crown
  if (ndl < 0.08 && ndl > -0.25) a.tone -= 0.6;              // core shadow
  else if (ndl < -0.5 && s.N.y < 0.2) a.tone += 0.55;        // reflected light from the ground
  if (P3.x > 0.0 && s.N.y + (vnoise(m * 2.0) - 0.5) * 0.5 > 1.0 - P3.x * 0.55) { a.pal = PAL_MOSS; a.tone *= 0.4; }
  return a;
}

// ---------- LEAF CANOPY (botanical structure 9): authored leaf-cluster sprites on instanced cards.
// Light comes from the baked MASS-coherent normal; the sprite role only says where a leaf's lit edge,
// body and shadowed edge are. Shadowed leaves fall quiet; leaves lit from behind transmit light.
Art artLeaf(S s, vec4 P0, vec4 P1, vec4 P5){
  Art a = artInit(s.slot);
  int role = int(s.eTop + 0.5);
  float ndl = dot(s.N, uSunDir);
  bool sun = s.shadow > 0.5, lit = sun && ndl > 0.0;
  float core = 1.0 - s.ao, det = P0.w;
  if (lit) {
    if (role == 3) a.tone += 0.35 + 0.6 * P1.x;
    else if (role == 1) a.tone -= 0.4 + 0.9 * det;
    if (role == 3 && s.L <= -1 && ndl > 0.45 && s.ao > 0.7 && h1s(s.t, 211) > 1.0 - 0.03 * P1.z) a.force = 7;
  } else if (sun) { // transmission: the sun is behind this leaf
    if (role == 2) a.tone += 1.5 * P5.w; else if (role == 3) a.tone += 1.1 * P5.w; else a.tone -= 0.4;
  } else {
    if (role == 3) a.tone += 0.3 * det; else if (role == 1) a.tone -= 0.6 * det * s.ao;
    a.tone -= core * 0.35 * P1.y;
  }
  return a;
}

Art artFire(S s, vec4 P3){
  Art a = artInit(s.slot);
  vec2 px = vec2(s.t) + 0.5;
  float n = vnoise(vec2(px.x / 3.0, px.y / 3.0 - uTime * 7.0 * P3.w));
  float up = clamp(s.N.y * 0.5 + 0.5, 0.0, 1.0);
  a.force = clamp(int(2.0 + n * 5.0 + (1.0 - up) * 1.5), 1, 7);
  return a;
}

float aerialStep(float dist){ return floor(clamp((dist - 24.0) / 22.0, 0.0, 3.0)); } // 0..3 at 46 / 68 / 90 m
int reducePalette(int idx){
  int ps = clamp(uPalSize, 2, 8);
  if (ps >= 8) return idx;
  return int(floor(floor(float(idx) / 7.0 * float(ps - 1) + 0.5) / float(ps - 1) * 7.0 + 0.5));
}

// illustrative light value: direct (texel-centre shadow) + sky ambient + artistic AO + fire
float lum3(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
// shift a colour toward a light's hue while keeping its value: lighting changes colour, never erases ramp detail
vec3 hueToward(vec3 c, vec3 tint, float w){ return mix(c, tint * (lum3(c) / max(lum3(tint), 1e-3)), w); }
bool artLight(){ return stageOn(32) && uMode == 4; }
float lightValue(S s){
  float ndl = max(dot(s.N, uSunDir), 0.0);
  float direct = ndl * s.shadow * uSun;
  if (artLight()) {
    // shadows keep detail: AO at partial strength, lifted ambient floor (more of it under overcast skies)
    // ambient terms are stepped so their contours do not crawl with per-pixel normals / interpolated AO
    float ao = mix(1.0, floor(s.ao * 4.0 + 0.5) / 4.0, 0.6);
    float amb = (0.6 + 0.4 * floor(s.N.y * 3.0 + 0.5) / 3.0) * ao * (0.28 + 0.3 * clamp(1.0 - uSun, 0.0, 1.0) * (1.0 - uNight));
    float l = direct * 0.8 + amb - (1.0 - ao) * 0.18;
    if (abs(s.N.y) < 0.6 && s.ground < 0.3 && s.eBot < 2.0) l -= 0.1; // contact shadow where a wall meets the ground
    return max(clamp(l, 0.1, 1.0), s.fire * 0.9 * uFireBoost);
  }
  float amb = (0.55 + 0.45 * s.N.y) * s.ao;
  float l = clamp(direct * 0.8 + amb * 0.24 - (1.0 - s.ao) * 0.22, 0.0, 1.0);
  return max(l, s.fire * 0.9 * uFireBoost);
}

uniform ivec2 uPalOvr;
vec3 shadeSurface(S s, out int palOut, out int idxOut){
  vec4 P0 = MP(s.slot, 0), P1 = MP(s.slot, 1), P2 = MP(s.slot, 2), P3 = MP(s.slot, 3), P4 = MP(s.slot, 4), P5 = MP(s.slot, 5);
  int fam = int(P5.x + 0.5);
  Art a;
  int stS = int(MP(s.slot, 6).x + 0.5);
  if (stS == 9 && fam == F_FOLIAGE) a = artLeaf(s, P0, P1, P5);
  else if ((stS == 7 || stS == 6) && fam == F_FOLIAGE) a = artCanopy(s, P0, P1, P5);
  else if (stS == 8 && fam == F_WOOD) a = artBark(s, P1, P3, P4);
  else if (fam == F_STONE) a = artStone(s, P0, P1, P3, P4, P5);
  else if (fam == F_GRASS) a = artGrass(s, P0, P1, P3, P4, P5);
  else if (fam == F_DIRT) a = artDirt(s, P0, P1, P3, P4, P5);
  else if (fam == F_WOOD) a = artWood(s, P0, P1, P3, P4, P5);
  else if (fam == F_METAL) a = artMetal(s, P0, P1, P3, P4, P5);
  else if (fam == F_WATER) a = artWater(s, P0, P1, P3, P4, P5);
  else if (fam == F_FOLIAGE) a = artFoliage(s, P0, P1, P3, P4, P5);
  else if (fam == F_FIRE) a = artFire(s, P3);
  else a = artInit(s.slot);
  // species palettes (Battlefield conifers): while a prototype is baked, its needles and bark take their own ramps in place
  // of the foliage / bark slot palette; overlays (moss, snow, dry tips) still apply on top. 0 = the slot's own palette.
  if (uPalOvr.x > 0 && fam == F_FOLIAGE && a.pal == s.slot) a.pal = uPalOvr.x - 1;
  vec2 m = (vec2(s.t) + 0.5) / s.tpm;
  if (uPalOvr.y > 0 && s.slot == S_BARK && a.pal == PAL_MOSS) { // dry mountain wood: grey-green lichen crusts, moss only in patches
    float q = vnoise(m * 1.3 + 5.0); a.pal = q < 0.3 ? PAL_MOSS : q < 0.62 ? PAL_LICHEN : s.slot; if (a.pal != PAL_MOSS) a.tone = a.tone * 2.5; }
  if (uPalOvr.y > 0 && s.slot == S_BARK && a.pal == s.slot) a.pal = uPalOvr.y - 1;
  // material interaction: soot / char around fire
  if (s.soot > 0.02 && (fam == F_STONE || fam == F_WOOD || fam == F_DIRT || fam == F_GRASS)) {
    if (s.soot * 1.4 - vnoise(m * 1.8) * 0.6 > 0.35) a.pal = PAL_SOOT;
  }
  // material interaction: snow settles on sky-exposed, upward-facing surfaces + irregular caps on top edges
  if (uSnow > 0.0 && P3.y > 0.0 && s.sky > 0.5 && fam != F_WATER && fam != F_FIRE) {
    float acc = s.N.y - (1.0 - uSnow * P3.y) * 0.95 + (vnoise(m * 1.6) - 0.5) * 0.35 + (h1(s.t) - 0.5) * 0.08;
    bool cap = s.N.y < 0.4 && s.eTop < floor(1.0 + 2.5 * h1(ivec2(s.t.x, 7))) * uSnow * P3.y;
    if (acc > 0.12 || cap) {
      a.pal = PAL_SNOW; a.tone = (vnoise(m * 0.5) > 0.72 ? 0.5 : 0.0); a.force = -1;
      if (s.L <= 0 && h1s(s.t, 81) > 0.996 && s.shadow > 0.5) a.force = 7;
    }
  }
  float l = lightValue(s);
  int lvI = uLevels; if (fam == F_METAL) lvI = min(lvI, 3);
  if (stageOn(64) && uMode == 4 && a.force < 0) {
    // artistic abstraction: with distance (and on unemphasised surfaces) intra-plane texture is quietened and
    // the light ramp collapses toward three plane values (lit / half / shadow), so masses stay readable
    float k = smoothstep(26.0, 75.0, s.dist) * (1.0 - 0.6 * s.E);
    float rest = s.E < 0.35 ? 0.3 : 0.0;   // visual rest away from focal areas
    a.tone *= 1.0 - clamp(0.75 * k + rest, 0.0, 0.85);
    if (k > 0.5) lvI = min(lvI, 3);
  }
  float lv = float(max(lvI, 2));
  float q = l * (lv - 1.0), qi = floor(q), qf = q - qi;
  float dith = P2.x * uDitherG * s.curved;
  float bandF = dith > 0.01 ? qi + step(bayer(s.t), smoothstep(0.5 - dith * 0.2, 0.5 + dith * 0.2, qf)) : floor(q + 0.5);
  float band = bandF / (lv - 1.0);
  float ndv = dot(s.N, s.V);
  float rimT = (P2.y > 0.0 && ndv < 0.3 * P2.y && dot(s.V, uSunDir) < -0.1 && dot(s.N, uSunDir) > 0.0 && s.shadow > 0.5) ? 1.0 : 0.0;
  int idx = a.force >= 0 ? a.force : int(floor(mix(P5.y, P5.z, band) + a.tone + rimT + 0.5));
  if (stageOn(4) && uAtmos > 0.0) { // atmospheric perspective, part 1: distant values compress toward the mid-tone
    float k = aerialStep(s.dist);
    idx = int(floor(mix(float(idx), 3.6, k * 0.2 * uAtmos) + 0.5));
  }
  if (artLight() && a.force < 0) { // selective highlights: the top index is reserved for focal, directly lit edges
    if (idx >= 7 && s.E < 0.55) idx = 6;
    if (s.E > 0.7 && s.shadow > 0.5 && dot(s.N, uSunDir) > 0.3 && s.eTop < 1.0 && s.L <= 1) idx += 1;
  }
  idx = reducePalette(clamp(idx, 0, 7));
  palOut = a.pal; idxOut = idx;
  vec3 col = palC(a.pal, idx);
  if (artLight() && fam != F_FIRE && fam != F_WATER && a.pal != PAL_SNOW) {
    float lit = (dot(s.N, uSunDir) > 0.05 && s.shadow > 0.5) ? 1.0 : 0.0;
    // sky-coloured shadows: faces turned from the sun take the hue of the sky they see
    col = hueToward(col, uSkyCol, (1.0 - lit) * (s.N.y > 0.5 ? 0.38 : 0.24) * mix(0.55, 1.0, s.sky) * (1.0 - 0.5 * uNight));
    // warm key light on sunlit planes (warm/cool separation)
    col = hueToward(col, uLightCol, lit * 0.16 * uSun);
    // bounce: lower walls pick up the vegetation they face, in two stepped bands so it reads as clusters
    if (s.N.y < 0.5 && s.ground < 2.5) {
      float b = floor((1.0 - s.ground / 2.5) * (1.0 - max(s.N.y, 0.0)) * 2.0 + 0.35) * 0.5;
      col = hueToward(col, uBounceCol, b * (lit > 0.5 ? 0.1 : 0.24)) * (1.0 + b * 0.07 * (1.0 - lit));
    }
  }
  col += vec3(0.32, 0.14, 0.03) * floor(s.fire * 3.0) / 3.0 * uFireBoost;
  return col;
}

// MODE 3: authored tiles (palette-index art with artist-made LOD variants), banded lighting, no grammar
vec3 shadeAuthored(S s, out int palOut, out int idxOut){
  int fam = famOf(s.slot);
  int k = clamp(s.L, 0, 2);
  int ts = 32 >> k;
  ivec2 tt = s.t;
  if (s.L < 0) tt = ivec2(floor(vec2(s.t) / exp2(float(-s.L))));
  if (s.L > 2) tt = s.t * (1 << (s.L - 2));
  if (fam == F_WATER) tt.x += int(uTime * 4.0);
  if (fam == F_FIRE) tt.y -= int(uTime * 14.0);
  ivec2 tc = ivec2(tt.x & (ts - 1), tt.y & (ts - 1));
  int ti = int(texelFetch(uTiles, ivec2(k * 32 + tc.x, s.slot * 32 + tc.y), 0).r * 255.0 + 0.5);
  float lv = float(max(uLevels, 2));
  float band = floor(lightValue(s) * (lv - 1.0) + 0.5);
  int off = int(band) - int(floor((lv - 1.0) * 0.55));
  int idx = fam == F_FIRE ? ti : clamp(ti + off, 0, 7);
  idx = reducePalette(idx);
  palOut = s.slot; idxOut = idx;
  return palC(s.slot, idx) + vec3(0.32, 0.14, 0.03) * floor(s.fire * 3.0) / 3.0 * uFireBoost;
}

// banded sky: palette gradient with direction-anchored selective dithering, chunky clouds, sun/moon
vec3 skyColor(vec3 d){
  float el = d.y, az = atan(d.z, d.x);
  ivec2 dc = ivec2(floor(vec2(az, el) / max(uArtPix, 0.0005)));
  // B / C: the sky is shaded per direction cell at the ARTISTIC resolution (anchored to the sky, not to the framebuffer)
  if (uCellK.y > 1.01) { vec2 ae = (vec2(dc) + 0.5) * max(uArtPix, 0.0005); az = ae.x; el = ae.y; d = vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az)); }
  float t = pow(clamp(el, 0.0, 1.0), 0.55) * 7.0;
  int i = int(floor(t) + step(bayer(dc), smoothstep(0.3, 0.7, fract(t))));
  i = el < 0.0 ? 0 : clamp(i, 0, 7);
  vec3 c = palC(PAL_SKY, i);
  if (el > 0.02) {
    vec2 cp = vec2(az * 4.0 + uTime * 0.004, el * 11.0);
    float n = vnoise(cp) * 0.65 + vnoise(cp * 2.3) * 0.35;
    if (n > 0.6) {
      float below = vnoise(cp - vec2(0.0, 0.18)) * 0.65 + vnoise((cp - vec2(0.0, 0.18)) * 2.3) * 0.35;
      c = palC(PAL_SNOW, n > 0.67 ? (below < 0.6 ? 4 : 6) : 3);
    }
  }
  float sd = dot(d, uSunDir);
  if (sd > 0.9985) c = uNight > 0.5 ? vec3(0.85, 0.9, 1.0) : vec3(1.0, 0.97, 0.82);
  else if (sd > 0.996 && uNight < 0.5) c = mix(c, vec3(1.0, 0.92, 0.7), 0.5);
  if (uNight > 0.5 && el > 0.05 && h1(dc) > 0.996) c = vec3(0.9, 0.92, 1.0);
  return c;
}
vec3 atmos(vec3 col, float dist){
  if (stageOn(4) && uMode == 4) { // part 2: stepped haze toward the horizon colour (cooler with depth)
    float k = aerialStep(dist);
    vec3 haze = mix(palC(PAL_SKY, 1), palC(PAL_SKY, 3), 0.35 + k * 0.12);
    return mix(col, haze, k * 0.15 * uAtmos);
  }
  return mix(col, palC(PAL_SKY, 1), (step(42.0, dist) * 0.22 + step(72.0, dist) * 0.22) * uAtmos);
}
// layered haze (stage 6): a ground mist layer below uHaze.x, thickening in stepped bands with depth into it
vec3 atmos(vec3 col, float dist, float y){
  col = atmos(col, dist);
  if (artLight()) {
    float h = clamp((uHaze.x - y) / uHaze.y, 0.0, 1.0) * smoothstep(6.0, 30.0, dist);
    float far = step(60.0, dist) * 0.25 + step(90.0, dist) * 0.25; // distant veil, more under overcast
    float k = floor(clamp(h + far * (uHaze.z - 0.6), 0.0, 1.0) * 4.0) / 4.0;
    col = mix(col, uHazeCol, k * 0.48 * min(uAtmos, 1.2));
  }
  return col;
}
`;

// ---------------------------------------------------------------- G-PASS (deferred)
export const GPASS_FS = HEAD + VARYINGS_IN + COMMON + UNI + GATHER + `
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2; layout(location=3) out vec4 o3;
void main(){
  GOut g = gather(vW, vN, vT, vB, vUV, vFace, vSlot, vAO);
  if (g.kill) discard;
  o0 = g.o0; o1 = g.o1; o2 = g.o2; o3 = g.o3;
}`;

// profiling probe only (S.gpassProbe): same geometry and leaf-shape cut-outs as the shadow pass, no material gather.
// Splits G-pass time into rasterisation/overdraw versus per-fragment material work. Output is not a valid G-buffer.
export const GPROBE_FS = HEAD + COMMON + `
in vec2 vUV; in vec4 vFace;
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2; layout(location=3) out vec4 o3;
void main(){
  if (vFace.w < -9.5) { float mpp = (-vFace.w - 10.0) / 16.0; if (leafRole(int(vFace.x + 0.5), 0, ivec2(floor(vUV / mpp))) == 0) discard; }
  else if (vFace.w < 0.0 && cardCut(vUV, -vFace.w, 16.0)) discard;
  o0 = vec4(0.05); o1 = vec4(0.0); o2 = vec4(0.0); o3 = vec4(0.0); }`;

// ---------------------------------------------------------------- FORWARD texel-space shading (no G-buffer)
export const FORWARD_FS = HEAD + VARYINGS_IN + COMMON + UNI + GATHER + DECODE + ART + `
out vec4 frag;
void main(){
  GOut g = gather(vW, vN, vT, vB, vUV, vFace, vSlot, vAO);
  if (g.kill) discard;
  S s = decode(g.o0, g.o1, g.o2, g.o3);
  s.V = normalize(uCam - vW); s.dist = length(uCam - vW);
  int pal, idx;
  vec3 c = uMode == 3 ? shadeAuthored(s, pal, idx) : shadeSurface(s, pal, idx);
  frag = vec4(atmos(c, s.dist, vW.y), 1.0);
}`;

// ---------------------------------------------------------------- RESOLVE (deferred artistic construction)
export const RESOLVE_FS = HEAD + COMMON + UNI + DECODE + ART + `
uniform sampler2D uG0; uniform sampler2D uG1; uniform sampler2D uG2; uniform sampler2D uG3; uniform sampler2D uDepth;
uniform ivec2 uOrigin; uniform ivec2 uSize; uniform mat4 uInvVP; uniform mat4 uVP; uniform int uDebug; uniform int uStrokes;
layout(location=0) out vec4 frag;
S fetchS(ivec2 p){ return decode(texelFetch(uG0, p, 0), texelFetch(uG1, p, 0), texelFetch(uG2, p, 0), texelFetch(uG3, p, 0)); }
vec3 worldAt(ivec2 p, float d){
  vec2 ndc = (vec2(p - uOrigin) + 0.5) / vec2(uSize) * 2.0 - 1.0;
  vec4 w = uInvVP * vec4(ndc, d * 2.0 - 1.0, 1.0); return w.xyz / w.w;
}
bool inEye(ivec2 p){ return p.x >= uOrigin.x && p.y >= uOrigin.y && p.x < uOrigin.x + uSize.x && p.y < uOrigin.y + uSize.y; }
float distAt(ivec2 p){ float d = texelFetch(uDepth, p, 0).r; return d >= 1.0 ? 1e6 : length(worldAt(p, d) - uCam); }
// artistic cell grid (screen-space marks: blades, glints, outline width). uCellK = framebuffer px per art cell.
// Approach A: uCellK = 1 (the art cell IS the framebuffer pixel).
ivec2 cellOf(ivec2 p){ return ivec2(floor(vec2(p - uOrigin) / uCellK)); }
ivec2 repOf(ivec2 c){ return uOrigin + ivec2(floor((vec2(c) + 0.5) * uCellK)); }
int kOut(){ return max(1, int(floor(uCellK.y + 0.5))); }
bool sameSurface(ivec2 q, int sg, vec3 Wg, vec3 ng, float distg){
  if (!inEye(q)) return false;
  vec4 g0 = texelFetch(uG0, q, 0);
  if (int(g0.x * 255.0 + 0.5) != sg) return false;
  float dq = texelFetch(uDepth, q, 0).r; if (dq >= 1.0) return false;
  vec3 Wq = worldAt(q, dq);
  if (abs(dot(Wq - Wg, ng)) > distg * 0.012 + 0.04) return false; // on the same plane / continuous surface
  return dot(octDec(g0.zw * 2.0 - 1.0), ng) > 0.5;
}
// ---- art-texel shading cache (proof of concept). Key = material, art level, art texel and a coarse
// world cell (separates surfaces that share texel coordinates, e.g. leaf cards using the same sprite).
uniform highp usampler2D uCKey; uniform sampler2D uCCol; uniform ivec2 uCDim;
uvec4 texKey(S s, vec3 W){
  ivec3 c = ivec3(floor(W * s.tpm * 0.25)) & 1023;
  return uvec4(uint(s.slot) | (uint(s.L + 8) << 8) | 0x10000u, uint(s.t.x + 32768), uint(s.t.y + 32768), uint(c.x) | (uint(c.y) << 10) | (uint(c.z) << 20));
}
uint khash(uvec4 k){ uint h = k.x * 0x9E3779B1u ^ k.y * 0x85EBCA77u ^ k.z * 0xC2B2AE3Du ^ k.w * 0x27D4EB2Fu;
  h ^= h >> 15; h *= 0x2C1B3C6Du; h ^= h >> 12; h *= 0x297A2D39u; h ^= h >> 15; return h; }
ivec2 kaddr(uint h){ return ivec2(int(h % uint(uCDim.x)), int((h / uint(uCDim.x)) % uint(uCDim.y))); }
bool keyEq(uvec4 a, uvec4 k){ return (a.x & 0xFFFFFu) == k.x && a.yzw == k.yzw; } // bits 20+ of x hold the palette row
// four probes (linear-congruential re-hash); returns true and the address when the texel is cached, else the first
// empty probe to fill. At ~10 % occupancy a texel finds no free probe with probability ~1e-4 (it then stays a band).
bool cacheFind(uvec4 k, out ivec2 a){
  uint h = khash(k); bool got = false; a = kaddr(h);
  for (int i = 0; i < 4; i++) {
    ivec2 ai = kaddr(h); uvec4 si = texelFetch(uCKey, ai, 0);
    if (keyEq(si, k)) { a = ai; return true; }
    if (!got && si.x == 0u) { a = ai; got = true; }
    h = h * 0x9E3779B1u + 0x7F4A7C15u;
  }
  return false;
}

int bladeHeight(S r, out int pal){
  pal = S_GRASS;
  if (r.L >= 2 || uSnow > 0.45 || r.canon < 0.5) return 0;
  vec4 P4 = MP(r.slot, 4), P5 = MP(r.slot, 5);
  int fam = int(P5.x + 0.5);
  ivec2 rc = r.t >> r.rl;
  vec2 m = (vec2(r.t) + 0.5) / r.tpm;
  if (fam == F_GRASS) {
    pal = r.slot;
    float clump = vnoise(m * 0.9 + 4.0);
    float dens = P4.y * (0.15 + clump * 0.85) * (1.0 - uSnow * 2.0) * (1.0 - r.soot) * (stageOn(4) ? mix(0.45, 1.25, r.E) : 1.0);
    if (h1s(rc, 93) > dens * 0.6 * float(1 << r.rl)) return 0;
    float hmax = P4.x * (0.5 + r.damp * 0.4 + clump * 0.4);
    if (r.L == 1) hmax *= 0.6;
    return clamp(int(1.0 + h1s(rc, 94) * hmax), 1, 4);
  }
  if (fam == F_STONE) { // grass growing out of joints at the foot of masonry
    if (r.ground > 0.6 || P5.w <= 0.0 || r.N.y > 0.5) return 0;
    if (h1s(rc, 95) > P5.w * 0.35 * (1.0 - r.ground / 0.6)) return 0;
    return 1 + int(h1s(rc, 96) * 2.0);
  }
  if (fam == F_DIRT) { // stray tufts where vegetation meets the path
    if (r.wear < 0.35 || r.wear > 0.62 || h1s(rc, 97) > 0.2) return 0;
    return 1 + int(h1s(rc, 98) * 2.0);
  }
  return 0;
}

// grass blades: roots are world art-texels; blades are drawn upward in screen space, like an artist would
vec3 grassBlades(ivec2 p, float distP, vec3 col, out bool hit){
  hit = false; ivec2 pc = cellOf(p);
  for (int k = 1; k <= 3; k++) {
    for (int j = 0; j < 3; j++) {
      if (k == 1 && j > 0) break;
      int dx = j == 0 ? 0 : (j == 1 ? -1 : 1);
      ivec2 q = repOf(pc + ivec2(dx, -k));
      if (!inEye(q)) continue;
      int sq = int(texelFetch(uG0, q, 0).x * 255.0 + 0.5);
      if (sq == 0) continue;
      int fq = famOf(sq);
      if (fq != F_GRASS && fq != F_STONE && fq != F_DIRT) continue;
      S r = fetchS(q);
      int bpal; int h = bladeHeight(r, bpal);
      if (h < k) continue;
      int lean = 0;
      if (h >= 2) { float g = windWave((vec2(r.t) + 0.5) / r.tpm); lean = g > 0.45 ? 1 : (g < -0.8 ? -1 : 0); }
      if (dx != (k == h ? lean : 0)) continue;
      if (distP < distAt(q) - 0.05) continue;
      ivec2 rc = r.t >> r.rl;
      int bi = (r.shadow > 0.5 ? 4 : 2) + (k == h ? 1 : 0) + (h1s(rc, 91) > 0.7 ? 1 : 0) - (k == 1 ? 1 : 0);
      if (k == h && h >= 3 && h1s(rc, 92) < MP(r.slot, 5).w * 0.5) bpal = PAL_DRYLEAF;
      hit = true;
      return palC(bpal, reducePalette(clamp(bi, 0, 7))) + vec3(0.32, 0.14, 0.03) * floor(r.fire * 3.0) / 3.0 * uFireBoost;
    }
  }
  return col;
}

vec3 waterExtras(ivec2 p, S s, vec3 W, vec3 rd, vec3 col, int pal, int idx){
  if (pal != s.slot) return col;
  vec4 P0 = MP(s.slot, 0), P3 = MP(s.slot, 3), P4 = MP(s.slot, 4), P5 = MP(s.slot, 5);
  vec2 m = (vec2(s.t) + 0.5) / s.tpm;
  // simplified screen-space reflection, re-expressed in the water's own limited palette
  vec3 R = reflect(rd, vec3(0.0, 1.0, 0.0));
  R.x += (vnoise(vec2(m.x * 1.5, m.y * 4.0 + uTime * 0.8 * P3.w)) - 0.5) * 0.06 * P4.y;
  R = normalize(R);
  float lum = -1.0, sl = 0.3;
  for (int i = 0; i < 16; i++) {
    sl *= 1.32; vec3 Q = W + R * sl;
    vec4 c = uVP * vec4(Q, 1.0);
    if (c.w <= 0.0) break;
    vec2 uv = c.xy / c.w * 0.5 + 0.5;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x >= 1.0 || uv.y >= 1.0) break;
    ivec2 q = uOrigin + ivec2(uv * vec2(uSize));
    float dq = texelFetch(uDepth, q, 0).r;
    if (dq >= 1.0) continue;
    float dd = length(worldAt(q, dq) - uCam), dQ = length(Q - uCam);
    if (dd < dQ - 0.05 && dQ - dd < 2.0 + sl * 0.3) {
      int sq = int(texelFetch(uG0, q, 0).x * 255.0 + 0.5);
      if (famOf(sq) == F_WATER) break;
      float sh = float(int(texelFetch(uG2, q, 0).x * 255.0 + 0.5) >> 7);
      lum = dot(palC(sq, sh > 0.5 ? 5 : 2), vec3(0.3, 0.55, 0.15));
      break;
    }
  }
  if (lum < 0.0) lum = dot(skyColor(R), vec3(0.3, 0.55, 0.15));
  int rowShift = int(floor(uTime * 2.0 * P3.w));
  if (((s.t.y + rowShift) & 3) != 0) {
    int ri = clamp(int(lum * 7.0), 1, 6);
    col = palC(pal, reducePalette(int(floor(mix(float(idx), float(ri), P5.w) + 0.5))));
  }
  // horizontal glint strokes, rooted on world texels, travelling with coherent wave fronts
  for (int dx = -3; dx <= 3; dx++) {
    ivec2 q = repOf(cellOf(p) + ivec2(dx, 0));
    if (!inEye(q)) continue;
    if (int(texelFetch(uG0, q, 0).x * 255.0 + 0.5) != s.slot) continue;
    S r = fetchS(q);
    int lenq = int(P4.x) - max(r.L, 0);
    if (abs(dx) > lenq) continue;
    vec2 mr = (vec2(r.t) + 0.5) / r.tpm;
    ivec2 rc = r.t >> r.rl;
    float gh = h1(ivec2(rc.x >> 2, rc.y));
    float wave = sin(mr.x * 1.3 + mr.y * 2.1 - uTime * 2.4 * P3.w + gh * 6.283);
    if (r.canon > 0.5 && gh > 1.0 - P0.w * 0.12 && wave > 0.8 && r.shadow > 0.5 && r.wear > 0.12) return palC(pal, abs(dx) == lenq ? 6 : 7);
  }
  return col;
}

// selective outlines: only on the occluding side, coloured from the surface's own ramp (sel-out)
vec3 outline(ivec2 p, S s, float dist, vec3 col, int pal, int idx){
  float w = uOutline * MP(s.slot, 2).z * (stageOn(4) ? mix(0.55, 1.2, s.E) : 1.0);
  if (w < 0.15) return col;
  bool sil = false, crease = false;
  ivec2 offs[4] = ivec2[4](ivec2(1, 0), ivec2(-1, 0), ivec2(0, 1), ivec2(0, -1));
  for (int i = 0; i < 4; i++) {
    ivec2 q = p + offs[i] * kOut();
    if (!inEye(q)) continue;
    float dq = distAt(q);
    if (dq > dist * 1.06 + 0.35) { sil = true; break; }
    if (i == 0 || i == 2) if (w > 0.5 && abs(dq - dist) < dist * 0.05) {
      vec4 g0 = texelFetch(uG0, q, 0);
      int sq = int(g0.x * 255.0 + 0.5);
      vec3 nq = octDec(g0.zw * 2.0 - 1.0);
      if (famOf(sq) != famOf(s.slot)) crease = true;
      else if (dot(nq, s.N) < 0.4) {
        if (stageOn(64)) { // abstraction: same-material planes in the same light merge into one shading cluster
          float shq = float(int(texelFetch(uG2, q, 0).x * 255.0 + 0.5) >> 7);
          bool litP = s.shadow > 0.5 && dot(s.N, uSunDir) > 0.05, litQ = shq > 0.5 && dot(nq, uSunDir) > 0.05;
          if (litP != litQ || s.E > 0.6) crease = true;
        } else crease = true;
      }
    }
  }
  int stO = int(MP(s.slot, 6).x + 0.5);
  if (stO == 9) return col; // leaf sprites carry their own authored edges
  if (stO == 6 || stO == 7) { // selective canopy outline: lit leaves meet the background directly; only the
    // shadow side of a mass gets a (coloured, not black) contour, which also separates overlapping masses
    if (!sil) return col;
    bool litP = s.shadow > 0.5 && dot(s.N, uSunDir) > 0.05;
    return litP ? col : palC(pal, max(idx - (w > 0.6 ? 2 : 1), 0));
  }
  if (sil) return palC(pal, w > 0.6 ? 0 : max(idx - 2, 0));
  if (crease) return palC(pal, max(idx - 1, 0));
  return col;
}

vec3 debugColor(S s){
  if (uDebug == 9) return vec3(float(s.slot), float(s.t.x & 255), float(s.t.y & 255)) / 255.0; // texel ID (stereo metric)
  if (uDebug == 1) return palC(s.slot, 5);
  if (uDebug == 2) return s.N * 0.5 + 0.5;
  if (uDebug == 3) { vec3 lc[6] = vec3[6](vec3(1, 0.2, 0.6), vec3(1, 0.5, 0.1), vec3(1, 1, 0.2), vec3(0.2, 1, 0.3), vec3(0.2, 0.6, 1), vec3(0.6, 0.3, 1)); return lc[s.L + 2] * (((s.t.x + s.t.y) & 1) == 0 ? 1.0 : 0.75); }
  if (uDebug == 4) return vec3(s.shadow * 0.7 + 0.15) * vec3(1.0, 0.95, 0.8) * (0.4 + 0.6 * s.ao);
  if (uDebug == 5) return vec3(s.damp, s.wear, s.sky * 0.8);
  if (uDebug == 8) { float e = s.E; return mix(vec3(0.08, 0.1, 0.25), mix(vec3(0.9, 0.3, 0.2), vec3(1.0, 0.9, 0.4), smoothstep(0.6, 1.0, e)), smoothstep(0.05, 0.6, e)); }
  if (uDebug == 6) return vec3(s.eTop < 1.0 ? 1.0 : 0.15, s.eSide < 1.0 ? 1.0 : 0.15, s.eBot < 1.0 ? 1.0 : 0.15);
  return vec3(s.fire, s.soot, s.ground / 8.0);
}

// ---- pixel alignment experiment. The art cell a framebuffer pixel belongs to is defined in one of four frames;
// the pixel then shows ONE shading sample: the cell's representative point, re-projected into this eye.
//   0 head      current pipeline (cells = the eye's framebuffer grid, they roll with the head)
//   1 gravity   cells on the sphere of directions around the cyclopean head, rows = lines of equal elevation
//               (uGravWorld 1: world-fixed directions, rotation-invariant; 0: tangent plane facing the head, de-rolled)
//   2 ground    cells on a horizontal world plane (below / above the head), seen through the cyclopean head
//   3 volume    cells of a fixed 3-D lattice; the cell centre is projected onto the visible surface (no voxelisation)
//   4 control   head-aligned cells at the same supersampled resolution (isolates alignment from resolution)
// Both eyes derive cells from the same world point and the same cyclopean head, so they pick the same sample.
uniform int uAlign; uniform int uAlignSil; uniform int uGravWorld; uniform vec3 uHead; uniform vec3 uHeadR; uniform vec3 uHeadU; uniform vec3 uHeadF; uniform vec3 uAnchor; // anchor = head position snapped to 2 m
ivec2 projPix(vec3 P, out bool ok){
  vec4 c = uVP * vec4(P, 1.0); ok = c.w > 1e-4;
  vec2 n = c.xy / max(c.w, 1e-4);
  ivec2 q = uOrigin + ivec2(floor((clamp(n, -2.0, 2.0) * 0.5 + 0.5) * vec2(uSize)));
  ok = ok && inEye(q); return q;
}
vec3 dirCell(vec3 d, bool world, out vec3 cid){
  float st = max(uArtPix, 0.0005);
  if (world) { // equal-elevation rings, each split into a whole number of cells of ~st width
    float el = asin(clamp(d.y, -1.0, 1.0)), az = atan(d.z, d.x);
    float ei = floor(el / st), elc = (ei + 0.5) * st;
    float n = max(1.0, floor(6.2831853 * cos(elc) / st + 0.5)), as = 6.2831853 / n;
    float ai = floor(az / as), azc = (ai + 0.5) * as;
    cid = vec3(ei, ai, 1.0);
    return vec3(cos(elc) * cos(azc), sin(elc), cos(elc) * sin(azc));
  }
  float f = max(dot(d, uHeadF), 0.05);
  vec2 ci = floor(vec2(dot(d, uHeadR), dot(d, uHeadU)) / f / st), c = (ci + 0.5) * st;
  cid = vec3(ci, 2.0);
  return normalize(uHeadF + uHeadR * c.x + uHeadU * c.y);
}
float pow2up(float x){ return exp2(ceil(log2(max(x, 1e-3)))); }
// representative pixel for p (p itself when the sample cannot be placed: cid = -1e6)
ivec2 alignRep(ivec2 p, out vec3 cid){
  cid = vec3(-1e6);
  if (uAlign == 0) { cid = vec3(vec2(cellOf(p)), 4.0); return p; }
  float d0 = texelFetch(uDepth, p, 0).r;
  vec3 W = worldAt(p, min(d0, 1.0));
  vec4 g0 = texelFetch(uG0, p, 0); int sg = int(g0.x * 255.0 + 0.5);
  bool ok, sky = d0 >= 1.0 || sg == 0;
  if (uAlign == 4) { // control: the eye's own grid, same silhouette rule as the aligned modes
    ivec2 c = cellOf(p), q = repOf(c); cid = vec3(vec2(c), 4.0);
    if (sky || uAlignSil == 1) return q;
    if (!sameSurface(q, sg, W, octDec(g0.zw * 2.0 - 1.0), length(W - uCam))) { cid = vec3(-1e6); return p; }
    return q;
  }
  if (sky) { // sky: direction cells in every mode (the sky is at infinity: direction IS its world position)
    vec3 dc = dirCell(normalize(W - uHead), uAlign != 1 || uGravWorld == 1, cid);
    ivec2 q = projPix(uHead + dc * 1000.0, ok); if (!ok) cid = vec3(-1e6); return ok ? q : p;
  }
  vec3 N = octDec(g0.zw * 2.0 - 1.0);
  float dist = length(W - uCam);
  vec3 P;
  if (uAlign == 1) {
    vec3 dc = dirCell(normalize(W - uHead), uGravWorld == 1, cid);
    float den = dot(dc, N); if (abs(den) < 1e-3) { cid = vec3(-1e6); return p; }
    float t = dot(W - uHead, N) / den; if (t <= 0.0) { cid = vec3(-1e6); return p; }
    P = uHead + dc * t;
  } else if (uAlign == 2) {
    vec3 rd = W - uHead;
    float y0 = rd.y < 0.0 ? uAnchor.y - 2.0 : uAnchor.y + 2.0, h = abs(y0 - uHead.y);
    float t = (y0 - uHead.y) / (abs(rd.y) < 1e-5 ? (rd.y < 0.0 ? -1e-5 : 1e-5) : rd.y);
    if (t <= 0.0) { cid = vec3(-1e6); return p; }
    vec3 G = uHead + rd * t;
    vec2 off = G.xz - uHead.xz; float r = length(off);
    if (r > 400.0) { G.xz = uHead.xz + off * (400.0 / r); r = 400.0; }
    // constant solid angle: wider than tall in proportion to the foreshortening, capped (grazing study)
    float rl = max(length(G.xz - uAnchor.xz), h);
    float s = pow2up(rl * uArtPix * min(sqrt(rl / h), 8.0));
    vec2 ci = floor(G.xz / s); cid = vec3(ci, s + (y0 > uHead.y ? 0.5 : 0.0));
    vec3 dc = vec3((ci.x + 0.5) * s, y0, (ci.y + 0.5) * s) - uHead;
    float den = dot(dc, N); if (abs(den) < 1e-6) { cid = vec3(-1e6); return p; }
    float tt = dot(W - uHead, N) / den; if (tt <= 0.0) { cid = vec3(-1e6); return p; }
    P = uHead + dc * tt;
  } else {
    float s = pow2up(max(length(W - uAnchor), 0.5) * uArtPix);
    vec3 ci = floor(W / s); cid = ci + vec3(0.0, 0.0, s * 0.001);
    vec3 Vc = (ci + 0.5) * s;
    P = Vc - N * dot(Vc - W, N);
  }
  ivec2 q = projPix(P, ok);
  if (!ok || (uAlignSil == 0 && !sameSurface(q, sg, W, N, dist))) { cid = vec3(-1e6); return p; }
  return q;
}
vec3 cellHue(vec3 c){ vec3 h = fract(sin(vec3(dot(c, vec3(12.9898, 78.233, 37.719)), dot(c, vec3(39.346, 11.135, 83.155)), dot(c, vec3(73.156, 52.235, 9.151)))) * 43758.5453);
  return 0.25 + 0.65 * h; }
// one complete artistic shading sample at framebuffer pixel p
vec3 shadeFull(ivec2 p, bool doOutline, bool doAtmos, out int pal, out int idx, out float dist, out bool isSky){
  float d0 = texelFetch(uDepth, p, 0).r;
  vec3 W = worldAt(p, min(d0, 1.0));
  vec3 rd = normalize(W - uCam);
  S s = fetchS(p);
  pal = -1; idx = 0; dist = 1e6; isSky = false;
  if (d0 >= 1.0 || s.slot == 0) { isSky = true; return uDebug == 9 ? vec3(0.0) : uDebug > 0 ? vec3(0.05) : skyColor(rd); }
  dist = length(W - uCam);
  s.V = -rd; s.dist = dist;
  if (uDebug > 0) return debugColor(s);
  vec3 col = uMode == 3 ? shadeAuthored(s, pal, idx) : shadeSurface(s, pal, idx);
  if (uMode == 4 && uStrokes == 1 && famOf(s.slot) == F_WATER && uSnow <= 0.85) col = waterExtras(p, s, W, rd, col, pal, idx);
  if (doOutline) col = outline(p, s, dist, col, pal, idx);
  if (doAtmos) col = atmos(col, dist, W.y);
  return col;
}
// ---- hybrid (approach C): geometry & visibility at framebuffer resolution, shading on the art-cell grid.
// pass 1 shades one representative per art cell into uCoarse (+ palette row / index / flags in uCoarseInfo);
// pass 2 runs per framebuffer pixel: it takes the colour of the nearest art cell whose representative lies on
// the SAME surface (slot, plane, normal) - never a blend - and draws silhouettes/outlines at full resolution.
uniform int uPass; uniform ivec2 uCOrigin; uniform ivec2 uCSize; uniform vec2 uGeomK;
ivec2 geomRep(ivec2 p){ return uOrigin + ivec2(floor((floor(vec2(p - uOrigin) / uGeomK) + 0.5) * uGeomK)); }
layout(location=1) out vec4 info;
void main(){
  // ONE call site for the whole shading grammar: GPU compilers inline every call, and three copies of the
  // grammar made the program large enough to stall browsers while compiling.
  ivec2 p = ivec2(gl_FragCoord.xy);
  if (uPass == 1) p = repOf(p - uCOrigin);   // coarse pass (C): this cell's representative pixel
  else if (uPass == 2) p = geomRep(p);       // exact fallback (C): shade at the silhouette grid
  else if (uDebug == 12) { // evaluation: distance from this eye, 24-bit
    float d0 = texelFetch(uDepth, p, 0).r; if (d0 >= 1.0) { frag = vec4(1.0); info = vec4(0.0); return; } float dd = clamp(length(worldAt(p, d0) - uCam) / 500.0, 0.0, 0.999999);
    vec3 e = fract(dd * vec3(1.0, 255.0, 65025.0)); e -= e.yzz * vec3(1.0 / 255.0, 1.0 / 255.0, 0.0);
    frag = vec4(e, 1.0); info = vec4(0.0); return;
  } else if (uAlign > 0 || uDebug == 11 || uDebug == 13 || uDebug == 14) {
    vec3 cid; ivec2 q = alignRep(p, cid);
    if (uDebug == 13) { frag = vec4(float(q.x & 255), float((q.x >> 8) | ((q.y & 15) << 4)), float(q.y >> 4), 255.0) / 255.0; info = vec4(0.0); return; } // profiling: sample pixel
    if (uDebug == 14) { // profiling: 32-bit hash of the art texel shaded at q (slot, level, texel)
      S sq = fetchS(q); uint h = uint(sq.slot) * 0x9E3779B1u ^ uint(sq.L + 8) * 0x85EBCA77u ^ uint(sq.t.x + 32768) * 0xC2B2AE3Du ^ uint(sq.t.y + 32768) * 0x27D4EB2Fu;
      h ^= h >> 15; h *= 0x2C1B3C6Du; h ^= h >> 12;
      frag = texelFetch(uDepth, q, 0).r >= 1.0 ? vec4(0.0) : vec4(float(h & 255u), float((h >> 8) & 255u), float((h >> 16) & 255u), float(h >> 24)) / 255.0; info = vec4(0.0); return; }
    if (uDebug == 11) { frag = vec4(cid.z < -1e5 ? vec3(0.9, 0.05, 0.05) : cellHue(cid), 1.0); info = vec4(0.0); return; }
    p = q;
  }
  bool full = uPass != 1;                     // the coarse pass leaves outline + haze to the compose pass
  int pal, idx; float dist; bool sk;
  vec3 col = shadeFull(p, full, full, pal, idx, dist, sk);
  bool blade = false;
  if (uPass != 2 && uMode == 4 && uStrokes == 1 && uDebug == 0) col = grassBlades(p, dist, col, blade);
  frag = vec4(col, 1.0);
  info = uPass == 1 ? vec4(float(pal + 1) / 255.0, float(idx) / 7.0, blade ? 1.0 : 0.0, sk ? 1.0 : 0.0) : vec4(0.0);
}`;


// ---------------------------------------------------------------- COMPOSE (hybrid C, pass 2): small program, no shading grammar.
// Copies each art cell's colour to the framebuffer pixels of the same surface and draws full-resolution outlines.
// Pixels it discards keep stencil = 1 and are shaded individually by the resolve program afterwards.
export const COMPOSE_FS = HEAD + COMMON + UNI + DECODE +
  ART.slice(ART.indexOf('bool stageOn'), ART.indexOf('bool stageOn') + 60).split('\n')[0] + '\n' +
  ART.slice(ART.indexOf('float aerialStep'), ART.indexOf('int reducePalette')) +
  'bool artLight(){ return stageOn(32) && uMode == 4; }\n' +
  ART.slice(ART.indexOf('vec3 skyColor')) +
  RESOLVE_FS.slice(RESOLVE_FS.indexOf('uniform sampler2D uG0;'), RESOLVE_FS.indexOf('int bladeHeight')) +
  RESOLVE_FS.slice(RESOLVE_FS.indexOf('// selective outlines'), RESOLVE_FS.indexOf('vec3 debugColor')) + `
uniform sampler2D uCoarse; uniform sampler2D uCoarseInfo; uniform ivec2 uCOrigin; uniform ivec2 uCSize; uniform vec2 uGeomK; uniform int uExact;
ivec2 geomRep(ivec2 p){ return uOrigin + ivec2(floor((floor(vec2(p - uOrigin) / uGeomK) + 0.5) * uGeomK)); }
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
    ivec2 g = geomRep(p);
    ivec2 c0 = clamp(cellOf(p), ivec2(0), uCSize - 1);
    if (uDebug == 0 && texelFetch(uCoarseInfo, uCOrigin + c0, 0).z > 0.5) { frag = texelFetch(uCoarse, uCOrigin + c0, 0); return; }
    float dg = texelFetch(uDepth, g, 0).r;
    vec4 g0 = texelFetch(uG0, g, 0); int sg = int(g0.x * 255.0 + 0.5);
    if (dg >= 1.0 || sg == 0) {
      vec3 rd = normalize(worldAt(p, 1.0) - uCam);
      frag = vec4((uDebug == 9 || uDebug == 10) ? vec3(0.0) : uDebug > 0 ? vec3(0.05) : skyColor(rd), 1.0); return;
    }
    vec3 Wg = worldAt(g, dg), ng = octDec(g0.zw * 2.0 - 1.0); float distg = length(Wg - uCam);
    ivec2 best = ivec2(-1); int kind = 2;
    if (uDebug == 0 || uDebug == 10) {
      if (sameSurface(repOf(c0), sg, Wg, ng, distg)) { best = c0; kind = 0; }
      else {
        float bd = 1e9;
        for (int i = 0; i < 9; i++) {
          ivec2 c = c0 + ivec2(i % 3 - 1, i / 3 - 1);
          if (i == 4 || any(lessThan(c, ivec2(0))) || any(greaterThanEqual(c, uCSize))) continue;
          ivec2 q = repOf(c);
          vec2 dd = abs(vec2(q - p)) / uCellK; float cd = max(dd.x, dd.y);
          if (cd < bd && sameSurface(q, sg, Wg, ng, distg)) { bd = cd; best = c; kind = 1; }
        }
      }
    }
    if (uDebug == 10) { frag = vec4(kind == 0 ? vec3(0.2, 0.7, 0.3) : kind == 1 ? vec3(0.95, 0.8, 0.2) : vec3(0.9, 0.2, 0.2), 1.0); return; }
    vec3 col;
    if (best.x >= 0) {
      col = texelFetch(uCoarse, uCOrigin + best, 0).rgb;
      vec4 inf = texelFetch(uCoarseInfo, uCOrigin + best, 0);
      int pal = int(inf.x * 255.0 + 0.5) - 1, idx = int(inf.y * 7.0 + 0.5);
      S s = fetchS(g); s.V = normalize(uCam - Wg); s.dist = distg;
      if (pal >= 0) col = outline(g, s, distg, col, pal, idx);
      ivec2 q = repOf(best); float dq = texelFetch(uDepth, q, 0).r; vec3 Wq = worldAt(q, dq);
      col = atmos(col, length(Wq - uCam), Wq.y); // haze from the cell's own sample: clusters stay one colour
    } else { // thin geometry no same-surface cell landed on (twigs, leaf tips, far edges)
      if (uExact == 1) discard; // exact mode: left for the full-shading fallback pass (stencil)
      S s = fetchS(g); s.V = normalize(uCam - Wg); s.dist = distg;
      // second chance: the nearest cell of the same material within two cells (a twig takes its limb's colour)
      float bd = 1e9; ivec2 b2 = ivec2(-1);
      for (int i = 0; i < 25; i++) {
        ivec2 c = c0 + ivec2(i % 5 - 2, i / 5 - 2);
        if (any(lessThan(c, ivec2(0))) || any(greaterThanEqual(c, uCSize))) continue;
        ivec2 q = repOf(c); if (!inEye(q)) continue;
        if (int(texelFetch(uG0, q, 0).x * 255.0 + 0.5) != sg) continue;
        float dq = distAt(q); if (abs(dq - distg) > distg * 0.1 + 0.3) continue;
        vec2 dd = abs(vec2(q - p)) / uCellK; float cd = max(dd.x, dd.y);
        if (cd < bd) { bd = cd; b2 = c; }
      }
      int pal = sg, idx;
      if (b2.x >= 0) {
        col = texelFetch(uCoarse, uCOrigin + b2, 0).rgb;
        vec4 inf = texelFetch(uCoarseInfo, uCOrigin + b2, 0);
        pal = int(inf.x * 255.0 + 0.5) - 1; idx = int(inf.y * 7.0 + 0.5);
      } else { // last resort: a palette band from texel light (never a blend, never off-palette)
        float l = s.shadow * max(dot(s.N, uSunDir), 0.0) * 0.75 + 0.3 * s.ao;
        idx = clamp(int(l * 6.0) + 1, 1, 6); col = palC(sg, idx);
      }
      if (pal >= 0) col = outline(g, s, distg, col, pal, idx);
      col = atmos(col, distg, Wg.y);
    }
    frag = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- ART-TEXEL CACHE (proof of concept)
// The cached resolve and the request pass carry no material grammar; only the fill pass does, and it runs
// for art texels that are not cached yet (never again once they are: lighting is fixed in this experiment).
const CACHE_BASE = HEAD + COMMON + UNI + DECODE +
  ART.slice(ART.indexOf('bool stageOn'), ART.indexOf('bool stageOn') + 60).split('\n')[0] + '\n' +
  ART.slice(ART.indexOf('float aerialStep'), ART.indexOf('// illustrative light value')) +
  'bool artLight(){ return stageOn(32) && uMode == 4; }\n' +
  ART.slice(ART.indexOf('vec3 skyColor')) +
  RESOLVE_FS.slice(RESOLVE_FS.indexOf('uniform sampler2D uG0;'), RESOLVE_FS.indexOf('int bladeHeight')) +
  RESOLVE_FS.slice(RESOLVE_FS.indexOf('// selective outlines'), RESOLVE_FS.indexOf('vec3 debugColor')) +
  RESOLVE_FS.slice(RESOLVE_FS.indexOf('// ---- pixel alignment experiment'), RESOLVE_FS.indexOf('// one complete artistic shading sample')) +
  RESOLVE_FS.slice(RESOLVE_FS.indexOf('int bladeHeight'), RESOLVE_FS.indexOf('vec3 waterExtras(ivec2 p, S s')); // per-frame screen-space blades
// request: which art texels does this frame need that are not cached? (coarse jittered grid, one eye at a time)
export const CREQ_FS = CACHE_BASE.replace('layout(location=0) out vec4 frag;', 'layout(location=0) out uvec4 req;') + `
uniform ivec2 uReqOrigin; uniform int uReqStride; uniform ivec2 uReqJit;
void main(){
  ivec2 g = ivec2(gl_FragCoord.xy) - uReqOrigin;
  ivec2 p = uOrigin + g * uReqStride + uReqJit;
  req = uvec4(0u);
  if (!inEye(p)) return;
  vec3 cid; ivec2 q = uAlign > 0 ? alignRep(p, cid) : p;
  float d = texelFetch(uDepth, q, 0).r; if (d >= 1.0 || texelFetch(uG0, q, 0).x == 0.0) return;
  S s = fetchS(q); ivec2 a;
  if (cacheFind(texKey(s, worldAt(q, d)), a)) return;
  req = uvec4(uint(a.x + 1), uint(a.y), uint(q.x), uint(q.y));
}`;
// fill: one point per requested texel, scattered to its cache address (no compute shaders or atomics in WebGL2)
export const CUPD_VS = HEAD + `
uniform highp usampler2D uReq; uniform ivec2 uReqOrigin; uniform ivec2 uReqSize; uniform ivec2 uCDim;
flat out ivec2 vQ;
void main(){
  ivec2 c = ivec2(gl_VertexID % uReqSize.x, gl_VertexID / uReqSize.x);
  uvec4 r = texelFetch(uReq, uReqOrigin + c, 0);
  gl_PointSize = 1.0;
  if (r.x == 0u) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vQ = ivec2(0); return; } // nothing to do: clipped
  vQ = ivec2(r.zw);
  gl_Position = vec4((vec2(int(r.x) - 1, int(r.y)) + 0.5) / vec2(uCDim) * 2.0 - 1.0, 0.0, 1.0);
}`;
export const CUPD_FS = RESOLVE_FS.slice(0, RESOLVE_FS.indexOf('layout(location=1) out vec4 info;')) + `
layout(location=1) out uvec4 okey;
flat in ivec2 vQ;
void main(){
  ivec2 q = vQ; int pal, idx; float dist; bool sk;
  vec3 col = shadeFull(q, false, false, pal, idx, dist, sk); // ONE grammar call site; outline + haze stay per frame
  S s = fetchS(q); uvec4 k = texKey(s, worldAt(q, texelFetch(uDepth, q, 0).r));
  frag = vec4(col, float(clamp(idx, 0, 7)) / 7.0);
  okey = uvec4(k.x | (uint(clamp(pal + 1, 0, 255)) << 20), k.yzw);
}`;
// cached resolve: spatial pixel projection + one cache lookup + per-frame outline and haze
export const CACHE_FS = CACHE_BASE + `
vec3 cachedColor(ivec2 q, out float dist){
  float d0 = texelFetch(uDepth, q, 0).r;
  vec4 g0 = texelFetch(uG0, q, 0);
  dist = 1e6;
  if (d0 >= 1.0 || g0.x == 0.0) { vec3 rd = normalize(worldAt(q, 1.0) - uCam); return uDebug == 15 ? vec3(0.05) : skyColor(rd); }
  S s = fetchS(q); vec3 W = worldAt(q, d0); dist = length(W - uCam); s.V = normalize(uCam - W); s.dist = dist;
  ivec2 a; bool hit = cacheFind(texKey(s, W), a);
  if (uDebug == 15) return hit ? vec3(0.2, 0.7, 0.3) : vec3(0.9, 0.15, 0.1);
  vec3 col; int pal, idx;
  if (hit) { vec4 c = texelFetch(uCCol, a, 0); col = c.rgb; idx = int(c.a * 7.0 + 0.5); pal = int((texelFetch(uCKey, a, 0).x >> 20) & 255u) - 1; }
  else { // not cached yet (requested this frame, filled within a few frames): palette band
    float l = s.shadow * max(dot(s.N, uSunDir), 0.0) * 0.75 + 0.3 * s.ao;
    idx = clamp(int(l * 6.0) + 1, 1, 6); pal = s.slot; col = palC(s.slot, idx);
  }
  if (pal >= 0) col = outline(q, s, dist, col, pal, idx);
  return atmos(col, dist, W.y);
}
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy); vec3 cid;
  ivec2 q = uAlign > 0 ? alignRep(p, cid) : p;
  float dist; vec3 col = cachedColor(q, dist);
  bool blade = false; // grass blades stay per frame: they are drawn in screen space (and animate)
  if (uMode == 4 && uStrokes == 1 && uDebug == 0) col = grassBlades(q, dist, col, blade);
  frag = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- BAKED (experiment): conventional forward geometry,
// artistic colour read from a table of art texels baked once (no G-buffer, no grammar per frame).
// artCoord: only the coordinate part of gather() (texture space, level, texel, substance, cut-outs); none of its lighting.
const ARTCOORD = (() => {
  // lean: gather()'s texture-space projection, art level and texel only. No substance noise, no cut-outs, no lighting:
  // cut-outs come from the bake (a foliage texel that is not in the table was cut out when it was baked).
  const a = GATHER.indexOf('GOut gather('), b = GATHER.indexOf('{', a) + 1, e = GATHER.indexOf('  vec2 euv = (Wc.xz');
  const src = GATHER.slice(b, e);
  const body = src.replace('  if (uFixedL > -50) L = uFixedL;\n', '  if (uFixedL > -50) L = uFixedL;\n  L = clamp(L + gLbias, -2, 3);\n')
    .replace('leafLv = int(clamp(ceil(log2(foot / (mpp * uDetail)) - 0.05), 0.0, 3.0));', 'leafLv = clamp(int(clamp(ceil(log2(foot / (mpp * uDetail)) - 0.05), 0.0, 3.0)) + gLbias, 0, 3);');
  if (body === src || !body.includes('gLbias, 0, 3') || e < 0) throw new Error('artCoord: hooks not found');
  return `struct AC { int slot; int L; vec2 tx; vec3 Wc; vec3 T; vec3 B; float tpm; };
int gLbias = 0; // art-level offset: a miss retries one level coarser
AC artCoord(vec3 W, vec3 Nin, vec3 T, vec3 B, vec2 UV, vec4 face, int slot, float vao){` + body + `
  AC ac; ac.slot = slot; ac.L = L; ac.tx = tx; ac.Wc = Wc; ac.T = T; ac.B = B; ac.tpm = tpm; return ac;
}
// surface textures: art texels live in 8x8 pages of one atlas. A page is named by geometry slot, level, page position in
// texture space, and the world position of its first texel quantised to 1/8 m (separates surfaces that share texture
// coordinates, e.g. leaf cards using one sprite). Neighbouring pixels share a page, so lookups stay coherent.
uvec4 pageKey(AC a, out ivec2 local){
  vec2 pg = floor(a.tx / 8.0); local = ivec2(a.tx - pg * 8.0);
  vec3 anchor = a.Wc - (a.T * float(local.x) + a.B * float(local.y)) / a.tpm;
  ivec3 c = ivec3(floor(anchor * 8.0)) & 1023;
  // bark: each branch has its own continuous texture space and seed (a world anchor drifts across a curved tube)
  uint w = a.slot == S_BARK ? uint(vSeed * 16777215.0) | 0x40000000u : uint(c.x) | (uint(c.y) << 10) | (uint(c.z) << 20);
  return uvec4(uint(a.slot) | (uint(a.L + 8) << 8) | 0x10000u, uint(int(pg.x) + 32768), uint(int(pg.y) + 32768), w);
}
`;
})();
const TABLE = `uniform highp usampler2D uCKey; uniform sampler2D uCCol; uniform ivec2 uCDim;
uint bh(uvec4 k, uint seed){ uint h = (k.x + seed) * 0x9E3779B1u ^ k.y * 0x85EBCA77u ^ k.z * 0xC2B2AE3Du ^ k.w * 0x27D4EB2Fu;
  h ^= h >> 15; h *= 0x2C1B3C6Du; h ^= h >> 12; h *= 0x297A2D39u; h ^= h >> 15; return h; }
uvec2 bcheck(uvec4 k){ return uvec2(bh(k, 0x51ED27u) | 1u, bh(k, 0xA3B195u)); }
// eight probes; true + address when present, else the first empty probe (or the first probe when all are taken)
bool cacheFind(uvec4 k, out ivec2 a){
  uint h = bh(k, 0u); uvec2 c = bcheck(k); bool got = false; a = ivec2(int(h % uint(uCDim.x)), int((h / uint(uCDim.x)) % uint(uCDim.y)));
  for (int i = 0; i < 8; i++) {
    ivec2 ai = ivec2(int(h % uint(uCDim.x)), int((h / uint(uCDim.x)) % uint(uCDim.y)));
    uvec2 si = texelFetch(uCKey, ai, 0).xy;
    if (si == c) { a = ai; return true; }
    if (!got && si.x == 0u) { a = ai; got = true; }
    h = h * 0x9E3779B1u + 0x7F4A7C15u;
  }
  return false;
}
// atlas texel alpha = 8-bit page tag (0 = never baked): a texel written by a page that lost its slot is ignored
float pageTag(uvec4 k){ return float((bcheck(k).y & 254u) | 1u) / 255.0; }
`;
const DIRCELL = `uniform int uAlign; uniform int uAlignSil; uniform int uGravWorld; uniform vec3 uHead; uniform vec3 uHeadR; uniform vec3 uHeadU; uniform vec3 uHeadF;
uniform int uDebug; uniform int uProbe;
` + RESOLVE_FS.slice(RESOLVE_FS.indexOf('vec3 dirCell('), RESOLVE_FS.indexOf('float pow2up'));
// bake pass: the full grammar, forward, from one bake view. Each fragment whose texel is not in the table yet
// writes (slot address, key, colour); a point pass then scatters them into the table.
export const BAKE_FS = HEAD + VARYINGS_IN + COMMON + UNI + GATHER + DECODE + ART + ARTCOORD + TABLE + `
uniform sampler2D uAtlas;
layout(location=0) out uvec4 req; layout(location=1) out uvec4 okey; layout(location=2) out vec4 ocol;
void main(){
  GOut g = gather(vW, vN, vT, vB, vUV, vFace, vSlot, vAO);
  req = uvec4(0u); okey = uvec4(0u); ocol = vec4(0.0);
  AC ac = artCoord(vW, vN, vT, vB, vUV, vFace, vSlot, vAO);
  // only the shape (leaf sprite, card outline) is baked as a cut-out; view-dependent dissolves are neither baked nor occlude
  bool leafC = vFace.w < -9.5, cardC = vFace.w < 0.0 && !leafC;
  bool shapeCut = (leafC && leafRole(int(vFace.x + 0.5), ac.L + 1, ivec2(ac.tx)) == 0) || (cardC && cardCut(vUV, -vFace.w, ac.tpm));
  if (g.kill && !shapeCut) discard;
  ivec2 local; uvec4 k = pageKey(ac, local); ivec2 pg;
  bool found = cacheFind(k, pg); float tag = pageTag(k);
  if (!found && texelFetch(uCKey, pg, 0).x != 0u) { if (g.kill) discard; return; } // no free page slot: never evict
  if (found && abs(texelFetch(uAtlas, pg * 8 + local, 0).a - tag) < 0.002) { if (g.kill) discard; return; } // texel baked already
  vec3 c = vec3(0.0); float al = 0.0; // a cut-out texel is baked too, as transparent (alpha 0 with the tag in rgb)
  if (!g.kill) {
    S s = decode(g.o0, g.o1, g.o2, g.o3);
    s.V = normalize(uCam - vW); s.dist = length(uCam - vW);
    int pal, idx; c = shadeSurface(s, pal, idx); al = tag;
  } else c = vec3(tag, 0.0, 0.0);
  req = uvec4(uint(pg.x + 1), uint(pg.y), uint(local.x), uint(local.y)); okey = uvec4(bcheck(k), 0u, 0u); ocol = vec4(c, al);
  if (g.kill) { gl_FragDepth = 1.0; } else gl_FragDepth = gl_FragCoord.z; // cut-outs request but do not occlude
}`;
export const BSCAT_VS = HEAD + `
uniform highp usampler2D uReq; uniform highp usampler2D uRKey; uniform sampler2D uRCol; uniform ivec2 uReqSize; uniform ivec2 uDst; uniform int uToAtlas;
flat out uvec4 vK; flat out vec4 vC;
void main(){
  ivec2 c = ivec2(gl_VertexID % uReqSize.x, gl_VertexID / uReqSize.x);
  uvec4 r = texelFetch(uReq, c, 0); gl_PointSize = 1.0;
  vK = uvec4(0u); vC = vec4(0.0);
  if (r.x == 0u) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vK = texelFetch(uRKey, c, 0); vC = texelFetch(uRCol, c, 0);
  ivec2 slot = ivec2(int(r.x) - 1, int(r.y)), d = uToAtlas == 1 ? slot * 8 + ivec2(r.zw) : slot;
  gl_Position = vec4((vec2(d) + 0.5) / vec2(uDst) * 2.0 - 1.0, 0.0, 1.0);
}`;
export const BSCAT_FS = HEAD + `
flat in uvec4 vK; flat in vec4 vC; out vec4 frag;
void main(){ frag = vC; }`;
export const BSCATK_FS = HEAD + `
flat in uvec4 vK; flat in vec4 vC; out uvec4 okey;
void main(){ okey = vK; }`;
// sky baked once into an equirectangular texture (same banded sky, per direction)
export const SKYEQ_FS = HEAD + COMMON + UNI + `
uniform vec2 uEqSize; out vec4 frag;
${ART.slice(ART.indexOf('vec3 skyColor'), ART.indexOf('vec3 atmos'))}
void main(){
  vec2 uv = gl_FragCoord.xy / uEqSize;
  float az = (uv.x - 0.5) * 6.2831853, el = (uv.y - 0.5) * 3.14159265;
  frag = vec4(skyColor(vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az))), 1.0);
}`;
// runtime sky: one texture read per pixel, at the gravity cell's direction
export const BSKY_FS = HEAD + COMMON + UNI + DIRCELL + `
in vec2 vNdc; uniform mat4 uInvVP; uniform sampler2D uSkyEq; out vec4 frag;
void main(){
  vec4 w = uInvVP * vec4(vNdc, 1.0, 1.0); vec3 d = normalize(w.xyz / w.w - uCam), cid;
  if (uAlign == 1) d = dirCell(d, uGravWorld == 1, cid);
  float az = atan(d.z, d.x), el = asin(clamp(d.y, -1.0, 1.0));
  frag = vec4(texture(uSkyEq, vec2(az / 6.2831853 + 0.5, el / 3.14159265 + 0.5)).rgb, 1.0);
}`;
// runtime surfaces: gravity cell -> its sample point on this fragment's own plane -> art texel -> one table read
export const BAKED_FS = HEAD + VARYINGS_IN + COMMON + UNI + GATHER + DECODE + ARTCOORD + TABLE + DIRCELL + 'uniform sampler2D uAtlas;\n' +
  ART.slice(ART.indexOf('bool stageOn'), ART.indexOf('bool stageOn') + 60).split('\n')[0] + '\n' +
  ART.slice(ART.indexOf('float aerialStep'), ART.indexOf('// illustrative light value')) +
  'bool artLight(){ return stageOn(32) && uMode == 4; }\n' + ART.slice(ART.indexOf('vec3 atmos(vec3 col, float dist){')) + `
out vec4 frag;
void main(){
  vec3 W = vW;
  vec3 Nf = normalize(cross(dFdx(vW), dFdy(vW))); if (dot(Nf, uCam - W) < 0.0) Nf = -Nf;
  vec3 P = W, cid;
  if (uAlign == 1) { // pixel projection: the cell's centre direction from the cyclopean head, met on this plane
    vec3 dc = dirCell(normalize(W - uHead), uGravWorld == 1, cid);
    float den = dot(dc, Nf);
    if (abs(den) > 1e-3) {
      float t = dot(W - uHead, Nf) / den; vec3 Q = uHead + dc * t;
      float reach = 3.0 * uArtPix * length(W - uCam) / max(abs(dot(normalize(uCam - W), Nf)), 0.15);
      if (t > 0.0 && length(Q - W) < reach) P = Q;
    }
  }
  if (uProbe == 1) { frag = vec4(fract(P * 3.0) * 0.6 + 0.2, 1.0); return; } // timing probe: projection only
  vec3 dP = P - W; vec2 UVp = vUV + vec2(dot(dP, vT), dot(dP, vB));
  bool cut = vSlot == S_FOLIAGE; // foliage: transparent or missing texels are cut-outs
  AC a = artCoord(P, vN, vT, vB, UVp, vFace, vSlot, vAO);
  if (vFace.w < -9.5) { // leaf cards: the same view-dependent drop-outs as the grammar (edge-on, inside the crown)
    float cidL = floor(a.tx.x / float(64 >> (a.L + 1)));
    if (abs(dot(normalize(cross(vT, vB)), normalize(uCam - W))) < 0.14 + 0.2 * h1(ivec2(int(cidL), 977))) discard;
    if (length(W - uCam) < 0.6 + 0.5 * h1(ivec2(int(cidL), 331))) discard;
  }
  ivec2 local, pg; uvec4 k = pageKey(a, local);
  if (uProbe == 3) { frag = vec4(vec3(k.yzw & 255u) / 255.0, 1.0); return; } // timing probe: coordinates, no table
  if (uProbe == 4) { // timing probe: coordinates + shape coverage + ONE direct atlas read (what a directly addressed surface texture costs)
    if (cut && vFace.w < -9.5 && leafRole(int(vFace.x + 0.5), a.L + 1, ivec2(a.tx)) == 0) discard;
    frag = vec4(texelFetch(uAtlas, ivec2(k.yz & 2047u), 0).rgb + 0.1, 1.0); return; }
  vec4 t = vec4(0.0); bool hit = false;
  if (cacheFind(k, pg)) { t = texelFetch(uAtlas, pg * 8 + local, 0); hit = abs(t.a - pageTag(k)) < 0.002; }
  if (!hit && !(cut && t.a == 0.0 && abs(t.r - pageTag(k)) < 0.002) && uProbe != 2) { // not baked at this level: one level coarser
    for (int b = 0; b < 2 && !hit; b++) { // one level coarser, then one finer
      gLbias = b == 0 ? 1 : -1; AC a1 = artCoord(P, vN, vT, vB, UVp, vFace, vSlot, vAO); gLbias = 0;
      ivec2 l1; uvec4 k1 = pageKey(a1, l1); if (cacheFind(k1, pg)) { vec4 t1 = texelFetch(uAtlas, pg * 8 + l1, 0); if (abs(t1.a - pageTag(k1)) < 0.002) { t = t1; hit = true; } }
    }
  }
  if (cut) { // coverage from the shape alone (leaf sprite / card outline), at the fragment itself when silhouettes stay at internal rows
    AC c0 = a; if (uAlign == 1 && uAlignSil == 0) c0 = artCoord(W, vN, vT, vB, vUV, vFace, vSlot, vAO);
    vec2 uv0 = (uAlign == 1 && uAlignSil == 0) ? vUV : UVp;
    if (vFace.w < -9.5 && leafRole(int(vFace.x + 0.5), c0.L + 1, ivec2(c0.tx)) == 0) discard;
    if (vFace.w < 0.0 && vFace.w >= -9.5 && cardCut(uv0, -vFace.w, c0.tpm)) discard;
    if (!hit && (uAlign == 1 && uAlignSil == 0)) { ivec2 l0, p0; uvec4 k0 = pageKey(c0, l0); // the sample point fell on a cut-out: use this texel
      if (cacheFind(k0, p0)) { vec4 t0 = texelFetch(uAtlas, p0 * 8 + l0, 0); if (abs(t0.a - pageTag(k0)) < 0.002) { t = t0; hit = true; } } }
  }
  if (!hit && uProbe != 2 && cacheFind(k, pg)) // page baked, this texel not (never seen at this level): borrow a neighbour
    for (int n = 0; n < 4 && !hit; n++) {
      ivec2 ln = clamp(local + ivec2(n == 0 ? 1 : n == 1 ? -1 : 0, n == 2 ? 1 : n == 3 ? -1 : 0), ivec2(0), ivec2(7));
      vec4 tn = texelFetch(uAtlas, pg * 8 + ln, 0); if (abs(tn.a - pageTag(k)) < 0.002) { t = tn; hit = true; }
    }
  vec3 col = hit ? t.rgb : palC(vSlot == S_TERRAIN ? S_GRASS : vSlot, cut ? 1 : clamp(int(max(dot(Nf, uSunDir), 0.0) * 4.0) + 2, 1, 6)); // unbaked leaves sit inside the crown: shadow tone
  if (uDebug == 15) col = hit ? vec3(0.2, 0.7, 0.3) : vec3(0.9, 0.15, 0.1);
  frag = vec4(uDebug == 15 ? col : atmos(col, length(P - uCam), P.y), 1.0);
}`;

// ---------------------------------------------------------------- DIRECT surface textures (experiment): every branch and
// leaf card owns a fixed atlas address assigned when the tree is built, so a texel is found with one direct read.
// Atlas mip k = art level k - 2 (bark) or leaf sprite level k. Ground: one 1024^2 layer per art level, centred on the tree.
export const DIRECT_VS = HEAD + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aN; layout(location=2) in vec3 aT;
layout(location=3) in vec3 aB; layout(location=4) in vec2 aUV; layout(location=5) in vec4 aFace;
layout(location=6) in vec3 aMisc; layout(location=11) in vec4 aAtlas;
layout(location=7) in vec4 iPos; layout(location=8) in vec4 iT; layout(location=9) in vec4 iB; layout(location=10) in vec4 iN;
uniform mat4 uVP; uniform int uInst; uniform int uLeafCols;
uniform int uBakeTo; uniform int uBakeLv; uniform vec2 uBakeDst; // bake in surface space: 1 atlas mip uBakeLv, 2 ground layer uBakeLv
out vec3 vW; out vec3 vN; out vec3 vT; out vec3 vB; out vec2 vUV; out vec4 vFace;
flat out int vSlot; out float vAO; flat out float vSeed; flat out vec4 vAtlas;
const vec2 QC[6] = vec2[6](vec2(-1, -1), vec2(1, -1), vec2(1, 1), vec2(-1, -1), vec2(1, 1), vec2(-1, 1));
vec4 toDst(vec2 t){ return vec4(t / uBakeDst * 2.0 - 1.0, 0.0, 1.0); }
const vec4 OFF = vec4(2.0, 2.0, 2.0, 1.0);
void main(){
  if (uInst == 1) {
    vec2 c = QC[gl_VertexID % 6]; float sz = iPos.w;
    vec3 P = iPos.xyz + (iT.xyz * c.x + iB.xyz * c.y) * sz * 0.5;
    vW = P; vN = iN.xyz; vT = iT.xyz; vB = iB.xyz;
    vUV = vec2((c.x * 0.5 + 0.5) * 16.0 + iT.w, (c.y * 0.5 + 0.5) * 16.0) * (sz / 16.0);
    vFace = vec4(floor(iN.w), 0.0, 0.0, -(10.0 + sz)); vSlot = S_FOLIAGE; vAO = iB.w; vSeed = fract(iN.w);
    vAtlas = vec4(float((gl_InstanceID % uLeafCols) * 16), float((gl_InstanceID / uLeafCols) * 16), iT.w, -1.0);
    gl_Position = uVP * vec4(P, 1.0);
    if (uBakeTo == 1) gl_Position = uBakeLv > 3 ? OFF : toDst(vAtlas.xy / exp2(float(uBakeLv)) + (c * 0.5 + 0.5) * float(16 >> uBakeLv));
    if (uBakeTo == 2) gl_Position = OFF;
    return;
  }
  vW = aPos; vN = aN; vT = aT; vB = aB; vUV = aUV; vFace = aFace;
  vSlot = int(aMisc.x + 0.5); vAO = aMisc.y; vSeed = aMisc.z; vAtlas = aAtlas;
  gl_Position = uVP * vec4(aPos, 1.0);
  if (uBakeTo == 1) gl_Position = aAtlas.z > 0.0 ? toDst(aAtlas.xy / exp2(float(uBakeLv)) + aUV * (64.0 / exp2(float(uBakeLv)))) : OFF;
  if (uBakeTo == 2) gl_Position = vSlot == S_TERRAIN ? toDst(vec2(aPos.x, -aPos.z) * (16.0 / exp2(float(uBakeLv - 2))) + 512.0) : OFF;
}`;
// surface-space bake: the full grammar once per atlas texel, at a fixed art level, seen from a typical viewer outside the tree
const GATHER_SB = (() => {
  const g = GATHER.replace(/uCam/g, 'gCam').replace('uniform vec3 gCam;', '')
    .replace('    tpm = exp2(-float(leafLv)) / mpp; L = leafLv - 1;', '    if (uBakeLeafLv >= 0) leafLv = uBakeLeafLv;\n    tpm = exp2(-float(leafLv)) / mpp; L = leafLv - 1;');
  if (!g.includes('uBakeLeafLv >= 0')) throw new Error('surface bake: leaf hook not found');
  return 'vec3 gCam = vec3(0.0); uniform int uBakeLeafLv;\n' + g;
})();
export const SBAKE_FS = HEAD + VARYINGS_IN + 'flat in vec4 vAtlas;\n' + COMMON + UNI.replace(/uCam/g, 'uCamUnused') + GATHER_SB + DECODE + ART.replace(/uCam/g, 'gCam') + `
uniform vec3 uBakeEye; out vec4 frag;
void main(){
  vec3 hz = vW - uBakeEye; hz.y = 0.0; hz = length(hz) > 1e-3 ? normalize(hz) : vec3(0.0, 0.0, 1.0);
  gCam = uBakeEye + hz * 12.0 + vec3(0.0, 1.5, 0.0);
  GOut g = gather(vW, vN, vT, vB, vUV, vFace, vSlot, vAO);
  if (vFace.w < -9.5) { // leaf sprite shape: baked as a cut-out (alpha 0.5); view-dependent drop-outs stay at runtime
    float mpp = (-vFace.w - 10.0) / 16.0;
    if (leafRole(int(vFace.x + 0.5), uBakeLeafLv, ivec2(floor(vUV * exp2(-float(uBakeLeafLv)) / mpp))) == 0) { frag = vec4(0.0, 0.0, 0.0, 0.5); return; }
  }
  S s = decode(g.o0, g.o1, g.o2, g.o3);
  s.V = normalize(gCam - vW); s.dist = length(gCam - vW);
  int pal, idx; frag = vec4(shadeSurface(s, pal, idx), 1.0);
}`;
// fill texels next to a branch rectangle's coverage (seam, tapering tube) from the nearest baked texel
export const SDIL_FS = HEAD + `
uniform sampler2D uSrc; uniform int uSrcLv; out vec4 frag;
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy); vec4 c = texelFetch(uSrc, p, uSrcLv);
  if (c.a == 0.0) { float bd = 99.0;
    for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
      vec4 n = texelFetch(uSrc, p + ivec2(x, y), uSrcLv); float d = float(x * x + y * y);
      if (n.a > 0.9 && d < bd) { bd = d; c = vec4(n.rgb, 1.0); } } }
  frag = c;
}`;
// ---------------------------------------------------------------- BATTLEFIELD LAB (Phase 1): instanced trees sharing one
// baked atlas, ground in a static baked mip chain plus two camera-centred fine layers (toroidal, updated in strips).
const ARTCOORD_BF = (() => {
  const a = ARTCOORD.replace('float foot = max(dist, 0.05) * uArtPix;', 'float foot = max(dist, 0.05) * uArtPix / vScale;');
  if (a === ARTCOORD) throw new Error('battlefield artCoord: hook not found');
  return a;
})();
const BF_GROUND_U = 'uniform sampler2D uAtlas; uniform sampler2D uGroundS; uniform highp sampler2DArray uClip; uniform ivec2 uClipO[2]; uniform sampler2D uImp; uniform int uImpBake; uniform sampler2D uClu;\n' +
  'uniform int uVimp; uniform int uVimpH; uniform vec3 uVimpSun; uniform vec4 uVimpC;\n' + // eye-level impostors: 0 off, 1 on, 2 on + relight; normal rows offset, sun at bake, crown centre + radius (bake)
  '// understory: plant sprites (palette-index art, mip k = detail level k) and the ecology fields (0.5 m grid)\n' +
  'uniform sampler2D uUnder; uniform sampler2D uEcoA; uniform sampler2D uEcoB; uniform sampler2D uEcoC; uniform sampler2D uEcoS; uniform sampler2D uEcoD; uniform float uEcoN; uniform float uUgDetail;\n' +
  'vec2 ecoUV(vec2 xz){ return ((xz + 48.0) / 0.5 + 0.5) / uEcoN; }\n';
// art levels -2 and -1 come from the fine layers while the point is inside them; otherwise the static chain (levels 0..3)
const BF_GROUND_FETCH = `  if (vSlot == S_TERRAIN) { int L = a.L;
    if (L < 0) { ivec2 t = ivec2(floor(UV * 16.0 * exp2(-float(L)))), r = t - uClipO[L + 2];
      if (all(greaterThanEqual(r, ivec2(0))) && all(lessThan(r, ivec2(1024)))) return texelFetch(uClip, ivec3(t & 1023, L + 2), 0);
      L = 0; }
    L = min(L, 3); ivec2 t = ivec2(floor((UV + 48.0) * 16.0 * exp2(-float(L))));
    return texelFetch(uGroundS, clamp(t, ivec2(0), ivec2((1536 >> L) - 1)), L); }`;
// instanced battlefield geometry: pass 0 ground mesh, 1 prototype bark (per-tree instances), 2 leaf cards
// (instances = trees x cards; card data from a texture, the tree attribute advances once per tree's cards)
export const BF_VS = HEAD + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aN; layout(location=2) in vec3 aT;
layout(location=3) in vec3 aB; layout(location=4) in vec2 aUV; layout(location=5) in vec4 aFace;
layout(location=6) in vec3 aMisc; layout(location=11) in vec4 aAtlas;
layout(location=12) in vec4 iTree0; layout(location=13) in vec4 iTree1; // pos.xyz, scale | turn, mirror, tint, -
layout(location=14) in vec2 aGnd; // bark: height above the prototype's own ground, ground-fit weight (roots 1, trunk base fading to 0)
uniform highp sampler2D uTerrHM; uniform int uRootFit; // heightmap (0.5 m) of the map; 1 = roots and trunk base follow the drawn ground
// the drawn ground surface: the 1 m triangle mesh built from the heightmap (diagonal from the cell's low corner to its high corner)
float groundMeshY(vec2 xz){
  vec2 f = clamp(xz + 48.0, vec2(0.0), vec2(95.999)); ivec2 c = ivec2(floor(f)); vec2 u = f - vec2(c); ivec2 t = c * 2;
  float a = texelFetch(uTerrHM, t, 0).r, b = texelFetch(uTerrHM, t + ivec2(2, 0), 0).r, cc = texelFetch(uTerrHM, t + ivec2(0, 2), 0).r, d = texelFetch(uTerrHM, t + ivec2(2, 2), 0).r;
  return u.x >= u.y ? a + (b - a) * u.x + (d - b) * u.y : a + (cc - a) * u.y + (d - cc) * u.x;
}
uniform mat4 uVP;
#ifdef BFP
const int uBfPass = BFP;
#else
uniform int uBfPass;
#endif
uniform highp sampler2D uCards; uniform int uCardStart; uniform int uCardCount;
uniform float uLeafScale; uniform int uLeafCols; uniform vec3 uMirrorN;
uniform int uBakeTo; uniform int uBakeLv; uniform vec2 uBakeDst;
uniform vec2 uImpGeo; uniform vec3 uImpCell; uniform vec3 uImpEl; uniform vec4 uImpBox; // impostor: crown centre height, half size (m); cell origin + side; elevations
// foliage levels: index lists (interior-culled cards, cluster members), cluster records, tight outlines
uniform highp sampler2D uCardIdx; uniform int uUseIdx; uniform int uIdxStart; uniform highp sampler2D uHulls; uniform int uTight;
uniform highp sampler2D uCluRec; uniform int uCluStart; uniform int uCluCount; uniform float uCluMpp;
uniform vec3 uLodOrigin; uniform float uArtPix; uniform float uDetail;
// understory plants (pass 5): card table, cards per plant, LOD (plant size m, art px fully drawn, art px gone), art px per
// metre at 1 m, wind (strength, direction, time)
uniform highp sampler2D uUgCards; uniform int uUgK; uniform vec3 uUgLod; uniform float uUgKArt; uniform float uUgWind; uniform vec3 uUgWindDir; uniform float uUgTime;
out vec3 vW; out vec3 vN; out vec3 vT; out vec3 vB; out vec2 vUV; out vec4 vFace;
flat out int vSlot; out float vAO; flat out float vSeed; flat out vec4 vAtlas; flat out float vScale; flat out float vTint;
const vec2 QC[6] = vec2[6](vec2(-1, -1), vec2(1, -1), vec2(1, 1), vec2(-1, -1), vec2(1, 1), vec2(-1, 1));
// indexed draws (uIdxd 1): the 4 distinct corners of QC (index list 0 1 2 0 2 3), outline fans by their 8 points (0 k k+1)
const vec2 QC4[4] = vec2[4](vec2(-1, -1), vec2(1, -1), vec2(1, 1), vec2(-1, 1)); uniform int uIdxd;
const vec4 OFF = vec4(2.0, 2.0, 2.0, 1.0);
vec4 toDst(vec2 t){ return vec4(t / uBakeDst * 2.0 - 1.0, 0.0, 1.0); }
// instance orientation: mirror across the vertical plane that holds the sun (baked light stays valid), then a small turn
vec3 xf(vec3 v){
  if (iTree1.y > 0.5) v -= 2.0 * dot(v, uMirrorN) * uMirrorN;
  float c = cos(iTree1.x), s = sin(iTree1.x); return vec3(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}
void main(){
  vScale = 1.0; vTint = 0.0; vAtlas = vec4(0.0);
  if (uBfPass == 0) {
    vW = aPos; vN = aN; vT = aT; vB = aB; vUV = aUV; vFace = aFace; vSlot = int(aMisc.x + 0.5); vAO = aMisc.y; vSeed = aMisc.z;
    gl_Position = uBakeTo != 0 ? OFF : uVP * vec4(aPos, 1.0); return;
  }
  float sc = iTree0.w; vScale = sc; vTint = iTree1.z;
  if (uBfPass == 5) { // understory plant: card (iTree1.y + instance % K) of the plant's prototype
    int ci = int(iTree1.y + 0.5) + gl_InstanceID % uUgK; ivec2 ct = ivec2((ci % 1024) * 4, ci / 1024);
    vec4 c0 = texelFetch(uUgCards, ct, 0), c1 = texelFetch(uUgCards, ct + ivec2(1, 0), 0), c2 = texelFetch(uUgCards, ct + ivec2(2, 0), 0), c3 = texelFetch(uUgCards, ct + ivec2(3, 0), 0);
    vN = vec3(0.0, 1.0, 0.0); vT = vec3(1.0, 0.0, 0.0); vB = vec3(0.0, 1.0, 0.0); vUV = vec2(0.0); vFace = vec4(0.0); vSlot = S_FOLIAGE; vAO = 1.0; vSeed = 0.0; vW = iTree0.xyz;
    // projected-size LOD from the shared head origin (both eyes agree): plants thin by rank and grow in, never pop
    float px = uUgKArt * uUgLod.x * sc / max(length(iTree0.xyz - uLodOrigin), 0.1);
    float keep = clamp((px - uUgLod.z) / (uUgLod.y - uUgLod.z), 0.0, 1.0), fade = clamp((keep * 1.12 - iTree1.w) / 0.12, 0.0, 1.0);
    if (fade <= 0.0) { gl_Position = OFF; return; }
    sc *= fade; vScale = sc;
    vec2 q = QC[gl_VertexID % 6] * 0.5 + 0.5, uv = mix(vec2(c1.w, c2.w), c3.xy, q); // sprite texels (level 0)
    vec3 L = c0.xyz + c1.xyz * uv.x + c2.xyz * uv.y;
    float cr = cos(iTree1.x), sr = sin(iTree1.x);
    vec3 Lr = vec3(cr * L.x + sr * L.z, L.y, -sr * L.x + cr * L.z), Tr = c1.xyz, Br = c2.xyz;
    Tr = vec3(cr * Tr.x + sr * Tr.z, Tr.y, -sr * Tr.x + cr * Tr.z); Br = vec3(cr * Br.x + sr * Br.z, Br.y, -sr * Br.x + cr * Br.z);
    // wind: a steady lean plus slow gusts travelling with the wind, growing with height (only tips move)
    float ph = dot(iTree0.xz, uUgWindDir.xz) * 0.45 + dot(iTree0.xz, vec2(-uUgWindDir.z, uUgWindDir.x)) * 0.13;
    float g = 0.3 + 0.5 * sin(uUgTime * 1.3 - ph) + 0.2 * sin(uUgTime * 2.7 - ph * 1.9 + c3.z);
    float hgt = max(L.y, 0.0) * sc, sway = uUgWind * c3.z * g * hgt * hgt * 1.4;
    vec3 P = iTree0.xyz + Lr * sc + uUgWindDir * sway - vec3(0.0, sway * sway * 0.5, 0.0);
    float mpp = length(c1.xyz);
    vW = P; vT = normalize(Tr); vB = normalize(Br); vN = normalize(cross(vT, vB)); vUV = uv * mpp;
    int sp = int(c0.w + 0.5); vFace = vec4(floor(c3.w / 64.0), mod(c3.w, 64.0), 0.0, 0.0);
    vAtlas = vec4(float((sp % 32) * 32), float((sp / 32) * 32), mpp, -6.0);
    gl_Position = uBakeTo != 0 ? OFF : uVP * vec4(P, 1.0); return;
  }
  if (uBfPass == 3) { // impostor: one upright-facing quad per tree, turned to the direction its image was baked from
    int d = int(iTree1.w + 0.5), az = d % 16, el = d / 16;
    float th = float(az) * 0.39269908, e = radians(uImpEl[el]);
    vec3 q = normalize(xf(vec3(cos(e) * sin(th), sin(e), cos(e) * cos(th))));
    vec3 R = normalize(cross(vec3(0.0, 1.0, 0.0), q)), U = cross(q, R), C = iTree0.xyz + vec3(0.0, uImpGeo.x * sc, 0.0);
    vec2 c = uIdxd == 1 ? QC4[gl_VertexID & 3] : QC[gl_VertexID % 6]; vec3 P; vec2 uq;
    if (uImpBox.y > uImpBox.x) { // eye-level impostors: the quad shrinks to the sprite's silhouette over all 16 directions (m from the crown centre;
      vec2 bx = iTree1.y > 0.5 ? -uImpBox.yx : uImpBox.xy;            // mirrored trees read the image flipped, so take the flipped extent)
      uq = vec2(mix(bx.x, bx.y, c.x * 0.5 + 0.5), mix(uImpBox.z, uImpBox.w, c.y * 0.5 + 0.5)); P = C + (R * uq.x + U * uq.y) * sc;
    } else { P = C + (R * c.x + U * c.y) * uImpGeo.y * sc; uq = c * uImpGeo.y; }
    vW = P; vN = q; vT = R; vB = U; vUV = uq; vFace = vec4(0.0); vSlot = S_FOLIAGE; vAO = 1.0; vSeed = 0.0;
    vAtlas = vec4(uImpCell.x + float(az) * uImpCell.z, uImpCell.y + float(el) * uImpCell.z, uImpCell.z, -2.0 - iTree1.y); // kind in w: -1 leaf card, -2 impostor (-3 mirrored), -4 cluster, -6 understory plant; bark and ground keep w >= 0 (the bark rectangle's height)
    gl_Position = uBakeTo != 0 ? OFF : uVP * vec4(P, 1.0); return;
  }
  if (uBfPass == 1) {
    vec3 P = iTree0.xyz + xf(aPos) * sc;
    // roots and the trunk base sit on the ground actually drawn here, keeping their height above it (they bend over bumps
    // and slopes instead of floating or cutting in); the trunk above ~1 m is untouched
    if (uRootFit == 1 && aGnd.y > 0.0) P.y = mix(P.y, groundMeshY(P.xz) - 0.03 + aGnd.x * sc, aGnd.y);
    vW = P; vN = normalize(xf(aN)); vT = normalize(xf(aT)); vB = normalize(xf(aB)); vUV = aUV; vFace = aFace;
    vSlot = int(aMisc.x + 0.5); vAO = aMisc.y; vSeed = aMisc.z; vAtlas = aAtlas;
    gl_Position = uVP * vec4(P, 1.0);
    if (uBakeTo == 1) gl_Position = aAtlas.z > 0.0 ? toDst(aAtlas.xy / exp2(float(uBakeLv)) + aUV * (64.0 / exp2(float(uBakeLv)))) : OFF;
    if (uBakeTo == 2) gl_Position = OFF;
    return;
  }
  if (uBfPass == 4) { // foliage cluster: one card baked from its member cards; rectangle (6 vertices) or 8-sided outline (18)
    int ci = (uCluStart + gl_InstanceID % uCluCount) * 8; ivec2 rt = ivec2(ci % 4096, ci / 4096);
    vec4 r0 = texelFetch(uCluRec, rt, 0), r1 = texelFetch(uCluRec, rt + ivec2(1, 0), 0), r2 = texelFetch(uCluRec, rt + ivec2(2, 0), 0), r3 = texelFetch(uCluRec, rt + ivec2(3, 0), 0);
    vec2 c;
    if (uTight == 1) { int tri = gl_VertexID / 3, k = gl_VertexID % 3, m = uIdxd == 1 ? gl_VertexID : k == 0 ? 0 : tri + k; vec4 h = texelFetch(uCluRec, rt + ivec2(4 + m / 2, 0), 0); c = (m & 1) == 0 ? h.xy : h.zw; }
    else c = uIdxd == 1 ? QC4[gl_VertexID & 3] : QC[gl_VertexID % 6];
    vec3 P = iTree0.xyz + xf(r0.xyz + r1.xyz * (c.x * r1.w) + r2.xyz * (c.y * r2.w)) * sc;
    vW = P; vN = normalize(xf(r3.xyz)); vT = normalize(xf(r1.xyz)); vB = normalize(xf(r2.xyz));
    vUV = vec2((c.x + 1.0) * r1.w, (c.y + 1.0) * r2.w); vFace = vec4(r1.w / uCluMpp, r2.w / uCluMpp, 0.0, 0.0); // cell size in level-1 texels
    vSlot = S_FOLIAGE; vAO = 1.0; vSeed = 0.0; vAtlas = vec4(r0.w, r3.w, uCluMpp, -4.0);
    gl_Position = uBakeTo != 0 ? OFF : uVP * vec4(P, 1.0); return;
  }
  int card = uUseIdx == 1 ? int(texelFetch(uCardIdx, ivec2((uIdxStart + gl_InstanceID % uCardCount) % 4096, (uIdxStart + gl_InstanceID % uCardCount) / 4096), 0).r + 0.5) : uCardStart + gl_InstanceID % uCardCount;
  ivec2 ct = ivec2((card % 1024) * 4, card / 1024);
  vec4 iPos = texelFetch(uCards, ct, 0), iT = texelFetch(uCards, ct + ivec2(1, 0), 0), iB = texelFetch(uCards, ct + ivec2(2, 0), 0), iN = texelFetch(uCards, ct + ivec2(3, 0), 0);
  float sz = iPos.w * uLeafScale; // distant tiers draw fewer, larger cards
  vec2 c = uIdxd == 1 ? QC4[gl_VertexID & 3] : QC[gl_VertexID % 6];
  if (uTight == 1) { // 8-sided outline of the sprite's opaque pixels at the sprite level the fragment shader will pick
    float f = log2(max(length(iTree0.xyz + xf(iPos.xyz) * sc - uLodOrigin), 0.05) * uArtPix / sc / (sz / 16.0 * uDetail)) - 0.05;
    int lv = clamp(int(ceil(f)), 0, 3), pr = 0; // near a level boundary: the union with the neighbouring level
    if (lv < 3 && ceil(f) - f < 0.2) pr = 1; else if (lv > 0 && f - (ceil(f) - 1.0) < 0.2) { lv -= 1; pr = 1; }
    int tri = gl_VertexID / 3, k = gl_VertexID % 3, m = uIdxd == 1 ? gl_VertexID : k == 0 ? 0 : tri + k;
    vec4 h = texelFetch(uHulls, ivec2(((int(iN.w) * 4 + lv) * 2 + pr) * 4 + m / 2, 0), 0); c = (m & 1) == 0 ? h.xy : h.zw;
  }
  vec3 P = iTree0.xyz + xf(iPos.xyz + (iT.xyz * c.x + iB.xyz * c.y) * sz * 0.5) * sc;
  vW = P; vN = normalize(xf(iN.xyz)); vT = normalize(xf(iT.xyz)); vB = normalize(xf(iB.xyz));
  vUV = vec2((c.x * 0.5 + 0.5) * 16.0 + iT.w, (c.y * 0.5 + 0.5) * 16.0) * (sz / 16.0);
  vFace = vec4(floor(iN.w), 0.0, 0.0, -(10.0 + sz)); vSlot = S_FOLIAGE; vAO = iB.w; vSeed = fract(iN.w);
  vAtlas = vec4(float((card % uLeafCols) * 16), float((card / uLeafCols) * 16), iT.w, -1.0);
  gl_Position = uVP * vec4(P, 1.0);
  if (uBakeTo == 1) gl_Position = uBakeLv > 3 ? OFF : toDst(vAtlas.xy / exp2(float(uBakeLv)) + (c * 0.5 + 0.5) * float(16 >> uBakeLv));
  if (uBakeTo == 2) gl_Position = OFF;
}`;
// ground bake, analytic: each texel of the static chain (uGMode 0) or of a fine layer (uGMode 1) finds its world point on
// the heightmap and runs the full grammar there once (no geometry, so a fine layer can be refreshed in strips)
export const BFG_FS = HEAD + COMMON + UNI.replace(/uCam/g, 'uCamUnused') + GATHER_SB + DECODE + ART.replace(/uCam/g, 'gCam') + `
uniform highp sampler2D uHM; uniform int uHMN; uniform float uHMStep; uniform int uGL; uniform int uGMode; uniform ivec2 uGClipO; out vec4 frag;
// ---- understory ground art (Forest Walk): litter, creeping cover, the ground under each plant colony, and moss, painted
// over the baked ground from the ecology fields. Shapes where a texel is small (>= 32 per metre), tone where it is not;
// colours are the grammar's own light index on the understory palette rows, so shade and sun stay those of the ground.
uniform sampler2D uEcoA; uniform sampler2D uEcoB; uniform sampler2D uEcoC; uniform sampler2D uEcoD; uniform int uEcoOn; uniform float uEcoN;
vec2 ecoUV(vec2 xz){ return ((xz + 48.0) / 0.5 + 0.5) / uEcoN; }
float ech(vec2 c, float salt){ return h1(ivec2(c) + ivec2(int(salt) * 7919, int(salt) * 1543)); }
vec4 feat(vec2 p, float cs, float salt){ // nearest jittered feature point: distance, hash, centre
  vec2 g = floor(p / cs); float best = 1e9, bh = 0.0; vec2 bc = vec2(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 c = g + vec2(i, j), o = (c + vec2(ech(c, salt), ech(c, salt + 1.0)) * 0.8 + 0.1) * cs; float d = length(p - o);
    if (d < best) { best = d; bh = ech(c, salt + 2.0); bc = o; } }
  return vec4(best, bh, bc);
}
vec3 ecoGround(vec3 W, vec3 N, float tpm, int idx, vec3 col, float sh){
  vec2 xz = W.xz, eu = ecoUV(xz); vec4 eA = texture(uEcoA, eu), eB = texture(uEcoB, eu), eC = texture(uEcoC, eu);
  if (N.y < 0.72 || eA.b > 0.62) return col; // rock faces and the trodden path stay as they are
  // Each layer is a region with an irregular, slow boundary, filled with ONE palette step (two at most): calm colour
  // masses like the canopy's. Individual shapes (leaves, cushions, blades) appear only where a texel is small.
  bool fine = tpm > 30.0; vec2 sd = normalize(uSunDir.xz + vec2(1e-4));
  float lit = (uEcoOn >> 1 & 1) == 1 ? eB.g : 0.0, ms = (uEcoOn & 1) == 1 ? eB.r : 0.0, cov = (uEcoOn >> 2 & 1) == 1 ? eB.b : 0.0;
  // leaf litter: a russet layer; near, single fallen leaves, lit on top and shaded on their far edge
  if (lit > 0.08 && vnoise(xz * 1.3 + 5.0) < lit * 1.15) {
    col = palC(PAL_LITTER, clamp(idx + (vnoise(xz * 3.5 + 2.0) > 0.66 ? 1 : 0), 1, 5));
    if (fine) { vec4 f = feat(xz, 0.15, 11.0);
      if (f.y < 0.55) { float an = f.y * 37.0, Lh = 0.045 + 0.03 * fract(f.y * 13.7); vec2 r = xz - f.zw; r = vec2(dot(r, vec2(cos(an), sin(an))), dot(r, vec2(-sin(an), cos(an))));
        float e = length(r / vec2(Lh, Lh * 0.55));
        if (e < 1.0) col = palC(fract(f.y * 7.3) < 0.12 ? PAL_DRYLEAF : PAL_LITTER, clamp(idx + 1 - (e > 0.72 && dot(xz - f.zw, sd) < 0.0 ? 1 : 0), 1, 6)); } }
  }
  // the ground under plant colonies (what remains of them once the plants are too small to draw): fern shade,
  // broadleaf mats, grass sward with short blade strokes near the viewer
  float gd = eC.r, fd = eC.g, hd = eC.b;
  if (fd > 0.15 && vnoise(xz * 1.5 + 3.0) < fd * 1.2) col = palC(PAL_FERN, clamp(idx, 1, 4));
  if ((hd > 0.12 || cov > 0.25) && vnoise(xz * 1.9 + 13.0) < max(hd * 1.2, (cov - 0.15) * 0.9)) {
    col = palC(PAL_HERB, clamp(idx, 1, 5));
    if (fine) { vec4 f = feat(xz, 0.08, 31.0); vec2 r = xz - f.zw; float an = f.y * 29.0; bool on = false; // trefoils
      if (f.y < 0.5) for (int l = 0; l < 3; l++) { float a = an + float(l) * 2.094; on = on || length(r - vec2(cos(a), sin(a)) * 0.018) < 0.016; }
      if (on) col = palC(PAL_HERB, clamp(idx + 1, 1, 6)); }
  }
  if (gd > 0.1 && vnoise(xz * 2.0 + 17.0) < gd * 1.4) {
    col = palC(PAL_MEADOW, clamp(idx, 1, 5));
    if (fine) { vec2 wd = vec2(0.94, 0.33), q = vec2(dot(xz, wd), dot(xz, vec2(-wd.y, wd.x))); vec2 c = floor(q / vec2(0.07, 0.025));
      if (ech(c, 61.0) < 0.3 && fract(q.x / 0.07) < 0.55) col = palC(PAL_MEADOW, clamp(idx + 1, 1, 6)); }
  }
  // conifer biomes (uEcoOn bit 16): a needle carpet under needle-bearing crowns, crusts of lichen on dry open ground,
  // shallow roots running over eroded ground near conifer boles. Same rule: one region, one or two palette steps.
  if ((uEcoOn & 16) != 0) {
    vec4 eD = texture(uEcoD, eu);
    if (eD.r > 0.06 && vnoise(xz * 1.2 + 21.0) < eD.r * 1.35) {
      col = palC(PAL_NEEDLELITTER, clamp(idx + (vnoise(xz * 4.2 + 7.0) > 0.64 ? 1 : 0) - (vnoise(xz * 0.9 + 3.0) < 0.3 ? 1 : 0), 1, 5));
      if (fine) { vec4 f = feat(xz, 0.045, 71.0); float an = f.y * 31.0; vec2 r = xz - f.zw; vec2 q = vec2(dot(r, vec2(cos(an), sin(an))), dot(r, vec2(-sin(an), cos(an))));
        if (abs(q.y) < 0.006 && abs(q.x) < 0.045) col = palC(PAL_NEEDLELITTER, clamp(idx + 1 + (f.y > 0.75 ? 1 : 0), 1, 7)); } // single fallen needles
    }
    if (eD.g > 0.1 && vnoise(xz * 2.4 + 31.0) < eD.g * 1.15) {
      col = palC(PAL_LICHEN, clamp(idx + 1, 1, 6));
      if (fine) { vec4 f = feat(xz, 0.07, 91.0); if (f.x < 0.028) col = palC(PAL_LICHEN, clamp(idx + (dot(xz - f.zw, sd) > 0.0 ? 2 : 0), 1, 7)); } // rosettes, lit on the sun side
    }
    if (eD.b > 0.12) { float w = abs(vnoise(xz * vec2(2.1, 2.1) + vec2(5.0, 9.0)) - 0.5), w2 = abs(vnoise(xz * 3.7 + 13.0) - 0.5);
      if (min(w, w2 * 1.4) < 0.035 * eD.b + 0.004) col = palC(PAL_SCALYBARK, clamp(idx + (vnoise(xz * 6.0) > 0.5 ? 1 : 0), 1, 6)); } // root runs
  }
  // moss: a carpet where it is wettest and darkest, domed cushions lit on the sun side at its edges
  if (ms > 0.12 && vnoise(xz * 1.6 + 9.0) < ms * 1.25) {
    col = palC(PAL_MOSS, clamp(idx + 1, 1, 6));
    if (fine) { vec4 f = feat(xz, 0.22, 51.0); float rr = 0.08 + 0.06 * f.y, dm = dot((xz - f.zw) / rr, sd);
      if (f.x < rr) col = palC(PAL_MOSS, clamp(idx + 1 + (dm > 0.4 && sh > 0.5 ? 1 : 0) - (dm < -0.6 ? 1 : 0), 1, 7)); }
  }
  return col;
}
float hAt(vec2 xz){
  vec2 f = clamp((xz + 48.0) / uHMStep, vec2(0.0), vec2(float(uHMN) - 1.001)); ivec2 i = ivec2(floor(f)); vec2 u = f - vec2(i);
  float a = texelFetch(uHM, i, 0).r, b = texelFetch(uHM, i + ivec2(1, 0), 0).r, c = texelFetch(uHM, i + ivec2(0, 1), 0).r, d = texelFetch(uHM, i + ivec2(1, 1), 0).r;
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy); float tpm = 16.0 * exp2(-float(uGL));
  vec2 UV = uGMode == 0 ? (vec2(p) + 0.5) / tpm - 48.0 : (vec2(uGClipO + ((p - uGClipO) & 1023)) + 0.5) / tpm;
  vec3 W = vec3(UV.x, 0.0, -UV.y); W.y = hAt(W.xz);
  vec3 N = normalize(vec3(hAt(W.xz - vec2(0.5, 0.0)) - hAt(W.xz + vec2(0.5, 0.0)), 1.0, hAt(W.xz - vec2(0.0, 0.5)) - hAt(W.xz + vec2(0.0, 0.5))));
  gCam = W + vec3(0.0, 1.7, 4.0);
  GOut g = gather(W, N, vec3(1.0, 0.0, 0.0), vec3(0.0, 0.0, -1.0), UV, vec4(499.0, 499.0, 999.0, 999.0), S_TERRAIN, 1.0);
  S s = decode(g.o0, g.o1, g.o2, g.o3);
  s.V = normalize(gCam - W); s.dist = length(gCam - W);
  int pal, idx; frag = vec4(shadeSurface(s, pal, idx), 1.0);
  if (uEcoOn != 0 && (s.slot == S_GRASS || s.slot == S_DIRT)) frag.rgb = ecoGround(W, N, tpm, idx, frag.rgb, s.shadow);
}`;
const directFS = (bf, mode = '') => HEAD + '#ifndef KW\n#define KW vAtlas.w\n#endif\n' + VARYINGS_IN + 'flat in vec4 vAtlas;\n' + (mode ? 'flat in uint vId;\n' : '') + (mode === 'shade' ? 'uniform highp usampler2D uVisId;\n' : '') + (bf ? 'flat in float vScale; flat in float vTint;\n' : '') + COMMON + UNI + GATHER + DECODE + (bf ? ARTCOORD_BF : ARTCOORD) + DIRCELL + 'uniform int uEarlyCut;\n' + (bf ? BF_GROUND_U : 'uniform sampler2D uAtlas; uniform highp sampler2DArray uGround;\n') +
  ART.slice(ART.indexOf('bool stageOn'), ART.indexOf('bool stageOn') + 60).split('\n')[0] + '\n' +
  ART.slice(ART.indexOf('float aerialStep'), ART.indexOf('// illustrative light value')) +
  'bool artLight(){ return stageOn(32) && uMode == 4; }\n' + ART.slice(ART.indexOf('vec3 atmos(vec3 col, float dist){')) + `
// one direct read: leaf card cell, branch rectangle (clamped into it), or the ground layer of this art level
vec4 surfTexel(AC a, vec2 UV){
  if (KW < 0.0) { int lv = a.L + 1, n = 16 >> lv;
    ivec2 loc = clamp(ivec2(a.tx) - ivec2(int(vAtlas.z) >> lv, 0), ivec2(0), ivec2(n - 1));
    return texelFetch(uAtlas, (ivec2(vAtlas.xy) >> lv) + loc, lv); }
  if (vAtlas.z > 0.0) { int k = a.L + 2;
    return texelFetch(uAtlas, (ivec2(vAtlas.xy) >> k) + clamp(ivec2(a.tx), ivec2(0), (ivec2(vAtlas.zw) >> k) - 1), k); }
` + (bf ? BF_GROUND_FETCH : `  if (vSlot == S_TERRAIN) { // layer L covers +-32*2^L m around the tree: far from it, the next coarser level that covers the point
    float r = max(abs(UV.x), abs(UV.y)) + 0.1; int L = max(a.L, int(ceil(log2(r / 32.0))));
    if (L > 3) return vec4(0.0);
    ivec2 t = ivec2(floor(UV * 16.0 * exp2(-float(L)))) + 512;
    return texelFetch(uGround, ivec3(clamp(t, ivec2(0), ivec2(1023)), L + 2), 0); }`) + `
  return vec4(0.0);
}` + (bf ? `
// ---- near leaf cards: brush marks finer than the sprite texel (only where one texel spans >= ~2 art pixels) ----
// Marks are nested 2x2 then 4x4 cells of the sprite texel, hashed per card and tree, so they are fixed to the card
// (no swimming, both eyes agree) and appear cell by cell as the card comes closer (no popping, no blending).
uniform int uLeafBrush;
vec4 leafAt(ivec2 tx, int lv){ int n = 16 >> lv; ivec2 loc = tx - ivec2(int(vAtlas.z) >> lv, 0);
  if (any(lessThan(loc, ivec2(0))) || any(greaterThanEqual(loc, ivec2(n)))) return vec4(0.0);
  return texelFetch(uAtlas, (ivec2(vAtlas.xy) >> lv) + loc, lv); }
float leafH(ivec2 c, int salt){ uint h = uint(c.x) * 0x8DA6B343u ^ uint(c.y) * 0xD8163841u ^ uint(int(vAtlas.x) * 131 + int(vAtlas.y) * 7 + salt) * 0xCB1AB31Fu ^ uint(int(vTint * 4096.0)) * 0x9E3779B1u;
  h ^= h >> 15; h *= 0x2C1B3C6Du; h ^= h >> 12; h *= 0x297A2D39u; h ^= h >> 15; return float(h & 0xffffffu) / 16777216.0; }
// the foliage-palette colour one shade darker (dir -1) or lighter (+1) than c, by brightness, not by palette slot; c itself
// if the nearest such shade is more than a small step away (so brush marks never turn a light leaf near-black)
vec3 folStep(vec3 c, float dir){ float lc = dot(c, vec3(0.3, 0.59, 0.11)), bd = 0.16; vec3 r = c;
  if (vFace.x > ` + (SPRAY_BASE - 0.5) + `) return c * (dir > 0.0 ? 1.22 : 0.8); // conifer sprays carry their species' ramp, not the foliage slot's: step by value, keep the hue
  for (int i = 0; i < 8; i++) { vec3 p = palC(S_FOLIAGE, i); float d = (dot(p, vec3(0.3, 0.59, 0.11)) - lc) * dir;
    if (d > 0.015 && d < bd) { bd = d; r = p; } }
  return r; }
bool leafCut(AC a, vec2 UV, float mag){
  int lv = a.L + 1; ivec2 tx = ivec2(a.tx); vec2 f = fract(UV * a.tpm);
  vec2 sd = sign(f - 0.5); ivec2 d = ivec2(sd);
  float ex = leafAt(tx + ivec2(d.x, 0), lv).a < 0.75 ? 1.0 : 0.0, ey = leafAt(tx + ivec2(0, d.y), lv).a < 0.75 ? 1.0 : 0.0;
  float ed = leafAt(tx + d, lv).a < 0.75 ? 1.0 : 0.0;
  float open = ex + ey + 0.5 * ed; if (open == 0.0) return false; // interior texel: nothing to carve
  float w2 = smoothstep(1.6, 2.6, mag), w4 = smoothstep(3.2, 5.2, mag);
  ivec2 c2 = tx * 2 + ivec2(f * 2.0), c4 = tx * 4 + ivec2(f * 4.0);
  vec2 e4 = abs(f - 0.5) * 2.0; // 0 at the texel centre, 1 at its edge
  float p2 = 0.30 * open, p4 = 0.42 * (ex * step(0.5, e4.x) + ey * step(0.5, e4.y) + 0.5 * ed * step(0.5, min(e4.x, e4.y)));
  return leafH(c2, 11) < p2 * w2 || leafH(c4, 23) < p4 * w4;
}
vec4 leafBrushCol(AC a, vec2 UV, float mag, vec4 t){
  int lv = a.L + 1; ivec2 tx = ivec2(a.tx); vec2 f = fract(UV * a.tpm);
  ivec2 d = ivec2(sign(f - 0.5)); vec2 e4 = abs(f - 0.5) * 2.0;
  float w2 = smoothstep(1.6, 2.6, mag), w4 = smoothstep(3.2, 5.2, mag);
  ivec2 c2 = tx * 2 + ivec2(f * 2.0), c4 = tx * 4 + ivec2(f * 4.0);
  // ragged boundaries between shades: a mark near a differently coloured neighbour takes that neighbour's colour
  bool xFirst = e4.x >= e4.y;
  vec4 n1 = leafAt(tx + (xFirst ? ivec2(d.x, 0) : ivec2(0, d.y)), lv), n2 = leafAt(tx + (xFirst ? ivec2(0, d.y) : ivec2(d.x, 0)), lv);
  float far = max(e4.x, e4.y);
  if (n1.a > 0.75 && leafH(c2, 37) < 0.40 * w2) return n1;
  if (n1.a > 0.75 && far > 0.5 && leafH(c4, 41) < 0.45 * w4) return n1;
  if (n2.a > 0.75 && min(e4.x, e4.y) > 0.5 && leafH(c4, 43) < 0.30 * w4) return n2;
  // inside flat fills (one texel >= ~2 art pixels): each leaf blob is shaded like a painted leaf, in half-texel marks:
  // one palette step lighter along its sun-facing edge, one darker along the opposite edge (sun direction in card space,
  // so it follows a moving sun). Colours stay on the foliage palette row, one step from the texel's own colour.
  float wm = smoothstep(1.8, 3.2, mag);
  if (wm > 0.0 && leafH(c2, 73) < wm) {
    vec2 sd = vec2(dot(uSunDir, normalize(vT)), dot(uSunDir, normalize(vB)));
    sd = length(sd) < 0.2 ? vec2(0.0, 1.0) : normalize(sd);
    vec2 pc = vec2(c2) * 0.5 + 0.25; // this mark's centre, in texels
    bool litEdge = leafAt(ivec2(floor(pc + sd * 0.75)), lv).a < 0.75, shadeEdge = leafAt(ivec2(floor(pc - sd * 0.75)), lv).a < 0.75;
    if (litEdge != shadeEdge) {
      return vec4(folStep(t.rgb, litEdge ? 1.0 : -1.0), 1.0);
    }
  }
  // inside a fill, two staggered leaf-shaped miniatures of the card's own sprite (8 texels per copy, flipped per
  // block) are laid over it: their gaps paint one palette step darker, so the flat area reads as overlapping leaves, not one slab.
  float wn = smoothstep(1.8, 2.8, mag);
  if (wn > 0.0 && dot(t.rgb, vec3(0.3, 0.59, 0.11)) > 0.2) { // dark fills already read as shadow: leave them calm
    bool gap = false;
    for (int k = 0; k < 2; k++) { // two staggered layers, so every part of a fill gets some leaf outlines
      vec2 q = UV * a.tpm * 0.125 + float(k) * vec2(0.5, 0.37); vec2 mq = fract(q); ivec2 blk = ivec2(floor(q)) + k * ivec2(911, 577);
      if (leafH(blk, 71) < 0.5) mq.x = 1.0 - mq.x;
      if (leafH(blk, 79) < 0.5) mq.y = 1.0 - mq.y;
      vec4 ms = leafAt(ivec2(int(vAtlas.z), 0) + ivec2(mq * 16.0), 0);
      gap = gap || (ms.a < 0.75 && leafH(blk, 83) < 0.8 * wn);
    }
    if (gap) {
      return vec4(folStep(t.rgb, -1.0), 1.0);
    }
  }
  return t;
}` : '') + (mode === 'vis' ? `
vec4 frag; layout(location=0) out uint oId;` : `
out vec4 frag;`) + `
// evaluation outputs (forest benchmark): 12 = distance from this eye (24-bit, sky white), 11 = art cell identity hue
vec4 encDist(vec3 W){ float dd = clamp(length(W - uCam) / 500.0, 0.0, 0.999999); vec3 e = fract(dd * vec3(1.0, 255.0, 65025.0)); e -= e.yzz * vec3(1.0 / 255.0, 1.0 / 255.0, 0.0); return vec4(e, 1.0); }
vec3 cellHueD(vec3 c){ vec3 h = fract(sin(vec3(dot(c, vec3(12.9898, 78.233, 37.719)), dot(c, vec3(39.346, 11.135, 83.155)), dot(c, vec3(73.156, 52.235, 9.151)))) * 43758.5453); return 0.25 + 0.65 * h; }
vec3 gCid = vec3(-1e6); bool gPlaced = true;` + (mode === 'shade' ? `
// per-art-cell shading: this fragment's cell sample P, seen from this eye, lands in pixel q. When q unambiguously holds
// the same surface (visibility id), q shades the cell once and this pixel only stores a pointer to it (alpha 0, b 1).
// A pixel shades itself when the sample lies within its square grown by 0.15 px, so the q a pointer names (the pixel that
// holds the sample) always shades, whatever tiny difference its own computation of the sample has: no chains or cycles.
bool cellSkip(vec3 P){
  if (!gPlaced) return false;
  vec4 c = uVP * vec4(P, 1.0); if (c.w <= 0.0) return false;
  vec2 sp = (c.xy / c.w * 0.5 + 0.5) * uViewport.zw + uViewport.xy;
  if (all(lessThanEqual(abs(sp - gl_FragCoord.xy), vec2(0.65)))) return false;
  if (any(lessThan(sp, uViewport.xy)) || any(greaterThanEqual(sp, uViewport.xy + uViewport.zw))) return false;
  ivec2 q = ivec2(floor(sp)), d = q - ivec2(gl_FragCoord.xy);
  if (any(greaterThan(abs(d), ivec2(100)))) return false;
  if (texelFetch(uVisId, q, 0).r != vId) return false;
  frag = vec4((vec2(d) + 128.0) / 255.0, 1.0, 0.0); return true;
}` : '') + `
void main(){
  // fragment counters (additive): R ground, G bark, B leaves. 30 = every rasterised fragment, 31 = fragments that survive to output
  vec3 dbgK = vSlot == S_TERRAIN ? vec3(1, 0, 0) : KW < -5.5 ? vec3(0) : KW < 0.0 ? vec3(0, 0, 1) : vec3(0, 1, 0); // impostors count as foliage
  float dbgA = KW < -5.5 ? 1.0 / 255.0 : 0.0; // understory plants are counted in alpha
  if (uDebug == 30) { frag = vec4(dbgK / 255.0, dbgA); return; }` + (mode === 'shade' ? `
  if (texelFetch(uVisId, ivec2(gl_FragCoord.xy), 0).r != vId) discard; // another surface won the visibility pass here` : '') + `
  vec3 W = vW;
  vec3 Nf = normalize(cross(dFdx(vW), dFdy(vW))); if (dot(Nf, uCam - W) < 0.0) Nf = -Nf;
  // performance 2 (exact): with silhouettes at internal rows a leaf card's coverage depends on the fragment's own point
  // only, so the cut-out tests run before the gravity-cell projection and cut-away fragments never pay for it
  bool leafE = uEarlyCut == 1 && uAlign == 1 && uAlignSil == 0 && KW < 0.0 && KW > -1.5;
  AC acE; vec4 t0E = vec4(0.0);
  if (leafE) {
    acE = artCoord(W, vN, vT, vB, vUV, vFace, vSlot, vAO); t0E = surfTexel(acE, vUV);
    if (t0E.a < 0.75) discard;` + (bf ? `
    if (uLeafBrush == 1) { float magE = 1.0 / (max(length(W - uLodOrigin), 0.05) * uArtPix / vScale * acE.tpm); if (magE > 1.6 && leafCut(acE, vUV, magE)) discard; }` : '') + `
  }
  vec3 P = W, cid;
  if (uAlign == 1) { // pixel projection: the cell's centre direction from the cyclopean head, met on this plane
    vec3 dc = dirCell(normalize(W - uHead), uGravWorld == 1, cid); gCid = cid; gPlaced = false;
    float den = dot(dc, Nf);
    if (abs(den) > 1e-3) {
      float t = dot(W - uHead, Nf) / den; vec3 Q = uHead + dc * t;
      float reach = 3.0 * uArtPix * length(W - uCam) / max(abs(dot(normalize(uCam - W), Nf)), 0.15);
      if (t > 0.0 && length(Q - W) < reach) { P = Q; gPlaced = true; }
    }
  } else gCid = vec3(floor(gl_FragCoord.xy), 4.0);
  if (uProbe == 1) { frag = vec4(fract(P * 3.0) * 0.6 + 0.2, 1.0); return; } // timing probe: projection only
  vec3 dP = P - W; vec2 UVp = vUV + vec2(dot(dP, vT), dot(dP, vB))` + (bf ? ' / vScale' : '') + `;
` + (bf ? `  if (KW < -5.5) { // understory plant: one read of the plant sprite at the detail level for this distance
    float mpp = vAtlas.z, foot = max(length(W - uLodOrigin), 0.05) * uArtPix / vScale;
    int lv = clamp(int(ceil(log2(foot / (mpp * uDetail * uUgDetail)) - 0.05)), 0, 3), n = 32 >> lv;
    float tsz = mpp * exp2(float(lv)); ivec2 ti = ivec2(floor(UVp / tsz));
    if (any(lessThan(ti, ivec2(0))) || any(greaterThanEqual(ti, ivec2(n)))) discard;
    vec4 st = texelFetch(uUnder, (ivec2(vAtlas.xy) >> lv) + ti, lv);
    if (st.a < 0.5) discard;` + (mode === 'vis' ? ' oId = vId; return;' : mode === 'shade' ? ' if (cellSkip(P)) return;' : '') + `
    if ((uDebug == 31 || uDebug == 32)) { frag = vec4(0.0, 0.0, 0.0, dbgA); return; }
    // light at the texel centre (pixel-stable): tree shadow, sun facing (thin leaves: either side), canopy depth
    vec2 dc = (vec2(ti) + 0.5) * tsz - UVp; vec3 Wc = P + (vT * dc.x + vB * dc.y) * vScale;
    vec4 lp = uLightVP * vec4(Wc + uSunDir * 0.05, 1.0); vec3 lc = lp.xyz / lp.w * 0.5 + 0.5; float sv = 1.0;
    if (all(greaterThan(lc.xy, vec2(0.0))) && all(lessThan(lc.xy, vec2(1.0)))) sv = lc.z - 0.0015 > texture(uShadowTex, lc.xy).r ? 0.0 : 1.0;
    float ndl = abs(dot(vN, uSunDir)), deep = texture(uEcoA, ecoUV(Wc.xz)).r < 0.3 ? 1.0 : 0.0;
    float li = sv > 0.5 ? (ndl > 0.3 ? 1.0 : 0.0) : -0.4 - 0.6 * deep;
    int idx = clamp(int(floor(floor(st.r * 255.0 / 32.0) + li + vTint * 0.5 + 0.5)), 0, 7);
    vec3 colu = palC(st.g > 0.5 ? int(vFace.y + 0.5) : int(vFace.x + 0.5), idx);
    if (uDebug == 44) colu = vec3[4](vec3(0.95, 0.3, 0.25), vec3(0.95, 0.8, 0.2), vec3(0.3, 0.85, 0.35), vec3(0.25, 0.5, 0.95))[lv];
    if (uDebug == 45) colu = vFace.x < 35.5 ? vec3(0.2, 0.8, 0.3) : vFace.x < 36.5 ? vec3(0.95, 0.85, 0.2) : vec3(0.2, 0.75, 0.95);
    if (uDebug == 9) { frag = vec4(cellHueD(vec3(vec2(ti) + vAtlas.xy * 7.0, float(lv) * 131.0 + 1777.0)), 1.0); return; }
    frag = vec4(uDebug == 44 || uDebug == 45 ? colu : atmos(colu, length(P - uCam), P.y), 1.0);
    if (uDebug == 12) frag = encDist(W); else if (uDebug == 11) frag = vec4(gPlaced ? cellHueD(gCid) : vec3(0.9, 0.05, 0.05), 1.0); return;
  }
  if (KW < -3.5) { // foliage cluster: baked from its member cards at sprite levels 1..3 (mip k = level k + 1)
    float foot = max(length(W - uLodOrigin), 0.05) * uArtPix / vScale;
    int lv = clamp(int(ceil(log2(foot / (vAtlas.z * uDetail)) - 0.05)), 1, 3), k = lv - 1;
    ivec2 n = max(ivec2(vFace.xy + 0.5) >> k, ivec2(1));
    ivec2 ti = clamp(ivec2(floor(UVp / (vAtlas.z * exp2(float(lv))))), ivec2(0), n - 1);
    vec4 cc = texelFetch(uClu, (ivec2(vAtlas.xy) >> k) + ti, k);
    if (cc.a < 0.3) discard;` + (mode === 'vis' ? ' oId = vId; return;' : mode === 'shade' ? ' if (cellSkip(P)) return;' : '') + `
    if (uDebug == 9) { frag = vec4(cellHueD(vec3(vec2(ti) + vAtlas.xy * 7.0, float(k) * 131.0 + 977.0)), 1.0); return; }
    vec3 colc = cc.rgb * (1.0 + vTint * vec3(0.06, 0.035, -0.04));
    frag = vec4((uDebug == 31 || uDebug == 32) ? dbgK / 255.0 : atmos(colc, length(P - uCam), P.y), (uDebug == 31 || uDebug == 32) ? 0.0 : 1.0);
    if (uDebug == 12) frag = encDist(W); else if (uDebug == 11) frag = vec4(gPlaced ? cellHueD(gCid) : vec3(0.9, 0.05, 0.05), 1.0); return;
  }
  if (KW < -1.5) { // impostor: the projected point's place on the quad, at the art level for this distance (levels 1..3)
    float foot = max(length(W - uCam), 0.05) * uArtPix / vScale;
    // eye-level impostors (uVimp >= 1): 16 texels per metre at level 0, so mip k is art level k (levels 0..2)
    float tpm = uVimp >= 1 ? 16.0 : 8.0;
    int k = clamp(int(ceil(log2(foot * 16.0) - 0.05)) - (uVimp >= 1 ? 0 : 1), 0, 2);
    vec2 lp = vec2(vAtlas.w < -2.5 ? -UVp.x : UVp.x, UVp.y) + vAtlas.z / (2.0 * tpm);
    ivec2 ti = clamp(ivec2(floor(lp * tpm / exp2(float(k)))), ivec2(0), ivec2(int(vAtlas.z) >> k) - 1);
    ivec2 at = (ivec2(vAtlas.xy) >> k) + ti;
    vec4 ci = texelFetch(uImp, at, k);
    if (ci.a < 0.3) discard;` + (mode === 'vis' ? ' oId = vId; return;' : mode === 'shade' ? ' if (cellSkip(P)) return;' : '') + `
    vec3 coli = ci.rgb * (ci.a < 0.8 ? 1.0 + vTint * vec3(0.06, 0.035, -0.04) : vec3(1.0));
    if (uVimp == 2) { // optional (bfOpt.vimpRelight): the texel's baked light scaled by how its crown normal faces the sun now versus at the bake
      vec4 nb = texelFetch(uImp, at + ivec2(0, uVimpH >> k), k); vec3 nn = nb.xyz * 2.0 - 1.0;
      float rim = mix(0.35, 1.0, nb.a), lNow = 0.55 + 0.45 * rim * smoothstep(-0.3, 0.9, dot(nn, uSunDir)) * smoothstep(-0.05, 0.12, uSunDir.y);
      float lBake = 0.55 + 0.45 * rim * smoothstep(-0.3, 0.9, dot(nn, uVimpSun)) * smoothstep(-0.05, 0.12, uVimpSun.y);
      coli *= clamp(lNow / lBake, 0.55, 1.8);
    }
    frag = vec4((uDebug == 31 || uDebug == 32) ? dbgK / 255.0 : atmos(coli, length(P - uCam), P.y), (uDebug == 31 || uDebug == 32) ? 0.0 : 1.0);
    if (uDebug == 12) frag = encDist(W); return;
  }
` : '') + `  AC a = artCoord(P, vN, vT, vB, UVp, vFace, vSlot, vAO);
  bool leafS = KW < 0.0;
  if (leafS) { // leaf cards: the same view-dependent drop-outs as the grammar (edge-on, inside the crown)
    float cidL = floor(a.tx.x / float(64 >> (a.L + 1)));
    if (abs(dot(normalize(cross(vT, vB)), normalize(uCam - W))) < 0.14 + 0.2 * h1(ivec2(int(cidL), 977))) discard;
    if (length(W - uCam) < 0.6 + 0.5 * h1(ivec2(int(cidL), 331))) discard;
  }
  if (uProbe == 3) { frag = vec4(fract(a.tx / 64.0), float(a.L + 2) / 6.0, 1.0); return; } // timing probe: coordinates only
  vec4 t = surfTexel(a, vSlot == S_TERRAIN ? a.Wc.xz * vec2(1.0, -1.0) : UVp);` + (mode === 'shade' ? `
  if (!(leafS && t.a < 0.75) && cellSkip(P)) return;` : '') + `
  if (leafS) { // sprite coverage from the baked alpha: at the fragment itself when silhouettes stay at internal rows
    AC ac = a; vec2 uvc = UVp; bool colAtC = false;
    if (uAlign == 1 && uAlignSil == 0) {
      vec4 t0;
      if (leafE) { ac = acE; t0 = t0E; } else { ac = artCoord(W, vN, vT, vB, vUV, vFace, vSlot, vAO); t0 = surfTexel(ac, vUV); } uvc = vUV;
      if (t0.a < 0.75) discard;
      if (t.a < 0.75) { t = t0; colAtC = true; }
    } else if (t.a < 0.75) discard;` + (bf ? `
    if (uLeafBrush == 1) { // near cards: magnified sprite texels become smaller brush marks (cut edges, broken colour)
      float mag = 1.0 / (max(length(W - uLodOrigin), 0.05) * uArtPix / vScale * ac.tpm); // art pixels per sprite texel
      if (mag > 1.6) {
        if (!leafE && leafCut(ac, uvc, mag)) discard;
        if (colAtC) t = leafBrushCol(ac, uvc, mag, t); else t = leafBrushCol(a, UVp, mag, t);
      }
    }
    if (vFace.x > ` + (SPRAY_BASE - 0.5) + `) { // conifer plates seen from below: their own shade (the bake lit them from the crown envelope).
      vec3 pn = normalize(cross(vT, vB)); if (pn.y < 0.0) pn = -pn;      // one test per card (a plane), so pixel-stable
      if (pn.y > 0.45 && dot(uCam - W, pn) < 0.0) t.rgb *= pn.y > 0.75 ? 0.62 : 0.78;
    }` : '') + `
  }` + (mode === 'vis' ? `
  oId = vId; return;` : '') + `
  if (uDebug == 9) { frag = vec4(cellHueD(vec3(a.tx + vAtlas.xy * 7.0, float(a.L) * 131.0 + float(vSlot) * 17.0 + floor(t.a * 4.0))), 1.0); return; } // evaluation: art texel identity
  bool hit = t.a > 0.75;
  vec3 col = hit ? t.rgb` + (bf ? ' * (leafS ? 1.0 + vTint * vec3(0.06, 0.035, -0.04) : vec3(1.0))' : '') + ` : palC(vSlot == S_TERRAIN ? S_GRASS : vSlot, clamp(int(max(dot(Nf, uSunDir), 0.0) * 4.0) + 2, 1, 6));
  if (uDebug == 15) col = hit ? vec3(0.2, 0.7, 0.3) : vec3(0.9, 0.15, 0.1);` + (bf ? `
  if (uDebug >= 40 && uDebug <= 45) { // ecology views over the ground: 40 light, 41 moisture, 42 suitability, 43 plant cover; 44/45 dim it
    vec2 eu = ecoUV(a.Wc.xz); vec4 eA = texture(uEcoA, eu), eC = texture(uEcoC, eu), eS = texture(uEcoS, eu); vec3 ov;
    if (uDebug == 40) ov = mix(vec3(0.08, 0.1, 0.3), vec3(1.0, 0.9, 0.45), eA.r);
    else if (uDebug == 41) ov = mix(vec3(0.75, 0.6, 0.35), vec3(0.1, 0.35, 0.95), eA.g);
    else if (uDebug == 42) ov = eS.r * vec3(0.95, 0.85, 0.2) + eS.g * vec3(0.1, 0.8, 0.25) + eS.b * vec3(0.15, 0.55, 0.95) + eS.a * vec3(0.35, 0.2, 0.55);
    else if (uDebug == 43) ov = mix(vec3(0.06), vec3(1.0, 0.45, 0.1), clamp(eC.a, 0.0, 1.0)) + (eA.b > 0.5 ? vec3(0.25) : vec3(0.0));
    else ov = col * 0.35;
    if (vSlot == S_TERRAIN) col = mix(col, ov, uDebug >= 44 ? 1.0 : 0.75); else if (uDebug >= 44) col *= 0.45;
  }` : '') + `
  frag = vec4(uDebug == 15 || (uDebug >= 40 && uDebug <= 45) ? col : atmos(col, length(P - uCam), P.y), 1.0);
  if ((uDebug == 31 || uDebug == 32)) frag = vec4(dbgK / 255.0, dbgA);
  if (uDebug == 12) frag = encDist(W); else if (uDebug == 11) frag = vec4(gPlaced ? cellHueD(gCid) : vec3(0.9, 0.05, 0.05), 1.0);` + (bf ? `
  if (uImpBake == 1) frag = vec4(col, leafS ? 0.6 : 1.0); // impostor bake: no haze (added when drawn), alpha marks foliage
  if (uImpBake == 2) { // eye-level impostor bake, second image: crown-envelope normal (leaves) or face normal (bark), rim depth
    vec3 dc = W - uVimpC.xyz; vec3 nn = leafS ? normalize(normalize(dc) + vec3(0.0, 0.35, 0.0)) : Nf;
    frag = vec4(nn * 0.5 + 0.5, leafS ? clamp(length(dc) / (uVimpC.w * 0.75), 0.0, 1.0) : 0.5); }` : '') + `
}`;
export const DIRECT_FS = directFS(false);
export const BF_DIRECT_FS = directFS(true);
// fix 4 (image-identical): one program per forest pass. The pass number is a constant in the vertex shader and the surface
// kind a constant in the fragment shader, so each program keeps only its own branch (fewer registers, more threads in
// flight); ground and bark share kind 0 (every kind test is "< 0"). Same code path per fragment: the same pixels.
const KW_OF = [0.0, 0.0, -1.0, -2.0, -4.0, -6.0];
const withDef = (src, d) => src.replace('#version 300 es\n', '#version 300 es\n' + d + '\n');
export const bfSpec = (pass) => ({ vs: withDef(BF_VS, `#define BFP ${pass}`), fs: withDef(BF_DIRECT_FS, `#define KW (${KW_OF[pass].toFixed(1)})`) });
// per-art-cell shading experiment: visibility (cut-outs + depth + surface id), shading (once per surface per art cell), resolve
// The visibility pass keeps the reference's coverage rules exactly but does no more work than they need: leaf cards are cut
// at the fragment's own point (silhouettes at internal rows), bark and ground are opaque, and only understory plants,
// clusters and impostors (whose coverage is decided at the cell sample) pay for the gravity-cell projection.
// Mirrors directFS's discards: keep the two in step.
export const BF_CELL_VIS_FS = (() => { const f = directFS(true, 'vis'); return f.slice(0, f.lastIndexOf('void main(){')); })() + `
void main(){
  vec3 W = vW;
  if (vAtlas.w >= 0.0) { oId = vId; return; } // bark and ground: opaque
  if (vAtlas.w > -1.5) { // leaf card: sprite coverage, view drop-outs and near-card brush cuts, all at the fragment itself
    AC ac = artCoord(W, vN, vT, vB, vUV, vFace, vSlot, vAO); vec4 t0 = surfTexel(ac, vUV);
    if (t0.a < 0.75) discard;
    float cidL = floor(ac.tx.x / float(64 >> (ac.L + 1)));
    if (abs(dot(normalize(cross(vT, vB)), normalize(uCam - W))) < 0.14 + 0.2 * h1(ivec2(int(cidL), 977))) discard;
    if (length(W - uCam) < 0.6 + 0.5 * h1(ivec2(int(cidL), 331))) discard;
    if (uLeafBrush == 1) { float mag = 1.0 / (max(length(W - uLodOrigin), 0.05) * uArtPix / vScale * ac.tpm); if (mag > 1.6 && leafCut(ac, vUV, mag)) discard; }
    oId = vId; return;
  }
  vec3 Nf = normalize(cross(dFdx(vW), dFdy(vW))); if (dot(Nf, uCam - W) < 0.0) Nf = -Nf;
  vec3 P = W, cid;
  vec3 dc = dirCell(normalize(W - uHead), uGravWorld == 1, cid); float den = dot(dc, Nf);
  if (abs(den) > 1e-3) {
    float t = dot(W - uHead, Nf) / den; vec3 Q = uHead + dc * t;
    float reach = 3.0 * uArtPix * length(W - uCam) / max(abs(dot(normalize(uCam - W), Nf)), 0.15);
    if (t > 0.0 && length(Q - W) < reach) P = Q;
  }
  vec3 dP = P - W; vec2 UVp = vUV + vec2(dot(dP, vT), dot(dP, vB)) / vScale;
  if (vAtlas.w < -5.5) { // understory plant
    float mpp = vAtlas.z, foot = max(length(W - uLodOrigin), 0.05) * uArtPix / vScale;
    int lv = clamp(int(ceil(log2(foot / (mpp * uDetail * uUgDetail)) - 0.05)), 0, 3), n = 32 >> lv;
    float tsz = mpp * exp2(float(lv)); ivec2 ti = ivec2(floor(UVp / tsz));
    if (any(lessThan(ti, ivec2(0))) || any(greaterThanEqual(ti, ivec2(n)))) discard;
    if (texelFetch(uUnder, (ivec2(vAtlas.xy) >> lv) + ti, lv).a < 0.5) discard;
  } else if (vAtlas.w < -3.5) { // foliage cluster
    float foot = max(length(W - uLodOrigin), 0.05) * uArtPix / vScale;
    int lv = clamp(int(ceil(log2(foot / (vAtlas.z * uDetail)) - 0.05)), 1, 3), k = lv - 1;
    ivec2 n = max(ivec2(vFace.xy + 0.5) >> k, ivec2(1));
    ivec2 ti = clamp(ivec2(floor(UVp / (vAtlas.z * exp2(float(lv))))), ivec2(0), n - 1);
    if (texelFetch(uClu, (ivec2(vAtlas.xy) >> k) + ti, k).a < 0.3) discard;
  } else { // impostor
    float foot = max(length(W - uCam), 0.05) * uArtPix / vScale;
    int k = clamp(int(ceil(log2(foot * 16.0) - 0.05)) - 1, 0, 2);
    vec2 lp = vec2(vAtlas.w < -2.5 ? -UVp.x : UVp.x, UVp.y) + vAtlas.z / 16.0;
    ivec2 ti = clamp(ivec2(floor(lp * 8.0 / exp2(float(k)))), ivec2(0), ivec2(int(vAtlas.z) >> k) - 1);
    if (texelFetch(uImp, (ivec2(vAtlas.xy) >> k) + ti, k).a < 0.3) discard;
  }
  oId = vId;
}`;
export const BF_CELL_SHADE_FS = directFS(true, 'shade');
// the battlefield vertex shader with a surface id (one per card instance, one per mesh triangle) and invariant positions,
// so the shading pass meets the visibility pass's depth exactly
export const BF_VS_CELL = BF_VS.replace('out vec3 vW;', 'invariant gl_Position; flat out uint vId;\nout vec3 vW;')
  .replace('void main(){\n  vScale = 1.0;', `uint idh(uint x){ x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
void main(){
  uint grp = uBfPass <= 1 ? uint(gl_VertexID / 3) : 0u; // meshes: per triangle; cards, clusters, impostors, plants: per instance
  vId = idh(idh(uint(uBfPass) * 0x9E3779B1u ^ uint(gl_InstanceID) * 0x85EBCA6Bu ^ grp * 0xC2B2AE35u) ^ floatBitsToUint(iTree0.x) ^ floatBitsToUint(iTree0.z) * 0x27D4EB2Fu) | 1u;
  vScale = 1.0;`);
// tree-id pass (visibility bake / probe): the visibility pass's cut-outs, with the tree's index + 1 as the id (written into
// the instance record's last float while baking); ground, understory and impostors write 0
export const BF_VS_TID = BF_VS_CELL.replace(/  vId = idh\(idh\([^\n]*\n/, '  vId = uBfPass == 1 || uBfPass == 2 || uBfPass == 4 ? uint(iTree1.w + 0.5) : 0u;\n');
// multiview (OVR_multiview2) twin of the visibility pass: both eyes in one draw, into two-layer array targets
const MV = (src, vs) => src.replace('#version 300 es\n', '#version 300 es\n#extension GL_OVR_multiview2 : require\n' + (vs ? 'layout(num_views = 2) in;\n' : ''));
export const BF_VS_CELL_MV = MV(BF_VS_CELL.replace('uniform mat4 uVP;', 'uniform mat4 uVPMV[2];\n#define uVP uVPMV[gl_ViewID_OVR]\n'), true);
export const BF_CELL_VIS_FS_MV = MV(BF_CELL_VIS_FS.replace('uniform vec3 uCam;', 'uniform vec3 uCamMV[2];\n#define uCam uCamMV[gl_ViewID_OVR]\n'), false);
if (BF_VS_CELL_MV.indexOf('uVPMV') < 0 || BF_CELL_VIS_FS_MV.indexOf('uCamMV') < 0) throw new Error('multiview: hooks not found');
// ---- multiview for the whole direct path (experiment): the current build's shaders, both eyes in one pass of draws.
// Only the view-projection and the eye position differ per eye; the viewport is the same per layer.
const mvU = (src, k, decl, def) => { if (!src.includes(decl)) throw new Error('multiview: ' + k); return src.replace(decl, def); };
export const BF_VS_MV = MV(mvU(BF_VS, 'vs', 'uniform mat4 uVP;', 'uniform mat4 uVPMV[2];\n#define uVP uVPMV[gl_ViewID_OVR]\n'), true);
export const BF_DIRECT_FS_MV = MV(mvU(mvU(BF_DIRECT_FS, 'fs cam', 'uniform vec3 uCam;', 'uniform vec3 uCamMV[2];\n#define uCam uCamMV[gl_ViewID_OVR]\n'), 'fs vp', 'uniform mat4 uVP;', 'uniform mat4 uVPMV[2];\n#define uVP uVPMV[gl_ViewID_OVR]\n'), false);
export const FULL_FAR_VS_MV = MV(FULL_FAR_VS, true);
export const BSKY_FS_MV = MV(mvU(mvU(BSKY_FS, 'sky cam', 'uniform vec3 uCam;', 'uniform vec3 uCamMV[2];\n#define uCam uCamMV[gl_ViewID_OVR]\n'), 'sky inv', 'uniform mat4 uInvVP;', 'uniform mat4 uInvVPMV[2];\n#define uInvVP uInvVPMV[gl_ViewID_OVR]\n'), false);
// ---- Space Warp (experiment): motion vectors + depth for the compositor, both eyes in one multiview pass.
// Motion vector = current NDC - previous NDC (the WebXR Layers draft and Meta's sample), RGBA16F. Coverage follows the
// visibility pass (same cut-outs), so the depth matches what is drawn. Previous positions: the previous frame's
// view-projection per eye; understory plants re-evaluate their wind at the previous time; one optional moving tree.
export const BF_VS_SW = (() => {
  let v = BF_VS_CELL_MV.replace('uniform mat4 uVPMV[2];', 'uniform mat4 uVPMV[2]; uniform mat4 uVPPrevMV[2]; uniform float uUgTimePrev; uniform vec3 uMoverNow; uniform vec3 uMoverPrev;\nout vec4 vClip; out vec4 vClipPrev; vec3 gPrevOff = vec3(0.0);');
  // understory: the same sway at the previous time
  const a = '    vec3 P = iTree0.xyz + Lr * sc + uUgWindDir * sway - vec3(0.0, sway * sway * 0.5, 0.0);';
  if (!v.includes(a)) throw new Error('space warp: understory hook');
  v = v.replace(a, a + `
    float gp = 0.3 + 0.5 * sin(uUgTimePrev * 1.3 - ph) + 0.2 * sin(uUgTimePrev * 2.7 - ph * 1.9 + c3.z), swayP = uUgWind * c3.z * gp * hgt * hgt * 1.4;
    gPrevOff = uUgWindDir * (swayP - sway) - vec3(0.0, (swayP * swayP - sway * sway) * 0.5, 0.0);`);
  // every return path: record current and previous clip positions (vW is final by then)
  v = v.replace(/gl_Position = ([^;]+); return;/g, (m, e) => `gl_Position = ${e}; swOut(); return;`);
  v = v.replace('void main(){\n  uint grp', `void swOut(){
  vec3 Pp = vW + gPrevOff; if (uMoverNow.y > -1e3 && distance(iTree0.xyz, uMoverNow) < 0.05) Pp -= uMoverNow - uMoverPrev;
  vClip = gl_Position; vClipPrev = uVPPrevMV[gl_ViewID_OVR] * vec4(Pp, 1.0);
}
void main(){
  uint grp`);
  // passes 1 and 2 end without "return;": add the output at the end of main
  v = v.replace(/(\n\s*if \(uBakeTo == 2\) gl_Position = OFF;\n\s*)return;/g, '$1swOut(); return;');
  const end = v.lastIndexOf('}'); v = v.slice(0, end) + '  swOut();\n}';
  return v;
})();
export const BF_SW_FS = BF_CELL_VIS_FS_MV.replace('vec4 frag; layout(location=0) out uint oId;', 'vec4 frag; uint oId; layout(location=0) out vec4 oMV;\nin vec4 vClip; in vec4 vClipPrev;\nvec4 mvOut(){ return vec4(vClip.xyz / vClip.w - vClipPrev.xyz / vClipPrev.w, 0.0); }')
  .replace(/oId = vId;/g, 'oMV = mvOut();');
if (!BF_SW_FS.includes('oMV = mvOut();') || !BF_VS_SW.includes('swOut(); return;')) throw new Error('space warp: shader hooks not found');
// Space Warp: where nothing was drawn (sky), the motion of a direction at the far plane (head rotation), depth = far
export const SW_SKY_VS = `#version 300 es
#extension GL_OVR_multiview2 : require
layout(num_views = 2) in;
uniform mat4 uInvMV[2]; uniform mat4 uVPPrevMV[2];
out vec4 vClip; out vec4 vClipPrev;
void main(){
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  gl_Position = vec4(p, 1.0, 1.0);
  vClip = gl_Position; vClipPrev = uVPPrevMV[gl_ViewID_OVR] * (uInvMV[gl_ViewID_OVR] * vec4(p, 1.0, 1.0));
}`;
export const SW_SKY_FS = `#version 300 es
precision highp float;
in vec4 vClip; in vec4 vClipPrev; layout(location=0) out vec4 oMV;
void main(){ oMV = vec4(vClip.xyz / vClip.w - vClipPrev.xyz / vClipPrev.w, 0.0); }`;
export const CELL_RESOLVE_FS = HEAD + `
uniform highp sampler2D uShade; uniform int uCellDbg; out vec4 frag;
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy); vec4 c = texelFetch(uShade, p, 0); bool own = c.a > 0.5;
  if (!own) {
    if (c.b < 0.5) discard; // nothing drawn here: the sky fills it afterwards
    c = texelFetch(uShade, p + ivec2(floor(c.rg * 255.0 + 0.5)) - 128, 0);
    if (c.a < 0.5) c = vec4(1.0, 0.0, 1.0, 1.0); // must not happen: a pointer to a pixel that did not shade
  }
  if (uCellDbg == 1) c.rgb = own ? vec3(0.95, 0.35, 0.2) : vec3(0.25, 0.75, 0.35); // red: shaded here, green: copied from its cell's sample
  frag = vec4(c.rgb, 1.0);
}`;

// ---------------------------------------------------------------- SKY pass (conventional & forward modes)
export const SKY_FS = HEAD + COMMON + UNI + `
in vec2 vNdc; uniform mat4 uInvVP; uniform int uBanded; out vec4 frag;
${ART.slice(ART.indexOf('vec3 skyColor'), ART.indexOf('vec3 atmos'))}
void main(){
  vec4 w = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec3 d = normalize(w.xyz / w.w - uCam);
  if (uBanded == 1) { frag = vec4(skyColor(d), 1.0); return; }
  float t = pow(clamp(d.y, 0.0, 1.0), 0.55);
  vec3 c = mix(palC(PAL_SKY, 0), palC(PAL_SKY, 7), t);
  float sd = dot(d, uSunDir);
  c += vec3(1.0, 0.9, 0.7) * pow(max(sd, 0.0), 400.0) * (1.0 - uNight);
  frag = vec4(c, 1.0);
}`;

// ---------------------------------------------------------------- CONVENTIONAL (modes 1 & 2)
export const CONV_FS = HEAD + VARYINGS_IN + COMMON + UNI + `
uniform mat4 uLightVP; uniform sampler2D uShadowTex; uniform sampler2D uEnvA; uniform vec3 uFirePos; uniform float uPosterize;
out vec4 frag;
float pcf(vec3 W, vec3 N){
  vec4 lp = uLightVP * vec4(W + N * 0.05, 1.0); vec3 c = lp.xyz / lp.w * 0.5 + 0.5;
  if (any(lessThan(c.xy, vec2(0.0))) || any(greaterThan(c.xy, vec2(1.0)))) return 1.0;
  vec2 ts = 1.0 / vec2(textureSize(uShadowTex, 0)); float s = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) s += c.z - 0.0012 > texture(uShadowTex, c.xy + vec2(x, y) * ts * 1.5).r ? 0.0 : 1.0;
  return s / 9.0;
}
void main(){
  if (vFace.w < -9.5) { float mpp = (-vFace.w - 10.0) / 16.0; if (leafRole(int(vFace.x + 0.5), 0, ivec2(floor(vUV / mpp))) == 0) discard; }
  else if (vFace.w < 0.0 && cardCut(vUV, -vFace.w, 16.0)) discard;
  vec3 N = normalize(vN); vec3 W = vW; vec3 V = normalize(uCam - W);
  int slot = vSlot;
  vec4 A = texture(uEnvA, (W.xz + 48.0) / 96.0);
  int fam = famOf(slot);
  vec3 base;
  if (slot == S_TERRAIN) {
    float slope = 1.0 - N.y, n = vnoise(W.xz * 0.45) * 0.6 + vnoise(W.xz * 1.9) * 0.4;
    base = palC(S_GRASS, 4);
    base = mix(base, palC(S_DIRT, 4), smoothstep(0.35, 0.65, A.g + (n - 0.5) * 0.55));
    base = mix(base, palC(S_SAND, 4), smoothstep(0.65, 0.3, W.y - (n - 0.5) * 0.5));
    base = mix(base, palC(S_ROCK, 4), smoothstep(0.36, 0.5, slope + n * 0.22));
    fam = F_GRASS;
  } else base = palC(slot, fam == F_METAL ? 4 : 5);
  base *= 0.82 + 0.36 * (vnoise(vUV * 3.0) * 0.6 + vnoise(vUV * 11.0) * 0.4);
  if (fam == F_WATER) {
    N = normalize(N + 0.06 * vec3(sin(W.x * 2.0 + uTime * 1.5), 0.0, cos(W.z * 2.3 + uTime * 1.2)));
    float fr = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    base = mix(palC(slot, 3), palC(PAL_SKY, 5), fr * 0.8);
  }
  float sh = pcf(W, N);
  float ndl = max(dot(N, uSunDir), 0.0);
  vec3 col = base * (0.42 * (0.7 + 0.3 * N.y) * vAO + 0.78 * ndl * sh * uSun);
  if (fam == F_METAL || fam == F_WATER) col += vec3(1.0, 0.95, 0.85) * pow(max(dot(reflect(-uSunDir, N), V), 0.0), 40.0) * sh * uSun;
  if (fam == F_FIRE) col = palC(slot, 5 + int(2.0 * vnoise(vec2(vUV.x * 6.0, vUV.y * 6.0 - uTime * 8.0))));
  vec3 toF = uFirePos - W; float fd = length(toF);
  float fl = max(0.0, 1.0 - fd / 9.0); fl *= fl * clamp(dot(N, toF / max(fd, 0.01)) * 0.7 + 0.35, 0.0, 1.0);
  if (fam != F_FIRE) col += vec3(1.0, 0.55, 0.2) * fl * 0.5 * uFireBoost;
  col = mix(col, palC(PAL_SKY, 1), smoothstep(30.0, 95.0, length(uCam - W)) * 0.45 * uAtmos);
  if (uPosterize > 1.5) col = floor(col * uPosterize + 0.5) / uPosterize;
  frag = vec4(col, 1.0);
}`;

// ---------------------------------------------------------------- PRESENT (nearest upscale)
// roll correction: the corners of the level image that the rolled display never shows get depth 0 (nearest), so no geometry
// is shaded there (the depth test rejects it before the fragment shader); the sky-last pass skips them too
export const ROLLMASK_FS = HEAD + `
uniform vec4 uVPx; uniform vec2 uRoll; uniform vec4 uRollSrc; uniform vec4 uRollDst; out vec4 frag;
void main(){
  vec2 n = (gl_FragCoord.xy - uVPx.xy) / uVPx.zw * 2.0 - 1.0;
  vec2 q = (n + uRollSrc.zw) / uRollSrc.xy;
  vec2 p = vec2(uRoll.x * q.x + uRoll.y * q.y, -uRoll.y * q.x + uRoll.x * q.y); // back through the roll
  vec2 d = p * uRollDst.xy - uRollDst.zw;
  if (all(lessThanEqual(abs(d), vec2(1.0 + 2.0 * max(1.0 / uVPx.z, 1.0 / uVPx.w))))) discard; // on the display (a pixel of margin)
  gl_FragDepth = 0.0; frag = vec4(0.0);
}`;
export const PRESENT_FS = HEAD + `
uniform sampler2D uSrc; uniform vec4 uSrcRect; uniform vec4 uDstRect; uniform float uPosterize; uniform vec4 uBadge; uniform vec4 uMeter; uniform sampler2D uHud; uniform float uHudOn; uniform vec2 uHudAt; out vec4 frag;
uniform int uSmooth; // 0: nearest (pixel art); 1: sharp (sumi-e default); 2: soft bilinear
uniform int uRollOn; uniform vec2 uRoll; uniform vec4 uRollSrc; uniform vec4 uRollDst; // roll correction: (cos, sin); P0 P5 P8 P9 of the level and display projections
void main(){
  vec2 uv = (gl_FragCoord.xy - uDstRect.xy) / uDstRect.zw, su = uv;
  if (uRollOn == 1) { // display pixel -> view direction (z = -1) -> turned level -> the level image
    vec2 p = (uv * 2.0 - 1.0 + uRollDst.zw) / uRollDst.xy;
    vec2 q = vec2(uRoll.x * p.x - uRoll.y * p.y, uRoll.y * p.x + uRoll.x * p.y);
    su = (q * uRollSrc.xy - uRollSrc.zw) * 0.5 + 0.5;
  }
  ivec2 t = ivec2(uSrcRect.xy + floor(clamp(su, 0.0, 0.9999) * uSrcRect.zw));
  vec3 c = texelFetch(uSrc, t, 0).rgb;
  if (uSmooth >= 1) { // filtered upscale (the renderer switches the target to linear filtering), kept inside this eye's rectangle
    vec2 p = clamp(su, 0.0, 1.0) * uSrcRect.zw;
    if (uSmooth == 1) { // sharp: each source pixel stays flat; only the one display pixel on its border is blended
      vec2 k = uDstRect.zw / uSrcRect.zw, i = floor(p - 0.5), f = p - 0.5 - i;
      p = i + 0.5 + clamp((f - 0.5) * k + 0.5, 0.0, 1.0);
    }
    vec2 q = clamp(uSrcRect.xy + p, uSrcRect.xy + 0.5, uSrcRect.xy + uSrcRect.zw - 0.5);
    c = texture(uSrc, q / vec2(textureSize(uSrc, 0))).rgb;
  }
  if (uPosterize > 1.5) c = floor(c * uPosterize + 0.5) / uPosterize;
  if (uBadge.x > 0.5) { // brief mode indicator after switching pixel alignment (also visible in VR): 5 squares + art-rows bar
    float sz = max(5.0, floor(uDstRect.w * 0.03)); vec2 o = uDstRect.xy + vec2(uDstRect.z * 0.5 - 2.5 * sz * 1.6, uDstRect.w * 0.33);
    vec2 r = gl_FragCoord.xy - o; int i = int(floor(r.x / (sz * 1.6)));
    vec2 lr = vec2(r.x - float(i) * sz * 1.6, r.y);
    if (i >= 0 && i < 5 && lr.x < sz && lr.y >= 0.0 && lr.y < sz) {
      bool sel = i == int(uBadge.y + 0.5), edge = lr.x < 1.5 || lr.y < 1.5 || lr.x > sz - 1.5 || lr.y > sz - 1.5;
      vec3 hue[5] = vec3[5](vec3(0.85), vec3(0.35, 0.75, 1.0), vec3(0.45, 0.9, 0.35), vec3(1.0, 0.7, 0.25), vec3(0.8, 0.5, 1.0));
      c = sel ? hue[i] : edge ? hue[i] * 0.8 : c * 0.5;
      if (sel && uBadge.w > 0.5 && lr.y < sz * 0.3) c = vec3(0.1);
    }
    if (r.y < -sz * 0.4 && r.y > -sz * 0.4 - 3.0 && r.x >= 0.0 && r.x < 8.0 * sz * uBadge.z) c = vec3(0.95);
  }
  if (uMeter.x > 0.5) { // frame-rate meter (visible in VR): bar = fps / 90, ticks at 36 / 72 / 90; square = shading cache on
    float sz = max(5.0, floor(uDstRect.w * 0.022)), wB = 12.0 * sz;
    vec2 o = uHudAt - vec2(wB * 0.5, 0.0), r = gl_FragCoord.xy - o; // bar centred just above straight ahead (uHudAt: per-eye projection of a point 1.5 m ahead), text panel above it
    if (r.y >= 0.0 && r.y < sz && r.x >= -1.0 && r.x < wB + 1.0) {
      float f = clamp(uMeter.y / 90.0, 0.0, 1.0), xf = r.x / wB;
      vec3 bc = uMeter.y >= 70.0 ? vec3(0.3, 0.9, 0.4) : uMeter.y >= 45.0 ? vec3(1.0, 0.8, 0.2) : vec3(1.0, 0.3, 0.2);
      c = xf < f ? bc : vec3(0.08);
      if (abs(r.x - wB * 0.4) < 1.0 || abs(r.x - wB * 0.8) < 1.0 || abs(r.x - wB) < 1.0) c = vec3(0.9);
    }
    vec2 rq = r - vec2(wB + sz * 0.6, 0.0);
    if (rq.x >= 0.0 && rq.x < sz && rq.y >= 0.0 && rq.y < sz) c = uMeter.z > 0.5 ? vec3(0.2, 0.85, 0.95) : vec3(0.35);
    vec2 rb = rq - vec2(sz * 1.4, 0.0);
    vec2 rh = (r - vec2(0.0, sz * 1.8)) / vec2(wB, wB * 0.625); // diagnostics text panel above the bar
    if (uHudOn > 0.5 && rh.x >= 0.0 && rh.x < 1.0 && rh.y >= 0.0 && rh.y < 1.0) { vec4 h = texture(uHud, rh); c = mix(c, h.rgb, h.a); }
    if (rb.x >= 0.0 && rb.x < sz && rb.y >= 0.0 && rb.y < sz) c = uMeter.w > 1.5 ? vec3(1.0, 0.95, 0.95) : uMeter.w > 0.5 ? vec3(0.95, 0.35, 0.85) : vec3(0.35); // magenta = paged bake, white = direct
  }
  frag = vec4(c, 1.0);
}`;

// ---- vector impostors (experiment, bfOpt.vec; src/vecimp.js): "bake the painting, not the pixels" ----
// A separate program drawn after the forest's own passes; the forest's shaders are not changed. Each instance is one shape
// of one tree: a lobed disc (foliage) facing the head at its front depth, or a tapering ribbon (a limb segment). Outline,
// light and the art-texel lattice are decided per fragment, at the gravity cell's point, like the real tree's surfaces.
export const VEC_VS = BF_VS.slice(0, BF_VS.indexOf('void main(){')) + `
uniform highp sampler2D uVecShapes; uniform int uVecStart; uniform int uVecCount; uniform float uVecPush;
flat out vec4 vS0; flat out vec4 vS1; flat out vec4 vS2; flat out vec3 vC0; flat out vec3 vC1; flat out vec3 vC2; flat out vec2 vF;
vec4 shp(int i, int k){ int t = (uVecStart + i) * 6 + k; return texelFetch(uVecShapes, ivec2(t % 4096, t / 4096), 0); }
void main(){
  int i = gl_InstanceID % uVecCount; float sc = iTree0.w; vScale = sc; vTint = iTree1.z;
  vec4 a = shp(i, 0), b = shp(i, 1), c = shp(i, 2), d0 = shp(i, 3), d1 = shp(i, 4), d2 = shp(i, 5);
  vC0 = d0.rgb; vC1 = d1.rgb; vC2 = d2.rgb; vF = vec2(b.w < 0.5 ? d0.w : b.z, d2.w);
  vec2 q2 = QC[gl_VertexID % 6];
  vFace = vec4(0.0); vSlot = S_FOLIAGE; vAO = 1.0; vSeed = 0.0;
  if (b.w < 0.5) { // foliage shape: a disc in the plane facing the head (both eyes share it), at the crown's front surface
    vec3 C = iTree0.xyz + xf(a.xyz) * sc; float r = a.w * sc;
    vec3 q = normalize(uLodOrigin - C), R = normalize(cross(vec3(0.0, 1.0, 0.0), q)), U = cross(q, R);
    float h = a.w * (1.0 + c.y); vec3 F = C + q * r * uVecPush;
    vW = F + (R * q2.x + U * q2.y) * h * sc; vN = q; vT = R; vB = U; vUV = q2 * h;
    vS0 = vec4(C, r); vS1 = vec4(normalize(xf(b.xyz)), c.x); vS2 = vec4(F, float(i) + 0.5 + c.w);
    vAtlas = vec4(c.y, c.z, 0.0, -7.0);
  } else { // limb segment: a ribbon along the axis, as wide as the limb, turned toward the head
    vec3 A = iTree0.xyz + xf(a.xyz) * sc, B = iTree0.xyz + xf(c.xyz) * sc;
    if (uRootFit == 1) { if (d0.w > 0.0) A.y = mix(A.y, groundMeshY(A.xz) - 0.03 + b.x * sc, d0.w); if (d1.w > 0.0) B.y = mix(B.y, groundMeshY(B.xz) - 0.03 + b.y * sc, d1.w); }
    float ra = a.w * sc, rb = c.w * sc, len = max(length(B - A), 1e-4); vec3 Ax = (B - A) / len;
    vec3 q = normalize(uLodOrigin - (A + B) * 0.5), S = cross(Ax, q); float sl = length(S);
    S = sl > 1e-3 ? S / sl : normalize(cross(Ax, vec3(0.31, 0.0, 0.95)));
    vec3 Nq = cross(S, Ax); if (dot(Nq, q) < 0.0) Nq = -Nq;
    float t = q2.y * 0.5 + 0.5, w = max(ra, rb) * 1.05, ext = max(ra, rb);
    vW = A - Ax * ext + Ax * (len + 2.0 * ext) * t + S * q2.x * w; vN = Nq; vT = S; vB = Ax;
    vUV = vec2(q2.x * w, (len + 2.0 * ext) * t - ext) / sc;
    vS0 = vec4(A, ra); vS1 = vec4(B, rb); vS2 = vec4(0.0, 0.0, 0.0, float(i) + 0.5);
    vAtlas = vec4(0.0, 0.0, 0.0, -8.0);
  }
  gl_Position = uVP * vec4(vW, 1.0);
}`;
export const VEC_FS = (() => { const f = directFS(true); return f.slice(0, f.lastIndexOf('void main(){')); })() + `
flat in vec4 vS0; flat in vec4 vS1; flat in vec4 vS2; flat in vec3 vC0; flat in vec3 vC1; flat in vec3 vC2; flat in vec2 vF;
uniform float uVecMpp; uniform float uVecDab;
float vecHash(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
// a tone from a light score: the shape's own shares of shadow (vF.x) and light (vF.y) set where the score splits
vec3 vecTone(float sc){ return sc > 1.0 - vF.y ? vC2 : sc < vF.x ? vC0 : vC1; }
float vecShadow(vec3 Ws){ vec4 lp = uLightVP * vec4(Ws + uSunDir * 0.08, 1.0); vec3 lc = lp.xyz / lp.w * 0.5 + 0.5;
  if (all(greaterThan(lc.xy, vec2(0.0))) && all(lessThan(lc.xy, vec2(1.0)))) return lc.z - 0.0015 > texture(uShadowTex, lc.xy).r ? 0.0 : 1.0; return 1.0; }
void main(){
  if (uDebug == 30) { frag = vec4(0.0, 0.0, 1.0 / 255.0, 0.0); return; }
  vec3 W = vW;
  vec3 Nf = normalize(cross(dFdx(vW), dFdy(vW))); if (dot(Nf, uCam - W) < 0.0) Nf = -Nf;
  vec3 P = W, cid;
  if (uAlign == 1) { // the same pixel projection as the forest: the gravity cell's centre direction, met on this plane
    vec3 dc = dirCell(normalize(W - uHead), uGravWorld == 1, cid); gCid = cid; gPlaced = false;
    float den = dot(dc, Nf);
    if (abs(den) > 1e-3) {
      float t = dot(W - uHead, Nf) / den; vec3 Q = uHead + dc * t;
      float reach = 3.0 * uArtPix * length(W - uCam) / max(abs(dot(normalize(uCam - W), Nf)), 0.15);
      if (t > 0.0 && length(Q - W) < reach) { P = Q; gPlaced = true; }
    }
  } else gCid = vec3(floor(gl_FragCoord.xy), 4.0);
  vec3 dP = P - W; vec2 UVp = vUV + vec2(dot(dP, vT), dot(dP, vB)) / vScale;
  float foot = max(length(W - uLodOrigin), 0.05) * uArtPix / vScale;
  bool fol = vAtlas.w > -7.5;
  // art texels: foliage at the leaf sprite's texel for this distance (as the cards pick it), limbs at the bark's
  float tsz = fol ? uVecMpp * exp2(float(clamp(int(ceil(log2(foot / (uVecMpp * uDetail)) - 0.05)), 0, 3)))
                  : exp2(float(clamp(int(ceil(log2(foot * 16.0 / uDetail) - 0.05)), -2, 3))) / 16.0;
  vec2 ti = floor(UVp / tsz), uvc = (ti + 0.5) * tsz;
  vec3 Wc = P + (vT * (uvc.x - UVp.x) + vB * (uvc.y - UVp.y)) * vScale; // world point of the art texel's centre
  vec3 col;
  if (fol) {
    vec3 off = Wc - vS2.xyz; float r = vS0.w, rr = length(off) / r; vec3 dn = off / max(length(off), 1e-5);
    float fq = vAtlas.y, sd = fract(vS2.w) * 6.2831;
    float wob = 0.55 * sin(dot(dn, vec3(1.7, 0.6, -1.1)) * fq * 2.0 + sd) + 0.45 * sin(dot(dn, vec3(-0.5, 1.3, 0.9)) * fq * 3.3 + sd * 2.7);
    // brush dabs: a value per world cell of about one art texel (anchored in the world, so both eyes and every frame agree)
    float dab = vecHash(floor(Wc / (tsz * vScale * 1.1)) + floor(vS2.w) * 1.618) - 0.5;
    if (rr > 1.0 + vAtlas.x * wob + dab * uVecDab * 0.35) discard; // ragged edge: leaves break the outline
    vec3 n = normalize(off / r + vN * sqrt(max(1.0 - rr * rr, 0.0))), N = normalize(mix(vS1.xyz, n, 0.6));
    float sv = vecShadow(vS0.xyz + n * r * 0.9), ndl = dot(N, uSunDir);
    float sc = 0.52 + 0.45 * ndl - 0.15 * (1.0 - sv) - 0.15 * (1.0 - vS1.w) * (1.0 - rr) + dab * uVecDab;
    col = vecTone(sc);
  } else {
    vec3 A = vS0.xyz, B = vS1.xyz, ab = B - A; float t = clamp(dot(Wc - A, ab) / max(dot(ab, ab), 1e-8), 0.0, 1.0);
    vec3 cl = A + ab * t, dv = Wc - cl; float w = mix(vS0.w, vS1.w, t), s = length(dv) / max(w, 1e-4);
    if (s > 1.0) discard;
    float sd = sign(dot(dv, vT)); vec3 n = normalize(vT * sd * s + vN * sqrt(max(1.0 - s * s, 0.0)));
    float sv = vecShadow(cl + n * w), ndl = dot(n, uSunDir), dab = vecHash(floor(Wc / (tsz * vScale * 1.5)) + floor(vS2.w)) - 0.5;
    col = vecTone(0.5 + 0.4 * ndl - 0.3 * (1.0 - sv) + dab * uVecDab);
  }
  if (uDebug == 31 || uDebug == 32) { frag = vec4(0.0, 0.0, 1.0 / 255.0, 0.0); return; }
  if (uDebug == 9) { frag = vec4(cellHueD(vec3(ti, floor(vS2.w) * 7.0 + 3333.0)), 1.0); return; }
  col *= fol ? 1.0 + vTint * vec3(0.06, 0.035, -0.04) : vec3(1.0);
  frag = vec4(atmos(col, length(P - uCam), P.y), 1.0);
  if (uDebug == 12) frag = encDist(W); else if (uDebug == 11) frag = vec4(gPlaced ? cellHueD(gCid) : vec3(0.9, 0.05, 0.05), 1.0);
}`;

// ---- Zombie Lab actors (zombies, the gun, hands, muzzle flash): capsules from a per-frame float table, drawn like the vector
// impostors' limbs (a ribbon along the axis turned toward the head) with the same pixel grammar: gravity-cell projection,
// the art-texel lattice, the sun's shadow map, a three-tone score and haze. Five texels per shape: A.xyz ra | B.xyz rb |
// dark rgb, emissive | mid rgb | light rgb. One instance per shape, no vertex attributes.
export const ACTOR_VS = BF_VS.slice(0, BF_VS.indexOf('void main(){')) + `
uniform highp sampler2D uActShapes; uniform vec3 uCam; // this eye: near shapes must face the eye itself, not the 2 m LOD origin
flat out vec4 vS0; flat out vec4 vS1; flat out vec3 vC0; flat out vec3 vC1; flat out vec3 vC2; flat out float vEm; flat out float vFlat;
vec4 ash(int i, int k){ int t = i * 5 + k; return texelFetch(uActShapes, ivec2(t % 1024, t / 1024), 0); }
void main(){
  int i = gl_InstanceID; vScale = 1.0; vTint = 0.0;
  vec4 a = ash(i, 0), b = ash(i, 1), d0 = ash(i, 2), d1 = ash(i, 3), d2 = ash(i, 4);
  vC0 = d0.rgb; vC1 = d1.rgb; vC2 = d2.rgb; vEm = d0.w; vFlat = d1.w; // flat: a disc at A facing B - A (blood, bullet holes)
  vec2 q2 = QC[gl_VertexID % 6];
  vFace = vec4(0.0); vSlot = S_FOLIAGE; vAO = 1.0; vSeed = 0.0;
  vec3 A = a.xyz, B = b.xyz; float ra = a.w, rb = b.w, len = length(B - A);
  vec3 q = normalize(uCam - (A + B) * 0.5), Ax;
  if (vFlat > 0.5) { q = normalize(B - A); B = A; len = 0.0; }
  if (len < 1e-3) { Ax = normalize(cross(q, normalize(cross(vec3(0.0, 1.0, 0.0), q) + vec3(1e-4, 0.0, 0.0)))); len = 0.0; } else Ax = (B - A) / len;
  vec3 S = cross(Ax, q); float sl = length(S); S = sl > 1e-3 ? S / sl : normalize(cross(Ax, vec3(0.31, 0.0, 0.95)));
  vec3 Nq = cross(S, Ax); if (dot(Nq, q) < 0.0) Nq = -Nq;
  float t = q2.y * 0.5 + 0.5, w = max(ra, rb) * 1.05, ext = max(ra, rb);
  vW = A - Ax * ext + Ax * (len + 2.0 * ext) * t + S * q2.x * w + Nq * (vFlat > 0.5 ? 0.0 : ext * 0.5); vN = Nq; vT = S; vB = Ax;
  vUV = vec2(q2.x * w, (len + 2.0 * ext) * t - ext);
  vS0 = vec4(A, ra); vS1 = vec4(len < 1e-3 ? A : B, rb);
  vAtlas = vec4(0.0, 0.0, 0.0, -9.0);
  gl_Position = uVP * vec4(vW, 1.0);
}`;
export const ACTOR_FS = (() => { const f = directFS(true); return f.slice(0, f.lastIndexOf('void main(){')); })() + `
flat in vec4 vS0; flat in vec4 vS1; flat in vec3 vC0; flat in vec3 vC1; flat in vec3 vC2; flat in float vEm; flat in float vFlat;
float actHash(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float actShadow(vec3 Ws){ vec4 lp = uLightVP * vec4(Ws + uSunDir * 0.08, 1.0); vec3 lc = lp.xyz / lp.w * 0.5 + 0.5;
  if (all(greaterThan(lc.xy, vec2(0.0))) && all(lessThan(lc.xy, vec2(1.0)))) return lc.z - 0.0015 > texture(uShadowTex, lc.xy).r ? 0.0 : 1.0; return 1.0; }
void main(){
  if (uDebug == 30 || uDebug == 31 || uDebug == 32) { frag = vec4(0.0, 0.0, 1.0 / 255.0, 0.0); return; }
  vec3 W = vW, P = W, cid;
  vec3 Nf = normalize(cross(dFdx(vW), dFdy(vW))); if (dot(Nf, uCam - W) < 0.0) Nf = -Nf;
  if (uAlign == 1) {
    vec3 dc = dirCell(normalize(W - uHead), uGravWorld == 1, cid); gCid = cid; gPlaced = false;
    float den = dot(dc, Nf);
    if (abs(den) > 1e-3) { float t = dot(W - uHead, Nf) / den; vec3 Q = uHead + dc * t;
      float reach = 3.0 * uArtPix * length(W - uCam) / max(abs(dot(normalize(uCam - W), Nf)), 0.15);
      if (t > 0.0 && length(Q - W) < reach) { P = Q; gPlaced = true; } }
  } else gCid = vec3(floor(gl_FragCoord.xy), 4.0);
  vec3 dP = P - W; vec2 UVp = vUV + vec2(dot(dP, vT), dot(dP, vB));
  float foot = max(length(W - uCam), 0.05) * uArtPix;
  float tsz = exp2(float(clamp(int(ceil(log2(foot * 16.0 / uDetail) - 0.05)), -3, 3))) / 16.0;
  vec2 ti = floor(UVp / tsz), uvc = (ti + 0.5) * tsz;
  vec3 Wc = P + vT * (uvc.x - UVp.x) + vB * (uvc.y - UVp.y);
  vec3 A = vS0.xyz, B = vS1.xyz, ab = B - A; float tt = clamp(dot(Wc - A, ab) / max(dot(ab, ab), 1e-8), 0.0, 1.0);
  vec3 cl = A + ab * tt, dv = Wc - cl; float w = mix(vS0.w, vS1.w, tt), s = length(dv) / max(w, 1e-4);
  if (s > (vFlat > 0.5 ? 0.62 + 0.38 * actHash(floor(Wc / tsz) + floor(A * 7.0)) : 1.0)) discard; // flat discs: a ragged edge, art pixel by art pixel
  vec3 col;
  if (vEm > 0.5) col = vC2;
  else if (vFlat > 0.5) { float sv = actShadow(Wc + vN * 0.02), sc = 0.5 + 0.3 * dot(vN, uSunDir) - 0.3 * (1.0 - sv) + 0.25 * (actHash(floor(Wc / tsz) + 3.7) - 0.5) - 0.25 * s; col = sc > 0.62 ? vC2 : sc < 0.36 ? vC0 : vC1; }
  else {
    float sd = sign(dot(dv, vT)); vec3 n = normalize(vT * sd * s + vN * sqrt(max(1.0 - s * s, 0.0)));
    float sv = actShadow(cl + n * w), ndl = dot(n, uSunDir), dab = actHash(floor(Wc / (tsz * 1.5)) + floor(A * 3.0)) - 0.5;
    float sc = 0.5 + 0.42 * ndl - 0.3 * (1.0 - sv) + 0.1 * dab;
    col = sc > 0.66 ? vC2 : sc < 0.3 ? vC0 : vC1;
  }
  if (uDebug == 9) { frag = vec4(cellHueD(vec3(ti, floor(A.x * 7.0) + 5555.0)), 1.0); return; }
  frag = vec4(vEm > 0.5 ? col : atmos(col, length(P - uCam), P.y), 1.0);
  if (uDebug == 12) frag = encDist(W); else if (uDebug == 11) frag = vec4(gPlaced ? cellHueD(gCid) : vec3(0.9, 0.05, 0.05), 1.0);
}`;
