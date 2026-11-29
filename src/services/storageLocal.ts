/**
 * Web版（GitHub Pages などに置く単体のWebアプリ）の保存層。すべて iPhone の中に保存する。
 *  - 記録: ブラウザ内の SQLite（sql.js）。変更のたびに DB 全体を IndexedDB へ保存する。
 *  - 写真: IndexedDB に "photo:<ファイル名>" で保存。表示は Service Worker が
 *          "<base>photos/<ファイル名>" へのリクエストに IndexedDB から応答する（未登録時は blob URL）。
 *  - 復元前のデータを1世代「退避」として残す。
 * ホーム画面に追加したWebアプリのデータは Safari の自動削除の対象外。念のため永続化も要求する。
 */
import { migrate, type Db } from '../db/schema';
import { newId } from '../lib/id';
import { localDelete, localGet, localKeys, localSet } from './localStore';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const initSqlJs = require('sql.js/dist/sql-asm.js');

export const PHOTO_DIR_NAME = 'photos';
const DB_KEY = 'sqlite';
const SAFETY_KEY = 'sqlite-safety';
const PHOTO_KEY = 'photo:';

type StoredPhoto = { type: string; buf: ArrayBuffer };
type SafetyRecord = { bytes: Uint8Array; savedAt: string };

// ---------- 写真 ----------

const blobUrls = new Map<string, string>();
const createdAt = new Map<string, number>();

function baseUrl(): string {
  const b = (globalThis as { __TABI_ASSET_BASE__?: string }).__TABI_ASSET_BASE__;
  return b ?? '/';
}

function swReady(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.serviceWorker?.controller;
}

export function photoUri(fileName: string): string {
  const u = blobUrls.get(fileName);
  if (u) return u;
  if (swReady()) return `${baseUrl()}photos/${encodeURIComponent(fileName)}`;
  return '';
}

export async function savePhotoBytes(fileName: string, blob: Blob): Promise<void> {
  const ok = await localSet(PHOTO_KEY + fileName, { type: blob.type || 'image/jpeg', buf: await blob.arrayBuffer() } satisfies StoredPhoto);
  if (!ok) throw new Error('写真を保存できませんでした（端末の空き容量を確認してください）');
  if (!swReady()) blobUrls.set(fileName, URL.createObjectURL(blob));
}

/** 写真を保存してファイル名を返す */
export async function uploadPhoto(blob: Blob): Promise<string> {
  const name = `${newId().replace(/[^A-Za-z0-9-]/g, '')}.jpg`;
  createdAt.set(name, Date.now());
  await savePhotoBytes(name, blob);
  // 直後の表示は手元の blob を使う（Service Worker 経由より速い）
  blobUrls.set(name, URL.createObjectURL(blob));
  return name;
}

export async function readPhotoBytes(fileName: string): Promise<Uint8Array> {
  const p = await localGet<StoredPhoto>(PHOTO_KEY + fileName);
  if (!p) throw new Error(`写真が見つかりません: ${fileName}`);
  return new Uint8Array(p.buf);
}

/** Service Worker が使えない場合のために、写真を blob URL として読み込んでおく */
async function preloadPhotoUrls() {
  if (swReady()) return;
  for (const k of await localKeys(PHOTO_KEY)) {
    const p = await localGet<StoredPhoto>(k);
    if (p) blobUrls.set(k.slice(PHOTO_KEY.length), URL.createObjectURL(new Blob([p.buf], { type: p.type })));
  }
}

/** 削除は起動時の掃除にまとめる（復元前の退避データが同じ写真を参照していることがあるため） */
export function deletePhotoFiles(_names: readonly string[]) {}

async function referencedIn(bytes: Uint8Array | undefined): Promise<Set<string>> {
  const out = new Set<string>();
  if (!bytes) return out;
  const SQL = await initSqlJs();
  const d = new SQL.Database(bytes);
  try {
    const res = d.exec('SELECT file_name, thumb_file_name FROM photos');
    for (const row of res[0]?.values ?? []) {
      out.add(String(row[0]));
      out.add(String(row[1]));
    }
  } catch {
    // 古い形式など → 何も消さない
    out.add('*');
  } finally {
    d.close();
  }
  return out;
}

/** 現在の記録にも退避データにも使われていない写真を削除する */
export async function cleanupOrphanPhotos(): Promise<number> {
  if (!raw) return 0;
  const refs = await referencedIn(raw.export());
  const safety = await localGet<SafetyRecord>(SAFETY_KEY);
  for (const n of await referencedIn(safety?.bytes)) refs.add(n);
  if (refs.has('*')) return 0;
  let removed = 0;
  const limit = Date.now() - 60 * 60 * 1000;
  for (const k of await localKeys(PHOTO_KEY)) {
    const name = k.slice(PHOTO_KEY.length);
    if (refs.has(name)) continue;
    // 編集中（保存前）の写真は消さない: 作成から1時間は残す
    const created = createdAt.get(name);
    if (created && created > limit) continue;
    await localDelete(k);
    removed++;
  }
  return removed;
}

// ---------- 保存状態（このWebアプリでは端末内に即時保存） ----------

export type SaveState = { status: 'saved' | 'pending' | 'saving' | 'offline'; pendingPhotos: number; message?: string };
let state: SaveState = { status: 'saved', pendingPhotos: 0 };
const listeners = new Set<(s: SaveState) => void>();
function setState(s: SaveState) {
  state = s;
  listeners.forEach((l) => l(s));
}
export function onSaveState(fn: (s: SaveState) => void) {
  listeners.add(fn);
  fn(state);
  return () => {
    listeners.delete(fn);
  };
}

// ---------- SQLite と自動保存 ----------

type Stmt = { bind(p: unknown): void; step(): boolean; getAsObject(): unknown; free(): void };
type RawDb = {
  exec: (s: string) => { values: unknown[][] }[];
  run: (s: string, p: unknown) => void;
  prepare: (s: string) => Stmt;
  export: () => Uint8Array;
  close: () => void;
};

let raw: RawDb | null = null;
let dbPromise: Promise<Db> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let dirty = false;
let suppress = false;

async function persistNow() {
  if (!raw || !dirty) return;
  dirty = false;
  const ok = await localSet(DB_KEY, raw.export());
  if (!ok) {
    dirty = true;
    setState({ status: 'pending', pendingPhotos: 0, message: '端末に保存できませんでした。空き容量を確認してください' });
    return;
  }
  setState({ status: 'saved', pendingPhotos: 0 });
}

function markDirty() {
  if (suppress) return;
  dirty = true;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void persistNow(), 150);
}

export async function flush(): Promise<void> {
  if (timer) clearTimeout(timer);
  dirty = true;
  await persistNow();
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void persistNow();
  });
}

function wrap(d: RawDb): Db {
  let depth = 0;
  const db: Db = {
    async execAsync(sql) {
      d.exec(sql);
      if (!/^\s*PRAGMA/i.test(sql)) markDirty();
    },
    async runAsync(sql, params) {
      d.run(sql, params);
      if (depth === 0) markDirty();
      return {};
    },
    async getAllAsync<T>(sql: string, params: unknown[]) {
      const st = d.prepare(sql);
      st.bind(params);
      const out: T[] = [];
      while (st.step()) out.push(st.getAsObject() as T);
      st.free();
      return out;
    },
    async getFirstAsync<T>(sql: string, params: unknown[]) {
      return (await db.getAllAsync<T>(sql, params))[0] ?? null;
    },
    async withTransactionAsync(task) {
      if (depth) throw new Error('nested transaction');
      depth++;
      d.exec('BEGIN');
      try {
        await task();
        d.exec('COMMIT');
      } catch (e) {
        d.exec('ROLLBACK');
        throw e;
      } finally {
        depth--;
      }
      markDirty();
    },
  };
  return db;
}

export function getDb(): Promise<Db> {
  if (!dbPromise) {
    dbPromise = (async () => {
      try {
        await navigator.storage?.persist?.();
      } catch {
        // 対応していなくても動く
      }
      const SQL = await initSqlJs();
      const saved = await localGet<Uint8Array>(DB_KEY);
      raw = (saved ? new SQL.Database(saved) : new SQL.Database()) as RawDb;
      const db = wrap(raw);
      suppress = true;
      try {
        await migrate(db);
      } finally {
        suppress = false;
      }
      dirty = true;
      await persistNow();
      await preloadPhotoUrls();
      return db;
    })();
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

// ---------- 退避（復元前のデータ） ----------

export async function saveSafetyCopy(): Promise<void> {
  if (!raw) await getDb();
  const ok = await localSet(SAFETY_KEY, { bytes: raw!.export(), savedAt: new Date().toISOString() } satisfies SafetyRecord);
  if (!ok) throw new Error('現在のデータを退避できなかったため、復元を中止しました');
}

export async function readSafetyCopy(): Promise<SafetyRecord | undefined> {
  return localGet<SafetyRecord>(SAFETY_KEY);
}

/** 退避データを読み込み専用で開く（中身の確認・復元用） */
export async function openSafetyDb(): Promise<Db | null> {
  const s = await readSafetyCopy();
  if (!s) return null;
  const SQL = await initSqlJs();
  let depth = 0;
  void depth;
  const d = new SQL.Database(s.bytes) as RawDb;
  return {
    async execAsync() {},
    async runAsync() {
      return {};
    },
    async getAllAsync<T>(sql: string, params: unknown[]) {
      const st = d.prepare(sql);
      st.bind(params);
      const out: T[] = [];
      while (st.step()) out.push(st.getAsObject() as T);
      st.free();
      return out;
    },
    async getFirstAsync<T>(sql: string, params: unknown[]) {
      const st = d.prepare(sql);
      st.bind(params);
      const r = st.step() ? (st.getAsObject() as T) : null;
      st.free();
      return r;
    },
    async withTransactionAsync(task) {
      depth++;
      await task();
    },
  };
}

export function photosDir() {
  return null;
}
export function photoFile(fileName: string) {
  return { uri: photoUri(fileName), exists: true };
}
