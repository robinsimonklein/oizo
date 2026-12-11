<template>
  <div class="space-y-4">
    <UButton
      v-if="site"
      :to="`/s/${token}`"
      :label="t('public.allVisits', { site: site.name })"
      icon="i-lucide-chevron-left"
      color="neutral"
      variant="ghost"
      class="-ms-2.5"
    />

    <div v-if="error" class="py-16 text-center">
      <UIcon name="i-lucide-link-2-off" class="text-dimmed size-10" />
      <h1 class="text-highlighted mt-3 text-xl font-semibold">{{ t('public.notFoundTitle') }}</h1>
      <p class="text-muted mt-1">{{ t('errors.shareNotFound') }}</p>
    </div>

    <PublicVisit
      v-else-if="visit && page"
      :visit="visit"
      :base="base"
      :site="site?.name ?? ''"
      :place-label="page.placeLabel"
      :show-times="page.showTimes"
    />
  </div>
</template>

<script setup lang="ts">
// A visit opened from a site's shared page.
definePageMeta({ auth: false, layout: 'public' });

const t = useTranslate();
const { formatList } = useFormat();
const route = useRoute();
const token = String(route.params.token);
const base = `/api/public/${token}`;

const [{ data: page }, { data: visit, error }] = await Promise.all([
  useFetch<PublicShare>(base, { key: `share:${token}` }),
  useFetch<PublicVisitDetail>(`${base}/visits/${route.params.id}`),
]);
const site = computed(() => (page.value?.kind === 'site' ? page.value.site : null));

const origin = useRequestURL({ xForwardedHost: true, xForwardedProto: true }).origin;
const title = computed(() =>
  visit.value
    ? visitSpeciesLabel(t, formatList, { species: visit.value.species, identifying: false })
    : t('public.notFoundTitle'),
);
useSeoMeta({
  title: () => `${title.value} · Oizo`,
  ogTitle: () => title.value,
  ogDescription: () =>
    visit.value && site.value
      ? t('public.visitDescription', { species: title.value, site: page.value?.placeLabel ?? site.value.name })
      : undefined,
  ogSiteName: 'Oizo',
  ogImage: () =>
    visit.value?.coverId ? `${origin}${base}/detections/${visit.value.coverId}/snapshot.jpg?w=1280&f=jpeg` : undefined,
  twitterCard: () => (visit.value?.coverId ? 'summary_large_image' : 'summary'),
});
</script>
