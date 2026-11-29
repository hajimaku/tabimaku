import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { FlatList, Modal, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, space } from '../../../components/theme';
import { Button, Card, Divider, PhotoView, Screen, styles, Totals } from '../../../components/ui';
import { useData } from '../../../components/useData';
import { getMemory, getTripOverview, moveMemory } from '../../../db/repo';
import { formatDateJa, formatDateShort, weekdayJa } from '../../../lib/dates';
import { formatOffset } from '../../../lib/exif';
import { coverIndex, displayTitle } from '../../../lib/memoryRules';
import { formatMoney, sumExpenses } from '../../../lib/money';
import { getDb } from '../../../services/storage';

export default function MemoryDetailScreen() {
  const { memoryId } = useLocalSearchParams<{ memoryId: string }>();
  const { data, reload } = useData(async (db) => {
    const m = await getMemory(db, memoryId);
    const ov = m ? await getTripOverview(db, m.tripId) : null;
    return m && ov ? { m, ov } : null;
  }, memoryId);
  const { width, height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [viewer, setViewer] = useState<number | null>(null);
  const [moving, setMoving] = useState(false);

  if (!data) return <Screen />;
  const { m, ov } = data;
  const title = displayTitle({ title: m.title, note: m.note, place: m.place, photoCount: m.photos.length });
  const totals = sumExpenses(m.expenses);
  const dayNo = ov.days.find((d) => d.date === m.date)?.dayNumber ?? null;
  const ci = coverIndex(m.photos);
  const ordered = m.photos.length ? [m.photos[ci], ...m.photos.filter((_, i) => i !== ci)] : [];
  // 写真の中で一番縦長のものに合わせる（横長だけなら余白が出ない）
  const pagerHeight = Math.min(width * 1.1, Math.max(...ordered.map((p) => (width * p.height) / Math.max(1, p.width)), 0));

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: dayNo ? `${dayNo}日目の思い出` : '思い出',
          headerRight: () => (
            <Pressable onPress={() => router.push(`/memory/${m.id}/edit`)} hitSlop={10}>
              <Text style={{ color: colors.accent, fontSize: 16, fontWeight: '600' }}>編集</Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + space.xxl }}>
        {ordered.length ? (
          <FlatList
            data={ordered}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            keyExtractor={(p) => p.id}
            renderItem={({ item, index }) => (
              <Pressable onPress={() => setViewer(index)}>
                {/* 縦長の写真も切らずに全体を見せる（高さは画面幅の1.1倍まで） */}
                <PhotoView fileName={item.fileName} contentFit="contain" style={{ width, height: pagerHeight, backgroundColor: colors.paperDeep }} />
              </Pressable>
            )}
          />
        ) : null}
        <View style={{ padding: space.l }}>
          {ordered.length > 1 ? <Text style={[styles.faint, { marginBottom: space.s }]}>{`← 横にスワイプで写真 ${ordered.length}枚・タップで拡大`}</Text> : null}
          <Text style={[styles.h1, title.isFallback && { color: colors.inkSoft }]}>{title.text}</Text>
          <Text style={[styles.sub, { marginTop: space.xs }]}>
            {formatDateJa(m.date)}
            {m.time ? `　${m.time}` : '　時刻なし'}
          </Text>
          {m.place.trim() ? <Text style={[styles.sub, { marginTop: 2 }]}>{`📍 ${m.place}`}</Text> : null}
          {m.note.trim() ? <Text style={[styles.body, { marginTop: space.l }]}>{m.note}</Text> : null}

          {m.expenses.length ? (
            <Card style={{ marginTop: space.xl }}>
              <Text style={styles.label}>支出</Text>
              {m.expenses.map((e) => (
                <View key={e.id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
                  <Text style={styles.body}>{e.label || '（内容なし）'}</Text>
                  <Text style={[styles.body, e.amountMinor === null && { color: colors.inkFaint }]}>
                    {e.amountMinor === null ? `未入力（${e.currency}）` : formatMoney(e.amountMinor, e.currency)}
                  </Text>
                </View>
              ))}
              <Divider />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={styles.label}>合計</Text>
                <Totals totals={totals} />
              </View>
            </Card>
          ) : null}

          {m.photos.length ? (
            <View style={{ marginTop: space.xl }}>
              <Text style={styles.label}>写真の撮影日時</Text>
              {ordered.map((p, i) => (
                <Text key={p.id} style={[styles.sub, { marginTop: 2 }]}>
                  {`${i + 1}枚目：`}
                  {p.takenLocal
                    ? `${formatDateShort(p.takenLocal.slice(0, 10))}（${weekdayJa(p.takenLocal.slice(0, 10))}）${p.takenLocal.slice(11, 16)}`
                      + (p.takenOffset ? `（${formatOffset(p.takenOffset)}）` : '（現地時刻・時差情報なし）')
                      + (p.takenSource === 'manual' ? '・手入力' : '')
                    : '撮影日時不明'}
                </Text>
              ))}
            </View>
          ) : null}

          <View style={{ flexDirection: 'row', gap: space.s, marginTop: space.xl }}>
            <Button kind="secondary" label="編集する" onPress={() => router.push(`/memory/${m.id}/edit`)} style={{ flex: 1 }} />
            <Button kind="secondary" label="別の日へ移動" onPress={() => setMoving(true)} style={{ flex: 1 }} />
          </View>
        </View>
      </ScrollView>

      {/* 全画面の写真ビューア */}
      <Modal visible={viewer !== null} animationType="fade" onRequestClose={() => setViewer(null)}>
        <View style={{ flex: 1, backgroundColor: '#1d1813' }}>
          <FlatList
            data={ordered}
            horizontal
            pagingEnabled
            initialScrollIndex={viewer ?? 0}
            getItemLayout={(_d, i) => ({ length: width, offset: width * i, index: i })}
            keyExtractor={(p) => p.id}
            renderItem={({ item }) => (
              <View style={{ width, height: windowHeight, justifyContent: 'center' }}>
                <PhotoView fileName={item.fileName} contentFit="contain" style={{ width, height: windowHeight, backgroundColor: 'transparent' }} />
              </View>
            )}
          />
          <Pressable onPress={() => setViewer(null)} style={{ position: 'absolute', top: insets.top + 8, right: 16, padding: 10 }} hitSlop={10}>
            <Text style={{ color: colors.white, fontSize: 17, fontWeight: '600' }}>閉じる</Text>
          </Pressable>
        </View>
      </Modal>

      {/* 別の日へ移動 */}
      <Modal visible={moving} transparent animationType="slide" onRequestClose={() => setMoving(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(40,30,20,0.35)', justifyContent: 'flex-end' }} onPress={() => setMoving(false)}>
          <Pressable style={{ backgroundColor: colors.paper, maxHeight: '70%', borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: space.l, paddingBottom: insets.bottom + space.l }} onPress={() => {}}>
            <Text style={styles.h2}>どの日に移動しますか？</Text>
            <Text style={[styles.sub, { marginVertical: space.s }]}>時刻や写真の撮影日時は変わりません。</Text>
            <ScrollView>
              {ov.days.map((d) => (
                <Pressable
                  key={d.date}
                  disabled={d.date === m.date}
                  onPress={async () => {
                    await moveMemory(await getDb(), m.id, d.date);
                    setMoving(false);
                    reload();
                  }}
                  style={({ pressed }) => ({
                    paddingVertical: 12, paddingHorizontal: space.m, borderRadius: radius.m,
                    backgroundColor: d.date === m.date ? colors.paperDeep : pressed ? colors.accentSoft : 'transparent',
                  })}
                >
                  <Text style={[styles.body, d.date === m.date && { color: colors.inkFaint }]}>
                    {`${d.dayNumber ? `${d.dayNumber}日目` : '期間外'}　${formatDateJa(d.date, false)}${d.date === m.date ? '（現在）' : ''}`}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}
