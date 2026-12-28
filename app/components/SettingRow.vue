<template>
  <!-- A setting in a card of rows (`<ul>`): its value, and the panel a tap on the row opens. With a control of its own
       (the slot: a switch, a select), the row itself is not pressed. -->
  <li>
    <component
      :is="$slots.default ? 'div' : 'button'"
      :type="$slots.default ? undefined : 'button'"
      class="flex min-h-12 w-full items-center gap-3 px-3.5 py-2 text-start text-[0.9375rem]"
      :class="
        !$slots.default &&
        'hover:bg-elevated active:bg-elevated outline-primary/25 cursor-pointer -outline-offset-3 focus-visible:outline-3'
      "
      @click="!$slots.default && emit('open')"
    >
      <img v-if="logo" :src="logo" alt="" class="size-7 shrink-0 object-contain" />
      <UIcon v-else-if="icon" :name="icon" class="text-muted size-5.5 shrink-0" />
      <span class="min-w-0 grow">
        <span class="text-highlighted block font-medium">{{ label }}</span>
        <span v-if="hint" class="block text-[0.8125rem]" :class="warning ? 'text-warning' : 'text-muted'">
          {{ hint }}
        </span>
      </span>
      <slot>
        <span class="text-muted max-w-1/2 shrink-0 truncate">{{ value }}</span>
        <UIcon name="i-ph-caret-right" class="text-dimmed size-4 shrink-0" />
      </slot>
    </component>
  </li>
</template>

<script setup lang="ts">
defineProps<{
  label: string;
  icon?: string;
  /** Address of a service's logo, instead of the icon. */
  logo?: string;
  value?: string;
  /** A line under the label: what the value does not say, or what is wrong (`warning`). */
  hint?: string;
  warning?: boolean;
}>();
const emit = defineEmits<{ open: [] }>();
defineSlots<{ default?: () => unknown }>();
</script>
