/**
 * What can be done to a visit from its page: keeping it, merging and splitting, naming its birds, setting them aside.
 * Each tells the server, then brings the page and the list alongside up to date, or follows the birds to the visit
 * they ended up in.
 */
export const useVisitEditing = (visit: Ref<VisitDetail | undefined>, refresh: () => Promise<unknown>) => {
  const t = useTranslate();

  // A bird corrected may join a neighboring visit of its species: follow it there.
  const followBirds = async (visitId: number | null) => {
    if (visitId !== null && visitId !== visit.value!.id) {
      await refreshNuxtData('visits');
      await navigateTo(`/visits/${visitId}`, { replace: true });
    } else await onReviewed();
  };

  // The list alongside must follow the correction.
  const onReviewed = async () => {
    await Promise.all([refresh(), refreshNuxtData('visits')]);
  };

  const toast = useToast();
  const fail = (failure: unknown) => {
    toast.add({ title: errorText(failure) ?? t('common.error'), color: 'error' });
  };

  const toggleFavorite = async () => {
    try {
      await $fetch(`/api/visits/${visit.value!.id}/favorite`, {
        method: 'PUT',
        body: { favorite: !visit.value!.favorite },
      });
      await onReviewed();
    } catch (failure) {
      fail(failure);
    }
  };

  // Merge with a neighboring visit: the result keeps the address of the oldest one.
  const merge = async (otherId: number, keepCurrent: boolean) => {
    const [into, other] = keepCurrent ? [visit.value!.id, otherId] : [otherId, visit.value!.id];
    try {
      await $fetch(`/api/visits/${into}/merge`, { method: 'POST', body: { otherId: other } });
      await refreshNuxtData('visits');
      if (keepCurrent) await refresh();
      else await navigateTo(`/visits/${into}`, { replace: true });
    } catch (failure) {
      fail(failure);
    }
  };

  const split = async (detectionId: string) => {
    try {
      await $fetch(`/api/visits/${visit.value!.id}/split`, { method: 'POST', body: { detectionId } });
      await onReviewed();
      toast.add({ title: t('visit.splitDone'), color: 'success' });
    } catch (failure) {
      fail(failure);
    }
  };

  // One bird's species, set by hand.
  const correcting = ref<string>();
  const saving = ref(false);
  const picking = computed({
    get: () => correcting.value !== undefined && !saving.value,
    set: value => !value && !saving.value && (correcting.value = undefined),
  });
  const correct = async (speciesId: number) => {
    const detectionId = correcting.value;
    if (!detectionId || saving.value) return;
    saving.value = true;
    try {
      const { visitId } = await $fetch<{ visitId: number | null }>(`/api/detections/${detectionId}/species`, {
        method: 'PUT',
        body: { speciesId },
      });
      await followBirds(visitId);
    } catch (failure) {
      fail(failure);
    } finally {
      saving.value = false;
      correcting.value = undefined;
    }
  };

  // "Not a bird" for the birds of one species to review (unnamed for `null`): the rest of the visit stays.
  const dismissGroup = async (from: number | null) => {
    try {
      await $fetch(`/api/visits/${visit.value!.id}/dismiss`, { method: 'POST', body: { from } });
      if (visit.value!.species.length === 1) {
        await refreshNuxtData('visits');
        await navigateTo('/visits', { replace: true });
      } else await onReviewed();
    } catch (failure) {
      fail(failure);
    }
  };

  // Another species for birds whose species was sure, or already set by hand.
  const changing = ref<VisitSpecies>();
  const changingOpen = computed({
    get: () => changing.value !== undefined,
    set: value => !value && (changing.value = undefined),
  });
  const changeSpecies = async (speciesId: number) => {
    await adoptSpecies(changing.value!, speciesId);
  };
  // `then`: what else follows the correction, in the visit the birds are in now, before the page goes there.
  const adoptSpecies = async (group: VisitSpecies, speciesId: number, then?: (_visitId: number) => Promise<void>) => {
    try {
      const { visitId } = await $fetch<{ visitId: number | null }>(`/api/visits/${visit.value!.id}/species`, {
        method: 'PUT',
        body: { speciesId, from: group.id, all: true },
      });
      changing.value = undefined;
      await then?.(visitId ?? visit.value!.id);
      await followBirds(visitId);
    } catch {
      toast.add({ title: t('review.saveFailed'), color: 'error' });
    }
  };

  // The model's species confirmed in one gesture, as a species to review is (see `VisitReview`), or taken back.
  const confirmSpecies = async (group: VisitSpecies) => {
    try {
      await $fetch(`/api/visits/${visit.value!.id}/species`, {
        method: 'PUT',
        body: { speciesId: group.id, from: group.id },
      });
      await onReviewed();
    } catch {
      toast.add({ title: t('review.saveFailed'), color: 'error' });
    }
  };
  const unconfirmSpecies = async (group: VisitSpecies) => {
    try {
      await $fetch(`/api/visits/${visit.value!.id}/species/${group.id}/confirmation`, { method: 'DELETE' });
      await onReviewed();
    } catch {
      toast.add({ title: t('review.saveFailed'), color: 'error' });
    }
  };

  const dismissOpen = ref(false);
  const dismiss = async () => {
    try {
      await $fetch(`/api/visits/${visit.value!.id}/dismiss`, { method: 'POST' });
      dismissOpen.value = false;
      await refreshNuxtData('visits');
      await navigateTo('/visits', { replace: true });
    } catch (failure) {
      fail(failure);
    }
  };

  return {
    followBirds,
    onReviewed,
    toggleFavorite,
    merge,
    split,
    correcting,
    picking,
    correct,
    dismissGroup,
    changing,
    changingOpen,
    changeSpecies,
    adoptSpecies,
    confirmSpecies,
    unconfirmSpecies,
    dismissOpen,
    dismiss,
  };
};
