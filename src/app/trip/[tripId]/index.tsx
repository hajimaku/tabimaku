import { router, Stack, useLocalSearchParams } from 'expo-router';
import React from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { colors, radius, space } from '../../../components/theme';
import { Card, PhotoView, Screen, styles, Totals } from '../../../components/ui';
import { useData } from '../../../components/useData';
import { getTripOverview } from '../../../db/repo';
import { diffDays, formatDateJa, formatDateShort, weekdayJa } from '../../../lib/dates';

export default function TripDetailScreen() {
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const { data, error } = useData((db) => getTripOverview(db, tripId), tripId);

  if (error) return <Screen><Text style={{ color: colors.danger, padding: space.l }}>{error}</Text></Screen>;
  if (!data) return <Screen />;
  const { trip, days, totals } = data;

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: trip.title,
          headerRight: () => (
            <Pressable onPress={() => router.push(`/trip/${trip.id}/edit`)} hitSlop={10}>
              <Text style={{ color: colors.accent, fontSize: 16, fontWeight: '600' }}>編集</Text>
            </Pressable>
          ),
        }}
      />
      <FlatList
        data={days}
        keyExtractor={(d) => d.date}
        contentContainerStyle={{ padding: space.l, paddingBottom: space.xxl * 2 }}
        ListHeaderComponent={
          <View style={{ marginBottom: space.l }}>
            <Text style={styles.h1}>{trip.title}</Text>
            <Text style={[styles.sub, { marginTop: space.xs }]}>
              {formatDateJa(trip.startDate)} 〜 {formatDateShort(trip.endDate)}（{diffDays(trip.startDate, trip.endDate) + 1}日間）
            </Text>
            <Card style={{ marginTop: space.l, backgroundColor: colors.paperDeep }}>
              <Text style={styles.label}>旅全体の支出</Text>
              <Totals totals={totals} emptyText="まだ支出の記録はありません" style={{ fontSize: 20 }} />
            </Card>
          </View>
        }
        renderItem={({ item }) => (
          <Card
            onPress={() => router.push(`/trip/${trip.id}/day/${item.date}`)}
            style={{ marginBottom: space.m, flexDirection: 'row', alignItems: 'center', padding: space.m }}
          >
            <View style={{ width: 62, alignItems: 'center', marginRight: space.m }}>
              <Text style={{ fontSize: 12, color: item.outOfRange ? colors.inkFaint : colors.accent, fontWeight: '700' }}>
                {item.dayNumber ? `${item.dayNumber}日目` : '期間外'}
              </Text>
              <Text style={{ fontSize: 22, color: colors.ink, fontWeight: '700' }}>{formatDateShort(item.date)}</Text>
              <Text style={styles.faint}>（{weekdayJa(item.date)}）</Text>
            </View>
            <View style={{ flex: 1 }}>
              {item.note ? (
                <Text style={styles.body} numberOfLines={2}>{item.note}</Text>
              ) : (
                <Text style={styles.faint}>{item.memoryCount ? '' : 'まだ記録がありません'}</Text>
              )}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space.xs }}>
                <Text style={styles.faint}>{item.memoryCount ? `思い出 ${item.memoryCount}件` : ''}</Text>
                <Totals totals={item.totals} style={{ fontSize: 14 }} />
              </View>
            </View>
            {item.coverThumb ? (
              <PhotoView fileName={item.coverThumb} style={{ width: 56, height: 56, borderRadius: radius.s, marginLeft: space.m }} />
            ) : null}
          </Card>
        )}
      />
    </Screen>
  );
}
