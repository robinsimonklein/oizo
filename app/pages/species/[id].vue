<template>
  <UDashboardPanel id="species-detail" class="detail:w-[30rem] detail:flex-none">
    <template #header>
      <AppNavbar :title="shown?.name ?? t('species.title')" back="/species" back-until="detail">
        <UButton
          to="/species"
          icon="i-ph-x"
          color="neutral"
          variant="ghost"
          :aria-label="t('common.close')"
          class="detail:inline-flex hidden"
        />
      </AppNavbar>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="t('species.detailLoadFailed')" />

      <div v-else class="space-y-8">
        <!-- A profile: its portrait large and round, as in the species list, its names under it. -->
        <LoadingSkeleton v-if="!shown" kind="species" />
        <section v-else class="flex flex-col items-center gap-4 text-center">
          <div
            class="bg-elevated text-dimmed flex size-44 shrink-0 items-center justify-center overflow-hidden rounded-full sm:size-52"
            data-portrait
            :style="
              shown.coverId && {
                // The notebook's own image, already there, until the larger one is.
                background: `center / cover url('/api/detections/${shown.coverId}/crop.jpg?w=320&f=webp')`,
              }
            "
          >
            <img
              v-if="shown.coverId"
              :src="`/api/detections/${shown.coverId}/crop.jpg?w=640&f=webp`"
              :alt="shown.name"
              class="size-full object-cover"
            />
            <UIcon v-else name="i-ph-bird" class="size-12" />
          </div>
          <div class="min-w-0">
            <h2 class="text-highlighted text-2xl font-semibold tracking-tight text-balance">{{ shown.name }}</h2>
            <p class="text-muted italic">{{ shown.scientificName }}</p>
          </div>
          <div
            v-if="!shown.sure || rarity || iucn || migration || !extrasKnown"
            class="flex min-h-6 flex-wrap justify-center gap-1.5"
          >
            <UBadge v-if="!shown.sure" :label="t('visits.toReview')" color="warning" variant="subtle" />
            <UBadge
              v-if="rarity"
              :label="t(`rarity.${rarity}Here`)"
              :color="RARITY_COLORS[rarity]"
              variant="subtle"
              data-rarity
            />
            <UBadge
              v-if="iucn"
              :label="t('species.redList', { status: iucn.label })"
              :color="iucn.color"
              variant="subtle"
            />
            <UBadge v-if="migration" :label="migration" color="neutral" variant="subtle" />
            <USkeleton v-if="!extrasKnown" class="h-6 w-32" />
          </div>
        </section>

        <section class="space-y-3">
          <KeyFigures v-if="species" :figures="figures" />
          <LoadingSkeleton v-else kind="figures" :count="3" />
          <p v-if="shown" class="text-muted text-sm">
            <i18n-t keypath="species.firstSeen" scope="global" tag="span">
              <template #day><DayLabel :at="shown.firstSeen" /></template>
            </i18n-t>
            ·
            <i18n-t keypath="species.lastSeen" scope="global" tag="span">
              <template #day><DayLabel :at="shown.lastSeen" /></template>
            </i18n-t>
          </p>
          <USkeleton v-else class="h-5 w-64" />
        </section>

        <SpeciesRecentVisits :key="String(id)" :species-id="Number(id)" :total="shown?.visits ?? 0" />

        <template v-if="species">
          <SpeciesHabits :habits="species.habits">
            <SpeciesObservations
              v-if="species.observations.length"
              :species-id="species.id"
              :scientific-name="species.scientificName"
              :observations="species.observations"
            />
          </SpeciesHabits>

          <section class="space-y-2">
            <h3 class="text-highlighted text-sm font-medium">{{ t('species.favoriteHours') }}</h3>
            <MonthHourGrid :grid="monthHourGrid(species.history)" />
          </section>

          <!-- After what was seen here: what GBIF says of the sector, then of the species in general. -->
          <section v-if="species.presence" class="space-y-2">
            <h3 class="text-highlighted text-sm font-medium">
              {{
                species.presence.site ? t('rarity.presenceSite', { site: species.presence.site }) : t('rarity.presence')
              }}
            </h3>
            <SpeciesPresence :months="species.presence.months" />
          </section>

          <section v-if="extras?.info?.extract || landmarks.length || diet" class="space-y-3">
            <h3 class="text-highlighted text-sm font-medium">{{ t('species.about') }}</h3>
            <div v-if="extras?.info?.extract" class="space-y-1.5">
              <div class="flex gap-3">
                <img
                  v-if="extras.info.imageUrl"
                  :src="extras.info.imageUrl"
                  :alt="t('species.referencePhoto', { species: species.name })"
                  referrerpolicy="no-referrer"
                  class="size-24 shrink-0 rounded-md object-cover"
                />
                <p class="text-default line-clamp-6 text-sm">{{ extras.info.extract }}</p>
              </div>
              <ULink
                v-if="extras.info.wikipediaUrl"
                :to="extras.info.wikipediaUrl"
                target="_blank"
                class="text-muted text-sm underline"
              >
                {{ t('species.readMore') }}
              </ULink>
            </div>
            <dl
              v-if="landmarks.length"
              class="border-default grid grid-cols-2 gap-x-4 gap-y-2 text-sm"
              :class="{ 'border-t pt-3': extras?.info?.extract }"
            >
              <div v-for="item in landmarks" :key="item.label">
                <dt class="text-muted text-xs">{{ item.label }}</dt>
                <dd class="text-highlighted font-medium">{{ item.value }}</dd>
              </div>
            </dl>
            <div v-if="diet" class="bg-muted rounded-md px-3 py-2 text-sm">
              <p class="text-highlighted font-medium">{{ t('species.atFeeder') }}</p>
              <p class="text-default">{{ diet.feeding }}</p>
              <p class="text-muted mt-1 text-xs">{{ t('species.feedingNote') }}</p>
            </div>
          </section>
          <USkeleton v-else-if="!extrasKnown" class="h-24 w-full" />

          <SpeciesSounds
            v-if="species.sounds.length"
            :sounds="species.sounds"
            :species="species.name"
            :cover-id="species.coverId"
          />

          <LazySpeciesRangeMap
            v-if="species.hasRange"
            :key="species.id"
            :species-id="species.id"
            :species="species.name"
          />

          <section v-if="species.gallery.length" class="space-y-2">
            <h3 class="text-highlighted text-sm font-medium">{{ t('species.gallery') }}</h3>
            <ul class="grid grid-cols-4 gap-1.5">
              <li v-for="image in species.gallery" :key="image.detectionId" class="group relative">
                <ULink :to="`/visits/${image.visitId}`" :aria-label="t('species.seeVisit')">
                  <VisitThumbnail
                    :detection-id="image.detectionId"
                    fill
                    :class="{
                      'ring-inverted ring-2 ring-offset-1 ring-offset-(--ui-bg)':
                        species.pinnedId === image.detectionId,
                    }"
                  />
                </ULink>
                <!-- Shown on hover, always on the pinned image and on touch screens; not for observers. -->
                <UButton
                  v-if="mayEdit"
                  :icon="species.pinnedId === image.detectionId ? 'i-ph-push-pin-slash' : 'i-ph-push-pin'"
                  :aria-label="t(species.pinnedId === image.detectionId ? 'species.unpin' : 'species.pin')"
                  :color="species.pinnedId === image.detectionId ? 'primary' : 'neutral'"
                  variant="solid"
                  size="xs"
                  class="absolute right-1 bottom-1"
                  :class="
                    species.pinnedId === image.detectionId
                      ? ''
                      : 'opacity-0 group-focus-within:opacity-80 group-hover:opacity-80 pointer-coarse:opacity-80'
                  "
                  @click="pin(species.pinnedId === image.detectionId ? null : image.detectionId)"
                />
              </li>
            </ul>
          </section>

          <p v-if="extras" class="text-dimmed text-xs">
            {{ t('species.sources') }}
          </p>
        </template>
        <LoadingSkeleton v-else kind="charts" :count="2" />
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
const t = useTranslate();
const { formatPresence, formatLength, formatMass } = useFormat();
const route = useRoute();
const id = computed(() => ('id' in route.params ? route.params.id : ''));

const site = useSiteQuery();
const {
  data: species,
  error,
  status,
  refresh,
} = useFetch<SpeciesDetail>(() => `/api/species/${id.value}`, {
  query: { site },
  server: false,
});
useKept(`species:${id.value}`, { data: species, status }, { session: true, params: () => [site.value] });
// Opened from the notebook, which already has its portrait and names: only the rest is waited for.
const { data: notebook } = useNuxtData<SeenSpecies[]>('species');
const lastNotebook = useKeptAnswer<SeenSpecies[]>('species').read([site.value]);
const shown = computed<SeenSpecies | undefined>(
  () =>
    species.value ??
    [notebook.value, lastNotebook].flatMap(list => list ?? []).find(item => item.id === Number(id.value)),
);
// Loaded separately: the first open queries Wikidata and Wikipedia.
const { data: extras, status: extrasStatus } = useFetch<SpeciesExtras>(() => `/api/species/${id.value}/info`, {
  server: false,
});

const extrasKnown = useKept(`species-info:${id.value}`, { data: extras, status: extrasStatus }, { session: true });

// Only an uncommon or rare species in its sector is marked.
const rarity = computed(() => {
  const level = shown.value?.rarity?.level;
  return level && level !== 'common' ? level : null;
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

const { mayEdit } = useUserSession();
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
useHead({ title: () => shown.value?.name ?? t('species.title') });

const figures = computed(() => {
  const ended = (species.value?.history ?? []).filter(visit => visit.endedAt);
  const total = presence(ended);

  return [
    { label: t('nav.visits'), value: species.value?.visits },
    { label: t('species.averageDuration'), value: ended.length ? formatPresence(total / ended.length) : '–' },
    { label: t('species.totalTime'), value: formatPresence(total) },
  ];
});
</script>
