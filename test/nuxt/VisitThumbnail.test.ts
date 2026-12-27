import { mountSuspended } from '@nuxt/test-utils/runtime';
import { describe, expect, it } from 'vitest';
import VisitThumbnail from '~/components/VisitThumbnail.vue';

describe('visit thumbnail', () => {
  it('shows the bird up close, or in its surroundings on a card', async () => {
    const square = await mountSuspended(VisitThumbnail, { props: { detectionId: 'a' } });
    expect(square.find('img').attributes('src')).toBe('/api/detections/a/crop.jpg?w=320&f=webp');

    const card = await mountSuspended(VisitThumbnail, { props: { detectionId: 'a', scene: true } });
    expect(card.find('img').attributes('src')).toBe('/api/detections/a/scene.webp');
  });

  it('falls back on the crop, then on Frigate’s thumbnail, then on an icon', async () => {
    const card = await mountSuspended(VisitThumbnail, { props: { detectionId: 'a', scene: true } });
    await card.find('img').trigger('error');
    expect(card.find('img').attributes('src')).toBe('/api/detections/a/crop.jpg?w=320&f=webp');
    await card.find('img').trigger('error');
    expect(card.find('img').attributes('src')).toBe('/api/detections/a/thumbnail.webp');
    await card.find('img').trigger('error');
    expect(card.find('img').exists()).toBe(false);
  });
});
