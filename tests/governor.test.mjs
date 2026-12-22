import test from 'node:test';
import assert from 'node:assert/strict';
import { Governor, LEVELS } from '../js/governor.js';

// n frames of dt ms, with a little jitter that stays in the same band
function run(g, n, dt, jitter = 0.4) {
  for (let i = 0; i < n; i++) g.frame(dt + (i % 3 === 0 ? jitter : -jitter));
}
const seconds = (s, dt = 16.7) => Math.round((s * 1000) / dt);

test('a steady 60 frames a second is left alone', () => {
  const applied = [];
  const g = new Governor({ apply: (l, i) => applied.push(i) });
  run(g, seconds(120), 16.7);
  assert.equal(g.level, 0);
  assert.deepEqual(applied, []);
});

test('late frames take the quality down a step at a time, no faster than the wait between steps allows', () => {
  const applied = [];
  const g = new Governor({ apply: (l, i) => applied.push(i) });
  run(g, seconds(30, 33), 33);
  assert.ok(g.level >= 3, `level ${g.level}`);
  assert.deepEqual(applied, [...applied].sort((a, b) => a - b));
  for (let i = 1; i < g.steps.length; i++) assert.ok(g.steps[i][0] - g.steps[i - 1][0] >= 75 * 33 * 0.9, 'a step per settle time at most');
  assert.ok(applied.every((v, i) => v === i + 1), 'one step at a time');
});

test('it stops where the frames come in time and does not go past the last step', () => {
  const g = new Governor();
  // each step helps: the frame time follows the level
  for (let i = 0; i < 1500; i++) g.frame(Math.max(16.7, 36 - g.level * 6));
  assert.ok(g.level > 0 && g.level < g.max, `level ${g.level}`);
  const stop = g.level;
  for (let i = 0; i < 400; i++) g.frame(Math.max(16.7, 36 - g.level * 6)); // 7 s: too soon to try a step up
  assert.equal(g.level, stop);
  const hopeless = new Governor();
  run(hopeless, seconds(200, 50), 50);
  assert.equal(hopeless.level, hopeless.max);
});

test('with room to spare the quality comes back, after a wait', () => {
  const g = new Governor({ startLevel: 3 });
  assert.equal(g.level, 3);
  run(g, seconds(10), 16.7);
  assert.equal(g.level, 3, 'not at once');
  run(g, seconds(25), 16.7);
  assert.equal(g.level, 2);
  run(g, seconds(200), 16.7);
  assert.equal(g.level, 0);
});

test('a step up that does not hold makes the next one wait longer', () => {
  const g = new Governor({ startLevel: 2 });
  const history = [];
  // frames are only quick at step 2 or more; below it they are late
  for (let i = 0; i < 20000; i++) {
    g.frame(g.level >= 2 ? 16.7 : 30);
    if (!history.length || history.at(-1)[1] !== g.level) history.push([Math.round(g.clock), g.level]);
  }
  const ups = [];
  for (let i = 1; i < history.length; i++) if (history[i][1] < history[i - 1][1]) ups.push(history[i][0]);
  const waits = ups.slice(1).map((t, i) => t - ups[i]);
  assert.ok(ups.length >= 2, 'it tries again');
  assert.ok(waits.at(-1) > waits[0], `waits grow: ${waits.join(', ')}`);
});

test('a pause, a stall or a tab left is not a measurement', () => {
  const g = new Governor();
  run(g, seconds(20), 16.7);
  for (let i = 0; i < 10; i++) g.frame(900);
  for (let i = 0; i < 5; i++) g.frame(-5);
  g.frame(NaN);
  run(g, seconds(20), 16.7);
  assert.equal(g.level, 0);
  assert.ok(g.clock < 45000, 'the stalls are not counted as time');
});

test('a held step is never changed, and every step has the three knobs', () => {
  const g = new Governor({ fixed: true, startLevel: 2 });
  run(g, seconds(60, 40), 40);
  assert.equal(g.level, 2);
  for (const l of LEVELS) {
    assert.ok(l.shadow > 0 && l.shadow <= 1 && l.cull > 0 && l.cull <= 1 && l.pixels > 0 && l.pixels <= 1);
  }
  assert.deepEqual(LEVELS[0], { shadow: 1, cull: 1, pixels: 1 }, 'step 0 is the game as designed');
  for (let i = 1; i < LEVELS.length; i++) {
    assert.ok(LEVELS[i].shadow <= LEVELS[i - 1].shadow && LEVELS[i].cull <= LEVELS[i - 1].cull && LEVELS[i].pixels <= LEVELS[i - 1].pixels, 'each step takes off, never adds');
  }
});
