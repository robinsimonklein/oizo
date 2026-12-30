import { mockNuxtImport, mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime';
import { flushPromises } from '@vue/test-utils';
import { readBody } from 'h3';
import { afterEach, expect, it, vi } from 'vitest';
import InaturalistModal from '~/components/InaturalistModal.vue';

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
mockNuxtImport('useToast', () => () => ({ add: toast }));

const FEEDERS = { id: 13915, title: 'Bird Feeders' };
const GARDENS = { id: 2, title: 'Garden birds' };
const window_ = (sent: InaturalistProject[] | null, bird = {}) => ({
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
      confirmed: true,
      lookalikes: [] as string[],
      heard: false,
      ...bird,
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
registerEndpoint('/api/visits/7/inaturalist/1/taxa', () => []);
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
  expect(posted).toHaveBeenCalledWith({ rank: 'species', sound: false, projects: [FEEDERS, GARDENS] });
  expect(toast).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ title: expect.stringContaining('Garden birds'), color: 'warning' }),
  );
  // Sent: the page takes over, and the window closes.
  expect(mounted.emitted('sent')).toHaveLength(1);
  expect(mounted.emitted('update:species')).toEqual([[undefined]]);
});

it('opens a bird nobody confirmed on its genus, and sends it with a note and the photos chosen', async () => {
  const UNSURE = {
    coverId: 'a',
    coverBox: [0.4, 0.4, 0.2, 0.2],
    confirmed: false,
    scientificName: 'Poecile montanus',
    lookalikes: ['Willow tit', 'Marsh tit'],
  };
  registerEndpoint('/api/visits/8/inaturalist', () => window_(null, UNSURE));
  registerEndpoint('/api/visits/8/inaturalist/1/taxa', () => [
    { rank: 'genus', id: 144351, name: 'Poecile', commonName: null },
    { rank: 'family', id: 13547, name: 'Paridae', commonName: 'Tits' },
  ]);
  registerEndpoint('/api/visits/8/inaturalist/1/photos', () => [1000, 2000]);
  registerEndpoint('/api/visits/8/inaturalist/1', {
    method: 'POST',
    handler: async event => {
      posted(await readBody(event));
      return { ...window_([]), sound: null, refusedBy: [] };
    },
  });
  posted.mockClear();
  toast.mockClear();
  mounted = await mountSuspended(InaturalistModal, { props: { visitId: 8 } });
  await mounted.setProps({ species: { id: 1 } as VisitSpecies });
  const row = (label: string) => document.querySelector<HTMLElement>(`[data-option="${label}"]`)!;
  await vi.waitFor(() => expect(row('Identification')?.textContent).toContain('Family Paridae'));
  expect(row('Identification').querySelector('button')!.textContent).toContain('Genus Poecile');
  expect(row('Identification').querySelector('button')!.textContent).toContain('Willow tit, Marsh tit');
  // The species waits for a person to confirm it.
  expect(row('Identification').querySelector<HTMLButtonElement>('[role="radio"]')!.disabled).toBe(true);

  row('Note').querySelector('button')!.click();
  await vi.waitFor(() => expect(row('Note').querySelector('textarea')).toBeTruthy());
  const note = row('Note').querySelector('textarea')!;
  note.value = 'Marsh or willow?';
  note.dispatchEvent(new Event('input'));

  // Another moment of the video, instead of the bird in its surroundings.
  document.querySelector<HTMLElement>('[data-choose-photos]')!.click();
  await vi.waitFor(() => expect(document.querySelectorAll('[aria-label="Image from the video"]')).toHaveLength(2));
  document.querySelector<HTMLElement>('[aria-label="In its surroundings"]')!.click();
  await vi.waitFor(() => expect(document.querySelectorAll('[aria-pressed="true"]')).toHaveLength(1));
  document.querySelectorAll<HTMLElement>('[aria-label="Image from the video"]')[1]!.click();
  await vi.waitFor(() => expect(document.querySelectorAll('[aria-pressed="true"]')).toHaveLength(2));
  document.querySelector<HTMLElement>('[data-keep]')!.click();
  await vi.waitFor(() => expect(document.querySelector('[data-send]')).toBeTruthy());

  document.querySelector<HTMLElement>('[data-send]')!.click();
  await vi.waitFor(() => expect(posted).toHaveBeenCalled());
  expect(posted).toHaveBeenCalledWith({
    rank: 'genus',
    note: 'Marsh or willow?',
    photos: ['close', 2000],
    sound: false,
    projects: [FEEDERS, GARDENS],
  });
});

it('sends the passage of the sound that was chosen, attached once moved', async () => {
  registerEndpoint('/api/visits/9/inaturalist', () => window_(null, { coverId: 'a' }));
  registerEndpoint('/api/visits/9/inaturalist/1/taxa', () => []);
  registerEndpoint('/api/visits/9/inaturalist/1/sound', () => ({ duration: 12, passage: { start: 0, end: 12 } }));
  registerEndpoint('/api/visits/9/sound', () => ({ spectrogram: null, listened: true, heard: [], trial: null }));
  registerEndpoint('/api/visits/9/inaturalist/1', {
    method: 'POST',
    handler: async event => {
      posted(await readBody(event));
      return { ...window_([]), sound: 'sent', refusedBy: [] };
    },
  });
  posted.mockClear();
  mounted = await mountSuspended(InaturalistModal, { props: { visitId: 9 } });
  await mounted.setProps({ species: { id: 1 } as VisitSpecies });
  const row = () => document.querySelector<HTMLElement>('[data-option="Sound"]')!;
  await vi.waitFor(() => expect(row()?.textContent).toContain('Not attached'));
  row().querySelector('button')!.click();
  await vi.waitFor(() => expect(row().querySelector('[data-edge="start"]')).toBeTruthy());

  row()
    .querySelector('[data-edge="start"]')!
    .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  await vi.waitFor(() => expect(row().textContent).toContain('11.8 sec'));
  document.querySelector<HTMLElement>('[data-send]')!.click();
  await vi.waitFor(() => expect(posted).toHaveBeenCalled());
  expect(posted.mock.calls[0]![0]).toMatchObject({ sound: { start: 0.2, end: 12 } });
});
