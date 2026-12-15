// Understory Lab panel (Forest Walk): layers, ecological controls, drawing controls, debug views and live figures.
// Ecological controls regenerate the placement (a fraction of a second) and rebake the ground; drawing controls are free.
export const UG_DEBUG = [['0', 'off (normal view)'], ['40', 'Sunlight at the ground'], ['41', 'Soil moisture'], ['42', 'Suitability (yellow grass, green fern, blue broadleaf, violet moss)'],
  ['43', 'Plant cover (paths light grey)'], ['44', 'Plant detail level (red finest → blue coarsest)'], ['45', 'Plant families (yellow grass, green fern, blue broadleaf)']];
const ECO = [ // key, label, min, max, step, format
  ['density', 'Density', 0, 2, 0.05, (v) => `${(+v).toFixed(2)}×`],
  ['clustering', 'Clustering (colonies ↔ scattered)', 0, 1, 0.05, (v) => (+v).toFixed(2)],
  ['diversity', 'Diversity within a colony', 0, 1, 0.05, (v) => (+v).toFixed(2)],
  ['moisture', 'Moisture', -0.4, 0.4, 0.02, (v) => (v > 0 ? '+' : '') + (+v).toFixed(2)],
  ['canopy', 'Canopy influence (shade)', 0, 1.5, 0.05, (v) => (+v).toFixed(2)],
  ['sizeVar', 'Plant size variation', 0, 1.5, 0.05, (v) => (+v).toFixed(2)],
];
const DRAW = [
  ['wind', 'Wind response (× scene wind)', 0, 2, 0.05, (v) => (+v).toFixed(2)],
  ['detail', 'Artistic detail', 0.5, 2, 0.05, (v) => (+v).toFixed(2)],
  ['lod', 'LOD distance', 0.5, 2, 0.05, (v) => `${(+v).toFixed(2)}×`],
];
const LAYERS = [['grass', 'Grasses'], ['fern', 'Ferns'], ['herb', 'Broadleaf ground cover'], ['moss', 'Moss (baked into the ground)'], ['litter', 'Leaf litter (baked into the ground)']];

export function initUnderstoryLab({ root, S, enter, baseline }) {
  const el = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstChild; };
  root.append(el(`<p class="note">The forest floor grows from its surroundings: light under the canopy, soil moisture, slope, root zones, paths and prevailing wind decide where each plant family can live, and plants form colonies with quiet ground between them. Direct mode only.</p>`));
  const go = el(`<div class="btnrow"><button type="button">Open Forest Walk</button><button type="button">Baseline (no understory)</button></div>`); root.append(go);
  go.children[0].addEventListener('click', () => enter());
  go.children[1].addEventListener('click', () => baseline());
  const master = el(`<label class="chk"><input type="checkbox">Understory on</label>`); root.append(master);
  const mc = master.querySelector('input'); mc.checked = S.bfOpt.understory !== false;
  mc.addEventListener('change', () => { S.bfOpt.understory = mc.checked; const c = document.getElementById('bf_understory'); if (c) c.checked = mc.checked; });
  root.append(el(`<h3>Layers</h3>`));
  for (const [k, label] of LAYERS) {
    const d = el(`<label class="chk"><input type="checkbox">${label}</label>`), c = d.querySelector('input'); c.checked = S.ug.layers[k] !== false;
    c.addEventListener('change', () => { S.ug.layers = { ...S.ug.layers, [k]: c.checked }; }); root.append(d);
  }
  const slider = ([k, label, mn, mx, st, fmt], live) => {
    const id = 'ug_' + k, d = el(`<div class="ctl"><label for="${id}">${label}</label><output></output><input id="${id}" type="range" min="${mn}" max="${mx}" step="${st}"></div>`);
    const inp = d.querySelector('input'), out = d.querySelector('output'); inp.value = S.ug[k]; out.textContent = fmt(S.ug[k]);
    inp.addEventListener('input', () => { out.textContent = fmt(inp.value); if (live) S.ug[k] = +inp.value; });
    inp.addEventListener('change', () => { S.ug = { ...S.ug, [k]: +inp.value }; });
    root.append(d);
  };
  root.append(el(`<h3>Ecology</h3>`));
  root.append(el(`<p class="note">These regenerate the placement and rebake the ground when released.</p>`));
  ECO.forEach((c) => slider(c, false));
  const seed = el(`<div class="ctl"><label for="ugSeed">Procedural seed</label><output></output><div class="btnrow" style="grid-column:1/-1"><button type="button">−</button><button type="button">+</button><button type="button">Random</button></div></div>`);
  const so = seed.querySelector('output'), setSeed = (v) => { S.ug = { ...S.ug, seed: Math.max(1, v | 0) }; so.textContent = S.ug.seed; };
  so.textContent = S.ug.seed; const bs = seed.querySelectorAll('button');
  bs[0].addEventListener('click', () => setSeed(S.ug.seed - 1)); bs[1].addEventListener('click', () => setSeed(S.ug.seed + 1)); bs[2].addEventListener('click', () => setSeed(1 + Math.floor(Math.random() * 9999)));
  root.append(seed);
  root.append(el(`<h3>Drawing</h3>`));
  DRAW.forEach((c) => slider(c, true));
  root.append(el(`<h3>Debug views</h3>`));
  const dv = el(`<div class="ctl"><label for="ugDbg">View</label><select id="ugDbg">${UG_DEBUG.map(([v, n]) => `<option value="${v}">${n}</option>`).join('')}</select></div>`); root.append(dv);
  const ds = dv.querySelector('select'); ds.addEventListener('change', () => { S.debug = +ds.value; });
  root.append(el(`<h3>This frame</h3>`));
  const stats = el(`<p class="note" style="font-variant-numeric:tabular-nums">—</p>`); root.append(stats);
  root.append(el(`<p class="note">Rendering cost: the Battlefield tab's GPU segments include an "understory" segment, and "Count fragments" reports understory fragments separately. Plants are drawn only where they are at least a few art pixels tall; beyond that the ground under each colony is painted in the colony's colours, so the floor keeps its composition into the distance.</p>`));
  return { setStats: (t) => { stats.innerHTML = t; }, setDebug: (d) => { ds.value = UG_DEBUG.some(([v]) => +v === d) ? String(d) : '0'; } };
}
