// ============================================================================
// Deterministic battle simulation. Runs at 10 ticks per second on a tile grid.
// The browser runs it to show the battle; the server re-runs it with the same
// inputs to decide the real result (anti-cheat), and replays just re-run it.
// Rules for determinism: no Math.random, no trig, iterate arrays in order.
// ============================================================================
import {
  MAP, TPS, BATTLE_TICKS, BUILDINGS, UNITS, HEROES, SPELLS, PETS, GUARDIANS, SQUADS, EQUIPMENT,
  bHp, bDmg, unitHp, unitDps, heroHp, heroDps, spellPower,
} from './data.ts';
import type { DefStats } from './data.ts';

export class Rng {
  s: number;
  constructor(seed: number) { this.s = (seed >>> 0) || 1; }
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}

export interface SnapB { u: number; t: string; l: number; x: number; y: number; up?: number }
export interface ArmyHero { id: string; l: number; eq: { id: string; l: number }[]; pet?: { id: string; l: number }; skin?: string }
export interface VillageSnap {
  name?: string; core: number; b: SnapB[]; guardians: { t: string; x: number; y: number }[];
  sentinel: number; coreTroop: string; research: Record<string, number>;
  /** A robot that guards this base (Sentinel Prime), standing at x,y. */
  homeHero?: ArmyHero & { x: number; y: number };
}
export interface ArmySnap {
  troops: Record<string, number>; spells: Record<string, number>; squads: Record<string, number>;
  heroes: ArmyHero[]; research: Record<string, number>; squadLevel: number;
}
export interface Loot { gold: number; plasma: number; dark: number }
export interface BattleSetup { seed: number; village: VillageSnap; army: ArmySnap; loot: Record<number, Loot> }
export interface InputEv { t: number; k: 'd' | 's' | 'q' | 'h' | 'a' | 'e'; id?: string; x?: number; y?: number }

export interface SB {
  uid: number; type: string; level: number; x: number; y: number; size: number; cx: number; cy: number;
  hp: number; maxHp: number; dead: boolean; wall: boolean; trap: boolean; def: DefStats | null; dmg: number;
  cd: number; target: SU | null; frozen: number; up: boolean; burn: number; burnDps: number;
  aimX: number; aimY: number; lastShot: number; idx: number;
  marked: number; slowed: number;
}
export interface Buff { k: 'dps' | 'speed' | 'dr'; v: number; until: number }
export interface SU {
  id: number; type: string; cls: 'troop' | 'hero' | 'pet' | 'guardian' | 'summon'; side: 0 | 1;
  level: number; x: number; y: number; px: number; py: number; hp: number; maxHp: number;
  dps: number; range: number; speed: number; rate: number; flying: boolean; pref: string; splash: number;
  targets: 'ground' | 'both'; cd: number; tB: SB | null; tU: SU | null; path: number[] | null; pi: number;
  wallB: SB | null; dead: boolean; buffs: Buff[]; invuln: number; cloak: number; frozen: number;
  owner: SU | null; homeX: number; homeY: number; abilityUsed: boolean; railCount: number; firstHit: number;
  firstSplash: number; deathDmg: number; skin?: string; fx: number; fy: number; state: 'idle' | 'move' | 'attack';
  lastAtk: number; mDps: number; mSpd: number; mDr: number; wallWalk: boolean; lastWW: boolean; petKind?: string;
  eqSpecial: string[]; abilityPower: number; aggro: number;
  expire: number; taunt: number; hits: number;
}
export interface Zone { id: string; x: number; y: number; r: number; until: number; power: number; kind: string; dps?: number }
export type RenderEv =
  | { e: 'shot'; k: string; sx: number; sy: number; tx: number; ty: number; air: boolean; src: number; srcU?: boolean; tgtU?: boolean; tgt: number }
  | { e: 'boom'; x: number; y: number; r: number; k: string }
  | { e: 'bdestroy'; uid: number }
  | { e: 'udie'; id: number }
  | { e: 'spell'; id: string; x: number; y: number; r: number }
  | { e: 'ability'; id: number; hero: string; x: number; y: number }
  | { e: 'heal'; id: number }
  | { e: 'lance'; sx: number; sy: number; tx: number; ty: number }
  | { e: 'coretroops'; x: number; y: number }
  | { e: 'deploy'; x: number; y: number }
  | { e: 'loot'; x: number; y: number; loot: Loot }
  | { e: 'wave'; sx: number; sy: number; tx: number; ty: number }
  | { e: 'mark'; uid: number; until: number }
  | { e: 'bond'; a: number; b: number };

export interface BattleResult {
  stars: number; pct: number; loot: Loot; coreDestroyed: boolean;
  used: { troops: Record<string, number>; spells: Record<string, number>; squads: Record<string, number> };
  heroesUsed: string[]; abilities: number; ticks: number;
}

const N = MAP * MAP;
const SQRT2 = 1.41421356;
const ROYALS = ['ironSovereign', 'empressVela'];

function rectDist(px: number, py: number, b: SB): number {
  const inset = b.size > 1 ? 0.15 : 0;
  const x0 = b.x + inset, y0 = b.y + inset, x1 = b.x + b.size - inset, y1 = b.y + b.size - inset;
  const dx = px < x0 ? x0 - px : px > x1 ? px - x1 : 0;
  const dy = py < y0 ? y0 - py : py > y1 ? py - y1 : 0;
  return Math.sqrt(dx * dx + dy * dy);
}
function dist(ax: number, ay: number, bx: number, by: number) { const dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); }

export class Battle {
  setup: BattleSetup;
  tick = 0;
  ended = false;
  started = false;
  rng: Rng;
  buildings: SB[] = [];
  bmap = new Map<number, SB>();
  occ = new Int32Array(N).fill(-1);
  noDeploy = new Uint8Array(N);
  units: SU[] = [];
  zones: Zone[] = [];
  events: RenderEv[] = [];
  queue: InputEv[] = [];
  log: InputEv[] = [];
  remaining: { troops: Record<string, number>; spells: Record<string, number>; squads: Record<string, number>; heroes: Set<string> };
  used = { troops: {} as Record<string, number>, spells: {} as Record<string, number>, squads: {} as Record<string, number> };
  heroesUsed: string[] = [];
  abilities = 0;
  loot: Loot = { gold: 0, plasma: 0, dark: 0 };
  totalCount = 0;
  destroyed = 0;
  coreDestroyed = false;
  deployedAny = false;
  coreTroopsSpawned = false;
  pathCache = new Map<string, number[] | null>();
  nextId = 1;
  core: SB | null = null;

  constructor(setup: BattleSetup) {
    this.setup = setup;
    this.rng = new Rng(setup.seed);
    const a = setup.army;
    this.remaining = {
      troops: { ...a.troops }, spells: { ...a.spells }, squads: { ...a.squads },
      heroes: new Set(a.heroes.map(h => h.id)),
    };
    const v = setup.village;
    for (const sb of v.b) {
      const d = BUILDINGS[sb.t];
      if (!d || sb.l <= 0) continue;
      let def: DefStats | null = d.def ? d.def : null;
      let dmg = bDmg(sb.t, sb.l);
      if (sb.t === 'core' && sb.l >= 12) {
        def = { range: 7, dmg: 60, rate: 1, targets: 'both', kind: 'bullet' };
        dmg = Math.round(60 * Math.pow(1.12, sb.l - 12));
      }
      const b: SB = {
        uid: sb.u, type: sb.t, level: sb.l, x: sb.x, y: sb.y, size: d.size, cx: sb.x + d.size / 2, cy: sb.y + d.size / 2,
        hp: bHp(sb.t, sb.l), maxHp: bHp(sb.t, sb.l), dead: false, wall: d.cat === 'wall', trap: d.cat === 'trap',
        def, dmg, cd: 0, target: null, frozen: 0, up: !!sb.up, burn: 0, burnDps: 0, aimX: 0, aimY: 1, lastShot: -99,
        idx: this.buildings.length, marked: 0, slowed: 0,
      };
      this.buildings.push(b);
      this.bmap.set(b.uid, b);
      if (sb.t === 'core') this.core = b;
      if (!b.wall && !b.trap) this.totalCount++;
      if (!b.trap) {
        for (let yy = b.y; yy < b.y + b.size; yy++) for (let xx = b.x; xx < b.x + b.size; xx++) {
          if (xx >= 0 && yy >= 0 && xx < MAP && yy < MAP) this.occ[yy * MAP + xx] = b.idx;
        }
        for (let yy = b.y - 1; yy <= b.y + b.size; yy++) for (let xx = b.x - 1; xx <= b.x + b.size; xx++) {
          if (xx >= 0 && yy >= 0 && xx < MAP && yy < MAP) this.noDeploy[yy * MAP + xx] = 1;
        }
      }
    }
    // guardians from the Sentinel Bay
    const sentinelAlive = v.sentinel > 0;
    if (sentinelAlive) {
      for (const g of v.guardians) {
        const gd = GUARDIANS[g.t];
        if (!gd) continue;
        const s = Math.pow(1.12, v.sentinel - 1);
        this.spawn({
          type: g.t, cls: 'guardian', side: 1, level: v.sentinel, x: g.x + 0.5, y: g.y + 0.5,
          hp: Math.round(gd.hp * s), dps: gd.dps * s, range: gd.range, speed: gd.speed, rate: 1,
          flying: gd.flying, pref: 'any', targets: gd.targets,
        });
      }
    }
    // a home-guard robot (Sentinel Prime) defends next to the Mech Hangar
    if (v.homeHero && HEROES[v.homeHero.id]) {
      const hh = v.homeHero;
      const g = this.spawnHero(hh, hh.x, hh.y, 1);
      g.aggro = 9;
    }
  }

  // ---------------------------------------------------------------- spawning
  spawn(o: Partial<SU> & { type: string; cls: SU['cls']; side: 0 | 1; x: number; y: number; hp: number }): SU {
    const u: SU = {
      id: this.nextId++, type: o.type, cls: o.cls, side: o.side, level: o.level ?? 1, x: o.x, y: o.y, px: o.x, py: o.y,
      hp: o.hp, maxHp: o.hp, dps: o.dps ?? 0, range: o.range ?? 0.7, speed: o.speed ?? 1, rate: o.rate ?? 1,
      flying: !!o.flying, pref: o.pref ?? 'any', splash: o.splash ?? 0, targets: o.targets ?? 'ground', cd: 0,
      tB: null, tU: null, path: null, pi: 0, wallB: null, dead: false, buffs: [], invuln: 0, cloak: 0, frozen: 0,
      owner: o.owner ?? null, homeX: o.x, homeY: o.y, abilityUsed: false, railCount: 0, firstHit: o.firstHit ?? 1,
      firstSplash: o.firstSplash ?? 0, deathDmg: o.deathDmg ?? 0, skin: o.skin, fx: 0, fy: 1, state: 'idle',
      lastAtk: -99, mDps: 1, mSpd: 1, mDr: 0, wallWalk: false, lastWW: false, petKind: o.petKind,
      eqSpecial: o.eqSpecial ?? [], abilityPower: o.abilityPower ?? 1, aggro: o.aggro ?? 7,
      expire: o.expire ?? 0, taunt: 0, hits: 0,
    };
    this.units.push(u);
    return u;
  }

  spawnTroop(type: string, x: number, y: number, side: 0 | 1, level: number, extra: Partial<SU> = {}): SU {
    const d = UNITS[type];
    const base = {
      type, cls: 'troop' as SU['cls'], side, level, x, y, hp: unitHp(type, level),
      dps: unitDps(type, level), range: d.range, speed: d.speed, rate: d.rate, flying: d.flying, pref: d.pref,
      splash: d.splash ?? 0, targets: d.targets, deathDmg: d.deathDmg ? d.deathDmg * Math.pow(1.12, level - 1) : 0,
    };
    return this.spawn({ ...base, ...extra } as any);
  }

  // ---------------------------------------------------------------- input
  input(ev: InputEv) {
    this.queue.push(ev);
  }
  canDeployAt(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= MAP || y >= MAP) return false;
    return this.noDeploy[Math.floor(y) * MAP + Math.floor(x)] === 0;
  }
  /** Where a deploy of kind `k` may land. Amphibious robots may land on any open tile, even in the red zone. */
  canDeploy(k: string, id: string | undefined, x: number, y: number): boolean {
    if (this.canDeployAt(x, y)) return true;
    if (k !== 'h' || !id || !HEROES[id]?.amphibious || x < 0 || y < 0 || x >= MAP || y >= MAP) return false;
    const o = this.occ[Math.floor(y) * MAP + Math.floor(x)];
    return o < 0 || this.buildings[o].dead;
  }
  private apply(ev: InputEv): boolean {
    const a = this.setup.army;
    if (ev.k === 'e') { this.end(); this.log.push(ev); return true; }
    if (ev.k === 'a') {
      const h = this.units.find(u => u.cls === 'hero' && u.side === 0 && u.type === ev.id && !u.dead && !u.abilityUsed);
      if (!h) return false;
      this.ability(h);
      this.log.push(ev);
      return true;
    }
    const x = ev.x ?? -1, y = ev.y ?? -1;
    if (ev.k === 's') {
      const sd = SPELLS[ev.id!];
      if (!sd || !(this.remaining.spells[ev.id!] > 0) || x < 0 || y < 0 || x >= MAP || y >= MAP) return false;
      this.remaining.spells[ev.id!]--;
      this.used.spells[ev.id!] = (this.used.spells[ev.id!] || 0) + 1;
      this.castSpell(ev.id!, x, y, a.research[ev.id!] || 1);
      this.log.push(ev);
      return true;
    }
    if (!this.canDeploy(ev.k, ev.id, x, y)) return false;
    if (ev.k === 'd') {
      if (!UNITS[ev.id!] || !(this.remaining.troops[ev.id!] > 0)) return false;
      this.remaining.troops[ev.id!]--;
      this.used.troops[ev.id!] = (this.used.troops[ev.id!] || 0) + 1;
      this.spawnTroop(ev.id!, x, y, 0, Math.min(UNITS[ev.id!].max, a.research[ev.id!] || 1));
    } else if (ev.k === 'q') {
      const sq = SQUADS[ev.id!];
      if (!sq || !(this.remaining.squads[ev.id!] > 0)) return false;
      this.remaining.squads[ev.id!]--;
      this.used.squads[ev.id!] = (this.used.squads[ev.id!] || 0) + 1;
      const sl = a.squadLevel, ab = sq.ability, until = this.tick + Math.round((ab.dur ?? 8) * TPS);
      let i = 0;
      for (const [uid, n] of sq.mix) {
        const lvl = Math.min(UNITS[uid].max, a.research[uid] || 1);
        for (let k = 0; k < n; k++, i++) {
          const ox = ((i % 4) - 1.5) * 0.55, oy = (Math.floor(i / 4) - 0.5) * 0.6;
          const u = this.spawnTroop(uid, x + ox, y + oy, 0, lvl);
          let hpMul = sl >= 3 ? 1.1 : 1;
          if (sl >= 2) {
            if (ab.hp) hpMul *= ab.hp;
            if (ab.dps) u.buffs.push({ k: 'dps', v: ab.dps, until });
            if (ab.dr) u.buffs.push({ k: 'dr', v: ab.dr, until });
            if (ab.speed) u.buffs.push({ k: 'speed', v: ab.speed, until });
            if (ab.first) u.firstHit = ab.first;
            if (ab.splash) u.firstSplash = ab.splash;
          }
          if (hpMul !== 1) { u.maxHp = Math.round(u.maxHp * hpMul); u.hp = u.maxHp; }
        }
      }
    } else if (ev.k === 'h') {
      const hero = a.heroes.find(h => h.id === ev.id);
      if (!hero || !this.remaining.heroes.has(hero.id)) return false;
      this.remaining.heroes.delete(hero.id);
      this.heroesUsed.push(hero.id);
      this.spawnHero(hero, x, y);
    } else return false;
    this.deployedAny = true;
    this.events.push({ e: 'deploy', x, y });
    this.log.push(ev);
    return true;
  }

  spawnHero(h: ArmyHero, x: number, y: number, side: 0 | 1 = 0): SU {
    const d = HEROES[h.id];
    let hpM = 1, dpsM = 1, rangeM = 1, spdM = 1, abil = 1;
    const specials: string[] = [];
    for (const e of h.eq) {
      const ed = EQUIPMENT[e.id];
      if (!ed) continue;
      hpM += (ed.eff.hp ?? 0) * e.l; dpsM += (ed.eff.dps ?? 0) * e.l; rangeM += (ed.eff.range ?? 0) * e.l;
      spdM += (ed.eff.speed ?? 0) * e.l; abil += (ed.eff.ability ?? 0) * e.l;
      if (ed.special) specials.push(ed.special);
    }
    const u = this.spawn({
      type: h.id, cls: side === 0 ? 'hero' : 'guardian', side, level: h.l, x, y, hp: Math.round(heroHp(h.id, h.l) * hpM),
      dps: heroDps(h.id, h.l) * dpsM, range: d.range * rangeM, speed: d.speed * spdM, rate: 1.2, flying: d.flying,
      pref: d.pref, splash: d.splash ?? 0, targets: 'both', skin: h.skin, eqSpecial: specials, abilityPower: abil,
    });
    if (side === 1) return u;
    // Royal Bond: the king and queen together both get +10% HP (and +10% damage while both stand)
    if (ROYALS.includes(h.id)) {
      const mate = this.units.find(o => !o.dead && o.side === 0 && o.cls === 'hero' && o !== u && ROYALS.includes(o.type));
      if (mate) {
        for (const r of [u, mate]) { const add = Math.round(r.maxHp * 0.1); r.maxHp += add; r.hp += add; }
        this.events.push({ e: 'bond', a: mate.id, b: u.id });
      }
    }
    if (h.pet && PETS[h.pet.id]) {
      const pd = PETS[h.pet.id];
      const s = Math.pow(1.15, h.pet.l - 1);
      this.spawn({
        type: pd.id, cls: 'pet', side: 0, level: h.pet.l, x: x + 0.6, y: y + 0.6, hp: Math.round(pd.hp * s),
        dps: pd.dps * s, range: pd.range, speed: d.speed * 1.1, rate: 1, flying: pd.flying, pref: 'any',
        targets: 'both', owner: u, petKind: pd.kind,
      });
    }
    return u;
  }

  castSpell(id: string, x: number, y: number, level: number) {
    const sd = SPELLS[id];
    const p = spellPower(id, level);
    this.events.push({ e: 'spell', id, x, y, r: sd.radius });
    if (id === 'ionStrike') {
      for (const b of this.buildings) if (!b.dead && !b.trap && rectDist(x, y, b) <= sd.radius) this.hitB(b, 150 * p);
      this.events.push({ e: 'boom', x, y, r: sd.radius, k: 'ion' });
      return;
    }
    if (id === 'cryoPulse') {
      const until = this.tick + Math.round((sd.dur + (level - 1) * 0.3) * TPS);
      for (const b of this.buildings) if (!b.dead && b.def && rectDist(x, y, b) <= sd.radius) b.frozen = Math.max(b.frozen, until);
      for (const u of this.units) if (!u.dead && u.side === 1 && dist(x, y, u.x, u.y) <= sd.radius) u.frozen = Math.max(u.frozen, until);
    }
    this.zones.push({ id, x, y, r: sd.radius, until: this.tick + Math.round(sd.dur * TPS), power: p, kind: id });
  }

  ability(h: SU) {
    h.abilityUsed = true;
    if (h.side === 0) this.abilities++;
    const P = h.abilityPower;
    const L = h.level;
    this.events.push({ e: 'ability', id: h.id, hero: h.type, x: h.x, y: h.y });
    switch (h.type) {
      case 'forgeWarden': {
        const rocket = h.eqSpecial.includes('rocketTurret');
        const tx = Math.max(0.5, Math.min(MAP - 0.5, h.x + h.fx * 0.9)), ty = Math.max(0.5, Math.min(MAP - 0.5, h.y + h.fy * 0.9));
        const s = Math.pow(1.05, L - 1);
        this.spawn({
          type: 'fieldTurret', cls: 'summon', side: 0, level: L, x: tx, y: ty, hp: Math.round(900 * s * P * (rocket ? 2 : 1)),
          dps: 70 * s * P, range: 5, speed: 0, rate: 0.6, flying: false, pref: 'any', targets: 'both', splash: rocket ? 1.2 : 0,
          expire: this.tick + Math.round(150 * Math.min(1.6, P)),
        });
        for (const u of this.units) if (!u.dead && u.side === 0 && (u.cls === 'hero' || u.cls === 'pet') && dist(u.x, u.y, h.x, h.y) <= 5) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.25 * Math.min(2, P));
        this.events.push({ e: 'boom', x: tx, y: ty, r: 5, k: 'repair' });
        break;
      }
      case 'tidebreaker': {
        const len = 8, half = 1, riptide = h.eqSpecial.includes('riptide');
        const fx = h.fx, fy = h.fy, dmg = 380 * Math.pow(1.06, L - 1) * P;
        for (const b of this.buildings) {
          if (b.dead || b.trap) continue;
          const rx = b.cx - h.x, ry = b.cy - h.y;
          const along = rx * fx + ry * fy;
          if (along < -0.5 || along > len) continue;
          const side = rx * fy - ry * fx;
          if ((side < 0 ? -side : side) > half + b.size / 2) continue;
          this.hitB(b, b.wall ? dmg * 3 : dmg);
          if (riptide && b.def && !b.dead) b.frozen = Math.max(b.frozen, this.tick + 15);
        }
        for (const u of this.units) {
          if (u.dead || u.side !== 1 || u.flying) continue;
          const rx = u.x - h.x, ry = u.y - h.y, along = rx * fx + ry * fy, side = rx * fy - ry * fx;
          if (along >= -0.5 && along <= len && (side < 0 ? -side : side) <= half + 0.3) this.hitU(u, dmg * 0.5);
        }
        this.events.push({ e: 'wave', sx: h.x, sy: h.y, tx: h.x + fx * len, ty: h.y + fy * len });
        break;
      }
      case 'ironSovereign': {
        h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.2 * Math.min(2, P));
        for (const b of this.buildings) if (!b.dead && b.def && !b.trap && rectDist(h.x, h.y, b) <= 4) b.frozen = Math.max(b.frozen, this.tick + 20);
        const until = this.tick + 80;
        for (const u of this.units) if (!u.dead && u.side === 0 && dist(u.x, u.y, h.x, h.y) <= 6) u.buffs.push({ k: 'dps', v: 1.25, until });
        const s = Math.pow(1.04, L - 1);
        const offs = [[-0.8, -0.6], [0.8, -0.6], [-0.8, 0.6], [0.8, 0.6]];
        for (const o of offs) {
          this.spawn({
            type: 'royalGuard', cls: 'summon', side: 0, level: L, x: h.x + o[0], y: h.y + o[1], hp: Math.round(UNITS.royalGuard.hp * s * Math.min(2, P)),
            dps: UNITS.royalGuard.dps * s * P, range: UNITS.royalGuard.range, speed: UNITS.royalGuard.speed, rate: 1, pref: 'any', targets: 'ground',
          });
        }
        this.events.push({ e: 'boom', x: h.x, y: h.y, r: 4, k: 'decree' });
        break;
      }
      case 'empressVela': {
        let mark: SB | null = null;
        for (const b of this.buildings) {
          if (b.dead || !b.def || b.trap || b.wall || rectDist(h.x, h.y, b) > 10) continue;
          if (!mark || b.maxHp > mark.maxHp) mark = b;
        }
        if (!mark) { let bd = 1e9; for (const b of this.buildings) if (!b.dead && b.def && !b.trap) { const d = rectDist(h.x, h.y, b); if (d < bd) { bd = d; mark = b; } } }
        if (!mark) break;
        mark.marked = this.tick + Math.round(100 * Math.min(1.5, P));
        for (const u of this.units) {
          if (u.dead || u.side !== 0 || u.cls === 'pet' || u.pref === 'heal' || u.pref === 'none' || u.pref === 'wall' || u.speed <= 0) continue;
          if (dist(u.x, u.y, mark.cx, mark.cy) > 14) continue;
          u.tB = mark; u.path = null; u.tU = null; u.wallB = null;
        }
        this.events.push({ e: 'mark', uid: mark.uid, until: mark.marked });
        break;
      }
      case 'sentinelPrime': {
        const beacon = h.eqSpecial.includes('beacon');
        const until = this.tick + 80 + (beacon ? 40 : 0);
        h.buffs.push({ k: 'dr', v: 0.6, until }, { k: 'dps', v: 1.5, until });
        if (h.side === 0) {
          h.taunt = until;
          if (beacon) for (const u of this.units) if (!u.dead && u.side === 0 && u !== h && dist(u.x, u.y, h.x, h.y) <= 4) u.buffs.push({ k: 'dr', v: 0.2, until });
        }
        this.events.push({ e: 'boom', x: h.x, y: h.y, r: 3, k: 'fortress' });
        break;
      }
      case 'titanBrawler': {
        h.hp = Math.min(h.maxHp, h.hp + h.maxHp * 0.3 * P);
        h.buffs.push({ k: 'dps', v: 1.6, until: this.tick + 60 }, { k: 'speed', v: 1.3, until: this.tick + 60 });
        const n = 3 + Math.floor(L / 10);
        const lvl = Math.min(UNITS.scrapper.max, this.setup.army.research.scrapper || 1);
        for (let i = 0; i < n; i++) this.spawnTroop('scrapper', h.x + (i % 2 ? 0.7 : -0.7), h.y + (i - n / 2) * 0.4, 0, lvl, { cls: 'summon' });
        if (h.eqSpecial.includes('cryo')) {
          let tgt: SB | null = null, bd = 9;
          for (const b of this.buildings) if (!b.dead && b.def && !b.trap) { const d = rectDist(h.x, h.y, b); if (d < bd) { bd = d; tgt = b; } }
          const tx = tgt ? tgt.cx : h.x, ty = tgt ? tgt.cy : h.y;
          for (const b of this.buildings) if (!b.dead && !b.trap && rectDist(tx, ty, b) <= 2.5) {
            this.hitB(b, 300 * Math.pow(1.05, L - 1) * P);
            if (b.def) b.frozen = Math.max(b.frozen, this.tick + 30);
          }
          this.events.push({ e: 'lance', sx: h.x, sy: h.y, tx, ty });
          this.events.push({ e: 'boom', x: tx, y: ty, r: 2.5, k: 'cryo' });
        }
        break;
      }
      case 'voltRanger': {
        h.cloak = this.tick + 40;
        h.buffs.push({ k: 'dps', v: 2, until: this.tick + 40 });
        if (h.eqSpecial.includes('decoy')) {
          this.spawn({ type: 'decoy', cls: 'summon', side: 0, x: h.x + 0.5, y: h.y, hp: Math.round(1500 * Math.pow(1.05, L - 1) * P), dps: 0, pref: 'none', speed: 0 });
        }
        break;
      }
      case 'hoverWraith': {
        const n = 4 + Math.floor(L / 8);
        for (let i = 0; i < n; i++) this.spawnTroop('wraithling', h.x + (i - n / 2) * 0.35, h.y + (i % 2) * 0.5, 0, 1, { cls: 'summon', dps: 30 * Math.pow(1.04, L - 1) * P });
        if (h.eqSpecial.includes('stealth')) h.cloak = this.tick + 30;
        break;
      }
      case 'aegisCore': {
        const until = this.tick + Math.round(35 * Math.min(2, P));
        for (const u of this.units) if (!u.dead && u.side === 0 && dist(u.x, u.y, h.x, h.y) <= 6) {
          u.invuln = Math.max(u.invuln, until);
          if (h.eqSpecial.includes('pulse')) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.4);
        }
        this.events.push({ e: 'boom', x: h.x, y: h.y, r: 6, k: 'bastion' });
        break;
      }
      case 'lancerPrime': {
        const defs = this.buildings.filter(b => !b.dead && b.def && !b.trap)
          .map(b => ({ b, d: rectDist(h.x, h.y, b) })).sort((p, q) => p.d - q.d || p.b.idx - q.b.idx).slice(0, 4);
        let sx = h.x, sy = h.y;
        for (const { b } of defs) {
          this.events.push({ e: 'lance', sx, sy, tx: b.cx, ty: b.cy });
          this.hitB(b, 400 * Math.pow(1.06, L - 1) * P);
          sx = b.cx; sy = b.cy;
        }
        break;
      }
      case 'infernoDrake': {
        const molten = h.eqSpecial.includes('molten');
        this.zones.push({ id: 'firestorm', kind: 'firestorm', x: h.x, y: h.y, r: molten ? 5 : 4, until: this.tick + 80, power: P, dps: 120 * Math.pow(1.06, L - 1) * P * (molten ? 1.5 : 1) });
        this.events.push({ e: 'spell', id: 'firestorm', x: h.x, y: h.y, r: molten ? 5 : 4 });
        break;
      }
    }
  }

  // ---------------------------------------------------------------- damage
  hitB(b: SB, dmg: number) {
    if (b.dead || dmg <= 0) return;
    if (b.marked > this.tick) dmg *= 1.4;
    b.hp -= dmg;
    if (b.hp <= 0) this.destroyB(b);
  }
  destroyB(b: SB) {
    if (b.dead) return;
    b.dead = true; b.hp = 0;
    if (!b.wall && !b.trap) {
      this.destroyed++;
      const l = this.setup.loot[b.uid];
      if (l) {
        this.loot.gold += l.gold; this.loot.plasma += l.plasma; this.loot.dark += l.dark;
        if (l.gold + l.plasma + l.dark > 0) this.events.push({ e: 'loot', x: b.cx, y: b.cy, loot: l });
      }
    }
    if (b.type === 'core') this.coreDestroyed = true;
    if (!b.trap) {
      for (let yy = b.y; yy < b.y + b.size; yy++) for (let xx = b.x; xx < b.x + b.size; xx++) {
        const i = yy * MAP + xx;
        if (this.occ[i] === b.idx) this.occ[i] = -1;
      }
    }
    this.pathCache.clear();
    this.events.push({ e: 'bdestroy', uid: b.uid });
  }
  hitU(u: SU, dmg: number) {
    if (u.dead || dmg <= 0) return;
    if (u.invuln > this.tick) return;
    u.hp -= dmg * (1 - Math.min(0.85, u.mDr));
    if (u.hp <= 0) this.killU(u);
  }
  killU(u: SU) {
    if (u.dead) return;
    u.dead = true; u.hp = 0;
    this.events.push({ e: 'udie', id: u.id });
    if (u.type === 'airship' && u.deathDmg > 0) {
      for (const b of this.buildings) if (!b.dead && !b.trap && rectDist(u.x, u.y, b) <= 1.5) this.hitB(b, u.deathDmg);
      this.events.push({ e: 'boom', x: u.x, y: u.y, r: 1.5, k: 'crash' });
    }
    if (u.type === 'cryoWalker') {
      for (const b of this.buildings) if (!b.dead && b.def && rectDist(u.x, u.y, b) <= 3) b.frozen = Math.max(b.frozen, this.tick + 40);
      this.events.push({ e: 'boom', x: u.x, y: u.y, r: 3, k: 'cryo' });
    }
  }

  // ---------------------------------------------------------------- targeting & paths
  chooseTarget(u: SU): SB | null {
    const pick = (f: (b: SB) => boolean) => {
      let best: SB | null = null, bd = 1e9;
      for (const b of this.buildings) {
        if (b.dead || b.trap || !f(b)) continue;
        const d = rectDist(u.x, u.y, b);
        if (d < bd - 1e-9) { bd = d; best = b; }
      }
      return best;
    };
    const any = (b: SB) => !b.wall;
    let t: SB | null = null;
    if (u.pref !== 'wall' && u.speed > 0) for (const b of this.buildings) if (!b.dead && b.marked > this.tick && dist(u.x, u.y, b.cx, b.cy) <= 14) return b;
    if (u.pref === 'defense') t = pick(b => !!b.def && !b.wall);
    else if (u.pref === 'resource') t = pick(b => !!(BUILDINGS[b.type].prod || BUILDINGS[b.type].store) || b.type === 'core');
    else if (u.pref === 'wall') t = pick(b => b.wall);
    if (!t) t = pick(any);
    return t;
  }

  passCost(i: number, ignoreWalls: boolean, target: SB, wallFactor: number): number {
    const o = this.occ[i];
    if (o < 0) return 1;
    const b = this.buildings[o];
    if (b.dead) return 1;
    if (b === target) return 1;
    if (b.wall) return ignoreWalls ? 1 : 1 + Math.min(40, 4 + b.hp / wallFactor);
    return -1;
  }

  findPath(u: SU, target: SB): number[] | null {
    const sx = Math.max(0, Math.min(MAP - 1, Math.floor(u.x))), sy = Math.max(0, Math.min(MAP - 1, Math.floor(u.y)));
    const ign = u.wallWalk;
    const rng = Math.max(0.6, u.range);
    const key = `${sx},${sy},${target.uid},${ign ? 1 : 0},${Math.round(rng * 2)}`;
    if (this.pathCache.has(key)) return this.pathCache.get(key)!;
    const wallFactor = Math.max(4, u.dps * 3);
    const g = new Float32Array(N).fill(1e9);
    const par = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const heap: number[] = []; const hf: number[] = [];
    const push = (i: number, f: number) => {
      heap.push(i); hf.push(f);
      let c = heap.length - 1;
      while (c > 0) { const p = (c - 1) >> 1; if (hf[p] <= hf[c]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; [hf[p], hf[c]] = [hf[c], hf[p]]; c = p; }
    };
    const pop = () => {
      const top = heap[0]; const lastI = heap.pop()!; const lastF = hf.pop()!;
      if (heap.length) {
        heap[0] = lastI; hf[0] = lastF;
        let c = 0;
        for (;;) {
          const l = 2 * c + 1, r = l + 1; let m = c;
          if (l < heap.length && hf[l] < hf[m]) m = l;
          if (r < heap.length && hf[r] < hf[m]) m = r;
          if (m === c) break;
          [heap[m], heap[c]] = [heap[c], heap[m]]; [hf[m], hf[c]] = [hf[c], hf[m]]; c = m;
        }
      }
      return top;
    };
    const h = (i: number) => {
      const x = i % MAP, y = (i / MAP) | 0;
      return Math.max(0, rectDist(x + 0.5, y + 0.5, target) - rng);
    };
    const start = sy * MAP + sx;
    g[start] = 0; push(start, h(start));
    let goal = -1, iter = 0;
    while (heap.length && iter++ < 6000) {
      const cur = pop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      const cx = cur % MAP, cy = (cur / MAP) | 0;
      if (rectDist(cx + 0.5, cy + 0.5, target) <= rng + 0.25) { goal = cur; break; }
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= MAP || ny >= MAP) continue;
        const ni = ny * MAP + nx;
        if (closed[ni]) continue;
        const c = this.passCost(ni, ign, target, wallFactor);
        if (c < 0) continue;
        if (dx && dy) {
          if (this.passCost(cy * MAP + nx, ign, target, wallFactor) !== 1 || this.passCost(ny * MAP + cx, ign, target, wallFactor) !== 1) continue;
        }
        const ng = g[cur] + c * (dx && dy ? SQRT2 : 1);
        if (ng < g[ni]) { g[ni] = ng; par[ni] = cur; push(ni, ng + h(ni)); }
      }
    }
    let path: number[] | null = null;
    if (goal >= 0) {
      path = [];
      let c = goal;
      while (c !== start && c >= 0) { path.push(c); c = par[c]; }
      path.reverse();
    }
    this.pathCache.set(key, path);
    return path;
  }

  // ---------------------------------------------------------------- per-tick
  step() {
    if (this.ended) return;
    this.started = true;
    this.queue.sort((a, b) => a.t - b.t);
    while (this.queue.length && this.queue[0].t <= this.tick) {
      const ev = this.queue.shift()!;
      ev.t = this.tick;
      this.apply(ev);
      if (this.ended) return;
    }
    for (const u of this.units) { u.px = u.x; u.py = u.y; }
    this.modifiers();
    this.coreTroops();
    this.zoneTick();
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (u.dead) continue;
      if (u.expire && this.tick >= u.expire) { this.killU(u); continue; }
      if (u.frozen > this.tick) { u.state = 'idle'; continue; }
      if (u.cd > 0) u.cd--;
      if (u.type === 'fieldTurret') this.turretUnit(u);
      else if (u.side === 1) this.defUnit(u);
      else if (u.cls === 'pet' && u.owner && !u.owner.dead) this.petUnit(u);
      else if (u.pref === 'heal') this.healer(u);
      else if (u.pref !== 'none') this.atkUnit(u);
      if (u.type === 'teslaColossus' && this.tick % 5 === 0) {
        const aura = 80 * Math.pow(1.12, u.level - 1) * 0.5 * u.mDps;
        for (const b of this.buildings) if (!b.dead && !b.trap && rectDist(u.x, u.y, b) <= 3.5) this.hitB(b, aura);
        this.events.push({ e: 'boom', x: u.x, y: u.y, r: 3.5, k: 'aura' });
      }
    }
    this.defenses();
    this.traps();
    if (this.tick % 20 === 0) this.units = this.units.filter(u => !u.dead || u.cls === 'hero');
    this.tick++;
    this.checkEnd();
  }

  modifiers() {
    const t = this.tick;
    const aegis = this.units.filter(u => !u.dead && u.type === 'aegisCore' && u.side === 0);
    for (const u of this.units) {
      if (u.dead) continue;
      let d = 1, s = 1, r = 0, ww = false;
      for (const b of u.buffs) if (b.until > t) { if (b.k === 'dps') d *= b.v; else if (b.k === 'speed') s *= b.v; else r += b.v; }
      if (u.side === 0) {
        for (const z of this.zones) {
          if (z.until <= t || dist(u.x, u.y, z.x, z.y) > z.r) continue;
          if (z.kind === 'overclock') { d *= 1.4 + 0.05 * (z.power - 1) * 5; s *= 1.3; }
          if (z.kind === 'overdrive') { s *= 1.25; r += 0.3; if (!u.flying) ww = true; }
        }
        for (const a of aegis) if (a !== u && dist(u.x, u.y, a.x, a.y) <= 6) { d *= 1.2; break; }
        if (u.cls === 'hero') {
          for (const p of this.units) if (!p.dead && p.owner === u && p.petKind === 'shield') { r += 0.25; break; }
        }
        if (u.eqSpecial.includes('jets')) s *= 1.1;
        if (u.cls === 'hero' && ROYALS.includes(u.type)) {
          for (const o of this.units) if (o !== u && !o.dead && o.side === 0 && o.cls === 'hero' && ROYALS.includes(o.type)) { d *= 1.1; break; }
        }
      }
      u.mDps = d; u.mSpd = s; u.mDr = r; u.wallWalk = ww;
      if (ww !== u.lastWW) { u.lastWW = ww; u.path = null; u.wallB = null; }
    }
  }

  zoneTick() {
    const t = this.tick;
    for (const z of this.zones) {
      if (z.until <= t) continue;
      if (z.kind === 'nanite') {
        const heal = 30 * z.power / TPS;
        for (const u of this.units) if (!u.dead && u.side === 0 && dist(u.x, u.y, z.x, z.y) <= z.r) u.hp = Math.min(u.maxHp, u.hp + heal);
      } else if (z.kind === 'firestorm') {
        for (const b of this.buildings) if (!b.dead && !b.trap && rectDist(z.x, z.y, b) <= z.r) this.hitB(b, (z.dps ?? 0) / TPS);
      }
    }
    if (t % 50 === 0) this.zones = this.zones.filter(z => z.until > t);
  }

  coreTroops() {
    if (this.coreTroopsSpawned || !this.core || this.core.dead) return;
    const c = this.core;
    let trig = c.hp < c.maxHp;
    if (!trig) for (const u of this.units) if (!u.dead && u.side === 0 && dist(u.x, u.y, c.cx, c.cy) <= 10) { trig = true; break; }
    if (!trig) return;
    this.coreTroopsSpawned = true;
    const v = this.setup.village;
    const type = UNITS[v.coreTroop] ? v.coreTroop : 'scrapper';
    const n = 2 + Math.floor(v.core / 3);
    const lvl = Math.min(UNITS[type].max, v.research[type] || 1);
    const offs = [[-0.6, -0.6], [0.6, -0.6], [0.6, 0.6], [-0.6, 0.6], [0, -1], [1, 0], [0, 1], [-1, 0]];
    for (let i = 0; i < n; i++) {
      const o = offs[i % offs.length];
      const r = 1 + Math.floor(i / offs.length) * 0.4;
      this.spawnTroop(type, c.cx + o[0] * (c.size / 2 + 0.6) * r, c.cy + o[1] * (c.size / 2 + 0.6) * r, 1, lvl, { cls: 'guardian', aggro: 12 } as any);
    }
    this.events.push({ e: 'coretroops', x: c.cx, y: c.cy });
  }

  moveToward(u: SU, tx: number, ty: number, stopAt = 0) {
    const dx = tx - u.x, dy = ty - u.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d <= stopAt || d < 1e-6) return true;
    const st = u.speed * u.mSpd / TPS;
    u.fx = dx / d; u.fy = dy / d;
    if (d - stopAt <= st) { u.x += u.fx * (d - stopAt); u.y += u.fy * (d - stopAt); u.state = 'move'; return true; }
    u.x += u.fx * st; u.y += u.fy * st; u.state = 'move';
    return false;
  }

  canHitUnit(attacker: { targets: 'ground' | 'both' | 'air' }, t: SU) {
    if (t.dead || t.cloak > this.tick) return false;
    if (t.flying) return attacker.targets !== 'ground';
    return attacker.targets !== 'air';
  }

  attackB(u: SU, b: SB) {
    u.state = 'attack';
    const dx = b.cx - u.x, dy = b.cy - u.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    u.fx = dx / d; u.fy = dy / d;
    if (u.cd > 0) return;
    u.cd = Math.max(1, Math.round(u.rate * TPS));
    u.lastAtk = this.tick;
    let dmg = u.dps * u.rate * u.mDps * u.firstHit;
    let splash = u.splash;
    if (u.firstSplash) { splash = Math.max(splash, u.firstSplash); u.firstSplash = 0; }
    u.firstHit = 1;
    if (u.eqSpecial.includes('railgun')) { u.railCount++; if (u.railCount % 5 === 0) dmg *= 5; }
    if (u.eqSpecial.includes('gravity') && b.def) b.slowed = this.tick + 20;
    if (u.eqSpecial.includes('quake')) {
      u.hits++;
      if (u.hits % 4 === 0) {
        for (const o of this.buildings) if (!o.dead && !o.trap && o !== b && rectDist(b.cx, b.cy, o) <= 2) this.hitB(o, dmg);
        for (const o of this.units) if (!o.dead && o.side !== u.side && !o.flying && dist(o.x, o.y, b.cx, b.cy) <= 2) this.hitU(o, dmg);
        this.events.push({ e: 'boom', x: b.cx, y: b.cy, r: 2, k: 'quake' });
      }
    }
    if (u.type === 'breacher') {
      for (const w of this.buildings) if (!w.dead && !w.trap && rectDist(u.x, u.y, w) <= 1.5) this.hitB(w, w.wall ? u.deathDmg * 40 : u.deathDmg);
      this.events.push({ e: 'boom', x: u.x, y: u.y, r: 1.5, k: 'breach' });
      this.killU(u);
      return;
    }
    const k = UNITS[u.type] ? u.type : u.type;
    this.events.push({ e: 'shot', k, sx: u.x, sy: u.y, tx: b.cx, ty: b.cy, air: false, src: u.id, srcU: true, tgt: b.uid });
    if (splash > 0) {
      for (const o of this.buildings) if (!o.dead && !o.trap && rectDist(b.cx, b.cy, o) <= splash + (o === b ? 99 : 0)) this.hitB(o, dmg);
    } else this.hitB(b, dmg);
    if (u.type === 'cryoWalker' && b.def) b.frozen = Math.max(b.frozen, this.tick + 10);
  }

  attackU(u: SU, t: SU) {
    u.state = 'attack';
    const dx = t.x - u.x, dy = t.y - u.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    u.fx = dx / d; u.fy = dy / d;
    if (u.cd > 0) return;
    u.cd = Math.max(1, Math.round(u.rate * TPS));
    u.lastAtk = this.tick;
    let dmg = u.dps * u.rate * u.mDps * u.firstHit;
    u.firstHit = 1;
    if (u.type === 'breacher') { this.killU(u); this.events.push({ e: 'boom', x: u.x, y: u.y, r: 1.5, k: 'breach' }); return; }
    this.events.push({ e: 'shot', k: u.type, sx: u.x, sy: u.y, tx: t.x, ty: t.y, air: t.flying, src: u.id, srcU: true, tgt: t.id, tgtU: true });
    if (u.splash > 0) {
      for (const o of this.units) if (!o.dead && o.side !== u.side && dist(o.x, o.y, t.x, t.y) <= u.splash && this.canHitUnit(u, o)) this.hitU(o, dmg);
    } else this.hitU(t, dmg);
  }

  atkUnit(u: SU) {
    if (u.tU && (u.tU.dead || !this.canHitUnit(u, u.tU) || dist(u.x, u.y, u.tU.x, u.tU.y) > u.range + 4)) u.tU = null;
    if (u.tB && u.tB.dead) { u.tB = null; u.path = null; }
    if (u.wallB && u.wallB.dead) u.wallB = null;
    if (!u.tU && u.pref !== 'defense' && u.pref !== 'wall' && u.dps > 0) {
      let best: SU | null = null, bd = u.range + 1.5;
      for (const o of this.units) {
        if (o.dead || o.side === u.side || !this.canHitUnit(u, o)) continue;
        const d = dist(u.x, u.y, o.x, o.y);
        if (d < bd) { bd = d; best = o; }
      }
      if (best) { u.tU = best; u.wallB = null; }
    }
    if (u.tU) {
      const d = dist(u.x, u.y, u.tU.x, u.tU.y);
      if (d <= u.range + 0.3) this.attackU(u, u.tU);
      else this.moveToward(u, u.tU.x, u.tU.y, u.range * 0.9);
      return;
    }
    if (u.wallB) {
      if (rectDist(u.x, u.y, u.wallB) <= Math.max(u.range, 0.6) + 0.15) { this.attackB(u, u.wallB); return; }
      this.moveToward(u, u.wallB.cx, u.wallB.cy, 0.5);
      return;
    }
    if (!u.tB) {
      u.tB = this.chooseTarget(u);
      u.path = null;
      if (!u.tB) { u.state = 'idle'; return; }
    }
    const b = u.tB;
    if (rectDist(u.x, u.y, b) <= u.range + 0.05) { this.attackB(u, b); return; }
    if (u.flying) { this.moveToward(u, b.cx, b.cy, 0); return; }
    if (!u.path) {
      u.path = this.findPath(u, b);
      u.pi = 0;
      if (!u.path) { this.moveToward(u, b.cx, b.cy, 0); return; }
    }
    if (u.pi >= u.path.length) { this.moveToward(u, b.cx, b.cy, 0); return; }
    const ti = u.path[u.pi];
    const o = this.occ[ti];
    if (o >= 0) {
      const ob = this.buildings[o];
      if (!ob.dead && ob.wall && !u.wallWalk && ob !== b) { u.wallB = ob; return; }
      if (!ob.dead && !ob.wall && ob !== b) { u.path = null; return; }
    }
    const tx = (ti % MAP) + 0.5, ty = ((ti / MAP) | 0) + 0.5;
    if (this.moveToward(u, tx, ty, 0)) u.pi++;
  }

  /** A stationary turret: shoots the nearest enemy robot in range, otherwise the nearest building in range. */
  turretUnit(u: SU) {
    let best: SU | null = null, bd = u.range + 0.3;
    for (const o of this.units) {
      if (o.dead || o.side === u.side || !this.canHitUnit(u, o)) continue;
      const d = dist(u.x, u.y, o.x, o.y);
      if (d < bd) { bd = d; best = o; }
    }
    if (best) { this.attackU(u, best); return; }
    let tb: SB | null = null, tbd = u.range + 0.05;
    for (const b of this.buildings) {
      if (b.dead || b.trap || b.wall) continue;
      const d = rectDist(u.x, u.y, b) - (b.marked > this.tick ? 99 : 0);
      if (d < tbd) { tbd = d; tb = b; }
    }
    if (tb) this.attackB(u, tb); else u.state = 'idle';
  }

  healer(u: SU) {
    let best: SU | null = null, score = 1e9;
    for (const o of this.units) {
      if (o.dead || o.side !== 0 || o.flying || o === u) continue;
      const s = dist(u.x, u.y, o.x, o.y) * 0.5 + (o.hp / o.maxHp) * 6 - (o.cls === 'hero' ? 3 : 0);
      if (s < score) { score = s; best = o; }
    }
    if (!best) { u.state = 'idle'; return; }
    const d = dist(u.x, u.y, best.x, best.y);
    if (d > u.range * 0.6) this.moveToward(u, best.x, best.y, u.range * 0.5);
    if (d <= u.range) {
      u.state = 'attack';
      const heal = u.dps * u.mDps / TPS;
      for (const o of this.units) if (!o.dead && o.side === 0 && !o.flying && dist(o.x, o.y, best.x, best.y) <= 2) o.hp = Math.min(o.maxHp, o.hp + (o.cls === 'hero' ? heal * 0.6 : heal));
      if (this.tick % 10 === 0) this.events.push({ e: 'heal', id: best.id });
    }
  }

  petUnit(u: SU) {
    const o = u.owner!;
    if (u.petKind === 'heal') {
      if (dist(u.x, u.y, o.x, o.y) > 1.5) this.moveToward(u, o.x, o.y, 1.2); else u.state = 'idle';
      if (dist(u.x, u.y, o.x, o.y) <= u.range) { o.hp = Math.min(o.maxHp, o.hp + u.dps / TPS); if (this.tick % 10 === 0) this.events.push({ e: 'heal', id: o.id }); }
      return;
    }
    if (u.petKind === 'shield') { if (dist(u.x, u.y, o.x, o.y) > 1.2) this.moveToward(u, o.x - 0.6, o.y - 0.6, 0.3); else u.state = 'idle'; return; }
    const tU = o.tU && !o.tU.dead ? o.tU : null;
    const tB = o.wallB && !o.wallB.dead ? o.wallB : o.tB && !o.tB.dead ? o.tB : null;
    if (tU && this.canHitUnit(u, tU)) {
      if (dist(u.x, u.y, tU.x, tU.y) <= u.range + 0.3) this.attackU(u, tU); else this.moveToward(u, tU.x, tU.y, u.range * 0.9);
    } else if (tB && rectDist(u.x, u.y, tB) <= u.range + 0.05) this.attackB(u, tB);
    else if (tB && dist(u.x, u.y, o.x, o.y) < 2.5) this.moveToward(u, tB.cx, tB.cy, 0);
    else this.moveToward(u, o.x + 0.5, o.y + 0.5, 0.4);
  }

  defUnit(u: SU) {
    if (u.type === 'sentinelPrime' && !u.abilityUsed && u.hp < u.maxHp * 0.5) this.ability(u);
    if (u.tU && (u.tU.dead || !this.canHitUnit(u, u.tU) || dist(u.homeX, u.homeY, u.tU.x, u.tU.y) > u.aggro + 3)) u.tU = null;
    if (!u.tU) {
      let best: SU | null = null, bd = 1e9;
      for (const o of this.units) {
        if (o.dead || o.side === u.side || !this.canHitUnit(u, o)) continue;
        if (dist(u.homeX, u.homeY, o.x, o.y) > u.aggro) continue;
        const d = dist(u.x, u.y, o.x, o.y);
        if (d < bd) { bd = d; best = o; }
      }
      u.tU = best;
    }
    if (u.tU) {
      if (dist(u.x, u.y, u.tU.x, u.tU.y) <= u.range + 0.3) this.attackU(u, u.tU);
      else this.moveToward(u, u.tU.x, u.tU.y, u.range * 0.9);
    } else if (dist(u.x, u.y, u.homeX, u.homeY) > 0.2) this.moveToward(u, u.homeX, u.homeY, 0);
    else u.state = 'idle';
  }

  defenses() {
    const t = this.tick;
    for (const b of this.buildings) {
      if (b.dead || !b.def || b.trap || b.up) continue;
      if (b.frozen > t) continue;
      if (b.cd > 0) { b.cd--; continue; }
      const df = b.def;
      const ok = (u: SU) => {
        if (!this.canHitUnit(df, u) || u.side !== 0) return false;
        const d = rectDist(u.x, u.y, b);
        return d <= df.range && (!df.min || d >= df.min);
      };
      if (!b.target || b.target.taunt <= t) {
        for (const u of this.units) if (!u.dead && u.taunt > t && ok(u)) { b.target = u; break; }
      }
      if (!b.target || b.target.dead || !ok(b.target)) {
        b.target = null;
        let bd = 1e9;
        for (const u of this.units) {
          if (u.dead || u.side !== 0 || !ok(u)) continue;
          const d = dist(u.x, u.y, b.cx, b.cy);
          if (d < bd) { bd = d; b.target = u; }
        }
      }
      const tg = b.target;
      if (!tg) continue;
      b.cd = Math.max(1, Math.round(df.rate * TPS * (b.slowed > t ? 1.35 : 1)));
      b.lastShot = t;
      const dx = tg.x - b.cx, dy = tg.y - b.cy, dd = Math.sqrt(dx * dx + dy * dy) || 1;
      b.aimX = dx / dd; b.aimY = dy / dd;
      let dmg = b.dmg;
      if (df.special === 'percent') dmg = b.dmg + tg.maxHp * (0.04 + 0.006 * b.level);
      this.events.push({ e: 'shot', k: df.kind, sx: b.cx, sy: b.cy, tx: tg.x, ty: tg.y, air: tg.flying, src: b.uid, tgt: tg.id, tgtU: true });
      if (df.splash) {
        for (const u of this.units) if (!u.dead && u.side === 0 && this.canHitUnit(df, u) && dist(u.x, u.y, tg.x, tg.y) <= df.splash) this.hitU(u, dmg);
        this.events.push({ e: 'boom', x: tg.x, y: tg.y, r: df.splash, k: df.kind });
      } else this.hitU(tg, dmg);
      if (tg.eqSpecial.includes('mirror') && tg.invuln <= t && !b.dead) {
        this.hitB(b, dmg * 0.3);
        this.events.push({ e: 'shot', k: 'mirror', sx: tg.x, sy: tg.y, tx: b.cx, ty: b.cy, air: false, src: tg.id, srcU: true, tgt: b.uid });
      }
      if (df.special === 'rockets') {
        const near = this.units.filter(u => !u.dead && u.side === 0 && dist(u.x, u.y, tg.x, tg.y) <= 4);
        for (let i = 0; i < 3 && near.length; i++) {
          const s = near[Math.floor(this.rng.next() * near.length)];
          this.hitU(s, dmg * 0.3);
          this.events.push({ e: 'shot', k: 'spark', sx: tg.x, sy: tg.y, tx: s.x, ty: s.y, air: s.flying, src: b.uid, tgt: s.id, tgtU: true });
        }
      }
      if (df.special === 'chain') {
        let prev = tg; const hit = new Set([tg.id]);
        for (let i = 0; i < 2; i++) {
          let nb: SU | null = null, nd = 2.2;
          for (const u of this.units) {
            if (u.dead || u.side !== 0 || hit.has(u.id) || !this.canHitUnit(df, u)) continue;
            const d = dist(u.x, u.y, prev.x, prev.y);
            if (d < nd) { nd = d; nb = u; }
          }
          if (!nb) break;
          hit.add(nb.id);
          this.hitU(nb, dmg * 0.6);
          this.events.push({ e: 'shot', k: 'zap', sx: prev.x, sy: prev.y, tx: nb.x, ty: nb.y, air: nb.flying, src: b.uid, tgt: nb.id, tgtU: true });
          prev = nb;
        }
      }
    }
  }

  traps() {
    for (const b of this.buildings) {
      if (b.dead || !b.trap || !b.def) continue;
      let trig = false;
      for (const u of this.units) if (!u.dead && u.side === 0 && !u.flying && dist(u.x, u.y, b.cx, b.cy) <= b.def.range) { trig = true; break; }
      if (!trig) continue;
      for (const u of this.units) if (!u.dead && u.side === 0 && !u.flying && dist(u.x, u.y, b.cx, b.cy) <= (b.def.splash ?? 2)) this.hitU(u, b.dmg);
      this.events.push({ e: 'boom', x: b.cx, y: b.cy, r: b.def.splash ?? 2, k: 'mine' });
      this.destroyB(b);
    }
  }

  get pct() { return this.totalCount ? Math.floor((100 * this.destroyed) / this.totalCount) : 0; }
  get stars() {
    const p = this.pct;
    return (p >= 50 ? 1 : 0) + (this.coreDestroyed ? 1 : 0) + (p >= 100 ? 1 : 0);
  }
  get timeLeft() { return Math.max(0, (BATTLE_TICKS - this.tick) / TPS); }

  hasDeployables() {
    const r = this.remaining;
    for (const k in r.troops) if (r.troops[k] > 0) return true;
    for (const k in r.squads) if (r.squads[k] > 0) return true;
    return r.heroes.size > 0;
  }

  checkEnd() {
    if (this.tick >= BATTLE_TICKS) return this.end();
    if (this.totalCount > 0 && this.destroyed >= this.totalCount) return this.end();
    if (this.deployedAny && !this.hasDeployables()) {
      const alive = this.units.some(u => !u.dead && u.side === 0 && u.pref !== 'none' && u.pref !== 'heal' && u.cls !== 'pet');
      if (!alive) this.end();
    }
  }
  end() { this.ended = true; }

  result(): BattleResult {
    return {
      stars: this.stars, pct: this.pct, loot: { gold: Math.floor(this.loot.gold), plasma: Math.floor(this.loot.plasma), dark: Math.floor(this.loot.dark) },
      coreDestroyed: this.coreDestroyed, used: this.used, heroesUsed: this.heroesUsed, abilities: this.abilities, ticks: this.tick,
    };
  }
}

export function runBattle(setup: BattleSetup, events: InputEv[], maxEvents = 3000): { result: BattleResult; log: InputEv[] } {
  const b = new Battle(setup);
  const evs = events.slice(0, maxEvents).map(e => ({ ...e })).sort((p, q) => p.t - q.t);
  for (const e of evs) b.input(e);
  let guard = 0;
  while (!b.ended && guard++ < BATTLE_TICKS + 10) b.step();
  return { result: b.result(), log: b.log };
}
