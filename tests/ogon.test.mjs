// The fourth job, "Ogon": what they know of you (rules.js Trail) and the way home, without a picture
import test from 'node:test';
import assert from 'node:assert/strict';
import { JOBS } from '../js/gang/jobs.js';
import { WORLDS, worldOf, hashFor, jobFrom } from '../js/gang/worlds.js';
import { JOB4, Trail, payForHome, kept, Heat } from '../js/gang/rules.js';
import { findRoute } from '../js/gps-route.js';
import { buildingAt, blockAt, nearestRoads } from '../js/city-config.js';

test('every part of the city has a light, a word to wait with and jobs of its own', () => {
  assert.deepEqual(WORLDS.flatMap((w) => w.jobs).sort(), JOBS.map((_, i) => i));
  for (const w of WORLDS) assert.ok(w.look && w.margin.length === 3 && w.margin[0] < w.margin[2]);
  assert.equal(worldOf(3).id, 'poranek'); assert.equal(jobFrom(`#${hashFor(3)}`), 3);
});

test('the trail: up in their sight, down out of it, lost once at nought', () => {
  const t = new Trail(); assert.equal(t.update(1, { seen: true }), false); assert.equal(t.value, 0, 'nobody there yet');
  t.begin(); for (let i = 0; i < 20; i++) t.update(0.1, { seen: true }); assert.equal(t.value, 100);
  let lost = 0, s = 0; while (t.on && s < 60) { if (t.update(0.1)) lost++; s += 0.1; }
  assert.equal(lost, 1); assert.ok(s > 7 && s < 10, `${s} s out of sight`); assert.equal(t.update(0.1), false); assert.equal(t.lost, 1);
});

test('nobody is lost before he has turned up', () => {
  const t = new Trail(); t.begin(); for (let i = 0; i < 400; i++) assert.equal(t.update(0.1), false);
  assert.equal(t.on, true); assert.equal(t.lost, 0); t.update(0.1, { seen: true }); let lost = 0; for (let i = 0; i < 200; i++) if (t.update(0.1)) lost++; assert.equal(lost, 1);
  t.begin(); assert.equal(t.update(5), false, 'the next one has to turn up too');
});

test('right beside you they do not forget; a glance is enough to be known', () => {
  const t = new Trail(); t.begin(); t.update(0.1, { seen: true }); assert.ok(t.value > 80);
  for (let i = 0; i < 300; i++) assert.equal(t.update(0.1, { still: true, close: true }), false);
  assert.equal(t.on, true); let lost = 0; for (let i = 0; i < 100; i++) if (t.update(0.1)) lost++; assert.equal(lost, 1);
});

test('standing still in a yard shortens it, another car nearly ends it', () => {
  const time = (o, swap) => { const t = new Trail(); t.begin(100); t.update(0.1, { seen: true }); if (swap) t.swap(); let s = 0; while (t.on) { t.update(0.1, o); s += 0.1; } return s; };
  assert.ok(time({ still: true }) < time({}) * 0.75); assert.ok(time({}, true) < 2);
  const t = new Trail(); t.swap(); assert.equal(t.value, 0);
});

test('home and the start are by a street, off the roadway, with a way between', () => {
  assert.ok(blockAt(JOB4.start.x, JOB4.start.z) && kept(JOB4.start.x, JOB4.start.z) && kept(JOB4.drop.x, JOB4.drop.z));
  for (const p of [JOB4.start, JOB4.drop]) { assert.equal(buildingAt(p.x, p.z), null); assert.ok(nearestRoads(p.x, p.z, 20).every((q) => q.dist > q.road.w / 2)); }
  const way = findRoute(JOB4.start.x, JOB4.start.z, JOB4.drop.x, JOB4.drop.z, { against: 3 }).length;
  assert.ok(way > 1600 && way < 2600, `${way}`); assert.ok(way / JOB4.limit < 9, 'time to lose them on the way');
  assert.equal(payForHome({}), 900); assert.equal(payForHome({ blacha: 50, late: 1 }), 700);
});

function world() {
  const g = {
    job: JOBS[3], stage: 'getin', said: new Set(), left0: JOB4.limit, lines: [], ended: '', wayAll: 2000, way: { length: 2000 }, heat: new Heat(JOB4.heat), shots: 0, blacha: 100, body: 'a',
    me: { position: { x: JOB4.start.x, z: JOB4.start.z }, speed: 12 }, inCar: true, car: { position: { x: 0, y: 0, z: 0 } }, touch: { available: true }, banners: [],
    tails: { seen: false, open: false, wanted: 0, hunting: [], spawn(p, o) { this.hunting.push(o.ahead); return {}; } }, probe: () => ({}), markers: { event: (k, o) => g.banners.push(o.key) },
    voices: { say: (k) => { g.lines.push(k); return true; } }, log() {}, once(k, f) { if (!g.said.has(k)) { g.said.add(k); f(); } },
    setOff(l) { g.stage = 'drive'; g.lines.push(l); }, fail(h, l, why) { g.ended = why; g.stage = 'over'; }, win() { g.ended = 'won'; g.stage = 'over'; },
  };
  g.job.reset(g); g.job.took(g);
  g.run = (s, dt = 0.1) => { for (let t = 0; t < s && !g.ended; t += dt) { g.left0 -= dt; g.job.story(g, dt); } };
  return g;
}
const at = (g, d) => { g.me.position = { x: JOB4.drop.x + d, z: JOB4.drop.z }; };

test('one comes from behind, is lost, a second waits ahead; then home', () => {
  const g = world(); g.run(JOB4.soon + 1); assert.equal(g.trail.on, true); assert.deepEqual(g.tails.hunting, [false]); assert.ok(g.lines.includes('d_ogon'));
  g.tails.seen = true; g.run(3); assert.ok(g.lines.includes('d_skrec')); assert.equal(g.tails.open, false);
  g.run(JOB4.hide); assert.equal(g.tails.open, true, 'they stop hiding'); assert.ok(g.lines.includes('d_atak'));
  g.tails.seen = false; g.run(13); assert.equal(g.trail.on, false); assert.ok(g.lines.includes('d_zgubiony'));
  g.tails.hunting.length = 0; g.way.length = 900; g.run(1.5); assert.deepEqual(g.tails.hunting, [true]); assert.ok(g.lines.includes('d_drugi'));
  g.tails.hunting.length = 2; g.tails.seen = true; g.run(0.2); g.tails.seen = false; g.run(14); assert.equal(g.trail.on, false); assert.ok(g.lines.includes('d_czysto'));
  at(g, 5); g.me.speed = 0; g.run(0.3); assert.equal(g.ended, 'won'); assert.equal(g.job.won(g), 'd_wygrana'); assert.equal(g.trail.lost, 2);
});

test('just lost, they need a moment before they could know you again', () => {
  const g = world(); g.run(JOB4.soon + 1); g.tails.seen = true; g.run(0.3); g.tails.seen = false; while (g.trail.on) g.run(0.1);
  g.tails.seen = true; g.run(4); assert.equal(g.trail.on, false); g.run(3); assert.equal(g.trail.on, true, 'drove into them again');
});

test('home with them in sight gives the address away; hidden there it is only waiting', () => {
  const g = world(); g.run(JOB4.soon + 1); g.tails.seen = true; at(g, 100); g.run(0.3); assert.ok(g.lines.includes('d_nie_tu')); assert.deepEqual(g.banners.slice(0, 1), ['home']); assert.match(g.job.task(g).text, /Nie tu/); assert.equal(g.ended, '');
  at(g, 30); g.run(0.2); assert.equal(g.ended, 'dom');
  const h = world(); h.run(JOB4.soon + 1); h.tails.seen = true; h.run(0.2); h.tails.seen = false; at(h, 5); h.me.speed = 0; h.run(1); assert.equal(h.ended, ''); assert.ok(h.lines.includes('d_schowaj')); h.run(14); assert.equal(h.ended, 'won');
});

test('another car while they are not looking; in their sight it is no use', () => {
  const g = world(); g.run(JOB4.soon + 1); g.trail.value = 90; g.tails.seen = true; g.body = 'b'; g.job.took(g); assert.equal(g.trail.value, 90);
  g.tails.seen = false; g.job.took(g); assert.equal(g.trail.value, 90, 'the same car again'); g.body = 'c'; g.job.took(g); assert.ok(g.trail.value < 20); assert.ok(g.lines.includes('d_nowe'));
});

test('shooting brings them on; the police at the door and the clock end or hold it', () => {
  const g = world(); g.run(JOB4.soon + 1); g.tails.seen = true; g.shots = 1; g.run(0.2); assert.equal(g.tails.open, true); assert.ok(g.lines.includes('d_strzal')); assert.equal(g.job.won(g), 'd_wygrana_glosno');
  const p = world(); p.wave = 2; at(p, 5); p.me.speed = 0; p.heat.raise(46); p.run(1); assert.equal(p.ended, ''); assert.ok(p.lines.includes('d_paly')); p.heat.reset(); p.run(0.2); assert.equal(p.ended, 'won');
  const c = world(); c.left0 = -89.5; c.run(2); assert.equal(c.ended, 'czas');
});
