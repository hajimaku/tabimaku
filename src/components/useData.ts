import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Db } from '../db/schema';
import { getDb } from '../services/storage';

/**
 * 画面が表示されるたびに DB から読み直す。
 * key が変わったとき（例: 別の旅・別の日）にも読み直す。
 */
export function useData<T>(load: (db: Db) => Promise<T>, key: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loader = useRef(load);
  useEffect(() => {
    loader.current = load;
  });

  const reload = useCallback(async () => {
    try {
      const v = await loader.current(await getDb());
      setData(v);
      setError(null);
    } catch (e) {
      console.warn(e);
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      reload();
      // key の変化で読み直すため、意図的に依存に含める
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reload, key]),
  );

  return { data, error, reload };
}
