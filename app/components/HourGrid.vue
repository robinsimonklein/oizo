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
        <tr v-for="row in shown" :key="row.label">
          <th scope="row" class="text-muted truncate pr-1 text-left text-xs font-normal">{{ row.label }}</th>
          <td
            v-for="(value, index) in row.values"
            :key="index"
            class="bg-elevated h-4 rounded-xs p-0"
            :title="`${row.label}, ${formatHour(from + index)}: ${value}`"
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
    <!-- Under the cells: past the labels' column and the table's spacing. -->
    <div
      class="text-muted mt-1 flex pe-0.5 text-xs tabular-nums"
      :style="{ paddingInlineStart: `calc(${labelWidth} + 0.25rem)` }"
      aria-hidden="true"
    >
      <span v-for="hour in hours" :key="hour" class="min-w-0 flex-1 px-px whitespace-nowrap">
        <template v-if="hour % step === 0">{{ formatHour(hour) }}</template>
      </span>
    </div>
  </figure>
</template>

<script setup lang="ts">
// Rows of clock hours, one per weekday or per species; `from` and `to` keep only some of the 24 (`to` excluded).
const { formatHour } = useFormat();
const props = withDefaults(
  defineProps<{
    rows: { label: string; values: number[] }[];
    caption: string;
    labelWidth?: string;
    from?: number;
    to?: number;
  }>(),
  { labelWidth: '2rem', from: 0, to: 24 },
);

const hours = computed(() => Array.from({ length: props.to - props.from }, (_, index) => props.from + index));
const shown = computed(() => props.rows.map(row => ({ ...row, values: row.values.slice(props.from, props.to) })));
const max = computed(() => Math.max(1, ...shown.value.flatMap(row => row.values)));
// A label every few hours, on round ones.
const step = computed(() => (hours.value.length > 12 ? 3 : 2));
</script>
