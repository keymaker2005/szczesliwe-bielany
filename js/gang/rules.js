// js/gang/rules.js
// Szczęśliwe Bielany 2.0: the rules without any graphics (tests/gang.test.mjs).
// - Blacha: the car's state, 100 = whole, 0 = a wreck. Every knock costs by its speed.
// - Pały: how much the police want you, 0-100. Rises with what you do (more when a patrol sees it), falls once
//   nobody has seen you for a while. The number of patrols after you follows from it.
// - Skóra: the player's own health on foot.

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// Damage of a knock at `speed` m/s (closing speed): nothing below a parking bump, a wall at 100 km/h about half a car
function knockDamage(speed) {
  return speed < 2.5 ? 0 : clamp(Math.pow(speed - 2, 1.45) * 0.33, 0.5, 42);
}

const CRIMES = { bump: 1.5, person: 9, steal: 10, shot: 2, copHit: 6, copDown: 14, copRam: 2 };
const SEEN = 1.5; // times more when a patrol is watching
const COOL_AFTER = 5; // s out of sight before it starts to fall
const COOL_RATE = 7; // points per second

class Heat {
  // max: how far a job lets it go (the first one keeps it to two patrols)
  constructor(max = 100) { this.max = max; this.reset(); }
  reset() { this.value = 0; this.unseen = 0; }
  add(kind, seen = false) {
    const points = (CRIMES[kind] || 0) * (seen ? SEEN : 1);
    this.value = clamp(this.value + points, 0, this.max);
    if (points) this.unseen = 0;
    return points;
  }
  raise(to) { this.value = Math.max(this.value, clamp(to, 0, this.max)); this.unseen = 0; }
  // easy: the player has been told to lose them, and they lose heart sooner
  update(dt, seen, easy = false) {
    this.unseen = seen ? 0 : this.unseen + dt;
    if (this.unseen > (easy ? COOL_AFTER * 0.5 : COOL_AFTER)) this.value = Math.max(0, this.value - COOL_RATE * (easy ? 1.8 : 1) * dt);
  }
  // patrols on the player's back
  get wanted() { return this.value < 12 ? 0 : this.value < 55 ? 1 : this.value < 85 ? 2 : 3; }
}

// The chance a pistol shot hits: near certain up close, poor far away, worse at a moving target
function hitChance(distance, targetSpeed = 0, skill = 1) {
  return clamp((0.96 - distance * 0.011) * skill - Math.min(0.35, targetSpeed * 0.016), 0.05, 0.97);
}

const JOB = {
  id: 'trzy-minuty', limit: 180,
  start: { x: 9.4, z: -12.4, heading: -2.216 },
  drop: { x: -1181, z: -1106 }, // Nocznickiego, behind the terminus
  patrolAt: 0.34, // share of the way after which the first patrol turns up
  pay: 800,
  heat: 78, // as far as Pały go in this job: two patrols
};

// Somebody else's car: off Przy Agorze in Wrzeciono, to a row of garages in Barcicka, without a scratch
const JOB2 = {
  id: 'cudzy-woz', limit: 220,
  start: { x: -731.4, z: -1190, heading: 2.391, foot: { x: -726.2, z: -1193.4, heading: 2.2 } }, // your own car and you, down the street
  car: { x: -687.6, z: -1221.1, heading: -1.027, paint: 0x5e1420, plate: 'WX 7777' },
  owner: { x: -687.4, z: -1209.2 },
  garage: { x: -204, z: -202, heading: 0.928, r: 9 }, // the middle of the row and the way it faces
  pay: 1000,
  scrap: 35, // below this nobody buys it
  wear: 0.55, ram: 0.5, // what a knock costs here next to the first job, and a ram of the police on top of that: a scratch is money, not the end
  heat: 54, // one patrol at a time: this one is not to be fought
  copTop: 24.5, // m/s, a little under your own on the throttle: on a straight they can be left behind
  hold: 4.6, // s: nor rammed out of, so there is longer to get away from beside it
};

// The pay: a hundred off per started minute late, the rest for the car's state
function payFor({ late = 0, blacha = 100 }) {
  const fine = Math.ceil(Math.max(0, late) / 60) * 100;
  return Math.max(0, JOB.pay - fine - Math.round((100 - blacha) * 2 / 10) * 10);
}

// Where the jobs put things of their own: nobody parks, plants or leaves anything there (dressing.js, places.js)
const KEPT = [[JOB2.car.x, JOB2.car.z, 7], [JOB2.start.x, JOB2.start.z, 7], [JOB2.start.foot.x, JOB2.start.foot.z, 3], [JOB2.owner.x, JOB2.owner.z, 2.5], [JOB2.garage.x, JOB2.garage.z, 11], [JOB2.garage.x + 6, JOB2.garage.z + 5, 6]];
const kept = (x, z) => KEPT.some(([kx, kz, r]) => Math.abs(x - kx) < r && Math.abs(z - kz) < r);

// For the car of the second job: twelve for every hundredth of it that is gone
function payForCar({ late = 0, blacha = 100 }) {
  const fine = Math.ceil(Math.max(0, late) / 60) * 100;
  return Math.max(0, JOB2.pay - fine - Math.round(((100 - blacha) * 12) / 10) * 10);
}

const clock = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

// The people of the open ground (life.js) live in a small pool, so the places that wake are chosen: those within `wake`
// metres and beyond `min` (not in the player's face), the nearest first, `max` at a time
function wakeOrder(spots, x, z, { wake, min, max }) {
  return spots.map((s) => [Math.hypot(s.x - x, s.z - z), s]).filter(([d, s]) => d < wake && d > min && !s.on && !s.dead).sort((a, b) => a[0] - b[0]).slice(0, max);
}
// Which woken place makes room for a nearer one (at distance `d`): the farthest, if it is `gap` m farther; else null
function makeRoom(active, x, z, d, gap) {
  let far = null, fd = -1;
  for (const s of active) { const e = Math.hypot(s.x - x, s.z - z); if (e > fd) { fd = e; far = s; } }
  return far && fd > d + gap ? far : null;
}

export { clamp, knockDamage, CRIMES, Heat, hitChance, JOB, JOB2, payFor, payForCar, kept, clock, COOL_AFTER, wakeOrder, makeRoom };
