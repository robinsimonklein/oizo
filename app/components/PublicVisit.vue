<template>
  <article class="space-y-4">
    <VisitPlayer
      v-if="visit.video"
      ref="player"
      v-model:playback="playback"
      :visit="visit.timeline"
      :base="base"
      :src="`${base}/visits/${visit.id}/video/${visit.video}`"
      :poster="poster"
      :frame="visit.coverBox"
      :length="length"
    >
      <!-- Who was there when, as on the visit's own page, without anything to change. -->
      <VisitTimeline
        v-if="visit.timeline.detections.length"
        v-model:selected="selected"
        :visit="visit.timeline"
        :playback="playback"
        :base="base"
        :hide-times="!showTimes"
        @seek="seconds => player?.seek(seconds)"
        @scrub="seconds => player?.scrub(seconds)"
      />
    </VisitPlayer>
    <div v-else-if="poster" class="bg-muted border-default relative aspect-video overflow-hidden rounded-lg border">
      <img :src="poster" alt="" class="size-full object-cover" />
      <BirdFrame v-if="visit.coverBox" :box="visit.coverBox" />
    </div>

    <div>
      <h1 class="text-highlighted text-2xl font-semibold">
        <VisitSpeciesNames :species="visit.species" :identifying="false" />
      </h1>
      <p v-if="scientificNames" class="text-muted text-sm italic">{{ scientificNames }}</p>
      <p class="text-muted mt-1 text-sm tabular-nums">
        <DayLabel :at="visit.startedAt" />
        <template v-if="showTimes">
          · <TimeOfDay :at="visit.startedAt" />
          <template v-if="visit.endedAt"> → <TimeOfDay :at="visit.endedAt" /></template>
        </template>
        <template v-if="visit.duration !== null"> · {{ formatPresence(visit.duration * 1000) }}</template>
        <template v-else> · {{ lowercase(t('visits.inProgress')) }}</template>
      </p>
      <p class="text-muted flex items-center gap-1.5 text-sm">
        <UIcon name="i-lucide-map-pin" class="size-4" />
        {{ placeLabel ? `${site} · ${placeLabel}` : site }}
      </p>
      <p v-if="visit.weather || visit.sun" class="text-muted flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span v-if="visit.weather" class="flex items-center gap-1.5">
          <UIcon v-if="sky" :name="sky.icon" class="size-4" />
          <span v-if="visit.weather.temperature !== null" class="tabular-nums">
            {{ formatTemperature(visit.weather.temperature) }}
          </span>
          <span v-if="sky">{{ lowercase(t(`weather.sky.${sky.kind}`)) }}</span>
          <span v-if="(visit.weather.windSpeed ?? 0) >= 30"
            >, {{ t('visit.wind', { speed: formatWind(visit.weather.windSpeed!) }) }}</span
          >
        </span>
        <span v-if="visit.sun" class="flex items-center gap-1.5">
          <UIcon :name="visit.sun.event === 'sunset' ? 'i-lucide-sunset' : 'i-lucide-sunrise'" class="size-4" />
          {{ sunMomentLabel(visit.sun) }}
        </span>
      </p>
    </div>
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
const { formatPresence, formatTemperature, formatWind, lowercase, sunMomentLabel } = useFormat();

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
  const { startedAt, endedAt, recordings } = props.visit.timeline;
  return endedAt ? videoLength(recordings, Date.parse(startedAt), Date.parse(endedAt)) : undefined;
});

const sky = computed(() => skyOf(props.visit.weather?.weatherCode ?? null));
const scientificNames = computed(() =>
  props.visit.species.flatMap(({ scientificName }) => (scientificName ? [scientificName] : [])).join(', '),
);
</script>
