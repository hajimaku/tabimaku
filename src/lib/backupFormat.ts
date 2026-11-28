import type { AllData } from '../db/repo';
import { isValidDate, isValidLocalDateTime, isValidTime } from './dates';
import { normalizeOffset } from './exif';
import { isValidCurrency } from './money';
import { MAX_PHOTOS } from './types';
import { ByteSink, ByteSource, utf8Decode, utf8Encode, ZipError, ZipReader, ZipWriter } from './zip';

/**
 * バックアップ形式（.zip, 無圧縮）
 *   manifest.json    … 形式名・形式バージョン・スキーマバージョン・全レコード
 *   photos/<name>    … 閲覧用写真とサムネイル（相対名で参照するので、どこに復元しても表示できる）
 */
export const BACKUP_FORMAT = 'tabimaku-backup';
export const BACKUP_FORMAT_VERSION = 1;
export const MANIFEST_NAME = 'manifest.json';
export const PHOTO_PREFIX = 'photos/';

export type Manifest = {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  schemaVersion: number;
  exportedAt: string;
  appVersion: string;
  counts: { trips: number; memories: number; photos: number; expenses: number };
  data: AllData;
};

const SAFE_FILE = /^[A-Za-z0-9._-]{1,128}$/;

export function isSafeFileName(n: unknown): n is string {
  return typeof n === 'string' && SAFE_FILE.test(n) && n !== '.' && n !== '..';
}

export function buildManifest(data: AllData, meta: { exportedAt: string; appVersion: string; schemaVersion: number }): Manifest {
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion: meta.schemaVersion,
    exportedAt: meta.exportedAt,
    appVersion: meta.appVersion,
    counts: {
      trips: data.trips.length,
      memories: data.memories.length,
      photos: data.photos.length,
      expenses: data.expenses.length,
    },
    data,
  };
}

export class BackupValidationError extends Error {
  constructor(public problems: string[]) {
    super(problems.slice(0, 5).join('\n') + (problems.length > 5 ? `\n…ほか${problems.length - 5}件` : ''));
  }
}

const isStr = (v: unknown): v is string => typeof v === 'string';
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);

/** マニフェストの JSON を厳密に検証し、型付きデータを返す。問題があれば BackupValidationError。 */
export function validateManifest(json: unknown, supportedSchema: number): Manifest {
  const P: string[] = [];
  const fail = (m: string) => P.push(m);
  if (!json || typeof json !== 'object') throw new BackupValidationError(['manifest.json の形式が正しくありません']);
  const m = json as Record<string, unknown>;
  if (m.format !== BACKUP_FORMAT) throw new BackupValidationError(['このアプリのバックアップファイルではありません']);
  if (!isInt(m.formatVersion) || m.formatVersion < 1) fail('形式バージョンが不正です');
  else if (m.formatVersion > BACKUP_FORMAT_VERSION) fail('新しいバージョンのアプリで作られたバックアップです。アプリを更新してください');
  if (!isInt(m.schemaVersion) || m.schemaVersion < 1 || m.schemaVersion > supportedSchema) fail('データのバージョンに対応していません');
  const d = m.data as Record<string, unknown> | undefined;
  if (!d || typeof d !== 'object') throw new BackupValidationError([...P, 'データ本体がありません']);
  const arr = (k: string): Record<string, unknown>[] => {
    const v = d[k];
    if (!Array.isArray(v)) {
      fail(`${k} がありません`);
      return [];
    }
    return v as Record<string, unknown>[];
  };
  const trips = arr('trips'), days = arr('days'), memories = arr('memories'), photos = arr('photos'), expenses = arr('expenses');

  const tripIds = new Set<string>();
  trips.forEach((t, i) => {
    if (!isStr(t.id) || !t.id || tripIds.has(t.id)) fail(`旅行${i + 1}: IDが不正です`);
    else tripIds.add(t.id);
    if (!isStr(t.title)) fail(`旅行${i + 1}: タイトルが不正です`);
    if (!isValidDate(t.startDate) || !isValidDate(t.endDate) || (t.endDate as string) < (t.startDate as string))
      fail(`旅行${i + 1}: 日付が不正です`);
    if (!isStr(t.createdAt) || !isStr(t.updatedAt)) fail(`旅行${i + 1}: 作成日時が不正です`);
  });
  const dayKeys = new Set<string>();
  days.forEach((x, i) => {
    if (!isStr(x.tripId) || !tripIds.has(x.tripId)) fail(`日${i + 1}: 旅行が見つかりません`);
    if (!isValidDate(x.date)) fail(`日${i + 1}: 日付が不正です`);
    const k = `${x.tripId}|${x.date}`;
    if (dayKeys.has(k)) fail(`日${i + 1}: 重複しています`);
    dayKeys.add(k);
    if (!isStr(x.note)) fail(`日${i + 1}: 感想が不正です`);
    if (x.sortMode !== 'auto' && x.sortMode !== 'manual') fail(`日${i + 1}: 並び順が不正です`);
  });
  const memIds = new Set<string>();
  memories.forEach((x, i) => {
    if (!isStr(x.id) || !x.id || memIds.has(x.id)) fail(`思い出${i + 1}: IDが不正です`);
    else memIds.add(x.id);
    if (!isStr(x.tripId) || !tripIds.has(x.tripId)) fail(`思い出${i + 1}: 旅行が見つかりません`);
    if (!isValidDate(x.date)) fail(`思い出${i + 1}: 日付が不正です`);
    if (x.time !== null && !isValidTime(x.time)) fail(`思い出${i + 1}: 時刻が不正です`);
    if (!isStr(x.title) || !isStr(x.note) || !isStr(x.place)) fail(`思い出${i + 1}: 文字項目が不正です`);
    if (x.manualOrder !== null && !isInt(x.manualOrder)) fail(`思い出${i + 1}: 並び順が不正です`);
    if (!isStr(x.createdAt) || !isStr(x.updatedAt)) fail(`思い出${i + 1}: 作成日時が不正です`);
  });
  const photoIds = new Set<string>();
  const perMemory = new Map<string, number>();
  const files = new Set<string>();
  photos.forEach((x, i) => {
    if (!isStr(x.id) || !x.id || photoIds.has(x.id)) fail(`写真${i + 1}: IDが不正です`);
    else photoIds.add(x.id);
    if (!isStr(x.memoryId) || !memIds.has(x.memoryId)) fail(`写真${i + 1}: 思い出が見つかりません`);
    else perMemory.set(x.memoryId, (perMemory.get(x.memoryId) ?? 0) + 1);
    if (!isSafeFileName(x.fileName) || !isSafeFileName(x.thumbFileName)) fail(`写真${i + 1}: ファイル名が不正です`);
    else {
      if (files.has(x.fileName) || files.has(x.thumbFileName)) fail(`写真${i + 1}: ファイル名が重複しています`);
      files.add(x.fileName);
      files.add(x.thumbFileName);
    }
    if (!isInt(x.width) || !isInt(x.height) || !isInt(x.position)) fail(`写真${i + 1}: サイズ情報が不正です`);
    if (typeof x.isCover !== 'boolean') fail(`写真${i + 1}: 代表写真の情報が不正です`);
    if (x.takenLocal !== null && !isValidLocalDateTime(x.takenLocal)) fail(`写真${i + 1}: 撮影日時が不正です`);
    if (x.takenOffset !== null && normalizeOffset(x.takenOffset) !== x.takenOffset) fail(`写真${i + 1}: 時差情報が不正です`);
    if (x.takenSource !== null && x.takenSource !== 'exif' && x.takenSource !== 'manual') fail(`写真${i + 1}: 撮影日時の種別が不正です`);
    if (!isStr(x.createdAt)) fail(`写真${i + 1}: 作成日時が不正です`);
  });
  for (const [mid, n] of perMemory) if (n > MAX_PHOTOS) fail(`思い出 ${mid}: 写真が${MAX_PHOTOS}枚を超えています`);
  const expIds = new Set<string>();
  expenses.forEach((x, i) => {
    if (!isStr(x.id) || !x.id || expIds.has(x.id)) fail(`支出${i + 1}: IDが不正です`);
    else expIds.add(x.id);
    if (!isStr(x.memoryId) || !memIds.has(x.memoryId)) fail(`支出${i + 1}: 思い出が見つかりません`);
    if (!isStr(x.label)) fail(`支出${i + 1}: 内容が不正です`);
    if (x.amountMinor !== null && (!isInt(x.amountMinor) || x.amountMinor < 0)) fail(`支出${i + 1}: 金額が不正です`);
    if (!isValidCurrency(x.currency)) fail(`支出${i + 1}: 通貨が不正です`);
    if (!isInt(x.position)) fail(`支出${i + 1}: 並び順が不正です`);
  });
  const c = m.counts as Record<string, unknown> | undefined;
  if (c && (c.trips !== trips.length || c.memories !== memories.length || c.photos !== photos.length || c.expenses !== expenses.length)) {
    fail('件数が記録と一致しません（ファイルが欠けている可能性）');
  }
  if (P.length) throw new BackupValidationError(P);
  return json as Manifest;
}

/** 全写真ファイル名（本体＋サムネイル） */
export function photoFilesOf(data: AllData): string[] {
  return data.photos.flatMap((p) => [p.fileName, p.thumbFileName]);
}

/** バックアップを書き出す。写真は1枚ずつ読み込んで追記する。 */
export async function writeBackup(
  sink: ByteSink,
  manifest: Manifest,
  readPhoto: (fileName: string) => Promise<Uint8Array>,
): Promise<void> {
  const zip = new ZipWriter(sink);
  // マニフェストを先頭に置き、全写真の後に終端を書く
  await zip.addFile(MANIFEST_NAME, utf8Encode(JSON.stringify(manifest)));
  for (const name of photoFilesOf(manifest.data)) {
    await zip.addFile(PHOTO_PREFIX + name, await readPhoto(name));
  }
  await zip.finish();
}

/**
 * バックアップを開いて検証する。写真は全件 CRC を検証しながら onPhoto に渡す（展開先は呼び出し側）。
 * ここで例外が出た場合、呼び出し側は既存データに一切触れずに中止できる。
 */
export async function readAndVerifyBackup(
  src: ByteSource,
  supportedSchema: number,
  onPhoto?: (fileName: string, bytes: Uint8Array) => Promise<void>,
): Promise<Manifest> {
  let zip: ZipReader;
  try {
    zip = await ZipReader.open(src);
  } catch (e) {
    throw new BackupValidationError([e instanceof Error ? e.message : 'ZIPとして読み込めません']);
  }
  if (!zip.has(MANIFEST_NAME)) throw new BackupValidationError(['manifest.json がありません']);
  let json: unknown;
  try {
    json = JSON.parse(utf8Decode(await zip.read(MANIFEST_NAME)));
  } catch (e) {
    throw new BackupValidationError([e instanceof ZipError ? e.message : 'manifest.json を読み取れません（破損）']);
  }
  const manifest = validateManifest(json, supportedSchema);
  const missing = photoFilesOf(manifest.data).filter((n) => !zip.has(PHOTO_PREFIX + n));
  if (missing.length) throw new BackupValidationError(missing.map((n) => `写真ファイルがありません: ${n}`));
  for (const name of photoFilesOf(manifest.data)) {
    let bytes: Uint8Array;
    try {
      bytes = await zip.read(PHOTO_PREFIX + name);
    } catch (e) {
      throw new BackupValidationError([e instanceof Error ? e.message : `写真を読めません: ${name}`]);
    }
    if (onPhoto) await onPhoto(name, bytes);
  }
  return manifest;
}
