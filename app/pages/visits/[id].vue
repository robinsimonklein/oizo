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

      <div v-else-if="visit" class="mx-auto w-full max-w-3xl space-y-6">
        <VisitPlayer
          ref="player"
          :src="`/api/visits/${visit.id}/video/${visit.clip ? 'clip.mp4' : 'index.m3u8'}`"
          :poster="
            visit.coverId
              ? img(`/api/detections/${visit.coverId}/snapshot.jpg`, { width: 960, format: 'webp' })
              : undefined
          "
          :frame="visit.coverBox"
          :marks="marks"
          :length="length"
        />

        <section class="space-y-1">
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 class="text-highlighted text-2xl font-semibold tracking-tight">
              <VisitSpeciesNames :species="visit.species" :identifying="visit.identifying" />
            </h2>
            <UBadge v-if="visit.toReview" :label="t('visits.toReview')" color="warning" variant="subtle" />
          </div>
          <p class="text-muted text-sm">
            {{ visit.site }}
            <template v-if="visit.birds > 1"> · {{ t('visit.together', { count: visit.birds }) }}</template>
          </p>
        </section>

        <!-- The species seen, each with its page; those to review can be confirmed or corrected here. -->
        <section v-if="visit.species.length" class="space-y-3">
          <ul class="divide-default border-default divide-y overflow-hidden rounded-lg border">
            <li v-for="group in visit.species" :key="group.id ?? 'unknown'" class="flex items-center">
              <component
                :is="group.id ? ULink : 'div'"
                v-bind="group.id ? { to: `/species/${group.id}` } : {}"
                class="flex min-w-0 grow items-center gap-3 py-2.5 ps-3 pe-2"
                :class="group.id ? 'hover:bg-muted' : ''"
              >
                <VisitThumbnail :detection-id="group.coverId" class="size-11!" />
                <span class="min-w-0 grow">
                  <span class="block truncate font-medium">
                    <SpeciesName :species="group.name" :identifying="false" />
                    <span v-if="group.birds > 1" class="text-muted"> ×{{ group.birds }}</span>
                  </span>
                  <span v-if="group.scientificName" class="text-muted block truncate text-sm italic">
                    {{ group.scientificName }}
                  </span>
                </span>
                <UBadge v-if="group.toReview" :label="t('visits.toReview')" color="warning" variant="subtle" />
                <UIcon
                  v-else-if="group.reviewed"
                  name="i-lucide-check"
                  class="text-success size-4"
                  :aria-label="t('visit.confirmed')"
                />
              </component>
              <UButton
                v-if="group.id && !group.toReview"
                icon="i-lucide-pencil"
                color="neutral"
                variant="ghost"
                size="sm"
                class="me-2"
                :aria-label="t('visit.changeSpecies')"
                @click="changing = group"
              />
            </li>
          </ul>

          <template v-if="!visit.identifying">
            <VisitReview
              v-for="group in visit.species.filter(item => item.toReview)"
              :key="group.id ?? 'unknown'"
              :visit-id="visit.id"
              :site-id="visit.siteId"
              :group="group"
              dismissable
              @reviewed="onReviewed"
              @dismiss="dismissGroup(group.id)"
            />
          </template>
        </section>

        <VisitFacts
          :started-at="visit.startedAt"
          :ended-at="visit.endedAt"
          :duration="visit.endedAt ? formatDuration(visit.startedAt, visit.endedAt) : null"
          :weather="visit.weather"
          :sun="visit.sun"
          times
        />

        <section class="space-y-2">
          <h3 class="text-muted text-sm font-medium">
            {{ t('visit.birds', { count: visit.detections.length }) }}
          </h3>
          <ol class="divide-default border-default divide-y overflow-hidden rounded-lg border">
            <li v-for="(detection, index) in visit.detections" :key="detection.id" class="flex items-center pe-1">
              <button
                type="button"
                class="hover:bg-muted flex min-w-0 grow cursor-pointer items-center gap-3 py-2.5 ps-3 text-start"
                :aria-label="t('visit.playBird')"
                @click="play(detection.startedAt)"
              >
                <VisitThumbnail :detection-id="detection.hasSnapshot ? detection.id : null" class="size-11!" />
                <span class="min-w-0 grow">
                  <span class="text-highlighted block font-medium tabular-nums">
                    <TimeOfDay :at="detection.startedAt" seconds />
                  </span>
                  <span class="text-muted block truncate text-sm">
                    <SpeciesName :species="detection.species" :identifying="detection.identifying" />
                    <template v-if="detection.endedAt">
                      · {{ formatDuration(detection.startedAt, detection.lastSeenAt ?? detection.endedAt) }}
                    </template>
                  </span>
                </span>
                <span v-if="detection.speciesScore" class="text-muted pe-2 text-sm tabular-nums">
                  {{ formatPercent(detection.speciesScore) }}
                </span>
              </button>
              <UDropdownMenu :items="birdMenu(detection.id, index)" :content="{ align: 'end' }">
                <UButton
                  icon="i-lucide-ellipsis"
                  color="neutral"
                  variant="ghost"
                  :aria-label="t('visit.birdActions')"
                  :loading="correcting === detection.id && saving"
                />
              </UDropdownMenu>
            </li>
          </ol>
        </section>
      </div>

      <ShareModal v-if="visit" v-model:open="shareOpen" :target="{ visitId: visit.id }" />

      <SpeciesPicker
        v-if="visit"
        v-model:open="picking"
        :site-id="visit.siteId"
        :description="t('visit.correctBird')"
        @select="correct"
      />
      <SpeciesPicker
        v-if="visit"
        v-model:open="changingOpen"
        :site-id="visit.siteId"
        :description="changing?.name ? t('review.whichHintSpecies', { species: changing.name }) : undefined"
        @select="changeSpecies"
      />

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
import { ULink } from '#components';
const img = useImage();

const t = useTranslate();
const { formatDuration, formatPercent } = useFormat();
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

// One bird's species, set by hand.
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
    // A visit merged or split by hand may have regrouped: follow the bird.
    if (visitId !== null && visitId !== visit.value!.id) {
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

// "Not a bird" for the birds of one species to review (unnamed for `null`): the rest of the visit stays.
const dismissGroup = async (from: number | null) => {
  try {
    await $fetch(`/api/visits/${visit.value!.id}/dismiss`, { method: 'POST', body: { from } });
    if (visit.value!.species.length === 1) {
      await refreshNuxtData('visits');
      await navigateTo('/visits', { replace: true });
    } else await onReviewed();
  } catch (failure) {
    fail(failure);
  }
};

// Another species for birds whose species was sure, or already set by hand.
const changing = ref<VisitSpecies>();
const changingOpen = computed({
  get: () => changing.value !== undefined,
  set: value => !value && (changing.value = undefined),
});
const changeSpecies = async (speciesId: number) => {
  try {
    await $fetch(`/api/visits/${visit.value!.id}/species`, {
      method: 'PUT',
      body: { speciesId, from: changing.value!.id },
    });
    changing.value = undefined;
    await onReviewed();
  } catch {
    toast.add({ title: t('review.saveFailed'), color: 'error' });
  }
};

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

// Each bird's presence in the video, which joins the recordings end to end.
const marks = computed(() => {
  const value = visit.value;
  if (!value) return [];
  const start = Date.parse(value.startedAt);
  return value.detections.map(detection => {
    const from = Date.parse(detection.startedAt);
    // Frigate ends a detection seconds after the bird left: the last time it saw it, when known, is when it left.
    const left = detection.lastSeenAt ?? detection.endedAt;
    const to = left ? Date.parse(left) : from;
    return {
      start: videoPosition(value.recordings, start, from),
      end: videoPosition(value.recordings, start, to),
      label: detection.species ?? t('visit.unknownSpecies'),
    };
  });
});

// Once the visit is over, the length its video should have: Frigate adds to its start, and the marks follow.
const length = computed(() => {
  const value = visit.value;
  if (!value?.endedAt) return undefined;
  return videoLength(value.recordings, Date.parse(value.startedAt), Date.parse(value.endedAt));
});

const play = (startedAt: string) =>
  player.value?.seek(videoPosition(visit.value!.recordings, Date.parse(visit.value!.startedAt), Date.parse(startedAt)));

// A bird's own actions: its species when it is not the visit's, and splitting the visit before it.
const birdMenu = (detectionId: string, index: number): DropdownMenuItem[] => [
  { label: t('visit.correctBird'), icon: 'i-lucide-pencil', onSelect: () => (correcting.value = detectionId) },
  ...(index > 0
    ? [{ label: t('visit.splitHere'), icon: 'i-lucide-scissors', onSelect: () => void split(detectionId) }]
    : []),
];
</script>
