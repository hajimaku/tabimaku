import type { Memory, SortMode } from './types';

type Sortable = Pick<Memory, 'id' | 'time' | 'manualOrder' | 'createdAt'>;

/** 日時順: 時刻あり（早い順）→ 時刻なし。同時刻・時刻なし同士は作成順。 */
export function compareChrono(a: Sortable, b: Sortable): number {
  if (a.time && b.time) {
    if (a.time !== b.time) return a.time < b.time ? -1 : 1;
  } else if (a.time && !b.time) return -1;
  else if (!a.time && b.time) return 1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * 手動順: manualOrder の昇順。manualOrder を持たないもの（手動化以降に別経路で入ったもの）は末尾に作成順で。
 */
export function compareManual(a: Sortable, b: Sortable): number {
  const ao = a.manualOrder, bo = b.manualOrder;
  if (ao !== null && bo !== null && ao !== bo) return ao - bo;
  if (ao !== null && bo === null) return -1;
  if (ao === null && bo !== null) return 1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : 1;
}

export function sortMemories<T extends Sortable>(list: readonly T[], mode: SortMode): T[] {
  return [...list].sort(mode === 'manual' ? compareManual : compareChrono);
}

/** 手動順で末尾に置くための次の番号 */
export function nextManualOrder(list: readonly Sortable[]): number {
  let max = -1;
  for (const m of list) if (m.manualOrder !== null && m.manualOrder > max) max = m.manualOrder;
  return max + 1;
}

/** 配列内の要素を from → to へ移動した新しい配列 */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length) return out;
  const clamped = Math.max(0, Math.min(out.length - 1, to));
  const [it] = out.splice(from, 1);
  out.splice(clamped, 0, it);
  return out;
}

/** 並べ替え結果 → id ごとの manualOrder */
export function manualOrderAssignments(orderedIds: readonly string[]): { id: string; manualOrder: number }[] {
  return orderedIds.map((id, i) => ({ id, manualOrder: i }));
}
