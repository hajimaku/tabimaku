import { router, Stack } from 'expo-router';
import React from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, space } from '../components/theme';
import { Button, Card, Empty, PhotoView, Screen, styles, Totals } from '../components/ui';
import { useData } from '../components/useData';
import { listTrips } from '../db/repo';
import { diffDays, formatDateJa, formatDateShort } from '../lib/dates';

export default function TripListScreen() {
  const { data, error } = useData((db) => listTrips(db), '');
  const insets = useSafeAreaInsets();

  return (
    <Screen>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={() => router.push('/backup')} hitSlop={10} accessibilityLabel="バックアップ">
              <Text style={{ color: colors.accent, fontSize: 16, fontWeight: '600' }}>バックアップ</Text>
            </Pressable>
          ),
        }}
      />
      {error ? <Text style={{ color: colors.danger, padding: space.l }}>{error}</Text> : null}
      <FlatList
        data={data ?? []}
        keyExtractor={(t) => t.id}
        contentContainerStyle={{ padding: space.l, paddingBottom: insets.bottom + 100 }}
        ListEmptyComponent={
          data ? <Empty title="まだ旅の記録がありません" body={'下の「新しい旅をはじめる」から\n旅行を登録しましょう。'} /> : undefined
        }
        renderItem={({ item }) => (
          <Card onPress={() => router.push(`/trip/${item.id}`)} style={{ marginBottom: space.l, padding: 0, overflow: 'hidden' }}>
            {item.coverThumb ? (
              <PhotoView fileName={item.coverThumb} style={{ height: 140, width: '100%' }} />
            ) : (
              <View style={{ height: 10, backgroundColor: colors.accentSoft }} />
            )}
            <View style={{ padding: space.l }}>
              <Text style={styles.h2} numberOfLines={2}>{item.title || '無題の旅'}</Text>
              <Text style={[styles.sub, { marginTop: space.xs }]}>
                {formatDateJa(item.startDate)} 〜 {formatDateShort(item.endDate)}（{diffDays(item.startDate, item.endDate) + 1}日間）
              </Text>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space.s, alignItems: 'flex-end' }}>
                <Text style={styles.faint}>思い出 {item.memoryCount}件</Text>
                <Totals totals={item.totals} compact style={{ fontSize: 14, flexShrink: 1, textAlign: 'right', marginLeft: space.s }} />
              </View>
            </View>
          </Card>
        )}
      />
      <View style={{ position: 'absolute', left: space.l, right: space.l, bottom: insets.bottom + space.m }}>
        <Button label="新しい旅をはじめる" icon="＋" onPress={() => router.push('/trip/new')} style={{ borderRadius: radius.l }} />
      </View>
    </Screen>
  );
}
