<template>
  <!-- Phones: one card of tall rows, each a full-width touch target; a row that opens a page shows a chevron.
       A pressed or focused row takes the shape of the card: its inner radius (less the border) at both ends only. -->
  <ul class="border-default divide-default bg-default divide-y overflow-hidden rounded-lg border md:hidden">
    <li v-for="item in items" :key="item.to ?? item.label">
      <component
        :is="item.to ? ULink : 'button'"
        :to="item.to"
        :type="item.to ? undefined : 'button'"
        class="text-highlighted active:bg-elevated outline-primary/25 flex h-12 w-full items-center gap-3 rounded-none px-3.5 text-start text-[0.9375rem] font-medium -outline-offset-3 focus-visible:outline-3 in-[li:first-child]:rounded-t-[calc(var(--radius-lg)-1px)] in-[li:last-child]:rounded-b-[calc(var(--radius-lg)-1px)]"
        @click="item.onSelect?.()"
      >
        <UIcon :name="item.icon" class="text-muted size-5.5 shrink-0" />
        <span class="min-w-0 grow truncate">{{ item.label }}</span>
        <UBadge v-if="item.badge" v-bind="item.badge" size="sm" class="shrink-0" />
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
import type { BadgeProps } from '@nuxt/ui';
import { ULink } from '#components';

export interface SettingsRow {
  label: string;
  icon: string;
  /** What the section has to say, at the end of its row. */
  badge?: Pick<BadgeProps, 'label' | 'color' | 'variant'>;
  to?: string;
  /** Set when the row stays selected on the pages under its own. */
  active?: boolean;
  onSelect?: () => void;
}

defineProps<{ items: SettingsRow[] }>();
</script>
