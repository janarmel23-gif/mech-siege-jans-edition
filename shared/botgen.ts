// Generates computer-controlled bases so matchmaking always finds a target,
// and so practice mode can show bases of any Command Core level.
import { BUILDINGS, MAP, EDGE, UNITS, GUARDIANS, HEROES, maxCount, levelCap, guardianSlots, heroCap, TROOP_IDS } from './data.ts';
import { Rng } from './sim.ts';
import type { VillageSnap, Loot, SnapB } from './sim.ts';

const NAMES = ['Rustbucket Ridge', 'Bolt Haven', 'Gearfall', 'Piston Point', 'Cogsworth Keep', 'Iron Hollow', 'Sparkvale',
  'Voltage Bay', 'Copper Crag', 'Steamstack', 'Rivet Rock', 'Dynamo Dunes', 'Socket City', 'Flux Fort', 'Brassbourne'];

export interface BotBase { name: string; snap: VillageSnap; loot: Record<number, Loot>; trophies: number }

export function botVillage(core: number, seed: number, trophies = 0): BotBase {
  core = Math.max(1, Math.min(19, Math.floor(core)));
  const rng = new Rng(seed);
  const occ = new Uint8Array(MAP * MAP);
  const b: SnapB[] = [];
  let uid = 1;
  const free = (x: number, y: number, s: number, gap: number) => {
    if (x < EDGE || y < EDGE || x + s > MAP - EDGE || y + s > MAP - EDGE) return false;
    for (let yy = y - gap; yy < y + s + gap; yy++) for (let xx = x - gap; xx < x + s + gap; xx++) {
      if (xx < 0 || yy < 0 || xx >= MAP || yy >= MAP) continue;
      if (occ[yy * MAP + xx]) return false;
    }
    return true;
  };
  const mark = (x: number, y: number, s: number) => { for (let yy = y; yy < y + s; yy++) for (let xx = x; xx < x + s; xx++) occ[yy * MAP + xx] = 1; };
  const lvlFor = (t: string) => {
    if (t === 'core') return core;
    const cap = levelCap(t, core);
    if (cap <= 0) return 0;
    return Math.max(1, cap - Math.floor(rng.next() * 2.5));
  };
  const put = (t: string, gap: number) => {
    const s = BUILDINGS[t].size;
    const c = Math.floor(MAP / 2 - s / 2);
    const jx = Math.floor(rng.next() * 3) - 1, jy = Math.floor(rng.next() * 3) - 1;
    for (let r = 0; r < MAP; r++) {
      const cands: [number, number][] = [];
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        cands.push([c + dx + jx, c + dy + jy]);
      }
      for (let i = cands.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [cands[i], cands[j]] = [cands[j], cands[i]]; }
      for (const [x, y] of cands) {
        if (free(x, y, s, gap)) {
          const l = lvlFor(t);
          if (l <= 0) return false;
          mark(x, y, s);
          b.push({ u: uid++, t, l, x, y });
          return true;
        }
      }
    }
    return false;
  };
  const types = Object.keys(BUILDINGS);
  put('core', 1);
  const inner = types.filter(t => t !== 'core' && (BUILDINGS[t].cat === 'defense' || BUILDINGS[t].store) && t !== 'sentinelBay');
  const innerList: string[] = [];
  for (const t of inner) {
    let n = maxCount(t, core);
    if (BUILDINGS[t].mergeOnly) n = Math.min(n, 1);
    for (let i = 0; i < n; i++) innerList.push(t);
  }
  for (let i = innerList.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [innerList[i], innerList[j]] = [innerList[j], innerList[i]]; }
  for (const t of innerList) put(t, 1);

  // wall ring around the inner group
  let x0 = MAP, y0 = MAP, x1 = 0, y1 = 0;
  for (const p of b) { const s = BUILDINGS[p.t].size; x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x + s - 1); y1 = Math.max(y1, p.y + s - 1); }
  let walls = maxCount('wall', core);
  const wl = Math.max(1, levelCap('wall', core) - 1);
  const ring = (ax: number, ay: number, bx: number, by: number) => {
    for (let x = ax; x <= bx && walls > 0; x++) for (let y = ay; y <= by && walls > 0; y++) {
      if (x !== ax && x !== bx && y !== ay && y !== by) continue;
      if (x < EDGE || y < EDGE || x >= MAP - EDGE || y >= MAP - EDGE || occ[y * MAP + x]) continue;
      occ[y * MAP + x] = 1; b.push({ u: uid++, t: 'wall', l: wl, x, y }); walls--;
    }
  };
  ring(x0 - 1, y0 - 1, x1 + 1, y1 + 1);

  // traps inside
  for (let i = 0; i < maxCount('mine', core); i++) {
    for (let tries = 0; tries < 40; tries++) {
      const x = x0 + Math.floor(rng.next() * (x1 - x0 + 1)), y = y0 + Math.floor(rng.next() * (y1 - y0 + 1));
      if (!occ[y * MAP + x]) { occ[y * MAP + x] = 1; b.push({ u: uid++, t: 'mine', l: lvlFor('mine'), x, y }); break; }
    }
  }
  const outer = types.filter(t => !inner.includes(t) && t !== 'core' && t !== 'wall' && t !== 'mine');
  for (const t of outer) for (let i = 0; i < maxCount(t, core); i++) put(t, 1);
  if (walls > 0) {
    let ax = MAP, ay = MAP, bx = 0, by = 0;
    for (const p of b) { const s = BUILDINGS[p.t].size; ax = Math.min(ax, p.x); ay = Math.min(ay, p.y); bx = Math.max(bx, p.x + s - 1); by = Math.max(by, p.y + s - 1); }
    ring(ax - 1, ay - 1, bx + 1, by + 1);
  }

  const sentinel = b.find(p => p.t === 'sentinelBay');
  const guardians: { t: string; x: number; y: number }[] = [];
  if (sentinel) {
    const ids = Object.keys(GUARDIANS).filter(g => GUARDIANS[g].unlock <= sentinel.l);
    for (let i = 0; i < guardianSlots(sentinel.l); i++) {
      for (let tries = 0; tries < 60; tries++) {
        const x = x0 + Math.floor(rng.next() * (x1 - x0 + 1)), y = y0 + Math.floor(rng.next() * (y1 - y0 + 1));
        if (!occ[y * MAP + x]) { occ[y * MAP + x] = 1; guardians.push({ t: ids[i % ids.length], x, y }); break; }
      }
    }
  }
  const research: Record<string, number> = {};
  for (const id of TROOP_IDS) research[id] = Math.max(1, Math.min(UNITS[id].max, core - 1));
  const coreTroops = ['scrapper', 'gunner', 'arcMage'].filter(t => UNITS[t].unlock <= Math.max(1, core - 1));
  const snap: VillageSnap = {
    name: NAMES[Math.floor(rng.next() * NAMES.length)], core, b, guardians, sentinel: sentinel?.l ?? 0,
    coreTroop: coreTroops[Math.floor(rng.next() * coreTroops.length)] ?? 'scrapper', research,
  };
  // high-level bots keep a Sentinel Prime at home beside their Mech Hangar
  const hangar = b.find(p => p.t === 'mechHangar');
  if (hangar && core >= HEROES.sentinelPrime.unlock) {
    snap.homeHero = { id: 'sentinelPrime', l: Math.max(1, Math.floor(heroCap('sentinelPrime', core) * 0.6)), eq: [], x: hangar.x + 2, y: Math.min(MAP - 1, hangar.y + 4.6) };
  }
  // loot
  const scale = 3000 * Math.pow(1.5, core - 1) * (0.6 + rng.next() * 0.8);
  const darkScale = core >= 7 ? 60 * Math.pow(1.4, core - 7) * (0.6 + rng.next() * 0.8) : 0;
  const loot: Record<number, Loot> = {};
  const stores = b.filter(p => BUILDINGS[p.t].store), prods = b.filter(p => BUILDINGS[p.t].prod);
  const share = (list: SnapB[], res: 'gold' | 'plasma' | 'dark', total: number) => {
    const l = list.filter(p => (BUILDINGS[p.t].store ?? BUILDINGS[p.t].prod)!.res === res);
    for (const p of l) { (loot[p.u] ||= { gold: 0, plasma: 0, dark: 0 })[res] += Math.floor(total / l.length); }
  };
  for (const r of ['gold', 'plasma'] as const) { share(stores, r, scale * 0.6); share(prods, r, scale * 0.25); }
  share(stores, 'dark', darkScale * 0.7); share(prods, 'dark', darkScale * 0.2);
  const c = b.find(p => p.t === 'core')!;
  loot[c.u] = { gold: Math.floor(scale * 0.15), plasma: Math.floor(scale * 0.15), dark: Math.floor(darkScale * 0.1) };
  return { name: snap.name!, snap, loot, trophies };
}
