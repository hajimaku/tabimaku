import { Directory, File, Paths } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';
import { migrate, type Db } from '../db/schema';
import { referencedFiles } from '../db/repo';

/**
 * 永続保存領域（Documents）に写真を置く。DB には相対ファイル名だけを保存し、
 * 実際のパスは毎回ここで組み立てる（アプリ再インストールや復元で絶対パスが変わっても表示できる）。
 */
export const PHOTO_DIR_NAME = 'photos';
export const DB_NAME = 'tabimaku.db';

export function photosDir(): Directory {
  const d = new Directory(Paths.document, PHOTO_DIR_NAME);
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}

export function photoFile(fileName: string): File {
  return new File(photosDir(), fileName);
}

export function photoUri(fileName: string): string {
  return photoFile(fileName).uri;
}

export function deletePhotoFiles(names: readonly string[]) {
  for (const n of names) {
    try {
      const f = photoFile(n);
      if (f.exists) f.delete();
    } catch (e) {
      console.warn('写真ファイルの削除に失敗', n, e);
    }
  }
}

let dbPromise: Promise<Db> | null = null;

export function getDb(): Promise<Db> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DB_NAME);
      await db.execAsync('PRAGMA journal_mode = WAL;');
      await migrate(db as unknown as Db);
      return db as unknown as Db;
    })();
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

/**
 * どの記録からも参照されていない写真ファイルを掃除する（編集を途中で破棄した場合など）。
 * 直近 1 時間以内のファイルは編集中の可能性があるので残す。
 */
export async function cleanupOrphanPhotos(): Promise<number> {
  const db = await getDb();
  const refs = await referencedFiles(db);
  let removed = 0;
  const limit = Date.now() - 60 * 60 * 1000;
  for (const item of photosDir().list()) {
    if (!(item instanceof File)) continue;
    if (refs.has(item.name)) continue;
    const mt = item.lastModified ?? 0;
    if (mt > limit) continue;
    try {
      item.delete();
      removed++;
    } catch {
      // 無視
    }
  }
  return removed;
}

/** 保存状態（Web版のみ意味を持つ。iOS は端末内に即時保存されるため常に保存済み） */
export type SaveState = { status: 'saved' | 'pending' | 'saving' | 'offline'; pendingPhotos: number; message?: string };
export function onSaveState(fn: (s: SaveState) => void): () => void {
  fn({ status: 'saved', pendingPhotos: 0 });
  return () => {};
}
