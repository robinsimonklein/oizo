<template>
  <UAlert
    v-if="unplaced.length"
    v-bind="$attrs"
    color="neutral"
    variant="subtle"
    icon="i-ph-map-pin-line"
    :title="t('sites.noPosition.title', { sites: formatList(unplaced.map(site => site.name)) })"
    :description="t('sites.noPosition.description')"
    :actions="actions"
  />

  <!-- The next site without a position, if any, takes its place in the dialog. -->
  <SitePositionModal
    v-if="isAdmin && current"
    v-model:open="placing"
    :site="current"
    @saved="placing = unplaced.length > 0"
  />
</template>

<script setup lang="ts">
// Two roots (the banner and its dialog): a class given by the page goes to the banner.
defineOptions({ inheritAttrs: false });

// Invites to place the sites in view: weather, sun times and the species of the region need their position (never
// guessed). An administrator places them right here, one after the other, without going through the settings.
const t = useTranslate();
const { formatList } = useFormat();
const { isAdmin } = useUserSession();
const { data: sites } = useSites();
const selected = useSite();

// A remembered site that no longer exists (deleted) counts as "all sites".
const inView = computed(() => {
  const chosen = sites.value.filter(site => site.id === selected.value);
  return chosen.length ? chosen : sites.value;
});
const unplaced = computed(() => inView.value.filter(site => site.latitude === null || site.longitude === null));
const current = computed(() => unplaced.value[0]);

const placing = ref(false);
const actions = computed(() =>
  isAdmin.value
    ? [{ label: t('sites.noPosition.action'), icon: 'i-ph-map-trifold', onClick: () => (placing.value = true) }]
    : [],
);
</script>
