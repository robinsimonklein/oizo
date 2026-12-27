<template>
  <ResponsiveModal v-model:open="open" :title="t('settings.sites.cameras')">
    <template #body>
      <div class="space-y-6">
        <UAlert v-if="frigate && !frigate.ok" color="warning" variant="subtle" :title="frigate.error" />

        <ul v-if="site.cameras.length" class="divide-default border-default divide-y rounded-lg border">
          <li v-for="camera in site.cameras" :key="camera.id" class="space-y-2 px-3.5 py-3">
            <p class="text-highlighted flex items-center gap-2 font-medium">
              <span class="min-w-0 truncate">{{ camera.frigateName }}</span>
              <UBadge
                v-if="frigate?.ok && !names.includes(camera.frigateName)"
                :label="t('settings.sites.missingInFrigate')"
                color="warning"
                variant="subtle"
              />
            </p>
            <!-- Without a position, daylight is not known and the view is not watched. -->
            <template v-if="site.latitude !== null">
              <p class="text-muted text-sm">{{ t('settings.sites.relearnHint') }}</p>
              <UButton
                :label="t('settings.sites.relearn')"
                :aria-label="t('settings.sites.relearnOf', { name: camera.frigateName })"
                icon="i-ph-arrow-counter-clockwise"
                color="neutral"
                variant="outline"
                loading-auto
                @click="relearn(camera.id)"
              />
            </template>
          </li>
        </ul>
        <p v-else class="text-muted text-sm">{{ t('settings.sites.noCamera') }}</p>

        <section v-if="others.length" class="space-y-2">
          <h3 class="text-highlighted text-sm font-medium">{{ t('settings.sites.otherCameras') }}</h3>
          <ul class="divide-default border-default divide-y rounded-lg border">
            <li v-for="camera in others" :key="camera.name" class="flex items-center gap-3 px-3.5 py-2">
              <div class="min-w-0 grow">
                <p class="text-highlighted truncate font-medium">{{ camera.name }}</p>
                <p v-if="camera.site" class="text-muted truncate text-sm">{{ camera.site }}</p>
              </div>
              <UButton
                :label="t('settings.sites.useCamera')"
                :aria-label="t('settings.sites.useCameraOf', { name: camera.name })"
                color="neutral"
                variant="outline"
                loading-auto
                @click="assign(camera.name)"
              />
            </li>
          </ul>
          <p class="text-muted text-sm">{{ t('settings.sites.moveHint') }}</p>
        </section>
      </div>
    </template>
  </ResponsiveModal>
</template>

<script setup lang="ts">
// The cameras that watch a site, and those that could: a camera without a site, or the one of another site.
const props = defineProps<{ site: Site }>();
const emit = defineEmits<{ changed: [] }>();
const open = defineModel<boolean>('open', { default: false });

const t = useTranslate();
const toast = useToast();
const { data: sites } = useSites();
const { frigate, names, free } = useFrigateCameras();

const others = computed(() => [
  ...free.value.map(name => ({ name, site: undefined })),
  ...sites.value
    .filter(site => site.id !== props.site.id)
    .flatMap(site => site.cameras.map(camera => ({ name: camera.frigateName, site: site.name }))),
]);

const run = async (action: () => Promise<unknown>, done?: string) => {
  try {
    await action();
    if (done) toast.add({ title: done, color: 'success' });
    emit('changed');
  } catch (failure) {
    toast.add({ title: errorText(failure) ?? t('common.error'), color: 'error' });
  }
};
const assign = (frigateName: string) =>
  run(() => $fetch('/api/cameras', { method: 'PUT', body: { frigateName, siteId: props.site.id } }));
const relearn = (id: number) =>
  run(() => $fetch(`/api/cameras/${id}/relearn`, { method: 'POST' }), t('settings.sites.relearnStarted'));
</script>
