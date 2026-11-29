/**
 * Web版の写真取り込み。
 * ファイル選択 → EXIF の撮影日時を読む（縮小前）→ canvas で長辺1600px の JPEG とサムネイルを作成 → assets に保存。
 * 端末の元写真は変更しない。
 */
import { parse as parseExif } from 'exifr';
import { extractTakenAt } from '../lib/exif';
import { newId } from '../lib/id';
import { acceptPhotos } from '../lib/memoryRules';
import type { Photo } from '../lib/types';
import { uploadPhoto } from './storage.web';

export const VIEW_LONG_EDGE = 1600;
export const THUMB_LONG_EDGE = 480;

export type DraftPhoto = Omit<Photo, 'memoryId' | 'position'> & { isNew: boolean };
export type PickSource = 'library' | 'camera';
export type PickOutcome = { photos: DraftPhoto[]; rejected: number; failed: number; canceled: boolean };

/** ファイル選択ダイアログ。ユーザー操作の中で同期的に呼ぶ必要がある（iOS Safari の制約） */
function chooseFiles(multiple: boolean, camera: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = multiple;
    if (camera) input.setAttribute('capture', 'environment');
    input.style.display = 'none';
    let done = false;
    const finish = (files: File[]) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(files);
    };
    input.addEventListener('change', () => finish(Array.from(input.files ?? [])));
    input.addEventListener('cancel', () => finish([]));
    document.body.appendChild(input);
    input.click();
  });
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('画像を読み込めません'));
    img.src = url;
  });
}

/** 長辺 longEdge 以内に縮小（拡大はしない）。ブラウザは EXIF の向きを反映して描画する */
async function render(img: HTMLImageElement, longEdge: number, quality: number) {
  const w = img.naturalWidth, h = img.naturalHeight;
  const scale = Math.min(1, longEdge / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('画像を処理できません');
  ctx.drawImage(img, 0, 0, cw, ch);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', quality));
  if (!blob) throw new Error('画像を変換できません');
  return { blob, width: cw, height: ch };
}

async function importFile(file: File): Promise<DraftPhoto> {
  // 1) 撮影情報は縮小前に読む。日時は文字列のまま受け取り、端末のタイムゾーンで解釈しない
  let raw: Record<string, unknown> | null = null;
  try {
    raw = (await parseExif(file, {
      reviveValues: false,
      pick: ['DateTimeOriginal', 'OffsetTimeOriginal', 'DateTimeDigitized', 'OffsetTimeDigitized', 'OffsetTime', 'GPSDateStamp', 'GPSTimeStamp'],
    })) as Record<string, unknown> | null;
  } catch {
    raw = null;
  }
  const taken = extractTakenAt(raw);
  // 2) 閲覧用とサムネイルを作って保存
  const src = URL.createObjectURL(file);
  try {
    const img = await loadImage(src);
    const view = await render(img, VIEW_LONG_EDGE, 0.82);
    const thumb = await render(img, THUMB_LONG_EDGE, 0.7);
    const fileName = await uploadPhoto(view.blob);
    const thumbFileName = await uploadPhoto(thumb.blob);
    return {
      id: newId(), fileName, thumbFileName, width: view.width, height: view.height, isCover: false,
      takenLocal: taken.local, takenOffset: taken.offset, takenSource: taken.source,
      createdAt: new Date().toISOString(), isNew: true,
    };
  } finally {
    URL.revokeObjectURL(src);
  }
}

export async function pickAndImportPhotos(source: PickSource, currentCount: number, max: number): Promise<PickOutcome> {
  const room = max - currentCount;
  if (room <= 0) return { photos: [], rejected: 1, failed: 0, canceled: false };
  const files = await chooseFiles(room > 1 && source === 'library', source === 'camera');
  if (files.length === 0) return { photos: [], rejected: 0, failed: 0, canceled: true };
  const { accepted, rejected } = acceptPhotos(currentCount, files, max);
  const photos: DraftPhoto[] = [];
  let failed = 0;
  for (const f of accepted) {
    try {
      photos.push(await importFile(f));
    } catch (e) {
      console.warn(e);
      failed++;
    }
  }
  return { photos, rejected, failed, canceled: false };
}
