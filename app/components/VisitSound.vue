<template>
  <!--
    The visit's sound, under its video: its spectrogram, laid out along the same time as the player's bar, the songs
    standing out of the feeder's noise. Nothing for a visit without sound (an old one, a camera without a microphone).
  -->
  <section
    v-if="spectrogram"
    class="border-default bg-elevated/40 rounded-lg border px-3 pt-1.5"
    :class="open ? 'pb-2.5' : 'pb-1.5'"
  >
    <header class="flex items-center gap-2 text-sm">
      <UIcon name="i-ph-waveform" class="text-muted size-4" />
      <h3 class="text-highlighted font-medium">{{ t('sound.title') }}</h3>
      <span v-if="!open && heard.length" class="text-muted truncate text-xs">
        {{ t('sound.heardList', { species: heard.map(item => item.name).join(', ') }) }}
      </span>
      <!-- Pulled into the padding of its own edge, so that its caret lines up with the spectrogram's edge. -->
      <UButton
        class="ms-auto -me-2 shrink-0"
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
      <SpectrogramCanvas
        :src="spectrogram.src"
        :max-frequency="spectrogram.maxFrequency"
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
    <!-- The trial: what the sound would change to the species suggested, before it is used to identify. -->
    <div v-if="open && trial" class="text-muted mt-2 flex gap-1.5 text-xs">
      <UIcon name="i-ph-flask" class="mt-0.5 size-3.5 shrink-0" />
      <div class="space-y-0.5">
        <p
          v-for="change in trial.changes"
          :key="`${change.from.speciesId}:${change.to.speciesId}`"
          class="text-default"
        >
          {{ t('sound.trial.change', { to: change.to.name, from: change.from.name, count: change.birds }) }}
        </p>
        <p v-if="!trial.changes.length">{{ t('sound.trial.same') }}</p>
        <p>
          {{
            trial.heard
              ? t('sound.trial.weight', {
                  weight: decimal(trial.weight),
                  count: trial.heard,
                  before: trial.before,
                  after: trial.after,
                })
              : t('sound.trial.untaught', { weight: decimal(trial.weight) })
          }}
        </p>
      </div>
    </div>
  </section>
  <USkeleton v-else-if="expected && !loaded" class="h-9.5 rounded-lg" />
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

const t = useTranslate();
const { data, known: loaded } = useKeptFetch<VisitSound>(() => `${props.base}/sound`, {
  lazy: true,
  watch: [() => props.version],
  kept: { as: `sound:${props.base}`, session: true, by: () => [props.base, props.version] },
});
// Whether a visit has a sound depends on the camera having a microphone: its room is kept if the last one had, not
// through a shared link, which knows of no other.
const { loggedIn } = useUserSession();
const lastSound = useKept<boolean>('visit-sound');
const expected = computed(() => loggedIn.value && (lastSound.value ?? true));
watch(data, value => value && (lastSound.value = !!value.spectrogram));
const spectrogram = computed(() => data.value?.spectrogram ?? null);
const heard = computed(() => data.value?.heard ?? []);
const trial = computed(() => data.value?.trial ?? null);
const { locale } = useI18n();
const decimal = (value: number) => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 2 }).format(value);
// Folded, unless the sound heard a species that is also seen on the video: then it helped tell that bird. Unfolded or
// folded by hand, until the next visit.
const toggled = ref<boolean>();
watch(
  () => props.base,
  () => (toggled.value = undefined),
);
const open = computed({
  get: () => toggled.value ?? heard.value.some(item => item.seen),
  set: value => (toggled.value = value),
});
// A moment of the video, as the player writes it (0:07).
const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(Math.max(0, seconds) % 60)).padStart(2, '0')}`;

// Along the video as the player knows it once loaded, along the length found when drawing it before.
const duration = computed(() => props.playback?.duration || spectrogram.value?.duration || 1);
const current = computed(() => props.playback?.current ?? 0);
const strip = useScrub(ratio => emit('scrub', ratio * duration.value - (props.playback?.lead ?? 0)));
</script>
