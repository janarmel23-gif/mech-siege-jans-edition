// ============================================================================
// Village HUD: profile + XP (top left), resources (top right), builders,
// side buttons, the bottom-left Battle button and bottom-right Build button,
// plus the building selection panel and placement bars.
// ============================================================================
import { h, btn, fmt, fmtTime, resIcon, toast, bar, setNum } from './dom.ts';
import { store } from '../net.ts';
import { app } from '../app.ts';
import { audio } from '../engine/audio.ts';
import {
  BUILDINGS, RES, leagueOf, xpLevelOf, STAR_BONUS_STARS, levelCap, bCost, reqCore, JOURNEY_UNLOCK, isDecember, frostfallUnlocked,
  guardianSlots, GUARDIANS, SEASON_TIERS, SEASON_POINTS_PER_TIER, FROSTFALL,
} from '../../../shared/data.ts';
import { cap, coreLevel, builders, busyBuilders, jobFor, gemCost, collectable, bLevel, canPay } from '../../../shared/economy.ts';
import * as P from './panels.ts';
import * as S from './social.ts';

export class Hud {
  root = h('div', { class: 'hud', style: { position: 'absolute', inset: '0', pointerEvents: 'none' } });
  els: Record<string, HTMLElement> = {};
  sel: HTMLElement | null = null;
  menu: HTMLElement | null = null;
  timer = 0;

  mount() {
    document.getElementById('ui')!.appendChild(this.root);
    this.render();
    this.timer = window.setInterval(() => { store.tick(); this.refresh(); this.refreshSel(); }, 1000);
    store.on(() => { this.refresh(); this.refreshSel(); });
    app.village.onSelect = uid => this.showSel(uid);
    app.village.onPlaceChange = () => this.placeBar();
    app.village.onGuardChange = () => this.guardBar();
    app.village.onHeroTap = id => P.openRobot(id);
  }
  unmount() { clearInterval(this.timer); this.root.remove(); this.root = h('div', { class: 'hud', style: { position: 'absolute', inset: '0', pointerEvents: 'none' } }); }
  show(v: boolean) { this.root.style.display = v ? '' : 'none'; }

  render() {
    const R = this.root; R.innerHTML = '';
    const auto = (e: HTMLElement) => { e.style.pointerEvents = 'auto'; return e; };
    // top-left profile
    this.els.xp = h('div', { class: 'xp-badge' }, '1');
    this.els.name = h('div', { class: 'pname' }, '');
    this.els.troph = h('div', { class: 'trophies' }, '');
    this.els.xpbar = bar(0, 'xp');
    (this.els.xpbar as HTMLElement).style.width = '120px'; (this.els.xpbar as HTMLElement).style.height = '7px';
    R.appendChild(auto(h('div', { class: 'hud-tl' }, h('div', { class: 'profile-btn', onclick: () => { audio.play('click'); P.openProfile(); } }, this.els.xp, h('div', null, this.els.name, this.els.troph, this.els.xpbar)))));
    // top-right resources
    const resRow = (r: 'gold' | 'plasma' | 'dark' | 'gems') => {
      const val = h('div', { class: 'val' }, '0');
      const fill = h('div', { class: 'fill' }, h('div', { style: { background: RES[r].color, width: '0%' } }));
      const row = h('div', { class: 'resbar', title: RES[r].name, 'data-res': r }, resIcon(r), val, r === 'gems' ? h('div', { class: 'plus', onclick: () => P.openShop(1) }, '+') : fill);
      this.els['v_' + r] = val; this.els['f_' + r] = fill.firstChild as HTMLElement; this.els['r_' + r] = row;
      return row;
    };
    this.els.ores = h('div', { class: 'ores' });
    R.appendChild(auto(h('div', { class: 'hud-tr' }, resRow('gold'), resRow('plasma'), resRow('dark'), resRow('gems'), this.els.ores)));
    // top center
    this.els.builders = h('div', { class: 'chip clickable', title: 'Builders: see all upgrades' }, '');
    this.els.builders.addEventListener('click', () => P.openBuildMenu(4));
    this.els.shield = h('div', { class: 'chip', title: 'Shield' }, '');
    R.appendChild(auto(h('div', { class: 'hud-tc' }, this.els.builders, this.els.shield)));
    // side buttons
    this.els.chatBadge = h('span', { class: 'badge', style: { display: 'none' } }, '!');
    this.els.friendBadge = h('span', { class: 'badge', style: { display: 'none' } }, '!');
    R.appendChild(auto(h('div', { class: 'hud-left' },
      btn([h('span', null, '💬'), h('small', null, 'Chat'), this.els.chatBadge], () => app.openChat(), 'round blue'),
      btn([h('span', null, '👥'), h('small', null, 'Friends'), this.els.friendBadge], () => S.openFriends(), 'round blue'),
      btn([h('span', null, '🛡️'), h('small', null, 'Alliance')], () => S.openAlliance(), 'round blue'),
      btn([h('span', null, '🏆'), h('small', null, 'Ranks')], () => P.openLeaderboard(), 'round blue'))));
    this.els.evBadge = h('span', { class: 'badge', style: { display: 'none' } }, '!');
    this.els.jBadge = h('span', { class: 'badge', style: { display: 'none' } }, '!');
    this.els.sBadge = h('span', { class: 'badge', style: { display: 'none' } }, '!');
    this.els.iBadge = h('span', { class: 'badge', style: { display: 'none' } }, '');
    this.els.evBtn = btn([h('span', null, '❄️'), h('small', null, 'Frostfall'), this.els.evBadge], () => P.openEvents(), 'round purple');
    R.appendChild(auto(h('div', { class: 'hud-right' },
      this.els.evBtn,
      btn([h('span', null, '🤖'), h('small', null, 'Journey'), this.els.jBadge], () => P.openJourney(), 'round purple'),
      btn([h('span', null, '🎫'), h('small', null, 'Season'), this.els.sBadge], () => P.openSeason(), 'round purple'),
      btn([h('span', null, '🎒'), h('small', null, 'Items'), this.els.iBadge], () => P.openInventory(0), 'round purple'),
      btn([h('span', null, '🛒'), h('small', null, 'Shop')], () => P.openShop(0), 'round purple'))));
    // bottom-left battle
    this.els.starBadge = h('span', { class: 'badge', style: { display: 'none' } }, '★');
    const battle = btn([h('span', null, '⚔️'), h('small', null, 'Battle'), this.els.starBadge], () => this.toggleBattleMenu(), 'big-btn red');
    this.els.bl = h('div', { class: 'hud-bl' }, battle);
    R.appendChild(auto(this.els.bl));
    // bottom-right build
    R.appendChild(auto(h('div', { class: 'hud-br' }, btn([h('span', null, '🔨'), h('small', null, 'Build')], () => P.openBuildMenu(0), 'big-btn'))));
    this.els.fps = h('div', { class: 'fps' });
    R.appendChild(this.els.fps);
    this.refresh();
  }

  toggleBattleMenu() {
    if (this.menu) { this.menu.remove(); this.menu = null; return; }
    const s = store.state;
    const core = coreLevel(s);
    const fee = Math.round(50 * core * core);
    const close = () => { this.menu?.remove(); this.menu = null; };
    this.menu = h('div', { class: 'popmenu' },
      btn([h('div', null, '🌍 Find a Match'), h('div', { class: 'small', style: { opacity: 0.8 } }, resIcon('gold'), `${fmt(fee)} to search`)], () => { close(); app.findMatch(); }, 'red'),
      btn('🎯 Practice', () => { close(); P.openPractice(); }, 'blue'),
      btn('📜 Battle Log', () => { close(); P.openBattleLog(); }, 'grey'),
      btn('🪖 Edit Army', () => { close(); P.openArmy(); }, 'green'),
      h('div', { class: 'item', style: { padding: '6px 10px' } }, h('div', { class: 'info' },
        h('div', { class: 'title' }, `⭐ Star Bonus ${Math.min(STAR_BONUS_STARS, s.starsToday)}/${STAR_BONUS_STARS}`),
        h('div', { class: 'desc' }, s.starClaimed ? 'Collected today. Resets at 00:00 UTC.' : 'Earn stars in multiplayer battles. Rewards scale with your Command Core.')),
        s.starsToday >= STAR_BONUS_STARS && !s.starClaimed ? btn('Claim', () => { close(); if (store.act({ type: 'starBonus' })) audio.play('win'); }, 'green small') : null));
    this.els.bl.appendChild(this.menu);
  }

  refresh() {
    const s = store.state;
    if (!s) return;
    const now = store.now();
    const xp = xpLevelOf(s.xp);
    this.els.xp.textContent = String(xp.level);
    this.els.name.textContent = s.name;
    const lg = leagueOf(s.trophies);
    this.els.troph.innerHTML = '';
    this.els.troph.append(`🏆 ${s.trophies} `, h('span', { style: { color: lg.color } }, lg.name));
    ((this.els.xpbar as HTMLElement).firstChild as HTMLElement).style.width = `${(xp.into / xp.need) * 100}%`;
    for (const r of ['gold', 'plasma', 'dark', 'gems'] as const) {
      setNum(this.els['v_' + r], s.res[r], this.els['r_' + r]);
      if (r !== 'gems') { const c = cap(s, r); this.els['f_' + r].style.width = `${Math.min(100, (s.res[r] / Math.max(1, c)) * 100)}%`; (this.els['r_' + r] as HTMLElement).title = `${RES[r].name}: ${fmt(s.res[r])} / ${fmt(c)}`; }
    }
    this.els.r_dark.style.display = coreLevel(s) >= 7 || s.res.dark > 0 ? '' : 'none';
    this.els.ores.innerHTML = '';
    for (const r of ['alloy', 'flux', 'starshard', 'credits'] as const) this.els.ores.appendChild(h('span', { title: RES[r].name }, resIcon(r), fmt(s.res[r])));
    if (isDecember(now) || s.res.frost) this.els.ores.appendChild(h('span', { title: RES.frost.name }, resIcon('frost'), fmt(s.res.frost)));
    this.els.builders.textContent = `🔨 ${builders(s) - busyBuilders(s)}/${builders(s)}`;
    this.els.shield.style.display = s.shieldUntil > now ? '' : 'none';
    this.els.shield.textContent = `🛡️ ${fmtTime((s.shieldUntil - now) / 1000)}`;
    const show = (e: HTMLElement, on: boolean, txt?: string) => { e.style.display = on ? '' : 'none'; if (txt !== undefined) e.textContent = txt; };
    show(this.els.starBadge, s.starsToday >= STAR_BONUS_STARS && !s.starClaimed);
    const ffN = frostfallUnlocked(now);
    show(this.els.evBadge, FROSTFALL.slice(0, ffN).some(f => !s.frostfall.includes(f.id)));
    this.els.evBtn.style.display = isDecember(now) || s.res.frost > 0 ? '' : 'none';
    show(this.els.sBadge, SEASON_TIERS.some((_, i) => !s.season.claimed.includes(i) && s.season.pts >= (i + 1) * SEASON_POINTS_PER_TIER));
    show(this.els.jBadge, coreLevel(s) >= JOURNEY_UNLOCK && P.journeyClaimable());
    show(this.els.iBadge, s.items.length > 0, String(s.items.length));
    if (app.showFps) this.els.fps.textContent = `${Math.round(app.world.fps)} fps · ${app.world.quality}`; else this.els.fps.textContent = '';
  }

  // ------------------------------------------------------------ selection panel
  showSel(uid: number | null) {
    this.sel?.remove(); this.sel = null;
    if (this.menu) { this.menu.remove(); this.menu = null; }
    if (uid === null) return;
    this.sel = h('div', { class: 'selpanel' });
    this.sel.style.pointerEvents = 'auto';
    this.root.appendChild(this.sel);
    this.refreshSel();
  }
  refreshSel() {
    const uid = app.village.selected;
    if (!this.sel || uid === null) return;
    const s = store.state;
    const b = s.b.find(x => x.u === uid);
    if (!b) { this.showSel(null); return; }
    const d = BUILDINGS[b.t];
    const core = coreLevel(s);
    const job = jobFor(s, 'b', b.u);
    const now = store.now();
    const key = JSON.stringify([b.u, b.l, job?.end, job ? Math.floor(now / 1000) : 0, s.res.gold, s.res.plasma, s.res.dark, s.res.gems, busyBuilders(s)]);
    if (this.sel.dataset.key === key) return;
    this.sel.dataset.key = key;
    this.sel.innerHTML = '';
    this.sel.appendChild(h('div', { class: 'stitle' }, `${d.name}${b.l > 0 ? ` (Level ${b.l})` : ''}`));
    const btns = h('div', { class: 'sbtns' });
    btns.appendChild(btn([h('span', null, 'ℹ️'), 'Info'], () => P.openInfo(b.u), 'grey'));
    if (job) {
      const rem = (job.end - now) / 1000;
      btns.appendChild(btn([h('span', null, fmtTime(rem)), h('span', { class: 'cost' }, resIcon('gems'), String(gemCost(rem)))], () => { if (store.act({ type: 'finish', job: job.id })) audio.play('upgrade'); }, 'green'));
    } else if (b.l >= 1) {
      const maxL = b.t === 'core' ? 19 : d.max;
      if (b.l < maxL) {
        const need = reqCore(b.t, b.l + 1);
        const cost = bCost(b.t, b.l + 1);
        if (need > core) btns.appendChild(btn([h('span', null, '⬆️ Upgrade'), h('span', { class: 'small' }, `Core ${need}`)], () => toast(`Requires Command Core level ${need}`, 'error'), 'grey'));
        else btns.appendChild(btn([h('span', null, '⬆️ Upgrade'), h('span', { class: `cost` }, Object.entries(cost).map(([k, v]) => h('span', { class: `cost-item${(s.res as any)[k] < (v as number) ? ' short' : ''}` }, resIcon(k as any), fmt(v as number))))], () => P.confirmUpgrade(b.u), 'green'));
      }
    }
    if (d.prod && b.l >= 1 && !job) btns.appendChild(btn([h('span', null, '🧺'), 'Collect'], () => app.village.collect(b.u), 'blue'));
    if (b.t === 'core') btns.appendChild(btn([h('span', null, '🛡️'), 'Defense Troops'], () => P.openCoreTroops(), 'purple'));
    if (b.t === 'sentinelBay' && b.l >= 1) btns.appendChild(btn([h('span', null, '🗿'), 'Guardians'], () => app.village.startGuardians(), 'purple'));
    if ((b.t === 'barracks' || b.t === 'armyCamp' || b.t === 'squadFoundry') && b.l >= 1) btns.appendChild(btn([h('span', null, '🪖'), 'Army'], () => P.openArmy(), 'purple'));
    if (b.t === 'lab' && b.l >= 1) btns.appendChild(btn([h('span', null, '🧪'), 'Research'], () => P.openBuildMenu(1), 'purple'));
    if (b.t === 'forge' && b.l >= 1) btns.appendChild(btn([h('span', null, '⚒️'), 'Equipment'], () => P.openBuildMenu(2), 'purple'));
    if (b.t === 'droneBay' && b.l >= 1) btns.appendChild(btn([h('span', null, '🛸'), 'Pets'], () => P.openBuildMenu(3), 'purple'));
    if (b.t === 'mechHangar' && b.l >= 1) btns.appendChild(btn([h('span', null, '🤖'), 'Robots'], () => P.openRobots(), 'purple'));
    if (b.t === 'allianceBeacon' && b.l >= 1) btns.appendChild(btn([h('span', null, '🛡️'), 'Alliance'], () => S.openAlliance(), 'purple'));
    if (d.store && b.l >= 1) btns.appendChild(btn([h('span', null, '💎'), 'Fill'], () => P.fillStorage(d.store!.res as any), 'grey'));
    if ((b.t === 'gunnerTower' || b.t === 'scatterCannon') && b.l >= d.max && core >= 16) btns.appendChild(btn([h('span', null, '🚀'), 'Merge'], () => P.openMerge(), 'red'));
    this.sel.appendChild(btns);
  }

  placeBar() {
    this.els.place?.remove();
    const p = app.village.placing;
    if (!p) return;
    const d = BUILDINGS[p.type];
    const s = store.state;
    const n = s.b.filter(x => x.t === p.type).length;
    this.els.place = h('div', { class: 'place-bar' },
      btn('✕', () => app.village.cancelPlace(), 'red round'),
      h('div', { class: 'chip' }, `${d.name} · `, (() => { const c = bCost(p.type, 1, n); return h('span', { class: 'cost' }, Object.keys(c).length ? Object.entries(c).map(([k, v]) => h('span', null, resIcon(k as any), fmt(v as number))) : 'FREE'); })()),
      btn('✓', () => app.village.confirmPlace(), 'green round'));
    this.els.place.style.pointerEvents = 'auto';
    this.root.appendChild(this.els.place);
  }
  guardBar() {
    this.els.guard?.remove();
    const gm = app.village.guardMode;
    if (!gm) return;
    const lvl = bLevel(store.state, 'sentinelBay');
    const types = Object.keys(GUARDIANS).filter(k => GUARDIANS[k].unlock <= lvl);
    this.els.guard = h('div', { class: 'place-bar', style: { flexDirection: 'column', gap: '8px' } },
      h('div', { class: 'chip' }, `Guardians ${gm.list.length}/${guardianSlots(lvl)} · tap open ground to place, tap a guardian to remove, drag to move`),
      h('div', { class: 'row', style: { justifyContent: 'center' } },
        ...types.map(t => btn(GUARDIANS[t].name, () => { gm.type = t; this.guardBar(); }, gm.type === t ? '' : 'grey small')),
        btn('Cancel', () => app.village.endGuardians(false), 'red'),
        btn('Save', () => { app.village.endGuardians(true); toast('Guardians saved', 'good'); }, 'green')));
    this.els.guard.style.pointerEvents = 'auto';
    this.root.appendChild(this.els.guard);
  }
}
