import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, HostListener, OnDestroy, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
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
  generateSampleFloorPlanDataUrl,
  parseFloorPlanDataUrl,
  readClipboardImage,
  RoomZone
} from '../../core/utils/floor-plan-parser';
import { disposeObject } from '../../core/utils/three-resources';

type HouseThemeKey = 'VIBRANT' | 'MEDITERRANEAN' | 'NORDIC' | 'NIGHT';

interface HouseTheme {
  name: string;
  swatch: string;
  sky: number;
  floor: number;
  wall: string;
  trim: number;
  rooms: Record<RoomZone['kind'], { floor: number; accent: number; hex: string }>;
}

const HOUSE_THEMES: Record<HouseThemeKey, HouseTheme> = {
  VIBRANT: {
    name: 'Vibrant Dollhouse',
    swatch: 'linear-gradient(135deg, #f97316, #ec4899, #8b5cf6)',
    sky: 0xdbeafe,
    floor: 0xe6ccb2,
    wall: '#FFF8F0',
    trim: 0xfb923c,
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
    rooms: {
      living: { floor: 0x4c1d95, accent: 0xa855f7, hex: '#a855f7' },
      bedroom: { floor: 0x312e81, accent: 0x6366f1, hex: '#818cf8' },
      kitchen: { floor: 0x064e3b, accent: 0x10b981, hex: '#34d399' },
      study: { floor: 0x831843, accent: 0xec4899, hex: '#f472b6' },
      bath: { floor: 0x164e63, accent: 0x06b6d4, hex: '#22d3ee' }
    }
  }
};

@Component({
  selector: 'app-floorplan-3d',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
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
  dollhouseCutaway = true;
  viewMode: 'WALKTHROUGH' | 'ORBIT' | 'TOP' = 'ORBIT';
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
  private hemiLight: any;
  private sunLight: any;
  private animId = 0;
  private resizeObserver?: ResizeObserver;
  private destroyed = false;

  private walkKeys = new Set<string>();
  private yaw = 0;
  private pitch = -0.05;
  private looking = false;
  private lookPrev = { x: 0, y: 0 };
  private tourTime = 0;

  private readonly onPointerDown = (e: PointerEvent) => {
    if (this.viewMode !== 'WALKTHROUGH' || !this.renderer) return;
    this.autoTour = false;
    this.looking = true;
    this.lookPrev = { x: e.clientX, y: e.clientY };
    this.renderer.domElement.setPointerCapture(e.pointerId);
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    if (this.viewMode !== 'WALKTHROUGH' || !this.looking || !this.camera) return;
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

  async loadSample(preset: 'APARTMENT' | 'VILLA' | 'STUDIO') {
    const names = { APARTMENT: '2BHK Modern Apartment', VILLA: 'Luxury Sunlit Villa', STUDIO: 'Open Studio Loft' };
    this.projectName = names[preset];
    this.floorPlanImage = generateSampleFloorPlanDataUrl(preset);
    await this.reanalyze(true);
    this.setViewMode('ORBIT');
    this.status = `Loaded ${names[preset]} (${this.rooms.length} rooms, ${this.walls.length} walls). Try Walkthrough or Auto-Tour!`;
    this.cdr.markForCheck();
  }

  setTheme(key: HouseThemeKey) {
    this.themeKey = key;
    this.wallColor = HOUSE_THEMES[key].wall;
    if (this.scene) {
      this.scene.background = new THREE.Color(HOUSE_THEMES[key].sky);
      if (this.hemiLight) this.hemiLight.intensity = key === 'NIGHT' ? 0.35 : 0.75;
      if (this.sunLight) this.sunLight.intensity = key === 'NIGHT' ? 0.45 : 0.95;
    }
    this.buildRoom();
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

  setViewMode(mode: 'WALKTHROUGH' | 'ORBIT' | 'TOP') {
    this.viewMode = mode;
    this.walkKeys.clear();
    if (mode !== 'WALKTHROUGH') this.autoTour = false;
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
      next: saved => {
        this.saving = false;
        this.router.navigate(['/designer'], { queryParams: { designId: saved.id } });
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

    this.camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 1000);
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.04;

    this.hemiLight = new THREE.HemisphereLight(0xffffff, 0xfde68a, 0.75);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfffbeb, 0.95);
    this.sunLight.position.set(20, 32, 18);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.scene.add(this.sunLight);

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

  private addRoomFurniture(room: RoomZone, w: number, l: number, palette: { floor: number; accent: number }) {
    const rw = room.width * w;
    const rd = room.depth * l;
    const cx = (room.x + room.width / 2 - 0.5) * w;
    const cz = (room.z + room.depth / 2 - 0.5) * l;
    if (rw < 3 || rd < 3) return;

    const group = new THREE.Group();
    group.position.set(cx, 0, cz);

    // Colorful area rug
    const rug = new THREE.Mesh(
      new THREE.BoxGeometry(rw * 0.62, 0.05, rd * 0.62),
      new THREE.MeshStandardMaterial({ color: palette.accent, roughness: 0.9 })
    );
    rug.position.y = 0.03;
    rug.receiveShadow = true;
    group.add(rug);

    const woodMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.6 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 });
    const accentMat = new THREE.MeshStandardMaterial({ color: palette.accent, roughness: 0.55 });

    if (room.kind === 'living') {
      const sofa = new THREE.Mesh(new THREE.BoxGeometry(Math.min(5.5, rw * 0.55), 1.6, 2.2), accentMat);
      sofa.position.set(0, 0.8, -rd * 0.16);
      sofa.castShadow = true;
      group.add(sofa);
      const cushionMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.7 });
      const cushionL = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.6), cushionMat);
      cushionL.position.set(-1.3, 1.75, -rd * 0.16);
      group.add(cushionL);
      const cushionR = cushionL.clone();
      cushionR.position.x = 1.3;
      group.add(cushionR);
      const table = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 1.5), woodMat);
      table.position.set(0, 0.45, rd * 0.12);
      table.castShadow = true;
      group.add(table);
      // Warm floor lamp
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4.2, 8), woodMat);
      pole.position.set(-rw * 0.3, 2.1, -rd * 0.25);
      group.add(pole);
      const shade = new THREE.Mesh(
        new THREE.ConeGeometry(0.65, 0.9, 12),
        new THREE.MeshStandardMaterial({ color: 0xfde68a, emissive: 0xf59e0b, emissiveIntensity: 0.35 })
      );
      shade.position.set(-rw * 0.3, 4.3, -rd * 0.25);
      group.add(shade);
    } else if (room.kind === 'bedroom') {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(Math.min(4.8, rw * 0.55), 0.7, Math.min(5.8, rd * 0.55)), woodMat);
      frame.position.set(0, 0.35, 0);
      frame.castShadow = true;
      group.add(frame);
      const duvet = new THREE.Mesh(new THREE.BoxGeometry(Math.min(4.5, rw * 0.5), 0.5, Math.min(4.2, rd * 0.4)), accentMat);
      duvet.position.set(0, 0.85, 0.4);
      duvet.castShadow = true;
      group.add(duvet);
      const pillow = new THREE.Mesh(new THREE.BoxGeometry(Math.min(3.6, rw * 0.4), 0.35, 1.0), whiteMat);
      pillow.position.set(0, 0.95, -Math.min(2.0, rd * 0.2));
      group.add(pillow);
      if (rw > 6) {
        const nightstand = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.4, 1.2), woodMat);
        nightstand.position.set(-Math.min(3.2, rw * 0.34), 0.7, -Math.min(1.8, rd * 0.2));
        group.add(nightstand);
      }
    } else if (room.kind === 'kitchen') {
      const counter = new THREE.Mesh(new THREE.BoxGeometry(Math.min(5.2, rw * 0.6), 2.6, 1.8), whiteMat);
      counter.position.set(0, 1.3, -rd * 0.22);
      counter.castShadow = true;
      group.add(counter);
      const top = new THREE.Mesh(new THREE.BoxGeometry(Math.min(5.3, rw * 0.62), 0.15, 1.9), accentMat);
      top.position.set(0, 2.65, -rd * 0.22);
      group.add(top);
      const dining = new THREE.Mesh(new THREE.BoxGeometry(Math.min(3.6, rw * 0.45), 2.2, 2.2), woodMat);
      dining.position.set(0, 1.1, rd * 0.16);
      dining.castShadow = true;
      group.add(dining);
    } else if (room.kind === 'study') {
      const desk = new THREE.Mesh(new THREE.BoxGeometry(Math.min(4.2, rw * 0.55), 2.2, 2.0), woodMat);
      desk.position.set(0, 1.1, 0);
      desk.castShadow = true;
      group.add(desk);
      const monitor = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.1, 0.12), new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x38bdf8, emissiveIntensity: 0.25 }));
      monitor.position.set(0, 2.8, -0.35);
      group.add(monitor);
    } else {
      const vanity = new THREE.Mesh(new THREE.BoxGeometry(Math.min(3.4, rw * 0.5), 2.1, 1.6), whiteMat);
      vanity.position.set(0, 1.05, -rd * 0.2);
      vanity.castShadow = true;
      group.add(vanity);
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(Math.min(2.6, rw * 0.4), 1.8, 0.1), new THREE.MeshStandardMaterial({ color: 0xbae6fd, metalness: 0.7, roughness: 0.1 }));
      mirror.position.set(0, 3.3, -rd * 0.25);
      group.add(mirror);
    }

    // Corner indoor plant in larger rooms
    if (rw > 5 && rd > 5) {
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.35, 0.8, 12), woodMat);
      pot.position.set(rw * 0.32, 0.4, rd * 0.3);
      group.add(pot);
      const leaves = new THREE.Mesh(
        new THREE.SphereGeometry(0.75, 12, 12),
        new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.7 })
      );
      leaves.position.set(rw * 0.32, 1.35, rd * 0.3);
      leaves.castShadow = true;
      group.add(leaves);
    }

    this.roomGroup.add(group);
  }

  buildRoom() {
    if (!this.scene) return;
    if (this.roomGroup) disposeObject(this.roomGroup);
    this.roomGroup = new THREE.Group();

    const theme = HOUSE_THEMES[this.themeKey];
    const w = this.roomWidthFt;
    const l = this.roomLengthFt;
    const h = this.viewMode === 'ORBIT' && this.dollhouseCutaway ? Math.min(this.ceilingHeightFt, 5.4) : this.ceilingHeightFt;

    // Exterior lawn/plinth base
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(w + 4, 0.4, l + 4),
      new THREE.MeshStandardMaterial({ color: 0x4ade80, roughness: 0.95 })
    );
    plinth.position.y = -0.22;
    plinth.receiveShadow = true;
    this.roomGroup.add(plinth);

    // Main floor slab
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(w, l),
      new THREE.MeshStandardMaterial({ color: theme.floor, roughness: 0.65 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.roomGroup.add(floor);

    // Colorful room zones + auto-furniture
    for (const room of this.rooms) {
      const palette = theme.rooms[room.kind];
      const zoneMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(room.width * w * 0.96, room.depth * l * 0.96),
        new THREE.MeshStandardMaterial({ color: palette.floor, roughness: 0.75 })
      );
      zoneMesh.rotation.x = -Math.PI / 2;
      zoneMesh.position.set((room.x + room.width / 2 - 0.5) * w, 0.01, (room.z + room.depth / 2 - 0.5) * l);
      zoneMesh.receiveShadow = true;
      this.roomGroup.add(zoneMesh);

      if (this.autoFurnish) this.addRoomFurniture(room, w, l, palette);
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
      underlay.position.y = 0.02;
      this.roomGroup.add(underlay);
    }

    // Extruded colorful walls + trim
    const wallMat = new THREE.MeshStandardMaterial({ color: parseInt(this.wallColor.replace('#', '0x'), 16), roughness: 0.72 });
    const capMat = new THREE.MeshStandardMaterial({ color: theme.trim, roughness: 0.45 });
    const minDim = Math.min(w, l);

    for (const wall of this.walls) {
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

      const cap = new THREE.Mesh(new THREE.BoxGeometry(len, 0.14, thick + 0.08), capMat);
      cap.position.set(cx, h + 0.07, cz);
      cap.rotation.y = angle;
      this.roomGroup.add(cap);
    }

    // 3D Doors & Windows
    if (this.showOpenings) {
      for (const op of this.openings) this.addOpening3D(op, w, l, h, wallMat);
    }

    this.scene.add(this.roomGroup);
  }

  private addOpening3D(op: FloorPlanOpening, w: number, l: number, h: number, wallMat: any) {
    const ox1 = (op.x1 - 0.5) * w;
    const oz1 = (op.z1 - 0.5) * l;
    const ox2 = (op.x2 - 0.5) * w;
    const oz2 = (op.z2 - 0.5) * l;
    const len = Math.hypot(ox2 - ox1, oz2 - oz1);
    if (len < 0.8) return;

    const minDim = Math.min(w, l);
    const thick = Math.max(0.32, op.thickness * minDim);
    const angle = -Math.atan2(oz2 - oz1, ox2 - ox1);
    const group = new THREE.Group();
    group.position.set((ox1 + ox2) / 2, 0, (oz1 + oz2) / 2);
    group.rotation.y = angle;

    const woodFrame = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.5 });

    if (op.kind === 'door') {
      const doorH = Math.min(h * 0.82, 6.8);
      // Side jambs
      const jambGeo = new THREE.BoxGeometry(0.18, doorH, thick + 0.08);
      const leftJamb = new THREE.Mesh(jambGeo, woodFrame);
      leftJamb.position.set(-len / 2 + 0.09, doorH / 2, 0);
      const rightJamb = leftJamb.clone();
      rightJamb.position.x = len / 2 - 0.09;
      group.add(leftJamb, rightJamb);

      // Wall lintel above door
      if (h > doorH + 0.2) {
        const lintel = new THREE.Mesh(new THREE.BoxGeometry(len, h - doorH, thick), wallMat);
        lintel.position.set(0, doorH + (h - doorH) / 2, 0);
        group.add(lintel);
      }

      // Open door leaf angled at 35 deg with brass knob
      const leafGroup = new THREE.Group();
      leafGroup.position.set(-len / 2 + 0.14, 0, 0);
      leafGroup.rotation.y = 0.62;
      const leafW = Math.max(1.2, len - 0.28);
      const leaf = new THREE.Mesh(
        new THREE.BoxGeometry(leafW, doorH - 0.1, 0.14),
        new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.45 })
      );
      leaf.position.set(leafW / 2, (doorH - 0.1) / 2, 0);
      leaf.castShadow = true;
      const knob = new THREE.Mesh(
        new THREE.SphereGeometry(0.1, 8, 8),
        new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.8, roughness: 0.2 })
      );
      knob.position.set(leafW - 0.25, doorH * 0.45, 0.12);
      leafGroup.add(leaf, knob);
      group.add(leafGroup);
    } else {
      const sillY = Math.min(2.4, h * 0.34);
      const winH = Math.min(3.4, Math.max(1.4, h - sillY - 0.8));
      const frameMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35 });
      const glassMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.25,
        transparent: true,
        opacity: 0.55,
        roughness: 0.1,
        metalness: 0.3
      });

      const glass = new THREE.Mesh(new THREE.BoxGeometry(len - 0.2, winH, thick + 0.14), glassMat);
      glass.position.set(0, sillY + winH / 2, 0);
      group.add(glass);

      const sill = new THREE.Mesh(new THREE.BoxGeometry(len + 0.2, 0.16, thick + 0.32), woodFrame);
      sill.position.set(0, sillY, 0);
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(len + 0.1, 0.16, thick + 0.22), frameMat);
      topBar.position.set(0, sillY + winH, 0);
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.12, winH, thick + 0.2), frameMat);
      mullion.position.set(0, sillY + winH / 2, 0);
      group.add(sill, topBar, mullion);
    }

    this.roomGroup.add(group);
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
