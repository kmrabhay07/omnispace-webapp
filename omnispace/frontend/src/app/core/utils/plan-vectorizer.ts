import { FloorPlanWall } from '../models/design-project.model';
import { detectRooms, FloorPlanOpening, houseOutline, pointInRoom, polygonArea, ROOM_LABELS, RoomZone } from './plan-geometry';

/**
 * Turns the pixels of a 2D floor plan into walls, doors, windows and rooms.
 *
 * 1. Ink is separated from paper, and the wall thickness of this drawing is measured.
 *    Coloured plans are also read by their black and grey parts alone, which leaves out
 *    furniture, cars, plants and lawns.
 * 2. Everything thinner than a wall (text, furniture, door swings, dimensions) is dropped.
 *    Plans whose walls are drawn as two parallel lines have the space between them filled.
 * 3. Wall centre lines are read from what is left; slanted walls are fitted separately.
 * 4. Gaps in walls become doors or windows depending on what is drawn in the gap.
 * 5. Of all the readings tried, the one that looks most like a building is kept: much floor
 *    in enclosed rooms, few scraps, and walls that take up only a small part of the plan.
 */
export interface VectorPlan {
  walls: FloorPlanWall[];
  openings: FloorPlanOpening[];
  rooms: RoomZone[];
  /** Part of the image the coordinates refer to, as fractions of the full image. */
  crop: { x: number; y: number; width: number; height: number };
  widthFt: number;
  lengthFt: number;
  threshold: number;
  /** True when the size comes from measured door widths rather than a default. */
  scaledFromDoors: boolean;
}

interface Seg { x1: number; y1: number; x2: number; y2: number; t: number; }
interface Gap extends Seg { kind: 'door' | 'window'; swing: boolean; }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const median = (list: number[]) => (list.length ? [...list].sort((a, b) => a - b)[list.length >> 1] : 0);

export function vectorizePlan(rgba: Uint8ClampedArray, W: number, H: number, threshold?: number): VectorPlan {
  const { lum, inverted } = luminance(rgba, W, H);
  const lines = thinLines(lum, W, H); // glass and door swings are often too pale to count as ink
  const colours = colourful(rgba, W, H), vivid = colours.share > 0.03;
  const read = (level: number, skip?: Uint8Array) => convert(rgba, lum, skip, lines, inverted, W, H, level, vivid);

  // Drawings differ in how dark their walls are, so try several levels and keep the
  // one that explains the most of the building as enclosed rooms.
  let best: { plan: VectorPlan; score: number; sound: boolean } | undefined;
  const attempt = (levels: number[], skip?: Uint8Array) => {
    for (const level of threshold ? [threshold] : new Set(levels)) {
      const result = read(level, skip);
      if (!best || result.score > best.score + 0.02) best = result;
      if (result.sound) { best = result; return; }
    }
  };
  // Coloured plans mostly have black walls. Going from dark to light, the first reading that makes a
  // sound house is the right one: lighter ones only add furniture, garden edges and site boundaries.
  if (vivid) attempt([50, 70, 90, 130, 165, 200, otsu(lum)], colours.mask);
  // Walls may themselves be coloured: then the plan does not read well without its colours.
  if (!best || (!best.sound && best.score < 1)) attempt([90, 130, 165, 200, otsu(lum)]);
  return best!.plan;
}

function luminance(rgba: Uint8ClampedArray, W: number, H: number) {
  const lum = new Uint8Array(W * H);
  for (let i = 0; i < lum.length; i++) {
    const a = rgba[i * 4 + 3] / 255;
    lum[i] = (0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]) * a + 255 * (1 - a);
  }
  const edge: number[] = [];
  for (let x = 0; x < W; x += 3) edge.push(lum[x], lum[(H - 1) * W + x]);
  for (let y = 0; y < H; y += 3) edge.push(lum[y * W], lum[y * W + W - 1]);
  // Light lines on a dark sheet: dark all over, not just round the edge like a plan with a site boundary
  const inverted = median(edge) < 110 && median(Array.from(lum.filter((_, i) => i % 97 === 0))) < 110;
  if (inverted) for (let i = 0; i < lum.length; i++) lum[i] = 255 - lum[i];
  return { lum, inverted };
}

/** Pixels with a clear colour of their own, and how much of the picture they cover. */
function colourful(rgba: Uint8ClampedArray, W: number, H: number) {
  const mask = new Uint8Array(W * H);
  let n = 0;
  for (let i = 0; i < mask.length; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    if (Math.max(r, g, b) - Math.min(r, g, b) > 38 && rgba[i * 4 + 3] > 40) { mask[i] = 1; n++; }
  }
  return { mask, share: n / mask.length };
}

function otsu(lum: Uint8Array): number {
  const hist = new Float64Array(256);
  for (const v of lum) hist[v]++;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let wB = 0, sB = 0, best = 0, at = 165;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    const wF = lum.length - wB;
    if (!wB || !wF) continue;
    sB += i * hist[i];
    const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2;
    if (v > best) { best = v; at = i; }
  }
  return clamp(at + 1, 70, 215);
}

const transpose = (m: Uint8Array, W: number, H: number) => {
  const out = new Uint8Array(m.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[x * H + y] = m[y * W + x];
  return out;
};

/** Length of the horizontal run of set pixels that each pixel belongs to. */
function runsH(m: Uint8Array, W: number, H: number): Uint16Array {
  const out = new Uint16Array(m.length);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; ) {
      if (!m[y * W + x]) { x++; continue; }
      const s = x;
      while (x < W && m[y * W + x]) x++;
      out.fill(x - s, y * W + s, y * W + x);
    }
  }
  return out;
}

function runsV(m: Uint8Array, W: number, H: number): Uint16Array {
  const t = runsH(transpose(m, W, H), H, W);
  const out = new Uint16Array(m.length);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[y * W + x] = t[x * H + y];
  return out;
}

/** Keeps only parts of the mask that a k x k square fits inside. */
function open(m: Uint8Array, W: number, H: number, k: number): Uint8Array {
  if (k <= 1) return m;
  const fits = (src: Uint8Array, w: number, h: number) => {
    const out = new Uint8Array(src.length);
    for (let y = 0; y < h; y++) {
      let n = 0;
      for (let x = 0; x < w; x++) {
        n = src[y * w + x] ? n + 1 : 0;
        if (n >= k) out[y * w + x - k + 1] = 1;
      }
    }
    return out;
  };
  const spread = (src: Uint8Array, w: number, h: number) => {
    const out = new Uint8Array(src.length);
    for (let y = 0; y < h; y++) {
      let left = 0;
      for (let x = 0; x < w; x++) {
        if (src[y * w + x]) left = k;
        if (left > 0) { out[y * w + x] = 1; left--; }
      }
    }
    return out;
  };
  const core = fits(transpose(fits(m, W, H), W, H), H, W);
  return spread(transpose(spread(core, H, W), H, W), W, H);
}

interface Blob { pixels: number[]; x0: number; x1: number; y0: number; y1: number; }

function blobs(m: Uint8Array, W: number, H: number): Blob[] {
  const seen = new Uint8Array(m.length), out: Blob[] = [];
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    const b: Blob = { pixels: [s], x0: W, x1: 0, y0: H, y1: 0 };
    seen[s] = 1;
    for (let q = 0; q < b.pixels.length; q++) {
      const i = b.pixels[q], x = i % W, y = (i - x) / W;
      if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x;
      if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy, n = ny * W + nx;
          if (nx >= 0 && ny >= 0 && nx < W && ny < H && m[n] && !seen[n]) { seen[n] = 1; b.pixels.push(n); }
        }
      }
    }
    out.push(b);
  }
  return out;
}

/** Erases lettering: runs of three or more small marks of similar size sitting side by side. */
function eraseText(ink: Uint8Array, W: number, H: number) {
  const limit = Math.max(W, H) * 0.06;
  const marks = blobs(ink, W, H).filter(b => b.x1 - b.x0 < limit && b.y1 - b.y0 < limit && b.pixels.length > 3);
  for (const flip of [false, true]) {
    const boxes = marks.map(b => flip
      ? { b, a0: b.y0, a1: b.y1, c0: b.x0, c1: b.x1 }
      : { b, a0: b.x0, a1: b.x1, c0: b.y0, c1: b.y1 }).sort((p, q) => p.a0 - q.a0);
    const used = new Set<number>();
    boxes.forEach((first, i) => {
      if (used.has(i)) return;
      const line = [i];
      let last = first;
      for (let j = i + 1; j < boxes.length; j++) {
        const o = boxes[j], h = last.c1 - last.c0 + 1, oh = o.c1 - o.c0 + 1, big = Math.max(h, oh);
        if (o.a0 - last.a1 > big * 1.1) { if (o.a0 - last.a1 > limit * 1.5) break; continue; }
        if (Math.min(h, oh) < big * 0.45 || Math.min(last.c1, o.c1) - Math.max(last.c0, o.c0) < Math.min(h, oh) * 0.5) continue;
        line.push(j); last = o;
      }
      if (line.length < 3) return;
      for (const j of line) { used.add(j); for (const px of boxes[j].b.pixels) ink[px] = 0; }
    });
  }
}

/** Marks thin drawn lines: pixels clearly darker than what lies on both sides of them. */
function thinLines(lum: Uint8Array, W: number, H: number): Uint8Array {
  const out = new Uint8Array(lum.length), reach = 5;
  for (let y = reach; y < H - reach; y++) {
    for (let x = reach; x < W - reach; x++) {
      const i = y * W + x, v = lum[i] + 22;
      for (const step of [1, W, W + 1, W - 1]) {
        if ((lum[i - step * reach] > v || lum[i - step * 3] > v) && (lum[i + step * reach] > v || lum[i + step * 3] > v)) { out[i] = 1; break; }
      }
    }
  }
  return out;
}

/** Works out how walls are drawn here and returns a mask of just the walls. */
function wallMask(ink: Uint8Array, W: number, H: number): { mask: Uint8Array; T: number; hollow: boolean } {
  const dim = Math.max(W, H);
  const h = runsH(ink, W, H), v = runsV(ink, W, H);
  const maxT = Math.round(dim * 0.055);
  const byT = new Float64Array(maxT + 1);
  let thickLen = 0;
  for (let i = 0; i < ink.length; i++) {
    if (!ink[i]) continue;
    const t = Math.min(h[i], v[i]), len = Math.max(h[i], v[i]);
    if (t > maxT || len < 3 * t || len < dim * 0.03) continue;
    byT[t]++;
    if (t >= 5) thickLen += 1 / t;
  }

  if (thickLen >= dim * 1.1) {
    let total = 0, run = 0, T = 5;
    for (let t = 5; t <= maxT; t++) total += byT[t];
    for (let t = 5; t <= maxT; t++) { run += byT[t]; if (run >= total / 2) { T = t; break; } }
    return { mask: open(ink, W, H, Math.max(4, Math.round(T * 0.33))), T, hollow: false };
  }

  // Line drawing: look for walls drawn as pairs of parallel lines a constant distance apart.
  const minLine = Math.round(dim * 0.03), maxGap = Math.round(dim * 0.032);
  const hist = new Float64Array(maxGap + 2);
  const pairs = (run: Uint16Array, along: number, across: number, idx: (a: number, c: number) => number, visit: (a: number, c0: number, c1: number, gap: number) => void) => {
    for (let a = 0; a < along; a++) {
      let prev = -1;
      for (let c = 0; c < across; c++) {
        if (run[idx(a, c)] < minLine) continue;
        let e = c;
        while (e + 1 < across && run[idx(a, e + 1)] >= minLine) e++;
        if (prev >= 0 && c - prev >= 3 && c - prev <= maxGap) visit(a, prev, c, c - prev);
        prev = e;
        c = e;
      }
    }
  };
  const byCol = (a: number, c: number) => c * W + a, byRow = (a: number, c: number) => a * W + c;
  pairs(h, W, H, byCol, (_a, _c, _d, gap) => hist[gap]++);
  pairs(v, H, W, byRow, (_a, _c, _d, gap) => hist[gap]++);
  let peak = 0, T = 0;
  for (let d = 3; d <= maxGap; d++) {
    const w = hist[d - 1] + hist[d] + (hist[d + 1] || 0);
    if (w > peak) { peak = w; T = d; }
  }
  if (peak >= dim * 1.2) {
    for (let d = maxGap; d > T; d--) if (hist[d - 1] + hist[d] + (hist[d + 1] || 0) > peak * 0.4) { T = d; break; }
    const filled = new Uint8Array(ink.length);
    const limit = T * 1.35;
    const fill = (idx: (a: number, c: number) => number) => (a: number, c0: number, c1: number, gap: number) => {
      if (gap <= limit) for (let c = c0; c <= c1; c++) filled[idx(a, c)] = 1;
    };
    pairs(h, W, H, byCol, fill(byCol));
    pairs(v, H, W, byRow, fill(byRow));
    return { mask: open(filled, W, H, Math.max(3, Math.round(T * 0.5))), T: T + 1, hollow: true };
  }

  // Walls drawn as single lines: keep long straight strokes and give them some body.
  const lines = new Uint8Array(ink.length);
  const long = dim * 0.05;
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (!ink[i] || (h[i] < long && v[i] < long)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const n = i + dy * W + dx;
        if (n >= 0 && n < lines.length) lines[n] = 1;
      }
    }
  }
  return { mask: lines, T: 6, hollow: false };
}

/** Removes leftovers that are not part of the building: lettering, symbols, title blocks. */
function dropStrays(mask: Uint8Array, W: number, H: number, T: number, vivid: boolean) {
  const list = blobs(mask, W, H);
  if (!list.length) return;
  const size = (b: Blob) => Math.max(b.x1 - b.x0, b.y1 - b.y0) + 1;
  const main = list.reduce((a, b) => (b.pixels.length > a.pixels.length ? b : a));
  // The building is the largest piece plus every substantial piece close to it.
  const box = { ...main };
  const near = Math.max(W, H) * 0.12;
  for (let grew = true; grew; ) {
    grew = false;
    for (const b of list) {
      if (size(b) < T * 3.5 || b.x0 > box.x1 + near || b.x1 < box.x0 - near || b.y0 > box.y1 + near || b.y1 < box.y0 - near) continue;
      if (b.x0 < box.x0 || b.x1 > box.x1 || b.y0 < box.y0 || b.y1 > box.y1) {
        box.x0 = Math.min(box.x0, b.x0); box.x1 = Math.max(box.x1, b.x1);
        box.y0 = Math.min(box.y0, b.y0); box.y1 = Math.max(box.y1, b.y1);
        grew = true;
      }
    }
  }
  for (const b of list) {
    const outside = b.x1 < box.x0 || b.x0 > box.x1 || b.y1 < box.y0 || b.y0 > box.y1;
    const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1;
    const solid = b.pixels.length / (w * h);
    const small = size(b) < T * 3.5 && (Math.min(w, h) < T * 0.6 || solid < (vivid ? 0.5 : 0.75) || // coloured plans are cleaned up later, so corner posts can stay
       b.pixels.length < T * T * 0.7);
    if (outside || small) for (const i of b.pixels) mask[i] = 0;
  }
}

/** Reads the centre lines of all horizontal strokes in the mask. */
function horizontalWalls(mask: Uint8Array, W: number, H: number, T: number): Seg[] {
  const run = runsH(mask, W, H);
  const minLen = Math.max(6, Math.round(T * 1.6));
  interface Chain { x0: number; x1: number; mids: number[]; ts: number[]; mid: number; t: number; }
  let live: Chain[] = [];
  const done: Chain[] = [];
  for (let x = 0; x < W; x++) {
    const next: Chain[] = [];
    for (let y = 0; y < H; y++) {
      if (run[y * W + x] < minLen) continue;
      const y0 = y;
      while (y + 1 < H && run[(y + 1) * W + x] >= minLen) y++;
      const mid = (y0 + y + 1) / 2, t = y - y0 + 1;
      const chain = live.find(c => !next.includes(c) && Math.abs(c.mid - mid) <= Math.max(1.5, T * 0.22) && t < c.t * 1.6 + 1 && t > c.t * 0.6 - 1);
      if (chain) {
        chain.x1 = x + 1; chain.mids.push(mid); chain.ts.push(t);
        chain.mid += (mid - chain.mid) * 0.2; chain.t += (t - chain.t) * 0.2;
        next.push(chain);
      } else next.push({ x0: x, x1: x + 1, mids: [mid], ts: [t], mid, t });
    }
    for (const c of live) if (!next.includes(c)) done.push(c);
    live = next;
  }
  done.push(...live);

  const segs = done
    .map(c => ({ x0: c.x0, x1: c.x1, y: median(c.mids), t: median(c.ts) }))
    .filter(s => s.x1 - s.x0 >= Math.max(4, T * 0.5))
    .sort((a, b) => a.x0 - b.x0);

  // Rejoin a wall that was interrupted by a thicker wall or column crossing it.
  const merged: typeof segs = [];
  for (const s of segs) {
    const hit = merged.find(m => {
      if (Math.abs(m.y - s.y) > Math.max(1.5, T * 0.3) || s.x0 - m.x1 > T * 3.5) return false;
      const y = clamp(Math.round((m.y + s.y) / 2), 0, H - 1);
      for (let x = Math.floor(m.x1); x < s.x0; x++) if (!mask[y * W + x]) return false;
      return true;
    });
    if (hit) {
      const a = hit.x1 - hit.x0, b = s.x1 - s.x0;
      hit.y = (hit.y * a + s.y * b) / (a + b);
      hit.t = (hit.t * a + s.t * b) / (a + b);
      hit.x1 = Math.max(hit.x1, s.x1);
    } else merged.push({ ...s });
  }
  return merged
    .filter(s => s.x1 - s.x0 >= Math.max(minLen, s.t * 1.25))
    .map(s => ({ x1: s.x0, y1: s.y, x2: s.x1, y2: s.y, t: s.t }));
}

/** Fits straight pieces to anything the horizontal and vertical passes did not explain. */
function slantedWalls(mask: Uint8Array, segs: Seg[], W: number, H: number, T: number): Seg[] {
  const rest = mask.slice();
  for (const s of segs) {
    const half = s.t / 2 + 1.5;
    const vertical = s.x1 === s.x2;
    const x0 = Math.floor(s.x1 - (vertical ? half : 1)), x1 = Math.ceil(s.x2 + (vertical ? half : 1));
    const y0 = Math.floor(s.y1 - (vertical ? 1 : half)), y1 = Math.ceil(s.y2 + (vertical ? 1 : half));
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) rest.fill(0, y * W + Math.max(0, x0), y * W + Math.min(W, x1));
  }
  const out: Seg[] = [];
  const fit = (px: number[], depth: number) => {
    if (px.length < T * T * 0.8) return;
    let mx = 0, my = 0;
    for (const i of px) { mx += i % W; my += Math.floor(i / W); }
    mx /= px.length; my /= px.length;
    let xx = 0, yy = 0, xy = 0;
    for (const i of px) { const dx = (i % W) - mx, dy = Math.floor(i / W) - my; xx += dx * dx; yy += dy * dy; xy += dx * dy; }
    const angle = 0.5 * Math.atan2(2 * xy, xx - yy), ux = Math.cos(angle), uy = Math.sin(angle);
    let lo = Infinity, hi = -Infinity, off = 0;
    for (const i of px) {
      const dx = (i % W) - mx, dy = Math.floor(i / W) - my, a = dx * ux + dy * uy;
      if (a < lo) lo = a; if (a > hi) hi = a;
      off = Math.max(off, Math.abs(dy * ux - dx * uy));
    }
    const len = hi - lo + 1, t = px.length / len;
    if (depth < 3 && len > T * 4 && off > t * 0.9 + 2) { // bent or curved: halve it and fit each part
      const side = (i: number) => ((i % W) - mx) * ux + (Math.floor(i / W) - my) * uy < (lo + hi) / 2;
      fit(px.filter(side), depth + 1);
      fit(px.filter(i => !side(i)), depth + 1);
      return;
    }
    if (len < T * 0.9 || t < T * 0.4 || t > T * 4) return;
    out.push({ x1: mx + ux * lo + 0.5, y1: my + uy * lo + 0.5, x2: mx + ux * hi + 0.5, y2: my + uy * hi + 0.5, t });
  };
  for (const b of blobs(rest, W, H)) fit(b.pixels, 0);
  return out;
}

const segLen = (s: Seg) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);

/** Doors and windows: gaps between wall ends, plus stretches of wall drawn in another colour. */
function findOpenings(rgba: Uint8ClampedArray, ink: Uint8Array, mask: Uint8Array, walls: Seg[], W: number, H: number, T: number, hollow: boolean): Gap[] {
  const at = (m: Uint8Array, x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    return xi >= 0 && yi >= 0 && xi < W && yi < H ? m[yi * W + xi] : 0;
  };
  let bx0 = W, bx1 = 0, by0 = H, by1 = 0;
  for (const s of walls) {
    bx0 = Math.min(bx0, s.x1, s.x2); bx1 = Math.max(bx1, s.x1, s.x2);
    by0 = Math.min(by0, s.y1, s.y2); by1 = Math.max(by1, s.y1, s.y2);
  }
  const plan = Math.max(bx1 - bx0, by1 - by0, 1);
  const minGap = Math.max(T * 1.1, plan * 0.022), maxDoor = plan * 0.17, maxWindow = plan * 0.36;
  const gaps: (Gap & { sure: boolean; len: number; pane: boolean })[] = [];

  /** Share of a door swing (quarter circle) that is actually drawn beside the gap. */
  const swingDrawn = (x: number, y: number, ux: number, uy: number, g: number) => {
    let best = 0;
    const drawn = (px: number, py: number) => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (at(ink, px + dx, py + dy) && !at(mask, px + dx, py + dy)) return 1;
      return 0;
    };
    for (const r of [g * 1.04, g, g * 0.95, g * 0.9, g * 0.85, g / 2]) {
      for (const fromEnd of [0, 1]) for (const side of [1, -1]) {
        const hx = x + ux * g * fromEnd, hy = y + uy * g * fromEnd, dir = fromEnd ? -1 : 1;
        let hit = 0, clutter = 0;
        for (let k = 2; k <= 13; k++) {
          const a = (k / 15) * (Math.PI / 2), cos = Math.cos(a), sin = Math.sin(a);
          const spot = (q: number) => drawn(hx + ux * dir * cos * q - uy * side * sin * q, hy + uy * dir * cos * q + ux * side * sin * q);
          hit += spot(r);
          clutter += spot(r * 0.72); // a real swing has clear floor inside the arc
        }
        best = Math.max(best, (hit - Math.max(0, clutter - 4)) / 12);
      }
    }
    return best;
  };

  /** Coloured plans paint their windows pale blue or cyan. */
  const glass = (x: number, y: number) => {
    const p = (clamp(Math.floor(y), 0, H - 1) * W + clamp(Math.floor(x), 0, W - 1)) * 4;
    return rgba[p + 2] - rgba[p] > 8 && rgba[p + 1] - rgba[p] > 12 && rgba[p + 2] > 130;
  };

  /** Does this side of the gap look straight out of the building? */
  const opensOut = (x: number, y: number, dx: number, dy: number) => {
    for (let d = T * 1.5; ; d++) {
      const px = x + dx * d, py = y + dy * d;
      if (px < bx0 - T || px > bx1 + T || py < by0 - T || py > by1 + T) return true;
      if (at(closed, px, py)) return false;
    }
  };
  // Walls plus every opening accepted so far, so that "outside" is not seen through a window.
  const closed = mask.slice();
  const close = (g: Seg) => {
    const n = Math.ceil(segLen(g)) * 2;
    for (let k = 0; k <= n; k++) {
      const x = Math.round(g.x1 + ((g.x2 - g.x1) * k) / n), y = Math.round(g.y1 + ((g.y2 - g.y1) * k) / n);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (x + dx >= 0 && y + dy >= 0 && x + dx < W && y + dy < H) closed[(y + dy) * W + x + dx] = 1;
      }
    }
  };

  interface End { s: Seg; x: number; y: number; dx: number; dy: number; g: number; corner: boolean; rim: number; }
  const ends: End[] = [];

  for (const s of walls) {
    const len = segLen(s), ux = (s.x2 - s.x1) / len, uy = (s.y2 - s.y1) / len;
    if (len < s.t * 1.2 || (Math.abs(ux * uy) > 0.02 && len < T * 5)) continue;
    for (const [ex, ey, dx, dy] of [[s.x2, s.y2, ux, uy], [s.x1, s.y1, -ux, -uy]]) {
      // Is this end already closed off by a wall running across it?
      const corner = walls.some(o => {
        if (o === s) return false;
        const ol = segLen(o), ox = (o.x2 - o.x1) / ol, oy = (o.y2 - o.y1) / ol;
        if (Math.abs(ox * dx + oy * dy) > 0.5) return false;
        const rx = ex - o.x1, ry = ey - o.y1, a = rx * ox + ry * oy;
        return Math.abs(rx * oy - ry * ox) < o.t * 0.8 + 2 && a > -o.t && a < ol + o.t;
      });
      let g = 1;
      const solid = (d: number) => [-0.2, 0, 0.2].filter(o => at(mask, ex + dx * d - dy * o * s.t, ey + dy * d + dx * o * s.t)).length >= 2;
      while (g < maxWindow && !solid(g)) g++;
      if (g >= maxWindow || !solid(g + 2)) continue;
      if (g < minGap) { // a hairline break in the drawing, not an opening
        if (g > 2 && !corner) {
          close({ x1: ex, y1: ey, x2: ex + dx * g, y2: ey + dy * g, t: s.t });
          if (dx * ux + dy * uy > 0) { s.x2 += dx * (g + 1); s.y2 += dy * (g + 1); } else { s.x1 += dx * (g + 1); s.y1 += dy * (g + 1); }
        }
        continue;
      }
      const mx = ex + (dx * g) / 2, my = ey + (dy * g) / 2;
      ends.push({ s, x: ex, y: ey, dx, dy, g, corner, rim: Math.min(mx - bx0, bx1 - mx, my - by0, by1 - my) });
    }
  }
  // Free wall ends first, then corners, each from the outside of the building inwards.
  ends.sort((a, b) => Number(a.corner) - Number(b.corner) || a.rim - b.rim);

  for (const { s, x: ex, y: ey, dx, dy, g, corner } of ends) {

      // Glass is drawn as lines that run the whole length of the gap at a steady offset.
      let lined = 0;
      for (let o = -Math.ceil(s.t * 0.6); o <= s.t * 0.6; o++) {
        let n = 0;
        for (let d = 1; d < g; d++) if ([-1, 0, 1].some(e => at(ink, ex + dx * d - dy * (o + e), ey + dy * d + dx * (o + e)))) n++;
        lined = Math.max(lined, n / Math.max(1, g - 1));
      }
      const mx0 = ex + (dx * g) / 2, my0 = ey + (dy * g) / 2;
      const outer = opensOut(mx0, my0, -dy, dx) || opensOut(mx0, my0, dy, -dx);
      const isLined = lined > 0.85;
      let blue = 0;
      for (let d = 1; d < g; d++) if (glass(ex + dx * d, ey + dy * d)) blue++;
      const pane = blue > g * 0.6;
      const swing = !pane && g <= maxDoor * 1.2 && swingDrawn(ex, ey, dx, dy, g) >= 0.7;
      if (!swing && !pane) {
        if (corner && !(isLined && outer && g < plan * 0.25)) continue;
        if (!outer && g > maxDoor) continue;
      }
      const gap = { x1: ex, y1: ey, x2: ex + dx * g, y2: ey + dy * g, t: s.t, kind: (pane || (!swing && outer && (isLined || g > maxDoor)) ? 'window' : 'door') as Gap['kind'], swing, sure: pane || swing || (outer && (isLined || g > maxDoor)), len: g, pane };
      const mx = (gap.x1 + gap.x2) / 2, my = (gap.y1 + gap.y2) / 2;
      const twin = gaps.find(o => Math.hypot((o.x1 + o.x2) / 2 - mx, (o.y1 + o.y2) / 2 - my) < Math.max(T, Math.min(o.len, g) * 0.5));
      if (!twin) gaps.push(gap);
      else if (gap.sure && !twin.sure) Object.assign(twin, gap);
      if (gap.sure || g < maxDoor) close(gap);
  }

  // Where the windows are painted, an unpainted gap of door width is a way in.
  if (gaps.filter(o => o.pane).length >= 3) for (const o of gaps) if (!o.pane && o.len <= maxDoor) o.kind = 'door';

  // An empty gap much wider than this plan's doors is an open passage, not a door.
  const typical = median(gaps.filter(o => o.kind === 'door' && (o.swing || o.len < plan * 0.12)).map(o => o.len));
  const openings: Gap[] = gaps.filter(o => o.sure || !typical || o.len <= typical * 1.7);

  // Openings drawn on top of an unbroken wall: a coloured stretch, or an extra line inside a hollow wall.
  for (const s of walls) {
    const len = segLen(s), ux = (s.x2 - s.x1) / len, uy = (s.y2 - s.y1) / len, n = Math.floor(len);
    const rgb: number[][] = [], extra: boolean[] = [];
    for (let d = 0; d < n; d++) {
      const x = Math.floor(s.x1 + ux * (d + 0.5)), y = Math.floor(s.y1 + uy * (d + 0.5));
      const p = (clamp(y, 0, H - 1) * W + clamp(x, 0, W - 1)) * 4;
      rgb.push([rgba[p], rgba[p + 1], rgba[p + 2]]);
      extra.push([-1, 0, 1].some(o => at(ink, x - uy * o * Math.max(1, s.t * 0.12), y + ux * o * Math.max(1, s.t * 0.12))));
    }
    const base = [0, 1, 2].map(c => median(rgb.map(v => v[c])));
    const differs = (d: number) => (hollow ? extra[d] : Math.hypot(rgb[d][0] - base[0], rgb[d][1] - base[1], rgb[d][2] - base[2]) > 75);
    if (hollow && extra.filter(Boolean).length > n * 0.75) continue;
    for (let d = 0; d < n; d++) {
      if (!differs(d)) continue;
      let e = d, miss = 0;
      for (let k = d + 1; k < n && miss < 3; k++) { if (differs(k)) { e = k; miss = 0; } else miss++; }
      const size = e - d + 1;
      if (size >= Math.max(minGap, T * 1.5) && size <= maxWindow) {
        const [r, , b] = [0, 1, 2].map(c => median(rgb.slice(d, e + 1).map(v => v[c])));
        openings.push({
          x1: s.x1 + ux * d, y1: s.y1 + uy * d, x2: s.x1 + ux * (e + 1), y2: s.y1 + uy * (e + 1), t: s.t,
          kind: !hollow && r > b + 40 ? 'door' : 'window', swing: false
        });
      }
      d = e + 1;
    }
  }
  return openings;
}

/** Distance from a point to the face of a wall. */
function away(x: number, y: number, s: Seg): number {
  const dx = s.x2 - s.x1, dy = s.y2 - s.y1, k = clamp(((x - s.x1) * dx + (y - s.y1) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(x - s.x1 - dx * k, y - s.y1 - dy * k) - s.t / 2;
}

/** For each wall: the box x0, y0, x1, y1 around everything it is joined to, by touching or through openings. */
function joined(segs: Seg[], gaps: Gap[], T: number): number[][] {
  const all: Seg[] = [...segs, ...gaps], group = all.map((_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])));
  all.forEach((a, i) => all.forEach((b, j) => {
    if (i !== j && Math.min(away(a.x1, a.y1, b), away(a.x2, a.y2, b)) < T * 0.5) group[root(i)] = root(j);
  }));
  const boxes = new Map<number, number[]>();
  all.forEach((s, i) => {
    const b = boxes.get(root(i)) ?? [Infinity, Infinity, -Infinity, -Infinity];
    boxes.set(root(i), [Math.min(b[0], s.x1, s.x2), Math.min(b[1], s.y1, s.y2), Math.max(b[2], s.x1, s.x2), Math.max(b[3], s.y1, s.y2)]);
  });
  return segs.map((_, i) => boxes.get(root(i))!);
}

/** Drops dark spots that are not walls, such as plants: small groups standing free in a room, and stubs leading nowhere. */
function dropLoose(segs: Seg[], gaps: Gap[], T: number): Seg[] {
  const boxes = joined(segs, gaps, T);
  const firm = [...segs.filter(s => segLen(s) > T * 4), ...gaps]; // what a short piece of wall can lean on
  const free = (x: number, y: number) => firm.every(s => away(x, y, s) > T * 0.6);
  return segs.filter((s, i) => {
    const b = boxes[i];
    if (Math.max(b[2] - b[0], b[3] - b[1]) <= T * 5) return false;
    return segLen(s) > T * 4 || !(free(s.x1, s.y1) || free(s.x2, s.y2));
  });
}

/** Openings that still have a wall at both ends. */
const hung = (gaps: Gap[], segs: Seg[], T: number) =>
  gaps.filter(g => [[g.x1, g.y1], [g.x2, g.y2]].every(([x, y]) => segs.some(s => away(x, y, s) < T * 0.8)));

/** Coloured plans show bathrooms with a grey or white floor while the other rooms have a warm one. */
function nameByFloor(rgba: Uint8ClampedArray, rooms: RoomZone[], cx: number, cy: number, cw: number, ch: number, W: number, planSqFt: number) {
  const plain = rooms.map(r => {
    let n = 0, all = 0;
    for (let i = 1; i < 24; i++) for (let j = 1; j < 24; j++) {
      const x = r.x + (r.width * i) / 24, z = r.z + (r.depth * j) / 24;
      if (!pointInRoom(r, x, z)) continue;
      const p = (Math.floor(cy + z * ch) * W + Math.floor(cx + x * cw)) * 4, c = [rgba[p], rgba[p + 1], rgba[p + 2]];
      all++;
      if (Math.max(...c) - Math.min(...c) < 14) n++;
    }
    return n / Math.max(1, all);
  });
  const warm = rooms.reduce((sum, r, i) => sum + (plain[i] < 0.5 ? r.areaRatio : 0), 0);
  if (warm < rooms.reduce((sum, r) => sum + r.areaRatio, 0) * 0.5) return; // floors are not coloured here
  rooms.forEach((r, i) => {
    const area = r.areaRatio * planSqFt;
    if (plain[i] > 0.65 && area < 130) r.kind = 'bath';
    else if (r.kind === 'bath' && plain[i] < 0.35 && area > 45) r.kind = 'study';
  });
  const count = new Map<string, number>();
  for (const r of rooms) {
    const n = (count.get(r.kind) ?? 0) + 1;
    count.set(r.kind, n);
    r.label = ROOM_LABELS[r.kind] + (n > 1 ? ` ${n}` : '');
  }
}

/** Drops walls that stand beside no room at all: site boundaries, neighbours, garden edges. */
function keepBuilding(segs: Seg[], gaps: Gap[], W: number, H: number, T: number): { segs: Seg[]; gaps: Gap[] } {
  segs = dropLoose(segs, gaps, T);
  gaps = hung(gaps, segs, T);
  const ft = 40 / Math.max(W, H), side = Math.min(W, H); // only roughly to scale, which is enough to find rooms
  const norm = (s: Seg) => ({ x1: clamp(s.x1 / W, 0, 1), z1: clamp(s.y1 / H, 0, 1), x2: clamp(s.x2 / W, 0, 1), z2: clamp(s.y2 / H, 0, 1), thickness: s.t / side });
  const rooms = detectRooms(segs.map(norm), gaps.map(g => ({ ...norm(g), kind: g.kind })), W * ft, H * ft);
  if (rooms.length < 2) return { segs, gaps };
  const beside = (s: Seg) => {
    const len = segLen(s) || 1, ux = (s.x2 - s.x1) / len, uy = (s.y2 - s.y1) / len, off = s.t / 2 + T * 0.8;
    for (let k = 0; k <= 8; k++) {
      const x = s.x1 + ((s.x2 - s.x1) * k) / 8, y = s.y1 + ((s.y2 - s.y1) * k) / 8;
      for (const o of [-off, off]) if (rooms.some(r => pointInRoom(r, (x - uy * o) / W, (y + ux * o) / H))) return true;
    }
    return false;
  };
  // Small groups count only inside a room larger than themselves; elsewhere they are parked cars and the like.
  const boxes = joined(segs, gaps, T), area = (b: number[]) => ((b[2] - b[0]) * (b[3] - b[1])) / (W * H);
  const main = Math.max(...boxes.map(area));
  const indoors = (b: number[]) => rooms.some(r => r.areaRatio > area(b) && pointInRoom(r, (b[0] + b[2]) / 2 / W, (b[1] + b[3]) / 2 / H));
  segs = segs.filter((s, i) => beside(s) && (area(boxes[i]) > main * 0.15 || indoors(boxes[i])));
  return { segs, gaps: hung(gaps, segs, T) };
}

function convert(rgba: Uint8ClampedArray, lum: Uint8Array, skip: Uint8Array | undefined, lines: Uint8Array, inverted: boolean, W: number, H: number, threshold: number, vivid: boolean): { plan: VectorPlan; score: number; sound: boolean } {
  const ink = new Uint8Array(W * H);
  for (let i = 0; i < ink.length; i++) if (lum[i] < threshold && !skip?.[i]) ink[i] = 1;
  eraseText(ink, W, H);
  const { mask, T, hollow } = wallMask(ink, W, H);
  dropStrays(mask, W, H, T, vivid);
  const across = horizontalWalls(mask, W, H, T);
  const down = horizontalWalls(transpose(mask, W, H), H, W, T).map(s => ({ x1: s.y1, y1: s.x1, x2: s.y2, y2: s.x2, t: s.t }));
  let segs = [...across, ...down];
  segs.push(...slantedWalls(mask, segs, W, H, T));
  segs = segs.sort((a, b) => segLen(b) - segLen(a)).slice(0, 280);
  if (!segs.length) {
    return { score: 0, sound: false, plan: { walls: [], openings: [], rooms: [], crop: { x: 0, y: 0, width: 1, height: 1 }, widthFt: 36, lengthFt: clamp(Math.round((36 * H) / W), 12, 100), threshold, scaledFromDoors: false } };
  }
  let gaps = findOpenings(rgba, lines, mask, segs, W, H, T, hollow);
  if (vivid) ({ segs, gaps } = keepBuilding(segs, gaps, W, H, T));

  // Crop to the building so margins and title blocks do not become part of the house.
  const xs = segs.flatMap(s => [s.x1 - s.t / 2, s.x2 + s.t / 2]), ys = segs.flatMap(s => [s.y1 - s.t / 2, s.y2 + s.t / 2]);
  const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
  const margin = Math.max(bw, bh) * 0.03;
  const cx = Math.max(0, Math.min(...xs) - margin), cy = Math.max(0, Math.min(...ys) - margin);
  const cw = Math.min(W, Math.max(...xs) + margin) - cx, ch = Math.min(H, Math.max(...ys) + margin) - cy;

  // Doors are close to 3 ft wide everywhere, which gives the drawing a scale.
  const doors = gaps.filter(g => g.kind === 'door').map(segLen);
  const swings = gaps.filter(g => g.swing).map(segLen);
  const door = median(swings.length >= 2 ? swings : doors);
  const guess = 36 / Math.max(bw, bh);
  let ft = guess, scaledFromDoors = false;
  if ((swings.length >= 2 || doors.length >= 3) && door) {
    const span = (2.9 / door) * Math.max(bw, bh);
    if (span >= 14 && span <= 94) { ft = 2.9 / door; scaledFromDoors = true; }
  }
  const half = (v: number) => clamp(Math.round(v * 2) / 2, 4, 100);
  const widthFt = half(cw * ft), lengthFt = half(ch * ft);

  const nx = (x: number) => clamp((x - cx) / cw, 0, 1), ny = (y: number) => clamp((y - cy) / ch, 0, 1);
  const norm = (s: Seg) => ({ x1: nx(s.x1), z1: ny(s.y1), x2: nx(s.x2), z2: ny(s.y2), thickness: clamp(s.t / Math.min(cw, ch), 0.004, 0.12) });
  const walls = segs.map(norm);
  const openings: FloorPlanOpening[] = gaps.map(g => ({ ...norm(g), kind: g.kind }));
  const rooms = detectRooms(walls, openings, widthFt, lengthFt);

  if (vivid) nameByFloor(rgba, rooms, cx, cy, cw, ch, W, widthFt * lengthFt);

  const inRooms = Math.min(1, rooms.reduce((sum, r) => sum + r.areaRatio, 0));
  const scraps = segs.filter(s => segLen(s) < T * 2.5).length, swung = Math.min(swings.length, 8) * 0.015;
  let sound = false, score = inRooms + Math.min(rooms.length, 10) * 0.03 + swung - scraps * 0.005;
  if (vivid) {
    // Furnished and landscaped plans: judge how well the rooms fill the house, not the picture with its garden and street.
    const house = Math.abs(polygonArea(houseOutline(walls, openings, widthFt, lengthFt)));
    // Walls take up a tenth or so of a real plan; much more means that furniture was read as walls.
    const wallShare = segs.reduce((sum, s) => sum + segLen(s) * s.t, 0) / (cw * ch);
    const slanted = segs.filter(s => Math.min(Math.abs(s.x2 - s.x1), Math.abs(s.y2 - s.y1)) > segLen(s) * 0.05).length;
    const clutter = Math.max(0, wallShare - 0.2) * 2 + Math.max(0, slanted - 3) * 0.02 + (scraps / segs.length) * 0.6 + Math.max(0, segs.length - 60) * 0.004;
    const quality = Math.min(1, inRooms / Math.max(house, inRooms, 0.05)) + Math.min(rooms.length, 8) * 0.02 + swung - clutter;
    const size = Math.sqrt((cw * ch) / (W * H)); // against readings that find only a corner of the house
    score = quality + size * 0.4;
    sound = quality >= 1 && rooms.length >= 4 && size > 0.45;
  }
  return {
    score, sound,
    plan: {
      walls, openings, rooms, widthFt, lengthFt, scaledFromDoors,
      threshold: inverted ? 255 - threshold : threshold,
      crop: { x: cx / W, y: cy / H, width: cw / W, height: ch / H }
    }
  };
}
