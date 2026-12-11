import { mountSuspended } from '@nuxt/test-utils/runtime';
import { describe, expect, it } from 'vitest';
import VisitThumbnails from '~/components/VisitThumbnails.vue';

const sources = async (props: InstanceType<typeof VisitThumbnails>['$props']) =>
  (await mountSuspended(VisitThumbnails, { props })).findAll('img').map(image => image.attributes('src'));

describe('visit thumbnails', () => {
  it('shows one bird of each species, four at most', async () => {
    expect(await sources({ covers: ['a', 'b', null, 'c', 'd', 'e'] })).toEqual(
      ['a', 'b', 'c', 'd'].map(id => `/api/detections/${id}/crop.jpg`),
    );
  });

  it('falls back on the visit’s own image, and asks a shared link for its images', async () => {
    expect(await sources({ covers: [null], fallback: 'v' })).toEqual(['/api/detections/v/crop.jpg']);
    expect(await sources({ covers: ['a', 'b'], base: '/api/public/token' })).toEqual([
      '/api/public/token/detections/a/crop.jpg',
      '/api/public/token/detections/b/crop.jpg',
    ]);
  });
});
