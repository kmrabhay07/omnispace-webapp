import { detectRooms, doorSwing, hitsWall, houseOutline, joinWallEnds, polygonArea, roomClearArea, roomStops, toFeet, tourRoute, walkBarriers } from '../../../core/utils/plan-geometry';
import { getInbuiltDesign, INBUILT_PRESETS } from '../inbuilt-designs';
import { furnishRooms, furnitureBarriers, PlacedModel } from './room-layout';

const plans = INBUILT_PRESETS.map(p => getInbuiltDesign(p.key));
const furnish = (d: (typeof plans)[number]) => furnishRooms(d.walls, d.openings, d.rooms, d.widthFt, d.lengthFt);
const rect = (i: PlacedModel) => {
  const across = Math.abs(Math.sin(i.turn)) > 0.7, hx = (across ? i.d : i.w) / 2, hz = (across ? i.w : i.d) / 2;
  return { x0: i.x - hx, x1: i.x + hx, z0: i.z - hz, z1: i.z + hz };
};

describe('furnishRooms', () => {
  it('gives every room of the built-in plans what it is used for', () => {
    const needs: Record<string, string[]> = { living: ['sofa', 'media'], bedroom: ['bed', 'wardrobe'], kitchen: ['kitchen', 'dining'], study: ['desk'], bath: ['bath', 'toilet', 'vanity'], hall: [] };
    for (const d of plans) {
      const items = furnish(d);
      for (const room of d.rooms) {
        const kinds = items.filter(i => i.room === room).map(i => i.kind);
        for (const need of needs[room.kind]) expect(kinds, `${d.key}: ${room.label}`).toContain(need);
      }
    }
  });

  it('keeps furniture out of walls, doorways and other furniture', () => {
    for (const d of plans) {
      const solid = furnish(d).filter(i => i.solid), walls = d.walls.map(w => toFeet(w, d.widthFt, d.lengthFt));
      solid.forEach((a, i) => {
        const r = rect(a), name = `${d.key}: ${a.kind} in ${a.room.label}`;
        for (const b of solid.slice(i + 1)) {
          const q = rect(b);
          expect(r.x0 < q.x1 - 0.01 && r.x1 > q.x0 + 0.01 && r.z0 < q.z1 - 0.01 && r.z1 > q.z0 + 0.01, `${name} / ${b.kind}`).toBe(false);
        }
        for (const [x, z] of [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1], [a.x, a.z]]) expect(hitsWall(walls, x, z, -0.03), name).toBe(false);
        for (const o of d.openings.filter(k => k.kind === 'door')) {
          const f = toFeet(o, d.widthFt, d.lengthFt), x = (f.x1 + f.x2) / 2, z = (f.z1 + f.z2) / 2;
          expect(x > r.x0 - 1 && x < r.x1 + 1 && z > r.z0 - 1 && z < r.z1 + 1, `${name} blocks a door`).toBe(false);
        }
      });
    }
  });

  it('leaves a way through the furnished house to every room', () => {
    for (const d of plans) {
      const lines = [...walkBarriers(d.walls, d.openings, d.widthFt, d.lengthFt), ...furnitureBarriers(furnish(d).filter(i => i.solid))];
      const stops = d.rooms.map(r => roomStops(r, d.widthFt, d.lengthFt)), front = d.openings[0];
      const route = tourRoute(lines, [{ x: ((front.x1 + front.x2) / 2 - 0.5) * d.widthFt, z: ((front.z1 + front.z2) / 2 - 0.5) * d.lengthFt }, ...stops], d.widthFt, d.lengthFt);
      for (const r of d.rooms) {
        const a = roomClearArea(r), inside = (p: { x: number; z: number }) => Math.abs(p.x / d.widthFt + 0.5 - a.x - a.width / 2) < a.width * 0.42 && Math.abs(p.z / d.lengthFt + 0.5 - a.z - a.depth / 2) < a.depth * 0.42;
        expect(route.some(inside), `${d.key}: ${r.label}`).toBe(true);
      }
    }
  });

  it('gives an open-plan house without a kitchen room a place to cook and to eat', () => {
    const side = (x1: number, z1: number, x2: number, z2: number) => ({ x1, z1, x2, z2, thickness: 0.02 });
    const walls = [side(0, 0, 1, 0), side(1, 0, 1, 1), side(1, 1, 0, 1), side(0, 1, 0, 0), side(0.65, 1, 0.65, 0.62)];
    const openings = [{ x1: 0.3, z1: 1, x2: 0.4, z2: 1, kind: 'door' as const, thickness: 0.02 }];
    const rooms = detectRooms(walls, openings, 34, 30);
    expect(rooms.map(r => r.kind)).toEqual(['living']);
    const kinds = furnishRooms(walls, openings, rooms, 34, 30).map(i => i.kind);
    for (const need of ['sofa', 'media', 'kitchen', 'fridge', 'dining']) expect(kinds).toContain(need);
    expect(kinds.filter(k => k === 'kitchen').length).toBe(1);
  });

  it('manages odd plans without walls, doors or sensible sizes', () => {
    const room = { ...plans[0].rooms[0], x: 0, z: 0, width: 1, depth: 1 };
    for (const kind of ['living', 'bedroom', 'kitchen', 'study', 'bath', 'hall'] as const) {
      for (const [w, l] of [[4, 4], [8, 5], [100, 90]]) expect(() => furnishRooms([], [], [{ ...room, kind }], w, l), `${kind} ${w}`).not.toThrow();
    }
  });
});

describe('house shell', () => {
  it('outlines the whole house including its walls', () => {
    for (const d of plans) {
      const area = Math.abs(polygonArea(houseOutline(d.walls, d.openings, d.widthFt, d.lengthFt))) * d.widthFt * d.lengthFt;
      const x = d.walls.flatMap(w => [w.x1, w.x2]), z = d.walls.flatMap(w => [w.z1, w.z2]);
      const inner = (Math.max(...x) - Math.min(...x)) * d.widthFt * (Math.max(...z) - Math.min(...z)) * d.lengthFt;
      expect(area / inner, d.key).toBeGreaterThan(0.99);
      expect(area / inner, d.key).toBeLessThan(1.08);
    }
  });

  it('keeps a room indoors when its wall has a hairline gap', () => {
    const side = (x1: number, z1: number, x2: number, z2: number) => ({ x1, z1, x2, z2, thickness: 0.02 });
    const walls = [side(0.1, 0.1, 0.9, 0.1), side(0.9, 0.1, 0.9, 0.9), side(0.86, 0.9, 0.1, 0.9), side(0.1, 0.9, 0.1, 0.1), side(0.5, 0.1, 0.5, 0.9)];
    const rooms = detectRooms(walls, [], 40, 30), area = Math.abs(polygonArea(houseOutline(walls, [], 40, 30, rooms)));
    expect(rooms.length).toBe(2);
    expect(area).toBeGreaterThan(0.62);
  });

  it('closes corners by lengthening walls to the outer face of their neighbour', () => {
    const a = { x1: -5, z1: -5, x2: 5, z2: -5, half: 0.3 }, b = { x1: 5, z1: -5, x2: 5, z2: 5, half: 0.3 };
    const [joined] = joinWallEnds([a], [a, b]);
    expect(joined.x2).toBeCloseTo(5.29, 5);
    expect(joined.x1).toBe(-5);
  });

  it('opens front doors inwards, and any door the other way when flipped', () => {
    const d = plans[0], lines = d.walls.map(w => toFeet(w, d.widthFt, d.lengthFt)), front = d.openings[0];
    const swing = doorSwing(front, lines, d.rooms, d.widthFt, d.lengthFt), other = doorSwing({ ...front, flip: 3 }, lines, d.rooms, d.widthFt, d.lengthFt);
    expect(swing.nz).toBeCloseTo(-1, 5);
    expect(swing.from).toBeUndefined();
    expect(other.nz).toBeCloseTo(1, 5);
    expect(other.hinge).not.toBe(swing.hinge);
  });
});
