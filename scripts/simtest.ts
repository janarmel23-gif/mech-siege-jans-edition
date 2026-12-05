// Quick self-test: runs battles twice with the same inputs and checks the
// results match (determinism), and that economy actions validate.
import { Battle, runBattle } from '../shared/sim.ts';
import type { InputEv } from '../shared/sim.ts';
import { botVillage } from '../shared/botgen.ts';
import { newPlayer, applyAction, armySnap, villageSnap, lootSnap, gemRushCost, collectable, tickState } from '../shared/economy.ts';
import { BUILDINGS, UNITS, SPELLS, HEROES, TROOP_IDS, HERO_IDS, MAX_CORE, bCost, reqCore, researchCost, researchCore, heroCost, heroCap, heroLevelCore, petCost, storageCapAt, SQUADS, squadSize, prodCap, ITEMS, SKINS, EQUIPMENT } from '../shared/data.ts';
import type { Cost } from '../shared/data.ts';
import { autoLayout } from '../shared/layout.ts';
import { OFFERS, SCENERIES, AURAS, dailyOffers } from '../shared/shop.ts';

let fails = 0;
const check = (name: string, ok: boolean, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${info}`); if (!ok) fails++; };

for (const core of [1, 5, 9, 13, 17, 19]) {
  const bot = botVillage(core, 1234 + core);
  const army = {
    troops: { scrapper: 30, gunner: 30, bulwark: 6, airship: 4, arcMage: 6, juggernaut: 2, teslaColossus: 1, cryoWalker: 1, breacher: 4, repairDrone: 1 },
    spells: { ionStrike: 2, overclock: 2, nanite: 1, cryoPulse: 1, overdrive: 1 }, squads: { scrapperSquad: 1, mageSquad: 1, swarmSquad: 1, siegeSquad: 1, medicSquad: 1 },
    heroes: ['titanBrawler', 'voltRanger', 'hoverWraith', 'aegisCore', 'lancerPrime', 'infernoDrake'].map(id => ({ id, l: 20, eq: [], pet: { id: 'sparkDrone', l: 3 } })),
    research: { scrapper: 6, gunner: 6, bulwark: 5, airship: 5, arcMage: 5, juggernaut: 4, teslaColossus: 3, cryoWalker: 3, breacher: 4, repairDrone: 3 }, squadLevel: 2,
  };
  const setup = { seed: 99, village: bot.snap, army, loot: bot.loot };
  const evs: InputEv[] = [];
  let t = 0;
  for (const id of Object.keys(army.troops)) for (let i = 0; i < (army.troops as any)[id]; i++) evs.push({ t: t++, k: 'd', id, x: 1 + (i % 6), y: 10 + (i % 30) });
  for (const h of army.heroes) evs.push({ t: t++, k: 'h', id: h.id, x: 2, y: 25 });
  evs.push({ t: 300, k: 'a', id: 'titanBrawler' }, { t: 310, k: 'a', id: 'lancerPrime' }, { t: 320, k: 'a', id: 'infernoDrake' });
  evs.push({ t: 100, k: 's', id: 'overclock', x: 15, y: 25 }, { t: 120, k: 's', id: 'ionStrike', x: 25, y: 25 }, { t: 130, k: 's', id: 'overdrive', x: 18, y: 25 });
  evs.push({ t: 50, k: 'q', id: 'scrapperSquad', x: 2, y: 40 }, { t: 51, k: 'q', id: 'mageSquad', x: 2, y: 42 }, { t: 52, k: 'q', id: 'swarmSquad', x: 3, y: 44 }, { t: 53, k: 'q', id: 'siegeSquad', x: 3, y: 30 }, { t: 54, k: 'q', id: 'medicSquad', x: 3, y: 34 });
  const t0 = Date.now();
  const a = runBattle(setup, evs);
  const ms = Date.now() - t0;
  const b = runBattle(setup, a.log);
  check(`core ${core} battle deterministic`, JSON.stringify(a.result) === JSON.stringify(b.result), `${a.result.stars}★ ${a.result.pct}% in ${a.result.ticks} ticks, ${ms}ms, ${bot.snap.b.length} buildings`);
}

const now = Date.now();
const s = newPlayer('Tester', now, true);
let ok = true;
try {
  applyAction(s, { type: 'build', t: 'wall', x: 10, y: 10 }, now);
  applyAction(s, { type: 'upgrade', u: 1 }, now);
  applyAction(s, { type: 'finish', job: 1 }, now);
  applyAction(s, { type: 'collectAll' }, now + 3600000);
} catch (e: any) { ok = false; console.log(e.message); }
check('economy actions', ok && s.b[0].l === 2);
let threw = false;
try { applyAction(s, { type: 'build', t: 'core', x: 3, y: 3 }, now); } catch { threw = true; }
check('cannot build a second core', threw);
const fresh = newPlayer('Fresh', now);
let armyOk = true;
try { applyAction(fresh, { type: 'army', army: structuredClone(fresh.army) }, now); } catch (e: any) { armyOk = false; console.log(e.message); }
check('starting army is valid', armyOk);
const own = new Battle({ seed: 1, village: villageSnap(s), army: armySnap(s), loot: lootSnap(s, now) });
check('own village snapshot', own.buildings.length > 5);

// every cost must fit in the storages a player can have when it becomes available
const over: string[] = [];
const fits = (what: string, c: Cost, core: number) => { for (const r of ['gold', 'plasma', 'dark'] as const) { const cap = storageCapAt(core, r); if (c[r] && cap > 0 && c[r]! > cap) over.push(`${what} ${r} ${c[r]} > ${cap} @core ${core}`); } };
for (const id in BUILDINGS) for (let l = 1; l <= (id === 'core' ? MAX_CORE : BUILDINGS[id].max); l++) { const core = id === 'core' ? l - 1 : reqCore(id, l); if (core >= 1) fits(`${id} L${l}`, bCost(id, l), core); }
for (const id of [...TROOP_IDS, ...Object.keys(SPELLS)]) for (let to = 2; to <= (UNITS[id] ?? SPELLS[id]).max; to++) fits(`research ${id} ${to}`, researchCost(id, to), researchCore(id, to));
for (const id of HERO_IDS) for (let l = 2; l <= heroCap(id, MAX_CORE); l++) fits(`robot ${id} ${l}`, heroCost(id, l), Math.min(MAX_CORE, heroLevelCore(id, l)));
for (let l = 2; l <= 10; l++) fits(`pet ${l}`, petCost(l), reqCore('droneBay', Math.max(1, l - 2)));
check('every cost fits in storage when unlocked', !over.length, over.slice(0, 5).join('; '));
// gem rush: upgrades instantly with no builder, pays gems for time and missing resources
{
  const p = newPlayer('Rusher', now);
  const core = p.b.find(b => b.t === 'core')!;
  p.res.gold = 0; p.res.gems = 100000;
  const want = gemRushCost(p, core);
  const gemsBefore = p.res.gems;
  let err = '';
  try { applyAction(p, { type: 'gemUpgrade', u: core.u }, now); } catch (e: any) { err = e.message; }
  check('gem rush upgrades instantly', !err && core.l === 2 && !p.jobs.length && gemsBefore - p.res.gems === want && want > 0, err || `${want} gems`);
  p.res.gems = 0;
  let threw = false;
  try { applyAction(p, { type: 'gemUpgrade', u: core.u }, now); } catch { threw = true; }
  check('gem rush needs enough gems', threw && core.l === 2);
  // the Gem Extractor makes gems that raiders cannot steal
  const ge = { u: 999, t: 'gemExtractor', l: 3, x: 5, y: 5, c: now - 48 * 3600000 };
  p.b.push(ge);
  const loot = lootSnap(p, now);
  check('gems cannot be raided', !loot[999] && Math.floor(collectable(ge, now)) === prodCap('gemExtractor', 3));
}

// auto-arrange makes a valid base for every style and Core level
{
  const bad: string[] = [];
  for (const core of [3, 8, 13, 19]) for (const style of ['hybrid', 'trophy', 'farming'] as const) {
    const p = newPlayer('Arranger', now);
    p.b = structuredClone(botVillage(core, 77 + core).snap.b).map((b: any) => ({ u: b.u, t: b.t, l: b.l, x: b.x, y: b.y }));
    const lay = autoLayout(p.b, style);
    if (!lay.length) { bad.push(`${style} core ${core}: did not fit`); continue; }
    try { applyAction(p, { type: 'importLayout', layout: lay }, now); } catch (e: any) { bad.push(`${style} core ${core}: ${e.message}`); continue; }
    const c = p.b.find(b => b.t === 'core')!;
    const centre = Math.abs(c.x + 2 - 25) + Math.abs(c.y + 2 - 25);
    if (style !== 'farming' && centre > 4) bad.push(`${style} core ${core}: Command Core not central`);
  }
  check('auto-arrange layouts fit (hybrid, trophy, farming)', !bad.length, bad.slice(0, 4).join('; '));
}

// shop: limits, daily refresh, decorations, unlock levels, sceneries
{
  const errs: string[] = [];
  const tryAct = (p: any, a: any, t = now) => { try { applyAction(p, a, t); return ''; } catch (e: any) { return e.message as string; } };
  const p = newPlayer('Shopper', now);
  p.res.gems = 50000; p.res.credits = 5000; p.res.starshard = 200;
  const daily = dailyOffers(now)[0];
  if (tryAct(p, { type: 'shopBuy', id: daily.id })) errs.push('daily buy failed');
  if (!tryAct(p, { type: 'shopBuy', id: daily.id })) errs.push('daily limit not enforced');
  const tomorrow = now + 86400000;
  tickState(p, tomorrow);
  if (p.shop.bought[daily.id]) errs.push('daily purchases not reset next day');
  if (tryAct(p, { type: 'shopBuy', id: 'xLamp' }) || p.decos.lampPost !== 1) errs.push('decoration buy failed');
  if (tryAct(p, { type: 'build', t: 'lampPost', x: 5, y: 5 })) errs.push('placing an owned decoration failed');
  if (!tryAct(p, { type: 'build', t: 'lampPost', x: 7, y: 5 })) errs.push('placed more decorations than owned');
  if (villageSnap(p).b.some(b => b.t === 'lampPost')) errs.push('decoration appears in battle');
  if (!tryAct(p, { type: 'shopBuy', id: 'tAlloy' })) errs.push('Trader open before its Core level');
  if (!tryAct(p, { type: 'shopBuy', id: 'fBust' })) errs.push('Fancy Shop open before its Core level');
  if (tryAct(p, { type: 'shopBuy', id: 'sAutumn' }) || tryAct(p, { type: 'setScenery', id: 'autumn' }) || p.scenery !== 'autumn') errs.push('scenery buy/use failed');
  if (!tryAct(p, { type: 'shopBuy', id: 'sAutumn' })) errs.push('scenery bought twice');
  if (!tryAct(p, { type: 'setScenery', id: 'ember' })) errs.push('used a scenery not owned');
  if (tryAct(p, { type: 'shopBuy', id: 'mChip' }) || tryAct(p, { type: 'shopBuy', id: 'mChip' })) errs.push('medal shop should be unlimited');
  const old: any = newPlayer('Old', now); delete old.shop; delete old.decos; delete old.sceneries; delete old.scenery;
  tickState(old, now);
  if (!old.shop || !old.decos || old.scenery !== 'tropical') errs.push('old saves not upgraded');
  for (const o of Object.values(OFFERS)) {
    const r = o.reward;
    if (r.deco) for (const id in r.deco) if (BUILDINGS[id]?.cat !== 'deco') errs.push(`${o.id}: unknown decoration ${id}`);
    if (r.scenery && !SCENERIES[r.scenery]) errs.push(`${o.id}: unknown scenery`);
    if (r.aura && !AURAS[r.aura]) errs.push(`${o.id}: unknown effect`);
    if (r.items) for (const id in r.items) if (!ITEMS[id]) errs.push(`${o.id}: unknown item ${id}`);
    if (r.skin && !SKINS[r.skin]) errs.push(`${o.id}: unknown skin`);
  }
  check('shop: offers, limits, decorations, sceneries', !errs.length, errs.slice(0, 4).join('; '));
}

// every squad lands all of its members, and abilities only apply from squad level 2
const sqBad: string[] = [];
for (const id in SQUADS) {
  for (const sl of [1, 2]) {
    const bot = botVillage(12, 55);
    const b = new Battle({ seed: 3, village: bot.snap, army: { troops: {}, spells: {}, squads: { [id]: 1 }, heroes: [], research: {}, squadLevel: sl }, loot: bot.loot });
    const before = b.units.length;
    b.input({ t: 0, k: 'q', id, x: 1, y: 20 });
    b.step();
    const landed = b.units.slice(before);
    if (landed.length !== squadSize(SQUADS[id])) sqBad.push(`${id} landed ${landed.length}`);
    if (SQUADS[id].mix.some(([u]) => !UNITS[u])) sqBad.push(`${id} unknown unit`);
    if (sl === 1 && landed.some(u => u.buffs.length || u.firstHit !== 1)) sqBad.push(`${id} ability before level 2`);
  }
}
check(`all ${Object.keys(SQUADS).length} squads deploy correctly`, !sqBad.length, sqBad.join('; '));
// the five newer robots: abilities, Royal Bond, amphibious landing and the home guard
{
  const errs: string[] = [];
  const NEW = ['forgeWarden', 'tidebreaker', 'ironSovereign', 'empressVela', 'sentinelPrime'];
  for (const id of NEW) {
    if (!HEROES[id]) { errs.push(`${id} missing`); continue; }
    if (heroCap(id, MAX_CORE) < 25) errs.push(`${id} can only reach level ${heroCap(id, MAX_CORE)}`);
    if (Object.values(EQUIPMENT).filter(e => e.hero === id && e.source === 'starter').length < 2) errs.push(`${id} needs 2 starter equipment`);
    if (!Object.values(SKINS).some(k => k.hero === id)) errs.push(`${id} has no skin`);
  }
  const bot = botVillage(17, 4242);
  const eqAll = (id: string) => Object.values(EQUIPMENT).filter(e => e.hero === id).slice(-2).map(e => ({ id: e.id, l: 10 }));
  const army = { troops: { scrapper: 20, gunner: 20, juggernaut: 2 }, spells: {}, squads: {}, research: { scrapper: 6, gunner: 6, juggernaut: 4 }, squadLevel: 1,
    heroes: NEW.slice(0, 4).map(id => ({ id, l: 20, eq: eqAll(id), pet: id === 'ironSovereign' ? { id: 'crownFalcon', l: 3 } : undefined })) };
  const setup = { seed: 7, village: bot.snap, army, loot: bot.loot };
  const evs: InputEv[] = [];
  let t = 0;
  for (const id of Object.keys(army.troops)) for (let i = 0; i < (army.troops as any)[id]; i++) evs.push({ t: t++, k: 'd', id, x: 1 + (i % 4), y: 12 + (i % 26) });
  for (const h of army.heroes) evs.push({ t: t++, k: 'h', id: h.id, x: 2, y: 24 });
  for (const [i, id] of NEW.slice(0, 4).entries()) evs.push({ t: 150 + i * 20, k: 'a', id });
  const a = runBattle(setup, evs);
  const b = runBattle(setup, a.log);
  if (JSON.stringify(a.result) !== JSON.stringify(b.result)) errs.push('new robot battle not deterministic');
  if (a.result.abilities !== 4) errs.push(`expected 4 abilities, got ${a.result.abilities}`);
  // Royal Bond
  const rb = new Battle(setup);
  rb.input({ t: 0, k: 'h', id: 'ironSovereign', x: 2, y: 24 }); rb.input({ t: 0, k: 'h', id: 'empressVela', x: 2, y: 25 });
  rb.step();
  const king = rb.units.find(u => u.type === 'ironSovereign')!;
  if (!rb.events.some(e => e.e === 'bond') || king.maxHp <= king.hp - 1 || king.maxHp === Math.round(king.maxHp / 1.1)) errs.push('Royal Bond did not apply');
  // amphibious: Tidebreaker lands in the red zone, others cannot
  const ab = new Battle(setup);
  let red = -1;
  for (let i = 0; i < ab.noDeploy.length && red < 0; i++) if (ab.noDeploy[i] && ab.occ[i] < 0) red = i;
  const rx = (red % 50) + 0.5, ry = Math.floor(red / 50) + 0.5;
  if (!ab.canDeploy('h', 'tidebreaker', rx, ry)) errs.push('Tidebreaker cannot land in the red zone');
  if (ab.canDeploy('h', 'ironSovereign', rx, ry)) errs.push('a normal robot landed in the red zone');
  // home guard
  if (!bot.snap.homeHero) errs.push('core 17 bot has no home guard');
  else if (!new Battle(setup).units.some(u => u.type === 'sentinelPrime' && u.side === 1)) errs.push('home guard did not spawn');
  check('new robots: abilities, Royal Bond, amphibious, home guard', !errs.length, errs.join('; ') || `${a.result.stars}★ ${a.result.pct}%`);
}
process.exit(fails ? 1 : 0);
