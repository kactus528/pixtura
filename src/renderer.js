// WebGL2 pipeline: conventional / pixelated / geometry-driven (deferred G-buffer or forward texel-space).
import * as SH from './shaders.js';
import { m4, v3 } from './math.js';
import { FLOATS, NSLOT, EMPH_DIM, SLOT } from './scene.js';
const SURF_SIZE = 2048; // must match SURF.size in botany.js
import { packBrushes, DEFAULT_BRUSHES } from './brushes.js';
import { packMaterials, PAL_ROWS, PARAMS, OVERLAY_ROWS } from './materials.js';
import { buildTiles } from './tiles.js';
import { installBattlefield } from './bfrender.js';
import { INK_SKY_FS, inkUniforms, inkNoiseTexture } from './sumie.js';
const PROGS = new WeakMap(); // GL program -> Prog (the battlefield draw binds per-draw uniforms on whatever program is current)

class Prog {
  constructor(gl, vs, fs, name) {
    this.gl = gl; this.name = name;
    const mk = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(s);
        const lines = src.split('\n'); const m = /0:(\d+)/.exec(log || '');
        const ctx = m ? lines.slice(Math.max(0, +m[1] - 3), +m[1] + 2).join('\n') : '';
        throw new Error(`${name} shader: ${log}\n${ctx}`);
      }
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`${name} link: ${gl.getProgramInfoLog(p)}`);
    this.p = p; this.u = {}; this.units = {}; let unit = 0; PROGS.set(p, this);
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i), nm = info.name.replace(/\[0\]$/, '');
      this.u[nm] = { loc: gl.getUniformLocation(p, info.name), type: info.type };
      if (info.type === gl.SAMPLER_2D || info.type === gl.SAMPLER_3D || info.type === gl.UNSIGNED_INT_SAMPLER_2D || info.type === gl.SAMPLER_2D_ARRAY) this.units[nm] = unit++;
    }
  }
  use() { this.gl.useProgram(this.p); return this; }
  // uniform log (fix 4, specialised forest programs): every value set on this program, so a variant can be brought up to date
  note(name, ty, v) { this.rec.set(name, [ty, v && v.slice ? v.slice() : v, ++this.seq]); }
  startLog() { // seed with the values the program holds now (read back once), then log every set
    const gl = this.gl; this.rec = new Map(); this.seq = 0;
    for (const [nm, u] of Object.entries(this.u)) {
      if (nm in this.units) { gl.activeTexture(gl.TEXTURE0 + this.units[nm]); const ty = u.type;
        this.note(nm, 1, gl.getParameter(ty === gl.SAMPLER_3D ? gl.TEXTURE_BINDING_3D : ty === gl.SAMPLER_2D_ARRAY ? gl.TEXTURE_BINDING_2D_ARRAY : gl.TEXTURE_BINDING_2D)); }
      else if (!nm.startsWith('gl_')) { const v = gl.getUniform(this.p, u.loc); if (v != null) this.note(nm, 0, v); }
    }
  }
  set(name, v) {
    if (this.rec) this.note(name, 0, v);
    const u = this.u[name]; if (!u) return this;
    const gl = this.gl, l = u.loc;
    switch (u.type) {
      case gl.FLOAT: gl.uniform1f(l, v); break;
      case gl.FLOAT_VEC2: gl.uniform2fv(l, v); break;
      case gl.FLOAT_VEC3: gl.uniform3fv(l, v); break;
      case gl.FLOAT_VEC4: gl.uniform4fv(l, v); break;
      case gl.INT: case gl.BOOL: gl.uniform1i(l, v); break;
      case gl.INT_VEC2: gl.uniform2iv(l, v); break;
      case gl.FLOAT_MAT4: gl.uniformMatrix4fv(l, false, v); break;
      default: break;
    }
    return this;
  }
  tex(name, t) {
    if (this.rec) this.note(name, 1, t);
    const unit = this.units[name]; if (unit === undefined) return this;
    const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); const ty = this.u[name].type; gl.bindTexture(ty === gl.SAMPLER_3D ? gl.TEXTURE_3D : ty === gl.SAMPLER_2D_ARRAY ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, t); gl.uniform1i(this.u[name].loc, unit);
    return this;
  }
}

const norm3 = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export class Renderer {
  constructor(gl, scene, ml) {
    this.gl = gl; this.ml = ml;
    this.setBrushes(DEFAULT_BRUSHES);
    this.timerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.queries = []; this.gpuMs = 0;
    const P = (fs, name, vs = SH.GEOM_VS) => new Prog(gl, vs, fs, name);
    this.prog = {
      depth: P(SH.DEPTH_FS, 'depth'), gpass: P(SH.GPASS_FS, 'gpass'), forward: P(SH.FORWARD_FS, 'forward'),
      conv: P(SH.CONV_FS, 'conventional'), resolve: P(SH.RESOLVE_FS, 'resolve', SH.FULL_VS),
      sky: P(SH.SKY_FS, 'sky', SH.FULL_VS), present: P(SH.PRESENT_FS, 'present', SH.FULL_VS), rollMask: P(SH.ROLLMASK_FS, 'rollMask', SH.FULL_VS),
    };
    // the hybrid (C) compose program is compiled on first use, so loading the page compiles nothing extra
    Object.defineProperty(this.prog, 'compose', { configurable: true, get: () => { const c = P(SH.COMPOSE_FS, 'compose', SH.FULL_VS); Object.defineProperty(this.prog, 'compose', { value: c }); return c; } });
    // art-texel cache (proof of concept): compiled on first use only
    const lazy = (key, mk) => Object.defineProperty(this.prog, key, { configurable: true, get: () => { const c = mk(); Object.defineProperty(this.prog, key, { value: c }); return c; } });
    lazy('gprobe', () => P(SH.GPROBE_FS, 'gpass probe'));
    lazy('creq', () => P(SH.CREQ_FS, 'cache request', SH.FULL_VS));
    lazy('cupd', () => P(SH.CUPD_FS, 'cache fill', SH.CUPD_VS));
    lazy('cres', () => P(SH.CACHE_FS, 'cache resolve', SH.FULL_VS));
    // baked experiment (conventional forward geometry + baked art-texel table): compiled on first use only
    lazy('bake', () => P(SH.BAKE_FS, 'bake'));
    lazy('bscat', () => P(SH.BSCAT_FS, 'bake scatter', SH.BSCAT_VS));
    lazy('bscatk', () => P(SH.BSCATK_FS, 'bake page keys', SH.BSCAT_VS));
    lazy('baked', () => P(SH.BAKED_FS, 'baked'));
    lazy('bsky', () => P(SH.BSKY_FS, 'baked sky', SH.FULL_VS));
    lazy('bskyFar', () => P(SH.BSKY_FS, 'baked sky, after the scene', SH.FULL_FAR_VS));
    lazy('skyeq', () => P(SH.SKYEQ_FS, 'sky bake', SH.FULL_VS));
    // direct surface textures (fixed per-branch / per-leaf-card addresses, baked in surface space)
    lazy('sbake', () => P(SH.SBAKE_FS, 'surface bake', SH.DIRECT_VS));
    lazy('sdil', () => P(SH.SDIL_FS, 'surface dilate', SH.FULL_VS));
    lazy('direct', () => P(SH.DIRECT_FS, 'direct', SH.DIRECT_VS));
    lazy('bskyFarMV', () => P(SH.BSKY_FS_MV, 'baked sky after the scene, multiview', SH.FULL_FAR_VS_MV));
    lazy('swSky', () => P(SH.SW_SKY_FS, 'space warp sky', SH.SW_SKY_VS));
    lazy('cellRes', () => P(SH.CELL_RESOLVE_FS, 'per-cell resolve', SH.FULL_VS));
    lazy('inkSky', () => P(INK_SKY_FS, 'sumi-e sky', SH.FULL_FAR_VS)); // sumi-e mode (sumie.js): paper sky after the forest
    this.progBase = this.prog;
    // per-frame counters (HUD): draw calls and submitted triangles
    this.dc = 0; this.tris = 0;
    for (const f of ['drawArrays', 'drawArraysInstanced', 'drawElements', 'drawElementsInstanced']) { const o = gl[f].bind(gl); gl[f] = (...a) => { this.dc++; return o(...a); }; }
    this.emptyVao = gl.createVertexArray();
    this.paramTex = this.texture(PARAMS.length / 4, NSLOT, gl.RGBA32F, gl.RGBA, gl.FLOAT, null, gl.NEAREST);
    this.palTex = this.texture(8, PAL_ROWS, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST);
    this.tileTex = null;
    this.shadowSize = 2048;
    this.shadowTex = this.texture(this.shadowSize, this.shadowSize, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null, gl.NEAREST);
    this.shadowFb = this.fbo([], this.shadowTex);
    this.topTex = this.texture(512, 512, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null, gl.NEAREST);
    this.topFb = this.fbo([], this.topTex);
    this.targets = null;
    this.setScene(scene);
  }
  // editable geometry (Terrain Lab): grow the vertex buffer keeping its contents, rewrite a vertex range, set the draw count.
  // Lets an edit re-upload only the chunks it re-meshed (bufferSubData), never the whole scene.
  geomReserve(verts) {
    const gl = this.gl; if (verts <= this.vcap) return false;
    const cap = Math.max(verts, Math.ceil(this.vcap * 1.5)), nb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, nb); gl.bufferData(gl.ARRAY_BUFFER, cap * FLOATS * 4, gl.DYNAMIC_DRAW); gl.bindBuffer(gl.COPY_WRITE_BUFFER, nb);
    gl.bindBuffer(gl.COPY_READ_BUFFER, this.vbuf); gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, 0, 0, this.vcap * FLOATS * 4);
    gl.deleteBuffer(this.vbuf); this.vbuf = nb; this.vcap = cap;
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, nb);
    const st = FLOATS * 4, attrs = [[0, 3, 0], [1, 3, 12], [2, 3, 24], [3, 3, 36], [4, 2, 48], [5, 4, 56], [6, 3, 72]];
    for (const [loc, size, off] of attrs) gl.vertexAttribPointer(loc, size, gl.FLOAT, false, st, off);
    gl.bindVertexArray(null); return true;
  }
  geomWrite(first, data) { const gl = this.gl; gl.bindBuffer(gl.ARRAY_BUFFER, this.vbuf); gl.bufferSubData(gl.ARRAY_BUFFER, first * FLOATS * 4, data); }
  geomCount(n) { this.count = n; if (this.scene) this.scene.count = n; }
  // indexed scenes (shared vertices): the same for the element buffer, which the scene's VAO holds
  idxReserve(n) {
    const gl = this.gl; if (n <= this.icap) return false;
    const cap = Math.max(n, Math.ceil(this.icap * 1.5)), nb = gl.createBuffer();
    gl.bindVertexArray(null); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, nb); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, cap * 4, gl.DYNAMIC_DRAW); gl.bindBuffer(gl.COPY_WRITE_BUFFER, nb);
    gl.bindBuffer(gl.COPY_READ_BUFFER, this.ebo); gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, 0, 0, this.icap * 4);
    gl.deleteBuffer(this.ebo); this.ebo = nb; this.icap = cap;
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, nb); gl.bindVertexArray(null); return true;
  }
  idxWrite(first, u32) { const gl = this.gl; gl.bindVertexArray(this.vao); gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, first * 4, u32); gl.bindVertexArray(null); }
  idxCount(n) { this.icount = n; if (this.scene) this.scene.icount = n; }
  geomChanged() { this.renderTop(); if (this.tod) this.renderShadow(this.tod); } // the sky-exposure map and shadows follow the new shape
  // swap the whole scene in place (geometry, environment maps, emphasis volume, sky-exposure map)
  setScene(scene) {
    const gl = this.gl;
    this.scene = scene; this.count = scene.count; this.vcap = scene.data.length / FLOATS;
    if (this.vao) { gl.deleteVertexArray(this.vao); gl.deleteBuffer(this.vbuf); }
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    this.vbuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.vbuf); gl.bufferData(gl.ARRAY_BUFFER, scene.data, gl.STATIC_DRAW);
    const st = FLOATS * 4, attrs = [[0, 3, 0], [1, 3, 12], [2, 3, 24], [3, 3, 36], [4, 2, 48], [5, 4, 56], [6, 3, 72]];
    for (const [loc, size, off] of attrs) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, st, off); }
    if (this.ebo) { gl.deleteBuffer(this.ebo); this.ebo = null; } // indexed scenes (Terrain Lab: shared vertices)
    this.icount = 0; this.icap = 0;
    if (scene.index) { this.ebo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ebo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, scene.index, gl.DYNAMIC_DRAW); this.icount = scene.icount ?? scene.index.length; this.icap = scene.index.length; }
    // fixed surface-texture addresses (Tree Lab, approach D): a parallel per-vertex buffer at location 11
    if (this.surfBuf) { gl.deleteBuffer(this.surfBuf); this.surfBuf = null; }
    if (scene.surf) {
      this.surfBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.surfBuf); gl.bufferData(gl.ARRAY_BUFFER, scene.surf.vert, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(11); gl.vertexAttribPointer(11, 4, gl.FLOAT, false, 16, 0);
    }
    gl.bindVertexArray(null);
    this.sk = null;
    // instanced leaf cards (approach D): one shared quad (gl_VertexID), 16 floats per instance
    if (this.leafVao) { gl.deleteVertexArray(this.leafVao); gl.deleteBuffer(this.leafBuf); this.leafVao = null; }
    this.leafCount = scene.leaves ? scene.leaves.length / 16 : 0;
    if (this.leafCount) {
      this.leafVao = gl.createVertexArray(); gl.bindVertexArray(this.leafVao);
      this.leafBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.leafBuf); gl.bufferData(gl.ARRAY_BUFFER, scene.leaves, gl.STATIC_DRAW);
      for (let k = 0; k < 4; k++) { gl.enableVertexAttribArray(7 + k); gl.vertexAttribPointer(7 + k, 4, gl.FLOAT, false, 64, k * 16); gl.vertexAttribDivisor(7 + k, 1); }
      gl.bindVertexArray(null);
    }
    for (const t of [this.envA, this.envB, this.emphTex]) if (t) gl.deleteTexture(t);
    this.envA = this.texture(scene.env.N, scene.env.N, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, scene.env.A, gl.LINEAR);
    this.envB = this.texture(scene.env.N, scene.env.N, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, scene.env.B, gl.LINEAR);
    this.emphTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D, this.emphTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, EMPH_DIM[0], EMPH_DIM[1], EMPH_DIM[2], 0, gl.RED, gl.UNSIGNED_BYTE, scene.emph);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
    this.firePos = scene.firePos || [0, -100, 0];
    this.shadowCfg = scene.shadow || null;
    this.bfSetup(scene); // Battlefield Lab: instanced trees, its own programs (no-op for other scenes)
    this.renderTop();
    if (this.tod) this.renderShadow(this.tod);
  }
  texture(w, h, ifmt, fmt, type, data, filter) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  fbo(colors, depthTex, depthRb, stencil) {
    const gl = this.gl, f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    colors.forEach((c, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, c, 0));
    if (depthTex) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
    if (depthRb) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, stencil ? gl.DEPTH_STENCIL_ATTACHMENT : gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb);
    gl.drawBuffers(colors.length ? colors.map((_, i) => gl.COLOR_ATTACHMENT0 + i) : [gl.NONE]);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (ok !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Framebuffer incomplete: 0x' + ok.toString(16));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return f;
  }
  // brushstroke library -> R8 role atlas + metadata uniforms
  setBrushes(list) {
    const gl = this.gl;
    const palRow = (nm) => (nm in OVERLAY_ROWS ? OVERLAY_ROWS[nm] : (nm.toUpperCase() in SLOT ? SLOT[nm.toUpperCase()] : -1));
    const b = packBrushes(list, palRow);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (this.brushTex) gl.deleteTexture(this.brushTex);
    this.brushTex = this.texture(b.W, b.H, gl.R8, gl.RED, gl.UNSIGNED_BYTE, b.atlas, gl.NEAREST);
    this.brush = b; this.brushList = list;
    return b;
  }
  setMaterials(tod, harmony = 0) {
    const gl = this.gl, { params, pal } = packMaterials(this.ml, tod, harmony);
    gl.bindTexture(gl.TEXTURE_2D, this.paramTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PARAMS.length / 4, NSLOT, gl.RGBA, gl.FLOAT, params);
    gl.bindTexture(gl.TEXTURE_2D, this.palTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 8, PAL_ROWS, gl.RGBA, gl.UNSIGNED_BYTE, pal);
    const tiles = buildTiles(this.ml);
    if (!this.tileTex) this.tileTex = this.texture(tiles.w, tiles.h, gl.R8, gl.RED, gl.UNSIGNED_BYTE, tiles.data, gl.NEAREST);
    else { gl.bindTexture(gl.TEXTURE_2D, this.tileTex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, tiles.w, tiles.h, gl.RED, gl.UNSIGNED_BYTE, tiles.data); }
    this.tod = tod;
    // artistic-lighting colours (stage 6): key-light hue, sky fill hue, vegetation bounce, mist
    const px = (row, i) => [0, 1, 2].map((k) => pal[(row * 8 + i) * 4 + k] / 255);
    const z = tod.zen.map((x) => x / 255), hz = tod.hor.map((x) => x / 255);
    this.lightCols = {
      uLightCol: tod.lightKey, uSkyCol: z.map((x, k) => x * 0.65 + hz[k] * 0.35), uBounceCol: px(SLOT.GRASS, 4),
      // mist sits in shadow: a cooler, lighter mix of horizon and zenith (warm/cool contrast against the key light)
      uHazeCol: hz.map((x, k) => Math.min(1, (x * 0.55 + z[k] * 0.45) * 1.18)),
    };
    this.renderShadow(tod);
  }
  // indexed scene geometry: everything, or only the ranges the scene's culling left (one multi-draw where supported)
  drawIdx() {
    const gl = this.gl, R = this.drawRanges;
    if (!R) { gl.drawElements(gl.TRIANGLES, this.icount, gl.UNSIGNED_INT, 0); return this.icount; }
    if (!R.n) return 0;
    if (this.mdExt === undefined) this.mdExt = gl.getExtension('WEBGL_multi_draw') || null;
    if (this.mdExt) { this.mdExt.multiDrawElementsWEBGL(gl.TRIANGLES, R.counts, 0, gl.UNSIGNED_INT, R.offs, 0, R.n); this.dc++; }
    else for (let i = 0; i < R.n; i++) gl.drawElements(gl.TRIANGLES, R.counts[i], gl.UNSIGNED_INT, R.offs[i]);
    return R.total;
  }
  drawScene() {
    if (this.scene.bf) { this.bfDraw(); return; }
    const gl = this.gl; gl.bindVertexArray(this.vao);
    if (this.ebo) { this.tris += this.drawIdx() / 3 + this.leafCount * 2; }
    else { gl.drawArrays(gl.TRIANGLES, 0, this.count); this.tris += this.count / 3 + this.leafCount * 2; }
    if (!this.leafCount) return;
    // same program, same uniforms: the vertex shader switches to the instanced leaf path
    const p = gl.getParameter(gl.CURRENT_PROGRAM);
    this.instLoc = this.instLoc || new Map();
    if (!this.instLoc.has(p)) this.instLoc.set(p, gl.getUniformLocation(p, 'uInst'));
    const loc = this.instLoc.get(p); if (!loc) return;
    gl.uniform1i(loc, 1); gl.bindVertexArray(this.leafVao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, this.leafCount); gl.uniform1i(loc, 0);
  }
  // volume terrain (Ravine, Terrain Lab): its depth first with the cheap depth program, so the expensive pass shades the
  // rock once per pixel (canyon walls stand in front of one another); pushed back a hair so the shading pass, which then
  // tests without writing, passes where the rock is in front. Returns whether it ran; leaves `back` bound again.
  terrainZPre(S, vpm, back) {
    if (!this.ebo || (S.bfOpt || {}).zPre === false || S.debug) return false;
    const gl = this.gl; this.seg('zpre'); const zp = this.prog.depth.use().set('uVP', vpm).set('uBfPass', 0).set('uBakeTo', 0); if (this.scene.bf) this.bfSamplers(zp);
    gl.colorMask(false, false, false, false);
    gl.bindVertexArray(this.vao); this.drawIdx();
    gl.colorMask(true, true, true, true); back.use();
    return true;
  }
  renderDepth(fb, size, vp) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, size, size);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
    this.prog.depth.use().set('uVP', vp);
    const dr = this.drawRanges; this.drawRanges = null; // shadow and sky maps see every chunk
    this.bfAll = true; this.drawScene(); this.bfAll = false; this.drawRanges = dr;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  renderShadow(tod) {
    // scene-configurable shadow frustum (a lone tree wants a tight, high-resolution map)
    const sc = this.shadowCfg || { c: [0, 4, 0], ext: 58 }, c = sc.c, e = sc.ext;
    const eye = v3.add(c, v3.scale(tod.sunDir, 90));
    const up = Math.abs(tod.sunDir[1]) > 0.98 ? [0, 0, 1] : [0, 1, 0];
    this.lightVP = m4.mul(m4.ortho(-e, e, -e, e, 1, 190), m4.lookAt(eye, c, up));
    if (this.shadowsOff) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFb); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return; } // the Zombie Lab's shadow switch: an empty map
    this.renderDepth(this.shadowFb, this.shadowSize, this.lightVP);
  }
  renderTop() {
    this.topVP = m4.mul(m4.ortho(-48, 48, -48, 48, 1, 90), m4.lookAt([0, 60, 0], [0, 0, 0], [0, 0, -1]));
    this.bfGroundOnly = !!(this.scene && this.scene.roofBare); this.renderDepth(this.topFb, 512, this.topVP); this.bfGroundOnly = false;
  }
  freeTargets(T) { const gl = this.gl; if (T.tid) { gl.deleteTexture(T.tid.id); gl.deleteFramebuffer(T.tid.fb); } [...T.g, T.depth, T.color].forEach((t) => gl.deleteTexture(t)); if (T.cell) { [T.cell.id, T.cell.shade].forEach((t) => gl.deleteTexture(t)); [T.cell.vfb, T.cell.sfb].forEach((f) => gl.deleteFramebuffer(f)); } gl.deleteRenderbuffer(T.rb); gl.deleteFramebuffer(T.gfb); gl.deleteFramebuffer(T.cfb); }
  trimTargets(keep) { const pool = this.targetPool || []; while (pool.length > Math.max(0, keep - 1)) this.freeTargets(pool.shift()); }
  ensureTargets(w, h) {
    const gl = this.gl;
    if (this.targets && this.targets.w === w && this.targets.h === h) return this.targets;
    // adaptive pixel density: tiers are few and fixed, so a recently used tier's targets are kept and reused
    const pool = this.targetPool || (this.targetPool = []), keep = this.keepTargets | 0;
    if (keep > 0 && this.targets) { pool.push(this.targets); this.targets = null; }
    const hit = pool.findIndex((P) => P.w === w && P.h === h);
    if (hit >= 0) { this.targets = pool.splice(hit, 1)[0]; this.targetBytes = w * h * 28; this.targetAllocs = this.targetAllocs || 0; this.trimTargets(keep); return this.targets; }
    this.trimTargets(keep);
    if (this.targets) this.freeTargets(this.targets);
    this.targetAllocs = (this.targetAllocs || 0) + 1;
    const g = [0, 1, 2, 3].map(() => this.texture(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST));
    const depth = this.texture(w, h, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null, gl.NEAREST);
    const color = this.texture(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST);
    const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, w, h);
    this.targets = { w, h, g, depth, color, rb, gfb: this.fbo(g, depth), cfb: this.fbo([color], null, rb, true) };
    this.targetBytes = w * h * (16 + 4 + 4 + 4); // G-buffer + depth + colour + depth/stencil
    return this.targets;
  }
  ensureCoarse(w, h) {
    const gl = this.gl, C = this.coarse;
    if (C && C.w === w && C.h === h) return C;
    if (C) { gl.deleteTexture(C.color); gl.deleteTexture(C.info); gl.deleteFramebuffer(C.fb); }
    const color = this.texture(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST);
    const info = this.texture(w, h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST);
    this.coarse = { w, h, color, info, fb: this.fbo([color, info]) };
    return this.coarse;
  }
  // ---- art-texel cache (proof of concept): a GPU hash table of shaded art texels, filled once per texel
  ensureCache(dim) {
    const gl = this.gl, C = this.cache;
    if (C && C.dim === dim) return C;
    if (C) { gl.deleteTexture(C.color); gl.deleteTexture(C.key); gl.deleteFramebuffer(C.fb); }
    const color = this.texture(dim, dim, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST);
    const key = this.texture(dim, dim, gl.RGBA32UI, gl.RGBA_INTEGER, gl.UNSIGNED_INT, null, gl.NEAREST);
    this.cache = { dim, color, key, fb: this.fbo([color, key]), bytes: dim * dim * (4 + 16), fills: 0 };
    this.clearCache();
    return this.cache;
  }
  clearCache() {
    const gl = this.gl, C = this.cache; if (!C) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, C.fb);
    gl.clearBufferfv(gl.COLOR, 0, new Float32Array(4)); gl.clearBufferuiv(gl.COLOR, 1, new Uint32Array(4));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    C.sig = null;
  }
  ensureReq(w, h) {
    const gl = this.gl, Q = this.req;
    if (Q && Q.w === w && Q.h === h) return Q;
    if (Q) { gl.deleteTexture(Q.tex); gl.deleteFramebuffer(Q.fb); }
    const tex = this.texture(w, h, gl.RGBA32UI, gl.RGBA_INTEGER, gl.UNSIGNED_INT, null, gl.NEAREST);
    this.req = { w, h, tex, fb: this.fbo([tex]), bytes: w * h * 16 };
    return this.req;
  }
  // ---- baked experiment: a table of art texels shaded once by the full grammar from a ring of bake views,
  // then read by a conventional forward pass. Baking is spread over frames (S.bakePerFrame views each).
  // surface textures: an atlas of 8x8-texel pages ((8P)^2 RGBA8) and a hashed page table (P^2 RG32UI)
  ensureBake(P) {
    const gl = this.gl, B = this.bakeT;
    if (B && B.dim === P) return B;
    if (B) { gl.deleteTexture(B.atlas); gl.deleteTexture(B.key); gl.deleteFramebuffer(B.afb); gl.deleteFramebuffer(B.kfb); }
    const atlas = this.texture(P * 8, P * 8, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST);
    const key = this.texture(P, P, gl.RG32UI, gl.RG_INTEGER, gl.UNSIGNED_INT, null, gl.NEAREST);
    this.bakeT = { dim: P, atlas, key, afb: this.fbo([atlas]), kfb: this.fbo([key]), bytes: P * P * 8 + P * P * 256 };
    return this.bakeT;
  }
  ensureBakeTarget(n) {
    const gl = this.gl, Q = this.bakeQ;
    if (Q && Q.n === n) return Q;
    if (Q) { [Q.req, Q.key, Q.col].forEach((t) => gl.deleteTexture(t)); gl.deleteRenderbuffer(Q.rb); gl.deleteFramebuffer(Q.fb); }
    const req = this.texture(n, n, gl.RGBA32UI, gl.RGBA_INTEGER, gl.UNSIGNED_INT, null, gl.NEAREST);
    const key = this.texture(n, n, gl.RGBA32UI, gl.RGBA_INTEGER, gl.UNSIGNED_INT, null, gl.NEAREST);
    const col = this.texture(n, n, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST);
    const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, n, n);
    this.bakeQ = { n, req, key, col, rb, fb: this.fbo([req, key, col], null, rb), bytes: n * n * 40 };
    return this.bakeQ;
  }
  // bake views: rings around the scene's subject at several distances, looking in and out (Tree Lab: the tree)
  bakeViews(proj, artPix) {
    const sc = this.scene || {}, c = (sc.orbit && sc.orbit.target) || [0, 2, 0];
    const radii = this.bakeRadii || [2.5, 4, 6, 9, 14, 20], nAz = 12, els = [0.08, 0.4], out = [];
    for (const r of radii) for (const el of els) for (let i = 0; i < nAz; i++) for (const look of [1, -1]) {
      const az = (i + (el > 0.2 ? 0.5 : 0)) / nAz * Math.PI * 2;
      const cam = [c[0] + r * Math.sin(az) * Math.cos(el), Math.max(0.6, c[1] + r * Math.sin(el)), c[2] + r * Math.cos(az) * Math.cos(el)];
      const tgt = look > 0 ? c : [2 * cam[0] - c[0], cam[1] - 0.15 * r, 2 * cam[2] - c[2]];
      const view = m4.lookAt(cam, tgt, [0, 1, 0]), vpm = m4.mul(proj, view);
      out.push({ cam, view, proj, vpm, inv: m4.invert(vpm), artPix, pixAngle: artPix, cellK: [1, 1] });
    }
    return out;
  }
  bakeStep(S, eyes, lh) {
    const gl = this.gl, ev = eyes[0].v;
    const n = Math.min(2048, Math.max(256, 2 * Math.round(S.artRows || 270)));
    const sig = JSON.stringify([S.mode, S.stages, S.hour, S.snow, S.overcast, S.harmony, S.palSize, S.levels, S.cluster, S.detail, S.dither, S.strokes, S.strokeScale, S.fixedL, S.sunAz, S.artRows, (ev.artPix || 0).toFixed(5), S.cacheScene, S.bakePages, S.bakeRepeat, this.tod && this.tod.sunDir]);
    const BT = this.ensureBake(S.bakePages || 320);
    let K = this.bk;
    if (!K || K.sig !== sig) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, BT.afb); gl.clearBufferfv(gl.COLOR, 0, new Float32Array(4));
      gl.bindFramebuffer(gl.FRAMEBUFFER, BT.kfb); gl.clearBufferuiv(gl.COLOR, 0, new Uint32Array(4));
      // square bake views with the eye's vertical field of view: the same art levels as the headset at each distance
      const t = ev.proj[5], nr = 0.08, fr = 400;
      const proj = new Float32Array([t, 0, 0, 0, 0, t, 0, 0, 0, 0, (fr + nr) / (nr - fr), -1, 0, 0, 2 * fr * nr / (nr - fr), 0]);
      K = this.bk = { sig, views: this.bakeViews(proj, ev.artPix), i: 0, n, ms: 0 };
      // sky: baked once into an equirectangular texture
      const W = 2048, H = 1024;
      if (!this.skyEq) { this.skyEq = this.texture(W, H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST); this.skyEqFb = this.fbo([this.skyEq]); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.skyEqFb); gl.viewport(0, 0, W, H); gl.disable(gl.DEPTH_TEST);
      this.common(this.prog.skyeq.use(), S, { cam: [0, 0, 0], artPix: ev.artPix, pixAngle: ev.artPix, cellK: [1, 1] }).set('uEqSize', [W, H]);
      gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (K.i >= K.views.length) return K;
    const t0 = performance.now(), Q = this.ensureBakeTarget(K.n), saved = S.lodOrigin, snap = 2;
    for (let k = 0; k < (S.bakePerFrame || 4) && K.i < K.views.length; k++) {
      const v = K.views[K.i++];
      for (let rep = 0; rep < (S.bakeRepeat || 1); rep++) { // a second pass places pages that lost a contested slot
      S.lodOrigin = v.cam.map((c) => Math.round(c / snap) * snap);
      gl.bindFramebuffer(gl.FRAMEBUFFER, Q.fb); gl.viewport(0, 0, Q.n, Q.n);
      gl.clearBufferuiv(gl.COLOR, 0, new Uint32Array(4)); gl.clearBufferuiv(gl.COLOR, 1, new Uint32Array(4)); gl.clearBufferfv(gl.COLOR, 2, new Float32Array(4));
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.depthFunc(gl.LEQUAL); // cut-out texels are written at depth 1 so they are recorded without occluding
      const bp = this.prog.bake.use(); bp.tex('uCKey', BT.key).tex('uAtlas', BT.atlas);
      this.common(bp, S, v).set('uVP', v.vpm).set('uViewport', [0, 0, Q.n, Q.n]).set('uCDim', [BT.dim, BT.dim]);
      this.drawScene();
      gl.depthFunc(gl.LESS); gl.disable(gl.DEPTH_TEST);
      for (const [prog, fb, dst, toA] of [[this.prog.bscat, BT.afb, BT.dim * 8, 1], [this.prog.bscatk, BT.kfb, BT.dim, 0]]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, dst, dst);
        prog.use().tex('uReq', Q.req).tex('uRKey', Q.key).tex('uRCol', Q.col).set('uReqSize', [Q.n, Q.n]).set('uDst', [dst, dst]).set('uToAtlas', toA);
        gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.POINTS, 0, Q.n * Q.n);
      }
      }
    }
    S.lodOrigin = saved; K.ms += performance.now() - t0;
    return K;
  }
  // ---- direct surface textures: atlas (2048^2, 6 mips, RGBA8) + ground layers (1024^2 x 6) + scratch for dilation
  ensureSurf() {
    const gl = this.gl; if (this.surfT) return this.surfT;
    const N = SURF_SIZE, atlas = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.texStorage2D(gl.TEXTURE_2D, 6, gl.RGBA8, N, N);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAX_LEVEL, 5]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const afb = [];
    for (let k = 0; k < 6; k++) { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, atlas, k); afb.push(f); }
    const ground = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, ground);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, 1024, 1024, 6);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
    const gfb = [];
    for (let k = 0; k < 6; k++) { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, ground, 0, k); gfb.push(f); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const atlasBytes = Math.round(N * N * 4 * 4 / 3), groundBytes = 1024 * 1024 * 4 * 6;
    this.surfT = { atlas, afb, ground, gfb, bytes: atlasBytes + groundBytes, atlasBytes, groundBytes };
    return this.surfT;
  }
  // bake in surface space: each step rasterises the surfaces straight into their own texels (no views, nothing unseen)
  surfStep(S, eyes) {
    const gl = this.gl, ev = eyes[0].v, sc = this.scene;
    if (!sc.surf || !sc.surf.ok) return null;
    const ST = this.ensureSurf();
    const sig = JSON.stringify([S.mode, S.stages, S.hour, S.snow, S.overcast, S.harmony, S.palSize, S.levels, S.cluster, S.detail, S.dither, S.strokes, S.strokeScale, S.sunAz, S.cacheScene, this.tod && this.tod.sunDir]);
    let K = this.sk;
    if (!K || K.sig !== sig) {
      const steps = []; for (let k = 0; k < 6; k++) steps.push(['atlas', k]); for (let k = 0; k < 6; k++) steps.push(['ground', k]);
      K = this.sk = { sig, steps, i: 0, ms: 0, frags: 0 };
      this.bakeSky(S, ev);
    }
    if (K.i >= K.steps.length) return K;
    const t0 = performance.now(), N = SURF_SIZE, eye = (sc.orbit && sc.orbit.target) || [0, 2, 0];
    if (!this.surfScratch) { this.surfScratch = this.texture(N, N, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST); this.surfScratchFb = this.fbo([this.surfScratch]); }
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    for (let n = 0; n < (S.surfPerFrame || 1) && K.i < K.steps.length; n++) {
      const [what, k] = K.steps[K.i++];
      const dst = what === 'atlas' ? N >> k : 1024;
      gl.bindFramebuffer(gl.FRAMEBUFFER, what === 'atlas' ? this.surfScratchFb : ST.gfb[k]); gl.viewport(0, 0, dst, dst);
      gl.clearBufferfv(gl.COLOR, 0, new Float32Array(4));
      const bp = this.prog.sbake.use();
      this.common(bp, S, { cam: [0, 0, 0], artPix: ev.artPix, pixAngle: ev.artPix, cellK: [1, 1] })
        .set('uBakeTo', what === 'atlas' ? 1 : 2).set('uBakeLv', k).set('uBakeDst', [dst, dst]).set('uLeafCols', sc.surf.leafCols)
        .set('uFixedL', k - 2).set('uBakeLeafLv', what === 'atlas' ? k : -1).set('uBakeEye', eye).set('uVP', new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
      this.drawScene();
      bp.set('uBakeTo', 0);
      if (what === 'atlas') { // dilate the branch rectangles' edges while copying scratch -> atlas mip k
        gl.bindFramebuffer(gl.FRAMEBUFFER, ST.afb[k]); gl.viewport(0, 0, dst, dst);
        this.prog.sdil.use().tex('uSrc', this.surfScratch);
        gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      K.frags += dst * dst;
    }
    if (S.profile || K.i >= K.steps.length) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); // time includes the GPU
    if (K.i >= K.steps.length) { gl.deleteFramebuffer(this.surfScratchFb); gl.deleteTexture(this.surfScratch); this.surfScratch = null; } // scratch only lives during the bake
    K.ms += performance.now() - t0;
    return K;
  }
  bakeSky(S, ev) {
    const gl = this.gl, W = 2048, H = 1024;
    if (!this.skyEq) { this.skyEq = this.texture(W, H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST); this.skyEqFb = this.fbo([this.skyEq]); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.skyEqFb); gl.viewport(0, 0, W, H); gl.disable(gl.DEPTH_TEST);
    this.common(this.prog.skyeq.use(), S, { cam: [0, 0, 0], artPix: ev.artPix, pixAngle: ev.artPix, cellK: [1, 1] }).set('uEqSize', [W, H]);
    gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  common(p, S, view) {
    const t = this.tod;
    p.tex('uParams', this.paramTex).tex('uPal', this.palTex).tex('uTiles', this.tileTex)
      .set('uSunDir', t.sunDir).set('uSun', t.sun).set('uTime', S.time).set('uWind', S.wind).set('uSnow', S.snow)
      .set('uLevels', S.levels).set('uPalSize', S.palSize).set('uCluster', S.cluster).set('uDetail', S.detail)
      .set('uOutline', S.outline).set('uMode', S.mode).set('uNight', t.night).set('uDitherG', S.dither)
      .set('uFireBoost', S.fireBoost).set('uAtmos', S.atmos).set('uCam', view.cam).set('uPixAngle', view.pixAngle || 0.005).set('uArtPix', view.artPix || view.pixAngle || 0.005)
      .set('uCellK', view.cellK || [1, 1]).set('uStrokeScale', S.strokeScale || 1)
      .set('uLodOrigin', S.lodOrigin).set('uLightVP', this.lightVP).tex('uShadowTex', this.shadowTex)
      .set('uTopVP', this.topVP).set('uRoofBare', this.scene && this.scene.roofBare ? 1 : 0).tex('uTopTex', this.topTex).tex('uEnvA', this.envA).tex('uEnvB', this.envB).tex('uEmph', this.emphTex).tex('uBrush', this.brushTex).set('uBrushMeta', this.brush.meta).set('uBrushInfo', this.brush.info).set('uBrushDir', this.brush.dir).set('uBrushKind', this.brush.kinds)
      .set('uFirePos', this.firePos).set('uFixedL', S.fixedL).set('uStages', S.stages ?? 7)
      .set('uLightCol', this.lightCols.uLightCol).set('uSkyCol', this.lightCols.uSkyCol).set('uBounceCol', this.lightCols.uBounceCol)
      .set('uHazeCol', this.lightCols.uHazeCol).set('uHaze', [S.hazeBase ?? 0.4, 3.5, t.overcast ? 1 + t.overcast : 1]);
    return p;
  }
  // views: [{proj, view, cam, vp:[x,y,w,h]}]; fb: target framebuffer (null = canvas)
  // Origin of the gravity cell rays (direct mode). 0 = the cyclopean head (cells move with every head translation).
  // S.cellAnchor > 0: a world point that stays put until the head leaves a sphere of that radius, then re-centres (see below).
  // While it stays put every cell is a fixed world-space cone, so walking, strafing and head bob do not slide cells over surfaces.
  cellOrigin(S, pos) {
    const r = +S.cellAnchor || 0;
    if (r <= 0) { this.cellO = null; return pos; }
    const o = this.cellO;
    // re-centre on the nearest point of a world lattice of spacing r (always within 0.87 r of the head), so a place is always drawn
    // with the same cells whenever you come back to it; the hysteresis (leave after r) stops it flipping between two lattice points
    if (!o || Math.hypot(pos[0] - o[0], pos[1] - o[1], pos[2] - o[2]) > r) { this.cellO = pos.map((c) => Math.round(c / r) * r); this.cellJumps = (this.cellJumps || 0) + 1; }
    return this.cellO;
  }

  // roll correction (S.deroll): the art pixels stay level with the ground when the head rolls. Each eye is rendered through
  // a copy of its camera turned about its own axis so that its rows are horizontal (and a frustum wide enough to hold the
  // rolled display), at the same angular pixel size; the present pass then maps every display pixel through the roll into
  // that image (nearest texel), so each art pixel reaches the display as a square tilted with the world. Same roll for both
  // eyes (from the cyclopean head). Off: nothing changes.
  derollViews(views) {
    let F = [0, 0, 0], X = [0, 0, 0];
    for (const v of views) { F[0] -= v.view[2]; F[1] -= v.view[6]; F[2] -= v.view[10]; X[0] += v.view[0]; X[1] += v.view[4]; X[2] += v.view[8]; }
    F = norm3(F); X = norm3(X);
    if (Math.hypot(F[0], F[2]) < 0.05) return null; // looking straight up or down: no horizon to keep level
    const Rl = norm3([-F[2], 0, F[0]]), Ul = [Rl[1] * F[2] - Rl[2] * F[1], Rl[2] * F[0] - Rl[0] * F[2], Rl[0] * F[1] - Rl[1] * F[0]];
    const phi = Math.atan2(X[0] * Ul[0] + X[1] * Ul[1] + X[2] * Ul[2], X[0] * Rl[0] + X[1] * Rl[1] + X[2] * Rl[2]);
    if (Math.abs(phi) < 2e-4) return null; // level already (within about 0.01°): the plain path, pixel-identical
    const c = Math.cos(phi), s = Math.sin(phi), Rz = new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    let k = 1;
    const out = views.map((v) => {
      const P = v.proj; let xl = 1e9, xr = -1e9, yb = 1e9, yt = -1e9;
      for (const [nx, ny] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { // the display's corners on the z = -1 plane, turned level
        const x = (nx + P[8]) / P[0], y = (ny + P[9]) / P[5], x2 = c * x - s * y, y2 = s * x + c * y;
        xl = Math.min(xl, x2); xr = Math.max(xr, x2); yb = Math.min(yb, y2); yt = Math.max(yt, y2);
      }
      const Q = new Float32Array(P); Q[0] = 2 / (xr - xl); Q[8] = (xr + xl) / (xr - xl); Q[5] = 2 / (yt - yb); Q[9] = (yt + yb) / (yt - yb);
      const kv = (yt - yb) * P[5] / 2; k = Math.max(k, kv);
      const vp = [v.vp[0], v.vp[1], Math.round(v.vp[3] * kv * (xr - xl) / (yt - yb)), Math.round(v.vp[3] * kv)];
      const view = m4.mul(Rz, v.view), world = m4.invert(view);
      return { ...v, proj: Q, view, world, vp, rollSrc: [Q[0], Q[5], Q[8], Q[9]], rollDst: [P[0], P[5], P[8], P[9]] };
    });
    return { views: out, orig: views, k, cs: [c, s] };
  }
  // after a depth clear: the unseen corners of the level images get depth 0 (see ROLLMASK_FS); leaves depth test on, LESS
  rollMask(eyes, lh) {
    const gl = this.gl, mp = this.prog.rollMask.use(), cs = this.rollCs;
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.ALWAYS); gl.depthMask(true); gl.colorMask(false, false, false, false); gl.bindVertexArray(this.emptyVao);
    for (const e of eyes) { gl.viewport(e.x, 0, e.w, lh); mp.set('uVPx', [e.x, 0, e.w, lh]).set('uRoll', cs).set('uRollSrc', e.v.rollSrc).set('uRollDst', e.v.rollDst); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.colorMask(true, true, true, true); gl.depthFunc(gl.LESS);
  }
  render(views, fb, S) {
    const gl = this.gl;
    // sumi-e (optional artistic mode, Forest Walk direct path only): no pixel alignment, roll correction or nearest present
    const ink = S.style === 'sumie' && !!this.scene.bf && S.arch === 'direct' && S.mode === 4 && (!S.debug || S.debug === 12); // 12: distance (stereo test)
    this.inkOn = ink; if (ink && !this.inkNoise) this.inkNoise = inkNoiseTexture(gl);
    this.inkBlots = ink && S.inkFoliage !== 'cards'; this.inkK = S.ink; this.inkDebug = S.debug; this.blotMarks = 0; // sumi-e foliage: blots from the branch hierarchy (inkblots.js) or the leaf cards
    const dr = !ink && S.deroll && S.mode !== 1 && views.length && views[0].proj ? this.derollViews(views) : null;
    if (dr) views = dr.views;
    const rk = dr ? dr.k : 1; this.rollCs = dr ? dr.cs : null; this.rollInfo = dr ? { deg: Math.atan2(dr.cs[1], dr.cs[0]) * 180 / Math.PI, k: rk } : null;
    this.beginTimer(S);
    let cx = 0, cy = 0, cz = 0; views.forEach((v) => { cx += v.cam[0]; cy += v.cam[1]; cz += v.cam[2]; });
    const n = views.length, snap = 2;
    S.lodOrigin = [Math.round(cx / n / snap) * snap, Math.round(cy / n / snap) * snap, Math.round(cz / n / snap) * snap];
    gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    for (const v of views) { v.vpm = m4.mul(v.proj, v.view); v.inv = m4.invert(v.vpm); }
    // cyclopean head (mean of the eyes) and a basis that faces the view but stays upright (no roll)
    let F = [0, 0, 0]; for (const v of views) { F[0] -= v.view[2]; F[1] -= v.view[6]; F[2] -= v.view[10]; }
    F = norm3(F); let Rr = norm3([-F[2], 0, F[0]]); if (!isFinite(Rr[0]) || Math.hypot(F[0], F[2]) < 1e-4) Rr = [1, 0, 0];
    const head = { pos: [cx / n, cy / n, cz / n], F, R: Rr, U: [Rr[1] * F[2] - Rr[2] * F[1], Rr[2] * F[0] - Rr[0] * F[2], Rr[0] * F[1] - Rr[1] * F[0]] };
    this.dc = 0; this.tris = 0;
    if (this.scene.bf) this.bfFrame(S, views, head); // culling + geometry tiers, once for both eyes
    this.drawRanges = this.scene.cull && S.terrainCull !== false ? this.scene.cull(views) : null; // indexed scenes: visible chunk ranges, both eyes
    if (S.mode === 1) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      for (const v of views) {
        gl.viewport(...v.vp); gl.scissor(...v.vp);
        v.pixAngle = 2 / (v.proj[5] * v.vp[3]); v.artPix = v.pixAngle; v.cellK = [1, 1];
        this.sky(S, v, 0); this.conv(S, v, 0);
      }
      this.endTimer();
      return { w: views[0].vp[2], h: views[0].vp[3], gbytes: 0 };
    }
    // ---- independent resolution systems
    //   lh       internal rendering rows (G-buffer: geometry, silhouettes, visibility)
    //   artRows  artistic resolution: world-space art-texel density + art-cell size for screen-space marks
    //   geomRows (C only) silhouette resolution, between artRows and lh
    // A: everything shares the framebuffer grid (art rows = render rows). B: art density fixed, everything
    // shaded per framebuffer pixel. C: art density fixed AND shading on the art-cell grid (two-pass resolve).
    // pixel alignment experiment (deferred modes 3/4): any mode but 'head' shades per framebuffer pixel at
    // supersampled rows (alignSS x art rows) and takes each pixel's colour from its aligned cell's sample
    const align = S.mode >= 3 && S.arch !== 'forward' && !ink ? (S.align | 0) : 0;
    const userArt = Math.max(16, Math.round((S.artRows || 270) * rk)); // rolled: the level image is taller, same angular art pixel
    let lh = align > 0 ? Math.max(16, Math.min(Math.round(views[0].vp[3]), 1440, Math.max(Math.round(S.pixelHeight * rk), Math.round((S.alignSS || 3) * userArt))))
      : Math.max(16, Math.round(S.pixelHeight * rk));
    // adaptive pixel density (S.rtRows > 0): the internal rows come from the controller's tier; the art rows stay as set.
    // Never below the art rows when cells are aligned, so the art grid keeps its size.
    if (S.rtRows > 0) lh = Math.max(align > 0 ? Math.min(userArt, Math.round(views[0].vp[3])) : 16, Math.min(Math.round(views[0].vp[3]), 1440, Math.round(S.rtRows * rk)));
    const ap = align > 0 ? 'B' : S.mode >= 3 && S.mode !== 2 ? (S.resMode || 'A') : 'A';
    const hybrid = ap === 'C' && S.arch !== 'forward' && S.arch !== 'baked' && S.arch !== 'direct' && S.mode >= 3 && (!S.debug || S.debug === 10) // other debug views use the per-pixel path
      && Math.min(Math.round(S.artRows || 270), lh) < lh; // at or below the art rows C is identical to B / A: skip the extra passes
    const artRows = ap === 'A' ? lh : userArt;
    const gridRows = Math.min(artRows, lh); // the art-cell grid can never be finer than the framebuffer
    const geomRows = hybrid && S.geomRows > 0 ? Math.max(gridRows, Math.min(lh, Math.round(S.geomRows))) : lh;
    const eyes = views.map((v) => ({ v, w: Math.max(16, Math.round(lh * v.vp[2] / v.vp[3])) }));
    let x = 0, cxs = 0;
    for (const e of eyes) {
      e.x = x; x += e.w; e.v.pixAngle = 2 / (e.v.proj[5] * lh); e.v.artPix = 2 / (e.v.proj[5] * artRows);
      e.ch = gridRows; e.cw = Math.max(1, Math.round(e.w * gridRows / lh)); e.cx = cxs; cxs += e.cw;
      e.v.cellK = [e.w / e.cw, lh / e.ch];
      const gw = Math.max(1, Math.round(e.w * geomRows / lh)); e.geomK = [e.w / gw, lh / geomRows];
    }
    this.keepTargets = S.rtRows > 0 ? 3 : 0; // adaptive: keep the render targets of the last few tiers allocated
    const T = this.ensureTargets(x, lh);
    // art-texel cache: everything that shades a texel must be fixed while it is on (this experiment never re-shades)
    const baked = S.arch === 'baked' && S.mode === 4 && !this.scene.bf && (!S.debug || S.debug === 15);
    const direct = S.arch === 'direct' && S.mode === 4 && !this.scene.noDirect && !!((this.scene.surf && this.scene.surf.ok) || (this.scene.bf && this.scene.bf.atlas.ok)) && (!S.debug || S.debug === 15 || S.debug === 30 || S.debug === 31 || S.debug === 32 || S.debug === 9 || S.debug === 11 || S.debug === 12 || (S.debug >= 40 && S.debug <= 45));
    const cached = !baked && !direct && !!S.cache && !hybrid && S.arch !== 'forward' && S.mode >= 3 && (!S.debug || S.debug === 15);
    let CC = null, RQ = null; const stride = Math.max(1, S.cacheStride | 0 || 2);
    if (cached) {
      CC = this.ensureCache(S.cacheDim || 1024);
      const sig = JSON.stringify([S.mode, S.stages, S.hour, S.snow, S.overcast, S.harmony, S.palSize, S.levels, S.cluster, S.detail, S.dither, S.outline, S.strokes, S.strokeScale, S.fixedL, S.sunAz, S.artRows, lh, S.cacheScene, this.tod && this.tod.sunDir]);
      if (CC.sig !== sig) { this.clearCache(); CC.sig = sig; }
      for (const e of eyes) { e.rw = Math.ceil(e.w / stride); e.rh = Math.ceil(lh / stride); }
      RQ = this.ensureReq(eyes.reduce((a, e) => a + e.rw, 0), Math.ceil(lh / stride));
      this.cacheFrame = (this.cacheFrame || 0) + 1;
    }
    const C = hybrid ? this.ensureCoarse(cxs, gridRows) : null; // allocate before any sampler binding
    let gbytes = 0, shadeSamples = 0, bakeInfo = null, invDS = false;
    // optional per-pass timing (S.profile): forces a sync after each pass, so only for measurement
    const px1 = new Uint8Array(4), prof = S.profile ? (this.passMs = {}) : null;
    let tp = performance.now();
    const mark = (k) => { if (!prof) return; gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px1); const t = performance.now(); prof[k] = t - tp; tp = t; };
    mark('setup');
    if (S.mode === 2) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.cfb);
      for (const e of eyes) { gl.viewport(e.x, 0, e.w, lh); this.sky(S, e.v, 0); this.conv(S, e.v, 0); }
    } else if (S.arch === 'forward') {
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.cfb);
      for (const e of eyes) {
        gl.viewport(e.x, 0, e.w, lh); this.sky(S, e.v, 1);
        gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
        this.common(this.prog.forward.use(), S, e.v).set('uVP', e.v.vpm).set('uViewport', [e.x, 0, e.w, lh]);
        this.drawScene();
      }
    } else if (direct) {
      // conventional forward pass; colour = ONE direct read from the surface's fixed texture address
      const bf = !!this.scene.bf;
      this.seg('bake'); if (bf) bakeInfo = this.bfSurfStep(S, eyes, head);
      else { const K = this.surfStep(S, eyes); bakeInfo = { done: K.i, total: K.steps.length, ms: K.ms, surface: true }; }
      mark('bake');
      const ST = bf ? null : this.surfT, al = align === 1 ? 1 : 0, BT = bf ? this.bfT : null, skyOn = !bf || (S.bfOpt || {}).sky !== false;
      const skyLast = bf && (S.bfOpt || {}).skyLast !== false && (S.bfOpt || {}).reference !== true; // experiment: sky after the forest, only where nothing was drawn (same pixels)
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.cfb); gl.viewport(0, 0, x, lh);
      gl.depthMask(true);
      // fix 1 (image-identical): clear colour, depth AND stencil together, so a tiled GPU starts every tile empty instead of
      // loading last frame's colour and the packed depth-stencil from memory; depth-stencil is discarded after the pass
      invDS = bf && (S.bfOpt || {}).fullClear === true && (S.bfOpt || {}).reference !== true;
      if (invDS) { gl.disable(gl.SCISSOR_TEST); gl.colorMask(true, true, true, true); gl.clearColor(0, 0, 0, 0); gl.clearStencil(0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT); }
      else gl.clear(gl.DEPTH_BUFFER_BIT);
      if (dr) this.rollMask(eyes, lh);
      const cellO = this.cellOrigin(S, head.pos);
      const alignU = (p) => p.set('uAlign', al).set('uAlignSil', S.alignSil ? 1 : 0).set('uGravWorld', S.gravWorld === false ? 0 : 1)
        .set('uHead', cellO).set('uHeadR', head.R).set('uHeadU', head.U).set('uHeadF', head.F).set('uDebug', S.debug | 0).set('uProbe', S.bakedProbe | 0);
      const bo = S.bfOpt || {};
      const cell = !ink && bf && bo.cellShade === true && bo.reference !== true && al === 1 && !S.alignSil && !S.debug && !S.bakedProbe;
      const mvd = !ink && !cell && bf && bo.mvDirect === true && bo.reference !== true && !S.debug && skyOn && skyLast && eyes.length === 2;
      if (cell) { this.cellPass(S, T, eyes, x, lh, alignU, BT, skyOn, bo); mark('direct'); }
      else if (mvd && this.directMVPass(S, T, eyes, lh, alignU, BT, bo)) mark('direct');
      else for (const e of eyes) {
        gl.viewport(e.x, 0, e.w, lh);
        gl.disable(gl.DEPTH_TEST); this.seg('sky');
        const count = S.debug === 30 || S.debug === 31 || S.debug === 32; // 32: fragments that pass the cut-out tests, without depth test // fragment counters: additive, no sky; 30 without depth test (every rasterised fragment)
        if (S.debug === 9 || S.debug === 11 || S.debug === 12) { gl.enable(gl.SCISSOR_TEST); gl.scissor(e.x, 0, e.w, lh); gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.SCISSOR_TEST); } // evaluation: sky = white
        else if (count) { gl.enable(gl.SCISSOR_TEST); gl.scissor(e.x, 0, e.w, lh); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.SCISSOR_TEST); }
        else if (skyOn && !skyLast) {
          const kp = this.prog.bsky.use(); kp.tex('uSkyEq', this.skyEq);
          alignU(this.common(kp, S, e.v).set('uInvVP', e.v.inv));
          gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
        } else if (!skyOn) { gl.enable(gl.SCISSOR_TEST); gl.scissor(e.x, 0, e.w, lh); gl.clearColor(0.16, 0.15, 0.2, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.SCISSOR_TEST); }
        gl.enable(gl.DEPTH_TEST);
        const dp = (ink ? this.prog.ink : this.prog.direct).use();
        if (ink) inkUniforms(dp, S, this.inkNoise);
        if (bf && bo.spec === true && bo.reference !== true && !dp.rec) dp.startLog(); // fix 4: log uniforms for the per-pass variants
        if (bf) dp.tex('uAtlas', BT.atlas.t).tex('uGroundS', BT.ground.t).tex('uClip', BT.clip).tex('uImp', BT.imp.t).tex('uClu', BT.clu.t).set('uClipO', this.bfClipUniform()).set('uImpBake', 0);
        else dp.tex('uAtlas', ST.atlas).tex('uGround', ST.ground);
        alignU(this.common(dp, S, e.v).set('uVP', e.v.vpm).set('uViewport', [e.x, 0, e.w, lh]).set('uLeafCols', bf ? 256 : this.scene.surf.leafCols).set('uBakeTo', 0));
        dp.set('uEarlyCut', bf && (S.bfOpt || {}).earlyCut === true && (S.bfOpt || {}).reference !== true ? 1 : 0);
        if (count) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); if (S.debug === 30 || S.debug === 32) gl.disable(gl.DEPTH_TEST); }
        this.inkEye = ink ? e.v : null; this.inkHead = head.pos;
        this.zPreOn = bf && !count && this.terrainZPre(S, e.v.vpm, dp);
        this.seg('scene'); this.drawScene();
        this.zPreOn = false;
        if (count) { gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); }
        if (skyOn && skyLast && !count && S.debug !== 9 && S.debug !== 11 && S.debug !== 12) {
          this.seg('sky'); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
          if (ink) inkUniforms(this.prog.inkSky.use(), S, this.inkNoise).set('uInvVP', e.v.inv).set('uCam', e.v.cam).set('uSunDir', this.tod ? this.tod.sunDir : [0.3, 0.5, 0.8]);
          else { const kp = this.prog.bskyFar.use(); kp.tex('uSkyEq', this.skyEq);
            alignU(this.common(kp, S, e.v).set('uInvVP', e.v.inv)); }
          gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.depthMask(true); gl.depthFunc(gl.LESS);
        }
      }
      gl.disable(gl.DEPTH_TEST);
      mark('direct');
      if (bf && S.treeIdProbe) { this.bfTreeIdPass(S, T, eyes, x, lh, alignU, BT); gl.bindFramebuffer(gl.FRAMEBUFFER, T.cfb); } // test / bake only
      if (S.swSub && bf) { this.swPass(S, eyes, lh, alignU, BT); gl.bindFramebuffer(gl.FRAMEBUFFER, T.cfb); }
      shadeSamples = 0;
    } else if (baked) {
      // conventional forward pass; colour = one baked-table read at the pixel's (gravity-aligned) sample point
      const K = this.bakeStep(S, eyes, lh); bakeInfo = { done: K.i, total: K.views.length, ms: K.ms };
      mark('bake');
      const BT = this.bakeT, al = align === 1 ? 1 : 0;
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.cfb); gl.viewport(0, 0, x, lh);
      gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
      const alignU = (p) => p.set('uAlign', al).set('uAlignSil', S.alignSil ? 1 : 0).set('uGravWorld', S.gravWorld === false ? 0 : 1)
        .set('uHead', head.pos).set('uHeadR', head.R).set('uHeadU', head.U).set('uHeadF', head.F).set('uDebug', S.debug | 0).set('uProbe', S.bakedProbe | 0);
      for (const e of eyes) {
        gl.viewport(e.x, 0, e.w, lh);
        gl.disable(gl.DEPTH_TEST);
        const kp = this.prog.bsky.use(); kp.tex('uSkyEq', this.skyEq);
        alignU(this.common(kp, S, e.v).set('uInvVP', e.v.inv));
        gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.enable(gl.DEPTH_TEST);
        const bp = this.prog.baked.use(); bp.tex('uCKey', BT.key).tex('uAtlas', BT.atlas);
        alignU(this.common(bp, S, e.v).set('uVP', e.v.vpm).set('uViewport', [e.x, 0, e.w, lh]).set('uCDim', [BT.dim, BT.dim]));
        this.drawScene();
      }
      gl.disable(gl.DEPTH_TEST);
      mark('baked');
      shadeSamples = 0;
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.gfb);
      gl.viewport(0, 0, x, lh);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
      const z = new Float32Array(4);
      for (let i = 0; i < 4; i++) gl.clearBufferfv(gl.COLOR, i, z);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      if (dr) { this.rollMask(eyes, lh); gl.bindFramebuffer(gl.FRAMEBUFFER, T.gfb); }
      const gp = (S.gpassProbe ? this.prog.gprobe : this.prog.gpass).use();
      for (const e of eyes) {
        gl.viewport(e.x, 0, e.w, lh);
        this.common(gp, S, e.v).set('uVP', e.v.vpm).set('uViewport', [e.x, 0, e.w, lh]);
        this.zPreOn = !!this.scene.bf && this.terrainZPre(S, e.v.vpm, gp);
        this.drawScene(); this.zPreOn = false;
      }
      mark('gpass');
      gl.disable(gl.DEPTH_TEST);
      const rp = this.prog.resolve.use();
      rp.tex('uG0', T.g[0]).tex('uG1', T.g[1]).tex('uG2', T.g[2]).tex('uG3', T.g[3]).tex('uDepth', T.depth);
      const eyeU = (e, pass) => this.common(rp, S, e.v).set('uOrigin', [e.x, 0]).set('uSize', [e.w, lh]).set('uInvVP', e.v.inv).set('uVP', e.v.vpm)
        .set('uDebug', S.debug).set('uStrokes', S.strokes ? 1 : 0).set('uPass', pass)
        .set('uCOrigin', [e.cx, 0]).set('uCSize', [e.cw, e.ch]).set('uGeomK', e.geomK)
        .set('uAlign', align).set('uAlignSil', S.alignSil ? 1 : 0).set('uGravWorld', S.gravWorld === false ? 0 : 1)
        .set('uAnchor', S.lodOrigin).set('uHead', head.pos).set('uHeadR', head.R).set('uHeadU', head.U).set('uHeadF', head.F);
      gbytes = x * lh * (16 + 4); // G-buffer write (4xRGBA8 + depth)
      if (cached) {
        // 1) per eye: request texels the cache lacks (coarse grid, jittered over 4 frames), 2) fill them with the
        // full grammar, scattered as points. Left eye first: the right eye then finds the shared texels cached.
        const jit = stride > 1 ? [(this.cacheFrame & 1) % stride, ((this.cacheFrame >> 1) & 1) % stride] : [0, 0];
        let rx = 0; gl.disable(gl.BLEND);
        for (const e of eyes) {
          const qp = this.prog.creq.use();
          qp.tex('uG0', T.g[0]).tex('uG1', T.g[1]).tex('uG2', T.g[2]).tex('uG3', T.g[3]).tex('uDepth', T.depth).tex('uCKey', CC.key);
          this.common(qp, S, e.v).set('uOrigin', [e.x, 0]).set('uSize', [e.w, lh]).set('uInvVP', e.v.inv).set('uVP', e.v.vpm)
            .set('uAlign', align).set('uAlignSil', S.alignSil ? 1 : 0).set('uGravWorld', S.gravWorld === false ? 0 : 1)
            .set('uAnchor', S.lodOrigin).set('uHead', head.pos).set('uHeadR', head.R).set('uHeadU', head.U).set('uHeadF', head.F)
            .set('uCDim', [CC.dim, CC.dim]).set('uReqOrigin', [rx, 0]).set('uReqStride', stride).set('uReqJit', jit);
          gl.bindFramebuffer(gl.FRAMEBUFFER, RQ.fb); gl.viewport(rx, 0, e.rw, e.rh);
          gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
          const up = this.prog.cupd.use();
          up.tex('uG0', T.g[0]).tex('uG1', T.g[1]).tex('uG2', T.g[2]).tex('uG3', T.g[3]).tex('uDepth', T.depth).tex('uReq', RQ.tex);
          this.common(up, S, e.v).set('uOrigin', [e.x, 0]).set('uSize', [e.w, lh]).set('uInvVP', e.v.inv).set('uVP', e.v.vpm)
            .set('uDebug', 0).set('uStrokes', S.strokes ? 1 : 0).set('uPass', 0).set('uAlign', 0)
            .set('uCDim', [CC.dim, CC.dim]).set('uReqOrigin', [rx, 0]).set('uReqSize', [e.rw, e.rh]);
          gl.bindFramebuffer(gl.FRAMEBUFFER, CC.fb); gl.viewport(0, 0, CC.dim, CC.dim);
          gl.drawArrays(gl.POINTS, 0, e.rw * e.rh);
          rx += e.rw;
        }
        mark('cacheFill');
        // 3) resolve: spatial pixel projection + cache lookup, no material grammar
        gl.bindFramebuffer(gl.FRAMEBUFFER, T.cfb);
        const cr = this.prog.cres.use();
        cr.tex('uG0', T.g[0]).tex('uG1', T.g[1]).tex('uG2', T.g[2]).tex('uG3', T.g[3]).tex('uDepth', T.depth).tex('uCKey', CC.key).tex('uCCol', CC.color);
        for (const e of eyes) {
          gl.viewport(e.x, 0, e.w, lh);
          this.common(cr, S, e.v).set('uOrigin', [e.x, 0]).set('uSize', [e.w, lh]).set('uInvVP', e.v.inv).set('uVP', e.v.vpm).set('uDebug', S.debug).set('uStrokes', S.strokes ? 1 : 0)
            .set('uAlign', align).set('uAlignSil', S.alignSil ? 1 : 0).set('uGravWorld', S.gravWorld === false ? 0 : 1)
            .set('uAnchor', S.lodOrigin).set('uHead', head.pos).set('uHeadR', head.R).set('uHeadU', head.U).set('uHeadF', head.F).set('uCDim', [CC.dim, CC.dim]);
          gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        mark('resolve');
        gbytes += x * lh * (20 + 16 + 4 * 4 + 4);
        shadeSamples = 0; // grammar evaluations happen only for texels not cached yet (see cache.fills via the harness)
      } else if (hybrid) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, C.fb);
        for (const e of eyes) { gl.viewport(e.cx, 0, e.cw, e.ch); eyeU(e, 1); gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3); }
        mark('coarse');
        // compose (small program): same-surface cell colour + full-resolution outlines; marks stencil 0 where done
        gl.bindFramebuffer(gl.FRAMEBUFFER, T.cfb);
        gl.clearStencil(1); gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.enable(gl.STENCIL_TEST); gl.stencilMask(0xff); gl.stencilFunc(gl.ALWAYS, 0, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        const cp = this.prog.compose.use();
        cp.tex('uG0', T.g[0]).tex('uG1', T.g[1]).tex('uG2', T.g[2]).tex('uG3', T.g[3]).tex('uDepth', T.depth).tex('uCoarse', C.color).tex('uCoarseInfo', C.info);
        for (const e of eyes) {
          gl.viewport(e.x, 0, e.w, lh);
          this.common(cp, S, e.v).set('uOrigin', [e.x, 0]).set('uSize', [e.w, lh]).set('uInvVP', e.v.inv).set('uVP', e.v.vpm).set('uDebug', S.debug)
            .set('uCOrigin', [e.cx, 0]).set('uCSize', [e.cw, e.ch]).set('uGeomK', e.geomK).set('uExact', S.hybridExact ? 1 : 0);
          gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        mark('compose');
        // fallback: full artistic shading only where the stencil is still 1
        if (S.debug !== 10 && S.hybridExact) {
          gl.stencilFunc(gl.EQUAL, 1, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
          rp.use();
          for (const e of eyes) { gl.viewport(e.x, 0, e.w, lh); eyeU(e, 2); gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3); }
        }
        gl.disable(gl.STENCIL_TEST);
        mark('fallback');
        // coarse: G-buffer reads at representatives (+ ~4 neighbour taps for outline/blades), 8 B write;
        // compose: own G0+depth, 1-9 representative G0+depth taps (typ. ~1.3), outline taps, 8 B coarse read, 4 B write
        gbytes += cxs * gridRows * (20 * 5 + 8) + x * lh * (8 + 8 * 1.3 + 4 * 4 + 8 + 4);
        shadeSamples = cxs * gridRows; // + fallback pixels (measured separately with debug view 10)
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, T.cfb);
        for (const e of eyes) { gl.viewport(e.x, 0, e.w, lh); eyeU(e, 0); gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3); }
        mark('resolve');
        gbytes += x * lh * (20 + 4 * 4 + 4); // G read + outline taps + colour write
        shadeSamples = x * lh;
      }
    }
    // actors (the Zombie Lab's zombies, gun and hands) on the deferred path, which volume maps use: the G-buffer's depth is
    // copied into the colour target's depth, then the direct program's actor pass draws over the resolved image. Only
    // while there are actors; nothing else is drawn differently.
    if (!direct && !baked && S.mode !== 2 && S.arch !== 'forward' && this.actors && this.actors.n && this.scene.bf && this.prog.direct && !S.debug) {
      this.seg('actors');
      if (!this.depthCopy) this.depthCopy = new Prog(gl, SH.FULL_VS, SH.DEPTH_COPY_FS, 'depth copy');
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.cfb); gl.viewport(0, 0, x, lh);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.ALWAYS); gl.depthMask(true); gl.colorMask(false, false, false, false);
      this.depthCopy.use().tex('uDepth', T.depth); gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.colorMask(true, true, true, true); gl.depthFunc(gl.LESS);
      const al = align === 1 ? 1 : 0, cellO = this.cellOrigin(S, head.pos), dp = this.prog.direct;
      for (const e of eyes) {
        gl.viewport(e.x, 0, e.w, lh); dp.use();
        this.common(dp, S, e.v).set('uVP', e.v.vpm).set('uViewport', [e.x, 0, e.w, lh]).set('uAlign', al).set('uAlignSil', S.alignSil ? 1 : 0).set('uGravWorld', S.gravWorld === false ? 0 : 1)
          .set('uHead', cellO).set('uHeadR', head.R).set('uHeadU', head.U).set('uHeadF', head.F).set('uDebug', 0).set('uProbe', 0);
        this.actorDraw(dp);
      }
      gl.bindVertexArray(null); gl.disable(gl.DEPTH_TEST); mark('actors');
    }
    // nearest-neighbour present into the final target
    if (invDS && !S.swSub) { gl.bindFramebuffer(gl.FRAMEBUFFER, T.cfb); gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.DEPTH_STENCIL_ATTACHMENT]); }
    this.seg('present');
    gl.disable(gl.DEPTH_TEST);
    if (!Array.isArray(fb)) gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    const up = ink ? ({ nearest: 0, sharp: 1, soft: 2 })[S.inkUpscale || 'sharp'] ?? 1 : 0, smooth = up > 0; // sumi-e upscale
    if (smooth !== !!T.linear) { gl.bindTexture(gl.TEXTURE_2D, T.color); const f = smooth ? gl.LINEAR : gl.NEAREST; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f); T.linear = smooth; } // sumi-e: one filtered read
    const pp = this.prog.present.use().tex('uSrc', T.color);
    // overlay anchor: a point 1.5 m straight ahead of the head and slightly up, projected into each eye (fixed in view, correct stereo depth)
    const hc = [0, 1, 2].map((k) => eyes.reduce((t, e) => t + e.v.cam[k], 0) / eyes.length);
    const hudAt = (v) => { const V = v.view, Pm = v.proj, vp = v.vp;
      const ex = V[0] * hc[0] + V[4] * hc[1] + V[8] * hc[2] + V[12], ey = V[1] * hc[0] + V[5] * hc[1] + V[9] * hc[2] + V[13], ez = V[2] * hc[0] + V[6] * hc[1] + V[10] * hc[2] + V[14];
      const x = ex, y = ey - 0.02, z = ez - 1.5, w = Pm[3] * x + Pm[7] * y + Pm[11] * z + Pm[15];
      const nx = (Pm[0] * x + Pm[4] * y + Pm[8] * z + Pm[12]) / w, ny = (Pm[1] * x + Pm[5] * y + Pm[9] * z + Pm[13]) / w;
      return [vp[0] + (nx * 0.5 + 0.5) * vp[2], vp[1] + (ny * 0.5 + 0.5) * vp[3]]; };
    for (const [i, e] of eyes.entries()) {
      if (Array.isArray(fb)) gl.bindFramebuffer(gl.FRAMEBUFFER, fb[i]);
      const ov = dr ? dr.orig[i] : e.v; // the display eye (rolled) when the image was rendered level
      gl.viewport(...ov.vp);
      pp.set('uRollOn', dr ? 1 : 0).set('uSmooth', up); if (dr) pp.set('uRoll', dr.cs).set('uRollSrc', e.v.rollSrc).set('uRollDst', e.v.rollDst);
      pp.set('uSrcRect', [e.x, 0, e.w, lh]).set('uDstRect', ov.vp).set('uPosterize', S.mode === 2 && S.posterize ? S.palSize * 1.5 : 0)
        .set('uBadge', [performance.now() < (S.badgeUntil || 0) ? 1 : 0, S.align | 0, (S.artRows || 270) / 540, S.alignSil ? 1 : 0])
        .set('uMeter', [S.meter || this.hudForce ? 1 : 0, S.fps || 0, cached ? 1 : 0, direct ? 2 : baked ? 1 : 0]).set('uHudOn', ((S.meter && S.hud) || this.hudForce) && this.hudTex ? 1 : 0).set('uHudAt', hudAt(ov));
      if (this.hudTex) pp.tex('uHud', this.hudTex);
      gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    mark('present');
    this.endTimer();
    return { w: x, h: lh, passMs: prof, segMs: this.segMs, gbytes: gbytes + x * lh * 4, shadeSamples, artRows, gridRows, geomRows, approach: hybrid ? 'C' : ap, align, cached, baked, direct, bake: bakeInfo, bakeBytes: baked ? this.bakeT.bytes + (this.bakeQ ? this.bakeQ.bytes : 0) + 2048 * 1024 * 4 : direct ? (this.scene.bf ? this.bfTexBytes() : this.surfT.bytes + (this.surfScratch ? SURF_SIZE * SURF_SIZE * 4 : 0)) + 2048 * 1024 * 4 : 0, cacheBytes: cached ? CC.bytes + RQ.bytes : 0, targetBytes: this.targetBytes || 0 };
  }
  sky(S, v, banded) {
    const gl = this.gl;
    if (this.scene.bf && (S.bfOpt || {}).sky === false) { gl.clearColor(0.16, 0.15, 0.2, 1); gl.clear(gl.COLOR_BUFFER_BIT); return; } // Battlefield toggle
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
    this.common(this.prog.sky.use(), S, v).set('uInvVP', v.inv).set('uBanded', banded);
    gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);
  }
  conv(S, v) {
    const gl = this.gl;
    gl.enable(gl.DEPTH_TEST); gl.clear(gl.DEPTH_BUFFER_BIT);
    this.common(this.prog.conv.use(), S, v).set('uVP', v.vpm).set('uPosterize', 0);
    this.drawScene();
  }
  // rough texture-memory estimate for the HUD: the textures this renderer allocates (render targets, maps, baked art)
  texBytesEstimate() {
    const env = this.scene.env ? this.scene.env.N * this.scene.env.N * 8 : 0;
    return (this.targetBytes || 0) + (this.targetPool || []).reduce((t, P) => t + P.w * P.h * 28, 0) + this.shadowSize * this.shadowSize * 4 + 512 * 512 * 4 + env + EMPH_DIM[0] * EMPH_DIM[1] * EMPH_DIM[2]
      + (this.skyEq ? 2048 * 1024 * 4 : 0) + (this.surfT ? this.surfT.bytes : 0) + (this.bakeT ? this.bakeT.bytes : 0) + (this.cache ? this.cache.bytes || 0 : 0)
      + (this.bfTexBytes ? this.bfTexBytes() : 0);
  }
  // GPU time in named segments (one timer query each; queries cannot nest, so a segment ends where the next begins).
  // With S.profile the same segments are also timed on the CPU after a forced sync (for software GPUs without timers).
  beginTimer(S) {
    this.segName = null; this.segQ = null; this.segFrame = null;
    this.segMs = S && S.profile ? {} : null; this.segT = performance.now();
    if (this.timerExt && this.queries.length < 8) this.segFrame = { q: [] };
    this.seg('setup');
    return null;
  }
  // per-art-cell shading (experiment): 1) visibility: every surface's cut-outs and depth, writing only a 32-bit surface id;
  // 2) shading: the same geometry again at equal depth, the full artistic shader once per surface per art cell (other
  // pixels of that surface store a pointer to the pixel that shaded the cell); 3) resolve: follow the pointers.
  // bo.cellStop (Quest timing): 1 stops after visibility, 2 after shading (no resolve: the image is incomplete).
  cellPass(S, T, eyes, x, lh, alignU, BT, skyOn, bo) {
    const gl = this.gl;
    if (!T.cell) {
      const id = this.texture(T.w, T.h, gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT, null, gl.NEAREST);
      const shade = this.texture(T.w, T.h, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST);
      T.cell = { id, shade, vfb: this.fbo([id], null, T.rb, true), sfb: this.fbo([shade], null, T.rb, true) };
    }
    const C = T.cell, stop = bo.cellStop | 0;
    const bind = (p, e) => {
      p.tex('uAtlas', BT.atlas.t).tex('uGroundS', BT.ground.t).tex('uClip', BT.clip).tex('uImp', BT.imp.t).tex('uClu', BT.clu.t).set('uClipO', this.bfClipUniform()).set('uImpBake', 0);
      alignU(this.common(p, S, e.v).set('uVP', e.v.vpm).set('uViewport', [e.x, 0, e.w, lh]).set('uLeafCols', 256).set('uBakeTo', 0));
    };
    // multiview probe (timing only, the image is not completed): visibility for both eyes in one pass of draws
    if (bo.cellMV && this.cellMVPass(S, eyes, lh, alignU, bind)) return;
    // 1) visibility
    this.seg('cell-vis');
    gl.bindFramebuffer(gl.FRAMEBUFFER, C.vfb); gl.viewport(0, 0, x, lh);
    gl.depthMask(true); gl.clearBufferuiv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS);
    const vp = this.prog.cellVis.use();
    this.segPre = 'vis:'; for (const e of eyes) { gl.viewport(e.x, 0, e.w, lh); bind(vp, e); vp.set('uEarlyCut', 1); this.drawScene(); } this.segPre = null;
    if (stop === 1) { gl.disable(gl.DEPTH_TEST); gl.bindFramebuffer(gl.FRAMEBUFFER, T.cfb); return; }
    // 2) shading: depth already final, no writes; only the visibility winner's fragments pass (LEQUAL + id check)
    this.seg('cell-shade');
    gl.bindFramebuffer(gl.FRAMEBUFFER, C.sfb); gl.viewport(0, 0, x, lh);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.depthMask(false); gl.depthFunc(gl.LEQUAL);
    const sp = this.prog.cellShade.use();
    this.segPre = 'shade:'; for (const e of eyes) { gl.viewport(e.x, 0, e.w, lh); bind(sp, e); sp.set('uEarlyCut', 0).tex('uVisId', C.id); this.drawScene(); } this.segPre = null;
    gl.depthMask(true); gl.depthFunc(gl.LESS); gl.disable(gl.DEPTH_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.cfb); gl.viewport(0, 0, x, lh);
    if (stop === 2) return;
    // 3) resolve into the colour target, then the sky where nothing was drawn (the depth buffer is shared)
    this.seg('cell-resolve');
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    this.prog.cellRes.use().tex('uShade', C.shade).set('uCellDbg', bo.cellDbg ? 1 : 0);
    gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (skyOn) {
      this.seg('sky'); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
      const kp = this.prog.bskyFar.use(); kp.tex('uSkyEq', this.skyEq);
      for (const e of eyes) { gl.viewport(e.x, 0, e.w, lh); alignU(this.common(kp, S, e.v).set('uInvVP', e.v.inv)); gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3); }
      gl.depthMask(true); gl.depthFunc(gl.LESS); gl.disable(gl.DEPTH_TEST);
    }
  }
  // Multiview for the whole current direct path (experiment, bo.mvDirect): both eyes drawn by one pass of draws into
  // two-layer arrays (colour + depth), sky last per layer, then each layer copied into its half of the colour target.
  // Same shaders as the per-eye loop (only uVP and uCam become per-view). False when multiview is missing (caller falls back).
  directMVPass(S, T, eyes, lh, alignU, BT, bo) {
    const gl = this.gl, ext = this.mvExt === undefined ? (this.mvExt = gl.getExtension('OVR_multiview2')) : this.mvExt;
    if (!ext) { this.mvDirectOk = false; return false; }
    const w = eyes[0].w;
    if (eyes[1].w !== w) { this.mvDirectOk = false; return false; }
    if (!this.mvD || this.mvD.w !== w || this.mvD.h !== lh) {
      if (this.mvD) { gl.deleteTexture(this.mvD.c); gl.deleteTexture(this.mvD.d); gl.deleteFramebuffer(this.mvD.fb); gl.deleteFramebuffer(this.mvD.rf); }
      const arr = (ifmt) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, ifmt, w, lh, 2);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST); return t; };
      const c = arr(gl.RGBA8), d = arr(gl.DEPTH_COMPONENT24), fb = gl.createFramebuffer(), rf = gl.createFramebuffer();
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fb);
      ext.framebufferTextureMultiviewOVR(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, c, 0, 0, 2);
      ext.framebufferTextureMultiviewOVR(gl.DRAW_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, d, 0, 0, 2);
      const ok = gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      this.mvD = { w, h: lh, c, d, fb, rf, ok };
    }
    if (!this.mvD.ok) { this.mvDirectOk = false; return false; }
    let dp, kp; try { dp = this.prog.directMV; kp = this.prog.bskyFarMV; } catch (e) { console.warn(e); this.mvDirectOk = false; this.mvDirectWhy = String(e.message || e).slice(0, 120); return false; }
    const e0 = eyes[0], e1 = eyes[1], M = this.mvD;
    this.seg('mv-scene');
    gl.bindFramebuffer(gl.FRAMEBUFFER, M.fb); gl.viewport(0, 0, w, lh);
    gl.depthMask(true); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS);
    dp.use();
    dp.tex('uAtlas', BT.atlas.t).tex('uGroundS', BT.ground.t).tex('uClip', BT.clip).tex('uImp', BT.imp.t).tex('uClu', BT.clu.t).set('uClipO', this.bfClipUniform()).set('uImpBake', 0);
    alignU(this.common(dp, S, e0.v).set('uViewport', [0, 0, w, lh]).set('uLeafCols', 256).set('uBakeTo', 0));
    dp.set('uVPMV', [...e0.v.vpm, ...e1.v.vpm]).set('uCamMV', [...e0.v.cam, ...e1.v.cam]).set('uEarlyCut', bo.earlyCut === true ? 1 : 0);
    this.segPre = 'mv:'; this.drawScene(); this.segPre = null;
    this.seg('mv-sky'); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
    kp.use().tex('uSkyEq', this.skyEq);
    alignU(this.common(kp, S, e0.v)); kp.set('uInvVPMV', [...e0.v.inv, ...e1.v.inv]).set('uCamMV', [...e0.v.cam, ...e1.v.cam]);
    gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true); gl.depthFunc(gl.LESS); gl.disable(gl.DEPTH_TEST);
    // copy the layers into the two halves of the colour target (the present pass reads that)
    this.seg('mv-copy');
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.cfb); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, M.rf);
    for (const [L, e] of eyes.entries()) {
      gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, M.c, 0, L);
      gl.blitFramebuffer(0, 0, w, lh, e.x, 0, e.x + w, lh, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.cfb);
    this.mvDirectOk = true;
    return true;
  }
  // OVR_multiview2 visibility pass into two-layer arrays (id + depth). False when the extension is missing.
  cellMVPass(S, eyes, lh, alignU, bind) {
    const gl = this.gl, ext = this.mvExt === undefined ? (this.mvExt = gl.getExtension('OVR_multiview2')) : this.mvExt;
    if (!ext || eyes.length !== 2) { this.cellMVOk = false; return false; }
    const w = eyes[0].w;
    if (!this.mvT || this.mvT.w !== w || this.mvT.h !== lh) {
      if (this.mvT) { gl.deleteTexture(this.mvT.id); gl.deleteTexture(this.mvT.d); gl.deleteFramebuffer(this.mvT.fb); }
      const arr = (ifmt) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, t); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, ifmt, w, lh, 2);
        gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.NEAREST); return t; };
      const id = arr(gl.R32UI), d = arr(gl.DEPTH_COMPONENT24), fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fb);
      ext.framebufferTextureMultiviewOVR(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, id, 0, 0, 2);
      ext.framebufferTextureMultiviewOVR(gl.DRAW_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, d, 0, 0, 2);
      const ok = gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
      this.mvT = { w, h: lh, id, d, fb, ok };
    }
    if (!this.mvT.ok) { this.cellMVOk = false; return false; }
    let mp; try { mp = this.prog.cellVisMV; } catch (e) { console.warn(e); this.mvExt = null; this.cellMVOk = false; return false; }
    this.seg('cell-vis-mv');
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.mvT.fb); gl.viewport(0, 0, w, lh);
    gl.depthMask(true); gl.clearBufferuiv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS);
    mp.use(); bind(mp, { ...eyes[0], x: 0 }); mp.set('uEarlyCut', 1)
      .set('uVPMV', [...eyes[0].v.vpm, ...eyes[1].v.vpm]).set('uCamMV', [...eyes[0].v.cam, ...eyes[1].v.cam]);
    this.drawScene();
    gl.disable(gl.DEPTH_TEST); this.cellMVOk = true;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.targets.cfb);
    return true;
  }
  // wait for the GPU: read one pixel of a private 1x1 target (works whatever framebuffer is bound)
  gpuSync() {
    const gl = this.gl;
    const dr = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), rd = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    if (!this.syncFb) { const t = this.texture(1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, null, gl.NEAREST); this.syncFb = this.fbo([t], null, null, false); this.px1 = new Uint8Array(4); }
    const sc = gl.isEnabled(gl.SCISSOR_TEST); if (sc) gl.disable(gl.SCISSOR_TEST);
    // a clear queued after all earlier work: the read waits for it, and the GPU runs work in order, so for everything before it
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.syncFb); gl.clear(gl.COLOR_BUFFER_BIT); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.px1);
    if (sc) gl.enable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dr); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, rd);
  }
  // Application Space Warp (experiment): motion vectors (RGBA16F, current minus previous NDC) and depth for the compositor,
  // into the textures the WebXR projection layer gives for this frame (both eyes, one multiview pass). S.swSub = [sub per eye]
  // with mvTex, depthTex, w, h. Uses the visibility-pass cut-outs, so depth matches the drawn surfaces. S.swMover = optional
  // moving tree {now, prev}. The previous view-projection per eye is kept here; the first frame uses the current one (zero motion).
  swPass(S, eyes, lh, alignU, BT) {
    const gl = this.gl, ext = this.mvExt === undefined ? (this.mvExt = gl.getExtension('OVR_multiview2')) : this.mvExt, sub = S.swSub;
    this.swOk = false;
    if (!ext || eyes.length !== 2 || !sub[0].mvTex) { this.swWhy = !ext ? 'no multiview' : 'no motion-vector texture'; return; }
    let mp; try { mp = this.prog.swMV; } catch (e) { console.warn(e); this.swWhy = 'shader: ' + String(e.message || e).slice(0, 80); return; }
    this.seg('spacewarp-mv');
    if (!this.swFb) this.swFb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.swFb);
    ext.framebufferTextureMultiviewOVR(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, sub[0].mvTex, 0, sub[0].layer0 | 0, 2);
    ext.framebufferTextureMultiviewOVR(gl.DRAW_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, sub[0].depthTex, 0, sub[0].layer0 | 0, 2);
    const st = gl.checkFramebufferStatus(gl.DRAW_FRAMEBUFFER);
    if (st !== gl.FRAMEBUFFER_COMPLETE) { this.swWhy = 'framebuffer 0x' + st.toString(16); return; }
    const w = sub[0].w, h = sub[0].h;
    gl.viewport(0, 0, w, h); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS);
    const prev = this.swPrev && this.swPrev.length === 2 ? this.swPrev : eyes.map((e) => e.v.vpm), mv = S.swMover;
    mp.use();
    mp.tex('uAtlas', BT.atlas.t).tex('uGroundS', BT.ground.t).tex('uClip', BT.clip).tex('uImp', BT.imp.t).tex('uClu', BT.clu.t).set('uClipO', this.bfClipUniform()).set('uImpBake', 0);
    alignU(this.common(mp, S, eyes[0].v).set('uVP', eyes[0].v.vpm).set('uViewport', [0, 0, eyes[0].w, lh]).set('uLeafCols', 256).set('uBakeTo', 0));
    mp.set('uEarlyCut', 1).set('uVPMV', [...eyes[0].v.vpm, ...eyes[1].v.vpm]).set('uCamMV', [...eyes[0].v.cam, ...eyes[1].v.cam])
      .set('uVPPrevMV', [...prev[0], ...prev[1]]).set('uUgTimePrev', this.swTimePrev ?? (S.time || 0))
      .set('uMoverNow', mv ? mv.now : [0, -1e4, 0]).set('uMoverPrev', mv ? mv.prev : [0, -1e4, 0]);
    this.segPre = 'sw:'; this.drawScene(); this.segPre = null;
    // sky: where the depth is still clear, the far plane moving with the head (depth stays far, no writes)
    gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
    this.prog.swSky.use().set('uInvMV', [...eyes[0].v.inv, ...eyes[1].v.inv]).set('uVPPrevMV', [...prev[0], ...prev[1]]);
    gl.bindVertexArray(this.emptyVao); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true); gl.depthFunc(gl.LESS); gl.disable(gl.DEPTH_TEST);
    this.swPrev = eyes.map((e) => e.v.vpm); this.swTimePrev = S.time || 0; this.swOk = true; this.swWhy = '';
  }
  seg(name) {
    const gl = this.gl;
    if (name && this.segPre && !name.includes('-')) name = this.segPre + name; // subsystem segments inside a named pass
    if (this.segMs) { this.gpuSync(); const t = performance.now(); if (this.segName) this.segMs[this.segName] = (this.segMs[this.segName] || 0) + t - this.segT; this.segT = t; }
    if (this.segFrame) {
      const ext = this.timerExt;
      if (this.segQ) { gl.endQuery(ext.TIME_ELAPSED_EXT); this.segQ = null; }
      if (name) { const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); this.segQ = q; this.segFrame.q.push([name, q]); }
    }
    this.segName = name;
  }
  endTimer() {
    this.seg(null);
    const gl = this.gl, ext = this.timerExt;
    if (this.segFrame) this.queries.push(this.segFrame); this.segFrame = null;
    this.gpuLast = null;
    while (this.queries.length) { // frames resolve in order; a frame is ready when its last segment is
      const f = this.queries[0], last = f.q[f.q.length - 1];
      if (last && !gl.getQueryParameter(last[1], gl.QUERY_RESULT_AVAILABLE)) break;
      const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT), passes = {}; let total = 0;
      for (const [k, q] of f.q) { if (!disjoint) { const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; passes[k] = (passes[k] || 0) + ms; total += ms; } gl.deleteQuery(q); }
      this.queries.shift();
      if (disjoint) continue;
      this.gpuMs = this.gpuMs * 0.9 + total * 0.1; this.gpuLast = { total, passes };
      this.gpuPassMs = this.gpuPassMs || {};
      for (const k of new Set([...Object.keys(this.gpuPassMs), ...Object.keys(passes)])) this.gpuPassMs[k] = (this.gpuPassMs[k] || 0) * 0.95 + (passes[k] || 0) * 0.05;
    }
  }
}

installBattlefield(Renderer, Prog, PROGS);
