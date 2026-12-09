<template>
  <UDashboardPanel id="species-detail" class="detail:w-[30rem] detail:flex-none">
    <template #header>
      <AppNavbar :title="species?.name ?? t('species.title')" back="/species" back-until="detail">
        <UButton
          to="/species"
          icon="i-lucide-x"
          color="neutral"
          variant="ghost"
          :aria-label="t('common.close')"
          class="detail:inline-flex hidden"
        />
      </AppNavbar>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="t('species.detailLoadFailed')" />

      <template v-else-if="species">
        <div class="flex items-center gap-3">
          <div class="w-20 shrink-0">
            <VisitThumbnail :detection-id="species.coverId" fill />
          </div>
          <div class="min-w-0">
            <p class="text-muted text-sm italic">{{ species.scientificName }}</p>
            <i18n-t keypath="species.firstSeen" scope="global" tag="p" class="text-muted text-sm">
              <template #day><DayLabel :at="species.firstSeen" /></template>
            </i18n-t>
            <i18n-t keypath="species.lastSeen" scope="global" tag="p" class="text-muted text-sm">
              <template #day><DayLabel :at="species.lastSeen" /></template>
            </i18n-t>
            <UBadge v-if="!species.sure" :label="t('visits.toReview')" color="warning" variant="subtle" class="mt-1" />
          </div>
        </div>

        <div v-if="extras?.info?.iucnStatus || migration" class="flex flex-wrap gap-2">
          <UBadge
            v-if="iucn"
            :label="t('species.redList', { status: iucn.label })"
            :color="iucn.color"
            variant="subtle"
            icon="i-lucide-shield"
          />
          <UBadge v-if="migration" :label="migration" color="neutral" variant="subtle" icon="i-lucide-plane" />
        </div>

        <section v-if="extras?.info?.extract" class="space-y-2">
          <div class="flex gap-3">
            <img
              v-if="extras.info.imageUrl"
              :src="extras.info.imageUrl"
              :alt="t('species.referencePhoto', { species: species.name })"
              referrerpolicy="no-referrer"
              class="h-24 w-24 shrink-0 rounded-md object-cover"
            />
            <p class="text-default line-clamp-6 text-sm">{{ extras.info.extract }}</p>
          </div>
          <ULink
            v-if="extras.info.wikipediaUrl"
            :to="extras.info.wikipediaUrl"
            target="_blank"
            class="text-muted text-xs underline"
          >
            {{ t('species.readMore') }}
          </ULink>
        </section>
        <USkeleton v-else-if="extrasPending" class="h-24 w-full" />

        <StatTiles :tiles="tiles" />

        <section v-if="habits.length" class="space-y-2">
          <h2 class="text-highlighted text-sm font-medium">{{ t('species.athome') }}</h2>
          <ul class="text-default space-y-1 text-sm">
            <li v-for="habit in habits" :key="habit.icon" class="flex items-start gap-2">
              <UIcon :name="habit.icon" class="text-muted mt-0.5 size-4 shrink-0" />
              <span v-if="habit.season">
                <i18n-t v-if="habit.season.single" keypath="species.habits.oneDay" scope="global" tag="span">
                  <template #day><DayLabel :at="habit.season.first" sentence /></template>
                </i18n-t>
                <i18n-t v-else keypath="species.habits.season" scope="global" tag="span">
                  <template #first><DayLabel :at="habit.season.first" sentence /></template>
                  <template #last><DayLabel :at="habit.season.last" sentence /></template>
                </i18n-t>
              </span>
              <template v-else>{{ habit.text }}</template>
            </li>
          </ul>
        </section>

        <section v-if="landmarks.length || diet" class="space-y-2">
          <h2 class="text-highlighted text-sm font-medium">{{ t('species.landmarksTitle') }}</h2>
          <dl v-if="landmarks.length" class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <template v-for="item in landmarks" :key="item.label">
              <dt class="text-muted">{{ item.label }}</dt>
              <dd class="text-default">{{ item.value }}</dd>
            </template>
          </dl>
          <div v-if="diet" class="bg-muted rounded-md px-3 py-2 text-sm">
            <p class="text-highlighted font-medium">{{ t('species.atFeeder') }}</p>
            <p class="text-default">{{ diet.feeding }}</p>
            <p class="text-muted mt-1 text-xs">{{ t('species.feedingNote') }}</p>
          </div>
        </section>

        <section class="space-y-2">
          <h2 class="text-highlighted text-sm font-medium">{{ t('species.favoriteHours') }}</h2>
          <WeekHourGrid :grid="weekHourGrid(species.history)" />
        </section>

        <section v-if="species.gallery.length" class="space-y-2">
          <h2 class="text-highlighted text-sm font-medium">{{ t('species.gallery') }}</h2>
          <ul class="grid grid-cols-4 gap-2">
            <li v-for="image in species.gallery" :key="image.detectionId" class="relative">
              <ULink :to="`/visits/${image.visitId}`" :aria-label="t('species.seeVisit')">
                <VisitThumbnail :detection-id="image.detectionId" fill />
              </ULink>
              <UButton
                :icon="species.pinnedId === image.detectionId ? 'i-lucide-pin-off' : 'i-lucide-pin'"
                :aria-label="t(species.pinnedId === image.detectionId ? 'species.unpin' : 'species.pin')"
                :color="species.pinnedId === image.detectionId ? 'primary' : 'neutral'"
                variant="solid"
                size="xs"
                class="absolute right-1 bottom-1"
                :class="species.pinnedId === image.detectionId ? '' : 'opacity-80'"
                @click="pin(species.pinnedId === image.detectionId ? null : image.detectionId)"
              />
            </li>
          </ul>
        </section>

        <p v-if="extras" class="text-dimmed text-xs">
          {{ t('species.sources') }}
        </p>

        <UButton
          :label="t('species.seeVisits', { count: species.visits })"
          :to="{ path: '/visits', query: { species: species.id } }"
          color="neutral"
          variant="subtle"
          block
        />
      </template>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
const t = useTranslate();
const {
  formatPresence,
  formatNumber,
  formatLength,
  formatMass,
  formatPercent,
  formatTemperature,
  lowercase,
  sunriseGapLabel,
} = useFormat();
const route = useRoute();
const id = computed(() => ('id' in route.params ? route.params.id : ''));

const site = useSiteQuery();
const {
  data: species,
  error,
  refresh,
} = useFetch<SpeciesDetail>(() => `/api/species/${id.value}`, {
  query: { site },
  server: false,
});
// Loaded separately: the first open queries Wikidata and Wikipedia.
const { data: extras, pending: extrasPending } = useFetch<SpeciesExtras>(() => `/api/species/${id.value}/info`, {
  query: { site },
  server: false,
});

const iucn = computed(() => {
  const status = extras.value?.info?.iucnStatus;
  return status && IUCN_COLORS[status] ? { label: t(`species.iucn.${status}`), color: IUCN_COLORS[status] } : null;
});
const migration = computed(() => {
  const value = extras.value?.traits?.migration;
  return value && MIGRATIONS[value] ? t(`species.migration.${MIGRATIONS[value]}`) : null;
});
const diet = computed(() => {
  const id = DIETS[extras.value?.traits?.trophicNiche ?? ''];
  return id ? { label: t(`species.diet.${id}.label`), feeding: t(`species.diet.${id}.feeding`) } : null;
});

const landmarks = computed(() => {
  const { info, traits } = extras.value ?? {};
  const habitat = HABITATS[traits?.habitat ?? ''];
  return [
    info?.lengthCm && { label: t('species.landmarks.size'), value: formatLength(info.lengthCm) },
    info?.wingspanCm && { label: t('species.landmarks.wingspan'), value: formatLength(info.wingspanCm) },
    traits?.mass && { label: t('species.landmarks.mass'), value: formatMass(traits.mass) },
    traits?.wing && { label: t('species.landmarks.wing'), value: formatLength(traits.wing / 10, 1) },
    diet.value && { label: t('species.landmarks.diet'), value: diet.value.label },
    habitat && { label: t('species.landmarks.habitat'), value: t(`species.habitat.${habitat}`) },
  ].filter(item => !!item) as { label: string; value: string }[];
});

const habits = computed(() => {
  const value = extras.value?.habits;
  if (!value) return [];
  const lines: { icon: string; text?: string; season?: { first: string; last: string; single: boolean } }[] = [];
  if (value.afterSunrise !== null) {
    const when = lowercase(sunriseGapLabel(value.afterSunrise));
    lines.push({ icon: 'i-lucide-sunrise', text: t('species.habits.firstOfDay', { when }) });
  }
  if (value.maxBirds > 1) {
    lines.push({
      icon: 'i-lucide-users',
      text: t('species.habits.together', { max: value.maxBirds, average: formatNumber(value.averageBirds, 1) }),
    });
  }
  if (value.seasonFirst && value.seasonLast) {
    lines.push({
      icon: 'i-lucide-calendar',
      season: {
        first: value.seasonFirst,
        last: value.seasonLast,
        // The day in the browser's time zone.
        single: new Date(value.seasonFirst).toDateString() === new Date(value.seasonLast).toDateString(),
      },
    });
  }
  if (value.temperature) {
    const { min, max, average } = value.temperature;
    const wet =
      value.wetShare !== null && value.wetShare > 0
        ? t('species.habits.wet', { share: formatPercent(value.wetShare) })
        : '';
    lines.push({
      icon: 'i-lucide-thermometer',
      text: t('species.habits.temperature', {
        min: formatTemperature(min),
        max: formatTemperature(max),
        average: formatTemperature(average),
        wet,
      }),
    });
  }
  return lines;
});

const toast = useToast();
const pin = async (detectionId: string | null) => {
  try {
    await $fetch(`/api/species/${id.value}/cover`, { method: 'PUT', body: { detectionId } });
    await refresh();
    toast.add({ title: t(detectionId ? 'species.pinned' : 'species.unpinned'), color: 'success' });
  } catch {
    toast.add({ title: t('species.pinFailed'), color: 'error' });
  }
};
useHead({ title: () => `${species.value?.name ?? t('species.title')} · Oizo` });

const tiles = computed(() => {
  const ended = (species.value?.history ?? []).filter(visit => visit.endedAt);
  const total = presence(ended.map(visit => ({ ...visit, speciesId: null })));

  return [
    { label: t('nav.visits'), value: species.value?.visits },
    { label: t('species.averageDuration'), value: ended.length ? formatPresence(total / ended.length) : '–' },
    { label: t('species.totalTime'), value: formatPresence(total) },
  ];
});
</script>
