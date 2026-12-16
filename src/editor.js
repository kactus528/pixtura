// Artistic material editor: browse the library, edit palettes and grammar parameters,
// derive variants that inherit from a parent, bind materials to scene slots, import/export JSON.
import { PARAMS, FAMILY_LABELS, FAMILY_NAMES, STRUCTURES } from './materials.js';
import { SLOT_NAMES, NSLOT, SLOT } from './scene.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function initEditor({ ml, onChange }) {
  const $ = (id) => document.getElementById(id);
  const root = $('matEditor');
  let cur = 'castleMasonry', pending = false;
  const changed = () => { ml.save(); if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; onChange(); }); };

  function options(sel, filter = () => true) {
    return Object.entries(ml.lib).filter(([id, m]) => filter(id, m))
      .sort((a, b) => (a[1].name || a[0]).localeCompare(b[1].name || b[0]))
      .map(([id, m]) => `<option value="${esc(id)}"${id === sel ? ' selected' : ''}>${esc(m.name || id)}</option>`).join('');
  }
  const descendants = (id) => { const out = new Set([id]); let grew = true; while (grew) { grew = false; for (const [k, m] of Object.entries(ml.lib)) if (m.parent && out.has(m.parent) && !out.has(k)) { out.add(k); grew = true; } } return out; };

  function render() {
    const m = ml.lib[cur], r = ml.resolve(cur);
    const fam = FAMILY_NAMES[r.params.family | 0] || 'overlay';
    const labels = FAMILY_LABELS[fam] || {};
    const used = Object.entries(ml.slots).filter(([, id]) => id === cur).map(([s]) => SLOT_NAMES[s]);
    const desc = descendants(cur);
    const chain = []; let p = m.parent; while (p && ml.lib[p] && chain.length < 10) { chain.push(ml.lib[p].name || p); p = ml.lib[p].parent; }
    root.innerHTML = `
      <label class="row"><span>Material</span><select id="meSel">${options(cur)}</select></label>
      <div class="btnrow">
        <button id="meDerive" type="button">New variant of this</button>
        <button id="meDel" type="button" ${ml.lib[cur] && !isDefault(cur) ? '' : 'disabled'}>Delete</button>
      </div>
      <label class="row"><span>Name</span><input id="meName" value="${esc(m.name || cur)}"></label>
      ${m.overlay ? '<p class="note">Interaction palette used by material rules (moss, snow, rust…).</p>' : `
      <label class="row"><span>Inherits from</span><select id="mePar"><option value="">— none (root) —</option>${options(m.parent, (id) => !desc.has(id))}</select></label>
      <p class="note">${chain.length ? 'Chain: ' + esc(chain.join(' → ')) + '. ' : ''}Family: <b>${esc(fam)}</b>. ${used.length ? 'Used by: ' + esc(used.join(', ')) : 'Not bound to a scene slot.'}</p>`}
      <h4>Palette ramp <small>shadow → highlight${ml.isOwn(cur, 'palette') ? '' : ' · inherited'}</small></h4>
      <div class="pal">${r.palette.map((c, i) => `<input type="color" data-pi="${i}" value="${esc(c)}" aria-label="Ramp colour ${i}">`).join('')}</div>
      ${m.parent && ml.isOwn(cur, 'palette') ? '<button type="button" class="link" id="mePalReset">Use parent palette</button>' : ''}
      ${m.overlay ? '' : `<h4>Visual grammar <small>bold = set here, plain = inherited</small></h4>
      <div class="params">${PARAMS.filter(([k]) => k !== 'family').map(([k, label, min, max, step]) => {
        const own = ml.isOwn(cur, k), v = r.params[k] ?? 0;
        return `<label class="prm${own ? ' own' : ''}"><span>${esc(labels[k] || label)}${own && m.parent ? ` <button type="button" class="link" data-reset="${k}" title="Revert to inherited value">revert</button>` : ''}</span>
          <input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${v}"><output>${(+v).toFixed(step < 1 ? 2 : 0)}</output></label>${k === 'extra' ? '</div><h4>Structure · hierarchy · composition <small>' + esc(STRUCTURES[Math.round(r.params.structure ?? 0)] || '') + '</small></h4><div class="params">' : ''}`;
      }).join('')}</div>`}`;
    $('meSel').onchange = (e) => { cur = e.target.value; render(); };
    $('meDerive').onclick = () => { cur = ml.derive(cur); render(); renderSlots(); };
    $('meDel').onclick = () => { if (ml.remove(cur)) { cur = 'castleMasonry'; render(); renderSlots(); changed(); } };
    $('meName').onchange = (e) => { ml.lib[cur].name = e.target.value.slice(0, 60); render(); renderSlots(); ml.save(); };
    if ($('mePar')) $('mePar').onchange = (e) => { const v = e.target.value; if (v) ml.lib[cur].parent = v; else { const r2 = ml.resolve(cur); ml.lib[cur] = { name: ml.lib[cur].name, palette: r2.palette, params: r2.params }; } render(); changed(); };
    if ($('mePalReset')) $('mePalReset').onclick = () => { delete ml.lib[cur].palette; render(); changed(); };
    root.querySelectorAll('[data-pi]').forEach((el) => el.addEventListener('input', () => {
      const pal = [...ml.resolve(cur).palette]; pal[+el.dataset.pi] = el.value; ml.lib[cur].palette = pal; changed();
    }));
    root.querySelectorAll('[data-pi]').forEach((el) => el.addEventListener('change', render));
    root.querySelectorAll('input[data-k]').forEach((el) => {
      el.addEventListener('input', () => {
        const k = el.dataset.k; (ml.lib[cur].params ||= {})[k] = parseFloat(el.value);
        el.nextElementSibling.textContent = (+el.value).toFixed(+el.step < 1 ? 2 : 0);
        el.closest('.prm').classList.add('own'); changed();
      });
      el.addEventListener('change', render);
    });
    root.querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); delete ml.lib[cur].params[b.dataset.reset]; render(); changed(); }));
  }
  const isDefault = (id) => ['stone', 'castleMasonry', 'towerAshlar', 'limestone', 'granite', 'ruins', 'naturalRock', 'carvedTrim', 'grass', 'meadow', 'meadowGrass', 'dryGrass', 'dirt', 'path', 'looseSoil', 'sand', 'wood', 'timber', 'polished', 'bark', 'shingles', 'metal', 'iron', 'steel', 'bronze', 'gold', 'water', 'foliage', 'oak', 'pine', 'fire', 'polygonal', 'cyclopean', 'strataCliff', 'carvedFrieze', 'moss', 'snow', 'ice', 'rust', 'patina', 'soot', 'foam', 'flowers', 'weathered', 'dryLeaf'].includes(id);

  function renderSlots() {
    const box = $('slotEditor');
    box.innerHTML = [...Array(NSLOT).keys()].filter((s) => s !== SLOT.SKY && s !== SLOT.TERRAIN).map((s) =>
      `<label class="row"><span>${esc(SLOT_NAMES[s])}</span><select data-slot="${s}">${options(ml.slots[s], (id, m) => !m.overlay)}</select></label>`).join('');
    box.querySelectorAll('[data-slot]').forEach((el) => el.addEventListener('change', () => { ml.slots[el.dataset.slot] = el.value; render(); changed(); }));
  }

  $('meCopy').onclick = async () => {
    const txt = ml.exportJSON(), ta = $('meJson');
    ta.value = txt;
    try { await navigator.clipboard.writeText(txt); $('meNote').textContent = 'Library copied to clipboard.'; }
    catch (e) { ta.select(); $('meNote').textContent = 'Clipboard blocked: the JSON is selected in the box below; copy it manually.'; }
  };
  $('meImport').onclick = () => {
    try { ml.importJSON($('meJson').value); cur = 'castleMasonry'; render(); renderSlots(); changed(); $('meNote').textContent = 'Library imported.'; }
    catch (e) { $('meNote').textContent = 'Import failed: ' + e.message; }
  };
  $('meReset').onclick = () => { ml.reset(); cur = 'castleMasonry'; render(); renderSlots(); changed(); $('meNote').textContent = 'Library reset to defaults.'; };
  render(); renderSlots();
  return { refreshSlots: renderSlots };
}
