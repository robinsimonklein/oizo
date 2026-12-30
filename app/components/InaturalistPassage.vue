<template>
  <div data-vaul-no-drag>
    <!-- The whole sound of the visit. Its margins leave the handles room at both ends. -->
    <div class="mx-2.5">
      <div
        ref="strip"
        class="bg-elevated relative h-22 cursor-grab touch-none rounded-md select-none active:cursor-grabbing"
        data-passage
        @pointerdown="grab"
        @pointermove="drag"
        @pointerup="held = undefined"
        @pointercancel="held = undefined"
      >
        <!-- A plain band until the spectrogram is drawn, or without one: the passage is chosen all the same. -->
        <SpectrogramCanvas
          v-if="spectrogram"
          :src="spectrogram.src"
          :max-frequency="spectrogram.maxFrequency"
          class="text-primary pointer-events-none absolute inset-y-0 h-full"
          :style="{ left: percent(spectrogram.offset), width: percent(spectrogram.length) }"
        />
        <span
          class="bg-default/60 pointer-events-none absolute inset-y-0 start-0 rounded-s-md"
          :style="{ width: percent(passage.start) }"
        />
        <span
          class="bg-default/60 pointer-events-none absolute inset-y-0 end-0 rounded-e-md"
          :style="{ width: percent(duration - passage.end) }"
        />
        <span
          class="border-primary pointer-events-none absolute inset-y-0 border-y-2"
          :style="{ left: percent(passage.start), width: percent(passage.end - passage.start) }"
        />
        <span
          v-if="playing"
          class="bg-inverted pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2"
          :style="{ left: percent(current) }"
        />
        <!-- Outside the passage, so as not to hide it; pressed over more than what is seen, on their own side. -->
        <span
          v-for="edge in EDGES"
          :key="edge"
          role="slider"
          tabindex="0"
          class="bg-primary outline-primary/25 absolute inset-y-0 flex w-3 cursor-ew-resize items-center justify-center before:absolute before:inset-y-0 before:w-11 focus-visible:outline-3"
          :class="edge === 'start' ? '-translate-x-full rounded-l-md before:right-0' : 'rounded-r-md before:left-0'"
          :style="{ left: percent(passage[edge]) }"
          :aria-label="t(`inaturalist.sound.${edge}`)"
          :aria-valuemin="0"
          :aria-valuemax="duration"
          :aria-valuenow="passage[edge]"
          :data-edge="edge"
          @keydown="nudge($event, edge)"
        >
          <span class="bg-default h-5 w-0.5 rounded-full" />
        </span>
      </div>
    </div>
    <UButton
      :label="t(playing ? 'player.pause' : 'inaturalist.sound.listen')"
      :icon="playing ? 'i-ph-pause' : 'i-ph-play'"
      color="neutral"
      variant="soft"
      class="mt-2.5 max-md:min-h-11"
      data-listen
      @click="toggle"
    />
    <audio
      ref="audio"
      :src="src"
      preload="metadata"
      @playing="playing = true"
      @pause="playing = false"
      @timeupdate="follow"
    />
  </div>
</template>

<script setup lang="ts">
import { useRafFn } from '@vueuse/core';

// The passage of a visit's sound to send: two handles on its spectrogram, and a way to listen to what is between them.
const { src, visitId, duration } = defineProps<{
  /** The whole sound of the visit. */
  src: string;
  visitId: number;
  /** Its length, in seconds. */
  duration: number;
}>();
const passage = defineModel<BirdPassage>({ required: true });
const t = useTranslate();
const EDGES = ['start', 'end'] as const;

// Drawn the first time it is asked for, which takes a moment for a long visit.
const { data } = useFetch<VisitSound>(() => `/api/visits/${visitId}/sound`, { server: false, lazy: true });
const spectrogram = computed(() => data.value?.spectrogram);
const percent = (seconds: number) => `${(seconds / duration) * 100}%`;

// The handle pressed, or the passage itself when pressed inside. A press beside it brings its nearest end there.
const strip = useTemplateRef('strip');
const held = ref<{ part: 'start' | 'end' | 'whole'; from: number; value: number }>();
const timeAt = (event: PointerEvent) => {
  const { left, width } = strip.value!.getBoundingClientRect();
  return width ? ((event.clientX - left) / width) * duration : 0;
};
const move = (part: 'start' | 'end' | 'whole', to: number) => {
  audio.value?.pause();
  passage.value = movePassage(passage.value, part, to, duration);
};
const grab = (event: PointerEvent) => {
  if (event.button !== 0) return;
  strip.value!.setPointerCapture?.(event.pointerId);
  const at = timeAt(event);
  const { start, end } = passage.value;
  const edge = (event.target as HTMLElement).closest<HTMLElement>('[data-edge]')?.dataset.edge as
    'start' | 'end' | undefined;
  const beside = at < start ? 'start' : at > end ? 'end' : undefined;
  if (!edge && beside) move(beside, at);
  const part = edge ?? beside ?? 'whole';
  held.value = { part, from: at, value: part === 'end' ? passage.value.end : passage.value.start };
};
const drag = (event: PointerEvent) => {
  if (!held.value) return;
  const { part, from, value } = held.value;
  const by = timeAt(event) - from;
  // A press that does not move changes nothing.
  if (by) move(part, value + by);
};
const nudge = (event: KeyboardEvent, edge: 'start' | 'end') => {
  const step = { ArrowLeft: -0.2, ArrowDown: -0.2, ArrowRight: 0.2, ArrowUp: 0.2 }[event.key];
  if (!step) return;
  event.preventDefault();
  move(edge, passage.value[edge] + step);
};

const audio = useTemplateRef('audio');
const playing = ref(false);
const current = ref(0);
const follow = () => {
  if (!audio.value || !playing.value) return;
  current.value = audio.value.currentTime;
  if (current.value >= passage.value.end) audio.value.pause();
};
// `timeupdate` comes four times a second: too few for the line, and to stop on time.
const frames = useRafFn(follow, { immediate: false });
watch(playing, value => (value ? frames.resume() : frames.pause()));
const toggle = () => {
  const element = audio.value!;
  if (playing.value) return element.pause();
  const seek = () => (element.currentTime = passage.value.start);
  if (element.readyState) seek();
  else element.addEventListener('loadedmetadata', seek, { once: true });
  current.value = passage.value.start;
  void element.play().catch(() => {});
};
</script>
