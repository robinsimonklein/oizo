<template>
  <UDashboardPanel id="settings-site">
    <template #header>
      <AppNavbar :title="site?.name ?? ''" back="/settings">
        <UDropdownMenu v-if="site" :items="menu" :content="{ align: 'end' }">
          <UButton
            icon="i-ph-dots-three"
            color="neutral"
            variant="ghost"
            :aria-label="t('settings.sites.actionsOf', { name: site.name })"
          />
        </UDropdownMenu>
      </AppNavbar>
    </template>

    <template #body>
      <UAlert v-if="error" color="error" variant="subtle" :title="t('settings.sites.loadFailed')" />
      <div v-else-if="site" class="w-full max-w-2xl space-y-4">
        <div class="grid gap-4" :class="{ 'sm:grid-cols-2': site.cameras.length }">
          <div v-if="site.cameras.length" class="grid gap-2" :class="{ 'grid-cols-2': site.cameras.length > 1 }">
            <CameraStill
              v-for="camera in site.cameras"
              :key="camera.id"
              :src="`/api/cameras/${camera.id}/latest.jpg?t=${openedAt}`"
              :alt="t('settings.sites.imageOf', { name: camera.frigateName })"
            />
          </div>

          <ul class="divide-default border-default divide-y self-start overflow-hidden rounded-lg border">
            <SettingRow :label="t('settings.sites.fieldName')" :value="site.name" @open="rename" />
            <SettingRow :label="t('settings.sites.fieldType')">
              <USelect
                :model-value="site.type"
                :items="typeItems"
                variant="ghost"
                class="text-muted -me-2.5"
                :aria-label="t('settings.sites.fieldType')"
                @update:model-value="save({ type: $event as SiteType })"
              />
            </SettingRow>
            <SettingRow
              :label="t('settings.sites.position')"
              :value="t(placed ? 'settings.sites.placed' : 'settings.sites.notPlaced')"
              @open="place"
            />
            <SettingRow
              :label="t('settings.sites.camera')"
              :value="formatList(site.cameras.map(camera => camera.frigateName)) || t('settings.sites.cameraNone')"
              :hint="missing ? t('settings.sites.missingInFrigate') : undefined"
              warning
              @open="panel = 'cameras'"
            />
          </ul>
        </div>

        <ul class="divide-default border-default divide-y overflow-hidden rounded-lg border">
          <SettingRow
            icon="i-ph-feather"
            :label="t('settings.sites.species')"
            :value="site.speciesFetchedAt ? formatNumber(site.allowedSpecies) : t('settings.sites.speciesAll')"
            :hint="placed ? undefined : t('settings.sites.speciesUnplaced')"
            @open="panel = 'species'"
          />
          <template v-if="site.type === 'feeder'">
            <SettingRow
              v-for="camera in site.cameras"
              :key="camera.id"
              icon="i-ph-grains"
              :label="t('settings.sites.reserve')"
              :hint="site.cameras.length > 1 ? camera.frigateName : undefined"
              :value="t(`settings.sites.reserveStates.${reserveOf(camera.id)?.state ?? 'off'}`)"
              @open="reserveCameraId = camera.id"
            />
          </template>
          <SettingRow
            icon="i-ph-cloud-sun"
            :label="t('settings.sites.weather')"
            :value="site.weatherStation?.name ?? 'Open-Meteo'"
            :hint="site.weatherStation?.lastError ? t('settings.sites.stationSilent') : undefined"
            warning
            @open="panel = 'weather'"
          />
          <SettingRow
            icon="i-ph-moon"
            :label="t('settings.sites.nightPause')"
            :hint="nightHint"
            :warning="nightRefused"
          >
            <USwitch
              :model-value="nightPause"
              :aria-label="t('settings.sites.nightPause')"
              @update:model-value="setNightPause"
            />
          </SettingRow>
        </ul>
      </div>

      <template v-if="site">
        <ResponsiveModal v-model:open="renaming" :title="t('settings.sites.fieldName')">
          <template #body>
            <form :id="nameForm" @submit.prevent="saveName">
              <UInput v-model="name" :maxlength="60" :aria-label="t('settings.sites.fieldName')" class="w-full" />
            </form>
          </template>
          <template #footer="{ sheet }">
            <UButton
              type="submit"
              :form="nameForm"
              :label="t('common.save')"
              :disabled="!name.trim()"
              :loading="saving"
              :class="{ 'ms-auto': !sheet }"
              v-bind="sheet ? SHEET_BUTTON : {}"
            />
          </template>
        </ResponsiveModal>

        <ResponsiveModal
          v-model:open="placing"
          :title="t('settings.sites.position')"
          :description="t('settings.sites.positionHint')"
        >
          <template #body>
            <SitePositionFields
              v-model:latitude="latitude"
              v-model:longitude="longitude"
              :others="placedSites(sites.filter(other => other.id !== site!.id))"
            />
          </template>
          <template #footer="{ sheet }">
            <UButton
              :label="t('common.save')"
              :disabled="!position && !emptied"
              loading-auto
              :class="{ 'ms-auto': !sheet }"
              v-bind="sheet ? SHEET_BUTTON : {}"
              @click="savePosition"
            />
          </template>
        </ResponsiveModal>

        <SiteCamerasModal
          v-if="panel === 'cameras'"
          :site="site"
          :open="true"
          @update:open="closePanel"
          @changed="refresh()"
        />
        <SiteSpeciesModal
          v-if="panel === 'species'"
          :site="site"
          :open="true"
          @update:open="closePanel"
          @changed="refresh()"
        />
        <SiteWeatherModal
          v-if="panel === 'weather'"
          :site="site"
          :open="true"
          @update:open="closePanel"
          @changed="refresh()"
        />
        <ShareModal
          v-if="panel === 'share'"
          :site-id="site.id"
          :name="site.name"
          :open="true"
          @update:open="closePanel"
        />
        <SeedReserveModal
          v-if="reserveCamera"
          :key="reserveCamera.id"
          :open="true"
          :camera-id="reserveCamera.id"
          :frigate-name="reserveCamera.frigateName"
          :reserve="reserveOf(reserveCamera.id)"
          :placed="placed"
          @update:open="value => !value && (reserveCameraId = undefined)"
        />
        <ConfirmModal
          v-model:open="removing"
          :title="t('settings.sites.delete', { name: site.name })"
          :label="t('common.delete')"
          :action="remove"
        />
      </template>
    </template>
  </UDashboardPanel>
</template>

<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui';

definePageMeta({ auth: 'admin' });
const t = useTranslate();
const { locale } = useI18n();
const route = useRoute();
const toast = useToast();
const { formatList, formatNumber } = useFormat();

const { data: sites, error, refresh, status } = useSites();
const site = computed(() => sites.value.find(item => item.id === Number(route.params.id)));
useHead({ title: () => `${site.value?.name ?? t('nav.settings')} · Oizo` });
// Deleted meanwhile, or an old address: back to the list, which opens the first site on a large screen.
watchEffect(() => {
  if (status.value === 'success' && !site.value) void navigateTo('/settings', { replace: true });
});

const openedAt = Date.now();
const placed = computed(() => !!site.value && site.value.latitude !== null && site.value.longitude !== null);
const typeItems = computed(() => SITE_TYPES.map(value => ({ label: t(`sites.types.${value}`), value })));
const { frigate, names } = useFrigateCameras();
const missing = computed(
  () => !!frigate.value?.ok && !!site.value?.cameras.some(camera => !names.value.includes(camera.frigateName)),
);

const fail = (failure: unknown) => toast.add({ title: errorText(failure) ?? t('common.error'), color: 'error' });

// Each setting is saved on its own; the server takes the whole site.
const saving = ref(false);
const save = async (changes: Partial<SiteFields>) => {
  const { id, name, type, latitude, longitude } = site.value!;
  saving.value = true;
  try {
    const saved = await $fetch<{ speciesError: string | null }>(`/api/sites/${id}`, {
      method: 'PUT',
      body: { name, type, latitude, longitude, ...changes },
    });
    if (saved.speciesError) toast.add({ title: saved.speciesError, color: 'warning' });
    await refresh();
    return true;
  } catch (failure) {
    fail(failure);
    return false;
  } finally {
    saving.value = false;
  }
};

const nameForm = useId();
const renaming = ref(false);
const name = ref('');
const rename = () => {
  name.value = site.value!.name;
  renaming.value = true;
};
const saveName = async () => {
  if (name.value.trim() && (await save({ name: name.value }))) renaming.value = false;
};

const placing = ref(false);
const latitude = ref('');
const longitude = ref('');
const position = computed(() => parsePosition(String(latitude.value), String(longitude.value)));
// A position can be removed, not half typed.
const emptied = computed(() => !String(latitude.value).trim() && !String(longitude.value).trim());
const place = () => {
  latitude.value = site.value!.latitude?.toString() ?? '';
  longitude.value = site.value!.longitude?.toString() ?? '';
  placing.value = true;
};
const savePosition = async () => {
  if (await save(position.value ?? { latitude: null, longitude: null })) placing.value = false;
};

// The switch follows the finger, then what the server kept.
const nightPending = ref<boolean>();
const nightPause = computed(() => nightPending.value ?? !!site.value?.nightPause);
const setNightPause = async (value: boolean) => {
  nightPending.value = value;
  await save({ nightPause: value });
  nightPending.value = undefined;
};
const nightRefused = computed(
  () => nightPause.value && !!site.value?.cameras.some(camera => camera.nightPause === 'refused'),
);
const nightHint = computed(() => {
  if (!nightPause.value) return t('settings.sites.nightPauseHint');
  if (nightRefused.value) return t('settings.sites.nightPauseRefused');
  const { latitude, longitude } = site.value!;
  if (latitude === null || longitude === null) return t('settings.sites.nightPauseUnplaced');
  const pause = nightPauseAt(new Date(), latitude, longitude);
  return pause
    ? t('settings.sites.nightPauseNext', {
        from: formatTime(locale.value, pause.from),
        until: formatTime(locale.value, pause.until),
      })
    : undefined;
});

const panel = ref<'cameras' | 'species' | 'weather' | 'share'>();
const closePanel = (open: boolean) => {
  if (!open) panel.value = undefined;
};

// The seed reserve seen by a feeder's camera.
const watched = useCameras();
const reserveOf = (id: number) => watched.value.find(camera => camera.id === id)?.reserve ?? null;
const reserveCameraId = ref<number>();
const reserveCamera = computed(() => site.value?.cameras.find(camera => camera.id === reserveCameraId.value));

const removing = ref(false);
const inUse = computed(() => !!site.value && (site.value.visits > 0 || site.value.cameras.length > 0));
const menu = computed<DropdownMenuItem[][]>(() => [
  [{ label: t('share.action'), icon: shareIcon(), onSelect: () => (panel.value = 'share') }],
  [
    {
      label: t('common.delete'),
      icon: 'i-ph-trash',
      color: 'error',
      // Its visits would go with it.
      disabled: inUse.value,
      description: inUse.value ? t('settings.sites.deleteBlocked') : undefined,
      onSelect: () => (removing.value = true),
    },
  ],
]);
const remove = async () => {
  try {
    await $fetch(`/api/sites/${site.value!.id}`, { method: 'DELETE' });
    removing.value = false;
    await refresh();
  } catch (failure) {
    fail(failure);
  }
};
</script>
