/**
 * バックアップ／復元サービス（src/services/backup.ts）を、expo-file-system と expo-sqlite を
 * Node 上の偽実装に差し替えて実際に動かすテスト。
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

jest.mock('expo-file-system', () => require('./helpers/fakeExpoFs'), { virtual: true });
jest.mock('expo-sharing', () => ({ isAvailableAsync: async () => true, shareAsync: jest.fn(async () => {}) }), { virtual: true });
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }), { virtual: true });
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1.0.0' } } }), { virtual: true });
jest.mock('expo-sqlite', () => {
  const { openTestDb } = require('./helpers/nodeDb');
  let db: unknown = null;
  return {
    openDatabaseAsync: async () => (db ??= openTestDb()),
    __reset: () => { db = null; },
  };
}, { virtual: true });

type Mods = {
  fake: typeof import('./helpers/fakeExpoFs');
  repo: typeof import('../src/db/repo');
  storage: typeof import('../src/services/storage');
  backup: typeof import('../src/services/backup');
};

let tmp: string;
let m: Mods;

beforeEach(() => {
  jest.resetModules();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tabi-fs-'));
  m = {
    fake: require('./helpers/fakeExpoFs'),
    repo: require('../src/db/repo'),
    storage: require('../src/services/storage'),
    backup: require('../src/services/backup'),
  };
  m.fake.setFsRoot(tmp);
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const photoBytes = (seed: number) => new Uint8Array(Array.from({ length: 5000 }, (_, i) => (i * seed) % 251));

/** 写真ファイル付きの思い出を1件作る */
async function seed(label: string, seedNo: number) {
  const db = await m.storage.getDb();
  const trip = await m.repo.createTrip(db, { title: label, startDate: '2025-06-01', endDate: '2025-06-02' });
  const id = `photo-${seedNo}`;
  m.storage.photoFile(`${id}.jpg`).write(photoBytes(seedNo));
  m.storage.photoFile(`${id}_t.jpg`).write(photoBytes(seedNo + 1));
  await m.repo.saveMemory(db, {
    id: null, tripId: trip.id, date: '2025-06-01', time: '09:00', title: label, note: '', place: '',
    photos: [{ id, fileName: `${id}.jpg`, thumbFileName: `${id}_t.jpg`, width: 1600, height: 1200, isCover: true,
      takenLocal: '2025-06-01T08:59:00', takenOffset: '+02:00', takenSource: 'exif', createdAt: '2025-06-01T00:00:00Z' }],
    expenses: [{ id: `${id}-e`, label: 'パン', amountMinor: 450, currency: 'EUR' }],
  });
}

const photoNames = () => fs.readdirSync(path.join(tmp, 'document', 'photos')).sort();
const docEntries = () => fs.readdirSync(path.join(tmp, 'document')).sort();

test('書き出したバックアップから、写真ファイルを含めて全体置換で復元できる（退避も作られる）', async () => {
  await seed('旅A', 3);
  const { file } = await m.backup.exportBackup();
  const backupData = await m.repo.exportAll(await m.storage.getDb());

  // 復元前に別のデータへ変えておく
  const db = await m.storage.getDb();
  await m.repo.replaceAll(db, { trips: [], days: [], memories: [], photos: [], expenses: [] });
  fs.rmSync(path.join(tmp, 'document', 'photos'), { recursive: true });
  await seed('旅B', 7);

  const preview = await m.backup.inspectBackup(file);
  expect(preview.manifest.counts).toMatchObject({ trips: 1, memories: 1, photos: 1 });
  expect(preview.current).toMatchObject({ trips: 1, memories: 1, photos: 1 });

  const { safetyFile } = await m.backup.restoreBackup(file);
  const after = await m.repo.exportAll(db);
  expect(after).toEqual(backupData);
  expect(photoNames()).toEqual(['photo-3.jpg', 'photo-3_t.jpg']);
  expect(new Uint8Array(fs.readFileSync(path.join(tmp, 'document', 'photos', 'photo-3.jpg')))).toEqual(photoBytes(3));
  // 作業用フォルダ・マーカーは残らない
  expect(docEntries()).toEqual(['photos', 'safety-backups']);
  // 退避ファイルから「旅B」に戻せる
  await m.backup.restoreBackup(safetyFile);
  expect((await m.repo.exportAll(db)).trips.map((t) => t.title)).toEqual(['旅B']);
  expect(photoNames()).toEqual(['photo-7.jpg', 'photo-7_t.jpg']);
});

test('壊れたバックアップでは何も変わらない（DB・写真・作業フォルダ）', async () => {
  await seed('旅A', 3);
  const { file } = await m.backup.exportBackup();
  const bytes = fs.readFileSync(file.uri.replace('file://', ''));
  bytes[Math.floor(bytes.length * 0.8)] ^= 0x55; // 写真データの途中を改ざん
  const broken = path.join(tmp, 'cache', 'broken.zip');
  fs.writeFileSync(broken, bytes);

  const before = await m.repo.exportAll(await m.storage.getDb());
  // 偽実装の File を本物の型として渡す
  const brokenFile = new m.fake.File(broken) as unknown as Parameters<typeof m.backup.inspectBackup>[0];
  await expect(m.backup.inspectBackup(brokenFile)).rejects.toThrow(/CRC|壊れ/);
  await expect(m.backup.restoreBackup(brokenFile)).rejects.toThrow();
  expect(await m.repo.exportAll(await m.storage.getDb())).toEqual(before);
  expect(photoNames()).toEqual(['photo-3.jpg', 'photo-3_t.jpg']);
  expect(docEntries()).toEqual(['photos']);
});

test('DB の置き換えに失敗したら写真フォルダも元に戻る', async () => {
  await seed('旅A', 3);
  const { file } = await m.backup.exportBackup();
  // 現在のデータを旅Bに
  const db = await m.storage.getDb();
  await m.repo.replaceAll(db, { trips: [], days: [], memories: [], photos: [], expenses: [] });
  fs.rmSync(path.join(tmp, 'document', 'photos'), { recursive: true });
  await seed('旅B', 7);
  const before = await m.repo.exportAll(db);

  const spy = jest.spyOn(m.repo, 'replaceAll').mockRejectedValueOnce(new Error('disk full'));
  await expect(m.backup.restoreBackup(file)).rejects.toThrow(/元のデータはそのまま/);
  spy.mockRestore();
  expect(await m.repo.exportAll(db)).toEqual(before);
  expect(photoNames()).toEqual(['photo-7.jpg', 'photo-7_t.jpg']);
  expect(docEntries().filter((n) => n !== 'safety-backups')).toEqual(['photos']);
});

test('復元の途中でアプリが落ちた場合、次回起動時に確定済みかどうかで正しく片付ける', async () => {
  const doc = path.join(tmp, 'document');
  await seed('旅A', 3);
  const db = await m.storage.getDb();

  // (1) DB 置換前に落ちた: photos は新しいもの、photos-old-xxx が元 → 元に戻す
  fs.renameSync(path.join(doc, 'photos'), path.join(doc, 'photos-old-T1'));
  fs.mkdirSync(path.join(doc, 'photos'));
  fs.writeFileSync(path.join(doc, 'photos', 'new.jpg'), 'x');
  fs.writeFileSync(path.join(doc, 'restore-in-progress.json'), JSON.stringify({ token: 'T1', oldName: 'photos-old-T1' }));
  await m.backup.cleanupInterruptedRestore();
  expect(photoNames()).toEqual(['photo-3.jpg', 'photo-3_t.jpg']);
  expect(docEntries()).toEqual(['photos']);

  // (2) DB 置換は確定していた: 新しい写真を残し、古いフォルダを消す
  const data = await m.repo.exportAll(db);
  await m.repo.replaceAll(db, data, 'T2');
  fs.renameSync(path.join(doc, 'photos'), path.join(doc, 'photos-old-T2'));
  fs.mkdirSync(path.join(doc, 'photos'));
  fs.writeFileSync(path.join(doc, 'photos', 'restored.jpg'), 'y');
  fs.writeFileSync(path.join(doc, 'restore-in-progress.json'), JSON.stringify({ token: 'T2', oldName: 'photos-old-T2' }));
  await m.backup.cleanupInterruptedRestore();
  expect(photoNames()).toEqual(['restored.jpg']);
  expect(docEntries()).toEqual(['photos']);
});
