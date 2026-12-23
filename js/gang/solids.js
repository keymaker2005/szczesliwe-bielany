// js/gang/solids.js
// What the player's car, the people on foot, the bullets and the camera run into, apart from what 1.1 already knew
// (the houses and the parked cars: the `colliders` of controllers.js).
//  - the trunks of the surveyed trees (over a hundred thousand) and the signal poles, in a flat grid: a query reads
//    the few cells round a point and allocates nothing;
//  - light things (a lamp, a bin, a sign: colliders marked `soft`), which give way when hit hard enough;
//  - cars standing in the street (the cars the player left, a tram: `traffic.blockers`);
//  - the edge of the map, which a car slides along instead of stopping dead.
// The car is a box on a point of mass: a contact pushes it out of the thing and takes the speed it had INTO the thing
// (a little bounces back, the rest along the thing is kept less a scrape), and turns it by where it was struck. A car
// that scrapes a wall at a shallow angle is turned along the wall rather than held against it.
// No three.js here: the module is plain arithmetic (tests/solids.test.mjs); the world comes in through createSolids().

const CELL = 12; // m, the grid of the point solids
const HULL = { hx: 0.86, hz: 2.18 }; // the player's car, as controllers.js has it
const BODY_TOP = 1.8, GAP = 0.004; // m: the height a car blocks up to; how far it is left clear of a thing it was pushed out of

// What a thing is made of: how much of the speed into it comes back, how much the scrape holds back, and the speed
// into a light thing at which it breaks (m/s)
const KINDS = {
  wall: { e: 0.1, mu: 0.18 },
  parked: { e: 0.16, mu: 0.2 },
  garage: { e: 0.1, mu: 0.18 },
  tree: { e: 0.06, mu: 0.3 },
  pole: { e: 0.1, mu: 0.25 },
  wreck: { e: 0.14, mu: 0.25 },
  car: { e: 0.22, mu: 0.2 },
  edge: { e: 0.04, mu: 0.08 },
};
const BREAKS = { pole: 5.5, lamp: 5.5, sign: 4, bin: 2.6, bench: 4.5, fence: 6, box: 4.5, hedge: 0.3, junk: 3, post: 1.6, rail: 1.2 };
// the lightest of them hardly slow a car down, and hardly mark it
const SOFTER = { hedge: 0.1, post: 0.1, rail: 0.08 };
const ABSORB = 0.3; // the share of the speed into a light thing the breaking takes away

const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
const wrap = (a) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

// the trunk, from the surveyed height
const trunkRadius = (h) => clamp(0.1 + 0.022 * h, 0.18, 0.55);

// A flat grid over points: items of cell (ix, iz) are items[start[c] .. start[c + 1]), c = ix + iz * w
function makeGrid(xs, zs, n) {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    if (xs[i] < minX) minX = xs[i]; if (xs[i] > maxX) maxX = xs[i];
    if (zs[i] < minZ) minZ = zs[i]; if (zs[i] > maxZ) maxZ = zs[i];
  }
  if (!n) { minX = minZ = 0; maxX = maxZ = 1; }
  const w = Math.floor((maxX - minX) / CELL) + 1, h = Math.floor((maxZ - minZ) / CELL) + 1;
  const start = new Int32Array(w * h + 1), items = new Int32Array(n);
  const cell = (i) => Math.floor((xs[i] - minX) / CELL) + Math.floor((zs[i] - minZ) / CELL) * w;
  for (let i = 0; i < n; i++) start[cell(i) + 1]++;
  for (let c = 0; c < w * h; c++) start[c + 1] += start[c];
  const fill = start.slice(0, w * h);
  for (let i = 0; i < n; i++) items[fill[cell(i)]++] = i;
  return { minX, minZ, w, h, start, items };
}

// ---------------------------------------------------------------------------------------------------- contacts
// A contact fills `o`: the unit normal pointing from the thing to the car, the depth, the point of the touch
const contact = { nx: 0, nz: 0, depth: 0, px: 0, pz: 0 };

// The car (x, z, hull hx hz, heading as sin and cos) against a circle: a trunk, a pole
function carCircle(x, z, hx, hz, sin, cos, ox, oz, r, o) {
  const dx = ox - x, dz = oz - z;
  const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos; // in the car's frame: x to its right, z ahead
  const qx = clamp(lx, -hx, hx), qz = clamp(lz, -hz, hz);
  const ex = lx - qx, ez = lz - qz, d = Math.hypot(ex, ez);
  if (d >= r) return false;
  let nlx, nlz;
  if (d > 1e-6) { nlx = -ex / d; nlz = -ez / d; o.depth = r - d; }
  else if (hx - Math.abs(lx) <= hz - Math.abs(lz)) { nlx = lx > 0 ? -1 : 1; nlz = 0; o.depth = hx - Math.abs(lx) + r; }
  else { nlx = 0; nlz = lz > 0 ? -1 : 1; o.depth = hz - Math.abs(lz) + r; }
  o.nx = nlx * cos + nlz * sin; o.nz = -nlx * sin + nlz * cos;
  o.px = ox + o.nx * r; o.pz = oz + o.nz * r;
  return true;
}

// The car against an oriented box (cx, cz, half sizes bx bz, its frame bcs bsn: the frame of an `obb`): the four
// separating axes. The normal points out of the box.
function carBox(x, z, hx, hz, sin, cos, cx, cz, bx, bz, bcs, bsn, o) {
  const dx = x - cx, dz = z - cz;
  const lx = dx * bcs - dz * bsn, lz = dx * bsn + dz * bcs; // the car in the box's frame
  const ls = sin * bcs - cos * bsn, lc = sin * bsn + cos * bcs; // its heading there
  let nx = 0, nz = 0, depth = Infinity;
  for (let axis = 0; axis < 4; axis++) {
    const ax = axis === 0 ? 1 : axis === 1 ? 0 : axis === 2 ? lc : ls;
    const az = axis === 0 ? 0 : axis === 1 ? 1 : axis === 2 ? -ls : lc;
    const distance = lx * ax + lz * az;
    const overlap = bx * Math.abs(ax) + bz * Math.abs(az) + hx * Math.abs(ax * lc - az * ls) + hz * Math.abs(ax * ls + az * lc) - Math.abs(distance);
    if (overlap <= 0) return false;
    if (overlap < depth) { depth = overlap; const sign = distance <= 0 ? -1 : 1; nx = ax * sign; nz = az * sign; }
  }
  o.depth = depth;
  o.nx = nx * bcs + nz * bsn; o.nz = -nx * bsn + nz * bcs;
  // the touch: the point of the box nearest the car's middle, held to the car's own box
  const qx = clamp(lx, -bx, bx), qz = clamp(lz, -bz, bz);
  o.px = cx + qx * bcs + qz * bsn; o.pz = cz - qx * bsn + qz * bcs;
  return true;
}

// A disc (a person) against an oriented box; the normal points out of the box
function discBox(x, z, r, cx, cz, bx, bz, bcs, bsn, o) {
  const dx = x - cx, dz = z - cz;
  const lx = dx * bcs - dz * bsn, lz = dx * bsn + dz * bcs;
  const qx = lx - clamp(lx, -bx, bx), qz = lz - clamp(lz, -bz, bz), d = Math.hypot(qx, qz);
  if (d >= r) return false;
  let nx, nz;
  if (d > 1e-6) { nx = qx / d; nz = qz / d; o.depth = r - d; }
  else if (bx - Math.abs(lx) <= bz - Math.abs(lz)) { nx = lx < 0 ? -1 : 1; nz = 0; o.depth = bx - Math.abs(lx) + r; }
  else { nx = 0; nz = lz < 0 ? -1 : 1; o.depth = bz - Math.abs(lz) + r; }
  o.nx = nx * bcs + nz * bsn; o.nz = -nx * bsn + nz * bcs;
  return true;
}

// A segment a -> b against an oriented box: the fraction t of the first touch, or Infinity
function segBox(ax, az, bx2, bz2, cx, cz, hx, hz, cs, sn) {
  const dx0 = ax - cx, dz0 = az - cz, dx1 = bx2 - cx, dz1 = bz2 - cz;
  const px = dx0 * cs - dz0 * sn, pz = dx0 * sn + dz0 * cs, qx = dx1 * cs - dz1 * sn, qz = dx1 * sn + dz1 * cs;
  let t0 = 0, t1 = 1;
  for (let k = 0; k < 2; k++) {
    const p = k ? pz : px, d = (k ? qz : qx) - p, h = k ? hz : hx;
    if (Math.abs(d) < 1e-9) { if (Math.abs(p) > h) return Infinity; continue; }
    const t = (-h - p) / d, u = (h - p) / d;
    t0 = Math.max(t0, Math.min(t, u)); t1 = Math.min(t1, Math.max(t, u));
    if (t0 > t1) return Infinity;
  }
  return t0;
}

// A segment against a circle: the fraction of the first touch, or Infinity
function segCircle(ax, az, bx, bz, ox, oz, r) {
  const dx = bx - ax, dz = bz - az, fx = ax - ox, fz = az - oz;
  const a = dx * dx + dz * dz, b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - r * r;
  if (c <= 0) return 0;
  const disc = b * b - 4 * a * c;
  if (a < 1e-12 || disc < 0) return Infinity;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : Infinity;
}

// ---------------------------------------------------------------------------------------------------- the world
// trees, poles: [{ x, z, height }] (the sites of street-details.js, and the signal heads)
// near(x, z, r): the colliders round a point (controllers.nearColliders); blockers: traffic.blockers; left: the cars
// the player left; traffic: { cars, buses } for the lines of fire; shore(z): { west, east } of the map's strip
function createSolids({ trees = [], poles = [], near = () => [], blockers = [], left = [], traffic = null, shore = null, bounds = null, onBreak = () => {}, onImpact = () => {} } = {}) {
  const nT = trees.length, nP = poles.length, n = nT + nP;
  const px = new Float32Array(n), pz = new Float32Array(n), pr = new Float32Array(n), ph = new Float32Array(n), py = new Float32Array(n);
  const down = new Uint8Array(n); // 1: the pole is down
  for (let i = 0; i < nT; i++) { px[i] = trees[i].x; pz[i] = trees[i].z; py[i] = trees[i].y || 0; ph[i] = trees[i].height || 8; pr[i] = trunkRadius(ph[i]); }
  for (let i = 0; i < nP; i++) { const j = nT + i; px[j] = poles[i].x; pz[j] = poles[i].z; py[j] = poles[i].y || 0; ph[j] = poles[i].height || 3.4; pr[j] = 0.1; }
  const grid = makeGrid(px, pz, n);
  const hits = new Int32Array(96);
  const cand = []; // the colliders gathered for the frame
  const broken = [];

  // The points within r of (x, z): their numbers into `hits`
  function points(x, z, r) {
    let k = 0;
    const ix0 = Math.floor((x - r - grid.minX) / CELL), ix1 = Math.floor((x + r - grid.minX) / CELL);
    const iz0 = Math.floor((z - r - grid.minZ) / CELL), iz1 = Math.floor((z + r - grid.minZ) / CELL);
    for (let iz = Math.max(0, iz0); iz <= Math.min(grid.h - 1, iz1); iz++) {
      for (let ix = Math.max(0, ix0); ix <= Math.min(grid.w - 1, ix1); ix++) {
        const c = ix + iz * grid.w;
        for (let s = grid.start[c]; s < grid.start[c + 1] && k < hits.length; s++) {
          const i = grid.items[s];
          if (!down[i]) hits[k++] = i;
        }
      }
    }
    return k;
  }

  // What one car remembers of its knocks, to tell a new blow from a car held against a wall
  const tracker = () => ({ lastVn: 0, touching: false, hold: 0, t: 0, last: -9, hit: { vn: 0, x: 0, z: 0, nx: 0, nz: 0, kind: '', col: null, soft: false } });
  const state = { breaks: 0, me: tracker() };

  // Pull the colliders near the car for the whole frame, once
  function gather(x, z, r) {
    cand.length = 0;
    const list = near(x, z, r);
    for (let i = 0; i < list.length; i++) cand.push(list[i]);
    return cand.length;
  }

  // What the thing does to the car's velocity. n points from the thing to the car; (px, pz) is the touch; mass: how
  // heavy the thing is next to the car (Infinity: it does not move); ov: the thing's own velocity.
  // Returns the speed into it (m/s), the share of the car's momentum the thing takes is given back in `give`.
  const give = { x: 0, z: 0 };
  function respond(c, nx, nz, tx, tz, kind, mass, ovx, ovz, along) {
    const sin = Math.sin(c.heading), cos = Math.cos(c.heading);
    const wx = sin * c.speed + (c.vx || 0) - ovx, wz = cos * c.speed + (c.vz || 0) - ovz;
    const vn = -(wx * nx + wz * nz);
    give.x = give.z = 0;
    if (vn <= 0) return vn;
    const K = KINDS[kind] || KINDS.wall;
    const share = Number.isFinite(mass) ? mass / (mass + 1) : 1; // the car's side of the impulse
    const jn = (1 + K.e) * vn * share;
    // the scrape: what is along the thing is held back by friction, not by more than the push
    const t1x = -nz, t1z = nx;
    const vt = wx * t1x + wz * t1z;
    const jt = clamp(vt, -K.mu * jn, K.mu * jn);
    const dvx = nx * jn - t1x * jt, dvz = nz * jn - t1z * jt;
    give.x = -dvx * (1 - share) / (share || 1); give.z = -dvz * (1 - share) / (share || 1);
    let nwx = wx + dvx + ovx, nwz = wz + dvz + ovz;
    // turned by where it was struck
    const rx = tx - c.position.x, rz = tz - c.position.z;
    const torque = rz * dvx - rx * dvz;
    c.angularVel = clamp((c.angularVel || 0) + torque * 0.2, -3.2, 3.2);
    // a shallow scrape swings the car along the wall: the heading follows what is left of the speed
    const tang = Math.abs(vt) - jt * Math.sign(vt || 1);
    if (along && vn < Math.abs(vt) * 2.5 && Math.abs(vt) > 2.5) {
      const dir = vt > 0 ? 1 : -1;
      const want = Math.atan2(t1x * dir, t1z * dir);
      const err = wrap(want - c.heading);
      const toward = Math.abs(err) < Math.PI / 2 ? err : wrap(err + Math.PI);
      if (Math.abs(toward) < 1.25) c.heading += toward * Math.min(1, along);
    }
    // back into the car's own terms: along its heading, and the rest
    const s2 = Math.sin(c.heading), c2 = Math.cos(c.heading);
    c.speed = nwx * s2 + nwz * c2;
    c.vx = nwx - s2 * c.speed; c.vz = nwz - c2 * c.speed;
    void tang;
    return vn;
  }

  function record(tr, vn, x, z, nx, nz, kind, col, soft = false) {
    const h = tr.hit;
    if (vn > h.vn) { h.vn = vn; h.x = x; h.z = z; h.nx = nx; h.nz = nz; h.kind = kind; h.col = col; h.soft = soft; }
  }

  // A light thing is broken: out of everything's way (its box is lifted out of reach of every height test)
  function breakIt(c, nx, nz, vn) {
    if (!c.__y) c.__y = [c.minY ?? 0, c.maxY];
    broken.push(c);
    c.__lean = 0;
    c.minY = c.maxY = 1e6;
    state.breaks++;
    if (typeof c.onBreak === 'function') c.onBreak(c, -nx, -nz, vn); // a thing that knows how to vanish or fall by itself
    onBreak(c, -nx, -nz, vn);
  }

  // One piece of the frame: push the car out of what it is in, and answer
  function resolveCar(c, dt, tr = state.me) {
    const hull = c.hull || HULL;
    const hx = hull.hx, hz = hull.hz;
    const along = Math.min(1, dt * 40);
    let touched = false, leaned = false;
    for (let pass = 0; pass < 3; pass++) {
      let any = false;
      const sin = Math.sin(c.heading), cos = Math.cos(c.heading);
      const x = c.position.x, z = c.position.z, y = c.position.y;
      const ext = Math.abs(cos) * hx + Math.abs(sin) * hz, ext2 = Math.abs(sin) * hx + Math.abs(cos) * hz;
      // the houses, the parked cars, the light things
      for (let i = 0; i < cand.length; i++) {
        const b = cand[i];
        if (y >= b.maxY || y + BODY_TOP <= (b.minY ?? 0)) continue;
        if (x + ext <= b.minX || x - ext >= b.maxX || z + ext2 <= b.minZ || z - ext2 >= b.maxZ) continue;
        const o = b.obb;
        const cs = o ? o.cs : 1, sn = o ? o.sn : 0;
        const bx = o ? o.hx : (b.maxX - b.minX) * 0.5, bz = o ? o.hz : (b.maxZ - b.minZ) * 0.5;
        const cx = o ? o.cx : (b.minX + b.maxX) * 0.5, cz = o ? o.cz : (b.minZ + b.maxZ) * 0.5;
        if (!carBox(x, z, hx, hz, sin, cos, cx, cz, bx, bz, cs, sn, contact)) continue;
        const { nx, nz, depth, px: tx, pz: tz } = contact;
        const soft = b.soft === true;
        if (soft) {
          // approach speed first: a light thing that is hit hard enough breaks, and slows the car a little
          const vn = -((sin * c.speed + (c.vx || 0)) * nx + (cos * c.speed + (c.vz || 0)) * nz);
          // hemmed in there is no room for a run-up: what a car leans on with its engine for half a second gives way too
          // (without a break: brushes minutes apart do not add up)
          if (Math.abs(tr.t - (b.__leanAt ?? -9)) > 0.15) b.__lean = 0;
          if (c.pushing && vn > 0 && !leaned) { b.__lean += dt; b.__leanAt = tr.t; leaned = true; }
          const limit = b.__lean > 0.5 ? 0 : BREAKS[b.kind] ?? 5;
          if (vn >= limit) {
            const take = vn * (SOFTER[b.kind] ?? ABSORB);
            const s2 = Math.sin(c.heading), c2 = Math.cos(c.heading);
            const wx = s2 * c.speed + (c.vx || 0) + nx * take, wz = c2 * c.speed + (c.vz || 0) + nz * take;
            c.speed = wx * s2 + wz * c2; c.vx = wx - s2 * c.speed; c.vz = wz - c2 * c.speed;
            c.angularVel = clamp((c.angularVel || 0) + ((tz - z) * nx - (tx - x) * nz) * vn * 0.02, -1.2, 1.2);
            record(tr, vn * (b.kind in SOFTER ? 0.2 : 0.55), tx, tz, nx, nz, b.kind || 'pole', b, true);
            breakIt(b, nx, nz, vn);
            touched = true;
            continue;
          }
        }
        c.position.x += nx * (depth + GAP); c.position.z += nz * (depth + GAP);
        const kind = b.kind === 'parked' || b.parked ? 'parked' : b.kind && KINDS[b.kind] ? b.kind : 'wall';
        const vn = respond(c, nx, nz, tx, tz, kind, Infinity, 0, 0, along);
        if (vn > 0) record(tr, vn, tx, tz, nx, nz, soft ? (b.kind || 'bin') : 'wall', b, soft);
        any = touched = true;
        break; // the car has moved: look again from the start
      }
      if (any) continue;
      // the trunks and the poles
      const reach = Math.max(hx, hz) + 0.7;
      const k = points(x, z, reach);
      for (let q = 0; q < k && !any; q++) {
        const i = hits[q];
        if (y > py[i] + ph[i] || y < py[i] - 3) continue; // on a deck above it, or in a cutting below
        if (!carCircle(x, z, hx, hz, sin, cos, px[i], pz[i], pr[i], contact)) continue;
        const { nx, nz, depth, px: tx, pz: tz } = contact;
        c.position.x += nx * (depth + GAP); c.position.z += nz * (depth + GAP);
        const vn = respond(c, nx, nz, tx, tz, i < nT ? 'tree' : 'pole', Infinity, 0, 0, along * 0.6);
        if (vn > 0) record(tr, vn, tx, tz, nx, nz, i < nT ? 'tree' : 'pole', null);
        any = touched = true;
      }
      if (any) continue;
      // the cars and trams standing or moving in the street
      for (let i = 0; i < blockers.length && !any; i++) {
        const b = blockers[i];
        if ((b.body && b.body === c.body) || (b.owner && b.owner === c)) continue;
        if (Math.abs(b.x - x) > b.halfL + hz + 1 || Math.abs(b.z - z) > b.halfL + hz + 1) continue;
        const bs = Math.sin(b.yaw), bc = Math.cos(b.yaw);
        if (!carBox(x, z, hx, hz, sin, cos, b.x, b.z, b.halfW, b.halfL, bc, bs, contact)) continue;
        const { nx, nz, depth, px: tx, pz: tz } = contact;
        const heavy = b.mass ?? (b.halfL > 4 ? Infinity : 1);
        const share = Number.isFinite(heavy) ? 0.5 : 1;
        c.position.x += nx * (depth + GAP) * share; c.position.z += nz * (depth + GAP) * share;
        if (share < 1) { b.x -= nx * (depth + GAP) * 0.5; b.z -= nz * (depth + GAP) * 0.5; if (b.body) { b.body.x = b.x; b.body.z = b.z; } }
        const vn = respond(c, nx, nz, tx, tz, 'car', heavy, b.vx || 0, b.vz || 0, along * 0.5);
        if (vn > 0) {
          record(tr, vn, tx, tz, nx, nz, 'car', null);
          if (b.body && Number.isFinite(heavy)) { b.body.vx = (b.body.vx || 0) + give.x; b.body.vz = (b.body.vz || 0) + give.z; b.body.spin = (b.body.spin || 0) + clamp(((tz - b.z) * -nx + (tx - b.x) * nz) * vn * 0.04, -2, 2); }
        }
        any = touched = true;
      }
      if (!any) break;
    }
    // the map's edge: a wall of its own, slid along
    if (shore && bounds) {
      const s = shore(c.position.z), m = 8;
      const lo = Math.max(bounds.minX, s.west + m), hi = Math.min(bounds.maxX, s.east - m);
      const edge = (sx, nx) => { const vn = respond(c, nx, 0, c.position.x, c.position.z, 'edge', Infinity, 0, 0, along); void sx; if (vn > 2) record(tr, vn * 0.4, c.position.x, c.position.z, nx, 0, 'wall', null); };
      if (c.position.x < lo) { c.position.x = lo + GAP; edge(lo, 1); touched = true; }
      else if (c.position.x > hi) { c.position.x = hi - GAP; edge(hi, -1); touched = true; }
      const zlo = bounds.minZ + 30, zhi = bounds.maxZ;
      if (c.position.z < zlo) { c.position.z = zlo + GAP; const vn = respond(c, 0, 1, c.position.x, c.position.z, 'edge', Infinity, 0, 0, along); void vn; touched = true; }
      else if (c.position.z > zhi) { c.position.z = zhi - GAP; respond(c, 0, -1, c.position.x, c.position.z, 'edge', Infinity, 0, 0, along); touched = true; }
    }
    return touched;
  }

  // Once per frame, after the pieces: what was the hardest knock, and was it a new one? { vn, x, z, nx, nz, kind, soft }
  // or null. A car that stays pressed against a wall does not knock again and again; a harder blow does.
  function flush(dt, touched, tr = state.me) {
    tr.t += dt;
    const h = tr.hit;
    let out = null;
    if (h.vn >= 1.1) {
      // a new blow: after half a second clear of everything, or a harder one than the last (a scrape does not knock
      // every few frames; neither does a car pressed against a wall)
      const fresh = tr.t - tr.last > 0.5 || h.vn > tr.lastVn * 1.7 + 1;
      if (fresh) { out = h; tr.lastVn = h.vn; }
      else if (h.vn > tr.lastVn) tr.lastVn = h.vn;
    }
    if (touched) tr.last = tr.t;
    else if (tr.t - tr.last > 0.5) tr.lastVn = 0;
    tr.touching = touched;
    return out;
  }
  function clearHit(tr = state.me) { const h = tr.hit; h.vn = 0; h.col = null; }

  // A person (a disc) is pushed out of what stands in the way; returns true if it moved. `from`: where it came from
  function resolveDisc(pos, r, y = 0) {
    let moved = false;
    for (let pass = 0; pass < 3; pass++) {
      let any = false;
      const list = near(pos.x, pos.z, r + 2);
      for (let i = 0; i < list.length && !any; i++) {
        const b = list[i];
        if (y >= b.maxY || y + 1.8 <= (b.minY ?? 0)) continue;
        if (pos.x + r <= b.minX || pos.x - r >= b.maxX || pos.z + r <= b.minZ || pos.z - r >= b.maxZ) continue;
        const o = b.obb;
        if (!discBox(pos.x, pos.z, r, o ? o.cx : (b.minX + b.maxX) * 0.5, o ? o.cz : (b.minZ + b.maxZ) * 0.5, o ? o.hx : (b.maxX - b.minX) * 0.5, o ? o.hz : (b.maxZ - b.minZ) * 0.5, o ? o.cs : 1, o ? o.sn : 0, contact)) continue;
        pos.x += contact.nx * (contact.depth + GAP); pos.z += contact.nz * (contact.depth + GAP);
        any = moved = true;
      }
      if (!any) {
        const k = points(pos.x, pos.z, r + 0.7);
        for (let q = 0; q < k && !any; q++) {
          const i = hits[q];
          const dx = pos.x - px[i], dz = pos.z - pz[i], d = Math.hypot(dx, dz), m = r + pr[i];
          if (d >= m) continue;
          const nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0;
          pos.x += nx * (m - d + GAP); pos.z += nz * (m - d + GAP);
          any = moved = true;
        }
      }
      if (!any) {
        for (let i = 0; i < blockers.length && !any; i++) {
          const b = blockers[i];
          if (Math.abs(b.x - pos.x) > b.halfL + r + 1 || Math.abs(b.z - pos.z) > b.halfL + r + 1) continue;
          if (!discBox(pos.x, pos.z, r, b.x, b.z, b.halfW, b.halfL, Math.cos(b.yaw), Math.sin(b.yaw), contact)) continue;
          pos.x += contact.nx * (contact.depth + GAP); pos.z += contact.nz * (contact.depth + GAP);
          any = moved = true;
        }
      }
      if (!any) break;
    }
    return moved;
  }

  // The first thing a line of fire or of sight meets between a and b at height y: its fraction, or Infinity.
  // Houses and the like (colliders) are looked at by sight.js on its own; this is what it did not know: the trunks,
  // the poles, the cars in the street, the cars the player left.
  function firstHit(ax, az, bx, bz, y, out) {
    let best = Infinity, what = '';
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) return Infinity;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, reach = len / 2 + 1;
    const k = points(mx, mz, reach);
    for (let q = 0; q < k; q++) {
      const i = hits[q];
      const rel = y - py[i];
      if (rel > ph[i] + 0.1 || rel < -3) continue; // over a pole's top, or on another level: the shot passes
      const t = segCircle(ax, az, bx, bz, px[i], pz[i], pr[i]);
      if (t < best) { best = t; what = i < nT ? 'tree' : 'pole'; }
    }
    for (let i = 0; i < blockers.length; i++) {
      const b = blockers[i];
      if (Math.abs(b.x - mx) > reach + b.halfL || Math.abs(b.z - mz) > reach + b.halfL) continue;
      const t = segBox(ax, az, bx, bz, b.x, b.z, b.halfW, b.halfL, Math.cos(b.yaw), Math.sin(b.yaw));
      if (t < best) { best = t; what = 'car'; }
    }
    if (traffic) {
      for (const list of [traffic.cars, traffic.buses]) {
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const v = list[i];
          if (!v.edge || Math.abs(v.x - mx) > reach + 6 || Math.abs(v.z - mz) > reach + 6) continue;
          const yaw = v.yaw + (v.yawOffset || 0);
          const t = segBox(ax, az, bx, bz, v.x, v.z, v.halfWidth, v.half, Math.cos(yaw), Math.sin(yaw));
          if (t < best) { best = t; what = 'car'; }
        }
      }
    }
    if (out) { out.t = best; out.what = what; }
    return best;
  }

  // The camera: when a house is between it and the player it swings round the player to the nearest side that is
  // clear (a car against a wall is seen from the side or from the front), and if there is none, comes in along the line,
  // and up to look down over the wall
  const cam = { k: 1, a: 0 };
  let camList = null;
  function camHit(tx, ty, tz, px, py, pz) {
    let best = 1;
    for (let i = 0; i < camList.length; i++) {
      const b = camList[i];
      if (b.soft || b.parked) continue; // a bin is no wall for the eye
      const o = b.obb;
      const cx = o ? o.cx : (b.minX + b.maxX) * 0.5, cz = o ? o.cz : (b.minZ + b.maxZ) * 0.5;
      const t = segBox(tx, tz, px, pz, cx, cz, (o ? o.hx : (b.maxX - b.minX) * 0.5) + 0.35, (o ? o.hz : (b.maxZ - b.minZ) * 0.5) + 0.35, o ? o.cs : 1, o ? o.sn : 0);
      if (!(t < best)) continue;
      const yh = ty + (py - ty) * Math.max(t, 0); // the height of the line where it meets the wall
      if (yh > b.maxY + 0.3 || yh < (b.minY ?? 0) - 0.3) continue;
      best = t;
    }
    return best;
  }
  const SWING = [0.55, -0.55, 1.1, -1.1, 1.7, -1.7, 2.4, -2.4];
  function clipCamera(pos, target, dt) {
    const dx = pos.x - target.x, dz = pos.z - target.z, dy = pos.y - target.y;
    const d = Math.hypot(dx, dz);
    if (d < 0.5) return false;
    camList = near(target.x, target.z, d + 3);
    const at = (a) => { const c = Math.cos(a), s = Math.sin(a); return camHit(target.x, target.y, target.z, target.x + dx * c - dz * s, pos.y, target.z + dx * s + dz * c); };
    // where would it like to be: straight behind if that is clear, else the nearest clear angle, else the least blocked
    let angle = 0, t = at(0);
    if (t < 1) {
      let best = t, bestA = 0, free = false;
      for (let i = 0; i < SWING.length; i++) { const u = at(SWING[i]); if (u >= 1) { angle = SWING[i]; t = 1; free = true; break; } if (u > best) { best = u; bestA = SWING[i]; } }
      if (!free) { angle = bestA; t = best; }
    }
    // swings quickly into a clear place, lets go slowly
    const rate = Math.abs(angle) > Math.abs(cam.a) ? 7 : 2.2;
    cam.a += (angle - cam.a) * (1 - Math.exp(-dt * rate));
    if (Math.abs(cam.a) < 0.01 && angle === 0) cam.a = 0;
    // and along the line for what is left of the wall in the way, at the angle it is at now
    const tNow = cam.a === 0 ? (angle === 0 ? t : at(0)) : at(cam.a);
    const want = tNow < 1 ? Math.max(Math.min(1, 0.9 / d), tNow - 0.45 / d) : 1;
    cam.k = want < cam.k ? want : cam.k + (want - cam.k) * (1 - Math.exp(-dt * 3));
    if (cam.k > 0.999 && cam.a === 0) { cam.k = 1; return false; }
    const c = Math.cos(cam.a), s = Math.sin(cam.a), lift = (1 - cam.k) * Math.min(6.5, d * 0.85);
    pos.x = target.x + (dx * c - dz * s) * cam.k; pos.z = target.z + (dx * s + dz * c) * cam.k; pos.y += lift;
    return true;
  }

  // New job: what was broken is whole again
  function reset() {
    for (const c of broken) if (c.__y) { c.minY = c.__y[0]; c.maxY = c.__y[1]; }
    broken.length = 0;
    down.fill(0);
    state.me = tracker(); state.breaks = 0; cam.k = 1; cam.a = 0;
  }

  // Knock a point solid over for good (a pole that has been hit by a heavy thing)
  function fell(i) { down[i] = 1; }

  return { cam, resolveCar, gather, flush, clearHit, tracker, resolveDisc, firstHit, clipCamera, reset, fell, points, hits, state, count: { trees: nT, poles: nP }, broken, grid, trunkRadius };
}

export { createSolids, carBox, carCircle, discBox, segBox, segCircle, trunkRadius, makeGrid, KINDS, BREAKS, HULL, CELL };
