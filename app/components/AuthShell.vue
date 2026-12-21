<template>
  <div class="-mt-[env(safe-area-inset-top)] flex min-h-dvh flex-col md:flex-row">
    <!-- Pulled up over the room the body keeps for the status bar (`main.css`): the print goes behind it. -->
    <!-- One of Ohara Koson's prints, cropped around its bird: a band on a phone, a panel of the same width for every
         print on a computer. It keeps its colors in the dark theme. On a phone it reaches the top of the screen, behind
         the status bar of an app added to the home screen (`safe-area-inset-top`, 0 in a browser tab). -->
    <aside
      class="@container relative h-[calc(40dvh+env(safe-area-inset-top))] shrink-0 overflow-hidden bg-[#0b100d] md:sticky md:top-0 md:h-dvh md:w-[clamp(26.25rem,45vw,45rem)]"
    >
      <img
        :src="image.src"
        :srcset="image.srcset"
        :sizes="`(min-width: 768px) max(clamp(420px, 45vw, 720px), ${(100 * image.w) / image.h}vh), 100vw`"
        :width="image.w"
        :height="image.h"
        :alt="title"
        :style="{ '--focus': print.focus ?? '50% 40%', '--desktop-focus': print.desktopFocus ?? '50% 50%' }"
        loading="eager"
        fetchpriority="high"
        class="size-full object-cover object-(--focus) transition-opacity duration-700 motion-reduce:transition-none md:object-(--desktop-focus)"
        :class="loaded ? 'opacity-100' : 'opacity-0'"
        @load="loaded = true"
      />
      <div
        class="absolute inset-0 bg-[linear-gradient(to_top,rgba(11,16,13,0.88)_0%,rgba(11,16,13,0.55)_32%,transparent_62%)]"
      />

      <!-- The white logo and language, on a shade at the top that keeps them legible on the light prints. -->
      <div
        class="absolute inset-x-0 top-0 h-[calc(7rem+env(safe-area-inset-top))] bg-[linear-gradient(to_bottom,rgba(11,16,13,0.55)_0%,transparent_100%)] md:h-[22%] md:bg-[linear-gradient(to_bottom,rgba(11,16,13,0.45)_0%,transparent_100%)]"
      />
      <div class="absolute top-[calc(env(safe-area-inset-top)+1rem)] left-4 flex items-center gap-2 md:top-8 md:left-8">
        <img src="/logo-white.svg" alt="" class="size-7 md:size-8" />
        <span class="text-lg font-semibold tracking-tight text-[#fcfdfb]">Oizo</span>
      </div>
      <LocaleSwitcher on-print class="absolute top-[calc(env(safe-area-inset-top)+0.875rem)] right-4 md:hidden" />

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
      <div class="hidden justify-end px-8 pt-8 md:flex">
        <LocaleSwitcher />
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
const image = computed(() => printImage(print.value));
const title = computed(() => t(`prints.titles.${print.value.file}`));
const loaded = ref(false);
</script>
