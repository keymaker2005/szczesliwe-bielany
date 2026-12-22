// js/gang/pilot.js
// The way to the job read as a co-driver reads it: which turn comes next, how far off, and whether the car is going the
// wrong way. Works on the points of a route (js/gps-route.js findRoute). Pure arithmetic.

const wrap = (a) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
const TURN = 0.62; // rad: a bend sharper than this (35 degrees) within REACH metres is worth saying
const REACH = 14;

// Distances along the route and the bends on it: [{ s: m from its start, side: 1 left / -1 right, angle }]
function readRoute(pts) {
  const n = pts.length / 2, s = new Float64Array(n);
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
  const at = (d) => {
    let i = 1;
    while (i < n - 1 && s[i] < d) i++;
    const f = Math.max(0, Math.min(1, (d - s[i - 1]) / (s[i] - s[i - 1] || 1)));
    return [pts[2 * i - 2] + (pts[2 * i] - pts[2 * i - 2]) * f, pts[2 * i - 1] + (pts[2 * i + 1] - pts[2 * i - 1]) * f];
  };
  const bends = [], total = s[n - 1];
  for (let d = REACH; d < total - REACH; d += 3) {
    const a = at(d - REACH), b = at(d), c = at(d + REACH);
    const turn = wrap(Math.atan2(c[0] - b[0], c[1] - b[1]) - Math.atan2(b[0] - a[0], b[1] - a[1]));
    if (Math.abs(turn) < TURN) continue;
    const last = bends[bends.length - 1], side = turn > 0 ? 1 : -1;
    if (last && last.side === side && d - last.s < REACH * 2) { if (Math.abs(turn) > last.angle) { last.angle = Math.abs(turn); last.s = d; } } else bends.push({ s: d, side, angle: Math.abs(turn) });
  }
  return { pts, s, total, bends };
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

// Calls the turns. update() gives back 'left' | 'left-now' | 'right' | 'right-now' | 'back' | null, each once.
class Pilot {
  constructor() { this.reset(); }
  reset() { this.route = null; this.said = new Set(); this.wrong = 0; this.quiet = 0; this.next = null; }
  // A route worked out again after leaving the old one: what was said of the old bends no longer counts
  follow(pts) {
    const r = readRoute(pts), end = `${Math.round(r.total / 30)}`;
    if (this.route && Math.abs(r.total - (this.route.total - (this.at || 0))) > 60) this.said.clear();
    this.route = r; this.key = end;
  }
  update(dt, x, z, heading, speed) {
    if (!this.route) return null;
    this.quiet = Math.max(0, this.quiet - dt);
    const me = locate(this.route, x, z);
    this.at = me.s;
    const against = Math.cos(heading - me.heading) < -0.4 && speed > 4 && me.d < 25;
    this.wrong = against ? this.wrong + dt : 0;
    this.next = null;
    if (this.wrong > 0.8) this.next = { side: 0, distance: 0 }; // the wrong way: turn round
    if (this.wrong > 1.6 && this.quiet <= 0) { this.quiet = 12; return 'back'; }
    const b = this.route.bends.find((q) => q.s > me.s + 2);
    if (!b || against) return null;
    this.next = { side: b.side, distance: b.s - me.s };
    const left = b.s - me.s, id = `${Math.round((this.route.total - b.s) / 12)}`; // counted from the goal: the same bend on a new route
    const side = b.side > 0 ? 'left' : 'right';
    if (left < 7 + speed * 0.75 && !this.said.has(`${id}!`)) { this.said.add(`${id}!`); const first = !this.said.has(id); this.said.add(id); return first || speed > 9 ? `${side}-now` : null; }
    if (left < 30 + speed * 2.4 && left > 18 + speed * 1.1 && !this.said.has(id)) { this.said.add(id); return side; }
    return null;
  }
}

export { readRoute, locate, Pilot };
