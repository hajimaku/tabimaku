import { router, Stack } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, TextInputInstance, useWindowDimensions, View } from 'react-native';
import { deleteMemory, lastCurrencyOfTrip, saveMemory } from '../db/repo';
import { DateStr, formatDateJa, formatDateShort, splitLocalDateTime, TimeStr } from '../lib/dates';
import { formatOffset } from '../lib/exif';
import { newId } from '../lib/id';
import { canSaveMemory, suggestFromPhoto } from '../lib/memoryRules';
import { isValidCurrency, minorToInput, parseAmount, QUICK_CURRENCIES, sumExpenses } from '../lib/money';
import { MAX_PHOTOS, MemoryWithChildren, Trip } from '../lib/types';
import { DraftPhoto, pickAndImportPhotos, PickSource } from '../services/photos';
import { deletePhotoFiles, getDb } from '../services/storage';
import { DateTimeField } from './DateTimeField';
import { PhotoTimeEditor } from './PhotoTimeEditor';
import { colors, radius, space } from './theme';
import { Button, Chip, Divider, Field, Label, PhotoView, styles, Totals } from './ui';

type DraftExpense = { id: string; label: string; amountText: string; currency: string };

type Props = {
  trip: Trip;
  /** 編集時は既存の思い出 */
  memory?: MemoryWithChildren;
  /** 新規作成時の日付（日別ページの日付） */
  initialDate?: DateStr;
  quick?: 'camera' | 'library' | 'memo';
};

export function MemoryForm({ trip, memory, initialDate, quick }: Props) {
  const [date, setDate] = useState<DateStr>(memory?.date ?? initialDate ?? trip.startDate);
  const [time, setTime] = useState<TimeStr | null>(memory?.time ?? null);
  // ユーザーが日付・時刻を自分で操作したか。入力済みの時刻（time !== null）も写真追加で上書きしない
  const [touched, setTouched] = useState(false);
  const [title, setTitle] = useState(memory?.title ?? '');
  const [note, setNote] = useState(memory?.note ?? '');
  const [place, setPlace] = useState(memory?.place ?? '');
  const [photos, setPhotos] = useState<DraftPhoto[]>(() => (memory?.photos ?? []).map((p) => ({ ...p, isNew: false })));
  const [expenses, setExpenses] = useState<DraftExpense[]>(() =>
    (memory?.expenses ?? []).map((e) => ({ id: e.id, label: e.label, amountText: minorToInput(e.amountMinor, e.currency), currency: e.currency })),
  );
  const [defaultCurrency, setDefaultCurrency] = useState('JPY');
  const [importing, setImporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [mismatch, setMismatch] = useState<{ date: DateStr; time: TimeStr } | null>(null);
  const [editingPhoto, setEditingPhoto] = useState<string | null>(null);
  const noteRef = useRef<TextInputInstance>(null);
  // 写真3枚＋追加ボタンが1行に収まる大きさ（左右余白16×2、間隔8×3）
  const { width: screenW } = useWindowDimensions();
  const tile = Math.min(110, Math.floor((screenW - space.l * 2 - space.s * 3) / 4));
  const tileStyle = { width: tile, height: tile, borderRadius: radius.m };
  const saved = useRef(false);
  const photosRef = useRef(photos);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  useEffect(() => {
    getDb().then((db) => lastCurrencyOfTrip(db, trip.id)).then((c) => c && setDefaultCurrency(c)).catch(() => {});
  }, [trip.id]);

  // 保存せずに閉じた場合、今回取り込んだ写真ファイルを削除する
  useEffect(() => () => {
    if (!saved.current) deletePhotoFiles(photosRef.current.filter((p) => p.isNew).flatMap((p) => [p.fileName, p.thumbFileName]));
  }, []);

  const inTrip = (d: DateStr) => d >= trip.startDate && d <= trip.endDate;

  const addPhotos = async (source: PickSource) => {
    if (photosRef.current.length >= MAX_PHOTOS) {
      Alert.alert('写真は3枚までです', '追加するには、先にどれかを削除してください。');
      return;
    }
    setImporting(true);
    try {
      const before = photosRef.current;
      const r = await pickAndImportPhotos(source, before.length, MAX_PHOTOS);
      if (r.canceled) return;
      const next = [...before, ...r.photos];
      if (!next.some((p) => p.isCover) && next.length) next[0] = { ...next[0], isCover: true };
      setPhotos(next);
      const msgs: string[] = [];
      if (r.rejected) msgs.push(`写真は1つの思い出に${MAX_PHOTOS}枚までのため、${r.rejected}枚は追加しませんでした。`);
      if (r.failed) msgs.push(`${r.failed}枚の写真を読み込めませんでした。`);
      // 最初に添付した写真の撮影日時を初期値として提案（入力済みは上書きしない）
      const first = r.photos[0];
      if (before.length === 0 && first) {
        const s = suggestFromPhoto({ date, time, touched }, first.takenLocal);
        if (s.suggestedTime) {
          setTime(s.next.time);
          msgs.push(`写真の撮影時刻（${s.next.time}）を思い出の時刻にしました。`);
        }
      }
      // 日別ページと撮影日が違う写真があれば、移動の選択肢を出す（勝手に移動しない）
      const other = r.photos.find((p) => p.takenLocal && splitLocalDateTime(p.takenLocal).date !== date);
      if (other?.takenLocal) {
        const t = splitLocalDateTime(other.takenLocal);
        setMismatch({ date: t.date, time: t.time });
      }
      setNotice(msgs.join('\n') || null);
    } catch (e) {
      Alert.alert('写真を追加できませんでした', e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
    }
  };

  // 「写真だけ」「メモだけ」のクイック追加
  const quickDone = useRef(false);
  useEffect(() => {
    if (quickDone.current) return;
    quickDone.current = true;
    // モーダルの表示アニメーション中にピッカーを開くと iOS で失敗することがあるので少し待つ
    // Web ではファイル選択はタップの中でしか開けないため、自動では開かない
    if ((quick === 'camera' || quick === 'library') && Platform.OS !== 'web') setTimeout(() => addPhotos(quick), 550);
    else if (quick === 'memo') setTimeout(() => noteRef.current?.focus(), 350);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const removePhoto = (id: string) => {
    const p = photos.find((x) => x.id === id);
    if (!p) return;
    let next = photos.filter((x) => x.id !== id);
    if (p.isCover && next.length) next = next.map((x, i) => ({ ...x, isCover: i === 0 }));
    setPhotos(next);
    if (p.isNew) deletePhotoFiles([p.fileName, p.thumbFileName]);
  };

  const photoMenu = (p: DraftPhoto) => {
    Alert.alert('写真', undefined, [
      ...(p.isCover ? [] : [{ text: '代表写真にする', onPress: () => setPhotos(photos.map((x) => ({ ...x, isCover: x.id === p.id }))) }]),
      { text: p.takenLocal ? '撮影日時を修正' : '撮影日時を入力', onPress: () => setEditingPhoto(p.id) },
      { text: '削除', style: 'destructive' as const, onPress: () => removePhoto(p.id) },
      { text: 'キャンセル', style: 'cancel' as const },
    ]);
  };

  const expenseErrors = useMemo(
    () => expenses.map((e) => {
      if (!isValidCurrency(e.currency)) return '通貨コードが不正です';
      const r = parseAmount(e.amountText, e.currency);
      return r.ok ? null : r.error;
    }),
    [expenses],
  );
  const liveTotals = useMemo(
    () => sumExpenses(expenses.map((e) => {
      const r = parseAmount(e.amountText, e.currency);
      return { amountMinor: r.ok ? r.minor : null, currency: e.currency };
    })),
    [expenses],
  );

  const updateExpense = (id: string, patch: Partial<DraftExpense>) =>
    setExpenses((list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  const addExpense = () =>
    setExpenses((list) => [...list, { id: newId(), label: '', amountText: '', currency: list[list.length - 1]?.currency ?? defaultCurrency }]);

  const otherCurrency = (id: string) => {
    Alert.prompt('通貨コード', '3文字の通貨コードを入力（例：USD, CHF, KRW）', (text) => {
      const c = (text ?? '').trim().toUpperCase();
      if (isValidCurrency(c)) updateExpense(id, { currency: c });
      else Alert.alert('通貨コードはアルファベット3文字で入力してください');
    });
  };

  const canSave = canSaveMemory(photos.length, note) && expenseErrors.every((e) => !e) && !importing;

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const db = await getDb();
      const { removedFiles } = await saveMemory(db, {
        id: memory?.id ?? null,
        tripId: trip.id,
        date,
        time,
        title,
        note,
        place,
        photos: photos.map(({ isNew: _n, ...p }) => p),
        expenses: expenses
          // 内容も金額も空の行は保存しない
          .filter((e) => e.label.trim() || e.amountText.trim())
          .map((e) => {
            const r = parseAmount(e.amountText, e.currency);
            return { id: e.id, label: e.label, currency: e.currency, amountMinor: r.ok ? r.minor : null };
          }),
      });
      saved.current = true;
      deletePhotoFiles(removedFiles);
      router.back();
    } catch (e) {
      Alert.alert('保存できませんでした', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = () => {
    if (!memory) return;
    Alert.alert('この思い出を削除しますか？', '写真と支出も削除されます。元に戻せません。', [
      { text: 'やめる', style: 'cancel' },
      {
        text: '削除する',
        style: 'destructive',
        onPress: async () => {
          const files = await deleteMemory(await getDb(), memory.id);
          saved.current = true;
          deletePhotoFiles([...files, ...photos.filter((p) => p.isNew).flatMap((p) => [p.fileName, p.thumbFileName])]);
          router.dismissTo(`/trip/${trip.id}/day/${memory.date}`);
        },
      },
    ]);
  };

  const editing = photos.find((p) => p.id === editingPhoto) ?? null;

  return (
    <>
      <Stack.Screen
        options={{
          headerLeft: () => (
            <Pressable onPress={() => router.back()} hitSlop={10}>
              <Text style={{ color: colors.accent, fontSize: 16 }}>キャンセル</Text>
            </Pressable>
          ),
          headerRight: () => (
            <Pressable onPress={save} disabled={!canSave || saving} hitSlop={10}>
              <Text style={{ color: canSave ? colors.accent : colors.inkFaint, fontSize: 16, fontWeight: '700' }}>保存</Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView
        contentContainerStyle={{ padding: space.l, paddingBottom: 80 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
      >
        {/* 写真 */}
        <Label>{`写真（${photos.length}/${MAX_PHOTOS}）`}</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.s, marginBottom: space.s }}>
          {photos.map((p) => (
            <Pressable key={p.id} onPress={() => photoMenu(p)} style={{ width: tile }}>
              <PhotoView fileName={p.thumbFileName} style={[tileStyle, p.isCover && { borderColor: colors.accent, borderWidth: 2 }]} />
              {p.isCover ? <Text style={f.cover}>代表</Text> : null}
              <Text style={[styles.faint, { marginTop: 2 }, !p.takenLocal && { color: colors.danger }]} numberOfLines={2}>
                {p.takenLocal
                  ? `${formatDateShort(p.takenLocal.slice(0, 10))} ${p.takenLocal.slice(11, 16)}${p.takenOffset ? ` ${formatOffset(p.takenOffset)}` : ''}${p.takenSource === 'manual' ? '（手入力）' : ''}`
                  : '撮影日時不明'}
              </Text>
            </Pressable>
          ))}
          {importing ? (
            <View style={[tileStyle, f.addBox]}><ActivityIndicator color={colors.accent} /></View>
          ) : photos.length < MAX_PHOTOS ? (
            <>
              <Pressable style={[tileStyle, f.addBox]} onPress={() => addPhotos('library')} accessibilityLabel="写真を選ぶ">
                <Text style={f.addText}>＋{'\n'}写真</Text>
              </Pressable>
              <Pressable style={[tileStyle, f.addBox]} onPress={() => addPhotos('camera')} accessibilityLabel="撮影する">
                <Text style={f.addText}>📷{'\n'}撮影</Text>
              </Pressable>
            </>
          ) : null}
        </View>
        {photos.length ? <Text style={[styles.faint, { marginBottom: space.s }]}>写真をタップ：代表写真の選択・撮影日時の修正・削除</Text> : null}
        {notice ? <Text style={f.notice}>{notice}</Text> : null}
        {mismatch ? (
          <View style={f.banner}>
            <Text style={styles.body}>
              {`この写真は ${formatDateJa(mismatch.date, false)} ${mismatch.time} に撮影されています（いまの日付は ${formatDateJa(date, false)}）。`}
            </Text>
            {inTrip(mismatch.date) ? (
              <View style={{ flexDirection: 'row', gap: space.s, marginTop: space.s }}>
                <Button
                  small
                  label={`${formatDateShort(mismatch.date)} のページへ移す`}
                  onPress={() => {
                    setDate(mismatch.date);
                    if (!touched && time === null) setTime(mismatch.time);
                    setMismatch(null);
                  }}
                  style={{ flex: 1 }}
                />
                <Button small kind="secondary" label="このまま" onPress={() => setMismatch(null)} />
              </View>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.s }}>
                <Text style={[styles.sub, { flex: 1 }]}>撮影日は旅行期間外です。必要なら写真の撮影日時を確認してください。</Text>
                <Button small kind="secondary" label="閉じる" onPress={() => setMismatch(null)} />
              </View>
            )}
          </View>
        ) : null}

        <Divider />
        <Field
          ref={noteRef}
          label="メモ"
          value={note}
          onChangeText={setNote}
          multiline
          placeholder="感じたこと、食べたもの、会った人…"
        />
        <Field label="タイトル（任意）" value={title} onChangeText={setTitle} placeholder="例：カフェで朝食" returnKeyType="done" />
        <Field label="場所（任意）" value={place} onChangeText={setPlace} placeholder="店名・地名など" returnKeyType="done" />
        <View style={{ flexDirection: 'row', gap: space.m }}>
          <DateTimeField
            mode="date"
            label="日付"
            value={date}
            minDate={inTrip(date) ? trip.startDate : undefined}
            maxDate={inTrip(date) ? trip.endDate : undefined}
            onChange={(v) => {
              setDate(v);
              setTouched(true);
            }}
          />
          <DateTimeField
            mode="time"
            label="時刻（任意）"
            value={time}
            baseDate={date}
            onChange={(v) => {
              setTime(v);
              setTouched(true);
            }}
          />
        </View>

        <Divider />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: space.s }}>
          <Label style={{ marginBottom: 0 }}>支出</Label>
          {expenses.length ? <Totals totals={liveTotals} /> : null}
        </View>
        {expenses.map((e, i) => (
          <View key={e.id} style={f.expense}>
            <View style={{ flexDirection: 'row', gap: space.s }}>
              <TextInput
                value={e.label}
                onChangeText={(v) => updateExpense(e.id, { label: v })}
                placeholder="内容（例：コーヒー）"
                placeholderTextColor={colors.inkFaint}
                style={[styles.input, { flex: 1, minWidth: 0 }]}
              />
              <TextInput
                value={e.amountText}
                onChangeText={(v) => updateExpense(e.id, { amountText: v })}
                placeholder="金額"
                placeholderTextColor={colors.inkFaint}
                keyboardType="decimal-pad"
                style={[styles.input, { width: 116, textAlign: 'right' }, expenseErrors[i] ? { borderColor: colors.danger } : null]}
              />
            </View>
            {expenseErrors[i] ? <Text style={styles.error}>{expenseErrors[i]}</Text> : null}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: space.s }}>
              {QUICK_CURRENCIES.map((c) => (
                <Chip key={c} label={c} selected={e.currency === c} onPress={() => updateExpense(e.id, { currency: c })} />
              ))}
              <Chip
                label={(QUICK_CURRENCIES as readonly string[]).includes(e.currency) ? 'その他' : e.currency}
                selected={!(QUICK_CURRENCIES as readonly string[]).includes(e.currency)}
                onPress={() => otherCurrency(e.id)}
              />
              <View style={{ flex: 1 }} />
              <Pressable onPress={() => setExpenses((l) => l.filter((x) => x.id !== e.id))} hitSlop={8} style={{ marginBottom: space.s }}>
                <Text style={{ color: colors.danger }}>削除</Text>
              </Pressable>
            </View>
          </View>
        ))}
        <Button kind="secondary" small label="＋ 支出を追加" onPress={addExpense} style={{ alignSelf: 'flex-start' }} />
        {expenses.length ? <Text style={[styles.faint, { marginTop: space.s }]}>金額を空欄にすると「未入力」として扱い、0 とは区別します。</Text> : null}

        <View style={{ marginTop: space.xl }}>
          {!canSaveMemory(photos.length, note) ? (
            <Text style={[styles.sub, { textAlign: 'center', marginBottom: space.s }]}>写真を1枚以上、またはメモを入力すると保存できます</Text>
          ) : null}
          <Button label="保存する" onPress={save} disabled={!canSave} busy={saving} />
          {memory ? <Button label="この思い出を削除" kind="ghost" onPress={remove} style={{ marginTop: space.m }} /> : null}
        </View>
      </ScrollView>

      <PhotoTimeEditor
        visible={!!editing}
        initial={editing?.takenLocal ?? null}
        fallbackDate={date}
        onCancel={() => setEditingPhoto(null)}
        onSave={(v) => {
          setPhotos((list) => list.map((p) => (p.id === editingPhoto ? { ...p, takenLocal: v, takenOffset: null, takenSource: 'manual' } : p)));
          const d = splitLocalDateTime(v);
          if (d.date !== date) setMismatch({ date: d.date, time: d.time });
          setEditingPhoto(null);
        }}
      />
    </>
  );
}

const f = StyleSheet.create({
  addBox: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.inkFaint, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paper },
  addText: { textAlign: 'center', color: colors.inkSoft, fontWeight: '600', lineHeight: 20 },
  cover: { position: 'absolute', top: 6, left: 6, backgroundColor: colors.accent, color: colors.white, fontSize: 11, fontWeight: '700', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4, overflow: 'hidden' },
  notice: { backgroundColor: colors.sageSoft, color: colors.ink, padding: space.m, borderRadius: radius.m, marginBottom: space.s, lineHeight: 20 },
  banner: { backgroundColor: colors.accentSoft, padding: space.m, borderRadius: radius.m, marginBottom: space.s },
  expense: { backgroundColor: colors.paperDeep, padding: space.m, borderRadius: radius.m, marginBottom: space.m },
});
