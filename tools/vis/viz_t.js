// what baked tiers change: one position, left eye, reference vs each tier variant with changed pixels marked
process.env.SCENE = 'forest'; process.env.EW = process.env.EW || '1440'; process.env.EH = process.env.EH || '1584';
const fs = require('fs');
const { open } = require('../cell/pf_lib_r.js');
const OUT = '/tmp/claude-0/s/584321757176/scratchpad/vis';
const POS = JSON.parse(process.env.POS || '{"pos":[11.2,0,-12.5],"yaw":2.6,"pitch":0.02}');
const VAR = { cull: { t1: -1, t2: -1, frac: 0 }, masses: { t2: -1, frac: 0 }, abs: { frac: 0 }, full: {} };
(async () => {
  const { b, p } = await open(500);
  const CACHE = JSON.parse(fs.readFileSync(`${OUT}/region_cache.json`));
  const r = await p.evaluate(async ({ CACHE, POS, VAR }) => {
    const { VIS, visSig } = await import('/src/visbake.js');
    const a = window.__app, S = a.S, R = a.R, gl = R.gl, PF = window.__pf, bf = R.scene.bf, H = R.scene.height;
    const n = Math.round(2 * VIS.ext / VIS.step) + 1, B = { sig: visSig(bf, bf.population), n, x0: -VIS.ext, step: VIS.step, eye: VIS.eye, face: VIS.face, samples: CACHE.map((x) => (x === 'u' ? undefined : x === null ? null : new Map(x))), ms: 0 };
    const P = { pos: [POS.pos[0], H(POS.pos[0], POS.pos[2]) + 1.7, POS.pos[2]], yaw: POS.yaw, pitch: POS.pitch };
    const grab = () => { const w = R.targets.w, h = R.targets.h, px = new Uint8Array(w * h * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, R.targets.cfb); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return { w, h, px }; };
    const base = { ...S.bfOpt, imp: false }; R.visTried = B.sig;
    const shot = (vis) => { S.bfOpt = { ...base, vis }; if (R.vis) R.vis.cur = -1; PF.frame(P); PF.frame(P); PF.frame(P); return grab(); };
    const toJ = (A, D) => { const W = A.w / 2, Hh = A.h, cv = document.createElement('canvas'); cv.width = W; cv.height = Hh; const cx = cv.getContext('2d'), im = cx.createImageData(W, Hh);
      for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) { const s = ((Hh - 1 - y) * A.w + x) * 4, d = (y * W + x) * 4; let r = A.px[s], g = A.px[s + 1], bb = A.px[s + 2];
        if (D) { const dd = Math.abs(r - D.px[s]) + Math.abs(g - D.px[s + 1]) + Math.abs(bb - D.px[s + 2]); if (dd) { r = 255; g = 0; bb = 255; } }
        im.data[d] = r; im.data[d + 1] = g; im.data[d + 2] = bb; im.data[d + 3] = 255; }
      cx.putImageData(im, 0, 0); return cv.toDataURL('image/jpeg', 0.9); };
    const ref = shot(false), out = { ref: toJ(ref) };
    for (const [k, T] of Object.entries(VAR)) { R.visSetBake(B, T); const v = shot(true); out[k] = toJ(v); out[k + '_d'] = toJ(v, ref); }
    S.bfOpt = base; return out;
  }, { CACHE, POS, VAR });
  const tag = process.env.TAG || 'g';
  for (const [k, u] of Object.entries(r)) fs.writeFileSync(`${OUT}/viz_${tag}_${k}.jpg`, Buffer.from(u.split(',')[1], 'base64'));
  console.log('ok', Object.keys(r).join(' ')); await b.close();
})();
