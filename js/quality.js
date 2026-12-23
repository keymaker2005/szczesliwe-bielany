// js/quality.js
// Which game this is and how much of it the device gets.
// GANG: Szczęśliwe Bielany 2.0 (js/gang/), the default of this branch; ?v1 starts the 1.1 game, as do ?urzad (the
// district office's version) and ?film. LOW: phones and tablets, or ?jakosc=niska / ?jakosc=wysoka to choose.
// Outside a browser (tests) both are off.

import { jobFrom, readHash, worldOf } from './gang/worlds.js';

const q = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
const browser = typeof window !== 'undefined' && typeof matchMedia === 'function';
const GANG = typeof location !== 'undefined' && browser && !['v1', 'urzad', 'film'].some((k) => q.has(k));
const LOW = q.get('jakosc') === 'niska' || (q.get('jakosc') !== 'wysoka' && browser && GANG && matchMedia('(pointer: coarse)').matches);

// The phone has already run out of memory for the picture once (js/rescue.js): the least of everything
const SAVER = LOW && readHash(location.hash).has('lekko');

// Where the browser keeps nothing for the page (a sandboxed frame, strict privacy) even asking for localStorage throws,
// and the game would stop there: give it a memory that lasts until the page is closed.
if (browser) {
  try { void window.localStorage; } catch {
    const kept = new Map();
    const box = { getItem: (k) => (kept.has(k) ? kept.get(k) : null), setItem: (k, v) => { kept.set(k, String(v)); }, removeItem: (k) => { kept.delete(k); } };
    Object.defineProperty(window, 'localStorage', { value: box, configurable: true });
  }
}

// The job of 2.0 this page was loaded for (js/gang/worlds.js), with the part of the city it needs and its hour
let kept = null;
if (GANG) { try { kept = window.localStorage.getItem('bielany2-dlug'); } catch { /* nothing kept */ } }
const START_JOB = GANG ? jobFrom(location.hash, kept) : 0;
const WORLD = worldOf(START_JOB);
const NIGHT = GANG && WORLD.id === 'noc';

// Lines of the picture: 2.0 is drawn a little coarser than the screen and scaled up (the look, and the frame rate)
const LINES = SAVER ? 350 : LOW ? 430 : 620;
// quality.scale: what js/governor.js takes off the lines when the frames come late (1 = none)
const quality = { scale: 1 };
function pixelRatio(width, height) {
  if (!GANG) return 1;
  return Math.min(1, Math.max(0.3, (LINES * quality.scale) / Math.min(width, height)));
}

export { GANG, LOW, SAVER, START_JOB, WORLD, NIGHT, LINES, pixelRatio, quality };
