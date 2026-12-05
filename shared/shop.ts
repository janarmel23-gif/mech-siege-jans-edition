// ============================================================================
// The Shop: special & daily offers, gem and medal (Citadel Credit) items,
// permanent decorations, the Fancy Shop (Starshards), the weekly Trader and
// island sceneries, priced in in-game currencies; plus real-money gem packs
// (GEM_PACKS, paid through PayMongo, see server/payments.ts).
// ============================================================================
import type { Cost, Reward } from './data.ts';

export type ShopSection = 'special' | 'seasonal' | 'daily' | 'medals' | 'deco' | 'fancy' | 'trader' | 'scenery';
export type Period = 'once' | 'day' | 'week' | 'month' | 'none';

export interface Offer {
  id: string; section: ShopSection; name: string; desc: string; icon: string;
  price: Cost; reward: Reward;
  limit?: number;       // purchases per period (see periodOf)
  was?: Cost;           // original price, shown crossed out
  badge?: string;       // e.g. "5× value"
  unlock?: number;      // Command Core needed
  gemCore?: number;     // Trader: gem offers need this Core
  december?: boolean;   // only during Frostfall (December)
  notDecember?: boolean;
  event?: boolean;      // paid with event currency
}

export const SCENERIES: Record<string, { name: string; desc: string }> = {
  tropical: { name: 'Tropical Isle', desc: 'Sunny beaches, palm trees and green forests. Free for everyone.' },
  autumn: { name: 'Autumn Harbor', desc: 'Copper forests, golden grass and a calm teal sea.' },
  twilight: { name: 'Twilight Lagoon', desc: 'A violet dusk sky, warm lantern light and a deep blue lagoon.' },
  frozen: { name: 'Frozen Fjord', desc: 'Snow all year round, icy water and frosted pines.' },
  ember: { name: 'Ember Reef', desc: 'Dark volcanic sand, ash-grey cliffs and a glowing ember sea.' },
};

export const AURAS: Record<string, { name: string; color: string; desc: string }> = {
  ember: { name: 'Ember Charge', color: '#ff7a2a', desc: 'A fiery ring pulses around your Command Core.' },
  frost: { name: 'Frost Charge', color: '#9fe8ff', desc: 'Icy light swirls around your Command Core.' },
  nova: { name: 'Nova Charge', color: '#c38bff', desc: 'A violet energy halo for your Command Core.' },
  gilded: { name: 'Gilded Charge', color: '#ffd84a', desc: 'Rare golden glow. Shows everyone you made it.' },
};

const O = (o: Offer) => o;
export const OFFERS: Record<string, Offer> = Object.fromEntries([
  // ---------------------------------------------------------- special offers (one per account)
  O({ id: 'starterPack', section: 'special', name: 'Starter Pack', icon: '🎁', desc: 'A big head start: gold, plasma and builder chips.', price: { gems: 250 }, reward: { res: { gold: 20000, plasma: 20000 }, items: { overclockChip: 2 } }, limit: 1, badge: '5× value' }),
  O({ id: 'builderBundle', section: 'special', name: 'Builder Bundle', icon: '🔨', desc: 'Finish a long upgrade and speed up the rest.', price: { gems: 600 }, reward: { items: { instantBlueprint: 1, overclockChip: 3 } }, limit: 1, badge: '2× value' }),
  O({ id: 'oreCrate', section: 'special', name: 'Ore Crate', icon: '⛏️', desc: 'Alloy, Flux and Starshards for robot equipment.', price: { gems: 450 }, reward: { res: { alloy: 3000, flux: 120, starshard: 10 } }, limit: 1, badge: '3× value' }),
  O({ id: 'auroraPack', section: 'special', name: 'Aurora Ranger Pack', icon: '🎨', desc: 'The Aurora Ranger skin plus a special-edition Crystal Spire decoration.', price: { gems: 900 }, reward: { skin: 'auroraRanger', deco: { crystalSpire: 1 } }, limit: 1, badge: 'Special edition' }),
  O({ id: 'royalCourtPack', section: 'special', name: 'Royal Court Pack', icon: '👑', desc: 'The Obsidian Sovereign and Moonlit Empress skins for your robot royals.', price: { gems: 1100 }, reward: { skin: 'obsidianSovereign', skins: ['moonlitEmpress'] }, limit: 1, badge: '2 skins' }),
  O({ id: 'brassWardenSkin', section: 'special', name: 'Brass Warden Skin', icon: '🔧', desc: 'A polished brass look for the Forge Warden.', price: { gems: 400 }, reward: { skin: 'brassWarden' }, limit: 1 }),
  O({ id: 'abyssTideSkin', section: 'special', name: 'Abyss Tidebreaker Skin', icon: '🌊', desc: 'A deep-sea look for the Tidebreaker.', price: { gems: 400 }, reward: { skin: 'abyssTidebreaker' }, limit: 1 }),
  O({ id: 'twilightPack', section: 'special', name: 'Twilight Scenery Pack', icon: '🌆', desc: 'The Twilight Lagoon scenery and 4 Solar Lamps to light it.', price: { gems: 1200 }, reward: { scenery: 'twilight', deco: { lampPost: 4 } }, limit: 1, badge: 'Scenery' }),
  // ---------------------------------------------------------- seasonal packs (once a month)
  O({ id: 'frostfallPack', section: 'seasonal', name: 'Frostfall Pack', icon: '❄️', desc: 'Frozen Fjord scenery, a Frost Globe, Frost Tokens and a Battle Battery.', price: { gems: 800 }, reward: { scenery: 'frozen', deco: { frostGlobe: 1 }, res: { frost: 300 }, items: { battleBattery: 1 } }, limit: 1, december: true, badge: 'Winter only' }),
  O({ id: 'monthlyCrate', section: 'seasonal', name: 'Monthly Supply Crate', icon: '📦', desc: 'Resources and lab accelerators. A new one every month.', price: { gems: 500 }, reward: { res: { gold: 60000, plasma: 60000 }, items: { labAccelerator: 2 } }, limit: 1, notDecember: true, badge: '3× value' }),
  O({ id: 'emberPack', section: 'seasonal', name: 'Ember Reef Pack', icon: '🌋', desc: 'The Ember Reef scenery and an Ember Charge for your Command Core.', price: { gems: 1500 }, reward: { scenery: 'ember', aura: 'ember' }, limit: 1, badge: 'Scenery' }),
  // ---------------------------------------------------------- daily deals (4 a day, one of each)
  O({ id: 'dGold', section: 'daily', name: 'Gold Crate', icon: '🪙', desc: '8,000 gold.', price: { gems: 20 }, was: { gems: 40 }, reward: { res: { gold: 8000 } }, limit: 1 }),
  O({ id: 'dPlasma', section: 'daily', name: 'Plasma Cells', icon: '🧪', desc: '8,000 plasma.', price: { gems: 20 }, was: { gems: 40 }, reward: { res: { plasma: 8000 } }, limit: 1 }),
  O({ id: 'dDark', section: 'daily', name: 'Dark Matter Vial', icon: '🟣', desc: '400 dark matter.', price: { gems: 40 }, was: { gems: 80 }, reward: { res: { dark: 400 } }, limit: 1, unlock: 7 }),
  O({ id: 'dChip', section: 'daily', name: 'Overclock Chip', icon: '⚙️', desc: 'Speeds up every builder job by 1 hour.', price: { gems: 50 }, was: { gems: 80 }, reward: { items: { overclockChip: 1 } }, limit: 1 }),
  O({ id: 'dLab', section: 'daily', name: 'Lab Accelerator', icon: '🔬', desc: 'Speeds up research by 1 hour.', price: { gems: 50 }, was: { gems: 80 }, reward: { items: { labAccelerator: 1 } }, limit: 1 }),
  O({ id: 'dAlloy', section: 'daily', name: 'Alloy Bundle', icon: '🔩', desc: '1,500 alloy.', price: { gems: 60 }, was: { gems: 100 }, reward: { res: { alloy: 1500 } }, limit: 1 }),
  O({ id: 'dFlux', section: 'daily', name: 'Flux Crystals', icon: '🔷', desc: '40 flux.', price: { gems: 90 }, was: { gems: 150 }, reward: { res: { flux: 40 } }, limit: 1 }),
  O({ id: 'dShard', section: 'daily', name: 'Starshards', icon: '✴️', desc: '5 Starshards for the Fancy Shop.', price: { gems: 150 }, was: { gems: 250 }, reward: { res: { starshard: 5 } }, limit: 1 }),
  O({ id: 'dBattery', section: 'daily', name: 'Battle Battery', icon: '🔋', desc: '+30% battle loot for 2 hours.', price: { gems: 35 }, was: { gems: 60 }, reward: { items: { battleBattery: 1 } }, limit: 1 }),
  O({ id: 'dChest', section: 'daily', name: 'Alloy Chest', icon: '🧰', desc: 'Opens into Alloy, Flux and sometimes Starshards.', price: { gems: 70 }, was: { gems: 100 }, reward: { items: { alloyChest: 1 } }, limit: 1 }),
  O({ id: 'dLamp', section: 'daily', name: 'Solar Lamp', icon: '💡', desc: 'A decoration for your base.', price: { gems: 15 }, was: { gems: 30 }, reward: { deco: { lampPost: 1 } }, limit: 1 }),
  // ---------------------------------------------------------- medal shop (Citadel Credits, unlimited)
  O({ id: 'mChip', section: 'medals', name: 'Overclock Chip', icon: '⚙️', desc: 'Speeds up every builder job by 1 hour.', price: { credits: 600 }, reward: { items: { overclockChip: 1 } } }),
  O({ id: 'mLab', section: 'medals', name: 'Lab Accelerator', icon: '🔬', desc: 'Speeds up research by 1 hour.', price: { credits: 600 }, reward: { items: { labAccelerator: 1 } } }),
  O({ id: 'mAlloy', section: 'medals', name: 'Alloy Bundle', icon: '🔩', desc: '1,000 alloy.', price: { credits: 400 }, reward: { res: { alloy: 1000 } } }),
  O({ id: 'mShard', section: 'medals', name: 'Starshards', icon: '✴️', desc: '3 Starshards for the Fancy Shop.', price: { credits: 900 }, reward: { res: { starshard: 3 } } }),
  O({ id: 'mBattery', section: 'medals', name: 'Battle Battery', icon: '🔋', desc: '+30% battle loot for 2 hours.', price: { credits: 450 }, reward: { items: { battleBattery: 1 } } }),
  O({ id: 'mBlueprint', section: 'medals', name: 'Instant Blueprint', icon: '📐', desc: 'Instantly finishes your longest builder job.', price: { credits: 2500 }, reward: { items: { instantBlueprint: 1 } } }),
  // ---------------------------------------------------------- permanent decorations
  O({ id: 'xLamp', section: 'deco', name: 'Solar Lamp', icon: '💡', desc: 'Glows softly at the edge of your paths.', price: { gems: 30 }, reward: { deco: { lampPost: 1 } } }),
  O({ id: 'xFlowers', section: 'deco', name: 'Flower Bed', icon: '🌷', desc: 'A raised bed of bright flowers.', price: { gems: 25 }, reward: { deco: { flowerBed: 1 } } }),
  O({ id: 'xPalm', section: 'deco', name: 'Palm Planter', icon: '🌴', desc: 'A potted palm for a tropical touch.', price: { gems: 60 }, reward: { deco: { palmPlanter: 1 } } }),
  O({ id: 'xFountain', section: 'deco', name: 'Plasma Fountain', icon: '⛲', desc: 'A fountain of glowing plasma.', price: { gems: 300 }, reward: { deco: { fountain: 1 } } }),
  O({ id: 'xBanner', section: 'deco', name: 'Alliance Banner', icon: '🚩', desc: 'Fly your colours. Bought with Citadel Credits.', price: { credits: 150 }, reward: { deco: { bannerPole: 1 } } }),
  O({ id: 'xMechStatue', section: 'deco', name: 'League Mech Statue', icon: '🗿', desc: 'A bronze mech for proud raiders. Bought with Citadel Credits.', price: { credits: 900 }, reward: { deco: { mechStatue: 1 } } }),
  O({ id: 'xChampion', section: 'deco', name: 'Champion Statue', icon: '🏆', desc: 'Limited edition: one per account.', price: { credits: 2500 }, reward: { deco: { championStatue: 1 } }, limit: 1, badge: 'Limited edition' }),
  O({ id: 'xGlobe', section: 'deco', name: 'Frost Globe', icon: '🔮', desc: 'Frostfall only. Bought with Frost Tokens.', price: { frost: 250 }, reward: { deco: { frostGlobe: 1 } }, december: true, event: true, badge: 'Winter only' }),
  // ---------------------------------------------------------- fancy shop (Starshards)
  O({ id: 'fChrome', section: 'fancy', name: 'Chrome Colossus Statue', icon: '🤖', desc: 'A towering polished-chrome statue.', price: { starshard: 60 }, reward: { deco: { chromeStatue: 1 } }, limit: 1 }),
  O({ id: 'fBust', section: 'fancy', name: 'Engineer Bust', icon: '👷', desc: 'A tribute to your hard-working builders.', price: { starshard: 30 }, reward: { deco: { engineerBust: 1 } }, limit: 1 }),
  O({ id: 'fEmber', section: 'fancy', name: 'Ember Charge', icon: '🔥', desc: AURAS.ember.desc, price: { starshard: 40 }, reward: { aura: 'ember' }, limit: 1 }),
  O({ id: 'fFrost', section: 'fancy', name: 'Frost Charge', icon: '🧊', desc: AURAS.frost.desc, price: { starshard: 40 }, reward: { aura: 'frost' }, limit: 1 }),
  O({ id: 'fNova', section: 'fancy', name: 'Nova Charge', icon: '🌌', desc: AURAS.nova.desc, price: { starshard: 40 }, reward: { aura: 'nova' }, limit: 1 }),
  O({ id: 'fGilded', section: 'fancy', name: 'Gilded Charge', icon: '👑', desc: AURAS.gilded.desc, price: { starshard: 80 }, reward: { aura: 'gilded' }, limit: 1 }),
  // ---------------------------------------------------------- the Trader (weekly, refreshes Tuesday)
  O({ id: 'tGold', section: 'trader', name: 'Gold Shipment', icon: '🪙', desc: '25,000 gold.', price: { gems: 60 }, reward: { res: { gold: 25000 } }, limit: 3, gemCore: 8 }),
  O({ id: 'tPlasma', section: 'trader', name: 'Plasma Shipment', icon: '🧪', desc: '25,000 plasma.', price: { gems: 60 }, reward: { res: { plasma: 25000 } }, limit: 3, gemCore: 8 }),
  O({ id: 'tChips', section: 'trader', name: 'Overclock Chips ×2', icon: '⚙️', desc: 'Two builder speed-ups.', price: { gems: 120 }, reward: { items: { overclockChip: 2 } }, limit: 2, gemCore: 8 }),
  O({ id: 'tLab', section: 'trader', name: 'Lab Accelerators ×2', icon: '🔬', desc: 'Two research speed-ups.', price: { gems: 120 }, reward: { items: { labAccelerator: 2 } }, limit: 2, gemCore: 8 }),
  O({ id: 'tBlueprint', section: 'trader', name: 'Instant Blueprint', icon: '📐', desc: 'Finishes your longest builder job.', price: { gems: 300 }, reward: { items: { instantBlueprint: 1 } }, limit: 1, gemCore: 8 }),
  O({ id: 'tAlloy', section: 'trader', name: 'Alloy Crate', icon: '🔩', desc: '1,200 alloy.', price: { credits: 300 }, reward: { res: { alloy: 1200 } }, limit: 3 }),
  O({ id: 'tFlux', section: 'trader', name: 'Flux Pouch', icon: '🔷', desc: '30 flux.', price: { credits: 500 }, reward: { res: { flux: 30 } }, limit: 2 }),
  O({ id: 'tChest', section: 'trader', name: 'Alloy Chest', icon: '🧰', desc: 'Opens into Alloy, Flux and sometimes Starshards.', price: { credits: 700 }, reward: { items: { alloyChest: 1 } }, limit: 2 }),
  O({ id: 'tBattery', section: 'trader', name: 'Battle Battery', icon: '🔋', desc: '+30% battle loot for 2 hours.', price: { credits: 350 }, reward: { items: { battleBattery: 1 } }, limit: 2 }),
  O({ id: 'tShards', section: 'trader', name: 'Starshards ×6', icon: '✴️', desc: 'Six Starshards for the Fancy Shop.', price: { credits: 1200 }, reward: { res: { starshard: 6 } }, limit: 1 }),
  O({ id: 'tFrostGold', section: 'trader', name: 'Frosty Gold', icon: '❄️', desc: '20,000 gold for Frost Tokens.', price: { frost: 60 }, reward: { res: { gold: 20000 } }, limit: 3, december: true, event: true }),
  O({ id: 'tFrostChip', section: 'trader', name: 'Frosty Overclock', icon: '❄️', desc: 'An Overclock Chip for Frost Tokens.', price: { frost: 80 }, reward: { items: { overclockChip: 1 } }, limit: 3, december: true, event: true }),
  O({ id: 'tFrostChest', section: 'trader', name: 'Frosty Chests ×2', icon: '❄️', desc: 'Two Alloy Chests for Frost Tokens.', price: { frost: 150 }, reward: { items: { alloyChest: 2 } }, limit: 1, december: true, event: true }),
  // ---------------------------------------------------------- sceneries
  O({ id: 'sAutumn', section: 'scenery', name: SCENERIES.autumn.name, icon: '🍂', desc: SCENERIES.autumn.desc, price: { gems: 1500 }, reward: { scenery: 'autumn' }, limit: 1 }),
  O({ id: 'sTwilight', section: 'scenery', name: SCENERIES.twilight.name, icon: '🌆', desc: SCENERIES.twilight.desc, price: { gems: 2000 }, reward: { scenery: 'twilight' }, limit: 1 }),
  O({ id: 'sFrozen', section: 'scenery', name: SCENERIES.frozen.name, icon: '🏔️', desc: SCENERIES.frozen.desc, price: { frost: 400 }, reward: { scenery: 'frozen' }, limit: 1, december: true, event: true }),
  O({ id: 'sEmber', section: 'scenery', name: SCENERIES.ember.name, icon: '🌋', desc: SCENERIES.ember.desc, price: { gems: 2500 }, reward: { scenery: 'ember' }, limit: 1 }),
].map(o => [o.id, o]));

export const TRADER_CORE = 6;   // the Trader appears at this Command Core
export const FANCY_CORE = 10;   // the Fancy Shop opens at this Command Core
export const DAILY_COUNT = 4, TRADER_COUNT = 5;

const DAY = 86400000;
export const dayOf = (now: number) => Math.floor(now / DAY);
/** Week number that starts every Tuesday 00:00 UTC (day 0 of the epoch was a Thursday). */
export const weekOf = (now: number) => Math.floor((dayOf(now) - 5) / 7);
export const monthOf = (now: number) => { const d = new Date(now); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
/** Milliseconds until the next Tuesday refresh / next midnight UTC. */
export const untilTuesday = (now: number) => ((weekOf(now) + 1) * 7 + 5) * DAY - now;
export const untilMidnight = (now: number) => (dayOf(now) + 1) * DAY - now;

export function periodOf(o: Offer): Period {
  if (o.section === 'daily') return 'day';
  if (o.section === 'trader') return 'week';
  if (o.section === 'seasonal') return o.id === 'emberPack' ? 'once' : 'month';
  return o.limit ? 'once' : 'none';
}

// deterministic shuffle so client and server agree on today's deals
function pick<T>(list: T[], n: number, seed: number): T[] {
  const a = [...list];
  let x = (seed * 2654435761) >>> 0 || 1;
  for (let i = a.length - 1; i > 0; i--) { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; const j = x % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a.slice(0, n);
}
const isDec = (now: number) => new Date(now).getUTCMonth() === 11;
export function dailyOffers(now: number): Offer[] {
  return pick(Object.values(OFFERS).filter(o => o.section === 'daily'), DAILY_COUNT, dayOf(now));
}
export function traderOffers(now: number): Offer[] {
  const pool = Object.values(OFFERS).filter(o => o.section === 'trader');
  const regular = pick(pool.filter(o => !o.event), TRADER_COUNT, weekOf(now) + 7919);
  return isDec(now) ? [...regular, ...pool.filter(o => o.event)] : regular;
}

/** Offers listed in a section right now (before checking whether you can afford or unlock them). */
export function sectionOffers(section: ShopSection, now: number): Offer[] {
  if (section === 'daily') return dailyOffers(now);
  if (section === 'trader') return traderOffers(now);
  return Object.values(OFFERS).filter(o => o.section === section && (!o.december || isDec(now)) && (!o.notDecember || !isDec(now)));
}

export interface ShopState { day: number; week: number; month: number; bought: Record<string, number> }
export const newShopState = (now: number): ShopState => ({ day: dayOf(now), week: weekOf(now), month: monthOf(now), bought: {} });
/** Clears per-period purchase counts when a new day / week / month starts. */
export function refreshShop(sh: ShopState, now: number) {
  const d = dayOf(now), w = weekOf(now), m = monthOf(now);
  const clear = (p: Period) => { for (const id in sh.bought) if (OFFERS[id] && periodOf(OFFERS[id]) === p) delete sh.bought[id]; };
  if (sh.day !== d) { clear('day'); sh.day = d; }
  if (sh.week !== w) { clear('week'); sh.week = w; }
  if (sh.month !== m) { clear('month'); sh.month = m; }
}

// ---------------------------------------------------------------- real-money gem packs
// Paid through PayMongo (GCash, Maya, cards, QR Ph). Gems are added by the server
// only after PayMongo confirms the payment. Prices are in Philippine pesos.
export interface GemPack { id: string; gems: number; php: number; name: string }
export const GEM_PACKS: GemPack[] = [
  { id: 'pouch', name: 'Pouch of Gems', gems: 500, php: 49 },
  { id: 'sack', name: 'Sack of Gems', gems: 1200, php: 99 },
  { id: 'box', name: 'Box of Gems', gems: 2600, php: 199 },
  { id: 'chest', name: 'Chest of Gems', gems: 7000, php: 499 },
  { id: 'vault', name: 'Vault of Gems', gems: 15000, php: 999 },
];
/** Extra gems per peso compared with the smallest pack, as a whole percent. */
export function gemPackBonus(p: GemPack) {
  const base = GEM_PACKS[0].gems / GEM_PACKS[0].php;
  return Math.max(0, Math.round((p.gems / p.php / base - 1) * 100));
}
