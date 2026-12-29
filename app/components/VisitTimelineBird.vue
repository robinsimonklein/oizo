<template>
  <div class="bg-default ring-default mt-3 flex items-center gap-3 rounded-lg p-2 ring">
    <VisitThumbnail :base="base" :detection-id="bird.hasSnapshot ? bird.id : null" class="size-16!" />
    <div class="min-w-0 grow space-y-1.5">
      <div>
        <p class="truncate text-sm font-medium">
          <SpeciesName :species="bird.species" :identifying="bird.identifying" />
          <UIcon
            v-if="bird.reviewed"
            name="i-ph-check"
            class="text-primary ms-1 size-4 align-[-2px]"
            :aria-label="t('visit.confirmed')"
          />
        </p>
        <p class="text-muted text-xs tabular-nums">
          <template v-if="!hideTimes"><TimeOfDay :at="bird.startedAt" seconds /> · </template>
          <template v-if="bird.leftAt">{{ formatDuration(bird.startedAt, bird.leftAt) }}</template>
          <template v-if="bird.speciesScore"> · {{ formatPercent(bird.speciesScore) }}</template>
        </p>
      </div>
      <div v-if="editable" class="flex flex-wrap gap-1.5">
        <UButton
          :label="t('visit.correctBird')"
          icon="i-ph-pencil-simple"
          color="neutral"
          variant="subtle"
          size="xs"
          @click="emit('correct')"
        />
        <UButton
          v-if="splittable"
          :label="t('visit.splitHere')"
          icon="i-ph-scissors"
          color="neutral"
          variant="subtle"
          size="xs"
          @click="emit('split')"
        />
      </div>
    </div>
    <UButton
      icon="i-ph-x"
      color="neutral"
      variant="ghost"
      size="sm"
      class="self-start"
      :aria-label="t('common.close')"
      @click="emit('close')"
    />
  </div>
</template>

<script setup lang="ts">
// The bird chosen on a visit's timeline (`VisitTimeline`), under its species' row: its image, when it came and for how
// long, and what can be done about it alone.
defineProps<{
  bird: VisitTrack['passages'][number];
  /** Where its image is asked for, through a shared link. */
  base?: string;
  hideTimes?: boolean;
  editable?: boolean;
  /** The visit can be cut at this bird: not at its first one. */
  splittable?: boolean;
}>();
const emit = defineEmits<{ correct: []; split: []; close: [] }>();

const t = useTranslate();
const { formatDuration, formatPercent } = useFormat();
</script>
