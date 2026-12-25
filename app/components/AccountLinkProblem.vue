<template>
  <div v-if="status === 'checking'" class="flex justify-center py-8">
    <UIcon name="i-ph-circle-notch" class="text-muted size-6 animate-spin" />
  </div>
  <div v-else class="space-y-6">
    <UAlert
      color="neutral"
      variant="subtle"
      icon="i-ph-link-break"
      :title="status === 'invalid' ? t('accountLink.title') : t('accountLink.failed')"
      :description="status === 'invalid' ? t('accountLink.description') : undefined"
    />
    <template v-if="status === 'invalid'">
      <p class="text-muted text-sm">{{ t('accountLink.hint') }}</p>
      <UButton to="/login" :label="t('auth.signIn')" size="xl" block class="py-3" />
    </template>
    <UButton v-else :label="t('accountLink.retry')" size="xl" block class="py-3" @click="emit('retry')" />
  </div>
</template>

<script setup lang="ts">
/** In place of the form of an invitation or a password reset, while its link is checked or when it does not work. */
defineProps<{ status: 'checking' | 'invalid' | 'failed' }>();
const emit = defineEmits<{ retry: [] }>();
const t = useTranslate();
</script>
