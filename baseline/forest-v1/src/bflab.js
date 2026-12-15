// Battlefield Lab panel (Phase 1): population, component toggles and live cost figures.
import { BF, BF_PROTOS } from './battlefield.js';

export const BF_OPTS = { ground: true, bark: true, leaves: true, sky: true, cull: true, lod: true, inst: true, vary: true, interior: true, clusters: true, tight: 'near', tightClu: 'near', leafBrush: true, imp: false, fol: 'adaptive' };
const OFF_BY_DEFAULT = new Set(['imp']);
const LABELS = {
  ground: 'Ground', bark: 'Tree trunks and branches', leaves: 'Leaf cards', sky: 'Sky',
  cull: 'Frustum culling', lod: 'Level of detail (geometry)', interior: 'Remove buried interior leaf cards', clusters: 'Foliage clusters for smaller trees (direct mode)', leafBrush: 'Brush marks on near leaf cards (direct mode)', tight: 'Tight 8-sided leaf cards on near trees (instead of rectangles)', tightClu: 'Tight 8-sided clusters on near trees', inst: 'GPU instancing (off = one draw per tree)', vary: 'Instance variation (scale, mirror, turn, tint)', imp: 'Impostors for very small trees (direct mode; optional, for aerial views)',
};

export function initBattlefieldLab({ root, S, setPopulation, enter, recommended, diag }) {
  const el = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstChild; };
  root.append(el(`<p class="note">Rolling terrain with dirt paths and open clearings, populated by instances of ${BF_PROTOS.length} baked tree prototypes that share one texture atlas. Nothing moves or turns on its own; <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> and drag to look.</p>`));
  const go = el(`<div class="btnrow"><button type="button" id="bfEnter">Open Battlefield Lab</button><button type="button" id="bfRec">Direct + gravity (recommended)</button></div>`);
  root.append(go);
  go.querySelector('#bfEnter').addEventListener('click', () => enter());
  go.querySelector('#bfRec').addEventListener('click', () => recommended());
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
  };
}
