// Seasonal normals: how the temperature of a day compares with what is usual on the site at that date. The normal of a
// calendar day is the mean daily temperature of 1991–2020 around it (see `server/utils/climate-normal.ts`).

/** The reference period of the normals. */
export const NORMAL_PERIOD = { from: 1991, to: 2020 };

/** A calendar day as month × 100 + day, in the local time zone: 101 for 1 January, 1231 for 31 December. */
export const calendarDay = (date: Date) => (date.getMonth() + 1) * 100 + date.getDate();

/** The normal of a site, by calendar day. */
export type ClimateNormal = { siteId: number; day: number; temperature: number };

/** Below this gap (°C), a day is said to be close to normal. */
export const NEAR_NORMAL = 1;

/** Beyond this gap (°C), a day is much colder or milder than normal. */
export const FAR_FROM_NORMAL = 5;

/** Bands of gap to normal, in °C: much colder, colder, close to normal, warmer, much warmer. */
export const ANOMALY_BANDS = [
  { min: -Infinity, max: -FAR_FROM_NORMAL },
  { min: -FAR_FROM_NORMAL, max: -NEAR_NORMAL },
  { min: -NEAR_NORMAL, max: NEAR_NORMAL },
  { min: NEAR_NORMAL, max: FAR_FROM_NORMAL },
  { min: FAR_FROM_NORMAL, max: Infinity },
] as const;
export const ANOMALY_BAND_KEYS = ['muchColder', 'colder', 'near', 'warmer', 'muchWarmer'] as const;
export type AnomalyBand = (typeof ANOMALY_BAND_KEYS)[number];
export const anomalyBand = (gap: number): AnomalyBand =>
  ANOMALY_BAND_KEYS[ANOMALY_BANDS.findIndex(({ max }) => gap < max)]!;

/** Where a gap stands: the label of each is `weather.normal.<kind>`. */
export const anomalyKind = (gap: number) => (gap <= -NEAR_NORMAL ? 'below' : gap >= NEAR_NORMAL ? 'above' : 'near');

/** A day compared with its normal: its mean temperature (the forecast included for the hours to come), in °C. */
export type DayNormal = { temperature: number; normal: number };
