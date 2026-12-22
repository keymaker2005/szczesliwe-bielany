import test from 'node:test';
import assert from 'node:assert/strict';
import { watchPicture, freeCanvases } from '../js/rescue.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a lost device is reported once, and three.js still hears of it', () => {
  const said = [], heard = [];
  const r = { onDeviceLost: (i) => heard.push(i), backend: {} };
  const stop = watchPicture(r, (w) => said.push(w));
  r.onDeviceLost({ message: 'gone' }); r.onDeviceLost({ message: 'again' });
  assert.deepEqual(said, ['gone']); assert.equal(heard.length, 2);
  stop();
});

test('a device that Safari calls destroyed is lost all the same', async () => {
  const said = [], stop = watchPicture({ backend: { device: { lost: Promise.resolve({ reason: 'destroyed', message: '' }) } } }, (w) => said.push(w));
  await wait(5);
  assert.deepEqual(said, ['destroyed']); stop();
});

test('a card that never answers is dead; one that answers, or a page still loading, is not', async () => {
  const watch = (work, ready) => { const said = []; const stop = watchPicture({ backend: { device: { queue: { onSubmittedWorkDone: work } } } }, (w) => said.push(w), { ready, every: 5, patience: 30, hidden: () => false }); return { said, stop }; };
  const dead = watch(() => new Promise(() => {}), () => true), well = watch(async () => {}, () => true), loading = watch(() => new Promise(() => {}), () => false);
  await wait(120);
  assert.deepEqual(dead.said, ['no answer']); assert.deepEqual(well.said, []); assert.deepEqual(loading.said, []);
  for (const w of [dead, well, loading]) w.stop();
});

test('the canvases of textures the card has are let go, the others stay', () => {
  class Texture { constructor(image) { this.image = image; this.version = 0; } set needsUpdate(v) { if (v) this.version++; } }
  class CanvasTexture extends Texture { constructor(c) { super(c); this.needsUpdate = true; } }
  const free = freeCanvases({ Texture, CanvasTexture }), canvas = () => ({ getContext() {}, width: 100, height: 50 });
  const a = new CanvasTexture(canvas()), b = new CanvasTexture(canvas());
  assert.equal(a.version, 1);
  assert.equal(free({ has: () => true, get: (t) => ({ texture: t === a ? {} : undefined }) }), 20000);
  assert.equal(a.image.width, 1); assert.equal(b.image.width, 100);
});
