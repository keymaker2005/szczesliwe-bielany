// Szczęśliwe Bielany 2.0: what the car, the people, the bullets and the camera run into (js/gang/solids.js), no graphics
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSolids, carBox, carCircle, segBox, segCircle, trunkRadius, HULL } from '../js/gang/solids.js';
import { drive } from '../js/gang/drive.js';

const box = (cx, cz, hx, hz, o = {}) => ({ minX: cx - hx, maxX: cx + hx, minZ: cz - hz, maxZ: cz + hz, minY: 0, maxY: 8, base: 0, obb: { cx, cz, hx, hz, cs: 1, sn: 0 }, ...o });
const car = (o = {}) => ({ position: { x: 0, y: 0, z: 0 }, heading: 0, speed: 0, vx: 0, vz: 0, steerAngle: 0, yawRate: 0, angularVel: 0, ...o });
const world = (colliders = [], extra = {}) => createSolids({ near: (x, z, r) => colliders.filter((c) => c.maxX > x - r && c.minX < x + r && c.maxZ > z - r && c.minZ < z + r), ...extra });

// what Gang.driveCar does: short wheel steps, each followed by the push out; returns every knock reported
function run(so, c, input, secs, dt = 1 / 60) {
  const knocks = [];
  for (let t = 0; t < secs; t += dt) {
    const v = Math.hypot(Math.sin(c.heading) * c.speed + c.vx, Math.cos(c.heading) * c.speed + c.vz);
    const steps = Math.min(8, Math.max(1, Math.ceil((v * dt) / 0.33))), h = dt / steps;
    so.gather(c.position.x, c.position.z, 12 + v * dt);
    let touched = false;
    for (let i = 0; i < steps; i++) { drive(c, input, h); touched = so.resolveCar(c, h) || touched; }
    const hit = so.flush(dt, touched);
    if (hit) knocks.push({ vn: hit.vn, kind: hit.kind, soft: hit.soft, t });
    so.clearHit();
  }
  return knocks;
}
const toward = (heading) => ({ sin: Math.sin(heading), cos: Math.cos(heading) });

test('a car at 30 m/s into a wall stops on it: no way through, hardly any bounce, one knock', () => {
  const wall = box(0, 0, 14, 3); // its face at z = 3
  const so = world([wall]);
  const c = car({ position: { x: 0, y: 0, z: 9 }, heading: Math.PI, speed: 30 });
  const knocks = run(so, c, {}, 2);
  assert.ok(c.position.z >= 3 + HULL.hz - 0.05, `stopped at ${c.position.z}`);
  assert.ok(c.speed > -4, `bounced back at ${c.speed}`);
  assert.equal(knocks.length, 1);
  assert.ok(knocks[0].vn > 27 && knocks[0].vn <= 30.5, String(knocks[0].vn));
});

test('even in a long frame a thin wall does not let the car through', () => {
  for (const [hz, angle] of [[0.15, 0], [0.15, 1.1], [0.6, 0]]) {
    const so = world([box(0, 0, 14, hz)]);
    const c = car({ position: { x: -Math.sin(Math.PI - angle) * 4, y: 0, z: 4 }, heading: Math.PI - angle, speed: 31 });
    run(so, c, {}, 1, 0.05);
    assert.ok(c.position.z > 0.1, `through a wall of ${hz * 2} m at ${angle}: z ${c.position.z}`);
  }
});

test('a car that scrapes a wall at a shallow angle keeps most of its speed and goes on along it', () => {
  const so = world([box(0, 0, 60, 3)]);
  const c = car({ position: { x: 25, y: 0, z: 3 + 5 }, heading: Math.PI + 1.2, speed: 20 }); // 20 degrees onto the wall, going west
  const knocks = run(so, c, { throttle: 1 }, 3);
  assert.ok(c.speed > 12, `speed left ${c.speed}`);
  assert.ok(c.position.x < -15, `went along: ${c.position.x}`);
  assert.ok(knocks.length <= 2, `${knocks.length} knocks for one scrape`);
});

test('pressed against a wall with the throttle down it neither shakes nor knocks again and again', () => {
  const so = world([box(0, 0, 20, 3)]);
  const c = car({ position: { x: 0, y: 0, z: 3 + HULL.hz + 3 }, heading: Math.PI, speed: 12 });
  const knocks = run(so, c, { throttle: 1 }, 4);
  assert.ok(knocks.length <= 2, `${knocks.length} knocks`);
  const z0 = c.position.z; run(so, c, { throttle: 1 }, 1);
  assert.ok(Math.abs(c.position.z - z0) < 0.03, 'it sits still');
});

test('a trunk stops the car; the trunk follows the height of the tree', () => {
  assert.ok(trunkRadius(15) > trunkRadius(5));
  const so = createSolids({ trees: [{ x: 0, z: 0, y: 0, height: 15 }] });
  const c = car({ position: { x: 0, y: 0, z: 30 }, heading: Math.PI, speed: 25 });
  const knocks = run(so, c, {}, 3);
  assert.ok(c.position.z > 0 + trunkRadius(15) + HULL.hz - 0.1, `z ${c.position.z}`);
  assert.equal(knocks.length, 1);
  assert.equal(knocks[0].kind, 'tree');
  // and a car beside it passes
  const d = car({ position: { x: 4, y: 0, z: 30 }, heading: Math.PI, speed: 25 });
  run(so, d, {}, 2);
  assert.ok(d.position.z < -8);
});

test('a hundred thousand trees: a query reads a few cells and gives back the ones near', () => {
  const trees = [];
  for (let i = 0; i < 120000; i++) trees.push({ x: (i % 400) * 12 + ((i * 7) % 11), z: Math.floor(i / 400) * 12 + ((i * 13) % 11), y: 0, height: 10 });
  const so = createSolids({ trees });
  assert.equal(so.count.trees, 120000);
  const k = so.points(600, 600, 6);
  assert.ok(k >= 1 && k <= 12, String(k));
  for (let q = 0; q < k; q++) { const i = so.hits[q]; assert.ok(i >= 0 && i < 120000); }
  const t0 = performance.now();
  for (let i = 0; i < 20000; i++) so.points(i % 4000, (i * 7) % 4000, 6);
  assert.ok((performance.now() - t0) / 20000 < 0.01, 'a query takes microseconds');
});

test('a lamp breaks under a hard hit and the car goes on, slower; at a crawl it stands like a wall', () => {
  const lamp = () => box(0, 0, 0.12, 0.12, { soft: true, kind: 'pole', maxY: 7 });
  const broken = [];
  let so = world([lamp()], { onBreak: (c) => broken.push(c) });
  const hard = car({ position: { x: 0, y: 0, z: 14 }, heading: Math.PI, speed: 14 });
  const knocks = run(so, hard, {}, 2);
  assert.equal(broken.length, 1);
  assert.ok(hard.position.z < -5, `it went on to ${hard.position.z}`);
  assert.ok(hard.speed < 14 && hard.speed > 6, `speed ${hard.speed}`);
  assert.ok(knocks.length === 1 && knocks[0].soft, 'one knock, a light one');
  const goes = world([lamp()]);
  const slow = car({ position: { x: 0, y: 0, z: 6 }, heading: Math.PI, speed: 3 });
  run(goes, slow, {}, 2);
  assert.ok(slow.position.z > 2, `stopped at ${slow.position.z}`);
  so = world([lamp()]);
  so.reset();
});

test('a car standing in the street is a wall that moves when shoved; a tram does not', () => {
  const left = { x: 0, z: 0, vx: 0, vz: 0 };
  const blockers = [{ x: 0, z: 0, yaw: 0, halfW: 0.95, halfL: 2.3, vx: 0, vz: 0, body: left, mass: 1 }];
  const so = world([], { blockers });
  const c = car({ position: { x: 0, y: 0, z: 9 }, heading: Math.PI, speed: 15 });
  run(so, c, {}, 1);
  assert.ok(c.position.z >= 2.3 + HULL.hz - 0.7, `did not drive through: ${c.position.z}`);
  assert.ok(left.vz < -2, `the car it hit moves: ${left.vz}`);
  const tram = [{ x: 0, z: 0, yaw: 0, halfW: 1.3, halfL: 12, vx: 0, vz: 0, mass: Infinity }];
  const t = car({ position: { x: 0, y: 0, z: 25 }, heading: Math.PI, speed: 20 });
  run(world([], { blockers: tram }), t, {}, 2);
  assert.ok(t.position.z > 12 + HULL.hz - 0.1);
});

test('the map edge is slid along, not stuck to', () => {
  const so = createSolids({ shore: () => ({ west: -500, east: 500 }), bounds: { minX: -1000, maxX: 1000, minZ: -1000, maxZ: 1000 } });
  const c = car({ position: { x: 480, y: 0, z: 0 }, heading: Math.PI / 2 - 0.5, speed: 25 }); // slantwise onto the east edge
  run(so, c, { throttle: 1 }, 3);
  assert.ok(c.position.x <= 492 + 1e-6);
  assert.ok(c.position.z > 20, `went along the edge: ${c.position.z}`);
});

test('a person is pushed out of a wall, a trunk and a car; a shot and an eye stop at them', () => {
  const so = createSolids({ trees: [{ x: 10, z: 0, y: 0, height: 12 }], near: (x, z) => [box(0, 0, 3, 3)], blockers: [{ x: 0, z: 20, yaw: 0, halfW: 1, halfL: 2.3, vx: 0, vz: 0 }] });
  const p = { x: 2.9, z: 0.5 };
  assert.ok(so.resolveDisc(p, 0.48, 0));
  assert.ok(Math.hypot(Math.max(0, Math.abs(p.x) - 3), 0) >= 0.47 || Math.abs(p.z) >= 3.47, `${p.x} ${p.z}`);
  const q = { x: 10.2, z: 0.1 };
  assert.ok(so.resolveDisc(q, 0.48, 0));
  assert.ok(Math.hypot(q.x - 10, q.z) >= 0.48 + trunkRadius(12) - 1e-3);
  assert.ok(so.firstHit(10, -10, 10, 10, 1.2) < 1, 'a shot along the trunk is stopped');
  assert.ok(so.firstHit(14, -10, 14, 10, 1.2) === Infinity, 'one beside it is not');
  assert.ok(so.firstHit(0, 10, 0, 30, 1.2) < 1, 'a car in the way');
});

test('the chase camera goes round the player to a clear side when a house is behind, and never into the house', () => {
  const house = box(0, 5, 20, 3, { maxY: 12 }); // a house, z 2..8
  const so = world([house]);
  const tgt = { x: 0, y: 1.5, z: 12 }; // the player, a stride from the wall; the camera would sit in the house
  const pos = { x: 0, y: 3, z: 4 };
  for (let i = 0; i < 120; i++) { pos.x = 0; pos.y = 3; pos.z = 4; so.clipCamera(pos, tgt, 1 / 60); }
  assert.equal(segBox(tgt.x, tgt.z, pos.x, pos.z, 0, 5, 20.35, 3.35, 1, 0), Infinity, `camera at ${pos.x} ${pos.z}`);
  assert.ok(Math.hypot(pos.x - tgt.x, pos.z - tgt.z) > 1.5, 'not on top of the player');
  const free = { x: 0, y: 3, z: 30 };
  so.reset();
  assert.ok(!so.clipCamera(free, tgt, 1 / 60) && free.z === 30, 'a clear view is left alone');
});

test('geometry: a car box against a box and a circle', () => {
  const o = {};
  assert.ok(carBox(0, 0, 0.86, 2.18, 0, 1, 0, 3, 5, 1, 1, 0, o));
  assert.ok(Math.abs(o.nz + 1) < 1e-9 && o.depth > 0.17 && o.depth < 0.19, JSON.stringify(o));
  assert.ok(!carBox(0, 0, 0.86, 2.18, 0, 1, 0, 6, 5, 1, 1, 0, o));
  assert.ok(carCircle(0, 0, 0.86, 2.18, 0, 1, 0.3, 2.4, 0.4, o));
  assert.ok(o.nz < 0 && o.depth > 0.15);
  assert.equal(segBox(0, -10, 0, 10, 0, 0, 2, 2, 1, 0), 0.4);
  assert.ok(Math.abs(segCircle(-10, 0, 10, 0, 0, 0, 1) - 0.45) < 1e-9);
  assert.equal(toward(0).cos, 1);
});

test('a shot and an eye are stopped by a house, a trunk, a car in the street; not by a bin', async () => {
  const { blocked, trace } = await import('../js/gang/sight.js');
  const house = box(0, 0, 4, 4, { maxY: 10 }), bin = box(30, 0, 0.5, 0.5, { soft: true, kind: 'bin', maxY: 1.2 });
  const solids = createSolids({ trees: [{ x: 60, z: 0, y: 0, height: 12 }], blockers: [{ x: 90, z: 0, yaw: 0, halfW: 1, halfL: 2.3, vx: 0, vz: 0 }] });
  const controllers = { nearColliders: () => [house, bin], solids };
  const from = { x: -20, y: 1.2, z: 0 };
  assert.ok(blocked(controllers, from, { x: 20, y: 1.2, z: 0 }), 'the house');
  assert.ok(trace(controllers, from, { x: 20, y: 1.2, z: 0 }) < 0.5);
  assert.ok(!blocked({ nearColliders: () => [bin], solids }, { x: 10, y: 1.2, z: 0 }, { x: 50, y: 1.2, z: 0 }), 'the bin does not stop it');
  assert.ok(blocked({ nearColliders: () => [], solids }, { x: 50, y: 1.2, z: 0 }, { x: 70, y: 1.2, z: 0 }), 'the trunk');
  assert.ok(blocked({ nearColliders: () => [], solids }, { x: 80, y: 1.2, z: 0 }, { x: 100, y: 1.2, z: 0 }), 'the car');
  assert.ok(!blocked({ nearColliders: () => [], solids }, { x: 61, y: 1.2, z: 5 }, { x: 80, y: 1.2, z: 5 }), 'beside both');
  assert.equal(trace({ nearColliders: () => [], solids }, { x: 61, y: 1.2, z: 5 }, { x: 80, y: 1.2, z: 5 }), 1);
});

test('a patrol and the player drive on the same rules: the car hits a trunk and the knock is counted once', () => {
  const so = createSolids({ trees: [{ x: 0, z: 0, y: 0, height: 10 }] });
  const a = car({ position: { x: 0, y: 0, z: 30 }, heading: Math.PI, speed: 25 }), tr = so.tracker();
  let knocks = 0;
  for (let i = 0; i < 180; i++) {
    drive(a, { throttle: 1 }, 1 / 60);
    so.gather(a.position.x, a.position.z, 12);
    const touched = so.resolveCar(a, 1 / 60, tr);
    if (so.flush(1 / 60, touched, tr)) knocks++;
    so.clearHit(tr);
  }
  assert.equal(knocks, 1);
});

test('hemmed in: a lamp the car leans on with its engine gives way in a moment, one it only touches does not', () => {
  const lamp = () => ({ ...box(0, 4.2, 0.12, 0.12), soft: true, kind: 'pole' }); // two metres ahead of the nose of a car at the origin: no run-up
  const push = lamp(), a = world([push]), c = car({ position: { x: 0, y: 0, z: 1.8 }, heading: 0, pushing: true });
  run(a, c, { throttle: 1 }, 2); assert.ok(push.maxY > 1e5, 'it gave way'); assert.ok(c.position.z > 3);
  const rest = lamp(), b = world([rest]), d = car({ position: { x: 0, y: 0, z: 1.8 }, heading: 0 });
  run(b, d, {}, 2); assert.ok(rest.maxY < 1e5, 'it stands');
});

test('brushes far apart in time do not add up to a lean', () => {
  const post = { ...box(0, 4.2, 0.12, 0.12), soft: true, kind: 'pole' };
  const so = world([post]);
  for (let i = 0; i < 6; i++) {
    const c = car({ position: { x: 0, y: 0, z: 1.8 }, heading: 0, pushing: true });
    run(so, c, { throttle: 1 }, 0.2); // up against it, then away for a second
    assert.ok(post.maxY < 1e5, `it stands after brush ${i + 1}`);
    run(so, car({ position: { x: 40, y: 0, z: 40 } }), {}, 1);
  }
});
