import { mountSuspended } from '@nuxt/test-utils/runtime';
import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h } from 'vue';
import DayPicker from '~/components/DayPicker.vue';

/** A screen this wide, for the media query of the component. */
const screenOf = (width: number) =>
  vi.spyOn(window, 'matchMedia').mockImplementation(query => {
    const min = Number(/min-width: (\d+)px/.exec(query)?.[1] ?? 0);
    return Object.assign(new EventTarget(), { matches: width >= min, media: query }) as unknown as MediaQueryList;
  });

let mounted: Awaited<ReturnType<typeof mountSuspended>> | undefined;
const open = async (props: { modelValue?: string; max?: string }) => {
  mounted = await mountSuspended(DayPicker, {
    props: { title: 'Go to a day', ...props },
    slots: { default: () => h('button', { id: 'trigger' }, 'Open') },
    attachTo: document.body,
  });
  document.querySelector<HTMLElement>('#trigger')!.click();
  await flushPromises();
  return mounted;
};
const day = (value: string) =>
  document.querySelector<HTMLElement>(`[data-reka-calendar-cell-trigger][data-value="${value}"]`);

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.restoreAllMocks();
});

describe('day picker', () => {
  it.each([
    ['a phone', 393],
    ['a computer', 1440],
  ])('stays open until a day is picked, on %s', async (_, width) => {
    screenOf(width);
    const picker = await open({ modelValue: '2026-12-10', max: '2026-12-20' });

    expect(!!document.querySelector('[data-vaul-drawer]')).toBe(width < 768);
    expect(day('2026-12-10')?.hasAttribute('data-selected')).toBe(true);
    expect(day('2026-12-21')?.hasAttribute('data-disabled')).toBe(true);
    // No native date field: iOS fills it by itself on focus, which closed the calendar as it opened.
    expect(document.querySelector('input')).toBeNull();
    expect(picker.emitted('update:modelValue')).toBeUndefined();

    day('2026-12-08')!.click();
    await flushPromises();
    expect(picker.emitted('update:modelValue')).toEqual([['2026-12-08']]);
  });

  it('starts the week on Monday, and opens without a choice on a day that does not exist', async () => {
    screenOf(393);
    await open({ modelValue: '2026-02-31' });

    expect(document.querySelector('[data-slot="headCell"]')?.textContent?.trim()).toBe('M');
    expect(document.querySelector('[data-selected]')).toBeNull();
  });
});
