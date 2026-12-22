<template>
  <!--
    The visit's sound, under its video: its spectrogram, laid out along the same time as the player's bar, the songs
    standing out of the feeder's noise. Nothing for a visit without sound (an old one, a camera without a microphone).
  -->
  <section v-if="spectrogram" class="border-default bg-elevated/40 rounded-lg border px-3 pt-1.5 pb-2.5">
    <header class="flex items-center gap-2 text-sm">
      <UIcon name="i-ph-waveform" class="text-muted size-4" />
      <h3 class="text-highlighted font-medium">{{ t('sound.title') }}</h3>
      <span v-if="!open && heard.length" class="text-muted truncate text-xs">
        {{ t('sound.heardList', { species: heard.map(item => item.name).join(', ') }) }}
      </span>
      <UButton
        class="ms-auto"
        :label="t(open ? 'sound.hide' : 'sound.show')"
        :trailing-icon="open ? 'i-ph-caret-up' : 'i-ph-caret-down'"
        color="neutral"
        variant="ghost"
        size="xs"
        :aria-expanded="open"
        @click="open = !open"
      />
    </header>
    <!-- A press or a drag moves the video there, as on the player's bar. -->
    <div
      v-if="open"
      role="slider"
      class="bg-default relative mt-1 h-21 cursor-pointer touch-none overflow-hidden rounded-md sm:h-26"
      :aria-label="t('sound.spectrogram')"
      :aria-valuemin="0"
      :aria-valuemax="Math.round(duration)"
      :aria-valuenow="Math.round(current)"
      v-on="strip.handlers"
    >
      <canvas
        ref="canvas"
        class="text-primary absolute inset-y-0 size-full"
        :style="{
          left: `${(spectrogram.offset / duration) * 100}%`,
          width: `${(spectrogram.length / duration) * 100}%`,
        }"
      />
      <span
        class="bg-primary pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2"
        :style="{ left: `${Math.min(100, (current / duration) * 100)}%` }"
      />
    </div>
    <!-- The species heard, each on its line, under the same time as the spectrogram: a press goes to the moment. -->
    <ul v-if="open && heard.length" class="mt-2 space-y-1.5" :aria-label="t('sound.heard')">
      <li v-for="item in heard" :key="item.speciesId" class="text-xs">
        <span class="text-highlighted" :title="item.scientificName">{{ item.name }}</span>
        <span class="bg-default relative mt-0.5 block h-1.5 rounded-full">
          <button
            v-for="moment in item.moments"
            :key="moment.start"
            type="button"
            class="bg-primary/70 hover:bg-primary absolute inset-y-0 min-w-1.5 rounded-full"
            :style="{
              left: `${(moment.start / duration) * 100}%`,
              width: `${((Math.min(moment.end, duration) - moment.start) / duration) * 100}%`,
            }"
            :aria-label="t('sound.goTo', { species: item.name, time: clock(moment.start) })"
            @click="emit('scrub', moment.start - (props.playback?.lead ?? 0))"
          />
        </span>
      </li>
    </ul>
  </section>
</template>

<script setup lang="ts">
const props = defineProps<{
  /** `/api/visits/<id>`, or `/api/public/<token>/visits/<id>` through a shared link. */
  base: string;
  /** Asked again when the visit ends, or its video changes (merged, split). */
  version?: string | null;
  playback?: Playback;
}>();
// Moves the video to this moment, in seconds from the asked start (see `videoPosition`).
const emit = defineEmits<{ scrub: [seconds: number] }>();

// What is drawn: from 500 Hz, under which only the feeder's knocks and the wind are found, to 11 kHz.
const LOW = 500;
const HIGH = 11_000;

const t = useTranslate();
const { data } = useFetch<VisitSound>(() => `${props.base}/sound`, {
  server: false,
  lazy: true,
  watch: [() => props.version],
});
const spectrogram = computed(() => data.value?.spectrogram ?? null);
const heard = computed(() => data.value?.heard ?? []);
// Open when a bird was heard, folded otherwise; open as long as the sound model has not listened (or is not
// installed), since nothing then says there was nothing to hear. Unfolded or folded by hand, until the next visit.
const toggled = ref<boolean>();
watch(
  () => props.base,
  () => (toggled.value = undefined),
);
const open = computed({
  get: () => toggled.value ?? (data.value?.listened ? heard.value.length > 0 : true),
  set: value => (toggled.value = value),
});
// A moment of the video, as the player writes it (0:07).
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2, '0')}`;

// Along the video as the player knows it once loaded, along the length found when drawing it before.
const duration = computed(() => props.playback?.duration || spectrogram.value?.duration || 1);
const current = computed(() => props.playback?.current ?? 0);
const strip = useScrub(ratio => emit('scrub', ratio * duration.value - (props.playback?.lead ?? 0)));

// The image holds intensities: they are drawn in the interface's color, more opaque where louder.
const canvas = useTemplateRef('canvas');
const colorMode = useColorMode();
const image = shallowRef<HTMLImageElement>();
watch(
  () => spectrogram.value?.src,
  src => {
    image.value = undefined;
    if (!src) return;
    const element = new Image();
    element.onload = () => (image.value = element);
    element.src = src;
  },
  { immediate: true },
);

const draw = () => {
  const element = canvas.value;
  const source = image.value;
  const { maxFrequency } = spectrogram.value ?? {};
  if (!element || !source || !maxFrequency) return;

  // The rows of the frequencies drawn, the highest at the top of the image.
  const top = Math.round((1 - HIGH / maxFrequency) * source.height);
  const bottom = Math.round((1 - LOW / maxFrequency) * source.height);
  const width = source.width;
  const height = Math.max(1, bottom - top);
  element.width = width;
  element.height = height;
  const context = element.getContext('2d', { willReadFrequently: true });
  if (!context) return;
  context.drawImage(source, 0, top, width, height, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height);

  // The color the canvas is given by its class, as the browser resolves it.
  context.fillStyle = getComputedStyle(element).color;
  context.fillRect(0, 0, 1, 1);
  const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;

  const { data: values } = pixels;
  for (let index = 0; index < values.length; index += 4) {
    // Raised a little: the faint calls stay visible.
    const level = values[index]! / 255;
    values[index] = red!;
    values[index + 1] = green!;
    values[index + 2] = blue!;
    values[index + 3] = Math.round(level ** 0.7 * 255);
  }
  context.putImageData(pixels, 0, 0);
};
watch([image, canvas, () => colorMode.value], () => nextTick(draw));
</script>
