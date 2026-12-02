import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  ViewChild
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FloorPlanWall } from '../../core/models/design-project.model';
import { detectRoomZones, FloorPlanOpening, RoomZone } from '../../core/utils/floor-plan-parser';

type CadTool = 'WALL' | 'RECT' | 'DOOR' | 'WINDOW' | 'ERASE';

export interface CadConvertPayload {
  walls: FloorPlanWall[];
  openings: FloorPlanOpening[];
  rooms: RoomZone[];
  blueprintDataUrl: string;
  widthFt: number;
  lengthFt: number;
}

@Component({
  selector: 'app-cad-editor',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="cad-shell">
      <div class="cad-toolbar">
        <div class="cad-group">
          <button type="button" [class.active]="tool === 'WALL'" (click)="setTool('WALL')" title="Draw Wall (W)">
            <i class="fa-solid fa-pen-ruler"></i> Wall
          </button>
          <button type="button" [class.active]="tool === 'RECT'" (click)="setTool('RECT')" title="Draw Room Box (B)">
            <i class="fa-regular fa-square"></i> Room Box
          </button>
          <button type="button" [class.active]="tool === 'DOOR'" (click)="setTool('DOOR')" title="Place Door on Wall (D)">
            <i class="fa-solid fa-door-open"></i> Door
          </button>
          <button type="button" [class.active]="tool === 'WINDOW'" (click)="setTool('WINDOW')" title="Place Window on Wall (N)">
            <i class="fa-solid fa-window-maximize"></i> Window
          </button>
          <button type="button" [class.active]="tool === 'ERASE'" (click)="setTool('ERASE')" title="Erase Element (E)">
            <i class="fa-solid fa-eraser"></i> Erase
          </button>
        </div>

        <div class="cad-group">
          <label class="cad-toggle" title="Snap to 90° orthogonal angles">
            <input type="checkbox" [(ngModel)]="ortho"> Ortho 90°
          </label>
          <label class="cad-toggle" title="Snap to 0.5 ft grid">
            <input type="checkbox" [(ngModel)]="gridSnap"> Snap 0.5'
          </label>
          <button type="button" (click)="undo()" [disabled]="!history.length" title="Undo (Ctrl+Z)">
            <i class="fa-solid fa-rotate-left"></i> Undo
          </button>
          <button type="button" (click)="clearAll()" [disabled]="!walls.length && !openings.length" title="Clear CAD Canvas">
            <i class="fa-solid fa-trash"></i> Clear
          </button>
        </div>

        <button type="button" class="cad-convert-btn" [disabled]="!walls.length" (click)="emitConvert()">
          <i class="fa-solid fa-cubes"></i> Convert 2D → 3D
        </button>
      </div>

      <div class="cad-stage" #stageRef>
        <canvas
          #cadCanvas
          (pointermove)="onMove($event)"
          (pointerdown)="onDown($event)"
          (pointerup)="onUp($event)"
          (contextmenu)="$event.preventDefault(); cancelActive()"
        ></canvas>
      </div>

      <div class="cad-statusbar">
        <span><strong>XY:</strong> {{ cursorFt.x | number:'1.1-1' }}', {{ cursorFt.z | number:'1.1-1' }}'</span>
        <span><strong>Canvas:</strong> {{ widthFt }}' × {{ lengthFt }}'</span>
        <span><strong>Walls:</strong> {{ walls.length }} · <strong>Openings:</strong> {{ openings.length }}</span>
        <span class="cad-hint">Click start &amp; end to draw wall · Esc / Right-click to stop · Endpoint snap active</span>
      </div>
    </div>
  `,
  styles: [`
    .cad-shell {
      display: flex;
      flex-direction: column;
      height: 100%;
      width: 100%;
      background: #090e1a;
      color: #e2e8f0;
      user-select: none;
    }
    .cad-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 14px;
      background: #0f172a;
      border-bottom: 1px solid rgba(56, 189, 248, 0.22);
      flex-wrap: wrap;
    }
    .cad-group {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .cad-group button {
      padding: 6px 10px;
      border-radius: 6px;
      border: 1px solid rgba(148, 163, 184, 0.25);
      background: #1e293b;
      color: #cbd5e1;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .cad-group button.active,
    .cad-group button:hover:not(:disabled) {
      background: #0284c7;
      border-color: #38bdf8;
      color: #fff;
    }
    .cad-group button:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }
    .cad-toggle {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 5px 9px;
      border-radius: 6px;
      background: rgba(30, 41, 59, 0.85);
      border: 1px solid rgba(148, 163, 184, 0.2);
      font-size: 11px;
      cursor: pointer;
    }
    .cad-toggle input { accent-color: #38bdf8; }
    .cad-convert-btn {
      padding: 7px 14px;
      border-radius: 7px;
      border: 0;
      background: linear-gradient(135deg, #f97316, #ec4899);
      color: #fff;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      box-shadow: 0 4px 14px rgba(236, 72, 153, 0.35);
    }
    .cad-convert-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .cad-stage {
      flex: 1;
      min-height: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 12px;
      background: radial-gradient(circle at center, #0f172a 0%, #060a14 100%);
    }
    canvas {
      border: 1px solid rgba(56, 189, 248, 0.35);
      border-radius: 6px;
      cursor: crosshair;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
      background: #0b1120;
    }
    .cad-statusbar {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 6px 14px;
      background: #0f172a;
      border-top: 1px solid rgba(56, 189, 248, 0.2);
      font-size: 11px;
      color: #94a3b8;
      flex-wrap: wrap;
    }
    .cad-statusbar strong { color: #38bdf8; }
    .cad-hint { margin-left: auto; color: #64748b; }
  `]
})
export class CadEditorComponent implements AfterViewInit, OnChanges {
  @ViewChild('stageRef') stageRef!: ElementRef<HTMLDivElement>;
  @ViewChild('cadCanvas') canvasRef!: ElementRef<HTMLCanvasElement>;

  @Input() widthFt = 36;
  @Input() lengthFt = 27;
  @Input() initialWalls: FloorPlanWall[] = [];
  @Input() initialOpenings: FloorPlanOpening[] = [];

  @Output() convertTo3d = new EventEmitter<CadConvertPayload>();

  tool: CadTool = 'WALL';
  ortho = true;
  gridSnap = true;
  walls: FloorPlanWall[] = [];
  openings: FloorPlanOpening[] = [];
  history: { walls: FloorPlanWall[]; openings: FloorPlanOpening[] }[] = [];

  cursorFt = { x: 0, z: 0 };
  private activeStart: { x: number; z: number } | null = null;
  private rectDragging = false;
  private resizeObs?: ResizeObserver;

  ngAfterViewInit() {
    this.syncFromInputs();
    this.resizeCanvas();
    this.resizeObs = new ResizeObserver(() => this.resizeCanvas());
    if (this.stageRef?.nativeElement) this.resizeObs.observe(this.stageRef.nativeElement);
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['initialWalls'] || changes['initialOpenings']) {
      this.syncFromInputs();
      this.history = [];
      this.activeStart = null;
      this.resizeCanvas();
    }
  }

  private syncFromInputs() {
    this.walls = (this.initialWalls || []).map(w => ({ ...w }));
    this.openings = (this.initialOpenings || []).map(o => ({ ...o }));
  }

  @HostListener('window:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
    const k = e.key.toLowerCase();
    if (k === 'escape') this.cancelActive();
    else if (k === 'w') this.setTool('WALL');
    else if (k === 'b') this.setTool('RECT');
    else if (k === 'd') this.setTool('DOOR');
    else if (k === 'n') this.setTool('WINDOW');
    else if (k === 'e') this.setTool('ERASE');
    else if ((e.ctrlKey || e.metaKey) && k === 'z') {
      e.preventDefault();
      this.undo();
    }
  }

  setTool(t: CadTool) {
    this.tool = t;
    this.cancelActive();
  }

  cancelActive() {
    this.activeStart = null;
    this.rectDragging = false;
    this.draw();
  }

  private pushHistory() {
    this.history.push({
      walls: this.walls.map(w => ({ ...w })),
      openings: this.openings.map(o => ({ ...o }))
    });
    if (this.history.length > 30) this.history.shift();
  }

  undo() {
    const prev = this.history.pop();
    if (!prev) return;
    this.walls = prev.walls;
    this.openings = prev.openings;
    this.activeStart = null;
    this.draw();
  }

  clearAll() {
    this.pushHistory();
    this.walls = [];
    this.openings = [];
    this.activeStart = null;
    this.draw();
  }

  private resizeCanvas() {
    const stage = this.stageRef?.nativeElement;
    const canvas = this.canvasRef?.nativeElement;
    if (!stage || !canvas) return;
    const maxW = Math.max(300, stage.clientWidth - 24);
    const maxH = Math.max(240, stage.clientHeight - 24);
    const ratio = this.widthFt / Math.max(1, this.lengthFt);
    let w = maxW;
    let h = w / ratio;
    if (h > maxH) {
      h = maxH;
      w = h * ratio;
    }
    canvas.width = Math.round(w);
    canvas.height = Math.round(h);
    this.draw();
  }

  private eventToFt(e: PointerEvent): { x: number; z: number } {
    const canvas = this.canvasRef.nativeElement;
    const rect = canvas.getBoundingClientRect();
    let x = ((e.clientX - rect.left) / rect.width) * this.widthFt;
    let z = ((e.clientY - rect.top) / rect.height) * this.lengthFt;
    x = Math.max(0.5, Math.min(this.widthFt - 0.5, x));
    z = Math.max(0.5, Math.min(this.lengthFt - 0.5, z));

    // Endpoint snap (within 0.9 ft)
    for (const w of this.walls) {
      const pts = [
        { x: w.x1 * this.widthFt, z: w.z1 * this.lengthFt },
        { x: w.x2 * this.widthFt, z: w.z2 * this.lengthFt }
      ];
      for (const p of pts) {
        if (Math.hypot(p.x - x, p.z - z) < 0.9) return p;
      }
    }

    if (this.gridSnap) {
      x = Math.round(x * 2) / 2;
      z = Math.round(z * 2) / 2;
    }
    return { x, z };
  }

  private applyOrtho(start: { x: number; z: number }, end: { x: number; z: number }): { x: number; z: number } {
    if (!this.ortho) return end;
    return Math.abs(end.x - start.x) >= Math.abs(end.z - start.z)
      ? { x: end.x, z: start.z }
      : { x: start.x, z: end.z };
  }

  onMove(e: PointerEvent) {
    const pt = this.eventToFt(e);
    this.cursorFt = this.activeStart && this.tool === 'WALL' ? this.applyOrtho(this.activeStart, pt) : pt;
    this.draw();
  }

  onDown(e: PointerEvent) {
    if (e.button !== 0) return;
    const pt = this.eventToFt(e);

    if (this.tool === 'WALL') {
      if (!this.activeStart) {
        this.activeStart = pt;
      } else {
        const end = this.applyOrtho(this.activeStart, pt);
        if (Math.hypot(end.x - this.activeStart.x, end.z - this.activeStart.z) >= 1.0) {
          this.pushHistory();
          this.walls.push({
            x1: this.activeStart.x / this.widthFt,
            z1: this.activeStart.z / this.lengthFt,
            x2: end.x / this.widthFt,
            z2: end.z / this.lengthFt,
            thickness: 0.02
          });
          this.activeStart = end;
        }
      }
      this.draw();
    } else if (this.tool === 'RECT') {
      this.activeStart = pt;
      this.rectDragging = true;
      this.draw();
    } else if (this.tool === 'DOOR' || this.tool === 'WINDOW') {
      this.placeOpeningNear(pt, this.tool === 'DOOR' ? 'door' : 'window');
    } else if (this.tool === 'ERASE') {
      this.eraseNear(pt);
    }
  }

  onUp(e: PointerEvent) {
    if (this.tool === 'RECT' && this.rectDragging && this.activeStart) {
      const end = this.eventToFt(e);
      const x1 = Math.min(this.activeStart.x, end.x) / this.widthFt;
      const x2 = Math.max(this.activeStart.x, end.x) / this.widthFt;
      const z1 = Math.min(this.activeStart.z, end.z) / this.lengthFt;
      const z2 = Math.max(this.activeStart.z, end.z) / this.lengthFt;
      if ((x2 - x1) * this.widthFt >= 2 && (z2 - z1) * this.lengthFt >= 2) {
        this.pushHistory();
        this.walls.push(
          { x1, z1, x2, z2: z1, thickness: 0.02 },
          { x1: x2, z1, x2, z2, thickness: 0.02 },
          { x1, z1: z2, x2, z2, thickness: 0.02 },
          { x1, z1, x2: x1, z2, thickness: 0.02 }
        );
      }
      this.activeStart = null;
      this.rectDragging = false;
      this.draw();
    }
  }

  private placeOpeningNear(pt: { x: number; z: number }, kind: 'door' | 'window') {
    const nx = pt.x / this.widthFt;
    const nz = pt.z / this.lengthFt;
    let bestWall: FloorPlanWall | null = null;
    let bestDist = 0.05;

    for (const w of this.walls) {
      const d = this.pointToSegDist(nx, nz, w.x1, w.z1, w.x2, w.z2);
      if (d < bestDist) {
        bestDist = d;
        bestWall = w;
      }
    }
    if (!bestWall) return;

    const spanFt = kind === 'door' ? 3.2 : 4.6;
    const isHoriz = Math.abs(bestWall.z2 - bestWall.z1) <= Math.abs(bestWall.x2 - bestWall.x1);
    this.pushHistory();
    if (isHoriz) {
      const half = Math.min(spanFt / (2 * this.widthFt), Math.abs(bestWall.x2 - bestWall.x1) * 0.45);
      const minX = Math.min(bestWall.x1, bestWall.x2) + half;
      const maxX = Math.max(bestWall.x1, bestWall.x2) - half;
      const cx = Math.max(minX, Math.min(maxX, nx));
      const z = (bestWall.z1 + bestWall.z2) / 2;
      this.openings.push({ kind, x1: cx - half, z1: z, x2: cx + half, z2: z, thickness: bestWall.thickness });
    } else {
      const half = Math.min(spanFt / (2 * this.lengthFt), Math.abs(bestWall.z2 - bestWall.z1) * 0.45);
      const minZ = Math.min(bestWall.z1, bestWall.z2) + half;
      const maxZ = Math.max(bestWall.z1, bestWall.z2) - half;
      const cz = Math.max(minZ, Math.min(maxZ, nz));
      const x = (bestWall.x1 + bestWall.x2) / 2;
      this.openings.push({ kind, x1: x, z1: cz - half, x2: x, z2: cz + half, thickness: bestWall.thickness });
    }
    this.draw();
  }

  private eraseNear(pt: { x: number; z: number }) {
    const nx = pt.x / this.widthFt;
    const nz = pt.z / this.lengthFt;
    const opIdx = this.openings.findIndex(o => this.pointToSegDist(nx, nz, o.x1, o.z1, o.x2, o.z2) < 0.04);
    if (opIdx >= 0) {
      this.pushHistory();
      this.openings.splice(opIdx, 1);
      this.draw();
      return;
    }
    const wIdx = this.walls.findIndex(w => this.pointToSegDist(nx, nz, w.x1, w.z1, w.x2, w.z2) < 0.04);
    if (wIdx >= 0) {
      this.pushHistory();
      this.walls.splice(wIdx, 1);
      this.draw();
    }
  }

  private pointToSegDist(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len2 = dx * dx + dz * dz;
    if (len2 === 0) return Math.hypot(px - x1, pz - z1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / len2));
    return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
  }

  private draw() {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cw = canvas.width;
    const ch = canvas.height;

    ctx.fillStyle = '#0b1120';
    ctx.fillRect(0, 0, cw, ch);

    // 1ft minor & 5ft major CAD grid
    const pxPerFtX = cw / this.widthFt;
    const pxPerFtZ = ch / this.lengthFt;
    for (let x = 0; x <= this.widthFt; x++) {
      ctx.strokeStyle = x % 5 === 0 ? 'rgba(56, 189, 248, 0.22)' : 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x * pxPerFtX, 0);
      ctx.lineTo(x * pxPerFtX, ch);
      ctx.stroke();
    }
    for (let z = 0; z <= this.lengthFt; z++) {
      ctx.strokeStyle = z % 5 === 0 ? 'rgba(56, 189, 248, 0.22)' : 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, z * pxPerFtZ);
      ctx.lineTo(cw, z * pxPerFtZ);
      ctx.stroke();
    }

    // Walls + dimension labels
    for (const w of this.walls) {
      const x1 = w.x1 * cw;
      const y1 = w.z1 * ch;
      const x2 = w.x2 * cw;
      const y2 = w.z2 * ch;
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = Math.max(5, w.thickness * Math.min(cw, ch));
      ctx.lineCap = 'square';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      const lenFt = Math.hypot((w.x2 - w.x1) * this.widthFt, (w.z2 - w.z1) * this.lengthFt);
      if (lenFt >= 2.5) {
        ctx.fillStyle = '#38bdf8';
        ctx.font = '600 11px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${lenFt.toFixed(1)}'`, (x1 + x2) / 2, (y1 + y2) / 2 - 8);
      }
    }

    // Doors & Windows
    for (const op of this.openings) {
      const x1 = op.x1 * cw;
      const y1 = op.z1 * ch;
      const x2 = op.x2 * cw;
      const y2 = op.z2 * ch;
      ctx.strokeStyle = op.kind === 'door' ? '#f59e0b' : '#38bdf8';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    // Active preview
    if (this.activeStart) {
      const sx = (this.activeStart.x / this.widthFt) * cw;
      const sy = (this.activeStart.z / this.lengthFt) * ch;
      const ex = (this.cursorFt.x / this.widthFt) * cw;
      const ey = (this.cursorFt.z / this.lengthFt) * ch;

      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      if (this.tool === 'RECT') {
        ctx.strokeRect(Math.min(sx, ex), Math.min(sy, ey), Math.abs(ex - sx), Math.abs(ey - sy));
        const rw = Math.abs(this.cursorFt.x - this.activeStart.x).toFixed(1);
        const rd = Math.abs(this.cursorFt.z - this.activeStart.z).toFixed(1);
        ctx.fillStyle = '#f472b6';
        ctx.font = 'bold 12px monospace';
        ctx.fillText(`${rw}' × ${rd}'`, (sx + ex) / 2, Math.min(sy, ey) - 8);
      } else {
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        const len = Math.hypot(this.cursorFt.x - this.activeStart.x, this.cursorFt.z - this.activeStart.z).toFixed(1);
        ctx.fillStyle = '#f472b6';
        ctx.font = 'bold 12px monospace';
        ctx.fillText(`${len}'`, (sx + ex) / 2, (sy + ey) / 2 - 10);
      }
      ctx.setLineDash([]);
    }

    // CAD Crosshair
    const cx = (this.cursorFt.x / this.widthFt) * cw;
    const cy = (this.cursorFt.z / this.lengthFt) * ch;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, ch);
    ctx.moveTo(0, cy);
    ctx.lineTo(cw, cy);
    ctx.stroke();
  }

  emitConvert() {
    // Rasterize walls onto a clean 96x72 grid to auto-detect enclosed rooms
    const cols = 96;
    const rows = Math.max(48, Math.round((cols * this.lengthFt) / Math.max(1, this.widthFt)));
    const gridCanvas = document.createElement('canvas');
    gridCanvas.width = cols;
    gridCanvas.height = rows;
    const gctx = gridCanvas.getContext('2d')!;
    gctx.fillStyle = '#ffffff';
    gctx.fillRect(0, 0, cols, rows);
    gctx.strokeStyle = '#000000';
    gctx.lineWidth = 2;
    for (const w of this.walls) {
      gctx.beginPath();
      gctx.moveTo(w.x1 * cols, w.z1 * rows);
      gctx.lineTo(w.x2 * cols, w.z2 * rows);
      gctx.stroke();
    }
    const px = gctx.getImageData(0, 0, cols, rows).data;
    const dark = new Uint8Array(cols * rows);
    for (let i = 0; i < cols * rows; i++) {
      if (px[i * 4] < 180) dark[i] = 1;
    }
    const rooms = detectRoomZones(dark, cols, rows);

    // Generate clean blueprint data URL for underlay & saving
    const bp = document.createElement('canvas');
    bp.width = 960;
    bp.height = Math.round((960 * this.lengthFt) / Math.max(1, this.widthFt));
    const bctx = bp.getContext('2d')!;
    bctx.fillStyle = '#ffffff';
    bctx.fillRect(0, 0, bp.width, bp.height);
    bctx.strokeStyle = '#0f172a';
    bctx.lineWidth = 10;
    bctx.lineCap = 'square';
    for (const w of this.walls) {
      bctx.beginPath();
      bctx.moveTo(w.x1 * bp.width, w.z1 * bp.height);
      bctx.lineTo(w.x2 * bp.width, w.z2 * bp.height);
      bctx.stroke();
    }

    this.convertTo3d.emit({
      walls: this.walls.map(w => ({ ...w })),
      openings: this.openings.map(o => ({ ...o })),
      rooms,
      blueprintDataUrl: bp.toDataURL('image/png'),
      widthFt: this.widthFt,
      lengthFt: this.lengthFt
    });
  }
}
