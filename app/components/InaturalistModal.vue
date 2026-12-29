<template>
  <ResponsiveModal v-model:open="open" :title="t('inaturalist.action')" :description="description">
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="t('inaturalist.loadFailed')" />
      <LoadingSkeleton v-else-if="!data" kind="rows" :count="1" />

      <div v-else class="space-y-4">
        <UAlert v-if="!data.placed" color="warning" variant="subtle" :title="t('inaturalist.notPlaced')" />

        <div v-if="bird">
          <!-- What will be seen there: the bird close, then where it was. -->
          <div v-if="bird.coverId" class="mb-3 flex h-28 gap-2">
            <img
              :src="`/api/detections/${bird.coverId}/crop.jpg?w=320&f=webp`"
              alt=""
              class="bg-elevated aspect-square h-full rounded-lg object-cover"
            />
            <img
              v-if="bird.coverBox"
              :src="`/api/detections/${bird.coverId}/scene.webp`"
              alt=""
              class="bg-elevated aspect-4/3 h-full min-w-0 rounded-lg object-cover"
            />
          </div>
          <p class="text-highlighted font-medium">{{ bird.name }}</p>
          <p class="text-muted truncate text-sm italic">{{ bird.scientificName }}</p>
          <p v-if="bird.blocker" class="text-muted text-xs">{{ t(`inaturalist.blocker.${bird.blocker}`) }}</p>
        </div>

        <!-- Heard by the sound model as well: listened to, and kept or left out, before sending. Its length is asked at
             once, so that a sound no longer there is said before sending. -->
        <div v-if="bird?.sound" class="space-y-1.5">
          <UCheckbox v-model="withSound" :label="t('inaturalist.soundAttach')" :disabled="soundGone" />
          <p v-if="soundGone" class="text-muted text-xs">{{ t('inaturalist.soundUnavailable') }}</p>
          <audio
            v-else
            :src="`/api/visits/${visitId}/inaturalist/${bird.id}/sound.m4a`"
            controls
            data-vaul-no-drag
            preload="metadata"
            class="h-8 w-full"
            @error="((soundGone = true), (withSound = false))"
          />
        </div>

        <InaturalistProjects v-model="projects" :label="t('inaturalist.projects.add')" />

        <UButton
          :label="t('inaturalist.send')"
          icon="i-ph-paper-plane-tilt"
          block
          :disabled="!bird || !!bird.blocker || !data.placed"
          loading-auto
          @click="send"
        />
      </div>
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
// The projects of this opening: the default ones, unless the person changes them.
const projects = ref<InaturalistProject[]>([]);
// The sound heard goes with it unless the person unchecks it; gone when it cannot be played.
const withSound = ref(true);
const soundGone = ref(false);
watch(species, async value => {
  if (!value) return;
  speciesId.value = value.id;
  withSound.value = true;
  soundGone.value = false;
  await refresh();
  projects.value = data.value?.projects ?? [];
});

const description = computed(() => {
  const { login, geoprivacy } = data.value ?? {};
  if (!login || !geoprivacy) return undefined;
  return t('inaturalist.description', { login, position: t(`inaturalist.position.${geoprivacy}`) });
});

const send = async () => {
  try {
    const answer = await $fetch<InaturalistVisit & InaturalistSending>(
      `/api/visits/${props.visitId}/inaturalist/${bird.value!.id}`,
      { method: 'POST', body: { sound: !!bird.value!.sound && withSound.value, projects: projects.value } },
    );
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
