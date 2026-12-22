<template>
  <UContainer class="flex min-h-dvh max-w-2xl flex-col justify-center gap-6 py-12">
    <div class="flex items-start gap-3">
      <div class="space-y-1">
        <h1 class="text-highlighted text-2xl font-semibold">{{ t('welcome.title') }}</h1>
        <p class="text-muted">{{ t('welcome.description') }}</p>
      </div>
      <LocaleSwitcher class="ms-auto" />
    </div>

    <UStepper v-model="step" :items="steps" disabled class="w-full" />

    <UPageCard v-if="step === 0">
      <p class="text-muted text-sm">{{ t('welcome.frigateIntro') }}</p>
      <FrigateConnectionForm v-if="settings" :settings="settings" :submit-label="t('welcome.continue')" @saved="next">
        <template #secondary>
          <UButton :label="t('welcome.later')" color="neutral" variant="outline" to="/" />
        </template>
      </FrigateConnectionForm>
    </UPageCard>

    <UPageCard v-else-if="step === 1">
      <p class="text-muted text-sm">{{ t('welcome.sitesIntro') }}</p>

      <UAlert
        v-if="!cameras.length"
        color="warning"
        variant="subtle"
        :title="t('welcome.noCamera')"
        :description="t('welcome.noCameraHint')"
      />

      <ul v-else class="divide-default border-default divide-y rounded-lg border">
        <li
          v-for="camera in cameras"
          :key="camera.frigateName"
          class="grid gap-2 px-4 py-3 sm:grid-cols-[1fr_2fr_1fr] sm:items-center"
        >
          <span class="font-mono text-sm">{{ camera.frigateName }}</span>
          <UInput v-model="camera.site" :placeholder="t('sites.name')" :aria-label="t('sites.name')" />
          <USelect v-model="camera.type" :items="typeItems" :aria-label="t('sites.type')" />
          <SitePositionFields
            v-model:latitude="camera.latitude"
            v-model:longitude="camera.longitude"
            :others="othersOf.get(camera.frigateName)"
            class="sm:col-span-3"
          />
        </li>
      </ul>

      <div class="flex items-center gap-2">
        <UButton :label="t('common.back')" icon="i-ph-arrow-left" color="neutral" variant="ghost" @click="step = 0" />
        <UButton
          :label="t('welcome.continue')"
          class="ms-auto"
          :disabled="cameras.some(camera => !camera.site.trim() || !validPosition(camera))"
          loading-auto
          @click="saveSites"
        />
      </div>
    </UPageCard>

    <UPageCard v-else-if="step === 2">
      <ModelSetup @installed="finished = true" />
      <p v-if="!finished" class="text-muted text-sm">{{ t('welcome.noModel') }}</p>
      <div class="flex items-center gap-2">
        <UButton :label="t('common.back')" icon="i-ph-arrow-left" color="neutral" variant="ghost" @click="step = 1" />
        <UButton
          v-if="!finished"
          :label="t('welcome.skip')"
          color="neutral"
          variant="outline"
          class="ms-auto"
          to="/"
          replace
        />
        <UButton
          v-if="withSound"
          :label="t('welcome.continue')"
          :disabled="!finished"
          :class="finished && 'ms-auto'"
          trailing-icon="i-ph-arrow-right"
          @click="step = 3"
        />
        <UButton
          v-else
          :label="t('welcome.finish')"
          :disabled="!finished"
          :class="finished && 'ms-auto'"
          to="/"
          replace
        />
      </div>
    </UPageCard>

    <!-- Only when a camera records sound: optional, the visits are identified without it. -->
    <UPageCard v-else-if="step === 3">
      <SoundModelSetup />
      <p class="text-muted text-sm">{{ t('welcome.soundIntro') }}</p>
      <div class="flex items-center gap-2">
        <UButton :label="t('common.back')" icon="i-ph-arrow-left" color="neutral" variant="ghost" @click="step = 2" />
        <UButton :label="t('welcome.finish')" class="ms-auto" to="/" replace />
      </div>
    </UPageCard>
  </UContainer>
</template>

<script setup lang="ts">
import type { StepperItem } from '@nuxt/ui';

definePageMeta({ auth: 'admin', layout: false });
const t = useTranslate();
useHead({ title: () => `${t('welcome.pageTitle')} · Oizo` });

const toast = useToast();
const { settings } = useAppSettings();
const { data: sites, refresh: refreshSites } = useSites();

const step = ref(0);
// The step of the sound model is offered when Frigate records the sound of a camera, asked once Frigate is set.
const { data: sound, refresh: refreshSound } = useFetch<SoundModelState>('/api/sound-model', {
  key: 'welcome-sound',
  server: false,
  immediate: false,
});
const withSound = computed(() => !!sound.value?.cameras?.length);
watch(step, value => value === 2 && refreshSound());
const steps = computed<StepperItem[]>(() => [
  { title: t('welcome.steps.frigate'), icon: 'i-ph-plug' },
  { title: t('welcome.steps.sites'), icon: 'i-ph-map-pin' },
  { title: t('welcome.steps.identification'), icon: 'i-ph-bird' },
  ...(withSound.value ? [{ title: t('welcome.steps.sound'), icon: 'i-ph-waveform' }] : []),
]);
const typeItems = computed(() => SITE_TYPES.map(value => ({ label: t(`sites.types.${value}`), value })));

type CameraSite = {
  frigateName: string;
  siteId?: number;
  site: string;
  type: SiteType;
  latitude: string;
  longitude: string;
};

const coordinate = (value: string | number) => (String(value).trim() ? Number(value) : null);
// Both coordinates or none, within bounds.
const validPosition = ({ latitude, longitude }: CameraSite) => {
  const [lat, lon] = [coordinate(latitude), coordinate(longitude)];
  if (lat === null || lon === null) return lat === lon;
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
};
const cameras = ref<CameraSite[]>([]);
// For each camera, the other sites already placed: two cameras often watch the same garden.
const othersOf = computed(() => {
  const placed = placedSites(
    cameras.value
      .filter(camera => camera.site.trim() && validPosition(camera))
      .map(camera => ({
        name: camera.site.trim(),
        latitude: coordinate(camera.latitude),
        longitude: coordinate(camera.longitude),
      })),
  );
  const unique = [...new Map(placed.map(site => [site.name, site])).values()];
  return new Map(
    cameras.value.map(camera => [camera.frigateName, unique.filter(site => site.name !== camera.site.trim())]),
  );
});

// Frigate's cameras, with the site they already have (detections received meanwhile create one).
const next = async () => {
  const check = await $fetch<FrigateCheck>('/api/settings/test-frigate', {
    method: 'POST',
    body: { frigateUrl: settings.value?.frigateUrl },
  }).catch(() => undefined);
  await refreshSites();

  const names = check?.ok ? check.cameras : [];
  cameras.value = names.map(frigateName => {
    const site = sites.value.find(item => item.cameras.some(camera => camera.frigateName === frigateName));
    const fallback = frigateName.charAt(0).toUpperCase() + frigateName.slice(1);
    return {
      frigateName,
      siteId: site?.id,
      site: site?.name ?? fallback,
      type: site?.type ?? 'feeder',
      latitude: site?.latitude?.toString() ?? '',
      longitude: site?.longitude?.toString() ?? '',
    };
  });
  step.value = 1;
};

const saveSites = async () => {
  // Detections may have arrived while typing and created a camera's site: we reuse it rather than create a
  // second one.
  await refreshSites();
  for (const camera of cameras.value) {
    camera.siteId ??= sites.value.find(item =>
      item.cameras.some(known => known.frigateName === camera.frigateName),
    )?.id;
  }

  try {
    // The same name means the same site.
    const created = new Map<string, number>();
    for (const camera of cameras.value) {
      const body = {
        name: camera.site.trim(),
        type: camera.type,
        latitude: coordinate(camera.latitude),
        longitude: coordinate(camera.longitude),
      };
      let siteId = created.get(body.name);
      if (!siteId && camera.siteId) {
        await $fetch(`/api/sites/${camera.siteId}`, { method: 'PUT', body });
        siteId = camera.siteId;
      } else if (!siteId) {
        siteId = (await $fetch<{ id: number }>('/api/sites', { method: 'POST', body })).id;
      }
      created.set(body.name, siteId);
      await $fetch('/api/cameras', { method: 'PUT', body: { frigateName: camera.frigateName, siteId } });
    }
  } catch {
    toast.add({ title: t('welcome.sitesFailed'), color: 'error' });
    return;
  }
  await refreshSites();
  step.value = 2;
};

const finished = ref(false);
</script>
