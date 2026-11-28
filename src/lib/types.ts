import type { DateStr, LocalDateTimeStr, TimeStr } from './dates';

export type SortMode = 'auto' | 'manual';

export type Trip = {
  id: string;
  title: string;
  startDate: DateStr;
  endDate: DateStr;
  createdAt: string;
  updatedAt: string;
};

/** 日ごとの付帯情報（感想・並び順モード）。日そのものは旅行期間から自動生成する。 */
export type DayInfo = {
  tripId: string;
  date: DateStr;
  note: string;
  sortMode: SortMode;
};

export type Memory = {
  id: string;
  tripId: string;
  date: DateStr;
  time: TimeStr | null;
  title: string;
  note: string;
  place: string;
  /** 手動並べ替え時の順序。自動（日時順）の日では使わない */
  manualOrder: number | null;
  createdAt: string;
  updatedAt: string;
};

export type Photo = {
  id: string;
  memoryId: string;
  /** 写真フォルダ内の相対ファイル名（端末やバックアップ先が変わっても有効） */
  fileName: string;
  thumbFileName: string;
  width: number;
  height: number;
  position: number;
  isCover: boolean;
  takenLocal: LocalDateTimeStr | null;
  takenOffset: string | null;
  takenSource: 'exif' | 'manual' | null;
  createdAt: string;
};

export type Expense = {
  id: string;
  memoryId: string;
  label: string;
  amountMinor: number | null;
  currency: string;
  position: number;
};

export type MemoryWithChildren = Memory & { photos: Photo[]; expenses: Expense[] };

export const MAX_PHOTOS = 3;
