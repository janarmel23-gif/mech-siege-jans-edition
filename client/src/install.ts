// Installing the game as an app (phone home screen, PC Start menu / dock) and fullscreen.
// Chrome, Edge, Samsung Internet and Android browsers fire `beforeinstallprompt`, which we keep
// and replay from our own "Install app" button. Safari on iPhone/iPad has no such event, so
// there we show the Share → "Add to Home Screen" steps instead.
import { h, btn, toast, modal } from './ui/dom.ts';

type PromptEvent = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let deferred: PromptEvent | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach(f => f());

const ua = navigator.userAgent;
export const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isTouch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || (navigator as any).standalone === true;

/** True when we can offer some way to install: a native prompt, or iOS instructions. */
export const canInstall = () => !isStandalone() && (!!deferred || isIOS);
export const onInstallChange = (f: () => void) => { listeners.add(f); return () => listeners.delete(f); };

window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e as PromptEvent; changed(); });
window.addEventListener('appinstalled', () => { deferred = null; changed(); toast('Mech Siege: Jans Edition installed! Launch it from your home screen or apps.', 'good'); });

export async function promptInstall() {
  if (isStandalone()) { toast('You are already playing the installed app.'); return; }
  if (deferred) {
    const ev = deferred; deferred = null;
    await ev.prompt();
    await ev.userChoice.catch(() => null);
    changed();
    return;
  }
  installHelp();
}

/** Steps for browsers without an install prompt (Safari, Firefox) or when the prompt was used up. */
export function installHelp() {
  const steps: [string, string][] = isIOS
    ? [['1', 'Tap the Share button ⬆️ in Safari\'s toolbar.'], ['2', 'Scroll down and tap "Add to Home Screen" ➕.'], ['3', 'Tap "Add". Mech Siege: Jans Edition appears on your home screen and opens full screen.']]
    : /Android/i.test(ua)
      ? [['1', 'Open the browser menu ⋮.'], ['2', 'Tap "Install app" or "Add to Home screen".'], ['3', 'Confirm. The game opens like a normal app.']]
      : [['1', 'In Chrome or Edge, click the install icon ⊕ at the right end of the address bar.'], ['2', 'Or open the menu ⋮ → "Cast, save and share" → "Install page as app" (Chrome) or "Apps" → "Install this site as an app" (Edge).'], ['3', 'Mech Siege: Jans Edition gets its own window, Start menu / Dock entry and desktop shortcut.']];
  modal('📲 Install Mech Siege: Jans Edition', [
    h('p', null, 'Install the game to play it full screen, start it from your home screen or desktop, and open it even with a weak connection.'),
    h('div', { class: 'install-steps' }, steps.map(([n, t]) => h('div', { class: 'install-step' }, h('b', null, n), h('span', null, t)))),
    h('p', { class: 'muted small' }, 'Playing still needs an internet connection to reach the game server: your village and battles are saved there.'),
  ]);
}

// ------------------------------------------------------------ fullscreen
export const fullscreenSupported = () => !!(document.documentElement.requestFullscreen || (document.documentElement as any).webkitRequestFullscreen);
export const isFullscreen = () => !!(document.fullscreenElement || (document as any).webkitFullscreenElement);
export async function toggleFullscreen() {
  try {
    if (isFullscreen()) await (document.exitFullscreen?.() ?? (document as any).webkitExitFullscreen?.());
    else {
      const el: any = document.documentElement;
      await (el.requestFullscreen?.({ navigationUI: 'hide' }) ?? el.webkitRequestFullscreen?.());
      // no orientation lock: the game follows however the player holds the device
    }
  } catch { toast('Fullscreen is not available in this browser'); }
}

/** Small button rows reused on the login screen and in Settings. */
export function installButtons(): HTMLElement {
  const wrap = h('div', { class: 'row install-row' });
  const render = () => {
    wrap.replaceChildren();
    if (canInstall()) wrap.appendChild(btn('📲 Install app', () => promptInstall(), 'purple'));
    else if (!isStandalone()) wrap.appendChild(btn('📲 How to install', () => installHelp(), ''));
    if (fullscreenSupported() && !isIOS) wrap.appendChild(btn(isFullscreen() ? '🗗 Exit fullscreen' : '⛶ Fullscreen', () => toggleFullscreen(), ''));
  };
  render();
  for (const r of [...rows.keys()]) if (!r.isConnected) rows.delete(r); // panels re-render often: forget old rows
  rows.set(wrap, render);
  return wrap;
}
// rows currently on screen, refreshed when install or fullscreen state changes
const rows = new Map<HTMLElement, () => void>();
const refreshRows = () => { for (const [el, render] of rows) el.isConnected ? render() : rows.delete(el); };
onInstallChange(refreshRows);
document.addEventListener('fullscreenchange', refreshRows);
document.addEventListener('webkitfullscreenchange', refreshRows);

// ------------------------------------------------------------ service worker
export function registerServiceWorker() {
  const env = (import.meta as any).env;
  if (!env?.PROD || !('serviceWorker' in navigator)) return;
  if (!window.isSecureContext) return; // service workers need https (or localhost)
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(env.BASE_URL + 'sw.js', { scope: env.BASE_URL }).then(reg => {
      // a new version was deployed: it activates on the next launch; tell the player once it is ready
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw?.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) toast('A game update is ready. It loads the next time you open the game.', 'good');
        });
      });
    }).catch(err => console.warn('[sw] registration failed', err));
  });
}
