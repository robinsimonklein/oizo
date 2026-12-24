<template>
  <!-- The palette brings its own margins: the body adds none around it. -->
  <UModal v-model:open="open" :title="t('review.which')" :description="description" :ui="{ body: 'p-0 sm:p-0' }">
    <slot />

    <template #body>
      <UCommandPalette
        :groups="groups"
        :fuse="{ resultLimit: 40, fuseOptions: { ignoreDiacritics: true, keys: ['label', 'suffix'] } }"
        :loading="status === 'pending'"
        :placeholder="t('review.search')"
        :ui="{ item: 'items-center' }"
        class="h-96 max-h-[60dvh]"
      >
        <!-- A photo of each species, to compare the bird with before picking (larger when hovered or tapped). -->
        <template #item-leading="{ item }">
          <!-- Keyed by species: a line reused for another species must not show the previous photo while loading. -->
          <SpeciesPhoto
            :key="item.speciesId"
            :species-id="item.speciesId"
            :name="item.label ?? ''"
            :photo="item.photo"
          />
        </template>
      </UCommandPalette>
    </template>
  </UModal>
</template>

<script setup lang="ts">
// Search for a species among the whole catalog, those expected on the site first.
const props = defineProps<{ siteId: number; /** Whose species it sets. */ description?: string }>();
const emit = defineEmits<{ select: [speciesId: number] }>();
const open = defineModel<boolean>('open', { default: false });

const t = useTranslate();

// Loaded on first open only.
const {
  data: catalog,
  status,
  execute,
} = useFetch('/api/catalog', {
  query: { site: computed(() => props.siteId) },
  server: false,
  immediate: false,
  default: () => [],
});
watch(open, value => value && status.value === 'idle' && execute(), { immediate: true });

type CatalogItem = { id: number; name: string; scientificName: string | null; photo: boolean };
const toItem = ({ id, name, scientificName, photo }: CatalogItem) => ({
  speciesId: id,
  photo,
  label: name,
  suffix: scientificName ?? undefined,
  onSelect: () => emit('select', id),
});
const groups = computed(() => [
  { id: 'local', label: t('review.onSite'), items: catalog.value.filter(item => item.local).map(toItem) },
  { id: 'other', label: t('review.otherSpecies'), items: catalog.value.filter(item => !item.local).map(toItem) },
]);
</script>
