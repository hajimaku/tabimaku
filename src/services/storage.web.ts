/**
 * Web版の保存層の切り替え。ビルド時の EXPO_PUBLIC_WEB_TARGET で決まる。
 *  - 'artifact': claude.ai の公開ページ（アカウント側に保存）
 *  - それ以外  : GitHub Pages などの単体Webアプリ（iPhone の中に保存）
 */
import * as A from './storageArtifact';
import * as L from './storageLocal';

export const WEB_TARGET: 'artifact' | 'local' = process.env.EXPO_PUBLIC_WEB_TARGET === 'artifact' ? 'artifact' : 'local';
const impl = WEB_TARGET === 'artifact' ? A : L;

export type SaveState = L.SaveState;
export const PHOTO_DIR_NAME = 'photos';
export const getDb = () => impl.getDb();
export const photoUri = (n: string) => impl.photoUri(n);
export const photoFile = (n: string) => impl.photoFile(n);
export const photosDir = () => impl.photosDir();
export const uploadPhoto = (b: Blob) => impl.uploadPhoto(b);
export const deletePhotoFiles = (n: readonly string[]) => impl.deletePhotoFiles(n);
export const cleanupOrphanPhotos = () => impl.cleanupOrphanPhotos();
export const onSaveState = (fn: (s: SaveState) => void) => impl.onSaveState(fn);
