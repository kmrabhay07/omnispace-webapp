import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { FloorPlanWall } from '../../core/models/design-project.model';
import { detectRooms, FloorPlanOpening, RoomZone } from '../../core/utils/plan-geometry';
import { drawPlan, PAPER } from './plan-drawing';
import { furnishRooms, PlacedModel } from './scene/room-layout';

type CadTool = 'SELECT' | 'WALL' | 'RECT' | 'DOOR' | 'WINDOW' | 'ERASE';

type Pt = { x: number; z: number };
type PlanState = { walls: FloorPlanWall[]; openings: FloorPlanOpening[]; rooms: RoomZone[] };
type Selection = { type: 'wall' | 'opening'; index: number };

export interface CadPlan {
  walls: FloorPlanWall[];
  openings: FloorPlanOpening[];
  rooms: RoomZone[];
}

@Component({
  selector: 'app-cad-editor',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="cad-shell">
      <div class="cad-toolbar">
        <div class="cad-group">
          <button type="button" [class.active]="tool === 'SELECT'" (click)="setTool('SELECT')" title="Select, move and resize (V)">
            <i class="fa-solid fa-arrow-pointer"></i> Select
          </button>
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
          <button type="button" (click)="redo()" [disabled]="!future.length" title="Redo (Ctrl+Y)">
            <i class="fa-solid fa-rotate-right"></i> Redo
          </button>
          <label class="cad-toggle" *ngIf="traceImage" title="Show the uploaded plan behind the drawing">
            <input type="checkbox" [(ngModel)]="showTrace" (ngModelChange)="draw()"> Picture
          </label>
          <label class="cad-toggle" title="Show furniture symbols in the drawing">
            <input type="checkbox" [(ngModel)]="showFurniture" (ngModelChange)="draw()"> Furniture
          </label>
          <button type="button" (click)="clearAll()" [disabled]="!walls.length && !openings.length" title="Clear CAD Canvas">
            <i class="fa-solid fa-trash"></i> Clear
          </button>
        </div>

        <button type="button" class="cad-convert-btn" [disabled]="!walls.length" (click)="view3d.emit()">
          <i class="fa-solid fa-cubes"></i> View in 3D
        </button>
      </div>

      <div class="cad-selection" *ngIf="selected">
        <strong>{{ selectionName }}</strong>
        <label>
          {{ selected.type === 'wall' ? 'Length' : 'Width' }}
          <input type="number" min="0.5" max="100" step="0.1" [(ngModel)]="lengthInput" (keydown.enter)="applyLength()"> ft
        </label>
        <button type="button" (click)="applyLength()" title="Change only this item">Resize</button>
        <button type="button" *ngIf="selected.type === 'wall'" (click)="applyScale()" title="Use this real length to set the size of the whole plan">
          Scale whole plan to this
        </button>
        <button type="button" *ngIf="selected.type === 'opening'" (click)="swapOpening()">
          Make it a {{ openings[selected.index].kind === 'door' ? 'window' : 'door' }}
        </button>
        <button type="button" *ngIf="selected.type === 'opening' && openings[selected.index].kind === 'door'" (click)="flipDoor()" title="Try the next way to hang this door">
          <i class="fa-solid fa-repeat"></i> Flip swing
        </button>
        <button type="button" class="danger" (click)="deleteSelected()" title="Delete (Del)">Delete</button>
      </div>

      <div class="cad-stage" #stageRef>
        <canvas
          #cadCanvas
          [class.selecting]="tool === 'SELECT'"
          (pointermove)="onMove($event)"
          (pointerdown)="onDown($event)"
          (pointerup)="onUp($event)"
          (pointercancel)="onUp($event)"
          (contextmenu)="$event.preventDefault(); cancelActive()"
        ></canvas>
      </div>

      <div class="cad-statusbar">
        <span><strong>XY:</strong> {{ cursorFt.x | number:'1.1-1' }}', {{ cursorFt.z | number:'1.1-1' }}'</span>
        <span><strong>Canvas:</strong> {{ widthFt }}' × {{ lengthFt }}'</span>
        <span><strong>Walls:</strong> {{ walls.length }} · <strong>Openings:</strong> {{ openings.length }}</span>
        <span *ngIf="rooms.length"><strong>Rooms:</strong> {{ rooms.length }}</span>
        <span class="cad-hint">{{ hint }}</span>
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
    .cad-selection {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      padding: 7px 14px;
      background: #13263d;
      border-bottom: 1px solid rgba(56, 189, 248, 0.3);
      font-size: 12px;
    }
    .cad-selection label { display: inline-flex; align-items: center; gap: 5px; }
    .cad-selection input {
      width: 70px;
      padding: 5px 6px;
      border-radius: 5px;
      border: 1px solid #38bdf8;
      background: #0b1120;
      color: #f8fafc;
    }
    .cad-selection button {
      padding: 6px 10px;
      border-radius: 6px;
      border: 1px solid rgba(148, 163, 184, 0.35);
      background: #1e293b;
      color: #f1f5f9;
      font-size: 12px;
      cursor: pointer;
    }
    .cad-selection button.danger { border-color: #f87171; color: #fecaca; }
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
    canvas.selecting { cursor: default; }
    canvas {
      touch-action: none;
      border: 1px solid rgba(56, 189, 248, 0.35);
      border-radius: 6px;
      cursor: crosshair;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
      background: #fdfcf9;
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
export class CadEditorComponent implements AfterViewInit, OnChanges, OnDestroy {
  @ViewChild('stageRef') stageRef!: ElementRef<HTMLDivElement>;
  @ViewChild('cadCanvas') canvasRef!: ElementRef<HTMLCanvasElement>;

  @Input() widthFt = 36;
  @Input() lengthFt = 27;
  @Input() initialWalls: FloorPlanWall[] = [];
  @Input() initialOpenings: FloorPlanOpening[] = [];

  @Input() initialRooms: RoomZone[] = [];
  /** Uploaded plan to trace over; empty when the plan was drawn or loaded here. */
  @Input() traceImage = '';

  /** Fires after every edit, so the 3D view can follow along. */
  @Output() planChange = new EventEmitter<CadPlan>();
  /** Factor by which the whole plan has to grow for the selected wall to have its real length. */
  @Output() scaleChange = new EventEmitter<number>();
  @Output() view3d = new EventEmitter<void>();

  tool: CadTool = 'SELECT';
  ortho = true;
  gridSnap = true;
  walls: FloorPlanWall[] = [];
  openings: FloorPlanOpening[] = [];
  rooms: RoomZone[] = [];
  history: PlanState[] = [];
  future: PlanState[] = [];
  selected: Selection | null = null;
  lengthInput = 0;
  showTrace = true;
  showFurniture = true;
  private furniture?: PlacedModel[];
  private trace?: HTMLImageElement;
  private lastSent?: CadPlan;
  private drag: { from: Pt; end: 0 | 1 | 2; moved: boolean } & PlanState | null = null;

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
    if (changes['traceImage']) this.loadTrace();
    const external = (changes['initialWalls'] || changes['initialOpenings']) && this.initialWalls !== this.lastSent?.walls;
    if (external) {
      this.syncFromInputs();
      this.history = [];
      this.future = [];
      this.cancelActive();
    } else if (changes['initialRooms']) {
      this.rooms = this.initialRooms;
    }
    this.furniture = undefined; // room types and the plan size matter too
    if (this.selected) this.lengthInput = this.selectedLength();
    this.resizeCanvas();
  }

  ngOnDestroy() {
    this.resizeObs?.disconnect();
  }

  private loadTrace() {
    this.trace = undefined;
    if (!this.traceImage) return;
    const img = new Image();
    img.onload = () => { this.trace = img; this.draw(); };
    img.src = this.traceImage;
  }

  private syncFromInputs() {
    this.walls = (this.initialWalls || []).map(w => ({ ...w }));
    this.openings = (this.initialOpenings || []).map(o => ({ ...o }));
    this.rooms = this.initialRooms || [];
    this.furniture = undefined;
  }

  get hint(): string {
    switch (this.tool) {
      case 'SELECT': return 'Drag walls, wall ends, doors or windows to move them · Click a wall to type its exact length';
      case 'WALL': return 'Click start & end to draw wall · Esc / Right-click to stop';
      case 'RECT': return 'Drag to draw a room';
      case 'ERASE': return 'Click a wall, door or window to remove it';
      default: return `Click on a wall to place a ${this.tool === 'DOOR' ? 'door' : 'window'}`;
    }
  }

  /** Publishes the edited plan with freshly detected rooms. */
  private commit() {
    this.rooms = detectRooms(this.walls, this.openings, this.widthFt, this.lengthFt, this.rooms.length ? this.rooms : this.initialRooms);
    this.furniture = undefined;
    this.lastSent = { walls: this.walls.map(w => ({ ...w })), openings: this.openings.map(o => ({ ...o })), rooms: this.rooms };
    this.planChange.emit(this.lastSent);
    this.draw();
  }

  @HostListener('window:keydown', ['$event'])
  onKey(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
    const k = e.key.toLowerCase();
    if (k === 'escape') this.cancelActive();
    else if ((e.ctrlKey || e.metaKey) && (k === 'y' || (k === 'z' && e.shiftKey))) {
      e.preventDefault();
      this.redo();
    } else if ((e.ctrlKey || e.metaKey) && k === 'z') {
      e.preventDefault();
      this.undo();
    } else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (k === 'delete' || k === 'backspace') {
      e.preventDefault();
      this.deleteSelected();
    } else if (k === 'v') this.setTool('SELECT');
    else if (k === 'w') this.setTool('WALL');
    else if (k === 'b') this.setTool('RECT');
    else if (k === 'd') this.setTool('DOOR');
    else if (k === 'n') this.setTool('WINDOW');
    else if (k === 'e') this.setTool('ERASE');
  }

  setTool(t: CadTool) {
    this.tool = t;
    this.cancelActive();
  }

  cancelActive() {
    this.activeStart = null;
    this.rectDragging = false;
    this.selected = null;
    this.drag = null;
    this.draw();
  }

  private snapshot(): PlanState {
    return { walls: this.walls.map(w => ({ ...w })), openings: this.openings.map(o => ({ ...o })), rooms: this.rooms };
  }

  private pushHistory(state = this.snapshot()) {
    this.history.push(state);
    this.future = [];
    if (this.history.length > 60) this.history.shift();
  }

  private restore(from: typeof this.history, to: typeof this.history) {
    const state = from.pop();
    if (!state) return;
    to.push(this.snapshot());
    this.walls = state.walls;
    this.openings = state.openings;
    this.rooms = state.rooms; // brings back the room names of that moment
    this.cancelActive();
    this.commit();
  }

  undo() { this.restore(this.history, this.future); }
  redo() { this.restore(this.future, this.history); }

  clearAll() {
    this.pushHistory();
    this.walls = [];
    this.openings = [];
    this.cancelActive();
    this.commit();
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

  private pointerFt(e: PointerEvent): Pt {
    const rect = this.canvasRef.nativeElement.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * this.widthFt, z: ((e.clientY - rect.top) / rect.height) * this.lengthFt };
  }

  private eventToFt(e: PointerEvent): Pt {
    let { x, z } = this.pointerFt(e);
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
    if (this.tool === 'SELECT') {
      this.cursorFt = this.pointerFt(e);
      if (this.drag) this.dragTo(this.cursorFt);
      this.draw();
      return;
    }
    const pt = this.eventToFt(e);
    this.cursorFt = this.activeStart && this.tool === 'WALL' ? this.applyOrtho(this.activeStart, pt) : pt;
    this.draw();
  }

  onDown(e: PointerEvent) {
    if (e.button !== 0) return;
    if (this.tool === 'SELECT') {
      this.startDrag(this.pointerFt(e), e.pointerType === 'touch' ? 1.6 : 0.9);
      if (this.drag) this.canvasRef.nativeElement.setPointerCapture(e.pointerId);
      this.draw();
      return;
    }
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
            thickness: this.newThickness
          });
          this.activeStart = end;
          this.commit();
        }
      }
      this.draw();
    } else if (this.tool === 'RECT') {
      this.activeStart = pt;
      this.rectDragging = true;
      this.cursorFt = pt;
      this.canvasRef.nativeElement.setPointerCapture(e.pointerId);
      this.draw();
    } else if (this.tool === 'DOOR' || this.tool === 'WINDOW') {
      this.placeOpeningNear(pt, this.tool === 'DOOR' ? 'door' : 'window');
    } else if (this.tool === 'ERASE') {
      this.eraseNear(pt);
    }
  }

  onUp(e: PointerEvent) {
    if (this.drag) {
      const { moved, walls, openings, rooms } = this.drag;
      this.drag = null;
      if (moved) {
        this.pushHistory({ walls, openings, rooms });
        this.lengthInput = this.selectedLength();
        this.commit();
      }
      return;
    }
    if (this.tool === 'RECT' && this.rectDragging && this.activeStart) {
      const end = this.eventToFt(e);
      const x1 = Math.min(this.activeStart.x, end.x) / this.widthFt;
      const x2 = Math.max(this.activeStart.x, end.x) / this.widthFt;
      const z1 = Math.min(this.activeStart.z, end.z) / this.lengthFt;
      const z2 = Math.max(this.activeStart.z, end.z) / this.lengthFt;
      if ((x2 - x1) * this.widthFt >= 2 && (z2 - z1) * this.lengthFt >= 2) {
        this.pushHistory();
        this.walls.push(
          { x1, z1, x2, z2: z1, thickness: this.newThickness },
          { x1: x2, z1, x2, z2, thickness: this.newThickness },
          { x1, z1: z2, x2, z2, thickness: this.newThickness },
          { x1, z1, x2: x1, z2, thickness: this.newThickness }
        );
        this.commit();
      }
      this.activeStart = null;
      this.rectDragging = false;
      this.draw();
    }
  }

  /** Half a foot, whatever the size of the plan. */
  private get newThickness() {
    return Math.min(0.2, 0.5 / Math.min(this.widthFt, this.lengthFt));
  }

  private ft(s: { x1: number; z1: number; x2: number; z2: number }) {
    return { x1: s.x1 * this.widthFt, z1: s.z1 * this.lengthFt, x2: s.x2 * this.widthFt, z2: s.z2 * this.lengthFt };
  }

  private nearest(list: { x1: number; z1: number; x2: number; z2: number }[], pt: Pt, reach: number): number {
    let best = -1, dist = reach;
    list.forEach((s, i) => {
      const f = this.ft(s), d = segDist(pt, f.x1, f.z1, f.x2, f.z2);
      if (d < dist) { dist = d; best = i; }
    });
    return best;
  }

  private placeOpeningNear(pt: Pt, kind: 'door' | 'window') {
    const wall = this.walls[this.nearest(this.walls, pt, 1.8)];
    if (!wall) return;
    const f = this.ft(wall), len = Math.hypot(f.x2 - f.x1, f.z2 - f.z1);
    const half = Math.min((kind === 'door' ? 3 : 4.6) / 2, len * 0.45);
    const at = ((pt.x - f.x1) * (f.x2 - f.x1) + (pt.z - f.z1) * (f.z2 - f.z1)) / len;
    const mid = Math.max(half, Math.min(len - half, at));
    const point = (d: number) => ({ x: wall.x1 + ((wall.x2 - wall.x1) * d) / len, z: wall.z1 + ((wall.z2 - wall.z1) * d) / len });
    const a = point(mid - half), b = point(mid + half);
    this.pushHistory();
    this.openings.push({ kind, x1: a.x, z1: a.z, x2: b.x, z2: b.z, thickness: wall.thickness });
    this.commit();
  }

  private eraseNear(pt: Pt) {
    const o = this.nearest(this.openings, pt, 1), w = o < 0 ? this.nearest(this.walls, pt, 1) : -1;
    if (o < 0 && w < 0) return;
    this.pushHistory();
    if (o >= 0) this.openings.splice(o, 1); else this.removeWall(w);
    this.commit();
  }

  /** Doors and windows that sit on a wall leave with it. */
  private removeWall(index: number) {
    const f = this.ft(this.walls[index]);
    this.openings = this.openings.filter(o => !onSegment(this.ft(o), f));
    this.walls.splice(index, 1);
  }

  get selectionName(): string {
    if (!this.selected) return '';
    if (this.selected.type === 'wall') return 'Wall';
    return this.openings[this.selected.index]?.kind === 'door' ? 'Door' : 'Window';
  }

  private get selectedItem(): FloorPlanWall | FloorPlanOpening | undefined {
    if (!this.selected) return undefined;
    return (this.selected.type === 'wall' ? this.walls : this.openings)[this.selected.index];
  }

  private selectedLength(): number {
    const item = this.selectedItem;
    if (!item) return 0;
    const f = this.ft(item);
    return Math.round(Math.hypot(f.x2 - f.x1, f.z2 - f.z1) * 10) / 10;
  }

  private startDrag(pt: Pt, reach: number) {
    const o = this.nearest(this.openings, pt, reach);
    const w = o >= 0 ? -1 : this.nearest(this.walls, pt, reach);
    this.selected = o >= 0 ? { type: 'opening', index: o } : w >= 0 ? { type: 'wall', index: w } : null;
    const item = this.selectedItem;
    if (!item) return;
    this.lengthInput = this.selectedLength();
    const f = this.ft(item);
    // 0 / 1 = that end is dragged, 2 = the whole item
    const a = Math.hypot(pt.x - f.x1, pt.z - f.z1), b = Math.hypot(pt.x - f.x2, pt.z - f.z2);
    const grab = Math.min(reach, Math.hypot(f.x2 - f.x1, f.z2 - f.z1) * 0.25);
    this.drag = { from: pt, end: a < grab ? 0 : b < grab ? 1 : 2, ...this.snapshot(), moved: false };
  }

  private dragTo(pt: Pt) {
    const d = this.drag!, sel = this.selected!;
    const step = (v: number) => (this.gridSnap ? Math.round(v * 2) / 2 : v);
    let dx = pt.x - d.from.x, dz = pt.z - d.from.z;
    if (!d.moved && Math.hypot(dx, dz) < 0.3) return;
    d.moved = true;
    const origin = sel.type === 'wall' ? d.walls[sel.index] : d.openings[sel.index];
    const f = this.ft(origin), len = Math.hypot(f.x2 - f.x1, f.z2 - f.z1) || 1;
    const ux = (f.x2 - f.x1) / len, uz = (f.z2 - f.z1) / len;

    if (sel.type === 'opening') { // slides along its wall; an end changes its width
      let along = step(dx * ux + dz * uz);
      const i = this.nearest(d.walls, { x: (f.x1 + f.x2) / 2, z: (f.z1 + f.z2) / 2 }, 0.8);
      if (i >= 0) {
        const w = this.ft(d.walls[i]);
        const ts = [(w.x1 - f.x1) * ux + (w.z1 - f.z1) * uz, (w.x2 - f.x1) * ux + (w.z2 - f.z1) * uz].sort((p, q) => p - q);
        along = Math.max(d.end === 1 ? ts[0] - len : ts[0], Math.min(d.end === 0 ? ts[1] : ts[1] - len, along));
      }
      if (d.end === 0) along = Math.min(along, len - 1);
      if (d.end === 1) along = Math.max(along, 1 - len);
      this.openings[sel.index] = this.shifted(origin, d.end !== 1 ? along * ux : 0, d.end !== 1 ? along * uz : 0, d.end !== 0 ? along * ux : 0, d.end !== 0 ? along * uz : 0) as FloorPlanOpening;
      return;
    }

    if (d.end !== 2) {
      if (this.ortho) { const along = dx * ux + dz * uz; dx = along * ux; dz = along * uz; }
      dx = step(dx); dz = step(dz);
      const [ax, az, bx, bz] = d.end === 0 ? [dx, dz, 0, 0] : [0, 0, dx, dz];
      this.walls[sel.index] = this.shifted(d.walls[sel.index], ax, az, bx, bz);
      return;
    }
    // A wall moves sideways and takes along the walls that end on it, and its own doors and windows.
    const side = step(-dx * uz + dz * ux), mx = -side * uz, mz = side * ux;
    const line = this.wholeWall(sel.index, d.walls);
    const parts = [...line].map(i => this.ft(d.walls[i]));
    const touches = (x: number, z: number) => parts.some(p => segDist({ x, z }, p.x1, p.z1, p.x2, p.z2) < 0.9);
    this.walls = d.walls.map((w, i) => {
      if (line.has(i)) return this.shifted(w, mx, mz, mx, mz) as FloorPlanWall;
      const o = this.ft(w), a = touches(o.x1, o.z1), b = touches(o.x2, o.z2);
      return a !== b ? this.shifted(w, a ? mx : 0, a ? mz : 0, b ? mx : 0, b ? mz : 0) as FloorPlanWall : { ...w };
    });
    // Doors sit either on a piece of the wall or in the gap between two pieces
    this.openings = d.openings.map(o => (parts.some(p => onSegment(this.ft(o), p)) || (touches(o.x1 * this.widthFt, o.z1 * this.lengthFt) && touches(o.x2 * this.widthFt, o.z2 * this.lengthFt) && Math.abs((o.x2 - o.x1) * this.widthFt * uz - (o.z2 - o.z1) * this.lengthFt * ux) < 0.5) ? this.shifted(o, mx, mz, mx, mz) as FloorPlanOpening : { ...o }));
  }

  /** All pieces of a wall that is interrupted by doors, as indexes into the list. */
  private wholeWall(index: number, walls: FloorPlanWall[]): Set<number> {
    const f = walls.map(w => this.ft(w)), line = new Set([index]);
    for (const i of line) { // grows while pieces are found
      const a = f[i], len = Math.hypot(a.x2 - a.x1, a.z2 - a.z1) || 1, ux = (a.x2 - a.x1) / len, uz = (a.z2 - a.z1) / len;
      f.forEach((b, j) => {
        const offs = [[b.x1, b.z1], [b.x2, b.z2]].map(([x, z]) => ({ side: Math.abs((x - a.x1) * uz - (z - a.z1) * ux), along: (x - a.x1) * ux + (z - a.z1) * uz }));
        if (offs.some(o => o.side > 0.5)) return;
        const lo = Math.min(offs[0].along, offs[1].along), hi = Math.max(offs[0].along, offs[1].along);
        if (Math.max(lo - len, -hi) < 5) line.add(j);
      });
    }
    return line;
  }

  private shifted<T extends { x1: number; z1: number; x2: number; z2: number }>(s: T, ax: number, az: number, bx: number, bz: number): T {
    const c = (v: number) => Math.max(0, Math.min(1, v));
    return { ...s, x1: c(s.x1 + ax / this.widthFt), z1: c(s.z1 + az / this.lengthFt), x2: c(s.x2 + bx / this.widthFt), z2: c(s.z2 + bz / this.lengthFt) };
  }

  applyLength() {
    const item = this.selectedItem, now = this.selectedLength(), want = Number(this.lengthInput);
    if (!item || !now || !(want >= 0.5 && want <= 100)) return;
    this.pushHistory();
    const f = this.ft(item), k = want / Math.hypot(f.x2 - f.x1, f.z2 - f.z1);
    if (this.selected!.type === 'wall') { // keeps the first end in place
      item.x2 = Math.max(0, Math.min(1, item.x1 + (item.x2 - item.x1) * k));
      item.z2 = Math.max(0, Math.min(1, item.z1 + (item.z2 - item.z1) * k));
    } else {
      const mx = (item.x1 + item.x2) / 2, mz = (item.z1 + item.z2) / 2, hx = ((item.x2 - item.x1) / 2) * k, hz = ((item.z2 - item.z1) / 2) * k;
      Object.assign(item, { x1: mx - hx, x2: mx + hx, z1: mz - hz, z2: mz + hz });
    }
    this.lengthInput = this.selectedLength();
    this.commit();
  }

  applyScale() {
    const now = this.selectedLength(), want = Number(this.lengthInput);
    if (now && want >= 0.5 && want <= 100) this.scaleChange.emit(want / now);
  }

  swapOpening() {
    const item = this.selectedItem as FloorPlanOpening | undefined;
    if (!item) return;
    this.pushHistory();
    item.kind = item.kind === 'door' ? 'window' : 'door';
    this.commit();
  }

  /** Goes through the four ways a door can be hung. */
  flipDoor() {
    const item = this.selectedItem as FloorPlanOpening | undefined;
    if (!item) return;
    this.pushHistory();
    item.flip = ((item.flip ?? 0) + 1) % 4;
    this.commit();
  }

  deleteSelected() {
    if (!this.selected) return;
    this.pushHistory();
    if (this.selected.type === 'wall') this.removeWall(this.selected.index);
    else this.openings.splice(this.selected.index, 1);
    this.selected = null;
    this.commit();
  }

  draw() {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const cw = canvas.width;
    const ch = canvas.height;

    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, cw, ch);

    if (this.trace && this.showTrace) {
      ctx.globalAlpha = 0.38;
      ctx.drawImage(this.trace, 0, 0, cw, ch);
      ctx.globalAlpha = 1;
    }

    // 1ft minor & 5ft major CAD grid
    const pxPerFtX = cw / this.widthFt;
    const pxPerFtZ = ch / this.lengthFt;
    for (let x = 0; x <= this.widthFt; x++) {
      ctx.strokeStyle = x % 5 === 0 ? 'rgba(71, 85, 105, 0.17)' : 'rgba(71, 85, 105, 0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x * pxPerFtX, 0);
      ctx.lineTo(x * pxPerFtX, ch);
      ctx.stroke();
    }
    for (let z = 0; z <= this.lengthFt; z++) {
      ctx.strokeStyle = z % 5 === 0 ? 'rgba(71, 85, 105, 0.17)' : 'rgba(71, 85, 105, 0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, z * pxPerFtZ);
      ctx.lineTo(cw, z * pxPerFtZ);
      ctx.stroke();
    }

    const plan = { walls: this.walls, openings: this.openings, rooms: this.rooms, widthFt: this.widthFt, lengthFt: this.lengthFt };
    const dragging = !!this.drag?.moved, traced = !!this.trace && this.showTrace;
    if (this.showFurniture && !dragging) this.furniture ??= furnishRooms(this.walls, this.openings, this.rooms, this.widthFt, this.lengthFt);
    drawPlan(ctx, cw, ch, { ...plan, furniture: this.showFurniture && !dragging && !traced ? this.furniture : undefined }, { floors: traced || dragging ? 0.35 : 1 });

    // Lengths, beside each wall
    for (const [i, w] of this.walls.entries()) {
      const isSelected = this.selected?.type === 'wall' && this.selected.index === i;
      const x1 = w.x1 * cw, y1 = w.z1 * ch, x2 = w.x2 * cw, y2 = w.z2 * ch, half = Math.max(3, (w.thickness * Math.min(cw, ch)) / 2);
      if (isSelected) {
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = half * 2;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      const lenFt = Math.hypot((w.x2 - w.x1) * this.widthFt, (w.z2 - w.z1) * this.lengthFt);
      if (!isSelected && lenFt * pxPerFtX < 46) continue;
      let angle = Math.atan2(y2 - y1, x2 - x1);
      if (angle > Math.PI / 2 - 0.01) angle -= Math.PI;
      if (angle < -Math.PI / 2 - 0.01) angle += Math.PI;
      ctx.save();
      ctx.translate((x1 + x2) / 2, (y1 + y2) / 2);
      ctx.rotate(angle);
      ctx.font = `${isSelected ? 700 : 600} 11px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.strokeText(`${lenFt.toFixed(1)}'`, 0, -half - 5);
      ctx.fillStyle = '#0369a1';
      ctx.fillText(`${lenFt.toFixed(1)}'`, 0, -half - 5);
      ctx.restore();
    }

    const chosen = this.selected?.type === 'opening' ? this.openings[this.selected.index] : undefined;
    if (chosen) {
      ctx.strokeStyle = 'rgba(2, 132, 199, 0.75)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(chosen.x1 * cw, chosen.z1 * ch);
      ctx.lineTo(chosen.x2 * cw, chosen.z2 * ch);
      ctx.stroke();
    }

    // Grab handles on the selected item
    const picked = this.selectedItem;
    if (picked) {
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      for (const [x, z] of [[picked.x1, picked.z1], [picked.x2, picked.z2]]) {
        ctx.beginPath();
        ctx.arc(x * cw, z * ch, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Active preview
    if (this.activeStart) {
      const sx = (this.activeStart.x / this.widthFt) * cw;
      const sy = (this.activeStart.z / this.lengthFt) * ch;
      const ex = (this.cursorFt.x / this.widthFt) * cw;
      const ey = (this.cursorFt.z / this.lengthFt) * ch;

      ctx.strokeStyle = '#db2777';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      if (this.tool === 'RECT') {
        ctx.strokeRect(Math.min(sx, ex), Math.min(sy, ey), Math.abs(ex - sx), Math.abs(ey - sy));
        const rw = Math.abs(this.cursorFt.x - this.activeStart.x).toFixed(1);
        const rd = Math.abs(this.cursorFt.z - this.activeStart.z).toFixed(1);
        ctx.fillStyle = '#db2777';
        ctx.font = 'bold 12px monospace';
        ctx.fillText(`${rw}' × ${rd}'`, (sx + ex) / 2, Math.min(sy, ey) - 8);
      } else {
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        const len = Math.hypot(this.cursorFt.x - this.activeStart.x, this.cursorFt.z - this.activeStart.z).toFixed(1);
        ctx.fillStyle = '#db2777';
        ctx.font = 'bold 12px monospace';
        ctx.fillText(`${len}'`, (sx + ex) / 2, (sy + ey) / 2 - 10);
      }
      ctx.setLineDash([]);
    }

    if (this.tool === 'SELECT') return;

    // CAD Crosshair
    const cx = (this.cursorFt.x / this.widthFt) * cw;
    const cy = (this.cursorFt.z / this.lengthFt) * ch;
    ctx.strokeStyle = 'rgba(2, 132, 199, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, ch);
    ctx.moveTo(0, cy);
    ctx.lineTo(cw, cy);
    ctx.stroke();
  }
}

function segDist(p: Pt, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1, dz = z2 - z1;
  const t = Math.max(0, Math.min(1, ((p.x - x1) * dx + (p.z - z1) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - x1 - t * dx, p.z - z1 - t * dz);
}

type Line = { x1: number; z1: number; x2: number; z2: number };
const onSegment = (o: Line, w: Line) =>
  segDist({ x: o.x1, z: o.z1 }, w.x1, w.z1, w.x2, w.z2) < 0.6 && segDist({ x: o.x2, z: o.z2 }, w.x1, w.z1, w.x2, w.z2) < 0.6;
