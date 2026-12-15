// visibility potential: at the study spots (Quest-sized stereo, reference settings), visible pixels per drawn tree from
// a tree-id pass with the image's own cut-outs, and the share of triangles held by trees that are hidden or nearly hidden
process.env.SCENE = 'forest'; process.env.EW = process.env.EW || '1440'; process.env.EH = process.env.EH || '1584';
const fs = require('fs');
const { open } = require('../cell/pf_lib_r.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/vis';
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { b, p, logs } = await open(500);
  const res = await p.evaluate(() => {
    const a = window.__app, S = a.S, R = a.R, PF = window.__pf, PR = R.scene.presets, bf = R.scene.bf, out = {};
    S.bfOpt = { ...S.bfOpt, imp: false }; S.rtRows = 0; S.lodRows = 0; R.bfIds = true; S.treeIdProbe = true;
    const triOf = (e) => { const [i, t, , , f] = e, pr = bf.protos[bf.trees[i].variant], F = pr.fol; let lt = 0;
      if (f >= 5) lt = F.levelRange[f - 5].count * 2; else if (f === 4) lt = F.idxCount * 2; else if (f !== 3) lt = pr.tiers[f].cards * 2; else lt = 2;
      return { bark: f === 3 ? 0 : pr.tiers[t].count / 3, leaf: lt }; };
    for (const v of ['trail', 'dense', 'glade']) {
      PF.frame(PR[v]); PF.frame(PR[v]);
      const h = R.treeIdHist, list = R.bfFrameList, rows = [];
      for (const e of list) { const tr = triOf(e); rows.push({ px: h[e[0] + 1], d: e[2], f: e[4], ...tr }); }
      const tot = rows.reduce((s, r) => s + r.bark + r.leaf, 0), bins = [0, 20, 100, 400, 1600, 1e12], B = [];
      for (let k = 0; k < bins.length; k++) { const lo = k ? bins[k - 1] : -1, hi = bins[k]; const sel = rows.filter((r) => r.px > lo && r.px <= hi);
        B.push({ range: k ? `${lo + 1}-${hi >= 1e12 ? 'inf' : hi}` : '0', trees: sel.length, triPct: +(100 * sel.reduce((s, r) => s + r.bark + r.leaf, 0) / tot).toFixed(1), leafPct: +(100 * sel.reduce((s, r) => s + r.leaf, 0) / tot).toFixed(1) }); }
      const visPx = rows.reduce((s, r) => s + r.px, 0);
      out[v] = { drawn: rows.length, total: bf.population, triK: Math.round(tot / 1000), treePxPct: +(100 * visPx / R.treeIdPx).toFixed(1), bins: B,
        far: rows.filter((r) => r.d > 25).length, farHidden: rows.filter((r) => r.d > 25 && r.px === 0).length };
    }
    S.treeIdProbe = false; R.bfIds = false; return out;
  });
  fs.writeFileSync(`${OUT}/probe.json`, JSON.stringify(res, null, 1));
  for (const [v, r] of Object.entries(res)) { console.log(`${v}: drawn ${r.drawn}/${r.total} trees, ${r.triK}k tris (instance est.), trees cover ${r.treePxPct}% of pixels, far>25m ${r.far} (hidden ${r.farHidden})`);
    for (const x of r.bins) console.log(`   visible px ${x.range.padEnd(10)} trees ${String(x.trees).padStart(4)}  tris ${String(x.triPct).padStart(5)}%  (leaf ${x.leafPct}%)`); }
  console.log('logs', logs.slice(0, 6)); await b.close();
})();
