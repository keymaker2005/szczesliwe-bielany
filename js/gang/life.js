// js/gang/life.js
// The people and the animals of the open ground, the ones places.js marked spots for: a group under the stair
// entrance, two at the shop, a smoker on a balcony, a woman with a pram, a child on the playground; pigeons on the
// pavements and dogs by the doors; paper blown along the street, steam from manholes, smoke from chimneys.
// One shared pool near the player (the spots wake up within ~90 m and go to sleep beyond ~125 m), so the cost does not
// depend on the size of the district. They get out of the way: of a car coming at them on the pavement, of shots.

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PersonCrowd, PersonRig, PersonRagdoll } from '../pedestrians.js';
import { footing } from './people.js';
import { wakeOrder, makeRoom } from './rules.js';
import { surfaceY } from '../bridges.js';
import { LOW, NIGHT } from '../quality.js';

const MAX_PEOPLE = LOW ? 16 : 30, MAX_PIGEONS = 36, MAX_DOGS = 4, MAX_PAPER = 14, MAX_PRAMS = 6;
const WAKE = 92, SLEEP = 128, CELL = 64;
const RUN = 4.8;
const rnd = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const key = (x, z) => Math.floor(x / CELL) * 100000 + Math.floor(z / CELL);
const bucket = (map, k) => map.get(k) || map.set(k, []).get(k);

// A little model out of coloured boxes: one geometry, one draw
function model(list) {
  return mergeGeometries(list.map(([geo, hex]) => {
    const g = geo.toNonIndexed();
    const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    g.deleteAttribute('uv');
    return g;
  }), false);
}
const bx = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

class Life {
  // places: what buildPlaces gave back ({ spots, sites }); dressing: what buildDressing gave back ({ chimneys })
  constructor(scene, { places, dressing, controllers, fx, low = false }) {
    Object.assign(this, { controllers, fx, scene, low });
    // at night: somebody at the night bus, a few under the stairs, a smoker; no prams, no children, no pigeons
    const late = { klatka: 0.16, przystanek: 0.3, balkon: 0.5, sklep: 0.12 };
    this.spots = (places?.spots || []).filter((s) => !NIGHT || rnd(s.x, s.z) < (late[s.t] || 0)).map((s) => ({ ...s, n: NIGHT ? Math.min(2, s.n) : s.n }));
    // someone by the benches and the bins of the dressing (js/gang/dressing.js)
    const near = (m, kind, p, off, turn) => {
      for (let i = 0; i + 15 < m.length; i += 16) {
        if (rnd(i, 17) > p) continue;
        const x = m[i + 12], z = m[i + 14], yaw = Math.atan2(m[i + 8], m[i + 10]), a = off * (rnd(i, 18) < 0.5 ? 1 : -1);
        const px = kind === 'lawka' ? x + Math.cos(yaw) * a : x + Math.sin(yaw) * off, pz = kind === 'lawka' ? z - Math.sin(yaw) * a : z + Math.cos(yaw) * off;
        this.spots.push({ t: kind, x: px, z: pz, y: footing(null, px, pz), yaw: yaw + turn, n: 1 });
      }
    };
    near(dressing?.benches || [], 'lawka', NIGHT ? 0.05 : 0.3, 1.1, 0);
    near(dressing?.bins || [], 'smietnik', 0.12, 1.5, Math.PI);
    this.sites = places?.sites || { pigeons: [], dogs: [], manholes: [] };
    this.grid = new Map();
    for (const s of this.spots) { s.dead = false; s.on = false; bucket(this.grid, key(s.x, s.z)).push(s); }
    this.pigeonGrid = new Map();
    if (!NIGHT) for (const p of this.sites.pigeons) bucket(this.pigeonGrid, key(p[0], p[1])).push(p);
    this.steam = new Map();
    for (const p of this.sites.manholes) bucket(this.steam, key(p[0], p[1])).push(p);
    this.smoke = new Map();
    const ch = dressing?.chimneys || [];
    for (let i = 0; i + 15 < ch.length; i += 16) if (rnd(i, 3) < 0.45) bucket(this.smoke, key(ch[i + 12], ch[i + 14])).push([ch[i + 12], ch[i + 13] + 1.5, ch[i + 14]]);

    this.crowd = new PersonCrowd(MAX_PEOPLE, { farDistance: 40 });
    this.crowd.meshes.forEach((m) => scene.add(m));
    this.people = Array.from({ length: MAX_PEOPLE }, (_, i) => ({ i, on: false, rig: null }));
    this.shots = 0; this.tick = 0; this.t = 0;
    this.build(scene);
  }

  // ------------------------------------------------------------------ animals and scraps
  build(scene) {
    const mesh = (name, geo, n) => {
      const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9 }), n);
      m.name = name; m.frustumCulled = false; m.castShadow = false; m.count = 1; // one (degenerate) instance, so the pipeline compiles up front
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(m);
      return m;
    };
    this.pigeonMesh = mesh('LifePigeons', model([[bx(0.11, 0.1, 0.22, 0, 0.1, 0), 0x74777c], [bx(0.07, 0.07, 0.07, 0, 0.18, 0.12), 0x5a5d64], [bx(0.5, 0.012, 0.14, 0, 0.14, -0.02), 0x8a8d90], [bx(0.07, 0.02, 0.1, 0, 0.1, -0.15), 0x55585c], [bx(0.02, 0.06, 0.02, -0.025, 0.03, 0), 0xb08070], [bx(0.02, 0.06, 0.02, 0.025, 0.03, 0), 0xb08070]]), MAX_PIGEONS);
    this.dogMesh = mesh('LifeDogs', model([[bx(0.26, 0.28, 0.62, 0, 0.5, 0), 0x6a5236], [bx(0.18, 0.2, 0.22, 0, 0.62, 0.38), 0x5d472e], [bx(0.07, 0.07, 0.1, 0, 0.58, 0.52), 0x1c1a18], [bx(0.1, 0.09, 0.04, -0.07, 0.75, 0.33), 0x3d2e1e], [bx(0.1, 0.09, 0.04, 0.07, 0.75, 0.33), 0x3d2e1e], [bx(0.05, 0.05, 0.3, 0, 0.58, -0.43), 0x6a5236],
      ...[[-0.09, 0.22], [0.09, 0.22], [-0.09, -0.22], [0.09, -0.22]].map(([x, z]) => [bx(0.07, 0.36, 0.07, x, 0.18, z), 0x5d472e])]), MAX_DOGS);
    this.pramMesh = mesh('LifePrams', model([[bx(0.56, 0.3, 0.9, 0, 0.55, 0), 0x3a3f4a], [bx(0.56, 0.4, 0.05, 0, 0.9, -0.42), 0x2f343e], [bx(0.5, 0.04, 0.04, 0, 1.0, -0.62), 0x1a1b1d], [bx(0.45, 0.12, 0.6, 0, 0.74, 0.05), 0x8a6a4a],
      ...[[-0.27, 0.34], [0.27, 0.34], [-0.27, -0.34], [0.27, -0.34]].map(([x, z]) => [bx(0.04, 0.3, 0.3, x, 0.17, z), 0x141516])]), MAX_PRAMS);
    // scraps of newspaper along the street: flat, tumbling
    this.paperMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.26, 0.34).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: 0xcfc8b2, roughness: 0.95, side: THREE.DoubleSide }), MAX_PAPER);
    this.paperMesh.name = 'LifePaper'; this.paperMesh.frustumCulled = false; this.paperMesh.castShadow = false;
    this.paperMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.paperMesh);
    this.pigeons = Array.from({ length: MAX_PIGEONS }, () => ({ on: false }));
    this.dogs = Array.from({ length: MAX_DOGS }, () => ({ on: false }));
    this.paper = Array.from({ length: MAX_PAPER }, (_, i) => ({ x: 0, y: -50, z: 0, vx: 0, vz: 0, spin: rnd(i, 1) * 6, rot: 0, lift: 0, i }));
    this.prams = [];
    this.o = new THREE.Object3D();
  }

  // ------------------------------------------------------------------ people
  person(spot, k, x, z, yaw, extra = {}) {
    const slot = this.people.find((p) => !p.on);
    if (!slot) return null;
    const r = rnd(spot.x * 3.1 + k, spot.z);
    const female = spot.t === 'wozek' || (spot.t === 'plac' && k === 0) || r < 0.4;
    const child = spot.t === 'plac' && k === 1;
    slot.rig = new PersonRig({ seed: spot.x * 0.37 + spot.z * 0.11 + k * 5.3, female, scale: child ? 0.62 : 0.94 + rnd(r, 2) * 0.14, girth: 0.92 + rnd(r, 3) * 0.24, hair: female ? 0.35 + rnd(r, 4) * 0.5 : rnd(r, 4) * 0.25 });
    const y = spot.y;
    slot.ground = spot.t === 'balkon' ? () => y : footing;
    Object.assign(slot, { on: true, spot, x, z, yaw, base: yaw, state: 'idle', turn: 1 + rnd(r, 5) * 4, ragdoll: null, gone: 0, fleeFrom: null, walk: 0, pace: 0, pram: null, ...extra });
    slot.rig.reset(x, z, yaw, slot.ground);
    return slot;
  }

  wake(spot) {
    const n = spot.n;
    if (this.people.filter((p) => !p.on).length < n) return false;
    spot.on = true; spot.people = [];
    const s = Math.sin(spot.yaw), c = Math.cos(spot.yaw); // the way they look; across it the local x
    for (let k = 0; k < n; k++) {
      let x = spot.x, z = spot.z, yaw = spot.yaw, extra = {};
      if (spot.t === 'klatka') { const a = (k / n) * Math.PI * 2 + rnd(spot.x, 2); x += Math.cos(a) * 0.85; z += Math.sin(a) * 0.85; yaw = Math.atan2(spot.x - x, spot.z - z) + (rnd(k, spot.z) - 0.5) * 0.7; }
      else if (spot.t === 'sklep' || spot.t === 'kiosk' || spot.t === 'przystanek') { const off = (k - (n - 1) / 2) * 1.1; x += c * off; z -= s * off; yaw += Math.PI + (rnd(k, spot.x) - 0.5) * 0.9; if (spot.t === 'przystanek') yaw = spot.yaw + (k % 2 ? 0.5 : -0.5); }
      else if (spot.t === 'plac') x += c * (k * 1.2 - 0.6);
      else if (spot.t === 'boisko') { const a = (k / n) * Math.PI * 2; x += Math.cos(a) * 5; z += Math.sin(a) * 5; yaw = Math.atan2(spot.x - x, spot.z - z); }
      else if (spot.t === 'spacer') { extra = { walk: 1, dir: rnd(spot.x, 5) < 0.5 ? 1 : -1, home: [spot.x, spot.z], span: 14, pace: 1.15 + rnd(spot.z, k) * 0.05 }; x += s * k * 0.75; z += c * k * 0.75; }
      else if (spot.t === 'wozek') extra = { walk: 1, dir: 1, home: [spot.x, spot.z], span: 7 };
      const p = this.person(spot, k, x, z, yaw, extra);
      if (!p) break;
      if (spot.t === 'wozek') this.prams.push(p);
      spot.people.push(p);
    }
    return true;
  }

  sleep(spot) {
    spot.on = false;
    for (const p of spot.people || []) {
      if (p.spot !== spot || !p.on) continue; // the pool has given the body to another spot since
      if (p.state === 'flee' || p.state === 'dead') spot.dead = true; // those who ran away do not come back
      this.prams = this.prams.filter((q) => q !== p);
      p.on = false;
    }
    spot.people = [];
  }

  hurt(p, v, vx, vz, game) {
    p.state = 'dead'; p.gone = 0;
    p.ragdoll = new PersonRagdoll(p.rig, { x: (vx / v) * v * 0.8, y: 1.4 + v * 0.1, z: (vz / v) * v * 0.8 }, (x, z) => footing(null, x, z));
    game.ranOver();
  }

  reset() {
    for (const s of this.active || []) this.sleep(s);
    for (const s of this.spots) s.dead = false;
    for (const p of this.people) p.on = false;
    for (const b of this.pigeons) b.on = false;
    for (const d of this.dogs) d.on = false;
    for (const l of this.sites.pigeons) { l.flock = null; l.until = 0; }
    this.active = []; this.prams = [];
  }

  // is there room at (nx, nz) for a person
  room(nx, nz) {
    for (const c of this.controllers.nearColliders(nx, nz, 2)) {
      if (c.soft) continue;
      if (c.obb) {
        const o = c.obb, dx = nx - o.cx, dz = nz - o.cz, lx = dx * o.cs - dz * o.sn, lz = dx * o.sn + dz * o.cs;
        if (Math.abs(lx) < o.hx + 0.3 && Math.abs(lz) < o.hz + 0.3) return false;
      } else if (nx > c.minX - 0.3 && nx < c.maxX + 0.3 && nz > c.minZ - 0.3 && nz < c.maxZ + 0.3) return false;
    }
    return true;
  }

  step(p, dx, dz, speed, dt) {
    const L = Math.hypot(dx, dz) || 1, nx = p.x + (dx / L) * speed * dt, nz = p.z + (dz / L) * speed * dt;
    if (!this.room(nx, nz)) return false;
    p.x = nx; p.z = nz;
    return true;
  }

  scare(p, fx, fz, why) {
    if (p.state === 'dead' || p.state === 'flee') return;
    Object.assign(p, { state: 'flee', fleeFrom: [fx, fz], panic: 4 + Math.random() * 4, why, react: 0.12 + Math.random() * 0.4, walk: 0 }); // a beat before they run
  }

  // ------------------------------------------------------------------ every frame
  update(dt, game) {
    dt = Math.min(dt, 0.1);
    this.t += dt;
    if (game.played < (this.lastPlayed ?? 0) - 1) this.reset(); // a new run: everybody is back where they were
    this.lastPlayed = game.played;
    const probe = game.probe(), me = probe.position, inCar = !probe.onFoot;
    const sp = Math.hypot(probe.wx, probe.wz), shot = game.shots !== this.shots;
    this.shots = game.shots;
    const sin = Math.sin(probe.heading), cos = Math.cos(probe.heading);
    // which spots wake and sleep (a coarse look, a few times a second); smoke and steam
    this.tick -= dt;
    if (this.tick <= 0) {
      this.tick = 0.3;
      this.active = (this.active || []).filter((s) => s.on);
      for (const s of this.active) if (Math.hypot(s.x - me.x, s.z - me.z) > SLEEP) this.sleep(s);
      const cx = Math.floor(me.x / CELL), cz = Math.floor(me.z / CELL), R = Math.ceil(WAKE / CELL), near = [];
      for (let ix = cx - R; ix <= cx + R; ix++) for (let iz = cz - R; iz <= cz + R; iz++) {
        for (const s of this.grid.get(ix * 100000 + iz) || []) near.push(s);
        this.ambient(ix * 100000 + iz, me);
      }
      // the nearest first; when the pool is full, the ones far away make room for the ones near
      for (const [d, s] of wakeOrder(near, me.x, me.z, { wake: WAKE, min: 28, max: 8 })) {
        let ok = this.wake(s);
        if (!ok) {
          const far = makeRoom(this.active.filter((q) => q.on), me.x, me.z, d, 25);
          if (far) { this.sleep(far); ok = this.wake(s); }
        }
        if (ok) this.active.push(s); else break;
      }
    }
    this.crowd.begin();
    for (const p of this.people) {
      if (!p.on) continue;
      const dx = p.x - me.x, dz = p.z - me.z, d = Math.hypot(dx, dz);
      if (p.state === 'dead') {
        p.ragdoll.step(dt); p.gone += dt;
        this.crowd.add(p.rig, d);
        if (p.gone > 14 || d > SLEEP + 20) p.on = false;
        continue;
      }
      if (inCar && sp > 4) { // a car at them: out of its way, or under it
        const ahead = -dx * sin - dz * cos, side = -dz * sin + dx * cos;
        if (Math.abs(ahead) < 2.45 && Math.abs(side) < 1.15 && sp > 4.5) { this.hurt(p, sp, probe.wx, probe.wz, game); this.crowd.add(p.rig, d); continue; }
        if (ahead > -1 && ahead < 8 + sp * 1.1 && Math.abs(side) < 4.5 + sp * 0.1) this.scare(p, me.x + probe.wx * 0.3, me.z + probe.wz * 0.3, 'car');
      }
      if (shot && d < 55) this.scare(p, me.x, me.z, 'shot');
      if (p.state === 'flee') {
        p.react -= dt; p.panic -= dt;
        if (p.react <= 0) {
          let ax = p.x - p.fleeFrom[0], az = p.z - p.fleeFrom[1];
          if (p.why === 'car') { // across the car's way, not along it
            const side = ax * cos - az * sin;
            ax = cos * Math.sign(side || 1); az = -sin * Math.sign(side || 1);
          }
          const L = Math.hypot(ax, az) || 1;
          ax /= L; az /= L;
          if (!this.step(p, ax, az, RUN, dt) && !this.step(p, -az, ax, RUN, dt)) this.step(p, az, -ax, RUN, dt);
          p.yaw = Math.atan2(ax, az);
          if (p.panic <= 0 && d > 30) { p.state = 'idle'; p.base = p.yaw; p.turn = 3; }
          if (d > SLEEP + 10) { p.on = false; continue; }
        }
      } else if (p.walk) { // a woman with a pram, or anybody on the pavement, back and forth
        const ux = Math.cos(p.spot.yaw), uz = -Math.sin(p.spot.yaw), along = (p.x - p.home[0]) * ux + (p.z - p.home[1]) * uz;
        if (along * p.dir > p.span) p.dir = -p.dir;
        if (!this.step(p, ux * p.dir, uz * p.dir, p.pace || 0.95, dt)) p.dir = -p.dir;
        p.yaw = Math.atan2(ux * p.dir, uz * p.dir);
      } else {
        p.turn -= dt;
        if (p.turn <= 0) { p.turn = 2 + Math.random() * 5; p.yaw = p.base + (Math.random() - 0.5) * 1.3; }
        if (p.spot.t === 'balkon' && Math.random() < dt * 0.35) this.fx.puff(p.x + Math.sin(p.yaw) * 0.25, p.spot.y + 1.45, p.z + Math.cos(p.yaw) * 0.25, { tone: 0.85, size: 0.1, grow: 0.5, dens: 0.18, life: 1.8, vy: 0.35 });
      }
      p.rig.update(dt, p.x, p.z, p.yaw, p.ground, null, 0, d < 70);
      this.crowd.add(p.rig, d);
    }
    this.crowd.end();
    this.critters(dt, me, probe, sp, inCar, shot);
  }

  // smoke and steam in one cell around the player
  ambient(k, me) {
    for (const [x, y, z] of this.smoke.get(k) || []) {
      if (Math.random() < 0.04 && Math.hypot(x - me.x, z - me.z) < 100) this.fx.puff(x, y, z, { tone: 0.6, size: 0.5, grow: 1.1, dens: 0.16, life: 3.4, vy: 1.0, vx: 0.6, vz: 0.2 });
    }
    for (const [x, z] of this.steam.get(k) || []) {
      if (Math.random() < 0.4 && Math.hypot(x - me.x, z - me.z) < 55) this.fx.puff(x, surfaceY(x, z) + 0.1, z, { tone: 0.9, size: 0.35, grow: 1.5, dens: 0.2, life: 2.4, vy: 1.2 });
    }
  }

  critters(dt, me, probe, sp, inCar, shot) {
    const o = this.o;
    // pigeons: sit and peck; a car (or a shot) near, they go up in a clatter and come down further on
    if (this.t - (this.pigeonAt ?? -9) > 0.6) {
      this.pigeonAt = this.t;
      for (let ix = Math.floor(me.x / CELL) - 1; ix <= Math.floor(me.x / CELL) + 1; ix++) for (let iz = Math.floor(me.z / CELL) - 1; iz <= Math.floor(me.z / CELL) + 1; iz++) {
        for (const site of this.pigeonGrid.get(ix * 100000 + iz) || []) {
          if (site.flock && site.flock.some((b) => b.on && b.site === site)) continue;
          const d = Math.hypot(site[0] - me.x, site[1] - me.z);
          if (d > 85 || d < 25 || (site.until || 0) > this.t) continue;
          const birds = this.pigeons.filter((b) => !b.on).slice(0, 4 + Math.floor(rnd(site[0], site[1]) * 3));
          site.flock = birds;
          birds.forEach((b, k) => Object.assign(b, { on: true, site, x: site[0] + (rnd(k, site[0]) - 0.5) * 2.4, z: site[1] + (rnd(k, site[1]) - 0.5) * 2.4, y: surfaceY(site[0], site[1]) + 0.05, state: 'sit', yaw: rnd(k, 9) * 6.28, ph: rnd(k, 3) * 6, vx: 0, vy: 0, vz: 0, life: 0, delay: 0 }));
        }
      }
    }
    let n = 0;
    for (const b of this.pigeons) {
      if (!b.on) continue;
      const d = Math.hypot(b.x - me.x, b.z - me.z);
      if (b.state === 'sit') {
        if (d < (inCar && sp > 3 ? 12 + sp : 7.5) || (shot && d < 45)) {
          const ax = b.x - me.x, az = b.z - me.z, L = Math.hypot(ax, az) || 1;
          Object.assign(b, { state: 'fly', vx: (ax / L) * 5 + (Math.random() - 0.5) * 3, vz: (az / L) * 5 + (Math.random() - 0.5) * 3, vy: 3.5 + Math.random() * 2, life: 0, delay: Math.random() * 0.25 });
        } else if (d > SLEEP + 15) { b.on = false; continue; }
        b.ph += dt * 6;
      } else {
        b.life += dt;
        if (b.life > b.delay) {
          b.x += b.vx * dt; b.z += b.vz * dt; b.y += b.vy * dt;
          b.vy -= dt * (b.life > 1.4 ? 5.5 : 1.3);
          b.yaw = Math.atan2(b.vx, b.vz);
          const g = surfaceY(b.x, b.z) + 0.1;
          if (b.y <= g && b.life > 1) { b.y = g; b.state = 'sit'; b.site.until = this.t + 4; }
          else if (b.life > 6) { b.on = false; b.site.until = this.t + 25; continue; }
        }
        b.ph += dt * 30;
      }
      const fly = b.state === 'fly' && b.life > b.delay;
      o.position.set(b.x, b.y, b.z);
      o.rotation.set(fly ? -0.25 : Math.max(0, Math.sin(b.ph) * 0.5), b.yaw, 0);
      o.scale.set(fly ? 0.7 + 0.5 * Math.abs(Math.sin(b.ph)) : 0.7, fly ? 1 : 0.9, 1);
      o.updateMatrix();
      this.pigeonMesh.setMatrixAt(n++, o.matrix);
    }
    this.pigeonMesh.count = n;
    this.pigeonMesh.instanceMatrix.needsUpdate = true;

    // dogs: nose down by the door; a car near and they run
    if (this.t - (this.dogAt ?? -9) > 1) {
      this.dogAt = this.t;
      for (const s of this.sites.dogs) {
        if (s.dog?.on) continue;
        const d = Math.hypot(s[0] - me.x, s[1] - me.z);
        if (d > 80 || d < 22) continue;
        const dog = this.dogs.find((q) => !q.on);
        if (!dog) break;
        Object.assign(dog, { on: true, site: s, x: s[0], z: s[1], yaw: Math.random() * 6.28, state: 'idle', t: 1, ph: 0, v: 0 });
        s.dog = dog;
      }
    }
    n = 0;
    for (const g of this.dogs) {
      if (!g.on) continue;
      const dx = g.x - me.x, dz = g.z - me.z, d = Math.hypot(dx, dz);
      if (d > SLEEP + 10) { g.on = false; continue; }
      if (g.state !== 'run' && ((shot && d < 50) || (inCar && sp > 4 && d < 16 + sp * 0.5))) { g.state = 'run'; g.t = 5; g.yaw = Math.atan2(dx, dz); }
      if (g.state === 'run') {
        g.t -= dt; g.v = 6.2;
        if (g.t <= 0) { g.state = 'idle'; g.t = 2; g.v = 0; }
      } else {
        g.t -= dt;
        if (g.t <= 0) { g.t = 1.5 + Math.random() * 3; g.v = Math.random() < 0.5 ? 0 : 1.1; g.yaw += (Math.random() - 0.5) * 2.2; }
        if (Math.hypot(g.x - g.site[0], g.z - g.site[1]) > 6) g.yaw = Math.atan2(g.site[0] - g.x, g.site[1] - g.z);
      }
      const nx = g.x + Math.sin(g.yaw) * g.v * dt, nz = g.z + Math.cos(g.yaw) * g.v * dt;
      if (this.room(nx, nz)) { g.x = nx; g.z = nz; } else g.yaw += 1.6;
      g.ph += dt * (g.v > 3 ? 16 : 7);
      o.position.set(g.x, surfaceY(g.x, g.z) + (g.v > 3 ? Math.abs(Math.sin(g.ph)) * 0.08 : 0), g.z);
      o.rotation.set(0, g.yaw, g.v > 0.5 ? Math.sin(g.ph) * 0.06 : 0); o.scale.set(1, 1, 1);
      o.updateMatrix();
      this.dogMesh.setMatrixAt(n++, o.matrix);
    }
    this.dogMesh.count = n;
    this.dogMesh.instanceMatrix.needsUpdate = true;

    // the prams go ahead of the women who push them
    n = 0;
    for (const p of this.prams) {
      if (!p.on || p.state === 'dead' || n >= MAX_PRAMS) continue;
      o.position.set(p.x + Math.sin(p.yaw) * 0.85, surfaceY(p.x, p.z) + 0.03, p.z + Math.cos(p.yaw) * 0.85);
      o.rotation.set(0, p.yaw, 0); o.scale.set(1, 1, 1);
      o.updateMatrix();
      this.pramMesh.setMatrixAt(n++, o.matrix);
    }
    this.pramMesh.count = n;
    this.pramMesh.instanceMatrix.needsUpdate = true;

    // paper: blown along the street, thrown up by a passing car
    for (const q of this.paper) {
      if (Math.hypot(q.x - me.x, q.z - me.z) > 46 || q.y < -10) {
        const a = Math.random() * 6.28, r = 12 + Math.random() * 30;
        q.x = me.x + Math.cos(a) * r; q.z = me.z + Math.sin(a) * r; q.y = surfaceY(q.x, q.z) + 0.05; q.vx = 1.8 + Math.random(); q.vz = 0.6 * (Math.random() - 0.3); q.lift = 0;
      }
      if (inCar && sp > 5 && Math.hypot(q.x - me.x, q.z - me.z) < 5) { q.lift = 2.2 + Math.random() * 2; q.vx += probe.wx * 0.4; q.vz += probe.wz * 0.4; }
      q.lift = Math.max(-3, q.lift - dt * 5);
      const g = surfaceY(q.x, q.z) + 0.04;
      q.y = Math.max(g, q.y + q.lift * dt);
      q.vx += (2 - q.vx) * dt * 0.5; q.vz += (0.2 - q.vz) * dt * 0.5;
      q.x += q.vx * dt; q.z += q.vz * dt;
      const up = q.y > g + 0.06;
      q.rot += dt * (up ? 6 : 0.4);
      o.position.set(q.x, q.y, q.z); o.rotation.set(up ? q.rot : 0, q.spin + q.rot * 0.2, 0); o.scale.set(1, 1, 1);
      o.updateMatrix();
      this.paperMesh.setMatrixAt(q.i, o.matrix);
    }
    this.paperMesh.count = MAX_PAPER;
    this.paperMesh.instanceMatrix.needsUpdate = true;
  }
}

export { Life };
