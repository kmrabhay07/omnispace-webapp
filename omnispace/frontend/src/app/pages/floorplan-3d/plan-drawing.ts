import { FloorPlanWall } from '../../core/models/design-project.model';
import {
  doorSwing, FloorPlanOpening, joinWallEnds, roomClearArea, RoomZone, splitWallsAtOpenings, toFeet, WallLine
} from '../../core/utils/plan-geometry';
import { PlacedModel } from './scene/room-layout';

export interface PlanSheet {
  walls: FloorPlanWall[];
  openings: FloorPlanOpening[];
  rooms: RoomZone[];
  widthFt: number;
  lengthFt: number;
  furniture?: PlacedModel[];
}

export interface PlanInk {
  wall: string;
  line: string;
  furniture: string;
  text: string;
  faint: string;
  floors: Record<RoomZone['kind'], string>;
}

export const PAPER = '#fdfcf9';

export const PLAN_INK: PlanInk = {
  wall: '#27303a', line: '#4b5663', furniture: '#a3a9b1', text: '#27303a', faint: '#76808c',
  floors: { living: '#f6ecdc', bedroom: '#ece9f5', kitchen: '#e6f2ea', study: '#f8e8e7', bath: '#e0f0f5', hall: '#eff0f1' }
};

/**
 * Draws a floor plan the way an architect would: solid walls, door swings, window lines and
 * furniture symbols. The sheet fills a canvas of the given pixel size.
 */
export function drawPlan(ctx: CanvasRenderingContext2D, pxW: number, pxH: number, plan: PlanSheet, options: { names?: boolean; ink?: PlanInk; floors?: number } = {}) {
  const { widthFt: w, lengthFt: l } = plan, ink = options.ink ?? PLAN_INK, scale = pxW / w;
  const lines = plan.walls.map(x => toFeet(x, w, l));
  ctx.save();
  ctx.scale(scale, pxH / l);
  ctx.translate(w / 2, l / 2);
  const hair = (px: number) => px / scale;
  const box = (x: number, z: number, bw: number, bd: number) => ctx.rect(x - bw / 2, z - bd / 2, bw, bd);

  ctx.globalAlpha = options.floors ?? 1;
  for (const room of plan.rooms) {
    ctx.fillStyle = ink.floors[room.kind];
    ctx.beginPath();
    const outline = room.outline ?? [{ x: room.x, z: room.z }, { x: room.x + room.width, z: room.z }, { x: room.x + room.width, z: room.z + room.depth }, { x: room.x, z: room.z + room.depth }];
    outline.forEach((p, i) => (i ? ctx.lineTo((p.x - 0.5) * w, (p.z - 0.5) * l) : ctx.moveTo((p.x - 0.5) * w, (p.z - 0.5) * l)));
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.strokeStyle = ink.furniture;
  ctx.lineWidth = hair(1.1);
  for (const item of plan.furniture ?? []) {
    ctx.save();
    ctx.translate(item.x, item.z);
    ctx.rotate(-item.turn);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    symbol(ctx, item, box);
    ctx.restore();
  }

  ctx.fillStyle = ink.wall;
  for (const p of joinWallEnds(splitWallsAtOpenings(plan.walls, plan.openings, w, l).map(x => toFeet(x, w, l)), lines)) bar(ctx, p, p.half);

  for (const op of plan.openings) {
    const s = toFeet(op, w, l), len = Math.hypot(s.x2 - s.x1, s.z2 - s.z1);
    if (len < 0.3) continue;
    const ux = (s.x2 - s.x1) / len, uz = (s.z2 - s.z1) / len;
    ctx.fillStyle = PAPER;
    bar(ctx, s, s.half);
    ctx.strokeStyle = ink.line;
    ctx.lineWidth = hair(1.4);
    if (op.kind === 'window') {
      for (const k of [-1, 0, 1]) {
        const ox = -uz * s.half * k, oz = ux * s.half * k;
        ctx.beginPath();
        ctx.moveTo(s.x1 + ox, s.z1 + oz);
        ctx.lineTo(s.x2 + ox, s.z2 + oz);
        ctx.stroke();
      }
      for (const [x, z] of [[s.x1, s.z1], [s.x2, s.z2]]) {
        ctx.beginPath();
        ctx.moveTo(x - uz * s.half, z + ux * s.half);
        ctx.lineTo(x + uz * s.half, z - ux * s.half);
        ctx.stroke();
      }
      continue;
    }
    const swing = doorSwing(op, lines, plan.rooms, w, l), pair = len > 4.8, leaf = pair ? len / 2 : len, open = Math.atan2(swing.nz, swing.nx);
    for (const hinge of pair ? [0, 1] : [swing.hinge]) {
      const dir = hinge ? -1 : 1, hx = hinge ? s.x2 : s.x1, hz = hinge ? s.z2 : s.z1, closed = Math.atan2(uz * dir, ux * dir);
      const turn = Math.atan2(Math.sin(open - closed), Math.cos(open - closed));
      ctx.lineWidth = hair(2.4);
      ctx.beginPath();
      ctx.moveTo(hx, hz);
      ctx.lineTo(hx + swing.nx * leaf, hz + swing.nz * leaf);
      ctx.stroke();
      ctx.lineWidth = hair(1);
      ctx.beginPath();
      ctx.arc(hx, hz, leaf, closed, open, turn < 0);
      ctx.stroke();
    }
  }
  ctx.restore();

  if (options.names === false) return;
  for (const room of plan.rooms) {
    const a = roomClearArea(room), wide = a.width * pxW, deep = a.depth * pxH;
    if (wide < 44 || deep < 24) continue;
    const x = (a.x + a.width / 2) * pxW, y = (a.z + a.depth / 2) * pxH, size = Math.max(10, Math.min(17, pxW / 58));
    const boxy = !room.outline || room.areaRatio > room.width * room.depth * 0.85;
    const note = boxy ? `${Math.round(room.width * w)}' × ${Math.round(room.depth * l)}'` : `${Math.round(room.areaRatio * w * l)} sq ft`;
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)'; // keeps the name readable over furniture
    ctx.lineWidth = 5;
    const put = (text: string, dy: number, font: string, color: string) => {
      ctx.font = font;
      ctx.strokeText(text, x, y + dy, wide - 6);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y + dy, wide - 6);
    };
    put(room.label, 0, `600 ${size}px Inter, system-ui, sans-serif`, ink.text);
    put(note, size * 1.15, `500 ${size * 0.8}px Inter, system-ui, sans-serif`, ink.faint);
  }
}

function bar(ctx: CanvasRenderingContext2D, s: WallLine, half: number) {
  const len = Math.hypot(s.x2 - s.x1, s.z2 - s.z1) || 1, ox = (-(s.z2 - s.z1) / len) * half, oz = ((s.x2 - s.x1) / len) * half;
  ctx.beginPath();
  ctx.moveTo(s.x1 + ox, s.z1 + oz);
  ctx.lineTo(s.x2 + ox, s.z2 + oz);
  ctx.lineTo(s.x2 - ox, s.z2 - oz);
  ctx.lineTo(s.x1 - ox, s.z1 - oz);
  ctx.closePath();
  ctx.fill();
}

/** The usual plan symbol of a piece of furniture, seen from above with its front towards +y. */
function symbol(ctx: CanvasRenderingContext2D, item: PlacedModel, box: (x: number, z: number, w: number, d: number) => void) {
  const { w, d, kind } = item;
  const shape = (draw: () => void) => { ctx.beginPath(); draw(); ctx.fill(); ctx.stroke(); };
  const oval = (x: number, z: number, rx: number, rz: number) => shape(() => ctx.ellipse(x, z, rx, rz, 0, 0, Math.PI * 2));
  const rounded = (x: number, z: number, bw: number, bd: number, r: number) => shape(() => ctx.roundRect(x - bw / 2, z - bd / 2, bw, bd, r));
  switch (kind) {
    case 'art': return;
    case 'rug': ctx.save(); ctx.globalAlpha = 0.45; shape(() => box(0, 0, w, d)); ctx.restore(); return;
    case 'sofa': case 'armchair':
      rounded(0, 0, w, d, 0.3);
      rounded(0, 0.3, w - 1.1, d - 0.7, 0.2);
      return;
    case 'bed':
      rounded(0, 0, w, d, 0.15);
      for (const x of w > 4 ? [-w / 4, w / 4] : [0]) rounded(x, -d / 2 + 1, Math.min(2, w - 0.6), 1.2, 0.3);
      shape(() => box(0, d * 0.14, w, d * 0.7));
      return;
    case 'dining': {
      const deep = Math.max(2.4, d - 3.2), seats = w > 5.4 ? 3 : w > 3.6 ? 2 : 1;
      for (let i = 0; i < seats; i++) for (const s of [-1, 1]) rounded(((i - (seats - 1) / 2) * (w - 0.5)) / seats, s * (deep / 2 + 0.55), 1.4, 1.4, 0.25);
      rounded(0, 0, w, deep, 0.15);
      return;
    }
    case 'desk':
      rounded(-0.25, d / 2 - 1.1, 1.6, 1.6, 0.4);
      shape(() => box(0, -d / 2 + 1.15, w, 2.3));
      return;
    case 'kitchen':
      shape(() => box(0, 0, w, d));
      rounded(w * 0.2, 0, 1.6, 1.2, 0.2);
      for (const [x, z] of [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]]) oval(-w * 0.25 + x, z, 0.26, 0.26);
      return;
    case 'wardrobe':
      shape(() => box(0, 0, w, d));
      ctx.beginPath(); ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0); ctx.stroke();
      return;
    case 'bath':
      rounded(0, 0, w, d, 0.15);
      if (w < 4) { ctx.beginPath(); ctx.moveTo(-w / 2, -d / 2); ctx.lineTo(w / 2, d / 2); ctx.moveTo(w / 2, -d / 2); ctx.lineTo(-w / 2, d / 2); ctx.stroke(); } else rounded(0, 0, w - 0.6, d - 0.6, 0.8);
      return;
    case 'toilet': shape(() => box(0, -d / 2 + 0.35, w, 0.7)); oval(0, 0.35, 0.65, 0.8); return;
    case 'vanity': shape(() => box(0, 0, w, d)); for (const x of w > 4 ? [-w / 4, w / 4] : [0]) oval(x, 0.05, 0.58, 0.46); return;
    case 'plant': case 'lamp':
      oval(0, 0, w / 2, d / 2);
      oval(0, 0, w / 5, d / 5);
      return;
    default: shape(() => box(0, 0, w, d));
  }
}
