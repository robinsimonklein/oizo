<template>
  <ResponsiveModal v-model:open="open" :title="t('inaturalist.action')" :description="description">
    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="t('inaturalist.loadFailed')" />
      <LoadingSkeleton v-else-if="!data" kind="rows" :count="2" />

      <div v-else-if="!data.connected" class="space-y-3">
        <p class="text-muted text-sm">{{ t('inaturalist.notConnected') }}</p>
        <UButton
          :label="t('inaturalist.openSettings')"
          to="/settings/integrations/inaturalist"
          color="neutral"
          variant="outline"
          trailing-icon="i-ph-arrow-right"
        />
      </div>

      <div v-else class="space-y-4">
        <UAlert v-if="!data.placed" color="warning" variant="subtle" :title="t('inaturalist.notPlaced')" />

        <ul class="card-list">
          <!-- On a phone the buttons go under the text, which keeps the width for the name and the player. -->
          <li v-for="species in data.species" :key="species.id" class="flex items-center gap-3 p-3 max-md:flex-wrap">
            <img
              v-if="species.coverId"
              :src="`/api/detections/${species.coverId}/crop.jpg?w=160&f=webp`"
              alt=""
              class="bg-elevated size-14 shrink-0 rounded-md object-cover"
            />
            <span v-else class="bg-elevated size-14 shrink-0 rounded-md" />

            <div class="min-w-0 grow max-md:basis-[calc(100%-4.25rem)]">
              <p class="text-highlighted font-medium">{{ species.name }}</p>
              <p class="text-muted truncate text-sm italic">{{ species.scientificName }}</p>
              <p v-if="species.sent" class="text-muted text-xs">
                {{
                  [
                    t('inaturalist.sent', { date: formatShortDay(species.sent.sentAt) }),
                    ...species.sent.projects.map(project => project.title),
                  ].join(' · ')
                }}
              </p>
              <!-- Not confirmed yet: the button beside says it. -->
              <p v-else-if="species.blocker && species.blocker !== 'unconfirmed'" class="text-muted text-xs">
                {{ t(`inaturalist.blocker.${species.blocker}`) }}
              </p>
              <!-- Heard by the sound model as well: listened to, and kept or left out, before sending. Its length is asked
                   at once, so that a sound no longer there is said before sending. -->
              <div v-else-if="species.sound" class="mt-2 space-y-1">
                <UCheckbox
                  v-model="withSound[species.id]"
                  :label="t('inaturalist.soundAttach')"
                  :disabled="unavailable.has(species.id)"
                  size="sm"
                />
                <p v-if="unavailable.has(species.id)" class="text-muted text-xs">
                  {{ t('inaturalist.soundUnavailable') }}
                </p>
                <audio
                  v-else
                  :src="`/api/visits/${visitId}/inaturalist/${species.id}/sound.m4a`"
                  controls
                  data-vaul-no-drag
                  preload="metadata"
                  class="h-8 w-full max-w-xs"
                  @error="soundFailed(species.id)"
                />
              </div>
            </div>

            <div v-if="species.sent" class="flex shrink-0 flex-wrap gap-1 max-md:ms-17 md:justify-end">
              <UButton
                :label="t('inaturalist.view')"
                :to="species.sent.url"
                target="_blank"
                external
                trailing-icon="i-ph-arrow-square-out"
                color="neutral"
                variant="outline"
                size="sm"
              />
              <!-- Removing deletes the observation on iNaturalist: asked twice. -->
              <UButton
                :label="t(removing === species.id ? 'inaturalist.confirmRemove' : 'inaturalist.remove')"
                color="error"
                :variant="removing === species.id ? 'soft' : 'ghost'"
                size="sm"
                loading-auto
                @click="remove(species.id)"
              />
            </div>
            <!-- Sure for the model, but an observation vouches for a person's word: confirmed here in one gesture. -->
            <UButton
              v-else-if="species.blocker === 'unconfirmed'"
              :label="t('visit.confirmSpecies')"
              icon="i-ph-check"
              color="neutral"
              variant="outline"
              size="sm"
              class="shrink-0 max-md:ms-17"
              loading-auto
              @click="confirm(species.id)"
            />
            <UButton
              v-else
              :label="t('inaturalist.send')"
              icon="i-ph-paper-plane-tilt"
              size="sm"
              class="shrink-0 max-md:ms-17"
              :disabled="!!species.blocker || !data.placed"
              loading-auto
              @click="send(species.id)"
            />
          </li>
        </ul>

        <!-- One choice for what is sent from here, back to the default ones the next time. -->
        <InaturalistProjects
          v-if="data.species.some(species => !species.sent)"
          v-model="projects"
          :label="t('inaturalist.projects.add')"
        />
      </div>
    </template>
  </ResponsiveModal>
</template>

<script setup lang="ts">
const props = defineProps<{ visitId: number }>();
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{
  /** A species was confirmed from the window: the visit changed. */
  confirmed: [];
  /** An observation was sent or removed. */
  changed: [];
}>();

const t = useTranslate();
const toast = useToast();
const { formatShortDay } = useFormat();

// Asked when the window opens: the visit may have been corrected since.
const { data, error, refresh } = useFetch<InaturalistVisit>(() => `/api/visits/${props.visitId}/inaturalist`, {
  immediate: false,
  watch: false,
  server: false,
});
// The projects of this opening: the default ones, unless the person changes them.
const projects = ref<InaturalistProject[]>([]);
watch(open, async value => {
  if (!value) return;
  removing.value = undefined;
  unavailable.clear();
  await refresh();
  projects.value = data.value?.projects ?? [];
});

const description = computed(() => {
  const { connected, login, geoprivacy } = data.value ?? {};
  if (!connected || !login || !geoprivacy) return undefined;
  return t('inaturalist.description', { login, position: t(`inaturalist.position.${geoprivacy}`) });
});

const fail = (failure: unknown) => {
  const message = errorText(failure);
  toast.add({ title: message ?? t('common.error'), color: 'error' });
};

// Whether to add the sound heard, per species: yes unless the person unchecks it.
const withSound = reactive<Record<number, boolean>>({});
watch(data, value => {
  for (const species of value?.species ?? []) if (species.sound) withSound[species.id] ??= true;
});
// Species whose sound could not be played: the video or its sound is gone.
const unavailable = reactive(new Set<number>());
const soundFailed = (speciesId: number) => {
  unavailable.add(speciesId);
  withSound[speciesId] = false;
};

const send = async (speciesId: number) => {
  try {
    const sound = !!data.value?.species.find(item => item.id === speciesId)?.sound && !!withSound[speciesId];
    const answer = await $fetch<InaturalistVisit & InaturalistSending>(
      `/api/visits/${props.visitId}/inaturalist/${speciesId}`,
      { method: 'POST', body: { sound, projects: projects.value } },
    );
    data.value = answer;
    emit('changed');
    if (answer.sound === 'failed') toast.add({ title: t('inaturalist.sentWithoutSound'), color: 'warning' });
    if (answer.refusedBy.length) {
      const names = answer.refusedBy.map(project => project.title).join(', ');
      toast.add({ title: t('inaturalist.sentWithoutProjects', { projects: names }), color: 'warning' });
    }
    if (answer.sound !== 'failed' && !answer.refusedBy.length)
      toast.add({ title: t('inaturalist.sentDone'), color: 'success' });
  } catch (failure) {
    fail(failure);
  }
};

const confirm = async (speciesId: number) => {
  try {
    await $fetch(`/api/visits/${props.visitId}/species`, { method: 'PUT', body: { speciesId, from: speciesId } });
    await refresh();
    emit('confirmed');
  } catch (failure) {
    fail(failure);
  }
};

// The species whose removal was asked once.
const removing = ref<number>();
const remove = async (speciesId: number) => {
  if (removing.value !== speciesId) {
    removing.value = speciesId;
    return;
  }
  try {
    data.value = await $fetch<InaturalistVisit>(`/api/visits/${props.visitId}/inaturalist/${speciesId}`, {
      method: 'DELETE',
    });
    removing.value = undefined;
    emit('changed');
    toast.add({ title: t('inaturalist.removedDone'), color: 'success' });
  } catch (failure) {
    fail(failure);
  }
};
</script>
