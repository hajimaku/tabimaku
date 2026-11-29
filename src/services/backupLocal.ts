/**
 * 単体Webアプリ版のバックアップ。形式はiOS版・claude.ai版と同じ .zip（manifest.json + photos/）。
 *  - 書き出し: iPhone の共有シート（「"ファイル"に保存」など）。使えなければダウンロード
 *  - 復元: ファイルを選ぶ → 全写真の CRC まで検証 → 現在のデータを退避 → 写真を保存 → 全体置換
 * claude.ai 版で書き出したバックアップもそのまま復元できる。
 */
import { countAll, exportAll, replaceAll } from '../db/repo';
import { SCHEMA_VERSION } from '../db/schema';
import { buildManifest, Manifest, readAndVerifyBackup, writeBackup } from '../lib/backupFormat';
import { MemorySink, MemorySource } from '../lib/zip';
import { flush, getDb, openSafetyDb, readPhotoBytes, readSafetyCopy, saveSafetyCopy, savePhotoBytes } from './storageLocal';

export type WebBackupSource =
  | { kind: 'zip'; name: string; uri: string; bytes: Uint8Array }
  | { kind: 'safety'; name: string; uri: string };

function stamp(d = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

async function buildZip(dbBytesFrom?: 'current'): Promise<{ manifest: Manifest; bytes: Uint8Array }> {
  void dbBytesFrom;
  await flush();
  const data = await exportAll(await getDb());
  const manifest = buildManifest(data, { exportedAt: new Date().toISOString(), appVersion: 'web-pages', schemaVersion: SCHEMA_VERSION });
  const sink = new MemorySink();
  await writeBackup(sink, manifest, readPhotoBytes);
  return { manifest, bytes: sink.bytes() };
}

async function shareOrDownload(bytes: Uint8Array, filename: string) {
  const file = new File([bytes as BlobPart], filename, { type: 'application/zip' });
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] }) && nav.share) {
    try {
      await nav.share({ files: [file], title: filename });
      return;
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') throw new Error('保存をキャンセルしました');
      // 共有に失敗 → ダウンロードへ
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function exportBackup(): Promise<{ manifest: Manifest; file: null }> {
  const { manifest, bytes } = await buildZip();
  await shareOrDownload(bytes, `tabimaku-backup-${stamp()}.zip`);
  return { manifest, file: null };
}

export async function shareFile(src: WebBackupSource) {
  if (src.kind !== 'safety') return;
  const db = await openSafetyDb();
  if (!db) throw new Error('退避データがありません');
  const data = await exportAll(db);
  const manifest = buildManifest(data, { exportedAt: new Date().toISOString(), appVersion: 'web-pages', schemaVersion: SCHEMA_VERSION });
  const sink = new MemorySink();
  await writeBackup(sink, manifest, readPhotoBytes);
  await shareOrDownload(sink.bytes(), src.name);
}

export function pickBackupFile(): Promise<WebBackupSource | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.zip,application/zip,application/x-zip-compressed';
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
  const db = await openSafetyDb();
  if (!db) throw new Error('退避データがありません');
  return buildManifest(await exportAll(db), { exportedAt: src.name, appVersion: 'web-pages', schemaVersion: SCHEMA_VERSION });
}

export async function inspectBackup(src: WebBackupSource) {
  const manifest = await manifestOf(src);
  const current = await countAll(await getDb());
  return { manifest, current };
}

export async function restoreBackup(src: WebBackupSource): Promise<{ safetyFile: null; manifest: Manifest }> {
  await flush();
  // 1) 検証（全写真の CRC まで）。ここで失敗すれば何も変えない
  const manifest = await manifestOf(src);
  // 2) 現在のデータを退避（退避データから戻す場合は、入れ替える）
  const safetyBefore = src.kind === 'safety' ? await openSafetyDb() : null;
  const safetyData = safetyBefore ? await exportAll(safetyBefore) : null;
  await saveSafetyCopy();
  // 3) 写真を保存（同じ名前の写真は同じ内容なので上書きで問題ない）
  if (src.kind === 'zip') {
    await readAndVerifyBackup(new MemorySource(src.bytes), SCHEMA_VERSION, async (name, bytes) => {
      await savePhotoBytes(name, new Blob([bytes as BlobPart], { type: 'image/jpeg' }));
    });
  }
  // 4) 全体置換（トランザクション。失敗時は元のまま）
  await replaceAll(await getDb(), safetyData ?? manifest.data);
  await flush();
  return { safetyFile: null, manifest };
}

export async function listSafetyBackupsAsync(): Promise<WebBackupSource[]> {
  const s = await readSafetyCopy();
  return s ? [{ kind: 'safety', name: `before-restore-${stamp(new Date(s.savedAt))}.zip`, uri: 'safety' }] : [];
}

export function listSafetyBackups(): WebBackupSource[] {
  return [];
}

export async function cleanupInterruptedRestore() {}
