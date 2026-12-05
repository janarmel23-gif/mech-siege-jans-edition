// REST + Socket.io client, and the local game store with optimistic actions.
import { io, Socket } from 'socket.io-client';
import { applyAction, tickState } from '../../shared/economy.ts';
import type { PlayerState, Action } from '../../shared/economy.ts';

// GitHub Pages only hosts the client, so there the game talks to the hosted server.
const HOSTED_SERVER = 'https://mech-siege.onrender.com';
const BASE: string = (import.meta as any).env?.VITE_SERVER_URL
  || (typeof location !== 'undefined' && location.hostname.endsWith('.github.io') ? HOSTED_SERVER : '');

export class ApiError extends Error { status: number; constructor(s: number, m: string) { super(m); this.status = s; } }

export const api = {
  token: localStorage.getItem('ms.token') || '',
  /** Called when the server says this sign-in is no longer valid (expired, or used on another device). */
  onUnauthorized: (_msg: string) => {},
  async call<T = any>(method: 'GET' | 'POST', path: string, body?: any): Promise<T> {
    const res = await fetch(BASE + '/api' + path, {
      method, headers: { 'Content-Type': 'application/json', ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => { throw new ApiError(0, 'Cannot reach the game server'); });
    let data: any = null;
    try { data = await res.json(); } catch { /* empty */ }
    if (!res.ok) {
      const msg = data?.error || `Request failed (${res.status})`;
      if (res.status === 401 && this.token && !/^\/(login|signup|password\/)/.test(path)) api.onUnauthorized(msg);
      throw new ApiError(res.status, msg);
    }
    return data as T;
  },
  get<T = any>(p: string): Promise<T> { return api.call('GET', p) as Promise<T>; },
  post<T = any>(p: string, b?: any): Promise<T> { return api.call('POST', p, b ?? {}) as Promise<T>; },
  setToken(t: string) { this.token = t; if (t) localStorage.setItem('ms.token', t); else localStorage.removeItem('ms.token'); },
};

type Listener = () => void;

export class GameStore {
  state!: PlayerState;
  userId = '';
  offset = 0;
  alliance: any = null;
  account = { email: '', emailOk: false };
  socket: Socket | null = null;
  private listeners = new Set<Listener>();
  private chain: Promise<any> = Promise.resolve();
  private pendingCount = 0;
  onError: (msg: string) => void = () => {};
  onMsg: (msg: string) => void = () => {};

  now() { return Date.now() + this.offset; }
  on(fn: Listener) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const l of this.listeners) l(); }

  load(d: { userId: string; state: PlayerState; serverNow: number; alliance?: any; account?: { email: string; emailOk: boolean } }) {
    if (d.account) this.account = d.account;
    this.userId = d.userId;
    this.offset = d.serverNow - Date.now();
    this.state = d.state;
    if (d.alliance !== undefined) this.alliance = d.alliance;
    this.emit();
  }
  setState(s: PlayerState, serverNow?: number) {
    if (serverNow) this.offset = serverNow - Date.now();
    this.state = s;
    this.emit();
  }
  tick() { if (this.state) { const before = JSON.stringify(this.state.jobs); tickState(this.state, this.now()); if (before !== JSON.stringify(this.state.jobs)) this.emit(); } }

  /** Apply instantly on the client, then confirm with the server. */
  act(a: Action): boolean {
    const copy: PlayerState = structuredClone(this.state);
    let msg: string | void;
    try { msg = applyAction(copy, a, this.now()); }
    catch (e: any) { this.onError(e.message); return false; }
    this.state = copy;
    this.emit();
    if (msg && a.type !== 'useItem') this.onMsg(msg);
    this.pendingCount++;
    this.chain = this.chain.then(async () => {
      try {
        const r = await api.post('/action', { action: a });
        this.pendingCount--;
        if (r.msg && a.type === 'useItem') this.onMsg(r.msg);
        if (this.pendingCount === 0) this.setState(r.state, r.serverNow);
      } catch (e: any) {
        this.pendingCount--;
        this.onError(e.message);
        try { const me = await api.get('/me'); this.load(me); } catch { /* ignore */ }
      }
    });
    return true;
  }
  async refresh() { const me = await api.get('/me'); this.load(me); }

  connect() {
    this.socket?.disconnect();
    this.socket = io(BASE || undefined, { auth: { token: api.token }, transports: ['websocket', 'polling'] });
  }
}
export const store = new GameStore();
