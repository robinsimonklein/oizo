<template>
  <ResponsiveModal v-model:open="open" :title="t('settings.sites.newTitle')">
    <template #body>
      <form :id="formId" class="space-y-4" @submit.prevent="add">
        <UFormField v-if="free.length" :label="t('settings.sites.camera')">
          <USelect v-model="camera" :items="cameraItems" class="w-full" />
        </UFormField>
        <CameraStill
          v-if="camera !== NO_CAMERA"
          :src="`/api/frigate-cameras/${encodeURIComponent(camera)}/latest.jpg`"
          :alt="t('settings.sites.imageOf', { name: camera })"
        />
        <UFormField :label="t('settings.sites.fieldName')">
          <UInput v-model="name" :maxlength="60" class="w-full" />
        </UFormField>
        <UTabs v-model="type" :items="typeItems" :content="false" :aria-label="t('settings.sites.fieldType')" />
        <USwitch v-if="neighbor" v-model="samePlace" :label="t('sites.samePlaceAs', { name: neighbor.name })" />
      </form>
    </template>
    <template #footer="{ sheet }">
      <UButton
        type="submit"
        :form="formId"
        :label="t('common.add')"
        :disabled="!name.trim()"
        :loading="adding"
        :class="{ 'ms-auto': !sheet }"
        v-bind="sheet ? SHEET_BUTTON : {}"
      />
    </template>
  </ResponsiveModal>
</template>

<script setup lang="ts">
// A new site in one panel: the camera that has none yet, a name, and the place of the first one, since two cameras
// often watch the same garden. The rest has its defaults, and is set on the site's page.
const open = defineModel<boolean>('open', { default: false });
const emit = defineEmits<{ added: [id: number] }>();

const t = useTranslate();
const toast = useToast();
const formId = useId();
const { data: sites, refresh } = useSites();
const { free, refresh: refreshStatus } = useFrigateCameras();

/** No camera: a select has no empty value. No Frigate camera can bear this name. */
const NO_CAMERA = ':none';
const camera = ref(NO_CAMERA);
const name = ref('');
const type = ref<SiteType>('feeder');
const samePlace = ref(true);
const neighbor = computed(() => placedSites(sites.value)[0]);

const cameraItems = computed(() => [
  ...free.value.map(value => ({ label: value, value })),
  { label: t('settings.sites.cameraLater'), value: NO_CAMERA },
]);
const typeItems = computed(() =>
  SITE_TYPES.map(value => ({ label: t(`sites.types.${value}`), icon: siteIcon(value), value })),
);

// The camera's name is the first guess for the site's, until one is typed.
const nameOf = (frigateName: string) =>
  frigateName === NO_CAMERA ? '' : frigateName.charAt(0).toUpperCase() + frigateName.slice(1).replaceAll('_', ' ');
watch(camera, (value, before) => {
  if (!name.value.trim() || name.value === nameOf(before)) name.value = nameOf(value);
});
// The free cameras come after the panel opens, and one of them may get its site meanwhile (its first detection).
watch(
  free,
  (value, before) => {
    if (!before?.length || (camera.value !== NO_CAMERA && !value.includes(camera.value))) {
      camera.value = value[0] ?? NO_CAMERA;
    }
  },
  { immediate: true },
);
onMounted(() => Promise.all([refresh(), refreshStatus()]));

const adding = ref(false);
const add = async () => {
  if (!name.value.trim() || adding.value) return;
  adding.value = true;
  const fail = (failure: unknown) => toast.add({ title: errorText(failure) ?? t('common.error'), color: 'error' });
  try {
    const place = samePlace.value ? neighbor.value : undefined;
    const site = await $fetch<{ id: number; speciesError: string | null }>('/api/sites', {
      method: 'POST',
      body: {
        name: name.value,
        type: type.value,
        latitude: place?.latitude ?? null,
        longitude: place?.longitude ?? null,
      },
    });
    if (site.speciesError) toast.add({ title: site.speciesError, color: 'warning' });
    // The site exists from here: if its camera does not follow, it is chosen again on its page.
    if (camera.value !== NO_CAMERA) {
      await $fetch('/api/cameras', { method: 'PUT', body: { frigateName: camera.value, siteId: site.id } }).catch(fail);
    }
    await refresh();
    open.value = false;
    emit('added', site.id);
  } catch (failure) {
    fail(failure);
  } finally {
    adding.value = false;
  }
};
</script>
