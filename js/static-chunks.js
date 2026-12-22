// js/static-chunks.js
// The ground of the district (lawns, asphalt, pavements, curbs, markings) used to be a handful of meshes spanning all
// of it, ~5 million triangles sent to the graphics chip every frame whichever way you looked. This cuts every big
// one-piece mesh into squares, so that three.js skips the ones out of view and scene-culling.js the ones in the haze.

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const MIN_TRIANGLES = 20000, MIN_RADIUS = 900;

function cut(mesh, cell) {
  const geo = mesh.geometry, idx = geo.index, attrs = Object.entries(geo.attributes);
  const pos = geo.attributes.position, n = idx ? idx.count : pos.count;
  const at = (k) => (idx ? idx.getX(k) : k);
  const cells = new Map();
  for (let t = 0; t + 2 < n; t += 3) {
    const a = at(t), b = at(t + 1), c = at(t + 2);
    const x = (pos.getX(a) + pos.getX(b) + pos.getX(c)) / 3, z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    const key = `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
    let list = cells.get(key);
    if (!list) cells.set(key, (list = []));
    list.push(a, b, c);
  }
  const out = [];
  for (const [key, list] of cells) {
    const map = new Map(), index = new Uint32Array(list.length), from = [];
    list.forEach((v, i) => {
      let j = map.get(v);
      if (j === undefined) { j = from.length; map.set(v, j); from.push(v); }
      index[i] = j;
    });
    const g = new THREE.BufferGeometry();
    for (const [name, a] of attrs) {
      const s = a.itemSize, src = a.array, arr = new src.constructor(from.length * s);
      from.forEach((v, j) => { for (let k = 0; k < s; k++) arr[j * s + k] = src[v * s + k]; });
      g.setAttribute(name, new THREE.BufferAttribute(arr, s, a.normalized));
    }
    g.setIndex(new THREE.BufferAttribute(from.length < 65536 ? new Uint16Array(index) : index, 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mesh.material);
    m.name = `${mesh.name} ${key}`;
    m.castShadow = mesh.castShadow; m.receiveShadow = mesh.receiveShadow; m.renderOrder = mesh.renderOrder;
    m.layers.mask = mesh.layers.mask;
    m.position.copy(mesh.position); m.quaternion.copy(mesh.quaternion); m.scale.copy(mesh.scale);
    m.updateMatrix(); m.matrixAutoUpdate = false;
    m.userData = { ...mesh.userData };
    if (out.length) m.userData.sharesPipelineWith = out[0];
    out.push(m);
  }
  return out;
}

// Cuts the big meshes below the roots; gives back the pieces ({ mesh, x, y, z, r }) for the distance checks
function chunkStatic(roots, cell = 320) {
  const big = [];
  for (const root of roots) root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || !o.visible || o.frustumCulled === false) return;
    const g = o.geometry;
    if ((g.index ? g.index.count : g.attributes.position.count) / 3 < MIN_TRIANGLES) return;
    if (Object.values(g.attributes).some((a) => a.isInterleavedBufferAttribute || a.isInstancedBufferAttribute)) return;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (g.boundingSphere.radius < MIN_RADIUS) return;
    big.push(o);
  });
  const pieces = [];
  for (const o of big) {
    // a mesh standing right in the scene gets a group of its own, so that it can be frozen
    let parent = o.parent;
    const list = cut(o, cell);
    parent.remove(o);
    if (parent.isScene) { const g = new THREE.Group(); g.name = o.name; parent.add(g); parent = g; }
    o.geometry.dispose();
    parent.add(...list);
    parent.updateMatrixWorld(true);
    for (const m of list) {
      const s = m.geometry.boundingSphere.clone().applyMatrix4(m.matrixWorld);
      pieces.push({ mesh: m, x: s.center.x, y: s.center.y, z: s.center.z, r: s.radius });
    }
  }
  return pieces;
}

// Nothing under these roots ever moves: work out where everything is once, and spare three.js asking thousands of
// objects about it in every pass of every frame (a third of the processor's time before)
function freeze(roots) {
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.updateMatrixWorld = () => {};
  }
}

// The opposite cut, for the many small meshes: those of a root that share a material (and its shadow, layer and
// vertex layout) become one mesh per `cell` x `cell` m square. A draw call costs the processor ~20 us in each of the
// three passes (view, two shadow cascades), the graphics chip hardly notices a few thousand triangles more.
// match(mesh) picks the candidates. Gives back the new meshes.
function mergeStatic(roots, cell, match = () => true) {
  const groups = new Map(), made = [], pipelines = new Map();
  for (const root of roots) {
    root.updateMatrixWorld(true);
    const inverse = root.matrixWorld.clone().invert(), sphere = new THREE.Sphere();
    const members = [];
    root.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || !o.visible || o.frustumCulled === false) return;
      if (o.morphTargetInfluences || o.userData.shadowProxy || o.userData.keep || Object.prototype.hasOwnProperty.call(o, 'onBeforeRender') || !match(o)) return;
      const g = o.geometry, attrs = Object.entries(g.attributes);
      if (attrs.some(([, a]) => a.isInterleavedBufferAttribute || a.isInstancedBufferAttribute) || g.groups.length) return;
      if (!g.boundingSphere) g.computeBoundingSphere();
      sphere.copy(g.boundingSphere).applyMatrix4(o.matrixWorld);
      if (sphere.radius > cell) return; // the big ones are cut by chunkStatic
      const sig = attrs.map(([n, a]) => `${n}:${a.itemSize}:${a.array.constructor.name}`).join(',') + (g.index ? ':i' : ':n');
      const key = [root.uuid, o.material.uuid, o.castShadow, o.receiveShadow, o.layers.mask, o.renderOrder, sig,
        Math.floor(sphere.center.x / cell), Math.floor(sphere.center.z / cell)].join('|');
      members.push([key, o, sig]);
    });
    for (const [key, o, sig] of members) {
      let e = groups.get(key);
      if (!e) groups.set(key, (e = { root, inverse, sig, list: [] }));
      e.list.push(o);
    }
  }
  for (const [key, { root, inverse, sig, list }] of groups) {
    if (list.length < 2) continue;
    const first = list[0];
    const geos = list.map((o) => o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, o.matrixWorld)));
    const merged = mergeGeometries(geos, false);
    if (!merged) continue;
    merged.computeBoundingSphere();
    const m = new THREE.Mesh(merged, first.material);
    m.name = first.name.replace(/ ?[-\d,]+$/, '') || first.material.name || 'Merged';
    m.castShadow = first.castShadow; m.receiveShadow = first.receiveShadow; m.renderOrder = first.renderOrder;
    m.layers.mask = first.layers.mask;
    m.matrixAutoUpdate = false;
    const pk = first.material.uuid + '|' + sig + '|' + first.castShadow;
    if (pipelines.has(pk)) m.userData.sharesPipelineWith = pipelines.get(pk); else pipelines.set(pk, m);
    for (const o of list) { o.parent.remove(o); o.geometry.dispose(); }
    root.add(m);
    made.push(m);
  }
  return made;
}

export { chunkStatic, cut, freeze, mergeStatic };
