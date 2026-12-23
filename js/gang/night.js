// js/gang/night.js
// The lamps of the job at night. Thousands of street lamps cannot all be lights: every lamp gets a glowing head and a
// painted pool of sodium light on the ground (instanced, cut into chunks with the rest of the dressing), and the few
// nearest to the player are real lights as well, so that cars, people and walls pass from one into the next.

import * as THREE from 'three/webgpu';
import { uv, vec3, vec4, smoothstep, length, mrt } from 'three/tsl';
import { LOW } from '../quality.js';

const SODIUM = 0xff9a3c;
const HEAD = { y: 7.2, out: 1.55 }; // where the light sits on the lamp of js/gang/dressing.js
const flat = () => mrt({ normal: vec4(0, 0, 0, 0), metalRough: vec4(0, 0, 0, 0) }); // leaves the reflections' buffers alone
const rnd = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const works = (x, z) => rnd(x, z) > 0.13; // one in eight is dead, as they are

// The two sets for the dressing's batches: { glow, pool }: [geometry, material, options]
function lampSets() {
  const glow = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(SODIUM).multiplyScalar(5) });
  const pool = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const r = length(uv().sub(0.5)).mul(2);
  const c = new THREE.Color(SODIUM);
  pool.colorNode = vec3(c.r, c.g, c.b).mul(smoothstep(1.0, 0.0, r).pow(1.8)).mul(0.17);
  if (!LOW) pool.mrtNode = flat();
  return {
    glow: [new THREE.BoxGeometry(0.17, 0.05, 0.42).translate(0, HEAD.y + 0.04, HEAD.out), glow, { cast: false, seen: 560 }],
    pool: [new THREE.PlaneGeometry(19, 19).rotateX(-Math.PI / 2).translate(0, 0.03, HEAD.out + 1.1), pool, { cast: false, seen: LOW ? 200 : 300 }],
  };
}

// What the headlamps throw on the road ahead: wet asphalt swallows a real beam at this angle, and the driver has to see
// where the street goes
function beam() {
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
  const along = uv().y.oneMinus(), across = uv().x.sub(0.5).abs().mul(2); // along: 0 at the bumper, 1 at the far end
  const wide = along.mul(0.6).add(0.4);
  mat.colorNode = vec3(1, 0.92, 0.76).mul(smoothstep(wide, wide.mul(0.25), across)).mul(smoothstep(0.0, 0.12, along)).mul(smoothstep(1.0, 0.15, along)).mul(0.2);
  if (!LOW) mat.mrtNode = flat();
  const m = new THREE.Mesh(new THREE.PlaneGeometry(9, 25).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0.07, 2.3 + 12.5), mat);
  m.name = 'GangBeam'; m.renderOrder = 996; m.castShadow = m.receiveShadow = false;
  return m;
}

class NightLights {
  // lamps: the matrices of the lamps that work, 16 numbers each
  constructor(scene, lamps) {
    this.cells = new Map();
    for (let i = 0; i + 15 < lamps.length; i += 16) {
      const s = lamps[i + 8], c = lamps[i + 10], x = lamps[i + 12] + s * HEAD.out, z = lamps[i + 14] + c * HEAD.out, k = this.key(x, z);
      (this.cells.get(k) || this.cells.set(k, []).get(k)).push({ x, y: lamps[i + 13] + HEAD.y - 0.3, z, foot: [lamps[i + 12], lamps[i + 14]], out: false, weak: rnd(z, x) < 0.05 });
    }
    this.pool = Array.from({ length: LOW ? 5 : 9 }, () => {
      const l = new THREE.PointLight(SODIUM, 0, 27, 1.7);
      l.position.set(0, -500, 0);
      scene.add(l);
      return { l, at: null, k: 0 };
    });
    this.wait = 0; this.t = 0;
  }

  key(x, z) { return Math.floor(x / 64) * 100000 + Math.floor(z / 64); }

  // a lamp somebody drove into
  broke(x, z) { for (const p of this.cells.values()) for (const a of p) if (Math.abs(a.foot[0] - x) < 0.5 && Math.abs(a.foot[1] - z) < 0.5) a.out = true; }
  mend() { for (const p of this.cells.values()) for (const a of p) a.out = false; }

  update(dt, me) {
    this.t += dt; this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = 0.3;
      // the nearest ones, seen from a little ahead of the player
      const x = me.position.x + Math.sin(me.heading) * 11, z = me.position.z + Math.cos(me.heading) * 11, near = [];
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const a of this.cells.get(this.key(x + i * 64, z + j * 64)) || []) if (!a.out) near.push([Math.hypot(a.x - x, a.z - z), a]);
      near.sort((p, q) => p[0] - q[0]);
      const want = new Set(near.slice(0, this.pool.length).map((n) => n[1]));
      for (const s of this.pool) if (s.at && want.has(s.at)) want.delete(s.at); else s.gone = true;
      for (const s of this.pool) if (s.gone && s.k <= 0.02) { const [a] = want; s.at = a || null; if (a) { want.delete(a); s.l.position.set(a.x, a.y, a.z); s.gone = false; } }
    }
    for (const s of this.pool) {
      s.k += ((s.at && !s.gone && !s.at.out ? 1 : 0) - s.k) * Math.min(1, dt * 7);
      s.l.intensity = 150 * s.k * (s.at?.weak && Math.sin(this.t * 31) * Math.sin(this.t * 7.3) > 0.25 ? 0.15 : 1);
    }
  }
}

export { lampSets, works, beam, NightLights, SODIUM };
