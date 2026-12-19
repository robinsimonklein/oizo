// Oizo's service worker (`/sw.js`): the application's shell, kept on the device so that it opens at once, Web Push
// notifications, and the signal that a new version is there.

// The build writes here the application's scripts and styles, with their hashes (`pwa` in `nuxt.config.ts`): this file
// changes with every version, which is how an open page learns that a new one waits.
const FILES = (self.__WB_MANIFEST || []).map(entry => new URL(entry.url, self.location.origin).pathname);

/** A short name for this version, from its files: each version keeps its own caches. */
const VERSION = [...FILES.join('\n')].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) | 0, 0).toString(36);
const ASSETS = `oizo-assets-${VERSION}`;
const SHELL = `oizo-shell-${VERSION}`;
/** The pages of the application are all the same page, rendered in the browser (`routeRules` in `nuxt.config.ts`). */
const SHELL_KEY = '/';

// In development, no file is listed: nothing is kept, everything comes from the server.
const keeping = FILES.length > 0;

/**
 * A page of the application, rendered in the browser. Not a shared link (rendered on the server, for the previews of
 * messaging apps), nor the API or a file.
 */
const isAppPage = url =>
  !url.pathname.startsWith('/s/') &&
  !url.pathname.startsWith('/api/') &&
  !url.pathname.startsWith('/_nuxt/') &&
  !url.pathname.split('/').pop().includes('.');

/** The shell as the server sends it: only a whole page, not a redirection or an error. */
const isShell = response =>
  response.ok &&
  response.type === 'basic' &&
  !response.redirected &&
  (response.headers.get('content-type') || '').startsWith('text/html');

const fetchShell = async () => {
  const response = await fetch(SHELL_KEY, { credentials: 'same-origin' });
  if (isShell(response)) await (await caches.open(SHELL)).put(SHELL_KEY, response);
};

// A new version's files and shell are fetched while the current version is still in use. One file that fails does not
// hold the version back: it is fetched when asked for.
self.addEventListener('install', event => {
  if (!keeping) return;
  event.waitUntil(
    (async () => {
      const assets = await caches.open(ASSETS);
      await Promise.allSettled([...FILES.map(file => assets.add(file)), fetchShell()]);
    })(),
  );
});

// A new worker waits until the page says when to move to the new version (`app/plugins/update.client.ts`).
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

// Once a version takes over, the caches of the others go.
self.addEventListener('activate', event =>
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter(name => name.startsWith('oizo-') && name !== ASSETS && name !== SHELL)
          .map(name => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  ),
);

self.addEventListener('fetch', event => {
  const { request } = event;
  if (!keeping || request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // The version's scripts and styles never change under their name: from the cache, otherwise from the server.
  if (FILES.includes(url.pathname)) {
    event.respondWith(
      (async () => {
        const assets = await caches.open(ASSETS);
        const kept = await assets.match(url.pathname);
        if (kept) return kept;
        const response = await fetch(request);
        if (response.ok) event.waitUntil(assets.put(url.pathname, response.clone()));
        return response;
      })(),
    );
    return;
  }

  // A page of the application: the shell kept on the device at once, and fetched again behind it for the next time.
  // Its data is never kept: the page asks the server for it.
  if (request.mode === 'navigate' && isAppPage(url)) {
    event.respondWith(
      (async () => {
        const shell = await caches.open(SHELL);
        const kept = await shell.match(SHELL_KEY);
        const fresh = fetch(request).then(async response => {
          if (isShell(response)) await shell.put(SHELL_KEY, response.clone());
          return response;
        });
        if (!kept) return fresh;
        event.waitUntil(fresh.catch(() => {}));
        return kept;
      })(),
    );
  }
});

/** A photo is not worth holding a notification back longer than this. */
const IMAGE_TIMEOUT_MS = 5000;

// Safari (iOS, macOS) shows neither `image` nor `icon`: the photo is not even downloaded there.
const showsImages = () => typeof Notification !== 'undefined' && 'image' in Notification.prototype;

/**
 * The photo as a `data:` URL. The images are behind the account's session: the worker fetches them with it, where the
 * browser would load a plain URL on its own, maybe without it. Nothing on failure: the notification goes without.
 */
const loadImage = async path => {
  try {
    const url = new URL(path, self.location.origin);
    // Only the application's own images.
    if (url.origin !== self.location.origin) return undefined;
    const response = await fetch(url, {
      credentials: 'same-origin',
      signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
    });
    const type = response.headers.get('content-type') || '';
    if (!response.ok || !type.startsWith('image/')) return undefined;
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = '';
    for (let index = 0; index < bytes.length; index += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
    }
    return `data:${type};base64,${btoa(binary)}`;
  } catch {
    return undefined;
  }
};

self.addEventListener('push', event => {
  const data = event.data ? event.data.json() : {};
  event.waitUntil(
    (async () => {
      const image = data.image && showsImages() ? await loadImage(data.image) : undefined;
      await self.registration.showNotification(data.title || 'Oizo', {
        body: data.body || '',
        // The bird as large icon and as picture (Android, Windows), otherwise the application's icon.
        icon: image || '/icon-192.png',
        image,
        // Android's status bar only keeps the shape of the badge: a white silhouette on transparency.
        badge: '/badge-96.png',
        tag: data.tag,
        data: { url: data.url || '/' },
      });
    })(),
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => {
      const open = windows.find(client => client.url.startsWith(self.location.origin));
      if (open) return open.focus().then(client => client.navigate(url));
      return self.clients.openWindow(url);
    }),
  );
});
