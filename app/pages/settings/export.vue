<template>
  <UDashboardPanel id="settings-export">
    <template #header>
      <AppNavbar :title="t('settings.export.title')" back="/settings" />
    </template>

    <template #body>
      <!-- One format for now: the others (plain CSV, Darwin Core, Faune-France) will be cards like this one. -->
      <UCard class="w-full max-w-2xl">
        <template #header>
          <div class="space-y-1.5">
            <h2><InaturalistLogo class="text-highlighted h-5 w-auto" /></h2>
            <p class="text-muted text-sm">{{ t('export.inaturalist') }}</p>
          </div>
        </template>

        <div class="space-y-5">
          <div class="space-y-3">
            <div class="flex flex-wrap items-center gap-2">
              <UTabs v-model="period" :items="periods" :content="false" size="sm" data-export-period />
              <USelect v-if="sites.length > 1" v-model="site" :items="siteItems" size="sm" class="w-44" />
            </div>
            <div v-if="period === 'custom'" class="grid max-w-md grid-cols-2 gap-3">
              <UFormField :label="t('export.from')">
                <DayPicker v-model="custom.from" :title="t('export.from')" :max="custom.to || today">
                  <UButton
                    :label="dayLabel(custom.from)"
                    :aria-label="`${t('export.from')} ${dayLabel(custom.from)}`"
                    trailing-icon="i-ph-calendar-blank"
                    color="neutral"
                    variant="outline"
                    class="w-full justify-between"
                    data-export-from
                  />
                </DayPicker>
              </UFormField>
              <UFormField :label="t('export.to')">
                <DayPicker v-model="custom.to" :title="t('export.to')" :min="custom.from" :max="today">
                  <UButton
                    :label="dayLabel(custom.to)"
                    :aria-label="`${t('export.to')} ${dayLabel(custom.to)}`"
                    trailing-icon="i-ph-calendar-blank"
                    color="neutral"
                    variant="outline"
                    class="w-full justify-between"
                    data-export-to
                  />
                </DayPicker>
              </UFormField>
            </div>
          </div>

          <!-- What the archive will hold: a sentence, the species only on demand. -->
          <UAlert v-if="error" color="error" variant="subtle" :title="t('export.loadFailed')" />
          <USkeleton v-else-if="!summary" class="h-14 w-full" />
          <div v-else class="space-y-1" data-export-summary>
            <p class="text-highlighted text-lg font-semibold">
              <template v-if="summary.observations">
                {{ t('export.summary', { count: summary.observations }) }}
                <span class="text-muted font-normal">
                  · {{ t('export.species', { count: summary.species.length }) }}
                </span>
              </template>
              <template v-else>{{ t('export.empty') }}</template>
            </p>
            <p v-if="notes" class="text-muted text-sm">{{ notes }}</p>

            <UCollapsible v-if="summary.observations" v-model:open="speciesOpen" class="pt-1">
              <UButton
                :label="t(speciesOpen ? 'export.hideSpecies' : 'export.showSpecies')"
                :trailing-icon="speciesOpen ? 'i-ph-caret-up' : 'i-ph-caret-down'"
                color="neutral"
                variant="link"
                size="sm"
                class="px-0"
              />
              <template #content>
                <ul class="max-w-sm space-y-1 pt-2 text-sm" data-export-species>
                  <li v-for="item in summary.species" :key="item.id" class="flex justify-between gap-3">
                    <span class="text-default truncate">{{ item.name }}</span>
                    <span class="text-muted tabular-nums">{{ item.observations }}</span>
                  </li>
                </ul>
              </template>
            </UCollapsible>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <UButton
              :label="t('export.download')"
              icon="i-ph-download-simple"
              :href="downloadUrl"
              :disabled="!summary?.observations"
              external
              download
              data-export-download
            />
            <UButton
              :label="t('export.howTo')"
              :trailing-icon="howToOpen ? 'i-ph-caret-up' : 'i-ph-caret-down'"
              color="neutral"
              variant="ghost"
              @click="howToOpen = !howToOpen"
            />
          </div>

          <div v-if="howToOpen" class="border-default space-y-3 border-t pt-4" data-export-how-to>
            <ol class="text-muted list-decimal space-y-1.5 ps-5 text-sm">
              <li>{{ t('export.steps.unzip') }}</li>
              <li>{{ t('export.steps.upload') }}</li>
              <li>{{ t('export.steps.geoprivacy', { geoprivacy: geoprivacyLabel(t, geoprivacy) }) }}</li>
            </ol>
            <p class="text-muted text-sm">{{ t('export.steps.csv') }}</p>
            <div class="flex flex-wrap gap-2">
              <UButton
                :label="t('export.steps.openUploader')"
                to="https://www.inaturalist.org/observations/upload"
                target="_blank"
                color="neutral"
                variant="outline"
                size="sm"
                trailing-icon="i-ph-arrow-up-right"
              />
              <UButton
                :label="t('export.steps.openImport')"
                to="https://www.inaturalist.org/observations/import"
                target="_blank"
                color="neutral"
                variant="ghost"
                size="sm"
                trailing-icon="i-ph-arrow-up-right"
              />
            </div>
          </div>
        </div>

        <!-- Options, folded: which birds, and how positions show (the same setting as for sending a bird). -->
        <template #footer>
          <UCollapsible v-model:open="optionsOpen">
            <UButton
              :label="t('export.options')"
              icon="i-ph-sliders-horizontal"
              :trailing-icon="optionsOpen ? 'i-ph-caret-up' : 'i-ph-caret-down'"
              color="neutral"
              variant="link"
              size="sm"
              class="px-0"
            />
            <template #content>
              <div class="space-y-5 pt-3">
                <USwitch
                  v-model="reviewedOnly"
                  :label="t('export.reviewedOnly')"
                  :description="t('export.reviewedOnlyHint', { score: formatPercent(sureScore) })"
                />
                <InaturalistGeoprivacy :model-value="geoprivacy" @changed="integrations = $event" />
              </div>
            </template>
          </UCollapsible>
        </template>
      </UCard>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
definePageMeta({ auth: 'admin' });
const t = useTranslate();
const { formatDate, formatPercent } = useFormat();
useHead({ title: () => `${t('settings.export.title')} · Oizo` });

const { data: sites } = useSites();
const { settings } = useAppSettings();
const { data: integrations } = useFetch<Integrations>('/api/integrations', { key: 'integrations' });
const geoprivacy = computed(() => integrations.value?.inaturalist.geoprivacy ?? DEFAULT_GEOPRIVACY);
const sureScore = computed(() => settings.value?.sureSpeciesScore ?? SURE_SPECIES_SCORE);

const speciesOpen = ref(false);
const howToOpen = ref(false);
const optionsOpen = ref(false);

// Days are the browser's: they are only known once in it.
const DAY = 86_400_000;
const tz = ref('');
const today = ref('');
const custom = reactive({ from: '', to: '' });
const dayLabel = (day: string) => (day ? formatDate(`${day}T00:00`, { weekday: false }) : '');
const daysAgo = (days: number) => localParts(new Date(Date.now() - days * DAY), tz.value).day;
onMounted(() => {
  tz.value = Intl.DateTimeFormat().resolvedOptions().timeZone;
  today.value = localParts(new Date(), tz.value).day;
  custom.to = today.value;
  custom.from = daysAgo(29);
});

const PERIODS = ['week', 'month', 'year', 'custom'] as const;
const period = ref<(typeof PERIODS)[number]>('week');
const periods = computed(() => PERIODS.map(value => ({ value, label: t(`export.periods.${value}`) })));
const range = computed(() => {
  if (!today.value) return null;
  if (period.value === 'custom') return { ...custom };
  if (period.value === 'year') return { from: `${today.value.slice(0, 4)}-01-01`, to: today.value };
  return { from: daysAgo(period.value === 'week' ? 6 : 29), to: today.value };
});

const ALL = 'all';
const site = ref<number | typeof ALL>(ALL);
const siteItems = computed(() => [
  { label: t('export.allSites'), value: ALL },
  ...sites.value.map(item => ({ label: item.name, value: item.id })),
]);

const reviewedOnly = ref(false);

const query = computed(() => ({
  ...range.value,
  tz: tz.value,
  reliability: (reviewedOnly.value ? 'reviewed' : 'sure') as ExportReliability,
  ...(site.value !== ALL && { site: site.value }),
}));
const ready = computed(() => exportQuerySchema.safeParse(query.value).success);

const {
  data: summary,
  error,
  execute,
} = useFetch<ExportSummary>('/api/exports/inaturalist/summary', {
  query,
  server: false,
  immediate: false,
  watch: false,
});
// Asked again when the choices change, once they make a valid export.
watchDebounced(
  query,
  () => {
    if (!ready.value) return;
    summary.value = undefined;
    execute();
  },
  { debounce: 250, deep: true },
);

/** What the summary leaves out, in one line: birds not sure enough, photos gone, sites without a position. */
const notes = computed(() => {
  if (!summary.value) return '';
  const { leftOut, withoutPhoto, unplacedSites } = summary.value;
  return [
    leftOut && t('export.leftOut', { count: leftOut }),
    withoutPhoto && t('export.withoutPhoto', { count: withoutPhoto }),
    unplacedSites.length && t('export.unplaced', { sites: unplacedSites.join(', ') }),
  ]
    .filter(Boolean)
    .join(' ');
});

const downloadUrl = computed(() =>
  ready.value
    ? `/api/exports/inaturalist?${new URLSearchParams(
        Object.entries(query.value).map(([key, value]) => [key, String(value)]),
      )}`
    : undefined,
);
</script>
