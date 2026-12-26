<template>
  <UPopover
    v-if="available"
    :mode="hover ? 'hover' : 'click'"
    :open-delay="250"
    :close-delay="0"
    :content="{ side: hover ? 'right' : 'top', align: hover ? 'center' : 'start', sideOffset: 8, collisionPadding: 8 }"
    @update:open="value => value && loadCredit()"
  >
    <!-- A click on the photo enlarges it, and does not pick the species of the line it is on. -->
    <button
      type="button"
      class="bg-elevated block size-10 shrink-0 cursor-zoom-in overflow-hidden rounded-md"
      :aria-label="t('species.enlargePhoto', { species: name })"
      @click.stop
    >
      <img
        :src="`/api/species/${speciesId}/photo?size=small${attempt ? `&attempt=${attempt}` : ''}`"
        alt=""
        loading="lazy"
        decoding="async"
        class="size-full object-cover"
        @error="retryLater"
      />
    </button>

    <template #content>
      <figure class="w-64 p-1.5 sm:w-80">
        <img
          :src="`/api/species/${speciesId}/photo?size=large`"
          :alt="t('species.referencePhoto', { species: name })"
          class="bg-elevated aspect-4/3 w-full rounded-sm object-contain"
        />
        <figcaption class="text-muted mt-1.5 px-0.5 text-xs leading-snug">
          <span class="text-highlighted font-medium">{{ name }}</span>
          <template v-if="credit">
            ·
            <a
              :href="credit.source"
              target="_blank"
              rel="noopener"
              class="hover:text-default underline-offset-2 hover:underline"
            >
              {{ creditLine }}
            </a>
          </template>
        </figcaption>
      </figure>
    </template>
  </UPopover>
  <span v-else class="bg-elevated text-dimmed flex size-10 shrink-0 items-center justify-center rounded-md">
    <UIcon name="i-ph-bird" class="size-5" />
  </span>
</template>

<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core';

// A species' reference photo, small, to tell it from a close one at a glance; hovered (or tapped on a touch screen), it
// shows larger, with its author and license.
const props = defineProps<{
  speciesId: number;
  name: string;
  /** Whether the species has a reference photo at all. */
  photo: boolean;
  /** Its author and license, when known already (otherwise asked for when it is enlarged). */
  credit?: SpeciesPhoto | null;
}>();

const t = useTranslate();
const hover = useMediaQuery('(hover: hover) and (pointer: fine)');

// The server downloads a photo the first time it is asked for, and says so rather than make the page wait: the icon
// meanwhile, as for a species without one, and the photo asked for again a few times, further and further apart.
const RETRIES = 5;
const attempt = ref(0);
const available = ref(props.photo);
let retry: ReturnType<typeof setTimeout> | undefined;
const retryLater = () => {
  available.value = false;
  if (attempt.value >= RETRIES) return;
  retry = setTimeout(
    () => {
      attempt.value++;
      available.value = props.photo;
    },
    1000 * 2 ** attempt.value,
  );
};
watch(
  () => props.photo,
  value => {
    clearTimeout(retry);
    attempt.value = 0;
    available.value = value;
  },
);
onBeforeUnmount(() => clearTimeout(retry));

// Asked for the first time the photo is enlarged, when the list did not bring it.
const fetched = ref<SpeciesPhoto | null>(null);
const loadCredit = async () => {
  if (props.credit || fetched.value) return;
  fetched.value = await $fetch<SpeciesPhoto | null>(`/api/species/${props.speciesId}/photo-credit`).catch(() => null);
};
const credit = computed(() => props.credit ?? fetched.value);

const creditLine = computed(() => {
  if (!credit.value) return '';
  return [credit.value.author, credit.value.license].filter(Boolean).join(', ') || t('species.photoSource');
});
</script>
