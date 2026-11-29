import Constants from 'expo-constants';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { countAll, exportAll, getMeta, replaceAll } from '../db/repo';
import { SCHEMA_VERSION } from '../db/schema';
import { buildManifest, Manifest, readAndVerifyBackup, writeBackup } from '../lib/backupFormat';
import type { ByteSink, ByteSource } from '../lib/zip';
import { getDb, PHOTO_DIR_NAME, photoFile, photosDir } from './storage';

const STAGING_DIR = 'restore-staging';
const SAFETY_DIR = 'safety-backups';
const KEEP_SAFETY = 3;

function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function fileSink(file: File): ByteSink & { close(): void } {
  if (file.exists) file.delete();
  file.create({ intermediates: true });
  const h = file.open(FileMode.WriteOnly);
  return {
    write: async (b) => h.writeBytes(b),
    close: () => h.close(),
  };
}

function fileSource(file: File): ByteSource & { close(): void } {
  const h = file.open(FileMode.ReadOnly);
  const size = file.size;
  return {
    size,
    read: async (offset, length) => {
      h.offset = offset;
      return h.readBytes(Math.max(0, Math.min(length, size - offset)));
    },
    close: () => h.close(),
  };
}

async function writeCurrentDataTo(file: File): Promise<Manifest> {
  const db = await getDb();
  const data = await exportAll(db);
  const manifest = buildManifest(data, {
    exportedAt: new Date().toISOString(),
    appVersion: Constants.expoConfig?.version ?? 'unknown',
    schemaVersion: SCHEMA_VERSION,
  });
  const sink = fileSink(file);
  try {
    await writeBackup(sink, manifest, async (name) => {
      const f = photoFile(name);
      if (!f.exists) throw new Error(`写真ファイルが見つかりません: ${name}`);
      return f.bytes();
    });
  } catch (e) {
    sink.close();
    try { file.delete(); } catch { /* noop */ }
    throw e;
  }
  sink.close();
  return manifest;
}

/** 全データをバックアップファイルに書き出し、共有シート（「ファイルに保存」など）を開く */
export async function exportBackup(): Promise<{ manifest: Manifest; file: File }> {
  // 以前に書き出した一時ファイルは容量を取るので消しておく（共有済みのものは保存先に残っている）
  for (const item of Paths.cache.list()) {
    if (item instanceof File && /^tabimaku-backup-.*\.zip$/.test(item.name)) {
      try { item.delete(); } catch { /* noop */ }
    }
  }
  const file = new File(Paths.cache, `tabimaku-backup-${stamp()}.zip`);
  const manifest = await writeCurrentDataTo(file);
  await shareFile(file);
  return { manifest, file };
}

export async function shareFile(file: File) {
  if (!(await Sharing.isAvailableAsync())) throw new Error('この端末では共有機能を使えません');
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/zip',
    UTI: 'public.zip-archive',
    dialogTitle: 'バックアップを保存',
  });
}

export async function pickBackupFile(): Promise<File | null> {
  const r = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  if (r.canceled || !r.assets?.[0]) return null;
  return new File(r.assets[0].uri);
}

export type BackupPreview = {
  manifest: Manifest;
  current: { trips: number; memories: number; photos: number };
};

/** 復元前の検証（全写真の CRC まで確認）。既存データには触れない。 */
export async function inspectBackup(file: File): Promise<BackupPreview> {
  const src = fileSource(file);
  try {
    const manifest = await readAndVerifyBackup(src, SCHEMA_VERSION);
    const current = await countAll(await getDb());
    return { manifest, current };
  } finally {
    src.close();
  }
}

/**
 * 全体置換で復元する。
 *  1. 写真を一時フォルダへ展開（CRC 検証しながら）… 失敗しても既存データは無傷
 *  2. 現在のデータを退避用バックアップとして保存
 *  3. 写真フォルダを入れ替え、DB をトランザクションで置換
 *  4. DB 置換に失敗したら写真フォルダを元に戻す
 */
export async function restoreBackup(file: File): Promise<{ safetyFile: File; manifest: Manifest }> {
  const staging = new Directory(Paths.document, STAGING_DIR);
  if (staging.exists) staging.delete();
  staging.create({ intermediates: true });

  let manifest: Manifest;
  const src = fileSource(file);
  try {
    manifest = await readAndVerifyBackup(src, SCHEMA_VERSION, async (name, bytes) => {
      const f = new File(staging, name);
      f.create({ overwrite: true });
      f.write(bytes);
    });
  } catch (e) {
    staging.delete();
    throw e;
  } finally {
    src.close();
  }

  // 退避
  const safetyDir = new Directory(Paths.document, SAFETY_DIR);
  if (!safetyDir.exists) safetyDir.create({ intermediates: true });
  const safetyFile = new File(safetyDir, `before-restore-${stamp()}.zip`);
  try {
    await writeCurrentDataTo(safetyFile);
  } catch (e) {
    staging.delete();
    throw new Error(`現在のデータの退避に失敗したため、復元を中止しました。\n${e instanceof Error ? e.message : e}`);
  }
  pruneSafetyBackups();

  // 入れ替え（中断に備えてマーカーを残す）
  const db = await getDb();
  const token = `${stamp()}-${Math.random().toString(36).slice(2, 8)}`;
  const oldName = `${PHOTO_DIR_NAME}-old-${token}`;
  writeMarker({ token, oldName });
  const current = photosDir();
  current.rename(oldName);
  const old = new Directory(Paths.document, oldName);
  staging.rename(PHOTO_DIR_NAME);
  try {
    await replaceAll(db, manifest.data, token);
  } catch (e) {
    // ロールバック: 写真フォルダを戻す（DB はトランザクションで元のまま）
    revertPhotos(oldName);
    clearMarker();
    throw new Error(`復元に失敗しました。元のデータはそのままです。\n${e instanceof Error ? e.message : e}`);
  }
  clearMarker();
  try {
    old.delete();
  } catch {
    // 残っても起動時の後片付けで消える
  }
  return { safetyFile, manifest };
}

type Marker = { token: string; oldName: string };
const markerFile = () => new File(Paths.document, 'restore-in-progress.json');

function writeMarker(m: Marker) {
  const f = markerFile();
  f.create({ overwrite: true });
  f.write(JSON.stringify(m));
}

function clearMarker() {
  try {
    const f = markerFile();
    if (f.exists) f.delete();
  } catch { /* noop */ }
}

function revertPhotos(oldName: string) {
  const old = new Directory(Paths.document, oldName);
  if (!old.exists) return;
  const cur = new Directory(Paths.document, PHOTO_DIR_NAME);
  if (cur.exists) cur.delete();
  old.rename(PHOTO_DIR_NAME);
}

export async function listSafetyBackupsAsync(): Promise<File[]> {
  return listSafetyBackups();
}

export function listSafetyBackups(): File[] {
  const dir = new Directory(Paths.document, SAFETY_DIR);
  if (!dir.exists) return [];
  return dir
    .list()
    .filter((x): x is File => x instanceof File && x.name.endsWith('.zip'))
    .sort((a, b) => (a.name < b.name ? 1 : -1));
}

function pruneSafetyBackups() {
  for (const f of listSafetyBackups().slice(KEEP_SAFETY)) {
    try { f.delete(); } catch { /* noop */ }
  }
}

/**
 * 起動時: 中断された復元の後片付け。
 * DB の置換が確定していれば（同じトランザクションで記録したトークンが一致）新しい写真を残し、
 * 確定していなければ元の写真フォルダに戻す。
 */
export async function cleanupInterruptedRestore(): Promise<void> {
  try {
    const staging = new Directory(Paths.document, STAGING_DIR);
    const mf = markerFile();
    if (mf.exists) {
      const m = JSON.parse(mf.textSync()) as Marker;
      const committed = (await getMeta(await getDb(), 'last_restore_token')) === m.token;
      if (committed) {
        const old = new Directory(Paths.document, m.oldName);
        if (old.exists) old.delete();
      } else {
        revertPhotos(m.oldName);
      }
      clearMarker();
    }
    if (staging.exists) staging.delete();
    for (const item of new Directory(Paths.document).list()) {
      if (item instanceof Directory && item.name.startsWith(`${PHOTO_DIR_NAME}-old-`)) item.delete();
    }
  } catch (e) {
    console.warn('復元の後片付けに失敗', e);
  }
}
