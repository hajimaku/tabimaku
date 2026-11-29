#!/usr/bin/env bash
# Web版を書き出し、公開用フォルダ（web-dist/）にまとめる
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist web-dist
EXPO_OFFLINE=1 CI=1 npx expo export --platform web
mkdir -p web-dist
JS=$(ls dist/_expo/static/js/web/index-*.js)
# 静的ファイルの参照を「最初に開いたページの場所」基準にする
sed 's#"/assets/node_modules/#(globalThis.__TABI_ASSET_BASE__||"/")+"assets/node_modules/#g' "$JS" > web-dist/app.js
cp -r dist/assets web-dist/assets
cp web/index.html web-dist/index.html
echo "built web-dist/"
