<template>
  <div class="flex min-h-dvh flex-col md:flex-row">
    <!-- One of Ohara Koson's prints, whole on a computer (the panel's width follows from the print's, up to half the
         screen, beyond which it is cropped), cropped around its bird on a phone. It keeps its colors in the dark theme. -->
    <aside
      class="@container relative h-[40dvh] shrink-0 overflow-hidden bg-[#0b100d] md:sticky md:top-0 md:h-dvh md:w-[min(50vw,calc(100dvh*var(--ratio)))]"
      :style="{ '--ratio': print.width / print.height }"
    >
      <img
        :src="printSrc(print, 960)"
        :srcset="printSrcset(print)"
        :sizes="`(min-width: 768px) min(50vw, ${(100 * print.width) / print.height}vh), 100vw`"
        :width="print.width"
        :height="print.height"
        :alt="title"
        :style="{ '--focus': print.focus ?? '50% 40%' }"
        loading="eager"
        fetchpriority="high"
        class="size-full object-cover object-(--focus) transition-opacity duration-700 motion-reduce:transition-none md:object-center"
        :class="loaded ? 'opacity-100' : 'opacity-0'"
        @load="loaded = true"
      />
      <div
        class="absolute inset-0 bg-[linear-gradient(to_top,rgba(11,16,13,0.88)_0%,rgba(11,16,13,0.55)_32%,transparent_62%)]"
      />

      <div
        class="bg-default/90 absolute top-4 left-4 flex items-center gap-2 rounded-full py-1 ps-1 pe-3 backdrop-blur md:top-6 md:left-6"
      >
        <img src="/favicon.svg" alt="" class="size-7" />
        <span class="text-highlighted font-semibold tracking-tight">Oizo</span>
      </div>
      <div class="bg-default/90 absolute top-4 right-4 rounded-full backdrop-blur md:hidden">
        <LocaleSwitcher size="sm" />
      </div>

      <div class="absolute inset-x-0 bottom-0 p-5 text-[#f1f6f2] md:p-8">
        <p
          class="max-w-xl text-[1.625rem] leading-tight font-semibold tracking-tight text-balance md:text-[clamp(1.5rem,8cqi,2.5rem)]"
        >
          {{ t('auth.tagline') }}
        </p>
        <a
          :href="printUrl(print)"
          target="_blank"
          rel="noopener"
          class="mt-2 block truncate text-xs text-[#f1f6f2]/75 hover:text-[#f1f6f2] hover:underline md:mt-3 md:whitespace-normal"
        >
          {{ t('prints.credit', { title }) }}
        </a>
      </div>
    </aside>

    <main class="bg-default flex flex-1 flex-col">
      <div class="hidden justify-end p-4 md:flex">
        <LocaleSwitcher size="sm" />
      </div>
      <div class="mx-auto flex w-full max-w-90 flex-col px-5 pt-8 pb-12 md:my-auto md:pt-0">
        <h1 class="text-highlighted text-2xl font-semibold tracking-tight">{{ heading }}</h1>
        <p class="text-muted mt-1 mb-6">{{ description }}</p>
        <slot />
        <p v-if="$slots.footer" class="text-muted mt-6 text-sm">
          <slot name="footer" />
        </p>
      </div>
    </main>
  </div>
</template>

<script setup lang="ts">
/** The frame of the sign-in and of the first launch: a print on one side, the page's form on the other. */
defineProps<{ heading: string; description: string }>();

const t = useTranslate();
// One print per visit, kept while the visitor stays (from the sign-in to the first launch and back).
const print = useState('auth-print', () => PRINTS[Math.floor(Math.random() * PRINTS.length)]!);
const title = computed(() => t(`prints.titles.${print.value.file}`));
const loaded = ref(false);
</script>
