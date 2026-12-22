// js/gang/fx.js
// Smoke, tyre marks, muzzle flashes, bullet traces: fixed pools of instances, nothing allocated while driving.

import { LOW } from '../quality.js';
import * as THREE from 'three/webgpu';
import { attribute, uv, smoothstep, length, vec3, vec4, positionLocal, cameraViewMatrix, cameraProjectionMatrix, modelWorldMatrix, mrt } from 'three/tsl';

const SMOKE = 170, MARKS = 420, TRACES = 14, FALLS = 24;
const flat = mrt({ normal: vec4(0, 0, 0, 0), metalRough: vec4(0, 0, 0, 0) }); // leaves the reflections' buffers alone

function createFx(scene) {
  // --- smoke: camera-facing puffs
  const sg = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1, 1));
  sg.instanceCount = SMOKE;
  const at = new THREE.InstancedBufferAttribute(new Float32Array(SMOKE * 4), 4); // xyz, size
  const look = new THREE.InstancedBufferAttribute(new Float32Array(SMOKE * 4), 4); // rgb, opacity
  at.setUsage(THREE.DynamicDrawUsage); look.setUsage(THREE.DynamicDrawUsage);
  sg.setAttribute('at', at); sg.setAttribute('look', look);
  const sm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const a = attribute('at', 'vec4'), l = attribute('look', 'vec4');
  const centre = cameraViewMatrix.mul(modelWorldMatrix).mul(vec4(a.xyz, 1));
  sm.vertexNode = cameraProjectionMatrix.mul(vec4(centre.xy.add(positionLocal.xy.mul(a.w)), centre.zw));
  sm.colorNode = vec3(l.xyz);
  sm.opacityNode = smoothstep(0.5, 0.0, length(uv().sub(0.5))).pow(1.5).mul(l.w);
  if (!LOW) sm.mrtNode = flat;
  const smoke = new THREE.Mesh(sg, sm);
  smoke.frustumCulled = false;
  smoke.renderOrder = 1002;
  smoke.name = 'GangSmoke';
  const puffs = Array.from({ length: SMOKE }, () => ({ life: 0, max: 1, x: 0, y: -50, z: 0, vx: 0, vy: 0, vz: 0, size: 1, grow: 1, tone: 1, dens: 0.3 }));
  let puff = 0;

  // --- tyre marks: flat dark strips
  const mg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const mm = new THREE.MeshBasicNodeMaterial({ color: 0x08090a, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mm.opacityNode = smoothstep(0.5, 0.3, uv().x.sub(0.5).abs()).mul(0.5);
  if (!LOW) mm.mrtNode = flat;
  const marks = new THREE.InstancedMesh(mg, mm, MARKS);
  marks.frustumCulled = false;
  marks.renderOrder = 997;
  marks.name = 'GangMarks';
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < MARKS; i++) marks.setMatrixAt(i, zero);
  let mark = 0;
  const last = new Map(); // wheel -> where its last strip ended

  // --- bullets
  const tg = new THREE.BoxGeometry(0.03, 0.03, 1);
  const traces = new THREE.InstancedMesh(tg, new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(5, 3.4, 1.2) }), TRACES);
  traces.frustumCulled = false;
  traces.name = 'GangTraces';
  for (let i = 0; i < TRACES; i++) traces.setMatrixAt(i, zero);
  const shots = Array.from({ length: TRACES }, () => ({ t: 0 }));
  let shot = 0;
  const flash = new THREE.PointLight(0xffb45a, 0, 14, 1.6);
  scene.add(smoke, marks, traces, flash);

  // --- things knocked over: a lamp post, a bin, a sign tips over away from the car and stays where it fell
  const FALL_LOOK = { pole: [0.12, 0x74787a], lamp: [0.12, 0x74787a], sign: [0.1, 0x6d7072], bin: [0, 0x3b5a3c], bench: [0, 0x5b3f28], fence: [0, 0x6d5a4a], box: [0, 0x76786f], post: [0.12, 0x55585a], rail: [0.08, 0x4a5545], hedge: [0, 0x34452a], junk: [0, 0x23262a] };
  const fallMat = new Map();
  const fallBox = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const falls = Array.from({ length: FALLS }, () => {
    const g = new THREE.Group(), m = new THREE.Mesh(fallBox, new THREE.MeshStandardNodeMaterial({ color: 0x74787a, roughness: 0.85 }));
    m.castShadow = true;
    g.add(m);
    g.visible = false;
    scene.add(g);
    return { g, m, t: 0, dur: 0.6, ax: 0, az: 0, y: 0, w: 0.1, on: false };
  });
  let fall = 0;

  const o = new THREE.Object3D(), A = new THREE.Vector3(), B = new THREE.Vector3(), AX = new THREE.Vector3();
  return {
    puff(x, y, z, { tone = 0.8, size = 0.5, grow = 1.6, dens = 0.32, life = 1.1, vx = 0, vy = 0.7, vz = 0 } = {}) {
      const p = puffs[puff]; puff = (puff + 1) % SMOKE;
      Object.assign(p, { x, y, z, tone, size, grow, dens, life, max: life, vx: vx + (Math.random() - 0.5) * 0.6, vy, vz: vz + (Math.random() - 0.5) * 0.6 });
    },
    // a wheel leaves rubber from where it was to where it is
    mark(key, x, z, y, width = 0.2) {
      const w = last.get(key);
      if (w) {
        const d = Math.hypot(x - w.x, z - w.z);
        if (d < 0.35) { w.t = 0.25; return; }
        if (d < 3 && w.t > 0) {
          o.position.set((x + w.x) / 2, y + 0.025, (z + w.z) / 2);
          o.rotation.set(0, Math.atan2(x - w.x, z - w.z), 0);
          o.scale.set(width, 1, d + 0.06);
          o.updateMatrix();
          marks.setMatrixAt(mark, o.matrix);
          mark = (mark + 1) % MARKS;
          marks.instanceMatrix.needsUpdate = true;
        }
      }
      last.set(key, { x, z, t: 0.25 });
    },
    shot(from, to) {
      const s = shots[shot]; s.i = shot; shot = (shot + 1) % TRACES;
      s.t = 0.07;
      A.copy(from); B.copy(to);
      o.position.lerpVectors(A, B, 0.5);
      o.scale.set(1, 1, A.distanceTo(B));
      o.lookAt(B);
      o.updateMatrix();
      traces.setMatrixAt(s.i, o.matrix);
      traces.instanceMatrix.needsUpdate = true;
      flash.position.copy(from);
      flash.intensity = 60;
      this.puff(from.x, from.y, from.z, { tone: 0.75, size: 0.12, grow: 0.7, dens: 0.35, life: 0.5, vy: 0.3 });
    },
    // kind, base point, the way it falls (unit), its height and width (m)
    fall(kind, x, y, z, dx, dz, h, w = 0.4) {
      const f = falls[fall]; fall = (fall + 1) % FALLS;
      const look = FALL_LOOK[kind] || FALL_LOOK.pole, thin = look[0];
      f.m.material.color.setHex(look[1]);
      const L = Math.hypot(dx, dz) || 1;
      f.ax = dz / L; f.az = -dx / L; f.t = 0; f.dur = 0.5 + Math.min(0.35, h * 0.05); f.y = y; f.on = true;
      f.w = thin || Math.min(1.4, Math.max(0.3, w));
      f.m.scale.set(f.w, Math.max(0.3, h), thin ? f.w : Math.min(1.2, w * 0.8));
      f.g.position.set(x, y, z);
      f.g.quaternion.identity();
      f.g.visible = true;
    },
    clearFalls() { for (const f of falls) { f.on = false; f.g.visible = false; } },
    clear() {
      this.clearFalls();
      for (let i = 0; i < MARKS; i++) marks.setMatrixAt(i, zero);
      marks.instanceMatrix.needsUpdate = true;
      last.clear();
      for (const p of puffs) p.life = 0;
    },
    update(dt) {
      for (let i = 0; i < SMOKE; i++) {
        const p = puffs[i], k = i * 4;
        if (p.life > 0) {
          p.life -= dt;
          p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
          p.size += p.grow * dt;
          p.vx *= 1 - dt; p.vz *= 1 - dt;
        }
        const f = Math.max(0, p.life / p.max);
        at.array[k] = p.x; at.array[k + 1] = p.y; at.array[k + 2] = p.z; at.array[k + 3] = f > 0 ? p.size : 0;
        look.array[k] = look.array[k + 1] = look.array[k + 2] = p.tone; look.array[k + 3] = p.dens * Math.min(1, f * 1.6);
      }
      at.needsUpdate = look.needsUpdate = true;
      for (const w of last.values()) w.t -= dt;
      for (const s of shots) if (s.t > 0) {
        s.t -= dt;
        if (s.t <= 0) { traces.setMatrixAt(s.i, zero); traces.instanceMatrix.needsUpdate = true; }
      }
      flash.intensity = Math.max(0, flash.intensity - dt * 900);
      for (const f of falls) {
        if (!f.on || f.t >= f.dur) continue;
        f.t = Math.min(f.dur, f.t + dt);
        const u = f.t / f.dur, a = (Math.PI / 2 - 0.05) * u * u * (1.6 - 0.6 * u); // slow to start, quick at the end
        f.g.quaternion.setFromAxisAngle(AX.set(f.ax, 0, f.az), a);
        f.g.position.y = f.y + 0.02 + (f.w / 2) * Math.sin(a);
      }
    },
  };
}

export { createFx };
