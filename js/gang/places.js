// js/gang/places.js
// What stands in the open between the blocks and was missing in 2.0: stair entrances with a canopy and an intercom,
// pavilions with shops, kiosks, bus shelters, billboards and poster pillars, fences and hedges, playgrounds, a pitch
// behind a wire fence, rubble, tyres, pallets and stripped wrecks on bricks, road signs, puddles, manholes, and the
// washing and junk on balconies. Placed by rule from the map (the same place gets the same thing every time), as
// instanced sets (one draw per kind), the thickest along the job's route and in the yard of its end.
// The places where people stand and pigeons sit are handed on as `spots` for js/gang/life.js.

import * as THREE from 'three/webgpu';
import { attribute, texture, uv, vec2, vec3, float, mix, positionWorld } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUILDINGS, ISLAND_BOUNDS, SIDEWALKS, blockAt, buildingAt, nearestRoads } from '../city-config.js';
import { groundY } from '../terrain.js';
import { noise2D } from '../tsl-materials.js';
import { findRoute } from '../gps-route.js';
import { JOB, JOB2, kept } from './rules.js';
import { Batch, piece, block, tube, rnd } from './dressing.js';

const CURB = ISLAND_BOUNDS.sidewalkHeight;

const MODELS = {
  // all sets stand on y = 0 with their back at z = 0 and their front (the street side, the way people look) at +z
  entrance: () => [
    block(2.5, 2.4, 0.1, 0, 1.2, 0.05, 0x8a8576), block(1.25, 2.05, 0.07, 0, 1.03, 0.12, 0x3b463d), block(0.72, 0.42, 0.04, 0, 1.62, 0.17, 0x1d252a),
    block(0.18, 0.3, 0.05, 0.98, 1.25, 0.14, 0x9c9b92), block(0.12, 0.05, 0.03, 0.98, 1.36, 0.18, 0x2a2d2b), block(0.34, 0.1, 0.22, 0, 2.28, 0.2, 0xc6bd96),
    block(2.9, 0.1, 1.5, 0, 2.55, 0.8, 0x55584f), block(2.9, 0.2, 0.06, 0, 2.45, 1.52, 0x47483f), tube(0.035, 0.035, 2.5, -1.38, 0, 1.42, 0x5a5b58, 4), tube(0.035, 0.035, 2.5, 1.38, 0, 1.42, 0x5a5b58, 4),
    block(2.0, 0.48, 0.5, 0, 0.24, 0.25, 0x86837a), block(1.9, 0.32, 0.45, 0, 0.16, 0.72, 0x7d7a71), block(1.8, 0.16, 0.4, 0, 0.08, 1.15, 0x74716a),
    block(0.04, 0.04, 1.4, 1.02, 1.0, 0.85, 0x6a6c6a), tube(0.02, 0.02, 1.0, 1.02, 0.1, 1.4, 0x6a6c6a, 4), tube(0.02, 0.02, 1.0, 1.02, 0.4, 0.2, 0x6a6c6a, 4),
    block(2.3, 0.45, 0.03, 0, 0.22, 0.11, 0x3a342d), block(0.35, 0.05, 0.3, -0.8, 0.5, 0.2, 0x2e2a25), // a doormat's dirt, an ashtray
  ],
  pavilion: () => [
    block(9, 3.0, 5, 0, 1.5, 0, 0x8a8271), block(9.6, 0.22, 5.6, 0, 3.12, 0, 0x4a4b49), block(9.2, 0.95, 0.14, 0, 3.7, 2.5, 0x55564f),
    block(2.4, 2.3, 0.08, -2.8, 1.18, 2.54, 0x687069), ...[0.4, 0.9, 1.4, 1.9].map((y) => block(2.4, 0.05, 0.1, -2.8, y, 2.54, 0x4b514c)),
    block(2.7, 1.3, 0.06, 0.9, 1.5, 2.53, 0x1a2328), ...[-0.4, 0.5, 1.4].map((x) => block(0.04, 1.3, 0.08, 0.9 + x, 1.5, 2.56, 0x2a2b2a)),
    block(1.05, 2.1, 0.07, 3.4, 1.07, 2.54, 0x58392b), block(0.12, 0.05, 0.05, 3.0, 1.0, 2.6, 0xaaa99f),
    piece(new THREE.BoxGeometry(4.8, 0.08, 1.4).rotateX(0.2).translate(0.9, 2.5, 3.15), 0x9c4a3a), tube(0.03, 0.03, 2.3, -1.5, 0, 3.7, 0x555, 4), tube(0.03, 0.03, 2.3, 3.3, 0, 3.7, 0x555, 4),
    block(0.85, 0.5, 0.55, -0.6, 0.25, 3.2, 0x7a6a3c), block(0.85, 0.5, 0.55, 0.45, 0.25, 3.3, 0x6a3c2c), block(0.7, 0.4, 0.5, 1.4, 0.2, 3.25, 0x56633a),
    block(1.0, 2.0, 0.06, -2.2, 1.0, -2.53, 0x4a3b30), block(0.8, 0.5, 0.4, 2.4, 2.3, -2.7, 0xc3c1b6), tube(0.05, 0.05, 3.1, 3.9, 0, -2.58, 0x5a5e5c, 5), block(2.6, 0.9, 0.03, 0.4, 1.5, -2.52, 0x3d3a33), block(0.9, 0.5, 0.5, -3.6, 0.25, -2.9, 0x6a6c68), // the back: a service door, an air conditioner, a pipe, a tag, crates
    block(0.5, 0.35, 0.4, -4.0, 0.18, 2.9, 0x2a2c30), block(0.9, 1.3, 0.5, 4.2, 0.65, 2.9, 0x6d6a60), block(0.6, 0.6, 0.12, 3.9, 2.2, 2.6, 0xb5b0a0),
  ],
  kiosk: () => [
    block(2.4, 2.5, 2.0, 0, 1.25, 0, 0x7b8a72), block(2.7, 0.15, 2.3, 0, 2.58, 0, 0x4a4b49), block(1.7, 0.8, 0.05, 0, 1.5, 1.03, 0x14191c),
    block(1.9, 0.07, 0.45, 0, 1.05, 1.22, 0x5b594f), ...[-0.55, 0, 0.55].map((x, i) => block(0.32, 0.42, 0.03, x, 1.45, 1.07, [0x9a3a30, 0x3a5a8a, 0xc9a94a][i])),
    piece(new THREE.BoxGeometry(2.2, 0.06, 0.9).rotateX(0.25).translate(0, 2.15, 1.45), 0xa5482f), block(0.7, 1.0, 0.05, 1.7, 0.5, 1.5, 0xcdc5ac), block(0.06, 1.0, 0.5, 1.7, 0.5, 1.5, 0x5a5b58),
    block(0.5, 0.35, 0.3, -1.65, 0.18, 1.2, 0x6a6c3a), block(0.04, 1.5, 0.9, 1.22, 1.15, 0.2, 0x3d453b),
  ],
  shelter: () => [
    block(3.7, 0.09, 1.8, 0, 2.5, 0.78, 0x3f4650), block(3.6, 0.7, 0.04, 0, 0.3 + 1.2, 0.04, 0x2c3a40), block(0.05, 2.15, 1.45, -1.78, 1.2, 0.72, 0x2c3a40),
    tube(0.04, 0.04, 2.5, 1.78, 0, 1.45, 0x555a5e, 4), tube(0.04, 0.04, 2.5, -1.78, 0, 1.45, 0x555a5e, 4),
    block(2.3, 0.07, 0.42, 0, 0.5, 0.4, 0x4a3b2d), block(0.06, 0.5, 0.35, -1.0, 0.25, 0.4, 0x3a3b3a), block(0.06, 0.5, 0.35, 1.0, 0.25, 0.4, 0x3a3b3a),
    block(0.55, 0.75, 0.05, 1.2, 1.55, 0.09, 0xd1caa8), block(0.5, 0.18, 0.04, -1.2, 1.9, 0.09, 0x9a3a30),
    tube(0.035, 0.035, 3.0, 2.5, 0, 0.7, 0x686b6b, 5), block(0.5, 0.5, 0.04, 2.5, 3.05, 0.7, 0xc9a21c), block(0.4, 0.28, 0.1, 2.5, 0.45, 0.8, 0x2a2c30),
  ],
  billboard: () => [
    tube(0.1, 0.12, 5.2, -2.2, 0, 0, 0x5d5f5c, 6), tube(0.1, 0.12, 5.2, 2.2, 0, 0, 0x5d5f5c, 6), block(6.3, 3.25, 0.22, 0, 5.15, 0, 0x2a2c2d),
    block(6.3, 0.07, 0.6, 0, 3.4, 0.35, 0x666867), block(0.05, 0.5, 0.05, -2.6, 3.7, 0.4, 0x666867), block(0.05, 0.5, 0.05, 2.6, 3.7, 0.4, 0x666867),
    block(0.3, 0.1, 1.0, -1.5, 6.95, 0.7, 0x3a3b3a), block(0.3, 0.1, 1.0, 1.5, 6.95, 0.7, 0x3a3b3a),
  ],
  adpost: () => {
    const c = [0xcfc19a, 0x9a3a30, 0x3a5a8a, 0xd8d3c4, 0x6a7a3a, 0xc9a94a, 0xbfb8a6, 0x8a3a5a];
    return [piece(new THREE.CylinderGeometry(0.55, 0.58, 2.6, 10).translate(0, 1.3, 0), 0x5e5a50), piece(new THREE.CylinderGeometry(0.2, 0.63, 0.3, 10).translate(0, 2.75, 0), 0x3f403d),
      ...c.map((hex, i) => { const a = (i / c.length) * Math.PI * 2, y = 0.9 + (i % 3) * 0.5; return piece(new THREE.BoxGeometry(0.55, 0.62, 0.02).rotateY(-a).translate(Math.sin(a) * 0.56, y, Math.cos(a) * 0.56), hex); })];
  },
  panel: () => [block(3, 1.9, 0.12, 0, 0.95, 0, 0x8d8a80), block(3.06, 0.1, 0.17, 0, 1.95, 0, 0x6f6c63), block(0.14, 2.0, 0.2, -1.5, 1.0, 0, 0x777469), block(0.14, 2.0, 0.2, 1.5, 1.0, 0, 0x777469), block(0.03, 1.9, 0.14, 0, 0.95, 0, 0x6a675e), block(2.9, 0.03, 0.14, 0, 1.0, 0, 0x706d64)],
  hedge: () => [block(3.0, 1.05, 0.9, 0, 0.52, 0, 0x34452a), block(2.6, 0.3, 0.7, 0.1, 1.15, 0, 0x3c5130), block(0.5, 0.5, 0.6, -1.1, 0.35, 0.1, 0x2d3d25)],
  play: () => [
    // a sandpit, a slide, a swing, a spring rider, a bench
    block(3.2, 0.3, 3.2, -3.6, 0.15, -2.2, 0x7d6c4b), block(2.8, 0.05, 2.8, -3.6, 0.31, -2.2, 0xb4a273),
    piece(new THREE.BoxGeometry(0.6, 0.06, 2.6).rotateX(0.62).translate(3.6, 1.0, -2.0), 0x4a6aa0), block(0.62, 0.08, 0.7, 3.6, 1.95, -3.2, 0x8a3a30), tube(0.04, 0.04, 2.0, 3.25, 0, -3.3, 0x666, 4), tube(0.04, 0.04, 2.0, 3.95, 0, -3.3, 0x666, 4), block(0.5, 1.9, 0.06, 3.6, 0.95, -3.55, 0x7a6a3c),
    tube(0.05, 0.05, 2.5, 0.0, 0, 3.6, 0x7a3a30, 5), tube(0.05, 0.05, 2.5, 3.2, 0, 3.6, 0x7a3a30, 5), block(3.4, 0.1, 0.1, 1.6, 2.5, 3.6, 0x7a3a30), block(0.45, 0.05, 0.22, 0.8, 0.5, 3.6, 0x2a2c30), block(0.02, 2.0, 0.02, 0.8, 1.5, 3.6, 0x555), block(0.02, 2.0, 0.02, 2.4, 1.5, 3.6, 0x555), block(0.45, 0.05, 0.22, 2.4, 0.5, 3.6, 0x8a3a30),
    block(0.5, 0.7, 0.9, -3.0, 0.4, 3.4, 0x3a6a8a), tube(0.04, 0.04, 0.4, -3.0, 0, 3.4, 0x666, 4), block(1.6, 0.06, 0.4, 0, 0.45, -5.2, 0x5b3f28), block(0.06, 0.45, 0.4, -0.7, 0.22, -5.2, 0x4c4d4c), block(0.06, 0.45, 0.4, 0.7, 0.22, -5.2, 0x4c4d4c),
    block(0.4, 0.4, 0.3, 4.6, 0.2, 2.0, 0x23262a), block(0.3, 0.05, 0.3, 1.4, 0.02, 0.5, 0x8a3a30),
  ],
  court: () => {
    const W = 11, L = 21, out = [block(L * 2 + 1, 0.06, W * 2 + 1, 0, 0.03, 0, 0x4f5b52), block(0.1, 0.01, W * 2, 0, 0.07, 0, 0xc4c2b4), block(L * 2, 0.01, 0.1, 0, 0.07, -W, 0xc4c2b4), block(L * 2, 0.01, 0.1, 0, 0.07, W, 0xc4c2b4), block(0.1, 0.01, W * 2, -L, 0.07, 0, 0xc4c2b4), block(0.1, 0.01, W * 2, L, 0.07, 0, 0xc4c2b4)];
    for (const sx of [-1, 1]) { // goals
      out.push(tube(0.05, 0.05, 2.2, sx * L, 0, -1.8, 0xb8b6aa, 4), tube(0.05, 0.05, 2.2, sx * L, 0, 1.8, 0xb8b6aa, 4), block(0.06, 0.06, 3.6, sx * L, 2.2, 0, 0xb8b6aa));
    }
    for (let x = -L - 0.5; x <= L + 0.5; x += 3.5) for (const z of [-W - 0.5, W + 0.5]) out.push(tube(0.05, 0.05, 3.4, x, 0, z, 0x4a524d, 4));
    for (let z = -W; z <= W; z += 3.5) for (const x of [-L - 0.5, L + 0.5]) out.push(tube(0.05, 0.05, 3.4, x, 0, z, 0x4a524d, 4));
    for (const y of [0.9, 1.8, 3.4]) {
      out.push(block(L * 2 + 1, 0.03, 0.03, 0, y, -W - 0.5, 0x59615b), block(L * 2 + 1, 0.03, 0.03, 0, y, W + 0.5, 0x59615b), block(0.03, 0.03, W * 2 + 1, -L - 0.5, y, 0, 0x59615b), block(0.03, 0.03, W * 2 + 1, L + 0.5, y, 0, 0x59615b));
    }
    return out;
  },
  junkA: () => [ // a heap of rubbish bags and a stack of tyres
    block(1.6, 0.5, 1.2, 0, 0.25, 0, 0x1c1d1f), block(0.7, 0.6, 0.7, -0.3, 0.55, 0.1, 0x23262a), block(0.6, 0.4, 0.6, 0.55, 0.45, -0.2, 0x2f4668), block(0.5, 0.35, 0.5, -0.8, 0.2, 0.7, 0x3b5a3c),
    block(0.4, 0.3, 0.4, 0.9, 0.15, 0.7, 0x8a7a22), block(0.35, 0.2, 0.5, 0.1, 0.9, -0.1, 0x6b5237),
    ...[0.1, 0.3, 0.5].map((y) => piece(new THREE.CylinderGeometry(0.34, 0.34, 0.2, 10).translate(2.0, y, 0.2), 0x151617)), piece(new THREE.CylinderGeometry(0.34, 0.34, 0.2, 10).rotateZ(Math.PI / 2).translate(2.5, 0.34, -0.5), 0x151617),
  ],
  junkB: () => [ // pallets and a pile of rubble
    ...[0.08, 0.3, 0.52].map((y, i) => block(1.2, 0.12, 0.8, 0.05 * i, y, 0.02 * i, 0x7a6240)), block(0.1, 0.2, 0.8, -0.5, 0.2, 0, 0x5b4a30),
    piece(new THREE.ConeGeometry(1.5, 1.0, 6).translate(2.4, 0.5, 0), 0x77736a), block(0.7, 0.4, 0.5, 1.4, 0.2, 0.6, 0x8a867c), block(0.5, 0.3, 0.8, 3.3, 0.15, -0.5, 0x6d6a62), block(0.45, 0.45, 0.45, 2.6, 0.9, 0.2, 0x9a958a),
    block(0.12, 0.8, 0.12, 1.9, 0.4, -0.2, 0x6a3a2a),
  ],
  wreck: () => [
    block(1.8, 0.5, 4.1, 0, 0.62, 0, 0x6b5a4a), block(1.55, 0.5, 2.0, 0, 1.12, -0.3, 0x5d5144), block(1.5, 0.32, 0.05, 0, 1.15, 0.72, 0x0e1112), block(1.5, 0.3, 0.05, 0, 1.12, -1.3, 0x0e1112),
    piece(new THREE.BoxGeometry(1.7, 0.05, 1.2).rotateX(-0.85).translate(0, 1.2, 1.75), 0x6b5a4a), block(0.05, 0.3, 1.2, -0.9, 0.7, 0.6, 0x23201c),
    ...[[-0.7, -1.4], [0.7, -1.4], [-0.7, 1.4], [0.7, 1.4]].flatMap(([x, z]) => [block(0.3, 0.3, 0.3, x, 0.15, z, 0x8f4a35), block(0.3, 0.3, 0.3, x, 0.45, z, 0x7d3f2c)]),
    piece(new THREE.CylinderGeometry(0.33, 0.33, 0.22, 10).rotateZ(Math.PI / 2 - 0.2).translate(1.9, 0.2, 0.8), 0x141516), block(0.9, 0.3, 0.25, -1.9, 0.15, 1.2, 0x6a6c68),
  ],
  znak: () => [tube(0.03, 0.03, 2.7, 0, 0, 0, 0x6a6c6a, 5), piece(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 12).rotateX(Math.PI / 2).translate(0, 2.45, 0.04), 0xa33a2c), piece(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 12).rotateX(Math.PI / 2).translate(0, 2.45, 0.06), 0xcfc9b6), block(0.3, 0.06, 0.04, 0, 2.45, 0.09, 0xa33a2c), block(0.3, 0.3, 0.03, 0, 1.95, 0.04, 0x2f568a)],
  // the rows along the pavements: posts against parking, the low fence of a lawn, bushes, weeds, litter, poles and wires
  slupek: () => [tube(0.055, 0.06, 0.92, 0, 0, 0, 0x55585a, 6), tube(0.062, 0.062, 0.16, 0, 0.62, 0, 0xc9c5b8, 6), tube(0.03, 0.06, 0.05, 0, 0.92, 0, 0x55585a, 6)],
  plotek: () => [block(2.4, 0.05, 0.04, 0, 0.5, 0, 0x5d6a55), block(2.4, 0.04, 0.03, 0, 0.22, 0, 0x5d6a55), ...[-1.18, -0.4, 0.4, 1.18].map((x) => block(0.05, 0.56, 0.05, x, 0.28, 0, 0x4a5545))],
  krzak: () => Array.from({ length: 15 }, (_, i) => { // bare autumn twigs fanning out of the ground, a few leaves left on them
    const a = i * 2.4, lean = 0.12 + ((i * 7) % 10) * 0.075, h = 1.05 + ((i * 5) % 7) * 0.09, tip = [Math.cos(a) * Math.sin(lean) * h, Math.cos(lean) * h, Math.sin(a) * Math.sin(lean) * h];
    const twig = piece(new THREE.ConeGeometry(0.035, h, 3, 1, true).translate(0, h / 2, 0).rotateZ(-lean).rotateY(-a), i % 2 ? 0x4a3c2c : 0x5a4a36);
    return [twig, ...[0.62, 0.8, 0.97].map((f, k) => piece(new THREE.TetrahedronGeometry(0.12 - k * 0.015).rotateY(i + k * 2).scale(1.2, 0.75, 1.2).translate(tip[0] * f + ((i + k) % 3 - 1) * 0.1, tip[1] * f, tip[2] * f + ((i * k) % 3 - 1) * 0.1), [0x5c5230, 0x6b4a26, 0x474a2a, 0x7a5a2c][(i + k) % 4]))];
  }).flat(),
  chwast: () => Array.from({ length: 9 }, (_, i) => { const a = i * 2.4, r = 0.05 + (i % 4) * 0.08, h = 0.3 + ((i * 7) % 5) * 0.11; return piece(new THREE.ConeGeometry(0.03, h, 3, 1, true).rotateZ(Math.cos(a) * 0.35).rotateX(Math.sin(a) * 0.35).translate(Math.cos(a) * r, h / 2, Math.sin(a) * r), i % 3 ? 0x7d7446 : 0x545a30); }),
  smiec: () => [block(0.1, 0.1, 0.17, 0, 0.05, 0, 0x9a3a30), piece(new THREE.CylinderGeometry(0.035, 0.035, 0.26, 6).rotateX(Math.PI / 2).translate(0.5, 0.04, 0.3), 0x2f5a35), block(0.42, 0.015, 0.3, -0.45, 0.01, 0.35, 0xb9b4a2), block(0.22, 0.09, 0.2, 0.25, 0.045, -0.5, 0xc8c3b4), block(0.14, 0.02, 0.2, -0.3, 0.01, -0.4, 0x3a5a8a)],
  slup: () => [tube(0.09, 0.15, 8.2, 0, 0, 0, 0x7f7a6e, 6), block(1.7, 0.1, 0.1, 0, 7.6, 0, 0x4d4a44), ...[-0.75, 0, 0.75].map((x) => tube(0.035, 0.035, 0.14, x, 7.65, 0, 0xb5b0a0, 5)), block(0.34, 0.5, 0.24, 0, 5.6, 0.2, 0x5a5d5a)],
  drut: () => [-0.75, 0, 0.75].map((x) => block(0.035, 0.035, 1, x, 0, 0, 0x1d1e1f)), // a metre of three wires, stretched between two poles
  // the garages of the second job: three in a row, the middle one open
  brama: () => [block(9.35, 2.4, 0.15, 0, 1.2, -2.72, 0x7c7468), ...[-4.6, -1.55, 1.55, 4.6].map((x) => block(0.15, 2.4, 5.5, x, 1.2, 0, 0x7c7468)), block(9.7, 0.14, 5.9, 0, 2.47, 0, 0x4b4a48),
    block(2.9, 2.05, 0.08, -3.07, 1.02, 2.7, 0x5d3b2c), block(2.9, 2.05, 0.08, 3.07, 1.02, 2.7, 0x3b463d), ...[-3.07, 0, 3.07].map((x) => block(3.0, 0.36, 0.1, x, 2.24, 2.7, 0x6b645a)), block(0.3, 0.05, 0.06, -2.9, 1.0, 2.78, 0x9a9a92), block(0.3, 0.05, 0.06, 2.9, 1.0, 2.78, 0x9a9a92),
    block(0.08, 2.05, 1.45, -1.66, 1.02, 3.42, 0x4a5a6a), block(0.08, 2.05, 1.45, 1.66, 1.02, 3.42, 0x4a5a6a), block(2.9, 0.02, 5.3, 0, 0.02, 0, 0x2a2927), block(2.4, 0.9, 0.4, 0, 0.45, -2.4, 0x4a3b30), block(0.9, 0.35, 0.3, -0.6, 1.05, -2.4, 0x9a3a30), block(1.1, 0.06, 0.16, 0, 2.3, 0.4, 0xfff2c8), block(3.4, 0.03, 4.2, 0, 0.03, 5.2, 0x4b4a47)],
  // balconies: washing on a line, and junk
  laundry: () => [block(2.0, 0.012, 0.012, 0, 1.6, 0.4, 0x888), tube(0.012, 0.012, 1.65, -1.0, 0, 0.4, 0x777, 4), tube(0.012, 0.012, 1.65, 1.0, 0, 0.4, 0x777, 4),
    ...[[-0.7, 0x9a3a30, 0.6], [-0.25, 0xcfc9b6, 0.7], [0.2, 0x3a5a8a, 0.55], [0.62, 0x6a7a3a, 0.65]].map(([x, hex, h]) => block(0.34, h, 0.02, x, 1.58 - h / 2, 0.4, hex)), block(0.1, 0.4, 0.02, 0.9, 1.35, 0.4, 0xd8d3c4)], // above the parapet, or nobody sees it
  junkBalcony: () => [block(0.55, 0.42, 0.4, -0.7, 0.21, 0.5, 0x8d7a5a), block(0.45, 0.4, 0.35, -0.68, 0.62, 0.5, 0x7d6a4a), block(0.4, 0.35, 0.3, -0.7, 0.99, 0.5, 0x9a8760), block(0.3, 0.3, 0.3, -0.7, 1.32, 0.5, 0x6d5c3e),
    piece(new THREE.BoxGeometry(0.04, 1.5, 0.06).rotateZ(0.12).translate(0.1, 0.75, 0.9), 0x6a3a2a), piece(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 8).rotateZ(Math.PI / 2).translate(0.2, 0.3, 0.9), 0x1c1d1f), piece(new THREE.CylinderGeometry(0.28, 0.28, 0.03, 8).rotateZ(Math.PI / 2).translate(0.0, 1.0, 0.9), 0x1c1d1f),
    block(0.9, 0.22, 0.24, 0.65, 0.11, 0.95, 0x5b3f28), block(0.8, 0.3, 0.2, 0.65, 0.37, 0.95, 0x3c4a2a), block(0.5, 0.5, 0.2, 0.65, 0.75, 0.95, 0x445530), block(0.5, 0.04, 0.5, 0.0, 0.43, 0.5, 0x6a6c6a)],
};

const SEEN = {
  brama: { seen: 320 },
  slupek: { seen: 130, cast: false }, plotek: { seen: 150, cast: false }, krzak: { seen: 230 }, chwast: { seen: 75, cast: false }, smiec: { seen: 65, cast: false }, slup: { seen: 420 }, drut: { seen: 260, cast: false },
  entrance: { seen: 190, cast: false }, pavilion: { seen: 360 }, kiosk: { seen: 300 }, shelter: { seen: 260 }, billboard: { seen: 520 }, adpost: { seen: 220, cast: false },
  hedge: { seen: 170, cast: false }, panel: { seen: 200, cast: false }, play: { seen: 220, cast: false }, court: { seen: 300, cast: false },
  junkA: { seen: 170, cast: false }, junkB: { seen: 170, cast: false }, wreck: { seen: 260, cast: false }, znak: { seen: 150, cast: false }, laundry: { seen: 100, cast: false }, junkBalcony: { seen: 100, cast: false },
};

// Shop signs and adverts in two pictures: names nobody owns
function signsTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 1024;
  const g = c.getContext('2d');
  const shops = [['WARZYWNIAK', '#3d5a2e', '#e8e2c0'], ['LOMBARD', '#2d2f36', '#d9b84a'], ['PIWA ŚWIATA', '#5a3a1f', '#e4c98a'], ['KOMIS AUTO', '#2e4766', '#e6e3dc'],
    ['SKUP ZŁOTA', '#4a1e24', '#d8b64a'], ['FRYZJER', '#6a6a66', '#2a2a2c'], ['KEBAB U ZENKA', '#6a2a1c', '#efe6c8'], ['ALKOHOLE 24H', '#1f2a24', '#c9d6a0']];
  shops.forEach(([text, bg, fg], i) => {
    const x = (i % 2) * 512, y = Math.floor(i / 2) * 128;
    g.fillStyle = bg; g.fillRect(x, y, 512, 128);
    g.strokeStyle = fg; g.lineWidth = 5; g.strokeRect(x + 8, y + 8, 496, 112);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    let size = 84; g.font = `900 ${size}px Impact, "Arial Black", sans-serif`;
    while (g.measureText(text).width > 450 && size > 24) { size -= 4; g.font = `900 ${size}px Impact, "Arial Black", sans-serif`; }
    g.fillText(text, x + 256, y + 68);
    g.fillStyle = 'rgba(10,8,6,0.35)'; g.fillRect(x + 40 + (i * 37) % 200, y, 4, 60 + (i * 53) % 60); g.fillRect(x + 300 - (i * 29) % 160, y + 70, 3, 58); // rust runs
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function adsTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const ads = [['KREDYT OD RĘKI', 'bez zaświadczeń, bez pytań', '#7a2a22', '#f0e4c0'], ['PIWO 3 ZA 10', 'tylko w tym tygodniu', '#c9a21c', '#231f14'], ['WRÓŻKA ZOFIA', 'przyszłość znam, przeszłość też', '#3a2a5a', '#e6d9b0'], ['WYWÓZ GRUZU', 'tanio, od ręki, bez faktury', '#2a4a3a', '#ece6cf']];
  ads.forEach(([head, sub, bg, fg], i) => {
    const x = (i % 2) * 512, y = Math.floor(i / 2) * 256;
    g.fillStyle = bg; g.fillRect(x, y, 512, 256);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    let size = 80; g.font = `900 ${size}px Impact, "Arial Black", sans-serif`;
    while (g.measureText(head).width > 460 && size > 24) { size -= 4; g.font = `900 ${size}px Impact, "Arial Black", sans-serif`; }
    g.fillText(head, x + 256, y + 100);
    g.font = '600 26px "Arial Narrow", Arial, sans-serif'; g.fillText(sub, x + 256, y + 170);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y + 236, 512, 20); g.fillRect(x + 380, y, 6, 90); // a torn edge, a run
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

// The paved strips along the kerbs (city-config.js SIDEWALKS), indexed: is there paving at (x, z)?
function pavement() {
  const cells = new Map(), C = 48, k = (ix, iz) => ix * 100000 + iz;
  for (const s of SIDEWALKS) for (let ix = Math.floor(s.minX / C); ix <= Math.floor(s.maxX / C); ix++) for (let iz = Math.floor(s.minZ / C); iz <= Math.floor(s.maxZ / C); iz++) (cells.get(k(ix, iz)) || cells.set(k(ix, iz), []).get(k(ix, iz))).push(s);
  const inside = (p, x, z) => { let on = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i].z > z) !== (p[j].z > z) && x < ((p[j].x - p[i].x) * (z - p[i].z)) / (p[j].z - p[i].z) + p[i].x) on = !on; return on; };
  return (x, z) => (cells.get(k(Math.floor(x / C), Math.floor(z / C))) || []).some((s) => x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ && inside(s.poly, x, z) && !s.holes.some((h) => inside(h, x, z)));
}

// Near the route of the job (and in the yard where it ends) the district is thicker with things
function routeHeat() {
  const hot = new Map();
  const mark = (x, z, r) => { for (let ix = Math.floor((x - r) / 32); ix <= Math.floor((x + r) / 32); ix++) for (let iz = Math.floor((z - r) / 32); iz <= Math.floor((z + r) / 32); iz++) hot.set(ix * 100000 + iz, 1); };
  for (const [from, to] of [[JOB.start, JOB.drop], [JOB2.car, JOB2.garage]]) try {
    const q = findRoute(from.x, from.z, to.x, to.z)?.pts || [];
    for (let i = 0; i + 3 < q.length; i += 2) {
      const l = Math.hypot(q[i + 2] - q[i], q[i + 3] - q[i + 1]), n = Math.max(1, Math.ceil(l / 20));
      for (let k = 0; k <= n; k++) mark(q[i] + ((q[i + 2] - q[i]) * k) / n, q[i + 1] + ((q[i + 3] - q[i + 1]) * k) / n, 45);
    }
  } catch { /* no route, no bonus */ }
  mark(JOB.drop.x, JOB.drop.z, 95); mark(JOB2.car.x, JOB2.car.z, 80); mark(JOB2.garage.x, JOB2.garage.z, 60);
  return (x, z) => (hot.has(Math.floor(x / 32) * 100000 + Math.floor(z / 32)) ? 1.8 : 1);
}

const wmatBase = { transparent: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };

// network: the traffic's roads; colliders: the list the solid things are added to
// parked: the matrices of the cars parked by dressing.js, which the rows leave room for
function buildPlaces(scene, { network, colliders, parked = [], low = false }) {
  const group = new THREE.Group();
  group.name = 'BielanyPlaces';
  const props = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 });
  props.colorNode = mix(vec3(1), vec3(0.55, 0.45, 0.36), noise2D(positionWorld.xz.mul(2.1).add(positionWorld.y.mul(1.9))).mul(0.55));
  const batch = Object.fromEntries(Object.entries(MODELS).map(([k, f]) => [k, new Batch(`Places ${k}`, mergeGeometries(f(), false), props, SEEN[k])]));

  const quad = new THREE.PlaneGeometry(1, 1);
  const cell = attribute('cell', 'vec2');
  const signMat = new THREE.MeshStandardNodeMaterial(wmatBase);
  const signTex = texture(signsTexture(), uv().mul(vec2(0.5, 0.125)).add(cell));
  signMat.colorNode = signTex.rgb.mul(noise2D(positionWorld.xz.mul(1.4).add(positionWorld.y.mul(2.3))).mul(0.35).add(0.7));
  const adMat = new THREE.MeshStandardNodeMaterial(wmatBase);
  const adTex = texture(adsTexture(), uv().mul(vec2(0.5, 0.5)).add(cell));
  adMat.colorNode = adTex.rgb.mul(noise2D(positionWorld.xz.mul(1.1).add(positionWorld.y.mul(1.7))).mul(0.4).add(0.65));
  const signs = new Batch('Places signs', quad, signMat, { cast: false, seen: 300 });
  const ads = new Batch('Places ads', quad.clone(), adMat, { cast: false, seen: 520 });
  // decals on the ground: puddles, manholes
  const flat = new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2);
  const pudMat = new THREE.MeshStandardNodeMaterial({ color: 0x1b2227, roughness: 0.04, metalness: 0.35, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const puddles = new Batch('Places puddles', flat, pudMat, { cast: false, seen: 110 });
  const manMat = new THREE.MeshStandardNodeMaterial({ color: 0x2b2c2b, roughness: 0.6, metalness: 0.5, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const manholes = new Batch('Places manholes', flat.clone(), manMat, { cast: false, seen: 90 });

  const pathMat = new THREE.MeshStandardNodeMaterial({ color: 0x5b4b36, roughness: 1, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const paths = new Batch('Places paths', new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), pathMat, { cast: false, seen: 150 });
  const hot = routeHeat();
  const roadClear = (x, z, m) => nearestRoads(x, z, m + 14).every((q) => q.dist - q.road.w * 0.5 > m);
  // open ground: a pavement or a lawn between the houses, not the roadway and not a house (the wide lawns of the
  // boulevards belong to no kerb island, so they are checked against the roads)
  const lawn = new Map();
  const free = (x, z) => {
    if (kept(x, z)) return false;
    if (buildingAt(x, z)) return false;
    if (blockAt(x, z)) return true;
    const k = Math.round(x) * 100003 + Math.round(z);
    let v = lawn.get(k);
    if (v === undefined) lawn.set(k, (v = roadClear(x, z, 2.2)));
    return v;
  };
  const yAt = (x, z) => groundY(x, z) + (blockAt(x, z) ? CURB : 0);
  const spots = []; // for the people: { t, x, z, y, yaw, n }
  const sites = { pigeons: [], dogs: [], manholes: [], balconies: [] };
  const stats = {};
  const count = (k) => { stats[k] = (stats[k] || 0) + 1; };
  // a box hx x hz round a point xc across and zc along the front of a set standing at (x, z); prop: the set it belongs
  // to, for a light thing that vanishes when it is broken (js/gang/index.js hideProp)
  const solid = (x, z, yaw, hx, hz, zc, h, kind, { soft = false, prop = null, xc = 0 } = {}) => {
    const cs = Math.cos(yaw), sn = Math.sin(yaw), cx = x + sn * zc + cs * xc, cz = z + cs * zc - sn * xc;
    const rx = Math.abs(cs) * hx + Math.abs(sn) * hz, rz = Math.abs(sn) * hx + Math.abs(cs) * hz, y = yAt(x, z);
    colliders.push({ minX: cx - rx, maxX: cx + rx, minZ: cz - rz, maxZ: cz + rz, minY: y - 1, maxY: y + h, base: 0, kind, ...(soft ? { soft: true } : {}), ...(prop ? { prop, at: [x, z] } : {}), obb: { cx, cz, hx, hz, cs, sn } });
  };
  // a wreck and a heap of rubble hold; bags and tyres fly
  const heap = (k, x, z, yaw) => {
    if (k === 'wreck') solid(x, z, yaw, 0.92, 2.1, 0, 1.4, 'wreck');
    else if (k === 'junkA') solid(x, z, yaw, 1.8, 0.7, 0, 0.9, 'junk', { soft: true, prop: 'junkA', xc: 0.8 });
    else solid(x, z, yaw, 2.2, 0.8, 0, 0.9, 'junk', { xc: 1.55 });
  };
  // every point of a footprint (hx x hz around its centre, shifted zc along the front) stands on a pavement or lawn
  const clear = (x, z, yaw, hx, hz, zc, margin = 0.6) => {
    const s = Math.sin(yaw), c = Math.cos(yaw);
    for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) {
      const lx = a * (hx + margin), lz = zc + b * (hz + margin);
      if (!free(x + c * lx + s * lz, z - s * lx + c * lz)) return false;
    }
    return true;
  };
  const taken = new Set(); // 14 m cells with something in them, for the second pass over the thick places
  const cellOf = (x, z) => Math.floor(x / 14) * 100000 + Math.floor(z / 14);
  const put = (k, x, z, yaw, o = {}) => { batch[k].put(x, yAt(x, z), z, yaw, o); count(k); taken.add(cellOf(x, z)); };

  // --- the jobs' own
  {
    const g = JOB2.garage;
    put('brama', g.x, g.z, g.heading);
    for (const xc of [-3.07, 3.07]) solid(g.x, g.z, g.heading, 1.6, 2.78, 0, 2.5, 'garage', { xc });
    solid(g.x, g.z, g.heading, 1.5, 0.35, -2.45, 2.5, 'garage');
  }

  // --- along the streets
  let e0 = 0;
  for (const e of network.edges) {
    e0++;
    if (e.bridge || e.len < 24) continue;
    const at = (s, off) => [e.sx + e.dx * s + e.rx * off, e.sz + e.dz * s + e.rz * off];
    const towards = Math.atan2(-e.rx, -e.rz), along = Math.atan2(e.dx, e.dz); // facing the road; along it
    for (let s = 20 + rnd(e0, 5) * 30, h = 1; s < e.len - 20; s += (h > 1 ? 22 : 38) + rnd(e0, s) * (h > 1 ? 24 : 40)) {
      const [mx, mz] = at(s, e.half + 6), r = rnd(e0 * 1.7, s);
      h = hot(mx, mz);
      if (r < 0.1 * h) { // a pavilion with shops
        const [x, z] = at(s, e.half + 7.9);
        if (clear(x, z, towards, 4.8, 2.5, 0, 1.2)) {
          const sign = Math.floor(rnd(s, e0 + 3) * 8);
          put('pavilion', x, z, towards);
          solid(x, z, towards, 4.6, 2.55, 0, 3.4, 'pavilion');
          for (const xc of [-1.5, 3.3]) solid(x, z, towards, 0.05, 0.05, 3.7, 2.3, 'pole', { xc }); // the posts of the awning
          solid(x, z, towards, 1.45, 0.3, 3.2, 0.5, 'fence', { xc: 0.4 }); // the crates out front
          const fx = Math.sin(towards) * 2.64, fz = Math.cos(towards) * 2.64, sh = (rnd(s, 9) - 0.5) * 2; // the board sits on the parapet, off centre
          signs.put(x + fx + Math.cos(towards) * sh, yAt(x, z) + 3.7, z + fz - Math.sin(towards) * sh, towards, { sx: 5.2, sy: 0.85, sz: 1, extra: [(sign % 2) * 0.5, 0.875 - Math.floor(sign / 2) * 0.125] });
          count('szyldy');
          spots.push({ t: 'sklep', x: x + Math.sin(towards) * 5.3, z: z + Math.cos(towards) * 5.3, y: yAt(x, z), yaw: towards, n: 2 + (rnd(s, 4) < 0.4 ? 1 : 0) });
          sites.pigeons.push([x + Math.sin(towards) * 5.8, z + Math.cos(towards) * 5.8]);
          continue;
        }
      }
      if (r < 0.2 * h) { // a kiosk
        const [x, z] = at(s, e.half + 5.4);
        if (clear(x, z, towards, 1.4, 1.1, 0, 1.4)) {
          put('kiosk', x, z, towards);
          solid(x, z, towards, 1.25, 1.22, 0.2, 2.7, 'kiosk'); // with its counter
          spots.push({ t: 'kiosk', x: x + Math.sin(towards) * 2.3, z: z + Math.cos(towards) * 2.3, y: yAt(x, z), yaw: towards, n: 1 + (rnd(s, 6) < 0.5 ? 1 : 0) });
          continue;
        }
      }
      if (r < 0.29 * h && e.len > 50) { // a bus shelter
        const [x, z] = at(s, e.half + 4.7);
        if (clear(x, z, towards, 2.0, 1.0, 0.8, 0.6)) {
          put('shelter', x, z, towards);
          solid(x, z, towards, 1.85, 0.3, 0.25, 2.5, 'shelter'); // the back wall with the bench
          solid(x, z, towards, 0.06, 0.72, 0.72, 2.4, 'shelter', { xc: -1.78 });
          for (const [xc, zc] of [[1.78, 1.45], [2.5, 0.7]]) solid(x, z, towards, 0.06, 0.06, zc, 2.6, 'pole', { xc }); // the front post, the stop's own sign
          spots.push({ t: 'przystanek', x: x + Math.sin(towards) * 1.3, z: z + Math.cos(towards) * 1.3, y: yAt(x, z), yaw: towards, n: 1 + Math.floor(rnd(s, 8) * 3) });
          continue;
        }
      }
      if (r < 0.33 * h) { // a billboard behind the pavement
        const [x, z] = at(s, e.half + 10.5);
        if (clear(x, z, towards, 3.3, 0.4, 0, 1.0)) {
          put('billboard', x, z, towards);
          for (const xc of [-2.2, 2.2]) solid(x, z, towards, 0.14, 0.14, 0, 7, 'pole', { xc }); // the posts: there is room between them
          const a = Math.floor(rnd(s, 2) * 4);
          ads.put(x + Math.sin(towards) * 0.12, yAt(x, z) + 5.15, z + Math.cos(towards) * 0.12, towards, { sx: 6.0, sy: 3.0, sz: 1, extra: [(a % 2) * 0.5, 0.5 - Math.floor(a / 2) * 0.5] });
          count('reklamy');
          continue;
        }
      }
      if (r < 0.4 * h) { // a poster pillar
        const [x, z] = at(s, e.half + 3.6);
        if (free(x, z) && free(...at(s + 1, e.half + 3.6)) && free(...at(s - 1, e.half + 3.6))) { put('adpost', x, z, rnd(s, 7) * 6); solid(x, z, 0, 0.55, 0.55, 0, 3, 'pole'); continue; }
      }
      if (r < 0.46 * h && rnd(s, 15) < 0.5) { // a stretch of concrete-panel fence round some plot, with a path trodden to it
        const n = 3 + Math.floor(rnd(s, 16) * 4), off = e.half + 7.5 + rnd(s, 17) * 2;
        let made = 0;
        for (let k = 0; k < n; k++) {
          const [x, z] = at(s + k * 3, off);
          if (!clear(x, z, along, 1.6, 0.3, 0, 0.5)) break;
          put('panel', x, z, Math.atan2(-e.dz, e.dx)); solid(x, z, Math.atan2(-e.dz, e.dx), 1.5, 0.12, 0, 2.0, 'fence'); made++;
        }
        if (made) { const [x, z] = at(s + (made * 3) / 2, e.half + 4.3 + 4); if (free(x, z) && rnd(s, 18) < 0.8) { paths.put(x, yAt(x, z) + 0.02, z, towards, { sx: 1.0, sy: 1, sz: 8 }); count('sciezki'); } continue; }
      }
      if (r < 0.58 * h) { // a pile of something behind the pavement
        const [x, z] = at(s, e.half + 8.5 + rnd(s, 3) * 3);
        if (clear(x, z, along, 2.2, 1.0, 0, 0.8)) {
          const k = rnd(s, 12) < 0.35 ? 'wreck' : rnd(s, 12) < 0.65 ? 'junkA' : 'junkB';
          put(k, x, z, rnd(s, 11) * 6.28);
          heap(k, x, z, rnd(s, 11) * 6.28);
          if (k === 'junkA') sites.pigeons.push([x, z]);
          continue;
        }
      }
    }
    // signs at the end of a street, puddles and manholes on the roadway
    for (let s = 14 + rnd(e0, 31) * 10; s < e.len - 8; s += 26 + rnd(e0, s + 4) * 20) {
      const r = rnd(e0 * 2.3, s);
      if (r < 0.2) { const [x, z] = at(s, e.half + 0.7); if (free(x, z)) { put('znak', x, z, towards); solid(x, z, 0, 0.12, 0.12, 0, 2.7, 'sign', { soft: true, prop: 'znak' }); } }
      else if (r < 0.46 && !e.divided) { const [x, z] = at(s, e.half - 0.9 - rnd(s, 3) * 0.7); puddles.put(x, groundY(x, z) + 0.03, z, along, { sx: 1.1 + rnd(s, 4) * 1.4, sy: 1, sz: 0.7 + rnd(s, 5) * 1.0 }); count('kaluze'); }
      else if (r < 0.6) { const [x, z] = at(s, e.half * (0.35 + rnd(s, 6) * 0.3)); manholes.put(x, groundY(x, z) + 0.03, z, 0, { s: 0.42 }); count('studzienki'); if (rnd(s, 7) < 0.3) sites.manholes.push([x, z]); }
    }
  }

  // --- the second pass: on the route and in the yard of its end no 25 m of street is left with nothing in it
  // (the first pass is chance, and on the wide lawns of a boulevard chance gives out)
  for (const e of network.edges) {
    if (e.bridge || e.len < 24) continue;
    const at = (s, off) => [e.sx + e.dx * s + e.rx * off, e.sz + e.dz * s + e.rz * off];
    const towards = Math.atan2(-e.rx, -e.rz), along = Math.atan2(-e.dz, e.dx);
    for (let s = 10 + rnd(e.len, 1) * 8; s < e.len - 8; s += 14) {
      const [mx, mz] = at(s, e.half + 7);
      if (hot(mx, mz) <= 1) continue;
      const c = cellOf(mx, mz);
      if ([-1, 0, 1].some((a) => [-1, 0, 1].some((b) => taken.has(c + a * 100000 + b)))) continue;
      const order = ['adpost', 'junkA', 'panel', 'junkB', 'wreck', 'znak'].sort((a, b) => rnd(s, a.length) - rnd(s, b.length + 3));
      let done = false;
      for (const kind of order) {
        for (const off of [e.half + 5.2, e.half + 7, e.half + 9.5, e.half + 12]) {
          const [x, z] = at(s, off), r = rnd(s, off);
          if (kind === 'adpost' && free(x, z) && free(...at(s + 1, off)) && free(...at(s - 1, off))) { put('adpost', x, z, r * 6); solid(x, z, 0, 0.55, 0.55, 0, 3, 'pole'); done = true; }
          else if ((kind === 'junkA' || kind === 'junkB') && clear(x, z, along, 2.2, 1.0, 0, 0.6)) { put(kind, x, z, r * 6.28); heap(kind, x, z, r * 6.28); if (kind === 'junkA') sites.pigeons.push([x, z]); spots.push({ t: 'klatka', x: x + 1.8, z: z + 1.8, y: yAt(x, z), yaw: 0, n: 2 }); done = true; }
          else if (kind === 'wreck' && clear(x, z, 0, 1.2, 2.2, 0, 0.6)) { put('wreck', x, z, r * 6.28); heap('wreck', x, z, r * 6.28); done = true; }
          else if (kind === 'panel') {
            let made = 0;
            for (let k = 0; k < 4; k++) { const [px, pz] = at(s + k * 3, off); if (!clear(px, pz, along, 1.6, 0.3, 0, 0.5)) break; put('panel', px, pz, along); solid(px, pz, along, 1.5, 0.12, 0, 2.0, 'fence'); made++; }
            if (made) { const [px, pz] = at(s + made * 1.5, off - 2); if (free(px, pz)) spots.push({ t: 'klatka', x: px, z: pz, y: yAt(px, pz), yaw: 0, n: 2 }); done = true; }
          } else if (kind === 'znak' && off < e.half + 6 && free(x, z)) { put('znak', x, z, towards); solid(x, z, 0, 0.12, 0.12, 0, 2.7, 'sign', { soft: true, prop: 'znak' }); done = true; }
          if (done) break;
        }
        if (done) break;
      }
    }
  }

  // --- the rows: what a street is lined with, so that it goes past the car and does not just lie there
  const paved = pavement(), near = new Set();
  for (let i = 0; i < parked.length; i += 16) near.add(Math.round(parked[i + 12] / 5) * 100003 + Math.round(parked[i + 14] / 5));
  const byCar = (x, z) => [-1, 0, 1].some((a) => [-1, 0, 1].some((b) => near.has((Math.round(x / 5) + a) * 100003 + Math.round(z / 5) + b)));
  // the right side of every street, then the left of those that nobody has lined yet (a wide road with a strip of green
  // between its carriageways)
  const lined = new Set(), strip = (x, z) => Math.round(x / 5) * 100003 + Math.round(z / 5);
  for (const side of [1, -1]) for (let i = 0; i < network.edges.length; i++) {
    const e = network.edges[i], e0 = (i + 1) * (side > 0 ? 1 : 1.37);
    if (e.bridge || e.len < 24) continue;
    const at = (s, off) => [e.sx + e.dx * s + e.rx * off * side, e.sz + e.dz * s + e.rz * off * side];
    const towards = Math.atan2(-e.rx * side, -e.rz * side), across = Math.atan2(-e.dz, e.dx);
    const main = hot(...at(e.len / 2, e.half + 4)) > 1 || hot(...at(12, e.half + 4)) > 1 || hot(...at(e.len - 12, e.half + 4)) > 1;
    // how far out the paving goes at s; 0 where there is none
    const edgeAt = (s) => { let last = 0; for (let off = e.half + 0.4; off < e.half + 9; off += 0.4) { if (paved(...at(s, off))) last = off; else if (last || off > e.half + 2.6) break; } return last; };
    const fence = rnd(e0, 41) < (main ? 0.75 : 0.4), wires = rnd(e0, 42) < (main ? 0.6 : 0.3);
    let posts = 0, gap = 4 + rnd(e0, 43) * 10, rail = 0, railGap = 0, pole = null, poleAt = 14 + rnd(e0, 44) * 8;
    for (let s = 9; s < e.len - 9; s += 2.4) {
      const r = rnd(e0 * 0.7, s), key = strip(...at(s, e.half + 1));
      let W = edgeAt(s);
      if (side < 0 && W && [0, 1, -1, 100003, -100003].some((q) => lined.has(key + q))) W = 0;
      if (W && side > 0) lined.add(key);
      // posts at the kerb, in runs, where nobody has parked
      if (posts > 0) { posts--; const [x, z] = at(s, e.half + 0.42); if (W && !byCar(x, z) && !kept(x, z) && roadClear(x, z, 0.1)) { put('slupek', x, z, 0); solid(x, z, 0, 0.07, 0.07, 0, 0.95, 'post', { soft: true, prop: 'slupek' }); } if (!posts) gap = 7 + rnd(s, e0) * (main ? 22 : 60); }
      else if ((gap -= 2.4) <= 0) posts = 4 + Math.floor(rnd(e0, s + 1) * 9);
      if (!W) { if (wires) pole = null; continue; }
      // the low fence between the paving and the lawn
      if (rail > 0) {
        rail--;
        const [x, z] = at(s, W + 0.35);
        if (fence && free(x, z) && free(...at(s - 1.2, W + 0.35)) && free(...at(s + 1.2, W + 0.35)) && !paved(x, z) && !paved(...at(s, W + 1.2)) && roadClear(x, z, 0.8)) { put('plotek', x, z, across); solid(x, z, across, 1.2, 0.05, 0, 0.55, 'rail', { soft: true, prop: 'plotek' }); }
        if (!rail) railGap = 2 + Math.floor(rnd(s, e0 + 8) * 5);
      } else if (--railGap <= 0) rail = 5 + Math.floor(rnd(e0, s + 2) * 12);
      // bushes on the lawn, singly and in clumps
      if (r < (main ? 0.42 : 0.2)) {
        const n = 1 + Math.floor(rnd(s, 45 + e0) * 3), off = W + 1.8 + rnd(s, 46 + e0) * 9;
        for (let k = 0; k < n; k++) {
          const [x, z] = at(s + (k - 1) * 1.5, off + rnd(k, s) * 1.6), t = 0.75 + rnd(k + 2, s) * 0.6;
          if (!free(x, z) || paved(x, z) || !roadClear(x, z, 1.8)) continue;
          put('krzak', x, z, rnd(s, k) * 6.28, { sx: 0.8 + rnd(k, s + 5) * 0.6, sy: 0.65 + rnd(k, s + 6) * 0.75, sz: 0.8 + rnd(k, s + 7) * 0.6, tint: [t * 1.1, t, t * 0.85] });
          solid(x, z, 0, 0.6, 0.6, 0, 1.0, 'hedge', { soft: true, prop: 'krzak' });
        }
      }
      // weeds at the edge of the paving and out on the grass
      for (let k = 0; k < (main ? 5 : 1); k++) {
        const [x, z] = at(s + rnd(k, s + e0) * 2.4, k < 2 ? W + 0.15 + rnd(s, k + 50) * 0.4 : W + 0.6 + rnd(s, k + 50) * 8);
        if (free(x, z) && !paved(x, z) && roadClear(x, z, 0.6)) put('chwast', x, z, rnd(s, k) * 6.28, { s: 0.8 + rnd(k, s) * 0.9 });
      }
      // litter: in the gutter, on the paving
      if (rnd(s, e0 + 60) < (main ? 0.4 : 0.12)) { const [x, z] = at(s + 1, rnd(s, 61) < 0.4 ? e.half - 0.35 : e.half + 0.6 + rnd(s, 62) * (W - e.half - 0.6)); batch.smiec.put(x, groundY(x, z) + (blockAt(x, z) ? CURB : 0) + 0.02, z, rnd(s, 63) * 6.28); count('smiec'); }
      // poles with wires from one to the next
      if (wires && s >= poleAt) {
        const [x, z] = at(s, W + 0.75);
        if (free(x, z) && roadClear(x, z, 0.8)) {
          poleAt = s + 27;
          put('slup', x, z, across); solid(x, z, 0, 0.13, 0.13, 0, 8, 'pole');
          const y = yAt(x, z) + 7.8;
          if (pole && Math.hypot(pole[0] - x, pole[2] - z) < 42) {
            const L = Math.hypot(x - pole[0], z - pole[2]), wy = Math.atan2(x - pole[0], z - pole[2]);
            // two straight halves, sagging in the middle
            for (const f of [0.25, 0.75]) batch.drut.put(pole[0] + (x - pole[0]) * f, pole[1] + (y - pole[1]) * f - 0.12, pole[2] + (z - pole[2]) * f, wy, { sx: 1, sy: 1, sz: L / 2 });
            count('druty');
          }
          pole = [x, y, z];
        }
      }
      // somebody walking up and down, alone or two together
      if (rnd(s, e0 + 70) < (main ? 0.07 : 0.02) && W - e.half > 1.2) { const [x, z] = at(s, (W + e.half) / 2 + 0.4); spots.push({ t: 'spacer', x, z, y: yAt(x, z), yaw: towards, n: rnd(s, 71) < 0.35 ? 2 : 1 }); }
    }
  }

  // --- on and around the houses
  const bal = scene.getObjectByName('BalconySlabs');
  for (const b of BUILDINGS) {
    if (!(b.h > 2.6)) continue;
    const n = b.poly.length, floors = Math.floor(b.h / 2.8);
    let entrances = 0;
    for (let i = 0; i < n; i++) {
      const p = b.poly[i], q = b.poly[(i + 1) % n], len = Math.hypot(q.x - p.x, q.z - p.z);
      if (len < 8) continue;
      const ex = (q.x - p.x) / len, ez = (q.z - p.z) / len, nx = ez, nz = -ex, yaw = Math.atan2(nx, nz);
      const on = (s, out) => [p.x + ex * s + nx * out, p.z + ez * s + nz * out];
      const hh = hot(p.x, p.z);
      const doors = [];
      if (floors >= 3 && len >= 14 && entrances < 4 && rnd(b.id, i + 90) < 0.5 * hh) {
        const k = Math.min(3, Math.max(1, Math.floor(len / 18)));
        for (let j = 0; j < k; j++) {
          const s = (len * (j + 0.5)) / k + (rnd(b.id, i + j) - 0.5) * 3, [x, z] = on(s, 0.04);
          if (!clear(x, z, yaw, 1.3, 0.6, 1.25, 0.2) || !roadClear(...on(s, 1.6), 4.2)) continue;
          put('entrance', x, z, yaw);
          solid(x, z, yaw, 1.0, 0.75, 0.75, 0.5, 'steps');
          entrances++; doors.push(s);
          const [sx, sz] = on(s, 3.2);
          spots.push({ t: 'klatka', x: sx, z: sz, y: yAt(sx, sz), yaw: yaw + Math.PI, n: 2 + (rnd(b.id, i + j + 7) < 0.4 ? 1 : 0) });
          sites.pigeons.push([sx + 1.5, sz]);
          if (rnd(b.id, i + j + 3) < 0.15) sites.dogs.push([sx, sz]);
        }
      }
      // a hedge along the wall between the entrances
      if (len >= 10 && rnd(b.id, i + 120) < 0.09 * hh) {
        for (let s = 3; s < len - 3; s += 3.1) {
          if (doors.some((d) => Math.abs(d - s) < 3.2)) continue;
          const [x, z] = on(s, 2.0);
          if (!free(x, z) || !free(...on(s, 2.8)) || !roadClear(x, z, 4.4)) continue;
          const hy = Math.atan2(-ez, ex); // the long side of the set runs along the wall
          put('hedge', x, z, hy);
          solid(x, z, hy, 1.5, 0.45, 0, 1.2, 'hedge', { soft: true, prop: 'hedge' });
        }
      }
    }
    // low houses: yards behind them with a playground, a pitch, a heap of junk
    if (b.h > 8 && rnd(b.id, 51) < 0.12 * hot((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2)) {
      const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, a = rnd(b.id, 52) * 6.28, d = Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + 13;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, yw = Math.round(rnd(b.id, 53) * 3) * (Math.PI / 2);
      if (rnd(b.id, 54) < 0.45 && clear(x, z, yw, 6, 6, 0, 1.5) && roadClear(x, z, 12)) {
        put('play', x, z, yw);
        spots.push({ t: 'plac', x: x + Math.sin(yw) * 1.0, z: z + Math.cos(yw) * 1.0, y: yAt(x, z), yaw: yw, n: 2 });
        spots.push({ t: 'wozek', x: x + 0.5, z: z - 6, y: yAt(x, z), yaw: yw, n: 1 });
        sites.pigeons.push([x - 3.6, z - 2.2]);
        for (const [xc, zc, hx, hz, h] of [[3.6, -2.4, 0.35, 1.2, 1.9], [0, 3.6, 0.07, 0.07, 2.5], [3.2, 3.6, 0.07, 0.07, 2.5], [-3, 3.4, 0.28, 0.45, 0.8], [0, -5.2, 0.8, 0.2, 0.5]]) solid(x, z, yw, hx, hz, zc, h, 'pole', { xc }); // the slide, the posts of the swing, the rider, the bench
      } else if (rnd(b.id, 54) < 0.6 && clear(x, z, yw, 22, 12, 0, 1.5) && roadClear(x, z, 12)) {
        put('court', x, z, yw);
        for (const [hx, hz, zx, zz] of [[22, 0.2, 0, -11.5], [22, 0.2, 0, 11.5], [0.2, 11.5, -21.5, 0], [0.2, 11.5, 21.5, 0]]) {
          const px = x + Math.cos(yw) * zx + Math.sin(yw) * zz, pz = z - Math.sin(yw) * zx + Math.cos(yw) * zz;
          solid(px, pz, yw, hx, hz, 0, 3.4, 'fence');
        }
        spots.push({ t: 'boisko', x, z, y: yAt(x, z), yaw: yw, n: 3 });
      }
    }
  }

  // --- balconies: washing and junk where the 1.1 city has bare slabs; a few of them hold a smoker
  if (bal) {
    const e = bal.instanceMatrix.array, m = new THREE.Matrix4(), v = new THREE.Vector3(), o = new THREE.Vector3(), sc = new THREE.Vector3(), qq = new THREE.Quaternion();
    for (let i = 0; i < bal.count; i++) {
      m.fromArray(e, i * 16).decompose(v, qq, sc);
      o.set(e[i * 16 + 8], 0, e[i * 16 + 10]).normalize(); // out of the wall
      const r = rnd(i, 61), yaw = Math.atan2(o.x, o.z), h = hot(v.x, v.z);
      if (r < 0.2) { batch.laundry.put(v.x - o.z * (rnd(i, 62) - 0.5) * 0.5, v.y + 0.14, v.z + o.x * (rnd(i, 62) - 0.5) * 0.5, yaw); count('pranie'); }
      else if (r < 0.4) { batch.junkBalcony.put(v.x, v.y + 0.14, v.z, yaw); count('graty'); }
      else if (r < 0.43 * h && sites.balconies.length < 90) sites.balconies.push([v.x + o.x * 0.7, v.y + 0.14, v.z + o.z * 0.7, yaw]);
    }
    for (const [x, y, z, yaw] of sites.balconies) spots.push({ t: 'balkon', x, z, y, yaw, n: 1 });
  }

  // scene-culling.js leaves the sets of fewer than 40 000 triangles whole, and a whole-map mesh is drawn from anywhere:
  // these are cut into 220 m cells here, and scene-culling.js hides the ones beyond their distance (main.js hands them over)
  const chunks = [];
  for (const [name, b] of [...Object.entries(batch), ['', signs], ['', ads], ['', puddles], ['', manholes], ['', paths]]) {
    const n = b.m.length / 16;
    if (!n) continue;
    const cells = new Map();
    for (let i = 0; i < n; i++) {
      const k = Math.floor(b.m[i * 16 + 12] / 220) * 100000 + Math.floor(b.m[i * 16 + 14] / 220);
      (cells.get(k) || cells.set(k, []).get(k)).push(i);
    }
    if (!b.geo.boundingSphere) b.geo.computeBoundingSphere();
    let first = null;
    for (const ids of cells.values()) {
      const geo = new THREE.BufferGeometry();
      geo.setIndex(b.geo.index);
      for (const [an, a] of Object.entries(b.geo.attributes)) geo.setAttribute(an, a);
      if (b.extra.length) geo.setAttribute('cell', new THREE.InstancedBufferAttribute(Float32Array.from(ids.flatMap((i) => [b.extra[i * 2], b.extra[i * 2 + 1]])), 2));
      geo.boundingSphere = b.geo.boundingSphere; geo.boundingBox = b.geo.boundingBox;
      const mesh = new THREE.InstancedMesh(geo, b.mat, ids.length);
      mesh.name = b.name;
      ids.forEach((id, j) => mesh.instanceMatrix.array.set(b.m.slice(id * 16, id * 16 + 16), j * 16));
      if (b.tint.length) mesh.instanceColor = new THREE.InstancedBufferAttribute(Float32Array.from(ids.flatMap((i) => [b.tint[i * 3], b.tint[i * 3 + 1], b.tint[i * 3 + 2]])), 3);
      mesh.castShadow = b.cast; mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      if (first) mesh.userData.sharesPipelineWith = first; else first = mesh;
      group.add(mesh);
      const sp = mesh.boundingSphere;
      chunks.push({ mesh, x: sp.center.x, y: sp.center.y, z: sp.center.z, r: sp.radius, d: b.seen || 200 });
    }
    if (name) stats[`${name}_n`] = n;
  }
  scene.add(group);
  const kinds = {};
  for (const s of spots) kinds[s.t] = (kinds[s.t] || 0) + 1;
  console.info('[places]', JSON.stringify(stats), 'spots', JSON.stringify(kinds));
  return { group, stats, spots, sites, hot, chunks };
}

export { buildPlaces };
