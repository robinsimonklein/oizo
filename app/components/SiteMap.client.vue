<template>
  <div class="site-map relative size-full">
    <div ref="container" class="size-full" />
    <!-- Moved into the map by MapLibre once the site is placed. -->
    <div class="hidden">
      <span ref="pin" class="block cursor-grab active:cursor-grabbing" :aria-label="t('sites.map.marker')">
        <UIcon name="i-ph-map-pin-fill" class="text-primary block size-9 drop-shadow-md" />
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
// The map of a site's position, used as `<LazySiteMap>`: MapLibre is only loaded where a position is chosen. Tiles
// from OpenFreeMap, free and keyless (https://openfreemap.org). Placing the pin, by a click or by dragging it, is
// rounded (`roundCoordinate`), but the pin stays where it was dropped.
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { AttributionControl, type LngLat, Map as MapLibre, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';

// MapLibre finds its worker next to its own file, which bundling breaks: Vite ships it as an asset instead.
setWorkerUrl(workerUrl);

// The credits, folded behind their button: MapLibre unfolds them at first, on every resize and style change.
class FoldedAttribution extends AttributionControl {
  constructor() {
    super({ compact: true });
    const unfold = this._updateCompact;
    this._updateCompact = () => {
      unfold();
      this._updateCompactMinimize();
    };
  }
}

const props = defineProps<{
  position: GeoPoint | null;
  /** The other placed sites, shown as dots: often in the same garden. */
  others: PlacedSite[];
  /** Where to look, after a search or a position from the device; a new object each time. */
  focus: (GeoPoint & { bounds: Bounds | null }) | null;
}>();
const emit = defineEmits<{ place: [position: GeoPoint]; unavailable: [] }>();

const t = useTranslate();
const colorMode = useColorMode();
const styleUrl = computed(
  () => `https://tiles.openfreemap.org/styles/${colorMode.value === 'dark' ? 'dark' : 'liberty'}`,
);

const container = useTemplateRef('container');
const pin = useTemplateRef('pin');
let map: MapLibre | undefined;
let marker: Marker | undefined;
let otherMarkers: Marker[] = [];
// Once the user has moved the map, the region guessed from the time zone no longer applies.
let moved = false;
const PLACED_ZOOM = 14;
// A little more than half the rounding step (`roundCoordinate`): rounding alone does not move the pin.
const SAME_PLACE = 0.000006;

const showPin = (lngLat: [number, number]) => {
  if (!map || !pin.value) return;
  if (!marker) {
    marker = new Marker({ element: pin.value, draggable: true, anchor: 'bottom' }).setLngLat(lngLat).addTo(map);
    marker.on('dragend', () => place(marker!.getLngLat()));
  } else marker.setLngLat(lngLat);
};

const place = (lngLat: LngLat) => {
  const { lng, lat } = lngLat.wrap();
  showPin([lng, lat]);
  emit('place', { latitude: roundCoordinate(lat), longitude: roundCoordinate(lng) });
};

// The position changed from outside the map (coordinates typed, the device, another site, a search).
const followPosition = () => {
  if (!map) return;
  const position = props.position;
  if (!position) {
    marker?.remove();
    marker = undefined;
    return;
  }
  const lngLat: [number, number] = [position.longitude, position.latitude];
  const current = marker?.getLngLat();
  if (
    current &&
    Math.abs(current.lat - position.latitude) < SAME_PLACE &&
    Math.abs(current.lng - position.longitude) < SAME_PLACE
  )
    return;
  showPin(lngLat);
  if (!map.getBounds().contains(lngLat)) map.easeTo({ center: lngLat, zoom: Math.max(map.getZoom(), PLACED_ZOOM) });
};

const showOthers = () => {
  if (!map) return;
  for (const other of otherMarkers) other.remove();
  otherMarkers = props.others.map(other => {
    const element = document.createElement('span');
    element.className = 'pointer-events-none block size-3.5 rounded-full border-2 border-white bg-neutral-500 shadow';
    element.title = other.name;
    return new Marker({ element }).setLngLat([other.longitude, other.latitude]).addTo(map!);
  });
};

// Without any position to start from, the region of the browser's time zone (Europe/Paris: France), found by the
// name of its city.
const guessRegion = async () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  const city = zone.includes('/') && !zone.startsWith('Etc/') ? zone.split('/').pop()!.replaceAll('_', ' ') : '';
  if (!city) return;
  const [found] = await $fetch<Place[]>('/api/places', { query: { q: city } }).catch(() => []);
  if (found && map && !moved && !props.position) map.jumpTo({ center: [found.longitude, found.latitude], zoom: 5 });
};

onMounted(() => {
  const start = props.position ?? props.others[0];
  let styled = false;
  try {
    map = new MapLibre({
      container: container.value!,
      style: styleUrl.value,
      center: start ? [start.longitude, start.latitude] : [10, 30],
      zoom: start ? PLACED_ZOOM : 1,
      maxZoom: 17,
      // A wheel or a finger scrolls the page; zooming takes Ctrl/⌘ or two fingers.
      cooperativeGestures: true,
      attributionControl: false,
      locale: {
        'Map.Title': t('sites.map.title'),
        'NavigationControl.ZoomIn': t('sites.map.zoomIn'),
        'NavigationControl.ZoomOut': t('sites.map.zoomOut'),
        'AttributionControl.ToggleAttribution': t('sites.map.attribution'),
        'AttributionControl.MapFeedback': t('sites.map.feedback'),
        'CooperativeGesturesHandler.WindowsHelpText': t('sites.map.ctrlScroll'),
        'CooperativeGesturesHandler.MacHelpText': t('sites.map.cmdScroll'),
        'CooperativeGesturesHandler.MobileHelpText': t('sites.map.twoFingers'),
      },
    });
  } catch {
    // No WebGL.
    emit('unavailable');
    return;
  }
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new FoldedAttribution());
  map.on('style.load', () => (styled = true));
  // Without its style (offline, OpenFreeMap unreachable), the map stays empty. A missing tile afterwards is no reason.
  map.on('error', () => !styled && emit('unavailable'));
  map.on('click', ({ lngLat }) => {
    place(lngLat);
    // Placed from afar: closer, to adjust it.
    if (map!.getZoom() < 9) map!.easeTo({ center: lngLat, zoom: 12 });
  });
  map.on('movestart', ({ originalEvent }) => originalEvent && (moved = true));

  showOthers();
  followPosition();
  if (!start) void guessRegion();
});

onBeforeUnmount(() => map?.remove());

watch(() => props.position, followPosition);
watch(() => props.others, showOthers);
watch(styleUrl, url => map?.setStyle(url));
watch(
  () => props.focus,
  focus => {
    if (!map || !focus) return;
    moved = true;
    if (focus.bounds) map.fitBounds(focus.bounds, { padding: 32, maxZoom: 15 });
    else map.flyTo({ center: [focus.longitude, focus.latitude], zoom: PLACED_ZOOM });
  },
);
</script>

<style>
/* MapLibre's controls are drawn for a light map. */
.dark .site-map .maplibregl-ctrl-group,
.dark .site-map .maplibregl-ctrl-attrib.maplibregl-compact {
  background-color: var(--ui-bg-elevated);
}
.dark .site-map .maplibregl-ctrl-group button + button {
  border-top-color: var(--ui-border);
}
.dark .site-map .maplibregl-ctrl-icon,
.dark .site-map .maplibregl-ctrl-attrib-button {
  filter: invert(1);
}
.dark .site-map .maplibregl-ctrl-attrib,
.dark .site-map .maplibregl-ctrl-attrib a {
  color: var(--ui-text-muted);
}
</style>
