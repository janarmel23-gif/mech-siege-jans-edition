// Server flow test: runs the real Game logic against a throwaway database in
// the OS temp folder (never touches ./data). Covers accounts, village actions,
// PvP raids between real players, friendly challenges, friends, alliances,
// chat and replays.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store, FileBackend } from '../server/store.ts';
import { Game } from '../server/game.ts';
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

fs.rmSync(dir, { recursive: true, force: true });
console.log(fails ? `\n${fails} check(s) FAILED` : '\nAll server checks passed');
process.exit(fails ? 1 : 0);
