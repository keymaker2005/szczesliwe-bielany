// js/gang/life.js: which places wake for the people of the open ground (the pure part, js/gang/rules.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { wakeOrder, makeRoom } from '../js/gang/rules.js';

const at = (x, z, o = {}) => ({ x, z, on: false, dead: false, ...o });

test('wakeOrder: nearest first, not in the face, not too far, at most max, none twice', () => {
  const spots = [at(50, 0), at(10, 0), at(70, 0), at(120, 0), at(35, 0), at(40, 0, { on: true }), at(60, 0, { dead: true }), at(0, 28.5)];
  const got = wakeOrder(spots, 0, 0, { wake: 92, min: 28, max: 3 }).map(([d]) => Math.round(d));
  assert.deepEqual(got, [29, 35, 50]);
  assert.equal(wakeOrder(spots, 0, 0, { wake: 92, min: 28, max: 9 }).length, 4); // 120 m away, one awake, one run off, one at 10 m: out
});

test('makeRoom: only a place well beyond the newcomer gives way, and the farthest one', () => {
  const act = [at(40, 0), at(80, 0), at(60, 0)];
  assert.equal(makeRoom(act, 0, 0, 30, 25), act[1]);
  assert.equal(makeRoom(act, 0, 0, 70, 25), null);
  assert.equal(makeRoom([], 0, 0, 10, 25), null);
});
