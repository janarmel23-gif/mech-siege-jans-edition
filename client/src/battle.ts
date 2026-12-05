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
import { h, btn, fmt, toast, stars, resIcon, modal, fmtTime } from './ui/dom.ts';
import { api, store } from './net.ts';

export interface BattleStart {
  battleId?: string; kind: 'pvp' | 'bot' | 'practice' | 'friendly' | 'replay'; setup: BattleSetup;
  defender: { name: string; trophies: number; core: number }; stakes?: { win: number; lose: number }; totalLoot?: Loot;
  events?: InputEv[]; replayMeta?: { attacker: string; defender: string; stars: number; pct: number; id?: string };
}
interface BObj { g: THREE.Group; rig: Rig; b: SB; lastHp: number; hpBar?: THREE.Group; ice?: THREE.Mesh; dead: boolean; shakeT: number }
interface UObj { g: THREE.Group; rig: Rig; u: SU; hpBar: THREE.Group; ring?: THREE.Mesh; dying: number; flyH: number }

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

const SHOT_SOUND: Record<string, string> = { cannon: 'cannon', bullet: 'shot', mortar: 'cannon', flak: 'rocket', zap: 'zap', spark: 'zap', rocket: 'rocket', scatter: 'cannon', thorn: 'shot', gunner: 'shot', voltRanger: 'shot', arcMage: 'zap', teslaColossus: 'zap', hoverWraith: 'shot', lancerPrime: 'shot', aegisCore: 'shot', sniperDrone: 'shot', wraithling: 'shot', sparkDrone: 'zap', infernoDrake: 'rocket', airship: 'boom' };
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
      this.bObjs.set(b.uid, { g, rig, b, lastHp: b.hp, dead: false, shakeT: 0 });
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
      el.addEventListener('pointerdown', e => {
        e.stopPropagation();
        audio.unlock();
        if (canAbility) { this.queue({ k: 'a', id: c.id }); audio.play('ability'); return; }
        if (c.n <= 0) return;
        this.sel = { k: c.k, id: c.id };
        audio.play('click');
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
    if (k !== 's' && !this.battle.canDeployAt(t.fx, t.fy)) {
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
      this.acc += dt * this.speed;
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
    if (st !== (this.els.stars as any)._n) { (this.els.stars as any)._n = st; this.els.stars.innerHTML = ''; this.els.stars.appendChild(stars(st)); if (st > 0) audio.play('star'); }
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
        g.scale.setScalar(Math.min(1.6, scale));
        const bar = hpBar(u.cls === 'hero' ? 1.2 : 0.7, u.side === 0 ? (u.cls === 'hero' ? BAR_HERO : BAR_ATK) : BAR_DEF);
        bar.visible = false;
        this.world.root.add(g, bar);
        const flyH = rig.flyH ?? 0;
        o = { g, rig, u, hpBar: bar, dying: 0, flyH };
        this.uObjs.set(u.id, o);
        if (u.side === 0 && u.cls !== 'pet') { this.fx.dust(new THREE.Vector3(tw(u.x), 0, tw(u.y)), 0.2); }
        if (flyH) g.position.y = flyH;
      }
      const x = u.px + (u.x - u.px) * alpha, y = u.py + (u.y - u.py) * alpha;
      o.g.position.set(tw(x), o.flyH, tw(y));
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
      if (o.dying) {
        o.dying += dt;
        o.g.rotation.x = Math.min(1.4, o.dying * 4);
        o.g.position.y = Math.max(0, o.g.position.y - dt * (o.flyH ? 8 : 0.5));
        o.g.scale.multiplyScalar(1 - dt * 1.2);
        if (o.dying > 0.7) { this.world.root.remove(o.g, o.hpBar); this.uObjs.delete(id); }
        continue;
      }
      const u = o.u;
      const moving = u.state === 'move' && (Math.abs(u.x - u.px) + Math.abs(u.y - u.py)) > 0.0005;
      const attacking = this.battle.tick - u.lastAtk < 6;
      animateRig(o.rig, t + id * 0.37, dt * (this.paused ? 0 : 1), moving, attacking, Math.min(2, this.speed));
      if (u.frozen > this.battle.tick && Math.random() < 0.1) this.fx.burst(o.g.position.clone().setY(o.flyH + 0.5), 1, COL.ice, { speed: 0.4, size: 0.25, life: 0.6 });
    }
  }
  renderBuildings(dt: number, t: number) {
    const tick = this.battle.tick;
    for (const [, o] of this.bObjs) {
      const b = o.b;
      if (o.dead) continue;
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
        if (!o.hpBar) { o.hpBar = hpBar(Math.min(2.2, b.size * 0.6), BAR_DEF); this.world.root.add(o.hpBar); }
      }
      o.lastHp = b.hp;
      if (o.shakeT > 0) { o.shakeT -= dt; o.g.position.x = tw(b.cx) + (Math.random() - 0.5) * 0.08; o.g.position.z = tw(b.cy) + (Math.random() - 0.5) * 0.08; }
      else { o.g.position.x = tw(b.cx); o.g.position.z = tw(b.cy); }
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
    this.world.root.remove(o.g);
    if (o.hpBar) this.world.root.remove(o.hpBar);
    if (b.trap) return;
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
          this.fx.burst(p, 50, COL.gold, { speed: 5, size: 0.35, life: 0.8, up: 1 });
          this.fx.ring(p.x, p.z, 3, COL.gold, 0.6);
          audio.play('ability');
          this.floatText(p.x, 2.5, p.z, HEROES[e.hero]?.ability.name ?? 'Ability!', 'big');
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
          if (parts.length && (this.data.kind === 'pvp' || this.data.kind === 'bot')) { this.floatText(tw(e.x), 3, tw(e.y), parts.join('  '), 'loot'); audio.play('coin'); }
          break;
        }
      }
    }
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
    const d = this.data;
    const replayData: BattleStart = { kind: 'replay', setup: d.setup, defender: d.defender, events: this.battle.log, replayMeta: { attacker: store.state.name, defender: d.defender.name, stars: r.stars, pct: r.pct, id: res?.recordId } };
    const extra = res?.extra ?? {};
    const body = h('div', { class: 'result' },
      h('div', { class: 'big', style: { color: win ? '#ffe27a' : '#ff8a7a' } }, win ? 'VICTORY!' : 'DEFEAT'),
      stars(r.stars),
      h('div', { class: 'big' }, `${r.pct}%`),
      (d.kind === 'pvp' || d.kind === 'bot') ? h('div', { class: 'loot' },
        h('span', null, resIcon('gold', true), fmt(res?.loot.gold ?? r.loot.gold)), h('span', null, resIcon('plasma', true), fmt(res?.loot.plasma ?? r.loot.plasma)),
        (res?.loot.dark ?? r.loot.dark) ? h('span', null, resIcon('dark', true), fmt(res?.loot.dark ?? r.loot.dark)) : null,
        h('span', null, `🏆 ${(res?.trophies ?? 0) >= 0 ? '+' : ''}${res?.trophies ?? 0}`)) : h('p', null, d.kind === 'practice' ? 'Practice battle: no loot or trophies at stake.' : 'Friendly battle: no loot or trophies at stake.'),
      (extra.frost || extra.credits) ? h('div', { class: 'loot', style: { fontSize: '15px' } }, extra.frost ? h('span', null, resIcon('frost'), `+${extra.frost} Frost Tokens`) : null, extra.credits ? h('span', null, resIcon('credits'), `+${fmt(extra.credits)} Citadel Credits`) : null, extra.treasury ? h('span', { class: 'muted' }, `(+${fmt(extra.treasury)} to alliance treasury)`) : null) : null,
      h('div', { class: 'row', style: { justifyContent: 'center', marginTop: '12px' } },
        btn('Watch replay', () => { this.replayStarted = true; m.close(); this.onReplay(replayData); }, 'blue'),
        res?.recordId ? btn('Share replay', () => { api.post('/chat', { channel: 'global', kind: 'replay', payload: { battleId: res.recordId } }).then(() => toast('Replay shared in Global chat', 'good')).catch(e => toast(e.message, 'error')); }, 'purple') : null,
        btn('Return home', () => { m.close(); this.leave(); }, 'green')));
    const m = modal(d.defender.name, body, { onClose: () => { if (!this.replayStarted) this.leave(); } });
  }
  replayStarted = false;
}
