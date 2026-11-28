import React from 'react';
import { Text, View } from 'react-native';
import type { MemoryCardData } from '../db/repo';
import { coverIndex, displayTitle } from '../lib/memoryRules';
import { colors, radius, space } from './theme';
import { Card, PhotoView, styles, Totals } from './ui';

export function MemoryCard({ m, onPress }: { m: MemoryCardData; onPress: () => void }) {
  const title = displayTitle({ title: m.title, note: m.note, place: m.place, photoCount: m.photos.length });
  const cover = m.photos.length ? m.photos[coverIndex(m.photos)] : null;
  const showNote = m.note.trim() && (!title.isFallback || m.note.trim().split('\n').length > 1 || m.title.trim());
  return (
    <View style={{ flexDirection: 'row', marginBottom: space.l }}>
      {/* 時刻の縦ライン（朝→夜へたどる） */}
      <View style={{ width: 54, alignItems: 'center' }}>
        <Text style={{ fontSize: 14, fontWeight: '700', color: m.time ? colors.ink : colors.inkFaint, marginTop: space.m }}>
          {m.time ?? '—'}
        </Text>
        <View style={{ flex: 1, width: 2, backgroundColor: colors.line, marginTop: space.xs, borderRadius: 1 }} />
      </View>
      <Card onPress={onPress} style={{ flex: 1, padding: 0, overflow: 'hidden' }}>
        {cover ? (
          <View>
            <PhotoView fileName={cover.thumbFileName} style={{ width: '100%', aspectRatio: 4 / 3 }} />
            {m.photos.length > 1 ? (
              <View style={{ position: 'absolute', right: 8, bottom: 8, backgroundColor: 'rgba(40,30,20,0.6)', borderRadius: radius.s, paddingHorizontal: 7, paddingVertical: 2 }}>
                <Text style={{ color: colors.white, fontSize: 12, fontWeight: '600' }}>{`写真 ${m.photos.length}枚`}</Text>
              </View>
            ) : null}
          </View>
        ) : null}
        <View style={{ padding: space.m }}>
          <Text style={[styles.h2, { fontSize: 17 }, title.isFallback && { color: colors.inkSoft, fontWeight: '600' }]} numberOfLines={2}>
            {title.text}
          </Text>
          {m.place.trim() ? <Text style={[styles.sub, { marginTop: 2 }]} numberOfLines={1}>{`📍 ${m.place.trim()}`}</Text> : null}
          {showNote ? <Text style={[styles.body, { marginTop: space.s, fontSize: 15, color: colors.inkSoft }]} numberOfLines={3}>{m.note.trim()}</Text> : null}
          {m.expenses.length ? <Totals totals={m.totals} style={{ marginTop: space.s, fontSize: 14 }} /> : null}
        </View>
      </Card>
    </View>
  );
}
