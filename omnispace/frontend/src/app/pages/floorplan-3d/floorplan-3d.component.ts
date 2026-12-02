import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, HostListener, OnDestroy, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FloorPlanWall } from '../../core/models/design-project.model';
import { PlacedFurniture } from '../../core/models/furniture-item.model';
import { AuthService } from '../../core/services/auth.service';
import { DesignService } from '../../core/services/design.service';
import {
  compressImageBlob,
  extractClipboardImageFromEvent,
  FloorPlanOpening,
  parseFloorPlanDataUrl,
  readClipboardImage,
  RoomZone
} from '../../core/utils/floor-plan-parser';
import { disposeObject } from '../../core/utils/three-resources';
import {
  addDetailedRoomFurniture,
  addExteriorSite,
  buildOpening3D,
  buildStandaloneFurniture3D,
  createPlankFloorTexture,
  createRoomLabelSprite,
  createTileFloorTexture,
  CustomFurnitureItem,
  CustomFurnitureKind,
  FURNITURE_PALETTE,
  HOUSE_THEMES,
  splitWallsAroundWindows
} from './floorplan-3d-scene.helpers';
import { CadConvertPayload, CadEditorComponent } from './cad-editor.component';
import {
  getInbuiltDesign,
  INBUILT_PRESETS,
  InbuiltPresetKey,
  renderDesignBlueprintDataUrl
} from './inbuilt-designs';

type HouseThemeKey = keyof typeof HOUSE_THEMES;

@Component({
  selector: 'app-floorplan-3d',
  standalone: true,
  imports: [CommonModule, FormsModule, CadEditorComponent],
  templateUrl: './floorplan-3d.component.html',
  styleUrl: './floorplan-3d.component.scss'
})
export class Floorplan3dComponent implements AfterViewInit, OnDestroy {
  @ViewChild('viewportRef') viewportRef!: ElementRef<HTMLDivElement>;
  @ViewChild('minimapCanvas') minimapRef?: ElementRef<HTMLCanvasElement>;

  private cdr = inject(ChangeDetectorRef);
  private designService = inject(DesignService);
  private auth = inject(AuthService);
  private router = inject(Router);

  projectName = 'Colorful 3D House';
  floorPlanImage = '';
  walls: FloorPlanWall[] = [];
  rooms: RoomZone[] = [];
  openings: FloorPlanOpening[] = [];
  roomWidthFt = 36;
  roomLengthFt = 27;
  ceilingHeightFt = 10;
  wallColor = '#FFF8F0';
  floorPlanOpacity = 0.55;
  threshold = 140;

  themeKey: HouseThemeKey = 'VIBRANT';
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
  dragOver = false;
  saving = false;
  error = '';
  status = '';

  private scene: any;
  private camera: any;
  private renderer: any;
  private controls: any;
  private roomGroup: any;
  inbuiltPresets = INBUILT_PRESETS;
  furniturePalette = FURNITURE_PALETTE;
  customFurniture: CustomFurnitureItem[] = [];
  selectedFurnitureId: string | null = null;

  private hemiLight: any;
  private sunLight: any;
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
  private tourTime = 0;

  private getNdc(e: PointerEvent): THREE.Vector2 {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
  }

  private readonly onPointerDown = (e: PointerEvent) => {
    if (!this.renderer || !this.camera) return;
    if (this.viewMode === 'WALKTHROUGH') {
      this.autoTour = false;
      this.looking = true;
      this.lookPrev = { x: e.clientX, y: e.clientY };
      this.renderer.domElement.setPointerCapture(e.pointerId);
      return;
    }

    if (this.customFurniture.length && this.roomGroup) {
      this.raycaster.setFromCamera(this.getNdc(e), this.camera);
      const hits = this.raycaster.intersectObjects(this.roomGroup.children, true);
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
        this.renderer.domElement.setPointerCapture(e.pointerId);
        this.buildRoom();
        this.cdr.markForCheck();
      } else if (this.selectedFurnitureId) {
        this.selectedFurnitureId = null;
        this.buildRoom();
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
          const mesh = this.roomGroup?.children.find((c: THREE.Object3D) => c.userData['customFurnitureId'] === item.id);
          mesh?.position.set(item.x, 0, item.z);
        }
      }
      return;
    }

    if (this.viewMode !== 'WALKTHROUGH' || !this.looking) return;
    const dx = e.clientX - this.lookPrev.x;
    const dy = e.clientY - this.lookPrev.y;
    this.lookPrev = { x: e.clientX, y: e.clientY };
    this.yaw -= dx * 0.005;
    this.pitch = Math.max(-1.1, Math.min(1.1, this.pitch - dy * 0.005));
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  };

  private readonly onPointerUp = () => {
    this.looking = false;
    if (this.draggingFurniture) {
      this.draggingFurniture = false;
      if (this.controls && this.viewMode !== 'WALKTHROUGH') this.controls.enabled = true;
    }
  };

  ngAfterViewInit() {
    setTimeout(() => {
      if (!this.destroyed) {
        this.initThree();
        void this.loadSample('APARTMENT');
      }
    }, 0);
  }

  ngOnDestroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.animId);
    this.resizeObserver?.disconnect();
    const el = this.renderer?.domElement;
    el?.removeEventListener('pointerdown', this.onPointerDown);
    el?.removeEventListener('pointermove', this.onPointerMove);
    el?.removeEventListener('pointerup', this.onPointerUp);
    el?.removeEventListener('pointercancel', this.onPointerUp);
    this.controls?.dispose();
    disposeObject(this.scene);
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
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
    if (this.viewMode === 'WALKTHROUGH' && ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
      e.preventDefault();
      this.autoTour = false;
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
    this.projectName = design.name;
    this.roomWidthFt = design.widthFt;
    this.roomLengthFt = design.lengthFt;
    this.walls = design.walls.map(w => ({ ...w }));
    this.openings = design.openings.map(o => ({ ...o }));
    this.rooms = design.rooms.map(r => ({ ...r }));
    this.customFurniture = [];
    this.selectedFurnitureId = null;
    this.floorPlanImage = renderDesignBlueprintDataUrl(design);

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
    if (this.scene) {
      this.scene.background = new THREE.Color(HOUSE_THEMES[key].sky);
      this.scene.fog = new THREE.FogExp2(HOUSE_THEMES[key].sky, 0.0045);
      if (this.hemiLight) this.hemiLight.intensity = key === 'NIGHT' ? 0.35 : 0.8;
      if (this.sunLight) this.sunLight.intensity = key === 'NIGHT' ? 0.45 : 1.05;
    }
    this.buildRoom();
    this.drawMinimap();
  }

  get totalSqFt(): number {
    return Math.round(this.roomWidthFt * this.roomLengthFt);
  }

  focusRoom(room: RoomZone) {
    const cx = (room.x + room.width / 2 - 0.5) * this.roomWidthFt;
    const cz = (room.z + room.depth / 2 - 0.5) * this.roomLengthFt;
    if (!this.camera || !this.controls) return;
    if (this.viewMode === 'WALKTHROUGH') {
      this.autoTour = false;
      this.camera.position.set(cx, 5.2, cz);
      this.drawMinimap();
    } else {
      this.controls.target.set(cx, 1.4, cz);
      if (this.viewMode === 'ORBIT') {
        this.camera.position.set(cx + 10, Math.min(this.ceilingHeightFt * 1.5, 13), cz + 12);
      }
      this.controls.update();
    }
    this.status = `Focused on ${room.label} (${Math.round(room.width * this.roomWidthFt)}' × ${Math.round(room.depth * this.roomLengthFt)}')`;
  }

  downloadSnapshot() {
    if (!this.renderer || !this.scene || !this.camera) return;
    this.renderer.render(this.scene, this.camera);
    const link = document.createElement('a');
    link.download = `${(this.projectName || 'floorplan-3d').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
    link.href = this.renderer.domElement.toDataURL('image/png');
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
    this.status = 'Detecting walls & room zones…';
    this.cdr.markForCheck();
    try {
      const compressed = await compressImageBlob(blob);
      this.floorPlanImage = compressed.data;
      await this.reanalyze(true);
      this.setViewMode('ORBIT');
      this.status = `Built 3D house: ${this.rooms.length} colorful rooms & ${this.walls.length} walls.`;
    } catch (err: any) {
      this.error = err?.message || 'Could not process this floor plan image.';
      this.status = '';
    } finally {
      this.cdr.markForCheck();
    }
  }

  async reanalyze(updateDimensions = false) {
    if (!this.floorPlanImage) return;
    const parsed = await parseFloorPlanDataUrl(this.floorPlanImage, this.threshold);
    this.walls = parsed.walls;
    this.rooms = parsed.rooms;
    this.openings = parsed.openings;
    if (updateDimensions) {
      this.roomWidthFt = parsed.suggestedWidthFt;
      this.roomLengthFt = parsed.suggestedLengthFt;
    }
    this.buildRoom();
    this.drawMinimap();
    this.cdr.markForCheck();
  }

  clearPlan() {
    this.floorPlanImage = '';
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
    this.viewMode = mode;
    this.walkKeys.clear();
    if (mode !== 'WALKTHROUGH') this.autoTour = false;
    if (mode === 'CAD') return;
    this.buildRoom();
    if (!this.camera || !this.controls) return;

    if (mode === 'WALKTHROUGH') {
      this.camera.fov = 68;
      this.camera.updateProjectionMatrix();
      this.controls.enabled = false;
      this.camera.position.set(0, 5.2, this.roomLengthFt * 0.34);
      this.yaw = 0;
      this.pitch = -0.04;
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.set(this.pitch, this.yaw, 0);
    } else {
      this.camera.fov = 45;
      this.camera.updateProjectionMatrix();
      this.controls.enabled = true;
      if (mode === 'ORBIT') {
        this.camera.position.set(this.roomWidthFt * 0.62, this.ceilingHeightFt * 2.1, this.roomLengthFt * 0.85);
        this.controls.target.set(0, 1.5, 0);
      } else {
        this.camera.position.set(0, Math.max(this.roomWidthFt, this.roomLengthFt) * 1.25, 0.01);
        this.controls.target.set(0, 0, 0);
      }
      this.controls.update();
    }
    this.drawMinimap();
  }

  onCadConvert(payload: CadConvertPayload) {
    this.walls = payload.walls;
    this.openings = payload.openings;
    this.rooms = payload.rooms;
    this.floorPlanImage = payload.blueprintDataUrl;
    this.roomWidthFt = payload.widthFt;
    this.roomLengthFt = payload.lengthFt;
    this.setViewMode('ORBIT');
    this.status = `Converted 2D CAD design to 3D (${this.walls.length} walls, ${this.openings.length} openings, ${this.rooms.length} rooms).`;
    this.cdr.markForCheck();
  }

  walkStep(forward: number, strafe: number) {
    if (!this.camera || this.viewMode !== 'WALKTHROUGH') return;
    this.autoTour = false;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const nx = this.camera.position.x - sin * forward + cos * strafe;
    const nz = this.camera.position.z - cos * forward - sin * strafe;
    const mx = Math.max(1, this.roomWidthFt / 2 - 0.8);
    const mz = Math.max(1, this.roomLengthFt / 2 - 0.8);
    this.camera.position.x = Math.max(-mx, Math.min(mx, nx));
    this.camera.position.z = Math.max(-mz, Math.min(mz, nz));
  }

  toggleAutoTour() {
    if (this.viewMode !== 'WALKTHROUGH') this.setViewMode('WALKTHROUGH');
    this.autoTour = !this.autoTour;
  }

  roomBadgeColor(kind: RoomZone['kind']): string {
    return HOUSE_THEMES[this.themeKey].rooms[kind].hex;
  }

  setRoomKind(room: RoomZone, kind: RoomZone['kind']) {
    const labels: Record<RoomZone['kind'], string> = {
      living: 'Living Room',
      bedroom: 'Bedroom',
      kitchen: 'Kitchen & Dining',
      study: 'Study / Office',
      bath: 'Bathroom'
    };
    room.kind = kind;
    room.label = labels[kind];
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
    this.buildRoom();
    this.status = `Added ${spec.name}. Drag on floor to move, press R to rotate.`;
  }

  rotateSelectedFurniture() {
    const item = this.selectedFurniture;
    if (!item) return;
    item.rotation = (item.rotation + Math.PI / 4) % (Math.PI * 2);
    this.buildRoom();
  }

  deleteSelectedFurniture() {
    if (!this.selectedFurnitureId) return;
    this.customFurniture = this.customFurniture.filter(f => f.id !== this.selectedFurnitureId);
    this.selectedFurnitureId = null;
    this.buildRoom();
  }

  updateSelectedFurnitureColor(color: string) {
    const item = this.selectedFurniture;
    if (!item) return;
    item.color = color;
    this.buildRoom();
  }

  saveAndOpenInStudio() {
    if (!this.floorPlanImage) return;
    if (!this.auth.currentUser()) {
      this.router.navigate(['/login']);
      return;
    }
    this.saving = true;
    this.error = '';

    const placedFurniture: PlacedFurniture[] = this.autoFurnish
      ? this.rooms.map((room, idx) => {
          const cx = (room.x + room.width / 2) * 100;
          const cy = (room.z + room.depth / 2) * 100;
          const map: Record<RoomZone['kind'], { id: string; name: string; cat: string; w: number; h: number }> = {
            living: { id: 'sofa-1', name: 'Sofa Lounge', cat: 'Living Room', w: 6, h: 3 },
            bedroom: { id: 'bed-1', name: 'Queen Bed', cat: 'Bedroom', w: 5.5, h: 6.5 },
            kitchen: { id: 'table-1', name: 'Dining Table', cat: 'Kitchen', w: 5, h: 3.5 },
            study: { id: 'desk-1', name: 'Work Desk', cat: 'Office', w: 4.5, h: 2.5 },
            bath: { id: 'decor-1', name: 'Bath Vanity', cat: 'Bathroom', w: 3.5, h: 2 }
          };
          const spec = map[room.kind];
          return {
            instanceId: `auto-${idx}-${Date.now()}`,
            furnitureId: spec.id,
            name: spec.name,
            category: spec.cat,
            x: cx,
            y: cy,
            width: Math.min(spec.w, Math.max(1.5, room.width * this.roomWidthFt * 0.6)),
            height: Math.min(spec.h, Math.max(1.5, room.depth * this.roomLengthFt * 0.6)),
            rotation: 0,
            color: this.roomBadgeColor(room.kind),
            viewMode: 'TOP_DOWN'
          };
        })
      : [];

    for (const cf of this.customFurniture) {
      const spec = this.furniturePalette.find(p => p.kind === cf.kind);
      placedFurniture.push({
        instanceId: cf.id,
        furnitureId: spec?.studioId || 'decor-1',
        name: cf.name,
        category: spec?.category || 'Decor',
        x: (cf.x / this.roomWidthFt + 0.5) * 100,
        y: (cf.z / this.roomLengthFt + 0.5) * 100,
        width: cf.widthFt,
        height: cf.depthFt,
        rotation: Math.round((cf.rotation * 180) / Math.PI),
        color: cf.color,
        viewMode: 'TOP_DOWN'
      });
    }

    this.designService.saveDesign({
      name: this.projectName.trim() || 'Colorful 3D House',
      roomWidth: this.roomWidthFt,
      roomHeight: this.roomLengthFt,
      ceilingHeight: this.ceilingHeightFt,
      roomShape: 'RECTANGLE',
      wallColor: this.wallColor,
      floorColor: '#E2D4C3',
      floorTexture: 'WOOD',
      floorPlanImage: this.floorPlanImage,
      floorPlanOpacity: this.floorPlanOpacity,
      floorPlanWalls: this.walls,
      placedFurniture
    }).subscribe({
      next: () => {
        this.saving = false;
        this.status = 'Design saved to your account!';
        this.cdr.markForCheck();
      },
      error: err => {
        this.saving = false;
        this.error = err?.error?.message || 'Could not save design.';
        this.cdr.markForCheck();
      }
    });
  }

  private initThree() {
    const container = this.viewportRef?.nativeElement;
    if (!container) return;
    const w = container.clientWidth || 800;
    const h = container.clientHeight || 600;
    const theme = HOUSE_THEMES[this.themeKey];

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(theme.sky);
    this.scene.fog = new THREE.FogExp2(theme.sky, 0.0045);

    this.camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 1000);
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.04;

    this.hemiLight = new THREE.HemisphereLight(0xffffff, 0xfde68a, 0.8);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfffbeb, 1.05);
    this.sunLight.position.set(22, 36, 20);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.left = -35;
    this.sunLight.shadow.camera.right = 35;
    this.sunLight.shadow.camera.top = 35;
    this.sunLight.shadow.camera.bottom = -35;
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 95;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);

    const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.32);
    fillLight.position.set(-20, 18, -16);
    this.scene.add(fillLight);

    this.buildRoom();
    this.setViewMode('ORBIT');

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointercancel', this.onPointerUp);

    this.resizeObserver = new ResizeObserver(() => {
      const cw = container.clientWidth, ch = container.clientHeight;
      if (!cw || !ch || this.destroyed) return;
      this.camera.aspect = cw / ch;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(cw, ch);
    });
    this.resizeObserver.observe(container);

    let last = performance.now();
    const tick = () => {
      this.animId = requestAnimationFrame(tick);
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      if (this.viewMode === 'WALKTHROUGH') {
        if (this.autoTour) {
          this.tourTime += dt * 0.45;
          const rx = Math.max(2, this.roomWidthFt * 0.34);
          const rz = Math.max(2, this.roomLengthFt * 0.34);
          this.camera.position.set(rx * Math.sin(this.tourTime), 5.2, rz * Math.sin(this.tourTime * 0.7));
          this.camera.lookAt(rx * Math.sin(this.tourTime + 0.08), 4.6, rz * Math.sin((this.tourTime + 0.08) * 0.7));
        } else {
          const speed = 11 * dt;
          let f = 0, s = 0;
          if (this.walkKeys.has('w') || this.walkKeys.has('arrowup')) f += speed;
          if (this.walkKeys.has('s') || this.walkKeys.has('arrowdown')) f -= speed;
          if (this.walkKeys.has('d') || this.walkKeys.has('arrowright')) s += speed;
          if (this.walkKeys.has('a') || this.walkKeys.has('arrowleft')) s -= speed;
          if (f || s) this.walkStep(f, s);
        }
        this.drawMinimap();
      } else {
        this.controls.update();
      }
      if (!document.hidden) this.renderer.render(this.scene, this.camera);
    };
    tick();
  }

  buildRoom() {
    if (!this.scene) return;
    if (this.roomGroup) disposeObject(this.roomGroup);
    this.roomGroup = new THREE.Group();

    const theme = HOUSE_THEMES[this.themeKey];
    const w = this.roomWidthFt;
    const l = this.roomLengthFt;
    const h = this.viewMode === 'ORBIT' && this.dollhouseCutaway ? Math.min(this.ceilingHeightFt, 5.4) : this.ceilingHeightFt;
    const isNight = this.themeKey === 'NIGHT';

    addExteriorSite(w, l, theme.lawn, this.roomGroup);

    // Main wood-plank floor slab
    const mainFloorTex = createPlankFloorTexture(theme.floor, Math.max(3, Math.round(w / 5)), Math.max(3, Math.round(l / 5)));
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(w, l),
      new THREE.MeshStandardMaterial({ map: mainFloorTex, roughness: 0.62 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.roomGroup.add(floor);

    // Colorful textured room zones + detailed furniture + floating room labels
    for (const room of this.rooms) {
      const palette = theme.rooms[room.kind];
      const rw = room.width * w * 0.96;
      const rd = room.depth * l * 0.96;
      const rx = (room.x + room.width / 2 - 0.5) * w;
      const rz = (room.z + room.depth / 2 - 0.5) * l;

      const isTiled = room.kind === 'kitchen' || room.kind === 'bath';
      const roomTex = isTiled
        ? createTileFloorTexture(palette.floor, Math.max(2, Math.round(rw / 3)), Math.max(2, Math.round(rd / 3)))
        : createPlankFloorTexture(palette.floor, Math.max(2, Math.round(rw / 4)), Math.max(2, Math.round(rd / 4)));

      const zoneMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(rw, rd),
        new THREE.MeshStandardMaterial({ map: roomTex, roughness: isTiled ? 0.38 : 0.68 })
      );
      zoneMesh.rotation.x = -Math.PI / 2;
      zoneMesh.position.set(rx, 0.012, rz);
      zoneMesh.receiveShadow = true;
      this.roomGroup.add(zoneMesh);

      if (this.autoFurnish) {
        addDetailedRoomFurniture(room, w, l, palette, isNight, this.roomGroup);
      }

      if (this.showLabels && this.viewMode !== 'WALKTHROUGH' && rw > 3.5 && rd > 3.5) {
        const dims = `${Math.round(room.width * w)}' × ${Math.round(room.depth * l)}'`;
        const labelSprite = createRoomLabelSprite(room.label, dims, palette.hex);
        labelSprite.position.set(rx, h + 1.25, rz);
        this.roomGroup.add(labelSprite);
      }
    }

    // Blueprint underlay
    if (this.floorPlanImage && this.floorPlanOpacity > 0.02) {
      const tex = new THREE.TextureLoader().load(this.floorPlanImage);
      tex.colorSpace = THREE.SRGBColorSpace;
      const underlay = new THREE.Mesh(
        new THREE.PlaneGeometry(w, l),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: this.floorPlanOpacity, depthWrite: false })
      );
      underlay.rotation.x = -Math.PI / 2;
      underlay.position.y = 0.022;
      this.roomGroup.add(underlay);
    }

    // Extruded walls with baseboards, top trim, and real window cutouts
    const wallMat = new THREE.MeshStandardMaterial({ color: parseInt(this.wallColor.replace('#', '0x'), 16), roughness: 0.7 });
    const capMat = new THREE.MeshStandardMaterial({ color: theme.trim, roughness: 0.42 });
    const baseMat = new THREE.MeshStandardMaterial({ color: theme.baseboard, roughness: 0.55 });
    const minDim = Math.min(w, l);

    const wallSegments = this.showOpenings ? splitWallsAroundWindows(this.walls, this.openings) : this.walls;

    for (const wall of wallSegments) {
      const wx1 = (wall.x1 - 0.5) * w;
      const wz1 = (wall.z1 - 0.5) * l;
      const wx2 = (wall.x2 - 0.5) * w;
      const wz2 = (wall.z2 - 0.5) * l;
      const len = Math.hypot(wx2 - wx1, wz2 - wz1);
      if (len < 0.2) continue;
      const thick = Math.max(0.32, wall.thickness * minDim);
      const angle = -Math.atan2(wz2 - wz1, wx2 - wx1);
      const cx = (wx1 + wx2) / 2;
      const cz = (wz1 + wz2) / 2;

      const box = new THREE.Mesh(new THREE.BoxGeometry(len, h, thick), wallMat);
      box.position.set(cx, h / 2, cz);
      box.rotation.y = angle;
      box.castShadow = true;
      box.receiveShadow = true;
      this.roomGroup.add(box);

      const baseboard = new THREE.Mesh(new THREE.BoxGeometry(len, 0.24, thick + 0.06), baseMat);
      baseboard.position.set(cx, 0.12, cz);
      baseboard.rotation.y = angle;
      this.roomGroup.add(baseboard);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(len, 0.14, thick + 0.08), capMat);
      cap.position.set(cx, h + 0.07, cz);
      cap.rotation.y = angle;
      this.roomGroup.add(cap);
    }

    // 3D Doors & Windows
    if (this.showOpenings) {
      const showSwing = this.viewMode !== 'WALKTHROUGH';
      for (const op of this.openings) {
        const opGroup = buildOpening3D(op, w, l, h, wallMat, capMat, baseMat, showSwing);
        if (opGroup) this.roomGroup.add(opGroup);
      }
    }

    // User-placed interactive furniture (Sofa, TV, Bed, etc.)
    for (const item of this.customFurniture) {
      const isSelected = this.viewMode !== 'WALKTHROUGH' && item.id === this.selectedFurnitureId;
      this.roomGroup.add(buildStandaloneFurniture3D(item, isSelected, isNight));
    }

    this.scene.add(this.roomGroup);
  }

  private drawMinimap() {
    const canvas = this.minimapRef?.nativeElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const mw = canvas.width;
    const mh = canvas.height;
    const theme = HOUSE_THEMES[this.themeKey];
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, mw, mh);

    for (const room of this.rooms) {
      ctx.fillStyle = theme.rooms[room.kind].hex + '55';
      ctx.fillRect(room.x * mw, room.z * mh, room.width * mw, room.depth * mh);
      if (room.width * mw > 32 && room.depth * mh > 18) {
        ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
        ctx.font = '600 9px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(room.label.split(' ')[0], (room.x + room.width / 2) * mw, (room.z + room.depth / 2) * mh + 3);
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
