<template>
  <UAlert
    v-if="unplaced.length"
    color="warning"
    variant="subtle"
    icon="i-lucide-map-pin-off"
    :title="t('sites.noPosition.title')"
    :description="t('sites.noPosition.description', { sites: unplaced.map(site => site.name).join(', ') })"
    :actions="actions"
  />
</template>

<script setup lang="ts">
// Reminds the administrator that weather and sun times need the position of the sites in view (never guessed).
const t = useTranslate();
const { isAdmin } = useUserSession();
const { data: sites } = useSites();
const selected = useSite();

// A remembered site that no longer exists (deleted) counts as "all sites".
const inView = computed(() => {
  const chosen = sites.value.filter(site => site.id === selected.value);
  return chosen.length ? chosen : sites.value;
});
const unplaced = computed(() => inView.value.filter(site => site.latitude === null || site.longitude === null));
const actions = computed(() =>
  isAdmin.value
    ? [
        {
          label: t('sites.noPosition.action'),
          to: '/settings/sites',
          color: 'warning' as const,
          variant: 'solid' as const,
        },
      ]
    : [],
);
</script>
