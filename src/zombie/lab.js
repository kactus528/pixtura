// Zombie Lab: a VR zombie survival sandbox on the Forest Walk map, and a test bed for the renderer and the atmosphere.
// This file wires the pieces together and builds the panel:
//   world.js    the shared environment (one bake: hearing, sight, navigation, collision; one sound-event bus; game clock)
//   zombies.js  the horde (behaviour, senses, movement, animation as capsules)
//   player.js   the grounded player (locomotion, the handgun, health)
//   gore.js     blood spray, marks (splats, pools, bullet holes) and the ammunition boxes zombies drop
// Levels: kill every zombie to clear a level, then go on to the next (more zombies) or quit to the Forest Walk.
// Rendering: zombies, the gun, the hands, the muzzle flash and the comfort vignette are capsules handed to the renderer
// each frame (R.actors), drawn after the trees by the direct program's actor pass (bfrender.js actorDraw).
// Nothing here changes the other modes: entering stores the render settings it touches and leaving puts them back.
import { EnvWorld } from './world.js';
import { Horde, Z_DEFAULTS } from './zombies.js';
import { ZPlayer, P_DEFAULTS, frameOf } from './player.js';
import { Gore, G_DEFAULTS } from './gore.js';
import { BF } from '../battlefield.js';
import { VEC } from '../vecimp.js';
import { m4 } from '../math.js';
import { Campaign } from './campaign.js';
import { floorLayer } from '../terrain/floor.js';

// a volumetric map's walking floor, from the scene's start (rebuilt when the map has been edited since)
function volFloor(sc) {
  const T = sc.terrain, map = T.map, ver = T.edits || 0;
  if (!T.floor || T.floor.map !== map || T.floor.ver !== ver) {
    const p = sc.player.pos, g = map.ground(p[0], p[1] + 1.7, p[2], 0.8, 8) ?? p[1];
    T.floor = { map, ver, F: floorLayer(map, [p[0], g, p[2]], { under: (map.doc.constraints && map.doc.constraints.under) || [] }) };
  }
  return T.floor;
}

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const clone = (o) => JSON.parse(JSON.stringify(o));
const START_TREES = 350;

// ---- render settings (the panel's "Rendering" and the presets)
export const R_DEFAULTS = { trees: START_TREES, shading: 'direct', align: 1, artRows: 270, alignSS: 3, resMode: 'manual', fullGeo: false, lodMul: 1, clusters: true,
  imp: false, impMul: 1, vimp: false, vimpAgg: false, vec: false, vecMode: 'auto', vecForce: 2, vecDist: [0, 18, 32, 50], vecV0: false, vecNear: 0, vecMin: 0, vecMax: 3,
  shadows: true, haze: 1, sw: false, understory: true, ugLod: 1 };
export const PERF_DEFAULTS = { zombies: Z_DEFAULTS.count, aiHz: Z_DEFAULTS.aiHz, animDist: Z_DEFAULTS.animDist, simDist: Z_DEFAULTS.simDist, drawDist: Z_DEFAULTS.drawDist, audioDist: Z_DEFAULTS.audioDist, voices: 8, navAge: 1.5, separate: true };
const PRESETS = {
  original: { name: 'Original forest renderer', note: 'The Forest Walk exactly as it renders today: real trees at every distance, adaptive foliage levels, gravity pixels.', r: {}, p: {} },
  distantVec: { name: 'Distant vector impostors only', note: 'Real trees nearby and in the middle distance; the painted vector shapes only for the background (masses from 40 m, crowns from 60 m).',
    r: { vec: true, vecMode: 'distance', vecDist: [0, 0, 40, 60], vecV0: false, vecNear: 35, vecMin: 2, vecMax: 3 }, p: {} },
  aggressiveVec: { name: 'Aggressive vector optimisation', note: 'Vector shapes from 12 m (clumps), 22 m (masses) and 35 m (crowns): the cheapest trees, flattest look.',
    r: { vec: true, vecMode: 'distance', vecDist: [0, 12, 22, 35], vecNear: 0, vecMin: 1, vecMax: 3, lodMul: 0.8 }, p: {} },
  fidelity: { name: 'Maximum visual fidelity', note: 'More art rows, geometry detail kept farther out, denser understory detail, no impostors. Not expected to hold 72 Hz on Quest 2.',
    r: { artRows: 360, lodMul: 1.6, ugLod: 1.5, shadows: true, haze: 1 }, p: { animDist: 40, aiHz: 15, voices: 12 } },
  performance: { name: 'Maximum performance', note: 'Fewer trees, coarser art, automatic resolution, aggressive vector impostors, fewer and cheaper zombies.',
    r: { trees: 250, artRows: 220, alignSS: 2, resMode: 'auto', lodMul: 0.7, vec: true, vecMode: 'distance', vecDist: [0, 12, 22, 35], vecMin: 1, ugLod: 0.6 },
    p: { zombies: 8, aiHz: 6, animDist: 15, simDist: 45, drawDist: 55, audioDist: 35, voices: 6, navAge: 3 } },
};
const PKEY = 'pixtura.zombielab.presets.v1', SKEY = 'pixtura.zombielab.settings.v1';

const ARCADE_HZ = 36; // the Arcade stages' frame-rate target: the player asked for resolution over frame rate (36 = half of 72 Hz, an even cadence; 30 would judder)
export function initZombieLab(app) {
  const { root, S, R, atmo, player: rig, cam, keys, canvas } = app;
  const el = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstChild; };
  const store = (() => { try { return JSON.parse(localStorage.getItem(PKEY) || '{}'); } catch (e) { return {}; } })();
  const saved = (() => { try { return JSON.parse(localStorage.getItem(SKEY) || 'null'); } catch (e) { return null; } })();
  const ZL = { active: false, rs: { ...R_DEFAULTS, ...(saved && saved.rs) }, ps: { ...PERF_DEFAULTS, ...(saved && saved.ps) }, pc: { ...P_DEFAULTS, ...(saved && saved.pc) }, zc: { ...Z_DEFAULTS, ...G_DEFAULTS, ...(saved && saved.zc) }, level: 1, clearedT: 0, calledT: 0, pickMsg: null,
    preset: (saved && saved.preset) || 'original', world: null, horde: null, pl: null, st: { ms: 0, shapes: 0, frames: 0, actorsDrawn: true }, prev: null, maxH: 1.6, pitch: 0, keyPrev: {} };
  ZL.base = { artRows: S.artRows, alignSS: S.alignSS, resMode: app.AR.cfg.mode }; // "Original": the page's own defaults
  const save = () => { try { localStorage.setItem(SKEY, JSON.stringify({ rs: ZL.rs, ps: ZL.ps, pc: ZL.pc, zc: ZL.zc, preset: ZL.preset })); } catch (e) { /* private mode */ } };
  const presetOf = (k) => { const b = PRESETS[k] || { r: {}, p: {} }, o = store[k] || {};
    return { name: o.name || b.name || k, note: b.note || 'Saved from the panel.', r: { ...R_DEFAULTS, artRows: ZL.base.artRows, alignSS: ZL.base.alignSS, resMode: ZL.base.resMode, ...b.r, ...(o.r || {}) }, p: { ...PERF_DEFAULTS, ...b.p, ...(o.p || {}) } }; };

  // ---------- render settings onto the renderer (S.bfOpt, S.bfDiag, S.bfLod, the shared controls)
  const touched = ['arch', 'mode', 'align', 'artRows', 'alignSS', 'cache', 'atmos', 'bfOpt', 'bfDiag', 'bfLod', 'ug', 'deroll'];
  function applyRender() {
    const rs = ZL.rs, O = S.bfOpt, D = S.bfDiag = S.bfDiag || {};
    if (S.mode !== 4) app.setMode(4);
    if (rs.shading === 'deferred' || rs.shading === 'cache') app.setArch('deferred'); else app.setArch('direct');
    O.cellShade = rs.shading === 'cell'; S.cache = rs.shading === 'cache'; app.syncCheck('cacheOn', S.cache);
    const fp = app.finderProfile ? app.finderProfile() : null; ZL.fp = fp; // the settings finder's result for this headset: pixel size, smoothness, frame-rate target
    app.setAlign(rs.align); app.setCtl('artR', fp ? fp.art : rs.artRows); app.setCtl('alSS', fp ? fp.ss : rs.alignSS);
    if (ZL.camp) { S.deroll = true; app.syncCheck('derollOn', true); } // the Arcade stages: art pixels level with the ground when the head rolls
    const resMode = (ZL.camp || fp) && rs.resMode === 'manual' ? 'auto' : rs.resMode; // the Arcade stages hold the frame rate: fewer internal rows when a view is heavy (art rows unchanged)
    app.AR.cfg.mode = resMode; app.syncSelect('resModeSel', resMode);
    if (fp) app.AR.cfg.hz = fp.hz; else if (ZL.camp) app.AR.cfg.hz = ARCADE_HZ; else if (ZL.prev && ZL.prev.hz != null) app.AR.cfg.hz = ZL.prev.hz; // the stages aim for 36 fps (every other frame of 72 Hz) at the highest resolution that holds it
    const geo = rs.fullGeo;
    D.forceLevel = geo ? 0 : null; D.forceBark = geo ? 0 : null;
    S.bfLod = { ...BF.lod, fol: BF.lod.fol.map((x) => x / rs.lodMul), bark: BF.lod.bark.map((x) => x / rs.lodMul), imp: BF.lod.imp / rs.impMul };
    O.clusters = rs.clusters; O.imp = rs.imp && !geo; O.vis = rs.vimp && !geo; O.vimp = rs.vimp && !geo; O.vimpAgg = rs.vimpAgg;
    O.vec = rs.vec && !geo;
    O.vecPpm = null; O.vecDist = null; D.forceVec = null;
    if (rs.vecMode === 'force') D.forceVec = rs.vecForce;
    else if (rs.vecMode === 'distance') O.vecDist = rs.vecDist.map((d, k) => (k === 0 && !rs.vecV0) || !(d > 0) ? null : d);
    O.vecNear = rs.vecMode === 'force' ? 0 : rs.vecNear; O.vecMin = rs.vecMode === 'force' ? null : rs.vecMin; O.vecMax = rs.vecMode === 'force' ? null : rs.vecMax;
    O.understory = rs.understory; S.ug.lod = rs.ugLod;
    if (!!R.shadowsOff !== !rs.shadows) { R.shadowsOff = !rs.shadows; if (R.tod) R.renderShadow(R.tod); }
    app.setCtl('atm', rs.haze);
    app.syncCheck('swOn', rs.sw);
    if (ZL.active && app.scene().bf && app.scene().bf.population !== rs.trees) setTrees(rs.trees);
    perfApply(); check(); save();
  }
  let treeT = 0;
  function setTrees(n) { // the forest's density: the renderer at once, the environment bake shortly after (one bake per change)
    app.setPopulation(n); clearTimeout(treeT);
    treeT = setTimeout(() => { if (!ZL.active) return; const b = app.scene().bf; ZL.world.bake(b, n, { ug: R.ugData, mirrorN: mirrorN() }); info(); }, 350);
  }
  const mirrorN = () => { const s = R.tod ? R.tod.sunDir : [0, 1, 0], l = Math.hypot(s[2], s[0]) || 1; return [-s[2] / l, 0, s[0] / l]; };
  const levelCount = (L) => Math.max(1, ZL.ps.zombies + (L - 1) * ZL.zc.levelStep);
  const wantCount = () => (ZL.camp ? 0 : ZL.zc.levels ? levelCount(ZL.level) : ZL.ps.zombies); // the campaign places its own
  function perfApply() {
    const ps = ZL.ps, H = ZL.horde;
    Object.assign(ZL.zc, { aiHz: ps.aiHz, animDist: ps.animDist, simDist: ps.simDist, drawDist: ps.drawDist, audioDist: ps.audioDist });
    if (H) { const was = H.cfg.count, want = wantCount(); Object.assign(H.cfg, ZL.zc); H.cfg.count = was; H.cfg.respawn = ZL.zc.respawn && !ZL.zc.levels && !ZL.camp; if (was !== want && !ZL.camp) H.setCount(want, ZL.pl.head); H.separate = ps.separate; }
    if (ZL.gore) Object.assign(ZL.gore.cfg, ZL.zc);
    if (ZL.pl) Object.assign(ZL.pl.cfg, ZL.pc);
    if (ZL.world) ZL.world.navAge = ps.navAge;
    if (atmo.cfg.voices !== ps.voices) { atmo.cfg.voices = ps.voices; if (atmo.state === 'on' && atmo.setVoices) atmo.setVoices(ps.voices); }
    for (const k of ['env', 'creatures', 'player', 'weapon', 'zombie']) if (atmo.bus && atmo.bus[k] && atmo.ctx) atmo.bus[k].gain.setTargetAtTime(atmo.cfg[k], atmo.ctx.currentTime, 0.05);
  }

  // ---------- compatibility: what each combination does, stated, never silently combined
  function issues() {
    const rs = ZL.rs, out = [], bad = (t) => out.push(['bad', t]), note = (t) => out.push(['note', t]);
    if (rs.shading === 'cell') bad('Per-art-cell shading draws no zombies, gun, hands or vignette: its visibility pass has no ids for them. The game runs, but you cannot see what attacks you.');
    if (rs.shading === 'deferred' || rs.shading === 'cache') bad(`${rs.shading === 'cache' ? 'Shading cache' : 'Deferred'} mode draws the forest without zombies, gun, hands or vignette (actors are drawn by the direct program only), and without vector impostors, eye-level sprites or the understory.`);
    if (S.bfOpt && S.bfOpt.mvDirect) bad('Multiview direct (Battlefield tab) draws no actors: switch it off to see zombies.');
    if (rs.fullGeo && (rs.vec || rs.imp || rs.vimp)) note('Full geometry forces real trees everywhere, so the impostor options below are switched off while it is on.');
    if (rs.vimp && !rs.fullGeo && rs.trees !== 500) bad(`Eye-level sprites need the baked visibility table, which exists only for 500 trees on this map; at ${rs.trees} trees they do nothing.`);
    if (rs.vimp && rs.vec && !rs.fullGeo) note('Eye-level sprites and vector impostors together: a tree that qualifies for both is drawn as vector shapes.');
    if (rs.imp && rs.vec && !rs.fullGeo) note('Texture impostors and vector impostors together: a tree that qualifies for both is drawn as vector shapes.');
    if (rs.vec && rs.vecMode === 'distance') { const d = rs.vecDist.filter((x, k) => x > 0 && (k || rs.vecV0)); if (d.some((x, i) => i && x < d[i - 1])) note('Vector distances should increase from V0 to V3; a level whose distance is below an earlier one is skipped.'); if (rs.vecNear > 0 && d.length && d[0] < rs.vecNear) note(`Real trees are kept within ${rs.vecNear} m, so vector levels set nearer than that start at ${rs.vecNear} m.`); }
    if (rs.vec && rs.vecMode === 'force') note('Forced vector level: every tree is that level at any distance (the near distance and level limits do not apply).');
    if (rs.sw) bad('Space Warp: the motion-vector and depth pass covers the forest only. Zombies, the gun and the hands have no motion vectors, so the compositor may smear or ghost them on synthesised frames.');
    if (rs.align !== 1 && rs.align !== 0) note('Pixel alignment modes other than gravity cells: actors follow the screen grid for these.');
    if (rs.resMode === 'auto') note('Automatic resolution changes the internal rows (never the art rows) to hold the target rate.');
    if (!rs.shadows) note('Shadows off: the sun\'s shadow map is empty; the trees\' baked self-shading remains, so canopy darkness changes less than you might expect.');
    if (ZL.active && ZL.st.actorsWant && !ZL.st.actorsDrawn) bad('Zombies exist but are not being drawn on the current render path (check the Render tab: material grammar, Direct).');
    return out;
  }
  let issueBox = null;
  function check() { if (!issueBox) return; const L = issues(); issueBox.innerHTML = L.length ? L.map(([k, t]) => `<div class="note" style="color:${k === 'bad' ? '#ff9b8a' : '#c9c2a8'}">${k === 'bad' ? '⚠ Unsupported: ' : 'Note: '}${t}</div>`).join('') : '<div class="note">All selected options work together.</div>'; }

  // ---------- entering and leaving
  function enter() {
    if (ZL.active) return;
    const sc = app.scene(); if (!sc.bf || (sc.bf.layout !== 'forest' && sc.bf.layout !== 'village' && sc.bf.layout !== 'woods' && !sc.terrain)) return;
    const stageKey = sc.bf.stage || sc.bf.layout, camp = stageKey === 'village' || stageKey === 'woods' || stageKey === 'ravine'; // the Arcade Campaign's stages (1, 2, 3)
    ZL.prev = {}; for (const k of touched) ZL.prev[k] = clone(S[k] ?? null); ZL.prev.res = app.AR.cfg.mode; ZL.prev.hz = app.AR.cfg.hz; ZL.prev.shadowsOff = !!R.shadowsOff; ZL.prev.swOn = app.getCheck('swOn');
    ZL.prev.atmo = { zombie: atmo.cfg.zombie, walker: atmo.cfg.walker, voices: atmo.cfg.voices };
    ZL.active = true;
    app.setPopulation(ZL.rs.trees);
    const W = ZL.world = new EnvWorld({ seed: 7, S });
    W.bake(sc.bf, ZL.rs.trees, { ug: R.ugData, mirrorN: mirrorN(), vol: sc.terrain ? volFloor(sc) : null });
    ZL.pl = new ZPlayer(W, ZL.pc); ZL.pl.rig = rig;
    ZL.pl.allPads = [];
    start();
    ZL.level = 1; ZL.clearedT = 0; ZL.autoNext = false; ZL.gore = new Gore(W, ZL.zc);
    ZL.camp = null;
    ZL.horde = new Horde(W, { ...ZL.zc, count: camp ? 0 : wantCount(), respawn: ZL.zc.respawn && !ZL.zc.levels && !camp }, 11); ZL.horde.gore = ZL.gore; ZL.horde.onKill = onKill; ZL.horde.reset(ZL.pl.head);
    if (camp) { ZL.camp = new Campaign({ W, H: ZL.horde, P: ZL.pl, G: ZL.gore, bf: sc.bf, carry: ZL.carry, view: () => ZL.viewYaw ?? cam.yaw, enclose: (k) => atmo.enclose && atmo.enclose(k), place: (x, z, yaw) => { ZL.pl.place(x, z, yaw); cam.yaw = yaw; cam.pitch = 0; syncHead(); }, end: stageEnd }, stageKey); ZL.carry = null; ZL.camp.start('start'); if (ZL.camp.L.carry || app.inVR()) campLog(`stage started${app.inVR() ? ' in VR' : ''}${ZL.camp.L.carry ? `, carried in ${ZL.camp.L.carry.reserve} rounds` : ''}`); }
    levelBegin();
    atmo.cfg.zombie = true; atmo.cfg.walker = false; atmo.attach(W);
    applyRender();
    hudEl.hidden = false; info();
  }
  function start() { const sc = app.scene(), p = sc.player; ZL.pl.reset(); ZL.pl.place(p.pos[0], p.pos[2], p.yaw); cam.yaw = p.yaw; cam.pitch = 0; ZL.pitch = 0; syncHead(); }
  function perfLine() { // frame rate and resolution at the moment of the log (the headset's own numbers)
    try { const f = app.perfInfo ? app.perfInfo() : {}, A = app.AR, st = A && A.status ? A.status() : null, H = ZL.horde;
      return `frames: ${f.fps != null ? f.fps.toFixed(0) : '–'} fps · interval ${f.frame || '–'} · render cpu ${f.cpu != null ? (+f.cpu).toFixed(1) : '–'} ms · gpu ${f.gpu || '–'} · internal ${f.internal || '–'}`
        + (st ? ` · resolution ${st.mode} ${st.rows} rows (tier ${st.tier + 1}/${st.tiers}, ${st.max}..${st.min}) load ${st.load != null ? st.load.toFixed(1) : '–'} ms [${st.src}${st.probe != null ? ' ' + st.probe.toFixed(1) : ''}${st.iv != null ? ', interval ' + st.iv.toFixed(1) : ''}] missed ${Math.round((st.miss || 0) * 100)} %${st.last ? ` · last change ${st.last.from}->${st.last.to}: ${st.last.why}` : ''}` : '')
        + ` · art rows ${S.artRows}${ZL.fp ? ` (finder: ${ZL.fp.art} art, ${ZL.fp.ss}x, ${ZL.fp.hz} fps)` : ''} · align ${S.align} · roll correction ${S.deroll ? 'on' : 'off'}${R.rollInfo ? ` (${R.rollInfo.deg.toFixed(0)}°)` : ''} · arch ${S.arch} · game logic ${ZL.st.ms.toFixed(2)} ms (ai ${H.st.aiMs.toFixed(2)})`;
    } catch (e) { return 'frames: (unavailable: ' + e.message + ')'; } }
  function campLog(why) { try { if (ZL.camp && app.saveLog) app.saveLog(ZL.camp.report(why) + '\n' + perfLine()); } catch (e) { console.error(e); } } // the stage log, for Claude (artifact only)
  function leave() {
    if (!ZL.active) return;
    if (!ZL.clearedT) campLog('left the stage');
    ZL.active = false; R.actors = null; if (ZL.dread) { ZL.dread.stop(); ZL.dread = null; ZL.dreadCtx = null; } if (ZL.meterWas != null) { S.meter = ZL.meterWas; ZL.meterWas = null; } atmo.detach();
    if (ZL.prev) {
      for (const k of touched) { if (!(k in ZL.prev)) continue; const v = ZL.prev[k], cur = S[k]; // objects in place (other panels hold them)
        if (v && typeof v === 'object' && cur && typeof cur === 'object') { for (const q of Object.keys(cur)) delete cur[q]; Object.assign(cur, v); } else S[k] = v; }
      if (S.mode !== ZL.prev.mode) app.setMode(ZL.prev.mode);
      app.setArch(S.arch); app.setAlign(S.align); app.setCtl('artR', S.artRows); app.setCtl('alSS', S.alignSS); app.setCtl('atm', S.atmos); app.syncCheck('cacheOn', S.cache); app.syncCheck('derollOn', S.deroll);
      app.AR.cfg.mode = ZL.prev.res; app.syncSelect('resModeSel', ZL.prev.res); if (ZL.prev.hz != null) app.AR.cfg.hz = ZL.prev.hz; app.syncCheck('swOn', ZL.prev.swOn);
      if (!!R.shadowsOff !== ZL.prev.shadowsOff) { R.shadowsOff = ZL.prev.shadowsOff; if (R.tod) R.renderShadow(R.tod); }
      Object.assign(atmo.cfg, ZL.prev.atmo);
    }
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    ZL.world = null; ZL.horde = null; ZL.gore = null; ZL.camp = null; hudEl.hidden = true; sBtn.setAttribute('aria-pressed', 'false'); sBtn.textContent = 'Sound on';
  }
  function restart() { if (!ZL.active) return; if (ZL.camp) { ZL.camp.st.deaths++; ZL.camp.start(ZL.camp.cp); return; } start(); ZL.gore.clear(); ZL.clearedT = 0; ZL.lastKillT = ZL.world.now; ZL.horde.cfg.count = wantCount(); ZL.horde.reset(ZL.pl.head); levelBegin(); } // after dying: this level again, from the start
  // ---------- levels, kills and pickups
  function nextLevel() { // health back to full, ammunition kept, more zombies (new places: the level is part of the seed)
    if (ZL.camp && ZL.camp.S.nextScene) campLog(`${ZL.autoNext ? 'went on by itself' : 'continue pressed'}: loading ${ZL.camp.S.nextScene}${app.inVR() ? ' (in VR)' : ''}`);
    if (ZL.camp && ZL.camp.S.nextScene) { const P = ZL.pl; ZL.autoNext = true; ZL.carry = { reserve: P.reserve + P.mag }; app.loadCampaign(ZL.camp.S.nextScene); return; } // the campaign: on to the next stage, the pistol and its ammunition kept
    if (ZL.camp) { campLog('replay pressed: the stage again'); ZL.camp.taken = {}; ZL.clearedT = 0; ZL.gore.clear(); ZL.camp.start('start'); levelBegin(); return; } // the last stage built: the stage again
    const P = ZL.pl, H = ZL.horde; ZL.level++; ZL.clearedT = 0; P.hp = P.cfg.health; H.seed = 11 + 31 * (ZL.level - 1); H.cfg.count = wantCount(); H.reset(P.head); levelBegin();
    ZL.gore.loot.length = 0; ZL.lastKillT = ZL.world.now; ZL.pickMsg = { text: `level ${ZL.level}: ${H.cfg.count} zombies`, t: ZL.world.now };
  }
  function quit() { app.quit(); }
  // ---------- per-level statistics and the ranking shown when a level is cleared
  const tally = () => { const P = ZL.pl, H = ZL.horde; return { t: ZL.world.now, shots: P.shots, hits: P.hits, heads: H.st.heads || 0, kills: H.st.kills, dmg: P.dmgTaken || 0, picked: ZL.gore.st.picked }; };
  function levelBegin() { ZL.ls = tally(); ZL.combo = 0; ZL.bestCombo = 0; ZL.comboT = -99; ZL.summary = null; ZL.nextWail = ZL.world.now + 15; if (ZL.meterWas != null) { S.meter = ZL.meterWas; ZL.meterWas = null; } }
  const AUTO_NEXT = 12; // seconds on the results card before the campaign goes on to the next stage by itself
  function stageEnd() { ZL.clearedT = ZL.world.now; levelEnd(); campLog('stage finished'); const P = ZL.pl; P.buzz(P.allPads, 0.8, 140); setTimeout(() => P.buzz(P.allPads, 0.8, 140), 260); } // two pulses: the stage is over
  function levelEnd() {
    const a = ZL.ls, b = tally(), shots = b.shots - a.shots, hits = b.hits - a.hits, heads = b.heads - a.heads, kills = b.kills - a.kills, dmg = b.dmg - a.dmg, time = b.t - a.t;
    const acc = shots ? hits / shots : 0, headRate = kills ? Math.min(1, heads / kills) : 0, spk = kills ? shots / kills : 0, tpk = kills ? time / kills : 0;
    const combo = ZL.bestCombo || 0, score = Math.min(100, Math.round(40 * headRate + 30 * acc + 15 * clamp(1 - dmg / ZL.pl.cfg.health, 0, 1) + 15 * clamp(1 - (tpk - 8) / 40, 0, 1) + Math.min(10, 2.5 * Math.max(0, combo - 1)))); // a run of quick kills earns up to 10
    const rank = score >= 88 ? 'S' : score >= 75 ? 'A' : score >= 60 ? 'B' : score >= 45 ? 'C' : 'D';
    const key = ZL.camp ? `pixtura.arcade.best.${ZL.camp.key}` : `pixtura.zombielab.best.${ZL.level}`; let best = null; try { best = JSON.parse(localStorage.getItem(key) || 'null'); if (!best || score > best.score) localStorage.setItem(key, JSON.stringify({ score, rank })); } catch (e) { /* private mode */ }
    ZL.summary = { combo, level: ZL.level, shots, hits, heads, kills, dmg, time, acc, headRate, spk, score, rank, picked: b.picked - a.picked, best, newBest: !best || score > best.score };
    // the headset shows the results card by itself (gameHud), without the performance overlay
  }
  const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  function summaryLines() {
    const m = ZL.summary; if (!m) return [];
    const C = ZL.camp;
    return [C ? `${C.S.title} COMPLETE · RANK ${m.rank} (${m.score}/100)` : `LEVEL ${m.level} CLEARED · RANK ${m.rank} (${m.score}/100)`, `time ${mmss(m.time)} · kills ${m.kills}`, `headshots ${m.heads} (${Math.round(m.headRate * 100)}% of kills)`,
      `shots ${m.shots} · hits ${m.hits} · accuracy ${Math.round(m.acc * 100)}%`, `${m.spk.toFixed(1)} shots per kill · damage taken ${Math.round(m.dmg)}`, `best run ${m.combo} kill${m.combo === 1 ? '' : 's'} in a row`,
      `ammo picked up ${m.picked}${m.newBest ? ' · NEW BEST' : m.best ? ` · best ${m.best.rank} (${m.best.score})` : ''}`,
      ...(C ? [`deaths ${C.st.deaths} · ${C.S.next}`, C.S.nextScene ? `${C.S.next.replace('next: ', '')} in ${Math.max(0, Math.ceil(AUTO_NEXT - (ZL.world.now - ZL.clearedT)))} s · trigger: now` : (clearedReady() ? 'play the stage again: trigger / click / Enter' : `play again in ${Math.max(1, Math.ceil(REPLAY_WAIT - (ZL.world.now - ZL.clearedT)))} s`)] : [`next: trigger / click / Enter · level ${ZL.level + 1} (${levelCount(ZL.level + 1)} zombies)`]), 'quit: Q (VR: B/Y)'];
  }
  // ---------- dread: a howl only the zombies make, more often and louder the longer a level lasts, over a looped drone that rises with it
  function dreadStep() {
    const W = ZL.world, H = ZL.horde, P = ZL.pl, t = W.now, on = ZL.zc.dread && !ZL.camp && !ZL.clearedT && P.alive && ZL.ls, k = on ? clamp((t - ZL.ls.t) / Math.max(10, ZL.zc.dreadTime), 0, 1) : 0;
    ZL.dreadK = k;
    if (atmo.state === 'on' && atmo.ctx && ZL.dreadCtx !== atmo.ctx) { if (ZL.dread) ZL.dread.stop(); ZL.dread = W.loopHead('dread', 'zombie'); ZL.dreadCtx = ZL.dread ? atmo.ctx : null; }
    if (ZL.dread) ZL.dread.set(k > 0.03 ? 30 + 30 * k : 0);
    if (!on || t < (ZL.nextWail || 0)) return;
    const live = H.list.filter((z) => z.state !== 'dead'); if (!live.length) return;
    const z = live[Math.floor(W.r() * live.length)], db = 68 + 18 * k;
    W.sound({ kind: 'wail', x: z.x, y: z.y + z.h - 0.1, z: z.z, db, src: 'zombie', srcObj: z, who: `zombie ${z.id} (howl)` }, z.dP < ZL.ps.audioDist * 2 ? { name: 'wail', cat: 'zombie', prio: 12, rate: 0.85 + 0.25 * W.r() } : null);
    ZL.wails = (ZL.wails || 0) + 1; ZL.nextWail = t + (24 - 18 * k) * (0.7 + 0.6 * W.r());
  }
  const ammoAround = () => ZL.gore.loot.reduce((a, b) => a + b.ammo, 0);
  // a kill within 4 s of the last one extends the run: a struck-metal ring that climbs with it, a stronger kick in the hands,
  // and every third kill in a run a box of ammunition (all heard and felt in the world; nothing is drawn over the view)
  function onKill(Z, part) { const t = ZL.world.now; ZL.lastKillT = t;
    const P = ZL.pl, c = P.cfg, G = ZL.gore; ZL.combo = t - (ZL.comboT ?? -99) < 4 ? (ZL.combo || 0) + 1 : 1; ZL.comboT = t; ZL.bestCombo = Math.max(ZL.bestCombo || 0, ZL.combo);
    P.buzz(P.allPads, part === 'head' ? 1 : 0.7, part === 'head' ? 110 : 70);
    if (ZL.combo >= 2) { const k = Math.min(ZL.combo - 2, 6); ZL.world.playHead('combo', 50 + 2.5 * k, 1 + 0.12 * k); ZL.pickMsg = { text: `${ZL.combo} in a row${ZL.combo % 3 === 0 ? ' · ammunition' : ''}`, t }; }
    if (ZL.combo % 3 === 0 && !c.unlimited) { G.drop([Z.x, Z.y + 1.1, Z.z], 8); return; }
    const low = !c.unlimited && P.mag + P.reserve + (P.pendingAmmo || 0) + ammoAround() < c.mag;
    if (low || ZL.world.r() < ZL.zc.dropChance) G.drop([Z.x, Z.y + 1.1, Z.z], ZL.zc.dropAmmo);
  }
  function pick(b) { const P = ZL.pl; if (ZL.camp) ZL.camp.picked(b);
    if (b.kind === 'gun') { P.armed = true; P.mag = P.cfg.mag; ZL.pickMsg = { text: app.inVR() ? 'pistol: trigger fires, A/X reloads' : 'pistol: click fires, R reloads', t: ZL.world.now }; ZL.world.playHead('slide', 64, 1); P.buzz(P.allPads, 0.6, 60); return; }
    if (!P.cfg.unlimited) P.reserve += b.ammo; ZL.pickMsg = { text: `+${b.ammo} ammunition`, t: ZL.world.now }; ZL.world.playHead('ammo', 60, 1); P.buzz(P.allPads, 0.4, 40); }
  function levelStep() {
    const W = ZL.world, P = ZL.pl, H = ZL.horde, t = W.now, live = H.list.filter((z) => z.state !== 'dead');
    // out of ammunition with none lying about: the nearest zombie sheds a box (so a level can always be finished)
    if (P.alive && !P.cfg.unlimited && P.mag + P.reserve + (P.pendingAmmo || 0) === 0 && !ZL.gore.loot.length && live.length) { let best = live[0]; for (const z of live) if (z.dP < best.dP) best = z; ZL.gore.drop([best.x, best.y + 1.1, best.z], ZL.zc.dropAmmo); }
    if (!ZL.zc.levels || ZL.camp) return;
    if (!live.length && H.list.length && !ZL.clearedT && P.alive) { ZL.clearedT = t; levelEnd(); }
    // the last zombies of a level (a quarter, at least 3), or all of them after 45 s without a kill, come for you:
    // they know where you are, are never frozen by distance, groan often (follow the sound), and one that has not
    // closed in for 20 s, or is still over 45 m away after 8 s, is moved to 18-32 m away, out of sight
    if (!ZL.lastKillT || ZL.lastKillT > t) ZL.lastKillT = t;
    const callAll = live.length && (live.length <= Math.max(3, Math.ceil(H.cfg.count / 4)) || t - ZL.lastKillT > 45);
    for (const z of live) {
      if (callAll && !z.called) { z.called = true; z.calledBest = z.dP; z.calledT = t; z.calledAt = t; }
      if (!z.called) continue;
      if (z.dP < z.calledBest - 3) { z.calledBest = z.dP; z.calledT = t; }
      else if ((t - z.calledT > 20 && z.dP > 15 || z.dP > 45 && t - z.calledAt > 8) && P.alive) { H.relocate(z, P); z.calledBest = Math.hypot(z.x - P.head[0], z.z - P.head[2]); z.calledT = t; }
    }
  }
  // the last stage of a campaign replays on the trigger, which is also the gun: wait longer there, so a shot at a straggler
  // just after the end does not start the stage again (two such replays in the headset log)
  const REPLAY_WAIT = 5;
  const lastStage = () => !!(ZL.camp && !ZL.camp.S.nextScene);
  const clearedReady = () => ZL.clearedT && ZL.world.now - ZL.clearedT > (lastStage() ? REPLAY_WAIT : 1.5);

  // ---------- the frame: desktop
  const eyeH = () => (ZL.pl.crouch ? 1.05 : 1.65);
  function syncHead() { const P = ZL.pl, r = rig.pos; P.head = [r[0], r[1] + eyeH(), r[2]]; cam.pos = P.head.slice(); }
  const edge = (code) => { const on = keys.has(code), was = ZL.keyPrev[code]; ZL.keyPrev[code] = on; return on && !was; };
  function deskStep(dt) {
    const P = ZL.pl;
    rig.yaw = cam.yaw; ZL.viewYaw = null; // the mouse (drag or pointer lock) turns the view; the arrow keys turn too
    if (edge('KeyC')) P.crouch = !P.crouch;
    P.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const my = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0), mx = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const tx = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0), ty = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
    const head = [rig.pos[0], rig.pos[1] + eyeH(), rig.pos[2]];
    const turn = P.cfg.turn; P.cfg.turn = 'smooth'; P.stick(dt, head, rig.yaw, mx, my, tx * 0.8); P.cfg.turn = turn;
    cam.yaw = rig.yaw; cam.pitch = clamp(cam.pitch + ty * dt * 1.2, -1.45, 1.45);
    syncHead();
    P.gun = deskGun(); P.off = null;
    if (edge('KeyR')) { if (!P.alive) restart(); else P.reload(P.gun); }
    const enterKey = edge('Enter'), qKey = edge('KeyQ');
    if (clearedReady() && qKey) { ZL.fireReq = false; quit(); return; }
    if (clearedReady() && (ZL.fireReq || enterKey)) { ZL.fireReq = false; nextLevel(); }
    if (ZL.fireReq) { ZL.fireReq = false; if (!P.alive) { if (ZL.world.now - P.deadT > 1) restart(); } else P.trigger(P.gun, ZL.horde, []); }
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    tick(dt, [-sy * cp, sp, -cy * cp], [sy * sp, cp, cy * sp]);
  }
  function deskGun() { // the gun at the lower right of the view, aimed at the centre
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const F = [-sy * cp, sp, -cy * cp], X = [cy, 0, -sy], Y = [sy * sp, cp, cy * sp], h = ZL.pl.head;
    const o = [h[0] + X[0] * 0.13 - Y[0] * 0.12 + F[0] * 0.3, h[1] + X[1] * 0.13 - Y[1] * 0.12 + F[1] * 0.3, h[2] + X[2] * 0.13 - Y[2] * 0.12 + F[2] * 0.3];
    return { o, X, Y, Z: [-F[0], -F[1], -F[2]] };
  }
  // ---------- the frame: VR (replaces the inspection controls' stick and button mapping while the lab is on)
  function xrStep(xf, pose, xrRef, dt) {
    const P = ZL.pl, c = P.cfg, session = xf.session;
    const pm = m4.fromYawPitch(rig.pos, rig.yaw, 0), Hm = m4.mul(pm, new Float32Array(pose.transform.matrix)), hp = pose.transform.position;
    const head = [Hm[12], Hm[13], Hm[14]], hf = [-Hm[8], -Hm[9], -Hm[10]];
    ZL.maxH = Math.max(ZL.maxH * 0.9997, hp.y); P.crouch = hp.y < 0.72 * ZL.maxH; // physical crouch (the standing height is learnt)
    let mx = 0, my = 0, tx = 0, gunSrc = null, offSrc = null; const pads = [];
    for (const src of session.inputSources) { if (!src.gamepad) continue; pads.push(src.gamepad); if (src.handedness === c.hand) gunSrc = src; else if (src.handedness === 'left' || src.handedness === 'right') offSrc = src; }
    P.allPads = pads;
    const ax = (src, i) => { const v = src && src.gamepad && src.gamepad.axes.length > i ? src.gamepad.axes[i] : 0; return Math.abs(v) > 0.18 ? v : 0; };
    const btn = (src, i) => !!(src && src.gamepad && src.gamepad.buttons[i] && src.gamepad.buttons[i].pressed);
    const moveSrc = c.hand === 'right' ? offSrc : gunSrc, turnSrc = c.hand === 'right' ? gunSrc : offSrc; // move with the left stick, turn with the right, whichever hand holds the gun
    const L = session.inputSources && [...session.inputSources].find((s) => s.handedness === 'left'), Rr = [...session.inputSources].find((s) => s.handedness === 'right');
    mx = ax(L || moveSrc, 2); my = -ax(L || moveSrc, 3); tx = ax(Rr || turnSrc, 2);
    if (ZL.hold && !ZL.walk) { mx = 0; my = 0; tx = 0; } /* a Quest stage test holds the player still (teleports only); the settings finder's choices let you walk (ZL.walk) */
    P.sprint = btn(L, 3);
    let yawRef = Math.atan2(-hf[0], -hf[2]); ZL.viewYaw = yawRef;
    if (c.moveRel === 'controller' && L) { const lp = xf.getPose(L.targetRaySpace, xrRef); if (lp) { const M = m4.mul(pm, new Float32Array(lp.transform.matrix)); yawRef = Math.atan2(M[8], M[10]); } }
    P.stick(dt, head, yawRef, mx, my, tx);
    // the rig may have moved: the head and hands follow it this frame
    const pm2 = m4.fromYawPitch(rig.pos, rig.yaw, 0), H2 = m4.mul(pm2, new Float32Array(pose.transform.matrix)); P.head = [H2[12], H2[13], H2[14]];
    P.gun = null; P.off = null;
    if (gunSrc) { const rp = xf.getPose(gunSrc.targetRaySpace, xrRef); if (rp) P.gun = frameOf(m4.mul(pm2, new Float32Array(rp.transform.matrix))); }
    if (offSrc && offSrc.gripSpace) { const gp = xf.getPose(offSrc.gripSpace, xrRef); if (gp) { const M = m4.mul(pm2, new Float32Array(gp.transform.matrix)); P.off = [M[12], M[13], M[14]]; } }
    const prev = ZL.vrPrev || {}, trig = btn(gunSrc, 0) && !ZL.hold, rel = btn(gunSrc, 4) && !ZL.hold, offTrig = btn(offSrc, 0);
    const quitB = btn(gunSrc, 5) || btn(offSrc, 4) || btn(offSrc, 5);
    if (clearedReady() && quitB && !prev.quitB) { quit(); return; }
    if (trig && !prev.trig && clearedReady()) nextLevel();
    else if (trig && !prev.trig) { if (!P.alive) { if (ZL.world.now - P.deadT > 1) restart(); } else P.trigger(P.gun, ZL.horde, gunSrc ? [gunSrc.gamepad] : []); }
    if (rel && !prev.rel) P.reload(P.gun);
    if (btn(offSrc, 1) && !prev.grip && !ZL.hold) { S.meter = !S.meter; app.syncCheck('meterOn', S.meter); }
    ZL.vrPrev = { trig, rel, grip: btn(offSrc, 1), offTrig, quitB };
    tick(dt, [-H2[8], -H2[9], -H2[10]], [H2[4], H2[5], H2[6]]);
  }
  // ---------- shared: the world, the horde, the player, the shapes
  function tick(dt, fwd, up) {
    const t0 = performance.now(), W = ZL.world, P = ZL.pl, H = ZL.horde;
    const feet = P.alive ? [P.head[0], W.H(P.head[0], P.head[2]), P.head[2]] : null;
    W.tick(dt, P.head, feet, S);
    H.update(dt, { head: P.head, alive: P.alive, crouch: P.crouch, moving: P.moving, damage: (n, Z) => P.damage(n, Z) });
    if (ZL.camp && ZL.clearedT && ZL.camp.S.nextScene && !ZL.autoNext && W.now - ZL.clearedT > AUTO_NEXT) { ZL.autoNext = true; nextLevel(); return; } // on to the next stage by itself
    P.update(dt); ZL.gore.update(dt, P, pick); levelStep(); dreadStep(); if (ZL.camp && P.alive && !ZL.clearedT && !ZL.hold) ZL.camp.step();
    if (ZL.camp && !ZL.hold && !ZL.clearedT && ZL.camp.progT != null && W.now - ZL.camp.progT > 120 && ZL.logAt !== ZL.camp.progT) { ZL.logAt = ZL.camp.progT; campLog('no progress for 2 minutes'); } // stuck: the stage log is saved
    const shapes = H.shapes(W.now); ZL.gore.shapes(shapes, P.head, ZL.ps.drawDist * 0.7); P.shapes(shapes); vignette(shapes, fwd, up);
    pack(shapes);
    ZL.st.ms = ZL.st.ms * 0.95 + (performance.now() - t0) * 0.05; ZL.st.frames++;
  }
  function vignette(out, F, U) {
    const P = ZL.pl, t = ZL.world.now, Rv = [F[1] * U[2] - F[2] * U[1], F[2] * U[0] - F[0] * U[2], F[0] * U[1] - F[1] * U[0]];
    const ring = (deg, tones) => { const d = 0.2, w = 0.14, rc = d * Math.tan(deg * Math.PI / 180) + w, h = P.head, c = [h[0] + F[0] * d, h[1] + F[1] * d, h[2] + F[2] * d], n = 24, pts = [];
      for (let k = 0; k <= n; k++) { const a = k / n * 2 * Math.PI, ca = Math.cos(a) * rc, sa = Math.sin(a) * rc; pts.push([c[0] + Rv[0] * ca + U[0] * sa, c[1] + Rv[1] * ca + U[1] * sa, c[2] + Rv[2] * ca + U[2] * sa]); }
      for (let k = 0; k < n; k++) out.push([pts[k], w, pts[k + 1], w, tones, 1]); };
    if (!P.alive) { ring(26 + 20 * Math.max(0, 1 - (t - P.deadT)), [[0.2, 0.02, 0.02], [0.2, 0.02, 0.02], [0.22, 0.02, 0.02]]); return; }
    const hurt = 1 - (t - P.hurtT) / 0.45;
    if (hurt > 0) { ring(62 - 18 * hurt, [[0.45, 0.03, 0.03], [0.45, 0.03, 0.03], [0.5, 0.04, 0.03]]); return; }
    if (P.vig > 0.03) ring(76 - 38 * P.vig, [[0.01, 0.01, 0.012], [0.01, 0.01, 0.012], [0.012, 0.012, 0.014]]);
  }
  function pack(shapes) {
    const n = shapes.length, A = R.actors && R.actors.data && R.actors.data.length >= n * 20 ? R.actors : { data: new Float32Array(Math.max(256, n * 2) * 20), seq: 0 };
    const d = A.data;
    for (let i = 0; i < n; i++) { const [a, ra, b, rb, tones, em] = shapes[i], o = i * 20;
      d[o] = a[0]; d[o + 1] = a[1]; d[o + 2] = a[2]; d[o + 3] = ra; d[o + 4] = b[0]; d[o + 5] = b[1]; d[o + 6] = b[2]; d[o + 7] = rb;
      for (let k = 0; k < 3; k++) { d[o + 8 + k * 4] = tones[k][0]; d[o + 9 + k * 4] = tones[k][1]; d[o + 10 + k * 4] = tones[k][2]; d[o + 11 + k * 4] = 0; }
      d[o + 11] = em === 1 ? 1 : 0; d[o + 15] = em === 2 ? 1 : 0; }
    A.n = n; A.seq++; R.actors = A; ZL.st.shapes = n;
    const drawnBefore = ZL.st.lastActorFrames ?? 0, drawn = R.actorFrames || 0; ZL.st.actorsWant = n > 0; ZL.st.lastActorFrames = drawn; ZL.st.drawnSeen = (ZL.st.drawnSeen || 0) + (drawn > drawnBefore ? 1 : 0);
  }

  // ---------- desktop input: pointer lock for looking, click to fire
  canvas.addEventListener('click', () => { if (ZL.active && !app.inVR() && document.pointerLockElement !== canvas && canvas.requestPointerLock) { try { canvas.requestPointerLock(); } catch (e) { /* not allowed */ } } });
  document.addEventListener('mousemove', (e) => { if (!ZL.active || document.pointerLockElement !== canvas) return; cam.yaw -= e.movementX * 0.0024; cam.pitch = clamp(cam.pitch - e.movementY * 0.0024, -1.45, 1.45); });
  document.addEventListener('mousedown', (e) => { if (ZL.active && document.pointerLockElement === canvas && e.button === 0) ZL.fireReq = true; });

  // ---------- desktop overlay: crosshair, health, ammunition
  const hudEl = el(`<div id="zlHud" hidden style="position:fixed;pointer-events:none;z-index:5;font:600 13px/1.35 ui-monospace,monospace;color:#f2ead2;text-shadow:0 1px 2px #000"><div class="x" style="position:absolute;width:6px;height:6px;margin:-3px 0 0 -3px;border:1px solid #f2ead2;border-radius:50%"></div><div class="t" style="position:absolute;left:0;right:0;top:58%;text-align:center;white-space:pre"></div></div>`);
  document.body.append(hudEl);
  function hudDesk() {
    if (!ZL.active || app.inVR()) { hudEl.hidden = true; return; }
    const r = canvas.getBoundingClientRect(); Object.assign(hudEl.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' }); hudEl.hidden = false;
    const x = hudEl.querySelector('.x'); x.style.left = r.width / 2 + 'px'; x.style.top = r.height / 2 + 'px';
    const tEl = hudEl.querySelector('.t'), card = !!(ZL.summary && ZL.clearedT);
    Object.assign(tEl.style, card ? { top: '30%', left: '50%', right: 'auto', transform: 'translateX(-50%)', background: 'rgba(12,10,8,0.82)', padding: '14px 22px', border: '1px solid #6b5a3a', borderRadius: '6px', font: '600 15px/1.6 ui-monospace,monospace' } : { top: '58%', left: '0', right: '0', transform: '', background: '', padding: '', border: '', borderRadius: '', font: '' });
    tEl.textContent = statusLines().join('\n') + (document.pointerLockElement === canvas ? '' : '\nclick the view to aim with the mouse (Esc frees it)');
  }
  function statusLines() {
    const P = ZL.pl, H = ZL.horde, c = P.cfg; if (!P) return [];
    const hunt = H.list.filter((z) => z.state === 'pursue' || z.state === 'attack').length, search = H.list.filter((z) => z.state === 'investigate').length, alive = H.list.filter((z) => z.state !== 'dead').length;
    const C = ZL.camp, cpName = C && C.S.cpNames[C.cp];
    return [P.alive ? `health ${Math.round(P.hp)}${c.invulnerable ? ' (invulnerable)' : ''} · ${!P.armed ? `no weapon${P.reserve ? ` · ${P.reserve} rounds` : ''}` : `ammo ${P.mag}/${c.unlimited ? '∞' : P.reserve}${ZL.world.now < P.reloadUntil ? ' reloading' : P.mag === 0 ? ' EMPTY: reload' : ''}`}` : `YOU DIED · trigger, click or R to start again${C ? ` at ${cpName}` : ''}`,
      ...((ZL.zc.levels || C) && ZL.clearedT ? summaryLines() : C ? C.lines() : [
      `${ZL.zc.levels ? `level ${ZL.level} · ` : ''}zombies ${alive}: ${hunt} hunting, ${search} searching · kills ${H.st.kills}${P.crouch ? ' · crouching' : ''}`]),
      ...(ZL.pickMsg && ZL.world.now - ZL.pickMsg.t < 2.5 ? [ZL.pickMsg.text] : []), ...(C ? [] : nearestLine())];
  }
  function nearestLine() { // once the last zombies are coming for you: the nearest one's distance and side
    const H = ZL.horde, P = ZL.pl, live = H.list.filter((z) => z.state !== 'dead' && z.called); if (!live.length || !P.alive || ZL.clearedT) return [];
    let n = live[0]; for (const z of live) if (z.dP < n.dP) n = z;
    const a = Math.atan2(n.x - P.head[0], n.z - P.head[2]), f = Math.atan2(-Math.sin(ZL.viewYaw ?? cam.yaw), -Math.cos(ZL.viewYaw ?? cam.yaw));
    const d = ((a - f + Math.PI) % 6.2832 + 6.2832) % 6.2832 - Math.PI, side = Math.abs(d) < 0.5 ? 'ahead' : Math.abs(d) > 2.4 ? 'behind you' : d < 0 ? 'to your right' : 'to your left';
    return [`the last ${live.length > 1 ? `${live.length} are` : 'one is'} coming for you · nearest ${Math.round(n.dP)} m ${side}`];
  }
  function hudLines() { // in-headset overlay (first lines of the perf HUD)
    if (!ZL.active) return [];
    const H = ZL.horde;
    return [...statusLines().map((l) => 'H ' + l), `M zombie lab ${ZL.st.ms.toFixed(2)} ms · ai ${H.st.aiMs.toFixed(2)} · pose ${H.st.poseMs.toFixed(2)} · ${ZL.st.shapes} shapes`];
  }

  // ---------- the panel
  root.append(el(`<p class="note">A grounded walk through the Forest Walk with zombies: a sandbox for the renderer, the atmosphere and comfort. Zombies hear through the same sound-event system as the birds and see through the trunks and understory baked from the forest. Desktop: <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>, mouse to aim (click the view), click to fire, <kbd>R</kbd> reload, <kbd>C</kbd> crouch, <kbd>Shift</kbd> sprint, arrow keys turn. VR: left stick walks (click to sprint), right stick turns, trigger on the gun hand fires, A/X on the gun hand reloads, off-hand grip shows the overlay; crouch for real.</p>`));
  const top = el(`<div class="btnrow"><button type="button" id="zlEnter" class="feat">Open Zombie Lab</button><button type="button" id="zlArcade" class="feat">Arcade Campaign</button><button type="button" id="zlSound" aria-pressed="false">Sound on</button><button type="button" id="zlRestart">Restart</button></div>`);
  root.append(top);
  top.querySelector('#zlEnter').addEventListener('click', () => (app.load ? app.load() : app.open())); // with the loading bar
  top.querySelector('#zlArcade').addEventListener('click', () => app.loadCampaign && app.loadCampaign()); // stage 1: the Abandoned Village
  const sBtn = top.querySelector('#zlSound');
  sBtn.addEventListener('click', () => {
    if (atmo.on) { atmo.disable(); app.soundOff(); sBtn.setAttribute('aria-pressed', 'false'); sBtn.textContent = 'Sound on'; return; }
    if (!ZL.active) app.open();
    atmo.cfg.zombie = true; atmo.cfg.walker = false; if (ZL.world) atmo.attach(ZL.world);
    atmo.enable(app.scene(), R, S).then((ok) => { if (ok) { perfApply(); app.soundOn(); } sBtn.setAttribute('aria-pressed', String(!!ok)); sBtn.textContent = ok ? 'Sound off' : 'Sound on'; });
  });
  top.querySelector('#zlRestart').addEventListener('click', () => restart());
  const statBox = el(`<div class="note" id="zlStats" style="font-variant-numeric:tabular-nums">Not running.</div>`); root.append(statBox);

  // presets
  root.append(el(`<h3>Presets</h3>`));
  const pr = el(`<div class="ctl" style="display:block"><select id="zlPreset" style="width:100%"></select><p class="note" id="zlPresetNote"></p><div class="btnrow"><button type="button" id="zlApply">Apply</button><button type="button" id="zlSaveTo">Save current to this preset</button><button type="button" id="zlSaveAs">Save as new…</button><button type="button" id="zlRestore">Restore defaults</button></div></div>`);
  root.append(pr);
  const pSel = pr.querySelector('select');
  function fillPresets() { const keysP = [...Object.keys(PRESETS), ...Object.keys(store).filter((k) => !PRESETS[k])]; pSel.innerHTML = keysP.map((k) => `<option value="${k}">${presetOf(k).name}${store[k] ? ' (edited)' : ''}</option>`).join('') + '<option value="custom">Custom (current settings)</option>'; pSel.value = ZL.preset; pr.querySelector('#zlPresetNote').textContent = ZL.preset === 'custom' ? 'Your own combination: change anything below.' : presetOf(ZL.preset).note; }
  const custom = () => { if (ZL.preset !== 'custom') { ZL.preset = 'custom'; fillPresets(); } };
  pSel.addEventListener('change', () => { ZL.preset = pSel.value; fillPresets(); });
  pr.querySelector('#zlApply').addEventListener('click', () => { if (ZL.preset === 'custom') return; const p = presetOf(ZL.preset); ZL.rs = clone(p.r); Object.assign(ZL.ps, p.p); refresh(); applyRender(); });
  const persist = () => { try { localStorage.setItem(PKEY, JSON.stringify(store)); } catch (e) { /* private mode */ } };
  pr.querySelector('#zlSaveTo').addEventListener('click', () => { if (ZL.preset === 'custom') return; store[ZL.preset] = { ...(store[ZL.preset] || {}), r: clone(ZL.rs), p: clone(ZL.ps) }; persist(); fillPresets(); });
  pr.querySelector('#zlSaveAs').addEventListener('click', () => { const name = (prompt('Name for this preset') || '').trim(); if (!name) return; const k = 'user_' + name.toLowerCase().replace(/[^a-z0-9]+/g, '_'); store[k] = { name, r: clone(ZL.rs), p: clone(ZL.ps) }; persist(); ZL.preset = k; fillPresets(); });
  pr.querySelector('#zlRestore').addEventListener('click', () => { for (const k of Object.keys(store)) delete store[k]; persist(); ZL.preset = 'original'; const p = presetOf('original'); ZL.rs = clone(p.r); ZL.ps = clone(p.p); ZL.pc = { ...P_DEFAULTS }; ZL.zc = { ...Z_DEFAULTS, ...G_DEFAULTS }; refresh(); applyRender(); });

  // control builders: every change applies live and makes the selection "Custom"
  const ctls = [];
  const slider = (obj, key, label, min, max, step, fmt, then) => { const id = 'zl_' + key + '_' + ctls.length, d = el(`<div class="ctl"><label for="${id}">${label}</label><output id="${id}V"></output><input id="${id}" type="range" min="${min}" max="${max}" step="${step}"></div>`);
    const inp = d.querySelector('input'), out = d.querySelector('output'), o = () => (typeof obj === 'function' ? obj() : obj); const show = () => { inp.value = o()[key]; out.textContent = fmt(o()[key]); };
    inp.addEventListener('input', () => { o()[key] = parseFloat(inp.value); out.textContent = fmt(o()[key]); (then || applyRender)(); if (obj === rsO || obj === psO) custom(); }); ctls.push(show); show(); return d; };
  const chk = (obj, key, label, then) => { const d = el(`<label class="chk"><input type="checkbox"> ${label}</label>`), inp = d.querySelector('input'), o = () => (typeof obj === 'function' ? obj() : obj);
    inp.addEventListener('change', () => { o()[key] = inp.checked; (then || applyRender)(); if (obj === rsO || obj === psO) custom(); }); ctls.push(() => { inp.checked = !!o()[key]; }); ctls[ctls.length - 1](); return d; };
  const select = (obj, key, label, opts, then) => { const d = el(`<label class="row"><span>${label}</span><select>${opts.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>`), s = d.querySelector('select'), o = () => (typeof obj === 'function' ? obj() : obj);
    s.addEventListener('change', () => { const v = s.value; o()[key] = typeof o()[key] === 'number' ? +v : v; (then || applyRender)(); if (obj === rsO || obj === psO) custom(); }); ctls.push(() => { s.value = String(o()[key]); }); ctls[ctls.length - 1](); return d; };
  const rsO = () => ZL.rs, psO = () => ZL.ps, pcO = () => ZL.pc, zcO = () => ZL.zc;
  function refresh() { for (const f of ctls) f(); fillPresets(); check(); }
  const m = (v) => `${v} m`, x2 = (v) => `${(+v).toFixed(2)}×`;

  root.append(el(`<h3>Compatibility</h3>`)); issueBox = el(`<div id="zlIssues"></div>`); root.append(issueBox);

  root.append(el(`<h3>Rendering: trees</h3>`));
  root.append(slider(rsO, 'trees', 'Trees (forest density; the environment is rebaked)', 50, 1000, 25, (v) => `${v} trees`));
  root.append(chk(rsO, 'fullGeo', 'Full-geometry trees everywhere (no simplification at any distance; heavy)'));
  root.append(slider(rsO, 'lodMul', 'Geometry LOD transition distances', 0.4, 2.5, 0.05, x2));
  root.append(chk(rsO, 'clusters', 'Foliage clusters for smaller trees'));
  root.append(chk(rsO, 'imp', 'Texture impostors for very small trees'));
  root.append(slider(rsO, 'impMul', 'Texture impostor distance', 0.4, 3, 0.05, x2));
  root.append(chk(rsO, 'vimp', 'Eye-level sprites for obscured trees (needs baked visibility: 500 trees only)'));
  root.append(chk(rsO, 'vimpAgg', 'Eye-level sprites, aggressive tiers'));
  root.append(el(`<h3>Rendering: vector impostors</h3>`));
  root.append(el(`<p class="note">The painted shapes look flat up close. Try them only in the background: Distance mode with a near limit keeps real trees in front.</p>`));
  root.append(chk(rsO, 'vec', 'Vector impostors'));
  root.append(select(rsO, 'vecMode', 'Level choice', [['auto', `Automatic (projected size, built-in thresholds ${VEC.ppm.join(' / ')} art px/m)`], ['distance', 'By distance (the sliders below)'], ['force', 'Forced level (every tree)']]));
  root.append(select(rsO, 'vecForce', 'Forced level', [[0, 'V0 tufts'], [1, 'V1 clumps'], [2, 'V2 masses'], [3, 'V3 crown']]));
  root.append(chk(rsO, 'vecV0', 'Allow V0 (tufts: costs as much as a real tree)'));
  for (let k = 0; k < 4; k++) root.append(slider(() => ZL.rs.vecDist, k, `V${k} from (m; 0 = never)`, 0, 120, 1, m, () => { custom(); applyRender(); }));
  root.append(slider(rsO, 'vecNear', 'Real trees always within (m)', 0, 80, 1, (v) => (+v > 0 ? `${v} m` : 'off')));
  root.append(slider(rsO, 'vecMin', 'Finest vector level allowed', 0, 3, 1, (v) => `V${v}`));
  root.append(slider(rsO, 'vecMax', 'Coarsest vector level allowed', 0, 3, 1, (v) => `V${v}`));
  root.append(el(`<h3>Rendering: pixels and light</h3>`));
  root.append(select(rsO, 'shading', 'Shading', [['direct', 'Conventional (direct, per pixel)'], ['cell', 'Per art cell (cached in the frame)'], ['deferred', 'Deferred G-buffer'], ['cache', 'Shading cache (deferred, cached across frames)']]));
  root.append(select(rsO, 'align', 'Pixel alignment', [[0, 'Screen grid'], [1, 'Gravity cells (Forest Walk default)'], [2, 'Mode 2'], [3, 'Mode 3'], [4, 'Mode 4']]));
  root.append(slider(rsO, 'artRows', 'Artistic pixel resolution (art rows)', 150, 480, 10, (v) => `${v} rows`));
  root.append(slider(rsO, 'alignSS', 'Internal framebuffer rows (× art rows, aligned)', 1, 4, 0.5, (v) => `${v}×`));
  root.append(select(rsO, 'resMode', 'Internal resolution', [['manual', 'Manual'], ['auto', 'Automatic (hold the target rate)'], ['locked', 'Locked (current tier)']]));
  root.append(chk(rsO, 'shadows', 'Sun shadows'));
  root.append(slider(rsO, 'haze', 'Haze', 0, 1.5, 0.05, (v) => (+v).toFixed(2)));
  root.append(chk(rsO, 'understory', 'Understory'));
  root.append(slider(rsO, 'ugLod', 'Understory detail distance', 0.3, 2, 0.05, x2));
  root.append(chk(rsO, 'sw', 'Space Warp (asked for when entering VR; see Compatibility)'));

  root.append(el(`<h3>Performance</h3>`));
  root.append(slider(psO, 'zombies', 'Zombie population (level 1 when playing levels)', 0, 60, 1, (v) => `${v}`));
  root.append(slider(psO, 'aiHz', 'AI updates per second', 2, 30, 1, (v) => `${v} Hz`));
  root.append(slider(psO, 'animDist', 'Full animation within', 5, 70, 1, m));
  root.append(slider(psO, 'simDist', 'Simulation distance (frozen beyond, unless hunting)', 15, 140, 5, m));
  root.append(slider(psO, 'drawDist', 'Zombie drawing distance', 15, 140, 5, m));
  root.append(slider(psO, 'audioDist', 'Zombie sounds played within (perception is unaffected)', 10, 120, 5, m));
  root.append(slider(psO, 'voices', 'Audio source budget (voices)', 4, 24, 1, (v) => `${v}`));
  root.append(slider(psO, 'navAge', 'Navigation: refresh paths every (s)', 0.3, 6, 0.1, (v) => `${(+v).toFixed(1)} s`));
  root.append(chk(psO, 'separate', 'Zombies keep apart (pairwise collision)'));

  root.append(el(`<h3>Player and weapon</h3>`));
  const pApply = () => { perfApply(); save(); };
  root.append(slider(pcO, 'speed', 'Walking speed', 0.8, 5, 0.1, (v) => `${(+v).toFixed(1)} m/s`, pApply));
  root.append(select(pcO, 'turn', 'Turning (right stick)', [['smooth', 'Smooth'], ['snap', 'Snap']], pApply));
  root.append(slider(pcO, 'turnSpeed', 'Smooth turn speed', 30, 240, 10, (v) => `${v}°/s`, pApply));
  root.append(slider(pcO, 'snapAngle', 'Snap turn angle', 15, 90, 15, (v) => `${v}°`, pApply));
  root.append(select(pcO, 'moveRel', 'Walk toward', [['head', 'Where I look'], ['controller', 'Where the left hand points']], pApply));
  root.append(slider(pcO, 'vignette', 'Comfort vignette while moving', 0, 1, 0.05, (v) => (+v > 0 ? (+v).toFixed(2) : 'off'), pApply));
  root.append(select(pcO, 'hand', 'Gun hand', [['right', 'Right'], ['left', 'Left']], pApply));
  root.append(slider(pcO, 'health', 'Health', 20, 400, 10, (v) => `${v}`, pApply));
  root.append(slider(pcO, 'mag', 'Magazine', 1, 30, 1, (v) => `${v}`, pApply));
  root.append(slider(pcO, 'ammo', 'Spare ammunition', 0, 300, 6, (v) => `${v}`, pApply));
  root.append(slider(pcO, 'damage', 'Bullet damage (×2.5 to the head)', 5, 100, 1, (v) => `${v}`, pApply));
  root.append(chk(pcO, 'unlimited', 'Unlimited ammunition', pApply));
  root.append(chk(pcO, 'invulnerable', 'Invulnerable', pApply));
  root.append(chk(pcO, 'campHud', 'Arcade Campaign: always show health, ammunition and messages in the headset (off: only with the overlay, off-hand grip)', pApply));

  root.append(el(`<h3>Zombies</h3>`));
  root.append(slider(zcO, 'speed', 'Speed', 0.3, 2.5, 0.05, x2, pApply));
  root.append(slider(zcO, 'aggression', 'Aggression (faster pursuit, quicker attacks, longer memory)', 0.3, 2.5, 0.05, x2, pApply));
  root.append(slider(zcO, 'detection', 'Detection (sight range, hearing threshold, accuracy)', 0.3, 2.5, 0.05, x2, pApply));
  root.append(slider(zcO, 'hp', 'Zombie health', 20, 400, 10, (v) => `${v}`, pApply));
  root.append(slider(zcO, 'damage', 'Zombie damage per hit', 0, 60, 1, (v) => `${v}`, pApply));
  root.append(el(`<h3>Levels, gore and pickups</h3>`));
  root.append(chk(zcO, 'levels', 'Levels: kill every zombie to clear a level, then go on (more zombies) or quit. Off: endless sandbox', pApply));
  root.append(slider(zcO, 'levelStep', 'Extra zombies per level', 0, 20, 1, (v) => `+${v}`, pApply));
  root.append(chk(zcO, 'headshotKills', 'One headshot kills', pApply));
  root.append(chk(zcO, 'blood', 'Blood (spray on every hit, splats and pools)', pApply));
  root.append(slider(zcO, 'bloodAmount', 'Blood amount', 0.25, 3, 0.05, x2, pApply));
  root.append(slider(zcO, 'marks', 'Marks kept (blood, bullet holes; oldest go first)', 0, 1000, 25, (v) => (+v ? `${v}` : 'none'), pApply));
  root.append(slider(zcO, 'dropChance', 'Ammunition drop chance per kill (always when you run low)', 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`, pApply));
  root.append(slider(zcO, 'dropAmmo', 'Rounds per box', 1, 60, 1, (v) => `${v}`, pApply));
  root.append(chk(zcO, 'dread', 'Dread: the zombies howl more often and louder as a level drags on, over a rising drone', pApply));
  root.append(slider(zcO, 'dreadTime', 'Dread reaches its peak after', 30, 600, 10, (v) => `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`, pApply));
  root.append(chk(zcO, 'respawn', 'Endless sandbox: respawn the dead (away from you)', pApply));
  root.append(slider(zcO, 'respawnDelay', 'Respawn after', 3, 120, 1, (v) => `${v} s`, pApply));

  root.append(el(`<h3>Sound volumes</h3>`));
  root.append(el(`<p class="note">Volumes change what you hear only. Creatures and zombies perceive every event at its real level, played or not.</p>`));
  for (const [k, t] of [['env', 'Environment'], ['creatures', 'Wildlife'], ['player', 'Player (steps, breath)'], ['weapon', 'Weapon'], ['zombie', 'Zombies']]) root.append(slider(atmo.cfg, k, t, 0, 1.5, 0.05, (v) => (+v).toFixed(2), pApply));
  fillPresets(); check();

  // ---------- stats (4 Hz)
  function info() {
    if (!ZL.active) { statBox.textContent = 'Not running. Open Zombie Lab to start.'; return; }
    const W = ZL.world, H = ZL.horde, st = R.bfStats || {}, vs = R.vecStats, pf = app.perfInfo();
    const states = {}; for (const z of H.list) states[z.state] = (states[z.state] || 0) + 1;
    statBox.innerHTML = [
      `<b>${pf.fps.toFixed(0)} fps</b> · frame ${pf.frame} · CPU ${pf.cpu.toFixed(1)} ms · GPU ${pf.gpu}`,
      `internal ${pf.internal} · art ${S.artRows} rows · resolution ${app.AR.cfg.mode}`,
      `trees ${st.visible ?? 0} of ${st.total ?? 0} drawn${vs ? ` · vector V0–V3 ${vs.slice(1).join(' / ')} (real ${vs[0]})` : ''}${st.vimp ? ` · sprites ${st.vimp.n}` : ''}`,
      `zombies ${H.list.length}: ${Object.entries(states).map(([k, v]) => `${k} ${v}`).join(', ')} · simulated ${H.st.simulated}, frozen ${H.st.frozen}, drawn ${H.st.drawn}`,
      `lab CPU ${ZL.st.ms.toFixed(2)} ms/frame (AI ${H.st.aiMs.toFixed(2)}, poses ${H.st.poseMs.toFixed(2)}) · ${ZL.st.shapes} actor shapes · actor pass ${R.actorFrames ? 'drawing' : 'not drawn'}`,
      `environment bake ${W.bakeMs.toFixed(0)} ms (${W.pop} trees, ${W.ob.circ.length} trunks, ${W.ob.caps.length} log pieces) · paths ${W.st.flows} (${W.st.flowMs.toFixed(0)} ms total)`,
      `gore: ${ZL.gore.drops.length} drops in flight, ${ZL.gore.marks.length} marks · boxes dropped ${ZL.gore.st.drops}, picked up ${ZL.gore.st.picked}${ZL.zc.levels ? ` · level ${ZL.level}` : ''} · dread ${Math.round((ZL.dreadK || 0) * 100)}%, howls ${ZL.wails || 0}${ZL.dread ? ', drone on' : ''}`,
      `sound events ${W.st.events}, played ${W.st.played} · zombies heard ${H.st.heard}, saw you ${H.st.seen} · ${atmo.state === 'on' ? `${atmo.busy || 0} voices busy` : 'sound off (perception still runs)'}`,
    ].join('<br>');
    if (ZL.st.drawnSeen === 0 && ZL.st.frames > 5) ZL.st.actorsDrawn = false; else ZL.st.actorsDrawn = true;
    ZL.st.drawnSeen = 0; ZL.st.frames = 0; check();
  }
  setInterval(() => { if (ZL.active) info(); hudDesk(); }, 250);

  // the campaign's own lines in the headset when the overlay is off (health, ammunition, the stage's messages)
  const gameHud = () => (ZL.active && ZL.camp && (ZL.pc.campHud || ZL.summary && ZL.clearedT) ? statusLines().map((l) => 'H ' + l) : null); // off during play (it breaks immersion); the results card between stages always shows
  const testReset = () => { if (!ZL.active) return; ZL.gore.clear(); ZL.clearedT = 0; if (ZL.camp) { ZL.camp.st.deaths = 0; ZL.camp.start('start'); } else start(); levelBegin(); }; // after a Quest stage test: the stage from its start
  return { get active() { return ZL.active; }, gameHud, testReset, campLog, capture: () => { const sh = ZL.horde.shapes(ZL.world.now); ZL.gore.shapes(sh, ZL.pl.head, ZL.ps.drawDist * 0.7); ZL.pl.shapes(sh); pack(sh); return sh.length; }, enter, leave, restart, nextLevel, perfApply, deskStep, xrStep, hudLines, state: ZL, applyRender, issues, presets: PRESETS, setSoundButton: (on) => { sBtn.setAttribute('aria-pressed', String(on)); sBtn.textContent = on ? 'Sound off' : 'Sound on'; } };
}
