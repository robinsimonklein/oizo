<template>
  <UDashboardPanel id="settings-sites">
    <template #header>
      <AppNavbar :title="t('settings.sites.title')" back="/settings">
        <UButton :label="t('common.add')" icon="i-ph-plus" @click="edit()" />
      </AppNavbar>
    </template>

    <template #body>
      <div class="w-full max-w-2xl space-y-6">
        <UAlert v-if="error" color="error" variant="subtle" :title="t('settings.sites.loadFailed')" />

        <ul v-else class="divide-default border-default divide-y rounded-lg border">
          <li v-for="site in sites" :key="site.id" class="touch-targets flex items-center gap-3 px-4 py-3">
            <UIcon :name="site.type === 'nestbox' ? 'i-ph-house' : 'i-ph-bird'" class="text-muted size-5 shrink-0" />
            <div class="min-w-0 grow">
              <p class="text-highlighted">{{ site.name }}</p>
              <p class="text-muted text-sm">
                {{ t(`sites.types.${site.type}`) }} · {{ t('summary.visits', { count: site.visits }) }} ·
                {{
                  t(site.speciesFetchedAt ? 'sites.localSpecies' : 'sites.allSpecies', {
                    count: site.allowedSpecies,
                  })
                }}
              </p>
              <p v-if="site.weatherStation" class="text-muted flex items-center gap-1.5 text-sm">
                <UIcon name="i-ph-thermometer-hot" class="size-4" />
                {{ site.weatherStation.name }} ({{ weatherSourceLabel(site.weatherStation.provider) }})
                <UTooltip v-if="site.weatherStation.lastError" :text="site.weatherStation.lastError">
                  <UIcon name="i-ph-warning-circle" class="text-error size-4" />
                </UTooltip>
              </p>
            </div>
            <UButton
              icon="i-ph-share-network"
              color="neutral"
              variant="ghost"
              :aria-label="t('share.siteTitle', { name: site.name })"
              @click="sharingSiteId = site.id"
            />
            <UButton
              icon="i-ph-feather"
              color="neutral"
              variant="ghost"
              :aria-label="t('settings.sites.speciesOf', { name: site.name })"
              @click="speciesSiteId = site.id"
            />
            <UButton
              icon="i-ph-pencil-simple"
              color="neutral"
              variant="ghost"
              :aria-label="t('settings.sites.edit', { name: site.name })"
              @click="edit(site)"
            />
            <UButton
              v-if="!site.cameras.length && !site.visits"
              icon="i-ph-trash"
              color="error"
              variant="ghost"
              :aria-label="t('settings.sites.delete', { name: site.name })"
              loading-auto
              @click="remove(site)"
            />
          </li>
        </ul>

        <section class="space-y-2">
          <h2 class="text-highlighted text-sm font-medium">{{ t('settings.sites.cameras') }}</h2>
          <p class="text-muted text-sm">{{ t('settings.sites.camerasHint') }}</p>
          <UAlert v-if="frigate && !frigate.ok" color="warning" variant="subtle" :title="frigate.error" />
          <ul class="divide-default border-default divide-y rounded-lg border">
            <li
              v-for="camera in cameras"
              :key="camera.frigateName"
              class="touch-targets flex items-center gap-3 px-4 py-3"
            >
              <UIcon name="i-ph-security-camera" class="text-muted size-5 shrink-0" />
              <div class="min-w-0 grow">
                <p class="truncate font-mono text-sm">{{ camera.frigateName }}</p>
                <p v-if="camera.id" class="text-muted text-sm">
                  {{
                    camera.placed
                      ? t('settings.sites.clearView', { count: camera.clearDays })
                      : t('settings.sites.clearViewUnplaced')
                  }}
                </p>
                <p v-if="camera.nightPause === 'paused'" class="text-muted flex items-center gap-1.5 text-sm">
                  <UIcon name="i-ph-moon" class="size-4 shrink-0" />
                  {{ t('settings.sites.nightPausePaused') }}
                </p>
                <p v-else-if="camera.nightPause === 'refused'" class="text-warning text-sm">
                  {{ t('settings.sites.nightPauseRefused') }}
                </p>
              </div>
              <UButton
                v-if="camera.id && camera.placed"
                icon="i-ph-arrow-counter-clockwise"
                color="neutral"
                variant="ghost"
                :aria-label="t('settings.sites.relearnOf', { name: camera.frigateName })"
                @click="relearning = camera"
              />
              <UBadge
                v-if="!camera.inFrigate"
                :label="t('settings.sites.missingInFrigate')"
                color="warning"
                variant="subtle"
              />
              <UButton
                v-if="camera.id && camera.feeder"
                icon="i-ph-grains"
                :color="reserveOf(camera.id) ? 'primary' : 'neutral'"
                variant="ghost"
                :aria-label="t('reserve.title', { camera: camera.frigateName })"
                @click="reserveCameraId = camera.id"
              />
              <USelect
                :model-value="camera.siteId"
                :items="siteItems"
                :placeholder="t('settings.sites.ignored')"
                class="w-44"
                @update:model-value="assign(camera.frigateName, $event as number)"
              />
            </li>
            <li v-if="!cameras.length" class="text-muted px-4 py-3 text-sm">{{ t('settings.sites.noCamera') }}</li>
          </ul>
        </section>
      </div>

      <ResponsiveModal
        v-model:open="editOpen"
        :title="t(editing.id ? 'settings.sites.editTitle' : 'settings.sites.newTitle')"
      >
        <template #body>
          <UForm
            :schema="formSchema"
            :state="editing"
            :validate="validatePosition"
            class="space-y-4"
            @submit="saveSite"
          >
            <UFormField :label="t('settings.sites.fieldName')" name="name">
              <UInput v-model="editing.name" class="w-full" />
            </UFormField>
            <UFormField :label="t('settings.sites.fieldType')" name="type">
              <USelect v-model="editing.type" :items="typeItems" class="w-full" />
            </UFormField>
            <fieldset class="space-y-2">
              <legend class="text-default text-sm font-medium">{{ t('settings.sites.position') }}</legend>
              <p class="text-muted text-sm">{{ t('settings.sites.positionHint') }}</p>
              <SitePositionFields
                v-model:latitude="editing.latitude"
                v-model:longitude="editing.longitude"
                :others="otherPlaced"
              />
            </fieldset>
            <UFormField name="nightPause">
              <USwitch
                v-model="editing.nightPause"
                :label="t('settings.sites.nightPause')"
                :description="t('settings.sites.nightPauseHint')"
              />
              <template #help>
                <p v-if="editing.nightPause && !editingPosition">{{ t('settings.sites.nightPauseUnplaced') }}</p>
                <p v-else-if="editing.nightPause && nextPause">
                  {{
                    t('settings.sites.nightPauseNext', {
                      from: formatTime(locale, nextPause.from),
                      until: formatTime(locale, nextPause.until),
                    })
                  }}
                </p>
              </template>
            </UFormField>
            <UFormField
              :label="t('settings.sites.weatherStation')"
              :description="t('settings.sites.weatherStationHint')"
              name="station"
            >
              <USelect
                v-model="editing.station"
                :items="stationItems"
                :loading="stationsStatus === 'pending'"
                class="w-full"
              />
              <template #help>
                <p v-if="editingStation?.lastError" class="text-error">
                  {{ t('settings.sites.stationError', { message: editingStation.lastError }) }}
                </p>
                <p v-else-if="stationFields.length">
                  {{ t('settings.sites.stationMeasures', { fields: formatList(stationFields) }) }}
                </p>
                <p v-else-if="stationsStatus === 'success' && !stations?.length">
                  {{ t('settings.sites.noStation') }}
                  <ULink to="/settings/integrations" class="text-primary">{{ t('settings.integrations.title') }}</ULink>
                </p>
              </template>
            </UFormField>
            <UButton type="submit" :label="t('common.save')" block loading-auto />
          </UForm>
        </template>
      </ResponsiveModal>

      <SeedReserveModal
        v-if="reserveCamera"
        :open="true"
        :camera-id="reserveCamera.id!"
        :frigate-name="reserveCamera.frigateName"
        :reserve="reserveOf(reserveCamera.id)"
        :placed="!!reserveCamera.placed"
        @update:open="value => !value && (reserveCameraId = undefined)"
      />
      <ConfirmModal
        :open="!!relearning"
        :title="t('settings.sites.relearn')"
        :description="t('settings.sites.relearnHint')"
        :label="t('settings.sites.relearn')"
        color="primary"
        :action="relearn"
        @update:open="relearning = undefined"
      />

      <ShareModal
        v-if="sharingSite"
        :open="!!sharingSite"
        :target="{ siteId: sharingSite.id, name: sharingSite.name }"
        @update:open="value => !value && (sharingSiteId = undefined)"
      />

      <SiteSpeciesModal
        v-if="speciesSite"
        :site="speciesSite"
        :open="!!speciesSite"
        @update:open="value => !value && (speciesSiteId = undefined)"
        @changed="refresh()"
      />
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
import { z } from 'zod';

definePageMeta({ auth: 'admin' });
const t = useTranslate();
const { locale } = useI18n();
useHead({ title: () => `${t('settings.sites.title')} · Oizo` });

const toast = useToast();
const { formatList } = useFormat();
const { data: sites, error, refresh } = useFetch<Site[]>('/api/sites', { key: 'sites', default: () => [] });
const { data: status } = useFetch<AppStatus>('/api/status', { key: 'status', server: false });
const frigate = computed(() => status.value?.frigate);

const siteItems = computed(() => sites.value.map(site => ({ label: site.name, value: site.id })));
// On the form side, coordinates are text, empty or numeric.
const coordinateSchema = (limit: number) =>
  z
    .union([z.number(), z.string()])
    .refine(
      value => !String(value).trim() || Math.abs(Number(value)) <= limit,
      t('validation.between', { min: -limit, max: limit }),
    );
const formSchema = computed(() =>
  siteSchema(t).extend({ latitude: coordinateSchema(90), longitude: coordinateSchema(180) }),
);
const typeItems = computed(() => SITE_TYPES.map(value => ({ label: t(`sites.types.${value}`), value })));

// The cameras known to Oizo, and those Frigate declares before any detection has arrived.
const cameras = computed(() => {
  const inFrigate = frigate.value?.ok ? frigate.value.cameras : [];
  const known = sites.value.flatMap(site =>
    site.cameras.map(camera => ({
      ...camera,
      siteId: site.id,
      feeder: site.type === 'feeder',
      // Without a position, daylight is not known and the view is not watched.
      placed: site.latitude !== null && site.longitude !== null,
    })),
  );
  const names = [...new Set([...known.map(camera => camera.frigateName), ...inFrigate])].sort();
  return names.map(frigateName => ({
    ...known.find(camera => camera.frigateName === frigateName),
    frigateName,
    inFrigate: !frigate.value?.ok || inFrigate.includes(frigateName),
  }));
});

// The seed reserve seen by a feeder's camera.
const watched = useCameras();
const reserveOf = (id?: number) => watched.value.find(camera => camera.id === id)?.reserve ?? null;
const reserveCameraId = ref<number>();
const reserveCamera = computed(() => cameras.value.find(camera => camera.id && camera.id === reserveCameraId.value));

const fail = (failure: unknown) => {
  const data = (failure as { data?: { message?: string } }).data;
  toast.add({ title: data?.message ?? t('common.error'), color: 'error' });
};

const editOpen = ref(false);
// Coordinates kept as text while typing, empty if the site has no position. The station is `provider:id`, `open-meteo`
// for Open-Meteo only.
const editing = reactive<{
  id?: number;
  name: string;
  type: SiteType;
  latitude: string;
  longitude: string;
  nightPause: boolean;
  station: string;
}>({
  name: '',
  type: 'feeder',
  latitude: '',
  longitude: '',
  nightPause: false,
  station: OPEN_METEO,
});
const editingPosition = computed(() => parsePosition(String(editing.latitude), String(editing.longitude)));
const nextPause = computed(() => {
  const position = editingPosition.value;
  return position && nightPauseAt(new Date(), position.latitude, position.longitude);
});

// The stations of the connected services, asked when the form opens.
const {
  data: stations,
  status: stationsStatus,
  execute: loadStations,
} = useFetch<WeatherStationChoice[]>('/api/weather-stations', { immediate: false, server: false, default: () => [] });
const stationKey = (station: { provider: string; id: string }) => `${station.provider}:${station.id}`;
const editingSite = computed(() => sites.value.find(site => site.id === editing.id));
const otherPlaced = computed(() => placedSites(sites.value.filter(site => site.id !== editing.id)));
const editingStation = computed(() =>
  editingSite.value?.weatherStation && stationKey(editingSite.value.weatherStation) === editing.station
    ? editingSite.value.weatherStation
    : null,
);
const stationItems = computed(() => {
  const choices = [...(stations.value ?? [])];
  // The current station stays listed even when its service no longer offers it.
  const current = editingSite.value?.weatherStation;
  if (current && !choices.some(choice => stationKey(choice) === stationKey(current))) choices.push(current);
  return [
    { label: t('settings.sites.openMeteoOnly'), value: OPEN_METEO },
    ...choices.map(choice => ({
      label: `${choice.name} (${weatherSourceLabel(choice.provider)})`,
      value: stationKey(choice),
    })),
  ];
});
const stationFields = computed(() => {
  const choice = [...(stations.value ?? []), editingSite.value?.weatherStation].find(
    item => item && stationKey(item) === editing.station,
  );
  return (choice?.fields ?? []).map(field => t(`weather.fields.${field}`));
});
const speciesSiteId = ref<number>();
const sharingSiteId = ref<number>();
const sharingSite = computed(() => sites.value.find(site => site.id === sharingSiteId.value));
const speciesSite = computed(() => sites.value.find(site => site.id === speciesSiteId.value));

const edit = (site?: Site) => {
  Object.assign(
    editing,
    site
      ? {
          id: site.id,
          name: site.name,
          type: site.type,
          latitude: site.latitude?.toString() ?? '',
          longitude: site.longitude?.toString() ?? '',
          nightPause: site.nightPause,
          station: site.weatherStation ? stationKey(site.weatherStation) : OPEN_METEO,
        }
      : {
          id: undefined,
          name: '',
          type: 'feeder',
          latitude: '',
          longitude: '',
          nightPause: false,
          station: OPEN_METEO,
        },
  );
  editOpen.value = true;
  void loadStations();
};

const coordinate = (value: string | number) => (String(value).trim() ? Number(value) : null);
// Both coordinates, or none.
const validatePosition = () => {
  const [latitude, longitude] = [coordinate(editing.latitude), coordinate(editing.longitude)];
  if ((latitude === null) === (longitude === null)) return [];
  return [{ name: latitude === null ? 'latitude' : 'longitude', message: t('validation.positionTogether') }];
};

const saveSite = async () => {
  const { id, name, type, nightPause } = editing;
  try {
    const saved = await $fetch<{ id: number; speciesError: string | null }>(id ? `/api/sites/${id}` : '/api/sites', {
      method: id ? 'PUT' : 'POST',
      body: {
        name,
        type,
        latitude: coordinate(editing.latitude),
        longitude: coordinate(editing.longitude),
        nightPause,
      },
    });
    const before = editingSite.value?.weatherStation;
    if (editing.station !== (before ? stationKey(before) : OPEN_METEO)) {
      const [provider, ...rest] = editing.station.split(':');
      await $fetch(`/api/sites/${saved.id}/weather-station`, {
        method: 'PUT',
        body: { station: editing.station === OPEN_METEO ? null : { provider, id: rest.join(':') } },
      });
    }
    if (saved.speciesError) toast.add({ title: saved.speciesError, color: 'warning' });
    editOpen.value = false;
    await refresh();
  } catch (failure) {
    fail(failure);
  }
};

const remove = async (site: Site) => {
  try {
    await $fetch(`/api/sites/${site.id}`, { method: 'DELETE' });
    await refresh();
  } catch (failure) {
    fail(failure);
  }
};

const relearning = ref<{ id?: number }>();
const relearn = async () => {
  try {
    await $fetch(`/api/cameras/${relearning.value!.id}/relearn`, { method: 'POST' });
    relearning.value = undefined;
    toast.add({ title: t('settings.sites.relearnStarted'), color: 'success' });
    await refresh();
  } catch (failure) {
    fail(failure);
  }
};

const assign = async (frigateName: string, siteId: number) => {
  try {
    await $fetch('/api/cameras', { method: 'PUT', body: { frigateName, siteId } });
    await refresh();
  } catch (failure) {
    fail(failure);
  }
};
</script>
