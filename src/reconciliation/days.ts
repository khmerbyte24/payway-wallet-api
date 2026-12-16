/** PayWay dates are in Cambodian time: UTC+7, without daylight saving. */
const OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;
/** The longest range PayWay accepts in one request. */
const WINDOW_DAYS = 3;

/** Both ends are included, as YYYY-MM-DD. */
export interface DayWindow {
  from: string;
  to: string;
}

export function cambodianDay(date: Date, plusDays = 0): string {
  return new Date(date.getTime() + OFFSET_MS + plusDays * DAY_MS).toISOString().slice(0, 10);
}

export function cambodianHour(date: Date): number {
  return new Date(date.getTime() + OFFSET_MS).getUTCHours();
}

/** The moment a Cambodian day starts. */
export function startOfDay(day: string): Date {
  return new Date(`${day}T00:00:00+07:00`);
}

/** Splits the given number of days, ending with lastDay, into what PayWay accepts. */
export function splitIntoWindows(lastDay: string, days: number): DayWindow[] {
  const last = startOfDay(lastDay);
  return Array.from({ length: Math.ceil(days / WINDOW_DAYS) }, (_, i) => {
    const first = 1 - days + i * WINDOW_DAYS;
    return {
      from: cambodianDay(last, first),
      to: cambodianDay(last, Math.min(first + WINDOW_DAYS - 1, 0)),
    };
  });
}
