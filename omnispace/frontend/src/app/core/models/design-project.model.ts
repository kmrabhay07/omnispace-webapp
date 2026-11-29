import { PlacedFurniture } from './furniture-item.model';

export interface FloorPlanWall {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  thickness: number;
}

export interface DesignProject {
  unitSystem?: 'ft' | 'm';
  snapMode?: 'off' | 'grid' | 'wall' | 'objects';
  snapStep?: number;
  id?: string;
  version?: number;
  ceilingHeight?: number;
  name: string;
  userId?: string;
  propertyId?: string;
  roomWidth: number;
  roomHeight: number;
  roomShape: 'RECTANGLE' | 'L_SHAPED';
  wallColor: string;
  floorColor: string;
  floorTexture: 'WOOD' | 'TILE' | 'CARPET' | 'CONCRETE';
  placedFurniture: PlacedFurniture[];
  roomPhoto?: string;
  floorPlanImage?: string;
  floorPlanOpacity?: number;
  floorPlanWalls?: FloorPlanWall[];
  createdAt?: string;
  updatedAt?: string;
}
