// Web版の起動前処理（iOS では何もしない）
if (typeof document !== 'undefined' && typeof window !== 'undefined' && window.history && window.location) {
  if (process.env.EXPO_PUBLIC_WEB_TARGET === 'artifact') {
    // claude.ai の公開ページ: どのパスで配信されても先頭画面から始める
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
  } else {
    // 単体Webアプリ（GitHub Pages）: 配信パスを基準にし、Service Worker を登録する
    const base = (process.env.EXPO_PUBLIC_BASE_URL || '') + '/';
    globalThis.__TABI_ASSET_BASE__ = base;
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register(base + 'sw.js', { scope: base }).catch(() => {});
    }
  }
}
require('expo-router/entry');
