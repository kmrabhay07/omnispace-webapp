import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, HostListener, OnDestroy, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FloorPlanWall } from '../../core/models/design-project.model';
import { AuthService } from '../../core/services/auth.service';
import { DesignService } from '../../core/services/design.service';
import {
  compressImageBlob,
  extractClipboardImageFromEvent,
  parseFloorPlanDataUrl,
  readClipboardImage
} from '../../core/utils/floor-plan-parser';
import { disposeObject } from '../../core/utils/three-resources';

@Component({
  selector: 'app-floorplan-3d',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './floorplan-3d.component.html',
  styleUrl: './floorplan-3d.component.scss'
})
export class Floorplan3dComponent implements AfterViewInit, OnDestroy {
  @ViewChild('viewportRef') viewportRef!: ElementRef<HTMLDivElement>;

  private cdr = inject(ChangeDetectorRef);
  private designService = inject(DesignService);
  private auth = inject(AuthService);
  private router = inject(Router);

  projectName = '2D Floor Plan Walkthrough';
  floorPlanImage = '';
  walls: FloorPlanWall[] = [];
  roomWidthFt = 36;
  roomLengthFt = 26;
  ceilingHeightFt = 10;
  wallColor = '#F1F5F9';
  floorPlanOpacity = 0.85;
  threshold = 140;

  viewMode: 'WALKTHROUGH' | 'ORBIT' | 'TOP' = 'WALKTHROUGH';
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
      if (!this.destroyed) this.initThree();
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
        this.error = 'No image found in clipboard. Copy an image first or press Ctrl+V.';
        return;
      }
      await this.processBlob(blob);
    } catch (err: any) {
      this.error = err?.message || 'Clipboard permission denied. Press Ctrl+V to paste directly.';
    } finally {
      this.cdr.markForCheck();
    }
  }

  private async processBlob(blob: Blob) {
    this.error = '';
    this.status = 'Analyzing 2D floor plan…';
    this.cdr.markForCheck();
    try {
      const compressed = await compressImageBlob(blob);
      this.floorPlanImage = compressed.data;
      await this.reanalyze(true);
      this.setViewMode('WALKTHROUGH');
      this.status = `Generated ${this.walls.length} 3D walls — walk around using WASD or drag to look.`;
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
    if (updateDimensions) {
      this.roomWidthFt = parsed.suggestedWidthFt;
      this.roomLengthFt = parsed.suggestedLengthFt;
    }
    this.buildRoom();
    this.cdr.markForCheck();
  }

  clearPlan() {
    this.floorPlanImage = '';
    this.walls = [];
    this.error = '';
    this.status = '';
    this.autoTour = false;
    this.buildRoom();
  }

  setViewMode(mode: 'WALKTHROUGH' | 'ORBIT' | 'TOP') {
    this.viewMode = mode;
    this.walkKeys.clear();
    if (mode !== 'WALKTHROUGH') this.autoTour = false;
    if (!this.camera || !this.controls) return;

    if (mode === 'WALKTHROUGH') {
      this.camera.fov = 68;
      this.camera.updateProjectionMatrix();
      this.controls.enabled = false;
      this.camera.position.set(0, 5.5, this.roomLengthFt * 0.35);
      this.yaw = 0;
      this.pitch = -0.05;
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.set(this.pitch, this.yaw, 0);
    } else {
      this.camera.fov = 45;
      this.camera.updateProjectionMatrix();
      this.controls.enabled = true;
      if (mode === 'ORBIT') {
        this.camera.position.set(this.roomWidthFt * 0.65, this.ceilingHeightFt * 1.8, this.roomLengthFt * 0.85);
        this.controls.target.set(0, 2, 0);
      } else {
        this.camera.position.set(0, Math.max(this.roomWidthFt, this.roomLengthFt) * 1.2, 0.01);
        this.controls.target.set(0, 0, 0);
      }
      this.controls.update();
    }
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

  saveAndOpenInStudio() {
    if (!this.floorPlanImage) return;
    if (!this.auth.currentUser()) {
      this.router.navigate(['/login']);
      return;
    }
    this.saving = true;
    this.error = '';
    this.designService.saveDesign({
      name: this.projectName.trim() || '2D Floor Plan Walkthrough',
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
      placedFurniture: []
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

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x111a14);

    this.camera = new THREE.PerspectiveCamera(68, w / h, 0.1, 1000);
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.04;

    this.scene.add(new THREE.AmbientLight(0xffffff, 0.72));
    const sun = new THREE.DirectionalLight(0xfff8e7, 0.9);
    sun.position.set(18, 28, 16);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    this.scene.add(sun);

    this.buildRoom();
    this.setViewMode('WALKTHROUGH');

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
          this.camera.position.set(rx * Math.sin(this.tourTime), 5.5, rz * Math.sin(this.tourTime * 0.7));
          this.camera.lookAt(rx * Math.sin(this.tourTime + 0.08), 4.8, rz * Math.sin((this.tourTime + 0.08) * 0.7));
        } else {
          const speed = 11 * dt;
          let f = 0, s = 0;
          if (this.walkKeys.has('w') || this.walkKeys.has('arrowup')) f += speed;
          if (this.walkKeys.has('s') || this.walkKeys.has('arrowdown')) f -= speed;
          if (this.walkKeys.has('d') || this.walkKeys.has('arrowright')) s += speed;
          if (this.walkKeys.has('a') || this.walkKeys.has('arrowleft')) s -= speed;
          if (f || s) this.walkStep(f, s);
        }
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

    const w = this.roomWidthFt;
    const l = this.roomLengthFt;
    const h = this.ceilingHeightFt;

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(w, l),
      new THREE.MeshStandardMaterial({ color: 0xc29b61, roughness: 0.7 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.roomGroup.add(floor);

    const grid = new THREE.GridHelper(Math.max(w, l), Math.round(Math.max(w, l)), 0x475569, 0x334155);
    grid.position.y = 0.005;
    this.roomGroup.add(grid);

    if (this.floorPlanImage) {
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

    const wallMat = new THREE.MeshStandardMaterial({ color: parseInt(this.wallColor.replace('#', '0x'), 16), roughness: 0.78 });
    const capMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5 });
    const minDim = Math.min(w, l);

    for (const wall of this.walls) {
      const wx1 = (wall.x1 - 0.5) * w;
      const wz1 = (wall.z1 - 0.5) * l;
      const wx2 = (wall.x2 - 0.5) * w;
      const wz2 = (wall.z2 - 0.5) * l;
      const len = Math.hypot(wx2 - wx1, wz2 - wz1);
      if (len < 0.2) continue;
      const thick = Math.max(0.28, wall.thickness * minDim);
      const angle = -Math.atan2(wz2 - wz1, wx2 - wx1);
      const cx = (wx1 + wx2) / 2;
      const cz = (wz1 + wz2) / 2;

      const box = new THREE.Mesh(new THREE.BoxGeometry(len, h, thick), wallMat);
      box.position.set(cx, h / 2, cz);
      box.rotation.y = angle;
      box.castShadow = true;
      box.receiveShadow = true;
      this.roomGroup.add(box);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, thick + 0.04), capMat);
      cap.position.set(cx, h + 0.04, cz);
      cap.rotation.y = angle;
      this.roomGroup.add(cap);
    }

    this.scene.add(this.roomGroup);
  }
}
