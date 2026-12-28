<template>
  <NuxtLink
    :to="to"
    class="border-default hover:bg-elevated active:bg-elevated outline-primary/25 block space-y-4 rounded-lg border p-4 focus-visible:outline-3"
  >
    <div class="flex items-center gap-3">
      <UIcon :name="icon" class="text-muted size-5.5 shrink-0" />
      <div class="min-w-0 grow">
        <h2 class="text-highlighted truncate text-[0.9375rem] font-medium">{{ title }}</h2>
        <p class="text-muted truncate text-sm first-letter:uppercase"><slot /></p>
      </div>
      <slot name="badge" />
      <UIcon name="i-ph-caret-right" class="text-dimmed size-4 shrink-0" />
    </div>
    <slot name="figures" />
  </NuxtLink>
</template>

<script setup lang="ts">
// A card of the System screen: a line that sums it up, and a page behind it.
defineProps<{ to: string; icon: string; title: string }>();
defineSlots<{ default?: () => unknown; badge?: () => unknown; figures?: () => unknown }>();
</script>
