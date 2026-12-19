<template>
  <ul class="grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-5 lg:grid-cols-8">
    <li v-for="item in species" :key="item.id">
      <SpeciesPortrait
        :id="item.id"
        :name="item.name"
        :cover-id="item.coverId"
        :color="colors.get(item.id) ?? OTHER_COLOR"
        :is-new="item.isNew"
        :rarity="item.rarity"
      >
        {{ t('summary.visits', { count: item.visits }) }}
      </SpeciesPortrait>
    </li>
  </ul>
</template>

<script setup lang="ts">
// The species of a day as portraits, the most seen first; the dot is the species' color in the day's chart.
defineProps<{ species: DaySpecies[]; colors: Map<number, string> }>();

const t = useTranslate();
</script>
