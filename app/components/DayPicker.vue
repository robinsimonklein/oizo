<template>
  <UPopover v-if="wide" v-model:open="open" :content="{ align }">
    <slot />
    <template #content><UCalendar v-bind="calendar" class="p-2" @update:model-value="pick" /></template>
  </UPopover>
  <UDrawer v-else v-model:open="open" :title="title" close>
    <slot />
    <template #body>
      <!-- Days of 44 px to touch. -->
      <UCalendar
        v-bind="calendar"
        size="lg"
        :ui="{ cellTrigger: 'mx-auto size-11', headCell: 'text-sm' }"
        @update:model-value="pick"
      />
    </template>
  </UDrawer>
</template>

<script setup lang="ts">
import { parseDate } from '@internationalized/date';
import { useMediaQuery } from '@vueuse/core';

// A day to pick (`2026-12-08`) in Nuxt UI's calendar, opened by the button in the slot: under it on a computer, in a
// sheet on a phone. Not a native date field: iOS fills an empty one with today as soon as it is focused, which counted
// as a choice and closed the calendar right as it opened.
const {
  min,
  max,
  align = 'start',
} = defineProps<{
  /** What the sheet is for. */
  title: string;
  min?: string;
  max?: string;
  align?: 'start' | 'center' | 'end';
}>();
defineSlots<{ default: () => unknown }>();
const day = defineModel<string>();
const open = ref(false);

const wide = useMediaQuery('(min-width: 768px)');
const { intlLocale } = useFormat();
// A day read from an address may not exist (`2026-02-31`): none is then chosen.
const parsed = (value: string | undefined) => {
  try {
    return value ? parseDate(value) : undefined;
  } catch {
    return undefined;
  }
};
const calendar = computed(() => ({
  modelValue: parsed(day.value),
  minValue: parsed(min),
  maxValue: parsed(max),
  // The language's names and first day of the week.
  locale: intlLocale.value,
  // Pressing the chosen day again keeps it.
  preventDeselect: true,
}));

const pick = (value: unknown) => {
  if (!value) return;
  day.value = String(value);
  open.value = false;
};
</script>
