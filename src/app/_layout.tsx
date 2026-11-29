import * as Crypto from 'expo-crypto';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AlertHost } from '../components/AlertHost';
import { SaveStatus } from '../components/SaveStatus';
import { colors, font } from '../components/theme';
import { setIdGenerator } from '../lib/id';
import { cleanupInterruptedRestore } from '../services/backup';
import { cleanupOrphanPhotos, getDb } from '../services/storage';

setIdGenerator(() => Crypto.randomUUID());

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        await getDb();
        await cleanupInterruptedRestore();
        setReady(true);
        cleanupOrphanPhotos().catch((e) => console.warn(e));
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  if (!ready) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        {error ? (
          <Text style={{ color: colors.danger, fontSize: font.body, textAlign: 'center' }}>{`データを開けませんでした\n${error}`}</Text>
        ) : (
          <ActivityIndicator color={colors.accent} />
        )}
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.bg },
          headerTintColor: colors.accent,
          headerTitleStyle: { color: colors.ink, fontWeight: '700' },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Screen name="index" options={{ title: '旅の記録' }} />
        <Stack.Screen name="backup" options={{ title: 'バックアップ' }} />
        <Stack.Screen name="trip/new" options={{ title: '新しい旅', presentation: 'modal' }} />
        <Stack.Screen name="trip/[tripId]/edit" options={{ title: '旅を編集', presentation: 'modal' }} />
        <Stack.Screen name="memory/new" options={{ title: '思い出を追加', presentation: 'modal' }} />
        <Stack.Screen name="memory/[memoryId]/edit" options={{ title: '思い出を編集', presentation: 'modal' }} />
      </Stack>
      <SaveStatus />
      <AlertHost />
    </SafeAreaProvider>
  );
}
