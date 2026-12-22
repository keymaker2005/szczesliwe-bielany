// Szczęśliwe Bielany 2.0: the marks of the situation (js/gang/markers.js), the logic without the screen
import test from 'node:test';
import assert from 'node:assert/strict';
import { bearing, ringSpot, dodge, metres, eyeState, bannerFor, BANNERS, ringTurns, project, LOST_SHOWN } from '../js/gang/markers.js';

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

test('bearing: 0 ahead, positive to the left, a point behind is +-PI', () => {
  near(bearing(0, 10, 0), 0);
  assert.ok(bearing(-10, 0, 0) < 0); // looking along +z, -x is to the right
  assert.ok(bearing(10, 0, 0) > 0);
  near(Math.abs(bearing(0, -10, 0)), Math.PI);
  near(bearing(0, 10, 1), -1); // turned left by 1 rad (yaw 1): a point dead ahead of the old heading is 1 rad to the right
});

test('the ring: ahead is the top, behind the bottom, left of you is the left side', () => {
  const o = {};
  ringSpot(0, 100, 100, 40, 30, o); near(o.x, 100); near(o.y, 70);
  ringSpot(Math.PI, 100, 100, 40, 30, o); near(o.x, 100, 1e-9); near(o.y, 130);
  ringSpot(Math.PI / 2, 100, 100, 40, 30, o); near(o.x, 60); near(o.y, 100, 1e-9);
});

test('a pointer is moved out of the screen furniture by the shortest way and stays on the screen', () => {
  const rects = [{ l: 0, r: 200, t: 0, b: 100 }];
  const o = { x: 190, y: 50 };
  dodge(o, rects, 1, 800, 400);
  assert.equal(o.x, 200); assert.equal(o.y, 50);
  const g = { x: 190, y: 50 }; dodge(g, rects, 1, 800, 400, 16, 20);
  assert.equal(g.x, 220); // clear of the rectangle by the size of a pointer
  const q = { x: 400, y: 200 }; dodge(q, rects, 1, 800, 400);
  assert.deepEqual(q, { x: 400, y: 200 });
  const edge = { x: -50, y: 900 }; dodge(edge, [], 0, 800, 400, 20);
  assert.deepEqual(edge, { x: 20, y: 380 });
});

test('distances read in few steps, so that a label does not change every frame', () => {
  assert.equal(metres(7.4), '7'); assert.equal(metres(42), '40'); assert.equal(metres(43), '45'); assert.equal(metres(234), '230');
});

test('the eye of the police has three states and a short memory', () => {
  assert.equal(eyeState(2, true, 99), 'seen'); assert.equal(eyeState(1, false, 99), 'search');
  assert.equal(eyeState(0, false, 0.5), 'lost'); assert.equal(eyeState(0, false, LOST_SHOWN + 0.1), '');
});

test('every stage has at most two words, and the banners know their colours', () => {
  for (const [k, [text, tone]] of Object.entries(BANNERS)) {
    assert.ok(text.split(' ').length <= 2, `${k}: ${text}`);
    assert.match(tone, /^[ybr]$/);
  }
  assert.equal(bannerFor('over'), null); assert.equal(bannerFor('title'), null);
  assert.equal(bannerFor('shake')[0], 'ZGUB PAŁY'); assert.equal(bannerFor('fight')[0], 'STRZELAJ'); assert.equal(bannerFor('loot'), null); // what to do stands in the line at the top
});

test('the progress ring turns two halves, one after the other', () => {
  const t = {};
  ringTurns(0, t); assert.deepEqual([t.r, t.l], [-135, -135]);
  ringTurns(0.5, t); assert.deepEqual([t.r, t.l], [45, -135]);
  ringTurns(1, t); assert.deepEqual([t.r, t.l], [45, 45]);
  ringTurns(0.25, t); near(t.r, -45); ringTurns(2, t); assert.equal(t.l, 45); ringTurns(-1, t); assert.equal(t.r, -135);
});

test('project: a point ahead of the camera lands on the screen, one behind it does not', () => {
  // a camera at the origin looking along -z, with a plain perspective (fov 90, aspect 1)
  const view = new Array(16).fill(0); view[0] = view[5] = view[10] = view[15] = 1;
  const f = 1 / Math.tan(Math.PI / 4), n = 0.1, fa = 1000;
  const p = new Array(16).fill(0); p[0] = f; p[5] = f; p[10] = (fa + n) / (n - fa); p[11] = -1; p[14] = 2 * fa * n / (n - fa);
  const cam = { matrixWorldInverse: { elements: view }, projectionMatrix: { elements: p } };
  const o = {};
  project(cam, 0, 0, -10, 800, 600, o); assert.equal(o.front, true); near(o.x, 400); near(o.y, 300);
  project(cam, 5, 0, -10, 800, 600, o); near(o.x, 600); // to the right of the middle
  project(cam, 0, 5, -10, 800, 600, o); near(o.y, 150); // up is up
  project(cam, 0, 0, 10, 800, 600, o); assert.equal(o.front, false);
});
