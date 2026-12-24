// The voices of 2.0 (js/gang/voices.js) and the way as a satnav reads it (js/gang/pilot.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LINES, SPEAKERS, Voices } from '../js/gang/voices.js';
import { Pilot, readRoute, stretch, straighten, pointAt } from '../js/gang/pilot.js';
import { NavMap, lens, onEdge, shortName } from '../js/gang/nav-map.js';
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
  const keys = [...src.matchAll(/'([rbpogkfcwsntd]_[a-z0-9_]+)'/g)].map((m) => m[1]);
  assert.ok(keys.length > 40);
  for (const k of keys) assert.ok(LINES[k], k);
  for (const k of Object.keys(LINES)) assert.ok(keys.includes(k), `${k} is never said`);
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

test('the next bend, for the arrow on the screen: how far, which way, and the wrong way round', () => {
  const p = new Pilot();
  p.follow([0, 4, 0, 0, 100, 0, 100, -100, 100, -200, 104, -200]); // the place and the goal beside the street, the street between
  p.update(1 / 30, 30, 1, Math.PI / 2, 12);
  assert.equal(p.next.side, 1); assert.ok(Math.abs(p.next.distance - 70) < 8);
  p.follow([0, 0, 100, 0, 200, 3, 300, 4]); // a gentle bend is none
  p.update(1 / 30, 10, 0, Math.PI / 2, 12); assert.equal(p.next, null);
  // a route repeats its vertices: that makes no bends
  p.follow([9.4, -12.4, 9.5, -12.5, -103.8, -97.7, -103.8, -97.7, -133.5, -117.6, -133.5, -117.6, -148.5, -129.5]);
  p.update(1 / 30, 9.4, -12.4, -2.2, 12); assert.equal(p.next, null);
  p.follow([0, 0, 0, 0, 0, 0, 100, 0, 100, 0, 100, -100, 100, -100]);
  p.update(1 / 30, 0, 0, Math.PI / 2, 12); assert.equal(p.next.side, 1); assert.ok(Math.abs(p.next.distance - 100) < 8);
  for (let i = 0; i < 40; i++) p.update(1 / 30, 50, 0, -Math.PI / 2, 12);
  assert.equal(p.next.side, 0); // turn round
});

test('the way of the job has a handful of turns, not dozens', () => {
  const r = readRoute(findRoute(JOB.start.x, JOB.start.z, JOB.drop.x, JOB.drop.z).pts);
  assert.ok(r.bends.length >= 2 && r.bends.length <= 14, String(r.bends.length));
});

test('beside the street the first bend is not the way on to it; a corner a few metres ahead still counts', () => {
  const p = new Pilot();
  p.follow([0, 40, 0, 0, 0, 0, 300, 0, 300, 0]); // from a yard 40 m off a straight street
  p.update(1 / 30, 0, 40, 0, 0); assert.equal(p.next, null, 'not on the route yet'); assert.ok(p.off > 30);
  p.update(1 / 30, 20, 2, Math.PI / 2, 9); assert.equal(p.next, null, 'straight on');
  p.follow([92, 2, 92, 0, 100, 0, 100, -200, 103, -200]); p.update(1 / 30, 92, 2, Math.PI / 2, 5);
  assert.equal(p.next?.side, 1); assert.ok(p.next.distance < 14);
});

test('one route for the line at the top and the map; without one the map draws none', () => {
  const p = new Pilot(), nav = new NavMap(() => ({ pilot: p, goal: { x: 0, z: 0 } }));
  assert.equal(nav.route(), null); p.follow([0, 1, 0, 0, 100, 0, 100, 1]); assert.equal(nav.route().pts, p.route.pts);
  assert.deepEqual(stretch(readRoute([0, 0, 10, 0, 10, 10]), 5, 15), [5, 0, 10, 0, 10, 5]); assert.deepEqual(pointAt(readRoute([0, 0, 10, 0]), 4), [4, 0]);
});

test('on the map the way you go is up and your right hand is on the right', () => {
  const near = (a, b) => a.slice(0, 2).every((v, i) => Math.abs(v - b[i]) < 1e-6);
  for (const h of [0, 0.7, 2.522, -1.9]) {
    const at = lens(10, 20, h, 2, 5), f = [Math.sin(h), Math.cos(h)], right = [-Math.cos(h), Math.sin(h)]; // a left turn is a growing heading
    assert.ok(near(at(10, 20), [0, 5])); assert.ok(near(at(10 + 10 * f[0], 20 + 10 * f[1]), [0, -15])); assert.ok(near(at(10 + 10 * right[0], 20 + 10 * right[1]), [20, 5]));
  }
  assert.deepEqual(onEdge([10, 0], 50, 40, 8), [10, 0, false]); const [x, y, out] = onEdge([0, -400], 50, 40, 8); assert.ok(out && x === 0 && Math.abs(y + 40) < 1e-6);
});

test('a missed turn leads on, not straight back; a dead long way round still turns', () => {
  const r = findRoute(JOB.start.x, JOB.start.z, JOB.drop.x, JOB.drop.z, { against: 3 }), k = Math.floor(r.pts.length / 4) * 2;
  const x = (r.pts[k] + r.pts[k + 2]) / 2, z = (r.pts[k + 1] + r.pts[k + 3]) / 2, h = Math.atan2(r.pts[k + 2] - r.pts[k], r.pts[k + 3] - r.pts[k + 1]);
  const on = findRoute(x, z, JOB.drop.x, JOB.drop.z, { against: 3, facing: h }), away = findRoute(x, z, JOB.drop.x, JOB.drop.z, { against: 3, facing: h + Math.PI });
  assert.ok(Math.abs(on.length - findRoute(x, z, JOB.drop.x, JOB.drop.z, { against: 3 }).length) < 1, 'the right way: as before');
  assert.ok(away.length >= on.length - 1);
});

test('down one side of a street and back on the other: straight across, unless something stands between', () => {
  const way = [0, 0, 0, 100, 40, 100, 40, 110, -200, 110]; // up to the near side, right, round, back on the far side
  const r = readRoute(straighten(way, () => true)); assert.ok(r.total < readRoute(way).total - 50); assert.deepEqual(r.bends.map((b) => b.side), [-1]);
  assert.deepEqual(straighten(way, () => false), way); const plain = [0, 0, 0, 200, 200, 200]; assert.deepEqual(straighten(plain, () => true), plain);
  assert.equal(shortName('Tomasza Nocznickiego'), 'Nocznickiego'); assert.equal(shortName('Kasprowicza'), 'Kasprowicza');
});
