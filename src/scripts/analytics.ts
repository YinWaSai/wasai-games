import { ANALYTICS } from '../config/analytics.js';

function startAnalytics() {
  const canonicalHost = document.querySelector<HTMLElement>('[data-analytics-host]')?.dataset.analyticsHost;
  if (!canonicalHost) return;
  if (![canonicalHost, ...ANALYTICS.additionalProductionHosts].includes(location.hostname)) return;
  const path = location.pathname;
  if (path !== '/' && path !== '/about/' && !/^\/game\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.test(path)) return;
  if (navigator.doNotTrack === '1' || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return;

  let visitor: string = crypto.randomUUID();
  try {
    const saved = localStorage.getItem(ANALYTICS.storageKey);
    if (saved && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved)) visitor = saved;
    else localStorage.setItem(ANALYTICS.storageKey, visitor);
  } catch { /* Private browsing may prevent persistence; this visit can still be counted. */ }

  let referrer = '';
  try {
    const previous = new URL(document.referrer);
    if (previous.hostname !== location.hostname) referrer = previous.hostname;
  } catch { /* A direct visit has no referrer. */ }
  const ua = navigator.userAgent;
  const device = /iPad|Tablet|Android(?!.*Mobile)/i.test(ua) ? 'tablet' : /Mobi|iPhone|iPod/i.test(ua) ? 'mobile' : 'desktop';

  function send(type: 'pageview' | 'download', slug?: string) {
    try {
      const body = JSON.stringify({ id: crypto.randomUUID(), type, path, visitor, referrer, device, ...(slug ? { slug } : {}) });
      if (navigator.sendBeacon?.(ANALYTICS.endpoint, new Blob([body], { type: 'application/json' }))) return;
      void fetch(ANALYTICS.endpoint, {
        method: 'POST', body, headers: { 'Content-Type': 'application/json' },
        keepalive: true, credentials: 'omit', mode: 'same-origin',
      }).catch(() => {});
    } catch { /* Statistics must never block navigation or downloading. */ }
  }

  let viewed = false;
  function pageview() {
    if (viewed || document.visibilityState !== 'visible') return;
    viewed = true;
    send('pageview');
  }
  pageview();
  document.addEventListener('visibilitychange', pageview);
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) { viewed = false; pageview(); }
  });

  const downloadClick = (event: MouseEvent) => {
    if (event.type === 'auxclick' ? event.button !== 1 : event.button !== 0) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[data-analytics-download]') : null;
    if (link?.dataset.analyticsDownload) send('download', link.dataset.analyticsDownload);
  };
  document.addEventListener('click', downloadClick);
  document.addEventListener('auxclick', downloadClick);
}

startAnalytics();
