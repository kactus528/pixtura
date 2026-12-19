import { buildScene, PLATEAU, SLOT } from './scene.js';
import { buildSpireScene } from './spire.js';
import { buildTreeScene } from './botany.js';
import { initTreeLab, TL } from './treelab.js';
import { buildBattlefieldScene, battlefieldSteps, BF } from './battlefield.js';
import { Loader, runAsync } from './loading.js';
import { initBattlefieldLab, BF_OPTS } from './bflab.js';
import { initUnderstoryLab } from './uglab.js';
import { Perf, perfLines, HudText, hudLines } from './perf.js';
import { QuestTest } from './questtest.js';
import { QuestAdapt } from './questadapt.js';
import { StageTest } from './stagetest.js';
import { AdaptiveRes, RES_DEFAULTS } from './adaptive.js';
import { MaterialLibrary, timeOfDay } from './materials.js';
import { Renderer } from './renderer.js';
import { m4 } from './math.js';
import { initEditor } from './editor.js';
import { initBench } from './bench.js';
import { DEFAULT_BRUSHES, importBrushPNG, packBrushes } from './brushes.js';
import { Atmosphere } from './sound/engine.js';
import { initSoundLab } from './soundlab.js';
import { AtmoCheck } from './atmocheck.js';
import { buildTerrainScene, terrainSteps, initTerrainLab } from './terrain/lab.js';
import { makeBuilder } from './terrain/builder.js';
import { ravineScene } from './ravine.js';
import { initZombieLab } from './zombie/lab.js';
import { SettingsFinder, loadProfile, saveProfile, KINDS } from './finder.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const status = $('status');

const S = {
  mode: 4, arch: 'deferred', pixelHeight: 200, palSize: 8, levels: 4, cluster: 1, outline: 0.7, detail: 1,
  dither: 1, hour: 15.5, overcast: 0, hazeBase: 0.4, snow: 0, wind: 0.6, atmos: 1, fixedL: -99, debug: 0, strokes: true, posterize: true,
  time: 0, fireBoost: 0.4, stages: 127, harmony: 0.5,
  resMode: 'A', artRows: 270, geomRows: 0, strokeScale: 1, hybridExact: false,
  style: new URLSearchParams(location.search).get('style') === 'sumie' ? 'sumie' : 'pixel', inkUpscale: 'sharp', inkFoliage: new URLSearchParams(location.search).get('inkFoliage') === 'cards' ? 'cards' : 'blots', // artistic grammar (sumie.js); upscale: sharp | soft | nearest
  align: 0, alignSS: 3, deroll: false, gravWorld: true, cellAnchor: 0.5, alignSil: false, badgeUntil: 0,
  cache: false, cacheDim: 1024, cacheScene: 0, meter: false, fps: 0,
  speed: 5, locomotion: true, snapTurn: true, snapAngle: 30, fly: true,
  population: 50, bfOpt: { ...BF_OPTS }, hud: true, // Battlefield Lab
  // understory (Forest Walk): ecological controls (regenerate the placement) and drawing controls (per frame)
  ug: { density: 1, clustering: 0.65, moisture: 0, canopy: 1, sizeVar: 1, diversity: 0.5, seed: 1, wind: 1, detail: 1, lod: 1, layers: { grass: true, fern: true, herb: true, moss: true, litter: true } },
};
const CASTLE_PRESETS = {
  gate: { pos: [6.5, 4.2, 33], yaw: 0.17, pitch: -0.04 },
  yard: { pos: [-6, 3.4, 4.5], yaw: -0.75, pitch: 0.12 },
  wall: { pos: [-12.6, 9.3, -6], yaw: -2.4, pitch: -0.18 },
  roof: { pos: [27, 24, -27], yaw: 2.36, pitch: -0.5 },
  moat: { pos: [-9, 1.2, 22.5], yaw: -1.35, pitch: 0.05 },
};
const SCENES = {
  castle: { build: buildScene, title: 'Castle', labels: { gate: 'Gate approach', yard: 'Courtyard', wall: 'Wall walk', roof: 'Above the tower', moat: 'Moat level' } },
  tree: { build: () => buildTreeScene(TL), title: 'Tree Lab', labels: { front: 'Front', side: 'Side light', under: 'Under the crown', high: 'From above' } },
  spire: { build: buildSpireScene, title: 'Spire', labels: { vista: 'Valley vista', gate: 'Carved gateway', stair: 'Winding stair', rampart: 'Rampart over the drop', valley: 'In the mist' } },
  battlefield: { build: () => buildBattlefieldScene({ population: S.population }), steps: () => battlefieldSteps({ population: S.population }), title: 'Battlefield', labels: { edge: 'Clearing edge', path: 'Dirt path', forest: 'In the woods', tactical: 'Elevated overview' } },
  forest: { build: () => buildBattlefieldScene({ layout: 'forest', population: S.population }), steps: () => battlefieldSteps({ layout: 'forest', population: S.population }), title: 'Forest Walk', labels: { trail: 'On the trail', dense: 'Dense woods', canopy: 'Under the canopy', glade: 'Small glade' } },
  // Battlefield Lab biomes (conifer study): the Forest Walk terrain and trail with a biome's species, stand and understory
  biome: { build: () => buildBattlefieldScene({ layout: 'forest', biome: S.biome, population: S.population }), steps: () => battlefieldSteps({ layout: 'forest', biome: S.biome, population: S.population }), title: 'the biome forest', labels: { trail: 'On the trail', dense: 'Dense woods', canopy: 'Under the canopy', glade: 'Small glade' } },
  // Zombie Lab: the Forest Walk map (its own density, 350 trees by default), played on foot
  zombie: { build: () => buildBattlefieldScene({ layout: 'forest', population: 500 }), steps: () => battlefieldSteps({ layout: 'forest', population: 500 }), title: 'Zombie Lab', labels: { trail: 'On the trail', dense: 'Dense woods', canopy: 'Under the canopy', glade: 'Small glade' } },
  // Terrain Lab: the volumetric terrain prototype (caves, arch, tunnels as real geometry), see TERRAIN.md
  village: { build: () => buildBattlefieldScene({ layout: 'village', population: 350 }), steps: () => battlefieldSteps({ layout: 'village', population: 350 }), title: 'Arcade: the Abandoned Village', labels: { start: 'Road above the village', street: 'Village street', court: 'Courtyard', over: 'Above the village' } },
  woods: { build: () => buildBattlefieldScene({ layout: 'woods', population: 500 }), steps: () => battlefieldSteps({ layout: 'woods', population: 500 }), title: 'Arcade: the Deep Woods', labels: { start: 'The way down', valley: 'Valley floor', clearing: 'The clearing', climb: 'The climb', overlook: 'The overlook' } },
  ravine: { build: () => buildTerrainScene(ravineScene()), steps: () => terrainSteps(ravineScene()), title: 'Arcade: the Ravine', labels: { start: 'Head of the ravine', descent: 'The descent', slot: 'The slot', basin: 'The basin', mouth: 'The cave mouth', over: 'Above the ravine' } },
  terrain: { build: () => buildTerrainScene(), steps: () => terrainSteps(), title: 'Terrain Lab', labels: { start: 'Clearing', arch: 'Natural arch', mouth: 'Cave mouth', chamber: 'Cave chamber', tunnel: 'Tunnel', over: 'Overview' } },
};
S.biome = S.biome || { preset: new URLSearchParams(location.search).get('biome') || 'dense' };
const PRESETS = { ...CASTLE_PRESETS };
const initialScene = ({ spire: 'spire', tree: 'tree', battlefield: 'battlefield', forest: 'forest', biome: 'biome', zombie: 'zombie', terrain: 'terrain', village: 'village', woods: 'woods', ravine: 'ravine' })[new URLSearchParams(location.search).get('scene')] || 'castle';
const cam = { pos: [...PRESETS.gate.pos], yaw: PRESETS.gate.yaw, pitch: PRESETS.gate.pitch };
// atmospheric sound (experiment, off by default): created now, but it holds no audio context until switched on
const atmo = new Atmosphere(); let soundLab = null, atmoTestPaused = false, atmoCheckWasOff = false;
let zl = null; // Zombie Lab (src/zombie/lab.js), created with the panels below
let tl = null; // Terrain Lab (src/terrain/lab.js)
let builder = null; // the Terrain Lab's builder in the headset (src/terrain/builder.js)

let gl, R, ml, scene;
try {
  gl = canvas.getContext('webgl2', { antialias: false, depth: true, xrCompatible: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL2 is not available in this browser.');
  status.textContent = 'Building scene geometry…';
  scene = buildScene();
  ml = new MaterialLibrary();
  status.textContent = 'Compiling shaders…';
  R = new Renderer(gl, scene, ml);
  R.setMaterials(todNow(), S.stages & 4 ? S.harmony : 0);
  status.hidden = true;
} catch (e) {
  status.textContent = 'Could not start the renderer: ' + e.message;
  status.classList.add('err');
  console.error(e);
  throw e;
}

// ---------------- UI bindings
function todNow() {
  const t = timeOfDay(S.hour, { art: !!(S.stages & 32), overcast: S.overcast });
  if (S.sunAz) { const [x, y, z] = t.sunDir, c = Math.cos(S.sunAz), s = Math.sin(S.sunAz); t.sunDir = [x * c - z * s, y, x * s + z * c]; } // Tree Lab light azimuth
  return t;
}
let matKey = '';
function refreshMaterials() { matKey = materialKey(); R.setMaterials(todNow(), S.stages & 4 ? S.harmony : 0); }
// anything that changes the packed palettes (time, weather, harmony, artistic-lighting stage) re-packs once
function materialKey() { return `${S.hour}|${S.overcast}|${S.harmony}|${S.stages & 36}|${S.sunAz || 0}`; }
const sliders = [
  ['pixelHeight', 'px', (v) => `${v} rows`], ['palSize', 'pal', (v) => `${v} colours`], ['levels', 'lev', (v) => `${v} bands`],
  ['cluster', 'clu', (v) => `${(+v).toFixed(2)}×`], ['outline', 'out', (v) => (+v).toFixed(2)], ['detail', 'det', (v) => `${(+v).toFixed(2)}×`],
  ['dither', 'dit', (v) => (+v).toFixed(2)], ['hour', 'hour', (v) => { const h = Math.floor(v), mm = Math.round((v - h) * 60); return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; }],
  ['snow', 'snow', (v) => (v > 0.85 ? `${(+v).toFixed(2)} (frozen)` : (+v).toFixed(2))], ['wind', 'wind', (v) => (+v).toFixed(2)],
  ['speed', 'spd', (v) => `${v} m/s`], ['harmony', 'harm', (v) => (+v).toFixed(2)], ['atmos', 'atm', (v) => (+v).toFixed(2)],
  ['overcast', 'ovc', (v) => (+v).toFixed(2)], ['hazeBase', 'hzb', (v) => (+v).toFixed(1)],
  ['artRows', 'artR', (v) => `${v} rows`], ['geomRows', 'geoR', (v) => (+v > 0 ? `${v} rows` : '= internal rows')], ['strokeScale', 'strS', (v) => `${v}×`],
  ['alignSS', 'alSS', (v) => `${v}× art rows`], ['cellAnchor', 'cAnc', (v) => (+v > 0 ? `${(+v).toFixed(2)} m` : 'off (head)')],
];
for (const [key, id, fmt] of sliders) {
  const el = $(id), out = $(id + 'V');
  el.value = S[key];
  const upd = () => {
    S[key] = parseFloat(el.value); out.textContent = fmt(el.value);
    if (key === 'hour' || key === 'harmony') refreshMaterials();
  };
  el.addEventListener('input', upd); upd();
}
const checks = [['cache', 'cacheOn'], ['meter', 'meterOn'], ['gravWorld', 'gravW'], ['alignSil', 'alSil'], ['deroll', 'derollOn'], ['hybridExact', 'hybX'], ['strokes', 'strokes'], ['posterize', 'post'], ['locomotion', 'loco'], ['snapTurn', 'snapT'], ['fly', 'flyV']];
for (const [key, id] of checks) { const el = $(id); el.checked = S[key]; el.addEventListener('change', () => { S[key] = el.checked; }); }
$('lodSel').addEventListener('change', (e) => { S.fixedL = parseInt(e.target.value, 10); });
for (const [bit, id] of [[1, 'stStruct'], [2, 'stHier'], [4, 'stComp'], [8, 'stSculpt'], [16, 'stBrush'], [32, 'stLight'], [64, 'stAbs']]) {
  const el = $(id); el.checked = !!(S.stages & bit);
  el.addEventListener('change', () => { S.stages = el.checked ? S.stages | bit : S.stages & ~bit; if (bit === 4) refreshMaterials(); });
}
$('dbg').addEventListener('change', (e) => { S.debug = parseInt(e.target.value, 10); });
$('styleSel').value = S.style;
$('inkUp').value = S.inkUpscale;
$('inkFol').value = S.inkFoliage;
$('inkFol').addEventListener('change', (e) => { S.inkFoliage = e.target.value; });
$('inkUp').addEventListener('change', (e) => { S.inkUpscale = e.target.value; });
$('styleSel').addEventListener('change', (e) => { S.style = e.target.value; if (S.style === 'sumie') { setMode(4); setArch('direct'); } });
const ALIGN_N = 5;
function setAlign(a) { S.align = ((a % ALIGN_N) + ALIGN_N) % ALIGN_N; $('alignSel').value = String(S.align); S.badgeUntil = performance.now() + 1600; }
$('alignSel').value = String(S.align);
$('alignSel').addEventListener('change', (e) => setAlign(parseInt(e.target.value, 10)));
function setArtRows(v) { S.artRows = Math.max(120, Math.min(540, v)); $('artR').value = S.artRows; $('artRV').textContent = `${S.artRows} rows`; S.badgeUntil = performance.now() + 1600; }
$('resMode').value = S.resMode;
$('resMode').addEventListener('change', (e) => { S.resMode = e.target.value; });
$('snapA').addEventListener('change', (e) => { S.snapAngle = parseInt(e.target.value, 10); });
function setMode(m) {
  S.mode = m;
  document.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.mode === m)));
  $('archRow').hidden = m < 3;
}
document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(+b.dataset.mode)));
document.querySelectorAll('[name=arch]').forEach((r) => r.addEventListener('change', () => { S.arch = r.value; }));
function goPreset(k) { const p = PRESETS[k]; if (!p) return; cam.pos = [...p.pos]; cam.yaw = p.yaw; cam.pitch = p.pitch; }
function buildPresetButtons(name) {
  const box = $('presetBox'); box.innerHTML = '';
  for (const [k, label] of Object.entries(SCENES[name].labels)) {
    const bt = document.createElement('button'); bt.type = 'button'; bt.dataset.preset = k; bt.textContent = label;
    bt.addEventListener('click', () => goPreset(k)); box.appendChild(bt);
  }
}
// Scene switching: geometry, environment maps and emphasis swap in place; the scene may bind library
// materials to slots (its architectural style) without touching the user's saved bindings.
let baseSlots = null;
function setSlider(id, v) { const el = $(id); if (el) { el.value = v; el.dispatchEvent(new Event('input')); } }
function switchScene(name) { applyScene(name, name === 'castle' && scene && scene.name === 'castle' ? scene : SCENES[name].build()); }
function applyScene(name, built) {
  if (zl) zl.leave(); // the Zombie Lab puts back the render settings it changed
  if (tl) tl.leave(); if (builder) builder.setOn(false); // the brush marker is an actor: it must not follow you out
  const stage = (b) => b.stage === 'ravine' || b.layout === 'village' || b.layout === 'woods', carrySound = atmo.on && scene && scene.bf && stage(scene.bf) && built.bf && stage(built.bf); // one Arcade Campaign stage to the next: the sound goes on
  const ctx = carrySound ? atmo.handOff() : null;
  if (atmo.on) { atmo.disable(); if (soundLab) soundLab.setOn(false); } // the sound is baked for one forest: switched off with the scene
  S.cacheScene++;
  scene = built;
  R.setScene(scene);
  if (!baseSlots) baseSlots = { ...ml.slots };
  ml.slots = { ...baseSlots };
  for (const [k, id] of Object.entries(scene.slots || {})) ml.slots[SLOT[k]] = id;
  editorApi && editorApi.refreshSlots && editorApi.refreshSlots();
  for (const k of Object.keys(PRESETS)) delete PRESETS[k];
  Object.assign(PRESETS, scene.presets || CASTLE_PRESETS);
  buildPresetButtons(name);
  goPreset(Object.keys(SCENES[name].labels)[0]);
  setSlider('hzb', scene.hazeBase ?? 0.4); setSlider('hour', scene.hour ?? 15.5);
  if (scene.player) { player.pos = [...scene.player.pos]; player.yaw = scene.player.yaw; } else { player.pos = [0, PLATEAU - 0.1, 21.5]; player.yaw = 0; }
  $('sceneSel').value = name;
  document.querySelectorAll('.scenes [data-scene]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scene === name)));
  if (name !== 'tree') S.sunAz = 0;
  if (scene.bf) { setArch('direct'); S.population = scene.bf.population; bfLab && bfLab.setPopulations(scene.bf.populations, S.population); }
  if (name === 'battlefield') setArch('direct'); // the experiment's subject; every other mode still works here
  if (name === 'terrain' || name === 'ravine') setArch('deferred'); // a mesh scene: the geometry-driven deferred path (no surface atlas)
  if (name === 'forest' || name === 'biome' || name === 'zombie' || name === 'village' || name === 'woods' || name === 'ravine') setAlign(1); // Forest Walk opens on its subject: gravity cells, world-space texels, anchored cell rays
  refreshMaterials();
  standInfo();
  syncFinder(); // the settings finder's result for this map type (forest or terrain)
  if ((name === 'zombie' || name === 'village' || name === 'woods' || name === 'ravine') && zl) zl.enter();
  if (ctx) atmo.enable(scene, R, S, ctx).then((ok) => { if (ok) { if (soundLab) soundLab.setOn(true); if (zl) { zl.perfApply(); zl.setSoundButton(true); } } });
  if (name === 'terrain' && tl) tl.enter();
}
function setArch(a) { S.arch = a; const r = document.querySelector(`[name=arch][value=${a}]`); if (r) r.checked = true; }
// ---------------- loading with a progress bar (page and headset): the build runs in slices between frames, then the
// first frames (shaders, plants) and any surface bake are followed until the scene is ready. switchScene stays synchronous.
const loader = new Loader(document.querySelector('main'));
let loading = null, settle = null, frameWait = [];
function nextFrame() { return new Promise((res) => { frameWait.push(res); setTimeout(res, 150); }); } // a frame, or 150 ms if none is drawn (paused, hidden tab)
function frameDone() {
  R.hudForce = (loader.active || !!(zl && zl.active && zl.gameHud()) || !!(tl && tl.active && !(zl && zl.active) && builder && builder.board(performance.now()))) && !!xrSession; // the headset panel shows the progress (the page has its own), and the campaign's health, ammunition and messages
  if (frameWait.length) { const w = frameWait; frameWait = []; w.forEach((f) => f()); }
  if (!settle) return;
  settle.frames++; const b = lastInfo && lastInfo.bake;
  if (b && b.total && b.done < b.total) { loader.set(`Painting trees and ground (${b.done} of ${b.total})`, 0.72 + 0.28 * b.done / b.total); return; }
  if (settle.frames >= 3) { const r = settle.res; settle = null; loader.set('Ready', 1); loader.done(); r(); }
}
function loadScene(name, after) {
  if (loading) return loading;
  if (name === 'castle' && scene && scene.name === 'castle') { switchScene(name); if (after) after(); return Promise.resolve(); }
  const def = SCENES[name]; loader.start(def.title || name);
  loading = (async () => {
    try {
      await nextFrame(); await nextFrame(); // the panel is on screen before the work starts
      let built;
      if (def.steps) built = await runAsync(def.steps(), (v) => loader.set(v && v.stage, 0.66 * ((v && v.p) || 0)), nextFrame);
      else { loader.set('Building', 0.3); await nextFrame(); built = def.build(); }
      loader.set('Sending it to the graphics card', 0.67); await nextFrame();
      applyScene(name, built);
      loader.set('Compiling shaders and baking light (the picture may pause here)', 0.7);
      await new Promise((res) => { settle = { frames: 0, res }; });
      if (after) after();
    } catch (e) { loader.done(); settle = null; alertBox('Loading failed: ' + e.message); console.error(e); if (zl && zl.state && zl.state.camp) saveForClaude(`Arcade: loading ${name} failed${xrSession ? ' (in VR)' : ''}: ${e && e.stack || e}`.slice(0, 4000), 'arcade'); }
    finally { loading = null; }
  })();
  return loading;
}
// Tree Lab: regenerate the tree in place (camera stays where the user put it)
function applySceneSlots() {
  ml.slots = { ...baseSlots };
  for (const [k, id] of Object.entries(scene.slots || {})) ml.slots[SLOT[k]] = id;
  editorApi && editorApi.refreshSlots && editorApi.refreshSlots();
}
function rebuildTree() {
  if (!scene || scene.name !== 'tree') { switchScene('tree'); return; }
  scene = SCENES.tree.build(); R.setScene(scene); S.cacheScene++; applySceneSlots(); refreshMaterials();
  treeLab && treeLab.setInfo(treeInfo());
}
const treeInfo = () => { const i = scene.info || {}; return `${tris().toLocaleString()} triangles in scene · ${i.branches ?? '—'} branches · ${i.clumps ?? '—'} clumps · ${i.tufts ?? '—'} foliage volumes${i.leafCards ? ` · ${i.leafCards.toLocaleString()} instanced leaf clusters` : ''}`; };
// orbit inspection camera (drag rotates about the crown, wheel zooms); only active in the Tree Lab
function orbitFromCam() {
  const t = scene.orbit.target, d = [cam.pos[0] - t[0], cam.pos[1] - t[1], cam.pos[2] - t[2]];
  const r = Math.hypot(...d) || 1; return { az: Math.atan2(d[0], d[2]), el: Math.asin(Math.max(-1, Math.min(1, d[1] / r))), r };
}
function orbitApply(o) {
  const t = scene.orbit.target;
  cam.pos = [t[0] + o.r * Math.sin(o.az) * Math.cos(o.el), t[1] + o.r * Math.sin(o.el), t[2] + o.r * Math.cos(o.az) * Math.cos(o.el)];
  cam.yaw = o.az; cam.pitch = -o.el;
}
function resetTreeView() { orbitApply({ az: 0.35, el: 0.1, r: 11.5 }); }
$('sceneSel').addEventListener('change', (e) => { const v = e.target.value; if (loading) { e.target.value = scene.name; return; } loadScene(v); });
document.querySelectorAll('.scenes [data-scene]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scene === initialScene)));
document.querySelectorAll('.scenes [data-scene]').forEach((b) => b.addEventListener('click', () => { const sel = $('sceneSel'); if (sel.value === b.dataset.scene) return; sel.value = b.dataset.scene; sel.dispatchEvent(new Event('change')); }));
buildPresetButtons('castle');
document.querySelectorAll('[role=tab]').forEach((t) => t.addEventListener('click', () => {
  document.querySelectorAll('[role=tab]').forEach((x) => x.setAttribute('aria-selected', String(x === t)));
  document.querySelectorAll('[role=tabpanel]').forEach((p) => { p.hidden = p.id !== t.getAttribute('aria-controls'); });
}));
$('panelToggle').addEventListener('click', () => document.body.classList.toggle('collapsed'));
setMode(S.mode);

// ---------------- desktop / touch navigation (user-driven only; nothing moves or turns on its own)
const keys = new Set();
const typing = () => { const a = document.activeElement; return a && (a.tagName === 'INPUT' && a.type !== 'range' && a.type !== 'checkbox' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT'); };
addEventListener('keydown', (e) => {
  if (typing()) return;
  if (e.key === 'p' || e.key === 'P') { setPaused(!simPaused); return; }
  if (['1', '2', '3', '4'].includes(e.key)) setMode(+e.key);
  else if (e.key === 'g' || e.key === 'G') setAlign(S.align + (e.shiftKey ? -1 : 1));
  else if (e.key === 'f' || e.key === 'F') { S.arch = S.arch === 'deferred' ? 'forward' : 'deferred'; document.querySelector(`[name=arch][value=${S.arch}]`).checked = true; }
  keys.add(e.code);
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
let drag = null; const touches = new Map();
canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); drag = true; });
canvas.addEventListener('pointerup', (e) => { touches.delete(e.pointerId); if (!touches.size) drag = null; });
canvas.addEventListener('pointercancel', (e) => { touches.delete(e.pointerId); if (!touches.size) drag = null; });
const touchMove = { f: 0, s: 0 };
canvas.addEventListener('pointermove', (e) => {
  const t = touches.get(e.pointerId); if (!t || !drag) return;
  const dx = e.clientX - t.x, dy = e.clientY - t.y; t.x = e.clientX; t.y = e.clientY;
  if (touches.size >= 2) { touchMove.f -= dy * 0.04; touchMove.s += dx * 0.04; return; }
  if (scene && scene.orbit) { // Tree Lab: orbit about the crown
    const o = orbitFromCam(); o.az -= dx * 0.006; o.el = Math.max(-0.35, Math.min(1.35, o.el + dy * 0.006)); orbitApply(o); return;
  }
  cam.yaw -= dx * 0.0045; cam.pitch = Math.max(-1.45, Math.min(1.45, cam.pitch - dy * 0.0045));
});
canvas.addEventListener('wheel', (e) => {
  if (!scene || !scene.orbit) return;
  e.preventDefault(); const o = orbitFromCam(); o.r = Math.max(2.5, Math.min(45, o.r * Math.exp(e.deltaY * 0.0012))); orbitApply(o);
}, { passive: false });

function stepDesktop(dt) {
  const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) + touchMove.f;
  const s = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) + touchMove.s;
  const u = (keys.has('KeyE') || keys.has('Space') ? 1 : 0) - (keys.has('KeyQ') || keys.has('KeyC') ? 1 : 0);
  touchMove.f = 0; touchMove.s = 0;
  const sp = S.speed * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3 : 1) * dt;
  const fw = [-Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), -Math.cos(cam.yaw) * Math.cos(cam.pitch)];
  const rt = [Math.cos(cam.yaw), 0, -Math.sin(cam.yaw)];
  for (let i = 0; i < 3; i++) cam.pos[i] += (fw[i] * f + rt[i] * s) * sp;
  cam.pos[1] += u * sp;
}

export function desktopViews(w, h, c = cam) {
  const world = m4.fromYawPitch(c.pos, c.yaw, c.pitch);
  return [{ proj: m4.perspective(1.05, w / h, 0.08, 400), view: m4.invert(world), cam: [...c.pos], vp: [0, 0, w, h] }];
}

// ---------------- stats
let bfLab = null; // Battlefield Lab panel, created below
let fps = 0, cpuMs = 0, last = performance.now(), statT = 0, lastInfo = { w: 0, h: 0, gbytes: 0 };
const perf = new Perf(720), perfVR = new Perf(120); // ~10 s at 72 Hz: frame interval, CPU submit and GPU time per displayed frame; VR kept apart
let vrSummary = null; // the last VR session's figures, shown on the panel after leaving VR
let hud = null; // in-headset text panel (meter on + S.hud)
function perfFrame(intervalMs, cpu, now, vr) {
  (vr ? perfVR : perf).frame(intervalMs, cpu, R.gpuLast ? R.gpuLast.total : NaN);
  const game = vr && !loader.active && !(S.meter && S.hud) ? (zl && zl.active ? zl.gameHud() : tl && tl.active && builder ? builder.board(now) : null) : null; // the campaign's panel (off by default), the builder's board (build mode only)
  if (vr && ((S.meter && S.hud) || loader.active || game)) { hud = hud || new HudText(gl); R.hudTex = hud.tex; if ((loader.active || game) && now - hud.at >= 250) hud.at = now - 500; hud.update(loader.active ? loader.lines() : game || vrHud(), now); } // loading: 4 updates a second
}
function vrHud() { // in-headset overlay lines
  if (qt && !qt.closed && (qt.active || qt.done || qtStart)) return qt.active || qt.done ? qt.lines(performance.now()) : [qt.mode === 'finder' ? 'H SETTINGS FINDER · preparing the stage…' : qt.mode === 'stage' ? 'H STAGE TEST · preparing the stage…' : 'H QUEST TEST · preparing the forest…', 'H stand still, look straight ahead', qt.mode === 'long' ? 'H 8 minutes once it starts' : qt.mode === 'adaptive' || qt.mode === 'stage' ? 'H about 3 minutes once it starts' : qt.mode === 'ablate' ? 'H about 4 minutes once it starts' : qt.mode === 'fixes' ? 'H about 2.5 minutes once it starts' : qt.mode === 'vis' ? 'H about 2 minutes once it starts' : 'H about 2.5 minutes once it starts'];
  const P = R.gpuPassMs || {}, layer = xrSession && xrSession.renderState && xrSession.renderState.baseLayer, sw = SW.layer ? (S.sw ? (R.swOk ? 'SPACEWARP vectors on' : 'SPACEWARP: ' + SW.why) : 'SPACEWARP vectors off (r. trigger)') : SW.want ? 'no spacewarp: ' + SW.why : '';
  return (zl && zl.active ? zl.hudLines() : tl && tl.active ? tl.hudLines() : []).concat(atmoHud(hudLines(perfVR.stats(), { dc: R.dc, tris: Math.round(R.tris), trees: scene.bf ? R.bfStats : null, ug: scene.bf ? R.ugStats : null,
    pass: Object.entries(P).filter(([, v]) => v > 0.05).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' ').slice(0, 44),
    res: adaptLines(), internal: `${lastInfo.w}x${lastInfo.h}`, display: layer ? `${layer.framebufferWidth}x${layer.framebufferHeight}` : '', texMB: (R.texBytesEstimate() / 1048576).toFixed(0),
    opts: scene.bf ? (() => { const O = S.bfOpt || {}; return `rows ${S.artRows} pop ${S.population} · ${O.reference ? 'REFERENCE MODE' : `sky-last ${O.skyLast !== false ? 'on' : 'off'} cut-first ${O.earlyCut ? 'on' : 'off'}${O.cellShade ? ' PER-CELL' : ''}`}`; })() : '', sw })));
}
function perfSummary(P0 = perf) {
  const st = R.bfStats || {}, P = R.gpuPassMs || {};
  const pass = Object.entries(P).filter(([, v]) => v > 0.05).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' · ');
  return perfLines(P0.stats(), { lines: [
    `${R.dc} draws · ${(R.tris / 1e3).toFixed(0)} k tris · ${scene.bf ? `${st.visible ?? 0}/${st.total ?? 0} trees` : ''}`,
    pass ? `gpu ${pass}` : '',
    `tex ≈ ${(R.texBytesEstimate() / 1048576).toFixed(0)} MB · ${lastInfo.w}×${lastInfo.h} internal`,
  ] });
}
const tris = () => Math.round(scene.count / 3) + (scene.leaves ? scene.leaves.length / 16 * 2 : 0); // instanced leaf quads included
function updateStats(now) {
  if (now - statT < 400) return; statT = now;
  const modeName = ['', 'Conventional 3D', 'Conventional + pixelation', 'Geometry-driven · authored tiles', 'Geometry-driven · material grammar'][S.mode];
  const arch = S.mode >= 3 ? (S.arch === 'deferred' ? ' · deferred G-buffer' : S.arch === 'baked' ? (S.mode === 4 ? ` · baked texels${lastInfo.bake && lastInfo.bake.done < lastInfo.bake.total ? ` (baking ${lastInfo.bake.done}/${lastInfo.bake.total})` : ''}` : ' · deferred G-buffer (baked needs material grammar)') :
    S.arch === 'direct' ? (lastInfo.direct ? ` · direct surface textures${lastInfo.bake && lastInfo.bake.done < lastInfo.bake.total ? ` (baking ${lastInfo.bake.done}/${lastInfo.bake.total})` : ''}` : ' · deferred G-buffer (direct needs material grammar and the Tree Lab leaf-card tree)') : ' · forward texel-space') : '';
  $('hudMode').textContent = modeName + arch;
  $('hudStats').textContent = `${fps.toFixed(0)} fps · CPU ${cpuMs.toFixed(1)} ms${R.timerExt ? ` · GPU ${R.gpuMs.toFixed(2)} ms` : ''} · internal ${lastInfo.w}×${lastInfo.h}` +
    (lastInfo.gbytes ? ` · G-buffer ${(lastInfo.gbytes / 1048576).toFixed(2)} MB/frame` : '') + ` · ${Math.round(R.tris).toLocaleString()} tris · ${R.dc} draws`;
  { const L = adaptLines(), el = $('resStat'); if (el) el.innerHTML = L.length ? L.map((l) => l.slice(2)).join('<br>') + '<br>' + AR.log.slice(-6).reverse().map((e) => `${((performance.now() - e.t) / 1000).toFixed(0)} s ago: ${e.from} → ${e.to} rows · ${e.why}`).join('<br>') : 'Manual: the internal rows follow the sliders above.';
    if (AR.cfg.mode !== 'manual') $('hudStats').textContent += ` · res ${AR.cfg.mode} tier ${AR.k + 1}/${AR.tiers.length}`; }
  if (bfLab) bfLab.setPerf(perfSummary().filter(Boolean).join('<br>') + (vrSummary ? '<br><b>Last VR session</b><br>' + vrSummary.filter(Boolean).join('<br>') : ''));
  if (scene.bf && ugLab) {
    const u = R.ugData, st = R.ugStats;
    ugLab.setStats(!scene.bf.understoryOn ? 'The understory grows in the Forest Walk.' : !lastInfo.direct ? 'Needs direct mode (Render → material grammar, Direct).' : !u ? 'Generating…' :
      `${st ? `${st.plants.toLocaleString()} plants drawn (${st.cards.toLocaleString()} cards) from ${st.chunks} chunks` : 'understory off'}<br>` +
      `placed: ${Object.entries(u.counts).map(([k, v]) => `${{ grass: 'grasses', fern: 'ferns', herb: 'broadleaf' }[k]} ${v.toLocaleString()}`).join(' · ')}<br>` +
      `ecology ${u.ms.fields.toFixed(0)} ms · placement ${u.ms.place.toFixed(0)} ms (on change only)`);
  }
  if (scene.bf && bfLab) {
    const st = R.bfStats || {}, b = lastInfo.bake;
    bfLab.setStats(`${(st.visible ?? 0)} of ${st.total ?? 0} trees drawn · foliage ${['t1', 't2', 't3', 'imp', 'full', '50%', '25%', '10%'].map((n, i) => (st.tiers || [])[i] ? n + ' ' + st.tiers[i] : '').filter(Boolean).join(' · ')} · bark ${(st.bark || []).join(' / ')}<br>` +
      (st.vimp ? `impostors (experiment): ${st.vimp.n} obscured trees as sprites · ${st.vimp.geo} kept as geometry<br>` : (S.bfOpt || {}).vimp ? `impostors (experiment): ${R.vimpReady ? 'need baked visibility here' : 'baking sprites…'}<br>` : '') +
      (st.vis ? `baked visibility: cell ${st.vis.cell} · ${st.vis.listed} trees listed · tiers full ${st.vis.tiers[3]} / coarser ${st.vis.tiers[2]} / masses ${st.vis.tiers[1]}<br>` : (S.bfOpt || {}).vis ? `baked visibility: ${R.visStatus || 'off the baked area'}<br>` : '') +
      `${R.dc} draw calls · ${Math.round(R.tris).toLocaleString()} triangles (all views this frame)<br>` +
      `${fps.toFixed(0)} fps · CPU ${cpuMs.toFixed(1)} ms · GPU ${R.timerExt ? R.gpuMs.toFixed(2) + ' ms' : 'timing not available in this browser'}<br>` +
      `texture memory ≈ ${(R.texBytesEstimate() / 1048576).toFixed(0)} MB${lastInfo.direct ? ` (baked art ${(R.bfTexBytes() / 1048576).toFixed(0)} MB)` : ''}` +
      (b && b.surface ? `<br>bake ${b.done}/${b.total}${b.done >= b.total ? ` done in ${(b.ms / 1000).toFixed(1)} s` : ''}` : '') +
      `<br>atlas: ${scene.bf.nCards.toLocaleString()} leaf cards + ${scene.bf.protos.length} prototypes' bark, ${(scene.bf.atlas.used / 1e6).toFixed(1)} M of ${(BF.atlasW * scene.bf.atlas.h / 1e6).toFixed(1)} M texels`);
  }
}

// ---------------- adaptive pixel density: the controller picks the internal rows from fixed tiers (art rows untouched)
const AR = new AdaptiveRes({ ...RES_DEFAULTS, ...(S.res || {}) }); S.res = AR.cfg;
let arWork = null; // the last synchronous work probe (ms), consumed by the next update
// the internal rows the manual settings give at this view height (the renderer's own rule), the top of the ladder by default
function manualRows(viewH) {
  const align = S.mode >= 3 && S.arch !== 'forward' ? (S.align | 0) : 0, art = Math.max(16, Math.round(S.artRows || 270));
  return align > 0 ? Math.max(16, Math.min(Math.round(viewH), 1440, Math.max(Math.round(S.pixelHeight), Math.round((S.alignSS || 3) * art)))) : Math.max(16, Math.round(S.pixelHeight));
}
let arViewH = 1080;
function autoBounds(viewH = arViewH) { // [top, floor] of the automatic ladder; the floor never goes under the art rows when aligned
  const c = AR.cfg, aligned = S.mode >= 3 && S.arch !== 'forward' && (S.align | 0) > 0, art = Math.round(S.artRows || 270);
  const maxR = Math.min(1440, Math.round(viewH), c.maxRows > 0 ? c.maxRows : manualRows(viewH));
  return [maxR, Math.min(maxR, Math.max(aligned ? art : 16, c.minRows > 0 ? c.minRows : aligned ? art : Math.round(maxR * 0.5)))];
}
function adaptBefore(now, iv, viewH) {
  const c = AR.cfg; arViewH = viewH;
  if (c.mode === 'manual') { S.rtRows = 0; AR.ladder(c.maxRows > 0 ? c.maxRows : manualRows(viewH), 16); return; }
  const [maxR, minR] = autoBounds(viewH);
  AR.ladder(maxR, minR);
  S.rtRows = AR.update({ now, iv, gpu: R.gpuLast ? R.gpuLast.total : null, work: arWork ? arWork.total : null, sub: arWork ? arWork.sub : null }); arWork = null;
}
function adaptAfter(t0) { // a synchronous probe now and then when there is no GPU timer: the work time of this frame
  if (AR.cfg.mode !== 'auto' || !AR.wantProbe()) return;
  const sub = performance.now() - t0; R.gpuSync(); arWork = { total: performance.now() - t0, sub }; // sub: the CPU part (game, culling, submission)
}
function adaptLines() { // overlay lines (HUD and page)
  const st = AR.status(), c = AR.cfg; if (!st.rows && c.mode === 'manual') return [];
  const L = [`H res ${lastInfo.w}x${lastInfo.h} · art ${S.artRows} · ${c.mode} ${c.hz} Hz`]; // short: the headset panel is 50 characters wide
  if (c.mode !== 'manual') L.push(`M tier ${st.tier + 1}/${st.tiers} (${st.max}..${st.min} rows) · load ${st.load == null ? '–' : st.load.toFixed(1) + ' ms'} [${st.src}] · missed ${(st.miss * 100).toFixed(0)} %`);
  if (st.last && c.mode !== 'manual') L.push(`E ${((performance.now() - st.last.t) / 1000).toFixed(0)} s ago ${st.last.from}->${st.last.to}: ${st.last.why}`.slice(0, 50));
  return L;
}
{ // adaptive pixel density controls (Render tab); ?res=auto|locked&hz=90 for tests
  const q = new URLSearchParams(location.search); if (q.get('res')) AR.cfg.mode = q.get('res'); if (q.get('hz')) AR.cfg.hz = +q.get('hz');
  const bind = (id, k, fmt) => { const e = $(id); if (!e) return; const out = $(id + 'V'); e.value = AR.cfg[k];
    const show = () => { if (out) out.textContent = fmt(AR.cfg[k]); }; show();
    e.addEventListener('input', () => { AR.cfg[k] = e.tagName === 'SELECT' && k === 'mode' ? e.value : +e.value; show(); if (k === 'hz') applyXrRate(); }); };
  bind('resModeSel', 'mode', (v) => v); bind('resHz', 'hz', (v) => `${v} Hz`);
  bind('resMax', 'maxRows', (v) => (v > 0 ? `${v} rows` : 'manual setting')); bind('resMin', 'minRows', (v) => (v > 0 ? `${v} rows` : 'art rows'));
  bind('resDown', 'down', (v) => `${Math.round(v * 100)} %`); bind('resUp', 'up', (v) => `${Math.round(v * 100)} %`);
  const sel = $('resModeSel'); if (sel) sel.addEventListener('change', () => { AR.cfg.mode = sel.value; AR.calmSince = performance.now(); });
}
// the settings finder's result applies to every scene: art rows, internal multiplier, frame-rate target, automatic resolution
let finderOn = false; // the render settings now are a finder result's (a scene without one then gets the page's own back)
const kindOf = (n = $('sceneSel').value) => (n === 'ravine' || n === 'terrain' ? 'terrain' : 'forest');
function syncFinder() { const p = loadProfile(kindOf()); if (p) { applyFinderProfile(p); finderOn = true; } else if (finderOn) { finderOn = false; applyFinderProfile(null); } }
const pageDef = { art: S.artRows, ss: S.alignSS, hz: AR.cfg.hz, mode: AR.cfg.mode }; // the page's own settings (back after "Forget my settings")
function applyFinderProfile(p) {
  const v = p ? { art: p.art, ss: p.ss, hz: p.hz, mode: 'auto' } : pageDef;
  setSlider('artR', v.art); setSlider('alSS', v.ss); AR.cfg.hz = v.hz; AR.cfg.mode = v.mode; AR.calmSince = performance.now();
  const hs = $('resHz'); if (hs && [...hs.options].some((o) => +o.value === v.hz)) hs.value = String(v.hz);
  const ms = $('resModeSel'); if (ms) ms.value = v.mode;
  applyXrRate();
}
// ask the headset for the target refresh rate where the browser allows it (Quest: 72 / 80 / 90 / 120)
function applyXrRate() { // a target under the display rate asks for a rate it divides evenly: 36 -> 72 Hz, 30 -> 60 or 90 Hz
  try {
    if (!(xrSession && xrSession.supportedFrameRates && xrSession.updateTargetFrameRate)) return;
    const sup = [...xrSession.supportedFrameRates], h = AR.cfg.hz, want = [1, 2, 3, 4].map((k) => h * k).filter((r) => r >= 60);
    const r = want.find((x) => sup.includes(x)); if (r) xrSession.updateTargetFrameRate(r).catch(() => {});
  } catch (e) { /* not supported */ }
}
// ---------------- main loop (desktop)
let xrSession = null, bench = null;
syncFinder(); // at start: the settings finder's result for this headset and map type
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
}
// ---------------- simulation pause: no frames, no sound, no panel updates
let simPaused = false, pauseAtmo = false;
function setPaused(on) {
  on = !!on && !xrSession && !(bench && bench.running);
  if (on === simPaused) return;
  simPaused = on;
  $('pauseBtn').textContent = on ? 'Resume' : 'Pause'; $('pauseBtn').setAttribute('aria-pressed', on);
  $('pausedVeil').classList.toggle('on', on);
  if (on) { keys.clear(); if (atmo.state === 'on') { atmo.pause(); pauseAtmo = true; } }
  else { if (pauseAtmo) { pauseAtmo = false; atmo.resume(); } last = performance.now(); requestAnimationFrame(frame); }
}
function frame(now) {
  if (xrSession || simPaused) return;
  requestAnimationFrame(frame);
  if (bench && bench.running) { atmoStep(null); return; } // a benchmark: the sound pauses (no processing)
  const iv = now - last, dt = Math.min(0.1, iv / 1000); last = now;
  resize();
  if (zl && zl.active) zl.deskStep(dt); else if (tl && tl.active) tl.deskStep(dt, stepDesktop); else stepDesktop(dt);
  S.time = now / 1000;
  S.fireBoost = todNow().night ? 1 : 0.35;
  if (materialKey() !== matKey) refreshMaterials();
  adaptBefore(now, iv, canvas.height);
  const t0 = performance.now();
  lastInfo = R.render(desktopViews(canvas.width, canvas.height), null, S);
  adaptAfter(t0);
  const c = performance.now() - t0; cpuMs = cpuMs * 0.9 + c * 0.1; perfFrame(iv, c, now, false);
  fps = fps * 0.9 + (dt > 0 ? 1 / dt : 0) * 0.1; S.fps = fps;
  updateStats(now);
  atmoStep(null);
  frameDone();
}
requestAnimationFrame(frame);

// ---------------- WebXR (Quest 2): user-controlled locomotion only
const player = { pos: [0, PLATEAU - 0.1, 21.5], yaw: 0 };
let snapArmed = true, xrRef = null, xrLast = 0;
const now0 = () => performance.now();
let qt = null, qtStart = 0, qtCpu = 0; const qtPx = new Uint8Array(4); // Quest performance test (runs inside VR)
// Application Space Warp (experiment, optional). Only when the Space Warp box is ticked: the session also asks for
// 'layers' and 'space-warp'; if the browser grants both and WebGL can render half-float motion vectors with multiview,
// the frame goes to a projection layer (texture arrays) and the renderer adds a motion-vector + depth pass.
// Otherwise the usual XRWebGLLayer path runs, unchanged, and SW.why says why.
const SW = { want: false, layer: null, binding: null, on: false, why: 'off (box not ticked)', fbs: new Map(), prevM: null,
  delta: new URLSearchParams(location.search).get('swdelta') || 'fwd' }; // ?swdelta=inv flips the locomotion delta, ?swdelta=off sends none (headset check)
function swSetup(session) {
  SW.layer = null; SW.binding = null; SW.on = false; SW.fbs.clear(); SW.prevM = null;
  if (!SW.want) { SW.why = 'off (box not ticked)'; return false; }
  const ef = session.enabledFeatures;
  if (ef && !ef.includes('space-warp')) { SW.why = 'browser did not grant space-warp (Quest Browser: chrome://flags, WebXR Space Warp)'; return false; }
  if (typeof XRWebGLBinding === 'undefined') { SW.why = 'no WebXR Layers (XRWebGLBinding)'; return false; }
  if (!gl.getExtension('OVR_multiview2')) { SW.why = 'no OVR_multiview2'; return false; }
  if (!gl.getExtension('EXT_color_buffer_half_float') && !gl.getExtension('EXT_color_buffer_float')) { SW.why = 'no half-float render targets'; return false; }
  try {
    SW.binding = new XRWebGLBinding(session, gl);
    SW.layer = SW.binding.createProjectionLayer({ textureType: 'texture-array', colorFormat: gl.RGBA8, depthFormat: gl.DEPTH_COMPONENT24 });
    session.updateRenderState({ layers: [SW.layer], depthNear: 0.08, depthFar: 400 });
  } catch (e) { SW.layer = null; SW.binding = null; SW.why = 'projection layer failed: ' + e.message; return false; }
  SW.on = true; SW.why = ef ? 'granted' : 'granted? (enabledFeatures not reported)';
  return true;
}
async function enterVR() {
  try {
    SW.want = !!($('swOn') && $('swOn').checked);
    xrSession = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: SW.want ? ['local-floor', 'layers', 'space-warp'] : ['local-floor'] });
    await gl.makeXRCompatible();
    if (!swSetup(xrSession)) xrSession.updateRenderState({ baseLayer: new XRWebGLLayer(xrSession, gl, { antialias: false, depth: true }), depthNear: 0.08, depthFar: 400 });
    S.sw = SW.on; // motion vectors on by default when Space Warp is available (right trigger toggles)
    applyXrRate(); AR.calmSince = performance.now(); AR.loadE = null; AR.missE = 0; // the headset's own rate and a fresh controller state
    xrRef = await xrSession.requestReferenceSpace('local-floor').catch(() => xrSession.requestReferenceSpace('local'));
    xrSession.addEventListener('end', () => { S.swSub = null; S.sw = false; SW.layer = null; SW.binding = null; SW.fbs.clear(); R.swPrev = null; vrSummary = perfSummary(perfVR); if (qt) qtEnd(); else if (zl && zl.active) zl.campLog(zl.state.clearedT ? 'left VR on the results card (continue not pressed)' : 'left VR'); xrSession = null; $('vrBtn').textContent = 'Enter VR'; last = performance.now(); requestAnimationFrame(frame); });
    $('vrBtn').textContent = 'Exit VR';
    xrLast = performance.now(); perfVR.reset(); S.meter = true; $('meterOn').checked = true; // overlay on when entering VR (left grip hides it)
    xrSession.requestAnimationFrame(xrFrame);
  } catch (e) { xrSession = null; alertBox('Could not start VR: ' + e.message); }
}
function quatRotate(q, v) {
  const [x, y, z, w] = q, [vx, vy, vz] = v;
  const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
const xrButtons = {};
function pulse(gp, n) { // n short pulses, so the mode can be told without a HUD
  const h = gp.hapticActuators && gp.hapticActuators[0]; if (!h || !h.pulse) return;
  for (let i = 0; i < n; i++) setTimeout(() => { try { h.pulse(0.6, 60); } catch (e) { /* unsupported */ } }, i * 160);
}
function xrFrame(now, xf) {
  const session = xf.session; session.requestAnimationFrame(xrFrame);
  const iv = now - xrLast, dt = Math.min(0.1, iv / 1000); xrLast = now;
  if (dt > 0) S.fps = S.fps * 0.95 + 0.05 / Math.max(dt, 1 / 144); // in-headset meter (S.meter)
  const pose = xf.getViewerPose(xrRef); if (!pose) return;
  const layer = SW.layer || session.renderState.baseLayer;
  const playerM = m4.fromYawPitch(player.pos, player.yaw, 0);
  // head yaw in world space for stick-relative motion
  const o = pose.transform.orientation, hp = pose.transform.position;
  const hf = quatRotate([o.x, o.y, o.z, o.w], [0, 0, -1]);
  const hy = Math.atan2(-hf[0], -hf[2]) + player.yaw;
  const bUsed = !(zl && zl.active) && tl && tl.active && builder ? builder.xr(xf, xrRef, session, dt, now) : { left: false, right: false }; // the Terrain Lab's builder (build mode: left X)
  if (qt && qt.mode === 'finder' && (qt.active || qt.done)) qt.input(session.inputSources, now, pulse); // the settings finder: 1 or 2 (face buttons), trigger picks
  if (zl && zl.active) zl.xrStep(xf, pose, xrRef, dt); // the Zombie Lab's grounded locomotion and weapon replace the inspection controls
  else for (const src of session.inputSources) {
    const gp = src.gamepad; if (!gp || gp.axes.length < 4) continue;
    // face buttons: instant switching of the pixel-alignment experiment (edge-triggered, with a haptic count)
    const pressed = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
    const key = src.handedness, prev = xrButtons[key] || [];
    const edge = (i) => pressed(i) && !prev[i] && !bUsed[key];
    if (key === 'right') {
      if (edge(0) && SW.layer && !(qt && qt.mode === 'atmo')) { S.sw = !S.sw; S.badgeUntil = now + 1600; pulse(gp, S.sw ? 2 : 1); } // Space Warp motion vectors on (2 pulses) / off (1)
      if (edge(4)) { setAlign(S.align + 1); pulse(gp, S.align + 1); }
      if (edge(5)) { setAlign(S.align - 1); pulse(gp, S.align + 1); }
      if (edge(1)) { S.arch = S.arch === 'direct' ? 'baked' : S.arch === 'baked' ? 'deferred' : 'direct'; const r = document.querySelector(`[name=arch][value=${S.arch}]`); if (r) r.checked = true; S.badgeUntil = now + 1600; pulse(gp, S.arch === 'deferred' ? 1 : S.arch === 'direct' ? 3 : 2); } // deferred -> direct -> paged baked
      if (edge(3) && scene.bf) { S.bfOpt.fol = S.bfOpt.fol === 'classic' ? 'adaptive' : 'classic'; if (bfLab) bfLab.setFol(S.bfOpt.fol); S.badgeUntil = now + 1600; pulse(gp, S.bfOpt.fol === 'adaptive' ? 2 : 1); } // Battlefield: tree detail by projected size (2 pulses) / Phase 1 distance tiers (1)
      else if (edge(3)) { S.alignSil = !S.alignSil; $('alSil').checked = S.alignSil; S.badgeUntil = now + 1600; pulse(gp, 1); }
    } else if (key === 'left') {
      if (edge(4)) { setArtRows(S.artRows - 30); pulse(gp, 1); }
      if (edge(5)) { setArtRows(S.artRows + 30); pulse(gp, 1); }
      if (edge(1)) { S.meter = !S.meter; $('meterOn').checked = S.meter; pulse(gp, 1); }
      if (edge(3)) {
        if (scene.bf) { const P = scene.bf.populations || BF.populations, i = (P.indexOf(S.population) + 1) % P.length; setPopulation(P[i]); pulse(gp, i + 1); } // Battlefield: step the population
        else { S.cache = !S.cache; $('cacheOn').checked = S.cache; S.badgeUntil = now + 1600; pulse(gp, S.cache ? 2 : 1); }
      }
    }
    xrButtons[key] = gp.buttons.map((b) => b.pressed);
    const ax = gp.axes[2], ay = gp.axes[3], dz = 0.18;
    if (src.handedness === 'left' && S.locomotion) {
      const mx = Math.abs(ax) > dz ? ax : 0, my = Math.abs(ay) > dz ? ay : 0;
      const sp = S.speed * dt;
      player.pos[0] += (-Math.sin(hy) * -my + Math.cos(hy) * mx) * sp;
      player.pos[2] += (-Math.cos(hy) * -my - Math.sin(hy) * mx) * sp;
    } else if (src.handedness === 'right') {
      if (S.snapTurn) {
        if (Math.abs(ax) > 0.7 && snapArmed) {
          snapArmed = false;
          const d = -Math.sign(ax) * S.snapAngle * Math.PI / 180;
          // rotate around the head so the view pivots in place
          const head = [playerM[0] * hp.x + playerM[4] * hp.y + playerM[8] * hp.z + player.pos[0], 0, playerM[2] * hp.x + playerM[6] * hp.y + playerM[10] * hp.z + player.pos[2]];
          const c = Math.cos(d), s = Math.sin(d), rx = player.pos[0] - head[0], rz = player.pos[2] - head[2];
          player.pos[0] = head[0] + c * rx + s * rz; player.pos[2] = head[2] - s * rx + c * rz; player.yaw += d;
        } else if (Math.abs(ax) < 0.3) snapArmed = true;
      }
      if (S.fly && S.locomotion && Math.abs(ay) > 0.35 && !bUsed.right) player.pos[1] += -ay * S.speed * 0.6 * dt; // in build mode the stick's up/down sizes the brush
    }
  }
  if (tl && tl.active) tl.xrStep(dt); // Terrain Lab: the stick moved you; follow the floor of the volume and stop at walls
  const subs = SW.layer ? pose.views.map((v) => SW.binding.getViewSubImage(SW.layer, v)) : null;
  const views = pose.views.map((v, i) => {
    const eye = m4.mul(m4.fromYawPitch(player.pos, player.yaw, 0), new Float32Array(v.transform.matrix));
    const vp = subs ? subs[i].viewport : layer.getViewport(v);
    return { proj: new Float32Array(v.projectionMatrix), view: m4.invert(eye), cam: [eye[12], eye[13], eye[14]], vp: [vp.x, vp.y, vp.width, vp.height] };
  });
  let target = layer.framebuffer;
  if (subs) { // projection layer: one framebuffer per eye on its colour texture layer; motion vectors + depth when S.sw
    target = subs.map((sb) => {
      const key = sb.colorTexture, idx = sb.imageIndex | 0; let a = SW.fbs.get(key); if (!a) SW.fbs.set(key, a = []);
      if (!a[idx]) { a[idx] = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, a[idx]); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, key, 0, idx); }
      return a[idx];
    });
    if (SW.fbs.size > 8) { for (const [k, a] of SW.fbs) if (!subs.some((sb) => sb.colorTexture === k)) { a.forEach((f) => f && gl.deleteFramebuffer(f)); SW.fbs.delete(k); } }
    const sb = subs[0], mvW = sb.motionVectorTextureWidth || sb.depthStencilTextureWidth, mvH = sb.motionVectorTextureHeight || sb.depthStencilTextureHeight;
    S.swSub = S.sw && sb.motionVectorTexture && sb.depthStencilTexture && mvW ? [{ mvTex: sb.motionVectorTexture, depthTex: sb.depthStencilTexture, w: mvW, h: mvH, layer0: sb.imageIndex | 0 }] : null;
    if (S.sw && !S.swSub) SW.why = !sb.motionVectorTexture ? 'no motion-vector texture from the browser' : 'no depth texture from the browser';
    // locomotion and snap turns move the world, not the head: tell the compositor (change of our world placement since the last frame)
    const M = m4.fromYawPitch(player.pos, player.yaw, 0);
    try {
      if (SW.prevM && S.swSub && SW.delta !== 'off') {
        const D = SW.delta === 'inv' ? m4.mul(m4.invert(M), SW.prevM) : m4.mul(m4.invert(SW.prevM), M), a = Math.atan2(D[8], D[0]);
        const moved = Math.hypot(D[12], D[13], D[14]) > 1e-6 || Math.abs(a) > 1e-6;
        SW.layer.deltaPose = moved ? new XRRigidTransform({ x: D[12], y: D[13], z: D[14] }, { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }) : null;
      } else SW.layer.deltaPose = null;
    } catch (e) { SW.deltaErr = e.message; }
    SW.prevM = M;
  } else S.swSub = null;
  S.time = now / 1000;
  S.fireBoost = todNow().night ? 1 : 0.35;
  if (materialKey() !== matKey) refreshMaterials();
  if (qt) { // the test waits until the forest's art is baked and a few seconds have passed
    const ready = !lastInfo.bake || lastInfo.bake.done >= lastInfo.bake.total;
    try { if (qtStart && ready && performance.now() - qtStart > 4000) { qtStart = 0; qt.start(now); } else if (!qtStart) qt.frame(now, iv, qtCpu); }
    catch (e) { // a test error ends the test (results so far are kept) instead of stopping every frame from rendering
      console.error(e); qt.error = String(e && e.message || e).slice(0, 80); qtStart = 0;
      if (qt.active) { qt.restore(); qt.active = false; } qt.done = true; S.rtRows = 0;
    }
  }
  if (!(qt && qt.active) || qt.adaptiveStep) adaptBefore(now, iv, views[0].vp[3]); // the Quest test sets the rows itself, except in its adaptive steps
  const t0 = performance.now();
  lastInfo = R.render(views, target, S);
  if (!(qt && qt.active) || qt.adaptiveStep) adaptAfter(t0);
  if (S.swSub && R.swWhy) SW.why = R.swWhy;
  if (qt && qt.active && !qt.noSync && subs && !qt.adaptiveStep) { R.gpuSync(); qt.fallback = true; }
  else if (qt && qt.active && !qt.noSync && !qt.adaptiveStep) { // test only: read one pixel back, which cannot return before the GPU has drawn the frame (gl.finish does not wait on Quest)
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, qtPx);
    if (gl.getError() !== gl.NO_ERROR && R.targets && R.targets.cfb) { gl.bindFramebuffer(gl.FRAMEBUFFER, R.targets.cfb); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, qtPx); qt.fallback = true; }
  }
  qtCpu = performance.now() - t0;
  atmoStep({ pose, session, xf });
  if (qt && qt.active && S.bfOpt && S.bfOpt.mvDirect) qt.mvOk = !!R.mvDirectOk;
  if (qt && qt.active) { qt.seg = lastInfo.segMs; qt.sw = { avail: !!SW.layer, written: !!(S.swSub && R.swOk), why: SW.why }; if (qt.mode === 'vec') { qt.vecSt = R.vecStats; qt.vecInfo = R.vecReady && R.vec ? `${R.vec.count} shapes for ${R.vec.stats.filter(Boolean).length} broadleaf types, ${(R.vec.texBytes / 1048576).toFixed(2)} MB, built in ${R.vec.buildMs.toFixed(0)} ms` : 'not built'; }
    if (qt.mode === 'imp') { qt.vimpSt = R.vimpStats; qt.impInfo = R.vimpReady ? `96 sprites (6 tree types x 16 directions), ${((R.vimpT && R.vimpT.bytes) / 1048576).toFixed(1)} MB, baked in ${R.vimpK ? Math.round(R.vimpK.ms) : '?'} ms` : 'not baked yet'; qt.visInfo = R.vis ? `${R.vis.stats.baked} cells, ${Math.round(R.vis.stats.meanTrees)} of ${R.vis.nT} trees listed per cell on average` : (R.visStatus || 'not loaded'); } if (qt.mode === 'vis') qt.visInfo = R.vis ? `${R.vis.stats.baked} cells, ${Math.round(R.vis.stats.meanTrees)} of ${R.vis.nT} trees listed per cell on average` : (R.visStatus || 'not loaded'); }
  perfFrame(iv, qtCpu, now, true);
  frameDone();
}
if (navigator.xr && navigator.xr.isSessionSupported) {
  navigator.xr.isSessionSupported('immersive-vr').then((ok) => {
    const b = $('vrBtn');
    b.disabled = !ok; b.title = ok ? '' : 'No VR headset / WebXR immersive-vr support detected';
    if (!ok) b.textContent = 'VR not available';
  }).catch(() => {});
} else { $('vrBtn').disabled = true; $('vrBtn').textContent = 'VR not available'; }
$('vrBtn').addEventListener('click', () => { if (xrSession) xrSession.end(); else enterVR(); });
// Quest performance test: Forest Walk, fixed spots, each setting measured in turn; results in the headset and on the page
function qtPlace(k, off) { const p = PRESETS[k]; if (!p) return; player.pos = [p.pos[0], p.pos[1] - 1.7, p.pos[2]]; player.yaw = p.yaw;
  if (off) { // impostor check movement: a teleport jump [forward, right] metres from the spot, on the ground
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw), x = p.pos[0] + fx * off[0] - fz * off[1], z = p.pos[2] + fz * off[0] + fx * off[1];
    player.pos = [x, scene.height ? scene.height(x, z) : p.pos[1] - 1.7, z]; } }
// results go to the artifact's own data store too, where Claude can read them (Quest Browser may block the clipboard)
async function saveForClaude(text, kind) { // quietly (no page message): the artifact's data store; elsewhere (the GitHub page) nothing happens
  try { const db = window.claude && window.claude.use ? await window.claude.use('db') : null; if (!db) return false;
    await db.doc(`quest/r${Date.now()}`).set({ text: String(text).slice(0, 200000), kind, at: new Date().toISOString(), ua: navigator.userAgent.slice(0, 160) }); return true;
  } catch (e) { console.warn('save for Claude', e); return false; }
}
async function qtSend(text, kind) {
  const st = $('qtSendSt'), say = (m) => { if (st) st.textContent = m; };
  try {
    const db = window.claude && window.claude.use ? await window.claude.use('db') : null;
    if (!db) { say('Saving for Claude is not available in this view (open the page from claude.ai).'); return false; }
    say('Saving for Claude…');
    await db.doc(`quest/r${Date.now()}`).set({ text: String(text).slice(0, 200000), kind: kind || '', at: new Date().toISOString(), ua: navigator.userAgent.slice(0, 160) });
    say('Saved: Claude can read these results now.'); return true;
  } catch (e) { say('Could not save for Claude: ' + String(e && e.message || e).slice(0, 120)); return false; }
}
function qtEnd() {
  if (qt.active) { qt.restore(); qt.active = false; }
  const out = $('qtOut'); if (!out) { qt = null; qtStart = 0; return; }
  const t = qt.text() + (qt.done ? '' : '\n\n(stopped before the end: only the finished steps are shown)');
  out.hidden = false; out.querySelector('pre').textContent = t;
  try { localStorage.setItem('pixtura.questTest', t); } catch (e) { /* private mode */ }
  if (!qt.sent) qtSend(t, qt.mode || 'sweep'); // the settings finder saves its report as soon as it ends
  if (qt.mode === 'atmo' && atmoCheckWasOff) { atmo.disable(); if (soundLab) soundLab.setOn(false); }
  qt = null; qtStart = 0;
}
if ($('qtBtn')) {
  $('qtBtn').disabled = $('vrBtn').disabled;
  if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported('immersive-vr').then((ok) => { $('qtBtn').disabled = !ok; }).catch(() => {});
  $('qtBtn').addEventListener('click', () => {
    if (xrSession) return;
    if (!scene.bf || !(scene.presets && scene.presets.trail)) { // the Forest Walk (its presets include the trail); VR must start from a fresh click
      loadScene('forest', () => { $('qtBtn').textContent = 'Forest Walk loaded: press again to start the test'; }); return; }
    $('qtBtn').textContent = 'Quest performance test';
    qt = new QuestTest(S, qtPlace); qtStart = now0(); enterVR();
  });
  if ($('qtLongBtn')) {
    $('qtLongBtn').disabled = $('vrBtn').disabled;
    if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported('immersive-vr').then((ok) => { $('qtLongBtn').disabled = !ok; }).catch(() => {});
    $('qtLongBtn').addEventListener('click', () => {
      if (xrSession) return;
      if (!scene.bf || !(scene.presets && scene.presets.trail)) { loadScene('forest', () => { $('qtLongBtn').textContent = 'Forest Walk loaded: press again'; }); return; }
      $('qtLongBtn').textContent = 'Sustained test (8 min)';
      qt = new QuestTest(S, qtPlace, 'long'); qtStart = now0(); enterVR();
    });
  }
  if ($('qtConBtn')) { // conifer study: the same spots in equivalent stands (scene rebuilt between stands)
    $('qtConBtn').disabled = $('vrBtn').disabled;
    if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported('immersive-vr').then((ok) => { $('qtConBtn').disabled = !ok; }).catch(() => {});
    const setStand = (st) => { if (st.biome) { S.biome = { ...st.biome }; switchScene('biome'); } else { switchScene('forest'); setPopulation(st.pop); } };
    $('qtConBtn').addEventListener('click', () => {
      if (xrSession) return;
      qt = new QuestTest(S, qtPlace, 'conifer', setStand); qtStart = now0(); enterVR();
    });
  }
  if ($('qtAbBtn')) { // bottleneck study: features off one at a time and in combinations, at three spots
    $('qtAbBtn').disabled = $('vrBtn').disabled;
    if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported('immersive-vr').then((ok) => { $('qtAbBtn').disabled = !ok; }).catch(() => {});
    $('qtAbBtn').addEventListener('click', () => {
      if (xrSession) return;
      if (!scene.bf || !(scene.presets && scene.presets.glade) || scene.bf.biome) { loadScene('forest', () => { $('qtAbBtn').textContent = 'Forest Walk loaded: press again'; }); return; }
      $('qtAbBtn').textContent = 'Bottleneck study (4 min)';
      qt = new QuestTest(S, qtPlace, 'ablate'); qtStart = now0(); enterVR();
    });
  }
  if ($('qtFixBtn')) { // fix check: the image-identical fixes alone and together, plus the remainder at 270 and 90 rows
    $('qtFixBtn').disabled = $('vrBtn').disabled;
    if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported('immersive-vr').then((ok) => { $('qtFixBtn').disabled = !ok; }).catch(() => {});
    $('qtFixBtn').addEventListener('click', () => {
      if (xrSession) return;
      if (!scene.bf || !(scene.presets && scene.presets.glade) || scene.bf.biome) { loadScene('forest', () => { $('qtFixBtn').textContent = 'Forest Walk loaded: press again'; }); return; }
      $('qtFixBtn').textContent = 'Fix check (2.5 min)';
      qt = new QuestTest(S, qtPlace, 'fixes'); qtStart = now0(); enterVR();
    });
  }
  if ($('qtVisBtn')) { // visibility check: baked per-cell tree lists and tiers, with and without fixes 1-4
    $('qtVisBtn').disabled = $('vrBtn').disabled;
    if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported('immersive-vr').then((ok) => { $('qtVisBtn').disabled = !ok; }).catch(() => {});
    $('qtVisBtn').addEventListener('click', () => {
      if (xrSession) return;
      if (!scene.bf || !(scene.presets && scene.presets.glade) || scene.bf.biome) { loadScene('forest', () => { $('qtVisBtn').textContent = 'Forest Walk loaded: press again'; }); return; }
      if (S.population !== 500) setPopulation(500); // the table is baked for population 500
      $('qtVisBtn').textContent = 'Visibility check (2 min)';
      R.visEnsure(scene.bf); // fetch the table now, before the first visibility step
      qt = new QuestTest(S, qtPlace, 'vis'); qtStart = now0(); enterVR();
    });
  }
  if ($('qtImpBtn')) { // impostor check (experiment): visibility-driven tree impostors against the existing renderer and the visibility sets
    $('qtImpBtn').disabled = $('vrBtn').disabled;
    if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported('immersive-vr').then((ok) => { $('qtImpBtn').disabled = !ok; }).catch(() => {});
    $('qtImpBtn').addEventListener('click', () => {
      if (xrSession) return;
      if (!scene.bf || !(scene.presets && scene.presets.glade) || scene.bf.biome) { loadScene('forest', () => { $('qtImpBtn').textContent = 'Forest Walk loaded: press again'; }); return; }
      if (S.population !== 500) setPopulation(500); // the visibility table is baked for population 500
      $('qtImpBtn').textContent = 'Impostor check (4 min)';
      R.visEnsure(scene.bf); S.vimpWarm = true; // fetch the table and bake the sprites before the first impostor step
      qt = new QuestTest(S, qtPlace, 'imp'); qtStart = now0(); enterVR();
    });
  }
  if ($('qtVecBtn')) { // vector check (experiment): vector impostors against the current default and the texture impostor
    $('qtVecBtn').disabled = $('vrBtn').disabled;
    if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported('immersive-vr').then((ok) => { $('qtVecBtn').disabled = !ok; }).catch(() => {});
    $('qtVecBtn').addEventListener('click', () => {
      if (xrSession) return;
      if (!scene.bf || !(scene.presets && scene.presets.glade) || scene.bf.biome) { loadScene('forest', () => { $('qtVecBtn').textContent = 'Forest Walk loaded: press again'; }); return; }
      if (S.population !== 500) setPopulation(500);
      $('qtVecBtn').textContent = 'Vector check (3 min)';
      S.vecWarm = true; // build the shapes before the first vector step
      qt = new QuestTest(S, qtPlace, 'vec'); qtStart = now0(); enterVR();
    });
  }
  if ($('qtResBtn')) { // adaptive pixel density: tier sweep at open / trail / dense spots, then the automatic mode across teleports
    $('qtResBtn').disabled = $('vrBtn').disabled;
    if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported('immersive-vr').then((ok) => { $('qtResBtn').disabled = !ok; }).catch(() => {});
    $('qtResBtn').addEventListener('click', () => {
      if (xrSession) return;
      if (!scene.bf || !(scene.presets && scene.presets.glade)) { loadScene('forest', () => { $('qtResBtn').textContent = 'Forest Walk loaded: press again'; }); return; }
      $('qtResBtn').textContent = 'Adaptive density test (3 min)';
      qt = new QuestAdapt(S, qtPlace, AR, () => autoBounds()); qtStart = now0(); enterVR();
    });
  }
  if ($('qtStageBtn')) { // the Ravine (Arcade Stage 3): tiers and a pass profile at five spots, a standing horde, then the automatic mode across teleports
    $('qtStageBtn').disabled = $('vrBtn').disabled;
    if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported('immersive-vr').then((ok) => { $('qtStageBtn').disabled = !ok; }).catch(() => {});
    $('qtStageBtn').addEventListener('click', () => {
      if (xrSession) return;
      if (!(scene.bf && scene.bf.stage === 'ravine' && zl && zl.active && zl.state.pl)) { loadScene('ravine', () => { $('qtStageBtn').textContent = 'Ravine loaded: press again'; }); return; }
      $('qtStageBtn').textContent = 'Ravine stage test (3 min)';
      qt = new StageTest(S, zl, PRESETS, AR, () => autoBounds(), { name: 'Ravine (Arcade Stage 3)' }); qtStart = now0(); enterVR();
    });
  }
  // the settings finder, one per map type: forest maps are found in the Woods (the heaviest forest stage), terrain maps in the Ravine
  const finderBtn = (bid, cid, kind, stage, title, o) => {
    const fb = $(bid), fc = $(cid); if (!fb) return; const label = fb.textContent;
    const showSaved = () => { const p = loadProfile(kind); if (fc) { fc.hidden = !p; fc.textContent = p ? `Forget ${KINDS[kind]} settings (${p.art} art rows, ${p.rows} internal, ${p.hz} fps)` : ''; } };
    fb.disabled = $('vrBtn').disabled; showSaved();
    if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported('immersive-vr').then((ok) => { fb.disabled = !ok; }).catch(() => {});
    if (fc) fc.addEventListener('click', () => { saveProfile(null, kind); showSaved(); if (kindOf() === kind) { applyFinderProfile(null); if (zl && zl.active) zl.applyRender(); } }); // back to the page's own settings
    fb.addEventListener('click', () => {
      if (xrSession) return;
      const here = scene.bf && (stage === 'ravine' ? scene.bf.stage === 'ravine' : scene.bf.layout === stage) && zl && zl.active && zl.state.pl;
      if (!here) { fb.textContent = `Loading the ${title}…`; loadScene(stage, () => { fb.textContent = 'Ready: press to start the finder in VR'; fb.style.outline = '2px solid #f2c94c'; }); return; } // WebXR needs a fresh press to enter VR
      fb.style.outline = ''; fb.textContent = label;
      qt = new SettingsFinder(S, zl, PRESETS, AR, () => autoBounds(), { ...o, kind, setArt: setArtRows, onHz: () => applyXrRate(), onLog: (t) => qtSend(t, 'finder'), onLeave: () => { if (xrSession) xrSession.end(); },
        onDone: (p) => { saveProfile(p, kind); showSaved(); if (kindOf() === kind) { applyFinderProfile(p); finderOn = true; } if (zl && zl.active) zl.applyRender(); } });
      qtStart = now0(); enterVR();
    });
  };
  finderBtn('qtFinderForestBtn', 'finderClearForest', 'forest', 'woods', 'Woods', { name: 'Woods (Arcade Stage 2)', spots: ['start', 'clearing', 'climb'] });
  finderBtn('qtFinderBtn', 'finderClear', 'terrain', 'ravine', 'Ravine', { name: 'Ravine (Arcade Stage 3)', spots: ['start', 'slot', 'basin'] });
  $('qtCopy').addEventListener('click', async () => { // the clipboard API first; else a selected text area and the older copy command
    const t = $('qtOut').querySelector('pre').textContent, st = $('qtSendSt');
    try { await navigator.clipboard.writeText(t); if (st) st.textContent = 'Copied.'; return; } catch (e) { /* blocked: fall back */ }
    const ta = document.createElement('textarea'); ta.value = t; ta.style.cssText = 'width:100%;height:12em;font:12px monospace'; ta.readOnly = true;
    const old = $('qtOut').querySelector('textarea'); if (old) old.remove(); $('qtOut').appendChild(ta); ta.focus(); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* not supported */ }
    if (st) st.textContent = ok ? 'Copied.' : 'Copy is blocked here: the text below is selected; long-press to copy it, or use Send to Claude.';
  });
  if ($('qtSend')) $('qtSend').addEventListener('click', () => qtSend($('qtOut').querySelector('pre').textContent, 'manual'));
  if ($('qtClose')) $('qtClose').addEventListener('click', () => { $('qtOut').hidden = true; try { localStorage.removeItem('pixtura.questTest'); } catch (e) { /* private mode */ } });
  try { const t = localStorage.getItem('pixtura.questTest'); if (t) { $('qtOut').hidden = false; $('qtOut').querySelector('pre').textContent = t + '\n\n(from the last run)'; } } catch (e) { /* private mode */ }
}

function alertBox(msg) { const d = $('msg'); d.textContent = msg; d.hidden = false; setTimeout(() => { d.hidden = true; }, 5000); }

// ---------------- editor + benchmark
const editorApi = initEditor({ ml, onChange: refreshMaterials });

// ---------------- brushstroke library UI (persisted in this browser)
const BKEY = 'pixtura.brushes.v1';
let brushes = DEFAULT_BRUSHES;
try { const b = JSON.parse(localStorage.getItem(BKEY) || 'null'); if (Array.isArray(b) && b.length) brushes = b; } catch (e) { /* storage unavailable */ }
function drawAtlas() {
  const b = R.setBrushes(brushes), cv = $('brAtlas'), cx = cv.getContext('2d');
  const sc = cv.width / b.W, ramp = ['#000', '#1b1622', '#3b3240', '#5e5157', '#7e6f6d', '#c8a86a', '#bdab95', '#f4e6c8'];
  cx.fillStyle = '#0d0c12'; cx.fillRect(0, 0, cv.width, cv.height);
  for (let y = 0; y < b.H; y++) for (let x = 0; x < b.W; x++) { const r = b.atlas[y * b.W + x]; if (r) { cx.fillStyle = ramp[r]; cx.fillRect(x * sc, y * sc, sc, sc); } }
  $('brInfo').textContent = `${b.count} marks · ${[...new Set(brushes.map((m) => m.kind))].join(', ')}`;
}
function saveBrushes() { try { localStorage.setItem(BKEY, JSON.stringify(brushes)); } catch (e) { /* ignore */ } drawAtlas(); }
drawAtlas();
$('brAdd').addEventListener('click', async () => {
  const png = $('brPng').files[0], js = $('brJson').files[0];
  try {
    if (!png || !js) throw new Error('Choose both a PNG and its metadata JSON.');
    const meta = JSON.parse(await js.text());
    if (!Array.isArray(meta)) throw new Error('Metadata must be a JSON array.');
    brushes = [...brushes, ...(await importBrushPNG(png, meta))]; saveBrushes();
  } catch (e) { $('brInfo').textContent = 'Import failed: ' + e.message; }
});
$('brCopy').addEventListener('click', () => { navigator.clipboard?.writeText(JSON.stringify(brushes, null, 1)).catch(() => {}); });
$('brReset').addEventListener('click', () => { brushes = DEFAULT_BRUSHES; try { localStorage.removeItem(BKEY); } catch (e) { /* ignore */ } drawAtlas(); });
void packBrushes;
bench = initBench({ gl, R, S, desktopViews, cam, PRESETS, isXR: () => !!xrSession, refresh: refreshMaterials });
// Tree Lab panel (Artistic Study 001)
let treeLab = null;
treeLab = initTreeLab({
  root: $('tTree'), ml, S, refresh: refreshMaterials,
  rebuild: () => { rebuildTree(); },
  onApproach: () => {},
  resetView: () => { if (scene.name !== 'tree') switchScene('tree'); resetTreeView(); },
});
$('sceneSel').addEventListener('change', () => { if (scene.name === 'tree') treeLab.setInfo(treeInfo()); });
// scalability probe: n seeded copies of the current tree on a larger ground (evaluation only)
function treeCopies(n) { scene = buildTreeScene(TL, { copies: n }); R.setScene(scene); applySceneSlots(); refreshMaterials(); return { tris: tris() }; }
// Battlefield Lab panel (Phase 1: environmental scalability)
function setPopulation(n) { S.population = n; bfLab && bfLab.setPopulation(n); if (scene.bf) R.bfSetPopulation(n); }
bfLab = initBattlefieldLab({
  root: $('tField'), S, setPopulation,
  enter: () => { if (scene.name !== 'battlefield') loadScene('battlefield'); },
  recommended: () => { setMode(4); setArch('direct'); setAlign(1); },
  biome: { apply: () => loadScene('biome', standInfo) },
  diag: {
    reset: () => { perf.reset(); perfVR.reset(); vrSummary = null; },
    snapshot: () => ({ desktop: perf.stats(), vr: perfVR.stats(), gpuPassMs: R.gpuPassMs || null, drawCalls: R.dc, triangles: Math.round(R.tris), trees: R.bfStats || null, textureBytes: R.texBytesEstimate(), internal: [lastInfo.w, lastInfo.h], opts: S.bfOpt, diag: S.bfDiag, arch: S.arch, mode: S.mode, align: S.align }),
    countFragments: () => {
      if (!scene.bf || !lastInfo.direct) return 'Needs the Battlefield in direct mode.';
      const r = R.bfCountFragments(desktopViews(canvas.width, canvas.height), S), P = r.raster.pixels, f = (c, k) => (c[k] / P).toFixed(2);
      return `per internal pixel (${P.toLocaleString()} px):<br>rasterised: ground ${f(r.raster, 'ground')} · bark ${f(r.raster, 'bark')} · leaves ${f(r.raster, 'leaves')}<br>` +
        `kept: ground ${f(r.out, 'ground')} · bark ${f(r.out, 'bark')} · leaves ${f(r.out, 'leaves')}${scene.bf.understoryOn ? ` · understory ${f(r.out, 'understory')} (rasterised ${f(r.raster, 'understory')})` : ''} · covered ${(r.out.covered / P * 100).toFixed(0)} %`;
    },
  },
});
// the grown stand, in figures (Battlefield biomes)
function standInfo() {
  const b = scene.bf; if (!b || !bfLab) return;
  if (!b.biome) { bfLab.setStand(`${b.trees.length} trees · ${b.protos.length} prototypes (the deciduous reference)`); return; }
  const by = {}; for (const t of b.trees) { const k = b.protos[t.variant].species; by[k] = (by[k] || 0) + 1; }
  const live = b.trees.filter((t) => !t.log).length, ha = 96 * 96 / 1e4;
  bfLab.setStand(`${live} trees (${Math.round(live / ha)} / ha over the map) + ${by.log || 0} fallen logs · crown cover ${Math.round(b.stand.cover * 100)} % (target ${Math.round(b.biome.canopy * 100)} %)<br>` +
    Object.entries(by).filter(([k]) => k !== 'log').map(([k, n]) => `${k} ${n}`).join(' · ') + `<br>${b.protos.length} prototypes · ${b.nCards.toLocaleString()} cards · atlas ${b.atlas.w}×${b.atlas.h}${b.imp.ok === false ? ' · impostors off (too large for tall conifers)' : ''}`);
}
const ugLab = initUnderstoryLab({
  root: $('tUnder'), S,
  enter: () => { S.bfOpt.understory = true; if (scene.name !== 'forest') loadScene('forest'); },
  baseline: () => { S.bfOpt.understory = false; const c = $('bf_understory'); if (c) c.checked = false; if (scene.name !== 'forest') loadScene('forest'); },
});

// ---------------- atmospheric sound (experiment, off by default)
// The listener is the head; the feet are on the ground below it (only when standing on it). Runs after the frame is
// submitted, outside the measured render work. Any other test or benchmark pauses it: the audio context is suspended
// and nothing is ticked, so those measurements are made without sound processing.
const atmoTrig = { prev: false };
function atmoHud(lines) {
  if (atmo.state === 'on' && !(qt && (qt.active || qt.done))) { const s = atmo.stats(); if (s) lines.push(`M sound: ${s.zone} · ${s.voices}/${s.maxVoices} voices · life ${Math.round(s.life * 100)} %`.slice(0, 50)); }
  return lines;
}
function atmoStep(xr) {
  if (!atmo.on) return;
  const busy = (qt && qt.mode !== 'atmo') || (bench && bench.running);
  if (busy) { if (atmo.state === 'on') { atmo.pause(); atmoTestPaused = true; } return; }
  if (atmoTestPaused) { atmoTestPaused = false; if (!(qt && qt.mode === 'atmo')) atmo.resume(); }
  if (atmo.state !== 'on' || !scene.bf) return;
  let pos, fwd, up;
  if (xr) {
    const pm = m4.fromYawPitch(player.pos, player.yaw, 0), H = m4.mul(pm, new Float32Array(xr.pose.transform.matrix));
    pos = [H[12], H[13], H[14]]; fwd = [-H[8], -H[9], -H[10]]; up = [H[4], H[5], H[6]];
    if (qt && qt.mode === 'atmo') for (const src of xr.session.inputSources) { // the Atmosphere check: point with the right controller, pull the trigger
      if (src.handedness !== 'right' || !src.gamepad) continue;
      const b = !!(src.gamepad.buttons[0] && src.gamepad.buttons[0].pressed);
      if (b && !atmoTrig.prev) { const rp = xr.xf.getPose(src.targetRaySpace, xrRef); if (rp) { const M = m4.mul(pm, new Float32Array(rp.transform.matrix)); qt.aim([M[12], M[13], M[14]], [-M[8], -M[9], -M[10]]); } }
      atmoTrig.prev = b;
    }
  } else {
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    pos = [...cam.pos]; fwd = [-sy * cp, sp, -cy * cp]; up = [sy * sp, cp, cy * sp];
  }
  const g = scene.height ? scene.height(pos[0], pos[2]) : pos[1] - 1.7, feet = pos[1] - g < 2.6 ? [pos[0], g, pos[2]] : null;
  atmo.tick({ pos, fwd, up }, feet, S);
}
soundLab = initSoundLab({ root: $('tSound'), atmo,
  toggle: (on) => {
    if (!on) { atmo.disable(); return; }
    if (!scene.bf || (scene.bf.layout !== 'forest' && scene.bf.layout !== 'village' && scene.bf.layout !== 'woods' && scene.bf.stage !== 'ravine')) { // a scene without sound: say so, stay here
      atmo.status = 'Atmospheric sound runs in the Forest Walk, the Zombie Lab and the Arcade stages: open one of them, then turn it on.'; if (soundLab) soundLab.setOn(false); return; }
    atmo.enable(scene, R, S).then((ok) => { if (!ok && soundLab) soundLab.setOn(false); });
  },
  snap: () => atmo.snap(), reset: () => atmo.reset() });
zl = initZombieLab({ root: $('tZombie'), S, R, atmo, player, cam, keys, canvas, AR, scene: () => scene,
  saveLog: (text) => saveForClaude(text, 'arcade'), // the stage log (Arcade Campaign): where a stage stands, saved when you leave VR, finish, or make no progress for 2 minutes
  setMode, setArch, setAlign, setPopulation, setCtl: setSlider, open: () => switchScene('zombie'), load: () => loadScene('zombie'), loadCampaign: (stage = 'village') => loadScene(stage), quit: () => switchScene('forest'), inVR: () => !!xrSession,
  syncCheck: (id, v) => { const e = $(id); if (e && e.checked !== !!v) { e.checked = !!v; e.dispatchEvent(new Event('change')); } },
  finderProfile: () => loadProfile(kindOf()), // the settings finder's result for this headset and the scene's map type
  getCheck: (id) => !!($(id) && $(id).checked),
  syncSelect: (id, v) => { const e = $(id); if (e && e.value !== v) { e.value = v; e.dispatchEvent(new Event('change')); } },
  soundOn: () => soundLab && soundLab.setOn(true), soundOff: () => soundLab && soundLab.setOn(false),
  perfInfo: () => { const st = (xrSession ? perfVR : perf).stats(), f = (v) => (v == null ? '–' : v.toFixed(1));
    return { fps: xrSession ? S.fps : fps, frame: `${f(st.interval.avg)} ms avg, ${f(st.interval.p95)} p95, ${Math.round(st.missed72 * 100)} % of 72 Hz frames missed`, cpu: st.cpu.avg != null ? st.cpu.avg : cpuMs, gpu: R.timerExt ? `${R.gpuMs.toFixed(2)} ms` : 'no timer here', internal: `${lastInfo.w}×${lastInfo.h}` }; } });
tl = initTerrainLab({ root: $('tTerrain'), R, S, cam, player, keys, scene: () => scene, open: () => switchScene('terrain'), load: () => loadScene('terrain'), inVR: () => !!xrSession, setPopulation });
builder = makeBuilder({ tl, R, player, m4 });
setInterval(() => { if (simPaused) return; const tab = $('tSound'); if (soundLab) soundLab.update(tab && !tab.hidden); }, 250);
$('pauseBtn').addEventListener('click', () => setPaused(!simPaused));
$('pausedVeil').addEventListener('click', () => setPaused(false));
// any other control (VR, the tests, the panel's settings) resumes first, so nothing runs against a stopped page
document.addEventListener('click', (e) => { if (!simPaused) return; const b = e.target.closest('button, input, select, label'); if (b && !b.closest('#pauseBtn, #panelToggle, #pausedVeil')) setPaused(false); }, true);
document.addEventListener('change', () => { if (simPaused) setPaused(false); }, true);
$('pausedVeil').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPaused(false); } });
if ($('qtAtmoBtn')) { // Atmosphere check: cost, direction, places, time and weather, cause and effect (sound experiment)
  $('qtAtmoBtn').disabled = $('vrBtn').disabled;
  if (navigator.xr && navigator.xr.isSessionSupported) navigator.xr.isSessionSupported('immersive-vr').then((ok) => { $('qtAtmoBtn').disabled = !ok; }).catch(() => {});
  $('qtAtmoBtn').addEventListener('click', () => {
    if (xrSession) return;
    if (!scene.bf || !(scene.presets && scene.presets.glade) || scene.bf.biome) { loadScene('forest', () => { $('qtAtmoBtn').textContent = 'Forest Walk loaded: press again'; }); return; }
    $('qtAtmoBtn').textContent = 'Atmosphere check (5 min)';
    atmoCheckWasOff = !atmo.on; if (!atmo.on) { atmo.enable(scene, R, S); soundLab.setOn(true); } // in the click: the audio context needs a user gesture
    qt = new AtmoCheck(S, qtPlace, atmo, (k) => PRESETS[k]); qtStart = now0(); enterVR();
  });
}
const appApi = { loadScene, SettingsFinder, loadProfile, saveProfile, kindOf: () => kindOf(), zl: () => zl, tl: () => tl, builder: () => builder, atmo, AtmoCheck, AR, autoBounds, adaptLines, perf, perfVR, perfSummary, setPopulation, treeCopies, bench: () => bench, S, cam, R, ml, setMode, refreshMaterials, switchScene, rebuildTree, TL, resetTreeView, orbitApply, scene: () => scene, keys, player };
const bootEl = document.getElementById('boot'); if (bootEl) bootEl.remove(); // the page's own "loading code" panel
// the first scene loads with the progress bar; window.__app (tests, tools) appears once it is ready
(initialScene !== 'castle' ? loadScene(initialScene) : Promise.resolve()).then(() => {
  if (initialScene === 'tree') treeLab.setInfo(treeInfo());
  standInfo();
  window.__app = appApi;
});
