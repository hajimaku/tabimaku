import { DateStr, LocalDateTimeStr, splitLocalDateTime, TimeStr } from './dates';
import { MAX_PHOTOS } from './types';

/** 写真が1枚以上、または空白でないメモがあれば保存できる */
export function canSaveMemory(photoCount: number, note: string): boolean {
  return photoCount > 0 || note.trim().length > 0;
}

/** タイトル未入力時の一覧表示。空白にならないよう、メモ→場所→種類の順で代替する。 */
export function displayTitle(m: { title: string; note: string; place: string; photoCount: number }): {
  text: string;
  isFallback: boolean;
} {
  const title = m.title.trim();
  if (title) return { text: title, isFallback: false };
  const firstLine = m.note.trim().split(/\r?\n/)[0]?.trim() ?? '';
  if (firstLine) {
    const chars = Array.from(firstLine);
    return { text: chars.length > 24 ? chars.slice(0, 24).join('') + '…' : firstLine, isFallback: true };
  }
  if (m.place.trim()) return { text: `${m.place.trim()}にて`, isFallback: true };
  return { text: m.photoCount > 0 ? '写真の思い出' : '思い出', isFallback: true };
}

/**
 * 追加しようとしている写真のうち受け入れる分。上限を超える分は捨て、件数を返す。
 */
export function acceptPhotos<T>(currentCount: number, incoming: readonly T[], max = MAX_PHOTOS): {
  accepted: T[];
  rejected: number;
} {
  const room = Math.max(0, max - currentCount);
  return { accepted: incoming.slice(0, room), rejected: Math.max(0, incoming.length - room) };
}

export type DateTimeState = {
  date: DateStr;
  time: TimeStr | null;
  /** ユーザーが日付または時刻を自分で入力・修正したか */
  touched: boolean;
};

/**
 * 写真追加時の日時の初期値提案。
 *  - すでに時刻が入っている、またはユーザーが日時を触った場合は何もしない（上書きしない）
 *  - 写真の撮影時刻が取れない場合も何もしない
 *  - 日付は勝手に変えない（日別ページの日付を保つ）。撮影日が違う場合は mismatchDate を返し、UIで移動を提案する
 */
export function suggestFromPhoto(
  state: DateTimeState,
  takenLocal: LocalDateTimeStr | null,
): { next: DateTimeState; suggestedTime: boolean; mismatchDate: DateStr | null } {
  if (!takenLocal) return { next: state, suggestedTime: false, mismatchDate: null };
  const { date, time } = splitLocalDateTime(takenLocal);
  const mismatchDate = date !== state.date ? date : null;
  if (state.touched || state.time !== null) return { next: state, suggestedTime: false, mismatchDate };
  if (mismatchDate) {
    // 別の日の写真の時刻だけを入れると「6/3のページに6/4の時刻」になり紛らわしいので、移動の判断を先に求める
    return { next: state, suggestedTime: false, mismatchDate };
  }
  return { next: { ...state, time }, suggestedTime: true, mismatchDate: null };
}

/** 閲覧用リサイズ後のサイズ。縦横比を保ち、小さい写真は拡大しない。 */
export function resizeTarget(width: number, height: number, maxLong = 1600): { width: number; height: number; resized: boolean } {
  const long = Math.max(width, height);
  if (!(long > maxLong)) return { width, height, resized: false };
  const scale = maxLong / long;
  return width >= height
    ? { width: maxLong, height: Math.max(1, Math.round(height * scale)), resized: true }
    : { width: Math.max(1, Math.round(width * scale)), height: maxLong, resized: true };
}

/** 代表写真: 指定がなければ先頭 */
export function coverIndex(photos: readonly { isCover: boolean }[]): number {
  const i = photos.findIndex((p) => p.isCover);
  return i >= 0 ? i : 0;
}
