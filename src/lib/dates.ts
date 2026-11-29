/**
 * 日付・時刻はすべて「現地の壁時計の値」を文字列で扱う。
 *  - 日付: 'YYYY-MM-DD'
 *  - 時刻: 'HH:mm'
 *  - 日時: 'YYYY-MM-DDTHH:mm:ss'（タイムゾーンなし）
 *
 * 端末のタイムゾーンで Date を解釈すると、海外で撮った写真の時刻や所属日が
 * 帰国後に変わってしまうため、計算は UTC 基準の Date だけで行う。
 */

export type DateStr = string; // YYYY-MM-DD
export type TimeStr = string; // HH:mm
export type LocalDateTimeStr = string; // YYYY-MM-DDTHH:mm:ss

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{2}):(\d{2})$/;
const LDT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/;

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function isValidDate(s: unknown): s is DateStr {
  if (typeof s !== 'string') return false;
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function isValidTime(s: unknown): s is TimeStr {
  if (typeof s !== 'string') return false;
  const m = TIME_RE.exec(s);
  return !!m && +m[1] < 24 && +m[2] < 60;
}

export function isValidLocalDateTime(s: unknown): s is LocalDateTimeStr {
  if (typeof s !== 'string') return false;
  const m = LDT_RE.exec(s);
  if (!m) return false;
  return isValidDate(`${m[1]}-${m[2]}-${m[3]}`) && +m[4] < 24 && +m[5] < 60 && +m[6] < 60;
}

function toUtcMs(d: DateStr): number {
  const m = DATE_RE.exec(d)!;
  return Date.UTC(+m[1], +m[2] - 1, +m[3]);
}

function fromUtcMs(ms: number): DateStr {
  const dt = new Date(ms);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

const DAY_MS = 86400000;

export function addDays(d: DateStr, n: number): DateStr {
  return fromUtcMs(toUtcMs(d) + n * DAY_MS);
}

/** b - a（日数） */
export function diffDays(a: DateStr, b: DateStr): number {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / DAY_MS);
}

export function dateRange(start: DateStr, end: DateStr): DateStr[] {
  const n = diffDays(start, end);
  const out: DateStr[] = [];
  for (let i = 0; i <= n; i++) out.push(addDays(start, i));
  return out;
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

export function weekdayJa(d: DateStr): string {
  return WEEKDAYS[new Date(toUtcMs(d)).getUTCDay()];
}

/** 例: 2025年6月3日（火） */
export function formatDateJa(d: DateStr, withYear = true): string {
  const m = DATE_RE.exec(d);
  if (!m) return d;
  const body = `${+m[2]}月${+m[3]}日（${weekdayJa(d)}）`;
  return withYear ? `${m[1]}年${body}` : body;
}

/** 例: 2025/6/3（火） — 入力欄など幅の狭い場所用 */
export function formatDateCompact(d: DateStr): string {
  const m = DATE_RE.exec(d);
  return m ? `${m[1]}/${+m[2]}/${+m[3]}（${weekdayJa(d)}）` : d;
}

/** 例: 6/3 */
export function formatDateShort(d: DateStr): string {
  const m = DATE_RE.exec(d);
  return m ? `${+m[2]}/${+m[3]}` : d;
}

export function splitLocalDateTime(s: LocalDateTimeStr): { date: DateStr; time: TimeStr; seconds: string } {
  return { date: s.slice(0, 10), time: s.slice(11, 16), seconds: s.slice(17, 19) };
}

export function joinLocalDateTime(date: DateStr, time: TimeStr, seconds = '00'): LocalDateTimeStr {
  return `${date}T${time}:${seconds}`;
}

/**
 * 端末ローカルの「今日」。旅行作成時の初期値など、現在の端末時刻が意味を持つ場面だけで使う。
 */
export function todayLocal(now: Date = new Date()): DateStr {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * DateTimePicker との変換。ピッカーには timeZoneName="UTC" を渡し、
 * 壁時計の各成分を UTC の Date として受け渡す。端末のタイムゾーンや夏時間の影響を受けない。
 */
export const PICKER_TIME_ZONE = 'UTC';

export function wallClockToPickerDate(date: DateStr, time: TimeStr | null): Date {
  const m = DATE_RE.exec(date)!;
  const [h, mi] = time && isValidTime(time) ? time.split(':').map(Number) : [12, 0];
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], h, mi, 0, 0));
}

export function pickerDateToDate(d: Date): DateStr {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function pickerDateToTime(d: Date): TimeStr {
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}
