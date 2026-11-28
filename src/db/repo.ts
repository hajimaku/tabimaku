import { DateStr, nowIso } from '../lib/dates';
import { buildDayList, DayEntry } from '../lib/days';
import { newId } from '../lib/id';
import { CurrencyTotals, mergeTotals, sumExpenses } from '../lib/money';
import { nextManualOrder, sortMemories } from '../lib/ordering';
import type { DayInfo, Expense, Memory, MemoryWithChildren, Photo, SortMode, Trip } from '../lib/types';
import type { Db } from './schema';

// ---------- 行 ↔ 型 ----------

type TripRow = { id: string; title: string; start_date: string; end_date: string; created_at: string; updated_at: string };
type DayRow = { trip_id: string; date: string; note: string; sort_mode: string };
type MemoryRow = {
  id: string; trip_id: string; date: string; time: string | null; title: string; note: string; place: string;
  manual_order: number | null; created_at: string; updated_at: string;
};
type PhotoRow = {
  id: string; memory_id: string; file_name: string; thumb_file_name: string; width: number; height: number;
  position: number; is_cover: number; taken_local: string | null; taken_offset: string | null;
  taken_source: string | null; created_at: string;
};
type ExpenseRow = { id: string; memory_id: string; label: string; amount_minor: number | null; currency: string; position: number };

const toTrip = (r: TripRow): Trip => ({
  id: r.id, title: r.title, startDate: r.start_date, endDate: r.end_date, createdAt: r.created_at, updatedAt: r.updated_at,
});
const toDay = (r: DayRow): DayInfo => ({
  tripId: r.trip_id, date: r.date, note: r.note, sortMode: r.sort_mode === 'manual' ? 'manual' : 'auto',
});
const toMemory = (r: MemoryRow): Memory => ({
  id: r.id, tripId: r.trip_id, date: r.date, time: r.time, title: r.title, note: r.note, place: r.place,
  manualOrder: r.manual_order, createdAt: r.created_at, updatedAt: r.updated_at,
});
const toPhoto = (r: PhotoRow): Photo => ({
  id: r.id, memoryId: r.memory_id, fileName: r.file_name, thumbFileName: r.thumb_file_name, width: r.width,
  height: r.height, position: r.position, isCover: !!r.is_cover, takenLocal: r.taken_local,
  takenOffset: r.taken_offset, takenSource: r.taken_source === 'exif' || r.taken_source === 'manual' ? r.taken_source : null,
  createdAt: r.created_at,
});
const toExpense = (r: ExpenseRow): Expense => ({
  id: r.id, memoryId: r.memory_id, label: r.label, amountMinor: r.amount_minor, currency: r.currency, position: r.position,
});

const placeholders = (n: number) => Array(n).fill('?').join(',');

// ---------- 旅行 ----------

export type TripSummary = Trip & { memoryCount: number; coverThumb: string | null; totals: CurrencyTotals };

export async function listTrips(db: Db): Promise<TripSummary[]> {
  const trips = (await db.getAllAsync<TripRow>('SELECT * FROM trips ORDER BY start_date DESC, created_at DESC', [])).map(toTrip);
  const counts = await db.getAllAsync<{ trip_id: string; n: number }>(
    'SELECT trip_id, COUNT(*) AS n FROM memories GROUP BY trip_id', [],
  );
  const covers = await db.getAllAsync<{ trip_id: string; thumb: string }>(
    `SELECT m.trip_id, p.thumb_file_name AS thumb FROM photos p JOIN memories m ON m.id = p.memory_id
     ORDER BY m.date, (m.time IS NULL), m.time, m.created_at, p.is_cover DESC, p.position`, [],
  );
  const exps = await db.getAllAsync<{ trip_id: string; amount_minor: number | null; currency: string }>(
    'SELECT m.trip_id, e.amount_minor, e.currency FROM expenses e JOIN memories m ON m.id = e.memory_id', [],
  );
  const countMap = new Map(counts.map((c) => [c.trip_id, c.n]));
  const coverMap = new Map<string, string>();
  for (const c of covers) if (!coverMap.has(c.trip_id)) coverMap.set(c.trip_id, c.thumb);
  return trips.map((t) => ({
    ...t,
    memoryCount: countMap.get(t.id) ?? 0,
    coverThumb: coverMap.get(t.id) ?? null,
    totals: sumExpenses(
      exps.filter((e) => e.trip_id === t.id).map((e) => ({ amountMinor: e.amount_minor, currency: e.currency })),
    ),
  }));
}

export async function getTrip(db: Db, id: string): Promise<Trip | null> {
  const r = await db.getFirstAsync<TripRow>('SELECT * FROM trips WHERE id = ?', [id]);
  return r ? toTrip(r) : null;
}

export async function createTrip(db: Db, input: { title: string; startDate: DateStr; endDate: DateStr }): Promise<Trip> {
  const now = nowIso();
  const t: Trip = { id: newId(), title: input.title.trim(), startDate: input.startDate, endDate: input.endDate, createdAt: now, updatedAt: now };
  await db.runAsync(
    'INSERT INTO trips (id, title, start_date, end_date, created_at, updated_at) VALUES (?,?,?,?,?,?)',
    [t.id, t.title, t.startDate, t.endDate, t.createdAt, t.updatedAt],
  );
  return t;
}

/** 日程変更しても思い出・感想は一切削除しない（期間外として残る） */
export async function updateTrip(db: Db, id: string, input: { title: string; startDate: DateStr; endDate: DateStr }): Promise<void> {
  await db.runAsync('UPDATE trips SET title = ?, start_date = ?, end_date = ?, updated_at = ? WHERE id = ?', [
    input.title.trim(), input.startDate, input.endDate, nowIso(), id,
  ]);
}

export async function memoryDatesOfTrip(db: Db, tripId: string): Promise<DateStr[]> {
  const rows = await db.getAllAsync<{ date: string }>('SELECT date FROM memories WHERE trip_id = ?', [tripId]);
  return rows.map((r) => r.date);
}

/** 削除した写真ファイル名を返す（呼び出し側でファイルを消す） */
export async function deleteTrip(db: Db, id: string): Promise<string[]> {
  const files = await db.getAllAsync<{ file_name: string; thumb_file_name: string }>(
    'SELECT p.file_name, p.thumb_file_name FROM photos p JOIN memories m ON m.id = p.memory_id WHERE m.trip_id = ?', [id],
  );
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM trips WHERE id = ?', [id]);
  });
  return files.flatMap((f) => [f.file_name, f.thumb_file_name]);
}

// ---------- 旅行詳細（日別一覧と集計） ----------

export type DayOverview = DayEntry & { memoryCount: number; note: string; coverThumb: string | null; totals: CurrencyTotals };
export type TripOverview = { trip: Trip; days: DayOverview[]; totals: CurrencyTotals };

export async function getTripOverview(db: Db, tripId: string): Promise<TripOverview | null> {
  const trip = await getTrip(db, tripId);
  if (!trip) return null;
  const memories = (await db.getAllAsync<MemoryRow>('SELECT * FROM memories WHERE trip_id = ?', [tripId])).map(toMemory);
  const dayInfos = (await db.getAllAsync<DayRow>('SELECT * FROM days WHERE trip_id = ?', [tripId])).map(toDay);
  const photos = await db.getAllAsync<{ memory_id: string; thumb: string; is_cover: number; position: number }>(
    `SELECT p.memory_id, p.thumb_file_name AS thumb, p.is_cover, p.position FROM photos p
     JOIN memories m ON m.id = p.memory_id WHERE m.trip_id = ? ORDER BY p.is_cover DESC, p.position`, [tripId],
  );
  const exps = await db.getAllAsync<{ date: string; amount_minor: number | null; currency: string }>(
    'SELECT m.date, e.amount_minor, e.currency FROM expenses e JOIN memories m ON m.id = e.memory_id WHERE m.trip_id = ?', [tripId],
  );
  const contentDates = [
    ...memories.map((m) => m.date),
    ...dayInfos.filter((d) => d.note.trim() !== '').map((d) => d.date),
  ];
  const entries = buildDayList(trip.startDate, trip.endDate, contentDates);
  const coverByMemory = new Map<string, string>();
  for (const p of photos) if (!coverByMemory.has(p.memory_id)) coverByMemory.set(p.memory_id, p.thumb);

  const days: DayOverview[] = entries.map((e) => {
    const info = dayInfos.find((d) => d.date === e.date);
    const ms = sortMemories(memories.filter((m) => m.date === e.date), info?.sortMode ?? 'auto');
    const cover = ms.map((m) => coverByMemory.get(m.id)).find((x) => !!x) ?? null;
    return {
      ...e,
      memoryCount: ms.length,
      note: info?.note ?? '',
      coverThumb: cover,
      totals: sumExpenses(exps.filter((x) => x.date === e.date).map((x) => ({ amountMinor: x.amount_minor, currency: x.currency }))),
    };
  });
  return { trip, days, totals: mergeTotals(days.map((d) => d.totals)) };
}

// ---------- 日別ページ ----------

export type MemoryCardData = MemoryWithChildren & { totals: CurrencyTotals };
export type DayPage = { trip: Trip; info: DayInfo; memories: MemoryCardData[]; totals: CurrencyTotals };

async function loadChildren(db: Db, memoryIds: string[]): Promise<{ photos: Photo[]; expenses: Expense[] }> {
  if (memoryIds.length === 0) return { photos: [], expenses: [] };
  const ph = placeholders(memoryIds.length);
  const photos = (await db.getAllAsync<PhotoRow>(`SELECT * FROM photos WHERE memory_id IN (${ph}) ORDER BY position`, memoryIds)).map(toPhoto);
  const expenses = (await db.getAllAsync<ExpenseRow>(`SELECT * FROM expenses WHERE memory_id IN (${ph}) ORDER BY position`, memoryIds)).map(toExpense);
  return { photos, expenses };
}

export async function getDayInfo(db: Db, tripId: string, date: DateStr): Promise<DayInfo> {
  const r = await db.getFirstAsync<DayRow>('SELECT * FROM days WHERE trip_id = ? AND date = ?', [tripId, date]);
  return r ? toDay(r) : { tripId, date, note: '', sortMode: 'auto' };
}

export async function getDayPage(db: Db, tripId: string, date: DateStr): Promise<DayPage | null> {
  const trip = await getTrip(db, tripId);
  if (!trip) return null;
  const info = await getDayInfo(db, tripId, date);
  const rows = (await db.getAllAsync<MemoryRow>('SELECT * FROM memories WHERE trip_id = ? AND date = ?', [tripId, date])).map(toMemory);
  const { photos, expenses } = await loadChildren(db, rows.map((r) => r.id));
  const memories = sortMemories(rows, info.sortMode).map((m) => {
    const ex = expenses.filter((e) => e.memoryId === m.id);
    return { ...m, photos: photos.filter((p) => p.memoryId === m.id), expenses: ex, totals: sumExpenses(ex) };
  });
  return { trip, info, memories, totals: mergeTotals(memories.map((m) => m.totals)) };
}

async function upsertDay(db: Db, tripId: string, date: DateStr, patch: { note?: string; sortMode?: SortMode }) {
  const cur = await getDayInfo(db, tripId, date);
  await db.runAsync(
    `INSERT INTO days (trip_id, date, note, sort_mode) VALUES (?,?,?,?)
     ON CONFLICT(trip_id, date) DO UPDATE SET note = excluded.note, sort_mode = excluded.sort_mode`,
    [tripId, date, patch.note ?? cur.note, patch.sortMode ?? cur.sortMode],
  );
}

export async function setDayNote(db: Db, tripId: string, date: DateStr, note: string) {
  await upsertDay(db, tripId, date, { note });
}

/** 手動の並び順を保存する（撮影日時・思い出の時刻は変更しない） */
export async function saveManualOrder(db: Db, tripId: string, date: DateStr, orderedIds: string[]) {
  await db.withTransactionAsync(async () => {
    await upsertDay(db, tripId, date, { sortMode: 'manual' });
    for (let i = 0; i < orderedIds.length; i++) {
      await db.runAsync('UPDATE memories SET manual_order = ? WHERE id = ? AND trip_id = ? AND date = ?', [i, orderedIds[i], tripId, date]);
    }
  });
}

export async function resetToChrono(db: Db, tripId: string, date: DateStr) {
  await db.withTransactionAsync(async () => {
    await upsertDay(db, tripId, date, { sortMode: 'auto' });
    await db.runAsync('UPDATE memories SET manual_order = NULL WHERE trip_id = ? AND date = ?', [tripId, date]);
  });
}

/** 指定日に入る思い出の manual_order（手動順の日なら末尾、日時順の日なら null） */
async function orderForArrival(db: Db, tripId: string, date: DateStr, excludeId: string | null): Promise<number | null> {
  const info = await getDayInfo(db, tripId, date);
  if (info.sortMode !== 'manual') return null;
  const rows = (await db.getAllAsync<MemoryRow>('SELECT * FROM memories WHERE trip_id = ? AND date = ?', [tripId, date]))
    .map(toMemory)
    .filter((m) => m.id !== excludeId);
  return nextManualOrder(rows);
}

// ---------- 思い出 ----------

export async function getMemory(db: Db, id: string): Promise<MemoryWithChildren | null> {
  const r = await db.getFirstAsync<MemoryRow>('SELECT * FROM memories WHERE id = ?', [id]);
  if (!r) return null;
  const { photos, expenses } = await loadChildren(db, [id]);
  return { ...toMemory(r), photos, expenses };
}

export type MemoryInput = {
  id: string | null;
  tripId: string;
  date: DateStr;
  time: string | null;
  title: string;
  note: string;
  place: string;
  photos: Omit<Photo, 'memoryId' | 'position'>[];
  expenses: Omit<Expense, 'memoryId' | 'position'>[];
};

/**
 * 思い出を保存（新規/更新）。写真・支出は入力どおりに置き換える。
 * 戻り値: 保存した id と、不要になった写真ファイル名（呼び出し側で削除）
 */
export async function saveMemory(db: Db, input: MemoryInput): Promise<{ id: string; removedFiles: string[] }> {
  const now = nowIso();
  const existing = input.id ? await getMemory(db, input.id) : null;
  const id = existing?.id ?? newId();
  const removedFiles: string[] = [];
  const coverIdx = Math.max(0, input.photos.findIndex((p) => p.isCover));

  await db.withTransactionAsync(async () => {
    if (!existing) {
      const order = await orderForArrival(db, input.tripId, input.date, null);
      await db.runAsync(
        `INSERT INTO memories (id, trip_id, date, time, title, note, place, manual_order, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [id, input.tripId, input.date, input.time, input.title.trim(), input.note, input.place.trim(), order, now, now],
      );
    } else {
      const order = existing.date !== input.date
        ? await orderForArrival(db, input.tripId, input.date, id)
        : existing.manualOrder;
      await db.runAsync(
        `UPDATE memories SET date = ?, time = ?, title = ?, note = ?, place = ?, manual_order = ?, updated_at = ? WHERE id = ?`,
        [input.date, input.time, input.title.trim(), input.note, input.place.trim(), order, now, id],
      );
      const keep = new Set(input.photos.map((p) => p.id));
      for (const p of existing.photos) if (!keep.has(p.id)) removedFiles.push(p.fileName, p.thumbFileName);
      await db.runAsync('DELETE FROM photos WHERE memory_id = ?', [id]);
      await db.runAsync('DELETE FROM expenses WHERE memory_id = ?', [id]);
    }
    for (let i = 0; i < input.photos.length; i++) {
      const p = input.photos[i];
      await db.runAsync(
        `INSERT INTO photos (id, memory_id, file_name, thumb_file_name, width, height, position, is_cover,
          taken_local, taken_offset, taken_source, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [p.id, id, p.fileName, p.thumbFileName, p.width, p.height, i, i === coverIdx ? 1 : 0,
          p.takenLocal, p.takenOffset, p.takenSource, p.createdAt || now],
      );
    }
    for (let i = 0; i < input.expenses.length; i++) {
      const e = input.expenses[i];
      await db.runAsync(
        'INSERT INTO expenses (id, memory_id, label, amount_minor, currency, position) VALUES (?,?,?,?,?,?)',
        [e.id, id, e.label.trim(), e.amountMinor, e.currency, i],
      );
    }
  });
  return { id, removedFiles };
}

/** 別の日へ移動（時刻・撮影日時は変えない） */
export async function moveMemory(db: Db, id: string, newDate: DateStr): Promise<void> {
  const m = await getMemory(db, id);
  if (!m || m.date === newDate) return;
  await db.withTransactionAsync(async () => {
    const order = await orderForArrival(db, m.tripId, newDate, id);
    await db.runAsync('UPDATE memories SET date = ?, manual_order = ?, updated_at = ? WHERE id = ?', [newDate, order, nowIso(), id]);
  });
}

export async function deleteMemory(db: Db, id: string): Promise<string[]> {
  const m = await getMemory(db, id);
  if (!m) return [];
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM memories WHERE id = ?', [id]);
  });
  return m.photos.flatMap((p) => [p.fileName, p.thumbFileName]);
}

// ---------- バックアップ用 全件入出力 ----------

export type AllData = { trips: Trip[]; days: DayInfo[]; memories: Memory[]; photos: Photo[]; expenses: Expense[] };

export async function exportAll(db: Db): Promise<AllData> {
  return {
    trips: (await db.getAllAsync<TripRow>('SELECT * FROM trips ORDER BY created_at', [])).map(toTrip),
    days: (await db.getAllAsync<DayRow>('SELECT * FROM days ORDER BY trip_id, date', [])).map(toDay),
    memories: (await db.getAllAsync<MemoryRow>('SELECT * FROM memories ORDER BY created_at', [])).map(toMemory),
    photos: (await db.getAllAsync<PhotoRow>('SELECT * FROM photos ORDER BY memory_id, position', [])).map(toPhoto),
    expenses: (await db.getAllAsync<ExpenseRow>('SELECT * FROM expenses ORDER BY memory_id, position', [])).map(toExpense),
  };
}

export async function countAll(db: Db): Promise<{ trips: number; memories: number; photos: number }> {
  const one = async (t: string) => (await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`, []))?.n ?? 0;
  return { trips: await one('trips'), memories: await one('memories'), photos: await one('photos') };
}

/** 全データを置き換える。トランザクション内で行い、失敗時は元のデータが残る。 */
export async function replaceAll(db: Db, data: AllData, restoreToken?: string): Promise<void> {
  await db.withTransactionAsync(async () => {
    if (restoreToken) {
      // 復元が確定したことを、置換と同じトランザクションで記録する（中断時の判定用）
      await db.runAsync(
        `INSERT INTO meta (key, value) VALUES ('last_restore_token', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [restoreToken],
      );
    }
    await db.runAsync('DELETE FROM expenses', []);
    await db.runAsync('DELETE FROM photos', []);
    await db.runAsync('DELETE FROM memories', []);
    await db.runAsync('DELETE FROM days', []);
    await db.runAsync('DELETE FROM trips', []);
    for (const t of data.trips) {
      await db.runAsync('INSERT INTO trips (id, title, start_date, end_date, created_at, updated_at) VALUES (?,?,?,?,?,?)',
        [t.id, t.title, t.startDate, t.endDate, t.createdAt, t.updatedAt]);
    }
    for (const d of data.days) {
      await db.runAsync('INSERT INTO days (trip_id, date, note, sort_mode) VALUES (?,?,?,?)', [d.tripId, d.date, d.note, d.sortMode]);
    }
    for (const m of data.memories) {
      await db.runAsync(
        `INSERT INTO memories (id, trip_id, date, time, title, note, place, manual_order, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [m.id, m.tripId, m.date, m.time, m.title, m.note, m.place, m.manualOrder, m.createdAt, m.updatedAt]);
    }
    for (const p of data.photos) {
      await db.runAsync(
        `INSERT INTO photos (id, memory_id, file_name, thumb_file_name, width, height, position, is_cover,
          taken_local, taken_offset, taken_source, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [p.id, p.memoryId, p.fileName, p.thumbFileName, p.width, p.height, p.position, p.isCover ? 1 : 0,
          p.takenLocal, p.takenOffset, p.takenSource, p.createdAt]);
    }
    for (const e of data.expenses) {
      await db.runAsync('INSERT INTO expenses (id, memory_id, label, amount_minor, currency, position) VALUES (?,?,?,?,?,?)',
        [e.id, e.memoryId, e.label, e.amountMinor, e.currency, e.position]);
    }
  });
}

/** DB が参照している写真ファイル名（孤立ファイルの掃除用） */
export async function referencedFiles(db: Db): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ file_name: string; thumb_file_name: string }>('SELECT file_name, thumb_file_name FROM photos', []);
  return new Set(rows.flatMap((r) => [r.file_name, r.thumb_file_name]));
}

export async function getMeta(db: Db, key: string): Promise<string | null> {
  const r = await db.getFirstAsync<{ value: string }>('SELECT value FROM meta WHERE key = ?', [key]);
  return r?.value ?? null;
}

/** その旅で最後に使った通貨（新しい支出の初期値用） */
export async function lastCurrencyOfTrip(db: Db, tripId: string): Promise<string | null> {
  const r = await db.getFirstAsync<{ currency: string }>(
    `SELECT e.currency FROM expenses e JOIN memories m ON m.id = e.memory_id WHERE m.trip_id = ?
     ORDER BY m.updated_at DESC, e.position DESC LIMIT 1`, [tripId],
  );
  return r?.currency ?? null;
}
