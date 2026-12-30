<template>
  <ResponsiveModal
    v-model:open="open"
    :title="t(picking ? 'inaturalist.photos.title' : 'inaturalist.action')"
    :description="picking ? t('inaturalist.photos.chosen', { count: photos.length }) : description"
  >
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="t('inaturalist.loadFailed')" />
      <LoadingSkeleton v-else-if="!data || !bird" kind="rows" :count="1" />

      <InaturalistPhotos v-else-if="picking" v-model="photos" :base="base" :bird="bird" />

      <div v-else class="space-y-4">
        <UAlert v-if="!data.placed" color="warning" variant="subtle" :title="t('inaturalist.notPlaced')" />
        <p v-if="bird.blocker" class="text-muted text-sm">{{ t(`inaturalist.blocker.${bird.blocker}`) }}</p>

        <!-- What will be seen there, then the way to other photos. -->
        <div v-if="bird.coverId" class="flex h-28 gap-2 overflow-x-auto" data-vaul-no-drag data-photos>
          <img
            v-for="photo in photos"
            :key="photo"
            :src="inaturalistPhotoUrl(base, bird, photo)"
            alt=""
            class="bg-elevated h-full shrink-0 rounded-lg object-cover"
            :class="photo === 'close' ? 'aspect-square' : 'aspect-4/3'"
          />
          <button
            v-if="bird.coverBox"
            type="button"
            class="border-accented text-muted hover:bg-elevated active:bg-elevated outline-primary/25 flex h-full w-16 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-dashed -outline-offset-3 focus-visible:outline-3"
            :aria-label="t('inaturalist.photos.choose')"
            data-choose-photos
            @click="picking = true"
          >
            <UIcon name="i-ph-plus" class="size-5" />
          </button>
        </div>

        <ul class="card-list overflow-hidden">
          <InaturalistOption v-bind="option('identification')" :label="t('inaturalist.identification')" :hint="hint">
            <template #value>
              <template v-if="rank === 'species'">{{ bird.name }}</template>
              <template v-else>
                {{ t(`inaturalist.ranks.${rank}`) }} <i>{{ taxonOf(rank) }}</i>
              </template>
            </template>
            <URadioGroup
              :model-value="rank"
              :items="ranks"
              :aria-label="t('inaturalist.identification')"
              variant="table"
              @update:model-value="chooseRank"
            >
              <template #label="{ item }">
                <template v-if="item.value === 'species'">{{ bird.name }}</template>
                <template v-else>
                  {{ t(`inaturalist.ranks.${item.value}`) }} <i>{{ taxonOf(item.value) }}</i>
                </template>
              </template>
            </URadioGroup>
          </InaturalistOption>

          <InaturalistOption v-bind="option('note')" :label="t('inaturalist.note')" :empty="!note.trim()">
            <template #value>{{ note.trim() || t('inaturalist.noteAdd') }}</template>
            <template #default="{ open: writing }">
              <UTextarea
                v-if="writing"
                v-model="note"
                :aria-label="t('inaturalist.note')"
                :maxlength="MAX_NOTE"
                :rows="2"
                autofocus
                autoresize
                class="w-full"
                data-vaul-no-drag
              />
            </template>
          </InaturalistOption>

          <!-- Goes with it by itself only when the sound model heard the species. Its passage is asked at once, so that a
               sound that cannot be had is known before sending: the row then goes, or says so when it was heard. -->
          <InaturalistOption
            v-if="bird.coverId && (bird.heard || !soundGone)"
            v-bind="option('sound')"
            :label="t('inaturalist.sound.label')"
            :hint="
              soundGone ? t('inaturalist.soundUnavailable') : t(`inaturalist.sound.${bird.heard ? 'heard' : 'unheard'}`)
            "
          >
            <template #value>
              {{ t(`inaturalist.sound.${withSound ? 'attached' : 'leftOut'}`) }}
              <template v-if="withSound && passage">· {{ secondsText(passage.end - passage.start) }}</template>
            </template>
            <template #default="{ open: choosing }">
              <USwitch v-model="withSound" :label="t('inaturalist.soundAttach')" :disabled="soundGone" />
              <!-- Moving it is asking for it. -->
              <InaturalistPassage
                v-if="choosing && passage && sound"
                :model-value="passage"
                :src="`${base}/sound.m4a`"
                :visit-id="visitId"
                :duration="sound.duration"
                class="mt-3"
                @update:model-value="((passage = $event), (withSound = true))"
              />
            </template>
          </InaturalistOption>

          <InaturalistOption
            v-bind="option('projects')"
            :label="t('inaturalist.projects.label')"
            :empty="!projects.length"
          >
            <template #value>
              {{ projects.map(project => project.title).join(', ') || t('inaturalist.projects.none') }}
            </template>
            <InaturalistProjects v-model="projects" :label="t('inaturalist.projects.add')" empty-link />
          </InaturalistOption>
        </ul>
      </div>
    </template>
    <template v-if="bird && !error" #footer="{ sheet }">
      <UButton
        v-if="picking"
        key="keep"
        :label="t('inaturalist.photos.keep', { count: photos.length })"
        :disabled="!photos.length"
        :class="{ 'ms-auto': !sheet }"
        v-bind="sheet ? SHEET_BUTTON : {}"
        data-keep
        @click="picking = false"
      />
      <UButton
        v-else
        key="send"
        :label="t('inaturalist.send')"
        icon="i-ph-paper-plane-tilt"
        :disabled="!!bird.blocker || !data?.placed"
        :class="{ 'ms-auto': !sheet }"
        v-bind="sheet ? SHEET_BUTTON : {}"
        loading-auto
        data-send
        @click="send"
      />
    </template>
  </ResponsiveModal>
</template>

<script setup lang="ts">
const props = defineProps<{ visitId: number }>();
/** The species of the visit to send; the window is open while there is one. */
const species = defineModel<VisitSpecies>('species');
const emit = defineEmits<{ sent: [] }>();
const open = computed({ get: () => !!species.value, set: value => !value && (species.value = undefined) });

const t = useTranslate();
const toast = useToast();

// Asked when the window opens: the visit may have been corrected since.
const { data, error, refresh } = useFetch<InaturalistVisit>(() => `/api/visits/${props.visitId}/inaturalist`, {
  immediate: false,
  watch: false,
  server: false,
});
// Kept while the window closes.
const speciesId = ref<number | null>(null);
const bird = computed(() => data.value?.species.find(item => item.id === speciesId.value));
const base = computed(() => `/api/visits/${props.visitId}/inaturalist/${speciesId.value}`);

// What goes with this opening: enough as it is for a bird one is sure of.
const rank = ref<TaxonRank>('species');
const note = ref('');
const photos = ref<InaturalistPhoto[]>([]);
const withSound = ref(false);
const projects = ref<InaturalistProject[]>([]);

// One choice open at a time, or the photos instead of them all.
const opened = ref<string>();
const picking = ref(false);
const option = (name: string) => ({
  open: opened.value === name,
  'onUpdate:open': (value: boolean) => (opened.value = value ? name : undefined),
});

// Its genus and family, asked of iNaturalist without holding the window back.
const { data: taxa, execute: askTaxa } = useFetch<WiderTaxon[]>(() => `${base.value}/taxa`, {
  immediate: false,
  watch: false,
  server: false,
  default: () => [],
});

// The passage of the visit's sound that would go, and the length of the whole.
const {
  data: sound,
  error: soundError,
  execute: askSound,
  clear: forgetSound,
} = useFetch<InaturalistSound>(() => `${base.value}/sound`, { immediate: false, watch: false, server: false });
const passage = ref<BirdPassage>();
const soundGone = computed(() => !!soundError.value);

watch(species, async value => {
  if (!value) return;
  speciesId.value = value.id;
  opened.value = undefined;
  picking.value = false;
  forgetSound();
  passage.value = undefined;
  note.value = '';
  taxa.value = [];
  await refresh();
  if (!bird.value) return;
  rank.value = bird.value.confirmed ? 'species' : 'genus';
  photos.value = defaultPhotos(bird.value);
  withSound.value = bird.value.heard;
  projects.value = data.value?.projects ?? [];
  await Promise.all([askTaxa(), bird.value.coverId && loadSound(value)]);
});

const loadSound = async (asked: VisitSpecies) => {
  await askSound();
  // Another bird was opened meanwhile.
  if (species.value !== asked) return;
  if (soundGone.value) withSound.value = false;
  else passage.value = sound.value?.passage;
};

// A species' scientific name starts with its genus: shown before iNaturalist answers.
const taxonOf = (wanted: TaxonRank) =>
  taxa.value.find(taxon => taxon.rank === wanted)?.name ??
  (wanted === 'genus' ? bird.value?.scientificName.split(' ')[0] : undefined);
const hintOf = (wanted: TaxonRank) => {
  if (wanted === 'species') return bird.value?.scientificName;
  if (wanted === 'genus' && bird.value?.lookalikes.length) return bird.value.lookalikes.join(', ');
  return taxa.value.find(taxon => taxon.rank === wanted)?.commonName ?? undefined;
};
const hint = computed(() => hintOf(rank.value));
const ranks = computed(() =>
  TAXON_RANKS.filter(wanted => wanted === 'species' || taxonOf(wanted)).map(value => {
    const unsure = value === 'species' && !bird.value?.confirmed;
    return { value, disabled: unsure, description: unsure ? t('inaturalist.blocker.unconfirmed') : hintOf(value) };
  }),
);
const chooseRank = (value: unknown) => {
  rank.value = value as TaxonRank;
  opened.value = undefined;
};

const { locale } = useI18n();
const secondsText = (seconds: number) =>
  new Intl.NumberFormat(locale.value, {
    style: 'unit',
    unit: 'second',
    unitDisplay: 'short',
    maximumFractionDigits: 1,
  }).format(seconds);

const description = computed(() => {
  const { login, geoprivacy } = data.value ?? {};
  if (!login || !geoprivacy) return undefined;
  return t('inaturalist.description', { login, position: t(`inaturalist.position.${geoprivacy}`) });
});

const send = async () => {
  // The photos are said only when they were changed: the server knows its own.
  const chosen = photos.value.join() !== defaultPhotos(bird.value!).join();
  const body: InaturalistExtras = {
    rank: rank.value,
    // Before its passage is known, the server takes the one it would propose.
    sound: withSound.value && (passage.value ?? true),
    projects: projects.value,
    ...(note.value.trim() && { note: note.value.trim() }),
    ...(chosen && { photos: photos.value }),
  };
  try {
    const answer = await $fetch<InaturalistVisit & InaturalistSending>(base.value, { method: 'POST', body });
    open.value = false;
    emit('sent');
    if (answer.sound === 'failed') toast.add({ title: t('inaturalist.sentWithoutSound'), color: 'warning' });
    if (answer.refusedBy.length) {
      const names = answer.refusedBy.map(project => project.title).join(', ');
      toast.add({ title: t('inaturalist.sentWithoutProjects', { projects: names }), color: 'warning' });
    }
    if (answer.sound !== 'failed' && !answer.refusedBy.length)
      toast.add({ title: t('inaturalist.sentDone'), color: 'success' });
  } catch (failure) {
    toast.add({ title: errorText(failure) ?? t('common.error'), color: 'error' });
  }
};
</script>
