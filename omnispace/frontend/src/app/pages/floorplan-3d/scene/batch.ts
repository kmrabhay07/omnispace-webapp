import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/**
 * Collects many small parts and turns them into one mesh per material, so a fully
 * furnished house still draws quickly. Texture coordinates are laid out in feet.
 */
export class Batch {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private place = new THREE.Matrix4();

  /** Everything added next is positioned relative to this spot. */
  at(x: number, z: number, turn = 0, y = 0): this {
    this.place.makeRotationY(turn).setPosition(x, y, z);
    return this;
  }

  add(source: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0, turn?: { x?: number; y?: number; z?: number }, keepUv = false): this {
    const geo = source.index ? source.toNonIndexed() : source;
    if (geo !== source) source.dispose();
    for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
    geo.clearGroups();
    if (!keepUv) feetUv(geo);
    const m = new THREE.Matrix4();
    if (turn) m.makeRotationFromEuler(new THREE.Euler(turn.x ?? 0, turn.y ?? 0, turn.z ?? 0));
    m.setPosition(x, y, z);
    geo.applyMatrix4(m.premultiply(this.place));
    const list = this.parts.get(material);
    if (list) list.push(geo); else this.parts.set(material, [geo]);
    return this;
  }

  /** A block standing on `y`, centred on x and z. A radius softens its edges. */
  box(material: THREE.Material, w: number, h: number, d: number, x = 0, y = 0, z = 0, radius = 0, turn?: { x?: number; y?: number; z?: number }): this {
    if (w <= 0 || h <= 0 || d <= 0) return this;
    const r = Math.min(radius, w / 2.02, h / 2.02, d / 2.02);
    return this.add(r > 0.004 ? new RoundedBoxGeometry(w, h, d, r > 0.06 ? 3 : 1, r) : new THREE.BoxGeometry(w, h, d), material, x, y + h / 2, z, turn);
  }

  /** An upright round part standing on `y`. */
  round(material: THREE.Material, top: number, bottom: number, h: number, x = 0, y = 0, z = 0, sides = 20, open = false): this {
    return this.add(new THREE.CylinderGeometry(top, bottom, h, sides, 1, open), material, x, y + h / 2, z);
  }

  build(shadows = true): THREE.Group {
    const group = new THREE.Group();
    for (const [material, list] of this.parts) {
      const geo = list.length === 1 ? list[0] : mergeGeometries(list);
      if (geo !== list[0]) list.forEach(g => g.dispose());
      const mesh = new THREE.Mesh(geo, material);
      mesh.castShadow = shadows && !material.transparent;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    this.parts.clear();
    return group;
  }
}

/** Maps a texture flat onto each face, at true scale, with the grain along the part's longer side. */
function feetUv(geo: THREE.BufferGeometry) {
  geo.computeBoundingBox();
  const size = geo.boundingBox!.getSize(new THREE.Vector3()).toArray();
  const pos = geo.attributes['position'], uv = new Float32Array(pos.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a)).toArray().map(Math.abs);
    const face = n[0] > n[1] && n[0] > n[2] ? 0 : n[1] > n[2] ? 1 : 2;
    const [p, q] = [0, 1, 2].filter(k => k !== face).sort((s, t) => size[t] - size[s]);
    [a, b, c].forEach((v, k) => {
      uv[(i + k) * 2] = v.getComponent(p);
      uv[(i + k) * 2 + 1] = v.getComponent(q);
    });
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
