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

      <div v-else-if="current" :key="`${current.id}:${group!.id}`" class="mx-auto w-full max-w-2xl space-y-4">
        <div
          class="bg-muted border-default flex aspect-video items-center justify-center overflow-hidden rounded-lg border"
        >
          <!-- Sized on the image, so that the bird's frame lands on it. -->
          <div v-if="group!.coverId" class="relative h-full max-w-full">
            <NuxtImg
              :src="`/api/detections/${group!.coverId}/snapshot.jpg`"
              :alt="t('review.imageAlt', { species: speciesLabel(t, { species: group!.name, identifying: false }) })"
              sizes="sm:100vw lg:672px"
              format="webp"
              class="block h-full w-auto max-w-full object-contain"
            />
            <BirdFrame v-if="group!.coverBox" :box="group!.coverBox" />
          </div>
        </div>

        <div>
          <p class="text-muted text-sm">
            {{ t(group!.id ? 'review.modelProposes' : 'review.modelUnsure') }}
          </p>
          <h2 class="text-xl font-semibold">
            <SpeciesName :species="group!.name" :identifying="false" />
            <span v-if="group!.birds > 1">×{{ group!.birds }}</span>
            <span v-if="group!.score" class="text-muted ms-1 text-base font-normal tabular-nums">
              {{ formatPercent(group!.score) }}
            </span>
          </h2>
          <p class="text-muted text-sm">
            <i v-if="group!.scientificName">{{ group!.scientificName }} · </i><DayLabel :at="current.startedAt" />,
            <TimeOfDay :at="current.startedAt" /> · {{ current.site }}
          </p>
        </div>

        <VisitReview :visit-id="current.id" :site-id="current.siteId" :group="group!" shortcuts @reviewed="done" />

        <div class="border-default flex flex-wrap items-center gap-2 border-t pt-4">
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
          <UButton
            :label="t('review.seePage')"
            :to="`/visits/${current.id}`"
            color="neutral"
            variant="link"
            size="sm"
            class="ms-auto"
          />
        </div>
      </div>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
const t = useTranslate();
const { formatPercent } = useFormat();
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
