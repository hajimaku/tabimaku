import React, { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { moveItem } from '../lib/ordering';
import { colors, radius, space } from './theme';
import { PhotoView } from './ui';

export const ROW_HEIGHT = 72;
const GAP = 8;
const STEP = ROW_HEIGHT + GAP;

export type ReorderItem = { id: string; title: string; subtitle: string; thumb: string | null };

/**
 * 右端の「≡」をつかんで上下にドラッグして並べ替える。
 * React Native 標準の PanResponder / Animated のみを使用（Expo Go で追加のネイティブ依存なし）。
 * ▲▼ ボタンでも1つずつ移動できる。
 */
export function ReorderList({
  items, onChange, onDragActive,
}: { items: ReorderItem[]; onChange: (ids: string[]) => void; onDragActive: (active: boolean) => void }) {
  // items が変わったときは親が key を変えて作り直す（ここでは初期値だけ使う）
  const [order, setOrder] = useState(() => items.map((i) => i.id));
  const [dragging, setDragging] = useState<string | null>(null);
  const [dragY] = useState(() => new Animated.Value(0));
  const orderRef = useRef(order);
  const startIndex = useRef(0);
  const props = useRef({ onChange, onDragActive });
  useEffect(() => {
    props.current = { onChange, onDragActive };
  }, [onChange, onDragActive]);

  const commit = (next: string[]) => {
    orderRef.current = next;
    setOrder(next);
    props.current.onChange(next);
  };

  // ドラッグ中のコールバック。参照は callback 内でだけ読む
  const [handlers] = useState<DragHandlers>(() => ({
    start: (id) => {
      startIndex.current = orderRef.current.indexOf(id);
      dragY.setValue(0);
      setDragging(id);
      props.current.onDragActive(true);
    },
    move: (id, dy) => {
      const cur = orderRef.current.indexOf(id);
      const max = orderRef.current.length - 1;
      const target = Math.max(0, Math.min(max, startIndex.current + Math.round(dy / STEP)));
      if (target !== cur) {
        const next = moveItem(orderRef.current, cur, target);
        orderRef.current = next;
        setOrder(next);
      }
      dragY.setValue(dy - (target - startIndex.current) * STEP);
    },
    end: () => {
      Animated.spring(dragY, { toValue: 0, useNativeDriver: true, speed: 30, bounciness: 0 }).start();
      setDragging(null);
      props.current.onDragActive(false);
      props.current.onChange(orderRef.current);
    },
  }));

  const byId = new Map(items.map((i) => [i.id, i]));
  return (
    <View>
      {order.map((id, idx) => {
        const item = byId.get(id);
        if (!item) return null;
        return (
          <Row
            key={id}
            item={item}
            active={dragging === id}
            dragY={dragY}
            handlers={handlers}
            canUp={idx > 0}
            canDown={idx < order.length - 1}
            onUp={() => commit(moveItem(order, idx, idx - 1))}
            onDown={() => commit(moveItem(order, idx, idx + 1))}
          />
        );
      })}
    </View>
  );
}

type DragHandlers = { start: (id: string) => void; move: (id: string, dy: number) => void; end: () => void };

function Row({
  item, active, dragY, handlers, canUp, canDown, onUp, onDown,
}: {
  item: ReorderItem; active: boolean; dragY: Animated.Value;
  handlers: DragHandlers;
  canUp: boolean; canDown: boolean; onUp: () => void; onDown: () => void;
}) {
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: () => handlers.start(item.id),
      onPanResponderMove: (_e, g) => handlers.move(item.id, g.dy),
      onPanResponderRelease: () => handlers.end(),
      onPanResponderTerminate: () => handlers.end(),
    }),
  );

  return (
    <Animated.View
      style={[
        s.row,
        active && { transform: [{ translateY: dragY }, { scale: 1.02 }], zIndex: 10, shadowOpacity: 0.2, borderColor: colors.accent },
      ]}
    >
      {item.thumb ? <PhotoView fileName={item.thumb} style={s.thumb} /> : <View style={[s.thumb, s.noThumb]}><Text style={{ color: colors.inkFaint }}>✎</Text></View>}
      <View style={{ flex: 1, marginHorizontal: space.m }}>
        <Text style={s.title} numberOfLines={1}>{item.title}</Text>
        <Text style={s.sub} numberOfLines={1}>{item.subtitle}</Text>
      </View>
      <Pressable onPress={onUp} disabled={!canUp} hitSlop={6} style={s.arrow} accessibilityLabel="上へ">
        <Text style={[s.arrowText, !canUp && { opacity: 0.25 }]}>▲</Text>
      </Pressable>
      <Pressable onPress={onDown} disabled={!canDown} hitSlop={6} style={s.arrow} accessibilityLabel="下へ">
        <Text style={[s.arrowText, !canDown && { opacity: 0.25 }]}>▼</Text>
      </Pressable>
      <View {...pan.panHandlers} style={s.handle} accessibilityLabel="ドラッグして並べ替え">
        <Text style={{ fontSize: 22, color: colors.inkSoft }}>≡</Text>
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  row: {
    height: ROW_HEIGHT, marginBottom: GAP, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.paper,
    borderRadius: radius.m, borderWidth: 1, borderColor: colors.line, paddingLeft: space.s,
    shadowColor: colors.shadow, shadowOpacity: 0.06, shadowRadius: 6, shadowOffset: { width: 0, height: 2 },
  },
  thumb: { width: 56, height: 56, borderRadius: radius.s },
  noThumb: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paperDeep },
  title: { fontSize: 15, color: colors.ink, fontWeight: '600' },
  sub: { fontSize: 12, color: colors.inkFaint, marginTop: 2 },
  arrow: { paddingHorizontal: 6, paddingVertical: 10 },
  arrowText: { fontSize: 13, color: colors.inkSoft },
  handle: { width: 52, height: ROW_HEIGHT, alignItems: 'center', justifyContent: 'center' },
});
