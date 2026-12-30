import type { FloorPlanOpening, RoomZone } from '../utils/plan-geometry';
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
  floorPlanOpenings?: FloorPlanOpening[];
  floorPlanRooms?: RoomZone[];
  /** The plan image is a picture the user uploaded, not a drawing made from the walls. */
  floorPlanFromPicture?: boolean;
  /** Interior style; missing on designs saved before doors, windows and rooms were kept. */
  houseTheme?: string;
  autoFurnish?: boolean;
  createdAt?: string;
  updatedAt?: string;
}
