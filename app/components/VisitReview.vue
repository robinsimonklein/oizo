<template>
  <section class="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5" :aria-label="t('review.which')">
    <!-- The birds to name, as the model saw them: a click plays the video from the bird's arrival. -->
    <ul v-if="birds.length" class="flex shrink-0 gap-1">
      <li v-for="bird in birds.slice(0, SHOWN)" :key="bird.id">
        <button
          type="button"
          class="hover:ring-accented block cursor-pointer rounded-md ring-2 ring-transparent"
          :aria-label="t('visit.playBird')"
          @click="emit('play', bird.at)"
        >
          <VisitThumbnail :detection-id="bird.hasSnapshot ? bird.id : null" class="size-10!" />
        </button>
      </li>
      <li v-if="birds.length > SHOWN" class="text-muted self-center ps-1 text-xs tabular-nums">
        +{{ birds.length - SHOWN }}
      </li>
    </ul>

    <!-- The model's species, with a picture to compare the birds with (larger when hovered). -->
    <div class="flex min-w-0 grow items-center gap-2">
      <template v-if="current">
        <UIcon name="i-lucide-arrow-right" class="text-dimmed size-4 shrink-0" />
        <SpeciesReference
          :species-id="current.id"
          :name="current.name"
          :detection-id="data.referenceId"
          class="size-10!"
        />
      </template>
      <p class="min-w-0 leading-tight">
        <span class="text-highlighted block truncate font-medium">
          {{ current ? `${current.name} ?` : t('review.which') }}
        </span>
        <span class="text-muted text-xs tabular-nums">
          {{ t('review.birds', { count: birds.length }) }}
          <template v-if="current?.score"> · {{ formatPercent(current.score) }}</template>
        </span>
      </p>
    </div>

    <div class="flex flex-wrap items-center gap-1.5">
      <UButton
        v-if="current"
        :label="t('review.confirm')"
        icon="i-lucide-check"
        size="sm"
        :loading="saving === current.id"
        :disabled="saving !== undefined"
        @click="save(current.id)"
      >
        <template v-if="shortcuts" #trailing><UKbd value="enter" size="sm" /></template>
      </UButton>

      <!-- Everything else it may be: the model's other guesses, any species, or no bird at all. -->
      <UPopover v-model:open="more" :content="{ align: 'end' }">
        <UButton
          :label="current ? t('review.other') : t('review.name')"
          trailing-icon="i-lucide-chevron-down"
          :color="current ? 'neutral' : 'primary'"
          :variant="current ? 'subtle' : 'solid'"
          size="sm"
        />
        <template #content>
          <div class="w-72 max-w-[calc(100vw-2rem)] p-1">
            <button
              v-for="choice in others"
              :key="choice.id"
              type="button"
              class="hover:bg-elevated flex w-full cursor-pointer items-center gap-2.5 rounded-md p-1.5 text-start text-sm disabled:cursor-default"
              :disabled="saving !== undefined"
              @click="save(choice.id)"
            >
              <SpeciesReference
                :species-id="choice.id"
                :name="choice.name"
                :detection-id="choice.referenceId"
                class="size-10!"
              />
              <span class="min-w-0 grow">
                <span class="block truncate">{{ choice.name }}</span>
                <span v-if="choice.score !== null" class="text-muted text-xs tabular-nums">
                  {{ formatPercent(choice.score) }}
                </span>
              </span>
              <UIcon v-if="saving === choice.id" name="i-lucide-loader-circle" class="text-muted size-4 animate-spin" />
              <UKbd v-else-if="shortcuts" :value="choice.key" size="sm" />
            </button>
            <USeparator v-if="others.length" class="my-1" />
            <button type="button" :class="ITEM" @click="search">
              <UIcon name="i-lucide-search" class="text-dimmed size-4" />
              <span class="grow">{{ t('review.search') }}</span>
              <UKbd v-if="shortcuts" value="/" size="sm" />
            </button>
            <button type="button" :class="ITEM" @click="dismiss">
              <UIcon name="i-lucide-ban" class="text-dimmed size-4" />
              <span class="grow">{{ t('visit.notABird') }}</span>
              <UKbd v-if="shortcuts" value="x" size="sm" />
            </button>
          </div>
        </template>
      </UPopover>
      <!-- What the page adds: skipping. -->
      <slot />
    </div>

    <SpeciesPicker v-model:open="open" :site-id="siteId" :description="hint" @select="save" />
  </section>
</template>

<script setup lang="ts">
// Confirm or correct in one gesture the species of a visit's birds that the model suggested as one species (or could
// not name), in one line under the video so that it stays in view: the birds, the model's species with a picture to
// compare with and its confirmation; the other guesses, the search and "not a bird" wait in a menu. With `shortcuts`,
// the keyboard is enough (Enter, the number of another guess, /, x).
const props = defineProps<{
  /** The visit: its id and site, and its detections to find the birds in. */
  visit: Pick<VisitDetail, 'id' | 'siteId' | 'startedAt' | 'detections' | 'recordings'>;
  /** The birds to name: those suggested as this species, or left unnamed. */
  group: VisitSpecies;
  shortcuts?: boolean;
}>();
const emit = defineEmits<{
  reviewed: [];
  /** Play from this moment, in seconds from the video's asked start (see `videoPosition`). */
  play: [seconds: number];
  /** These are no birds. */
  dismiss: [];
}>();

const t = useTranslate();
const toast = useToast();
const { formatPercent } = useFormat();

const ITEM =
  'hover:bg-elevated flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-start text-sm';
// Birds shown; the others are counted.
const SHOWN = 3;
// The model's other guesses offered.
const GUESSES = 3;

const siteId = computed(() => props.visit.siteId);
const more = ref(false);
const open = ref(false);
const hint = computed(() =>
  props.group.name ? t('review.whichHintSpecies', { species: props.group.name }) : t('review.whichHintUnnamed'),
);
const saving = ref<number>();

const birds = computed(() => {
  const { visit, group } = props;
  const start = Date.parse(visit.startedAt);
  return visit.detections
    .filter(detection => detection.speciesId === group.id && (group.id !== null || !detection.identifying))
    .map(detection => ({
      id: detection.id,
      hasSnapshot: detection.hasSnapshot,
      at: videoPosition(visit.recordings, start, Date.parse(detection.startedAt)),
    }));
});

const { data } = useFetch<ReviewChoices>(() => `/api/visits/${props.visit.id}/suggestions`, {
  query: computed(() => (props.group.id ? { from: props.group.id } : {})),
  server: false,
  default: () => ({ referenceId: null, suggestions: [] }),
});

/** The model's species, to confirm. */
const current = computed(() => {
  const { id, name, score, reviewed } = props.group;
  return id && name && !reviewed ? { id, name, score } : undefined;
});
const others = computed(() =>
  data.value.suggestions.slice(0, GUESSES).map((suggestion, index) => ({ ...suggestion, key: String(index + 1) })),
);

const save = async (speciesId: number) => {
  if (saving.value) return;
  saving.value = speciesId;
  try {
    await $fetch(`/api/visits/${props.visit.id}/species`, {
      method: 'PUT',
      body: { speciesId, from: props.group.id },
    });
    open.value = false;
    more.value = false;
    emit('reviewed');
  } catch {
    toast.add({ title: t('review.saveFailed'), color: 'error' });
  } finally {
    saving.value = undefined;
  }
};

const search = () => {
  more.value = false;
  open.value = true;
};
const dismiss = () => {
  more.value = false;
  emit('dismiss');
};

const shortcutKeys = computed(() =>
  props.shortcuts && !open.value
    ? {
        enter: () => current.value && save(current.value.id),
        '/': search,
        x: dismiss,
        ...Object.fromEntries(others.value.map(choice => [choice.key, () => save(choice.id)])),
      }
    : {},
);
defineShortcuts(shortcutKeys);
</script>
