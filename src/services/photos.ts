import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { extractTakenAt } from '../lib/exif';
import { newId } from '../lib/id';
import { acceptPhotos } from '../lib/memoryRules';
import type { Photo } from '../lib/types';
import { photoFile } from './storage';

export const VIEW_LONG_EDGE = 1600;
export const VIEW_QUALITY = 0.82;
export const THUMB_LONG_EDGE = 480;
export const THUMB_QUALITY = 0.7;

/** 編集中の写真（保存前）。isNew は今回の編集で作ったファイルか */
export type DraftPhoto = Omit<Photo, 'memoryId' | 'position'> & { isNew: boolean };

export type PickSource = 'library' | 'camera';

export type PickOutcome = { photos: DraftPhoto[]; rejected: number; failed: number; canceled: boolean };

/**
 * 写真を選び（または撮影し）、撮影情報を読み取ってから閲覧用サイズに変換してアプリ領域へ保存する。
 * 端末の写真ライブラリの元画像は変更しない。
 */
export async function pickAndImportPhotos(source: PickSource, currentCount: number, max: number): Promise<PickOutcome> {
  const room = max - currentCount;
  if (room <= 0) return { photos: [], rejected: 1, failed: 0, canceled: false };
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    exif: true,
    quality: 1,
    allowsEditing: false,
  };
  let result: ImagePicker.ImagePickerResult;
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('カメラの使用が許可されていません。設定アプリで許可してください。');
    result = await ImagePicker.launchCameraAsync(options);
  } else {
    result = await ImagePicker.launchImageLibraryAsync({
      ...options,
      allowsMultipleSelection: room > 1,
      selectionLimit: room,
      orderedSelection: true,
    });
  }
  if (result.canceled || !result.assets) return { photos: [], rejected: 0, failed: 0, canceled: true };
  // selectionLimit が効かない環境に備えて、ここでも上限を守る
  const { accepted, rejected } = acceptPhotos(currentCount, result.assets, max);
  const photos: DraftPhoto[] = [];
  let failed = 0;
  for (const asset of accepted) {
    try {
      photos.push(await importAsset(asset));
    } catch (e) {
      console.warn('写真の取り込みに失敗', e);
      failed++;
    }
  }
  return { photos, rejected, failed, canceled: false };
}

/**
 * 長辺 longEdge 以内に縮小して JPEG で保存する。
 * 読み込み時の maxWidth/maxHeight 指定により、iOS では
 *  - EXIF の向きを画素に反映（縦横比・向きを保持）
 *  - 収まっている画像は拡大しない
 *  - 元の大きな画像をメモリに丸ごと展開しない
 * が行われる。
 */
async function renderTo(uri: string, longEdge: number, quality: number, fileName: string) {
  const ctx = ImageManipulator.manipulate(uri, { maxWidth: longEdge, maxHeight: longEdge });
  const ref = await ctx.renderAsync();
  const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: quality });
  const dest = photoFile(fileName);
  if (dest.exists) dest.delete();
  new File(saved.uri).move(dest);
  return { width: saved.width, height: saved.height };
}

async function importAsset(asset: ImagePicker.ImagePickerAsset): Promise<DraftPhoto> {
  // 1) 撮影情報はリサイズ前に読む（リサイズ後の JPEG には EXIF が残らないため）
  const taken = extractTakenAt(asset.exif as Record<string, unknown> | null | undefined);
  const id = newId();
  const fileName = `${id}.jpg`;
  const thumbFileName = `${id}_t.jpg`;
  // 2) 閲覧用（長辺1600px）とサムネイル（一覧用）を作成してアプリ領域へ保存
  const view = await renderTo(asset.uri, VIEW_LONG_EDGE, VIEW_QUALITY, fileName);
  await renderTo(photoFile(fileName).uri, THUMB_LONG_EDGE, THUMB_QUALITY, thumbFileName);
  return {
    id,
    fileName,
    thumbFileName,
    width: view.width,
    height: view.height,
    isCover: false,
    takenLocal: taken.local,
    takenOffset: taken.offset,
    takenSource: taken.source,
    createdAt: new Date().toISOString(),
    isNew: true,
  };
}
