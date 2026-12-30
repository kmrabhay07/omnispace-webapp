import * as THREE from 'three';
import { Batch } from './batch';
import { MaterialLibrary } from './materials';
import { ModelKind } from './room-layout';

/** Colours that give a house its style. */
export interface FurnishingStyle {
  timber: number;
  darkTimber: number;
  sofa: number;
  accent: number;
  linen: number;
  bedding: number;
  rug: number;
  cabinet: number;
  worktop: number;
  metal: number;
}

export interface ModelRequest {
  kind: ModelKind;
  w: number;
  d: number;
  /** Changes the main colour of the piece. */
  color?: number;
  /** Nothing is built above this height, so tall pieces do not stick out of a cut-away house. */
  top: number;
  night: boolean;
  windows?: [number, number][];
  /** Varies plants, books and pictures. */
  seed?: number;
}

const wobble = (seed: number) => { let s = seed * 9301 + 49297; return () => ((s = (s * 9301 + 49297) % 233280) / 233280); };

/** A soft cushion: a rounded block that bulges in the middle. */
function cushion(w: number, h: number, d: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 24, 16), p = geo.attributes['position'];
  const round = (v: number, e: number) => Math.sign(v) * Math.pow(Math.abs(v), e);
  for (let i = 0; i < p.count; i++) {
    p.setXYZ(i, (round(p.getX(i), 0.42) * w) / 2, (round(p.getY(i), 0.8) * h) / 2, (round(p.getZ(i), 0.42) * d) / 2);
  }
  geo.computeVertexNormals();
  return geo;
}

/** A long leaf that arches over and droops at its tip. */
function leaf(length: number, width: number, droop: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, length, 4, 7), p = geo.attributes['position'];
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / length + 0.5, across = p.getX(i) / width;
    const shape = Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.9)) ** 0.7;
    p.setXYZ(i, across * width * shape, t * length * (1 - droop * t * 0.35), droop * length * t * t * 0.7 + Math.abs(across) * width * 0.35 * shape);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Builds furniture out of small parts. Every piece stands on the floor, centred, with its front towards +z. */
export class FurnitureMaker {
  constructor(private lib: MaterialLibrary, private style: FurnishingStyle) {}

  build(b: Batch, r: ModelRequest) {
    (this[r.kind] as (b: Batch, r: ModelRequest) => void).call(this, b, r);
  }

  private wood(color = this.style.timber) { return this.lib.surface('wood', color); }
  private cloth(color: number) { return this.lib.surface('fabric', color); }
  private get metal() { return this.lib.plain(this.style.metal, { metalness: 0.85, roughness: 0.32 }); }
  private get chrome() { return this.lib.plain(0xd8dde0, { metalness: 1, roughness: 0.14 }); }
  private get black() { return this.lib.plain(0x17181b, { roughness: 0.4 }); }
  private get ceramic() { return this.lib.plain(0xf7f7f4, { roughness: 0.1 }); }
  /** Silvered glass; its own faint light stands in for the bright room it reflects. */
  private get mirrorGlass() { return this.lib.plain(0xe9eef0, { metalness: 1, roughness: 0.06, emissive: 0xa9b4b8, emissiveIntensity: 0.42 }); }
  private get screen() { return this.lib.plain(0x08090c, { roughness: 0.08, metalness: 0.4 }); }
  private glow(night: boolean, color = 0xffe2b0) { return this.lib.plain(0xfaf1df, { roughness: 0.9, emissive: color, emissiveIntensity: night ? 1.5 : 0.22, side: THREE.DoubleSide }); }

  private legs(b: Batch, m: THREE.Material, w: number, d: number, h: number, inset = 0.25, r = 0.07) {
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.round(m, r, r * 0.7, h, x * (w / 2 - inset), 0, z * (d / 2 - inset), 10);
  }

  sofa(b: Batch, r: ModelRequest) {
    const m = this.cloth(r.color ?? this.style.sofa), { w, d } = r, arm = 0.55, seats = w > 6.6 ? 3 : 2, inner = w - arm * 2, sw = inner / seats;
    this.legs(b, this.wood(this.style.darkTimber), w, d, 0.4, 0.35, 0.08);
    b.box(m, w - 0.06, 0.62, d - 0.12, 0, 0.36, 0, 0.12);
    b.box(m, w - 0.06, 1.75, 0.6, 0, 0.7, -d / 2 + 0.34, 0.18);
    for (const s of [-1, 1]) b.box(m, arm, 1.42, d - 0.08, s * (w / 2 - arm / 2), 0.5, 0, 0.17);
    for (let i = 0; i < seats; i++) {
      const x = -inner / 2 + sw * (i + 0.5);
      b.box(m, sw - 0.03, 0.5, d - 0.85, x, 0.95, 0.32, 0.15);
      b.add(cushion(sw - 0.02, 0.62, 1.55), m, x, 1.98, -d / 2 + 0.92, { x: Math.PI / 2 - 0.2 });
    }
    const a = this.cloth(this.style.accent), l = this.cloth(this.style.linen);
    b.add(cushion(1.4, 0.5, 1.4), a, -inner / 2 + 0.72, 2.02, 0.02, { x: Math.PI / 2 - 0.4, y: 0.25 });
    b.add(cushion(1.3, 0.46, 1.3), l, inner / 2 - 0.68, 1.98, 0.04, { x: Math.PI / 2 - 0.42, y: -0.3 });
    // Throw over one arm
    b.box(l, arm + 0.1, 0.05, 1.3, w / 2 - arm / 2, 1.9, 0.35, 0.02).box(l, 0.05, 0.95, 1.3, w / 2 + 0.01, 0.98, 0.35, 0.02);
  }

  armchair(b: Batch, r: ModelRequest) {
    const m = this.cloth(r.color ?? this.style.accent), t = this.wood();
    for (const s of [-1, 1]) {
      b.box(t, 0.13, 1.5, 0.15, s * 1.18, 0, 0.95, 0.03).box(t, 0.13, 1.75, 0.15, s * 1.18, 0, -0.85, 0.03, { x: -0.12 });
      b.box(t, 0.24, 0.09, 2.3, s * 1.18, 1.68, 0.02, 0.04);
    }
    b.box(t, 2.3, 0.14, 0.12, 0, 0.75, 0.95).box(t, 2.3, 0.14, 0.12, 0, 0.62, -0.85);
    b.box(m, 2.18, 0.5, 2.1, 0, 0.85, 0.1, 0.17, { x: 0.05 });
    b.box(m, 2.18, 1.75, 0.5, 0, 1.15, -0.92, 0.18, { x: -0.22 });
    b.add(cushion(1.3, 0.42, 1), this.cloth(this.style.linen), 0, 1.72, -0.45, { x: Math.PI / 2 - 0.35 });
  }

  coffee(b: Batch, r: ModelRequest) {
    const t = this.wood(r.color ?? this.style.timber), { w, d } = r;
    b.box(t, w, 0.13, d, 0, 1.22, 0, 0.05).box(t, w - 0.5, 0.07, d - 0.4, 0, 0.48, 0, 0.02);
    for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(this.metal, 0.08, 1.22, 0.08, x * (w / 2 - 0.2), 0, z * (d / 2 - 0.17));
    this.books(b, -w * 0.24, 1.35, 0.05, 3);
    b.round(this.lib.plain(0xe7e2d8, { roughness: 0.35 }), 0.36, 0.2, 0.16, w * 0.2, 1.35, 0.1);
    b.round(this.lib.plain(0x9aa58c, { roughness: 0.4 }), 0.1, 0.17, 0.42, w * 0.32, 1.35, -0.35);
  }

  private books(b: Batch, x: number, y: number, z: number, count: number) {
    [0x8a5a44, 0xe9e3d5, 0x3e5564, 0xb99b62].slice(0, count).forEach((c, i) => b.box(this.lib.plain(c, { roughness: 0.75 }), 0.95 - i * 0.12, 0.09, 0.68 - i * 0.07, x, y + i * 0.09, z, 0, { y: i * 0.13 - 0.1 }));
  }

  media(b: Batch, r: ModelRequest) {
    const t = this.wood(r.color ?? this.style.timber), { w, d } = r, bays = Math.max(2, Math.round(w / 1.7)), bw = (w - 0.1) / bays;
    b.box(this.black, w - 0.4, 0.3, d - 0.35, 0, 0, -0.05);
    b.box(t, w, 1.25, d - 0.06, 0, 0.3, -0.03, 0.03);
    for (let i = 0; i < bays; i++) b.box(t, bw - 0.04, 1.08, 0.05, -w / 2 + 0.05 + bw * (i + 0.5), 0.38, d / 2 - 0.05, 0.012);
    const sw = Math.min(4.7, w - 0.8), sh = sw * 0.565, y = 2.35;
    if (y + sh < r.top + 0.6) {
      b.box(this.black, sw, sh, 0.12, 0, y, -d / 2 + 0.14, 0.02).box(this.screen, sw - 0.08, sh - 0.08, 0.02, 0, y + 0.04, -d / 2 + 0.21);
    }
    b.box(this.black, 2.6, 0.17, 0.26, 0, 1.55, 0.05, 0.05);
    this.books(b, -w / 2 + 0.75, 1.55, 0, 2);
    b.round(this.lib.plain(0xd9d2c3, { roughness: 0.6 }), 0.13, 0.2, 0.6, w / 2 - 0.5, 1.55, 0);
  }

  rug(b: Batch, r: ModelRequest) {
    const { w, d } = r;
    b.box(this.lib.surface('rug', this.style.linen), w, 0.045, d, 0, 0.012, 0);
    b.box(this.lib.surface('rug', r.color ?? this.style.rug), w - 0.5, 0.05, d - 0.5, 0, 0.012, 0);
  }

  lamp(b: Batch, r: ModelRequest) {
    b.round(this.metal, 0.5, 0.52, 0.08, 0, 0, 0, 28).round(this.metal, 0.035, 0.035, 4.6, 0, 0.08, 0, 10);
    b.round(this.glow(r.night, r.color), 0.5, 0.72, 0.95, 0, 4.3, 0, 32, true);
    b.add(new THREE.SphereGeometry(0.14, 12, 10), this.lib.plain(0xfff4dc, { emissive: 0xffdca0, emissiveIntensity: r.night ? 3 : 0.8 }), 0, 4.75, 0);
  }

  plant(b: Batch, r: ModelRequest) {
    const next = wobble((r.seed ?? 1) + 3), green = r.color ?? 0x4c7a45;
    b.round(this.lib.surface('concrete', 0xe6e1d8), 0.56, 0.4, 1.05, 0, 0, 0, 28).round(this.lib.plain(0x3b2c20, { roughness: 1 }), 0.5, 0.5, 0.03, 0, 1.03, 0, 24);
    const shades = [green, new THREE.Color(green).multiplyScalar(0.72).getHex(), new THREE.Color(green).lerp(new THREE.Color(0xa9c27a), 0.35).getHex()];
    for (let i = 0; i < 26; i++) {
      const ring = i / 26, tilt = 1.05 - ring * 0.95 + next() * 0.12, turn = i * 2.4 + next() * 0.5, long = 1.25 + next() * 0.7 + ring * 0.5;
      const m = this.lib.plain(shades[i % 3], { side: THREE.DoubleSide, roughness: 0.5 });
      const geo = leaf(long, 0.44 + next() * 0.16, 0.65).rotateX(tilt).rotateY(turn);
      const rise = 1.05 + ring * 1.2;
      b.add(geo, m, Math.sin(turn) * 0.07, rise, Math.cos(turn) * 0.07);
    }
    b.round(this.lib.plain(0x5b6b3c, { roughness: 0.8 }), 0.05, 0.08, 1.3, 0, 1.03, 0, 8);
  }

  art(b: Batch, r: ModelRequest) {
    const h = r.w * 0.66, y = Math.min(4.3, r.top - h - 0.35);
    if (y < 2.6) return;
    const next = wobble((r.seed ?? 1) + 11), { w } = r;
    b.box(this.wood(this.style.darkTimber), w, h, 0.09, 0, y, 0, 0.015).box(this.lib.plain(0xfbf9f4, { roughness: 0.9 }), w - 0.14, h - 0.14, 0.02, 0, y + 0.07, 0.045);
    const tones = [this.style.accent, this.style.rug, this.style.sofa, this.style.darkTimber];
    for (let i = 0; i < 4; i++) {
      const rad = h * (0.12 + next() * 0.16);
      b.add(new THREE.CircleGeometry(rad, 32), this.lib.plain(tones[i], { roughness: 0.95 }), (next() - 0.5) * (w - rad * 2 - 0.7), y + h / 2 + (next() - 0.5) * (h - rad * 2 - 0.4), 0.06 + i * 0.004);
    }
    b.box(this.lib.plain(this.style.darkTimber, { roughness: 0.95 }), w * 0.62, 0.05, 0.008, 0, y + h * 0.3, 0.075);
  }

  bookcase(b: Batch, r: ModelRequest) {
    const t = this.wood(r.color ?? this.style.timber), { w, d } = r, h = Math.min(6.6, r.top - 0.15), shelves = Math.max(3, Math.round(h / 1.3)), gap = (h - 0.12) / shelves, next = wobble((r.seed ?? 1) + 5);
    for (const s of [-1, 1]) b.box(t, 0.1, h, d, s * (w / 2 - 0.05), 0, 0, 0.012);
    b.box(t, w - 0.1, h, 0.04, 0, 0, -d / 2 + 0.03);
    for (let i = 0; i <= shelves; i++) b.box(t, w - 0.18, 0.09, d - 0.04, 0, i * gap, 0);
    const covers = [0x7f4f3c, 0xd8cfbd, 0x43596a, 0xa88a55, 0x5f6e58, 0xece7dc, 0x2f3338];
    for (let i = 0; i < shelves; i++) {
      let x = -w / 2 + 0.2;
      while (x < w / 2 - 0.4) {
        const run = next();
        if (run > 0.72) { // leave air, sometimes with a vase
          if (run > 0.86) b.round(this.lib.plain(0xcfc6b6, { roughness: 0.4 }), 0.1, 0.19, 0.5, x + 0.3, i * gap + 0.09, 0, 16);
          x += 0.75;
          continue;
        }
        const tw = 0.09 + next() * 0.1, bh = Math.min(gap - 0.18, 0.72 + next() * 0.3);
        b.box(this.lib.plain(covers[Math.floor(next() * covers.length)], { roughness: 0.8 }), tw, bh, 0.62, x + tw / 2, i * gap + 0.09, 0.02);
        x += tw + 0.012;
      }
    }
  }

  sideboard(b: Batch, r: ModelRequest) {
    const t = this.wood(r.color ?? this.style.timber), { w, d } = r, doors = Math.max(2, Math.round(w / 1.5)), dw = (w - 0.12) / doors;
    this.legs(b, this.metal, w, d, 0.55, 0.3, 0.05);
    b.box(t, w, 1.95, d - 0.06, 0, 0.55, -0.03, 0.03);
    for (let i = 0; i < doors; i++) {
      const x = -w / 2 + 0.06 + dw * (i + 0.5);
      b.box(t, dw - 0.035, 1.8, 0.05, x, 0.62, d / 2 - 0.04, 0.012);
      b.round(this.metal, 0.035, 0.035, 0.5, x + (i % 2 ? -1 : 1) * (dw / 2 - 0.14), 1.3, d / 2 + 0.02, 8);
    }
    b.round(this.lib.plain(0xc9b79a, { roughness: 0.55 }), 0.12, 0.26, 0.85, -w * 0.3, 2.5, 0);
    this.books(b, w * 0.22, 2.5, 0, 3);
  }

  bed(b: Batch, r: ModelRequest) {
    const { w, d } = r, t = this.wood(this.style.timber), linen = this.cloth(this.style.linen), cover = this.cloth(r.color ?? this.style.bedding), head = this.cloth(this.style.sofa);
    this.legs(b, t, w, d, 0.5, 0.4, 0.1);
    b.box(t, w, 0.5, d - 0.3, 0, 0.42, 0.15, 0.04);
    const panels = Math.max(2, Math.round(w / 1.15)), pw = w / panels;
    b.box(head, w + 0.1, 3.3, 0.2, 0, 0.4, -d / 2 + 0.12, 0.06);
    for (let i = 0; i < panels; i++) b.box(head, pw - 0.02, 2.6, 0.2, -w / 2 + pw * (i + 0.5), 1.05, -d / 2 + 0.26, 0.09);
    b.box(this.lib.surface('fabric', 0xfbfaf6), w - 0.2, 0.85, d - 0.6, 0, 0.88, 0.1, 0.2);
    // Duvet hanging over both sides, folded back below the pillows
    const long = d * 0.62, z = d / 2 - long / 2 - 0.12;
    b.box(cover, w + 0.12, 0.92, long, 0, 0.98, z, 0.22).box(linen, w + 0.15, 0.24, 0.95, 0, 1.76, z - long / 2 + 0.2, 0.11);
    b.box(this.cloth(this.style.accent), w + 0.2, 0.98, 1.35, 0, 0.97, d / 2 - 1.25, 0.23);
    const singles = w > 4 ? 2 : 1, pillow = (w - 0.5) / singles;
    for (let i = 0; i < singles; i++) {
      const x = (i - (singles - 1) / 2) * pillow;
      b.add(cushion(pillow - 0.1, 0.62, 1.5), linen, x, 1.98, -d / 2 + 1.12, { x: 0.36 });
      b.add(cushion(pillow - 0.45, 0.5, 1.15), cover, x, 2.1, -d / 2 + 1.75, { x: 0.7 });
    }
  }

  nightstand(b: Batch, r: ModelRequest) {
    const t = this.wood(r.color ?? this.style.timber), { w, d } = r;
    this.legs(b, t, w, d, 0.5, 0.18, 0.06);
    b.box(t, w, 1.35, d - 0.05, 0, 0.5, -0.02, 0.03);
    for (const y of [0.56, 1.2]) b.box(t, w - 0.12, 0.58, 0.05, 0, y, d / 2 - 0.04, 0.012).round(this.metal, 0.05, 0.05, 0.05, 0, y + 0.27, d / 2 + 0.02, 12);
    b.round(this.lib.plain(0xcabfae, { roughness: 0.45 }), 0.1, 0.24, 0.6, 0, 1.85, -0.1).round(this.glow(r.night), 0.3, 0.44, 0.58, 0, 2.5, -0.1, 28, true);
  }

  wardrobe(b: Batch, r: ModelRequest) {
    const { w, d } = r, h = Math.min(7.2, r.top - 0.1), body = this.lib.plain(r.color ?? this.style.cabinet, { roughness: 0.45 }), doors = Math.max(2, Math.round(w / 1.6)), dw = (w - 0.1) / doors;
    b.box(this.black, w - 0.2, 0.25, d - 0.2, 0, 0, -0.05);
    b.box(body, w, h - 0.25, d - 0.08, 0, 0.25, -0.04, 0.02);
    for (let i = 0; i < doors; i++) {
      const x = -w / 2 + 0.05 + dw * (i + 0.5);
      b.box(body, dw - 0.03, h - 0.4, 0.07, x, 0.32, d / 2 - 0.045, 0.015);
      b.box(this.metal, 0.05, 1.6, 0.07, x + (i % 2 ? -1 : 1) * (dw / 2 - 0.16), Math.min(2.6, h * 0.45), d / 2 + 0.03, 0.015);
    }
  }

  dresser(b: Batch, r: ModelRequest) {
    const t = this.wood(r.color ?? this.style.timber), { w, d } = r;
    this.legs(b, t, w, d, 0.5, 0.25, 0.07);
    b.box(t, w, 2.2, d - 0.06, 0, 0.5, -0.03, 0.03);
    for (const x of [-1, 1]) for (let i = 0; i < 3; i++) {
      b.box(t, w / 2 - 0.1, 0.66, 0.05, (x * w) / 4, 0.56 + i * 0.7, d / 2 - 0.04, 0.012).box(this.metal, 0.6, 0.045, 0.05, (x * w) / 4, 0.9 + i * 0.7, d / 2 + 0.02);
    }
    if (r.top > 6.2) this.mirror(b, 1.25, 4.6, -d / 2 + 0.06);
    b.round(this.lib.plain(0xb7a58a, { roughness: 0.4 }), 0.1, 0.2, 0.5, -w * 0.33, 2.7, 0);
    this.books(b, w * 0.27, 2.7, 0, 2);
  }

  private mirror(b: Batch, radius: number, y: number, z: number) {
    b.add(new THREE.TorusGeometry(radius, 0.05, 10, 48), this.metal, 0, y, z);
    b.add(new THREE.CircleGeometry(radius, 48), this.mirrorGlass, 0, y, z + 0.01);
  }

  desk(b: Batch, r: ModelRequest) {
    const t = this.wood(r.color ?? this.style.timber), { w, d } = r, back = -d / 2, deep = 2.3, z = back + deep / 2;
    b.box(t, w, 0.12, deep, 0, 2.38, z, 0.03);
    for (const s of [-1, 1]) b.box(this.metal, 0.1, 2.38, 0.1, s * (w / 2 - 0.2), 0, z - deep / 2 + 0.2).box(this.metal, 0.1, 2.38, 0.1, s * (w / 2 - 0.2), 0, z + deep / 2 - 0.2).box(this.metal, 0.1, 0.1, deep - 0.4, s * (w / 2 - 0.2), 2.26, z);
    b.box(t, 1.3, 1.5, deep - 0.5, w / 2 - 1, 0.86, z, 0.02);
    b.box(this.black, 2.1, 1.2, 0.07, -0.25, 2.98, z - 0.55, 0.02).box(this.lib.plain(0x182231, { roughness: 0.12, emissive: 0x3d5d84, emissiveIntensity: 0.55 }), 2.02, 1.1, 0.02, -0.25, 3.03, z - 0.51);
    b.box(this.black, 0.12, 0.6, 0.08, -0.25, 2.5, z - 0.6).box(this.black, 0.75, 0.03, 0.5, -0.25, 2.5, z - 0.55, 0.01);
    b.box(this.lib.plain(0xe4e4e2, { roughness: 0.5 }), 1.35, 0.05, 0.42, -0.25, 2.5, z + 0.25, 0.02);
    this.books(b, w / 2 - 0.8, 2.5, z - 0.3, 3);
    // Task chair
    const cz = d / 2 - 1.15, m = this.cloth(this.style.sofa);
    for (let i = 0; i < 5; i++) { const a = (i * Math.PI * 2) / 5; b.box(this.metal, 0.95, 0.08, 0.1, -0.25 + Math.cos(a) * 0.48, 0.18, cz + Math.sin(a) * 0.48, 0.02, { y: -a }); b.add(new THREE.SphereGeometry(0.09, 10, 8), this.black, -0.25 + Math.cos(a) * 0.92, 0.09, cz + Math.sin(a) * 0.92); }
    b.round(this.metal, 0.07, 0.07, 1.25, -0.25, 0.2, cz, 12).box(m, 1.65, 0.3, 1.55, -0.25, 1.42, cz, 0.12).box(m, 1.5, 1.75, 0.24, -0.25, 1.95, cz + 0.76, 0.11, { x: 0.1 });
    for (const s of [-1, 1]) b.box(this.black, 0.17, 0.08, 0.95, -0.25 + s * 0.86, 2.22, cz + 0.05, 0.03).box(this.metal, 0.06, 0.65, 0.1, -0.25 + s * 0.86, 1.58, cz + 0.05);
  }

  kitchen(b: Batch, r: ModelRequest) {
    const { w, d } = r, front = this.lib.plain(r.color ?? this.style.cabinet, { roughness: 0.42 }), units = Math.max(2, Math.round(w / 1.85)), uw = w / units;
    const byWindow = (from: number, to: number) => (r.windows ?? []).some(([a, z]) => a < to - 0.1 && z > from + 0.1);
    b.box(this.black, w - 0.06, 0.33, d - 0.4, 0, 0, -0.12);
    b.box(front, w, 2.5, d - 0.14, 0, 0.33, -0.05);
    const stone = this.lib.surface('stone', this.style.worktop);
    b.box(stone, w + 0.04, 0.12, d + 0.08, 0, 2.83, 0.04, 0.02);
    // Sink under the window when there is one; the hob as far from it as possible, never in front of glass
    const seen = Array.from({ length: units }, (_, i) => byWindow(i * uw, (i + 1) * uw)), view = seen.map((s, i) => (s ? i : -1)).filter(i => i >= 0);
    const sink = view.length ? view[Math.floor(view.length / 2)] : Math.max(0, units - 2);
    let hob = -1;
    seen.forEach((s, i) => { if (!s && i !== sink && (hob < 0 || Math.abs(i - sink) > Math.abs(hob - sink))) hob = i; });
    if (hob < 0) hob = sink === 0 ? units - 1 : 0;
    if (units > 3 && hob === 0 && !seen[1] && sink !== 1) hob = 1;
    const reach = Math.min(r.top, 7.3), upper = 4.55;
    for (let i = 0; i < units; i++) {
      const x = -w / 2 + uw * (i + 0.5), z = d / 2 - 0.09;
      if (i === hob) {
        b.box(this.black, uw - 0.04, 2.05, 0.06, x, 0.74, z, 0.015).box(this.screen, uw - 0.5, 1.1, 0.02, x, 1, z + 0.035).box(this.metal, uw - 0.45, 0.07, 0.08, x, 2.3, z + 0.08, 0.02).box(front, uw - 0.04, 0.34, 0.06, x, 0.36, z);
        b.box(this.screen, uw - 0.15, 0.02, d - 0.55, x, 2.95, 0.02);
        for (const [dx, dz, rad] of [[-0.4, -0.35, 0.3], [0.4, -0.35, 0.22], [-0.4, 0.4, 0.22], [0.4, 0.4, 0.3]]) b.add(new THREE.RingGeometry(rad - 0.02, rad, 32).rotateX(-Math.PI / 2), this.lib.plain(0x8c8f94), x + dx, 2.973, dz);
      } else if (i % 3 === 0 && i !== sink) {
        for (const [y, h] of [[0.36, 0.95], [1.34, 0.8], [2.17, 0.62]]) b.box(front, uw - 0.04, h, 0.06, x, y, z, 0.012).box(this.metal, uw * 0.45, 0.045, 0.06, x, y + h - 0.16, z + 0.06);
      } else {
        for (const s of [-1, 1]) b.box(front, uw / 2 - 0.035, 2.43, 0.06, x + (s * uw) / 4, 0.36, z, 0.012).box(this.metal, 0.045, 0.65, 0.06, x + s * 0.12, 1.95, z + 0.06);
      }
      if (i === sink) {
        b.box(this.lib.plain(0x9ea4a8, { metalness: 0.9, roughness: 0.35 }), Math.min(1.7, uw - 0.2), 0.03, 1.15, x, 2.935, 0.05, 0.01).box(this.lib.plain(0x4d5256, { metalness: 0.8, roughness: 0.5 }), Math.min(1.55, uw - 0.35), 0.02, 1, x, 2.955, 0.05);
        b.round(this.chrome, 0.045, 0.055, 0.95, x, 2.95, -0.68, 12).add(new THREE.TorusGeometry(0.28, 0.04, 8, 20, Math.PI), this.chrome, x, 3.9, -0.4, { y: Math.PI / 2 }).round(this.chrome, 0.04, 0.04, 0.25, x, 3.65, -0.12, 10);
      }
      const open = byWindow(i * uw, (i + 1) * uw);
      if (!open) b.box(this.lib.surface('wallTiles', 0xf2efe8), uw, Math.min(upper, r.top) - 2.95, 0.05, x, 2.95, -d / 2 + 0.03);
      if (open || r.top < 7) continue;
      if (i === hob) {
        b.box(this.metal, uw - 0.1, 0.16, 1.5, x, upper + 0.2, -d / 2 + 0.8, 0.03).box(this.metal, 0.95, reach - upper - 0.36, 0.85, x, upper + 0.36, -d / 2 + 0.47, 0.02);
      } else {
        b.box(front, uw, reach - upper, 1.12, x, upper, -d / 2 + 0.6);
        for (const s of [-1, 1]) b.box(front, uw / 2 - 0.035, reach - upper - 0.04, 0.06, x + (s * uw) / 4, upper + 0.02, -d / 2 + 1.18, 0.012);
      }
    }
    const spare = [...Array(units).keys()].find(i => i !== hob && i !== sink);
    if (spare !== undefined) {
      const x = -w / 2 + uw * (spare + 0.5);
      b.box(this.wood(this.style.timber), 0.95, 1.2, 0.08, x - 0.3, 2.95, -d / 2 + 0.25, 0.02, { x: -0.12 }).round(this.ceramic, 0.42, 0.24, 0.24, x + 0.35, 2.95, 0.1);
      for (let i = 0; i < 4; i++) b.add(new THREE.SphereGeometry(0.15, 14, 10), this.lib.plain([0xc9542e, 0xd98b2b, 0x9fae3a, 0xc9542e][i], { roughness: 0.45 }), x + 0.35 + Math.cos(i * 1.7) * 0.17, 3.24, 0.1 + Math.sin(i * 1.7) * 0.17);
    }
  }

  fridge(b: Batch, r: ModelRequest) {
    const { w, d } = r, h = Math.min(6.3, r.top - 0.1), steel = this.lib.plain(r.color ?? 0xc3c7ca, { metalness: 0.75, roughness: 0.34 }), low = Math.min(2.2, h * 0.36);
    b.box(this.black, w - 0.12, h - 0.05, d - 0.25, 0, 0.05, -0.1);
    b.box(steel, w - 0.08, low, 0.18, 0, 0.12, d / 2 - 0.12, 0.05);
    for (const s of [-1, 1]) b.box(steel, w / 2 - 0.06, h - low - 0.18, 0.18, (s * w) / 4, low + 0.16, d / 2 - 0.12, 0.05).box(this.metal, 0.07, 1.9, 0.09, s * 0.17, low + 0.6, d / 2 + 0.05, 0.03);
    b.box(this.metal, w * 0.7, 0.07, 0.09, 0, low - 0.18, d / 2 + 0.05, 0.03);
  }

  dining(b: Batch, r: ModelRequest) {
    const t = this.wood(this.style.timber), { w } = r, deep = Math.max(2.4, r.d - 3.2), seats = w > 5.4 ? 3 : w > 3.6 ? 2 : 1;
    b.box(t, w, 0.14, deep, 0, 2.36, 0, 0.05);
    for (const s of [-1, 1]) for (const z of [-1, 1]) b.box(t, 0.2, 2.36, 0.2, s * (w / 2 - 0.3), 0, z * (deep / 2 - 0.28), 0.03);
    b.box(t, w - 0.7, 0.24, 0.08, 0, 2.1, deep / 2 - 0.28).box(t, w - 0.7, 0.24, 0.08, 0, 2.1, -deep / 2 + 0.28);
    for (let i = 0; i < seats; i++) for (const s of [-1, 1]) this.chair(b, r.color ?? this.style.accent, (i - (seats - 1) / 2) * (w - 0.5) / seats, s * (deep / 2 + 0.55), s);
    b.box(this.cloth(this.style.linen), w * 0.62, 0.015, 0.95, 0, 2.5, 0);
    b.round(this.lib.plain(0xe9e4da, { roughness: 0.3 }), 0.14, 0.22, 0.6, 0, 2.51, 0);
    const next = wobble(4);
    for (let i = 0; i < 9; i++) b.add(leaf(0.85 + next() * 0.4, 0.17, 0.4).rotateX(0.15 + next() * 0.5).rotateY(i * 2.4), this.lib.plain(0x73885d, { side: THREE.DoubleSide, roughness: 0.7 }), 0, 3.05, 0);
  }

  private chair(b: Batch, color: number, x: number, z: number, away: number) {
    const t = this.wood(this.style.darkTimber), m = this.cloth(color);
    for (const s of [-1, 1]) {
      b.round(t, 0.065, 0.045, 1.4, x + s * 0.6, 0, z - away * 0.55, 10);
      b.box(t, 0.1, 2.75, 0.12, x + s * 0.62, 0, z + away * 0.66, 0.03, { x: away * 0.08 });
    }
    b.box(m, 1.42, 0.24, 1.4, x, 1.36, z, 0.1).box(m, 1.3, 0.95, 0.16, x, 1.85, z + away * 0.7, 0.07, { x: away * 0.1 });
  }

  bath(b: Batch, r: ModelRequest) {
    const { w, d } = r;
    if (w < 4) { // walk-in shower
      const tall = Math.min(6.6, r.top - 0.1), pane = this.lib.glass;
      b.box(this.ceramic, w, 0.16, d, 0, 0, 0, 0.04).round(this.chrome, 0.14, 0.14, 0.02, 0, 0.16, 0);
      b.box(pane, w - 0.05, tall, 0.04, 0, 0.16, d / 2 - 0.04).box(this.metal, w, 0.06, 0.07, 0, tall + 0.14, d / 2 - 0.04).box(this.metal, 0.05, tall, 0.07, -w / 2 + 0.03, 0.16, d / 2 - 0.04);
      if (r.top > 7) b.round(this.chrome, 0.035, 0.035, 3.6, 0, 3.4, -d / 2 + 0.14, 10).box(this.chrome, 0.06, 0.06, 0.85, 0, 6.95, -d / 2 + 0.5).round(this.chrome, 0.38, 0.38, 0.05, 0, 6.88, -d / 2 + 0.9, 28);
      b.box(this.chrome, 0.75, 0.13, 0.17, 0, 3.4, -d / 2 + 0.14, 0.04);
      return;
    }
    const shape = new THREE.Shape(), hole = new THREE.Path();
    const oval = (p: THREE.Path, rw: number, rd: number, c: number) => {
      p.moveTo(-rw + c, -rd); p.lineTo(rw - c, -rd); p.quadraticCurveTo(rw, -rd, rw, -rd + c); p.lineTo(rw, rd - c); p.quadraticCurveTo(rw, rd, rw - c, rd);
      p.lineTo(-rw + c, rd); p.quadraticCurveTo(-rw, rd, -rw, rd - c); p.lineTo(-rw, -rd + c); p.quadraticCurveTo(-rw, -rd, -rw + c, -rd);
    };
    oval(shape, w / 2, d / 2, 0.35);
    oval(hole, w / 2 - 0.3, d / 2 - 0.28, 0.75);
    shape.holes.push(hole);
    b.add(new THREE.ExtrudeGeometry(shape, { depth: 1.85, bevelEnabled: false, curveSegments: 10 }).rotateX(-Math.PI / 2), this.ceramic, 0, 0, 0);
    b.box(this.ceramic, w - 0.3, 0.45, d - 0.3, 0, 0, 0);
    const water = new THREE.Shape();
    oval(water, w / 2 - 0.29, d / 2 - 0.27, 0.75);
    b.add(new THREE.ShapeGeometry(water, 10).rotateX(-Math.PI / 2), this.lib.plain(0xbfdde2, { roughness: 0.04, metalness: 0.15 }), 0, 1.35, 0);
    b.round(this.chrome, 0.05, 0.06, 0.75, w / 2 - 0.17, 1.85, 0, 12).box(this.chrome, 0.6, 0.07, 0.09, w / 2 - 0.42, 2.52, 0, 0.03);
    b.box(this.cloth(this.style.linen), 0.95, 0.05, d + 0.05, -w * 0.18, 1.86, 0, 0.02).box(this.cloth(this.style.linen), 0.95, 0.85, 0.05, -w * 0.18, 1.02, d / 2 + 0.03, 0.02);
  }

  vanity(b: Batch, r: ModelRequest) {
    const { w, d } = r, t = this.wood(r.color ?? this.style.timber), doors = Math.max(1, Math.round(w / 1.6)), dw = (w - 0.06) / doors;
    b.box(t, w, 1.75, d - 0.08, 0, 0.75, -0.04, 0.02);
    for (let i = 0; i < doors; i++) for (const y of [0.79, 1.65]) b.box(t, dw - 0.035, 0.82, 0.05, -w / 2 + 0.03 + dw * (i + 0.5), y, d / 2 - 0.06, 0.012).box(this.metal, dw * 0.45, 0.04, 0.05, -w / 2 + 0.03 + dw * (i + 0.5), y + 0.62, d / 2);
    b.box(this.lib.surface('stone', this.style.worktop), w + 0.04, 0.1, d + 0.03, 0, 2.5, 0.01, 0.02);
    const bowls = w > 4 ? [-w / 4, w / 4] : [0];
    for (const x of bowls) {
      const profile = [[0.0, 0.03], [0.28, 0.03], [0.5, 0.2], [0.58, 0.42], [0.62, 0.42], [0.55, 0.16], [0.34, 0]].map(([a, y]) => new THREE.Vector2(a, y));
      b.add(new THREE.LatheGeometry(profile, 32), this.lib.plain(0xf7f7f4, { roughness: 0.1, side: THREE.DoubleSide }), x, 2.6, 0.08);
      b.round(this.chrome, 0.035, 0.045, 0.85, x, 2.6, -d / 2 + 0.2, 12).box(this.chrome, 0.06, 0.05, 0.48, x, 3.4, -d / 2 + 0.42, 0.02);
    }
    if (r.top > 6.4) {
      const mw = Math.min(w - 0.3, 3.6);
      b.box(this.metal, mw + 0.08, 2.58, 0.06, 0, 3.75, -d / 2 + 0.04).box(this.mirrorGlass, mw, 2.5, 0.02, 0, 3.79, -d / 2 + 0.075);
      b.box(this.glow(r.night, 0xfff1d6), mw * 0.7, 0.12, 0.16, 0, 6.5, -d / 2 + 0.14, 0.04);
    }
  }

  toilet(b: Batch, r: ModelRequest) {
    const { d } = r, bowl = [[0.4, 0], [0.42, 0.3], [0.5, 0.8], [0.66, 1.22], [0.68, 1.32], [0.5, 1.34], [0, 1.34]].map(([a, y]) => new THREE.Vector2(a, y));
    b.add(new THREE.LatheGeometry(bowl, 32).scale(1, 1, 1.22), this.ceramic, 0, 0, 0.28);
    b.box(this.ceramic, 0.8, 1.2, 0.8, 0, 0, -0.45, 0.08);
    b.add(new THREE.CylinderGeometry(0.69, 0.69, 0.1, 36).scale(1, 1, 1.22), this.lib.plain(0xffffff, { roughness: 0.18 }), 0, 1.4, 0.28);
    b.box(this.ceramic, 1.45, 1.45, 0.6, 0, 1.3, -d / 2 + 0.33, 0.09).box(this.ceramic, 1.5, 0.1, 0.66, 0, 2.75, -d / 2 + 0.34, 0.03).round(this.chrome, 0.1, 0.1, 0.03, 0, 2.85, -d / 2 + 0.34, 20);
  }
}
