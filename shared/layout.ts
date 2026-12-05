// ============================================================================
// Auto-arrange: builds a ring-and-compartment base from the buildings you own.
//   hybrid  - Command Core and storages share the walled centre, ringed by the
//             strongest defenses; outer defenses and traps sit between two wall
//             rings; collectors and army buildings form a buffer outside.
//   trophy  - the centre is all Core and splash/air defenses; storages move out
//             to the middle ring.
//   farming - storages take the centre; the Core moves to the middle ring.
// Pure and deterministic, so it can be tested and the server re-checks the result
// through the normal importLayout action.
// ============================================================================
import { BUILDINGS, MAP, EDGE } from './data.ts';
import type { Bld } from './economy.ts';

export type LayoutStyle = 'hybrid' | 'trophy' | 'farming';
export const LAYOUT_STYLES: Record<LayoutStyle, { name: string; desc: string }> = {
  hybrid: { name: 'Hybrid', desc: 'Protects trophies and loot: Core and storages in the walled centre, defenses spread to cover each other.' },
  trophy: { name: 'Trophy', desc: 'Protects the Command Core: strongest defenses packed around it, storages in the middle ring.' },
  farming: { name: 'Farming', desc: 'Protects your loot: storages in the centre, the Command Core out in the middle ring.' },
};

const C = MAP / 2;                       // map centre (tile coordinate)
const INNER = { lo: C - 10, hi: C + 9 }; // inner wall square (perimeter tiles)
const OUTER = { lo: C - 16, hi: C + 15 }; // outer wall square
const KEY_DEF = new Set(['mortar', 'teslaCoil', 'scatterCannon', 'rocketSpire', 'thornPylon', 'flakCannon']);

type Zone = 'inner' | 'mid' | 'outer';
const inRect = (x: number, y: number, z: number, lo: number, hi: number) => x >= lo && y >= lo && x + z - 1 <= hi && y + z - 1 <= hi;
const overlaps = (x: number, y: number, z: number, lo: number, hi: number) => x <= hi && x + z - 1 >= lo && y <= hi && y + z - 1 >= lo;
const zoneOk: Record<Zone, (x: number, y: number, z: number) => boolean> = {
  inner: (x, y, z) => inRect(x, y, z, INNER.lo + 1, INNER.hi - 1),
  mid: (x, y, z) => inRect(x, y, z, OUTER.lo + 1, OUTER.hi - 1) && !overlaps(x, y, z, INNER.lo, INNER.hi),
  outer: (x, y, z) => !overlaps(x, y, z, OUTER.lo, OUTER.hi),
};

/** Wall tiles in the order they should be filled: inner ring, spokes that split the middle ring into compartments, outer ring. */
function wallPlan(): [number, number][] {
  const out: [number, number][] = [];
  const ring = (lo: number, hi: number) => {
    // start from the middle of each side so a short supply still guards every direction
    const tiles: [number, number][] = [];
    for (let i = lo; i <= hi; i++) tiles.push([i, lo], [i, hi]);
    for (let i = lo + 1; i < hi; i++) tiles.push([lo, i], [hi, i]);
    const mid = (lo + hi) / 2;
    const key = (t: [number, number]) => Math.min(Math.abs(t[0] - mid), Math.abs(t[1] - mid)); // distance from a side's midpoint
    tiles.sort((a, b) => key(a) - key(b));
    return tiles;
  };
  out.push(...ring(INNER.lo, INNER.hi));
  for (let d = INNER.lo - 1; d > OUTER.lo; d--) out.push([C, d], [C, MAP - 1 - d], [d, C], [MAP - 1 - d, C]);
  out.push(...ring(OUTER.lo, OUTER.hi));
  return out;
}

export function autoLayout(buildings: Bld[], style: LayoutStyle = 'hybrid'): { t: string; x: number; y: number }[] {
  const grid = new Uint8Array(MAP * MAP); // 0 free, 1 wall, 2 building
  const pos = new Map<number, { x: number; y: number }>();
  const fits = (x: number, y: number, z: number, margin: boolean) => {
    if (x < EDGE || y < EDGE || x + z > MAP - EDGE || y + z > MAP - EDGE) return false;
    for (let j = y; j < y + z; j++) for (let i = x; i < x + z; i++) if (grid[j * MAP + i]) return false;
    if (margin) for (let j = y - 1; j <= y + z; j++) for (let i = x - 1; i <= x + z; i++) {
      if (i < 0 || j < 0 || i >= MAP || j >= MAP) continue;
      if (grid[j * MAP + i] === 2) return false;
    }
    return true;
  };
  const mark = (x: number, y: number, z: number, v: number) => { for (let j = y; j < y + z; j++) for (let i = x; i < x + z; i++) grid[j * MAP + i] = v; };
  // nearest free spot to a target point, inside the zone if possible
  const spot = (tx: number, ty: number, z: number, zone: Zone | null) => {
    const ox = Math.round(tx - z / 2), oy = Math.round(ty - z / 2);
    for (const margin of [true, false]) for (const strict of zone ? [true, false] : [false]) {
      for (let d = 0; d < MAP; d++) {
        for (let k = -d; k <= d; k++) for (const [x, y] of [[ox + k, oy - d], [ox + k, oy + d], [ox - d, oy + k], [ox + d, oy + k]]) {
          if (strict && !zoneOk[zone!](x, y, z)) continue;
          if (fits(x, y, z, margin)) return { x, y };
        }
      }
    }
    return null;
  };

  const walls = buildings.filter(b => b.t === 'wall').sort((a, b) => a.u - b.u);
  const plan = wallPlan();
  walls.forEach((w, i) => { if (i < plan.length) { const [x, y] = plan[i]; pos.set(w.u, { x, y }); mark(x, y, 1, 1); } });

  // decide each building's zone and preferred distance from the centre
  type Item = { b: Bld; z: number; zone: Zone; r: number };
  const items: Item[] = [];
  for (const b of buildings) {
    if (b.t === 'wall') continue;
    const d = BUILDINGS[b.t]; const z = d.size;
    let zone: Zone = 'outer', r = 19.5;
    const store = !!d.store;
    if (b.t === 'core') { zone = style === 'farming' ? 'mid' : 'inner'; r = style === 'farming' ? 13 : 0; }
    else if (store) { zone = style === 'trophy' ? 'mid' : 'inner'; r = style === 'trophy' ? 13 : style === 'farming' ? 3.5 : 5; }
    else if (b.t === 'allianceBeacon') { zone = 'inner'; r = 3; }
    else if (KEY_DEF.has(b.t)) { zone = 'inner'; r = 7; }
    else if (d.cat === 'defense' || b.t === 'sentinelBay') { zone = 'mid'; r = 13; }
    else if (d.cat === 'trap') { zone = 'mid'; r = 12; }
    items.push({ b, z, zone, r });
  }
  // place big and central things first; spread each group evenly round the circle, interleaving types
  const order: Zone[] = ['inner', 'mid', 'outer'];
  let unplaced = 0;
  for (const zone of order) {
    const group = items.filter(it => it.zone === zone).sort((a, b) => a.r - b.r || b.z - a.z);
    // bands of equal radius, types interleaved so the same building type ends up on opposite sides
    const bands = new Map<number, Item[]>();
    for (const it of group) { const l = bands.get(it.r) ?? []; l.push(it); bands.set(it.r, l); }
    let bandNo = 0;
    for (const [r, list] of bands) {
      const byType = new Map<string, Item[]>();
      for (const it of list.sort((a, b) => a.b.u - b.b.u)) { const l = byType.get(it.b.t) ?? []; l.push(it); byType.set(it.b.t, l); }
      const queues = [...byType.values()].sort((a, b) => b.length - a.length);
      const mixed: Item[] = [];
      while (queues.some(q => q.length)) for (const q of queues) { const it = q.shift(); if (it) mixed.push(it); }
      const off = bandNo++ * 0.7 + 0.4;
      mixed.forEach((it, i) => {
        const a = off + (i / mixed.length) * Math.PI * 2;
        const p = spot(C + Math.cos(a) * r, C + Math.sin(a) * r, it.z, it.zone);
        if (!p) { unplaced++; return; }
        pos.set(it.b.u, p); mark(p.x, p.y, it.z, 2);
      });
    }
  }
  // walls left over after the plan is full stay where they were if that tile is still free
  for (const w of walls) if (!pos.has(w.u)) { const p = spot(w.x, w.y, 1, null); if (p) { pos.set(w.u, p); mark(p.x, p.y, 1, 1); } else unplaced++; }
  if (unplaced) return [];
  return [...buildings].sort((a, b) => a.t < b.t ? -1 : a.t > b.t ? 1 : a.u - b.u).map(b => ({ t: b.t, ...pos.get(b.u)! }));
}
