import { FloorPlanWall } from '../models/design-project.model';

export type RoomKind = 'living' | 'bedroom' | 'kitchen' | 'bath' | 'study' | 'hall';

export interface PlanPoint { x: number; z: number; }

/** All coordinates are fractions (0..1) of the plan width (x) and length (z). */
export interface RoomZone {
  id: number;
  label: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  areaRatio: number;
  kind: RoomKind;
  /** Real room outline; rooms that are not simple boxes need it. */
  outline?: PlanPoint[];
  /** Largest clear rectangle inside the room, used for labels and furniture. */
  clear?: { x: number; z: number; width: number; depth: number };
}

export interface FloorPlanOpening {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  kind: 'door' | 'window';
  thickness: number;
}

export const ROOM_LABELS: Record<RoomKind, string> = {
  living: 'Living Room',
  bedroom: 'Bedroom',
  kitchen: 'Kitchen & Dining',
  study: 'Study / Office',
  bath: 'Bathroom',
  hall: 'Hallway'
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export const wallThicknessFt = (thickness: number, widthFt: number, lengthFt: number) =>
  Math.max(0.32, thickness * Math.min(widthFt, lengthFt));

/** Cuts every wall, at any angle, wherever a door or window sits on it. */
export function splitWallsAtOpenings(
  walls: FloorPlanWall[],
  openings: FloorPlanOpening[],
  widthFt: number,
  lengthFt: number
): FloorPlanWall[] {
  const result: FloorPlanWall[] = [];
  for (const w of walls) {
    const ax = w.x1 * widthFt, az = w.z1 * lengthFt;
    const dx = w.x2 * widthFt - ax, dz = w.z2 * lengthFt - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.01) continue;
    const ux = dx / len, uz = dz / len;
    const reach = wallThicknessFt(w.thickness, widthFt, lengthFt) / 2 + 0.35;

    const cuts: [number, number][] = [];
    for (const op of openings) {
      const px = op.x1 * widthFt - ax, pz = op.z1 * lengthFt - az;
      const qx = op.x2 * widthFt - ax, qz = op.z2 * lengthFt - az;
      if (Math.abs(px * uz - pz * ux) > reach || Math.abs(qx * uz - qz * ux) > reach) continue;
      const s = px * ux + pz * uz, e = qx * ux + qz * uz;
      const from = Math.max(0, Math.min(s, e)), to = Math.min(len, Math.max(s, e));
      // A door hung across a wall (not along it) projects to almost nothing: leave that wall alone.
      if (Math.abs(e - s) < 0.7 * Math.hypot(qx - px, qz - pz) || to - from < 0.05) continue;
      cuts.push([from, to]);
    }
    if (!cuts.length) { result.push(w); continue; }

    cuts.sort((a, b) => a[0] - b[0]);
    const piece = (from: number, to: number) => {
      if (to - from < 0.15) return;
      result.push({
        x1: w.x1 + ((w.x2 - w.x1) * from) / len, z1: w.z1 + ((w.z2 - w.z1) * from) / len,
        x2: w.x1 + ((w.x2 - w.x1) * to) / len, z2: w.z1 + ((w.z2 - w.z1) * to) / len,
        thickness: w.thickness
      });
    };
    let cursor = 0;
    for (const [from, to] of cuts) {
      piece(cursor, from);
      cursor = Math.max(cursor, to);
    }
    piece(cursor, len);
  }
  return result;
}

interface Grid { cols: number; rows: number; res: number; solid: Uint8Array; }

function stampSegment(g: Grid, x1: number, z1: number, x2: number, z2: number, half: number) {
  const len = Math.hypot(x2 - x1, z2 - z1) || 1e-6;
  const ux = (x2 - x1) / len, uz = (z2 - z1) / len;
  const c0 = clamp(Math.floor((Math.min(x1, x2) - half) * g.res), 0, g.cols - 1);
  const c1 = clamp(Math.ceil((Math.max(x1, x2) + half) * g.res), 0, g.cols - 1);
  const r0 = clamp(Math.floor((Math.min(z1, z2) - half) * g.res), 0, g.rows - 1);
  const r1 = clamp(Math.ceil((Math.max(z1, z2) + half) * g.res), 0, g.rows - 1);
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const px = (c + 0.5) / g.res - x1, pz = (r + 0.5) / g.res - z1;
      const t = px * ux + pz * uz;
      if (t >= -0.05 && t <= len + 0.05 && Math.abs(px * uz - pz * ux) <= half) g.solid[r * g.cols + c] = 1;
    }
  }
}

/** Two wall ends that face each other across a wide opening still separate two rooms. */
function facingGaps(walls: FloorPlanWall[], w: number, l: number, maxGap: number) {
  const ends = walls.flatMap(wall => {
    const x1 = wall.x1 * w, z1 = wall.z1 * l, x2 = wall.x2 * w, z2 = wall.z2 * l;
    const len = Math.hypot(x2 - x1, z2 - z1);
    if (len < 0.8) return [];
    const ux = (x2 - x1) / len, uz = (z2 - z1) / len;
    return [{ x: x2, z: z2, ux, uz, wall }, { x: x1, z: z1, ux: -ux, uz: -uz, wall }];
  });
  const gaps: { x1: number; z1: number; x2: number; z2: number }[] = [];
  for (let i = 0; i < ends.length; i++) {
    for (let j = i + 1; j < ends.length; j++) {
      const a = ends[i], b = ends[j];
      if (a.wall === b.wall || a.ux * b.ux + a.uz * b.uz > -0.98) continue;
      const dx = b.x - a.x, dz = b.z - a.z;
      const along = dx * a.ux + dz * a.uz;
      if (along <= 0.05 || along > maxGap || Math.abs(dx * a.uz - dz * a.ux) > 0.6) continue;
      gaps.push({ x1: a.x, z1: a.z, x2: b.x, z2: b.z });
    }
  }
  return gaps;
}

/** Follows the edge of a labelled region and returns its outer loop in cell units. */
function traceOutline(label: Int16Array, cols: number, rows: number, id: number): PlanPoint[] {
  const is = (c: number, r: number) => c >= 0 && r >= 0 && c < cols && r < rows && label[r * cols + c] === id;
  const next = new Map<number, number[]>();
  const key = (c: number, r: number) => r * (cols + 1) + c;
  const add = (a: number, b: number) => { const list = next.get(a); if (list) list.push(b); else next.set(a, [b]); };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!is(c, r)) continue;
      if (!is(c, r - 1)) add(key(c, r), key(c + 1, r));
      if (!is(c + 1, r)) add(key(c + 1, r), key(c + 1, r + 1));
      if (!is(c, r + 1)) add(key(c + 1, r + 1), key(c, r + 1));
      if (!is(c - 1, r)) add(key(c, r + 1), key(c, r));
    }
  }
  let best: PlanPoint[] = [], bestArea = 0;
  while (next.size) {
    const start = next.keys().next().value as number;
    const loop: PlanPoint[] = [];
    let at = start;
    do {
      loop.push({ x: at % (cols + 1), z: Math.floor(at / (cols + 1)) });
      const outs = next.get(at)!;
      const to = outs.pop()!;
      if (!outs.length) next.delete(at);
      at = to;
    } while (at !== start && next.has(at));
    const area = Math.abs(polygonArea(loop));
    if (area > bestArea) { bestArea = area; best = loop; }
  }
  return simplifyLoop(best, 1.3);
}

export function polygonArea(pts: PlanPoint[]): number {
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    sum += a.x * b.z - b.x * a.z;
  }
  return sum / 2;
}

function simplifyLoop(loop: PlanPoint[], tolerance: number): PlanPoint[] {
  const pts = loop.filter((p, i) => {
    const a = loop[(i + loop.length - 1) % loop.length], b = loop[(i + 1) % loop.length];
    return (p.x - a.x) * (b.z - p.z) !== (p.z - a.z) * (b.x - p.x);
  });
  if (pts.length < 5) return pts;
  const reduce = (list: PlanPoint[]): PlanPoint[] => {
    const a = list[0], b = list[list.length - 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1e-6;
    let worst = 0, at = 0;
    for (let i = 1; i < list.length - 1; i++) {
      const d = Math.abs((list[i].x - a.x) * (b.z - a.z) - (list[i].z - a.z) * (b.x - a.x)) / len;
      if (d > worst) { worst = d; at = i; }
    }
    if (worst <= tolerance) return [a, b];
    return [...reduce(list.slice(0, at + 1)).slice(0, -1), ...reduce(list.slice(at))];
  };
  let far = 0, farAt = 0;
  pts.forEach((p, i) => {
    const d = Math.hypot(p.x - pts[0].x, p.z - pts[0].z);
    if (d > far) { far = d; farAt = i; }
  });
  const out = [...reduce(pts.slice(0, farAt + 1)).slice(0, -1), ...reduce([...pts.slice(farAt), pts[0]]).slice(0, -1)];
  return out.length >= 3 ? out : pts;
}

/** Largest axis-aligned rectangle made only of cells with this label. */
function largestRect(label: Int16Array, cols: number, id: number, box: { c0: number; c1: number; r0: number; r1: number }) {
  const heights = new Int32Array(cols + 1);
  let best = { c: box.c0, r: box.r0, w: 1, h: 1, area: 0 };
  for (let r = box.r0; r <= box.r1; r++) {
    const stack: number[] = [];
    for (let c = box.c0; c <= box.c1 + 1; c++) {
      const h = c <= box.c1 && label[r * cols + c] === id ? ++heights[c] : (heights[c] = 0);
      while (stack.length && heights[stack[stack.length - 1]] >= h) {
        const top = stack.pop()!;
        const left = stack.length ? stack[stack.length - 1] + 1 : box.c0;
        const area = heights[top] * (c - left);
        if (area > best.area) best = { c: left, r: r - heights[top] + 1, w: c - left, h: heights[top], area };
      }
      stack.push(c);
    }
  }
  return best;
}

/**
 * Finds the rooms enclosed by walls. Doors, windows and wide facing gaps are closed
 * first, so neighbouring rooms do not run into each other through a doorway.
 */
export function detectRooms(
  walls: FloorPlanWall[],
  openings: FloorPlanOpening[],
  widthFt: number,
  lengthFt: number,
  previous: RoomZone[] = []
): RoomZone[] {
  if (walls.length < 3) return [];
  const res = Math.min(5, 420 / Math.max(widthFt, lengthFt));
  const pad = Math.ceil(2 * res);
  const cols = Math.ceil(widthFt * res) + pad * 2, rows = Math.ceil(lengthFt * res) + pad * 2;
  const g: Grid = { cols, rows, res, solid: new Uint8Array(cols * rows) };
  const off = pad / res;
  const minHalf = 0.75 / res;
  const stamp = (x1: number, z1: number, x2: number, z2: number, half: number) =>
    stampSegment(g, x1 + off, z1 + off, x2 + off, z2 + off, Math.max(minHalf, half));

  for (const w of walls) {
    const x1 = w.x1 * widthFt, z1 = w.z1 * lengthFt, x2 = w.x2 * widthFt, z2 = w.z2 * lengthFt;
    const len = Math.hypot(x2 - x1, z2 - z1) || 1;
    const ex = ((x2 - x1) / len) * 0.4, ez = ((z2 - z1) / len) * 0.4; // closes hairline misses at corners
    stamp(x1 - ex, z1 - ez, x2 + ex, z2 + ez, wallThicknessFt(w.thickness, widthFt, lengthFt) / 2);
  }
  for (const o of openings) stamp(o.x1 * widthFt, o.z1 * lengthFt, o.x2 * widthFt, o.z2 * lengthFt, 0.25);
  for (const gap of facingGaps(walls, widthFt, lengthFt, Math.min(11, Math.max(widthFt, lengthFt) * 0.3))) {
    stamp(gap.x1, gap.z1, gap.x2, gap.z2, 0.2);
  }

  // Rooms are first found with the walls thickened, so breaks in the drawing that are too
  // narrow to walk through do not join two rooms (or a room and the garden).
  const label = new Int16Array(cols * rows);
  const queue = new Int32Array(cols * rows);
  const thick = g.solid.slice();
  const reach = Math.max(1, Math.round(0.7 * res));
  const around = (i: number, c = i % cols) => [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, i - cols, i + cols < label.length ? i + cols : -1];
  const beside = [-1, 1, -cols, cols, -cols - 1, -cols + 1, cols - 1, cols + 1];
  const inner = (i: number) => i >= cols && i < label.length - cols && i % cols !== 0 && i % cols !== cols - 1;
  for (let step = 0; step < reach; step++) {
    const before = thick.slice();
    for (let i = 0; i < thick.length; i++) if (before[i]) for (const d of beside) if (inner(i + d)) thick[i + d] = 1;
  }
  let nextId = 1;
  const flood = (start: number, id: number) => {
    let head = 0, tail = 0;
    queue[tail++] = start; label[start] = id;
    while (head < tail) {
      for (const n of around(queue[head++])) if (n >= 0 && !label[n] && !thick[n]) { label[n] = id; queue[tail++] = n; }
    }
  };
  // The outer edge of the grid is always outdoors, even where a wall runs right along it.
  for (let i = 0; i < label.length; i++) {
    const c = i % cols, r = (i - c) / cols;
    if (!label[i] && !g.solid[i] && (!c || !r || c === cols - 1 || r === rows - 1)) label[i] = -1;
  }
  for (let i = 0; i < label.length; i++) {
    if (label[i] || thick[i]) continue;
    flood(i, nextId);
    nextId++;
  }
  // A region that reaches the edge of the plan is outdoors.
  const outdoors = new Set<number>();
  for (let i = 0; i < label.length; i++) if (label[i] === -1) for (const n of around(i)) if (n >= 0 && label[n] > 0) outdoors.add(label[n]);
  for (let i = 0; i < label.length; i++) if (outdoors.has(label[i])) label[i] = -1;
  // Give the floor taken by the thickened walls back to the region next to it.
  for (let step = 0; step < reach + 1; step++) {
    const before = label.slice();
    for (let i = 0; i < label.length; i++) {
      if (before[i] || g.solid[i] || !inner(i)) continue;
      for (const d of beside) if (before[i + d]) { label[i] = before[i + d]; break; }
    }
  }
  const counts = new Int32Array(nextId);
  for (const v of label) if (v > 0) counts[v]++;
  const found: { id: number; count: number }[] = [];
  counts.forEach((count, id) => { if (count / (res * res) >= 12) found.push({ id, count }); });
  const kept = new Set(found.map(f => f.id));
  for (let i = 0; i < label.length; i++) if (label[i] > 0 && !kept.has(label[i])) label[i] = 0;

  const measured = found.map(f => {
    const box = { c0: cols, c1: 0, r0: rows, r1: 0 };
    for (let i = 0; i < label.length; i++) {
      if (label[i] !== f.id) continue;
      const c = i % cols, r = (i - c) / cols;
      if (c < box.c0) box.c0 = c; if (c > box.c1) box.c1 = c;
      if (r < box.r0) box.r0 = r; if (r > box.r1) box.r1 = r;
    }
    return { ...f, box, rect: largestRect(label, cols, f.id, box) };
  }).filter(f => Math.min(f.rect.w, f.rect.h) / res >= 2);

  // Let each floor run under its surrounding walls so no gap shows at the skirting.
  const grow = Math.max(1, Math.round(0.4 * res));
  for (let step = 0; step < grow; step++) {
    const before = label.slice();
    for (let i = cols; i < label.length - cols; i++) {
      if (before[i] || !g.solid[i]) continue;
      const d = beside.find(k => before[i + k] > 0);
      if (d) label[i] = before[i + d];
    }
  }

  const nx = (c: number) => clamp((c / res - off) / widthFt, 0, 1);
  const nz = (r: number) => clamp((r / res - off) / lengthFt, 0, 1);
  const rooms: RoomZone[] = measured.sort((a, b) => b.count - a.count).slice(0, 40).map((m, i) => ({
    id: i + 1,
    label: '',
    x: nx(m.box.c0), z: nz(m.box.r0),
    width: nx(m.box.c1 + 1) - nx(m.box.c0), depth: nz(m.box.r1 + 1) - nz(m.box.r0),
    areaRatio: m.count / (res * res) / (widthFt * lengthFt),
    kind: 'living' as RoomKind,
    outline: traceOutline(label, cols, rows, m.id).map(p => ({ x: nx(p.x), z: nz(p.z) })),
    clear: { x: nx(m.rect.c), z: nz(m.rect.r), width: m.rect.w / res / widthFt, depth: m.rect.h / res / lengthFt }
  }));
  nameRooms(rooms, widthFt, lengthFt, previous);
  return rooms;
}

/** Guesses each room's use from its size and shape, keeping names the user already has. */
function nameRooms(rooms: RoomZone[], widthFt: number, lengthFt: number, previous: RoomZone[]) {
  const unused = [...previous];
  const fresh: RoomZone[] = [];
  for (const room of rooms) {
    const c = room.clear!;
    const cx = c.x + c.width / 2, cz = c.z + c.depth / 2;
    const at = unused.findIndex(p => pointInRoom(p, cx, cz) && p.areaRatio < room.areaRatio * 1.7 && p.areaRatio > room.areaRatio * 0.55);
    if (at >= 0) {
      room.kind = unused[at].kind;
      room.label = unused[at].label;
      unused.splice(at, 1);
    } else fresh.push(room);
  }
  const has = (kind: RoomKind) => rooms.some(r => r.label && r.kind === kind);
  const name = (room: RoomZone, kind: RoomKind) => {
    const same = rooms.filter(r => r.label && r.kind === kind).length;
    room.kind = kind;
    room.label = ROOM_LABELS[kind] + (same ? ` ${same + 1}` : '');
  };
  const others: { room: RoomZone; area: number }[] = [];
  for (const room of fresh) { // largest first
    const area = room.areaRatio * widthFt * lengthFt;
    const cw = room.clear!.width * widthFt, cd = room.clear!.depth * lengthFt;
    const narrow = Math.min(cw, cd), long = Math.max(cw, cd);
    if (!has('living') && area > 70) name(room, 'living');
    else if (narrow < 5.6 && long / narrow > 2.3) name(room, 'hall');
    else if (area < 65) name(room, 'bath');
    else others.push({ room, area });
  }
  // A very large main room normally includes the kitchen; otherwise it is the smallest of the rest.
  const living = rooms.find(r => r.kind === 'living' && r.label);
  const open = !!living && living.areaRatio * widthFt * lengthFt > 330;
  const kitchen = !open && !has('kitchen') && others.length > 1 ? others[others.length - 1] : undefined;
  for (const o of others) name(o.room, o === kitchen ? 'kitchen' : o.area < 80 ? 'study' : 'bedroom');
}

export function pointInRoom(room: RoomZone, x: number, z: number): boolean {
  const pts = room.outline;
  if (!pts?.length) return x >= room.x && x <= room.x + room.width && z >= room.z && z <= room.z + room.depth;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** The part of a room that is free for a label or furniture. */
export const roomClearArea = (room: RoomZone) =>
  room.clear ?? { x: room.x, z: room.z, width: room.width, depth: room.depth };

export interface WallLine { x1: number; z1: number; x2: number; z2: number; half: number; }

/** Walls as feet centred on the origin (the 3D scene's space), with doorways left open. */
export function walkBarriers(walls: FloorPlanWall[], openings: FloorPlanOpening[], widthFt: number, lengthFt: number): WallLine[] {
  return splitWallsAtOpenings(walls, openings.filter(o => o.kind === 'door'), widthFt, lengthFt)
    .concat(openings.filter(o => o.kind === 'window'))
    .map(w => ({
      x1: (w.x1 - 0.5) * widthFt, z1: (w.z1 - 0.5) * lengthFt, x2: (w.x2 - 0.5) * widthFt, z2: (w.z2 - 0.5) * lengthFt,
      half: wallThicknessFt(w.thickness, widthFt, lengthFt) / 2
    }));
}

export function hitsWall(lines: WallLine[], x: number, z: number, radius: number): boolean {
  return lines.some(l => {
    const dx = l.x2 - l.x1, dz = l.z2 - l.z1;
    const t = clamp(((x - l.x1) * dx + (z - l.z1) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    return Math.hypot(x - l.x1 - t * dx, z - l.z1 - t * dz) < l.half + radius;
  });
}

/** Moves a walker, sliding along walls instead of passing through them. */
export function walkMove(lines: WallLine[], from: PlanPoint, dx: number, dz: number, radius = 0.45): PlanPoint {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.2));
  let { x, z } = from;
  const stuck = hitsWall(lines, x, z, radius); // e.g. a wall was just drawn here: let the walker out
  for (let i = 0; i < steps; i++) {
    if (stuck || !hitsWall(lines, x + dx / steps, z, radius)) x += dx / steps;
    if (stuck || !hitsWall(lines, x, z + dz / steps, radius)) z += dz / steps;
  }
  return { x, z };
}

/** A walkable route that visits each stop it can reach through the doors, nearest first. */
export function tourRoute(lines: WallLine[], stops: PlanPoint[], widthFt: number, lengthFt: number): PlanPoint[] {
  if (!stops.length) return [];
  const res = 2, cols = Math.ceil(widthFt * res), rows = Math.ceil(lengthFt * res);
  const px = (i: number) => ((i % cols) + 0.5) / res - widthFt / 2, pz = (i: number) => (Math.floor(i / cols) + 0.5) / res - lengthFt / 2;
  const blocked = new Uint8Array(cols * rows);
  for (let i = 0; i < blocked.length; i++) blocked[i] = hitsWall(lines, px(i), pz(i), 0.5) ? 1 : 0;
  const cell = (p: PlanPoint) => clamp(Math.floor((p.z + lengthFt / 2) * res), 0, rows - 1) * cols + clamp(Math.floor((p.x + widthFt / 2) * res), 0, cols - 1);

  let at = cell(stops[0]);
  const left = new Set(stops.slice(1).map(cell).filter(c => !blocked[c]));
  const route = [at];
  while (left.size) {
    const from = new Int32Array(blocked.length).fill(-1);
    const queue = [at];
    from[at] = at;
    let goal = -1;
    for (let q = 0; q < queue.length && goal < 0; q++) {
      const i = queue[q], c = i % cols;
      if (left.has(i)) { goal = i; break; }
      for (const n of [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, i - cols, i + cols]) {
        if (n >= 0 && n < blocked.length && !blocked[n] && from[n] < 0) { from[n] = i; queue.push(n); }
      }
    }
    if (goal < 0) break;
    const leg: number[] = [];
    for (let i = goal; i !== at; i = from[i]) leg.push(i);
    route.push(...leg.reverse());
    left.delete(goal);
    at = goal;
  }
  // Round off the grid steps so the camera glides.
  const pts = route.map(i => ({ x: px(i), z: pz(i) }));
  return pts.map((_, i) => {
    const near = pts.slice(Math.max(0, i - 2), i + 3);
    return { x: near.reduce((s, p) => s + p.x, 0) / near.length, z: near.reduce((s, p) => s + p.z, 0) / near.length };
  });
}
