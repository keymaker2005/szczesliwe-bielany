// The third job, "Bagażnik": the boot (rules.js Trunk), the two parts of the city (worlds.js) and the job itself, without a picture
import test from 'node:test';
import assert from 'node:assert/strict';
import { JOBS } from '../js/gang/jobs.js';
import { Debt } from '../js/gang/debt.js';
import { JOB3, TRUNK, Trunk, suspects, payForTrunk, kept, Heat } from '../js/gang/rules.js';
import { WORLDS, worldOf, readHash, jobFrom, hashFor } from '../js/gang/worlds.js';
import { GEO } from '../js/bielany-geodata.js';
import { closeStreets } from '../js/world-cut.js';
import { buildingAt, blockAt, nearestRoads } from '../js/city-config.js';

const links = GEO.roadGraph.links.length;
closeStreets(GEO, WORLDS[1].closed);
const { findRoute } = await import('../js/gps-route.js'); // it reads the streets when it is loaded

test('every job belongs to one part of the city, and that part holds its whole way', () => {
  JOBS.forEach((j, n) => {
    assert.equal(WORLDS.filter((w) => w.jobs.includes(n)).length, 1, j.id);
    const w = worldOf(n), xs = w.at.map((p) => p.x), zs = w.at.map((p) => p.z), m = Math.min(...w.margin);
    const q = findRoute(j.start.x, j.start.z, j.goal.x, j.goal.z, { against: 3 }).pts;
    for (let i = 0; i < q.length; i += 2) assert.ok(q[i] > Math.min(...xs) - m && q[i] < Math.max(...xs) + m && q[i + 1] > Math.min(...zs) - m && q[i + 1] < Math.max(...zs) + m, `${j.id} at ${q[i]}, ${q[i + 1]}`);
  });
});

test('the street under Pułkowa is closed, that one only, and the way goes over it at the lights', () => {
  assert.equal(GEO.roadGraph.links.length, links - 1);
  const q = findRoute(JOB3.car.x, JOB3.car.z, JOB3.drop.x, JOB3.drop.z, { against: 3 }).pts;
  for (let i = 0; i < q.length; i += 2) assert.ok(Math.hypot(q[i] + 660, q[i + 1] + 2217) > 100);
});

test('the address: which job to load, the light form kept, the debt carried over once', () => {
  assert.equal(jobFrom('', null), 0); assert.equal(jobFrom('#lekko', null), 0); assert.equal(jobFrom('', '{"next":2}'), 2); assert.equal(jobFrom('', '{"next":3}'), 3); assert.equal(jobFrom('', '{"next":4}'), 3);
  assert.equal(jobFrom('#zl=2', '{"next":2}'), 1); assert.equal(jobFrom('#zl=9', '{broken'), 0); assert.equal(jobFrom('#zl=1.5'), 0);
  const d = new Debt(null, 3); d.won(0, 800); d.failed(); d.won(1, 700);
  const h = `#${hashFor(2, { debt: d.pack(), saver: true })}`;
  assert.ok(readHash(h).has('lekko')); assert.equal(jobFrom(h), 2);
  const e = new Debt({ getItem: () => '{"owed":4000,"next":0,"lost":0}', setItem() {} }, 3, readHash(h).get('dlug'));
  assert.deepEqual([e.owed, e.next, e.lost], [2600, 2, 1]);
  assert.equal(new Debt(null, 3, 'x.y.z').owed, 4000); assert.equal(new Debt(null, 3, '-5.1.0').owed, 4000);
});

test('the boot: knocks wake him, a quiet drive lets him tire, the radio drowns him for a while', () => {
  const t = new Trunk();
  assert.equal(t.knock(2), 0); assert.equal(t.bruises, 0); // a parking bump
  t.knock(4); assert.ok(t.noise > 10 && !t.loud); t.knock(14); t.knock(14); assert.ok(t.loud); assert.equal(t.bruises, 3);
  assert.equal(t.play(), true); assert.equal(t.loud, false); assert.equal(t.play(), false, 'not again at once');
  for (let i = 0; i < 80; i++) t.update(0.1); assert.equal(t.radio, 0); assert.equal(t.play(), false);
  for (let i = 0; i < 120; i++) t.update(0.1); assert.equal(t.noise, 0); assert.equal(t.play(), true);
  const s = new Trunk(); for (let i = 0; i < 30; i++) s.update(0.1, { slip: 6 }); assert.ok(s.noise > 25, 'a slide');
});

test('loud for long enough and somebody calls; with the radio on nobody hears', () => {
  const loud = (radio) => { const t = new Trunk(); let heard = 0; for (let i = 0; i < 100; i++) { t.noise = 90; if (radio) t.radio = 1; if (t.update(0.1)) heard++; } return heard; };
  assert.equal(loud(false), 1); assert.equal(loud(true), 0);
});

test('a patrol at the kerb minds speed and noise, not a car going by', () => {
  assert.equal(suspects({ d: 20, speed: 14, loud: false }), false); // the traffic's pace
  assert.equal(suspects({ d: 20, speed: 22, loud: false }), true); assert.equal(suspects({ d: 20, speed: 10, loud: true }), true);
  assert.equal(suspects({ d: 60, speed: 30, loud: true }), false); assert.equal(suspects({ d: 20, speed: 5, loud: false, knocked: true }), true);
});

test('its places are on open ground by a street, off the roadway, and nobody else is put there', () => {
  for (const p of [JOB3.car, JOB3.start, JOB3.start.foot, ...JOB3.posts, JOB3.theirs, ...JOB3.men]) {
    assert.equal(buildingAt(p.x, p.z), null); assert.ok(blockAt(p.x, p.z)); assert.ok(kept(p.x, p.z), `${p.x}`);
    assert.ok(nearestRoads(p.x, p.z, 20).every((q) => q.dist > q.road.w / 2), `on the roadway: ${p.x}, ${p.z}`);
  }
  const way = findRoute(JOB3.car.x, JOB3.car.z, JOB3.drop.x, JOB3.drop.z, { against: 3 }).length;
  assert.ok(way > 3500 && way < 4500); assert.ok(way / JOB3.limit < 12.5, 'in time at 45 km/h');
  assert.equal(payForTrunk({}), 1200); assert.equal(payForTrunk({ bruises: 5, late: 10 }), 900); assert.equal(payForTrunk({ bruises: 99 }), 200);
});

function world() {
  const g = {
    job: JOBS[2], stage: 'getin', said: new Set(), left0: JOB3.limit, lines: [], ended: '', wayAll: 4000, way: { length: 4000 }, heat: new Heat(JOB3.heat), played: 100, lastKnock: -9,
    me: { position: { x: JOB3.car.x + 3, z: JOB3.car.z }, speed: 0 }, inCar: false, inPrize: false, prizeBlacha: 100, car: { speed: 0, slip: 0 }, woken: 0, alarms: 0, radioOff: 0,
    patrols: { seen: false, posts: [], stand: (p) => g.patrols.posts.push({ i: g.patrols.posts.length, position: p, seen: true, past: false }), wake: (p) => { g.woken++; g.patrols.posts.splice(g.patrols.posts.indexOf(p), 1); } },
    voices: { say: (k) => { g.lines.push(k); return true; }, any: (k) => { g.lines.push(k[0]); return true; }, length: () => 1 }, sounds: { radio: () => { g.radioOff++; } }, log() {}, setPrize() {}, meet() {}, thump() {}, letOut() { g.out = true; },
    once(k, f) { if (!g.said.has(k)) { g.said.add(k); f(); } }, prizeAt: () => ({ x: JOB3.car.x, y: 0, z: JOB3.car.z }), alarm() { g.alarms++; g.heat.raise(46); },
    setOff() { g.stage = 'drive'; }, shake(l) { g.stage = 'shake'; g.lines.push(l); }, fail(h, l, why) { g.ended = why; g.stage = 'over'; }, win() { g.ended = 'won'; g.stage = 'over'; },
  };
  g.job.reset(g);
  g.go = () => { g.inCar = g.inPrize = true; g.job.took(g, true); };
  g.run = (s, dt = 0.1) => { for (let t = 0; t < s && !g.ended; t += dt) { g.played += dt; if (g.stage === 'drive') g.left0 -= dt; g.job.story(g, dt); } };
  return g;
}

test('past the patrol: quietly nothing happens, at 80 km/h or with a banging boot it wakes', () => {
  const past = (speed, noise) => {
    const g = world(); g.go(); g.trunk.noise = noise; g.me.speed = g.car.speed = speed;
    const p = JOB3.posts[0]; g.me.position = { x: p.x + 5, z: p.z + 8 }; g.run(2);
    g.me.position = { x: p.x + 80, z: p.z }; g.run(0.3);
    return g;
  };
  const quiet = past(13, 0); assert.equal(quiet.woken, 0); assert.equal(quiet.alarms, 0); assert.ok(quiet.lines.includes('n_patrol')); assert.ok(quiet.lines.includes('n_minal'));
  assert.equal(past(22, 0).woken, 1); assert.equal(past(13, 95).woken, 1);
});

test('to the end: the wood only without the police, the lid only once, then the pay', () => {
  const g = world(); g.job.took(g, false); assert.deepEqual(g.lines, ['n_nie_to']);
  g.go(); assert.equal(g.stage, 'drive'); assert.ok(g.trunk.noise > 20);
  g.job.knock(g, 9); g.job.knock(g, 9); assert.equal(g.trunk.bruises, 2);
  g.me.position = { x: JOB3.drop.x + 3, z: JOB3.drop.z }; g.heat.raise(46); g.run(0.3); assert.equal(g.stage, 'shake'); assert.equal(g.job.task(g).text, 'Zgub pały');
  g.heat.reset(); g.run(0.3); assert.equal(g.stage, 'open'); assert.ok(g.lines.includes('n_otworz')); assert.match(g.job.task(g).text, /Wysiądź/);
  g.inCar = g.inPrize = false; assert.equal(g.job.task(g).text, 'Otwórz bagażnik'); g.job.open(g); g.job.open(g); assert.ok(g.out); g.run(6);
  assert.equal(g.ended, 'won'); assert.equal(g.job.pay(g), 1120); assert.equal(g.job.won(g), 'n_wygrana');
});

test('a wreck and the clock end it', () => {
  const a = world(); a.go(); a.prizeBlacha = 0; a.run(0.2); assert.equal(a.ended, 'wrak');
  const b = world(); b.go(); b.left0 = -89.5; b.run(2); assert.equal(b.ended, 'czas');
});
