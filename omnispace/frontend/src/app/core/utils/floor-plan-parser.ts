import { FloorPlanWall } from '../models/design-project.model';
import { FloorPlanOpening, RoomZone } from './plan-geometry';
import { vectorizePlan } from './plan-vectorizer';

export type { FloorPlanOpening, RoomZone } from './plan-geometry';

export interface ParsedFloorPlan {
  walls: FloorPlanWall[];
  rooms: RoomZone[];
  openings: FloorPlanOpening[];
  suggestedWidthFt: number;
  suggestedLengthFt: number;
  /** Darkness level that was used to tell walls from paper. */
  threshold: number;
  scaledFromDoors: boolean;
  /** The part of the picture the walls refer to: just the building, without margins. */
  image: string;
}

export async function compressImageBlob(
  file: Blob,
  maxDim = 1000
): Promise<{ data: string; width: number; height: number }> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('Choose a JPG, PNG or WebP image smaller than 10 MB.');
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Could not load image.'));
      img.src = url;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/webp', 0.8);
    if (data.length > 700000) throw new Error('Image too large');
    return { data, width: img.width, height: img.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function readClipboardImage(): Promise<Blob | null> {
  if (!navigator.clipboard?.read) return null;
  const items = await navigator.clipboard.read();
  for (const item of items) {
    const imgType = item.types.find(t => ['image/png', 'image/jpeg', 'image/webp'].includes(t));
    if (imgType) return await item.getType(imgType);
  }
  return null;
}

export function extractClipboardImageFromEvent(event: ClipboardEvent): File | null {
  const items = event.clipboardData?.items;
  if (!items) return null;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.kind === 'file' && ['image/png', 'image/jpeg', 'image/webp'].includes(item.type)) {
      return item.getAsFile();
    }
  }
  return null;
}

/**
 * Reads walls, doors, windows and rooms from a floor plan picture.
 * Without a threshold the best one for this drawing is found automatically.
 */
export async function parseFloorPlanDataUrl(dataUrl: string, threshold?: number): Promise<ParsedFloorPlan> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Failed to load floor plan image'));
    img.src = dataUrl;
  });

  // Small pictures are enlarged too, so that thin interior walls stay several pixels wide.
  const scale = Math.min(3, 800 / Math.max(img.width, img.height));
  const W = Math.max(32, Math.round(img.width * scale)), H = Math.max(32, Math.round(img.height * scale));
  const ctx = drawing(W, H);
  ctx.drawImage(img, 0, 0, W, H);
  const plan = vectorizePlan(ctx.getImageData(0, 0, W, H).data, W, H, threshold);

  const { crop } = plan;
  const cw = Math.max(1, Math.round(crop.width * img.width)), ch = Math.max(1, Math.round(crop.height * img.height));
  const cropped = drawing(cw, ch);
  cropped.drawImage(img, crop.x * img.width, crop.y * img.height, cw, ch, 0, 0, cw, ch);

  return {
    walls: plan.walls,
    rooms: plan.rooms,
    openings: plan.openings,
    suggestedWidthFt: plan.widthFt,
    suggestedLengthFt: plan.lengthFt,
    threshold: plan.threshold,
    scaledFromDoors: plan.scaledFromDoors,
    image: cropped.canvas.toDataURL('image/webp', 0.8)
  };
}

function drawing(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  return ctx;
}

export function generateSampleFloorPlanDataUrl(preset: 'APARTMENT' | 'VILLA' | 'STUDIO'): string {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 480;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);

  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 14;
  ctx.lineCap = 'square';

  const wall = (x1: number, y1: number, x2: number, y2: number) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  };

  // Outer perimeter with front entrance gap
  wall(36, 36, 604, 36);
  wall(604, 36, 604, 444);
  wall(36, 444, 260, 444);
  wall(340, 444, 604, 444);
  wall(36, 36, 36, 444);

  if (preset === 'APARTMENT') {
    // Living / Kitchen / 2 Bedrooms / Bath with doorways
    wall(340, 36, 340, 175);
    wall(340, 235, 340, 444);
    wall(36, 220, 160, 220);
    wall(230, 220, 340, 220);
    wall(340, 250, 460, 250);
    wall(530, 250, 604, 250);
  } else if (preset === 'VILLA') {
    // Grand Living + Master Suite + Study + Kitchen + Bath
    wall(240, 36, 240, 150);
    wall(240, 215, 240, 444);
    wall(430, 36, 430, 200);
    wall(430, 265, 430, 444);
    wall(36, 260, 130, 260);
    wall(190, 260, 240, 260);
    wall(430, 230, 510, 230);
    wall(570, 230, 604, 230);
  } else {
    // Open Studio Loft with Bath & Kitchenette partition
    wall(420, 36, 420, 180);
    wall(420, 240, 420, 280);
    wall(420, 280, 500, 280);
    wall(565, 280, 604, 280);
  }

  return c.toDataURL('image/png');
}
