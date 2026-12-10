/** Longest period a re-identification goes back over, in days: beyond, Frigate has usually purged the images. */
export const MAX_REIDENTIFY_DAYS = 30;

/** The start of the last `days` days (1 to 30), or `undefined` when the value is not a valid number of days. */
export const reidentifyPeriod = (days: unknown, now = Date.now()) => {
  const value = Number(days);
  if (!Number.isInteger(value) || value < 1 || value > MAX_REIDENTIFY_DAYS) return undefined;
  return new Date(now - value * 24 * 3600_000);
};
