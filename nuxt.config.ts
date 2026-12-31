import pkg from './package.json' with { type: 'json' };
import { imagetools } from 'vite-imagetools';

/** The service worker in development (`pwa.devOptions`), off unless asked. */
const devServiceWorker = process.env.OIZO_DEV_SERVICE_WORKER === 'true';

/** The weather's icons (`skyDrawing` in `shared/utils/weather.ts`). */
const SKY_ICONS = [
  ...['clear-day', 'clear-night', 'partly-cloudy-day', 'partly-cloudy-night'],
  ...['overcast', 'fog', 'drizzle', 'rain', 'snow', 'thunderstorms'],
].map(name => `meteocons:${name}-fill`);

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  // The demo instance (`pnpm dev:demo`) builds apart, so that it runs next to `pnpm dev`.
  $env: { demo: { buildDir: '.nuxt-demo' } },
  devtools: { enabled: true },
  // Nuxt 5 behaviors enabled early, with Nitro 3 (enabled by the `nitro` dependency).
  future: { compatibilityVersion: 5 },

  modules: ['@nuxt/eslint', '@nuxt/ui', '@nuxt/image', '@nuxtjs/i18n', '@vueuse/nuxt', '@vite-pwa/nuxt'],
  // The installed application's service worker (`/sw.js`, from `service-worker/sw.js`, with Workbox): the build writes
  // in it the list of the application's scripts and styles, and of its shell, which it keeps on the device so that a
  // page opens without waiting for the server; the data always comes from it. The list changes with every version: a
  // page learns from it that a new one is there, and `app/plugins/update.client.ts` chooses when to move to it.
  pwa: {
    // The manifest is a route of the server, in the language of the request (`server/routes/manifest.webmanifest.ts`).
    manifest: false,
    strategies: 'buildSW',
    filename: 'sw.js',
    registerType: 'prompt',
    // The worker is never read from the browser's cache: a new version is seen at once.
    updateViaCache: 'none',
    buildSW: {
      swSrc: 'service-worker/sw.js',
      globPatterns: ['_nuxt/**/*.{js,css,woff2}'],
      // The map and the video player are only fetched when a page needs them (see `vite` below).
      globIgnores: ['_nuxt/on-demand-*'],
    },
    // In development only when asked (`OIZO_DEV_SERVICE_WORKER=true` in `.env`), to try notifications or the move to a
    // new version: the development worker changes with every start of the server, and once registered, it stays in the
    // browser and goes through each of the development server's hundreds of modules.
    devOptions: { enabled: devServiceWorker },
  },
  $development: {
    // Without it, `app/plugins/dev-service-worker.client.ts` removes the worker an earlier run left in the browser.
    runtimeConfig: { public: { devServiceWorker } },
  },
  $production: {
    // The shell: the same page for all the application's pages (see `routeRules`), a new one with every build.
    pwa: { additionalManifestEntries: [{ url: '/', revision: String(Date.now()) }] },
  },
  // The largest libraries, which few pages use (the sites' map, the video player outside Safari), are named apart, so
  // that the service worker does not fetch them ahead with the rest.
  vite: {
    // The sign-in page's prints are resized at build time (`app/utils/prints.ts`).
    plugins: [imagetools()],
    $client: {
      build: {
        rolldownOptions: {
          output: {
            chunkFileNames: chunk =>
              chunk.moduleIds.some(id => /[\\/]node_modules[\\/].*(maplibre-gl|hls\.js)[\\/]/.test(id))
                ? '_nuxt/on-demand-[hash].js'
                : '_nuxt/[hash].js',
          },
        },
      },
    },
  },
  // Interface in English, French, German and Spanish, no route prefix (private application): the language comes from the
  // `oizo-locale` cookie, first guessed from the browser, then aligned with the account's setting (`user.locale`).
  // Messages: `i18n/locales/`, also read by the server (`server/utils/i18n.ts`). Add a language: see README.
  i18n: {
    locales: [
      { code: 'en', language: 'en-GB', name: 'English', file: 'en.json' },
      { code: 'fr', language: 'fr-FR', name: 'Français', file: 'fr.json' },
      { code: 'de', language: 'de-DE', name: 'Deutsch', file: 'de.json' },
      { code: 'es', language: 'es-ES', name: 'Español', file: 'es.json' },
    ],
    defaultLocale: 'en',
    strategy: 'no_prefix',
    detectBrowserLanguage: { useCookie: true, cookieKey: 'oizo-locale', fallbackLocale: 'en' },
  },
  // Every icon the application uses is in its scripts: none appears after its text, and none is asked of Iconify's
  // servers. The scan reads their names in the code; the weather's, put together there, are listed.
  icon: {
    fallbackToApi: false,
    clientBundle: {
      scan: { globInclude: ['app/**/*.{vue,ts}', 'shared/**/*.ts'] },
      icons: SKY_ICONS,
      sizeLimitKb: 512,
    },
  },
  // Images are resized by `/api/detections/…` (behind the session), not by a public `/_ipx`.
  image: {
    provider: 'oizo',
    providers: { oizo: { name: 'oizo', provider: '~/providers/oizo' } },
    screens: { sm: 640, md: 960, lg: 1280 },
  },
  css: ['~/assets/css/main.css'],

  app: {
    head: {
      // A page gives its own title only: the tab reads "<title> · Oizo", or "Oizo" without one.
      titleTemplate: '%s %separator %siteName',
      templateParams: { separator: '·', siteName: 'Oizo' },
      // `viewport-fit=cover`: the tab bar accounts for the iPhone's bottom area.
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
        // Added to the home screen, the application opens without the browser bar (the standard name, and Apple's).
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        // `black-translucent`: the page runs under the status bar, so that the sign-in's print reaches the top of the
        // screen; the other pages keep clear of it with `safe-area-inset-top` (`main.css`, the default layout). iOS
        // keeps the value an icon was added with: changing it takes adding the app to the home screen again.
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
        { name: 'theme-color', content: '#244331' },
        // Private instance: kept out of search engines (with `robots.txt` and the `X-Robots-Tag` header).
        { name: 'robots', content: 'noindex, nofollow' },
      ],
      link: [
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'icon', href: '/favicon.ico', sizes: '32x32' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      ],
    },
  },

  // Private instance: every response (pages, API, files) asks search engines not to index or follow it. No response is
  // sniffed into another type, and no page can be framed by another site.
  // The pages of the application are rendered in the browser: the server sends the same page for all of them, which the
  // service worker keeps and serves at once (`service-worker/sw.js`), and the data follows. Only shared links are
  // rendered on the server, for the previews of messaging apps, which read the page without running it.
  routeRules: {
    '/**': {
      ssr: false,
      headers: {
        'X-Robots-Tag': 'noindex, nofollow',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "frame-ancestors 'none'",
        'X-Frame-Options': 'DENY',
      },
    },
    '/s/**': { ssr: true },
    // System moved into the settings (0.12): old links and bookmarks still lead there.
    '/system': { redirect: '/settings/system' },
    // Each site has its own page in the settings, listed in their menu.
    '/settings/sites': { redirect: '/settings' },
  },

  nitro: {
    // The application's files are also written compressed (gzip, brotli), and served so to browsers that accept it.
    compressPublicAssets: true,
    experimental: { tasks: true },
    // Camera live view (`server/api/cameras/[id]/live.ts`).
    features: { websocket: true },
    // Identification queue, emptied every minute. A build for the end-to-end tests (`E2E_FAST_TASKS=1`) runs these
    // every 5 seconds instead (croner's seconds field), so that the tests do not wait for the next minute.
    // How often each runs is also said by `JOB_MINUTES` (`shared/utils/job.ts`), for the page that lists them.
    scheduledTasks: {
      [process.env.E2E_FAST_TASKS ? '*/5 * * * * *' : '* * * * *']: [
        'identify',
        'notify',
        'media',
        'monitor',
        'sound',
        'night-pause',
      ],
      // What is left in the feeders' seed reserves.
      '2-59/5 * * * *': ['reserve'],
      // Whether something hides a camera's view.
      '*/5 * * * *': ['camera-view'],
      '*/15 * * * *': ['weather'],
      // Local weather stations (Netatmo updates its data every 10 minutes).
      // And the color each usual species keeps on every screen.
      '*/10 * * * *': ['weather-stations', 'species-colors'],
      // Automatic gap between two visits of each site.
      '7 * * * *': ['visit-gap'],
      // Observations deleted on iNaturalist itself, and what its community says of the others.
      '37 * * * *': ['inaturalist', 'inaturalist-reactions'],
      '15 4 * * *': ['purge'],
    },
  },

  runtimeConfig: {
    // Every value below is overridden by an `OIZO_` environment variable (`dbFileName`: `OIZO_DB_FILE_NAME`).
    nitro: { envPrefix: 'OIZO_' },
    // Required root secret (`OIZO_APP_SECRET`, `openssl rand -base64 32`): sessions and stored secrets derive their
    // keys from it (`server/utils/secrets.ts`). In dev, Nuxt generates one.
    appSecret: '',
    public: {
      // Application version (`package.json`), changed with `npm version`.
      version: pkg.version,
    },
    // Overridden by `OIZO_DB_FILE_NAME` (in the Docker image: `/data/db.sqlite`).
    dbFileName: './.data/db.sqlite',
    // Media copied from Frigate (`OIZO_MEDIA_DIR`): next to the database by default, or on another volume.
    mediaDir: '',
    // Cache (model, Nitro cache): `OIZO_CACHE_DIR`, `cache/` next to the database by default.
    cacheDir: '',
    // Optional (`OIZO_AUTH_URL`), see `server/utils/auth.ts`.
    authUrl: '',
    // Optional (`OIZO_TRUSTED_PROXIES`): addresses or CIDR ranges of the reverse proxies in front of Oizo, allowed to
    // name the client in `X-Forwarded-For` (sign-in attempt limit). Empty: the connection's address is used.
    trustedProxies: '',
    // Frigate MQTT broker (`OIZO_MQTT_URL`, `OIZO_MQTT_USERNAME`, `OIZO_MQTT_PASSWORD`).
    mqttUrl: '',
    mqttUsername: '',
    mqttPassword: '',
    mqttTopicPrefix: 'frigate',
    // Read-only Frigate (`OIZO_FRIGATE_READ_ONLY=true`): forces the mode on, whatever the saved setting.
    frigateReadOnly: '',
    // Push notification contact (`OIZO_PUSH_CONTACT`), prefills the setting of the same name.
    pushContact: '',
    // Frigate API (`OIZO_FRIGATE_URL`): history, images and videos.
    frigateUrl: '',
    // Identification model (`OIZO_MODEL_PATH`), used whatever the chosen one; by default `cache/models/birds-<id>.onnx`
    // next to the database.
    modelPath: '',
  },
});
