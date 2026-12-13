<template>
  <ul class="grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-5 lg:grid-cols-8">
    <li v-for="item in species" :key="item.id">
      <NuxtLink :to="`/species/${item.id}`" class="group block text-center">
        <div class="relative">
          <div class="overflow-hidden rounded-full">
            <VisitThumbnail :detection-id="item.coverId" fill class="transition-transform group-hover:scale-105" />
          </div>
          <UBadge v-if="item.isNew" :label="t('stats.new')" size="sm" class="absolute top-0 left-0" />
        </div>
        <p class="text-highlighted mt-2 text-sm leading-tight font-medium">
          <span
            class="me-1 inline-block size-2 rounded-full"
            :style="{ background: colors.get(item.id) ?? OTHER_COLOR }"
          />{{ item.name }}
        </p>
        <p class="text-muted text-xs">{{ t('summary.visits', { count: item.visits }) }}</p>
      </NuxtLink>
    </li>
  </ul>
</template>

<script setup lang="ts">
// The species of a day as portraits, the most seen first; the dot is the species' color in the day's chart.
defineProps<{ species: DaySpecies[]; colors: Map<number, string> }>();

const t = useTranslate();
</script>
