import { mountSuspended } from '@nuxt/test-utils/runtime';
import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h } from 'vue';
import ResponsiveModal from '~/components/ResponsiveModal.vue';

/** A screen this wide, for the media query of the component. */
const screenOf = (width: number) =>
  vi.spyOn(window, 'matchMedia').mockImplementation(query => {
    const min = Number(/min-width: (\d+)px/.exec(query)?.[1] ?? 0);
    return Object.assign(new EventTarget(), { matches: width >= min, media: query }) as unknown as MediaQueryList;
  });

let mounted: Awaited<ReturnType<typeof mountSuspended>> | undefined;
const mount = async () => {
  mounted = await mountSuspended(ResponsiveModal, {
    props: { open: true, title: 'Which species?' },
    slots: { body: ({ sheet }: { sheet: boolean }) => h('p', { id: 'content' }, sheet ? 'in a sheet' : 'in a window') },
  });
  await flushPromises();
};

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.restoreAllMocks();
});

describe('responsive modal', () => {
  it('is a sheet to drag down on a phone, with a button to close it', async () => {
    screenOf(393);
    await mount();

    const sheet = document.querySelector('[data-vaul-drawer]');
    expect(sheet?.textContent).toContain('Which species?');
    expect(sheet?.querySelector('#content')?.textContent).toBe('in a sheet');
    expect(sheet?.querySelector('[data-slot="close"]')).not.toBeNull();
  });

  it('is a window on a computer', async () => {
    screenOf(1440);
    await mount();

    expect(document.querySelector('[data-vaul-drawer]')).toBeNull();
    expect(document.querySelector('[role="dialog"] #content')?.textContent).toBe('in a window');
  });
});
