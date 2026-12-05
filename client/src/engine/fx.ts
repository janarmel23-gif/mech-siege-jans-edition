// ============================================================================
// Visual effects: particle pools (one draw call each), projectiles, lightning,
// physics debris and shockwave rings. Purely cosmetic - the simulation decides
// all damage; effects only make it look good.
// ============================================================================
import * as THREE from 'three';
import type { World } from './world.ts';
import { G, M, GLOW, PAL } from './models.ts';

type V = THREE.Vector3;
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

class Particles {
  max: number; n = 0; cursor = 0;
  pos: Float32Array; col: Float32Array; size: Float32Array; alpha: Float32Array;
  vel: Float32Array; life: Float32Array; maxLife: Float32Array; grow: Float32Array; grav: Float32Array; size0: Float32Array; drag: Float32Array; fade: Float32Array;
  geo = new THREE.BufferGeometry();
  points: THREE.Points;
  mat: THREE.ShaderMaterial;
  constructor(max: number, additive: boolean) {
    this.max = max;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.size = new Float32Array(max); this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.maxLife = new Float32Array(max); this.grow = new Float32Array(max);
    this.grav = new Float32Array(max); this.size0 = new Float32Array(max); this.drag = new Float32Array(max); this.fade = new Float32Array(max);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, vertexColors: true,
      uniforms: { scale: { value: 600 } },
      vertexShader: `attribute float size; attribute float alpha; varying vec3 vC; varying float vA; uniform float scale;
        void main(){ vC = color; vA = alpha; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: additive
        ? `varying vec3 vC; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vC * a * vA * 1.6, a * vA); }`
        : `varying vec3 vC; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.15, d) * vA; if (a < 0.01) discard; gl_FragColor = vec4(vC, a); }`,
    });
    this.points = new THREE.Points(this.geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 5 : 4;
  }
  emit(p: V, v: V, color: THREE.Color, size: number, life: number, o: { grow?: number; grav?: number; drag?: number; fade?: number } = {}) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = v.x; this.vel[i * 3 + 1] = v.y; this.vel[i * 3 + 2] = v.z;
    this.col[i * 3] = color.r; this.col[i * 3 + 1] = color.g; this.col[i * 3 + 2] = color.b;
    this.size[i] = size; this.size0[i] = size; this.life[i] = life; this.maxLife[i] = life;
    this.grow[i] = o.grow ?? 0; this.grav[i] = o.grav ?? 0; this.drag[i] = o.drag ?? 0.5; this.fade[i] = o.fade ?? 1; this.alpha[i] = 1;
  }
  update(dt: number) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) this.alpha[i] = 0; continue; }
      this.life[i] -= dt;
      const k = Math.pow(this.drag[i], dt);
      this.vel[i * 3] *= k; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * k - this.grav[i] * dt; this.vel[i * 3 + 2] *= k;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.pos[i * 3 + 1] < 0.02 && this.grav[i] > 0) { this.pos[i * 3 + 1] = 0.02; this.vel[i * 3 + 1] *= -0.3; }
      const f = Math.max(0, this.life[i] / this.maxLife[i]);
      this.size[i] = this.size0[i] * (1 + this.grow[i] * (1 - f));
      this.alpha[i] = Math.pow(f, this.fade[i]);
    }
    for (const n of ['position', 'color', 'size', 'alpha']) (this.geo.attributes[n] as THREE.BufferAttribute).needsUpdate = true;
  }
}

interface Proj { mesh: THREE.Object3D | null; from: V; to: V; t: number; dur: number; arc: number; trail?: THREE.Color; onHit?: () => void; spin?: boolean; kind: string }
interface Debris { p: V; v: V; r: V; w: V; life: number; s: number }
interface Bolt { line: THREE.Line; life: number; max: number }
interface Ring { mesh: THREE.Mesh; life: number; max: number; r0: number; r1: number; persist?: boolean; color: THREE.Color }

const C = (h: number | string) => new THREE.Color(h as any);
const COL = {
  fire: C(0xff8a2a), fire2: C(0xffd060), smoke: C(0x4a4a4a), smokeL: C(0x9a948a), dust: C(0xb8a382), spark: C(0xffe08a),
  cyan: C(0x7ff6ff), purple: C(0xb68cff), green: C(0x7dff9a), pink: C(0xff7ae6), red: C(0xff4a3a), white: C(0xffffff), ice: C(0xcff6ff), blue: C(0x7fb8ff), gold: C(0xffd23f),
  water: C(0x3fc8e8), foam: C(0xe8fbff), royal: C(0xc77dff), orange: C(0xffa040),
};

export class FX {
  world: World;
  group = new THREE.Group();
  add = new Particles(5000, true);
  norm = new Particles(3500, false);
  projs: Proj[] = [];
  debrisMesh: THREE.InstancedMesh;
  debris: Debris[] = [];
  bolts: Bolt[] = [];
  rings: Ring[] = [];
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpE = new THREE.Euler();

  constructor(world: World) {
    this.world = world;
    this.group.add(this.add.points, this.norm.points);
    this.debrisMesh = new THREE.InstancedMesh(G.box, M(0x7a746a, { r: 0.9 }), 300);
    this.debrisMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.debrisMesh.count = 0; this.debrisMesh.castShadow = true;
    this.group.add(this.debrisMesh);
    world.scene.add(this.group);
    world.updaters.add(dt => this.update(dt));
  }

  clear() {
    for (const p of this.projs) if (p.mesh) this.group.remove(p.mesh);
    for (const b of this.bolts) this.group.remove(b.line);
    for (const r of this.rings) this.group.remove(r.mesh);
    this.projs = []; this.bolts = []; this.rings = []; this.debris = [];
    this.add.life.fill(0); this.norm.life.fill(0);
  }

  update(dt: number) {
    const h = this.world.renderer.domElement.height;
    const sc = h / (2 * Math.tan((this.world.camera.fov * Math.PI) / 360));
    this.add.mat.uniforms.scale.value = sc; this.norm.mat.uniforms.scale.value = sc;
    this.add.update(dt); this.norm.update(dt);
    // projectiles
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const p = this.projs[i];
      p.t += dt;
      const k = Math.min(1, p.t / p.dur);
      const pos = p.from.clone().lerp(p.to, k);
      pos.y += Math.sin(k * Math.PI) * p.arc;
      if (p.mesh) {
        const prev = p.mesh.position.clone();
        p.mesh.position.copy(pos);
        if (pos.distanceToSquared(prev) > 1e-6) p.mesh.lookAt(pos.clone().add(pos.clone().sub(prev)));
      }
      if (p.trail && Math.random() < 0.9) this.norm.emit(pos, v3((Math.random() - 0.5) * 0.3, 0.3, (Math.random() - 0.5) * 0.3), p.trail, 0.35, 0.7, { grow: 2.5, drag: 0.6 });
      if (p.kind === 'rocket') this.add.emit(pos, v3(0, 0, 0), COL.fire, 0.35, 0.15);
      if (k >= 1) {
        if (p.mesh) this.group.remove(p.mesh);
        this.projs.splice(i, 1);
        p.onHit?.();
      }
    }
    // debris
    let n = 0;
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      if (d.life <= 0) { this.debris.splice(i, 1); continue; }
      d.v.y -= 18 * dt;
      d.p.addScaledVector(d.v, dt);
      if (d.p.y < d.s * 0.5) { d.p.y = d.s * 0.5; d.v.y *= -0.35; d.v.x *= 0.6; d.v.z *= 0.6; d.w.multiplyScalar(0.6); }
      d.r.addScaledVector(d.w, dt);
      const s = d.s * Math.min(1, d.life * 2);
      this.tmpE.set(d.r.x, d.r.y, d.r.z); this.tmpQ.setFromEuler(this.tmpE);
      this.tmpM.compose(d.p, this.tmpQ, v3(s, s, s));
      if (n < 300) this.debrisMesh.setMatrixAt(n++, this.tmpM);
    }
    this.debrisMesh.count = n;
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    // lightning
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i]; b.life -= dt;
      (b.line.material as THREE.LineBasicMaterial).opacity = Math.max(0, b.life / b.max);
      if (b.life <= 0) { this.group.remove(b.line); b.line.geometry.dispose(); this.bolts.splice(i, 1); }
    }
    // rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]; r.life -= dt;
      const f = 1 - Math.max(0, r.life / r.max);
      const mat = r.mesh.material as THREE.MeshBasicMaterial;
      if (r.persist) { const s = r.r1 * (1 + Math.sin(this.world.time * 4) * 0.02); r.mesh.scale.set(s, s, s); mat.opacity = 0.35 * Math.min(1, r.life * 2) * Math.min(1, f * 6); }
      else { const s = r.r0 + (r.r1 - r.r0) * (1 - Math.pow(1 - f, 2)); r.mesh.scale.set(s, s, s); mat.opacity = 0.8 * (1 - f); }
      if (r.life <= 0) { this.group.remove(r.mesh); mat.dispose(); this.rings.splice(i, 1); }
    }
  }

  // ------------------------------------------------------------ emitters
  burst(p: V, n: number, color: THREE.Color, o: { speed?: number; size?: number; life?: number; up?: number; grav?: number; additive?: boolean; grow?: number; spread?: number } = {}) {
    const pool = o.additive === false ? this.norm : this.add;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = (o.speed ?? 3) * (0.3 + Math.random() * 0.7);
      const sp = o.spread ?? 1;
      pool.emit(v3(p.x + (Math.random() - 0.5) * 0.2 * sp, p.y, p.z + (Math.random() - 0.5) * 0.2 * sp),
        v3(Math.cos(a) * s, (o.up ?? 1) * (0.5 + Math.random()) * s, Math.sin(a) * s), color, (o.size ?? 0.3) * (0.6 + Math.random() * 0.8), (o.life ?? 0.6) * (0.6 + Math.random() * 0.6), { grav: o.grav ?? 0, grow: o.grow ?? 0, drag: 0.3 });
    }
  }
  smoke(p: V, n: number, size = 1, dark = true) {
    for (let i = 0; i < n; i++) this.norm.emit(v3(p.x + (Math.random() - 0.5) * size, p.y + Math.random() * 0.3, p.z + (Math.random() - 0.5) * size), v3((Math.random() - 0.5) * 0.6, 0.8 + Math.random() * 1.2, (Math.random() - 0.5) * 0.6), dark ? COL.smoke : COL.smokeL, 0.6 * size + Math.random() * 0.5, 1.4 + Math.random(), { grow: 2.2, drag: 0.5, fade: 1.5 });
  }
  dust(p: V, size: number) {
    for (let i = 0; i < 10 + size * 6; i++) { const a = Math.random() * Math.PI * 2, s = 1 + Math.random() * 2 * size; this.norm.emit(v3(p.x, 0.2, p.z), v3(Math.cos(a) * s, 0.4 + Math.random(), Math.sin(a) * s), COL.dust, 0.6 + Math.random() * size * 0.4, 0.9 + Math.random() * 0.6, { grow: 2.5, drag: 0.15, fade: 1.3 }); }
  }
  explosion(x: number, z: number, r: number, kind = 'fire', y = 0.3) {
    const p = v3(x, y, z);
    const col = kind === 'cryo' ? COL.ice : kind === 'ion' ? COL.cyan : kind === 'bastion' ? COL.green : kind === 'aura' ? COL.cyan : kind === 'breach' ? COL.fire : COL.fire;
    const col2 = kind === 'cryo' ? COL.white : kind === 'ion' ? COL.white : COL.fire2;
    if (kind === 'aura') { this.ring(x, z, r, COL.cyan, 0.4, r * 0.6); return; }
    if (kind === 'decree') {
      this.ring(x, z, r, COL.gold, 0.7, 0.3); this.ring(x, z, r * 0.6, COL.white, 0.4, 0.2);
      this.burst(p, 60, COL.gold, { speed: 5, size: 0.4, life: 0.9, up: 0.6 });
      this.dust(p, r * 0.5); this.debrisBurst(x, z, 1.2, 10); this.world.shake(0.35); return;
    }
    if (kind === 'repair') { this.ring(x, z, r, COL.green, 0.8, 0.4); for (let i = 0; i < 24; i++) this.add.emit(v3(x + (Math.random() - 0.5) * 2, 0.2, z + (Math.random() - 0.5) * 2), v3(0, 2 + Math.random() * 2, 0), COL.green, 0.3, 0.9); this.burst(v3(x, 0.6, z), 20, COL.orange, { speed: 3, size: 0.15, life: 0.5, grav: 8 }); return; }
    if (kind === 'fortress') { this.ring(x, z, r, COL.blue, 0.9, 0.3); this.ring(x, z, r * 0.5, COL.white, 0.5, 0.1); this.burst(p, 40, COL.blue, { speed: 3, size: 0.4, life: 0.8, up: 1.2 }); this.dust(p, 0.8); this.world.shake(0.25); return; }
    if (kind === 'quake') { this.ring(x, z, r, COL.dust, 0.5, 0.2); this.dust(p, r * 0.6); this.debrisBurst(x, z, 1, 8); this.burst(p, 20, COL.gold, { speed: 4, size: 0.2, life: 0.4, grav: 8 }); this.world.shake(0.2); return; }
    if (kind === 'bastion') { this.ring(x, z, r, COL.green, 0.8, 0.5); this.burst(p, 40, COL.green, { speed: 4, size: 0.35, life: 0.8 }); return; }
    this.burst(p, Math.min(80, 18 + r * 14), col, { speed: 2.5 + r * 2, size: 0.45 + r * 0.15, life: 0.45, up: 0.8 });
    this.burst(p, Math.min(40, 8 + r * 6), col2, { speed: 1.5 + r, size: 0.7 + r * 0.25, life: 0.3, up: 0.6 });
    this.burst(p, 10 + r * 4, COL.spark, { speed: 5 + r * 2, size: 0.12, life: 0.7, grav: 9, up: 1.5 });
    if (kind !== 'cryo' && kind !== 'ion') this.smoke(p, 4 + Math.floor(r * 3), 0.6 + r * 0.3);
    this.ring(x, z, r, col, 0.45, 0.2);
    if (r >= 1.5) this.world.shake(0.08 * r);
  }
  ring(x: number, z: number, r: number, color: THREE.Color, dur: number, r0 = 0.1, persist = false) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(persist ? RING_FILLED : RING_THIN, mat);
    mesh.rotation.x = -Math.PI / 2; mesh.position.set(x, 0.08, z);
    mesh.renderOrder = 3;
    this.group.add(mesh);
    this.rings.push({ mesh, life: dur, max: dur, r0, r1: r, persist, color });
  }
  debrisBurst(x: number, z: number, size: number, n = 10) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 4;
      this.debris.push({ p: v3(x + (Math.random() - 0.5) * size, 0.6 + Math.random() * size * 0.5, z + (Math.random() - 0.5) * size), v: v3(Math.cos(a) * s, 4 + Math.random() * 6, Math.sin(a) * s), r: v3(Math.random() * 3, Math.random() * 3, 0), w: v3((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12), life: 2.2 + Math.random(), s: 0.12 + Math.random() * 0.22 * Math.min(2, size) });
    }
  }
  lightning(a: V, b: V, color = COL.cyan, life = 0.14) {
    const pts: THREE.Vector3[] = [];
    const segs = 8;
    for (let i = 0; i <= segs; i++) {
      const p = a.clone().lerp(b, i / segs);
      if (i > 0 && i < segs) p.add(v3((Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5));
      pts.push(p);
      if (i % 2 === 0) this.add.emit(p, v3(0, 0, 0), color, 0.5, life * 1.5);
    }
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending }));
    this.group.add(line);
    this.bolts.push({ line, life, max: life });
  }
  hitSparks(p: V, color = COL.spark, n = 6) { this.burst(p, n, color, { speed: 3, size: 0.14, life: 0.35, grav: 6 }); }

  /** Fire a projectile between two world points. `onHit` runs on arrival. */
  shoot(kind: string, from: V, to: V, onHit?: () => void) {
    const d = from.distanceTo(to);
    let mesh: THREE.Object3D | null = null, dur = d / 26, arc = 0, trail: THREE.Color | undefined;
    const mk = (g: THREE.BufferGeometry, m: THREE.Material, s: [number, number, number], rot?: [number, number, number]) => {
      const o = new THREE.Group(); const me = new THREE.Mesh(g, m); me.scale.set(...s); if (rot) me.rotation.set(...rot); o.add(me); o.position.copy(from); this.group.add(o); return o;
    };
    switch (kind) {
      case 'cannon': mesh = mk(G.sphLo, PAL.black, [0.28, 0.28, 0.28]); dur = d / 22; this.muzzle(from, COL.fire2); break;
      case 'bullet': case 'gunner': case 'voltRanger': case 'lancerPrime': case 'sniperDrone': case 'coreCannon':
        mesh = mk(G.capsule, kind === 'voltRanger' ? GLOW.cyan : kind === 'lancerPrime' ? GLOW.orange : GLOW.gold, [0.06, 0.18, 0.06], [Math.PI / 2, 0, 0]); dur = d / 34; this.muzzle(from, COL.spark, 3); break;
      case 'mortar': mesh = mk(G.sph, PAL.black, [0.4, 0.4, 0.4]); dur = 0.9 + d * 0.04; arc = 3 + d * 0.35; trail = COL.smokeL; this.muzzle(from, COL.fire, 10); break;
      case 'flak': mesh = mk(G.cone, GLOW.red, [0.12, 0.4, 0.12], [Math.PI / 2, 0, 0]); dur = d / 18; trail = COL.smokeL; break;
      case 'rocket': mesh = mk(G.cone, GLOW.red, [0.18, 0.55, 0.18], [Math.PI / 2, 0, 0]); dur = d / 15; arc = 1.5; trail = COL.smokeL; break;
      case 'scatter': mesh = mk(G.sph, GLOW.orange, [0.3, 0.3, 0.3]); dur = d / 20; arc = 0.6; trail = COL.smoke; this.muzzle(from, COL.fire, 8); break;
      case 'thorn': mesh = mk(G.cone, PAL.steel, [0.12, 0.5, 0.12], [Math.PI / 2, 0, 0]); dur = d / 24; break;
      case 'airship': mesh = mk(G.sph, PAL.black, [0.3, 0.3, 0.3]); dur = 0.45; break;
      case 'arcMage': case 'zap': case 'spark': case 'teslaColossus': case 'sparkDrone':
        this.lightning(from, to, kind === 'arcMage' ? COL.purple : kind === 'spark' ? COL.gold : COL.cyan); onHit?.(); return;
      case 'hoverWraith': case 'wraithling': mesh = mk(G.sph, GLOW.purple, [0.22, 0.22, 0.22]); dur = d / 20; break;
      case 'empressVela': case 'mirror': {
        // a straight beam: the queen's scepter or a reflected shot from her mirror shards
        const col = kind === 'mirror' ? COL.white : COL.royal;
        const n = Math.ceil(d * 4);
        for (let i = 0; i <= n; i++) this.add.emit(from.clone().lerp(to, i / n), v3(0, 0.15, 0), col, kind === 'mirror' ? 0.2 : 0.32, 0.22);
        this.burst(to, 6, col, { speed: 2, size: 0.25, life: 0.3 }); this.muzzle(from, col, 3);
        onHit?.(); return;
      }
      case 'forgeWarden': {
        const dir = to.clone().sub(from);
        for (let i = 0; i < 10; i++) this.add.emit(from.clone(), dir.clone().multiplyScalar(2 + Math.random()).add(v3((Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6)), Math.random() < 0.6 ? COL.cyan : COL.white, 0.25, 0.3, { grow: 0.5, drag: 0.3 });
        setTimeout(() => { this.hitSparks(to, COL.orange, 8); onHit?.(); }, 200); return;
      }
      case 'tidebreaker': mesh = mk(G.sph, GLOW.cyan, [0.3, 0.3, 0.3]); dur = d / 18; arc = 0.4; trail = COL.foam; break;
      case 'sentinelPrime': mesh = mk(G.sphLo, PAL.dark, [0.3, 0.3, 0.3]); dur = d / 22; trail = COL.smokeL; this.muzzle(from, COL.fire2, 8); break;
      case 'fieldTurret': mesh = mk(G.capsule, GLOW.orange, [0.07, 0.2, 0.07], [Math.PI / 2, 0, 0]); dur = d / 30; this.muzzle(from, COL.spark, 4); break;
      case 'aegisCore': mesh = mk(G.sph, GLOW.green, [0.22, 0.22, 0.22]); dur = d / 20; break;
      case 'infernoDrake': {
        const dir = to.clone().sub(from);
        for (let i = 0; i < 18; i++) { const k = Math.random(); this.add.emit(from.clone().addScaledVector(dir, k * 0.2), dir.clone().multiplyScalar(2.2 + Math.random()).add(v3((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5))), Math.random() < 0.5 ? COL.fire : COL.fire2, 0.5 + Math.random() * 0.4, 0.4, { grow: 1.5, drag: 0.4 }); }
        setTimeout(() => onHit?.(), 250); return;
      }
      default: // melee hit
        onHit?.(); this.hitSparks(to, kind === 'cryoWalker' ? COL.ice : kind === 'juggernaut' ? COL.purple : kind === 'ironSovereign' ? COL.gold : COL.spark, kind === 'juggernaut' || kind === 'titanBrawler' || kind === 'ironSovereign' ? 14 : 6);
        if (kind === 'ironSovereign' || kind === 'titanBrawler' || kind === 'juggernaut') { this.dust(to.clone().setY(0), 0.25); this.world.shake(0.05); }
        return;
    }
    this.projs.push({ mesh, from: from.clone(), to: to.clone(), t: 0, dur: Math.max(0.06, dur), arc, trail, onHit, kind });
  }
  /** Tidebreaker's Tidal Cannon: a wall of water racing along a line, throwing spray as it goes. */
  wave(a: V, b: V) {
    const d = a.distanceTo(b), n = Math.ceil(d * 2);
    const side = v3(b.z - a.z, 0, a.x - b.x).normalize();
    for (let i = 0; i <= n; i++) {
      setTimeout(() => {
        const p = a.clone().lerp(b, i / n);
        for (let k = 0; k < 10; k++) {
          const o = (Math.random() - 0.5) * 2.2;
          this.norm.emit(p.clone().addScaledVector(side, o).setY(0.2), v3((Math.random() - 0.5) * 1.5, 3 + Math.random() * 3, (Math.random() - 0.5) * 1.5), Math.random() < 0.5 ? COL.water : COL.foam, 0.5 + Math.random() * 0.4, 0.8, { grav: 9, grow: 0.8, drag: 0.5 });
        }
        this.add.emit(p.clone().setY(0.6), v3(0, 0.5, 0), COL.cyan, 1.4, 0.35);
        if (i % 3 === 0) this.ring(p.x, p.z, 1.4, COL.foam, 0.5, 0.3);
      }, i * 28);
    }
    this.world.shake(0.3);
  }
  muzzle(p: V, color: THREE.Color, n = 6) { this.burst(p, n, color, { speed: 2, size: 0.3, life: 0.15, up: 0.3 }); }
  lance(a: V, b: V, color = COL.gold) {
    const d = a.distanceTo(b); const n = Math.ceil(d * 3);
    for (let i = 0; i < n; i++) { const p = a.clone().lerp(b, i / n); this.add.emit(p, v3(0, 0.2, 0), color, 0.45, 0.5); }
    this.lightning(a, b, color, 0.25);
  }
  fireAt(x: number, z: number, r: number) {
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r;
    this.add.emit(v3(x + Math.cos(a) * d, 0.2, z + Math.sin(a) * d), v3(0, 1.5 + Math.random() * 1.5, 0), Math.random() < 0.5 ? COL.fire : COL.fire2, 0.5 + Math.random() * 0.5, 0.6, { grow: 0.6, drag: 0.6 });
  }
  spellFx(id: string, x: number, z: number, r: number, dur: number) {
    const color = id === 'nanite' ? COL.green : id === 'overclock' ? COL.pink : id === 'cryoPulse' ? COL.ice : id === 'overdrive' ? C(0xffb13f) : id === 'firestorm' ? COL.fire : COL.cyan;
    if (id === 'ionStrike') {
      for (let i = 0; i < 3; i++) setTimeout(() => this.lightning(v3(x + (Math.random() - 0.5), 18, z + (Math.random() - 0.5)), v3(x, 0.2, z), COL.cyan, 0.25), i * 90);
      return;
    }
    this.ring(x, z, r, color, Math.max(0.6, dur), r, true);
    this.ring(x, z, r, color, 0.6, 0.2);
    this.burst(v3(x, 0.3, z), 30, color, { speed: r * 1.5, size: 0.35, life: 0.8, up: 0.4 });
  }
}

const RING_THIN = (() => { const g = new THREE.RingGeometry(0.88, 1, 48); g.userData.shared = true; return g; })();
const RING_FILLED = (() => {
  const g = new THREE.RingGeometry(0, 1, 48, 4);
  g.userData.shared = true;
  return g;
})();
export { COL };
