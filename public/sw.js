/* Rite CRM service worker: lets the app open, and show what was last loaded, without signal.

   - App files (page, code, styles): taken from the network when it answers within 3 seconds,
     so updates reach phones at once; otherwise the copy kept on the phone.
   - Fonts and icons: kept copy first.
   - Data (GET /api/...): from the network, with the last answer kept on the phone for when
     there is no signal. Answers served from the phone carry X-Rite-Saved-At, so the app can say
     how old they are. The app deletes this data when someone logs out.
   - Saves (POST, PATCH, DELETE) always go to the network; the app queues them itself when offline. */

const SHELL = 'rite-shell-v1';
const DATA = 'rite-api';
const SHELL_FILES = ['/', '/app.js', '/app.css', '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png',
  '/fonts/atkinson-hyperlegible-latin-400-normal.woff2', '/fonts/atkinson-hyperlegible-latin-700-normal.woff2',
  '/fonts/barlow-condensed-latin-600-normal.woff2'];
// Files to download, never kept on the phone.
const NO_KEEP = /\.(csv|db|gz)$|^\/api\/(backups\/file|export)\//;
const MAX_DATA = 300;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then((r) => { clearTimeout(t); resolve(r); }, (err) => { clearTimeout(t); reject(err); });
  });
}

async function keepData(req, res) {
  const headers = new Headers(res.headers);
  headers.set('X-Rite-Saved-At', new Date().toISOString());
  const body = await res.clone().arrayBuffer();
  const cache = await caches.open(DATA);
  await cache.put(req, new Response(body, { status: res.status, statusText: res.statusText, headers }));
  const keys = await cache.keys();
  if (keys.length > MAX_DATA) await Promise.all(keys.slice(0, keys.length - MAX_DATA).map((k) => cache.delete(k)));
}

async function data(req) {
  const network = fetch(req).then(async (res) => {
    if (res.ok && (res.headers.get('Content-Type') || '').includes('json')) await keepData(req, res.clone());
    // Logged out or the session ended: nothing kept on the phone should outlive that.
    if (res.status === 401) await caches.delete(DATA);
    return res;
  });
  try {
    return await withTimeout(network, 8000);
  } catch {
    const kept = await caches.match(req, { cacheName: DATA, ignoreVary: true });
    if (kept) return kept;
    return network; // nothing kept: let the app see the real failure
  }
}

async function shell(req, isPage) {
  const network = fetch(req).then(async (res) => {
    if (res.ok) {
      const cache = await caches.open(SHELL);
      await cache.put(isPage ? '/' : req, res.clone());
    }
    return res;
  });
  try {
    return await withTimeout(network, 3000);
  } catch {
    const kept = await caches.match(isPage ? '/' : req, { cacheName: SHELL });
    return kept || network;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) {
    if (NO_KEEP.test(url.pathname)) return;
    e.respondWith(data(req));
    return;
  }
  if (/^\/(fonts|icons)\//.test(url.pathname)) {
    e.respondWith(caches.match(req, { cacheName: SHELL }).then((kept) => kept || fetch(req)));
    return;
  }
  if (req.mode === 'navigate' || ['/', '/index.html', '/app.js', '/app.css', '/manifest.webmanifest'].includes(url.pathname)) {
    e.respondWith(shell(req, req.mode === 'navigate'));
  }
});

// ---------- reminders (push) ----------
self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { body: e.data ? e.data.text() : '' };
  }
  e.waitUntil(
    self.registration.showNotification(d.title || 'Rite CRM', {
      body: d.body || '',
      icon: '/icons/icon-192.png',
      tag: d.tag || undefined,
      renotify: !!d.tag,
      data: { url: typeof d.url === 'string' ? d.url : '/#/' },
    })
  );
});

// Tapping a reminder opens the app at that lead (or focuses it if it's already open).
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data.url, self.location.origin);
  const hash = url.origin === self.location.origin && url.hash.startsWith('#/') ? url.hash : '#/';
  e.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const win = open.find((w) => new URL(w.url).origin === self.location.origin);
      if (win) {
        await win.focus();
        win.postMessage({ go: hash });
        return;
      }
      await self.clients.openWindow('/' + hash);
    })()
  );
});
