<template>
  <section ref="section" class="space-y-2">
    <div>
      <h3 class="text-highlighted text-sm font-medium">{{ t('species.range.title') }}</h3>
      <p class="text-muted text-xs">{{ about }}</p>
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
        <clipPath :id="`${clip}-land`"><path :d="land.path" clip-rule="evenodd" /></clipPath>
        <path :d="land.path" class="fill-(--ui-bg-accented)" />
        <g :clip-path="range.atSea ? undefined : `url(#${clip}-land)`">
          <path v-if="!range.seasons.length" :d="range.path" class="fill-primary" />
          <template v-else>
            <clipPath :id="`${clip}-range`"><path :d="range.path" clip-rule="evenodd" /></clipPath>
            <!-- Each season's line covers the seam with the next one. -->
            <g :clip-path="`url(#${clip}-range)`" stroke-width="2">
              <path
                v-for="{ season, path } in range.seasons"
                :key="season"
                :d="path"
                :fill="COLORS[season]"
                :stroke="COLORS[season]"
              />
            </g>
          </template>
        </g>
      </svg>
      <p v-else-if="error" class="text-muted flex size-full items-center justify-center p-4 text-sm" role="status">
        {{ t('species.range.unavailable') }}
      </p>
      <USkeleton v-else class="size-full rounded-none" />
    </div>
    <ul v-if="range?.seasons.length" class="text-default flex flex-wrap gap-x-4 gap-y-1 text-xs">
      <li v-for="{ season } in range.seasons" :key="season" class="flex items-center gap-1.5">
        <span class="size-2.5 shrink-0 rounded-full" :style="{ background: COLORS[season] }" />
        {{ t(`species.range.seasons.${season}`) }}
      </li>
    </ul>
    <p v-if="range" class="text-muted text-xs">
      <a :href="range.source" target="_blank" rel="noopener" class="underline-offset-2 hover:underline">{{
        t(range.seasons.length ? 'species.range.sources' : 'species.range.source')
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

const COLORS: Record<SpeciesRange['seasons'][number]['season'], string> = {
  year: 'var(--ui-primary)',
  summer: 'var(--range-summer)',
  winter: 'var(--range-winter)',
  passage: 'var(--range-passage)',
  unknown: 'var(--ui-text-dimmed)',
};
const about = computed(() => {
  if (!range.value) return t('species.range.about');
  return t(range.value.seasons.length ? 'species.range.months' : 'species.range.allSeasons');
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
