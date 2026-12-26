<template>
  <ResponsiveModal
    v-model:open="open"
    :title="phase === 'ready' ? t('visit.videoReady') : t('visit.savingVideo')"
    :description="phase === 'ready' ? t('visit.videoReadyHint') : t('visit.savingVideoHint')"
    class="md:max-w-sm"
  >
    <template #content>
      <div class="flex flex-col items-center gap-4 p-6 text-center">
        <UIcon
          :name="phase === 'ready' ? 'i-ph-film-strip' : 'i-ph-circle-notch'"
          class="text-primary size-12"
          :class="{ 'animate-spin': phase !== 'ready' }"
        />
        <div class="space-y-1">
          <p class="text-highlighted text-lg font-semibold">
            {{ phase === 'ready' ? t('visit.videoReady') : t('visit.savingVideo') }}
          </p>
          <p class="text-muted text-sm">
            {{ phase === 'ready' ? t('visit.videoReadyHint') : t('visit.savingVideoHint') }}
          </p>
        </div>
        <div class="flex w-full flex-col gap-2">
          <UButton
            v-if="phase === 'ready'"
            :label="t('visit.saveVideoConfirm')"
            icon="i-ph-download-simple"
            size="xl"
            block
            @click="emit('share')"
          />
          <UButton :label="t('common.cancel')" color="neutral" variant="ghost" size="lg" block @click="open = false" />
        </div>
      </div>
    </template>
  </ResponsiveModal>
</template>

<script setup lang="ts">
// The wait for a visit's video and, when the browser asks for it, the press that hands it to the share sheet.
defineProps<{ phase: 'idle' | 'preparing' | 'ready' }>();
const emit = defineEmits<{ share: [] }>();
const open = defineModel<boolean>('open', { required: true });
const t = useTranslate();
</script>
