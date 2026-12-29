<template>
  <UCollapsible v-if="weather" v-model:open="weatherOpen">
    <UButton
      :label="t('stats.byWeather')"
      :trailing-icon="weatherOpen ? 'i-ph-caret-up' : 'i-ph-caret-down'"
      color="neutral"
      variant="link"
      class="text-highlighted px-0"
    />
    <template #content>
      <div class="space-y-3 pt-2">
        <p class="text-muted text-sm">{{ t('stats.byWeatherHint', { hours: FEW_HOURS }) }}</p>
        <div class="grid gap-6 sm:grid-cols-[2fr_3fr]">
          <div v-for="chart in weather" :key="chart.title" class="space-y-2" :class="{ 'sm:col-span-2': chart.wide }">
            <h4 class="text-muted text-xs">{{ chart.title }}</h4>
            <StackedBars :bars="chart.bars" :caption="chart.caption" centered height="h-20" />
            <p v-if="chart.note" class="text-muted text-sm">{{ chart.note }}</p>
          </div>
        </div>
      </div>
    </template>
  </UCollapsible>
</template>

<script setup lang="ts">
import type { StackedBar } from '~/components/StackedBars.vue';

// The visits of a period by weather, for the curious: rain or snow, temperature, and the days compared with the
// seasonal normal. Nothing without the weather of a placed site.
const { data, now } = defineProps<{ data: StatsData; now: Date }>();

const t = useTranslate();
const { formatNumber, formatTemperature, temperatureBandLabel } = useFormat();

// How far the period's days were from the seasonal normal, on average.
const normalSummary = computed(() => {
  const gap = normalGaps(data, now).mean;
  if (gap === null) return undefined;
  return t(`stats.normalGap.${anomalyKind(gap)}`, { gap: formatTemperature(Math.abs(gap)) });
});

// Closed at first: a detail for the curious.
const weatherOpen = ref(false);
// Visits per daylight hour by weather; a kind of weather with too few hours behind it is gray.
const WEATHER_COLOR = 'color-mix(in oklab, var(--ui-primary) 60%, transparent)';
const weather = computed(() => {
  if (!data.weather.length) return null;
  const { precipitation, temperature, anomaly } = weatherAffluence(data);
  if (!precipitation.length) return null;
  const bars = <Key,>(items: Affluence<Key>[], label: (_key: Key) => string): StackedBar[] =>
    items.map(({ key, perHour, hours }) => ({
      key: String(key),
      label: label(key),
      sublabel: t('stats.affluenceHours', { hours: formatNumber(hours) }),
      title: t('stats.affluenceTitle', {
        label: label(key),
        perHour: formatNumber(perHour, 1),
        hours: formatNumber(hours),
      }),
      parts: [{ key: 'visits', value: perHour, color: hours < FEW_HOURS ? OTHER_COLOR : WEATHER_COLOR }],
      note: formatNumber(perHour, 1),
    }));
  return [
    {
      title: t('stats.rainOrSnow'),
      caption: t('stats.visitsPerHourByRain'),
      bars: bars(precipitation, kind => t(`weather.precipitation.${kind}`)),
      note: undefined as string | undefined,
      wide: false,
    },
    {
      title: t('stats.temperature'),
      caption: t('stats.visitsPerHourByTemperature'),
      bars: bars(temperature, band => temperatureBandLabel(band)),
      note: undefined,
      wide: false,
    },
    // Days compared with the seasonal normal, once the site's normals are known.
    ...(anomaly.length
      ? [
          {
            title: t('stats.comparedWithNormal'),
            caption: t('stats.visitsPerHourByNormal'),
            bars: bars(anomaly, band => t(`stats.normalBands.${band}`)),
            note: [
              t('stats.normalHint', {
                near: formatTemperature(NEAR_NORMAL),
                far: formatTemperature(FAR_FROM_NORMAL),
                from: NORMAL_PERIOD.from,
                to: NORMAL_PERIOD.to,
              }),
              normalSummary.value,
            ]
              .filter(Boolean)
              .join(' '),
            wide: true,
          },
        ]
      : []),
  ];
});
</script>
