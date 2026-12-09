<template>
  <div class="space-y-2">
    <div class="flex flex-wrap gap-2">
      <UButton
        v-if="visit.speciesId && !visit.reviewed"
        :label="t('review.confirm')"
        icon="i-lucide-check"
        :color="shortcuts ? 'primary' : 'neutral'"
        :variant="shortcuts ? 'solid' : 'subtle'"
        size="sm"
        :loading="saving === visit.speciesId"
        @click="save(visit.speciesId)"
      >
        <template v-if="shortcuts" #trailing><UKbd value="enter" size="sm" /></template>
      </UButton>

      <UModal v-model:open="open" :title="t('review.which')" :description="t('review.whichHint')">
        <UButton
          :label="visit.species ? t('review.other') : t('review.name')"
          icon="i-lucide-search"
          color="neutral"
          variant="ghost"
          size="sm"
        >
          <template v-if="shortcuts" #trailing><UKbd value="/" size="sm" /></template>
        </UButton>

        <template #body>
          <UCommandPalette
            :groups="groups"
            :fuse="{ resultLimit: 40, fuseOptions: { ignoreDiacritics: true, keys: ['label', 'suffix'] } }"
            :loading="status === 'pending'"
            :placeholder="t('review.search')"
            class="h-80"
          />
        </template>
      </UModal>
    </div>

    <!-- The likely species: one key press is enough to correct. -->
    <div v-if="suggestions.length" class="flex flex-wrap items-center gap-2">
      <span class="text-muted text-sm">{{ t(visit.species ? 'review.rather' : 'review.maybe') }}</span>
      <UButton
        v-for="(suggestion, index) in suggestions"
        :key="suggestion.id"
        :label="suggestion.name"
        color="neutral"
        variant="outline"
        size="sm"
        :loading="saving === suggestion.id"
        @click="save(suggestion.id)"
      >
        <template v-if="shortcuts" #trailing><UKbd :value="String(index + 1)" size="sm" /></template>
      </UButton>
    </div>
  </div>
</template>

<script setup lang="ts">
// Confirm or correct a visit's species in one gesture: the button, a suggested species, or the search. With
// `shortcuts`, the keyboard is enough (Enter, 1 to 4, /).
const props = defineProps<{ visit: Visit; shortcuts?: boolean }>();
const emit = defineEmits<{ reviewed: [] }>();

const t = useTranslate();
const toast = useToast();
const open = ref(false);
const saving = ref<number>();

const { data: suggestions } = useFetch<{ id: number; name: string }[]>(
  () => `/api/visits/${props.visit.id}/suggestions`,
  { server: false, default: () => [] },
);

// Loaded on first open only.
const {
  data: catalog,
  status,
  execute,
} = useFetch('/api/catalog', {
  query: { site: () => props.visit.siteId },
  server: false,
  immediate: false,
  default: () => [],
});
watch(open, value => value && status.value === 'idle' && execute());

const save = async (speciesId: number) => {
  if (saving.value) return;
  saving.value = speciesId;
  try {
    await $fetch(`/api/visits/${props.visit.id}/species`, { method: 'PUT', body: { speciesId } });
    open.value = false;
    emit('reviewed');
  } catch {
    toast.add({ title: t('review.saveFailed'), color: 'error' });
  } finally {
    saving.value = undefined;
  }
};

const toItem = ({ id, name, scientificName }: { id: number; name: string; scientificName: string | null }) => ({
  label: name,
  suffix: scientificName ?? undefined,
  onSelect: () => save(id),
});
// First the species expected on the site, then all the others.
const groups = computed(() => [
  { id: 'local', label: t('review.onSite'), items: catalog.value.filter(item => item.local).map(toItem) },
  { id: 'other', label: t('review.otherSpecies'), items: catalog.value.filter(item => !item.local).map(toItem) },
]);

const shortcutKeys = computed(() =>
  props.shortcuts && !open.value
    ? {
        enter: () => props.visit.speciesId && !props.visit.reviewed && save(props.visit.speciesId),
        '/': () => (open.value = true),
        ...Object.fromEntries(
          suggestions.value.map((suggestion, index) => [String(index + 1), () => save(suggestion.id)]),
        ),
      }
    : {},
);
defineShortcuts(shortcutKeys);
</script>
