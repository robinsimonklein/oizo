<template>
  <SystemCard :to="`/settings/system/devices/${encodeURIComponent(device.id)}`" :icon="icon" :title="device.name">
    <template v-if="device.online">{{ t(`system.kind.${device.kind}`) }}</template>
    <i18n-t v-else keypath="system.lastReport" scope="global" tag="span">
      <template #time><NuxtTime :datetime="device.lastSeenAt" :locale="intlLocale" relative /></template>
    </i18n-t>
    <template v-if="!device.online" #badge>
      <UBadge :label="t('system.offline')" color="warning" variant="subtle" size="sm" />
    </template>

    <template #figures>
      <dl v-if="figures.length" class="grid grid-cols-4 gap-x-2" :class="{ 'opacity-50': !device.online }">
        <div v-for="figure in figures" :key="figure.id" class="min-w-0">
          <dt class="text-muted truncate text-xs">{{ t(`system.metric.${figure.id}`) }}</dt>
          <dd class="text-lg font-semibold tabular-nums" :class="figure.class">{{ figure.value }}</dd>
        </div>
      </dl>
      <p v-else class="text-muted text-sm">{{ t('system.noMeasure') }}</p>
    </template>
  </SystemCard>
</template>

<script setup lang="ts">
// A machine at a glance: how it is now. Its page has the rest.
const props = defineProps<{ device: Device }>();

const t = useTranslate();
const { intlLocale, formatPercent, formatTemperature } = useFormat();

const icon = computed(
  () => ({ oizo: 'i-ph-hard-drives', frigate: 'i-ph-video-camera', agent: 'i-ph-cpu' })[props.device.kind],
);

const figures = computed(() =>
  KEY_MEASURES.flatMap(id => {
    const value = props.device.report[id];
    if (value === undefined) return [];
    const level = props.device.online ? healthOf(id, value) : undefined;
    return {
      id,
      value: id === 'temperature' ? formatTemperature(value) : formatPercent(value / 100),
      class: level ? { warning: 'text-warning', error: 'text-error' }[level] : 'text-highlighted',
    };
  }),
);
</script>
