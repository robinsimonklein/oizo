<template>
  <div class="space-y-2">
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
        @durationchange="duration = video?.duration ?? 0"
        @timeupdate="current = video?.currentTime ?? 0"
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

    <!-- When each bird was there: a click plays from its arrival. -->
    <div
      v-if="segments.length"
      role="group"
      class="bg-accented relative h-1.5 rounded-full"
      :aria-label="t('visit.passages')"
    >
      <button
        v-for="(segment, index) in segments"
        :key="index"
        type="button"
        class="bg-inverted/60 hover:bg-inverted absolute inset-y-0 min-w-1.5 cursor-pointer rounded-full"
        :style="{ insetInlineStart: `${segment.left}%`, width: `${segment.width}%` }"
        :aria-label="segment.label"
        @click="seek(segment.start)"
      />
      <div
        class="bg-primary ring-default pointer-events-none absolute -top-1 h-3.5 w-0.5 rounded-full ring-2"
        :style="{ insetInlineStart: `${Math.min(100, (current / duration) * 100)}%` }"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import type Hls from 'hls.js';

const props = defineProps<{
  src: string;
  poster?: string;
  /** The bird to frame on the poster, when several may share it. */
  frame?: Box | null;
  /** Each bird's presence in the video, in seconds, drawn under it. */
  marks?: { start: number; end: number; label: string }[];
  /**
   * The length the marks expect, in seconds (see `videoLength`), once the visit is over: what the video has beyond it
   * was added at its start by Frigate, and moves the marks.
   */
  length?: number;
}>();

const t = useTranslate();

const video = useTemplateRef('video');
const unavailable = ref(false);
const started = ref(false);
const duration = ref(0);
const current = ref(0);

// Seconds Frigate added before the asked start: the video ends where asked, so its extra length is all at its start.
const lead = computed(() => {
  const total = duration.value;
  if (props.length === undefined || !total || !Number.isFinite(total)) return 0;
  return Math.max(0, total - props.length);
});

const segments = computed(() => {
  const total = duration.value;
  if (!total || !Number.isFinite(total) || unavailable.value) return [];
  return (props.marks ?? []).map(mark => {
    const start = Math.min(Math.max(mark.start + lead.value, 0), total);
    const end = Math.min(Math.max(mark.end + lead.value, start), total);
    return { ...mark, left: (start / total) * 100, width: ((end - start) / total) * 100 };
  });
});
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

/** Plays the video from this moment, in seconds as the marks count them. */
const seek = (seconds: number) => {
  if (!video.value) return;
  video.value.currentTime = Math.max(0, seconds + lead.value);
  video.value.play().catch(() => {});
};

defineExpose({ seek });
</script>
