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
        <template v-if="visit">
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
            :icon="visit.favorite ? 'i-ph-star-fill' : 'i-ph-star'"
            :color="visit.favorite ? 'warning' : 'neutral'"
            :variant="visit.favorite ? 'soft' : 'ghost'"
            :aria-label="t(visit.favorite ? 'visit.removeFavorite' : 'visit.addFavorite')"
            :aria-pressed="visit.favorite"
            @click="toggleFavorite"
          />
          <VisitShareButton :key="visit.id" :visit-id="visit.id" />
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

      <div v-else-if="visit" class="mx-auto w-full max-w-3xl space-y-7">
        <!-- When and where above, as the day on the today page; then who came. -->
        <header>
          <p class="text-muted text-sm tabular-nums">
            <DayLabel :at="visit.startedAt" /> · <TimeOfDay :at="visit.startedAt" />
            <template v-if="visit.endedAt">
              → <TimeOfDay :at="visit.endedAt" /> · {{ formatDuration(visit.startedAt, visit.endedAt) }}
            </template>
            <template v-else> · {{ lowercase(t('visits.inProgress')) }}</template>
            · {{ visit.site }}
          </p>
          <h2 class="text-highlighted mt-1 text-2xl font-semibold tracking-tight text-balance">
            <VisitSpeciesNames :species="visit.species" :identifying="visit.identifying" />
          </h2>
        </header>

        <!-- Pinned at the top while the species below are looked at and corrected: the video gives their context. -->
        <VideoDock>
          <VisitPlayer
            ref="player"
            v-model:playback="playback"
            :visit="visit"
            :highlight="toReview && keyOf(toReview)"
            :src="`/api/visits/${visit.id}/video/${visit.clip ? 'clip.mp4' : 'index.m3u8'}`"
            :poster="
              visit.coverId
                ? img(`/api/detections/${visit.coverId}/snapshot.jpg`, { width: 960, format: 'webp' })
                : undefined
            "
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
          title
          @seek="seconds => player?.seek(seconds)"
          @scrub="seconds => player?.scrub(seconds)"
          @change="group => (changing = group)"
          @confirm="confirmSpecies"
          @unconfirm="unconfirmSpecies"
          @correct="id => (correcting = id)"
          @split="split"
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
      </div>
      <LoadingSkeleton v-else kind="visit" :count="2" />

      <InaturalistModal
        v-if="visit && isAdmin"
        v-model:open="inaturalistOpen"
        :visit-id="visit.id"
        @confirmed="onReviewed"
      />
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
const { formatDuration, formatList, lowercase } = useFormat();
const route = useRoute();

const { data: visit, error, refresh } = useFetch<VisitDetail>(`/api/visits/${route.params.id}`, { server: false });
// The detail view updates itself when the visit changes: a new bird, a bird that left, a species found.
useVisitEvents(event => (!event || concernsVisit(event, Number(route.params.id))) && refresh());

// The bar says when: "Visit" alone would say nothing the page does not.
const { locale } = useI18n();
const when = computed(() => {
  if (!visit.value) return { day: null, time: t('visit.title') };
  const at = visit.value.startedAt;
  const day = describeDay(locale.value, at).relative ? formatDay(locale.value, at) : formatShortDay(locale.value, at);
  return { day, time: formatTime(locale.value, at) };
});
useHead({ title: () => `${visit.value ? visitSpeciesLabel(t, formatList, visit.value) : t('visit.title')} · Oizo` });

// The visits above and below this one in the list alongside, as it is filtered.
const { data: listed } = useNuxtData<Visit[]>('visits');
const neighbors = computed(() => {
  const list = listed.value ?? [];
  const index = list.findIndex(item => item.id === visit.value?.id);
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
const { isAdmin, mayEdit } = useUserSession();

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

// A bird corrected may join a neighboring visit of its species: follow it there.
const followBirds = async (visitId: number | null) => {
  if (visitId !== null && visitId !== visit.value!.id) {
    await refreshNuxtData('visits');
    await navigateTo(`/visits/${visitId}`, { replace: true });
  } else await onReviewed();
};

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
    await followBirds(visitId);
  } catch (failure) {
    fail(failure);
  } finally {
    saving.value = false;
    correcting.value = undefined;
  }
};

// Sending to iNaturalist is the administrator's: observations go out in the name of the account they connected.
const inaturalistOpen = ref(false);
const {
  save: saveVideo,
  saving: savingVideo,
  open: videoOpen,
  phase: videoPhase,
  shareReady: shareVideo,
} = useVideoExport();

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
    const { visitId } = await $fetch<{ visitId: number | null }>(`/api/visits/${visit.value!.id}/species`, {
      method: 'PUT',
      body: { speciesId, from: changing.value!.id, all: true },
    });
    changing.value = undefined;
    await followBirds(visitId);
  } catch {
    toast.add({ title: t('review.saveFailed'), color: 'error' });
  }
};

// The model's species confirmed in one gesture, as a species to review is (see `VisitReview`), or taken back.
const confirmSpecies = async (group: VisitSpecies) => {
  try {
    await $fetch(`/api/visits/${visit.value!.id}/species`, {
      method: 'PUT',
      body: { speciesId: group.id, from: group.id },
    });
    await onReviewed();
  } catch {
    toast.add({ title: t('review.saveFailed'), color: 'error' });
  }
};
const unconfirmSpecies = async (group: VisitSpecies) => {
  try {
    await $fetch(`/api/visits/${visit.value!.id}/species/${group.id}/confirmation`, { method: 'DELETE' });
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
  return [
    [
      {
        label: t('visit.saveVideo'),
        icon: 'i-ph-download-simple',
        // A visit in progress has no whole video yet.
        disabled: !visit.value!.endedAt || savingVideo.value,
        onSelect: () => void saveVideo(visit.value!),
      },
      ...(isAdmin.value
        ? [
            {
              label: t('inaturalist.action'),
              icon: 'i-ph-binoculars',
              onSelect: () => (inaturalistOpen.value = true),
            },
          ]
        : []),
    ],
    ...(mayEdit.value ? editing(visit.value!) : []),
  ];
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
          label: t('visit.mergeWith', { time: formatTime(locale.value, neighbor.startedAt) }),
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
