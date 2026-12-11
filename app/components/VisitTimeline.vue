<template>
  <section class="divide-default border-default divide-y border-t" :aria-label="t('visit.passages')">
    <div
      v-for="row in rows"
      :key="row.key"
      :class="
        row.key === opened ? 'bg-muted/50' : row.passages.some(passage => passage.playing) ? 'bg-elevated/50' : ''
      "
    >
      <div class="flex min-w-0 items-center gap-2.5 px-3 pt-2.5">
        <VisitThumbnail :base="base" :detection-id="row.coverId" class="size-8!" />
        <p class="flex min-w-0 grow items-baseline gap-1.5 text-sm">
          <span class="size-2 shrink-0 self-center rounded-full" :style="{ background: row.color }" />
          <ULink
            v-if="row.group?.id && !base"
            :to="`/species/${row.group.id}`"
            class="text-highlighted truncate font-medium"
          >
            {{ row.group.name }}
          </ULink>
          <span v-else-if="row.group?.name" class="text-highlighted truncate font-medium">{{ row.group.name }}</span>
          <span v-else class="truncate font-medium" :class="row.group ? 'text-muted' : 'shimmer'">
            {{ t(row.group ? 'visit.unknownSpecies' : 'visit.identifying') }}
          </span>
          <span v-if="row.group && row.group.birds > 1" class="text-muted shrink-0">×{{ row.group.birds }}</span>
          <span class="text-muted shrink-0 text-xs tabular-nums max-sm:hidden">
            <!-- Only said when it tells more than the headcount: a bird that came back. -->
            <template v-if="row.passages.length !== (row.group?.birds ?? 1)">
              {{ t('visit.passageCount', { count: row.passages.length }) }}
              <template v-if="row.group?.score"> · </template>
            </template>
            <template v-if="row.group?.score">{{ formatPercent(row.group.score) }}</template>
          </span>
        </p>
        <UButton
          v-if="row.group?.toReview && editable && !visit.identifying"
          :label="t('review.open')"
          color="warning"
          variant="subtle"
          size="xs"
          data-review
          :aria-pressed="row.key === opened"
          @click="toggle(row)"
        />
        <UBadge
          v-else-if="row.group?.toReview"
          :label="t('visits.toReview')"
          color="warning"
          variant="subtle"
          size="sm"
        />
        <template v-else-if="row.group?.id">
          <UIcon
            v-if="row.group.reviewed"
            name="i-lucide-check"
            class="text-success size-4 shrink-0"
            :aria-label="t('visit.confirmed')"
          />
          <template v-if="editable">
            <UButton
              v-if="row.passages.length < 2"
              icon="i-lucide-pencil"
              color="neutral"
              variant="ghost"
              size="xs"
              :aria-label="t('visit.changeSpecies')"
              @click="emit('change', row.group)"
            />
            <!-- Several birds: all of them, or the one that is in fact another species. -->
            <UPopover v-else :content="{ align: 'end' }">
              <UButton
                icon="i-lucide-pencil"
                color="neutral"
                variant="ghost"
                size="xs"
                :aria-label="t('visit.changeSpecies')"
              />
              <template #content="{ close }">
                <div class="w-64 max-w-[calc(100vw-2rem)] p-1">
                  <button type="button" :class="CHOICE" @click="(close(), emit('change', row.group))">
                    <UIcon name="i-lucide-pencil" class="text-dimmed mx-2 size-4" />
                    {{ t('visit.changeAll', { count: row.passages.length }) }}
                  </button>
                  <USeparator class="my-1" />
                  <p class="text-muted px-1.5 py-1 text-xs">{{ t('visit.changeOne') }}</p>
                  <button
                    v-for="passage in row.passages"
                    :key="passage.id"
                    type="button"
                    :class="CHOICE"
                    data-bird
                    @click="(close(), pick(passage), emit('correct', passage.id))"
                  >
                    <VisitThumbnail :detection-id="passage.hasSnapshot ? passage.id : null" class="size-8!" />
                    <span class="tabular-nums">
                      <TimeOfDay :at="passage.startedAt" seconds />
                      <template v-if="passage.leftAt">
                        <span class="text-muted"> · {{ formatDuration(passage.startedAt, passage.leftAt) }}</span>
                      </template>
                    </span>
                  </button>
                </div>
              </template>
            </UPopover>
          </template>
        </template>
      </div>

      <!--
        The species' birds along the video, between the same edges as the player's own bar: those there at the same time, one
        under the other. A press or a drag beside the bars moves the video.
      -->
      <div
        class="relative mx-3 mt-2 mb-2.5 cursor-pointer touch-pan-y"
        :style="{ height: `${row.lanes * LANE - GAP}rem` }"
        v-on="lanes.handlers"
      >
        <div
          v-for="lane in row.lanes"
          :key="lane"
          class="bg-accented/60 absolute inset-x-0 rounded-sm"
          :style="{ top: `${(lane - 1) * LANE}rem`, height: `${LANE - GAP}rem` }"
        />
        <UPopover
          v-for="passage in row.passages"
          :key="passage.id"
          mode="hover"
          :open-delay="80"
          :close-delay="0"
          :content="{ side: 'top', sideOffset: 6 }"
        >
          <button
            type="button"
            class="absolute min-w-2 cursor-pointer rounded-sm outline-offset-1 transition-opacity hover:opacity-100"
            :class="[
              passage.playing || passage.id === selected ? 'opacity-100' : 'opacity-70',
              passage.id === selected ? 'outline-inverted outline-2' : '',
            ]"
            :style="{
              insetInlineStart: `${passage.left}%`,
              width: `${passage.width}%`,
              top: `${passage.lane * LANE}rem`,
              height: `${LANE - GAP}rem`,
              background: row.group?.toReview ? hatched(row.color) : row.color,
            }"
            :aria-label="t('visit.selectBird')"
            :aria-pressed="passage.id === selected"
            @pointerdown.stop
            @click.stop="pick(passage)"
          />
          <template #content>
            <div class="flex items-center gap-3 p-2 pe-3">
              <VisitThumbnail :base="base" :detection-id="passage.hasSnapshot ? passage.id : null" class="size-20!" />
              <div class="text-sm">
                <p class="font-medium">
                  <SpeciesName :species="passage.species" :identifying="passage.identifying" />
                </p>
                <p class="text-muted tabular-nums">
                  <template v-if="!hideTimes"><TimeOfDay :at="passage.startedAt" seconds /> · </template>
                  <template v-if="passage.leftAt">{{ formatDuration(passage.startedAt, passage.leftAt) }}</template>
                </p>
                <p v-if="passage.speciesScore" class="text-muted tabular-nums">
                  {{ formatPercent(passage.speciesScore) }}
                </p>
              </div>
            </div>
          </template>
        </UPopover>
        <div
          v-if="playhead !== null"
          class="bg-primary pointer-events-none absolute -inset-y-1 w-0.5 -translate-x-1/2"
          :style="{ left: `${playhead}%` }"
        />
      </div>
    </div>

    <div v-if="!hideTimes" class="text-muted flex justify-between px-3 py-1.5 text-xs tabular-nums">
      <TimeOfDay :at="visit.startedAt" seconds />
      <TimeOfDay v-if="visit.endedAt" :at="visit.endedAt" seconds />
      <span v-else>{{ lowercase(t('visits.inProgress')) }}</span>
    </div>

    <!-- The chosen bird, with what can be done about it alone. -->
    <div v-if="chosen" class="flex items-center gap-3 p-3">
      <VisitThumbnail :base="base" :detection-id="chosen.hasSnapshot ? chosen.id : null" class="size-20!" />
      <div class="min-w-0 grow space-y-1.5">
        <div>
          <p class="truncate font-medium">
            <SpeciesName :species="chosen.species" :identifying="chosen.identifying" />
            <UIcon
              v-if="chosen.reviewed"
              name="i-lucide-check"
              class="text-success ms-1 size-4 align-[-2px]"
              :aria-label="t('visit.confirmed')"
            />
          </p>
          <p class="text-muted text-sm tabular-nums">
            <template v-if="!hideTimes"><TimeOfDay :at="chosen.startedAt" seconds /> · </template>
            <template v-if="chosen.leftAt">{{ formatDuration(chosen.startedAt, chosen.leftAt) }}</template>
            <template v-if="chosen.speciesScore"> · {{ formatPercent(chosen.speciesScore) }}</template>
          </p>
        </div>
        <div v-if="editable" class="flex flex-wrap gap-2">
          <UButton
            :label="t('visit.correctBird')"
            icon="i-lucide-pencil"
            color="neutral"
            variant="subtle"
            size="xs"
            @click="emit('correct', chosen.id)"
          />
          <UButton
            v-if="chosen.id !== visit.detections[0]?.id"
            :label="t('visit.splitHere')"
            icon="i-lucide-scissors"
            color="neutral"
            variant="subtle"
            size="xs"
            @click="emit('split', chosen.id)"
          />
        </div>
      </div>
      <UButton
        icon="i-lucide-x"
        color="neutral"
        variant="ghost"
        size="sm"
        class="self-start"
        :aria-label="t('common.close')"
        @click="selected = undefined"
      />
    </div>
  </section>
</template>

<script setup lang="ts">
// A visit along its video, drawn inside the player (`VisitPlayer`) and as wide as it: one row per species, each bird a
// bar from its arrival to its departure. Hovering a bar shows the bird, a click selects it and moves the video to its
// arrival.
const props = defineProps<{
  visit: TimelineVisit;
  /** Where the video is; without a video the bars follow the visit's own times. */
  playback?: Playback;
  /** Species and birds can be corrected, the visit split. */
  editable?: boolean;
  /**
   * Shown through a shared link: where its images are asked for (`/api/public/<token>`), and no way into the
   * application.
   */
  base?: string;
  /** Times of day are left out (a shared link may hide them): only durations are shown. */
  hideTimes?: boolean;
}>();
const emit = defineEmits<{
  /** Play from this moment, in seconds from the video's asked start (see `videoPosition`). */
  seek: [seconds: number];
  /** Move the video to this moment, in the same seconds, without starting it. */
  scrub: [seconds: number];
  change: [group: VisitSpecies];
  correct: [detectionId: string];
  split: [detectionId: string];
}>();
/** The chosen bird: a detection's id. */
const selected = defineModel<string>('selected');
/** The species being reviewed, among those to review: its id as text, `unknown` for the birds left unnamed. */
const reviewing = defineModel<string>('reviewing');

const t = useTranslate();
const { formatDuration, formatPercent, lowercase } = useFormat();

// Height of a lane and the gap under it, in rem.
const LANE = 1;
const GAP = 0.25;

const CHOICE = 'hover:bg-elevated flex w-full cursor-pointer items-center gap-2 rounded-md p-1.5 text-start text-sm';

const hatched = (color: string) =>
  `repeating-linear-gradient(135deg, ${color} 0 4px, color-mix(in oklab, ${color} 45%, transparent) 4px 8px)`;

const { rows, total, lead } = useVisitTracks(
  () => props.visit,
  () => props.playback,
);

// The species asked about under the video (see `VisitReview`): only one still to review.
const opened = computed(() =>
  props.visit.identifying ? undefined : rows.value.find(row => row.key === reviewing.value && row.group?.toReview)?.key,
);

// Opening a species shows its first bird in the video.
const toggle = (row: { key: string; passages: { id: string; at: number }[] }) => {
  if (row.key === opened.value) return (reviewing.value = undefined);
  reviewing.value = row.key;
  if (row.passages[0]) emit('seek', row.passages[0].at);
};

const playhead = computed(() =>
  props.playback?.duration ? Math.min(100, (props.playback.current / props.playback.duration) * 100) : null,
);

const chosen = computed(() => rows.value.flatMap(row => row.passages).find(passage => passage.id === selected.value));

// The video goes to the bird's arrival without starting: the bird is what was asked for.
const pick = (passage: { id: string; at: number }) => {
  selected.value = passage.id;
  emit('scrub', passage.at);
};

const lanes = useScrub(ratio => emit('scrub', ratio * total.value - lead.value));
</script>
