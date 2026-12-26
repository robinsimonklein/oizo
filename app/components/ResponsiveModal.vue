<template>
  <component
    :is="wide ? UModal : UDrawer"
    v-model:open="open"
    v-bind="look"
    :dismissible="dismissible"
    :title="title"
    :description="description"
  >
    <template v-if="$slots.content" #content>
      <div :class="{ 'min-h-0 overflow-y-auto pb-[env(safe-area-inset-bottom)]': !wide }"><slot name="content" /></div>
    </template>
    <template v-if="$slots.description" #description><slot name="description" /></template>
    <template v-if="$slots.body" #body><slot name="body" :sheet="!wide" /></template>
    <template v-if="$slots.footer" #footer><slot name="footer" :sheet="!wide" /></template>
  </component>
</template>

<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core';
import { UDrawer, UModal } from '#components';

// A window in the middle of a computer's screen; on a phone (below 768 px, as the tab bar), a sheet that slides up from
// the bottom, within the thumb's reach, and is dragged down to close. Its look is in `app.config.ts` (`drawer`).
const { fill, dismissible = true } = defineProps<{
  title: string;
  description?: string;
  /** The content reaches the edges and scrolls by itself (a list with its search); the sheet then takes the height. */
  fill?: boolean;
  /** Without it, only its own buttons close it: neither a tap beside it nor a drag. */
  dismissible?: boolean;
}>();
const slots = defineSlots<{
  /** `sheet`: shown in the phone's sheet. */
  body?: (_props: { sheet: boolean }) => unknown;
  /** Its buttons: one under the other in the sheet, the last one on top. Without a body, they include closing. */
  footer?: (_props: { sheet: boolean }) => unknown;
  description?: () => unknown;
  /** Instead of the whole inside; the title and the description are then only read aloud. */
  content?: () => unknown;
}>();
const open = defineModel<boolean>('open', { default: false });

const wide = useMediaQuery('(min-width: 768px)');

// What the two components do not share.
const look = computed(() =>
  wide.value
    ? { ui: fill ? { body: 'p-0 sm:p-0' } : undefined }
    : {
        close: !!slots.body && dismissible,
        ui: fill ? { content: 'h-full', body: 'flex flex-col overflow-hidden p-0' } : undefined,
      },
);
</script>
