import { addDays, dateRange, diffDays, formatDateJa, pickerDateToDate, pickerDateToTime, wallClockToPickerDate } from '../src/lib/dates';
import { buildDayList, countOutOfRange, validateTripDates } from '../src/lib/days';
import { extractTakenAt, parseExifDateTime } from '../src/lib/exif';
import { acceptPhotos, canSaveMemory, displayTitle, resizeTarget, suggestFromPhoto } from '../src/lib/memoryRules';
import { formatMoney, formatTotals, mergeTotals, minorToInput, parseAmount, sumExpenses } from '../src/lib/money';
import { compareChrono, moveItem, nextManualOrder, sortMemories } from '../src/lib/ordering';

describe('思い出の保存条件', () => {
  test('写真だけ／メモだけで保存できる、どちらもなければ不可', () => {
    expect(canSaveMemory(1, '')).toBe(true);
    expect(canSaveMemory(0, 'パン屋さん')).toBe(true);
    expect(canSaveMemory(0, '   \n ')).toBe(false);
    expect(canSaveMemory(0, '')).toBe(false);
  });
  test('写真は3枚まで。4枚目は受け入れない', () => {
    expect(acceptPhotos(2, ['a', 'b'])).toEqual({ accepted: ['a'], rejected: 1 });
    expect(acceptPhotos(3, ['d'])).toEqual({ accepted: [], rejected: 1 });
    expect(acceptPhotos(0, ['a', 'b', 'c', 'd'])).toEqual({ accepted: ['a', 'b', 'c'], rejected: 1 });
  });
  test('タイトル未入力でも空白にならない', () => {
    expect(displayTitle({ title: '', note: 'クロワッサンが最高\n2行目', place: '', photoCount: 0 })).toEqual({ text: 'クロワッサンが最高', isFallback: true });
    expect(displayTitle({ title: ' ', note: '', place: 'ルーブル', photoCount: 1 }).text).toBe('ルーブルにて');
    expect(displayTitle({ title: '', note: '', place: '', photoCount: 2 }).text).toBe('写真の思い出');
    expect(displayTitle({ title: '朝ごはん', note: 'x', place: '', photoCount: 0 })).toEqual({ text: '朝ごはん', isFallback: false });
  });
});

describe('撮影日時', () => {
  test('EXIF の DateTimeOriginal と OffsetTimeOriginal を取得', () => {
    expect(extractTakenAt({ DateTimeOriginal: '2025:06:03 08:15:30', OffsetTimeOriginal: '+02:00' }))
      .toEqual({ local: '2025-06-03T08:15:30', offset: '+02:00', source: 'exif' });
  });
  test('撮影情報なしは「不明」。取り込み日時で代用しない', () => {
    expect(extractTakenAt({})).toEqual({ local: null, offset: null, source: null });
    expect(extractTakenAt(null)).toEqual({ local: null, offset: null, source: null });
    // TIFF DateTime（更新日時）だけでは撮影日時にしない
    expect(extractTakenAt({ DateTime: '2025:06:03 08:15:30' }).local).toBeNull();
    expect(parseExifDateTime('0000:00:00 00:00:00')).toBeNull();
  });
  test('タイムゾーン情報なしならオフセットは null のまま（推測しない）', () => {
    expect(extractTakenAt({ DateTimeOriginal: '2025:06:03 23:50:00' })).toEqual({ local: '2025-06-03T23:50:00', offset: null, source: 'exif' });
  });
  test('GPS の UTC 時刻と現地時刻の差からオフセットを確定できる場合のみ採用', () => {
    const r = extractTakenAt({ DateTimeOriginal: '2025:06:03 23:50:00', GPSDateStamp: '2025:06:03', GPSTimeStamp: '21:49:58.00' });
    expect(r.offset).toBe('+02:00');
    const bad = extractTakenAt({ DateTimeOriginal: '2025:06:03 23:50:00', GPSDateStamp: '2025:06:03', GPSTimeStamp: '21:17:00' });
    expect(bad.offset).toBeNull();
  });
  test('入れ子形式の {Exif} にも対応', () => {
    expect(extractTakenAt({ '{Exif}': { DateTimeOriginal: '2024:12:31 10:00:00' } }).local).toBe('2024-12-31T10:00:00');
  });

  test('写真追加時、未設定の時刻だけ提案し、入力済み・修正済みは上書きしない', () => {
    const base = { date: '2025-06-03', time: null, touched: false };
    expect(suggestFromPhoto(base, '2025-06-03T08:15:30')).toMatchObject({ next: { time: '08:15' }, suggestedTime: true, mismatchDate: null });
    expect(suggestFromPhoto({ ...base, time: '12:00' }, '2025-06-03T08:15:30').next.time).toBe('12:00');
    expect(suggestFromPhoto({ ...base, touched: true }, '2025-06-03T08:15:30').next.time).toBeNull();
    expect(suggestFromPhoto(base, null)).toMatchObject({ next: base, suggestedTime: false });
  });
  test('写真の日付が日別ページと違うときは勝手に移動せず、移動先を返す', () => {
    const r = suggestFromPhoto({ date: '2025-06-03', time: null, touched: false }, '2025-06-04T09:00:00');
    expect(r.next.date).toBe('2025-06-03');
    expect(r.mismatchDate).toBe('2025-06-04');
  });

  test('端末のタイムゾーンが変わっても日付計算・ピッカー変換で壁時計時刻がずれない', () => {
    // 日付計算は UTC 基準なので TZ に依存しない
    expect(addDays('2025-03-30', 1)).toBe('2025-03-31');
    expect(dateRange('2025-10-25', '2025-10-27')).toEqual(['2025-10-25', '2025-10-26', '2025-10-27']);
    expect(diffDays('2025-12-30', '2026-01-02')).toBe(3);
    expect(formatDateJa('2025-06-03')).toBe('2025年6月3日（火）');
    const d = wallClockToPickerDate('2025-06-03', '23:50');
    expect(pickerDateToDate(d)).toBe('2025-06-03');
    expect(pickerDateToTime(d)).toBe('23:50');
  });

  test('写真のリサイズ寸法: 縦横比を保ち、小さい写真は拡大しない', () => {
    expect(resizeTarget(4032, 3024)).toEqual({ width: 1600, height: 1200, resized: true });
    expect(resizeTarget(3024, 4032)).toEqual({ width: 1200, height: 1600, resized: true });
    expect(resizeTarget(800, 600)).toEqual({ width: 800, height: 600, resized: false });
    expect(resizeTarget(1600, 900).resized).toBe(false);
  });
});

describe('通貨と集計', () => {
  test('金額は通貨の小数桁で整数化し、浮動小数点誤差が出ない', () => {
    expect(parseAmount('4', 'EUR')).toEqual({ ok: true, minor: 400 });
    expect(parseAmount('0.1', 'EUR')).toEqual({ ok: true, minor: 10 });
    expect(parseAmount('0.2', 'EUR')).toEqual({ ok: true, minor: 20 });
    expect(parseAmount('1,200', 'JPY')).toEqual({ ok: true, minor: 1200 });
    expect(parseAmount('１２００', 'JPY')).toEqual({ ok: true, minor: 1200 });
    expect(parseAmount('12.5', 'JPY').ok).toBe(false);
    expect(parseAmount('1.234', 'GBP').ok).toBe(false);
    expect(parseAmount('abc', 'GBP').ok).toBe(false);
    const t = sumExpenses([{ amountMinor: 10, currency: 'EUR' }, { amountMinor: 20, currency: 'EUR' }]);
    expect(formatMoney(t.byCurrency.EUR, 'EUR')).toBe('€0.30');
  });
  test('未入力（空欄）と 0 を区別する', () => {
    expect(parseAmount('', 'JPY')).toEqual({ ok: true, minor: null });
    expect(parseAmount('0', 'JPY')).toEqual({ ok: true, minor: 0 });
    const t = sumExpenses([{ amountMinor: null, currency: 'JPY' }, { amountMinor: 0, currency: 'JPY' }]);
    expect(t).toEqual({ byCurrency: { JPY: 0 }, unenteredCount: 1, count: 2 });
    expect(minorToInput(null, 'EUR')).toBe('');
    expect(minorToInput(0, 'EUR')).toBe('0');
    expect(minorToInput(350, 'EUR')).toBe('3.5');
  });
  test('クロワッサン€4＋コーヒー€3＝€7、通貨は混ぜない', () => {
    const memo = sumExpenses([{ amountMinor: 400, currency: 'EUR' }, { amountMinor: 300, currency: 'EUR' }]);
    expect(formatTotals(memo)).toBe('€7');
    const day = mergeTotals([memo, sumExpenses([{ amountMinor: 500, currency: 'GBP' }])]);
    expect(formatTotals(day)).toBe('€7／£5');
    const trip = mergeTotals([day, sumExpenses([{ amountMinor: 1200, currency: 'JPY' }, { amountMinor: 250, currency: 'EUR' }])]);
    expect(formatTotals(trip)).toBe('¥1,200／€9.50／£5');
    expect(formatMoney(1240, 'CHF')).toBe('CHF 12.40');
  });
});

describe('並び順', () => {
  const m = (id: string, time: string | null, createdAt: string, manualOrder: number | null = null) => ({ id, time, createdAt, manualOrder });
  test('日時順。時刻なしは末尾', () => {
    const list = [m('a', null, '1'), m('b', '18:00', '2'), m('c', '07:30', '3'), m('d', null, '0')];
    expect(sortMemories(list, 'auto').map((x) => x.id)).toEqual(['c', 'b', 'd', 'a']);
    expect(compareChrono(m('x', '09:00', '2'), m('y', '09:00', '1'))).toBeGreaterThan(0);
  });
  test('手動順。manualOrder のないものは末尾', () => {
    const list = [m('a', '07:00', '1', 2), m('b', '08:00', '2', 0), m('c', '06:00', '3', null), m('d', '05:00', '4', 1)];
    expect(sortMemories(list, 'manual').map((x) => x.id)).toEqual(['b', 'd', 'a', 'c']);
    expect(nextManualOrder(list)).toBe(3);
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c'], 2, 99)).toEqual(['a', 'b', 'c']);
  });
});

describe('旅行の日程', () => {
  test('期間から日別ページを生成し、期間外に残った日は「期間外」として残す', () => {
    const days = buildDayList('2025-06-02', '2025-06-04', ['2025-06-03', '2025-06-01', '2025-06-08']);
    expect(days.map((d) => [d.date, d.dayNumber])).toEqual([
      ['2025-06-01', null], ['2025-06-02', 1], ['2025-06-03', 2], ['2025-06-04', 3], ['2025-06-08', null],
    ]);
    expect(countOutOfRange('2025-06-02', '2025-06-03', ['2025-06-01', '2025-06-02', '2025-06-05'])).toBe(2);
  });
  test('日付の検証', () => {
    expect(validateTripDates('2025-06-02', '2025-06-01')).not.toBeNull();
    expect(validateTripDates('2025-02-30', '2025-03-01')).not.toBeNull();
    expect(validateTripDates('2025-06-01', '2025-06-01')).toBeNull();
  });
});

describe('ZIP の文字コード', () => {
  test('TextEncoder/TextDecoder がない環境でも日本語ファイル名・JSONを往復できる', () => {
    const g = globalThis as Record<string, unknown>;
    const { TextEncoder: TE, TextDecoder: TD } = g;
    try {
      g.TextEncoder = undefined;
      g.TextDecoder = undefined;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { utf8Encode, utf8Decode } = require('../src/lib/zip');
      const s = '旅の記録 🍞 €7／£5 café';
      expect(utf8Decode(utf8Encode(s))).toBe(s);
      expect(Array.from(utf8Encode('€'))).toEqual([0xe2, 0x82, 0xac]);
    } finally {
      g.TextEncoder = TE;
      g.TextDecoder = TD;
    }
  });
});
