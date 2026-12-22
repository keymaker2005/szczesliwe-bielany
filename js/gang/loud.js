// js/gang/loud.js
// Sound on a phone. Two things keep a game in a browser silent there:
//  - the mute switch: a page that only synthesises sound counts as effects and is muted with the ringer. The voices
//    carry this game and there is a switch for the sound on the title, so it asks to be treated as a film or music is:
//    navigator.audioSession where the browser has it (and, in a frame that may not ask, a silent recording on a loop,
//    which has the same effect on an iPhone);
//  - an interruption (a call, another app, the screen locked): afterwards the mixer stands still until the page is
//    touched. The stick and the buttons keep their touches to themselves, so the city's own listener
//    (js/audio-system.js) never hears of them: this one listens ahead of them, to every touch.

// a quarter of a second of nothing, 8 kHz mono
function silence() {
  const n = 2000, b = new DataView(new ArrayBuffer(44 + n)), put = (at, s) => { for (let i = 0; i < s.length; i++) b.setUint8(at + i, s.charCodeAt(i)); };
  put(0, 'RIFF'); b.setUint32(4, 36 + n, true); put(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, 8000, true); b.setUint32(28, 8000, true); b.setUint16(32, 1, true); b.setUint16(34, 8, true); put(36, 'data'); b.setUint32(40, n, true);
  for (let i = 0; i < n; i++) b.setUint8(44 + i, 128);
  return b.buffer;
}

function keepLoud(audio, { win = window, doc = document } = {}) {
  let loop = null, started = false;
  const iphone = /iP(hone|ad|od)/.test(win.navigator.userAgent) || (/Mac/.test(win.navigator.userAgent) && win.navigator.maxTouchPoints > 1);
  const session = () => { try { if (win.navigator.audioSession) win.navigator.audioSession.type = audio.enabled ? 'playback' : 'auto'; } catch { /* not allowed here: the loop below stands in */ } };
  const quiet = () => { loop?.pause(); };
  const wake = () => {
    if (!started || !audio.enabled || doc.hidden) return;
    if (audio.context && audio.context.state !== 'running') audio.unlock();
    if (!iphone) return;
    if (!loop) {
      loop = doc.createElement('audio');
      loop.src = win.URL.createObjectURL(new win.Blob([silence()], { type: 'audio/wav' }));
      loop.loop = true; loop.setAttribute('playsinline', ''); loop.setAttribute('x-webkit-airplay', 'deny');
    }
    if (loop.paused) loop.play()?.catch?.(() => { /* the next touch tries again */ });
  };
  // the end of a touch is what a phone counts as the player's wish; ahead of everybody else (capture)
  for (const type of ['pointerup', 'touchend', 'click', 'keydown']) win.addEventListener(type, wake, { capture: true, passive: true });
  doc.addEventListener('visibilitychange', () => { if (doc.hidden) quiet(); });
  session();
  return {
    start() { started = true; session(); audio.unlock(); wake(); },
    set(on) { audio.setEnabled(on); session(); if (on) wake(); else quiet(); },
    get on() { return audio.enabled; },
  };
}

export { keepLoud, silence };
