// The jobs (js/gang/jobs.js) and the debt (js/gang/debt.js), played without a picture: a stand-in for the world
import test from 'node:test';
import assert from 'node:assert/strict';
import { JOBS } from '../js/gang/jobs.js';
import { LINES } from '../js/gang/voices.js';
import { Debt, START, FINE, zl } from '../js/gang/debt.js';
import { JOB2, payForCar, kept, Heat } from '../js/gang/rules.js';
import { findRoute } from '../js/gps-route.js';
import { buildingAt, blockAt, nearestRoads } from '../js/city-config.js';

const box = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m }; };

test('the debt: paid off by jobs done, put up by jobs lost, and remembered', () => {
  const s = box(), d = new Debt(s, 2);
  assert.equal(d.owed, START); assert.equal(d.begun, false);
  assert.deepEqual(d.won(0, 800), { was: 4000, now: 3200 }); assert.equal(d.next, 1);
  assert.deepEqual(d.failed(), { was: 3200, now: 3200 + FINE });
  const again = new Debt(s, 2); assert.equal(again.owed, 3300); assert.equal(again.next, 1); assert.equal(again.begun, true);
  again.won(0, 500); assert.equal(again.next, 1); // an old job pays, but does not move the story on
  again.won(1, 99999); assert.equal(again.owed, 0); assert.equal(again.next, 2);
  assert.equal(new Debt(s, 2).next, 2); assert.equal(zl(3200), '3 200 zł'); assert.equal(zl(800), '800 zł');
  s.setItem('bielany2-dlug', '{broken'); assert.equal(new Debt(s, 2).owed, START);
  assert.equal(new Debt({ getItem() { throw new Error('no'); }, setItem() { throw new Error('no'); } }, 2).failed().now, START + FINE);
});

test('every job has its cards, its lines and a way from its start to its end', () => {
  for (const j of JOBS) {
    assert.ok(j.name && j.limit > 60 && j.heat > 40, j.id);
    for (const k of j.cards) assert.ok(LINES[k], k);
    assert.ok(findRoute(j.start.x, j.start.z, j.goal.x, j.goal.z)?.length > 400, j.id);
  }
});

test('somebody else\'s car: its place, the owner\'s and the garage are on open ground by a street, and nobody else is put there', () => {
  for (const p of [JOB2.car, JOB2.start, JOB2.start.foot, JOB2.owner, JOB2.garage]) {
    assert.equal(buildingAt(p.x, p.z), null); assert.ok(blockAt(p.x, p.z)); assert.ok(kept(p.x, p.z)); assert.ok(nearestRoads(p.x, p.z, 20).length);
  }
  assert.equal(kept(0, 0), false);
  const way = findRoute(JOB2.car.x, JOB2.car.z, JOB2.garage.x, JOB2.garage.z).length;
  assert.ok(way > 1300 && way < 1900); assert.ok(way / JOB2.limit < 10, 'in time at 36 km/h');
  assert.equal(payForCar({}), 1000); assert.equal(payForCar({ blacha: 80 }), 760); assert.equal(payForCar({ blacha: 100, late: 61 }), 800);
});

// the world of the second job, as far as the job looks at it
function world() {
  const g = {
    job: JOBS[1], stage: 'getin', said: new Set(), left0: JOB2.limit, lines: [], ended: '', wayAll: 1500, way: { length: 1500 }, heat: new Heat(JOB2.heat), wokenAt: 0, calledAt: 0,
    me: { position: { x: JOB2.car.x + 3, z: JOB2.car.z } }, inCar: false, inPrize: false, prizeBlacha: 100, prizeWas: 100, car: { speed: 0, position: { x: 0, y: 0, z: 0 } }, patrols: { seen: false }, touch: { available: true },
    people: { add: (k, x, z) => ({ active: true, kind: k, x, z }) }, voices: { say: (k) => { g.lines.push(k); return true; } }, log() {}, spawned: 0,
    once(k, f) { if (!g.said.has(k)) { g.said.add(k); f(); } }, prizeAt: () => ({ x: JOB2.car.x, y: 0, z: JOB2.car.z }), shoutOwner: (k) => g.lines.push(k), spawnPatrol: () => { g.spawned++; },
    setOff(l) { g.stage = 'drive'; if (l) g.lines.push(l); }, shake(l) { g.stage = 'shake'; g.lines.push(l); }, fail(h, l, why) { g.ended = why; g.stage = 'over'; }, win() { g.ended = 'won'; g.stage = 'over'; },
  };
  g.run = (s, dt = 0.1) => { for (let t = 0; t < s && !g.ended; t += dt) { if (g.stage === 'drive') g.left0 -= dt; g.job.story(g, dt); } };
  return g;
}

test('the wrong car is not the job; the right one wakes its owner, who calls the police', () => {
  const g = world();
  g.job.took(g, false); assert.equal(g.stage, 'getin'); assert.deepEqual(g.lines, ['c_nie_to']);
  assert.match(g.job.task(g).text, /bordowe/);
  g.inCar = g.inPrize = true; g.job.took(g, true); assert.equal(g.stage, 'drive');
  g.run(19);
  for (const k of ['c_mam', 'w_moje', 'w_znam', 'w_dzwonie', 'c_obudzil']) assert.equal(g.lines.filter((l) => l === k).length, 1, k);
  assert.equal(g.heat.wanted, 1); assert.equal(g.spawned, 1); assert.equal(g.owner.kind, 'owner');
});

test('a scratch is heard, a wreck is the end of it', () => {
  const g = world(); g.inCar = g.inPrize = true; g.job.took(g, true); g.run(1);
  g.prizeBlacha = 90; g.run(0.2); assert.ok(g.lines.includes('c_rysa1'));
  g.prizeBlacha = 75; g.run(0.2); assert.ok(g.lines.includes('c_rysa2'));
  g.prizeBlacha = JOB2.scrap + 8; g.run(0.2); assert.ok(g.lines.includes('c_rysa3')); assert.equal(g.ended, '');
  g.prizeBlacha = JOB2.scrap - 1; g.run(0.2); assert.equal(g.ended, 'zlom');
});

test('the garage opens only to that car, alone and slow', () => {
  const g = world(); g.inCar = g.inPrize = true; g.job.took(g, true); g.run(19);
  g.me.position = { x: JOB2.garage.x + 4, z: JOB2.garage.z + 3 };
  g.run(0.3); assert.equal(g.stage, 'shake'); assert.ok(g.lines.includes('c_bez_pal')); assert.equal(g.job.task(g).text, 'Zgub pały');
  g.heat.value = 0; g.car.speed = 9; g.run(0.5); assert.equal(g.ended, ''); assert.ok(g.lines.includes('c_czysto'));
  g.inPrize = false; g.car.speed = 0; g.run(0.5); assert.equal(g.ended, ''); assert.match(g.job.task(g).text, /bordowe/);
  g.inPrize = true; g.run(0.3); assert.equal(g.ended, 'won');
  assert.equal(g.job.won(g), 'c_wygrana'); assert.equal(g.job.pay(g), 1000);
});

test('too late is too late', () => { const g = world(); g.inCar = g.inPrize = true; g.job.took(g, true); g.left0 = -89.5; g.run(2); assert.equal(g.ended, 'czas'); });

test('a debt that moved can be put back, also when the last job was done first', () => {
  const d = new Debt(null, 2); assert.equal(d.begun, false);
  d.won(1, 1000); assert.equal(d.next, 0); assert.equal(d.owed, 3000); assert.equal(d.begun, true);
  d.clear(); assert.equal(d.begun, false);
});
