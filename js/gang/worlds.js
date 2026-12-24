// js/gang/worlds.js
// The city is loaded a piece at a time: the piece round the jobs that share an hour of the day (js/world-cut.js drops the
// rest, or an iPhone runs out of memory). The jobs by day are one such piece, the job at night another, the one in the morning a third; going from one
// to the other loads the page again, with the job (#zl=3) and what is owed (&dlug=...) in the address, because a sandboxed
// page has nowhere else to keep them. Pure: no browser, no THREE.

import { JOB, JOB2, JOB3, JOB4 } from './rules.js';

// at: what has to be inside, margin: m of city round it on [a phone short of memory, a phone, a computer] (at night
// and in fog the haze closes sooner), look: its light (js/lighting.js), closed: streets the way is not to be led along, each by two points on it, routes and thick: where the district is fuller of things (js/gang/places.js)
const WORLDS = [
  { id: 'dzien', look: 'brud', jobs: [0, 1], at: [JOB.start, JOB.drop, JOB2.start, JOB2.car, JOB2.garage], margin: [550, 800, 1400],
    routes: [[JOB.start, JOB.drop], [JOB2.car, JOB2.garage]], thick: [[JOB.drop, 95], [JOB2.car, 80], [JOB2.garage, 60]] },
  { id: 'noc', look: 'noc', wait: 'Czekasz, aż się ściemni.', jobs: [2], at: [JOB3.start, JOB3.car, JOB3.drop, ...JOB3.posts], margin: [320, 450, 900],
    closed: [[-714, -2170, -678, -2197]], // under Pułkowa: in the model the bridge lies too low over it to get through
    routes: [[JOB3.car, JOB3.drop]], thick: [[JOB3.car, 80]] },
  { id: 'poranek', look: 'mgla', wait: 'Czekasz do rana.', jobs: [3], at: [JOB4.start, JOB4.drop], margin: [380, 520, 950],
    routes: [[JOB4.start, JOB4.drop]], thick: [[JOB4.start, 70], [JOB4.drop, 90]] },
];
const COUNT = 4;
const worldOf = (n) => WORLDS.find((w) => w.jobs.includes(n)) || WORLDS[0];

const readHash = (hash) => new URLSearchParams(String(hash || '').replace(/^#/, ''));

// The job to load for: the one in the address, else the one the debt has got to (the text debt.js keeps)
function jobFrom(hash, stored = null) {
  const asked = Number(readHash(hash).get('zl'));
  if (Number.isInteger(asked) && asked >= 1 && asked <= COUNT) return asked - 1;
  try { const next = JSON.parse(stored || 'null')?.next; if (Number.isInteger(next)) return Math.max(0, Math.min(COUNT - 1, next)); } catch { /* unreadable: the first */ }
  return 0;
}

// The address for job n; saver: the light form of js/rescue.js stays on
function hashFor(n, { debt = '', saver = false } = {}) {
  return `${saver ? 'lekko&' : ''}zl=${n + 1}${debt ? `&dlug=${debt}` : ''}`;
}

export { WORLDS, worldOf, readHash, jobFrom, hashFor };
