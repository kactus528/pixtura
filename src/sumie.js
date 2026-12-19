// Sumi-e (ink wash) grammar: an optional artistic mode for the Forest Walk, independent of the pixel-art grammar.
// It reuses everything the forest already builds: the same geometry, culling, tiers, foliage clusters, impostors and
// understory draws, and the same baked surface atlas (its values become ink density instead of palette colours).
// Only the fragment program, the sky and the present filter change, so pixel art stays exactly as it was.
// See SUMIE.md for the grammar.
import * as SH from './shaders.js';

const HEAD = SH.BF_DIRECT_FS.slice(0, SH.BF_DIRECT_FS.indexOf('\n', SH.BF_DIRECT_FS.indexOf('#define MAXB')) + 1);

// shared by the surfaces and the sky: paper, ink and a direction-anchored paper grain (identical in both eyes, fixed to
// the world's directions, so it neither swims with head rotation nor shows stereo disparity)
export const PAPER = `
const vec3 PAPER = vec3(0.925, 0.895, 0.835), INK = vec3(0.075, 0.07, 0.075), VERMILION = vec3(0.82, 0.24, 0.17);
uniform float uInkGrain; uniform float uInkMist; uniform float uInkDensity; uniform float uInkLod;
float ih(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float ih2(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(ih2(i), ih2(i + vec2(1, 0)), f.x), mix(ih2(i + vec2(0, 1)), ih2(i + vec2(1, 1)), f.x), f.y); }
float vn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(ih(i), ih(i + vec3(1, 0, 0)), f.x), mix(ih(i + vec3(0, 1, 0)), ih(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(ih(i + vec3(0, 0, 1)), ih(i + vec3(1, 0, 1)), f.x), mix(ih(i + vec3(0, 1, 1)), ih(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
// baked marks: a 256x256 tiling texture of four independent value noises (one bilinear read = four noises)
uniform sampler2D uInkNoise;
vec4 nz(vec2 p){ return texture(uInkNoise, p * (1.0 / 256.0)); }
// paper: a broad mottle plus fine fibres on the view direction (azimuth wraps in whole tiles, so there is no seam)
vec3 paperAt(vec3 d){
  float u = atan(d.z, d.x) * (1.0 / 6.2831853);
  float m = nz(vec2(u * 256.0, d.y * 40.0)).r, fib = nz(vec2(u * 2048.0, d.y * 140.0)).g;
  return PAPER * (1.0 - uInkGrain * (0.035 * m + 0.03 * fib));
}
`;

// the ink grammar per surface role, from the baked value (luminance) of the texel the pixel-art path would have shown
const INK = `
vec3 gNf = vec3(0.0, 1.0, 0.0);
float lumi(vec3 c){ return dot(c, vec3(0.3, 0.59, 0.11)); }
// brush edges: a smooth wobble of the surface coordinate, about one sprite texel, so square texel borders become
// ragged blot edges. Fixed to the surface (no swimming, both eyes agree), cheap (one value noise per axis).
vec2 inkWarpG(vec2 xz){ vec2 q = xz * 3.0; return (nz(q).ba - 0.5) * 0.22; } // ground: ~2 texels of the near layer
vec2 inkWarp(vec2 uv){
  float amp = KW < -5.5 ? vAtlas.z * 1.2 : KW < -3.5 ? vAtlas.z * 2.4 : KW < -1.5 ? 0.14 : KW < 0.0 ? (-vFace.w - 10.0) / 16.0 * 1.3 : 0.0;
  if (amp <= 0.0) return vec2(0.0);
  vec2 q = uv / (amp * 2.5) + vec2(vTint * 37.0, vSeed * 53.0);
  return (nz(q).rg - 0.5) * 2.0 * amp;
}
// ink amount (0 paper .. 1 black) to colour, with atmospheric dilution: ink fades into the paper with distance and
// mist settles low; mark detail (dry-brush gaps, blot variation) drops out with distance before the tone does
vec3 inkTone(vec3 col, float dist, float y){
  vec3 W = vW, V = normalize(uCam - W), Nf = gNf, d = -V;
  float L = lumi(col), a, near = exp(-dist / (9.0 * uInkLod)), ndl = dot(Nf, uSunDir);
  bool red = false;
  if (KW < -5.5) { // grass and plants: sparse tapered strokes. Half the tufts are left unpainted (decided per plant)
    if (ih(vec3(floor(vW.xz * 1.7), vTint * 91.0)) < 0.45) discard;
    float ch = max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b));
    red = ch > 0.3 && col.r > col.g * 1.6 && col.r > col.b * 1.4; // flowers: the one colour sumi-e allows, a vermilion accent
    a = red ? 0.85 : 0.35 + 0.55 * (1.0 - smoothstep(0.1, 0.5, L));
  } else if (KW < 0.0) { // foliage: ink blots in three deliberate tones; lit leaves fall back to a pale wash or bare paper
    float n = mix(0.5, nz(vUV * (KW < -1.5 ? 2.0 : 6.0) + vSeed * 7.0).a, near);
    float t = (1.0 - smoothstep(0.06, 0.42, L)) + (n - 0.5) * 0.45;
    // blots: a two-scale noise field on the card carves each mass into rounded clumps with paper between them; the
    // carving relaxes with distance, so far crowns simplify into whole silhouettes (and small holes never shimmer)
    float bs = KW < -1.5 && KW > -3.5 ? 0.8 : KW < -3.5 ? 0.35 : 0.2;
    vec2 bq = vUV / bs + vec2(vSeed * 19.0, vTint * 23.0);
    float bl = nz(bq).b * 0.65 + nz(bq * 2.7 + 5.1).g * 0.35;
    float carve = (0.44 + 0.22 * (1.0 - clamp(t, 0.0, 1.0))) * exp(-dist / (20.0 * uInkLod));
    if (bl < carve) discard;
    a = t > 0.68 ? 0.92 : t > 0.4 ? 0.56 : t > 0.2 ? 0.28 : 0.0;
    a *= 1.0 - 0.18 * smoothstep(carve, carve + 0.25, bl) * near; // blot centres a touch lighter than their rims (ink pools at the edge)
    if (a == 0.0) discard; // gaps in the mass are negative space, not missing detail
  } else if (vSlot == S_TERRAIN) { // ground: broad washes, detail accumulates only near the viewer and in shade
    float steep = 1.0 - smoothstep(0.55, 0.8, Nf.y);
    vec4 wz = nz(W.xz * 0.08); float wash = wz.r * 0.7 + nz(W.xz * 0.27).g * 0.3;
    a = 0.03 + 0.15 * wash + 0.2 * (1.0 - smoothstep(0.1, 0.32, L)) * mix(0.25, 1.0, near);
    if (steep > 0.0) { // exposed stone: angular facets (flat triangle normals, two tones) and a contour on the shadow side
      float face = ndl > 0.25 ? 0.12 : ndl > -0.1 ? 0.42 : 0.7;
      a = mix(a, face + 0.15 * nz(W.xz * 1.3 + W.y).b, steep);
    }
  } else { // bark and branches: dry brush along the growth direction (u = arc length, v = around the limb)
    float streak = nz(vec2(vUV.x * 2.2, vUV.y * 26.0) + vSeed * 13.0).a;
    a = 0.55 + 0.4 * (1.0 - smoothstep(0.1, 0.4, L));
    a *= 1.0 - 0.5 * smoothstep(0.0, 0.7, ndl); // the lit flank is a lighter, drier stroke
    a *= mix(1.0, streak > 0.6 ? 0.2 : streak > 0.45 ? 0.75 : 1.0, near); // dry-brush gaps, near only
    float rim = 1.0 - abs(dot(Nf, V)); a = max(a, smoothstep(0.62, 0.86, rim) * 0.95); // the contour of the limb
  }
  a = clamp(a * uInkDensity, 0.0, 1.0);
  // atmosphere: ink dilutes with distance; low ground mist takes the bases of distant things first
  float fade = exp(-max(dist - 4.0, 0.0) / (22.0 * uInkMist));
  float low = smoothstep(-1.2, 3.5, y - (uCam.y - 1.6));
  fade *= mix(mix(0.45, 1.0, low), 1.0, exp(-dist / 12.0));
  a *= fade;
  vec3 paper = paperAt(d);
  return mix(paper, red ? VERMILION : INK, red ? min(1.0, a * 1.1) : a);
}
`;

const MAIN_AT = SH.BF_DIRECT_FS.lastIndexOf('void main(){');
const rep = (s, a, b) => { if (!s.includes(a)) throw new Error('sumi-e: hook not found: ' + a.slice(0, 50)); return s.split(a).join(b); };
export const BF_INK_FS = (() => {
  let pre = SH.BF_DIRECT_FS.slice(0, MAIN_AT), main = SH.BF_DIRECT_FS.slice(MAIN_AT);
  pre = rep(pre, 'uniform int uLeafBrush;', 'uniform int uLeafBrush;' + PAPER + INK);
  main = rep(main, 'if (dot(Nf, uCam - W) < 0.0) Nf = -Nf;', 'if (dot(Nf, uCam - W) < 0.0) Nf = -Nf; gNf = Nf;');
  main = rep(main, 'vec2(dot(dP, vT), dot(dP, vB)) / vScale;', 'vec2(dot(dP, vT), dot(dP, vB)) / vScale; UVp += inkWarp(vUV);');
  main = rep(main, 'uLeafBrush == 1', 'uLeafBrush == 99'); // pixel-specific leaf marks: off (the warp gives the brush edge)
  main = rep(main, 'atmos(', 'inkTone(');
  main = rep(main, 'surfTexel(a, vSlot == S_TERRAIN ? a.Wc.xz * vec2(1.0, -1.0) : UVp)', 'surfTexel(a, vSlot == S_TERRAIN ? (a.Wc.xz + inkWarpG(a.Wc.xz)) * vec2(1.0, -1.0) : UVp)');
  return pre + main;
})();

// sky: paper, a pale mist band at the horizon, two ranges of distant mountains as graded washes that dissolve
// downward into the mist, and a vermilion sun. All on the view direction (at infinity: no disparity, no swimming).
export const INK_SKY_FS = HEAD + `
in vec2 vNdc; uniform mat4 uInvVP; uniform vec3 uCam; uniform vec3 uSunDir; out vec4 frag;
` + PAPER + `
// periodic 1-D value noise around the horizon (P cells per full turn, u = azimuth in turns): no seam
float vp(float u, float P, float sd){ float x = u * P, i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(ih2(vec2(mod(i, P), sd)), ih2(vec2(mod(i + 1.0, P), sd)), f); }
float ridge(float u, float s){ return vp(u, 19.0, s) * 0.55 + vp(u, 57.0, s + 1.0) * 0.3 + vp(u, 171.0, s + 2.0) * 0.15; }
void main(){
  vec4 w = uInvVP * vec4(vNdc, 1.0, 1.0); vec3 d = normalize(w.xyz / w.w - uCam);
  float az = atan(d.z, d.x) * (1.0 / 6.2831853), el = d.y; // azimuth in turns
  vec3 c = paperAt(d); float a = 0.0;
  // far range: high, pale; near range: lower, darker; each darkest at its ridge and dissolving downward
  float h1 = 0.06 + 0.13 * ridge(az, 3.1), h2 = 0.02 + 0.08 * ridge(fract(az + 0.27), 8.4);
  if (el < h1) a = max(a, 0.22 * smoothstep(h1 - 0.12, h1 - 0.005, el) * (0.8 + 0.2 * nz(vec2(az * 1536.0, el * 60.0)).r));
  if (el < h2) a = max(a, 0.42 * smoothstep(h2 - 0.09, h2 - 0.004, el) * (0.75 + 0.25 * nz(vec2(az * 2048.0, el * 70.0)).g));
  a *= uInkDensity * smoothstep(-0.03, 0.02, el + 0.01 * uInkMist); // into the mist below the horizon
  c = mix(c, INK, a);
  // the sun as a red seal-like disc with a soft, uneven edge
  vec3 sd = normalize(vec3(uSunDir.x, max(uSunDir.y, 0.12), uSunDir.z));
  float ang = acos(clamp(dot(d, sd), -1.0, 1.0)), edge = 0.085 + 0.006 * (vn2(vec2(atan(d.y - sd.y, dot(d - sd, vec3(sd.z, 0.0, -sd.x))) * 4.0, 1.0)) - 0.5);
  if (ang < edge + 0.01) c = mix(c, VERMILION * (0.94 + 0.08 * vn2(vec2(atan(d.z, d.x) * 90.0, d.y * 90.0))), 0.88 * smoothstep(edge + 0.01, edge - 0.004, ang));
  frag = vec4(c, 1.0);
}`;

// defaults for the ink controls (uniforms), and the settings the comparison uses
// the baked noise: 256 x 256 RGBA8, independent random values per channel; with linear filtering and repeat wrap,
// a read between texels is value noise (linear interpolation), the same on every GPU and in both eyes
export function inkNoiseTexture(gl) {
  const n = 256, px = new Uint8Array(n * n * 4); let x = 0x9e3779b9;
  for (let i = 0; i < px.length; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; px[i] = (x >>> 0) & 255; }
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  return t;
}
export const INK_DEFAULTS = { grain: 1.0, mist: 1.0, density: 1.0, lod: 1.0 };
export function inkUniforms(p, S, noise) {
  const k = S.ink || INK_DEFAULTS;
  if (noise) p.tex('uInkNoise', noise);
  return p.set('uInkGrain', k.grain ?? 1).set('uInkMist', k.mist ?? 1).set('uInkDensity', k.density ?? 1).set('uInkLod', k.lod ?? 1);
}
