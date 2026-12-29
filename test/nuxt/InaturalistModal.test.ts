import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime';
import { flushPromises } from '@vue/test-utils';
import { readBody } from 'h3';
import { afterEach, expect, it, vi } from 'vitest';
import InaturalistModal from '~/components/InaturalistModal.vue';

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
mockNuxtImport('useToast', () => () => ({ add: toast }));

const FEEDERS = { id: 13915, title: 'Bird Feeders' };
const GARDENS = { id: 2, title: 'Garden birds' };
const window_ = (sent: InaturalistProject[] | null) => ({
  connected: true,
  login: 'gardener',
  geoprivacy: 'obscured',
  projects: [FEEDERS, GARDENS],
  placed: true,
  species: [
    {
      id: 1,
      name: 'Great tit',
      scientificName: 'Parus major',
      coverId: null,
      coverBox: null,
      blocker: null,
      sound: null,
      sent: sent && {
        observationId: 42,
        url: 'https://example.org/42',
        sentAt: '2026-12-08T10:00:00Z',
        projects: sent,
      },
    },
  ],
});
const posted = vi.fn();
registerEndpoint('/api/visits/7/inaturalist', () => window_(null));
registerEndpoint('/api/integrations/inaturalist/projects', () => [FEEDERS, GARDENS]);
registerEndpoint('/api/visits/7/inaturalist/1', {
  method: 'POST',
  handler: async event => {
    posted(await readBody(event));
    return { ...window_([FEEDERS]), sound: null, refusedBy: [GARDENS] };
  },
});

let mounted: Awaited<ReturnType<typeof mountSuspended>> | undefined;
afterEach(() => mounted?.unmount());

it('sends into the default projects, and names the one that refused the observation', async () => {
  mounted = await mountSuspended(InaturalistModal, { props: { visitId: 7 } });
  await mounted.setProps({ species: { id: 1 } as VisitSpecies });
  await vi.waitFor(() => expect(document.body.textContent).toContain('Garden birds'));
  expect(document.body.textContent).toContain('Bird Feeders');

  [...document.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Send')!.click();
  await vi.waitFor(() => expect(toast).toHaveBeenCalled());
  await flushPromises();
  expect(posted).toHaveBeenCalledWith({ sound: false, projects: [FEEDERS, GARDENS] });
  expect(toast).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ title: expect.stringContaining('Garden birds'), color: 'warning' }),
  );
  // Sent: the page takes over, and the window closes.
  expect(mounted.emitted('sent')).toHaveLength(1);
  expect(mounted.emitted('update:species')).toEqual([[undefined]]);
});
