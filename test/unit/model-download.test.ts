import { existsSync, rmSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { uploadedModelPath } from '../../server/utils/classifier';
import type { ModelTier } from '../../shared/utils/model';
import { translator } from '../../server/utils/i18n';
import { MODEL_CATALOG } from '../../server/utils/model-catalog';
import {
  installedModelVersion,
  modelState,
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

    expect(modelDownload(translator('fr'))).toEqual({
      status: 'failed',
      tier: 'default',
      error: expect.stringContaining('empreinte'),
    });
    expect(modelDownload()).toEqual({ status: 'failed', tier: 'default', error: expect.stringContaining('checksum') });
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
    expect(modelDownload(translator('fr'))).toEqual({
      status: 'failed',
      tier: 'default',
      error: 'le serveur répond 404',
    });
    expect(modelDownload()).toEqual({ status: 'failed', tier: 'default', error: 'the server answered 404' });
  });

  it('va chercher la version annoncée', async () => {
    const fetch = vi.fn(async () => new Response('Not Found', { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    startModelDownload();
    await settle();
    expect(fetch).toHaveBeenCalledWith(MODEL_CATALOG.find(model => model.tier === 'default')!.url, expect.anything());
  });

  it('annonce le modèle choisi et l’état de chacun', () => {
    const state = modelState();
    expect(state.selected).toBe('default');
    expect(state.models.map(model => model.tier)).toContain('default');
    expect(state.models.every(model => model.size > 0)).toBe(true);
  });

  it('ne télécharge pas un modèle qui n’est pas publié', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    startModelDownload('unknown' as ModelTier);
    expect(modelDownload().status).not.toBe('downloading');
    expect(fetch).not.toHaveBeenCalled();
  });
});
