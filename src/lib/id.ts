let generator: (() => string) | null = null;

/** アプリ起動時に expo-crypto の randomUUID を登録する（テストでは Node の crypto を使う） */
export function setIdGenerator(fn: () => string) {
  generator = fn;
}

export function newId(): string {
  if (generator) return generator();
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  // フォールバック（衝突確率は個人利用で十分に低い）
  const r = () => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0');
  return `${Date.now().toString(16)}-${r()}-${r()}-${r()}`;
}
