<template>
  <ResponsiveModal v-model:open="open" :title="shown.title" :description="shown.description">
    <!-- Cancel comes first, and takes the focus; in the sheet it shows last, under the action. -->
    <template #footer="{ sheet }">
      <UButton
        :label="t('common.cancel')"
        color="neutral"
        :variant="sheet ? 'soft' : 'ghost'"
        v-bind="sheet ? SHEET_BUTTON : {}"
        @click="open = false"
      />
      <UButton
        :label="shown.label"
        :color="color"
        v-bind="sheet ? SHEET_BUTTON : {}"
        loading-auto
        @click="() => action()"
      />
    </template>
  </ResponsiveModal>
</template>

<script setup lang="ts">
// Asks before an action that is hard to undo: a window on a computer; on a phone, a sheet with two large buttons within
// the thumb's reach.
const { color = 'error', ...props } = defineProps<{
  title: string;
  description?: string;
  /** What the button says. */
  label: string;
  color?: 'error' | 'primary';
  /** The button turns until it is done; closing is up to it. */
  action: () => unknown;
}>();
const open = defineModel<boolean>('open', { default: false });
const t = useTranslate();

// What is asked about is often gone as soon as it closes: the texts stay while it leaves the screen.
const shown = computed<{ title: string; description?: string; label: string }>(previous =>
  open.value || !previous ? { title: props.title, description: props.description, label: props.label } : previous,
);
</script>
