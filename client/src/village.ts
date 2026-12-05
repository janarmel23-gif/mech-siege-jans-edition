// ============================================================================
// Village mode: shows the player's outpost in 3D and handles building
// selection, moving, placing, collecting and guardian placement.
// ============================================================================
import * as THREE from 'three';
import { World, tw, HALF } from './engine/world.ts';
import type { InputHandler, Tile } from './engine/world.ts';
import { FX, COL } from './engine/fx.ts';
import { buildingModel, unitModel, scaffold, wallMats, G, M, P, PAL, GLOW, robotMini, builderBot } from './engine/models.ts';
import type { Rig } from './engine/models.ts';
import { audio } from './engine/audio.ts';
import { store } from './net.ts';
import { AURAS } from '../../shared/shop.ts';
import { BUILDINGS, MAP, EDGE, FROSTFALL, frostfallUnlocked, isDecember, guardianSlots, GUARDIANS, prodCap, UNITS, RES } from '../../shared/data.ts';
import { areaFree, buildingAt, collectable, jobFor, bLevel, coreLevel } from '../../shared/economy.ts';
import type { Bld } from '../../shared/economy.ts';
import { h, fmtTime, toast, resIcon, flyIcons } from './ui/dom.ts';

interface Obj { g: THREE.Group; rig: Rig; level: number; type: string; building: boolean; scaf?: THREE.Group; bot?: THREE.Group; t0: number; popT?: number }
/** A Builder Bot walking from its Builder Bay to a job site, working there, and walking home again. */
interface Walker { g: THREE.Group; rig: Rig; state: 'go' | 'work' | 'back'; target: THREE.Vector3; home: THREE.Vector3; site: THREE.Vector3; t: number; lastHit: number }
/** Robots idling around the base pick a spot, walk to it, then pause. */
interface Wander { cx: number; cz: number; rx: number; rz: number; tgt: THREE.Vector3; pause: number; speed: number; fly: number; ring?: boolean }
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
/**
 * A free spot in an Army Camp, between the campfire and the sandbags, away from the crates and the
 * radio (angles in degrees, matching the camp model), so troops never walk through the props.
 */
const CAMP_AVOID: [number, number][] = [[112, 168], [-52, -14]];
function campSpot(cx: number, cz: number, y: number, out = new THREE.Vector3()) {
  for (let k = 0; k < 12; k++) {
    const deg = rnd(-180, 180);
    if (CAMP_AVOID.some(([a, b]) => deg > a && deg < b)) continue;
    const a = deg * Math.PI / 180, r = rnd(0.85, 1.38);
    return out.set(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r);
  }
  return out.set(cx, y, cz + 1.1);
}

export function buildWallMeshes(walls: { x: number; y: number; l: number }[]): THREE.Group {
  const grp = new THREE.Group();
  const set = new Map<string, number>();
  for (const w of walls) set.set(`${w.x},${w.y}`, w.l);
  const byTier = new Map<number, { posts: THREE.Matrix4[]; caps: THREE.Matrix4[]; cx: THREE.Matrix4[]; cz: THREE.Matrix4[] }>();
  for (const w of walls) {
    const { t } = wallMats(w.l);
    let e = byTier.get(t); if (!e) { e = { posts: [], caps: [], cx: [], cz: [] }; byTier.set(t, e); }
    const x = tw(w.x + 0.5), z = tw(w.y + 0.5);
    e.posts.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0.5, z), new THREE.Quaternion(), new THREE.Vector3(0.62, 1, 0.62)));
    e.caps.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 1.04, z), new THREE.Quaternion(), new THREE.Vector3(0.5, 0.1, 0.5)));
    if (set.has(`${w.x + 1},${w.y}`)) e.cx.push(new THREE.Matrix4().compose(new THREE.Vector3(x + 0.5, 0.42, z), new THREE.Quaternion(), new THREE.Vector3(0.5, 0.8, 0.42)));
    if (set.has(`${w.x},${w.y + 1}`)) e.cz.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0.42, z + 0.5), new THREE.Quaternion(), new THREE.Vector3(0.42, 0.8, 0.5)));
  }
  for (const [t, e] of byTier) {
    const lvl = [1, 6, 10, 14, 19][t];
    const { body, cap } = wallMats(lvl);
    const mk = (g: THREE.BufferGeometry, m: THREE.Material, list: THREE.Matrix4[]) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(g, m, list.length);
      list.forEach((mm, i) => im.setMatrixAt(i, mm));
      im.castShadow = true; im.receiveShadow = true;
      grp.add(im);
    };
    mk(G.rbox, body, e.posts); mk(G.box, cap, e.caps); mk(G.box, body, e.cx); mk(G.box, body, e.cz);
  }
  return grp;
}

/** Timing of the last attack, so arms can wind up, strike and recover instead of flapping. */
export interface AtkInfo { since: number; period: number }
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export function animateRig(rig: Rig, t: number, dt: number, moving = false, attacking = false, speed = 1, atk?: AtkInfo) {
  if (rig.spin) for (const s of rig.spin) if (s.speed) s.o.rotation[s.axis] += s.speed * dt * speed;
  if (rig.pulse) for (const p of rig.pulse) { const k = 1 + Math.sin(t * 3 + p.id) * 0.08; p.scale.setScalar(k * (p.userData.s0 ?? (p.userData.s0 = p.scale.x))); }
  if (rig.bob) for (const b of rig.bob) { b.userData.y0 ??= b.position.y; b.position.y = b.userData.y0 + Math.sin(t * 2 + b.id) * 0.12; }
  const ph = t * (moving ? 9 : 2) * speed;
  if (rig.legL && rig.legR) { const a = moving ? Math.sin(ph) * 0.6 : 0; rig.legL.rotation.x = a; rig.legR.rotation.x = -a; }
  if (rig.legs) rig.legs.forEach((l, i) => l.rotation.x = moving ? Math.sin(ph + (i % 2) * Math.PI) * 0.6 : 0);
  // knees bend while the leg swings forward, then straighten to take the weight
  if (rig.knees) rig.knees.forEach((k, i) => { const p = ph + (rig.legs ? (i % 2) * Math.PI : i * Math.PI); k.rotation.x = moving ? Math.max(0, Math.cos(p)) * 0.85 : 0; });
  if (rig.body) { rig.body.userData.y0 ??= rig.body.position.y; rig.body.position.y = rig.body.userData.y0 + (moving ? Math.abs(Math.sin(ph)) * 0.06 : Math.sin(t * 2) * 0.015) + (rig.flyH ? Math.sin(t * 2.2) * 0.12 : 0); }
  if (rig.armL && !attacking) rig.armL.rotation.x = moving ? -Math.sin(ph) * 0.5 : Math.sin(t * 1.5) * 0.05;
  if (rig.armR && rig.armR.userData.rx0 === undefined) rig.armR.userData.rx0 = rig.armR.rotation.x;
  let lean = 0;
  if (rig.armR) {
    let a = moving ? Math.sin(ph) * 0.4 : 0;
    if (attacking && atk) {
      const s = atk.since, per = Math.max(0.35, atk.period);
      if (rig.melee) {
        // wind up overhead before the blow, strike through, then recover
        if (s < 0.1) { a = -2.0 + 2.5 * (s / 0.1); lean = 0.16; }
        else if (s < 0.35) { a = 0.5 * (1 - (s - 0.1) / 0.25); lean = 0.16 * (1 - (s - 0.1) / 0.25); }
        else { const w = clamp01((s - (per - 0.45)) / 0.45); a = -2.0 * w * w; lean = -0.07 * w; }
      } else {
        // a sharp recoil on each shot
        const kick = s < 0.14 ? 1 - s / 0.14 : 0;
        a = -kick * 0.32; lean = -kick * 0.07;
      }
    } else if (attacking) a = -Math.abs(Math.sin(t * 12)) * 0.9;
    rig.armR.rotation.x = rig.armR.userData.rx0 + a;
  }
  if (rig.body && rig.legL) rig.body.rotation.x = rig.body.rotation.x + (lean - rig.body.rotation.x) * Math.min(1, dt * 18);
  if (rig.barrels && atk && attacking) for (const br of rig.barrels) { br.userData.z0 ??= br.position.z; br.position.z = br.userData.z0 - (atk.since < 0.15 ? (1 - atk.since / 0.15) * 0.12 : 0); }
  if (rig.cape) rig.cape.rotation.x = rig.cape.rotation.x + ((moving ? 0.32 + Math.sin(ph * 2) * 0.05 : 0.06 + Math.sin(t * 1.4) * 0.05) - rig.cape.rotation.x) * Math.min(1, dt * 6);
  if (rig.head && !attacking && !moving && rig.legL) rig.head.rotation.y = Math.sin(t * 0.6) * 0.35 * Math.max(0, Math.sin(t * 0.23));
  if (rig.wings) rig.wings.forEach((w, i) => w.rotation.z = Math.sin(t * 6) * 0.5 * (i ? -1 : 1));
  if (rig.tool && rig.spin) for (const s of rig.spin) if (s.o === rig.tool) s.o.rotation.x += (attacking ? 30 : 0) * dt;
}

const FF_POS: [number, number][] = [[-31, -8], [-30, 9], [-20, 30], [-4, 31], [12, 31], [29, 22], [31, 4], [30, -14], [20, -30], [3, -31], [-14, -30], [-27, -24]];

export class Village implements InputHandler {
  world: World; fx: FX;
  objs = new Map<number, Obj>();
  wallGroup: THREE.Group | null = null;
  wallKey = '';
  extras = new THREE.Group();
  heroes = new THREE.Group();
  guardians = new THREE.Group();
  troops = new THREE.Group();
  ffGroup = new THREE.Group();
  labels = new Map<string, HTMLElement>();
  selected: number | null = null;
  selRing: THREE.Mesh;
  placing: { type: string; x: number; y: number; g: THREE.Group; foot: THREE.Mesh; drag: boolean } | null = null;
  moving: { uid: number; x: number; y: number; ox: number; oy: number; foot: THREE.Mesh } | null = null;
  guardMode: { list: { t: string; x: number; y: number }[]; type: string; group: THREE.Group; drag: number } | null = null;
  active = false;
  heroKey = ''; troopKey = ''; guardKey = ''; ffKey = ''; auraKey = ''; patrolKey = '';
  walkers = new Map<number, Walker>();
  walkerGroup = new THREE.Group();
  patrol = new THREE.Group();
  booted = false;
  auraG: THREE.Group | null = null;
  onSelect: (uid: number | null) => void = () => {};
  onPlaceChange: () => void = () => {};
  onGuardChange: () => void = () => {};
  private upd = (dt: number, t: number) => this.update(dt, t);
  private unsub: (() => void) | null = null;

  constructor(world: World, fx: FX) {
    this.world = world; this.fx = fx;
    this.selRing = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 4, 1, Math.PI / 4), new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.9, depthWrite: false }));
    this.selRing.rotation.x = -Math.PI / 2;
    this.selRing.visible = false;
  }

  enter() {
    this.active = true;
    this.world.clearRoot(); this.fx.clear();
    this.objs.clear(); this.wallGroup = null; this.wallKey = ''; this.heroKey = ''; this.troopKey = ''; this.guardKey = ''; this.ffKey = ''; this.auraKey = ''; if (this.auraG) { this.world.root.remove(this.auraG); this.auraG = null; }
    this.extras = new THREE.Group(); this.heroes = new THREE.Group(); this.guardians = new THREE.Group(); this.troops = new THREE.Group(); this.ffGroup = new THREE.Group();
    this.walkerGroup = new THREE.Group(); this.patrol = new THREE.Group(); this.walkers.clear(); this.patrolKey = ''; this.booted = false;
    this.world.root.add(this.extras, this.heroes, this.guardians, this.troops, this.ffGroup, this.selRing, this.walkerGroup, this.patrol);
    this.world.handler = this;
    this.world.limits = { min: 14, max: 78 };
    this.world.updaters.add(this.upd);
    this.world.setZone(null);
    this.sync();
    const core = store.state.b.find(b => b.t === 'core');
    if (core) this.world.focus(tw(core.x + 2), tw(core.y + 2) + 2, 46);
    this.unsub = store.on(() => { if (this.active) this.sync(); });
  }
  exit() {
    this.active = false;
    this.cancelPlace(); this.endGuardians(false); this.select(null);
    this.world.updaters.delete(this.upd);
    this.unsub?.();
    for (const l of this.labels.values()) l.remove();
    this.labels.clear();
    this.world.grid.visible = false;
  }

  // ------------------------------------------------------------ sync from state
  sync() {
    const s = store.state;
    const now = store.now();
    const seen = new Set<number>();
    for (const b of s.b) {
      if (b.t === 'wall') continue;
      seen.add(b.u);
      const job = jobFor(s, 'b', b.u);
      const building = b.l === 0 || !!job;
      let o = this.objs.get(b.u);
      const lvl = Math.max(1, b.l);
      let pop = false;
      if (o && (o.level !== b.l || o.building !== building)) {
        if (o.level !== b.l && b.l > 0 && o.level >= 0 && this.active && o.t0 < performance.now() - 500) { this.celebrate(b); pop = true; }
        if (o.building && !building) pop = true;
        this.world.root.remove(o.g); o = undefined;
      } else if (!o && this.booted) pop = true;
      if (!o) {
        const { g, rig } = b.l === 0 ? { g: new THREE.Group(), rig: { height: 1.5 } as Rig } : buildingModel(b.t, lvl);
        const d = BUILDINGS[b.t];
        if (b.l === 0) P(g, G.rbox, PAL.concrete, [0, 0.08, 0], [d.size - 0.2, 0.16, d.size - 0.2]);
        o = { g, rig, level: b.l, type: b.t, building, t0: performance.now() };
        if (building) { o.scaf = scaffold(d.size); g.add(o.scaf); }
        if (pop) o.popT = performance.now();
        g.userData.uid = b.u;
        this.world.root.add(g);
        this.objs.set(b.u, o);
      }
      const d = BUILDINGS[b.t];
      if (!(this.moving && this.moving.uid === b.u)) o.g.position.set(tw(b.x + d.size / 2), 0, tw(b.y + d.size / 2));
    }
    for (const [u, o] of this.objs) if (!seen.has(u)) { this.world.root.remove(o.g); this.objs.delete(u); if (this.selected === u) this.select(null); }
    // walls
    const walls = s.b.filter(b => b.t === 'wall');
    const key = walls.map(w => `${w.x},${w.y},${w.l}`).join('|');
    if (key !== this.wallKey) {
      this.wallKey = key;
      if (this.wallGroup) this.world.root.remove(this.wallGroup);
      this.wallGroup = buildWallMeshes(walls);
      this.world.root.add(this.wallGroup);
    }
    this.syncHeroes(); this.syncTroops(); this.syncGuardians(); this.syncFrostfall(now); this.syncCosmetics(); this.syncWalkers(); this.syncPatrol();
    if (this.selected !== null) this.placeSelRing();
    this.booted = true;
  }

  /** One Builder Bot per builder job: it walks from the nearest Builder Bay to the site, works, then walks home. */
  syncWalkers() {
    const s = store.state;
    const huts = s.b.filter(b => b.t === 'builderHut' && b.l >= 1).map(b => new THREE.Vector3(tw(b.x + 1), 0, tw(b.y + 2.3)));
    const live = new Set<number>();
    for (const j of s.jobs) {
      if (j.k !== 'b') continue;
      const b = s.b.find(x => x.u === Number(j.tgt)); if (!b) continue;
      live.add(j.id);
      if (this.walkers.has(j.id)) continue;
      const d = BUILDINGS[b.t];
      const site = new THREE.Vector3(tw(b.x + d.size / 2) + d.size / 2 + 0.25, 0, tw(b.y + d.size / 2) + d.size / 2 - 0.4);
      let home = huts[0] ?? site.clone();
      for (const hpos of huts) if (hpos.distanceToSquared(site) < home.distanceToSquared(site)) home = hpos;
      const { g, rig } = builderBot();
      const walk = this.booted && home.distanceTo(site) > 1;
      g.position.copy(walk ? home : site);
      this.walkerGroup.add(g);
      this.walkers.set(j.id, { g, rig, state: walk ? 'go' : 'work', target: site, home: home.clone(), site, t: Math.random(), lastHit: 0 });
    }
    for (const [id, w] of this.walkers) if (!live.has(id) && w.state !== 'back') { w.state = 'back'; w.target = w.home; }
  }
  /** Drones from the Drone Bay patrol in slow loops over the base. */
  syncPatrol() {
    const bay = bLevel(store.state, 'droneBay');
    const key = String(Math.min(3, bay > 0 ? 1 + Math.floor(bay / 3) : 0));
    if (key === this.patrolKey) return;
    this.patrolKey = key;
    this.patrol.clear();
    for (let i = 0; i < Number(key); i++) {
      const { g } = unitModel(i % 2 ? 'medBot' : 'sparkDrone', 0);
      g.userData.orbit = { r: 9 + i * 4, speed: (i % 2 ? -1 : 1) * (0.12 + i * 0.03), ph: i * 2.1, hgt: 5 + i * 0.8 };
      g.scale.setScalar(1.2);
      this.patrol.add(g);
    }
  }
  updateLife(dt: number, t: number) {
    // builders
    for (const [id, w] of this.walkers) {
      if (w.state === 'go' || w.state === 'back') {
        const d = w.target.clone().sub(w.g.position); d.y = 0;
        const len = d.length(), step = 2.4 * dt;
        if (len <= step) {
          w.g.position.copy(w.target);
          if (w.state === 'back') { this.walkerGroup.remove(w.g); this.walkers.delete(id); continue; }
          w.state = 'work';
          this.fx.dust(w.g.position.clone(), 0.15);
        } else {
          w.g.position.addScaledVector(d, step / len);
          w.g.rotation.y = Math.atan2(d.x, d.z);
        }
        animateRig(w.rig, t + id, dt, true, false, 1.3);
      } else {
        // face the building and hammer away, throwing sparks on each blow
        w.g.rotation.y = Math.atan2(-1, -0.6);
        w.t += dt;
        const per = 0.55, since = w.t % per;
        if (since < w.lastHit) this.fx.hitSparks(w.g.position.clone().add(new THREE.Vector3(-0.35, 0.35, -0.2)), COL.spark, 4);
        w.lastHit = since;
        animateRig(w.rig, t + id, dt, false, true, 1, { since, period: per });
      }
    }
    // troops and robots idle about
    const wander = (g: THREE.Object3D, i: number) => {
      const w = g.userData.wander as Wander | undefined;
      const rig = g.userData.rig as Rig;
      if (!w) { animateRig(rig, t + i, dt); return; }
      if (w.pause > 0) { w.pause -= dt; animateRig(rig, t + i * 0.7, dt); return; }
      const d = w.tgt.clone().sub(g.position); d.y = 0;
      const len = d.length(), step = w.speed * dt;
      if (len <= step) {
        w.pause = rnd(1, 4.5);
        if (w.ring) campSpot(w.cx, w.cz, w.fly, w.tgt);
        else w.tgt.set(w.cx + rnd(-w.rx, w.rx), w.fly, w.cz + rnd(-w.rz, w.rz));
      } else {
        g.position.addScaledVector(d, step / len);
        const a = Math.atan2(d.x, d.z);
        let da = a - g.rotation.y; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
        g.rotation.y += da * Math.min(1, dt * 8);
      }
      animateRig(rig, t + i * 0.7, dt, len > step);
    };
    this.troops.children.forEach(wander);
    this.heroes.children.forEach(wander);
    // patrol drones
    for (const g of this.patrol.children) {
      const o = g.userData.orbit; const a = t * o.speed + o.ph;
      g.position.set(Math.cos(a) * o.r, o.hgt + Math.sin(t * 1.3 + o.ph) * 0.4, Math.sin(a) * o.r);
      g.rotation.y = -a + (o.speed > 0 ? Math.PI : 0);
      animateRig(g.userData.rig, t, dt);
    }
  }

  celebrate(b: Bld) {
    const d = BUILDINGS[b.t];
    const x = tw(b.x + d.size / 2), z = tw(b.y + d.size / 2);
    this.fx.burst(new THREE.Vector3(x, 1, z), 40, COL.gold, { speed: 4, size: 0.3, life: 1, up: 1.4, grav: 4 });
    this.fx.ring(x, z, d.size * 0.8, COL.gold, 0.7);
    audio.play('upgrade');
  }

  syncHeroes() {
    const s = store.state;
    const hangar = s.b.find(b => b.t === 'mechHangar' && b.l >= 1);
    const key = hangar ? `${hangar.x},${hangar.y}|` + Object.entries(s.heroes).map(([k, v]) => `${k}:${v.skin ?? ''}`).join(',') : '';
    if (key === this.heroKey) return;
    this.heroKey = key;
    this.heroes.clear();
    if (!hangar) return;
    const ids = Object.keys(s.heroes);
    const cx = tw(hangar.x + 2), cz = tw(hangar.y + 3.6);
    ids.forEach((id, i) => {
      const { g } = unitModel(id, 0, s.heroes[id].skin);
      const col = i % 4, row = Math.floor(i / 4);
      const fly = g.userData.rig.flyH ? 0.6 : 0;
      g.position.set(tw(hangar.x + 0.6 + col * 0.95), fly, tw(hangar.y + 2.8 + row * 0.9));
      g.scale.setScalar(0.8);
      g.userData.hero = id;
      g.userData.wander = { cx, cz, rx: 1.7, rz: 1.1, tgt: g.position.clone(), pause: rnd(0, 3), speed: 0.9, fly } as Wander;
      this.heroes.add(g);
    });
  }
  syncTroops() {
    const s = store.state;
    const camps = s.b.filter(b => b.t === 'armyCamp' && b.l >= 1);
    const list: string[] = [];
    for (const k in s.army.troops) for (let i = 0; i < Math.min(4, Math.ceil(s.army.troops[k] / 6)); i++) list.push(k);
    const key = camps.map(c => `${c.x},${c.y}`).join('|') + list.join(',');
    if (key === this.troopKey) return;
    this.troopKey = key;
    this.troops.clear();
    if (!camps.length) return;
    list.slice(0, 18).forEach((id, i) => {
      const c = camps[i % camps.length];
      const { g } = unitModel(id, 0);
      const fly = g.userData.rig.flyH ? Math.min(1.5, g.userData.rig.flyH) : 0;
      campSpot(tw(c.x + 2), tw(c.y + 2), fly, g.position);
      g.rotation.y = rnd(0, Math.PI * 2);
      g.scale.setScalar(UNITS[id]?.scale ? Math.min(1, UNITS[id].scale + 0.25) : 0.7);
      g.userData.wander = { cx: tw(c.x + 2), cz: tw(c.y + 2), rx: 1.3, rz: 1.3, tgt: g.position.clone(), pause: rnd(0, 4), speed: 0.7 + (UNITS[id]?.speed ?? 1) * 0.25, fly, ring: true } as Wander;
      this.troops.add(g);
    });
  }
  syncGuardians() {
    const s = store.state;
    const list = this.guardMode ? this.guardMode.list : s.guardians;
    const lvl = bLevel(s, 'sentinelBay');
    const key = lvl + '|' + list.map(g => `${g.t}${g.x},${g.y}`).join('|') + (this.guardMode ? 'm' : '');
    if (key === this.guardKey) return;
    this.guardKey = key;
    const tgt = this.guardMode ? this.guardMode.group : this.guardians;
    this.guardians.clear(); if (this.guardMode) this.guardMode.group.clear();
    if (lvl < 1) return;
    for (const gd of list) {
      if (!this.guardMode && buildingAt(s, gd.x, gd.y)) continue;
      const { g } = unitModel(gd.t, 1);
      g.position.set(tw(gd.x + 0.5), g.userData.rig.flyH ? 1.2 : 0, tw(gd.y + 0.5));
      g.rotation.y = Math.PI * 0.25;
      if (this.guardMode) { const ring = P(g, G.torus, GLOW.green, [0, 0.05, 0], [1, 1, 1], [Math.PI / 2, 0, 0], false); ring.userData.ring = true; }
      tgt.add(g);
    }
  }
  syncFrostfall(now: number) {
    const n = frostfallUnlocked(now);
    const claimed = store.state.frostfall;
    const key = `${n}|${claimed.join(',')}`;
    this.world.setSnow(isDecember(now) ? Math.min(0.75, 0.22 + n * 0.045) : 0);
    if (key === this.ffKey) return;
    this.ffKey = key;
    this.ffGroup.clear();
    this.world.pickables = this.world.pickables.filter(p => !p.userData.ff);
    for (let i = 0; i < n; i++) {
      const f = FROSTFALL[i];
      const [x, z] = FF_POS[i];
      const g = frostDecor(f.id);
      g.position.set(x, this.world.heightAt(x, z), z);
      g.userData.ff = f.id;
      this.ffGroup.add(g);
      this.world.pickables.push(g);
    }
  }

  /** Island scenery and the Command Core effect, both bought in the Shop. */
  syncCosmetics() {
    const s = store.state;
    if (this.world.sceneryId !== (s.scenery ?? 'tropical')) this.world.setScenery(s.scenery ?? 'tropical');
    const core = s.b.find(b => b.t === 'core');
    const key = `${s.aura}|${core?.x},${core?.y}`;
    if (key === this.auraKey) return;
    this.auraKey = key;
    if (this.auraG) { this.world.root.remove(this.auraG); this.auraG = null; }
    if (!s.aura || !core || !AURAS[s.aura]) return;
    const mat = new THREE.MeshBasicMaterial({ color: AURAS[s.aura].color, transparent: true, opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending });
    const g = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.7, 0.06, 8, 64), mat); ring.rotation.x = Math.PI / 2; ring.position.y = 0.12; g.add(ring);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.04, 8, 48), mat); ring2.rotation.x = Math.PI / 2; ring2.position.y = 0.9; g.add(ring2);
    for (let i = 0; i < 6; i++) {
      const sp = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), mat);
      const a = (i / 6) * Math.PI * 2; sp.position.set(Math.cos(a) * 2.45, 0.6 + (i % 2) * 0.5, Math.sin(a) * 2.45); g.add(sp);
    }
    g.position.set(tw(core.x + 2), 0, tw(core.y + 2));
    g.userData.ring2 = ring2;
    this.world.root.add(g);
    this.auraG = g;
  }

  // ------------------------------------------------------------ per frame
  update(dt: number, t: number) {
    if (this.auraG) { this.auraG.rotation.y += dt * 0.6; const r2 = this.auraG.userData.ring2 as THREE.Object3D; r2.position.y = 0.9 + Math.sin(t * 2) * 0.35; r2.scale.setScalar(1 + Math.sin(t * 3) * 0.04); }
    const s = store.state;
    if (!s) return;
    const now = store.now();
    for (const [u, o] of this.objs) {
      animateRig(o.rig, t, dt);
      if (o.rig.turret && !o.building) o.rig.turret.rotation.y = Math.sin(t * 0.3 + u) * 1.2;
      if (o.rig.smoke && Math.random() < dt * 2) for (const sp of o.rig.smoke) this.fx.smoke(o.g.position.clone().add(sp), 1, 0.35, false);
      // squash and stretch: a springy pop when built or upgraded, a squish when tapped
      const nowMs = performance.now();
      const pk = o.popT !== undefined ? (nowMs - o.popT) / 650 : 2;
      const sk = u === this.selected ? (nowMs - (o.g.userData.selT ?? 0)) / 380 : 2;
      if (pk < 1) {
        const base = 0.55 + 0.45 * Math.min(1, pk * 3.5), wob = Math.sin(pk * Math.PI * 3) * 0.14 * (1 - pk);
        o.g.scale.set(base - wob * 0.5, base + wob, base - wob * 0.5);
      } else if (sk < 1) {
        const wob = Math.sin(sk * Math.PI * 2) * 0.09 * (1 - sk);
        o.g.scale.set(1 + wob * 0.5, 1 - wob, 1 + wob * 0.5);
      } else if (o.g.scale.x !== 1 || o.g.scale.y !== 1) { o.g.scale.setScalar(1); o.popT = undefined; }
    }
    this.updateLife(dt, t);
    this.guardians.children.forEach((g, i) => animateRig(g.userData.rig, t + i, dt));
    if (this.guardMode) this.guardMode.group.children.forEach((g, i) => animateRig(g.userData.rig, t + i, dt));
    this.ffGroup.children.forEach((g, i) => { const r = g.userData.rig as Rig | undefined; if (r) animateRig(r, t + i, dt); });
    if (this.selRing.visible) (this.selRing.material as THREE.MeshBasicMaterial).opacity = 0.6 + Math.sin(t * 5) * 0.3;
    if (this.placing) { this.placing.g.position.y = 0.15 + Math.sin(t * 5) * 0.08; }
    this.updateLabels(now);
  }

  label(key: string, make: () => HTMLElement): HTMLElement {
    let l = this.labels.get(key);
    if (!l) { l = make(); document.getElementById('labels')!.appendChild(l); this.labels.set(key, l); }
    l.dataset.live = '1';
    return l;
  }
  updateLabels(now: number) {
    const s = store.state;
    for (const l of this.labels.values()) l.dataset.live = '';
    for (const j of s.jobs) {
      if (j.k !== 'b') continue;
      const b = s.b.find(x => x.u === Number(j.tgt)); if (!b) continue;
      const o = this.objs.get(b.u); if (!o) continue;
      const l = this.label('job' + j.id, () => h('div', { class: 'lbl timer' }, h('div', { class: 't' }), h('div', { class: 'bar' }, h('div'))));
      const rem = (j.end - now) / 1000;
      (l.firstChild as HTMLElement).textContent = fmtTime(rem);
      ((l.lastChild as HTMLElement).firstChild as HTMLElement).style.width = `${Math.min(100, (1 - (j.end - now) / Math.max(1, j.end - j.start)) * 100)}%`;
      this.place(l, o.g.position.x, (o.rig.height ?? 2) + 0.6, o.g.position.z);
    }
    if (!this.placing && !this.guardMode) {
      for (const b of s.b) {
        const d = BUILDINGS[b.t];
        if (!d.prod || b.l < 1 || jobFor(s, 'b', b.u)) continue;
        const amt = collectable(b, now);
        if (amt < Math.max(1, prodCap(b.t, b.l) * 0.04)) continue;
        const o = this.objs.get(b.u); if (!o) continue;
        const l = this.label('col' + b.u, () => {
          const e = h('div', { class: 'lbl bubble' }, resIcon(d.prod!.res));
          e.addEventListener('pointerdown', ev => { ev.stopPropagation(); this.collect(b.u); });
          return e;
        });
        this.place(l, o.g.position.x, (o.rig.height ?? 2) + 0.9, o.g.position.z);
      }
      for (const g of this.ffGroup.children) {
        if (store.state.frostfall.includes(g.userData.ff)) continue;
        const l = this.label('ff' + g.userData.ff, () => { const e = h('div', { class: 'lbl ffall' }, '❄️'); e.addEventListener('pointerdown', ev => { ev.stopPropagation(); this.claimFrost(g.userData.ff); }); return e; });
        this.place(l, g.position.x, g.position.y + 3.2, g.position.z);
      }
    }
    for (const [k, l] of this.labels) if (!l.dataset.live) { l.remove(); this.labels.delete(k); }
  }
  place(l: HTMLElement, x: number, y: number, z: number) {
    const p = this.world.project(x, y, z);
    l.style.display = p.vis ? '' : 'none';
    l.style.left = `${p.x}px`; l.style.top = `${p.y}px`;
  }

  collect(uid: number) {
    const b = store.state.b.find(x => x.u === uid); if (!b) return;
    const d = BUILDINGS[b.t];
    const amt = Math.floor(collectable(b, store.now()));
    if (store.act({ type: 'collect', u: uid })) {
      audio.play('coin');
      const o = this.objs.get(uid);
      if (o) {
        const col = d.prod!.res === 'gold' ? COL.gold : d.prod!.res === 'plasma' ? COL.pink : d.prod!.res === 'gems' ? COL.green : COL.purple;
        this.fx.burst(o.g.position.clone().setY(2), 20, col, { speed: 3, size: 0.3, life: 0.8, up: 1.5, grav: 6 });
        const p = this.world.project(o.g.position.x, 2.5, o.g.position.z);
        const l = h('div', { class: 'lbl loot', style: { left: `${p.x}px`, top: `${p.y}px`, color: RES[d.prod!.res].color } }, `+${amt.toLocaleString()}`);
        document.getElementById('labels')!.appendChild(l);
        setTimeout(() => l.remove(), 1300);
        o.popT = performance.now() - 250;
        const r = d.prod!.res;
        flyIcons(p, document.querySelector(`.resbar[data-res="${r}"]`), () => resIcon(r), Math.min(10, 4 + Math.floor(Math.log10(amt + 1))));
      }
    }
  }
  claimFrost(id: string) {
    if (store.act({ type: 'frostfall', id })) {
      audio.play('star');
      const g = this.ffGroup.children.find(c => c.userData.ff === id);
      if (g) { this.fx.burst(g.position.clone().setY(g.position.y + 2), 50, COL.ice, { speed: 4, size: 0.35, life: 1.2, up: 1.5, grav: 3 }); this.world.focus(g.position.x, g.position.z); }
    }
  }

  // ------------------------------------------------------------ selection
  select(uid: number | null) {
    this.selected = uid;
    if (uid === null) { this.selRing.visible = false; }
    else { const o = this.objs.get(uid); if (o) o.g.userData.selT = performance.now(); this.placeSelRing(); audio.play('click'); }
    this.onSelect(uid);
  }
  placeSelRing() {
    const b = store.state.b.find(x => x.u === this.selected);
    if (!b) { this.selRing.visible = false; return; }
    const d = BUILDINGS[b.t];
    const p = this.moving?.uid === b.u ? this.moving : b;
    this.selRing.visible = true;
    this.selRing.position.set(tw(p.x + d.size / 2), 0.06, tw(p.y + d.size / 2));
    this.selRing.scale.setScalar(d.size * 0.72);
  }
  selectWallAt(x: number, y: number) { const b = store.state.b.find(w => w.t === 'wall' && w.x === x && w.y === y); if (b) this.select(b.u); }

  // ------------------------------------------------------------ input
  press(t: Tile): boolean {
    if (this.placing) {
      const d = BUILDINGS[this.placing.type];
      if (t.x >= this.placing.x - 1 && t.x < this.placing.x + d.size + 1 && t.y >= this.placing.y - 1 && t.y < this.placing.y + d.size + 1) { this.placing.drag = true; return true; }
      return false;
    }
    if (this.guardMode) {
      const i = this.guardMode.list.findIndex(g => g.x === t.x && g.y === t.y);
      if (i >= 0) { this.guardMode.drag = i; return true; }
      return false;
    }
    if (this.selected !== null) {
      const b = store.state.b.find(x => x.u === this.selected);
      if (b) {
        const s = BUILDINGS[b.t].size;
        if (t.x >= b.x && t.x < b.x + s && t.y >= b.y && t.y < b.y + s) {
          const foot = this.footprint(s);
          this.moving = { uid: b.u, x: b.x, y: b.y, ox: t.x - b.x, oy: t.y - b.y, foot };
          this.world.grid.visible = true;
          return true;
        }
      }
    }
    return false;
  }
  drag(t: Tile) {
    if (this.placing?.drag) {
      const d = BUILDINGS[this.placing.type];
      this.setGhost(Math.round(t.fx - d.size / 2), Math.round(t.fy - d.size / 2));
      return;
    }
    if (this.guardMode && this.guardMode.drag >= 0) {
      const g = this.guardMode.list[this.guardMode.drag];
      if (g && t.x >= EDGE && t.y >= EDGE && t.x < MAP - EDGE && t.y < MAP - EDGE && !buildingAt(store.state, t.x, t.y) && !this.guardMode.list.some((o, j) => j !== this.guardMode!.drag && o.x === t.x && o.y === t.y)) { g.x = t.x; g.y = t.y; this.syncGuardians(); }
      return;
    }
    if (this.moving) {
      const b = store.state.b.find(x => x.u === this.moving!.uid)!;
      const d = BUILDINGS[b.t];
      const nx = Math.max(EDGE, Math.min(MAP - EDGE - d.size, t.x - this.moving.ox));
      const ny = Math.max(EDGE, Math.min(MAP - EDGE - d.size, t.y - this.moving.oy));
      this.moving.x = nx; this.moving.y = ny;
      const o = this.objs.get(b.u);
      const pos = new THREE.Vector3(tw(nx + d.size / 2), 0.25, tw(ny + d.size / 2));
      if (o) o.g.position.copy(pos);
      else if (b.t === 'wall') this.wallGhost(b, nx, ny);
      this.moving.foot.position.set(pos.x, 0.05, pos.z);
      const ok = areaFree(store.state, nx, ny, d.size, b.u);
      (this.moving.foot.material as THREE.MeshBasicMaterial).color.set(ok ? 0x3fff6a : 0xff3a2a);
      this.placeSelRing();
    }
  }
  release() {
    if (this.placing) { this.placing.drag = false; return; }
    if (this.guardMode) { this.guardMode.drag = -1; return; }
    if (this.moving) {
      const m = this.moving; this.moving = null;
      this.world.root.remove(m.foot);
      this.world.grid.visible = false;
      const b = store.state.b.find(x => x.u === m.uid)!;
      if (this.wallGhostObj) { this.world.root.remove(this.wallGhostObj); this.wallGhostObj = null; }
      if (b && (b.x !== m.x || b.y !== m.y)) {
        if (areaFree(store.state, m.x, m.y, BUILDINGS[b.t].size, b.u)) { store.act({ type: 'move', u: b.u, x: m.x, y: m.y }); audio.play('build'); this.fx.dust(new THREE.Vector3(tw(m.x + BUILDINGS[b.t].size / 2), 0, tw(m.y + BUILDINGS[b.t].size / 2)), 0.6); }
        else toast('Not enough space there', 'error');
      }
      this.sync();
    }
  }
  tap(t: Tile) {
    if (this.placing) { const d = BUILDINGS[this.placing.type]; this.setGhost(t.x - Math.floor(d.size / 2), t.y - Math.floor(d.size / 2)); return; }
    if (this.guardMode) { this.guardTap(t); return; }
    const b = buildingAt(store.state, t.x, t.y);
    if (b) { if (this.selected === b.u) this.select(null); else this.select(b.u); }
    else {
      const hero = this.heroes.children.find(g => Math.abs(g.position.x - tw(t.fx)) < 0.7 && Math.abs(g.position.z - tw(t.fy)) < 0.7);
      if (hero) { this.onHeroTap(hero.userData.hero); return; }
      this.select(null);
    }
  }
  onHeroTap: (id: string) => void = () => {};
  pick(hits: THREE.Intersection[]): boolean {
    for (const hit of hits) {
      let o: THREE.Object3D | null = hit.object;
      while (o && !o.userData.ff) o = o.parent;
      if (o?.userData.ff) {
        if (!store.state.frostfall.includes(o.userData.ff)) this.claimFrost(o.userData.ff);
        else { const f = FROSTFALL.find(x => x.id === o!.userData.ff); if (f) toast(`${f.name}: ${f.desc}`); }
        return true;
      }
    }
    return false;
  }

  private wallGhostObj: THREE.Group | null = null;
  wallGhost(b: Bld, x: number, y: number) {
    if (!this.wallGhostObj) { this.wallGhostObj = buildingModel('wall', b.l).g; this.world.root.add(this.wallGhostObj); }
    this.wallGhostObj.position.set(tw(x + 0.5), 0.25, tw(y + 0.5));
  }
  footprint(size: number) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size + 0.5, size + 0.5), new THREE.MeshBasicMaterial({ color: 0x3fff6a, transparent: true, opacity: 0.55, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.renderOrder = 2;
    this.world.root.add(m);
    return m;
  }

  // ------------------------------------------------------------ placing new buildings
  startPlace(type: string) {
    this.cancelPlace(); this.select(null);
    const d = BUILDINGS[type];
    const { g } = buildingModel(type, 1);
    const foot = this.footprint(d.size);
    this.world.root.add(g);
    this.placing = { type, x: 0, y: 0, g, foot, drag: false };
    this.world.grid.visible = true;
    const cx = Math.round(this.world.cam.x + HALF - d.size / 2), cy = Math.round(this.world.cam.z + HALF - d.size / 2);
    const spot = this.findSpot(d.size, cx, cy);
    this.setGhost(spot[0], spot[1]);
    this.onPlaceChange();
  }
  findSpot(size: number, cx: number, cy: number): [number, number] {
    for (let r = 0; r < MAP; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      if (areaFree(store.state, cx + dx, cy + dy, size)) return [cx + dx, cy + dy];
    }
    return [cx, cy];
  }
  setGhost(x: number, y: number) {
    if (!this.placing) return;
    const d = BUILDINGS[this.placing.type];
    x = Math.max(EDGE, Math.min(MAP - EDGE - d.size, x)); y = Math.max(EDGE, Math.min(MAP - EDGE - d.size, y));
    this.placing.x = x; this.placing.y = y;
    const px = tw(x + d.size / 2), pz = tw(y + d.size / 2);
    this.placing.g.position.set(px, 0.15, pz);
    this.placing.foot.position.set(px, 0.05, pz);
    (this.placing.foot.material as THREE.MeshBasicMaterial).color.set(this.placeValid() ? 0x3fff6a : 0xff3a2a);
  }
  placeValid() { if (!this.placing) return false; const d = BUILDINGS[this.placing.type]; return areaFree(store.state, this.placing.x, this.placing.y, d.size); }
  confirmPlace() {
    const p = this.placing; if (!p) return;
    if (!this.placeValid()) { toast('Not enough space there', 'error'); return; }
    const ok = store.act({ type: 'build', t: p.type, x: p.x, y: p.y });
    if (!ok) return;
    audio.play('build');
    const d = BUILDINGS[p.type];
    this.fx.dust(new THREE.Vector3(tw(p.x + d.size / 2), 0, tw(p.y + d.size / 2)), d.size * 0.4);
    if (p.type === 'wall') {
      const dirs: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
      const last = (this as any)._wallDir ?? [1, 0];
      const order = [last, ...dirs.filter(q => q !== last)];
      for (const [dx, dy] of order) if (areaFree(store.state, p.x + dx, p.y + dy, 1)) { (this as any)._wallDir = [dx, dy]; this.setGhost(p.x + dx, p.y + dy); this.onPlaceChange(); return; }
    }
    this.cancelPlace();
  }
  cancelPlace() {
    if (!this.placing) return;
    this.world.root.remove(this.placing.g); this.world.root.remove(this.placing.foot);
    this.placing = null;
    this.world.grid.visible = false;
    this.onPlaceChange();
  }

  // ------------------------------------------------------------ guardians
  startGuardians() {
    this.select(null);
    const s = store.state;
    const lvl = bLevel(s, 'sentinelBay');
    const types = Object.keys(GUARDIANS).filter(k => GUARDIANS[k].unlock <= lvl);
    const group = new THREE.Group();
    this.world.root.add(group);
    this.guardMode = { list: s.guardians.map(g => ({ ...g })), type: types[0], group, drag: -1 };
    this.guardians.visible = false;
    this.world.grid.visible = true;
    this.guardKey = '';
    this.syncGuardians();
    this.onGuardChange();
  }
  guardTap(t: Tile) {
    const gm = this.guardMode!;
    const i = gm.list.findIndex(g => g.x === t.x && g.y === t.y);
    if (i >= 0) { gm.list.splice(i, 1); audio.play('click'); }
    else {
      const slots = guardianSlots(bLevel(store.state, 'sentinelBay'));
      if (gm.list.length >= slots) { toast(`All ${slots} guardian slots used. Upgrade the Sentinel Bay for more.`, 'error'); return; }
      if (t.x < EDGE || t.y < EDGE || t.x >= MAP - EDGE || t.y >= MAP - EDGE || buildingAt(store.state, t.x, t.y)) { toast('Guardians must stand on open ground', 'error'); return; }
      gm.list.push({ t: gm.type, x: t.x, y: t.y });
      audio.play('deploy');
    }
    this.syncGuardians();
    this.onGuardChange();
  }
  endGuardians(save: boolean) {
    if (!this.guardMode) return;
    if (save) store.act({ type: 'guardians', list: this.guardMode.list });
    this.world.root.remove(this.guardMode.group);
    this.guardMode = null;
    this.guardians.visible = true;
    this.world.grid.visible = false;
    this.guardKey = '';
    this.syncGuardians();
    this.onGuardChange();
  }
}

// ---------------------------------------------------------------- Frostfall scenery pieces
function frostDecor(id: string): THREE.Group {
  const g = new THREE.Group();
  const rig: Rig = { height: 3, spin: [], pulse: [], bob: [] };
  const snow = M(0xf4f8ff, { r: 0.8 });
  const pine = (x: number, z: number, s: number) => { P(g, G.cyl8, PAL.wood, [x, 0.4 * s, z], [0.2 * s, 0.8 * s, 0.2 * s]); P(g, G.cone6, M(0x2a5a3a, { r: 0.9 }), [x, 1.5 * s, z], [1.3 * s, 2 * s, 1.3 * s]); P(g, G.cone6, snow, [x, 2.2 * s, z], [0.8 * s, 0.9 * s, 0.8 * s]); };
  switch (id) {
    case 'pines': pine(0, 0, 1.2); pine(1.4, 0.8, 0.9); pine(-1.2, 1, 1); break;
    case 'snowbot': P(g, G.sph, snow, [0, 0.6, 0], [1.2, 1.2, 1.2]); P(g, G.sph, snow, [0, 1.5, 0], [0.85, 0.85, 0.85]); P(g, G.rbox, PAL.dark, [0, 2.15, 0], [0.6, 0.45, 0.55]); P(g, G.box, GLOW.cyan, [0, 2.17, 0.28], [0.4, 0.08, 0.02], [0, 0, 0], false); P(g, G.cone, GLOW.orange, [0, 1.55, 0.45], [0.12, 0.4, 0.12], [Math.PI / 2, 0, 0], false); P(g, G.torusFat, PAL.red, [0, 1.95, 0], [0.7, 0.7, 0.6], [Math.PI / 2, 0, 0]); break;
    case 'sculpture': { P(g, G.cyl6, PAL.ice, [0, 0.3, 0], [1.6, 0.6, 1.6]); const u = unitModel('juggernaut', 0).g; u.traverse(o => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = PAL.ice; }); u.position.y = 0.6; u.scale.setScalar(1.2); g.add(u); break; }
    case 'cocoa': P(g, G.cyl, PAL.copper, [0, 0.8, 0], [1.1, 1.6, 1.1]); P(g, G.hemi, PAL.brass, [0, 1.6, 0], [1.1, 0.6, 1.1]); P(g, G.cyl, M(0x6a3a1a, { r: 0.4 }), [0.7, 0.5, 0.4], [0.3, 0.25, 0.3]); rig.smoke = [new THREE.Vector3(0, 2.2, 0)]; break;
    case 'giftdrop': P(g, G.rbox, PAL.red, [0, 0.5, 0], [1.1, 1, 1.1]); P(g, G.box, PAL.gold, [0, 0.5, 0], [1.15, 1.02, 0.2]); P(g, G.box, PAL.gold, [0, 0.5, 0], [0.2, 1.02, 1.15]); P(g, G.hemi, M(0xe8e0d0, { ds: true }), [0.8, 0.25, -0.6], [1.6, 0.4, 1.6], [0.4, 0, 0.3]); break;
    case 'aurora': P(g, G.cyl8, PAL.steel, [0, 1.5, 0], [0.3, 3, 0.3]); { const s = P(g, G.ico, GLOW.green, [0, 3.2, 0], [0.7, 0.7, 0.7], [0, 0, 0], false); rig.pulse!.push(s); rig.spin!.push({ o: s, axis: 'y', speed: 1 }); } for (let i = 0; i < 3; i++) P(g, G.torus, [GLOW.green, GLOW.purple, GLOW.cyan][i], [0, 3.2, 0], [1.4 + i * 0.4, 1.4 + i * 0.4, 1], [Math.PI / 2 + i * 0.4, 0, i], false); break;
    case 'pond': { P(g, G.cyl, PAL.ice, [0, 0.05, 0], [3, 0.1, 3], [0, 0, 0], false); const b = new THREE.Group(); robotMini(b, PAL.blue, GLOW.cyan, 0.6); b.position.set(0.8, 0.1, 0); const pivot = new THREE.Group(); pivot.add(b); g.add(pivot); rig.spin!.push({ o: pivot, axis: 'y', speed: 1.2 }); break; }
    case 'sled': P(g, G.rbox, PAL.red, [0, 0.4, 0], [0.9, 0.35, 1.8]); for (const x of [-0.4, 0.4]) P(g, G.box, PAL.brass, [x, 0.12, 0], [0.08, 0.08, 2.0]); P(g, G.cyl, PAL.dark, [0, 0.55, -0.9], [0.35, 0.6, 0.35], [Math.PI / 2, 0, 0]); P(g, G.cone, GLOW.orange, [0, 0.55, -1.3], [0.25, 0.5, 0.25], [-Math.PI / 2, 0, 0], false); break;
    case 'lanterns': for (const x of [-1.2, 1.2]) P(g, G.cyl8, PAL.wood, [x, 1.2, 0], [0.18, 2.4, 0.18]); P(g, G.box, PAL.wood, [0, 2.4, 0], [2.6, 0.15, 0.15]); for (let i = 0; i < 4; i++) { const l = P(g, G.sph, GLOW.orange, [-0.9 + i * 0.6, 2.05, 0], [0.3, 0.38, 0.3], [0, 0, 0], false); rig.pulse!.push(l); } break;
    case 'fort': for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; if (i === 2) continue; P(g, G.rbox, snow, [Math.cos(a) * 1.3, 0.4, Math.sin(a) * 1.3], [0.9, 0.8, 0.5], [0, -a, 0]); } P(g, G.sph, snow, [0, 0.3, 0], [0.5, 0.5, 0.5]); break;
    case 'antenna': for (let i = 0; i < 8; i++) P(g, G.cyl8, i % 2 ? PAL.white : PAL.red, [0, 0.25 + i * 0.45, 0], [0.25, 0.45, 0.25]); { const s = P(g, G.sph, GLOW.red, [0, 3.9, 0], [0.35, 0.35, 0.35], [0, 0, 0], false); rig.pulse!.push(s); } break;
    case 'frosttree': pine(0, 0, 2.1); for (let i = 0; i < 10; i++) { const a = i * 2.3, hh = 0.8 + i * 0.35; const r = (1 - hh / 5) * 1.3; const l = P(g, G.sphLo, [GLOW.red, GLOW.gold, GLOW.cyan, GLOW.green][i % 4], [Math.cos(a) * r, hh, Math.sin(a) * r], [0.22, 0.22, 0.22], [0, 0, 0], false); rig.pulse!.push(l); } P(g, G.oct, GLOW.gold, [0, 5.1, 0], [0.5, 0.6, 0.5], [0, 0, 0], false); rig.height = 5.5; break;
  }
  g.userData.rig = rig;
  return g;
}
