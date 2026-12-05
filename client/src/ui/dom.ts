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

/** Short numbers: 12,345 → 12.3K. Rounds down, so 99,999 shows 99.9K and never more than you have. */
export function fmt(n: number): string {
  n = Math.floor(n || 0);
  const cut = (v: number, d: number) => { const p = 10 ** d; return (Math.trunc(v * p + 1e-9) / p).toFixed(d); };
  const a = Math.abs(n);
  if (a >= 1e9) return cut(n / 1e9, a >= 1e10 ? 0 : 1) + 'B';
  if (a >= 1e6) return cut(n / 1e6, a >= 1e7 ? 1 : 2) + 'M';
  if (a >= 1e4) return cut(n / 1e3, a >= 1e5 ? 0 : 1) + 'K';
  return n.toLocaleString('en-US');
}

/** A row of tabs that scrolls sideways: keeps the chosen tab in view and fades the edge while more tabs are hidden. */
export function tabRow(el: HTMLElement) {
  const edge = () => el.classList.toggle('more', el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  el.addEventListener('scroll', edge, { passive: true });
  el.addEventListener('click', e => { const t = (e.target as HTMLElement).closest('.tab'); t?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); });
  new ResizeObserver(edge).observe(el);
  requestAnimationFrame(() => { el.querySelector('.tab.on')?.scrollIntoView({ block: 'nearest', inline: 'center' }); edge(); });
  return el;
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
    tabRow(tabsEl);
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

// ---------------------------------------------------------------- juice: flying icons, count-ups, bounces, confetti
const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Restart a short "bump" bounce on an element (resource bars, star bar, cards). */
export function bump(el: Element | null | undefined) {
  if (!el) return;
  el.classList.remove('bump'); void (el as HTMLElement).offsetWidth; el.classList.add('bump');
}
/** Sends `n` small icons arcing from a screen point into a target element, then bumps the target. */
export function flyIcons(from: { x: number; y: number }, to: Element | null | undefined, make: () => HTMLElement, n = 6, onArrive?: () => void) {
  if (!to || reduced()) { onArrive?.(); return; }
  const r = to.getBoundingClientRect();
  const tx = r.left + Math.min(26, r.width / 2), ty = r.top + r.height / 2;
  let left = n;
  for (let i = 0; i < n; i++) {
    const el = make();
    el.classList.add('fly-icon');
    const jx = (Math.random() - 0.5) * 60, jy = (Math.random() - 0.5) * 40;
    Object.assign(el.style, { left: `${from.x + jx}px`, top: `${from.y + jy}px` });
    document.body.appendChild(el);
    const dx = tx - from.x - jx, dy = ty - from.y - jy;
    const a = el.animate([
      { transform: 'translate(-50%, -50%) scale(0.4)', opacity: 0 },
      { transform: `translate(calc(-50% + ${dx * 0.15}px), calc(-50% + ${dy * 0.15 - 70}px)) scale(1.25)`, opacity: 1, offset: 0.3 },
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.7)`, opacity: 1 },
    ], { duration: 650 + i * 55, delay: i * 35, easing: 'cubic-bezier(.55,0,.75,.4)', fill: 'forwards' });
    a.onfinish = () => { el.remove(); bump(to); if (--left === 0) onArrive?.(); };
  }
}
/** Counts a number up (or down) inside an element. */
export function countUp(el: HTMLElement, from: number, to: number, ms = 900, format: (n: number) => string = fmt) {
  if (reduced() || from === to) { el.textContent = format(to); return; }
  const t0 = performance.now(), token = {};
  (el as any)._anim = token;
  const step = (now: number) => {
    if ((el as any)._anim !== token) return;
    const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    el.textContent = format(from + (to - from) * e);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
/** Shows a number that glides to its new value instead of jumping; bounces `bumpEl` when it goes up. */
export function setNum(el: HTMLElement, v: number, bumpEl?: Element | null) {
  const prev = (el as any)._v as number | undefined;
  (el as any)._v = v;
  if (prev === undefined || Math.floor(prev) === Math.floor(v)) { if (prev === undefined) el.textContent = fmt(v); return; }
  if (v > prev) bump(bumpEl ?? el);
  countUp(el, prev, v, 600);
}
/** A short burst of confetti over the screen. */
export function confetti(n = 90) {
  if (reduced()) return;
  const cols = ['#ffd23f', '#ff4fd8', '#3fe08a', '#3f9cff', '#ff7a3a', '#ffffff'];
  const box = h('div', { class: 'confetti' });
  for (let i = 0; i < n; i++) {
    const p = h('i', { style: { left: `${Math.random() * 100}%`, background: cols[i % cols.length], animationDelay: `${Math.random() * 0.6}s`, animationDuration: `${1.8 + Math.random() * 1.4}s`, transform: `rotate(${Math.random() * 360}deg)` } });
    box.appendChild(p);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 3800);
}
