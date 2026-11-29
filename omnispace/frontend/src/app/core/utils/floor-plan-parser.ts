import { FloorPlanWall } from '../models/design-project.model';

export interface ParsedFloorPlan {
  walls: FloorPlanWall[];
  suggestedWidthFt: number;
  suggestedLengthFt: number;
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

interface GridRun {
  start: number;
  end: number;
  bandStart: number;
  bandEnd: number;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function mergeAdjacentBands(runs: GridRun[], minSpan: number): GridRun[] {
  if (!runs.length) return [];
  const merged: GridRun[] = [];
  for (const run of runs) {
    if (run.end - run.start + 1 < minSpan) continue;
    const match = merged.find(
      m =>
        m.bandEnd === run.bandStart - 1 &&
        Math.abs(m.start - run.start) <= 2 &&
        Math.abs(m.end - run.end) <= 2
    );
    if (match) {
      match.start = Math.min(match.start, run.start);
      match.end = Math.max(match.end, run.end);
      match.bandEnd = run.bandEnd;
    } else {
      merged.push({ ...run });
    }
  }
  return merged;
}

export function extractWallsFromGrid(
  dark: Uint8Array,
  cols: number,
  rows: number,
  maxWalls = 240
): FloorPlanWall[] {
  const minRun = Math.max(3, Math.round(Math.min(cols, rows) * 0.035));
  const rawHoriz: GridRun[] = [];

  for (let r = 0; r < rows; r++) {
    let c = 0;
    while (c < cols) {
      if (!dark[r * cols + c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < cols && dark[r * cols + c]) c++;
      const end = c - 1;
      if (end - start + 1 >= minRun) {
        rawHoriz.push({ start, end, bandStart: r, bandEnd: r });
      }
    }
  }

  const horizRuns = mergeAdjacentBands(rawHoriz, minRun);
  const consumed = new Uint8Array(cols * rows);
  for (const h of horizRuns) {
    for (let r = h.bandStart; r <= h.bandEnd; r++) {
      for (let c = h.start; c <= h.end; c++) {
        consumed[r * cols + c] = 1;
      }
    }
  }

  const rawVert: GridRun[] = [];
  for (let c = 0; c < cols; c++) {
    let r = 0;
    while (r < rows) {
      const idx = r * cols + c;
      if (!dark[idx] || consumed[idx]) {
        r++;
        continue;
      }
      const start = r;
      while (r < rows && dark[r * cols + c]) r++;
      const end = r - 1;
      if (end - start + 1 >= minRun) {
        rawVert.push({ start, end, bandStart: c, bandEnd: c });
      }
    }
  }

  const vertRuns = mergeAdjacentBands(rawVert, minRun);
  const walls: FloorPlanWall[] = [];

  for (const h of horizRuns) {
    const zCenter = ((h.bandStart + h.bandEnd + 1) / 2) / rows;
    const thickness = clamp((h.bandEnd - h.bandStart + 1) / rows, 0.012, 0.08);
    walls.push({
      x1: clamp(h.start / cols, 0, 1),
      z1: clamp(zCenter, 0, 1),
      x2: clamp((h.end + 1) / cols, 0, 1),
      z2: clamp(zCenter, 0, 1),
      thickness
    });
  }

  for (const v of vertRuns) {
    const xCenter = ((v.bandStart + v.bandEnd + 1) / 2) / cols;
    const thickness = clamp((v.bandEnd - v.bandStart + 1) / cols, 0.012, 0.08);
    walls.push({
      x1: clamp(xCenter, 0, 1),
      z1: clamp(v.start / rows, 0, 1),
      x2: clamp(xCenter, 0, 1),
      z2: clamp((v.end + 1) / rows, 0, 1),
      thickness
    });
  }

  return walls
    .sort((a, b) => Math.hypot(b.x2 - b.x1, b.z2 - b.z1) - Math.hypot(a.x2 - a.x1, a.z2 - a.z1))
    .slice(0, maxWalls);
}

export async function parseFloorPlanDataUrl(
  dataUrl: string,
  threshold = 140
): Promise<ParsedFloorPlan> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Failed to load floor plan image'));
    img.src = dataUrl;
  });

  const maxGrid = 112;
  const scale = Math.min(1, maxGrid / Math.max(img.width, img.height));
  const cols = Math.max(16, Math.round(img.width * scale));
  const rows = Math.max(16, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cols, rows);
  ctx.drawImage(img, 0, 0, cols, rows);

  const pixels = ctx.getImageData(0, 0, cols, rows).data;
  const rawDark = new Uint8Array(cols * rows);
  for (let i = 0; i < cols * rows; i++) {
    const p = i * 4;
    const alpha = pixels[p + 3];
    if (alpha < 80) continue;
    const lum = 0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2];
    if (lum < threshold) rawDark[i] = 1;
  }

  // Filter isolated single-pixel text/noise speckles
  const cleanDark = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      if (!rawDark[idx]) continue;
      let neighbors = 0;
      if (c > 0 && rawDark[idx - 1]) neighbors++;
      if (c < cols - 1 && rawDark[idx + 1]) neighbors++;
      if (r > 0 && rawDark[idx - cols]) neighbors++;
      if (r < rows - 1 && rawDark[idx + cols]) neighbors++;
      if (neighbors >= 1) cleanDark[idx] = 1;
    }
  }

  const walls = extractWallsFromGrid(cleanDark, cols, rows);
  const baseScale = 36;
  const ratio = img.width / Math.max(1, img.height);
  const suggestedWidthFt = clamp(
    Math.round((ratio >= 1 ? baseScale : baseScale * ratio) * 2) / 2,
    12,
    60
  );
  const suggestedLengthFt = clamp(
    Math.round((ratio >= 1 ? baseScale / ratio : baseScale) * 2) / 2,
    12,
    60
  );

  return { walls, suggestedWidthFt, suggestedLengthFt };
}
