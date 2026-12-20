<template>
  <ul class="divide-default border-default divide-y rounded-lg border">
    <li v-for="type in types" :key="type" class="flex items-center gap-3 px-4 py-3">
      <div class="grow">
        <p class="text-highlighted text-sm">{{ t(`notifications.types.${type}.label`) }}</p>
        <p class="text-muted text-xs">{{ t(`notifications.types.${type}.description`) }}</p>
      </div>
      <USwitch
        :model-value="selected.includes(type)"
        :aria-label="t(`notifications.types.${type}.label`)"
        @update:model-value="emit('toggle', type, $event)"
      />
    </li>
  </ul>
</template>

<script setup lang="ts">
import type { NotificationType } from '~~/shared/utils/notification';

/** Notification types, each with its switch. */
defineProps<{ types: NotificationType[]; selected: NotificationType[] }>();
const emit = defineEmits<{ toggle: [type: NotificationType, on: boolean | 'indeterminate'] }>();
const t = useTranslate();
</script>
