// js/gang/nav-map.js
// The corner map of 2.0 as a satnav draws it: the way you go is up, you are low in the picture, the streets turn under
// you, and over them lies one line, the route the game itself follows (js/gang/pilot.js), with a white arrow on the next
// turn. js/city-map.js lends its streets and houses, drawn once on a sheet round you and turned with every picture.
// The map of 1.1 (north up, a way of its own) stays in city-map.js.

import { stretch, pointAt } from './pilot.js';

const SHEET = 0.62; // pixels per metre of the sheet
const NEAR = 0.66, WIDE = 0.4; // pixels per metre standing, and at 90 km/h
const LOW = 0.24; // how far under the middle you are, a share of the height
const SPARE = 90; // m you may go before the sheet is drawn again
const ARM = 17; // m of the turn arrow before the corner and after it
const wrap = (a) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// World to picture: (x, z) seen from (px, pz) looking along `yaw`, s pixels per metre, you at (0, down)
function lens(px, pz, yaw, s, down = 0) {
  const c = -Math.cos(yaw), n = -Math.sin(yaw);
  return (x, z) => { const dx = (x - px) * s, dy = (z - pz) * s; return [dx * c - dy * n, dx * n + dy * c + down]; };
}

// Where a place outside the picture sits on its edge, in its own direction from (0, down)
function onEdge([x, y], hw, hh, down) {
  const dy = y - down, k = Math.min(1, hw / Math.max(1e-6, Math.abs(x)), dy > 0 ? (hh - down) / dy : (hh + down) / Math.max(1e-6, -dy));
  return [x * k, down + dy * k, k < 1];
}

// A long street name as people say it: the surname of whom it is called after
const shortName = (name) => { const last = name.split(' ').pop(); return name.length > 19 && last.length > 4 ? last : name; };

class NavMap {
  // job(): { pilot (when it leads), goal: { x, z }, car: in a car, speed: m/s }
  constructor(job) { this.job = job; this.yaw = null; this.scale = NEAR; this.sheet = null; this.then = 0; }

  // The route for city-map.js: the full map shows the same one, and none rather than a line across the houses
  route() { const p = this.job().pilot; return p?.route ? { pts: p.route.pts, length: p.left } : null; }

  ground(map, View, tone, ent, w, h, dpr) {
    const version = map.groundVersion(), { x, z } = ent.position, far = Math.hypot(w / 2, h * (0.5 + LOW)) / WIDE + SPARE;
    let c = this.sheet;
    const px = Math.round(far * 2 * SHEET);
    if (c && c.version === version && c.px === px && c.dpr === dpr && Math.hypot(x - c.x, z - c.z) < SPARE) return c;
    if (!c || c.px !== px || c.dpr !== dpr) {
      const canvas = c?.canvas || document.createElement('canvas');
      canvas.width = canvas.height = Math.round(px * dpr);
      c = this.sheet = { canvas, ctx: canvas.getContext('2d'), px, dpr };
    }
    Object.assign(c, { x, z, version });
    c.ctx.setTransform(1, 0, 0, 1, 0, 0);
    c.ctx.fillStyle = tone.water; c.ctx.fillRect(0, 0, c.canvas.width, c.canvas.height);
    map.drawWorld(c.ctx, new View(x, z, SHEET, px, px, dpr), true);
    return c;
  }

  draw(ctx, { map, View, tone, arrow, goalMark, ent, w, h, dpr, others }) {
    const now = performance.now(), dt = Math.min(0.1, (now - this.then) / 1000), first = this.yaw == null || now - this.then > 1000; this.then = now;
    const { pilot, goal, car, speed } = this.job(), { x, z } = ent.position;
    // the picture turns after the car, softly; backing up does not turn it over
    this.yaw = first ? ent.heading : this.yaw + wrap(ent.heading - this.yaw) * Math.min(1, dt * 7);
    const want = NEAR + (WIDE - NEAR) * clamp((car ? Math.abs(speed) : 0) / 25, 0, 1);
    this.scale = first ? want : this.scale + (want - this.scale) * Math.min(1, dt * 1.5);
    const s = this.scale, down = h * LOW, turn = this.yaw - Math.PI, at = lens(x, z, this.yaw, s, down);
    const c = this.ground(map, View, tone, ent, w, h, dpr);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = tone.water; ctx.fillRect(0, 0, w * dpr, h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, dpr * w / 2, dpr * h / 2);
    ctx.save();
    ctx.translate(0, down); ctx.rotate(turn); ctx.scale(s, s); ctx.translate(c.x - x, c.z - z);
    const m = c.px / SHEET; ctx.drawImage(c.canvas, -m / 2, -m / 2, m, m);
    ctx.restore();

    const line = (pts, colour, width) => { ctx.beginPath(); for (let k = 0; k < pts.length; k += 2) { const [a, b] = at(pts[k], pts[k + 1]); if (k) ctx.lineTo(a, b); else ctx.moveTo(a, b); } ctx.strokeStyle = colour; ctx.lineWidth = width; ctx.stroke(); };
    ctx.lineJoin = ctx.lineCap = 'round';
    if (pilot?.route) {
      const r = pilot.route, ahead = stretch(r, pilot.at, Math.min(r.total, pilot.at + (w + h) / s));
      if (pilot.off > 7) { ctx.setLineDash([1, 7]); line([x, z, ahead[0], ahead[1]], tone.route, 4); ctx.setLineDash([]); } // to the street first
      line(ahead, tone.halo, 9); line(ahead, tone.route, 5.5);
      const b = pilot.next;
      if (b?.side && b.distance < 260) {
        const arm = stretch(r, Math.max(pilot.at, b.s - ARM), Math.min(r.total, b.s + ARM)), tip = pointAt(r, Math.min(r.total, b.s + ARM + 7)), n = arm.length;
        line(arm, '#111', 8); line(arm, '#fff', 5);
        const [ax, ay] = at(arm[n - 2], arm[n - 1]), [tx, ty] = at(...tip), a = Math.atan2(ty - ay, tx - ax);
        ctx.save(); ctx.translate(ax, ay); ctx.rotate(a);
        ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-2, 8); ctx.lineTo(-2, -8); ctx.closePath();
        ctx.strokeStyle = '#111'; ctx.lineWidth = 3; ctx.stroke(); ctx.fillStyle = '#fff'; ctx.fill(); ctx.restore();
      }
    }
    // the goal once it is in the picture; before that the route leads, and a mark on the rim would only point across the houses
    if (goal) { const [gx, gy, out] = onEdge(at(goal.x, goal.z), w / 2 - 8, h / 2 - 8, down); if (!out || !pilot?.route) goalMark(ctx, gx, gy, 5.5); }
    for (const o of others || []) {
      const [ox, oy, out] = onEdge(at(o.x, o.z), w * 0.44, h * 0.44, down);
      if (o.draw) o.draw(ctx, ox, oy, { ...o, ang: o.ang - turn }, s, out, w);
    }
    ctx.save(); ctx.translate(0, down); ctx.rotate(-wrap(ent.heading - this.yaw)); arrow(ctx, -11, 8, 8.5); ctx.restore();
    ctx.restore();
  }
}

export { NavMap, lens, onEdge, shortName };
