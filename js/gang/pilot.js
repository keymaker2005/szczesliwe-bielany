// js/gang/pilot.js
// The way to the job read as a satnav reads it: where the car is on the route, which turn comes next and how far off,
// and whether the car is going the wrong way. The line at the top (hud.js) and the corner map (nav-map.js) both show
// what stands here, so they cannot disagree. Works on the points of a route (js/gps-route.js findRoute). Pure arithmetic.

const wrap = (a) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
const TURN = 0.62; // rad: a bend sharper than this (35 degrees) within REACH metres is worth showing
const REACH = 14;
const OFF = 16; // m from the route: not on it yet, so no turn to tell, only the way to it

// The point d metres along the route
function pointAt({ pts, s }, d) {
  const n = s.length;
  let i = 1;
  while (i < n - 1 && s[i] < d) i++;
  const f = Math.max(0, Math.min(1, (d - s[i - 1]) / (s[i] - s[i - 1] || 1)));
  return [pts[2 * i - 2] + (pts[2 * i] - pts[2 * i - 2]) * f, pts[2 * i - 1] + (pts[2 * i + 1] - pts[2 * i - 1]) * f];
}

// The stretch of the route between d0 and d1 metres, flat [x, z, ...]
function stretch(route, d0, d1) {
  const { pts, s } = route, out = [...pointAt(route, d0)];
  for (let i = 0; i < s.length; i++) if (s[i] > d0 && s[i] < d1) out.push(pts[2 * i], pts[2 * i + 1]);
  out.push(...pointAt(route, d1));
  return out;
}

// Distances along the route and the bends on it: [{ s: m from its start, side: 1 left / -1 right, angle }]
function readRoute(pts, turns = true) {
  const n = pts.length / 2, s = new Float64Array(n);
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
  const route = { pts, s, total: s[n - 1], bends: [] }, { bends, total } = route, at = (d) => pointAt(route, d);
  if (turns) for (let d = 4; d < total - REACH; d += 3) {
    const a = at(Math.max(0, d - REACH)), b = at(d), c = at(d + REACH);
    const turn = wrap(Math.atan2(c[0] - b[0], c[1] - b[1]) - Math.atan2(b[0] - a[0], b[1] - a[1]));
    if (Math.abs(turn) < TURN) continue;
    const last = bends[bends.length - 1], side = turn > 0 ? 1 : -1;
    if (last && last.side === side && d - last.s < REACH * 2) { if (Math.abs(turn) > last.angle) { last.angle = Math.abs(turn); last.s = d; } } else bends.push({ s: d, side, angle: Math.abs(turn) });
  }
  return route;
}

// Where on the route (x, z) is: { s, d: m off it, heading: the route's own way there }
function locate(route, x, z) {
  const { pts, s } = route;
  let best = { s: 0, d: Infinity, heading: 0 };
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const ax = pts[i], az = pts[i + 1], vx = pts[i + 2] - ax, vz = pts[i + 3] - az, L2 = vx * vx + vz * vz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2)), d = Math.hypot(x - ax - vx * t, z - az - vz * t);
    if (d < best.d) best = { s: s[i / 2] + Math.sqrt(L2) * t, d, heading: Math.atan2(vx, vz) };
  }
  return best;
}

// A way that runs down one side of a wide street only to come back on the other: straight across instead, where
// nothing stands between (free(ax, az, bx, bz)). The satnav would send a car right and at once round again
const HAIRPIN = { across: 17, from: 26, to: 130, step: 2, ahead: 600 }; // m: how wide at most, how long the detour, how finely looked at and how far on
function straighten(pts, free) {
  let out = pts;
  for (let round = 0; round < 6; round++) {
    const r = readRoute(out, false), n = Math.floor(Math.min(r.total, HAIRPIN.ahead) / HAIRPIN.step), at = Array.from({ length: n + 1 }, (_, i) => pointAt(r, i * HAIRPIN.step)), found = [];
    for (let i = 0; i <= n; i++) for (let j = i + Math.ceil(HAIRPIN.from / HAIRPIN.step); j <= n && (j - i) * HAIRPIN.step < HAIRPIN.to; j++) {
      const d = Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1]);
      if (d < HAIRPIN.across && (j - i) * HAIRPIN.step > d * 2.4) found.push([(j - i) * HAIRPIN.step - d * 3, i, j]); // the shortest way over counts most
    }
    const best = found.sort((a, b) => b[0] - a[0]).find(([, i, j]) => free(...at[i], ...at[j]));
    if (!best) break;
    const a = best[1] * HAIRPIN.step, b = best[2] * HAIRPIN.step;
    out = [...stretch(r, 0, a), ...stretch(r, b, r.total)];
  }
  return out;
}

class Pilot {
  constructor() { this.reset(); }
  // at: m along the route, off: m beside it, left: m still to go, next: { side: 1 left / -1 right / 0 turn round, distance, s } or null
  reset() { this.route = null; this.wrong = 0; this.next = null; this.at = 0; this.off = 0; this.left = 0; }
  // The points of findRoute: its two ends are the place itself and the goal, off the street; the turns are those between
  follow(pts, free = null) { const way = pts.length >= 8 ? pts.slice(2, -2) : pts; this.route = readRoute(free ? straighten(way, free) : way); }
  update(dt, x, z, heading, speed) {
    if (!this.route) return;
    const me = locate(this.route, x, z);
    this.at = me.s; this.off = me.d; this.left = this.route.total - me.s;
    const against = Math.cos(heading - me.heading) < -0.4 && speed > 4 && me.d < 25;
    this.wrong = against ? this.wrong + dt : 0;
    this.next = null;
    if (this.wrong > 0.8) { this.next = { side: 0, distance: 0, s: me.s }; return; } // the wrong way: turn round
    if (against || me.d > OFF) return;
    const b = this.route.bends.find((q) => q.s > me.s + 2);
    if (b) this.next = { side: b.side, distance: b.s - me.s, s: b.s };
  }
  // The place on the route so many metres ahead, for an arrow that points the way
  ahead(d) { return this.route ? pointAt(this.route, this.at + d) : null; }
}

export { readRoute, locate, stretch, straighten, pointAt, Pilot };
