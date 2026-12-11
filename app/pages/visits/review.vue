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
        icon="i-lucide-circle-check"
        :title="t('review.allDone')"
        :description="t('review.allDoneHint')"
        :actions="[{ label: t('review.backToVisits'), to: back, color: 'neutral', variant: 'subtle' }]"
        class="flex-1"
      />

      <div v-else-if="current" :key="`${current.id}:${group!.id}`" class="mx-auto w-full max-w-3xl space-y-4">
        <div>
          <p class="text-muted text-sm">
            {{ t(group!.id ? 'review.modelProposes' : 'review.modelUnsure') }}
          </p>
          <h2 class="text-xl font-semibold">
            <SpeciesName :species="group!.name" :identifying="false" />
            <span v-if="group!.birds > 1" class="ms-1">×{{ group!.birds }}</span>
            <span v-if="group!.score" class="text-muted ms-1 text-base font-normal tabular-nums">
              {{ formatPercent(group!.score) }}
            </span>
          </h2>
          <p class="text-muted text-sm">
            <i v-if="group!.scientificName">{{ group!.scientificName }} · </i><DayLabel :at="current.startedAt" />,
            <TimeOfDay :at="current.startedAt" /> · {{ current.site }}
          </p>
        </div>

        <!-- The visit as on its page: its video, played from the first of the birds to name, and who was there when. -->
        <VisitPlayer
          v-if="detail"
          ref="player"
          v-model:playback="playback"
          :visit="detail"
          detailed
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
          <VisitTimeline
            :visit="detail"
            :playback="playback"
            :reviewing="String(group!.id ?? 'unknown')"
            @seek="seconds => player?.seek(seconds)"
            @scrub="seconds => player?.scrub(seconds)"
          >
            <template #review="{ birds, play }">
              <VisitReview
                :visit-id="current.id"
                :site-id="current.siteId"
                :group="group!"
                :birds="birds"
                shortcuts
                @reviewed="done"
                @play="play"
              >
                <div class="flex flex-wrap items-center gap-1">
                  <UButton
                    :label="t('visit.notABird')"
                    icon="i-lucide-ban"
                    color="neutral"
                    variant="ghost"
                    size="sm"
                    :loading="dismissing"
                    @click="dismiss"
                  >
                    <template #trailing><UKbd value="x" size="sm" /></template>
                  </UButton>
                  <UButton :label="t('review.skip')" color="neutral" variant="ghost" size="sm" @click="skip">
                    <template #trailing><UKbd value="arrowright" size="sm" /></template>
                  </UButton>
                </div>
              </VisitReview>
            </template>
          </VisitTimeline>
        </VisitPlayer>
        <USkeleton v-else class="aspect-video rounded-lg" />

        <UButton :label="t('review.seePage')" :to="`/visits/${current.id}`" color="neutral" variant="link" size="sm" />
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
const t = useTranslate();
const { formatPercent } = useFormat();
const img = useImage();
useHead({ title: () => `${t('review.title')} · Oizo` });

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
  return videoLength(value.recordings, Date.parse(value.startedAt), Date.parse(value.endedAt));
});
// Where the first of the birds to name arrives in the video.
const start = computed(() => {
  const value = detail.value;
  const first = value?.detections.find(
    detection => detection.speciesId === group.value?.id && (detection.speciesId !== null || !detection.identifying),
  );
  if (!value || !first) return undefined;
  return videoPosition(value.recordings, Date.parse(value.startedAt), Date.parse(first.startedAt));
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

defineShortcuts({ arrowright: skip, x: dismiss });

const done = () => {
  queue.value.splice(index.value, 1);
  if (index.value >= queue.value.length) index.value = 0;
  // The visit list will show the new species.
  refreshNuxtData('visits');
};
</script>
