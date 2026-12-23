// js/gang/people.js
// The people of the job: hired guns at the drop, the driver thrown out of a car. Bodies are the pedestrians' rigs
// (js/pedestrians.js); whoever is shot or run over goes limp (PersonRagdoll). The player's own arm is raised here too.

import * as THREE from 'three/webgpu';
import { PersonCrowd, PersonRig, PersonRagdoll, PERSON_BONES as BONE } from '../pedestrians.js';
import { surfaceY } from '../bridges.js';
import { ISLAND_BOUNDS, blockAt } from '../city-config.js';
import { hitChance } from './rules.js';
import { blocked } from './sight.js';

const MAX = 8, ABDUCTION = 0.14;
const up = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);
const _q = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qz = new THREE.Quaternion(), _v = new THREE.Vector3(), _d = new THREE.Vector3(), _sh = new THREE.Vector3(), _el = new THREE.Vector3();

const footing = (_, x, z) => surfaceY(x, z) + (blockAt(x, z) ? ISLAND_BOUNDS.sidewalkHeight : 0);

function pistol() {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardNodeMaterial({ color: 0x141517, roughness: 0.4, metalness: 0.6 });
  const slide = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.036, 0.19), m), grip = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.11, 0.045), m);
  slide.position.set(0, 0.03, 0.06); grip.position.set(0, -0.03, 0); grip.rotation.x = 0.2;
  g.add(slide, grip);
  g.visible = false;
  return g;
}

// Raise the right arm of a posed rig towards a point; puts the pistol in the hand and gives back the muzzle
function aimArm(rig, target, gun, muzzle) {
  const a = rig.pose, o = BONE.CHEST * 8, s = rig.s;
  _q.set(a[o], a[o + 1], a[o + 2], a[o + 3]);
  _sh.copy(rig.bind[BONE.UPPER_ARM_R]).multiplyScalar(s).applyQuaternion(_q).add(_v.set(a[o + 4], a[o + 5], a[o + 6]));
  _d.subVectors(target, _sh).normalize();
  const twist = _qz.setFromAxisAngle(AZ, ABDUCTION); // the arm hangs a little out from the body in the bind pose
  _qa.copy(rig.basis(_v.copy(_d).negate(), up, new THREE.Quaternion())).multiply(twist);
  rig.writeBone(BONE.UPPER_ARM_R, _qa, _sh);
  _el.copy(_sh).addScaledVector(_d, 0.3 * s);
  rig.writeBone(BONE.FOREARM_R, _qa, _el);
  gun.position.copy(_el).addScaledVector(_d, 0.33 * s);
  gun.lookAt(_v.copy(gun.position).add(_d));
  gun.visible = true;
  muzzle?.copy(gun.position).addScaledVector(_d, 0.18);
}

class People {
  constructor(scene, { controllers, fx, sounds, solids = null, onShotAt = () => {}, onDead = () => {} }) {
    Object.assign(this, { controllers, fx, sounds, solids, onShotAt, onDead });
    this.crowd = new PersonCrowd(MAX, { farDistance: 45 });
    this.crowd.meshes.forEach((m) => scene.add(m));
    this.list = Array.from({ length: MAX }, (_, i) => {
      const gun = pistol();
      scene.add(gun);
      return { i, active: false, gun, rig: new PersonRig({ seed: 11.3 + i * 5.7, scale: 1.02 + (i % 3) * 0.03, girth: 1.08 + (i % 2) * 0.1, hair: 0.05 + (i % 4) * 0.05 }) };
    });
    this.playerGun = pistol();
    scene.add(this.playerGun);
    this.muzzle = new THREE.Vector3();
  }

  clear() { for (const p of this.list) { p.active = false; p.gun.visible = false; } }
  get guns() { return this.list.filter((p) => p.active && p.kind === 'gun' && !p.dead); }

  add(kind, x, z, heading = 0) {
    const p = this.list.find((q) => !q.active);
    if (!p) return null;
    Object.assign(p, { active: true, kind, x, z, heading, hp: 100, dead: false, ragdoll: null, fight: false, speed: 0, next: 0.6 + Math.random(), side: p.i % 2 ? 1 : -1, sideFor: 1 + Math.random() * 2, age: 0, seen: false, sightAt: 0, homeX: x, homeZ: z });
    p.rig.reset(x, z, heading, footing);
    return p;
  }

  kill(p, dirX, dirZ, force = 3) {
    if (p.dead) return;
    p.dead = true;
    p.gun.visible = false;
    p.ragdoll = new PersonRagdoll(p.rig, { x: dirX * force, y: 1.4 + force * 0.12, z: dirZ * force }, (x, z) => footing(null, x, z));
    this.onDead(p);
  }

  hit(p, points, dirX, dirZ) {
    p.hp -= points;
    p.fight = true;
    if (p.hp <= 0) this.kill(p, dirX, dirZ);
  }

  walk(p, dx, dz, speed, dt) {
    const L = Math.hypot(dx, dz) || 1;
    const pos = this._pos ??= new THREE.Vector3();
    pos.set(p.x + (dx / L) * speed * dt, surfaceY(p.x, p.z), p.z + (dz / L) * speed * dt);
    // the walls hold the people too, and the trunks, the poles and the cars standing in the street: a person is a
    // disc, pushed out of what it walks into, so that it slides along a wall instead of going through
    if (this.solids) {
      this.solids.resolveDisc(pos, 0.36, pos.y);
      p.x = pos.x; p.z = pos.z;
      return;
    }
    for (const c of this.controllers.nearColliders(pos.x, pos.z, 2)) {
      if (pos.x > c.minX - 0.3 && pos.x < c.maxX + 0.3 && pos.z > c.minZ - 0.3 && pos.z < c.maxZ + 0.3 && !c.obb) return;
      if (c.obb && Math.hypot(c.obb.cx - pos.x, c.obb.cz - pos.z) < 0.6) return;
    }
    p.x = pos.x; p.z = pos.z;
  }

  // player: { position, heading, wx, wz, onFoot }
  update(dt, player) {
    this.crowd.begin();
    for (const p of this.list) {
      if (!p.active) continue;
      p.age += dt;
      const dx = player.position.x - p.x, dz = player.position.z - p.z, d = Math.hypot(dx, dz);
      if (p.ragdoll) {
        p.ragdoll.step(dt);
        this.crowd.add(p.rig, d);
        if (d > 160) p.active = false;
        continue;
      }
      // run over
      const v = Math.hypot(player.wx, player.wz);
      if (!player.onFoot && v > 4) {
        const s = Math.sin(player.heading), c = Math.cos(player.heading);
        const ahead = -dx * s - dz * c, side = -dz * s + dx * c;
        if (Math.abs(ahead) < 2.45 && Math.abs(side) < 1.15) {
          this.kill(p, player.wx / v, player.wz / v, v * 0.8);
          this.sounds.thud();
          p.ranOver = true;
          this.crowd.add(p.rig, d);
          continue;
        }
      }
      if (p.kind === 'driver') { // thrown out of the car: runs
        const v2 = p.age < 0.7 ? 0 : 4.6;
        this.walk(p, -dx, -dz, v2, dt);
        p.heading = Math.atan2(-dx, -dz);
        if (d > 90) { p.active = false; continue; }
      } else if (p.kind === 'pasazer') { // out of the boot: stretches, then off to the others
        const tx = p.to.x - p.x, tz = p.to.z - p.z;
        if (p.age > 1.3 && Math.hypot(tx, tz) > 1.4) { p.heading = Math.atan2(tx, tz); this.walk(p, tx, tz, 1.5, dt); }
      } else if (p.kind === 'czeka') { // whoever waits: turns to the car that comes
        if (d < 60) p.heading = Math.atan2(dx, dz);
      } else if (p.kind === 'owner') { // after his car, as long as his breath lasts
        p.heading = Math.atan2(dx, dz);
        if (p.age < 13 && d > 2.2) this.walk(p, dx, dz, Math.min(5.8, 2 + p.age * 3), dt);
        if (d > 140) { p.active = false; continue; }
      } else if (p.fight) {
        p.heading = Math.atan2(dx, dz);
        p.sideFor -= dt;
        if (p.sideFor <= 0) { p.side = -p.side; p.sideFor = 0.9 + Math.random() * 1.8; }
        const close = d > 16 ? 1 : d < 7 ? -1 : 0;
        const s = Math.sin(p.heading), c = Math.cos(p.heading);
        const mx = s * close + c * p.side * 0.8, mz = c * close - s * p.side * 0.8;
        const far = Math.hypot(p.x - p.homeX, p.z - p.homeZ) > 26;
        this.walk(p, far ? p.homeX - p.x : mx, far ? p.homeZ - p.z : mz, 2.3, dt);
      }
      p.rig.update(dt, p.x, p.z, p.heading, footing, null, 0, true);
      if (p.kind === 'gun' && p.fight) {
        const at = _v.set(player.position.x, player.position.y + (player.onFoot ? 1.25 : 0.95), player.position.z).clone();
        aimArm(p.rig, at, p.gun, this.muzzle);
        p.sightAt -= dt;
        if (p.sightAt <= 0) { p.sightAt = 0.3; p.seen = d < 60 && !blocked(this.controllers, p, player.position); }
        p.next -= dt;
        if (p.next <= 0 && p.seen) {
          p.next = 0.85 + Math.random() * 0.95;
          const hit = Math.random() < hitChance(d, v, 0.5);
          if (!hit) at.add(new THREE.Vector3((Math.random() - 0.5) * 2.4, (Math.random() - 0.3) * 1.2, (Math.random() - 0.5) * 2.4));
          this.fx.shot(this.muzzle, at);
          this.sounds.shot(d);
          if (hit) this.onShotAt(p, d);
        }
      } else if (p.kind === 'gun') p.gun.visible = false;
      this.crowd.add(p.rig, d);
    }
    this.crowd.end();
  }
}

export { People, aimArm, footing };
