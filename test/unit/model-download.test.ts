import { existsSync, rmSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { uploadedModelPath } from '../../server/utils/classifier';
import { translator } from '../../server/utils/i18n';
import {
  installedModelVersion,
  MODEL_SOURCE,
  modelDownload,
  startModelDownload,
} from '../../server/utils/model-download';

const settle = () => vi.waitFor(() => expect(modelDownload().status).not.toBe('downloading'));

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(uploadedModelPath(), { force: true });
});

describe('téléchargement du modèle', () => {
  it('refuse un fichier dont l’empreinte ne correspond pas, sans rien laisser derrière', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array([1, 2, 3]))),
    );
    startModelDownload();
    expect(modelDownload().status).toBe('downloading');
    await settle();

    expect(modelDownload(translator('fr'))).toEqual({ status: 'failed', error: expect.stringContaining('empreinte') });
    expect(modelDownload()).toEqual({ status: 'failed', error: expect.stringContaining('checksum') });
    expect(existsSync(uploadedModelPath())).toBe(false);
    expect(existsSync(`${uploadedModelPath()}.download`)).toBe(false);
    expect(installedModelVersion()).toBeNull();
  });

  it('signale un serveur qui ne trouve pas le fichier', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Not Found', { status: 404 })),
    );
    startModelDownload();
    await settle();
    expect(modelDownload(translator('fr'))).toEqual({ status: 'failed', error: 'le serveur répond 404' });
    expect(modelDownload()).toEqual({ status: 'failed', error: 'the server answered 404' });
  });

  it('va chercher la version annoncée', async () => {
    const fetch = vi.fn(async () => new Response('Not Found', { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    startModelDownload();
    await settle();
    expect(fetch).toHaveBeenCalledWith(MODEL_SOURCE.url, expect.anything());
  });
});
