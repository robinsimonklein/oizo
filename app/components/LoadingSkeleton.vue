<template>
  <div role="status" :aria-label="t('common.loading')" aria-busy="true">
    <!-- A day of the visits list: its header, its hours, then its rows as `VisitRow` lays them out. -->
    <div v-if="kind === 'rows'" class="space-y-1">
      <div class="flex items-baseline justify-between gap-2 px-1">
        <USkeleton class="h-4 w-24" />
        <USkeleton class="h-3 w-28" />
      </div>
      <USkeleton class="mx-1 mt-1 mb-2 h-5" />
      <div v-for="index in count" :key="index" class="flex items-center gap-3 p-2">
        <div class="flex w-11 shrink-0 flex-col items-end gap-1">
          <USkeleton class="h-4 w-10" />
          <USkeleton class="h-3 w-7" />
        </div>
        <USkeleton class="size-16 shrink-0 rounded-md" />
        <div class="min-w-0 grow space-y-1.5">
          <USkeleton class="h-4 w-2/5" />
          <USkeleton class="h-4 w-1/4" />
        </div>
      </div>
    </div>

    <!-- A day's thread: its headline, then its entries as `DayThread` lays them out. -->
    <div v-else-if="kind === 'thread'" class="space-y-6">
      <div class="space-y-2">
        <USkeleton class="h-4 w-36" />
        <USkeleton class="h-7 w-52" />
        <USkeleton class="h-4 w-40" />
      </div>
      <div class="space-y-5">
        <div v-for="index in count" :key="index" class="flex gap-2.5">
          <USkeleton class="h-4 w-10 shrink-0" />
          <USkeleton class="mt-1.5 size-2 shrink-0 rounded-full" />
          <div class="min-w-0 grow space-y-1.5 ps-0.5">
            <USkeleton class="h-4 w-3/5" />
            <USkeleton class="h-3 w-1/4" />
          </div>
          <USkeleton class="aspect-4/3 w-21 shrink-0 rounded-lg" />
        </div>
      </div>
    </div>

    <!-- Species as `SpeciesPortrait`: round, its name and a line under it. -->
    <div v-else-if="kind === 'portraits'" class="space-y-6">
      <div class="space-y-2">
        <USkeleton class="h-8 w-48" />
        <USkeleton class="h-4 w-36" />
      </div>
      <div class="grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-x-4 gap-y-6">
        <div v-for="index in count" :key="index" class="flex flex-col items-center">
          <USkeleton class="aspect-square w-full rounded-full" />
          <USkeleton class="mt-2 h-4 w-4/5" />
          <USkeleton class="mt-1.5 h-3 w-1/2" />
        </div>
      </div>
    </div>

    <!-- `KeyFigures`: a label over a large number. -->
    <div v-else-if="kind === 'figures'" class="flex flex-wrap gap-x-8 gap-y-3">
      <div v-for="index in count" :key="index" class="space-y-1.5">
        <USkeleton class="h-4 w-16" />
        <USkeleton class="h-7 w-12" />
      </div>
    </div>

    <!-- Charts (today, stats): a title over a block of their size. -->
    <div v-else-if="kind === 'charts'" class="space-y-8">
      <div v-for="index in count" :key="index" class="space-y-3">
        <USkeleton class="h-4 w-32" />
        <USkeleton class="h-32 w-full" />
      </div>
    </div>

    <!-- A visit's heading: when and where, who came. -->
    <div v-else-if="kind === 'heading'" class="flex h-14 flex-col justify-between">
      <USkeleton class="h-4 w-64 max-w-full" />
      <USkeleton class="h-8 w-48" />
    </div>

    <!-- A visit under its video: its sound, folded, then its species. -->
    <div v-else-if="kind === 'visit'" class="space-y-7">
      <USkeleton v-if="sound" class="h-9.5 rounded-lg" />
      <div class="space-y-3">
        <USkeleton class="h-4 w-24" />
        <USkeleton v-for="index in count" :key="index" class="h-12 w-full" />
      </div>
    </div>

    <!-- A species' profile: its portrait large and round, its names under it, its badges. -->
    <div v-else-if="kind === 'species'" class="flex flex-col items-center gap-4">
      <USkeleton class="size-44 rounded-full sm:size-52" />
      <div class="flex h-14 flex-col items-center justify-between">
        <USkeleton class="h-7 w-40" />
        <USkeleton class="h-4 w-32" />
      </div>
      <USkeleton class="h-6 w-32" />
    </div>

    <!-- A row of cards, as "Latest visits": its title, then images with two lines under each. -->
    <div v-else-if="kind === 'cards'" class="space-y-2">
      <USkeleton class="h-5 w-32" />
      <div class="-me-4 flex gap-3 overflow-hidden sm:-me-6">
        <div v-for="index in count" :key="index" class="w-40 shrink-0">
          <USkeleton class="aspect-4/3 w-full rounded-lg" />
          <div class="mt-1.5 flex h-9 flex-col justify-between py-0.5">
            <USkeleton class="h-4 w-24" />
            <USkeleton class="h-3 w-32" />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
// What a page will show, drawn in gray while its data arrives: the same shapes and sizes, so that nothing jumps when it
// does, and never the "nothing here" message of an empty list.
withDefaults(
  defineProps<{
    kind: 'rows' | 'thread' | 'portraits' | 'figures' | 'charts' | 'heading' | 'visit' | 'species' | 'cards';
    count?: number;
    /** A visit whose sound probably has something to show. */
    sound?: boolean;
  }>(),
  { count: 6 },
);

const t = useTranslate();
</script>
