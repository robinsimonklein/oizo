<template>
  <UAlert
    v-for="camera in short"
    :key="camera.id"
    color="warning"
    variant="subtle"
    icon="i-ph-grains"
    :title="t(camera.reserve?.state === 'empty' ? 'reserve.emptyTitle' : 'reserve.lowTitle', { site: camera.site })"
    :description="t(camera.reserve?.state === 'empty' ? 'reserve.emptyHint' : 'reserve.lowHint')"
    :actions="
      mayEdit
        ? [
            {
              label: t('reserve.refilled'),
              icon: 'i-ph-check',
              color: 'warning',
              variant: 'solid',
              loadingAuto: true,
              onClick: () => refill(camera.id),
            },
          ]
        : undefined
    "
  />
</template>

<script setup lang="ts">
// The seed reserves in view that run low or are empty, with a button to say they were filled (not for
// observers).
const t = useTranslate();
const toast = useToast();
const { mayEdit } = useUserSession();
const site = useSite();
const { cameras } = useCameras();
const short = computed(() =>
  cameras.value.filter(
    ({ siteId, reserve }) =>
      (!site.value || siteId === site.value) && (reserve?.state === 'low' || reserve?.state === 'empty'),
  ),
);

const refill = async (id: number) => {
  try {
    await $fetch(`/api/cameras/${id}/reserve/refill`, { method: 'POST' });
    await refreshNuxtData('cameras');
    toast.add({ title: t('reserve.refillSaved'), color: 'success' });
  } catch {
    toast.add({ title: t('common.error'), color: 'error' });
  }
};
</script>
