import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { uploadedModelPath } from '../../server/utils/classifier';
import type { ModelId } from '../../shared/utils/model';
import { translator } from '../../server/utils/i18n';
import { MODEL_CATALOG } from '../../server/utils/model-catalog';
import {
  installedModelVersion,
  modelState,
  modelDownload,
  recordModelVersion,
  startModelDownload,
  uninstallModel,
} from '../../server/utils/model-download';

const settle = () => vi.waitFor(() => expect(modelDownload().status).not.toBe('downloading'));

const install = (id: ModelId) => {
  mkdirSync(dirname(uploadedModelPath(id)), { recursive: true });
  writeFileSync(uploadedModelPath(id), 'model');
  recordModelVersion(id, MODEL_CATALOG.find(model => model.id === id)!.version);
};

afterEach(() => {
  vi.unstubAllGlobals();
  for (const { id } of MODEL_CATALOG) {
    rmSync(uploadedModelPath(id), { force: true });
    recordModelVersion(id, null);
  }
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
      model: 'default',
      error: expect.stringContaining('empreinte'),
    });
    expect(modelDownload()).toEqual({ status: 'failed', model: 'default', error: expect.stringContaining('checksum') });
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
      model: 'default',
      error: 'le serveur répond 404',
    });
    expect(modelDownload()).toEqual({ status: 'failed', model: 'default', error: 'the server answered 404' });
  });

  it('va chercher la version annoncée', async () => {
    const fetch = vi.fn(async () => new Response('Not Found', { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    startModelDownload();
    await settle();
    expect(fetch).toHaveBeenCalledWith(MODEL_CATALOG.find(model => model.id === 'default')!.url, expect.anything());
  });

  it('annonce le modèle choisi et l’état de chacun', () => {
    const state = modelState();
    expect(state.selected).toBe('default');
    expect(state.models.map(model => model.id)).toContain('default');
    expect(state.models.every(model => model.size > 0)).toBe(true);
  });

  it('range chaque modèle publié dans une région et un niveau', () => {
    const models = modelState().models;
    expect(models.filter(model => model.region === 'europe').map(model => model.tier)).toEqual([
      'light',
      'default',
      'accurate',
    ]);
    expect(models.filter(model => model.region === 'world').map(model => model.id)).toEqual([
      'world',
      'world-accurate',
    ]);
  });

  it('ne télécharge pas un modèle qui n’est pas publié', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    startModelDownload('unknown' as ModelId);
    expect(modelDownload().status).not.toBe('downloading');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('désinstalle un modèle qui n’est ni utilisé ni le dernier', () => {
    install('default');
    install('light');
    expect(modelState().models.find(model => model.id === 'light')?.removable).toBe(true);

    uninstallModel('light');
    expect(existsSync(uploadedModelPath('light'))).toBe(false);
    expect(installedModelVersion('light')).toBeNull();
    expect(installedModelVersion('default')).not.toBeNull();
  });

  it('garde le modèle utilisé et le dernier modèle installé', () => {
    install('default');
    expect(() => uninstallModel('default')).toThrow(/only installed|in use/);

    install('light');
    expect(() => uninstallModel('default')).toThrow(/in use/);
    expect(modelState().models.find(model => model.id === 'default')?.removable).toBe(false);
    expect(existsSync(uploadedModelPath('default'))).toBe(true);
  });

  it('refuse un modèle qui n’est pas installé', () => {
    install('default');
    expect(() => uninstallModel('light')).toThrow(/not installed/);
  });
});
