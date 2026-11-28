import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { MemoryForm } from '../../../components/MemoryForm';
import { Screen } from '../../../components/ui';
import { getMemory, getTrip } from '../../../db/repo';
import type { MemoryWithChildren, Trip } from '../../../lib/types';
import { getDb } from '../../../services/storage';

export default function EditMemoryScreen() {
  const { memoryId } = useLocalSearchParams<{ memoryId: string }>();
  const [state, setState] = useState<{ trip: Trip; memory: MemoryWithChildren } | null>(null);
  // 編集中に読み直してフォームが初期化されないよう、開いたときに1回だけ読む
  useEffect(() => {
    (async () => {
      const db = await getDb();
      const memory = await getMemory(db, memoryId);
      const trip = memory ? await getTrip(db, memory.tripId) : null;
      if (memory && trip) setState({ trip, memory });
    })();
  }, [memoryId]);
  return <Screen>{state ? <MemoryForm trip={state.trip} memory={state.memory} /> : null}</Screen>;
}
