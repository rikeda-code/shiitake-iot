# K_情報管理（info-hub.html・info-hub-webapp.gs）のテスト

画面（`dashboard/info-hub.html`）と GAS（`gas/info-hub-webapp.gs`）の動作確認です。ネットワークには出ません。
偽物のデータは、スプレッドシート「K_情報管理DB」の実際の形（2026-12-04 に作ったタブ・見出しの並び・初期データ）に合わせてあります。

- `gas_harness.js` … gs を Node の vm で動かすための偽物一式（SpreadsheetApp・UrlFetchApp・CacheService など）。
  本物のシートと同じく、`yyyy-MM-dd HH:mm` の文字は日時に、数字だけの文字は数値に、`'` で始まる文字は文字のままになる。
  `=` などで始まる文字がそのまま入ったときは「数式として読まれた」印を付ける
- `verify_gas_info_hub.js` … GAS の検証（ダッシュボードの配信は不要）
- `verify_info_hub_page.js` … 画面の検証（Playwright。dashboard の配信はテストが自分でポート 8813 で行う）

```sh
node tests/info-hub/verify_gas_info_hub.js   # 見られる人・編集できる人（@10-ff.com・設定タブの名簿）、ツールの登録・変更・削除と自動の履歴、
                                             # 履歴の手修正・元に戻す・隠す・手で書き足す、メモ、GitHub の取り込み（PR番号・重ならない・失敗時）、
                                             # 数式にならないこと、見出しの並びが変わっても動くこと
node tests/info-hub/verify_info_hub_page.js  # ログイン画面、見るだけの人（カード・絞り込み・検索・開く・4つのタブ・ボタンが出ない）、
                                             # 編集できる人（ツールの変更・履歴の手修正・隠す・書き足す・メモが正しく送られる）、
                                             # エラーの表示、HTML や javascript: の URL をそのまま出さないこと。SHOT_DIR=フォルダ で画面を保存
```

`playwright` がリポジトリに入っていないときは、リポジトリの外のフォルダに入れて `NODE_PATH` で指定します（他のフォルダのテストと同じ）。
