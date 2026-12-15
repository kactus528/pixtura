// Battlefield Lab panel (Phase 1): population, component toggles and live cost figures.
import { BF, BF_PROTOS, BIOMES, SPECIES_KEYS, SPECIES_NAMES, biomeOf } from './battlefield.js';

export const BF_OPTS = { ground: true, bark: true, leaves: true, sky: true, cull: true, lod: true, inst: true, vary: true, interior: true, clusters: true, tight: 'near', tightClu: 'near', leafBrush: true, rootFit: true, understory: true, imp: false, reference: false, skyLast: true, earlyCut: false, cellShade: false, cellDbg: false, fullClear: true, idxCards: true, idxBark: true, spec: true, vis: false, visAgg: false, vimp: false, vimpAgg: false, vimpRelight: false, vec: false, fol: 'adaptive' };
const OFF_BY_DEFAULT = new Set(['imp', 'reference', 'earlyCut', 'cellShade', 'cellDbg', 'fullClear', 'idxCards', 'idxBark', 'spec', 'vis', 'visAgg', 'vimp', 'vimpAgg', 'vimpRelight', 'vec']);
export const CONIFER_LOD = [1, 1.25, 1.5, 2];
const LABELS = {
  vec: 'Experiment: vector impostors ("bake the painting, not the pixels"). Smaller trees become the generator\'s own limbs and foliage masses as flat-toned shapes, simplified with distance (V0 tufts, V1 clumps, V2 masses, V3 crown); the pixel grid is applied at runtime (direct mode, adaptive foliage)',
  vis: 'Baked visibility ("the forest has eyes", phase 1): each 2 m cell draws only the trees that can be seen from around it, hidden-most trees coarser (Forest Walk, population 500; needs the baked table)',
  visAgg: 'Baked visibility, aggressive: trees less than 15 % exposed also one level coarser (visibly coarser background crowns side by side)',
  vimp: 'Experiment: visibility-driven impostors. With baked visibility on, trees the cell rates as obscured become one eye-level sprite (16 directions per tree type), exposed foreground trees stay geometry; conservative distances',
  vimpAgg: 'Impostors, aggressive: the aggressive visibility tiers pick the sprites, and nearer obscured trees qualify',
  vimpRelight: 'Impostors, relight from crown normals between rebakes (measured slightly less accurate than none; sprites always rebake from the live atlas when the light changes)',
  fullClear: 'Fix 1: full clear at the start of the pass (identical image)', idxCards: 'Fix 2: indexed leaf cards (identical image)', idxBark: 'Fix 3: indexed bark (identical image)', spec: 'Fix 4: one shader per pass (identical image)',
  reference: 'Reference mode: the approved build (every performance change below off)', skyLast: 'Performance 1: sky drawn after the forest, only where uncovered (identical image)', earlyCut: 'Performance 2: leaf cut-outs tested before the gravity-cell projection (identical image; no gain measured in software, to test on Quest)',
  rootFit: 'Roots follow the ground: roots and the trunk base bend over the terrain under each tree instead of floating or cutting in', cellShade: 'Experiment: per-art-cell shading (visibility pass with a 32-bit surface id, then the artistic shader once per surface per art cell; Direct mode, gravity pixels)', cellDbg: 'Per-cell view: red = pixel shaded itself, green = copied from its art cell\'s sample',
  ground: 'Ground', bark: 'Tree trunks and branches', leaves: 'Leaf cards', sky: 'Sky',
  cull: 'Frustum culling', lod: 'Level of detail (geometry)', interior: 'Remove buried interior leaf cards', clusters: 'Foliage clusters for smaller trees (direct mode)', leafBrush: 'Brush marks on near leaf cards (direct mode)', understory: 'Understory: ground plants, moss and litter (Forest Walk, direct mode)', tight: 'Tight 8-sided leaf cards on near trees (instead of rectangles)', tightClu: 'Tight 8-sided clusters on near trees', inst: 'GPU instancing (off = one draw per tree)', vary: 'Instance variation (scale, mirror, turn, tint)', imp: 'Impostors for very small trees (direct mode; optional, for aerial views)',
};

export function initBattlefieldLab({ root, S, setPopulation, enter, recommended, diag, biome }) {
  const el = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstChild; };
  root.append(el(`<p class="note">Rolling terrain with dirt paths and open clearings, populated by instances of ${BF_PROTOS.length} baked tree prototypes that share one texture atlas. Nothing moves or turns on its own; <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> and drag to look.</p>`));
  const go = el(`<div class="btnrow"><button type="button" id="bfEnter">Open Battlefield Lab</button><button type="button" id="bfRec">Direct + gravity (recommended)</button></div>`);
  root.append(go);
  go.querySelector('#bfEnter').addEventListener('click', () => enter());
  go.querySelector('#bfRec').addEventListener('click', () => recommended());
  // ---- biomes (conifer study): a preset, then its species mix and stand structure; Apply rebuilds the stand
  root.append(el(`<h3>Biome</h3>`));
  root.append(el(`<p class="note">Biomes grow on the Forest Walk terrain and trail, so walks and measurements compare like with like. The deciduous reference is the Forest Walk itself, unchanged. Species shares are weighted by site (ponderosa on sunny, drier ground; spruce in hollows; Douglas fir on shaded slopes; lodgepole on flats). Density is stocking where trees grow; openings are then cut until the projected crown cover matches the target.</p>`));
  S.biome = S.biome || { preset: 'dense' };
  const bsel = el(`<div class="ctl" style="display:block"><label for="bfBiome" style="display:block">Preset</label><select id="bfBiome" style="width:100%;margin-top:4px">${Object.entries(BIOMES).map(([k, b]) => `<option value="${k}">${b.name}</option>`).join('')}</select></div>`);
  root.append(bsel); const bSel = bsel.querySelector('select'); bSel.value = S.biome.preset || 'dense';
  const sliders = [];
  const slider = (key, label, min, max, step, fmt, get, put) => {
    const d = el(`<div class="ctl"><label>${label}</label><input type="range" min="${min}" max="${max}" step="${step}"><output></output></div>`), i = d.querySelector('input'), o = d.querySelector('output');
    const show = () => { o.textContent = fmt(+i.value); }; i.addEventListener('input', () => { put(+i.value); show(); dirty(); });
    sliders.push(() => { i.value = get(); show(); }); root.append(d);
  };
  const B = () => biomeOf(S.biome), set = (k, v) => { S.biome = { ...S.biome, [k]: v }; }, setMix = (k, v) => { S.biome = { ...S.biome, mix: { ...B().mix, [k]: v } }; };
  root.append(el(`<p class="note" style="margin-bottom:2px">Species distribution (relative shares)</p>`));
  for (const k of SPECIES_KEYS) slider('mix_' + k, SPECIES_NAMES[k], 0, 1, 0.05, (v) => v.toFixed(2), () => B().mix[k] || 0, (v) => setMix(k, v));
  slider('density', 'Tree density', 50, 900, 10, (v) => `${v} / ha`, () => B().density, (v) => set('density', v));
  slider('age', 'Mean age', 0, 2, 0.05, (v) => (v < 0.5 ? 'young ' : v < 1.5 ? 'mature ' : 'old ') + v.toFixed(2), () => B().age, (v) => set('age', v));
  slider('ageVar', 'Age variation', 0, 1, 0.05, (v) => v.toFixed(2), () => B().ageVar, (v) => set('ageVar', v));
  slider('canopy', 'Canopy coverage', 0.1, 0.95, 0.01, (v) => `${Math.round(v * 100)} %`, () => B().canopy, (v) => set('canopy', v));
  slider('sprayK', 'Needle spray size', 0.8, 1.6, 0.05, (v) => `× ${v.toFixed(2)} (fewer, larger cards above 1)`, () => B().sprayK || 1, (v) => set('sprayK', v));
  slider('understory', 'Understory density', 0, 2, 0.05, (v) => v.toFixed(2), () => B().understory, (v) => set('understory', v));
  const brow = el(`<div class="btnrow"><button type="button" id="bfBiomeGo">Apply: grow this stand</button><span class="note" id="bfBiomeDirty"></span></div>`); root.append(brow);
  const dirtyEl = brow.querySelector('#bfBiomeDirty'), dirty = () => { dirtyEl.textContent = 'changed: press Apply'; };
  const refresh = () => sliders.forEach((f) => f());
  bSel.addEventListener('change', () => { S.biome = { preset: bSel.value }; refresh(); dirty(); });
  brow.querySelector('#bfBiomeGo').addEventListener('click', () => { dirtyEl.textContent = 'growing…'; setTimeout(() => { biome && biome.apply(); dirtyEl.textContent = ''; }, 30); });
  refresh();
  const standP = el(`<p class="note" id="bfStand" style="font-variant-numeric:tabular-nums"></p>`); root.append(standP);
  const pop = el(`<div class="ctl"><label for="bfPop">Trees</label><select id="bfPop">${BF.populations.map((n) => `<option value="${n}">${n}</option>`).join('')}</select></div>`);
  root.append(pop);
  const popSel = pop.querySelector('select'); popSel.value = String(S.population);
  popSel.addEventListener('change', () => setPopulation(+popSel.value));
  const folM = el(`<div class="ctl"><label for="bfFol">Tree detail</label><select id="bfFol"><option value="adaptive">By projected size (clusters)</option><option value="classic">By distance (Phase 1 tiers)</option></select></div>`);
  root.append(folM); const folSel = folM.querySelector('select'); folSel.value = S.bfOpt.fol || 'adaptive';
  folSel.addEventListener('change', () => { S.bfOpt.fol = folSel.value; });
  const bias = el(`<div class="ctl"><label for="bfBias">Detail bias</label><select id="bfBias"><option value="0.6">less detail (0.6)</option><option value="0.8">0.8</option><option value="1">standard</option><option value="1.3">1.3</option><option value="1.7">more detail (1.7)</option></select></div>`);
  root.append(bias); const biasSel = bias.querySelector('select'); biasSel.value = String(S.bfLodBias || 1);
  const applyBias = () => { const k = +biasSel.value; S.bfLodBias = k; S.bfLod = { ...BF.lod, fol: BF.lod.fol.map((x) => x * k), bark: BF.lod.bark.map((x) => x * k), imp: BF.lod.imp * k }; };
  biasSel.addEventListener('change', applyBias); applyBias();
  const cl = el(`<div class="ctl"><label for="bfConLod">Conifer detail</label><select id="bfConLod"><option value="1">same as broadleaf</option><option value="1.25">plates a little sooner (1.25)</option><option value="1.5">plates sooner (1.5)</option><option value="2">plates much sooner (2)</option></select></div>`);
  root.append(cl); const clSel = cl.querySelector('select'); clSel.value = String(S.bfOpt.coniferLod || 1);
  clSel.addEventListener('change', () => { S.bfOpt.coniferLod = +clSel.value; });
  const impD = el(`<div class="ctl"><label for="bfImpD">Impostors from</label><select id="bfImpD">${BF.imp.dists.map((d) => `<option value="${d}">${d} m</option>`).join('')}</select></div>`);
  root.append(impD); const impSel = impD.querySelector('select'); S.bfImpDist = S.bfImpDist || BF.imp.dist; impSel.value = String(S.bfImpDist);
  impSel.addEventListener('change', () => { S.bfImpDist = +impSel.value; });
  root.append(el(`<h3>Components</h3>`));
  for (const k of Object.keys(BF_OPTS)) {
    if (k === 'fol') continue;
    const d = el(`<label class="chk"><input type="checkbox" id="bf_${k}">${LABELS[k]}</label>`);
    const c = d.querySelector('input'); c.checked = OFF_BY_DEFAULT.has(k) ? S.bfOpt[k] === true : S.bfOpt[k] !== false;
    c.addEventListener('change', () => { S.bfOpt[k] = c.checked && (k === 'tight' || k === 'tightClu') ? 'near' : c.checked; });
    root.append(d);
  }
  root.append(el(`<h3>This frame</h3>`));
  const stats = el(`<p class="note" id="bfStats" style="font-variant-numeric:tabular-nums">—</p>`); root.append(stats);
  root.append(el(`<p class="note">Direct mode (material grammar → Direct) bakes the shared atlas once (${BF_PROTOS.length} prototypes × 6 art levels) and the ground once per population; the two fine ground layers then follow you, refreshed in thin strips. Other modes render the same instanced geometry with their usual per-pixel shading, for comparison. Tree detail by projected size: full leaf cards (buried interior cards removed) while a tree is large in view, then clusters baked from 2, 4 and 10 cards as it shrinks; bark simplifies the same way. Levels are chosen once for both eyes, with a margin so trees do not flicker at a boundary. VR: left stick click steps the tree population; right stick click switches tree detail between projected size and the Phase 1 distance tiers.</p>`));
  // ---- performance diagnostics
  root.append(el(`<h3>Performance</h3>`));
  const perfP = el(`<p class="note" id="bfPerf" style="font-variant-numeric:tabular-nums;font-family:ui-monospace,monospace;font-size:12px">—</p>`); root.append(perfP);
  const pb = el(`<div class="btnrow"><button type="button" id="bfPerfReset">Reset statistics</button><button type="button" id="bfPerfCopy">Copy as JSON</button><button type="button" id="bfFrag">Count fragments</button></div>`); root.append(pb);
  pb.querySelector('#bfPerfReset').addEventListener('click', () => diag.reset());
  pb.querySelector('#bfPerfCopy').addEventListener('click', () => navigator.clipboard?.writeText(JSON.stringify(diag.snapshot(), null, 1)).catch(() => {}));
  const fragP = el(`<p class="note" id="bfFragOut" style="font-variant-numeric:tabular-nums"></p>`);
  pb.querySelector('#bfFrag').addEventListener('click', () => { fragP.innerHTML = diag.countFragments(); });
  root.append(fragP);
  const hudC = el(`<label class="chk"><input type="checkbox" id="bfHud">Text panel under the VR frame-rate meter (left grip shows the meter)</label>`); root.append(hudC);
  hudC.querySelector('input').checked = S.hud !== false; hudC.querySelector('input').addEventListener('change', (e) => { S.hud = e.target.checked; });
  root.append(el(`<h3>Diagnostics</h3>`));
  root.append(el(`<p class="note">Each switch removes one part of the frame so its share of the cost can be read from the statistics above.</p>`));
  S.bfDiag = S.bfDiag || { leafTiers: 255, barkTiers: 7, freezeStrips: false };
  const force = el(`<div class="ctl"><label for="bfForce">Force foliage level</label><select id="bfForce"><option value="">automatic</option><option value="0">full cards</option><option value="1">clusters 50 %</option><option value="2">clusters 25 %</option><option value="3">clusters 10 %</option><option value="4">impostor</option></select></div>`);
  root.append(force); const forceSel = force.querySelector('select');
  forceSel.addEventListener('change', () => { S.bfDiag.forceLevel = forceSel.value === '' ? null : +forceSel.value; });
  const vecF = el(`<div class="ctl"><label for="bfVecLv">Vector impostor level</label><select id="bfVecLv"><option value="">automatic</option><option value="-1">real tree</option><option value="0">V0 tufts</option><option value="1">V1 clumps</option><option value="2">V2 masses</option><option value="3">V3 crown</option></select></div>`);
  root.append(vecF); const vecSel = vecF.querySelector('select');
  vecSel.addEventListener('change', () => { S.bfDiag.forceVec = vecSel.value === '' ? null : +vecSel.value; });
  for (const [key, label, names] of [['leafTiers', 'Foliage', ['tier 1', 'tier 2', 'tier 3', 'impostor', 'full', '50 %', '25 %', '10 %']], ['barkTiers', 'Bark', ['near', 'mid', 'far']]]) {
    const row = el(`<div class="ctl"><label>${label} levels drawn</label><span></span></div>`), sp = row.querySelector('span');
    names.forEach((n, t) => {
      const l = el(`<label class="chk" style="display:inline-flex;margin-right:10px"><input type="checkbox">${n}</label>`), c = l.querySelector('input');
      c.checked = !!(S.bfDiag[key] >> t & 1); c.addEventListener('change', () => { S.bfDiag[key] = c.checked ? S.bfDiag[key] | (1 << t) : S.bfDiag[key] & ~(1 << t); });
      sp.append(l);
    });
    root.append(row);
  }
  const fz = el(`<label class="chk"><input type="checkbox">Freeze the moving ground layers (no strip refresh while walking)</label>`); root.append(fz);
  fz.querySelector('input').addEventListener('change', (e) => { S.bfDiag.freezeStrips = e.target.checked; });
  return {
    setImp: (on) => { const c = root.querySelector('#bf_imp'); if (c) c.checked = on; },
    setFol: (m) => { folSel.value = m; },
    setPerf: (t) => { perfP.innerHTML = t; },
    setPopulation: (n) => { popSel.value = String(n); },
    setPopulations: (list, n) => { popSel.innerHTML = list.map((x) => `<option value="${x}">${x}</option>`).join(''); popSel.value = String(n); },
    setStats: (t) => { stats.innerHTML = t; },
    setStand: (t) => { standP.innerHTML = t; },
  };
}
