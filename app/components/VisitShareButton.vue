<template>
  <UTooltip :text="t('share.visitTitle')">
    <!-- With a finger, the symbol of the share sheet it opens. -->
    <UButton
      v-if="touch"
      :icon="shareIcon()"
      color="neutral"
      variant="ghost"
      :aria-label="t('share.visitTitle')"
      :loading="sharing"
      @click="shareVisit(visitId)"
    />
    <!-- With a mouse, it says that it copies, then that it did, where the eyes are. The two texts share one place, so
         that nothing moves; without room, the icon alone. -->
    <UButton
      v-else
      :icon="copied ? 'i-ph-check' : 'i-ph-link'"
      :color="copied ? 'primary' : 'neutral'"
      variant="ghost"
      :loading="sharing"
      @click="shareVisit(visitId)"
    >
      <span class="grid text-start max-xl:sr-only" aria-live="polite">
        <span class="col-start-1 row-start-1" :class="{ invisible: copied }">{{ t('share.copy') }}</span>
        <span class="col-start-1 row-start-1" :class="{ invisible: !copied }">{{ t('share.copied') }}</span>
      </span>
    </UButton>
  </UTooltip>
</template>

<script setup lang="ts">
defineProps<{ visitId: number }>();

const t = useTranslate();
const { touch, sharing, copied, shareVisit } = useShareLink();
</script>
