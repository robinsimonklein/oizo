/**
 * The formatting functions of `shared/utils/format.ts` bound to the interface language: dates, numbers, durations and
 * sizes follow the locale the person chose. Dates and times shown as such are rendered by `NuxtTime` (`TimeOfDay`,
 * `ShortDay`, `DayLabel`), which follows the browser's time zone with no hydration mismatch. Call it in `setup`; the
 * functions stay reactive to a language change.
 */
export const useFormat = () => {
  const { locale } = useI18n();
  const t = useTranslate();

  return {
    /** The language's `Intl` tag, for `NuxtTime`. */
    intlLocale: computed(() => INTL_LOCALES[locale.value]),
    formatDate: (date: string | Date, options?: { weekday?: boolean }) => formatDate(locale.value, date, options),
    formatShortDay: (date: string | Date) => formatShortDay(locale.value, date),
    formatDayRange: (from: string | Date, to: string | Date) => formatDayRange(locale.value, from, to),
    formatMonth: (date: string | Date) => formatMonth(locale.value, date),
    monthNames: () => monthNames(locale.value),
    formatTime: (date: string | Date) => formatTime(locale.value, date),
    formatDuration: (from: string | Date, to: string | Date) => formatDuration(locale.value, from, to),
    formatPresence: (milliseconds: number) => formatPresence(locale.value, milliseconds),
    formatGap: (minutes: number) => formatGap(locale.value, minutes),
    formatShortGap: (minutes: number) => formatShortGap(locale.value, minutes),
    formatUptime: (seconds: number) => formatUptime(locale.value, seconds),
    formatBytes: (bytes: number) => formatBytes(locale.value, bytes),
    formatNumber: (value: number, digits = 0) => formatNumber(locale.value, value, digits),
    formatPercent: (ratio: number) => formatPercent(locale.value, ratio),
    formatChange: (ratio: number) => formatChange(locale.value, ratio),
    formatTemperature: (temperature: number) => formatTemperature(locale.value, temperature),
    formatWind: (kilometersPerHour: number) => formatWind(locale.value, kilometersPerHour),
    formatLength: (centimeters: number, digits = 0) => formatLength(locale.value, centimeters, digits),
    formatMass: (grams: number) => formatMass(locale.value, grams),
    formatRainfall: (millimeters: number) => formatRainfall(locale.value, millimeters),
    formatHour: (hour: number) => formatHour(t, hour),
    formatClock: (minutes: number) => formatClock(t, minutes),
    formatDegrees: (temperature: number) => formatDegrees(locale.value, temperature),
    lowercase: (text: string) => lowercase(locale.value, text),
    formatList: (items: string[]) => formatList(locale.value, items),
    compareNames: (a: string, b: string) => compareNames(locale.value)(a, b),
    temperatureBandLabel: (index: number) => temperatureBandLabel(locale.value, index),
    sunMomentLabel: (moment: SunMoment) => sunMomentLabel(locale.value, t, moment),
    sunriseGapLabel: (minutes: number) => sunriseGapLabel(locale.value, t, minutes),
    dayHeadline: (summary: Parameters<typeof dayHeadline>[0]) => dayHeadline(summary, t),
  };
};
