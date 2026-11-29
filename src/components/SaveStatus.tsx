import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { onSaveState, type SaveState } from '../services/storage';
import { colors, radius, space } from './theme';

/** Web版: 記録がまだアップロードされていないときだけ、画面下に小さく状態を出す */
export function SaveStatus() {
  const [s, setS] = useState<SaveState>({ status: 'saved', pendingPhotos: 0 });
  const insets = useSafeAreaInsets();
  useEffect(() => onSaveState(setS), []);
  if (Platform.OS !== 'web' || s.status === 'saved') return null;
  const offline = s.status === 'offline';
  const text = offline
    ? `この端末に一時保存中${s.pendingPhotos ? `（写真${s.pendingPhotos}枚）` : ''}・電波が戻ったら自動で保存`
    : '保存中…';
  return (
    <View pointerEvents="none" style={[st.wrap, { top: insets.top + 6 }]}>
      <View style={[st.pill, offline && { backgroundColor: colors.ink }]}>
        <Text style={st.text}>{text}</Text>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  pill: { backgroundColor: colors.sage, borderRadius: radius.l, paddingHorizontal: space.m, paddingVertical: 5, maxWidth: '92%' },
  text: { color: colors.white, fontSize: 12, fontWeight: '600', textAlign: 'center' },
});
