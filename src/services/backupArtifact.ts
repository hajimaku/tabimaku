/**
 * Web版のバックアップ。形式はネイティブ版と同じ .zip（manifest.json + photos/）。
 *  - 書き出し: downloads 機能でファイルとして保存
 *  - 復元: ファイルを選んで検証 → 写真をアップロード → 全体置換。置換前のデータは「退避」として残す
 */
import { countAll, exportAll, replaceAll, type AllData } from '../db/repo';
import { SCHEMA_VERSION } from '../db/schema';
import { buildManifest, Manifest, PHOTO_PREFIX, readAndVerifyBackup, writeBackup } from '../lib/backupFormat';
import { MemorySink, MemorySource } from '../lib/zip';
import { getCapability, type Downloads } from './claudeRuntime';
import { flush, getDb, readMeta, readPhotoBytes, readSnapshot, uploadPhoto } from './storageArtifact';

/** Web版で扱う「バックアップの入手元」 */
export type WebBackupSource =
  | { kind: 'zip'; name: string; uri: string; bytes: Uint8Array }
  | { kind: 'safety'; name: string; uri: string; version: number; chunks: number };

function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export async function exportBackup(): Promise<{ manifest: Manifest; file: null }> {
  await flush();
  const downloads = await getCapability<Downloads>('downloads');
  if (!downloads) throw new Error('この画面ではファイルを保存できません');
  const data = await exportAll(await getDb());
  const manifest = buildManifest(data, { exportedAt: new Date().toISOString(), appVersion: 'web', schemaVersion: SCHEMA_VERSION });
  const sink = new MemorySink();
  await writeBackup(sink, manifest, readPhotoBytes);
  await downloads.save({ filename: `tabimaku-backup-${stamp()}.zip`, data: new Blob([sink.bytes() as BlobPart], { type: 'application/zip' }) });
  return { manifest, file: null };
}

export async function shareFile(_f: unknown) {
  throw new Error('Web版では退避データを直接保存できません。「このデータに戻す」で戻してから書き出してください。');
}

export function pickBackupFile(): Promise<WebBackupSource | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.zip,application/zip';
    input.style.display = 'none';
    let done = false;
    const finish = async (f: File | null) => {
      if (done) return;
      done = true;
      input.remove();
      if (!f) return resolve(null);
      resolve({ kind: 'zip', name: f.name, uri: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    };
    input.addEventListener('change', () => void finish(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => void finish(null));
    document.body.appendChild(input);
    input.click();
  });
}

async function manifestOf(src: WebBackupSource, onPhoto?: (n: string, b: Uint8Array) => Promise<void>): Promise<Manifest> {
  if (src.kind === 'zip') return readAndVerifyBackup(new MemorySource(src.bytes), SCHEMA_VERSION, onPhoto);
  const data = await readSnapshot(src.version, src.chunks);
  return buildManifest(data, { exportedAt: src.name, appVersion: 'web', schemaVersion: SCHEMA_VERSION });
}

export async function inspectBackup(src: WebBackupSource) {
  const manifest = await manifestOf(src);
  const current = await countAll(await getDb());
  return { manifest, current };
}

export async function restoreBackup(src: WebBackupSource): Promise<{ safetyFile: null; manifest: Manifest }> {
  await flush();
  // 写真をアップロードし、新しいファイル名に付け替える（検証済みのものだけ）
  const rename = new Map<string, string>();
  const manifest = await manifestOf(src, async (name, bytes) => {
    rename.set(name, await uploadPhoto(new Blob([bytes as BlobPart], { type: 'image/jpeg' })));
  });
  const data: AllData = src.kind === 'zip'
    ? {
        ...manifest.data,
        photos: manifest.data.photos.map((p) => ({
          ...p,
          fileName: rename.get(p.fileName) ?? p.fileName,
          thumbFileName: rename.get(p.thumbFileName) ?? p.thumbFileName,
        })),
      }
    : manifest.data;
  // 置換前のデータを退避として残してから置き換える（トランザクションなので失敗時は元のまま）
  await flush({ keepCurrentAsSafety: true });
  await replaceAll(await getDb(), data);
  await flush();
  void PHOTO_PREFIX;
  return { safetyFile: null, manifest };
}

export async function listSafetyBackupsAsync(): Promise<WebBackupSource[]> {
  const m = await readMeta().catch(() => null);
  return m?.safety
    ? [{ kind: 'safety', name: `before-restore-${stamp(new Date(m.safety.savedAt))}.zip`, uri: `safety-${m.safety.version}`, version: m.safety.version, chunks: m.safety.chunks }]
    : [];
}

let safetyCache: WebBackupSource[] = [];
export function listSafetyBackups(): WebBackupSource[] {
  readMeta()
    .then((m: Awaited<ReturnType<typeof readMeta>>) => {
      safetyCache = m?.safety
        ? [{ kind: 'safety', name: `before-restore-${stamp(new Date(m.safety.savedAt))}.zip`, uri: `safety-${m.safety.version}`, version: m.safety.version, chunks: m.safety.chunks }]
        : [];
    })
    .catch(() => {});
  return safetyCache;
}

export async function cleanupInterruptedRestore() {}
