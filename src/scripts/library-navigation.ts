import { LIBRARY_NAVIGATION as config } from '../config/navigation.js';

type Context = {
  version: 1;
  url: string;
  target: string;
  y: number;
  width: number;
  card: string;
  cardTop: number;
  historyLength: number;
  nativeBack: boolean;
  savedAt: number;
};

const isHome = location.pathname === '/';
const isDestination = (path: string) => path === '/request/' || /^\/game\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.test(path);

function homeUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4096) return null;
  try {
    const source = new URL(value, location.origin);
    if (source.origin !== location.origin || source.pathname !== '/') return null;
    const safe = new URL('/', location.origin);
    for (const key of ['q', 'tag']) {
      const text = source.searchParams.get(key);
      if (text) safe.searchParams.set(key, text);
    }
    if (source.hash === '#all') safe.hash = '#all';
    return safe.pathname + safe.search + safe.hash;
  } catch { return null; }
}

function context(value: unknown): Context | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Context;
  const url = homeUrl(item.url);
  if (item.version !== 1 || !url || typeof item.target !== 'string' || !isDestination(item.target) ||
      !Number.isFinite(item.y) || item.y < 0 || !Number.isFinite(item.width) || item.width <= 0 ||
      typeof item.card !== 'string' || (item.card !== '' && !/^\/game\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.test(item.card)) ||
      !Number.isFinite(item.cardTop) || !Number.isSafeInteger(item.historyLength) || item.historyLength < 1 ||
      typeof item.nativeBack !== 'boolean' || !Number.isFinite(item.savedAt) ||
      Date.now() - item.savedAt > config.maxAgeMs || item.savedAt > Date.now() + 60000) return null;
  return { ...item, url };
}

function read(key: string): Context | null {
  try {
    const value = sessionStorage.getItem(key);
    return value && value.length < 16000 ? context(JSON.parse(value)) : null;
  } catch { return null; }
}

function write(key: string, value: Context): boolean {
  try { sessionStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

function referenceHome(): string | null {
  return document.referrer ? homeUrl(document.referrer) : null;
}

function historyContext(): Context | null {
  try { return context(history.state?.[config.historyKey]); } catch { return null; }
}

function cardViewportTop(card: HTMLElement): number {
  // Layout offsets exclude the card's hover animation.
  let top = 0;
  for (let element: HTMLElement | null = card; element; element = element.offsetParent as HTMLElement | null) {
    top += element.offsetTop;
  }
  return top - scrollY;
}

let current: Context | null = null;
if (isDestination(location.pathname)) {
  const previous = historyContext();
  const saved = history.length > 1 ? read(config.storageKey) : null;
  if (previous?.target === location.pathname) current = previous;
  else if (saved?.target === location.pathname) {
    const referrer = referenceHome();
    current = {
      ...saved,
      nativeBack: saved.nativeBack && !!referrer && referrer.split('#')[0] === saved.url.split('#')[0] && history.length === saved.historyLength + 1,
    };
    try { history.replaceState({ ...history.state, [config.historyKey]: current }, ''); } catch { /* Navigation still works. */ }
  }
}

// Only ordinary in-tab navigation changes this tab's return context.
document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
  if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;

  if (link.hasAttribute('data-library-back')) {
    // Native history restoration can miss after reloads or a BFCache eviction.
    // Queue the same explicit fallback for both ways of returning home.
    const queued = current && write(config.restoreKey, { ...current, savedAt: Date.now() });
    if (current?.nativeBack || (!current && referenceHome() && history.length > 1)) {
      event.preventDefault();
      history.back();
    } else if (current && queued) {
      event.preventDefault();
      location.assign(current.url);
    }
    return;
  }

  let destination: URL;
  try { destination = new URL(link.href, location.href); } catch { return; }
  if (destination.origin !== location.origin || !isDestination(destination.pathname)) return;
  if (isHome) {
    const card = link.closest<HTMLElement>('#grid [data-card]');
    const url = homeUrl(location.href);
    if (!url) return;
    write(config.storageKey, {
      version: 1, url, target: destination.pathname, y: scrollY, width: innerWidth,
      card: card ? destination.pathname : '', cardTop: card ? cardViewportTop(card) : 0,
      historyLength: history.length, nativeBack: true, savedAt: Date.now(),
    });
  } else if (current) {
    write(config.storageKey, { ...current, target: destination.pathname, nativeBack: false });
  }
});

// A real safe homepage link remains available for modified clicks and fallbacks.
if (current) {
  document.querySelectorAll<HTMLAnchorElement>('a[data-library-back]').forEach((link) => { link.href = current!.url; });
}

if (isHome) {
  const restore = () => {
    // BFCache keeps this module alive, so consume a fresh request on every show.
    const pending = read(config.restoreKey);
    try { sessionStorage.removeItem(config.restoreKey); } catch { /* Storage can be blocked. */ }
    if (pending && Date.now() - pending.savedAt < 30000 && homeUrl(location.href) === pending.url) {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        let top = pending.y;
        if (pending.card) {
          const link = Array.from(document.querySelectorAll<HTMLAnchorElement>('#grid [data-card] a[href]'))
            .find((item) => new URL(item.href).pathname === pending.card && item.getClientRects().length > 0);
          const card = link?.closest<HTMLElement>('[data-card]');
          if (card) {
            const headerBottom = document.querySelector('.site-header')?.getBoundingClientRect().bottom ?? 0;
            const offset = innerWidth === pending.width ? pending.cardTop : Math.max(pending.cardTop, headerBottom + 20);
            top = scrollY + cardViewportTop(card) - offset;
          }
        }
        const maximum = Math.max(0, document.documentElement.scrollHeight - innerHeight);
        top = Math.max(0, Math.min(top, maximum));
        if (Math.abs(scrollY - top) > 1) window.scrollTo({ top, left: 0, behavior: 'instant' });
      }));
    }
  };
  window.addEventListener('pageshow', restore);
  if (document.readyState === 'complete') restore();
}
