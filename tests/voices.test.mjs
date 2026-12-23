// The voices of 2.0 (js/gang/voices.js) and the co-driver (js/gang/pilot.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LINES, SPEAKERS, Voices } from '../js/gang/voices.js';
import { Pilot, readRoute } from '../js/gang/pilot.js';
import { findRoute } from '../js/gps-route.js';
import { JOB } from '../js/gang/rules.js';

const dir = new URL('../glosy/', import.meta.url);

test('every line has a recording made from exactly its text, and no recording is left over', () => {
  const made = Object.fromEntries(JSON.parse(fs.readFileSync(new URL('lista.json', dir), 'utf8')).map((l) => [l.plik, l]));
  for (const [key, [who, text]] of Object.entries(LINES)) {
    assert.ok(SPEAKERS[who], key);
    assert.equal(made[key]?.tekst, text, key);
    assert.equal(made[key].glos, who, key);
    assert.ok(fs.statSync(new URL(`${key}.mp4`, dir)).size > 3000, key);
  }
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.mp4')).map((f) => f.slice(0, -4)).sort(), Object.keys(LINES).sort());
});

test('the game only says lines that exist, and says every one of them', () => {
  const src = ['index', 'jobs'].map((f) => fs.readFileSync(new URL(`../js/gang/${f}.js`, import.meta.url), 'utf8')).join('\n');
  const keys = [...src.matchAll(/'([rbpogkfcwsnt]_[a-z0-9_]+)'/g)].map((m) => m[1]);
  assert.ok(keys.length > 40);
  for (const k of keys) assert.ok(LINES[k], k);
  for (const k of Object.keys(LINES)) if (!['r_prosto'].includes(k)) assert.ok(keys.includes(k), `${k} is never said`);
});

const hud = () => ({ said: [], now(who, text) { this.said.push(text); } });
test('without sound the subtitles still run; the heavier line cuts in, the lighter waits or is dropped', () => {
  const h = hud(), v = new Voices({ enabled: false }, h);
  assert.ok(v.say('r_start'));
  v.update(0.1);
  assert.equal(v.say('b_lezal'), false); // small talk does not interrupt
  assert.ok(v.say('r_minuta')); // waits
  assert.equal(h.said.length, 1);
  for (let i = 0; i < 40; i++) v.update(0.1);
  assert.equal(h.said[1], LINES.r_minuta[1]);
  v.say('r_polowa'); v.update(0.1);
  assert.ok(v.say('r_ogon'));
  assert.equal(h.said.at(-1), LINES.r_ogon[1]);
  assert.equal(v.say('nie_ma'), false);
});

test('what waits is the heavier of two; a shout of the moment does not wait at all', () => {
  const h = hud(), v = new Voices({ enabled: false }, h);
  v.say('r_start'); v.update(0.1);
  assert.ok(v.say('r_ogon')); // too soon after another heavy line: it waits
  assert.equal(v.say('p_widze2'), false); // and is not pushed out by a lighter one
  assert.equal(v.say('b_wysiadka', { now: true }), false);
  for (let i = 0; i < 40; i++) v.update(0.1);
  assert.equal(h.said[1], LINES.r_ogon[1]);
});

test('a voice from far down the street is not heard', () => {
  const v = new Voices({ enabled: false }, hud());
  assert.equal(v.say('g_bierz', { distance: 80 }), false);
  assert.equal(v.say('g_bierz', { distance: 8 }), true);
});

const drive = (pts, speed) => {
  const p = new Pilot(), r = readRoute(pts), calls = [];
  p.follow(pts);
  for (let s = 0; s < r.total - 5; s += speed / 30) {
    let i = 2; while (i < r.s.length - 1 && r.s[i / 1] < s) i++;
    const k = Math.max(1, [...r.s].findIndex((q) => q >= s)), f = (s - r.s[k - 1]) / (r.s[k] - r.s[k - 1] || 1);
    const x = pts[2 * k - 2] + (pts[2 * k] - pts[2 * k - 2]) * f, z = pts[2 * k - 1] + (pts[2 * k + 1] - pts[2 * k - 1]) * f;
    const h = Math.atan2(pts[2 * k] - pts[2 * k - 2], pts[2 * k + 1] - pts[2 * k - 1]);
    const c = p.update(1 / 30, x, z, h, speed);
    if (c) calls.push(c);
  }
  return calls;
};

test('the co-driver: south then east is a left, and it is said before and at the turn', () => {
  assert.deepEqual(drive([0, 0, 0, 200, 200, 200], 15), ['left', 'left-now']); // heading +z, then +x: to the left
  assert.deepEqual(drive([0, 0, 0, 200, -200, 200], 15), ['right', 'right-now']);
  assert.deepEqual(drive([0, 0, 0, 400], 15), []);
});

test('the co-driver turns you round', () => {
  const p = new Pilot(); p.follow([0, 0, 0, 400]);
  let said = null;
  for (let i = 0; i < 90 && !said; i++) said = p.update(1 / 30, 0, 200 - i * 0.4, Math.PI, 12);
  assert.equal(said, 'back');
});

test('the next bend, for the arrow on the screen: how far, which way, and the wrong way round', () => {
  const p = new Pilot();
  p.follow([0, 0, 100, 0, 100, -100, 100, -200]);
  p.update(1 / 30, 30, 1, Math.PI / 2, 12);
  assert.equal(p.next.side, 1); assert.ok(Math.abs(p.next.distance - 70) < 8);
  p.follow([0, 0, 100, 0, 200, 3, 300, 4]); // a gentle bend is none
  p.update(1 / 30, 10, 0, Math.PI / 2, 12); assert.equal(p.next, null);
  // a route repeats its vertices: that makes no bends
  p.follow([9.4, -12.4, 9.5, -12.5, -103.8, -97.7, -103.8, -97.7, -133.5, -117.6, -133.5, -117.6, -148.5, -129.5]);
  p.update(1 / 30, 9.4, -12.4, -2.2, 12); assert.equal(p.next, null);
  p.follow([0, 0, 0, 0, 100, 0, 100, 0, 100, -100]);
  p.update(1 / 30, 0, 0, Math.PI / 2, 12); assert.equal(p.next.side, 1); assert.ok(Math.abs(p.next.distance - 100) < 8);
  for (let i = 0; i < 40; i++) p.update(1 / 30, 50, 0, -Math.PI / 2, 12);
  assert.equal(p.next.side, 0); // turn round
});

test('the way of the job has a handful of turns, not dozens', () => {
  const r = readRoute(findRoute(JOB.start.x, JOB.start.z, JOB.drop.x, JOB.drop.z).pts);
  assert.ok(r.bends.length >= 2 && r.bends.length <= 14, String(r.bends.length));
});
