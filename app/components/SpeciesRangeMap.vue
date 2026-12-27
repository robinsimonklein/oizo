<template>
  <section ref="section" class="space-y-2">
    <div>
      <h3 class="text-highlighted text-sm font-medium">{{ t('species.range.title') }}</h3>
      <p class="text-muted text-xs">{{ t('species.range.about') }}</p>
    </div>
    <div class="bg-elevated/40 border-default aspect-video overflow-hidden rounded-lg border">
      <svg
        v-if="range"
        :viewBox="range.view.join(' ')"
        role="img"
        :aria-label="t('species.range.map', { species })"
        class="size-full"
        fill-rule="evenodd"
      >
        <clipPath :id="clip"><path :d="land.path" clip-rule="evenodd" /></clipPath>
        <path :d="land.path" class="fill-(--ui-bg-accented)" />
        <path :d="range.path" :clip-path="range.atSea ? undefined : `url(#${clip})`" class="fill-primary" />
      </svg>
      <p v-else-if="error" class="text-muted flex size-full items-center justify-center p-4 text-sm" role="status">
        {{ t('species.range.unavailable') }}
      </p>
      <USkeleton v-else class="size-full rounded-none" />
    </div>
    <p v-if="range" class="text-muted text-xs">
      <a :href="range.source" target="_blank" rel="noopener" class="underline-offset-2 hover:underline">{{
        t('species.range.source')
      }}</a>
      ·
      <a
        href="https://creativecommons.org/licenses/by/4.0"
        target="_blank"
        rel="noopener"
        class="underline-offset-2 hover:underline"
        >CC BY 4.0</a
      >
    </p>
  </section>
</template>

<script setup lang="ts">
import { useIntersectionObserver } from '@vueuse/core';
import land from '~/assets/world-land.json';

// Where the species lives in the world, as iNaturalist estimates it. Asked for once the map comes into view: the server
// downloads it the first time.
const props = defineProps<{ speciesId: number; species: string }>();

const t = useTranslate();
const clip = useId();
const {
  data: range,
  error,
  execute,
} = useFetch<SpeciesRange>(() => `/api/species/${props.speciesId}/range`, {
  immediate: false,
  watch: false,
  server: false,
});

const section = useTemplateRef('section');
const { stop } = useIntersectionObserver(
  section,
  ([entry]) => {
    if (!entry?.isIntersecting) return;
    stop();
    void execute();
  },
  { rootMargin: '200px' },
);
</script>
