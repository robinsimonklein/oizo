<template>
  <ResponsiveModal
    v-model:open="open"
    :title="t('sites.placeModal.title', { site: site.name })"
    :description="t('sites.placeModal.description')"
  >
    <template #body>
      <SitePositionFields
        :key="site.id"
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
        @click="open = false"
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
// Places a site on the map without going through the settings, for an administrator. Once `saved`, the page closes it
// or gives it the next site.
const props = defineProps<{ site: Site }>();
const emit = defineEmits<{ saved: [] }>();
const open = defineModel<boolean>('open', { required: true });

const t = useTranslate();
const toast = useToast();
const { data: sites } = useSites();

const latitude = ref('');
const longitude = ref('');
const position = computed(() => parsePosition(String(latitude.value), String(longitude.value)));
watch(
  () => props.site.id,
  () => {
    latitude.value = '';
    longitude.value = '';
  },
);

const save = async () => {
  if (!position.value) return;
  const { id, name, type } = props.site;
  try {
    const saved = await $fetch<{ speciesError: string | null }>(`/api/sites/${id}`, {
      method: 'PUT',
      body: { name, type, ...position.value },
    });
    if (saved.speciesError) toast.add({ title: saved.speciesError, color: 'warning' });
    else toast.add({ title: t('sites.placeModal.saved', { site: name }), color: 'success' });
    // Weather, sun times and species depend on it: everything shown is asked again.
    await refreshNuxtData();
    emit('saved');
  } catch (failure) {
    toast.add({
      title: errorText(failure) ?? t('common.error'),
      color: 'error',
    });
  }
};
</script>
