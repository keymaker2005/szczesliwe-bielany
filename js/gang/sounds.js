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
