<template>
  <section v-if="tiles.length || $slots.default" class="space-y-2">
    <h3 class="text-highlighted text-sm font-medium">{{ t('species.habits.title') }}</h3>
    <ul v-if="tiles.length" class="grid grid-cols-3 gap-2">
      <li v-for="tile in tiles" :key="tile.icon" class="bg-muted flex flex-col rounded-lg p-3">
        <UIcon :name="tile.icon" class="size-5.5" :style="{ color: tile.color }" />
        <span class="text-highlighted mt-1.5 font-semibold tabular-nums sm:text-lg">{{ tile.value }}</span>
        <span class="text-muted text-xs">{{ tile.label }}</span>
      </li>
    </ul>
    <slot />
  </section>
</template>

<script setup lang="ts">
// When and in what weather a species comes, as three tiles; one whose data is missing (no position, no weather) is left
// out, and the whole section without any nor anything under them (its observations on iNaturalist).
const props = defineProps<{ habits: SpeciesHabits }>();

const t = useTranslate();
const { formatNumber, formatShortGap, formatTemperature } = useFormat();

const tiles = computed(() => {
  const { afterSunrise, temperature, wet } = props.habits;
  const list: { icon: string; color: string; value: string; label: string }[] = [];
  if (afterSunrise !== null) {
    list.push({
      icon: 'i-ph-sun-horizon',
      color: 'var(--sun)',
      value: formatShortGap(Math.abs(afterSunrise)),
      label: t(afterSunrise < 0 ? 'species.habits.beforeSunrise' : 'species.habits.afterSunrise'),
    });
  }
  if (temperature) {
    // Rounded first, so that 4.6 and 5.2 do not read "5 to 5"; adding 0 turns a rounded -0 into 0.
    const min = Math.round(temperature.min) + 0;
    const max = Math.round(temperature.max) + 0;
    list.push({
      icon: 'i-ph-thermometer',
      color: 'var(--ui-primary)',
      value:
        min === max
          ? formatTemperature(max)
          : t('species.habits.temperatures', { min: formatNumber(min), max: formatTemperature(max) }),
      label: t('species.habits.onArrival'),
    });
  }
  if (wet) {
    list.push({
      icon: 'i-ph-cloud-rain',
      color: 'var(--range-winter)',
      value: t('species.habits.share', { count: formatNumber(wet.visits), total: formatNumber(wet.total) }),
      label: t(wet.snow ? 'species.habits.rainOrSnow' : 'species.habits.rain'),
    });
  }
  return list;
});
</script>
