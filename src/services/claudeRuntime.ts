/**
 * claude.ai の Artifact として公開したときに使える保存先（db / assets / downloads / user）。
 * window.claude.use(name) で取得し、使えない場合は null。
 */
type Use = (name: string) => Promise<unknown>;

async function waitForClaude(timeoutMs = 4000): Promise<{ use: Use } | null> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const c = (globalThis as { claude?: { use?: Use } }).claude;
    if (c?.use) return c as { use: Use };
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

const cache = new Map<string, Promise<unknown>>();

export function getCapability<T>(name: string): Promise<T | null> {
  if (!cache.has(name)) {
    cache.set(name, (async () => {
      const c = await waitForClaude();
      if (!c) return null;
      try {
        return await c.use(name);
      } catch {
        return null;
      }
    })());
  }
  return cache.get(name) as Promise<T | null>;
}

export type DocSnap = { exists: boolean; data(): Record<string, unknown> | undefined };
export type DocRef = { get(): Promise<DocSnap>; set(d: Record<string, unknown>): Promise<void>; delete(): Promise<void> };
export type CloudDb = { doc(path: string): DocRef };
export type Assets = {
  upload(blob: Blob): Promise<{ id: string; url: string }>;
  delete(id: string): Promise<void>;
};
export type Downloads = { save(req: { filename: string; data: Blob | ArrayBuffer | Uint8Array | string }): Promise<unknown> };
export type User = { id(): Promise<string | null> };
