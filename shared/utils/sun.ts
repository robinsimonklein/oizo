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

/** How high the sun is at `at`, in degrees: negative below the horizon. */
export const sunAltitude = (at: Date, latitude: number, longitude: number) =>
  (SunCalc.getPosition(at, latitude, longitude).altitude * 180) / Math.PI;

/** The colors the sky's light goes through: CSS variables `--sky-*` of `main.css`. */
type SkyColor = 'night' | 'blue' | 'ember' | 'amber' | 'gold';

// The sky's light by the sun's height, as in a real sky: an ember glow at the horizon under a night blue in twilight,
// amber then gold under a day blue while the sun is low, and gone once it is high. Between the two, a touch of rose
// (`--sky-rose`, share of the middle color), mostly at dawn.
const SKY_LIGHT: { altitude: number; horizon: SkyColor; upper: SkyColor; rose: number; strength: number }[] = [
  { altitude: -12, horizon: 'ember', upper: 'night', rose: 0, strength: 0 },
  { altitude: -6, horizon: 'ember', upper: 'night', rose: 0.5, strength: 0.6 },
  { altitude: -1, horizon: 'amber', upper: 'blue', rose: 0.6, strength: 1 },
  { altitude: 4, horizon: 'gold', upper: 'blue', rose: 0.2, strength: 0.8 },
  { altitude: 10, horizon: 'gold', upper: 'blue', rose: 0, strength: 0 },
];
// Dusk is less rosy than dawn.
const DUSK_ROSE = 0.35;

const mixSky = (from: SkyColor, to: SkyColor, share: number) => {
  const percent = Math.round(share * 100);
  if (from === to || percent === 0) return `var(--sky-${from})`;
  return `color-mix(in oklab, var(--sky-${from}), var(--sky-${to}) ${percent}%)`;
};

/**
 * The light in the sky for a sun `altitude` degrees high, in the morning or the evening, as CSS colors: at the
 * horizon, a little higher, higher up, and how strong it is (0 to 1). Null at night and once the sun is high.
 */
export const skyLight = (altitude: number, morning: boolean) => {
  const next = SKY_LIGHT.findIndex(key => altitude < key.altitude);
  if (next <= 0) return null;
  const from = SKY_LIGHT[next - 1]!;
  const to = SKY_LIGHT[next]!;
  const share = (altitude - from.altitude) / (to.altitude - from.altitude);
  const strength = from.strength + (to.strength - from.strength) * share;
  if (strength <= 0) return null;

  const horizon = mixSky(from.horizon, to.horizon, share);
  const upper = mixSky(from.upper, to.upper, share);
  const halfway = `color-mix(in oklab, ${horizon}, ${upper})`;
  const rose = Math.round((from.rose + (to.rose - from.rose) * share) * (morning ? 1 : DUSK_ROSE) * 100);
  const middle = rose ? `color-mix(in oklab, ${halfway}, var(--sky-rose) ${rose}%)` : halfway;
  return { horizon, middle, upper, strength };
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

/**
 * Places an instant relative to the nearer of the two moments around it: after sunrise until the middle of the day, then
 * before sunset; after sunset until the middle of the night, then before sunrise.
 */
export const sunMoment = (at: Date, latitude: number, longitude: number): SunMoment | null => {
  const day = sunDay(at, latitude, longitude);
  if (!day) return null;
  const { sunrise, sunset } = day;
  const minutes = (from: Date) => Math.round(Math.abs(at.getTime() - from.getTime()) / MINUTE);
  // The day before or after, by the calendar: a day is not always 24 hours long.
  const sunOf = (days: number) => {
    const date = new Date(at);
    date.setDate(date.getDate() + days);
    return sunDay(date, latitude, longitude);
  };

  // At night, the evening's sunset and the morning's sunrise; one of them may be missing on the edge of a polar night.
  const [phase, last, next] =
    at < sunrise
      ? (['night', sunOf(-1)?.sunset, sunrise] as const)
      : at >= sunset
        ? (['night', sunset, sunOf(1)?.sunrise] as const)
        : (['day', sunrise, sunset] as const);
  const [since, until] = phase === 'day' ? (['sunrise', 'sunset'] as const) : (['sunset', 'sunrise'] as const);
  if (last && (!next || minutes(last) <= minutes(next))) {
    return { phase, event: since, relation: 'after', minutes: minutes(last) };
  }
  return { phase, event: until, relation: 'before', minutes: minutes(next!) };
};

/** "25 min after sunrise" ("25 min après le lever du soleil"). */
export const sunMomentLabel = (locale: Locale, t: Translate, { event, relation, minutes }: SunMoment) =>
  t(`sun.${relation}.${event}`, { gap: formatGap(locale, minutes) });

/** "3 min after sunrise" from a gap in minutes, negative before sunrise ("at sunrise" for 0). */
export const sunriseGapLabel = (locale: Locale, t: Translate, minutes: number) =>
  minutes === 0
    ? t('sun.atSunrise')
    : t(`sun.${minutes > 0 ? 'after' : 'before'}.sunrise`, { gap: formatGap(locale, Math.abs(minutes)) });
