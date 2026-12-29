/** The one panel of a page that is open, by name: `closePanel` is its `@update:open`. */
export const usePanel = <Name extends string>() => {
  const panel = ref<Name>();
  const closePanel = (open: boolean) => {
    if (!open) panel.value = undefined;
  };
  return { panel, closePanel };
};
