<template>
  <article class="space-y-7">
    <!-- When and where above, as on the visit's own page; then who came. -->
    <header>
      <p class="text-muted text-sm tabular-nums">
        <DayLabel :at="visit.startedAt" />
        <template v-if="showTimes">
          · <TimeOfDay :at="visit.startedAt" />
          <template v-if="visit.endedAt"> → <TimeOfDay :at="visit.endedAt" /></template>
        </template>
        <template v-if="visit.duration !== null"> · {{ formatPresence(visit.duration * 1000) }}</template>
        <template v-else> · {{ lowercase(t('visits.inProgress')) }}</template>
        · {{ placeLabel ? `${site} · ${placeLabel}` : site }}
      </p>
      <h1 class="text-highlighted mt-1 text-2xl font-semibold tracking-tight text-balance">
        <VisitSpeciesNames :species="visit.species" :identifying="false" />
      </h1>
    </header>

    <VideoDock v-if="visit.video">
      <VisitPlayer
        ref="player"
        v-model:playback="playback"
        :visit="visit.timeline"
        :base="base"
        :src="`${base}/visits/${visit.id}/video/${visit.video}`"
        :poster="poster"
        :frame="visit.coverBox"
        :length="length"
      />
    </VideoDock>
    <div v-else-if="poster" class="bg-muted border-default relative aspect-video overflow-hidden rounded-lg border">
      <img :src="poster" alt="" class="size-full object-cover" />
      <BirdFrame v-if="visit.coverBox" :box="visit.coverBox" />
    </div>
    <VisitSound
      v-if="visit.video && visit.endedAt"
      :base="`${base}/visits/${visit.id}`"
      :version="`${visit.endedAt}:${visit.video}`"
      :playback="playback"
      @scrub="seconds => player?.scrub(seconds)"
    />

    <!--
      Who was there when, as on the visit's own page, without anything to change. Without a video too: the bars then
      follow the visit's own times.
    -->
    <VisitTimeline
      v-if="visit.timeline.detections.length"
      v-model:selected="selected"
      :visit="visit.timeline"
      :playback="playback"
      :base="base"
      :hide-times="!showTimes"
      title
      @seek="seconds => player?.seek(seconds)"
      @scrub="seconds => player?.scrub(seconds)"
    />

    <VisitConditions :weather="visit.weather" :sun="visit.sun" :at="visit.startedAt">
      <!-- Asked by Open-Meteo wherever its data are displayed: here, the page has readers outside the application. -->
      <template v-if="visit.weather" #credit>
        <SourceCredit
          keypath="public.weatherCredit"
          name="Open-Meteo"
          url="https://open-meteo.com"
          license="CC BY 4.0"
          license-url="https://creativecommons.org/licenses/by/4.0"
        />
      </template>
    </VisitConditions>
  </article>
</template>

<script setup lang="ts">
const props = defineProps<{
  visit: PublicVisitDetail;
  /** `/api/public/<token>`. */
  base: string;
  site: string;
  placeLabel: string | null;
  showTimes: boolean;
}>();

const t = useTranslate();
const img = useImage();
const { formatPresence, lowercase } = useFormat();

const poster = computed(() =>
  props.visit.coverId
    ? img(`${props.base}/detections/${props.visit.coverId}/snapshot.jpg`, { width: 960, format: 'webp' })
    : undefined,
);
const player = useTemplateRef('player');
const playback = ref<Playback>();
const selected = ref<string>();
// Once the visit is over, the length its video should have (see `videoLength`).
const length = computed(() => {
  const { timeline } = props.visit;
  return timeline.endedAt
    ? videoLength(timeline.recordings, videoStart(timeline), Date.parse(timeline.endedAt))
    : undefined;
});
</script>
