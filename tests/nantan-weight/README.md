# 【南丹】出荷重量計測表_手入力（基準値_考察 のグラフ）のテスト

**本番の GAS は `gas/nantan-weight/live/` を clasp で取り込んだものです（スクリプト ID 1MAbi5shNVwGK0s0PqOJvSwaC2zvM2o3TS5CZfVkX9VuF6SfUjXCeTeP8）。直したら clasp push で反映します。**

- `基準値グラフ.js` は群馬・いなべと同じ中身です。直すときは3つとも同じに直し、3つとも clasp push します
- このファイルはいなべのファイルをコピーしたもので、Apps Script もいなべのコピーです。`CSVHHHHMMDD.js`（CSV の取り込み）と `加工量入力.js` の取り込み先・送り先は、いなべのスプレッドシート（1LNUYA…）のままです。南丹ではこのシートで CSV の取り込みを使っていません
- そのため、`importCSVFromFolderver2`・`appendDataToDB`・`autoImport` は最初で止めています（画面から押すと「南丹のシートでは、この処理は使いません（いなべのファイルに書き込んでしまうため止めています）」と出し、画面が無いときはログに書くだけ）。メニュー「データベースにCSVインポート」も出しません。いなべ用の中身（フォルダ ID・取り込み先）は、将来 南丹用に直すときのために残しています
- push の直前に、空の作業用フォルダへ `clasp clone` して、Apps Script 側に変わりがないかを確かめます（live フォルダで `clasp pull` すると手元の直しが上書きされます）
- clasp は PowerShell で動かします。`.clasp.json`・`.clasprc.json` はコミットしません。deploy はいりません
- Apps Script のエディタを開いたまま保存すると、push した中身が古い中身で上書きされることがあります

テストは Node で動かします。実際のスプレッドシートには読み書きしません。

| ファイル | 内容 |
|---|---|
| `verify_nantan_inabe_disabled.js`（40件） | いなべ用のまま残っている3つ（`importCSVFromFolderver2`・`appendDataToDB`・`autoImport`）が、画面から押したとき・画面が無いとき（トリガーなど）のどちらでも、いなべ のスプレッドシート・フォルダを開かず、南丹のシートにも触らずに止まること（画面ありはメッセージ1回、画面なしはログだけ、どちらもエラーにならない）。onOpen のメニューが「◆基準値グラフ」→「グラフを作り直す」だけで「データベースにCSVインポート」が無いこと。いなべ用の中身（フォルダ ID・取り込み先・書き込み）が残っていて、3つとも最初の文で止めていること |
| `verify_kijun_chart_nantan.js`（30件） | 群馬・いなべと同じ中身であること、onOpen（メニュー「データベースにCSVインポート」は出さない、「◆基準値グラフ」→「グラフを作り直す」を追加、onOpen は1つだけ）、appsscript.json の Sheets 追加サービス（v4）。本体（kjRebuild_）を作り物のシートと Sheets API で最後まで動かし、F列に式のある行が1つもない南丹の作りで、エラーにならないこと・重さの行（3〜25行目）と1・2行目に何も書き込まないこと・手入力の重さをそのまま使うこと・結果の画面の文（7個、11/23〜11/29、置き場所の確認、右端 M 列、バックアップ _MMDD、見本 409px ごと）・今の8個を消して7個作ること（かたまり・タイトル・460×640・30行目・470px ごと・列は足さない）・G63/G65 の範囲を M 列までに直すこと。2回目（12/1 に手入力を足した）も、見本とバックアップを使い回して 8個作ること |

細かい関数の確かめは `tests/gunma-weight/verify_kijun_chart_helpers.js` と `tests/inabe-weight/verify_kijun_chart_inabe.js` にあります。

モックの形（2026-12-15 にユーザーが実物から読んだ南丹の「基準値_考察」タブ、gid 1573637388）：

- 1行目：F1 11/23 〜 M1 11/30 に手入力の日付、2行目は曜日
- 3〜8行目：6商品（M8(A)・M8(B)・L6(A)・L6(B)・2L4(A)・2L4(B)）。重さはすべて手入力の数字で、F列に式はない。9〜25行目は空
- 重さがあるのは 11/23〜11/29 の7日（11/30 は空）
- 63〜87行目の作りはいなべと同じ。今のグラフは 11/23〜11/30 の8個（30行目、460×640、左端が 409px ずつ）

## 実行方法

```sh
node tests/nantan-weight/verify_nantan_inabe_disabled.js
node tests/nantan-weight/verify_kijun_chart_nantan.js
node tests/inabe-weight/verify_kijun_chart_inabe.js
node tests/gunma-weight/verify_kijun_chart_helpers.js
```
