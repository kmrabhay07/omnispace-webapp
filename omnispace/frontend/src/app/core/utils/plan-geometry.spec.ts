import { FloorPlanWall } from '../models/design-project.model';
import { getInbuiltDesign, INBUILT_PRESETS } from '../../pages/floorplan-3d/inbuilt-designs';
import { detectRooms, FloorPlanOpening, hitsWall, pointInRoom, splitWallsAtOpenings, tourRoute, walkBarriers, walkMove } from './plan-geometry';

const T = 0.02;
const wall = (x1: number, z1: number, x2: number, z2: number): FloorPlanWall => ({ x1, z1, x2, z2, thickness: T });
const box = [wall(0.1, 0.1, 0.9, 0.1), wall(0.9, 0.1, 0.9, 0.9), wall(0.1, 0.9, 0.9, 0.9), wall(0.1, 0.1, 0.1, 0.9)];
const door = (x1: number, z1: number, x2: number, z2: number): FloorPlanOpening => ({ kind: 'door', x1, z1, x2, z2, thickness: T });
const length = (walls: FloorPlanWall[], w: number, l: number) => walls.reduce((s, a) => s + Math.hypot((a.x2 - a.x1) * w, (a.z2 - a.z1) * l), 0);

describe('splitWallsAtOpenings', () => {
  it('cuts doors as well as windows out of a wall', () => {
    const parts = splitWallsAtOpenings([wall(0, 0.5, 1, 0.5)], [door(0.2, 0.5, 0.3, 0.5), { ...door(0.6, 0.5, 0.8, 0.5), kind: 'window' }], 30, 20);
    expect(parts.length).toBe(3);
    expect(length(parts, 30, 20)).toBeCloseTo(21, 3);
  });
  it('cuts openings out of slanted walls', () => {
    const parts = splitWallsAtOpenings([wall(0, 0, 1, 1)], [door(0.4, 0.4, 0.5, 0.5)], 20, 30);
    expect(parts.length).toBe(2);
    expect(length(parts, 20, 30)).toBeCloseTo(Math.hypot(20, 30) * 0.9, 3);
  });
  it('leaves crossing and distant walls whole', () => {
    expect(splitWallsAtOpenings([wall(0.25, 0, 0.25, 1), wall(0, 0.8, 1, 0.8)], [door(0.2, 0.5, 0.3, 0.5)], 30, 20).length).toBe(2);
  });
});

describe('detectRooms', () => {
  it('keeps two rooms apart although a doorway joins them', () => {
    const walls = [...box, wall(0.5, 0.1, 0.5, 0.4), wall(0.5, 0.52, 0.5, 0.9)];
    const rooms = detectRooms(walls, [door(0.5, 0.4, 0.5, 0.52)], 30, 30);
    expect(rooms.length).toBe(2);
    expect(rooms[0].areaRatio * 900).toBeGreaterThan(250);
    expect(rooms[0].areaRatio * 900).toBeLessThan(290);
  });
  it('finds every room of every built-in plan again', () => {
    for (const { key } of INBUILT_PRESETS) {
      const d = getInbuiltDesign(key);
      const found = detectRooms(d.walls, d.openings, d.widthFt, d.lengthFt, d.rooms);
      for (const room of d.rooms) {
        const cx = room.x + room.width / 2, cz = room.z + room.depth / 2;
        expect(found.some(f => pointInRoom(f, cx, cz)), `${key}: ${room.label}`).toBe(true);
      }
      // The loft's kitchenette has no wall of its own: it is part of the living space.
      expect(found.length, key).toBe(key === 'STUDIO' ? 3 : d.rooms.length);
      for (const f of found) expect(d.rooms.map(r => r.label), key).toContain(f.label);
    }
  });
  it('outlines an L-shaped room instead of boxing it', () => {
    const walls = [wall(0.1, 0.1, 0.9, 0.1), wall(0.9, 0.1, 0.9, 0.5), wall(0.5, 0.5, 0.9, 0.5), wall(0.5, 0.5, 0.5, 0.9), wall(0.1, 0.9, 0.5, 0.9), wall(0.1, 0.1, 0.1, 0.9)];
    const [room, ...rest] = detectRooms(walls, [], 30, 30);
    expect(rest.length).toBe(0);
    expect(room.outline!.length).toBe(6);
    expect(pointInRoom(room, 0.3, 0.7)).toBe(true);
    expect(pointInRoom(room, 0.7, 0.7)).toBe(false);
  });
  it('does not report the garden as a room when the walls are not closed', () => {
    expect(detectRooms(box.slice(0, 3), [], 40, 40)).toEqual([]);
  });
});

describe('walking', () => {
  const walls = [...box, wall(0.5, 0.1, 0.5, 0.9)];
  const doors = [door(0.5, 0.45, 0.5, 0.55)];
  it('stops at walls and lets the walker through doors', () => {
    const lines = walkBarriers(walls, doors, 30, 30);
    expect(walkMove(lines, { x: -5, z: 6 }, 10, 0).x).toBeLessThan(0);
    expect(walkMove(lines, { x: -5, z: 0 }, 10, 0).x).toBeCloseTo(5, 3);
  });
  it('can walk to every room of every built-in plan', () => {
    for (const { key } of INBUILT_PRESETS) {
      const d = getInbuiltDesign(key);
      const stops = d.rooms.map(r => ({ x: (r.x + r.width / 2 - 0.5) * d.widthFt, z: (r.z + r.depth / 2 - 0.5) * d.lengthFt }));
      const route = tourRoute(walkBarriers(d.walls, d.openings, d.widthFt, d.lengthFt), stops, d.widthFt, d.lengthFt);
      stops.forEach((s, i) => expect(route.some(p => Math.hypot(p.x - s.x, p.z - s.z) < 1.5), `${key}: ${d.rooms[i].label}`).toBe(true));
    }
  });
  it('tours every room without touching a wall', () => {
    const lines = walkBarriers(walls, doors, 30, 30);
    const route = tourRoute(lines, [{ x: -6, z: 6 }, { x: 6, z: 6 }], 30, 30);
    const end = route[route.length - 1];
    expect(Math.hypot(end.x - 6, end.z - 6)).toBeLessThan(1.5);
    expect(route.some(p => hitsWall(lines, p.x, p.z, 0.3))).toBe(false);
  });
});
