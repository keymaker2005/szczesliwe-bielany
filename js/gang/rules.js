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

// The pay: a hundred off per started minute late, the rest for the car's state
function payFor({ late = 0, blacha = 100 }) {
  const fine = Math.ceil(Math.max(0, late) / 60) * 100;
  return Math.max(0, JOB.pay - fine - Math.round((100 - blacha) * 2 / 10) * 10);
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

export { clamp, knockDamage, CRIMES, Heat, hitChance, JOB, payFor, clock, COOL_AFTER, wakeOrder, makeRoom };
