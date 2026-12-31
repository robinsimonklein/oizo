import type { Reserve } from '~~/shared/utils/reserve';

type Camera = {
  id: number;
  siteId: number;
  site: string;
  online: boolean | null;
  obstruction: Obstruction | null;
  reserve: Reserve | null;
};

/**
 * The cameras, most recently active first, and whether each gives images and sees clearly: followed live. Their order
 * stays the one found when the page opened, so that the camera shown does not change while it is watched.
 */
export const useCameras = () => {
  const known = useNuxtData<Camera[]>('cameras').data;
  // Kept in the server's order, for the next opening.
  const kept = useKept<Camera[]>('cameras');
  const {
    data: cameras,
    status,
    refresh,
  } = useFetch<Camera[]>('/api/cameras', {
    key: 'cameras',
    server: false,
    // Which cameras there are, as last known. Not whether they see anything right now: only the server can tell.
    default: () => kept.value?.map(camera => ({ ...camera, online: null, obstruction: null })) ?? [],
    transform: cameras => {
      kept.value = cameras;
      const order = new Map(known.value?.map(({ id }, index) => [id, index]));
      const rank = ({ id }: Camera) => order.get(id) ?? order.size;
      return cameras.toSorted((a, b) => rank(a) - rank(b));
    },
  });
  const loaded = useLoaded(status);
  // Several components may follow them: one request is enough.
  useEvents(['cameras'], () => refresh({ dedupe: 'defer' }));
  return { cameras, loaded: computed(() => loaded.value || cameras.value.length > 0) };
};
