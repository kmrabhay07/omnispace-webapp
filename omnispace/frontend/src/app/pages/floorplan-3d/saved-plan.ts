import { DesignProject, FloorPlanWall } from '../../core/models/design-project.model';
import { PlacedFurniture } from '../../core/models/furniture-item.model';
import { detectRooms, FloorPlanOpening, roomClearArea, RoomKind, RoomZone } from '../../core/utils/plan-geometry';
import { CustomFurnitureItem, FURNITURE_PALETTE, HOUSE_THEMES, HouseThemeKey, ROOM_COLORS } from './floorplan-3d-scene.helpers';
import { ModelKind, PlacedModel } from './scene/room-layout';

/** Everything about a plan that must still be there when it is opened again. */
export interface StudioPlan {
  name: string;
  widthFt: number;
  lengthFt: number;
  ceilingFt: number;
  theme: HouseThemeKey;
  wallColor: string;
  autoFurnish: boolean;
  image: string;
  /** The image is a picture the user uploaded, not our own drawing of the walls. */
  fromPicture: boolean;
  imageOpacity: number;
  walls: FloorPlanWall[];
  openings: FloorPlanOpening[];
  rooms: RoomZone[];
  furniture: CustomFurnitureItem[];
}

/** The account keeps at most this many pieces of furniture in one design. */
const MOST_FURNITURE = 100;
const AUTO = 'auto-';

const within = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const unit = (v: number) => within(v, 0, 1);

/** The main piece in each kind of room, listed with the design as a summary of what it holds. */
const MAIN_PIECE: Record<Exclude<RoomKind, 'hall'>, { models: ModelKind[]; id: string; name: string; category: string; w: number; d: number }> = {
  living: { models: ['sofa'], id: 'sofa-1', name: 'Sofa Lounge', category: 'Living Room', w: 6, d: 3 },
  bedroom: { models: ['bed'], id: 'bed-1', name: 'Queen Bed', category: 'Bedroom', w: 5.5, d: 6.5 },
  kitchen: { models: ['dining', 'kitchen'], id: 'table-1', name: 'Dining Table', category: 'Kitchen', w: 5, d: 3.5 },
  study: { models: ['desk'], id: 'desk-1', name: 'Work Desk', category: 'Office', w: 4.5, d: 2.5 },
  bath: { models: ['vanity', 'bath'], id: 'decor-1', name: 'Bath Vanity', category: 'Bathroom', w: 3.5, d: 2 }
};

function mainPieces(plan: StudioPlan, layout: PlacedModel[]): PlacedFurniture[] {
  return plan.rooms.flatMap((room, i): PlacedFurniture[] => {
    if (room.kind === 'hall') return [];
    const spec = MAIN_PIECE[room.kind], area = roomClearArea(room);
    const placed = spec.models.map(kind => layout.find(m => m.room === room && m.kind === kind)).find(Boolean);
    return [{
      instanceId: `${AUTO}${i}`,
      furnitureId: spec.id,
      name: spec.name,
      category: spec.category,
      x: unit(placed ? placed.x / plan.widthFt + 0.5 : area.x + area.width / 2) * 100,
      y: unit(placed ? placed.z / plan.lengthFt + 0.5 : area.z + area.depth / 2) * 100,
      width: placed?.w ?? Math.min(spec.w, Math.max(1.5, area.width * plan.widthFt * 0.6)),
      height: placed?.d ?? Math.min(spec.d, Math.max(1.5, area.depth * plan.lengthFt * 0.6)),
      rotation: placed ? Math.round((placed.turn * 180) / Math.PI + 360) % 360 : 0,
      color: ROOM_COLORS[room.kind],
      viewMode: 'TOP_DOWN'
    }];
  });
}

/** The palette piece a saved item was made from. Older designs did not store it, so their names decide. */
const paletteOf = (item: PlacedFurniture) => item.instanceId.startsWith(AUTO) || item.imageData ? undefined
  : FURNITURE_PALETTE.find(p => p.kind === item.modelKind)
    ?? FURNITURE_PALETTE.find(p => p.name === item.name)
    ?? FURNITURE_PALETTE.find(p => p.studioId === item.furnitureId && p.studioId !== 'decor-1');

/**
 * The design to store for a plan. `opened` is the stored design this plan came from, if any:
 * its identity is kept, and so is whatever this studio does not show.
 */
export function planToDesign(plan: StudioPlan, layout: PlacedModel[], opened?: DesignProject): DesignProject {
  const own = plan.furniture.map((f): PlacedFurniture => {
    const spec = FURNITURE_PALETTE.find(p => p.kind === f.kind);
    return {
      instanceId: f.id,
      furnitureId: spec?.studioId ?? 'decor-1',
      modelKind: f.kind,
      name: f.name,
      category: spec?.category ?? 'Decor',
      x: unit(f.x / plan.widthFt + 0.5) * 100,
      y: unit(f.z / plan.lengthFt + 0.5) * 100,
      width: f.widthFt,
      height: f.depthFt,
      rotation: Math.round((f.rotation * 180) / Math.PI) % 360,
      color: f.color,
      viewMode: 'TOP_DOWN'
    };
  });
  const unseen = (opened?.placedFurniture ?? []).filter(f => !f.instanceId.startsWith(AUTO) && !paletteOf(f));
  const kept = [...unseen, ...own];
  return {
    ...opened,
    name: plan.name.trim() || 'My 3D House',
    roomWidth: plan.widthFt,
    roomHeight: plan.lengthFt,
    ceilingHeight: plan.ceilingFt,
    roomShape: 'RECTANGLE',
    wallColor: plan.wallColor,
    floorColor: opened?.floorColor ?? '#E2D4C3',
    floorTexture: opened?.floorTexture ?? 'WOOD',
    houseTheme: plan.theme,
    autoFurnish: plan.autoFurnish,
    floorPlanImage: plan.image,
    floorPlanFromPicture: plan.fromPicture,
    floorPlanOpacity: plan.imageOpacity,
    floorPlanWalls: plan.walls.map(w => ({ x1: unit(w.x1), z1: unit(w.z1), x2: unit(w.x2), z2: unit(w.z2), thickness: within(w.thickness, 0.002, 0.2) })),
    floorPlanOpenings: plan.openings.map(o => ({
      x1: unit(o.x1), z1: unit(o.z1), x2: unit(o.x2), z2: unit(o.z2), kind: o.kind, thickness: within(o.thickness, 0, 0.5), flip: o.flip ?? 0
    })),
    floorPlanRooms: plan.rooms.map(r => ({
      id: r.id, label: r.label.slice(0, 160), kind: r.kind,
      x: unit(r.x), z: unit(r.z), width: unit(r.width), depth: unit(r.depth), areaRatio: unit(r.areaRatio),
      outline: r.outline?.map(p => ({ x: unit(p.x), z: unit(p.z) })),
      clear: r.clear && { x: unit(r.clear.x), z: unit(r.clear.z), width: unit(r.clear.width), depth: unit(r.clear.depth) }
    })),
    placedFurniture: [...kept, ...(plan.autoFurnish ? mainPieces(plan, layout).slice(0, Math.max(0, MOST_FURNITURE - kept.length)) : [])]
  };
}

/** True for designs stored before doors, windows and rooms were kept. */
export const isOlderDesign = (design: DesignProject) => !design.houseTheme;

/** Rebuilds the plan from a stored design. An empty `image` means it has to be drawn again. */
export function designToPlan(design: DesignProject): StudioPlan {
  const older = isOlderDesign(design), widthFt = design.roomWidth, lengthFt = design.roomHeight;
  let walls = design.floorPlanWalls ?? [];
  if (older && !walls.length) { // a single room without a drawing: its four sides
    const side = (x1: number, z1: number, x2: number, z2: number): FloorPlanWall => ({ x1, z1, x2, z2, thickness: 0.02 });
    walls = [side(0, 0, 1, 0), side(1, 0, 1, 1), side(1, 1, 0, 1), side(0, 1, 0, 0)];
  }
  const openings = (design.floorPlanOpenings ?? []).map(o => ({ ...o, flip: o.flip ?? 0 }));
  // The server answers null for parts a room does not have
  const stored = (design.floorPlanRooms ?? []).map(r => ({ ...r, outline: r.outline ?? undefined, clear: r.clear ?? undefined }));
  const theme = (design.houseTheme && design.houseTheme in HOUSE_THEMES ? design.houseTheme : 'NATURAL') as HouseThemeKey;
  return {
    name: design.name,
    widthFt, lengthFt,
    ceilingFt: design.ceilingHeight ?? 10,
    theme,
    wallColor: design.wallColor || HOUSE_THEMES[theme].wall,
    autoFurnish: design.autoFurnish ?? true,
    image: design.floorPlanImage ?? '',
    fromPicture: design.floorPlanFromPicture ?? !!design.floorPlanImage, // never replace an older picture by a drawing
    imageOpacity: older ? 0 : design.floorPlanOpacity ?? 0,
    walls: walls.map(w => ({ ...w })),
    openings,
    rooms: older ? detectRooms(walls, openings, widthFt, lengthFt) : stored,
    furniture: design.placedFurniture.flatMap((f): CustomFurnitureItem[] => {
      const spec = paletteOf(f);
      return spec ? [{
        id: f.instanceId, kind: spec.kind, name: f.name,
        x: (f.x / 100 - 0.5) * widthFt, z: (f.y / 100 - 0.5) * lengthFt,
        rotation: (f.rotation * Math.PI) / 180,
        color: f.color || spec.defaultColor, widthFt: f.width, depthFt: f.height
      }] : [];
    })
  };
}

const DRAFT = 'omni_plan_draft';

/** Keeps a plan in this browser tab while its owner logs in. Returns false when there is no room for it. */
export function keepDraft(design: DesignProject): boolean {
  try { sessionStorage.setItem(DRAFT, JSON.stringify(design)); return true; } catch { return false; }
}

/** Takes back the plan kept by `keepDraft`, once. A draft of another saved design stays where it is. */
export function takeDraft(designId: string | null): DesignProject | undefined {
  try {
    const draft = JSON.parse(sessionStorage.getItem(DRAFT) || 'null') as DesignProject | null;
    if (!draft || (designId && draft.id !== designId)) return undefined;
    sessionStorage.removeItem(DRAFT);
    return draft;
  } catch { return undefined; }
}
