// ============================================================================
// Mech Siege: Jans Edition - game data. Every number used for balance lives here so it can
// be tuned in one place. Shared by the browser client and the Node server.
// ============================================================================

export const MAP = 50;              // tiles per side (includes deploy border)
export const EDGE = 3;              // buildings must be placed inside [EDGE, MAP-EDGE)
export const TICK = 0.1;            // seconds per simulation tick
export const TPS = 10;              // ticks per second
export const BATTLE_SECONDS = 180;
export const BATTLE_TICKS = BATTLE_SECONDS * TPS;
export const PREP_SECONDS = 30;
export const FAST_FORWARD_AFTER = 120; // 4x speed becomes available after this many seconds
export const MAX_CORE = 19;
export const MAX_HEROES_IN_BATTLE = 4;
export const DAY = 86400000;

export type ResKey = 'gold' | 'plasma' | 'dark' | 'gems' | 'alloy' | 'flux' | 'starshard' | 'credits' | 'frost';
export type Cost = Partial<Record<ResKey, number>>;

export const RES: Record<ResKey, { name: string; color: string; short: string }> = {
  gold: { name: 'Gold', color: '#ffd23f', short: 'G' },
  plasma: { name: 'Plasma', color: '#ff4fd8', short: 'P' },
  dark: { name: 'Dark Matter', color: '#9d6bff', short: 'D' },
  gems: { name: 'Gems', color: '#3fe08a', short: '◆' },
  alloy: { name: 'Alloy', color: '#9fd3ff', short: 'A' },
  flux: { name: 'Flux Crystal', color: '#ff9b3f', short: 'F' },
  starshard: { name: 'Starshard', color: '#fff27a', short: '★' },
  credits: { name: 'Citadel Credits', color: '#e0b060', short: 'C' },
  frost: { name: 'Frost Tokens', color: '#bdf3ff', short: '❄' },
};

// ---------------------------------------------------------------- buildings
export type BCat = 'defense' | 'resource' | 'army' | 'other' | 'wall' | 'trap' | 'deco';
export interface DefStats {
  range: number; min?: number; dmg: number; rate: number;
  targets: 'ground' | 'air' | 'both'; splash?: number; kind: string;
  special?: 'percent' | 'rockets' | 'chain' | 'mine';
}
export interface BuildingDef {
  id: string; name: string; desc: string; size: number; cat: BCat;
  unlock: number; max: number; counts: [number, number][];
  hp: number; cost: Cost; time: number;
  hpG?: number; costG?: number; timeG?: number; dmgG?: number;
  def?: DefStats;
  prod?: { res: ResKey; rate: number; cap: number };
  store?: { res: ResKey; cap: number };
  free?: boolean; mergeOnly?: boolean;
}

const ONE: [number, number][] = [[1, 1]];

export const BUILDINGS: Record<string, BuildingDef> = {
  core: {
    id: 'core', name: 'Command Core', size: 4, cat: 'other', unlock: 1, max: 19, counts: ONE,
    desc: 'The heart of your outpost. Upgrading it unlocks new buildings, levels and robots. On defense it deploys your chosen Defense Troops.',
    hp: 1500, hpG: 1.16, cost: { gold: 1000 }, costG: 1.55, time: 20, timeG: 1.5,
  },
  goldMine: {
    id: 'goldMine', name: 'Gold Drill', size: 3, cat: 'resource', unlock: 1, max: 15,
    counts: [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [8, 6], [10, 7]],
    desc: 'Drills gold out of the ground. Tap it to collect.',
    hp: 400, cost: { plasma: 150 }, time: 5, prod: { res: 'gold', rate: 400, cap: 1500 },
  },
  plasmaPump: {
    id: 'plasmaPump', name: 'Plasma Pump', size: 3, cat: 'resource', unlock: 1, max: 15,
    counts: [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [8, 6], [10, 7]],
    desc: 'Pumps glowing plasma used to train troops and research.',
    hp: 400, cost: { gold: 150 }, time: 5, prod: { res: 'plasma', rate: 400, cap: 1500 },
  },
  darkDrill: {
    id: 'darkDrill', name: 'Dark Matter Drill', size: 3, cat: 'resource', unlock: 7, max: 10,
    counts: [[7, 1], [9, 2], [11, 3]],
    desc: 'Extracts rare dark matter, used for heavy robots and pets.',
    hp: 800, cost: { plasma: 30000 }, time: 60, prod: { res: 'dark', rate: 40, cap: 400 },
  },
  gemExtractor: {
    id: 'gemExtractor', name: 'Gem Extractor', size: 2, cat: 'resource', unlock: 5, max: 6,
    counts: [[5, 1]],
    desc: 'Slowly mines precious gems from a deep crystal vein. Gems finish upgrades instantly. Raiders cannot steal them.',
    hp: 600, cost: { gold: 5000 }, time: 120, costG: 1.9, prod: { res: 'gems', rate: 1, cap: 12 },
  },
  goldStorage: {
    id: 'goldStorage', name: 'Gold Vault', size: 3, cat: 'resource', unlock: 1, max: 17,
    counts: [[1, 1], [3, 2], [6, 3], [9, 4]],
    desc: 'Stores your gold. Attackers can steal part of it.',
    hp: 600, cost: { plasma: 300 }, time: 5, store: { res: 'gold', cap: 2000 },
  },
  plasmaStorage: {
    id: 'plasmaStorage', name: 'Plasma Tank', size: 3, cat: 'resource', unlock: 1, max: 17,
    counts: [[1, 1], [3, 2], [6, 3], [9, 4]],
    desc: 'Stores your plasma. Attackers can steal part of it.',
    hp: 600, cost: { gold: 300 }, time: 5, store: { res: 'plasma', cap: 2000 },
  },
  darkStorage: {
    id: 'darkStorage', name: 'Dark Matter Silo', size: 3, cat: 'resource', unlock: 7, max: 11, counts: ONE,
    desc: 'Contains dark matter in a magnetic field.',
    hp: 1500, cost: { plasma: 40000 }, time: 60, store: { res: 'dark', cap: 10000 },
  },
  builderHut: {
    id: 'builderHut', name: 'Builder Bay', size: 2, cat: 'other', unlock: 1, max: 1,
    counts: [[1, 2], [3, 3], [5, 4], [7, 5]],
    desc: 'Home of a Builder Bot. More builders means more upgrades at once.',
    hp: 250, cost: { gold: 0 }, time: 0,
  },
  armyCamp: {
    id: 'armyCamp', name: 'Army Camp', size: 4, cat: 'army', unlock: 1, max: 13,
    counts: [[1, 1], [2, 2], [5, 3], [7, 4]],
    desc: 'Housing for your army. Each level adds space.',
    hp: 300, cost: { plasma: 200 }, time: 10,
  },
  barracks: {
    id: 'barracks', name: 'Barracks', size: 3, cat: 'army', unlock: 1, max: 18, counts: ONE,
    desc: 'Unlocks new troop types as it levels up. Training is instant.',
    hp: 300, cost: { plasma: 100 }, time: 5,
  },
  squadFoundry: {
    id: 'squadFoundry', name: 'Squad Foundry', size: 3, cat: 'army', unlock: 8, max: 6, counts: ONE,
    desc: 'Builds squads that deploy together using less housing space. Squad abilities unlock at squad level 2 (Command Core 19).',
    hp: 800, cost: { plasma: 150000 }, time: 120,
  },
  lab: {
    id: 'lab', name: 'Research Lab', size: 3, cat: 'army', unlock: 3, max: 15, counts: ONE,
    desc: 'Upgrades your troops and spells.',
    hp: 500, cost: { plasma: 5000 }, time: 30,
  },
  forge: {
    id: 'forge', name: 'Equipment Forge', size: 3, cat: 'army', unlock: 4, max: 10, counts: ONE,
    desc: 'Upgrades robot equipment with Alloy, Flux and Starshards. Each level raises the equipment level cap by 3.',
    hp: 600, cost: { plasma: 20000 }, time: 60,
  },
  mechHangar: {
    id: 'mechHangar', name: 'Mech Hangar', size: 4, cat: 'army', unlock: 4, max: 1, counts: ONE,
    desc: 'Where your robot heroes rest and get upgraded. Robots have zero recovery time.',
    hp: 1200, cost: { plasma: 15000 }, time: 60,
  },
  droneBay: {
    id: 'droneBay', name: 'Drone Bay', size: 3, cat: 'army', unlock: 10, max: 8, counts: ONE,
    desc: 'Builds companion drones (pets) that follow a robot into battle.',
    hp: 900, cost: { dark: 10000 }, time: 120,
  },
  allianceBeacon: {
    id: 'allianceBeacon', name: 'Alliance Beacon', size: 3, cat: 'other', unlock: 2, max: 12, counts: ONE,
    desc: 'Lets you join or create an Alliance and chat with its members.',
    hp: 1000, cost: { gold: 10000 }, time: 30,
  },
  sentinelBay: {
    id: 'sentinelBay', name: 'Sentinel Bay', size: 3, cat: 'defense', unlock: 3, max: 10, counts: ONE, free: true,
    desc: 'Free to build. Lets you place defending guardians anywhere in your outpost. Higher levels add more guardian slots.',
    hp: 900, cost: { gold: 8000 }, time: 0,
  },
  autocannon: {
    id: 'autocannon', name: 'Autocannon', size: 3, cat: 'defense', unlock: 1, max: 21,
    counts: [[1, 2], [3, 3], [6, 4], [9, 5], [12, 6], [15, 7]],
    desc: 'Rapid-fire cannon. Hits ground targets only.',
    hp: 420, cost: { gold: 250 }, time: 10, def: { range: 9, dmg: 9, rate: 0.8, targets: 'ground', kind: 'cannon' },
  },
  gunnerTower: {
    id: 'gunnerTower', name: 'Gunner Tower', size: 3, cat: 'defense', unlock: 2, max: 21,
    counts: [[2, 1], [4, 2], [5, 3], [7, 4], [9, 5], [11, 6], [13, 7], [16, 8]],
    desc: 'Long-range tower that hits both air and ground targets.',
    hp: 380, cost: { gold: 1000 }, time: 15, def: { range: 10, dmg: 8, rate: 0.5, targets: 'both', kind: 'bullet' },
  },
  mortar: {
    id: 'mortar', name: 'Mortar', size: 3, cat: 'defense', unlock: 3, max: 16,
    counts: [[3, 1], [6, 2], [8, 3], [10, 4]],
    desc: 'Lobs explosive shells that hurt groups of ground troops. Cannot hit targets that are too close.',
    hp: 400, cost: { gold: 8000 }, time: 30, def: { range: 11, min: 4, dmg: 20, rate: 5, targets: 'ground', splash: 1.5, kind: 'mortar' },
  },
  flakCannon: {
    id: 'flakCannon', name: 'Flak Cannon', size: 3, cat: 'defense', unlock: 4, max: 14,
    counts: [[4, 1], [6, 2], [8, 3], [10, 4]],
    desc: 'Anti-air missile battery. Shreds airships and flying robots.',
    hp: 800, cost: { gold: 22000 }, time: 40, def: { range: 10, dmg: 80, rate: 1, targets: 'air', kind: 'flak' },
  },
  teslaCoil: {
    id: 'teslaCoil', name: 'Tesla Coil', size: 2, cat: 'defense', unlock: 7, max: 15,
    counts: [[7, 2], [8, 3], [9, 4], [11, 5]],
    desc: 'Zaps nearby targets with chained lightning.',
    hp: 600, cost: { gold: 100000 }, time: 60, def: { range: 7, dmg: 34, rate: 0.6, targets: 'both', kind: 'zap', special: 'chain' },
  },
  scatterCannon: {
    id: 'scatterCannon', name: 'Scatter Cannon', size: 3, cat: 'defense', unlock: 13, max: 6, counts: [[13, 2]],
    desc: 'Fires shrapnel that bursts into a cone of splash damage.',
    hp: 3600, cost: { gold: 300000 }, time: 300, def: { range: 10, dmg: 110, rate: 3, targets: 'both', splash: 2.5, kind: 'scatter' },
  },
  thornPylon: {
    id: 'thornPylon', name: 'Thorn Pylon', size: 2, cat: 'defense', unlock: 15, max: 5, counts: [[15, 1], [17, 2]],
    desc: 'Launches spikes that deal damage based on a percentage of the target\'s max HP. Deadly against big robots.',
    hp: 3000, cost: { gold: 800000 }, time: 600, def: { range: 6.5, dmg: 40, rate: 1.2, targets: 'both', kind: 'thorn', special: 'percent' },
  },
  rocketSpire: {
    id: 'rocketSpire', name: 'Rocket Spire', size: 3, cat: 'defense', unlock: 16, max: 3, counts: [[16, 2]], mergeOnly: true,
    desc: 'Made by merging a max-level Gunner Tower and a max-level Scatter Cannon. Fires splash rockets that burst into sparks.',
    hp: 4500, cost: { gold: 1500000 }, time: 900, def: { range: 11, dmg: 150, rate: 1.6, targets: 'both', splash: 2, kind: 'rocket', special: 'rockets' },
  },
  // ---------------------------------------------------------------- decorations (bought in the Shop, then placed for free)
  lampPost: { id: 'lampPost', name: 'Solar Lamp', size: 1, cat: 'deco', unlock: 1, max: 1, counts: [[1, 0]], desc: 'A decoration. Glows softly at night and at the edge of your paths.', hp: 100, cost: {}, time: 0 },
  flowerBed: { id: 'flowerBed', name: 'Flower Bed', size: 1, cat: 'deco', unlock: 1, max: 1, counts: [[1, 0]], desc: 'A decoration: a raised bed of bright flowers.', hp: 100, cost: {}, time: 0 },
  palmPlanter: { id: 'palmPlanter', name: 'Palm Planter', size: 1, cat: 'deco', unlock: 1, max: 1, counts: [[1, 0]], desc: 'A decoration: a potted palm.', hp: 100, cost: {}, time: 0 },
  fountain: { id: 'fountain', name: 'Plasma Fountain', size: 2, cat: 'deco', unlock: 1, max: 1, counts: [[1, 0]], desc: 'A decoration: a fountain of glowing plasma.', hp: 100, cost: {}, time: 0 },
  bannerPole: { id: 'bannerPole', name: 'Alliance Banner', size: 1, cat: 'deco', unlock: 1, max: 1, counts: [[1, 0]], desc: 'A decoration: fly your colours.', hp: 100, cost: {}, time: 0 },
  mechStatue: { id: 'mechStatue', name: 'League Mech Statue', size: 2, cat: 'deco', unlock: 1, max: 1, counts: [[1, 0]], desc: 'A decoration: a bronze mech for proud raiders.', hp: 100, cost: {}, time: 0 },
  championStatue: { id: 'championStatue', name: 'Champion Statue', size: 2, cat: 'deco', unlock: 1, max: 1, counts: [[1, 0]], desc: 'A limited-edition decoration: a golden champion on a marble plinth.', hp: 100, cost: {}, time: 0 },
  frostGlobe: { id: 'frostGlobe', name: 'Frost Globe', size: 2, cat: 'deco', unlock: 1, max: 1, counts: [[1, 0]], desc: 'A Frostfall decoration: a giant snow globe.', hp: 100, cost: {}, time: 0 },
  chromeStatue: { id: 'chromeStatue', name: 'Chrome Colossus Statue', size: 3, cat: 'deco', unlock: 1, max: 1, counts: [[1, 0]], desc: 'A Fancy Shop decoration: a towering polished-chrome statue.', hp: 100, cost: {}, time: 0 },
  engineerBust: { id: 'engineerBust', name: 'Engineer Bust', size: 1, cat: 'deco', unlock: 1, max: 1, counts: [[1, 0]], desc: 'A Fancy Shop decoration honouring your builders.', hp: 100, cost: {}, time: 0 },
  crystalSpire: { id: 'crystalSpire', name: 'Crystal Spire', size: 1, cat: 'deco', unlock: 1, max: 1, counts: [[1, 0]], desc: 'A special-edition decoration: a slowly turning crystal.', hp: 100, cost: {}, time: 0 },
  wall: {
    id: 'wall', name: 'Wall', size: 1, cat: 'wall', unlock: 1, max: 20,
    counts: [[1, 25], [2, 50], [3, 75], [4, 100], [5, 125], [6, 175], [7, 225], [8, 250], [9, 275], [10, 300]],
    desc: 'Slows down ground attackers. Now goes up to level 20.',
    hp: 300, hpG: 1.22, cost: { gold: 50 }, costG: 1.5, time: 0,
  },
  mine: {
    id: 'mine', name: 'Shock Mine', size: 1, cat: 'trap', unlock: 3, max: 10,
    counts: [[3, 2], [5, 4], [8, 6]],
    desc: 'Hidden trap that explodes when ground troops walk near it.',
    hp: 1, cost: { gold: 400 }, time: 0, def: { range: 1.5, dmg: 30, rate: 0, targets: 'ground', splash: 2.5, kind: 'mine', special: 'mine' },
  },
};

export const BUILD_ORDER = Object.keys(BUILDINGS);

export function bHp(id: string, l: number): number {
  const d = BUILDINGS[id];
  return Math.round(d.hp * Math.pow(d.hpG ?? 1.14, Math.max(0, l - 1)));
}
export function bDmg(id: string, l: number): number {
  const d = BUILDINGS[id];
  if (!d.def) return 0;
  return Math.round(d.def.dmg * Math.pow(d.dmgG ?? 1.14, Math.max(0, l - 1)) * 10) / 10;
}
/** Most gold / plasma / dark matter a player can store at a Command Core level (all storages maxed for that level). */
export function storageCapAt(core: number, r: ResKey): number {
  const id = r === 'gold' ? 'goldStorage' : r === 'plasma' ? 'plasmaStorage' : r === 'dark' ? 'darkStorage' : '';
  if (!id) return Infinity;
  const lc = levelCap(id, core), n = maxCount(id, core);
  return coreStoreCap(core, r) + (lc ? n * storeCap(id, lc) : 0);
}
/** Clamps a cost so it never exceeds 85% of what the player can store when it becomes available. */
export function fitCost(c: Cost, core: number): Cost {
  core = Math.max(1, Math.min(MAX_CORE, core));
  for (const k of ['gold', 'plasma', 'dark'] as const) { const cap = storageCapAt(core, k); if (c[k] && cap > 0) c[k] = Math.min(c[k]!, Math.floor(cap * 0.85)); }
  return c;
}
export function bCost(id: string, l: number, existing = 0): Cost {
  const d = BUILDINGS[id];
  if (id === 'builderHut') {
    const nth = d.counts.find(([, cnt]) => cnt > existing);
    return fitCost({ gold: [0, 0, 4000, 25000, 150000, 600000][Math.min(existing, 5)] }, nth ? nth[0] : MAX_CORE);
  }
  if (l === 1 && d.free) return {};
  const g = d.costG ?? 1.55;
  const out: Cost = {};
  for (const k in d.cost) out[k as ResKey] = Math.round((d.cost as any)[k] * Math.pow(g, l - 1));
  return fitCost(out, id === 'core' ? l - 1 : reqCore(id, l));
}
export function bTime(id: string, l: number): number {
  const d = BUILDINGS[id];
  if (d.time === 0) return 0;
  return Math.round(d.time * Math.pow(d.timeG ?? 1.45, l - 1));
}
export function reqCore(id: string, l: number): number {
  const d = BUILDINGS[id];
  if (id === 'core') return 0;
  if (d.max <= 1) return d.unlock;
  return Math.min(MAX_CORE, d.unlock + Math.ceil(((l - 1) * (MAX_CORE - d.unlock)) / (d.max - 1)));
}
export function levelCap(id: string, core: number): number {
  const d = BUILDINGS[id];
  if (id === 'core') return MAX_CORE;
  let cap = 0;
  for (let l = 1; l <= d.max; l++) if (reqCore(id, l) <= core) cap = l;
  return cap;
}
export function maxCount(id: string, core: number): number {
  let n = 0;
  for (const [c, cnt] of BUILDINGS[id].counts) if (core >= c) n = cnt;
  return n;
}
export function prodRate(id: string, l: number): number {
  const p = BUILDINGS[id].prod!;
  return Math.round(p.rate * Math.pow(1.3, l - 1));
}
export function prodCap(id: string, l: number): number {
  const p = BUILDINGS[id].prod!;
  return Math.round(p.cap * Math.pow(1.38, l - 1));
}
export function storeCap(id: string, l: number): number {
  const s = BUILDINGS[id].store!;
  return Math.round(s.cap * Math.pow(1.48, l - 1));
}
export function coreStoreCap(l: number, res: ResKey): number {
  if (res === 'dark') return l >= 7 ? Math.round(1000 * Math.pow(1.3, l - 7)) : 0;
  return Math.round(1000 * Math.pow(1.45, l - 1));
}
export function campHousing(l: number): number { return 20 + 5 * (l - 1); }

// ----------------------------------------------------------------- troops
export type Pref = 'any' | 'defense' | 'resource' | 'wall' | 'heal' | 'none';
export interface UnitDef {
  id: string; name: string; desc: string; housing: number; unlock: number;
  flying: boolean; pref: Pref; hp: number; dps: number; range: number; speed: number; rate: number;
  splash?: number; targets: 'ground' | 'both'; max: number; cost: Cost; scale: number;
  deathDmg?: number; special?: string; trainable?: boolean;
}

export const UNITS: Record<string, UnitDef> = {
  scrapper: { id: 'scrapper', name: 'Scrapper', desc: 'Tough little melee bot with a buzz-saw arm.', housing: 1, unlock: 1, flying: false, pref: 'any', hp: 45, dps: 9, range: 0.7, speed: 2, rate: 1, targets: 'ground', max: 12, cost: { plasma: 25 }, scale: 0.55, trainable: true },
  gunner: { id: 'gunner', name: 'Gunner', desc: 'Ranged bot that shoots over walls at air and ground.', housing: 1, unlock: 1, flying: false, pref: 'any', hp: 22, dps: 8, range: 3.5, speed: 2.4, rate: 1, targets: 'both', max: 12, cost: { plasma: 50 }, scale: 0.5, trainable: true },
  bulwark: { id: 'bulwark', name: 'Bulwark', desc: 'Heavy tank bot that only targets defenses.', housing: 5, unlock: 3, flying: false, pref: 'defense', hp: 300, dps: 12, range: 1, speed: 1.5, rate: 2, targets: 'ground', max: 12, cost: { plasma: 250 }, scale: 0.95, trainable: true },
  breacher: { id: 'breacher', name: 'Breacher', desc: 'Rolling charge that blows holes in walls.', housing: 2, unlock: 4, flying: false, pref: 'wall', hp: 25, dps: 0, range: 0.6, speed: 3, rate: 1, targets: 'ground', max: 11, cost: { plasma: 300 }, scale: 0.5, deathDmg: 12, special: 'breach', trainable: true },
  airship: { id: 'airship', name: 'Airship', desc: 'Armored bomber airship that flies over walls and bombs defenses. Explodes when shot down.', housing: 5, unlock: 5, flying: true, pref: 'defense', hp: 150, dps: 25, range: 0.6, speed: 1.3, rate: 3, splash: 1.2, targets: 'ground', max: 11, cost: { plasma: 1500 }, scale: 1, deathDmg: 25, trainable: true },
  arcMage: { id: 'arcMage', name: 'Arc Mage', desc: 'Hovering bot that blasts groups with arcs of energy.', housing: 4, unlock: 6, flying: false, pref: 'any', hp: 75, dps: 50, range: 3, speed: 2, rate: 1.5, splash: 0.5, targets: 'both', max: 12, cost: { plasma: 1500 }, scale: 0.6, trainable: true },
  repairDrone: { id: 'repairDrone', name: 'Repair Drone', desc: 'Flying medic that repairs nearby ground troops and robots.', housing: 14, unlock: 7, flying: true, pref: 'heal', hp: 500, dps: 35, range: 5, speed: 2, rate: 1, targets: 'ground', max: 9, cost: { plasma: 5000 }, scale: 0.7, trainable: true },
  juggernaut: { id: 'juggernaut', name: 'Juggernaut', desc: 'Massive armored mech. Huge damage to a single target.', housing: 25, unlock: 9, flying: false, pref: 'any', hp: 3000, dps: 260, range: 0.9, speed: 1.6, rate: 1.8, targets: 'ground', max: 11, cost: { plasma: 28000 }, scale: 1.25, trainable: true },
  cryoWalker: { id: 'cryoWalker', name: 'Cryo Walker', desc: 'Frost mech whose hits freeze defenses. Releases a freezing blast when destroyed.', housing: 18, unlock: 10, flying: false, pref: 'defense', hp: 2900, dps: 230, range: 1, speed: 1.8, rate: 1.6, targets: 'ground', max: 10, cost: { plasma: 20000 }, scale: 1.2, special: 'freeze', trainable: true },
  teslaColossus: { id: 'teslaColossus', name: 'Tesla Colossus', desc: 'Towering walker with an electric aura that damages every building nearby.', housing: 32, unlock: 13, flying: false, pref: 'any', hp: 7000, dps: 180, range: 3, speed: 1.6, rate: 1.8, targets: 'ground', max: 10, cost: { plasma: 40000 }, scale: 1.5, special: 'aura', trainable: true },
  wraithling: { id: 'wraithling', name: 'Wraithling', desc: 'Summoned mini drone.', housing: 0, unlock: 99, flying: true, pref: 'any', hp: 60, dps: 30, range: 2, speed: 3, rate: 1, targets: 'both', max: 1, cost: {}, scale: 0.4 },
  decoy: { id: 'decoy', name: 'Hologram Decoy', desc: 'Distracts defenses.', housing: 0, unlock: 99, flying: false, pref: 'none', hp: 1500, dps: 0, range: 0, speed: 0, rate: 1, targets: 'ground', max: 1, cost: {}, scale: 0.8 },
  royalGuard: { id: 'royalGuard', name: 'Royal Guard', desc: 'Summoned by the Iron Sovereign: a shielded halberd bot.', housing: 0, unlock: 99, flying: false, pref: 'any', hp: 420, dps: 48, range: 0.9, speed: 2, rate: 1, targets: 'ground', max: 1, cost: {}, scale: 0.62 },
  fieldTurret: { id: 'fieldTurret', name: 'Field Turret', desc: 'Built on the battlefield by the Forge Warden.', housing: 0, unlock: 99, flying: false, pref: 'any', hp: 900, dps: 70, range: 5, speed: 0, rate: 0.6, targets: 'both', max: 1, cost: {}, scale: 0.8 },
};
export const TROOP_IDS = Object.keys(UNITS).filter(k => UNITS[k].trainable);

export function unitHp(id: string, l: number) { return Math.round(UNITS[id].hp * Math.pow(1.12, Math.max(0, l - 1))); }
export function unitDps(id: string, l: number) { return UNITS[id].dps * Math.pow(1.12, Math.max(0, l - 1)); }
export function researchCost(id: string, l: number): Cost {
  const base = UNITS[id] ? (UNITS[id].cost.plasma ?? 100) * 60 : (SPELLS[id].cost.plasma ?? 1000) * 6;
  return fitCost({ plasma: Math.round(base * Math.pow(1.6, l - 2)) }, researchCore(id, l));
}
/** Earliest Command Core at which research level `l` is possible: needs Lab level l-1 and the troop/spell unlocked. */
export function researchCore(id: string, l: number) {
  const unlockCore = UNITS[id] ? reqCore('barracks', Math.max(1, UNITS[id].unlock)) : SPELLS[id].unlock;
  return Math.max(reqCore('lab', Math.max(1, l - 1)), unlockCore);
}
export function researchTime(l: number) { return Math.round(15 * Math.pow(1.5, l - 2)); }

// ----------------------------------------------------------------- spells
export interface SpellDef { id: string; name: string; desc: string; slots: number; unlock: number; radius: number; dur: number; max: number; cost: Cost; color: string; }
export const SPELLS: Record<string, SpellDef> = {
  ionStrike: { id: 'ionStrike', name: 'Ion Strike', desc: 'Calls down an orbital ion beam that damages buildings in a small area.', slots: 1, unlock: 5, radius: 2, dur: 0, max: 10, cost: { plasma: 2000 }, color: '#7fd8ff' },
  nanite: { id: 'nanite', name: 'Nanite Field', desc: 'Repair nanites heal your troops inside the field.', slots: 2, unlock: 6, radius: 4, dur: 10, max: 9, cost: { plasma: 3000 }, color: '#5cff8a' },
  overclock: { id: 'overclock', name: 'Overclock', desc: 'Boosts damage and speed of your units inside the field.', slots: 2, unlock: 7, radius: 4, dur: 10, max: 7, cost: { plasma: 4000 }, color: '#ff5ce1' },
  cryoPulse: { id: 'cryoPulse', name: 'Cryo Pulse', desc: 'Freezes defenses and defending units for a few seconds.', slots: 1, unlock: 9, radius: 3, dur: 4, max: 8, cost: { plasma: 6000 }, color: '#bdf3ff' },
  overdrive: { id: 'overdrive', name: 'Overdrive', desc: 'Grants speed and damage reduction, and lets ground troops walk straight through walls. Unlocks at Command Core 17.', slots: 2, unlock: 17, radius: 4, dur: 12, max: 4, cost: { plasma: 12000 }, color: '#ffb13f' },
};
export function spellCap(core: number) { return core < 5 ? 0 : Math.min(11, 2 + Math.floor((core - 5) / 2)); }
export function spellPower(id: string, l: number) { return Math.pow(1.15, Math.max(0, l - 1)); }

// ----------------------------------------------------------------- heroes (robots)
export interface HeroDef {
  id: string; name: string; role: string; desc: string; unlock: number; hp: number; dps: number; range: number;
  speed: number; flying: boolean; pref: Pref; splash?: number; res: ResKey; ability: { name: string; desc: string }; color: string;
  /** Levels gained per Command Core level after unlock (default 5). Late robots level faster so they can reach a useful level. */
  perCore?: number;
  /** A special rule shown on the robot card. */
  trait?: string;
  /** Can be deployed inside the red zone, on any open tile. */
  amphibious?: boolean;
  /** Also guards your base from raiders, standing next to the Mech Hangar. */
  homeGuard?: boolean;
}
export const HEROES: Record<string, HeroDef> = {
  titanBrawler: { id: 'titanBrawler', name: 'Titan Brawler', role: 'Melee tank', desc: 'A walking fortress with hydraulic fists.', unlock: 4, hp: 1600, dps: 110, range: 1, speed: 1.6, flying: false, pref: 'any', res: 'plasma', color: '#e0a030', ability: { name: 'Iron Surge', desc: 'Repairs itself, overclocks its fists and calls in Scrappers.' } },
  voltRanger: { id: 'voltRanger', name: 'Volt Ranger', role: 'Sniper', desc: 'Long-range rail rifle specialist.', unlock: 6, hp: 700, dps: 140, range: 5, speed: 2, flying: false, pref: 'any', res: 'plasma', color: '#40c8ff', ability: { name: 'Phase Cloak', desc: 'Turns invisible for a few seconds and doubles damage.' } },
  hoverWraith: { id: 'hoverWraith', name: 'Hover Wraith', role: 'Flying gunner', desc: 'Silent hovering mech with twin plasma cannons.', unlock: 8, hp: 1100, dps: 120, range: 4, speed: 2, flying: true, pref: 'any', res: 'dark', color: '#9d6bff', ability: { name: 'Wraith Swarm', desc: 'Launches a swarm of Wraithling drones.' } },
  aegisCore: { id: 'aegisCore', name: 'Aegis Core', role: 'Support', desc: 'Projects a damage-boosting aura over nearby troops.', unlock: 10, hp: 1800, dps: 80, range: 6, speed: 1.6, flying: false, pref: 'any', res: 'plasma', color: '#5cffb0', ability: { name: 'Bastion Field', desc: 'Makes nearby troops invulnerable for a short time.' } },
  lancerPrime: { id: 'lancerPrime', name: 'Lancer Prime', role: 'Defense hunter', desc: 'Jet-powered lancer that goes straight for defenses.', unlock: 12, hp: 2200, dps: 160, range: 3, speed: 1.9, flying: false, pref: 'defense', res: 'dark', color: '#ff6040', ability: { name: 'Seeking Lance', desc: 'Fires a lance that pierces up to 4 defenses.' } },
  infernoDrake: { id: 'infernoDrake', name: 'Inferno Drake', role: 'Flying flamethrower', desc: 'A dragon-shaped war machine that breathes fire.', unlock: 14, hp: 3000, dps: 180, range: 3, speed: 1.8, flying: true, pref: 'any', splash: 1.5, res: 'dark', color: '#ff3a2a', ability: { name: 'Firestorm', desc: 'Sets everything in a wide area on fire.' } },
  forgeWarden: { id: 'forgeWarden', name: 'Forge Warden', role: 'Battlefield engineer', desc: 'A heavy engineering mech with a welding torch and a crane arm. Builds turrets in the middle of the fight.', unlock: 11, hp: 1900, dps: 95, range: 3, speed: 1.7, flying: false, pref: 'any', res: 'plasma', color: '#ffb347', ability: { name: 'Field Turret', desc: 'Builds an auto-turret that fires for 15 seconds, and repairs nearby robots by 25%.' } },
  tidebreaker: { id: 'tidebreaker', name: 'Tidebreaker', role: 'Amphibious siege', desc: 'A sea-going walker with a wave cannon. Wades ashore anywhere on the island.', unlock: 13, hp: 2600, dps: 150, range: 2.5, speed: 1.8, flying: false, pref: 'any', splash: 0.8, res: 'dark', color: '#2fb6c8', trait: 'Amphibious: can be deployed inside the red zone on any open tile.', amphibious: true, ability: { name: 'Tidal Cannon', desc: 'Fires a wall of water in a long line that smashes every building and wall in its path.' } },
  ironSovereign: { id: 'ironSovereign', name: 'Iron Sovereign', role: 'Royal commander', desc: 'The robot king: a towering mech with a crystal crown, a plated cape and a hydraulic war hammer.', unlock: 15, hp: 3600, dps: 170, range: 1, speed: 1.6, flying: false, pref: 'any', splash: 1, res: 'dark', color: '#d4a43a', perCore: 10, trait: 'Royal Bond: with Empress Vela in the same battle, both get +10% HP and +10% damage.', ability: { name: 'Royal Decree', desc: 'Slams the ground, stunning nearby defenses for 2 seconds, calls in 4 Royal Guards and gives nearby troops +25% damage for 8 seconds.' } },
  empressVela: { id: 'empressVela', name: 'Empress Vela', role: 'Royal tactician', desc: 'The robot queen floats on a levitating throne, firing a beam from her scepter inside a halo of mirror shards.', unlock: 16, hp: 1700, dps: 200, range: 6, speed: 1.8, flying: true, pref: 'any', res: 'dark', color: '#c77dff', perCore: 12, trait: 'Royal Bond: with the Iron Sovereign in the same battle, both get +10% HP and +10% damage.', ability: { name: 'Royal Command', desc: 'Marks the strongest nearby defense. Every troop switches to it and deals +40% damage to it for 10 seconds.' } },
  sentinelPrime: { id: 'sentinelPrime', name: 'Sentinel Prime', role: 'Home guardian', desc: 'A fortress on legs with a tower shield and a shoulder cannon. Defends your base even while you are away.', unlock: 17, hp: 4200, dps: 140, range: 4, speed: 1.5, flying: false, pref: 'any', res: 'dark', color: '#7c9cff', perCore: 15, homeGuard: true, trait: 'Home guard: also defends your base from raiders, starting next to the Mech Hangar.', ability: { name: 'Fortress Mode', desc: 'Plants its shield: takes 60% less damage, deals 50% more and pulls the fire of nearby defenses for 8 seconds.' } },
};
export const HERO_IDS = Object.keys(HEROES);
export const HERO_MAX = 50;
export function heroCap(id: string, core: number) { const h = HEROES[id]; return core < h.unlock ? 0 : Math.min(HERO_MAX, (core - h.unlock + 1) * (h.perCore ?? 5)); }
/** Earliest Command Core at which robot level `l` is possible. */
export function heroLevelCore(id: string, l: number) { const h = HEROES[id]; return h.unlock + Math.ceil(l / (h.perCore ?? 5)) - 1; }
export function heroHp(id: string, l: number) { return Math.round(HEROES[id].hp * Math.pow(1.05, l - 1)); }
export function heroDps(id: string, l: number) { return HEROES[id].dps * Math.pow(1.05, l - 1); }
export function heroCost(id: string, l: number): Cost {
  return fitCost({ [HEROES[id].res]: Math.round(5000 * Math.pow(1.17, l - 1)) }, heroLevelCore(id, l));
}
export function heroTime(l: number) { return Math.round(30 * Math.pow(1.12, l - 1)); }

// ----------------------------------------------------------------- equipment
export type Rarity = 'common' | 'epic' | 'legendary' | 'mythic';
export const RARITY: Record<Rarity, { name: string; max: number; color: string }> = {
  common: { name: 'Common', max: 18, color: '#b8c4d0' },
  epic: { name: 'Epic', max: 27, color: '#c46bff' },
  legendary: { name: 'Legendary', max: 27, color: '#ffb02e' },
  mythic: { name: 'Mythic', max: 30, color: '#ff4f7a' },
};
export interface EquipDef {
  id: string; name: string; hero: string; rarity: Rarity; desc: string;
  eff: { hp?: number; dps?: number; range?: number; speed?: number; ability?: number }; special?: string;
  source: 'starter' | 'gems' | 'event' | 'season' | 'journey'; price?: number;
}
export const EQUIPMENT: Record<string, EquipDef> = {
  hydraulicGauntlet: { id: 'hydraulicGauntlet', name: 'Hydraulic Gauntlet', hero: 'titanBrawler', rarity: 'common', desc: 'More punch per hit.', eff: { dps: 0.02 }, source: 'starter' },
  repairCore: { id: 'repairCore', name: 'Repair Core', hero: 'titanBrawler', rarity: 'common', desc: 'More HP and stronger Iron Surge repairs.', eff: { hp: 0.015, ability: 0.03 }, source: 'starter' },
  cryoCleaver: { id: 'cryoCleaver', name: 'Cryo Cleaver', hero: 'titanBrawler', rarity: 'legendary', desc: 'Legendary frost axe. Iron Surge hurls a freezing axe that damages and freezes defenses in an area.', eff: { dps: 0.015, hp: 0.01 }, special: 'cryo', source: 'event', price: 600 },
  focusLens: { id: 'focusLens', name: 'Focus Lens', hero: 'voltRanger', rarity: 'common', desc: 'More damage and range.', eff: { dps: 0.02, range: 0.02 }, source: 'starter' },
  decoyProjector: { id: 'decoyProjector', name: 'Decoy Projector', hero: 'voltRanger', rarity: 'epic', desc: 'Phase Cloak drops a hologram decoy that draws fire.', eff: { hp: 0.012 }, special: 'decoy', source: 'gems', price: 500 },
  railgunCoil: { id: 'railgunCoil', name: 'Railgun Coil', hero: 'voltRanger', rarity: 'mythic', desc: 'Mythic. Every 5th shot is a railgun blast for 5x damage.', eff: { dps: 0.02 }, special: 'railgun', source: 'gems', price: 1500 },
  plasmaCannons: { id: 'plasmaCannons', name: 'Plasma Cannons', hero: 'hoverWraith', rarity: 'common', desc: 'Hotter plasma bolts.', eff: { dps: 0.02 }, source: 'starter' },
  stealthCoating: { id: 'stealthCoating', name: 'Stealth Coating', hero: 'hoverWraith', rarity: 'epic', desc: 'Wraith Swarm also cloaks the Wraith for 3 seconds.', eff: { hp: 0.015 }, special: 'stealth', source: 'gems', price: 500 },
  shieldMatrix: { id: 'shieldMatrix', name: 'Shield Matrix', hero: 'aegisCore', rarity: 'common', desc: 'Much more HP.', eff: { hp: 0.025 }, source: 'starter' },
  pulseEmitter: { id: 'pulseEmitter', name: 'Pulse Emitter', hero: 'aegisCore', rarity: 'epic', desc: 'Bastion Field also repairs troops.', eff: { ability: 0.03 }, special: 'pulse', source: 'journey' },
  rocketLance: { id: 'rocketLance', name: 'Rocket Lance', hero: 'lancerPrime', rarity: 'common', desc: 'Harder lance strikes.', eff: { dps: 0.02, ability: 0.02 }, source: 'starter' },
  jumpJets: { id: 'jumpJets', name: 'Jump Jets', hero: 'lancerPrime', rarity: 'epic', desc: 'Moves faster across the battlefield.', eff: { speed: 0.012, hp: 0.01 }, special: 'jets', source: 'gems', price: 500 },
  napalmTanks: { id: 'napalmTanks', name: 'Napalm Tanks', hero: 'infernoDrake', rarity: 'common', desc: 'Hotter fire breath.', eff: { dps: 0.02 }, source: 'starter' },
  moltenCore: { id: 'moltenCore', name: 'Molten Core', hero: 'infernoDrake', rarity: 'legendary', desc: 'Firestorm is wider and burns hotter.', eff: { hp: 0.01, ability: 0.03 }, special: 'molten', source: 'season' },
  weldingTorch: { id: 'weldingTorch', name: 'Welding Torch', hero: 'forgeWarden', rarity: 'common', desc: 'A hotter torch for more damage.', eff: { dps: 0.025 }, source: 'starter' },
  repairArm: { id: 'repairArm', name: 'Repair Arm', hero: 'forgeWarden', rarity: 'common', desc: 'More HP, and the Field Turret repairs more.', eff: { hp: 0.015, ability: 0.03 }, source: 'starter' },
  rocketTurret: { id: 'rocketTurret', name: 'Rocket Turret', hero: 'forgeWarden', rarity: 'epic', desc: 'The Field Turret fires splash rockets and has double HP.', eff: { ability: 0.02 }, special: 'rocketTurret', source: 'gems', price: 500 },
  tideAnchor: { id: 'tideAnchor', name: 'Tide Anchor', hero: 'tidebreaker', rarity: 'common', desc: 'More HP and harder hits.', eff: { hp: 0.015, dps: 0.01 }, source: 'starter' },
  pressureValve: { id: 'pressureValve', name: 'Pressure Valve', hero: 'tidebreaker', rarity: 'common', desc: 'A stronger Tidal Cannon.', eff: { dps: 0.01, ability: 0.03 }, source: 'starter' },
  riptideCore: { id: 'riptideCore', name: 'Riptide Core', hero: 'tidebreaker', rarity: 'epic', desc: 'Tidal Cannon also freezes the defenses it hits for 1.5 seconds.', eff: { ability: 0.03 }, special: 'riptide', source: 'gems', price: 500 },
  crownReactor: { id: 'crownReactor', name: 'Crown Reactor', hero: 'ironSovereign', rarity: 'common', desc: 'More HP and a stronger Royal Decree.', eff: { hp: 0.015, ability: 0.03 }, source: 'starter' },
  sovereignMantle: { id: 'sovereignMantle', name: 'Sovereign Mantle', hero: 'ironSovereign', rarity: 'common', desc: 'Heavier hammer blows.', eff: { dps: 0.02, hp: 0.01 }, source: 'starter' },
  earthshakerMaul: { id: 'earthshakerMaul', name: 'Earthshaker Maul', hero: 'ironSovereign', rarity: 'legendary', desc: 'Legendary hammer. Every 4th blow sends out a shockwave that hits everything around the target.', eff: { dps: 0.015, hp: 0.01 }, special: 'quake', source: 'gems', price: 1200 },
  royalScepter: { id: 'royalScepter', name: 'Royal Scepter', hero: 'empressVela', rarity: 'common', desc: 'A stronger beam with longer reach.', eff: { dps: 0.02, range: 0.015 }, source: 'starter' },
  throneShield: { id: 'throneShield', name: 'Throne Shield', hero: 'empressVela', rarity: 'common', desc: 'More HP and a longer Royal Command.', eff: { hp: 0.02, ability: 0.02 }, source: 'starter' },
  mirrorAegis: { id: 'mirrorAegis', name: 'Mirror Aegis', hero: 'empressVela', rarity: 'epic', desc: 'Her mirror shards reflect 30% of the damage defenses deal to her back at them.', eff: { hp: 0.015 }, special: 'mirror', source: 'gems', price: 500 },
  gravityScepter: { id: 'gravityScepter', name: 'Gravity Scepter', hero: 'empressVela', rarity: 'mythic', desc: 'Mythic. Her beam drags on defense machinery: anything she hits fires 35% slower for 2 seconds.', eff: { dps: 0.02 }, special: 'gravity', source: 'gems', price: 1500 },
  bulwarkCore: { id: 'bulwarkCore', name: 'Bulwark Core', hero: 'sentinelPrime', rarity: 'common', desc: 'Much more HP.', eff: { hp: 0.025 }, source: 'starter' },
  shoulderCannon: { id: 'shoulderCannon', name: 'Shoulder Cannon', hero: 'sentinelPrime', rarity: 'common', desc: 'More damage and range.', eff: { dps: 0.02, range: 0.015 }, source: 'starter' },
  tauntBeacon: { id: 'tauntBeacon', name: 'Taunt Beacon', hero: 'sentinelPrime', rarity: 'epic', desc: 'Fortress Mode lasts 4 seconds longer and shields nearby troops: they take 20% less damage while it lasts.', eff: { hp: 0.01, ability: 0.02 }, special: 'beacon', source: 'gems', price: 500 },
};
export function eqCap(forgeLevel: number, rarity: Rarity) { return Math.min(RARITY[rarity].max, forgeLevel * 3); }
export function eqCost(id: string, l: number): Cost {
  const r = EQUIPMENT[id].rarity;
  const c: Cost = { alloy: Math.round(120 * Math.pow(1.17, l - 1)) };
  if (r !== 'common' && l % 3 === 0) c.flux = Math.round((5 * l) / 3);
  if ((r === 'legendary' || r === 'mythic') && l % 3 === 0) c.starshard = Math.ceil(l / 6);
  return c;
}

// ----------------------------------------------------------------- pets
export interface PetDef { id: string; name: string; desc: string; unlock: number; hp: number; dps: number; range: number; flying: boolean; kind: 'attack' | 'heal' | 'shield'; }
export const PETS: Record<string, PetDef> = {
  sparkDrone: { id: 'sparkDrone', name: 'Spark Drone', desc: 'Zaps whatever its robot is attacking.', unlock: 1, hp: 600, dps: 60, range: 3, flying: true, kind: 'attack' },
  medBot: { id: 'medBot', name: 'Med Bot', desc: 'Keeps repairing its robot.', unlock: 2, hp: 800, dps: 30, range: 3, flying: true, kind: 'heal' },
  shieldBot: { id: 'shieldBot', name: 'Shield Bot', desc: 'Its robot takes 25% less damage while it survives.', unlock: 4, hp: 1000, dps: 0, range: 2, flying: false, kind: 'shield' },
  scoutHound: { id: 'scoutHound', name: 'Scout Hound', desc: 'Robotic hound that bites its robot\'s targets.', unlock: 6, hp: 1200, dps: 90, range: 1, flying: false, kind: 'attack' },
  crownFalcon: { id: 'crownFalcon', name: 'Crown Falcon', desc: 'A gilded robot falcon that dives at whatever its robot is attacking.', unlock: 8, hp: 900, dps: 115, range: 2, flying: true, kind: 'attack' },
};
export function petCap(bayLevel: number) { return bayLevel <= 0 ? 0 : Math.min(10, bayLevel + 2); }
export function petCost(l: number): Cost { return fitCost({ dark: Math.round(15000 * Math.pow(1.25, l - 1)) }, reqCore('droneBay', Math.max(1, l - 2))); }
export function petTime(l: number) { return Math.round(60 * Math.pow(1.3, l - 1)); }

// ----------------------------------------------------------------- guardians
export interface GuardianDef { id: string; name: string; desc: string; unlock: number; hp: number; dps: number; range: number; speed: number; flying: boolean; targets: 'ground' | 'both'; }
export const GUARDIANS: Record<string, GuardianDef> = {
  guardMech: { id: 'guardMech', name: 'Guard Mech', desc: 'Sturdy melee guardian.', unlock: 1, hp: 800, dps: 60, range: 1, speed: 1.8, flying: false, targets: 'ground' },
  sniperDrone: { id: 'sniperDrone', name: 'Sniper Drone', desc: 'Hovering ranged guardian. Hits air and ground.', unlock: 4, hp: 400, dps: 50, range: 6, speed: 2, flying: true, targets: 'both' },
};
export function guardianSlots(level: number) { return level <= 0 ? 0 : 1 + Math.floor((level - 1) / 3); }

// ----------------------------------------------------------------- squads
// A squad is a fixed group of troops trained and deployed together for less housing than its members.
// From squad level 2 (Command Core 19) each squad's ability applies to every member when it lands.
export interface SquadAbility { name: string; desc: string; dps?: number; dr?: number; speed?: number; dur?: number; first?: number; splash?: number; hp?: number }
export interface SquadDef { id: string; name: string; unit: string; mix: [string, number][]; housing: number; unlock: number; role: string; ability: SquadAbility }
export const SQUADS: Record<string, SquadDef> = {
  scrapperSquad: { id: 'scrapperSquad', name: 'Salvage Squad', unit: 'scrapper', mix: [['scrapper', 4], ['gunner', 4]], housing: 6, unlock: 8, role: 'All-round opener: saws up front, guns behind.', ability: { name: 'Rally Cry', desc: '+35% damage for 6 seconds after landing.', dps: 1.35, dur: 6 } },
  breacherSquad: { id: 'breacherSquad', name: 'Breacher Squad', unit: 'breacher', mix: [['breacher', 4]], housing: 6, unlock: 8, role: 'Opens several wall sections at once.', ability: { name: 'Short Fuse', desc: 'Runs 40% faster for 6 seconds.', speed: 1.4, dur: 6 } },
  gunnerSquad: { id: 'gunnerSquad', name: 'Gunner Squad', unit: 'gunner', mix: [['gunner', 6]], housing: 5, unlock: 8, role: 'Cheap ranged cleanup that hits air and ground.', ability: { name: 'Opening Volley', desc: 'First shot deals triple damage.', first: 3 } },
  airshipSquad: { id: 'airshipSquad', name: 'Airship Squad', unit: 'airship', mix: [['airship', 2]], housing: 8, unlock: 9, role: 'Two bombers that fly straight at defenses.', ability: { name: 'Payload Drop', desc: 'First bomb deals triple damage over a wider area.', first: 3, splash: 2 } },
  bulwarkSquad: { id: 'bulwarkSquad', name: 'Bulwark Squad', unit: 'bulwark', mix: [['bulwark', 2]], housing: 8, unlock: 9, role: 'Twin tanks that soak defense fire.', ability: { name: 'Shield Wall', desc: 'Take 40% less damage for 8 seconds.', dr: 0.4, dur: 8 } },
  swarmSquad: { id: 'swarmSquad', name: 'Wraithling Swarm', unit: 'wraithling', mix: [['wraithling', 8]], housing: 6, unlock: 10, role: 'Eight fast mini drones that pick off outer buildings.', ability: { name: 'Hive Link', desc: '+30% damage and +20% speed for 8 seconds.', dps: 1.3, speed: 1.2, dur: 8 } },
  medicSquad: { id: 'medicSquad', name: 'Medic Squad', unit: 'repairDrone', mix: [['repairDrone', 1], ['bulwark', 1]], housing: 16, unlock: 10, role: 'A tank with its own repair drone.', ability: { name: 'Triage Pulse', desc: 'Members land with 30% more HP.', hp: 1.3 } },
  mageSquad: { id: 'mageSquad', name: 'Arc Mage Squad', unit: 'arcMage', mix: [['arcMage', 3]], housing: 10, unlock: 11, role: 'Splash damage that melts clustered bases.', ability: { name: 'Arc Nova', desc: 'First attack is a big triple-damage nova.', first: 3, splash: 2 } },
  cryoSquad: { id: 'cryoSquad', name: 'Cryo Escort', unit: 'cryoWalker', mix: [['cryoWalker', 1], ['gunner', 4]], housing: 19, unlock: 12, role: 'A Cryo Walker guarded by gunners.', ability: { name: 'Frost Armor', desc: 'Take 35% less damage for 8 seconds.', dr: 0.35, dur: 8 } },
  siegeSquad: { id: 'siegeSquad', name: 'Juggernaut Squad', unit: 'juggernaut', mix: [['juggernaut', 1], ['arcMage', 2]], housing: 28, unlock: 12, role: 'A Juggernaut with arc mage support.', ability: { name: 'Overpower', desc: '+30% damage and 20% less damage taken for 8 seconds.', dps: 1.3, dr: 0.2, dur: 8 } },
  skySquad: { id: 'skySquad', name: 'Sky Convoy', unit: 'airship', mix: [['airship', 2], ['repairDrone', 1]], housing: 20, unlock: 13, role: 'Bombers escorted by a repair drone.', ability: { name: 'Tailwind', desc: 'Members land with 25% more HP and fly 15% faster for 8 seconds.', hp: 1.25, speed: 1.15, dur: 8 } },
  colossusSquad: { id: 'colossusSquad', name: 'Colossus Squad', unit: 'teslaColossus', mix: [['teslaColossus', 1], ['scrapper', 6]], housing: 34, unlock: 14, role: 'A Tesla Colossus with a scrapper screen.', ability: { name: 'Storm Surge', desc: '+40% damage for 8 seconds.', dps: 1.4, dur: 8 } },
};
export const squadSize = (d: SquadDef) => d.mix.reduce((n, [, k]) => n + k, 0);
export const squadMix = (d: SquadDef) => d.mix.map(([u, k]) => `${k}× ${UNITS[u].name}`).join(' + ');
export function squadLevel(core: number, foundryLevel: number) {
  if (foundryLevel <= 0 || core < 8) return 0;
  if (core >= 19) return foundryLevel >= 6 ? 3 : 2;
  return 1;
}

// ----------------------------------------------------------------- items (magic items + power cells)
export interface ItemDef { id: string; name: string; desc: string; gems: number; snack?: boolean; dur?: number; }
export const ITEMS: Record<string, ItemDef> = {
  overclockChip: { id: 'overclockChip', name: 'Overclock Chip', desc: 'Fast-forwards every builder job by 1 hour.', gems: 80 },
  labAccelerator: { id: 'labAccelerator', name: 'Lab Accelerator', desc: 'Fast-forwards research and drone upgrades by 1 hour.', gems: 80 },
  instantBlueprint: { id: 'instantBlueprint', name: 'Instant Blueprint', desc: 'Instantly finishes your longest builder job.', gems: 400 },
  alloyChest: { id: 'alloyChest', name: 'Alloy Chest', desc: 'Opens into Alloy, Flux and sometimes Starshards.', gems: 100 },
  battleBattery: { id: 'battleBattery', name: 'Battle Battery', desc: 'Power Cell: +30% loot from battles for 2 hours. Auto-activates 24 h after you get it.', gems: 60, snack: true, dur: 2 * 3600000 },
  salvageBattery: { id: 'salvageBattery', name: 'Salvage Battery', desc: 'Power Cell: doubles your next Star Bonus. Auto-activates 24 h after you get it.', gems: 60, snack: true, dur: 7 * DAY },
};

// ----------------------------------------------------------------- leagues
export const LEAGUES: { name: string; min: number; color: string }[] = [
  { name: 'Unranked', min: 0, color: '#8c96a0' },
  { name: 'Bronze', min: 400, color: '#c98a52' },
  { name: 'Silver', min: 800, color: '#cfd8e0' },
  { name: 'Gold', min: 1400, color: '#ffd23f' },
  { name: 'Crystal', min: 2000, color: '#c46bff' },
  { name: 'Master', min: 2600, color: '#5a6a80' },
  { name: 'Champion', min: 3200, color: '#ff5050' },
  { name: 'Vanguard', min: 4100, color: '#ffa030' },
  { name: 'Apex III', min: 5000, color: '#7fe8ff' },
  { name: 'Apex II', min: 5500, color: '#5cb8ff' },
  { name: 'Apex I', min: 6000, color: '#a07bff' },
];
export function leagueOf(trophies: number) { let r = LEAGUES[0]; for (const l of LEAGUES) if (trophies >= l.min) r = l; return r; }
export const APEX_INACTIVE_DAYS = 28;

// ----------------------------------------------------------------- rewards, journey, season, events
export interface Reward { res?: Cost; items?: Record<string, number>; skin?: string; skins?: string[]; equip?: string; deco?: Record<string, number>; scenery?: string; aura?: string; }

export const JOURNEY_UNLOCK = 7;
export const JOURNEY_MILESTONES: { levels: number; reward: Reward }[] = [
  { levels: 5, reward: { res: { gems: 50 }, items: { alloyChest: 1 } } },
  { levels: 10, reward: { res: { alloy: 600 } } },
  { levels: 20, reward: { items: { alloyChest: 2 } } },
  { levels: 35, reward: { res: { flux: 25 }, items: { battleBattery: 1 } } },
  { levels: 50, reward: { equip: 'pulseEmitter', res: { gems: 100 } } },
  { levels: 75, reward: { items: { alloyChest: 3 }, res: { starshard: 3 } } },
  { levels: 100, reward: { res: { gems: 250 }, items: { salvageBattery: 1 } } },
  { levels: 150, reward: { items: { alloyChest: 5 } } },
  { levels: 200, reward: { res: { starshard: 10, gems: 300 } } },
  { levels: 300, reward: { res: { gems: 1000 } } },
];
export const JOURNEY_QUESTS: { id: string; name: string; stat: string; goal: number; reward: Reward }[] = [
  { id: 'abil5', name: 'Use robot abilities 5 times', stat: 'abilities', goal: 5, reward: { items: { alloyChest: 1 } } },
  { id: 'eq3', name: 'Upgrade equipment 3 times', stat: 'equipUpgrades', goal: 3, reward: { items: { alloyChest: 1 } } },
  { id: 'heroWin3', name: 'Win 3 battles with a robot deployed', stat: 'heroWins', goal: 3, reward: { items: { alloyChest: 2 } } },
  { id: 'heroUp5', name: 'Upgrade robots 5 times', stat: 'heroUpgrades', goal: 5, reward: { res: { flux: 15 } } },
  { id: 'eq15', name: 'Upgrade equipment 15 times', stat: 'equipUpgrades', goal: 15, reward: { items: { alloyChest: 3 } } },
  { id: 'abil40', name: 'Use robot abilities 40 times', stat: 'abilities', goal: 40, reward: { res: { starshard: 4 } } },
  { id: 'heroWin25', name: 'Win 25 battles with a robot deployed', stat: 'heroWins', goal: 25, reward: { items: { alloyChest: 5 } } },
];
export function openAlloyChest(core: number, roll: number, roll2: number): Cost {
  const c: Cost = { alloy: Math.round(200 + core * 40 + roll * 300), flux: Math.round(3 + core / 2 + roll2 * 8) };
  if (roll > 0.6) c.starshard = 1 + Math.floor(roll2 * 2);
  return c;
}
export function starBonus(core: number): Cost {
  const s = Math.pow(1.45, core - 1);
  const c: Cost = { gold: Math.round(2000 * s), plasma: Math.round(2000 * s), alloy: 100 + core * 40, flux: 2 + Math.floor(core / 2) };
  if (core >= 7) c.dark = Math.round(50 * Math.pow(1.35, core - 7));
  if (core >= 10) c.starshard = 1 + Math.floor((core - 10) / 3);
  return c;
}
export const STAR_BONUS_STARS = 5;

export const SKINS: Record<string, { name: string; hero: string; primary: string; secondary: string; glow: string; source: string }> = {
  grumbleDrake: { name: 'Grumble Drake', hero: 'infernoDrake', primary: '#4f8f3a', secondary: '#2a3a28', glow: '#b6ff3f', source: 'Season Pass tier 1' },
  frostBrawler: { name: 'Frost Brawler', hero: 'titanBrawler', primary: '#9fe3ff', secondary: '#3b5c80', glow: '#e0ffff', source: 'Season Pass tier 8' },
  auroraRanger: { name: 'Aurora Ranger', hero: 'voltRanger', primary: '#4fffc8', secondary: '#203a5a', glow: '#ff7af0', source: 'Frostfall shop' },
  tinselAegis: { name: 'Tinsel Aegis', hero: 'aegisCore', primary: '#ff3a4a', secondary: '#f0f0f0', glow: '#3fff7a', source: 'Season Pass tier 14' },
  polarLancer: { name: 'Polar Lancer', hero: 'lancerPrime', primary: '#f4f8ff', secondary: '#5f7fa0', glow: '#7fd8ff', source: 'Frostfall shop' },
  nightWraith: { name: 'Night Wraith', hero: 'hoverWraith', primary: '#1c1f3a', secondary: '#4a3a8a', glow: '#3fd0ff', source: 'Season Pass tier 20' },
  obsidianSovereign: { name: 'Obsidian Sovereign', hero: 'ironSovereign', primary: '#2a2530', secondary: '#c9a34a', glow: '#ff5a3a', source: 'Shop: Royal Court Pack' },
  moonlitEmpress: { name: 'Moonlit Empress', hero: 'empressVela', primary: '#e8ecff', secondary: '#3a4a8a', glow: '#9fd8ff', source: 'Shop: Royal Court Pack' },
  brassWarden: { name: 'Brass Warden', hero: 'forgeWarden', primary: '#b8863a', secondary: '#4a3a2a', glow: '#ffd27a', source: 'Shop: Brass Warden skin' },
  abyssTidebreaker: { name: 'Abyss Tidebreaker', hero: 'tidebreaker', primary: '#1a2a4a', secondary: '#0f6a6a', glow: '#3fffd8', source: 'Shop: Abyss Tidebreaker skin' },
  glacierSentinel: { name: 'Glacier Sentinel', hero: 'sentinelPrime', primary: '#dff4ff', secondary: '#4a7aa0', glow: '#7fe8ff', source: 'Frostfall shop' },
};

export const SEASON_POINTS_PER_TIER = 100;
export const SEASON_TIERS: Reward[] = [
  { skin: 'grumbleDrake' }, { res: { gold: 50000 } }, { res: { alloy: 500 } }, { items: { battleBattery: 1 } }, { res: { gems: 60 } },
  { res: { plasma: 80000 } }, { items: { alloyChest: 1 } }, { skin: 'frostBrawler' }, { res: { flux: 20 } }, { items: { overclockChip: 1 } },
  { res: { dark: 3000 } }, { items: { salvageBattery: 1 } }, { res: { alloy: 1200 } }, { skin: 'tinselAegis' }, { equip: 'moltenCore' },
  { items: { alloyChest: 2 } }, { res: { gems: 120 } }, { res: { starshard: 3 } }, { items: { instantBlueprint: 1 } }, { skin: 'nightWraith' },
];

export const FROSTFALL: { id: string; name: string; desc: string; day: number; reward: Reward }[] = [
  { id: 'pines', name: 'Frosted Pine Grove', desc: 'Snow-capped pines appear around your outpost.', day: 1, reward: { res: { frost: 50 } } },
  { id: 'snowbot', name: 'Snowbot', desc: 'A friendly snowman robot waves at you.', day: 3, reward: { res: { gems: 25 } } },
  { id: 'sculpture', name: 'Ice Sculpture', desc: 'A glittering ice statue of a Juggernaut.', day: 5, reward: { res: { frost: 75 } } },
  { id: 'cocoa', name: 'Cocoa Generator', desc: 'Pumps steaming cocoa for the troops.', day: 7, reward: { items: { battleBattery: 1 } } },
  { id: 'giftdrop', name: 'Gift Drop Crate', desc: 'A crate parachuted in from orbit.', day: 9, reward: { items: { alloyChest: 1 } } },
  { id: 'aurora', name: 'Aurora Beacon', desc: 'Lights the sky with shimmering colors.', day: 11, reward: { res: { frost: 100 } } },
  { id: 'pond', name: 'Frozen Pond', desc: 'A skating bot glides across the ice.', day: 13, reward: { res: { gems: 40 } } },
  { id: 'sled', name: 'Rocket Sled', desc: 'A rocket-powered sled, ready to race.', day: 15, reward: { res: { frost: 125 } } },
  { id: 'lanterns', name: 'Lantern Arch', desc: 'An arch of warm glowing lanterns.', day: 17, reward: { items: { salvageBattery: 1 } } },
  { id: 'fort', name: 'Snow Fort', desc: 'Scrappers built a snow fort.', day: 19, reward: { res: { frost: 150 } } },
  { id: 'antenna', name: 'Candy-Cane Antenna', desc: 'Broadcasts holiday music across the map.', day: 21, reward: { res: { gems: 60 } } },
  { id: 'frosttree', name: 'Giant Frost Tree', desc: 'A towering lit-up tree crowns the island.', day: 23, reward: { res: { frost: 250, gems: 100 } } },
];
export const FROST_SHOP: { id: string; name: string; price: number; reward: Reward }[] = [
  { id: 'cryoCleaver', name: 'Cryo Cleaver (Legendary)', price: 600, reward: { equip: 'cryoCleaver' } },
  { id: 'auroraRanger', name: 'Aurora Ranger skin', price: 400, reward: { skin: 'auroraRanger' } },
  { id: 'polarLancer', name: 'Polar Lancer skin', price: 400, reward: { skin: 'polarLancer' } },
  { id: 'glacierSentinel', name: 'Glacier Sentinel skin', price: 450, reward: { skin: 'glacierSentinel' } },
  { id: 'alloyPack', name: '1,000 Alloy', price: 150, reward: { res: { alloy: 1000 } } },
  { id: 'fluxPack', name: '30 Flux Crystals', price: 200, reward: { res: { flux: 30 } } },
  { id: 'starPack', name: '3 Starshards', price: 250, reward: { res: { starshard: 3 } } },
  { id: 'battery', name: 'Battle Battery', price: 100, reward: { items: { battleBattery: 1 } } },
];
export function isDecember(now: number) { return new Date(now).getUTCMonth() === 11; }
export function frostfallUnlocked(now: number): number {
  const d = new Date(now);
  if (d.getUTCMonth() !== 11) return 0;
  return FROSTFALL.filter(f => d.getUTCDate() >= f.day).length;
}

export function xpForLevel(l: number) { return 30 * l + 5 * l * l; }
export function xpLevelOf(xp: number): { level: number; into: number; need: number } {
  let l = 1;
  while (xp >= xpForLevel(l)) { xp -= xpForLevel(l); l++; }
  return { level: l, into: xp, need: xpForLevel(l) };
}

export const CHALLENGE_TTL = 30 * 60000;
