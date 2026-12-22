// Szczęśliwe Bielany 2.0 (js/gang/): the rules, the drive and the lines of sight, without graphics
import test from 'node:test';
import assert from 'node:assert/strict';
import { knockDamage, Heat, hitChance, payFor, clock, JOB, COOL_AFTER } from '../js/gang/rules.js';
import { drive, TUNE } from '../js/gang/drive.js';
import { crosses } from '../js/gang/sight.js';
import { GANG, LOW, pixelRatio } from '../js/quality.js';
import { findRoute } from '../js/gps-route.js';

const car = (o = {}) => ({ position: { x: 0, z: 0 }, heading: 0, speed: 0, vx: 0, vz: 0, steerAngle: 0, yawRate: 0, angularVel: 0, ...o });
const run = (c, input, s, dt = 1 / 60) => { for (let t = 0; t < s; t += dt) drive(c, input, dt); return c; };

test('outside a browser it is the game of 1.1 at full resolution', () => {
  assert.equal(GANG, false); assert.equal(LOW, false); assert.equal(pixelRatio(800, 600), 1);
});

test('a parking bump costs nothing, a wall at 100 km/h about a third of the car, never all of it', () => {
  assert.equal(knockDamage(2), 0);
  assert.ok(knockDamage(8) < 10);
  assert.ok(knockDamage(27.8) > 25 && knockDamage(27.8) <= 42);
  assert.ok(knockDamage(80) <= 42);
  for (let v = 3; v < 40; v++) assert.ok(knockDamage(v + 1) >= knockDamage(v));
});

test('the police want you more for what they see, and forget only out of sight', () => {
  const a = new Heat(), b = new Heat();
  a.add('steal'); b.add('steal', true);
  assert.ok(b.value > a.value);
  b.raise(60);
  assert.equal(b.wanted, 2); // 55 and up
  for (let i = 0; i < 100; i++) b.update(0.2, true);
  assert.equal(b.value, 60);
  b.update(COOL_AFTER - 0.1, false); assert.equal(b.value, 60);
  for (let i = 0; i < 80; i++) b.update(0.2, false);
  assert.equal(b.value, 0); assert.equal(b.wanted, 0);
});

test('a job can keep the police down to two patrols, and losing them is quicker when told to', () => {
  const a = new Heat(JOB.heat), b = new Heat(JOB.heat);
  for (let i = 0; i < 30; i++) { a.add('copDown', true); b.add('copDown', true); }
  assert.equal(a.value, JOB.heat); assert.equal(a.wanted, 2);
  for (let i = 0; i < 40; i++) { a.update(0.2, false, true); b.update(0.2, false); }
  assert.ok(a.value < b.value - 20);
});

test('the car reaches its top speed and no more, and reverses', () => {
  const c = run(car(), { throttle: 1 }, 20);
  assert.ok(c.speed > 24 && c.speed <= TUNE.top, String(c.speed));
  assert.ok(Math.abs(c.position.x) < 1e-6 && c.position.z > 300);
  assert.ok(run(car(), { throttle: -1 }, 4).speed < -5);
});

test('the stick keeps to the pace it is given; off the gas the car comes back to it by itself, not at once', () => {
  const c = car(); run(c, { throttle: 1, limit: 14.5 }, 12);
  assert.ok(Math.abs(c.speed - 14.5) < 0.3, String(c.speed));
  run(c, { throttle: 1, limit: 99 }, 12); const fast = c.speed; assert.ok(fast > 24);
  run(c, { throttle: 1, limit: 14.5 }, 1); assert.ok(c.speed > 18 && c.speed < fast - 2);
  run(c, { throttle: 1, limit: 14.5 }, 8); assert.ok(Math.abs(c.speed - 14.5) < 0.3);
});

test('the handbrake lets the tail out, the tyres bring it back', () => {
  const plain = run(car({ speed: 20 }), { throttle: 0.6, steer: 1 }, 0.7), slide = run(car({ speed: 20 }), { throttle: 0.6, steer: 1, hand: true }, 0.7);
  assert.ok(slide.slip > plain.slip * 1.8, `${slide.slip} ${plain.slip}`);
  assert.ok(slide.heading > plain.heading);
  run(slide, { throttle: 0.5 }, 1.5);
  assert.ok(slide.slip < 0.5);
});

test('the drive does not depend on the frame rate', () => {
  const at = (dt) => run(car({ speed: 12 }), { throttle: 1, steer: 0.4 }, 2, dt).position;
  const a = at(1 / 120), b = at(1 / 30);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 3, JSON.stringify([a, b]));
});

test('walls block the view, a line past them does not', () => {
  const wall = { minX: -5, maxX: 5, minZ: 9, maxZ: 11, maxY: 10 };
  assert.ok(crosses(wall, 0, 0, 0, 20));
  assert.ok(!crosses(wall, 0, 0, 0, 8));
  assert.ok(!crosses(wall, 8, 0, 8, 20));
  const s = Math.SQRT1_2, turned = { obb: { cx: 0, cz: 10, hx: 5, hz: 0.2, cs: s, sn: s } };
  assert.ok(crosses(turned, 0, 0, 0, 20));
});

test('shots: nearer is surer, moving is harder', () => {
  assert.ok(hitChance(5) > hitChance(40));
  assert.ok(hitChance(20, 0) > hitChance(20, 15));
});

test('the job can be done in its time: the way is under 2.1 km, about 42 km/h on average', () => {
  const r = findRoute(JOB.start.x, JOB.start.z, JOB.drop.x, JOB.drop.z);
  assert.ok(r && r.length > 1200 && r.length < 2100, String(r?.length));
  assert.equal(payFor({}), JOB.pay);
  assert.ok(payFor({ late: 61, blacha: 50 }) < payFor({ late: 10, blacha: 50 }));
  assert.equal(clock(65), '1:05');
});
