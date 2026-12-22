import test from 'node:test';
import assert from 'node:assert/strict';
import { cutWorld, clipRing, clipLine } from '../js/world-cut.js';
import { GEO } from '../js/bielany-geodata.js';
import { JOB } from '../js/gang/rules.js';

const B = { minX: 0, maxX: 10, minZ: 0, maxZ: 10 };
const area = (r) => { let a = 0; for (let k = 0, m = r.length - 2; k < r.length; m = k, k += 2) a += r[m] * r[k + 1] - r[k] * r[m + 1]; return Math.abs(a / 2); };

test('a ring is cut to the box', () => {
  assert.equal(area(clipRing([-5, -5, 5, -5, 5, 5, -5, 5], B)), 25);
  assert.equal(area(clipRing([2, 2, 4, 2, 4, 4, 2, 4], B)), 4);
  assert.deepEqual(clipRing([20, 20, 30, 20, 30, 30], B), []);
});

test('a line is cut into its stretches inside, and knows which ends are its own', () => {
  assert.deepEqual(clipLine([1, 1, 5, 1, 5, 5], B), [{ pts: [1, 1, 5, 1, 5, 5], start: true, end: true }]);
  assert.deepEqual(clipLine([-5, 5, 15, 5], B), [{ pts: [0, 5, 10, 5], start: false, end: false }]);
  const two = clipLine([5, 5, 15, 5, 15, 8, 5, 8], B);
  assert.equal(two.length, 2);
  assert.deepEqual(two[0], { pts: [5, 5, 10, 5], start: true, end: false });
  assert.deepEqual(two[1], { pts: [10, 8, 5, 8], start: false, end: true });
  assert.deepEqual(clipLine([20, 20, 30, 30], B), []);
});

test('the city round the route: a fraction of the data, all of it inside, the route still there', () => {
  const g = structuredClone(GEO), b = { minX: -1981, maxX: 809, minZ: -1906, maxZ: 788 };
  cutWorld(g, b);
  assert.ok(g.trees.length < GEO.trees.length * 0.4);
  assert.ok(g.buildings.length > 500 && g.buildings.length < GEO.buildings.length * 0.6);
  const N = g.roadGraph.nodes;
  for (const l of g.roadGraph.links) for (const n of [l[0], l[1]]) assert.ok(N[2 * n] >= b.minX - 0.01 && N[2 * n] <= b.maxX + 0.01 && N[2 * n + 1] >= b.minZ - 0.01 && N[2 * n + 1] <= b.maxZ + 0.01);
  for (const s of g.sidewalks) assert.ok(g.blocks[s[0]]);
  // from the start to the drop along the streets that are left
  const near = (p) => { let best = 0, bd = Infinity; for (const l of g.roadGraph.links) for (const n of [l[0], l[1]]) { const d = Math.hypot(N[2 * n] - p.x, N[2 * n + 1] - p.z); if (d < bd) { bd = d; best = n; } } return best; };
  const from = near(JOB.start), to = near(JOB.drop), seen = new Set([from]), go = [from];
  while (go.length) { const n = go.pop(); for (const l of g.roadGraph.links) for (const [a, c] of [[l[0], l[1]], [l[1], l[0]]]) if (a === n && !seen.has(c)) { seen.add(c); go.push(c); } }
  assert.ok(seen.has(to));
});
