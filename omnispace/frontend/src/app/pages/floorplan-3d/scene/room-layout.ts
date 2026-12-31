import { FloorPlanWall } from '../../../core/models/design-project.model';
import {
  doorSwing, FloorPlanOpening, hitsWall, largestRect, PlanPoint, pointInRoom, roomClearArea, RoomZone, splitWallsAtOpenings, toFeet, WallLine
} from '../../../core/utils/plan-geometry';

export type ModelKind =
  | 'sofa' | 'armchair' | 'coffee' | 'media' | 'rug' | 'lamp' | 'plant' | 'art' | 'bookcase' | 'sideboard'
  | 'bed' | 'nightstand' | 'wardrobe' | 'dresser' | 'desk'
  | 'kitchen' | 'fridge' | 'dining'
  | 'bath' | 'vanity' | 'toilet';

/** One piece of furniture, in feet around the middle of the plan. Its front faces +z before turning. */
export interface PlacedModel {
  kind: ModelKind;
  x: number;
  z: number;
  /** Turn around the vertical axis, in radians. */
  turn: number;
  w: number;
  d: number;
  room: RoomZone;
  /** People walk around solid pieces and over the rest. */
  solid: boolean;
  /** Parts of a kitchen run (from its left end) that have a window behind them. */
  windows?: [number, number][];
}

interface Rect { x0: number; z0: number; x1: number; z1: number; }
type Backing = 'wall' | 'window' | 'open';

interface Side {
  turn: number;
  /** True when the side runs along x. */
  flat: boolean;
  from: number;
  length: number;
  backing: Backing[];
}

interface Spot { x: number; z: number; turn: number; rect: Rect; side: Side; at: number; }

const STEP = 0.25;
const WALKER = 0.55;

const rectOf = (x: number, z: number, w: number, d: number, turn: number): Rect => {
  const across = Math.abs(Math.sin(turn)) > 0.7;
  const hx = (across ? d : w) / 2, hz = (across ? w : d) / 2;
  return { x0: x - hx, z0: z - hz, x1: x + hx, z1: z + hz };
};
const overlap = (a: Rect, b: Rect, gap = 0) => a.x0 < b.x1 + gap && a.x1 > b.x0 - gap && a.z0 < b.z1 + gap && a.z1 > b.z0 - gap;

class RoomPlanner {
  readonly rect: Rect;
  readonly w: number;
  readonly d: number;
  readonly items: PlacedModel[] = [];
  readonly sides: Side[];
  private keepClear: Rect[] = [];
  private entries: PlanPoint[] = [];
  private taken: Rect[] = [];

  /** Plans the clear part of a room, or another `area` of it. */
  constructor(readonly room: RoomZone, solid: WallLine[], windows: WallLine[], doors: { line: WallLine; nx: number; nz: number }[], widthFt: number, lengthFt: number, area = roomClearArea(room)) {
    const c = area;
    const r: Rect = { x0: (c.x - 0.5) * widthFt, z0: (c.z - 0.5) * lengthFt, x1: (c.x + c.width - 0.5) * widthFt, z1: (c.z + c.depth - 0.5) * lengthFt };
    this.rect = r;

    // Pull each side in to the face of the wall that stands on it
    const flat = (l: WallLine) => Math.abs(l.z2 - l.z1) < Math.abs(l.x2 - l.x1) * 0.12, upright = (l: WallLine) => Math.abs(l.x2 - l.x1) < Math.abs(l.z2 - l.z1) * 0.12;
    const shares = (a1: number, a2: number, b1: number, b2: number) => Math.min(Math.max(a1, a2), b2) - Math.max(Math.min(a1, a2), b1) > Math.min(1.5, (b2 - b1) * 0.3);
    const before = { ...r };
    for (const l of [...solid, ...windows]) {
      const z = (l.z1 + l.z2) / 2, x = (l.x1 + l.x2) / 2, reach = l.half + 0.7;
      if (flat(l) && shares(l.x1, l.x2, before.x0, before.x1)) {
        if (Math.abs(z - before.z0) < reach) r.z0 = Math.max(r.z0, z + l.half);
        if (Math.abs(z - before.z1) < reach) r.z1 = Math.min(r.z1, z - l.half);
      } else if (upright(l) && shares(l.z1, l.z2, before.z0, before.z1)) {
        if (Math.abs(x - before.x0) < reach) r.x0 = Math.max(r.x0, x + l.half);
        if (Math.abs(x - before.x1) < reach) r.x1 = Math.min(r.x1, x - l.half);
      }
    }
    this.w = r.x1 - r.x0;
    this.d = r.z1 - r.z0;

    const scan = (isFlat: boolean, at: number, turn: number): Side => {
      const from = isFlat ? r.x0 : r.z0, length = isFlat ? this.w : this.d;
      const covers = (l: WallLine, p: number) => {
        if (!(isFlat ? flat(l) : upright(l))) return false;
        const across = isFlat ? (l.z1 + l.z2) / 2 : (l.x1 + l.x2) / 2;
        const lo = isFlat ? Math.min(l.x1, l.x2) : Math.min(l.z1, l.z2), hi = isFlat ? Math.max(l.x1, l.x2) : Math.max(l.z1, l.z2);
        return Math.abs(across - at) < l.half + 0.9 && p > lo - 0.3 && p < hi + 0.3;
      };
      const backing = Array.from({ length: Math.max(1, Math.floor(length / STEP)) }, (_, i): Backing => {
        const p = from + (i + 0.5) * STEP;
        return windows.some(l => covers(l, p)) ? 'window' : solid.some(l => covers(l, p)) ? 'wall' : 'open';
      });
      return { turn, flat: isFlat, from, length, backing };
    };
    this.sides = [scan(true, r.z0, 0), scan(true, r.z1, Math.PI), scan(false, r.x0, Math.PI / 2), scan(false, r.x1, -Math.PI / 2)];

    for (const { line: l, nx, nz } of doors) {
      const x = (l.x1 + l.x2) / 2, z = (l.z1 + l.z2) / 2, width = Math.hypot(l.x2 - l.x1, l.z2 - l.z1);
      for (const [sx, sz, deep] of [[nx, nz, Math.min(width, 3.4) + 0.12], [-nx, -nz, 2]]) {
        const ix = x + sx * (l.half + 0.9), iz = z + sz * (l.half + 0.9);
        if (ix < r.x0 - 0.3 || ix > r.x1 + 0.3 || iz < r.z0 - 0.3 || iz > r.z1 + 0.3) continue;
        const reach = l.half + deep, cx = x + (sx * reach) / 2, cz = z + (sz * reach) / 2;
        const hx = (Math.abs(sx) * reach + Math.abs(sz) * (width - 0.2)) / 2, hz = (Math.abs(sz) * reach + Math.abs(sx) * (width - 0.2)) / 2;
        this.keepClear.push({ x0: cx - hx, x1: cx + hx, z0: cz - hz, z1: cz + hz });
        this.entries.push({ x: ix, z: iz });
      }
    }
    // Wide openings without a door are walked through as well
    for (const s of this.sides) {
      let run = 0;
      for (let i = 0; i <= s.backing.length; i++) {
        if (s.backing[i] === 'open') { run++; continue; }
        if (run * STEP >= 2.5 && !this.doorOn(s, i - run / 2)) {
          // An open-plan side only needs a way past at each end; furniture may stand in between
          const wide = run * STEP >= 9;
          for (const along of wide ? [(i - run) * STEP + 1.3, i * STEP - 1.3] : [(i - run / 2) * STEP]) {
            const p = this.point(s, along, 0.8);
            this.entries.push(p);
            this.keepClear.push(rectOf(p.x, p.z, wide ? 2.2 : Math.min(run * STEP, 5), 2.4, s.turn));
          }
        }
        run = 0;
      }
    }
  }

  private doorOn(s: Side, index: number) {
    const p = this.point(s, index * STEP, 0.8);
    return this.entries.some(e => Math.hypot(e.x - p.x, e.z - p.z) < 2);
  }

  /** The point `along` a side and `out` from it into the room. */
  private point(s: Side, along: number, out: number): PlanPoint {
    const nx = Math.sin(s.turn), nz = Math.cos(s.turn);
    if (s.flat) return { x: s.from + along, z: (nz > 0 ? this.rect.z0 : this.rect.z1) + nz * out };
    return { x: (nx > 0 ? this.rect.x0 : this.rect.x1) + nx * out, z: s.from + along };
  }

  /** Every place along the walls where a piece of this size can stand with its back to the wall. */
  spots(w: number, d: number, tall: boolean, gap = 0.08): Spot[] {
    const found: Spot[] = [];
    for (const side of this.sides) {
      const room = side.length - w;
      if (room < 0 || (side.flat ? this.d : this.w) < d + 1.2) continue;
      const stops = new Set([0.05, room / 2, room - 0.05]);
      for (let a = 0.25; a < room; a += 0.25) stops.add(a);
      for (const t of this.taken) for (const space of [0.11, 0.31]) { // right beside what already stands here
        for (const a of side.flat ? [t.x1 + space, t.x0 - space - w] : [t.z1 + space, t.z0 - space - w]) if (a - side.from > 0 && a - side.from < room) stops.add(a - side.from);
      }
      for (const start of stops) {
        const from = Math.max(0, Math.floor(start / STEP)), to = Math.min(side.backing.length, Math.ceil((start + w) / STEP));
        const behind = side.backing.slice(from, to);
        if (behind.some(b => b === 'open' || (tall && b === 'window'))) continue;
        const p = this.point(side, start + w / 2, d / 2 + gap);
        found.push({ ...p, turn: side.turn, rect: rectOf(p.x, p.z, w, d, side.turn), side, at: start + w / 2 });
      }
    }
    return found;
  }

  fits(rect: Rect, gap = 0): boolean {
    const r = this.rect;
    if (rect.x0 < r.x0 - 0.02 || rect.x1 > r.x1 + 0.02 || rect.z0 < r.z0 - 0.02 || rect.z1 > r.z1 + 0.02) return false;
    return !this.keepClear.some(k => overlap(rect, k)) && !this.taken.some(t => overlap(rect, t, gap));
  }

  /** True when every door still leads to every other door, and most of the free floor can be reached. */
  walkable(extra: Rect[]): boolean {
    if (!this.entries.length) return true;
    const cell = 0.5, cols = Math.max(1, Math.floor(this.w / cell)), rows = Math.max(1, Math.floor(this.d / cell));
    const blocks = [...this.taken, ...extra];
    const state = new Uint8Array(cols * rows); // 1 = blocked, 2 = reached
    let free = 0;
    for (let i = 0; i < state.length; i++) {
      const x = this.rect.x0 + ((i % cols) + 0.5) * cell, z = this.rect.z0 + (Math.floor(i / cols) + 0.5) * cell;
      if (blocks.some(b => x > b.x0 - WALKER && x < b.x1 + WALKER && z > b.z0 - WALKER && z < b.z1 + WALKER)) state[i] = 1; else free++;
    }
    const index = (p: PlanPoint) => Math.min(rows - 1, Math.max(0, Math.floor((p.z - this.rect.z0) / cell))) * cols + Math.min(cols - 1, Math.max(0, Math.floor((p.x - this.rect.x0) / cell)));
    const starts = this.entries.map(index);
    if (starts.some(s => state[s] === 1)) return false;
    const queue = [starts[0]];
    state[starts[0]] = 2;
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q], c = i % cols;
      for (const n of [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, i - cols, i + cols]) {
        if (n >= 0 && n < state.length && !state[n]) { state[n] = 2; queue.push(n); }
      }
    }
    return starts.every(s => state[s] === 2) && queue.length >= free * 0.6;
  }

  put(kind: ModelKind, x: number, z: number, turn: number, w: number, d: number, solid = true, extra: Partial<PlacedModel> = {}): PlacedModel {
    const item: PlacedModel = { kind, x, z, turn, w, d, room: this.room, solid, ...extra };
    this.items.push(item);
    if (solid) this.taken.push(rectOf(x, z, w, d, turn));
    return item;
  }

  /** Puts a piece at its best free place along the walls. */
  against(kind: ModelKind, w: number, d: number, tall: boolean, score: (s: Spot) => number, gap = 0.3): (PlacedModel & { spot: Spot }) | undefined {
    const ranked = this.spots(w, d, tall).filter(s => this.fits(s.rect, gap)).map(s => ({ s, value: score(s) })).sort((a, b) => b.value - a.value);
    const best = ranked.find(({ s }) => this.walkable([s.rect]))?.s;
    return best && Object.assign(this.put(kind, best.x, best.z, best.turn, w, d), { spot: best });
  }

  centred(s: Spot) { return -Math.abs(s.at - s.side.length / 2) / s.side.length; }
  /** 0 in the middle of a wall, 1 in a corner. */
  cornered(s: Spot) { return -this.centred(s) * 2; }
  byWindow(s: Spot, w: number) {
    return s.side.backing.slice(Math.max(0, Math.floor((s.at - w / 2) / STEP)), Math.ceil((s.at + w / 2) / STEP)).filter(b => b === 'window').length * STEP / w;
  }
  fromDoor(s: Spot) { return Math.min(9, ...this.entries.map(e => Math.hypot(e.x - s.x, e.z - s.z))); }

  plant() {
    this.against('plant', 1.7, 1.7, false, s => this.cornered(s) * 3 + this.fromDoor(s) * 0.2 + this.byWindow(s, 1.7));
  }

  art(w: number, near: Spot) {
    const p = this.point(near.side, near.at, 0.06);
    const from = Math.floor((near.at - w / 2) / STEP), to = Math.ceil((near.at + w / 2) / STEP);
    if (from >= 0 && near.side.backing.slice(from, to).every(b => b === 'wall')) this.put('art', p.x, p.z, near.turn, w, 0.1, false);
  }
}

function living(p: RoomPlanner) {
  interface Pair { tv: Spot; sofa: { x: number; z: number; turn: number; rect: Rect; w: number; wall: boolean }; value: number; distance: number; media: number; }
  const pairs: Pair[] = [];
  const longest = Math.max(p.w, p.d);
  for (const media of [6.4, 5]) {
    for (const tv of p.spots(media, 1.4, false)) { // on its stand it may also stand under a window
      if (!p.fits(tv.rect)) continue;
      const nx = Math.sin(tv.turn), nz = Math.cos(tv.turn), depth = tv.side.flat ? p.d : p.w;
      for (const w of [7.4, 6.2, 5.2]) {
        if (w > longest * 0.62) continue;
        const most = depth - 1.4 - 3.1 - 0.2;
        for (const distance of most > 11 ? [8.5] : [most, Math.min(most, 7.5)]) {
          if (distance < 4.4) continue;
          const out = 0.7 + distance + 1.55, x = tv.x + nx * out, z = tv.z + nz * out, turn = tv.turn + Math.PI;
          const rect = rectOf(x, z, w, 3.1, turn);
          if (!p.fits(rect, 0.2)) continue;
          const wall = distance === most;
          pairs.push({ tv, media, distance, sofa: { x, z, turn, rect, w, wall }, value: w * 0.5 + media * 0.2 + p.centred(tv) * 4 + (wall ? 1.4 : 0) - Math.abs(distance - 7.5) * 0.25 - p.byWindow(tv, media) * 2.5 });
        }
      }
    }
  }
  pairs.sort((a, b) => b.value - a.value);
  const best = pairs.slice(0, 120).find(c => p.walkable([c.tv.rect, c.sofa.rect]));
  if (best) {
    const { tv, sofa, distance } = best, nx = Math.sin(tv.turn), nz = Math.cos(tv.turn);
    p.put('media', tv.x, tv.z, tv.turn, best.media, 1.4);
    p.put('sofa', sofa.x, sofa.z, sofa.turn, sofa.w, 3.1);
    const cx = sofa.x - nx * 3.4, cz = sofa.z - nz * 3.4;
    const table = rectOf(cx, cz, 3.6, 1.9, sofa.turn);
    if (distance > 5 && p.fits(table, 0.3) && p.walkable([table])) p.put('coffee', cx, cz, sofa.turn, 3.6, 1.9);
    const rd = Math.min(8, distance + 0.8), rw = Math.min(sofa.w + 2.6, (tv.side.flat ? p.w : p.d) - 1.6);
    p.put('rug', sofa.x - nx * (rd / 2 + 0.4), sofa.z - nz * (rd / 2 + 0.4), sofa.turn, rw, rd, false);
    // An armchair beside the coffee table, turned towards it
    for (const s of [1, -1]) {
      const off = sofa.w / 2 + 0.6, ax = cx + nz * off * s, az = cz - nx * off * s, face = Math.atan2(-nz * s, nx * s);
      const rect = rectOf(ax, az, 2.9, 2.9, 0);
      if (p.fits(rect, 0.2) && p.walkable([rect])) { p.put('armchair', ax, az, face, 2.9, 2.9); break; }
    }
    for (const s of [1, -1]) {
      const off = sofa.w / 2 + 0.95, lx = sofa.x + nz * off * s, lz = sofa.z - nx * off * s, rect = rectOf(lx, lz, 1.4, 1.4, 0);
      if (p.fits(rect) && p.walkable([rect])) { p.put('lamp', lx, lz, 0, 1.4, 1.4); break; }
    }
    if (sofa.wall) {
      const side = p.sides.find(s => Math.cos(s.turn - sofa.turn) > 0.9);
      if (side) p.art(4.4, { ...tv, side, turn: side.turn, at: side.flat ? sofa.x - side.from : sofa.z - side.from });
    }
  } else {
    const sofa = p.against('sofa', Math.min(6.2, longest * 0.55), 3.1, false, s => p.centred(s) * 4 - p.byWindow(s, 6));
    if (sofa) p.art(3.6, sofa.spot);
  }
  if (p.w * p.d > 150) p.against('sideboard', 4.6, 1.5, true, s => p.centred(s) * 2 + p.fromDoor(s) * 0.1);
  p.plant();
}

function bedroom(p: RoomPlanner) {
  for (const [w, d] of [[5.4, 6.9], [4.6, 6.6], [3.4, 6.5]]) {
    const bed = p.against('bed', w, d, false, s => p.centred(s) * 5 - p.byWindow(s, w) * 2.2 + p.fromDoor(s) * 0.25 - Math.max(0, d + 2.4 - (s.side.flat ? p.d : p.w)) * 1.5);
    if (!bed) continue;
    const s = bed.spot, tx = Math.cos(s.turn), tz = -Math.sin(s.turn), nx = Math.sin(s.turn), nz = Math.cos(s.turn);
    // The wardrobe chooses first: a small room has few places for it
    for (const wide of [7, 6, 5, 4, 3]) {
      if (p.against('wardrobe', wide, 2, true, q => p.cornered(q) * 2 + p.fromDoor(q) * 0.05 + Math.min(9, Math.hypot(q.x - bed.x, q.z - bed.z)) * 0.25, 0.4)) break;
    }
    for (const k of [1, -1]) {
      const off = w / 2 + 0.95, back = d / 2 - 0.75, x = bed.x + tx * off * k - nx * back, z = bed.z + tz * off * k - nz * back;
      const rect = rectOf(x, z, 1.6, 1.4, s.turn);
      if (p.fits(rect) && p.walkable([rect])) p.put('nightstand', x, z, s.turn, 1.6, 1.4);
    }
    const across = s.side.flat ? p.w : p.d;
    p.put('rug', bed.x + nx * 1.1, bed.z + nz * 1.1, s.turn, Math.min(w + 3.6, across - 1), d * 0.72, false);
    p.art(Math.min(3.8, w - 0.6), s);
    break;
  }
  if (p.w * p.d > 130) p.against('dresser', 3.8, 1.6, true, s => p.centred(s) * 2);
  p.plant();
}

/** The worktop with its fridge. */
function cooking(p: RoomPlanner): boolean {
  const longest = Math.min(13, Math.max(p.w, p.d) - 0.1);
  for (let w = Math.floor(longest); w >= 4; w--) {
    const run = p.against('kitchen', w, 2.1, false, s => p.cornered(s) * 0.4 + p.byWindow(s, w) * 0.8 + p.fromDoor(s) * 0.1);
    if (!run) continue;
    const { side, at, turn } = run.spot, spans: [number, number][] = [];
    // Seen from the front, a run starts at its left end; on two of the four walls that is the far end of the scan
    const mirrored = Math.cos(turn) < -0.5 || Math.sin(turn) > 0.5;
    side.backing.forEach((b, i) => {
      if (b !== 'window') return;
      const o = i * STEP - (at - w / 2), a = mirrored ? w - o - STEP : o;
      if (a > -STEP && a < w) spans.push([a, a + STEP]);
    });
    run.windows = spans;
    p.against('fridge', 3, 2.4, true, s => -Math.hypot(s.x - run.x, s.z - run.z) + (s.turn === turn ? 3 : 0), 0.02);
    return true;
  }
  return false;
}

/** A dining table in the middle of the free floor. */
function dining(p: RoomPlanner): boolean {
  const table = (w: number, d: number) => {
    let best: { x: number; z: number; turn: number; rect: Rect; value: number } | undefined;
    for (const turn of [0, Math.PI / 2]) {
      for (let x = p.rect.x0 + 2; x < p.rect.x1 - 1.9; x += 0.5) {
        for (let z = p.rect.z0 + 2; z < p.rect.z1 - 1.9; z += 0.5) {
          const rect = rectOf(x, z, w, d, turn);
          if (!p.fits(rect, 1.6)) continue;
          const edges = [rect.x0 - p.rect.x0, p.rect.x1 - rect.x1, rect.z0 - p.rect.z0, p.rect.z1 - rect.z1];
          const value = Math.min(...edges, 4) - (Math.abs(edges[0] - edges[1]) + Math.abs(edges[2] - edges[3])) * 0.08;
          if ((!best || value > best.value) && p.walkable([rect])) best = { x, z, turn, rect, value };
        }
      }
    }
    if (best) p.put('dining', best.x, best.z, best.turn, w, d);
    return !!best;
  };
  return p.w * p.d > 90 && [[6, 6.4], [4.4, 6], [3, 5.6]].some(([w, d]) => table(w, d));
}

function kitchen(p: RoomPlanner) {
  cooking(p);
  dining(p);
  p.plant();
}

/** The parts of a room that its furniture leaves free, largest first, as fractions of the plan. */
function freeAreas(room: RoomZone, items: PlacedModel[], solid: WallLine[], widthFt: number, lengthFt: number) {
  const cell = 0.5, cols = Math.ceil((room.width * widthFt) / cell), rows = Math.ceil((room.depth * lengthFt) / cell);
  const label = new Int16Array(cols * rows), found: { x: number; z: number; width: number; depth: number }[] = [];
  const used = items.filter(i => i.kind !== 'art').map(i => rectOf(i.x + widthFt / 2, i.z + lengthFt / 2, i.w, i.d, i.turn));
  for (let i = 0; i < label.length; i++) {
    const x = room.x * widthFt + ((i % cols) + 0.5) * cell, z = room.z * lengthFt + (Math.floor(i / cols) + 0.5) * cell;
    if (pointInRoom(room, x / widthFt, z / lengthFt) && !used.some(u => x > u.x0 - 1.6 && x < u.x1 + 1.6 && z > u.z0 - 1.6 && z < u.z1 + 1.6)
      && !hitsWall(solid, x - widthFt / 2, z - lengthFt / 2, 0)) label[i] = 1;
  }
  while (found.length < 4) {
    const r = largestRect(label, cols, 1, { c0: 0, c1: cols - 1, r0: 0, r1: rows - 1 });
    if (Math.min(r.w, r.h) * cell < 7) break;
    for (let y = r.r; y < r.r + r.h; y++) label.fill(0, y * cols + r.c, y * cols + r.c + r.w);
    found.push({ x: room.x + (r.c * cell) / widthFt, z: room.z + (r.r * cell) / lengthFt, width: (r.w * cell) / widthFt, depth: (r.h * cell) / lengthFt });
  }
  return found;
}

function study(p: RoomPlanner) {
  for (const [w, d] of [[5, 4.6], [4.2, 4.6], [4.2, 3.4], [3.4, 3.4], [3.4, 2.9]]) { // the shallow ones have the chair pushed in
    const desk = p.against('desk', w, d, false, s => p.byWindow(s, w) * 1.5 + p.centred(s) + p.fromDoor(s) * 0.2);
    if (desk) { if (!p.byWindow(desk.spot, w)) p.art(2.6, desk.spot); break; }
  }
  for (const w of [5, 3.4, 2.4]) if (p.against('bookcase', w, 1.1, true, s => p.cornered(s))) break;
  if (p.w * p.d > 110) p.against('armchair', 2.9, 2.9, false, s => p.cornered(s) * 2);
  p.plant();
}

function bath(p: RoomPlanner) {
  const roomy = p.w * p.d > 42;
  for (const [w, d] of roomy ? [[5.4, 2.6], [4.8, 2.4], [3, 3]] : [[4.8, 2.4], [3, 3], [2.6, 2.6]]) {
    if (p.against('bath', w, d, false, s => p.cornered(s) * 2 + p.fromDoor(s) * 0.5, 0.1)) break;
  }
  p.against('toilet', 1.5, 2.25, false, s => p.cornered(s) * 2 + p.fromDoor(s) * 0.15 + s.side.length * 0.25, 0.1); // the longer wall leaves room for a basin
  for (const w of [4.4, 3.2, 2.2, 1.8]) if (p.against('vanity', w, 1.6, true, s => p.centred(s) + p.fromDoor(s) * 0.05, 0.1)) break;
}

function hall(p: RoomPlanner) {
  const along = p.w >= p.d, long = Math.max(p.w, p.d), narrow = Math.min(p.w, p.d);
  p.put('rug', (p.rect.x0 + p.rect.x1) / 2, (p.rect.z0 + p.rect.z1) / 2, along ? 0 : Math.PI / 2, long * 0.72, Math.min(3, narrow * 0.55), false);
  if (narrow > 4.6) p.against('sideboard', 3.6, 1.2, true, s => p.centred(s));
}

const PLANS: Record<RoomZone['kind'], (p: RoomPlanner) => void> = { living, bedroom, kitchen, study, bath, hall };

/** Furnishes every room: pieces stand against walls, face the right way and leave doors and paths free. */
export function furnishRooms(walls: FloorPlanWall[], openings: FloorPlanOpening[], rooms: RoomZone[], widthFt: number, lengthFt: number): PlacedModel[] {
  const all = walls.map(w => toFeet(w, widthFt, lengthFt));
  const solid = splitWallsAtOpenings(walls, openings, widthFt, lengthFt).map(w => toFeet(w, widthFt, lengthFt));
  const windows = openings.filter(o => o.kind === 'window').map(o => toFeet(o, widthFt, lengthFt));
  const doors = openings.filter(o => o.kind === 'door').map(o => {
    const { nx, nz } = doorSwing(o, all, rooms, widthFt, lengthFt);
    return { line: toFeet(o, widthFt, lengthFt), nx, nz };
  });
  return rooms.flatMap(room => {
    const planner = new RoomPlanner(room, solid, windows, doors, widthFt, lengthFt);
    if (Math.min(planner.w, planner.d) >= 3) PLANS[room.kind](planner);
    // A large living room in a house without a kitchen is an open plan: it gets the kitchen and the dining table too
    if (room.kind !== 'living' || room.areaRatio * widthFt * lengthFt < 330 || rooms.some(r => r.kind === 'kitchen')) return planner.items;
    const parts = freeAreas(room, planner.items, solid, widthFt, lengthFt).map(area => {
      const plan = () => new RoomPlanner(room, solid, windows, doors, widthFt, lengthFt, area), trial = plan();
      cooking(trial);
      const run = trial.items.find(i => i.kind === 'kitchen'), fridge = trial.items.find(i => i.kind === 'fridge');
      // The best kitchen has a long worktop with the fridge close by
      return { p: plan(), value: run ? run.w - (fridge ? Math.max(0, Math.hypot(fridge.x - run.x, fridge.z - run.z) - run.w / 2 - 2) : 3) : -Infinity };
    }).sort((a, b) => b.value - a.value).map(c => c.p);
    if (parts.length && cooking(parts[0])) [...parts.slice(1), parts[0]].some(dining);
    return [planner, ...parts].flatMap(p => p.items);
  });
}

/** Furniture as walls for the walkthrough, so visitors go around it. */
export function furnitureBarriers(items: { x: number; z: number; turn: number; w: number; d: number }[]): WallLine[] {
  return items.map(i => {
    const long = Math.max(i.w, i.d), half = Math.min(i.w, i.d) / 2, reach = Math.max(0, long / 2 - half);
    const a = i.w >= i.d ? i.turn : i.turn + Math.PI / 2, dx = Math.cos(a) * reach, dz = -Math.sin(a) * reach;
    return { x1: i.x - dx, z1: i.z - dz, x2: i.x + dx, z2: i.z + dz, half };
  });
}
