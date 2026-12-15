// Tree Lab panel: botanical growth controls, artistic controls (palette, shadow colour, highlight,
// detail, abstraction), light direction and an orbit inspection camera. Nothing turns on its own:
// the camera only moves when the user drags / scrolls / uses the keys.
import { TREE_PARAMS, TREE_RANGES } from './botany.js';
import { LEAF_SPRITES } from './leaves.js';

export const TL = { ...TREE_PARAMS };
export const TL_ART = { palette: 'authored', shadowCol: 0.5, highlight: 0.6, detail: 0.7, abstraction: 0.5 };

const PALETTES = {
  authored: null,
  summer: { hue: 104, hi: 60, sh: 232, sat: 0.55 },
  late: { hue: 84, hi: 46, sh: 258, sat: 0.55 },
  autumn: { hue: 32, hi: 46, sh: 300, sat: 0.6 },
  dusk: { hue: 150, hi: 70, sh: 226, sat: 0.4 },
};
const AUTHORED = {
  oakTufts: ['#141022', '#1b2232', '#1f3a36', '#2b5734', '#4a782d', '#7c9f30', '#b6c944', '#efe8a0'],
  oakBark: ['#150d19', '#241529', '#372137', '#4b2f3a', '#654235', '#875c3c', '#ad7f4a', '#d4aa6a'],
};

// ---- colour helpers (HSL; hue in degrees)
function hex2rgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }
function rgb2hex(c) { return '#' + c.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join(''); }
function rgb2hsl([r, g, b]) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hsl2rgb([h, s, l]) {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)];
}
const lerpHue = (a, b, t) => { let d = ((b - a + 540) % 360) - 180; return (a + d * t + 360) % 360; };

// generated hue-shifted ramp: shadows lean to a cool hue, lights to a warm one, saturation peaks mid-ramp
function genRamp(p) {
  const out = [];
  for (let i = 0; i < 8; i++) {
    const t = i / 7, l = 0.07 + (p.lmax ?? 0.82) * Math.pow(t, 1.12);
    let h = p.hue;
    if (t < 0.5) h = lerpHue(p.sh, p.hue, Math.min(1, t / 0.5));
    if (t > 0.6) h = lerpHue(p.hue, p.hi, (t - 0.6) / 0.4 * 0.9);
    const s = p.sat * (0.55 + 0.6 * Math.sin(Math.PI * Math.min(t * 1.1, 1))) * (i === 7 ? 0.75 : 1);
    out.push(rgb2hex(hsl2rgb([h, Math.min(0.95, s), l])));
  }
  return out;
}
function genBark(p) { // bark keeps its own warm-brown identity but borrows the canopy's shadow hue
  return genRamp({ hue: 24, hi: 36, sh: (p.sh + 60) % 360, sat: 0.4, lmax: 0.62 });
}
// shadow coloration: 0.5 = as authored, >0.5 pushes the dark half toward the cool shadow hue, <0.5 neutralises it
function shadeShadows(pal, amt, shHue) {
  return pal.map((hx, i) => {
    if (i > 3) return hx;
    const k = 1 - i / 4.5; let [h, s, l] = rgb2hsl(hex2rgb(hx));
    if (amt >= 0.5) { const w = (amt - 0.5) * 2 * k; h = lerpHue(h, shHue, w * 0.65); s = Math.min(0.9, s + w * 0.25); }
    else s *= 1 - (0.5 - amt) * 2 * k * 0.9;
    return rgb2hex(hsl2rgb([h, s, l]));
  });
}

export function applyTreeArt(ml) {
  const pp = PALETTES[TL_ART.palette];
  const sh = pp ? pp.sh : 240;
  const leaf = pp ? genRamp(pp) : AUTHORED.oakTufts, bark = pp ? genBark(pp) : AUTHORED.oakBark;
  ml.lib.oakTufts.palette = shadeShadows(leaf, TL_ART.shadowCol, sh);
  ml.lib.oakBark.palette = shadeShadows(bark, TL_ART.shadowCol, (sh + 50) % 360);
  const ab = TL_ART.abstraction, P = ml.lib.oakTufts.params;
  P.edgeHi = TL_ART.highlight;
  P.detail = TL_ART.detail * (1 - 0.5 * ab) * 1.2;
  P.hiSparse = 0.3 + 0.7 * TL_ART.detail;
  P.relief = Math.max(0.05, 0.85 - 0.8 * ab);         // abstraction = light the mass, not every tuft
  P.toneVar = 0.85 * (1 - 0.65 * ab);
  ml.lib.oakCards.params.relief = Math.max(0.05, 0.9 - 0.8 * ab);
  const B = ml.lib.oakBark.params;
  B.edgeHi = TL_ART.highlight; B.toneVar = 0.7 * (1 - 0.6 * ab); B.crevice = 0.5 + 0.5 * TL_ART.detail;
}

const LABELS = {
  approach: 'Approach', seed: 'Generation seed',
  trunkHeight: 'Trunk height (m)', trunkRadius: 'Trunk radius (m)', lean: 'Trunk lean', flare: 'Root flare', roots: 'Surface roots',
  primaries: 'Primary limbs', levels: 'Branch levels', branchAngle: 'Branch angle', lengthRatio: 'Child length ratio',
  gnarl: 'Gnarl (twist)', droop: 'Droop', spread: 'Crown spread (m)',
  canopyDensity: 'Canopy density (gaps)', clusterSize: 'Foliage volume size (m)', silhouette: 'Silhouette complexity',
  leafDensity: 'Leaf clusters per volume (D)', leafSize: 'Leaf cluster size (m, D)',
};
const GROUPS = [
  ['Trunk', ['trunkHeight', 'trunkRadius', 'lean', 'flare', 'roots']],
  ['Branching', ['primaries', 'levels', 'branchAngle', 'lengthRatio', 'gnarl', 'droop', 'spread']],
  ['Foliage', ['canopyDensity', 'clusterSize', 'silhouette', 'leafDensity', 'leafSize']],
];

export function initTreeLab({ root, ml, S, rebuild, refresh, onApproach, resetView }) {
  const el = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstChild; };
  let timer = 0;
  const soon = () => { clearTimeout(timer); timer = setTimeout(rebuild, 220); };
  const artNow = () => { applyTreeArt(ml); refresh(); };
  root.append(el(`<p class="note">One mature tree on neutral ground. Drag to orbit, wheel to zoom, <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> still fly. Nothing rotates unless you drive it.</p>`));
  const ap = el(`<div class="ctl"><label for="tlAp">Approach</label><select id="tlAp">
    <option value="original">Original tree</option><option value="A">A · old grammar</option>
    <option value="B">B · leaf cards</option><option value="C">C · hybrid tufts</option><option value="D">D · leaf canopy (sprites)</option></select></div>`);
  root.append(ap);
  const apSel = ap.querySelector('select'); apSel.value = TL.approach;
  apSel.addEventListener('change', () => { TL.approach = apSel.value; onApproach && onApproach(); rebuild(); });
  const slider = (id, label, [mn, mx, st], get, set) => {
    const d = el(`<div class="ctl"><label for="${id}">${label}</label><output></output><input id="${id}" type="range" min="${mn}" max="${mx}" step="${st}"></div>`);
    const inp = d.querySelector('input'), out = d.querySelector('output');
    inp.value = get(); out.textContent = (+get()).toFixed(st < 1 ? 2 : 0);
    inp.addEventListener('input', () => { set(+inp.value); out.textContent = (+inp.value).toFixed(st < 1 ? 2 : 0); });
    root.append(d);
    return { set: (v) => { inp.value = v; out.textContent = (+v).toFixed(st < 1 ? 2 : 0); } };
  };
  const seedS = slider('tl_seed', LABELS.seed, TREE_RANGES.seed, () => TL.seed, (v) => { TL.seed = v; soon(); });
  const rnd = el(`<div class="btns"><button id="tlRnd">New seed</button><button id="tlView">Reset view</button><button id="tlDef">Defaults</button></div>`);
  root.append(rnd);
  rnd.querySelector('#tlRnd').addEventListener('click', () => { TL.seed = 1 + Math.floor(Math.random() * 98); seedS.set(TL.seed); rebuild(); });
  rnd.querySelector('#tlView').addEventListener('click', () => resetView());
  const ctrls = {};
  for (const [g, keys] of GROUPS) {
    root.append(el(`<h3>${g}</h3>`));
    for (const k of keys) ctrls[k] = slider('tl_' + k, LABELS[k], TREE_RANGES[k], () => TL[k], (v) => { TL[k] = v; soon(); });
  }
  // the authored leaf-cluster atlas used by approach D (roles shown in the default palette)
  root.append(el(`<h3>Leaf sprites (D)</h3>`));
  const cv = el(`<canvas width="288" height="18" style="width:100%;image-rendering:pixelated;border-radius:4px"></canvas>`); root.append(cv);
  { const cx = cv.getContext('2d'), col = { '.': '#1d1a25', '#': '#1f3a36', 'o': '#4a782d', '+': '#b6c944' };
    LEAF_SPRITES.forEach((sp, i) => sp.rows.forEach((row, y) => [...row].forEach((ch, x) => { cx.fillStyle = col[ch]; cx.fillRect(i * 18 + 1 + x, 1 + y, 1, 1); }))); }
  root.append(el(`<p class="note">Authored at 16 px; 8, 4 and 2 px versions are derived by rule and chosen per screen-pixel size. Edit them as text in <code>src/leaves.js</code>.</p>`));
  root.append(el(`<h3>Artistic grammar</h3>`));
  const pal = el(`<div class="ctl"><label for="tlPal">Palette</label><select id="tlPal"><option value="authored">Authored oak (default)</option>
    <option value="summer">Generated · summer</option><option value="late">Generated · late summer</option><option value="autumn">Generated · autumn</option><option value="dusk">Generated · cool dusk</option></select></div>`);
  root.append(pal);
  const palSel = pal.querySelector('select'); palSel.value = TL_ART.palette;
  palSel.addEventListener('change', () => { TL_ART.palette = palSel.value; artNow(); });
  const art = {
    shadowCol: slider('tl_sc', 'Shadow coloration', [0, 1, 0.01], () => TL_ART.shadowCol, (v) => { TL_ART.shadowCol = v; artNow(); }),
    highlight: slider('tl_hi', 'Highlight intensity', [0, 1, 0.01], () => TL_ART.highlight, (v) => { TL_ART.highlight = v; artNow(); }),
    detail: slider('tl_dt', 'Artistic detail', [0, 1, 0.01], () => TL_ART.detail, (v) => { TL_ART.detail = v; artNow(); }),
    abstraction: slider('tl_ab', 'Abstraction (mass vs cluster)', [0, 1, 0.01], () => TL_ART.abstraction, (v) => { TL_ART.abstraction = v; artNow(); }),
  };
  root.append(el(`<h3>Light</h3>`));
  slider('tl_az', 'Sun azimuth (°)', [-180, 180, 1], () => (S.sunAz || 0) * 180 / Math.PI, (v) => { S.sunAz = v * Math.PI / 180; });
  root.append(el(`<p class="note">Time of day, overcast and mist are on the Render tab. Approach A and the original use the existing <code>oak</code>/<code>bark</code> materials; B and C use <code>oakCards</code>/<code>oakTufts</code> and <code>oakBark</code>, all editable on the Materials tab.</p>`));
  const info = el(`<p class="note" id="tlInfo"></p>`); root.append(info);
  rnd.querySelector('#tlDef').addEventListener('click', () => {
    Object.assign(TL, TREE_PARAMS, { approach: TL.approach }); seedS.set(TL.seed);
    for (const k of Object.keys(ctrls)) ctrls[k].set(TL[k]);
    Object.assign(TL_ART, { palette: 'authored', shadowCol: 0.5, highlight: 0.6, detail: 0.7, abstraction: 0.5 });
    palSel.value = 'authored'; for (const k of Object.keys(art)) art[k].set(TL_ART[k]);
    applyTreeArt(ml); rebuild();
  });
  applyTreeArt(ml);
  return { setInfo: (t) => { info.textContent = t; }, setApproach: (a) => { TL.approach = a; apSel.value = a; } };
}
