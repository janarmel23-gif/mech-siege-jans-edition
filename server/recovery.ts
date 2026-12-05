// ============================================================================
// Account email and password recovery with one-time codes (OTP).
//
// - A player adds an email in Settings; it counts only after they enter the
//   6-digit code we email them.
// - "Forgot password": we email a code to the account's verified address; the
//   code plus a new password resets it and signs out every other device.
//
// Codes are random, kept only as hashes in memory, expire after 10 minutes and
// allow 5 tries. Sending is rate-limited per account and per network, and the
// forgot-password reply is the same whether or not the account exists.
// ============================================================================
import crypto from 'node:crypto';
import type { Store, Row } from './store.ts';
import { HttpError, checkPassword } from './game.ts';
import type { Game } from './game.ts';
import type { Mailer } from './mailer.ts';

const CODE_MS = 10 * 60e3;
const RESEND_MS = 60e3;
const MAX_TRIES = 5;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@.]+(\.[^\s@.]+)+$/;
const bad = (m: string) => new HttpError(400, m);

interface Code { h: string; exp: number; tries: number; email: string }

export function maskEmail(e: string) {
  const [u, d] = e.split('@');
  return `${u.slice(0, 2)}${'•'.repeat(Math.max(1, u.length - 2))}@${d}`;
}

export class Recovery {
  private codes = new Map<string, Code>();
  private lastSent = new Map<string, number>();
  private ipLog = new Map<string, number[]>();
  private emailIdx = new Map<string, string>();
  private store: Store;
  private game: Game;
  mailer: Mailer;

  constructor(store: Store, game: Game, mailer: Mailer) {
    this.store = store; this.game = game; this.mailer = mailer;
    for (const a of store.accounts.all()) if (a.email && a.emailOk) this.emailIdx.set(String(a.email).toLowerCase(), a.id);
    setInterval(() => this.cleanup(), 60e3).unref();
  }
  private cleanup() {
    const now = Date.now();
    for (const [k, c] of this.codes) if (c.exp < now) this.codes.delete(k);
    for (const [k, t] of this.lastSent) if (now - t > 3600e3) this.lastSent.delete(k);
    for (const [k, l] of this.ipLog) { const live = l.filter(t => now - t < 3600e3); if (live.length) this.ipLog.set(k, live); else this.ipLog.delete(k); }
  }

  private hashCode(key: string, code: string) { return crypto.createHash('sha256').update(`${key}|${code}`).digest('hex'); }
  /** Per-network limit on emails sent, so nobody can use the game to spam inboxes. */
  private ipAllow(ip: string, max: number) {
    if (!ip) return;
    const now = Date.now(), l = (this.ipLog.get(ip) ?? []).filter(t => now - t < 3600e3);
    if (l.length >= max) throw new HttpError(429, 'Too many codes requested from your network. Try again in an hour.');
    l.push(now); this.ipLog.set(ip, l);
  }
  private async sendCode(key: string, email: string, why: string) {
    const last = this.lastSent.get(key) ?? 0;
    if (Date.now() - last < RESEND_MS) throw new HttpError(429, 'Please wait a minute before asking for another code.');
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    this.lastSent.set(key, Date.now());
    this.codes.set(key, { h: this.hashCode(key, code), exp: Date.now() + CODE_MS, tries: 0, email });
    const text = `Your Mech Siege code is ${code}\n\nUse it to ${why}. It expires in 10 minutes.\nIf you did not ask for this, you can ignore this email: nobody can use your account without the code.`;
    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#222"><p>Your Mech Siege code is</p>`
      + `<p style="font-size:30px;font-weight:bold;letter-spacing:6px;margin:8px 0">${code}</p>`
      + `<p>Use it to ${why}. It expires in 10 minutes.</p>`
      + `<p style="color:#777;font-size:13px">If you did not ask for this, you can ignore this email: nobody can use your account without the code.</p></div>`;
    try { await this.mailer.send(email, `${code} is your Mech Siege code`, text, html); }
    catch (e) { this.codes.delete(key); this.lastSent.delete(key); throw e; }
  }
  /** Check a code; wrong codes count toward the limit, and a used code is gone. */
  private useCode(key: string, code: string): Code | null {
    const c = this.codes.get(key);
    if (!c || c.exp < Date.now()) { this.codes.delete(key); return null; }
    const given = Buffer.from(this.hashCode(key, String(code ?? '').trim())), want = Buffer.from(c.h);
    if (given.length === want.length && crypto.timingSafeEqual(given, want)) { this.codes.delete(key); return c; }
    if (++c.tries >= MAX_TRIES) this.codes.delete(key);
    return null;
  }
  private accountByLogin(login: string): Row | undefined {
    const l = String(login ?? '').trim().toLowerCase();
    const id = l.includes('@') ? this.emailIdx.get(l) : this.game.nameIdx.get(l);
    return id ? this.store.accounts.get(id) : undefined;
  }

  // ---- account email (logged in)
  async startEmail(uid: string, email: string, ip: string) {
    if (!this.mailer.enabled) throw new HttpError(503, 'Email is not set up on this server yet.');
    const e = String(email ?? '').trim().toLowerCase();
    if (e.length > 254 || !EMAIL_RE.test(e)) throw bad('Please enter a valid email address');
    const owner = this.emailIdx.get(e);
    if (owner && owner !== uid) throw bad('That email is already used by another account');
    this.ipAllow(ip, 20);
    await this.sendCode(`email:${uid}`, e, 'confirm your email address');
    return { ok: true, sentTo: maskEmail(e) };
  }
  confirmEmail(uid: string, code: string) {
    const c = this.useCode(`email:${uid}`, code);
    if (!c) throw bad('Wrong or expired code');
    const owner = this.emailIdx.get(c.email);
    if (owner && owner !== uid) throw bad('That email is already used by another account');
    const acc = this.store.accounts.get(uid)!;
    if (acc.email) this.emailIdx.delete(String(acc.email).toLowerCase());
    acc.email = c.email; acc.emailOk = 1;
    this.store.accounts.set(acc);
    this.emailIdx.set(c.email, uid);
    return { ok: true, email: c.email };
  }

  // ---- forgot password (logged out)
  async forgot(login: string, ip: string) {
    const reply = { ok: true, message: 'If that account has a confirmed email, we sent a 6-digit code to it. Check your inbox and spam folder.' };
    if (!this.mailer.enabled) throw new HttpError(503, 'Password reset by email is not set up on this server yet.');
    this.ipAllow(ip, 10);
    const acc = this.accountByLogin(login);
    if (!acc?.email || !acc.emailOk) return reply; // same answer: don't reveal which accounts exist
    try { await this.sendCode(`reset:${acc.id}`, String(acc.email), 'reset your password'); }
    catch (e) { if (e instanceof HttpError && e.status === 429) return reply; throw e; }
    return reply;
  }
  async reset(login: string, code: string, password: string) {
    const acc = this.accountByLogin(login);
    if (acc) checkPassword(String(password ?? ''), String(acc.username)); // before using up the code
    const c = acc ? this.useCode(`reset:${acc.id}`, code) : null;
    if (!acc || !c) throw bad('Wrong or expired code. Ask for a new one if needed.');
    await this.game.setPassword(acc, String(password ?? ''));
    const token = this.game.issueSession(acc); // signs out every other device
    return { token, ...this.game.me(acc.id) };
  }
}
