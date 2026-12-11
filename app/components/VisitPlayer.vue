<template>
  <div class="border-default overflow-hidden rounded-lg border">
    <!-- The video with its controls laid over it: this part goes full screen. -->
    <div
      ref="stage"
      tabindex="0"
      class="relative bg-black outline-none"
      :class="isFullscreen ? 'h-full' : 'aspect-video'"
      @keydown="onKey"
      @pointermove="wake"
      @pointerleave="idle = true"
    >
      <video
        ref="video"
        :poster="poster"
        playsinline
        muted
        preload="metadata"
        class="size-full cursor-pointer object-contain"
        @click="toggle"
        @play="
          started = true;
          playing = true;
        "
        @pause="playing = false"
        @waiting="waiting = true"
        @playing="waiting = false"
        @canplay="waiting = false"
        @durationchange="duration = video?.duration ?? 0"
        @loadedmetadata="start !== undefined && seek(start)"
        @timeupdate="sync"
        @seeked="sync"
        @volumechange="muted = video?.muted ?? true"
        @ratechange="rate = video?.playbackRate ?? 1"
      />
      <!-- On the poster only: the video moves on. -->
      <BirdFrame v-if="frame && poster && !started" :box="frame" />
      <button
        v-if="!started && !unavailable"
        type="button"
        class="absolute top-1/2 left-1/2 flex size-14 -translate-1/2 cursor-pointer items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm hover:bg-black/75"
        :aria-label="t('player.play')"
        @click="toggle"
      >
        <UIcon name="i-lucide-play" class="ms-0.5 size-6" />
      </button>
      <UIcon
        v-else-if="waiting && playing"
        name="i-lucide-loader-circle"
        class="pointer-events-none absolute top-1/2 left-1/2 size-8 -translate-1/2 animate-spin text-white"
      />
      <UBadge
        v-if="unavailable"
        :label="t('visit.videoUnavailable')"
        color="neutral"
        variant="solid"
        class="absolute inset-s-2 top-2"
      />

      <!-- Who is on screen right now. -->
      <ul v-if="started && present.length" class="pointer-events-none absolute inset-s-2 top-2 flex flex-wrap gap-1.5">
        <li
          v-for="row in present"
          :key="row.key"
          class="flex items-center gap-1.5 rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white backdrop-blur-sm"
        >
          <span class="size-2 rounded-full" :style="{ background: row.color }" />
          {{ row.group?.name ?? t(row.group ? 'visit.unknownSpecies' : 'visit.identifying') }}
          <span v-if="row.count > 1" class="text-white/70">×{{ row.count }}</span>
        </li>
      </ul>

      <!-- The controls, over the bottom of the image: they fade while the video plays untouched. -->
      <div
        class="dark absolute inset-x-0 bottom-0 bg-linear-to-t from-black/80 to-transparent px-3 pt-10 pb-1.5 text-white transition-opacity duration-200"
        :class="shown ? '' : 'pointer-events-none opacity-0'"
      >
        <!--
          Where the video is and, under it, a thin line per species with its birds in its color. A press or a drag
          moves the video; hovering says who is there at that moment.
        -->
        <div
          role="slider"
          class="group/bar relative cursor-pointer touch-none py-1.5"
          :aria-label="t('player.position')"
          :aria-valuemin="0"
          :aria-valuemax="Math.round(total)"
          :aria-valuenow="Math.round(current)"
          :aria-valuetext="clock(current)"
          v-on="bar.handlers"
          @pointermove="point"
          @pointerleave="hover = null"
        >
          <div class="h-1 rounded-full bg-white/30">
            <div class="h-full rounded-full bg-white" :style="{ width: `${progress}%` }" />
          </div>
          <div
            v-for="row in tracks"
            :key="row.key"
            :data-track="row.key"
            class="relative mt-0.5 h-1 rounded-full group-hover/bar:h-1.5"
            :class="hover !== null && row.key === featured?.row ? 'bg-white/30' : 'bg-white/10'"
          >
            <span
              v-for="passage in row.passages"
              :key="passage.id"
              class="absolute inset-y-0 min-w-1 rounded-full"
              :style="{ left: `${passage.left}%`, width: `${passage.width}%`, background: row.color }"
            />
          </div>
          <span
            class="pointer-events-none absolute inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full bg-white"
            :style="{ left: `${progress}%` }"
          />

          <div
            v-if="hover !== null && total"
            class="pointer-events-none absolute bottom-full mb-1 flex -translate-x-1/2 flex-col items-center gap-1.5 rounded-lg bg-black/80 p-1.5 text-xs backdrop-blur-sm"
            :style="{ left: `${Math.min(Math.max(hover * 100, 13), 87)}%` }"
          >
            <!-- The bird of the line pointed at, large; the others there at that moment are only named. -->
            <template v-if="featured">
              <VisitThumbnail :base="base" :detection-id="featured.hasSnapshot ? featured.id : null" class="size-36!" />
              <ul class="space-y-0.5 self-stretch px-1">
                <li
                  v-for="item in hovered"
                  :key="item.id"
                  class="flex items-center gap-1.5 whitespace-nowrap"
                  :class="item.id === featured.id ? 'text-sm font-medium' : 'text-white/60'"
                >
                  <span class="size-2 shrink-0 rounded-full" :style="{ background: item.color }" />
                  {{ item.species ?? t(item.identifying ? 'visit.identifying' : 'visit.unknownSpecies') }}
                </li>
              </ul>
            </template>
            <span class="tabular-nums">{{ clock(hover * total) }}</span>
          </div>
        </div>

        <div class="flex items-center gap-1">
          <UButton
            :icon="playing ? 'i-lucide-pause' : 'i-lucide-play'"
            color="neutral"
            variant="ghost"
            size="sm"
            :disabled="unavailable"
            :aria-label="t(playing ? 'player.pause' : 'player.play')"
            @click="toggle"
          />
          <span class="px-1 text-sm text-white/70 tabular-nums">
            <span class="text-white">{{ clock(current) }}</span> / {{ clock(total) }}
          </span>
          <span class="grow" />
          <UButton
            v-if="$slots.default"
            icon="i-lucide-list-tree"
            color="neutral"
            :variant="detailed ? 'soft' : 'ghost'"
            size="sm"
            :aria-label="t('player.details')"
            :aria-expanded="detailed"
            @click="detailed = !detailed"
          />
          <UDropdownMenu :items="rates" :content="{ align: 'end' }" :portal="isFullscreen ? (stage ?? true) : true">
            <UButton
              :label="`${rate}×`"
              color="neutral"
              variant="ghost"
              size="sm"
              class="tabular-nums"
              :aria-label="t('player.speed')"
            />
          </UDropdownMenu>
          <UButton
            :icon="muted ? 'i-lucide-volume-x' : 'i-lucide-volume-2'"
            color="neutral"
            variant="ghost"
            size="sm"
            :aria-label="t(muted ? 'player.unmute' : 'player.mute')"
            @click="video && (video.muted = !video.muted)"
          />
          <UButton
            :icon="isFullscreen ? 'i-lucide-minimize' : 'i-lucide-maximize'"
            color="neutral"
            variant="ghost"
            size="sm"
            :aria-label="t(isFullscreen ? 'player.exitFullscreen' : 'player.fullscreen')"
            @click="fullscreen"
          />
        </div>
      </div>
    </div>

    <!-- The detailed timeline (see `VisitTimeline`), opened from the controls. -->
    <div v-if="$slots.default" v-show="detailed"><slot /></div>
  </div>
</template>

<script setup lang="ts">
import type Hls from 'hls.js';

const props = defineProps<{
  src: string;
  poster?: string;
  /** The bird to frame on the poster, when several may share it. */
  frame?: Box | null;
  /**
   * The length the visit's video should have, in seconds (see `videoLength`), once the visit is over: what the video
   * has beyond it was added at its start by Frigate.
   */
  length?: number;
  /** Plays by itself from this moment, in seconds from the asked start (see `videoPosition`). */
  start?: number;
  /** The visit whose birds are drawn along the bar, each species a thin line in its color. */
  visit?: TimelineVisit;
  /** Where the birds' images are asked for through a shared link (`/api/public/<token>`). */
  base?: string;
}>();
// Followed by the timeline drawn under the video.
const playback = defineModel<Playback>('playback');
/** The detailed timeline, given as the default slot, is open. */
const detailed = defineModel<boolean>('detailed', { default: false });

const t = useTranslate();

const video = useTemplateRef('video');
const stage = useTemplateRef('stage');
const unavailable = ref(false);
const started = ref(false);
const playing = ref(false);
const waiting = ref(false);
const muted = ref(true);
const rate = ref(1);
const duration = ref(0);
const current = ref(0);

const total = computed(() => (duration.value && Number.isFinite(duration.value) ? duration.value : 0));
const progress = computed(() => (total.value ? Math.min(100, (current.value / total.value) * 100) : 0));
const clock = (seconds: number) => {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

// The browser only says where the video is a few times a second: while it plays, every frame asks.
const sync = () => (current.value = video.value?.currentTime ?? 0);
const { pause: stopFollowing, resume: follow } = useRafFn(sync, { immediate: false });
watch(playing, value => (value ? follow() : stopFollowing()));

// Seconds Frigate added before the asked start: the video ends where asked, so its extra length is all at its start.
const lead = computed(() => {
  const total = duration.value;
  if (props.length === undefined || !total || !Number.isFinite(total)) return 0;
  return Math.max(0, total - props.length);
});

watchEffect(() => {
  const total = duration.value;
  playback.value = {
    current: current.value,
    duration: total && Number.isFinite(total) && !unavailable.value ? total : 0,
    lead: lead.value,
  };
});

// The visit's birds along the bar.
const EMPTY: TimelineVisit = {
  startedAt: '',
  endedAt: null,
  identifying: false,
  species: [],
  detections: [],
  recordings: [],
};
const { rows } = useVisitTracks(
  () => props.visit ?? EMPTY,
  () => playback.value,
);
const tracks = computed(() => (props.visit && total.value ? rows.value : []));
// The species on screen at the moment played, with how many of their birds.
const present = computed(() =>
  tracks.value.flatMap(row => {
    const count = row.passages.filter(passage => passage.playing).length;
    return count ? [{ ...row, count }] : [];
  }),
);
// The birds there at the moment pointed on the bar.
const hovered = computed(() => {
  const at = (hover.value ?? -1) * 100;
  return tracks.value
    .flatMap(row => row.passages.map(passage => ({ ...passage, color: row.color, row: row.key })))
    .filter(passage => at >= passage.left && at <= passage.left + passage.width);
});
// Among them, the one shown large: the bird of the line nearest to the pointer, else the first one there.
const featured = computed(() => hovered.value.find(passage => passage.row === hoverTrack.value) ?? hovered.value[0]);

// The controls stay while the video is stopped, pointed at or being moved, and a moment after the pointer last moved.
const idle = ref(true);
let idling: ReturnType<typeof setTimeout> | undefined;
const wake = () => {
  idle.value = false;
  clearTimeout(idling);
  idling = setTimeout(() => (idle.value = true), 2500);
};
const shown = computed(() => !playing.value || !idle.value || bar.scrubbing.value || hover.value !== null);
onBeforeUnmount(() => clearTimeout(idling));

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

const toggle = () => {
  if (!video.value || unavailable.value) return;
  if (video.value.paused) video.value.play().catch(() => {});
  else video.value.pause();
};

/** Moves the video to a moment of its own, in seconds, without starting or stopping it. */
const moveTo = (seconds: number) => {
  if (!video.value) return;
  video.value.currentTime = Math.min(Math.max(seconds, 0), total.value || Infinity);
  sync();
};

/** Moves the video to this moment, in seconds from the asked start (see `videoPosition`), as it is: playing or not. */
const scrub = (seconds: number) => moveTo(seconds + lead.value);

/** Plays the video from this moment, in seconds from the asked start. */
const seek = (seconds: number) => {
  scrub(seconds);
  video.value?.play().catch(() => {});
};

const ratioOf = (event: PointerEvent) => {
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
  return bounds.width ? Math.min(Math.max((event.clientX - bounds.left) / bounds.width, 0), 1) : null;
};
const hover = ref<number | null>(null);
/** The species line nearest to the pointer: too thin to be aimed at exactly. */
const hoverTrack = ref<string>();
const point = (event: PointerEvent) => {
  hover.value = ratioOf(event);
  let nearest = Infinity;
  for (const line of (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[data-track]')) {
    const bounds = line.getBoundingClientRect();
    const distance = Math.abs(event.clientY - (bounds.top + bounds.height / 2));
    if (distance < nearest) [nearest, hoverTrack.value] = [distance, line.dataset.track];
  }
};
const bar = useScrub(ratio => moveTo(ratio * total.value));

const rates = computed(() =>
  [0.25, 0.5, 1, 2].map(value => ({
    label: `${value}×`,
    type: 'checkbox' as const,
    checked: rate.value === value,
    onSelect: () => video.value && (video.value.playbackRate = value),
  })),
);

// The video with its controls goes full screen; on an iPhone only the video itself can, with the system's controls.
const { isFullscreen, isSupported, toggle: toggleFullscreen } = useFullscreen(stage);
const fullscreen = () => {
  if (isSupported.value) return toggleFullscreen();
  (video.value as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null)?.webkitEnterFullscreen?.();
};

// One frame at a time, to look at a bird: detection streams and recordings rarely go beyond 30 images a second.
const FRAME = 1 / 30;
const onKey = (event: KeyboardEvent) => {
  if (event.metaKey || event.ctrlKey || event.altKey || (event.target as HTMLElement).closest('button, [role=menu]'))
    return;
  const actions: Record<string, () => void> = {
    ' ': toggle,
    k: toggle,
    ArrowLeft: () => moveTo(current.value - 5),
    ArrowRight: () => moveTo(current.value + 5),
    ',': () => moveTo(current.value - FRAME),
    '.': () => moveTo(current.value + FRAME),
    m: () => video.value && (video.value.muted = !video.value.muted),
    f: fullscreen,
  };
  const action = actions[event.key];
  if (!action) return;
  event.preventDefault();
  event.stopPropagation();
  action();
};

defineExpose({ seek, scrub });
</script>
