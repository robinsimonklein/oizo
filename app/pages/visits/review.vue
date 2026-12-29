<template>
  <UDashboardPanel id="visit-review">
    <template #header>
      <AppNavbar :title="t('review.title')" :back="back" back-until="detail">
        <span v-if="queue.length" class="text-muted text-sm tabular-nums">{{ position }} / {{ queue.length }}</span>
      </AppNavbar>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="t('review.loadFailed')" />

      <UEmpty
        v-else-if="status === 'success' && !current"
        icon="i-ph-check-circle"
        :title="t('review.allDone')"
        :description="t('review.allDoneHint')"
        :actions="[{ label: t('review.backToVisits'), to: back, color: 'neutral', variant: 'subtle' }]"
        class="flex-1"
      />

      <div v-else-if="current" :key="`${current.id}:${group!.id}`" class="mx-auto w-full max-w-3xl space-y-2">
        <!-- One line above the video: when and where. The question itself is asked under it. -->
        <div class="flex flex-wrap items-center justify-between gap-x-3">
          <p class="text-muted text-sm">
            <DayLabel :at="current.startedAt" />, <TimeOfDay :at="current.startedAt" /> · {{ current.site }}
            <i v-if="group!.scientificName"> · {{ group!.scientificName }}</i>
          </p>
          <UButton
            :label="t('review.seePage')"
            :to="`/visits/${current.id}`"
            color="neutral"
            variant="link"
            size="sm"
            class="px-0"
          />
        </div>

        <!-- The visit as on its page: its video, played from the first of the birds to name, and who was there when. -->
        <VisitPlayer
          v-if="detail"
          ref="player"
          v-model:playback="playback"
          :visit="detail"
          :site="detail.site"
          :src="`/api/visits/${detail.id}/video/${detail.clip ? 'clip.mp4' : 'index.m3u8'}`"
          :poster="
            group!.coverId
              ? img(`/api/detections/${group!.coverId}/snapshot.jpg`, { width: 960, format: 'webp' })
              : undefined
          "
          :frame="group!.coverBox"
          :length="length"
          :start="start"
        >
          <template #review>
            <VisitReview
              :visit="detail"
              :group="group!"
              shortcuts
              @reviewed="done"
              @play="seconds => player?.seek(seconds)"
              @dismiss="dismiss"
            >
              <!-- As tall as the line's own buttons, and sharing their width where they take the line under. -->
              <UButton
                :label="t('review.skip')"
                color="neutral"
                variant="ghost"
                size="sm"
                class="h-8 max-md:h-11 @max-lg:flex-1 @max-lg:justify-center"
                @click="skip"
              >
                <template #trailing><UKbd value="arrowright" size="sm" class="max-md:hidden" /></template>
              </UButton>
            </VisitReview>
          </template>
        </VisitPlayer>
        <USkeleton v-else class="aspect-video rounded-lg" />

        <!-- Who was there when, as on the visit's page. -->
        <VisitTimeline
          v-if="detail"
          :visit="detail"
          :playback="playback"
          class="pt-4"
          @seek="seconds => player?.seek(seconds)"
          @scrub="seconds => player?.scrub(seconds)"
        />
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
definePageMeta({ auth: 'editor' });
const t = useTranslate();
const img = useImage();
useHead({ title: () => t('review.title') });

const back = '/visits?filter=to-review';

// The queue is frozen on opening: one item per species to review in a visit (or its unnamed birds). A reviewed item
// leaves it, a skipped item stays in place.
const { data, error, status } = useFetch<Visit[]>('/api/visits', {
  query: { review: '1', site: useSiteQuery() },
  server: false,
  default: () => [],
});
const queue = ref<{ visit: Visit; group: VisitSpecies }[]>([]);
watch(
  data,
  visits =>
    (queue.value = visits.flatMap(visit =>
      visit.species.filter(group => group.toReview).map(group => ({ visit, group })),
    )),
  { immediate: true },
);

const index = ref(0);
const current = computed(() => queue.value[index.value]?.visit);
const group = computed(() => queue.value[index.value]?.group);
// The visit in full, for its video and its timeline: the one of the item shown, never the previous one's.
const loaded = ref<VisitDetail>();
watch(
  // Asked again for each item: the previous one may have changed the same visit.
  () => queue.value[index.value],
  async item => {
    const id = item?.visit.id;
    loaded.value = undefined;
    if (id === undefined) return;
    const visit = await $fetch<VisitDetail>(`/api/visits/${id}`).catch(() => undefined);
    if (visit && current.value?.id === id) loaded.value = visit;
  },
  { immediate: true },
);
const detail = computed(() => (loaded.value?.id === current.value?.id ? loaded.value : undefined));

const player = useTemplateRef('player');
const playback = ref<Playback>();
const length = computed(() => {
  const value = detail.value;
  if (!value?.endedAt) return undefined;
  return videoLength(value.recordings, videoStart(value), Date.parse(value.endedAt));
});
// Where the first of the birds to name arrives in the video.
const start = computed(() => {
  const value = detail.value;
  const first = value?.detections.find(
    detection =>
      detection.speciesId === group.value?.id &&
      !detection.reviewed &&
      (detection.speciesId !== null || !detection.identifying),
  );
  if (!value || !first) return undefined;
  return birdPosition(value.recordings, videoStart(value), first, first.startedAt);
});

const position = computed(() => Math.min(index.value + 1, queue.value.length));

const skip = () => {
  index.value = (index.value + 1) % Math.max(queue.value.length, 1);
};

const toast = useToast();
const dismissing = ref(false);
// Removed without confirmation: it is the expected gesture here, and the birds remain visible in Frigate.
const dismiss = async () => {
  if (!current.value || dismissing.value) return;
  dismissing.value = true;
  try {
    await $fetch(`/api/visits/${current.value.id}/dismiss`, { method: 'POST', body: { from: group.value!.id } });
    done();
  } catch {
    toast.add({ title: t('review.dismissFailed'), color: 'error' });
  } finally {
    dismissing.value = false;
  }
};

defineShortcuts({ arrowright: skip });

// One bird answered for alone: the others of its species are still to name, on the same video.
const done = async (remaining = false) => {
  if (remaining) {
    const id = current.value?.id;
    const visit = id === undefined ? undefined : await $fetch<VisitDetail>(`/api/visits/${id}`).catch(() => undefined);
    if (visit && current.value?.id === id) loaded.value = visit;
    refreshNuxtData('visits');
    return;
  }
  queue.value.splice(index.value, 1);
  if (index.value >= queue.value.length) index.value = 0;
  // The visit list will show the new species.
  refreshNuxtData('visits');
};
</script>
