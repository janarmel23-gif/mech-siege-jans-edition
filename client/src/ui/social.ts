// ============================================================================
// Social: chat drawer (Global / Alliance) with on-device translation and
// shareable challenges, replays, layouts and profiles; friends; alliances;
// player profiles.
// ============================================================================
import { h, btn, fmt, toast, modal, confirmBox, promptBox, ago, resIcon, stars, closeAllModals } from './dom.ts';
import { store, api } from '../net.ts';
import { app } from '../app.ts';
import { audio } from '../engine/audio.ts';
import { HEROES, CHALLENGE_TTL } from '../../../shared/data.ts';
import { bLevel } from '../../../shared/economy.ts';

export interface ChatMsg { id: string; time: number; channel: string; from: string; fromName: string; text: string; kind: string; payload?: any }

// ------------------------------------------------------------ translation (on-device)
const trCache = new Map<string, string>();
const translators = new Map<string, Promise<any>>();
let detector: Promise<any> | null = null;
/** Rejects if the browser's on-device AI does not answer in time (some builds never settle). */
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}
async function translate(text: string): Promise<string | null> {
  const target = localStorage.getItem('ms.lang') || (navigator.language || 'en').slice(0, 2);
  const key = target + '|' + text;
  if (trCache.has(key)) return trCache.get(key)!;
  const W = window as any;
  if (!W.Translator || !W.LanguageDetector) return null;
  try {
    if (!detector) detector = within(W.LanguageDetector.create(), 15000);
    const det = await detector.catch(e => { detector = null; throw e; });
    const [best] = await within(det.detect(text) as Promise<any[]>, 5000);
    const src = best?.detectedLanguage;
    if (!src || src === 'und' || src === target) { trCache.set(key, text); return text; }
    const pair = src + '>' + target;
    if ((await within(W.Translator.availability({ sourceLanguage: src, targetLanguage: target }) as Promise<string>, 5000)) === 'unavailable') return null;
    // first use of a language pair may download a model, so allow longer
    if (!translators.has(pair)) translators.set(pair, within(W.Translator.create({ sourceLanguage: src, targetLanguage: target }), 60000));
    const tr = await translators.get(pair)!.catch(e => { translators.delete(pair); throw e; });
    const out = await within(tr.translate(text) as Promise<string>, 10000);
    trCache.set(key, out);
    return out;
  } catch { return null; }
}

// ------------------------------------------------------------ chat drawer
class Chat {
  el: HTMLElement | null = null;
  msgs: HTMLElement | null = null;
  channel = 'global';
  history = new Map<string, ChatMsg[]>();
  unread = 0;
  onUnread: (n: number) => void = () => {};

  chanId(c: string) { return c === 'alliance' ? (store.state.alliance ? `alliance:${store.state.alliance}` : '') : 'global'; }

  async open(channel = this.channel) {
    this.channel = channel.startsWith('alliance') ? 'alliance' : 'global';
    if (!this.el) {
      this.msgs = h('div', { class: 'msgs' });
      const input = h('input', { class: 'input grow', placeholder: 'Say something…', maxlength: 240 }) as HTMLInputElement;
      const send = () => {
        const text = input.value.trim(); if (!text) return;
        const ch = this.chanId(this.channel); if (!ch) return toast('Join an alliance first', 'error');
        input.value = '';
        this.send(ch, 'text', text);
      };
      input.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') send(); });
      input.addEventListener('keyup', e => e.stopPropagation());
      const tabG = btn('🌍 Global', () => this.open('global'), 'tab');
      const tabA = btn('🛡️ Alliance', () => this.open('alliance'), 'tab');
      this.el = h('div', { class: 'chat' },
        h('div', { class: 'head' }, tabG, tabA, h('span', { class: 'grow' }), btn('✕', () => this.close(), 'x')),
        this.msgs,
        h('div', { class: 'share' },
          btn('⚔️ Challenge', () => { const ch = this.chanId(this.channel); if (ch) this.send(ch, 'challenge', ''); else toast('Join an alliance first', 'error'); }, 'purple small'),
          btn('🗺️ Layout', () => { const ch = this.chanId(this.channel); if (ch) this.send(ch, 'layout', ''); }, 'blue small'),
          btn('👤 Profile', () => { const ch = this.chanId(this.channel); if (ch) this.send(ch, 'profile', ''); }, 'grey small')),
        h('div', { class: 'send' }, input, btn('➤', send, 'green')));
      (this.el as any)._tabs = [tabG, tabA];
      document.getElementById('ui')!.appendChild(this.el);
    }
    const [tg, ta] = (this.el as any)._tabs as HTMLElement[];
    tg.classList.toggle('on', this.channel === 'global'); ta.classList.toggle('on', this.channel === 'alliance');
    this.unread = 0; this.onUnread(0);
    const ch = this.chanId(this.channel);
    this.msgs!.innerHTML = '';
    if (!ch) { this.msgs!.appendChild(h('div', { class: 'msg system' }, 'You are not in an alliance yet. Open the Alliance screen to join or create one.')); return; }
    if (!this.history.has(ch)) {
      try { this.history.set(ch, await api.get(`/chat/${encodeURIComponent(ch)}`)); } catch (e: any) { toast(e.message, 'error'); this.history.set(ch, []); }
    }
    for (const m of this.history.get(ch)!) this.msgs!.appendChild(this.render(m));
    this.msgs!.scrollTop = this.msgs!.scrollHeight;
  }
  close() { this.el?.remove(); this.el = null; this.msgs = null; }
  isOpen() { return !!this.el; }
  reset() { this.history.clear(); this.close(); }

  send(channel: string, kind: string, text: string) {
    const sock = store.socket;
    if (sock?.connected) sock.emit('chat:send', { channel, kind, text }, (r: any) => { if (r?.error) toast(r.error, 'error'); });
    else api.post('/chat', { channel, kind, text }).catch(e => toast(e.message, 'error'));
  }

  receive(m: ChatMsg) {
    const list = this.history.get(m.channel);
    if (list) { list.push(m); if (list.length > 100) list.shift(); }
    if (this.el && this.chanId(this.channel) === m.channel) {
      const atBottom = this.msgs!.scrollHeight - this.msgs!.scrollTop - this.msgs!.clientHeight < 60;
      this.msgs!.appendChild(this.render(m));
      if (atBottom) this.msgs!.scrollTop = this.msgs!.scrollHeight;
    } else if (m.from !== store.userId) { this.unread++; this.onUnread(this.unread); }
    if (m.from !== store.userId && this.el) audio.play('chat');
  }

  render(m: ChatMsg) {
    const sys = !m.from;
    const el = h('div', { class: `msg${sys ? ' system' : ''}${m.kind !== 'text' && !sys ? ' special' : ''}` });
    if (!sys) el.appendChild(h('span', { class: 'who', onclick: () => openPlayer(m.fromName) }, m.fromName));
    el.appendChild(h('span', { class: 'when' }, ago(m.time)));
    el.appendChild(h('div', null, m.text));
    const acts = h('div', { class: 'acts' });
    const mine = m.from === store.userId;
    if (m.kind === 'challenge') {
      const expired = store.now() - m.time > CHALLENGE_TTL;
      if (m.payload) el.appendChild(h('div', { class: 'small muted' }, `Command Core ${m.payload.core} · 🏆 ${m.payload.trophies}${expired ? ' · expired' : ''}`));
      if (!mine && !expired) acts.appendChild(btn('⚔️ Attack', () => { this.close(); app.friendly({ challengeId: m.id }); }, 'red small'));
    } else if (m.kind === 'replay' || (m.kind === 'result' && m.payload?.battleId)) {
      if (m.payload?.stars !== undefined) el.appendChild(h('div', { class: 'row', style: { gap: '6px' } }, stars(m.payload.stars), h('b', null, `${m.payload.pct}%`)));
      acts.appendChild(btn('▶ Watch', () => { this.close(); app.watchReplay(m.payload.battleId); }, 'blue small'));
    } else if (m.kind === 'layout' && m.payload?.layout) {
      if (!mine) acts.appendChild(btn('📋 Copy layout', async () => {
        if (await confirmBox(`Rearrange your base to match this layout? Buildings you don't have are skipped; it must fit your current buildings.`, 'Copy')) {
          if (store.act({ type: 'importLayout', layout: m.payload.layout })) toast('Layout copied!', 'good');
        }
      }, 'blue small'));
    } else if (m.kind === 'profile' && m.payload?.username) {
      acts.appendChild(btn('👤 View profile', () => openPlayer(m.payload.username), 'grey small'));
    }
    if (!sys && m.kind === 'text') {
      const trBtn = btn('🌐 Translate', async () => {
        trBtn.setAttribute('disabled', '');
        trBtn.textContent = '🌐 Translating…';
        const out = await translate(m.text);
        if (out === null) {
          trBtn.removeAttribute('disabled'); trBtn.textContent = '🌐 Translate';
          toast('On-device translation is not available in this browser. It needs a recent desktop Chrome with built-in AI.', 'error');
        } else { trBtn.remove(); el.appendChild(h('div', { class: 'tr' }, out === m.text ? '(already in your language)' : out)); }
      }, 'grey small');
      acts.appendChild(trBtn);
    }
    if (acts.children.length) el.appendChild(acts);
    return el;
  }
}
export const chat = new Chat();

// ------------------------------------------------------------ friends
export async function openFriends() {
  const m = modal('Friends', h('p', { class: 'muted' }, 'Loading…'), { wide: true });
  const draw = (d: { friends: any[]; requests: any[] }) => {
    m.body.innerHTML = '';
    const input = h('input', { class: 'input grow', placeholder: 'Username', maxlength: 20 }) as HTMLInputElement;
    input.addEventListener('keydown', e => e.stopPropagation());
    m.body.appendChild(h('div', { class: 'row' }, input, btn('Add friend', () => {
      const u = input.value.trim(); if (!u) return;
      api.post('/friends/request', { username: u }).then(r => { toast('Friend request sent', 'good'); draw(r); }).catch(e => toast(e.message, 'error'));
    }, 'green')));
    if (d.requests.length) {
      m.body.appendChild(h('h3', null, 'Requests'));
      for (const f of d.requests) m.body.appendChild(h('div', { class: 'item' }, h('div', { class: 'info' }, h('div', { class: 'title' }, f.name), h('div', { class: 'desc' }, `Core ${f.core} · 🏆 ${f.trophies}`)),
        btn('Accept', () => api.post('/friends/accept', { id: f.id }).then(draw).catch(e => toast(e.message, 'error')), 'green small'),
        btn('Decline', () => api.post('/friends/remove', { id: f.id }).then(draw).catch(e => toast(e.message, 'error')), 'red small')));
    }
    m.body.appendChild(h('h3', null, `Friends (${d.friends.length})`));
    if (!d.friends.length) m.body.appendChild(h('p', { class: 'muted' }, 'Add friends by username to see when they are online and challenge their bases.'));
    for (const f of d.friends.sort((a: any, b: any) => Number(b.online) - Number(a.online))) {
      m.body.appendChild(h('div', { class: 'item' }, h('div', { style: { fontSize: '14px' } }, f.online ? '🟢' : '⚫'),
        h('div', { class: 'info' }, h('div', { class: 'title' }, f.name), h('div', { class: 'desc' }, `Core ${f.core} · 🏆 ${f.trophies} · ${f.league}`)),
        btn('Profile', () => openPlayer(f.name), 'grey small'),
        btn('⚔️ Friendly', () => { closeAllModals(); app.friendly({ username: f.name }); }, 'red small'),
        btn('✕', async () => { if (await confirmBox(`Remove ${f.name} from your friends?`, 'Remove')) api.post('/friends/remove', { id: f.id }).then(draw).catch(e => toast(e.message, 'error')); }, 'grey small')));
    }
  };
  try { draw(await api.get('/friends')); } catch (e: any) { m.body.innerHTML = ''; m.body.appendChild(h('p', null, e.message)); }
}

// ------------------------------------------------------------ alliances
export async function openAlliance() {
  const m = modal('Alliance', h('p', { class: 'muted' }, 'Loading…'), { wide: true });
  const after = (r: any) => { if (r.state) store.setState(r.state); if (r.alliance !== undefined) store.alliance = r.alliance; store.socket?.emit('alliance:refresh'); chat.history.clear(); draw(); };
  const draw = async () => {
    m.body.innerHTML = '';
    const s = store.state;
    if (s.alliance) {
      let a: any;
      try { a = await api.get(`/alliance/${s.alliance}`); store.alliance = a; } catch (e: any) { m.body.appendChild(h('p', null, e.message)); return; }
      if (!a) { m.body.appendChild(h('p', null, 'Alliance not found.')); return; }
      const leader = a.leader === store.userId;
      m.body.append(
        h('div', { class: 'row between' }, h('h2', { style: { margin: 0 } }, `🛡️ ${a.name}`), h('span', { class: 'pill' }, `${a.members.length}/50 members`)),
        h('p', { class: 'muted' }, a.desc || 'No description.'),
        h('div', { class: 'item' }, h('div', { style: { fontSize: '30px' } }, '🏰'),
          h('div', { class: 'info' }, h('div', { class: 'title' }, `Alliance Citadel — level ${a.citadel}`),
            h('div', { class: 'desc' }, `Each Citadel level gives every member +2% battle loot (now +${(a.citadel - 1) * 2}%).`),
            h('div', { class: 'desc' }, 'Treasury: ', resIcon('credits'), fmt(a.treasury), ` · Next level: ${fmt(a.upgradeCost)}`),
            h('div', { class: 'desc' }, 'Credits you earn above your personal cap (20,000 + 5,000 per Core level) overflow into the treasury automatically.')),
          leader ? btn('Upgrade', () => api.post('/alliance/upgrade').then(after).then(() => audio.play('upgrade')).catch(e => toast(e.message, 'error')), 'green small') : null),
        h('div', { class: 'row' }, h('span', null, 'Your credits: ', resIcon('credits'), fmt(s.res.credits)),
          btn('Donate credits', async () => {
            const v = await promptBox('Donate to treasury', 'Amount of Citadel Credits', String(Math.min(1000, s.res.credits)));
            if (v === null) return;
            api.post('/alliance/donate', { amount: Math.floor(Number(v)) }).then(after).then(() => toast('Thanks for donating!', 'good')).catch(e => toast(e.message, 'error'));
          }, 'blue small'),
          btn('💬 Alliance chat', () => { closeAllModals(); app.openChat('alliance'); }, 'purple small')),
        h('h3', null, 'Members'),
        h('table', { class: 'stat-table' }, a.members.map((p: any, i: number) => h('tr', null, h('td', null, `#${i + 1}`), h('td', null, h('a', { href: '#', onclick: (e: Event) => { e.preventDefault(); openPlayer(p.name); } }, p.name), p.leader ? ' 👑' : '', p.online ? ' 🟢' : ''), h('td', null, `Core ${p.core}`), h('td', null, `🏆 ${p.trophies}`)))),
        h('div', { class: 'row end' }, btn('Leave alliance', async () => { if (await confirmBox(`Leave ${a.name}?`, 'Leave')) api.post('/alliance/leave').then(after).catch(e => toast(e.message, 'error')); }, 'red')));
      return;
    }
    const hasBeacon = bLevel(s, 'allianceBeacon') >= 1;
    m.body.appendChild(h('p', { class: 'muted' }, hasBeacon ? 'Join an alliance to chat, share bases and pool Citadel Credits into a shared treasury.' : 'Build an Alliance Beacon (Build menu → Other) to join or create an alliance.'));
    const name = h('input', { class: 'input', placeholder: 'Alliance name', maxlength: 20 }) as HTMLInputElement;
    const desc = h('input', { class: 'input', placeholder: 'Description (optional)', maxlength: 120 }) as HTMLInputElement;
    [name, desc].forEach(i => i.addEventListener('keydown', e => e.stopPropagation()));
    if (hasBeacon) m.body.appendChild(h('div', { class: 'item', style: { flexDirection: 'column', alignItems: 'stretch' } }, h('div', { class: 'title' }, 'Create an alliance'), name, desc,
      h('div', { class: 'row end' }, btn(['Create ', resIcon('gold'), '2,500'], () => api.post('/alliance/create', { name: name.value, desc: desc.value }).then(after).catch(e => toast(e.message, 'error')), 'green'))));
    else m.body.appendChild(h('div', { class: 'row end' }, btn('🔨 Open the Build menu', () => { closeAllModals(); app.openBuild(); }, 'green')));
    m.body.appendChild(h('h3', null, 'Alliances'));
    try {
      const list: any[] = await api.get('/alliances');
      if (!list.length) m.body.appendChild(h('p', { class: 'muted' }, 'No alliances yet. Be the first!'));
      for (const a of list) m.body.appendChild(h('div', { class: 'item' }, h('div', { class: 'info' }, h('div', { class: 'title' }, a.name), h('div', { class: 'desc' }, `${a.members}/50 members · Citadel ${a.citadel} · 🏆 ${a.trophies}`), a.desc ? h('div', { class: 'desc' }, a.desc) : null),
        btn('Join', () => api.post('/alliance/join', { id: a.id }).then(after).then(() => toast(`Welcome to ${a.name}!`, 'good')).catch(e => toast(e.message, 'error')), 'green small', { disabled: a.members >= 50 })));
    } catch (e: any) { m.body.appendChild(h('p', null, e.message)); }
  };
  draw();
}

// ------------------------------------------------------------ player profile
export async function openPlayer(name: string) {
  const m = modal(name, h('p', { class: 'muted' }, 'Loading…'));
  try {
    const p = await api.get(`/profile/${encodeURIComponent(name)}`);
    m.body.innerHTML = '';
    const counts: Record<string, number> = {};
    for (const b of p.village.b) if (!b.t.startsWith('wall')) counts[b.t] = (counts[b.t] || 0) + 1;
    m.body.append(
      h('div', { class: 'row' }, h('div', { class: 'xp-badge', style: { width: '52px', height: '52px', fontSize: '20px' } }, String(p.xpLevel)),
        h('div', { class: 'grow' }, h('h2', { style: { margin: 0 } }, p.name, p.online ? ' 🟢' : ''), h('div', { class: 'muted' }, `${p.league} · 🏆 ${p.trophies} (best ${p.best})${p.alliance ? ` · 🛡️ ${p.alliance.name}` : ''}`))),
      h('table', { class: 'stat-table' },
        h('tr', null, h('td', null, 'Command Core'), h('td', null, String(p.core))),
        h('tr', null, h('td', null, 'Attacks won'), h('td', null, `${p.stats.wins}/${p.stats.attacks}`)),
        h('tr', null, h('td', null, 'Defenses won'), h('td', null, String(p.stats.defensesWon))),
        h('tr', null, h('td', null, 'Combined robot levels'), h('td', null, String(p.heroLevels))),
        h('tr', null, h('td', null, 'Buildings'), h('td', null, String(p.village.b.length)))),
      h('h3', null, 'Robots'),
      h('div', { class: 'row' }, Object.entries(p.heroes).map(([k, v]: any) => h('span', { class: 'pill', style: { color: HEROES[k]?.color } }, `${HEROES[k]?.name ?? k} ${v.l}`))),
      p.userId !== store.userId ? h('div', { class: 'row end' },
        btn('Add friend', () => api.post('/friends/request', { username: p.name }).then(() => toast('Friend request sent', 'good')).catch(e => toast(e.message, 'error')), 'green'),
        btn('⚔️ Friendly battle', () => { closeAllModals(); app.friendly({ username: p.name }); }, 'red')) : null);
  } catch (e: any) { m.body.innerHTML = ''; m.body.appendChild(h('p', null, e.message)); }
}
