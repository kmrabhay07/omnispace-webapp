export interface FurnitureItem {
  id: string;
  modelUrl?: string;
  name: string;
  category: 'Living Room' | 'Bedroom' | 'Kitchen' | 'Bathroom' | 'Office' | 'Decor';
  iconSvg: string;
  defaultWidth: number;   // in feet/canvas relative units
  defaultHeight: number;  // in feet/canvas relative units
  defaultColor?: string;
  description?: string;
  price?: number;
}

export interface PlacedFurniture {
  locked?: boolean;
  hidden?: boolean;
  instanceId: string;
  furnitureId: string;
  name: string;
  category: string;
  /** Which 3D model the 2D to 3D studio draws for this item. */
  modelKind?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number; // angle in degrees (0, 90, 180, 270)
  color: string;
  viewMode: 'TOP_DOWN' | 'FRONT';
  iconSvg?: string;
  imageData?: string;
}
