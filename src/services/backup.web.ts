/** Web版のバックアップの切り替え（storage.web.ts と同じ基準） */
import * as A from './backupArtifact';
import * as L from './backupLocal';
import { WEB_TARGET } from './storage.web';

const impl = (WEB_TARGET === 'artifact' ? A : L) as typeof L;
export type WebBackupSource = L.WebBackupSource;
export const exportBackup = () => impl.exportBackup();
export const shareFile = (f: WebBackupSource) => impl.shareFile(f);
export const pickBackupFile = () => impl.pickBackupFile();
export const inspectBackup = (s: WebBackupSource) => impl.inspectBackup(s);
export const restoreBackup = (s: WebBackupSource) => impl.restoreBackup(s);
export const listSafetyBackupsAsync = () => impl.listSafetyBackupsAsync();
export const listSafetyBackups = () => impl.listSafetyBackups();
export const cleanupInterruptedRestore = () => impl.cleanupInterruptedRestore();
