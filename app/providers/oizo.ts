import { createOperationsGenerator, defineProvider } from '@nuxt/image/runtime';

// The application's images go through `/api/detections/…`, behind the session: resizing is done by
// that same endpoint (see `server/utils/image.ts`), not by a public `/_ipx`.
const operationsGenerator = createOperationsGenerator({
  keyMap: { width: 'w', height: 'h', format: 'f', quality: 'q' },
  joinWith: '&',
  formatter: (key, value) => `${key}=${value}`,
});

export default defineProvider({
  getImage: (src, { modifiers }) => {
    const { width, height, format, quality } = modifiers;
    const operations = operationsGenerator({ width, height, format, quality });
    return { url: operations ? `${src}?${operations}` : src };
  },
});
