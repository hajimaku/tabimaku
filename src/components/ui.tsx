import { Image } from 'expo-image';
import React from 'react';
import {
  ActivityIndicator, Pressable, StyleProp, StyleSheet, Text, TextInput, TextInputInstance, TextInputProps, TextStyle, View, ViewStyle,
} from 'react-native';
import { CurrencyTotals, formatTotals } from '../lib/money';
import { photoUri } from '../services/storage';
import { colors, font, radius, shadow, space } from './theme';

export function Screen({ children, style }: { children?: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flex: 1, backgroundColor: colors.bg }, style]}>{children}</View>;
}

type BtnKind = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  label, onPress, kind = 'primary', disabled, busy, style, small, icon,
}: {
  label: string; onPress: () => void; kind?: BtnKind; disabled?: boolean; busy?: boolean;
  style?: StyleProp<ViewStyle>; small?: boolean; icon?: string;
}) {
  const bg = kind === 'primary' ? colors.accent : kind === 'danger' ? colors.danger : kind === 'secondary' ? colors.paper : 'transparent';
  const fg = kind === 'primary' || kind === 'danger' ? colors.white : kind === 'ghost' ? colors.accent : colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        styles.btn,
        small && styles.btnSmall,
        { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 },
        kind === 'secondary' && { borderWidth: 1, borderColor: colors.line },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text style={[styles.btnText, small && { fontSize: font.small }, { color: fg }]}>
          {icon ? `${icon} ` : ''}
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function Card({ children, style, onPress, onLongPress }: {
  children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; onLongPress?: () => void;
}) {
  if (!onPress) return <View style={[styles.card, style]}>{children}</View>;
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }, style]}>
      {children}
    </Pressable>
  );
}

export function Label({ children, style }: { children: React.ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.label, style]}>{children}</Text>;
}

export function Field({ label, hint, error, style, ref, ...rest }: TextInputProps & { label?: string; hint?: string; error?: string | null; ref?: React.Ref<TextInputInstance> }) {
  return (
    <View style={{ marginBottom: space.l }}>
      {label ? <Label>{label}</Label> : null}
      <TextInput
        ref={ref}
        placeholderTextColor={colors.inkFaint}
        style={[styles.input, rest.multiline && { minHeight: 110, textAlignVertical: 'top' }, error ? { borderColor: colors.danger } : null, style]}
        {...rest}
      />
      {error ? <Text style={styles.error}>{error}</Text> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[styles.chip, selected && { backgroundColor: colors.ink, borderColor: colors.ink }]}
    >
      <Text style={[styles.chipText, selected && { color: colors.paper }]}>{label}</Text>
    </Pressable>
  );
}

export function Totals({ totals, emptyText, style, compact }: {
  totals: CurrencyTotals; emptyText?: string; style?: StyleProp<TextStyle>; compact?: boolean;
}) {
  const text = formatTotals(totals);
  if (!text && !totals.unenteredCount) return emptyText ? <Text style={[styles.totalEmpty, style]}>{emptyText}</Text> : null;
  return (
    <Text style={[styles.total, style]}>
      {text || '—'}
      {totals.unenteredCount > 0 ? (
        <Text style={styles.totalNote}>{compact ? `（未入力${totals.unenteredCount}）` : `（金額未入力 ${totals.unenteredCount}件）`}</Text>
      ) : null}
    </Text>
  );
}

/** 写真（アプリ領域の相対ファイル名）を表示。一覧ではサムネイルを渡す。 */
export function PhotoView({ fileName, style, contentFit = 'cover' }: {
  fileName: string; style?: StyleProp<ViewStyle>; contentFit?: 'cover' | 'contain';
}) {
  return (
    <Image
      source={{ uri: photoUri(fileName) }}
      recyclingKey={fileName}
      style={[{ backgroundColor: colors.paperDeep }, style as object]}
      contentFit={contentFit}
      transition={120}
      cachePolicy="memory-disk"
    />
  );
}

export function Empty({ title, body }: { title: string; body?: string }) {
  return (
    <View style={{ alignItems: 'center', padding: space.xxl }}>
      <Text style={{ fontSize: 34, marginBottom: space.s, color: colors.inkFaint }}>✎</Text>
      <Text style={{ fontSize: font.h2, color: colors.ink, fontWeight: '600', textAlign: 'center' }}>{title}</Text>
      {body ? <Text style={{ fontSize: font.body, color: colors.inkSoft, marginTop: space.s, textAlign: 'center', lineHeight: 24 }}>{body}</Text> : null}
    </View>
  );
}

export function Divider() {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.line, marginVertical: space.m }} />;
}

export const styles = StyleSheet.create({
  btn: {
    minHeight: 48, paddingHorizontal: space.l, borderRadius: radius.m, alignItems: 'center', justifyContent: 'center',
  },
  btnSmall: { minHeight: 36, paddingHorizontal: space.m },
  btnText: { fontSize: font.body, fontWeight: '600' },
  card: {
    backgroundColor: colors.paper, borderRadius: radius.l, padding: space.l, borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line, ...shadow,
  },
  label: { fontSize: font.small, color: colors.inkSoft, marginBottom: space.xs, fontWeight: '600' },
  input: {
    backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: radius.m,
    paddingHorizontal: space.m, paddingVertical: 12, fontSize: font.body, color: colors.ink, lineHeight: 22,
  },
  hint: { fontSize: font.tiny, color: colors.inkFaint, marginTop: space.xs },
  error: { fontSize: font.small, color: colors.danger, marginTop: space.xs },
  chip: {
    paddingHorizontal: space.m, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: colors.line,
    backgroundColor: colors.paper, marginRight: space.s, marginBottom: space.s,
  },
  chipText: { fontSize: font.small, color: colors.ink, fontWeight: '600' },
  total: { fontSize: font.body, color: colors.ink, fontWeight: '600' },
  totalNote: { fontSize: font.tiny, color: colors.inkFaint, fontWeight: '400' },
  totalEmpty: { fontSize: font.small, color: colors.inkFaint },
  h1: { fontSize: font.title, color: colors.ink, fontWeight: '700' },
  h2: { fontSize: font.h2, color: colors.ink, fontWeight: '700' },
  body: { fontSize: font.body, color: colors.ink, lineHeight: 24 },
  sub: { fontSize: font.small, color: colors.inkSoft },
  faint: { fontSize: font.tiny, color: colors.inkFaint },
});
