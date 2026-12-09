<template>
  <div class="space-y-2">
    <div class="flex items-start gap-2">
      <UFormField :label="t('sites.latitude')" name="latitude" class="grow">
        <UInput v-model="latitude" type="number" step="any" class="w-full" />
      </UFormField>
      <UFormField :label="t('sites.longitude')" name="longitude" class="grow">
        <UInput v-model="longitude" type="number" step="any" class="w-full" />
      </UFormField>
    </div>
    <UButton
      v-if="canLocate"
      :label="t('sites.useMyPosition')"
      icon="i-lucide-locate-fixed"
      color="neutral"
      variant="outline"
      size="sm"
      :loading="locating"
      @click="locate"
    />
  </div>
</template>

<script setup lang="ts">
// Position of a site, typed in or taken from the device (https or localhost only). Optional: it is never guessed.
const latitude = defineModel<string>('latitude', { required: true });
const longitude = defineModel<string>('longitude', { required: true });

const t = useTranslate();
const toast = useToast();
// Decided after mounting: the server cannot know, and a different first render would break hydration.
const canLocate = ref(false);
onMounted(() => (canLocate.value = 'geolocation' in navigator && window.isSecureContext));
const locating = ref(false);
const locate = () => {
  locating.value = true;
  navigator.geolocation.getCurrentPosition(
    ({ coords }) => {
      latitude.value = coords.latitude.toFixed(4);
      longitude.value = coords.longitude.toFixed(4);
      locating.value = false;
    },
    () => {
      toast.add({ title: t('sites.positionUnavailable'), color: 'warning' });
      locating.value = false;
    },
  );
};
</script>
