<template>
  <USelect v-model="role" :items="items" :content="{ align: 'end' }" :ui="{ content: 'min-w-72' }" />
</template>

<script setup lang="ts">
// The role of an account, with what each one may do.
const role = defineModel<Role>({ required: true });
const t = useTranslate();
const items = computed(() =>
  ROLES.map(value => ({ value, label: t(`roles.${value}.label`), description: t(`roles.${value}.description`) })),
);
</script>
