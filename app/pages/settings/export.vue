<template>
  <UDashboardPanel id="settings-export">
    <template #header>
      <AppNavbar :title="t('settings.export.title')" back="/settings" />
    </template>

    <template #body>
      <div class="w-full max-w-2xl space-y-6">
        <p class="text-muted text-sm">{{ t('export.intro') }}</p>

        <!-- One format for now: the others (plain CSV, Darwin Core, Faune-France) will be chosen here. -->
        <section class="border-default space-y-5 rounded-lg border p-4">
          <header class="space-y-1">
            <h2 class="text-highlighted font-medium">{{ t('export.formats.inaturalist.label') }}</h2>
            <p class="text-muted text-sm">{{ t('export.formats.inaturalist.description') }}</p>
          </header>

          <div class="grid gap-4 sm:grid-cols-2">
            <UFormField :label="t('export.from')">
              <UInput v-model="from" type="date" :max="to || undefined" class="w-full" data-export-from />
            </UFormField>
            <UFormField :label="t('export.to')">
              <UInput v-model="to" type="date" :min="from || undefined" :max="today" class="w-full" data-export-to />
            </UFormField>
            <UFormField v-if="sites.length > 1" :label="t('export.site')" class="sm:col-span-2">
              <USelect v-model="site" :items="siteItems" class="w-full" />
            </UFormField>
            <UFormField :label="t('export.reliability')" class="sm:col-span-2">
              <URadioGroup v-model="reliability" :items="reliabilities" />
            </UFormField>
            <UFormField :label="t('export.geoprivacy')" class="sm:col-span-2">
              <USelect v-model="geoprivacy" :items="geoprivacies" class="w-full sm:w-60" />
            </UFormField>
          </div>

          <UAlert v-if="error" color="error" variant="subtle" :title="t('export.loadFailed')" />
          <USkeleton v-else-if="!summary" class="h-12 w-full" />
          <div v-else class="space-y-3" data-export-summary>
            <p class="text-highlighted font-medium">
              {{ t('export.summary', { count: summary.observations })
              }}<template v-if="summary.species.length">
                · {{ t('export.species', { count: summary.species.length }) }}</template
              >
            </p>
            <p v-if="!summary.observations" class="text-muted text-sm">{{ t('export.empty') }}</p>
            <ul v-else class="flex flex-wrap gap-1.5">
              <li v-for="item in summary.species" :key="item.id">
                <UBadge color="neutral" variant="outline">
                  {{ item.name }}<span class="text-muted ms-0.5">{{ item.observations }}</span>
                </UBadge>
              </li>
            </ul>
            <div class="text-muted space-y-1 text-sm">
              <p v-if="summary.leftOut">{{ t('export.leftOut', { count: summary.leftOut }) }}</p>
              <p v-if="summary.withoutPhoto">{{ t('export.withoutPhoto', { count: summary.withoutPhoto }) }}</p>
              <p v-if="summary.unplacedSites.length">
                {{ t('export.unplaced', { sites: summary.unplacedSites.join(', ') }) }}
              </p>
            </div>
          </div>

          <UButton
            :label="t('export.download')"
            icon="i-ph-download-simple"
            :href="downloadUrl"
            :disabled="!summary?.observations"
            external
            download
            data-export-download
          />
        </section>

        <section class="space-y-3">
          <h2 class="text-highlighted text-sm font-medium">{{ t('export.steps.title') }}</h2>
          <ol class="text-muted list-decimal space-y-1.5 ps-5 text-sm">
            <li>{{ t('export.steps.unzip') }}</li>
            <li>{{ t('export.steps.upload') }}</li>
            <li>{{ t('export.steps.geoprivacy') }}</li>
            <li>{{ t('export.steps.csv') }}</li>
          </ol>
          <div class="flex flex-wrap gap-2">
            <UButton
              :label="t('export.steps.openUploader')"
              to="https://www.inaturalist.org/observations/upload"
              target="_blank"
              color="neutral"
              variant="outline"
              trailing-icon="i-ph-arrow-up-right"
            />
            <UButton
              :label="t('export.steps.openImport')"
              to="https://www.inaturalist.org/observations/import"
              target="_blank"
              color="neutral"
              variant="ghost"
              trailing-icon="i-ph-arrow-up-right"
            />
          </div>
        </section>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
definePageMeta({ auth: 'admin' });
const t = useTranslate();
const { formatPercent } = useFormat();
useHead({ title: () => `${t('settings.export.title')} · Oizo` });

const { data: sites } = useSites();
const { settings } = useAppSettings();

// Days are the browser's: they are only known once in it.
const tz = ref('');
const today = ref('');
const from = ref('');
const to = ref('');
onMounted(() => {
  tz.value = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const now = new Date();
  today.value = localParts(now, tz.value).day;
  to.value = today.value;
  from.value = localParts(new Date(now.getTime() - 6 * 86_400_000), tz.value).day;
});

const ALL = 'all';
const site = ref<number | typeof ALL>(ALL);
const siteItems = computed(() => [
  { label: t('export.allSites'), value: ALL },
  ...sites.value.map(item => ({ label: item.name, value: item.id })),
]);

const reliability = ref<ExportReliability>('sure');
const reliabilities = computed(() =>
  EXPORT_RELIABILITIES.map(value => ({
    value,
    label: t(`export.reliabilities.${value}`, {
      score: formatPercent(settings.value?.sureSpeciesScore ?? SURE_SPECIES_SCORE),
    }),
  })),
);

const geoprivacy = ref<Geoprivacy>('obscured');
const geoprivacies = computed(() => GEOPRIVACIES.map(value => ({ value, label: t(`export.geoprivacies.${value}`) })));

const query = computed(() => ({
  from: from.value,
  to: to.value,
  tz: tz.value,
  reliability: reliability.value,
  geoprivacy: geoprivacy.value,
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

const downloadUrl = computed(() =>
  ready.value
    ? `/api/exports/inaturalist?${new URLSearchParams(
        Object.entries(query.value).map(([key, value]) => [key, String(value)]),
      )}`
    : undefined,
);
</script>
