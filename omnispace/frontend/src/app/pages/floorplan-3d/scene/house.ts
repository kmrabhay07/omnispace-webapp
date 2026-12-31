import * as THREE from 'three';
import { FloorPlanWall } from '../../../core/models/design-project.model';
import {
  doorSwing, FloorPlanOpening, hitsWall, houseOutline, joinWallEnds, PlanPoint, roomAt, roomClearArea, RoomZone, splitWallsAtOpenings, toFeet, WallLine
} from '../../../core/utils/plan-geometry';
import { Batch } from './batch';
import { MaterialLibrary, SurfaceName } from './materials';

export interface HouseStyle {
  /** Outside walls, window frames and the cut edge on top of the walls. */
  facade: number;
  frame: number;
  cut: number;
  door: number;
  frontDoor: number;
  skirting: number;
  curtain: number;
  bathTile: number;
  floors: Record<RoomZone['kind'], { surface: SurfaceName; color: number }>;
}

export interface HousePlan {
  walls: FloorPlanWall[];
  openings: FloorPlanOpening[];
  rooms: RoomZone[];
  widthFt: number;
  lengthFt: number;
}

export interface HouseDoor {
  x: number;
  z: number;
  /** Set for doors that lead outside: the direction out of the house. */
  outward?: PlanPoint;
  width: number;
  leaves: { pivot: THREE.Object3D; closed: number; swing: number }[];
  open: number;
}

export interface House {
  group: THREE.Group;
  doors: HouseDoor[];
  /** Outline of the house in feet around the origin. */
  outline: PlanPoint[];
  /** Direction in which most of the main room's glass looks out; the sun shines in from there. */
  sunny: PlanPoint;
  /** Where ceiling lights hang, largest room first. */
  lights: { x: number; y: number; z: number; reach: number; room: RoomZone }[];
}

export interface HouseOptions {
  /** Walls are cut off at this height. */
  height: number;
  /** Adds ceilings and a roof, for walking inside. */
  roofed: boolean;
  showOpenings: boolean;
  curtains: boolean;
  night: boolean;
  wallColor: string;
}

const SILL = 2.7, WINDOW_HEAD = 6.9, DOOR_HEAD = 6.8;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

const shapeOf = (points: PlanPoint[]) => new THREE.Shape(points.map(p => new THREE.Vector2(p.x, -p.z)));

/** A flat floor or ceiling with its texture laid out in feet. */
function slab(points: PlanPoint[], down = false): THREE.BufferGeometry {
  const geo = new THREE.ShapeGeometry(shapeOf(points));
  geo.rotateX(-Math.PI / 2);
  if (down) geo.scale(1, -1, 1);
  if (down && geo.index) {
    const i = geo.index;
    for (let k = 0; k < i.count; k += 3) { const a = i.getX(k); i.setX(k, i.getX(k + 1)); i.setX(k + 1, a); }
    geo.computeVertexNormals();
  }
  return geo;
}

export const roomOutlineFeet = (room: RoomZone, w: number, l: number): PlanPoint[] => (room.outline ?? [
  { x: room.x, z: room.z }, { x: room.x + room.width, z: room.z },
  { x: room.x + room.width, z: room.z + room.depth }, { x: room.x, z: room.z + room.depth }
]).map(p => ({ x: (p.x - 0.5) * w, z: (p.z - 0.5) * l }));

export function buildHouse(plan: HousePlan, style: HouseStyle, lib: MaterialLibrary, o: HouseOptions): House {
  const { widthFt: w, lengthFt: l, rooms } = plan, h = o.height;
  const openings = o.showOpenings ? plan.openings : [];
  const lines = plan.walls.map(x => toFeet(x, w, l));
  const group = new THREE.Group(), b = new Batch(), panes = new Batch();
  const outline = houseOutline(plan.walls, plan.openings, w, l, plan.rooms).map(p => ({ x: (p.x - 0.5) * w, z: (p.z - 0.5) * l }));

  const paint = lib.surface('plaster', o.wallColor), tiled = lib.surface('wallTiles', style.bathTile), facade = lib.surface('stucco', style.facade);
  const cut = lib.plain(style.cut, { roughness: 0.8 }), white = lib.plain(style.skirting, { roughness: 0.42 }), frame = lib.plain(style.frame, { roughness: 0.38, metalness: 0.2 });
  const roomFor = (x: number, z: number) => roomAt(rooms, x / w + 0.5, z / l + 0.5);
  const indoors = (x: number, z: number) => {
    let inside = false;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const p = outline[i], q = outline[j];
      if (p.z > z !== q.z > z && x < ((q.x - p.x) * (z - p.z)) / (q.z - p.z) + p.x) inside = !inside;
    }
    return inside;
  };
  type Finish = RoomZone | 'inside' | 'outside';
  const finishAt = (x: number, z: number): Finish => roomFor(x, z) ?? (indoors(x, z) ? 'inside' : 'outside');
  const wallMaterial = (f: Finish) => (f === 'outside' ? facade : f !== 'inside' && f.kind === 'bath' ? tiled : paint);

  /** One stretch of wall between two heights. Each face gets the finish of the room it looks into. */
  const wall = (s: WallLine, y0: number, y1: number, skirting: boolean) => {
    const len = Math.hypot(s.x2 - s.x1, s.z2 - s.z1);
    if (len < 0.05 || y1 - y0 < 0.02) return;
    const ux = (s.x2 - s.x1) / len, uz = (s.z2 - s.z1) / len, turn = -Math.atan2(uz, ux), mx = (s.x1 + s.x2) / 2, mz = (s.z1 + s.z2) / 2, high = y1 - y0;
    const crossing = lines.filter(c => { const cl = Math.hypot(c.x2 - c.x1, c.z2 - c.z1) || 1; return Math.abs(((c.x2 - c.x1) * uz - (c.z2 - c.z1) * ux) / cl) > 0.3; });
    b.at(mx, mz, turn);
    for (const side of [1, -1]) {
      const nx = -uz * side, nz = ux * side, off = s.half + 0.35, steps = Math.max(1, Math.round(len / 0.2));
      const seen: (Finish | null)[] = Array.from({ length: steps }, (_, i) => {
        const t = ((i + 0.5) / steps) * len, x = s.x1 + ux * t + nx * off, z = s.z1 + uz * t + nz * off;
        return hitsWall(crossing, x, z, 0) ? null : finishAt(x, z); // a corner: hidden, so it follows its neighbour
      });
      for (let i = 0; i < steps;) { // hidden stretches change finish halfway, inside the crossing wall
        if (seen[i] !== null) { i++; continue; }
        let end = i;
        while (end < steps && seen[end] === null) end++;
        const before = i ? seen[i - 1] : null, after = end < steps ? seen[end] : null, half = (i + end) / 2;
        for (let k = i; k < end; k++) seen[k] = (k < half ? before ?? after : after ?? before) ?? 'inside';
        i = end;
      }
      for (let from = 0; from < steps;) {
        let to = from + 1;
        while (to < steps && seen[to] === seen[from]) to++;
        const f = seen[from] ?? 'inside', a = (from / steps) * len - len / 2, z = (to / steps) * len - len / 2, long = z - a;
        // Texture positions follow the world, so patterns run on from one stretch to the next
        // Walls run a little into the floor and the ceiling: edges that only touch let light through
        const low = y0 ? 0 : 0.06, over = o.roofed && y1 >= h - 0.01 ? 0.05 : 0, tall = high + low + over;
        const face = new THREE.PlaneGeometry(long, tall), uv = face.attributes['uv'], start = mx * ux + mz * uz + a;
        for (let k = 0; k < uv.count; k++) uv.setXY(k, (side > 0 ? start + uv.getX(k) * long : -(start + long) + uv.getX(k) * long), y0 - low + uv.getY(k) * tall);
        b.add(face, wallMaterial(f), a + long / 2, y0 - low + tall / 2, s.half * side, side > 0 ? undefined : { y: Math.PI }, true);
        if (f !== 'outside' && !(f !== 'inside' && f.kind === 'bath')) {
          if (skirting) b.box(white, long, 0.4, 0.05, a + long / 2, -0.04, (s.half + 0.025) * side);
          if (o.roofed && y1 >= h - 0.01) b.box(white, long, 0.24, 0.14, a + long / 2, h - 0.2, (s.half + 0.07) * side);
        } else if (f === 'outside' && y0 === 0) {
          b.box(lib.surface('concrete', 0xb9b4aa), long, 0.75, 0.08, a + long / 2, -0.36, (s.half + 0.04) * side); // plinth
        }
        from = to;
      }
    }
    if (!o.roofed || y1 < h - 0.01) b.box(y1 < h - 0.01 ? paint : cut, len, 0.02, s.half * 2, 0, y1 - 0.01, 0);
    if (y0 > 0) b.box(paint, len, 0.02, s.half * 2, 0, y0 - 0.005, 0);
    for (const e of [-1, 1]) b.add(new THREE.PlaneGeometry(s.half * 2, high), paint, (e * len) / 2, y0 + high / 2, 0, { y: (e * Math.PI) / 2 });
  };

  const pieces = joinWallEnds(splitWallsAtOpenings(plan.walls, openings, w, l).map(x => toFeet(x, w, l)), lines);
  for (const p of pieces) wall(p, 0, h, true);

  const doors: HouseDoor[] = [], sunny = { x: 0.3, z: 0.25 }, main = rooms.reduce<RoomZone | undefined>((p, q) => (p && p.areaRatio >= q.areaRatio ? p : q), undefined);
  for (const op of openings) {
    const s = toFeet(op, w, l), len = Math.hypot(s.x2 - s.x1, s.z2 - s.z1);
    if (len < 0.8) continue;
    const ux = (s.x2 - s.x1) / len, uz = (s.z2 - s.z1) / len, turn = -Math.atan2(uz, ux), mx = (s.x1 + s.x2) / 2, mz = (s.z1 + s.z2) / 2;
    // Match the thickness of the wall the opening sits in
    const host = lines.find(q => hitsWall([{ ...q, half: 0.35 }], mx, mz, 0) && Math.abs(((q.x2 - q.x1) * uz - (q.z2 - q.z1) * ux) / (Math.hypot(q.x2 - q.x1, q.z2 - q.z1) || 1)) < 0.3);
    if (host) s.half = host.half;
    const depth = s.half * 2;

    if (op.kind === 'door') {
      const head = Math.min(DOOR_HEAD, h - (o.roofed ? 0.4 : 0));
      wall(s, head, h, false);
      const swing = doorSwing(op, lines, rooms, w, l), outside = !swing.from || !swing.into;
      const timber = lib.surface('wood', outside ? style.frontDoor : style.door), cased = head < h - 0.05;
      b.at(mx, mz, turn);
      for (const e of [-1, 1]) {
        b.box(white, 0.1, head, depth + 0.04, e * (len / 2 - 0.05), 0, 0, 0.01);
        for (const f of [-1, 1]) b.box(white, 0.3, head + (cased ? 0.28 : 0), 0.07, e * (len / 2 + 0.1), 0, f * (s.half + 0.035), 0.015);
      }
      if (cased) {
        b.box(white, len, 0.1, depth + 0.04, 0, head - 0.1, 0, 0.01);
        for (const f of [-1, 1]) b.box(white, len + 0.5, 0.3, 0.07, 0, head - 0.02, f * (s.half + 0.035), 0.015);
      }
      b.box(outside ? lib.surface('concrete', 0xc9c4ba) : lib.surface('planks', style.floors.living.color), len, 0.05, depth + 0.04, 0, -0.012, 0);

      const inner = len - 0.22, pair = len > 4.8, leafW = pair ? inner / 2 - 0.01 : inner, door: HouseDoor = { x: mx, z: mz, width: len, leaves: [], open: -1 };
      if (outside) door.outward = swing.into ? { x: -swing.nx, z: -swing.nz } : { x: swing.nx, z: swing.nz };
      for (const hinge of pair ? [0, 1] : [swing.hinge]) {
        const dir = hinge ? -1 : 1, pivot = new THREE.Group(), leaf = new Batch();
        const face = swing.nx * -uz + swing.nz * ux; // which face of the wall the leaf is hung on
        pivot.position.set(mx - ux * dir * inner / 2 + swing.nx * (s.half - 0.09), 0, mz - uz * dir * inner / 2 + swing.nz * (s.half - 0.09));
        const closed = Math.atan2(-uz * dir, ux * dir), opened = Math.atan2(-swing.nz, swing.nx);
        doorLeaf(leaf, timber, lib, leafW, head - 0.13, outside, o.roofed ? Infinity : h);
        pivot.add(leaf.build());
        pivot.rotation.y = closed;
        door.leaves.push({ pivot, closed, swing: wrap(opened - closed) || (face > 0 ? -Math.PI / 2 : Math.PI / 2) });
        group.add(pivot);
      }
      doors.push(door);
      continue;
    }

    const head = Math.min(WINDOW_HEAD, h - (o.roofed ? 0.5 : 0)), here = [1, -1].map(k => finishAt(mx - uz * k * (s.half + 0.6), mz + ux * k * (s.half + 0.6)));
    const wet = here.some(f => typeof f === 'object' && f.kind === 'bath'), sill = wet ? Math.min(3.9, head - 1) : Math.min(SILL, head - 1);
    wall(s, 0, sill, true);
    wall(s, head, h, false);
    here.forEach((f, i) => {
      if (f !== main || here[1 - i] !== 'outside') return;
      const k = i ? 1 : -1; // from the room outwards
      sunny.x += -uz * k * len; sunny.z += ux * k * len;
    });
    const high = head - sill, bars = Math.max(1, Math.round(len / 2.8));
    b.at(mx, mz, turn);
    const t = 0.13, deep = 0.22;
    for (const e of [-1, 1]) b.box(frame, t, high, deep, e * (len / 2 - t / 2), sill, 0, 0.012);
    b.box(frame, len, t, deep, 0, sill, 0, 0.012);
    b.box(frame, len, t, deep, 0, head - t, 0, 0.012);
    for (let i = 1; i < bars; i++) b.box(frame, 0.13, high, deep - 0.04, -len / 2 + (len / bars) * i, sill, 0, 0.012);
    panes.at(mx, mz, turn).box(wet ? lib.frosted : lib.glass, len - 0.2, high - 0.2, 0.03, 0, sill + 0.1, 0);
    here.forEach((f, i) => {
      const side = i ? -1 : 1, out = f === 'outside';
      b.at(mx, mz, turn).box(out ? lib.surface('concrete', 0xd9d4ca) : white, len + (out ? 0.3 : 0.4), 0.1, s.half + (out ? 0.12 : 0.2), 0, sill - 0.1, side * (s.half / 2 + 0.1), 0.02);
      if (out || !o.curtains || wet || (typeof f === 'object' && !['living', 'bedroom', 'study'].includes(f.kind))) return;
      const rod = Math.min(7.6, h - 0.12), cloth = lib.surface('fabric', style.curtain, { side: THREE.DoubleSide }), z = side * (s.half + 0.42), wide = Math.min(1.35, len * 0.24);
      for (const e of [-1, 1]) b.add(drape(wide, rod - 0.08), cloth, e * (len / 2 + 0.3 - wide * 0.32), 0.06, z);
      if (h > 7.7) {
        b.add(new THREE.CylinderGeometry(0.04, 0.04, len + 1.7, 10).rotateZ(Math.PI / 2), frame, 0, rod, z);
        for (const e of [-1, 1]) b.add(new THREE.SphereGeometry(0.085, 12, 8), frame, e * (len / 2 + 0.85), rod, z).box(frame, 0.05, 0.05, 0.44, e * (len / 2 + 0.7), rod - 0.02, z - side * 0.21);
      }
    });
  }

  // Floors: a base under the walls first, then each room's own flooring
  b.at(0, 0);
  if (outline.length) b.add(slab(outline), lib.surface('planks', style.floors.living.color), 0, 0.001, 0);
  for (const room of rooms) {
    const f = style.floors[room.kind];
    b.add(slab(roomOutlineFeet(room, w, l)), lib.surface(f.surface, f.color, f.surface === 'planks' ? { relief: 0.6 } : {}), 0, 0.012, 0);
  }

  const lights = [...rooms].sort((p, q) => q.areaRatio - p.areaRatio).map(room => {
    const c = roomClearArea(room);
    return { x: (c.x + c.width / 2 - 0.5) * w, y: h - 1.1, z: (c.z + c.depth / 2 - 0.5) * l, reach: Math.max(c.width * w, c.depth * l), room };
  });
  if (o.roofed && outline.length) {
    const ceiling = lib.plain(0xfbfaf7, { roughness: 0.95 });
    b.add(slab(outline, true), ceiling, 0, h, 0);
    const roof = new THREE.ExtrudeGeometry(shapeOf(outline), { depth: 0.7, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.75, bevelSegments: 1 });
    b.add(roof.rotateX(-Math.PI / 2), lib.plain(style.cut, { roughness: 0.75 }), 0, h + 0.06, 0);
    for (const { x, z, room } of lights) fixture(b, lib, x, z, h, room.kind, o.night);
  }
  const solid = b.build(), clear = panes.build(false);
  group.add(solid, clear);
  return { group, doors, outline, lights, sunny };
}

function doorLeaf(b: Batch, timber: THREE.Material, lib: MaterialLibrary, w: number, high: number, front: boolean, limit: number) {
  const h = Math.min(high, limit - 0.02), brass = lib.plain(0xb8a27a, { metalness: 0.9, roughness: 0.28 }), t = 0.15, rail = 0.42;
  b.at(0, 0).box(timber, w, h - 0.03, t * 0.55, w / 2, 0.03, 0);
  // Stiles and rails stand proud of the panels
  for (const x of [rail / 2, w - rail / 2]) b.box(timber, rail, h - 0.03, t, x, 0.03, 0, 0.012);
  for (const y of [0.03, 2.6, high - rail - 0.02]) if (y + rail <= h + 0.02) b.box(timber, w - rail * 2 + 0.02, y > 0.1 ? rail : 0.65, t, w / 2, y, 0, 0.012);
  if (front) b.box(timber, 0.16, h - 0.1, t * 0.9, w / 2, 0.06, 0, 0.012);
  for (const s of [-1, 1]) {
    b.box(brass, 0.13, 0.62, 0.03, w - 0.2, 2.9, s * (t / 2 + 0.012), 0.012);
    if (front) b.box(brass, 0.07, 1.6, 0.07, w - 0.2, 2.4, s * (t / 2 + 0.15), 0.03);
    else b.box(brass, 0.42, 0.06, 0.06, w - 0.36, 3.25, s * (t / 2 + 0.14), 0.025).add(new THREE.CylinderGeometry(0.035, 0.035, 0.15, 10).rotateX(Math.PI / 2), brass, w - 0.19, 3.28, s * (t / 2 + 0.07));
  }
}

/** Gathered fabric, falling in soft folds. */
function drape(w: number, h: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(w, h, 40, 6), p = geo.attributes['position'];
  for (let i = 0; i < p.count; i++) {
    const t = p.getX(i) / w + 0.5, down = 0.5 - p.getY(i) / h;
    p.setZ(i, Math.sin(t * Math.PI * 2 * 5 + Math.sin(down * 2) * 0.5) * (0.085 + down * 0.05));
  }
  geo.translate(0, h / 2, 0);
  geo.computeVertexNormals();
  return geo;
}

function fixture(b: Batch, lib: MaterialLibrary, x: number, z: number, h: number, kind: RoomZone['kind'], night: boolean) {
  const glow = lib.plain(0xfffaf0, { emissive: 0xffe9c4, emissiveIntensity: night ? 2.2 : 0.75, roughness: 0.9 }), metal = lib.plain(0x2a2b2e, { roughness: 0.4, metalness: 0.4 });
  b.at(x, z);
  if (kind === 'living' || kind === 'bedroom') {
    b.round(metal, 0.2, 0.2, 0.06, 0, h - 0.06, 0, 24).round(metal, 0.018, 0.018, 0.95, 0, h - 1, 0, 6);
    b.round(lib.surface('fabric', 0xf0e9dc, { side: THREE.DoubleSide, emissive: 0xffdfb0, emissiveIntensity: night ? 0.8 : 0.18 }), 0.95, 0.95, 0.55, 0, h - 1.5, 0, 40, true);
    b.add(new THREE.CircleGeometry(0.93, 40).rotateX(Math.PI / 2), glow, 0, h - 1.47, 0);
  } else {
    b.round(metal, 0.62, 0.62, 0.13, 0, h - 0.13, 0, 36).add(new THREE.CircleGeometry(0.57, 36).rotateX(Math.PI / 2), glow, 0, h - 0.135, 0);
  }
}
