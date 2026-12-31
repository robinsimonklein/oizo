<template>
  <div
    ref="frame"
    class="text-dimmed flex items-center justify-center overflow-hidden"
    :class="[
      'relative',
      fullscreen
        ? 'bg-black [&_img]:object-contain [&_video]:object-contain'
        : 'border-default bg-muted aspect-video rounded-lg border',
    ]"
  >
    <!-- Kept in the page while the image shows: the tap that starts the live view unlocks its sound. -->
    <LiveVideo
      v-if="camera"
      v-show="live"
      ref="player"
      :camera-id="camera.id"
      :active="live"
      :label="t('camera.liveLabel', { site: camera.site })"
      @error="liveFailed"
      @ready="ready = $event"
      @audio="hasAudio = $event"
      @sound-blocked="soundBlocked = $event"
      @native-fullscreen="nativeFullscreen = $event"
    />
    <!-- Only when the browser refused the sound: a tap on the image turns it on. -->
    <button
      v-if="camera && live && hasAudio && soundBlocked"
      type="button"
      class="absolute inset-0 cursor-pointer"
      :aria-label="t('camera.tapForSound')"
      @click="player?.unmute()"
    />
    <!-- Over the video until it shows an image, so that starting the live view never empties the frame. -->
    <img
      v-if="camera && !(live && ready)"
      :key="camera.id"
      :src="`/api/cameras/${camera.id}/latest.jpg?t=${tick}`"
      :alt="t('camera.imageAlt', { site: camera.site })"
      class="absolute inset-0 size-full object-cover"
      :class="{ invisible: failed }"
      @load="failed = false"
      @error="failed = true"
    />
    <!-- Not before the cameras are known: there may well be one. -->
    <div v-if="camera ? unavailable : loaded" class="absolute flex items-center gap-2">
      <UIcon name="i-ph-video-camera-slash" class="size-6" />
      <span class="text-sm">{{ t('camera.unavailable') }}</span>
    </div>

    <!-- The whole image starts the live view. The button over it does the same, for the keyboard and screen readers. -->
    <button
      v-if="camera && !live && !unavailable"
      type="button"
      class="absolute inset-0 cursor-pointer"
      tabindex="-1"
      aria-hidden="true"
      @click="toggleLive"
    />

    <!-- Drawn small over the image, but as easy to tap as a larger button (44 px). -->
    <UButton
      v-if="camera"
      v-bind="liveButton"
      variant="solid"
      class="absolute top-2 left-2 before:absolute before:-inset-1.5"
      :aria-pressed="live"
      @click="toggleLive"
    />
    <UButton
      v-if="camera && (canFullscreen || (live && ready))"
      :icon="fullscreen ? 'i-ph-corners-in' : 'i-ph-corners-out'"
      :aria-label="t(fullscreen ? 'camera.exitFullscreen' : 'camera.fullscreen')"
      color="neutral"
      variant="solid"
      class="absolute top-2 right-2 before:absolute before:-inset-1.5"
      @click="toggleFullscreen"
    />
    <!-- The live view stopped by itself: said here rather than in a toast, gone before the person looks again. -->
    <div
      v-if="camera && timedOut && !live && !unavailable"
      class="bg-default/90 text-highlighted absolute flex items-center gap-3 rounded-lg py-2 ps-3 pe-2 text-sm backdrop-blur"
      role="status"
    >
      {{ t('camera.timedOut') }}
      <UButton :label="t('camera.resume')" icon="i-ph-play" color="neutral" variant="solid" @click="toggleLive" />
    </div>
    <UBadge
      v-if="camera && live && hasAudio && soundBlocked"
      :label="t('camera.tapForSound')"
      icon="i-ph-speaker-slash"
      color="neutral"
      variant="solid"
      class="pointer-events-none absolute top-12 right-2"
    />
    <!-- Frigate's image stays the last one it got: without this, a silent camera looks like a quiet one. -->
    <UBadge
      v-if="camera?.online === false && !unavailable"
      :label="t('camera.silent')"
      icon="i-ph-video-camera-slash"
      color="warning"
      variant="solid"
      class="absolute top-12 left-2"
    />
    <UBadge
      v-else-if="camera?.obstruction && !unavailable"
      :label="camera.obstruction.cause ? t(`camera.causes.${camera.obstruction.cause}`) : t('camera.obstructed')"
      icon="i-ph-drop-half"
      color="warning"
      variant="solid"
      class="absolute top-12 left-2"
    />
    <!-- What is happening on the site, over the bottom of the image. -->
    <div v-if="$slots.default && camera" class="pointer-events-none absolute inset-x-2 bottom-2 flex">
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
const t = useTranslate();
const { cameras, loaded } = useCameras();
const site = useSite();
// The camera of the selected site, otherwise the most recently active one (the API sorts them that way).
const camera = computed(() => cameras.value.find(item => item.siteId === site.value) ?? cameras.value[0]);

const failed = ref(false);

// Outside live view, one image every 10 s.
const tick = ref(0);
useRefresh(() => !live.value && tick.value++, 10_000);

// Live view costs bandwidth (about 1.5 Mbit/s): it stops by itself after 5 min, and when the page is
// hidden.
const LIVE_LIMIT = 5 * 60_000;
const live = ref(false);
/** Whether the stream shows an image: until then, the last still one stays. */
const ready = ref(false);
const timedOut = ref(false);
const { start: armLimit, stop: disarmLimit } = useTimeoutFn(
  () => {
    live.value = false;
    timedOut.value = true;
  },
  LIVE_LIMIT,
  { immediate: false },
);
const toast = useToast();
const liveFailed = () => {
  live.value = false;
  toast.add({
    title: t('camera.liveFailed'),
    description: t('camera.liveFailedHint'),
    color: 'warning',
  });
};

// The camera's sound, when its live view has some, and whether the browser refused to play it.
const hasAudio = ref(false);
const soundBlocked = ref(false);

watch(live, value => {
  disarmLimit();
  // Back to the still image: a new one, not the one from before the live view.
  if (!value) return void tick.value++;
  timedOut.value = false;
  armLimit();
});
/** No still image to show, and no live view instead. */
const unavailable = computed(() => failed.value && !live.value);

const liveButton = computed(() => {
  if (!live.value) return { label: t('camera.watchLive'), icon: 'i-ph-play', color: 'neutral' as const };
  if (!ready.value)
    return {
      label: t('camera.connecting'),
      icon: 'i-ph-circle-notch',
      color: 'neutral' as const,
      ui: { leadingIcon: 'animate-spin' },
    };
  return {
    label: t('camera.live'),
    icon: 'i-ph-broadcast',
    trailingIcon: 'i-ph-stop-fill',
    color: 'error' as const,
  };
});

// On iPhone, the native player can hide the page (home screen app): live view must not stop under it, or the video
// would be taken out of the page while it is fullscreen.
const nativeFullscreen = ref(false);
watch(live, value => !value && (nativeFullscreen.value = false));
const visibility = useDocumentVisibility();
const pageHidden = () => visibility.value === 'hidden' && !nativeFullscreen.value && (live.value = false);
watch([visibility, nativeFullscreen], pageHidden);
// Its page kept aside while another is shown: the live view stops, as when the page is hidden.
onDeactivated(() => {
  live.value = false;
  timedOut.value = false;
});

// Fullscreen for the whole frame (image or live view, with our buttons) when the browser allows it. On iPhone, only a
// video can go fullscreen: the button only appears in live view and opens the native player.
const frame = useTemplateRef('frame');
const player = useTemplateRef('player');
// The live view starts with sound: the tap itself must play the video, the stream only comes later.
const toggleLive = () => {
  if (!live.value) player.value?.unlock();
  live.value = !live.value;
};
const { isSupported: canFullscreen, isFullscreen: fullscreen, toggle } = useFullscreen(frame);
const toggleFullscreen = () => (canFullscreen.value ? toggle().catch(() => {}) : player.value?.enterNativeFullscreen());
</script>
