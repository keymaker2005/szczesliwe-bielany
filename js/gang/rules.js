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

// A car with somebody in the boot, at night: from the blocks by Wólczyńska in Chomiczówka to where Wygon ends in the trees
// of Las Młociński. Nothing to shoot; every knock is heard from behind
const JOB3 = {
  id: 'bagaznik', limit: 370,
  start: { x: -2040.6, z: 70.9, heading: 2.522, foot: { x: -2036.4, z: 69.6, heading: 2.522 } },
  car: { x: -2022, z: 44.8, heading: 2.522, paint: 0x3c4146, plate: 'WX 2026', keys: true },
  drop: { x: -747, z: -2938, r: 11 },
  men: [{ x: -737.5, z: -2943.5 }, { x: -739.5, z: -2949 }], // who waits there, and their car
  theirs: { x: -730.5, z: -2949.5, heading: -0.97 },
  posts: [{ x: -1547.1, z: -641.3, heading: -0.644 }, { x: -1180.9, z: -1701.7, heading: -0.635 }], // patrols standing at the kerb, facing you
  pay: 1200, bruise: 40,
  wear: 0.6, ram: 0.6,
  heat: 54, copTop: 25.5, hold: 4.2,
};

// How loud the boot is, 0-100. A knock wakes him, and so does lying there quietly for long (fit: s); a slide and speeding keep him awake, a quiet drive lets him tire; the
// radio drowns him for a few seconds and then has to wait. LOUD for long enough and somebody in a window calls the police
const TRUNK = { loud: 55, heard: 7, fall: 4.2, fit: 24, radio: 7.5, wait: 17, slide: 4.5, fast: 23 };
class Trunk {
  constructor() { this.reset(); }
  reset() { this.noise = 0; this.bruises = 0; this.radio = 0; this.wait = 0; this.heard = 0; this.calm = 0; }
  knock(speed) {
    if (speed < 2.5) return 0;
    const p = clamp(9 + (speed - 2.5) * 4, 9, 46);
    this.noise = Math.min(100, this.noise + p);
    if (speed >= 4) this.bruises++; // less only wakes him
    this.calm = 0;
    return p;
  }
  play() { if (this.wait > 0) return false; this.radio = TRUNK.radio; this.wait = TRUNK.wait; return true; }
  // audible outside the car
  get loud() { return this.noise >= TRUNK.loud && this.radio <= 0; }
  // true once somebody has heard enough
  update(dt, { slip = 0, speed = 0 } = {}) {
    this.radio = Math.max(0, this.radio - dt);
    this.wait = Math.max(0, this.wait - dt);
    if ((this.calm += dt) > TRUNK.fit) { this.calm = -Math.random() * 14; this.noise = Math.min(100, this.noise + 30 + Math.random() * 16); }
    const rough = (slip > TRUNK.slide ? 13 : 0) + (speed > TRUNK.fast ? 4 : 0);
    this.noise = clamp(this.noise + (rough || -TRUNK.fall * (this.radio > 0 ? 2 : 1)) * dt, 0, 100);
    this.heard = this.loud ? this.heard + dt : Math.max(0, this.heard - dt * 0.6);
    if (this.heard < TRUNK.heard) return false;
    this.heard = 0;
    return true;
  }
}
// What makes a patrol at the kerb look up: d m from it, in its sight
const suspects = ({ d, speed, loud, knocked = false }) => d < 42 && (speed > 17.5 || loud || knocked);

// Home from Słodowiec to Piaski in the fog of the morning, with somebody behind who must not learn where home is
const JOB4 = {
  id: 'ogon', limit: 290,
  start: { x: 782.8, z: 781.7, heading: -0.189 },
  drop: { x: -365.3, z: 1438.9, r: 11 }, // the block in Piaski
  near: 150, // m from home: not with them
  yard: 40, // m: from here they see which staircase
  first: 0.2, second: 0.5, // shares of the way: the first car behind, the second one waiting ahead
  soon: 34, // s: then he turns up wherever you are, the narrow lanes of the start behind you
  hide: 38, // s before they stop hiding
  pay: 900,
  heat: 54, copTop: 26.5, tailTop: 24, hold: 3.8, // one patrol at most: there are others after you already
};

// How sure they are of you, 0-100: up while one of them sees you, down while none does, sooner for a car that stands
// still somewhere. Right beside you they do not forget, seen or not. At nought they have lost you, and drive about `calm`
// seconds before they could know you again
const TRAIL = { rise: 40, fall: 12, still: 6, known: 14, met: 80, close: 22, beside: 12, calm: 6 };
class Trail {
  constructor() { this.on = false; this.met = false; this.value = 0; this.lost = 0; }
  begin(value = 55) { this.on = true; this.met = false; this.value = Math.max(this.value, value); }
  // another car while nobody looked: they are after the old one
  swap() { if (this.on) this.value = Math.min(this.value, TRAIL.known); }
  // true at the moment they lose you
  update(dt, { seen = false, still = false, close = false } = {}) {
    if (!this.on) return false;
    if (seen && !this.met) { this.met = true; this.value = Math.max(this.value, TRAIL.met); }
    if (!this.met) return false; // still on their way: nobody is lost before he has turned up
    if (close && !seen) return false;
    this.value = clamp(this.value + (seen ? TRAIL.rise : -(TRAIL.fall + (still ? TRAIL.still : 0))) * dt, 0, 100);
    if (this.value > 0) return false;
    this.on = false; this.lost++;
    return true;
  }
}

// The pay: a hundred off per started minute late, the rest for the car's state
function payFor({ late = 0, blacha = 100 }) {
  const fine = Math.ceil(Math.max(0, late) / 60) * 100;
  return Math.max(0, JOB.pay - fine - Math.round((100 - blacha) * 2 / 10) * 10);
}

// Where the jobs put things of their own: nobody parks, plants or leaves anything there (dressing.js, places.js)
const KEPT = [[JOB2.car.x, JOB2.car.z, 7], [JOB2.start.x, JOB2.start.z, 7], [JOB2.start.foot.x, JOB2.start.foot.z, 3], [JOB2.owner.x, JOB2.owner.z, 2.5], [JOB2.garage.x, JOB2.garage.z, 11], [JOB2.garage.x + 6, JOB2.garage.z + 5, 6],
  [JOB3.car.x, JOB3.car.z, 6], [JOB3.start.x, JOB3.start.z, 6], [JOB3.drop.x, JOB3.drop.z, 13], [JOB3.theirs.x, JOB3.theirs.z, 6], ...JOB3.posts.map((p) => [p.x, p.z, 6]),
  [JOB4.start.x, JOB4.start.z, 6], [JOB4.drop.x, JOB4.drop.z, 8]];
const kept = (x, z) => KEPT.some(([kx, kz, r]) => Math.abs(x - kx) < r && Math.abs(z - kz) < r);

// For the car of the second job: twelve for every hundredth of it that is gone
function payForCar({ late = 0, blacha = 100 }) {
  const fine = Math.ceil(Math.max(0, late) / 60) * 100;
  return Math.max(0, JOB2.pay - fine - Math.round(((100 - blacha) * 12) / 10) * 10);
}

// For whoever is in the boot: forty for every bruise
function payForTrunk({ late = 0, bruises = 0 }) {
  return Math.max(200, JOB3.pay - Math.ceil(Math.max(0, late) / 60) * 100 - bruises * JOB3.bruise);
}

// For getting home alone
function payForHome({ late = 0, blacha = 100 }) {
  return Math.max(0, JOB4.pay - Math.ceil(Math.max(0, late) / 60) * 100 - Math.round((100 - blacha) * 2 / 10) * 10);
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

export { clamp, knockDamage, CRIMES, Heat, hitChance, JOB, JOB2, JOB3, JOB4, TRUNK, Trunk, TRAIL, Trail, suspects, payFor, payForCar, payForTrunk, payForHome, kept, clock, COOL_AFTER, wakeOrder, makeRoom };
