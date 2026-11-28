import { router } from 'expo-router';
import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { createTrip, deleteTrip, memoryDatesOfTrip, updateTrip } from '../db/repo';
import { addDays, DateStr, diffDays, todayLocal } from '../lib/dates';
import { countOutOfRange, validateTripDates } from '../lib/days';
import type { Trip } from '../lib/types';
import { deletePhotoFiles, getDb } from '../services/storage';
import { DateTimeField } from './DateTimeField';
import { colors, space } from './theme';
import { Button, Divider, Field, styles } from './ui';

export function TripForm({ trip }: { trip?: Trip }) {
  const [title, setTitle] = useState(trip?.title ?? '');
  const [start, setStart] = useState<DateStr>(trip?.startDate ?? todayLocal());
  const [end, setEnd] = useState<DateStr>(trip?.endDate ?? addDays(todayLocal(), 2));
  const [busy, setBusy] = useState(false);
  const err = validateTripDates(start, end);
  const titleErr = title.trim() ? null : 'タイトルを入力してください';

  const doSave = async () => {
    setBusy(true);
    try {
      const db = await getDb();
      if (trip) {
        await updateTrip(db, trip.id, { title, startDate: start, endDate: end });
        router.back();
      } else {
        const t = await createTrip(db, { title, startDate: start, endDate: end });
        router.replace(`/trip/${t.id}`);
      }
    } catch (e) {
      Alert.alert('保存できませんでした', e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (err || titleErr) return;
    if (trip && (start !== trip.startDate || end !== trip.endDate)) {
      const n = countOutOfRange(start, end, await memoryDatesOfTrip(await getDb(), trip.id));
      if (n > 0) {
        Alert.alert(
          '日程を変更します',
          `${n}件の思い出が新しい期間の外になります。\n削除はされず、旅の詳細に「期間外」の日として残ります。`,
          [{ text: 'やめる', style: 'cancel' }, { text: '変更する', onPress: doSave }],
        );
        return;
      }
    }
    doSave();
  };

  const remove = () => {
    if (!trip) return;
    Alert.alert('この旅を削除しますか？', `「${trip.title}」のすべての思い出・写真・支出が削除されます。元に戻せません。`, [
      { text: 'やめる', style: 'cancel' },
      {
        text: '削除する',
        style: 'destructive',
        onPress: async () => {
          const files = await deleteTrip(await getDb(), trip.id);
          deletePhotoFiles(files);
          router.dismissTo('/');
        },
      },
    ]);
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: space.l }} keyboardShouldPersistTaps="handled">
        <Field label="タイトル" value={title} onChangeText={setTitle} placeholder="例：初夏のパリ・ロンドン" returnKeyType="done" autoFocus={!trip} />
        <View style={{ flexDirection: 'row', gap: space.m }}>
          <DateTimeField
            mode="date"
            label="開始日"
            value={start}
            onChange={(v) => {
              // 期間の長さを保って終了日も動かす
              const len = diffDays(start, end);
              setStart(v);
              if (!trip || end < v) setEnd(addDays(v, Math.max(0, len)));
            }}
          />
          <DateTimeField mode="date" label="終了日" value={end} onChange={setEnd} minDate={start} />
        </View>
        {err ? <Text style={{ color: colors.danger, marginBottom: space.m }}>{err}</Text> : (
          <Text style={[styles.sub, { marginBottom: space.l }]}>{diffDays(start, end) + 1}日間の日別ページを作ります</Text>
        )}
        <Button label={trip ? '保存する' : '旅をつくる'} onPress={save} disabled={!!err || !!titleErr} busy={busy} />
        {trip ? (
          <>
            <Divider />
            <Button label="この旅を削除" kind="ghost" onPress={remove} />
          </>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
