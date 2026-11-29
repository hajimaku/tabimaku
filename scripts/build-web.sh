#!/usr/bin/env bash
# Web版を書き出す。
#   scripts/build-web.sh pages     → docs/      （GitHub Pages 用。iPhone の中に保存するWebアプリ）
#   scripts/build-web.sh artifact  → web-dist/  （claude.ai の公開ページ用）
set -euo pipefail
cd "$(dirname "$0")/.."
TARGET="${1:-pages}"
rm -rf dist
if [ "$TARGET" = "artifact" ]; then
  EXPO_PUBLIC_WEB_TARGET=artifact EXPO_OFFLINE=1 CI=1 npx expo export --platform web
  rm -rf web-dist && mkdir -p web-dist
  JS=$(ls dist/_expo/static/js/web/index-*.js)
  # 静的ファイルの参照を「最初に開いたページの場所」基準にする
  sed 's#"/assets/node_modules/#(globalThis.__TABI_ASSET_BASE__||"/")+"assets/node_modules/#g' "$JS" > web-dist/app.js
  cp -r dist/assets web-dist/assets
  cp web/index.html web-dist/index.html
  echo "built web-dist/"
  exit 0
fi

BASE="${WEB_BASE_URL:-/tabimaku}"
WEB_BASE_URL="$BASE" EXPO_PUBLIC_BASE_URL="$BASE" EXPO_PUBLIC_WEB_TARGET=local EXPO_OFFLINE=1 CI=1 npx expo export --platform web
OUT=docs
rm -rf "$OUT" && cp -r dist "$OUT"
cp web/pages/manifest.webmanifest web/pages/*.png "$OUT/"
touch "$OUT/.nojekyll"
# index.html: 日本語・ホーム画面用の設定を追加
python3 - "$OUT/index.html" "$BASE" <<'PY'
import sys
p, base = sys.argv[1], sys.argv[2].rstrip('/') + '/'
s = open(p, encoding='utf-8').read()
s = s.replace('<html lang="en">', '<html lang="ja">')
s = s.replace('shrink-to-fit=no', 'shrink-to-fit=no, viewport-fit=cover')
head = f'''
    <link rel="manifest" href="{base}manifest.webmanifest" />
    <link rel="apple-touch-icon" href="{base}apple-touch-icon.png" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-title" content="たびまく帳" />
    <meta name="apple-mobile-web-app-status-bar-style" content="default" />
    <meta name="theme-color" content="#F4EDE0" />
    <style>html, body {{ background: #F4EDE0; }}</style>
'''
s = s.replace('</head>', head + '</head>', 1)
open(p, 'w', encoding='utf-8').write(s)
PY
cp "$OUT/index.html" "$OUT/404.html"
# Service Worker: アプリ本体の一覧とバージョンを埋め込む
python3 - "$OUT" "$BASE" <<'PY'
import sys, os, json, hashlib
out, base = sys.argv[1], sys.argv[2].rstrip('/') + '/'
files = []
h = hashlib.sha256()
for root, _, names in os.walk(out):
    for n in sorted(names):
        rel = os.path.relpath(os.path.join(root, n), out).replace(os.sep, '/')
        if rel in ('sw.js', '404.html', '.nojekyll') or rel.endswith('.ico') or rel.startswith('assets/node_modules/expo-router/assets/') and 'react-navigation' not in rel:
            continue
        files.append(base + ('' if rel == 'index.html' else rel))
        h.update(open(os.path.join(root, n), 'rb').read())
tpl = open('web/pages/sw.template.js', encoding='utf-8').read()
sw = tpl.replace('__VERSION__', h.hexdigest()[:12]).replace("'__BASE__'", json.dumps(base)).replace('__PRECACHE__', json.dumps(sorted(set(files)), ensure_ascii=False))
open(os.path.join(out, 'sw.js'), 'w', encoding='utf-8').write(sw)
print('precache', len(files), 'files')
PY
echo "built $OUT/ (base $BASE)"
