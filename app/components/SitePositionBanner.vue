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

  <ResponsiveModal
    v-if="isAdmin && current"
    v-model:open="placing"
    :title="t('sites.placeModal.title', { site: current.name })"
    :description="t('sites.placeModal.description')"
  >
    <template #body>
      <SitePositionFields
        :key="current.id"
        v-model:latitude="latitude"
        v-model:longitude="longitude"
        :others="placedSites(sites)"
      />
    </template>
    <template #footer="{ sheet }">
      <UButton
        :label="t('common.cancel')"
        color="neutral"
        :variant="sheet ? 'soft' : 'ghost'"
        :class="{ 'ms-auto': !sheet }"
        v-bind="sheet ? SHEET_BUTTON : {}"
        @click="placing = false"
      />
      <UButton
        :label="t('common.save')"
        :disabled="!position"
        loading-auto
        v-bind="sheet ? SHEET_BUTTON : {}"
        @click="save"
      />
    </template>
  </ResponsiveModal>
</template>

<script setup lang="ts">
// Two roots (the banner and its dialog): a class given by the page goes to the banner.
defineOptions({ inheritAttrs: false });

// Invites to place the sites in view: weather, sun times and the species of the region need their position (never
// guessed). An administrator places them right here, one after the other, without going through the settings.
const t = useTranslate();
const toast = useToast();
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
const latitude = ref('');
const longitude = ref('');
const position = computed(() => parsePosition(String(latitude.value), String(longitude.value)));
watch(
  () => current.value?.id,
  () => {
    latitude.value = '';
    longitude.value = '';
  },
);

const actions = computed(() =>
  isAdmin.value
    ? [{ label: t('sites.noPosition.action'), icon: 'i-ph-map-trifold', onClick: () => (placing.value = true) }]
    : [],
);

const save = async () => {
  const site = current.value;
  if (!site || !position.value) return;
  try {
    const saved = await $fetch<{ speciesError: string | null }>(`/api/sites/${site.id}`, {
      method: 'PUT',
      body: { name: site.name, type: site.type, ...position.value },
    });
    if (saved.speciesError) toast.add({ title: saved.speciesError, color: 'warning' });
    else toast.add({ title: t('sites.placeModal.saved', { site: site.name }), color: 'success' });
    // Weather, sun times and species depend on it: everything shown is asked again.
    await refreshNuxtData();
    // The next site without a position, if any, takes its place in the dialog.
    if (!unplaced.value.length) placing.value = false;
  } catch (failure) {
    toast.add({
      title: (failure as { data?: { message?: string } }).data?.message ?? t('common.error'),
      color: 'error',
    });
  }
};
</script>
