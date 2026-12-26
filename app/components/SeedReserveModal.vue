<template>
  <ResponsiveModal
    v-model:open="open"
    :title="t('reserve.title', { camera: frigateName })"
    :description="t('reserve.description')"
    class="md:max-w-2xl"
  >
    <template #body>
      <div class="space-y-4">
        <UAlert v-if="!placed" color="warning" variant="subtle" :title="t('reserve.needsPosition')" />
        <div
          ref="frame"
          data-vaul-no-drag
          class="border-default bg-muted relative touch-none overflow-hidden rounded-lg border select-none"
          :class="{ 'cursor-crosshair': corners.length < 4 }"
          @pointerdown.prevent="place"
          @pointermove="move"
          @pointerup="release"
          @pointercancel="release"
        >
          <img
            :src="`/api/cameras/${cameraId}/latest.jpg?t=${openedAt}`"
            :alt="t('reserve.imageAlt')"
            class="block min-h-40 w-full"
            draggable="false"
          />
          <!-- What is outside the zone is darkened. -->
          <svg
            v-if="corners.length > 1"
            viewBox="0 0 1 1"
            preserveAspectRatio="none"
            class="pointer-events-none absolute inset-0 size-full"
            aria-hidden="true"
          >
            <path v-if="corners.length === 4" :d="`M0 0H1V1H0Z${outline}`" fill-rule="evenodd" class="fill-black/50" />
            <path :d="outline" fill="none" stroke="white" stroke-width="2" vector-effect="non-scaling-stroke" />
          </svg>
          <button
            v-for="(corner, index) in corners"
            :key="index"
            type="button"
            class="group absolute flex size-8 -translate-1/2 cursor-move items-center justify-center outline-none"
            :style="{ left: `${corner.x * 100}%`, top: `${corner.y * 100}%` }"
            :aria-label="t('reserve.corner', { number: index + 1 })"
            @pointerdown.prevent.stop="grab(index, $event)"
            @keydown="nudge(index, $event)"
          >
            <span
              class="group-focus-visible:ring-primary size-3 rounded-full border-2 border-white bg-black/40 group-focus-visible:ring-2"
            />
          </button>
        </div>
        <!-- Nothing here appears or goes while a zone is traced: the dialog would move under the pointer. -->
        <p v-if="problem && held === undefined" class="text-warning min-h-10 text-sm">{{ t(`reserve.${problem}`) }}</p>
        <p v-else-if="reserve && !changed" class="text-muted min-h-10 text-sm">
          {{ t(`reserve.states.${reserve.state}`) }}
          <template v-if="reserve.level !== null">
            {{ t('reserve.level', { level: formatPercent(reserve.level) }) }}
          </template>
        </p>
        <p v-else class="text-muted min-h-10 text-sm">{{ t('reserve.hint') }}</p>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap justify-end gap-2">
        <UButton
          v-if="reserve"
          :label="t('reserve.remove')"
          color="error"
          variant="ghost"
          class="me-auto"
          loading-auto
          @click="remove"
        />
        <UButton
          v-if="reserve && !changed"
          :label="t('reserve.refilled')"
          color="neutral"
          variant="outline"
          loading-auto
          @click="refill"
        />
        <UButton
          v-if="changed"
          :label="t('reserve.retrace')"
          color="neutral"
          variant="outline"
          :disabled="!corners.length"
          @click="corners = []"
        />
        <UButton
          :label="t('common.save')"
          :disabled="!changed || corners.length < 4 || !!problem"
          loading-auto
          @click="save"
        />
      </div>
    </template>
  </ResponsiveModal>
</template>

<script setup lang="ts">
import { orderCorners, type Reserve, type ZonePoint, zoneProblem } from '~~/shared/utils/reserve';

// Where the seeds are in a camera's image, as four corners placed one by one, then
// moved with the mouse, a finger or the arrow keys.
const props = defineProps<{
  cameraId: number;
  frigateName: string;
  reserve: Reserve | null;
  /** Whether the camera's site has a position: the reserve is only read by daylight. */
  placed: boolean;
}>();
const open = defineModel<boolean>('open', { default: false });
const t = useTranslate();
const toast = useToast();
const { formatPercent } = useFormat();

const openedAt = Date.now();
const corners = ref<ZonePoint[]>(props.reserve?.zone.map(corner => ({ ...corner })) ?? []);
const changed = ref(false);
const outline = computed(
  () => `M${corners.value.map(({ x, y }) => `${x} ${y}`).join('L')}${corners.value.length === 4 ? 'Z' : ''}`,
);
const problem = computed(() => (changed.value && corners.value.length === 4 ? zoneProblem(corners.value) : null));

const frame = useTemplateRef<HTMLElement>('frame');
const clamp = (value: number) => Math.min(Math.max(value, 0), 1);
const pointOf = (event: PointerEvent) => {
  const box = frame.value!.getBoundingClientRect();
  return { x: clamp((event.clientX - box.left) / box.width), y: clamp((event.clientY - box.top) / box.height) };
};

/** The corner being moved. */
const held = ref<number>();
const grab = (index: number, event: PointerEvent) => {
  frame.value?.setPointerCapture(event.pointerId);
  (event.currentTarget as HTMLElement).focus();
  held.value = index;
};
// A corner can be adjusted in the same gesture that places it.
const place = (event: PointerEvent) => {
  if (corners.value.length === 4) return;
  frame.value?.setPointerCapture(event.pointerId);
  corners.value.push(pointOf(event));
  held.value = corners.value.length - 1;
  changed.value = true;
};
const move = (event: PointerEvent) => {
  if (held.value === undefined) return;
  corners.value[held.value] = pointOf(event);
  changed.value = true;
};
// Put in order once let go: the sides never stay crossed, whatever the order the corners were placed in.
const release = () => {
  held.value = undefined;
  if (corners.value.length === 4) corners.value = orderCorners(corners.value);
};

const STEPS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
/** Moves a corner by one pixel of the image as it is shown. */
const nudge = (index: number, event: KeyboardEvent) => {
  const step = STEPS[event.key];
  if (!step || !frame.value) return;
  event.preventDefault();
  const { x, y } = corners.value[index]!;
  const { width, height } = frame.value.getBoundingClientRect();
  corners.value[index] = { x: clamp(x + step[0] / width), y: clamp(y + step[1] / height) };
  changed.value = true;
};

const send = async (request: () => Promise<unknown>, done: string) => {
  try {
    await request();
    toast.add({ title: t(done), color: 'success' });
    await refreshNuxtData('cameras');
    open.value = false;
  } catch (failure) {
    toast.add({
      title: (failure as { data?: { message?: string } }).data?.message ?? t('common.error'),
      color: 'error',
    });
  }
};
const url = computed(() => `/api/cameras/${props.cameraId}/reserve`);
const save = () => send(() => $fetch(url.value, { method: 'PUT', body: corners.value }), 'reserve.saved');
const remove = () => send(() => $fetch(url.value, { method: 'DELETE' }), 'reserve.removed');
const refill = () => send(() => $fetch(`${url.value}/refill`, { method: 'POST' }), 'reserve.refillSaved');
</script>
