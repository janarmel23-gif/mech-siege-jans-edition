// Tiny DOM helpers used by every screen.
import { RES } from '../../../shared/data.ts';
import type { Cost, ResKey } from '../../../shared/data.ts';
import { audio } from '../engine/audio.ts';

type Child = Node | string | number | null | undefined | false | Child[];
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Record<string, any> | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) for (const k in attrs) {
    const v = attrs[k];
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  const add = (c: Child) => {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(add); return; }
    el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  };
  children.forEach(add);
  return el;
}
export const $ = (sel: string) => document.querySelector(sel) as HTMLElement;

export function fmt(n: number): string {
  n = Math.floor(n || 0);
  if (Math.abs(n) >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 0 : 1) + 'B';
  if (Math.abs(n) >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 1 : 2) + 'M';
  if (Math.abs(n) >= 1e4) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'K';
  return n.toLocaleString('en-US');
}
export function fmtTime(sec: number): string {
  sec = Math.max(0, Math.ceil(sec));
  if (sec < 60) return `${sec}s`;
  const d = Math.floor(sec / 86400), hh = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (d) return `${d}d ${hh}h`;
  if (hh) return `${hh}h ${m}m`;
  return `${m}m ${s}s`;
}
export function ago(t: number) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
export function resIcon(r: ResKey, big = false) { return h('i', { class: `res res-${r}${big ? ' big' : ''}`, title: RES[r].name }); }
export function costEl(c: Cost, have?: Record<string, number>) {
  const keys = Object.keys(c).filter(k => (c as any)[k] > 0);
  if (!keys.length) return h('span', { class: 'cost free' }, 'FREE');
  return h('span', { class: 'cost' }, keys.map(k => h('span', { class: `cost-item${have && have[k] < (c as any)[k] ? ' short' : ''}` }, resIcon(k as ResKey), fmt((c as any)[k]))));
}
export function btn(label: Child, onClick: (e: MouseEvent) => void, cls = '', attrs: Record<string, any> = {}) {
  return h('button', { class: `btn ${cls}`, ...attrs, onclick: (e: MouseEvent) => { audio.play('click'); onClick(e); } }, label);
}

let toastN = 0;
export function toast(msg: string, kind: 'info' | 'error' | 'good' = 'info') {
  const box = $('#toasts');
  const el = h('div', { class: `toast ${kind}` }, msg);
  box.appendChild(el);
  if (kind === 'error') audio.play('error');
  const id = ++toastN;
  while (box.children.length > 4) box.firstChild?.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, kind === 'error' ? 3200 : 2600 + (id % 2));
}

export interface Modal { el: HTMLElement; body: HTMLElement; close: () => void }
export function modal(title: Child, content: Child, opts: { wide?: boolean; cls?: string; onClose?: () => void; tabs?: { label: Child; render: () => Child }[]; tab?: number } = {}): Modal {
  const host = $('#modals');
  const body = h('div', { class: 'modal-body' });
  const close = () => { wrap.classList.add('out'); setTimeout(() => wrap.remove(), 180); opts.onClose?.(); };
  const tabsEl = opts.tabs ? h('div', { class: 'tabs' }) : null;
  const card = h('div', { class: `modal ${opts.wide ? 'wide' : ''} ${opts.cls ?? ''}` },
    h('div', { class: 'modal-head' }, h('div', { class: 'modal-title' }, title), btn('✕', close, 'x')),
    tabsEl, body);
  const wrap = h('div', { class: 'modal-wrap', onmousedown: (e: MouseEvent) => { if (e.target === wrap) close(); } }, card);
  host.appendChild(wrap);
  audio.play('open');
  if (opts.tabs && tabsEl) {
    const show = (i: number) => {
      [...tabsEl.children].forEach((c, j) => c.classList.toggle('on', i === j));
      body.innerHTML = '';
      const r = opts.tabs![i].render();
      if (Array.isArray(r)) r.forEach(x => x && body.appendChild(typeof x === 'object' ? x as Node : document.createTextNode(String(x))));
      else if (r) body.appendChild(typeof r === 'object' ? r as Node : document.createTextNode(String(r)));
      (card as any)._tab = i;
    };
    opts.tabs.forEach((t, i) => tabsEl.appendChild(btn(t.label, () => show(i), 'tab')));
    show(opts.tab ?? 0);
    (card as any)._show = show;
  } else {
    const r = content;
    if (Array.isArray(r)) r.forEach(x => x && body.appendChild(typeof x === 'object' ? x as Node : document.createTextNode(String(x))));
    else if (r) body.appendChild(typeof r === 'object' ? r as Node : document.createTextNode(String(r)));
  }
  return { el: card, body, close };
}
export function closeAllModals() { $('#modals').innerHTML = ''; }
export function confirmBox(text: string, yes = 'Confirm'): Promise<boolean> {
  return new Promise(res => {
    let done = false;
    const m = modal('Are you sure?', [h('p', null, text), h('div', { class: 'row end' }, btn('Cancel', () => { done = true; m.close(); res(false); }, 'grey'), btn(yes, () => { done = true; m.close(); res(true); }, 'green'))], { onClose: () => { if (!done) res(false); } });
  });
}
export function promptBox(title: string, label: string, def = ''): Promise<string | null> {
  return new Promise(res => {
    let done = false;
    const inp = h('input', { class: 'input', value: def, maxlength: 40 }) as HTMLInputElement;
    const m = modal(title, [h('label', null, label), inp, h('div', { class: 'row end' }, btn('Cancel', () => { done = true; m.close(); res(null); }, 'grey'), btn('OK', () => { done = true; m.close(); res(inp.value); }, 'green'))], { onClose: () => { if (!done) res(null); } });
    setTimeout(() => inp.focus(), 50);
  });
}
export function bar(frac: number, cls = '') { return h('div', { class: `bar ${cls}` }, h('div', { style: { width: `${Math.max(0, Math.min(1, frac)) * 100}%` } })); }
export function stars(n: number, of = 3) { return h('span', { class: 'stars' }, Array.from({ length: of }, (_, i) => h('i', { class: i < n ? 'on' : '' }, '★'))); }
