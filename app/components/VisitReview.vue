<template>
  <section class="@container" :aria-label="t('review.which')">
    <div class="flex flex-wrap items-center gap-x-2.5 gap-y-2 px-3 py-2.5">
      <!-- One of several species to review: which one, and the way to the others. -->
      <nav v-if="count && count > 1" class="flex shrink-0 items-center" :aria-label="t('visits.toReview')">
        <UButton
          icon="i-ph-caret-left"
          color="neutral"
          variant="ghost"
          size="xs"
          :aria-label="t('review.previous')"
          @click="emit('go', -1)"
        />
        <span class="text-muted px-0.5 text-xs tabular-nums">
          <span class="text-highlighted font-medium">{{ position }}</span> / {{ count }}
        </span>
        <UButton
          icon="i-ph-caret-right"
          color="neutral"
          variant="ghost"
          size="xs"
          :aria-label="t('review.next')"
          @click="emit('go', 1)"
        />
      </nav>

      <!--
        The birds to name, as the model saw them: a click plays the video from the bird's arrival and, among several,
        keeps the answer to that bird alone (a second click gives it back to all of them).
      -->
      <ul v-if="birds.length" class="flex shrink-0 gap-1">
        <li v-for="bird in birds.slice(0, SHOWN)" :key="bird.id">
          <button
            type="button"
            class="block cursor-pointer rounded-md ring-2"
            :class="bird.id === picked?.id ? 'ring-primary' : 'hover:ring-accented ring-transparent'"
            :aria-label="t('visit.playBird')"
            :aria-pressed="birds.length > 1 ? bird.id === picked?.id : undefined"
            @click="pick(bird)"
          >
            <VisitThumbnail :detection-id="bird.hasSnapshot ? bird.id : null" class="size-10!" />
          </button>
        </li>
        <li v-if="birds.length > SHOWN" class="text-muted self-center text-xs tabular-nums">
          +{{ birds.length - SHOWN }}
        </li>
      </ul>

      <!-- The model's species, with a picture to compare the birds with (larger when hovered). -->
      <div class="flex min-w-0 grow basis-40 items-center gap-2">
        <template v-if="current">
          <SpeciesReference
            :species-id="current.id"
            :name="current.name"
            :detection-id="data.referenceId"
            class="size-10!"
          />
        </template>
        <p class="min-w-0 leading-tight">
          <span class="text-highlighted line-clamp-2 font-medium">
            {{ current ? `${current.name}\u00A0?` : t('review.which') }}
          </span>
          <span class="text-muted block truncate text-xs tabular-nums">
            {{ picked ? t('review.oneBird') : t('review.birds', { count: birds.length }) }}
            <template v-if="picked ? picked.score : current?.score">
              · {{ formatPercent((picked ? picked.score : current?.score) ?? 0) }}
            </template>
          </span>
        </p>
      </div>

      <!-- Where the line is narrow (a phone), the buttons take the line under, sharing its width. -->
      <div class="flex flex-wrap items-center gap-1.5 @max-lg:w-full">
        <UButton
          v-if="current"
          :label="t('review.confirm')"
          icon="i-ph-check"
          size="sm"
          class="h-8 max-md:h-11 @max-lg:flex-1 @max-lg:justify-center"
          :loading="saving === current.id"
          :disabled="saving !== undefined"
          @click="save(current.id)"
        >
          <template v-if="shortcuts" #trailing><UKbd value="enter" size="sm" class="max-md:hidden" /></template>
        </UButton>

        <!-- Everything else it may be: the model's other guesses, any species, or no bird at all. -->
        <UPopover v-model:open="more" :content="{ align: 'end' }">
          <UButton
            :label="current ? t('review.other') : t('review.name')"
            trailing-icon="i-ph-caret-down"
            :color="current ? 'neutral' : 'primary'"
            :variant="current ? 'subtle' : 'solid'"
            size="sm"
            class="h-8 max-md:h-11 @max-lg:flex-1 @max-lg:justify-center"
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
                <UIcon v-if="saving === choice.id" name="i-ph-circle-notch" class="text-muted size-4 animate-spin" />
                <UKbd v-else-if="shortcuts" :value="choice.key" size="sm" class="max-md:hidden" />
              </button>
              <USeparator v-if="others.length" class="my-1" />
              <button type="button" :class="ITEM" @click="search">
                <UIcon name="i-ph-magnifying-glass" class="text-dimmed size-4" />
                <span class="grow">{{ t('review.search') }}</span>
                <UKbd v-if="shortcuts" value="/" size="sm" class="max-md:hidden" />
              </button>
              <!-- Removing is for all of them. -->
              <button v-if="!picked" type="button" :class="ITEM" @click="dismiss">
                <UIcon name="i-ph-prohibit" class="text-dimmed size-4" />
                <span class="grow">{{ t('visit.notABird') }}</span>
                <UKbd v-if="shortcuts" value="x" size="sm" class="max-md:hidden" />
              </button>
            </div>
          </template>
        </UPopover>
        <!-- What the page adds: skipping. -->
        <slot />
      </div>

      <SpeciesPicker v-model:open="open" :site-id="siteId" :description="hint" @select="save" />
    </div>
  </section>
</template>

<script setup lang="ts">
// Confirm or correct in one gesture the species of a visit's birds that the model suggested as one species (or could
// not name), in one line under the video so that it stays in view: the birds, the model's species with a picture to
// compare with and its confirmation; the other guesses, the search and "not a bird" wait in a menu. Among several
// birds, one can be answered for alone: taken for the same species, they may not all be. With `shortcuts`, the
// keyboard is enough (Enter, the number of another guess, /, x).
const props = defineProps<{
  /** The visit: its id and site, and its detections to find the birds in. */
  visit: Pick<VisitDetail, 'id' | 'siteId' | 'startedAt' | 'detections' | 'recordings' | 'preRoll'>;
  /** The birds to name: those suggested as this species, or left unnamed. */
  group: VisitSpecies;
  shortcuts?: boolean;
  /** Among the visit's species to review, the place of this one (from 1) and how many they are. */
  position?: number;
  count?: number;
}>();
const emit = defineEmits<{
  /**
   * Answered; `remaining` when it was for one bird and the others are still to name. `visitId`: the visit the answered
   * birds are in now, which may be a neighbor they joined.
   */
  reviewed: [remaining: boolean, visitId: number | null];
  /** Play from this moment, in seconds from the video's asked start (see `videoPosition`). */
  play: [seconds: number];
  /** To the previous (-1) or the next (1) species to review. */
  go: [step: number];
  /** These are no birds. */
  dismiss: [];
}>();

const t = useTranslate();
const toast = useToast();
const { formatPercent } = useFormat();

const ITEM =
  'hover:bg-elevated flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-start text-sm max-md:min-h-11';
// Birds shown; the others are counted.
const SHOWN = 4;
// The model's other guesses offered.
const GUESSES = 3;

const siteId = computed(() => props.visit.siteId);
const more = ref(false);
const open = ref(false);
const hint = computed(() =>
  picked.value
    ? t('visit.correctBird')
    : props.group.name
      ? t('review.whichHintSpecies', { species: props.group.name })
      : t('review.whichHintUnnamed'),
);
const saving = ref<number>();

const birds = computed(() => {
  const { visit, group } = props;
  const start = videoStart(visit);
  return visit.detections
    .filter(
      detection =>
        detection.speciesId === group.id && !detection.reviewed && (group.id !== null || !detection.identifying),
    )
    .map(detection => ({
      id: detection.id,
      hasSnapshot: detection.hasSnapshot,
      score: detection.speciesScore,
      at: videoPosition(visit.recordings, start, Date.parse(detection.startedAt)),
    }));
});

// The bird answered for alone, among several.
const pickedId = ref<string>();
const picked = computed(() =>
  birds.value.length > 1 ? birds.value.find(bird => bird.id === pickedId.value) : undefined,
);
// A bird is played from a little before its arrival: how it came is often what tells it apart.
const LEAD = 2;
const pick = (bird: { id: string; at: number }) => {
  emit('play', Math.max(0, bird.at - LEAD));
  pickedId.value = pickedId.value === bird.id ? undefined : bird.id;
};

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
    const one = picked.value;
    const { visitId } = one
      ? await $fetch<{ visitId: number | null }>(`/api/detections/${one.id}/species`, {
          method: 'PUT',
          body: { speciesId },
        })
      : await $fetch<{ visitId: number | null }>(`/api/visits/${props.visit.id}/species`, {
          method: 'PUT',
          body: { speciesId, from: props.group.id },
        });
    open.value = false;
    more.value = false;
    pickedId.value = undefined;
    emit('reviewed', one !== undefined, visitId);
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
        ...(!picked.value && { x: dismiss }),
        ...Object.fromEntries(others.value.map(choice => [choice.key, () => save(choice.id)])),
      }
    : {},
);
defineShortcuts(shortcutKeys);
</script>
