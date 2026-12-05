// ============================================================================
// Modal panels: 4-tab Build menu, building info, army editor, robots,
// profile & settings, inventory/shop, Mech Journey, Season Pass, Frostfall,
// practice, battle log and leaderboard.
// ============================================================================
import { installButtons } from '../install.ts';
import { h, btn, tabRow, fmt, fmtTime, resIcon, costEl, toast, modal, confirmBox, promptBox, bar, stars, ago, closeAllModals } from './dom.ts';
import type { Modal } from './dom.ts';
import { store, api } from '../net.ts';
import { app } from '../app.ts';
import { audio } from '../engine/audio.ts';
import { thumbnail } from '../engine/models.ts';
import { openPlayer } from './social.ts';
import type { Gfx, Preset } from '../engine/world.ts';
import { autoLayout, LAYOUT_STYLES } from '../../../shared/layout.ts';
import type { LayoutStyle } from '../../../shared/layout.ts';
import { OFFERS, SCENERIES, AURAS, TRADER_CORE, FANCY_CORE, periodOf, sectionOffers, untilMidnight, untilTuesday, gemPackBonus } from '../../../shared/shop.ts';
import type { GemPack } from '../../../shared/shop.ts';
import type { Offer } from '../../../shared/shop.ts';
import {
  BUILDINGS, UNITS, SPELLS, HEROES, EQUIPMENT, PETS, SQUADS, ITEMS, SKINS, RARITY, RES, LEAGUES, GUARDIANS,
  TROOP_IDS, HERO_IDS, MAX_HEROES_IN_BATTLE, JOURNEY_UNLOCK, JOURNEY_MILESTONES, JOURNEY_QUESTS, SEASON_TIERS, SEASON_POINTS_PER_TIER,
  FROSTFALL, FROST_SHOP, STAR_BONUS_STARS, MAX_CORE, MAP,
  bCost, bTime, bHp, bDmg, reqCore, levelCap, maxCount, prodRate, prodCap, storeCap, campHousing,
  researchCost, researchTime, unitHp, unitDps, spellCap, heroCap, heroCost, heroTime, heroHp, heroDps,
  eqCap, eqCost, petCap, petCost, petTime, guardianSlots, squadLevel, squadMix, starBonus, isDecember, frostfallUnlocked, xpLevelOf, leagueOf,
} from '../../../shared/data.ts';
import type { Reward, Cost } from '../../../shared/data.ts';
import {
  coreLevel, bLevel, countOf, builders, busyBuilders, jobFor, cap, campCap, armyHousing, armySpells, troopUnlocked, trainCost,
  combinedHeroLevels, stat, gemCost, gemRushCost, offerStatus, canPay, CORE_TROOPS, hasBoost,
} from '../../../shared/economy.ts';
import type { Army } from '../../../shared/economy.ts';

const S = () => store.state;
const now = () => store.now();
const img = (src: string, cls = '') => h('img', { src, class: cls, alt: '', draggable: 'false' });
const act = (a: any, sound = 'click') => { const ok = store.act(a); if (ok && sound) audio.play(sound); return ok; };

/** Re-renders a modal's body whenever the store changes, until it closes. */
function live(title: string, render: (tab: number) => any, opts: { wide?: boolean; tabs?: string[]; tab?: number } = {}) {
  let tab = opts.tab ?? 0;
  let m: Modal;
  let unsub = () => {};
  let shownTab = -1;
  /**
   * Panels redraw every second (timers) and on every state change. To keep them from flashing:
   * - if nothing visible changed, the existing DOM is kept as it is;
   * - otherwise the content is swapped without replaying the cards' pop-in animation, and
   *   thumbnails that are already decoded are reused instead of loading again.
   * Elements kept across redraws (like the account form) must be returned at the top level.
   */
  const draw = () => {
    if (!m.el.isConnected) { unsub(); return; }
    const r = render(tab);
    const nodes: Node[] = (Array.isArray(r) ? r : [r]).filter((x: any) => x !== null && x !== undefined && x !== false && x !== '')
      .map((x: any) => typeof x === 'object' ? x : document.createTextNode(String(x)));
    const fresh = tab !== shownTab;
    shownTab = tab;
    if (!fresh) {
      const probe = document.createElement('div');
      for (const n of nodes) probe.appendChild(n.cloneNode(true));
      if (probe.innerHTML === m.body.innerHTML) return;
    }
    const top = m.body.scrollTop;
    const fa = document.activeElement as HTMLInputElement | null;
    const sel = fa && m.body.contains(fa) && typeof fa.selectionStart === 'number' ? [fa.selectionStart, fa.selectionEnd] as const : null;
    const imgs = new Map<string, HTMLImageElement[]>();
    if (!fresh) m.body.querySelectorAll('img').forEach(i => { const l = imgs.get(i.src) ?? []; l.push(i); imgs.set(i.src, l); });
    m.body.classList.toggle('redraw', !fresh);
    m.body.replaceChildren(...nodes);
    if (imgs.size) m.body.querySelectorAll('img').forEach(img => {
      const old = imgs.get(img.src)?.pop();
      if (!old) return;
      for (const at of [...old.attributes]) if (!img.hasAttribute(at.name)) old.removeAttribute(at.name);
      for (const at of [...img.attributes]) if (old.getAttribute(at.name) !== at.value) old.setAttribute(at.name, at.value);
      img.replaceWith(old);
    });
    m.body.scrollTop = fresh && opts.tabs ? 0 : top;
    if (fa && fa !== document.activeElement && fa.isConnected && m.body.contains(fa)) {
      fa.focus({ preventScroll: true });
      try { if (sel) fa.setSelectionRange(sel[0], sel[1]); } catch { /* not a text field */ }
    }
  };
  m = modal(title, null, { wide: opts.wide, onClose: () => unsub() });
  if (opts.tabs) {
    const tabsEl = h('div', { class: 'tabs' });
    const set = (i: number) => { tab = i; [...tabsEl.children].forEach((c, j) => c.classList.toggle('on', i === j)); m.body.scrollTop = 0; draw(); };
    opts.tabs.forEach((t, i) => tabsEl.appendChild(btn(t, () => set(i), 'tab')));
    m.el.insertBefore(tabsEl, m.body);
    [...tabsEl.children][tab]?.classList.add('on');
    tabRow(tabsEl);
  }
  draw();
  let last = 0;
  const off = store.on(() => { const t = performance.now(); if (t - last > 120) { last = t; draw(); } else setTimeout(draw, 130); });
  const iv = setInterval(draw, 1000);
  unsub = () => { off(); clearInterval(iv); };
  return m;
}

function rewardEl(r: Reward) {
  const parts: any[] = [];
  if (r.res) parts.push(costEl(r.res as Cost));
  if (r.items) for (const k in r.items) parts.push(h('span', { class: 'pill' }, `${r.items[k]}× ${ITEMS[k]?.name ?? k}`));
  for (const k of [r.skin, ...(r.skins ?? [])]) if (k) parts.push(h('span', { class: 'pill rarity-legendary' }, `Skin: ${SKINS[k].name}`));
  if (r.equip) parts.push(h('span', { class: `pill rarity-${EQUIPMENT[r.equip].rarity}` }, EQUIPMENT[r.equip].name));
  return h('span', { class: 'row', style: { gap: '4px', justifyContent: 'center' } }, parts);
}

// ============================================================ BUILD MENU (4 tabs)
export function openBuildMenu(tab = 0) {
  live('Build', (t: number) => [renderBuildings, renderArmyTab, renderEquipTab, renderPetsTab, renderUpgrades][t](), { wide: true, tabs: ['🏗️ Buildings', '🪖 Army', '⚒️ Equipment', '🛸 Pets', '⬆️ Upgrades'], tab });
}
// Builder overview: every job in progress, then every building that can be upgraded right now,
// grouped by type and level, affordable ones first. "Show" flies the camera to the building.
function renderUpgrades() {
  const s = S(); const core = coreLevel(s); const t = now();
  const free = builders(s) - busyBuilders(s);
  const show = (uid: number) => {
    const b = s.b.find(x => x.u === uid); if (!b) return;
    closeAllModals();
    const sz = BUILDINGS[b.t].size / 2;
    app.world.focus(b.x + sz - MAP / 2, b.y + sz - MAP / 2, 34);
    app.village.select(uid);
  };
  const out: any[] = [h('div', { class: 'row between', style: { marginBottom: '8px' } },
    h('div', { class: 'muted small' }, `🔨 Builders free: ${free}/${builders(s)} · Command Core ${core}`),
    btn('Collect all', () => act({ type: 'collectAll' }, 'coin'), 'blue small'))];

  const jobs = s.jobs.filter(j => j.k === 'b').sort((a, b) => a.end - b.end);
  out.push(h('h3', null, `⏳ In progress (${jobs.length})`));
  if (!jobs.length) out.push(h('p', { class: 'muted small' }, 'No upgrades running. Pick one below to put a builder to work.'));
  for (const j of jobs) {
    const b = s.b.find(x => x.u === +j.tgt); if (!b) continue;
    const rem = Math.max(0, (j.end - t) / 1000), tot = Math.max(1, (j.end - j.start) / 1000);
    out.push(h('div', { class: 'upg-row' }, img(thumbnail('b', b.t, Math.max(1, b.l))),
      h('div', { class: 'upg-main' }, h('div', { class: 'name' }, `${BUILDINGS[b.t].name} → level ${j.to}`), bar(1 - rem / tot, 'green'), h('div', { class: 'sub' }, `⏱ ${fmtTime(rem)} left`)),
      h('div', { class: 'row' }, btn('Show', () => show(b.u), 'blue small'), btn([resIcon('gems'), String(gemCost(rem))], () => act({ type: 'finish', job: j.id }, 'upgrade'), 'green small'))));
  }

  type G = { t: string; l: number; uids: number[]; cost: Cost; time: number; need: number };
  const groups = new Map<string, G>();
  for (const b of s.b) {
    const d = BUILDINGS[b.t];
    if (b.l < 1 || jobFor(s, 'b', b.u) || b.l >= d.max || (b.t === 'core' && b.l >= MAX_CORE)) continue;
    const key = `${b.t}:${b.l}`;
    const g = groups.get(key) ?? { t: b.t, l: b.l, uids: [], cost: bCost(b.t, b.l + 1), time: bTime(b.t, b.l + 1), need: reqCore(b.t, b.l + 1) };
    g.uids.push(b.u); groups.set(key, g);
  }
  const all = [...groups.values()];
  const ready = all.filter(g => g.need <= core), later = all.filter(g => g.need > core);
  const total = (c: Cost) => (c.gold ?? 0) + (c.plasma ?? 0) + (c.dark ?? 0) * 50;
  ready.sort((a, b) => (+canPay(s, b.cost) - +canPay(s, a.cost)) || (a.t === 'core' ? -1 : b.t === 'core' ? 1 : 0) || total(a.cost) - total(b.cost));
  const rushIds = ready.flatMap(g => g.uids);
  const rushTotal = rushIds.reduce((n, u) => n + gemRushCost(s, s.b.find(x => x.u === u)!), 0);
  out.push(h('div', { class: 'row between' }, h('h3', null, `⬆️ Available upgrades (${rushIds.length})`),
    rushIds.length > 1 ? btn(['💎 Rush all ', h('span', { class: 'cost' }, resIcon('gems'), '~' + fmt(rushTotal))], async () => {
      if (!(await confirmBox(`Upgrade all ${rushIds.length} buildings instantly with gems (about ${fmt(rushTotal)} gems)? It stops when you run out of gems.`, 'Rush all'))) return;
      let n = 0;
      for (const u of rushIds) { if (!store.act({ type: 'gemUpgrade', u })) break; n++; }
      if (n) { audio.play('upgrade'); toast(`Rushed ${n} upgrade${n > 1 ? 's' : ''}!`, 'good'); }
    }, 'purple small') : null));
  if (!ready.length) out.push(h('p', { class: 'muted small' }, 'Everything is maxed for this Command Core. Upgrade the Core to unlock more levels.'));
  for (const g of ready) {
    const d = BUILDINGS[g.t]; const afford = canPay(s, g.cost);
    out.push(h('div', { class: `upg-row${afford ? '' : ' short'}` }, img(thumbnail('b', g.t, g.l)),
      h('div', { class: 'upg-main' },
        h('div', { class: 'name' }, `${d.name}${g.uids.length > 1 ? ` ×${g.uids.length}` : ''}`, h('span', { class: 'muted small' }, `  level ${g.l} → ${g.l + 1}`)),
        h('div', { class: 'row', style: { gap: '8px', justifyContent: 'flex-start' } }, costEl(g.cost, s.res as any), g.time > 0 ? h('span', { class: 'sub' }, `⏱ ${fmtTime(g.time)}`) : h('span', { class: 'sub' }, 'instant'))),
      h('div', { class: 'row' }, btn('Show', () => show(g.uids[0]), 'blue small'),
        btn([resIcon('gems'), fmt(gemRushCost(s, s.b.find(x => x.u === g.uids[0])!))], () => gemRush(g.uids[0]), 'purple small'),
        btn('Upgrade', () => {
          if (!afford) { toast('Not enough resources', 'error'); return; }
          if (g.time > 0 && busyBuilders(s) >= builders(s)) { toast('All builders are busy', 'error'); return; }
          act({ type: 'upgrade', u: g.uids[0] }, 'upgrade');
        }, afford && (g.time === 0 || free > 0) ? 'green small' : 'small'))));
  }
  if (later.length) {
    out.push(h('h3', null, '🔒 Needs a higher Command Core'));
    const grid = h('div', { class: 'grid' });
    later.sort((a, b) => a.need - b.need);
    for (const g of later) grid.appendChild(h('div', { class: 'card locked' }, img(thumbnail('b', g.t, g.l)), h('div', { class: 'name' }, BUILDINGS[g.t].name), h('div', { class: 'sub' }, `Level ${g.l + 1} at Core ${g.need}`)));
    out.push(grid);
  }
  return out;
}


function renderBuildings() {
  const s = S(); const core = coreLevel(s);
  const cats: [string, string][] = [['defense', 'Defenses'], ['resource', 'Resources'], ['army', 'Army'], ['other', 'Other'], ['wall', 'Walls'], ['trap', 'Traps']];
  const out: any[] = [h('div', { class: 'row between', style: { marginBottom: '8px' } },
    h('div', { class: 'muted small' }, `Builders free: ${builders(s) - busyBuilders(s)}/${builders(s)} · Command Core ${core}`),
    btn('Collect all', () => act({ type: 'collectAll' }, 'coin'), 'blue small'))];
  for (const [cat, label] of cats) {
    const ids = Object.keys(BUILDINGS).filter(id => BUILDINGS[id].cat === cat && !BUILDINGS[id].mergeOnly && id !== 'core');
    if (cat === 'defense') ids.push('rocketSpire');
    const grid = h('div', { class: 'grid' });
    for (const id of ids) {
      const d = BUILDINGS[id];
      const have = countOf(s, id), max = maxCount(id, core);
      const locked = core < d.unlock || (d.mergeOnly && have >= max);
      const cost = bCost(id, 1, have);
      const card = h('div', { class: `card${locked || have >= max ? ' locked' : ''}` },
        img(thumbnail('b', id, 1)),
        h('div', { class: 'name' }, d.name),
        h('div', { class: 'count' }, `${have}/${max}`),
        locked ? h('div', { class: 'sub' }, d.mergeOnly ? `Merge at Core ${d.unlock}` : `Core ${d.unlock}`) : have >= max ? h('div', { class: 'sub' }, max ? 'Built all' : `Core ${nextCountCore(id, core)}`) : costEl(cost, s.res as any),
        bTime(id, 1) > 0 && !locked && have < max ? h('div', { class: 'sub' }, `⏱ ${fmtTime(bTime(id, 1))}`) : null);
      card.addEventListener('click', () => {
        if (d.mergeOnly) { openMerge(); return; }
        if (locked) { toast(`Unlocks at Command Core ${d.unlock}`, 'error'); return; }
        if (have >= max) { toast(max ? 'Upgrade your Command Core to build more' : `Unlocks at Command Core ${nextCountCore(id, core)}`, 'error'); return; }
        if (!canPay(s, cost)) { toast('Not enough resources', 'error'); return; }
        if (bTime(id, 1) > 0 && busyBuilders(s) >= builders(s)) { toast('All builders are busy', 'error'); return; }
        closeAllModals();
        app.village.startPlace(id);
      });
      grid.appendChild(card);
    }
    out.push(h('h3', null, label), grid);
  }
  return out;
}
function nextCountCore(id: string, core: number) { for (const [c] of BUILDINGS[id].counts) if (c > core) return c; return MAX_CORE; }

function jobRow(k: 'r' | 'h' | 'p', tgt: string) {
  const j = jobFor(S(), k, tgt);
  if (!j) return null;
  const rem = (j.end - now()) / 1000;
  return h('div', { class: 'row', style: { justifyContent: 'center' } }, h('span', { class: 'pill' }, `⏱ ${fmtTime(rem)}`), btn([resIcon('gems'), String(gemCost(rem))], (e) => { e.stopPropagation(); act({ type: 'finish', job: j.id }, 'upgrade'); }, 'green small'));
}

function renderArmyTab() {
  const s = S(); const core = coreLevel(s); const lab = bLevel(s, 'lab');
  const out: any[] = [];
  // research
  const labJob = s.jobs.find(j => j.k === 'r');
  out.push(h('h3', null, `🧪 Research Lab ${lab ? `(level ${lab})` : '— not built'}`));
  if (labJob) out.push(h('div', { class: 'item' }, h('div', { class: 'info' }, h('div', { class: 'title' }, `Researching ${(UNITS[labJob.tgt] || SPELLS[labJob.tgt]).name} → ${labJob.to}`)), jobRow('r', labJob.tgt)));
  const grid = h('div', { class: 'grid' });
  for (const id of [...TROOP_IDS, ...Object.keys(SPELLS)]) {
    const isU = !!UNITS[id];
    const d: any = isU ? UNITS[id] : SPELLS[id];
    const l = s.research[id] || 1;
    const unlocked = isU ? troopUnlocked(s, id, now()) : core >= d.unlock;
    const to = l + 1;
    const maxed = to > d.max;
    const cost = researchCost(id, to);
    const card = h('div', { class: `card${unlocked ? '' : ' locked'}` },
      isU ? img(thumbnail('u', id, l)) : h('div', { style: { fontSize: '50px', lineHeight: '96px', color: d.color } }, '✦'),
      h('div', { class: 'lvl' }, `Lv ${l}`), h('div', { class: 'name' }, d.name),
      !unlocked ? h('div', { class: 'sub' }, isU ? `Barracks ${d.unlock}` : `Core ${d.unlock}`) : maxed ? h('div', { class: 'sub' }, 'MAX') : [costEl(cost, s.res as any), h('div', { class: 'sub' }, lab < to - 1 ? `Needs Lab ${to - 1}` : `⏱ ${fmtTime(researchTime(to))}`)]);
    card.addEventListener('click', () => {
      if (!unlocked || maxed) return;
      act({ type: 'research', id }, 'upgrade');
    });
    grid.appendChild(card);
  }
  out.push(grid);
  // robots
  out.push(h('h3', null, '🤖 Robots'), robotsGrid());
  // squads
  const fl = bLevel(s, 'squadFoundry');
  const sl = squadLevel(core, fl);
  out.push(h('h3', null, `🛡️ Squad Foundry ${fl ? `(level ${fl}) · Squad level ${sl}` : '— build one at Command Core 8'}`));
  const sg = h('div', { class: 'grid' });
  for (const id in SQUADS) {
    const d = SQUADS[id];
    const ok = fl >= 1 && core >= d.unlock;
    sg.appendChild(h('div', { class: `card${ok ? '' : ' locked'}` }, img(thumbnail('u', d.unit, 1)), h('div', { class: 'name' }, d.name),
      h('div', { class: 'sub' }, `${squadMix(d)} · ${d.housing} housing`), h('div', { class: 'sub' }, d.role),
      h('div', { class: 'sub' }, sl >= 2 ? `✨ ${d.ability.name}: ${d.ability.desc}` : `Ability unlocks at squad level 2 (Core 19)`),
      ok ? null : h('div', { class: 'sub' }, `Core ${d.unlock}`)));
  }
  out.push(sg);
  return out;
}

function robotsGrid() {
  const s = S(); const core = coreLevel(s);
  const g = h('div', { class: 'grid' });
  for (const id of HERO_IDS) {
    const d = HEROES[id]; const hs = s.heroes[id];
    const card = h('div', { class: `card${hs ? '' : ' locked'}` }, img(thumbnail('u', id, hs?.l ?? 1, hs?.skin)),
      hs ? h('div', { class: 'lvl' }, `Lv ${hs.l}/${heroCap(id, core)}`) : null,
      h('div', { class: 'name', style: { color: d.color } }, d.name), h('div', { class: 'sub' }, d.role),
      hs ? jobRow('h', id) : h('div', { class: 'sub' }, bLevel(s, 'mechHangar') ? `Core ${d.unlock}` : `Build a Mech Hangar · Core ${d.unlock}`));
    card.addEventListener('click', () => { if (hs) openRobot(id); });
    g.appendChild(card);
  }
  return g;
}
export function openRobots() { live('Robots', () => [h('p', { class: 'muted' }, 'Robots recover instantly after battle. Each robot can wear two pieces of equipment and bring a pet.'), robotsGrid()], { wide: true }); }

export function openRobot(id: string) {
  live(HEROES[id].name, () => {
    const s = S(); const core = coreLevel(s); const d = HEROES[id]; const hs = s.heroes[id];
    if (!hs) return h('p', null, 'Not unlocked yet.');
    const capL = heroCap(id, core);
    const job = jobFor(s, 'h', id);
    const to = hs.l + 1;
    const out: any[] = [];
    out.push(h('div', { class: 'row' }, img(thumbnail('u', id, hs.l, hs.skin)),
      h('div', { class: 'grow' }, h('div', { class: 'item title' }, `${d.role} · Level ${hs.l}/${capL}`), h('p', { class: 'muted' }, d.desc), d.trait ? h('div', { class: 'trait' }, `✨ ${d.trait}`) : null,
        h('table', { class: 'stat-table' }, h('tr', null, h('td', null, 'Hitpoints'), h('td', null, fmt(heroHp(id, hs.l)))), h('tr', null, h('td', null, 'Damage / sec'), h('td', null, fmt(heroDps(id, hs.l)))),
          h('tr', null, h('td', null, `Ability: ${d.ability.name}`), h('td', null, d.ability.desc))))));
    if (job) out.push(h('div', { class: 'row' }, h('b', null, `Upgrading to ${job.to}`), jobRow('h', id)));
    else if (to <= capL) out.push(h('div', { class: 'row' }, btn(['⬆️ Upgrade to ', String(to), ' ', costEl(heroCost(id, to), s.res as any), ` ⏱ ${fmtTime(heroTime(to))}`], () => act({ type: 'heroUp', hero: id }, 'upgrade'), 'green')));
    else out.push(h('p', { class: 'muted' }, hs.l >= 50 ? 'Max level!' : 'Upgrade your Command Core to raise the level cap.'));
    // equipment
    out.push(h('h3', null, 'Equipment (2 slots)'));
    const eg = h('div', { class: 'grid' });
    for (const eid of Object.keys(EQUIPMENT).filter(e => EQUIPMENT[e].hero === id)) {
      const e = EQUIPMENT[eid]; const owned = s.equip[eid]; const on = hs.eq.includes(eid);
      const card = h('div', { class: `card${owned ? '' : ' locked'}`, style: on ? { borderColor: '#5cff6a' } : {} },
        h('div', { class: `name rarity-${e.rarity}` }, e.name), h('div', { class: `sub rarity-${e.rarity}` }, RARITY[e.rarity].name + (owned ? ` · Lv ${owned}` : '')),
        h('div', { class: 'sub' }, e.desc), h('div', { class: 'sub' }, on ? '✅ Equipped' : owned ? 'Tap to equip' : sourceText(e.source, e.price)));
      card.addEventListener('click', () => {
        if (!owned) return;
        let list = on ? hs.eq.filter(x => x !== eid) : [...hs.eq, eid];
        if (list.length > 2) list = list.slice(-2);
        act({ type: 'equip', hero: id, eq: list });
      });
      eg.appendChild(card);
    }
    out.push(eg);
    // pet
    out.push(h('h3', null, 'Pet'));
    const pr = h('div', { class: 'row' });
    pr.appendChild(btn('None', () => act({ type: 'setPet', hero: id, pet: null }), hs.pet ? 'grey small' : 'small'));
    for (const p in s.pets) pr.appendChild(btn(`${PETS[p].name} Lv${s.pets[p]}`, () => act({ type: 'setPet', hero: id, pet: p }), hs.pet === p ? 'small' : 'grey small'));
    if (!Object.keys(s.pets).length) pr.appendChild(h('span', { class: 'muted small' }, 'Build a Drone Bay to unlock pets.'));
    out.push(pr);
    // skins
    const skins = Object.keys(SKINS).filter(k => SKINS[k].hero === id);
    out.push(h('h3', null, 'Skins'));
    const sr = h('div', { class: 'row' });
    sr.appendChild(btn('Default', () => act({ type: 'setSkin', hero: id, skin: null }), hs.skin ? 'grey small' : 'small'));
    for (const k of skins) {
      const own = s.skins.includes(k);
      sr.appendChild(btn(own ? SKINS[k].name : `🔒 ${SKINS[k].name}`, () => own ? act({ type: 'setSkin', hero: id, skin: k }) : toast(`Get it from: ${SKINS[k].source}`), hs.skin === k ? 'small' : 'grey small', { title: SKINS[k].source }));
    }
    out.push(sr);
    return out;
  }, { wide: true });
}
function sourceText(src: string, price?: number) {
  return src === 'gems' ? `Buy for ${price} gems in the Equipment tab` : src === 'event' ? 'Frostfall shop (December)' : src === 'season' ? 'Season Pass reward' : src === 'journey' ? 'Mech Journey reward' : 'Starter';
}

function renderEquipTab() {
  const s = S(); const forge = bLevel(s, 'forge');
  const out: any[] = [h('div', { class: 'row', style: { marginBottom: '8px' } }, h('span', { class: 'muted' }, forge ? `Equipment Forge level ${forge}. Max equipment level: Common ${eqCap(forge, 'common')}, Epic ${eqCap(forge, 'epic')}, Legendary ${eqCap(forge, 'legendary')}, Mythic ${eqCap(forge, 'mythic')}.` : 'Build an Equipment Forge to upgrade equipment.'),
    h('span', { class: 'grow' }), resIcon('alloy'), fmt(s.res.alloy), resIcon('flux'), fmt(s.res.flux), resIcon('starshard'), fmt(s.res.starshard))];
  const g = h('div', { class: 'grid' });
  for (const eid in EQUIPMENT) {
    const e = EQUIPMENT[eid]; const l = s.equip[eid];
    const hasHero = !!s.heroes[e.hero];
    const maxL = eqCap(forge, e.rarity);
    let foot: any;
    if (l) foot = l >= RARITY[e.rarity].max ? h('div', { class: 'sub' }, 'MAX') : l + 1 > maxL ? h('div', { class: 'sub' }, 'Upgrade the Forge') : btn(['⬆️ ', costEl(eqCost(eid, l + 1), s.res as any)], (ev) => { ev.stopPropagation(); act({ type: 'eqUp', id: eid }, 'upgrade'); }, 'green small');
    else if (e.source === 'gems') foot = btn([resIcon('gems'), String(e.price)], async (ev) => { ev.stopPropagation(); if (!hasHero) return toast(`Unlock ${HEROES[e.hero].name} first`, 'error'); if (await confirmBox(`Buy ${e.name} (${RARITY[e.rarity].name}) for ${e.price} gems?`, 'Buy')) act({ type: 'buyEquip', id: eid }, 'coin'); }, 'purple small');
    else foot = h('div', { class: 'sub' }, sourceText(e.source));
    g.appendChild(h('div', { class: `card${l ? '' : ' locked'}`, style: { filter: l || e.source === 'gems' ? 'none' : '' } },
      l ? h('div', { class: 'lvl' }, `Lv ${l}`) : null,
      h('div', { class: `name rarity-${e.rarity}` }, e.name), h('div', { class: `sub rarity-${e.rarity}` }, `${RARITY[e.rarity].name} · ${HEROES[e.hero].name}`),
      h('div', { class: 'sub' }, e.desc), foot));
  }
  out.push(g);
  return out;
}

function renderPetsTab() {
  const s = S(); const bay = bLevel(s, 'droneBay');
  const pj = s.jobs.find(j => j.k === 'p');
  const out: any[] = [h('p', { class: 'muted' }, bay ? `Drone Bay level ${bay} · pet level cap ${petCap(bay)}. Assign pets to robots in the robot screen.` : 'Build a Drone Bay to unlock robot pets.')];
  const g = h('div', { class: 'grid' });
  for (const id in PETS) {
    const d = PETS[id]; const l = s.pets[id];
    const to = (l || 0) + 1;
    const owner = Object.keys(s.heroes).find(k => s.heroes[k].pet === id);
    const card = h('div', { class: `card${l ? '' : ' locked'}` }, img(thumbnail('u', id, l || 1)), l ? h('div', { class: 'lvl' }, `Lv ${l}`) : null,
      h('div', { class: 'name' }, d.name), h('div', { class: 'sub' }, d.desc),
      owner ? h('div', { class: 'sub' }, `With ${HEROES[owner].name}`) : null,
      !l ? h('div', { class: 'sub' }, `Drone Bay ${d.unlock}`) : pj?.tgt === id ? jobRow('p', id) : to > petCap(bay) ? h('div', { class: 'sub' }, 'Upgrade the Drone Bay') :
        btn(['⬆️ ', costEl(petCost(to), s.res as any), ` ⏱${fmtTime(petTime(to))}`], (e) => { e.stopPropagation(); act({ type: 'petUp', id }, 'upgrade'); }, 'green small'));
    g.appendChild(card);
  }
  out.push(g);
  return out;
}

// ============================================================ building info / upgrade
export function openInfo(uid: number) {
  const s = S(); const b = s.b.find(x => x.u === uid); if (!b) return;
  const d = BUILDINGS[b.t]; const l = Math.max(1, b.l);
  const rows: [string, string][] = [['Hitpoints', fmt(bHp(b.t, l))]];
  if (d.def) {
    rows.push(['Damage', d.def.special === 'percent' ? `${bDmg(b.t, l)}% of target HP` : fmt(bDmg(b.t, l))]);
    rows.push(['Range', `${d.def.min ? d.def.min + '-' : ''}${d.def.range} tiles`], ['Targets', d.def.targets === 'both' ? 'Air & Ground' : d.def.targets === 'air' ? 'Air' : 'Ground']);
    if (d.def.splash) rows.push(['Splash', `${d.def.splash} tiles`]);
  }
  if (d.prod) rows.push(['Production', `${fmt(prodRate(b.t, l))}/hour`], ['Capacity', fmt(prodCap(b.t, l))]);
  if (d.store) rows.push(['Storage', fmt(storeCap(b.t, l))]);
  if (b.t === 'armyCamp') rows.push(['Housing', String(campHousing(l))]);
  if (b.t === 'sentinelBay') rows.push(['Guardian slots', String(guardianSlots(l))]);
  rows.push(['Level', `${b.l}/${b.t === 'core' ? MAX_CORE : levelCap(b.t, coreLevel(s))} (max ${d.max})`]);
  modal(`${d.name} — Level ${b.l}`, [h('div', { class: 'row' }, img(thumbnail('b', b.t, l)), h('p', { class: 'grow' }, d.desc)),
    h('table', { class: 'stat-table' }, rows.map(([k, v]) => h('tr', null, h('td', null, k), h('td', null, v))))]);
}

export async function confirmUpgrade(uid: number) {
  const s = S(); const b = s.b.find(x => x.u === uid); if (!b) return;
  const d = BUILDINGS[b.t]; const to = b.l + 1;
  const cost = bCost(b.t, to); const t = bTime(b.t, to);
  const m = modal(`Upgrade ${d.name} to level ${to}?`, [
    h('div', { class: 'row' }, img(thumbnail('b', b.t, to)), h('div', { class: 'grow' },
      h('table', { class: 'stat-table' },
        h('tr', null, h('td', null, 'Hitpoints'), h('td', null, `${fmt(bHp(b.t, b.l))} → ${fmt(bHp(b.t, to))}`)),
        d.def ? h('tr', null, h('td', null, 'Damage'), h('td', null, `${fmt(bDmg(b.t, b.l))} → ${fmt(bDmg(b.t, to))}`)) : null,
        d.prod ? h('tr', null, h('td', null, 'Production/h'), h('td', null, `${fmt(prodRate(b.t, b.l))} → ${fmt(prodRate(b.t, to))}`)) : null,
        d.store ? h('tr', null, h('td', null, 'Storage'), h('td', null, `${fmt(storeCap(b.t, b.l))} → ${fmt(storeCap(b.t, to))}`)) : null,
        h('tr', null, h('td', null, 'Time'), h('td', null, t ? fmtTime(t) : 'Instant'))))),
    b.t === 'core' ? h('p', { class: 'muted' }, 'Upgrading the Command Core unlocks new buildings, more of each building, robots and higher levels.') : null,
    h('div', { class: 'row end' }, btn('Cancel', () => m.close(), 'grey'),
      btn(['💎 Instant ', h('span', { class: 'cost' }, resIcon('gems'), fmt(gemRushCost(s, b)))], () => gemRush(uid, m), 'purple'),
      btn(['Upgrade ', costEl(cost, s.res as any)], () => { m.close(); if (act({ type: 'upgrade', u: uid }, 'build')) app.village.select(null); }, 'green')),
    h('p', { class: 'muted small' }, '💎 Instant: gems pay for the build time and any resources you are short of. No builder needed.')]);
}

/** Gem rush: upgrade right now, paying gems for the time and any missing resources. */
async function gemRush(uid: number, m?: Modal) {
  const s = S(); const b = s.b.find(x => x.u === uid); if (!b) return;
  const g = gemRushCost(s, b);
  if (s.res.gems < g) { toast(`Needs ${fmt(g)} gems. Collect them from the Gem Extractor, events and rewards.`, 'error'); return; }
  if (g >= 100 && !(await confirmBox(`Spend ${fmt(g)} gems to upgrade ${BUILDINGS[b.t].name} to level ${b.l + 1} instantly?`, 'Spend gems'))) return;
  m?.close();
  const name = BUILDINGS[b.t].name, to = b.l + 1;
  if (act({ type: 'gemUpgrade', u: uid }, 'upgrade')) toast(`${name} is now level ${to}!`, 'good');
}

export async function fillStorage(r: 'gold' | 'plasma' | 'dark') {
  const s = S(); const missing = Math.floor(cap(s, r) - s.res[r]);
  if (missing <= 0) return toast('Storage already full');
  const gems = Math.max(1, Math.ceil(missing / (r === 'dark' ? 10 : 400)));
  if (await confirmBox(`Fill ${fmt(missing)} ${RES[r].name} for ${gems} gems?`, 'Fill')) act({ type: 'fill', res: r }, 'coin');
}

export async function openMerge() {
  const s = S();
  const gt = s.b.find(b => b.t === 'gunnerTower' && b.l >= BUILDINGS.gunnerTower.max);
  const sc = s.b.find(b => b.t === 'scatterCannon' && b.l >= BUILDINGS.scatterCannon.max);
  const m = modal('Rocket Spire merge', [
    h('div', { class: 'row' }, img(thumbnail('b', 'rocketSpire', 1)), h('p', { class: 'grow' }, BUILDINGS.rocketSpire.desc)),
    h('p', null, `Merging consumes one max-level Gunner Tower ${gt ? '✅' : '❌'} and one max-level Scatter Cannon ${sc ? '✅' : '❌'}. Requires Command Core ${BUILDINGS.rocketSpire.unlock}.`),
    h('div', { class: 'row end' }, btn('Cancel', () => m.close(), 'grey'), btn(['Merge ', costEl(bCost('rocketSpire', 1), s.res as any)], () => { m.close(); act({ type: 'merge' }, 'build'); }, 'red'))]);
}

export function openCoreTroops() {
  live('Command Core Defense Troops', () => {
    const s = S();
    const g = h('div', { class: 'grid' });
    for (const t of CORE_TROOPS) {
      const ok = troopUnlocked(s, t, now());
      const card = h('div', { class: `card${ok ? '' : ' locked'}`, style: s.coreTroop === t ? { borderColor: '#5cff6a' } : {} }, img(thumbnail('u', t, s.research[t] || 1)), h('div', { class: 'name' }, UNITS[t].name), h('div', { class: 'sub' }, s.coreTroop === t ? '✅ Selected' : ok ? 'Tap to select' : `Barracks ${UNITS[t].unlock}`));
      card.addEventListener('click', () => ok && act({ type: 'coreTroop', t }));
      g.appendChild(card);
    }
    return [h('p', { class: 'muted' }, `When attackers come close, or the Command Core is hit, it deploys ${3 + Math.floor(coreLevel(s) / 3)} defense troops of the chosen type, using your research level.`), g];
  });
}

// ============================================================ ARMY EDITOR
export function openArmy() {
  const draft: Army = structuredClone(S().army);
  const m = live('Edit Army', () => {
    const s = S(); const core = coreLevel(s);
    const hcap = campCap(s), scap = spellCap(core);
    const used = armyHousing(draft), su = armySpells(draft);
    const add = (k: 'troops' | 'spells' | 'squads', id: string, n: number) => {
      const v = Math.max(0, (draft[k][id] || 0) + n);
      const tmp = structuredClone(draft); tmp[k][id] = v;
      if (n > 0 && (armyHousing(tmp) > hcap || armySpells(tmp) > scap)) { toast(k === 'spells' ? 'Not enough spell capacity' : 'Not enough army camp space', 'error'); return; }
      draft[k][id] = v; if (!v) delete draft[k][id];
      m.el.dispatchEvent(new Event('redraw'));
    };
    const counter = (k: 'troops' | 'spells' | 'squads', id: string, label: string, sub: string, thumb: any, ok: boolean, lockTxt: string) => {
      const n = draft[k][id] || 0;
      return h('div', { class: `card${ok ? '' : ' locked'}` }, thumb, n ? h('div', { class: 'count' }, `×${n}`) : null, h('div', { class: 'name' }, label), h('div', { class: 'sub' }, ok ? sub : lockTxt),
        ok ? h('div', { class: 'row', style: { justifyContent: 'center' } }, btn('−', () => add(k, id, -1), 'red small'), btn('+', () => add(k, id, 1), 'green small'), btn('+5', () => { for (let i = 0; i < 5; i++) add(k, id, 1); }, 'green small')) : null);
    };
    const out: any[] = [];
    out.push(h('div', { class: 'row between' }, h('div', null, h('b', null, `Troops ${used}/${hcap}`), bar(used / Math.max(1, hcap))), h('div', null, h('b', null, `Spells ${su}/${scap}`), bar(su / Math.max(1, scap))),
      h('span', { class: 'muted small' }, '⚡ Training is instant — your army is always ready.')));
    out.push(h('h3', null, 'Troops'));
    out.push(h('div', { class: 'grid' }, TROOP_IDS.map(id => {
      const u = UNITS[id]; const ok = troopUnlocked(s, id, now());
      const c = trainCost(id, now());
      return counter('troops', id, u.name, `${u.housing} housing · ${fmt(c.plasma ?? 0)} plasma${id === 'cryoWalker' && isDecember(now()) ? ' (½ price!)' : ''}`, img(thumbnail('u', id, s.research[id] || 1)), ok, id === 'cryoWalker' ? 'Barracks 10 (6 in December)' : `Barracks ${u.unlock}`);
    })));
    if (bLevel(s, 'squadFoundry') >= 1) {
      out.push(h('h3', null, 'Squads'));
      out.push(h('div', { class: 'grid' }, Object.keys(SQUADS).map(id => counter('squads', id, SQUADS[id].name, `${squadMix(SQUADS[id])} · ${SQUADS[id].housing} housing`, img(thumbnail('u', SQUADS[id].unit, 1)), core >= SQUADS[id].unlock, `Core ${SQUADS[id].unlock}`))));
    }
    out.push(h('h3', null, 'Spells'));
    out.push(h('div', { class: 'grid' }, Object.keys(SPELLS).map(id => counter('spells', id, SPELLS[id].name, `${SPELLS[id].slots} slot${SPELLS[id].slots > 1 ? 's' : ''}`, h('div', { style: { fontSize: '40px', color: SPELLS[id].color } }, '✦'), core >= SPELLS[id].unlock, `Core ${SPELLS[id].unlock}`))));
    out.push(h('h3', null, `Robots (up to ${MAX_HEROES_IN_BATTLE})`));
    const hr = h('div', { class: 'grid' });
    for (const id of HERO_IDS) {
      const hs = s.heroes[id]; const on = draft.heroes.includes(id);
      const card = h('div', { class: `card${hs ? '' : ' locked'}`, style: on ? { borderColor: '#5cff6a' } : {} }, img(thumbnail('u', id, hs?.l ?? 1, hs?.skin)), h('div', { class: 'name' }, HEROES[id].name),
        h('div', { class: 'sub' }, hs ? `${on ? '✅ In army' : 'Tap to add'} · ${hs.eq.map(e => EQUIPMENT[e].name).join(', ') || 'no equipment'}` : `Core ${HEROES[id].unlock}`),
        hs ? btn('Gear', (e) => { e.stopPropagation(); openRobot(id); }, 'grey small') : null);
      card.addEventListener('click', () => {
        if (!hs) return;
        if (on) draft.heroes = draft.heroes.filter(x => x !== id);
        else if (draft.heroes.length >= MAX_HEROES_IN_BATTLE) return toast(`Up to ${MAX_HEROES_IN_BATTLE} robots per battle`, 'error');
        else draft.heroes.push(id);
        m.el.dispatchEvent(new Event('redraw'));
      });
      hr.appendChild(card);
    }
    out.push(hr);
    out.push(h('div', { class: 'row end' }, btn('Clear', () => { draft.troops = {}; draft.spells = {}; draft.squads = {}; m.el.dispatchEvent(new Event('redraw')); }, 'red'),
      btn('Save army', () => { if (act({ type: 'army', army: draft }, 'deploy')) { toast('Army saved', 'good'); m.close(); } }, 'green')));
    return out;
  }, { wide: true });
  m.el.addEventListener('redraw', () => store.emit());
}

// ============================================================ PROFILE & SETTINGS
export function openProfile() {
  const security = accountSecurity(); // built once so typed text survives redraws
  live('Profile', (tab: number) => {
    const s = S();
    if (tab === 0) {
      const xp = xpLevelOf(s.xp); const lg = leagueOf(s.trophies);
      const rows: [string, any][] = [
        ['Experience level', `${xp.level} (${fmt(xp.into)}/${fmt(xp.need)} XP)`], ['Trophies', `${s.trophies} (best ${s.best})`], ['League', h('span', { style: { color: lg.color } }, lg.name)],
        ['Command Core', String(coreLevel(s))], ['Attacks won', String(stat(s, 'wins'))], ['Attacks', String(stat(s, 'attacks'))], ['Defenses won', String(stat(s, 'defensesWon'))],
        ['Stars earned', String(stat(s, 'stars'))], ['Combined robot levels', String(combinedHeroLevels(s))], ['Joined', new Date(s.created).toLocaleDateString()],
      ];
      return [h('div', { class: 'row' }, h('div', { class: 'xp-badge', style: { width: '56px', height: '56px', fontSize: '22px' } }, String(xp.level)), h('div', { class: 'grow' }, h('h2', { style: { margin: 0 } }, s.name), bar(xp.into / xp.need, 'xp'))),
        h('table', { class: 'stat-table' }, rows.map(([k, v]) => h('tr', null, h('td', null, k), h('td', null, v)))),
        h('h3', null, 'Leagues'), h('div', { class: 'row' }, LEAGUES.slice(1).map(l => h('span', { class: 'pill', style: { color: l.color, outline: l === lg ? '2px solid ' + l.color : '' } }, `${l.name} ${l.min}+`))),
        h('p', { class: 'muted small' }, 'Apex I/II/I leagues start at 5000 trophies. Players inactive for 4 weeks in Apex drop one tier.'),
        h('div', { class: 'row end' }, btn('Share profile in chat', () => api.post('/chat', { channel: 'global', kind: 'profile' }).then(() => toast('Profile shared', 'good')).catch(e => toast(e.message, 'error')), 'purple'))];
    }
    if (tab === 1) {
      const out: any[] = [];
      out.push(h('h3', null, 'App'), installButtons(), h('p', { class: 'muted small' }, 'Install Mech Siege: Jans Edition on your phone, tablet or PC to play full screen from your home screen or desktop.'));
      out.push(...graphicsSettings());
      out.push(h('h3', null, 'Sound'),
        h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: audio.sfxOn, onchange: (e: any) => audio.setSfx(e.target.checked) }), 'Sound effects'),
        h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: audio.musicOn, onchange: (e: any) => audio.setMusic(e.target.checked) }), 'Music'));
      const lang = localStorage.getItem('ms.lang') || (navigator.language || 'en').slice(0, 2);
      const sel = h('select', { class: 'input', onchange: (e: any) => localStorage.setItem('ms.lang', e.target.value) }, ['en', 'es', 'fr', 'de', 'pt', 'it', 'ja', 'ko', 'zh', 'ru', 'tr', 'ar', 'hi', 'id', 'vi', 'th', 'pl', 'nl', 'tl'].map(l => h('option', { value: l, selected: l === lang }, l.toUpperCase())));
      out.push(h('h3', null, 'Chat translation'), h('p', { class: 'muted small' }, 'Chat messages are translated on your device (Chrome built-in AI). Nothing is sent to a server.'), sel);
      out.push(h('h3', null, 'Controls'), h('p', { class: 'muted small' }, 'Drag to pan · scroll or pinch to zoom · right-drag or Q/E to rotate · WASD to move · hold on the battlefield to keep deploying.'));
      out.push(h('h3', null, 'Account security'), security);
      out.push(h('div', { class: 'row end' }, btn('Log out', async () => { if (await confirmBox('Log out of Mech Siege: Jans Edition?', 'Log out')) { closeAllModals(); app.logout(); } }, 'red')));
      return out;
    }
    // layouts
    const out: any[] = [h('p', { class: 'muted' }, 'Save up to 3 base layouts and switch between them. Share your layout in chat so friends can copy it.')];
    for (let i = 0; i < 3; i++) {
      const L = s.layouts[i];
      out.push(h('div', { class: 'item' }, h('div', { class: 'info' }, h('div', { class: 'title' }, L ? L.name : `Slot ${i + 1} — empty`), h('div', { class: 'desc' }, L ? `${L.pos.length} buildings` : '')),
        btn('Save current', async () => { const n = await promptBox('Save layout', 'Layout name', L?.name || `Layout ${i + 1}`); if (n !== null) act({ type: 'saveLayout', slot: i, name: n }); }, 'blue small'),
        L ? btn('Apply', () => act({ type: 'applyLayout', slot: i }, 'build'), 'green small') : null));
    }
    out.push(h('div', { class: 'row end' }, btn('Share my layout in chat', () => api.post('/chat', { channel: 'global', kind: 'layout' }).then(() => toast('Layout shared', 'good')).catch(e => toast(e.message, 'error')), 'purple')));
    // auto-arrange: build a pro-style base from the buildings you own
    out.push(h('h3', null, '✨ Auto-arrange'), h('p', { class: 'muted small' }, 'Rebuilds your base into a proven pattern: a walled centre, a second wall ring split into compartments, and collectors and army buildings outside as a buffer. Save your current layout first if you want to come back to it.'));
    for (const st of Object.keys(LAYOUT_STYLES) as LayoutStyle[]) {
      out.push(h('div', { class: 'item' }, h('div', { class: 'info' }, h('div', { class: 'title' }, `${LAYOUT_STYLES[st].name} base`), h('div', { class: 'desc' }, LAYOUT_STYLES[st].desc)),
        btn('Arrange', async () => {
          if (!(await confirmBox(`Rearrange your whole base into a ${LAYOUT_STYLES[st].name} layout?`, 'Arrange'))) return;
          const lay = autoLayout(S().b, st);
          if (!lay.length) { toast('Your buildings do not fit this pattern. Try another style.', 'error'); return; }
          if (act({ type: 'importLayout', layout: lay }, 'build')) { closeAllModals(); app.world.focus(0, 2, 70); toast(`${LAYOUT_STYLES[st].name} layout applied!`, 'good'); }
        }, st === 'hybrid' ? 'green small' : 'blue small')));
    }
    return out;
  }, { tabs: ['Profile', 'Settings', 'Layouts'] });
}

/** Settings → Account security: a confirmed email (for password reset codes) and changing the password. */
function accountSecurity(): HTMLElement {
  const box = h('div');
  const field = (placeholder: string, type = 'text', extra: Record<string, any> = {}) => {
    const i = h('input', { class: 'input', type, placeholder, maxlength: 100, ...extra }) as HTMLInputElement;
    i.addEventListener('keydown', e => e.stopPropagation()); i.addEventListener('keyup', e => e.stopPropagation());
    return i;
  };
  const mask = (e: string) => { const [u, d] = e.split('@'); return d ? `${u.slice(0, 2)}${'•'.repeat(Math.max(1, u.length - 2))}@${d}` : e; };
  const run = async (b: HTMLElement, err: HTMLElement, fn: () => Promise<void>) => {
    if (b.hasAttribute('disabled')) return;
    b.setAttribute('disabled', ''); err.textContent = '';
    try { await fn(); } catch (e: any) { err.textContent = e.message; audio.play('error'); }
    finally { b.removeAttribute('disabled'); }
  };

  // ---- email
  const emailBox = h('div', { class: 'sec-box' });
  let editing = false, sentTo = '';
  const email = field('you@example.com', 'email', { maxlength: 254, autocomplete: 'email' });
  const code = field('6-digit code', 'text', { maxlength: 6, inputmode: 'numeric', autocomplete: 'one-time-code', class: 'input code' });
  const drawEmail = () => {
    const a = store.account, err = h('div', { class: 'err' });
    const kids: any[] = [h('h4', null, '✉️ Email for password reset')];
    if (a.emailOk && !editing) {
      kids.push(h('p', { class: 'small ok' }, `✓ Confirmed: ${mask(a.email)}`),
        h('p', { class: 'muted small' }, 'If you forget your password, tap "Forgot password?" on the log-in screen and we will email a code here.'),
        h('div', { class: 'row end' }, btn('Change email', () => { editing = true; sentTo = ''; drawEmail(); }, 'blue small')));
    } else if (!sentTo) {
      if (!a.emailOk) kids.push(h('p', { class: 'small warn' }, 'No email yet. Add one so you can get back in if you forget your password.'));
      const send = btn('Send code', () => run(send, err, async () => {
        const r = await api.post('/account/email', { email: email.value.trim() });
        sentTo = r.sentTo; code.value = ''; drawEmail(); setTimeout(() => code.focus(), 30);
      }), 'green small');
      email.onkeydown = e => { if (e.key === 'Enter') send.click(); };
      kids.push(email, err, h('div', { class: 'row end' }, editing ? btn('Cancel', () => { editing = false; drawEmail(); }, 'grey small') : null, send));
    } else {
      const ok = btn('Confirm', () => run(ok, err, async () => {
        const r = await api.post('/account/email/confirm', { code: code.value.trim() });
        store.account = { email: r.email, emailOk: true }; editing = false; sentTo = '';
        toast('Email confirmed', 'good'); drawEmail();
      }), 'green small');
      code.onkeydown = e => { if (e.key === 'Enter') ok.click(); };
      kids.push(h('p', { class: 'small' }, `We sent a 6-digit code to ${sentTo}. It expires in 10 minutes. Check your spam folder too.`), code, err,
        h('div', { class: 'row end' }, btn('Use another email', () => { sentTo = ''; drawEmail(); }, 'grey small'), ok));
    }
    emailBox.replaceChildren(...kids.filter(Boolean));
  };

  // ---- password
  const pwBox = h('div', { class: 'sec-box' });
  const cur = field('Current password', 'password', { autocomplete: 'current-password' });
  const p1 = field('New password (at least 8 characters)', 'password', { autocomplete: 'new-password' });
  const p2 = field('Repeat new password', 'password', { autocomplete: 'new-password' });
  const pwErr = h('div', { class: 'err' });
  const change = btn('Change password', () => run(change, pwErr, async () => {
    if (p1.value.length < 8) throw new Error('Password must be at least 8 characters');
    if (p1.value !== p2.value) throw new Error('New passwords do not match');
    await api.post('/account/password', { current: cur.value, password: p1.value });
    cur.value = p1.value = p2.value = '';
    toast('Password changed', 'good');
  }), 'green small');
  pwBox.append(h('h4', null, '🔑 Change password'), cur, p1, p2, pwErr, h('div', { class: 'row end' }, change));

  drawEmail();
  box.append(emailBox, pwBox,
    h('p', { class: 'muted small' }, '🔒 Your account can be signed in on one device at a time. Logging in somewhere else signs this device out, and resetting your password signs out every device.'));
  return box;
}

// ============================================================ INVENTORY & SHOP
export function openInventory(tab = 0) {
  live('Inventory', (t: number) => {
    const s = S();
    if (t === 0) {
      if (!s.items.length) return h('p', { class: 'muted' }, 'Your inventory is empty. Get items from the Shop, Mech Journey, the Season Pass and events.');
      const boosts = s.boosts.filter(b => b.until > now());
      return [
        boosts.length ? h('div', { class: 'row' }, boosts.map(b => h('span', { class: 'pill' }, `${b.k === 'loot' ? '🔋 Battle Battery (+30% loot)' : '🔋 Salvage Battery (2× Star Bonus)'} · ${fmtTime((b.until - now()) / 1000)}`))) : null,
        h('div', { class: 'list' }, s.items.map((it, i) => {
          const d = ITEMS[it.id];
          const auto = d.snack ? it.at + 86400000 - now() : 0;
          return h('div', { class: 'item' }, h('div', { style: { fontSize: '32px' } }, d.snack ? '🔋' : it.id === 'alloyChest' ? '🧰' : '⚙️'),
            h('div', { class: 'info' }, h('div', { class: 'title' }, d.name), h('div', { class: 'desc' }, d.desc), d.snack ? h('div', { class: 'desc' }, `Auto-activates in ${fmtTime(auto / 1000)}`) : null),
            btn(it.id === 'alloyChest' ? 'Open' : 'Use', () => act({ type: 'useItem', i }, it.id === 'alloyChest' ? 'coin' : 'spell'), 'green small'));
        }))];
    }
    return [h('div', { class: 'row end' }, btn('🛒 Open the full Shop', () => { closeAllModals(); openShop(0); }, 'green')), h('p', { class: 'muted' }, 'Spend gems on magic items and Power Cells.'),
      h('div', { class: 'list' }, Object.values(ITEMS).map(d => h('div', { class: 'item' }, h('div', { style: { fontSize: '32px' } }, d.snack ? '🔋' : d.id === 'alloyChest' ? '🧰' : '⚙️'),
        h('div', { class: 'info' }, h('div', { class: 'title' }, d.name), h('div', { class: 'desc' }, d.desc)),
        btn([resIcon('gems'), String(d.gems)], () => act({ type: 'buyItem', id: d.id }, 'coin'), 'purple small')))),
      h('h3', null, 'Fill storages'), h('div', { class: 'row' }, (['gold', 'plasma', 'dark'] as const).map(r => btn([resIcon(r), `Fill ${RES[r].name}`], () => fillStorage(r), 'grey small')))];
  }, { tabs: ['🎒 Items', '💎 Shop'], tab });
}

// ============================================================ MECH JOURNEY
export function journeyClaimable() {
  const s = S(); if (coreLevel(s) < JOURNEY_UNLOCK) return false;
  const lv = combinedHeroLevels(s);
  return JOURNEY_MILESTONES.some((m, i) => !s.journey.m.includes(i) && lv >= m.levels) || JOURNEY_QUESTS.some(q => !s.journey.q.includes(q.id) && stat(s, q.stat) >= q.goal);
}
export function openJourney() {
  live('Mech Journey', () => {
    const s = S();
    if (coreLevel(s) < JOURNEY_UNLOCK) return h('p', null, `The Mech Journey unlocks at Command Core ${JOURNEY_UNLOCK}. Level up your robots to earn Alloy Chests full of ores!`);
    const lv = combinedHeroLevels(s);
    return [h('p', { class: 'muted' }, `Combined robot levels: ${lv}. Reach milestones and finish quests for Alloy Chests and ores.`),
      h('h3', null, 'Milestones'),
      h('div', { class: 'list' }, JOURNEY_MILESTONES.map((m, i) => {
        const done = s.journey.m.includes(i); const ok = lv >= m.levels;
        return h('div', { class: 'item' }, h('div', { class: 'info' }, h('div', { class: 'title' }, `${m.levels} robot levels`), bar(lv / m.levels), rewardEl(m.reward)),
          done ? h('span', { class: 'pill' }, '✅') : btn('Claim', () => act({ type: 'journeyM', i }, 'win'), ok ? 'green small' : 'grey small', { disabled: !ok }));
      })),
      h('h3', null, 'Quests'),
      h('div', { class: 'list' }, JOURNEY_QUESTS.map(q => {
        const done = s.journey.q.includes(q.id); const v = stat(s, q.stat); const ok = v >= q.goal;
        return h('div', { class: 'item' }, h('div', { class: 'info' }, h('div', { class: 'title' }, q.name), h('div', { class: 'desc' }, `${Math.min(v, q.goal)}/${q.goal}`), bar(v / q.goal), rewardEl(q.reward)),
          done ? h('span', { class: 'pill' }, '✅') : btn('Claim', () => act({ type: 'journeyQ', id: q.id }, 'win'), ok ? 'green small' : 'grey small', { disabled: !ok }));
      }))];
  }, { wide: true });
}

// ============================================================ SEASON PASS
export function openSeason() {
  live('Season Pass', () => {
    const s = S();
    const tier = Math.floor(s.season.pts / SEASON_POINTS_PER_TIER);
    const d = new Date(now()); const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
    return [h('div', { class: 'row between' }, h('b', null, `${s.season.pts} points · Tier ${Math.min(tier, SEASON_TIERS.length)}/${SEASON_TIERS.length}`), h('span', { class: 'muted' }, `Ends in ${fmtTime((end - now()) / 1000)}`)),
      h('p', { class: 'muted small' }, 'Earn points from stars in battle, the daily Star Bonus and Mech Journey quests.'),
      h('div', { class: 'season-row' }, SEASON_TIERS.map((r, i) => {
        const claimed = s.season.claimed.includes(i); const ok = s.season.pts >= (i + 1) * SEASON_POINTS_PER_TIER;
        return h('div', { class: `season-tier${claimed ? ' done' : ''}` }, h('b', null, `Tier ${i + 1}`),
          r.skin ? img(thumbnail('u', SKINS[r.skin].hero, 10, r.skin)) : null, rewardEl(r),
          claimed ? h('span', null, '✅') : btn('Claim', () => act({ type: 'season', tier: i }, 'win'), ok ? 'green small' : 'grey small', { disabled: !ok }));
      }))];
  }, { wide: true });
}

// ============================================================ FROSTFALL (December)
export function openEvents() {
  live('Frostfall', (t: number) => {
    const s = S(); const n = frostfallUnlocked(now());
    if (t === 0) {
      return [h('p', { class: 'muted' }, isDecember(now()) ? 'A new winter decoration lands around your outpost every 2 days in December. Find it on your island (look for ❄️) or claim it here!' : 'Frostfall returns every December.'),
        h('div', { class: 'cal' }, FROSTFALL.map((f, i) => {
          const found = s.frostfall.includes(f.id); const open = i < n;
          return h('div', { class: 'day', style: { opacity: open ? 1 : 0.5 } }, h('b', null, `Dec ${f.day}`), h('div', null, open ? f.name : '🔒'), open ? h('div', { class: 'small muted' }, f.desc) : null, open ? rewardEl(f.reward) : null,
            found ? h('div', null, '✅ Found') : open ? btn('Claim', () => app.village.claimFrost(f.id), 'green small') : null);
        })),
        h('h3', null, 'December extras'),
        h('ul', null, h('li', null, 'Cryo Walker unlocks at Barracks 6 and trains at half price.'), h('li', null, 'Snow falls on every island.'), h('li', null, 'Battles award Frost Tokens to spend in the Frost Shop.'))];
    }
    return [h('div', { class: 'row' }, h('b', null, 'Frost Tokens: '), resIcon('frost'), fmt(s.res.frost)),
      h('div', { class: 'list' }, FROST_SHOP.map(it => {
        const owned = (it.reward.equip && s.equip[it.reward.equip]) || (it.reward.skin && s.skins.includes(it.reward.skin));
        return h('div', { class: 'item' }, it.reward.skin ? img(thumbnail('u', SKINS[it.reward.skin].hero, 10, it.reward.skin)) : null,
          h('div', { class: 'info' }, h('div', { class: 'title' }, it.name), it.reward.equip ? h('div', { class: 'desc' }, EQUIPMENT[it.reward.equip].desc) : null),
          owned ? h('span', { class: 'pill' }, 'Owned') : btn([resIcon('frost'), String(it.price)], () => act({ type: 'frostShop', id: it.id }, 'coin'), 'blue small'));
      }))];
  }, { wide: true, tabs: ['❄️ Calendar', '🛒 Frost Shop'] });
}

// ============================================================ PRACTICE / LOG / LEADERBOARD
export function openPractice() {
  const s = S(); const core = coreLevel(s);
  let lvl = core;
  const lab = h('b', null, String(lvl));
  const m = modal('Practice', [
    h('p', { class: 'muted' }, 'Practice battles cost nothing: no trophies, no loot, and plasma is not spent.'),
    h('div', { class: 'item' }, h('div', { class: 'info' }, h('div', { class: 'title' }, 'Training outpost'), h('div', { class: 'desc' }, 'Attack a generated base at any Command Core level.')),
      btn('−', () => { lvl = Math.max(1, lvl - 1); lab.textContent = String(lvl); }, 'grey small'), lab, btn('+', () => { lvl = Math.min(MAX_CORE, lvl + 1); lab.textContent = String(lvl); }, 'grey small'),
      btn('Attack', () => { m.close(); app.practice('bot', lvl); }, 'red')),
    h('div', { class: 'item' }, h('div', { class: 'info' }, h('div', { class: 'title' }, 'Your own base'), h('div', { class: 'desc' }, 'Test your defense layout with your own army.')), btn('Attack', () => { m.close(); app.practice('self'); }, 'red')),
    h('div', { class: 'item' }, h('div', { class: 'info' }, h('div', { class: 'title' }, 'Friendly challenge'), h('div', { class: 'desc' }, 'Post your base to Global chat so anyone can attack it.')),
      btn('Post', () => api.post('/chat', { channel: 'global', kind: 'challenge' }).then(() => { toast('Challenge posted in Global chat', 'good'); m.close(); app.openChat('global'); }).catch(e => toast(e.message, 'error')), 'purple'))]);
}

export async function openBattleLog() {
  const m = modal('Battle Log', h('p', { class: 'muted' }, 'Loading…'), { wide: true });
  try {
    const list: any[] = await api.get('/battles');
    m.body.innerHTML = '';
    if (!list.length) { m.body.appendChild(h('p', { class: 'muted' }, 'No battles yet. Hit the Battle button to find a match!')); return; }
    for (const b of list) {
      const def = !b.mine;
      m.body.appendChild(h('div', { class: 'item' },
        h('div', { style: { fontSize: '26px' } }, def ? '🛡️' : '⚔️'),
        h('div', { class: 'info' }, h('div', { class: 'title' }, def ? `${b.attacker} attacked you` : `You attacked ${b.defender}`, h('span', { class: 'muted small' }, ` · ${b.kind} · ${ago(b.time)}`)),
          h('div', { class: 'row', style: { gap: '6px' } }, stars(b.stars), h('b', null, `${b.pct}%`), b.trophies ? h('span', { class: 'pill' }, `🏆 ${b.trophies > 0 && !def ? '+' : ''}${def ? -b.trophies : b.trophies}`) : null,
            b.loot ? costEl({ gold: b.loot.gold, plasma: b.loot.plasma, dark: b.loot.dark }) : null)),
        b.hasReplay ? btn('▶ Replay', () => { m.close(); app.watchReplay(b.id); }, 'blue small') : null,
        b.hasReplay ? btn('Share', () => api.post('/chat', { channel: 'global', kind: 'replay', payload: { battleId: b.id } }).then(() => toast('Replay shared', 'good')).catch(e => toast(e.message, 'error')), 'purple small') : null,
        def && b.attackerId ? btn('Revenge', () => { m.close(); app.friendly({ username: b.attacker }); }, 'red small', { title: 'Friendly rematch against their base' }) : null));
    }
  } catch (e: any) { m.body.innerHTML = ''; m.body.appendChild(h('p', null, e.message)); }
}

export async function openLeaderboard() {
  const m = modal('Leaderboard', h('p', { class: 'muted' }, 'Loading…'), { wide: true });
  try {
    const [players, alliances] = await Promise.all([api.get('/leaderboard'), api.get('/alliances')]);
    const show = (i: number) => {
      m.body.innerHTML = '';
      tabs.forEach((t, j) => t.classList.toggle('on', i === j));
      const wrapT = (t: HTMLElement) => h('div', { class: 'table-scroll' }, t);
      if (i === 0 && !players.length) m.body.appendChild(h('p', { class: 'muted' }, 'No players ranked yet. Win battles to climb the board!'));
      else if (i === 1 && !alliances.length) m.body.appendChild(h('p', { class: 'muted' }, 'No alliances yet. Build an Alliance Beacon and create the first one!'));
      else if (i === 0) m.body.appendChild(wrapT(h('table', { class: 'stat-table' }, players.map((p: any) => h('tr', { style: p.name === S().name ? { background: 'rgba(255,210,63,.15)' } : {} },
        h('td', null, `#${p.rank}`), h('td', null, h('a', { href: '#', onclick: (e: Event) => { e.preventDefault(); openPlayer(p.name); } }, p.name), p.online ? ' 🟢' : ''),
        h('td', { class: 'muted' }, p.alliance), h('td', null, `Core ${p.core}`), h('td', null, p.league), h('td', null, `🏆 ${p.trophies}`))))));
      else m.body.appendChild(wrapT(h('table', { class: 'stat-table' }, alliances.map((a: any, k: number) => h('tr', null, h('td', null, `#${k + 1}`), h('td', null, a.name), h('td', null, `${a.members} members`), h('td', null, `Citadel ${a.citadel}`), h('td', null, `🏆 ${a.trophies}`))))));
    };
    const tabsEl = h('div', { class: 'tabs' });
    const tabs = [btn('Players', () => show(0), 'tab'), btn('Alliances', () => show(1), 'tab')];
    tabs.forEach(t => tabsEl.appendChild(t));
    m.el.insertBefore(tabsEl, m.body);
    tabRow(tabsEl);
    show(0);
  } catch (e: any) { m.body.innerHTML = ''; m.body.appendChild(h('p', null, e.message)); }
}

// ------------------------------------------------------------ graphics settings
function graphicsSettings() {
  const w = app.world, g = w.gfx;
  const set = (c: Partial<Gfx>) => { w.applyGfx({ preset: 'custom', auto: false, ...c }); store.emit(); };
  const seg = <T,>(opts: [T, string][], cur: T, pick: (v: T) => void) =>
    h('div', { class: 'seg' }, opts.map(([v, label]) => btn(label, () => pick(v), v === cur ? '' : 'grey')));
  const opt = (label: string, hint: string, control: any) =>
    h('div', { class: 'gfx-opt' }, h('div', null, h('div', { class: 'name' }, label), h('div', { class: 'muted small' }, hint)), control);
  const toggle = (on: boolean, flip: (v: boolean) => void) =>
    h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: on, onchange: (e: any) => flip(e.target.checked) }), h('span'));
  const presets: [Preset, string][] = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']];
  return [
    h('h3', null, 'Graphics'),
    h('div', { class: 'seg presets' },
      btn('Auto', () => { w.setAuto(); store.emit(); }, g.auto ? '' : 'grey'),
      ...presets.map(([p, label]) => btn(label, () => { w.setQuality(p); store.emit(); }, !g.auto && g.preset === p ? '' : 'grey'))),
    h('p', { class: 'muted small' }, g.auto ? `Auto (now ${g.preset}): the game lowers the graphics by itself if it starts to lag.` : g.preset === 'custom' ? 'Custom settings. Pick a preset to reset them.' :
      { low: 'Fastest. Best for older phones and saving battery.', medium: 'Balanced for most phones and laptops.', high: 'Sharp shadows, glow and smooth edges.', ultra: 'Extra resolution and anti-aliasing for strong graphics cards.' }[g.preset]),
    opt('Resolution', 'Lower is faster, higher is sharper', seg([[0.5, '50%'], [0.75, '75%'], [0.9, '90%'], [1, '100%'], [1.25, '125%'], [1.5, '150%']], g.res, v => set({ res: v }))),
    opt('Shadows', 'Shadows cast by buildings, trees and troops', seg([[0, 'Off'], [1, 'Low'], [2, 'Medium'], [3, 'High']], g.shadows, v => set({ shadows: v }))),
    opt('Bloom glow', 'Glowing lights, lasers and explosions', toggle(g.bloom, v => set({ bloom: v }))),
    opt('Anti-aliasing', 'Smooths jagged edges', toggle(g.aa, v => set({ aa: v }))),
    opt('Surface detail', 'Panel seams, rivets, worn paint, masonry and wood grain', toggle(g.detail, v => set({ detail: v }))),
    opt('Ambient occlusion', 'Soft contact shadows where things meet (needs a stronger device)', toggle(g.ao, v => set({ ao: v }))),
    opt('Grass & flowers', 'Swaying grass tufts and flower patches', toggle(g.foliage, v => set({ foliage: v }))),
    opt('Clouds & birds', 'Drifting clouds and circling seagulls', toggle(g.sky, v => set({ sky: v }))),
    opt('FPS limit', 'Cap the frame rate to save battery', seg([[30, '30'], [60, '60'], [0, 'Unlimited']], g.fps, v => set({ fps: v }))),
    opt('Brightness', `${Math.round(g.bright * 100)}%`, h('input', { type: 'range', min: '0.7', max: '1.4', step: '0.05', value: String(g.bright), class: 'gfx-range',
      oninput: (e: any) => { w.applyGfx({ bright: +e.target.value }); }, onchange: () => store.emit() })),
    opt('Show FPS', 'Frame counter in the corner', toggle(app.showFps, v => { app.showFps = v; localStorage.setItem('ms.fps', v ? '1' : '0'); store.emit(); })),
  ];
}

// ============================================================ SHOP
const SHOP_TABS = ['⭐ Offers', '💎 Gems & Medals', '🗿 Decorations', '✨ Fancy', '🧳 Trader', '🏝️ Sceneries'];
export function openShop(tab = 0) {
  live('Shop', (t: number) => [renderOffers, renderGemsMedals, renderDecoShop, renderFancy, renderTrader, renderSceneries][t](), { wide: true, tabs: SHOP_TABS, tab });
}
const priceEl = (c: Cost) => h('span', { class: 'cost' }, Object.keys(c).map(k => h('span', { class: 'cost-item' }, resIcon(k as any), fmt((c as any)[k]))));
const wallet = (keys: (keyof typeof RES)[]) => h('div', { class: 'wallet' }, keys.map(k => h('span', { class: 'pill' }, resIcon(k as any), ` ${fmt(Math.floor(S().res[k as keyof typeof RES] ?? 0))} ${RES[k as keyof typeof RES].name}`)));
function offerCard(o: Offer) {
  const s = S(); const st = offerStatus(s, o, now());
  const per = periodOf(o);
  const left = o.limit && st.left !== Infinity ? (per === 'once' ? (st.left ? `${st.left} left` : '') : `${st.left}/${o.limit} left ${per === 'day' ? 'today' : per === 'week' ? 'this week' : 'this month'}`) : '';
  return h('div', { class: `offer${st.ok ? '' : ' dim'}` },
    o.badge ? h('div', { class: 'badge' }, o.badge) : null,
    h('div', { class: 'offer-icon' }, o.icon),
    h('div', { class: 'name' }, o.name),
    h('div', { class: 'sub' }, o.desc),
    left ? h('div', { class: 'sub left' }, left) : null,
    o.was ? h('div', { class: 'was' }, priceEl(o.was)) : null,
    btn(st.ok ? priceEl(o.price) : [st.why === 'Already owned' || st.why === 'Already bought' ? '✔ ' + st.why : priceEl(o.price)], async () => {
      if (!st.ok) { toast(st.why, 'error'); return; }
      const total = (o.price.gems ?? 0);
      if (total >= 500 && !(await confirmBox(`Buy ${o.name} for ${fmt(total)} gems?`, 'Buy'))) return;
      act({ type: 'shopBuy', id: o.id }, 'coin');
    }, st.ok ? 'green small' : 'grey small'));
}
const offerGrid = (list: Offer[]) => h('div', { class: 'offer-grid' }, list.map(offerCard));

function renderOffers() {
  const t = now();
  return [
    h('p', { class: 'muted small' }, 'Prices here are in gems or other in-game currencies. Gems can be bought in the 💎 Gems & Medals tab.'),
    wallet(['gems']),
    h('h3', null, '⭐ Special offers'), h('p', { class: 'muted small' }, 'Big-value bundles. Each can be bought once.'), offerGrid(sectionOffers('special', t)),
    h('h3', null, isDecember(t) ? '❄️ Seasonal packs (Frostfall)' : '📅 Seasonal packs'), offerGrid(sectionOffers('seasonal', t)),
    h('div', { class: 'row between' }, h('h3', null, '🔥 Daily deals'), h('span', { class: 'pill' }, `New deals in ${fmtTime(untilMidnight(t) / 1000)}`)),
    h('p', { class: 'muted small' }, 'Discounted every day. One of each per day.'), offerGrid(sectionOffers('daily', t)),
  ];
}

// real-money gem packs (PayMongo); the server says whether purchases are switched on
let payCfg: { enabled: boolean; testMode: boolean; packs: GemPack[] } | null = null;
let payCfgLoading = false;
function loadPayConfig() {
  if (payCfg || payCfgLoading) return;
  payCfgLoading = true;
  api.get('/pay/config').then(c => { payCfg = c; store.emit(); }).catch(() => {}).finally(() => { payCfgLoading = false; });
}
let buying = false;
async function buyGems(p: GemPack) {
  if (buying) return;
  buying = true;
  try {
    const r = await api.post('/pay/checkout', { pack: p.id, returnTo: location.origin + location.pathname });
    toast('Opening the secure PayMongo checkout…');
    location.href = r.url;
  } catch (e) { toast((e as Error).message, 'error'); buying = false; }
}
function renderGemPacks() {
  loadPayConfig();
  const out: any[] = [h('h3', null, '💳 Buy gems')];
  if (!payCfg) return [...out, h('p', { class: 'muted small' }, 'Loading…')];
  if (!payCfg.enabled) return [...out, h('p', { class: 'muted small' }, 'Gem packs are coming soon.')];
  out.push(h('p', { class: 'muted small' }, payCfg.testMode
    ? '🧪 Test mode: no real money is charged. Use PayMongo test payments.'
    : 'Pay with GCash, Maya, card or QR Ph through PayMongo. Gems are added as soon as your payment is confirmed.'));
  out.push(h('div', { class: 'offer-grid' }, payCfg.packs.map(p => {
    const bonus = gemPackBonus(p);
    return h('div', { class: 'offer' },
      bonus ? h('div', { class: 'badge' }, `+${bonus}% gems`) : null,
      h('div', { class: 'offer-icon' }, p.gems >= 7000 ? '💰' : '💎'),
      h('div', { class: 'name' }, `${fmt(p.gems)} gems`), h('div', { class: 'sub' }, p.name),
      btn(`₱${p.php.toLocaleString('en-US')}`, () => buyGems(p), 'green small'));
  })));
  return out;
}

function renderGemsMedals() {
  const t = now();
  return [
    wallet(['gems', 'credits']),
    ...renderGemPacks(),
    h('h3', null, '💎 Spend gems'),
    h('div', { class: 'offer-grid' }, Object.values(ITEMS).map(d => h('div', { class: 'offer' }, h('div', { class: 'offer-icon' }, d.snack ? '🔋' : d.id === 'alloyChest' ? '🧰' : '⚙️'),
      h('div', { class: 'name' }, d.name), h('div', { class: 'sub' }, d.desc),
      btn(priceEl({ gems: d.gems }), () => act({ type: 'buyItem', id: d.id }, 'coin'), 'green small')))),
    h('h3', null, 'Fill storages'), h('div', { class: 'row' }, (['gold', 'plasma', 'dark'] as const).map(r => btn([resIcon(r), `Fill ${RES[r].name}`], () => fillStorage(r), 'grey small'))),
    h('h3', null, '🏅 Medal shop (Citadel Credits)'),
    h('p', { class: 'muted small' }, 'Earn Citadel Credits from the stars you win in battles, then spend them here. No limits.'),
    offerGrid(sectionOffers('medals', t)),
  ];
}

function renderDecoShop() {
  const s = S(); const t = now();
  const owned = Object.keys(s.decos).filter(id => s.decos[id] > 0);
  const out: any[] = [wallet(['gems', 'credits', 'frost']),
    h('p', { class: 'muted small' }, 'Decorations are permanent. Buy them once, then place them anywhere on your base for free. They are only for looks and are not part of battles.')];
  if (owned.length) {
    out.push(h('h3', null, '🎒 Your decorations'));
    out.push(h('div', { class: 'grid' }, owned.map(id => {
      const placed = countOf(s, id), have = s.decos[id];
      return h('div', { class: 'card' }, img(thumbnail('b', id, 1)), h('div', { class: 'name' }, BUILDINGS[id].name), h('div', { class: 'count' }, `${placed}/${have} placed`),
        placed < have ? btn('Place', () => { closeAllModals(); app.village.startPlace(id); }, 'green small') : h('div', { class: 'sub' }, 'All placed'));
    })));
  }
  out.push(h('h3', null, '🛒 Buy decorations'), offerGrid(sectionOffers('deco', t)));
  return out;
}

function renderFancy() {
  const s = S(); const t = now(); const core = coreLevel(s);
  const out: any[] = [wallet(['starshard']),
    h('p', { class: 'muted small' }, 'Rare cosmetics for Starshards. Get Starshards from Alloy Chests, daily deals, the Trader and the Medal shop.')];
  if (core < FANCY_CORE) { out.push(h('div', { class: 'locked-box' }, `🔒 The Fancy Shop opens at Command Core ${FANCY_CORE}.`)); }
  out.push(offerGrid(sectionOffers('fancy', t)));
  if (s.auras.length) {
    out.push(h('h3', null, '✨ Command Core effects'));
    out.push(h('div', { class: 'row' }, btn(s.aura ? 'None' : '✔ None', () => act({ type: 'setAura', id: null }), s.aura ? 'grey small' : 'small'),
      s.auras.map(id => btn([h('span', { style: { color: AURAS[id].color } }, '●'), ' ', AURAS[id].name], () => act({ type: 'setAura', id }, 'spell'), s.aura === id ? 'small' : 'grey small'))));
  }
  return out;
}

function renderTrader() {
  const s = S(); const t = now(); const core = coreLevel(s);
  const out: any[] = [wallet(['gems', 'credits', ...(isDecember(t) ? ['frost' as const] : [])])];
  if (core < TRADER_CORE) return [...out, h('div', { class: 'locked-box' }, `🧳 The Trader arrives at your base at Command Core ${TRADER_CORE}.`)];
  out.push(h('div', { class: 'row between' }, h('p', { class: 'muted small' }, `New offers every Tuesday. Gem offers unlock at Command Core 8.${isDecember(t) ? ' Frostfall offers take Frost Tokens.' : ''}`),
    h('span', { class: 'pill' }, `Refreshes in ${fmtTime(untilTuesday(t) / 1000)}`)));
  out.push(offerGrid(sectionOffers('trader', t)));
  return out;
}

function renderSceneries() {
  const s = S(); const t = now();
  const offers = Object.values(OFFERS).filter(o => o.section === 'scenery');
  return [wallet(['gems', ...(isDecember(t) ? ['frost' as const] : [])]),
    h('p', { class: 'muted small' }, 'A scenery changes the whole island around your base: grass, trees, sand, sea and sky. Your base and buildings stay the same.'),
    h('div', { class: 'offer-grid' }, Object.keys(SCENERIES).map(id => {
      const own = s.sceneries.includes(id), on = s.scenery === id;
      const o = offers.find(x => x.reward.scenery === id);
      const st = o ? offerStatus(s, o, t) : null;
      return h('div', { class: `offer scenery-${id}${on ? ' on' : ''}` }, h('div', { class: 'scenery-swatch' }),
        h('div', { class: 'name' }, SCENERIES[id].name), h('div', { class: 'sub' }, SCENERIES[id].desc),
        own ? btn(on ? '✔ In use' : 'Use', () => { if (!on) act({ type: 'setScenery', id }, 'spell'); }, on ? 'grey small' : 'blue small')
          : o && st?.listed ? btn(priceEl(o.price), () => { if (!st.ok) { toast(st.why, 'error'); return; } act({ type: 'shopBuy', id: o.id }, 'coin'); }, st.ok ? 'green small' : 'grey small')
          : h('div', { class: 'sub' }, id === 'frozen' ? 'Available during Frostfall (December)' : 'Not on sale right now'));
    }))];
}

// lets other screens (like the Alliance window) open the Build menu without importing this file
app.openBuild = () => openBuildMenu(0);
