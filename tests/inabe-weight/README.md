# 【いなべ】出荷重量計測表（基準値_考察 のグラフ）のテスト

**本番の GAS は `gas/inabe-weight/live/` を clasp で取り込んだものです（スクリプト ID 1K2PxQEOEoiaYPrG2vuMMnetmWKJ1gfybCp5kD036WEFY9O3_qsnrzynf）。直したら clasp push で反映します。**

- `基準値グラフ.js` は群馬（`gas/gunma-weight/live/基準値グラフ.js`）と同じ中身です。直すときは両方を同じに直し、両方に clasp push します
- push の直前に、空の作業用フォルダへ `clasp clone` して、Apps Script 側に変わりがないかを確かめます（live フォルダで `clasp pull` すると手元の直しが上書きされます）
- clasp は PowerShell で動かします（Git Bash だと「Content directory is a symlink」で止まります）
- `.clasp.json`・`.clasprc.json` はコミットしません（.gitignore に入っています）
- deploy はいりません（シートに付いたスクリプトなので push で反映されます）
- Apps Script のエディタを開いたまま保存すると、push した中身が古い中身で上書きされることがあります

テストは Node で動かします。実際のスプレッドシートには読み書きしません。

| ファイル | 内容 |
|---|---|
| `verify_kijun_chart_inabe.js`（20件） | 群馬と同じ中身であること・拠点の名前や ID が入っていないこと、onOpen（今のメニュー「データベースにCSVインポート」は◎なしのまま、「◆基準値グラフ」→「グラフを作り直す」を追加、onOpen は1つだけ）、appsscript.json の Sheets 追加サービス（v4）、バックアップのタブの名前（「基準値_考察_バックアップ_」で始まるタブがあれば作らない・新しく作るときは1回目に押した日 MMDD）、いなべの作りでの動き（右端は P 列 12/3、3〜23行目は式があるので何も入れない・欠けたセルにだけ入れて 24・25行目には入れない、重さのない日を飛ばす、G63・G65 の範囲を P 列まで、9個のグラフが BT の中に重ならずに入る） |

細かい関数の確かめは `tests/gunma-weight/verify_kijun_chart_helpers.js` にあります（同じファイルなので、いなべにも当てはまります）。

モックの形（2026-12-15 にユーザーが実物から読んだいなべの「基準値_考察」タブ、gid 1573637388）：

- 1行目：F1 11/23 〜 P1 12/3 に手入力の日付、2行目は曜日
- 3〜23行目：21商品（秀S9 〜 混載）。F列〜BT列に「集計表」から重さを読む式（群馬の F5 と同じ形）。F24 は空
- 63〜87行目・G63・G65 の式は群馬と同じ（`$F$1:$BT$1`、`$F$3:$BT$25`）
- 群馬にないタブ（「データベース のコピー20261126」「基準設定」など）がある

## 実行方法

```sh
node tests/inabe-weight/verify_kijun_chart_inabe.js
node tests/gunma-weight/verify_kijun_chart_helpers.js
```
