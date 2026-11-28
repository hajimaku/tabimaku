import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useMemo, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MemoryCard } from '../../../../components/MemoryCard';
import { ReorderItem, ReorderList } from '../../../../components/ReorderList';
import { colors, radius, space } from '../../../../components/theme';
import { Button, Card, Empty, Screen, styles, Totals } from '../../../../components/ui';
import { useData } from '../../../../components/useData';
import { getDayPage, resetToChrono, saveManualOrder, setDayNote } from '../../../../db/repo';
import { addDays, formatDateJa } from '../../../../lib/dates';
import { dayNumberOf } from '../../../../lib/days';
import { coverIndex, displayTitle } from '../../../../lib/memoryRules';
import { formatTotals } from '../../../../lib/money';
import { getDb } from '../../../../services/storage';

export default function DayScreen() {
  const { tripId, date } = useLocalSearchParams<{ tripId: string; date: string }>();
  const { data, error, reload } = useData((db) => getDayPage(db, tripId, date), `${tripId}|${date}`);
  const insets = useSafeAreaInsets();
  const [reorder, setReorder] = useState(false);
  const [scrollEnabled, setScrollEnabled] = useState(true);
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const pendingOrder = useRef<string[] | null>(null);

  const items: ReorderItem[] = useMemo(
    () =>
      (data?.memories ?? []).map((m) => ({
        id: m.id,
        title: displayTitle({ title: m.title, note: m.note, place: m.place, photoCount: m.photos.length }).text,
        subtitle: [m.time ?? '時刻なし', m.place.trim(), formatTotals(m.totals)].filter(Boolean).join('・'),
        thumb: m.photos.length ? m.photos[coverIndex(m.photos)].thumbFileName : null,
      })),
    [data],
  );

  if (error) return <Screen><Text style={{ color: colors.danger, padding: space.l }}>{error}</Text></Screen>;
  if (!data) return <Screen />;
  const { trip, info, memories, totals } = data;
  const dayNo = dayNumberOf(trip.startDate, trip.endDate, date);
  const prev = addDays(date, -1);
  const next = addDays(date, 1);
  const hasPrev = prev >= trip.startDate;
  const hasNext = next <= trip.endDate;

  const saveNote = async () => {
    if (noteDraft === null) return;
    const v = noteDraft;
    setNoteDraft(null);
    if (v !== info.note) {
      await setDayNote(await getDb(), tripId, date, v.trim());
      reload();
    }
  };

  const finishReorder = async () => {
    if (pendingOrder.current) {
      await saveManualOrder(await getDb(), tripId, date, pendingOrder.current);
      pendingOrder.current = null;
    }
    setReorder(false);
    reload();
  };

  const resetOrder = () => {
    Alert.alert('日時順に戻しますか？', '手動で並べた順番は解除されます（思い出の時刻は変わりません）。', [
      { text: 'やめる', style: 'cancel' },
      {
        text: '日時順に戻す',
        onPress: async () => {
          await resetToChrono(await getDb(), tripId, date);
          pendingOrder.current = null;
          setReorder(false);
          reload();
        },
      },
    ]);
  };

  const add = (quick?: 'camera' | 'library' | 'memo') =>
    router.push({ pathname: '/memory/new', params: { tripId, date, ...(quick ? { quick } : {}) } });

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: dayNo ? `${dayNo}日目` : '期間外の日',
          headerRight: () =>
            memories.length > 1 ? (
              <Pressable onPress={() => (reorder ? finishReorder() : setReorder(true))} hitSlop={10}>
                <Text style={{ color: colors.accent, fontSize: 16, fontWeight: '600' }}>{reorder ? '完了' : '並べ替え'}</Text>
              </Pressable>
            ) : null,
        }}
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={100}>
        <ScrollView
          scrollEnabled={scrollEnabled}
          contentContainerStyle={{ padding: space.l, paddingBottom: insets.bottom + 120 }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Pressable disabled={!hasPrev} onPress={() => router.replace(`/trip/${tripId}/day/${prev}`)} hitSlop={10}>
              <Text style={{ color: hasPrev ? colors.accent : 'transparent', fontSize: 15 }}>‹ 前の日</Text>
            </Pressable>
            <Pressable disabled={!hasNext} onPress={() => router.replace(`/trip/${tripId}/day/${next}`)} hitSlop={10}>
              <Text style={{ color: hasNext ? colors.accent : 'transparent', fontSize: 15 }}>次の日 ›</Text>
            </Pressable>
          </View>
          <Text style={[styles.h1, { marginTop: space.s }]}>{formatDateJa(date)}</Text>
          <Text style={[styles.sub, { marginTop: 2 }]}>
            {trip.title}
            {dayNo ? `・${dayNo}日目` : '・旅行期間外'}
          </Text>

          {/* 1日の感想 */}
          <Card style={{ marginTop: space.l }}>
            <Text style={styles.label}>この日の感想</Text>
            {noteDraft !== null ? (
              <>
                <TextInput
                  value={noteDraft}
                  onChangeText={setNoteDraft}
                  multiline
                  autoFocus
                  placeholder="どんな1日でしたか？"
                  placeholderTextColor={colors.inkFaint}
                  style={[styles.body, { minHeight: 90, textAlignVertical: 'top' }]}
                />
                <Button label="感想を保存" small onPress={saveNote} style={{ alignSelf: 'flex-end', marginTop: space.s }} />
              </>
            ) : (
              <Pressable onPress={() => setNoteDraft(info.note)}>
                <Text style={[styles.body, !info.note && { color: colors.inkFaint }]}>
                  {info.note || 'タップして1日の感想を書く（任意）'}
                </Text>
              </Pressable>
            )}
            <View style={{ height: 1, backgroundColor: colors.line, marginVertical: space.m }} />
            <Text style={styles.label}>この日の支出</Text>
            <Totals totals={totals} emptyText="記録なし" />
          </Card>

          <View style={{ marginTop: space.xl, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.m }}>
            <Text style={styles.h2}>思い出</Text>
            {info.sortMode === 'manual' || reorder ? (
              <Pressable onPress={resetOrder} hitSlop={8}>
                <Text style={{ color: colors.sage, fontWeight: '600' }}>日時順に戻す</Text>
              </Pressable>
            ) : (
              <Text style={styles.faint}>日時順</Text>
            )}
          </View>
          {info.sortMode === 'manual' && !reorder ? <Text style={[styles.faint, { marginBottom: space.m }]}>手動で並べた順に表示しています</Text> : null}

          {memories.length === 0 ? (
            <Empty title="まだ思い出がありません" body="下のボタンから、写真だけ・メモだけでも気軽に残せます。" />
          ) : reorder ? (
            <>
              <Text style={[styles.sub, { marginBottom: space.m }]}>右の ≡ をつかんで上下に動かすか、▲▼で並べ替えます。</Text>
              <ReorderList
                key={items.map((i) => i.id).join(',')}
                items={items}
                onChange={(ids) => (pendingOrder.current = ids)}
                onDragActive={(a) => setScrollEnabled(!a)}
              />
            </>
          ) : (
            memories.map((m) => <MemoryCard key={m.id} m={m} onPress={() => router.push(`/memory/${m.id}`)} />)
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {!reorder ? (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingBottom: insets.bottom + space.s, paddingTop: space.s, paddingHorizontal: space.l, backgroundColor: colors.bg, borderTopWidth: 1, borderTopColor: colors.line }}>
          <Button label="思い出を追加" icon="＋" onPress={() => add()} style={{ borderRadius: radius.l }} />
          <View style={{ flexDirection: 'row', gap: space.s, marginTop: space.s }}>
            <Button kind="secondary" small label="📷 撮る" onPress={() => add('camera')} style={{ flex: 1 }} />
            <Button kind="secondary" small label="🖼 写真だけ" onPress={() => add('library')} style={{ flex: 1 }} />
            <Button kind="secondary" small label="✎ メモだけ" onPress={() => add('memo')} style={{ flex: 1 }} />
          </View>
        </View>
      ) : null}
    </Screen>
  );
}
