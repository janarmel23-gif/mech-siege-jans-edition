// ============================================================================
// Mech Siege: Jans Edition server: REST API + Socket.io (chat, presence) + static client.
// Run with `npm start` (Node 22.18+ runs TypeScript directly).
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { Server } from 'socket.io';
import { makeStore } from './store.ts';
import { Game, HttpError, tokenHash } from './game.ts';
import { makeMailer } from './mailer.ts';
import { Recovery } from './recovery.ts';
import { Payments } from './payments.ts';

try { if (fs.existsSync('.env')) process.loadEnvFile('.env'); } catch { /* ignore */ }

const PORT = Number(process.env.PORT || 3001);
// The GitHub Pages copy of the game is always allowed; CORS_ORIGINS can add more sites.
const PAGES_ORIGIN = 'https://janarmel23-gif.github.io';
const ORIGINS = [...new Set([PAGES_ORIGIN, ...(process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)])];

const store = makeStore();
const game = new Game(store);
await game.init();
console.log(`[mech-siege] storage: ${store.backend.name}`);
const payments = new Payments(store, game);
console.log(`[mech-siege] gem purchases: ${payments.enabled ? (payments.testMode ? 'PayMongo TEST mode' : 'PayMongo LIVE') : 'off (set PAYMONGO_SECRET_KEY)'}`);

const recovery = new Recovery(store, game, makeMailer());
console.log(`[mech-siege] email codes: ${recovery.mailer.name}`);
if (process.env.RENDER && process.env.DEV_RICH === '1') console.warn('[mech-siege] WARNING: DEV_RICH is on in production: every new account starts rich. Remove it unless you mean it.');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
// keep the exact bytes too: PayMongo signs the raw webhook body
app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { (req as any).rawBody = buf; } }));
// ---- simple per-network request limit, so one client can't flood the server
const hits = new Map<string, { n: number; reset: number }>();
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset < now) hits.delete(k); }, 60e3).unref();
app.use('/api', (req, res, next) => {
  if (req.path === '/pay/webhook') return next();
  const ip = req.ip || 'unknown', now = Date.now();
  const h = hits.get(ip);
  if (!h || h.reset < now) hits.set(ip, { n: 1, reset: now + 60e3 });
  else if (++h.n > 300) return res.status(429).json({ error: 'Too many requests. Slow down a little.' });
  next();
});
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  // security headers: no framing (clickjacking), HTTPS only, only our own scripts
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
    "font-src 'self' data:", "connect-src 'self' https: wss:", "worker-src 'self' blob:", "media-src 'self' data: blob:",
    "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; '));
  const o = req.headers.origin;
  if (o && ORIGINS.includes(o)) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});

type H = (req: Request & { uid: string; token: string }, res: Response) => any;
const tokenOf = (req: Request) => (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
const route = (fn: H, authed = true) => async (req: Request, res: Response, _n: NextFunction) => {
  try {
    const r: any = req;
    r.token = tokenOf(req);
    if (authed) r.uid = game.auth(r.token);
    const out = await fn(r, res);
    if (!res.headersSent) res.json(out ?? { ok: true });
  } catch (e: any) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e);
    res.status(status).json({ error: status === 500 ? 'Server error' : e.message });
  }
};

app.get('/api/health', (_q, r) => r.json({ ok: true, storage: store.backend.name, time: Date.now() }));
app.post('/api/signup', route(r => game.signup(r.body.username, r.body.password, r.ip || ''), false));
app.post('/api/password/forgot', route(r => recovery.forgot(r.body.login, r.ip || ''), false));
app.post('/api/password/reset', route(r => recovery.reset(r.body.login, r.body.code, r.body.password), false));
app.post('/api/account/password', route(r => game.changePassword(r.uid, r.body.current, r.body.password)));
app.post('/api/account/email', route(r => recovery.startEmail(r.uid, r.body.email, r.ip || '')));
app.post('/api/account/email/confirm', route(r => recovery.confirmEmail(r.uid, r.body.code)));
app.post('/api/login', route(r => game.login(r.body.username, r.body.password, r.ip || ''), false));
app.post('/api/logout', route(r => { game.logout(r.token); return { ok: true }; }));
app.get('/api/me', route(r => game.me(r.uid)));
app.post('/api/action', route(r => game.action(r.uid, r.body.action)));
app.post('/api/battle/find', route(r => game.findMatch(r.uid)));
app.post('/api/battle/practice', route(r => game.practice(r.uid, r.body.mode === 'self' ? 'self' : 'bot', Number(r.body.core) || undefined)));
app.post('/api/battle/friendly', route(r => game.friendly(r.uid, { username: r.body.username, challengeId: r.body.challengeId })));
app.post('/api/battle/finish', route(r => game.finish(r.uid, String(r.body.battleId), r.body.events)));
app.get('/api/battles', route(r => game.battleLog(r.uid)));
app.get('/api/replay/:id', route(r => game.replay(String(r.params.id)), false));
app.get('/api/profile/:name', route(r => game.profile(String(r.params.name)), false));
app.get('/api/leaderboard', route(() => game.leaderboard(), false));
app.get('/api/friends', route(r => game.friends(r.uid)));
app.post('/api/friends/request', route(r => game.friendRequest(r.uid, r.body.username)));
app.post('/api/friends/accept', route(r => game.friendAccept(r.uid, String(r.body.id))));
app.post('/api/friends/remove', route(r => game.friendRemove(r.uid, String(r.body.id))));
app.get('/api/alliances', route(() => game.alliances()));
app.get('/api/alliance/:id', route(r => game.allianceInfo(String(r.params.id))));
app.post('/api/alliance/create', route(r => game.allianceCreate(r.uid, r.body.name, r.body.desc)));
app.post('/api/alliance/join', route(r => game.allianceJoin(r.uid, String(r.body.id))));
app.post('/api/alliance/leave', route(r => game.allianceLeave(r.uid)));
app.post('/api/alliance/upgrade', route(r => game.citadelUpgrade(r.uid)));
app.post('/api/alliance/donate', route(r => game.donateCredits(r.uid, r.body.amount)));
app.get('/api/chat/:channel', route(r => game.history(r.uid, String(r.params.channel))));
app.post('/api/chat', route(r => game.chatSend(r.uid, String(r.body.channel), r.body.text, r.body.kind, r.body.payload)));

// ---- gem purchases (PayMongo)
/** Only send players back to this game's own pages after paying. */
function safeReturn(req: Request, to: unknown) {
  try {
    const u = new URL(String(to));
    const own = u.host === req.headers.host;
    if ((own || ORIGINS.includes(u.origin)) && /^https?:$/.test(u.protocol)) return u.origin + u.pathname;
  } catch { /* fall through */ }
  return `${req.protocol}://${req.headers.host}/`;
}
app.get('/api/pay/config', route(() => payments.config(), false));
app.post('/api/pay/checkout', route(r => payments.checkout(r.uid, String(r.body.pack), safeReturn(r, r.body.returnTo))));
app.get('/api/pay/status/:id', route(r => payments.status(r.uid, String(r.params.id))));
app.post('/api/pay/webhook', route(r => payments.webhook(r.headers['paymongo-signature'] as string | undefined, (r as any).rawBody), false));

const dist = path.resolve('dist');
if (fs.existsSync(dist)) {
  // the service worker and manifest must always be re-checked so installed apps pick up updates
  app.get(['/sw.js', '/manifest.webmanifest'], (q, r) => {
    r.setHeader('Cache-Control', 'no-cache');
    if (q.path === '/sw.js') r.setHeader('Service-Worker-Allowed', '/');
    r.type(q.path.endsWith('.js') ? 'application/javascript' : 'application/manifest+json');
    r.sendFile(path.join(dist, q.path));
  });
  app.use(express.static(dist, { maxAge: '1h', index: false }));
  app.get(/^\/(?!api|socket\.io).*/, (_q, r) => r.sendFile(path.join(dist, 'index.html')));
} else {
  app.get('/', (_q, r) => r.type('text').send('Mech Siege: Jans Edition server is running. Run "npm run dev" and open http://localhost:5173, or "npm run build" to serve the game from here.'));
}

const server = http.createServer(app);
const io = new Server(server, { cors: ORIGINS.length ? { origin: ORIGINS } : undefined });

const notifyFriends = (uid: string, online: boolean) => {
  for (const f of game.friendIds(uid)) io.to(`user:${f}`).emit('presence', { id: uid, online });
};
io.use((socket, next) => {
  try {
    const token = String(socket.handshake.auth?.token ?? '');
    (socket.data as any).uid = game.auth(token);
    (socket.data as any).th = tokenHash(token);
    next();
  } catch (e: any) { next(Object.assign(new Error('unauthorized'), { data: { message: e?.message } })); }
});
io.on('connection', socket => {
  const uid: string = (socket.data as any).uid;
  const n = (game.online.get(uid) ?? 0) + 1;
  game.online.set(uid, n);
  if (n === 1) notifyFriends(uid, true);
  socket.join(['global', `user:${uid}`]);
  const joinAlliance = () => {
    for (const r of socket.rooms) if (r.startsWith('alliance:')) socket.leave(r);
    const a = game.states.get(uid)?.alliance;
    if (a) socket.join(`alliance:${a}`);
  };
  joinAlliance();
  socket.on('alliance:refresh', joinAlliance);
  socket.on('chat:send', (m: any, ack?: (r: any) => void) => {
    try { const msg = game.chatSend(uid, String(m?.channel ?? 'global'), m?.text, m?.kind, m?.payload); ack?.({ ok: true, id: msg.id }); }
    catch (e: any) { ack?.({ error: e.message }); }
  });
  socket.on('disconnect', () => {
    const left = (game.online.get(uid) ?? 1) - 1;
    if (left <= 0) { game.online.delete(uid); notifyFriends(uid, false); } else game.online.set(uid, left);
  });
});
game.onChat = m => io.to(m.channel).emit('chat:msg', m);
game.onUserEvent = (uid, ev, data) => io.to(`user:${uid}`).emit(ev, data);
// one device per account: when the account signs in somewhere else, sign this device out right away
game.onSignedOut = async (uid, keep) => {
  for (const sock of await io.in(`user:${uid}`).fetchSockets()) {
    if ((sock.data as any).th === keep) continue;
    sock.emit('signed_out', { message: 'Your account was signed in on another device.' });
    sock.disconnect(true);
  }
};

const shutdown = async () => { console.log('[mech-siege] saving...'); await store.flush(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, () => console.log(`[mech-siege] server listening on http://localhost:${PORT}`));
