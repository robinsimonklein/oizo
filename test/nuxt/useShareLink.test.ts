import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
mockNuxtImport('useToast', () => () => ({ add: toast }));
registerEndpoint('/api/visits/7/share', { method: 'POST', handler: () => ({ token: 'abc' }) });

const URL_SHARED = expect.stringMatching(/\/s\/abc$/);
const sheet = vi.fn();
const written: string[] = [];
let refuseCopy = false;
let mounted: Awaited<ReturnType<typeof mountSuspended>> | undefined;

/** The composable, in a browser whose main pointer is a finger or a mouse. */
const shareWith = async (pointer: 'coarse' | 'fine') => {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    query => Object.assign(new EventTarget(), { matches: query === `(pointer: ${pointer})`, media: query }) as never,
  );
  let link!: ReturnType<typeof useShareLink>;
  mounted = await mountSuspended(
    defineComponent({
      setup() {
        link = useShareLink();
        return () => h('div');
      },
    }),
  );
  await link.shareVisit(7);
  return link;
};

beforeEach(() => {
  toast.mockClear();
  sheet.mockReset().mockResolvedValue(undefined);
  written.length = 0;
  refuseCopy = false;
  const keep = (text: string) => {
    if (refuseCopy) throw new DOMException('refused', 'NotAllowedError');
    written.push(text);
  };
  vi.stubGlobal(
    'ClipboardItem',
    class {
      items: Record<string, Promise<Blob>>;
      constructor(items: Record<string, Promise<Blob>>) {
        this.items = items;
      }
    },
  );
  Object.defineProperty(navigator, 'share', { configurable: true, value: sheet });
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      write: async ([item]: { items: Record<string, Promise<Blob>> }[]) =>
        keep(await (await item!.items['text/plain']!).text()),
    },
  });
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  Reflect.deleteProperty(navigator, 'share');
  Reflect.deleteProperty(navigator, 'clipboard');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('opens the share sheet on a phone, and says nothing when it is closed', async () => {
  await shareWith('coarse');
  expect(sheet).toHaveBeenCalledExactlyOnceWith({ url: URL_SHARED });

  sheet.mockRejectedValue(new DOMException('closed', 'AbortError'));
  mounted!.unmount();
  await shareWith('coarse');
  expect(written).toEqual([]);
  expect(toast).not.toHaveBeenCalled();
});

it('copies the link with a mouse, even where a share sheet exists', async () => {
  const link = await shareWith('fine');
  expect(sheet).not.toHaveBeenCalled();
  expect(written).toEqual([URL_SHARED]);
  // The button says it itself.
  expect(link.copied.value).toBe(true);
  expect(toast).not.toHaveBeenCalled();
});

it('copies the link when the phone refuses the share sheet or has none', async () => {
  sheet.mockRejectedValue(new DOMException('refused', 'NotAllowedError'));
  await shareWith('coarse');
  expect(written).toEqual([URL_SHARED]);

  mounted!.unmount();
  Reflect.deleteProperty(navigator, 'share');
  await shareWith('coarse');
  expect(written).toHaveLength(2);
});

it('offers to copy with one more press when the browser refuses both', async () => {
  refuseCopy = true;
  await shareWith('fine');
  const { actions } = toast.mock.calls[0]![0];
  refuseCopy = false;
  actions[0].onClick();
  await vi.waitFor(() => expect(written).toEqual([URL_SHARED]));
});
