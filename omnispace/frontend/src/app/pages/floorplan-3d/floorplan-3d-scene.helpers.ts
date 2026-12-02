import * as THREE from 'three';
import { FloorPlanWall } from '../../core/models/design-project.model';
import { FloorPlanOpening, RoomZone } from '../../core/utils/floor-plan-parser';

export interface RoomPalette {
  floor: number;
  accent: number;
  hex: string;
}

export interface HouseTheme {
  name: string;
  swatch: string;
  sky: number;
  floor: number;
  wall: string;
  trim: number;
  baseboard: number;
  lawn: number;
  rooms: Record<RoomZone['kind'], RoomPalette>;
}

export const HOUSE_THEMES: Record<'VIBRANT' | 'MEDITERRANEAN' | 'NORDIC' | 'NIGHT', HouseTheme> = {
  VIBRANT: {
    name: 'Vibrant Dollhouse',
    swatch: 'linear-gradient(135deg, #f97316, #ec4899, #8b5cf6)',
    sky: 0xdbeafe,
    floor: 0xe6ccb2,
    wall: '#FFF8F0',
    trim: 0xfb923c,
    baseboard: 0xfed7aa,
    lawn: 0x6ee7b7,
    rooms: {
      living: { floor: 0xfde68a, accent: 0xf97316, hex: '#fbbf24' },
      bedroom: { floor: 0xddd6fe, accent: 0x8b5cf6, hex: '#a78bfa' },
      kitchen: { floor: 0xbbf7d0, accent: 0x10b981, hex: '#34d399' },
      study: { floor: 0xfecdd3, accent: 0xf43f5e, hex: '#fb7185' },
      bath: { floor: 0xa5f3fc, accent: 0x06b6d4, hex: '#22d3ee' }
    }
  },
  MEDITERRANEAN: {
    name: 'Warm Sunlit Villa',
    swatch: 'linear-gradient(135deg, #ea580c, #eab308, #14b8a6)',
    sky: 0xfef3c7,
    floor: 0xd9b99b,
    wall: '#FEF2E4',
    trim: 0xc2410c,
    baseboard: 0xfdba74,
    lawn: 0x86efac,
    rooms: {
      living: { floor: 0xfed7aa, accent: 0xea580c, hex: '#fb923c' },
      bedroom: { floor: 0xfef08a, accent: 0xca8a04, hex: '#facc15' },
      kitchen: { floor: 0x99f6e4, accent: 0x0d9488, hex: '#2dd4bf' },
      study: { floor: 0xfecaca, accent: 0xdc2626, hex: '#f87171' },
      bath: { floor: 0xbae6fd, accent: 0x0284c7, hex: '#38bdf8' }
    }
  },
  NORDIC: {
    name: 'Nordic Pastel',
    swatch: 'linear-gradient(135deg, #60a5fa, #34d399, #a78bfa)',
    sky: 0xe0f2fe,
    floor: 0xe5d3b3,
    wall: '#F8FAFC',
    trim: 0x64748b,
    baseboard: 0xe2e8f0,
    lawn: 0xa7f3d0,
    rooms: {
      living: { floor: 0xdbeafe, accent: 0x3b82f6, hex: '#60a5fa' },
      bedroom: { floor: 0xe9d5ff, accent: 0x9333ea, hex: '#c084fc' },
      kitchen: { floor: 0xd1fae5, accent: 0x059669, hex: '#34d399' },
      study: { floor: 0xfce7f3, accent: 0xdb2777, hex: '#f472b6' },
      bath: { floor: 0xcffafe, accent: 0x0891b2, hex: '#22d3ee' }
    }
  },
  NIGHT: {
    name: 'Twilight Lounge',
    swatch: 'linear-gradient(135deg, #1e1b4b, #7c3aed, #ec4899)',
    sky: 0x0f172a,
    floor: 0x334155,
    wall: '#E2E8F0',
    trim: 0x8b5cf6,
    baseboard: 0x475569,
    lawn: 0x1e293b,
    rooms: {
      living: { floor: 0x4c1d95, accent: 0xa855f7, hex: '#a855f7' },
      bedroom: { floor: 0x312e81, accent: 0x6366f1, hex: '#818cf8' },
      kitchen: { floor: 0x064e3b, accent: 0x10b981, hex: '#34d399' },
      study: { floor: 0x831843, accent: 0xec4899, hex: '#f472b6' },
      bath: { floor: 0x164e63, accent: 0x06b6d4, hex: '#22d3ee' }
    }
  }
};

export function createPlankFloorTexture(baseHex: number, repeatX = 6, repeatY = 6): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const col = new THREE.Color(baseHex);
  const r = Math.round(col.r * 255);
  const g = Math.round(col.g * 255);
  const b = Math.round(col.b * 255);

  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.fillRect(0, 0, 256, 256);

  const plankH = 32;
  for (let row = 0; row < 8; row++) {
    const shade = (row % 3 - 1) * 8;
    ctx.fillStyle = `rgba(${shade > 0 ? 255 : 0},${shade > 0 ? 255 : 0},${shade > 0 ? 255 : 0},${Math.abs(shade) / 255})`;
    ctx.fillRect(0, row * plankH, 256, plankH);

    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, row * plankH);
    ctx.lineTo(256, row * plankH);
    ctx.stroke();

    const offset = (row % 2) * 128 + 40;
    ctx.beginPath();
    ctx.moveTo(offset % 256, row * plankH);
    ctx.lineTo(offset % 256, (row + 1) * plankH);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createTileFloorTexture(baseHex: number, repeatX = 4, repeatY = 4): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const col = new THREE.Color(baseHex);
  ctx.fillStyle = `rgb(${Math.round(col.r * 255)},${Math.round(col.g * 255)},${Math.round(col.b * 255)})`;
  ctx.fillRect(0, 0, 128, 128);

  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 128; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 128);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(128, i);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Splits wall segments wherever a window opening sits on them so window glass
 * is genuinely transparent rather than occluded by a solid wall box.
 */
export function splitWallsAroundWindows(
  walls: FloorPlanWall[],
  openings: FloorPlanOpening[]
): FloorPlanWall[] {
  const windows = openings.filter(op => op.kind === 'window');
  if (!windows.length) return walls;

  const result: FloorPlanWall[] = [];
  for (const w of walls) {
    const isHoriz = Math.abs(w.z2 - w.z1) <= Math.abs(w.x2 - w.x1);
    const wStart = isHoriz ? Math.min(w.x1, w.x2) : Math.min(w.z1, w.z2);
    const wEnd = isHoriz ? Math.max(w.x1, w.x2) : Math.max(w.z1, w.z2);
    const wPos = isHoriz ? (w.z1 + w.z2) / 2 : (w.x1 + w.x2) / 2;

    const cuts = windows
      .filter(win => {
        const winHoriz = Math.abs(win.z2 - win.z1) <= Math.abs(win.x2 - win.x1);
        if (winHoriz !== isHoriz) return false;
        const winPos = winHoriz ? (win.z1 + win.z2) / 2 : (win.x1 + win.x2) / 2;
        if (Math.abs(winPos - wPos) > 0.02) return false;
        const s = winHoriz ? Math.min(win.x1, win.x2) : Math.min(win.z1, win.z2);
        const e = winHoriz ? Math.max(win.x1, win.x2) : Math.max(win.z1, win.z2);
        return e > wStart + 0.005 && s < wEnd - 0.005;
      })
      .map(win => ({
        s: Math.max(wStart, isHoriz ? Math.min(win.x1, win.x2) : Math.min(win.z1, win.z2)),
        e: Math.min(wEnd, isHoriz ? Math.max(win.x1, win.x2) : Math.max(win.z1, win.z2))
      }))
      .sort((a, b) => a.s - b.s);

    if (!cuts.length) {
      result.push(w);
      continue;
    }

    let cursor = wStart;
    for (const cut of cuts) {
      if (cut.s - cursor > 0.01) {
        result.push(
          isHoriz
            ? { x1: cursor, z1: w.z1, x2: cut.s, z2: w.z2, thickness: w.thickness }
            : { x1: w.x1, z1: cursor, x2: w.x2, z2: cut.s, thickness: w.thickness }
        );
      }
      cursor = Math.max(cursor, cut.e);
    }
    if (wEnd - cursor > 0.01) {
      result.push(
        isHoriz
          ? { x1: cursor, z1: w.z1, x2: wEnd, z2: w.z2, thickness: w.thickness }
          : { x1: w.x1, z1: cursor, x2: w.x2, z2: wEnd, thickness: w.thickness }
      );
    }
  }
  return result;
}

export function createRoomLabelSprite(label: string, dims: string, accentHex: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
  ctx.beginPath();
  ctx.roundRect(8, 12, 304, 72, 36);
  ctx.fill();

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.arc(38, 48, 9, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 24px Inter, system-ui, sans-serif';
  ctx.fillText(label, 58, 44);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '600 18px Inter, system-ui, sans-serif';
  ctx.fillText(dims, 58, 68);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(4.8, 1.45, 1);
  return sprite;
}

export function buildOpening3D(
  op: FloorPlanOpening,
  w: number,
  l: number,
  h: number,
  wallMat: THREE.Material,
  capMat: THREE.Material,
  baseMat: THREE.Material,
  showSwingArc: boolean
): THREE.Group | null {
  const ox1 = (op.x1 - 0.5) * w;
  const oz1 = (op.z1 - 0.5) * l;
  const ox2 = (op.x2 - 0.5) * w;
  const oz2 = (op.z2 - 0.5) * l;
  const len = Math.hypot(ox2 - ox1, oz2 - oz1);
  if (len < 0.8) return null;

  const minDim = Math.min(w, l);
  const thick = Math.max(0.32, op.thickness * minDim);
  const angle = -Math.atan2(oz2 - oz1, ox2 - ox1);
  const group = new THREE.Group();
  group.position.set((ox1 + ox2) / 2, 0, (oz1 + oz2) / 2);
  group.rotation.y = angle;

  const woodFrame = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.48 });

  if (op.kind === 'door') {
    const doorH = Math.min(h * 0.84, 6.8);
    const jambGeo = new THREE.BoxGeometry(0.18, doorH, thick + 0.1);
    const leftJamb = new THREE.Mesh(jambGeo, woodFrame);
    leftJamb.position.set(-len / 2 + 0.09, doorH / 2, 0);
    const rightJamb = leftJamb.clone();
    rightJamb.position.x = len / 2 - 0.09;
    group.add(leftJamb, rightJamb);

    const threshold = new THREE.Mesh(
      new THREE.BoxGeometry(len, 0.05, thick + 0.12),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.4, roughness: 0.35 })
    );
    threshold.position.set(0, 0.025, 0);
    group.add(threshold);

    if (h > doorH + 0.2) {
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(len, h - doorH, thick), wallMat);
      lintel.position.set(0, doorH + (h - doorH) / 2, 0);
      lintel.castShadow = true;
      group.add(lintel);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(len, 0.14, thick + 0.08), capMat);
      cap.position.set(0, h + 0.07, 0);
      group.add(cap);
    }

    const leafGroup = new THREE.Group();
    leafGroup.position.set(-len / 2 + 0.14, 0, 0);
    leafGroup.rotation.y = 0.65;
    const leafW = Math.max(1.2, len - 0.28);
    const leafMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.42 });
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, doorH - 0.08, 0.14), leafMat);
    leaf.position.set(leafW / 2, (doorH - 0.08) / 2, 0);
    leaf.castShadow = true;

    const insetPanel = new THREE.Mesh(
      new THREE.BoxGeometry(leafW * 0.65, doorH * 0.36, 0.18),
      new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.5 })
    );
    insetPanel.position.set(leafW / 2, doorH * 0.65, 0);

    const knobMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.85, roughness: 0.2 });
    const knobFront = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.22), knobMat);
    knobFront.position.set(leafW - 0.26, doorH * 0.46, 0);
    leafGroup.add(leaf, insetPanel, knobFront);
    group.add(leafGroup);

    if (showSwingArc) {
      const arc = new THREE.Mesh(
        new THREE.RingGeometry(leafW * 0.94, leafW, 20, 1, 0, Math.PI * 0.42),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.32, side: THREE.DoubleSide })
      );
      arc.rotation.x = -Math.PI / 2;
      arc.position.set(-len / 2 + 0.14, 0.035, 0);
      group.add(arc);
    }
  } else {
    const sillY = Math.min(2.2, h * 0.33);
    const winH = Math.min(3.5, Math.max(1.3, h - sillY - 0.75));
    const topY = sillY + winH;

    // Under-sill wall & baseboard
    const underWall = new THREE.Mesh(new THREE.BoxGeometry(len, sillY, thick), wallMat);
    underWall.position.set(0, sillY / 2, 0);
    underWall.castShadow = true;
    underWall.receiveShadow = true;
    group.add(underWall);

    const base = new THREE.Mesh(new THREE.BoxGeometry(len, 0.24, thick + 0.06), baseMat);
    base.position.set(0, 0.12, 0);
    group.add(base);

    // Above-header wall & cap
    if (h > topY + 0.15) {
      const headerWall = new THREE.Mesh(new THREE.BoxGeometry(len, h - topY, thick), wallMat);
      headerWall.position.set(0, topY + (h - topY) / 2, 0);
      headerWall.castShadow = true;
      group.add(headerWall);
    }
    const cap = new THREE.Mesh(new THREE.BoxGeometry(len, 0.14, thick + 0.08), capMat);
    cap.position.set(0, h + 0.07, 0);
    group.add(cap);

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.3, metalness: 0.35 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.12,
      transparent: true,
      opacity: 0.34,
      roughness: 0.05,
      metalness: 0.25,
      depthWrite: false
    });

    const glass = new THREE.Mesh(new THREE.BoxGeometry(len - 0.18, winH - 0.1, 0.06), glassMat);
    glass.position.set(0, sillY + winH / 2, 0);
    group.add(glass);

    const sill = new THREE.Mesh(new THREE.BoxGeometry(len + 0.24, 0.15, thick + 0.34), woodFrame);
    sill.position.set(0, sillY, 0);
    sill.castShadow = true;
    const topBar = new THREE.Mesh(new THREE.BoxGeometry(len + 0.06, 0.14, thick + 0.16), frameMat);
    topBar.position.set(0, topY, 0);
    const sideGeo = new THREE.BoxGeometry(0.12, winH, thick + 0.14);
    const leftSide = new THREE.Mesh(sideGeo, frameMat);
    leftSide.position.set(-len / 2 + 0.06, sillY + winH / 2, 0);
    const rightSide = leftSide.clone();
    rightSide.position.x = len / 2 - 0.06;
    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.08, winH, thick + 0.1), frameMat);
    mullion.position.set(0, sillY + winH / 2, 0);
    group.add(sill, topBar, leftSide, rightSide, mullion);
  }

  return group;
}

export function addDetailedRoomFurniture(
  room: RoomZone,
  w: number,
  l: number,
  palette: RoomPalette,
  isNight: boolean,
  parent: THREE.Group
) {
  const rw = room.width * w;
  const rd = room.depth * l;
  const cx = (room.x + room.width / 2 - 0.5) * w;
  const cz = (room.z + room.depth / 2 - 0.5) * l;
  if (rw < 3 || rd < 3) return;

  const group = new THREE.Group();
  group.position.set(cx, 0, cz);

  // Woven area rug (skip giant rug in bathrooms)
  if (room.kind !== 'bath') {
    const rug = new THREE.Mesh(
      new THREE.BoxGeometry(rw * 0.62, 0.04, rd * 0.62),
      new THREE.MeshStandardMaterial({ color: palette.accent, roughness: 0.92 })
    );
    rug.position.y = 0.025;
    rug.receiveShadow = true;
    group.add(rug);
  }

  const woodMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.55 });
  const lightWoodMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.52 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.3 });
  const accentMat = new THREE.MeshStandardMaterial({ color: palette.accent, roughness: 0.6 });
  const creamMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.72 });

  if (room.kind === 'living') {
    const sofaW = Math.min(5.8, rw * 0.56);
    const sofaZ = -rd * 0.18;
    // Sofa base & backrest
    const seat = new THREE.Mesh(new THREE.BoxGeometry(sofaW, 0.85, 2.2), accentMat);
    seat.position.set(0, 0.55, sofaZ);
    seat.castShadow = true;
    const back = new THREE.Mesh(new THREE.BoxGeometry(sofaW, 1.35, 0.45), accentMat);
    back.position.set(0, 1.25, sofaZ - 0.88);
    back.castShadow = true;
    const armGeo = new THREE.BoxGeometry(0.4, 1.15, 2.2);
    const armL = new THREE.Mesh(armGeo, accentMat);
    armL.position.set(-sofaW / 2 + 0.2, 0.95, sofaZ);
    const armR = armL.clone();
    armR.position.x = sofaW / 2 - 0.2;
    group.add(seat, back, armL, armR);

    // Throw pillows
    const pillowGeo = new THREE.BoxGeometry(0.75, 0.65, 0.35);
    const pilL = new THREE.Mesh(pillowGeo, creamMat);
    pilL.position.set(-sofaW * 0.32, 1.25, sofaZ - 0.5);
    pilL.rotation.z = 0.14;
    const pilR = pilL.clone();
    pilR.position.x = sofaW * 0.32;
    pilR.rotation.z = -0.14;
    group.add(pilL, pilR);

    // Coffee table with legs + decor tray
    const tableTop = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.14, 1.5), lightWoodMat);
    tableTop.position.set(0, 0.95, rd * 0.1);
    tableTop.castShadow = true;
    group.add(tableTop);
    const legGeo = new THREE.CylinderGeometry(0.06, 0.05, 0.9, 8);
    for (const [lx, lz] of [[-1.15, -0.55], [1.15, -0.55], [-1.15, 0.55], [1.15, 0.55]]) {
      const leg = new THREE.Mesh(legGeo, metalMat);
      leg.position.set(lx, 0.45, rd * 0.1 + lz);
      group.add(leg);
    }
    const book = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.09, 0.48), whiteMat);
    book.position.set(-0.35, 1.07, rd * 0.1);
    book.rotation.y = 0.2;
    group.add(book);

    // TV console on opposite side
    if (rd > 4.2) {
      const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(Math.min(4.2, rw * 0.45), 1.0, 0.9), woodMat);
      consoleBox.position.set(0, 0.5, rd * 0.34);
      consoleBox.castShadow = true;
      const tv = new THREE.Mesh(
        new THREE.BoxGeometry(2.8, 1.6, 0.1),
        new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x1e293b, emissiveIntensity: 0.4 })
      );
      tv.position.set(0, 1.9, rd * 0.35);
      group.add(consoleBox, tv);
    }

    // Floor lamp
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 4.3, 10), metalMat);
    pole.position.set(-rw * 0.31, 2.15, -rd * 0.25);
    const shade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.72, 0.95, 14),
      new THREE.MeshStandardMaterial({ color: 0xfde68a, emissive: 0xf59e0b, emissiveIntensity: isNight ? 0.9 : 0.35 })
    );
    shade.position.set(-rw * 0.31, 4.45, -rd * 0.25);
    group.add(pole, shade);
    if (isNight) {
      const warmPt = new THREE.PointLight(0xfbbf24, 1.2, 14);
      warmPt.position.set(-rw * 0.31, 4.1, -rd * 0.25);
      group.add(warmPt);
    }
  } else if (room.kind === 'bedroom') {
    const bedW = Math.min(4.8, rw * 0.54);
    const bedD = Math.min(5.8, rd * 0.54);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(bedW, 0.6, bedD), woodMat);
    frame.position.set(0, 0.35, 0);
    frame.castShadow = true;
    const headboard = new THREE.Mesh(new THREE.BoxGeometry(bedW + 0.2, 2.3, 0.28), woodMat);
    headboard.position.set(0, 1.15, -bedD / 2 + 0.14);
    headboard.castShadow = true;
    const mattress = new THREE.Mesh(new THREE.BoxGeometry(bedW - 0.25, 0.5, bedD - 0.3), whiteMat);
    mattress.position.set(0, 0.85, 0.05);
    const duvet = new THREE.Mesh(new THREE.BoxGeometry(bedW - 0.18, 0.42, bedD * 0.62), accentMat);
    duvet.position.set(0, 0.94, bedD * 0.16);
    duvet.castShadow = true;

    const pilGeo = new THREE.BoxGeometry(bedW * 0.36, 0.28, 0.9);
    const pilL = new THREE.Mesh(pilGeo, whiteMat);
    pilL.position.set(-bedW * 0.23, 1.18, -bedD * 0.26);
    const pilR = pilL.clone();
    pilR.position.x = bedW * 0.23;
    group.add(frame, headboard, mattress, duvet, pilL, pilR);

    if (rw > 6.2) {
      for (const side of [-1, 1]) {
        const ns = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.35, 1.1), lightWoodMat);
        ns.position.set(side * (bedW / 2 + 0.85), 0.68, -bedD / 2 + 0.6);
        ns.castShadow = true;
        const lamp = new THREE.Mesh(
          new THREE.ConeGeometry(0.32, 0.55, 10),
          new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xf59e0b, emissiveIntensity: isNight ? 0.85 : 0.3 })
        );
        lamp.position.set(side * (bedW / 2 + 0.85), 1.75, -bedD / 2 + 0.6);
        group.add(ns, lamp);
      }
    }
  } else if (room.kind === 'kitchen') {
    const cw = Math.min(5.4, rw * 0.62);
    const counter = new THREE.Mesh(new THREE.BoxGeometry(cw, 2.55, 1.8), whiteMat);
    counter.position.set(0, 1.28, -rd * 0.24);
    counter.castShadow = true;
    const top = new THREE.Mesh(new THREE.BoxGeometry(cw + 0.14, 0.16, 1.92), accentMat);
    top.position.set(0, 2.62, -rd * 0.24);
    const cooktop = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.05, 1.1), metalMat);
    cooktop.position.set(-cw * 0.22, 2.72, -rd * 0.24);
    const sink = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.06, 0.95), metalMat);
    sink.position.set(cw * 0.22, 2.71, -rd * 0.24);
    group.add(counter, top, cooktop, sink);

    // Dining table + 4 chairs
    const dw = Math.min(3.4, rw * 0.42);
    const dd = Math.min(2.2, rd * 0.28);
    const diningTop = new THREE.Mesh(new THREE.BoxGeometry(dw, 0.14, dd), lightWoodMat);
    diningTop.position.set(0, 2.1, rd * 0.18);
    diningTop.castShadow = true;
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.45, 2.05, 10), metalMat);
    ped.position.set(0, 1.02, rd * 0.18);
    group.add(diningTop, ped);

    for (const [cxOff, czOff] of [[-dw * 0.32, -dd * 0.68], [dw * 0.32, -dd * 0.68], [-dw * 0.32, dd * 0.68], [dw * 0.32, dd * 0.68]]) {
      const chairSeat = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.12, 0.85), accentMat);
      chairSeat.position.set(cxOff, 1.2, rd * 0.18 + czOff);
      const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.05, 0.1), accentMat);
      chairBack.position.set(cxOff, 1.75, rd * 0.18 + czOff + (czOff > 0 ? 0.38 : -0.38));
      group.add(chairSeat, chairBack);
    }
  } else if (room.kind === 'study') {
    const dw = Math.min(4.2, rw * 0.55);
    const deskTop = new THREE.Mesh(new THREE.BoxGeometry(dw, 0.14, 2.0), lightWoodMat);
    deskTop.position.set(0, 2.15, -rd * 0.08);
    deskTop.castShadow = true;
    group.add(deskTop);
    for (const sx of [-dw / 2 + 0.15, dw / 2 - 0.15]) {
      const frameLeg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.1, 1.8), metalMat);
      frameLeg.position.set(sx, 1.05, -rd * 0.08);
      group.add(frameLeg);
    }
    const monitor = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 1.1, 0.1),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x38bdf8, emissiveIntensity: 0.3 })
    );
    monitor.position.set(0, 2.95, -rd * 0.08 - 0.45);
    const chairSeat = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.15, 1.1), accentMat);
    chairSeat.position.set(0, 1.25, rd * 0.18);
    const chairBack = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.2, 0.15), accentMat);
    chairBack.position.set(0, 1.9, rd * 0.18 + 0.48);
    group.add(monitor, chairSeat, chairBack);
  } else {
    // Bathroom: vanity + sink + mirror, toilet (tank + bowl), bathmat & bathtub/shower
    const vw = Math.min(2.8, rw * 0.48);
    const vanity = new THREE.Mesh(new THREE.BoxGeometry(vw, 2.0, 1.35), whiteMat);
    vanity.position.set(-rw * 0.16, 1.0, -rd * 0.26);
    vanity.castShadow = true;
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.32, 0.2, 14), whiteMat);
    basin.position.set(-rw * 0.16, 2.08, -rd * 0.26);
    const faucet = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.35, 8), metalMat);
    faucet.position.set(-rw * 0.16, 2.25, -rd * 0.32);
    const mirror = new THREE.Mesh(
      new THREE.BoxGeometry(Math.min(2.2, rw * 0.38), 1.65, 0.08),
      new THREE.MeshStandardMaterial({ color: 0xbae6fd, metalness: 0.78, roughness: 0.08 })
    );
    mirror.position.set(-rw * 0.16, 3.3, -rd * 0.33);

    // Toilet (bowl + cistern tank)
    const toiletX = rw * 0.24;
    const toiletZ = -rd * 0.22;
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.34, 1.15, 14), whiteMat);
    bowl.position.set(toiletX, 0.58, toiletZ + 0.18);
    bowl.castShadow = true;
    const tank = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.15, 0.42), whiteMat);
    tank.position.set(toiletX, 1.35, toiletZ - 0.18);
    tank.castShadow = true;

    // Small bathmat
    const bathmat = new THREE.Mesh(
      new THREE.BoxGeometry(Math.min(2.2, rw * 0.4), 0.04, 1.2),
      accentMat
    );
    bathmat.position.set(-rw * 0.16, 0.03, -rd * 0.02);

    // Bathtub / shower enclosure
    const tubW = Math.min(3.8, rw * 0.58);
    const tubD = Math.min(2.1, rd * 0.32);
    const tub = new THREE.Mesh(new THREE.BoxGeometry(tubW, 1.1, tubD), whiteMat);
    tub.position.set(0, 0.55, rd * 0.24);
    tub.castShadow = true;
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(tubW - 0.35, tubD - 0.35),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.7 })
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, 1.12, rd * 0.24);

    group.add(vanity, basin, faucet, mirror, bowl, tank, bathmat, tub, water);
  }

  // Potted indoor plant in larger non-bath rooms
  if (room.kind !== 'bath' && rw > 5.2 && rd > 5.2) {
    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.3, 0.75, 12),
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.7 })
    );
    pot.position.set(rw * 0.33, 0.38, rd * 0.3);
    const leaves = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.72, 1),
      new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.68 })
    );
    leaves.position.set(rw * 0.33, 1.3, rd * 0.3);
    leaves.castShadow = true;
    group.add(pot, leaves);
  }

  parent.add(group);
}

export function addExteriorSite(w: number, l: number, lawnColor: number, parent: THREE.Group) {
  // Wide landscaped lawn
  const lawn = new THREE.Mesh(
    new THREE.PlaneGeometry(w + 26, l + 26),
    new THREE.MeshStandardMaterial({ color: lawnColor, roughness: 0.95 })
  );
  lawn.rotation.x = -Math.PI / 2;
  lawn.position.y = -0.36;
  lawn.receiveShadow = true;
  parent.add(lawn);

  // Architectural concrete foundation slab
  const slab = new THREE.Mesh(
    new THREE.BoxGeometry(w + 1.6, 0.36, l + 1.6),
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.85 })
  );
  slab.position.y = -0.19;
  slab.receiveShadow = true;
  slab.castShadow = true;
  parent.add(slab);

  // Front entry walkway stepping stones
  const stepMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.8 });
  for (let i = 0; i < 3; i++) {
    const stone = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 1.1), stepMat);
    stone.position.set(0, -0.32, l / 2 + 1.6 + i * 1.45);
    stone.receiveShadow = true;
    parent.add(stone);
  }

  // Stylized corner trees
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.85 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.78 });
  for (const [tx, tz] of [[-w / 2 - 3.2, -l / 2 - 2.6], [w / 2 + 3.2, -l / 2 - 2.8], [w / 2 + 3.4, l / 2 + 2.5]]) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 2.2, 8), trunkMat);
    trunk.position.set(tx, 0.7, tz);
    trunk.castShadow = true;
    const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(1.5, 1), leafMat);
    crown.position.set(tx, 2.6, tz);
    crown.castShadow = true;
    parent.add(trunk, crown);
  }
}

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
  { kind: 'sofa', name: 'Sofa', icon: 'fa-couch', defaultColor: '#f97316', widthFt: 6.0, depthFt: 2.4, studioId: 'sofa-1', category: 'Living Room' },
  { kind: 'tv', name: 'TV & Unit', icon: 'fa-tv', defaultColor: '#1e293b', widthFt: 4.5, depthFt: 1.2, studioId: 'decor-1', category: 'Living Room' },
  { kind: 'bed', name: 'Queen Bed', icon: 'fa-bed', defaultColor: '#8b5cf6', widthFt: 5.2, depthFt: 6.2, studioId: 'bed-1', category: 'Bedroom' },
  { kind: 'dining', name: 'Dining Set', icon: 'fa-utensils', defaultColor: '#10b981', widthFt: 4.2, depthFt: 3.2, studioId: 'table-1', category: 'Kitchen' },
  { kind: 'desk', name: 'Study Desk', icon: 'fa-laptop', defaultColor: '#3b82f6', widthFt: 4.4, depthFt: 2.2, studioId: 'desk-1', category: 'Office' },
  { kind: 'wardrobe', name: 'Wardrobe', icon: 'fa-door-closed', defaultColor: '#b45309', widthFt: 4.0, depthFt: 1.8, studioId: 'decor-1', category: 'Bedroom' },
  { kind: 'coffee', name: 'Coffee Table', icon: 'fa-mug-hot', defaultColor: '#d97706', widthFt: 3.0, depthFt: 1.8, studioId: 'table-1', category: 'Living Room' },
  { kind: 'lamp', name: 'Floor Lamp', icon: 'fa-lightbulb', defaultColor: '#f59e0b', widthFt: 1.4, depthFt: 1.4, studioId: 'decor-1', category: 'Lighting' },
  { kind: 'plant', name: 'Plant', icon: 'fa-seedling', defaultColor: '#16a34a', widthFt: 1.4, depthFt: 1.4, studioId: 'decor-1', category: 'Decor' }
];

export function buildStandaloneFurniture3D(
  item: CustomFurnitureItem,
  selected: boolean,
  isNight: boolean
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(item.x, 0, item.z);
  group.rotation.y = item.rotation;
  group.userData['customFurnitureId'] = item.id;

  const accentHex = parseInt(item.color.replace('#', '0x'), 16);
  const accentMat = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.58 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.55 });
  const lightWoodMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.5 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.42 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.3 });
  const creamMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.72 });

  if (item.kind === 'sofa') {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.85, 2.2), accentMat);
    seat.position.set(0, 0.55, 0);
    seat.castShadow = true;
    const back = new THREE.Mesh(new THREE.BoxGeometry(5.8, 1.35, 0.45), accentMat);
    back.position.set(0, 1.25, -0.88);
    back.castShadow = true;
    const armGeo = new THREE.BoxGeometry(0.42, 1.15, 2.2);
    const armL = new THREE.Mesh(armGeo, accentMat);
    armL.position.set(-2.69, 0.95, 0);
    const armR = armL.clone();
    armR.position.x = 2.69;
    const pilGeo = new THREE.BoxGeometry(0.75, 0.65, 0.35);
    const pilL = new THREE.Mesh(pilGeo, creamMat);
    pilL.position.set(-1.85, 1.25, -0.48);
    pilL.rotation.z = 0.14;
    const pilR = pilL.clone();
    pilR.position.x = 1.85;
    pilR.rotation.z = -0.14;
    group.add(seat, back, armL, armR, pilL, pilR);
  } else if (item.kind === 'tv') {
    const consoleBox = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.05, 1.05), woodMat);
    consoleBox.position.set(0, 0.525, 0);
    consoleBox.castShadow = true;
    const drawerTrim = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.7, 0.08), lightWoodMat);
    drawerTrim.position.set(0, 0.52, 0.53);
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.35, 0.35), metalMat);
    stand.position.set(0, 1.22, 0);
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.95, 0.12), metalMat);
    bezel.position.set(0, 2.35, 0);
    bezel.castShadow = true;
    const screen = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 1.75, 0.14),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x38bdf8, emissiveIntensity: 0.35 })
    );
    screen.position.set(0, 2.35, 0.02);
    group.add(consoleBox, drawerTrim, stand, bezel, screen);
  } else if (item.kind === 'bed') {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(5.0, 0.6, 6.0), woodMat);
    frame.position.set(0, 0.35, 0);
    frame.castShadow = true;
    const headboard = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.35, 0.28), woodMat);
    headboard.position.set(0, 1.18, -2.86);
    headboard.castShadow = true;
    const mattress = new THREE.Mesh(new THREE.BoxGeometry(4.75, 0.5, 5.7), whiteMat);
    mattress.position.set(0, 0.85, 0.05);
    const duvet = new THREE.Mesh(new THREE.BoxGeometry(4.82, 0.44, 3.7), accentMat);
    duvet.position.set(0, 0.94, 0.95);
    duvet.castShadow = true;
    const pilGeo = new THREE.BoxGeometry(1.8, 0.28, 0.9);
    const pilL = new THREE.Mesh(pilGeo, whiteMat);
    pilL.position.set(-1.15, 1.18, -1.65);
    const pilR = pilL.clone();
    pilR.position.x = 1.15;
    group.add(frame, headboard, mattress, duvet, pilL, pilR);
  } else if (item.kind === 'dining') {
    const top = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.14, 2.4), lightWoodMat);
    top.position.set(0, 2.1, 0);
    top.castShadow = true;
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.5, 2.05, 10), metalMat);
    ped.position.set(0, 1.02, 0);
    group.add(top, ped);
    for (const [cxOff, czOff] of [[-1.1, -1.55], [1.1, -1.55], [-1.1, 1.55], [1.1, 1.55]]) {
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.12, 0.85), accentMat);
      seat.position.set(cxOff, 1.2, czOff);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.05, 0.1), accentMat);
      back.position.set(cxOff, 1.75, czOff + (czOff > 0 ? 0.38 : -0.38));
      group.add(seat, back);
    }
  } else if (item.kind === 'desk') {
    const deskTop = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.14, 2.0), lightWoodMat);
    deskTop.position.set(0, 2.15, -0.2);
    deskTop.castShadow = true;
    group.add(deskTop);
    for (const sx of [-1.95, 1.95]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.1, 1.8), metalMat);
      leg.position.set(sx, 1.05, -0.2);
      group.add(leg);
    }
    const monitor = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 1.1, 0.1),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x38bdf8, emissiveIntensity: 0.32 })
    );
    monitor.position.set(0, 2.95, -0.65);
    const chairSeat = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.15, 1.1), accentMat);
    chairSeat.position.set(0, 1.25, 0.95);
    const chairBack = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.2, 0.15), accentMat);
    chairBack.position.set(0, 1.9, 1.43);
    group.add(monitor, chairSeat, chairBack);
  } else if (item.kind === 'wardrobe') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(3.8, 5.2, 1.7), accentMat);
    body.position.set(0, 2.6, 0);
    body.castShadow = true;
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.06, 4.9, 0.08), woodMat);
    seam.position.set(0, 2.6, 0.86);
    const handleL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.7, 0.12), metalMat);
    handleL.position.set(-0.22, 2.6, 0.88);
    const handleR = handleL.clone();
    handleR.position.x = 0.22;
    group.add(body, seam, handleL, handleR);
  } else if (item.kind === 'coffee') {
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.14, 1.6), accentMat);
    top.position.set(0, 0.95, 0);
    top.castShadow = true;
    group.add(top);
    const legGeo = new THREE.CylinderGeometry(0.06, 0.05, 0.9, 8);
    for (const [lx, lz] of [[-1.2, -0.58], [1.2, -0.58], [-1.2, 0.58], [1.2, 0.58]]) {
      const leg = new THREE.Mesh(legGeo, metalMat);
      leg.position.set(lx, 0.45, lz);
      group.add(leg);
    }
    const book = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.09, 0.48), whiteMat);
    book.position.set(-0.35, 1.07, 0);
    book.rotation.y = 0.22;
    group.add(book);
  } else if (item.kind === 'lamp') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.48, 0.1, 14), metalMat);
    base.position.set(0, 0.05, 0);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 4.3, 10), metalMat);
    pole.position.set(0, 2.15, 0);
    const shade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.72, 0.95, 14),
      new THREE.MeshStandardMaterial({ color: accentHex, emissive: accentHex, emissiveIntensity: isNight ? 0.9 : 0.35 })
    );
    shade.position.set(0, 4.45, 0);
    group.add(base, pole, shade);
    if (isNight) {
      const pt = new THREE.PointLight(accentHex, 1.2, 14);
      pt.position.set(0, 4.1, 0);
      group.add(pt);
    }
  } else {
    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.32, 0.8, 12),
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.7 })
    );
    pot.position.set(0, 0.4, 0);
    const leaves = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.76, 1),
      new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.65 })
    );
    leaves.position.set(0, 1.35, 0);
    leaves.castShadow = true;
    group.add(pot, leaves);
  }

  if (selected) {
    const ringRadius = Math.max(item.widthFt, item.depthFt) * 0.56;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(ringRadius, ringRadius + 0.18, 32),
      new THREE.MeshBasicMaterial({ color: 0xf472b6, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    group.add(ring);
  }

  return group;
}
