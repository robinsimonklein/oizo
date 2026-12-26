<template>
  <ResponsiveModal v-model:open="open" :title="title" :description="description" class="md:max-w-sm">
    <template #content>
      <div class="flex flex-col items-center gap-6 p-6 text-center">
        <span class="bg-elevated text-primary flex size-16 items-center justify-center rounded-full">
          <UIcon :name="icon" class="size-8" />
        </span>
        <div class="space-y-2" aria-hidden="true">
          <p class="text-highlighted text-xl font-semibold text-balance">{{ title }}</p>
          <p class="text-muted text-pretty">{{ description }}</p>
        </div>
        <div class="w-full space-y-2">
          <UButton :label="action" size="lg" block :loading="loading" @click="emit('confirm')" />
          <UButton
            :label="t('permission.later')"
            color="neutral"
            variant="ghost"
            size="lg"
            block
            :disabled="loading"
            @click="open = false"
          />
        </div>
      </div>
    </template>
  </ResponsiveModal>
</template>

<script setup lang="ts">
/**
 * Shown before the system asks for a permission: what it is for, in a sentence. The system's question comes on the tap
 * of the button (`confirm`), and only there: once refused, it is not asked again.
 */
const open = defineModel<boolean>('open', { required: true });
defineProps<{ icon: string; title: string; description: string; action: string; loading?: boolean }>();
const emit = defineEmits<{ confirm: [] }>();
const t = useTranslate();
</script>
