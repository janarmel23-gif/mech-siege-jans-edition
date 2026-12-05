// ============================================================================
// Battle mode: runs the deterministic simulation and renders it in 3D with
// effects, plus the battle HUD (troop cards, timer, stars, 4x speed, results).
// Also used for replays.
// ============================================================================
import * as THREE from 'three';
import { World, tw } from './engine/world.ts';
import type { InputHandler, Tile } from './engine/world.ts';
import { FX, COL } from './engine/fx.ts';
import { buildingModel, unitModel, rubble, scaffold, G, M, P, PAL, GLOW, thumbnail } from './engine/models.ts';
import type { Rig } from './engine/models.ts';
import { audio } from './engine/audio.ts';
import { buildWallMeshes, animateRig } from './village.ts';
import { Battle } from '../../shared/sim.ts';
import type { BattleSetup, InputEv, SB, SU, RenderEv, BattleResult, Loot } from '../../shared/sim.ts';
import { BUILDINGS, UNITS, SPELLS, HEROES, SQUADS, TICK, TPS, PREP_SECONDS, FAST_FORWARD_AFTER, BATTLE_TICKS, PETS, GUARDIANS } from '../../shared/data.ts';
import { h, btn, fmt, toast, stars, resIcon, modal, fmtTime, flyIcons, countUp, confetti, bump } from './ui/dom.ts';
import { api, store } from './net.ts';

export interface BattleStart {
  battleId?: string; kind: 'pvp' | 'bot' | 'practice' | 'friendly' | 'replay'; setup: BattleSetup;
  defender: { name: string; trophies: number; core: number }; stakes?: { win: number; lose: number }; totalLoot?: Loot;
  events?: InputEv[]; replayMeta?: { attacker: string; defender: string; stars: number; pct: number; id?: string };
}
interface BObj { g: THREE.Group; rig: Rig; b: SB; lastHp: number; hpBar?: THREE.Group; ice?: THREE.Mesh; dead: boolean; shakeT: number; squashT: number; collapse: number; mark?: THREE.Group; lootRes?: 'gold' | 'plasma' | 'dark' }
interface UObj { g: THREE.Group; rig: Rig; u: SU; hpBar: THREE.Group; ring?: THREE.Mesh; dying: number; flyH: number; base: number; born: number; drop: number; landed: boolean; fallV: number; crashed: boolean; headV?: THREE.Vector3 }
const LOOT_COL: Record<string, THREE.Color> = { gold: new THREE.Color(0xffd23f), plasma: new THREE.Color(0xff4fd8), dark: new THREE.Color(0x9d6bff) };

const BAR_BG = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.65, depthTest: false });
const BAR_ATK = new THREE.MeshBasicMaterial({ color: 0x5cff6a, depthTest: false });
const BAR_DEF = new THREE.MeshBasicMaterial({ color: 0xff7a3a, depthTest: false });
const BAR_HERO = new THREE.MeshBasicMaterial({ color: 0x7fd8ff, depthTest: false });
function hpBar(w: number, mat: THREE.Material) {
  const g = new THREE.Group();
  const bg = new THREE.Mesh(G.plane, BAR_BG); bg.scale.set(w + 0.06, 0.16, 1); bg.renderOrder = 10; g.add(bg);
  const fg = new THREE.Mesh(G.plane, mat); fg.scale.set(w, 0.1, 1); fg.position.z = 0.001; fg.renderOrder = 11; g.add(fg);
  g.userData.w = w; g.userData.fg = fg;
  return g;
}
function setBar(g: THREE.Group, frac: number) { const w = g.userData.w, fg = g.userData.fg as THREE.Mesh; fg.scale.x = Math.max(0.001, w * frac); fg.position.x = -(w - w * frac) / 2; }

const SHOT_SOUND: Record<string, string> = { empressVela: 'zap', mirror: 'zap', forgeWarden: 'zap', tidebreaker: 'shot', sentinelPrime: 'cannon', fieldTurret: 'shot', crownFalcon: 'melee', cannon: 'cannon', bullet: 'shot', mortar: 'cannon', flak: 'rocket', zap: 'zap', spark: 'zap', rocket: 'rocket', scatter: 'cannon', thorn: 'shot', gunner: 'shot', voltRanger: 'shot', arcMage: 'zap', teslaColossus: 'zap', hoverWraith: 'shot', lancerPrime: 'shot', aegisCore: 'shot', sniperDrone: 'shot', wraithling: 'shot', sparkDrone: 'zap', infernoDrake: 'rocket', airship: 'boom' };
const DELAYED_BOOM = new Set(['mortar', 'scatter', 'rocket']);

export class BattleView implements InputHandler {
  world: World; fx: FX;
  data!: BattleStart;
  battle!: Battle;
  bObjs = new Map<number, BObj>();
  uObjs = new Map<number, UObj>();
  wallGroup: THREE.Group | null = null;
  wallsDirty = false;
  sel: { k: 'd' | 's' | 'q' | 'h'; id: string } | null = null;
  prep = PREP_SECONDS;
  speed = 1;
  acc = 0;
  done = false;
  replay = false;
  paused = false;
  hud!: HTMLElement;
  els: Record<string, HTMLElement> = {};
  rangeGroup: THREE.Group | null = null;
  onExit: () => void = () => {};
  onNext: () => void = () => {};
  onReplay: (d: BattleStart) => void = () => {};
  private upd = (dt: number, t: number) => this.update(dt, t);
  private lastWarn = 0;
  private zoneFx = 0;
  /** Seconds of slow motion left (hero abilities). */
  private slowmo = 0;
  private smokers: { x: number; z: number; until: number; size: number }[] = [];
  private bond: { line: THREE.Line; a: number; b: number } | null = null;
  private lastDestroy = { x: 0, z: 0 };
  private bumpKey = '';

  constructor(world: World, fx: FX) { this.world = world; this.fx = fx; }

  start(d: BattleStart) {
    this.data = d;
    this.replay = d.kind === 'replay';
    this.battle = new Battle(d.setup);
    if (d.events) for (const e of d.events) this.battle.input({ ...e });
    this.prep = this.replay ? 0 : PREP_SECONDS;
    this.speed = 1; this.acc = 0; this.done = false; this.sel = null; this.paused = false; this.left = false; this.replayStarted = false;
    this.world.clearRoot(); this.fx.clear();
    this.bObjs.clear(); this.uObjs.clear(); this.wallGroup = null;
    this.slowmo = 0; this.smokers = []; this.bond = null;
    this.world.handler = this;
    this.world.limits = { min: 12, max: 72 };
    this.world.focus(0, 2, 50);
    for (const b of this.battle.buildings) {
      if (b.wall) continue;
      if (b.trap && !this.replay) continue;
      const { g, rig } = buildingModel(b.type, b.level);
      g.position.set(tw(b.cx), 0, tw(b.cy));
      if (b.up) g.add(scaffold(b.size));
      this.world.root.add(g);
      const L = d.setup.loot[b.uid];
      const lootRes = L ? (L.gold >= L.plasma && L.gold >= L.dark ? 'gold' : L.plasma >= L.dark ? 'plasma' : 'dark') as BObj['lootRes'] : undefined;
      this.bObjs.set(b.uid, { g, rig, b, lastHp: b.hp, dead: false, shakeT: 0, squashT: -9, collapse: -1, lootRes: L && L.gold + L.plasma + L.dark > 0 ? lootRes : undefined });
    }
    this.rebuildWalls();
    this.world.updaters.add(this.upd);
    if (!this.replay) this.autoSelect();
    this.buildHud();
    this.syncUnits(0);
  }
  exit() {
    this.world.updaters.delete(this.upd);
    this.world.setZone(null);
    this.hud?.remove();
    document.getElementById('labels')!.innerHTML = '';
  }
  rebuildWalls() {
    if (this.wallGroup) this.world.root.remove(this.wallGroup);
    this.wallGroup = buildWallMeshes(this.battle.buildings.filter(b => b.wall && !b.dead).map(b => ({ x: b.x, y: b.y, l: b.level })));
    this.world.root.add(this.wallGroup);
  }

  // ------------------------------------------------------------ HUD
  buildHud() {
    const d = this.data;
    const ui = document.getElementById('ui')!;
    const loot = d.totalLoot ?? { gold: 0, plasma: 0, dark: 0 };
    this.els.timer = h('div', { class: 't' }, fmtTime(this.prep));
    this.els.timerL = h('div', { class: 'l' }, this.replay ? 'Replay' : 'Battle starts in');
    this.els.pct = h('div', { class: 'pct' }, '0%');
    this.els.stars = h('div', null, stars(0));
    this.els.lootG = h('span', null, fmt(loot.gold)); this.els.lootP = h('span', null, fmt(loot.plasma)); this.els.lootD = h('span', null, fmt(loot.dark));
    const title = this.replay ? `${d.replayMeta?.attacker ?? ''} vs ${d.replayMeta?.defender ?? d.defender.name}` : d.defender.name;
    this.els.bar = h('div', { class: 'troopbar' });
    this.els.actL = h('div', { class: 'bhud-actions' });
    this.els.actR = h('div', { class: 'bhud-actions-r' });
    this.hud = h('div', { class: 'bhud', style: { position: 'absolute', inset: '0', pointerEvents: 'none' } },
      h('div', { class: 'bhud-top' },
        h('div', { class: 'enemy' }, h('div', { class: 'ename' }, title),
          h('div', { class: 'small muted' }, `Command Core ${d.defender.core}${d.defender.trophies ? ` · 🏆 ${d.defender.trophies}` : ''}${d.kind === 'practice' ? ' · Practice' : d.kind === 'friendly' ? ' · Friendly' : ''}`),
          (d.kind === 'pvp' || d.kind === 'bot') ? h('div', { class: 'eloot' }, h('div', null, resIcon('gold'), this.els.lootG), h('div', null, resIcon('plasma'), this.els.lootP), loot.dark ? h('div', null, resIcon('dark'), this.els.lootD) : null) : null,
          d.stakes && d.stakes.win ? h('div', { class: 'small', style: { marginTop: '4px' } }, `🏆 Win +${d.stakes.win}  ·  Lose −${d.stakes.lose}`) : null),
        h('div', { class: 'btimer' }, this.els.timerL, this.els.timer),
        h('div', { class: 'bscore' }, this.els.stars, this.els.pct)),
      this.els.bar, this.els.actL, this.els.actR);
    [...this.hud.querySelectorAll('.bhud-top > *, .troopbar, .bhud-actions, .bhud-actions-r')].forEach(e => (e as HTMLElement).style.pointerEvents = 'auto');
    ui.appendChild(this.hud);
    this.renderActions();
    this.renderCards();
  }

  renderActions() {
    const L = this.els.actL, R = this.els.actR;
    L.innerHTML = ''; R.innerHTML = '';
    if (this.replay) {
      L.appendChild(btn('Exit replay', () => this.leave(), 'red'));
      R.appendChild(btn(this.paused ? '▶ Play' : '❚❚ Pause', () => { this.paused = !this.paused; this.renderActions(); }, 'grey'));
      R.appendChild(btn(`Speed ${this.speed}x`, () => { this.speed = this.speed === 1 ? 2 : this.speed === 2 ? 4 : 1; this.renderActions(); }, 'blue'));
      return;
    }
    if (this.done) return;
    if (!this.battle.started && this.prep > 0) {
      L.appendChild(btn('Return home', () => this.leave(), 'red'));
      if (this.data.kind === 'pvp' || this.data.kind === 'bot') L.appendChild(btn('Next ▶', () => { this.onNext(); }, ''));
      L.appendChild(btn('Scout ranges', () => this.toggleRanges(), 'grey'));
    } else {
      L.appendChild(btn('End battle', () => this.surrender(), 'red'));
      if (this.battle.tick >= FAST_FORWARD_AFTER * TPS) R.appendChild(btn(this.speed === 4 ? '1x speed' : '4x speed ⏩', () => { this.speed = this.speed === 4 ? 1 : 4; this.renderActions(); }, 'blue'));
    }
  }

  cards(): { k: 'd' | 's' | 'q' | 'h'; id: string; n: number; img: string; label: string }[] {
    const r = this.battle.remaining, a = this.data.setup.army;
    const out: any[] = [];
    for (const id in a.troops) out.push({ k: 'd', id, n: Math.max(0, (r.troops[id] ?? 0) - this.pending('d', id)), img: thumbnail('u', id), label: `Lv ${a.research[id] || 1}` });
    for (const id in a.squads) if (SQUADS[id]) out.push({ k: 'q', id, n: Math.max(0, (r.squads[id] ?? 0) - this.pending('q', id)), img: thumbnail('u', SQUADS[id].unit), label: 'Squad' });
    for (const hh of a.heroes) out.push({ k: 'h', id: hh.id, n: r.heroes.has(hh.id) ? 1 : 0, img: thumbnail('u', hh.id, 1, hh.skin), label: `Lv ${hh.l}` });
    for (const id in a.spells) out.push({ k: 's', id, n: Math.max(0, (r.spells[id] ?? 0) - this.pending('s', id)), img: '', label: SPELLS[id].name });
    return out;
  }
  renderCards() {
    const bar = this.els.bar;
    bar.innerHTML = '';
    if (this.replay) return;
    for (const c of this.cards()) {
      const hero = c.k === 'h' ? this.battle.units.find(u => u.cls === 'hero' && u.type === c.id) : null;
      const canAbility = hero && !hero.dead && !hero.abilityUsed;
      const isSel = this.sel && this.sel.k === c.k && this.sel.id === c.id;
      const cls = `tcard ${c.k === 's' ? 'spell' : c.k === 'h' ? 'hero' : c.k === 'q' ? 'squad' : ''} ${isSel ? 'sel' : ''} ${c.n <= 0 && !canAbility ? 'empty' : ''} ${canAbility ? 'ability' : ''}`;
      const img = c.k === 's' ? h('div', { style: { position: 'absolute', top: '10px', width: '46px', height: '46px', borderRadius: '50%', background: `radial-gradient(circle at 35% 30%, #fff, ${SPELLS[c.id].color} 60%, #222)`, boxShadow: `0 0 14px ${SPELLS[c.id].color}` } }) : h('img', { src: c.img, draggable: 'false' });
      const el = h('div', { class: cls, title: c.k === 's' ? SPELLS[c.id].desc : '' }, img,
        c.k === 'h' ? (canAbility ? h('div', { class: 'n' }, '⚡') : null) : h('div', { class: 'n' }, `x${c.n}`),
        hero && !hero.dead ? h('div', { class: 'hp bar' }, h('div', { style: { width: `${(hero.hp / hero.maxHp) * 100}%` } })) : null,
        h('div', { class: 'lv' }, canAbility ? HEROES[c.id].ability.name : c.label));
      if (this.bumpKey === c.k + c.id) { el.classList.add('bump'); this.bumpKey = ''; }
      el.addEventListener('pointerdown', e => {
        e.stopPropagation();
        audio.unlock();
        if (canAbility) { this.queue({ k: 'a', id: c.id }); audio.play('ability'); this.bumpKey = c.k + c.id; return; }
        if (c.n <= 0) return;
        this.sel = { k: c.k, id: c.id };
        audio.play('click');
        this.bumpKey = c.k + c.id;
        if (c.k === 'h' && HEROES[c.id]?.amphibious) toast(`${HEROES[c.id].name} can wade ashore inside the red zone`, 'good');
        this.world.setZone(c.k === 's' ? null : this.battle.noDeploy);
        this.renderCards();
      });
      bar.appendChild(el);
    }
  }
  autoSelect() {
    const c = this.cards().find(x => x.n > 0 && x.k !== 's') ?? this.cards().find(x => x.n > 0);
    this.sel = c ? { k: c.k, id: c.id } : null;
    this.world.setZone(this.sel && this.sel.k !== 's' ? this.battle.noDeploy : null);
  }

  toggleRanges() {
    if (this.rangeGroup) { this.world.root.remove(this.rangeGroup); this.rangeGroup = null; return; }
    const g = new THREE.Group();
    for (const b of this.battle.buildings) {
      if (!b.def || b.trap || b.dead) continue;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 64; i++) { const a = i / 64 * Math.PI * 2; pts.push(new THREE.Vector3(tw(b.cx) + Math.cos(a) * b.def.range, 0.08, tw(b.cy) + Math.sin(a) * b.def.range)); }
      const col = b.def.targets === 'air' ? 0x7fd8ff : b.def.targets === 'ground' ? 0xffb03f : 0xff6aff;
      g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.7 })));
    }
    this.rangeGroup = g;
    this.world.root.add(g);
  }

  // ------------------------------------------------------------ input
  queue(ev: Omit<InputEv, 't'>) {
    if (this.done || this.replay) return;
    if (!this.battle.started) { this.prep = 0; this.renderActions(); if (this.rangeGroup) this.toggleRanges(); }
    this.battle.input({ ...ev, t: this.battle.tick } as InputEv);
    // step immediately if paused before start so deployment feels instant
    if (!this.battle.started) this.stepOnce();
  }
  deployAt(t: Tile, fromHold = false): boolean {
    if (!this.sel || this.done || this.replay) return false;
    const { k, id } = this.sel;
    const r = this.battle.remaining;
    const left = (k === 'd' ? r.troops[id] : k === 'q' ? r.squads[id] : k === 's' ? r.spells[id] : r.heroes.has(id) ? 1 : 0) - this.pending(k, id);
    if (!(left > 0)) { this.autoSelect(); this.renderCards(); return false; }
    if (k !== 's' && !this.battle.canDeploy(k, id, t.fx, t.fy)) {
      if (performance.now() - this.lastWarn > 1200) { this.lastWarn = performance.now(); toast('You can\'t deploy inside the red zone', 'error'); }
      return fromHold;
    }
    if (k === 's' && (t.fx < 0 || t.fy < 0 || t.fx >= 50 || t.fy >= 50)) return false;
    this.queue({ k, id, x: Math.round(t.fx * 100) / 100, y: Math.round(t.fy * 100) / 100 });
    if (k === 's') audio.play('spell'); else audio.play('deploy');
    const remainAfter = left - 1;
    if (remainAfter <= 0 || k === 'h') this.autoSelect();
    this.renderCards();
    return k === 'd' || k === 'q';
  }
  tap(t: Tile) { audio.unlock(); this.deployAt(t); }
  hold(t: Tile): boolean { if (!this.sel || (this.sel.k !== 'd' && this.sel.k !== 'q')) return false; return this.deployAt(t, true); }

  surrender() {
    if (this.done) return;
    if (!this.battle.deployedAny) { this.leave(); return; }
    this.queue({ k: 'e' });
  }
  private left = false;
  async leave() {
    if (this.left) return;
    this.left = true;
    if (!this.replay && !this.done && this.data.battleId && !this.battle.deployedAny) {
      api.post('/battle/finish', { battleId: this.data.battleId, events: [] }).then(r => store.setState(r.state)).catch(() => {});
    }
    this.done = true;
    this.onExit();
  }

  // ------------------------------------------------------------ loop
  /** Deploys tapped this tick are queued until the next simulation step. */
  pending(k: string, id: string) { let n = 0; for (const e of this.battle.queue) if (e.k === k && e.id === id) n++; return n; }
  stepOnce() {
    const hadQueue = this.battle.queue.length > 0;
    this.battle.step();
    this.handleEvents(this.battle.events.splice(0));
    if (hadQueue && !this.replay) this.renderCards();
  }
  update(dt: number, t: number) {
    const b = this.battle;
    if (!this.battle.started && this.prep > 0 && !this.replay) {
      this.prep -= dt;
      this.els.timer.textContent = fmtTime(this.prep);
      if (this.prep <= 0) { this.prep = 0; this.battle.step(); this.renderActions(); }
    } else if (!b.ended && !this.paused) {
      this.acc += dt * this.speed * (this.slowmo > 0 ? 0.3 : 1);
      this.slowmo = Math.max(0, this.slowmo - dt);
      let n = 0;
      while (this.acc >= TICK && n++ < 50) {
        this.acc -= TICK;
        const ff = b.tick;
        this.stepOnce();
        if (ff < FAST_FORWARD_AFTER * TPS && b.tick >= FAST_FORWARD_AFTER * TPS) this.renderActions();
        if (b.ended) break;
      }
      if (b.started) { this.els.timerL.textContent = this.replay ? 'Replay' : 'Battle ends in'; this.els.timer.textContent = fmtTime(b.timeLeft); }
      if (b.ended && !this.done) this.onEnded();
    }
    const alpha = Math.min(1, this.acc / TICK);
    this.syncUnits(alpha);
    this.renderBuildings(dt, t);
    this.animateUnits(dt, t);
    if (this.wallsDirty) { this.wallsDirty = false; this.rebuildWalls(); }
    // persistent zone effects
    this.zoneFx += dt;
    if (this.zoneFx > 0.05) {
      this.zoneFx = 0;
      for (const z of b.zones) if (z.until > b.tick) {
        if (z.kind === 'firestorm') for (let i = 0; i < 3; i++) this.fx.fireAt(tw(z.x), tw(z.y), z.r);
        else if (Math.random() < 0.5) this.fx.burst(new THREE.Vector3(tw(z.x) + (Math.random() - 0.5) * z.r * 1.4, 0.2, tw(z.y) + (Math.random() - 0.5) * z.r * 1.4), 1, z.kind === 'nanite' ? COL.green : z.kind === 'overclock' ? COL.pink : z.kind === 'overdrive' ? COL.gold : COL.ice, { speed: 0.5, size: 0.3, life: 1, up: 2 });
      }
    }
    this.els.pct.textContent = `${b.pct}%`;
    const st = b.stars;
    if (st !== (this.els.stars as any)._n) {
      const prev = (this.els.stars as any)._n ?? 0;
      (this.els.stars as any)._n = st;
      if (st > prev && !this.replay) this.flyStar(prev, st); else { this.els.stars.innerHTML = ''; this.els.stars.appendChild(stars(st)); }
      if (st > 0) audio.play('star');
    }
    this.updateBond();
    for (let i = this.smokers.length - 1; i >= 0; i--) {
      const sm = this.smokers[i];
      if (this.world.time > sm.until) { this.smokers.splice(i, 1); continue; }
      if (Math.random() < dt * 2.5) this.fx.smoke(new THREE.Vector3(sm.x, 0.3, sm.z), 1, sm.size, Math.random() < 0.6);
    }
    if (this.data.totalLoot) {
      const L = this.data.totalLoot;
      this.els.lootG.textContent = fmt(Math.max(0, L.gold - b.loot.gold)); this.els.lootP.textContent = fmt(Math.max(0, L.plasma - b.loot.plasma)); this.els.lootD.textContent = fmt(Math.max(0, L.dark - b.loot.dark));
    }
    if (Math.floor(t * 4) !== Math.floor((t - dt) * 4)) this.renderHeroBars();
  }
  renderHeroBars() {
    if (this.replay) return;
    const bars = this.els.bar.querySelectorAll('.tcard.hero');
    let need = false;
    for (const hh of this.data.setup.army.heroes) { const u = this.battle.units.find(x => x.cls === 'hero' && x.type === hh.id); if (u) need = true; }
    if (need || bars.length) this.renderCards();
  }

  syncUnits(alpha: number) {
    const seen = new Set<number>();
    for (const u of this.battle.units) {
      if (u.dead) continue;
      seen.add(u.id);
      let o = this.uObjs.get(u.id);
      if (!o) {
        const team: 0 | 1 = u.side === 0 ? 0 : 1;
        const { g, rig } = unitModel(u.type, team, u.skin);
        const scale = u.cls === 'hero' ? 1 : u.cls === 'guardian' && UNITS[u.type] ? (UNITS[u.type].scale + 0.25) : UNITS[u.type] ? UNITS[u.type].scale + 0.25 : PETS[u.type] ? 0.9 : 1;
        const base = Math.min(1.6, scale);
        g.scale.setScalar(base);
        const bar = hpBar(u.cls === 'hero' ? 1.2 : 0.7, u.side === 0 ? (u.cls === 'hero' ? BAR_HERO : BAR_ATK) : BAR_DEF);
        bar.visible = false;
        this.world.root.add(g, bar);
        const flyH = rig.flyH ?? 0;
        // attackers drop in from the sky (robots arrive on a beam); summons and defenders pop out
        const drop = u.side === 0 && (u.cls === 'troop' || u.cls === 'hero') && this.battle.tick > 0 ? (u.cls === 'hero' ? 0.5 : 0.32) : 0;
        o = { g, rig, u, hpBar: bar, dying: 0, flyH, base, born: this.world.time, drop, landed: !drop, fallV: 0, crashed: false };
        this.uObjs.set(u.id, o);
        if (u.cls === 'hero' && drop) { const p = new THREE.Vector3(tw(u.x), 0.2, tw(u.y)); this.fx.lightning(p.clone().setY(16), p, COL.gold, 0.35); this.fx.lightning(p.clone().setY(16).add(new THREE.Vector3(0.3, 0, 0)), p, COL.white, 0.25); }
        if (flyH) g.position.y = flyH;
      }
      const x = u.px + (u.x - u.px) * alpha, y = u.py + (u.y - u.py) * alpha;
      const age = this.world.time - o.born;
      let yOff = 0;
      if (!o.landed) {
        const k = Math.min(1, age / o.drop);
        yOff = (1 - k) * (1 - k) * (u.cls === 'hero' ? 10 : 6);
        if (k >= 1) {
          o.landed = true;
          const p = new THREE.Vector3(tw(x), 0, tw(y));
          this.fx.dust(p, u.cls === 'hero' ? 0.7 : 0.25);
          if (u.cls === 'hero') { this.fx.ring(p.x, p.z, 2.2, COL.gold, 0.5, 0.3); this.world.shake(0.25); this.world.punch(0.03); audio.play('boom', 0.5); }
        }
        o.g.scale.setScalar(o.base);
      } else if (age < 0.35 && !o.drop) {
        // pop in with a squash-and-stretch overshoot
        const k = age / 0.35, e = 1 + Math.sin(k * Math.PI) * 0.25 * (1 - k);
        o.g.scale.set(o.base * Math.min(1, k * 1.6) * (2 - e), o.base * Math.min(1, k * 1.6) * e, o.base * Math.min(1, k * 1.6) * (2 - e));
      } else if (o.landed && age < o.drop + 0.25) {
        // landing squash
        const k = (age - o.drop) / 0.25, sq = Math.sin(Math.max(0, k) * Math.PI) * 0.18;
        o.g.scale.set(o.base * (1 + sq * 0.6), o.base * (1 - sq), o.base * (1 + sq * 0.6));
      } else if (o.g.scale.x !== o.base) o.g.scale.setScalar(o.base);
      o.g.position.set(tw(x), o.flyH + yOff, tw(y));
      const ang = Math.atan2(u.fx, u.fy);
      let da = ang - o.g.rotation.y; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
      o.g.rotation.y += da * 0.25;
      const frac = u.hp / u.maxHp;
      o.hpBar.visible = frac < 0.999 || u.cls === 'hero';
      if (o.hpBar.visible) { setBar(o.hpBar, frac); o.hpBar.position.set(o.g.position.x, o.flyH + o.rig.height * o.g.scale.x + 0.35, o.g.position.z); o.hpBar.quaternion.copy(this.world.camera.quaternion); }
      const cloaked = u.cloak > this.battle.tick;
      o.g.visible = !cloaked || Math.floor(this.world.time * 12) % 3 === 0;
      const inv = u.invuln > this.battle.tick;
      if (inv && !o.ring) { o.ring = P(o.g, G.torus, GLOW.green, [0, 0.1, 0], [1.4, 1.4, 1], [Math.PI / 2, 0, 0], false); }
      if (o.ring) o.ring.visible = inv;
    }
    for (const [id, o] of this.uObjs) {
      if (seen.has(id)) continue;
      if (!o.dying) { o.dying = 0.001; o.hpBar.visible = false; }
    }
  }
  animateUnits(dt: number, t: number) {
    for (const [id, o] of this.uObjs) {
      if (o.dying) { this.animateDeath(id, o, dt); continue; }
      const u = o.u;
      const moving = u.state === 'move' && (Math.abs(u.x - u.px) + Math.abs(u.y - u.py)) > 0.0005;
      const since = (this.battle.tick - u.lastAtk + Math.min(1, this.acc / TICK)) / TPS;
      const attacking = u.state === 'attack' && since < u.rate + 0.6;
      animateRig(o.rig, t + id * 0.37, dt * (this.paused ? 0 : 1), moving, attacking, Math.min(2, this.speed), { since, period: u.rate });
      if (u.frozen > this.battle.tick && Math.random() < 0.1) this.fx.burst(o.g.position.clone().setY(o.flyH + 0.5), 1, COL.ice, { speed: 0.4, size: 0.25, life: 0.6 });
    }
  }
  /** Robots break apart: knees buckle, the head pops off, it topples in sparks and smoke, then sinks away. Flyers spin down and crash. */
  animateDeath(id: number, o: UObj, dt: number) {
    if (this.paused) return;
    o.dying += dt;
    const d = o.dying, g = o.g;
    const small = o.base < 0.95 && o.u.cls !== 'hero';
    const end = small ? 1.3 : 2.4;
    if (o.flyH && !o.crashed) {
      o.fallV += 14 * dt;
      g.position.y = Math.max(0.15, g.position.y - o.fallV * dt);
      g.rotation.z += dt * 5; g.rotation.x = Math.min(0.9, g.rotation.x + dt * 1.5);
      if (Math.random() < dt * 30) this.fx.smoke(g.position.clone(), 1, 0.35);
      if (g.position.y <= 0.16) {
        o.crashed = true; o.dying = Math.max(o.dying, 0.6);
        this.fx.explosion(g.position.x, g.position.z, small ? 0.6 : 1.2, 'fire', 0.3);
        this.fx.debrisBurst(g.position.x, g.position.z, 0.6, small ? 4 : 9);
        audio.play('boom', 0.5);
      }
      return;
    }
    if (o.rig.knees) for (const k of o.rig.knees) k.rotation.x = Math.min(1.3, d * 5);
    if (o.rig.body && !o.flyH) { o.rig.body.userData.y0 ??= o.rig.body.position.y; o.rig.body.position.y = o.rig.body.userData.y0 * (1 - Math.min(0.35, d * 1.5)); }
    const top = Math.min(1, Math.max(0, (d - 0.18) / 0.4));
    g.rotation.x = top * top * 1.45;
    if (o.rig.head && !small && d > 0.22) {
      if (!o.headV) { o.headV = new THREE.Vector3((Math.random() - 0.5) * 2, 4.5, -1.5); this.fx.hitSparks(g.position.clone().setY(1.2), COL.spark, 10); }
      const hd = o.rig.head;
      o.headV.y -= 14 * dt;
      hd.position.addScaledVector(o.headV, dt);
      if (hd.position.y < -0.2) { hd.position.y = -0.2; o.headV.multiplyScalar(0.3); }
      hd.rotation.x += dt * 9; hd.rotation.z += dt * 4;
    }
    if (d < end * 0.6 && Math.random() < dt * (small ? 6 : 14)) this.fx.hitSparks(g.position.clone().setY(0.4 + Math.random() * 0.6), Math.random() < 0.3 ? COL.cyan : COL.spark, 3);
    if (!small && Math.random() < dt * 5) this.fx.smoke(g.position.clone().setY(0.5), 1, 0.3);
    if (d > end * 0.65) { g.position.y -= dt * 0.7; g.scale.multiplyScalar(1 - dt * 0.9); }
    if (d > end) { this.world.root.remove(g, o.hpBar); this.uObjs.delete(id); }
  }

  renderBuildings(dt: number, t: number) {
    const tick = this.battle.tick;
    for (const [, o] of this.bObjs) {
      const b = o.b;
      if (o.dead) {
        if (o.collapse >= 0) {
          // the building sinks and tilts as it collapses into its rubble
          o.collapse += dt;
          const k = Math.min(1, o.collapse / 0.6);
          o.g.position.y = -k * k * o.rig.height * 0.85;
          o.g.rotation.z = k * 0.22 * (b.uid % 2 ? 1 : -1); o.g.rotation.x = k * 0.12;
          o.g.scale.set(1 + k * 0.08, 1 - k * 0.35, 1 + k * 0.08);
          if (Math.random() < dt * 20) this.fx.dust(new THREE.Vector3(tw(b.cx) + (Math.random() - 0.5) * b.size, 0, tw(b.cy) + (Math.random() - 0.5) * b.size), 0.25);
          if (k >= 1) { this.world.root.remove(o.g); o.collapse = -1; }
        }
        continue;
      }
      if (b.dead) { this.destroyVisual(o); continue; }
      animateRig(o.rig, t, dt);
      if (o.rig.turret && b.def) {
        const target = Math.atan2(b.aimX, b.aimY);
        let da = target - o.rig.turret.rotation.y; while (da > Math.PI) da -= Math.PI * 2; while (da < -Math.PI) da += Math.PI * 2;
        if (b.type !== 'thornPylon') o.rig.turret.rotation.y += da * Math.min(1, dt * 10);
        const since = (tick - b.lastShot) / TPS;
        if (o.rig.barrels) for (const br of o.rig.barrels) { br.userData.z0 ??= br.position.z; br.position.z = br.userData.z0 - Math.max(0, 0.18 - since * 1.2); }
      }
      if (b.hp < o.lastHp) {
        o.shakeT = 0.15;
        if (this.world.time - o.squashT > 0.18) o.squashT = this.world.time;
        if (!o.hpBar) { o.hpBar = hpBar(Math.min(2.2, b.size * 0.6), BAR_DEF); this.world.root.add(o.hpBar); }
        // looted buildings spill flecks of their resource as they take hits
        if (o.lootRes && (this.data.kind === 'pvp' || this.data.kind === 'bot') && Math.random() < 0.6) this.fx.burst(new THREE.Vector3(tw(b.cx), o.rig.height * 0.8, tw(b.cy)), 3, LOOT_COL[o.lootRes], { speed: 2.5, size: 0.22, life: 0.7, up: 1.6, grav: 7 });
        if (Math.random() < 0.35) this.fx.debrisBurst(tw(b.cx), tw(b.cy), b.size * 0.4, 1);
      }
      o.lastHp = b.hp;
      if (o.shakeT > 0) { o.shakeT -= dt; o.g.position.x = tw(b.cx) + (Math.random() - 0.5) * 0.08; o.g.position.z = tw(b.cy) + (Math.random() - 0.5) * 0.08; }
      else { o.g.position.x = tw(b.cx); o.g.position.z = tw(b.cy); }
      const sk = (this.world.time - o.squashT) / 0.22;
      if (sk >= 0 && sk < 1) { const q = Math.sin(sk * Math.PI) * 0.06 * (1 - sk); o.g.scale.set(1 + q * 0.6, 1 - q, 1 + q * 0.6); }
      else if (o.g.scale.y !== 1) o.g.scale.setScalar(1);
      // Royal Command: a spinning target marker over the marked defense
      const marked = b.marked > tick;
      if (marked && !o.mark) {
        const mg = new THREE.Group();
        const mat = new THREE.MeshBasicMaterial({ color: 0xc77dff, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending });
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.05, 6, 32), mat); ring.rotation.x = Math.PI / 2; mg.add(ring);
        for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; const tri = new THREE.Mesh(G.cone4, mat); tri.scale.set(0.16, 0.3, 0.16); tri.rotation.x = Math.PI; tri.position.set(Math.cos(a) * 0.55, 0.25, Math.sin(a) * 0.55); mg.add(tri); }
        this.world.root.add(mg); o.mark = mg;
      }
      if (o.mark) {
        o.mark.visible = marked;
        if (marked) { o.mark.position.set(tw(b.cx), o.rig.height + 1.1 + Math.sin(t * 4) * 0.15, tw(b.cy)); o.mark.rotation.y += dt * 2.5; }
      }
      if (o.hpBar) { setBar(o.hpBar, b.hp / b.maxHp); o.hpBar.position.set(tw(b.cx), o.rig.height + 0.5, tw(b.cy)); o.hpBar.quaternion.copy(this.world.camera.quaternion); }
      const frac = b.hp / b.maxHp;
      if (frac < 0.5 && Math.random() < dt * (frac < 0.25 ? 6 : 2)) this.fx.smoke(new THREE.Vector3(tw(b.cx), o.rig.height * 0.7, tw(b.cy)), 1, 0.5);
      if (frac < 0.25 && Math.random() < dt * 8) this.fx.fireAt(tw(b.cx), tw(b.cy), b.size * 0.3);
      const frozen = b.frozen > tick;
      if (frozen && !o.ice) { o.ice = P(o.g, G.ico, PAL.ice, [0, o.rig.height * 0.45, 0], [b.size * 0.95, o.rig.height * 0.95, b.size * 0.95], [0, 0, 0], false); audio.play('freeze'); }
      if (o.ice) o.ice.visible = frozen;
    }
  }
  destroyVisual(o: BObj) {
    o.dead = true;
    const b = o.b;
    if (o.hpBar) this.world.root.remove(o.hpBar);
    if (o.mark) { this.world.root.remove(o.mark); o.mark = undefined; }
    if (b.trap) { this.world.root.remove(o.g); return; }
    o.collapse = 0; o.g.scale.setScalar(1);
    this.lastDestroy = { x: tw(b.cx), z: tw(b.cy) };
    this.smokers.push({ x: tw(b.cx), z: tw(b.cy), until: this.world.time + 4 + b.size, size: b.size * 0.35 });
    if (b.type === 'core') { this.world.punch(0.12); this.slowmo = Math.max(this.slowmo, 0.5); }
    const r = rubble(b.size, b.uid * 7919 + 1);
    r.position.set(tw(b.cx), 0, tw(b.cy));
    this.world.root.add(r);
    const p = new THREE.Vector3(tw(b.cx), 0.5, tw(b.cy));
    this.fx.explosion(p.x, p.z, b.size * 0.7, 'fire', 0.8);
    this.fx.debrisBurst(p.x, p.z, b.size, 6 + b.size * 4);
    this.fx.dust(p, b.size * 0.6);
    this.fx.smoke(p, 8, b.size * 0.5);
    this.world.shake(b.type === 'core' ? 0.9 : 0.2 + b.size * 0.06);
    audio.play(b.type === 'core' ? 'bigboom' : 'boom');
  }

  pos3(u: SU | null, x: number, y: number) { return new THREE.Vector3(tw(x), u ? (this.uObjs.get(u.id)?.flyH ?? 0) + 0.5 : 0.5, tw(y)); }
  handleEvents(evs: RenderEv[]) {
    for (const e of evs) {
      switch (e.e) {
        case 'shot': {
          let from: THREE.Vector3, to: THREE.Vector3;
          const bo = !e.srcU ? this.bObjs.get(e.src) : null;
          if (bo) from = new THREE.Vector3(tw(e.sx), bo.rig.height * 0.75, tw(e.sy));
          else { const uo = this.uObjs.get(e.src); from = new THREE.Vector3(tw(e.sx), (uo?.flyH ?? 0) + (uo ? uo.rig.height * uo.g.scale.x * 0.55 : 0.5), tw(e.sy)); if (e.k === 'airship') from.y = (uo?.flyH ?? 3) - 0.1; }
          if (e.tgtU) { const tu = this.uObjs.get(e.tgt); to = new THREE.Vector3(tw(e.tx), (tu?.flyH ?? 0) + 0.45, tw(e.ty)); }
          else { const tb = this.bObjs.get(e.tgt); to = new THREE.Vector3(tw(e.tx), tb ? Math.min(1.2, tb.rig.height * 0.4) : 0.4, tw(e.ty)); }
          const k = e.k;
          const onHit = DELAYED_BOOM.has(k) ? () => { this.fx.explosion(to.x, to.z, k === 'mortar' ? 1.5 : 2, 'fire', to.y); audio.play('boom', 0.7); }
            : k === 'airship' ? () => { this.fx.explosion(to.x, to.z, 1.2, 'fire', 0.3); audio.play('boom', 0.6); }
              : () => this.fx.hitSparks(to, k === 'zap' || k === 'spark' ? COL.cyan : COL.spark, 4);
          this.fx.shoot(k, from, to, onHit);
          audio.play(SHOT_SOUND[k] ?? 'melee', 0.6);
          break;
        }
        case 'boom':
          if (DELAYED_BOOM.has(e.k)) break;
          this.fx.explosion(tw(e.x), tw(e.y), e.r, e.k);
          if (e.k === 'mine' || e.k === 'crash' || e.k === 'breach') audio.play('boom');
          if (e.k === 'cryo') audio.play('freeze');
          break;
        case 'bdestroy': {
          const b = this.battle.bmap.get(e.uid);
          if (b?.wall) { this.wallsDirty = true; this.fx.debrisBurst(tw(b.cx), tw(b.cy), 1, 5); this.fx.dust(new THREE.Vector3(tw(b.cx), 0, tw(b.cy)), 0.4); audio.play('melee'); }
          break;
        }
        case 'udie': {
          const o = this.uObjs.get(e.id);
          if (o) { const p = o.g.position.clone().setY(o.flyH + 0.4); this.fx.burst(p, 14, COL.spark, { speed: 3, size: 0.2, life: 0.5, grav: 6 }); this.fx.smoke(p, 2, 0.3); this.fx.debrisBurst(p.x, p.z, 0.4, 3); }
          audio.play('die', 0.6);
          break;
        }
        case 'spell': {
          const dur = e.id === 'firestorm' ? 8 : SPELLS[e.id]?.dur ?? 0;
          this.fx.spellFx(e.id, tw(e.x), tw(e.y), e.r, dur);
          audio.play('spell');
          if (e.id === 'cryoPulse') audio.play('freeze');
          break;
        }
        case 'ability': {
          const p = new THREE.Vector3(tw(e.x), 1, tw(e.y));
          const enemy = this.battle.units.find(u => u.id === e.id)?.side === 1;
          this.fx.burst(p, 50, enemy ? COL.red : COL.gold, { speed: 5, size: 0.35, life: 0.8, up: 1 });
          this.fx.ring(p.x, p.z, 3, enemy ? COL.red : COL.gold, 0.6);
          audio.play('ability');
          this.floatText(p.x, 2.5, p.z, HEROES[e.hero]?.ability.name ?? 'Ability!', 'big');
          this.abilityBanner(e.hero, enemy);
          if (!enemy) { this.slowmo = 0.7; this.world.punch(0.1); }
          this.world.shake(0.2);
          break;
        }
        case 'wave': this.fx.wave(new THREE.Vector3(tw(e.sx), 0.3, tw(e.sy)), new THREE.Vector3(tw(e.tx), 0.3, tw(e.ty))); audio.play('boom'); break;
        case 'mark': { const b = this.battle.bmap.get(e.uid); if (b) { this.fx.ring(tw(b.cx), tw(b.cy), b.size, COL.purple, 0.8, 0.3); this.floatText(tw(b.cx), 3, tw(b.cy), 'TARGET MARKED', 'big mark'); audio.play('zap'); } break; }
        case 'bond': {
          const a = this.uObjs.get(e.a), b = this.uObjs.get(e.b);
          const mat = new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending });
          const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), mat);
          line.frustumCulled = false;
          this.world.root.add(line);
          this.bond = { line, a: e.a, b: e.b };
          const p = b?.g.position ?? a?.g.position;
          if (p) this.floatText(p.x, 3, p.z, '👑 ROYAL BOND', 'big');
          audio.play('star');
          break;
        }
        case 'heal': { const o = this.uObjs.get(e.id); if (o) this.fx.burst(o.g.position.clone().setY(o.flyH + 0.8), 4, COL.green, { speed: 1, size: 0.25, life: 0.6, up: 2 }); break; }
        case 'lance': this.fx.lance(new THREE.Vector3(tw(e.sx), 1, tw(e.sy)), new THREE.Vector3(tw(e.tx), 1, tw(e.ty)), COL.gold); audio.play('zap'); break;
        case 'coretroops': this.fx.ring(tw(e.x), tw(e.y), 4, COL.red, 0.8); if (!this.replay) toast('The Command Core deployed its Defense Troops!'); break;
        case 'deploy': break;
        case 'loot': {
          const parts: string[] = [];
          if (e.loot.gold) parts.push(`+${fmt(e.loot.gold)}`);
          if (e.loot.plasma) parts.push(`+${fmt(e.loot.plasma)}`);
          if (parts.length && (this.data.kind === 'pvp' || this.data.kind === 'bot')) {
            this.floatText(tw(e.x), 3, tw(e.y), parts.join('  '), 'loot'); audio.play('coin');
            const sp = this.world.project(tw(e.x), 2, tw(e.y));
            if (sp.vis) for (const r of ['gold', 'plasma', 'dark'] as const) if (e.loot[r] > 0) {
              const tgt = r === 'gold' ? this.els.lootG : r === 'plasma' ? this.els.lootP : this.els.lootD;
              flyIcons(sp, tgt?.parentElement, () => resIcon(r), Math.min(8, 3 + Math.floor(Math.log10(e.loot[r] + 1))));
            }
          }
          break;
        }
      }
    }
  }
  /** A banner that sweeps across the top of the screen when a robot uses its ability. */
  abilityBanner(hero: string, enemy: boolean) {
    const d = HEROES[hero]; if (!d) return;
    const el = h('div', { class: `ability-banner${enemy ? ' enemy' : ''}`, style: { '--c': enemy ? '#ff5a4a' : d.color } as any },
      h('div', { class: 'who' }, `${enemy ? 'Enemy ' : ''}${d.name}`), h('div', { class: 'what' }, d.ability.name));
    document.getElementById('ui')!.appendChild(el);
    setTimeout(() => el.remove(), 1700);
  }
  /** A new star flies from the last destroyed building into the star bar. */
  flyStar(prev: number, now: number) {
    const sp = this.world.project(this.lastDestroy.x, 2, this.lastDestroy.z);
    const from = sp.vis ? sp : { x: innerWidth / 2, y: innerHeight / 2 };
    const holder = this.els.stars;
    const shown = () => { holder.innerHTML = ''; holder.appendChild(stars(now)); bump(holder); if (now >= 3) confetti(70); };
    holder.innerHTML = ''; holder.appendChild(stars(prev));
    const slot = holder.querySelectorAll('.stars i')[now - 1] ?? holder;
    flyIcons(from, slot, () => h('i', { class: 'fly-star' }, '★'), 1, shown);
    this.floatText(this.lastDestroy.x, 3.5, this.lastDestroy.z, `★ ${now === 1 ? 'First star!' : now === 2 ? 'Second star!' : 'THREE STARS!'}`, 'big star');
  }
  /** Keeps the golden Royal Bond beam stretched between the king and queen. */
  updateBond() {
    if (!this.bond) return;
    const a = this.uObjs.get(this.bond.a), b = this.uObjs.get(this.bond.b);
    if (!a || !b || a.dying || b.dying) { this.world.root.remove(this.bond.line); this.bond = null; return; }
    const pa = a.g.position.clone().setY(a.g.position.y + a.rig.height * a.g.scale.y * 0.7), pb = b.g.position.clone().setY(b.g.position.y + b.rig.height * b.g.scale.y * 0.7);
    const pos = this.bond.line.geometry.getAttribute('position') as THREE.BufferAttribute;
    pos.setXYZ(0, pa.x, pa.y, pa.z); pos.setXYZ(1, pb.x, pb.y, pb.z); pos.needsUpdate = true;
    (this.bond.line.material as THREE.LineBasicMaterial).opacity = 0.5 + Math.sin(this.world.time * 6) * 0.3;
    if (Math.random() < 0.3) this.fx.add.emit(pa.clone().lerp(pb, Math.random()), new THREE.Vector3(0, 0.3, 0), COL.gold, 0.25, 0.4);
  }
  floatText(x: number, y: number, z: number, text: string, cls: string) {
    const p = this.world.project(x, y, z);
    if (!p.vis) return;
    const l = h('div', { class: `lbl ${cls}`, style: { left: `${p.x}px`, top: `${p.y}px`, color: cls === 'loot' ? '#ffe27a' : '' } }, text);
    document.getElementById('labels')!.appendChild(l);
    setTimeout(() => l.remove(), 1700);
  }

  // ------------------------------------------------------------ end of battle
  async onEnded() {
    this.done = true;
    this.world.setZone(null);
    this.renderActions();
    this.els.bar.innerHTML = '';
    const local = this.battle.result();
    if (this.replay) {
      setTimeout(() => {
        const m = modal('Replay finished', [h('div', { class: 'result' }, stars(local.stars), h('div', { class: 'big' }, `${local.pct}%`)), h('div', { class: 'row end' }, btn('Watch again', () => { m.close(); this.onReplay(this.data); }, 'blue'), btn('Close', () => { m.close(); this.leave(); }, 'green'))]);
      }, 800);
      return;
    }
    let res: { result: BattleResult; loot: Loot; trophies: number; extra: Record<string, number>; recordId: string | null; state: any } | null = null;
    try {
      res = await api.post('/battle/finish', { battleId: this.data.battleId, events: this.battle.log });
      store.setState(res!.state);
    } catch (e: any) { toast(e.message, 'error'); }
    const r = res?.result ?? local;
    setTimeout(() => this.showResult(r, res), 900);
  }
  showResult(r: BattleResult, res: any) {
    const win = r.stars > 0;
    audio.play(win ? 'win' : 'lose');
    if (win) setTimeout(() => confetti(r.stars >= 3 ? 140 : 70), 300);
    const counters: [HTMLElement, number][] = [];
    const num = (v: number) => { const el = h('span', null, '0'); counters.push([el, v]); return el; };
    const d = this.data;
    const replayData: BattleStart = { kind: 'replay', setup: d.setup, defender: d.defender, events: this.battle.log, replayMeta: { attacker: store.state.name, defender: d.defender.name, stars: r.stars, pct: r.pct, id: res?.recordId } };
    const extra = res?.extra ?? {};
    const body = h('div', { class: 'result' },
      h('div', { class: 'big', style: { color: win ? '#ffe27a' : '#ff8a7a' } }, win ? 'VICTORY!' : 'DEFEAT'),
      stars(r.stars),
      h('div', { class: 'big' }, `${r.pct}%`),
      (d.kind === 'pvp' || d.kind === 'bot') ? h('div', { class: 'loot' },
        h('span', null, resIcon('gold', true), num(res?.loot.gold ?? r.loot.gold)), h('span', null, resIcon('plasma', true), num(res?.loot.plasma ?? r.loot.plasma)),
        (res?.loot.dark ?? r.loot.dark) ? h('span', null, resIcon('dark', true), num(res?.loot.dark ?? r.loot.dark)) : null,
        h('span', null, `🏆 ${(res?.trophies ?? 0) >= 0 ? '+' : ''}${res?.trophies ?? 0}`)) : h('p', null, d.kind === 'practice' ? 'Practice battle: no loot or trophies at stake.' : 'Friendly battle: no loot or trophies at stake.'),
      (extra.frost || extra.credits) ? h('div', { class: 'loot', style: { fontSize: '15px' } }, extra.frost ? h('span', null, resIcon('frost'), `+${extra.frost} Frost Tokens`) : null, extra.credits ? h('span', null, resIcon('credits'), `+${fmt(extra.credits)} Citadel Credits`) : null, extra.treasury ? h('span', { class: 'muted' }, `(+${fmt(extra.treasury)} to alliance treasury)`) : null) : null,
      h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '12px' } },
        btn('Watch replay', () => { this.replayStarted = true; m.close(); this.onReplay(replayData); }, 'blue'),
        res?.recordId ? btn('Share replay', () => { api.post('/chat', { channel: 'global', kind: 'replay', payload: { battleId: res.recordId } }).then(() => toast('Replay shared in Global chat', 'good')).catch(e => toast(e.message, 'error')); }, 'purple') : null,
        btn('Return home', () => { m.close(); this.leave(); }, 'green')));
    const m = modal(d.defender.name, body, { onClose: () => { if (!this.replayStarted) this.leave(); }, cls: win ? 'victory' : 'defeat' });
    setTimeout(() => counters.forEach(([el, v], i) => setTimeout(() => countUp(el, 0, v, 1100), i * 150)), 700);
  }
  replayStarted = false;
}
