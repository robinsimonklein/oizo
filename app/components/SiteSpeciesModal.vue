<template>
  <ResponsiveModal v-model:open="open" :title="t('sites.speciesModal.title', { site: site.name })">
    <template #description>
      <i18n-t v-if="site.speciesFetchedAt" keypath="sites.speciesModal.fromGbif" scope="global" tag="span">
        <template #date><ShortDay :at="site.speciesFetchedAt" /></template>
      </i18n-t>
      <template v-else>{{ t('sites.speciesModal.noPositionList') }}</template>
    </template>
    <template #body>
      <div class="space-y-3">
        <div class="flex gap-2">
          <UInput
            v-model="search"
            icon="i-ph-magnifying-glass"
            :placeholder="t('sites.speciesModal.search')"
            class="grow"
          />
          <UButton
            v-if="site.latitude !== null"
            icon="i-ph-arrows-clockwise"
            color="neutral"
            variant="outline"
            :aria-label="t('sites.speciesModal.refresh')"
            loading-auto
            @click="refreshFromGbif"
          />
        </div>
        <USwitch v-model="onlyAllowed" :label="t('sites.speciesModal.onlyAllowed')" />

        <UAlert v-if="error" color="error" variant="subtle" :title="t('sites.speciesModal.loadFailed')" />
        <ul v-else class="divide-default divide-y">
          <li v-for="item in shown" :key="item.id" class="flex items-center gap-3 py-2">
            <UCheckbox
              :model-value="item.allowed"
              :aria-label="item.name"
              @update:model-value="toggle(item, $event === true)"
            />
            <div class="min-w-0 grow">
              <p class="text-highlighted truncate text-sm">{{ item.name }}</p>
              <p class="text-muted truncate text-xs">
                <i>{{ item.scientificName }}</i>
                <template v-if="item.occurrences">
                  · {{ t('sites.speciesModal.observations', { count: item.occurrences }) }}</template
                >
              </p>
            </div>
            <UBadge v-if="item.choice" :label="t('sites.speciesModal.manual')" color="neutral" variant="subtle" />
          </li>
          <li v-if="!shown.length" class="text-muted py-2 text-sm">{{ t('sites.speciesModal.none') }}</li>
        </ul>
      </div>
    </template>
  </ResponsiveModal>
</template>

<script setup lang="ts">
// The species the model can suggest on a site: observed nearby according to GBIF, or ticked by hand.
const props = defineProps<{ site: Site }>();
const emit = defineEmits<{ changed: [] }>();
const open = defineModel<boolean>('open', { default: false });

const t = useTranslate();
const toast = useToast();
const { data, error, refresh } = useFetch<SiteSpecies[]>(() => `/api/sites/${props.site.id}/species`, {
  server: false,
  immediate: false,
  default: () => [],
});
watch(open, value => value && refresh(), { immediate: true });

const search = ref('');
const onlyAllowed = ref(true);
const shown = computed(() => {
  const query = normalizeSearch(search.value.trim());
  return data.value.filter(
    item =>
      (!onlyAllowed.value || item.allowed || query) &&
      (!query || normalizeSearch(`${item.name} ${item.scientificName ?? ''}`).includes(query)),
  );
});

const fail = (failure: unknown) => {
  const message = (failure as { data?: { message?: string } }).data?.message;
  toast.add({ title: message ?? t('common.error'), color: 'error' });
};

const toggle = async (item: SiteSpecies, allowed: boolean) => {
  try {
    await $fetch(`/api/sites/${props.site.id}/species`, { method: 'PUT', body: { speciesId: item.id, allowed } });
    await refresh();
    emit('changed');
  } catch (failure) {
    fail(failure);
  }
};

const refreshFromGbif = async () => {
  try {
    await $fetch(`/api/sites/${props.site.id}/species/refresh`, { method: 'POST' });
    await refresh();
    emit('changed');
  } catch (failure) {
    fail(failure);
  }
};
</script>
