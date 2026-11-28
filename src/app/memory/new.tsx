import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { MemoryForm } from '../../components/MemoryForm';
import { Screen } from '../../components/ui';
import { getTrip } from '../../db/repo';
import type { Trip } from '../../lib/types';
import { getDb } from '../../services/storage';

export default function NewMemoryScreen() {
  const { tripId, date, quick } = useLocalSearchParams<{ tripId: string; date: string; quick?: string }>();
  const [trip, setTrip] = useState<Trip | null>(null);
  // 入力中に読み直してフォームが初期化されないよう、開いたときに1回だけ読む
  useEffect(() => {
    getDb().then((db) => getTrip(db, tripId)).then(setTrip);
  }, [tripId]);
  const q = quick === 'camera' || quick === 'library' || quick === 'memo' ? quick : undefined;
  return <Screen>{trip ? <MemoryForm trip={trip} initialDate={date} quick={q} /> : null}</Screen>;
}
