<template>
  <div v-if="error" class="py-16 text-center">
    <UIcon name="i-lucide-link-2-off" class="text-dimmed size-10" />
    <h1 class="text-highlighted mt-3 text-xl font-semibold">{{ t('public.notFoundTitle') }}</h1>
    <p class="text-muted mt-1">{{ t('errors.shareNotFound') }}</p>
  </div>

  <PublicVisit
    v-else-if="page?.kind === 'visit'"
    :visit="page.visit"
    :base="base"
    :site="page.site"
    :place-label="page.placeLabel"
    :show-times="page.showTimes"
  />

  <div v-else-if="page?.kind === 'site'" class="space-y-6">
    <div>
      <h1 class="text-highlighted text-2xl font-semibold">{{ page.site.name }}</h1>
      <p class="text-muted flex items-center gap-1.5 text-sm">
        <UIcon :name="page.site.type === 'nestbox' ? 'i-lucide-house' : 'i-lucide-bird'" class="size-4" />
        {{ t(`sites.types.${page.site.type}`) }}
        <template v-if="page.placeLabel">
          · <UIcon name="i-lucide-map-pin" class="size-4" /> {{ page.placeLabel }}
        </template>
      </p>
    </div>

    <StatTiles :tiles="tiles" />

    <section v-if="page.site.live" class="space-y-2">
      <h2 class="text-muted flex items-center gap-1.5 text-xs font-medium">
        <span class="bg-error size-2 animate-pulse rounded-full" />
        {{ t('public.live') }}
      </h2>
      <div class="bg-muted border-default relative aspect-video overflow-hidden rounded-lg border">
        <img
          v-if="!liveFailed"
          :src="`${base}/live.jpg?t=${liveTick}`"
          alt=""
          class="size-full object-cover"
          @error="liveFailed = true"
        />
        <p v-else class="text-muted flex size-full items-center justify-center text-sm">
          {{ t('public.liveUnavailable') }}
        </p>
      </div>
    </section>

    <section v-if="page.site.species.length" class="space-y-2">
      <h2 class="text-muted text-xs font-medium">{{ t('public.seenSpecies') }}</h2>
      <ul class="grid grid-cols-3 gap-3 sm:grid-cols-4">
        <li v-for="species in page.site.species" :key="species.id" class="space-y-1">
          <VisitThumbnail :detection-id="species.coverId" :base="base" fill />
          <p class="text-highlighted truncate text-sm font-medium">{{ species.name }}</p>
          <p class="text-muted text-xs">{{ t('summary.visits', { count: species.visits }) }}</p>
        </li>
      </ul>
    </section>

    <section v-if="page.site.visits.length" class="space-y-2">
      <h2 class="text-muted text-xs font-medium">{{ t('public.latestVisits') }}</h2>
      <ul class="divide-default border-default divide-y overflow-hidden rounded-lg border">
        <li v-for="visit in page.site.visits" :key="visit.id">
          <ULink
            :to="`/s/${token}/visits/${visit.id}`"
            class="hover:bg-muted flex items-center gap-3 rounded-none p-3 -outline-offset-3"
          >
            <VisitThumbnails :covers="visit.species.map(item => item.coverId)" :fallback="visit.coverId" :base="base" />
            <div class="min-w-0 grow">
              <p class="text-highlighted truncate text-sm font-medium">
                <VisitSpeciesNames :species="visit.species" :identifying="false" />
              </p>
              <p class="text-muted text-sm tabular-nums">
                <DayLabel :at="visit.startedAt" />
                <template v-if="page.showTimes"> · <TimeOfDay :at="visit.startedAt" /></template>
              </p>
            </div>
            <UBadge v-if="visit.inProgress" :label="t('visits.inProgress')" variant="subtle" />
          </ULink>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
definePageMeta({ auth: false, layout: 'public' });

const t = useTranslate();
const route = useRoute();
const token = String(route.params.token);
const base = `/api/public/${token}`;

// Rendered on the server: link previews (messaging apps, websites) read the page's title and image.
const { data: page, error } = await useFetch<PublicShare>(base, { key: `share:${token}` });

const { formatList, formatShortDay } = useFormat();
const tiles = computed(() => {
  if (page.value?.kind !== 'site') return [];
  const { totals } = page.value.site;
  return [
    { label: t('public.visits'), value: totals.visits },
    { label: t('public.species'), value: totals.species },
    { label: t('public.since'), value: totals.firstVisitAt ? formatShortDay(totals.firstVisitAt) : undefined },
  ];
});

// The camera's image, renewed every 10 seconds while the page is visible.
const liveTick = ref(Date.now());
const liveFailed = ref(false);
useIntervalFn(() => {
  if (document.visibilityState === 'visible') liveTick.value = Date.now();
}, 10_000);

const origin = useRequestURL({ xForwardedHost: true, xForwardedProto: true }).origin;
const preview = computed(() => {
  const value = page.value;
  if (!value) return { title: t('public.notFoundTitle'), description: undefined, image: undefined };
  if (value.kind === 'visit') {
    const species = visitSpeciesLabel(t, formatList, { species: value.visit.species, identifying: false });
    return {
      title: species,
      description: t('public.visitDescription', { species, site: value.placeLabel ?? value.site }),
      image: value.visit.coverId,
    };
  }
  return {
    title: value.site.name,
    description: t('public.siteDescription', { site: value.placeLabel ?? value.site.name }),
    image: value.site.species[0]?.coverId ?? null,
  };
});

useSeoMeta({
  title: () => `${preview.value.title} · Oizo`,
  ogTitle: () => preview.value.title,
  ogDescription: () => preview.value.description,
  description: () => preview.value.description,
  ogSiteName: 'Oizo',
  ogType: 'website',
  ogImage: () =>
    preview.value.image ? `${origin}${base}/detections/${preview.value.image}/snapshot.jpg?w=1280&f=jpeg` : undefined,
  twitterCard: () => (preview.value.image ? 'summary_large_image' : 'summary'),
});
</script>
