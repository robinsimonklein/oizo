<template>
  <section class="space-y-3">
    <header class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <h3 class="text-highlighted font-semibold">{{ t('review.which') }}</h3>
      <p class="text-muted text-sm">{{ t('review.birds', { count: birds.length }) }}</p>
    </header>

    <!-- The birds to name, as the model saw them: a click plays the video from the bird's arrival. -->
    <ul v-if="birds.length" class="flex gap-2 overflow-x-auto">
      <li v-for="bird in birds" :key="bird.id" class="shrink-0">
        <button
          type="button"
          class="hover:ring-accented block cursor-pointer rounded-md ring-2 ring-transparent"
          :aria-label="t('visit.playBird')"
          @click="emit('play', bird)"
        >
          <VisitThumbnail :detection-id="bird.hasSnapshot ? bird.id : null" class="size-24!" />
        </button>
      </li>
    </ul>

    <!-- The model's choices, the likeliest first, each with a picture to compare with: one click (or one key). -->
    <ol v-if="choices.length" class="divide-default border-default divide-y overflow-hidden rounded-lg border">
      <li v-for="choice in choices" :key="choice.id">
        <button
          type="button"
          class="hover:bg-elevated/60 flex min-h-12 w-full cursor-pointer items-center gap-3 px-3 py-2 text-start disabled:cursor-default"
          :class="choice.current ? 'bg-muted' : ''"
          :disabled="saving !== undefined"
          @click="save(choice.id)"
        >
          <UKbd v-if="shortcuts" :value="choice.key" size="sm" />
          <SpeciesReference :species-id="choice.id" :name="choice.name" :detection-id="choice.referenceId" />
          <span class="min-w-0 grow">
            <span class="block truncate" :class="choice.current ? 'text-highlighted font-semibold' : 'text-default'">
              {{ choice.name }}
            </span>
            <span v-if="choice.score !== null" class="mt-1 flex items-center gap-2">
              <span class="bg-accented relative h-1 w-24 rounded-full">
                <span
                  class="absolute inset-y-0 start-0 rounded-full"
                  :class="choice.current ? 'bg-inverted' : 'bg-(--ui-text-dimmed)'"
                  :style="{ width: `${choice.score * 100}%` }"
                />
              </span>
              <span class="text-muted text-xs tabular-nums">{{ formatPercent(choice.score) }}</span>
            </span>
          </span>
          <!-- Drawn as a button: the whole line is the button. -->
          <span
            v-if="choice.current"
            class="bg-inverted text-inverted inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium"
          >
            <UIcon v-if="saving === choice.id" name="i-lucide-loader-circle" class="size-4 animate-spin" />
            <UIcon v-else name="i-lucide-check" class="size-4" />
            {{ t('review.confirm') }}
          </span>
          <UIcon
            v-else-if="saving === choice.id"
            name="i-lucide-loader-circle"
            class="text-muted size-4 shrink-0 animate-spin"
          />
        </button>
      </li>
    </ol>

    <footer class="flex flex-wrap items-center justify-between gap-2">
      <SpeciesPicker v-model:open="open" :site-id="siteId" :description="hint" @select="save">
        <UButton
          :label="group.id ? t('review.other') : t('review.name')"
          icon="i-lucide-search"
          color="neutral"
          variant="subtle"
          size="sm"
        >
          <template v-if="shortcuts" #trailing><UKbd value="/" size="sm" /></template>
        </UButton>
      </SpeciesPicker>
      <!-- What the page adds: skipping, "not a bird". -->
      <slot />
    </footer>
  </section>
</template>

<script setup lang="ts">
// Confirm or correct in one gesture the species of a visit's birds that the model suggested as one species (or could
// not name): the birds themselves, then the model's species, its other guesses and the search, each species with a
// picture to compare with. With `shortcuts`, the keyboard is enough (Enter, the number of a choice, /).
const props = defineProps<{
  visitId: number;
  siteId: number;
  /** The birds to name: those suggested as this species, or left unnamed. */
  group: VisitSpecies;
  /** Those birds, one per detection. */
  birds: { id: string; hasSnapshot: boolean; at: number }[];
  shortcuts?: boolean;
}>();
const emit = defineEmits<{ reviewed: []; play: [bird: { id: string; at: number }] }>();

const t = useTranslate();
const toast = useToast();
const { formatPercent } = useFormat();
const open = ref(false);
const hint = computed(() =>
  props.group.name ? t('review.whichHintSpecies', { species: props.group.name }) : t('review.whichHintUnnamed'),
);
const saving = ref<number>();

const { data } = useFetch<ReviewChoices>(() => `/api/visits/${props.visitId}/suggestions`, {
  query: computed(() => (props.group.id ? { from: props.group.id } : {})),
  server: false,
  default: () => ({ referenceId: null, suggestions: [] }),
});

// Three choices at most, the model's species included.
const CHOICES = 3;

const choices = computed(() => {
  const { id, name, score, reviewed } = props.group;
  const current =
    id && name && !reviewed
      ? [{ id, name, score, referenceId: data.value.referenceId, current: true, key: 'enter' }]
      : [];
  const others = data.value.suggestions.slice(0, CHOICES - current.length).map((suggestion, index) => ({
    ...suggestion,
    current: false,
    key: String(index + 1),
  }));
  return [...current, ...others];
});

const save = async (speciesId: number) => {
  if (saving.value) return;
  saving.value = speciesId;
  try {
    await $fetch(`/api/visits/${props.visitId}/species`, {
      method: 'PUT',
      body: { speciesId, from: props.group.id },
    });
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
        enter: () => props.group.id && !props.group.reviewed && save(props.group.id),
        '/': () => (open.value = true),
        ...Object.fromEntries(
          choices.value.filter(choice => !choice.current).map(choice => [choice.key, () => save(choice.id)]),
        ),
      }
    : {},
);
defineShortcuts(shortcutKeys);
</script>
