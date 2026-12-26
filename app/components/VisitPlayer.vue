<template>
  <div class="overflow-hidden rounded-lg" :class="{ 'border-default border': $slots.review }">
    <!--
      The video with its controls laid over it: this part goes full screen. In a low window it is no taller than what
      leaves room for the line under it.
    -->
    <div
      ref="stage"
      tabindex="0"
      class="@container relative bg-black outline-none"
      :class="isFullscreen ? 'h-full' : 'aspect-video max-h-[max(14rem,calc(100dvh-16rem))] w-full'"
      @keydown="onKey"
      @pointermove="$event.pointerType !== 'touch' && wake()"
      @pointerleave="$event.pointerType !== 'touch' && (idle = true)"
    >
      <video
        ref="video"
        :poster="poster"
        playsinline
        muted
        preload="metadata"
        class="size-full cursor-pointer object-contain"
        @pointerdown="touched = $event.pointerType === 'touch'"
        @click="tap"
        @play="
          started = true;
          playing = true;
        "
        @pause="playing = false"
        @waiting="waiting = true"
        @playing="waiting = false"
        @canplay="waiting = false"
        @durationchange="
          duration = video?.duration ?? 0;
          load();
        "
        @loadedmetadata="start !== undefined && seek(start)"
        @timeupdate="
          sync();
          load();
        "
        @seeked="sync"
        @progress="load"
        @volumechange="muted = video?.muted ?? true"
        @ratechange="rate = video?.playbackRate ?? 1"
      />
      <!-- On the poster only: the video moves on. -->
      <BirdFrame v-if="frame && poster && !started" :box="frame" />
      <button
        v-if="!started && !unavailable"
        type="button"
        class="absolute top-1/2 left-1/2 flex size-14 -translate-1/2 cursor-pointer items-center justify-center rounded-full bg-black/60 text-white backdrop-blur-sm hover:bg-black/75 @max-xs:size-10"
        :aria-label="t('player.play')"
        @click="toggle"
      >
        <UIcon name="i-ph-play" class="ms-0.5 size-6" />
      </button>
      <UIcon
        v-else-if="waiting && playing"
        name="i-ph-circle-notch"
        class="pointer-events-none absolute top-1/2 left-1/2 size-8 -translate-1/2 animate-spin text-white"
      />
      <UBadge
        v-if="unavailable"
        :label="t('visit.videoUnavailable')"
        color="neutral"
        variant="solid"
        class="absolute inset-s-2 top-2"
      />

      <!--
        Who is on screen right now. Not in a small player (floating in a corner of its page), whose image is too small
        to be covered further: the same goes for the lines of the species and what is less often needed among the
        controls.
      -->
      <ul
        v-if="started && present.length"
        class="pointer-events-none absolute inset-s-2 top-2 flex flex-wrap gap-1.5 @max-xs:hidden"
      >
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
        class="dark absolute inset-x-0 bottom-0 bg-linear-to-t from-black/80 to-transparent px-3 pt-10 pb-1.5 text-white transition-opacity duration-200 @max-xs:px-1.5 @max-xs:pt-6 @max-xs:pb-0.5"
        :class="shown ? '' : 'pointer-events-none opacity-0'"
        @pointerdown="wake"
      >
        <!--
          Where the video is and, under it, a thin line per species with its birds in its color. A press or a drag
          moves the video; hovering says who is there at that moment.
        -->
        <div
          ref="slider"
          role="slider"
          class="group/bar relative cursor-pointer touch-none py-1.5"
          :aria-label="t('player.position')"
          :aria-valuemin="0"
          :aria-valuemax="Math.round(total)"
          :aria-valuenow="Math.round(current)"
          :aria-valuetext="clock(current)"
          v-on="bar.handlers"
          @pointermove="hover = ratioOf($event)"
          @pointerleave="hover = null"
        >
          <!--
            One box for the whole video, holding a line per species: it fills as the video goes, over what is already
            loaded. Without birds to draw it is a plain bar.
          -->
          <div
            class="relative flex flex-col gap-0.5 overflow-hidden rounded-md bg-black/45 py-1 ring-1 ring-white/15"
            :class="tracks.length ? '@max-xs:h-1.5 @max-xs:py-0!' : 'h-1.5 py-0!'"
          >
            <span
              v-for="(part, index) in loaded"
              :key="index"
              class="absolute inset-y-0 bg-white/8"
              :style="{ left: `${part.left}%`, width: `${part.width}%` }"
            />
            <span class="absolute inset-y-0 left-0 bg-white/25" :style="{ width: `${progress}%` }" />
            <div
              v-for="row in tracks"
              :key="row.key"
              class="relative h-1 transition-opacity group-hover/bar:h-1.5 @max-xs:hidden"
              :class="highlight && row.key !== highlight ? 'opacity-35' : ''"
            >
              <span
                v-for="passage in row.passages"
                :key="passage.id"
                class="absolute inset-y-0 min-w-1 rounded-full"
                :style="{
                  left: `${passage.left}%`,
                  width: `${passage.width}%`,
                  background: row.group?.toReview ? hatched(row.color) : row.color,
                }"
              />
            </div>
          </div>
          <span
            class="pointer-events-none absolute inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-white"
            :style="{ left: `${progress}%` }"
          />

          <!-- Kept inside the bar's width, whatever its own. -->
          <div
            v-if="hover !== null && total"
            ref="bubble"
            class="pointer-events-none absolute bottom-full mb-1 flex -translate-x-1/2 flex-col items-center gap-1.5 rounded-lg bg-black/80 p-1.5 text-xs backdrop-blur-sm @max-lg:gap-1"
            :style="{ left: `${bubbleLeft}px` }"
          >
            <!--
              One line per bird: its image, then its name in full. In a small player (a phone) the names alone, so
              that they fit over the image.
            -->
            <ul v-if="hovered.length" class="space-y-1 self-stretch @max-lg:space-y-0.5">
              <li v-for="item in hovered" :key="item.id" class="flex items-center gap-2 pe-1.5 @max-lg:ps-1">
                <VisitThumbnail
                  :base="base"
                  :detection-id="item.hasSnapshot ? item.id : null"
                  class="size-10! @max-lg:hidden"
                />
                <span class="flex items-center gap-1.5 text-sm font-medium whitespace-nowrap @max-lg:text-xs">
                  <span class="size-2 shrink-0 rounded-full" :style="{ background: item.color }" />
                  {{ item.species ?? t(item.identifying ? 'visit.identifying' : 'visit.unknownSpecies') }}
                </span>
              </li>
            </ul>
            <span class="tabular-nums">{{ clock(hover * total) }}</span>
          </div>
        </div>

        <div class="touch-targets flex items-center gap-1 max-md:gap-3 max-md:[&_button]:after:top-0">
          <UButton
            :icon="playing ? 'i-ph-pause' : 'i-ph-play'"
            color="neutral"
            variant="ghost"
            size="sm"
            :disabled="unavailable"
            :aria-label="t(playing ? 'player.pause' : 'player.play')"
            @click="toggle"
          />
          <span class="px-1 text-sm whitespace-nowrap text-white/70 tabular-nums @max-xs:text-xs">
            <span class="text-white">{{ clock(current) }}</span> / {{ clock(total) }}
          </span>
          <span class="grow" />
          <UDropdownMenu :items="rates" :content="{ align: 'end' }" :portal="isFullscreen ? (stage ?? true) : true">
            <UButton
              class="tabular-nums @max-xs:hidden"
              :label="`${rate}×`"
              color="neutral"
              variant="ghost"
              size="sm"
              :aria-label="t('player.speed')"
            />
          </UDropdownMenu>
          <UButton
            :icon="muted ? 'i-ph-speaker-x' : 'i-ph-speaker-high'"
            color="neutral"
            variant="ghost"
            size="sm"
            class="@max-xs:hidden"
            :aria-label="t(muted ? 'player.unmute' : 'player.mute')"
            @click="video && (video.muted = !video.muted)"
          />
          <UButton
            :icon="isFullscreen ? 'i-ph-corners-in' : 'i-ph-corners-out'"
            color="neutral"
            variant="ghost"
            size="sm"
            :aria-label="t(isFullscreen ? 'player.exitFullscreen' : 'player.fullscreen')"
            @click="fullscreen"
          />
        </div>
      </div>
    </div>

    <!-- Right under the image, so that both are seen together: what is asked about the visit (see `VisitReview`). -->
    <div v-if="$slots.review" class="border-default border-t"><slot name="review" /></div>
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
  /** The species being asked about (its id as text, `unknown` for the unnamed birds): the other lines step back. */
  highlight?: string;
}>();
// Followed by the timeline drawn under the video.
const playback = defineModel<Playback>('playback');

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
// The parts of the video already loaded, as shares of its length.
const loaded = ref<{ left: number; width: number }[]>([]);
const load = () => {
  const { buffered } = video.value ?? {};
  if (!buffered || !total.value) return;
  loaded.value = Array.from({ length: buffered.length }, (_, index) => {
    const left = (buffered.start(index) / total.value) * 100;
    return { left, width: Math.min(100, (buffered.end(index) / total.value) * 100) - left };
  });
};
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

// A species still to review is drawn hatched, as in the timeline under the video; finer here, the lines being thin.
const hatched = (color: string) =>
  `repeating-linear-gradient(135deg, ${color} 0 3px, color-mix(in oklab, ${color} 30%, transparent) 3px 6px)`;

// The visit's birds along the bar.
const EMPTY: TimelineVisit = {
  startedAt: '',
  endedAt: null,
  identifying: false,
  species: [],
  detections: [],
  recordings: [],
  preRoll: 0,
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
// The birds there at the moment pointed on the bar, three at most.
const hovered = computed(() => {
  const at = (hover.value ?? -1) * 100;
  return tracks.value
    .flatMap(row => row.passages.map(passage => ({ ...passage, color: row.color })))
    .filter(passage => at >= passage.left && at <= passage.left + passage.width)
    .slice(0, 3);
});

// The controls stay while the video is stopped, pointed at or being moved, and a moment after the pointer last moved.
const idle = ref(true);
let idling: ReturnType<typeof setTimeout> | undefined;
const wake = () => {
  idle.value = false;
  clearTimeout(idling);
  idling = setTimeout(() => (idle.value = true), 2500);
};
// With a finger there is no pointing without pressing: on a video that plays, a tap on the image shows the controls
// (and the birds along the bar) or puts them away, and the button is what stops it.
const touched = ref(false);
const tap = () => {
  if (!touched.value || !playing.value) return toggle();
  if (idle.value) return wake();
  clearTimeout(idling);
  idle.value = true;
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
// Its page kept aside while another is shown (`keepalive`): the video stops, and is found where it was left.
onDeactivated(() => video.value?.pause());

/**
 * Plays, with its sound the first time: started by a press, the browser lets the sound start with it. If the browser
 * refuses all the same (a video that plays by itself, from `start`), it plays muted, and the speaker button turns the
 * sound on. Once started, the video keeps the sound as it was left.
 */
const play = () => {
  const element = video.value;
  if (!element) return;
  if (!started.value) element.muted = false;
  element.play().catch((error: unknown) => {
    if (!(error instanceof DOMException) || error.name !== 'NotAllowedError' || element.muted) return;
    element.muted = true;
    element.play().catch(() => {});
  });
};

const toggle = () => {
  if (!video.value || unavailable.value) return;
  if (video.value.paused) play();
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
  play();
};

const ratioOf = (event: PointerEvent) => {
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect();
  return bounds.width ? Math.min(Math.max((event.clientX - bounds.left) / bounds.width, 0), 1) : null;
};
const hover = ref<number | null>(null);
const bar = useScrub(ratio => moveTo(ratio * total.value));
// Where the bubble naming the birds is centered: over the pointer, without going past the bar's ends.
const { width: sliderWidth } = useElementSize(useTemplateRef('slider'));
const { width: bubbleWidth } = useElementSize(useTemplateRef('bubble'), undefined, { box: 'border-box' });
const bubbleLeft = computed(() => {
  const half = bubbleWidth.value / 2;
  const at = (hover.value ?? 0) * sliderWidth.value;
  return Math.max(Math.min(at, sliderWidth.value - half), half);
});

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
  enterNativeFullscreen();
};
// Closing the native player must leave the page responding to touches (see `useNativeFullscreen`).
const { enter: enterNativeFullscreen } = useNativeFullscreen(video);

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
