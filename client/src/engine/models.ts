// ============================================================================
// Procedural low-poly 3D models for every building, troop, robot, pet and
// guardian. Built from shared geometries + cached PBR materials. Moving parts
// are exposed through `userData.rig` so the game can animate them.
// ============================================================================
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BUILDINGS, SKINS, HEROES } from '../../../shared/data.ts';

const shared = <T extends THREE.BufferGeometry>(g: T): T => { g.userData.shared = true; return g; };
export const G = {
  box: shared(new THREE.BoxGeometry(1, 1, 1)),
  rbox: shared(new RoundedBoxGeometry(1, 1, 1, 2, 0.12)),
  cyl: shared(new THREE.CylinderGeometry(0.5, 0.5, 1, 22)),
  cyl8: shared(new THREE.CylinderGeometry(0.5, 0.5, 1, 8)),
  cyl6: shared(new THREE.CylinderGeometry(0.5, 0.5, 1, 6)),
  taper: shared(new THREE.CylinderGeometry(0.36, 0.5, 1, 12)),
  cone: shared(new THREE.ConeGeometry(0.5, 1, 16)),
  cone6: shared(new THREE.ConeGeometry(0.5, 1, 6)),
  cone4: shared(new THREE.ConeGeometry(0.5, 1, 4)),
  sph: shared(new THREE.SphereGeometry(0.5, 22, 16)),
  sphLo: shared(new THREE.SphereGeometry(0.5, 10, 8)),
  hemi: shared(new THREE.SphereGeometry(0.5, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2)),
  torus: shared(new THREE.TorusGeometry(0.5, 0.07, 8, 28)),
  torusFat: shared(new THREE.TorusGeometry(0.5, 0.2, 8, 20)),
  ico: shared(new THREE.IcosahedronGeometry(0.5, 1)),
  oct: shared(new THREE.OctahedronGeometry(0.5, 0)),
  dodec: shared(new THREE.DodecahedronGeometry(0.5, 0)),
  capsule: shared(new THREE.CapsuleGeometry(0.5, 1, 6, 14)),
  halfCyl: shared(new THREE.CylinderGeometry(0.5, 0.5, 1, 18, 1, false, 0, Math.PI)),
  plane: shared(new THREE.PlaneGeometry(1, 1)),
  tri: shared((() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0.2, 0.15, 0, 1], 3)); g.computeVertexNormals(); return g; })()),
};

// ---------------------------------------------------------------- realistic surfaces
// Every solid material gets procedural surface detail computed in the shader, so it needs no
// textures and never stretches on scaled parts: metal gets panel seams, rivets, scratches and
// grime; paint chips at the edges; concrete gets formwork lines and stains; stone becomes
// masonry blocks; wood gets planks and grain. Detail fades out with distance to avoid shimmer.
export const SURF_U = { value: 1 }; // 0 turns the detail off (Low graphics)
export type Surf = 'none' | 'metal' | 'paint' | 'concrete' | 'masonry' | 'wood' | 'rough' | 'fabric' | 'ceramic' | 'leaf';
const SURF_ID: Record<Surf, number> = { none: 0, metal: 1, paint: 2, concrete: 3, masonry: 4, wood: 5, rough: 6, fabric: 7, ceramic: 8, leaf: 9 };
const SURF_VERT = `
 vec3 sScale = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
#ifdef USE_INSTANCING
 sScale *= vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
 vSP = position * sScale + instanceMatrix[3].xyz * 0.37;
 vSY = (modelMatrix * instanceMatrix * vec4(position, 1.0)).y;
#else
 vSP = position * sScale;
 vSY = (modelMatrix * vec4(position, 1.0)).y;
#endif
 vSN = normal;`;
const SURF_FRAG_HEAD = `
#ifndef SURF_BUMP
#define SURF_BUMP 0.012
#endif
uniform float uDetail; varying vec3 vSP; varying vec3 vSN; varying float vSY;
float sH = 0.0, sRough = 0.0, sMetal = 0.0;
float sh1(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float sn3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(sh1(i), sh1(i + vec3(1,0,0)), f.x), mix(sh1(i + vec3(0,1,0)), sh1(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(sh1(i + vec3(0,0,1)), sh1(i + vec3(1,0,1)), f.x), mix(sh1(i + vec3(0,1,1)), sh1(i + vec3(1,1,1)), f.x), f.y), f.z); }
float sfbm(vec3 p){ return sn3(p) * 0.55 + sn3(p * 2.03 + 3.1) * 0.28 + sn3(p * 4.11 - 1.7) * 0.17; }
vec2 sUV(vec3 p, vec3 n){ vec3 a = abs(n); return a.x > a.y && a.x > a.z ? p.zy : (a.y > a.z ? p.xz : p.xy); }
float sLine(float d, float w){ float fw = fwidth(d) + 1e-5; return 1.0 - smoothstep(w - fw, w + fw, d); }
float sGrid(vec2 uv, vec2 size, float w, out vec2 cellId, out vec2 local){
  vec2 c = uv / size; cellId = floor(c); vec2 f = fract(c); local = f;
  vec2 d = (0.5 - abs(f - 0.5)) * size; return sLine(min(d.x, d.y), w); }`;
const SURF_FRAG_BODY = `
if (uDetail > 0.5) {
  vec3 sp = vSP; vec3 snn = normalize(vSN);
  vec2 uv = sUV(sp, snn);
  float px = length(fwidth(sp));
  float fade = 1.0 - smoothstep(0.035, 0.11, px);
  float big = sfbm(sp * 1.4);
  float grime = smoothstep(0.38, 0.9, big);
  float low = 1.0 - smoothstep(0.0, 0.55, vSY);
  float edge = clamp((1.0 - max(abs(snn.y), length(snn.xz))) * 3.2, 0.0, 1.0);
  vec3 col = diffuseColor.rgb;
  vec2 cid, loc;
#if SURF == 1
  float seam = sGrid(uv, vec2(0.62, 0.46), 0.011, cid, loc) * fade;
  vec2 rc = (0.5 - abs(loc - 0.5)) * vec2(0.62, 0.46);
  float rivet = (1.0 - smoothstep(0.011, 0.016, length(rc - 0.045))) * fade;
  float scratch = smoothstep(0.84, 0.93, sn3(vec3(uv.x * 46.0, uv.y * 2.2, sp.y))) * smoothstep(0.35, 0.7, sn3(sp * 3.0)) * fade;
  float panel = sh1(vec3(cid, 3.0));
  col *= 0.9 + panel * 0.16;
  col *= 1.0 - seam * 0.5;
  col *= mix(1.0, 0.6, grime * 0.5 + low * 0.35);
  col = mix(col, col * 1.45 + 0.05, scratch * 0.55 + edge * 0.3 * big);
  col += rivet * 0.06;
  sRough = grime * 0.22 + low * 0.18 - scratch * 0.18 + (panel - 0.5) * 0.08 - edge * 0.1;
  sH = -seam + rivet * 0.8 + (panel - 0.5) * 0.1;
#elif SURF == 2
  float seam = sGrid(uv, vec2(0.9, 0.7), 0.01, cid, loc) * fade;
  float chipN = sfbm(sp * 7.0);
  float chip = smoothstep(0.74, 0.77, chipN + edge * 0.16 + low * 0.06) * (0.5 + fade * 0.5);
  float rust = smoothstep(0.6, 0.95, sn3(vec3(sp.x * 5.0, sp.y * 0.8, sp.z * 5.0))) * grime;
  col *= 1.0 - seam * 0.4;
  col = mix(col, vec3(0.2, 0.2, 0.21), chip);
  col = mix(col, vec3(0.3, 0.14, 0.06), rust * 0.45);
  col *= mix(1.0, 0.62, grime * 0.4 + low * 0.4);
  sRough = grime * 0.2 + low * 0.2 - chip * 0.15 + rust * 0.25;
  sMetal = chip * 0.6;
  sH = -seam - chip * 0.5;
#elif SURF == 3
  float form = sGrid(uv, vec2(1.2, 0.6), 0.006, cid, loc) * fade;
  float pores = smoothstep(0.82, 0.95, sh1(floor(sp * 70.0))) * fade;
  float streak = smoothstep(0.55, 0.95, sn3(vec3(sp.x * 5.0, sp.y * 0.7, sp.z * 5.0)));
  col *= 0.92 + sh1(vec3(cid, 7.0)) * 0.1;
  col *= 1.0 - form * 0.28 - pores * 0.25;
  col *= mix(1.0, 0.68, streak * 0.45 + grime * 0.25 + low * 0.45);
  sRough = streak * 0.05 + low * 0.04;
  sH = -form - pores * 0.6 + big * 0.3;
#elif SURF == 4
  vec2 b = uv / vec2(0.5, 0.26); b.x += floor(b.y) * 0.5;
  vec2 bid = floor(b), bf = fract(b);
  vec2 bd = (0.5 - abs(bf - 0.5)) * vec2(0.5, 0.26);
  float md = min(bd.x, bd.y);
  float mortar = sLine(md, 0.014) * (0.35 + fade * 0.65);
  float rnd = sh1(vec3(bid, 11.0));
  float moss = smoothstep(0.55, 0.85, snn.y + sfbm(sp * 3.0) * 0.6 - 0.25) * smoothstep(0.45, 0.75, sfbm(sp * 2.0 + 9.0));
  col *= 0.8 + rnd * 0.38;
  col *= 0.9 + sfbm(sp * 9.0) * 0.2;
  col = mix(col, vec3(0.42, 0.4, 0.36), mortar * 0.75);
  col = mix(col, vec3(0.13, 0.2, 0.07), moss * 0.6);
  col *= mix(1.0, 0.7, low * 0.45 + grime * 0.2);
  sRough = mortar * 0.05;
  sH = smoothstep(0.0, 0.045, md) * 0.8 + sfbm(sp * 12.0) * 0.35 * fade - mortar * 0.4;
#elif SURF == 5
  vec2 w = abs(snn.y) > 0.6 ? sp.xz : vec2(abs(snn.x) > abs(snn.z) ? sp.z : sp.x, sp.y);
  float pid = floor(w.y / 0.17);
  float plank = sLine((0.5 - abs(fract(w.y / 0.17) - 0.5)) * 0.17, 0.008) * fade;
  float grain = sn3(vec3(w.x * 1.6 + pid * 7.0, w.y * 38.0, pid));
  col *= 0.78 + sh1(vec3(pid, 2.0, 5.0)) * 0.35;
  col *= 0.85 + grain * 0.28;
  col *= 1.0 - plank * 0.5;
  col *= mix(1.0, 0.65, low * 0.4 + grime * 0.3);
  sRough = grime * 0.08;
  sH = -plank + grain * 0.25 * fade;
#elif SURF == 6
  col *= 0.86 + sfbm(sp * 8.0) * 0.28;
  col *= mix(1.0, 0.75, low * 0.3);
  sH = sfbm(sp * 20.0) * 0.4 * fade;
#elif SURF == 7
  float ang = atan(sp.x, sp.z);
  float gore = sLine((0.5 - abs(fract(ang * 1.9099) - 0.5)) * 0.5, 0.012) * fade;
  float weave = sn3(vec3(sp * 60.0)) * fade;
  col *= 0.92 + big * 0.12;
  col *= 1.0 - gore * 0.22;
  col *= mix(1.0, 0.8, grime * 0.3);
  sRough = 0.0;
  sH = -gore * 0.6 + weave * 0.08;
#elif SURF == 8
  col *= 0.95 + big * 0.08;
  sRough = -0.1;
  sH = big * 0.1;
#elif SURF == 9
  float lf = sn3(sp * 10.0) * 0.6 + sn3(sp * 23.0) * 0.4;
  float clump = sfbm(sp * 2.4);
  col *= 0.68 + clump * 0.55;
  col *= 0.82 + lf * 0.34 * (0.4 + fade * 0.6);
  col = mix(col, col * vec3(1.18, 1.14, 0.7), smoothstep(0.68, 0.9, sn3(sp * 4.0 + 4.0)) * 0.45);
  sH = lf * (0.5 + fade * 1.1) + clump * 0.9;
#endif
  diffuseColor.rgb = col;
}`;
const SURF_NORMAL = `
if (uDetail > 0.5) {
  vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
  float hx = dFdx(sH), hy = dFdy(sH);
  vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (hx * r1 + hy * r2);
  normal = normalize(abs(det) * normal - grad * SURF_BUMP);
}`;
function surfacePatch(sh: any) {
  sh.uniforms.uDetail = SURF_U;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSP; varying vec3 vSN; varying float vSY;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>' + SURF_VERT);
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>' + SURF_FRAG_HEAD)
    .replace('#include <color_fragment>', '#include <color_fragment>' + SURF_FRAG_BODY)
    .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(roughnessFactor + sRough, 0.04, 1.0);')
    .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = clamp(metalnessFactor + sMetal, 0.0, 1.0);')
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>' + SURF_NORMAL);
}
/** Give any MeshStandardMaterial the procedural surface detail of a kind. */
export function withSurface<T extends THREE.MeshStandardMaterial>(m: T, kind: Surf): T {
  if (kind === 'none') return m;
  m.defines = { ...(m.defines ?? {}), SURF: SURF_ID[kind], ...(kind === 'leaf' ? { SURF_BUMP: 0.045 } : {}) };
  const prev = m.onBeforeCompile; // keep another patch (e.g. wind sway) working alongside
  m.onBeforeCompile = (sh, r) => { surfacePatch(sh); if (prev && prev !== surfacePatch) prev.call(m, sh, r); };
  m.customProgramCacheKey = () => 'surf' + SURF_ID[kind] + (prev ? 'p' : '');
  return m;
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();
export function M(color: number | string, o: { m?: number; r?: number; e?: number | string; ei?: number; t?: number; ds?: boolean; k?: Surf } = {}): THREE.MeshStandardMaterial {
  const key = `${color}|${o.m ?? 0.1}|${o.r ?? 0.6}|${o.e ?? ''}|${o.ei ?? 1}|${o.t ?? 1}|${o.ds ? 1 : 0}|${o.k ?? ''}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: new THREE.Color(color as any), metalness: o.m ?? 0.1, roughness: o.r ?? 0.6 });
    if (o.e !== undefined) { m.emissive = new THREE.Color(o.e as any); m.emissiveIntensity = o.ei ?? 1; }
    if (o.t !== undefined && o.t < 1) { m.transparent = true; m.opacity = o.t; m.depthWrite = false; }
    if (o.ds) m.side = THREE.DoubleSide;
    // pick a surface: glowing and see-through parts stay clean
    const glowing = o.e !== undefined && (o.ei ?? 1) >= 1;
    const kind: Surf = o.k ?? (glowing || (o.t ?? 1) < 1 ? 'none' : (o.m ?? 0.1) >= 0.55 ? 'metal' : (o.m ?? 0.1) >= 0.2 ? 'paint' : (o.r ?? 0.6) >= 0.8 ? 'rough' : 'paint');
    withSurface(m, kind);
    matCache.set(key, m);
  }
  return m;
}
export const PAL = {
  steel: M(0x8e979f, { m: 0.8, r: 0.38 }), dark: M(0x33373d, { m: 0.65, r: 0.5 }), iron: M(0x565b62, { m: 0.75, r: 0.55 }),
  brass: M(0xb8953f, { m: 0.85, r: 0.34 }), gold: M(0xe8b532, { m: 0.92, r: 0.26 }), copper: M(0xa8683a, { m: 0.85, r: 0.38 }),
  concrete: M(0xa9a291, { m: 0, r: 0.92, k: 'concrete' }), stone: M(0x8a8376, { m: 0, r: 0.95, k: 'masonry' }), wood: M(0x6e4c2e, { r: 0.85, k: 'wood' }),
  red: M(0xa8352a, { m: 0.3, r: 0.5 }), blue: M(0x2c5f99, { m: 0.3, r: 0.5 }), white: M(0xd9dcdc, { m: 0.2, r: 0.55 }),
  rubber: M(0x1f2124, { r: 0.92, k: 'rough' }), yellow: M(0xd9a925, { m: 0.3, r: 0.5 }), black: M(0x141518, { m: 0.4, r: 0.55 }),
  glass: M(0x9fdcff, { m: 0.1, r: 0.05, t: 0.45 }), dirt: M(0x6f583d, { r: 1, k: 'rough' }), sand: M(0xb39d74, { r: 1, k: 'rough' }),
  obsidian: M(0x26212f, { m: 0.8, r: 0.3 }), ice: M(0xbdeeff, { m: 0.2, r: 0.15, t: 0.85 }),
  // extra materials for the realistic models
  olive: M(0x4f5a3a, { m: 0.3, r: 0.6 }), gunmetal: M(0x2a2d31, { m: 0.85, r: 0.42 }), chrome: M(0xd5dade, { m: 1, r: 0.12 }),
  canvas: M(0xc9c1ab, { r: 0.85, k: 'fabric' }), ceramic: M(0xe9e4d8, { m: 0, r: 0.25, k: 'ceramic' }),
  sandbag: M(0x9c8a63, { r: 1, k: 'fabric' }), tinted: M(0x1a2430, { m: 0.6, r: 0.08 }), hazard: M(0xd9a925, { m: 0.25, r: 0.55 }),
  cable: M(0x18191b, { r: 0.7, k: 'rough' }), lens: M(0x0d1a22, { m: 0.9, r: 0.05, k: 'none' }),
};
export const GLOW = {
  gold: M(0xffd23f, { e: 0xffb000, ei: 2.2 }), pink: M(0xff4fd8, { e: 0xff2fc8, ei: 2.4 }), purple: M(0x9d6bff, { e: 0x7a3cff, ei: 2.6 }),
  cyan: M(0x7ff6ff, { e: 0x3ff0ff, ei: 2.6 }), red: M(0xff4a3a, { e: 0xff2010, ei: 2.6 }), green: M(0x7dff9a, { e: 0x3fff6a, ei: 2.4 }),
  orange: M(0xffa040, { e: 0xff7010, ei: 2.6 }), white: M(0xffffff, { e: 0xffffff, ei: 2 }), blue: M(0x6fb8ff, { e: 0x3f8fff, ei: 2.6 }),
};
const TRIM = [PAL.iron, PAL.copper, PAL.steel, PAL.gold, PAL.obsidian];
const ACCENT = [GLOW.orange, GLOW.cyan, GLOW.blue, GLOW.gold, GLOW.purple];
const WARM = M(0xffd890, { e: 0xffb050, ei: 1.2 });

type V3 = [number, number, number];
export function P(parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, p: V3 = [0, 0, 0], s: V3 = [1, 1, 1], r: V3 = [0, 0, 0], shadow = true): THREE.Mesh {
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(...p); mesh.scale.set(...s); mesh.rotation.set(...r);
  mesh.castShadow = shadow; mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
function grp(parent: THREE.Object3D, p: V3 = [0, 0, 0]) { const g = new THREE.Group(); g.position.set(...p); parent.add(g); return g; }

// ---------------------------------------------------------------- static batching
// The detailed models are made of many small parts. Parts that never move on their own and share
// a material are merged into one mesh per parent, so a building or robot costs a handful of draw
// calls instead of dozens. Merged geometry is cached per model and level, so it is built once.
const bakeCache = new Map<string, { geo: THREE.BufferGeometry; n: number }[]>();
function rigRefs(rig: Rig): Set<THREE.Object3D> {
  const s = new Set<THREE.Object3D>();
  const add = (o?: THREE.Object3D | null) => { if (o) s.add(o); };
  [rig.turret, rig.body, rig.head, rig.legL, rig.legR, rig.armL, rig.armR, rig.tool, rig.cape].forEach(add);
  for (const l of [rig.barrels, rig.pulse, rig.bob, rig.wings, rig.legs, rig.knees]) l?.forEach(add);
  rig.spin?.forEach(x => add(x.o));
  return s;
}
function bakeGeo(meshes: THREE.Mesh[]): THREE.BufferGeometry {
  const parts = meshes.map(m => {
    m.updateMatrix();
    const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', src.getAttribute('position'));
    g.setAttribute('normal', src.getAttribute('normal'));
    g.applyMatrix4(m.matrix);
    return g;
  });
  const out = mergeGeometries(parts, false)!;
  out.userData.shared = true;
  return out;
}
export function bakeStatic(root: THREE.Object3D, rig: Rig, key: string) {
  const keep = rigRefs(rig);
  const cached = bakeCache.get(key);
  const out: { geo: THREE.BufferGeometry; n: number }[] = cached ?? [];
  let idx = 0, ok = true;
  const visit = (node: THREE.Object3D) => {
    const buckets = new Map<string, THREE.Mesh[]>();
    for (const c of node.children) {
      const m = c as THREE.Mesh;
      if (!m.isMesh || m.children.length || keep.has(m) || (m as any).isInstancedMesh || Array.isArray(m.material)) continue;
      m.updateMatrix();
      if (m.matrix.determinant() <= 0) continue;
      const k = (m.material as THREE.Material).uuid + (m.castShadow ? 's' : '');
      let b = buckets.get(k); if (!b) buckets.set(k, b = []); b.push(m);
    }
    for (const list of buckets.values()) {
      if (list.length < 2) continue;
      let geo: THREE.BufferGeometry;
      if (cached && ok && cached[idx] && cached[idx].n === list.length) geo = cached[idx].geo;
      else { ok = false; geo = bakeGeo(list); if (!cached) out.push({ geo, n: list.length }); }
      idx++;
      const merged = new THREE.Mesh(geo, list[0].material);
      merged.castShadow = list[0].castShadow; merged.receiveShadow = true;
      for (const m of list) node.remove(m);
      node.add(merged);
    }
    for (const c of [...node.children]) if (!(c as THREE.Mesh).isMesh || c.children.length) visit(c);
  };
  visit(root);
  if (!cached) bakeCache.set(key, out);
}

// small reusable parts
function bolts(g: THREE.Object3D, n: number, r: number, y: number, m: THREE.Material = PAL.iron, size = 0.06) {
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; P(g, G.cyl6, m, [Math.sin(a) * r, y, Math.cos(a) * r], [size, size * 0.6, size], [0, a, 0], false); }
}
function sandbags(g: THREE.Object3D, r: number, y: number, rows = 2, gap = 0) {
  for (let row = 0; row < rows; row++) {
    const n = Math.max(6, Math.round((Math.PI * 2 * r) / 0.42));
    for (let i = 0; i < n; i++) {
      const a = ((i + row * 0.5) / n) * Math.PI * 2;
      if (gap && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < gap) continue;
      // each sack lies along the ring, slightly flattened
      P(g, G.capsule, PAL.sandbag, [Math.sin(a) * r, y + row * 0.13, Math.cos(a) * r], [0.15, 0.2, 0.22], [0, a, Math.PI / 2], true);
    }
  }
}
function crate(g: THREE.Object3D, p: V3, s = 0.4, rot = 0, m: THREE.Material = PAL.olive) {
  const c = grp(g, p); c.rotation.y = rot;
  P(c, G.rbox, m, [0, s * 0.35, 0], [s, s * 0.7, s * 0.62]);
  P(c, G.box, PAL.dark, [0, s * 0.35, s * 0.315], [s * 0.9, s * 0.08, 0.01], [0, 0, 0], false);
  P(c, G.box, PAL.hazard, [s * 0.3, s * 0.52, s * 0.315], [s * 0.18, s * 0.1, 0.01], [0, 0, 0], false);
  return c;
}
function pipe(g: THREE.Object3D, a: V3, b: V3, r: number, m: THREE.Material = PAL.iron, shadow = false) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const mid = va.clone().add(vb).multiplyScalar(0.5), len = va.distanceTo(vb);
  const mesh = P(g, G.cyl8, m, [mid.x, mid.y, mid.z], [r * 2, len, r * 2], [0, 0, 0], shadow);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
  return mesh;
}
// a rotating search radar: a mast, a turning head and a curved antenna array with a feed horn
function radar(g: THREE.Object3D, rig: Rig, p: V3, s = 1, mastH = 0.5, speed = 1.4) {
  const base = grp(g, p);
  P(base, G.cyl8, PAL.concrete, [0, 0.04 * s, 0], [0.34 * s, 0.08 * s, 0.34 * s]);
  P(base, G.cyl8, PAL.gunmetal, [0, mastH / 2, 0], [0.09 * s, mastH, 0.09 * s]);
  P(base, G.cyl, PAL.dark, [0, mastH, 0], [0.18 * s, 0.06 * s, 0.18 * s]);
  const head = grp(base, [0, mastH + 0.03 * s, 0]);
  P(head, G.rbox, PAL.gunmetal, [0, 0.06 * s, 0], [0.16 * s, 0.12 * s, 0.16 * s]);
  P(head, G.box, PAL.dark, [0, 0.14 * s, -0.06 * s], [0.04 * s, 0.04 * s, 0.22 * s]);
  const dish = grp(head, [0, 0.24 * s, -0.14 * s]); dish.rotation.x = -0.22;
  for (let i = -2; i <= 2; i++) { const a = i * 0.22; P(dish, G.box, PAL.white, [Math.sin(a) * 0.5 * s, 0, (0.5 - Math.cos(a) * 0.5) * s], [0.2 * s, 0.28 * s, 0.02 * s], [0, -a, 0]); }
  for (const y of [-0.13, 0, 0.13]) P(dish, G.box, PAL.dark, [0, y * s, 0.03 * s], [1.0 * s, 0.012 * s, 0.012 * s], [0, 0, 0], false);
  pipe(dish, [0, -0.13 * s, 0.03 * s], [0, 0, 0.34 * s], 0.012 * s, PAL.dark);
  P(dish, G.rbox, PAL.dark, [0, 0, 0.35 * s], [0.07 * s, 0.07 * s, 0.07 * s]);
  P(head, G.sphLo, GLOW.red, [0, 0.42 * s, -0.14 * s], [0.04 * s, 0.04 * s, 0.04 * s], [0, 0, 0], false);
  rig.spin = rig.spin ?? []; rig.spin.push({ o: head, axis: 'y', speed });
  return head;
}
function hazardStripe(g: THREE.Object3D, p: V3, w: number, rotY = 0, n = 5) {
  const s = grp(g, p); s.rotation.y = rotY;
  P(s, G.box, PAL.black, [0, 0, 0], [w, 0.035, 0.12], [0, 0, 0], false);
  for (let i = 0; i < n; i++) P(s, G.box, PAL.hazard, [-w / 2 + (i + 0.5) * (w / n), 0.005, 0], [w / n * 0.45, 0.036, 0.12], [0, 0.6, 0], false);
}

export interface Rig {
  turret?: THREE.Object3D; barrels?: THREE.Object3D[]; spin?: { o: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number }[];
  pulse?: THREE.Object3D[]; bob?: THREE.Object3D[]; smoke?: THREE.Vector3[]; height: number;
  legL?: THREE.Object3D; legR?: THREE.Object3D; armL?: THREE.Object3D; armR?: THREE.Object3D; body?: THREE.Object3D;
  head?: THREE.Object3D; wings?: THREE.Object3D[]; flyH?: number; tool?: THREE.Object3D; legs?: THREE.Object3D[]; knees?: THREE.Object3D[];
  /** A cape or cloth that sways behind the robot. */
  cape?: THREE.Object3D;
  /** Melee robots swing their arm in a big arc; ranged ones recoil. */
  melee?: boolean;
}
export function tierOf(level: number, max: number) { return Math.max(0, Math.min(4, Math.floor(((level - 1) / Math.max(1, max - 1)) * 4.999))); }

// a poured concrete foundation: a chamfered slab on a footing, expansion joints, a steel edge
// angle with anchor bolts, and a hazard stripe on military pads
function pad(g: THREE.Group, size: number, t: number, military = false) {
  const s = size - 0.18;
  P(g, G.box, PAL.concrete, [0, 0.04, 0], [s + 0.06, 0.08, s + 0.06]);
  P(g, G.rbox, PAL.concrete, [0, 0.13, 0], [s, 0.18, s]);
  if (size >= 2) {
    for (const k of [-1, 1]) P(g, G.box, PAL.dark, [0, 0.222, k * s / 4], [s * 0.96, 0.004, 0.025], [0, 0, 0], false);
    P(g, G.box, PAL.dark, [0, 0.222, 0], [0.025, 0.004, s * 0.96], [0, 0, 0], false);
    const o = s / 2 - 0.1;
    for (const [x, z] of [[o, o], [-o, o], [o, -o], [-o, -o]]) { P(g, G.cyl6, TRIM[t], [x, 0.235, z], [0.1, 0.04, 0.1], [0, 0, 0], false); P(g, G.cyl6, PAL.steel, [x, 0.26, z], [0.05, 0.04, 0.05], [0, 0, 0], false); }
    for (const k of [-1, 1]) { P(g, G.box, PAL.iron, [0, 0.2, k * (s / 2 + 0.005)], [s, 0.05, 0.03], [0, 0, 0], false); P(g, G.box, PAL.iron, [k * (s / 2 + 0.005), 0.2, 0], [0.03, 0.05, s], [0, 0, 0], false); }
    if (military) hazardStripe(g, [0, 0.225, s / 2 - 0.1], s * 0.7, 0, Math.round(size * 2.5));
  }
}

// ---------------------------------------------------------------- buildings
type Builder = (L: number, max: number) => { g: THREE.Group; rig: Rig };

// reinforced concrete plinth with a steel slewing ring, bolt circle and an access hatch
function turretBase(g: THREE.Group, t: number, r = 1.1, h = 0.55) {
  const y0 = 0.22;
  P(g, G.cyl8, PAL.concrete, [0, y0 + h * 0.4, 0], [r * 2.08, h * 0.8, r * 2.08]);
  P(g, G.cyl8, PAL.concrete, [0, y0 + h * 0.85, 0], [r * 1.9, h * 0.3, r * 1.9]);
  P(g, G.cyl, PAL.gunmetal, [0, y0 + h - 0.02, 0], [r * 1.72, 0.08, r * 1.72]);
  P(g, G.torus, TRIM[t], [0, y0 + h + 0.02, 0], [r * 1.74, r * 1.74, 0.9], [Math.PI / 2, 0, 0], false);
  bolts(g, 16, r * 0.8, y0 + h + 0.03, PAL.steel, 0.05);
  P(g, G.rbox, PAL.gunmetal, [0, y0 + h * 0.42, r * 1.0], [0.42, h * 0.5, 0.06]);
  P(g, G.box, PAL.hazard, [0, y0 + h * 0.75, r * 1.03], [0.42, 0.04, 0.01], [0, 0, 0], false);
  for (const a of [0.9, 2.4, 3.9, 5.4]) P(g, G.box, PAL.dark, [Math.sin(a) * r * 0.97, y0 + h * 0.3, Math.cos(a) * r * 0.97], [0.14, 0.05, 0.04], [0, a, 0], false);
  return y0 + h + 0.04;
}

const B: Record<string, Builder> = {
  core(L, max) {
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 4.4, pulse: [], spin: [] };
    pad(g, 4, t);
    const sc = 0.86 + L / max * 0.14;
    const body = grp(g); body.scale.setScalar(sc);
    P(body, G.rbox, L > 9 ? PAL.steel : PAL.stone, [0, 0.75, 0], [3.3, 1.1, 3.3]);
    for (const [x, z] of [[1.45, 1.45], [-1.45, 1.45], [1.45, -1.45], [-1.45, -1.45]]) {
      P(body, G.cyl8, TRIM[t], [x, 1.15, z], [0.5, 1.9, 0.5]);
      P(body, G.cone6, TRIM[t], [x, 2.3, z], [0.55, 0.45, 0.55]);
    }
    P(body, G.cyl6, PAL.dark, [0, 2.05, 0], [2.4, 1.5, 2.4]);
    P(body, G.torus, TRIM[t], [0, 1.4, 0], [2.5, 2.5, 2], [Math.PI / 2, 0, 0], false);
    P(body, G.torus, TRIM[t], [0, 2.75, 0], [2.4, 2.4, 2], [Math.PI / 2, 0, 0], false);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; P(body, G.box, ACCENT[t], [Math.sin(a) * 1.05, 2.05, Math.cos(a) * 1.05], [0.35, 0.5, 0.06], [0, a, 0], false); }
    P(body, G.hemi, PAL.glass, [0, 2.8, 0], [1.9, 1.9, 1.9], [0, 0, 0], false);
    const core = P(body, G.ico, ACCENT[t], [0, 3.25, 0], [0.75, 0.75, 0.75], [0, 0, 0], false);
    rig.pulse!.push(core); rig.spin!.push({ o: core, axis: 'y', speed: 0.8 });
    // door
    P(body, G.rbox, PAL.dark, [0, 0.75, 1.66], [0.9, 0.85, 0.1]);
    P(body, G.box, ACCENT[t], [0, 1.22, 1.69], [0.7, 0.06, 0.04], [0, 0, 0], false);
    if (t >= 2) for (const x of [-1.75, 1.75]) { P(body, G.box, PAL.dark, [x, 0.9, 0], [0.12, 0.8, 2.2]); for (let i = -2; i <= 2; i++) P(body, G.box, TRIM[t], [x * 1.04, 0.9, i * 0.4], [0.05, 0.7, 0.08], [0, 0, 0], false); }
    if (L >= 12) {
      const tur = grp(body, [0, 3.7, 0]);
      P(tur, G.rbox, PAL.dark, [0, 0, 0], [0.9, 0.5, 0.9]);
      const br: THREE.Object3D[] = [];
      for (const x of [-0.2, 0.2]) br.push(P(tur, G.cyl, TRIM[t], [x, 0.05, 0.55], [0.14, 0.9, 0.14], [Math.PI / 2, 0, 0]));
      rig.turret = tur; rig.barrels = br; rig.height = 4.9;
    } else {
      P(body, G.cyl8, PAL.steel, [0, 3.9, 0], [0.06, 1.2, 0.06]);
      const l = P(body, G.sphLo, GLOW.red, [0, 4.55, 0], [0.18, 0.18, 0.18], [0, 0, 0], false); rig.pulse!.push(l);
    }
    for (let i = 0; i < 2; i++) P(body, G.box, PAL.concrete, [0, 0.27 + i * 0.1, 1.95 - i * 0.14], [1.2, 0.1, 0.3]);
    for (const x of [-0.62, 0.62]) { P(body, G.cyl8, PAL.steel, [x, 0.75, 1.8], [0.04, 0.8, 0.04]); P(body, G.box, M(0xffd890, { e: 0xffb050, ei: 1.4 }), [x, 1.17, 1.8], [0.12, 0.08, 0.12], [0, 0, 0], false); }
    const ac = grp(body, [-1.0, 1.32, -0.95]);
    P(ac, G.rbox, PAL.gunmetal, [0, 0.15, 0], [0.7, 0.3, 0.5]);
    for (const x of [-0.17, 0.17]) { P(ac, G.cyl, PAL.dark, [x, 0.31, 0], [0.26, 0.02, 0.26], [0, 0, 0], false); P(ac, G.box, PAL.black, [x, 0.32, 0], [0.24, 0.01, 0.03], [0, 0.5, 0], false); }
    const dish = grp(body, [1.05, 1.32, -1.0]);
    P(dish, G.cyl8, PAL.dark, [0, 0.25, 0], [0.06, 0.5, 0.06]);
    P(dish, G.hemi, PAL.white, [0, 0.62, 0.05], [0.6, 0.18, 0.6], [Math.PI * 0.8, 0, 0]);
    P(dish, G.cyl8, PAL.dark, [0, 0.62, 0.2], [0.02, 0.3, 0.02], [0.6, 0, 0]);
    radar(body, rig, [-1.0, 1.3, 1.0], 0.55, 0.35);
    pipe(body, [1.66, 0.4, -0.6], [1.66, 1.25, -0.6], 0.05, PAL.iron, true);
    pipe(body, [1.66, 1.25, -0.6], [1.2, 1.4, -0.6], 0.05, PAL.iron, true);
    return { g, rig };
  },
  goldMine(L, max) {
    // a mine head: braced steel headframe with a turning sheave wheel, a drill string, a conveyor up to an ore hopper and a site shack
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 2.9, spin: [] };
    pad(g, 3, t);
    P(g, G.torus, PAL.concrete, [0, 0.24, 0], [1.0, 1.0, 1.6], [Math.PI / 2, 0, 0]);
    P(g, G.cyl, PAL.black, [0, 0.226, 0], [0.92, 0.01, 0.92], [0, 0, 0], false);
    const fm = t >= 2 ? PAL.steel : PAL.iron;
    const off = (y: number) => 0.74 - (y - 0.2) * 0.12;
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      pipe(g, [x * 0.74, 0.22, z * 0.74], [x * 0.48, 2.35, z * 0.48], 0.05, fm, true);
      P(g, G.cyl8, PAL.concrete, [x * 0.74, 0.27, z * 0.74], [0.24, 0.12, 0.24]);
    }
    for (const yb of [0.85, 1.65]) for (let f = 0; f < 4; f++) {
      const fr = grp(g, [0, yb, 0]); fr.rotation.y = f * Math.PI / 2; const o = off(yb);
      P(fr, G.box, fm, [0, 0, o], [o * 2, 0.06, 0.06]);
      P(fr, G.box, fm, [0, -0.4, o + 0.05], [0.05, 0.95, 0.05], [0, 0, 0.9]);
    }
    P(g, G.rbox, PAL.gunmetal, [0, 2.38, 0], [1.1, 0.1, 1.1]);
    for (const z of [-0.12, 0.12]) P(g, G.box, fm, [0, 2.52, z], [0.08, 0.26, 0.05]);
    const wheel = grp(g, [0, 2.62, 0]);
    P(wheel, G.torus, PAL.dark, [0, 0, 0], [0.62, 0.62, 2.2]);
    for (let i = 0; i < 4; i++) P(wheel, G.box, PAL.dark, [0, 0, 0], [0.58, 0.035, 0.035], [0, 0, i * Math.PI / 4]);
    P(wheel, G.cyl, PAL.steel, [0, 0, 0], [0.1, 0.14, 0.1], [Math.PI / 2, 0, 0]);
    rig.spin!.push({ o: wheel, axis: 'z', speed: 2 });
    pipe(g, [0.3, 2.62, 0], [0.05, 1.75, 0], 0.012, PAL.cable);
    const drill = grp(g, [0, 1.15, 0]);
    P(drill, G.cyl, PAL.steel, [0, 0.5, 0], [0.13, 1.0, 0.13]);
    for (let k = 0; k < 3; k++) P(drill, G.cyl8, PAL.gunmetal, [0, 0.15 + k * 0.32, 0], [0.2, 0.06, 0.2]);
    P(drill, G.cone, PAL.gold, [0, -0.3, 0], [0.4, 0.7, 0.4], [Math.PI, 0, 0]);
    for (let i = 0; i < 3; i++) P(drill, G.torus, PAL.brass, [0, -0.15 + i * 0.13, 0], [0.36 - i * 0.09, 0.36 - i * 0.09, 1.5], [Math.PI / 2, 0, 0], false);
    rig.spin!.push({ o: drill, axis: 'y', speed: 4 });
    // conveyor belt with rollers up to the ore hopper
    const belt = pipe(g, [0.45, 0.42, -0.25], [1.0, 1.05, -0.85], 0.08, PAL.rubber, true); belt.scale.z = 0.5;
    for (let i = 0; i < 4; i++) { const k = i / 3; P(g, G.cyl, PAL.steel, [0.45 + k * 0.55, 0.38 + k * 0.63, -0.25 - k * 0.6], [0.05, 0.22, 0.05], [0, -0.74, Math.PI / 2], false); }
    pipe(g, [0.72, 0.22, -0.55], [0.72, 0.7, -0.55], 0.025, PAL.iron, true);
    P(g, G.taper, PAL.gunmetal, [1.05, 1.05, -0.95], [0.62, 0.45, 0.62], [Math.PI, 0, 0]);
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) pipe(g, [1.05 + x * 0.2, 0.22, -0.95 + z * 0.2], [1.05 + x * 0.2, 0.85, -0.95 + z * 0.2], 0.02, PAL.iron, true);
    for (let i = 0; i < 7; i++) P(g, G.dodec, GLOW.gold, [0.95 + (i % 3) * 0.1, 1.27 + Math.floor(i / 3) * 0.05, -1.05 + (i % 2) * 0.16], [0.14, 0.11, 0.14], [i, i * 2, 0]);
    // site shack
    const sh = grp(g, [-0.88, 0.22, 0.88]); sh.rotation.y = 0.3;
    P(sh, G.rbox, PAL.white, [0, 0.3, 0], [0.7, 0.6, 0.5]);
    P(sh, G.box, PAL.gunmetal, [0, 0.63, 0], [0.78, 0.04, 0.6], [0.08, 0, 0]);
    P(sh, G.box, PAL.dark, [0.17, 0.24, 0.255], [0.18, 0.42, 0.01], [0, 0, 0], false);
    P(sh, G.box, WARM, [-0.14, 0.36, 0.255], [0.22, 0.14, 0.01], [0, 0, 0], false);
    P(sh, G.box, PAL.hazard, [0, 0.54, 0.256], [0.6, 0.05, 0.01], [0, 0, 0], false);
    return { g, rig };
  },
  plasmaPump(L, max) {
    // a pump station: a banded glass reactor tank, a motor with a turning flywheel, flanged pipework, valves, a gauge and a ladder
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 2.7, spin: [], pulse: [] };
    pad(g, 3, t);
    P(g, G.cyl8, PAL.concrete, [0, 0.32, 0], [1.6, 0.2, 1.6]);
    P(g, G.cyl, PAL.gunmetal, [0, 0.5, 0], [1.2, 0.16, 1.2]);
    P(g, G.cyl, PAL.glass, [0, 1.33, 0], [0.9, 1.5, 0.9], [0, 0, 0], false);
    const liquid = P(g, G.cyl, GLOW.pink, [0, 1.25, 0], [0.74, 1.2, 0.74], [0, 0, 0], false); rig.pulse!.push(liquid);
    for (const y of [0.62, 1.33, 2.04]) P(g, G.torus, TRIM[t], [0, y, 0], [0.82, 0.82, 1.2], [Math.PI / 2, 0, 0], false);
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + Math.PI / 4; P(g, G.box, PAL.gunmetal, [Math.sin(a) * 0.46, 1.33, Math.cos(a) * 0.46], [0.06, 1.5, 0.06], [0, a, 0]); }
    P(g, G.cyl, TRIM[t], [0, 2.1, 0], [0.98, 0.1, 0.98]);
    P(g, G.hemi, PAL.steel, [0, 2.14, 0], [0.96, 0.34, 0.96]);
    P(g, G.cyl8, PAL.dark, [0, 2.36, 0], [0.12, 0.2, 0.12]);
    P(g, G.torus, PAL.red, [0, 2.48, 0], [0.22, 0.22, 1.5], [Math.PI / 2, 0, 0], false);
    // motor and flywheel
    P(g, G.rbox, PAL.olive, [0.95, 0.52, 0.55], [0.55, 0.44, 0.4]);
    for (let i = 0; i < 4; i++) P(g, G.box, PAL.dark, [0.95, 0.42 + i * 0.07, 0.755], [0.4, 0.025, 0.01], [0, 0, 0], false);
    P(g, G.cyl, PAL.white, [0.72, 0.62, 0.76], [0.12, 0.02, 0.12], [Math.PI / 2, 0, 0], false);
    const wheel = grp(g, [1.25, 0.6, 0.55]); wheel.rotation.z = Math.PI / 2;
    P(wheel, G.torus, TRIM[t], [0, 0, 0], [0.62, 0.62, 2]);
    for (let i = 0; i < 3; i++) P(wheel, G.box, PAL.dark, [0, 0, 0], [0.58, 0.05, 0.05], [0, 0, i * Math.PI / 3]);
    rig.spin!.push({ o: wheel, axis: 'y', speed: 2.5 });
    pipe(g, [0.7, 0.52, 0.42], [0.42, 0.62, 0.22], 0.06, PAL.copper, true);
    for (const a of [2.5, 4.1]) {
      const x0 = Math.sin(a), z0 = Math.cos(a);
      pipe(g, [x0 * 0.55, 0.42, z0 * 0.55], [x0 * 1.3, 0.42, z0 * 1.3], 0.07, PAL.copper, true);
      for (const r of [0.75, 1.15]) P(g, G.cyl8, PAL.iron, [x0 * r, 0.42, z0 * r], [0.2, 0.05, 0.2], [Math.PI / 2, a, 0]);
      P(g, G.cyl8, PAL.dark, [x0 * 0.95, 0.55, z0 * 0.95], [0.03, 0.2, 0.03]);
      P(g, G.torus, PAL.red, [x0 * 0.95, 0.65, z0 * 0.95], [0.18, 0.18, 1.5], [Math.PI / 2, 0, 0], false);
    }
    for (const z of [-0.12, 0.12]) P(g, G.box, PAL.iron, [-0.5, 1.3, z], [0.03, 1.7, 0.03]);
    for (let i = 0; i < 7; i++) P(g, G.box, PAL.iron, [-0.5, 0.6 + i * 0.22, 0], [0.025, 0.025, 0.24], [0, 0, 0], false);
    return { g, rig };
  },
  darkDrill(L, max) {
    // a deep-core drill: armoured hexagonal base, leaning steel struts, an obsidian derrick wrapped in energy rings, cooling pipes and a floating crystal
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 3.2, spin: [], pulse: [] };
    pad(g, 3, t);
    P(g, G.cyl6, PAL.concrete, [0, 0.33, 0], [2.15, 0.26, 2.15]);
    P(g, G.cyl6, PAL.obsidian, [0, 0.62, 0], [1.8, 0.36, 1.8]);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; P(g, G.rbox, PAL.gunmetal, [Math.sin(a) * 0.82, 0.62, Math.cos(a) * 0.82], [0.5, 0.3, 0.05], [0, a, 0]); }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      pipe(g, [Math.sin(a) * 0.92, 0.8, Math.cos(a) * 0.92], [Math.sin(a) * 0.32, 2.5, Math.cos(a) * 0.32], 0.04, PAL.gunmetal, true);
    }
    P(g, G.cone6, PAL.obsidian, [0, 1.8, 0], [1.1, 1.8, 1.1]);
    for (let i = 0; i < 3; i++) { const r = P(g, G.torus, GLOW.purple, [0, 1.2 + i * 0.45, 0], [1.0 - i * 0.25, 1.0 - i * 0.25, 1], [Math.PI / 2, 0, 0], false); rig.pulse!.push(r); }
    for (const a of [0.4, 2.5, 4.6]) pipe(g, [Math.sin(a) * 0.4, 1.4, Math.cos(a) * 0.4], [Math.sin(a) * 1.05, 0.5, Math.cos(a) * 1.05], 0.05, PAL.copper, true);
    const c = P(g, G.oct, GLOW.purple, [0, 3.0, 0], [0.5, 0.75, 0.5], [0, 0, 0], false);
    rig.spin!.push({ o: c, axis: 'y', speed: 1.5 }); rig.bob = [c];
    const box = grp(g, [1.0, 0.22, 1.0]); box.rotation.y = -0.8;
    P(box, G.rbox, PAL.gunmetal, [0, 0.25, 0], [0.4, 0.5, 0.22]);
    P(box, G.box, GLOW.purple, [0, 0.35, 0.115], [0.28, 0.16, 0.01], [0, 0, 0], false);
    return { g, rig };
  },
  gemExtractor(L, max) {
    // a crystal well: a concrete wellhead with a crane arm and winch, a containment frame holding a glowing gem, shards growing with level
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 3.1, spin: [], pulse: [] };
    pad(g, 2, t);
    P(g, G.cyl8, PAL.concrete, [0, 0.38, 0], [1.5, 0.36, 1.5]);
    P(g, G.torus, TRIM[t], [0, 0.57, 0], [0.74, 0.74, 1.4], [Math.PI / 2, 0, 0]);
    P(g, G.cyl8, PAL.black, [0, 0.565, 0], [1.2, 0.01, 1.2], [0, 0, 0], false);
    const ring = P(g, G.torus, GLOW.green, [0, 0.62, 0], [0.5, 0.5, 1], [Math.PI / 2, 0, 0], false); rig.pulse!.push(ring);
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) pipe(g, [x * 0.6, 0.56, z * 0.6], [x * 0.25, 2.1, z * 0.25], 0.035, PAL.gunmetal, true);
    P(g, G.torus, TRIM[t], [0, 2.1, 0], [0.62, 0.62, 1.4], [Math.PI / 2, 0, 0], false);
    P(g, G.torus, TRIM[t], [0, 1.4, 0], [0.9, 0.9, 1.4], [Math.PI / 2, 0, 0], false);
    const gem = P(g, G.oct, GLOW.green, [0, 1.75, 0], [0.38, 0.55, 0.38], [0, 0, 0], false);
    rig.spin!.push({ o: gem, axis: 'y', speed: 1.2 }); rig.bob = [gem];
    // crane arm and winch
    P(g, G.cyl8, PAL.hazard, [-0.72, 1.0, -0.72], [0.08, 1.6, 0.08]);
    pipe(g, [-0.72, 1.75, -0.72], [-0.1, 2.3, -0.1], 0.03, PAL.hazard, true);
    pipe(g, [-0.1, 2.3, -0.1], [-0.1, 2.0, -0.1], 0.006, PAL.cable);
    P(g, G.cyl, PAL.dark, [-0.72, 0.45, -0.52], [0.16, 0.2, 0.16], [0, 0, Math.PI / 2]);
    const shards = 2 + Math.min(4, L);
    for (let i = 0; i < shards; i++) {
      const a = (i / shards) * Math.PI * 2 + 0.4;
      P(g, G.oct, GLOW.green, [Math.cos(a) * 0.82, 0.62, Math.sin(a) * 0.82], [0.1, 0.24 + (i % 2) * 0.1, 0.1], [0.3 * Math.cos(a), a, 0.3 * Math.sin(a)], false);
    }
    return { g, rig };
  },
  // ------------------------------------------------------------ decorations
  lampPost() {
    const g = new THREE.Group(); const rig: Rig = { height: 2.2, pulse: [] };
    P(g, G.cyl8, PAL.stone, [0, 0.08, 0], [0.55, 0.16, 0.55]);
    P(g, G.cyl8, PAL.dark, [0, 0.95, 0], [0.09, 1.6, 0.09]);
    P(g, G.box, PAL.dark, [0, 1.78, 0], [0.34, 0.06, 0.34]);
    const bulb = P(g, G.sphLo, GLOW.gold, [0, 1.62, 0], [0.26, 0.3, 0.26], [0, 0, 0], false); rig.pulse!.push(bulb);
    P(g, G.box, PAL.glass, [0, 1.62, 0], [0.3, 0.3, 0.3], [0, 0, 0], false);
    P(g, G.box, GLOW.cyan, [0, 1.84, 0], [0.3, 0.03, 0.3], [0, 0, 0], false); // solar panel
    return { g, rig };
  },
  flowerBed() {
    const g = new THREE.Group(); const rig: Rig = { height: 0.8 };
    P(g, G.box, PAL.wood, [0, 0.16, 0], [0.9, 0.32, 0.9]);
    P(g, G.box, PAL.dirt, [0, 0.33, 0], [0.78, 0.04, 0.78], [0, 0, 0], false);
    const cols = [PAL.red, PAL.yellow, PAL.white, M(0xff7fc0), M(0xa070ff)];
    for (let i = 0; i < 9; i++) {
      const x = ((i % 3) - 1) * 0.24, z = (Math.floor(i / 3) - 1) * 0.24;
      P(g, G.cyl8, M(0x3f8a34), [x, 0.45, z], [0.03, 0.22, 0.03], [0, 0, 0], false);
      P(g, G.ico, cols[i % cols.length], [x, 0.58, z], [0.14, 0.1, 0.14], [0, i, 0], false);
    }
    return { g, rig };
  },
  palmPlanter() {
    const g = new THREE.Group(); const rig: Rig = { height: 2 };
    P(g, G.taper, PAL.concrete, [0, 0.25, 0], [0.7, 0.5, 0.7], [Math.PI, 0, 0]);
    P(g, G.cyl8, PAL.dirt, [0, 0.49, 0], [0.55, 0.04, 0.55], [0, 0, 0], false);
    P(g, G.cyl6, PAL.wood, [0.05, 1.05, 0], [0.12, 1.1, 0.12], [0, 0, -0.08]);
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      P(g, G.cone4, M(0x3f9440, { ds: true }), [0.1 + Math.cos(a) * 0.4, 1.55, Math.sin(a) * 0.4], [0.18, 0.9, 0.05], [Math.sin(a) * 1.2, -a, -Math.cos(a) * 1.2]);
    }
    return { g, rig };
  },
  fountain() {
    const g = new THREE.Group(); const rig: Rig = { height: 1.8, pulse: [], spin: [] };
    P(g, G.cyl, PAL.concrete, [0, 0.22, 0], [1.8, 0.44, 1.8]);
    P(g, G.cyl, GLOW.pink, [0, 0.42, 0], [1.55, 0.04, 1.55], [0, 0, 0], false);
    P(g, G.cyl8, PAL.concrete, [0, 0.8, 0], [0.3, 0.8, 0.3]);
    P(g, G.cyl, PAL.concrete, [0, 1.15, 0], [0.8, 0.12, 0.8]);
    const jet = P(g, G.cone, GLOW.pink, [0, 1.5, 0], [0.25, 0.6, 0.25], [0, 0, 0], false); rig.pulse!.push(jet);
    const ring = P(g, G.torus, GLOW.pink, [0, 1.25, 0], [0.4, 0.4, 1], [Math.PI / 2, 0, 0], false); rig.spin!.push({ o: ring, axis: 'z', speed: 1 });
    return { g, rig };
  },
  bannerPole() {
    const g = new THREE.Group(); const rig: Rig = { height: 2.6, spin: [] };
    P(g, G.cyl8, PAL.stone, [0, 0.1, 0], [0.5, 0.2, 0.5]);
    P(g, G.cyl8, PAL.steel, [0, 1.3, 0], [0.06, 2.4, 0.06]);
    P(g, G.sphLo, PAL.gold, [0, 2.53, 0], [0.12, 0.12, 0.12]);
    const flag = grp(g, [0, 2.2, 0]);
    P(flag, G.box, PAL.blue, [0.38, 0, 0], [0.7, 0.45, 0.02]);
    P(flag, G.box, PAL.yellow, [0.38, 0, 0.012], [0.25, 0.25, 0.01], [0, 0, Math.PI / 4], false);
    rig.spin!.push({ o: flag, axis: 'y', speed: 0.3 });
    return { g, rig };
  },
  mechStatue() {
    const g = new THREE.Group(); const rig: Rig = { height: 2.6 };
    const bronze = M(0x9a6b3a, { m: 0.85, r: 0.35 });
    P(g, G.box, PAL.stone, [0, 0.3, 0], [1.6, 0.6, 1.6]);
    P(g, G.box, PAL.concrete, [0, 0.64, 0], [1.3, 0.08, 1.3]);
    for (const x of [-0.25, 0.25]) P(g, G.box, bronze, [x, 1.05, 0], [0.22, 0.75, 0.26]);
    P(g, G.rbox, bronze, [0, 1.75, 0], [0.8, 0.7, 0.5]);
    P(g, G.box, bronze, [0, 2.25, 0], [0.4, 0.32, 0.38]);
    P(g, G.box, GLOW.orange, [0, 2.27, 0.2], [0.26, 0.06, 0.02], [0, 0, 0], false);
    P(g, G.box, bronze, [-0.55, 1.95, 0], [0.2, 0.7, 0.22], [0, 0, 0.6]);
    P(g, G.box, bronze, [0.55, 1.6, 0.1], [0.2, 0.7, 0.22], [0.2, 0, -0.2]);
    return { g, rig };
  },
  championStatue() {
    const g = new THREE.Group(); const rig: Rig = { height: 3, spin: [] };
    const marble = M(0xeeeae2, { r: 0.3 });
    P(g, G.cyl8, marble, [0, 0.35, 0], [1.5, 0.7, 1.5]);
    P(g, G.torus, PAL.gold, [0, 0.7, 0], [0.72, 0.72, 1.5], [Math.PI / 2, 0, 0]);
    P(g, G.taper, PAL.gold, [0, 1.05, 0], [0.5, 0.7, 0.5], [Math.PI, 0, 0]);
    const cup = P(g, G.hemi, PAL.gold, [0, 1.85, 0], [0.9, 0.8, 0.9], [Math.PI, 0, 0]);
    for (const x of [-0.5, 0.5]) P(g, G.torus, PAL.gold, [x, 1.75, 0], [0.25, 0.25, 2], [0, 0, 0]);
    const star = P(g, G.oct, GLOW.gold, [0, 2.6, 0], [0.3, 0.42, 0.3], [0, 0, 0], false);
    rig.spin!.push({ o: star, axis: 'y', speed: 1 }); rig.bob = [star]; void cup;
    return { g, rig };
  },
  frostGlobe() {
    const g = new THREE.Group(); const rig: Rig = { height: 2.4, spin: [] };
    P(g, G.cyl, PAL.wood, [0, 0.25, 0], [1.3, 0.5, 1.3]);
    P(g, G.torus, PAL.gold, [0, 0.5, 0], [0.62, 0.62, 1.5], [Math.PI / 2, 0, 0]);
    P(g, G.hemi, M(0xf4f8ff, { r: 0.8 }), [0, 0.5, 0], [1.1, 0.35, 1.1]);
    const tree = grp(g, [0, 0.62, 0]);
    P(tree, G.cone, M(0x2c6636), [0, 0.45, 0], [0.5, 0.8, 0.5]);
    P(tree, G.oct, GLOW.gold, [0, 0.92, 0], [0.12, 0.16, 0.12], [0, 0, 0], false);
    rig.spin!.push({ o: tree, axis: 'y', speed: 0.4 });
    P(g, G.sph, M(0xdff6ff, { m: 0.1, r: 0.02, t: 0.3 }), [0, 1.2, 0], [1.3, 1.3, 1.3], [0, 0, 0], false);
    return { g, rig };
  },
  chromeStatue() {
    const g = new THREE.Group(); const rig: Rig = { height: 4.2, pulse: [] };
    const chrome = M(0xdfe6ee, { m: 1, r: 0.08 });
    P(g, G.box, PAL.obsidian, [0, 0.3, 0], [2.6, 0.6, 2.6]);
    P(g, G.box, GLOW.cyan, [0, 0.62, 0], [2.4, 0.04, 2.4], [0, 0, 0], false);
    for (const x of [-0.45, 0.45]) { P(g, G.box, chrome, [x, 1.25, 0], [0.4, 1.2, 0.45]); P(g, G.box, chrome, [x, 0.72, 0.1], [0.5, 0.16, 0.7]); }
    P(g, G.rbox, chrome, [0, 2.45, 0], [1.4, 1.2, 0.9]);
    const core = P(g, G.cyl, GLOW.cyan, [0, 2.5, 0.46], [0.36, 0.06, 0.36], [Math.PI / 2, 0, 0], false); rig.pulse!.push(core);
    for (const x of [-0.95, 0.95]) P(g, G.capsule, chrome, [x, 2.3, 0], [0.32, 0.6, 0.32], [0, 0, x > 0 ? -0.15 : 0.15]);
    P(g, G.rbox, chrome, [0, 3.35, 0], [0.62, 0.55, 0.6]);
    P(g, G.box, GLOW.cyan, [0, 3.38, 0.31], [0.42, 0.08, 0.02], [0, 0, 0], false);
    return { g, rig };
  },
  engineerBust() {
    const g = new THREE.Group(); const rig: Rig = { height: 1.8 };
    const bronze = M(0x9a6b3a, { m: 0.85, r: 0.35 });
    P(g, G.box, M(0xeeeae2, { r: 0.3 }), [0, 0.4, 0], [0.6, 0.8, 0.6]);
    P(g, G.box, bronze, [0, 0.95, 0], [0.7, 0.3, 0.4]);
    P(g, G.sph, bronze, [0, 1.3, 0], [0.42, 0.48, 0.42]);
    P(g, G.hemi, PAL.yellow, [0, 1.45, 0], [0.5, 0.36, 0.5]); // hard hat
    P(g, G.cyl, PAL.yellow, [0, 1.45, 0.05], [0.6, 0.03, 0.62], [0, 0, 0], false);
    return { g, rig };
  },
  crystalSpire() {
    const g = new THREE.Group(); const rig: Rig = { height: 2.2, spin: [] };
    P(g, G.cyl6, PAL.obsidian, [0, 0.15, 0], [0.7, 0.3, 0.7]);
    const c = P(g, G.oct, GLOW.blue, [0, 1.2, 0], [0.45, 1.4, 0.45], [0, 0, 0], false);
    rig.spin!.push({ o: c, axis: 'y', speed: 0.6 }); rig.bob = [c];
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; P(g, G.oct, GLOW.cyan, [Math.cos(a) * 0.32, 0.4, Math.sin(a) * 0.32], [0.1, 0.3, 0.1], [0, a, 0.3], false); }
    return { g, rig };
  },
  goldStorage(L, max) {
    // a bank vault: a reinforced concrete block with armoured corners, a round vault door with a wheel, gold bars stacked on the roof and a security camera
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 2.3, pulse: [] };
    pad(g, 3, t);
    P(g, G.rbox, PAL.concrete, [0, 0.95, -0.1], [2.3, 1.45, 1.9]);
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) P(g, G.box, PAL.gunmetal, [x * 1.12, 0.95, -0.1 + z * 0.92], [0.16, 1.5, 0.16]);
    for (const y of [0.42, 1.48]) P(g, G.box, PAL.gunmetal, [0, y, 0.86], [2.3, 0.08, 0.04]);
    P(g, G.cyl, PAL.gunmetal, [0, 0.95, 0.86], [1.12, 0.06, 1.12], [Math.PI / 2, 0, 0]);
    P(g, G.cyl, PAL.steel, [0, 0.95, 0.9], [0.98, 0.1, 0.98], [Math.PI / 2, 0, 0]);
    P(g, G.torus, TRIM[t], [0, 0.95, 0.95], [0.98, 0.98, 1.4], [0, 0, 0], false);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; P(g, G.cyl6, PAL.chrome, [Math.sin(a) * 0.41, 0.95 + Math.cos(a) * 0.41, 0.955], [0.05, 0.03, 0.05], [Math.PI / 2, 0, 0], false); }
    P(g, G.torus, PAL.chrome, [0, 0.95, 0.99], [0.34, 0.34, 1], [0, 0, 0], false);
    for (let i = 0; i < 3; i++) P(g, G.box, PAL.chrome, [0, 0.95, 0.99], [0.34, 0.03, 0.03], [0, 0, i * Math.PI / 3], false);
    for (const y of [0.72, 1.18]) P(g, G.cyl, PAL.dark, [-0.55, y, 0.9], [0.09, 0.16, 0.09]);
    P(g, G.box, PAL.wood, [0, 1.72, -0.1], [1.6, 0.06, 1.2]);
    const bar = M(0xe8b532, { m: 1, r: 0.22, e: 0x6a4a00, ei: 0.35 });
    const n = 3 + Math.min(9, Math.floor(L / 2));
    for (let i = 0; i < n; i++) {
      const layer = Math.floor(i / 6), k = i % 6;
      P(g, G.rbox, bar, [-0.5 + (k % 3) * 0.5, 1.82 + layer * 0.13, -0.35 + Math.floor(k / 3) * 0.5 + layer * 0.08], [0.42, 0.12, 0.2], [0, layer * 0.4, 0]);
    }
    P(g, G.rbox, PAL.dark, [1.05, 1.62, 0.78], [0.14, 0.1, 0.22], [0.3, -0.6, 0]);
    P(g, G.cyl, PAL.lens, [1.0, 1.6, 0.88], [0.06, 0.03, 0.06], [Math.PI / 2, -0.6, 0]);
    const lamp = P(g, G.sphLo, GLOW.orange, [-1.12, 1.76, 0.82], [0.1, 0.1, 0.1], [0, 0, 0], false); rig.pulse!.push(lamp);
    return { g, rig };
  },
  plasmaStorage(L, max) {
    // a pressurised plasma tank: a glass cylinder in steel bands and ribs, a domed cap with valves, a caged ladder and an outlet pipe
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 2.7, pulse: [] };
    pad(g, 3, t);
    P(g, G.cyl, PAL.concrete, [0, 0.3, 0], [2.35, 0.16, 2.35]);
    P(g, G.cyl, TRIM[t], [0, 0.45, 0], [2.2, 0.16, 2.2]);
    P(g, G.cyl, PAL.glass, [0, 1.35, 0], [1.95, 1.65, 1.95], [0, 0, 0], false);
    const liq = P(g, G.cyl, GLOW.pink, [0, 1.2, 0], [1.75, 1.25, 1.75], [0, 0, 0], false); rig.pulse!.push(liq);
    for (const y of [0.8, 1.35, 1.9]) P(g, G.torus, TRIM[t], [0, y, 0], [1.76, 1.76, 1.1], [Math.PI / 2, 0, 0], false);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; P(g, G.box, PAL.gunmetal, [Math.sin(a) * 0.99, 1.35, Math.cos(a) * 0.99], [0.08, 1.7, 0.06], [0, a, 0]); }
    P(g, G.cyl, TRIM[t], [0, 2.22, 0], [2.1, 0.12, 2.1]);
    P(g, G.hemi, PAL.steel, [0, 2.27, 0], [1.6, 0.55, 1.6]);
    for (const x of [-0.35, 0.35]) { P(g, G.cyl8, PAL.dark, [x, 2.55, 0.1], [0.1, 0.2, 0.1]); P(g, G.torus, PAL.red, [x, 2.67, 0.1], [0.18, 0.18, 1.5], [Math.PI / 2, 0, 0], false); }
    pipe(g, [0, 2.5, -0.3], [0, 2.85, -0.3], 0.05, PAL.iron, true);
    for (const x of [-0.13, 0.13]) P(g, G.box, PAL.iron, [x, 1.4, 1.12], [0.03, 1.9, 0.03]);
    for (let i = 0; i < 8; i++) P(g, G.box, PAL.iron, [0, 0.62 + i * 0.22, 1.12], [0.26, 0.025, 0.025], [0, 0, 0], false);
    for (const y of [1.3, 1.7, 2.1]) P(g, G.torus, PAL.iron, [0, y, 1.2], [0.42, 0.42, 0.5], [Math.PI / 2, 0, 0], false);
    pipe(g, [0.85, 0.6, 0.4], [1.3, 0.35, 0.6], 0.07, PAL.copper, true);
    P(g, G.cyl, PAL.white, [-0.75, 0.75, 0.66], [0.14, 0.02, 0.14], [Math.PI / 2, -0.85, 0], false);
    return { g, rig };
  },
  darkStorage(L, max) {
    // a spherical pressure vessel on braced legs, with an equator band, a ladder to a top platform and glowing containment rings
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 2.9, pulse: [] };
    pad(g, 3, t);
    const legs: [number, number][] = [];
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; legs.push([Math.sin(a) * 0.86, Math.cos(a) * 0.86]); }
    legs.forEach(([x, z], i) => {
      P(g, G.cyl8, TRIM[t], [x, 0.85, z], [0.13, 1.3, 0.13]);
      P(g, G.cyl8, PAL.concrete, [x, 0.27, z], [0.26, 0.1, 0.26]);
      const [x2, z2] = legs[(i + 1) % 6];
      pipe(g, [x, 1.3, z], [x2, 0.4, z2], 0.022, PAL.gunmetal, true);
    });
    P(g, G.sph, PAL.obsidian, [0, 1.65, 0], [2.0, 2.0, 2.0]);
    P(g, G.torus, PAL.gunmetal, [0, 1.65, 0], [1.76, 1.76, 1.2], [Math.PI / 2, 0, 0], false);
    for (let i = 0; i < 2; i++) { const r = P(g, G.torus, GLOW.purple, [0, 1.65, 0], [2.25, 2.25, 1.2], [Math.PI / 2 + i * 0.6, 0, i * 0.8], false); rig.pulse!.push(r); }
    P(g, G.cyl8, PAL.gunmetal, [0, 2.68, 0], [0.5, 0.06, 0.5]);
    P(g, G.cyl8, PAL.dark, [0, 2.8, 0], [0.12, 0.2, 0.12]);
    for (const x of [-0.12, 0.12]) pipe(g, [x, 0.25, 1.2], [x, 2.6, 0.25], 0.018, PAL.iron, true);
    for (let i = 0; i < 9; i++) { const k = i / 8; P(g, G.box, PAL.iron, [0, 0.4 + k * 2.1, 1.12 - k * 0.85], [0.24, 0.02, 0.02], [0, 0, 0], false); }
    pipe(g, [0, 0.7, 0], [1.3, 0.35, -0.6], 0.06, PAL.copper, true);
    return { g, rig };
  },
  builderHut(L, max) {
    // a workshop shed with a sloped corrugated roof, a workbench and toolbox outside, gas bottles and the builder robot
    const g = new THREE.Group(); const rig: Rig = { height: 1.8, spin: [] };
    pad(g, 2, 0);
    P(g, G.rbox, PAL.wood, [0, 0.6, -0.12], [1.3, 0.78, 1.0]);
    P(g, G.box, PAL.red, [0, 1.07, -0.12], [1.48, 0.05, 1.2], [0.16, 0, 0]);
    for (let i = 0; i < 7; i++) P(g, G.box, PAL.red, [-0.66 + i * 0.22, 1.09, -0.12], [0.04, 0.03, 1.2], [0.16, 0, 0], false);
    P(g, G.box, PAL.dark, [-0.25, 0.52, 0.385], [0.36, 0.58, 0.02]);
    P(g, G.box, WARM, [0.3, 0.68, 0.385], [0.3, 0.2, 0.02], [0, 0, 0], false);
    const bench = grp(g, [-0.42, 0.22, 0.62]);
    P(bench, G.box, PAL.wood, [0, 0.3, 0], [0.5, 0.05, 0.25]);
    for (const x of [-0.2, 0.2]) P(bench, G.box, PAL.dark, [x, 0.14, 0], [0.04, 0.28, 0.2]);
    P(bench, G.rbox, PAL.red, [0.1, 0.38, 0], [0.18, 0.1, 0.1]);
    P(bench, G.box, PAL.steel, [-0.12, 0.35, 0.02], [0.14, 0.02, 0.04], [0, 0.5, 0], false);
    for (const z of [-0.45, -0.25]) P(g, G.capsule, PAL.hazard, [0.75, 0.42, z], [0.12, 0.16, 0.12]);
    const bot = grp(g, [0.5, 0.2, 0.62]); robotMini(bot, PAL.hazard, GLOW.cyan, 0.45);
    rig.bob = [bot];
    return { g, rig };
  },
  armyCamp(L, max) {
    // a field camp: a sandbag perimeter, a campfire ringed with stones, canvas tents in the corners, supply crates, a radio and a flag
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 1.4, pulse: [], spin: [] };
    P(g, G.cyl, PAL.dirt, [0, 0.05, 0], [3.7, 0.1, 3.7], [0, 0, 0], false);
    sandbags(g, 1.72, 0.14, 2, 0.4);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; P(g, G.dodec, PAL.stone, [Math.sin(a) * 0.4, 0.14, Math.cos(a) * 0.4], [0.16, 0.12, 0.16], [i, i * 2, 0]); }
    for (let i = 0; i < 3; i++) P(g, G.cyl8, PAL.wood, [0, 0.16, 0], [0.08, 0.6, 0.08], [Math.PI / 2, i * 1.05, 0]);
    const f = P(g, G.ico, GLOW.orange, [0, 0.42, 0], [0.32, 0.42, 0.32], [0, 0, 0], false); rig.pulse!.push(f); rig.spin!.push({ o: f, axis: 'y', speed: 2 });
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const tent = grp(g, [x * 1.62, 0.06, z * 1.62]); tent.rotation.y = Math.atan2(x, z) + Math.PI / 2;
      for (const s of [-1, 1]) P(tent, G.box, PAL.canvas, [0, 0.2, s * 0.13], [0.56, 0.025, 0.36], [s * 0.9, 0, 0]);
      for (const e of [-1, 1]) P(tent, G.box, e > 0 ? PAL.dark : PAL.canvas, [e * 0.27, 0.08, 0], [0.02, 0.4, 0.4], [Math.PI / 4, 0, 0], false);
      P(tent, G.cyl8, PAL.wood, [0, 0.35, 0], [0.02, 0.6, 0.02], [0, 0, Math.PI / 2]);
    }
    crate(g, [-0.9, 0.1, 0.55], 0.36, 0.4); crate(g, [-0.75, 0.1, 0.92], 0.3, -0.3, PAL.wood);
    const radio = grp(g, [0.85, 0.1, -0.55]);
    P(radio, G.rbox, PAL.olive, [0, 0.15, 0], [0.3, 0.3, 0.2]);
    P(radio, G.box, GLOW.green, [0, 0.2, 0.105], [0.14, 0.06, 0.01], [0, 0, 0], false);
    P(radio, G.cyl8, PAL.dark, [0.1, 0.55, 0], [0.012, 0.6, 0.012]);
    P(g, G.cyl8, PAL.steel, [1.55, 0.9, -0.2], [0.05, 1.6, 0.05]);
    P(g, G.plane, M(0x2f6fb5, { ds: true }), [1.83, 1.45, -0.2], [0.55, 0.35, 1], [0, 0, 0], false);
    return { g, rig };
  },
  barracks(L, max) {
    // a corrugated arched (Quonset) barracks hut with a roll-up door, lit windows, roof vents, an air-con unit and a flag
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 2.3 };
    pad(g, 3, t, true);
    P(g, G.rbox, PAL.concrete, [0, 0.3, 0], [2.4, 0.16, 2.3]);
    P(g, G.halfCyl, PAL.olive, [0, 0.38, 0], [2.2, 2.2, 2.2], [0, Math.PI / 2, Math.PI / 2]);
    for (const z of [-0.8, -0.27, 0.27, 0.8]) P(g, G.torus, PAL.gunmetal, [0, 0.38, z], [2.2, 2.2, 0.4], [0, 0, 0], false);
    P(g, G.box, PAL.gunmetal, [0, 0.72, 1.11], [0.95, 0.72, 0.03]);
    for (let i = 0; i < 6; i++) P(g, G.box, PAL.dark, [0, 0.42 + i * 0.12, 1.13], [0.9, 0.012, 0.01], [0, 0, 0], false);
    hazardStripe(g, [0, 0.36, 1.2], 1.0, 0, 5);
    for (const x of [-0.75, 0.75]) P(g, G.box, WARM, [x, 0.62, 1.11], [0.22, 0.16, 0.02], [0, 0, 0], false);
    P(g, G.box, ACCENT[t], [0, 1.15, 1.115], [0.8, 0.07, 0.02], [0, 0, 0], false);
    for (const z of [-0.5, 0.4]) { P(g, G.cyl, PAL.gunmetal, [0, 1.5, z], [0.16, 0.14, 0.16]); P(g, G.cyl, PAL.dark, [0, 1.6, z], [0.22, 0.04, 0.22]); }
    const ac = grp(g, [1.12, 0.22, -0.3]);
    P(ac, G.rbox, PAL.white, [0.08, 0.2, 0], [0.22, 0.4, 0.5]);
    P(ac, G.cyl, PAL.dark, [0.2, 0.2, 0], [0.32, 0.01, 0.32], [0, 0, Math.PI / 2], false);
    P(g, G.cyl8, PAL.steel, [-1.0, 1.5, -0.95], [0.05, 2.4, 0.05]);
    P(g, G.plane, M(0xc0392b, { ds: true }), [-0.72, 2.45, -0.95], [0.55, 0.35, 1], [0, 0, 0], false);
    return { g, rig };
  },
  squadFoundry(L, max) {
    // a brick factory with a sawtooth roof of skylights, two chimneys, a turning gear, a loading door and a conveyor
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 2.8, spin: [], smoke: [] };
    pad(g, 3, t, true);
    P(g, G.box, PAL.stone, [0, 0.85, 0], [2.4, 1.3, 2.2]);
    P(g, G.box, PAL.concrete, [0, 1.52, 0], [2.5, 0.06, 2.3]);
    for (let i = 0; i < 3; i++) {
      const z = -0.72 + i * 0.72;
      P(g, G.box, PAL.gunmetal, [0, 1.72, z - 0.1], [2.42, 0.04, 0.72], [-0.5, 0, 0]);
      P(g, G.box, M(0xbfe2ff, { e: 0x5f9fd0, ei: 0.5 }), [0, 1.72, z + 0.24], [2.38, 0.3, 0.02], [0, 0, 0], false);
    }
    for (const x of [-0.7, 0.4]) {
      P(g, G.cyl, PAL.stone, [x, 2.2, -0.75], [0.36, 1.4, 0.36]);
      P(g, G.cyl, PAL.iron, [x, 2.92, -0.75], [0.42, 0.08, 0.42]);
      rig.smoke!.push(new THREE.Vector3(x, 3.0, -0.75));
    }
    const gear = grp(g, [0.5, 0.95, 1.12]);
    P(gear, G.cyl8, TRIM[t], [0, 0, 0], [0.75, 0.1, 0.75], [Math.PI / 2, 0, 0]);
    for (let i = 0; i < 8; i++) P(gear, G.box, TRIM[t], [Math.sin(i * Math.PI / 4) * 0.42, Math.cos(i * Math.PI / 4) * 0.42, 0], [0.13, 0.13, 0.1], [0, 0, -i * Math.PI / 4]);
    rig.spin!.push({ o: gear, axis: 'z', speed: 1.5 });
    P(g, G.box, PAL.gunmetal, [-0.55, 0.62, 1.105], [0.8, 0.75, 0.03]);
    for (let i = 0; i < 5; i++) P(g, G.box, PAL.dark, [-0.55, 0.32 + i * 0.13, 1.125], [0.76, 0.012, 0.01], [0, 0, 0], false);
    P(g, G.box, ACCENT[t], [-0.55, 1.08, 1.115], [0.7, 0.06, 0.02], [0, 0, 0], false);
    const conv = pipe(g, [-0.55, 0.3, 1.15], [-0.55, 0.3, 1.5], 0.12, PAL.rubber, true); conv.scale.x = 2.2; conv.scale.z = 0.3;
    crate(g, [-0.55, 0.36, 1.38], 0.24, 0);
    return { g, rig };
  },
  lab(L, max) {
    // a research observatory: a white dome with a slit, a glowing window band, an entrance, a spinning dish, solar panels and a search radar
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 2.9, spin: [], pulse: [] };
    pad(g, 3, t);
    P(g, G.cyl8, PAL.concrete, [0, 0.5, 0], [2.4, 0.6, 2.4]);
    P(g, G.hemi, PAL.white, [0, 0.8, 0], [2.1, 1.9, 2.1]);
    P(g, G.torus, PAL.gunmetal, [0, 0.82, 0], [2.05, 2.05, 0.8], [Math.PI / 2, 0, 0], false);
    P(g, G.box, PAL.dark, [0, 1.35, 0.62], [0.3, 0.06, 0.9], [-0.95, 0, 0]);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.6; P(g, G.box, GLOW.cyan, [Math.sin(a) * 1.13, 0.6, Math.cos(a) * 1.13], [0.3, 0.16, 0.04], [0, a, 0], false); }
    P(g, G.rbox, PAL.gunmetal, [0, 0.55, 1.15], [0.6, 0.55, 0.3]);
    P(g, G.box, PAL.tinted, [0, 0.5, 1.305], [0.3, 0.42, 0.01], [0, 0, 0], false);
    const dish = grp(g, [0, 1.95, 0]);
    P(dish, G.cyl8, PAL.dark, [0, 0.15, 0], [0.12, 0.4, 0.12]);
    const d = grp(dish, [0, 0.4, 0]); d.rotation.x = -0.7;
    P(d, G.cone, PAL.white, [0, 0.1, 0], [0.8, 0.3, 0.8], [Math.PI, 0, 0]);
    P(d, G.sphLo, GLOW.cyan, [0, 0.3, 0], [0.12, 0.12, 0.12], [0, 0, 0], false);
    rig.spin!.push({ o: dish, axis: 'y', speed: 0.7 });
    for (const x of [-0.75, 0.75]) { const sp = grp(g, [x, 0.8, -1.05]); P(sp, G.cyl8, PAL.dark, [0, 0.1, 0], [0.04, 0.2, 0.04]); P(sp, G.box, PAL.tinted, [0, 0.22, 0], [0.6, 0.025, 0.36], [0.5, 0, 0]); P(sp, G.box, PAL.steel, [0, 0.235, 0], [0.62, 0.01, 0.01], [0.5, 0, 0], false); }
    radar(g, rig, [1.05, 0.8, 0.75], 0.5, 0.45);
    return { g, rig };
  },
  forge(L, max) {
    // a brick foundry furnace with a glowing mouth in an iron frame, a tall chimney, an anvil with a hot ingot, a quench tank and coal
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 2.7, pulse: [], smoke: [] };
    pad(g, 3, t);
    P(g, G.rbox, PAL.stone, [0, 0.85, -0.25], [2.1, 1.3, 1.5]);
    P(g, G.box, PAL.iron, [0, 0.75, 0.51], [1.0, 0.68, 0.06]);
    const mouth = P(g, G.box, GLOW.orange, [0, 0.72, 0.545], [0.78, 0.48, 0.02], [0, 0, 0], false); rig.pulse!.push(mouth);
    P(g, G.box, TRIM[t], [0, 1.55, 0.5], [2.15, 0.1, 0.1], [0, 0, 0], false);
    P(g, G.box, PAL.stone, [0.6, 2.0, -0.55], [0.5, 1.6, 0.5]);
    P(g, G.rbox, PAL.iron, [0.6, 2.82, -0.55], [0.6, 0.08, 0.6]);
    rig.smoke!.push(new THREE.Vector3(0.6, 2.95, -0.55));
    pipe(g, [-0.6, 1.5, -0.4], [-0.6, 2.0, -0.4], 0.09, PAL.iron, true);
    const anvil = grp(g, [-0.62, 0.22, 0.85]);
    P(anvil, G.box, PAL.wood, [0, 0.12, 0], [0.24, 0.24, 0.24]);
    P(anvil, G.box, PAL.gunmetal, [0, 0.28, 0], [0.14, 0.1, 0.12]);
    P(anvil, G.rbox, PAL.gunmetal, [0, 0.38, 0], [0.42, 0.1, 0.18]);
    P(anvil, G.cone, PAL.gunmetal, [0.28, 0.38, 0], [0.1, 0.18, 0.1], [0, 0, -Math.PI / 2]);
    P(anvil, G.box, GLOW.orange, [0, 0.445, 0], [0.18, 0.03, 0.06], [0, 0, 0], false);
    P(g, G.rbox, PAL.iron, [0.55, 0.38, 0.85], [0.5, 0.32, 0.36]);
    P(g, G.box, M(0x1e3442, { m: 0.2, r: 0.05 }), [0.55, 0.53, 0.85], [0.42, 0.01, 0.28], [0, 0, 0], false);
    for (let i = 0; i < 7; i++) P(g, G.dodec, PAL.black, [-1.0 + (i % 3) * 0.13, 0.28 + Math.floor(i / 3) * 0.08, -0.95 + (i % 2) * 0.12], [0.14, 0.11, 0.14], [i, i, 0]);
    return { g, rig };
  },
  mechHangar(L, max) {
    // an open-front maintenance hangar: a steel portal frame, a corrugated roof, a lit back wall, a gantry crane and glowing service pads
    const g = new THREE.Group(); const rig: Rig = { height: 3 };
    pad(g, 4, 2, true);
    P(g, G.box, PAL.olive, [0, 1.4, -1.6], [3.6, 2.6, 0.2]);
    for (let i = 0; i < 6; i++) P(g, G.box, PAL.dark, [-1.5 + i * 0.6, 1.4, -1.49], [0.03, 2.5, 0.02], [0, 0, 0], false);
    P(g, G.box, GLOW.cyan, [0, 2.3, -1.48], [2.2, 0.2, 0.03], [0, 0, 0], false);
    for (const x of [-1.72, 1.72]) for (const z of [-1.5, 0.35]) P(g, G.box, PAL.gunmetal, [x, 1.45, z], [0.18, 2.5, 0.18]);
    for (const x of [-1.72, 1.72]) P(g, G.box, PAL.gunmetal, [x, 2.65, -0.58], [0.16, 0.16, 2.0]);
    P(g, G.box, PAL.steel, [0, 2.82, -0.6], [3.75, 0.08, 2.3], [0.06, 0, 0]);
    for (let i = 0; i < 9; i++) P(g, G.box, PAL.steel, [-1.8 + i * 0.45, 2.85, -0.6], [0.04, 0.04, 2.3], [0.06, 0, 0], false);
    P(g, G.box, PAL.hazard, [0, 2.55, 0.35], [3.3, 0.16, 0.14]);
    P(g, G.box, PAL.dark, [0.4, 2.42, 0.35], [0.3, 0.12, 0.2]);
    pipe(g, [0.4, 2.36, 0.35], [0.4, 1.7, 0.35], 0.008, PAL.cable);
    P(g, G.box, PAL.hazard, [0.4, 1.66, 0.35], [0.12, 0.08, 0.06]);
    for (const x of [-1.1, 0, 1.1]) { P(g, G.cyl, PAL.gunmetal, [x, 0.25, -0.6], [0.9, 0.08, 0.9]); P(g, G.torus, GLOW.blue, [x, 0.3, -0.6], [0.9, 0.9, 1], [Math.PI / 2, 0, 0], false); }
    const rack = grp(g, [-1.45, 0.22, -1.25]);
    P(rack, G.box, PAL.red, [0, 0.4, 0], [0.4, 0.8, 0.25]);
    for (let i = 0; i < 3; i++) P(rack, G.box, PAL.dark, [0, 0.2 + i * 0.25, 0.13], [0.36, 0.01, 0.01], [0, 0, 0], false);
    return { g, rig };
  },
  droneBay(L, max) {
    // a drone pad: a round landing deck with an H marking and edge lights, a hovering quadcopter, a control booth and a radar
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 2.4, spin: [], bob: [] };
    pad(g, 3, t);
    P(g, G.cyl, PAL.concrete, [0, 0.32, 0], [2.5, 0.2, 2.5]);
    P(g, G.cyl, PAL.dark, [0, 0.425, 0], [2.3, 0.01, 2.3], [0, 0, 0], false);
    P(g, G.torus, PAL.hazard, [0, 0.43, 0], [1.9, 1.9, 0.2], [Math.PI / 2, 0, 0], false);
    for (const x of [-0.3, 0.3]) P(g, G.box, PAL.white, [x, 0.432, 0], [0.12, 0.005, 0.8], [0, 0, 0], false);
    P(g, G.box, PAL.white, [0, 0.432, 0], [0.6, 0.005, 0.12], [0, 0, 0], false);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; P(g, G.box, GLOW.green, [Math.sin(a) * 1.18, 0.45, Math.cos(a) * 1.18], [0.08, 0.04, 0.08], [0, a, 0], false); }
    const d = grp(g, [0, 1.5, 0]);
    quadFrame(d, rig, PAL.white, 0.8);
    rig.bob!.push(d);
    const booth = grp(g, [1.1, 0.22, 1.1]); booth.rotation.y = -0.8;
    P(booth, G.rbox, PAL.gunmetal, [0, 0.3, 0], [0.4, 0.6, 0.35]);
    P(booth, G.box, PAL.tinted, [0, 0.42, 0.18], [0.3, 0.18, 0.01], [0, 0, 0], false);
    radar(g, rig, [-1.1, 0.22, 1.1], 0.45, 0.5);
    return { g, rig };
  },
  allianceBeacon(L, max) {
    // a comms tower: a tapered three-leg lattice mast with braces, a rotating beacon lamp, relay dishes, a base hut and the alliance flag
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 3.6, spin: [], pulse: [] };
    pad(g, 3, t);
    P(g, G.cyl8, PAL.concrete, [0, 0.36, 0], [1.6, 0.28, 1.6]);
    const legs: V3[] = [0, 1, 2].map(i => { const a = (i / 3) * Math.PI * 2; return [Math.sin(a) * 0.6, 0.5, Math.cos(a) * 0.6] as V3; });
    const tops: V3[] = [0, 1, 2].map(i => { const a = (i / 3) * Math.PI * 2; return [Math.sin(a) * 0.15, 3.0, Math.cos(a) * 0.15] as V3; });
    for (let i = 0; i < 3; i++) {
      pipe(g, legs[i], tops[i], 0.04, PAL.steel, true);
      for (let k = 0; k < 4; k++) {
        const lerp = (a: V3, b: V3, u: number): V3 => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
        const j = (i + 1) % 3;
        pipe(g, lerp(legs[i], tops[i], k / 4), lerp(legs[j], tops[j], (k + 1) / 4), 0.015, PAL.steel);
      }
    }
    P(g, G.torus, TRIM[t], [0, 3.0, 0], [0.5, 0.5, 1.5], [Math.PI / 2, 0, 0], false);
    const lamp = grp(g, [0, 3.2, 0]);
    P(lamp, G.cyl8, PAL.gunmetal, [0, -0.08, 0], [0.3, 0.1, 0.3]);
    P(lamp, G.sph, GLOW.gold, [0, 0.06, 0], [0.28, 0.28, 0.28], [0, 0, 0], false);
    P(lamp, G.box, PAL.dark, [0, 0.06, -0.16], [0.32, 0.3, 0.06]);
    rig.spin!.push({ o: lamp, axis: 'y', speed: 1.2 }); rig.pulse!.push(lamp.children[1]);
    for (const [y, a] of [[2.2, 0.5], [1.6, 2.6]]) { const ds = grp(g, [Math.sin(a) * 0.32, y, Math.cos(a) * 0.32]); ds.rotation.y = a; P(ds, G.cone, PAL.white, [0, 0, 0.12], [0.38, 0.12, 0.38], [-Math.PI / 2, 0, 0]); P(ds, G.cyl8, PAL.dark, [0, 0, 0.02], [0.05, 0.1, 0.05], [Math.PI / 2, 0, 0]); }
    const hut = grp(g, [-0.85, 0.22, 0.85]); hut.rotation.y = 0.8;
    P(hut, G.rbox, PAL.white, [0, 0.25, 0], [0.5, 0.5, 0.4]);
    P(hut, G.box, PAL.dark, [0, 0.2, 0.205], [0.16, 0.32, 0.01], [0, 0, 0], false);
    P(g, G.cyl8, PAL.dark, [0.95, 1.2, 0.85], [0.05, 2.0, 0.05]);
    P(g, G.plane, M(0x3f8fff, { ds: true }), [1.2, 1.95, 0.85], [0.5, 0.6, 1], [0, 0, 0], false);
    return { g, rig };
  },
  sentinelBay(L, max) {
    // a guardian station: a hexagonal platform with a railing, four sensor pylons, a guard booth with a radar and a floating emblem
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 2.6, spin: [], bob: [], pulse: [] };
    pad(g, 3, t, true);
    P(g, G.cyl6, PAL.concrete, [0, 0.32, 0], [2.5, 0.22, 2.5]);
    P(g, G.torus, GLOW.green, [0, 0.45, 0], [1.8, 1.8, 1], [Math.PI / 2, 0, 0], false);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; P(g, G.cyl8, PAL.steel, [Math.sin(a) * 1.15, 0.65, Math.cos(a) * 1.15], [0.04, 0.45, 0.04]); const b = (i + 0.5) / 6 * Math.PI * 2; P(g, G.box, PAL.steel, [Math.sin(b) * 1.0, 0.85, Math.cos(b) * 1.0], [1.15, 0.035, 0.035], [0, b + Math.PI / 2, 0], false); }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      P(g, G.cyl6, TRIM[t], [Math.sin(a) * 0.85, 1.0, Math.cos(a) * 0.85], [0.22, 1.3, 0.22]);
      P(g, G.cyl6, PAL.gunmetal, [Math.sin(a) * 0.85, 1.7, Math.cos(a) * 0.85], [0.3, 0.12, 0.3]);
      const o = P(g, G.sphLo, GLOW.green, [Math.sin(a) * 0.85, 1.85, Math.cos(a) * 0.85], [0.17, 0.17, 0.17], [0, 0, 0], false); rig.pulse!.push(o);
    }
    const em = grp(g, [0, 1.6, 0]);
    P(em, G.oct, GLOW.green, [0, 0, 0], [0.45, 0.72, 0.45], [0, 0, 0], false);
    P(em, G.torus, TRIM[t], [0, 0, 0], [0.85, 0.85, 1], [Math.PI / 2, 0, 0], false);
    rig.spin!.push({ o: em, axis: 'y', speed: 1 }); rig.bob!.push(em);
    radar(g, rig, [1.12, 0.22, -1.12], 0.45, 0.5);
    return { g, rig };
  },
  autocannon(L, max) {
    // twin anti-aircraft autocannon: armoured cradle, cooled barrels with muzzle brakes, ammo drums and a gun shield
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 1.9 };
    pad(g, 3, t, true);
    const y = turretBase(g, t, 1.05, 0.5);
    const tur = grp(g, [0, y, 0]);
    const body = t >= 3 ? PAL.gold : PAL.olive;
    P(tur, G.cyl8, PAL.gunmetal, [0, 0.08, 0], [1.25, 0.16, 1.25]);
    for (const x of [-0.42, 0.42]) P(tur, G.rbox, body, [x, 0.42, -0.05], [0.14, 0.6, 0.8]);
    P(tur, G.cyl, PAL.dark, [0, 0.5, 0], [0.18, 0.98, 0.18], [0, 0, Math.PI / 2]);
    P(tur, G.rbox, body, [0, 0.5, -0.12], [0.62, 0.4, 0.78]);
    P(tur, G.rbox, body, [0, 0.66, 0.36], [0.98, 0.46, 0.06], [-0.22, 0, 0]);
    P(tur, G.box, PAL.hazard, [0, 0.45, 0.41], [0.9, 0.05, 0.01], [-0.22, 0, 0], false);
    for (const x of [-0.6, 0.6]) { P(tur, G.cyl, body, [x, 0.48, -0.15], [0.36, 0.22, 0.36], [0, 0, Math.PI / 2]); P(tur, G.cyl, PAL.dark, [x * 1.19, 0.48, -0.15], [0.22, 0.02, 0.22], [0, 0, Math.PI / 2], false); }
    P(tur, G.rbox, PAL.dark, [0.22, 0.86, -0.25], [0.12, 0.14, 0.2]);
    P(tur, G.cyl, PAL.lens, [0.22, 0.86, -0.14], [0.07, 0.03, 0.07], [Math.PI / 2, 0, 0]);
    P(tur, G.box, ACCENT[t], [0, 0.71, -0.12], [0.4, 0.02, 0.5], [0, 0, 0], false);
    const br: THREE.Object3D[] = [];
    const n = t >= 2 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      const x = n === 1 ? 0 : (i ? 0.17 : -0.17);
      const b = grp(tur, [x, 0.5, 0.3]);
      P(b, G.cyl, PAL.gunmetal, [0, 0, 0.2], [0.2, 0.4, 0.2], [Math.PI / 2, 0, 0]);
      for (let k = 0; k < 4; k++) P(b, G.torus, PAL.dark, [0, 0, 0.06 + k * 0.1], [0.2, 0.2, 1], [0, 0, 0], false);
      P(b, G.cyl, PAL.dark, [0, 0, 0.62], [0.09, 0.9, 0.09], [Math.PI / 2, 0, 0]);
      P(b, G.cyl8, PAL.gunmetal, [0, 0, 1.09], [0.15, 0.14, 0.15], [Math.PI / 2, 0, 0]);
      P(b, G.box, PAL.black, [0, 0, 1.09], [0.16, 0.03, 0.07], [0, 0, 0], false);
      br.push(b);
    }
    crate(g, [1.0, 0.22, -1.0], 0.36, 0.4); crate(g, [1.08, 0.22, -0.58], 0.3, -0.2);
    radar(g, rig, [-1.02, 0.22, -1.02], 0.55, 0.75);
    rig.turret = tur; rig.barrels = br;
    return { g, rig };
  },
  gunnerTower(L, max) {
    // a braced lattice watchtower with a ladder, a sandbagged platform, a floodlight and a robot machine-gunner
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 4.0 };
    pad(g, 3, t, true);
    const legM = t >= 2 ? PAL.steel : PAL.wood;
    const o = 0.68;
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      P(g, G.box, legM, [x * o, 1.65, z * o], [0.14, 2.9, 0.14], [z * 0.04, 0, -x * 0.04]);
      P(g, G.cyl8, PAL.concrete, [x * 0.72, 0.3, z * 0.72], [0.3, 0.16, 0.3]);
    }
    for (let face = 0; face < 4; face++) {
      const f = grp(g); f.rotation.y = face * Math.PI / 2;
      for (const yb of [0.95, 2.2]) { P(f, G.box, legM, [0, yb, o], [0.06, 1.5, 0.06], [0, 0, 0.82]); P(f, G.box, legM, [0, yb, o], [0.06, 1.5, 0.06], [0, 0, -0.82]); }
      P(f, G.box, legM, [0, 1.58, o], [1.36, 0.07, 0.07]);
    }
    for (const x of [-0.13, 0.13]) P(g, G.box, PAL.iron, [x, 1.65, 0.8], [0.035, 2.9, 0.035]);
    for (let i = 0; i < 10; i++) P(g, G.box, PAL.iron, [0, 0.38 + i * 0.27, 0.8], [0.26, 0.025, 0.025], [0, 0, 0], false);
    P(g, G.rbox, t >= 2 ? PAL.gunmetal : PAL.wood, [0, 3.1, 0], [1.85, 0.16, 1.85]);
    sandbags(g, 0.8, 3.27, 2);
    P(g, G.cyl8, PAL.dark, [0.75, 3.7, -0.75], [0.04, 0.8, 0.04]);
    P(g, G.rbox, PAL.dark, [0.75, 4.1, -0.75], [0.18, 0.13, 0.14]);
    P(g, G.box, GLOW.white, [0.75, 4.1, -0.67], [0.13, 0.09, 0.01], [0, 0, 0], false);
    const tur = grp(g, [0, 3.2, 0]);
    const bot = grp(tur); robotMini(bot, PAL.olive, ACCENT[t], 0.7);
    P(tur, G.cyl8, PAL.dark, [0.15, 0.3, 0.32], [0.03, 0.5, 0.03]);
    const gun = grp(tur, [0.15, 0.55, 0.28]);
    P(gun, G.rbox, PAL.gunmetal, [0, 0, 0.08], [0.1, 0.1, 0.3]);
    P(gun, G.cyl, PAL.dark, [0, 0.01, 0.42], [0.035, 0.42, 0.035], [Math.PI / 2, 0, 0]);
    P(gun, G.cyl8, PAL.gunmetal, [0, 0.01, 0.63], [0.055, 0.05, 0.055], [Math.PI / 2, 0, 0]);
    P(gun, G.rbox, PAL.olive, [0.08, -0.03, 0.05], [0.07, 0.09, 0.12]);
    radar(g, rig, [-0.72, 3.18, -0.72], 0.45, 0.45, 1.8);
    rig.turret = tur; rig.barrels = [gun];
    return { g, rig };
  },
  mortar(L, max) {
    // a dug-in heavy mortar: sandbag emplacement, bolted base plate, ribbed tube on a bipod, shells ready
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 1.8 };
    pad(g, 3, t, true);
    sandbags(g, 1.08, 0.32, 3, 0.4);
    P(g, G.cyl8, PAL.dirt, [0, 0.25, 0], [1.75, 0.06, 1.75], [0, 0, 0], false);
    const tur = grp(g, [0, 0.3, 0]);
    P(tur, G.cyl, PAL.gunmetal, [0, 0.05, 0], [0.9, 0.1, 0.9]);
    bolts(tur, 8, 0.38, 0.11, PAL.steel, 0.05);
    P(tur, G.rbox, PAL.olive, [0, 0.2, 0], [0.5, 0.2, 0.5]);
    for (const s of [-1, 1]) pipe(tur, [s * 0.12, 0.62, 0.36], [s * 0.36, 0.1, 0.5], 0.03, PAL.dark, true);
    P(tur, G.cyl8, PAL.steel, [0, 0.45, 0.3], [0.05, 0.42, 0.05], [0.65, 0, 0]);
    const tube = grp(tur, [0, 0.35, 0]); tube.rotation.x = -0.75;
    const tm = t >= 3 ? PAL.gold : PAL.gunmetal;
    P(tube, G.cyl, tm, [0, 0.52, 0], [0.4, 1.1, 0.4]);
    P(tube, G.cyl, PAL.dark, [0, 0.0, 0], [0.5, 0.2, 0.5]);
    for (let k = 0; k < 4; k++) P(tube, G.torus, TRIM[t], [0, 0.16 + k * 0.08, 0], [0.43, 0.43, 1.4], [Math.PI / 2, 0, 0], false);
    P(tube, G.torus, TRIM[t], [0, 1.05, 0], [0.42, 0.42, 2], [Math.PI / 2, 0, 0], false);
    P(tube, G.cyl, PAL.black, [0, 1.075, 0], [0.3, 0.01, 0.3], [0, 0, 0], false);
    crate(g, [-0.85, 0.22, -0.78], 0.38, 0.7);
    for (let i = 0; i < 3; i++) P(g, G.capsule, PAL.brass, [0.72 + i * 0.11, 0.34, -0.85], [0.07, 0.12, 0.07]);
    radar(g, rig, [1.02, 0.22, 0.98], 0.45, 0.55);
    rig.turret = tur; rig.barrels = [tube];
    return { g, rig };
  },
  flakCannon(L, max) {
    // anti-air missile battery: six-cell launcher box, armoured housing and a spinning search radar
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 2.2, spin: [] };
    pad(g, 3, t, true);
    const y = turretBase(g, t, 1.1, 0.6);
    const tur = grp(g, [0, y, 0]);
    P(tur, G.cyl8, PAL.gunmetal, [0, 0.1, 0], [1.2, 0.2, 1.2]);
    P(tur, G.rbox, PAL.olive, [0, 0.42, -0.2], [0.9, 0.45, 0.7]);
    for (const x of [-0.5, 0.5]) P(tur, G.rbox, PAL.gunmetal, [x, 0.72, 0], [0.08, 0.55, 0.5]);
    P(tur, G.cyl, PAL.dark, [0, 0.85, 0], [0.14, 1.06, 0.14], [0, 0, Math.PI / 2]);
    const rack = grp(tur, [0, 0.85, 0]); rack.rotation.x = -0.7;
    P(rack, G.rbox, PAL.olive, [0, 0, 0.08], [0.88, 0.62, 0.9]);
    P(rack, G.box, PAL.hazard, [0, -0.32, 0.53], [0.86, 0.045, 0.02], [0, 0, 0], false);
    for (let i = 0; i < 6; i++) {
      const x = ((i % 3) - 1) * 0.26, yy = (Math.floor(i / 3) - 0.5) * 0.28;
      P(rack, G.cyl, PAL.black, [x, yy, 0.535], [0.2, 0.02, 0.2], [Math.PI / 2, 0, 0], false);
      P(rack, G.cone, GLOW.red, [x, yy, 0.56], [0.11, 0.12, 0.11], [Math.PI / 2, 0, 0], false);
    }
    const radar = grp(tur, [-0.58, 0.66, -0.45]);
    P(radar, G.cyl8, PAL.dark, [0, 0.16, 0], [0.05, 0.32, 0.05]);
    P(radar, G.rbox, PAL.white, [0, 0.36, 0], [0.56, 0.22, 0.04], [0.2, 0, 0]);
    P(radar, G.box, PAL.dark, [0, 0.36, 0.035], [0.42, 0.02, 0.02], [0.2, 0, 0], false);
    rig.spin!.push({ o: radar, axis: 'y', speed: 3 });
    rig.turret = tur; rig.barrels = [rack];
    return { g, rig };
  },
  teslaCoil(L, max) {
    // transformer housing with cooling fins, a ceramic insulator stack, a wound copper coil and a chrome toroid
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 3.2, pulse: [], spin: [] };
    pad(g, 2, t, true);
    P(g, G.rbox, PAL.gunmetal, [0, 0.42, 0], [1.25, 0.42, 1.25]);
    for (let i = 0; i < 5; i++) { P(g, G.box, PAL.dark, [-0.5 + i * 0.25, 0.42, 0.64], [0.07, 0.34, 0.06]); P(g, G.box, PAL.dark, [0.64, 0.42, -0.5 + i * 0.25], [0.06, 0.34, 0.07]); }
    P(g, G.box, PAL.hazard, [0, 0.6, 0.632], [0.55, 0.06, 0.01], [0, 0, 0], false);
    for (let i = 0; i < 6; i++) { P(g, G.cyl, PAL.ceramic, [0, 0.7 + i * 0.12, 0], [0.42, 0.05, 0.42]); P(g, G.cyl, PAL.ceramic, [0, 0.76 + i * 0.12, 0], [0.24, 0.08, 0.24]); }
    P(g, G.cyl, PAL.copper, [0, 1.95, 0], [0.22, 0.9, 0.22]);
    for (let i = 0; i < 14; i++) P(g, G.torus, PAL.copper, [0, 1.55 + i * 0.06, 0], [0.26, 0.26, 2.5], [Math.PI / 2, 0, 0], false);
    P(g, G.torusFat, PAL.chrome, [0, 2.5, 0], [1.0, 1.0, 1.4], [Math.PI / 2, 0, 0]);
    const ball = P(g, G.sph, GLOW.cyan, [0, 2.85, 0], [0.5, 0.5, 0.5], [0, 0, 0], false); rig.pulse!.push(ball);
    const ring = P(g, G.torus, TRIM[t], [0, 2.85, 0], [0.9, 0.9, 1], [Math.PI / 2, 0, 0], false); rig.spin!.push({ o: ring, axis: 'z', speed: 2 });
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) pipe(g, [x * 0.55, 0.6, z * 0.55], [x * 0.78, 0.24, z * 0.78], 0.02, PAL.copper);
    return { g, rig };
  },
  scatterCannon(L, max) {
    // a heavy armoured turret with three flared scatter barrels and bolted armour plates
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 2.3 };
    pad(g, 3, t, true);
    const y = turretBase(g, t, 1.2, 0.6);
    const tur = grp(g, [0, y, 0]);
    P(tur, G.cyl, PAL.obsidian, [0, 0.35, 0], [1.55, 0.6, 1.55]);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; P(tur, G.rbox, PAL.gunmetal, [Math.sin(a) * 0.77, 0.35, Math.cos(a) * 0.77], [0.42, 0.5, 0.06], [0, a, 0]); }
    P(tur, G.torus, GLOW.orange, [0, 0.66, 0], [1.4, 1.4, 1], [Math.PI / 2, 0, 0], false);
    P(tur, G.hemi, PAL.obsidian, [0, 0.64, 0], [1.3, 0.5, 1.3]);
    P(tur, G.rbox, PAL.dark, [0.3, 0.92, -0.3], [0.28, 0.12, 0.32]);
    const br: THREE.Object3D[] = [];
    for (const a of [-0.35, 0, 0.35]) {
      const b = grp(tur, [Math.sin(a) * 0.55, 0.5, Math.cos(a) * 0.55]); b.rotation.set(-0.25, a, 0);
      P(b, G.cyl, PAL.gunmetal, [0, 0, 0.25], [0.22, 0.5, 0.22], [Math.PI / 2, 0, 0]);
      P(b, G.torus, PAL.dark, [0, 0, 0.12], [0.24, 0.24, 1], [0, 0, 0], false);
      P(b, G.cone, PAL.iron, [0, 0, 0.62], [0.42, 0.42, 0.42], [-Math.PI / 2, 0, 0]);
      P(b, G.cyl, PAL.black, [0, 0, 0.83], [0.32, 0.01, 0.32], [Math.PI / 2, 0, 0], false);
      br.push(b);
    }
    radar(g, rig, [1.05, 0.22, -1.05], 0.55, 0.7);
    rig.turret = tur; rig.barrels = br;
    return { g, rig };
  },
  thornPylon(L, max) {
    // a ribbed steel mast with a spinning ring of chrome blades and a warning beacon
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 3.4, spin: [], pulse: [] };
    pad(g, 2, t, true);
    P(g, G.cyl6, PAL.concrete, [0, 0.42, 0], [1.4, 0.4, 1.4]);
    bolts(g, 6, 0.56, 0.63, PAL.steel, 0.06);
    P(g, G.cone6, PAL.gunmetal, [0, 1.9, 0], [0.7, 2.6, 0.7]);
    for (let i = 0; i < 3; i++) P(g, G.cyl6, TRIM[t], [0, 0.95 + i * 0.6, 0], [0.62 - i * 0.14, 0.08, 0.62 - i * 0.14]);
    const ring = grp(g, [0, 1.5, 0]);
    P(ring, G.cyl8, PAL.dark, [0, 0, 0], [0.5, 0.18, 0.5]);
    for (let i = 0; i < 8; i++) { const arm = grp(ring); arm.rotation.y = (i / 8) * Math.PI * 2; P(arm, G.box, PAL.chrome, [0, 0, 0.52], [0.03, 0.1, 0.7]); P(arm, G.cone4, PAL.chrome, [0, 0, 0.94], [0.1, 0.2, 0.04], [Math.PI / 2, 0, 0]); }
    rig.spin!.push({ o: ring, axis: 'y', speed: 1.5 });
    const tip = P(g, G.oct, GLOW.red, [0, 3.3, 0], [0.26, 0.4, 0.26], [0, 0, 0], false); rig.pulse!.push(tip);
    rig.turret = ring;
    return { g, rig };
  },
  rocketSpire(L, max) {
    // a missile launch tower: striped column inside a steel lattice, twin rail pods of finned missiles
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 4.2, pulse: [] };
    pad(g, 3, t, true);
    P(g, G.cyl6, PAL.concrete, [0, 0.5, 0], [2.2, 0.6, 2.2]);
    P(g, G.cyl6, PAL.gunmetal, [0, 0.83, 0], [1.9, 0.08, 1.9]);
    P(g, G.cyl, PAL.white, [0, 1.9, 0], [0.45, 2.1, 0.45]);
    for (const yy of [1.35, 2.35]) P(g, G.cyl, PAL.red, [0, yy, 0], [0.46, 0.16, 0.46]);
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) P(g, G.box, PAL.steel, [x * 0.38, 1.9, z * 0.38], [0.08, 2.1, 0.08]);
    for (const yb of [1.15, 1.9, 2.65]) for (let f = 0; f < 4; f++) { const fr = grp(g, [0, yb, 0]); fr.rotation.y = f * Math.PI / 2; P(fr, G.box, PAL.steel, [0, 0, 0.38], [0.76, 0.05, 0.05]); }
    P(g, G.torus, PAL.gold, [0, 2.85, 0], [0.9, 0.9, 1.5], [Math.PI / 2, 0, 0], false);
    const tur = grp(g, [0, 3.0, 0]);
    P(tur, G.rbox, PAL.gunmetal, [0, 0.12, 0], [0.8, 0.3, 0.8]);
    const br: THREE.Object3D[] = [];
    for (const x of [-0.52, 0.52]) {
      const pod = grp(tur, [x, 0.35, 0]); pod.rotation.x = -0.5;
      P(pod, G.rbox, PAL.olive, [0, 0, -0.05], [0.34, 0.5, 0.7]);
      for (let i = 0; i < 2; i++) {
        const my = -0.1 + i * 0.22;
        P(pod, G.cyl, PAL.white, [0, my, 0.12], [0.11, 0.7, 0.11], [Math.PI / 2, 0, 0]);
        P(pod, G.cone, PAL.red, [0, my, 0.56], [0.11, 0.2, 0.11], [Math.PI / 2, 0, 0]);
        P(pod, G.box, PAL.dark, [0, my, -0.2], [0.22, 0.015, 0.1], [0, 0, 0], false);
        P(pod, G.box, PAL.dark, [0, my, -0.2], [0.015, 0.22, 0.1], [0, 0, 0], false);
      }
      br.push(pod);
    }
    const s = P(g, G.sphLo, GLOW.orange, [0, 3.9, 0], [0.18, 0.18, 0.18], [0, 0, 0], false); rig.pulse!.push(s);
    radar(g, rig, [-1.05, 0.22, 1.05], 0.6, 0.9);
    rig.turret = tur; rig.barrels = br;
    return { g, rig };
  },
  wall(L, max) {
    const g = new THREE.Group(); const t = tierOf(L, max); const rig: Rig = { height: 1.2 };
    wallPiece(g, L, max, true, false);
    return { g, rig };
  },
  mine(L, max) {
    const g = new THREE.Group(); const rig: Rig = { height: 0.4, pulse: [] };
    P(g, G.cyl8, PAL.dark, [0, 0.08, 0], [0.6, 0.12, 0.6]);
    const l = P(g, G.sphLo, GLOW.red, [0, 0.17, 0], [0.12, 0.12, 0.12], [0, 0, 0], false); rig.pulse!.push(l);
    return { g, rig };
  },
};

export function wallMats(L: number, max = 20) {
  const t = tierOf(L, max);
  const body = [PAL.stone, PAL.concrete, PAL.steel, PAL.gold, PAL.obsidian][t];
  const cap = [PAL.iron, PAL.copper, PAL.dark, PAL.brass, GLOW.purple][t];
  return { body, cap, t };
}
export function wallPiece(g: THREE.Object3D, L: number, max: number, cx: boolean, cz: boolean) {
  const { body, cap } = wallMats(L, max);
  P(g, G.rbox, body, [0, 0.5, 0], [0.62, 1.0, 0.62]);
  P(g, G.box, cap, [0, 1.04, 0], [0.5, 0.1, 0.5]);
  if (cx) P(g, G.box, body, [0.5, 0.42, 0], [0.5, 0.8, 0.42]);
  if (cz) P(g, G.box, body, [0, 0.42, 0.5], [0.42, 0.8, 0.5]);
}

export function buildingModel(type: string, level: number): { g: THREE.Group; rig: Rig } {
  const d = BUILDINGS[type];
  const fn = B[type] ?? B.barracks;
  const L = Math.max(1, level);
  const out = fn(L, d?.max ?? 10);
  bakeStatic(out.g, out.rig, `b|${type}|${L}`);
  out.g.userData.rig = out.rig;
  return out;
}

export function scaffold(size: number): THREE.Group {
  const g = new THREE.Group();
  const s = size - 0.3;
  const h = Math.min(2.6, 1.2 + size * 0.35);
  for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) P(g, G.box, PAL.wood, [x * s / 2, h / 2, z * s / 2], [0.09, h, 0.09]);
  for (const y of [h * 0.45, h * 0.9]) {
    P(g, G.box, PAL.wood, [0, y, s / 2], [s, 0.07, 0.07]); P(g, G.box, PAL.wood, [0, y, -s / 2], [s, 0.07, 0.07]);
    P(g, G.box, PAL.wood, [s / 2, y, 0], [0.07, 0.07, s]); P(g, G.box, PAL.wood, [-s / 2, y, 0], [0.07, 0.07, s]);
  }
  for (let i = 0; i < 4; i++) P(g, G.box, PAL.yellow, [-s / 2 + i * s / 3, 0.25, s / 2 + 0.02], [s / 7, 0.12, 0.03], [0, 0, 0.6], false);
  return g;
}

export function rubble(size: number, seed: number): THREE.Group {
  const g = new THREE.Group();
  const n = 4 + size * 3;
  let s = seed;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  P(g, G.cyl, M(0x3a332c, { r: 1 }), [0, 0.04, 0], [size * 0.85, 0.06, size * 0.85], [0, 0, 0], false);
  for (let i = 0; i < n; i++) {
    const m = r() < 0.5 ? PAL.stone : r() < 0.5 ? PAL.dark : PAL.iron;
    P(g, r() < 0.5 ? G.dodec : G.box, m, [(r() - 0.5) * size * 0.75, 0.1 + r() * 0.15, (r() - 0.5) * size * 0.75], [0.2 + r() * 0.35, 0.15 + r() * 0.25, 0.2 + r() * 0.35], [r() * 3, r() * 3, r() * 3]);
  }
  return g;
}

// ---------------------------------------------------------------- units
// Small helper robot (builder huts, tower gunners, pond): a compact utility bot.
export function robotMini(g: THREE.Object3D, body: THREE.Material, eye: THREE.Material, s: number) {
  const root = grp(g); root.scale.setScalar(s);
  P(root, G.rbox, body, [0, 0.72, 0], [0.55, 0.46, 0.4]);
  P(root, G.box, PAL.black, [0, 0.66, 0.205], [0.3, 0.12, 0.01], [0, 0, 0], false);
  P(root, G.cyl8, PAL.gunmetal, [0, 0.98, 0], [0.16, 0.08, 0.16]);
  P(root, G.rbox, PAL.dark, [0, 1.13, 0], [0.38, 0.26, 0.32]);
  P(root, G.rbox, PAL.tinted, [0, 1.15, 0.15], [0.3, 0.1, 0.05]);
  P(root, G.box, eye, [0, 1.15, 0.18], [0.24, 0.04, 0.01], [0, 0, 0], false);
  P(root, G.cyl8, PAL.steel, [0.12, 1.33, -0.06], [0.015, 0.18, 0.015]);
  for (const x of [-1, 1]) {
    P(root, G.sph, PAL.gunmetal, [x * 0.32, 0.86, 0], [0.13, 0.13, 0.13]);
    P(root, G.rbox, body, [x * 0.34, 0.62, 0.02], [0.1, 0.32, 0.12]);
    P(root, G.cyl, PAL.gunmetal, [x * 0.13, 0.45, 0], [0.12, 0.14, 0.12], [0, 0, Math.PI / 2]);
    P(root, G.rbox, PAL.dark, [x * 0.13, 0.27, 0], [0.12, 0.34, 0.14]);
    P(root, G.rbox, PAL.dark, [x * 0.13, 0.05, 0.04], [0.16, 0.08, 0.24]);
  }
  return root;
}

interface UnitColors { primary: THREE.Material; secondary: THREE.Material; glow: THREE.Material; team: THREE.Material }
function colorsFor(team: 0 | 1, skin?: string, heroColor?: string): UnitColors {
  const teamM = team === 0 ? M(0x2f7fd8, { m: 0.35, r: 0.45, e: 0x0f4fbf, ei: 0.25 }) : M(0xd8352a, { m: 0.35, r: 0.45, e: 0xbf1f0f, ei: 0.25 });
  if (skin && SKINS[skin]) {
    const k = SKINS[skin];
    return { primary: M(k.primary, { m: 0.6, r: 0.38 }), secondary: M(k.secondary, { m: 0.6, r: 0.42 }), glow: M(k.glow, { e: k.glow, ei: 2.6 }), team: teamM };
  }
  return { primary: heroColor ? M(heroColor, { m: 0.65, r: 0.36 }) : PAL.steel, secondary: PAL.gunmetal, glow: team === 0 ? GLOW.cyan : GLOW.red, team: teamM };
}

// A walking robot built like a real machine: pelvis and waist actuator, armoured torso with a
// chest plate, vents and a back power pack, a sensor head, and legs with hip, knee and ankle
// joints, hydraulic pistons and plated feet. Knees bend while walking (rig.knees).
interface MechOpts { w: number; h: number; legH: number; head?: 'box' | 'dome' | 'helm'; bulk?: number; pack?: boolean; hands?: boolean }
function mech(root: THREE.Group, c: UnitColors, o: MechOpts): Rig {
  const rig: Rig = { height: o.h + o.legH + 0.5, knees: [] };
  const w = o.w, h = o.h, lh = o.legH, bulk = o.bulk ?? 1;
  const joint = PAL.gunmetal;
  const body = grp(root, [0, lh, 0]); rig.body = body;
  P(body, G.rbox, c.secondary, [0, h * 0.04, 0], [w * 0.62, h * 0.2, w * 0.5]);
  P(body, G.cyl8, joint, [0, h * 0.2, 0], [w * 0.34, h * 0.16, w * 0.34]);
  P(body, G.rbox, c.primary, [0, h * 0.58, -w * 0.02], [w, h * 0.6, w * 0.7]);
  P(body, G.rbox, c.secondary, [0, h * 0.3, w * 0.26], [w * 0.55, h * 0.14, w * 0.1]);
  const chest = grp(body, [0, h * 0.66, w * 0.33]); chest.rotation.x = -0.12;
  P(chest, G.rbox, c.primary, [0, 0, 0], [w * 0.8, h * 0.38, w * 0.12]);
  P(chest, G.box, c.team, [0, h * 0.1, w * 0.065], [w * 0.62, h * 0.06, 0.012], [0, 0, 0], false);
  for (const x of [-1, 0, 1]) P(chest, G.box, PAL.black, [x * w * 0.12, -h * 0.08, w * 0.064], [w * 0.07, h * 0.12, 0.012], [0, 0, 0], false);
  P(body, G.cyl8, joint, [0, h * 0.92, 0], [w * 0.28, h * 0.1, w * 0.28]);
  if (o.pack !== false) {
    P(body, G.rbox, c.secondary, [0, h * 0.62, -w * 0.43], [w * 0.68, h * 0.5, w * 0.26]);
    for (const x of [-1, 1]) {
      P(body, G.cyl, PAL.iron, [x * w * 0.2, h * 0.94, -w * 0.47], [w * 0.11, h * 0.22, w * 0.11]);
      P(body, G.cyl, PAL.black, [x * w * 0.2, h * 1.05, -w * 0.47], [w * 0.08, 0.01, w * 0.08], [0, 0, 0], false);
      pipe(body, [x * w * 0.3, h * 0.75, -w * 0.42], [x * w * 0.44, h * 0.5, -w * 0.12], w * 0.025, PAL.cable);
    }
    for (let i = 0; i < 3; i++) P(body, G.box, PAL.dark, [0, h * (0.48 + i * 0.09), -w * 0.565], [w * 0.5, h * 0.035, 0.015], [0, 0, 0], false);
    P(body, G.box, c.glow, [0, h * 0.78, -w * 0.565], [w * 0.3, h * 0.03, 0.01], [0, 0, 0], false);
  }
  const head = grp(body, [0, h + 0.04 * bulk, 0]); rig.head = head;
  const hw = w * 0.5;
  if (o.head === 'dome') {
    P(head, G.sph, c.secondary, [0, hw * 0.35, 0], [hw * 1.1, hw, hw * 1.1]);
    P(head, G.torus, joint, [0, hw * 0.28, 0], [hw * 1.08, hw * 1.08, 0.6], [Math.PI / 2, 0, 0], false);
    P(head, G.cyl, PAL.lens, [0, hw * 0.38, hw * 0.48], [hw * 0.38, hw * 0.16, hw * 0.38], [Math.PI / 2, 0, 0]);
    P(head, G.cyl, c.glow, [0, hw * 0.38, hw * 0.565], [hw * 0.2, 0.01, hw * 0.2], [Math.PI / 2, 0, 0], false);
    P(head, G.cyl, PAL.lens, [hw * 0.3, hw * 0.5, hw * 0.4], [hw * 0.14, hw * 0.1, hw * 0.14], [Math.PI / 2, 0, 0]);
  } else if (o.head === 'helm') {
    P(head, G.rbox, c.secondary, [0, hw * 0.35, 0], [hw * 1.15, hw * 0.85, hw * 1.05]);
    P(head, G.rbox, c.primary, [0, hw * 0.82, -hw * 0.05], [hw * 0.24, hw * 0.3, hw * 1.0]);
    P(head, G.rbox, PAL.tinted, [0, hw * 0.4, hw * 0.5], [hw * 0.95, hw * 0.22, hw * 0.1]);
    P(head, G.box, c.glow, [0, hw * 0.4, hw * 0.56], [hw * 0.8, hw * 0.06, 0.01], [0, 0, 0], false);
    for (const s of [-1, 1]) P(head, G.cone, c.primary, [s * hw * 0.55, hw * 0.78, 0], [0.07 * bulk, 0.28 * bulk, 0.07 * bulk], [0, 0, -s * 0.6]);
  } else {
    P(head, G.rbox, c.secondary, [0, hw * 0.32, 0], [hw * 1.05, hw * 0.72, hw * 0.95]);
    P(head, G.rbox, PAL.tinted, [0, hw * 0.36, hw * 0.46], [hw * 0.86, hw * 0.24, hw * 0.1]);
    P(head, G.box, c.glow, [0, hw * 0.36, hw * 0.52], [hw * 0.7, hw * 0.06, 0.01], [0, 0, 0], false);
    for (const s of [-1, 1]) P(head, G.cyl, joint, [s * hw * 0.56, hw * 0.3, 0], [hw * 0.26, hw * 0.12, hw * 0.26], [0, 0, Math.PI / 2]);
    P(head, G.cyl8, PAL.steel, [hw * 0.32, hw * 0.95, -hw * 0.25], [0.014, hw * 0.75, 0.014]);
    P(head, G.sphLo, GLOW.red, [hw * 0.32, hw * 1.33, -hw * 0.25], [0.035, 0.035, 0.035], [0, 0, 0], false);
  }
  const mkLeg = (side: number) => {
    const L = grp(root, [side * w * 0.26, lh, 0]);
    P(L, G.cyl, joint, [0, 0, 0], [w * 0.22, w * 0.26, w * 0.22], [0, 0, Math.PI / 2]);
    P(L, G.rbox, c.secondary, [0, -lh * 0.26, 0], [w * 0.2, lh * 0.5, w * 0.24]);
    P(L, G.rbox, c.primary, [side * w * 0.02, -lh * 0.22, w * 0.1], [w * 0.22, lh * 0.34, w * 0.08]);
    const K = grp(L, [0, -lh * 0.52, 0]);
    P(K, G.cyl, joint, [0, 0, 0], [w * 0.18, w * 0.24, w * 0.18], [0, 0, Math.PI / 2]);
    P(K, G.rbox, c.primary, [0, lh * 0.02, w * 0.11], [w * 0.17, lh * 0.14, w * 0.08]);
    P(K, G.rbox, c.secondary, [0, -lh * 0.22, -w * 0.01], [w * 0.17, lh * 0.42, w * 0.2]);
    pipe(K, [0, -lh * 0.05, -w * 0.12], [0, -lh * 0.36, -w * 0.12], w * 0.03, PAL.chrome);
    P(K, G.cyl8, PAL.dark, [0, -lh * 0.08, -w * 0.12], [w * 0.08, lh * 0.14, w * 0.08]);
    P(K, G.cyl, joint, [0, -lh * 0.41, 0], [w * 0.13, w * 0.2, w * 0.13], [0, 0, Math.PI / 2]);
    P(K, G.rbox, PAL.dark, [0, -lh * 0.44, w * 0.05], [w * 0.3, Math.max(0.05, lh * 0.09), w * 0.44]);
    P(K, G.rbox, c.primary, [0, -lh * 0.42, w * 0.24], [w * 0.27, Math.max(0.04, lh * 0.07), w * 0.1]);
    rig.knees!.push(K);
    return L;
  };
  rig.legL = mkLeg(-1); rig.legR = mkLeg(1);
  const mkArm = (side: number) => {
    const A = grp(body, [side * w * 0.64, h * 0.82, 0]);
    P(A, G.sph, joint, [0, 0, 0], [w * 0.27, w * 0.27, w * 0.27]);
    P(A, G.rbox, c.primary, [side * w * 0.03, w * 0.1, 0], [w * 0.36, w * 0.2, w * 0.38], [0, 0, -side * 0.22]);
    P(A, G.rbox, c.secondary, [0, -h * 0.2, 0], [w * 0.17, h * 0.34, w * 0.19]);
    P(A, G.cyl, joint, [0, -h * 0.4, 0], [w * 0.15, w * 0.21, w * 0.15], [0, 0, Math.PI / 2]);
    P(A, G.rbox, c.primary, [0, -h * 0.57, w * 0.01], [w * 0.21, h * 0.3, w * 0.23]);
    pipe(A, [0, -h * 0.08, -w * 0.11], [0, -h * 0.52, -w * 0.12], w * 0.022, PAL.cable);
    if (o.hands !== false) for (const f of [-1, 0, 1]) P(A, G.rbox, PAL.dark, [f * w * 0.06, -h * 0.78, w * 0.04], [w * 0.05, h * 0.12, w * 0.07]);
    return A;
  };
  rig.armL = mkArm(-1); rig.armR = mkArm(1);
  return rig;
}

// a propeller: hub and three blades, spinning on its z axis
function propeller(parent: THREE.Object3D, p: V3, r: number, m: THREE.Material = PAL.dark) {
  const pr = grp(parent, p);
  P(pr, G.cyl, PAL.steel, [0, 0, 0], [r * 0.3, r * 0.3, r * 0.3], [Math.PI / 2, 0, 0]);
  P(pr, G.cone, PAL.steel, [0, 0, r * 0.25], [r * 0.25, r * 0.3, r * 0.25], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; P(pr, G.rbox, m, [Math.sin(a) * r * 0.5, Math.cos(a) * r * 0.5, 0], [r * 0.18, r, 0.02], [0.35, 0, -a], false); }
  return pr;
}
// a rotor for drones: a faint blurred disc with two blades, spinning on y
function rotor(parent: THREE.Object3D, p: V3, r: number) {
  const ro = grp(parent, p);
  P(ro, G.cyl, PAL.steel, [0, 0, 0], [0.05, 0.04, 0.05], [0, 0, 0], false);
  P(ro, G.box, PAL.black, [0, 0.01, 0], [r * 2, 0.012, r * 0.18], [0, 0, 0], false);
  P(ro, G.cyl, M(0x202428, { t: 0.18 }), [0, 0.012, 0], [r * 2, 0.004, r * 2], [0, 0, 0], false);
  return ro;
}
// a quadcopter frame: body pod, four arms with motor pods and rotors, landing skids
function quadFrame(b: THREE.Object3D, rig: Rig, bodyM: THREE.Material, size: number) {
  P(b, G.rbox, bodyM, [0, 0, 0], [size * 0.55, size * 0.2, size * 0.7]);
  P(b, G.rbox, PAL.dark, [0, -size * 0.12, 0], [size * 0.4, size * 0.08, size * 0.5]);
  P(b, G.sph, PAL.lens, [0, -size * 0.12, size * 0.3], [size * 0.14, size * 0.14, size * 0.14]);
  rig.spin = rig.spin ?? [];
  for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    const ex = x * size * 0.55, ez = z * size * 0.55;
    pipe(b, [x * size * 0.15, 0, z * size * 0.2], [ex, 0.02, ez], size * 0.035, PAL.dark, true);
    P(b, G.cyl, PAL.gunmetal, [ex, 0.04, ez], [size * 0.14, size * 0.12, size * 0.14]);
    P(b, G.torus, PAL.dark, [ex, 0.08, ez], [size * 0.62, size * 0.62, 0.5], [Math.PI / 2, 0, 0], false);
    rig.spin.push({ o: rotor(b, [ex, 0.11, ez], size * 0.28), axis: 'y', speed: 34 });
  }
  for (const x of [-1, 1]) {
    pipe(b, [x * size * 0.15, -size * 0.1, size * 0.15], [x * size * 0.22, -size * 0.3, size * 0.15], size * 0.015, PAL.dark);
    pipe(b, [x * size * 0.15, -size * 0.1, -size * 0.15], [x * size * 0.22, -size * 0.3, -size * 0.15], size * 0.015, PAL.dark);
    P(b, G.cyl8, PAL.dark, [x * size * 0.22, -size * 0.3, 0], [size * 0.03, size * 0.55, size * 0.03], [Math.PI / 2, 0, 0], false);
  }
}

export function unitModel(type: string, team: 0 | 1 = 0, skin?: string): { g: THREE.Group; rig: Rig } {
  const g = new THREE.Group();
  const root = grp(g);
  const hc = HEROES[type]?.color;
  const c = colorsFor(team, skin, hc);
  let rig: Rig = { height: 1 };
  let scale = 1;
  switch (type) {
    case 'scrapper': {
      // salvage bot in industrial yellow with a buzz-saw arm
      rig = mech(root, { ...c, primary: skin ? c.primary : PAL.hazard, secondary: PAL.iron }, { w: 0.55, h: 0.45, legH: 0.3 });
      const h = 0.45, w = 0.55;
      P(rig.armR!, G.rbox, PAL.dark, [0.04, -h * 0.78, w * 0.08], [0.1, 0.12, 0.2]);
      P(rig.armR!, G.rbox, PAL.hazard, [0.07, -h * 0.85 + 0.17, w * 0.22], [0.06, 0.05, 0.32]);
      const saw = grp(rig.armR!, [0.07, -h * 0.85, w * 0.22]);
      P(saw, G.cyl, PAL.chrome, [0, 0, 0], [0.38, 0.018, 0.38], [0, 0, Math.PI / 2]);
      for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2; P(saw, G.box, PAL.steel, [0, Math.sin(a) * 0.19, Math.cos(a) * 0.19], [0.016, 0.035, 0.03], [a, 0, 0], false); }
      P(saw, G.cyl, PAL.dark, [0, 0, 0], [0.09, 0.04, 0.09], [0, 0, Math.PI / 2]);
      rig.tool = saw; rig.spin = [{ o: saw, axis: 'x', speed: 0 }]; rig.melee = true;
      scale = 0.95; break;
    }
    case 'gunner': {
      rig = mech(root, { ...c, primary: skin ? c.primary : PAL.olive }, { w: 0.42, h: 0.42, legH: 0.32, head: 'dome' });
      const gun = grp(rig.armR!, [0, -0.3, 0.2]);
      P(gun, G.rbox, PAL.gunmetal, [0, 0, 0.1], [0.07, 0.09, 0.3]);
      P(gun, G.cyl, PAL.dark, [0, 0.012, 0.4], [0.026, 0.34, 0.026], [Math.PI / 2, 0, 0]);
      P(gun, G.cyl8, PAL.gunmetal, [0, 0.012, 0.58], [0.045, 0.06, 0.045], [Math.PI / 2, 0, 0]);
      P(gun, G.rbox, PAL.dark, [0, -0.075, 0.12], [0.05, 0.1, 0.06], [0.2, 0, 0]);
      P(gun, G.cyl, PAL.dark, [0, 0.075, 0.1], [0.036, 0.14, 0.036], [Math.PI / 2, 0, 0]);
      P(gun, G.rbox, PAL.dark, [0, -0.01, -0.09], [0.05, 0.08, 0.14]);
      P(gun, G.box, c.glow, [0, 0.075, 0.175], [0.025, 0.025, 0.01], [0, 0, 0], false);
      rig.armR!.rotation.x = -1.2; rig.tool = gun;
      scale = 0.9; break;
    }
    case 'bulwark': {
      // heavy assault robot: thick armour, shoulder plates in team colour and a riot shield
      rig = mech(root, { ...c, primary: skin ? c.primary : M(0x5c6152, { m: 0.55, r: 0.5 }) }, { w: 0.95, h: 0.75, legH: 0.42, bulk: 1.3, head: 'helm' });
      for (const x of [-0.6, 0.6]) { P(rig.body!, G.rbox, c.team, [x, 0.84, 0], [0.42, 0.18, 0.6], [0, 0, x > 0 ? -0.15 : 0.15]); bolts(rig.body!, 4, 0.12, 0.94, PAL.steel, 0.04); }
      const sh = grp(rig.armL!, [0, -0.45, 0.32]);
      P(sh, G.rbox, PAL.gunmetal, [0, 0, 0], [0.62, 0.85, 0.08]);
      P(sh, G.rbox, PAL.tinted, [0, 0.22, 0.045], [0.4, 0.08, 0.02]);
      P(sh, G.box, PAL.hazard, [0, -0.32, 0.045], [0.55, 0.06, 0.01], [0, 0, 0], false);
      for (const x of [-0.24, 0.24]) for (const y of [-0.34, 0.34]) P(sh, G.cyl6, PAL.steel, [x, y, 0.045], [0.04, 0.02, 0.04], [Math.PI / 2, 0, 0], false);
      scale = 1.1; break;
    }
    case 'breacher': {
      // demolition bot: a banded explosive charge on two tyres, with a detonator and a blinking light
      const b = grp(root, [0, 0.36, 0]); rig.body = b;
      P(b, G.sph, PAL.olive, [0, 0, 0], [0.6, 0.6, 0.6]);
      for (const a of [-0.5, 0.5]) P(b, G.torus, PAL.gunmetal, [0, 0, 0], [0.61, 0.61, 0.8], [0, a, 0], false);
      P(b, G.torus, c.team, [0, 0, 0], [0.62, 0.62, 1.2], [Math.PI / 2, 0, 0], false);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; P(b, G.box, i % 2 ? PAL.black : PAL.hazard, [Math.sin(a) * 0.3, -0.05, Math.cos(a) * 0.3], [0.1, 0.04, 0.02], [0, a, 0], false); }
      P(b, G.rbox, PAL.dark, [0, 0.3, 0], [0.22, 0.12, 0.16]);
      P(b, G.cyl8, PAL.steel, [0.07, 0.44, -0.03], [0.015, 0.2, 0.015]);
      pipe(b, [-0.08, 0.3, 0.06], [-0.2, 0.18, 0.2], 0.012, PAL.red);
      const f = P(b, G.sphLo, GLOW.red, [-0.05, 0.38, 0.05], [0.07, 0.07, 0.07], [0, 0, 0], false); rig.pulse = [f];
      for (const x of [-0.31, 0.31]) { P(root, G.cyl, PAL.rubber, [x, 0.14, 0], [0.28, 0.09, 0.28], [0, 0, Math.PI / 2]); P(root, G.cyl, PAL.steel, [x * 1.04, 0.14, 0], [0.13, 0.02, 0.13], [0, 0, Math.PI / 2], false); }
      P(root, G.cyl8, PAL.dark, [0, 0.14, 0], [0.05, 0.6, 0.05], [0, 0, Math.PI / 2]);
      rig.height = 1; scale = 0.9; break;
    }
    case 'airship': {
      // a rigid airship: a ribbed canvas envelope with tail fins, a crewed gondola slung beneath
      // on cables, two engine pods with propellers, and a bomb rack
      const b = grp(root); rig.body = b; rig.flyH = 3.4; rig.spin = [];
      P(b, G.capsule, PAL.canvas, [0, 1.0, 0], [0.92, 1.0, 0.92], [Math.PI / 2, 0, 0]);
      for (const z of [-0.45, -0.15, 0.15, 0.45]) P(b, G.torus, PAL.iron, [0, 1.0, z], [0.83, 0.83, 0.3], [0, 0, 0], false);
      P(b, G.torus, c.team, [0, 1.0, 0.0], [0.835, 0.835, 1.1], [0, 0, 0], false);
      P(b, G.sph, c.team, [0, 1.0, 0.94], [0.2, 0.2, 0.12]);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        const fin = grp(b, [0, 1.0, -0.82]); fin.rotation.z = a;
        P(fin, G.rbox, PAL.canvas, [0, 0.42, -0.08], [0.03, 0.34, 0.36]);
        P(fin, G.rbox, c.team, [0, 0.42, -0.29], [0.035, 0.32, 0.08]);
      }
      // gondola
      P(b, G.rbox, PAL.gunmetal, [0, 0.28, 0.1], [0.4, 0.2, 0.78]);
      P(b, G.rbox, PAL.wood, [0, 0.39, 0.1], [0.36, 0.03, 0.72]);
      P(b, G.cone, PAL.gunmetal, [0, 0.28, 0.52], [0.36, 0.14, 0.2], [Math.PI / 2, 0, 0]);
      for (const x of [-1, 1]) {
        for (let i = 0; i < 4; i++) P(b, G.box, M(0xffd890, { e: 0xffb050, ei: 1.2 }), [x * 0.201, 0.31, -0.18 + i * 0.17], [0.01, 0.07, 0.1], [0, 0, 0], false);
        P(b, G.box, PAL.iron, [x * 0.19, 0.46, 0.1], [0.015, 0.1, 0.74], [0, 0, 0], false);
        for (const z of [-0.2, 0.35]) pipe(b, [x * 0.16, 0.42, z], [x * 0.3, 0.68, z * 1.3], 0.006, PAL.cable);
        // engine pods on outriggers
        pipe(b, [x * 0.18, 0.3, -0.15], [x * 0.5, 0.36, -0.15], 0.018, PAL.dark, true);
        P(b, G.capsule, PAL.gunmetal, [x * 0.52, 0.36, -0.15], [0.12, 0.16, 0.12], [Math.PI / 2, 0, 0]);
        P(b, G.cyl, PAL.dark, [x * 0.52, 0.36, -0.33], [0.1, 0.06, 0.1], [Math.PI / 2, 0, 0]);
        rig.spin.push({ o: propeller(b, [x * 0.52, 0.36, -0.37], 0.26), axis: 'z', speed: 22 * x });
      }
      // two robot crew on deck
      robotMini(grp(b, [-0.08, 0.38, 0.28]), c.team, c.glow, 0.17);
      robotMini(grp(b, [0.08, 0.38, -0.05]), PAL.olive, c.glow, 0.17);
      // bomb rack
      for (const z of [-0.05, 0.2]) { P(b, G.capsule, PAL.dark, [0, 0.12, z], [0.07, 0.09, 0.07], [Math.PI / 2, 0, 0]); P(b, G.box, PAL.hazard, [0, 0.12, z - 0.09], [0.1, 0.1, 0.01], [0, 0, Math.PI / 4], false); }
      rig.height = 2.3; scale = 1.1; break;
    }
    case 'arcMage': {
      const b = grp(root, [0, 0.35, 0]); rig.body = b; rig.flyH = 0.25;
      const robe = M(0x4a3486, { m: 0.55, r: 0.42 });
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; const pl = grp(b, [0, 0.35, 0]); pl.rotation.y = a; P(pl, G.rbox, robe, [0, 0, 0.18], [0.2, 0.62, 0.05], [-0.28, 0, 0]); }
      P(b, G.cyl8, PAL.gunmetal, [0, 0.42, 0], [0.32, 0.5, 0.32]);
      P(b, G.torus, GLOW.purple, [0, 0.05, 0], [0.4, 0.4, 1], [Math.PI / 2, 0, 0], false);
      P(b, G.cone, M(0xb48aff, { e: 0x7a3cff, ei: 1.4, t: 0.4 }), [0, -0.1, 0], [0.3, 0.3, 0.3], [Math.PI, 0, 0], false);
      P(b, G.rbox, robe, [0, 0.78, 0], [0.42, 0.3, 0.32]);
      for (const x of [-1, 1]) P(b, G.rbox, PAL.gunmetal, [x * 0.24, 0.9, 0], [0.16, 0.08, 0.26], [0, 0, -x * 0.25]);
      P(b, G.hemi, robe, [0, 0.98, -0.02], [0.36, 0.42, 0.36]);
      P(b, G.rbox, PAL.tinted, [0, 1.04, 0.14], [0.24, 0.1, 0.06]);
      P(b, G.box, GLOW.purple, [0, 1.04, 0.175], [0.2, 0.035, 0.01], [0, 0, 0], false);
      P(b, G.torus, c.team, [0, 0.62, 0], [0.42, 0.42, 1.5], [Math.PI / 2, 0, 0], false);
      P(b, G.cyl8, PAL.gunmetal, [0.32, 0.65, 0.12], [0.03, 1.0, 0.03]);
      P(b, G.torus, PAL.brass, [0.32, 1.17, 0.12], [0.2, 0.2, 1], [0, 0, 0], false);
      const orb = P(b, G.sph, GLOW.purple, [0.32, 1.17, 0.12], [0.16, 0.16, 0.16], [0, 0, 0], false); rig.pulse = [orb]; rig.tool = orb;
      rig.height = 1.4; break;
    }
    case 'repairDrone': {
      const b = grp(root); rig.body = b; rig.flyH = 2.6;
      quadFrame(b, rig, PAL.white, 0.9);
      P(b, G.box, GLOW.green, [0, 0.105, 0], [0.24, 0.01, 0.07], [0, 0, 0], false); P(b, G.box, GLOW.green, [0, 0.105, 0], [0.07, 0.01, 0.24], [0, 0, 0], false);
      pipe(b, [0, -0.12, 0.15], [0, -0.32, 0.25], 0.02, PAL.gunmetal, true);
      P(b, G.cyl, GLOW.green, [0, -0.34, 0.26], [0.05, 0.05, 0.05], [0, 0, 0], false);
      P(b, G.cone, GLOW.green, [0, -0.6, 0.26], [0.32, 0.5, 0.32], [0, 0, 0], false).material = M(0x7dff9a, { e: 0x3fff6a, ei: 1.5, t: 0.3 });
      rig.height = 1; break;
    }
    case 'juggernaut': {
      rig = mech(root, { ...c, primary: skin ? c.primary : M(0x3f3b4f, { m: 0.8, r: 0.32 }), glow: GLOW.purple }, { w: 0.95, h: 0.85, legH: 0.55, head: 'helm', bulk: 1.3 });
      for (const x of [-0.62, 0.62]) P(rig.body!, G.rbox, c.team, [x, 0.95, 0], [0.42, 0.24, 0.62], [0, 0, x > 0 ? -0.18 : 0.18]);
      const blade = grp(rig.armR!, [0, -0.72, 0.1]);
      P(blade, G.rbox, PAL.gunmetal, [0, 0, 0.1], [0.12, 0.16, 0.28]);
      P(blade, G.box, PAL.chrome, [0, -0.05, 0.62], [0.05, 0.2, 0.95]);
      P(blade, G.box, GLOW.purple, [0, -0.15, 0.62], [0.055, 0.025, 0.95], [0, 0, 0], false);
      rig.tool = blade; rig.melee = true; scale = 1.15; break;
    }
    case 'cryoWalker': {
      rig = mech(root, { ...c, primary: M(0xdfeef6, { m: 0.3, r: 0.55 }), secondary: M(0x6f9fbf, { m: 0.6, r: 0.35 }), glow: GLOW.cyan }, { w: 0.95, h: 0.8, legH: 0.45, head: 'box', bulk: 1.3 });
      for (let i = 0; i < 5; i++) P(rig.body!, G.cone, PAL.ice, [(i - 2) * 0.17, 0.95 + (i % 2) * 0.1, -0.42], [0.13, 0.5, 0.13], [-0.4, 0, (i - 2) * 0.25]);
      for (const A of [rig.armL!, rig.armR!]) { P(A, G.cyl, PAL.gunmetal, [0, -0.7, 0.05], [0.2, 0.2, 0.2], [Math.PI / 2, 0, 0]); P(A, G.ico, PAL.ice, [0, -0.72, 0.18], [0.3, 0.3, 0.3]); }
      scale = 1.15; break;
    }
    case 'teslaColossus': {
      rig = mech(root, { ...c, primary: M(0x515a66, { m: 0.8, r: 0.32 }), glow: GLOW.cyan }, { w: 1.0, h: 1.0, legH: 0.85, head: 'dome', bulk: 1.4 });
      for (const x of [-0.58, 0.58]) {
        P(rig.body!, G.cyl, PAL.ceramic, [x, 1.15, -0.1], [0.16, 0.5, 0.16]);
        for (let i = 0; i < 4; i++) P(rig.body!, G.torus, PAL.copper, [x, 1.0 + i * 0.1, -0.1], [0.22, 0.22, 1.6], [Math.PI / 2, 0, 0], false);
        P(rig.body!, G.torusFat, PAL.chrome, [x, 1.45, -0.1], [0.26, 0.26, 0.6], [Math.PI / 2, 0, 0]);
        P(rig.body!, G.sph, GLOW.cyan, [x, 1.5, -0.1], [0.2, 0.2, 0.2], [0, 0, 0], false);
      }
      const chest = P(rig.body!, G.sph, GLOW.cyan, [0, 0.62, 0.42], [0.3, 0.3, 0.1], [0, 0, 0], false); rig.pulse = [chest];
      P(rig.body!, G.torus, PAL.chrome, [0, 0.62, 0.43], [0.32, 0.32, 1], [0, 0, 0], false);
      scale = 1.2; break;
    }
    case 'wraithling': {
      const b = grp(root); rig.body = b; rig.flyH = 2.2;
      P(b, G.oct, M(0x3d3270, { m: 0.7, r: 0.3 }), [0, 0, 0], [0.36, 0.46, 0.36]);
      for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; P(b, G.rbox, PAL.gunmetal, [Math.sin(a) * 0.2, 0, Math.cos(a) * 0.2], [0.04, 0.22, 0.12], [0, a, 0]); }
      P(b, G.sphLo, GLOW.purple, [0, 0, 0.15], [0.1, 0.1, 0.1], [0, 0, 0], false);
      P(b, G.cone, M(0xb48aff, { e: 0x7a3cff, ei: 1.4, t: 0.35 }), [0, -0.35, 0], [0.15, 0.3, 0.15], [Math.PI, 0, 0], false);
      rig.spin = [{ o: b, axis: 'y', speed: 4 }]; rig.height = 0.6; break;
    }
    case 'decoy': {
      const holo = M(0x7ff6ff, { e: 0x3ff0ff, ei: 1.2, t: 0.45 });
      rig = mech(root, { primary: holo, secondary: holo, glow: GLOW.cyan, team: holo }, { w: 0.5, h: 0.55, legH: 0.45, head: 'dome' });
      root.traverse(o => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = holo; });
      break;
    }
    // ------------------------------------------------ robot heroes
    case 'titanBrawler': {
      rig = mech(root, c, { w: 1.05, h: 0.9, legH: 0.55, head: 'box', bulk: 1.4 });
      for (const A of [rig.armL!, rig.armR!]) {
        P(A, G.rbox, c.secondary, [0, -0.78, 0.05], [0.52, 0.5, 0.58]);
        for (let i = 0; i < 4; i++) P(A, G.rbox, PAL.gunmetal, [-0.18 + i * 0.12, -0.85, 0.34], [0.1, 0.14, 0.08]);
        P(A, G.box, c.glow, [0, -0.66, 0.345], [0.36, 0.05, 0.01], [0, 0, 0], false);
      }
      for (const x of [-0.42, 0.42]) { P(rig.body!, G.cyl, PAL.brass, [x, 1.05, -0.45], [0.14, 0.6, 0.14]); P(rig.body!, G.cyl, PAL.black, [x, 1.36, -0.45], [0.1, 0.01, 0.1], [0, 0, 0], false); }
      rig.melee = true; scale = 1.25; break;
    }
    case 'voltRanger': {
      rig = mech(root, c, { w: 0.55, h: 0.6, legH: 0.55, head: 'dome' });
      P(rig.head!, G.cyl, c.secondary, [0, 0.28, -0.02], [0.5, 0.03, 0.5]);
      P(rig.head!, G.cone, c.secondary, [0, 0.35, -0.02], [0.3, 0.16, 0.3]);
      const rifle = grp(rig.armR!, [0, -0.35, 0.2]);
      P(rifle, G.rbox, PAL.gunmetal, [0, 0, 0.15], [0.1, 0.13, 0.5]);
      P(rifle, G.cyl, PAL.dark, [0, 0.02, 0.62], [0.04, 0.5, 0.04], [Math.PI / 2, 0, 0]);
      for (let i = 0; i < 3; i++) P(rifle, G.torus, c.glow, [0, 0.02, 0.45 + i * 0.12], [0.1, 0.1, 1], [0, 0, 0], false);
      P(rifle, G.cyl, PAL.dark, [0, 0.11, 0.12], [0.05, 0.2, 0.05], [Math.PI / 2, 0, 0]);
      P(rifle, G.rbox, PAL.dark, [0, -0.02, -0.16], [0.07, 0.11, 0.18]);
      rig.armR!.rotation.x = -1.3; rig.tool = rifle; scale = 1.15; break;
    }
    case 'hoverWraith': {
      const b = grp(root, [0, 0, 0]); rig.body = b; rig.flyH = 2.4;
      P(b, G.cone6, c.primary, [0, 0.25, 0], [0.85, 1.2, 0.85], [Math.PI, 0, 0]);
      for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; P(b, G.cyl, PAL.gunmetal, [Math.sin(a) * 0.22, -0.2, Math.cos(a) * 0.22], [0.14, 0.18, 0.14]); P(b, G.cone, c.glow, [Math.sin(a) * 0.22, -0.38, Math.cos(a) * 0.22], [0.1, 0.22, 0.1], [Math.PI, 0, 0], false); }
      P(b, G.torus, PAL.gunmetal, [0, 0.62, 0], [0.82, 0.82, 1], [Math.PI / 2, 0, 0], false);
      P(b, G.sph, c.secondary, [0, 1.0, 0], [0.52, 0.52, 0.52]);
      P(b, G.cone, c.primary, [0, 1.17, -0.05], [0.62, 0.55, 0.62]);
      P(b, G.rbox, PAL.tinted, [0, 1.0, 0.2], [0.3, 0.1, 0.1]);
      P(b, G.box, c.glow, [0, 1.0, 0.255], [0.26, 0.04, 0.01], [0, 0, 0], false);
      rig.armL = grp(b, [-0.52, 0.75, 0.1]); rig.armR = grp(b, [0.52, 0.75, 0.1]);
      for (const A of [rig.armL, rig.armR]) { P(A, G.sph, PAL.gunmetal, [0, 0, 0], [0.18, 0.18, 0.18]); P(A, G.cyl, PAL.dark, [0, 0, 0.25], [0.16, 0.55, 0.16], [Math.PI / 2, 0, 0]); P(A, G.cyl8, PAL.gunmetal, [0, 0, 0.5], [0.2, 0.08, 0.2], [Math.PI / 2, 0, 0]); P(A, G.sphLo, c.glow, [0, 0, 0.56], [0.12, 0.12, 0.12], [0, 0, 0], false); }
      rig.height = 1.7; scale = 1.1; break;
    }
    case 'aegisCore': {
      rig = mech(root, c, { w: 0.8, h: 0.7, legH: 0.45, head: 'dome', bulk: 1.2 });
      const ring = grp(rig.body!, [0, 0.4, 0]);
      P(ring, G.torus, c.glow, [0, 0, 0], [1.6, 1.6, 1.2], [Math.PI / 2, 0, 0], false);
      for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; const pl = grp(ring, [Math.sin(a) * 0.8, 0, Math.cos(a) * 0.8]); pl.rotation.y = a; P(pl, G.rbox, c.secondary, [0, 0, 0], [0.3, 0.45, 0.07]); P(pl, G.box, c.glow, [0, 0, 0.04], [0.2, 0.04, 0.01], [0, 0, 0], false); }
      rig.spin = [{ o: ring, axis: 'y', speed: 1.5 }];
      scale = 1.15; break;
    }
    case 'lancerPrime': {
      rig = mech(root, c, { w: 0.7, h: 0.7, legH: 0.55, head: 'helm' });
      const lance = grp(rig.armR!, [0, -0.5, 0.1]);
      P(lance, G.rbox, PAL.gunmetal, [0, 0, 0.1], [0.12, 0.12, 0.3]);
      P(lance, G.cone, c.secondary, [0, 0, 0.95], [0.16, 1.7, 0.16], [Math.PI / 2, 0, 0]);
      P(lance, G.cone, c.glow, [0, 0, 1.75], [0.07, 0.35, 0.07], [Math.PI / 2, 0, 0], false);
      P(lance, G.torus, PAL.brass, [0, 0, 0.3], [0.2, 0.2, 1.5], [0, 0, 0], false);
      rig.armR!.rotation.x = -1.3; rig.tool = lance;
      for (const x of [-0.18, 0.18]) { P(rig.body!, G.cyl, PAL.gunmetal, [x, 0.5, -0.42], [0.18, 0.5, 0.18]); P(rig.body!, G.cyl8, PAL.dark, [x, 0.22, -0.42], [0.2, 0.08, 0.2]); P(rig.body!, G.cone, GLOW.orange, [x, 0.1, -0.42], [0.13, 0.25, 0.13], [Math.PI, 0, 0], false); }
      scale = 1.15; break;
    }
    case 'infernoDrake': {
      const b = grp(root); rig.body = b; rig.flyH = 3.0;
      P(b, G.capsule, c.primary, [0, 0.8, 0], [0.6, 0.55, 0.6], [Math.PI / 2, 0, 0]);
      for (const z of [-0.3, 0, 0.3]) P(b, G.torus, PAL.gunmetal, [0, 0.8, z], [0.6, 0.6, 0.8], [0, 0, 0], false);
      for (let i = 0; i < 4; i++) P(b, G.cone, c.secondary, [0, 1.1, -0.3 + i * 0.2], [0.08, 0.2, 0.12], [-0.3, 0, 0]);
      const neck = grp(b, [0, 1.0, 0.55]); neck.rotation.x = -0.6;
      for (let i = 0; i < 3; i++) P(neck, G.cyl8, i % 2 ? PAL.gunmetal : c.secondary, [0, 0.1 + i * 0.2, 0], [0.28 - i * 0.02, 0.2, 0.28 - i * 0.02]);
      const head = grp(neck, [0, 0.7, 0.05]); rig.head = head;
      P(head, G.rbox, c.primary, [0, 0.03, 0.15], [0.4, 0.24, 0.6]);
      P(head, G.rbox, PAL.gunmetal, [0, -0.1, 0.18], [0.34, 0.08, 0.5], [0.15, 0, 0]);
      P(head, G.box, c.glow, [0, 0.08, 0.32], [0.3, 0.05, 0.05], [0, 0, 0], false);
      P(head, G.cyl, PAL.dark, [0, -0.02, 0.47], [0.12, 0.06, 0.12], [Math.PI / 2, 0, 0]);
      P(head, G.cone, c.secondary, [-0.12, 0.2, -0.05], [0.07, 0.3, 0.07], [-0.6, 0, 0]); P(head, G.cone, c.secondary, [0.12, 0.2, -0.05], [0.07, 0.3, 0.07], [-0.6, 0, 0]);
      for (let i = 0; i < 3; i++) P(b, G.cyl8, i % 2 ? PAL.gunmetal : c.secondary, [0, 0.8, -0.7 - i * 0.2], [0.22 - i * 0.05, 0.2, 0.22 - i * 0.05], [Math.PI / 2, 0, 0]);
      P(b, G.cone, c.secondary, [0, 0.8, -1.4], [0.12, 0.4, 0.04], [-Math.PI / 2, 0, 0]);
      rig.wings = [];
      for (const s of [-1, 1]) {
        const w = grp(b, [s * 0.3, 1.0, 0]);
        const m = P(w, G.tri, c.secondary, [0, 0, -0.3], [1.3 * s, 1, 0.9], [0, 0, 0], false);
        m.material = M((c.secondary as THREE.MeshStandardMaterial).color.getHex(), { m: 0.5, r: 0.45, ds: true });
        pipe(w, [0, 0.02, -0.3], [s * 1.3, 0.02, -0.04], 0.025, PAL.gunmetal, true);
        pipe(w, [0, 0.02, -0.3], [s * 0.6, 0.02, 0.5], 0.02, PAL.gunmetal, true);
        rig.wings.push(w);
      }
      rig.height = 1.8; scale = 1.25; break;
    }
    // ------------------------------------------------ newer robot heroes
    case 'ironSovereign': {
      // the robot king: heavy royal mech with a crystal crown, plated cape and a war hammer
      rig = mech(root, c, { w: 1.1, h: 0.95, legH: 0.6, head: 'helm', bulk: 1.45 });
      const gold = skin ? c.secondary : PAL.gold;
      const crown = grp(rig.head!, [0, 0.42, 0]);
      P(crown, G.cyl, gold, [0, 0, 0], [0.5, 0.1, 0.5]);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        P(crown, G.cone4, gold, [Math.sin(a) * 0.22, 0.13, Math.cos(a) * 0.22], [0.09, 0.22, 0.09]);
        P(crown, G.oct, i % 2 ? c.glow : GLOW.red, [Math.sin(a) * 0.22, 0.27, Math.cos(a) * 0.22], [0.07, 0.1, 0.07], [0, 0, 0], false);
      }
      const jewel = P(crown, G.oct, c.glow, [0, 0.12, 0.25], [0.12, 0.16, 0.06], [0, 0, 0], false); rig.pulse = [jewel];
      for (const x of [-0.66, 0.66]) {
        const pd = grp(rig.body!, [x, 0.95, 0]); pd.rotation.z = x > 0 ? -0.25 : 0.25;
        P(pd, G.rbox, c.secondary, [0, 0, 0], [0.46, 0.2, 0.66]);
        P(pd, G.box, gold, [0, 0.1, 0], [0.48, 0.03, 0.68], [0, 0, 0], false);
        P(pd, G.cone4, gold, [x > 0 ? 0.12 : -0.12, 0.18, 0], [0.08, 0.2, 0.08]);
      }
      P(rig.body!, G.torus, gold, [0, 0.66, 0.38], [0.36, 0.36, 1.4], [0, 0, 0], false);
      P(rig.body!, G.oct, c.glow, [0, 0.66, 0.4], [0.16, 0.2, 0.08], [0, 0, 0], false);
      // cape of overlapping armour plates hanging from the shoulders
      const cape = grp(rig.body!, [0, 0.98, -0.5]); rig.cape = cape;
      const capeM = skin ? c.primary : M(0x7a1f2a, { m: 0.35, r: 0.55, k: 'fabric' });
      for (let r = 0; r < 4; r++) for (let k = -1; k <= 1; k++) P(cape, G.rbox, capeM, [k * 0.3, -0.18 - r * 0.24, -r * 0.03], [0.32, 0.26, 0.05]);
      P(cape, G.box, gold, [0, -1.1, -0.1], [0.95, 0.04, 0.06], [0, 0, 0], false);
      // war hammer
      const hammer = grp(rig.armR!, [0, -0.78, 0.12]);
      P(hammer, G.cyl8, PAL.gunmetal, [0, 0, 0.35], [0.07, 1.1, 0.07], [Math.PI / 2, 0, 0]);
      P(hammer, G.rbox, PAL.iron, [0, 0, 0.95], [0.5, 0.32, 0.32]);
      P(hammer, G.rbox, gold, [0, 0, 0.95], [0.54, 0.08, 0.36]);
      for (const x of [-0.27, 0.27]) P(hammer, G.cyl, c.glow, [x, 0, 0.95], [0.18, 0.02, 0.18], [0, 0, Math.PI / 2], false);
      rig.armR!.rotation.x = -0.35; rig.tool = hammer; rig.melee = true;
      scale = 1.3; break;
    }
    case 'empressVela': {
      // the robot queen on a levitating throne, a scepter in hand and a halo of mirror shards
      const b = grp(root); rig.body = b; rig.flyH = 2.1;
      const gold = skin ? c.secondary : PAL.gold;
      P(b, G.cyl, PAL.gunmetal, [0, 0, 0], [1.1, 0.14, 1.1]);
      P(b, G.torus, c.glow, [0, -0.02, 0], [1.14, 1.14, 1.2], [Math.PI / 2, 0, 0], false);
      for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + Math.PI / 4; P(b, G.cone, c.glow, [Math.sin(a) * 0.38, -0.18, Math.cos(a) * 0.38], [0.12, 0.26, 0.12], [Math.PI, 0, 0], false); }
      P(b, G.rbox, c.secondary, [0, 0.2, -0.05], [0.7, 0.18, 0.6]);
      P(b, G.rbox, c.secondary, [0, 0.62, -0.36], [0.7, 0.84, 0.14]);
      for (let i = -2; i <= 2; i++) P(b, G.cone4, gold, [i * 0.14, 1.12 + (2 - Math.abs(i)) * 0.08, -0.36], [0.07, 0.26 + (2 - Math.abs(i)) * 0.1, 0.05]);
      P(b, G.oct, c.glow, [0, 0.92, -0.28], [0.12, 0.16, 0.05], [0, 0, 0], false);
      // the queen
      const robe = skin ? c.primary : M(0x5a2a8a, { m: 0.4, r: 0.45, k: 'fabric' });
      P(b, G.cone, robe, [0, 0.52, 0.02], [0.5, 0.62, 0.42]);
      P(b, G.rbox, c.primary, [0, 0.86, 0.02], [0.36, 0.3, 0.26]);
      P(b, G.box, gold, [0, 0.86, 0.15], [0.2, 0.2, 0.01], [0, 0, Math.PI / 4], false);
      const head = grp(b, [0, 1.08, 0.04]); rig.head = head;
      P(head, G.sph, c.primary, [0, 0.08, 0], [0.24, 0.26, 0.24]);
      P(head, G.rbox, PAL.tinted, [0, 0.08, 0.1], [0.18, 0.06, 0.06]);
      P(head, G.box, c.glow, [0, 0.08, 0.13], [0.15, 0.025, 0.01], [0, 0, 0], false);
      P(head, G.torus, gold, [0, 0.2, 0], [0.22, 0.22, 1.2], [Math.PI / 2, 0, 0], false);
      for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; P(head, G.cone4, gold, [Math.sin(a) * 0.1, 0.27, Math.cos(a) * 0.1], [0.035, 0.12, 0.035]); }
      rig.armL = grp(b, [-0.24, 0.94, 0.06]); rig.armR = grp(b, [0.24, 0.94, 0.06]);
      for (const A of [rig.armL, rig.armR]) { P(A, G.sph, PAL.gunmetal, [0, 0, 0], [0.11, 0.11, 0.11]); P(A, G.rbox, c.primary, [0, -0.14, 0.04], [0.08, 0.26, 0.09], [0.4, 0, 0]); }
      const sc = grp(rig.armR, [0, -0.24, 0.12]);
      P(sc, G.cyl8, gold, [0, 0.2, 0], [0.035, 0.7, 0.035]);
      P(sc, G.torus, gold, [0, 0.58, 0], [0.16, 0.16, 1.4], [0, 0, 0], false);
      const orb = P(sc, G.sph, c.glow, [0, 0.58, 0], [0.12, 0.12, 0.12], [0, 0, 0], false);
      rig.tool = sc; rig.pulse = [orb];
      // halo of mirror shards
      const halo = grp(b, [0, 0.9, 0]);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; P(halo, G.oct, PAL.chrome, [Math.sin(a) * 0.75, (i % 2) * 0.16, Math.cos(a) * 0.75], [0.12, 0.22, 0.04], [0, a, 0]); }
      rig.spin = [{ o: halo, axis: 'y', speed: 1.2 }];
      rig.height = 1.5; scale = 1.15; break;
    }
    case 'forgeWarden': {
      // a heavy engineering mech: welding torch, a crane boom with a hook and tool crates on its back
      rig = mech(root, c, { w: 0.9, h: 0.8, legH: 0.5, head: 'box', bulk: 1.3, pack: false });
      P(rig.head!, G.hemi, PAL.hazard, [0, 0.36, 0], [0.62, 0.32, 0.6]);
      P(rig.head!, G.box, PAL.hazard, [0, 0.36, 0.25], [0.66, 0.04, 0.22], [0, 0, 0], false);
      hazardStripe(rig.body!, [0, 0.32, 0.36], 0.6);
      crate(rig.body!, [-0.22, 0.38, -0.5], 0.4, 0, PAL.olive);
      crate(rig.body!, [0.22, 0.38, -0.5], 0.36, 0.2, PAL.hazard);
      const boom = grp(rig.body!, [0.2, 0.9, -0.42]); boom.rotation.x = -0.5;
      pipe(boom, [0, 0, 0], [0, 0.9, 0.35], 0.04, PAL.hazard, true);
      pipe(boom, [0, 0.9, 0.35], [0, 0.95, 0.75], 0.035, PAL.hazard, true);
      pipe(boom, [0, 0.95, 0.75], [0, 0.55, 0.78], 0.008, PAL.cable);
      P(boom, G.torus, PAL.steel, [0, 0.5, 0.78], [0.1, 0.1, 1.5], [0, Math.PI / 2, 0], false);
      const torch = grp(rig.armR!, [0, -0.6, 0.12]);
      P(torch, G.cyl, PAL.gunmetal, [0, 0, 0.12], [0.12, 0.3, 0.12], [Math.PI / 2, 0, 0]);
      P(torch, G.cone, PAL.copper, [0, 0, 0.33], [0.08, 0.16, 0.08], [Math.PI / 2, 0, 0]);
      const flame = P(torch, G.cone, GLOW.cyan, [0, 0, 0.47], [0.06, 0.14, 0.06], [Math.PI / 2, 0, 0], false);
      pipe(torch, [0, 0.05, 0], [0, 0.3, -0.35], 0.018, PAL.cable);
      rig.armR!.rotation.x = -1.1; rig.tool = torch; rig.pulse = [flame];
      const claw = grp(rig.armL!, [0, -0.62, 0.05]);
      for (const x of [-1, 1]) P(claw, G.rbox, PAL.gunmetal, [x * 0.07, -0.08, 0.06], [0.04, 0.2, 0.06], [0.3, 0, x * 0.25]);
      scale = 1.15; break;
    }
    case 'tidebreaker': {
      // a sea-going walker: diving-helmet head, water tanks on its back and a wave cannon arm
      rig = mech(root, { ...c, glow: skin ? c.glow : GLOW.cyan }, { w: 0.85, h: 0.75, legH: 0.6, head: 'dome', bulk: 1.25, pack: false });
      P(rig.head!, G.sph, PAL.glass, [0, 0.22, 0.02], [0.62, 0.56, 0.62], [0, 0, 0], false);
      P(rig.head!, G.torus, PAL.brass, [0, 0.0, 0], [0.5, 0.5, 1.4], [Math.PI / 2, 0, 0], false);
      for (const x of [-0.2, 0.2]) {
        P(rig.body!, G.capsule, PAL.glass, [x, 0.6, -0.42], [0.2, 0.42, 0.2]);
        P(rig.body!, G.capsule, GLOW.cyan, [x, 0.55, -0.42], [0.14, 0.28, 0.14], [0, 0, 0], false);
        P(rig.body!, G.cyl, PAL.brass, [x, 0.98, -0.42], [0.16, 0.06, 0.16]);
        pipe(rig.body!, [x, 1.0, -0.42], [x * 2.5, 0.8, -0.05], 0.02, PAL.cable);
      }
      for (const K of rig.knees!) for (const x of [-1, 1]) P(K, G.box, c.secondary, [x * 0.07, -0.27, 0.24], [0.06, 0.02, 0.24], [0, x * 0.3, 0]);
      const cannon = grp(rig.armR!, [0, -0.55, 0.15]);
      P(cannon, G.cyl, PAL.gunmetal, [0, 0, 0.25], [0.26, 0.6, 0.26], [Math.PI / 2, 0, 0]);
      for (let i = 0; i < 3; i++) P(cannon, G.torus, GLOW.cyan, [0, 0, 0.1 + i * 0.16], [0.28, 0.28, 1.4], [0, 0, 0], false);
      P(cannon, G.cyl, PAL.dark, [0, 0, 0.58], [0.3, 0.08, 0.3], [Math.PI / 2, 0, 0]);
      const mouth = P(cannon, G.cyl, GLOW.cyan, [0, 0, 0.625], [0.2, 0.01, 0.2], [Math.PI / 2, 0, 0], false);
      rig.armR!.rotation.x = -1.25; rig.tool = cannon; rig.pulse = [mouth];
      scale = 1.2; break;
    }
    case 'sentinelPrime': {
      // a fortress on legs: tower shield and a shoulder-mounted cannon
      rig = mech(root, c, { w: 1.15, h: 1.0, legH: 0.6, head: 'helm', bulk: 1.5 });
      for (const x of [-0.7, 0.7]) P(rig.body!, G.rbox, c.secondary, [x, 1.0, 0], [0.5, 0.28, 0.7], [0, 0, x > 0 ? -0.2 : 0.2]);
      const sh = grp(rig.armL!, [-0.05, -0.55, 0.32]);
      P(sh, G.rbox, c.secondary, [0, 0, 0], [0.75, 1.3, 0.1]);
      P(sh, G.rbox, c.primary, [0, 0, 0.06], [0.55, 1.1, 0.04]);
      P(sh, G.oct, c.glow, [0, 0.15, 0.09], [0.2, 0.28, 0.06], [0, 0, 0], false);
      for (const y of [-0.45, 0.45]) P(sh, G.box, PAL.steel, [0, y, 0.085], [0.6, 0.04, 0.02], [0, 0, 0], false);
      const can = grp(rig.body!, [0.42, 1.18, -0.1]); rig.tool = can;
      P(can, G.rbox, PAL.gunmetal, [0, 0, 0], [0.3, 0.26, 0.5]);
      P(can, G.cyl, PAL.dark, [0, 0.02, 0.5], [0.1, 0.65, 0.1], [Math.PI / 2, 0, 0]);
      P(can, G.cyl8, PAL.gunmetal, [0, 0.02, 0.82], [0.15, 0.12, 0.15], [Math.PI / 2, 0, 0]);
      P(can, G.box, c.glow, [0, 0.14, 0.1], [0.2, 0.02, 0.2], [0, 0, 0], false);
      rig.barrels = [can];
      scale = 1.3; break;
    }
    case 'royalGuard': {
      // a summoned royal guard: gilded armour, halberd and a small shield
      rig = mech(root, { ...c, primary: PAL.brass, secondary: PAL.dark }, { w: 0.5, h: 0.5, legH: 0.38, head: 'helm' });
      const hb = grp(rig.armR!, [0, -0.4, 0.08]);
      P(hb, G.cyl8, PAL.wood, [0, 0.25, 0], [0.04, 1.3, 0.04]);
      P(hb, G.box, PAL.steel, [0.08, 0.82, 0], [0.18, 0.2, 0.02]);
      P(hb, G.cone4, PAL.steel, [0, 0.98, 0], [0.05, 0.2, 0.05]);
      const sh = grp(rig.armL!, [-0.03, -0.32, 0.12]);
      P(sh, G.rbox, c.team, [0, 0, 0], [0.32, 0.4, 0.05]);
      P(sh, G.box, PAL.gold, [0, 0, 0.03], [0.06, 0.3, 0.01], [0, 0, 0], false);
      rig.tool = hb; rig.melee = true; break;
    }
    case 'fieldTurret': {
      // an auto-turret on a tripod, built by the Forge Warden
      const base = grp(root);
      for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; pipe(base, [0, 0.55, 0], [Math.sin(a) * 0.55, 0, Math.cos(a) * 0.55], 0.04, PAL.hazard, true); P(base, G.cyl8, PAL.dark, [Math.sin(a) * 0.55, 0.03, Math.cos(a) * 0.55], [0.14, 0.06, 0.14]); }
      P(base, G.cyl8, PAL.gunmetal, [0, 0.58, 0], [0.26, 0.12, 0.26]);
      const tur = grp(root, [0, 0.7, 0]); rig.turret = tur;
      P(tur, G.rbox, PAL.hazard, [0, 0.1, -0.05], [0.42, 0.3, 0.5]);
      P(tur, G.box, PAL.black, [0, 0.27, -0.05], [0.3, 0.03, 0.4], [0, 0, 0], false);
      P(tur, G.rbox, PAL.tinted, [0, 0.18, 0.2], [0.24, 0.08, 0.04]);
      P(tur, G.box, GLOW.cyan, [0, 0.18, 0.225], [0.18, 0.03, 0.01], [0, 0, 0], false);
      rig.barrels = [];
      for (const x of [-0.1, 0.1]) { const br = grp(tur, [x, 0.06, 0.25]); P(br, G.cyl, PAL.dark, [0, 0, 0.18], [0.07, 0.42, 0.07], [Math.PI / 2, 0, 0]); P(br, G.cyl8, PAL.gunmetal, [0, 0, 0.38], [0.1, 0.06, 0.1], [Math.PI / 2, 0, 0]); rig.barrels.push(br); }
      rig.height = 1.2; scale = 1.1; break;
    }
    case 'crownFalcon': {
      // a gilded robot falcon
      const b = grp(root); rig.body = b; rig.flyH = 1.9;
      P(b, G.capsule, PAL.gold, [0, 0, 0], [0.22, 0.3, 0.22], [Math.PI / 2, 0, 0]);
      P(b, G.sph, PAL.gold, [0, 0.08, 0.28], [0.2, 0.2, 0.2]);
      P(b, G.cone, PAL.dark, [0, 0.05, 0.42], [0.07, 0.14, 0.07], [Math.PI / 2 + 0.3, 0, 0]);
      for (const x of [-1, 1]) P(b, G.sphLo, GLOW.red, [x * 0.07, 0.12, 0.36], [0.04, 0.04, 0.04], [0, 0, 0], false);
      P(b, G.tri, PAL.brass, [0, 0, -0.25], [0.3, 1, 0.4], [0, Math.PI, 0], false).material = M(0xb8953f, { m: 0.85, r: 0.34, ds: true });
      rig.wings = [];
      for (const sd of [-1, 1]) {
        const w = grp(b, [sd * 0.1, 0.06, 0]);
        P(w, G.tri, PAL.gold, [0, 0, -0.2], [0.7 * sd, 1, 0.55], [0, 0, 0], false).material = M(0xe8b532, { m: 0.92, r: 0.26, ds: true });
        rig.wings.push(w);
      }
      rig.height = 0.6; break;
    }
    // ------------------------------------------------ pets
    case 'sparkDrone': {
      const b = grp(root); rig.body = b; rig.flyH = 1.6;
      P(b, G.sph, PAL.steel, [0, 0, 0], [0.34, 0.34, 0.34]);
      P(b, G.cyl, PAL.lens, [0, 0, 0.16], [0.12, 0.04, 0.12], [Math.PI / 2, 0, 0]);
      const s = P(b, G.sphLo, GLOW.cyan, [0, 0.24, 0], [0.12, 0.12, 0.12], [0, 0, 0], false); rig.pulse = [s];
      P(b, G.torus, PAL.brass, [0, 0, 0], [0.45, 0.45, 1], [Math.PI / 2, 0, 0], false);
      for (const x of [-1, 1]) P(b, G.rbox, PAL.gunmetal, [x * 0.2, 0, 0], [0.06, 0.12, 0.16]);
      rig.height = 0.6; break;
    }
    case 'medBot': {
      const b = grp(root); rig.body = b; rig.flyH = 1.5;
      P(b, G.capsule, PAL.white, [0, 0, 0], [0.3, 0.2, 0.3]);
      P(b, G.torus, PAL.gunmetal, [0, 0, 0], [0.31, 0.31, 1], [Math.PI / 2, 0, 0], false);
      P(b, G.box, GLOW.green, [0, 0, 0.16], [0.18, 0.05, 0.02], [0, 0, 0], false); P(b, G.box, GLOW.green, [0, 0, 0.16], [0.05, 0.18, 0.02], [0, 0, 0], false);
      P(b, G.cone, M(0x7dff9a, { e: 0x3fff6a, ei: 1.4, t: 0.35 }), [0, -0.3, 0], [0.12, 0.2, 0.12], [Math.PI, 0, 0], false);
      rig.height = 0.6; break;
    }
    case 'shieldBot': {
      const b = grp(root, [0, 0.3, 0]); rig.body = b;
      P(b, G.sph, PAL.steel, [0, 0, 0], [0.45, 0.4, 0.45]);
      P(b, G.torus, PAL.gunmetal, [0, -0.04, 0], [0.45, 0.45, 1], [Math.PI / 2, 0, 0], false);
      P(b, G.cyl, PAL.lens, [0, 0.05, 0.2], [0.12, 0.05, 0.12], [Math.PI / 2, 0, 0]);
      P(b, G.cyl, GLOW.blue, [0, 0.05, 0.3], [0.45, 0.04, 0.45], [Math.PI / 2, 0, 0], false).material = M(0x6fb8ff, { e: 0x3f8fff, ei: 1.5, t: 0.6 });
      rig.height = 0.8; break;
    }
    case 'scoutHound': {
      // a four-legged scout robot with a sensor head and jointed legs
      const b = grp(root, [0, 0.42, 0]); rig.body = b;
      P(b, G.rbox, PAL.hazard, [0, 0, 0], [0.32, 0.18, 0.66]);
      P(b, G.rbox, PAL.gunmetal, [0, -0.08, 0], [0.26, 0.06, 0.6]);
      P(b, G.rbox, PAL.dark, [0, 0.11, -0.12], [0.2, 0.06, 0.26]);
      P(b, G.rbox, PAL.dark, [0, 0.06, 0.4], [0.24, 0.14, 0.2]);
      P(b, G.rbox, PAL.tinted, [0, 0.07, 0.505], [0.2, 0.07, 0.02]);
      P(b, G.box, GLOW.red, [0, 0.07, 0.516], [0.16, 0.025, 0.01], [0, 0, 0], false);
      P(b, G.cyl8, PAL.steel, [0.08, 0.2, -0.2], [0.01, 0.16, 0.01]);
      rig.legs = []; rig.knees = [];
      for (const [x, z] of [[0.15, 0.24], [-0.15, 0.24], [0.15, -0.24], [-0.15, -0.24]]) {
        const l = grp(b, [x, -0.04, z]);
        P(l, G.sph, PAL.gunmetal, [0, 0, 0], [0.09, 0.09, 0.09]);
        P(l, G.rbox, PAL.hazard, [0, -0.09, 0.02], [0.06, 0.18, 0.08], [0.25, 0, 0]);
        const k = grp(l, [0, -0.18, 0.05]);
        P(k, G.cyl, PAL.gunmetal, [0, 0, 0], [0.06, 0.07, 0.06], [0, 0, Math.PI / 2]);
        P(k, G.rbox, PAL.dark, [0, -0.08, -0.03], [0.04, 0.17, 0.05], [-0.35, 0, 0]);
        P(k, G.sph, PAL.rubber, [0, -0.17, -0.06], [0.06, 0.05, 0.06]);
        rig.legs.push(l); rig.knees.push(k);
      }
      rig.height = 0.9; break;
    }
    // ------------------------------------------------ guardians
    case 'guardMech': {
      rig = mech(root, { ...c, primary: M(0x7a2a24, { m: 0.55, r: 0.4 }), glow: GLOW.red }, { w: 0.8, h: 0.7, legH: 0.5, head: 'helm', bulk: 1.2 });
      const sh = grp(rig.armL!, [0, -0.45, 0.25]);
      P(sh, G.rbox, PAL.gunmetal, [0, 0, 0], [0.12, 0.8, 0.6], [0, Math.PI / 2, 0]);
      P(sh, G.rbox, PAL.tinted, [0, 0.2, 0.065], [0.36, 0.07, 0.02]);
      scale = 1.05; break;
    }
    case 'sniperDrone': {
      const b = grp(root); rig.body = b; rig.flyH = 2.2;
      P(b, G.rbox, M(0x7a2a24, { m: 0.55, r: 0.4 }), [0, 0, 0], [0.46, 0.22, 0.62]);
      P(b, G.cyl, PAL.dark, [0, -0.05, 0.62], [0.06, 0.8, 0.06], [Math.PI / 2, 0, 0]);
      P(b, G.cyl8, PAL.gunmetal, [0, -0.05, 1.0], [0.1, 0.1, 0.1], [Math.PI / 2, 0, 0]);
      P(b, G.cyl, PAL.dark, [0, 0.1, 0.25], [0.06, 0.24, 0.06], [Math.PI / 2, 0, 0]);
      P(b, G.sphLo, GLOW.red, [0, 0.03, 0.32], [0.1, 0.1, 0.1], [0, 0, 0], false);
      rig.spin = [];
      for (const x of [-0.42, 0.42]) { P(b, G.cyl, PAL.gunmetal, [x, 0.04, 0], [0.1, 0.1, 0.1]); P(b, G.torus, PAL.dark, [x, 0.08, 0], [0.42, 0.42, 0.5], [Math.PI / 2, 0, 0], false); rig.spin.push({ o: rotor(b, [x, 0.11, 0], 0.19), axis: 'y', speed: 34 }); }
      rig.height = 0.8; break;
    }
    default: {
      rig = mech(root, c, { w: 0.5, h: 0.5, legH: 0.35 });
    }
  }
  root.scale.setScalar(scale);
  rig.height *= scale;
  bakeStatic(g, rig, `u|${type}|${team}|${skin ?? ''}`);
  g.userData.rig = rig;
  return { g, rig };
}

/** A Builder Bot that walks between its Builder Bay and the job site: hard hat, hazard paint and a hammer. */
export function builderBot(): { g: THREE.Group; rig: Rig } {
  const g = new THREE.Group();
  const root = grp(g);
  const c = { primary: PAL.hazard, secondary: PAL.iron, glow: GLOW.cyan, team: M(0x2f7fd8, { m: 0.35, r: 0.45 }) };
  const rig = mech(root, c, { w: 0.42, h: 0.4, legH: 0.3, head: 'box', pack: false });
  P(rig.head!, G.hemi, PAL.hazard, [0, 0.17, 0], [0.3, 0.16, 0.3]);
  P(rig.head!, G.box, PAL.hazard, [0, 0.17, 0.12], [0.32, 0.02, 0.1], [0, 0, 0], false);
  crate(rig.body!, [0, 0.22, -0.22], 0.22, 0, PAL.olive);
  const hm = grp(rig.armR!, [0, -0.3, 0.06]);
  P(hm, G.cyl8, PAL.wood, [0, 0, 0.12], [0.03, 0.3, 0.03], [Math.PI / 2, 0, 0]);
  P(hm, G.rbox, PAL.steel, [0, 0, 0.28], [0.16, 0.08, 0.08]);
  rig.tool = hm; rig.melee = true;
  root.scale.setScalar(0.9); rig.height *= 0.9;
  bakeStatic(g, rig, 'builderBot');
  g.userData.rig = rig;
  return { g, rig };
}

// ---------------------------------------------------------------- thumbnails for the UI
let thumbRenderer: THREE.WebGLRenderer | null = null;
let thumbEnv: THREE.Texture | null = null;
const thumbCache = new Map<string, string>();
export function thumbnail(kind: 'b' | 'u', type: string, level = 1, skin?: string): string {
  const key = `${kind}|${type}|${level}|${skin ?? ''}`;
  const hit = thumbCache.get(key);
  if (hit) return hit;
  if (!thumbRenderer) {
    thumbRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    thumbRenderer.setSize(128, 128);
    thumbRenderer.outputColorSpace = THREE.SRGBColorSpace;
    thumbRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    const pm = new THREE.PMREMGenerator(thumbRenderer);
    thumbEnv = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
  }
  const scene = new THREE.Scene();
  scene.environment = thumbEnv;
  scene.environmentIntensity = 0.6;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2.2));
  const d = new THREE.DirectionalLight(0xffffff, 2.5); d.position.set(-3, 6, 4); scene.add(d);
  const { g, rig } = kind === 'b' ? buildingModel(type, level) : unitModel(type, 0, skin);
  if (kind === 'u' && rig.flyH) g.position.y = 0;
  scene.add(g);
  const box = new THREE.Box3().setFromObject(g);
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  const r = Math.max(size.x, size.y, size.z) * 0.95;
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  cam.position.set(center.x + r * 1.3, center.y + r * 1.05, center.z + r * 1.6);
  cam.lookAt(center);
  thumbRenderer.render(scene, cam);
  const url = thumbRenderer.domElement.toDataURL('image/png');
  thumbCache.set(key, url);
  return url;
}
