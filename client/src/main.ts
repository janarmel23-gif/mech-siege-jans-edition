// ============================================================================
// Mech Siege: Jans Edition — client entry. Boots the 3D world, shows login / sign-up over a
// slowly orbiting showcase base, then switches between village and battle.
// ============================================================================
import '@fontsource/russo-one';
import './styles.css';
import { World, tw } from './engine/world.ts';
import { FX } from './engine/fx.ts';
import { audio } from './engine/audio.ts';
import { buildingModel, unitModel } from './engine/models.ts';
import { Village, buildWallMeshes } from './village.ts';
import { BattleView } from './battle.ts';
import type { BattleStart } from './battle.ts';
import { api, store, ApiError } from './net.ts';
import { app } from './app.ts';
import { h, btn, toast, closeAllModals } from './ui/dom.ts';
import { Hud } from './ui/hud.ts';
import { chat } from './ui/social.ts';
import type { ChatMsg } from './ui/social.ts';
import { botVillage } from '../../shared/botgen.ts';
import { BUILDINGS } from '../../shared/data.ts';
import { registerServiceWorker, installButtons, isTouch } from './install.ts';

registerServiceWorker();
if (isTouch) document.documentElement.classList.add('touch');

const bootBar = document.querySelector('#boot .boot-bar > div') as HTMLElement | null;
const bootTip = document.querySelector('#boot .boot-tip') as HTMLElement | null;
const progress = (p: number, tip?: string) => { if (bootBar) bootBar.style.width = `${p}%`; if (tip && bootTip) bootTip.textContent = tip; };
const hideBoot = () => { const b = document.getElementById('boot'); if (b) { b.style.opacity = '0'; setTimeout(() => b.remove(), 500); } };

progress(15, 'Starting the 3D engine…');
let world: World;
try {
  world = new World(document.getElementById('stage')!);
} catch (e) {
  progress(100, 'Your browser could not start WebGL. Try a recent Chrome, Edge, Firefox or Safari with hardware acceleration enabled.');
  throw e;
}
const fx = new FX(world);
const village = new Village(world, fx);
const battleView = new BattleView(world, fx);
const hud = new Hud();
app.world = world; app.fx = fx; app.village = village;
progress(45, 'Assembling robots…');

store.onError = msg => toast(msg, 'error');
store.onMsg = msg => toast(msg, 'good');

// unlock audio on the first user gesture (browser autoplay rules)
const unlockAudio = () => { audio.unlock(); window.removeEventListener('pointerdown', unlockAudio); window.removeEventListener('keydown', unlockAudio); };
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);

// ------------------------------------------------------------ showcase (auth background)
let showcaseUpd: ((dt: number) => void) | null = null;
function showcase() {
  world.clearRoot(); fx.clear();
  world.handler = null;
  const bot = botVillage(11, 7331);
  const walls: { x: number; y: number; l: number }[] = [];
  for (const b of bot.snap.b) {
    if (b.t === 'wall') { walls.push({ x: b.x, y: b.y, l: b.l }); continue; }
    if (BUILDINGS[b.t].cat === 'trap') continue;
    const { g } = buildingModel(b.t, b.l);
    const s = BUILDINGS[b.t].size;
    g.position.set(tw(b.x + s / 2), 0, tw(b.y + s / 2));
    world.root.add(g);
  }
  world.root.add(buildWallMeshes(walls));
  world.focus(0, 0, 58); // the login background stays still (no orbiting camera)
  world.idleFps = 24;    // ...so it needs few frames, which keeps typing smooth on slow devices
}
function endShowcase() { if (showcaseUpd) world.updaters.delete(showcaseUpd); showcaseUpd = null; world.idleFps = 0; }
let autoToast = false;
world.onAutoQuality = p => {
  if (autoToast) return;
  autoToast = true;
  toast(`Graphics lowered${p === 'custom' ? '' : ` to ${p}`} so the game runs smoothly. You can change this in Settings.`);
};

// ------------------------------------------------------------ auth screen
let authEl: HTMLElement | null = null;
function showAuth(msg = '') {
  app.mode = 'auth';
  audio.setTrack('menu');
  showcase();
  authEl?.remove();
  let mode: 'login' | 'signup' = localStorage.getItem('ms.hasAccount') ? 'login' : 'signup';
  const user = h('input', { class: 'input', placeholder: 'Username (3-16 letters, numbers, _)', maxlength: 16, autocomplete: 'username' }) as HTMLInputElement;
  const pass = h('input', { class: 'input', type: 'password', placeholder: 'Password (min 6 characters)', maxlength: 72, autocomplete: 'current-password' }) as HTMLInputElement;
  const pass2 = h('input', { class: 'input', type: 'password', placeholder: 'Repeat password', maxlength: 72, autocomplete: 'new-password' }) as HTMLInputElement;
  const err = h('div', { class: 'err' }, msg);
  const go = btn('Log in', () => submit(), 'green');
  go.style.width = '100%';
  const tL = btn('Log in', () => setMode('login'), 'tab');
  const tS = btn('Sign up', () => setMode('signup'), 'tab');
  const setMode = (m: typeof mode) => {
    mode = m; tL.classList.toggle('on', m === 'login'); tS.classList.toggle('on', m === 'signup');
    pass2.style.display = m === 'signup' ? '' : 'none';
    go.textContent = m === 'signup' ? 'Create account' : 'Log in';
    pass.autocomplete = m === 'signup' ? 'new-password' : 'current-password';
    err.textContent = '';
  };
  let busy = false;
  const submit = async () => {
    if (busy) return;
    const u = user.value.trim(), p = pass.value;
    if (!/^[A-Za-z0-9_]{3,16}$/.test(u)) { err.textContent = 'Username must be 3-16 letters, numbers or _'; return; }
    if (p.length < 6) { err.textContent = 'Password must be at least 6 characters'; return; }
    if (mode === 'signup' && p !== pass2.value) { err.textContent = 'Passwords do not match'; return; }
    busy = true; go.setAttribute('disabled', ''); err.textContent = '';
    try {
      const r = await api.post(mode === 'signup' ? '/signup' : '/login', { username: u, password: p });
      api.setToken(r.token);
      localStorage.setItem('ms.hasAccount', '1');
      audio.unlock(); audio.play('win');
      enterGame(r);
    } catch (e: any) { err.textContent = e.message; audio.play('error'); }
    finally { busy = false; go.removeAttribute('disabled'); }
  };
  for (const i of [user, pass, pass2]) {
    i.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') submit(); });
    i.addEventListener('keyup', e => e.stopPropagation());
  }
  authEl = h('div', { class: 'auth' },
    h('div', { class: 'boot-logo' }, 'MECH', h('span', null, 'SIEGE'), h('em', null, 'JANS EDITION')),
    h('div', { class: 'tag' }, 'Build a robot outpost, command six battle robots, fly airships over the walls and raid players around the world, in 3D.'),
    h('div', { class: 'panel' }, h('div', { class: 'tabs' }, tL, tS), user, pass, pass2, err, go,
      h('p', { class: 'muted small', style: { marginBottom: 0 } }, 'Your account and progress are saved on the game server. Passwords are stored as salted hashes.')),
    installButtons());
  document.getElementById('ui')!.appendChild(authEl);
  setMode(mode);
  setTimeout(() => user.focus(), 100);
}

// ------------------------------------------------------------ game
let socketBound = false;
// ------------------------------------------------------------ gem purchases (back from PayMongo)
let lastGemToast = '';
function gemsArrived(gems: number, order = '') {
  if (order && lastGemToast === order) return;
  lastGemToast = order || String(Date.now());
  audio.play('coin');
  toast(`Payment received! ${gems.toLocaleString('en-US')} gems were added to your account.`, 'good');
  store.refresh().catch(() => {});
}
async function checkReturnFromPayment() {
  const q = new URLSearchParams(location.search);
  const pay = q.get('pay');
  if (!pay) return;
  q.delete('pay');
  history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : '') + location.hash);
  if (pay === 'cancelled') { toast('Purchase cancelled. You were not charged.'); return; }
  toast('Checking your payment…');
  for (let i = 0; i < 20; i++) {
    try {
      const r = await api.get(`/pay/status/${encodeURIComponent(pay)}`);
      if (r.status === 'paid') { gemsArrived(r.gems, pay); return; }
      if (r.status === 'mismatch') { toast('There was a problem with this payment. Please contact support.', 'error'); return; }
    } catch (e) { if (i > 2) { toast((e as Error).message, 'error'); return; } }
    await new Promise(res => setTimeout(res, 3000));
  }
  toast('Your payment is still being confirmed. The gems will appear as soon as it goes through.');
}

function enterGame(me: any) {
  authEl?.remove(); authEl = null;
  endShowcase();
  store.load(me);
  store.connect();
  bindSocket();
  hud.mount();
  goHome();
  checkReturnFromPayment();
  setTimeout(() => {
    const s = store.state;
    if (s && !s.stats.attacks && !localStorage.getItem('ms.tutorial')) {
      localStorage.setItem('ms.tutorial', '1');
      toast(`Welcome, Commander ${s.name}! Tap buildings to upgrade them, use 🔨 Build to add more, and ⚔️ Battle to raid.`, 'good');
    }
  }, 800);
}

function bindSocket() {
  const sock = store.socket!;
  chat.onUnread = n => { const b = hud.els.chatBadge; if (b) { b.style.display = n ? '' : 'none'; b.textContent = n > 9 ? '9+' : String(n); } };
  sock.on('chat:msg', (m: ChatMsg) => chat.receive(m));
  sock.on('presence', (p: { id: string; online: boolean }) => { if (p.online) audio.play('chat'); });
  sock.on('friends', (d: any) => {
    if (d.request) { toast(`${d.request} sent you a friend request`, 'good'); if (hud.els.friendBadge) hud.els.friendBadge.style.display = ''; }
    if (d.accepted) toast(`${d.accepted} accepted your friend request`, 'good');
  });
  sock.on('gems', (d: any) => { gemsArrived(d.gems, d.order); });
  sock.on('defended', (d: any) => { toast(`${d.attacker} attacked your outpost: ${'★'.repeat(d.stars)}${'☆'.repeat(3 - d.stars)} ${d.pct}%`, d.stars ? 'error' : 'good'); store.refresh().catch(() => {}); });
  sock.on('connect_error', (e: any) => { if (String(e?.message) === 'unauthorized') sessionExpired(); });
  socketBound = true;
}

function goHome() {
  if (app.mode === 'battle') battleView.exit();
  closeAllModals();
  app.mode = 'village';
  audio.setTrack('village');
  village.enter();
  hud.show(true);
  hud.refresh();
}

function startBattle(d: BattleStart) {
  if (app.mode === 'village') village.exit();
  if (app.mode === 'battle') battleView.exit();
  chat.close();
  closeAllModals();
  hud.show(false);
  hud.showSel(null);
  if (hud.menu) { hud.menu.remove(); hud.menu = null; }
  app.mode = 'battle';
  audio.setTrack('battle');
  battleView.start(d);
}

const battleCall = async (path: string, body?: any) => {
  try {
    const r = await api.post(path, body);
    if (r.state) store.setState(r.state);
    startBattle(r as BattleStart);
  } catch (e: any) { toast(e.message, 'error'); if (app.mode === 'battle') goHome(); }
};

app.findMatch = () => battleCall('/battle/find');
app.practice = (mode, core) => battleCall('/battle/practice', { mode, core });
app.friendly = o => battleCall('/battle/friendly', o);
app.watchReplay = async (idOrData) => {
  if (typeof idOrData !== 'string') { startBattle(idOrData); return; }
  try {
    const r = await api.get(`/replay/${encodeURIComponent(idOrData)}`);
    startBattle({ kind: 'replay', setup: r.setup, events: r.events, defender: { name: r.defender, trophies: 0, core: r.setup.village.core }, replayMeta: { attacker: r.attacker, defender: r.defender, stars: r.stars, pct: r.pct, id: r.id } });
  } catch (e: any) { toast(e.message, 'error'); }
};
app.goHome = goHome;
app.openChat = (channel?: string) => { if (chat.isOpen() && !channel) chat.close(); else chat.open(channel); };
app.refreshHud = () => hud.refresh();
app.logout = () => {
  api.post('/logout').catch(() => {});
  doLogout();
};
function doLogout(msg = '') {
  api.setToken('');
  store.socket?.disconnect(); store.socket = null; socketBound = false;
  chat.reset();
  closeAllModals();
  if (app.mode === 'village') village.exit();
  if (app.mode === 'battle') battleView.exit();
  hud.unmount();
  showAuth(msg);
}
function sessionExpired() { if (app.mode !== 'auth') doLogout('Your session expired. Please log in again.'); }

battleView.onExit = () => goHome();
battleView.onNext = () => battleCall('/battle/find');
battleView.onReplay = d => startBattle(d);

// keyboard shortcuts in the village
window.addEventListener('keydown', e => {
  if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
  if (e.key === 'Escape') {
    const modals = document.getElementById('modals')!;
    if (modals.lastElementChild) { (modals.lastElementChild.querySelector('.modal-head .x') as HTMLElement | null)?.click(); return; }
    if (chat.isOpen()) { chat.close(); return; }
    if (app.mode === 'village') { village.cancelPlace(); village.select(null); }
  }
  if (app.mode === 'village' && e.key === 'Enter' && village.placing) village.confirmPlace();
});

// ------------------------------------------------------------ boot
(async () => {
  progress(70, 'Connecting to the command network…');
  if (api.token) {
    try {
      const me = await api.get('/me');
      progress(100);
      enterGame(me);
      hideBoot();
      return;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) api.setToken('');
      else { progress(100); showAuth((e as Error).message); hideBoot(); return; }
    }
  }
  progress(100);
  showAuth();
  hideBoot();
})();

void socketBound;

// debugging handle, only on a local dev machine
if (['localhost', '127.0.0.1'].includes(location.hostname)) (window as any).__ms = { app, world, village, battleView, store, hud, buildingModel, unitModel };
