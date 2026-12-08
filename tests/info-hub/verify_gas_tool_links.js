// gas/info-hub-webapp.gs の「ツール_業務」タブ（ツールとパネルのつながり）と、移し替えの関数の検証（PR①）。
// シートは実際の「K_情報管理DB」の形（2026-12-08 の本番：業務 9 件・ツール 63 件。ID・業務ID・並び順・名前は本番どおり、URL は形だけ）。
// 確かめること：
//  - 読み込み：「ツール_業務」タブがあればそこからつながりと業務ごとの並び順を読み、ツールタブの業務ID・並び順は読まない／
//    今の形（tools[].businessId・order）も残す（一番前のパネル）／無いときは今までどおり（links はツールタブから作る）
//  - 登録・変更（業務を変えた・複数のパネル）・削除・業務の削除・並べ替え・GitHub 取込が、つながりで動き、ツールタブの2列は書かない
//  - toolLinksDryRun：何も書かず、63 行と気になる点をログに出す
//  - toolLinksMigrate：控えのタブ（ツール・履歴）→「ツール_業務」タブ → 63 行を1対1で写す／もうあれば何もしない／止める理由があれば何も書かない
//  - 移し替えたあとの読み込みが、移し替える前と同じ（パネルごとのツールと並び）
// 実行：node tests/info-hub/verify_gas_tool_links.js
const { makeEnv, commit, check, finish, HEADERS, LINK_TAB, LINK_HEAD } = require('./gas_harness');

const USERS = { kodama: 'M.Kodama@10-ff.com', staff: 'staff@10-ff.com' };
const K = { idToken: 'kodama' };

// 本番の業務（パネルの並び順どおり）
const BIZ = [['b2d1f0deded', '朝１'], ['b03f4a75b12', '朝２'], ['b1', '栽培管理'], ['b2', '出荷・在庫'], ['b3', '工数・要員計画'], ['b4', 'シフト'], ['b5', '栽培・発芽'], ['b71b6a05b3f', 'DB_共有'], ['bf25207f340', '開発管理']];
const D_ = 'ダッシュボード', SS = 'スプレッドシート', F = 'フォルダ', G = 'GAS';
// 本番のツールタブ：[ID, 業務ID, 種類, ツール名, URL あり?, 並び順]（シートの行の順）
const TOOLS = [
  ['t01', 'b1', D_, '収穫状況ダッシュボード Plus', 1, 1], ['t02', 'b1', D_, '収穫量・菌床数ダッシュボード', 1, 2], ['t03', 'b1', G, '菌床数データ配信', 0, 11], ['t04', 'b1', G, '収穫予実 実績の取込', 0, 12],
  ['t05', 'b2', D_, '在庫検証ダッシュボード', 1, 2], ['t06', 'b2', D_, '日々の過不足確認シート', 1, 1], ['t07', 'b2', D_, '出荷・在庫・収穫予測（いなべ）', 1, 3],
  ['t08', 'b3', D_, '直近工数計画ダッシュボード', 1, 2], ['t09', 'b3', D_, '勤務時間ダッシュボード', 1, 1], ['t10', 'b3', G, '収穫見込（手入力）Webアプリ', 0, 8], ['t11', 'b3', G, '要員計画 日次コンテナ数', 0, 9], ['t12', 'b3', G, '要員計画 コンテナ数', 0, 10], ['t13', 'b3', G, '要員計画 Webアプリ', 0, 11],
  ['t14', 'b4', D_, '拠点シフト表', 1, 1], ['t15', 'b4', D_, '配送シフト管理', 1, 2], ['t16', 'b4', G, '拠点シフト表 Webアプリ', 0, 3],
  ['t17', 'b5', D_, '椎茸栽培標準化プロジェクト', 1, 1], ['t18', 'b5', G, '発芽進捗 号機の取込', 0, 2], ['t19', 'b5', G, '温度集計表', 0, 3], ['t20', 'b5', G, '工程カウント', 0, 4],
  ['t4247fb4513', 'b1', F, '収穫管理表', 1, 9], ['ta955f1494c', 'b1', F, '担当号機収穫管理', 1, 10],
  ['t012629c071', 'b2d1f0deded', D_, '拠点シフト', 1, 2], ['t2185cfd6ac', 'b2d1f0deded', D_, '在庫検証ダッシュボード', 1, 3], ['tebb4a07274', 'b2d1f0deded', D_, '直近工数計画', 1, 4], ['tca32d6127a', 'b2d1f0deded', D_, '日々の過不足確認シート', 1, 5],
  ['t83686f181a', 'b2d1f0deded', D_, '🍄 収穫状況ダッシュボード', 1, 6], ['t2ad4df3c1f', 'b2d1f0deded', SS, '2026年ファーム売上高・収穫量', 1, 7],
  ['t19b1699ca9', 'b3', SS, 'ファーム勤務時間', 1, 3], ['t0081318aa4', 'b3', SS, '標準労働時間', 1, 4], ['tb7e0bd180d', 'b3', SS, '勤怠実績_検証ツール', 1, 5], ['t345c2467d9', 'b3', SS, '勤怠実績_時間確認用', 1, 6],
  ['t5f2cb4db01', 'b71b6a05b3f', SS, 'DB共有', 1, 1], ['t3ac436761e', 'b71b6a05b3f', SS, 'DB共有_拠点シフト_データ', 1, 2], ['t46787e2aee', 'b71b6a05b3f', SS, 'DB共有_勤怠実績_データ', 1, 3], ['t20c33dd414', 'b71b6a05b3f', SS, '収穫見込_手入力', 1, 4],
  ['t93a79ea661', 'b4', SS, '栽培 出荷 シフト表25.9~', 1, 4], ['t3097841014', 'b4', SS, '勤務表', 1, 5], ['t3dd17b5595', 'b4', SS, '南丹勤務表', 1, 6], ['t9d2db3a7d3', 'b3', F, '02_勤怠_管理事務', 1, 7],
  ['tb5c8f6a10a', 'b2', D_, '出荷・販売予実管理', 1, 4], ['t0a8a40e820', 'b2d1f0deded', D_, '出荷・販売予実管理', 1, 1], ['t62d505c25f', 'b2', SS, '販売予実抽出シート', 1, 5], ['teed9f4657c', 'b71b6a05b3f', SS, '販売予実抽出シート', 1, 5],
  ['t38b033fb8e', 'b2', SS, '販売抽出シート(商品別)', 1, 6], ['t8c34c6b921', 'b2', F, '10_生産関連', 1, 7], ['tacded8d82d', 'b03f4a75b12', SS, '菌床発注量決定プロセス', 1, 1],
  ['tcc228c09fe', 'b1', F, '20_総合工程表', 1, 3], ['t569bc86f31', 'b1', SS, 'いなべ栽培計画(工程表)', 1, 4], ['tf94ed2d093', 'b1', SS, '群馬　総合工程表', 1, 5], ['t14df04cdc6', 'b1', SS, '南丹工程表', 1, 6], ['t7de3926711', 'b1', SS, '2026.5いなべ収穫計画', 1, 7],
  ['t905d5b0f1c', 'b03f4a75b12', SS, '菌床_発芽進捗_拠点別・号機別', 1, 3], ['t9f507b96fd', 'b03f4a75b12', SS, '菌床発注量決定プロセス の入力サンプル', 1, 2], ['t0e2ec78eb5', 'b5', SS, '菌床_発芽進捗_拠点別・号機別', 1, 5],
  ['t27d8ff8692', 'b5', SS, 'ファーム温度集計表', 1, 6], ['tf652676eca', 'b03f4a75b12', SS, 'ファーム温度集計表', 1, 7], ['t9900998ae2', 'bf25207f340', G, 'Google Apps Script', 1, 1], ['t2c94e13671', 'bf25207f340', G, 'K_情報管理', 1, 2],
  ['tbf8591f7a5', 'b1', SS, '2026.5群馬収穫計画', 1, 8], ['t01fbc482b7', 'b03f4a75b12', SS, '26/いなべ担当号機収穫管理', 1, 4], ['t2fd9ef43c8', 'b03f4a75b12', SS, '26/群馬担当号機収穫管理', 1, 5], ['tb847607df4', 'b03f4a75b12', SS, '26/南丹担当号機収穫管理', 1, 6],
];
const SOURCE = { t05: 'dashboard/stock-check.html', t06: 'dashboard/shiitake-shipment-plan.html', t14: 'dashboard/site-shift.html', t16: 'gas/shift-webapp.gs' };
const URL = id => 'https://docs.google.com/spreadsheets/d/' + id + '/edit';
// 本番の形のタブ（並び順は数値、更新日時は日時、更新した人はメール）
function realSheets() {
  return {
    '業務': [HEADERS['業務']].concat(BIZ.map(([id, name], i) => [id, name, i + 1, '2026-12-05 10:00', 'm.kodama@10-ff.com'])),
    'ツール': [HEADERS['ツール']].concat(TOOLS.map(([id, b, type, name, hasUrl, order]) => [id, b, type, name, hasUrl ? URL(id) : '', SOURCE[id] || '', order, '2026-12-05 10:00', 'm.kodama@10-ff.com'])),
  };
}
// 読み込みの「パネルごとのツールの並び」（画面が出す形）
const panels = l => l.businesses.map(b => b.name + ':' + l.links.filter(x => x.businessId === b.id).map(x => x.toolId).join(',')).join(' / ');
const toolTabCols = env => env.rawRowsOf('ツール').map(r => r['ID'] + '|' + r['業務ID'] + '|' + r['並び順']).join(',');

/* ---------- 読み込み：あるとき・無いとき ---------- */
{
  const before = makeEnv({ users: USERS, sheets: realSheets(), linkTab: false });
  const l0 = before.post(Object.assign({ action: 'load' }, K));
  check('無いとき：linkTab は false、links はツールタブの業務ID・並び順から作る（63 件）', l0.status === 'ok' && l0.linkTab === false && l0.links.length === 63, [l0.linkTab, l0.links && l0.links.length]);
  check('無いとき：tools[].businessId・order は今までどおり（ツールタブの値）', l0.tools.find(t => t.id === 't05').businessId === 'b2' && l0.tools.find(t => t.id === 't05').order === 2
    && l0.tools.find(t => t.id === 't05').businessIds.join(',') === 'b2');
  check('無いとき：links はパネルの並び → 業務の中の並び順', l0.links.filter(x => x.businessId === 'b2').map(x => x.toolId).join(',') === 't06,t05,t07,tb5c8f6a10a,t62d505c25f,t38b033fb8e,t8c34c6b921'
    && l0.links[0].businessId === 'b2d1f0deded' && l0.links[0].toolId === 't0a8a40e820', l0.links.slice(0, 3));

  const after = makeEnv({ users: USERS, sheets: realSheets(), linkTab: true });
  const l1 = after.post(Object.assign({ action: 'load' }, K));
  check('あるとき：linkTab は true', l1.linkTab === true);
  check('あるとき：移し替えた直後の読み込みは、移し替える前と同じ（パネルごとのツールと並び・tools の形）', panels(l1) === panels(l0)
    && JSON.stringify(l1.tools) === JSON.stringify(l0.tools), [panels(l0), panels(l1)]);
}
{
  // 「ツール_業務」タブの方を読み、ツールタブの業務ID・並び順は読まない（わざとずらしたシート）
  const s = realSheets();
  s[LINK_TAB] = [LINK_HEAD, ['t05', 'b2', 1], ['t06', 'b2', 2], ['t05', 'b2d1f0deded', 9], ['t14', 'b4', 1], ['t16', 'b4', 2], ['t99', 'b2', 3], ['t07', 'b9', 1], ['', '', '']];
  const env = makeEnv({ users: USERS, sheets: s, linkTab: true });
  const l = env.post({ action: 'load', idToken: 'staff' });
  const t = id => l.tools.find(x => x.id === id);
  check('あるとき：つながりはツール_業務タブから（ツールタブで b2 の2番の t05 が1番、t06 が2番）', l.links.filter(x => x.businessId === 'b2').map(x => x.toolId).join(',') === 't05,t06', l.links);
  check('あるとき：1つのツールが2つのパネルに出る（businessIds はパネルの並び順）', t('t05').businessIds.join(',') === 'b2d1f0deded,b2', t('t05'));
  check('あるとき：今の形の businessId・order は一番前のパネルのもの', t('t05').businessId === 'b2d1f0deded' && t('t05').order === 9 && t('t06').businessId === 'b2' && t('t06').order === 2, [t('t05'), t('t06')]);
  check('あるとき：つながりの無いツールは businessId が空・businessIds も空（どのパネルにも出ていない）', t('t01').businessId === '' && t('t01').businessIds.length === 0 && t('t07').businessIds.length === 0, [t('t01'), t('t07')]);
  check('あるとき：無いツール（t99）・無い業務（b9）・空の行のつながりは返さない', !l.links.some(x => x.toolId === 't99' || x.businessId === 'b9' || !x.toolId) && l.links.length === 5, l.links);
}

/* ---------- 登録・変更・削除（あるとき） ---------- */
{
  const s = realSheets();
  s[LINK_TAB] = [LINK_HEAD, ['t05', 'b2', 1], ['t06', 'b2', 2], ['t05', 'b4', 4], ['t14', 'b4', 1], ['t16', 'b4', 2]];
  s['ツール'] = s['ツール'].filter((r, i) => i === 0 || ['t05', 't06', 't14', 't16', 't07'].includes(r[0]));
  const env = makeEnv({ users: USERS, sheets: s, linkTab: true });
  const tool = id => env.rawRowsOf('ツール').find(r => r['ID'] === id);
  const links = () => env.rawRowsOf(LINK_TAB).map(r => r['ツールID'] + ':' + r['業務ID'] + ':' + r['並び順']).join(',');
  const lastHist = n => env.rawRowsOf('履歴').slice(-(n || 1));
  const cols0 = toolTabCols(env);

  // 登録
  const r = env.post(Object.assign({ action: 'saveTool', tool: { businessId: 'b4', type: 'PDF', name: 'シフトの決め方', url: 'https://drive.google.com/file/d/x/view', source: '' } }, K));
  const nt = tool(r.id);
  check('登録：ツールタブの業務ID・並び順は空', r.status === 'ok' && nt && nt['業務ID'] === '' && nt['並び順'] === '' && nt['ツール名'] === 'シフトの決め方', nt);
  check('登録：ツール_業務タブにつながりを1行（その業務の最後＝並び順 5）', links().endsWith(',' + r.id + ':b4:5'), links());
  check('登録：履歴は1行（業務はその業務）', lastHist()[0]['業務ID'] === 'b4' && lastHist()[0]['内容'] === '「シフトの決め方」（PDF）を登録', lastHist()[0]);

  // 変更（業務はそのまま）：ツールタブの業務ID・並び順は書かない
  const c1 = env.post(Object.assign({ action: 'saveTool', fromBusinessId: 'b2', tool: { id: 't05', businessId: 'b2', type: D_, name: '在庫検証ダッシュボード', url: URL('t05') + '?v=2', source: 'dashboard/stock-check.html' } }, K));
  check('変更：変えた項目だけ履歴に書き、つながりは変えない', c1.changed === true && lastHist()[0]['内容'] === '「在庫検証ダッシュボード」を変更（開く先URL）' && links().startsWith('t05:b2:1,t06:b2:2,t05:b4:4'), [lastHist()[0], links()]);
  // 2つのパネルに出ているツールを、b4 から開いて業務を b3 に変える → b4 のつながりだけ b3 に付け替える（b3 の最後）
  const c2 = env.post(Object.assign({ action: 'saveTool', fromBusinessId: 'b4', tool: { id: 't05', businessId: 'b3', type: D_, name: '在庫検証ダッシュボード', url: URL('t05') + '?v=2', source: 'dashboard/stock-check.html' } }, K));
  check('業務を変える：窓を開いたパネル（b4）のつながりを付け替え、ほかのパネル（b2）は残す', c2.changed === true && links().startsWith('t05:b2:1,t06:b2:2,t05:b3:1,'), links());
  check('業務を変える：履歴は1行（移した先の業務）', lastHist()[0]['業務ID'] === 'b3' && lastHist()[0]['内容'] === '「在庫検証ダッシュボード」を変更（業務）。業務を「シフト」から「工数・要員計画」に移動', lastHist()[0]);
  // もう出ているパネルを選んだとき → つながりは変えない
  const before = links();
  const c3 = env.post(Object.assign({ action: 'saveTool', fromBusinessId: 'b3', tool: { id: 't05', businessId: 'b2', type: D_, name: '在庫検証ダッシュボード', url: URL('t05') + '?v=2', source: 'dashboard/stock-check.html' } }, K));
  check('業務を変える：選んだ業務にもう出ていれば、つながりは変えず、変更なし', c3.changed === false && links() === before, [c3, links()]);
  // fromBusinessId が無い（古い画面）→ 一番前のパネルのつながりを付け替える。b3 の最後（t05 の次＝2）
  env.post(Object.assign({ action: 'saveTool', tool: { id: 't06', businessId: 'b3', type: D_, name: '日々の過不足確認シート', url: URL('t06'), source: 'dashboard/shiitake-shipment-plan.html' } }, K));
  check('業務を変える：窓を開いたパネルが分からないときは、一番前のパネルのつながりを付け替える', links().includes('t06:b3:2') && !links().includes('t06:b2'), links());
  // どのパネルにも出ていないツール（t07）に業務を選んで保存 → つながりを足す
  env.post(Object.assign({ action: 'saveTool', tool: { id: 't07', businessId: 'b2', type: D_, name: '出荷・在庫・収穫予測（いなべ）', url: URL('t07'), source: '' } }, K));
  check('どのパネルにも出ていないツールに業務を選ぶと、つながりを足し、履歴に「業務「〜」に出す」', links().endsWith(',t07:b2:2') && lastHist()[0]['内容'] === '「出荷・在庫・収穫予測（いなべ）」を変更（業務）。業務「出荷・在庫」に出す', [links(), lastHist()[0]]);
  check('ツールタブの業務ID・並び順は、変更・業務の付け替えで書かない', toolTabCols(env).split(',').filter(x => !x.startsWith(r.id)).join(',') === cols0, [cols0, toolTabCols(env)]);

  // 削除：出ている全部のパネルから消え、履歴はパネルごとに1行
  const del = env.post(Object.assign({ action: 'deleteTool', id: 't05', reason: '古くなった' }, K));
  const h = lastHist(2);
  check('削除：全部のパネル（b2・b3）のつながりが消える', del.status === 'ok' && !links().includes('t05:') && !tool('t05'), links());
  check('削除：履歴は出ていたパネルごとに1行（パネルの並び順）', h.map(x => x['業務ID']).join(',') === 'b2,b3' && h.every(x => x['ツールID'] === 't05' && x['内容'].startsWith('「在庫検証ダッシュボード」（ダッシュボード・') && x['内容'].endsWith('を削除：古くなった')), h);
  // どこにも出ていないツールの削除 → 業務なしで1行
  env.sheets[LINK_TAB].data.splice(env.sheets[LINK_TAB].data.findIndex(r => r[0] === 't07'), 1);
  env.post(Object.assign({ action: 'deleteTool', id: 't07' }, K));
  check('削除：どのパネルにも出ていないツールは、業務なしで履歴に1行', lastHist()[0]['業務ID'] === '' && lastHist()[0]['ツールID'] === 't07', lastHist()[0]);
  check('見るだけの人は、つながりのある形でも書けない', env.post({ action: 'saveTool', idToken: 'staff', tool: { businessId: 'b4', type: 'PDF', name: 'x' } }).status === 'error');
}

/* ---------- 業務の削除（あるとき：決めたこと5） ---------- */
{
  const s = realSheets();
  s[LINK_TAB] = [LINK_HEAD, ['t14', 'b4', 1], ['t15', 'b4', 2], ['t16', 'b4', 3], ['t14', 'b2d1f0deded', 8], ['t05', 'b2', 1]];
  const env = makeEnv({ users: USERS, sheets: s, linkTab: true });
  const toolsBefore = env.rawRowsOf('ツール').length;
  const r = env.post(Object.assign({ action: 'deleteBusiness', id: 'b4' }, K));
  const h = env.rawRowsOf('履歴').slice(-1)[0];
  check('業務の削除：ツールが残っていても消せる。ツールは消えない', r.status === 'ok' && env.rawRowsOf('ツール').length === toolsBefore && !env.rawRowsOf('業務').some(b => b['ID'] === 'b4'), r);
  check('業務の削除：その業務のつながりだけ外れる（ほかのパネルの t14 は残る）', env.rawRowsOf(LINK_TAB).map(l => l['ツールID'] + ':' + l['業務ID']).join(',') === 't14:b2d1f0deded,t05:b2', env.rawRowsOf(LINK_TAB));
  check('業務の削除：その業務にしか出ていなかったツールを返し、履歴に書く', r.orphaned.join(',') === 't15,t16' && h['内容'] === '業務「シフト」を削除（ツール 3 件のつながりを外しました。どのパネルにも出ていないツールになったもの：「配送シフト管理」「拠点シフト表 Webアプリ」）', h);
  const l = env.post(Object.assign({ action: 'load' }, K));
  check('業務の削除：読み込みで、そのツールはどのパネルにも出ていない', l.tools.find(t => t.id === 't15').businessIds.length === 0 && l.tools.find(t => t.id === 't14').businessIds.join(',') === 'b2d1f0deded', l.tools.filter(t => ['t14', 't15'].includes(t.id)));
  const e = env.post(Object.assign({ action: 'deleteBusiness', id: 'b5' }, K));
  check('業務の削除：つながりの無い業務は、今までどおりの履歴', e.status === 'ok' && env.rawRowsOf('履歴').slice(-1)[0]['内容'] === '業務「栽培・発芽」を削除');
}

/* ---------- 並べ替え（あるとき） ---------- */
{
  const s = realSheets();
  s[LINK_TAB] = [LINK_HEAD, ['t05', 'b2', 1], ['t06', 'b2', 2], ['t07', 'b2', 3], ['t05', 'b4', 2], ['t14', 'b4', 1]];
  const env = makeEnv({ users: USERS, sheets: s, linkTab: true });
  const cols0 = toolTabCols(env), stamps0 = JSON.stringify(env.rawRowsOf('ツール').map(r => r['更新日時'] + r['更新した人']));
  const r = env.post(Object.assign({ action: 'reorder', kind: 'tool', businessId: 'b2', ids: ['t07', 't05', 't06'] }, K));
  const links = () => env.rawRowsOf(LINK_TAB).map(l => l['ツールID'] + ':' + l['業務ID'] + ':' + l['並び順']).join(',');
  check('並べ替え：ツール_業務タブのその業務の並び順を書き直す', r.status === 'ok' && r.changed === 3 && links() === 't05:b2:2,t06:b2:3,t07:b2:1,t05:b4:2,t14:b4:1', links());
  check('並べ替え：ツールタブ（業務ID・並び順・更新日時）は変えず、履歴も書かない', toolTabCols(env) === cols0 && JSON.stringify(env.rawRowsOf('ツール').map(r => r['更新日時'] + r['更新した人'])) === stamps0 && env.rawRowsOf('履歴').length === 0);
  const r2 = env.post(Object.assign({ action: 'reorder', kind: 'tool', businessId: 'b4', ids: ['t05', 't14'] }, K));
  check('並べ替え：2つのパネルに出ているツールも、パネルごとに並べられる', r2.status === 'ok' && links().endsWith('t05:b4:1,t14:b4:2'), links());
  const s0 = links();
  const bad = env.post(Object.assign({ action: 'reorder', kind: 'tool', businessId: 'b4', ids: ['t05', 't15'] }, K));
  const bad2 = env.post(Object.assign({ action: 'reorder', kind: 'tool', businessId: 'b2', ids: ['t07', 't05'] }, K));
  check('並べ替え：つながりと合わないときは保存せず「読み直します」', bad.message === 'ほかの人が変えたので読み直します' && bad2.message === 'ほかの人が変えたので読み直します' && links() === s0, [bad, bad2]);
  const l = env.post(Object.assign({ action: 'load' }, K));
  check('並べ替え：読み込みで新しい並びが返る', l.links.filter(x => x.businessId === 'b2').map(x => x.toolId).join(',') === 't07,t05,t06' && l.links.filter(x => x.businessId === 'b4').map(x => x.toolId).join(',') === 't05,t14');
}

/* ---------- GitHub 取込（あるとき） ---------- */
{
  const s = realSheets();
  // t05 は 朝１ と 出荷・在庫 に出ている。t16 はどこにも出ていない
  s[LINK_TAB] = [LINK_HEAD, ['t05', 'b2', 1], ['t05', 'b2d1f0deded', 3], ['t06', 'b2', 2], ['t14', 'b4', 1]];
  const commits = {
    'dashboard/stock-check.html': [commit('aaa594', '在庫検証ダッシュボード：拠点の切り替えボタン (#594)', '2026-12-04T01:00:00Z', 'mkodama-dotcom')],
    'gas/shift-webapp.gs': [commit('bbb001', 'シフト表の GAS を直す (#600)', '2026-12-04T02:00:00Z', 'rikeda-code')],
  };
  const env = makeEnv({ users: USERS, sheets: s, linkTab: true, commits });
  const r = env.ctx.importGitHubCommits();
  const h = env.rawRowsOf('履歴');
  const a = h.find(x => x['コミット'] === 'aaa594'), b = h.find(x => x['コミット'] === 'bbb001');
  check('GitHub 取込：1つのコミットはツールごとに1行だけ（2つのパネルに出ていても）', r.added === 2 && h.filter(x => x['コミット'] === 'aaa594').length === 1, h);
  check('GitHub 取込：業務ID は一番前のパネル（朝１）', a['業務ID'] === 'b2d1f0deded' && a['ツールID'] === 't05', a);
  check('GitHub 取込：どのパネルにも出ていないツールは業務なし', b['業務ID'] === '' && b['ツールID'] === 't16', b);
}

/* ---------- 移し替え：DryRun・Migrate ---------- */
{
  const logs = [];
  const env = makeEnv({ users: USERS, sheets: realSheets(), linkTab: false });
  env.ctx.console.log = s => logs.push(String(s));
  const snapshot = () => JSON.stringify(Object.keys(env.sheets).sort().map(k => [k, env.sheets[k].data]));
  const s0 = snapshot();
  const loadBefore = env.post(Object.assign({ action: 'load' }, K));

  const d = env.ctx.toolLinksDryRun();
  check('DryRun：何も書かない（タブも作らない）', snapshot() === s0 && env.calls.inserted.length === 0 && env.calls.copied.length === 0);
  check('DryRun：書く予定は 63 行（1つのツールに1行）、止める理由なし', d.status === 'ok' && d.rows.length === 63 && d.stops.length === 0, d);
  check('DryRun：ログに「書く予定の行：63 行」と各行（ツールID・業務名・並び順・名前）を出す',
    logs.includes('書く予定の行：63 行（ツールタブのツール 63 件）') && logs.includes('1. t0a8a40e820 ／ 朝１（b2d1f0deded）／ 並び順 1 ／ 出荷・販売予実管理') && logs.filter(x => /^\d+\. t/.test(x)).length === 63, logs.slice(0, 4));
  check('DryRun：本番の形では気になる点なし', d.issues.length === 0 && logs.includes('気になる点：なし'), d.issues);

  logs.length = 0;
  const m = env.ctx.toolLinksMigrate();
  const backups = env.calls.copied.map(c => c[1]);
  check('Migrate：先に控えのタブ（ツール・履歴）を作る', m.status === 'ok' && env.calls.copied.length === 2 && env.calls.copied[0][0] === 'ツール' && env.calls.copied[1][0] === '履歴'
    && backups.every(n => /^控え_(ツール|履歴)_\d{8}_\d{4}$/.test(n)), env.calls.copied);
  check('Migrate：控えは元のタブと同じ中身', JSON.stringify(env.sheets[backups[0]].data) === JSON.stringify(env.sheets['ツール'].data) && JSON.stringify(env.sheets[backups[1]].data) === JSON.stringify(env.sheets['履歴'].data));
  check('Migrate：控えのあとに「ツール_業務」タブを作る', env.calls.inserted.join(',') === LINK_TAB);
  const lt = env.rawRowsOf(LINK_TAB);
  check('Migrate：見出しは ツールID・業務ID・並び順', env.sheets[LINK_TAB].data[0].join(',') === LINK_HEAD.join(','));
  check('Migrate：63 行を1対1で写す（ツールタブの業務ID・並び順と同じ。並び順は数値）', lt.length === 63 && m.written === 63
    && TOOLS.every(([id, b, , , , o]) => lt.filter(l => l['ツールID'] === id).length === 1 && lt.some(l => l['ツールID'] === id && l['業務ID'] === b && l['並び順'] === o)), lt.slice(0, 3));
  check('Migrate：ツールタブ・履歴タブ・業務タブは変えない', ['ツール', '履歴', '業務'].every(k => JSON.stringify(env.sheets[k].data) === JSON.stringify(JSON.parse(s0).find(x => x[0] === k)[1])));
  check('Migrate：ログに控えのタブと「63 行（予定どおり）」を出す', logs.some(x => x.startsWith('【移し替えました】控えのタブ：控え_ツール_')) && logs.includes('「ツール_業務」タブの行：63 行（予定どおり）'), logs.filter(x => !/^\d+\./.test(x)));
  const loadAfter = env.post(Object.assign({ action: 'load' }, K));
  check('Migrate：移し替えたあとの読み込みは、前と同じ（パネルごとのツールと並び・tools）。linkTab だけ true になる', loadAfter.linkTab === true && panels(loadAfter) === panels(loadBefore)
    && JSON.stringify(loadAfter.tools) === JSON.stringify(loadBefore.tools), [panels(loadBefore), panels(loadAfter)]);

  // もう一度動かしても何もしない
  const s1 = snapshot();
  logs.length = 0;
  const again = env.ctx.toolLinksMigrate();
  const dry = env.ctx.toolLinksDryRun();
  check('Migrate：「ツール_業務」タブがもうあるときは何もしない（控えも作らない）', again.status === 'exists' && dry.status === 'exists' && snapshot() === s1 && env.calls.copied.length === 2
    && logs[0] === '「ツール_業務」タブはもうあります。何もしません', [again, logs]);
}
{
  // 止める理由・気になる点があるとき
  const s = realSheets();
  s['ツール'].push(['t05', 'b2', D_, '在庫検証ダッシュボード（重複）', '', '', 8, '', '']); // 同じ ID が2行
  const logs = [];
  const env = makeEnv({ users: USERS, sheets: s, linkTab: false });
  env.ctx.console.log = x => logs.push(String(x));
  const before = JSON.stringify(env.sheets);
  const d = env.ctx.toolLinksDryRun();
  const m = env.ctx.toolLinksMigrate();
  check('同じ ID が2行：DryRun は止める理由として出し、Migrate は何も書かない（控えも作らない）', d.status === 'stopped' && m.status === 'stopped' && /ID「t05」が2行あります（6 行目と 65 行目）/.test(m.stops[0])
    && JSON.stringify(env.sheets) === before && env.calls.copied.length === 0 && env.calls.inserted.length === 0, [d.stops, m]);
  check('同じ ID が2行：ログに直し方を出す', logs.some(x => x.startsWith('移し替えを止める理由：1 件')));

  const s2 = realSheets();
  s2['ツール'].push(['tq1', '', SS, '業務の無いツール', '', '', '', '', ''], ['tq2', 'b9', SS, '消えた業務のツール', '', '', 3, '', ''], ['tq3', 'b4', SS, '並び順なし', '', '', '', '', ''], ['tq4', 'b4', SS, '並び順が重なる', '', '', 6, '', '']);
  const env2 = makeEnv({ users: USERS, sheets: s2, linkTab: false });
  env2.ctx.console.log = () => {};
  const d2 = env2.ctx.toolLinksDryRun();
  check('気になる点：業務ID が空・業務が無いツールは写さない（今の画面にも出ていない）', d2.status === 'ok' && d2.rows.length === 65 && !d2.rows.some(r => r[0] === 'tq1' || r[0] === 'tq2')
    && d2.issues.some(x => x.startsWith('「業務の無いツール」（tq1）：業務ID が空')) && d2.issues.some(x => x.startsWith('「消えた業務のツール」（tq2）：業務「b9」が業務タブに無い')), d2.issues);
  check('気になる点：並び順が数でない・重なるときは、そのまま写して知らせる', d2.rows.some(r => r[0] === 'tq3' && r[2] === '') && d2.issues.some(x => x.includes('「並び順なし」（tq3）：並び順「」が数ではありません'))
    && d2.issues.some(x => x.startsWith('業務「シフト」で並び順 6 が重なっています：「南丹勤務表」「並び順が重なる」')), d2.issues);
  const m2 = env2.ctx.toolLinksMigrate();
  check('気になる点だけなら移し替える（65 行）', m2.status === 'ok' && env2.rawRowsOf(LINK_TAB).length === 65 && m2.issues.length === 4, m2);
}
/* ---------- 出すパネルを複数受け取る保存（PR②：窓のレ点） ---------- */
{
  // 移し替えたあとの本番の形（63 行を1対1）。t06（日々の過不足確認シート）は 出荷・在庫 の1番
  const env = makeEnv({ users: USERS, sheets: realSheets(), linkTab: true });
  const links = id => env.rawRowsOf(LINK_TAB).filter(l => l['ツールID'] === id).map(l => l['業務ID'] + ':' + l['並び順']).join(',');
  const hist = () => env.rawRowsOf('履歴');
  const t06 = (over, ids) => Object.assign({ action: 'saveTool', tool: Object.assign({ id: 't06', type: D_, name: '日々の過不足確認シート', url: URL('t06'), source: 'dashboard/shiitake-shipment-plan.html', businessIds: ids }, over || {}) }, K);
  const cols0 = toolTabCols(env);
  check('読み込み：複数のパネルを受け取れる印（multiPanel）が付く', env.post(Object.assign({ action: 'load' }, K)).multiPanel === true);

  // 足すだけ：DB_共有（並び順 1〜5 → 最後の 6）
  const r1 = env.post(t06({ businessId: 'b2' }, ['b2', 'b71b6a05b3f']));
  const h1 = hist();
  check('足す：レ点を付けたパネルにつながりを足し、そのパネルの最後に入る', r1.status === 'ok' && r1.changed === true && links('t06') === 'b2:1,b71b6a05b3f:6', links('t06'));
  check('足す：履歴はそのパネル（DB_共有）に1行だけ（中身は変えていないので「変更」の行は無い）', h1.length === 1 && h1[0]['業務ID'] === 'b71b6a05b3f' && h1[0]['ツールID'] === 't06'
    && h1[0]['操作'] === 'パネルに追加' && h1[0]['内容'] === '「日々の過不足確認シート」を DB_共有 に追加' && h1[0]['自動で書いた内容'] === h1[0]['内容'], h1);
  // 外すだけ：出荷・在庫 から外す（ツールは残る）
  const r2 = env.post(t06({ businessId: 'b71b6a05b3f' }, ['b71b6a05b3f']));
  const h2 = hist().slice(1);
  check('外す：レ点を外したパネルのつながりを消す。ツールは残る', r2.changed === true && links('t06') === 'b71b6a05b3f:6' && env.rawRowsOf('ツール').some(t => t['ID'] === 't06'), links('t06'));
  check('外す：履歴はそのパネル（出荷・在庫）に1行', h2.length === 1 && h2[0]['業務ID'] === 'b2' && h2[0]['操作'] === 'パネルから外す' && h2[0]['内容'] === '「日々の過不足確認シート」を 出荷・在庫 から外す', h2);
  // 両方＋中身の変更：朝１ に足し、DB_共有 から外し、名前を変える（理由つき）
  const r3 = env.post(Object.assign(t06({ name: '日々の過不足確認シート（新）', businessId: 'b2d1f0deded' }, ['b2d1f0deded', 'b2']), { reason: '朝会でも見る' }));
  const h3 = hist().slice(2);
  check('両方：足したパネル（朝１・出荷・在庫）はそれぞれ最後、外したパネル（DB_共有）は消える', r3.changed === true && links('t06') === 'b2d1f0deded:8,b2:8', links('t06'));
  check('両方：履歴は、中身の変更1行（今のパネル）＋足したパネルごとに1行＋外したパネルに1行', h3.map(h => h['業務ID'] + '|' + h['操作'] + '|' + h['内容']).join(' / ') === [
    'b2d1f0deded|変更|「日々の過不足確認シート（新）」を変更（ツール名）：朝会でも見る',
    'b2d1f0deded|パネルに追加|「日々の過不足確認シート（新）」を 朝１ に追加：朝会でも見る',
    'b2|パネルに追加|「日々の過不足確認シート（新）」を 出荷・在庫 に追加：朝会でも見る',
    'b71b6a05b3f|パネルから外す|「日々の過不足確認シート（新）」を DB_共有 から外す：朝会でも見る'].join(' / '), h3.map(h => h['業務ID'] + '|' + h['操作'] + '|' + h['内容']));
  check('ツールタブの業務ID・並び順は書かない（名前・更新日時だけ変わる）', toolTabCols(env) === cols0 && env.rawRowsOf('ツール').find(t => t['ID'] === 't06')['ツール名'] === '日々の過不足確認シート（新）');
  // 何も変えない
  const n0 = hist().length;
  const r4 = env.post(t06({ name: '日々の過不足確認シート（新）' }, ['b2', 'b2d1f0deded', 'b2']));
  check('何も変えない（並びが違う・重なっていても同じパネル）：変更なし・履歴なし', r4.status === 'ok' && r4.changed === false && hist().length === n0 && links('t06') === 'b2d1f0deded:8,b2:8', [r4, links('t06')]);
  // 窓を開いたパネルは使わない（レ点のとおり）
  env.post(Object.assign(t06({ name: '日々の過不足確認シート（新）' }, ['b2d1f0deded', 'b2', 'b3']), { fromBusinessId: 'b2' }));
  check('業務を複数受け取ったときは、窓を開いたパネルのつながりを付け替えない（足すだけ）', links('t06') === 'b2d1f0deded:8,b2:8,b3:12', links('t06'));
  // 全部外す・無い業務は断る
  const s0 = JSON.stringify([env.rawRowsOf(LINK_TAB), hist().length]);
  const e1 = env.post(t06({}, []));
  const e2 = env.post(t06({}, ['b2', 'b9']));
  check('全部外した（空）・無い業務が入っているときは断り、何も書かない', e1.status === 'error' && e1.message === '出すパネルを1つ以上選んでください' && e2.status === 'error' && /業務が見つかりません/.test(e2.message)
    && JSON.stringify([env.rawRowsOf(LINK_TAB), hist().length]) === s0, [e1, e2]);
  // 登録：複数のパネル
  const nw = env.post(Object.assign({ action: 'saveTool', tool: { businessId: 'b4', businessIds: ['b71b6a05b3f', 'b4'], type: 'PDF', name: 'シフトの決め方', url: 'https://drive.google.com/file/d/x/view', source: '' }, spec: { purpose: 'シフトの決め方を見る' } }, K));
  const nh = hist().slice(-1)[0];
  check('登録：レ点のパネル全部につながり（それぞれ最後）。ツールタブの業務ID・並び順は空', nw.status === 'ok' && links(nw.id) === 'b4:7,b71b6a05b3f:6'
    && env.rawRowsOf('ツール').find(t => t['ID'] === nw.id)['業務ID'] === '' && env.rawRowsOf('仕様').find(s => s['ツールID'] === nw.id)['目的'] === 'シフトの決め方を見る', links(nw.id));
  check('登録：履歴は1行（今のパネル。出すパネルを書く）', nh['業務ID'] === 'b4' && nh['操作'] === '登録' && nh['内容'] === '「シフトの決め方」（PDF）を登録（出すパネル：シフト・DB_共有）', nh);
  // 見るだけの人
  const sv = JSON.stringify(env.rawRowsOf(LINK_TAB));
  const d1 = env.post(Object.assign(t06({}, ['b3']), { idToken: 'staff' }));
  const d2 = env.post({ action: 'linkTool', idToken: 'staff', toolId: 't06', businessId: 'b5' });
  check('見るだけの人：複数のパネルの保存・このパネルにも出す、とも断る', [d1, d2].every(r => r.status === 'error' && /編集できる人ではありません/.test(r.message)) && JSON.stringify(env.rawRowsOf(LINK_TAB)) === sv, [d1, d2]);
  // 古い形（businessId が1つ）の保存も受け付ける（PR① と同じ：窓を開いたパネルのつながりを付け替える）
  const old = env.post(Object.assign({ action: 'saveTool', fromBusinessId: 'b3', tool: { id: 't06', businessId: 'b5', type: D_, name: '日々の過不足確認シート（新）', url: URL('t06'), source: 'dashboard/shiitake-shipment-plan.html' } }, K));
  check('古い形（businessId 1つ）の保存も動く（窓を開いたパネル b3 のつながりを b5 に付け替え）', old.status === 'ok' && links('t06') === 'b2d1f0deded:8,b2:8,b5:7', links('t06'));
}
{
  // 「ツール_業務」タブが無いとき（移し替えの前）：業務は1つだけ受け付ける
  const env = makeEnv({ users: USERS, sheets: realSheets(), linkTab: false });
  const one = env.post(Object.assign({ action: 'saveTool', tool: { id: 't06', businessIds: ['b3'], type: D_, name: '日々の過不足確認シート', url: URL('t06'), source: 'dashboard/shiitake-shipment-plan.html' } }, K));
  check('タブ無し：業務1つなら今までどおり（ツールタブの業務ID を変え、その業務の最後）', one.status === 'ok' && env.rawRowsOf('ツール').find(t => t['ID'] === 't06')['業務ID'] === 'b3' && env.rawRowsOf('ツール').find(t => t['ID'] === 't06')['並び順'] === 12, one);
  const two = env.post(Object.assign({ action: 'saveTool', tool: { id: 't06', businessIds: ['b3', 'b4'], type: D_, name: '日々の過不足確認シート', url: URL('t06'), source: '' } }, K));
  check('タブ無し：業務2つは断る', two.status === 'error' && /出せるパネルは1つ/.test(two.message), two);
  const lk = env.post(Object.assign({ action: 'linkTool', toolId: 't06', businessId: 'b4' }, K));
  check('タブ無し：このパネルにも出す（linkTool）は断る', lk.status === 'error' && /移し替え/.test(lk.message), lk);
}
{
  // 二重登録の知らせの「そのツールをこのパネルにも出す」（linkTool）
  const env = makeEnv({ users: USERS, sheets: realSheets(), linkTab: true });
  const links = id => env.rawRowsOf(LINK_TAB).filter(l => l['ツールID'] === id).map(l => l['業務ID'] + ':' + l['並び順']).join(',');
  const r = env.post(Object.assign({ action: 'linkTool', toolId: 't05', businessId: 'b4' }, K));
  const h = env.rawRowsOf('履歴');
  check('このパネルにも出す：そのツールにつながりを足す（そのパネルの最後）', r.status === 'ok' && r.changed === true && links('t05') === 'b2:2,b4:7', links('t05'));
  check('このパネルにも出す：履歴はそのパネルに1行', h.length === 1 && h[0]['業務ID'] === 'b4' && h[0]['操作'] === 'パネルに追加' && h[0]['内容'] === '「在庫検証ダッシュボード」を シフト に追加', h);
  const again = env.post(Object.assign({ action: 'linkTool', toolId: 't05', businessId: 'b4' }, K));
  check('このパネルにも出す：もう出ていれば何もしない', again.changed === false && links('t05') === 'b2:2,b4:7' && env.rawRowsOf('履歴').length === 1);
  const bad = env.post(Object.assign({ action: 'linkTool', toolId: 't99', businessId: 'b4' }, K));
  const bad2 = env.post(Object.assign({ action: 'linkTool', toolId: 't05', businessId: 'b9' }, K));
  check('このパネルにも出す：無いツール・無い業務は断る', bad.status === 'error' && bad2.status === 'error', [bad, bad2]);
}
{
  // setup は「ツール_業務」タブが無くても動く
  const env = makeEnv({ users: USERS, linkTab: false });
  let err = null;
  try { env.ctx.setup(); } catch (e) { err = e; }
  check('setup：「ツール_業務」タブが無くても見出しの確認で止まらない', !err, String(err));
}

finish();
