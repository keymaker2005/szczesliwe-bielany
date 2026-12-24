// js/gang/patrol.js
// Patrols that hunt the player: they come along the streets, take the last stretch straight at you, ram, box you in
// and arrest whoever stands still next to them. They drive with the player's own physics (js/gang/drive.js), so
// what stops you stops them: walls, traffic, a good corner on the handbrake.

import * as THREE from 'three/webgpu';
import { findRoute, nearestOnStreet } from '../gps-route.js';
import { surfaceY, deckPose } from '../bridges.js';
import { groundPose } from '../terrain.js';
import { collisionBody, buildingContact } from '../controllers.js';
import { drive, TUNE } from './drive.js';
import { createKanciak, dent, SILVER } from './car-model.js';
import { blocked } from './sight.js';
import { clamp, knockDamage } from './rules.js';
import { NIGHT } from '../quality.js';

const MAX = 3;
const TUNE_COP = { ...TUNE, top: 29, power: 9.6, yaw: 1.9, grip: 8.5 };
const CATCH = { range: 8.5, speed: 1.5, hold: 3.4 }; // m, m/s, s: standing still next to a patrol
const LOST = 330; // m: a patrol this far off gives up and another one turns up nearer
const wrap = (a) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;

const rubber = () => new THREE.MeshStandardNodeMaterial({ color: 0x141516, roughness: 0.85 });
function wheels(group) {
  const geo = new THREE.CylinderGeometry(0.34, 0.34, 0.2, 14).rotateZ(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(0.17, 0.17, 0.215, 8).rotateZ(Math.PI / 2);
  const mat = rubber(), steel = new THREE.MeshStandardNodeMaterial({ color: 0x8c8f91, roughness: 0.5, metalness: 0.5 });
  return [[-0.8, 1.38, true], [0.8, 1.38, true], [-0.8, -1.38, false], [0.8, -1.38, false]].map(([x, z, front]) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.34, z);
    const spin = new THREE.Group();
    const tyre = new THREE.Mesh(geo, mat);
    tyre.castShadow = true;
    spin.add(tyre, new THREE.Mesh(hub, steel));
    pivot.add(spin);
    group.add(pivot);
    return { pivot, spin, front };
  });
}

class Patrols {
  constructor(scene, { controllers, traffic, fx, solids = null, onRam = () => {}, onDown = () => {}, onCrash = () => {},
    max = MAX, range = 95, make = (i) => createKanciak({ paint: SILVER, plate: `HPZ ${210 + i * 7}`, police: true }) }) {
    Object.assign(this, { controllers, traffic, fx, solids, onRam, onDown, onCrash, range }); // range: m, how far they see
    this.list = Array.from({ length: max }, (_, i) => {
      const mesh = new THREE.Group();
      const body = make(i);
      mesh.add(body.group);
      const w = wheels(mesh);
      mesh.visible = false;
      scene.add(mesh);
      return {
        i, mesh, body, wheels: w, type: 'patrol', active: false, post: false, past: false, position: new THREE.Vector3(0, -50, 0), heading: 0, speed: 0, vx: 0, vz: 0,
        steerAngle: 0, yawRate: 0, angularVel: 0, slip: 0, hp: 100, track: solids ? solids.tracker() : null, stuck: 0, back: 0, routeAt: 0, route: null, k: 0, seen: false, sightAt: 0, spin: 0, down: false, downFor: 0,
      };
    });
    const on = new THREE.Color(0x2a6bff).multiplyScalar(3), off = new THREE.Color(0x0b1a40);
    this.lampColours = [on, off];
    // at night their lamps light the street: the headlights of each, and the blue of the nearest on the walls
    if (NIGHT) {
      for (const p of this.list) { const s = new THREE.SpotLight(0xf4f1e4, 420, 34, 0.42, 0.8, 1.8); s.position.set(0, 0.75, 2.2); s.target.position.set(0, -0.4, 14); p.mesh.add(s, s.target); }
      this.blue = new THREE.PointLight(0x2f62ff, 0, 38, 1.5);
      this.blue.position.y = -500;
      scene.add(this.blue);
    }
    this.wanted = 0;
    this.hold = 0;
    this.catchHold = CATCH.hold;
    this.tune = TUNE_COP;
    this.shaken = 0.9; // s one of them needs after a hit
  }

  get active() { return this.list.filter((p) => p.active); }
  get hunting() { return this.list.filter((p) => p.active && !p.down && !p.post); }
  get posts() { return this.list.filter((p) => p.active && !p.down && p.post); }

  // A patrol that stands at the kerb and watches the street until something makes it look up
  stand({ x, z, heading }) {
    const p = this.list.find((q) => !q.active);
    if (!p) return null;
    Object.assign(p, { active: true, post: true, past: false, down: false, downFor: 0, hp: 100, heading, speed: 0, vx: 0, vz: 0, yawRate: 0, angularVel: 0, steerAngle: 0, stuck: 0, back: 0, route: null, k: 2, routeAt: 0, seen: false, sightAt: 0 });
    p.position.set(x, surfaceY(x, z), z);
    p.mesh.visible = true;
    this.place(p, 0);
    return p;
  }
  wake(p) { p.post = false; p.routeAt = 0; }

  clear() {
    for (const p of this.list) { p.active = p.post = false; p.mesh.visible = false; p.position.y = -50; }
    this.hold = 0;
    this.known = null;
  }

  // A patrol turns up on a street 90-170 m from the player, out of their sight, facing them; ahead: on their way
  spawn(player, { ahead = false } = {}) {
    const p = this.list.find((q) => !q.active) || this.list.find((q) => q.down && q.downFor > 12);
    if (!p) return null;
    for (let tries = 0; tries < 30; tries++) {
      const a = ahead ? player.heading + (Math.random() - 0.5) * 1.1 : player.heading + Math.PI + (Math.random() - 0.5) * 3.4;
      const d = 90 + Math.random() * 80;
      const s = nearestOnStreet(player.position.x + Math.sin(a) * d, player.position.z + Math.cos(a) * d);
      if (!s || s.d > 40) continue;
      const gap = Math.hypot(s.x - player.position.x, s.z - player.position.z);
      if (gap < 70 || gap > 200) continue;
      if (tries < 20 && !blocked(this.controllers, s, player.position)) continue;
      const route = findRoute(s.x, s.z, player.position.x, player.position.z);
      if (!route || route.length > 420) continue;
      const q = route.pts;
      let k = 2;
      while (k + 1 < q.length && Math.hypot(q[k] - s.x, q[k + 1] - s.z) < 4) k += 2;
      Object.assign(p, {
        active: true, post: false, down: false, downFor: 0, hp: 100, speed: 9, vx: 0, vz: 0, yawRate: 0, angularVel: 0, steerAngle: 0, stuck: 0, back: 0,
        heading: Math.atan2(q[k] - s.x, q[k + 1] - s.z) || 0, route: q, k: 2, routeAt: 1.5, seen: false, sightAt: 0,
      });
      p.position.set(s.x, surfaceY(s.x, s.z), s.z);
      p.mesh.visible = true;
      return p;
    }
    return null;
  }

  // Where to steer: straight at the player close by or in plain sight, else along the streets
  aim(p, player, d, dt) {
    const goal = p.seen || d < 26 ? player.position : this.known || player.position;
    if (!p.seen && d >= 26 && this.known && Math.hypot(goal.x - p.position.x, goal.z - p.position.z) < 16) this.lookAround();
    if (d < 26 || (p.seen && d < 60)) {
      const t = Math.min(1.1, d / 38);
      return { x: player.position.x + player.wx * t, z: player.position.z + player.wz * t, direct: true };
    }
    p.routeAt -= dt;
    if (!p.route || p.routeAt <= 0) {
      const r = findRoute(p.position.x, p.position.z, goal.x, goal.z);
      p.route = r ? r.pts : null;
      p.k = 2;
      p.routeAt = 1.3 + p.i * 0.25;
    }
    const q = p.route;
    if (!q) return { x: goal.x, z: goal.z, direct: false };
    const reach = 7 + Math.abs(p.speed) * 0.42;
    while (p.k + 3 < q.length && Math.hypot(q[p.k] - p.position.x, q[p.k + 1] - p.position.z) < reach) p.k += 2;
    return { x: q[p.k], z: q[p.k + 1], direct: false };
  }

  // The speed (m/s) to go at, d m from a player who goes at `speed`
  pace(p, to, d, speed) { return to.direct ? speed + (d > 14 ? 8 : 3.5) : 24; }

  // Where they last saw you, and then somewhere near it: out of sight they search instead of knowing
  // What a job asks of them: how long they need to arrest, how fast they go
  terms({ hold = CATCH.hold, copTop = TUNE_COP.top } = {}) { this.catchHold = hold; this.tune = { ...TUNE_COP, top: copTop }; }
  tip(position) { this.known = { x: position.x, z: position.z }; }
  lookAround() {
    const a = Math.random() * Math.PI * 2, d = 50 + Math.random() * 70;
    const s = nearestOnStreet(this.known.x + Math.sin(a) * d, this.known.z + Math.cos(a) * d);
    if (s) this.known = { x: s.x, z: s.z };
  }

  hurt(p, points) {
    if (p.down) return;
    p.hp -= points;
    p.post = false;
    if (p.hp <= 0) { p.down = true; p.downFor = 0; this.onDown(p); }
  }

  // The houses, trunks and standing cars hold a patrol like they hold the player's car (solids.js)
  walls(p, dt) {
    if (this.solids) {
      this.solids.gather(p.position.x, p.position.z, 12 + Math.abs(p.speed) * dt);
      const touched = this.solids.resolveCar(p, dt, p.track);
      const hit = this.solids.flush(dt, touched, p.track);
      if (hit && hit.vn > 4) { this.bang(p, hit.x, hit.z, hit.nx, hit.nz, hit.vn); this.hurt(p, knockDamage(hit.vn) * 0.9); }
      this.solids.clearHit(p.track);
      return;
    }
    const body = collisionBody('car', 1.35, p.heading);
    const reach = Math.max(body.extX, body.extZ) + 6;
    const hit = this._hit ??= { nx: 0, nz: 0, depth: 0 };
    for (const c of this.controllers.nearColliders(p.position.x, p.position.z, reach)) {
      if (!buildingContact(c, p.position.x, p.position.y, p.position.z, body, hit)) continue;
      const { nx, nz, depth } = hit;
      p.position.x += nx * depth; p.position.z += nz * depth;
      const wx = Math.sin(p.heading) * p.speed + p.vx, wz = Math.cos(p.heading) * p.speed + p.vz;
      const vn = -(wx * nx + wz * nz);
      if (vn <= 0.5) continue;
      const head = Math.abs(Math.sin(p.heading) * nx + Math.cos(p.heading) * nz);
      p.speed *= 1 - 0.85 * head;
      p.vx += nx * vn * 0.35; p.vz += nz * vn * 0.35;
      if (vn > 4) { this.bang(p, p.position.x - nx * 1.6, p.position.z - nz * 1.6, nx, nz, vn); this.hurt(p, knockDamage(vn) * 0.9); }
    }
  }

  bang(p, x, z, nx, nz, speed) {
    const s = Math.sin(p.heading), c = Math.cos(p.heading), dx = x - p.position.x, dz = z - p.position.z;
    dent(p.body, dx * c - dz * s, 0.65, dx * s + dz * c, nx * c - nz * s, nx * s + nz * c, Math.min(0.28, speed * 0.016));
    this.onCrash(p, x, z, nx, nz, speed);
  }

  // Two cars as two discs each: push apart, trade momentum. Returns the closing speed, or 0.
  touch(a, b, massB = 0.5) {
    const D = 1.15, R = 1.92;
    let best = null;
    for (const i of [-1, 1]) for (const k of [-1, 1]) {
      const ax = a.position.x + Math.sin(a.heading) * D * i, az = a.position.z + Math.cos(a.heading) * D * i;
      const bx = b.position.x + Math.sin(b.heading) * D * k, bz = b.position.z + Math.cos(b.heading) * D * k;
      const dx = ax - bx, dz = az - bz, d = Math.hypot(dx, dz) || 1e-6;
      if (d < R && (!best || d < best.d)) best = { d, nx: dx / d, nz: dz / d, x: (ax + bx) / 2, z: (az + bz) / 2, i, k };
    }
    if (!best) return null;
    const { nx, nz, d } = best, pen = R - d;
    a.position.x += nx * pen * massB; a.position.z += nz * pen * massB;
    b.position.x -= nx * pen * (1 - massB); b.position.z -= nz * pen * (1 - massB);
    const vel = (o) => [Math.sin(o.heading) * o.speed + (o.vx || 0), Math.cos(o.heading) * o.speed + (o.vz || 0)];
    const [avx, avz] = vel(a), [bvx, bvz] = vel(b);
    const vn = (bvx - avx) * nx + (bvz - avz) * nz;
    if (vn <= 0) return { ...best, speed: 0 };
    const j = vn * 1.15;
    a.vx = (a.vx || 0) + nx * j * massB; a.vz = (a.vz || 0) + nz * j * massB;
    b.vx = (b.vx || 0) - nx * j * (1 - massB); b.vz = (b.vz || 0) - nz * j * (1 - massB);
    const side = (o, m, s) => { o.angularVel = (o.angularVel || 0) + clamp((Math.cos(o.heading) * nx - Math.sin(o.heading) * nz) * m * s * vn * 0.09, -1.6, 1.6); };
    side(a, best.i, 1); side(b, best.k, -1);
    return { ...best, speed: vn };
  }

  // player: { position, heading, wx, wz (velocity), entity (the car, or null on foot), onFoot }
  update(dt, elapsed, player) {
    let near = false, seen = false;
    for (const p of this.list) {
      if (!p.active) continue;
      const dx = player.position.x - p.position.x, dz = player.position.z - p.position.z, d = Math.hypot(dx, dz);
      const phase = Math.floor(elapsed * 7 + p.i) % 2;
      p.body.lamps?.forEach((l, i) => l.material.color.copy(this.lampColours[!p.down && (p.post ? (i + Math.floor(elapsed * 1.6)) % 2 : this.wanted && (i + phase) % 2) ? 0 : 1]));
      p.sightAt -= dt;
      if (p.sightAt <= 0) { p.sightAt = 0.22; p.seen = d < this.range && !blocked(this.controllers, p.position, player.position); }
      if (p.down) {
        p.downFor += dt;
        if (Math.random() < dt * 9) this.fx.puff(p.position.x + Math.sin(p.heading) * 1.7, p.position.y + 0.95, p.position.z + Math.cos(p.heading) * 1.7, { tone: 0.12, size: 0.5, grow: 1.4, dens: 0.4, life: 2.2, vy: 1.6 });
        if (d > 200 && p.downFor > 8) { p.active = false; p.mesh.visible = false; continue; }
        drive(p, { hand: true }, dt, TUNE_COP);
      } else {
        if (p.post && this.wanted && p.seen) this.wake(p); // it hears the radio too
        if (p.seen && !p.post) seen = true;
        if (!p.post && (d > LOST || (this.hunting.length > this.wanted && this.wanted && d > 60 && !p.seen) || (!this.wanted && d > 110 && !p.seen))) { p.active = false; p.mesh.visible = false; continue; }
        const input = { throttle: 0, steer: 0, hand: false };
        if (p.post) input.hand = true;
        else if (this.wanted) {
          const to = this.aim(p, player, d, dt);
          const err = wrap(Math.atan2(to.x - p.position.x, to.z - p.position.z) - p.heading);
          input.steer = clamp(err * 2.1, -1, 1);
          const pspeed = Math.hypot(player.wx, player.wz);
          let want = this.pace(p, to, d, pspeed);
          want = Math.min(want, this.tune.top - Math.min(22, Math.abs(err) * 21));
          if (player.onFoot && d < 13) want = 0;
          if (to.direct && pspeed < 3 && d < 7) want = 0;
          input.throttle = clamp((want - p.speed) * 0.5, -1, 1);
          if (p.daze > 0) { p.daze -= dt; input.throttle = p.speed > 1 ? -0.5 : 0; }
          if (Math.abs(err) > 1.25 && p.speed > 9) input.hand = true;
          // wedged: back out with the wheels the other way
          p.stuck = Math.abs(p.speed) < 1 && want > 3 ? p.stuck + dt : Math.max(0, p.stuck - dt * 2);
          if (p.stuck > 1.1) { p.back = 1.15; p.stuck = 0; }
          if (p.back > 0) { p.back -= dt; input.throttle = -1; input.steer *= -1; input.hand = false; }
        } else input.throttle = clamp((10 - p.speed) * 0.3, -1, 1);
        drive(p, input, dt, this.tune);
      }
      this.walls(p, dt);
      // the traffic gives way: shunted aside
      for (const c of this.traffic.cars) {
        if (!c.edge || Math.abs(c.x - p.position.x) > 6 || Math.abs(c.z - p.position.z) > 6) continue;
        const other = this._other ??= { position: { x: 0, z: 0 }, heading: 0, speed: 0, vx: 0, vz: 0, angularVel: 0 };
        Object.assign(other, { heading: c.yaw, speed: c.speed, vx: c.vx, vz: c.vz, angularVel: 0 });
        other.position.x = c.x; other.position.z = c.z;
        const t = this.touch(p, other, 0.4);
        if (t && t.speed > 0.5) {
          c.vx = clamp(other.vx, -9, 9); c.vz = clamp(other.vz, -9, 9); c.speed *= 0.5; c.yawVel += clamp(other.angularVel, -2, 2);
          if (t.speed > 4) this.bang(p, t.x, t.z, t.nx, t.nz, t.speed * 0.6);
        }
      }
      for (const q of this.list) if (q.active && q.i < p.i) this.touch(p, q);
      if (player.entity) {
        const t = this.touch(p, player.entity, p.down ? 0.8 : 0.72); // the player's car wins the shoving
        if (t && t.speed > 1.6) {
          this.bang(p, t.x, t.z, t.nx, t.nz, t.speed);
          this.hurt(p, knockDamage(t.speed) * 1.5);
          this.onRam(p, t);
          p.daze = this.shaken; // a moment to get away after every hit
        }
      }
      const slow = Math.hypot(player.wx, player.wz) < CATCH.speed;
      if (!p.down && !p.post && this.wanted && slow && d < CATCH.range && Math.abs(p.speed) < 4) near = true;
      this.place(p, dt);
    }
    if (this.blue) {
      let best = null, bd = 90;
      for (const p of this.active) { const d = Math.hypot(p.position.x - player.position.x, p.position.z - player.position.z); if (!p.down && (p.post || this.wanted) && d < bd) { bd = d; best = p; } }
      if (best) this.blue.position.set(best.position.x, best.position.y + 1.9, best.position.z);
      this.blue.intensity = best ? (best.post ? 60 : 170) * (0.25 + 0.75 * Math.abs(Math.sin(elapsed * (best.post ? 2.5 : 11)))) : 0;
    }
    this.seen = seen;
    if (seen) this.tip(player.position);
    this.hold = near ? this.hold + dt : Math.max(0, this.hold - dt * 1.6);
    return { seen, caught: this.hold > this.catchHold, holding: this.hold / this.catchHold };
  }

  place(p, dt) {
    const y = surfaceY(p.position.x, p.position.z, p.position.y);
    p.position.y = y;
    const s = Math.sin(p.heading), c = Math.cos(p.heading);
    const pose = (y - surfaceY(p.position.x, p.position.z) > 0.3 ? deckPose : groundPose)(p.position.x, p.position.z, s, c, 1.4, 0.8, this._pose ??= {});
    p.mesh.position.copy(p.position);
    p.mesh.rotation.set(pose.pitch || 0, p.heading, (pose.roll || 0) - p.steerAngle * p.speed * 0.004, 'YXZ');
    p.spin += (p.speed * dt) / 0.34;
    for (const w of p.wheels) { if (w.front) w.pivot.rotation.y = p.steerAngle; w.spin.rotation.x = p.spin; }
    if (p.slip > 3.4) for (const x of [-0.8, 0.8]) this.fx.mark(`p${p.i}${x}`, p.position.x + c * x - s * 1.38, p.position.z - s * x - c * 1.38, y);
  }
}

export { Patrols, wheels, wrap, CATCH };
