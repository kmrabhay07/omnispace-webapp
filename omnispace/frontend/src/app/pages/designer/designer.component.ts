import { Component, ElementRef, ViewChild, AfterViewInit, inject, OnInit, OnDestroy, HostListener, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { FurnitureService } from '../../core/services/furniture.service';
import { DesignService } from '../../core/services/design.service';
import { PropertyService } from '../../core/services/property.service';
import { FurnitureItem, PlacedFurniture } from '../../core/models/furniture-item.model';
import { DesignProject, FloorPlanWall } from '../../core/models/design-project.model';

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EditorHistory } from '../../core/utils/history';
import { clampPlacement, containsPoint, fitsRoom, footprint, placeItem, SnapMode, toDisplayLength, toFeet, wallDistances } from '../../core/utils/editor-geometry';
import { parseFloorPlanDataUrl, compressImageBlob, readClipboardImage, extractClipboardImageFromEvent } from '../../core/utils/floor-plan-parser';
import { disposeObject } from '../../core/utils/three-resources';

@Component({
  selector: 'app-designer',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './designer.component.html',
  styleUrl: './designer.component.scss'
})
export class DesignerComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('threeCanvasContainer') threeCanvasContainer!: ElementRef<HTMLDivElement>;
  @ViewChild('canvas2D') canvas2DRef!: ElementRef<HTMLCanvasElement>;

  furnitureService = inject(FurnitureService);
  designService = inject(DesignService);
  propertyService = inject(PropertyService);
  route = inject(ActivatedRoute);

  ready = false;
  inspectorTab: 'selection' | 'objects' = 'selection';
  showLibrary = false;
  showInspector = false;
  showShortcuts = false;
  showGuides = true;
  private batchEditing = false;
  private exportingSnapshot = false;
  saving = false;
  private destroyed = false;
  private dirty = false;
  private revision = 0;
  private autosaveTimer?: ReturnType<typeof setTimeout>;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private resizeObserver?: ResizeObserver;
  private readonly pointerDown = (e: PointerEvent) => { this.on3DPointerDown(e); this.cdr.markForCheck(); };
  private readonly pointerMove = (e: PointerEvent) => { this.on3DPointerMove(e); if (this.isDragging3D) this.cdr.markForCheck(); };
  private readonly pointerUp = (e: PointerEvent) => { this.on3DPointerUp(e); this.cdr.markForCheck(); };
  private schedule(fn: () => void, ms: number) {
    const timer = setTimeout(() => { this.timers.delete(timer); if (!this.destroyed) fn(); }, ms);
    this.timers.add(timer);
  }
  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent) { if (this.dirty || this.saving) { event.preventDefault(); event.returnValue = ''; } }
  canLeave() { return !(this.dirty || this.saving) || confirm('Your latest changes have not been saved. Leave this design?'); }

  viewMode: '3D' | 'TOP_DOWN' | 'FRONT' | 'WALKTHROUGH' = '3D';
  activeTab: 'PHOTOS' | 'FURNITURE' | 'PAINT' | 'ROOM' = 'PHOTOS';
  roomPhoto = '';
  floorPlanImage = '';
  floorPlanOpacity = 0.85;
  floorPlanThreshold = 140;
  floorPlanWalls: FloorPlanWall[] = [];
  walkthroughAutoTour = false;
  private floorPlan2DImage?: HTMLImageElement;
  private floorPlan2DSrc = '';
  private walkthroughTourTime = 0;
  private walkKeys = new Set<string>();
  private walkthroughYaw = 0;
  private walkthroughPitch = -0.05;
  private isLookingWalkthrough = false;
  private lookPrev = { x: 0, y: 0 };
  photoError = '';
  saveMessage = '';
  private cdr = inject(ChangeDetectorRef);
  selectedCategory = 'Living Room';
  categories = ['Living Room', 'Bedroom', 'Kitchen', 'Bathroom', 'Office', 'Decor'];

  catalog: FurnitureItem[] = [];
  placedItems: PlacedFurniture[] = [];
  selectedFurniture: PlacedFurniture | null = null;

  // Room Dimensions (in Feet)
  roomWidthFt = 20;
  roomLengthFt = 16;
  roomHeightFt = 10;

  // 3D Three.js Engine Variables
  private scene: any;
  private camera: any;
  private renderer: any;
  private controls: any;
  private roomMeshGroup: any;
  private furnitureMeshMap = new Map<string, any>();
  private dirLight: any;
  private ambientLight: any;
  private animationFrameId: any;
  private selectionRingMesh: any;

  // 3D Drag State
  private isDragging3D = false;
  private floorPlane: any;
  private dragOffset = { x: 0, z: 0 };
  private pointerDownPos = { x: 0, y: 0 };

  // 2D Drag State
  private isDragging2D = false;
  private dragItem2D: PlacedFurniture | null = null;
  private dragOffset2D = { x: 0, y: 0 };

  isNightMode = false;
  wallColor = '#E2E8F0';
  floorMaterialType: 'WOOD' | 'TILE' | 'CARPET' | 'CONCRETE' = 'WOOD';

  wallPalette = [
    { name: 'Warm Alabaster', hex: '#F8FAFC' },
    { name: 'Modern Slate', hex: '#E2E8F0' },
    { name: 'Sage Green', hex: '#CBD5E1' },
    { name: 'Nordic Clay', hex: '#E2D9D0' },
    { name: 'Midnight Blue', hex: '#1E293B' },
    { name: 'Charcoal Accent', hex: '#334155' },
    { name: 'Blush Coral', hex: '#FFE4E6' },
    { name: 'Terracotta', hex: '#E07A5F' },
    { name: 'Emerald Forest', hex: '#2D6A4F' },
    { name: 'Oatmeal Beige', hex: '#F3E9DC' }
  ];

  floorMaterials: { id: 'WOOD' | 'TILE' | 'CARPET' | 'CONCRETE'; name: string; preview: string }[] = [
    { id: 'WOOD', name: 'Oak Hardwood', preview: 'linear-gradient(135deg, #c29b61, #8b5a2b)' },
    { id: 'TILE', name: 'Carrara Marble', preview: 'linear-gradient(135deg, #f8fafc, #cbd5e1)' },
    { id: 'CONCRETE', name: 'Gray Slate Tile', preview: 'linear-gradient(135deg, #475569, #1e293b)' },
    { id: 'CARPET', name: 'Luxury Carpet', preview: 'linear-gradient(135deg, #e2e8f0, #94a3b8)' }
  ];

  currentProject: DesignProject = {
    name: 'Untitled room',
    roomWidth: 20,
    roomHeight: 16,
    roomShape: 'RECTANGLE',
    wallColor: '#E2E8F0',
    floorColor: '#c29b61',
    floorTexture: 'WOOD',
    placedFurniture: [],
    createdAt: new Date().toISOString()
  };

  history = new EditorHistory<DesignProject>();

  get filteredCatalog(): FurnitureItem[] {
    return this.catalog.filter(item => item.category === this.selectedCategory);
  }

  get unitSystem(): 'ft' | 'm' { return this.currentProject.unitSystem || 'ft'; }
  get snapMode(): SnapMode { return this.currentProject.snapMode || 'grid'; }
  get snapStep(): number { return this.currentProject.snapStep || 0.25; }
  displayLength(feet: number) { return Math.round(toDisplayLength(feet, this.unitSystem) * 1e6) / 1e6; }
  lengthLabel(feet: number) { return `${Math.round(toDisplayLength(Math.max(0, feet), this.unitSystem) * 1000) / 1000} ${this.unitSystem}`; }
  get selectedDistances() { return this.selectedFurniture ? wallDistances(this.selectedFurniture, this.roomWidthFt, this.roomLengthFt) : null; }
  get selectedX() { return (this.selectedFurniture?.x || 0) / 100 * this.roomWidthFt; }
  get selectedY() { return (this.selectedFurniture?.y || 0) / 100 * this.roomLengthFt; }
  setUnit(value: 'ft' | 'm') { this.currentProject.unitSystem = value; this.saveHistoryState(); }
  setSnap(value: SnapMode) { this.currentProject.snapMode = value; this.saveHistoryState(); }
  setSnapStep(value: string) { const step = Number(value); if ([0.0833333333, 0.25, 0.5, 1].includes(step)) { this.currentProject.snapStep = step; this.saveHistoryState(); } }
  private place(item: PlacedFurniture) { placeItem(item, this.roomWidthFt, this.roomLengthFt, this.snapMode, this.snapStep, this.placedItems); }

  private refreshItem(item: PlacedFurniture) {
    if (this.scene) {
      const old = this.furnitureMeshMap.get(item.instanceId);
      if (old) disposeObject(old);
      const catalogItem = this.catalog.find(c => c.id === item.furnitureId) || this.catalog[0];
      if (catalogItem || item.imageData) {
        const mesh = this.create3DMesh(catalogItem, item);
        mesh.visible = !item.hidden;
        this.furnitureMeshMap.set(item.instanceId, mesh); this.scene.add(mesh);
      }
    }
    this.updateSelectionRing(); this.draw2DCanvas();
  }

  updateSelected(field: 'name' | 'x' | 'y' | 'width' | 'height' | 'rotation' | 'color', event: Event) {
    const item = this.selectedFurniture, input = event.target as HTMLInputElement;
    if (!item || item.locked) return;
    const candidate = { ...item };
    if (field === 'name') candidate.name = input.value.trim().slice(0, 160) || item.name;
    else if (field === 'color') { if (!/^#[\da-f]{6}$/i.test(input.value)) return; candidate.color = input.value; }
    else {
      const value = Number(input.value);
      if (!input.value.trim() || !Number.isFinite(value)) { this.photoError = 'Enter a valid measurement.'; this.resetInspectorInput(input, item, field); return; }
      if (field === 'rotation') candidate.rotation = ((value % 360) + 360) % 360;
      else {
        const feet = toFeet(value, this.unitSystem);
        if ((field === 'width' || field === 'height') && (feet < 0.1 || feet > 100)) { this.photoError = 'Object dimensions must be between 0.1 and 100 ft (or metric equivalent).'; this.resetInspectorInput(input, item, field); return; }
        if (field === 'x') candidate.x = feet / this.roomWidthFt * 100;
        else if (field === 'y') candidate.y = feet / this.roomLengthFt * 100;
        else candidate[field] = feet;
      }
      if (!fitsRoom(candidate, this.roomWidthFt, this.roomLengthFt)) { this.photoError = 'This rotated footprint does not fit inside the room. Reduce the size or change the angle.'; this.resetInspectorInput(input, item, field); return; }
      this.place(candidate);
    }
    Object.assign(item, candidate); this.photoError = ''; this.refreshItem(item); this.saveHistoryState();
    this.resetInspectorInput(input, item, field);
  }
  private resetInspectorInput(input: HTMLInputElement, item: PlacedFurniture, field: string) {
    const values: Record<string, number | string> = { name: item.name, color: item.color, rotation: item.rotation,
      x: this.displayLength(item.x / 100 * this.roomWidthFt), y: this.displayLength(item.y / 100 * this.roomLengthFt),
      width: this.displayLength(item.width), height: this.displayLength(item.height) };
    input.value = String(values[field]);
  }

  updateRoomMeasurement(field: 'width' | 'length' | 'ceiling', event: Event) {
    const input = event.target as HTMLInputElement, oldWidth = this.roomWidthFt, oldLength = this.roomLengthFt;
    const previous = field === 'width' ? oldWidth : field === 'length' ? oldLength : this.roomHeightFt;
    const value = toFeet(Number(input.value), this.unitSystem), min = field === 'ceiling' ? 6 : 4, max = field === 'ceiling' ? 30 : 100;
    if (!input.value.trim() || !Number.isFinite(value) || value < min - 1e-6 || value > max + 1e-6) {
      this.photoError = `Enter a measurement between ${this.lengthLabel(min)} and ${this.lengthLabel(max)}.`; input.value = String(this.displayLength(previous)); return;
    }
    const bounded = Math.max(min, Math.min(max, value));
    const width = field === 'width' ? bounded : oldWidth, length = field === 'length' ? bounded : oldLength;
    if (field !== 'ceiling' && this.placedItems.some(item => !fitsRoom(item, width, length))) {
      this.photoError = 'An object is too large for these room dimensions. Resize it first.'; input.value = String(this.displayLength(previous)); return;
    }
    if (field === 'width') this.roomWidthFt = bounded;
    else if (field === 'length') this.roomLengthFt = bounded;
    else this.roomHeightFt = bounded;
    this.placedItems.forEach(item => { item.x = item.x / 100 * oldWidth / width * 100; item.y = item.y / 100 * oldLength / length * 100; clampPlacement(item, width, length, 0); });
    this.photoError = ''; if (this.scene) { this.build3DRoom(); this.rebuildAllMeshes(); }
    this.saveHistoryState();
  }

  duplicateSelected() {
    const original = this.selectedFurniture;
    if (!original) return;
    if (this.placedItems.length >= 100 || (original.imageData && this.placedItems.filter(p => p.imageData).length >= 5)) { this.photoError = 'The design limit is 100 objects, including at most five furniture photos.'; return; }
    const copy = { ...original, instanceId: 'inst-' + crypto.randomUUID(), name: (original.name + ' copy').slice(0, 160), locked: false, hidden: false,
      x: original.x + 0.5 / this.roomWidthFt * 100, y: original.y + 0.5 / this.roomLengthFt * 100 };
    this.place(copy); this.placedItems.push(copy); this.selectedFurniture = copy; this.inspectorTab = 'selection';
    this.refreshItem(copy); this.saveHistoryState();
  }
  toggleItemLock(item: PlacedFurniture) { item.locked = !item.locked; this.saveHistoryState(); }
  toggleItemHidden(item: PlacedFurniture) {
    item.hidden = !item.hidden; const mesh = this.furnitureMeshMap.get(item.instanceId); if (mesh) mesh.visible = !item.hidden;
    this.updateSelectionRing(); this.saveHistoryState();
  }

  ngOnInit() {
    this.furnitureService.getCatalog().subscribe(items => { this.catalog = items; });
    const designId = this.route.snapshot.queryParamMap.get('designId');
    const propertyId = this.route.snapshot.queryParamMap.get('propertyId');
    if (designId) {
      this.designService.getDesignById(designId).subscribe({
        next: project => { if (this.destroyed) return; this.loadProject(project); },
        error: () => { this.photoError = 'Could not load this design. Return to My designs and retry.'; this.cdr.markForCheck(); }
      });
    } else if (propertyId) {
      this.propertyService.getPropertyById(propertyId).subscribe({
        next: property => { if (this.destroyed) return; this.currentProject.propertyId = property.id; this.currentProject.name = property.title + ' — room design'; this.finishLoading(); },
        error: () => { this.photoError = 'The linked property is unavailable.'; this.cdr.markForCheck(); }
      });
    } else this.finishLoading();
  }
  private finishLoading() { this.ready = true; this.history.reset(this.snapshot()); this.cdr.markForCheck(); }
  private snapshot(): DesignProject {
    return { ...this.currentProject, placedFurniture: structuredClone(this.placedItems), roomPhoto: this.roomPhoto,
      floorPlanImage: this.floorPlanImage || undefined, floorPlanOpacity: this.floorPlanOpacity,
      floorPlanWalls: structuredClone(this.floorPlanWalls),
      roomWidth: this.roomWidthFt, roomHeight: this.roomLengthFt, ceilingHeight: this.roomHeightFt,
      floorTexture: this.floorMaterialType, wallColor: this.wallColor };
  }
  private loadProject(project: DesignProject) {
    this.currentProject = { ...project };
    this.applySnapshot(project);
    this.dirty = false; this.saveMessage = 'All changes saved'; this.photoError = ''; this.finishLoading();
  }
  private applySnapshot(project: DesignProject) {
    // Server identity/version never travels backwards with the editor history.
    this.currentProject = { ...project, id: this.currentProject.id, version: this.currentProject.version };
    this.roomPhoto = project.roomPhoto || '';
    this.floorPlanImage = project.floorPlanImage || '';
    this.floorPlanOpacity = project.floorPlanOpacity ?? 0.85;
    this.floorPlanWalls = structuredClone(project.floorPlanWalls || []);
    this.roomWidthFt = project.roomWidth; this.roomLengthFt = project.roomHeight;
    this.roomHeightFt = project.ceilingHeight || 10; this.wallColor = project.wallColor; this.floorMaterialType = project.floorTexture;
    this.placedItems = structuredClone(project.placedFurniture); this.selectedFurniture = null;
    if (this.scene) { this.build3DRoom(); this.rebuildAllMeshes(); }
    this.draw2DCanvas(); this.cdr.markForCheck();
  }

  ngAfterViewInit() {
    this.schedule(() => {
      try { this.initThreeJSEngine(); } catch { this.viewMode = 'TOP_DOWN'; this.photoError = '3D is unavailable on this device. You can use the floor plan.'; }
      this.draw2DCanvas(); this.cdr.markForCheck();
    }, 0);
  }

  ngOnDestroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.animationFrameId);
    clearTimeout(this.autosaveTimer);
    this.timers.forEach(timer => clearTimeout(timer));
    this.resizeObserver?.disconnect();
    const element = this.renderer?.domElement;
    element?.removeEventListener('pointerdown', this.pointerDown);
    element?.removeEventListener('pointermove', this.pointerMove);
    element?.removeEventListener('pointerup', this.pointerUp);
    element?.removeEventListener('pointercancel', this.pointerUp);
    element?.removeEventListener('lostpointercapture', this.pointerUp);
    this.controls?.dispose(); disposeObject(this.scene); this.furnitureMeshMap.clear();
    this.renderer?.dispose(); this.renderer?.forceContextLoss(); element?.remove();
  }

  async readPhoto(event: Event): Promise<{ data: string; width: number; height: number; name: string } | null> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return null;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) { this.photoError = 'Choose a JPG, PNG or WebP image smaller than 10 MB.'; return null; }
    try {
      const url = URL.createObjectURL(file);
      const img = new Image();
      try {
        await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(); img.src = url; });
        const scale = Math.min(1, 1000 / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale)); canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Canvas unavailable');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL('image/webp', 0.8);
        if (data.length > 700000) throw new Error('Image too large');
        this.photoError = '';
        return { data, width: img.width, height: img.height, name: file.name.replace(/\.[^.]+$/, '').slice(0,160) };
      } finally { URL.revokeObjectURL(url); }
    } catch { this.photoError = 'Could not process this image. Try a smaller or different photo.'; return null; }
    finally { this.cdr.markForCheck(); }
  }
  async uploadRoom(event: Event) {
    const photo = await this.readPhoto(event); if (!photo) return;
    this.roomPhoto = photo.data; if (this.scene) this.build3DRoom(); this.saveHistoryState(); this.cdr.markForCheck();
  }
  resizePhoto(factor: number) {
    const item = this.selectedFurniture;
    if (!item?.imageData || item.locked) return;
    const candidate = { ...item, width: item.width * factor, height: item.height * factor };
    if (candidate.width < .1 || candidate.height < .1 || candidate.width > 100 || candidate.height > 100 || !fitsRoom(candidate, this.roomWidthFt, this.roomLengthFt)) { this.photoError = 'This photo size does not fit the room.'; return; }
    Object.assign(item, candidate); this.place(item); this.refreshItem(item); this.saveHistoryState();
  }
  removeRoomPhoto() { this.roomPhoto = ''; if (this.scene) this.build3DRoom(); this.saveHistoryState(); }
  async uploadFloorPlan(event: Event) {
    const photo = await this.readPhoto(event); if (!photo) return;
    await this.applyFloorPlanDataUrl(photo.data);
  }
  async pasteFloorPlanFromClipboard() {
    try {
      const blob = await readClipboardImage();
      if (!blob) { this.photoError = 'No image found in clipboard. Copy a floor plan image first, or press Ctrl+V.'; return; }
      const compressed = await compressImageBlob(blob);
      await this.applyFloorPlanDataUrl(compressed.data);
    } catch (err: any) {
      this.photoError = err?.message || 'Clipboard access denied. Press Ctrl+V to paste directly.';
    } finally { this.cdr.markForCheck(); }
  }
  private async applyFloorPlanDataUrl(dataUrl: string) {
    this.floorPlanImage = dataUrl;
    await this.rebuildFloorPlanWalls(true);
    this.setViewMode('WALKTHROUGH');
    this.saveHistoryState();
    this.cdr.markForCheck();
  }
  @HostListener('window:paste', ['$event'])
  async onPaste(event: ClipboardEvent) {
    if ((event.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]')) return;
    const file = extractClipboardImageFromEvent(event);
    if (!file) return;
    event.preventDefault();
    try {
      const compressed = await compressImageBlob(file);
      await this.applyFloorPlanDataUrl(compressed.data);
    } catch (err: any) {
      this.photoError = err?.message || 'Could not paste this image.';
      this.cdr.markForCheck();
    }
  }
  async rebuildFloorPlanWalls(adjustRoomSize = false) {
    if (!this.floorPlanImage) return;
    try {
      const parsed = await parseFloorPlanDataUrl(this.floorPlanImage, this.floorPlanThreshold);
      this.floorPlanWalls = parsed.walls;
      this.floorPlanImage = parsed.image;
      if (adjustRoomSize) {
        const minW = Math.max(4, ...this.placedItems.filter(p => !p.hidden).map(p => footprint(p).width));
        const minL = Math.max(4, ...this.placedItems.filter(p => !p.hidden).map(p => footprint(p).depth));
        this.roomWidthFt = Math.max(minW, parsed.suggestedWidthFt);
        this.roomLengthFt = Math.max(minL, parsed.suggestedLengthFt);
      }
      if (this.scene) { this.build3DRoom(); this.rebuildAllMeshes(); }
      this.draw2DCanvas();
      this.photoError = parsed.walls.length ? '' : 'No dark wall lines detected. Try raising the wall sensitivity slider.';
    } catch {
      this.photoError = 'Could not analyze this floor plan image.';
    } finally { this.cdr.markForCheck(); }
  }
  updateFloorPlanOpacity(opacity: number) {
    this.floorPlanOpacity = Math.max(0, Math.min(1, Number(opacity) || 0));
    if (this.scene) this.build3DRoom();
    this.draw2DCanvas();
    this.saveHistoryState();
  }
  removeFloorPlan() {
    this.floorPlanImage = '';
    this.floorPlanWalls = [];
    this.floorPlan2DImage = undefined;
    this.floorPlan2DSrc = '';
    if (this.scene) this.build3DRoom();
    this.draw2DCanvas();
    this.saveHistoryState();
  }
  toggleWalkthroughTour() {
    if (this.viewMode !== 'WALKTHROUGH') this.setViewMode('WALKTHROUGH');
    this.walkthroughAutoTour = !this.walkthroughAutoTour;
    this.cdr.markForCheck();
  }
  walkStep(forward: number, strafe: number) {
    if (!this.camera || this.viewMode !== 'WALKTHROUGH') return;
    this.walkthroughAutoTour = false;
    const sin = Math.sin(this.walkthroughYaw);
    const cos = Math.cos(this.walkthroughYaw);
    const nextX = this.camera.position.x - sin * forward + cos * strafe;
    const nextZ = this.camera.position.z - cos * forward - sin * strafe;
    const marginX = Math.max(1, this.roomWidthFt / 2 - 0.8);
    const marginZ = Math.max(1, this.roomLengthFt / 2 - 0.8);
    this.camera.position.x = Math.max(-marginX, Math.min(marginX, nextX));
    this.camera.position.z = Math.max(-marginZ, Math.min(marginZ, nextZ));
  }
  async uploadFurniture(event: Event) {
    if (this.placedItems.filter(p => p.imageData).length >= 5) { this.photoError = 'You can add up to five furniture photos per design.'; (event.target as HTMLInputElement).value = ''; return; }
    const photo = await this.readPhoto(event); if (!photo) return;
    const width = 4, height = Math.max(1, Math.min(6, width * photo.height / photo.width));
    const item: PlacedFurniture = { instanceId: 'photo-' + crypto.randomUUID(), furnitureId: 'photo', name: photo.name || 'Furniture photo', category: 'Decor', x: 50, y: 50, width, height, rotation: 0, color: '#ffffff', viewMode: 'TOP_DOWN', imageData: photo.data };
    this.placedItems.push(item); this.selectedFurniture = item;
    if (this.scene) { const mesh = this.create3DMesh(this.catalog[0], item); this.furnitureMeshMap.set(item.instanceId, mesh); this.scene.add(mesh); this.updateSelectionRing(); }
    this.saveHistoryState(); this.cdr.markForCheck();
  }
  restoreLastDesign() {
    if (this.saving) { this.photoError = 'Wait for the current save to finish.'; return; }
    if (!this.canLeave()) return;
    clearTimeout(this.autosaveTimer);
    this.designService.getSavedDesigns().subscribe({
      next: projects => {
        if (this.destroyed) return;
        if (projects.length) { this.loadProject(projects[0]); const url = new URL(location.href); url.searchParams.set('designId', projects[0].id!); history.replaceState(history.state, '', url); }
        else this.photoError = 'No saved designs yet.';
        this.cdr.markForCheck();
      },
      error: () => { this.photoError = 'Could not load saved designs.'; this.cdr.markForCheck(); }
    });
  }

  // KEYBOARD SHORTCUTS FOR MOVING, WALKTHROUGH & ROTATING
  @HostListener('window:keyup', ['$event'])
  onKeyUp(e: KeyboardEvent) {
    this.walkKeys.delete(e.key.toLowerCase());
  }

  @HostListener('window:blur')
  onWindowBlur() {
    this.walkKeys.clear();
  }

  @HostListener('window:keydown', ['$event'])
  onKeyDown(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable=true]')) return;
    const lower = e.key.toLowerCase();
    if (this.viewMode === 'WALKTHROUGH' && ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(lower)) {
      e.preventDefault();
      this.walkthroughAutoTour = false;
      this.walkKeys.add(lower);
      return;
    }
    if ((e.ctrlKey || e.metaKey) && lower === 'z') { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); this.redo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); this.duplicateSelected(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { this.selectedFurniture = null; this.updateSelectionRing(); this.draw2DCanvas(); return; }
    if (!this.selectedFurniture) return;

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      this.moveSelected(-0.25, 0);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      this.moveSelected(0.25, 0);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.moveSelected(0, -0.25);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.moveSelected(0, 0.25);
    } else if (e.key === 'r' || e.key === 'R') {
      this.rotateSelected(45);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      this.deleteSelected();
    }
  }

  // 1. THREE.JS 3D ENGINE INITIALIZATION
  initThreeJSEngine() {
    if (typeof THREE === 'undefined' || !this.threeCanvasContainer) return;

    const container = this.threeCanvasContainer.nativeElement;
    const width = container.clientWidth || 800;
    const height = container.clientHeight || 600;

    // Scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x19291d);

    // Camera
    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    this.camera.position.set(16, 14, 20);

    // Renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    // OrbitControls
    {
      this.controls = new OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.05;
      this.controls.maxPolarAngle = Math.PI / 2 - 0.05; // Prevent camera going below floor
      this.controls.target.set(0, 2, 0);
    }

    // Floor Math Plane for 3D Dragging
    this.floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    // Lighting
    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.65);
    this.scene.add(this.ambientLight);

    this.dirLight = new THREE.DirectionalLight(0xfff8e7, 0.85);
    this.dirLight.position.set(15, 25, 15);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.width = 2048;
    this.dirLight.shadow.mapSize.height = 2048;
    this.scene.add(this.dirLight);

    // Build 3D Room & Selection Ring
    this.build3DRoom();
    this.createSelectionRing();
    if (this.placedItems.length) this.rebuildAllMeshes();

    // Render loop
    let lastTick = performance.now();
    const animate = () => {
      this.animationFrameId = requestAnimationFrame(animate);
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTick) / 1000);
      lastTick = now;

      if (this.viewMode === 'WALKTHROUGH' && this.camera) {
        if (this.walkthroughAutoTour) {
          this.walkthroughTourTime += dt * 0.45;
          const rx = Math.max(2, this.roomWidthFt * 0.34);
          const rz = Math.max(2, this.roomLengthFt * 0.34);
          const t = this.walkthroughTourTime;
          const x = rx * Math.sin(t);
          const z = rz * Math.sin(t * 0.7);
          const nx = rx * Math.sin(t + 0.08);
          const nz = rz * Math.sin((t + 0.08) * 0.7);
          this.camera.position.set(x, 5.5, z);
          this.camera.lookAt(nx, 4.8, nz);
        } else {
          const speed = 10 * dt;
          let fwd = 0, strafe = 0;
          if (this.walkKeys.has('w') || this.walkKeys.has('arrowup')) fwd += speed;
          if (this.walkKeys.has('s') || this.walkKeys.has('arrowdown')) fwd -= speed;
          if (this.walkKeys.has('d') || this.walkKeys.has('arrowright')) strafe += speed;
          if (this.walkKeys.has('a') || this.walkKeys.has('arrowleft')) strafe -= speed;
          if (fwd || strafe) this.walkStep(fwd, strafe);
        }
      } else if (this.controls) {
        this.controls.update();
      }
      if (this.viewMode !== 'TOP_DOWN' && !document.hidden) this.renderer.render(this.scene, this.camera);
    };
    animate();

    this.resizeObserver = new ResizeObserver(() => {
      const w = container.clientWidth, h = container.clientHeight;
      if (!w || !h || this.destroyed) return;
      this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.renderer.setSize(w, h); this.draw2DCanvas();
    });
    this.resizeObserver.observe(container);
    const domEl = this.renderer.domElement;
    domEl.addEventListener('pointerdown', this.pointerDown);
    domEl.addEventListener('pointermove', this.pointerMove);
    domEl.addEventListener('pointerup', this.pointerUp);
    domEl.addEventListener('pointercancel', this.pointerUp);
    domEl.addEventListener('lostpointercapture', this.pointerUp);
  }

  createSelectionRing() {
    const geo = new THREE.RingGeometry(2.0, 2.2, 32);
    const mat = new THREE.MeshBasicMaterial({ color: 0xff5a5f, side: THREE.DoubleSide });
    this.selectionRingMesh = new THREE.Mesh(geo, mat);
    this.selectionRingMesh.rotation.x = -Math.PI / 2;
    this.selectionRingMesh.position.y = 0.05;
    this.selectionRingMesh.visible = false;
    this.scene.add(this.selectionRingMesh);
  }

  updateSelectionRing() {
    if (!this.selectionRingMesh) return;
    if (this.selectedFurniture && !this.selectedFurniture.hidden) {
      const mesh = this.furnitureMeshMap.get(this.selectedFurniture.instanceId);
      if (mesh) {
        this.selectionRingMesh.position.x = mesh.position.x;
        this.selectionRingMesh.position.z = mesh.position.z;
        this.selectionRingMesh.visible = true;
        return;
      }
    }
    this.selectionRingMesh.visible = false;
  }

  // 2. 3D PROCEDURAL ROOM GENERATOR
  build3DRoom() {
    if (this.roomMeshGroup) {
      disposeObject(this.roomMeshGroup);
    }

    this.roomMeshGroup = new THREE.Group();

    const w = this.roomWidthFt;
    const l = this.roomLengthFt;
    const h = this.roomHeightFt;

    // Floor Mesh
    let floorColor = 0xc29b61;
    if (this.floorMaterialType === 'TILE') floorColor = 0xf1f5f9;
    if (this.floorMaterialType === 'CONCRETE') floorColor = 0x334155;
    if (this.floorMaterialType === 'CARPET') floorColor = 0x94a3b8;

    const floorGeo = new THREE.PlaneGeometry(w, l);
    const floorMat = new THREE.MeshStandardMaterial({
      color: floorColor,
      roughness: this.floorMaterialType === 'TILE' ? 0.2 : 0.7,
      metalness: 0.1
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.receiveShadow = true;
    this.roomMeshGroup.add(floorMesh);

    // Back Wall (North)
    const wallColorHex = parseInt(this.wallColor.replace('#', '0x'), 16);
    const wallMat = new THREE.MeshStandardMaterial({ color: wallColorHex, roughness: 0.85 });

    const backWallGeo = new THREE.PlaneGeometry(w, h);
    let backMaterial: THREE.Material = wallMat;
    if (this.roomPhoto) {
      const texture = new THREE.TextureLoader().load(this.roomPhoto);
      texture.colorSpace = THREE.SRGBColorSpace;
      backMaterial = new THREE.MeshBasicMaterial({ map: texture });
    }
    const backWall = new THREE.Mesh(backWallGeo, backMaterial);
    backWall.position.set(0, h / 2, -l / 2);
    backWall.receiveShadow = true;
    this.roomMeshGroup.add(backWall);

    // Left Wall (West)
    const leftWallGeo = new THREE.PlaneGeometry(l, h);
    const leftWall = new THREE.Mesh(leftWallGeo, wallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-w / 2, h / 2, 0);
    leftWall.receiveShadow = true;
    this.roomMeshGroup.add(leftWall);

    // Baseboards
    const baseMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    const baseBackGeo = new THREE.BoxGeometry(w, 0.4, 0.1);
    const baseBack = new THREE.Mesh(baseBackGeo, baseMat);
    baseBack.position.set(0, 0.2, -l / 2 + 0.05);
    this.roomMeshGroup.add(baseBack);

    // 2D Floor Plan Underlay on Floor
    if (this.floorPlanImage) {
      const fpTex = new THREE.TextureLoader().load(this.floorPlanImage);
      fpTex.colorSpace = THREE.SRGBColorSpace;
      const fpGeo = new THREE.PlaneGeometry(w, l);
      const fpMat = new THREE.MeshBasicMaterial({
        map: fpTex,
        transparent: true,
        opacity: this.floorPlanOpacity,
        depthWrite: false
      });
      const fpMesh = new THREE.Mesh(fpGeo, fpMat);
      fpMesh.rotation.x = -Math.PI / 2;
      fpMesh.position.y = 0.02;
      this.roomMeshGroup.add(fpMesh);
    }

    // Extruded 3D Walls from 2D Floor Plan
    if (this.floorPlanWalls.length) {
      const extrudedMat = new THREE.MeshStandardMaterial({ color: wallColorHex, roughness: 0.78 });
      const capMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5 });
      const minDim = Math.min(w, l);
      for (const wall of this.floorPlanWalls) {
        const wx1 = (wall.x1 - 0.5) * w;
        const wz1 = (wall.z1 - 0.5) * l;
        const wx2 = (wall.x2 - 0.5) * w;
        const wz2 = (wall.z2 - 0.5) * l;
        const segLen = Math.hypot(wx2 - wx1, wz2 - wz1);
        if (segLen < 0.2) continue;
        const thick = Math.max(0.28, wall.thickness * minDim);
        const angle = -Math.atan2(wz2 - wz1, wx2 - wx1);
        const cx = (wx1 + wx2) / 2;
        const cz = (wz1 + wz2) / 2;

        const wallBox = new THREE.Mesh(new THREE.BoxGeometry(segLen, h, thick), extrudedMat);
        wallBox.position.set(cx, h / 2, cz);
        wallBox.rotation.y = angle;
        wallBox.castShadow = true;
        wallBox.receiveShadow = true;
        this.roomMeshGroup.add(wallBox);

        const cap = new THREE.Mesh(new THREE.BoxGeometry(segLen, 0.08, thick + 0.04), capMat);
        cap.position.set(cx, h + 0.04, cz);
        cap.rotation.y = angle;
        this.roomMeshGroup.add(cap);
      }
    }

    this.scene.add(this.roomMeshGroup);
  }

  // 3. 3D PROCEDURAL FURNITURE MESH BUILDER
  create3DMesh(item: FurnitureItem, placed: PlacedFurniture): any {
    const group = new THREE.Group();
    group.visible = !placed.hidden;
    if (placed.imageData) {
      const texture = new THREE.TextureLoader().load(placed.imageData);
      texture.colorSpace = THREE.SRGBColorSpace;
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(placed.width || 4, placed.height || 3), new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide, alphaTest: 0.05 }));
      panel.position.y = (placed.height || 3) / 2;
      group.add(panel);
      group.position.set((placed.x / 100) * this.roomWidthFt - this.roomWidthFt / 2, 0, (placed.y / 100) * this.roomLengthFt - this.roomLengthFt / 2);
      group.rotation.y = placed.rotation * Math.PI / 180;
      group.userData = { id: placed.instanceId };
      return group;
    }
    if (item.modelUrl) {
      group.position.set(placed.x / 100 * this.roomWidthFt - this.roomWidthFt / 2, 0, placed.y / 100 * this.roomLengthFt - this.roomLengthFt / 2);
      group.rotation.y = THREE.MathUtils.degToRad(placed.rotation); group.userData = { id: placed.instanceId };
      new GLTFLoader().load(item.modelUrl, gltf => {
        if (this.destroyed || group.userData['disposed']) { disposeObject(gltf.scene); return; }
        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model); const size = box.getSize(new THREE.Vector3());
        model.scale.set(placed.width / Math.max(size.x, .01), placed.width / Math.max(size.x, .01), placed.height / Math.max(size.z, .01));
        const scaled = new THREE.Box3().setFromObject(model); const center = scaled.getCenter(new THREE.Vector3());
        model.position.set(-center.x, -scaled.min.y, -center.z);
        model.traverse(object => { if (object instanceof THREE.Mesh) { object.castShadow = true; object.receiveShadow = true; const materials = Array.isArray(object.material) ? object.material : [object.material]; materials.forEach(material => { if (material.name === 'upholstery' && material instanceof THREE.MeshStandardMaterial) material.color.set(placed.color); }); } });
        group.add(model);
      }, undefined, () => {
        if (!this.destroyed && !group.userData['disposed']) { this.photoError = 'A furniture model could not load. Remove it and try again.'; this.cdr.markForCheck(); }
      });
      return group;
    }
    const name = item.name.toLowerCase();

    // Default Materials
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.6 });
    const fabricColor = placed.color ? parseInt(placed.color.replace('#', '0x'), 16) : 0x334155;
    const fabricMat = new THREE.MeshStandardMaterial({ color: fabricColor, roughness: 0.8 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8, roughness: 0.3 });

    if (name.includes('sofa') || name.includes('couch') || name.includes('sectional')) {
      // 3D SOFA MESH
      const baseGeo = new THREE.BoxGeometry(4.8, 0.8, 2.2);
      const base = new THREE.Mesh(baseGeo, fabricMat);
      base.position.y = 0.6;
      base.castShadow = true;
      group.add(base);

      // Backrest
      const backGeo = new THREE.BoxGeometry(4.8, 1.8, 0.6);
      const back = new THREE.Mesh(backGeo, fabricMat);
      back.position.set(0, 1.6, -0.9);
      back.castShadow = true;
      group.add(back);

      // Armrests
      const armGeo = new THREE.BoxGeometry(0.5, 1.2, 2.3);
      const armLeft = new THREE.Mesh(armGeo, fabricMat);
      armLeft.position.set(-2.4, 1.1, 0);
      const armRight = armLeft.clone();
      armRight.position.x = 2.4;
      group.add(armLeft, armRight);

      // Wooden Legs
      const legGeo = new THREE.CylinderGeometry(0.08, 0.05, 0.4);
      for (const [lx, lz] of [[-2.2, 0.9], [2.2, 0.9], [-2.2, -0.9], [2.2, -0.9]]) {
        const leg = new THREE.Mesh(legGeo, woodMat);
        leg.position.set(lx, 0.2, lz);
        group.add(leg);
      }
    } else if (name.includes('bed')) {
      // 3D BED MESH
      const frameGeo = new THREE.BoxGeometry(4.5, 0.8, 5.5);
      const frame = new THREE.Mesh(frameGeo, woodMat);
      frame.position.y = 0.4;
      group.add(frame);

      // Mattress & Duvet
      const mattressGeo = new THREE.BoxGeometry(4.2, 0.8, 5.2);
      const mattress = new THREE.Mesh(mattressGeo, new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.9 }));
      mattress.position.y = 1.0;
      group.add(mattress);

      // Headboard
      const headGeo = new THREE.BoxGeometry(4.6, 2.8, 0.4);
      const headboard = new THREE.Mesh(headGeo, fabricMat);
      headboard.position.set(0, 1.6, -2.6);
      group.add(headboard);

      // Pillows
      const pillowGeo = new THREE.BoxGeometry(1.5, 0.3, 1.0);
      const pillowMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
      const p1 = new THREE.Mesh(pillowGeo, pillowMat);
      p1.position.set(-1.1, 1.5, -1.8);
      const p2 = p1.clone();
      p2.position.x = 1.1;
      group.add(p1, p2);
    } else if (name.includes('table') || name.includes('desk')) {
      // 3D COFFEE / DINING TABLE
      const topGeo = new THREE.BoxGeometry(3.2, 0.15, 2.0);
      const top = new THREE.Mesh(topGeo, woodMat);
      top.position.y = 1.5;
      top.castShadow = true;
      group.add(top);

      const legGeo = new THREE.CylinderGeometry(0.08, 0.05, 1.5);
      for (const [tx, tz] of [[-1.4, 0.8], [1.4, 0.8], [-1.4, -0.8], [1.4, -0.8]]) {
        const leg = new THREE.Mesh(legGeo, metalMat);
        leg.position.set(tx, 0.75, tz);
        group.add(leg);
      }
    } else if (name.includes('tv') || name.includes('entertainment') || name.includes('console')) {
      // 3D TV & CONSOLE
      const consoleGeo = new THREE.BoxGeometry(4.5, 1.2, 1.2);
      const consoleMesh = new THREE.Mesh(consoleGeo, woodMat);
      consoleMesh.position.y = 0.6;
      group.add(consoleMesh);

      // Flat Screen TV
      const screenGeo = new THREE.BoxGeometry(3.8, 2.2, 0.1);
      const screen = new THREE.Mesh(screenGeo, new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.1 }));
      screen.position.set(0, 2.2, 0);
      group.add(screen);
    } else if (name.includes('plant')) {
      // 3D MONSTERA HOUSEPLANT
      const potGeo = new THREE.CylinderGeometry(0.6, 0.4, 1.2);
      const pot = new THREE.Mesh(potGeo, new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }));
      pot.position.y = 0.6;
      group.add(pot);

      const leafMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.5 });
      for (let i = 0; i < 6; i++) {
        const leafGeo = new THREE.SphereGeometry(0.5, 6, 6);
        const leaf = new THREE.Mesh(leafGeo, leafMat);
        leaf.scale.set(0.8, 0.1, 1.2);
        leaf.position.set(Math.cos(i) * 0.4, 1.4 + i * 0.15, Math.sin(i) * 0.4);
        leaf.rotation.x = Math.random() * 0.5;
        group.add(leaf);
      }
    } else if (name.includes('lamp')) {
      // 3D MODERN FLOOR LAMP
      const baseGeo = new THREE.CylinderGeometry(0.6, 0.6, 0.08);
      const base = new THREE.Mesh(baseGeo, metalMat);
      group.add(base);

      const poleGeo = new THREE.CylinderGeometry(0.04, 0.04, 5.0);
      const pole = new THREE.Mesh(poleGeo, metalMat);
      pole.position.y = 2.5;
      group.add(pole);

      const shadeGeo = new THREE.ConeGeometry(0.8, 0.8, 16, 1, true);
      const shade = new THREE.Mesh(shadeGeo, new THREE.MeshStandardMaterial({ color: 0xf8fafc, side: THREE.DoubleSide }));
      shade.position.y = 5.0;
      group.add(shade);

      // Real 3D Point Light from Lamp!
      const lampLight = new THREE.PointLight(0xffe4a0, 1.2, 8);
      lampLight.position.set(0, 4.8, 0);
      group.add(lampLight);
    } else {
      // Generic Modern Furniture Cube
      const geo = new THREE.BoxGeometry(2, 2, 2);
      const mesh = new THREE.Mesh(geo, fabricMat);
      mesh.position.y = 1;
      mesh.castShadow = true;
      group.add(mesh);
    }

    const bounds = new THREE.Box3().setFromObject(group);
    const measured = bounds.getSize(new THREE.Vector3());
    group.scale.set(placed.width / Math.max(measured.x, .01), placed.width / Math.max(measured.x, .01), placed.height / Math.max(measured.z, .01));
    // Set position & rotation based on room scale
    const posX = (placed.x / 100) * this.roomWidthFt - this.roomWidthFt / 2;
    const posZ = (placed.y / 100) * this.roomLengthFt - this.roomLengthFt / 2;
    group.position.set(posX, 0, posZ);
    group.rotation.y = (placed.rotation * Math.PI) / 180;
    group.userData = { id: placed.instanceId };

    return group;
  }

  // 4. ADD FURNITURE TO 3D ROOM
  add3DFurniture(item: FurnitureItem) {
    if (this.placedItems.length >= 100) { this.photoError = 'Use at most 100 items per design.'; return; }
    const newPlaced: PlacedFurniture = {
      instanceId: 'inst-' + crypto.randomUUID(),
      furnitureId: item.id,
      name: item.name,
      category: item.category,
      x: 35 + Math.random() * 30,
      y: 35 + Math.random() * 30,
      width: item.defaultWidth,
      height: item.defaultHeight,
      rotation: 0,
      color: item.defaultColor || '#647e78',
      viewMode: 'TOP_DOWN'
    };

    if (!fitsRoom(newPlaced, this.roomWidthFt, this.roomLengthFt)) { this.photoError = 'This furniture is too large for the room. Choose a smaller piece or enlarge the room.'; return; }
    this.place(newPlaced);
    this.placedItems.push(newPlaced);
    this.selectedFurniture = newPlaced;

    if (this.scene) {
      const mesh = this.create3DMesh(item, newPlaced);
      this.furnitureMeshMap.set(newPlaced.instanceId, mesh);
      this.scene.add(mesh);
      this.updateSelectionRing();
    }

    this.saveHistoryState();
  }

  // 5. INTERACTIVE 3D DRAGGING & SELECTION (POINTER EVENTS)
  private getRaycaster(event: PointerEvent): any {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const mouse = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(mouse, this.camera);
    return { raycaster, mouse };
  }

  on3DPointerDown(event: PointerEvent) {
    if (!this.renderer || !this.camera || !this.scene) return;
    this.pointerDownPos = { x: event.clientX, y: event.clientY };

    if (this.viewMode === 'WALKTHROUGH') {
      this.walkthroughAutoTour = false;
      this.isLookingWalkthrough = true;
      this.lookPrev = { x: event.clientX, y: event.clientY };
      this.renderer.domElement.setPointerCapture(event.pointerId);
      return;
    }

    const { raycaster } = this.getRaycaster(event);
    const meshes = Array.from(this.furnitureMeshMap.values()).filter(mesh => mesh.visible);
    const intersects = raycaster.intersectObjects(meshes, true);

    if (intersects.length > 0) {
      let root = intersects[0].object;
      while (root.parent && root.parent !== this.scene) {
        root = root.parent;
      }
      const itemId = root.userData?.id;
      if (itemId) {
        const found = this.placedItems.find(p => p.instanceId === itemId);
        if (found) {
          this.selectedFurniture = found; this.inspectorTab = 'selection'; this.updateSelectionRing();
          if (found.locked) return;
            this.renderer.domElement.setPointerCapture(event.pointerId);
            this.selectedFurniture = found;
          this.updateSelectionRing();

          // Initialize 3D Drag on Floor Plane
          const planeIntersect = new THREE.Vector3();
          if (raycaster.ray.intersectPlane(this.floorPlane, planeIntersect)) {
            this.dragOffset.x = root.position.x - planeIntersect.x;
            this.dragOffset.z = root.position.z - planeIntersect.z;
            this.isDragging3D = true;
            if (this.controls) this.controls.enabled = false; // Disable camera orbit while dragging object
          }
        }
      }
    } else {
      // Clicked on empty floor
      this.isDragging3D = false;
    }
  }

  on3DPointerMove(event: PointerEvent) {
    if (this.viewMode === 'WALKTHROUGH' && this.isLookingWalkthrough && this.camera) {
      const dx = event.clientX - this.lookPrev.x;
      const dy = event.clientY - this.lookPrev.y;
      this.lookPrev = { x: event.clientX, y: event.clientY };
      this.walkthroughYaw -= dx * 0.005;
      this.walkthroughPitch = Math.max(-1.1, Math.min(1.1, this.walkthroughPitch - dy * 0.005));
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.y = this.walkthroughYaw;
      this.camera.rotation.x = this.walkthroughPitch;
      return;
    }
    if (!this.isDragging3D || !this.selectedFurniture || this.selectedFurniture.locked || !this.renderer) return;

    const { raycaster } = this.getRaycaster(event);
    const planeIntersect = new THREE.Vector3();

    if (raycaster.ray.intersectPlane(this.floorPlane, planeIntersect)) {
      const mesh = this.furnitureMeshMap.get(this.selectedFurniture.instanceId);
      if (mesh) {
        let newX = planeIntersect.x + this.dragOffset.x;
        let newZ = planeIntersect.z + this.dragOffset.z;

        this.selectedFurniture.x = (newX + this.roomWidthFt / 2) / this.roomWidthFt * 100;
        this.selectedFurniture.y = (newZ + this.roomLengthFt / 2) / this.roomLengthFt * 100;
        this.place(this.selectedFurniture);
        mesh.position.x = this.selectedFurniture.x / 100 * this.roomWidthFt - this.roomWidthFt / 2;
        mesh.position.z = this.selectedFurniture.y / 100 * this.roomLengthFt - this.roomLengthFt / 2;

        this.updateSelectionRing();
        this.draw2DCanvas();
      }
    }
  }

  on3DPointerUp(event: PointerEvent) {
    this.isLookingWalkthrough = false;
    if (this.isDragging3D) {
      this.isDragging3D = false;
      if (this.controls) this.controls.enabled = true;
      this.saveHistoryState();
    }
  }

  // 6. PRECISION MOVEMENT CONTROLS (D-PAD & ARROWS)
  moveSelected(deltaXFt: number, deltaZFt: number) {
    if (!this.selectedFurniture || this.selectedFurniture.locked) return;
    if (this.snapMode === 'grid') {
      deltaXFt = Math.sign(deltaXFt) * this.snapStep;
      deltaZFt = Math.sign(deltaZFt) * this.snapStep;
    }

    // Update percentage position
    const deltaXPct = (deltaXFt / this.roomWidthFt) * 100;
    const deltaZPct = (deltaZFt / this.roomLengthFt) * 100;

    this.selectedFurniture.x += deltaXPct;
    this.selectedFurniture.y += deltaZPct;

    this.place(this.selectedFurniture);
    const mesh = this.furnitureMeshMap.get(this.selectedFurniture.instanceId);
    if (mesh) {
      const posX = (this.selectedFurniture.x / 100) * this.roomWidthFt - this.roomWidthFt / 2;
      const posZ = (this.selectedFurniture.y / 100) * this.roomLengthFt - this.roomLengthFt / 2;
      mesh.position.set(posX, 0, posZ);
      this.updateSelectionRing();
    }

    this.draw2DCanvas();
    this.saveHistoryState();
  }

  rotateSelected(degrees: number) {
    if (!this.selectedFurniture || this.selectedFurniture.locked) return;
    const candidate = { ...this.selectedFurniture, rotation: (this.selectedFurniture.rotation + degrees + 360) % 360 };
    if (!fitsRoom(candidate, this.roomWidthFt, this.roomLengthFt)) { this.photoError = 'This rotated footprint does not fit the room.'; return; }
    this.selectedFurniture.rotation = (this.selectedFurniture.rotation + degrees) % 360;
    this.place(this.selectedFurniture);

    const mesh = this.furnitureMeshMap.get(this.selectedFurniture.instanceId);
    if (mesh) {
      mesh.rotation.y = (this.selectedFurniture.rotation * Math.PI) / 180;
      mesh.position.set(this.selectedFurniture.x / 100 * this.roomWidthFt - this.roomWidthFt / 2, 0, this.selectedFurniture.y / 100 * this.roomLengthFt - this.roomLengthFt / 2);
    }
    this.saveHistoryState();
  }

  changeColorSelected() {
    if (!this.selectedFurniture || this.selectedFurniture.locked) return;
    const colors = ['#1E293B', '#FF5A5F', '#00A699', '#D97706', '#2563EB', '#475569', '#E2E8F0'];
    const next = colors[(colors.indexOf(this.selectedFurniture.color || colors[0]) + 1) % colors.length];
    this.selectedFurniture.color = next;

    // Rebuild mesh with new color
    const oldMesh = this.furnitureMeshMap.get(this.selectedFurniture.instanceId);
    if (oldMesh) {
      disposeObject(oldMesh);
      const item = this.catalog.find(c => c.id === this.selectedFurniture?.furnitureId) || this.catalog[0];
      const newMesh = this.create3DMesh(item, this.selectedFurniture);
      this.furnitureMeshMap.set(this.selectedFurniture.instanceId, newMesh);
      this.scene.add(newMesh);
      this.updateSelectionRing();
    }
    this.saveHistoryState();
  }

  deleteSelected() {
    if (!this.selectedFurniture) return;
    this.deleteItem(this.selectedFurniture.instanceId);
  }

  deleteItem(id: string) {
    if (this.placedItems.find(item => item.instanceId === id)?.locked) { this.photoError = 'Unlock this object before deleting it.'; return; }
    const mesh = this.furnitureMeshMap.get(id);
    if (mesh && this.scene) {
      disposeObject(mesh);
      this.furnitureMeshMap.delete(id);
    }
    this.placedItems = this.placedItems.filter(p => p.instanceId !== id);
    if (this.selectedFurniture?.instanceId === id) {
      this.selectedFurniture = null;
      this.updateSelectionRing();
    }
    this.draw2DCanvas();
    this.saveHistoryState();
  }

  selectItem(item: PlacedFurniture) {
    this.selectedFurniture = item; this.inspectorTab = 'selection';
    this.updateSelectionRing(); this.draw2DCanvas();
  }

  clearAllFurniture() {
    if (!this.placedItems.length) return;
    if (!this.batchEditing && !confirm('Clear all furniture, including locked and hidden items? You can undo this action.')) return;
    this.placedItems.forEach(p => {
      const mesh = this.furnitureMeshMap.get(p.instanceId);
      if (mesh && this.scene) disposeObject(mesh);
    });
    this.furnitureMeshMap.clear();
    this.placedItems = [];
    this.selectedFurniture = null;
    this.updateSelectionRing();
    this.draw2DCanvas();
    this.saveHistoryState();
  }

  // 7. MATERIAL & LIGHTING CONTROLS
  setWallColor(color: string) {
    this.wallColor = color;
    if (this.scene) this.build3DRoom();
    this.saveHistoryState();
  }

  setFloorMaterial(matId: 'WOOD' | 'TILE' | 'CARPET' | 'CONCRETE') {
    this.floorMaterialType = matId;
    if (this.scene) this.build3DRoom();
    this.saveHistoryState();
  }

  toggleDayNight() {
    this.isNightMode = !this.isNightMode;
    if (this.scene) {
      if (this.isNightMode) {
        this.scene.background = new THREE.Color(0x101912);
        this.ambientLight.intensity = 0.2;
        this.dirLight.intensity = 0.1;
      } else {
        this.scene.background = new THREE.Color(0x19291d);
        this.ambientLight.intensity = 0.65;
        this.dirLight.intensity = 0.85;
      }
    }
  }

  resetCameraView() {
    if (this.camera && this.controls) {
      this.camera.position.set(16, 14, 20);
      this.controls.target.set(0, 2, 0);
      this.controls.update();
    }
  }

  updateRoomDimensions() {
    this.placedItems.forEach(item => clampPlacement(item, this.roomWidthFt, this.roomLengthFt));
    if (this.scene) { this.build3DRoom(); this.rebuildAllMeshes(); }
    this.saveHistoryState();
  }

  applyRoomPreset(type: string) {
    const keywords: Record<string, string[]> = { LIVING: ['Sofa', 'Table', 'TV'], BEDROOM: ['Bed'], OFFICE: ['Desk', 'Chair'] };
    if (!keywords[type]) return;
    const items = keywords[type].map(word => this.catalog.find(item => item.name.includes(word))).filter((item): item is FurnitureItem => !!item);
    if (!items.length) { this.photoError = 'No furniture is available for this preset.'; return; }
    if (items.some(item => item.defaultWidth > this.roomWidthFt || item.defaultHeight > this.roomLengthFt)) { this.photoError = 'This preset needs a larger room. Your current design has been kept.'; return; }
    if (this.placedItems.length && !confirm('Replace all furniture with this preset? This includes locked and hidden items. One Undo restores your design.')) return;
    this.batchEditing = true;
    try {
      this.clearAllFurniture(); this.setFloorMaterial(type === 'BEDROOM' ? 'CARPET' : 'WOOD');
      this.setWallColor(type === 'BEDROOM' ? '#F8FAFC' : '#E2E8F0');
      items.forEach(item => this.add3DFurniture(item));
      this.photoError = '';
    } finally { this.batchEditing = false; this.saveHistoryState(); }
  }

  // 8. VIEW SWITCHER & 2D CANVAS DRAWING
  setViewMode(mode: '3D' | 'TOP_DOWN' | 'FRONT' | 'WALKTHROUGH') {
    this.viewMode = mode;
    this.walkKeys.clear();
    if (mode !== 'WALKTHROUGH') this.walkthroughAutoTour = false;
    if (this.camera && this.controls) {
      if (mode === 'WALKTHROUGH') {
        this.camera.fov = 68;
        this.camera.updateProjectionMatrix();
        this.controls.enabled = false;
        this.camera.position.set(0, 5.5, this.roomLengthFt * 0.35);
        this.walkthroughYaw = 0;
        this.walkthroughPitch = -0.05;
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.set(this.walkthroughPitch, this.walkthroughYaw, 0);
      } else {
        this.camera.fov = 45;
        this.camera.updateProjectionMatrix();
        this.controls.enabled = true;
        if (mode === '3D') {
          this.camera.position.set(16, 14, 20);
          this.controls.target.set(0, 2, 0);
          this.controls.maxPolarAngle = Math.PI / 2 - 0.05;
        } else if (mode === 'TOP_DOWN') {
          this.camera.position.set(0, 34, 0.01);
          this.controls.target.set(0, 0, 0);
          this.controls.maxPolarAngle = Math.PI;
        } else if (mode === 'FRONT') {
          this.camera.position.set(0, this.roomHeightFt / 2, 26);
          this.controls.target.set(0, this.roomHeightFt / 2, 0);
          this.controls.maxPolarAngle = Math.PI / 2;
        }
        this.controls.update();
      }
    }
    this.schedule(() => this.draw2DCanvas(), 0);
  }

  draw2DCanvas() {
    if (!this.canvas2DRef) return;
    const canvas = this.canvas2DRef.nativeElement;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const parent = canvas.parentElement;
    if (parent) {
      canvas.width = parent.clientWidth || 800;
      canvas.height = parent.clientHeight || 600;
    }

    const w = canvas.width;
    const h = canvas.height;

    // 1. Dark Blueprint Background
    ctx.fillStyle = '#0a0f1d';
    ctx.fillRect(0, 0, w, h);

    // 2. Center Room
    const scale = Math.min((w * 0.7) / this.roomWidthFt, (h * 0.7) / this.roomLengthFt);
    const roomPxW = this.roomWidthFt * scale;
    const roomPxH = this.roomLengthFt * scale;
    const startX = (w - roomPxW) / 2;
    const startY = (h - roomPxH) / 2;

    // Floor Color / Material fill
    let floorHex = '#c29b61';
    if (this.floorMaterialType === 'TILE') floorHex = '#f1f5f9';
    if (this.floorMaterialType === 'CONCRETE') floorHex = '#334155';
    if (this.floorMaterialType === 'CARPET') floorHex = '#94a3b8';

    ctx.fillStyle = floorHex;
    ctx.fillRect(startX, startY, roomPxW, roomPxH);

    // 2D Floor Plan Underlay
    if (this.floorPlanImage) {
      if (this.floorPlan2DSrc !== this.floorPlanImage) {
        this.floorPlan2DSrc = this.floorPlanImage;
        const img = new Image();
        img.onload = () => { if (!this.destroyed) this.draw2DCanvas(); };
        img.src = this.floorPlanImage;
        this.floorPlan2DImage = img;
      }
      if (this.floorPlan2DImage?.complete && this.floorPlan2DImage.naturalWidth > 0) {
        ctx.save();
        ctx.globalAlpha = this.floorPlanOpacity;
        ctx.drawImage(this.floorPlan2DImage, startX, startY, roomPxW, roomPxH);
        ctx.restore();
      }
    }

    // 1-Foot Measurement Grid
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.12)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= this.roomWidthFt; x++) {
      ctx.beginPath();
      ctx.moveTo(startX + x * scale, startY);
      ctx.lineTo(startX + x * scale, startY + roomPxH);
      ctx.stroke();
    }
    for (let y = 0; y <= this.roomLengthFt; y++) {
      ctx.beginPath();
      ctx.moveTo(startX, startY + y * scale);
      ctx.lineTo(startX + roomPxW, startY + y * scale);
      ctx.stroke();
    }

    // Extruded 2D Floor Plan Walls
    if (this.floorPlanWalls.length) {
      ctx.save();
      ctx.lineCap = 'square';
      const minPx = Math.min(roomPxW, roomPxH);
      for (const wall of this.floorPlanWalls) {
        const x1 = startX + wall.x1 * roomPxW;
        const y1 = startY + wall.z1 * roomPxH;
        const x2 = startX + wall.x2 * roomPxW;
        const y2 = startY + wall.z2 * roomPxH;
        const lw = Math.max(3, wall.thickness * minPx);
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = lw;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.strokeStyle = this.wallColor;
        ctx.lineWidth = Math.max(1.5, lw - 3);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      }
      ctx.restore();
    }

    // Outer Room Walls
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 10;
    ctx.strokeRect(startX, startY, roomPxW, roomPxH);

    // Wall Paint Inner Stroke
    ctx.strokeStyle = this.wallColor;
    ctx.lineWidth = 4;
    ctx.strokeRect(startX + 2, startY + 2, roomPxW - 4, roomPxH - 4);

    // Dimension Labels
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 12px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${this.lengthLabel(this.roomWidthFt)} (North wall)`, startX + roomPxW / 2, startY - 14);
    ctx.fillText(`${this.lengthLabel(this.roomLengthFt)} (West wall)`, startX - 20, startY + roomPxH / 2);

    // Render Placed Furniture in 2D
    this.placedItems.filter(item => !item.hidden).forEach(item => {
      const itemW = (item.width || 4) * scale;
      const itemH = (item.imageData ? 0.2 : item.height || 2.5) * scale;
      const itemX = startX + (item.x / 100) * roomPxW - itemW / 2;
      const itemY = startY + (item.y / 100) * roomPxH - itemH / 2;

      ctx.save();
      ctx.translate(itemX + itemW / 2, itemY + itemH / 2);
      ctx.rotate((item.rotation * Math.PI) / 180);

      // Furniture Box
      ctx.fillStyle = item.color || '#1e293b';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
      ctx.shadowBlur = 6;
      ctx.fillRect(-itemW / 2, -itemH / 2, itemW, itemH);

      // Border / Selection highlight
      if (!this.exportingSnapshot && this.selectedFurniture?.instanceId === item.instanceId) {
        ctx.strokeStyle = '#ff5a5f';
        ctx.lineWidth = 3;
      } else {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
        ctx.lineWidth = 1.5;
      }
      ctx.strokeRect(-itemW / 2, -itemH / 2, itemW, itemH);

      // Label
      ctx.fillStyle = '#ffffff';
      ctx.font = '10px Inter, sans-serif';
      ctx.shadowBlur = 0;
      ctx.fillText(item.name, 0, 3);

      ctx.restore();
    });
    this.drawWallGuides(ctx, scale, startX, startY);
  }

  private drawWallGuides(ctx: CanvasRenderingContext2D, scale: number, startX: number, startY: number) {
    const item = this.selectedFurniture;
    if (!item || item.hidden || !this.showGuides || this.exportingSnapshot) return;
    const d = wallDistances(item, this.roomWidthFt, this.roomLengthFt), b = footprint(item);
    const cx = startX + item.x / 100 * this.roomWidthFt * scale, cy = startY + item.y / 100 * this.roomLengthFt * scale;
    const segments = [
      [startX, cy, cx - b.width / 2 * scale, cy, d.west],
      [cx + b.width / 2 * scale, cy, startX + this.roomWidthFt * scale, cy, d.east],
      [cx, startY, cx, cy - b.depth / 2 * scale, d.north],
      [cx, cy + b.depth / 2 * scale, cx, startY + this.roomLengthFt * scale, d.south]
    ];
    ctx.save(); ctx.strokeStyle = '#d5f8a5'; ctx.lineWidth = 1; ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
    for (const [x1, y1, x2, y2, distance] of segments) {
      if (distance < 0) continue;
      ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]);
      const text = this.lengthLabel(distance), tx = (x1 + x2) / 2, ty = (y1 + y2) / 2;
      const textWidth = ctx.measureText(text).width + 10;
      ctx.fillStyle = '#162719'; ctx.fillRect(tx - textWidth / 2, ty - 9, textWidth, 18);
      ctx.fillStyle = '#d5f8a5'; ctx.fillText(text, tx, ty + 4);
    }
    ctx.restore();
  }

  // 9. 2D INTERACTIVE DRAG HANDLERS
  on2DMouseDown(e: PointerEvent) {
    if (!this.canvas2DRef) return;
    const canvas = this.canvas2DRef.nativeElement;
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const scale = Math.min((canvas.width * 0.7) / this.roomWidthFt, (canvas.height * 0.7) / this.roomLengthFt);
    const roomPxW = this.roomWidthFt * scale;
    const roomPxH = this.roomLengthFt * scale;
    const startX = (canvas.width - roomPxW) / 2;
    const startY = (canvas.height - roomPxH) / 2;

    for (let i = this.placedItems.length - 1; i >= 0; i--) {
      const item = this.placedItems[i];
      const itemW = (item.width || 4) * scale;
      const itemH = (item.imageData ? 0.2 : item.height || 2.5) * scale;
      const itemX = startX + (item.x / 100) * roomPxW - itemW / 2;
      const itemY = startY + (item.y / 100) * roomPxH - itemH / 2;

      if (containsPoint(item, (mouseX - startX) / scale, (mouseY - startY) / scale, this.roomWidthFt, this.roomLengthFt)) {
        this.selectedFurniture = item; this.inspectorTab = 'selection';
        if (item.locked) { this.updateSelectionRing(); this.draw2DCanvas(); return; }
        canvas.setPointerCapture(e.pointerId);
        this.selectedFurniture = item;
        this.dragItem2D = item;
        this.isDragging2D = true;
        this.dragOffset2D = { x: mouseX - itemX, y: mouseY - itemY };
        this.updateSelectionRing();
        this.draw2DCanvas();
        return;
      }
    }
  }

  on2DMouseMove(e: PointerEvent) {
    if (!this.isDragging2D || !this.dragItem2D || this.dragItem2D.locked || !this.canvas2DRef) return;

    const canvas = this.canvas2DRef.nativeElement;
    const rect = canvas.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const scale = Math.min((canvas.width * 0.7) / this.roomWidthFt, (canvas.height * 0.7) / this.roomLengthFt);
    const roomPxW = this.roomWidthFt * scale;
    const roomPxH = this.roomLengthFt * scale;
    const startX = (canvas.width - roomPxW) / 2;
    const startY = (canvas.height - roomPxH) / 2;

    const itemW = (this.dragItem2D.width || 4) * scale;
    const itemH = (this.dragItem2D.imageData ? 0.2 : this.dragItem2D.height || 2.5) * scale;

    const targetX = mouseX - this.dragOffset2D.x - startX;
    const targetY = mouseY - this.dragOffset2D.y - startY;

    this.dragItem2D.x = ((targetX + itemW / 2) / roomPxW) * 100;
    this.dragItem2D.y = ((targetY + itemH / 2) / roomPxH) * 100;
    this.place(this.dragItem2D);

    // Sync 3D mesh
    const mesh = this.furnitureMeshMap.get(this.dragItem2D.instanceId);
    if (mesh) {
      const posX = (this.dragItem2D.x / 100) * this.roomWidthFt - this.roomWidthFt / 2;
      const posZ = (this.dragItem2D.y / 100) * this.roomLengthFt - this.roomLengthFt / 2;
      mesh.position.set(posX, 0, posZ);
      this.updateSelectionRing();
    }

    this.draw2DCanvas();
  }

  on2DMouseUp(e: PointerEvent) {
    if (this.isDragging2D) {
      this.isDragging2D = false;
      this.dragItem2D = null;
      this.saveHistoryState();
    }
  }

  // 10. EXPORT & SAVE
  exportStudioSnapshot() {
    const canvas = this.viewMode !== 'TOP_DOWN' ? this.renderer?.domElement : this.canvas2DRef?.nativeElement;
    if (!canvas) return;
    const ringVisible = this.selectionRingMesh?.visible;
    this.exportingSnapshot = true;
    try {
      if (this.selectionRingMesh) this.selectionRingMesh.visible = false;
      if (this.viewMode !== 'TOP_DOWN') this.renderer.render(this.scene, this.camera); else this.draw2DCanvas();
      const link = document.createElement('a'); link.download = 'omnispace-design.png'; link.href = canvas.toDataURL('image/png'); link.click();
    } finally {
      this.exportingSnapshot = false;
      if (this.selectionRingMesh) this.selectionRingMesh.visible = ringVisible;
      this.draw2DCanvas();
    }
  }

  saveProject() {
    if (!this.ready || this.saving || this.destroyed) return;
    clearTimeout(this.autosaveTimer);
    this.saving = true; this.photoError = '';
    const revision = this.revision;
    this.designService.saveDesign(this.snapshot()).subscribe({
      next: saved => {
        this.saving = false;
        this.currentProject.id = saved.id; this.currentProject.version = saved.version; this.currentProject.updatedAt = saved.updatedAt;
        this.dirty = this.revision !== revision;
        if (this.destroyed) return;
        this.saveMessage = this.dirty ? 'Saving latest changes…' : 'All changes saved to your account';
        // Preserve the project URL without destroying the active editor or creating a navigation loop.
        const url = new URL(location.href); url.searchParams.set('designId', saved.id!); history.replaceState(history.state, '', url);
        if (this.dirty) this.queueSave();
        this.cdr.markForCheck();
      },
      error: err => { this.saving = false; this.dirty = true; if (this.destroyed) return;
        this.saveMessage = 'Unsaved changes'; this.photoError = err.status === 409 ? 'This design changed in another session. Open it again before saving.' : (err.error?.message || 'Could not save. Keep this page open and retry.');
        this.cdr.markForCheck(); }
    });
  }
  private queueSave() {
    clearTimeout(this.autosaveTimer); this.dirty = true; this.revision++; this.saveMessage = 'Unsaved changes';
    this.autosaveTimer = setTimeout(() => this.saveProject(), 1500);
  }

  saveHistoryState() {
    if (!this.ready || this.batchEditing) return;
    this.history.push(this.snapshot()); this.draw2DCanvas(); this.queueSave();
  }

  undo() {
    const snapshot = this.history.undo(); if (!snapshot) return;
    this.applySnapshot(snapshot); this.queueSave();
  }
  redo() {
    const snapshot = this.history.redo(); if (!snapshot) return;
    this.applySnapshot(snapshot); this.queueSave();
  }

  rebuildAllMeshes() {
    if (!this.scene) return;
    this.furnitureMeshMap.forEach(mesh => { if (this.scene) disposeObject(mesh); });
    this.furnitureMeshMap.clear();

    this.placedItems.forEach(p => {
      const item = this.catalog.find(c => c.id === p.furnitureId) || this.catalog[0];
      if (!item && !p.imageData) return;
      const mesh = this.create3DMesh(item, p);
      this.furnitureMeshMap.set(p.instanceId, mesh);
      this.scene.add(mesh);
    });
    this.updateSelectionRing();
  }

  loadInitialTemplate() { /* New projects start with an empty, measured room. */ }

  getCategoryIcon(cat: string): string {
    const map: Record<string, string> = {
      'Living Room': 'fa-solid fa-couch',
      'Bedroom': 'fa-solid fa-bed',
      'Kitchen': 'fa-solid fa-utensils',
      'Bathroom': 'fa-solid fa-bath',
      'Office': 'fa-solid fa-briefcase',
      'Decor': 'fa-solid fa-palette'
    };
    return map[cat] || 'fa-solid fa-cube';
  }
}
