import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, HostListener, OnDestroy, ViewChild, inject } from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { DesignProject, FloorPlanWall } from '../../core/models/design-project.model';
import { AuthService } from '../../core/services/auth.service';
import { DesignService } from '../../core/services/design.service';
import {
  compressImageBlob,
  extractClipboardImageFromEvent,
  parseFloorPlanDataUrl,
  readClipboardImage
} from '../../core/utils/floor-plan-parser';
import {
  FloorPlanOpening,
  hitsWall,
  PlanPoint,
  ROOM_LABELS,
  roomClearArea,
  RoomZone,
  roomAt,
  roomStops,
  toFeet,
  tourRoute,
  walkBarriers,
  WallLine,
  walkMove
} from '../../core/utils/plan-geometry';
import { disposeObject } from '../../core/utils/three-resources';
import {
  createRoomLabelSprite,
  CUSTOM_MODELS,
  CustomFurnitureItem,
  CustomFurnitureKind,
  FURNITURE_PALETTE,
  HOUSE_THEMES,
  HouseThemeKey,
  ROOM_COLORS
} from './floorplan-3d-scene.helpers';
import { Batch } from './scene/batch';
import { FurnitureMaker } from './scene/furniture-models';
import { buildGarden } from './scene/garden';
import { buildHouse, House } from './scene/house';
import { MaterialLibrary } from './scene/materials';
import { furnishRooms, furnitureBarriers, PlacedModel } from './scene/room-layout';
import { Stage } from './scene/stage';
import { designToPlan, isOlderDesign, keepDraft, planToDesign, StudioPlan, takeDraft } from './saved-plan';
import { CadEditorComponent, CadPlan } from './cad-editor.component';
import {
  getInbuiltDesign,
  INBUILT_PRESETS,
  InbuiltPresetKey,
  renderDesignBlueprintDataUrl
} from './inbuilt-designs';

/** Eye level of the visitor, in feet. */
const EYE = 5.4;
/** Height at which the walls are cut in the open view from above. */
const CUT = 5.6;

@Component({
  selector: 'app-floorplan-3d',
  standalone: true,
  imports: [CommonModule, FormsModule, CadEditorComponent],
  templateUrl: './floorplan-3d.component.html',
  styleUrl: './floorplan-3d.component.scss'
})
export class Floorplan3dComponent implements AfterViewInit, OnDestroy {
  @ViewChild('viewportRef') viewportRef!: ElementRef<HTMLDivElement>;
  private minimapRef?: ElementRef<HTMLCanvasElement>;
  @ViewChild('minimapCanvas') set minimap(ref: ElementRef<HTMLCanvasElement> | undefined) {
    this.minimapRef = ref;
    this.drawMinimap();
  }

  private cdr = inject(ChangeDetectorRef);
  private designService = inject(DesignService);
  private auth = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private location = inject(Location);

  projectName = 'My 3D House';
  floorPlanImage = '';
  /** The untouched upload, while the plan still matches it; lets the detection be re-run. */
  uploadedImage = '';
  /** True when the plan came from a picture, which then stays as the underlay while editing. */
  fromPicture = false;
  walls: FloorPlanWall[] = [];
  rooms: RoomZone[] = [];
  openings: FloorPlanOpening[] = [];
  roomWidthFt = 36;
  roomLengthFt = 27;
  ceilingHeightFt = 10;
  wallColor = HOUSE_THEMES.NATURAL.wall;
  floorPlanOpacity = 0;
  threshold = 165;

  themeKey: HouseThemeKey = 'NATURAL';
  themeList: { key: HouseThemeKey; name: string; swatch: string }[] = (Object.keys(HOUSE_THEMES) as HouseThemeKey[]).map(key => ({
    key,
    name: HOUSE_THEMES[key].name,
    swatch: HOUSE_THEMES[key].swatch
  }));

  autoFurnish = true;
  showOpenings = true;
  showLabels = true;
  dollhouseCutaway = true;
  viewMode: 'CAD' | 'WALKTHROUGH' | 'ORBIT' | 'TOP' = 'ORBIT';
  autoTour = false;
  /** Room the visitor is standing in during the walkthrough. */
  currentRoom: RoomZone | null = null;
  dragOver = false;
  saving = false;
  /** The design was changed elsewhere since it was opened here. */
  conflict = false;
  error = '';
  status = '';

  /** The stored design being edited; saving updates it. */
  private opened?: DesignProject;
  /** Goes up with every other plan shown, so late answers for the previous one are ignored. */
  private planNumber = 0;
  private stage?: Stage;
  private camera?: THREE.PerspectiveCamera;
  private controls?: OrbitControls;
  private library = new MaterialLibrary();
  private roomGroup?: THREE.Group;
  private placedGroup?: THREE.Group;
  private house?: House;
  private layout: PlacedModel[] = [];
  private underlay?: { image: string; texture: THREE.Texture };
  inbuiltPresets = INBUILT_PRESETS;
  furniturePalette = FURNITURE_PALETTE;
  customFurniture: CustomFurnitureItem[] = [];
  selectedFurnitureId: string | null = null;

  private animId = 0;
  private resizeObserver?: ResizeObserver;
  private destroyed = false;

  private walkKeys = new Set<string>();
  private yaw = 0;
  private pitch = -0.05;
  private looking = false;
  private draggingFurniture = false;
  private raycaster = new THREE.Raycaster();
  private floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private lookPrev = { x: 0, y: 0 };
  private tour: PlanPoint[] = [];
  private tourAt = 0;
  /** A walk to a clicked spot ends there; the tour keeps going round. */
  private tourOnce = false;
  private speed = { forward: 0, strafe: 0 };
  private stride = 0;
  private press = { x: 0, y: 0, at: 0 };
  private barriers: WallLine[] = [];

  private getNdc(e: PointerEvent): THREE.Vector2 {
    const rect = this.stage!.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
  }

  private readonly onPointerDown = (e: PointerEvent) => {
    if (!this.stage || !this.camera) return;
    if (this.viewMode === 'WALKTHROUGH') {
      this.looking = true;
      this.press = { x: e.clientX, y: e.clientY, at: performance.now() };
      this.lookPrev = { x: e.clientX, y: e.clientY };
      this.stage.renderer.domElement.setPointerCapture(e.pointerId);
      return;
    }

    if (this.customFurniture.length && this.placedGroup) {
      this.raycaster.setFromCamera(this.getNdc(e), this.camera);
      const hits = this.raycaster.intersectObjects(this.placedGroup.children, true);
      let hitId: string | null = null;
      for (const hit of hits) {
        let obj: THREE.Object3D | null = hit.object;
        while (obj) {
          if (obj.userData['customFurnitureId']) {
            hitId = obj.userData['customFurnitureId'];
            break;
          }
          obj = obj.parent;
        }
        if (hitId) break;
      }

      if (hitId) {
        this.selectedFurnitureId = hitId;
        this.draggingFurniture = true;
        if (this.controls) this.controls.enabled = false;
        this.stage.renderer.domElement.setPointerCapture(e.pointerId);
        this.buildPlaced();
        this.cdr.markForCheck();
      } else if (this.selectedFurnitureId) {
        this.selectedFurnitureId = null;
        this.buildPlaced();
        this.cdr.markForCheck();
      }
    }
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    if (!this.camera) return;
    if (this.draggingFurniture && this.selectedFurnitureId) {
      this.raycaster.setFromCamera(this.getNdc(e), this.camera);
      const pt = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(this.floorPlane, pt)) {
        const item = this.customFurniture.find(f => f.id === this.selectedFurnitureId);
        if (item) {
          const mx = Math.max(1, this.roomWidthFt / 2 - 0.5);
          const mz = Math.max(1, this.roomLengthFt / 2 - 0.5);
          item.x = Math.max(-mx, Math.min(mx, Math.round(pt.x * 4) / 4));
          item.z = Math.max(-mz, Math.min(mz, Math.round(pt.z * 4) / 4));
          this.placedGroup?.children.find(c => c.userData['customFurnitureId'] === item.id)?.position.set(item.x, 0, item.z);
          this.stage?.shadowsChanged();
        }
      }
      return;
    }

    if (this.viewMode !== 'WALKTHROUGH' || !this.looking) return;
    if (this.autoTour && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > 6) this.autoTour = false;
    if (this.autoTour) return;
    const dx = e.clientX - this.lookPrev.x;
    const dy = e.clientY - this.lookPrev.y;
    this.lookPrev = { x: e.clientX, y: e.clientY };
    this.yaw -= dx * 0.005;
    this.pitch = Math.max(-1.1, Math.min(1.1, this.pitch - dy * 0.005));
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  };

  private readonly onPointerUp = (e: PointerEvent) => {
    const tapped = this.looking && e.type === 'pointerup' && performance.now() - this.press.at < 350 && Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) < 6;
    this.looking = false;
    if (tapped && this.viewMode === 'WALKTHROUGH') this.walkTo(e);
    if (this.draggingFurniture) {
      this.draggingFurniture = false;
      this.buildPlaced(); // people now walk around its new place
      if (this.controls && this.viewMode !== 'WALKTHROUGH') this.controls.enabled = true;
    }
  };

  ngAfterViewInit() {
    setTimeout(() => {
      if (!this.destroyed) {
        this.initThree();
        this.start();
      }
    }, 0);
  }

  ngOnDestroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.animId);
    this.resizeObserver?.disconnect();
    const el = this.stage?.renderer.domElement;
    el?.removeEventListener('pointerdown', this.onPointerDown);
    el?.removeEventListener('pointermove', this.onPointerMove);
    el?.removeEventListener('pointerup', this.onPointerUp);
    el?.removeEventListener('pointercancel', this.onPointerUp);
    this.controls?.dispose();
    this.underlay?.texture.dispose();
    this.stage?.dispose();
    this.library.dispose();
  }

  @HostListener('window:paste', ['$event'])
  async handlePaste(event: ClipboardEvent) {
    if ((event.target as HTMLElement)?.closest('input,textarea,select')) return;
    const file = extractClipboardImageFromEvent(event);
    if (!file) return;
    event.preventDefault();
    await this.processBlob(file);
  }

  @HostListener('window:keydown', ['$event'])
  onKeyDown(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
    const key = e.key.toLowerCase();
    if (this.viewMode === 'WALKTHROUGH' && ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(key)) {
      e.preventDefault();
      if (key !== 'shift') this.autoTour = false;
      this.walkKeys.add(key);
    } else if ((this.viewMode === 'ORBIT' || this.viewMode === 'TOP') && this.selectedFurnitureId) {
      if (key === 'r') {
        e.preventDefault();
        this.rotateSelectedFurniture();
      } else if (key === 'delete' || key === 'backspace') {
        e.preventDefault();
        this.deleteSelectedFurniture();
      }
    }
  }

  @HostListener('window:keyup', ['$event'])
  onKeyUp(e: KeyboardEvent) {
    this.walkKeys.delete(e.key.toLowerCase());
  }

  @HostListener('window:blur')
  onBlur() {
    this.walkKeys.clear();
  }

  async loadSample(preset: InbuiltPresetKey) {
    const design = getInbuiltDesign(preset);
    this.startNewPlan();
    this.projectName = design.name;
    this.roomWidthFt = design.widthFt;
    this.roomLengthFt = design.lengthFt;
    this.walls = design.walls.map(w => ({ ...w }));
    this.openings = design.openings.map(o => ({ ...o }));
    this.rooms = design.rooms.map(r => ({ ...r }));
    this.customFurniture = [];
    this.selectedFurnitureId = null;
    this.floorPlanImage = renderDesignBlueprintDataUrl(design);
    this.uploadedImage = '';
    this.fromPicture = false;
    this.error = '';

    if (this.viewMode === 'CAD') {
      this.buildRoom();
    } else {
      this.setViewMode(this.viewMode === 'WALKTHROUGH' ? 'ORBIT' : this.viewMode);
    }
    this.drawMinimap();
    this.status = `Loaded ${design.name} (${this.rooms.length} rooms, ${this.openings.length} doors/windows).`;
    this.cdr.markForCheck();
  }

  setTheme(key: HouseThemeKey) {
    this.themeKey = key;
    this.wallColor = HOUSE_THEMES[key].wall;
    this.buildRoom();
    this.drawMinimap();
  }

  get totalSqFt(): number {
    return Math.round(this.roomWidthFt * this.roomLengthFt);
  }

  focusRoom(room: RoomZone) {
    const { x: cx, z: cz } = this.roomCentre(room);
    if (!this.camera || !this.controls) return;
    if (this.viewMode === 'WALKTHROUGH') {
      this.autoTour = false;
      this.standIn(room);
      this.drawMinimap();
    } else {
      this.controls.target.set(cx, 1.4, cz);
      if (this.viewMode !== 'TOP') {
        this.camera.position.set(cx + 10, Math.min(this.ceilingHeightFt * 1.5, 13), cz + 12);
      }
      this.controls.update();
    }
    this.status = `Focused on ${room.label} (${this.roomSize(room)})`;
  }

  private roomCentre(room: RoomZone): PlanPoint {
    const a = roomClearArea(room);
    return { x: (a.x + a.width / 2 - 0.5) * this.roomWidthFt, z: (a.z + a.depth / 2 - 0.5) * this.roomLengthFt };
  }

  /** Width × depth for a box-shaped room; floor area when the shape is irregular. */
  private roomSize(room: RoomZone): string {
    const boxy = !room.outline || room.areaRatio > room.width * room.depth * 0.85;
    return boxy
      ? `${Math.round(room.width * this.roomWidthFt)}' × ${Math.round(room.depth * this.roomLengthFt)}'`
      : `${Math.round(room.areaRatio * this.totalSqFt)} sq ft`;
  }

  /** Resizes the whole plan; the other side follows so the drawing keeps its proportions. */
  setPlanSize(side: 'width' | 'length', feet: number) {
    const now = side === 'width' ? this.roomWidthFt : this.roomLengthFt;
    if (Number(feet) > 0) this.scalePlan(Number(feet) / now);
  }

  scalePlan(factor: number) {
    const k = Math.max(4 / Math.min(this.roomWidthFt, this.roomLengthFt), Math.min(100 / Math.max(this.roomWidthFt, this.roomLengthFt), factor));
    this.roomWidthFt = Math.round(this.roomWidthFt * k * 10) / 10;
    this.roomLengthFt = Math.round(this.roomLengthFt * k * 10) / 10;
    for (const item of this.customFurniture) { item.x *= k; item.z *= k; }
    if (this.viewMode === 'WALKTHROUGH') this.setViewMode('WALKTHROUGH');
    else {
      this.camera?.position.multiplyScalar(k);
      this.controls?.target.multiplyScalar(k);
      this.buildRoom();
      this.drawMinimap();
    }
    this.status = `Plan is now ${this.roomWidthFt}' × ${this.roomLengthFt}'.`;
  }

  downloadSnapshot() {
    if (!this.stage) return;
    const link = document.createElement('a');
    link.download = `${(this.projectName || 'floorplan-3d').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    link.href = this.stage.picture();
    link.click();
    this.status = 'Saved 3D PNG snapshot.';
  }

  async onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) await this.processBlob(file);
  }

  async onDrop(event: DragEvent) {
    event.preventDefault();
    this.dragOver = false;
    const file = event.dataTransfer?.files?.[0];
    if (file) await this.processBlob(file);
  }

  async pasteFromClipboard() {
    this.error = '';
    try {
      const blob = await readClipboardImage();
      if (!blob) {
        this.error = 'No image found in clipboard. Copy a floor plan first or press Ctrl+V.';
        return;
      }
      await this.processBlob(blob);
    } catch (err: any) {
      this.error = err?.message || 'Clipboard access denied. Press Ctrl+V to paste directly.';
    } finally {
      this.cdr.markForCheck();
    }
  }

  private async processBlob(blob: Blob) {
    this.error = '';
    this.status = 'Reading walls, doors and rooms from your plan…';
    this.cdr.markForCheck();
    try {
      const compressed = await compressImageBlob(blob);
      await new Promise(resolve => setTimeout(resolve, 40)); // let the message appear before the heavy work
      if (!await this.convertPicture(compressed.data)) return;
      this.startNewPlan();
      this.customFurniture = [];
      this.selectedFurnitureId = null;
      this.floorPlanOpacity = 0; // real floors are shown; the slider brings the drawing back
      this.projectName = (blob instanceof File && blob.name.replace(/\.[^.]*$/, '').slice(0, 160)) || 'My 3D House';
      this.setViewMode('ORBIT');
    } catch (err: any) {
      this.error = err?.message || 'Could not process this floor plan image.';
      this.status = '';
    } finally {
      this.cdr.markForCheck();
    }
  }

  /** Builds the plan from a picture. Leaves the current plan alone when no walls are found. */
  private async convertPicture(image: string, threshold?: number): Promise<boolean> {
    const parsed = await parseFloorPlanDataUrl(image, threshold);
    if (this.destroyed) return false;
    if (parsed.walls.length < 3) {
      this.status = '';
      this.error = 'No walls were found in this picture. Use a straight, flat floor plan with clear wall lines (not a photo taken at an angle).';
      return false;
    }
    this.error = '';
    this.uploadedImage = image;
    this.fromPicture = true;
    this.floorPlanImage = parsed.image;
    this.threshold = Math.max(60, Math.min(210, parsed.threshold));
    this.walls = parsed.walls;
    this.rooms = parsed.rooms;
    this.openings = parsed.openings;
    if (threshold === undefined) {
      this.roomWidthFt = parsed.suggestedWidthFt;
      this.roomLengthFt = parsed.suggestedLengthFt;
    }
    const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const doors = this.openings.filter(o => o.kind === 'door').length;
    this.status = `Built in 3D: ${count(this.rooms.length, 'room')}, ${count(doors, 'door')}, ${count(this.openings.length - doors, 'window')}. `
      + (parsed.scaledFromDoors ? 'Size estimated from the door widths' : 'Size is a guess')
      + '; set the real size below. Room types are guesses too.'
      + (this.rooms.length ? '' : ' No closed rooms were found: try the sensitivity slider, or close the gaps in 2D Edit.');
    return true;
  }

  async reanalyze() {
    if (!this.uploadedImage) return;
    try {
      if (await this.convertPicture(this.uploadedImage, this.threshold)) {
        this.buildRoom();
        this.drawMinimap();
      }
    } catch (err: any) {
      this.error = err?.message || 'Could not process this floor plan image.';
    } finally {
      this.cdr.markForCheck();
    }
  }

  clearPlan() {
    this.startNewPlan();
    this.floorPlanImage = '';
    this.uploadedImage = '';
    this.fromPicture = false;
    this.walls = [];
    this.rooms = [];
    this.openings = [];
    this.error = '';
    this.status = '';
    this.autoTour = false;
    this.buildRoom();
    this.drawMinimap();
  }

  setViewMode(mode: 'CAD' | 'WALKTHROUGH' | 'ORBIT' | 'TOP') {
    const wasSplit = this.viewMode === 'CAD';
    this.viewMode = mode;
    this.walkKeys.clear();
    this.speed = { forward: 0, strafe: 0 };
    if (mode !== 'WALKTHROUGH') this.autoTour = false;
    this.buildRoom();
    if (!this.camera || !this.controls) return;

    if (mode === 'WALKTHROUGH') {
      this.camera.fov = 66;
      this.camera.updateProjectionMatrix();
      this.controls.enabled = false;
      this.standIn(this.rooms.reduce<RoomZone | undefined>((a, b) => (a && a.areaRatio >= b.areaRatio ? a : b), undefined));
    } else {
      this.camera.fov = 45;
      this.camera.updateProjectionMatrix();
      this.controls.enabled = true;
      this.frameHouse();
      // Entering or leaving the split view changes the shape of the 3D pane a moment later
      if ((mode === 'CAD') !== wasSplit) setTimeout(() => { if (!this.destroyed && this.viewMode === mode) this.frameHouse(); });
    }
    this.drawMinimap();
  }

  /** Puts the camera far enough back to see the whole house, whatever its size and the shape of the view. */
  private frameHouse() {
    if (!this.camera || !this.controls) return;
    if (this.viewMode === 'TOP') {
      this.camera.position.set(0, Math.max(this.roomWidthFt, this.roomLengthFt) * 1.25, 0.01);
    } else {
      const el = this.viewportRef.nativeElement;
      const aspect = (el.clientWidth || 4) / (el.clientHeight || 3);
      const reach = Math.max(12, (Math.hypot(this.roomWidthFt, this.roomLengthFt) * 1.06) / Math.min(1, aspect * 0.72));
      this.camera.position.set(reach * 0.46, reach * 0.72, reach * 0.68);
    }
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  private drawBlueprint() {
    return renderDesignBlueprintDataUrl({ widthFt: this.roomWidthFt, lengthFt: this.roomLengthFt, walls: this.walls, openings: this.openings, rooms: this.rooms });
  }

  /** Follows every edit made in the 2D editor. */
  onPlanChange(plan: CadPlan) {
    this.walls = plan.walls;
    this.openings = plan.openings;
    this.rooms = plan.rooms;
    this.uploadedImage = ''; // re-reading the picture would now throw these edits away
    if (!this.fromPicture) {
      this.floorPlanImage = this.drawBlueprint();
    }
    this.buildRoom();
    this.status = `${this.rooms.length} rooms, ${this.walls.length} walls, ${this.openings.length} doors/windows.`;
  }

  walkStep(forward: number, strafe: number) {
    if (!this.camera || this.viewMode !== 'WALKTHROUGH') return;
    this.autoTour = false;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const { x, z } = walkMove(this.barriers, this.camera.position, -sin * forward + cos * strafe, -cos * forward - sin * strafe);
    // The garden can be visited too, up to the hedge
    const mx = this.roomWidthFt / 2 + 18, mz = this.roomLengthFt / 2 + 18;
    this.camera.position.x = Math.max(-mx, Math.min(mx, x));
    this.camera.position.z = Math.max(-mz, Math.min(mz, z));
  }

  /** The nearest place to a point where a person can stand. */
  private freeSpot(p: PlanPoint): PlanPoint {
    for (let r = 0; r < 12; r += 0.5) {
      for (let k = 0, n = Math.max(1, Math.round(r * 8)); k < n; k++) {
        const a = (k / n) * Math.PI * 2, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
        if (!hitsWall(this.barriers, x, z, 0.7)) return { x, z };
      }
    }
    return p;
  }

  /** Stands the visitor in a room, at the spot with the longest view across it. */
  private standIn(room?: RoomZone) {
    if (!this.camera) return;
    const w = this.roomWidthFt, l = this.roomLengthFt, a = room ? roomClearArea(room) : { x: 0.1, z: 0.1, width: 0.8, depth: 0.8 };
    const middle = { x: (a.x + a.width / 2 - 0.5) * w, z: (a.z + a.depth / 2 - 0.5) * l };
    // Try places all over the room and keep the one with the widest view of it
    const tall = [
      ...walkBarriers(this.walls, this.openings, w, l), ...this.openings.map(o => toFeet(o, w, l)),
      ...furnitureBarriers(this.layout.filter(i => ['wardrobe', 'fridge', 'bookcase'].includes(i.kind)))
    ];
    for (const d of this.house?.doors ?? []) for (const leaf of d.leaves) { // doors nearby stand open
      const { x, z } = leaf.pivot.position, turn = leaf.closed + leaf.swing, long = d.width / d.leaves.length;
      tall.push({ x1: x, z1: z, x2: x + Math.cos(turn) * long, z2: z - Math.sin(turn) * long, half: 0.1 });
    }
    const x0 = (a.x - 0.5) * w, x1 = x0 + a.width * w, z0 = (a.z - 0.5) * l, z1 = z0 + a.depth * l, pieces = this.layout.filter(i => i.solid && i.room === room);
    const view = (x: number, z: number, yaw: number) => {
      const inView = (i: PlacedModel) => {
        const off = Math.atan2(x - i.x, z - i.z) - yaw;
        return Math.hypot(i.x - x, i.z - z) > 2 && Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.65;
      };
      let sum = pieces.filter(inView).length * 4, ahead = 0;
      for (const side of [-0.45, -0.2, 0, 0.2, 0.45]) {
        let far = 0.5;
        for (; far < 16; far += 0.5) {
          const px = x - Math.sin(yaw + side) * far, pz = z - Math.cos(yaw + side) * far;
          if (px < x0 || px > x1 || pz < z0 || pz > z1 || hitsWall(tall, px, pz, 0)) break;
        }
        sum += far;
        if (!side) ahead = far;
      }
      // Nothing close by at the edges of the picture: a door leaf or a wall there hides half of the room
      for (const side of [-0.7, 0.7]) for (const near of [0.8, 1.6, 2.4]) {
        const px = x - Math.sin(yaw + side) * near, pz = z - Math.cos(yaw + side) * near;
        if (hitsWall(tall, px, pz, 0.15)) { sum -= near < 1 ? 12 : near < 2 ? 8 : 4; break; }
      }
      return ahead < 3 ? sum - 12 : sum; // not with the nose against something
    };
    let best = { ...this.freeSpot(middle), yaw: 0, value: 0 };
    const nx = Math.min(9, Math.max(1, Math.round(a.width * w / 1.2))), nz = Math.min(9, Math.max(1, Math.round(a.depth * l / 1.2)));
    for (let i = 0; i < nx * nz; i++) {
      const x = (a.x + (a.width * ((i % nx) + 0.5)) / nx - 0.5) * w, z = (a.z + (a.depth * (Math.floor(i / nx) + 0.5)) / nz - 0.5) * l;
      if (hitsWall(this.barriers, x, z, 0.65)) continue;
      for (let k = 0; k < 16; k++) {
        const yaw = (k * Math.PI) / 8, value = view(x, z, yaw);
        if (value > best.value) best = { x, z, yaw, value };
      }
    }
    this.camera.position.set(best.x, EYE, best.z);
    this.yaw = best.yaw;
    this.pitch = -Math.min(0.42, 1.5 / Math.max(3, Math.min(a.width * w, a.depth * l))); // look further down in small rooms
    this.speed = { forward: 0, strafe: 0 };
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    this.settleDoors(true);
  }

  /** Walks to the clicked spot, around walls and furniture. */
  private walkTo(e: PointerEvent) {
    if (!this.stage || !this.camera || !this.roomGroup) return;
    this.raycaster.setFromCamera(this.getNdc(e), this.camera);
    const hit = this.raycaster.intersectObject(this.roomGroup, true)[0];
    if (!hit || hit.distance > 60) return;
    const target = this.freeSpot({ x: hit.point.x, z: hit.point.z });
    const route = tourRoute(this.barriers, [{ x: this.camera.position.x, z: this.camera.position.z }, target], this.roomWidthFt, this.roomLengthFt);
    if (route.length < 2) { this.autoTour = false; return; }
    this.tour = route;
    this.tourAt = 0;
    this.tourOnce = true;
    this.autoTour = true;
    this.cdr.markForCheck();
  }

  get touring() { return this.autoTour && !this.tourOnce; }

  toggleAutoTour() {
    if (this.viewMode !== 'WALKTHROUGH') this.setViewMode('WALKTHROUGH');
    if (!this.camera) return;
    if (this.touring) { this.autoTour = false; return; }
    this.tour = tourRoute(this.barriers, [{ x: this.camera.position.x, z: this.camera.position.z }, ...this.rooms.map(r => roomStops(r, this.roomWidthFt, this.roomLengthFt))], this.roomWidthFt, this.roomLengthFt);
    this.tourAt = 0;
    this.tourOnce = false;
    this.autoTour = this.tour.length > 1;
    if (!this.autoTour) this.status = 'No other room can be reached from here. Add doors in 2D Edit to connect the rooms.';
  }

  /** Walks the tour route, turning smoothly towards the path ahead, then returns the same way. */
  private stepTour(dt: number) {
    if (!this.camera) return;
    const last = this.tour.length - 1;
    this.tourAt += dt * (this.tourOnce ? 13 : 8); // route points are half a foot apart
    if (this.tourAt >= last) {
      if (this.tourOnce) {
        this.autoTour = false;
        this.cdr.markForCheck();
        return;
      }
      this.tour.reverse();
      this.tourAt = 0;
    }
    const i = Math.floor(this.tourAt), f = this.tourAt - i;
    const a = this.tour[i], b = this.tour[Math.min(last, i + 1)], ahead = this.tour[Math.min(last, i + 7)];
    this.camera.position.set(a.x + (b.x - a.x) * f, this.eyeHeight(dt, 4), a.z + (b.z - a.z) * f);
    const dx = ahead.x - this.camera.position.x, dz = ahead.z - this.camera.position.z;
    if (Math.hypot(dx, dz) > 0.4) {
      const turn = Math.atan2(-dx, -dz) - this.yaw;
      this.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 2.4);
    }
    this.pitch += (-0.07 - this.pitch) * Math.min(1, dt * 3);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  /** Walks with the keys: speeds up and slows down gently instead of jerking. */
  private stepKeys(dt: number) {
    if (!this.camera) return;
    const held = (...keys: string[]) => (keys.some(k => this.walkKeys.has(k)) ? 1 : 0), pace = held('shift') ? 14 : 7.5;
    let forward = held('w', 'arrowup') - held('s', 'arrowdown'), strafe = held('d', 'arrowright') - held('a', 'arrowleft');
    if (forward && strafe) { forward *= Math.SQRT1_2; strafe *= Math.SQRT1_2; }
    const ease = 1 - Math.exp(-dt * 9);
    this.speed.forward += (forward * pace - this.speed.forward) * ease;
    this.speed.strafe += (strafe * pace - this.speed.strafe) * ease;
    const going = Math.hypot(this.speed.forward, this.speed.strafe);
    if (going > 0.05) this.walkStep(this.speed.forward * dt, this.speed.strafe * dt);
    this.camera.position.y = this.eyeHeight(dt, going > 0.05 ? going : 0);
  }

  /** Eye level with the slight rise and fall of footsteps. */
  private eyeHeight(dt: number, pace: number): number {
    const now = this.camera!.position.y;
    if (pace) { this.stride += dt * pace * 1.25; return now + (EYE + Math.sin(this.stride) * 0.045 - now) * Math.min(1, dt * 14); }
    return Math.abs(now - EYE) < 0.002 ? EYE : now + (EYE - now) * Math.min(1, dt * 8);
  }

  /** Doors stand ajar in the open view; in the walkthrough they open for whoever comes near. */
  private settleDoors(atOnce: boolean, dt = 0) {
    if (!this.house || !this.camera) return;
    const walking = this.viewMode === 'WALKTHROUGH';
    let moved = false, settled = false;
    for (const d of this.house.doors) {
      const near = Math.hypot(d.x - this.camera.position.x, d.z - this.camera.position.z) < (d.open > 0.5 ? 6.5 : 5.5);
      const want = !walking ? 0.72 : near ? 0.97 : 0;
      if (Math.abs(d.open - want) < 0.001) continue;
      const next = atOnce || d.open < 0 ? want : d.open + (want - d.open) * Math.min(1, dt * 5);
      d.open = Math.abs(next - want) < 0.004 ? want : next;
      settled ||= d.open === want;
      for (const leaf of d.leaves) leaf.pivot.rotation.y = leaf.closed + leaf.swing * d.open;
      moved = true;
    }
    // Shadows take long to redraw, so they follow once a door has come to rest
    if (settled) this.stage?.shadowsChanged();
    else if (moved) this.stage?.changed();
  }

  private noteRoom() {
    const p = this.camera!.position, room = roomAt(this.rooms, p.x / this.roomWidthFt + 0.5, p.z / this.roomLengthFt + 0.5) ?? null;
    if (room === this.currentRoom) return;
    this.currentRoom = room;
    this.stage?.lightNear(p.x, p.z);
    this.cdr.markForCheck();
  }

  get currentRoomSize() { return this.currentRoom ? this.roomSize(this.currentRoom) : ''; }

  roomBadgeColor(kind: RoomZone['kind']): string {
    return ROOM_COLORS[kind];
  }

  setRoomKind(room: RoomZone, kind: RoomZone['kind']) {
    room.kind = kind;
    room.label = ROOM_LABELS[kind];
    this.buildRoom();
    this.drawMinimap();
    this.status = `Updated room to ${room.label} with matching furniture.`;
  }

  get selectedFurniture(): CustomFurnitureItem | undefined {
    return this.customFurniture.find(f => f.id === this.selectedFurnitureId);
  }

  addCustomFurniture(kind: CustomFurnitureKind) {
    const spec = this.furniturePalette.find(p => p.kind === kind);
    if (!spec) return;
    const offset = (this.customFurniture.length % 5 - 2) * 1.4;
    const item: CustomFurnitureItem = {
      id: `cf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind,
      name: spec.name,
      x: offset,
      z: offset * 0.6,
      rotation: 0,
      color: spec.defaultColor,
      widthFt: spec.widthFt,
      depthFt: spec.depthFt
    };
    this.customFurniture.push(item);
    this.selectedFurnitureId = item.id;
    this.buildPlaced();
    this.status = `Added ${spec.name}. Drag on floor to move, press R to rotate.`;
  }

  rotateSelectedFurniture() {
    const item = this.selectedFurniture;
    if (!item) return;
    item.rotation = (item.rotation + Math.PI / 4) % (Math.PI * 2);
    this.buildPlaced();
  }

  deleteSelectedFurniture() {
    if (!this.selectedFurnitureId) return;
    this.customFurniture = this.customFurniture.filter(f => f.id !== this.selectedFurnitureId);
    this.selectedFurnitureId = null;
    this.buildPlaced();
  }

  updateSelectedFurnitureColor(color: string) {
    const item = this.selectedFurniture;
    if (!item) return;
    item.color = color;
    this.buildPlaced();
  }

  private get plan(): StudioPlan {
    return {
      name: this.projectName, widthFt: this.roomWidthFt, lengthFt: this.roomLengthFt, ceilingFt: this.ceilingHeightFt,
      theme: this.themeKey, wallColor: this.wallColor, autoFurnish: this.autoFurnish,
      image: this.floorPlanImage, fromPicture: this.fromPicture, imageOpacity: this.floorPlanOpacity,
      walls: this.walls, openings: this.openings, rooms: this.rooms, furniture: this.customFurniture
    };
  }

  /** From here on, saving makes a new design instead of changing the one that was open. */
  private startNewPlan() {
    this.opened = undefined;
    this.conflict = false;
    this.saving = false;
    this.planNumber++;
    this.location.replaceState('/floorplan-3d');
  }

  /** Shows a design from the account, or one kept while its owner was logging in. */
  private showDesign(design: DesignProject) {
    const plan = designToPlan(design);
    this.startNewPlan();
    this.opened = design;
    if (design.id) this.location.replaceState('/floorplan-3d', `designId=${encodeURIComponent(design.id)}`);
    this.projectName = plan.name;
    this.roomWidthFt = plan.widthFt;
    this.roomLengthFt = plan.lengthFt;
    this.ceilingHeightFt = plan.ceilingFt;
    this.themeKey = plan.theme;
    this.wallColor = plan.wallColor;
    this.autoFurnish = plan.autoFurnish;
    this.walls = plan.walls;
    this.openings = plan.openings;
    this.rooms = plan.rooms;
    this.customFurniture = plan.furniture;
    this.selectedFurnitureId = null;
    this.uploadedImage = '';
    this.fromPicture = plan.fromPicture;
    this.floorPlanImage = plan.image || this.drawBlueprint();
    this.floorPlanOpacity = plan.imageOpacity;
    this.error = '';
    this.setViewMode('ORBIT');
    this.status = isOlderDesign(design)
      ? `Opened ${plan.name}. It was saved before doors, windows and room names were kept: add them in 2D Edit, then save again.`
      : `Opened ${plan.name} (${this.rooms.length} rooms, ${this.openings.length} doors/windows).`;
    this.cdr.markForCheck();
  }

  /** Decides what the studio starts with: a plan waiting to be saved, the design in the link, or a sample. */
  private start() {
    const designId = this.route.snapshot.queryParamMap.get('designId');
    const draft = takeDraft(designId), user = this.auth.isLoggedIn() ? this.auth.currentUser() : null;
    if (draft && (!draft.userId || !user || draft.userId === user.id)) {
      this.showDesign(draft);
      if (user) this.save(); // saving is what they logged in for
      else this.status = 'Your plan is still here. Log in to save it.';
      return;
    }
    void this.loadSample('APARTMENT');
    if (!designId) return;
    if (!user) {
      this.router.navigate(['/login'], { queryParams: { returnUrl: `/floorplan-3d?designId=${encodeURIComponent(designId)}` } });
      return;
    }
    const plan = this.planNumber;
    this.status = 'Opening your design…';
    this.designService.getDesignById(designId).subscribe({
      next: design => { if (!this.destroyed && plan === this.planNumber) this.showDesign(design); },
      error: err => {
        if (this.destroyed || plan !== this.planNumber) return;
        this.status = '';
        this.error = err?.status === 404 ? 'This design was not found in your account.' : 'Could not open this design. Go back to Saved designs and try again.';
        this.cdr.markForCheck();
      }
    });
  }

  /** Keeps the plan in this tab and asks the visitor to log in; `start` picks it up again. */
  private logInToSave(design: DesignProject) {
    if (!keepDraft(design)) {
      this.error = 'You are logged out, and this browser has no room to keep the plan while you log in. Export a PNG before leaving this page.';
      return;
    }
    const returnUrl = '/floorplan-3d' + (design.id ? `?designId=${encodeURIComponent(design.id)}` : '');
    this.router.navigate(['/login'], { queryParams: { returnUrl } });
  }

  /** Saves changes to the open design, or a new design when there is none. */
  save(asCopy = false) {
    if (!this.floorPlanImage || this.saving) return;
    if (asCopy) {
      this.projectName = `${this.projectName.trim().slice(0, 153)} (copy)`;
      this.forgetIdentity();
    }
    // Our own drawing also shows room types and size, which may have changed since it was made
    if (!this.fromPicture) this.floorPlanImage = this.drawBlueprint();
    const design = planToDesign(this.plan, this.layout, this.opened);
    if (!this.auth.isLoggedIn()) { this.logInToSave(design); return; }
    this.saving = true;
    this.conflict = false;
    this.error = '';
    const plan = this.planNumber;
    this.designService.saveDesign(design).subscribe({
      next: saved => {
        if (this.destroyed || plan !== this.planNumber) return; // another plan is open by now
        this.saving = false;
        this.opened = saved;
        this.location.replaceState('/floorplan-3d', `designId=${encodeURIComponent(saved.id!)}`);
        this.status = design.id ? 'Changes saved to your account.' : 'Design saved to your account. You can reopen it from Saved designs.';
        this.cdr.markForCheck();
      },
      error: err => {
        if (this.destroyed || plan !== this.planNumber) return;
        this.saving = false;
        this.status = '';
        if (err?.status === 401) this.logInToSave(design);
        else if (err?.status === 404 && design.id) { this.forgetIdentity(); this.save(); return; } // deleted meanwhile: keep the work as a new design
        else if (err?.status === 409) {
          this.conflict = true;
          this.error = 'This design was changed in another window. Save yours as a copy, or open it again from Saved designs.';
        } else this.error = err?.error?.message || 'Could not save design. Keep this page open and try again.';
        this.cdr.markForCheck();
      }
    });
  }

  private forgetIdentity() {
    if (this.opened) this.opened = { ...this.opened, id: undefined, version: undefined };
  }

  private initThree() {
    const container = this.viewportRef?.nativeElement;
    if (!container) return;
    this.stage = new Stage(container);
    this.camera = this.stage.camera;
    const el = this.stage.renderer.domElement;
    this.controls = new OrbitControls(this.camera, el);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.06;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 150;

    this.buildRoom();
    this.setViewMode('ORBIT');

    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointercancel', this.onPointerUp);

    this.resizeObserver = new ResizeObserver(() => {
      if (container.clientWidth && container.clientHeight && !this.destroyed) this.stage?.resize();
    });
    this.resizeObserver.observe(container);

    let last = performance.now();
    const tick = () => {
      this.animId = requestAnimationFrame(tick);
      const now = performance.now();
      const real = (now - last) / 1000, dt = Math.min(0.05, real);
      last = now;
      if (document.hidden || !this.stage) return;

      const walking = this.viewMode === 'WALKTHROUGH';
      if (walking) {
        if (this.autoTour) this.stepTour(dt);
        else this.stepKeys(dt);
        this.noteRoom();
      } else {
        this.controls?.update();
      }
      this.settleDoors(false, dt);
      if (this.stage.frame(real) && walking) this.drawMinimap();
    };
    tick();
  }

  /** Rebuilds the whole house from the plan. */
  buildRoom() {
    if (!this.stage) return;
    disposeObject(this.roomGroup);
    for (const tag of [...this.stage.tags.children]) disposeObject(tag);

    const theme = HOUSE_THEMES[this.themeKey], w = this.roomWidthFt, l = this.roomLengthFt, inside = this.viewMode === 'WALKTHROUGH';
    const cutaway = this.viewMode === 'TOP' || (!inside && this.dollhouseCutaway);
    const height = cutaway ? Math.min(this.ceilingHeightFt, CUT) : this.ceilingHeightFt;
    const group = (this.roomGroup = new THREE.Group());

    this.house = buildHouse(
      { walls: this.walls, openings: this.openings, rooms: this.rooms, widthFt: w, lengthFt: l },
      theme.house, this.library,
      { height, roofed: inside, showOpenings: this.showOpenings, curtains: this.autoFurnish, night: theme.night, wallColor: this.wallColor }
    );
    group.add(this.house.group, buildGarden(this.house.outline, this.house.doors, w, l, theme.garden, this.library));

    this.layout = this.autoFurnish ? furnishRooms(this.walls, this.openings, this.rooms, w, l) : [];
    const batch = new Batch(), maker = new FurnitureMaker(this.library, theme.furnishing);
    this.layout.forEach((item, seed) => {
      batch.at(item.x, item.z, item.turn);
      maker.build(batch, { kind: item.kind, w: item.w, d: item.d, top: height, night: theme.night, windows: item.windows, seed });
    });
    group.add(batch.build());

    if (this.showLabels && !inside) {
      for (const room of this.rooms) {
        const area = roomClearArea(room), { x, z } = this.roomCentre(room);
        if (area.width * w <= 3.5 || area.depth * l <= 3.5) continue;
        const tag = createRoomLabelSprite(room.label, this.roomSize(room), ROOM_COLORS[room.kind]);
        tag.position.set(x, height + 0.9, z);
        this.stage.tags.add(tag);
      }
    }
    this.addUnderlay(group);

    this.stage.setTheme(theme);
    this.stage.setHouse(this.house, inside);
    this.stage.scene.add(group);
    this.currentRoom = null;
    this.buildPlaced();
    this.settleDoors(true);
  }

  /** The original drawing, laid over the floor. */
  private addUnderlay(group: THREE.Group) {
    if (!this.floorPlanImage || this.floorPlanOpacity < 0.02) return;
    if (this.underlay?.image !== this.floorPlanImage) {
      this.underlay?.texture.dispose();
      const texture = new THREE.TextureLoader().load(this.floorPlanImage, () => this.stage?.changed());
      texture.colorSpace = THREE.SRGBColorSpace;
      this.underlay = { image: this.floorPlanImage, texture };
    }
    const sheet = new THREE.Mesh(
      new THREE.PlaneGeometry(this.roomWidthFt, this.roomLengthFt),
      new THREE.MeshBasicMaterial({ map: this.underlay.texture, transparent: true, opacity: this.floorPlanOpacity, depthWrite: false })
    );
    sheet.rotation.x = -Math.PI / 2;
    sheet.position.y = 0.08;
    group.add(sheet);
  }

  /** Rebuilds only the pieces people placed themselves, and what the visitor bumps into. */
  private buildPlaced() {
    if (!this.stage) return;
    disposeObject(this.placedGroup);
    const theme = HOUSE_THEMES[this.themeKey], group = (this.placedGroup = new THREE.Group()), maker = new FurnitureMaker(this.library, theme.furnishing);
    const top = this.viewMode === 'WALKTHROUGH' || !this.dollhouseCutaway ? this.ceilingHeightFt : Math.min(this.ceilingHeightFt, CUT);
    for (const item of this.customFurniture) {
      const b = new Batch();
      maker.build(b, { kind: CUSTOM_MODELS[item.kind], w: item.widthFt, d: item.depthFt, color: parseInt(item.color.slice(1), 16), top, night: theme.night });
      const piece = b.build();
      piece.position.set(item.x, 0, item.z);
      piece.rotation.y = item.rotation;
      piece.userData['customFurnitureId'] = item.id;
      if (this.viewMode !== 'WALKTHROUGH' && item.id === this.selectedFurnitureId) {
        const r = Math.hypot(item.widthFt, item.depthFt) * 0.54;
        const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.14, 64), new THREE.MeshBasicMaterial({ color: 0x0ea5e9, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.09;
        piece.add(ring);
      }
      group.add(piece);
    }
    this.stage.scene.add(group);
    this.barriers = [
      ...walkBarriers(this.walls, this.openings, this.roomWidthFt, this.roomLengthFt),
      ...furnitureBarriers(this.layout.filter(i => i.solid)),
      ...furnitureBarriers(this.customFurniture.map(i => ({ x: i.x, z: i.z, turn: i.rotation, w: i.widthFt, d: i.depthFt })))
    ];
    this.stage.shadowsChanged();
  }

  private drawMinimap() {
    const canvas = this.minimapRef?.nativeElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const mw = canvas.width;
    const mh = Math.round(Math.max(70, Math.min(230, (mw * this.roomLengthFt) / this.roomWidthFt)));
    if (canvas.height !== mh) canvas.height = mh;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, mw, mh);

    for (const room of this.rooms) {
      ctx.fillStyle = ROOM_COLORS[room.kind] + '55';
      ctx.beginPath();
      if (room.outline) room.outline.forEach((p, i) => (i ? ctx.lineTo(p.x * mw, p.z * mh) : ctx.moveTo(p.x * mw, p.z * mh)));
      else ctx.rect(room.x * mw, room.z * mh, room.width * mw, room.depth * mh);
      ctx.fill();
      const area = roomClearArea(room);
      if (area.width * mw > 32 && area.depth * mh > 14) {
        ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
        ctx.font = '600 9px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(room.label.split(' ')[0], (area.x + area.width / 2) * mw, (area.z + area.depth / 2) * mh + 3, area.width * mw - 4);
      }
    }

    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 3;
    for (const w of this.walls) {
      ctx.beginPath();
      ctx.moveTo(w.x1 * mw, w.z1 * mh);
      ctx.lineTo(w.x2 * mw, w.z2 * mh);
      ctx.stroke();
    }

    if (this.showOpenings) {
      for (const op of this.openings) {
        ctx.strokeStyle = op.kind === 'door' ? '#f59e0b' : '#38bdf8';
        ctx.lineWidth = op.kind === 'door' ? 3 : 4;
        ctx.beginPath();
        ctx.moveTo(op.x1 * mw, op.z1 * mh);
        ctx.lineTo(op.x2 * mw, op.z2 * mh);
        ctx.stroke();
      }
    }

    if (this.viewMode === 'WALKTHROUGH' && this.camera) {
      const px = (this.camera.position.x / this.roomWidthFt + 0.5) * mw;
      const py = (this.camera.position.z / this.roomLengthFt + 0.5) * mh;
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - Math.sin(this.yaw) * 16, py - Math.cos(this.yaw) * 16);
      ctx.stroke();
    }
  }
}
