<template>
  <div v-if="error" class="py-16 text-center">
    <UIcon name="i-ph-link-break" class="text-dimmed size-10" />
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

  <div v-else-if="page?.kind === 'site'" class="space-y-8">
    <header>
      <h1 class="text-highlighted text-2xl font-semibold tracking-tight">{{ page.site.name }}</h1>
      <p class="text-muted mt-1 flex items-center gap-1.5 text-sm">
        <UIcon :name="page.site.type === 'nestbox' ? 'i-ph-house' : 'i-ph-bird'" class="size-4" />
        {{ t(`sites.types.${page.site.type}`) }}
        <template v-if="page.placeLabel">
          · <UIcon name="i-ph-map-pin" class="size-4" /> {{ page.placeLabel }}
        </template>
      </p>
      <KeyFigures :figures="figures" class="mt-4" />
    </header>

    <section v-if="page.site.live" class="space-y-3">
      <h2 class="text-highlighted flex items-center gap-2 text-sm font-medium">
        <span class="bg-error size-2 animate-pulse rounded-full" />
        {{ t('public.live') }}
      </h2>
      <div class="bg-muted relative aspect-video overflow-hidden rounded-lg">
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

    <section v-if="page.site.species.length" class="space-y-3">
      <h2 class="text-highlighted text-sm font-medium">{{ t('public.seenSpecies') }}</h2>
      <ul class="grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-x-4 gap-y-6">
        <li v-for="species in page.site.species" :key="species.id">
          <SpeciesPortrait
            :id="species.id"
            :name="species.name"
            :cover-id="species.coverId"
            :rarity="species.rarity"
            :base="base"
          >
            {{ t('summary.visits', { count: species.visits }) }}
          </SpeciesPortrait>
        </li>
      </ul>
    </section>

    <!-- The latest visits day by day, as on the visits page of the application. -->
    <section v-if="days.length" class="space-y-3">
      <h2 class="text-highlighted text-sm font-medium">{{ t('public.latestVisits') }}</h2>
      <div class="space-y-6">
        <section v-for="day in days" :key="day.key" class="space-y-1">
          <header class="flex items-baseline justify-between gap-2 px-1">
            <h3 class="text-muted text-sm"><DayLabel :at="day.visits[0]!.startedAt" /></h3>
            <p class="text-muted text-xs tabular-nums">
              {{ t('summary.visits', { count: day.visits.length }) }}
              <template v-if="day.species"> · {{ t('summary.species', { count: day.species }) }}</template>
            </p>
          </header>
          <!-- Hours only where the link shows times. -->
          <DayStrip v-if="page.showTimes" :visits="day.visits" class="px-1 pt-1 pb-2" />
          <ul class="-mx-1">
            <template v-for="row in day.rows" :key="row.visit.id">
              <li
                v-if="row.quiet"
                class="text-dimmed flex items-center gap-2 py-1 ps-16 pe-2 text-xs tabular-nums"
                aria-hidden="true"
              >
                <span class="h-px grow bg-(--ui-border)" />{{ row.quiet }}<span class="h-px grow bg-(--ui-border)" />
              </li>
              <li>
                <VisitRow
                  :visit="row.visit"
                  :to="`/s/${token}/visits/${row.visit.id}`"
                  :base="base"
                  :times="page.showTimes"
                />
              </li>
            </template>
          </ul>
        </section>
      </div>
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
const figures = computed(() => {
  if (page.value?.kind !== 'site') return [];
  const { totals } = page.value.site;
  return [
    { label: t('public.visits'), value: totals.visits },
    { label: t('public.species'), value: totals.species },
    { label: t('public.since'), value: totals.firstVisitAt ? formatShortDay(totals.firstVisitAt) : undefined },
  ];
});

// The latest visits day by day, with how many species each day saw among them, and, where the link shows times, the
// hour or more without any bird before a visit.
const QUIET = 60;
const { formatGap } = useFormat();
const days = computed(() => {
  if (page.value?.kind !== 'site') return [];
  const groups: {
    key: string;
    visits: PublicVisit[];
    species: number;
    rows: { visit: PublicVisit; quiet?: string }[];
  }[] = [];
  for (const visit of page.value.site.visits) {
    // The day in the browser's time zone.
    const key = new Date(visit.startedAt).toDateString();
    if (groups.at(-1)?.key !== key) groups.push({ key, visits: [], species: 0, rows: [] });
    const group = groups.at(-1)!;
    const newer = group.visits.at(-1);
    const minutes =
      page.value.showTimes && newer && visit.endedAt
        ? (Date.parse(newer.startedAt) - Date.parse(visit.endedAt)) / 60_000
        : 0;
    group.rows.push({
      visit,
      quiet: minutes >= QUIET ? t('visits.quiet', { gap: formatGap(Math.round(minutes)) }) : undefined,
    });
    group.visits.push(visit);
  }
  for (const group of groups)
    group.species = new Set(group.visits.flatMap(visit => visit.species.map(item => item.name))).size;
  return groups;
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
