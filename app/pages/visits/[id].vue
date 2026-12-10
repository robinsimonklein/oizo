<template>
  <UDashboardPanel id="visit-detail">
    <template #header>
      <AppNavbar :title="t('visit.title')" back="/visits" back-until="detail">
        <template v-if="visit" #title><DayLabel :at="visit.startedAt" /></template>
        <template v-if="visit">
          <UButton
            icon="i-lucide-star"
            :color="visit.favorite ? 'warning' : 'neutral'"
            :variant="visit.favorite ? 'soft' : 'ghost'"
            :aria-label="t(visit.favorite ? 'visit.removeFavorite' : 'visit.addFavorite')"
            :aria-pressed="visit.favorite"
            @click="toggleFavorite"
          />
          <UTooltip :text="t('share.action')">
            <UButton
              icon="i-lucide-share-2"
              color="neutral"
              variant="ghost"
              :aria-label="t('share.visitTitle')"
              @click="shareOpen = true"
            />
          </UTooltip>
          <UDropdownMenu :items="menu" :content="{ align: 'end' }">
            <UButton icon="i-lucide-ellipsis" color="neutral" variant="ghost" :aria-label="t('visit.moreActions')" />
          </UDropdownMenu>
        </template>
      </AppNavbar>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="t('visit.loadFailed')" />

      <div v-else-if="visit" class="mx-auto w-full max-w-3xl space-y-4">
        <VisitPlayer
          ref="player"
          :src="`/api/visits/${visit.id}/video/${visit.clip ? 'clip.mp4' : 'index.m3u8'}`"
          :poster="
            visit.coverId
              ? img(`/api/detections/${visit.coverId}/snapshot.jpg`, { width: 960, format: 'webp' })
              : undefined
          "
          :frame="visit.coverBox"
        />

        <div>
          <h2 class="text-highlighted text-xl font-semibold">
            <SpeciesName :species="visit.species" :identifying="visit.identifying" />
            <span v-if="visit.birds > 1">×{{ visit.birds }}</span>
          </h2>
          <p v-if="visit.species" class="text-muted flex items-center gap-2 text-sm">
            <i>{{ visit.scientificName }}</i>
            <span v-if="visit.speciesScore" class="tabular-nums">{{ formatPercent(visit.speciesScore) }}</span>
            <UBadge
              v-if="visit.reviewed"
              :label="t('visit.confirmed')"
              icon="i-lucide-check"
              color="success"
              variant="subtle"
            />
            <UBadge v-else-if="visit.toReview" :label="t('visits.toReview')" color="warning" variant="subtle" />
          </p>
          <p class="text-muted text-sm tabular-nums">
            <TimeOfDay :at="visit.startedAt" />
            <template v-if="visit.endedAt">
              → <TimeOfDay :at="visit.endedAt" /> · {{ formatDuration(visit.startedAt, visit.endedAt) }}
            </template>
            <template v-else> · {{ lowercase(t('visits.inProgress')) }}</template>
            · {{ visit.site }}
          </p>
          <p v-if="visit.weather || visit.sun" class="text-muted flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span v-if="visit.weather" class="flex items-center gap-1.5">
              <UIcon v-if="sky" :name="sky.icon" class="size-4" />
              <span v-if="visit.weather.temperature !== null" class="tabular-nums">
                {{ formatTemperature(visit.weather.temperature) }}
              </span>
              <span v-if="sky">{{ lowercase(t(`weather.sky.${sky.kind}`)) }}</span>
              <span v-if="(visit.weather.windSpeed ?? 0) >= 30"
                >, {{ t('visit.wind', { speed: formatWind(visit.weather.windSpeed!) }) }}</span
              >
              <span v-if="visit.weather.humidity !== null" class="tabular-nums"
                >· {{ t('visit.humidity', { value: formatPercent(visit.weather.humidity / 100) }) }}</span
              >
              <UTooltip v-if="stationSource" :text="stationSource.detail">
                <span class="text-dimmed text-xs">{{ t('weather.via', { source: stationSource.label }) }}</span>
              </UTooltip>
            </span>
            <span v-if="visit.sun" class="flex items-center gap-1.5">
              <UIcon :name="visit.sun.event === 'sunset' ? 'i-lucide-sunset' : 'i-lucide-sunrise'" class="size-4" />
              {{ sunMomentLabel(visit.sun) }}
            </span>
          </p>
          <VisitReview :visit="visit" class="mt-3" @reviewed="onReviewed" />
        </div>

        <section v-if="visit.companions.length" class="space-y-2">
          <h3 class="text-muted text-xs font-medium">{{ t('visit.companions') }}</h3>
          <ul class="divide-default border-default divide-y overflow-hidden rounded-lg border">
            <li v-for="companion in visit.companions" :key="companion.id">
              <VisitRow :visit="companion" />
            </li>
          </ul>
        </section>

        <section class="space-y-2">
          <h3 class="text-muted text-xs font-medium">
            {{ t('visit.detections', { count: visit.detections.length }) }}
          </h3>
          <ul class="divide-default border-default divide-y overflow-hidden rounded-lg border">
            <li v-for="(detection, index) in visit.detections" :key="detection.id" class="flex items-center">
              <button
                type="button"
                class="hover:bg-muted flex w-full cursor-pointer items-center gap-3 p-3 text-start"
                @click="play(detection.startedAt)"
              >
                <VisitThumbnail :detection-id="detection.hasSnapshot ? detection.id : null" />
                <span class="min-w-0 grow">
                  <SpeciesName
                    class="block truncate text-sm"
                    :species="detection.species"
                    :identifying="detection.identifying"
                  />
                  <span class="text-muted block text-sm tabular-nums">
                    <TimeOfDay :at="detection.startedAt" seconds />
                    <template v-if="detection.endedAt">
                      · {{ formatDuration(detection.startedAt, detection.endedAt) }}
                    </template>
                  </span>
                </span>
                <span v-if="detection.speciesScore" class="text-muted text-sm tabular-nums">
                  {{ formatPercent(detection.speciesScore) }}
                </span>
              </button>
              <UTooltip :text="t('visit.correctBird')">
                <UButton
                  icon="i-lucide-pencil"
                  color="neutral"
                  variant="ghost"
                  :aria-label="t('visit.correctBird')"
                  :loading="correcting === detection.id && saving"
                  @click="correcting = detection.id"
                />
              </UTooltip>
              <UTooltip v-if="index > 0" :text="t('visit.splitHere')">
                <UButton
                  icon="i-lucide-scissors"
                  color="neutral"
                  variant="ghost"
                  class="me-2"
                  :aria-label="t('visit.splitBefore')"
                  loading-auto
                  @click="split(detection.id)"
                />
              </UTooltip>
            </li>
          </ul>
        </section>
      </div>

      <ShareModal v-if="visit" v-model:open="shareOpen" :target="{ visitId: visit.id }" />

      <SpeciesPicker v-if="visit" v-model:open="picking" :site-id="visit.siteId" @select="correct" />

      <UModal v-model:open="dismissOpen" :title="t('visit.notABirdTitle')" :description="t('visit.notABirdHint')">
        <template #footer>
          <UButton :label="t('common.cancel')" color="neutral" variant="ghost" @click="dismissOpen = false" />
          <UButton :label="t('visit.remove')" color="error" loading-auto @click="dismiss" />
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
const img = useImage();

const t = useTranslate();
const { formatDuration, formatList, formatPercent, formatTemperature, formatWind, lowercase, sunMomentLabel } =
  useFormat();
const route = useRoute();

useHead({ title: () => `${t('visit.title')} · Oizo` });

const { data: visit, error, refresh } = useFetch<VisitDetail>(`/api/visits/${route.params.id}`, { server: false });
// While a detection waits for its identification, the detail view updates itself.
useRefresh(() => visit.value?.detections.some(detection => detection.identifying) && refresh(), 5000);

// The list alongside must follow the correction.
const onReviewed = async () => {
  await Promise.all([refresh(), refreshNuxtData('visits')]);
};

const toast = useToast();
const fail = (failure: unknown) => {
  const data = (failure as { data?: { message?: string } }).data;
  toast.add({ title: data?.message ?? t('common.error'), color: 'error' });
};

const toggleFavorite = async () => {
  try {
    await $fetch(`/api/visits/${visit.value!.id}/favorite`, {
      method: 'PUT',
      body: { favorite: !visit.value!.favorite },
    });
    await onReviewed();
  } catch (failure) {
    fail(failure);
  }
};

// Merge with a neighboring visit: the result keeps the address of the oldest one.
const merge = async (otherId: number, keepCurrent: boolean) => {
  const [into, other] = keepCurrent ? [visit.value!.id, otherId] : [otherId, visit.value!.id];
  try {
    await $fetch(`/api/visits/${into}/merge`, { method: 'POST', body: { otherId: other } });
    await refreshNuxtData('visits');
    if (keepCurrent) await refresh();
    else await navigateTo(`/visits/${into}`, { replace: true });
  } catch (failure) {
    fail(failure);
  }
};

const split = async (detectionId: string) => {
  try {
    await $fetch(`/api/visits/${visit.value!.id}/split`, { method: 'POST', body: { detectionId } });
    await onReviewed();
    toast.add({ title: t('visit.splitDone'), color: 'success' });
  } catch (failure) {
    fail(failure);
  }
};

// One bird's species, when it is not the visit's: it then joins the visit of its species.
const correcting = ref<string>();
const saving = ref(false);
const picking = computed({
  get: () => correcting.value !== undefined && !saving.value,
  set: value => !value && !saving.value && (correcting.value = undefined),
});
const correct = async (speciesId: number) => {
  const detectionId = correcting.value;
  if (!detectionId || saving.value) return;
  saving.value = true;
  try {
    const { visitId } = await $fetch<{ visitId: number | null }>(`/api/detections/${detectionId}/species`, {
      method: 'PUT',
      body: { speciesId },
    });
    if (visitId === visit.value!.id) return await onReviewed();

    toast.add({ title: t('visit.birdMoved'), color: 'success' });
    // Its only bird gone, the visit no longer exists: follow the bird.
    if (visit.value!.detections.length === 1 && visitId !== null) {
      await refreshNuxtData('visits');
      await navigateTo(`/visits/${visitId}`, { replace: true });
    } else await onReviewed();
  } catch (failure) {
    fail(failure);
  } finally {
    saving.value = false;
    correcting.value = undefined;
  }
};

const shareOpen = ref(false);

const dismissOpen = ref(false);
const dismiss = async () => {
  try {
    await $fetch(`/api/visits/${visit.value!.id}/dismiss`, { method: 'POST' });
    dismissOpen.value = false;
    await refreshNuxtData('visits');
    await navigateTo('/visits', { replace: true });
  } catch (failure) {
    fail(failure);
  }
};

const menu = computed<DropdownMenuItem[][]>(() => {
  const { previousId, nextId } = visit.value!;
  return [
    [
      {
        label: t('visit.mergePrevious'),
        icon: 'i-lucide-arrow-up-to-line',
        disabled: !previousId,
        onSelect: () => void merge(previousId!, false),
      },
      {
        label: t('visit.mergeNext'),
        icon: 'i-lucide-arrow-down-to-line',
        disabled: !nextId,
        onSelect: () => void merge(nextId!, true),
      },
    ],
    [
      {
        label: t('visit.notABird'),
        icon: 'i-lucide-ban',
        color: 'error' as const,
        onSelect: () => (dismissOpen.value = true),
      },
    ],
  ];
});

const player = useTemplateRef('player');
const sky = computed(() => skyOf(visit.value?.weather?.weatherCode ?? null));
// The site's station replaced some of Open-Meteo's values: a discreet mention, the fields in the tooltip.
const stationSource = computed(() => {
  const sources = Object.entries(visit.value?.weather?.sources ?? {});
  if (!sources.length) return null;
  const label = weatherSourceLabel(sources[0]![1]);
  const fields = formatList(sources.map(([field]) => t(`weather.fields.${field}`)));
  return { label, detail: t('weather.sourceDetail', { fields, source: label }) };
});

const play = (startedAt: string) =>
  player.value?.seek(videoPosition(visit.value!.recordings, Date.parse(visit.value!.startedAt), Date.parse(startedAt)));
</script>
