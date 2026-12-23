// js/gang/sounds.js
// The sounds 2.0 adds: shots, tyres, sirens, glass, a dull thud. Made in WebAudio on the city's own mixer
// (js/audio-system.js), so its switch and its volume hold here too.

function createSounds(audio) {
  let made = null;
  const ctx = () => (audio.enabled && audio.context?.state === 'running' ? audio.context : null);
  function build(c) {
    const noise = c.createBuffer(1, c.sampleRate * 1.2, c.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // tyres: noise through two narrow bands
    const tyre = c.createBufferSource(); tyre.buffer = noise; tyre.loop = true;
    const tg = c.createGain(); tg.gain.value = 0;
    const bands = [920, 1650].map((f) => { const b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 9; tyre.connect(b).connect(tg); return b; });
    tg.connect(audio.mix); tyre.start();
    // the siren: a saw going up and down
    const osc = c.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 700;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2100;
    const sg = c.createGain(); sg.gain.value = 0;
    const lfo = c.createOscillator(); lfo.type = 'triangle'; lfo.frequency.value = 0.36;
    const depth = c.createGain(); depth.gain.value = 330;
    lfo.connect(depth).connect(osc.frequency);
    osc.connect(lp).connect(sg).connect(audio.mix); osc.start(); lfo.start();
    return { c, noise, tg, bands, sg };
  }
  const get = () => {
    const c = ctx();
    if (!c) return null;
    if (!made || made.c !== c) made = build(c);
    return made;
  };
  function burst({ gain, freq, q = 0.7, type = 'lowpass', decay, delay = 0, to = null }) {
    const m = get();
    if (!m) return;
    const t = m.c.currentTime + delay;
    const s = m.c.createBufferSource(); s.buffer = m.noise;
    const f = m.c.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + decay);
    const g = m.c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0008, t + decay);
    s.connect(f).connect(g).connect(audio.mix);
    s.start(t, Math.random() * 0.5, decay + 0.05);
  }
  function tone(freq, to, gain, decay, type = 'sine', delay = 0) {
    const m = get();
    if (!m) return;
    const t = m.c.currentTime + delay, o = m.c.createOscillator(), g = m.c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(to, t + decay);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0008, t + decay);
    o.connect(g).connect(audio.mix); o.start(t); o.stop(t + decay + 0.02);
  }
  return {
    shot(d = 0) {
      const k = 1 / (1 + d * 0.035);
      burst({ gain: 1.1 * k, freq: 5200, to: 500, decay: 0.16 });
      tone(170, 45, 0.9 * k, 0.12);
      burst({ gain: 0.3 * k, freq: 900, to: 200, decay: 0.55, delay: 0.05 });
    },
    empty() { burst({ gain: 0.14, freq: 3200, type: 'highpass', decay: 0.03 }); },
    reload() { burst({ gain: 0.16, freq: 2400, type: 'highpass', decay: 0.04 }); burst({ gain: 0.2, freq: 1800, type: 'highpass', decay: 0.05, delay: 0.55 }); },
    thud() { tone(95, 38, 1.0, 0.2); burst({ gain: 0.5, freq: 600, to: 120, decay: 0.18 }); },
    hurt() { tone(120, 60, 0.5, 0.12); },
    door() { tone(110, 50, 0.6, 0.1); burst({ gain: 0.3, freq: 1500, to: 300, decay: 0.09 }); },
    // a pole or a sign hit hard enough to give: metal, short, and a rattle
    clang(v = 8) { const k = Math.min(1, v / 14); tone(420, 230, 0.35 * k + 0.12, 0.28, 'triangle'); tone(910, 520, 0.12 * k, 0.18, 'square'); burst({ gain: 0.25 * k + 0.05, freq: 3600, type: 'highpass', decay: 0.2 }); },
    knock() { for (const t of [0, 0.17, 0.5]) tone(88, 52, 0.7, 0.1, 'sine', t); },
    // fists on the lid of the boot: k 0..1
    fists(k = 0.5) { const n = k > 0.7 ? 3 : 2; for (let i = 0; i < n; i++) { const d = i * (0.2 - k * 0.05) + Math.random() * 0.03; tone(118 + k * 30, 58, 0.55 + k * 0.6, 0.11, 'sine', d); burst({ gain: 0.2 + k * 0.4, freq: 420, to: 120, decay: 0.09, delay: d }); } },
    // The radio of an old car: a few bars of dance music nobody owns, through a small speaker. s: for how long, 0: off
    radio(s) {
      const m = get();
      if (!m) return;
      const c = m.c, t = c.currentTime;
      if (m.radio) { m.radio.gain.cancelScheduledValues(t); m.radio.gain.setTargetAtTime(0, t, 0.05); m.radio = null; }
      if (!(s > 0)) return;
      const out = c.createGain(), hp = c.createBiquadFilter(), lp = c.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 230; lp.type = 'lowpass'; lp.frequency.value = 3400;
      out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(0.5, t + 0.08); out.gain.setValueAtTime(0.5, t + s - 0.5); out.gain.linearRampToValueAtTime(0, t + s);
      out.connect(hp).connect(lp).connect(audio.mix);
      m.radio = out;
      const beat = 60 / 132, hz = (n) => 440 * 2 ** ((n - 69) / 12);
      const note = (n, at, len, gain, type) => { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = hz(n); g.gain.setValueAtTime(gain, t + at); g.gain.exponentialRampToValueAtTime(0.001, t + at + len); o.connect(g).connect(out); o.start(t + at); o.stop(t + at + len + 0.02); };
      const hit = (at, freq, len, gain, type) => { const n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); n.buffer = m.noise; f.type = type; f.frequency.value = freq; g.gain.setValueAtTime(gain, t + at); g.gain.exponentialRampToValueAtTime(0.001, t + at + len); n.connect(f).connect(g).connect(out); n.start(t + at, Math.random() * 0.4, len + 0.02); };
      const roots = [45, 41, 48, 43], third = [3, 4, 4, 4]; // Am F C G
      const tune = [76, 0, 74, 72, 74, 0, 69, 0, 72, 0, 72, 71, 69, 0, 65, 0, 67, 0, 72, 74, 76, 0, 72, 0, 74, 74, 0, 71, 67, 0, 71, 0];
      for (let i = 0; i * beat / 2 < s; i++) {
        const at = i * beat / 2, bar = Math.floor(i / 8) % 4, r = roots[bar];
        if (i % 2 === 0) { hit(at, 130, 0.13, 1.1, 'lowpass'); note(r, at, 0.2, 0.34, 'triangle'); }
        else { for (const n of [12, 12 + third[bar], 19]) note(r + n, at, 0.12, 0.075, 'sawtooth'); hit(at, 6000, 0.05, 0.16, 'highpass'); }
        if (i % 4 === 2) hit(at, 1700, 0.12, 0.5, 'bandpass');
        const n = tune[i % 32]; if (n) { note(n, at, 0.24, 0.13, 'square'); note(n + 0.08, at, 0.24, 0.08, 'sawtooth'); }
      }
    },
    phone() { for (const t of [0, 0.12, 0.24, 0.6, 0.72, 0.84]) tone(1480, 1470, 0.05, 0.08, 'square', t); },
    update(slip, siren) {
      const m = get();
      if (!m) return;
      const t = m.c.currentTime;
      m.tg.gain.setTargetAtTime(Math.max(0, Math.min(0.5, (slip - 2.6) * 0.075)), t, 0.05);
      m.bands[0].frequency.setTargetAtTime(820 + slip * 26, t, 0.08);
      m.sg.gain.setTargetAtTime(siren, t, 0.12);
    },
  };
}

export { createSounds };
