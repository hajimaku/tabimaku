import DateTimePicker from '@react-native-community/datetimepicker';
import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  DateStr, formatDateCompact, pickerDateToDate, pickerDateToTime, PICKER_TIME_ZONE, TimeStr, wallClockToPickerDate,
} from '../lib/dates';
import { colors, font, radius, space } from './theme';
import { Button, Label } from './ui';

type Props =
  | { mode: 'date'; label?: string; value: DateStr; onChange: (v: DateStr) => void; minDate?: DateStr; maxDate?: DateStr }
  | { mode: 'time'; label?: string; value: TimeStr | null; onChange: (v: TimeStr | null) => void; baseDate: DateStr; allowClear?: boolean };

/** タップでピッカーを開く日付・時刻欄。値は壁時計の文字列で受け渡す。 */
export function DateTimeField(props: Props) {
  const [open, setOpen] = useState(false);
  const initial =
    props.mode === 'date' ? wallClockToPickerDate(props.value, null) : wallClockToPickerDate(props.baseDate, props.value ?? '12:00');
  const [temp, setTemp] = useState<Date>(initial);

  const text = props.mode === 'date' ? formatDateCompact(props.value) : props.value ?? '時刻なし';
  const empty = props.mode === 'time' && props.value === null;

  return (
    <View style={{ marginBottom: space.l, flex: 1 }}>
      {props.label ? <Label>{props.label}</Label> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${props.label ?? ''} ${text}`}
        onPress={() => {
          setTemp(initial);
          setOpen(true);
        }}
        style={styles.field}
      >
        <Text style={[styles.text, empty && { color: colors.inkFaint }]}>{text}</Text>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <DateTimePicker
              value={temp}
              mode={props.mode}
              display={props.mode === 'date' ? 'inline' : 'spinner'}
              timeZoneName={PICKER_TIME_ZONE}
              locale="ja-JP"
              themeVariant="light"
              accentColor={colors.accent}
              textColor={colors.ink}
              minimumDate={props.mode === 'date' && props.minDate ? wallClockToPickerDate(props.minDate, '00:00') : undefined}
              maximumDate={props.mode === 'date' && props.maxDate ? wallClockToPickerDate(props.maxDate, '23:59') : undefined}
              onValueChange={(_e, d) => d && setTemp(d)}
            />
            <View style={styles.row}>
              {props.mode === 'time' && props.allowClear !== false ? (
                <Button
                  kind="secondary"
                  label="時刻なし"
                  style={{ flex: 1, marginRight: space.s }}
                  onPress={() => {
                    props.onChange(null);
                    setOpen(false);
                  }}
                />
              ) : null}
              <Button
                label="決定"
                style={{ flex: 1 }}
                onPress={() => {
                  if (props.mode === 'date') props.onChange(pickerDateToDate(temp));
                  else props.onChange(pickerDateToTime(temp));
                  setOpen(false);
                }}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.line, borderRadius: radius.m,
    paddingHorizontal: space.m, paddingVertical: 12,
  },
  text: { fontSize: font.body, color: colors.ink },
  backdrop: { flex: 1, backgroundColor: 'rgba(40,30,20,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.paper, padding: space.l, paddingBottom: space.xxl, borderTopLeftRadius: 18, borderTopRightRadius: 18 },
  row: { flexDirection: 'row', marginTop: space.m },
});
