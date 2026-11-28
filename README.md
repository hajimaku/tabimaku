# たびまく帳（個人用 旅行記録アプリ）

旅行を「旅行 → 1日 → 思い出」の3階層で記録し、写真・メモ・支出をあとから振り返るための iPhone 向けアプリ。
React Native + Expo（SDK 58）+ TypeScript。**Expo Go 同梱モジュールだけ**で動き、独自のネイティブビルドは不要。

## 技術構成

| 用途 | 採用 | 備考 |
|---|---|---|
| SDK | Expo SDK 58（RN 0.88 / React 19.3） | npm の `expo@latest`。依存は `expo/bundledNativeModules.json`（Expo Go 同梱版）に合わせた |
| 画面遷移 | expo-router（`src/app/`） | |
| 保存 | expo-sqlite（`PRAGMA user_version` でスキーマ版管理） | オフライン動作・再起動後も保持 |
| 写真 | expo-image-picker（EXIF取得）→ expo-image-manipulator（長辺1600px JPEG＋一覧用480pxサムネイル）→ expo-file-system で `Documents/photos/` へ保存 | DB には相対ファイル名のみ保存 |
| 表示 | expo-image | |
| バックアップ | 無圧縮 ZIP（自前実装・CRC32検証）＋ expo-sharing / expo-document-picker | |
| 並べ替え | React Native 標準の PanResponder | Reanimated / Gesture Handler に依存しない |

## ディレクトリ

```
src/app/            画面（旅行一覧・旅行詳細・日別・思い出の追加/編集/詳細・バックアップ）
src/components/     UI部品（テーマ、フォーム、日付欄、並べ替えリストなど）
src/db/             スキーマとリポジトリ（SQL）
src/lib/            純粋ロジック（日付・EXIF・通貨・並び順・日程・ZIP・バックアップ形式）← テスト対象
src/services/       Expo API を使う処理（ファイル保存・写真取り込み・バックアップ入出力）
__tests__/          ロジック・DB・バックアップのテスト（Node 組み込み SQLite で実SQLを実行）
```

## コマンド

```bash
npm install
npm test             # Jest（ロジック・DB・バックアップ）
npm run typecheck    # アプリ本体とテストの型チェック
npx expo lint
npx expo start       # 開発サーバー（Expo Go から接続）
```

## 仕様上の判断・仮定（未決定だった細部）

- **日時の持ち方**：すべて「現地の壁時計時刻」の文字列（`YYYY-MM-DD` / `HH:mm` / `YYYY-MM-DDTHH:mm:ss`）で保存し、端末のタイムゾーンでは解釈しない。日付ピッカーも `timeZoneName="UTC"` で壁時計の値をそのまま受け渡すため、帰国後や夏時間でもずれない。
- **撮影日時**：`DateTimeOriginal` → `DateTimeDigitized` の順に採用。時差は `OffsetTimeOriginal` があるとき、または GPS の UTC 時刻との差が 15 分単位で一致するときだけ記録し、それ以外は「時差情報なし」と表示（推測しない）。TIFF の `DateTime`（更新日時）や取り込み日時は撮影日時に使わない。手入力すると「手入力」扱いになり時差は空になる。
- **時刻の提案**：最初に添付した写真の撮影時刻を、思い出の時刻が未設定かつ日時を手で触っていない場合だけ入れる。撮影日が日別ページの日付と違う場合は時刻も入れず、「◯/◯ のページへ移す」ボタンを出す（押したときだけ日付と時刻を設定）。
- **日程変更**：期間外になった日の思い出・感想は削除せず、旅行詳細に「期間外」の日として残す（変更前に件数を確認）。
- **タイトル未入力**：メモの1行目（24文字まで）→「◯◯にて」（場所）→「写真の思い出」/「思い出」の順で代替表示。
- **通貨**：JPY/EUR/GBP をワンタップ、その他は3文字コードを入力。小数桁は JPY・KRW など 0 桁、BHD など 3 桁、それ以外 2 桁。金額は最小単位の整数で保存。空欄は「未入力」（件数を併記）で 0 と区別。表示は `.00` を省略（€7, €7.50）。内容も金額も空の行は保存しない。
- **並び順**：日ごとに「日時順 / 手動順」を持つ。手動順の日に追加・移動してきた思い出は末尾。「日時順に戻す」で手動順を解除。ドラッグに加えて ▲▼ ボタンでも移動可能。
- **写真の上限**：ピッカーの `selectionLimit` に加え、取り込み処理でも 3 枚を超える分を捨てて通知。
- **未保存の写真**：思い出の編集をキャンセルした場合、その編集で取り込んだ写真ファイルは削除。参照されないファイルは起動時にも掃除（直近1時間分は残す）。

## バックアップ形式

`tabimaku-backup-YYYYMMDD-HHMMSS.zip`（無圧縮 ZIP。「ファイル」アプリで中身も確認可）

```
manifest.json   { format: "tabimaku-backup", formatVersion: 1, schemaVersion: 1, exportedAt, appVersion, counts, data: {trips, days, memories, photos, expenses} }
photos/<id>.jpg     閲覧用写真
photos/<id>_t.jpg   サムネイル
```

- 画像はファイル名（相対）で参照するので、別の端末・別の保存場所に復元しても表示できる。
- 復元手順：①ZIP構造・マニフェスト（型・参照整合性・件数・写真3枚以内）・全写真の CRC を検証 → ②内容と現在の件数を見せて確認 → ③写真を一時フォルダへ展開 → ④現在のデータを `Documents/safety-backups/` に退避（最新3件、画面から共有・復元可）→ ⑤写真フォルダを入れ替え、DB をトランザクションで全置換。DB 置換に失敗したら写真フォルダを戻す。途中でアプリが落ちた場合も、次回起動時にマーカーと DB 内のトークンで確定/未確定を判定して後片付けする。
- 壊れたファイル・別アプリのファイル・新しすぎる形式は ①で止まり、既存データには触れない。

## iPhone の Expo Go で使う

Expo Go はアプリの JavaScript を**開発サーバーから読み込む**ため、iPhone から届く場所で `npx expo start` が動いている必要がある。

### パソコンなしで試す方法（例：GitHub Codespaces を iPhone の Safari から使う）

1. iPhone に **Expo Go**（App Store、SDK 58 対応の最新版）を入れる。
2. Safari で GitHub のこのリポジトリを開き、ブランチ `claude/iphone-travel-journal-app-gbpuar` を選んで「Code → Codespaces → Create codespace」（ボタンが出ない場合は Safari の「デスクトップ用Webサイトを表示」）。
3. ターミナルで:
   ```bash
   npm ci
   npx expo login          # 無料の Expo アカウント（トンネル機能に必要）
   npx expo start --tunnel
   ```
4. 表示された `exp://…` の URL をコピーし、iPhone の Safari のアドレス欄に貼って開く → Expo Go が起動してアプリが読み込まれる。（同じ Expo アカウントで Expo Go にログインしておくと、Expo Go の画面にも開発サーバーが表示される場合がある）

### 使うときの条件・注意

- アプリを開く（読み込む）ときは開発サーバーが動いている必要がある。読み込んだ後の記録・閲覧・編集は端末内で完結し、オフラインでも動く。
- データ（SQLite・写真）は Expo Go の中のこのプロジェクト用領域に保存される。**Expo Go を削除するとデータも消える**ので、定期的に「バックアップ」から書き出して「ファイル」に保存すること。
- Expo Go のログイン状態やプロジェクト名（`slug`）が変わると、別の保存領域として扱われる可能性がある。変えずに使い、念のためバックアップを取っておく。
- 開発サーバーなしで日常的に使いたい場合は、将来 EAS Update や開発ビルド（要 Apple Developer）への移行を検討。
