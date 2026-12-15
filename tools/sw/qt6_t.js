// Simulated Quest test 6 and the sustained test in SwiftShader (fake Space Warp layer textures, as main.js would pass them)
process.env.SCENE = 'forest';
const { open } = require('../cell/pf_lib_r.js');
(async () => { const { b, p, logs } = await open(100);
  const r = await p.evaluate(async () => { const a = window.__app, R = a.R, S = a.S, gl = R.gl; const m = await import('/src/questtest.js');
    gl.getExtension('EXT_color_buffer_float');
    const arr = (fmt) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, fmt, 720, 792, 2); return t; };
    const sub = [{ mvTex: arr(gl.RGBA16F), depthTex: arr(gl.DEPTH_COMPONENT24), w: 720, h: 792, layer0: 0 }];
    const run = (mode, dt) => { let spot = 'trail'; const qt = new m.QuestTest(S, (k) => { spot = k; }, mode);
      let t = 1000; qt.start(t); let frames = 0; const seen = new Set();
      while (qt.active && frames < 3000) { S.swSub = S.sw ? sub : null; const f = window.__pf.frame(R.scene.presets[spot]);
        qt.seg = f.info.segMs; qt.sw = { avail: true, written: !!(S.swSub && R.swOk), why: R.swWhy || 'granted' }; if (S.bfOpt.mvDirect) qt.mvOk = !!R.mvDirectOk;
        seen.add(`${spot}:${qt.steps[qt.i].c.k}:sw${S.swSub ? 1 : 0}:prof${S.profile ? 1 : 0}:mv${S.bfOpt.mvDirect ? 1 : 0}:cell${S.bfOpt.cellShade ? 1 : 0}`);
        t += dt; qt.frame(t, dt, f.cpu); frames++; }
      S.swSub = null; return { frames, done: qt.done, restored: [S.sw, S.profile, S.bfOpt.mvDirect, S.locomotion], seen: [...seen].length, lines: qt.lines(t).length, text: qt.text() }; };
    return { sweep: run('sweep', 250), long: run('long', 2000), glErr: gl.getError() }; });
  console.log(r.sweep.text); console.log(JSON.stringify({ ...r.sweep, text: undefined })); console.log(r.long.text); console.log(JSON.stringify({ ...r.long, text: undefined }), r.glErr); console.log('errors', logs); await b.close(); })();
