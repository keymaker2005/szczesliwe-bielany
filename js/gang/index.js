// js/gang/index.js
// Szczęśliwe Bielany 2.0: the world of the jobs. What a job is about, stage by stage, is js/gang/jobs.js.
// The city (streets, houses, traffic, walkers, map, sound mixer) is the one of 1.1. This module takes over the
// player: how the car drives and breaks, getting in and out, stealing, shooting, patrols, the job and its screen.

import * as THREE from 'three/webgpu';
import { findRoute } from '../gps-route.js';
import { surfaceY } from '../bridges.js';
import { isTypingInField, ISLAND_BOUNDS, getIslandBoundsAtZ, nearestRoads, blockAt, buildingAt } from '../city-config.js';
import { clamp, knockDamage, Heat, hitChance, clock } from './rules.js';
import { JOBS } from './jobs.js';
import { Debt, zl } from './debt.js';
import { worldOf, readHash, hashFor } from './worlds.js';
import { START_JOB, SAVER, WORLD } from '../quality.js';
import { drive } from './drive.js';
import { createKanciak, createStreetBody, spares, dent, TAIL } from './car-model.js';
import { createFx } from './fx.js';
import { Patrols, wheels, wrap } from './patrol.js';
import { Tails } from './tail.js';
import { People, aimArm } from './people.js';
import { createSounds } from './sounds.js';
import { createHud } from './hud.js';
import { createMarkers } from './markers.js';
import { blocked, trace } from './sight.js';
import { Voices, LINES } from './voices.js';
import { Pilot, pointAt } from './pilot.js';
import { NavMap, shortName } from './nav-map.js';
import { keepLoud } from './loud.js';
import { createSolids, HULL } from './solids.js';
import { beam } from './night.js';

const GUN = { rate: 0.27, clip: 12, reload: 1.35, range: 62, person: 38, car: 11 };
const CRUISE = 14.5; // m/s (52 km/h): with the traffic; faster only on the gas

const footing = (c, x, z) => c.getGroundHeight(x, z, 'person', c.entities.person.position.y); // what the hero's feet stand on

// Roadway all the way from one point to another: no kerb and no house between
function openRoad(ax, az, bx, bz) {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5);
  for (let i = 0; i <= n; i++) { const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n; if (blockAt(x, z) || buildingAt(x, z)) return false; }
  return true;
}

class Gang {
  constructor(ctx) {
    Object.assign(this, ctx); // scene, controllers, cameras, traffic, trams, audio, map, touch, marker
    this.car = this.controllers.entities.car;
    this.person = this.controllers.entities.person;
    this.person.rig.pose[this.person.rig.pose.length - 4] = 33.2; // a black jacket and jeans (the colours follow from this number)
    this.fx = createFx(this.scene);
    this.left = []; // cars the player got out of: { group, x, z, yaw, vx, vz, phys }
    // what the car runs into besides the houses: trunks, poles, cars in the street, light things that break
    this.solids = createSolids({
      trees: this.trees || [], poles: (this.poles || []).map((s) => ({ x: s.x, z: s.z, y: s.y - 3, height: 3.4 })),
      near: (x, z, r) => this.controllers.nearColliders(x, z, r),
      blockers: this.traffic.blockers, left: this.left, traffic: this.traffic,
      shore: (z) => { const s = getIslandBoundsAtZ(z); return { west: s.westX, east: s.eastX }; }, bounds: ISLAND_BOUNDS,
      onBreak: (c, dx, dz, v) => this.broke(c, dx, dz, v),
    });
    this.controllers.solids = this.solids; // sight.js looks through it
    this.sounds = createSounds(this.audio);
    this.heat = new Heat();
    let store = null; try { store = localStorage; } catch { /* then the debt lasts as long as the page */ }
    this.debt = new Debt(store, JOBS.length, readHash(location.hash).get('dlug'));
    // what was carried over is read once: opened again later, the address must not bring back an old debt or an old job
    try { history.replaceState(null, '', location.pathname + location.search + (SAVER ? '#lekko' : '')); } catch { /* a frame that may not */ }
    this.n = this.ask = START_JOB; // n: the job the city is loaded for, ask: the one the title offers
    this.hud = createHud({ minimap: document.getElementById('minimap-canvas') });
    this.voices = new Voices(this.audio, this.hud);
    this.loud = keepLoud(this.audio);
    this.voices.fetchAll([...this.job.cards, this.job.first]);
    this.pilot = new Pilot();
    this.map.guide = new NavMap(() => ({ pilot: this.leads() ? this.pilot : null, goal: this.map.waypoint, car: this.inCar, speed: this.me.speed || 0 }));
    this.markers = createMarkers({ hud: this.hud, surfaceY, camera: () => this.cameras.camera });
    this.patrols = new Patrols(this.scene, {
      controllers: this.controllers, traffic: this.traffic, fx: this.fx, solids: this.solids,
      onRam: (p, t) => this.knocked(t.speed, t.x, t.z, -t.nx, -t.nz, 'cop'),
      onDown: (p) => { this.markers.event('kill', { x: p.position.x, y: p.position.y + 1.2, z: p.position.z }); this.spawnAt = Math.max(this.spawnAt, 10); this.heat.add('copDown', true); this.log('patrol_rozbity'); this.voices.any(['p_rozbity', 'b_jeden_mniej']); },
      onCrash: (p, x, z, nx, nz, speed) => this.audio.onCollision({ a: p, b: this.traffic, kind: 'vehicle', x, y: p.position.y + 0.6, z, nx, ny: 0, nz, speed }),
    });
    // whoever follows and is not the police: only where there is a job with them
    this.tails = WORLD.jobs.some((n) => JOBS[n].id === 'ogon') ? new Tails(this.scene, {
      controllers: this.controllers, traffic: this.traffic, fx: this.fx, solids: this.solids,
      onRam: (p, t) => this.knocked(t.speed, t.x, t.z, -t.nx, -t.nz, 'tail'),
      onDown: (p) => { this.markers.event('kill', { x: p.position.x, y: p.position.y + 1.2, z: p.position.z }); this.sendAt = 14; this.log('ogon_rozbity'); this.voices.say('d_rozbity'); },
      onCrash: (p, x, z, nx, nz, speed) => this.audio.onCollision({ a: p, b: this.traffic, kind: 'vehicle', x, y: p.position.y + 0.6, z, nx, ny: 0, nz, speed }),
    }) : null;
    this.people = new People(this.scene, {
      controllers: this.controllers, fx: this.fx, sounds: this.sounds, solids: this.solids,
      onShotAt: (p) => this.shotAt(p), onDead: (p) => this.dead(p),
    });
    this.bag = this.makeBag();
    this.spares = spares(this.scene);
    this.props = new Map(); // the instanced sets of the street by the name of the thing, for hideProp
    this.scene.traverse((o) => { const k = o.isInstancedMesh && /^(?:Dressing|Places) ([\w ]+)$/.exec(o.name)?.[1]; if (k) (this.props.get(k) || this.props.set(k, []).get(k)).push(o); });
    this.events = [];
    this.input = { fire: false, hand: false, gas: false };
    this.takeOver();
    this.bindInput();
    this.reset();
  }

  // What happened in this game, for the counter to come (nothing leaves the browser in the trial)
  log(what, detail = '') {
    this.events.push([Math.round(this.played || 0), what, detail]);
    try { localStorage.setItem('bielany2-log', JSON.stringify(this.events.slice(-200))); } catch { /* storage is optional */ }
  }

  makeBag() {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.34, 0.3), new THREE.MeshStandardNodeMaterial({ color: 0x23251f, roughness: 0.9 }));
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.018, 6, 12, Math.PI), new THREE.MeshStandardNodeMaterial({ color: 0x3a3a34, roughness: 0.8 }));
    m.position.y = 0.17; h.position.y = 0.34; m.castShadow = true;
    g.add(m, h);
    g.position.y = -50;
    this.scene.add(g);
    return g;
  }

  // ------------------------------------------------------------------ the player's car and body
  takeOver() {
    const c = this.controllers, car = this.car;
    // the bodywork of 1.1 (a taxi) goes; its wheels, lamps and shadow stay
    this.stock = car.chassisPivot.children.filter((o) => o.isMesh);
    for (const o of this.stock) o.visible = false;
    this.ownBody = () => createKanciak();
    this.body = null;
    car.label = 'Auto';
    if (this.night) { // the lamps of 1.1 are two narrow spots: at night one has to see where the road goes
      const s = new THREE.SpotLight(0xfff0d2, 900, 58, 0.52, 0.75, 1.7);
      s.position.set(0, 0.95, 2.1); s.target.position.set(0, -0.5, 16);
      car.chassisPivot.add(s, s.target);
      car.mesh.add(beam());
    }
    c.updateCar = (dt) => this.driveCar(dt);
    // 1.1 keeps everybody in the street: the bicycle with its rider and the helicopter stand by, and whoever is not
    // played walks on. In 2.0 there is one hero, on foot or inside the car
    const { cyclist, helicopter } = c.entities;
    for (const o of [cyclist.mesh, cyclist.helmet, ...cyclist.riderCrowd.meshes, helicopter.mesh]) o.visible = false;
    const { mesh, crowd, rig } = this.person;
    c.poseCharacters = (dt) => {
      const p = this.person.position, foot = !this.inCar;
      mesh.visible = foot;
      if (!foot) p.copy(car.position);
      crowd.begin();
      if (foot) {
        const air = p.y - c.getGroundHeight(p.x, p.z, 'person', p.y);
        rig.update(dt, p.x, p.z, this.person.heading, footing, c, air > 0.02 ? air : 0);
        crowd.add(rig, 0);
      }
      crowd.end();
    };
    const walk = c.updatePerson.bind(c);
    c.updatePerson = (dt) => {
      if (this.target && this.target.kind === 'gun') this.strafe(dt); else walk(dt);
      const p = this.person.position;
      this.solids.resolveDisc(p, 0.48, p.y); // the trunks, the poles, the cars in the street
    };
    // knocks against houses: the city's sound first, then the damage
    const report = c.reportCollision.bind(c);
    c.reportCollision = (a, b, kind, x, y, z, nx, ny, nz, speed) => {
      report(a, b, kind, x, y, z, nx, ny, nz, speed);
      if (a === car) this.knocked(speed, x, z, nx, nz, 'wall');
    };
    this.cameras.clip = (pos, e, dt) => this.clipCamera(pos, e, dt);
    this.traffic.addCollisionWatcher((e) => { if (e.a === car) this.knocked(e.speed, e.x, e.z, e.nx, e.nz, 'car'); });
  }

  setBody(body) {
    if (this.body) this.car.chassisPivot.remove(this.body.group);
    this.body = body;
    this.car.chassisPivot.add(body.group);
  }

  driveCar(dt) {
    const c = this.car, k = this.controllers.keys;
    const analog = this.touch.available;
    let throttle = (k.forward || 0) - (k.backward || 0);
    // the stick (or W) sets a pace up to the traffic's, by how far it is pushed; the gas button (Shift) is the rest
    const gas = !!(k.boost || this.input.gas) && throttle > -0.2;
    const pace = analog ? clamp(throttle * 1.35, 0, 1) : clamp(throttle, 0, 1);
    if (gas) throttle = 1; else if (throttle > 0) throttle = analog ? Math.max(0.55, pace) : throttle; else if (analog) throttle = clamp(throttle * 1.7, -1, 0);
    const steer = clamp((k.left || 0) - (k.right || 0), -1, 1);
    const wreck = this.blacha <= 0;
    const hand = this.input.hand || (!analog && !!k.up && !this.controllers._pressedCodes.has('KeyE'));
    // The wheels go round in short steps (at most a third of a metre each), so that a long frame at speed does not
    // carry the car through a thin wall or past a trunk; each step is followed by the push out of what it is in
    const sn = Math.sin(c.heading), cs = Math.cos(c.heading);
    const speed = Math.hypot(sn * c.speed + c.vx, cs * c.speed + c.vz);
    const steps = clamp(Math.ceil((speed * dt) / 0.33), 1, 8), h = dt / steps, so = this.solids;
    const input = this._in ??= { throttle: 0, steer: 0, hand: false, limit: 0 };
    input.limit = gas ? 99 : Math.max(2.5, CRUISE * pace);
    input.throttle = wreck ? 0 : throttle; input.steer = wreck ? 0 : steer; input.hand = wreck ? true : hand;
    so.gather(c.position.x, c.position.z, 12 + speed * dt);
    c.pushing = Math.abs(input.throttle) > 0.3 && !input.hand;
    let touched = false, gained = 0;
    for (let i = 0; i < steps; i++) {
      const was = c.speed;
      drive(c, input, h);
      gained += c.speed - was;
      touched = so.resolveCar(c, h) || touched;
    }
    const acc = gained / Math.max(dt, 1e-3);
    const hit = so.flush(dt, touched);
    if (hit) this.impact(hit);
    so.clearHit();
    c.position.y = this.controllers.getGroundHeight(c.position.x, c.position.z, 'car', c.position.y);

    // the body leans on its springs, hard: these are old cars
    const p = c.chassisPivot, s = Math.sin(c.heading), co = Math.cos(c.heading);
    const side = c.vx * co - c.vz * s; // slip to the left
    const pitch = -clamp(acc / 14, -1, 1) * 0.045, roll = clamp(-c.steerAngle * c.speed * 0.0095 + side * 0.012, -0.16, 0.16);
    c.pitchVel += ((pitch - p.rotation.x) * 60 - c.pitchVel * 8.5) * dt;
    c.rollVel += ((roll - p.rotation.z) * 60 - c.rollVel * 7.5) * dt;
    p.rotation.x = clamp(p.rotation.x + c.pitchVel * dt, -0.22, 0.22);
    p.rotation.z = clamp(p.rotation.z + c.rollVel * dt, -0.26, 0.26);
    c.heaveVel += (-c.heaveY * 85 - c.heaveVel * 9) * dt;
    c.heaveY = clamp(c.heaveY + c.heaveVel * dt, -0.08, 0.14);
    p.position.y = c.heaveY;
    const braking = hand || (throttle && c.speed * throttle < -0.3);
    if (this.body.brake) this.body.brake.emissiveIntensity = braking ? 2.6 + TAIL : TAIL;
    if (this.body.carState) this.body.carState.value.x = braking ? 1 : 0;
    c.wheelSpin = (c.wheelSpin + clamp((c.speed * dt) / 0.35, -0.48, 0.48)) % (Math.PI * 2);
    for (const w of c.wheels) {
      w.tire.rotation.x = hand && !w.isFront ? w.tire.rotation.x : c.wheelSpin;
      if (w.isFront) w.steerPivot.rotation.y = c.steerAngle;
    }
    // rubber and smoke
    this.spun = throttle > 0.6 && c.speed < 6 && c.speed > -1 && !wreck ? (this.spun || 0) + dt : 0;
    const spin = this.spun > 0 && this.spun < 0.9; // a second of spinning wheels off the line
    if (c.slip > 2.8 || spin) {
      for (const x of [-0.8, 0.8]) {
        const wx = c.position.x + co * x - s * 1.38, wz = c.position.z - s * x - co * 1.38;
        this.fx.mark(`me${x}`, wx, wz, c.position.y);
        if (Math.random() < dt * (spin ? 16 : 16 + c.slip * 5)) this.fx.puff(wx, c.position.y + 0.2, wz, { tone: 0.5, size: 0.6, grow: 2.4, dens: spin ? 0.13 : 0.19, life: 1.1, vx: c.vx * 0.2, vz: c.vz * 0.2 });
      }
    }
    if (this.blacha < 38 && Math.random() < dt * (this.blacha < 12 ? 16 : 7)) {
      this.fx.puff(c.position.x + s * 1.7, c.position.y + 0.95, c.position.z + co * 1.7, { tone: this.blacha < 12 ? 0.08 : 0.55, size: 0.4, grow: 1.5, dens: 0.38, life: 1.7, vy: 1.5, vx: s * c.speed * 0.4, vz: co * c.speed * 0.4 });
    }
  }

  // Under fire on foot: facing the target, the stick moves you around it
  strafe(dt) {
    const p = this.person, k = this.controllers.keys, t = this.target;
    const want = Math.atan2(t.x - p.position.x, t.z - p.position.z);
    p.heading += wrap(want - p.heading) * Math.min(1, dt * 7);
    const run = k.boost ? 6.4 : 4.6;
    const f = (k.forward || 0) - (k.backward || 0), l = (k.left || 0) - (k.right || 0);
    const n = Math.max(1, Math.hypot(f, l)), s = Math.sin(p.heading), c = Math.cos(p.heading);
    p.position.x += ((s * f + c * l) / n) * run * dt;
    p.position.z += ((c * f - s * l) / n) * run * dt;
    p.speed = (f / n) * run;
    this.controllers.resolveHorizontalCollision(p.position, 0.48);
    const y = this.controllers.getGroundHeight(p.position.x, p.position.z, 'person', p.position.y);
    p.position.y += (y - p.position.y) * Math.min(1, dt * 14);
    p.verticalVel = 0;
  }

  // A knock of the player's car. The normal points at the car.
  knocked(speed, x, z, nx, nz, by) {
    if (this.stage === 'over' || !this.inCar) return;
    const now = this.played;
    if (now - this.lastKnock < 0.22 && speed < this.lastKnockSpeed * 1.5) return;
    this.lastKnock = now; this.lastKnockSpeed = speed;
    const points = knockDamage(speed) * (by === 'cop' ? 0.45 * (this.job.ram ?? 1) : by === 'tail' ? 0.4 : by === 'car' ? 0.6 : 0.9) * (this.job.wear ?? 1);
    if (!points) return;
    const c = this.car, s = Math.sin(c.heading), co = Math.cos(c.heading), dx = x - c.position.x, dz = z - c.position.z;
    dent(this.body, dx * co - dz * s, 0.65, dx * s + dz * co, nx * co - nz * s, nx * s + nz * co, Math.min(0.3, speed * 0.015));
    const was = this.blacha;
    this.blacha = Math.max(0, this.blacha - points);
    this.markers.event('hurt', { x, z, by: by === 'cop' ? 'cop' : 'crash' });
    for (let i = 0; i < Math.min(5, points / 4); i++) this.fx.puff(x, c.position.y + 0.6, z, { tone: 0.45, size: 0.25, grow: 1.4, dens: 0.3, life: 0.7 });
    if (by === 'car') this.heat.add('bump', this.patrols.seen);
    if (by === 'cop') this.heat.add('copRam', true);
    if (this.inPrize) this.job.knock?.(this, speed);
    if (this.stage === 'drive' && was >= 50 && this.blacha < 50 && this.blacha > 0) this.voices.say('r_urwalo');
    if (was >= 22 && this.blacha < 22 && this.blacha > 0 && !this.prize) this.voices.say('r_zlom');
    if (was > 0 && this.blacha <= 0) {
      this.log('wrak');
      if (!this.trunk) this.voices.say('b_blacha');
      this.sounds.thud();
    }
  }

  // Somebody went under the wheels: a walker of the traffic, or one of js/gang/life.js
  ranOver() {
    this.hitPeople++;
    this.heat.add('person', this.patrols.seen);
    this.blacha = Math.max(1, this.blacha - 2);
    this.sounds.thud();
    if (this.inPrize) this.job.knock?.(this, 6);
    this.voices.any(['b_lezal', 'b_zielone', 'b_wycieraczki']);
    this.voices.any(['f_debil', 'f_wariat'], { distance: 8 });
  }

  // The hardest knock of a frame, as solids.js found it: the city's own sound and damage path, the sparks, and the
  // body kicked on its springs the way a knock at 1.1 kicks it
  impact(h) {
    const c = this.car, s = Math.sin(c.heading), co = Math.cos(c.heading), v = h.vn;
    this.controllers.reportCollision(c, h.col || this.solids, 'building', h.x, c.position.y + 0.56, h.z, h.nx, 0, h.nz, v);
    if (v > 2.2) c.lastCollisionSpark = { x: h.x, y: 0.56, z: h.z, nx: h.nx, nz: h.nz, speed: v };
    const side = co * h.nx - s * h.nz;
    c.pitchVel = (c.pitchVel || 0) + (s * h.nx + co * h.nz) * Math.min(14, v) * 0.16;
    c.rollVel = (c.rollVel || 0) - side * Math.min(14, v) * 0.22;
    c.heaveVel = (c.heaveVel || 0) + Math.min(1.4, v * 0.11);
  }

  // A light thing broke under the car: it goes over, away from the car, and rings
  broke(c, dx, dz, v) {
    const o = c.obb, cx = o ? o.cx : (c.minX + c.maxX) / 2, cz = o ? o.cz : (c.minZ + c.maxZ) / 2;
    const y0 = c.__y ? c.__y[0] : 0, h = c.__y ? c.__y[1] - y0 : 2;
    if (c.kind === 'hedge') for (let i = 0; i < 5; i++) this.fx.puff(cx + (Math.random() - 0.5), y0 + 1.2, cz + (Math.random() - 0.5), { tone: 0.2, size: 0.3, grow: 1.6, dens: 0.4, life: 0.7, vy: 1.2, vx: dx * 4, vz: dz * 4 }); // leaves and twigs
    else this.fx.fall(c.kind || 'pole', cx, y0, cz, dx, dz, h, o ? Math.max(o.hx, o.hz) * 2 : Math.max(c.maxX - c.minX, c.maxZ - c.minZ));
    const away = Math.hypot(cx - this.me.position.x, cz - this.me.position.z);
    if (away < 80 && c.kind !== 'hedge') this.sounds.clang(v * (1 - away / 80)); // a patrol can break one too: heard only near
    if (c.prop) this.hideProp(c.prop, c.at ? c.at[0] : cx, c.at ? c.at[1] : cz);
    if (c.prop === 'lamp' && this.night) { this.hideProp('glow', cx, cz); this.hideProp('pool', cx, cz); this.night.broke(cx, cz); }
    this.log('zlamane', c.kind || 'pole');
  }

  // Gives back { m, i }: the mesh and the instance it was, or null.
  // The chunk that holds the thing (js/gang/dressing.js, places.js; scene-culling.js cut them up and moved them): its instance goes (squeezed to nothing), the fallen copy stays
  hideProp(prop, x, z) {
    for (const m of this.props.get(prop) || []) {
      const a = m.instanceMatrix.array;
      for (let i = 0; i < m.count; i++) {
        if (Math.abs(a[i * 16 + 12] - x) > 0.4 || Math.abs(a[i * 16 + 14] - z) > 0.4) continue;
        (this._hidden ??= []).push({ m, i, was: a.slice(i * 16, i * 16 + 16) });
        for (let k = 0; k < 15; k++) a[i * 16 + k] = 0;
        m.instanceMatrix.needsUpdate = true;
        return { m, i };
      }
    }
  }

  // The chase camera does not go into a house: it comes in towards the player, and up
  clipCamera(pos, e, dt) {
    if (this.stage === 'title') return;
    const t = this._eye ??= { x: 0, y: 0, z: 0 };
    t.x = e.position.x; t.y = e.position.y + 1.5; t.z = e.position.z;
    if (!this.solids.clipCamera(pos, t, dt)) return;
    // swung round to a clear side: it looks at the car, not at the point ahead of it
    const w = Math.min(0.85, Math.abs(this.solids.cam.a) / 0.8), look = this.cameras.currentLookAt;
    if (w > 0.01) { look.x += (t.x - look.x) * w; look.y += (t.y - 0.4 - look.y) * w; look.z += (t.z - look.z) * w; }
  }

  shotAt(p) {
    if (this.stage === 'over') return;
    if (p) this.markers.event('hurt', { x: p.x, z: p.z, by: 'shot' });
    if (this.inCar) {
      this.blacha = Math.max(0, this.blacha - 3.2);
      if (this.blacha <= 0) this.voices.say('b_blacha');
      return;
    }
    this.skora -= 8 + Math.random() * 5;
    this.lastHurt = this.played;
    this.hud.flash(); this.sounds.hurt();
    this.voices.say('b_dostalem', { silent: true });
    if (this.skora <= 0) { this.skora = 0; this.fail('Leżysz.', 'r_koniec_trup', 'zastrzelony'); }
  }

  // ------------------------------------------------------------------ in and out
  get inCar() { return this.controllers.activeMode === 'car'; }
  get me() { return this.inCar ? this.car : this.person; }

  swap(mode) {
    this.controllers.resetInput();
    this.controllers.setMode(mode);
    this.touch.setMode(mode);
    document.body.dataset.mode = mode;
    this.cameras.resetOrbit();
  }

  leaveCar() {
    const c = this.car, p = this.person;
    const s = Math.sin(c.heading), co = Math.cos(c.heading), hull = c.hull || HULL;
    const side = hull.hx + 0.9, tail = hull.hz + 1.2;
    // out by the left door, the right one, then over the tail or the nose; the first place with room and no wall
    // between: not a spot inside a house, a trunk or another car
    const spot = this._spot ??= { x: 0, z: 0 };
    let found = false;
    for (const [lat, lon] of [[side, 0], [-side, 0], [side + 0.9, 0], [-side - 0.9, 0], [0, -tail], [0, tail], [side, -tail], [-side, tail]]) {
      spot.x = c.position.x + co * lat + s * lon; spot.z = c.position.z - s * lat + co * lon;
      if (this.solids.resolveDisc(spot, 0.48, c.position.y)) continue;
      if (blocked(this.controllers, c.position, spot, c.position.y + 1)) continue;
      found = true;
      break;
    }
    if (!found) { // boxed in: as near the driver's door as the walls allow
      spot.x = c.position.x + co * side; spot.z = c.position.z - s * side;
      this.solids.resolveDisc(spot, 0.48, c.position.y);
    }
    p.position.set(spot.x, 0, spot.z);
    p.position.y = this.controllers.getGroundHeight(p.position.x, p.position.z, 'person', c.position.y);
    p.heading = c.heading; p.speed = 0; p.verticalVel = 0;
    p.rig.reset(p.position.x, p.position.z, p.heading, (o, x, z) => this.controllers.getGroundHeight(x, z, 'person', p.position.y), this.controllers);
    c.speed = c.vx = c.vz = c.angularVel = c.yawRate = 0;
    this.sounds.door();
    this.swap('person');
  }

  enterOwn() {
    this.sounds.door();
    this.swap('car');
    this.job.took(this, this.inPrize);
  }

  // The body you drive stays where it stands (as one of `left`), and you take over another
  dropBody() {
    const old = this.car;
    if (!this.body) return;
    const g = new THREE.Group();
    this.car.chassisPivot.remove(this.body.group);
    g.add(this.body.group);
    wheels(g);
    g.position.copy(old.position);
    g.rotation.set(0, old.heading, 0, 'YXZ');
    this.scene.add(g);
    const l = { group: g, x: old.position.x, z: old.position.z, yaw: old.heading, wreck: this.blacha <= 0, blacha: this.blacha, shell: this.body, vx: 0, vz: 0, spin: 0, hull: old.hull || null };
    l.phys = { position: { x: l.x, y: old.position.y, z: l.z }, heading: l.yaw, speed: 0, vx: 0, vz: 0, angularVel: 0, hull: l.hull, body: l, tracker: this.solids.tracker() };
    this.left.push(l);
    if (this.left.length > 4) { const i = this.left.findIndex((o) => o.shell !== this.prize); this.scene.remove(this.left.splice(i, 1)[0].group); } // never the car of the job
    this.body = null;
  }

  takeBody(body, hull, x, z, yaw, blacha, speed = 0) {
    const c = this.car;
    this.dropBody();
    this.setBody(body);
    c.hull = hull; // the box of the car you took, not of the one you left
    c.position.set(x, surfaceY(x, z), z);
    c.heading = yaw;
    c.speed = speed;
    c.vx = c.vz = c.angularVel = c.yawRate = c.steerAngle = 0;
    c.mesh.position.copy(c.position);
    this.blacha = blacha;
    this.sounds.door();
    this.swap('car');
    this.job.took(this, this.inPrize);
  }

  stolenOne(kind) {
    this.heat.add('steal', this.patrols.seen);
    this.stolen++;
    this.log('kradziez', kind);
  }

  // A car of the traffic: its driver out
  steal(c) {
    const s = Math.sin(c.yaw), co = Math.cos(c.yaw);
    this.people.add('driver', c.x + co * 1.8, c.z - s * 1.8, c.yaw + Math.PI / 2);
    const from = { x: c.x, z: c.z, yaw: c.yaw, speed: c.speed * 0.5, hull: { hx: c.halfWidth || HULL.hx, hz: c.half || HULL.hz } };
    c.edge = null; // the traffic puts it back in somewhere else
    this.stolenOne(c.bodyType);
    this.voices.say(['b_wysiadka', 'b_ubezpieczone', 'b_autobus'][(this.stolen - 1) % 3], { now: true });
    this.voices.say(this.stolen % 2 ? 'k_auto1' : 'k_auto2', { distance: 3 });
    this.takeBody(createStreetBody(c.bodyType, c.paint), from.hull, from.x, from.z, from.yaw, 88, from.speed);
  }

  // A car parked at the kerb (js/gang/dressing.js): one of thousands of copies until somebody wants this one. The copy goes
  // out of the picture and its box out of the way (solids.js puts both back for the next job), a real one stands there
  hotwire(k) {
    const o = k.obb, at = this.hideProp('parked paint', o.cx, o.cz), hex = new THREE.Color(0x8b8d8c);
    this.hideProp('parked rest', o.cx, o.cz);
    if (at?.m.instanceColor) hex.fromArray(at.m.instanceColor.array, at.i * 3);
    if (!k.__y) k.__y = [k.minY ?? 0, k.maxY];
    this.solids.broken.push(k);
    k.minY = k.maxY = 1e6;
    this.stolenOne('zaparkowane');
    this.sounds.clang(5); // the side window
    this.voices.say('b_ubezpieczone', { now: true });
    const paint = hex.getHex(), plate = `WX ${String(Math.floor(1000 + Math.random() * 9000))}`;
    this.takeBody(createKanciak({ paint, roof: paint, plate }), null, o.cx, o.cz, Math.atan2(o.sn, o.cs), 80 + Math.round(Math.random() * 15));
  }

  // One you got out of before, still in one piece
  goBack(l) {
    this.left.splice(this.left.indexOf(l), 1);
    this.scene.remove(l.group);
    l.group.remove(l.shell.group);
    this.takeBody(l.shell, l.hull, l.x, l.z, l.yaw, l.blacha);
  }

  // ------------------------------------------------------------------ the car a job is about
  // It stands where the job says until somebody takes it; after that it is where its bodywork is
  setPrize(spec) {
    this.prize = createKanciak({ paint: spec.paint, roof: spec.paint, plate: spec.plate });
    const g = new THREE.Group();
    g.add(this.prize.group);
    wheels(g);
    g.position.set(spec.x, surfaceY(spec.x, spec.z), spec.z);
    g.rotation.set(0, spec.heading, 0, 'YXZ');
    this.scene.add(g);
    this.stand = { group: g, x: spec.x, z: spec.z, yaw: spec.heading, keys: !!spec.keys };
    this.prizeWas = 100;
  }

  clearPrize() {
    if (this.stand) this.scene.remove(this.stand.group);
    this.stand = this.prize = null; this.owner = null; this.wokenAt = this.calledAt = 0;
    if (this.theirs) this.scene.remove(this.theirs.group);
    this.trunk = this.theirs = this.trail = null; this.sounds.radio(0);
  }

  takePrize() {
    const s = this.stand;
    this.stand = null;
    this.scene.remove(s.group);
    s.group.remove(this.prize.group);
    if (!s.keys) { this.stolenOne('cudzy-woz'); this.sounds.clang(5); }
    this.takeBody(this.prize, null, s.x, s.z, s.yaw, 100);
  }

  get inPrize() { return this.inCar && !!this.prize && this.body === this.prize; }
  get prizeLeft() { return this.prize && this.body !== this.prize ? this.left.find((l) => l.shell === this.prize) || null : null; }
  get prizeBlacha() { return this.body === this.prize ? this.blacha : this.prizeLeft?.blacha ?? 100; }
  prizeAt() {
    const o = this._prizeAt ??= { x: 0, y: 0, z: 0 }, p = this.body === this.prize ? this.car.position : this.stand || this.prizeLeft || this.car.position;
    o.x = p.x; o.z = p.z; o.y = surfaceY(p.x, p.z);
    return o;
  }

  // ------------------------------------------------------------------ the boot
  // His fists: heard from behind, and the car rocks on its springs
  thump(k) {
    const c = this.car, at = this.prizeAt(), d = Math.hypot(at.x - this.me.position.x, at.z - this.me.position.z);
    if (d > 45) return;
    this.sounds.fists((this.trunk?.radio > 0 ? 0.35 : 1) * k / (1 + d * 0.06));
    if (this.inPrize) { c.pitchVel = (c.pitchVel || 0) - 0.22 * k; c.rollVel = (c.rollVel || 0) + (Math.random() - 0.5) * 0.5 * k; c.heaveVel = (c.heaveVel || 0) + 0.25 * k; }
    else if (this.stand) this.stand.shake = k;
  }

  // the trigger of a job without a gun
  playRadio() { if (this.inPrize && this.trunk.play()) { this.sounds.radio(this.trunk.radio); this.log('radio'); } }

  // The police have been told where: one patrol after you
  alarm() { this.heat.raise(46); this.spawnAt = this.patrols.hunting.length ? 9 : 1.2; }

  // Whoever waits at the end, with their car
  meet({ men, theirs, drop }) {
    for (const m of men) this.people.add('czeka', m.x, m.z, Math.atan2(drop.x - m.x, drop.z - m.z));
    const body = createKanciak({ paint: 0x1d1f22, roof: 0x1d1f22, plate: 'WX 0001' }), g = new THREE.Group();
    g.add(body.group); wheels(g);
    g.position.set(theirs.x, surfaceY(theirs.x, theirs.z), theirs.z);
    g.rotation.set(0, theirs.heading, 0, 'YXZ');
    for (const x of [-0.6, 0.6]) { const s = new THREE.SpotLight(0xf6efd8, 300, 40, 0.4, 0.8, 1.8); s.position.set(x, 0.7, 2.3); s.target.position.set(x, 0, 14); g.add(s, s.target); }
    this.scene.add(g);
    this.theirs = { group: g, x: theirs.x, z: theirs.z, yaw: theirs.heading };
  }

  // Behind the car of the job: where the lid is
  bootAt() {
    const c = this.body === this.prize ? this.car : null, l = c ? null : this.prizeLeft, o = this._boot ??= { x: 0, y: 0, z: 0 };
    const x = c ? c.position.x : l?.x ?? 0, z = c ? c.position.z : l?.z ?? 0, yaw = c ? c.heading : l?.yaw ?? 0;
    o.x = x - Math.sin(yaw) * 2.9; o.z = z - Math.cos(yaw) * 2.9; o.y = surfaceY(o.x, o.z);
    return o;
  }

  letOut() {
    const b = this.bootAt(), p = this.people.add('pasazer', b.x, b.z, Math.atan2(this.me.position.x - b.x, this.me.position.z - b.z));
    if (p) p.to = this.job.men[0];
    this.sounds.door();
    this.voices.say('t_nareszcie');
  }

  // The owner, from wherever he has got to; from his window while he is still inside
  shoutOwner(key) {
    const o = this.owner?.active ? this.owner : this.job.owner;
    if (this.owner?.dead) return;
    this.voices.say(key, { distance: Math.min(24, Math.hypot(o.x - this.me.position.x, o.z - this.me.position.z) * 0.6) });
  }

  // The nearest car there is to take within `reach` m of the player: { d, x, z, label, run } or null. d is measured to
  // the bodywork, so that a car can be opened from any side
  carNear(reach) {
    const p = this.person.position, best = this._near ??= { d: 0, x: 0, z: 0, kind: '', it: null };
    best.d = reach; best.it = null;
    const look = (kind, it, x, z, yaw, hx, hz) => {
      const dx = p.x - x, dz = p.z - z, s = Math.sin(yaw), c = Math.cos(yaw);
      const d = Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - hx), Math.max(0, Math.abs(dx * s + dz * c) - hz));
      if (d < best.d) { best.d = d; best.x = x; best.z = z; best.kind = kind; best.it = it; }
    };
    for (const c of this.traffic.cars) if (c.edge && c.speed <= 7 && Math.abs(c.x - p.x) < reach + 3 && Math.abs(c.z - p.z) < reach + 3) look('ruch', c, c.x, c.z, c.yaw, c.halfWidth || HULL.hx, c.half || HULL.hz);
    if (this.stand) look('zlecenie', this.stand, this.stand.x, this.stand.z, this.stand.yaw, HULL.hx, HULL.hz);
    for (const l of this.left) if (!l.wreck) look('swoje', l, l.x, l.z, l.yaw, HULL.hx, HULL.hz);
    for (const k of this.controllers.nearColliders(p.x, p.z, reach + 3)) if (k.kind === 'parked' && k.maxY < 1e5) look('postoj', k, k.obb.cx, k.obb.cz, Math.atan2(k.obb.sn, k.obb.cs), k.obb.hx, k.obb.hz);
    return best.it ? best : null;
  }

  // What F does here: { label, run } or null
  door() {
    if (this.stage === 'over' || this.stage === 'title') return null;
    if (this.inCar) return Math.abs(this.car.speed) < 5 ? { label: 'Wysiądź', run: () => this.leaveCar() } : null;
    if (this.stage === 'open') {
      const b = this.bootAt();
      return !(this.openedAt > 0) && Math.hypot(this.person.position.x - b.x, this.person.position.z - b.z) < 2.6 ? { label: 'Otwórz', run: () => this.job.open(this), x: b.x, z: b.z, kind: 'bagaznik' } : null;
    }
    const p = this.person.position, c = this.car;
    if (this.blacha > 0 && Math.hypot(p.x - c.position.x, p.z - c.position.z) < 3.6) return { label: 'Wsiądź', run: () => this.enterOwn(), x: c.position.x, z: c.position.z };
    const n = this.carNear(2.4);
    if (!n) return null;
    const { kind, it, x, z } = n;
    return { label: kind === 'swoje' || it.keys ? 'Wsiądź' : 'Weź auto', run: () => (kind === 'zlecenie' ? this.takePrize() : kind === 'ruch' ? this.steal(it) : kind === 'swoje' ? this.goBack(it) : this.hotwire(it)), x, z, kind };
  }

  // ------------------------------------------------------------------ shooting
  canShoot() { return !this.job.quiet && this.stage !== 'title' && this.stage !== 'over' && this.stage !== 'getin'; }

  pick() {
    const me = this.me, x = me.position.x, z = me.position.z;
    const cone = this.inCar ? 2.3 : 1.9;
    let best = null, score = Infinity;
    const consider = (o, tx, tz, y, kind) => {
      const d = Math.hypot(tx - x, tz - z);
      if (d > GUN.range) return;
      const a = Math.abs(wrap(Math.atan2(tx - x, tz - z) - me.heading));
      if (a > cone && d > 8) return;
      const s = d * (1 + a * 0.7) * (o === this.target?.o ? 0.75 : 1);
      if (s < score && !blocked(this.controllers, me.position, { x: tx, z: tz }, me.position.y + 1.2)) { score = s; best = { o, x: tx, z: tz, y, kind, d }; }
    };
    for (const g of this.people.guns) if (g.fight || (this.stage === 'talk' && this.input.fire)) consider(g, g.x, g.z, surfaceY(g.x, g.z) + 1.2, 'gun');
    if (this.trail?.on) for (const p of this.tails.hunting) consider(p, p.position.x, p.position.z, p.position.y + 0.9, 'tail');
    if (this.heat.wanted) for (const p of this.patrols.hunting) consider(p, p.position.x, p.position.z, p.position.y + 0.9, 'cop');
    return best;
  }

  shoot() {
    if (this.reload > 0 || this.cool > 0 || !this.canShoot()) return;
    if (this.clip <= 0) { this.reload = GUN.reload; this.sounds.reload(); this.voices.say('b_przeladowanie', { silent: true }); return; }
    this.clip--; this.cool = GUN.rate; this.shots++;
    const me = this.me, t = this.target;
    const from = this._from ??= new THREE.Vector3(), to = this._to ??= new THREE.Vector3();
    if (this.inCar) from.set(me.position.x + Math.cos(me.heading) * 0.95, me.position.y + 1.2, me.position.z - Math.sin(me.heading) * 0.95);
    else from.copy(this.muzzle);
    this.heat.add('shot', this.patrols.seen);
    let hit = false;
    if (t) {
      to.set(t.x, t.y, t.z);
      hit = Math.random() < hitChance(t.d, Math.hypot(me.speed || 0, 0) * (this.inCar ? 1 : 0.4), t.kind === 'gun' ? 1 : 1.1);
      if (!hit) to.add(new THREE.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.4) * 1.2, (Math.random() - 0.5) * 2));
    } else to.set(from.x + Math.sin(me.heading) * 50, from.y, from.z + Math.cos(me.heading) * 50);
    // a bullet that meets a house, a trunk or a car stops there
    const stop = trace(this.controllers, from, to);
    if (stop < 1) {
      const sx = from.x + (to.x - from.x) * stop, sy = from.y + (to.y - from.y) * stop, sz = from.z + (to.z - from.z) * stop;
      if (hit && stop < 0.97) hit = false;
      to.set(sx, sy, sz);
      this.fx.puff(sx, sy, sz, { tone: 0.55, size: 0.14, grow: 0.9, dens: 0.5, life: 0.35 });
    }
    this.fx.shot(from, to);
    this.sounds.shot(0);
    if (hit && t.kind === 'gun') this.voices.say('g_dostalem', { distance: t.d });
    if (!t || t.kind !== 'gun') this.voices.say('f_uciekaj', { distance: 12 });
    if (hit) this.markers.event('hit', { x: t.x, y: t.y, z: t.z });
    if (hit && t.kind === 'gun') this.people.hit(t.o, GUN.person, (t.x - from.x) / t.d, (t.z - from.z) / t.d);
    if (hit && t.kind !== 'gun') {
      if (t.kind === 'tail') this.tails.hurt(t.o, GUN.car * 1.3); else { this.patrols.hurt(t.o, GUN.car); this.heat.add('copHit', true); }
      this.fx.puff(t.x, t.y, t.z, { tone: 0.6, size: 0.15, grow: 0.8, dens: 0.5, life: 0.4 });
    }
    if (this.stage === 'talk') this.startFight();
    else if (t?.kind === 'gun') for (const g of this.people.guns) g.fight = true;
  }

  dead(p) {
    this.killed++;
    this.markers.event('kill', { x: p.x, y: surfaceY(p.x, p.z) + 1.1, z: p.z });
    if (this.stage === 'talk') this.startFight();
    else if (this.stage === 'drive' || this.stage === 'shake') for (const g of this.people.guns) g.fight = true;
    if (this.stage === 'fight' && !this.people.guns.length) {
      this.stage = 'loot';
      this.bag.position.set(p.x + 0.8, surfaceY(p.x, p.z) + 0.16, p.z + 0.4);
      this.voices.say('b_cisza');
      this.kasaAt = 2.2;
      this.log('strzelanina_wygrana');
    }
  }

  // ------------------------------------------------------------------ the job
  get job() { return JOBS[this.n]; }

  reset() {
    this.stage = 'title';
    this.played = 0; this.frames = 0; this.left0 = this.job.limit; this.blacha = 100; this.skora = 100;
    this.heat.max = this.job.heat; this.clearPrize();
    this.lastKnock = -9; this.lastKnockSpeed = 0; this.lastHurt = -9;
    this.clip = GUN.clip; this.reload = 0; this.cool = 0; this.shots = 0; this.killed = 0; this.stolen = 0; this.hitPeople = 0;
    this.target = null; this.said = new Set(); this.spawnAt = 0; this.wayAt = 0; this.way = null; this.wayAll = null;
    this.muzzle = new THREE.Vector3();
    this.heat.reset(); this.patrols.clear(); this.patrols.terms(this.job); if (this.tails) { this.tails.clear(); this.tails.terms(this.job); } this.people.clear(); this.fx.clear(); this.voices.reset(); this.pilot.reset(); this.hud.hush(); this.markers.reset();
    for (const l of this.left) this.scene.remove(l.group);
    this.left.length = 0;
    this.solids.reset(); this.fx.clearFalls(); this.night?.mend();
    for (const h of this._hidden || []) { h.m.instanceMatrix.array.set(h.was, h.i * 16); h.m.instanceMatrix.needsUpdate = true; }
    if (this._hidden) this._hidden.length = 0;
    this.car.hull = null;
    this.bag.position.y = -50;
    this.seenByLaw = this.metLaw = this.wasHunted = false; this.hadPatrols = 0; this.sawFor = this.lostFor = 0; this.kasaAt = this.strzelajAt = 0; this.shoutAt = 3; this.callAt = 2; this.shotsHeard = 0;
    this.setBody(this.ownBody());
    const c = this.car, p = this.person, a = this.job.start;
    c.position.set(a.x, surfaceY(a.x, a.z), a.z);
    Object.assign(c, { heading: a.heading, speed: 0, vx: 0, vz: 0, angularVel: 0, yawRate: 0, steerAngle: 0, slip: 0 });
    c.chassisPivot.rotation.set(0, 0, 0);
    c.mesh.position.copy(c.position); c.mesh.rotation.y = c.heading;
    const s = Math.sin(a.heading), co = Math.cos(a.heading), foot = a.foot || { x: a.x - co * 3.4 - s * 5.2, z: a.z + s * 3.4 - co * 5.2, heading: a.heading };
    p.position.set(foot.x, 0, foot.z);
    p.position.y = this.controllers.getGroundHeight(p.position.x, p.position.z, 'person');
    p.heading = foot.heading; p.speed = 0; p.verticalVel = 0;
    p.rig.reset(p.position.x, p.position.z, p.heading, (o, x, z) => this.controllers.getGroundHeight(x, z, 'person', p.position.y), this.controllers);
    this.swap('person');
    this.cameras.resetForTeleport();
    this.job.reset(this);
    this.aim(this.job.target(this), '');
  }

  // where the corner map leads
  aim(p, name) { this.map.waypoint = { x: p.x, z: p.z, name }; }

  cover(on) { document.body.classList.toggle('covered', on); }

  // told: Rysiek has said already what this one is about (another try at the same job)
  async begin({ title = true, told = false } = {}) {
    this.cover(true);
    if (title) {
      const pick = await this.hud.title(this.touch.available, this.loud, { debt: this.debt, zl, jobs: JOBS.map((j) => j.name), n: this.ask });
      if (worldOf(pick) !== worldOf(this.n)) return void this.travel(pick);
      this.loud.start();
      if (pick !== this.n) { this.n = pick; this.reset(); }
      this.voices.load();
      this.log('start', this.job.id);
    }
    if (!told) {
      const cards = this.job.cards;
      await this.voices.ready([...cards, this.job.first], 1500); // so that the job is heard and not read
      await this.hud.cards(cards.map((k) => LINES[k][1]), (i) => { this.voices.now += 9; this.voices.say(cards[i], { silent: true }); return this.voices.length(cards[i]) + 0.45; });
      this.voices.hush();
    }
    this.cover(false);
    this.stage = 'getin';
    this.sounds.phone();
    this.job.begin(this);
  }

  // To a job in another part of the city, or at another hour: the page loads again for it (worlds.js)
  travel(n) {
    this.log('swiat', JOBS[n].id);
    this.cover(true);
    this.hud.wait(worldOf(n).wait || 'Czekasz, aż się rozjaśni.');
    location.hash = hashFor(n, { debt: this.debt.pack(), saver: SAVER });
    setTimeout(() => location.reload(), 350); // time for the words to be on the screen
  }

  setOff(line) {
    this.stage = 'drive';
    this.aim(this.job.goal, this.job.goalName);
    this.log('ruszyl');
    if (line) this.voices.say(line);
  }

  // There, but not alone
  shake(line) { this.stage = 'shake'; this.voices.say(line); this.log('z_ogonem'); }

  startFight() {
    if (this.stage === 'fight') return;
    this.stage = 'fight';
    this.log('strzelanina');
    for (const g of this.people.guns) g.fight = true;
    this.voices.say('g_bierz', { distance: 6 });
    this.strzelajAt = 1.4;
  }

  async fail(head, end, why) {
    if (this.stage === 'over') return;
    this.stage = 'over';
    this.log('koniec', why);
    this.target = null;
    this.controllers.resetInput();
    if (why === 'zlapany') this.voices.say('p_areszt');
    if (why === 'ogon') this.voices.say('d_obcy', { distance: 2 });
    await new Promise((r) => setTimeout(r, why === 'zlapany' || why === 'ogon' ? 2300 : 1500));
    this.cover(true);
    this.voices.say(end, { silent: true });
    const d = this.debt.failed();
    const go = await this.hud.end({ won: false, head, line: LINES[end][1], rows: [['Dług', `${zl(d.was)} → ${zl(d.now)}`], ...this.rows()], next: 'Od nowa', menu: 'Zlecenia' });
    this.again(go !== 'menu', true);
  }

  async win(wait = 900) {
    if (this.stage === 'over') return;
    const job = this.job, pay = job.pay(this), end = job.won(this), rows = this.rows();
    this.stage = 'over';
    this.controllers.resetInput();
    this.log('wygrana', `${job.id} ${Math.round(job.limit - this.left0)}`);
    this.sounds.reload();
    await new Promise((r) => setTimeout(r, wait));
    this.cover(true);
    this.voices.say(end, { silent: true });
    const d = this.debt.won(this.n, pay), more = this.n + 1 < JOBS.length;
    const go = await this.hud.end({ won: true, head: job.name, line: LINES[end][1], rows: [['Wypłata', zl(pay)], ['Dług', `${zl(d.was)} → ${zl(d.now)}`], ...rows],
      next: more ? 'Następne zlecenie' : 'Jeszcze raz', again: more ? 'Jeszcze raz' : '', menu: 'Zlecenia', note: more ? '' : 'Na dziś tyle. Rysiek zadzwoni.' });
    const on = more && go === 'next';
    this.again(go !== 'menu', !on, on ? this.n + 1 : this.n);
  }

  // From the end of one to the start of the next: straight into it, or by way of the title and the choice of jobs
  again(straight, told, n = this.n) {
    const to = straight ? n : Math.min(this.debt.next, JOBS.length - 1), here = worldOf(to) === worldOf(this.n);
    if (straight && !here) return this.travel(to);
    this.ask = to;
    if (here) this.n = to;
    this.reset();
    this.begin(straight ? { title: false, told } : {});
  }

  rows() {
    const r = [['Czas jazdy', clock(this.job.limit - this.left0)], ['Blacha', `${Math.round(this.prize ? this.prizeBlacha : this.blacha)}%`], ...(this.job.quiet ? [] : [['Wystrzelone', String(this.shots)]]), ...(this.job.rows?.(this) || [])];
    if (this.stolen) r.push(['Cudze auta', String(this.stolen)]);
    if (this.played > 5 && this.frames) r.push(['Klatki', `${Math.min(60, Math.round(this.frames / this.played))} kl./s`]);
    if (this.hitPeople) r.push(['Ludzie na masce', String(this.hitPeople)]);
    return r;
  }

  once(key, f) { if (!this.said.has(key)) { this.said.add(key); f(); } }

  // the way to the goal stands: the line at the top and the corner map show it
  leads() { return !!this.pilot.route && (this.stage === 'drive' || this.stage === 'shake'); }

  // The street the next turn leads into
  onto() {
    const b = this.leads() && this.pilot.next;
    if (!b?.side) return '';
    const [x, z] = pointAt(this.pilot.route, b.s + 26), key = `${Math.round(x / 8)},${Math.round(z / 8)}`;
    if (this._onto?.key !== key) this._onto = { key, name: shortName(nearestRoads(x, z, 14)[0]?.road.name || '') };
    return this._onto.name;
  }

  story(dt) {
    const me = this.me, goal = this.job.goal;
    this.away = Math.hypot(me.position.x - goal.x, me.position.z - goal.z);
    this.wayAt -= dt;
    if (this.wayAt <= 0 && (this.stage === 'drive' || this.stage === 'shake')) {
      this.wayAt = 0.9;
      const r = findRoute(me.position.x, me.position.z, goal.x, goal.z, this.inCar ? { against: 3, facing: me.heading } : {});
      this.way = r;
      if (r) this.pilot.follow(r.pts, this.inCar ? openRoad : null); else this.pilot.reset();
      this.wayAll ??= r?.length || 1700;
    }
    if (this.leads()) this.pilot.update(dt, me.position.x, me.position.z, me.heading, this.inCar ? me.speed : 0);
    if (this.stage === 'drive') this.left0 -= dt;
    if (this.stage !== 'over') this.job.story(this, dt);
  }

  // The voices that follow from how things stand: the police radio, shouts in a fight
  talk(dt, law) {
    const v = this.voices, me = this.me;
    // what the patrols know, from their own mouths
    const hunted = this.heat.wanted > 0, n = this.patrols.hunting.length;
    if (hunted && n) {
      this.sawFor = law.seen ? (this.sawFor || 0) + dt : 0;
      this.lostFor = law.seen ? 0 : (this.lostFor || 0) + dt;
      if (!this.seenByLaw && this.sawFor > 0.4) { this.seenByLaw = this.metLaw = true; v.any(['p_widze2', 'p_widze1']); }
      if (this.seenByLaw && this.lostFor > 1.6) { this.seenByLaw = false; v.any(['p_zgubil1', 'p_zgubil2']); }
      if (n > (this.hadPatrols || 0) && n > 1) v.say('p_wsparcie');
      // the chase as they call it, one line at a time with a breath between
      this.callAt = (this.callAt ?? 0) - dt;
      if (this.callAt <= 0) for (const p of this.patrols.hunting) if (p.seen && Math.hypot(p.position.x - me.position.x, p.position.z - me.position.z) < 26) {
        const shot = this.shots > (this.shotsHeard || 0), turning = Math.abs(me.yawRate || 0) > 0.5;
        this.shotsHeard = this.shots;
        if (v.any(shot ? ['p_poscig4'] : turning ? ['p_poscig1'] : this.inCar ? ['p_stoj1', 'p_stoj2', 'p_poscig2', 'p_poscig3'] : ['p_stoj1'])) this.callAt = 11 + Math.random() * 5; else this.callAt = 1;
        break;
      }
    }
    if (!hunted && this.wasHunted) { this.seenByLaw = false; if (this.stage !== 'shake' && this.metLaw) v.say('p_odpuszcza'); this.metLaw = false; }
    this.wasHunted = hunted; this.hadPatrols = n;
    if (this.stage === 'fight') {
      if (this.strzelajAt > 0) { this.strzelajAt -= dt; if (this.strzelajAt <= 0) v.say('r_strzelaj'); }
      this.shoutAt = (this.shoutAt ?? 3) - dt;
      if (this.shoutAt <= 0) { this.shoutAt = 3.5 + Math.random() * 3; const g = this.people.guns[0]; if (g) v.say(g.seen ? 'g_z_boku' : 'g_gdzie', { distance: Math.hypot(g.x - me.position.x, g.z - me.position.z) }); }
    }
    if (this.kasaAt > 0) { this.kasaAt -= dt; if (this.kasaAt <= 0) v.say('r_kasa'); }
  }

  arrive() {
    this.stage = 'talk';
    this.fightAt = 0;
    this.log('na_miejscu', String(Math.round(this.left0)));
    this.voices.say('b_czterech');
  }

  spawnPatrol(ahead = false) { if (this.patrols.spawn(this.probe(), { ahead })) this.spawnAt = this.stage === 'shake' ? 16 : 9 + Math.random() * 4; else this.spawnAt = 1; }

  // The player as the patrols and the guns see them
  probe() {
    const m = this.me, o = this._probe ??= {};
    const s = Math.sin(m.heading), c = Math.cos(m.heading);
    o.position = m.position; o.heading = m.heading; o.onFoot = !this.inCar;
    o.wx = this.inCar ? s * m.speed + m.vx : s * m.speed; o.wz = this.inCar ? c * m.speed + m.vz : c * m.speed;
    o.entity = this.inCar ? m : null;
    return o;
  }

  task() { return this.job.task(this); }

  // ------------------------------------------------------------------ every frame
  update(dt, elapsed) {
    this.night?.update(dt, this.me);
    if (this.stage === 'title') { this.people.update(dt, this.probe()); this.people.playerGun.visible = false; this.fx.update(dt); return; }
    this.played += dt;
    const over = this.stage === 'over';

    // walkers under the wheels
    for (const p of this.traffic.peds) {
      if (p.ragdoll && !p.counted) {
        p.counted = true;
        this.ranOver();
      } else if (!p.ragdoll) p.counted = false;
    }

    const probe = this.probe();
    // patrols: as many as you have earned
    this.patrols.wanted = over ? 0 : this.heat.wanted;
    this.spawnAt -= dt;
    if (!over && this.stage !== 'getin' && this.patrols.hunting.length < this.heat.wanted && this.spawnAt <= 0) this.spawnPatrol(false);
    const law = this.patrols.update(dt, elapsed, probe);
    if (!over) this.heat.update(dt, law.seen, this.stage === 'shake');
    if (law.caught && !over) this.fail('Zatrzymany.', 'r_koniec_pudlo', 'zlapany');

    if (this.tails) {
      if (over) this.tails.wanted = 0;
      const them = this.tails.update(dt, elapsed, probe);
      if (them.caught && !over) this.fail('Zapakowany.', 'd_koniec_zlapany', 'ogon');
    }

    // shooting
    this.cool = Math.max(0, this.cool - dt);
    if (this.reload > 0) { this.reload -= dt; if (this.reload <= 0) this.clip = GUN.clip; }
    this.pickAt = (this.pickAt || 0) - dt;
    if (this.pickAt <= 0) { this.pickAt = 0.12; this.target = this.canShoot() && !over ? this.pick() : null; }
    else if (this.target) { const o = this.target.o, q = o.position || o; this.target.x = q.x; this.target.z = q.z; if (o.dead || o.down) this.target = null; }
    this.people.playerGun.visible = false;
    if (!this.inCar && !over && !this.job.quiet && (this.stage === 'fight' || this.stage === 'loot' || this.input.fire || (this.target && this.stage !== 'talk'))) {
      const t = this.target, p = this.person;
      const at = (this._aim ??= new THREE.Vector3());
      if (t) at.set(t.x, t.y, t.z); else at.set(p.position.x + Math.sin(p.heading) * 20, p.position.y + 1.4, p.position.z + Math.cos(p.heading) * 20);
      aimArm(p.rig, at, this.people.playerGun, this.muzzle);
      p.crowd.begin(); p.crowd.add(p.rig, 0); p.crowd.end();
    }
    if (this.input.fire) { if (this.trunk) this.playRadio(); else this.shoot(); }
    this.people.update(dt, probe);
    if (!over && this.played - this.lastHurt > 6 && this.skora < 60) this.skora = Math.min(60, this.skora + dt * 5);

    this.story(dt);
    if (!over) this.talk(dt, law);
    this.voices.update(dt);

    // cars left behind stand in the way of the traffic, of the car, of the people and of a bullet; a shoved one slides
    const hull = this.car.hull || HULL;
    if (!this.inCar) this.solid(this.car.position.x, this.car.position.z, this.car.heading, hull, null, this.car);
    if (this.stand) {
      this.solid(this.stand.x, this.stand.z, this.stand.yaw, HULL);
      if (this.stand.shake > 0) { this.stand.shake = Math.max(0, this.stand.shake - dt * 1.6); this.stand.group.rotation.z = Math.sin(this.played * 34) * 0.022 * this.stand.shake; }
    }
    if (this.theirs) this.solid(this.theirs.x, this.theirs.z, this.theirs.yaw, HULL);
    for (const l of this.left) { this.leftStep(l, dt); this.solid(l.x, l.z, l.yaw, l.hull || HULL, l); }
    for (const p of this.tails?.active || []) if (p.down) this.solid(p.position.x, p.position.z, p.heading, HULL, null, p);
    for (const p of this.patrols.active) if (p.down || p.post) this.solid(p.position.x, p.position.z, p.heading, HULL, null, p);

    this.fx.update(dt);
    let siren = 0;
    if (!over && this.heat.wanted) for (const p of this.patrols.hunting) siren = Math.max(siren, 0.085 / (1 + Math.hypot(p.position.x - probe.position.x, p.position.z - probe.position.z) * 0.03));
    this.sounds.update(this.inCar ? this.car.slip || 0 : 0, siren);
    this.show(dt, law);
  }

  // A car standing in the street: a box the others keep out of. A car the player left is a body that can be shoved.
  solid(x, z, yaw, hull, body = null, owner = null) {
    const o = body ? { x, z, yaw, halfW: hull.hx + 0.09, halfL: hull.hz + 0.12, vx: body.vx, vz: body.vz, body, mass: 1 }
      : { x, z, yaw, halfW: hull.hx + 0.09, halfL: hull.hz + 0.12, vx: 0, vz: 0, owner, mass: Infinity };
    this.traffic.blockers.push(o);
  }

  // A car the player left: shoved by what hit it (solids.js hands it a velocity), it slides to a stop, stopped by the
  // houses and the trunks like any car
  leftStep(l, dt) {
    const p = l.phys;
    if (Math.hypot(l.vx, l.vz) < 0.06 && Math.abs(l.spin) < 0.03) { l.vx = l.vz = l.spin = 0; return; }
    p.position.x = l.x; p.position.z = l.z; p.position.y = surfaceY(l.x, l.z);
    p.heading = l.yaw; p.speed = 0; p.vx = l.vx; p.vz = l.vz; p.angularVel = 0;
    p.position.x += p.vx * dt; p.position.z += p.vz * dt;
    p.heading += l.spin * dt;
    this.solids.gather(p.position.x, p.position.z, 12);
    this.solids.resolveCar(p, dt, p.tracker);
    this.solids.clearHit(p.tracker);
    const s = Math.sin(p.heading), c = Math.cos(p.heading);
    let vx = s * p.speed + p.vx, vz = c * p.speed + p.vz;
    const damp = Math.max(0, 1 - (3.2 * dt) / Math.max(0.5, Math.hypot(vx, vz))) * Math.exp(-0.8 * dt);
    l.x = p.position.x; l.z = p.position.z; l.yaw = p.heading;
    l.vx = vx * damp; l.vz = vz * damp; l.spin = (l.spin + p.angularVel) * Math.exp(-2.6 * dt);
    l.group.position.set(l.x, p.position.y, l.z);
    l.group.rotation.y = l.yaw;
  }

  show(dt, law) {
    const me = this.me, t = this.task(), over = this.stage === 'over', lift = this.markers.car;
    if (t.x == null && lift && !this.prize && !this.inCar && this.blacha <= 0) { t.x = lift.x; t.z = lift.z; t.pinned = true; } // the nearest car: it has its own arrow
    let turn = null, dist = '';
    if (t.x != null && !over) {
      let tx = t.x, tz = t.z;
      const straight = Math.hypot(tx - me.position.x, tz - me.position.z), d = t.far && this.leads() ? Math.max(straight, this.pilot.left) : straight; // along the streets
      dist = `${d < 1000 ? Math.round(d / (d > 60 ? 10 : 1)) * (d > 60 ? 10 : 1) : (d / 1000).toFixed(1).replace('.', ',')} ${d < 1000 ? 'm' : 'km'}`;
      // far away the arrow follows the streets: at the route 45 m ahead
      if (t.far && this.leads() && d > 60) {
        [tx, tz] = this.pilot.ahead(this.pilot.off > 16 ? 8 : 45);
      }
      turn = -THREE.MathUtils.radToDeg(wrap(Math.atan2(tx - me.position.x, tz - me.position.z) - me.heading));
    }
    if (t.x != null && !over && t.text && !t.pinned) {
      this.marker.show(t.x, t.z);
      // a pillar over the roofs for a place across the district, a stub over something a few steps away
      const g = this.marker.group.scale, s = t.far ? 1 : 0.16;
      g.set(s, t.far ? 1 : 0.045, s);
    } else this.marker.hide();
    // the ring round the target
    if (this.target && this.canShoot() && !over && this.stage !== 'talk') {
      const v = (this._v ??= new THREE.Vector3()).set(this.target.x, this.target.y, this.target.z).project(this.cameras.camera);
      this.hud.lock(v.z < 1 && v.z > -1 ? (v.x * 0.5 + 0.5) * innerWidth : null, (-v.y * 0.5 + 0.5) * innerHeight);
    } else this.hud.lock(null);
    const door = over ? null : this.door();
    this.doorNow = door;
    // the marks of the situation: pins, pointers, the stage in a word, the arrest ring, the reload ring, the next turn
    this.markers.update(dt, this, law, t, door, this.reload > 0 ? 1 - this.reload / GUN.reload : -1);
    const timed = ['drive'].includes(this.stage) || (over && this.left0 < this.job.limit);
    this.hud.update(dt, {
      blacha: this.blacha, paly: this.heat.value, skora: this.skora, onFoot: !this.inCar, hunted: this.heat.wanted > 0 && !over, eye: this.markers.eye,
      time: timed ? (this.left0 >= 0 ? clock(Math.ceil(this.left0)) : `+${clock(-this.left0)}`) : '', late: this.left0 < 0,
      warn: timed && this.left0 >= 0 && this.left0 < 30 ? (this.left0 < 10 ? 2 : 1) : 0,
      task: over ? '' : t.text, dist, turn, bend: this.markers.bend, bendAt: this.markers.bendAt, onto: this.onto(),
      speed: this.inCar ? Math.round(Math.abs(me.speed) * 3.6) : -1, clip: this.canShoot() && !over ? (this.reload > 0 ? -1 : this.clip) : -2, clipMax: GUN.clip,
      door: door?.label || '', canFire: (this.canShoot() || (!!this.trunk && this.inPrize && this.stage !== 'open')) && !over,
      fire: this.trunk ? (this.trunk.radio > 0 ? 'Gra' : this.trunk.wait > 0 ? `${Math.ceil(this.trunk.wait)} s` : 'Radio') : 'Strzał',
      noise: this.trunk ? this.trunk.noise : this.trail ? this.trail.value : null, noiseName: this.job.second || 'Hałas', loud: !!this.trunk?.loud || !!(this.trail?.on && this.tails.seen),
    });
    this.frames = (this.frames || 0) + 1;
  }

  // the blips of the corner map (js/city-map.js getOthers): patrols with their sight, gunmen, the bag, cars to take
  dots() { return this.markers.dots(this); }

  bindInput() {
    const canvas = document.getElementById('canvas-container');
    addEventListener('keydown', (e) => {
      if (isTypingInField(e) || e.repeat) return;
      if (e.code === 'KeyF') this.doorNow?.run();
      if (e.code === 'ControlLeft' || e.code === 'KeyX') this.input.fire = true;
      if (e.code === 'KeyR' && this.clip < GUN.clip && this.reload <= 0 && this.canShoot()) { this.reload = GUN.reload; this.sounds.reload(); }
    });
    addEventListener('keyup', (e) => { if (e.code === 'ControlLeft' || e.code === 'KeyX') this.input.fire = false; });
    canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' && e.button === 0) { this.input.fire = true; e.stopPropagation(); } }, { capture: true });
    addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') this.input.fire = false; });
    addEventListener('blur', () => { this.input.fire = this.input.hand = this.input.gas = false; });
    for (const [act, b] of Object.entries(this.hud.btn)) {
      const set = (on) => { b.classList.toggle('down', on); if (act === 'door') { if (on) this.doorNow?.run(); } else { this.input[act] = on; if (act === 'gas') this.controllers.setTouchInput('boost', on ? 1 : 0); } };
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); b.setPointerCapture(e.pointerId); set(true); });
      for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, () => set(false));
    }
  }
}

export { Gang };
