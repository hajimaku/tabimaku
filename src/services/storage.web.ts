/**
 * Web版の保存層。
 *  - 記録: ブラウザ内の SQLite（sql.js）で動かし、変更のたびに claude.ai の db へ
 *    「スナップショット（全データのJSON）」として保存する。起動時はそこから読み戻す。
 *  - 写真: claude.ai の assets にアップロードし、ファイル名 "a_<assetId>.jpg" で参照する。
 * 共通のリポジトリ層（src/db/repo.ts）はネイティブ版と同じものを使う。
 */
import { exportAll, replaceAll, type AllData } from '../db/repo';
import { migrate, type Db } from '../db/schema';
import { getCapability, type Assets, type CloudDb, type User } from './claudeRuntime';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const initSqlJs = require('sql.js/dist/sql-asm.js');

export const PHOTO_DIR_NAME = 'photos';
const CHUNK = 150_000; // 1ドキュメント 256KiB 上限に余裕を持たせる

// ---------- 写真 ----------

export function assetIdOf(fileName: string): string | null {
  const m = /^a_([0-9a-f]{32})\.jpg$/.exec(fileName);
  return m ? m[1] : null;
}

/** 一時的に手元にある写真（アップロード直後・プレビュー用） */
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

export async function uploadPhoto(blob: Blob): Promise<string> {
  const assets = await getCapability<Assets>('assets');
  if (!assets) throw new Error('写真の保存先が使えません（このページの編集権限が必要です）');
  const r = await assets.upload(blob);
  const name = `a_${r.id}.jpg`;
  registerLocalPhoto(name, URL.createObjectURL(blob));
  return name;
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
  const s = await db.doc(metaPath(base)).get();
  return s.exists ? (s.data() as Meta) : null;
}

export async function readSnapshot(version: number, chunks: number): Promise<AllData> {
  const { db, base } = await cloudStore();
  let json = '';
  for (let i = 0; i < chunks; i++) {
    const s = await db.doc(chunkPath(base, version, i)).get();
    if (!s.exists) throw new Error('保存データの一部が見つかりません');
    json += String(s.data()?.text ?? '');
  }
  return JSON.parse(json) as AllData;
}

async function writeSnapshot(data: AllData, opts: { keepCurrentAsSafety?: boolean } = {}) {
  const { db, base } = await cloudStore();
  const prev = await readMeta();
  const json = JSON.stringify(data);
  const version = (prev?.version ?? 0) + 1;
  const chunks = Math.max(1, Math.ceil(json.length / CHUNK));
  for (let i = 0; i < chunks; i++) {
    await db.doc(chunkPath(base, version, i)).set({ text: json.slice(i * CHUNK, (i + 1) * CHUNK) });
  }
  const safety = opts.keepCurrentAsSafety && prev
    ? { version: prev.version, chunks: prev.chunks, savedAt: prev.savedAt }
    : prev?.safety;
  const meta: Meta = { version, chunks, savedAt: new Date().toISOString(), ...(safety ? { safety } : {}) };
  await db.doc(metaPath(base)).set(meta as unknown as Record<string, unknown>);
  // 古い版を消す（退避中の版は残す）
  if (prev && prev.version !== safety?.version) {
    for (let i = 0; i < prev.chunks; i++) await db.doc(chunkPath(base, prev.version, i)).delete().catch(() => {});
  }
  if (prev?.safety && prev.safety.version !== safety?.version && prev.safety.version !== prev.version) {
    for (let i = 0; i < prev.safety.chunks; i++) await db.doc(chunkPath(base, prev.safety.version, i)).delete().catch(() => {});
  }
}

// ---------- ローカル SQLite と自動保存 ----------

let dbPromise: Promise<Db> | null = null;
let local: Db | null = null;
let dirty = false;
let saving: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let saveError: string | null = null;
const listeners = new Set<(s: SaveState) => void>();

export type SaveState = { status: 'saved' | 'pending' | 'saving' | 'error'; message?: string };
let state: SaveState = { status: 'saved' };
function setState(s: SaveState) {
  state = s;
  listeners.forEach((l) => l(s));
}
export function onSaveState(fn: (s: SaveState) => void) {
  listeners.add(fn);
  fn(state);
  return () => listeners.delete(fn);
}

function markDirty() {
  dirty = true;
  setState({ status: 'pending' });
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void flush(), 600);
}

export async function flush(opts: { keepCurrentAsSafety?: boolean } = {}): Promise<void> {
  if (saving) await saving;
  if (!dirty && !opts.keepCurrentAsSafety) return;
  if (!local) return;
  dirty = false;
  setState({ status: 'saving' });
  saving = (async () => {
    try {
      await writeSnapshot(await exportAll(local!), opts);
      saveError = null;
      setState(dirty ? { status: 'pending' } : { status: 'saved' });
    } catch (e) {
      dirty = true;
      saveError = e instanceof Error ? e.message : String(e);
      setState({ status: 'error', message: saveError });
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void flush(), 5000);
    }
  })();
  await saving;
  saving = null;
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && dirty) void flush();
  });
}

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
type Stmt = { bind(p: unknown): void; step(): boolean; getAsObject(): unknown; free(): void };

export function getDb(): Promise<Db> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const SQL = await initSqlJs();
      const raw = new SQL.Database();
      const db = wrap(raw);
      await migrate(db);
      const meta = await readMeta();
      if (meta) {
        const data = await readSnapshot(meta.version, meta.chunks);
        await replaceAll(db, data);
      }
      local = db;
      dirty = false;
      setState({ status: 'saved' });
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
