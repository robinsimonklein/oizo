<template>
  <figure>
    <figcaption class="sr-only">{{ t('stats.visitsPerHour') }}</figcaption>
    <ol class="flex h-5 items-end gap-0.5">
      <li
        v-for="hour in hours"
        :key="hour.hour"
        class="min-w-0 flex-1 rounded-[2px]"
        :class="hour.visits ? 'bg-primary/60' : 'bg-accented'"
        :style="{ height: hour.visits ? `${30 + (70 * hour.visits) / max}%` : '3px' }"
        :title="`${formatHour(hour.hour)} · ${t('summary.visits', { count: hour.visits })}`"
      >
        <span class="sr-only">{{ formatHour(hour.hour) }}: {{ t('summary.visits', { count: hour.visits }) }}</span>
      </li>
    </ol>
    <div class="text-dimmed mt-1 flex justify-between text-[10px] tabular-nums" aria-hidden="true">
      <span>{{ formatHour(hours[0]!.hour) }}</span>
      <span>{{ formatHour(hours[Math.floor(hours.length / 2)]!.hour) }}</span>
      <span>{{ formatHour(hours.at(-1)!.hour) }}</span>
    </div>
  </figure>
</template>

<script setup lang="ts">
// A day's activity at a glance, one bar per clock hour of the visits listed: from a little before the first to a little
// after the last, eight hours at least.
const props = defineProps<{ visits: Pick<Visit, 'startedAt'>[] }>();

const t = useTranslate();
const { formatHour } = useFormat();

const hours = computed(() => {
  // The hour in the browser's time zone.
  const of = props.visits.map(visit => new Date(visit.startedAt).getHours());
  let first = Math.max(0, Math.min(...of) - 1);
  let last = Math.min(23, Math.max(...of) + 1);
  while (last - first < 7) {
    if (first > 0) first--;
    if (last - first < 7 && last < 23) last++;
  }
  return Array.from({ length: last - first + 1 }, (_, index) => ({
    hour: first + index,
    visits: of.filter(hour => hour === first + index).length,
  }));
});
const max = computed(() => Math.max(1, ...hours.value.map(hour => hour.visits)));
</script>
