import { dateRange, DateStr, diffDays, isValidDate } from './dates';

export const MAX_TRIP_DAYS = 366;

export type DayEntry = {
  date: DateStr;
  /** 何日目（1始まり）。旅行期間外なら null */
  dayNumber: number | null;
  outOfRange: boolean;
};

/**
 * 旅行期間の日別ページ一覧。期間外の日付に思い出や感想が残っている場合は、
 * 削除せず「期間外」として一覧に含める（日程変更で黙って消さないため）。
 */
export function buildDayList(start: DateStr, end: DateStr, datesWithContent: Iterable<DateStr>): DayEntry[] {
  const inRange = dateRange(start, end);
  const set = new Set(inRange);
  const entries: DayEntry[] = inRange.map((date, i) => ({ date, dayNumber: i + 1, outOfRange: false }));
  const extra = new Set<DateStr>();
  for (const d of datesWithContent) if (!set.has(d)) extra.add(d);
  for (const d of extra) entries.push({ date: d, dayNumber: null, outOfRange: true });
  return entries.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function dayNumberOf(start: DateStr, end: DateStr, date: DateStr): number | null {
  const n = diffDays(start, date);
  if (n < 0 || date > end) return null;
  return n + 1;
}

export type TripDatesError = string | null;

export function validateTripDates(start: string, end: string): TripDatesError {
  if (!isValidDate(start) || !isValidDate(end)) return '日付が正しくありません';
  if (end < start) return '終了日は開始日以降にしてください';
  if (diffDays(start, end) + 1 > MAX_TRIP_DAYS) return `旅行期間は${MAX_TRIP_DAYS}日以内にしてください`;
  return null;
}

/** 新しい期間で期間外になる思い出の件数（日程変更時の確認用） */
export function countOutOfRange(newStart: DateStr, newEnd: DateStr, memoryDates: readonly DateStr[]): number {
  return memoryDates.filter((d) => d < newStart || d > newEnd).length;
}
