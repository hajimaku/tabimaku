import { router, useFocusEffect } from 'expo-router';
import type { File } from 'expo-file-system';
import React, { useCallback, useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { colors, space } from '../components/theme';
import { Button, Card, Divider, Screen, styles } from '../components/ui';
import {
  exportBackup, inspectBackup, listSafetyBackupsAsync, pickBackupFile, restoreBackup, shareFile,
} from '../services/backup';

/** before-restore-20250701-101500.zip → 2025/07/01 10:15 */
function safetyLabel(name: string): string {
  const m = /(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/.exec(name);
  return m ? `${m[1]}/${m[2]}/${m[3]} ${m[4]}:${m[5]} の復元前データ` : name;
}

function describe(c: { trips: number; memories: number; photos: number }) {
  return `旅行 ${c.trips}件・思い出 ${c.memories}件・写真 ${c.photos}枚`;
}

export default function BackupScreen() {
  const [busy, setBusy] = useState<'export' | 'restore' | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [safety, setSafety] = useState<File[]>([]);

  useFocusEffect(useCallback(() => {
    listSafetyBackupsAsync().then(setSafety).catch(() => {});
  }, []));

  const doExport = async () => {
    setBusy('export');
    setStatus('バックアップを作成しています…');
    try {
      const { manifest } = await exportBackup();
      setStatus(`作成しました：${describe(manifest.counts)}\n共有シートで「"ファイル"に保存」を選ぶと、iPhoneやiCloud Driveに保存できます。`);
    } catch (e) {
      setStatus(null);
      Alert.alert('バックアップを作成できませんでした', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const startRestore = async (file: File) => {
    setBusy('restore');
    setStatus('バックアップの内容を確認しています…');
    try {
      const preview = await inspectBackup(file);
      setStatus(null);
      setBusy(null);
      Alert.alert(
        'このバックアップで置き換えますか？',
        `バックアップ（${preview.manifest.exportedAt.slice(0, 10)} 作成）\n${describe(preview.manifest.counts)}\n\n` +
          `現在のデータ\n${describe(preview.current)}\n\n` +
          '現在のデータはすべて置き換わります。置き換える前に、現在のデータを自動で退避します。',
        [
          { text: 'やめる', style: 'cancel' },
          {
            text: '置き換える',
            style: 'destructive',
            onPress: async () => {
              setBusy('restore');
              setStatus('復元しています…（アプリを閉じないでください）');
              try {
                await restoreBackup(file);
                listSafetyBackupsAsync().then(setSafety).catch(() => {});
                setStatus('復元しました。置き換え前のデータは下の「退避データ」に保存されています。');
                Alert.alert('復元しました', undefined, [{ text: 'OK', onPress: () => router.dismissTo('/') }]);
              } catch (e) {
                setStatus(null);
                Alert.alert('復元できませんでした', e instanceof Error ? e.message : String(e));
              } finally {
                setBusy(null);
              }
            },
          },
        ],
      );
    } catch (e) {
      setStatus(null);
      setBusy(null);
      Alert.alert(
        'このファイルは復元できません',
        `${e instanceof Error ? e.message : String(e)}\n\n現在のデータは変更していません。`,
      );
    }
  };

  const doPick = async () => {
    try {
      const file = await pickBackupFile();
      if (file) await startRestore(file);
    } catch (e) {
      Alert.alert('ファイルを開けませんでした', e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: space.l, paddingBottom: space.xxl * 2 }}>
        <Card>
          <Text style={styles.h2}>書き出す</Text>
          <Text style={[styles.body, { marginTop: space.s, color: colors.inkSoft }]}>
            すべての旅行・思い出・支出・写真を1つのファイル（.zip）にまとめます。
          </Text>
          <Button label="バックアップを作成して共有" onPress={doExport} busy={busy === 'export'} disabled={!!busy} style={{ marginTop: space.l }} />
        </Card>

        <Card style={{ marginTop: space.l }}>
          <Text style={styles.h2}>復元する</Text>
          <Text style={[styles.body, { marginTop: space.s, color: colors.inkSoft }]}>
            バックアップファイルを選ぶと、まず中身（写真を含む）を検証します。問題がなければ確認のうえで全体を置き換えます。壊れたファイルの場合は何も変更しません。
          </Text>
          <Button label="ファイルを選んで復元" kind="secondary" onPress={doPick} busy={busy === 'restore'} disabled={!!busy} style={{ marginTop: space.l }} />
        </Card>

        {status ? <Text style={[styles.body, { marginTop: space.l, color: colors.sage }]}>{status}</Text> : null}

        <Divider />
        <Text style={styles.h2}>退避データ</Text>
        <Text style={[styles.sub, { marginTop: space.xs, marginBottom: space.m }]}>
          復元の直前に自動で保存した、置き換え前のデータです（最新3件）。
        </Text>
        {safety.length === 0 ? <Text style={styles.faint}>まだありません</Text> : null}
        {safety.map((f) => (
          <Card key={f.uri} style={{ marginBottom: space.m }}>
            <Text style={styles.body}>{safetyLabel(f.name)}</Text>
            <View style={{ flexDirection: 'row', gap: space.s, marginTop: space.s }}>
              <Button small kind="secondary" label="共有・保存" onPress={() => shareFile(f).catch((e) => Alert.alert(String(e)))} style={{ flex: 1 }} />
              <Button small kind="secondary" label="このデータに戻す" disabled={!!busy} onPress={() => startRestore(f)} style={{ flex: 1 }} />
            </View>
          </Card>
        ))}

        <Divider />
        <Text style={styles.faint}>
          記録と写真はこのiPhoneのアプリ内にだけ保存されます（サーバーやiCloudへの自動同期はありません）。定期的にバックアップを書き出して「ファイル」に保存しておくと安心です。
        </Text>
      </ScrollView>
    </Screen>
  );
}
