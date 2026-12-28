<template>
  <section class="space-y-2">
    <h2 class="text-muted text-sm font-medium">{{ t('integrations.netatmo.stationsTitle') }}</h2>
    <ul class="divide-default border-default divide-y overflow-hidden rounded-lg border">
      <li v-for="site in sites" :key="site.id">
        <ULink
          :to="`/settings/sites/${site.id}`"
          class="hover:bg-elevated active:bg-elevated outline-primary/25 block space-y-3 px-3.5 py-3 -outline-offset-3 focus-visible:outline-3"
        >
          <span class="flex items-center gap-3">
            <span class="min-w-0 grow">
              <span class="text-highlighted block font-medium">{{ site.name }}</span>
              <span class="text-muted block text-[0.8125rem]">
                <template v-if="site.station">
                  {{ site.station.name }}
                  <template v-if="site.station.reading">
                    · <NuxtTime :datetime="site.station.reading.at" :locale="intlLocale" relative />
                  </template>
                </template>
                <template v-else>{{ t('integrations.netatmo.noStation') }}</template>
              </span>
            </span>
            <UIcon name="i-ph-caret-right" class="text-dimmed size-4 shrink-0" />
          </span>
          <span v-if="site.station?.lastError" class="text-warning block text-[0.8125rem]">
            {{ site.station.lastError }}
          </span>
          <span v-if="site.measures.length" class="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <span v-for="measure in site.measures" :key="measure.field">
              <span class="text-highlighted block text-xl font-semibold tabular-nums">{{ measure.value }}</span>
              <span class="text-muted block text-[0.8125rem] first-letter:uppercase">
                {{ t(`weather.fields.${measure.field}`) }}
              </span>
            </span>
          </span>
        </ULink>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
// What Netatmo gives each site now. A site's station is chosen on its own page.
const { stations } = defineProps<{ stations: StationSummary[] }>();

const t = useTranslate();
const { intlLocale, formatTemperature, formatPercent, formatRainfall, formatWind } = useFormat();
const { data: allSites } = useSites();

const formats: Record<StationField, (_value: number) => string> = {
  temperature: formatTemperature,
  humidity: value => formatPercent(value / 100),
  precipitation: formatRainfall,
  windSpeed: formatWind,
};

const sites = computed(() =>
  allSites.value.map(({ id, name }) => {
    const station = stations.find(item => item.siteId === id);
    return {
      id,
      name,
      station,
      measures: STATION_FIELDS.flatMap(field => {
        const value = station?.reading?.[field];
        return typeof value === 'number' ? [{ field, value: formats[field](value) }] : [];
      }),
    };
  }),
);
</script>
