import { mountSuspended } from '@nuxt/test-utils/runtime';
import { flushPromises } from '@vue/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import ConfirmModal from '~/components/ConfirmModal.vue';

let mounted: Awaited<ReturnType<typeof mountSuspended>> | undefined;

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  vi.restoreAllMocks();
});

it('asks at the bottom of a phone, acts once told to, and keeps its texts while it closes', async () => {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    query => Object.assign(new EventTarget(), { matches: false, media: query }) as unknown as MediaQueryList,
  );
  const action = vi.fn();
  mounted = await mountSuspended(ConfirmModal, {
    props: { open: true, title: 'Delete Alice?', label: 'Delete', action },
  });
  await flushPromises();

  const sheet = document.querySelector('[data-vaul-drawer]')!;
  const [cancel, confirm] = sheet.querySelectorAll('button');
  expect(confirm!.textContent).toContain('Delete');
  expect(action).not.toHaveBeenCalled();
  confirm!.click();
  expect(action).toHaveBeenCalledOnce();

  cancel!.click();
  await mounted.setProps({ open: false, title: 'Delete ?' });
  expect(mounted.emitted('update:open')).toEqual([[false]]);
  expect(sheet.textContent).toContain('Delete Alice?');
});
