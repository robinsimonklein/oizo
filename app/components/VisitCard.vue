<template>
  <NuxtLink :to="`/visits/${visit.id}`" class="group block">
    <div class="relative overflow-hidden rounded-lg">
      <VisitThumbnail
        :detection-id="visit.species[0]?.coverId ?? visit.coverId"
        fill
        wide
        class="transition-transform group-hover:scale-105"
      />
      <UBadge
        v-if="!visit.endedAt"
        :label="t('visits.inProgress')"
        variant="solid"
        size="sm"
        class="absolute top-2 left-2"
      />
      <UBadge
        v-else-if="visit.toReview && mayEdit"
        :label="t('visits.toReview')"
        color="warning"
        variant="solid"
        size="sm"
        class="absolute top-2 left-2"
      />
    </div>
    <p class="mt-2 truncate text-sm font-medium">
      <VisitSpeciesNames :species="visit.species" :identifying="visit.identifying" />
      <UIcon
        v-if="visit.favorite"
        name="i-ph-star-fill"
        class="text-warning ms-1 size-3.5 align-[-2px]"
        :aria-label="t('visits.favorite')"
      />
    </p>
    <p class="text-muted text-xs tabular-nums">
      <template v-if="!today"><DayLabel :at="visit.startedAt" short />, </template>
      <TimeOfDay :at="visit.startedAt" />
      <template v-if="visit.endedAt"> · {{ formatDuration(visit.startedAt, visit.endedAt) }}</template>
      <template v-if="site"> · {{ visit.site }}</template>
    </p>
  </NuxtLink>
</template>

<script setup lang="ts">
// A visit as a card: its bird in large, then its species and when it happened. The latest visits can span several
// days: the day is said unless it is today ("Yesterday, 13:42").
const props = defineProps<{ visit: Visit; /** Names the site, when several are shown. */ site?: boolean }>();

const t = useTranslate();
const { formatDuration } = useFormat();
const { mayEdit } = useUserSession();
// In the browser: the day depends on its clock and time zone.
const today = computed(() => new Date(props.visit.startedAt).toDateString() === new Date().toDateString());
</script>
