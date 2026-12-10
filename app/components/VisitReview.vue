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

      <SpeciesPicker v-model:open="open" :site-id="visit.siteId" @select="save">
        <UButton
          :label="visit.species ? t('review.other') : t('review.name')"
          icon="i-lucide-search"
          color="neutral"
          variant="ghost"
          size="sm"
        >
          <template v-if="shortcuts" #trailing><UKbd value="/" size="sm" /></template>
        </UButton>
      </SpeciesPicker>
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
