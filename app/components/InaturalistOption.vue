<template>
  <!-- One of the choices of a sending: what it is now, and under it, once pressed, the way to change it. -->
  <li :data-option="label">
    <button
      type="button"
      class="hover:bg-elevated active:bg-elevated outline-primary/25 flex min-h-14 w-full cursor-pointer items-center gap-3 px-3 py-2 text-start text-[0.9375rem] -outline-offset-3 focus-visible:outline-3"
      :aria-expanded="open"
      @click="open = !open"
    >
      <span class="text-muted w-26 shrink-0">{{ label }}</span>
      <span class="min-w-0 grow">
        <span class="block truncate" :class="empty ? 'text-muted' : 'text-highlighted font-medium'">
          <slot name="value" />
        </span>
        <span v-if="hint" class="text-muted block truncate text-[0.8125rem]">{{ hint }}</span>
      </span>
      <UIcon
        name="i-ph-caret-down"
        class="text-dimmed size-4 shrink-0 transition-transform"
        :class="open && 'rotate-180'"
      />
    </button>
    <!-- Kept while closed: the sound is asked for before anyone listens to it. -->
    <div v-show="open" class="px-3 pt-1 pb-3"><slot :open="open" /></div>
  </li>
</template>

<script setup lang="ts">
defineProps<{
  label: string;
  /** A line under the value. */
  hint?: string;
  /** Nothing chosen yet: its value only invites to. */
  empty?: boolean;
}>();
const open = defineModel<boolean>('open', { default: false });
defineSlots<{ value: () => unknown; default: (_props: { open: boolean }) => unknown }>();
</script>
