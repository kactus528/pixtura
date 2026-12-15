// Sound panel (Atmospheric sound experiment): the switch (off by default), mix, the world's sound controls, a live map
// of the creatures and of what they are doing, and the causal log ("what just happened and why").
const SPC = { warbler: '#e8c85a', thrush: '#c98a4b', wren: '#9fd06a', dove: '#b7b7d8', woodpecker: '#e06060', jay: '#5aa0e8', owl: '#d0d0d0' };

export function initSoundLab({ root, atmo, toggle, snap, reset }) {
  const el = (h) => { const t = document.createElement('template'); t.innerHTML = h.trim(); return t.content.firstChild; };
  root.append(el(`<p class="note">Atmospheric sound (experiment, off by default). Every sound comes from something in the Forest Walk: wind in the trees that stand that way, leaves, birds perched in real trees, insects in the grass, your own footsteps on the ground under you. Creatures hear each other and you. No music. Headphones give the best sense of direction. Off: no audio processing at all.</p>`));
  const on = el(`<label class="chk"><input type="checkbox" id="atmoOn">Atmospheric sound (experiment)</label>`); root.append(on);
  const onC = on.querySelector('input'); onC.addEventListener('change', () => toggle(onC.checked));
  const status = el(`<p class="note" id="atmoStatus">off</p>`); root.append(status);
  const cfg = atmo.cfg;
  const slider = (k, label, mn, mx, st, fmt, apply) => {
    const d = el(`<div class="ctl"><label for="atmo_${k}">${label}</label><output></output><input id="atmo_${k}" type="range" min="${mn}" max="${mx}" step="${st}"></div>`);
    const inp = d.querySelector('input'), out = d.querySelector('output'); inp.value = cfg[k]; out.textContent = fmt(cfg[k]);
    inp.addEventListener('input', () => { cfg[k] = +inp.value; out.textContent = fmt(cfg[k]); apply && apply(); }); root.append(d);
  };
  const gainTo = (bus, v) => { if (atmo.bus && atmo.ctx) atmo.bus[bus].gain.setTargetAtTime(v, atmo.ctx.currentTime, 0.05); };
  root.append(el(`<h3>Mix</h3>`));
  slider('volume', 'Volume', 0, 1.5, 0.05, (v) => (+v).toFixed(2), () => { if (atmo.master) atmo.master.gain.setTargetAtTime(cfg.volume, atmo.ctx.currentTime, 0.05); });
  slider('env', 'Environment (wind, leaves, rain)', 0, 1.5, 0.05, (v) => (+v).toFixed(2), () => gainTo('env', cfg.env));
  slider('creatures', 'Creatures', 0, 1.5, 0.05, (v) => (+v).toFixed(2), () => gainTo('creatures', cfg.creatures));
  slider('player', 'You (steps, breath)', 0, 1.5, 0.05, (v) => (+v).toFixed(2), () => gainTo('player', cfg.player));
  root.append(el(`<h3>World</h3>`));
  root.append(el(`<p class="note">Time of day, wind, overcast and snow come from the Render tab: the same sliders the forest is drawn with.</p>`));
  slider('rain', 'Rain (sound only: the forest is not drawn wet yet)', 0, 1, 0.05, (v) => (+v > 0 ? (+v).toFixed(2) : 'dry'));
  for (const [k, label] of [['birds', 'Birds'], ['insects', 'Insects'], ['wind', 'Wind in the trees'], ['steps', 'Your footsteps and breathing'], ['reverb', 'Forest reverberation'], ['walker', 'Placeholder walker (an invisible zombie that hears and follows sounds)']]) {
    const d = el(`<label class="chk"><input type="checkbox">${label}</label>`), c = d.querySelector('input'); c.checked = !!cfg[k]; c.addEventListener('change', () => { cfg[k] = c.checked; }); root.append(d);
  }
  const vs = el(`<label class="row"><span>Spatial voices (HRTF)</span><select><option>4</option><option selected>8</option><option>12</option><option>16</option></select></label>`); root.append(vs);
  vs.querySelector('select').addEventListener('change', (e) => atmo.setVoices(+e.target.value));
  const btns = el(`<div class="btnrow"><button type="button">Snap a branch underfoot</button><button type="button">Reset the creatures</button></div>`); root.append(btns);
  btns.children[0].addEventListener('click', () => snap()); btns.children[1].addEventListener('click', () => reset());
  root.append(el(`<h3>Map</h3>`));
  const cv = el(`<canvas width="300" height="300" style="width:100%;max-width:300px;image-rendering:pixelated;border:1px solid #3a3546;border-radius:4px;background:#14121a"></canvas>`); root.append(cv);
  root.append(el(`<p class="note">Birds by species (hollow: alert and silent; a line: flying off), insects green when calling, grey when silenced, the walker red with its track, you white. Rings: sounds being played; orange: sounds other creatures react to.</p>`));
  const stats = el(`<p class="note" style="font-variant-numeric:tabular-nums"></p>`); root.append(stats);
  root.append(el(`<h3>What happened</h3>`));
  const logEl = el(`<pre style="white-space:pre-wrap;font-size:11px;max-height:14em;overflow:auto;margin:0"></pre>`); root.append(logEl);
  let bg = null, bgA = null;
  function draw() {
    const A = atmo.A, e = atmo.eco, cx = cv.getContext('2d'), W = cv.width, sc = W / (A ? A.half * 2 : 96);
    if (!A || !e) { cx.fillStyle = '#14121a'; cx.fillRect(0, 0, W, W); return; }
    if (bgA !== A) { // canopy and trail, once per bake
      bgA = A; bg = cx.createImageData(W, W);
      for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const k = Math.min(A.n - 1, Math.floor(y / W * A.n)) * A.n + Math.min(A.n - 1, Math.floor(x / W * A.n)), c = A.canopy[k], w = A.wear[k], o = (y * W + x) * 4;
        bg.data[o] = 20 + 30 * w + 10 * (1 - c); bg.data[o + 1] = 22 + 60 * c + 25 * w; bg.data[o + 2] = 26 + 15 * w; bg.data[o + 3] = 255; }
    }
    cx.putImageData(bg, 0, 0);
    const P = (x, z) => [(x + A.half) * sc, (z + A.half) * sc], t = atmo.ctx.currentTime;
    const ca = e.cricketAct(), ha = e.hopperAct();
    for (const c of e.insects) { const a = c.cr * ca + c.gh * ha; if (a < 0.05) continue; const [x, y] = P(c.x, c.z); cx.fillStyle = c.silentUntil > t ? '#555' : '#6fd86f'; cx.fillRect(x - 0.5, y - 0.5, 1.5, 1.5); }
    for (const b of e.birds) {
      const [x, y] = P(b.x, b.z), col = SPC[b.sp] || '#fff', alert = b.alertUntil > t || b.state === 'flee';
      if (b.flight && t < b.flight.t1 + 2) { const [x0, y0] = P(b.flight.from[0], b.flight.from[2]); cx.strokeStyle = col; cx.globalAlpha = 0.6; cx.beginPath(); cx.moveTo(x0, y0); cx.lineTo(x, y); cx.stroke(); cx.globalAlpha = 1; }
      cx.beginPath(); cx.arc(x, y, b.state === 'roost' ? 1.5 : 2.5, 0, 6.283); if (alert) { cx.strokeStyle = col; cx.stroke(); } else { cx.fillStyle = b.state === 'roost' ? '#444' : col; cx.fill(); }
    }
    const w = e.walker; if (w) { cx.strokeStyle = 'rgba(230,70,70,0.5)'; cx.beginPath(); w.path.forEach(([, x, z], i) => { const [a, b] = P(x, z); i ? cx.lineTo(a, b) : cx.moveTo(a, b); }); cx.stroke(); const [x, y] = P(w.x, w.z); cx.fillStyle = '#e64646'; cx.fillRect(x - 3, y - 3, 6, 6); }
    for (const v of atmo.voices || []) if (v.end > t && v.pos) { const [x, y] = P(v.pos[0], v.pos[2]); cx.strokeStyle = 'rgba(255,255,255,0.7)'; cx.beginPath(); cx.arc(x, y, 5, 0, 6.283); cx.stroke(); }
    for (const ev of e.recent) { const age = t - ev.t; if (age > 2.5 || ev.kind === 'song' || ev.kind === 'scuff' && ev.db < 58) continue; const [x, y] = P(ev.x, ev.z); cx.strokeStyle = `rgba(255,160,60,${1 - age / 2.5})`; cx.beginPath(); cx.arc(x, y, 3 + age * 14, 0, 6.283); cx.stroke(); }
    const L = atmo.Lpos, f = atmo.Lfwd || [0, 0, -1], [x, y] = P(L[0], L[2]), a = Math.atan2(f[2], f[0]);
    cx.fillStyle = '#fff'; cx.beginPath(); cx.moveTo(x + Math.cos(a) * 7, y + Math.sin(a) * 7); cx.lineTo(x + Math.cos(a + 2.5) * 5, y + Math.sin(a + 2.5) * 5); cx.lineTo(x + Math.cos(a - 2.5) * 5, y + Math.sin(a - 2.5) * 5); cx.fill();
  }
  return {
    setOn(v) { onC.checked = v; },
    update(visible) {
      if (onC.checked !== atmo.on) onC.checked = atmo.on;
      status.textContent = atmo.state === 'on' ? 'on' : atmo.state === 'paused' ? 'paused (a performance test is running: no audio processing)' : atmo.status;
      if (atmo.state !== 'on' && atmo.state !== 'paused') { stats.textContent = ''; return; }
      const s = atmo.stats(); if (!s) return;
      const h = Math.floor(s.hour), mm = Math.round((s.hour - h) * 60);
      stats.innerHTML = `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')} · ${s.temp.toFixed(0)} °C · you are in: ${s.zone}${s.surf ? ` · underfoot: ${s.surf}` : ''}${s.exertion > 0.12 ? ` · out of breath ${Math.round(s.exertion * 100)} %` : ''}<br>` +
        `life around you ${Math.round(s.life * 100)} % of what the hour would bring${s.life < 0.4 && s.lifeExp > 0.5 ? ' (the forest has gone quiet)' : ''} · birds singing (last 6 s) ${s.singing} · insects silenced ${s.insectsQuiet}<br>` +
        `birds: ${Object.entries(s.states).map(([k, v]) => `${k} ${v}`).join(' · ')}${s.walker ? `<br>walker ${s.walker.d.toFixed(0)} m away, ${s.walker.state}` : ''}<br>` +
        `voices ${s.voices}/${s.maxVoices} · beds running ${s.beds} · sounds ${s.plays} played, ${s.virt} virtual (inaudible or no voice free) · ${s.events} events · creaks ${s.creaks}<br>` +
        `script per frame ${s.tickMean.toFixed(2)} ms (max ${s.tickMax.toFixed(1)}) · wind masking ${s.mask.toFixed(0)} dB · ${s.sr} Hz, latency ${((s.base || 0) * 1000).toFixed(0)}+${((s.outLat || 0) * 1000).toFixed(0)} ms<br>` +
        `sounds synthesised in ${s.synthMs.toFixed(0)} ms (${(s.bytes / 1048576).toFixed(1)} MB) · acoustics baked in ${s.bakeMs.toFixed(0)} ms`;
      if (visible) { draw(); const e = atmo.eco, t = atmo.ctx.currentTime; logEl.textContent = e.log.slice(-14).reverse().map((l) => `${(l.t - t).toFixed(1).padStart(6)} s  ${l.text}`).join('\n'); }
    },
  };
}
