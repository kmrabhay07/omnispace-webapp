import * as THREE from 'three';
import { RoomZone } from '../../core/utils/plan-geometry';
import { FurnishingStyle } from './scene/furniture-models';
import { GardenStyle } from './scene/garden';
import { HouseStyle } from './scene/house';
import { ModelKind } from './scene/room-layout';

export interface HouseTheme {
  name: string;
  swatch: string;
  wall: string;
  night: boolean;
  sky: { top: string; middle: string; horizon: string; clouds: number };
  sun: { color: number; strength: number };
  house: HouseStyle;
  furnishing: FurnishingStyle;
  garden: GardenStyle;
}

export type HouseThemeKey = 'NATURAL' | 'MEDITERRANEAN' | 'NORDIC' | 'NIGHT';

/** Colours that tell room types apart in lists and on the small plan. */
export const ROOM_COLORS: Record<RoomZone['kind'], string> = {
  living: '#f59e0b', bedroom: '#a78bfa', kitchen: '#34d399', study: '#fb7185', bath: '#22d3ee', hall: '#94a3b8'
};

const DAY_SKY = { top: '#2f74bd', middle: '#8fbfe6', horizon: '#e3edf2', clouds: 0.85 };

export const HOUSE_THEMES: Record<HouseThemeKey, HouseTheme> = {
  NATURAL: {
    name: 'Natural Oak',
    swatch: 'linear-gradient(135deg, #c79a6b, #f3eee4, #7d8b74)',
    wall: '#F4F0E8',
    night: false,
    sky: DAY_SKY,
    sun: { color: 0xfff1dc, strength: 3.4 },
    house: {
      facade: 0xf1ede4, frame: 0x2d2f31, cut: 0x46484a, door: 0xb99b78, frontDoor: 0x6d5240, skirting: 0xfaf8f3, curtain: 0xe9e2d3, bathTile: 0xeef1ee,
      floors: {
        living: { surface: 'planks', color: 0xc8ab88 }, bedroom: { surface: 'planks', color: 0xc8ab88 }, study: { surface: 'planks', color: 0xc8ab88 }, hall: { surface: 'planks', color: 0xc8ab88 },
        kitchen: { surface: 'tiles', color: 0xe4ddd1 }, bath: { surface: 'tiles', color: 0xc9cdca }
      }
    },
    furnishing: { timber: 0xab8c6b, darkTimber: 0x574639, sofa: 0xb9b2a6, accent: 0x74836b, linen: 0xf3eee3, bedding: 0xa9b3a4, rug: 0xc9bda8, cabinet: 0xf0ede5, worktop: 0xf4f1ea, metal: 0x3a3a3a },
    garden: { lawn: 0x74805a, leaves: 0x6d7f56, paving: 0xc9c5bc }
  },
  MEDITERRANEAN: {
    name: 'Warm Villa',
    swatch: 'linear-gradient(135deg, #b8653b, #f0dcc0, #3f7d85)',
    wall: '#F6EADA',
    night: false,
    sky: { top: '#2b6fc0', middle: '#93c1e4', horizon: '#f3e6d3', clouds: 0.5 },
    sun: { color: 0xffe3bd, strength: 3.8 },
    house: {
      facade: 0xeadbc5, frame: 0x5c4130, cut: 0x94705c, door: 0x8d6040, frontDoor: 0x35696f, skirting: 0xf8efe2, curtain: 0xf3e6d0, bathTile: 0xb8d3d2,
      floors: {
        living: { surface: 'tiles', color: 0xbd9378 }, bedroom: { surface: 'planks', color: 0xa67f60 }, study: { surface: 'planks', color: 0xa67f60 }, hall: { surface: 'tiles', color: 0xbd9378 },
        kitchen: { surface: 'tiles', color: 0xbd9378 }, bath: { surface: 'tiles', color: 0xe2d2ba }
      }
    },
    furnishing: { timber: 0x846349, darkTimber: 0x4c3222, sofa: 0xe7d8c0, accent: 0xa9694a, linen: 0xf8efdf, bedding: 0x5f8f93, rug: 0xb9714c, cabinet: 0x6f8f8a, worktop: 0xf3e9d9, metal: 0x4a3a2c },
    garden: { lawn: 0x85895c, leaves: 0x7b845a, paving: 0xd8bf9e }
  },
  NORDIC: {
    name: 'Nordic Light',
    swatch: 'linear-gradient(135deg, #e8d5b7, #ffffff, #6b8ba4)',
    wall: '#F8F8F6',
    night: false,
    sky: { top: '#5b8fbd', middle: '#b3cfe2', horizon: '#eef2f3', clouds: 1 },
    sun: { color: 0xfff7ea, strength: 3 },
    house: {
      facade: 0x55606a, frame: 0xf4f4f2, cut: 0x3a3f44, door: 0xf1f0ec, frontDoor: 0xc99a5f, skirting: 0xffffff, curtain: 0xf5f5f2, bathTile: 0xf6f7f7,
      floors: {
        living: { surface: 'planks', color: 0xe0cdb2 }, bedroom: { surface: 'planks', color: 0xe0cdb2 }, study: { surface: 'planks', color: 0xe0cdb2 }, hall: { surface: 'planks', color: 0xe0cdb2 },
        kitchen: { surface: 'planks', color: 0xe0cdb2 }, bath: { surface: 'tiles', color: 0x9aa3a8 }
      }
    },
    furnishing: { timber: 0xcfb796, darkTimber: 0x33363a, sofa: 0x8b97a2, accent: 0x53718a, linen: 0xfafaf7, bedding: 0xd5dce1, rug: 0xdcdcd6, cabinet: 0xffffff, worktop: 0xe9e9e6, metal: 0x24262a },
    garden: { lawn: 0x707f5e, leaves: 0x647659, paving: 0xbfc3c4 }
  },
  NIGHT: {
    name: 'Evening Lights',
    swatch: 'linear-gradient(135deg, #14203a, #6b4a86, #f3b76b)',
    wall: '#EFE7DB',
    night: true,
    sky: { top: '#070d1f', middle: '#1f2b4d', horizon: '#6a5470', clouds: 0.12 },
    sun: { color: 0x93a9dc, strength: 0.5 },
    house: {
      facade: 0xd8d2c8, frame: 0x222427, cut: 0x2d2f33, door: 0x9b704a, frontDoor: 0x5d3b27, skirting: 0xf5f0e7, curtain: 0xd9cdb9, bathTile: 0xdfe5e4,
      floors: {
        living: { surface: 'planks', color: 0x9b7758 }, bedroom: { surface: 'planks', color: 0x9b7758 }, study: { surface: 'planks', color: 0x9b7758 }, hall: { surface: 'planks', color: 0x9b7758 },
        kitchen: { surface: 'tiles', color: 0xcfc6b8 }, bath: { surface: 'tiles', color: 0xa7abab }
      }
    },
    furnishing: { timber: 0x89684c, darkTimber: 0x3b2a1f, sofa: 0x5b6474, accent: 0xa9793f, linen: 0xeae2d3, bedding: 0x56617a, rug: 0x9d8c78, cabinet: 0x3e4a4d, worktop: 0xe9e3d8, metal: 0xa98f63 },
    garden: { lawn: 0x5b6a4c, leaves: 0x5a6a4e, paving: 0xa7a5a2 }
  }
};

export function createRoomLabelSprite(label: string, dims: string, accentHex: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 112;
  const ctx = canvas.getContext('2d')!;
  ctx.shadowColor = 'rgba(15, 23, 42, 0.35)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.beginPath();
  ctx.roundRect(12, 12, 360, 84, 18);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.roundRect(28, 30, 7, 48, 4);
  ctx.fill();
  ctx.fillStyle = '#1e293b';
  ctx.font = '600 29px Inter, system-ui, sans-serif';
  ctx.fillText(label, 50, 50, 305);
  ctx.fillStyle = '#64748b';
  ctx.font = '500 22px Inter, system-ui, sans-serif';
  ctx.fillText(dims, 50, 80, 305);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false }));
  sprite.scale.set(4.4, 1.28, 1);
  return sprite;
}

/** Furniture people add by hand uses the same models as the automatic furnishing. */
export const CUSTOM_MODELS: Record<CustomFurnitureKind, ModelKind> = {
  sofa: 'sofa', tv: 'media', bed: 'bed', dining: 'dining', desk: 'desk', wardrobe: 'wardrobe', coffee: 'coffee', lamp: 'lamp', plant: 'plant'
};

export type CustomFurnitureKind =
  | 'sofa'
  | 'tv'
  | 'bed'
  | 'dining'
  | 'desk'
  | 'wardrobe'
  | 'coffee'
  | 'lamp'
  | 'plant';

export interface CustomFurnitureItem {
  id: string;
  kind: CustomFurnitureKind;
  name: string;
  x: number;
  z: number;
  rotation: number;
  color: string;
  widthFt: number;
  depthFt: number;
}

export const FURNITURE_PALETTE: {
  kind: CustomFurnitureKind;
  name: string;
  icon: string;
  defaultColor: string;
  widthFt: number;
  depthFt: number;
  studioId: string;
  category: string;
}[] = [
  { kind: 'sofa', name: 'Sofa', icon: 'fa-couch', defaultColor: '#8b97a2', widthFt: 6.4, depthFt: 3.1, studioId: 'sofa-1', category: 'Living Room' },
  { kind: 'tv', name: 'TV & Unit', icon: 'fa-tv', defaultColor: '#8c5f3d', widthFt: 5.4, depthFt: 1.4, studioId: 'decor-1', category: 'Living Room' },
  { kind: 'bed', name: 'Queen Bed', icon: 'fa-bed', defaultColor: '#a9b3a4', widthFt: 5.4, depthFt: 6.9, studioId: 'bed-1', category: 'Bedroom' },
  { kind: 'dining', name: 'Dining Set', icon: 'fa-utensils', defaultColor: '#74836b', widthFt: 4.4, depthFt: 6, studioId: 'table-1', category: 'Kitchen' },
  { kind: 'desk', name: 'Study Desk', icon: 'fa-laptop', defaultColor: '#b98a5c', widthFt: 4.6, depthFt: 4.6, studioId: 'desk-1', category: 'Office' },
  { kind: 'wardrobe', name: 'Wardrobe', icon: 'fa-door-closed', defaultColor: '#f0ede5', widthFt: 4.8, depthFt: 2, studioId: 'decor-1', category: 'Bedroom' },
  { kind: 'coffee', name: 'Coffee Table', icon: 'fa-mug-hot', defaultColor: '#b98a5c', widthFt: 3.6, depthFt: 1.9, studioId: 'table-1', category: 'Living Room' },
  { kind: 'lamp', name: 'Floor Lamp', icon: 'fa-lightbulb', defaultColor: '#ffe2b0', widthFt: 1.4, depthFt: 1.4, studioId: 'decor-1', category: 'Lighting' },
  { kind: 'plant', name: 'Plant', icon: 'fa-seedling', defaultColor: '#4c7a45', widthFt: 1.7, depthFt: 1.7, studioId: 'decor-1', category: 'Decor' }
];
