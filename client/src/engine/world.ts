// ============================================================================
// 3D world: renderer, camera rig, lights, post-processing, island terrain,
// water, scenery and pointer input. Game modes (village, battle) put their
// content in `world.root` and register input handlers.
// ============================================================================
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries as mergeRaw, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { MAP } from '../../../shared/data.ts';
import { SURF_U, withSurface } from './models.ts';

export const HALF = MAP / 2;
export const tw = (t: number) => t - HALF; // tile coordinate -> world coordinate
export const WATER_Y = -1.6;

type RGB = [number, number, number];
/** Colours for each island scenery (bought in the Shop). Ground colours are linear RGB multipliers. */
interface SceneLook {
  grass: number[]; sand: number[]; rock: number[]; path: number[];
  fol: Record<string, number>; water: [RGB, RGB, RGB, RGB];
  sky: [number, number, number]; fog: number; sun: number; sunI: number; hemi: [number, number]; hemiI: number; snow: number;
}
const SCENE_LOOKS: Record<string, SceneLook> = {
  tropical: {
    grass: [1, 1, 1], sand: [0.62, 0.5, 0.31], rock: [0.34, 0.32, 0.29], path: [0.36, 0.26, 0.15],
    fol: { pine: 0x2c6636, round: 0x4e9a3a, bush: 0x3f8a34, tuft: 0x5c9e3e, palm: 0x3f9440 },
    water: [[0.36, 0.84, 0.8], [0.07, 0.55, 0.68], [0.02, 0.24, 0.45], [0.95, 0.98, 1]],
    sky: [0x2f7fd8, 0x9ccdf2, 0xd9eefb], fog: 0xa9d4f0, sun: 0xfff0d8, sunI: 2.6, hemi: [0xd8ecff, 0x4a6a35], hemiI: 1.1, snow: 0,
  },
  autumn: {
    grass: [1.55, 0.95, 0.35], sand: [0.6, 0.48, 0.32], rock: [0.36, 0.31, 0.27], path: [0.38, 0.25, 0.13],
    fol: { pine: 0x3a5a2a, round: 0xc8641e, bush: 0xb5522a, tuft: 0xc8a040, palm: 0x8a8a30 },
    water: [[0.3, 0.72, 0.66], [0.08, 0.45, 0.5], [0.03, 0.2, 0.3], [0.98, 0.95, 0.88]],
    sky: [0x4a7fc0, 0xf0c890, 0xf8e2c0], fog: 0xe8d0b0, sun: 0xffd2a0, sunI: 2.4, hemi: [0xffe2c0, 0x6a4a2a], hemiI: 1.05, snow: 0,
  },
  twilight: {
    grass: [0.7, 0.85, 1.05], sand: [0.48, 0.4, 0.38], rock: [0.28, 0.26, 0.3], path: [0.3, 0.22, 0.18],
    fol: { pine: 0x23503a, round: 0x2f6a4a, bush: 0x2a5a3a, tuft: 0x3a6a4a, palm: 0x2f6a40 },
    water: [[0.25, 0.45, 0.85], [0.08, 0.2, 0.52], [0.02, 0.05, 0.2], [0.85, 0.8, 1]],
    sky: [0x231a4a, 0x8a4a9a, 0xf09a7a], fog: 0x6a4a7a, sun: 0xff9a6a, sunI: 1.7, hemi: [0x8a7aca, 0x2a2a40], hemiI: 0.95, snow: 0,
  },
  frozen: {
    grass: [1.7, 1.8, 2.0], sand: [0.78, 0.82, 0.88], rock: [0.42, 0.45, 0.5], path: [0.5, 0.48, 0.5],
    fol: { pine: 0x2a5a4a, round: 0x6a8a8a, bush: 0x5a7a7a, tuft: 0x9ab0b0, palm: 0x5a7a6a },
    water: [[0.6, 0.86, 0.95], [0.25, 0.55, 0.75], [0.05, 0.2, 0.4], [1, 1, 1]],
    sky: [0x6aa0d8, 0xd0e8f8, 0xf0f8ff], fog: 0xd8ecf8, sun: 0xf0f4ff, sunI: 2.2, hemi: [0xeaf4ff, 0x8090a0], hemiI: 1.15, snow: 0.75,
  },
  ember: {
    grass: [0.55, 0.5, 0.42], sand: [0.16, 0.14, 0.13], rock: [0.2, 0.18, 0.17], path: [0.25, 0.15, 0.1],
    fol: { pine: 0x2a3a2a, round: 0x4a4a2a, bush: 0x3a3a2a, tuft: 0x6a6a40, palm: 0x4a5a2a },
    water: [[1, 0.42, 0.08], [0.6, 0.1, 0.02], [0.12, 0.02, 0.02], [1, 0.8, 0.4]],
    sky: [0x3a2020, 0xb0603a, 0xe0a070], fog: 0x8a5a4a, sun: 0xffb080, sunI: 2.2, hemi: [0xffc0a0, 0x3a2a20], hemiI: 1.0, snow: 0,
  },
};
// merge parts that may mix indexed and non-indexed geometry
const mergeGeometries = (parts: THREE.BufferGeometry[]) => mergeRaw(parts.map(g => g.index ? g.toNonIndexed() : g));
const sstep = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export type Preset = 'low' | 'medium' | 'high' | 'ultra';
export type Quality = Preset | 'custom';
/** Graphics options. res scales the device pixel ratio; shadows 0-3 = off/low/medium/high; fps 0 = unlimited.
 *  auto: the game lowers the preset by itself when the frame rate drops. */
export interface Gfx { preset: Quality; res: number; shadows: number; bloom: boolean; aa: boolean; foliage: boolean; sky: boolean; fps: number; bright: number; detail: boolean; ao: boolean; auto: boolean }
export const GFX_PRESETS: Record<Preset, Omit<Gfx, 'preset' | 'bright' | 'auto'>> = {
  low: { res: 0.7, shadows: 0, bloom: false, aa: false, foliage: false, sky: false, fps: 30, detail: false, ao: false },
  medium: { res: 0.85, shadows: 1, bloom: true, aa: false, foliage: true, sky: true, fps: 60, detail: true, ao: false },
  high: { res: 1, shadows: 2, bloom: true, aa: true, foliage: true, sky: true, fps: 60, detail: true, ao: false },
  ultra: { res: 1.5, shadows: 3, bloom: true, aa: true, foliage: true, sky: true, fps: 0, detail: true, ao: true },
};
const PRESET_ORDER: Preset[] = ['ultra', 'high', 'medium', 'low'];
const COARSE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
/** A starting preset from what the device reports: phones and low-end machines start lighter. */
export function detectPreset(): Preset {
  const nav = navigator as any;
  const cores = nav.hardwareConcurrency || 4, mem = nav.deviceMemory || 4;
  if (COARSE) return cores <= 4 || mem <= 3 ? 'low' : 'medium';
  return cores <= 4 || mem <= 4 ? 'medium' : 'high';
}
const SHADOW_SIZES = [0, 1024, 2048, 4096];
function loadGfx(): Gfx {
  const def: Gfx = { preset: 'high', ...GFX_PRESETS.high, bright: 1, auto: true };
  try {
    const saved = JSON.parse(localStorage.getItem('ms.gfx') || 'null');
    if (saved && typeof saved === 'object') {
      // settings saved before the realism options existed: take them from the saved preset
      const p = (saved.preset in GFX_PRESETS ? saved.preset : 'high') as Preset;
      // a player who never picked settings by hand follows the current (lighter) presets
      if (saved.auto !== false && saved.preset in GFX_PRESETS) return { ...def, ...saved, ...GFX_PRESETS[p], auto: true };
      return { ...def, detail: GFX_PRESETS[p].detail, ao: GFX_PRESETS[p].ao, ...saved };
    }
  } catch { /* ignore a broken saved value */ }
  const old = localStorage.getItem('ms.quality') as Preset | null;
  const p: Preset = old && old in GFX_PRESETS ? old : detectPreset();
  return { ...def, preset: p, ...GFX_PRESETS[p] };
}
export interface Tile { x: number; y: number; fx: number; fy: number }
export interface InputHandler {
  press?(t: Tile, e: PointerEvent): boolean;      // return true to capture the drag
  drag?(t: Tile, e: PointerEvent): void;
  release?(t: Tile, e: PointerEvent): void;
  tap?(t: Tile, e: PointerEvent): void;
  hold?(t: Tile): boolean;                        // called repeatedly while held; return false to stop
  hover?(t: Tile): void;
  pick?(objs: THREE.Intersection[]): boolean;    // raycast hits on pickable objects (scenery)
}

function noise2(x: number, y: number) {
  const s = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return s - Math.floor(s);
}
function smoothNoise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = noise2(xi, yi), b = noise2(xi + 1, yi), c = noise2(xi, yi + 1), d = noise2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x: number, y: number) { return smoothNoise(x, y) * 0.55 + smoothNoise(x * 2.1, y * 2.1) * 0.3 + smoothNoise(x * 4.3, y * 4.3) * 0.15; }

export class World {
  el: HTMLElement;
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer | null = null;
  bloom: UnrealBloomPass | null = null;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  root = new THREE.Group();
  scenery = new THREE.Group();
  pickables: THREE.Object3D[] = [];
  quality: Quality = 'high';
  gfx: Gfx = loadGfx();
  private lastFrame = 0;
  /** A frame-rate cap for screens that barely move (the login background); 0 = none. */
  idleFps = 0;
  /** Called when automatic quality lowers the graphics. */
  onAutoQuality: ((preset: Quality) => void) | null = null;
  private perf = { t: 0, frames: 0, slow: 0, warm: 0 };
  cam = { x: 0, z: 2, dist: 46, yaw: Math.PI / 4, pitch: 0.95, tx: 0, tz: 2, tdist: 46, tyaw: Math.PI / 4 };
  limits = { min: 14, max: 78 };
  /** Pulls the camera back on narrow (portrait) screens so a whole base fits across the width. */
  viewK = 1;
  shakeAmt = 0;
  updaters = new Set<(dt: number, t: number) => void>();
  handler: InputHandler | null = null;
  grid: THREE.LineSegments;
  zoneMesh: THREE.Mesh;
  zoneTex: THREE.DataTexture;
  water: THREE.Mesh;
  ground: THREE.Mesh;
  trees: THREE.InstancedMesh[] = [];
  snowCaps: THREE.InstancedMesh | null = null;
  snow: THREE.Points | null = null;
  detail: THREE.Group | null = null;
  clouds: THREE.Mesh[] = [];
  birds: { g: THREE.Group; wl: THREE.Object3D; wr: THREE.Object3D; r: number; h: number; sp: number; ph: number }[] = [];
  timeU = { value: 0 };
  groundU = { uGrass: { value: new THREE.Vector3(1, 1, 1) }, uSand: { value: new THREE.Vector3(0.62, 0.5, 0.31) }, uRock: { value: new THREE.Vector3(0.34, 0.32, 0.29) }, uPath: { value: new THREE.Vector3(0.36, 0.26, 0.15) } };
  fol: Record<string, THREE.MeshStandardMaterial> = {};
  skyMat!: THREE.ShaderMaterial;
  sceneryId = 'tropical';
  sceneSnow = 0;
  private snowWanted = 0;
  hgrid = new Float32Array(1);
  hN = 2;
  hS = 1;
  hTex!: THREE.DataTexture;
  clock = new THREE.Clock();
  time = 0;
  fps = 60;
  private ray = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private pointers = new Map<number, { x: number; y: number; sx: number; sy: number; t: number }>();
  private mode: 'none' | 'pan' | 'capture' | 'pinch' | 'rotate' | 'hold' = 'none';
  private pinch0 = 0;
  private holdTimer = 0;
  private holdTile: Tile | null = null;
  private keys = new Set<string>();
  private lastHoldTick = 0;

  constructor(el: HTMLElement) {
    this.el = el;
    this.renderer = new THREE.WebGLRenderer({ antialias: this.gfx.aa || !this.gfx.bloom, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.5, 500);
    this.scene.fog = new THREE.Fog(0xa9d4f0, 110, 240);
    // soft image-based lighting so metal and glossy surfaces pick up reflections
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;
    pm.dispose();

    this.hemi = new THREE.HemisphereLight(0xd8ecff, 0x4a6a35, 1.1);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
    this.sun.position.set(-28, 52, 22);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = -38; sc.right = 38; sc.top = 38; sc.bottom = -38; sc.near = 10; sc.far = 140;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);
    this.scene.add(this.scenery, this.root);

    this.buildSky();
    this.ground = this.buildIsland();
    this.water = this.buildWater();
    this.buildTrees();
    this.grid = this.buildGrid();
    const zt = this.buildZone(); this.zoneMesh = zt.mesh; this.zoneTex = zt.tex;

    this.applyGfx({});
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.bindInput();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Apply graphics settings (a preset or individual options) and remember them. */
  applyGfx(change: Partial<Gfx>) {
    const g = Object.assign(this.gfx, change);
    localStorage.setItem('ms.gfx', JSON.stringify(g));
    this.quality = g.preset;
    this.renderer.setPixelRatio(Math.max(0.5, Math.min(window.devicePixelRatio || 1, COARSE ? 1.5 : 2) * g.res));
    this.perf.warm = performance.now() + 3000; // shaders recompile after a change: don't judge speed yet
    this.renderer.toneMappingExposure = 1.05 * g.bright;
    // shadows
    const on = g.shadows > 0;
    const ms = SHADOW_SIZES[g.shadows];
    let recompile = this.renderer.shadowMap.enabled !== on;
    this.renderer.shadowMap.enabled = on;
    if (on && this.sun.shadow.mapSize.x !== ms) { this.sun.shadow.mapSize.set(ms, ms); this.sun.shadow.map?.dispose(); (this.sun.shadow as any).map = null; recompile = true; }
    if (recompile) this.scene.traverse(o => { const m = (o as THREE.Mesh).material as THREE.Material; if (m) m.needsUpdate = true; });
    // scenery detail
    if (this.detail) this.detail.visible = g.foliage;
    SURF_U.value = g.detail ? 1 : 0;
    for (const c of this.clouds) c.visible = g.sky;
    for (const b of this.birds) b.g.visible = g.sky;
    // post-processing: bloom glow and multisampled anti-aliasing
    this.composer?.dispose();
    this.composer = null; this.bloom = null;
    if (g.bloom || g.aa || g.ao) {
      const size = this.renderer.getSize(new THREE.Vector2());
      const pr = this.renderer.getPixelRatio();
      const rt = new THREE.WebGLRenderTarget(size.x * pr, size.y * pr, { type: THREE.HalfFloatType, samples: g.aa ? (g.res > 1.2 ? 8 : 4) : 0 });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      if (g.ao) {
        // ambient occlusion: soft contact shadows where parts meet and buildings touch the ground
        const ao = new GTAOPass(this.scene, this.camera, size.x, size.y);
        ao.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.4, thickness: 1.2, scale: 1, samples: 12 });
        ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
        ao.blendIntensity = 0.85;
        this.composer.addPass(ao);
      }
      if (g.bloom) { this.bloom = new UnrealBloomPass(size, g.res > 1.2 ? 0.65 : 0.55, 0.45, 1.25); this.composer.addPass(this.bloom); }
      this.composer.addPass(new OutputPass());
    }
    this.resize();
  }

  /** A preset picked by the player: automatic quality stops changing it. */
  setQuality(p: Preset) { this.applyGfx({ preset: p, ...GFX_PRESETS[p], auto: false }); }
  /** Back to automatic quality, starting from the preset that suits this device. */
  setAuto() { const p = detectPreset(); this.applyGfx({ preset: p, ...GFX_PRESETS[p], auto: true }); }

  /** Count frames; after two slow 2.5 s windows in a row, step the graphics down. */
  private watchPerf(now: number, cap: number) {
    const p = this.perf;
    if (!this.gfx.auto) return;
    // first frame, back from a hidden tab, or the window is in the background (browsers slow those down on purpose)
    if (!p.t || now - this.lastFrame > 500 || document.hidden || !document.hasFocus()) { p.t = now; p.frames = 0; return; }
    p.frames++;
    const span = now - p.t;
    if (span < 2500) return;
    const fps = (p.frames * 1000) / span;
    p.t = now; p.frames = 0;
    if (now < p.warm) return;
    p.slow = fps < Math.min(cap, 60) * 0.75 ? p.slow + 1 : 0;
    if (p.slow >= 2) { p.slow = 0; this.lowerQuality(); }
  }
  private lowerQuality() {
    const i = PRESET_ORDER.indexOf(this.gfx.preset as Preset);
    if (i >= 0 && i < PRESET_ORDER.length - 1) { const n = PRESET_ORDER[i + 1]; this.applyGfx({ preset: n, ...GFX_PRESETS[n] }); }
    else if (this.gfx.res > 0.55) this.applyGfx({ res: Math.round((this.gfx.res - 0.1) * 100) / 100 });
    else return;
    this.onAutoQuality?.(this.gfx.preset);
  }

  resize() {
    const w = this.el.clientWidth || window.innerWidth, h = this.el.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.composer?.setSize(w, h);
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 50 : 32;
    this.camera.updateProjectionMatrix();
    const halfW = Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect; // horizontal half-view at distance 1
    this.viewK = Math.min(1.45, Math.max(1, 0.28 / halfW));
  }

  // ------------------------------------------------------------ scenery
  buildSky() {
    const geo = new THREE.SphereGeometry(300, 32, 16);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color(0x2f7fd8) }, mid: { value: new THREE.Color(0x9ccdf2) }, bot: { value: new THREE.Color(0xd9eefb) },
        sunDir: { value: this.sun.position.clone().normalize() },
      },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 bot; uniform vec3 sunDir; varying vec3 vP;
        void main(){
          float h = vP.y;
          vec3 c = h > 0.0 ? mix(mid, top, pow(h, 0.55)) : mix(mid, bot, min(1.0, -h * 4.0));
          float s = max(dot(vP, sunDir), 0.0);
          c += vec3(1.0, 0.92, 0.75) * (pow(s, 6.0) * 0.22 + pow(s, 64.0) * 0.5);
          c += vec3(1.0) * smoothstep(0.9993, 0.9997, s) * 1.6;
          c = mix(c, bot, smoothstep(0.18, 0.0, abs(h)) * 0.35);
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.skyMat = mat;
    this.scene.add(new THREE.Mesh(geo, mat));
  }

  buildIsland() {
    const R = 66, S = R * 2.2, N = 141;
    this.hN = N; this.hS = S;
    const geo = new THREE.PlaneGeometry(S, S, N - 1, N - 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    this.hgrid = new Float32Array(pos.count);
    const htex = new Uint8Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const inMap = Math.abs(x) < HALF + 0.5 && Math.abs(z) < HALF + 0.5;
      const edge = Math.max(Math.abs(x), Math.abs(z));
      const r = Math.sqrt(x * x + z * z) + (fbm(x * 0.05, z * 0.05) - 0.5) * 14;
      let y = 0;
      if (!inMap) {
        const out = Math.max(0, edge - HALF - 1);
        // rocky headlands keep their height to the sea and end in cliffs; elsewhere the land runs down to a beach
        const head = sstep(0.56, 0.7, fbm(x * 0.035 + 40, z * 0.035 - 12));
        y = Math.min(1, out / 6) * (fbm(x * 0.07 + 10, z * 0.07) * 3.2 - 0.3) + head * Math.min(1, out / 10) * 3;
        const beach = sstep(R - 17, R - 11, r) * (1 - head);
        let prof = -0.15 - Math.max(0, r - (R - 14)) * 0.11;
        if (r > R) prof -= (r - R) * 0.6;
        y = y * (1 - beach) + prof * beach;
        const cliff = sstep(R - 6, R - 3, r) * head;
        y = y * (1 - cliff) + (-3.5 - Math.max(0, r - R) * 0.6) * cliff;
      }
      pos.setY(i, y);
      this.hgrid[i] = y;
      htex[i] = Math.round(Math.min(1, Math.max(0, (y + 12) / 16)) * 255);
      const n = fbm(x * 0.12, z * 0.12);
      // linear colours: a rich meadow green that stays green after tone mapping
      if (inMap) c.setRGB(0.15 + n * 0.04, 0.33 + n * 0.06, 0.07 + n * 0.025);
      else c.setRGB(0.12 + n * 0.06, 0.3 + n * 0.08, 0.06 + n * 0.03);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    this.hTex = new THREE.DataTexture(htex, N, N, THREE.RedFormat, THREE.UnsignedByteType);
    this.hTex.magFilter = THREE.LinearFilter; this.hTex.minFilter = THREE.LinearFilter;
    this.hTex.needsUpdate = true;
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    mat.userData.snow = { value: 0 };
    const H = (HALF).toFixed(1);
    mat.onBeforeCompile = sh => {
      sh.uniforms.uSnow = mat.userData.snow;
      Object.assign(sh.uniforms, this.groundU);
      sh.uniforms.uTime = this.timeU;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGP;\nvarying vec3 vGN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n vGP = position; vGN = normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uSnow; uniform float uTime; uniform vec3 uGrass; uniform vec3 uSand; uniform vec3 uRock; uniform vec3 uPath; varying vec3 vGP; varying vec3 vGN;
float gH = 0.0;
float gh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gnz(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
 vec2 gp = vGP.xz;
 float n1 = gnz(gp * 0.3), n2 = gnz(gp * 1.6 + 7.0), n3 = gnz(gp * 5.0 - 3.0);
 vec3 col = diffuseColor.rgb * uGrass * (0.84 + n1 * 0.2 + n2 * 0.1 + n3 * 0.07);
 col = mix(col, col * vec3(1.15, 1.06, 0.62), smoothstep(0.62, 0.88, n1) * 0.45);      // sun-dried patches
 float edge = max(abs(gp.x), abs(gp.y));
 float e = edge + (n2 - 0.5) * 0.5;
 float path = smoothstep(${H} + 0.6, ${H} + 1.0, e) * (1.0 - smoothstep(${H} + 1.8, ${H} + 2.3, e));
 col = mix(col, uPath * (0.82 + n3 * 0.3), path * 0.8);              // trodden path round the base
 float slope = 1.0 - normalize(vGN).y;
 col = mix(col, uRock * (0.78 + n2 * 0.35), smoothstep(0.22, 0.42, slope)); // bare rock on steep ground
 float sandT = (1.0 - smoothstep(-0.7, -0.2, vGP.y + (n1 - 0.5) * 0.35)) * step(${H} + 3.0, edge);
 col = mix(col, uSand * (0.9 + n3 * 0.14), sandT * (1.0 - smoothstep(0.3, 0.5, slope)));
 col *= mix(1.0, 0.7, 1.0 - smoothstep(-1.8, -1.4, vGP.y));                            // wet sand at the waterline
 float sn = sin(gp.x * 0.21 + sin(gp.y * 0.17) * 2.0) * 0.5 + sin(gp.y * 0.33 - gp.x * 0.12) * 0.3 + sin((gp.x + gp.y) * 0.9) * 0.12;
 float cover = smoothstep(0.62 - uSnow * 0.9, 0.8 - uSnow * 0.9, sn + (n2 - 0.5) * 0.35) * smoothstep(0.75, 0.95, 1.0 - slope) * min(1.0, uSnow * 2.2) * 0.92 * step(-0.6, vGP.y);
 col = mix(col, vec3(0.93, 0.96, 1.0), cover);
 float lum = dot(col, vec3(0.3, 0.59, 0.11));
 col = mix(col, vec3(lum), 0.16);                                                       // a less candy-coloured green
 col *= mix(vec3(1.08, 1.02, 0.8), vec3(0.88, 1.0, 1.03), gnz(gp * 0.08 + 31.0));         // dry and lush areas
 float gfade = 1.0 - smoothstep(0.05, 0.3, length(fwidth(vGP)));
 float fine = gnz(gp * 14.0) * 0.6 + gnz(gp * 31.0) * 0.4;
 float meadow = (1.0 - path) * (1.0 - sandT) * (1.0 - cover) * (1.0 - smoothstep(0.22, 0.42, slope));
 col *= 1.0 + (fine - 0.5) * 0.24 * gfade * meadow;                                       // blade-scale variation
 float inside = 1.0 - step(${H} + 0.1, edge);
 col *= 1.0 + (step(0.5, fract((gp.x - gp.y) * 0.177)) - 0.5) * 0.07 * inside;            // mown lawn stripes in the base
 float bare = smoothstep(0.74, 0.82, gnz(gp * 0.22 + 13.0)) * meadow * (1.0 - inside);
 col = mix(col, uPath * (0.95 + n3 * 0.2), bare * 0.6);                                   // bare earth patches
 float peb = smoothstep(0.76, 0.86, gnz(gp * 9.0 + 5.0)) * path * gfade;
 col = mix(col, vec3(0.4, 0.38, 0.35) * (0.8 + n3 * 0.4), peb * 0.75);                    // gravel on the path
 gH = fine * gfade * meadow * 0.7 + peb * 0.9 + n2 * 0.35 + bare * gnz(gp * 6.0) * 0.5;
 col *= 1.0 - smoothstep(0.52, 0.78, gnz(gp * 0.035 + vec2(uTime * 0.05, uTime * 0.02))) * 0.22; // drifting cloud shadows
 diffuseColor.rgb = col;`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
 { vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition); float hx = dFdx(gH), hy = dFdy(gH);
   vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float det = dot(dpx, r1);
   normal = normalize(abs(det) * normal - sign(det) * (hx * r1 + hy * r2) * 0.05); }`);
    };
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    this.scenery.add(m);
    return m;
  }

  setSnow(amount: number) {
    this.snowWanted = amount;
    amount = Math.max(amount, this.sceneSnow);
    (this.ground.material as THREE.MeshStandardMaterial).userData.snow.value = amount;
    if (this.snowCaps) this.snowCaps.visible = amount > 0.05;
    if (amount > 0 && !this.snow) this.makeSnowfall();
    if (this.snow) this.snow.visible = amount > 0;
  }

  /** Re-colours the whole island: ground, foliage, sea, sky, fog and light. */
  setScenery(id: string) {
    const L = SCENE_LOOKS[id] ?? SCENE_LOOKS.tropical;
    this.sceneryId = id in SCENE_LOOKS ? id : 'tropical';
    const v3 = (u: { value: THREE.Vector3 }, a: number[]) => u.value.set(a[0], a[1], a[2]);
    v3(this.groundU.uGrass, L.grass); v3(this.groundU.uSand, L.sand); v3(this.groundU.uRock, L.rock); v3(this.groundU.uPath, L.path);
    for (const k in L.fol) this.fol[k]?.color.setHex(L.fol[k]);
    const wu = (this.water.material as THREE.ShaderMaterial).uniforms;
    wu.uShallow.value.setRGB(...L.water[0]); wu.uMid.value.setRGB(...L.water[1]); wu.uDeep.value.setRGB(...L.water[2]); wu.uFoam.value.setRGB(...L.water[3]);
    wu.fogColor.value.setHex(L.fog);
    wu.uSky.value.setHex(L.sky[1]);
    const su = this.skyMat.uniforms;
    su.top.value.setHex(L.sky[0]); su.mid.value.setHex(L.sky[1]); su.bot.value.setHex(L.sky[2]);
    (this.scene.fog as THREE.Fog).color.setHex(L.fog);
    this.sun.color.setHex(L.sun); this.sun.intensity = L.sunI;
    this.hemi.color.setHex(L.hemi[0]); this.hemi.groundColor.setHex(L.hemi[1]); this.hemi.intensity = L.hemiI;
    this.sceneSnow = L.snow;
    this.setSnow(this.snowWanted);
  }

  buildWater() {
    const geo = new THREE.PlaneGeometry(600, 600, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      transparent: true, fog: true,
      uniforms: {
        t: { value: 0 }, fogColor: { value: new THREE.Color(0xa9d4f0) }, fogNear: { value: 110 }, fogFar: { value: 240 },
        hmap: { value: this.hTex }, hS: { value: this.hS }, hN: { value: this.hN },
        sunDir: { value: this.sun.position.clone().normalize() }, uSky: { value: new THREE.Color(0x9ccdf2) },
        uShallow: { value: new THREE.Color(0.36, 0.84, 0.80) }, uMid: { value: new THREE.Color(0.07, 0.55, 0.68) }, uDeep: { value: new THREE.Color(0.02, 0.24, 0.45) }, uFoam: { value: new THREE.Color(0.95, 0.98, 1.0) },
      },
      vertexShader: `varying vec3 vW; varying float vFog; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vFog = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float t; uniform vec3 fogColor; uniform float fogNear; uniform float fogFar;
        uniform sampler2D hmap; uniform float hS; uniform float hN; uniform vec3 uShallow; uniform vec3 uMid; uniform vec3 uDeep; uniform vec3 uFoam; uniform vec3 sunDir; uniform vec3 uSky; varying vec3 vW; varying float vFog;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
        void main(){
          vec2 p = vW.xz;
          vec2 uv = (p + hS * 0.5) / hS;
          float g = -14.0;
          if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) g = texture2D(hmap, uv * (hN - 1.0) / hN + 0.5 / hN).r * 16.0 - 12.0;
          float depth = max(0.0, ${WATER_Y.toFixed(2)} - g);
          vec3 c = mix(uShallow, uMid, smoothstep(0.0, 1.6, depth));
          c = mix(c, uDeep, smoothstep(1.6, 8.0, depth));
          float w1 = n(p * 0.16 + vec2(t * 0.28, t * 0.15)), w2 = n(p * 0.5 - vec2(t * 0.22, -t * 0.18)), w3 = n(p * 1.4 + vec2(t * 0.5, t * 0.1));
          float w = w1 * 0.5 + w2 * 0.32 + w3 * 0.18;
          c *= 0.9 + w * 0.2;
          c += vec3(1.0, 0.97, 0.9) * smoothstep(0.85, 0.98, w) * 0.25;
          vec2 q = p * 0.5 - vec2(t * 0.22, -t * 0.18);
          float wx = n(q + vec2(0.35, 0.0)) - n(q - vec2(0.35, 0.0)) + (n(p * 1.4 + vec2(t * 0.5, t * 0.1) + vec2(0.2, 0.0)) - n(p * 1.4 + vec2(t * 0.5, t * 0.1) - vec2(0.2, 0.0))) * 0.4;
          float wz = n(q + vec2(0.0, 0.35)) - n(q - vec2(0.0, 0.35)) + (n(p * 1.4 + vec2(t * 0.5, t * 0.1) + vec2(0.0, 0.2)) - n(p * 1.4 + vec2(t * 0.5, t * 0.1) - vec2(0.0, 0.2))) * 0.4;
          vec3 nrm = normalize(vec3(-wx * 0.5, 1.0, -wz * 0.5));
          vec3 V = normalize(cameraPosition - vW);
          float fres = pow(1.0 - max(dot(nrm, V), 0.0), 4.0);
          c = mix(c, uSky, clamp(fres * 0.9 + 0.08, 0.0, 0.6) * smoothstep(0.2, 1.8, depth));   // sky reflected in deeper water
          c += vec3(1.0, 0.95, 0.82) * pow(max(dot(reflect(-V, nrm), sunDir), 0.0), 220.0) * 2.2; // sun glare
          float ca = abs(sin(n(p * 0.9 + t * 0.4) * 9.0));
          c += vec3(0.25, 0.3, 0.25) * (1.0 - ca) * (1.0 - smoothstep(0.2, 1.4, depth)) * 0.35;    // caustics in the shallows
          float lap = 0.18 + 0.12 * sin(t * 1.1 + p.x * 0.05 + p.y * 0.07);
          float band = 1.0 - smoothstep(lap * 0.5, lap + 0.05, depth);                              // foam lapping the beach
          float lines = smoothstep(0.75, 1.0, sin(depth * 7.0 + t * 1.8 - w2 * 2.0)) * (1.0 - smoothstep(0.15, 1.2, depth)); // swells rolling in
          float foam = clamp(band + lines * 0.7, 0.0, 1.0) * (0.55 + 0.45 * n(p * 2.2 + t * 0.3));
          c = mix(c, uFoam, foam);
          c *= 1.0 - smoothstep(0.52, 0.78, n(p * 0.035 + vec2(t * 0.05, t * 0.02))) * 0.18;       // cloud shadows
          float a = max(mix(0.45, 0.97, smoothstep(0.0, 2.2, depth)), foam);
          float f = smoothstep(fogNear, fogFar, vFog);
          gl_FragColor = vec4(mix(c, fogColor, f), mix(a, 1.0, f));
        }`,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.y = WATER_Y;
    this.scenery.add(m);
    return m;
  }

  // a material whose instances lean in the wind (vertices higher up move more)
  private swaying<T extends THREE.Material>(m: T, amount: number): T {
    const sway = { value: amount };
    m.onBeforeCompile = sh => {
      sh.uniforms.uTime = this.timeU;
      sh.uniforms.uSway = sway;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uSway;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
 vec3 ip = instanceMatrix[3].xyz;
 float sw = sin(uTime * 1.7 + ip.x * 0.35 + ip.z * 0.22) + sin(uTime * 2.9 + ip.x * 0.8) * 0.35;
 transformed.x += sw * uSway * max(0.0, position.y);
 transformed.z += sw * uSway * 0.6 * max(0.0, position.y);
#endif`);
    };
    if ((m as any).isMeshStandardMaterial && (m as any).vertexColors) withSurface(m as any, 'leaf');
    return m;
  }

  buildTrees() {
    let seed = 20260611;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const slopeAt = (x: number, z: number) => Math.abs(this.heightAt(x + 0.6, z) - this.heightAt(x - 0.6, z)) + Math.abs(this.heightAt(x, z + 0.6) - this.heightAt(x, z - 0.6));
    type P = { x: number; z: number; y: number; s: number; r: number };
    // scatter n points that satisfy ok(); y is the ground height
    const scatter = (n: number, tries: number, ok: (x: number, z: number, y: number) => boolean, s0: number, s1: number, cx = 0, cz = 0, spread = 130) => {
      const out: P[] = [];
      for (let i = 0; i < tries && out.length < n; i++) {
        const x = cx + (rnd() - 0.5) * spread, z = cz + (rnd() - 0.5) * spread;
        if (Math.max(Math.abs(x), Math.abs(z)) < HALF + 2.6) continue;
        const y = this.heightAt(x, z);
        if (!ok(x, z, y)) continue;
        out.push({ x, z, y, s: s0 + rnd() * (s1 - s0), r: rnd() * Math.PI * 2 });
      }
      return out;
    };
    const grass = (x: number, z: number, y: number) => y > -0.15 && slopeAt(x, z) < 0.9;
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    const mk = (g: THREE.BufferGeometry, m: THREE.Material, list: P[], opts: { yOff?: number; tint?: number; parent?: THREE.Object3D; shadow?: boolean; tilt?: number } = {}) => {
      const im = new THREE.InstancedMesh(g, m, Math.max(1, list.length));
      const col = new THREE.Color();
      list.forEach((p, i) => {
        e.set((rnd() - 0.5) * (opts.tilt ?? 0), p.r, (rnd() - 0.5) * (opts.tilt ?? 0)); q.setFromEuler(e);
        mtx.compose(v.set(p.x, p.y + (opts.yOff ?? 0), p.z), q, sc.set(p.s, p.s, p.s));
        im.setMatrixAt(i, mtx);
        if (opts.tint) { const k = opts.tint; col.setRGB(1 + (rnd() - 0.5) * k, 1 + (rnd() - 0.5) * k, 1 + (rnd() - 0.5) * k * 0.6); im.setColorAt(i, col); }
      });
      im.count = list.length;
      im.castShadow = opts.shadow ?? true; im.receiveShadow = true;
      (opts.parent ?? this.scenery).add(im);
      this.trees.push(im);
      return im;
    };
    this.detail = new THREE.Group();
    this.scenery.add(this.detail);

    // forest: pines and broadleaf trees in clumps on the higher ground
    const forest = scatter(340, 4000, (x, z, y) => grass(x, z, y) && fbm(x * 0.08, z * 0.08) > 0.42, 0.7, 1.5);
    const pine = forest.filter((_, i) => i % 5 < 3), round = forest.filter((_, i) => i % 5 >= 3);
    // Natural shapes: every part is pushed in and out by noise (seen from its own centre, so seams
    // stay closed), and a vertex colour darkens the inside and underside of crowns like real
    // self-shadowing foliage.
    const lumpy = (geo: THREE.BufferGeometry, amt: number, k: number, cx: number, cy: number, cz: number) => {
      const p = geo.attributes.position as THREE.BufferAttribute, v3 = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        v3.set(p.getX(i) - cx, p.getY(i) - cy, p.getZ(i) - cz);
        const d = (fbm(p.getX(i) * k + p.getY(i) * 0.7 + 3.1, p.getZ(i) * k - p.getY(i) * 0.9 + 1.7) - 0.5) * amt;
        const len = v3.length() || 1;
        v3.multiplyScalar((len + d) / len);
        p.setXYZ(i, v3.x + cx, v3.y + cy, v3.z + cz);
      }
      return geo;
    };
    const shade = (geo: THREE.BufferGeometry, f: (x: number, y: number, z: number) => number) => {
      const p = geo.attributes.position as THREE.BufferAttribute, col = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) { const b = Math.min(1.05, f(p.getX(i), p.getY(i), p.getZ(i))); col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = b; }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return geo;
    };
    // weld duplicate vertices so the noisy shapes shade smoothly
    const smooth = (geo: THREE.BufferGeometry) => { geo.deleteAttribute('uv'); geo.deleteAttribute('normal'); const g2 = mergeVertices(geo, 1e-3); g2.computeVertexNormals(); return g2; };
    const trunkG = new THREE.CylinderGeometry(0.09, 0.2, 1.3, 7).translate(0, 0.65, 0);
    const pineParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) { const r = 1.05 - i * 0.16, h = 1.0 - i * 0.07, y = 1.1 + i * 0.4; pineParts.push(lumpy(new THREE.ConeGeometry(r, h, 16, 3).toNonIndexed().translate(0, y, 0), 0.34, 5.2, 0, y + h * 0.1, 0)); }
    const pineG = smooth(mergeGeometries(pineParts));
    shade(pineG, (x, y, z) => 0.5 + 0.5 * Math.min(1, Math.hypot(x, z) / Math.max(0.15, 1.05 - (y - 1.0) * 0.36)) + (y - 1.2) * 0.04);
    const crowns: [number, number, number, number][] = [[0, 1.85, 0, 0.7], [0.5, 1.62, 0.2, 0.5], [-0.42, 2.15, -0.2, 0.5], [0.14, 2.42, 0.34, 0.42], [-0.34, 1.56, 0.4, 0.44], [0.36, 2.2, -0.36, 0.4], [-0.5, 1.8, -0.3, 0.38]];
    const roundG = smooth(mergeGeometries(crowns.map(([x, y, z, r]) => lumpy(new THREE.IcosahedronGeometry(r, 3).translate(x, y, z), r * 0.6, 4.4, x, y, z))));
    shade(roundG, (x, y, z) => 0.45 + 0.55 * Math.min(1, Math.hypot(x, y - 1.9, z) / 1.05) + Math.max(0, y - 2.0) * 0.1);
    const trunkM = withSurface(new THREE.MeshStandardMaterial({ color: 0x4e3a2c, roughness: 1 }), 'rough'); // bark
    mk(trunkG, trunkM, [...pine, ...round]);
    mk(pineG, (this.fol.pine = this.swaying(new THREE.MeshStandardMaterial({ color: 0x2a5a30, roughness: 0.9, vertexColors: true }), 0.025)), pine, { tint: 0.25 });
    mk(roundG, (this.fol.round = this.swaying(new THREE.MeshStandardMaterial({ color: 0x4a8a36, roughness: 0.88, vertexColors: true }), 0.03)), round, { tint: 0.3 });
    const capG = new THREE.ConeGeometry(0.55, 0.85, 8).translate(0, 3.05, 0);
    this.snowCaps = mk(capG, new THREE.MeshStandardMaterial({ color: 0xf4f8ff, roughness: 0.8, flatShading: true }), pine);
    this.snowCaps.visible = false;

    // rocks: a few in the meadows, boulders along the cliffs and the shore
    // boulders: a noisy, flattened sphere with weathered grey stone and moss on the top faces
    const rockM = withSurface(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, vertexColors: true }), 'rough');
    const rockG = smooth(lumpy(new THREE.IcosahedronGeometry(0.7, 3), 0.55, 1.9, 0, 0, 0));
    { const p = rockG.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) p.setY(i, Math.max(-0.18, p.getY(i) * 0.66)); rockG.computeVertexNormals(); }
    { const p = rockG.attributes.position as THREE.BufferAttribute, nrm = rockG.attributes.normal as THREE.BufferAttribute, col = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), nz = fbm(x * 3 + 5, z * 3 + y * 2);
        const moss = sstep(0.55, 0.85, nrm.getY(i) + (nz - 0.5) * 0.7);
        const g = 0.42 + nz * 0.22 - Math.max(0, -y) * 0.3;
        col[i * 3] = g * (1 - moss) + 0.2 * moss; col[i * 3 + 1] = g * 0.97 * (1 - moss) + 0.27 * moss; col[i * 3 + 2] = g * 0.92 * (1 - moss) + 0.11 * moss;
      }
      rockG.setAttribute('color', new THREE.BufferAttribute(col, 3)); }
    const rocks = [
      ...scatter(70, 1500, (x, z, y) => y > -0.1 && fbm(x * 0.2 + 5, z * 0.2) > 0.6, 0.4, 1.1),
      ...scatter(90, 3000, (x, z, y) => y < -0.6 && y > -2.6 && slopeAt(x, z) > 0.5, 0.8, 2.2),
      ...scatter(40, 2000, (x, z, y) => y < -1.3 && y > -2.2, 0.3, 0.9),
    ];
    mk(rockG, rockM, rocks, { tint: 0.2, tilt: 0.6 });

    // bushes: scattered, plus a hedge line just outside the path round the base
    const bushG = smooth(lumpy(new THREE.IcosahedronGeometry(0.55, 3), 0.3, 3.4, 0, 0, 0).scale(1, 0.72, 1).translate(0, 0.3, 0));
    shade(bushG, (x, y, z) => 0.5 + 0.5 * Math.min(1, (y + 0.05) / 0.62) * 0.7 + Math.min(1, Math.hypot(x, z) / 0.55) * 0.3);
    const bushes = [
      ...scatter(160, 3000, (x, z, y) => grass(x, z, y), 0.6, 1.3),
      ...scatter(90, 3000, (x, z, y) => { const e2 = Math.max(Math.abs(x), Math.abs(z)); return e2 > HALF + 2.8 && e2 < HALF + 4.5 && grass(x, z, y) && fbm(x * 0.3, z * 0.3) > 0.45; }, 0.6, 1.1, 0, 0, HALF * 2 + 10),
    ];
    mk(bushG, (this.fol.bush = this.swaying(new THREE.MeshStandardMaterial({ color: 0x3d7a32, roughness: 0.9, vertexColors: true }), 0.04)), bushes, { tint: 0.35 });

    // grass tufts and flowers (hidden on low quality)
    const tuftG = mergeGeometries([
      new THREE.ConeGeometry(0.05, 0.5, 3).translate(0, 0.25, 0),
      new THREE.ConeGeometry(0.045, 0.4, 3).rotateZ(0.35).translate(0.08, 0.18, 0.03),
      new THREE.ConeGeometry(0.045, 0.42, 3).rotateZ(-0.3).rotateY(1.9).translate(-0.06, 0.19, -0.05),
    ]);
    const tufts: P[] = [];
    for (const c of scatter(420, 6000, grass, 1, 1)) for (let k = 0; k < 5; k++) {
      const x = c.x + (rnd() - 0.5) * 1.6, z = c.z + (rnd() - 0.5) * 1.6;
      if (Math.max(Math.abs(x), Math.abs(z)) < HALF + 2.6) continue;
      tufts.push({ x, z, y: this.heightAt(x, z), s: 0.7 + rnd() * 0.7, r: rnd() * 6.3 });
    }
    mk(tuftG, (this.fol.tuft = this.swaying(new THREE.MeshStandardMaterial({ color: 0x5c9e3e, roughness: 0.9 }), 0.16)), tufts, { tint: 0.35, parent: this.detail, shadow: false });
    const flowerG = new THREE.IcosahedronGeometry(0.075, 0).translate(0, 0.2, 0);
    const petals = [0xffffff, 0xffd84a, 0xff8fb5, 0xb08cff, 0xff6a3d];
    petals.forEach((pc, k) => {
      const list: P[] = [];
      for (const c of scatter(18, 1500, (x, z, y) => grass(x, z, y) && fbm(x * 0.15 + k * 9, z * 0.15) > 0.5, 1, 1)) for (let j = 0; j < 9; j++) {
        const x = c.x + (rnd() - 0.5) * 2.2, z = c.z + (rnd() - 0.5) * 2.2;
        if (Math.max(Math.abs(x), Math.abs(z)) < HALF + 2.6) continue;
        list.push({ x, z, y: this.heightAt(x, z), s: 0.8 + rnd() * 0.6, r: 0 });
      }
      mk(flowerG, this.swaying(new THREE.MeshStandardMaterial({ color: pc, roughness: 0.6 }), 0.2), list, { parent: this.detail, shadow: false });
    });

    // palms on the beach
    const trunkParts: THREE.BufferGeometry[] = [];
    const top = new THREE.Vector3();
    for (let i = 0; i < 6; i++) {
      const a = 0.07 * i;
      trunkParts.push(new THREE.CylinderGeometry(0.13 - i * 0.012, 0.17 - i * 0.012, 0.78, 6).translate(0, 0.39, 0).rotateZ(-a).translate(top.x, top.y, 0));
      top.x += Math.sin(a) * 0.72; top.y += Math.cos(a) * 0.72;
    }
    for (let i = 0; i < 3; i++) trunkParts.push(new THREE.IcosahedronGeometry(0.1, 0).translate(top.x + Math.cos(i * 2.1) * 0.14, top.y - 0.12, Math.sin(i * 2.1) * 0.14));
    const palmTrunkG = mergeGeometries(trunkParts);
    const fronds: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 8; k++) fronds.push(new THREE.ConeGeometry(0.24, 2.0, 4).scale(1, 1, 0.22).translate(0, 1.0, 0).rotateZ(-(Math.PI / 2 + 0.25 + (k % 2) * 0.2)).rotateY(k * Math.PI / 4 + (k % 3) * 0.15).translate(top.x, top.y, 0));
    const palmLeafG = mergeGeometries(fronds);
    const palms = scatter(30, 5000, (x, z, y) => y < -0.3 && y > -1.15 && slopeAt(x, z) < 0.7, 0.9, 1.35);
    mk(palmTrunkG, new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 1, flatShading: true }), palms);
    mk(palmLeafG, (this.fol.palm = this.swaying(new THREE.MeshStandardMaterial({ color: 0x3f9440, roughness: 0.8, flatShading: true, side: THREE.DoubleSide }), 0.02)), palms, { tint: 0.25 });

    this.buildSkyLife();
  }

  // clouds high above and seabirds circling the island
  buildSkyLife() {
    const cloudM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xb8c8d8, emissiveIntensity: 0.4 });
    let seed = 77;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 12; i++) {
      const parts: THREE.BufferGeometry[] = [];
      const n = 5 + Math.floor(rnd() * 4);
      for (let k = 0; k < n; k++) {
        const s = 3 + rnd() * 4;
        parts.push(new THREE.IcosahedronGeometry(1, 2).scale(s * 1.3, s * 0.7, s).translate((k - n / 2) * 3.4 + rnd() * 2, rnd() * 2, (rnd() - 0.5) * 5));
      }
      const m = new THREE.Mesh(mergeGeometries(parts), cloudM);
      const a = rnd() * Math.PI * 2, d = 80 + rnd() * 120;
      m.position.set(Math.cos(a) * d, 62 + rnd() * 14, Math.sin(a) * d);
      this.clouds.push(m);
      this.scenery.add(m);
    }
    const birdM = new THREE.MeshStandardMaterial({ color: 0xeef1f4, roughness: 0.8, side: THREE.DoubleSide });
    const tipM = new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.8, side: THREE.DoubleSide });
    const wing = new THREE.BufferGeometry();
    wing.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.12, 0, 0, -0.14, 0.55, 0.02, -0.04, 0.55, 0.02, -0.04, 0, 0, -0.14, 0.62, 0.02, -0.12], 3));
    wing.computeVertexNormals();
    const tip = new THREE.BufferGeometry();
    tip.setAttribute('position', new THREE.Float32BufferAttribute([0.55, 0.02, -0.04, 0.62, 0.02, -0.12, 0.85, 0.0, -0.13], 3));
    tip.computeVertexNormals();
    const body = new THREE.ConeGeometry(0.07, 0.42, 5).rotateX(Math.PI / 2);
    for (let i = 0; i < 7; i++) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(body, birdM));
      const mkWing = (side: number) => {
        const w = new THREE.Group();
        w.add(new THREE.Mesh(wing, birdM), new THREE.Mesh(tip, tipM));
        w.scale.x = side;
        g.add(w);
        return w;
      };
      const wl = mkWing(-1), wr = mkWing(1);
      g.traverse(o => { o.castShadow = true; });
      g.scale.setScalar(1.4);
      this.birds.push({ g, wl, wr, r: 18 + rnd() * 34, h: 13 + rnd() * 8, sp: (0.08 + rnd() * 0.08) * (rnd() < 0.5 ? -1 : 1), ph: rnd() * 100 });
      this.scenery.add(g);
    }
  }

  tickScenery(dt: number, t: number) {
    this.timeU.value = t;
    for (const c of this.clouds) { c.position.x += dt * 1.4; if (c.position.x > 210) c.position.x -= 420; }
    for (const b of this.birds) {
      const a = t * b.sp + b.ph;
      b.g.position.set(Math.cos(a) * b.r, b.h + Math.sin(t * 0.7 + b.ph) * 1.5, Math.sin(a) * b.r);
      b.g.rotation.y = b.sp > 0 ? -a : Math.PI - a;
      b.g.rotation.z = -Math.sign(b.sp) * 0.25;
      const glide = Math.sin(t * 0.45 + b.ph) > 0.2;
      const flap = glide ? 0.08 + Math.sin(t * 2 + b.ph) * 0.05 : Math.sin(t * 9 + b.ph) * 0.65;
      b.wr.rotation.z = flap; b.wl.rotation.z = -flap;
    }
  }

  heightAt(x: number, z: number): number {
    const N = this.hN, S = this.hS, g = this.hgrid;
    const fx = (x + S / 2) / S * (N - 1), fz = (z + S / 2) / S * (N - 1);
    if (!(fx >= 0 && fz >= 0 && fx < N - 1 && fz < N - 1)) return -8;
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, w = fz - j;
    const a = g[j * N + i], b = g[j * N + i + 1], c = g[(j + 1) * N + i], d = g[(j + 1) * N + i + 1];
    return (a * (1 - u) + b * u) * (1 - w) + (c * (1 - u) + d * u) * w;
  }

  makeSnowfall() {
    const n = 2500;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 120; pos[i * 3 + 1] = Math.random() * 40; pos[i * 3 + 2] = (Math.random() - 0.5) * 120; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const m = new THREE.PointsMaterial({ color: 0xffffff, size: 0.18, transparent: true, opacity: 0.85, depthWrite: false });
    this.snow = new THREE.Points(g, m);
    this.scene.add(this.snow);
    this.updaters.add(dt => {
      if (!this.snow?.visible) return;
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < n; i++) {
        let y = p.getY(i) - dt * (1.5 + (i % 7) * 0.2);
        if (y < 0) y += 40;
        p.setY(i, y);
        p.setX(i, p.getX(i) + Math.sin(this.time + i) * dt * 0.3);
      }
      p.needsUpdate = true;
    });
  }

  buildGrid() {
    const pts: number[] = [];
    for (let i = 3; i <= MAP - 3; i++) {
      pts.push(tw(i), 0.03, tw(3), tw(i), 0.03, tw(MAP - 3));
      pts.push(tw(3), 0.03, tw(i), tw(MAP - 3), 0.03, tw(i));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x1a2a3a, transparent: true, opacity: 0.22, depthWrite: false }));
    l.visible = false;
    this.scene.add(l);
    return l;
  }

  buildZone() {
    const data = new Uint8Array(MAP * MAP * 4);
    const tex = new THREE.DataTexture(data, MAP, MAP, THREE.RGBAFormat);
    tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    const g = new THREE.PlaneGeometry(MAP, MAP);
    g.rotateX(-Math.PI / 2);
    // flip so tile (x,y) maps to texel (x,y)
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.55 }));
    mesh.position.y = 0.04;
    mesh.visible = false;
    mesh.renderOrder = 2;
    this.scene.add(mesh);
    return { mesh, tex };
  }
  setZone(blocked: Uint8Array | null) {
    if (!blocked) { this.zoneMesh.visible = false; return; }
    const d = this.zoneTex.image.data as Uint8Array;
    for (let i = 0; i < MAP * MAP; i++) {
      const on = blocked[i];
      d[i * 4] = 255; d[i * 4 + 1] = 40; d[i * 4 + 2] = 40; d[i * 4 + 3] = on ? 110 : 0;
    }
    this.zoneTex.needsUpdate = true;
    this.zoneMesh.visible = true;
  }

  // ------------------------------------------------------------ camera
  clearRoot() {
    for (const c of [...this.root.children]) { this.root.remove(c); disposeDeep(c); }
    this.pickables = this.pickables.filter(p => p.parent && isDescendant(p, this.scenery));
  }
  focus(x: number, z: number, dist?: number) { this.cam.tx = x; this.cam.tz = z; if (dist) this.cam.tdist = dist; }
  shake(a: number) { this.shakeAmt = Math.min(1.2, this.shakeAmt + a); }
  /** A short zoom-in punch for big moments (hero abilities, the Command Core falling). */
  zoomKick = 0;
  punch(a: number) { this.zoomKick = Math.min(0.22, this.zoomKick + a); }

  updateCamera(dt: number) {
    const c = this.cam;
    const k = 1 - Math.pow(0.0001, dt);
    const ks = 1 - Math.pow(0.002, dt);
    const sp = c.dist * 0.9 * dt;
    if (this.keys.size) {
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      let mx = 0, mz = 0;
      if (this.keys.has('w') || this.keys.has('arrowup')) { mx -= fx; mz -= fz; }
      if (this.keys.has('s') || this.keys.has('arrowdown')) { mx += fx; mz += fz; }
      if (this.keys.has('a') || this.keys.has('arrowleft')) { mx -= fz; mz += fx; }
      if (this.keys.has('d') || this.keys.has('arrowright')) { mx += fz; mz -= fx; }
      c.tx += mx * sp; c.tz += mz * sp;
      if (this.keys.has('q')) c.tyaw += dt * 1.5;
      if (this.keys.has('e')) c.tyaw -= dt * 1.5;
    }
    c.tx = Math.max(-34, Math.min(34, c.tx)); c.tz = Math.max(-34, Math.min(34, c.tz));
    c.tdist = Math.max(this.limits.min, Math.min(this.limits.max, c.tdist));
    c.x += (c.tx - c.x) * ks; c.z += (c.tz - c.z) * ks;
    c.dist += (c.tdist - c.dist) * k; c.yaw += (c.tyaw - c.yaw) * k;
    const pitch = c.pitch + (c.dist - 40) * 0.0035;
    this.zoomKick *= Math.pow(0.12, dt);
    const dist = c.dist * this.viewK * (1 - this.zoomKick);
    const h = Math.sin(pitch) * dist, r = Math.cos(pitch) * dist;
    let sx = 0, sy = 0;
    if (this.shakeAmt > 0.001) { sx = (Math.random() - 0.5) * this.shakeAmt * 0.6; sy = (Math.random() - 0.5) * this.shakeAmt * 0.6; this.shakeAmt *= Math.pow(0.02, dt); }
    this.camera.position.set(c.x + Math.sin(c.yaw) * r + sx, h + sy, c.z + Math.cos(c.yaw) * r);
    this.camera.lookAt(c.x + sx * 0.5, 0, c.z);
    this.sun.position.set(c.x - 28, 52, c.z + 22);
    this.sun.target.position.set(c.x, 0, c.z);
  }

  frame() {
    const t0 = performance.now();
    const cap = Math.min(this.gfx.fps || Infinity, this.idleFps || Infinity);
    if (cap < Infinity && t0 - this.lastFrame < 1000 / cap - 2) return; // FPS limit
    this.watchPerf(t0, cap);
    this.lastFrame = t0;
    const dt = Math.min(0.05, this.clock.getDelta());
    this.time += dt;
    this.fps = this.fps * 0.95 + (1 / Math.max(dt, 0.001)) * 0.05;
    this.updateCamera(dt);
    this.tickScenery(dt, this.time);
    (this.water.material as THREE.ShaderMaterial).uniforms.t.value = this.time;
    if (this.holdTile && this.mode === 'hold' && this.handler?.hold && performance.now() - this.lastHoldTick > 110) {
      this.lastHoldTick = performance.now();
      if (!this.handler.hold(this.holdTile)) this.mode = 'pan';
    }
    for (const u of this.updaters) u(dt, this.time);
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }

  // ------------------------------------------------------------ picking & projection
  tileAt(cx: number, cy: number): Tile | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(v, this.camera);
    const p = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(this.plane, p)) return null;
    const fx = p.x + HALF, fy = p.z + HALF;
    return { x: Math.floor(fx), y: Math.floor(fy), fx, fy };
  }
  pickObjects(cx: number, cy: number) {
    if (!this.pickables.length) return [];
    const r = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(v, this.camera);
    return this.ray.intersectObjects(this.pickables, true);
  }
  project(x: number, y: number, z: number): { x: number; y: number; vis: boolean } {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: (v.x * 0.5 + 0.5) * r.width + r.left, y: (-v.y * 0.5 + 0.5) * r.height + r.top, vis: v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2 };
  }

  // ------------------------------------------------------------ input
  bindInput() {
    const c = this.renderer.domElement;
    c.style.touchAction = 'none';
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointerdown', e => {
      c.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() });
      if (this.pointers.size === 2) {
        this.mode = 'pinch';
        const [a, b] = [...this.pointers.values()];
        this.pinch0 = Math.hypot(a.x - b.x, a.y - b.y);
        clearTimeout(this.holdTimer);
        return;
      }
      if (e.button === 2) { this.mode = 'rotate'; return; }
      const t = this.tileAt(e.clientX, e.clientY);
      this.mode = 'none';
      if (t && this.handler?.press?.(t, e)) { this.mode = 'capture'; return; }
      if (t && this.handler?.hold) {
        this.holdTile = t;
        clearTimeout(this.holdTimer);
        this.holdTimer = window.setTimeout(() => {
          if (this.mode === 'none' && this.holdTile) { this.mode = 'hold'; this.lastHoldTick = 0; }
        }, 260);
      }
    });
    c.addEventListener('pointermove', e => {
      const p = this.pointers.get(e.pointerId);
      if (!p) { const t = this.tileAt(e.clientX, e.clientY); if (t) this.handler?.hover?.(t); return; }
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (this.mode === 'pinch' && this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinch0 > 0) this.cam.tdist *= this.pinch0 / d;
        this.pinch0 = d;
        return;
      }
      if (this.mode === 'capture') { const t = this.tileAt(e.clientX, e.clientY); if (t) this.handler?.drag?.(t, e); return; }
      if (this.mode === 'rotate') { this.cam.tyaw -= dx * 0.006; return; }
      if (this.mode === 'hold') { const t = this.tileAt(e.clientX, e.clientY); if (t) this.holdTile = t; return; }
      if (this.mode === 'none' && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 8) { this.mode = 'pan'; clearTimeout(this.holdTimer); }
      if (this.mode === 'pan') {
        const s = this.cam.dist * this.viewK * 0.0021 * (this.camera.fov / 32);
        const fx = Math.sin(this.cam.yaw), fz = Math.cos(this.cam.yaw);
        this.cam.tx -= (dx * fz + dy * fx) * s * 1.0;
        this.cam.tz -= (-dx * fx + dy * fz) * s * 1.0;
      }
    });
    const up = (e: PointerEvent) => {
      const p = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      clearTimeout(this.holdTimer);
      if (!p) return;
      const t = this.tileAt(e.clientX, e.clientY);
      if (this.mode === 'capture') { if (t) this.handler?.release?.(t, e); }
      else if (this.mode === 'none' && e.type === 'pointerup') {
        const hits = this.pickObjects(e.clientX, e.clientY);
        if (!(hits.length && this.handler?.pick?.(hits)) && t) this.handler?.tap?.(t, e);
      }
      if (this.pointers.size === 0) { this.mode = 'none'; this.holdTile = null; }
      else if (this.mode === 'pinch') this.mode = 'pan';
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', e => { e.preventDefault(); this.cam.tdist *= Math.pow(1.0015, e.deltaY); }, { passive: false });
    window.addEventListener('keydown', e => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if (k === '+' || k === '=') this.cam.tdist *= 0.85;
      else if (k === '-') this.cam.tdist *= 1.15;
      else this.keys.add(k);
    });
    window.addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());
  }
}

export function isDescendant(o: THREE.Object3D, root: THREE.Object3D) { let p: THREE.Object3D | null = o; while (p) { if (p === root) return true; p = p.parent; } return false; }
export function disposeDeep(o: THREE.Object3D) {
  o.traverse(c => {
    const m = c as THREE.Mesh;
    if ((m as any).isInstancedMesh) (m as any).dispose?.();
    if (m.geometry && !(m.geometry as any).userData?.shared) m.geometry.dispose();
  });
}
