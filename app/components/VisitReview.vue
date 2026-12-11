<template>
  <section class="border-default overflow-hidden rounded-lg border">
    <header class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-4 py-3">
      <h3 class="text-highlighted font-semibold">{{ t('review.which') }}</h3>
      <p class="text-muted text-sm">{{ hint }}</p>
    </header>

    <!-- The model's choices, the likeliest first: one click (or one key) confirms or corrects. -->
    <ol
      v-if="choices.length"
      class="divide-default border-default grid divide-y border-t"
      :class="shortcuts ? 'grid-cols-[auto_minmax(0,1fr)_auto_auto]' : 'grid-cols-[minmax(0,1fr)_auto_auto]'"
    >
      <li v-for="choice in choices" :key="choice.id" class="col-span-full grid grid-cols-subgrid">
        <button
          type="button"
          class="hover:bg-elevated/60 col-span-full grid min-h-12 cursor-pointer grid-cols-subgrid items-center gap-x-3 px-4 py-2 text-start disabled:cursor-default"
          :class="choice.current ? 'bg-muted' : ''"
          :disabled="saving !== undefined"
          @click="save(choice.id)"
        >
          <UKbd v-if="shortcuts" :value="choice.key" size="sm" />
          <span class="min-w-0">
            <span class="block truncate" :class="choice.current ? 'text-highlighted font-semibold' : 'text-default'">
              {{ choice.name }}
            </span>
            <span v-if="choice.score !== null" class="mt-1 flex items-center gap-2 sm:hidden">
              <span class="bg-accented relative h-1 w-20 rounded-full">
                <span
                  class="absolute inset-y-0 start-0 rounded-full"
                  :class="choice.current ? 'bg-inverted' : 'bg-(--ui-text-dimmed)'"
                  :style="{ width: `${choice.score * 100}%` }"
                />
              </span>
              <span class="text-muted text-xs tabular-nums">{{ formatPercent(choice.score) }}</span>
            </span>
          </span>
          <span class="hidden items-center gap-3 sm:flex">
            <span class="bg-accented relative h-1 w-28 rounded-full">
              <span
                v-if="choice.score !== null"
                class="absolute inset-y-0 start-0 rounded-full"
                :class="choice.current ? 'bg-inverted' : 'bg-(--ui-text-dimmed)'"
                :style="{ width: `${choice.score * 100}%` }"
              />
            </span>
            <span class="text-muted w-10 text-end text-sm tabular-nums">
              {{ choice.score !== null ? formatPercent(choice.score) : '' }}
            </span>
          </span>
          <span class="flex justify-end">
            <!-- Drawn as a button: the whole line is the button. -->
            <span
              v-if="choice.current"
              class="bg-inverted text-inverted inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-sm font-medium"
            >
              <UIcon v-if="saving === choice.id" name="i-lucide-loader-circle" class="size-4 animate-spin" />
              <UIcon v-else name="i-lucide-check" class="size-4" />
              {{ t('review.confirm') }}
            </span>
            <UIcon
              v-else-if="saving === choice.id"
              name="i-lucide-loader-circle"
              class="text-muted size-4 animate-spin"
            />
          </span>
        </button>
      </li>
    </ol>

    <footer class="border-default flex items-center justify-between gap-2 border-t px-2 py-1.5">
      <SpeciesPicker v-model:open="open" :site-id="siteId" :description="hint" @select="save">
        <UButton
          :label="group.id ? t('review.other') : t('review.name')"
          icon="i-lucide-search"
          color="neutral"
          variant="ghost"
          size="sm"
        >
          <template v-if="shortcuts" #trailing><UKbd value="/" size="sm" /></template>
        </UButton>
      </SpeciesPicker>
      <UButton
        v-if="dismissable"
        :label="t('visit.notABird')"
        color="neutral"
        variant="ghost"
        size="sm"
        class="text-muted"
        @click="emit('dismiss')"
      />
    </footer>
  </section>
</template>

<script setup lang="ts">
// Confirm or correct in one gesture the species of a visit's birds that the model suggested as one species (or could
// not name): the model's species, one of its other guesses, or the search. With `shortcuts`, the keyboard is enough
// (Enter, the number of a choice, /).
const props = defineProps<{
  visitId: number;
  siteId: number;
  /** The birds to name: those suggested as this species, or left unnamed. */
  group: VisitSpecies;
  shortcuts?: boolean;
  dismissable?: boolean;
}>();
const emit = defineEmits<{ reviewed: []; dismiss: [] }>();

const t = useTranslate();
const toast = useToast();
const { formatPercent } = useFormat();
const open = ref(false);
const hint = computed(() =>
  props.group.name ? t('review.whichHintSpecies', { species: props.group.name }) : t('review.whichHintUnnamed'),
);
const saving = ref<number>();

const { data: suggestions } = useFetch<{ id: number; name: string; score: number | null }[]>(
  () => `/api/visits/${props.visitId}/suggestions`,
  { query: computed(() => (props.group.id ? { from: props.group.id } : {})), server: false, default: () => [] },
);

// Three choices at most, the model's species included.
const CHOICES = 3;

const choices = computed(() => {
  const { id, name, score, reviewed } = props.group;
  const current = id && name && !reviewed ? [{ id, name, score, current: true, key: 'enter' }] : [];
  const others = suggestions.value.slice(0, CHOICES - current.length).map((suggestion, index) => ({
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
