<template>
  <UModal
    v-model:open="open"
    :title="t('reserve.title', { camera: frigateName })"
    :description="t('reserve.description')"
    class="max-w-2xl"
  >
    <template #body>
      <div class="space-y-4">
        <UAlert v-if="!placed" color="warning" variant="subtle" :title="t('reserve.needsPosition')" />
        <div
          ref="frame"
          class="border-default bg-muted relative cursor-crosshair touch-none overflow-hidden rounded-lg border select-none"
          @pointerdown.prevent="start"
          @pointermove="move"
          @pointerup="drawing = undefined"
          @pointercancel="drawing = undefined"
        >
          <img
            :src="`/api/cameras/${cameraId}/latest.jpg?t=${openedAt}`"
            :alt="t('reserve.imageAlt')"
            class="block min-h-40 w-full"
            draggable="false"
          />
          <!-- The large shadow darkens what is outside the zone. -->
          <div
            v-if="zone"
            class="pointer-events-none absolute border-2 border-white shadow-[0_0_0_9999px_rgb(0_0_0/0.5)]"
            :style="{
              left: `${zone.x * 100}%`,
              top: `${zone.y * 100}%`,
              width: `${zone.width * 100}%`,
              height: `${zone.height * 100}%`,
            }"
          />
        </div>
        <!-- Nothing here appears or goes while a zone is traced: the dialog would move under the pointer. -->
        <p v-if="tooSmall && !drawing" class="text-warning min-h-10 text-sm">{{ t('reserve.tooSmall') }}</p>
        <p v-else-if="reserve && !changed && !drawing" class="text-muted min-h-10 text-sm">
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
        <UButton :label="t('common.save')" :disabled="!changed || tooSmall" loading-auto @click="save" />
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import { MIN_ZONE, type Reserve, type ReserveZone } from '~~/shared/utils/reserve';

// Where the seeds are in a camera's image, traced with the mouse or a finger.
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
const zone = ref<ReserveZone | undefined>(props.reserve?.zone);
const changed = ref(false);
const tooSmall = computed(
  () => !!zone.value && changed.value && (zone.value.width < MIN_ZONE.width || zone.value.height < MIN_ZONE.height),
);

const frame = useTemplateRef<HTMLElement>('frame');
const drawing = ref<{ x: number; y: number }>();
const pointOf = (event: PointerEvent) => {
  const box = frame.value!.getBoundingClientRect();
  const clamp = (value: number) => Math.min(Math.max(value, 0), 1);
  return { x: clamp((event.clientX - box.left) / box.width), y: clamp((event.clientY - box.top) / box.height) };
};
const start = (event: PointerEvent) => {
  frame.value?.setPointerCapture(event.pointerId);
  drawing.value = pointOf(event);
};
const move = (event: PointerEvent) => {
  if (!drawing.value) return;
  const from = drawing.value;
  const to = pointOf(event);
  zone.value = {
    x: Math.min(from.x, to.x),
    y: Math.min(from.y, to.y),
    width: Math.abs(to.x - from.x),
    height: Math.abs(to.y - from.y),
  };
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
const save = () => send(() => $fetch(url.value, { method: 'PUT', body: zone.value }), 'reserve.saved');
const remove = () => send(() => $fetch(url.value, { method: 'DELETE' }), 'reserve.removed');
const refill = () => send(() => $fetch(`${url.value}/refill`, { method: 'POST' }), 'reserve.refillSaved');
</script>
