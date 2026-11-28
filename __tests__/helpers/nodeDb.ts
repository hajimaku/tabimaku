import { DatabaseSync } from 'node:sqlite';
import type { Db } from '../../src/db/schema';

/** expo-sqlite と同じ形の非同期インターフェースを node:sqlite で提供するテスト用アダプタ */
export function openTestDb(path = ':memory:'): Db & { close(): void } {
  const d = new DatabaseSync(path);
  const norm = (p: unknown[]) => p.map((v) => (v === undefined ? null : v)) as never[];
  let depth = 0;
  return {
    async execAsync(sql) { d.exec(sql); },
    async runAsync(sql, params) { return d.prepare(sql).run(...norm(params)); },
    async getAllAsync<T>(sql: string, params: unknown[]) { return d.prepare(sql).all(...norm(params)) as T[]; },
    async getFirstAsync<T>(sql: string, params: unknown[]) { return (d.prepare(sql).get(...norm(params)) ?? null) as T | null; },
    async withTransactionAsync(task) {
      if (depth > 0) throw new Error('nested transaction (expo-sqlite does not support this)');
      depth++;
      d.exec('BEGIN');
      try { await task(); d.exec('COMMIT'); } catch (e) { d.exec('ROLLBACK'); throw e; } finally { depth--; }
    },
    close() { d.close(); },
  };
}
