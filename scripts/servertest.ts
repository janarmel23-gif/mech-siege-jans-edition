// Server flow test: runs the real Game logic against a throwaway database in
// the OS temp folder (never touches ./data). Covers accounts, village actions,
// PvP raids between real players, friendly challenges, friends, alliances,
// chat and replays.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store, FileBackend } from '../server/store.ts';
import { Game, tokenHash } from '../server/game.ts';
import { Recovery } from '../server/recovery.ts';
import { Payments } from '../server/payments.ts';
import crypto from 'node:crypto';
import { BUILDINGS } from '../shared/data.ts';
import { coreLevel } from '../shared/economy.ts';

let fails = 0;
const check = (name: string, ok: boolean, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${info}`); if (!ok) fails++; };
const throws = async (name: string, fn: () => any, msg?: RegExp) => {
  try { await fn(); check(name, false, '(no error)'); }
  catch (e: any) { check(name, !msg || msg.test(e.message), `-> ${e.message}`); }
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mechsiege-test-'));
const store = new Store(new FileBackend(path.join(dir, 'db.json')));
const game = new Game(store);
game.rich = true;
await game.init();

// ---------------------------------------------------------------- accounts
const a = await game.signup('alpha_bot', 'password-a1');
const b = await game.signup('bravo_bot', 'password-b2');
check('signup returns token and state', !!a.token && !!a.state && a.state.name === 'alpha_bot');
await throws('duplicate username rejected', () => game.signup('ALPHA_bot', 'whatever1'), /taken|exists/i);
await throws('short password rejected', () => game.signup('charlie', '123'), /password/i);
await throws('wrong password rejected', () => game.login('alpha_bot', 'nope-nope', '1.2.3.4'), /invalid|wrong|incorrect/i);
const relog = await game.login('alpha_bot', 'password-a1', '1.2.3.4');
check('login works', game.auth(relog.token) === a.userId);
await throws('bad token rejected', () => game.auth('garbage'));

// ---------------------------------------------------------------- village actions
const A = a.userId, B = b.userId;
const sa = game.state(A);
const core = sa.b.find(x => x.t === 'core')!;
game.action(A, { type: 'upgrade', u: core.u });
check('upgrade starts a builder job', game.state(A).jobs.length === 1);
const job = game.state(A).jobs[0];
game.action(A, { type: 'finish', job: job.id });
check('finish with gems completes it', coreLevel(game.state(A)) === 2);
game.state(A).res.gold = 100000; // storage caps rich-mode gold, so top up directly
game.action(A, { type: 'build', t: 'allianceBeacon', x: 6, y: 6 });
game.action(A, { type: 'finish', job: game.state(A).jobs[0].id });
check('built an Alliance Beacon', game.state(A).b.some(x => x.t === 'allianceBeacon' && x.l === 1));
await throws('invalid action rejected', () => game.action(A, { type: 'build', t: 'core', x: 10, y: 10 } as any));

// ---------------------------------------------------------------- PvP raid between real players
game.state(B).trophies = 0;
game.save(B);
const goldBefore = game.state(B).res.gold;
let match: any;
for (let i = 0; i < 20; i++) { match = game.findMatch(A); if (match.kind === 'pvp') break; }
check('matchmaking finds the other real player', match.kind === 'pvp' && match.defender.name === 'bravo_bot', match.kind);
const evs = [];
for (let i = 0; i < 20; i++) evs.push({ t: i, k: 'd' as const, id: i % 2 ? 'gunner' : 'scrapper', x: 1 + i * 0.5, y: 1 });
const fin = game.finish(A, match.battleId, evs);
check('raid result verified by server re-simulation', typeof fin.result.stars === 'number' && fin.result.pct >= 0, `${fin.result.stars}★ ${fin.result.pct}%`);
check('battle record saved with replay', !!fin.recordId && !!game.replay(fin.recordId!).events.length);
if (fin.result.pct > 0) check('defender lost loot', game.state(B).res.gold <= goldBefore, `${goldBefore} -> ${game.state(B).res.gold}`);
await throws('finishing the same battle twice is rejected', () => game.finish(A, match.battleId, evs));
const logB = game.battleLog(B);
check('defender sees the attack in their log', logB.length === 1 && !logB[0].mine);

// ---------------------------------------------------------------- friends
game.friendRequest(B, 'alpha_bot');
check('friend request delivered', game.friends(A).requests.some((f: any) => f.name === 'bravo_bot'));
game.friendAccept(A, B);
check('friends on both sides', game.friends(A).friends.length === 1 && game.friends(B).friends.length === 1);

// ---------------------------------------------------------------- friendly challenge via chat
const ch = game.chatSend(B, 'global', '', 'challenge');
const fr = game.friendly(A, { challengeId: ch.id });
check('friendly challenge battle starts', fr.kind === 'friendly' && fr.defender.name === 'bravo_bot');
const trophiesBefore = game.state(A).trophies;
const ff = game.finish(A, fr.battleId, evs);
check('friendly battle changes no trophies', game.state(A).trophies === trophiesBefore && ff.trophies === 0);
check('challenge result posted to chat', game.history(A, 'global').some(m => m.kind === 'result'));
await throws('cannot attack own challenge', () => game.friendly(B, { challengeId: ch.id }), /own/i);

// ---------------------------------------------------------------- chat
await throws('empty message rejected', () => game.chatSend(A, 'global', '   '), /empty|slow/i);
await new Promise(r => setTimeout(r, 900));
const clean = game.chatSend(A, 'global', 'what the fuck');
check('profanity filtered', !/fuck/i.test(clean.text), clean.text);
await throws('rapid messages rate limited', () => game.chatSend(A, 'global', 'spam'), /slow/i);
await throws('cannot post to an alliance you are not in', () => game.chatSend(B, 'alliance:nope', 'hi'));

// ---------------------------------------------------------------- alliances
const ac = game.allianceCreate(A, 'Iron Legion', 'Test alliance');
const aid = ac.alliance!.id;
check('alliance created', ac.alliance!.name === 'Iron Legion' && game.state(A).alliance === aid);
await throws('joining needs a beacon', () => game.allianceJoin(B, aid), /beacon/i);
game.state(B).res.gold = 100000;
const coreB = game.state(B).b.find(x => x.t === 'core')!;
game.action(B, { type: 'upgrade', u: coreB.u });
game.action(B, { type: 'finish', job: game.state(B).jobs[0].id });
game.action(B, { type: 'build', t: 'allianceBeacon', x: 6, y: 6 });
game.action(B, { type: 'finish', job: game.state(B).jobs[0].id });
game.allianceJoin(B, aid);
check('second member joined', game.allianceInfo(aid)!.members.length === 2);
game.state(A).res.credits = 100000;
game.donateCredits(A, 60000);
check('credits donated to treasury', game.allianceInfo(aid)!.treasury === 60000);
game.citadelUpgrade(A);
check('citadel upgraded from treasury', game.allianceInfo(aid)!.citadel === 2 && game.allianceInfo(aid)!.treasury === 30000);
await new Promise(r => setTimeout(r, 900));
game.chatSend(B, `alliance:${aid}`, 'hello team');
check('alliance chat works', game.history(A, `alliance:${aid}`).some(m => m.text === 'hello team'));
game.allianceLeave(B);
check('member left', game.allianceInfo(aid)!.members.length === 1 && !game.state(B).alliance);

// ---------------------------------------------------------------- profiles, leaderboard, persistence
check('profile lookup', game.profile('bravo_bot').name === 'bravo_bot');
check('leaderboard lists players', game.leaderboard().length === 2);
await store.flush();
const store2 = new Store(new FileBackend(path.join(dir, 'db.json')));
const game2 = new Game(store2);
await game2.init();
check('data survives a restart', game2.state(A).alliance === aid && game2.auth(relog.token) === A && game2.store.battles.all().length >= 2);
check('Rocket Spire is merge-only', !!BUILDINGS.rocketSpire.mergeOnly);

// ---------------------------------------------------------------- tester accounts
game2.testers = new Set(['bravo_bot']);
const tb = game2.state(B), ta = game2.state(A);
check('tester gets gems and full storages', tb.res.gems >= 9_999_999 && tb.res.alloy >= 999_999 && tb.res.gold > 0 && tb.res.gold >= ta.res.gold);
check('non-tester is not refilled', ta.res.gems < 9_999_999);
const gemsBefore = tb.res.gems;
tb.res.gems = 5;
check('tester refills after spending', game2.state(B).res.gems === gemsBefore);

// ---------------------------------------------------------------- gem purchases (simulated PayMongo)
const sessions = new Map<string, any[]>();
const calls: { url: string; init: any }[] = [];
let sn = 0;
const fakeFetch: any = async (url: string, init: any) => {
  calls.push({ url, init });
  const ok = (d: any) => new Response(JSON.stringify(d), { status: 200 });
  if (init.method === 'POST' && url.endsWith('/checkout_sessions')) { const id = `cs_test_${++sn}`; sessions.set(id, []); return ok({ data: { id, attributes: { checkout_url: `https://checkout.paymongo.com/${id}` } } }); }
  const m = /checkout_sessions\/(cs_test_\d+)$/.exec(url);
  if (init.method === 'GET' && m) return ok({ data: { id: m[1], attributes: { payments: sessions.get(m[1]) ?? [] } } });
  return new Response('{}', { status: 404 });
};
const pay = new Payments(store2, game2, fakeFetch);
pay.secret = 'sk_test_x'; pay.webhookSecret = 'whsk_test';
const sign = (raw: Buffer) => { const t = '1700000000'; return `t=${t},te=${crypto.createHmac('sha256', 'whsk_test').update(`${t}.${raw}`).digest('hex')},li=`; };
const paidEvent = (sid: string, ref: string) => Buffer.from(JSON.stringify({ data: { id: 'evt_1', attributes: { type: 'checkout_session.payment.paid', livemode: false, data: { id: sid, type: 'checkout_session', attributes: { reference_number: ref } } } } }));
const gems0 = game2.state(A).res.gems;
const co = await pay.checkout(A, 'pouch', 'https://example.test/');
const sent = JSON.parse(calls[0].init.body).data.attributes;
check('checkout returns the PayMongo page', co.url.startsWith('https://checkout.paymongo.com/'));
check('checkout charges centavos with the order as reference', sent.line_items[0].amount === 4900 && sent.line_items[0].currency === 'PHP' && sent.reference_number === co.orderId && sent.success_url.includes(co.orderId));
check('unpaid order adds nothing', (await pay.status(A, co.orderId)).status === 'pending' && game2.state(A).res.gems === gems0);
await throws('webhook with a bad signature is rejected', () => pay.webhook('t=1,te=deadbeef,li=', paidEvent('cs_test_1', co.orderId)), /signature/i);
check('paid webhook without a real payment adds nothing', (await pay.webhook(sign(paidEvent('cs_test_1', co.orderId)), paidEvent('cs_test_1', co.orderId))).status === 'pending' && game2.state(A).res.gems === gems0);
sessions.set('cs_test_1', [{ id: 'pay_1', attributes: { status: 'paid', amount: 4900, currency: 'PHP' } }]);
const ev1 = paidEvent('cs_test_1', co.orderId);
const r1 = await pay.webhook(sign(ev1), ev1);
check('signed webhook for a paid order adds the gems', r1.status === 'paid' && game2.state(A).res.gems === gems0 + 500);
await pay.webhook(sign(ev1), ev1); await pay.status(A, co.orderId);
await Promise.all([pay.reconcile(co.orderId), pay.reconcile(co.orderId)]);
check('repeats never add the gems twice', game2.state(A).res.gems === gems0 + 500 && store2.payments.get(co.orderId)!.status === 'paid');
await throws('another player cannot check your order', () => pay.status(B, co.orderId), /not found/i);
const co2 = await pay.checkout(A, 'vault', 'https://example.test/');
sessions.set('cs_test_2', [{ id: 'pay_2', attributes: { status: 'paid', amount: 4900, currency: 'PHP' } }]);
check('a payment of the wrong amount is not credited', (await pay.status(A, co2.orderId)).status === 'mismatch' && game2.state(A).res.gems === gems0 + 500);
const co3 = await pay.checkout(A, 'sack', 'https://example.test/');
sessions.set('cs_test_3', [{ id: 'pay_3', attributes: { status: 'paid', amount: 9900, currency: 'PHP' } }]);
const ev3 = Buffer.from(JSON.stringify({ event_type: 'send.webhook', data: { type: 'checkout_session.payment.paid', livemode: false, data: { id: 'cs_test_3' } } }));
check('the other webhook format from the docs also works', (await pay.webhook(sign(ev3), ev3)).status === 'paid' && game2.state(A).res.gems === gems0 + 1700);
await throws('unknown gem pack rejected', () => pay.checkout(A, 'free-gems', 'https://example.test/'), /unknown/i);
pay.secret = '';
await throws('purchases are off without a PayMongo key', () => pay.checkout(A, 'pouch', 'https://example.test/'), /not available/i);

// ---------------------------------------------------------------- security: sessions, passwords, email codes
{
  const accA = store2.accounts.get(A)!;
  check('sessions are stored only as hashes', JSON.stringify(accA).indexOf(relog.token) < 0 && String(accA.tokens[0]?.h).startsWith('h:'));
  const kicked: [string, string][] = [];
  game2.onSignedOut = (uid, keep) => kicked.push([uid, keep]);
  const t1 = (await game2.login('alpha_bot', 'password-a1', '9.9.9.1')).token;
  const t2 = (await game2.login('alpha_bot', 'password-a1', '9.9.9.2')).token;
  check('a new sign-in keeps only one session', game2.auth(t2) === A && store2.accounts.get(A)!.tokens.length === 1);
  await throws('the older device is signed out', () => game2.auth(t1), /another device/i);
  await throws('tokens from before the restart are signed out too', () => game2.auth(relog.token), /another device/i);
  check('the old device is told to sign out', kicked.length === 2 && kicked[1][0] === A && kicked[1][1] === tokenHash(t2));
  game2.sessions.get(tokenHash(t2))!.at = Date.now() - 31 * 86_400_000;
  await throws('sessions expire after 30 days', () => game2.auth(t2), /expired/i);

  await throws('password equal to the username rejected', () => game2.signup('delta_bot', 'Delta_Bot'), /username/i);
  await throws('common password rejected', () => game2.signup('delta_bot', 'password123'), /easy to guess/i);
  await throws('one-letter password rejected', () => game2.signup('delta_bot', 'aaaaaaaaaaaa'), /easy to guess/i);
  await throws('7-character password rejected', () => game2.signup('delta_bot', 'abc1234'), /8-100/);
  for (let i = 0; i < 5; i++) await game2.login('bravo_bot', 'wrong-guess', '8.8.8.8').catch(() => {});
  await throws('5 wrong guesses lock that name from that network', () => game2.login('bravo_bot', 'password-b2', '8.8.8.8'), /too many/i);
  check('the real owner on another network still gets in', !!(await game2.login('bravo_bot', 'password-b2', '7.7.7.7')).token);
  const ipSign = [];
  for (let i = 0; i < 6; i++) ipSign.push(await game2.signup(`spam_${i}`, 'long-pass-99', '6.6.6.6').then(() => 'ok', e => e.message));
  check('sign-ups are limited per network', ipSign.slice(0, 5).every(x => x === 'ok') && /too many/i.test(ipSign[5]));

  // emailed one-time codes, with a fake mailer that keeps the messages
  const mails: { to: string; text: string }[] = [];
  const rec = new Recovery(store2, game2, { name: 'test', enabled: true, async send(to, _s, text) { mails.push({ to, text }); } });
  const lastCode = () => /code is (\d{6})/.exec(mails[mails.length - 1]?.text ?? '')?.[1] ?? '';
  const st = await rec.startEmail(A, ' Alpha.Bot@Example.com ', '5.5.5.5');
  check('confirming an email sends a code to it', mails.length === 1 && mails[0].to === 'alpha.bot@example.com' && st.sentTo === 'al•••••••@example.com' && lastCode().length === 6);
  await throws('another code within a minute is refused', () => rec.startEmail(A, 'alpha.bot@example.com', '5.5.5.5'), /wait a minute/i);
  const good = lastCode(), wrong = good === '000000' ? '111111' : '000000';
  await throws('a wrong code does not confirm', () => rec.confirmEmail(A, wrong), /wrong or expired/i);
  check('the right code confirms the email', rec.confirmEmail(A, good).ok && game2.me(A).account.emailOk === true);
  await throws('a code works only once', () => rec.confirmEmail(A, good), /wrong or expired/i);
  await throws('one email per account', () => rec.startEmail(B, 'ALPHA.BOT@example.com', '5.5.5.6'), /already used/i);

  const n0 = mails.length;
  const r0 = await rec.forgot('no_such_player', '4.4.4.4');
  const r1 = await rec.forgot('bravo_bot', '4.4.4.4'); // has no email
  const r2 = await rec.forgot('alpha.bot@example.com', '4.4.4.4');
  check('forgot password gives the same answer for every account', r0.message === r1.message && r1.message === r2.message);
  check('only a confirmed email gets a reset code', mails.length === n0 + 1 && mails[n0].to === 'alpha.bot@example.com');
  const rc = lastCode();
  await throws('the reset still checks the new password', () => rec.reset('alpha_bot', rc, 'short'), /8-100/);
  const before = (await game2.login('alpha_bot', 'password-a1', '9.9.9.3')).token;
  const done = await rec.reset('alpha_bot', rc, 'brand-new-pass-7');
  check('the code resets the password and signs in', !!done.token && game2.auth(done.token) === A);
  await throws('reset signs out the other device', () => game2.auth(before), /another device/i);
  await throws('the old password no longer works', () => game2.login('alpha_bot', 'password-a1', '9.9.9.4'), /wrong/i);
  check('the new password works', !!(await game2.login('alpha_bot', 'brand-new-pass-7', '9.9.9.4')).token);
  await throws('a reset code works only once', () => rec.reset('alpha_bot', rc, 'another-pass-8'), /wrong or expired/i);

  await rec.startEmail(B, 'bravo@example.com', '5.5.5.7');
  const bc = lastCode(), bw = bc === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) await Promise.resolve().then(() => rec.confirmEmail(B, bw)).catch(() => {});
  await throws('5 wrong tries cancel the code', () => rec.confirmEmail(B, bc), /wrong or expired/i);
  await throws('change password needs the current one', () => game2.changePassword(A, 'nope-nope-1', 'other-pass-55'), /current password/i);
  check('change password works', (await game2.changePassword(A, 'brand-new-pass-7', 'other-pass-55')).ok);
}

fs.rmSync(dir, { recursive: true, force: true });
console.log(fails ? `\n${fails} check(s) FAILED` : '\nAll server checks passed');
process.exit(fails ? 1 : 0);
