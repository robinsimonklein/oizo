<template>
  <span :class="{ 'inline-block first-letter:uppercase': !lower && !sentence, lowercase: lower }">
    <template v-if="relative">{{ relative }}</template>
    <i18n-t v-else-if="sentence" keypath="format.onDay" scope="global" tag="span">
      <template #day>
        <NuxtTime :datetime="at" :locale="intlLocale" weekday="long" day="numeric" month="long" />
      </template>
    </i18n-t>
    <NuxtTime v-else-if="short" :datetime="at" :locale="intlLocale" day="numeric" month="short" />
    <NuxtTime v-else :datetime="at" :locale="intlLocale" weekday="long" day="numeric" month="long" />
  </span>
</template>

<script setup lang="ts">
// A day: "today" and "yesterday" when it is one, a date otherwise. It begins with a capital letter, alone or after a
// colon; `lower` makes it lowercase, `sentence` adds "on" before a date, to be put in the middle of a sentence, and
// `short` writes the date "8 Dec", where room is scarce.
const props = defineProps<{ at: string | Date; lower?: boolean; sentence?: boolean; short?: boolean }>();

const { locale } = useI18n();
const { intlLocale } = useFormat();

// "Today" depends on the browser's clock and time zone: the server renders the date, the browser then replaces it.
const mounted = ref(false);
onMounted(() => (mounted.value = true));

const relative = computed(() => {
  const day = mounted.value ? describeDay(locale.value, props.at) : null;
  return day?.relative ? day.text : null;
});
</script>
