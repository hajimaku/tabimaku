import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { DateStr, formatDateCompact, isValidDate, isValidTime, TimeStr } from '../lib/dates';
import { colors, font, radius, space } from './theme';
import { Button, Label } from './ui';

type Props =
  | { mode: 'date'; label?: string; value: DateStr; onChange: (v: DateStr) => void; minDate?: DateStr; maxDate?: DateStr }
  | { mode: 'time'; label?: string; value: TimeStr | null; onChange: (v: TimeStr | null) => void; baseDate: DateStr; allowClear?: boolean };

/** Web版の日付・時刻欄。ブラウザ標準の入力を使い、値は壁時計の文字列のまま受け渡す */
export function DateTimeField(props: Props) {
  const inputStyle: React.CSSProperties = {
    position: 'absolute', inset: 0, opacity: 0, width: '100%', height: '100%', fontSize: 16, border: 0, cursor: 'pointer',
  };
  const text = props.mode === 'date' ? formatDateCompact(props.value) : props.value ?? '時刻なし';
  const empty = props.mode === 'time' && props.value === null;
  return (
    <View style={{ marginBottom: space.l, flex: 1 }}>
      {props.label ? <Label>{props.label}</Label> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
        <View style={[s.field, { flex: 1 }]}>
          <Text style={[s.text, empty && { color: colors.inkFaint }]}>{text}</Text>
          {React.createElement('input', {
            type: props.mode,
            'aria-label': props.label ?? (props.mode === 'date' ? '日付' : '時刻'),
            value: props.mode === 'date' ? props.value : props.value ?? '',
            min: props.mode === 'date' ? props.minDate : undefined,
            max: props.mode === 'date' ? props.maxDate : undefined,
            style: inputStyle,
            onChange: (e: { target: { value: string } }) => {
              const v = e.target.value;
              if (props.mode === 'date') {
                if (isValidDate(v)) props.onChange(v);
              } else if (isValidTime(v.slice(0, 5))) props.onChange(v.slice(0, 5));
              else if (v === '' && props.allowClear !== false) props.onChange(null);
            },
          })}
        </View>
        {props.mode === 'time' && props.value !== null && props.allowClear !== false ? (
          <Button small kind="ghost" label="消す" onPress={() => props.onChange(null)} />
        ) : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  field: {
    backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: radius.m,
    paddingHorizontal: space.m, paddingVertical: 12, position: 'relative',
  },
  text: { fontSize: font.body, color: colors.ink },
});
