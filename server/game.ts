// ============================================================================
// Game service: accounts, sessions, village actions, matchmaking, battle
// verification, battle log, friends, alliances and chat.
// ============================================================================
import crypto from 'node:crypto';
import type { Store, Row } from './store.ts';
import {
  newPlayer, tickState, applyAction, villageSnap, armySnap, lootSnap, applyRaidLoss, coreLevel, xpLevel,
  trainCost, gain, cap, bLevel, combinedHeroLevels,
} from '../shared/economy.ts';
import type { PlayerState, Action } from '../shared/economy.ts';
import { Battle } from '../shared/sim.ts';
import type { BattleSetup, InputEv, Loot } from '../shared/sim.ts';
import { botVillage } from '../shared/botgen.ts';
import { LEAGUES, leagueOf, APEX_INACTIVE_DAYS, DAY, SPELLS, SQUADS, UNITS, HEROES, isDecember, CHALLENGE_TTL, BATTLE_TICKS } from '../shared/data.ts';

export class HttpError extends Error { status: number; constructor(status: number, msg: string) { super(msg); this.status = status; } }
const bad = (m: string) => new HttpError(400, m);

interface Pending {
  id: string; attacker: string; defender: string | null; kind: 'pvp' | 'bot' | 'practice' | 'friendly';
  setup: BattleSetup; created: number; defName: string; defTrophies: number; channel?: string; challengeFrom?: string;
}
export interface ChatMsg { id: string; time: number; channel: string; from: string; fromName: string; text: string; kind: string; payload?: any }

const scryptAsync = (pw: string, salt: string) => new Promise<Buffer>((res, rej) => crypto.scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => e ? rej(e) : res(k)));
const BAD_WORDS = ['fuck', 'shit', 'bitch', 'cunt', 'nigger', 'faggot', 'retard', 'whore', 'slut', 'dick', 'pussy', 'asshole'];
function cleanText(t: string) {
  let s = String(t ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 240);
  for (const w of BAD_WORDS) s = s.replace(new RegExp(w, 'gi'), m => '*'.repeat(m.length));
  return s;
}
const newId = () => crypto.randomBytes(9).toString('base64url');

// ---- sessions: only a SHA-256 fingerprint of each token is kept, in memory and in the database
export const tokenHash = (t: string) => 'h:' + crypto.createHash('sha256').update(t).digest('hex');
interface Sess { h: string; at: number }
const DAY_MS = 86_400_000;
const SESSION_MS = 30 * DAY_MS; // sign-ins last 30 days

// ---- password rules for new passwords (old accounts can still log in with what they have)
const COMMON_PASSWORDS = new Set(['password', 'password1', 'password123', '12345678', '123456789', '1234567890', '87654321', '11111111', '00000000',
  'qwertyui', 'qwerty123', 'qwertyuiop', 'abcdefgh', 'abcd1234', 'iloveyou', 'asdfghjk', 'letmein1', 'welcome1', 'mechsiege', 'mech siege']);
export function checkPassword(pw: string, username: string) {
  if (pw.length < 8 || pw.length > 100) throw bad('Password must be 8-100 characters');
  const low = pw.toLowerCase();
  if (low === username.toLowerCase()) throw bad("Your password can't be your username");
  if (COMMON_PASSWORDS.has(low) || new Set(pw).size <= 2) throw bad('That password is too easy to guess. Try a longer or less common one.');
}
const ALLIANCE_FEE = 2500; // fits in a Command Core 2 gold vault

export class Game {
  store: Store;
  states = new Map<string, PlayerState>();
  sessions = new Map<string, { id: string; at: number }>();
  /** Tokens signed out because the account signed in elsewhere (kept a week to explain why). */
  revoked = new Map<string, number>();
  accountFails = new Map<string, { n: number; until: number }>();
  signupRate = new Map<string, number[]>();
  /** Called when a new sign-in signs out the account's other device (keep = the new session). */
  onSignedOut: (userId: string, keep: string) => void = () => {};
  nameIdx = new Map<string, string>();
  pending = new Map<string, Pending>();
  online = new Map<string, number>();
  chatHist = new Map<string, ChatMsg[]>();
  loginFails = new Map<string, { n: number; until: number }>();
  chatRate = new Map<string, number[]>();
  onChat: (m: ChatMsg) => void = () => {};
  onUserEvent: (userId: string, ev: string, data: any) => void = () => {};
  rich = process.env.DEV_RICH === '1';
  /** Test accounts (TESTER_USERS=name1,name2) get their resources refilled on every request. */
  testers = new Set((process.env.TESTER_USERS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean));

  constructor(store: Store) { this.store = store; }

  /** Fill a tester's storages to the brim and keep the other currencies topped up. */
  private refillTester(id: string, s: PlayerState) {
    if (!this.testers.size) return;
    const name = String(this.store.players.get(id)?.username ?? s.name ?? '').toLowerCase();
    if (!this.testers.has(name)) return;
    for (const r of ['gold', 'plasma', 'dark'] as const) s.res[r] = Math.max(s.res[r], cap(s, r));
    const floor = { gems: 9_999_999, alloy: 999_999, flux: 99_999, starshard: 99_999, credits: 99_999, frost: 99_999 } as const;
    for (const k of Object.keys(floor) as (keyof typeof floor)[]) s.res[k] = Math.max(s.res[k] ?? 0, floor[k]);
  }

  async init() {
    await this.store.init();
    const now = Date.now();
    for (const a of this.store.accounts.all()) {
      this.nameIdx.set(String(a.username).toLowerCase(), a.id);
      // Sessions saved before tokens were hashed are hashed now, so the database never holds a usable token.
      const raw: any[] = Array.isArray(a.tokens) ? a.tokens : [];
      const list: Sess[] = raw.map(t => typeof t === 'string' ? { h: tokenHash(t), at: Number(a.created) || now } : t).filter(t => t && typeof t.h === 'string');
      const keep = list.filter(t => now - t.at < SESSION_MS).slice(-1); // one device per account
      for (const t of keep) this.sessions.set(t.h, { id: a.id, at: t.at });
      if (raw.some(t => typeof t === 'string') || keep.length !== raw.length) { a.tokens = keep; this.store.accounts.set(a); }
    }
    for (const p of this.store.players.all()) if (p.state) this.states.set(p.id, p.state);
    const msgs = this.store.chat.all().sort((a, b) => a.time - b.time);
    for (const m of msgs) this.pushHist(m as any);
    setInterval(() => this.cleanup(), 60000).unref();
  }
  cleanup() {
    const now = Date.now();
    for (const [k, p] of this.pending) if (now - p.created > 15 * 60000) this.pending.delete(k);
    for (const [h, at] of this.revoked) if (now - at > 7 * DAY_MS) this.revoked.delete(h);
    for (const m of [this.loginFails, this.accountFails]) for (const [k, f] of m) if (f.until < now) m.delete(k);
    for (const [k, list] of this.signupRate) { const live = list.filter(t => now - t < 3600e3); if (live.length) this.signupRate.set(k, live); else this.signupRate.delete(k); }
  }

  // ---------------------------------------------------------------- accounts
  async signup(username: string, password: string, ip = '') {
    username = String(username ?? '').trim();
    if (!/^[A-Za-z0-9_ ]{3,16}$/.test(username)) throw bad('Username must be 3-16 letters, numbers, spaces or _');
    checkPassword(String(password ?? ''), username);
    if (this.nameIdx.has(username.toLowerCase())) throw bad('That username is taken');
    if (ip) {
      const now = Date.now(), list = (this.signupRate.get(ip) ?? []).filter(t => now - t < 3600e3);
      if (list.length >= 5) throw new HttpError(429, 'Too many new accounts from your network. Try again later.');
      list.push(now); this.signupRate.set(ip, list);
    }
    const id = newId();
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = (await scryptAsync(password, salt)).toString('hex');
    const now = Date.now();
    const acc: Row = { id, username, hash, salt, tokens: [], created: now, email: '', emailOk: 0 };
    this.nameIdx.set(username.toLowerCase(), id);
    const st = newPlayer(username, now, this.rich);
    this.states.set(id, st);
    this.store.players.set({ id, username, core: 1, trophies: 0, xpLevel: 1, alliance: '', lastActive: now, friends: [], reqs: [], state: st });
    const token = this.issueSession(acc);
    return { token, ...this.me(id) };
  }

  async login(username: string, password: string, ip: string) {
    const name = String(username ?? '').trim().toLowerCase();
    const key = `${ip}|${name}`;
    const now = Date.now();
    const f = this.loginFails.get(key), af = this.accountFails.get(name);
    if ((f && f.n >= 5 && f.until > now) || (af && af.n >= 20 && af.until > now)) throw new HttpError(429, 'Too many attempts. Try again in a few minutes.');
    const id = this.nameIdx.get(name);
    const acc = id ? this.store.accounts.get(id) : undefined;
    const ok = acc ? await this.passwordMatches(acc, String(password ?? '')) : (await scryptAsync('x', 'timing-pad'), false);
    if (!ok || !acc) {
      const cur = f && f.until > now ? f : { n: 0, until: 0 };
      this.loginFails.set(key, { n: cur.n + 1, until: now + 10 * 60000 });
      const acur = af && af.until > now ? af : { n: 0, until: 0 };
      this.accountFails.set(name, { n: acur.n + 1, until: now + 15 * 60000 });
      throw new HttpError(401, 'Wrong username or password');
    }
    this.loginFails.delete(key);
    this.accountFails.delete(name);
    const token = this.issueSession(acc);
    this.loginBookkeeping(acc.id);
    return { token, ...this.me(acc.id) };
  }

  async passwordMatches(acc: Row, password: string) {
    const h = await scryptAsync(password, acc.salt);
    const stored = Buffer.from(acc.hash, 'hex');
    return stored.length === h.length && crypto.timingSafeEqual(stored, h);
  }
  /** Set a new password (already checked by the caller). */
  async setPassword(acc: Row, password: string) {
    checkPassword(password, String(acc.username));
    acc.salt = crypto.randomBytes(16).toString('hex');
    acc.hash = (await scryptAsync(password, acc.salt)).toString('hex');
    this.store.accounts.set(acc);
  }
  async changePassword(id: string, current: string, next: string) {
    const acc = this.store.accounts.get(id);
    if (!acc) throw new HttpError(401, 'Please log in again');
    if (!(await this.passwordMatches(acc, String(current ?? '')))) throw bad('Your current password is wrong');
    if (String(next ?? '') === String(current ?? '')) throw bad('Pick a password you have not used here');
    await this.setPassword(acc, String(next ?? ''));
    return { ok: true };
  }

  /** Start the account's only session: any other device is signed out. Returns the token (never stored). */
  issueSession(acc: Row) {
    const token = crypto.randomBytes(32).toString('hex');
    const h = tokenHash(token), at = Date.now();
    const old: Sess[] = Array.isArray(acc.tokens) ? acc.tokens.filter((t: any) => t && typeof t.h === 'string') : [];
    for (const t of old) { this.sessions.delete(t.h); this.revoked.set(t.h, at); }
    acc.tokens = [{ h, at }];
    this.store.accounts.set(acc);
    this.sessions.set(h, { id: acc.id, at });
    if (old.length) this.onSignedOut(acc.id, h);
    return token;
  }

  logout(token: string) {
    const h = tokenHash(String(token ?? ''));
    const s = this.sessions.get(h);
    if (!s) return;
    this.sessions.delete(h);
    const acc = this.store.accounts.get(s.id);
    if (acc) { acc.tokens = (acc.tokens ?? []).filter((t: any) => t?.h !== h); this.store.accounts.set(acc); }
  }

  auth(token: string | undefined): string {
    const h = token ? tokenHash(String(token)) : '';
    const s = h ? this.sessions.get(h) : undefined;
    if (s && Date.now() - s.at > SESSION_MS) { this.sessions.delete(h); throw new HttpError(401, 'Your session expired. Please log in again.'); }
    if (!s || !this.states.has(s.id)) {
      if (h && this.revoked.has(h)) throw new HttpError(401, 'Your account was signed in on another device. Log in again to play here.');
      throw new HttpError(401, 'Please log in again');
    }
    return s.id;
  }

  /** Legend-style inactivity: Apex players inactive for 4 weeks drop one tier. */
  loginBookkeeping(id: string) {
    const p = this.store.players.get(id)!;
    const s = this.states.get(id)!;
    const now = Date.now();
    if (p.lastActive && now - p.lastActive > APEX_INACTIVE_DAYS * DAY) {
      const li = LEAGUES.findIndex(l => l.name === leagueOf(s.trophies).name);
      if (li >= 8) s.trophies = LEAGUES[li - 1].min + Math.min(200, s.trophies - LEAGUES[li].min);
    }
    this.save(id);
  }

  state(id: string) {
    const s = this.states.get(id)!;
    tickState(s, Date.now());
    this.refillTester(id, s);
    return s;
  }
  save(id: string) {
    const s = this.states.get(id)!;
    const p = this.store.players.get(id)!;
    p.state = s; p.core = coreLevel(s); p.trophies = s.trophies; p.xpLevel = xpLevel(s); p.alliance = s.alliance ?? ''; p.lastActive = Date.now();
    this.store.players.set(p);
  }
  /** Add bought gems to a player (called once per confirmed payment). */
  grantGems(id: string, gems: number) {
    if (!this.states.has(id)) return false;
    const s = this.state(id);
    s.res.gems += gems;
    s.stats.gemsBought = (s.stats.gemsBought || 0) + gems;
    this.save(id);
    return true;
  }
  me(id: string) {
    const s = this.state(id);
    const acc = this.store.accounts.get(id);
    return { userId: id, state: s, serverNow: Date.now(), alliance: s.alliance ? this.allianceInfo(s.alliance) : null,
      account: { email: String(acc?.email ?? ''), emailOk: !!acc?.emailOk } };
  }

  action(id: string, a: Action) {
    const s = this.state(id);
    let msg: string | void;
    try { msg = applyAction(s, a, Date.now()); }
    catch (e: any) { throw bad(e.message); }
    this.refillTester(id, s);
    this.save(id);
    return { state: s, msg, serverNow: Date.now() };
  }

  // ---------------------------------------------------------------- battles
  isOnline(id: string) { return (this.online.get(id) ?? 0) > 0; }

  findMatch(id: string) {
    const s = this.state(id);
    const core = coreLevel(s);
    const fee = Math.round(50 * core * core);
    if (s.res.gold < fee) throw bad(`Searching costs ${fee} gold`);
    s.res.gold -= fee;
    const now = Date.now();
    const cands = this.store.players.all().filter(p => {
      if (p.id === id) return false;
      const ds = this.states.get(p.id);
      if (!ds || ds.shieldUntil > now || this.isOnline(p.id)) return false;
      if (s.alliance && ds.alliance === s.alliance) return false;
      if (Math.abs(coreLevel(ds) - core) > 2) return false;
      return Math.abs(ds.trophies - s.trophies) <= 600;
    });
    let p: Pending;
    const seed = crypto.randomInt(1, 2 ** 31 - 1);
    if (cands.length && Math.random() < 0.85) {
      const pick = cands[crypto.randomInt(0, cands.length)];
      const ds = this.state(pick.id);
      p = {
        id: newId(), attacker: id, defender: pick.id, kind: 'pvp', created: now, defName: ds.name, defTrophies: ds.trophies,
        setup: { seed, village: villageSnap(ds), army: armySnap(s), loot: lootSnap(ds, now) },
      };
    } else {
      const bc = Math.max(1, Math.min(19, core + crypto.randomInt(-1, 2)));
      const bt = Math.max(0, s.trophies + crypto.randomInt(-150, 151));
      const bot = botVillage(bc, seed, bt);
      p = { id: newId(), attacker: id, defender: null, kind: 'bot', created: now, defName: bot.name, defTrophies: bt, setup: { seed, village: bot.snap, army: armySnap(s), loot: bot.loot } };
    }
    this.pending.set(p.id, p);
    this.save(id);
    return this.pendingView(p, s);
  }

  practice(id: string, mode: 'bot' | 'self', core?: number) {
    const s = this.state(id);
    const seed = crypto.randomInt(1, 2 ** 31 - 1);
    let village;
    let name;
    if (mode === 'self') { village = villageSnap(s); name = `${s.name} (your base)`; }
    else { const b = botVillage(core || coreLevel(s), seed); village = b.snap; name = `${b.name} (practice)`; }
    const p: Pending = { id: newId(), attacker: id, defender: null, kind: 'practice', created: Date.now(), defName: name, defTrophies: 0, setup: { seed, village, army: armySnap(s), loot: {} } };
    this.pending.set(p.id, p);
    return this.pendingView(p, s);
  }

  friendly(id: string, opts: { username?: string; challengeId?: string }) {
    const s = this.state(id);
    const seed = crypto.randomInt(1, 2 ** 31 - 1);
    let village, name, defender: string | null = null, channel: string | undefined, challengeFrom: string | undefined;
    if (opts.challengeId) {
      const m = [...this.chatHist.values()].flat().find(x => x.id === opts.challengeId && x.kind === 'challenge');
      if (!m) throw bad('That challenge has expired');
      if (Date.now() - m.time > CHALLENGE_TTL) throw bad('That challenge has expired');
      if (m.from === id) throw bad('You cannot attack your own challenge');
      if (m.channel.startsWith('alliance:') && s.alliance !== m.channel.slice(9)) throw bad('Not in that alliance');
      village = m.payload.village; name = m.fromName; defender = m.from; channel = m.channel; challengeFrom = m.from;
    } else {
      const tid = this.nameIdx.get(String(opts.username ?? '').toLowerCase());
      if (!tid) throw bad('Player not found');
      const ts = this.state(tid);
      village = villageSnap(ts); name = ts.name; defender = tid;
    }
    const p: Pending = { id: newId(), attacker: id, defender, kind: 'friendly', created: Date.now(), defName: name, defTrophies: 0, channel, challengeFrom, setup: { seed, village, army: armySnap(s), loot: {} } };
    this.pending.set(p.id, p);
    return this.pendingView(p, s);
  }

  pendingView(p: Pending, s: PlayerState) {
    const [win, lose] = p.kind === 'pvp' || p.kind === 'bot' ? this.trophyStakes(s.trophies, p.defTrophies) : [0, 0];
    let total: Loot = { gold: 0, plasma: 0, dark: 0 };
    for (const k in p.setup.loot) { const l = p.setup.loot[k]; total.gold += l.gold; total.plasma += l.plasma; total.dark += l.dark; }
    return { battleId: p.id, kind: p.kind, setup: p.setup, defender: { name: p.defName, trophies: p.defTrophies, core: p.setup.village.core }, stakes: { win, lose }, totalLoot: total, state: s };
  }

  trophyStakes(att: number, def: number): [number, number] {
    const base = Math.max(8, Math.min(40, Math.round(22 + (def - att) / 35)));
    return [base, Math.max(5, Math.round(base * 0.7))];
  }

  finish(id: string, battleId: string, events: InputEv[]) {
    const p = this.pending.get(battleId);
    if (!p || p.attacker !== id) throw bad('Battle not found or already finished');
    this.pending.delete(battleId);
    if (!Array.isArray(events)) events = [];
    const clean: InputEv[] = events.slice(0, 3000).filter(e => e && typeof e.t === 'number' && e.t >= 0 && e.t <= BATTLE_TICKS && 'dshqae'.includes(e.k))
      .map(e => ({ t: Math.floor(e.t), k: e.k, id: e.id ? String(e.id).slice(0, 32) : undefined, x: typeof e.x === 'number' ? e.x : undefined, y: typeof e.y === 'number' ? e.y : undefined }));
    const b = new Battle(p.setup);
    for (const e of clean.sort((a, c) => a.t - c.t)) b.input({ ...e });
    let guard = 0;
    while (!b.ended && guard++ < BATTLE_TICKS + 10) b.step();
    const r = b.result();
    const now = Date.now();
    const s = this.state(id);
    const core = coreLevel(s);
    // instant training: pay plasma only for what was deployed
    let trainPlasma = 0;
    for (const k in r.used.troops) trainPlasma += (trainCost(k, now).plasma ?? 0) * r.used.troops[k];
    for (const k in r.used.squads) for (const [u, n] of SQUADS[k].mix) trainPlasma += (trainCost(u, now).plasma ?? 0) * n * 0.85 * r.used.squads[k];
    for (const k in r.used.spells) trainPlasma += (SPELLS[k].cost.plasma ?? 0) * r.used.spells[k];
    if (p.kind === 'practice' || p.kind === 'friendly') trainPlasma = 0;
    if (!b.deployedAny) return { result: r, loot: { gold: 0, plasma: 0, dark: 0 }, trophies: 0, extra: {}, recordId: null, state: s };
    s.res.plasma = Math.max(0, s.res.plasma - Math.round(trainPlasma));

    let trophies = 0;
    let loot: Loot = { gold: 0, plasma: 0, dark: 0 };
    let extra: Record<string, number> = {};
    s.stats.abilities = (s.stats.abilities || 0) + r.abilities;
    if (p.kind === 'pvp' || p.kind === 'bot') {
      const [win, lose] = this.trophyStakes(s.trophies, p.defTrophies);
      trophies = r.stars > 0 ? Math.round(win * (0.4 + 0.2 * r.stars)) : -lose;
      s.trophies = Math.max(0, s.trophies + trophies);
      s.best = Math.max(s.best, s.trophies);
      const alliance = s.alliance ? this.store.alliances.get(s.alliance) : null;
      const mul = (s.boosts.some(x => x.k === 'loot' && x.until > now) ? 1.3 : 1) * (1 + 0.02 * ((alliance?.data?.citadel ?? 1) - 1));
      loot = { gold: Math.floor(r.loot.gold * mul), plasma: Math.floor(r.loot.plasma * mul), dark: Math.floor(r.loot.dark * mul) };
      gain(s, loot);
      s.stats.attacks = (s.stats.attacks || 0) + 1;
      if (r.stars > 0) { s.stats.wins = (s.stats.wins || 0) + 1; if (r.heroesUsed.length) s.stats.heroWins = (s.stats.heroWins || 0) + 1; }
      s.starsToday += r.stars;
      s.season.pts += r.stars * 10;
      if (isDecember(now)) { extra.frost = r.stars * 5; s.res.frost += extra.frost; }
      // Citadel credits; anything above your personal cap goes to the alliance treasury
      const credits = r.stars * 25 * core;
      const pcap = 20000 + core * 5000;
      const keep = Math.max(0, Math.min(credits, pcap - s.res.credits));
      s.res.credits += keep;
      extra.credits = keep;
      if (credits > keep && alliance) { alliance.data.treasury = (alliance.data.treasury || 0) + (credits - keep); this.store.alliances.set(alliance); extra.treasury = credits - keep; }
      if (p.kind === 'pvp' && p.defender) {
        const ds = this.state(p.defender);
        const destroyed = b.buildings.filter(x => x.dead).map(x => x.uid);
        applyRaidLoss(ds, destroyed, p.setup.loot, now);
        ds.trophies = Math.max(0, ds.trophies - trophies);
        ds.stats.defenses = (ds.stats.defenses || 0) + 1;
        if (r.stars === 0) ds.stats.defensesWon = (ds.stats.defensesWon || 0) + 1;
        if (r.pct >= 40) ds.shieldUntil = now + (r.pct >= 90 ? 12 : 8) * 3600000;
        this.save(p.defender);
      }
      if (s.shieldUntil > now) s.shieldUntil = 0; // attacking removes your shield
    }
    this.save(id);
    let recordId: string | null = null;
    if (p.kind !== 'practice') {
      recordId = newId();
      this.store.battles.set({
        id: recordId, time: now, kind: p.kind, attacker: id, attackerName: s.name, defender: p.defender ?? '', defenderName: p.defName,
        stars: r.stars, pct: r.pct, trophies, loot, replay: { setup: p.setup, events: b.log },
      });
    }
    if (p.kind === 'pvp' && p.defender) this.onUserEvent(p.defender, 'defended', { attacker: s.name, stars: r.stars, pct: r.pct, battleId: recordId });
    if (p.kind === 'friendly' && p.channel) {
      this.postSystem(p.channel, `${s.name} attacked ${p.defName}'s challenge: ${'★'.repeat(r.stars)}${'☆'.repeat(3 - r.stars)} ${r.pct}%`, 'result', { battleId: recordId });
    }
    return { result: r, loot, trophies, extra, recordId, state: s };
  }

  battleLog(id: string) {
    return this.store.battles.all().filter(b => b.attacker === id || b.defender === id).sort((a, b) => b.time - a.time).slice(0, 40)
      .map(b => ({ id: b.id, time: b.time, kind: b.kind, attacker: b.attackerName, attackerId: b.attacker, defender: b.defenderName, defenderId: b.defender, stars: b.stars, pct: b.pct, trophies: b.trophies, loot: b.loot, mine: b.attacker === id, hasReplay: !!b.replay }));
  }
  replay(battleId: string) {
    const b = this.store.battles.get(battleId);
    if (!b || !b.replay) throw new HttpError(404, 'Replay not found');
    return { id: b.id, time: b.time, attacker: b.attackerName, defender: b.defenderName, stars: b.stars, pct: b.pct, setup: b.replay.setup, events: b.replay.events };
  }

  // ---------------------------------------------------------------- profiles & leaderboard
  profile(username: string) {
    const id = this.nameIdx.get(String(username ?? '').toLowerCase());
    if (!id) throw new HttpError(404, 'Player not found');
    const s = this.state(id);
    const al = s.alliance ? this.store.alliances.get(s.alliance) : null;
    return {
      userId: id, name: s.name, core: coreLevel(s), trophies: s.trophies, best: s.best, league: leagueOf(s.trophies).name, xpLevel: xpLevel(s),
      alliance: al ? { id: al.id, name: al.name } : null, online: this.isOnline(id),
      heroes: Object.fromEntries(Object.entries(s.heroes).map(([k, h]) => [k, { l: h.l, skin: h.skin }])), heroLevels: combinedHeroLevels(s),
      stats: { wins: s.stats.wins || 0, attacks: s.stats.attacks || 0, defensesWon: s.stats.defensesWon || 0 },
      village: villageSnap(s), created: s.created,
    };
  }
  leaderboard() {
    return this.store.players.all().sort((a, b) => b.trophies - a.trophies).slice(0, 50).map((p, i) => {
      const al = p.alliance ? this.store.alliances.get(p.alliance) : null;
      return { rank: i + 1, name: p.username, trophies: p.trophies, core: p.core, league: leagueOf(p.trophies).name, alliance: al?.name ?? '', online: this.isOnline(p.id) };
    });
  }

  // ---------------------------------------------------------------- friends
  friends(id: string) {
    const p = this.store.players.get(id)!;
    const view = (fid: string) => { const f = this.store.players.get(fid); return f ? { id: fid, name: f.username, trophies: f.trophies, core: f.core, online: this.isOnline(fid), league: leagueOf(f.trophies).name } : null; };
    return { friends: (p.friends ?? []).map(view).filter(Boolean), requests: (p.reqs ?? []).map(view).filter(Boolean) };
  }
  friendRequest(id: string, username: string) {
    const tid = this.nameIdx.get(String(username ?? '').trim().toLowerCase());
    if (!tid) throw bad('Player not found');
    if (tid === id) throw bad('That is you!');
    const me = this.store.players.get(id)!, them = this.store.players.get(tid)!;
    if ((me.friends ?? []).includes(tid)) throw bad('Already friends');
    if ((me.reqs ?? []).includes(tid)) return this.friendAccept(id, tid);
    them.reqs = [...new Set([...(them.reqs ?? []), id])].slice(-50);
    this.store.players.set(them);
    this.onUserEvent(tid, 'friends', { request: me.username });
    return this.friends(id);
  }
  friendAccept(id: string, fid: string) {
    const me = this.store.players.get(id)!, them = this.store.players.get(fid);
    if (!them || !(me.reqs ?? []).includes(fid)) throw bad('No such request');
    me.reqs = me.reqs.filter((x: string) => x !== fid);
    me.friends = [...new Set([...(me.friends ?? []), fid])];
    them.friends = [...new Set([...(them.friends ?? []), id])];
    this.store.players.set(me); this.store.players.set(them);
    this.onUserEvent(fid, 'friends', { accepted: me.username });
    return this.friends(id);
  }
  friendRemove(id: string, fid: string) {
    const me = this.store.players.get(id)!, them = this.store.players.get(fid);
    me.friends = (me.friends ?? []).filter((x: string) => x !== fid);
    me.reqs = (me.reqs ?? []).filter((x: string) => x !== fid);
    this.store.players.set(me);
    if (them) { them.friends = (them.friends ?? []).filter((x: string) => x !== id); this.store.players.set(them); }
    return this.friends(id);
  }
  friendIds(id: string): string[] { return this.store.players.get(id)?.friends ?? []; }

  // ---------------------------------------------------------------- alliances
  allianceInfo(aid: string) {
    const a = this.store.alliances.get(aid);
    if (!a) return null;
    const members = (a.data.members as string[]).map(mid => { const p = this.store.players.get(mid); return p ? { id: mid, name: p.username, trophies: p.trophies, core: p.core, online: this.isOnline(mid), leader: a.data.leader === mid } : null; }).filter(Boolean)
      .sort((x: any, y: any) => y.trophies - x.trophies);
    return { id: a.id, name: a.name, desc: a.data.desc ?? '', leader: a.data.leader, members, treasury: a.data.treasury || 0, citadel: a.data.citadel || 1, upgradeCost: this.citadelCost(a.data.citadel || 1) };
  }
  citadelCost(l: number) { return Math.round(30000 * Math.pow(2, l - 1)); }
  alliances() {
    return this.store.alliances.all().map(a => ({ id: a.id, name: a.name, desc: a.data.desc ?? '', members: a.data.members.length, citadel: a.data.citadel || 1, trophies: (a.data.members as string[]).reduce((t, m) => t + (this.store.players.get(m)?.trophies ?? 0), 0) }))
      .sort((x, y) => y.trophies - x.trophies).slice(0, 50);
  }
  allianceCreate(id: string, name: string, desc: string) {
    const s = this.state(id);
    name = cleanText(name).slice(0, 20);
    if (name.length < 3) throw bad('Alliance name must be at least 3 characters');
    if (s.alliance) throw bad('Leave your current alliance first');
    if (bLevel(s, 'allianceBeacon') < 1) throw bad('Build an Alliance Beacon first');
    if (this.store.alliances.all().some(a => a.name.toLowerCase() === name.toLowerCase())) throw bad('That name is taken');
    if (s.res.gold < ALLIANCE_FEE) throw bad(`Creating an alliance costs ${ALLIANCE_FEE.toLocaleString('en')} gold`);
    s.res.gold -= ALLIANCE_FEE;
    const aid = newId();
    this.store.alliances.set({ id: aid, name, data: { leader: id, members: [id], treasury: 0, citadel: 1, desc: cleanText(desc).slice(0, 120), created: Date.now() } });
    s.alliance = aid; this.save(id);
    return { state: s, alliance: this.allianceInfo(aid) };
  }
  allianceJoin(id: string, aid: string) {
    const s = this.state(id);
    const a = this.store.alliances.get(aid);
    if (!a) throw bad('Alliance not found');
    if (s.alliance) throw bad('Leave your current alliance first');
    if (bLevel(s, 'allianceBeacon') < 1) throw bad('Build an Alliance Beacon first');
    if (a.data.members.length >= 50) throw bad('That alliance is full');
    a.data.members.push(id); this.store.alliances.set(a);
    s.alliance = aid; this.save(id);
    this.postSystem(`alliance:${aid}`, `${s.name} joined the alliance`, 'system');
    return { state: s, alliance: this.allianceInfo(aid) };
  }
  allianceLeave(id: string) {
    const s = this.state(id);
    const a = s.alliance ? this.store.alliances.get(s.alliance) : null;
    s.alliance = null; this.save(id);
    if (a) {
      a.data.members = a.data.members.filter((m: string) => m !== id);
      if (a.data.leader === id) a.data.leader = a.data.members[0] ?? '';
      this.store.alliances.set(a);
      this.postSystem(`alliance:${a.id}`, `${s.name} left the alliance`, 'system');
    }
    return { state: s, alliance: null };
  }
  citadelUpgrade(id: string) {
    const s = this.state(id);
    const a = s.alliance ? this.store.alliances.get(s.alliance) : null;
    if (!a) throw bad('You are not in an alliance');
    const cost = this.citadelCost(a.data.citadel || 1);
    if ((a.data.treasury || 0) < cost) throw bad('Not enough Citadel Credits in the treasury');
    if ((a.data.citadel || 1) >= 10) throw bad('The Citadel is at max level');
    a.data.treasury -= cost; a.data.citadel = (a.data.citadel || 1) + 1;
    this.store.alliances.set(a);
    this.postSystem(`alliance:${a.id}`, `${s.name} upgraded the Alliance Citadel to level ${a.data.citadel}! Members now get +${2 * (a.data.citadel - 1)}% battle loot.`, 'system');
    return { alliance: this.allianceInfo(a.id) };
  }
  donateCredits(id: string, amount: number) {
    const s = this.state(id);
    const a = s.alliance ? this.store.alliances.get(s.alliance) : null;
    if (!a) throw bad('You are not in an alliance');
    amount = Math.floor(Number(amount) || 0);
    if (amount <= 0 || amount > s.res.credits) throw bad('Invalid amount');
    s.res.credits -= amount; a.data.treasury = (a.data.treasury || 0) + amount;
    this.store.alliances.set(a); this.save(id);
    return { state: s, alliance: this.allianceInfo(a.id) };
  }

  // ---------------------------------------------------------------- chat
  pushHist(m: ChatMsg) {
    const list = this.chatHist.get(m.channel) ?? [];
    list.push(m);
    if (list.length > 100) list.splice(0, list.length - 100);
    this.chatHist.set(m.channel, list);
  }
  history(id: string, channel: string) {
    const s = this.state(id);
    if (channel.startsWith('alliance:') && s.alliance !== channel.slice(9)) return [];
    return this.chatHist.get(channel) ?? [];
  }
  postSystem(channel: string, text: string, kind = 'system', payload?: any) {
    const m: ChatMsg = { id: newId(), time: Date.now(), channel, from: '', fromName: 'Command', text, kind, payload };
    this.pushHist(m); this.store.chat.set(m as any); this.onChat(m);
  }
  chatSend(id: string, channel: string, text: string, kind = 'text', payload: any = null): ChatMsg {
    const s = this.state(id);
    if (channel !== 'global') {
      if (!channel.startsWith('alliance:') || s.alliance !== channel.slice(9)) throw bad('You are not in that alliance');
    }
    const now = Date.now();
    const times = (this.chatRate.get(id) ?? []).filter(t => now - t < 10000);
    if (times.length >= 6 || (times.length && now - times[times.length - 1] < 800)) throw bad('Slow down a little');
    times.push(now); this.chatRate.set(id, times);
    let pl: any = null;
    text = cleanText(text);
    if (kind === 'challenge') { pl = { village: villageSnap(s), core: coreLevel(s), trophies: s.trophies }; text = text || 'Friendly challenge! Can you 3-star my base?'; }
    else if (kind === 'replay') {
      const b = this.store.battles.get(String(payload?.battleId ?? ''));
      if (!b) throw bad('Replay not found');
      pl = { battleId: b.id, attacker: b.attackerName, defender: b.defenderName, stars: b.stars, pct: b.pct };
      text = text || `Watch ${b.attackerName} vs ${b.defenderName}`;
    } else if (kind === 'layout') {
      pl = { core: coreLevel(s), layout: s.b.map(b => ({ t: b.t, x: b.x, y: b.y })) };
      text = text || `${s.name} shared a base layout (Core ${coreLevel(s)})`;
    } else if (kind === 'profile') { pl = { username: s.name }; text = text || `${s.name} shared their profile`; }
    else kind = 'text';
    if (!text) throw bad('Message is empty');
    const m: ChatMsg = { id: newId(), time: now, channel, from: id, fromName: s.name, text, kind, payload: pl };
    this.pushHist(m);
    this.store.chat.set(m as any);
    this.onChat(m);
    return m;
  }
}
