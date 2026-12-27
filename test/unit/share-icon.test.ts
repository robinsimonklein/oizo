import { describe, expect, it } from 'vitest';
import { shareIcon } from '../../app/utils/share-icon';

describe('share icon', () => {
  it('is the box with an arrow on Apple devices', () => {
    expect(shareIcon('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)')).toBe('i-ph-export');
    expect(shareIcon('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('i-ph-export');
  });

  it('is the linked dots elsewhere', () => {
    expect(shareIcon('Mozilla/5.0 (Linux; Android 16; Pixel 9)')).toBe('i-ph-share-network');
    expect(shareIcon('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('i-ph-share-network');
  });
});
