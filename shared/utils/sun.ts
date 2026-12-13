import SunCalc from 'suncalc';
import { formatGap } from './format';
import type { Locale, Translate } from './locale';

// Sunrise and sunset, computed locally (no online service) from the site's position.

export type SunDay = {
  sunrise: Date;
  sunset: Date;
  /** Civil twilight: it is light enough for birds from `dawn` to `dusk`. The sunrise and sunset where there is none. */
  dawn: Date;
  dusk: Date;
};

/** The day containing `date`; null in polar summer or winter, when the sun does not set or rise. */
export const sunDay = (date: Date, latitude: number, longitude: number): SunDay | null => {
  // Local noon: SunCalc takes the day containing the given instant.
  const noon = new Date(date);
  noon.setHours(12, 0, 0, 0);
  const { sunrise, sunset, dawn, dusk } = SunCalc.getTimes(noon, latitude, longitude);
  if (Number.isNaN(sunrise.getTime()) || Number.isNaN(sunset.getTime())) return null;
  return {
    sunrise,
    sunset,
    dawn: Number.isNaN(dawn.getTime()) ? sunrise : dawn,
    dusk: Number.isNaN(dusk.getTime()) ? sunset : dusk,
  };
};

export const isDaylight = (at: Date, latitude: number, longitude: number) => {
  const day = sunDay(at, latitude, longitude);
  return day ? at >= day.sunrise && at < day.sunset : false;
};

const MINUTE = 60 * 1000;

/** A moment relative to the sun: "25 min after sunrise", "1 h 10 before sunset". */
export type SunMoment = {
  phase: 'day' | 'night';
  event: 'sunrise' | 'sunset';
  relation: 'before' | 'after';
  minutes: number;
};

/** Places an instant relative to the sun: the nearest sunrise or sunset in daytime, the last or next one at night. */
export const sunMoment = (at: Date, latitude: number, longitude: number): SunMoment | null => {
  const day = sunDay(at, latitude, longitude);
  if (!day) return null;
  const { sunrise, sunset } = day;
  const minutes = (from: Date) => Math.round(Math.abs(at.getTime() - from.getTime()) / MINUTE);

  if (at < sunrise) return { phase: 'night', event: 'sunrise', relation: 'before', minutes: minutes(sunrise) };
  if (at >= sunset) return { phase: 'night', event: 'sunset', relation: 'after', minutes: minutes(sunset) };
  // In daytime: relative to the nearest moment.
  const fromSunrise = minutes(sunrise);
  const toSunset = minutes(sunset);
  return fromSunrise <= toSunset
    ? { phase: 'day', event: 'sunrise', relation: 'after', minutes: fromSunrise }
    : { phase: 'day', event: 'sunset', relation: 'before', minutes: toSunset };
};

/** "25 min after sunrise" ("25 min après le lever du soleil"). */
export const sunMomentLabel = (locale: Locale, t: Translate, { event, relation, minutes }: SunMoment) =>
  t(`sun.${relation}.${event}`, { gap: formatGap(locale, minutes) });

/** "3 min after sunrise" from a gap in minutes, negative before sunrise ("at sunrise" for 0). */
export const sunriseGapLabel = (locale: Locale, t: Translate, minutes: number) =>
  minutes === 0
    ? t('sun.atSunrise')
    : t(`sun.${minutes > 0 ? 'after' : 'before'}.sunrise`, { gap: formatGap(locale, Math.abs(minutes)) });
