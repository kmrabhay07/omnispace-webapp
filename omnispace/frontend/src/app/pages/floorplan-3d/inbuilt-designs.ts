import { FloorPlanWall } from '../../core/models/design-project.model';
import { FloorPlanOpening, roomClearArea, RoomZone } from '../../core/utils/plan-geometry';

export type InbuiltPresetKey = 'APARTMENT' | 'VILLA' | 'STUDIO' | 'THREE_BHK';

export interface InbuiltDesign {
  key: InbuiltPresetKey;
  shortLabel: string;
  name: string;
  widthFt: number;
  lengthFt: number;
  walls: FloorPlanWall[];
  openings: FloorPlanOpening[];
  rooms: RoomZone[];
}

const T = 0.022; // Standard architectural wall thickness

const RAW_DESIGNS: Record<InbuiltPresetKey, InbuiltDesign> = {
  APARTMENT: {
    key: 'APARTMENT',
    shortLabel: '2BHK Home',
    name: '2BHK Modern Apartment',
    widthFt: 36,
    lengthFt: 27,
    walls: [
      // Outer perimeter (south has main entry door gap 0.22..0.31)
      { x1: 0.04, z1: 0.04, x2: 0.96, z2: 0.04, thickness: T },
      { x1: 0.04, z1: 0.04, x2: 0.04, z2: 0.96, thickness: T },
      { x1: 0.96, z1: 0.04, x2: 0.96, z2: 0.96, thickness: T },
      { x1: 0.04, z1: 0.96, x2: 0.22, z2: 0.96, thickness: T },
      { x1: 0.31, z1: 0.96, x2: 0.96, z2: 0.96, thickness: T },

      // Center vertical spine x = 0.52 (doorways to Master 0.20..0.30, Bath 0.575..0.665, Bed 2 0.78..0.87)
      { x1: 0.52, z1: 0.04, x2: 0.52, z2: 0.20, thickness: T },
      { x1: 0.52, z1: 0.30, x2: 0.52, z2: 0.575, thickness: T },
      { x1: 0.52, z1: 0.665, x2: 0.52, z2: 0.78, thickness: T },
      { x1: 0.52, z1: 0.87, x2: 0.52, z2: 0.96, thickness: T },

      // Living / Kitchen partial divider z = 0.56 (wide open arch 0.16..0.40)
      { x1: 0.04, z1: 0.56, x2: 0.16, z2: 0.56, thickness: T },
      { x1: 0.40, z1: 0.56, x2: 0.52, z2: 0.56, thickness: T },

      // Right wing horizontal dividers (z = 0.48 with doorway to Study 0.79..0.87, and z = 0.68)
      { x1: 0.52, z1: 0.48, x2: 0.79, z2: 0.48, thickness: T },
      { x1: 0.87, z1: 0.48, x2: 0.96, z2: 0.48, thickness: T },
      { x1: 0.52, z1: 0.68, x2: 0.96, z2: 0.68, thickness: T },

      // Bath / Study divider x = 0.72
      { x1: 0.72, z1: 0.48, x2: 0.72, z2: 0.68, thickness: T }
    ],
    openings: [
      { kind: 'door', x1: 0.22, z1: 0.96, x2: 0.31, z2: 0.96, thickness: T },
      { kind: 'door', x1: 0.52, z1: 0.20, x2: 0.52, z2: 0.30, thickness: T },
      { kind: 'door', x1: 0.52, z1: 0.575, x2: 0.52, z2: 0.665, thickness: T },
      { kind: 'door', x1: 0.52, z1: 0.78, x2: 0.52, z2: 0.87, thickness: T },
      { kind: 'door', x1: 0.79, z1: 0.48, x2: 0.87, z2: 0.48, thickness: T },
      // Panoramic windows
      { kind: 'window', x1: 0.18, z1: 0.04, x2: 0.38, z2: 0.04, thickness: T },
      { kind: 'window', x1: 0.66, z1: 0.04, x2: 0.84, z2: 0.04, thickness: T },
      { kind: 'window', x1: 0.04, z1: 0.18, x2: 0.04, z2: 0.40, thickness: T },
      { kind: 'window', x1: 0.04, z1: 0.68, x2: 0.04, z2: 0.86, thickness: T },
      { kind: 'window', x1: 0.96, z1: 0.16, x2: 0.96, z2: 0.36, thickness: T },
      { kind: 'window', x1: 0.96, z1: 0.74, x2: 0.96, z2: 0.90, thickness: T },
      { kind: 'window', x1: 0.66, z1: 0.96, x2: 0.84, z2: 0.96, thickness: T }
    ],
    rooms: [
      { id: 1, label: 'Living Room', x: 0.04, z: 0.04, width: 0.48, depth: 0.52, areaRatio: 0.25, kind: 'living' },
      { id: 2, label: 'Kitchen & Dining', x: 0.04, z: 0.56, width: 0.48, depth: 0.40, areaRatio: 0.19, kind: 'kitchen' },
      { id: 3, label: 'Master Bedroom', x: 0.52, z: 0.04, width: 0.44, depth: 0.44, areaRatio: 0.19, kind: 'bedroom' },
      { id: 4, label: 'Bathroom', x: 0.52, z: 0.48, width: 0.20, depth: 0.20, areaRatio: 0.04, kind: 'bath' },
      { id: 5, label: 'Study Nook', x: 0.72, z: 0.48, width: 0.24, depth: 0.20, areaRatio: 0.05, kind: 'study' },
      { id: 6, label: 'Bedroom 2', x: 0.52, z: 0.68, width: 0.44, depth: 0.28, areaRatio: 0.12, kind: 'bedroom' }
    ]
  },

  VILLA: {
    key: 'VILLA',
    shortLabel: 'Villa',
    name: 'Luxury Sunlit Villa',
    widthFt: 44,
    lengthFt: 32,
    walls: [
      // Outer perimeter (grand front entrance gap 0.46..0.54 at z = 0.04)
      { x1: 0.04, z1: 0.04, x2: 0.46, z2: 0.04, thickness: T },
      { x1: 0.54, z1: 0.04, x2: 0.96, z2: 0.04, thickness: T },
      { x1: 0.04, z1: 0.04, x2: 0.04, z2: 0.96, thickness: T },
      { x1: 0.96, z1: 0.04, x2: 0.96, z2: 0.96, thickness: T },
      { x1: 0.04, z1: 0.96, x2: 0.96, z2: 0.96, thickness: T },

      // Living / Kitchen wide open arch at x = 0.50 (open 0.18..0.38)
      { x1: 0.50, z1: 0.04, x2: 0.50, z2: 0.18, thickness: T },
      { x1: 0.50, z1: 0.38, x2: 0.50, z2: 0.50, thickness: T },

      // Horizontal wing divider z = 0.50 (doorways to Master 0.18..0.27, Study 0.48..0.55, Guest 0.74..0.83)
      { x1: 0.04, z1: 0.50, x2: 0.18, z2: 0.50, thickness: T },
      { x1: 0.27, z1: 0.50, x2: 0.48, z2: 0.50, thickness: T },
      { x1: 0.55, z1: 0.50, x2: 0.74, z2: 0.50, thickness: T },
      { x1: 0.83, z1: 0.50, x2: 0.96, z2: 0.50, thickness: T },

      // Lower wing vertical walls x = 0.42 & x = 0.60 (Bath doorway from Master 0.42 z=0.76..0.84)
      { x1: 0.42, z1: 0.50, x2: 0.42, z2: 0.76, thickness: T },
      { x1: 0.42, z1: 0.84, x2: 0.42, z2: 0.96, thickness: T },
      { x1: 0.60, z1: 0.50, x2: 0.60, z2: 0.96, thickness: T },

      // Study / Bath divider z = 0.72
      { x1: 0.42, z1: 0.72, x2: 0.60, z2: 0.72, thickness: T }
    ],
    openings: [
      { kind: 'door', x1: 0.46, z1: 0.04, x2: 0.54, z2: 0.04, thickness: T },
      { kind: 'door', x1: 0.18, z1: 0.50, x2: 0.27, z2: 0.50, thickness: T },
      { kind: 'door', x1: 0.48, z1: 0.50, x2: 0.55, z2: 0.50, thickness: T },
      { kind: 'door', x1: 0.74, z1: 0.50, x2: 0.83, z2: 0.50, thickness: T },
      { kind: 'door', x1: 0.42, z1: 0.76, x2: 0.42, z2: 0.84, thickness: T },
      // Grand villa windows
      { kind: 'window', x1: 0.16, z1: 0.04, x2: 0.36, z2: 0.04, thickness: T },
      { kind: 'window', x1: 0.64, z1: 0.04, x2: 0.84, z2: 0.04, thickness: T },
      { kind: 'window', x1: 0.04, z1: 0.16, x2: 0.04, z2: 0.38, thickness: T },
      { kind: 'window', x1: 0.04, z1: 0.62, x2: 0.04, z2: 0.84, thickness: T },
      { kind: 'window', x1: 0.96, z1: 0.16, x2: 0.96, z2: 0.38, thickness: T },
      { kind: 'window', x1: 0.96, z1: 0.62, x2: 0.96, z2: 0.84, thickness: T },
      { kind: 'window', x1: 0.14, z1: 0.96, x2: 0.32, z2: 0.96, thickness: T },
      { kind: 'window', x1: 0.68, z1: 0.96, x2: 0.86, z2: 0.96, thickness: T }
    ],
    rooms: [
      { id: 1, label: 'Grand Living', x: 0.04, z: 0.04, width: 0.46, depth: 0.46, areaRatio: 0.21, kind: 'living' },
      { id: 2, label: 'Kitchen & Dining', x: 0.50, z: 0.04, width: 0.46, depth: 0.46, areaRatio: 0.21, kind: 'kitchen' },
      { id: 3, label: 'Master Suite', x: 0.04, z: 0.50, width: 0.38, depth: 0.46, areaRatio: 0.17, kind: 'bedroom' },
      { id: 4, label: 'Home Office', x: 0.42, z: 0.50, width: 0.18, depth: 0.22, areaRatio: 0.04, kind: 'study' },
      { id: 5, label: 'Luxury Bath', x: 0.42, z: 0.72, width: 0.18, depth: 0.24, areaRatio: 0.04, kind: 'bath' },
      { id: 6, label: 'Guest Suite', x: 0.60, z: 0.50, width: 0.36, depth: 0.46, areaRatio: 0.17, kind: 'bedroom' }
    ]
  },

  STUDIO: {
    key: 'STUDIO',
    shortLabel: 'Studio Loft',
    name: 'Open Studio Loft',
    widthFt: 28,
    lengthFt: 22,
    walls: [
      // Perimeter with entry door gap 0.18..0.28 at south
      { x1: 0.05, z1: 0.05, x2: 0.95, z2: 0.05, thickness: T },
      { x1: 0.05, z1: 0.05, x2: 0.05, z2: 0.95, thickness: T },
      { x1: 0.95, z1: 0.05, x2: 0.95, z2: 0.95, thickness: T },
      { x1: 0.05, z1: 0.95, x2: 0.18, z2: 0.95, thickness: T },
      { x1: 0.28, z1: 0.95, x2: 0.95, z2: 0.95, thickness: T },

      // Partial loft screen between Living & Bed Alcove x = 0.56
      { x1: 0.56, z1: 0.05, x2: 0.56, z2: 0.26, thickness: T },
      { x1: 0.56, z1: 0.46, x2: 0.56, z2: 0.60, thickness: T },

      // Bathroom enclosure bottom-right (x = 0.64, z = 0.60 with door 0.72..0.82)
      { x1: 0.64, z1: 0.60, x2: 0.64, z2: 0.95, thickness: T },
      { x1: 0.64, z1: 0.60, x2: 0.72, z2: 0.60, thickness: T },
      { x1: 0.82, z1: 0.60, x2: 0.95, z2: 0.60, thickness: T }
    ],
    openings: [
      { kind: 'door', x1: 0.18, z1: 0.95, x2: 0.28, z2: 0.95, thickness: T },
      { kind: 'door', x1: 0.72, z1: 0.60, x2: 0.82, z2: 0.60, thickness: T },
      { kind: 'window', x1: 0.18, z1: 0.05, x2: 0.42, z2: 0.05, thickness: T },
      { kind: 'window', x1: 0.68, z1: 0.05, x2: 0.86, z2: 0.05, thickness: T },
      { kind: 'window', x1: 0.05, z1: 0.22, x2: 0.05, z2: 0.48, thickness: T },
      { kind: 'window', x1: 0.95, z1: 0.22, x2: 0.95, z2: 0.46, thickness: T }
    ],
    rooms: [
      { id: 1, label: 'Living Lounge', x: 0.05, z: 0.05, width: 0.51, depth: 0.55, areaRatio: 0.28, kind: 'living' },
      { id: 2, label: 'Sleeping Alcove', x: 0.56, z: 0.05, width: 0.39, depth: 0.55, areaRatio: 0.21, kind: 'bedroom' },
      { id: 3, label: 'Kitchenette', x: 0.05, z: 0.60, width: 0.59, depth: 0.35, areaRatio: 0.21, kind: 'kitchen' },
      { id: 4, label: 'Bathroom', x: 0.64, z: 0.60, width: 0.31, depth: 0.35, areaRatio: 0.11, kind: 'bath' }
    ]
  },

  THREE_BHK: {
    key: 'THREE_BHK',
    shortLabel: '3BHK Family',
    name: '3BHK Family Residence',
    widthFt: 44,
    lengthFt: 30,
    walls: [
      // Perimeter with entry door 0.22..0.30 at south
      { x1: 0.04, z1: 0.04, x2: 0.96, z2: 0.04, thickness: T },
      { x1: 0.04, z1: 0.04, x2: 0.04, z2: 0.96, thickness: T },
      { x1: 0.96, z1: 0.04, x2: 0.96, z2: 0.96, thickness: T },
      { x1: 0.04, z1: 0.96, x2: 0.22, z2: 0.96, thickness: T },
      { x1: 0.30, z1: 0.96, x2: 0.96, z2: 0.96, thickness: T },

      // Main spine x = 0.48 (doors to Master 0.16..0.24, Bed 2 0.48..0.56, Bed 3 0.78..0.86)
      { x1: 0.48, z1: 0.04, x2: 0.48, z2: 0.16, thickness: T },
      { x1: 0.48, z1: 0.24, x2: 0.48, z2: 0.48, thickness: T },
      { x1: 0.48, z1: 0.56, x2: 0.48, z2: 0.78, thickness: T },
      { x1: 0.48, z1: 0.86, x2: 0.48, z2: 0.96, thickness: T },

      // Living / Kitchen open arch at z = 0.54
      { x1: 0.04, z1: 0.54, x2: 0.16, z2: 0.54, thickness: T },
      { x1: 0.38, z1: 0.54, x2: 0.48, z2: 0.54, thickness: T },

      // Right wing horizontal dividers z = 0.38 and z = 0.68 (Bath door from Bed 2 at x = 0.74)
      { x1: 0.48, z1: 0.38, x2: 0.96, z2: 0.38, thickness: T },
      { x1: 0.48, z1: 0.68, x2: 0.96, z2: 0.68, thickness: T },
      { x1: 0.74, z1: 0.38, x2: 0.74, z2: 0.48, thickness: T },
      { x1: 0.74, z1: 0.57, x2: 0.74, z2: 0.68, thickness: T }
    ],
    openings: [
      { kind: 'door', x1: 0.22, z1: 0.96, x2: 0.30, z2: 0.96, thickness: T },
      { kind: 'door', x1: 0.48, z1: 0.16, x2: 0.48, z2: 0.24, thickness: T },
      { kind: 'door', x1: 0.48, z1: 0.48, x2: 0.48, z2: 0.56, thickness: T },
      { kind: 'door', x1: 0.48, z1: 0.78, x2: 0.48, z2: 0.86, thickness: T },
      { kind: 'door', x1: 0.74, z1: 0.48, x2: 0.74, z2: 0.57, thickness: T },
      { kind: 'window', x1: 0.16, z1: 0.04, x2: 0.36, z2: 0.04, thickness: T },
      { kind: 'window', x1: 0.62, z1: 0.04, x2: 0.84, z2: 0.04, thickness: T },
      { kind: 'window', x1: 0.04, z1: 0.18, x2: 0.04, z2: 0.38, thickness: T },
      { kind: 'window', x1: 0.04, z1: 0.66, x2: 0.04, z2: 0.84, thickness: T },
      { kind: 'window', x1: 0.96, z1: 0.14, x2: 0.96, z2: 0.30, thickness: T },
      { kind: 'window', x1: 0.96, z1: 0.74, x2: 0.96, z2: 0.90, thickness: T },
      { kind: 'window', x1: 0.62, z1: 0.96, x2: 0.84, z2: 0.96, thickness: T }
    ],
    rooms: [
      { id: 1, label: 'Living Room', x: 0.04, z: 0.04, width: 0.44, depth: 0.50, areaRatio: 0.22, kind: 'living' },
      { id: 2, label: 'Kitchen & Dining', x: 0.04, z: 0.54, width: 0.44, depth: 0.42, areaRatio: 0.18, kind: 'kitchen' },
      { id: 3, label: 'Master Bedroom', x: 0.48, z: 0.04, width: 0.48, depth: 0.34, areaRatio: 0.16, kind: 'bedroom' },
      { id: 4, label: 'Bedroom 2', x: 0.48, z: 0.38, width: 0.26, depth: 0.30, areaRatio: 0.08, kind: 'bedroom' },
      { id: 5, label: 'Bathroom', x: 0.74, z: 0.38, width: 0.22, depth: 0.30, areaRatio: 0.07, kind: 'bath' },
      { id: 6, label: 'Bedroom 3', x: 0.48, z: 0.68, width: 0.48, depth: 0.28, areaRatio: 0.13, kind: 'bedroom' }
    ]
  }
};

export const INBUILT_PRESETS: InbuiltDesign[] = Object.values(RAW_DESIGNS);

export function getInbuiltDesign(key: InbuiltPresetKey): InbuiltDesign {
  return RAW_DESIGNS[key];
}

export function renderDesignBlueprintDataUrl(design: Pick<InbuiltDesign, 'widthFt' | 'lengthFt' | 'walls' | 'openings' | 'rooms'>): string {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = Math.round((960 * design.lengthFt) / Math.max(1, design.widthFt));
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);

  // Subtle architectural grid
  ctx.strokeStyle = '#f1f5f9';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Room labels & dimensions
  for (const r of design.rooms) {
    const area = roomClearArea(r);
    const cx = (area.x + area.width / 2) * w;
    const cy = (area.z + area.depth / 2) * h;
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 16px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(r.label.toUpperCase(), cx, cy);
    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 12px Inter, system-ui, sans-serif';
    ctx.fillText(`${Math.round(r.width * design.widthFt)}' × ${Math.round(r.depth * design.lengthFt)}'`, cx, cy + 18);
  }

  // Walls
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 10;
  ctx.lineCap = 'square';
  for (const wall of design.walls) {
    ctx.beginPath();
    ctx.moveTo(wall.x1 * w, wall.z1 * h);
    ctx.lineTo(wall.x2 * w, wall.z2 * h);
    ctx.stroke();
  }

  // Doors & Windows
  for (const op of design.openings) {
    ctx.strokeStyle = op.kind === 'door' ? '#f59e0b' : '#38bdf8';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(op.x1 * w, op.z1 * h);
    ctx.lineTo(op.x2 * w, op.z2 * h);
    ctx.stroke();
  }

  return canvas.toDataURL('image/png');
}
