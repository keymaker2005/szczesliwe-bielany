// js/gang/car-model.js
// The cars of 2.0: an angular saloon out of a few dozen flat panels ("kanciak", no make of car) for the player and,
// in silver with a blue band, for the patrols; and the bodies of the cars taken off the street (the traffic's own
// models in the taken car's paint). Every body can be dented: its vertices near a knock are pushed in for good.

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NIGHT } from '../quality.js';
import { BODY_SPECS, buildCarGeometry, createLoftedCarMaterial } from '../actor-models.js';

const TAIL = NIGHT ? 1.1 : 0.35; // the rear lamps when nobody brakes
const PURPLE = 0x4b3566, CREAM = 0xb7a9a4, SILVER = 0xb9bec2;

const mats = new Map();
function material(hex, { rough = 0.55, metal = 0.1, glow = 0, side = THREE.DoubleSide } = {}) {
  const key = `${hex}|${rough}|${metal}|${glow}`;
  if (!mats.has(key)) {
    mats.set(key, new THREE.MeshStandardNodeMaterial({ color: hex, roughness: rough, metalness: metal, emissive: hex, emissiveIntensity: glow, side }));
  }
  return mats.get(key);
}

function panels(list, mat) {
  const v = [];
  for (const [a, b, c, d] of list) v.push(...a, ...b, ...c, ...a, ...c, ...d);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((v.length / 3) * 2), 2));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = m.receiveShadow = true;
  return m;
}
function box(w, h, d, x, y, z, mat) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d).toNonIndexed(), mat);
  m.geometry.translate(x, y, z);
  m.castShadow = true;
  return m;
}

function textPlane(text, w, h, { bg = '#d9d7cc', fg = '#111', font = '900 25px Arial', pw = 128, ph = 32 } = {}) {
  const c = document.createElement('canvas');
  c.width = pw; c.height = ph;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, pw, ph);
  x.fillStyle = fg; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, pw / 2, ph / 2 + 1);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardNodeMaterial({ map: t, roughness: 0.7 }));
}

// A car was 23 draws (a patrol 38) in each of three passes, the view and the two shadow cascades. Parts that share a
// material become one mesh; only the paint and the roof cast a shadow (a lamp or a mirror never shows in one).
function weld(group, casters) {
  const by = new Map();
  for (const o of [...group.children]) {
    if (!o.isMesh) continue;
    o.castShadow = casters.has(o.material);
    if (o.geometry.type === 'PlaneGeometry' || o.geometry.index || o.material.isMeshBasicNodeMaterial) continue; // plates, flashing lamps
    const key = o.material.uuid + (o.castShadow ? 'c' : 'n') + (o.receiveShadow ? 'r' : 'n');
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(o);
  }
  for (const list of by.values()) {
    if (list.length < 2) continue;
    const m = new THREE.Mesh(mergeGeometries(list.map((o) => o.geometry), false), list[0].material);
    m.castShadow = list[0].castShadow;
    m.receiveShadow = list[0].receiveShadow;
    for (const o of list) { group.remove(o); o.geometry.dispose(); }
    group.add(m);
  }
}

const mix = (p, q, t) => p.map((v, i) => v + (q[i] - v) * t);
const shift = (q, n) => q.map((p) => p.map((v, i) => v + n[i]));
// a pane inset in the quad a b c d (a-b the lower edge)
function pane([a, b, c, d], i = 0.09, j = 0.1) {
  const u0 = mix(a, b, i), u1 = mix(a, b, 1 - i), o0 = mix(d, c, i), o1 = mix(d, c, 1 - i);
  return [mix(u0, o0, j), mix(u1, o1, j), mix(u1, o1, 1 - j), mix(u0, o0, 1 - j)];
}
// split a quad so that dents have vertices to move
function split([a, b, c, d], n, m = 1) {
  const out = [];
  for (let i = 0; i < n; i++) for (let k = 0; k < m; k++) {
    const at = (s, t) => mix(mix(a, b, s), mix(d, c, s), t);
    out.push([at(i / n, k / m), at((i + 1) / n, k / m), at((i + 1) / n, (k + 1) / m), at(i / n, (k + 1) / m)]);
  }
  return out;
}

function createKanciak({ paint = PURPLE, roof = CREAM, plate = 'WX 0313', police = false, simple = false } = {}) {
  // simple: for the cars parked by the thousand, without the small parts and the folds that let a body be dented
  const cutUp = (q, n, m = 1) => (simple ? [q] : split(q, n, m));
  const g = new THREE.Group();
  g.name = police ? 'Patrol' : 'Kanciak';
  const body = material(paint, { rough: 0.42, metal: 0.25 });
  // stations along the car: z, half-width at the sill & at the top edge, height of the sill & of the top edge
  let S = [[2.2, 0.80, 0.78, 0.36, 0.80], [2.08, 0.84, 0.82, 0.33, 0.88], [1.4, 0.86, 0.83, 0.32, 0.91], [0.82, 0.87, 0.84, 0.30, 0.93], [-0.35, 0.87, 0.84, 0.30, 0.94],
    [-1.5, 0.87, 0.84, 0.30, 0.95], [-2.12, 0.84, 0.81, 0.34, 0.92], [-2.24, 0.81, 0.78, 0.38, 0.86]];
  if (simple) S = [S[0], S[1], S[3], S[5], S[7]];
  const list = [], band = [];
  const waist = 0.62;
  for (let i = 0; i < S.length - 1; i++) {
    const [z, a, b, c, d] = S[i], [Z, A, B, C, D] = S[i + 1];
    for (const s of [-1, 1]) {
      const low = [[s * a, c, z], [s * (a + 0.04), waist, z], [s * (A + 0.04), waist, Z], [s * A, C, Z]];
      const high = [[s * (a + 0.04), waist, z], [s * b, d, z], [s * B, D, Z], [s * (A + 0.04), waist, Z]];
      list.push(...cutUp(low, 1, 2), ...cutUp(high, 1, 2));
      if (police && i > 0 && i < S.length - 2) {
        band.push(shift([[s * (a + 0.038), 0.56, z], [s * (b + 0.017), 0.79, z], [s * (B + 0.017), 0.79, Z], [s * (A + 0.038), 0.56, Z]], [s * 0.012, 0, 0]));
      }
    }
    list.push(...cutUp([[-b, d, z], [b, d, z], [B, D, Z], [-B, D, Z]], 4));
  }
  for (const i of [0, S.length - 1]) {
    const [z, a, b, c, d] = S[i];
    list.push(...cutUp([[-a, c, z], [a, c, z], [b, d, z], [-b, d, z]], 4, 2));
  }
  const shell = panels(list, body);
  g.add(shell);

  const w = 0.80, r = 0.63, y0 = 0.93, y1 = 1.40, f0 = 0.82, f1 = 0.2, r1 = -0.98, r0 = -1.52;
  const roofMat = material(police ? paint : roof, { rough: 0.8 });
  g.add(panels(cutUp([[-r, y1, f1], [r, y1, f1], [r, y1 + 0.02, r1], [-r, y1 + 0.02, r1]], 3, 3), roofMat));
  const front = [[-w, y0, f0], [w, y0, f0], [r, y1, f1], [-r, y1, f1]];
  const back = [[-w, y0, r0], [w, y0, r0], [r, y1, r1], [-r, y1, r1]];
  const sides = [-1, 1].map((s) => [[s * w, y0, f0], [s * w, y0, r0], [s * r, y1, r1], [s * r, y1, f1]]);
  g.add(panels([front, back, ...sides], body));
  const glass = [shift(pane(front), [0, 0.012, 0.014]), shift(pane(back), [0, 0.012, -0.014])];
  sides.forEach((q, k) => {
    const s = k ? 1 : -1, m0 = mix(q[0], q[1], 0.52), m1 = mix(q[3], q[2], 0.45);
    glass.push(shift(pane([q[0], m0, m1, q[3]], 0.1, 0.12), [s * 0.016, 0.004, 0]), shift(pane([m0, q[1], q[2], m1], 0.1, 0.12), [s * 0.016, 0.004, 0]));
  });
  g.add(panels(glass, material(0x11161a, { rough: 0.18, metal: 0.1 })));

  const rubber = material(0x25272a, { rough: 0.7 }), chrome = material(0x9a9a96, { rough: 0.35, metal: 0.6 });
  g.add(box(1.74, 0.13, 0.12, 0, 0.47, 2.25, rubber), box(1.74, 0.13, 0.12, 0, 0.49, -2.29, rubber), box(1.70, 0.03, 0.13, 0, 0.555, -2.29, chrome));
  g.add(box(0.9, 0.13, 0.03, 0, 0.68, 2.2, material(0x17191b, { rough: 0.6 }))); // the grille
  const brake = new THREE.MeshStandardNodeMaterial({ color: 0x8e1710, emissive: 0xc01a10, emissiveIntensity: TAIL, roughness: 0.5 });
  const lamp = material(0xd8d6c8, { rough: 0.3, glow: NIGHT ? 4 : 0.25 }), amber = material(0xb8660f, { glow: 0.3 });
  for (const s of [-1, 1]) {
    g.add(box(0.36, 0.13, 0.03, s * 0.55, 0.71, -2.245, brake), box(0.11, 0.13, 0.034, s * 0.74, 0.71, -2.245, amber));
    g.add(box(0.26, 0.15, 0.03, s * 0.6, 0.68, 2.205, lamp), box(0.02, 0.03, 3.3, s * 0.925, 0.62, 0, rubber));
    if (simple) continue;
    g.add(box(0.10, 0.09, 0.05, s * 0.93, 1.0, 0.62, rubber)); // the mirrors
    g.add(box(0.03, 0.02, 0.14, s * 0.89, 0.84, -0.18, chrome), box(0.03, 0.02, 0.14, s * 0.89, 0.84, -1.05, chrome));
  }
  const pl = textPlane(plate, 0.5, 0.125);
  pl.rotation.y = Math.PI;
  pl.position.set(0, police ? 0.6 : 0.70, -2.262);
  g.add(pl);

  let lamps = null;
  if (police) {
    g.add(panels(band, material(0x1f3f94, { rough: 0.5 })));
    const blue = { bg: '#1f3f94', fg: '#fff', font: '800 40px Arial', pw: 256, ph: 48 };
    for (const s of [-1, 1]) {
      const t = textPlane('POLICJA', 1.1, 0.2, blue);
      t.position.set(s * 0.935, 0.68, -0.35);
      t.rotation.y = s * Math.PI / 2;
      g.add(t);
    }
    const rear = textPlane('POLICJA', 0.62, 0.12, blue);
    rear.rotation.y = Math.PI;
    rear.position.set(0, 0.79, -2.25);
    g.add(rear, box(1.1, 0.07, 0.26, 0, 1.45, -0.35, rubber));
    lamps = [-0.27, 0.27].map((x) => {
      const m = box(0.5, 0.11, 0.22, x, 1.53, -0.35, new THREE.MeshBasicNodeMaterial({ color: 0x0b1a40 }));
      g.add(m);
      return m;
    });
  }
  if (!simple) weld(g, new Set([body, roofMat]));
  return { group: g, brake, lamps, dentable: g.children.filter((o) => o.isMesh && o.geometry.attributes.position.count > 12) };
}

// A body in the look of a car of the traffic (js/traffic.js): its type and paint (linear RGB). All bodies of a type
// share one material, compiled while the game loads (`spares`): a material for each paint stopped the picture for half
// a second at every theft
function createStreetBody(type, paint) {
  const spec = BODY_SPECS[type] || BODY_SPECS.sedan;
  const g = new THREE.Group();
  const m = new THREE.Mesh(buildCarGeometry(spec, false), createLoftedCarMaterial(spec, 'own'));
  const state = new THREE.Vector4(0, 0, 0, 0); // brake, left, right, police livery (a bare Vector4 has w = 1)
  m.userData.paint = new THREE.Color(paint[0], paint[1], paint[2]);
  m.userData.carState = state;
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  return { group: g, brake: null, carState: { value: state }, dentable: [m] };
}

// One body of each type for the shader compile behind the loading screen (js/main.js, `cold`); never seen in the game
function spares(scene) {
  return Object.keys(BODY_SPECS).map((type) => {
    const g = createStreetBody(type, [0.5, 0.5, 0.5]).group;
    g.position.y = -60;
    g.visible = false;
    scene.add(g);
    return g;
  });
}

// Push the vertices within `r` m of a knock inwards. The point and the normal (pointing out of the obstacle, into the
// car) are in the car's own frame.
function dent(body, x, y, z, nx, nz, depth) {
  const r = 0.55 + depth * 1.6;
  for (const m of body.dentable) {
    const p = m.geometry.attributes.position, a = p.array;
    let hit = false;
    for (let i = 0; i < a.length; i += 3) {
      const d = Math.hypot(a[i] - x, (a[i + 1] - y) * 0.7, a[i + 2] - z);
      if (d >= r) continue;
      // the same place always moves alike, so panels that share an edge stay together
      const rough = 0.65 + 0.35 * Math.abs(Math.sin(a[i] * 31.7 + a[i + 1] * 17.3 + a[i + 2] * 23.9));
      const k = (1 - d / r) * depth * rough;
      a[i] += nx * k; a[i + 2] += nz * k;
      a[i + 1] -= k * 0.12;
      hit = true;
    }
    if (!hit) continue;
    p.needsUpdate = true;
    m.geometry.computeVertexNormals();
  }
}

export { TAIL, PURPLE, SILVER, createKanciak, createStreetBody, spares, dent, material, box, panels, textPlane };
