import * as THREE from 'three';

/**
 * Procedural surfaces for the 3D house. Every texture is painted once in the browser (no downloads),
 * tiles seamlessly, and is laid out in feet, so a floorboard has the same size in every room.
 */

function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth seamless noise in 0..1 on a grid of cu × cv cells. */
function noise(cu: number, cv: number, seed: number) {
  const next = random(seed);
  const grid = Float32Array.from({ length: cu * cv }, () => next());
  return (u: number, v: number) => {
    const x = (u - Math.floor(u)) * cu, y = (v - Math.floor(v)) * cv;
    const x0 = Math.floor(x) % cu, y0 = Math.floor(y) % cv, x1 = (x0 + 1) % cu, y1 = (y0 + 1) % cv;
    let fx = x - Math.floor(x), fy = y - Math.floor(y);
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const top = grid[y0 * cu + x0] * (1 - fx) + grid[y0 * cu + x1] * fx;
    return top * (1 - fy) + (grid[y1 * cu + x0] * (1 - fx) + grid[y1 * cu + x1] * fx) * fy;
  };
}

interface Texel { r: number; g: number; b: number; height: number; rough: number; }

interface Surface { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture; }

type Painter = () => { size: number; feet: number; bump: number; paint: (u: number, v: number, out: Texel) => void };

const grey = (out: Texel, v: number) => { out.r = out.g = out.b = v; };

/** Distance to the nearest edge of a repeating cell, in the same unit as the cell. */
const edge = (at: number, cell: number) => { const f = at - Math.floor(at / cell) * cell; return Math.min(f, cell - f); };

const PAINTERS = {
  /** Floorboards, half a foot wide. */
  planks: () => {
    const next = random(11), rows = 12, feet = 6;
    const boards = Array.from({ length: rows }, () => ({ joint: next() * feet, a: 0.8 + next() * 0.22, b: 0.8 + next() * 0.22, warm: next() * 0.05, shift: next() }));
    const fine = noise(24, 420, 12), broad = noise(6, 90, 13), warp = noise(5, 40, 14);
    return {
      size: 1024, feet, bump: 1.4,
      paint: (u, v, out) => {
        const x = u * feet, y = v * feet, row = Math.floor(y / 0.5) % rows, b = boards[row], within = y / 0.5 - Math.floor(y / 0.5);
        const past = x > b.joint, tone = past ? b.a : b.b, shift = b.shift + (past ? 0.37 : 0);
        const rings = 0.5 + 0.5 * Math.sin((within * 5 + warp(u + shift, v) * 7) * 3.1);
        const grain = (fine(u + shift, v) - 0.5) * 0.17 + (broad(u + shift, v) - 0.5) * 0.18 - rings * 0.055;
        const gap = Math.min(edge(y, 0.5), Math.abs(x - b.joint));
        const groove = gap < 0.012 ? 0.5 : gap < 0.022 ? 0.86 : 1;
        const l = (tone + grain) * groove;
        out.r = l * (1 + b.warm); out.g = l; out.b = l * (1 - b.warm);
        out.height = groove * 0.9 + grain * 0.25;
        out.rough = 0.5 + (0.5 - fine(u + shift, v)) * 0.2 + (1 - groove) * 0.4;
      }
    };
  },
  /** Plain timber for furniture and doors. */
  wood: () => {
    const fine = noise(10, 240, 21), broad = noise(3, 26, 22), warp = noise(3, 9, 23);
    return {
      size: 512, feet: 3, bump: 0.5,
      paint: (u, v, out) => {
        const rings = 0.5 + 0.5 * Math.sin((v * 15 + warp(u, v) * 1.5) * Math.PI * 2);
        const l = 0.9 + (fine(u, v) - 0.5) * 0.2 + (broad(u, v) - 0.5) * 0.2 - rings * 0.09;
        out.r = l * 1.01; out.g = l; out.b = l * 0.98;
        out.height = fine(u, v) * 0.4;
        out.rough = 0.48 + (0.5 - fine(u, v)) * 0.15;
      }
    };
  },
  /** Large porcelain floor tiles, two feet square. */
  tiles: () => {
    const cloud = noise(7, 7, 31), veins = noise(13, 13, 32), speck = noise(150, 150, 33), next = random(34);
    const tone = [next(), next(), next(), next()];
    return {
      size: 512, feet: 4, bump: 1.6,
      paint: (u, v, out) => {
        const x = u * 4, y = v * 4, gap = Math.min(edge(x, 2), edge(y, 2));
        const vein = Math.pow(1 - Math.abs(veins(u, v) * 0.6 + cloud(u, v) * 0.4 - 0.5) * 2, 14) * 0.07;
        const l = 0.92 + (tone[Math.floor(x / 2) + 2 * Math.floor(y / 2)] - 0.5) * 0.04 + (cloud(u, v) - 0.5) * 0.09 + (speck(u, v) - 0.5) * 0.03 - vein;
        const grout = gap < 0.014;
        grey(out, grout ? 0.62 : l);
        out.height = grout ? 0 : gap < 0.03 ? 0.8 : 1;
        out.rough = grout ? 0.95 : 0.24 + cloud(u, v) * 0.1;
      }
    };
  },
  /** Glazed wall tiles in a half-bond pattern. */
  wallTiles: () => {
    const next = random(41), tone = Array.from({ length: 48 }, () => next()), wave = noise(14, 14, 42);
    return {
      size: 512, feet: 4, bump: 1.5,
      paint: (u, v, out) => {
        const y = v * 4, h = 1 / 3, row = Math.floor(y / h), x = u * 4 + (row % 2) * 0.5, gap = Math.min(edge(x, 1), edge(y, h));
        const grout = gap < 0.012;
        grey(out, grout ? 0.7 : 0.94 + (tone[(row * 4 + (Math.floor(x) % 4)) % 48] - 0.5) * 0.07);
        out.height = grout ? 0 : gap < 0.028 ? 0.75 : 0.95 + wave(u, v) * 0.08;
        out.rough = grout ? 0.9 : 0.16;
      }
    };
  },
  /** Rolled wall paint. */
  plaster: () => {
    const a = noise(90, 90, 51), b = noise(9, 9, 52), c = noise(210, 210, 53);
    return {
      size: 512, feet: 4, bump: 0.35,
      paint: (u, v, out) => {
        grey(out, 0.975 + (b(u, v) - 0.5) * 0.025);
        out.height = a(u, v) * 0.5 + c(u, v) * 0.5;
        out.rough = 0.86;
      }
    };
  },
  /** Coarse outside render. */
  stucco: () => {
    const a = noise(70, 70, 61), b = noise(6, 6, 62), c = noise(170, 170, 63);
    return {
      size: 512, feet: 5, bump: 0.8,
      paint: (u, v, out) => {
        grey(out, 0.92 + (b(u, v) - 0.5) * 0.08 + (c(u, v) - 0.5) * 0.08);
        out.height = a(u, v) * 0.6 + c(u, v) * 0.5;
        out.rough = 0.95;
      }
    };
  },
  /** Woven upholstery. */
  fabric: () => {
    const a = noise(40, 40, 71), b = noise(110, 110, 72);
    return {
      size: 256, feet: 1, bump: 1.1,
      paint: (u, v, out) => {
        const weave = Math.sin(u * Math.PI * 2 * 26) * Math.sin(v * Math.PI * 2 * 26);
        grey(out, 0.9 + weave * 0.04 + (a(u, v) - 0.5) * 0.1 + (b(u, v) - 0.5) * 0.12);
        out.height = 0.5 + weave * 0.35 + b(u, v) * 0.3;
        out.rough = 0.96;
      }
    };
  },
  /** Knotted rug pile. */
  rug: () => {
    const a = noise(14, 14, 81), b = noise(120, 120, 82), c = noise(5, 5, 83);
    return {
      size: 512, feet: 3, bump: 2,
      paint: (u, v, out) => {
        const rib = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 45);
        grey(out, 0.86 + (a(u, v) - 0.5) * 0.1 + (b(u, v) - 0.5) * 0.24 + (c(u, v) - 0.5) * 0.08 - rib * 0.06);
        out.height = b(u, v) * 0.7 + rib * 0.4;
        out.rough = 1;
      }
    };
  },
  /** Polished stone for worktops. */
  stone: () => {
    const a = noise(5, 5, 91), b = noise(17, 17, 92), c = noise(120, 120, 93), d = noise(9, 9, 94);
    return {
      size: 512, feet: 5, bump: 0.05,
      paint: (u, v, out) => {
        const bend = a(u, v) * 0.55 + b(u, v) * 0.25 + d(u, v) * 0.2;
        const vein = Math.pow(1 - Math.abs(bend - 0.5) * 2, 22);
        const l = 0.95 + (c(u, v) - 0.5) * 0.05 - vein * 0.26;
        out.r = l; out.g = l * 0.995; out.b = l * 0.985;
        out.height = 0.5;
        out.rough = 0.2;
      }
    };
  },
  /** Paving and foundation. */
  concrete: () => {
    const a = noise(8, 8, 101), b = noise(60, 60, 102), c = noise(200, 200, 103);
    return {
      size: 512, feet: 6, bump: 1,
      paint: (u, v, out) => {
        grey(out, 0.86 + (a(u, v) - 0.5) * 0.14 + (b(u, v) - 0.5) * 0.08 + (c(u, v) - 0.5) * 0.1);
        out.height = b(u, v) * 0.4 + c(u, v) * 0.5;
        out.rough = 0.92;
      }
    };
  },
  /** Mown lawn. */
  grass: () => {
    const a = noise(6, 6, 111), b = noise(120, 60, 112), c = noise(250, 170, 113), d = noise(24, 24, 114);
    return {
      size: 512, feet: 7, bump: 2.6,
      paint: (u, v, out) => {
        const blade = b(u, v) * 0.45 + c(u, v) * 0.55;
        const l = 0.5 + blade * 0.62 + (a(u, v) - 0.5) * 0.16 + (d(u, v) - 0.5) * 0.18;
        out.r = l * (0.95 + d(u, v) * 0.18); out.g = l; out.b = l * 0.86;
        out.height = blade;
        out.rough = 1;
      }
    };
  }
} satisfies Record<string, Painter>;

export type SurfaceName = keyof typeof PAINTERS;

function canvasTexture(size: number, data: Uint8ClampedArray, feet: number, colour: boolean): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(size, size);
  image.data.set(data);
  ctx.putImageData(image, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1 / feet, 1 / feet); // geometry carries its texture coordinates in feet
  tex.anisotropy = 8;
  if (colour) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function paintSurface(name: SurfaceName): Surface {
  const { size, feet, bump, paint } = (PAINTERS[name] as Painter)();
  const map = new Uint8ClampedArray(size * size * 4), rough = new Uint8ClampedArray(size * size * 4), normal = new Uint8ClampedArray(size * size * 4);
  const heights = new Float32Array(size * size);
  const out: Texel = { r: 1, g: 1, b: 1, height: 0, rough: 1 };
  for (let y = 0, i = 0; y < size; y++) {
    for (let x = 0; x < size; x++, i++) {
      paint(x / size, y / size, out);
      const k = i * 4;
      map[k] = out.r * 255; map[k + 1] = out.g * 255; map[k + 2] = out.b * 255; map[k + 3] = 255;
      rough[k + 1] = out.rough * 255; rough[k + 3] = 255;
      heights[i] = out.height;
    }
  }
  for (let y = 0, i = 0; y < size; y++) {
    for (let x = 0; x < size; x++, i++) {
      const row = y * size, up = ((y + size - 1) % size) * size, down = ((y + 1) % size) * size;
      const dx = (heights[row + ((x + size - 1) % size)] - heights[row + ((x + 1) % size)]) * bump;
      const dy = (heights[down + x] - heights[up + x]) * bump;
      const n = 127.5 / Math.sqrt(dx * dx + dy * dy + 1), k = i * 4;
      normal[k] = 127.5 + dx * n; normal[k + 1] = 127.5 + dy * n; normal[k + 2] = 127.5 + n; normal[k + 3] = 255;
    }
  }
  return { map: canvasTexture(size, map, feet, true), normalMap: canvasTexture(size, normal, feet, false), roughnessMap: canvasTexture(size, rough, feet, false) };
}

/** A spray of leaves on a clear background; crowns and shrubs are built from many of these. */
function leafTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!, next = random(7);
  for (let i = 0; i < 85; i++) {
    const a = next() * Math.PI * 2, d = Math.sqrt(next()) * 104, long = 15 + next() * 13;
    ctx.save();
    ctx.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d);
    ctx.rotate(next() * Math.PI * 2);
    const l = 150 + next() * 105;
    ctx.fillStyle = `rgb(${l * (0.88 + next() * 0.12)},${l},${l * 0.8})`;
    ctx.beginPath();
    ctx.moveTo(-long, 0);
    ctx.quadraticCurveTo(0, -long * 0.62, long, 0);
    ctx.quadraticCurveTo(0, long * 0.62, -long, 0);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Blue sky with soft clouds down to a hazy horizon, wrapped around the scene. */
export function skyTexture(top: string, middle: string, horizon: string, clouds: number): THREE.Texture {
  const w = 1024, h = 512, canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const fade = ctx.createLinearGradient(0, 0, 0, h);
  fade.addColorStop(0, top);
  fade.addColorStop(0.34, middle);
  fade.addColorStop(0.5, horizon);
  fade.addColorStop(1, horizon);
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, w, h);
  if (clouds > 0) {
    const image = ctx.getImageData(0, 0, w, h / 2), d = image.data;
    const layers = [noise(7, 9, 1), noise(17, 22, 2), noise(41, 50, 3), noise(90, 110, 4)];
    for (let y = 0; y < h / 2; y++) {
      const v = y / h, band = Math.min(1, Math.max(0, (v - 0.12) * 5)) * Math.min(1, (0.49 - v) * 9);
      for (let x = 0; x < w; x++) {
        const u = x / w, vv = v * 2.4;
        const n = layers[0](u, vv) * 0.5 + layers[1](u, vv) * 0.27 + layers[2](u, vv) * 0.15 + layers[3](u, vv) * 0.08;
        const c = Math.min(1, Math.max(0, (n - 0.5) * 4.2)) * band * clouds, k = (y * w + x) * 4;
        d[k] += (255 - d[k]) * c; d[k + 1] += (255 - d[k + 1]) * c; d[k + 2] += (255 - d[k + 2]) * c;
      }
    }
    ctx.putImageData(image, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface FinishOptions extends THREE.MeshStandardMaterialParameters {
  /** Strength of the surface relief. */
  relief?: number;
}

/** Hands out materials and keeps them for reuse, so rebuilding the house after an edit stays quick. */
export class MaterialLibrary {
  private surfaces = new Map<SurfaceName, Surface>();
  private cache = new Map<string, THREE.Material>();
  private leaves?: THREE.Texture;

  /** A textured surface, tinted with a colour. */
  surface(name: SurfaceName, color: THREE.ColorRepresentation, options: FinishOptions = {}): THREE.MeshStandardMaterial {
    return this.keep(`${name}|${color}|${JSON.stringify(options)}`, () => {
      let s = this.surfaces.get(name);
      if (!s) this.surfaces.set(name, (s = paintSurface(name)));
      const { relief = 1, ...rest } = options;
      return new THREE.MeshStandardMaterial({ ...s, color, roughness: 1, normalScale: new THREE.Vector2(relief, relief), ...rest });
    });
  }

  /** An even finish without a texture: lacquer, metal, ceramic, glass. */
  plain(color: THREE.ColorRepresentation, options: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    return this.keep(`plain|${color}|${JSON.stringify(options)}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.5, ...options }));
  }

  foliage(color: THREE.ColorRepresentation): THREE.MeshStandardMaterial {
    return this.keep(`leaves|${color}`, () => {
      this.leaves ??= leafTexture();
      return new THREE.MeshStandardMaterial({ map: this.leaves, color, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85 });
    });
  }

  get glass() {
    return this.plain(0xdcebf0, { transparent: true, opacity: 0.16, roughness: 0.03, metalness: 0.1, depthWrite: false });
  }
  get frosted() {
    return this.plain(0xeef5f6, { transparent: true, opacity: 0.8, roughness: 0.6, depthWrite: false });
  }

  dispose() {
    this.cache.forEach(m => m.dispose());
    this.surfaces.forEach(s => { s.map.dispose(); s.normalMap.dispose(); s.roughnessMap.dispose(); });
    this.leaves?.dispose();
    this.cache.clear();
    this.surfaces.clear();
    this.leaves = undefined;
  }

  private keep<T extends THREE.Material>(key: string, make: () => T): T {
    let found = this.cache.get(key) as T | undefined;
    if (!found) {
      found = make();
      found.userData['shared'] = true; // disposeObject() leaves these alone
      this.cache.set(key, found);
    }
    return found;
  }
}
