<template>
  <ResponsiveModal v-model:open="open" :title="t('settings.sites.weather')">
    <template #body>
      <div class="space-y-4">
        <URadioGroup
          :model-value="chosen"
          :items="items"
          :disabled="saving"
          :aria-label="t('settings.sites.weather')"
          variant="table"
          @update:model-value="choose($event as string)"
        />
        <p v-if="site.weatherStation?.lastError" class="text-error text-sm">
          {{ t('settings.sites.stationError', { message: site.weatherStation.lastError }) }}
        </p>
        <p v-if="status === 'success' && !stations.length" class="text-muted text-sm">
          {{ t('settings.sites.noStation') }}
          <ULink to="/settings/integrations" class="text-primary">{{ t('settings.integrations.title') }}</ULink>
        </p>
      </div>
    </template>
  </ResponsiveModal>
</template>

<script setup lang="ts">
// Where a site's weather comes from: Open-Meteo, or a station of a connected service for what it measures.
const props = defineProps<{ site: Site }>();
const emit = defineEmits<{ changed: [] }>();
const open = defineModel<boolean>('open', { default: false });

const t = useTranslate();
const toast = useToast();
const { formatList } = useFormat();
const { data: stations, status } = useFetch<WeatherStationChoice[]>('/api/weather-stations', {
  server: false,
  default: () => [],
});

const keyOf = (station: { provider: string; id: string }) => `${station.provider}:${station.id}`;
const current = computed(() => (props.site.weatherStation ? keyOf(props.site.weatherStation) : OPEN_METEO));
// Shown at once, then what the server kept.
const pending = ref<string>();
const chosen = computed(() => pending.value ?? current.value);

const items = computed(() => {
  const choices = [...stations.value];
  // The current station stays listed even when its service no longer offers it.
  const kept = props.site.weatherStation;
  if (kept && !choices.some(choice => keyOf(choice) === keyOf(kept))) choices.push(kept);
  return [
    { label: 'Open-Meteo', description: t('settings.sites.openMeteoHint'), value: OPEN_METEO },
    ...choices.map(choice => ({
      label: `${choice.name} (${weatherSourceLabel(choice.provider)})`,
      description: choice.fields?.length
        ? t('settings.sites.stationMeasures', {
            fields: formatList(choice.fields.map(field => t(`weather.fields.${field}`))),
          })
        : undefined,
      value: keyOf(choice),
    })),
  ];
});

const saving = ref(false);
const choose = async (value: string) => {
  if (value === current.value) return;
  pending.value = value;
  saving.value = true;
  try {
    const [provider, ...rest] = value.split(':');
    await $fetch(`/api/sites/${props.site.id}/weather-station`, {
      method: 'PUT',
      body: { station: value === OPEN_METEO ? null : { provider, id: rest.join(':') } },
    });
    emit('changed');
  } catch (failure) {
    pending.value = undefined;
    toast.add({ title: errorText(failure) ?? t('common.error'), color: 'error' });
  } finally {
    saving.value = false;
  }
};
// The site read again carries the choice.
watch(current, () => (pending.value = undefined));
</script>
