// gas/info-hub-webapp.gs（K_情報管理の GAS）の検証。SpreadsheetApp・UrlFetchApp などを偽物に差し替え、Node の vm で gs をそのまま動かす。
// シートは実際の「K_情報管理DB」の形（gas_harness.js）。確かめること：
//  - 見られる人・編集できる人：トークンなし・期限切れ・@example.com 以外は断る／編集できる人は「設定」タブで判定（大文字小文字は同じ扱い）
//  - 見るだけの人は読めるが、書き込みはすべて断る
//  - ツールの登録・変更・削除で、ツール・仕様タブが変わり、履歴タブに「自動で書いた内容」つきで1行ずつ残る
//  - 変えたところがないときは履歴を書かない／業務を移したときは移した先を書く
//  - 履歴の手修正：内容は変わり「自動で書いた内容」は残る／元に戻す／隠す
//  - GitHub の取り込み：PR番号の切り出し・同じコミットは2回足さない・失敗したら「GitHub取込済み」を進めない
//  - 種類「フォルダ」：一覧の並び・登録・変更
//  - 並べ替え：業務・ツールの並び順を書き直す／見るだけの人は断る／ID が合わないときは保存しない／ほかの業務は変えない／更新日時・履歴は変えない
//  - 読むブランチ：sha=main を付ける（デフォルトのブランチは main ではない）・「設定」タブの「GitHubブランチ」を使う
//  - 「=」で始まる文字が数式にならない／見出しの列の並びが変わっても動く
// 実行：node tests/info-hub/verify_gas_info_hub.js
//       --links を付けると、「ツール_業務」タブがある形（移し替えたあと）で同じテストを動かす（gas_harness.js の説明を参照）
const { makeEnv, commit, check, finish, HEADERS } = require('./gas_harness');

const USERS = { kodama: 'User1@example.com', staff: 'staff@example.com', outside: 'someone@example.org' };

/* ---------- 見られる人・編集できる人 ---------- */
{
  const env = makeEnv({ users: USERS });
  const r0 = env.post({ action: 'load' });
  check('トークンなしは断る', r0.status === 'error' && /ログイン/.test(r0.message), r0);
  const r1 = env.post({ action: 'load', idToken: 'expired' });
  check('期限切れのトークンは読み込み直しを促す', r1.status === 'error' && /期限/.test(r1.message), r1);
  const r2 = env.post({ action: 'load', idToken: 'outside' });
  check('@example.com 以外は断る', r2.status === 'error' && /example\.com/.test(r2.message), r2);
  const r3 = env.post({ action: 'load', idToken: 'staff' });
  check('@example.com の人は読める（見るだけ）', r3.status === 'ok' && r3.me.email === 'staff@example.com' && r3.me.canEdit === false, r3.me);
  check('読み込み：業務5件を並び順で返す', r3.businesses.map(b => b.name).join(',') === '収穫管理,出荷・在庫,工数・要員計画,シフト,栽培・発芽', r3.businesses);
  check('読み込み：並び順は数で返す', r3.tools.every(t => typeof t.order === 'number'), r3.tools);
  const r4 = env.post({ action: 'load', idToken: 'kodama' });
  check('設定タブの「編集できる人」は大文字小文字を問わず編集できる', r4.me.canEdit === true && r4.me.email === 'user1@example.com', r4.me);
  env.post({ action: 'load', idToken: 'kodama' });
  check('同じトークンの確認はキャッシュする（Google への問い合わせは1回）', env.calls.lookup === 3 + 1, env.calls.lookup);

  const writes = [
    { action: 'saveTool', tool: { businessId: 'b2', type: 'PDF', name: 'x' } },
    { action: 'deleteTool', id: 't05' },
    { action: 'saveBusiness', name: '新しい業務' },
    { action: 'editHistory', id: 'h1', text: 'x' },
    { action: 'saveMemo', businessId: 'b2', text: 'x' },
  ];
  const denied = writes.map(w => env.post(Object.assign({ idToken: 'staff' }, w)));
  check('見るだけの人の書き込みはすべて断る', denied.every(r => r.status === 'error' && /編集できる人ではありません/.test(r.message)), denied);
  check('断ったときはシートを変えない', env.rowsOf('ツール').length === 3 && env.rowsOf('履歴').length === 0 && env.rowsOf('メモ').length === 0);

  // 名簿に足すと、その人も編集できる
  env.sheets['設定'].type(3, 2, 'staff@example.com');
  check('設定タブに足した人は編集できる', env.post({ action: 'load', idToken: 'staff' }).me.canEdit === true);
}

/* ---------- ツールの登録・変更・削除と自動の履歴 ---------- */
{
  const env = makeEnv({ users: USERS });
  const K = { idToken: 'kodama' };
  const bad = env.post(Object.assign({ action: 'saveTool', tool: { businessId: 'b2', type: 'Excel', name: 'x' } }, K));
  check('種類が一覧にないときは断る', bad.status === 'error' && /種類/.test(bad.message), bad);
  const badUrl = env.post(Object.assign({ action: 'saveTool', tool: { businessId: 'b2', type: 'PDF', name: 'x', url: 'javascript:alert(1)' } }, K));
  check('http(s) 以外の URL は断る', badUrl.status === 'error' && /http/.test(badUrl.message), badUrl);

  const r = env.post(Object.assign({ action: 'saveTool',
    tool: { businessId: 'b2', type: 'PDF', name: '出荷基準書', url: 'https://drive.google.com/file/d/abc/view', source: '' },
    spec: { purpose: '出荷の基準を確かめる', data: '', usage: '' }, reason: '新しく作った' }, K));
  check('ツールを登録できる', r.status === 'ok' && /^t/.test(r.id), r);
  const tools = env.rowsOf('ツール');
  const added = tools.find(t => t['ID'] === r.id);
  check('登録：ツールタブに1行（並び順はその業務の最後）', added && added['業務ID'] === 'b2' && added['種類'] === 'PDF' && added['並び順'] === 3 && added['更新した人'] === 'user1@example.com', added);
  const spec = env.rowsOf('仕様').find(s => s['ツールID'] === r.id);
  check('登録：仕様タブに1行', spec && spec['目的'] === '出荷の基準を確かめる', spec);
  let hist = env.rowsOf('履歴');
  check('登録：履歴に「登録」が1行（出どころ＝画面・自動で書いた内容＝内容・理由つき）',
    hist.length === 1 && hist[0]['操作'] === '登録' && hist[0]['出どころ'] === '画面' && hist[0]['内容'] === '「出荷基準書」（PDF）を登録：新しく作った'
    && hist[0]['自動で書いた内容'] === hist[0]['内容'] && hist[0]['業務ID'] === 'b2' && hist[0]['ツールID'] === r.id && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(hist[0]['日時']), hist);

  // 何も変えずに保存 → 履歴は増えない
  const same = env.post(Object.assign({ action: 'saveTool', tool: { id: 't05', businessId: 'b2', type: 'ダッシュボード', name: '在庫検証ダッシュボード', url: 'https://shiitake-iot.web.app/stock-check.html', source: 'dashboard/stock-check.html' } }, K));
  check('変えたところがなければ履歴を書かない', same.status === 'ok' && same.changed === false && env.rowsOf('履歴').length === 1, same);

  const ch = env.post(Object.assign({ action: 'saveTool',
    tool: { id: 't05', businessId: 'b2', type: 'ダッシュボード', name: '在庫検証ダッシュボード', url: 'https://shiitake-iot.web.app/stock-check.html?v=2', source: 'dashboard/stock-check.html' },
    spec: { purpose: '在庫の数を確かめる' }, reason: 'URL を差し替え' }, K));
  hist = env.rowsOf('履歴');
  check('変更：変えた項目と理由を履歴に書く', ch.changed === true && hist[1]['操作'] === '変更' && hist[1]['内容'] === '「在庫検証ダッシュボード」を変更（開く先URL・仕様の目的）：URL を差し替え', hist[1]);
  check('変更：ツールタブの URL と更新した人が変わる', env.rowsOf('ツール').find(t => t['ID'] === 't05')['開く先URL'] === 'https://shiitake-iot.web.app/stock-check.html?v=2');

  const mv = env.post(Object.assign({ action: 'saveTool', tool: { id: 't16', businessId: 'b3', type: 'GAS', name: '拠点シフト表 Webアプリ', url: '', source: 'gas/shift-webapp.gs' } }, K));
  hist = env.rowsOf('履歴');
  check('業務を移したときは、移した先を書き、履歴は移した先の業務に付く', mv.status === 'ok' && hist[2]['内容'] === '「拠点シフト表 Webアプリ」を変更（業務）。業務を「シフト」から「工数・要員計画」に移動' && hist[2]['業務ID'] === 'b3', hist[2]);

  const del = env.post(Object.assign({ action: 'deleteTool', id: r.id, reason: '古くなった' }, K));
  hist = env.rowsOf('履歴');
  check('削除：ツール・仕様の行が消え、履歴に何を消したかが残る', del.status === 'ok' && !env.rowsOf('ツール').some(t => t['ID'] === r.id)
    && !env.rowsOf('仕様').some(s => s['ツールID'] === r.id)
    && hist[3]['内容'] === '「出荷基準書」（PDF・https://drive.google.com/file/d/abc/view）を削除：古くなった', hist[3]);
  check('削除：ほかのツールの行は残る', env.rowsOf('ツール').map(t => t['ID']).join(',') === 't05,t06,t16');

  const f = env.post(Object.assign({ action: 'saveTool', tool: { businessId: 'b2', type: 'その他', name: '=HYPERLINK("x")', url: '' }, spec: { usage: '-1 から始まる手順' } }, K));
  check('「=」「-」で始まる文字は数式にならず、そのまま入る', f.status === 'ok' && env.rowsOf('ツール').find(t => t['ID'] === f.id)['ツール名'] === '=HYPERLINK("x")'
    && env.rowsOf('仕様').find(s => s['ツールID'] === f.id)['使い方・注意点'] === '-1 から始まる手順', env.rowsOf('ツール'));

  // 種類「フォルダ」（ドライブのフォルダ）
  check('種類の一覧に「フォルダ」が「画像」と「その他」の間にある', env.post(Object.assign({ action: 'load' }, K)).toolTypes.join(',') === 'ダッシュボード,スプレッドシート,GAS,PDF,画像,フォルダ,その他');
  const fo = env.post(Object.assign({ action: 'saveTool', tool: { businessId: 'b1', type: 'フォルダ', name: '収穫管理表フォルダ', url: 'https://drive.google.com/drive/folders/1PU6S5OGTJgaQ6hP07aaGmcNfGS1Kuxf4', source: '' } }, K));
  const foRow = env.rowsOf('ツール').find(t => t['ID'] === fo.id);
  check('種類「フォルダ」で登録でき、履歴に「（フォルダ）を登録」と残る', fo.status === 'ok' && foRow && foRow['種類'] === 'フォルダ'
    && env.rowsOf('履歴').slice(-1)[0]['内容'] === '「収穫管理表フォルダ」（フォルダ）を登録', fo);
  const toFolder = env.post(Object.assign({ action: 'saveTool', tool: { id: fo.id, businessId: 'b1', type: 'その他', name: '収穫管理表フォルダ', url: foRow['開く先URL'], source: '' } }, K));
  check('「フォルダ」からほかの種類への変更も履歴に残る', toFolder.changed === true && env.rowsOf('履歴').slice(-1)[0]['内容'] === '「収穫管理表フォルダ」を変更（種類）', env.rowsOf('履歴').slice(-1)[0]);

  // 業務
  const nb =env.post(Object.assign({ action: 'saveBusiness', name: '経営・組織' }, K));
  check('業務を追加できる（並び順は最後）', nb.status === 'ok' && env.rowsOf('業務').find(b => b['ID'] === nb.id)['並び順'] === 6);
  const dup = env.post(Object.assign({ action: 'saveBusiness', name: '出荷・在庫' }, K));
  check('同じ名前の業務は断る', dup.status === 'error', dup);
  const delBiz = env.post(Object.assign({ action: 'deleteBusiness', id: 'b2' }, K));
  if (!env.linkMode) check('ツールが残っている業務は消せない', delBiz.status === 'error' && /ツールが残って/.test(delBiz.message), delBiz);
  // 「ツール_業務」タブがあるとき（決めたこと5）：ツールは消さず、その業務とのつながりだけ外す
  else check('（ツール_業務あり）ツールが残っている業務も消せ、ツールは残ってつながりだけ外れる', delBiz.status === 'ok' && delBiz.unlinked === 3
    && ['t05', 't06'].every(id => env.rowsOf('ツール').some(t => t['ID'] === id && t['業務ID'] === '')) && !env.rawRowsOf('ツール_業務').some(l => l['業務ID'] === 'b2'), delBiz);
  const delEmpty = env.post(Object.assign({ action: 'deleteBusiness', id: nb.id }, K));
  check('空の業務は消せて、履歴に残る', delEmpty.status === 'ok' && env.rowsOf('履歴').slice(-1)[0]['内容'] === '業務「経営・組織」を削除');
}

/* ---------- 履歴の手修正・元に戻す・隠す・手で書き足す ---------- */
{
  const env = makeEnv({ users: USERS });
  const K = { idToken: 'kodama' };
  env.post(Object.assign({ action: 'saveTool', tool: { id: 't05', businessId: 'b2', type: 'ダッシュボード', name: '在庫検証ダッシュボード', url: 'https://example.com/', source: 'dashboard/stock-check.html' } }, K));
  const h = env.post(Object.assign({ action: 'load' }, K)).history[0];
  const e1 = env.post(Object.assign({ action: 'editHistory', id: h.id, text: 'URL をテスト用に変更（12/5 に戻す）' }, K));
  let row = env.rowsOf('履歴')[0];
  check('手修正：内容が変わり、自動で書いた内容は残る', e1.status === 'ok' && row['内容'] === 'URL をテスト用に変更（12/5 に戻す）' && row['自動で書いた内容'] === h.text
    && row['手修正した人'] === 'user1@example.com' && /^\d{4}-/.test(row['手修正日時']), row);
  const loaded = env.post(Object.assign({ action: 'load' }, K)).history[0];
  check('手修正：読み込みで手修正した人・元の文章が返る', loaded.editedBy === 'user1@example.com' && loaded.autoText === h.text, loaded);
  const empty = env.post(Object.assign({ action: 'editHistory', id: h.id, text: '  ' }, K));
  check('空の内容には直せない（隠すを使う）', empty.status === 'error', empty);
  env.post(Object.assign({ action: 'revertHistory', id: h.id }, K));
  row = env.rowsOf('履歴')[0];
  check('元に戻す：自動で書いた内容に戻り、手修正の印が消える', row['内容'] === h.text && row['手修正した人'] === '' && row['手修正日時'] === '', row);
  env.post(Object.assign({ action: 'hideHistory', id: h.id, hidden: true }, K));
  check('隠す：非表示の列に印が付き、読み込みで hidden になる', env.rowsOf('履歴')[0]['非表示'] === '隠す' && env.post(Object.assign({ action: 'load' }, K)).history[0].hidden === true);
  env.post(Object.assign({ action: 'hideHistory', id: h.id, hidden: false }, K));
  check('表示に戻す', env.rowsOf('履歴')[0]['非表示'] === '' && env.post(Object.assign({ action: 'load' }, K)).history[0].hidden === false);
  const add = env.post(Object.assign({ action: 'addHistory', businessId: 'b2', toolId: 't06', text: 'Apps Script で再デプロイ（バージョン 12）' }, K));
  row = env.rowsOf('履歴').slice(-1)[0];
  check('手で書き足す：出どころ＝手入力、自動で書いた内容は空', add.status === 'ok' && row['出どころ'] === '手入力' && row['自動で書いた内容'] === '' && row['ツールID'] === 't06', row);
  const e2 = env.post(Object.assign({ action: 'editHistory', id: add.id, text: '再デプロイ（バージョン 13）' }, K));
  row = env.rowsOf('履歴').slice(-1)[0];
  check('手入力の行を直しても、自動で書いた内容は空のまま（元に戻すは出ない）', e2.status === 'ok' && row['自動で書いた内容'] === '' && env.post(Object.assign({ action: 'revertHistory', id: add.id }, K)).status === 'error', row);

  // メモ
  const m = env.post(Object.assign({ action: 'saveMemo', businessId: 'b2', text: '群馬の過積載の基準を見直す' }, K));
  env.post(Object.assign({ action: 'saveMemo', id: m.id, text: '群馬の過積載の基準を 1月に見直す' }, K));
  const memo = env.rowsOf('メモ')[0];
  check('メモ：書いて直せる（書いた人・日時は最初のまま）', memo['内容'] === '群馬の過積載の基準を 1月に見直す' && memo['書いた人'] === 'user1@example.com' && memo['書いた日時'] !== '', memo);
  env.post(Object.assign({ action: 'deleteMemo', id: m.id }, K));
  check('メモ：消せる', env.rowsOf('メモ').length === 0);
}

/* ---------- GitHub の取り込み ---------- */
{
  const commits = {
    'dashboard/stock-check.html': [
      commit('aaa594', '在庫検証ダッシュボード：拠点の切り替えボタンをタイトルのすぐ右に並べる (#594)\n\n本文', '2026-12-04T01:00:00Z', 'mkodama-dotcom'),
      commit('aaa559', '在庫検証：群馬の過積載に A3・B8 を追加（+10.7% → +10.4%） (#559)', '2026-11-16T05:30:00Z', 'rikeda-code'),
      commit('old001', 'とても古い変更 (#10)', '2026-01-01T00:00:00Z', 'rikeda-code'),
    ],
    'gas/shift-webapp.gs': [commit('bbb001', 'PR番号のないコミット', '2026-11-20T00:00:00Z', null, 'Local Name')],
  };
  const env = makeEnv({ users: USERS, commits });
  const r1 = env.ctx.importGitHubCommits();
  let hist = env.rowsOf('履歴');
  check('取り込み：ソースの場所があるツールだけ GitHub に問い合わせる', env.calls.github.map(c => c.path).sort().join(',') === 'dashboard/shiitake-shipment-plan.html,dashboard/stock-check.html,gas/shift-webapp.gs', env.calls.github);
  check('取り込み：初回は90日前から（それより古いコミットは入れない）', r1.added === 3 && !hist.some(h => h['コミット'] === 'old001'), hist);
  const h594 = hist.find(h => h['コミット'] === 'aaa594');
  check('取り込み：1行目から PR番号を切り出し、人・日時（日本時間）を入れる', h594 && h594['内容'] === '在庫検証ダッシュボード：拠点の切り替えボタンをタイトルのすぐ右に並べる'
    && String(h594['PR番号']) === '594' && h594['人'] === 'mkodama-dotcom' && h594['日時'] === '2026-12-04 10:00' && h594['出どころ'] === 'GitHub'
    && h594['ツールID'] === 't05' && h594['業務ID'] === 'b2' && h594['自動で書いた内容'] === h594['内容'], h594);
  check('取り込み：「+」で始まらない括弧つきの文もそのまま入る', hist.find(h => h['コミット'] === 'aaa559')['内容'] === '在庫検証：群馬の過積載に A3・B8 を追加（+10.7% → +10.4%）');
  const noPr = hist.find(h => h['コミット'] === 'bbb001');
  check('取り込み：PR番号のないコミット・GitHub の利用者でない人も入る', noPr && noPr['PR番号'] === '' && noPr['人'] === 'Local Name' && noPr['内容'] === 'PR番号のないコミット', noPr);
  check('取り込み：古い順に並べて足す', hist.map(h => h['コミット']).join(',') === 'aaa559,bbb001,aaa594', hist.map(h => h['コミット']));
  const conf = env.rowsOf('設定').find(r => r['項目'] === 'GitHub取込済み');
  check('取り込み：「GitHub取込済み」に今回の日時を書く', conf && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(conf['値']), conf);

  // 取り込み済みのコミットを手で直してから、もう一度取り込む → 重ならず、手修正も消えない
  env.post({ action: 'editHistory', idToken: 'kodama', id: h594['ID'], text: '拠点ボタンの位置を変更（手で直した）' });
  env.sheets['設定'].type(6, 2, '2026-11-01 00:00'); // さかのぼって読ませる（シートでは日時として入る）
  const r2 = env.ctx.importGitHubCommits();
  hist = env.rowsOf('履歴');
  check('2回目：同じコミットは足さず、手で直した内容も残る', r2.added === 0 && hist.length === 3 && hist.find(h => h['コミット'] === 'aaa594')['内容'] === '拠点ボタンの位置を変更（手で直した）', hist);
  check('2回目：「GitHub取込済み」の日時から問い合わせる', env.calls.github.slice(-1)[0].since === '2026-10-31T15:00:00.000Z', env.calls.github.slice(-1)[0]);
}
{
  const env = makeEnv({ users: USERS, commits: { 'dashboard/stock-check.html': [commit('c1', 'x (#1)', '2026-12-01T00:00:00Z', 'a')] }, githubFail: ['gas/shift-webapp.gs'] });
  const r = env.ctx.importGitHubCommits();
  check('一部が読めなかったとき：読めた分は足し、「GitHub取込済み」は進めない', r.added === 1 && r.errors.length === 1 && env.rowsOf('設定').find(x => x['項目'] === 'GitHub取込済み')['値'] === '', r);
  const env2 = makeEnv({ users: USERS, props: { GITHUB_TOKEN: 'ghp_test' } });
  env2.ctx.importGitHubCommits();
  check('GITHUB_TOKEN があれば付けて問い合わせる', env2.calls.github.every(c => c.auth === 'Bearer ghp_test'), env2.calls.github);
}

/* ---------- 読むブランチ（デフォルトのブランチが main ではないリポジトリ） ---------- */
{
  // 2026-12-04 の実際の状態：「GitHub取込済み」を空にして取り込み直す。履歴にはデフォルトのブランチから入った 9/16 の1件がある
  const H = ['h04e4cbeeff', '2026-09-16 16:29', 'b2', 't06', 'GitHub', '変更', 'Add shiitake shipment plan HTML file', 'mkodama-dotcom', '', '1d41281f90d1bbd1b7d64ac44d5de68bf5782645', 'Add shiitake shipment plan HTML file', '', '', ''];
  const DEF = 'claude/gallant-hopper-GeggO';
  const commits = {
    'dashboard/shiitake-shipment-plan.html': [
      commit('1d41281f90d1bbd1b7d64ac44d5de68bf5782645', 'Add shiitake shipment plan HTML file', '2026-09-16T07:29:04Z', 'mkodama-dotcom', null, [DEF]),
      commit('1ddc4f6920f9296170a14ba76e0c64d8407e6cbb', 'Add files via upload', '2026-09-16T07:54:14Z', 'mkodama-dotcom'),
      commit('120476ef674649f326dda39599400b361216a510', 'Add files via upload', '2026-09-17T00:29:22Z', 'mkodama-dotcom'),
      commit('ddd593', '過不足確認シート：拠点ボタンをタイトルのすぐ右に並べる・開いたときの基準日を今日に戻す (#593)', '2026-12-04T00:30:00Z', 'mkodama-dotcom'),
    ],
    'dashboard/stock-check.html': [commit('aaa594', '在庫検証ダッシュボード：拠点の切り替えボタンをタイトルのすぐ右に並べる (#594)', '2026-12-04T01:00:00Z', 'mkodama-dotcom')],
  };
  const env = makeEnv({ users: USERS, commits, sheets: { '履歴': [HEADERS['履歴'], H] } });
  const r = env.ctx.importGitHubCommits();
  check('ブランチ：「GitHubブランチ」の行がなければ main を付けて読む（sha=main）', env.calls.github.length > 0 && env.calls.github.every(c => c.sha === 'main' && /\/commits\?sha=main&path=/.test(c.url)), env.calls.github.map(c => c.url));
  const hist = env.rowsOf('履歴');
  check('ブランチ：main の変更（#593・#594・9/16 と 9/17 のアップロード）が入る', r.added === 4 && ['ddd593', 'aaa594', '1ddc4f6920f9296170a14ba76e0c64d8407e6cbb', '120476ef674649f326dda39599400b361216a510'].every(s => hist.some(h => h['コミット'] === s)), hist.map(h => h['コミット']));
  check('ブランチ：取り込み直しても、すでにある 9/16 の1件（1d41281）は二重に入らない', hist.filter(h => h['コミット'] === '1d41281f90d1bbd1b7d64ac44d5de68bf5782645').length === 1 && hist.length === 5, hist.length);
  const again = env.ctx.importGitHubCommits();
  check('ブランチ：続けてもう一度取り込んでも増えない', again.added === 0 && env.rowsOf('履歴').length === 5);

  const conf = rows => [HEADERS['設定']].concat(rows);
  const base = [['見られるドメイン', 'example.com', ''], ['GitHubリポジトリ', 'rikeda-code/shiitake-iot', ''], ['GitHub取込済み', '', '']];
  const envR = makeEnv({ users: USERS, commits, sheets: { '設定': conf(base.concat([['GitHubブランチ', ' release ', '取り込むブランチ']])) } });
  envR.ctx.importGitHubCommits();
  check('ブランチ：「設定」タブの「GitHubブランチ」の値を使う（前後の空白は除く）', envR.calls.github.length > 0 && envR.calls.github.every(c => c.sha === 'release'), envR.calls.github.map(c => c.sha));
  const envE = makeEnv({ users: USERS, commits, sheets: { '設定': conf(base.concat([['GitHubブランチ', '', '']])) } });
  envE.ctx.importGitHubCommits();
  check('ブランチ：「GitHubブランチ」の値が空欄なら main', envE.calls.github.every(c => c.sha === 'main'), envE.calls.github.map(c => c.sha));
  const envS = makeEnv({ users: USERS, commits, sheets: { '設定': conf(base.concat([['GitHubブランチ', 'feature/x', '']])) } });
  envS.ctx.importGitHubCommits();
  check('ブランチ：「/」を含むブランチ名は URL 用に書き換えて送る', envS.calls.github.every(c => c.sha === 'feature/x' && c.url.includes('sha=feature%2Fx&')), envS.calls.github.map(c => c.url));
}

/* ---------- 並べ替え（reorder） ---------- */
{
  // 実際のシートの形：並び順は数値、更新日時は日時、更新した人はメール。ツールの並び順は業務ごとに 1,2,3…
  const tools = [HEADERS['ツール'],
    ['t05', 'b2', 'ダッシュボード', '在庫検証ダッシュボード', 'https://shiitake-iot.web.app/stock-check.html', 'dashboard/stock-check.html', 1, '2026-12-04 10:00', 'user1@example.com'],
    ['t06', 'b2', 'ダッシュボード', '日々の過不足確認シート', 'https://shiitake-iot.web.app/shiitake-shipment-plan.html', 'dashboard/shiitake-shipment-plan.html', 2, '2026-12-04 10:05', 'user1@example.com'],
    ['t07', 'b2', 'スプレッドシート', '販売予実抽出シート', 'https://docs.google.com/spreadsheets/d/x/edit', '', 3, '2026-12-05 09:00', 'user2@example.com'],
    ['t16', 'b4', 'GAS', '拠点シフト表 Webアプリ', '', 'gas/shift-webapp.gs', 1, '2026-12-04 11:00', 'user1@example.com'],
    ['t17', 'b4', 'ダッシュボード', '拠点シフト表', 'https://shiitake-iot.web.app/site-shift.html', 'dashboard/site-shift.html', 2, '2026-12-04 11:05', 'user1@example.com'],
  ];
  const bizs = [HEADERS['業務'], ['b1', '収穫管理', 1, '2026-12-04 09:00', 'user1@example.com'], ['b2', '出荷・在庫', 2, '2026-12-04 09:00', 'user1@example.com'],
    ['b3', '工数・要員計画', 3, '2026-12-04 09:00', 'user1@example.com'], ['b4', 'シフト', 4, '2026-12-04 09:00', 'user1@example.com'], ['b5', '栽培・発芽', 5, '2026-12-04 09:00', 'user1@example.com']];
  const env = makeEnv({ users: USERS, sheets: { '業務': bizs, 'ツール': tools } });
  const K = { idToken: 'kodama' };
  const snap = () => JSON.stringify({ biz: env.rowsOf('業務'), tool: env.rowsOf('ツール'), hist: env.rowsOf('履歴') });
  const stamps = name => env.rowsOf(name).map(r => r['ID'] + '|' + r['更新日時'] + '|' + r['更新した人']).sort().join(',');
  const bizStamps = stamps('業務'), toolStamps = stamps('ツール');

  check('並べ替え：編集できる人は読み込みで canReorder が付く', env.post(Object.assign({ action: 'load' }, K)).me.canReorder === true);
  check('並べ替え：見るだけの人は canReorder が付かない', env.post({ action: 'load', idToken: 'staff' }).me.canReorder === false);

  const before = snap();
  const deny = env.post({ action: 'reorder', idToken: 'staff', kind: 'biz', ids: ['b2', 'b1', 'b3', 'b4', 'b5'] });
  check('並べ替え：見るだけの人は断り、シートは変えない', deny.status === 'error' && /編集できる人ではありません/.test(deny.message) && snap() === before, deny);

  const rb = env.post(Object.assign({ action: 'reorder', kind: 'biz', ids: ['b2', 'b1', 'b3', 'b4', 'b5'] }, K));
  check('並べ替え：業務の並び順が 1,2,3… で書き直される（変わった2行だけ書く）', rb.status === 'ok' && rb.changed === 2
    && env.rowsOf('業務').map(b => b['ID'] + ':' + b['並び順']).join(',') === 'b1:2,b2:1,b3:3,b4:4,b5:5', env.rowsOf('業務'));
  check('並べ替え：並び順は数値で入る', env.sheets['業務'].data.slice(1).every(r => typeof r[2] === 'number'), env.sheets['業務'].data);
  check('並べ替え：読み込みで新しい業務の並びが返る', env.post(Object.assign({ action: 'load' }, K)).businesses.map(b => b.id).join(',') === 'b2,b1,b3,b4,b5');

  const rt = env.post(Object.assign({ action: 'reorder', kind: 'tool', businessId: 'b2', ids: ['t07', 't05', 't06'] }, K));
  const tl = env.rowsOf('ツール');
  check('並べ替え：業務の中のツールの並び順が書き直される', rt.status === 'ok' && rt.changed === 3
    && ['t07:1', 't05:2', 't06:3'].every(s => tl.some(t => t['ID'] + ':' + t['並び順'] === s)), tl);
  check('並べ替え：ほかの業務のツールの並び順は変わらない', tl.find(t => t['ID'] === 't16')['並び順'] === 1 && tl.find(t => t['ID'] === 't17')['並び順'] === 2, tl);
  const loaded = env.post(Object.assign({ action: 'load' }, K)).tools;
  check('並べ替え：読み込みで業務の中の新しい並びが返る', loaded.filter(t => t.businessId === 'b2').map(t => t.id).join(',') === 't07,t05,t06'
    && loaded.filter(t => t.businessId === 'b4').map(t => t.id).join(',') === 't16,t17', loaded.map(t => t.id));
  check('並べ替え：更新日時・更新した人は変わらない（業務・ツールとも）', stamps('業務') === bizStamps && stamps('ツール') === toolStamps, [stamps('業務'), stamps('ツール')]);
  check('並べ替え：履歴は残さない', env.rowsOf('履歴').length === 0, env.rowsOf('履歴'));

  const same = env.post(Object.assign({ action: 'reorder', kind: 'tool', businessId: 'b2', ids: ['t07', 't05', 't06'] }, K));
  check('並べ替え：同じ並びを送っても何も書かない', same.status === 'ok' && same.changed === 0);

  // ID がシートと合わないとき（ほかの人が足した・消した・移した）は保存しない
  const s0 = snap();
  const bad = [
    ['業務が1つ足りない（ほかの人が足した）', { kind: 'biz', ids: ['b1', 'b2', 'b3', 'b4'] }],
    ['知らない業務が入っている（ほかの人が消した）', { kind: 'biz', ids: ['b1', 'b2', 'b3', 'b4', 'b5', 'b9'] }],
    ['同じ ID が2回ある', { kind: 'biz', ids: ['b1', 'b1', 'b3', 'b4', 'b5'] }],
    ['ほかの業務のツールが入っている（ほかの人が移した）', { kind: 'tool', businessId: 'b2', ids: ['t07', 't05', 't16'] }],
    ['ツールが1つ足りない', { kind: 'tool', businessId: 'b2', ids: ['t05', 't06'] }],
    ['業務がない', { kind: 'tool', businessId: 'b9', ids: ['t05'] }],
  ];
  bad.forEach(([name, body]) => {
    const r = env.post(Object.assign({ action: 'reorder' }, body, K));
    check('並べ替え：' + name + 'ときは保存せず「読み直します」と返す', r.status === 'error' && r.message === 'ほかの人が変えたので読み直します' && snap() === s0, r);
  });
  const empty = env.post(Object.assign({ action: 'reorder', kind: 'biz', ids: [] }, K));
  const kind = env.post(Object.assign({ action: 'reorder', kind: 'memo', ids: ['m1'] }, K));
  check('並べ替え：空の並び・知らない種類は断り、シートは変えない', empty.status === 'error' && kind.status === 'error' && snap() === s0, [empty, kind]);

  // 鍵（LockService）を取ってから書く
  const env2 = makeEnv({ users: USERS, sheets: { '業務': bizs, 'ツール': tools } });
  const order = [];
  env2.ctx.LockService.getScriptLock = () => ({ waitLock: () => order.push('lock'), releaseLock: () => order.push('release') });
  const realOpen = env2.ctx.SpreadsheetApp.openById;
  env2.ctx.SpreadsheetApp.openById = id => { const ss = realOpen(id); return { getSheetByName: n => { const sh = ss.getSheetByName(n); return sh && Object.assign({}, sh, { getRange: (r, c) => ({ setValue: v => { order.push('write'); sh.getRange(r, c).setValue(v); } }) }); } }; };
  env2.post(Object.assign({ action: 'reorder', kind: 'biz', ids: ['b2', 'b1', 'b3', 'b4', 'b5'] }, K));
  check('並べ替え：鍵を取ってから書き、書き終えてから鍵を外す', order[0] === 'lock' && order.filter(x => x === 'write').length === 2 && order[order.length - 1] === 'release', order);
}

/* ---------- 見出しの並びが変わっても動く／列が足りないときのエラー ---------- */
{
  const head = HEADERS['ツール'].slice().reverse().concat(['メモ欄']);
  const env = makeEnv({ users: USERS, sheets: { 'ツール': [head, HEADERS['ツール'].map((h, i) => ['t05', 'b2', 'ダッシュボード', '在庫検証ダッシュボード', 'https://x/', 'dashboard/stock-check.html', 1, '', ''][i]).reverse().concat(['手書き'])] } });
  const l = env.post({ action: 'load', idToken: 'kodama' });
  check('列の並びを変え、列を足しても読める', l.status === 'ok' && l.tools[0].name === '在庫検証ダッシュボード' && l.tools[0].source === 'dashboard/stock-check.html', l.tools);
  const s = env.post({ action: 'saveTool', idToken: 'kodama', tool: { businessId: 'b2', type: 'GAS', name: '新しいGAS', url: '', source: 'gas/x.gs' } });
  const row = env.sheets['ツール'].data.slice(-1)[0];
  check('列の並びが違っても、正しい列に書く（足した列は空のまま）', s.status === 'ok' && row[head.indexOf('ツール名')] === '新しいGAS' && row[head.indexOf('ソースの場所')] === 'gas/x.gs' && row[head.indexOf('メモ欄')] === '', row);
  const env2 = makeEnv({ users: USERS, sheets: { '履歴': [HEADERS['履歴'].filter(h => h !== '自動で書いた内容')] } });
  const e = env2.post({ action: 'load', idToken: 'kodama' });
  check('見出しが足りないときは、どの列がないかを言う', e.status === 'error' && /「履歴」タブに「自動で書いた内容」の列がありません/.test(e.message), e);
}

finish();
