# K_情報管理（info-hub.html・info-hub-webapp.gs）のテスト

画面（`dashboard/info-hub.html`）と GAS（`gas/info-hub-webapp.gs`）の動作確認です。ネットワークには出ません。
偽物のデータは、スプレッドシート「K_情報管理DB」の実際の形（2026-12-04 に作ったタブ・見出しの並び・初期データ）に合わせてあります。

- `gas_harness.js` … gs を Node の vm で動かすための偽物一式（SpreadsheetApp・UrlFetchApp・CacheService など）。
  本物のシートと同じく、`yyyy-MM-dd HH:mm` の文字は日時に、数字だけの文字は数値に、`'` で始まる文字は文字のままになる。
  `=` などで始まる文字がそのまま入ったときは「数式として読まれた」印を付ける
- `verify_gas_info_hub.js` … GAS の検証（ダッシュボードの配信は不要）
- `verify_info_hub_page.js` … 画面の検証（Playwright。dashboard の配信はテストが自分でポート 8813 で行う）
- `verify_gas_tool_merge.js` … 同じツールをまとめる関数（toolMergeDryRun・toolMergeRun）の検証。シートは本番の形
  （業務 9 件・ツール 63 件・ツール_業務 63 行・履歴はツールごとの本番の件数 304 行）。まとめる7組は本番と同じ
- `verify_gas_tool_links.js` … 「ツール_業務」タブ（ツールとパネルのつながり）と移し替えの関数（toolLinksDryRun・toolLinksMigrate）の検証。
  シートは本番の形（2026-12-08：業務 9 件・ツール 63 件。ID・業務ID・並び順・名前は本番どおり）

```sh
node tests/info-hub/verify_gas_info_hub.js   # 見られる人・編集できる人（@10-ff.com・設定タブの名簿）、ツールの登録・変更・削除と自動の履歴、
                                             # 履歴の手修正・元に戻す・隠す・手で書き足す、メモ、GitHub の取り込み（PR番号・重ならない・失敗時）、
                                             # 数式にならないこと、見出しの並びが変わっても動くこと
node tests/info-hub/verify_gas_info_hub.js --links   # 同じテストを「ツール_業務」タブがある形（移し替えたあと）で動かす
node tests/info-hub/verify_gas_tool_links.js # つながりでの読み込み・登録・変更（業務の付け替え・2つのパネル）・削除・業務の削除・並べ替え・GitHub 取込、
                                             # DryRun（何も書かない・63 行）・Migrate（控えのタブ → ツール_業務タブ → 1対1）・もうあれば何もしない、
                                             # 出すパネルを複数受け取る保存（足す・外す・両方・履歴の行・古い形も動く）・このパネルにも出す（linkTool）
node tests/info-hub/verify_gas_tool_merge.js # まとめる：DryRun は何も書かない・Run でつながり／履歴／仕様／ツールの行が変わる・控えのタブ・
                                             # 残す方がもう出ているとき・止める理由（URL・仕様・タブ無し・残す方が無い）・済みの組は飛ばす・2回目は何もしない
node tests/info-hub/verify_info_hub_page.js  # ログイン画面、見るだけの人（カード・絞り込み・検索・開く・4つのタブ・ボタンが出ない）、
                                             # 編集できる人（ツールの変更・履歴の手修正・隠す・書き足す・メモが正しく送られる）、
                                             # つながり（2つのパネルに出る・履歴・最終更新・パネルごとの並べ替え・変更の窓・削除の確認）、
                                             # 窓のレ点（全部の業務・開いたパネルにレ点・＋足す／－外す・全部外すと保存できない・4列／スマホ2列）、
                                             # 二重登録の知らせ（完全一致だけ・このパネルにも出す・別のツールとして登録）、ほかにも出ているパネル、
                                             # エラーの表示、HTML や javascript: の URL をそのまま出さないこと。SHOT_DIR=フォルダ で画面を保存
node tests/info-hub/verify_info_hub_page.js --links  # 同じテストを、GAS が links を返す形（移し替えたあと）で動かす
```

`--links` のとき、`gas_harness.js` はツールタブから「ツール_業務」タブを1対1で作り、`rowsOf('ツール')` の「業務ID」「並び順」を
「ツール_業務」タブの値で返します（前からのテストをそのまま使うため）。ツールタブそのものは `rawRowsOf` で見ます。

`playwright` がリポジトリに入っていないときは、リポジトリの外のフォルダに入れて `NODE_PATH` で指定します（他のフォルダのテストと同じ）。
