import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createTrip, exportAll, getDayPage, getMemory, getTripOverview, moveMemory, replaceAll, resetToChrono,
  saveManualOrder, saveMemory, setDayNote, updateTrip, MemoryInput,
} from '../src/db/repo';
import { migrate, SCHEMA_VERSION } from '../src/db/schema';
import { BackupValidationError, buildManifest, readAndVerifyBackup, writeBackup } from '../src/lib/backupFormat';
import { formatTotals } from '../src/lib/money';
import { MemorySink, MemorySource } from '../src/lib/zip';
import { openTestDb } from './helpers/nodeDb';

let seq = 0;
const photo = (name: string, takenLocal: string | null = null) => ({
  id: `ph-${name}`, fileName: `${name}.jpg`, thumbFileName: `${name}_t.jpg`, width: 1600, height: 1200,
  isCover: false, takenLocal, takenOffset: null, takenSource: takenLocal ? ('exif' as const) : null, createdAt: `2025-01-01T00:00:0${seq++ % 10}Z`,
});
const exp = (label: string, amountMinor: number | null, currency: string) => ({ id: `ex-${label}-${seq++}`, label, amountMinor, currency });

async function setup(path?: string) {
  const db = openTestDb(path);
  await migrate(db);
  const trip = await createTrip(db, { title: 'パリとロンドン', startDate: '2025-06-01', endDate: '2025-06-03' });
  const base = (over: Partial<MemoryInput>): MemoryInput => ({
    id: null, tripId: trip.id, date: '2025-06-01', time: null, title: '', note: '', place: '', photos: [], expenses: [], ...over,
  });
  return { db, trip, base };
}

describe('DB: 保存・集計・並び順', () => {
  test('複数支出が思い出・日・旅行の各階層で通貨別に集計され、移動・編集で更新される', async () => {
    const { db, trip, base } = await setup();
    const a = await saveMemory(db, base({ title: 'カフェで朝食', time: '08:00', note: 'x',
      expenses: [exp('クロワッサン', 400, 'EUR'), exp('コーヒー', 300, 'EUR')] }));
    await saveMemory(db, base({ note: 'お土産', expenses: [exp('紅茶', 500, 'GBP'), exp('チップ', null, 'GBP')] }));
    await saveMemory(db, base({ date: '2025-06-02', note: 'ラーメン', expenses: [exp('ラーメン', 1200, 'JPY')] }));

    let day1 = (await getDayPage(db, trip.id, '2025-06-01'))!;
    expect(formatTotals(day1.memories[0].totals)).toBe('€7');
    expect(formatTotals(day1.totals)).toBe('€7／£5');
    expect(day1.totals.unenteredCount).toBe(1);
    let ov = (await getTripOverview(db, trip.id))!;
    expect(formatTotals(ov.totals)).toBe('¥1,200／€7／£5');

    // 支出を編集
    const m = (await getMemory(db, a.id))!;
    await saveMemory(db, { ...base({}), ...m, id: m.id, expenses: [m.expenses[0], exp('ジュース', 450, 'EUR')] });
    day1 = (await getDayPage(db, trip.id, '2025-06-01'))!;
    expect(formatTotals(day1.totals)).toBe('€8.50／£5');

    // 別の日へ移動
    await moveMemory(db, a.id, '2025-06-02');
    ov = (await getTripOverview(db, trip.id))!;
    expect(formatTotals(ov.days[0].totals)).toBe('£5');
    expect(formatTotals(ov.days[1].totals)).toBe('¥1,200／€8.50');
    expect(formatTotals(ov.totals)).toBe('¥1,200／€8.50／£5');
  });

  test('手動の並び順が再起動（DBを開き直す）後も維持され、日時順に戻せる', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tabi-'));
    const file = join(dir, 'test.db');
    try {
      const { db, trip, base } = await setup(file);
      const ids: string[] = [];
      for (const t of ['09:00', '12:00', '18:00']) ids.push((await saveMemory(db, base({ time: t, note: t }))).id);
      await saveManualOrder(db, trip.id, '2025-06-01', [ids[2], ids[0], ids[1]]);
      // 手動順の状態で追加 → 末尾
      const late = (await saveMemory(db, base({ time: '06:00', note: '早朝' }))).id;
      db.close();

      const db2 = openTestDb(file);
      await migrate(db2);
      let page = (await getDayPage(db2, trip.id, '2025-06-01'))!;
      expect(page.info.sortMode).toBe('manual');
      expect(page.memories.map((x) => x.id)).toEqual([ids[2], ids[0], ids[1], late]);
      // 並べ替えても時刻は変わらない
      expect(page.memories.map((x) => x.time)).toEqual(['18:00', '09:00', '12:00', '06:00']);

      await resetToChrono(db2, trip.id, '2025-06-01');
      page = (await getDayPage(db2, trip.id, '2025-06-01'))!;
      expect(page.memories.map((x) => x.time)).toEqual(['06:00', '09:00', '12:00', '18:00']);
      db2.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('日程を短くしても思い出・感想は削除されず「期間外」に残る', async () => {
    const { db, trip, base } = await setup();
    await saveMemory(db, base({ date: '2025-06-03', note: '最終日' }));
    await setDayNote(db, trip.id, '2025-06-02', '雨だった');
    await updateTrip(db, trip.id, { title: trip.title, startDate: '2025-06-01', endDate: '2025-06-01' });
    const ov = (await getTripOverview(db, trip.id))!;
    expect(ov.days.map((d) => [d.date, d.dayNumber, d.memoryCount])).toEqual([
      ['2025-06-01', 1, 0], ['2025-06-02', null, 0], ['2025-06-03', null, 1],
    ]);
    expect(ov.days[1].note).toBe('雨だった');
  });
});

describe('バックアップと復元', () => {
  const fakePhoto = (name: string) => new Uint8Array(Array.from({ length: 2000 }, (_, i) => (i * 31 + name.length) % 256));

  async function makeBackup() {
    const { db, trip, base } = await setup();
    await saveMemory(db, base({ title: '朝市', time: '07:10', photos: [photo('p1', '2025-06-01T07:05:00'), photo('p2')],
      expenses: [exp('いちご', 350, 'EUR')] }));
    await saveManualOrder(db, trip.id, '2025-06-01', (await getDayPage(db, trip.id, '2025-06-01'))!.memories.map((m) => m.id));
    const data = await exportAll(db);
    const manifest = buildManifest(data, { exportedAt: '2025-07-01T00:00:00Z', appVersion: '1.0.0', schemaVersion: SCHEMA_VERSION });
    const sink = new MemorySink();
    await writeBackup(sink, manifest, async (n) => fakePhoto(n));
    return { bytes: sink.bytes(), data };
  }

  test('写真を含むバックアップを別のDB・別の保存先へ復元できる', async () => {
    const { bytes, data } = await makeBackup();
    const restoredFiles = new Map<string, Uint8Array>();
    const manifest = await readAndVerifyBackup(new MemorySource(bytes), SCHEMA_VERSION, async (n, b) => {
      restoredFiles.set(n, b);
    });
    const target = openTestDb();
    await migrate(target);
    await replaceAll(target, manifest.data);
    expect(await exportAll(target)).toEqual(data);
    expect([...restoredFiles.keys()].sort()).toEqual(['p1.jpg', 'p1_t.jpg', 'p2.jpg', 'p2_t.jpg']);
    expect(restoredFiles.get('p1.jpg')).toEqual(fakePhoto('p1.jpg'));
    // 撮影日時は文字列のまま保たれる
    expect(manifest.data.photos.find((p) => p.fileName === 'p1.jpg')!.takenLocal).toBe('2025-06-01T07:05:00');
  });

  test('破損したバックアップは検証で弾かれ、既存データは変わらない', async () => {
    const { bytes } = await makeBackup();
    const { db: existing, base } = await setup();
    await saveMemory(existing, base({ note: '大事な記録' }));
    const before = await exportAll(existing);

    const corrupt = async (b: Uint8Array) => {
      await expect(readAndVerifyBackup(new MemorySource(b), SCHEMA_VERSION)).rejects.toBeInstanceOf(BackupValidationError);
    };
    // 写真データの途中を1バイト書き換え（CRC不一致）
    const flipped = bytes.slice();
    flipped[Math.floor(bytes.length * 0.7)] ^= 0xff;
    await corrupt(flipped);
    // 途中で切れたファイル
    await corrupt(bytes.slice(0, Math.floor(bytes.length / 2)));
    // ZIP ではないファイル
    await corrupt(new TextEncoder().encode('hello'));
    // マニフェスト改ざん（存在しない旅行を参照）
    const { data } = await makeBackup();
    const bad = buildManifest({ ...data, memories: data.memories.map((m) => ({ ...m, tripId: 'nope' })) },
      { exportedAt: 'x', appVersion: '1', schemaVersion: SCHEMA_VERSION });
    const sink = new MemorySink();
    await writeBackup(sink, bad, async (n) => fakePhoto(n));
    await corrupt(sink.bytes());

    expect(await exportAll(existing)).toEqual(before);
  });

  test('DB への書き込み中に失敗しても、既存データはロールバックで残る', async () => {
    const { db, base } = await setup();
    await saveMemory(db, base({ note: '残すべき記録' }));
    const before = await exportAll(db);
    const broken = { ...before, photos: [{ ...photo('x'), memoryId: 'missing-memory', position: 0 }] };
    await expect(replaceAll(db, broken)).rejects.toThrow();
    expect(await exportAll(db)).toEqual(before);
  });
});
