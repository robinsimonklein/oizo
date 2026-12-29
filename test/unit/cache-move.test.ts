import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { moveOldCache } from '../../server/utils/cache-move';

const dirs = vi.hoisted(() => ({ data: '', cache: '' }));
vi.mock('../../server/utils/dirs', () => ({ dataDir: () => dirs.data, cacheDir: () => dirs.cache }));

const put = (path: string, content = path) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
};

beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), 'oizo-cache-'));
  dirs.data = join(root, 'data');
  dirs.cache = join(root, 'cache');
  put(join(dirs.data, 'db.sqlite'));
  put(join(dirs.data, 'cache/models/birds-europe.onnx'), 'model');
  put(join(dirs.data, 'cache/nitro/images/a.webp'), 'image');
});

describe('cache moved out of the data volume', () => {
  it('moves everything, once, and leaves the rest of the data', () => {
    expect(moveOldCache().sort()).toEqual(['models', 'nitro']);
    expect(readFileSync(join(dirs.cache, 'models/birds-europe.onnx'), 'utf8')).toBe('model');
    expect(readFileSync(join(dirs.cache, 'nitro/images/a.webp'), 'utf8')).toBe('image');
    expect(existsSync(join(dirs.data, 'cache'))).toBe(false);
    expect(existsSync(join(dirs.data, 'db.sqlite'))).toBe(true);
    expect(moveOldCache()).toEqual([]);
  });

  it('leaves alone, in both places, what the new cache already has', () => {
    put(join(dirs.cache, 'models/birds-europe.onnx'), 'newer');
    expect(moveOldCache()).toEqual(['nitro']);
    expect(readFileSync(join(dirs.cache, 'models/birds-europe.onnx'), 'utf8')).toBe('newer');
    expect(existsSync(join(dirs.data, 'cache/models/birds-europe.onnx'))).toBe(true);
  });

  it('starts an interrupted folder again', () => {
    put(join(dirs.cache, 'models.moving/birds-europe.onnx'), 'mod');
    moveOldCache();
    expect(readFileSync(join(dirs.cache, 'models/birds-europe.onnx'), 'utf8')).toBe('model');
    expect(existsSync(join(dirs.cache, 'models.moving'))).toBe(false);
  });

  it.each(['cache', 'cache/deeper'])('does nothing when the cache is still in the data volume (%s)', path => {
    dirs.cache = join(dirs.data, path);
    expect(moveOldCache()).toEqual([]);
    expect(existsSync(join(dirs.data, 'cache/models/birds-europe.onnx'))).toBe(true);
  });
});
