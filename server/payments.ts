// ============================================================================
// Real-money gem purchases through PayMongo Checkout.
//
//   1. The player picks a gem pack: we create a PayMongo Checkout Session and
//      send them to its checkout page (GCash, Maya, cards, QR Ph...).
//   2. PayMongo calls our webhook when it is paid, and the game asks again when
//      the player comes back. Either way we never trust the message itself: we
//      fetch the session from PayMongo with our secret key and add the gems only
//      if it shows a paid payment of the right amount. Each order pays out once.
//
// Settings (environment variables on the server, never in the code):
//   PAYMONGO_SECRET_KEY      sk_test_... or sk_live_...   (turns purchases on)
//   PAYMONGO_WEBHOOK_SECRET  whsk_...  from the webhook you add in PayMongo
//   PAYMONGO_METHODS         optional, e.g. "gcash,paymaya,card,qrph"
// ============================================================================
import crypto from 'node:crypto';
import type { Store, Row } from './store.ts';
import { HttpError } from './game.ts';
import type { Game } from './game.ts';
import { GEM_PACKS } from '../shared/shop.ts';

const API = 'https://api.paymongo.com/v1';
const newId = () => 'ms_' + crypto.randomBytes(9).toString('base64url');

export class Payments {
  secret = process.env.PAYMONGO_SECRET_KEY || '';
  webhookSecret = process.env.PAYMONGO_WEBHOOK_SECRET || '';
  methods = (process.env.PAYMONGO_METHODS || 'gcash,paymaya,card,qrph,grab_pay').split(',').map(s => s.trim()).filter(Boolean);
  private busy = new Map<string, Promise<string>>();
  private fetchFn: typeof fetch;
  private store: Store;
  private game: Game;

  constructor(store: Store, game: Game, fetchFn: typeof fetch = fetch) { this.store = store; this.game = game; this.fetchFn = fetchFn; }

  get enabled() { return !!this.secret; }
  get testMode() { return this.secret.startsWith('sk_test_'); }
  config() { return { enabled: this.enabled, testMode: this.testMode, packs: GEM_PACKS }; }

  private async api(method: string, path: string, body?: unknown) {
    const res = await this.fetchFn(API + path, {
      method,
      headers: { Authorization: 'Basic ' + Buffer.from(this.secret + ':').toString('base64'), 'Content-Type': 'application/json', Accept: 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error(`[pay] PayMongo ${method} ${path} failed (${res.status}):`, JSON.stringify(json?.errors ?? json).slice(0, 500));
      throw new HttpError(502, 'The payment service is not responding. Please try again.');
    }
    return json;
  }

  /** Start a purchase: returns the PayMongo checkout page to send the player to. */
  async checkout(uid: string, packId: string, returnTo: string) {
    if (!this.enabled) throw new HttpError(503, 'Buying gems is not available yet.');
    const pack = GEM_PACKS.find(p => p.id === packId);
    if (!pack) throw new HttpError(400, 'Unknown gem pack');
    const now = Date.now();
    const recent = this.store.payments.all().filter(o => o.user === uid && o.status === 'pending' && now - o.created < 10 * 60e3);
    if (recent.length >= 5) throw new HttpError(429, 'Too many unfinished purchases. Finish one or wait a few minutes.');
    const username = String(this.store.players.get(uid)?.username ?? 'player');
    const id = newId();
    const sep = returnTo.includes('?') ? '&' : '?';
    const session = await this.api('POST', '/checkout_sessions', {
      data: {
        attributes: {
          line_items: [{ name: `${pack.gems.toLocaleString('en-US')} Gems`, description: `Mech Siege: ${pack.name}`, amount: pack.php * 100, currency: 'PHP', quantity: 1 }],
          payment_method_types: this.methods,
          success_url: `${returnTo}${sep}pay=${id}`,
          cancel_url: `${returnTo}${sep}pay=cancelled`,
          description: `Mech Siege gems for ${username}`,
          reference_number: id,
          metadata: { order: id, user: uid, pack: pack.id },
          send_email_receipt: true,
          show_description: true,
          show_line_items: true,
        },
      },
    });
    const url = session?.data?.attributes?.checkout_url, sid = session?.data?.id;
    if (!url || !sid) throw new HttpError(502, 'The payment service sent an unexpected reply.');
    this.store.payments.set({ id, user: uid, username, pack: pack.id, gems: pack.gems, amount: pack.php * 100, status: 'pending', session: sid, created: now, paid: 0, payment: '' });
    return { url, orderId: id };
  }

  /** Ask PayMongo whether an order is paid, and add its gems exactly once. */
  reconcile(orderId: string): Promise<string> {
    const running = this.busy.get(orderId);
    if (running) return running;
    const p = this.doReconcile(orderId).finally(() => this.busy.delete(orderId));
    this.busy.set(orderId, p);
    return p;
  }
  private async doReconcile(orderId: string): Promise<string> {
    const o = this.store.payments.get(orderId);
    if (!o) return 'unknown';
    if (o.status !== 'pending') return o.status;
    const s = await this.api('GET', `/checkout_sessions/${encodeURIComponent(o.session)}`);
    const pays: any[] = s?.data?.attributes?.payments ?? [];
    const paid = pays.find(p => p?.attributes?.status === 'paid');
    if (!paid) return 'pending';
    const cur = this.store.payments.get(orderId)!;
    if (cur.status !== 'pending') return cur.status; // credited while we were waiting
    if (paid.attributes.amount !== cur.amount || (paid.attributes.currency ?? 'PHP') !== 'PHP') {
      console.error(`[pay] order ${orderId}: paid ${paid.attributes.amount} ${paid.attributes.currency}, expected ${cur.amount} PHP`);
      this.store.payments.set({ ...cur, status: 'mismatch', payment: String(paid.id ?? '') });
      return 'mismatch';
    }
    this.store.payments.set({ ...cur, status: 'paid', paid: Date.now(), payment: String(paid.id ?? '') });
    this.game.grantGems(cur.user, cur.gems);
    this.game.onUserEvent(cur.user, 'gems', { gems: cur.gems, order: orderId });
    console.log(`[pay] order ${orderId}: ${cur.gems} gems added for ${cur.username}`);
    return 'paid';
  }

  /** The player came back from the checkout page: check their order now. */
  async status(uid: string, orderId: string) {
    const o = this.store.payments.get(orderId);
    if (!o || o.user !== uid) throw new HttpError(404, 'Order not found');
    const status = await this.reconcile(orderId);
    return { status, gems: o.gems };
  }

  /** Paymongo-Signature: t=<time>,te=<test hmac>,li=<live hmac>; HMAC-SHA256 of "<t>.<raw body>". */
  verifySignature(header: string | undefined, raw: Buffer | undefined) {
    if (!header || !raw || !this.webhookSecret) return false;
    const parts: Record<string, string> = {};
    for (const kv of header.split(',')) { const i = kv.indexOf('='); if (i > 0) parts[kv.slice(0, i).trim()] = kv.slice(i + 1).trim(); }
    const given = parts.li || parts.te;
    if (!parts.t || !given) return false;
    const want = crypto.createHmac('sha256', this.webhookSecret).update(`${parts.t}.`).update(raw).digest('hex');
    const a = Buffer.from(given, 'utf8'), b = Buffer.from(want, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  /** PayMongo webhook: find the order it is about, then check it with PayMongo. */
  async webhook(header: string | undefined, raw: Buffer | undefined) {
    if (!this.enabled || !this.webhookSecret) throw new HttpError(503, 'Payments are not set up');
    if (!this.verifySignature(header, raw)) throw new HttpError(401, 'Bad signature');
    let ev: any;
    try { ev = JSON.parse(raw!.toString('utf8')); } catch { throw new HttpError(400, 'Bad JSON'); }
    // PayMongo's docs show two envelopes; accept either.
    const type = ev?.data?.attributes?.type ?? ev?.data?.type;
    if (type !== 'checkout_session.payment.paid') return { ok: true, ignored: type ?? 'unknown' };
    const sess = ev?.data?.attributes?.data ?? ev?.data?.data ?? {};
    const attrs = sess.attributes ?? sess;
    const ref = attrs?.reference_number || attrs?.metadata?.order;
    let order: Row | undefined = ref ? this.store.payments.get(String(ref)) : undefined;
    if (!order && sess.id) order = this.store.payments.all().find(o => o.session === sess.id);
    if (!order) { console.warn('[pay] webhook for an unknown checkout session', sess.id); return { ok: true, ignored: 'unknown order' }; }
    const status = await this.reconcile(order.id);
    return { ok: true, status };
  }
}
