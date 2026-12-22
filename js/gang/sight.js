// js/gang/sight.js
// Lines of sight between the houses: does a straight line from a to b (points { x, z }, `y` its height) run into a
// wall? The walls are the oriented boxes the car bumps into (controllers.js nearColliders), and what solids.js adds:
// trunks, poles, cars standing in the street.

function crosses(c, ax, az, bx, bz) {
  const o = c.obb;
  const cs = o ? o.cs : 1, sn = o ? o.sn : 0;
  const cx = o ? o.cx : (c.minX + c.maxX) / 2, cz = o ? o.cz : (c.minZ + c.maxZ) / 2;
  const hx = o ? o.hx : (c.maxX - c.minX) / 2, hz = o ? o.hz : (c.maxZ - c.minZ) / 2;
  const local = (x, z) => [(x - cx) * cs - (z - cz) * sn, (x - cx) * sn + (z - cz) * cs];
  const [px, pz] = local(ax, az), [qx, qz] = local(bx, bz);
  let t0 = 0, t1 = 1;
  for (const [p, d, h] of [[px, qx - px, hx], [pz, qz - pz, hz]]) {
    if (Math.abs(d) < 1e-9) { if (Math.abs(p) > h) return false; continue; }
    const a = (-h - p) / d, b = (h - p) / d;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
    if (t0 > t1) return false;
  }
  return true;
}

function blocked(controllers, a, b, y = 1.2) {
  if (controllers.solids && controllers.solids.firstHit(a.x, a.z, b.x, b.z, y) < 1) return true;
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  // walk the line in 40 m stretches, so that only the walls near it are looked at
  const n = Math.max(1, Math.ceil(d / 40));
  for (let i = 0; i < n; i++) {
    const mx = a.x + ((b.x - a.x) * (i + 0.5)) / n, mz = a.z + ((b.z - a.z) * (i + 0.5)) / n;
    for (const c of controllers.nearColliders(mx, mz, d / n / 2 + 2)) {
      if (y >= c.maxY || y <= (c.minY ?? 0)) continue;
      if (crosses(c, a.x, a.z, b.x, b.z)) return true;
    }
  }
  return false;
}

// How far along a -> b (points { x, y, z }) a shot goes before it meets something: the fraction, 1 for nothing.
// Light things (colliders marked soft) do not stop it; a bullet goes through a bin.
function trace(controllers, a, b) {
  const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
  if (d < 1e-6) return 1;
  let best = 1;
  const n = Math.max(1, Math.ceil(d / 40));
  for (let i = 0; i < n; i++) {
    const mx = a.x + (dx * (i + 0.5)) / n, mz = a.z + (dz * (i + 0.5)) / n;
    for (const c of controllers.nearColliders(mx, mz, d / n / 2 + 2)) {
      const y = a.y + (b.y - a.y) * 0.5;
      if (c.soft || y >= c.maxY || y <= (c.minY ?? 0)) continue;
      const t = hitFraction(c, a.x, a.z, b.x, b.z);
      if (t < best) best = t;
    }
  }
  const s = controllers.solids;
  if (s) { const t = s.firstHit(a.x, a.z, b.x, b.z, a.y, null); if (t < best) best = t; }
  return best;
}

// The first fraction of a -> b inside the box c, or Infinity (the slab test of `crosses`, with the number kept)
function hitFraction(c, ax, az, bx, bz) {
  const o = c.obb;
  const cs = o ? o.cs : 1, sn = o ? o.sn : 0;
  const cx = o ? o.cx : (c.minX + c.maxX) / 2, cz = o ? o.cz : (c.minZ + c.maxZ) / 2;
  const hx = o ? o.hx : (c.maxX - c.minX) / 2, hz = o ? o.hz : (c.maxZ - c.minZ) / 2;
  const px = (ax - cx) * cs - (az - cz) * sn, pz = (ax - cx) * sn + (az - cz) * cs;
  const qx = (bx - cx) * cs - (bz - cz) * sn, qz = (bx - cx) * sn + (bz - cz) * cs;
  let t0 = 0, t1 = 1;
  for (const [p, d, h] of [[px, qx - px, hx], [pz, qz - pz, hz]]) {
    if (Math.abs(d) < 1e-9) { if (Math.abs(p) > h) return Infinity; continue; }
    const t = (-h - p) / d, u = (h - p) / d;
    t0 = Math.max(t0, Math.min(t, u)); t1 = Math.min(t1, Math.max(t, u));
    if (t0 > t1) return Infinity;
  }
  return t0;
}

export { crosses, blocked, trace, hitFraction };
