<template>
  <div class="bg-muted border-default relative aspect-video shrink-0 overflow-hidden rounded-lg border">
    <video
      ref="video"
      :poster="poster"
      controls
      playsinline
      muted
      preload="metadata"
      class="size-full"
      @play="started = true"
    />
    <!-- On the poster only: the video moves on. -->
    <BirdFrame v-if="frame && poster && !started" :box="frame" />
    <UBadge
      v-if="unavailable"
      :label="t('visit.videoUnavailable')"
      color="neutral"
      variant="solid"
      class="absolute inset-s-2 top-2"
    />
  </div>
</template>

<script setup lang="ts">
import type Hls from 'hls.js';

const props = defineProps<{
  src: string;
  poster?: string;
  /** The bird to frame on the poster, when several may share it. */
  frame?: Box | null;
}>();

const t = useTranslate();

const video = useTemplateRef('video');
const unavailable = ref(false);
const started = ref(false);
let hls: Hls | undefined;
let destroyed = false;

onMounted(async () => {
  const element = video.value!;
  // Safari plays HLS itself; other browsers go through hls.js, loaded only here.
  const native = !!element.canPlayType('application/vnd.apple.mpegurl');
  // An mp4 file copied into the application plays everywhere, without hls.js.
  const direct = props.src.endsWith('.mp4');

  if (!direct && (!native || !navigator.vendor.startsWith('Apple'))) {
    const { default: Player } = await import('hls.js/light');
    if (destroyed) return;

    if (Player.isSupported()) {
      hls = new Player();
      hls.on(Player.Events.ERROR, (_event, data) => {
        if (data.fatal) unavailable.value = true;
      });
      hls.loadSource(props.src);
      hls.attachMedia(element);
      return;
    }
  }

  element.addEventListener('error', () => (unavailable.value = true));
  element.src = props.src;
});

onBeforeUnmount(() => {
  destroyed = true;
  hls?.destroy();
});

defineExpose({
  /** Plays the video from this moment, in seconds. */
  seek: (seconds: number) => {
    if (!video.value) return;
    video.value.currentTime = Math.max(0, seconds);
    video.value.play().catch(() => {});
  },
});
</script>
