/**
 * Web版用の確認ダイアログ。
 * react-native-web の Alert は何もしないため、Alert.alert / Alert.prompt を画面内のダイアログに置き換える。
 * iOS ではネイティブの Alert をそのまま使い、このコンポーネントは何も描画しない。
 */
import React, { useEffect, useState } from 'react';
import { Alert, AlertButton, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, font, radius, space } from './theme';

type Req =
  | { kind: 'alert'; title: string; message?: string; buttons: AlertButton[] }
  | { kind: 'prompt'; title: string; message?: string; onSubmit: (v: string) => void };

let push: ((r: Req) => void) | null = null;
const queue: Req[] = [];

if (Platform.OS === 'web') {
  const A = Alert as unknown as {
    alert: (t: string, m?: string, b?: AlertButton[]) => void;
    prompt: (t: string, m?: string, cb?: ((v: string) => void) | AlertButton[]) => void;
  };
  A.alert = (title, message, buttons) => {
    const r: Req = { kind: 'alert', title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }] };
    if (push) push(r);
    else queue.push(r);
  };
  A.prompt = (title, message, cb) => {
    const onSubmit = typeof cb === 'function' ? cb : () => {};
    const r: Req = { kind: 'prompt', title, message, onSubmit };
    if (push) push(r);
    else queue.push(r);
  };
}

export function AlertHost() {
  // 読み込み前に出された分は初期値として受け取る
  const [items, setItems] = useState<Req[]>(() => queue.splice(0));
  const [text, setText] = useState('');
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    push = (r) => setItems((l) => [...l, r]);
    return () => {
      push = null;
    };
  }, []);
  if (Platform.OS !== 'web' || items.length === 0) return null;
  const cur = items[0];
  const close = (after?: () => void) => {
    setItems((l) => l.slice(1));
    setText('');
    if (after) setTimeout(after, 0);
  };
  const cancelBtn = cur.kind === 'alert' ? cur.buttons.find((b) => b.style === 'cancel') : undefined;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => close(cancelBtn?.onPress as (() => void) | undefined)}>
      <View style={s.backdrop}>
        <View style={s.box} accessibilityRole="alert">
          <Text style={s.title}>{cur.title}</Text>
          {cur.message ? <Text style={s.message}>{cur.message}</Text> : null}
          {cur.kind === 'prompt' ? (
            <>
              <TextInput value={text} onChangeText={setText} autoFocus autoCapitalize="characters" style={s.input} />
              <View style={s.row}>
                <Btn inRow label="キャンセル" onPress={() => close()} />
                <Btn inRow label="OK" strong onPress={() => close(() => cur.onSubmit(text))} />
              </View>
            </>
          ) : (
            <View style={cur.buttons.length > 2 ? s.col : s.row}>
              {cur.buttons.map((b, i) => (
                <Btn
                  key={i}
                  inRow={cur.buttons.length <= 2}
                  label={b.text ?? 'OK'}
                  danger={b.style === 'destructive'}
                  strong={b.style !== 'cancel' && cur.buttons.length <= 2}
                  onPress={() => close(b.onPress as (() => void) | undefined)}
                />
              ))}
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

function Btn({ label, onPress, danger, strong, inRow }: { label: string; onPress: () => void; danger?: boolean; strong?: boolean; inRow?: boolean }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.btn, inRow && { flexGrow: 1, flexBasis: 0 }, pressed && { backgroundColor: colors.paperDeep }]} accessibilityRole="button">
      <Text style={[s.btnText, strong && { fontWeight: '700' }, danger && { color: colors.danger }]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(40,30,20,0.4)', alignItems: 'center', justifyContent: 'center', padding: space.xl },
  box: { backgroundColor: colors.paper, borderRadius: radius.l, padding: space.l, width: '100%', maxWidth: 380 },
  title: { fontSize: 17, fontWeight: '700', color: colors.ink, textAlign: 'center' },
  message: { fontSize: font.small, color: colors.inkSoft, marginTop: space.s, textAlign: 'center', lineHeight: 20 },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: radius.m, padding: space.m, marginTop: space.m, fontSize: font.body, color: colors.ink },
  row: { flexDirection: 'row', gap: space.s, marginTop: space.l },
  col: { gap: space.xs, marginTop: space.l },
  btn: { minHeight: 44, borderRadius: radius.m, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line, paddingHorizontal: space.m },
  btnText: { fontSize: font.body, color: colors.accent },
});
