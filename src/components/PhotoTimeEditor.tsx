import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { DateStr, joinLocalDateTime, LocalDateTimeStr, splitLocalDateTime, TimeStr } from '../lib/dates';
import { DateTimeField } from './DateTimeField';
import { colors, space } from './theme';
import { Button, styles } from './ui';

/** 写真の撮影日時を手入力・修正するシート（タイムゾーンは推測せず、現地の時刻として入力） */
export function PhotoTimeEditor({
  visible, initial, fallbackDate, onCancel, onSave,
}: {
  visible: boolean; initial: LocalDateTimeStr | null; fallbackDate: DateStr;
  onCancel: () => void; onSave: (v: LocalDateTimeStr) => void;
}) {
  const init = initial ? splitLocalDateTime(initial) : { date: fallbackDate, time: '12:00', seconds: '00' };
  const [date, setDate] = useState<DateStr>(init.date);
  const [time, setTime] = useState<TimeStr>(init.time);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel} onShow={() => { setDate(init.date); setTime(init.time); }}>
      <Pressable style={s.backdrop} onPress={onCancel}>
        <Pressable style={s.sheet} onPress={() => {}}>
          <Text style={styles.h2}>撮影日時</Text>
          <Text style={[styles.sub, { marginVertical: space.s }]}>
            撮影した場所の現地時刻で入力してください。端末の時間帯による変換はしません。
          </Text>
          <View style={{ flexDirection: 'row', gap: space.m }}>
            <DateTimeField mode="date" label="日付" value={date} onChange={setDate} />
            <DateTimeField mode="time" label="時刻" value={time} onChange={(v) => v && setTime(v)} baseDate={date} allowClear={false} />
          </View>
          <View style={{ flexDirection: 'row', gap: space.s }}>
            <Button kind="secondary" label="キャンセル" onPress={onCancel} style={{ flex: 1 }} />
            <Button label="保存" onPress={() => onSave(joinLocalDateTime(date, time, initial ? init.seconds : '00'))} style={{ flex: 1 }} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(40,30,20,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.paper, padding: space.l, paddingBottom: space.xxl, borderTopLeftRadius: 18, borderTopRightRadius: 18 },
});
