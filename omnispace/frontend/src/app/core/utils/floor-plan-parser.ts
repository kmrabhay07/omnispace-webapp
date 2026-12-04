import { FloorPlanWall } from '../models/design-project.model';

export interface RoomZone {
  id: number;
  label: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  areaRatio: number;
  kind: 'living' | 'bedroom' | 'kitchen' | 'bath' | 'study';
}

export interface FloorPlanOpening {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  kind: 'door' | 'window';
  thickness: number;
}

export interface ParsedFloorPlan {
  walls: FloorPlanWall[];
  rooms: RoomZone[];
  openings: FloorPlanOpening[];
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

function mergeCollinearWalls(walls: FloorPlanWall[]): FloorPlanWall[] {
  const horiz = walls
    .filter(w => Math.abs(w.z2 - w.z1) <= Math.abs(w.x2 - w.x1))
    .map(w => ({ min: Math.min(w.x1, w.x2), max: Math.max(w.x1, w.x2), pos: (w.z1 + w.z2) / 2, t: w.thickness }))
    .sort((a, b) => a.pos - b.pos || a.min - b.min);
  const vert = walls
    .filter(w => Math.abs(w.x2 - w.x1) < Math.abs(w.z2 - w.z1))
    .map(w => ({ min: Math.min(w.z1, w.z2), max: Math.max(w.z1, w.z2), pos: (w.x1 + w.x2) / 2, t: w.thickness }))
    .sort((a, b) => a.pos - b.pos || a.min - b.min);

  const mergeAxis = (list: { min: number; max: number; pos: number; t: number }[]) => {
    const out: { min: number; max: number; pos: number; t: number }[] = [];
    for (const seg of list) {
      const hit = out.find(o => Math.abs(o.pos - seg.pos) <= 0.016 && seg.min <= o.max + 0.02 && seg.max >= o.min - 0.02);
      if (hit) {
        hit.min = Math.min(hit.min, seg.min);
        hit.max = Math.max(hit.max, seg.max);
        hit.pos = (hit.pos + seg.pos) / 2;
        hit.t = Math.max(hit.t, seg.t);
      } else {
        out.push({ ...seg });
      }
    }
    return out;
  };

  return [
    ...mergeAxis(horiz).map(h => ({ x1: h.min, z1: h.pos, x2: h.max, z2: h.pos, thickness: h.t })),
    ...mergeAxis(vert).map(v => ({ x1: v.pos, z1: v.min, x2: v.pos, z2: v.max, thickness: v.t }))
  ];
}

export function extractWallsFromGrid(
  dark: Uint8Array,
  cols: number,
  rows: number,
  maxWalls = 240
): FloorPlanWall[] {
  const minRun = Math.max(3, Math.round(Math.min(cols, rows) * 0.025));

  // Bridge 1-cell gaps along horizontal & vertical lines caused by anti-aliasing/JPEG
  const bridged = new Uint8Array(dark);
  for (let r = 0; r < rows; r++) {
    for (let c = 1; c < cols - 1; c++) {
      const i = r * cols + c;
      if (!dark[i] && dark[i - 1] && dark[i + 1]) bridged[i] = 1;
    }
  }
  for (let c = 0; c < cols; c++) {
    for (let r = 1; r < rows - 1; r++) {
      const i = r * cols + c;
      if (!dark[i] && dark[i - cols] && dark[i + cols]) bridged[i] = 1;
    }
  }

  const rawHoriz: GridRun[] = [];
  for (let r = 0; r < rows; r++) {
    let c = 0;
    while (c < cols) {
      if (!bridged[r * cols + c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < cols && bridged[r * cols + c]) c++;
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
      if (!bridged[r * cols + c]) {
        r++;
        continue;
      }
      const start = r;
      let nonConsumed = 0;
      while (r < rows && bridged[r * cols + c]) {
        if (!consumed[r * cols + c]) nonConsumed++;
        r++;
      }
      const end = r - 1;
      if (end - start + 1 >= minRun && nonConsumed >= Math.max(2, minRun - 2)) {
        rawVert.push({ start, end, bandStart: c, bandEnd: c });
      }
    }
  }

  const vertRuns = mergeAdjacentBands(rawVert, minRun);
  const walls: FloorPlanWall[] = [];

  for (const h of horizRuns) {
    const zCenter = ((h.bandStart + h.bandEnd + 1) / 2) / rows;
    const thickness = clamp((h.bandEnd - h.bandStart + 1) / rows, 0.014, 0.06);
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
    const thickness = clamp((v.bandEnd - v.bandStart + 1) / cols, 0.014, 0.06);
    walls.push({
      x1: clamp(xCenter, 0, 1),
      z1: clamp(v.start / rows, 0, 1),
      x2: clamp(xCenter, 0, 1),
      z2: clamp((v.end + 1) / rows, 0, 1),
      thickness
    });
  }

  return mergeCollinearWalls(walls)
    .sort((a, b) => Math.hypot(b.x2 - b.x1, b.z2 - b.z1) - Math.hypot(a.x2 - a.x1, a.z2 - a.z1))
    .slice(0, maxWalls);
}

export function detectRoomZones(
  dark: Uint8Array,
  cols: number,
  rows: number
): RoomZone[] {
  const visited = new Uint8Array(cols * rows);
  const queue = new Int32Array(cols * rows);
  const totalCells = cols * rows;
  const rawBoxes: { minC: number; maxC: number; minR: number; maxR: number; count: number }[] = [];

  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      const startIdx = r * cols + c;
      if (dark[startIdx] || visited[startIdx]) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = startIdx;
      visited[startIdx] = 1;

      let minC = c, maxC = c, minR = r, maxR = r, touchesBorder = false;
      while (head < tail) {
        const idx = queue[head++];
        const cr = Math.floor(idx / cols);
        const cc = idx % cols;
        if (cr === 0 || cr === rows - 1 || cc === 0 || cc === cols - 1) touchesBorder = true;
        if (cc < minC) minC = cc;
        if (cc > maxC) maxC = cc;
        if (cr < minR) minR = cr;
        if (cr > maxR) maxR = cr;

        const neighbors = [idx - 1, idx + 1, idx - cols, idx + cols];
        for (const n of neighbors) {
          if (n >= 0 && n < totalCells && !dark[n] && !visited[n]) {
            visited[n] = 1;
            queue[tail++] = n;
          }
        }
      }

      const areaRatio = tail / totalCells;
      if (!touchesBorder && areaRatio >= 0.018 && areaRatio <= 0.65) {
        rawBoxes.push({ minC, maxC, minR, maxR, count: tail });
      }
    }
  }

  rawBoxes.sort((a, b) => b.count - a.count);
  const kinds: RoomZone['kind'][] = ['living', 'bedroom', 'kitchen', 'study', 'bath', 'bedroom'];
  const labels: Record<RoomZone['kind'], string> = {
    living: 'Living Room',
    bedroom: 'Bedroom',
    kitchen: 'Kitchen & Dining',
    study: 'Study / Lounge',
    bath: 'Bath'
  };

  return rawBoxes.slice(0, 10).map((b, i) => {
    const kind = i === 0 ? 'living' : b.count / totalCells < 0.075 ? 'bath' : kinds[i % kinds.length];
    return {
      id: i + 1,
      label: labels[kind],
      x: b.minC / cols,
      z: b.minR / rows,
      width: (b.maxC - b.minC + 1) / cols,
      depth: (b.maxR - b.minR + 1) / rows,
      areaRatio: b.count / totalCells,
      kind
    };
  });
}

export async function parseFloorPlanDataUrl(
  dataUrl: string,
  threshold = 165
): Promise<ParsedFloorPlan> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Failed to load floor plan image'));
    img.src = dataUrl;
  });

  // Render at high resolution first so 1-2px thin architectural walls are not blurred out
  const srcScale = Math.min(1, 640 / Math.max(img.width, img.height));
  const srcW = Math.max(32, Math.round(img.width * srcScale));
  const srcH = Math.max(32, Math.round(img.height * srcScale));
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const sctx = srcCanvas.getContext('2d');
  if (!sctx) throw new Error('Canvas 2D unavailable');
  sctx.fillStyle = '#ffffff';
  sctx.fillRect(0, 0, srcW, srcH);
  sctx.drawImage(img, 0, 0, srcW, srcH);
  const srcPixels = sctx.getImageData(0, 0, srcW, srcH).data;

  const maxGrid = 156;
  const gridScale = Math.min(1, maxGrid / Math.max(img.width, img.height));
  const cols = Math.max(16, Math.round(img.width * gridScale));
  const rows = Math.max(16, Math.round(img.height * gridScale));

  // Min-luminance pooling: if any pixel in a cell's source block is dark, mark cell dark
  const rawDark = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const sy0 = Math.floor((r * srcH) / rows);
    const sy1 = Math.max(sy0 + 1, Math.floor(((r + 1) * srcH) / rows));
    for (let c = 0; c < cols; c++) {
      const sx0 = Math.floor((c * srcW) / cols);
      const sx1 = Math.max(sx0 + 1, Math.floor(((c + 1) * srcW) / cols));
      let minLum = 255;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const p = (sy * srcW + sx) * 4;
          if (srcPixels[p + 3] < 80) continue;
          const lum = 0.299 * srcPixels[p] + 0.587 * srcPixels[p + 1] + 0.114 * srcPixels[p + 2];
          if (lum < minLum) minLum = lum;
        }
      }
      if (minLum < threshold) rawDark[r * cols + c] = 1;
    }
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
  const rooms = detectRoomZones(cleanDark, cols, rows);
  const openings = detectOpenings(walls);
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

  return { walls, rooms, openings, suggestedWidthFt, suggestedLengthFt };
}

export function detectOpenings(walls: FloorPlanWall[]): FloorPlanOpening[] {
  const openings: FloorPlanOpening[] = [];
  const horiz = walls
    .filter(w => Math.abs(w.z1 - w.z2) < 0.02)
    .map(w => ({ ...w, minX: Math.min(w.x1, w.x2), maxX: Math.max(w.x1, w.x2), z: (w.z1 + w.z2) / 2 }));
  const vert = walls
    .filter(w => Math.abs(w.x1 - w.x2) < 0.02)
    .map(w => ({ ...w, minZ: Math.min(w.z1, w.z2), maxZ: Math.max(w.z1, w.z2), x: (w.x1 + w.x2) / 2 }));

  // Detect horizontal doorway gaps between collinear wall segments
  for (let i = 0; i < horiz.length; i++) {
    for (let j = i + 1; j < horiz.length; j++) {
      const a = horiz[i], b = horiz[j];
      if (Math.abs(a.z - b.z) > 0.025) continue;
      if (a.maxX - a.minX < 0.06 || b.maxX - b.minX < 0.06) continue;
      const left = a.minX < b.minX ? a : b;
      const right = a.minX < b.minX ? b : a;
      const gap = right.minX - left.maxX;
      if (gap >= 0.04 && gap <= 0.12) {
        const z = (left.z + right.z) / 2;
        openings.push({ x1: left.maxX, z1: z, x2: right.minX, z2: z, kind: 'door', thickness: Math.max(left.thickness, right.thickness) });
      }
    }
  }

  // Detect vertical doorway gaps between collinear wall segments
  for (let i = 0; i < vert.length; i++) {
    for (let j = i + 1; j < vert.length; j++) {
      const a = vert[i], b = vert[j];
      if (Math.abs(a.x - b.x) > 0.025) continue;
      if (a.maxZ - a.minZ < 0.06 || b.maxZ - b.minZ < 0.06) continue;
      const top = a.minZ < b.minZ ? a : b;
      const bot = a.minZ < b.minZ ? b : a;
      const gap = bot.minZ - top.maxZ;
      if (gap >= 0.04 && gap <= 0.12) {
        const x = (top.x + bot.x) / 2;
        openings.push({ x1: x, z1: top.maxZ, x2: x, z2: bot.minZ, kind: 'door', thickness: Math.max(top.thickness, bot.thickness) });
      }
    }
  }

  // Place panoramic windows on long perimeter walls
  for (const w of horiz) {
    const len = w.maxX - w.minX;
    if ((w.z < 0.12 || w.z > 0.88) && len > 0.26) {
      const mid = (w.minX + w.maxX) / 2;
      const halfWin = Math.min(0.11, len * 0.22);
      openings.push({ x1: mid - halfWin, z1: w.z, x2: mid + halfWin, z2: w.z, kind: 'window', thickness: w.thickness });
    }
  }
  for (const w of vert) {
    const len = w.maxZ - w.minZ;
    if ((w.x < 0.12 || w.x > 0.88) && len > 0.26) {
      const mid = (w.minZ + w.maxZ) / 2;
      const halfWin = Math.min(0.11, len * 0.22);
      openings.push({ x1: w.x, z1: mid - halfWin, x2: w.x, z2: mid + halfWin, kind: 'window', thickness: w.thickness });
    }
  }

  return openings;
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
