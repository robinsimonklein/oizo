<template>
  <HourGrid :rows="rows" :caption="t('stats.weekGridCaption')" />
</template>

<script setup lang="ts">
const props = defineProps<{ grid: number[][] }>();

const t = useTranslate();
const { weekdayNames } = useFormat();
const rows = computed(() => {
  const days = weekdayNames();
  return props.grid.map((values, day) => ({ label: days[day]!, values }));
});
</script>
