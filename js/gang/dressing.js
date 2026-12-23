// js/gang/dressing.js
// What a district is full of and 1.1 was missing: street lamps, cars parked half on the pavement, bins, benches,
// garages, dishes and air conditioners on the walls, chimneys and aerials on the roofs, writing on everything.
// All placed by rule from the map (the same place gets the same thing every time), instanced, and handed to
// scene-culling.js, which cuts them into chunks and drops what is too small to see.

import * as THREE from 'three/webgpu';
import { attribute, texture, uv, vec2, vec3, float, mix, positionWorld } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUILDINGS, ISLAND_BOUNDS, blockAt, buildingAt } from '../city-config.js';
import { groundY } from '../terrain.js';
import { noise2D } from '../tsl-materials.js';
import { createKanciak } from './car-model.js';
import { kept } from './rules.js';
import { NIGHT } from '../quality.js';
import { lampSets, works } from './night.js';

const CURB = ISLAND_BOUNDS.sidewalkHeight;
// repeatable 0..1 from a number or a place
const rnd = (a, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

// Geometry out of coloured pieces: one draw, one material
function piece(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
const block = (w, h, d, x, y, z, hex) => piece(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
const tube = (r0, r1, h, x, y, z, hex, n = 6) => piece(new THREE.CylinderGeometry(r0, r1, h, n).translate(x, y + h / 2, z), hex);

const MODELS = {
  // the arm reaches out along +z
  lamp: () => [tube(0.05, 0.09, 7.2, 0, 0, 0, 0x74787a), piece(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 5).rotateX(Math.PI / 2 - 0.12).translate(0, 7.25, 0.7), 0x74787a), block(0.2, 0.1, 0.5, 0, 7.32, 1.55, 0x5a5c5c), block(0.15, 0.02, 0.38, 0, 7.26, 1.55, 0xd8cda2)],
  bins: () => [[-1.35, 0x3b5a3c], [0, 0x8a7a22], [1.35, 0x2f4668]].flatMap(([x, hex]) => [block(1.15, 1.0, 0.85, x, 0.62, 0, hex), block(1.2, 0.09, 0.95, x, 1.17, 0.02, 0x23262a), block(1.0, 0.12, 0.7, x, 0.08, 0, 0x151617)])
    .concat([block(0.5, 0.42, 0.45, 2.3, 0.21, 0.2, 0x17181a), block(0.42, 0.34, 0.4, 2.62, 0.17, -0.25, 0x2a2c30), block(0.9, 0.55, 0.12, -2.4, 0.3, 0.1, 0x6b5237)]),
  bench: () => [block(1.7, 0.06, 0.42, 0, 0.45, 0, 0x5b3f28), block(1.7, 0.36, 0.05, 0, 0.75, -0.2, 0x5b3f28), block(0.08, 0.45, 0.4, -0.7, 0.22, 0, 0x4c4d4c), block(0.08, 0.45, 0.4, 0.7, 0.22, 0, 0x4c4d4c), tube(0.2, 0.17, 0.75, 1.35, 0, 0, 0x50564c, 8)],
  garage: () => [block(2.9, 2.3, 5.4, 0, 1.15, 0, 0x7c7468), block(3.0, 0.12, 5.6, 0, 2.35, 0, 0x4b4a48), block(2.4, 1.95, 0.06, 0, 1.0, 2.72, 0x5d3b2c), block(0.05, 1.9, 0.03, 0, 1.0, 2.76, 0x2d2019), block(0.3, 0.05, 0.05, 0.25, 1.0, 2.78, 0x9a9a92)],
  rack: () => [tube(0.045, 0.045, 1.9, -1.1, 0, 0, 0x6d5a4a), tube(0.045, 0.045, 1.9, 1.1, 0, 0, 0x6d5a4a), block(2.2, 0.07, 0.07, 0, 1.9, 0, 0x6d5a4a), block(2.2, 0.05, 0.05, 0, 1.15, 0, 0x6d5a4a), block(1.1, 0.95, 0.03, 0.2, 1.4, 0, 0x5b2f2c)],
  box: () => [block(0.95, 1.15, 0.4, 0, 0.62, 0, 0x76786f), block(1.0, 0.06, 0.46, 0, 1.22, 0, 0x5b5d57), block(0.02, 0.95, 0.02, 0, 0.62, 0.21, 0x3a3b38)],
  dish: () => [piece(new THREE.SphereGeometry(0.42, 8, 3, 0, Math.PI * 2, 0, 0.75).rotateX(Math.PI / 2 - 0.5).translate(0, 0, -0.02), 0xa8a69c), block(0.03, 0.03, 0.42, 0, -0.1, 0.2, 0x5a5b5a)],
  ac: () => [block(0.82, 0.56, 0.32, 0, 0, 0.17, 0xc3c1b6), piece(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 10).rotateX(Math.PI / 2).translate(-0.14, 0, 0.34), 0x3b3c3b), block(0.05, 0.9, 0.04, 0.3, -0.7, 0.03, 0x7d7a70)],
  chimney: () => [block(1.5, 1.35, 0.7, 0, 0.67, 0, 0x8d8171), block(1.65, 0.12, 0.85, 0, 1.4, 0, 0x5f5a52), ...[-0.45, 0, 0.45].map((x) => tube(0.11, 0.11, 0.4, x, 1.44, 0, 0x4a4744))],
  aerial: () => [tube(0.025, 0.03, 3.4, 0, 0, 0, 0x55585a, 4), ...[2.2, 2.5, 2.8, 3.1].map((y, i) => block(1.1 - i * 0.18, 0.025, 0.025, 0, y, 0, 0x6d7072)), block(0.03, 0.03, 0.9, 0, 3.2, 0, 0x6d7072)],
  hut: () => [block(3.1, 2.5, 2.4, 0, 1.25, 0, 0xa39c8e), block(3.5, 0.18, 2.9, 0, 2.58, 0.1, 0x4a4b4a), block(1.9, 0.9, 0.05, -0.3, 1.55, 1.22, 0x1c2429), block(0.7, 1.9, 0.05, 1.1, 0.98, 1.22, 0x54423a)],
};

// How far off each is drawn (m), and whether it throws a shadow
const SEEN = {
  lamp: { seen: 420 }, bins: { seen: 200 }, bench: { seen: 150, cast: false }, garage: { seen: 420 }, rack: { seen: 150, cast: false }, box: { seen: 150, cast: false },
  dish: { seen: 150, cast: false }, ac: { seen: 180, cast: false }, chimney: { seen: 480, cast: false }, aerial: { seen: 260, cast: false }, hut: { seen: 300 },
};

// Eight pieces of wall writing in one picture: names nobody owns, no clubs, no companies
function writingTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 1024;
  const g = c.getContext('2d');
  const spray = (text, row, col, font, fill, line, tilt = 0) => {
    g.save();
    g.translate(col * 512 + 256, row * 256 + 128);
    g.rotate(tilt);
    g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.shadowColor = fill; g.shadowBlur = 14; // the overspray; a shadow, not ctx.filter (docs/stan-projektu.md)
    if (line) { g.lineWidth = 16; g.strokeStyle = line; g.strokeText(text, 0, 0, 470); }
    g.fillStyle = fill; g.fillText(text, 0, 0, 470);
    g.shadowBlur = 0;
    g.fillRect(-150, 40, 5, 44); g.fillRect(70, 44, 4, 58); // runs
    g.restore();
  };
  spray('HUTA', 0, 0, '900 170px Impact, "Arial Black"', '#c9c5b8', '#1b1b1d');
  spray('WRZECIONO', 0, 1, '900 108px Impact, "Arial Black"', '#b43a2c', '#151517', -0.04);
  spray('Rysiek konfident', 1, 0, 'italic 700 60px "Comic Sans MS", "Marker Felt", cursive', '#17181a', null, -0.06);
  spray('CHWDP', 1, 1, '900 120px "Marker Felt", Impact', '#1c1d20', null, 0.03);
  spray('BLN', 2, 0, '900 190px Impact, "Arial Black"', '#3b6f8d', '#e0ddd0', 0.02);
  spray('Anka wróć', 2, 1, 'italic 700 82px "Comic Sans MS", "Marker Felt", cursive', '#7a2230', null, -0.05);
  spray('OBCY WON', 3, 0, '900 112px "Marker Felt", Impact', '#24272b', null, -0.03);
  spray('CHOMIK', 3, 1, '900 140px Impact, "Arial Black"', '#6f7d3a', '#141416', 0.04);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

class Batch {
  constructor(name, geo, mat, { cast = true, seen = null } = {}) { Object.assign(this, { name, geo, mat, cast, seen, m: [], tint: [], extra: [] }); this.o = new THREE.Object3D(); }
  put(x, y, z, yaw, { s = 1, sx = s, sy = s, sz = s, tint = null, extra = null } = {}) {
    this.o.position.set(x, y, z); this.o.rotation.set(0, yaw, 0); this.o.scale.set(sx, sy, sz);
    this.o.updateMatrix();
    this.m.push(...this.o.matrix.elements);
    if (tint) this.tint.push(...tint);
    if (extra) this.extra.push(...extra);
  }
  build(group) {
    const n = this.m.length / 16;
    if (!n) return 0;
    const mesh = new THREE.InstancedMesh(this.geo, this.mat, n);
    mesh.name = this.name;
    mesh.instanceMatrix.array.set(this.m);
    if (this.tint.length) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.tint), 3);
    if (this.extra.length) this.geo.setAttribute('cell', new THREE.InstancedBufferAttribute(new Float32Array(this.extra), 2));
    mesh.castShadow = this.cast; mesh.receiveShadow = true;
    if (this.seen) mesh.userData.seen = this.seen;
    mesh.computeBoundingSphere();
    group.add(mesh);
    return n;
  }
}

const PAINTS = [0x6b1f1c, 0x8b8d8c, 0x2b3c52, 0xb9b6a8, 0x3d4a35, 0x7a6a3c, 0x1d1f22, 0x9a5a2a, 0x54656d, 0x5c3a2a].map((h) => new THREE.Color(h).toArray());

// network: the traffic's roads (js/road-network.js); colliders: the list the parked cars are added to
function buildDressing(scene, { network, colliders, low = false }) {
  const group = new THREE.Group();
  group.name = 'BielanyDressing';
  const props = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 });
  // rust and dirt from the ground up
  const dirt = noise2D(positionWorld.xz.mul(2.3).add(positionWorld.y.mul(1.7)));
  props.colorNode = mix(vec3(1), vec3(0.55, 0.45, 0.36), dirt.mul(0.55));
  const batch = Object.fromEntries(Object.entries(MODELS).map(([k, f]) => [k, new Batch(`Dressing ${k}`, mergeGeometries(f(), false), props, SEEN[k])]));

  // parked cars: the panels take the paint, the rest keeps its colours
  const k = createKanciak({ paint: 0xffffff, roof: 0xffffff, plate: '', simple: true });
  const shell = [], rest = [];
  k.group.updateMatrixWorld(true);
  k.group.traverse((o) => {
    if (!o.isMesh || o.geometry.type === 'PlaneGeometry') return;
    const hex = o.material.color.getHex();
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    (hex === 0xffffff ? shell : rest).push(piece(g, hex));
  });
  for (const x of [-0.8, 0.8]) for (const z of [-1.38, 1.38]) {
    rest.push(piece(new THREE.CylinderGeometry(0.34, 0.34, 0.2, 8).rotateZ(Math.PI / 2).translate(x, 0.34, z), 0x141516));
  }
  const paint = props.clone();
  paint.colorNode = mix(vec3(1), vec3(0.42, 0.33, 0.25), dirt.mul(0.7).mul(float(1.25).sub(positionWorld.y.clamp(0, 1.2)).clamp(0, 1)));
  paint.roughness = 0.5; paint.metalness = 0.2;
  const both = props.clone();
  both.colorNode = props.colorNode;
  paint.side = both.side = THREE.DoubleSide; // the panels are single sheets
  const shells = new Batch('Dressing parked paint', mergeGeometries(shell, false), paint, { seen: 380 }), rests = new Batch('Dressing parked rest', mergeGeometries(rest, false), both, { cast: false, seen: 210 });

  const night = NIGHT ? Object.fromEntries(Object.entries(lampSets()).map(([k, [g, m, o]]) => [k, new Batch(`Dressing ${k}`, g, m, o)])) : null;

  const free = (x, z) => blockAt(x, z) && !buildingAt(x, z) && !kept(x, z);

  // --- along the streets
  let e0 = 0;
  for (const e of network.edges) {
    e0++;
    if (e.bridge || e.len < 24) continue;
    const at = (s, off) => [e.sx + e.dx * s + e.rx * off, e.sz + e.dz * s + e.rz * off];
    const inwards = Math.atan2(-e.rx, -e.rz), yaw = Math.atan2(e.dx, e.dz);
    for (let s = 14 + rnd(e0) * 10; s < e.len - 10; s += 36) {
      const [x, z] = at(s, e.half + 0.75);
      if (free(x, z)) { const y = groundY(x, z) + CURB; batch.lamp.put(x, y, z, inwards); if (night && works(x, z)) { night.glow.put(x, y, z, inwards); night.pool.put(x, y, z, inwards); } }
      if (rnd(e0, s) < 0.12) { const [bx, bz] = at(s + 5, e.half + 1.4); if (free(bx, bz)) batch.box.put(bx, groundY(bx, bz) + CURB, bz, inwards); }
    }
    if (e.len < 40) continue;
    const rate = e.lanes.length > 2 ? 0.3 : 0.52;
    for (let s = 15; s < e.len - 15; s += 5.6 + rnd(s, e0) * 1.4) {
      if (rnd(e0 * 3.1, s) > rate) continue;
      const [x, z] = at(s, e.half + 0.98);
      if (![-2.3, 0, 2.3].every((a) => { const [px, pz] = at(s + a, e.half + 1.9); return free(px, pz); })) continue;
      const h = yaw + (rnd(s, e0 + 9) - 0.5) * 0.07 + (rnd(s) < 0.2 ? Math.PI : 0);
      const y = groundY(x, z) + CURB * 0.6, c = PAINTS[Math.floor(rnd(s * 1.7, e0) * PAINTS.length)];
      shells.put(x, y, z, h, { tint: c }); rests.put(x, y, z, h);
      const cs = Math.cos(h), sn = Math.sin(h), rx = Math.abs(cs) * 0.9 + Math.abs(sn) * 2.25, rz = Math.abs(sn) * 0.9 + Math.abs(cs) * 2.25;
      colliders.push({ minX: x - rx, maxX: x + rx, minZ: z - rz, maxZ: z + rz, minY: y - 1, maxY: y + 1.1, base: 0, parked: true, kind: 'parked', obb: { cx: x, cz: z, hx: 0.9, hz: 2.25, cs, sn } });
    }
  }

  // --- on and around the houses
  const quad = new THREE.PlaneGeometry(1, 1);
  const wmat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const cell = attribute('cell', 'vec2');
  const tex = texture(writingTexture(), uv().mul(vec2(0.5, 0.25)).add(cell));
  wmat.colorNode = tex.rgb;
  wmat.opacityNode = tex.a.mul(noise2D(positionWorld.xz.mul(1.9).add(positionWorld.y.mul(2.1))).mul(0.5).add(0.5));
  const writing = new Batch('Dressing writing', quad, wmat, { cast: false, seen: 240 });
  for (const b of BUILDINGS) {
    if (!(b.h > 2.6)) continue;
    const n = b.poly.length, floors = Math.floor(b.h / 2.8);
    let base = 0;
    for (const p of b.poly) base = Math.min(base, groundY(p.x, p.z));
    let done = 0;
    for (let i = 0; i < n; i++) {
      const p = b.poly[i], q = b.poly[(i + 1) % n], len = Math.hypot(q.x - p.x, q.z - p.z);
      if (len < 5) continue;
      const ex = (q.x - p.x) / len, ez = (q.z - p.z) / len, nx = ez, nz = -ex; // out of the wall
      const yaw = Math.atan2(nx, nz), r = rnd(b.id, i);
      const on = (s, out) => [p.x + ex * s + nx * out, p.z + ez * s + nz * out];
      if (r < 0.3) {
        const w = Math.min(len - 1, 2.4 + rnd(b.id, i + 3) * 3), h = w * 0.42, [x, z] = on(len * (0.25 + rnd(b.id, i + 5) * 0.5), 0.03);
        const cellNo = Math.floor(rnd(b.id, i + 7) * 8);
        writing.put(x, base + 0.5 + h / 2, z, yaw, { sx: w, sy: h, sz: 1, extra: [(cellNo % 2) * 0.5, 0.75 - Math.floor(cellNo / 2) * 0.25] });
      }
      if (floors > 2 && !low) {
        for (let s = 0; s < len / 9; s++) {
          const f = 1 + Math.floor(rnd(b.id + s, i) * (floors - 1)), [x, z] = on(((s + 0.5) / Math.ceil(len / 9)) * len + 1.2, 0.05), kind = rnd(b.id * 1.3 + s, i + 2);
          if (kind < 0.35) batch.dish.put(x, base + f * 2.8 + 0.5, z, yaw + (rnd(s, i) - 0.5) * 0.9);
          else if (kind < 0.55) batch.ac.put(x, base + f * 2.8 + 0.4, z, yaw);
        }
      }
      if (done < 2 && floors > 2 && len > 12) {
        const [x, z] = on(len * 0.5, 5.2);
        const around = [[0, 0], [3, 0], [-3, 0], [0, 1.6]].every(([a, o]) => { const [ax, az] = on(len * 0.5 + a, 5.2 + o); return free(ax, az); });
        if (around) {
          const kind = r < 0.34 ? 'bins' : r < 0.52 ? 'bench' : r < 0.62 ? 'rack' : null;
          if (kind) { batch[kind].put(x, groundY(x, z) + CURB, z, yaw + Math.PI); done++; }
        }
      }
    }
    // garages in rows behind the longer low houses, kiosks here and there
    if (b.h < 9 && b.h > 3 && rnd(b.id, 77) < 0.16) {
      const cx = (b.minX + b.maxX) / 2, z = b.maxZ + 9;
      for (let g = -2; g <= 2; g++) {
        const x = cx + g * 3.05;
        if (![[-1.6, -3], [1.6, -3], [-1.6, 3], [1.6, 3], [0, 6]].every(([a, o]) => free(x + a, z + o))) continue;
        batch.garage.put(x, groundY(x, z) + CURB, z, 0);
        colliders.push({ minX: x - 1.5, maxX: x + 1.5, minZ: z - 2.75, maxZ: z + 2.75, minY: groundY(x, z) - 1, maxY: groundY(x, z) + 2.4, base: 0, kind: 'garage' });
      }
    }
    if (floors >= 3) {
      const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
      for (let j = 0; j < Math.min(7, Math.ceil(b.poly.length ? Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 14 : 1)); j++) {
        const x = cx + (rnd(b.id, j) - 0.5) * (b.maxX - b.minX), z = cz + (rnd(b.id, j + 20) - 0.5) * (b.maxZ - b.minZ);
        if (![[1, 1], [-1, 1], [1, -1], [-1, -1]].every(([a, o]) => buildingAt(x + a, z + o) === b)) continue;
        batch[rnd(b.id, j + 40) < 0.55 ? 'chimney' : 'aerial'].put(x, base + b.h, z, rnd(j, b.id) * Math.PI);
      }
    }
  }
  // kolizje: the light things can be driven into (js/gang/solids.js): a lamp, a bin, a bench, a rack, a cabinet give way
  // to a hard hit and hold at a crawl. Their boxes, from where each stands.
  const SOFT = {
    lamp: { kind: 'pole', hx: 0.11, hz: 0.11, h: 7.3 }, bins: { kind: 'bin', hx: 2.0, hz: 0.55, h: 1.3 }, bench: { kind: 'bench', hx: 0.95, hz: 0.3, h: 0.95 },
    rack: { kind: 'fence', hx: 1.15, hz: 0.08, h: 1.9 }, box: { kind: 'box', hx: 0.5, hz: 0.22, h: 1.25 },
  };
  for (const [k, o] of Object.entries(SOFT)) {
    const m = batch[k].m;
    for (let i = 0; i < m.length; i += 16) {
      const x = m[i + 12], y = m[i + 13], z = m[i + 14], yaw = Math.atan2(m[i + 8], m[i]), cs = Math.cos(yaw), sn = Math.sin(yaw);
      const rx = Math.abs(cs) * o.hx + Math.abs(sn) * o.hz, rz = Math.abs(sn) * o.hx + Math.abs(cs) * o.hz;
      colliders.push({ minX: x - rx, maxX: x + rx, minZ: z - rz, maxZ: z + rz, minY: y - 0.3, maxY: y + o.h, base: 0, soft: true, kind: o.kind, prop: k, obb: { cx: x, cz: z, hx: o.hx, hz: o.hz, cs, sn } });
    }
  }
  const stats = {};
  for (const [name, b] of [...Object.entries(batch), ['zaparkowane', shells], ['', rests], ['napisy', writing], ...Object.entries(night || {})]) { const c = b.build(group); if (name) stats[name] = c; }
  scene.add(group);
  console.info('[dressing]', JSON.stringify(stats));
  return { group, stats, lamps: night ? night.glow.m : [], chimneys: batch.chimney.m, benches: batch.bench.m, bins: batch.bins.m, parked: shells.m };
}

export { buildDressing, piece, block, tube, Batch, rnd, PAINTS };
