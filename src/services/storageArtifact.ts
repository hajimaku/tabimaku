/**
 * Web版の保存層。
 *  - 記録: ブラウザ内の SQLite（sql.js）で動かす。変更のたびに
 *      1) この端末（IndexedDB）へすぐ一時保存し、
 *      2) 電波があれば claude.ai の db へ「スナップショット（全データのJSON）」として保存する。
 *    電波がない間は 1) だけ行い、戻ったら自動で 2) を行う。
 *  - 写真: claude.ai の assets にアップロードし "a_<assetId>.jpg" で参照する。
 *    アップロードできないときは端末に置いて "l_<id>.jpg" とし、電波が戻ったらアップロードして付け替える。
 * 共通のリポジトリ層（src/db/repo.ts）はネイティブ版と同じものを使う。
 */
import { exportAll, replaceAll, type AllData } from '../db/repo';
import { migrate, type Db } from '../db/schema';
import { newId } from '../lib/id';
import { getCapability, type Assets, type CloudDb, type User } from './claudeRuntime';
import { localDelete, localGet, localKeys, localSet } from './localStore';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const initSqlJs = require('sql.js/dist/sql-asm.js');

export const PHOTO_DIR_NAME = 'photos';
const CHUNK = 150_000; // 1ドキュメント 256KiB 上限に余裕を持たせる
const NET_TIMEOUT = 15_000;

function withTimeout<T>(p: Promise<T>, ms = NET_TIMEOUT): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('通信がタイムアウトしました')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

// ---------- 写真 ----------

export function assetIdOf(fileName: string): string | null {
  const m = /^a_([0-9a-f]{32})\.jpg$/.exec(fileName);
  return m ? m[1] : null;
}

const localUrls = new Map<string, string>();
export function registerLocalPhoto(fileName: string, url: string) {
  localUrls.set(fileName, url);
}

export function photoUri(fileName: string): string {
  const local = localUrls.get(fileName);
  if (local) return local;
  const id = assetIdOf(fileName);
  return id ? `/_blob/${id}` : '';
}

type StoredPhoto = { type: string; buf: ArrayBuffer };
const PHOTO_KEY = 'photo:';

async function uploadNow(blob: Blob): Promise<string> {
  const assets = await getCapability<Assets>('assets');
  if (!assets) throw new Error('写真の保存先が使えません（このページの編集権限が必要です）');
  const r = await withTimeout(assets.upload(blob), 60_000);
  return `a_${r.id}.jpg`;
}

/** 写真を保存してファイル名を返す。電波がなければ端末に置き、あとでアップロードする */
export async function uploadPhoto(blob: Blob): Promise<string> {
  if (!isOffline()) {
    try {
      const name = await uploadNow(blob);
      registerLocalPhoto(name, URL.createObjectURL(blob));
      return name;
    } catch (e) {
      if (e instanceof Error && e.message.includes('編集権限')) throw e;
      // 通信できない → 端末に置く
    }
  }
  const name = `l_${newId().replace(/[^A-Za-z0-9]/g, '')}.jpg`;
  const ok = await localSet(PHOTO_KEY + name, { type: blob.type || 'image/jpeg', buf: await blob.arrayBuffer() } satisfies StoredPhoto);
  if (!ok) throw new Error('電波がなく、端末にも写真を保存できませんでした');
  registerLocalPhoto(name, URL.createObjectURL(blob));
  pendingPhotoCount++;
  return name;
}

let pendingPhotoCount = 0;

async function loadPendingPhotos() {
  const keys = await localKeys(PHOTO_KEY);
  pendingPhotoCount = keys.length;
  for (const k of keys) {
    const p = await localGet<StoredPhoto>(k);
    if (p) registerLocalPhoto(k.slice(PHOTO_KEY.length), URL.createObjectURL(new Blob([p.buf], { type: p.type })));
  }
}

/** 端末に置いた写真をアップロードし、記録の参照を付け替える */
async function syncPendingPhotos(db: Db) {
  for (const k of await localKeys(PHOTO_KEY)) {
    const oldName = k.slice(PHOTO_KEY.length);
    const p = await localGet<StoredPhoto>(k);
    if (!p) continue;
    const blob = new Blob([p.buf], { type: p.type });
    const newName = await uploadNow(blob);
    registerLocalPhoto(newName, localUrls.get(oldName) ?? URL.createObjectURL(blob));
    await db.runAsync('UPDATE photos SET file_name = ? WHERE file_name = ?', [newName, oldName]);
    await db.runAsync('UPDATE photos SET thumb_file_name = ? WHERE thumb_file_name = ?', [newName, oldName]);
    await localDelete(k);
    pendingPhotoCount = Math.max(0, pendingPhotoCount - 1);
  }
}

export async function readPhotoBytes(fileName: string): Promise<Uint8Array> {
  const res = await fetch(photoUri(fileName));
  if (!res.ok) throw new Error(`写真を読み込めません: ${fileName}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Web版では写真の削除は行わない（復元前データが同じ写真を参照し続けられるように） */
export function deletePhotoFiles(_names: readonly string[]) {}
export async function cleanupOrphanPhotos() {
  return 0;
}

// ---------- クラウド保存（スナップショット） ----------

type Meta = { version: number; chunks: number; savedAt: string; safety?: { version: number; chunks: number; savedAt: string } };

let cloud: { db: CloudDb; base: string } | null = null;

async function cloudStore() {
  if (cloud) return cloud;
  const db = await getCapability<CloudDb>('db');
  const user = await getCapability<User>('user');
  const uid = user ? await user.id() : null;
  if (!db || !uid) {
    throw new Error('保存先に接続できませんでした。claude.ai にサインインした状態で、このページを開き直してください。');
  }
  cloud = { db, base: `data/users/${uid}` };
  return cloud;
}

const metaPath = (base: string) => `${base}/snap_meta`;
const chunkPath = (base: string, v: number, i: number) => `${base}/snap_v${v}_${i}`;

export async function readMeta(): Promise<Meta | null> {
  const { db, base } = await cloudStore();
  const s = await withTimeout(db.doc(metaPath(base)).get());
  return s.exists ? (s.data() as Meta) : null;
}

export async function readSnapshot(version: number, chunks: number): Promise<AllData> {
  const { db, base } = await cloudStore();
  let json = '';
  for (let i = 0; i < chunks; i++) {
    const s = await withTimeout(db.doc(chunkPath(base, version, i)).get());
    if (!s.exists) throw new Error('保存データの一部が見つかりません');
    json += String(s.data()?.text ?? '');
  }
  return JSON.parse(json) as AllData;
}

async function writeSnapshot(data: AllData, opts: { keepCurrentAsSafety?: boolean } = {}): Promise<number> {
  const { db, base } = await cloudStore();
  const prev = await readMeta();
  const json = JSON.stringify(data);
  const version = (prev?.version ?? 0) + 1;
  const chunks = Math.max(1, Math.ceil(json.length / CHUNK));
  for (let i = 0; i < chunks; i++) {
    await withTimeout(db.doc(chunkPath(base, version, i)).set({ text: json.slice(i * CHUNK, (i + 1) * CHUNK) }));
  }
  const safety = opts.keepCurrentAsSafety && prev
    ? { version: prev.version, chunks: prev.chunks, savedAt: prev.savedAt }
    : prev?.safety;
  const meta: Meta = { version, chunks, savedAt: new Date().toISOString(), ...(safety ? { safety } : {}) };
  await withTimeout(db.doc(metaPath(base)).set(meta as unknown as Record<string, unknown>));
  // 古い版を消す（退避中の版は残す）
  if (prev && prev.version !== safety?.version) {
    for (let i = 0; i < prev.chunks; i++) await db.doc(chunkPath(base, prev.version, i)).delete().catch(() => {});
  }
  if (prev?.safety && prev.safety.version !== safety?.version && prev.safety.version !== prev.version) {
    for (let i = 0; i < prev.safety.chunks; i++) await db.doc(chunkPath(base, prev.safety.version, i)).delete().catch(() => {});
  }
  return version;
}

// ---------- 端末内の一時保存 ----------

const SNAP_KEY = 'snapshot';
type LocalSnap = { json: string; dirty: boolean; savedAt: string };

async function saveLocal(dirtyFlag: boolean) {
  if (!local) return;
  const json = JSON.stringify(await exportAll(local));
  await localSet(SNAP_KEY, { json, dirty: dirtyFlag, savedAt: new Date().toISOString() } satisfies LocalSnap);
}

// ---------- 保存状態 ----------

export type SaveState = {
  status: 'saved' | 'pending' | 'saving' | 'offline';
  /** まだアップロードしていない写真の枚数 */
  pendingPhotos: number;
  message?: string;
};
let state: SaveState = { status: 'saved', pendingPhotos: 0 };
const listeners = new Set<(s: SaveState) => void>();
function setState(s: Omit<SaveState, 'pendingPhotos'>) {
  state = { ...s, pendingPhotos: pendingPhotoCount };
  listeners.forEach((l) => l(state));
}
export function onSaveState(fn: (s: SaveState) => void) {
  listeners.add(fn);
  fn(state);
  return () => {
    listeners.delete(fn);
  };
}

// ---------- ローカル SQLite と自動保存 ----------

let dbPromise: Promise<Db> | null = null;
let local: Db | null = null;
let dirty = false;
let saving: Promise<void> | null = null;
let cloudTimer: ReturnType<typeof setTimeout> | null = null;
let localTimer: ReturnType<typeof setTimeout> | null = null;
let suppress = false; // 読み込み中は変更扱いにしない

function markDirty() {
  if (suppress) return;
  dirty = true;
  setState({ status: 'pending' });
  if (localTimer) clearTimeout(localTimer);
  localTimer = setTimeout(() => void saveLocal(true), 200);
  scheduleCloud(1500);
}

function scheduleCloud(ms: number) {
  if (cloudTimer) clearTimeout(cloudTimer);
  cloudTimer = setTimeout(() => void flush(), ms);
}

export async function flush(opts: { keepCurrentAsSafety?: boolean } = {}): Promise<void> {
  if (saving) await saving;
  if (!local) return;
  if (!dirty && pendingPhotoCount === 0 && !opts.keepCurrentAsSafety) return;
  if (isOffline() && !opts.keepCurrentAsSafety) {
    setState({ status: 'offline', message: '電波がないため、この端末に一時保存しています' });
    return;
  }
  setState({ status: 'saving' });
  saving = (async () => {
    try {
      suppress = true;
      try {
        await syncPendingPhotos(local!);
      } finally {
        suppress = false;
      }
      dirty = false;
      await writeSnapshot(await exportAll(local!), opts);
      if (!dirty) await saveLocal(false);
      setState(dirty ? { status: 'pending' } : { status: 'saved' });
      if (dirty) scheduleCloud(1500);
    } catch (e) {
      dirty = true;
      await saveLocal(true);
      setState({ status: 'offline', message: '電波が戻ったら自動で保存します' });
      scheduleCloud(10_000);
      if (opts.keepCurrentAsSafety) throw e;
    }
  })();
  try {
    await saving;
  } finally {
    saving = null;
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('online', () => void flush());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && dirty) void saveLocal(true);
    if (document.visibilityState === 'visible' && (dirty || pendingPhotoCount)) void flush();
  });
}

type Stmt = { bind(p: unknown): void; step(): boolean; getAsObject(): unknown; free(): void };

function wrap(d: { exec: (s: string) => void; run: (s: string, p: unknown) => void; prepare: (s: string) => Stmt }): Db {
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
      const SQL = await initSqlJs();
      const db = wrap(new SQL.Database());
      suppress = true;
      let needsUpload = false;
      try {
        await migrate(db);
        await loadPendingPhotos();
        const localSnap = await localGet<LocalSnap>(SNAP_KEY);
        let data: AllData | null = null;
        if (localSnap?.dirty) {
          // 前回、電波がなくてアップロードできなかった記録がある → 端末の記録を優先
          data = JSON.parse(localSnap.json) as AllData;
          needsUpload = true;
        } else {
          try {
            const meta = await readMeta();
            if (meta) data = await readSnapshot(meta.version, meta.chunks);
          } catch (e) {
            if (!localSnap) throw e;
            // 通信できない → 端末に残っている最新の記録で開く
            data = JSON.parse(localSnap.json) as AllData;
          }
        }
        if (data) await replaceAll(db, data);
      } finally {
        suppress = false;
      }
      local = db;
      dirty = needsUpload;
      if (needsUpload || pendingPhotoCount) {
        setState({ status: 'pending' });
        scheduleCloud(500);
      } else {
        setState({ status: 'saved' });
        void saveLocal(false);
      }
      return db;
    })();
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

// ネイティブ版と同じ名前で公開（使われない）
export function photosDir() {
  return null;
}
export function photoFile(fileName: string) {
  return { uri: photoUri(fileName), exists: true };
}
