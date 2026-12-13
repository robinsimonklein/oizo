<template>
  <!-- Phones: one card of tall rows, each a full-width touch target; a row that opens a page shows a chevron. -->
  <ul class="border-default divide-default bg-default divide-y overflow-hidden rounded-lg border md:hidden">
    <li v-for="item in items" :key="item.label">
      <component
        :is="item.to ? ULink : 'button'"
        :to="item.to"
        :type="item.to ? undefined : 'button'"
        class="text-highlighted active:bg-elevated flex h-12 w-full items-center gap-3 px-3.5 text-start text-[0.9375rem] font-medium"
        @click="item.onSelect?.()"
      >
        <UIcon :name="item.icon" class="text-muted size-5.5 shrink-0" />
        <span class="min-w-0 grow truncate">{{ item.label }}</span>
        <UIcon v-if="item.to" name="i-ph-caret-right" class="text-dimmed size-4 shrink-0" />
      </component>
    </li>
    <slot />
  </ul>
  <!-- From 768 px, the list is a column next to the open section. -->
  <div class="hidden md:block">
    <UNavigationMenu :items="items" orientation="vertical" />
    <slot name="column" />
  </div>
</template>

<script setup lang="ts">
import { ULink } from '#components';

export interface SettingsRow {
  label: string;
  icon: string;
  to?: string;
  onSelect?: () => void;
}

defineProps<{ items: SettingsRow[] }>();
</script>
