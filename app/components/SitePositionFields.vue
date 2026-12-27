<template>
  <div class="space-y-2">
    <UInputMenu
      v-model:search-term="search"
      :model-value="chosen"
      :items="places"
      :loading="searching"
      ignore-filter
      label-key="label"
      description-key="detail"
      icon="i-ph-magnifying-glass"
      :placeholder="t('sites.searchPlace')"
      :aria-label="t('sites.searchPlace')"
      class="w-full"
      @update:model-value="choose"
    >
      <template #empty>{{ searchMessage }}</template>
    </UInputMenu>

    <div v-if="mapUsable" data-vaul-no-drag class="border-default bg-elevated h-60 overflow-hidden rounded-md border">
      <LazySiteMap
        :position="position"
        :others="others"
        :focus="focus"
        @place="setPosition"
        @unavailable="mapUsable = false"
      />
    </div>
    <p v-else class="text-muted text-sm">{{ t('sites.mapUnavailable') }}</p>
    <p v-if="mapUsable && !position" class="text-muted text-sm">{{ t('sites.mapHint') }}</p>

    <div v-if="typing || !mapUsable" class="flex items-start gap-2">
      <UFormField :label="t('sites.latitude')" name="latitude" class="grow">
        <UInput v-model="latitude" type="number" step="any" class="w-full" />
      </UFormField>
      <UFormField :label="t('sites.longitude')" name="longitude" class="grow">
        <UInput v-model="longitude" type="number" step="any" class="w-full" />
      </UFormField>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <UButton
        v-if="!position && others[0]"
        :label="t('sites.samePlaceAs', { name: others[0].name })"
        icon="i-ph-copy"
        color="neutral"
        variant="outline"
        size="sm"
        @click="moveTo(others[0])"
      />
      <UButton
        v-if="canLocate"
        :label="t('sites.useMyPosition')"
        icon="i-ph-crosshair"
        color="neutral"
        variant="outline"
        size="sm"
        :loading="locating"
        @click="askPosition"
      />
      <UButton
        v-if="position"
        :label="t('sites.removePosition')"
        icon="i-ph-x"
        color="neutral"
        variant="ghost"
        size="sm"
        @click="setPosition(null)"
      />
      <UButton
        v-if="mapUsable && !typing"
        :label="t('sites.typeCoordinates')"
        color="neutral"
        variant="ghost"
        size="sm"
        @click="typing = true"
      />
    </div>

    <PermissionModal
      v-model:open="asking"
      icon="i-ph-map-pin"
      :title="t('permission.position.title')"
      :description="t('permission.position.description')"
      :action="t('sites.useMyPosition')"
      @confirm="locate"
    />
  </div>
</template>

<script setup lang="ts">
// Position of a site, the same in the wizard, the settings and the dashboard's reminder: a search of the town or
// the address, a map to point at (`LazySiteMap`, which loads MapLibre only here) and the device's position (https or
// localhost only) all fill the coordinates, which can also be typed, once asked for. Optional, and never guessed: the map can start
// near the browser's region, but only the user places the pin.
const latitude = defineModel<string>('latitude', { required: true });
const longitude = defineModel<string>('longitude', { required: true });
const { others = [] } = defineProps<{ others?: PlacedSite[] }>();

const t = useTranslate();
const toast = useToast();

// UInput gives a number once typed in a number field.
const position = computed(() => parsePosition(String(latitude.value), String(longitude.value)));

const focus = ref<(GeoPoint & { bounds: Bounds | null }) | null>(null);
const setPosition = (value: GeoPoint | null) => {
  latitude.value = value ? String(value.latitude) : '';
  longitude.value = value ? String(value.longitude) : '';
};
const moveTo = (value: GeoPoint, bounds: Bounds | null = null) => {
  const rounded = { latitude: roundCoordinate(value.latitude), longitude: roundCoordinate(value.longitude) };
  setPosition(rounded);
  focus.value = { ...rounded, bounds };
};

// Offline or without WebGL, the coordinates are all there is.
const mapUsable = ref(true);
// Few people know their coordinates: the fields only show on request.
const typing = ref(false);

// Search of a town or an address, while typing.
const search = ref('');
const places = ref<Place[]>([]);
const chosen = ref<Place>();
const searching = ref(false);
const searchFailed = ref<string>();
const searchMessage = computed(() => {
  if (searchFailed.value) return searchFailed.value;
  return search.value.trim().length < 2 ? t('sites.searchHint') : t('sites.noPlaceFound');
});
let searchRequest: AbortController | undefined;
watchDebounced(
  search,
  async term => {
    searchRequest?.abort();
    searchFailed.value = undefined;
    if (term.trim().length < 2) places.value = [];
    if (term.trim().length < 2 || term === chosen.value?.label) return;
    const request = (searchRequest = new AbortController());
    searching.value = true;
    try {
      places.value = await $fetch<Place[]>('/api/places', { query: { q: term }, signal: request.signal });
    } catch (failure) {
      if (request.signal.aborted) return;
      places.value = [];
      searchFailed.value = (failure as { data?: { message?: string } }).data?.message ?? t('common.error');
    } finally {
      if (searchRequest === request) searching.value = false;
    }
  },
  { debounce: 300 },
);
// A removed position takes the search with it.
watch(position, value => {
  if (value) return;
  chosen.value = undefined;
  search.value = '';
});
const choose = (place: Place | undefined) => {
  if (!place) return;
  chosen.value = place;
  moveTo(place, place.bounds);
};

// Decided after mounting: the server cannot know, and a different first render would break hydration.
const canLocate = ref(false);
onMounted(() => (canLocate.value = 'geolocation' in navigator && window.isSecureContext));
const locating = ref(false);
const asking = ref(false);
const locate = () => {
  asking.value = false;
  locating.value = true;
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      moveTo(coords);
      locating.value = false;
    },
    ({ code, PERMISSION_DENIED }) => {
      toast.add(
        code === PERMISSION_DENIED
          ? {
              title: t('permission.position.denied'),
              description: t('permission.position.deniedHint'),
              color: 'warning',
            }
          : { title: t('sites.positionUnavailable'), color: 'warning' },
      );
      locating.value = false;
    },
  );
};
// What it is for is said before the browser asks; already allowed or refused, it asks nothing.
const askPosition = async () => {
  const state = await navigator.permissions
    ?.query({ name: 'geolocation' })
    .then(permission => permission.state)
    .catch(() => 'prompt');
  if (state === 'granted' || state === 'denied') locate();
  else asking.value = true;
};
</script>
