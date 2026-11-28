import { isValidLocalDateTime, LocalDateTimeStr } from './dates';

/**
 * 写真の撮影日時。
 *  - local: 撮影地の壁時計時刻（EXIF の値そのもの。端末のタイムゾーンでは解釈しない）
 *  - offset: '+09:00' 形式。写真に記録がある場合、または GPS の UTC 時刻から確定できた場合のみ
 *  - source:
 *      'exif'   … DateTimeOriginal / DateTimeDigitized から取得
 *      'manual' … ユーザーが手入力・修正
 *    取得できない場合は local=null（＝撮影日時不明）。取り込み日時は決して入れない。
 */
export type TakenAt = {
  local: LocalDateTimeStr | null;
  offset: string | null;
  source: 'exif' | 'manual' | null;
};

export const UNKNOWN_TAKEN_AT: TakenAt = { local: null, offset: null, source: null };

const EXIF_DT_RE = /^(\d{4})[:\-](\d{2})[:\-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/;
const OFFSET_RE = /^([+-])(\d{2}):?(\d{2})$/;

export function parseExifDateTime(v: unknown): LocalDateTimeStr | null {
  if (typeof v !== 'string') return null;
  const m = EXIF_DT_RE.exec(v.trim());
  if (!m) return null;
  // 未設定のカメラは "0000:00:00 00:00:00" を書くことがある
  const s = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? '00'}`;
  return isValidLocalDateTime(s) ? s : null;
}

export function normalizeOffset(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const m = OFFSET_RE.exec(v.trim());
  if (!m) return null;
  const h = +m[2], mi = +m[3];
  if (h > 14 || mi >= 60) return null;
  return `${m[1]}${m[2]}:${m[3]}`;
}

function toUtcMinutes(local: LocalDateTimeStr): number {
  const [d, t] = local.split('T');
  const [y, mo, da] = d.split('-').map(Number);
  const [h, mi, s] = t.split(':').map(Number);
  return Date.UTC(y, mo - 1, da, h, mi, s) / 60000;
}

/**
 * GPSDateStamp / GPSTimeStamp（UTC）と現地時刻の差からオフセットを確定する。
 * 15分単位に丸めて ±14時間以内に収まる場合だけ採用（推測ではなく記録値同士の差）。
 */
function offsetFromGps(local: LocalDateTimeStr, gpsDate: unknown, gpsTime: unknown): string | null {
  if (typeof gpsDate !== 'string') return null;
  const dm = /^(\d{4})[:\-](\d{2})[:\-](\d{2})$/.exec(gpsDate.trim());
  if (!dm) return null;
  let h: number, mi: number, s: number;
  if (typeof gpsTime === 'string') {
    const tm = /^(\d{1,2}):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(gpsTime.trim());
    if (!tm) return null;
    [h, mi, s] = [+tm[1], +tm[2], Math.floor(+tm[3])];
  } else if (Array.isArray(gpsTime) && gpsTime.length === 3) {
    [h, mi, s] = gpsTime.map((x) => Math.floor(Number(x)));
  } else return null;
  if (![h, mi, s].every(Number.isFinite)) return null;
  const utc = Date.UTC(+dm[1], +dm[2] - 1, +dm[3], h, mi, s) / 60000;
  const diff = toUtcMinutes(local) - utc;
  const rounded = Math.round(diff / 15) * 15;
  if (Math.abs(diff - rounded) > 2 || Math.abs(rounded) > 14 * 60) return null;
  const sign = rounded < 0 ? '-' : '+';
  const abs = Math.abs(rounded);
  return `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

/**
 * expo-image-picker が返す exif 辞書（iOS では {Exif} と {GPS}→"GPS*" と {TIFF} がフラットに入る）
 * から撮影日時を取り出す。
 */
export function extractTakenAt(exif: Record<string, unknown> | null | undefined): TakenAt {
  if (!exif || typeof exif !== 'object') return UNKNOWN_TAKEN_AT;
  // 入れ子形式（{Exif}: {...}）にも対応
  const nested = (exif['{Exif}'] ?? {}) as Record<string, unknown>;
  const get = (k: string) => exif[k] ?? nested[k];

  const candidates: [string, string][] = [
    ['DateTimeOriginal', 'OffsetTimeOriginal'],
    ['DateTimeDigitized', 'OffsetTimeDigitized'],
  ];
  for (const [dtKey, offKey] of candidates) {
    const local = parseExifDateTime(get(dtKey));
    if (!local) continue;
    let offset = normalizeOffset(get(offKey)) ?? normalizeOffset(get('OffsetTime'));
    if (!offset) {
      const gps = (exif['{GPS}'] ?? {}) as Record<string, unknown>;
      offset = offsetFromGps(
        local,
        exif['GPSDateStamp'] ?? gps['DateStamp'],
        exif['GPSTimeStamp'] ?? gps['TimeStamp'],
      );
    }
    return { local, offset, source: 'exif' };
  }
  return UNKNOWN_TAKEN_AT;
}

/** 'UTC+01:00' のような表示用文字列 */
export function formatOffset(offset: string | null): string {
  if (!offset) return '';
  if (offset === '+00:00') return 'UTC';
  return `UTC${offset}`;
}
