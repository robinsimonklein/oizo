<template>
  <!-- Plain HTML, which a finger scrolling the page goes through: no axis, the values in each bar's title. -->
  <figure>
    <figcaption class="sr-only">{{ caption }}</figcaption>
    <div class="relative">
      <!-- Tinted stretches behind the bars, such as the night. -->
      <div
        v-for="band in bands"
        :key="band.left"
        class="bg-muted absolute inset-y-0 rounded-sm"
        :style="{ left: `${band.left}%`, width: `${band.width}%` }"
      />
      <ol class="border-default relative flex items-end border-b" :class="[height, gap, { 'pt-5': hasNotes }]">
        <li
          v-for="bar in bars"
          :key="bar.key"
          class="relative flex h-full min-w-0 flex-1 flex-col-reverse"
          :title="bar.title"
        >
          <span class="sr-only">{{ bar.title }}</span>
          <!-- Over the whole bar, up to the top of the chart: a short bar is as easy to press as a tall one. -->
          <NuxtLink v-if="bar.to" :to="bar.to" class="peer absolute inset-0 z-10 rounded-sm" :aria-label="bar.title" />
          <div
            v-for="(part, index) in bar.parts"
            :key="part.key"
            class="w-full shrink-0 peer-hover:brightness-95"
            :class="{ 'rounded-t-sm': index === bar.parts.length - 1, 'mx-auto max-w-12': centered }"
            :style="{ height: `${(100 * part.value) / max}%`, background: part.color }"
          />
          <span
            v-if="bar.note"
            class="text-muted absolute inset-x-0 text-center text-xs tabular-nums"
            :style="{ bottom: `calc(${(100 * total(bar)) / max}% + 0.125rem)` }"
            aria-hidden="true"
          >
            {{ bar.note }}
          </span>
        </li>
      </ol>
      <div
        v-if="marker != null"
        class="border-primary absolute inset-y-0 border-l border-dashed"
        :style="{ left: `${marker}%` }"
      />
    </div>
    <div class="text-muted mt-1 flex text-xs tabular-nums" :class="gap" aria-hidden="true">
      <span
        v-for="(bar, index) in bars"
        :key="bar.key"
        class="flex min-w-0 flex-1 flex-col whitespace-nowrap"
        :class="labelAlign(index)"
      >
        <span>{{ bar.label }}</span>
        <span v-if="bar.sublabel" class="text-dimmed">{{ bar.sublabel }}</span>
      </span>
    </div>
  </figure>
</template>

<script lang="ts">
import type { RouteLocationRaw } from 'vue-router';

// Bars stacked by color, side by side: the hours of a day, the days of a period, a few kinds of weather. A bar's label
// shows under it when it has one; leave it empty to skip some where they would not fit.
export type StackedBar = {
  key: string | number;
  /** Under the bar, at its start (under its middle with `centered`). */
  label?: string;
  /** A second line under the label, quieter. */
  sublabel?: string;
  /** What the bar says, in words: shown on hover and read by screen readers. */
  title: string;
  /** From the bottom up. */
  parts: { key: string | number; value: number; color: string }[];
  /** A short value written above the bar. */
  note?: string;
  /** Where pressing the bar leads: the visits of its day. */
  to?: RouteLocationRaw;
};
</script>

<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    bars: StackedBar[];
    caption: string;
    /** Tinted stretches, in % of the width. */
    bands?: { left: number; width: number }[];
    /** A dashed line, in % of the width: the present time. */
    marker?: number | null;
    /**
     * Bars for things side by side (days, kinds of weather) rather than a span of time: no wider than 3rem, centered in
     * their slot, like their label.
     */
    centered?: boolean;
    height?: string;
  }>(),
  { bands: () => [], marker: null, centered: false, height: 'h-28' },
);

const total = (bar: StackedBar) => bar.parts.reduce((sum, part) => sum + part.value, 0);
const max = computed(() => Math.max(1, ...props.bars.map(total)));
const hasNotes = computed(() => props.bars.some(bar => bar.note));
// Narrower gaps as the bars get many, so that a season still fits on a phone.
const gap = computed(() => (props.bars.length > 40 ? 'gap-px' : props.bars.length > 20 ? 'gap-0.5' : 'gap-1'));
// Centered labels wider than their narrow bars keep within the chart at both ends.
const labelAlign = (index: number) => {
  if (!props.centered) return 'items-start';
  if (props.bars.length <= 10) return 'items-center';
  return index === 0 ? 'items-start' : index === props.bars.length - 1 ? 'items-end' : 'items-center';
};
</script>
