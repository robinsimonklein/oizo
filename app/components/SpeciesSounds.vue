<template>
  <section class="space-y-2">
    <div>
      <h3 class="text-highlighted text-sm font-medium">{{ t('species.sounds.title') }}</h3>
      <!-- Not to be taken for what a microphone heard here. -->
      <p class="text-muted text-xs">{{ t('species.sounds.reference') }}</p>
    </div>
    <ul class="space-y-2">
      <li
        v-for="(sound, index) in sounds"
        :key="sound.audio"
        class="bg-elevated/40 border-default overflow-hidden rounded-lg border"
      >
        <!-- Once listened to: it goes by under a mark that stays in the middle; dragged, it goes to another moment. -->
        <div
          v-if="opened === index && (state === 'playing' || state === 'paused')"
          role="slider"
          tabindex="0"
          class="relative h-28 cursor-grab touch-pan-y overflow-hidden active:cursor-grabbing"
          :aria-label="t('species.sounds.spectrogram')"
          :aria-valuemin="0"
          :aria-valuemax="Math.round(length)"
          :aria-valuenow="Math.round(current)"
          @keydown.left.prevent="seek(current - 2)"
          @keydown.right.prevent="seek(current + 2)"
          @pointerdown="grab"
          @pointermove="drag"
          @pointerup="grabbed = null"
          @pointercancel="grabbed = null"
        >
          <SpectrogramCanvas
            :src="sound.spectrogram"
            :max-frequency="sound.maxFrequency"
            class="text-primary absolute inset-y-0 left-1/2 h-full max-w-none will-change-transform"
            :style="{ width: `${length * SPEED}px`, transform: `translateX(${-current * SPEED}px)` }"
          />
          <span class="bg-inverted pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2" />
          <span class="bg-accented absolute inset-x-0 bottom-0 h-1">
            <span class="bg-primary block h-full" :style="{ width: `${(current / length) * 100}%` }" />
          </span>
        </div>
        <div class="flex items-center gap-3 p-2.5">
          <UButton
            :icon="isPlaying(index) ? 'i-ph-pause-fill' : 'i-ph-play-fill'"
            :loading="opened === index && state === 'loading'"
            :aria-label="
              t(isPlaying(index) ? 'species.sounds.pause' : 'species.sounds.play', { sound: labels[index]! })
            "
            color="neutral"
            variant="soft"
            size="lg"
            class="shrink-0 rounded-full"
            @click="toggle(index)"
          />
          <div class="min-w-0 flex-1">
            <p class="text-highlighted text-sm font-medium">{{ labels[index] }}</p>
            <p v-if="opened === index && state === 'failed'" class="text-muted text-xs" role="status">
              {{ t('species.sounds.unavailable') }}
            </p>
            <p v-else-if="opened === index" class="text-muted text-xs">
              <a :href="sound.source" target="_blank" rel="noopener" class="underline-offset-2 hover:underline">{{
                sound.author ?? t('species.sounds.source')
              }}</a>
              <template v-if="sound.license">
                ·
                <a
                  :href="sound.licenseUrl ?? sound.source"
                  target="_blank"
                  rel="noopener"
                  class="underline-offset-2 hover:underline"
                  >{{ sound.license }}</a
                >
              </template>
            </p>
          </div>
          <span class="text-muted shrink-0 text-xs tabular-nums">
            <template v-if="opened === index && state !== 'failed'">{{ clock(current) }} / </template
            >{{ clock(sound.duration) }}
          </span>
        </div>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
import { useRafFn } from '@vueuse/core';

// What the species sounds like: a few reference recordings (song, call…), each with its author and license, one played
// at a time, its spectrogram going by meanwhile. Nothing is downloaded before a press.
const props = defineProps<{
  sounds: SpeciesSound[];
  /** The species, named by the system's player, with the image of its best bird here. */
  species: string;
  coverId?: string | null;
}>();

const t = useTranslate();
// Numbered when several hold the same thing.
const labels = computed(() =>
  props.sounds.map((sound, index) => {
    const name = t(`species.sounds.kinds.${sound.kind ?? 'other'}`);
    const same = props.sounds.filter(other => other.kind === sound.kind).length;
    if (same < 2) return name;
    return `${name} ${props.sounds.slice(0, index + 1).filter(other => other.kind === sound.kind).length}`;
  }),
);
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

// How fast the spectrogram goes by, in pixels a second: about four seconds of it show on a phone.
const SPEED = 90;

const opened = ref<number | null>(null);
const state = ref<'loading' | 'playing' | 'paused' | 'failed'>('paused');
const current = ref(0);
const length = ref(1);
const isPlaying = (index: number) => opened.value === index && state.value === 'playing';

const audio = shallowRef<HTMLAudioElement>();
const { forget } = useNowPlaying(audio, () => ({
  title: props.species,
  subtitle: opened.value === null ? undefined : labels.value[opened.value],
  image: props.coverId ? `/api/detections/${props.coverId}/crop.jpg` : undefined,
}));
// Asked at each frame. Some browsers only move the time they give a few times a second: the frames between go on from
// the last one, for the spectrogram to go by smoothly.
let given = { time: 0, at: 0 };
const follow = useRafFn(
  ({ timestamp }) => {
    if (!audio.value) return;
    const time = audio.value.currentTime;
    if (time !== given.time) given = { time, at: timestamp };
    const ahead = Math.min((timestamp - given.at) / 1000, 0.3);
    current.value = Math.min(given.time + ahead, length.value);
  },
  { immediate: false },
);
const stop = () => {
  follow.pause();
  audio.value?.pause();
  audio.value?.removeAttribute('src');
  audio.value = undefined;
  grabbed.value = null;
  opened.value = null;
  state.value = 'paused';
};

const load = (index: number) => {
  stop();
  const sound = props.sounds[index]!;
  const element = new Audio(sound.audio);
  audio.value = element;
  opened.value = index;
  state.value = 'loading';
  current.value = 0;
  length.value = sound.duration;
  // Events of a recording left for another one are ignored.
  const on = (event: string, handler: () => void) =>
    element.addEventListener(event, () => audio.value === element && handler());
  on('loadedmetadata', () => Number.isFinite(element.duration) && (length.value = element.duration));
  on('playing', () => {
    state.value = 'playing';
    given = { time: element.currentTime, at: performance.now() };
    follow.resume();
  });
  on('pause', () => {
    state.value = 'paused';
    follow.pause();
  });
  on('ended', () => (current.value = 0));
  on('error', () => {
    state.value = 'failed';
    follow.pause();
  });
};
// Refused by the browser, it waits for another press; a recording that cannot be had says so by its `error`.
const play = () =>
  audio.value?.play().catch(() => {
    if (state.value === 'loading') state.value = audio.value?.error ? 'failed' : 'paused';
  });
const toggle = (index: number) => {
  if (isPlaying(index)) return audio.value?.pause();
  if (opened.value !== index || state.value === 'failed') load(index);
  void play();
};

const seek = (seconds: number) => {
  if (!audio.value) return;
  // Not to the very end, which would stop it.
  current.value = Math.min(Math.max(seconds, 0), length.value - 0.05);
  audio.value.currentTime = current.value;
};

// Dragged as a strip of paper: to the left, later.
const grabbed = ref<{ x: number; time: number } | null>(null);
const grab = (event: PointerEvent) => {
  if (event.button !== 0) return;
  (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  grabbed.value = { x: event.clientX, time: current.value };
};
const drag = (event: PointerEvent) => {
  if (grabbed.value) seek(grabbed.value.time - (event.clientX - grabbed.value.x) / SPEED);
};

// Another species: its recordings are others.
watch(
  () => props.sounds.map(sound => sound.audio).join(),
  () => (stop(), forget()),
);
onBeforeUnmount(stop);
</script>
