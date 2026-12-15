<template>
  <div class="space-y-4">
    <UButton
      v-if="site"
      :to="`/s/${token}`"
      :label="t('public.allVisits', { site: site.name })"
      icon="i-ph-caret-left"
      color="neutral"
      variant="ghost"
      class="-ms-2.5"
    />

    <div v-if="error" class="py-16 text-center">
      <UIcon name="i-ph-link-break" class="text-dimmed size-10" />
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
const route = useRoute();
const token = String(route.params.token);
const base = `/api/public/${token}`;

const [{ data: page }, { data: visit, error }] = await Promise.all([
  useFetch<PublicShare>(base, { key: `share:${token}` }),
  useFetch<PublicVisitDetail>(`${base}/visits/${route.params.id}`),
]);
const site = computed(() => (page.value?.kind === 'site' ? page.value.site : null));

// What a link's preview says of the page: the visit, from its site's link.
const { locale } = useI18n();
useSharePreview(base, () => {
  const value = page.value;
  if (!visit.value || !value) return null;
  return visitPreview(locale.value as Locale, t, {
    visit: visit.value,
    site: value.kind === 'site' ? value.site.name : value.site,
    placeLabel: value.placeLabel,
  });
});
</script>
