/** The image model: the ones that can be had, the one installed, a download in progress. */
export const useImageModel = () => useFetch<ModelState>('/api/model', { key: 'model', server: false });

/** The same for the model that listens to the sound of visits. */
export const useSoundModel = () => useFetch<SoundModelState>('/api/sound-model', { key: 'sound-model', server: false });
