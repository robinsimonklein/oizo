<template>
  <section ref="list" class="space-y-1.5" :aria-label="t('visit.passages')">
    <header v-if="title" class="flex items-baseline justify-between gap-2 px-1">
      <h2 class="text-highlighted text-sm font-medium">{{ t('visit.inThisVisit') }}</h2>
      <p class="text-muted text-xs tabular-nums">
        {{ t('visit.birdCount', { count: birdCount }) }}
        <template v-if="speciesCount"> · {{ t('summary.species', { count: speciesCount }) }}</template>
      </p>
    </header>

    <div
      v-for="row in rows"
      :key="row.key"
      :data-row="row.key"
      class="rounded-xl px-3 pt-2.5 pb-3"
      :class="row.key === asking || row.group?.toReview || row.key === opened ? 'bg-elevated/60' : ''"
    >
      <div class="touch-targets flex min-w-0 items-center gap-3">
        <div class="size-11 shrink-0 overflow-hidden rounded-full">
          <VisitThumbnail :base="base" :detection-id="row.coverId" fill />
        </div>
        <div class="min-w-0 grow">
          <!-- The badge goes under the name when the row is too narrow for both, rather than cutting the name. -->
          <div class="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <p class="flex min-w-0 items-baseline gap-1.5">
              <span class="size-2 shrink-0 self-center rounded-full" :style="{ background: row.color }" />
              <ULink
                v-if="row.group?.id && !base"
                :to="`/species/${row.group.id}`"
                class="text-highlighted truncate font-medium hover:underline"
              >
                {{ row.group.name }}
              </ULink>
              <span v-else-if="row.group?.name" class="text-highlighted truncate font-medium">{{
                row.group.name
              }}</span>
              <span v-else class="truncate font-medium" :class="row.group ? 'text-muted' : 'shimmer'">
                {{ t(row.group ? 'visit.unknownSpecies' : 'visit.identifying') }}
              </span>
              <span v-if="row.group && row.group.birds > 1" class="text-muted shrink-0">×{{ row.group.birds }}</span>
            </p>
            <!-- Uncommon or rare in the site's sector at the time of the visit; a common species says nothing. -->
            <UTooltip
              v-if="row.group?.rarity && row.group.rarity.level !== 'common'"
              :text="rarityHint(row.group.rarity)"
            >
              <UBadge
                :label="rarityLabel(row.group.rarity)"
                :color="RARITY_COLORS[row.group.rarity.level]"
                variant="subtle"
                size="sm"
                class="shrink-0"
                data-rarity
              />
            </UTooltip>
          </div>
          <!--
            Each part whole, on a second line when a phone has no room for all. The dot before a part hangs in the gap:
            at the start of a line it falls outside, and is clipped.
          -->
          <p class="text-muted flex flex-wrap gap-x-2.5 overflow-x-clip text-xs tabular-nums" data-details>
            <i v-if="row.group?.scientificName" class="truncate">{{ row.group.scientificName }}</i>
            <!-- Only said when it tells more than the headcount: a bird that came back. -->
            <span v-if="row.passages.length !== (row.group?.birds ?? 1)" :class="DETAIL">
              {{ t('visit.passageCount', { count: row.passages.length }) }}
            </span>
            <!--
              Confirmed by a person, the model's confidence no longer matters: who and when, and the way back for a
              confirmation made by mistake.
            -->
            <span v-if="row.group?.reviewed && !row.group.toReview" :class="DETAIL">
              <UPopover v-if="editable" :content="{ align: 'start' }">
                <button type="button" class="text-primary cursor-pointer rounded-sm hover:underline" data-confirmed>
                  <UIcon name="i-ph-check" class="size-3 align-[-1px]" /> {{ lowercase(t('visit.confirmed')) }}
                </button>
                <template #content="{ close }">
                  <div class="w-64 max-w-[calc(100vw-2rem)] p-1">
                    <p class="text-muted px-1.5 py-1 text-xs">{{ confirmation(row.group.id!) }}</p>
                    <button
                      v-if="undoable(row.group.id!)"
                      type="button"
                      :class="CHOICE"
                      data-unconfirm
                      @click="(close(), emit('unconfirm', row.group))"
                    >
                      <UIcon name="i-ph-arrow-counter-clockwise" class="text-dimmed mx-2 size-4" />
                      {{ t('visit.unconfirm') }}
                    </button>
                  </div>
                </template>
              </UPopover>
              <span v-else class="text-primary">
                <UIcon name="i-ph-check" class="size-3 align-[-1px]" /> {{ lowercase(t('visit.confirmed')) }}
              </span>
            </span>
            <span v-else-if="row.group?.score" :class="DETAIL">{{ formatPercent(row.group.score) }}</span>
          </p>
        </div>
        <div class="flex shrink-0 items-center gap-2 empty:hidden" data-actions>
          <!-- On iNaturalist: green once there, for everyone, and marked with what its community says. Gray, it sends. -->
          <UButton
            v-if="published.has(row.key)"
            v-bind="ACTION"
            :class="opened === row.key ? 'bg-elevated' : ''"
            :aria-label="t('visit.onInaturalist')"
            :aria-expanded="opened === row.key"
            data-published
            @click="opened = opened === row.key ? undefined : row.key"
          >
            <!-- Its mark on its corner, so that the name keeps its room on a phone. -->
            <span class="relative">
              <img :src="INTEGRATION_LOGOS.inaturalist" alt="" class="size-5 object-contain" />
              <UIcon
                v-if="published.get(row.key)!.attention"
                name="i-ph-warning-circle-fill"
                class="text-warning absolute -end-1.5 -bottom-1.5 size-3.5"
                :aria-label="published.get(row.key)!.attention"
              />
              <UIcon
                v-else-if="published.get(row.key)!.opinion?.research"
                name="i-ph-seal-check-fill"
                class="text-primary absolute -end-1.5 -bottom-1.5 size-3.5"
                :aria-label="t('inaturalist.community.research')"
              />
              <!-- Sent under its genus or family to ask which species it is: someone answered. -->
              <UIcon
                v-else-if="published.get(row.key)!.answer"
                name="i-ph-chat-circle-fill"
                class="text-primary absolute -end-1.5 -bottom-1.5 size-3.5"
                :aria-label="published.get(row.key)!.answer"
                data-answer
              />
            </span>
          </UButton>
          <UTooltip
            v-else-if="publishable && row.group?.id && !inaturalistBlocker(visit, row.group, 'genus')"
            :text="t('inaturalist.action')"
          >
            <UButton
              v-bind="ACTION"
              :aria-label="t('inaturalist.action')"
              data-publish
              @click="emit('publish', row.group)"
            >
              <img
                :src="INTEGRATION_LOGOS.inaturalist"
                alt=""
                class="size-5 shrink-0 object-contain opacity-60 grayscale dark:opacity-80"
              />
            </UButton>
          </UTooltip>
          <UButton
            v-if="row.group?.toReview && editable && !visit.identifying && row.key !== asking"
            :label="t('review.open')"
            color="warning"
            variant="subtle"
            size="xs"
            data-review
            @click="ask(row)"
          />
          <span
            v-else-if="row.group?.toReview"
            class="text-warning flex shrink-0 items-center gap-1.5 text-xs font-medium"
          >
            <UIcon name="i-ph-seal-question-fill" class="size-4 shrink-0" />
            {{ t('visits.toReview') }}
          </span>
          <template v-else-if="row.group?.id">
            <!-- A species only sure for the model offers to be confirmed, quietly: it waits for nothing. -->
            <UTooltip
              v-if="!row.group.reviewed && editable && !visit.identifying"
              :text="t('visit.confirmSpeciesHint')"
            >
              <UButton
                icon="i-ph-check-circle"
                v-bind="ACTION"
                :aria-label="t('visit.confirmSpecies')"
                data-confirm
                @click="emit('confirm', row.group)"
              />
            </UTooltip>
            <template v-if="editable">
              <UButton
                v-if="row.passages.length < 2"
                icon="i-ph-pencil-simple"
                v-bind="ACTION"
                :aria-label="t('visit.changeSpecies')"
                @click="emit('change', row.group)"
              />
              <!-- Several birds: all of them, or the one that is in fact another species. -->
              <UPopover v-else :content="{ align: 'end' }">
                <UButton icon="i-ph-pencil-simple" v-bind="ACTION" :aria-label="t('visit.changeSpecies')" />
                <template #content="{ close }">
                  <div class="w-64 max-w-[calc(100vw-2rem)] p-1">
                    <button type="button" :class="CHOICE" @click="(close(), emit('change', row.group))">
                      <UIcon name="i-ph-pencil-simple" class="text-dimmed mx-2 size-4" />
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
      </div>

      <!--
        The species' birds along the video, between the same edges as the player's own bar: those there at the same time, one
        under the other. A press or a drag beside the bars moves the video.
      -->
      <div
        class="relative mt-2.5 cursor-pointer touch-pan-y"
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

      <!-- The chosen bird, under its own row, with what can be done about it alone. -->
      <VisitTimelineBird
        v-if="chosen && row.passages.includes(chosen)"
        :bird="chosen"
        :base="base"
        :hide-times="hideTimes"
        :editable="editable"
        :splittable="chosen.id !== visit.detections[0]?.id"
        @correct="emit('correct', chosen.id)"
        @split="emit('split', chosen.id)"
        @close="selected = undefined"
      />

      <VisitObservation
        v-if="opened === row.key && published.has(row.key)"
        :species="row.group!"
        :observation="published.get(row.key)!.observation"
        :community="published.get(row.key)!.community"
        :editable="editable"
        :adopt="async speciesId => adopt?.(row.group!, speciesId)"
        :reidentify="reidentify && (async () => reidentify?.(row.group!))"
        :remove="unpublish && (async () => unpublish?.(row.group!))"
      />

      <!-- The question about this species, when it is the one asked about (see `VisitReview`). -->
      <div v-if="row.key === asking && $slots.review" class="border-accented/60 -mx-3 mt-3 -mb-3 border-t">
        <slot name="review" />
      </div>
    </div>

    <div v-if="!hideTimes" class="text-muted flex justify-between px-3 text-xs tabular-nums">
      <TimeOfDay :at="visit.startedAt" seconds />
      <TimeOfDay v-if="visit.endedAt" :at="visit.endedAt" seconds />
      <span v-else>{{ lowercase(t('visits.inProgress')) }}</span>
    </div>
  </section>
</template>

<script setup lang="ts">
// A visit's species under its video (`VisitPlayer`), one row each: its portrait, its name, and its birds along the video,
// each a bar from its arrival to its departure. Hovering a bar shows the bird, a click selects it and moves the video to
// its arrival. A species to review asks its question in its own row (the `review` slot).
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
  /** Headed by its title and its counts of birds and species. */
  title?: boolean;
  /**
   * The species asked about (its id as text, `unknown` for the birds left unnamed): its row holds the `review` slot,
   * and the others to review offer to be asked about instead.
   */
  asking?: string;
  /** The birds already on iNaturalist, and what its community says of them. */
  observations?: VisitObservation[];
  community?: InaturalistCommunity[];
  /** The birds can be sent to iNaturalist. */
  publishable?: boolean;
  /** Gives a species' birds the one iNaturalist's community sees. */
  adopt?: (_group: VisitSpecies, _speciesId: number) => Promise<void>;
  /** Tells iNaturalist the species a bird already there was corrected to, for who may. */
  reidentify?: (_group: VisitSpecies) => Promise<void>;
  /** Takes a species' observation back from iNaturalist, for who may. */
  unpublish?: (_group: VisitSpecies) => Promise<void>;
}>();
const emit = defineEmits<{
  /** Play from this moment, in seconds from the video's asked start (see `videoPosition`). */
  seek: [seconds: number];
  /** Move the video to this moment, in the same seconds, without starting it. */
  scrub: [seconds: number];
  change: [group: VisitSpecies];
  /** The model's species, confirmed by a person; or that confirmation taken back. */
  confirm: [group: VisitSpecies];
  unconfirm: [group: VisitSpecies];
  correct: [detectionId: string];
  split: [detectionId: string];
  /** Send a species to iNaturalist. */
  publish: [group: VisitSpecies];
}>();
/** The chosen bird: a detection's id. */
const selected = defineModel<string>('selected');
/** The species being reviewed, among those to review: its id as text, `unknown` for the birds left unnamed. */
const reviewing = defineModel<string>('reviewing');

const t = useTranslate();
const { formatDuration, formatMonth, formatPercent, formatShortDay, lowercase } = useFormat();

const rarityLabel = (rarity: VisitRarity) => t(rarity.outOfSeason ? 'rarity.outOfSeason' : `rarity.${rarity.level}`);
const rarityHint = (rarity: VisitRarity) => {
  const period = t(`rarity.${rarity.level}In`, { month: formatMonth(props.visit.startedAt) });
  return rarity.outOfSeason ? t('rarity.restOfYear', { period }) : `${period}.`;
};
// Height of a lane and the gap under it, in rem.
const LANE = 1;
const GAP = 0.25;

// A species' birds set by hand, the last first.
const reviewedOf = (speciesId: number) =>
  props.visit.detections
    .filter(detection => detection.speciesId === speciesId && detection.reviewedAt)
    .sort((a, b) => b.reviewedAt!.localeCompare(a.reviewedAt!));
/** Who confirmed a species, and when: the last of its birds set by hand. */
const confirmation = (speciesId: number) => {
  const last = reviewedOf(speciesId)[0];
  if (!last?.reviewedAt) return t('visit.confirmedByHand');
  const date = formatShortDay(last.reviewedAt);
  return last.reviewedBy ? t('visit.confirmedBy', { name: last.reviewedBy, date }) : t('visit.confirmedOn', { date });
};
/** A bird confirmed as the model's species (its score kept), not corrected: the confirmation can be taken back. */
const undoable = (speciesId: number) => reviewedOf(speciesId).some(detection => detection.speciesScore !== null);

// A part of the line under a name, with a dot before it unless it comes first.
const DETAIL =
  "relative whitespace-nowrap not-first:before:absolute not-first:before:-start-2.5 not-first:before:w-2.5 not-first:before:text-center not-first:before:content-['·']";
// The actions of a row, all of one size whatever they draw.
const ACTION = {
  color: 'neutral',
  variant: 'ghost',
  class: 'size-9 shrink-0 justify-center p-0',
  ui: { leadingIcon: 'size-5' },
} as const;
const CHOICE =
  'hover:bg-elevated flex w-full cursor-pointer items-center gap-2 rounded-md p-1.5 text-start text-sm max-md:min-h-11 max-md:text-base';

const hatched = (color: string) =>
  `repeating-linear-gradient(135deg, ${color} 0 4px, color-mix(in oklab, ${color} 45%, transparent) 4px 8px)`;

const { rows, total, lead } = useVisitTracks(
  () => props.visit,
  () => props.playback,
);

// The rows whose bird is on iNaturalist, and the one whose details are open.
const opened = ref<string>();
const published = computed(
  () =>
    new Map(
      rows.value.flatMap(({ key, group }) => {
        const observation = group?.id && observationFor(props.observations ?? [], props.visit.detections, group.id);
        if (!observation) return [];
        const community = props.community?.find(item => item.observationId === observation.observationId);
        const opinion = community && communityOpinion(community, group.scientificName);
        // Corrected here since, or seen otherwise there: worth a look.
        const attention = !toldStands(observation, group)
          ? t('inaturalist.toldOtherwise', { species: observation.taxonName ?? observation.name })
          : opinion?.disputed
            ? t('inaturalist.community.disputed')
            : undefined;
        const answer =
          opinion?.answer && !group.reviewed
            ? t('inaturalist.community.answer', { species: opinion.answer.name })
            : undefined;
        return [[key, { observation, community, opinion, attention, answer }] as const];
      }),
    ),
);

// Asking about another species shows its first bird in the video.
const ask = (row: { key: string; passages: { id: string; at: number }[] }) => {
  reviewing.value = row.key;
  if (row.passages[0]) emit('seek', row.passages[0].at);
};

// The species asked about next comes into view with its question, just enough: from one to the other, or once one is
// answered. Not when the page opens, which shows the video first.
const list = useTemplateRef('list');
watch(
  () => props.asking,
  async key => {
    if (!key) return;
    await nextTick();
    list.value
      ?.querySelector(`[data-row="${CSS.escape(key)}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  },
);

// All birds together, those left unnamed included; the species named.
const birdCount = computed(() => props.visit.species.reduce((sum, group) => sum + group.birds, 0));
const speciesCount = computed(() => props.visit.species.filter(group => group.id !== null).length);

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
