// js/rescue.js
// When the picture dies. A phone short of memory kills the process that draws the page (an iPhone does it without a
// word: the page goes on, the screen stays black, whatever was drawn on 2D canvases is gone too). The game cannot get its
// buildings back out of a dead card, so it says what happened and loads itself again in the lightest form (#lekko in
// the address, read by js/quality.js as SAVER on phones); when even that dies, it asks before it tries once more.

import { readHash, hashFor } from './gang/worlds.js';
import { START_JOB } from './quality.js';

const PATIENCE = 9000; // ms without a word from the card before the picture is taken for dead

// Calls lost(why) once: the device says it is lost, or work handed to it is never done
// ready(): the game is up; before that the card is busy with the shaders and may well be silent for long
function watchPicture(renderer, lost, { ready = () => true, every = 4000, patience = PATIENCE, now = () => performance.now(), hidden = () => document.hidden } = {}) {
  let done = false, asked = 0, waiting = false;
  const once = (why) => { if (!done) { done = true; clearInterval(timer); lost(why); } };
  const was = renderer.onDeviceLost?.bind(renderer);
  renderer.onDeviceLost = (info) => { was?.(info); once(info?.message || 'device lost'); };
  // Safari calls the loss "destroyed", which three.js takes for its own doing; nobody here destroys the device
  renderer.backend?.device?.lost?.then((info) => once(info?.message || info?.reason || 'device lost'));
  const timer = setInterval(() => {
    if (hidden() || !ready()) { asked = now(); return; } // a page in the background is allowed to wait
    if (waiting) { if (now() - asked > patience) once('no answer'); return; }
    const queue = renderer.backend?.device?.queue;
    if (!queue) return;
    waiting = true; asked = now();
    queue.onSubmittedWorkDone().then(() => { waiting = false; }, () => once('queue rejected'));
  }, every);
  return () => { done = true; clearInterval(timer); };
}

function rescue(why) {
  console.warn('[rescue]', why);
  const tried = readHash(location.hash).has('lekko');
  const box = document.createElement('div');
  box.className = 'g-rescue';
  const h = document.createElement('h2'), p = document.createElement('p'), b = document.createElement('button');
  h.textContent = 'Zgasło.';
  p.textContent = tried ? 'Znowu zabrakło pamięci na obraz. Zamknij inne karty i aplikacje, potem spróbuj.' : 'Zabrakło pamięci na obraz. Wczytuję lżejszą wersję.';
  b.textContent = 'Jeszcze raz'; b.className = 'g-go'; b.type = 'button';
  const again = () => { location.hash = hashFor(START_JOB, { saver: true }); location.reload(); };
  b.addEventListener('click', again);
  box.append(h, p, b);
  document.body.append(box);
  if (!tried) setTimeout(again, 1800);
}

// Pictures painted once on a 2D canvas and handed to the card: afterwards the canvas is only a second copy (in the same
// process that is short of memory). track() before anything is built, free() after the first frame.
function freeCanvases(THREE) {
  const made = new Set(), proto = THREE.CanvasTexture.prototype, up = Object.getOwnPropertyDescriptor(THREE.Texture.prototype, 'needsUpdate');
  if (!up?.set) return () => 0;
  Object.defineProperty(proto, 'needsUpdate', { configurable: true, set(v) { made.add(this); up.set.call(this, v); } });
  return (backend) => {
    let n = 0;
    for (const t of made) {
      const c = t.image;
      if (!c?.getContext || c.isConnected || !backend.has(t) || !backend.get(t).texture) continue;
      n += c.width * c.height * 4;
      c.width = c.height = 1;
      made.delete(t);
    }
    delete proto.needsUpdate;
    return n;
  };
}

export { watchPicture, rescue, freeCanvases };
