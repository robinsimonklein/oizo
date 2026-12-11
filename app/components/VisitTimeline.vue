<template>
  <section class="space-y-3" :aria-label="t('visit.passages')">
    <div class="border-default divide-default divide-y overflow-hidden rounded-lg border">
      <div
        v-for="row in rows"
        :key="row.key"
        :class="
          row.key === opened ? 'bg-muted/50' : row.passages.some(passage => passage.playing) ? 'bg-elevated/50' : ''
        "
      >
        <div class="grid items-center gap-x-4 gap-y-2 px-3 py-2.5 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
          <div class="flex min-w-0 items-center gap-2.5">
            <VisitThumbnail :base="base" :detection-id="row.coverId" class="size-9!" />
            <div class="min-w-0 grow">
              <p class="flex min-w-0 items-center gap-1.5 text-sm font-medium">
                <span class="size-2 shrink-0 rounded-full" :style="{ background: row.color }" />
                <ULink v-if="row.group?.id && !base" :to="`/species/${row.group.id}`" class="text-highlighted truncate">
                  {{ row.group.name }}
                </ULink>
                <span v-else-if="row.group?.name" class="text-highlighted truncate">{{ row.group.name }}</span>
                <span v-else class="truncate" :class="row.group ? 'text-muted' : 'shimmer'">
                  {{ t(row.group ? 'visit.unknownSpecies' : 'visit.identifying') }}
                </span>
                <span v-if="row.group && row.group.birds > 1" class="text-muted shrink-0">×{{ row.group.birds }}</span>
              </p>
              <p class="text-muted truncate text-xs tabular-nums">
                <span v-if="row.group?.toReview" class="text-warning font-medium">{{ t('visits.toReview') }}</span>
                <template v-else>{{ t('visit.passageCount', { count: row.passages.length }) }}</template>
                <template v-if="row.group?.score"> · {{ formatPercent(row.group.score) }}</template>
              </p>
            </div>
            <UButton
              v-if="row.group?.toReview && editable && !visit.identifying"
              :label="t('review.open')"
              :trailing-icon="row.key === opened ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
              color="warning"
              variant="subtle"
              size="xs"
              :aria-expanded="row.key === opened"
              @click="toggle(row)"
            />
            <template v-else-if="row.group?.id && !row.group.toReview">
              <UIcon
                v-if="row.group.reviewed"
                name="i-lucide-check"
                class="text-success size-4 shrink-0"
                :aria-label="t('visit.confirmed')"
              />
              <UButton
                v-if="editable"
                icon="i-lucide-pencil"
                color="neutral"
                variant="ghost"
                size="xs"
                :aria-label="t('visit.changeSpecies')"
                @click="emit('change', row.group)"
              />
            </template>
          </div>

          <!-- The species' birds along the video: those there at the same time, one under the other. -->
          <div
            class="relative cursor-pointer"
            :style="{ height: `${row.lanes * LANE - GAP}rem` }"
            @click="seekAt($event)"
          >
            <div
              v-for="lane in row.lanes"
              :key="lane"
              class="bg-accented/60 absolute inset-x-0 rounded-full"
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
                class="absolute min-w-2 cursor-pointer rounded-full outline-offset-2 transition-opacity hover:opacity-100"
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
                :aria-label="t('visit.playBird')"
                :aria-pressed="passage.id === selected"
                @click.stop="pick(passage)"
              />
              <template #content>
                <div class="flex items-center gap-3 p-2 pe-3">
                  <VisitThumbnail
                    :base="base"
                    :detection-id="passage.hasSnapshot ? passage.id : null"
                    class="size-20!"
                  />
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
              class="bg-primary pointer-events-none absolute -inset-y-1 w-0.5 rounded-full transition-[inset-inline-start] duration-200 ease-linear"
              :style="{ insetInlineStart: `${playhead}%` }"
            />
          </div>
        </div>

        <!-- Reviewing the species right where it is shown: its birds, and the species they may be. -->
        <div v-if="row.key === opened && row.group" class="px-3 pt-1 pb-3">
          <slot name="review" :group="row.group" :birds="row.passages" :play="pick" />
        </div>
      </div>

      <div
        v-if="!hideTimes"
        class="text-muted grid gap-x-4 px-3 py-1.5 text-xs tabular-nums sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]"
      >
        <span class="max-sm:hidden" />
        <span class="flex justify-between">
          <TimeOfDay :at="visit.startedAt" seconds />
          <TimeOfDay v-if="visit.endedAt" :at="visit.endedAt" seconds />
          <span v-else>{{ lowercase(t('visits.inProgress')) }}</span>
        </span>
      </div>
    </div>

    <!-- The chosen bird, with what can be done about it alone. -->
    <div v-if="chosen" class="border-default flex items-center gap-3 rounded-lg border p-3">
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
// A visit along its video: one row per species, each bird a bar from its arrival to its departure. Hovering a bar shows
// the bird, a click plays from its arrival and selects it.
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
const GAP = 0.375;

const hatched = (color: string) =>
  `repeating-linear-gradient(135deg, ${color} 0 4px, color-mix(in oklab, ${color} 45%, transparent) 4px 8px)`;

const lead = computed(() => props.playback?.lead ?? 0);
const visitStart = computed(() => Date.parse(props.visit.startedAt));
const position = (at: string) => videoPosition(props.visit.recordings, visitStart.value, Date.parse(at));

// When each bird left: Frigate ends a detection seconds after it last saw the bird.
const leftAt = (detection: TimelineVisit['detections'][number]) => detection.lastSeenAt ?? detection.endedAt;

/** The video's length in seconds; before it is known, the length it should have. */
const total = computed(() => {
  if (props.playback?.duration) return props.playback.duration;
  const { visit } = props;
  const last = Math.max(...visit.detections.map(detection => Date.parse(leftAt(detection) ?? detection.startedAt)));
  const end = visit.endedAt ? Date.parse(visit.endedAt) : Math.max(last, visitStart.value);
  return Math.max(videoLength(visit.recordings, visitStart.value, end), 1);
});

const rows = computed(() => {
  const { visit } = props;
  const current = props.playback?.duration ? props.playback.current : null;

  const build = (key: string, group: VisitSpecies | null, color: string, own: TimelineVisit['detections']) => {
    const spans = own.map(detection => {
      const start = Math.min(Math.max(position(detection.startedAt) + lead.value, 0), total.value);
      const left = leftAt(detection);
      const end = Math.min(Math.max(left ? position(left) + lead.value : total.value, start), total.value);
      return { start, end };
    });
    const lanes = packLanes(spans);
    return {
      key,
      group,
      color,
      coverId: group ? group.coverId : (own.find(detection => detection.hasSnapshot)?.id ?? null),
      lanes: Math.max(...lanes, 0) + 1,
      passages: own.map((detection, index) => ({
        ...detection,
        leftAt: detection.endedAt && leftAt(detection),
        lane: lanes[index]!,
        // Seconds from the asked start, as `seek` counts them.
        at: position(detection.startedAt),
        left: (spans[index]!.start / total.value) * 100,
        width: ((spans[index]!.end - spans[index]!.start) / total.value) * 100,
        playing: current !== null && current >= spans[index]!.start && current <= spans[index]!.end,
      })),
    };
  };

  const named = visit.species.filter(group => group.id !== null);
  const result = visit.species.map(group =>
    build(
      String(group.id ?? 'unknown'),
      group,
      group.id === null ? OTHER_COLOR : (SPECIES_COLORS[named.indexOf(group)] ?? OTHER_COLOR),
      visit.detections.filter(
        detection => detection.speciesId === group.id && (group.id !== null || !detection.identifying),
      ),
    ),
  );
  const waiting = visit.detections.filter(detection => detection.speciesId === null && detection.identifying);
  if (waiting.length) result.push(build('identifying', null, OTHER_COLOR, waiting));
  return result.filter(row => row.passages.length);
});

// Only a species still to review can be open.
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

const pick = (passage: { id: string; at: number }) => {
  selected.value = passage.id;
  emit('seek', passage.at);
};

// A click beside the bars plays from that moment.
const seekAt = (event: MouseEvent) => {
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
  if (!bounds.width) return;
  const ratio = (event.clientX - bounds.left) / bounds.width;
  emit('seek', Math.min(Math.max(ratio, 0), 1) * total.value - lead.value);
};
</script>
