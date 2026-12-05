// ============================================================================
// Player state + every village action. The client applies actions instantly
// (optimistic UI); the server applies the same function and is the authority.
// ============================================================================
import {
  BUILDINGS, UNITS, SPELLS, HEROES, EQUIPMENT, PETS, GUARDIANS, SQUADS, ITEMS, SKINS, RES,
  MAP, EDGE, DAY, MAX_CORE, MAX_HEROES_IN_BATTLE, JOURNEY_UNLOCK, JOURNEY_MILESTONES, JOURNEY_QUESTS,
  SEASON_TIERS, SEASON_POINTS_PER_TIER, FROSTFALL, FROST_SHOP, STAR_BONUS_STARS,
  bCost, bTime, reqCore, maxCount, prodRate, prodCap, storeCap, coreStoreCap, campHousing,
  researchCost, researchTime, spellCap, heroCap, heroCost, heroTime, eqCap, eqCost, petCap, petCost, petTime,
  guardianSlots, squadLevel, starBonus, openAlloyChest, frostfallUnlocked, isDecember, xpLevelOf,
} from './data.ts';
import type { ResKey, Cost, Reward } from './data.ts';
import type { VillageSnap, ArmySnap, Loot } from './sim.ts';
import { OFFERS, SCENERIES, AURAS, TRADER_CORE, FANCY_CORE, periodOf, sectionOffers, newShopState, refreshShop } from './shop.ts';
import type { ShopState, Offer } from './shop.ts';

export interface Bld { u: number; t: string; l: number; x: number; y: number; c?: number }
export interface Job { id: number; k: 'b' | 'h' | 'r' | 'p'; tgt: string; to: number; start: number; end: number }
export interface Item { id: string; at: number }
export interface Boost { k: string; until: number }
export interface Army { troops: Record<string, number>; spells: Record<string, number>; squads: Record<string, number>; heroes: string[] }
export interface HeroState { l: number; eq: string[]; pet?: string; skin?: string }
export interface Layout { name: string; pos: { u: number; x: number; y: number }[] }
export interface PlayerState {
  v: number; name: string; created: number;
  res: Record<ResKey, number>;
  b: Bld[]; nextUid: number; jobs: Job[]; nextJob: number;
  heroes: Record<string, HeroState>; equip: Record<string, number>; pets: Record<string, number>;
  research: Record<string, number>;
  army: Army; coreTroop: string; guardians: { t: string; x: number; y: number }[];
  trophies: number; best: number; xp: number; shieldUntil: number;
  stats: Record<string, number>;
  starDay: number; starsToday: number; starClaimed: number;
  journey: { m: number[]; q: string[] };
  items: Item[]; boosts: Boost[];
  season: { id: string; pts: number; claimed: number[] };
  skins: string[]; frostfall: string[];
  layouts: (Layout | null)[];
  alliance: string | null;
  // shop & cosmetics
  shop: ShopState;
  decos: Record<string, number>;   // decorations owned (placed + in storage)
  sceneries: string[]; scenery: string;
  auras: string[]; aura: string | null;
}

export type Action =
  | { type: 'build'; t: string; x: number; y: number }
  | { type: 'upgrade'; u: number }
  | { type: 'move'; u: number; x: number; y: number }
  | { type: 'collect'; u: number }
  | { type: 'collectAll' }
  | { type: 'finish'; job: number }
  | { type: 'heroUp'; hero: string }
  | { type: 'research'; id: string }
  | { type: 'petUp'; id: string }
  | { type: 'eqUp'; id: string }
  | { type: 'equip'; hero: string; eq: string[] }
  | { type: 'setPet'; hero: string; pet: string | null }
  | { type: 'setSkin'; hero: string; skin: string | null }
  | { type: 'army'; army: Army }
  | { type: 'coreTroop'; t: string }
  | { type: 'guardians'; list: { t: string; x: number; y: number }[] }
  | { type: 'merge' }
  | { type: 'starBonus' }
  | { type: 'journeyM'; i: number }
  | { type: 'journeyQ'; id: string }
  | { type: 'useItem'; i: number }
  | { type: 'buyItem'; id: string }
  | { type: 'season'; tier: number }
  | { type: 'frostfall'; id: string }
  | { type: 'frostShop'; id: string }
  | { type: 'buyEquip'; id: string }
  | { type: 'gemUpgrade'; u: number }
  | { type: 'shopBuy'; id: string }
  | { type: 'setScenery'; id: string }
  | { type: 'setAura'; id: string | null }
  | { type: 'saveLayout'; slot: number; name: string }
  | { type: 'applyLayout'; slot: number }
  | { type: 'importLayout'; layout: { t: string; x: number; y: number }[] }
  | { type: 'fill'; res: 'gold' | 'plasma' | 'dark' };

export const CORE_TROOPS = ['scrapper', 'gunner', 'arcMage'];
export const dayNum = (now: number) => Math.floor(now / DAY);
export const seasonId = (now: number) => { const d = new Date(now); return `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}`; };

function fail(msg: string): never { throw new Error(msg); }

// ---------------------------------------------------------------- queries
export function coreLevel(s: PlayerState) { return s.b.find(b => b.t === 'core')?.l || 1; }
export function bLevel(s: PlayerState, t: string) { let m = 0; for (const b of s.b) if (b.t === t && b.l > m) m = b.l; return m; }
export function countOf(s: PlayerState, t: string) { return s.b.filter(b => b.t === t).length; }
export function builders(s: PlayerState) { return s.b.filter(b => b.t === 'builderHut' && b.l >= 1).length; }
export function busyBuilders(s: PlayerState) { return s.jobs.filter(j => j.k === 'b' || j.k === 'h').length; }
export function jobFor(s: PlayerState, k: Job['k'], tgt: string | number) { return s.jobs.find(j => j.k === k && j.tgt === String(tgt)); }
export function cap(s: PlayerState, r: ResKey): number {
  if (r !== 'gold' && r !== 'plasma' && r !== 'dark') return Infinity;
  let c = coreStoreCap(coreLevel(s), r);
  for (const b of s.b) { const st = BUILDINGS[b.t].store; if (st && st.res === r && b.l >= 1) c += storeCap(b.t, b.l); }
  return c;
}
export function campCap(s: PlayerState) { let c = 0; for (const b of s.b) if (b.t === 'armyCamp' && b.l >= 1) c += campHousing(b.l); return c; }
export function armyHousing(a: Army) {
  let h = 0;
  for (const k in a.troops) h += (UNITS[k]?.housing ?? 0) * (a.troops[k] || 0);
  for (const k in a.squads) h += (SQUADS[k]?.housing ?? 0) * (a.squads[k] || 0);
  return h;
}
export function armySpells(a: Army) { let n = 0; for (const k in a.spells) n += (SPELLS[k]?.slots ?? 0) * (a.spells[k] || 0); return n; }
export function troopUnlocked(s: PlayerState, id: string, now: number) {
  const u = UNITS[id];
  if (!u || !u.trainable) return false;
  const bar = bLevel(s, 'barracks');
  if (id === 'cryoWalker' && isDecember(now) && bar >= 6) return true; // December Cryo Walker event
  return bar >= u.unlock;
}
export function trainCost(id: string, now: number): Cost {
  const c = { ...UNITS[id].cost };
  if (id === 'cryoWalker' && isDecember(now)) c.plasma = Math.round((c.plasma ?? 0) / 2);
  return c;
}
export function combinedHeroLevels(s: PlayerState) { let n = 0; for (const k in s.heroes) n += s.heroes[k].l; return n; }
export function stat(s: PlayerState, name: string) { return name === 'heroLevels' ? combinedHeroLevels(s) : s.stats[name] || 0; }
export function xpLevel(s: PlayerState) { return xpLevelOf(s.xp).level; }
export function collectable(b: Bld, now: number) {
  const p = BUILDINGS[b.t].prod;
  if (!p || b.l < 1) return 0;
  return Math.max(0, Math.min(prodCap(b.t, b.l), (prodRate(b.t, b.l) * (now - (b.c ?? now))) / 3600000));
}
export function gemCost(sec: number) { return Math.max(1, Math.ceil(sec / 60)); }
/** Gems for any resources you are short of, at the same rates as filling storage. */
export function gemsForShortfall(s: PlayerState, c: Cost) {
  let g = 0;
  for (const r of ['gold', 'plasma', 'dark'] as const) {
    const short = Math.max(0, (c[r] ?? 0) - Math.floor(s.res[r]));
    if (short) g += Math.ceil(short / (r === 'dark' ? 10 : 400));
  }
  return g;
}
/** Gems to upgrade a building instantly: the build time plus any missing resources. */
export function gemRushCost(s: PlayerState, b: Bld) {
  const to = b.l + 1, t = bTime(b.t, to), c = bCost(b.t, to);
  return (t > 0 ? gemCost(t) : 0) + gemsForShortfall(s, c) + (c.gems ?? 0);
}
export function canPay(s: PlayerState, c: Cost) { for (const k in c) if ((s.res[k as ResKey] ?? 0) < (c as any)[k]) return false; return true; }
export function pay(s: PlayerState, c: Cost) {
  for (const k in c) if ((s.res[k as ResKey] ?? 0) < (c as any)[k]) fail(`Not enough ${RES[k as ResKey].name}`);
  for (const k in c) s.res[k as ResKey] -= (c as any)[k];
}
export function gain(s: PlayerState, c: Cost) {
  for (const k in c) {
    const r = k as ResKey;
    s.res[r] = Math.min(cap(s, r), (s.res[r] ?? 0) + Math.max(0, (c as any)[k] || 0));
    if (!isFinite(s.res[r])) s.res[r] = 0;
  }
}
export function hasBoost(s: PlayerState, k: string, now: number) { return s.boosts.some(b => b.k === k && b.until > now); }

export function areaFree(s: PlayerState, x: number, y: number, size: number, ignore?: number, overrides?: Map<number, { x: number; y: number }>) {
  if (x < EDGE || y < EDGE || x + size > MAP - EDGE || y + size > MAP - EDGE) return false;
  for (const b of s.b) {
    if (b.u === ignore) continue;
    const p = overrides?.get(b.u) ?? b;
    const bs = BUILDINGS[b.t].size;
    if (x < p.x + bs && x + size > p.x && y < p.y + bs && y + size > p.y) return false;
  }
  return true;
}
export function buildingAt(s: PlayerState, x: number, y: number): Bld | undefined {
  for (const b of s.b) { const z = BUILDINGS[b.t].size; if (x >= b.x && x < b.x + z && y >= b.y && y < b.y + z) return b; }
  return undefined;
}

// ---------------------------------------------------------------- lifecycle
export function newPlayer(name: string, now: number, rich = false): PlayerState {
  const s: PlayerState = {
    v: 1, name, created: now,
    res: { gold: 5000, plasma: 5000, dark: 0, gems: 500, alloy: 0, flux: 0, starshard: 0, credits: 0, frost: 0 },
    b: [], nextUid: 1, jobs: [], nextJob: 1, heroes: {}, equip: {}, pets: {},
    research: { scrapper: 1, gunner: 1 },
    army: { troops: { scrapper: 10, gunner: 10 }, spells: {}, squads: {}, heroes: [] },
    coreTroop: 'scrapper', guardians: [], trophies: 0, best: 0, xp: 0, shieldUntil: 0,
    stats: {}, starDay: dayNum(now), starsToday: 0, starClaimed: 0, journey: { m: [], q: [] },
    items: [{ id: 'battleBattery', at: now }, { id: 'alloyChest', at: now }], boosts: [],
    season: { id: seasonId(now), pts: 0, claimed: [] }, skins: [], frostfall: [], layouts: [null, null, null], alliance: null,
    shop: newShopState(now), decos: {}, sceneries: ['tropical'], scenery: 'tropical', auras: [], aura: null,
  };
  const add = (t: string, x: number, y: number) => s.b.push({ u: s.nextUid++, t, l: 1, x, y, c: now });
  add('core', 23, 23);
  add('goldStorage', 19, 24); add('plasmaStorage', 28, 24);
  add('goldMine', 18, 19); add('plasmaPump', 29, 19);
  add('builderHut', 26, 20); add('builderHut', 21, 28);
  add('armyCamp', 15, 29); add('barracks', 30, 29); add('autocannon', 23, 19);
  if (rich) {
    s.res = { gold: 9e6, plasma: 9e6, dark: 2e5, gems: 100000, alloy: 50000, flux: 2000, starshard: 300, credits: 0, frost: 2000 };
    s.res.gold = Math.min(s.res.gold, cap(s, 'gold')); s.res.plasma = Math.min(s.res.plasma, cap(s, 'plasma'));
  }
  return s;
}

/** Brings a saved state up to date: finishes jobs, unlocks robots, resets dailies. */
export function tickState(s: PlayerState, now: number) {
  // fill in fields added after a save was created
  s.shop ??= newShopState(now); s.decos ??= {}; s.sceneries ??= ['tropical']; s.scenery ??= 'tropical'; s.auras ??= []; s.aura ??= null;
  refreshShop(s.shop, now);
  const done = s.jobs.filter(j => j.end <= now).sort((a, b) => a.end - b.end);
  for (const j of done) completeJob(s, j);
  const core = coreLevel(s);
  if (bLevel(s, 'mechHangar') >= 1) {
    for (const id in HEROES) {
      if (core >= HEROES[id].unlock && !s.heroes[id]) {
        const starters = Object.values(EQUIPMENT).filter(e => e.hero === id && e.source === 'starter').map(e => e.id);
        for (const e of starters) s.equip[e] = s.equip[e] || 1;
        s.heroes[id] = { l: 1, eq: starters.slice(0, 2) };
        if (s.army.heroes.length < MAX_HEROES_IN_BATTLE) s.army.heroes.push(id);
      }
    }
  }
  const bay = bLevel(s, 'droneBay');
  for (const id in PETS) if (bay >= PETS[id].unlock && !s.pets[id]) s.pets[id] = 1;
  for (const it of [...s.items]) {
    const d = ITEMS[it.id];
    if (d?.snack && it.at + DAY <= now) {
      s.items.splice(s.items.indexOf(it), 1);
      activateSnack(s, it.id, it.at + DAY);
    }
  }
  s.boosts = s.boosts.filter(b => b.until > now);
  if (dayNum(now) !== s.starDay) { s.starDay = dayNum(now); s.starsToday = 0; s.starClaimed = 0; }
  if (s.season.id !== seasonId(now)) s.season = { id: seasonId(now), pts: 0, claimed: [] };
}

function activateSnack(s: PlayerState, id: string, at: number) {
  const d = ITEMS[id];
  if (id === 'battleBattery') s.boosts.push({ k: 'loot', until: at + (d.dur ?? 0) });
  if (id === 'salvageBattery') s.boosts.push({ k: 'starx2', until: at + (d.dur ?? 0) });
}

function completeJob(s: PlayerState, j: Job) {
  s.jobs = s.jobs.filter(x => x !== j);
  const sec = (j.end - j.start) / 1000;
  s.xp += Math.floor(Math.sqrt(Math.max(0, sec))) + 1;
  if (j.k === 'b') {
    const b = s.b.find(x => x.u === Number(j.tgt));
    if (b) { b.l = j.to; if (BUILDINGS[b.t].prod) b.c = j.end; }
  } else if (j.k === 'h') {
    if (s.heroes[j.tgt]) s.heroes[j.tgt].l = j.to;
    s.stats.heroUpgrades = (s.stats.heroUpgrades || 0) + 1;
  } else if (j.k === 'r') s.research[j.tgt] = j.to;
  else if (j.k === 'p') s.pets[j.tgt] = j.to;
}

function startJob(s: PlayerState, k: Job['k'], tgt: string, to: number, sec: number, now: number) {
  s.jobs.push({ id: s.nextJob++, k, tgt, to, start: now, end: now + sec * 1000 });
}
function needBuilder(s: PlayerState) { if (busyBuilders(s) >= builders(s)) fail('All builders are busy'); }

export function giveReward(s: PlayerState, r: Reward, now: number) {
  if (r.res) {
    const capped: Cost = {}, free: Cost = {};
    for (const k in r.res) (['gold', 'plasma', 'dark'].includes(k) ? capped : free)[k as ResKey] = (r.res as any)[k];
    gain(s, capped);
    for (const k in free) s.res[k as ResKey] = (s.res[k as ResKey] || 0) + (free as any)[k];
  }
  if (r.items) for (const id in r.items) for (let i = 0; i < r.items[id]; i++) s.items.push({ id, at: now });
  for (const k of [r.skin, ...(r.skins ?? [])]) if (k && !s.skins.includes(k)) s.skins.push(k);
  if (r.equip) { if (s.equip[r.equip]) s.res.alloy += 500; else s.equip[r.equip] = 1; }
  if (r.deco) for (const id in r.deco) s.decos[id] = (s.decos[id] || 0) + r.deco[id];
  if (r.scenery && !s.sceneries.includes(r.scenery)) s.sceneries.push(r.scenery);
  if (r.aura && !s.auras.includes(r.aura)) s.auras.push(r.aura);
}

/** Whether an offer is listed now and can be bought, and how many are left this period. */
export function offerStatus(s: PlayerState, o: Offer, now: number): { listed: boolean; ok: boolean; why: string; left: number } {
  const core = coreLevel(s);
  const listed = sectionOffers(o.section, now).some(x => x.id === o.id);
  const bought = s.shop.bought[o.id] || 0;
  const left = o.limit ? Math.max(0, o.limit - bought) : Infinity;
  let why = '';
  if (!listed) why = 'Not on sale right now';
  else if (o.section === 'trader' && core < TRADER_CORE) why = `The Trader arrives at Command Core ${TRADER_CORE}`;
  else if (o.section === 'fancy' && core < FANCY_CORE) why = `The Fancy Shop opens at Command Core ${FANCY_CORE}`;
  else if (o.gemCore && core < o.gemCore) why = `Gem offers unlock at Command Core ${o.gemCore}`;
  else if (o.unlock && core < o.unlock) why = `Requires Command Core ${o.unlock}`;
  else if (left <= 0) why = periodOf(o) === 'day' ? 'Sold out until tomorrow' : periodOf(o) === 'week' ? 'Sold out until Tuesday' : periodOf(o) === 'month' ? 'Sold out until next month' : 'Already bought';
  else {
    const r = o.reward, onlyCosmetic = !r.res && !r.items && !r.deco && !r.equip;
    if (onlyCosmetic && (!r.scenery || s.sceneries.includes(r.scenery)) && (!r.aura || s.auras.includes(r.aura)) && (!r.skin || s.skins.includes(r.skin)) && (r.skins ?? []).every(k => s.skins.includes(k))) why = 'Already owned';
    else if (!canPay(s, o.price)) why = 'Not enough ' + Object.keys(o.price).filter(k => (s.res[k as ResKey] ?? 0) < (o.price as any)[k]).map(k => RES[k as ResKey].name).join(' and ');
  }
  return { listed, ok: !why, why, left };
}

// ---------------------------------------------------------------- actions
export function applyAction(s: PlayerState, a: Action, now: number, rand: () => number = Math.random): string | void {
  tickState(s, now);
  const core = coreLevel(s);
  switch (a.type) {
    case 'build': {
      const d = BUILDINGS[a.t];
      if (!d || d.mergeOnly) fail('Cannot build that');
      if (core < d.unlock) fail(`Requires Command Core ${d.unlock}`);
      const n = countOf(s, a.t);
      if (d.cat === 'deco') { if (n >= (s.decos[a.t] || 0)) fail('Buy this decoration in the Shop first'); }
      else if (n >= maxCount(a.t, core)) fail('Upgrade your Command Core to build more');
      if (!Number.isInteger(a.x) || !Number.isInteger(a.y) || !areaFree(s, a.x, a.y, d.size)) fail('Not enough space there');
      const t = bTime(a.t, 1);
      if (t > 0) needBuilder(s);
      pay(s, bCost(a.t, 1, n));
      const b: Bld = { u: s.nextUid++, t: a.t, l: t > 0 ? 0 : 1, x: a.x, y: a.y, c: now };
      s.b.push(b);
      if (t > 0) startJob(s, 'b', String(b.u), 1, t, now); else s.xp += 1;
      return;
    }
    case 'upgrade': {
      const b = s.b.find(x => x.u === a.u);
      if (!b || b.l < 1) fail('Building not ready');
      const d = BUILDINGS[b.t];
      if (jobFor(s, 'b', b.u)) fail('Already upgrading');
      if (b.l >= d.max) fail('Already at max level');
      if (b.t === 'core' && b.l >= MAX_CORE) fail('Already at max level');
      if (reqCore(b.t, b.l + 1) > core) fail(`Requires Command Core ${reqCore(b.t, b.l + 1)}`);
      const t = bTime(b.t, b.l + 1);
      if (t > 0) needBuilder(s);
      pay(s, bCost(b.t, b.l + 1));
      if (d.prod) { const amt = collectable(b, now); gain(s, { [d.prod.res]: amt }); }
      if (t > 0) { startJob(s, 'b', String(b.u), b.l + 1, t, now); if (d.prod) b.c = now + t * 1000; }
      else { b.l++; s.xp += 1; }
      return;
    }
    case 'gemUpgrade': {
      // gem rush: no builder needed, gems cover the build time and any missing resources
      const b = s.b.find(x => x.u === a.u);
      if (!b || b.l < 1) fail('Building not ready');
      const d = BUILDINGS[b.t];
      if (jobFor(s, 'b', b.u)) fail('Already upgrading');
      if (b.l >= d.max || (b.t === 'core' && b.l >= MAX_CORE)) fail('Already at max level');
      if (reqCore(b.t, b.l + 1) > core) fail(`Requires Command Core ${reqCore(b.t, b.l + 1)}`);
      const to = b.l + 1, c = bCost(b.t, to), t = bTime(b.t, to);
      const other: Cost = {};
      for (const k in c) if (!['gold', 'plasma', 'dark', 'gems'].includes(k)) (other as any)[k] = (c as any)[k];
      const gems = gemRushCost(s, b);
      if (!canPay(s, { ...other, gems })) fail(`Needs ${gems} gems`);
      pay(s, { ...other, gems });
      for (const r of ['gold', 'plasma', 'dark'] as const) if (c[r]) s.res[r] = Math.max(0, s.res[r] - c[r]!);
      if (d.prod) gain(s, { [d.prod.res]: collectable(b, now) });
      b.l = to;
      if (d.prod) b.c = now;
      s.xp += Math.floor(Math.sqrt(t)) + 1;
      s.stats.gemRushes = (s.stats.gemRushes || 0) + 1;
      tickState(s, now);
      return; // the client shows its own toast (one for "Rush all", not one per building)
    }
    case 'shopBuy': {
      const o = OFFERS[a.id];
      if (!o) fail('Unknown offer');
      const st = offerStatus(s, o, now);
      if (!st.ok) fail(st.why);
      pay(s, o.price);
      if (o.limit) s.shop.bought[o.id] = (s.shop.bought[o.id] || 0) + 1;
      giveReward(s, o.reward, now);
      s.stats.shopBuys = (s.stats.shopBuys || 0) + 1;
      return `Bought ${o.name}!`;
    }
    case 'setScenery': {
      if (!SCENERIES[a.id] || !s.sceneries.includes(a.id)) fail('You do not own that scenery');
      s.scenery = a.id;
      return;
    }
    case 'setAura': {
      if (a.id !== null && (!AURAS[a.id] || !s.auras.includes(a.id))) fail('You do not own that effect');
      s.aura = a.id;
      return;
    }
    case 'move': {
      const b = s.b.find(x => x.u === a.u);
      if (!b) fail('No such building');
      if (!Number.isInteger(a.x) || !Number.isInteger(a.y) || !areaFree(s, a.x, a.y, BUILDINGS[b.t].size, b.u)) fail('Not enough space there');
      b.x = a.x; b.y = a.y;
      return;
    }
    case 'collect':
    case 'collectAll': {
      const list = a.type === 'collect' ? s.b.filter(x => x.u === a.u) : s.b.filter(x => BUILDINGS[x.t].prod);
      let any = false;
      for (const b of list) {
        const p = BUILDINGS[b.t].prod;
        if (!p || jobFor(s, 'b', b.u)) continue;
        const amt = Math.floor(collectable(b, now));
        if (amt <= 0) continue;
        const room = Math.floor(cap(s, p.res) - s.res[p.res]);
        const take = Math.max(0, Math.min(amt, room));
        if (take <= 0) continue;
        s.res[p.res] += take;
        b.c = take < amt ? now - ((amt - take) / prodRate(b.t, b.l)) * 3600000 : now;
        any = true;
      }
      if (!any && a.type === 'collect') fail('Storage is full');
      return;
    }
    case 'finish': {
      const j = s.jobs.find(x => x.id === a.job);
      if (!j) fail('Nothing to finish');
      pay(s, { gems: gemCost((j.end - now) / 1000) });
      j.end = now;
      completeJob(s, j);
      tickState(s, now);
      return;
    }
    case 'heroUp': {
      const h = s.heroes[a.hero];
      if (!h) fail('Robot not unlocked');
      if (jobFor(s, 'h', a.hero)) fail('Already upgrading');
      const to = h.l + 1;
      if (to > heroCap(a.hero, core)) fail('Upgrade your Command Core first');
      needBuilder(s);
      pay(s, heroCost(a.hero, to));
      startJob(s, 'h', a.hero, to, heroTime(to), now);
      return;
    }
    case 'research': {
      const lab = bLevel(s, 'lab');
      if (lab < 1) fail('Build a Research Lab first');
      if (s.jobs.some(j => j.k === 'r')) fail('The lab is busy');
      const isUnit = !!UNITS[a.id];
      const max = isUnit ? UNITS[a.id].max : SPELLS[a.id]?.max;
      if (!max) fail('Unknown research');
      if (isUnit && !troopUnlocked(s, a.id, now)) fail('Unlock this troop first');
      if (!isUnit && core < SPELLS[a.id].unlock) fail('Unlock this spell first');
      const to = (s.research[a.id] || 1) + 1;
      if (to > max) fail('Already at max level');
      if (lab < to - 1) fail(`Requires Research Lab level ${to - 1}`);
      pay(s, researchCost(a.id, to));
      startJob(s, 'r', a.id, to, researchTime(to), now);
      return;
    }
    case 'petUp': {
      const bay = bLevel(s, 'droneBay');
      if (!s.pets[a.id]) fail('Pet not unlocked');
      if (s.jobs.some(j => j.k === 'p')) fail('The Drone Bay is busy');
      const to = s.pets[a.id] + 1;
      if (to > petCap(bay)) fail('Upgrade your Drone Bay first');
      pay(s, petCost(to));
      startJob(s, 'p', a.id, to, petTime(to), now);
      return;
    }
    case 'eqUp': {
      const forge = bLevel(s, 'forge');
      const ed = EQUIPMENT[a.id];
      if (!ed || !s.equip[a.id]) fail('You do not own that equipment');
      if (forge < 1) fail('Build an Equipment Forge first');
      const to = s.equip[a.id] + 1;
      if (to > eqCap(forge, ed.rarity)) fail('Upgrade your Forge or this item is maxed');
      pay(s, eqCost(a.id, to));
      s.equip[a.id] = to;
      s.stats.equipUpgrades = (s.stats.equipUpgrades || 0) + 1;
      return;
    }
    case 'equip': {
      const h = s.heroes[a.hero];
      if (!h) fail('Robot not unlocked');
      const list = [...new Set(a.eq)].slice(0, 2);
      for (const e of list) if (!s.equip[e] || EQUIPMENT[e]?.hero !== a.hero) fail('Invalid equipment');
      h.eq = list;
      return;
    }
    case 'setPet': {
      const h = s.heroes[a.hero];
      if (!h) fail('Robot not unlocked');
      if (a.pet && !s.pets[a.pet]) fail('Pet not unlocked');
      for (const k in s.heroes) if (a.pet && s.heroes[k].pet === a.pet) delete s.heroes[k].pet;
      if (a.pet) h.pet = a.pet; else delete h.pet;
      return;
    }
    case 'setSkin': {
      const h = s.heroes[a.hero];
      if (!h) fail('Robot not unlocked');
      if (a.skin && (!s.skins.includes(a.skin) || SKINS[a.skin].hero !== a.hero)) fail('Skin not owned');
      if (a.skin) h.skin = a.skin; else delete h.skin;
      return;
    }
    case 'army': {
      const ar = a.army;
      const clean: Army = { troops: {}, spells: {}, squads: {}, heroes: [] };
      for (const k in ar.troops || {}) {
        const n = Math.floor(ar.troops[k] || 0);
        if (n <= 0) continue;
        if (!troopUnlocked(s, k, now)) fail(`${UNITS[k]?.name ?? k} is locked`);
        clean.troops[k] = n;
      }
      for (const k in ar.squads || {}) {
        const n = Math.floor(ar.squads[k] || 0);
        if (n <= 0) continue;
        if (!SQUADS[k] || bLevel(s, 'squadFoundry') < 1 || core < SQUADS[k].unlock) fail('Squad locked');
        clean.squads[k] = n;
      }
      for (const k in ar.spells || {}) {
        const n = Math.floor(ar.spells[k] || 0);
        if (n <= 0) continue;
        if (!SPELLS[k] || core < SPELLS[k].unlock) fail('Spell locked');
        clean.spells[k] = n;
      }
      for (const h of ar.heroes || []) if (s.heroes[h] && !clean.heroes.includes(h)) clean.heroes.push(h);
      if (clean.heroes.length > MAX_HEROES_IN_BATTLE) fail(`Up to ${MAX_HEROES_IN_BATTLE} robots per battle`);
      if (armyHousing(clean) > campCap(s)) fail('Not enough army camp space');
      if (armySpells(clean) > spellCap(core)) fail('Not enough spell capacity');
      s.army = clean;
      return;
    }
    case 'coreTroop': {
      if (!CORE_TROOPS.includes(a.t) || !troopUnlocked(s, a.t, now)) fail('Troop not available');
      s.coreTroop = a.t;
      return;
    }
    case 'guardians': {
      const lvl = bLevel(s, 'sentinelBay');
      if (lvl < 1) fail('Build the Sentinel Bay first');
      if (a.list.length > guardianSlots(lvl)) fail('Not enough guardian slots');
      const seen = new Set<string>();
      for (const g of a.list) {
        if (!GUARDIANS[g.t] || GUARDIANS[g.t].unlock > lvl) fail('Guardian locked');
        if (!Number.isInteger(g.x) || !Number.isInteger(g.y) || g.x < EDGE || g.y < EDGE || g.x >= MAP - EDGE || g.y >= MAP - EDGE) fail('Invalid spot');
        if (buildingAt(s, g.x, g.y)) fail('Guardians must stand on open ground');
        const k = `${g.x},${g.y}`; if (seen.has(k)) fail('Two guardians on one tile'); seen.add(k);
      }
      s.guardians = a.list.map(g => ({ t: g.t, x: g.x, y: g.y }));
      return;
    }
    case 'merge': {
      if (core < BUILDINGS.rocketSpire.unlock) fail('Requires Command Core 16');
      if (countOf(s, 'rocketSpire') >= maxCount('rocketSpire', core)) fail('No more Rocket Spires allowed');
      const gt = s.b.find(b => b.t === 'gunnerTower' && b.l >= BUILDINGS.gunnerTower.max && !jobFor(s, 'b', b.u));
      const sc = s.b.find(b => b.t === 'scatterCannon' && b.l >= BUILDINGS.scatterCannon.max && !jobFor(s, 'b', b.u));
      if (!gt || !sc) fail('Needs a max-level Gunner Tower and a max-level Scatter Cannon');
      needBuilder(s);
      pay(s, bCost('rocketSpire', 1));
      s.b = s.b.filter(b => b !== gt && b !== sc);
      const nb: Bld = { u: s.nextUid++, t: 'rocketSpire', l: 0, x: gt.x, y: gt.y };
      s.b.push(nb);
      startJob(s, 'b', String(nb.u), 1, bTime('rocketSpire', 1), now);
      return;
    }
    case 'starBonus': {
      if (s.starsToday < STAR_BONUS_STARS) fail(`Earn ${STAR_BONUS_STARS} stars in multiplayer battles first`);
      if (s.starClaimed) fail('Already claimed today');
      const r = starBonus(core);
      const dbl = s.boosts.find(b => b.k === 'starx2' && b.until > now);
      if (dbl) { for (const k in r) (r as any)[k] *= 2; s.boosts = s.boosts.filter(b => b !== dbl); }
      giveReward(s, { res: r }, now);
      s.starClaimed = 1;
      s.season.pts += 50;
      return dbl ? 'Star Bonus doubled by your Salvage Battery!' : 'Star Bonus collected!';
    }
    case 'journeyM': {
      if (core < JOURNEY_UNLOCK) fail(`Mech Journey unlocks at Command Core ${JOURNEY_UNLOCK}`);
      const m = JOURNEY_MILESTONES[a.i];
      if (!m || s.journey.m.includes(a.i)) fail('Not available');
      if (combinedHeroLevels(s) < m.levels) fail('Not enough combined robot levels');
      s.journey.m.push(a.i);
      giveReward(s, m.reward, now);
      return;
    }
    case 'journeyQ': {
      if (core < JOURNEY_UNLOCK) fail(`Mech Journey unlocks at Command Core ${JOURNEY_UNLOCK}`);
      const q = JOURNEY_QUESTS.find(x => x.id === a.id);
      if (!q || s.journey.q.includes(a.id)) fail('Not available');
      if (stat(s, q.stat) < q.goal) fail('Quest not complete yet');
      s.journey.q.push(a.id);
      s.season.pts += 50;
      giveReward(s, q.reward, now);
      return;
    }
    case 'useItem': {
      const it = s.items[a.i];
      if (!it) fail('No such item');
      s.items.splice(a.i, 1);
      if (it.id === 'overclockChip') { for (const j of s.jobs) if (j.k === 'b' || j.k === 'h') j.end -= 3600000; }
      else if (it.id === 'labAccelerator') { for (const j of s.jobs) if (j.k === 'r' || j.k === 'p') j.end -= 3600000; }
      else if (it.id === 'instantBlueprint') {
        const j = s.jobs.filter(x => x.k === 'b' || x.k === 'h').sort((p, q) => q.end - p.end)[0];
        if (!j) { s.items.splice(a.i, 0, it); fail('No builder job to finish'); }
        j.end = now;
      } else if (it.id === 'alloyChest') {
        const c = openAlloyChest(core, rand(), rand());
        giveReward(s, { res: c }, now);
        tickState(s, now);
        return `Chest opened: ${Object.entries(c).map(([k, v]) => `${v} ${RES[k as ResKey].name}`).join(', ')}`;
      } else if (ITEMS[it.id]?.snack) activateSnack(s, it.id, now);
      tickState(s, now);
      return `${ITEMS[it.id]?.name ?? 'Item'} used`;
    }
    case 'buyItem': {
      const d = ITEMS[a.id];
      if (!d) fail('Unknown item');
      pay(s, { gems: d.gems });
      s.items.push({ id: a.id, at: now });
      return;
    }
    case 'season': {
      const r = SEASON_TIERS[a.tier];
      if (!r || s.season.claimed.includes(a.tier)) fail('Not available');
      if (s.season.pts < (a.tier + 1) * SEASON_POINTS_PER_TIER) fail('Earn more season points first');
      s.season.claimed.push(a.tier);
      giveReward(s, r, now);
      return;
    }
    case 'frostfall': {
      const i = FROSTFALL.findIndex(f => f.id === a.id);
      if (i < 0 || i >= frostfallUnlocked(now)) fail('Not unlocked yet');
      if (s.frostfall.includes(a.id)) fail('Already found');
      s.frostfall.push(a.id);
      giveReward(s, FROSTFALL[i].reward, now);
      return `You found the ${FROSTFALL[i].name}!`;
    }
    case 'frostShop': {
      if (!isDecember(now)) fail('The Frostfall shop is open in December');
      const it = FROST_SHOP.find(x => x.id === a.id);
      if (!it) fail('Unknown offer');
      if (it.reward.equip && s.equip[it.reward.equip]) fail('Already owned');
      if (it.reward.skin && s.skins.includes(it.reward.skin)) fail('Already owned');
      pay(s, { frost: it.price });
      giveReward(s, it.reward, now);
      return;
    }
    case 'buyEquip': {
      const e = EQUIPMENT[a.id];
      if (!e || e.source !== 'gems' || !e.price) fail('Not for sale');
      if (s.equip[a.id]) fail('Already owned');
      if (!s.heroes[e.hero]) fail('Unlock that robot first');
      pay(s, { gems: e.price });
      s.equip[a.id] = 1;
      return;
    }
    case 'saveLayout': {
      if (a.slot < 0 || a.slot > 2) fail('Invalid slot');
      s.layouts[a.slot] = { name: String(a.name || `Layout ${a.slot + 1}`).slice(0, 24), pos: s.b.map(b => ({ u: b.u, x: b.x, y: b.y })) };
      return 'Layout saved';
    }
    case 'applyLayout':
    case 'importLayout': {
      const ov = new Map<number, { x: number; y: number }>();
      if (a.type === 'applyLayout') {
        const L = s.layouts[a.slot];
        if (!L) fail('Empty layout slot');
        for (const p of L.pos) if (s.b.some(b => b.u === p.u)) ov.set(p.u, { x: p.x, y: p.y });
      } else {
        const byType: Record<string, Bld[]> = {};
        for (const b of s.b) (byType[b.t] ||= []).push(b);
        for (const k in byType) byType[k].sort((p, q) => p.u - q.u);
        const idx: Record<string, number> = {};
        for (const p of a.layout.slice(0, 600)) {
          const list = byType[p.t]; if (!list) continue;
          const i = idx[p.t] || 0; if (i >= list.length) continue;
          idx[p.t] = i + 1;
          ov.set(list[i].u, { x: Math.floor(p.x), y: Math.floor(p.y) });
        }
      }
      for (const b of s.b) {
        const p = ov.get(b.u) ?? b;
        if (!areaFree(s, p.x, p.y, BUILDINGS[b.t].size, b.u, ov)) fail('That layout does not fit your current buildings');
      }
      for (const b of s.b) { const p = ov.get(b.u); if (p) { b.x = p.x; b.y = p.y; } }
      s.guardians = s.guardians.filter(g => !buildingAt(s, g.x, g.y));
      return 'Layout applied';
    }
    case 'fill': {
      const r = a.res;
      const missing = Math.floor(cap(s, r) - s.res[r]);
      if (missing <= 0) fail('Storage already full');
      pay(s, { gems: Math.max(1, Math.ceil(missing / (r === 'dark' ? 10 : 400))) });
      s.res[r] += missing;
      return;
    }
  }
  fail('Unknown action');
}

// ---------------------------------------------------------------- battle snapshots
export function villageSnap(s: PlayerState): VillageSnap {
  const sentinel = s.b.find(b => b.t === 'sentinelBay' && b.l >= 1);
  return {
    name: s.name, core: coreLevel(s),
    b: s.b.filter(b => b.l >= 1 && BUILDINGS[b.t].cat !== 'deco').map(b => ({ u: b.u, t: b.t, l: b.l, x: b.x, y: b.y, ...(jobFor(s, 'b', b.u) && BUILDINGS[b.t].def ? { up: 1 } : {}) })),
    guardians: sentinel ? s.guardians.filter(g => !buildingAt(s, g.x, g.y)).slice(0, guardianSlots(sentinel.l)) : [],
    sentinel: sentinel?.l ?? 0, coreTroop: s.coreTroop, research: { ...s.research },
    ...homeGuard(s),
  };
}
/** Robots with the home-guard trait (Sentinel Prime) also defend the base, next to the Mech Hangar. */
function homeGuard(s: PlayerState): { homeHero?: VillageSnap['homeHero'] } {
  const hangar = s.b.find(b => b.t === 'mechHangar' && b.l >= 1);
  if (!hangar) return {};
  const id = Object.keys(s.heroes).find(k => HEROES[k]?.homeGuard);
  if (!id) return {};
  const h = s.heroes[id];
  return { homeHero: { id, l: h.l, eq: h.eq.filter(e => s.equip[e]).map(e => ({ id: e, l: s.equip[e] })), skin: h.skin, x: hangar.x + 2, y: Math.min(MAP - 1, hangar.y + 4.6) } };
}
export function armySnap(s: PlayerState): ArmySnap {
  const heroes = s.army.heroes.filter(h => s.heroes[h]).map(id => {
    const h = s.heroes[id];
    return {
      id, l: h.l, eq: h.eq.filter(e => s.equip[e]).map(e => ({ id: e, l: s.equip[e] })),
      pet: h.pet && s.pets[h.pet] ? { id: h.pet, l: s.pets[h.pet] } : undefined, skin: h.skin,
    };
  });
  return {
    troops: { ...s.army.troops }, spells: { ...s.army.spells }, squads: { ...s.army.squads }, heroes,
    research: { ...s.research }, squadLevel: squadLevel(coreLevel(s), bLevel(s, 'squadFoundry')),
  };
}
/** How much loot each building holds for an attacker. */
export function lootSnap(s: PlayerState, now: number): Record<number, Loot> {
  const out: Record<number, Loot> = {};
  const caps: Record<string, number> = { gold: cap(s, 'gold'), plasma: cap(s, 'plasma'), dark: cap(s, 'dark') };
  const core = coreLevel(s);
  const pctStore = core >= 12 ? 0.12 : 0.2;
  for (const b of s.b) {
    if (b.l < 1) continue;
    const L: Loot = { gold: 0, plasma: 0, dark: 0 };
    const d = BUILDINGS[b.t];
    if (d.store) {
      const r = d.store.res as 'gold' | 'plasma' | 'dark';
      L[r] = Math.floor((s.res[r] * storeCap(b.t, b.l)) / Math.max(1, caps[r]) * (r === 'dark' ? 0.06 : pctStore));
    } else if (d.prod) {
      if (d.prod.res === 'gems') continue; // gems can't be raided
      L[d.prod.res as 'gold' | 'plasma' | 'dark'] = Math.floor(collectable(b, now) * 0.5);
    } else if (b.t === 'core') {
      for (const r of ['gold', 'plasma', 'dark'] as const) L[r] = Math.floor((s.res[r] * coreStoreCap(core, r)) / Math.max(1, caps[r]) * (r === 'dark' ? 0.06 : pctStore));
    } else continue;
    out[b.u] = L;
  }
  return out;
}
/** Removes stolen loot from a defender after a raid. */
export function applyRaidLoss(s: PlayerState, destroyed: number[], loot: Record<number, Loot>, now: number) {
  const lost: Loot = { gold: 0, plasma: 0, dark: 0 };
  for (const uid of destroyed) {
    const b = s.b.find(x => x.u === uid); const L = loot[uid];
    if (!b || !L) continue;
    if (BUILDINGS[b.t].prod) {
      const amt = collectable(b, now);
      const rate = prodRate(b.t, b.l);
      b.c = now - ((amt / 2) / rate) * 3600000;
    } else {
      for (const r of ['gold', 'plasma', 'dark'] as const) { const t = Math.min(s.res[r], L[r]); s.res[r] -= t; lost[r] += t; }
    }
  }
  return lost;
}
