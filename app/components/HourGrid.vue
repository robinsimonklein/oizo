<template>
  <!-- A single hue, stronger the more visits there are. -->
  <figure>
    <table class="w-full table-fixed border-separate border-spacing-0.5">
      <caption class="sr-only">
        {{
          caption
        }}
      </caption>
      <colgroup>
        <col :style="{ width: labelWidth }" />
      </colgroup>
      <tbody>
        <tr v-for="row in rows" :key="row.label">
          <th scope="row" class="text-muted truncate pr-1 text-left text-xs font-normal">{{ row.label }}</th>
          <td
            v-for="(value, hour) in row.values"
            :key="hour"
            class="bg-elevated h-4 rounded-xs p-0"
            :title="`${row.label}, ${formatHour(hour)}: ${value}`"
          >
            <div
              v-if="value"
              class="bg-primary size-full rounded-xs"
              :style="{ opacity: 0.25 + (0.75 * value) / max }"
            />
            <span class="sr-only">{{ value }}</span>
          </td>
        </tr>
      </tbody>
    </table>
    <figcaption class="text-muted mt-1 flex justify-between text-xs" :style="{ paddingLeft: labelWidth }">
      <span v-for="hour in [0, 6, 12, 18, 23]" :key="hour">{{ formatHour(hour) }}</span>
    </figcaption>
  </figure>
</template>

<script setup lang="ts">
// 24-hour rows: one per weekday, or one per species.
const { formatHour } = useFormat();
const props = withDefaults(
  defineProps<{ rows: { label: string; values: number[] }[]; caption: string; labelWidth?: string }>(),
  {
    labelWidth: '2rem',
  },
);
const max = computed(() => Math.max(1, ...props.rows.flatMap(row => row.values)));
</script>
