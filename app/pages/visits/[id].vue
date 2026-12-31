<template>
  <UDashboardPanel id="visit-detail">
    <template #header>
      <AppNavbar :title="when.time" back="/visits" back-until="detail">
        <!-- When, as the page's title under it says who. On a phone the buttons leave room for the time only: the day
             is on the line below. -->
        <template #title>
          <span class="truncate tabular-nums">
            <span v-if="when.day" class="max-sm:hidden">{{ when.day }} · </span>{{ when.time }}
          </span>
        </template>
        <template v-if="shown">
          <!-- To the visit above or below in the list, as it is filtered. -->
          <UButton
            icon="i-ph-caret-up"
            color="neutral"
            variant="ghost"
            :to="neighbors.newer ? { path: `/visits/${neighbors.newer}`, query: route.query } : undefined"
            :disabled="!neighbors.newer"
            :aria-label="t('visit.newer')"
          />
          <UButton
            icon="i-ph-caret-down"
            color="neutral"
            variant="ghost"
            :to="neighbors.older ? { path: `/visits/${neighbors.older}`, query: route.query } : undefined"
            :disabled="!neighbors.older"
            :aria-label="t('visit.older')"
          />
          <USeparator orientation="vertical" class="h-5 md:mx-1" />
          <UButton
            :icon="shown.favorite ? 'i-ph-star-fill' : 'i-ph-star'"
            :color="shown.favorite ? 'warning' : 'neutral'"
            :variant="shown.favorite ? 'soft' : 'ghost'"
            :aria-label="t(shown.favorite ? 'visit.removeFavorite' : 'visit.addFavorite')"
            :aria-pressed="shown.favorite"
            @click="toggleFavorite"
          />
          <VisitShareButton :key="shown.id" :visit-id="shown.id" />
          <!-- The species of the visits to merge with are cut short rather than running off a phone's screen. -->
          <UDropdownMenu
            :items="menu"
            :content="{ align: 'end' }"
            :ui="{ content: 'max-w-[min(22rem,calc(100vw-1rem))]' }"
          >
            <UButton icon="i-ph-dots-three" color="neutral" variant="ghost" :aria-label="t('visit.moreActions')" />
          </UDropdownMenu>
        </template>
      </AppNavbar>
    </template>

    <template #body>
      <!-- Merged, regrouped or removed since the notification or the link that leads here. -->
      <UEmpty
        v-if="error?.status === 404"
        icon="i-ph-bird"
        :title="t('visit.gone')"
        :description="t('visit.goneHint')"
        :actions="[{ label: t('visit.goneAction'), to: '/visits', color: 'neutral', variant: 'subtle' }]"
      />
      <UAlert v-else-if="error" color="error" variant="subtle" :title="t('visit.loadFailed')" />

      <div v-else class="mx-auto w-full max-w-3xl space-y-7">
        <!-- When and where above, as the day on the today page; then who came. -->
        <header v-if="shown">
          <p class="text-muted text-sm tabular-nums">
            <DayLabel :at="shown.startedAt" /> · <TimeOfDay :at="shown.startedAt" />
            <template v-if="shown.endedAt">
              → <TimeOfDay :at="shown.endedAt" /> · {{ formatDuration(shown.startedAt, shown.endedAt) }}
            </template>
            <template v-else> · {{ lowercase(t('visits.inProgress')) }}</template>
            · {{ shown.site }}
          </p>
          <h2 class="text-highlighted mt-1 text-2xl font-semibold tracking-tight text-balance">
            <VisitSpeciesNames :species="shown.species" :identifying="shown.identifying" />
          </h2>
        </header>
        <LoadingSkeleton v-else kind="heading" />

        <template v-if="visit">
          <!-- Pinned at the top while the species below are looked at and corrected: the video gives their context. -->
          <VideoDock>
            <VisitPlayer
              ref="player"
              v-model:playback="playback"
              :visit="visit"
              :site="visit.site"
              :highlight="toReview && keyOf(toReview)"
              :src="`/api/visits/${visit.id}/video/${visit.clip ? 'clip.mp4' : 'index.m3u8'}`"
              :poster="poster"
              :frame="visit.coverBox"
              :length="length"
            />
          </VideoDock>

          <VisitSound
            v-if="visit.endedAt"
            :base="`/api/visits/${visit.id}`"
            :version="`${visit.endedAt}:${visit.clip}`"
            :playback="playback"
            @scrub="seconds => player?.scrub(seconds)"
          />

          <!-- Its species, each with its birds along the video: there they are reviewed and corrected. -->
          <VisitTimeline
            v-model:selected="selected"
            v-model:reviewing="reviewing"
            :visit="visit"
            :playback="playback"
            :asking="toReview && keyOf(toReview)"
            :editable="mayEdit"
            :observations="visit.observations"
            :community="community"
            :publishable="visit.publishable"
            :adopt="adopt"
            :reidentify="visit.publishable ? reidentify : undefined"
            :unpublish="visit.publishable ? unpublish : undefined"
            title
            @seek="seconds => player?.seek(seconds)"
            @scrub="seconds => player?.scrub(seconds)"
            @change="group => (changing = group)"
            @confirm="confirmSpecies"
            @unconfirm="unconfirmSpecies"
            @correct="id => (correcting = id)"
            @split="split"
            @publish="group => (publishing = group)"
          >
            <template v-if="toReview" #review>
              <VisitReview
                :key="String(toReview.id)"
                :visit="visit"
                :group="toReview"
                @reviewed="onSpeciesReviewed"
                @play="seconds => player?.seek(seconds)"
                @dismiss="dismissGroup(toReview.id)"
              />
            </template>
          </VisitTimeline>

          <VisitConditions :weather="visit.weather" :sun="visit.sun" :at="visit.startedAt" :place="place" />
        </template>
        <template v-else>
          <!-- Where the player comes, with the image it opens on. -->
          <img
            v-if="poster"
            :src="poster"
            alt=""
            class="aspect-video max-h-[max(14rem,calc(100dvh-16rem))] w-full rounded-lg bg-black object-contain"
          />
          <USkeleton v-else class="aspect-video max-h-[max(14rem,calc(100dvh-16rem))] w-full rounded-lg" />
          <LoadingSkeleton
            kind="visit"
            :count="shown?.species.length || 1"
            :sound="!!shown?.endedAt && (lastSound ?? true)"
          />
        </template>
      </div>

      <InaturalistModal v-if="visit?.publishable" v-model:species="publishing" :visit-id="visit.id" @sent="refresh" />
      <VideoExportModal v-model:open="videoOpen" :phase="videoPhase" @share="shareVideo" />

      <SpeciesPicker
        v-if="visit && mayEdit"
        v-model:open="picking"
        :site-id="visit.siteId"
        :description="t('visit.correctBird')"
        @select="correct"
      />
      <SpeciesPicker
        v-if="visit && mayEdit"
        v-model:open="changingOpen"
        :site-id="visit.siteId"
        :description="changing?.name ? t('review.whichHintSpecies', { species: changing.name }) : undefined"
        @select="changeSpecies"
      />

      <ConfirmModal
        v-model:open="dismissOpen"
        :title="t('visit.notABirdTitle')"
        :description="t('visit.notABirdHint')"
        :label="t('visit.remove')"
        :action="dismiss"
      />
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';
const img = useImage();

const t = useTranslate();
const { formatDuration, formatList, formatShortDay, formatTime, lowercase } = useFormat();
const route = useRoute();

const {
  data: visit,
  error,
  refresh,
} = useKeptFetch<VisitDetail>(`/api/visits/${route.params.id}`, {
  // Opened again, it is found as it was; not a visit in progress, which has moved on since.
  kept: { as: `visit:${route.params.id}`, session: true, when: (answer: VisitDetail) => !!answer.endedAt },
});
// Opened from a list, which already says when, who and what it looks like: only the rest is waited for.
const site = useSiteQuery();
const { data: listed } = useNuxtData<Visit[]>('visits');
const { data: recent } = useNuxtData<Visit[]>('today-visits');
const lastListed = useKept<Visit[]>('visits', { by: () => [site.value] });
const shown = computed<Visit | undefined>(
  () =>
    visit.value ??
    [recent.value, listed.value, lastListed.value]
      .flatMap(list => list ?? [])
      .find(item => item.id === Number(route.params.id)),
);
const poster = computed(() =>
  shown.value?.coverId
    ? img(`/api/detections/${shown.value.coverId}/snapshot.jpg`, { width: 960, format: 'webp' })
    : undefined,
);
// Its sound's room is kept if the last visit had one (see `VisitSound`).
const lastSound = useKept<boolean>('visit-sound');
// The detail view updates itself when the visit changes: a new bird, a bird that left, a species found.
useVisitEvents(event => (!event || concernsVisit(event, Number(route.params.id))) && refresh());

// The bar says when: "Visit" alone would say nothing the page does not.
const { locale } = useI18n();
const when = computed(() => {
  if (!shown.value) return { day: null, time: t('visit.title') };
  const at = shown.value.startedAt;
  const day = describeDay(locale.value, at).relative ? formatDay(locale.value, at) : formatShortDay(at);
  return { day, time: formatTime(at) };
});
useHead({ title: () => (shown.value ? visitSpeciesLabel(t, formatList, shown.value) : t('visit.title')) });

// The visits above and below this one in the list alongside, as it is filtered.
const neighbors = computed(() => {
  const list = listed.value ?? [];
  const index = list.findIndex(item => item.id === shown.value?.id);
  return index < 0 ? {} : { newer: list[index - 1]?.id, older: list[index + 1]?.id };
});

// Where the site is, for the sun's course that day.
const { data: sites } = useSites();
const place = computed(() => {
  const site = sites.value.find(item => item.id === visit.value?.siteId);
  return site?.latitude != null && site.longitude != null
    ? { latitude: site.latitude, longitude: site.longitude }
    : null;
});

// Observers look at a visit as it is: nothing is asked, corrected or removed.
const { mayEdit } = useUserSession();

// The species asked about, in its row: the one chosen in the list, else the first one to review.
const reviewing = ref<string>();
const keyOf = (group: VisitSpecies) => String(group.id ?? 'unknown');
const pending = computed(() => {
  const value = visit.value;
  return !value || value.identifying || !mayEdit.value ? [] : value.species.filter(group => group.toReview);
});
const toReview = computed(() => pending.value.find(group => keyOf(group) === reviewing.value) ?? pending.value[0]);
// One species settled, the next one to review takes its place.
const onSpeciesReviewed = async (_remaining: boolean, visitId: number | null) => {
  reviewing.value = undefined;
  await followBirds(visitId);
};

const {
  followBirds,
  toggleFavorite,
  merge,
  split,
  correcting,
  picking,
  correct,
  dismissGroup,
  changing,
  changingOpen,
  changeSpecies,
  adoptSpecies,
  confirmSpecies,
  unconfirmSpecies,
  dismissOpen,
  dismiss,
} = useVisitEditing(visit, refresh);

// Sending to iNaturalist is the administrator's: observations go out in the name of the account they connected.
const publishing = ref<VisitSpecies>();
const toast = useToast();
const unpublish = async (group: VisitSpecies) => {
  try {
    await $fetch(`/api/visits/${visit.value!.id}/inaturalist/${group.id}`, { method: 'DELETE' });
    await refresh();
    toast.add({ title: t('inaturalist.removedDone'), color: 'success' });
  } catch (failure) {
    toast.add({ title: errorText(failure) ?? t('common.error'), color: 'error' });
  }
};
// A bird corrected here after it was sent: iNaturalist is told only when asked.
const tellInaturalist = async (visitId: number, speciesId: number) => {
  try {
    await $fetch(`/api/visits/${visitId}/inaturalist/${speciesId}`, { method: 'PUT' });
    toast.add({ title: t('inaturalist.updatedDone'), color: 'success' });
  } catch (failure) {
    toast.add({ title: errorText(failure) ?? t('common.error'), color: 'error' });
  }
};
const reidentify = async (group: VisitSpecies) => {
  await tellInaturalist(visit.value!.id, group.id!);
  await Promise.all([refresh(), refreshCommunity()]);
};
// The community's species, taken from there: iNaturalist is told at once, by who may.
const adopt = (group: VisitSpecies, speciesId: number) =>
  adoptSpecies(group, speciesId, visit.value!.publishable ? visitId => tellInaturalist(visitId, speciesId) : undefined);
// What iNaturalist's community says of those sent, asked once the page shows them.
const { data: community, refresh: refreshCommunity } = useFetch<InaturalistCommunity[]>(
  `/api/visits/${route.params.id}/community`,
  { server: false, immediate: false },
);
watch(
  () => visit.value?.observations.map(item => item.observationId).join(),
  ids => ids && refreshCommunity(),
  { immediate: true },
);
const {
  save: saveVideo,
  saving: savingVideo,
  open: videoOpen,
  phase: videoPhase,
  shareReady: shareVideo,
} = useVideoExport();

const menu = computed<DropdownMenuItem[][]>(() => {
  if (!visit.value) return [];
  return [
    [
      {
        label: t('visit.saveVideo'),
        icon: 'i-ph-download-simple',
        // A visit in progress has no whole video yet.
        disabled: !visit.value.endedAt || savingVideo.value,
        onSelect: () => void saveVideo(visit.value!),
      },
    ],
    ...(mayEdit.value ? editing(visit.value) : []),
    // No visit to merge with: no group, rather than two lines in a row.
  ].filter(group => group.length);
});
// The visits to merge with, placed and pointed at as in the list: the newer one above. One of another day is not
// offered: the visit would last overnight.
const mergeItems = ({ startedAt, newer, older }: VisitDetail): DropdownMenuItem[] =>
  [
    { neighbor: newer, icon: 'i-ph-arrow-line-up', keepCurrent: true },
    { neighbor: older, icon: 'i-ph-arrow-line-down', keepCurrent: false },
  ].flatMap(({ neighbor, icon, keepCurrent }) =>
    neighbor && dayKey(new Date(neighbor.startedAt)) === dayKey(new Date(startedAt))
      ? {
          label: t('visit.mergeWith', { time: formatTime(neighbor.startedAt) }),
          description: visitSpeciesLabel(t, formatList, neighbor),
          icon,
          onSelect: () => void merge(neighbor.id, keepCurrent),
        }
      : [],
  );
const editing = (current: VisitDetail): DropdownMenuItem[][] => [
  mergeItems(current),
  [
    {
      label: t('visit.notABird'),
      icon: 'i-ph-prohibit',
      color: 'error' as const,
      onSelect: () => (dismissOpen.value = true),
    },
  ],
];

const player = useTemplateRef('player');

const playback = ref<Playback>();
// The bird chosen on the timeline.
const selected = ref<string>();

// Once the visit is over, the length its video should have: Frigate adds to its start, and the timeline follows.
const length = computed(() => {
  const value = visit.value;
  if (!value?.endedAt) return undefined;
  return videoLength(value.recordings, videoStart(value), Date.parse(value.endedAt));
});
</script>
