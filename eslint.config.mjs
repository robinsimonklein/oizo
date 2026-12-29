import { readFileSync } from 'node:fs';
import withNuxt from './.nuxt/eslint.config.mjs';
import eslintPluginPrettierRecommended from 'eslint-plugin-prettier/recommended';

// The names `useFormat()` gives: the functions of `shared/utils` bound to the interface language, under their own
// names. Read from the composable, so that a function added there is covered without a list to keep.
const boundByUseFormat = [
  ...readFileSync(new URL('./app/composables/useFormat.ts', import.meta.url), 'utf8').matchAll(/^ {4}(\w+): /gm),
].map(match => match[1]);

export default withNuxt(eslintPluginPrettierRecommended, {
  rules: {
    'vue/multi-word-component-names': ['off'],
    'vue/no-v-html': ['off'],
    'vue/valid-template-root': ['off'],
    'vue/require-default-prop': ['off'],

    '@typescript-eslint/ban-ts-comment': ['off'],
    '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
    '@typescript-eslint/unified-signatures': ['off'],

    'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
    'prefer-const': ['error'],
    'no-var': ['error'],
    'no-console': ['warn', { allow: ['warn', 'error'] }],
  },
}).append(
  {
    // On the server, intended logs go through `consola`: a `console.*` there is a forgotten debug trace.
    files: ['server/**/*.ts'],
    rules: {
      'no-console': ['error'],
    },
  },
  {
    // In the interface, these are taken from `useFormat()`. Left out of it, the name still exists: it is the unbound
    // function of `shared/utils`, auto-imported, which wants the locale first and would format in the wrong language.
    files: ['app/**/*.{ts,vue}'],
    ignores: ['app/composables/useFormat.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...boundByUseFormat.map(name => ({
          name,
          message: 'Take it from useFormat(): this one is not bound to the locale.',
        })),
      ],
    },
  },
  {
    // Playwright fixtures that need no other fixture take an empty object pattern.
    files: ['test/e2e/**/*.ts'],
    rules: {
      'no-empty-pattern': ['off'],
    },
  },
);
