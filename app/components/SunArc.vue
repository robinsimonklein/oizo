<template>
  <div>
    <svg viewBox="0 0 240 52" class="w-full" aria-hidden="true">
      <path
        d="M20 46 Q120 -34 220 46"
        fill="none"
        stroke="var(--ui-border-accented)"
        stroke-width="1.5"
        stroke-dasharray="3 4"
        stroke-linecap="round"
      />
      <line x1="0" y1="46" x2="240" y2="46" stroke="var(--ui-border-accented)" stroke-width="1" />
      <circle v-if="point" :cx="point.x" :cy="point.y" r="6" fill="var(--sun)" />
    </svg>
    <p class="text-muted mt-1 flex items-baseline justify-between gap-2 text-xs tabular-nums">
      <span
        ><span class="sr-only">{{ t('today.conditions.sunrise') }}</span> <TimeOfDay :at="sunrise"
      /></span>
      <span class="text-default text-center text-sm"><slot /></span>
      <span
        ><span class="sr-only">{{ t('today.conditions.sunset') }}</span> <TimeOfDay :at="sunset"
      /></span>
    </p>
  </div>
</template>

<script setup lang="ts">
// The sun on its arc from sunrise to sunset, at a given moment (none at night), with what to say about it under.
const props = defineProps<{ sunrise: Date; sunset: Date; at: Date }>();

const t = useTranslate();

const point = computed(() => {
  const progress = (props.at.getTime() - props.sunrise.getTime()) / (props.sunset.getTime() - props.sunrise.getTime());
  if (progress < 0 || progress > 1) return null;
  // The point of the drawn curve at `progress`.
  return { x: 20 + 200 * progress, y: 46 - 160 * progress * (1 - progress) };
});
</script>
