<template>
  <HourGrid
    :rows="rows"
    :caption="t('species.monthGridCaption')"
    :from="range.from"
    :to="range.to"
    label-width="2.5rem"
  />
</template>

<script setup lang="ts">
// A species' visits by month and clock hour (`monthHourGrid`): the hours of its day, as they move with the seasons.
const props = defineProps<{ grid: { month: number; values: number[] }[] }>();

const t = useTranslate();
const { monthNames } = useFormat();
const rows = computed(() => {
  const names = monthNames();
  return props.grid.map(({ month, values }) => ({ label: names[month]!, values }));
});
// Its hours with some margin, at least half a day: a bird seen at one hour does not get a few huge cells.
const range = computed(() =>
  hourRange(
    Array.from({ length: 24 }, (_, hour) => props.grid.reduce((sum, { values }) => sum + values[hour]!, 0)),
    null,
    12,
  ),
);
</script>
