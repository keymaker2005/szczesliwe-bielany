// js/world-cut.js
// The jobs of 2.0 play on one stretch at a time (js/gang/worlds.js), but the city data covers 35 km2. Built whole it took
// a page of Safari past 3 GB while loading and 1.7 GB in play, and iPhones answered by killing the process that draws:
// a black picture. So 2.0 keeps the surroundings of the job's route and drops the rest from the data (GEO) before
// anything is built from it: this module must be the first import of main.js. 1.1 keeps the whole city.
// A street cut by the edge ends on it in a node of its own, as the streets at the edge of the full map do: the traffic
// turns round there (js/road-network.js, portals).

import { GEO } from './bielany-geodata.js';
import { GANG, LOW, SAVER, WORLD } from './quality.js';

const MARGIN = WORLD.margin[SAVER ? 0 : LOW ? 1 : 2]; // m round the box of the route; the haze leaves about a third of a house at 800 m

const boxOf = (r) => {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let k = 0; k < r.length; k += 2) { x0 = Math.min(x0, r[k]); x1 = Math.max(x1, r[k]); z0 = Math.min(z0, r[k + 1]); z1 = Math.max(z1, r[k + 1]); }
  return [x0, z0, x1, z1];
};

// A flat ring [x, z, ...] cut to the box (Sutherland-Hodgman); [] when nothing of it is inside
function clipRing(ring, b) {
  let pts = ring;
  const sides = [[0, b.minX, 1], [0, b.maxX, -1], [1, b.minZ, 1], [1, b.maxZ, -1]];
  for (const [axis, at, sign] of sides) {
    const out = [], n = pts.length;
    for (let k = 0; k < n; k += 2) {
      const m = (k + n - 2) % n, p = (pts[k + axis] - at) * sign, q = (pts[m + axis] - at) * sign;
      if ((p >= 0) !== (q >= 0)) {
        const t = q / (q - p);
        out.push(pts[m] + (pts[k] - pts[m]) * t, pts[m + 1] + (pts[k + 1] - pts[m + 1]) * t);
      }
      if (p >= 0) out.push(pts[k], pts[k + 1]);
    }
    pts = out;
    if (pts.length < 6) return [];
  }
  return pts;
}

// The stretches of a polyline inside the box: [{ pts, start, end }], start / end: that end is an end of the line itself
function clipLine(line, b) {
  const inside = (x, z) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
  const out = [];
  let run = null;
  for (let k = 0; k + 3 < line.length; k += 2) {
    const ax = line[k], az = line[k + 1], dx = line[k + 2] - ax, dz = line[k + 3] - az;
    let t0 = 0, t1 = 1;
    for (const [p, q] of [[-dx, ax - b.minX], [dx, b.maxX - ax], [-dz, az - b.minZ], [dz, b.maxZ - az]]) {
      if (p === 0) { if (q < 0) t1 = -1; } else if (p < 0) t0 = Math.max(t0, q / p); else t1 = Math.min(t1, q / p);
    }
    if (t0 >= t1) { if (t0 > t1 || !inside(ax, az)) run = null; continue; }
    if (!run || t0 > 0) { run = { pts: [ax + dx * t0, az + dz * t0], start: k === 0 && t0 === 0, end: false }; out.push(run); }
    run.pts.push(ax + dx * t1, az + dz * t1);
    if (t1 < 1) run = null; else run.end = k + 4 >= line.length;
  }
  return out;
}

function cutWorld(geo, b) {
  const meets = (r, m = 0) => { const [x0, z0, x1, z1] = boxOf(r); return x1 > b.minX - m && x0 < b.maxX + m && z1 > b.minZ - m && z0 < b.maxZ + m; };
  const within = (x, z) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ;
  geo.frame.bounds = { ...b };
  geo.roads = geo.roads.filter((r) => meets(r[5], 60));

  // the street graph
  const G = geo.roadGraph, nodes = [...G.nodes], links = [];
  for (const l of G.links) {
    const line = [nodes[2 * l[0]], nodes[2 * l[0] + 1], ...l[6], nodes[2 * l[1]], nodes[2 * l[1] + 1]];
    for (const { pts, start, end } of clipLine(line, b)) {
      const node = (x, z) => nodes.push(x, z) / 2 - 1;
      const c = [...l];
      c[0] = start ? l[0] : node(pts[0], pts[1]);
      c[1] = end ? l[1] : node(pts[pts.length - 2], pts[pts.length - 1]);
      c[6] = pts.slice(2, -2);
      links.push(c);
    }
  }
  G.nodes = nodes; G.links = links;

  // the ground: kerb islands cut to the box, the sidewalks on them
  const moved = new Map(), blocks = [];
  geo.blocks.forEach((k, i) => {
    if (!meets(k[0])) return;
    const outer = clipRing(k[0], b);
    if (outer.length < 6) return;
    moved.set(i, blocks.length);
    blocks.push([outer, k[1].map((h) => clipRing(h, b)).filter((h) => h.length >= 6), ...k.slice(2)]);
  });
  geo.blocks = blocks;
  geo.sidewalks = geo.sidewalks.filter((s) => moved.has(s[0])).map((s) => [moved.get(s[0]), clipRing(s[1], b), s[2].map((h) => clipRing(h, b)).filter((h) => h.length >= 6), ...s.slice(3)]).filter((s) => s[1].length >= 6);

  const flat = (list, n) => { const out = []; for (let i = 0; i < list.length; i += n) if (within(list[i], list[i + 1])) for (let k = 0; k < n; k++) out.push(list[i + k]); return out; };
  if (geo.signals) geo.signals = flat(geo.signals, 2);
  if (geo.trees) geo.trees = flat(geo.trees, 5);
  // a house on the edge stays whole or goes: its middle decides
  geo.buildings = geo.buildings.filter((h) => { const [x0, z0, x1, z1] = boxOf(h[0]); return within((x0 + x1) / 2, (z0 + z1) / 2); });
  for (const k of ['woods', 'paths', 'water', 'bridges']) {
    const ring = { woods: 0, paths: 1, water: 1, bridges: 1 }[k];
    if (geo[k]) geo[k] = geo[k].filter((e) => meets(e[ring]));
  }
  if (geo.trams) geo.trams.tracks = geo.trams.tracks.flatMap((t) => clipLine(t, b).map((r) => r.pts));
  if (geo.addresses) geo.addresses.list = geo.addresses.list.filter((a) => within(a[4], a[5]));
  return geo;
}

// Streets taken out of the graph (worlds.js closed): neither the way nor the traffic uses them; they are still there to see
function closeStreets(geo, list = []) {
  const G = geo.roadGraph, near = (l, x, z) => {
    const p = [G.nodes[2 * l[0]], G.nodes[2 * l[0] + 1], ...l[6], G.nodes[2 * l[1]], G.nodes[2 * l[1] + 1]];
    for (let k = 0; k + 3 < p.length; k += 2) {
      const vx = p[k + 2] - p[k], vz = p[k + 3] - p[k + 1], t = Math.max(0, Math.min(1, ((x - p[k]) * vx + (z - p[k + 1]) * vz) / (vx * vx + vz * vz || 1)));
      if (Math.hypot(x - p[k] - vx * t, z - p[k + 1] - vz * t) < 6) return true;
    }
    return false;
  };
  for (const [ax, az, bx, bz] of list) G.links = G.links.filter((l) => !(near(l, ax, az) && near(l, bx, bz)));
}

if (GANG) {
  closeStreets(GEO, WORLD.closed);
  const all = GEO.frame.bounds, at = WORLD.at, xs = at.map((p) => p.x), zs = at.map((p) => p.z);
  cutWorld(GEO, {
    minX: Math.max(all.minX, Math.min(...xs) - MARGIN), maxX: Math.min(all.maxX, Math.max(...xs) + MARGIN),
    minZ: Math.max(all.minZ, Math.min(...zs) - MARGIN), maxZ: Math.min(all.maxZ, Math.max(...zs) + MARGIN),
  });
}

export { closeStreets, cutWorld, clipRing, clipLine };
