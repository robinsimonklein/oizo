// Oizo's service worker (`/sw.js`): the application's shell, kept on the device so that it opens at once, Web Push
// notifications, and the signal that a new version is there.
import { ExpirationPlugin } from '@vite-pwa/workbox-swkit/expiration';
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from '@vite-pwa/workbox-swkit/precaching';
import { NavigationRoute, registerRoute } from '@vite-pwa/workbox-swkit/routing';
import { CacheFirst } from '@vite-pwa/workbox-swkit/strategies';

// The build writes here the application's scripts and styles, with their hashes, and its shell (`pwa` in
// `nuxt.config.ts`): this list changes with every version, which is how an open page learns that a new one waits. A new
// worker fetches what changed while the current version is still in use; once it takes over, the rest goes.
const files = self.__WB_MANIFEST;
precacheAndRoute(files);
cleanupOutdatedCaches();

// A page of the application: its shell, from the device. Not a shared link (rendered on the server, for the previews
// of messaging apps), nor the API, the health check or a file. Its data is not the worker's business: the page asks
// the server for it, and keeps the last answers itself (`app/composables/useKeptFetch.ts`). In development, there is no shell in the list: everything comes from the server.
if (files.some(file => file.url === '/')) {
  registerRoute(
    new NavigationRoute(createHandlerBoundToURL('/'), {
      denylist: [/^\/s\//, /^\/api\//, /^\/health$/, /\/[^/]*\.[^/]*$/],
    }),
  );
}

// The largest libraries (the map, the video player), left out of the list: kept once a page has fetched them.
registerRoute(
  ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/_nuxt/on-demand-'),
  new CacheFirst({ cacheName: 'oizo-on-demand', plugins: [new ExpirationPlugin({ maxEntries: 10 })] }),
);

// The interface's texts, one file per language, under an address that changes with them: only the ones read are kept.
registerRoute(
  ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/_i18n/'),
  new CacheFirst({ cacheName: 'oizo-texts', plugins: [new ExpirationPlugin({ maxEntries: 4 })] }),
);

// A new worker waits until the page says when to move to the new version (`app/plugins/update.client.ts`).
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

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

// Apple devices from iOS 18.4 on do not come here: they open the address themselves (`server/utils/push.ts`).
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      try {
        if (open) return await (await open.focus()).navigate(url);
      } catch {
        // A window this worker does not control cannot be moved to another page: a new one opens.
      }
      return self.clients.openWindow(url);
    })(),
  );
});
