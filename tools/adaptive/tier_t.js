// adaptive pixel density in the browser (SwiftShader, Quest-like stereo views): per-tier cost at open and dense views,
// stereo consistency and temporal flicker per tier and across a tier switch, texture allocations while switching, and a
// controller run with an artificial budget across teleports between open terrain and dense forest.
// SCENE=forest|battlefield. SwiftShader times are not Quest times: only their shape (fixed vs scaled part) is used here.
process.env.SCENE = process.env.SCENE || 'forest';
process.env.EW = process.env.EW || '720'; process.env.EH = process.env.EH || '792';
const fs = require('fs');
const { open } = require('../cell/pf_lib_r.js');
const OUT = process.env.OUT || '/tmp/claude-0/s/584321757176/scratchpad/adaptive';
const VIEWS = process.env.SCENE === 'forest' ? { open: 'glade', mid: 'trail', dense: 'dense' } : { open: 'edge', mid: 'path', dense: 'forest' };
(async () => {
  const { b, p, logs } = await open(500);
  const prev = process.env.PART === 'run' ? JSON.parse(fs.readFileSync(`${OUT}/tier_${process.env.SCENE}.json`)).res : null;
  const res = prev || await p.evaluate(({ VIEWS }) => {
    const a = window.__app, S = a.S, R = a.R, gl = R.gl, PF = window.__pf, PR = R.scene.presets, EW = PF.eyes(PR[VIEWS.mid])[0].vp[2], EH = PF.eyes(PR[VIEWS.mid])[0].vp[3];
    // count texture / renderbuffer allocations
    let allocs = 0; const ti = gl.texImage2D.bind(gl), ts = gl.texStorage2D.bind(gl), rs = gl.renderbufferStorage.bind(gl);
    gl.texImage2D = (...x) => { allocs++; return ti(...x); }; gl.texStorage2D = (...x) => { allocs++; return ts(...x); }; gl.renderbufferStorage = (...x) => { allocs++; return rs(...x); };
    const AR = a.AR; AR.cfg.mode = 'locked'; const [mx, mn] = a.autoBounds(EH); const T = AR.ladder(mx, mn);
    const out = { tiers: T, ew: EW, eh: EH, cost: {}, stereo: {}, flick: {}, sw: {} };
    const full = () => { const W = 2 * EW, H = EH, px = new Uint8Array(W * H * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, PF.fb); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return px; };
    // flicker on the displayed image: pixels that differ from both neighbouring frames while those agree
    const flick = (fr) => { const n = fr[0].length / 4; let ch = 0, fl = 0;
      for (let k = 1; k < fr.length; k++) { let c = 0; const A = fr[k - 1], B = fr[k]; for (let i = 0; i < A.length; i += 4) if (A[i] !== B[i] || A[i + 1] !== B[i + 1] || A[i + 2] !== B[i + 2]) c++; ch += c / n; }
      for (let k = 1; k < fr.length - 1; k++) { let c = 0; const A = fr[k - 1], B = fr[k], C = fr[k + 1]; for (let i = 0; i < A.length; i += 4) { if (A[i] === C[i] && A[i + 1] === C[i + 1] && A[i + 2] === C[i + 2] && (A[i] !== B[i] || A[i + 1] !== B[i + 1] || A[i + 2] !== B[i + 2])) c++; } fl += c / n; }
      return { change: +(100 * ch / (fr.length - 1)).toFixed(2), flicker: +(100 * fl / (fr.length - 2)).toFixed(2) }; };
    const fwd = (P, k) => ({ ...P, pos: [P.pos[0] - Math.sin(P.yaw) * 0.04 * k, P.pos[1], P.pos[2] - Math.cos(P.yaw) * 0.04 * k] });
    // stereo: left vs right displayed eye after reprojection is done by cmp_t on the internal image; here a cheaper proxy on
    // the displayed image: the share of cells whose colour matches between eyes at the same world point is measured by
    // cmp_t elsewhere; we report the left-right mean difference of the cell-colour histogram (shift-invariant) per tier
    const hist = (px, x0) => { const h = new Float64Array(64); let n = 0; for (let y = 0; y < EH; y += 2) for (let x = x0; x < x0 + EW; x += 2) { const i = (y * 2 * EW + x) * 4; h[(px[i] >> 6) * 16 + (px[i + 1] >> 6) * 4 + (px[i + 2] >> 6)]++; n++; } return h.map((v) => v / n); };
    const pick = T.filter((r, i) => i % 2 === 0 || i === T.length - 1);
    out.pick = pick;
    for (const [lab, v] of Object.entries(VIEWS)) {
      const P = PR[v]; out.cost[lab] = {}; out.stereo[lab] = {};
      for (const r of pick) {
        S.rtRows = r; PF.frame(P); const ms = []; for (let i = 0; i < 4; i++) ms.push(PF.frame(P).ms); ms.sort((x, y) => x - y);
        out.cost[lab][r] = { ms: +ms[1].toFixed(1), internal: `${R.targets.w}x${R.targets.h}` };
        const px = full(), hl = hist(px, 0), hr = hist(px, EW); out.stereo[lab][r] = +(100 * hl.reduce((t, x, i) => t + Math.abs(x - hr[i]), 0) / 2).toFixed(2);
      }
    }
    // temporal: a slow walk on the trail at each tier; and the same walk with a tier switch in the middle
    for (const r of [pick[0], pick[Math.floor(pick.length / 2)], pick[pick.length - 1]]) {
      S.rtRows = r; const fr = []; for (let k = 0; k < 7; k++) { PF.frame(fwd(PR[VIEWS.mid], k)); fr.push(full()); } out.flick[r] = flick(fr);
    }
    for (const [ra, rb] of [[T[0], T[1]], [T[1], T[3]], [T[0], T[T.length - 1]]]) { // one switch at frame 3 (one tier, two tiers, top to floor)
      const fr = []; for (let k = 0; k < 7; k++) { S.rtRows = k < 3 ? ra : rb; PF.frame(fwd(PR[VIEWS.mid], k)); fr.push(full()); }
      const f = flick(fr), fa = flick(fr.slice(0, 3).concat(fr.slice(2, 3))); out.sw[`${ra}->${rb}`] = f;
    }
    // allocations: cycle between three tiers 60 times with the pool on (keepTargets 3 when rtRows > 0)
    S.rtRows = T[0]; PF.frame(PR[VIEWS.mid]); S.rtRows = T[1]; PF.frame(PR[VIEWS.mid]); S.rtRows = T[2]; PF.frame(PR[VIEWS.mid]);
    const a0 = allocs, t0 = R.targetAllocs; for (let i = 0; i < 60; i++) { S.rtRows = T[i % 3]; PF.frame(PR[VIEWS.mid], false); }
    out.allocCycle3 = { gl: allocs - a0, targets: R.targetAllocs - t0 };
    const a1 = allocs; for (let i = 0; i < 20; i++) { S.rtRows = T[i % 5]; PF.frame(PR[VIEWS.mid], false); } out.allocCycle5 = allocs - a1; // more tiers than the pool keeps: allocates
    const a2 = allocs; for (let i = 0; i < 30; i++) PF.frame(PR[VIEWS.mid], false); out.allocSteady = allocs - a2;
    S.rtRows = 0; AR.cfg.mode = 'manual';
    return out;
  }, { VIEWS });
  console.log(JSON.stringify(res));
  // controller run: real (synced) SwiftShader work, scaled so the open view fits the top tier with a little room and the
  // dense view does not; teleports open -> dense -> open -> mid -> dense -> open, 12 simulated seconds each
  const run = await p.evaluate(({ VIEWS, res, KTOP }) => {
    const a = window.__app, S = a.S, R = a.R, PF = window.__pf, PR = R.scene.presets, AR = a.AR, EH = PF.eyes(PR[VIEWS.mid])[0].vp[3];
    AR.sig = ''; const T = AR.ladder(...a.autoBounds(EH)); // the page's own loop may have rebuilt the ladder for its canvas
    // the cheapest view at the top tier = 80 % of the 72 Hz budget; the run alternates the cheapest and the dearest view
    const top = (l) => res.cost[l][res.pick[0]].ms, labs = Object.keys(res.cost).sort((x, y) => top(x) - top(y)), lo = labs[0], hi = labs[labs.length - 1], md = labs[1];
    const k = (1000 / 72) * KTOP / top(lo);
    AR.cfg.mode = 'auto'; AR.setRows(T[0]); AR.loadE = null; AR.missE = 0; AR.el = 1; AR.elN = 0; AR.backoff = {}; AR.retryAt = {}; AR.lastUp = null; AR.probe = null;
    const B = AR.budget(); let now = 0; AR.calmSince = 0; AR.lastChange = -1e4; const segs = []; const log0 = AR.log.length;
    const seq = [[lo, 12], [hi, 12], [lo, 14], [md, 10], [hi, 12], [lo, 14]];
    let rows = T[0];
    for (const [lab, sec] of seq) {
      const P = PR[VIEWS[lab]], g = { lab, rows0: rows, missed: 0, n: 0, firstDown: null, firstUp: null, t0: now };
      // the real cost of each tier at this spot, measured once (SwiftShader is too slow to render every simulated frame)
      const cache = {}; const cost = (r) => { if (cache[r] == null) { S.rtRows = r; PF.frame(P); const m = []; for (let i = 0; i < 3; i++) m.push(PF.frame(P).ms); m.sort((x, y) => x - y); cache[r] = m[1] * k; } return cache[r]; };
      let rnd = 7; const noise = () => { rnd = (rnd * 16807) % 2147483647; return 0.93 + 0.14 * rnd / 2147483647; };
      while (now - g.t0 < sec * 1000) {
        const w = cost(rows) * noise(), iv = Math.ceil(w / B - 0.02) * B; now += iv; g.n++; if (iv > B * 1.5) g.missed++;
        const r2 = AR.update({ now, iv, gpu: w, work: null });
        if (r2 < rows && g.firstDown == null) g.firstDown = now - g.t0; if (r2 > rows && g.firstUp == null) g.firstUp = now - g.t0; rows = r2;
      }
      g.rows1 = rows; g.costs = Object.fromEntries(Object.entries(cache).map(([r, v]) => [r, +v.toFixed(1)])); segs.push(g);
    }
    const log = AR.log.slice(log0).map((e) => `${(e.t / 1000).toFixed(1)}s ${e.from}->${e.to} ${e.why}`);
    AR.cfg.mode = 'manual'; S.rtRows = 0;
    return { k, segs, log, el: AR.el };
  }, { VIEWS, res, KTOP: +(process.env.KTOP || 0.74) });
  console.log(JSON.stringify(run));
  // the overlay lines in auto mode, and a page UI check
  const ui = await p.evaluate(() => { const a = window.__app; a.AR.cfg.mode = 'auto'; const L = a.adaptLines(); a.AR.cfg.mode = 'manual';
    return { lines: L, sel: !!document.getElementById('resModeSel'), btn: !!document.getElementById('qtResBtn') }; });
  console.log(JSON.stringify(ui));
  fs.writeFileSync(`${OUT}/tier_${process.env.SCENE}.json`, JSON.stringify({ res, run, ui }, null, 1));
  console.log('logs', logs.slice(0, 8)); await b.close();
})();
