import { DesignProject } from '../../core/models/design-project.model';
import { FURNITURE_PALETTE } from './floorplan-3d-scene.helpers';
import { INBUILT_PRESETS } from './inbuilt-designs';
import { designToPlan, isOlderDesign, keepDraft, planToDesign, StudioPlan, takeDraft } from './saved-plan';
import { furnishRooms } from './scene/room-layout';

const house = (at = 0): StudioPlan => {
  const d = INBUILT_PRESETS[at];
  return {
    name: d.name, widthFt: d.widthFt, lengthFt: d.lengthFt, ceilingFt: 11, theme: 'NIGHT', wallColor: '#abcdef', autoFurnish: true,
    image: 'data:image/png;base64,AAAA', fromPicture: false, imageOpacity: 0,
    walls: d.walls, openings: d.openings.map(o => ({ ...o, flip: o.flip ?? 0 })), rooms: d.rooms,
    furniture: FURNITURE_PALETTE.map((p, i) => ({ id: `cf-${i}`, kind: p.kind, name: p.name, x: i - 4, z: 4 - i, rotation: Math.PI / 4, color: '#123456', widthFt: p.widthFt, depthFt: p.depthFt }))
  };
};
/** What arrives after a trip through the server, which answers null for missing parts. */
const stored = (d: DesignProject): DesignProject => ({
  ...JSON.parse(JSON.stringify(d)), id: 'd1', version: 0,
  floorPlanRooms: d.floorPlanRooms?.map(r => ({ ...r, outline: r.outline ?? null, clear: r.clear ?? null })) as never
});
const layoutOf = (p: StudioPlan) => furnishRooms(p.walls, p.openings, p.rooms, p.widthFt, p.lengthFt);

describe('saved plans', () => {
  it('gives every built-in house back as it was', () => {
    INBUILT_PRESETS.forEach((_, i) => {
      const plan = house(i), back = designToPlan(stored(planToDesign(plan, layoutOf(plan))));
      expect({ ...back, furniture: [], rooms: [] }).toEqual({ ...plan, furniture: [], rooms: [] });
      expect(back.rooms.map(r => [r.id, r.label, r.kind, r.x, r.z, r.width, r.depth])).toEqual(plan.rooms.map(r => [r.id, r.label, r.kind, r.x, r.z, r.width, r.depth]));
      expect(layoutOf(back).map(m => [m.kind, m.x, m.z])).toEqual(layoutOf(plan).map(m => [m.kind, m.x, m.z]));
      expect(back.furniture.length).toBe(plan.furniture.length);
      back.furniture.forEach((f, k) => {
        const was = plan.furniture[k];
        expect([f.id, f.kind, f.color, f.widthFt]).toEqual([was.id, was.kind, was.color, was.widthFt]);
        expect(Math.hypot(f.x - was.x, f.z - was.z) + Math.abs(f.rotation - was.rotation)).toBeLessThan(1e-6);
      });
    });
  });

  it('updates the opened design and keeps what this studio does not show', () => {
    const plan = house(), first = stored(planToDesign(plan, layoutOf(plan)));
    const photo = { ...first.placedFurniture[0], instanceId: 'inst-1', modelKind: undefined, imageData: 'data:image/png;base64,AAAA' };
    const again = planToDesign(designToPlan(first), [], { ...first, propertyId: 'p1', placedFurniture: [...first.placedFurniture, photo] });
    expect([again.id, again.version, again.propertyId]).toEqual(['d1', 0, 'p1']);
    expect(again.placedFurniture.filter(f => f.instanceId === 'inst-1').length).toBe(1);
    expect(again.placedFurniture.length).toBe(first.placedFurniture.length + 1); // nothing doubled
  });

  it('opens designs saved before doors and rooms were kept', () => {
    const { houseTheme, floorPlanOpenings, floorPlanRooms, floorPlanFromPicture, autoFurnish, ...old } = planToDesign(house(), layoutOf(house()));
    const items = old.placedFurniture.map(({ modelKind, ...f }) => f);
    const design = { ...old, floorPlanOpacity: 0.55, placedFurniture: items };
    expect(isOlderDesign(design)).toBe(true);
    const plan = designToPlan(design);
    expect(plan.rooms.length).toBeGreaterThan(3);
    expect(plan.imageOpacity).toBe(0);
    expect(plan.fromPicture).toBe(true);
    expect(plan.furniture.map(f => f.kind)).toEqual(FURNITURE_PALETTE.map(p => p.kind));
    const bare = designToPlan({ ...design, floorPlanWalls: [], floorPlanImage: undefined });
    expect([bare.walls.length, bare.rooms.length, bare.image]).toEqual([4, 1, '']);
  });

  it('stays within what the server accepts', () => {
    const plan = house();
    plan.walls = [{ x1: -0.01, z1: 0, x2: 1.02, z2: 0, thickness: 0.5 }];
    plan.furniture = Array.from({ length: 98 }, (_, i) => ({ ...plan.furniture[0], id: `cf-${i}`, x: 999 }));
    const design = planToDesign(plan, layoutOf(plan));
    expect(design.floorPlanWalls).toEqual([{ x1: 0, z1: 0, x2: 1, z2: 0, thickness: 0.2 }]);
    expect(design.placedFurniture.length).toBe(100);
    expect(design.placedFurniture[0].x).toBe(100);
  });

  it('keeps a plan while its owner logs in, once', () => {
    const design = { ...planToDesign(house(), []), id: 'd1' };
    expect(keepDraft(design)).toBe(true);
    expect(takeDraft('another')).toBeUndefined();
    expect(takeDraft('d1')?.name).toBe(design.name);
    expect(takeDraft(null)).toBeUndefined();
  });
});
