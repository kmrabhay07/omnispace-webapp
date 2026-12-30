import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { HouseTheme } from '../floorplan-3d-scene.helpers';
import { disposeObject } from '../../../core/utils/three-resources';
import { House } from './house';
import { skyTexture } from './materials';

const ROOM_LIGHTS = 6;

/**
 * Camera, light and picture quality. Draws only when something changed, and lowers the
 * quality by itself on computers that cannot keep up.
 */
export class Stage {
  readonly scene = new THREE.Scene();
  /** Name tags: drawn on top of the finished picture. */
  readonly tags = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(45, 1, 0.15, 600);
  readonly renderer: THREE.WebGLRenderer;

  private composer: EffectComposer;
  private shade: GTAOPass;
  private hemi = new THREE.HemisphereLight(0xffffff, 0xcbb99d, 1);
  private sun = new THREE.DirectionalLight(0xffffff, 3);
  private lamps = Array.from({ length: ROOM_LIGHTS }, () => new THREE.PointLight(0xffd9a6, 0, 26, 1.7));
  private environment: THREE.Texture;
  private theme?: HouseTheme;
  private inside = false;
  private lights: House['lights'] = [];
  private dirty = true;
  private seen = new THREE.Matrix4();
  private seenLens = new THREE.Matrix4();
  private times: number[] = [];
  private lastDraw = 0;
  private unfinished = false;
  private tested = false;
  /** 2 = everything, 1 = contact shadows only while the view is still, 0 = also at a lower resolution. */
  quality = 2;

  constructor(private container: HTMLElement) {
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false;
    r.toneMapping = THREE.NeutralToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = '';
    container.appendChild(r.domElement);

    const pmrem = new THREE.PMREMGenerator(r), studio = new RoomEnvironment();
    this.environment = pmrem.fromScene(studio, 0.04).texture;
    this.scene.environment = this.environment;
    studio.dispose();
    pmrem.dispose();

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.04;
    this.sun.shadow.radius = 2.5;
    this.scene.add(this.hemi, this.sun, this.sun.target, ...this.lamps);

    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.shade = new GTAOPass(this.scene, this.camera, 4, 4);
    this.shade.updateGtaoMaterial({ radius: 1.3, distanceExponent: 1.6, thickness: 0.8, scale: 1, samples: 16, distanceFallOff: 1, screenSpaceRadius: false });
    this.shade.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 7, rings: 2, samples: 16 });
    this.shade.blendIntensity = 0.85;
    // Glass and leaf cards have see-through parts that this effect cannot tell apart
    const pass = this.shade as unknown as { _overrideVisibility(): void; _visibilityCache: THREE.Object3D[] };
    pass._overrideVisibility = () => this.scene.traverse(o => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (o.visible && m && !Array.isArray(m) && (m.transparent || m.alphaTest > 0)) { o.visible = false; pass._visibilityCache.push(o); }
    });
    this.composer.addPass(this.shade);
    this.composer.addPass(new OutputPass());
    this.resize();
  }

  resize() {
    const w = this.container.clientWidth || 800, h = this.container.clientHeight || 600;
    const ratio = this.quality === 0 ? 0.8 : Math.min(Math.max(window.devicePixelRatio, this.quality === 2 ? 1.25 : 1), 1.75);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  setTheme(theme: HouseTheme) {
    if (this.theme === theme) return;
    this.theme = theme;
    (this.scene.background as THREE.Texture | null)?.dispose();
    this.scene.background = skyTexture(theme.sky.top, theme.sky.middle, theme.sky.horizon, theme.sky.clouds);
    this.scene.fog = new THREE.Fog(theme.sky.horizon, 90, 260);
    this.light();
  }

  /** Aims the sun and its shadow at the house, and hangs lights in the largest rooms. */
  setHouse(house: House, inside: boolean) {
    this.inside = inside;
    this.lights = house.lights;
    const reach = Math.max(14, ...house.outline.map(p => Math.hypot(p.x, p.z))) + 9;
    // Lower indoors, so sunlight comes in through the windows
    const s = Math.hypot(house.sunny.x, house.sunny.z) || 1;
    this.sun.position.copy(inside ? new THREE.Vector3((house.sunny.x / s) * 0.85, 0.52, (house.sunny.z / s) * 0.85) : new THREE.Vector3(0.5, 0.86, 0.42)).normalize().multiplyScalar(reach * 2);
    const c = this.sun.shadow.camera;
    c.left = c.bottom = -reach; c.right = c.top = reach;
    c.near = 1; c.far = reach * 4;
    c.updateProjectionMatrix();
    this.light();
    this.shadowsChanged();
    if (!this.tested) this.test();
  }

  /** Times a few frames right away, so slow computers do not have to stutter first. */
  private test() {
    this.tested = true;
    const gl = this.renderer.getContext(), pixel = new Uint8Array(4);
    const finish = () => { this.draw(true); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); };
    finish(); // prepares the shaders
    const start = performance.now();
    finish(); finish();
    if ((performance.now() - start) / 2 > 24) { this.quality = 1; this.resize(); }
  }

  private light() {
    if (!this.theme) return;
    const { night, sun } = this.theme, inside = this.inside;
    this.scene.backgroundIntensity = night ? 0.8 : 1;
    this.scene.environmentIntensity = night ? (inside ? 0.16 : 0.2) : inside ? 0.42 : 0.4;
    this.sun.color.set(sun.color);
    this.sun.intensity = sun.strength * (inside && !night ? 1.5 : 1);
    this.hemi.color.set(night ? 0x8fa2d6 : inside ? 0xfffaf2 : 0xe6f0fa);
    this.hemi.groundColor.set(night ? 0x2c2a35 : inside ? 0xd8c7ad : 0xb9ab8c);
    this.hemi.intensity = night ? 0.28 : inside ? 1.05 : 0.95;
    this.renderer.toneMappingExposure = night ? 1.25 : inside ? 1.12 : 1.08;
    this.lamps.forEach((lamp, i) => {
      const at = this.lights[i];
      lamp.visible = inside || night;
      lamp.intensity = at ? Math.min(34, 10 + at.reach * 1.3) * (night ? 1.5 : 0.45) : 0;
      if (at) { lamp.position.set(at.x, inside ? at.y - 1 : Math.max(4.5, at.y), at.z); lamp.distance = at.reach * 0.75 + 7; }
    });
    this.dirty = true;
  }

  /** Lights the rooms nearest to the visitor when the house has more rooms than lights. */
  lightNear(x: number, z: number) {
    if (this.lights.length <= ROOM_LIGHTS) return;
    const near = [...this.lights].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    if (near.slice(0, ROOM_LIGHTS).every(l => this.lights.indexOf(l) < ROOM_LIGHTS)) return;
    this.lights = near;
    this.light();
  }

  changed() { this.dirty = true; }
  shadowsChanged() { this.renderer.shadowMap.needsUpdate = true; this.dirty = true; }

  /** Draws a frame when needed. Returns whether it did. */
  frame(dt: number): boolean {
    this.camera.updateMatrixWorld();
    const now = performance.now();
    if (!this.dirty && this.seen.equals(this.camera.matrixWorld) && this.seenLens.equals(this.camera.projectionMatrix)) {
      this.times = [];
      if (this.unfinished && now - this.lastDraw > 160) this.draw(true);
      return false;
    }
    this.draw(this.quality === 2);
    this.lastDraw = now;
    this.watchSpeed(dt);
    return true;
  }

  private draw(contactShadows: boolean) {
    this.dirty = false;
    this.unfinished = !contactShadows && this.quality > 0;
    this.seen.copy(this.camera.matrixWorld);
    this.seenLens.copy(this.camera.projectionMatrix);
    this.shade.enabled = contactShadows;
    this.composer.render();
    if (!this.tags.children.length) return;
    const r = this.renderer;
    r.setRenderTarget(null);
    r.autoClear = false;
    r.render(this.tags, this.camera);
    r.autoClear = true;
  }

  private watchSpeed(dt: number) {
    if (this.quality === 0 || this.times.push(dt) < 30) return;
    const usual = this.times.slice(6).sort((a, b) => a - b)[12]; // the middle one, so a single hiccup does not count
    this.times = [];
    if (usual < (this.quality === 2 ? 0.036 : 0.05)) return;
    this.quality--;
    this.resize();
  }

  picture(): string {
    this.draw(true);
    return this.renderer.domElement.toDataURL('image/png');
  }

  dispose() {
    (this.scene.background as THREE.Texture | null)?.dispose();
    this.environment.dispose();
    this.shade.dispose();
    this.composer.dispose();
    disposeObject(this.scene);
    disposeObject(this.tags);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
