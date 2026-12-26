<template>
  <UModal
    v-if="wide"
    v-model:open="open"
    :title="title"
    :description="description"
    :ui="fill ? { body: 'p-0 sm:p-0' } : undefined"
  >
    <template v-if="$slots.body" #body><slot name="body" :sheet="false" /></template>
    <template v-if="$slots.footer" #footer><slot name="footer" :sheet="false" /></template>
  </UModal>

  <UDrawer
    v-else
    v-model:open="open"
    :title="title"
    :description="description"
    :close="!$slots.footer"
    :ui="fill ? { content: 'h-full', body: 'flex flex-col overflow-hidden p-0' } : undefined"
  >
    <template v-if="$slots.body" #body><slot name="body" :sheet="true" /></template>
    <template v-if="$slots.footer" #footer><slot name="footer" :sheet="true" /></template>
  </UDrawer>
</template>

<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core';

// A window in the middle of a computer's screen; on a phone (below 768 px, as the tab bar), a sheet that slides up from
// the bottom, within the thumb's reach, and is dragged down to close. Its look is in `app.config.ts` (`drawer`).
defineProps<{
  title: string;
  description?: string;
  /** The content reaches the edges and scrolls by itself (a list with its search); the sheet then takes the height. */
  fill?: boolean;
}>();
defineSlots<{
  /** `sheet`: shown in the phone's sheet. */
  body?: (_props: { sheet: boolean }) => unknown;
  /** Its buttons, closing included: one under the other in the sheet, the last one on top, without a cross above. */
  footer?: (_props: { sheet: boolean }) => unknown;
}>();
const open = defineModel<boolean>('open', { default: false });

const wide = useMediaQuery('(min-width: 768px)');
</script>
