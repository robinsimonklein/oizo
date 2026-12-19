/**
 * The tags that messaging apps and social networks read to preview a shared link (Open Graph, X cards), and the page's
 * title. Rendered on the server: they read the page without running it. `base` is the link's API (`/api/public/<token>`).
 * Without a preview (link unavailable), only the title.
 */
export const useSharePreview = (base: string, preview: MaybeRefOrGetter<SharePreview | null>) => {
  const t = useTranslate();
  const { locale } = useI18n();
  const route = useRoute();
  const { origin } = useRequestURL({ xForwardedHost: true, xForwardedProto: true });

  const current = computed(() => toValue(preview));
  // Announced with its size, so that platforms lay out the large card before fetching it. The application's icon where
  // there is no bird to show: the preview is never bare.
  const image = computed(() => {
    const value = current.value;
    if (!value) return undefined;
    return value.imageId
      ? {
          url: `${origin}${base}/detections/${encodeURIComponent(value.imageId)}/preview.jpg`,
          type: 'image/jpeg' as const,
          ...PREVIEW_IMAGE,
          alt: value.imageAlt,
        }
      : { url: `${origin}/icon-512.png`, type: 'image/png' as const, width: 512, height: 512, alt: 'Oizo' };
  });

  useSeoMeta({
    title: () => `${current.value?.title ?? t('public.notFoundTitle')} · Oizo`,
    description: () => current.value?.description,
    ogTitle: () => current.value?.title,
    ogDescription: () => current.value?.description,
    ogSiteName: 'Oizo',
    ogType: 'website',
    ogUrl: () => current.value && `${origin}${route.path}`,
    ogLocale: () => INTL_LOCALES[locale.value as Locale].replace('-', '_'),
    ogImage: () => image.value,
    // X still needs it for a large image, whatever unhead says of it; the rest it reads from Open Graph.
    twitterCard: () => (current.value?.imageId ? 'summary_large_image' : 'summary'),
  });
};
