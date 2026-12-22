import test from 'node:test';
import assert from 'node:assert/strict';
import { keepLoud, silence } from '../js/gang/loud.js';

const world = (ua, audioSession) => {
  const on = {}, made = [];
  const win = { navigator: { userAgent: ua, maxTouchPoints: 5, audioSession }, URL: { createObjectURL: () => 'blob:x' }, Blob: class {}, addEventListener: (t, f, o) => { assert.equal(o.capture, true); on[t] = f; } };
  const doc = { hidden: false, createElement: () => { const a = { paused: true, setAttribute() {}, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; } }; made.push(a); return a; }, addEventListener: (t, f) => { on[t] = f; } };
  const audio = { enabled: true, context: null, unlocked: 0, unlock() { this.unlocked++; this.context ||= {}; this.context.state = 'running'; }, setEnabled(v) { this.enabled = v; } };
  return { win, doc, on, made, audio };
};
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)';

test('on an iPhone the game asks to be heard with the ringer off, and says so no more when the sound is off', () => {
  const s = { type: 'auto' }, w = world(IPHONE, s), l = keepLoud(w.audio, w);
  assert.equal(s.type, 'playback');
  w.on.pointerup(); assert.equal(w.audio.unlocked, 0); // nothing before the player starts
  l.start(); assert.equal(w.audio.unlocked, 1); assert.equal(w.made[0].paused, false);
  l.set(false); assert.equal(s.type, 'auto'); assert.equal(w.made[0].paused, true); assert.equal(l.on, false);
});

test('after an interruption the next touch, on whatever, brings the sound back', () => {
  const w = world(IPHONE), l = keepLoud(w.audio, w); l.start();
  w.audio.context.state = 'interrupted'; w.doc.hidden = true; w.on.visibilitychange(); assert.equal(w.made[0].paused, true);
  w.on.touchend(); assert.equal(w.audio.unlocked, 1); // still away
  w.doc.hidden = false; w.on.touchend(); assert.equal(w.audio.context.state, 'running'); assert.equal(w.made[0].paused, false);
});

test('a frame that may not ask does not stop the game; a computer needs no loop', () => {
  const w = world('Mozilla/5.0 (Windows NT 10.0)', Object.defineProperty({}, 'type', { set() { throw new Error('not allowed'); } }));
  keepLoud(w.audio, w).start(); assert.equal(w.made.length, 0);
  assert.equal(new TextDecoder().decode(silence().slice(0, 4)), 'RIFF');
});
