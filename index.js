// Web版: どのパスで配信されても、アプリは先頭画面から始める（公開先のURL構成に依存しないため）
if (typeof document !== 'undefined' && typeof window !== 'undefined' && window.history && window.location) {
  const known = /^\/(trip|memory|backup)(\/|$)/;
  const p = window.location.pathname;
  // 画像などの静的ファイルは、最初に開いたページの場所を基準に読む（URL書き換え後もずれないように）
  globalThis.__TABI_ASSET_BASE__ = window.location.origin + p.replace(/[^/]*$/, '');
  if (p !== '/' && !known.test(p)) {
    try {
      window.history.replaceState(null, '', '/');
    } catch (e) {
      // 変更できない環境ではそのまま
    }
  }
}
require('expo-router/entry');
