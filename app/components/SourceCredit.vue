<template>
  <i18n-t :keypath="keypath" scope="global" tag="p" class="text-dimmed text-xs">
    <template #source>
      <a :href="url" target="_blank" rel="noopener" class="hover:text-default underline">{{ name }}</a>
    </template>
    <template #license>
      <a :href="licenseUrl" target="_blank" rel="noopener license" class="hover:text-default underline">{{
        license
      }}</a>
    </template>
  </i18n-t>
</template>

<script setup lang="ts">
// Where data shown on a shared page come from, as their license asks: the source and the license, each with its link.
defineProps<{
  /** A text with `{source}` and `{license}`. */
  keypath: string;
  name: string;
  url: string;
  license: string;
  licenseUrl: string;
}>();
</script>
