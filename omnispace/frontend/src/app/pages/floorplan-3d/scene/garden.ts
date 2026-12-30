import * as THREE from 'three';
import { PlanPoint } from '../../../core/utils/plan-geometry';
import { Batch } from './batch';
import { HouseDoor } from './house';
import { MaterialLibrary } from './materials';

export interface GardenStyle { lawn: number; leaves: number; paving: number; }

function random(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** Many small sprays of leaves around a centre, lit as one round crown. */
function crown(radius: number, count: number, flatness: number, next: () => number): THREE.BufferGeometry {
  const pos: number[] = [], normal: number[] = [], uv: number[] = [];
  const c = new THREE.Vector3(), a = new THREE.Vector3(), e = new THREE.Vector3(), n = new THREE.Vector3(), q = new THREE.Quaternion();
  for (let i = 0; i < count; i++) {
    const up = next() * 2 - 1, turn = next() * Math.PI * 2, far = radius * (0.5 + 0.5 * Math.sqrt(next())), flat = Math.sqrt(1 - up * up);
    c.set(Math.cos(turn) * flat * far, up * far * flatness, Math.sin(turn) * flat * far);
    q.setFromEuler(new THREE.Euler(next() * 6.3, next() * 6.3, next() * 6.3));
    const size = radius * (0.4 + next() * 0.24);
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      a.set(x * size, y * size, 0).applyQuaternion(q).add(c);
      e.copy(a).normalize();
      n.copy(e).setY(e.y + 0.35).normalize();
      pos.push(a.x, a.y, a.z); normal.push(n.x, n.y, n.z); uv.push((x + 1) / 2, (y + 1) / 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geo;
}

/** Lawn, paving, path to the front door, planting and trees around the house. */
export function buildGarden(outline: PlanPoint[], doors: HouseDoor[], w: number, l: number, style: GardenStyle, lib: MaterialLibrary): THREE.Group {
  const next = random(20260101), b = new Batch(), group = new THREE.Group(), ground = -0.36;

  // The lawn fades between lighter and darker patches, so the texture does not visibly repeat
  const lawn = new THREE.PlaneGeometry(320, 320, 90, 90).rotateX(-Math.PI / 2), p = lawn.attributes['position'], uv = lawn.attributes['uv'], tone = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), t = 0.9 + 0.09 * Math.sin(x * 0.17 + Math.sin(z * 0.11) * 2) + 0.07 * Math.sin(z * 0.23 + x * 0.07) + (next() - 0.5) * 0.06;
    tone.set([t * (1 + 0.05 * Math.sin(x * 0.09)), t, t * 0.96], i * 3);
    uv.setXY(i, x, z);
  }
  lawn.setAttribute('color', new THREE.BufferAttribute(tone, 3));
  const grass = new THREE.Mesh(lawn, lib.surface('grass', style.lawn, { vertexColors: true }));
  grass.position.y = ground;
  grass.receiveShadow = true;
  group.add(grass);
  if (!outline.length) return group;

  const concrete = lib.surface('concrete', style.paving), xs = outline.map(q => q.x), zs = outline.map(q => q.z);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const base = new THREE.Shape(outline.map(q => new THREE.Vector2(q.x, -q.z)));
  b.add(new THREE.ExtrudeGeometry(base, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 1.5, bevelSegments: 1 }).rotateX(-Math.PI / 2), concrete, 0, ground + 0.03, 0);
  b.add(new THREE.ExtrudeGeometry(base, { depth: 0.33, bevelEnabled: false }).rotateX(-Math.PI / 2), concrete, 0, ground, 0);

  const paths: { x: number; z: number; ox: number; oz: number; half: number }[] = [];
  for (const d of doors) {
    if (!d.outward) continue;
    const { x: ox, z: oz } = d.outward, turn = Math.atan2(ox, oz), wide = Math.max(4, d.width + 1.2);
    b.at(d.x, d.z, turn).box(concrete, wide, 0.34, 2.6, 0, ground, 1.7, 0.03).box(concrete, wide + 0.6, 0.17, 3.7, 0, ground, 2.1, 0.03);
    b.box(lib.surface('rug', 0x6b5b49), Math.min(3, d.width), 0.05, 1.7, 0, -0.03, 1.5);
    for (let i = 0; i < 9; i++) b.box(concrete, wide - 0.6, 0.1, 2, (next() - 0.5) * 0.12, ground - 0.02, 5.2 + i * 2.35, 0.04);
    for (const s of [-1, 1]) b.round(lib.surface('concrete', 0x4b4d50), 0.62, 0.45, 1.25, s * (wide / 2 + 0.15), ground + 0.17, 1.6, 24);
    paths.push({ x: d.x, z: d.z, ox, oz, half: wide / 2 + 0.6 });
  }
  const onPath = (x: number, z: number, r: number) => paths.some(q => {
    const dx = x - q.x, dz = z - q.z, along = dx * q.ox + dz * q.oz;
    return along > -1 && along < 27 && Math.abs(dx * q.oz - dz * q.ox) < q.half + r;
  });

  const leaves = [lib.foliage(style.leaves), lib.foliage(new THREE.Color(style.leaves).multiplyScalar(0.72).getHex()), lib.foliage(new THREE.Color(style.leaves).lerp(new THREE.Color(0xc3d08b), 0.3).getHex())];
  b.at(0, 0);
  for (const q of paths) for (const s of [-1, 1]) {
    const off = q.half - 0.45, x = q.x + q.oz * off * s + q.ox * 1.6, z = q.z - q.ox * off * s + q.oz * 1.6;
    b.add(crown(0.95, 60, 1, next), leaves[1], x, 1.75, z, undefined, true);
  }
  // Low planting along the outside walls
  const shrub = (x: number, z: number) => {
    const r = 0.75 + next() * 0.55;
    if (!onPath(x, z, r)) b.add(crown(r, 46, 0.8, next), leaves[Math.floor(next() * 3)], x, ground + r * 0.62, z, undefined, true);
  };
  for (let x = x0 + 1.5; x < x1 - 1; x += 2.6 + next() * 1.8) { shrub(x, z0 - 2.6); shrub(x + 0.6, z1 + 2.6); }
  for (let z = z0 + 2; z < z1 - 1; z += 3 + next() * 2.4) { shrub(x0 - 2.6, z); shrub(x1 + 2.6, z + 0.5); }

  // Trees stand clear of the house, thicker towards the back
  const bark = lib.surface('wood', 0x75604d, { relief: 2 }), rx = w / 2, rz = l / 2;
  const tree = (x: number, z: number, size: number) => {
    if (onPath(x, z, 3)) return;
    b.round(bark, 0.2 * size, 0.42 * size, 6 * size, x, ground - 0.1, z, 12);
    for (let i = 0; i < 3; i++) b.add(new THREE.CylinderGeometry(0.07 * size, 0.15 * size, 3 * size, 7).translate(0, 1.5 * size, 0), bark, x, 3.6 * size, z, { x: 0.7, y: i * 2.1 });
    const m = leaves[Math.floor(next() * 3)];
    for (const [dx, dy, dz, r] of [[0, 8, 0, 2.7], [1.5, 6.8, 0.6, 1.9], [-1.4, 7, 0.9, 1.9], [0.1, 6.7, -1.5, 1.9]]) b.add(crown(r * size, 95, 0.85, next), m, x + dx * size, dy * size, z + dz * size, undefined, true);
  };
  for (const [x, z, s] of [[-rx - 9, -rz - 8, 1.1], [rx + 10, -rz - 9, 1.25], [rx + 13, rz * 0.5, 0.95], [-rx - 13, rz * 0.3, 1], [-2, -rz - 15, 1.2], [-rx - 11, rz + 13, 0.9]]) tree(x, z, s);
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2 + next() * 0.2, far = Math.max(rx, rz) + 40 + next() * 24;
    tree(Math.cos(a) * far, Math.sin(a) * far, 1.2 + next() * 0.7);
  }
  // A clipped hedge closes the garden off
  const hx = rx + 25, hz = rz + 25, hedge = (x: number, z: number) => { if (!onPath(x, z, 1)) b.add(crown(2.3, 34, 0.85, next), leaves[1], x, 0.9, z, undefined, true); };
  for (let x = -hx; x <= hx; x += 2.7) { hedge(x, -hz); hedge(x, hz); }
  for (let z = -hz; z <= hz; z += 2.7) { hedge(-hx, z); hedge(hx, z); }

  group.add(b.build());
  return group;
}
