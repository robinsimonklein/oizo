<template>
  <section v-if="summary" class="border-default space-y-3 rounded-lg border p-4">
    <header class="flex items-baseline justify-between gap-2">
      <h2 class="text-highlighted text-sm font-medium">
        <i18n-t keypath="today.summaryTitle" scope="global" tag="span">
          <template #day><DayLabel :at="days.window.from" lower /></template>
        </i18n-t>
        <span v-if="siteName" class="text-muted font-normal">· {{ siteName }}</span>
      </h2>
      <span v-if="days.window.sun" class="text-muted text-xs">
        <TimeOfDay :at="days.window.from" /> – <TimeOfDay :at="days.window.to" />
      </span>
    </header>

    <div class="flex gap-3">
      <NuxtLink
        v-if="image?.visitId"
        :to="`/visits/${image.visitId}`"
        class="bg-elevated block aspect-square w-24 shrink-0 overflow-hidden rounded-md sm:w-32"
      >
        <img
          :src="`/api/detections/${image.detectionId}/${cropFailed ? 'thumbnail.webp' : 'crop.jpg'}`"
          :alt="t('today.bestImage')"
          class="size-full object-cover"
          @error="cropFailed = true"
        />
      </NuxtLink>
      <p class="text-default text-sm leading-relaxed">{{ tellDay(summary) }}</p>
    </div>
  </section>
</template>

<script setup lang="ts">
const props = defineProps<{ site: Site }>();

const t = useTranslate();
const { tellDay } = useFormat();

const days = computed(() => summaryDays(new Date(), props.site));
// The site's visits from yesterday and today, for comparison.
const since = computed(() => {
  const midnight = new Date(days.value.window.from);
  midnight.setHours(0, 0, 0, 0);
  midnight.setDate(midnight.getDate() - 1);
  return midnight.toISOString();
});

const { data, refresh: refreshStats } = useFetch<StatsData>('/api/stats', {
  key: () => `summary-stats-${props.site.id}`,
  query: { since, site: computed(() => props.site.id) },
  server: false,
});
const { data: best, refresh: refreshImage } = useFetch<{ image: { detectionId: string; visitId: number } | null }>(
  '/api/summary/image',
  {
    key: () => `summary-image-${props.site.id}`,
    query: {
      // `useFetch` unwraps refs in the query, not functions.
      from: computed(() => days.value.window.from.toISOString()),
      to: computed(() => days.value.window.to.toISOString()),
      site: computed(() => props.site.id),
    },
    server: false,
  },
);

const summary = computed(() => (data.value ? summarizeDay(data.value, days.value) : null));
const image = computed(() => (summary.value?.visits ? best.value?.image : null));
// The crop on the bird, Frigate's thumbnail when there is none.
const cropFailed = ref(false);
watch(
  () => image.value?.detectionId,
  () => (cropFailed.value = false),
);
const siteName = computed(() => props.site.name);

useRefresh(() => {
  refreshStats();
  refreshImage();
}, 60_000);
</script>
