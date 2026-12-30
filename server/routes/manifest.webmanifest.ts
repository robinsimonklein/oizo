import { defineHandler } from 'nitro/h3';
import { INTL_LOCALES } from '../../shared/utils/locale';

/** The web app manifest, whose description is in the language of the request. */
export default defineHandler(event => {
  const locale = requestLocale(event);
  const t = translator(locale);
  event.res.headers.set('content-type', 'application/manifest+json');
  event.res.headers.set('cache-control', 'no-cache');

  return {
    name: 'Oizo',
    short_name: 'Oizo',
    description: t('app.description'),
    lang: INTL_LOCALES[locale],
    // What browsers deduce from `start_url` without them: the applications already installed stay the same.
    id: '/',
    scope: '/',
    start_url: '/',
    display: 'standalone',
    background_color: '#244331',
    theme_color: '#244331',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
    ],
  };
});
