// gas/info-hub-webapp.gs の「ツール一覧」まわりの検証（PR④）。
// シートは本番の形（2026-12-08、まとめる関数を動かしたあと）：業務 9 件・ツール 56 件・「ツール_業務」63 行
// （まとめた7組の残す方は2つのパネルに出ている。並び順は本番どおり）。
// 確かめること：
//  - 読み込み：一覧に対応した印（toolList）が付く。どのパネルにも出ていないツールも tools に入る（businessIds は空）
//  - setLinks：✓ の付け外しをまとめて1回で保存。出す＝そのパネルの最後／外す＝つながりを消す（ツールは残る）。
//    同じマスが2回あれば後のほう。変わらないマスは何も書かない。履歴は変わったマスごとに、そのパネルの業務に1行
//    （「パネルに追加」「パネルから外す」）。ツールタブの業務ID・並び順は書かない
//  - 断る：無いツール・無い業務（何も書かない）・空・見るだけの人・「ツール_業務」タブが無い。鍵を取ってから書く
//  - 登録・変更の窓：出すパネルを0個で保存できる（変更＝全部のパネルから外す・登録＝どのパネルにも出ていないツール）。
//    タブが無いときは0個を断る
// 実行：node tests/info-hub/verify_gas_tool_list.js
const { makeEnv, check, finish, HEADERS, LINK_TAB, LINK_HEAD } = require('./gas_harness');

const USERS = { kodama: 'M.Kodama@10-ff.com', staff: 'staff@10-ff.com' };
const K = { idToken: 'kodama' };
const BIZ = [['b2d1f0deded', '朝１'], ['b03f4a75b12', '朝２'], ['b1', '栽培管理'], ['b2', '出荷・在庫'], ['b3', '工数・要員計画'], ['b4', 'シフト'], ['b5', '栽培・発芽'], ['b71b6a05b3f', 'DB_共有'], ['bf25207f340', '開発管理']];
const D_ = 'ダッシュボード', SS = 'スプレッドシート', F = 'フォルダ', G = 'GAS';
// 本番のツールタブ（まとめる前）：[ID, 業務ID, 種類, ツール名, URL あり?, 並び順]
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
// まとめた組 [残す, 消す]（PR③ の TOOL_MERGES。本番で動かし済み）
const PAIRS = [['t14', 't012629c071'], ['t06', 'tca32d6127a'], ['t01', 't83686f181a'], ['tb5c8f6a10a', 't0a8a40e820'], ['t62d505c25f', 'teed9f4657c'], ['t905d5b0f1c', 't0e2ec78eb5'], ['t27d8ff8692', 'tf652676eca']];
const KEEP_OF = Object.fromEntries(PAIRS.map(([k, d]) => [d, k]));
const URL = id => 'https://docs.google.com/spreadsheets/d/' + id + '/edit';

// まとめたあとの本番の形：ツールタブは消す方の行が無く（56 件）、つながりは消す方の行のツールID が残す方に書き換わっている（63 行・並び順はそのまま）
function realSheets() {
  return {
    '業務': [HEADERS['業務']].concat(BIZ.map(([id, name], i) => [id, name, i + 1, '2026-12-05 10:00', 'm.kodama@10-ff.com'])),
    'ツール': [HEADERS['ツール']].concat(TOOLS.filter(t => !KEEP_OF[t[0]]).map(([id, b, type, name, hasUrl, order]) => [id, b, type, name, hasUrl ? URL(id) : '', '', order, '2026-12-05 10:00', 'm.kodama@10-ff.com'])),
    [LINK_TAB]: [LINK_HEAD].concat(TOOLS.map(([id, b, , , , order]) => [KEEP_OF[id] || id, b, order])),
  };
}
const toolTabCols = env => env.rawRowsOf('ツール').map(r => r['ID'] + '|' + r['業務ID'] + '|' + r['並び順']).join(',');
const snap = env => JSON.stringify([env.rawRowsOf(LINK_TAB), env.rawRowsOf('ツール'), env.rawRowsOf('履歴')]);
const linksOf = (env, id) => env.rawRowsOf(LINK_TAB).filter(l => l['ツールID'] === id).map(l => l['業務ID'] + ':' + l['並び順']).join(',');
const set = (changes, tok) => ({ action: 'setLinks', idToken: tok || 'kodama', changes });

/* ---------- 読み込み ---------- */
{
  const env = makeEnv({ users: USERS, sheets: realSheets(), linkTab: true });
  const l = env.post(Object.assign({ action: 'load' }, K));
  check('本番の形：ツール 56 件・つながり 63 行', env.rawRowsOf('ツール').length === 56 && env.rawRowsOf(LINK_TAB).length === 63);
  check('読み込み：一覧に対応した印（toolList）が付く', l.status === 'ok' && l.toolList === true && l.linkTab === true && l.multiPanel === true, [l.toolList]);
  check('読み込み：まとめた残す方は2つのパネルに出ている（拠点シフト表＝朝１・シフト）', l.tools.find(t => t.id === 't14').businessIds.join(',') === 'b2d1f0deded,b4' && l.links.length === 63);
}

/* ---------- setLinks：付け外しをまとめて保存 ---------- */
{
  const env = makeEnv({ users: USERS, sheets: realSheets(), linkTab: true });
  const cols0 = toolTabCols(env);
  const order = [];
  const realLock = env.ctx.LockService.getScriptLock;
  env.ctx.LockService.getScriptLock = () => ({ waitLock: () => order.push('lock'), releaseLock: () => order.push('release') });
  // 1回で：在庫検証ダッシュボード（t05、出荷・在庫の2番）を シフト と 朝２ に出し、拠点シフト表（t14）を 朝１ から外す
  const r = env.post(set([
    { toolId: 't05', businessId: 'b4', on: true },
    { toolId: 't05', businessId: 'b03f4a75b12', on: true },
    { toolId: 't14', businessId: 'b2d1f0deded', on: false },
  ]));
  env.ctx.LockService.getScriptLock = realLock;
  const h = env.rawRowsOf('履歴');
  check('1回で送った付け外しを全部書く（足した 2・外した 1）', r.status === 'ok' && r.added === 2 && r.removed === 1, r);
  check('鍵を取ってから書き、終わったら外す', order.join(',') === 'lock,release', order);
  check('出す：そのパネルの最後に入る（シフト 1〜6 → 7・朝２ 1〜7 → 8）', linksOf(env, 't05') === 'b2:2,b4:7,b03f4a75b12:8', linksOf(env, 't05'));
  check('外す：つながりを消す。ツールは残り、ほかのパネル（シフト）はそのまま', linksOf(env, 't14') === 'b4:1' && env.rawRowsOf('ツール').some(t => t['ID'] === 't14'), linksOf(env, 't14'));
  check('履歴：変わったマスごとに、そのパネルの業務に1行（「パネルに追加」「パネルから外す」・ツールID・画面から）',
    h.map(x => x['業務ID'] + '|' + x['ツールID'] + '|' + x['操作'] + '|' + x['内容']).join(' / ') === [
      'b4|t05|パネルに追加|「在庫検証ダッシュボード」を シフト に追加',
      'b03f4a75b12|t05|パネルに追加|「在庫検証ダッシュボード」を 朝２ に追加',
      'b2d1f0deded|t14|パネルから外す|「拠点シフト表」を 朝１ から外す'].join(' / ')
    && h.every(x => x['出どころ'] === '画面' && x['人'] === 'm.kodama@10-ff.com' && x['自動で書いた内容'] === x['内容']), h);
  check('ツールタブの業務ID・並び順は書かない', toolTabCols(env) === cols0);

  // 同じマスが2回（後のほうが勝つ）・変わらないマス（もう出ている・もう外れている）は何も書かない
  const n0 = env.rawRowsOf('履歴').length;
  const r2 = env.post(set([
    { toolId: 't06', businessId: 'b3', on: true }, { toolId: 't06', businessId: 'b3', on: false }, // 付けて外した → 何もしない
    { toolId: 't07', businessId: 'b5', on: false }, { toolId: 't07', businessId: 'b5', on: true },  // 外して付けた → 出す
    { toolId: 't05', businessId: 'b4', on: true },   // もう出ている
    { toolId: 't09', businessId: 'b1', on: false },  // もともと出ていない
  ]));
  const h2 = env.rawRowsOf('履歴').slice(n0);
  check('同じマスが2回なら後のほう。変わらないマスは書かない（履歴も無い）', r2.status === 'ok' && r2.added === 1 && r2.removed === 0 && !linksOf(env, 't06').includes('b3')
    && linksOf(env, 't07') === 'b2:3,b5:7' && linksOf(env, 't05') === 'b2:2,b4:7,b03f4a75b12:8' && h2.length === 1 && h2[0]['操作'] === 'パネルに追加' && h2[0]['業務ID'] === 'b5', [r2, h2]);

  // 最後のパネルを外す：どのパネルにも出ていないツールになる（ツールタブには残る）
  const r3 = env.post(set([{ toolId: 't20', businessId: 'b5', on: false }]));
  const l = env.post(Object.assign({ action: 'load' }, K));
  const t20 = l.tools.find(t => t.id === 't20');
  check('最後のパネルを外す：ツールタブに残り、読み込みでは出ているパネルが0個', r3.status === 'ok' && r3.removed === 1 && !linksOf(env, 't20') && env.rawRowsOf('ツール').some(t => t['ID'] === 't20')
    && t20 && t20.businessIds.length === 0 && !l.links.some(x => x.toolId === 't20'), t20);
  // 0個のツールをまた出す
  env.post(set([{ toolId: 't20', businessId: 'bf25207f340', on: true }]));
  check('どのパネルにも出ていないツールを、また出せる（そのパネルの最後）', linksOf(env, 't20') === 'bf25207f340:3', linksOf(env, 't20'));
}

/* ---------- setLinks：断る ---------- */
{
  const env = makeEnv({ users: USERS, sheets: realSheets(), linkTab: true });
  const s0 = snap(env);
  const e1 = env.post(set([{ toolId: 't05', businessId: 'b4', on: true }, { toolId: 't99', businessId: 'b4', on: true }]));
  const e2 = env.post(set([{ toolId: 't05', businessId: 'b4', on: true }, { toolId: 't05', businessId: 'b9', on: true }]));
  check('無いツール・無い業務が1つでも入っていれば、何も書かずに断る', e1.status === 'error' && e2.status === 'error' && e1.message === 'ほかの人がツールか業務を消したので読み直します' && snap(env) === s0, [e1, e2]);
  const e3 = env.post(set([]));
  const e4 = env.post({ action: 'setLinks', idToken: 'kodama' });
  check('空・送られてこないときは断る', e3.status === 'error' && e4.status === 'error' && /付け外しが送られてきませんでした/.test(e3.message) && snap(env) === s0, [e3, e4]);
  const e5 = env.post(set([{ toolId: 't05', businessId: 'b4', on: true }], 'staff'));
  check('見るだけの人は断る（何も書かない）', e5.status === 'error' && /編集できる人ではありません/.test(e5.message) && snap(env) === s0, e5);
  const big = env.post(set(Array.from({ length: 2001 }, () => ({ toolId: 't05', businessId: 'b4', on: true }))));
  check('2000 マスより多いときは断る', big.status === 'error' && /2000/.test(big.message) && snap(env) === s0, big);
}
{
  const env = makeEnv({ users: USERS, sheets: { '業務': realSheets()['業務'], 'ツール': realSheets()['ツール'] }, linkTab: false });
  const s0 = JSON.stringify(env.rawRowsOf('ツール'));
  const e = env.post(set([{ toolId: 't05', businessId: 'b4', on: true }]));
  check('「ツール_業務」タブが無いとき（移し替えの前）は断る', e.status === 'error' && /移し替え/.test(e.message) && JSON.stringify(env.rawRowsOf('ツール')) === s0 && env.rawRowsOf('履歴').length === 0, e);
}

/* ---------- 登録・変更の窓：出すパネル0個で保存（決めたこと15・PR④から） ---------- */
{
  const env = makeEnv({ users: USERS, sheets: realSheets(), linkTab: true });
  const cols0 = toolTabCols(env);
  // 変更：日々の過不足確認シート（t06、朝１・出荷・在庫に出ている）のレ点を全部外す
  const r = env.post(Object.assign({ action: 'saveTool', tool: { id: 't06', businessId: '', businessIds: [], type: D_, name: '日々の過不足確認シート', url: URL('t06'), source: '' }, reason: '使わなくなった' }, K));
  const h = env.rawRowsOf('履歴');
  check('変更で0個：全部のパネルのつながりを消す。ツールタブには残る', r.status === 'ok' && r.changed === true && !linksOf(env, 't06') && env.rawRowsOf('ツール').some(t => t['ID'] === 't06'), [r, linksOf(env, 't06')]);
  check('変更で0個：履歴は外したパネルごとに1行（「パネルから外す」）', h.map(x => x['業務ID'] + '|' + x['操作'] + '|' + x['内容']).join(' / ') === [
    'b2d1f0deded|パネルから外す|「日々の過不足確認シート」を 朝１ から外す：使わなくなった',
    'b2|パネルから外す|「日々の過不足確認シート」を 出荷・在庫 から外す：使わなくなった'].join(' / '), h.map(x => x['業務ID'] + '|' + x['操作'] + '|' + x['内容']));
  check('変更で0個：ツールタブの業務ID・並び順は書かない', toolTabCols(env) === cols0);
  // 登録：0個（一覧から登録）
  const nw = env.post(Object.assign({ action: 'saveTool', tool: { businessId: '', businessIds: [], type: 'PDF', name: '作業手順書', url: 'https://drive.google.com/file/d/x/view', source: '' }, spec: { purpose: '手順を見る' } }, K));
  const nh = env.rawRowsOf('履歴').slice(-1)[0];
  const nt = env.rawRowsOf('ツール').find(t => t['ID'] === nw.id);
  check('登録で0個：ツールタブに行ができ、つながりは無い（業務ID も空）', nw.status === 'ok' && nt && nt['ツール名'] === '作業手順書' && nt['業務ID'] === '' && !linksOf(env, nw.id)
    && env.rawRowsOf('仕様').find(s => s['ツールID'] === nw.id)['目的'] === '手順を見る', [nw, nt]);
  check('登録で0個：履歴は1行（どのパネルにも出していないと書く）', nh['ツールID'] === nw.id && nh['操作'] === '登録' && nh['内容'] === '「作業手順書」（PDF）を登録（どのパネルにも出していません）', nh);
  const l = env.post(Object.assign({ action: 'load' }, K));
  check('読み込み：0個のツールも tools に入る（businessIds は空）', l.tools.some(t => t.id === nw.id && t.businessIds.length === 0) && l.tools.some(t => t.id === 't06' && t.businessIds.length === 0));
}
{
  // 「ツール_業務」タブが無いとき（移し替えの前）は0個を断る
  const env = makeEnv({ users: USERS, sheets: { '業務': realSheets()['業務'], 'ツール': realSheets()['ツール'] }, linkTab: false });
  const s0 = JSON.stringify(env.rawRowsOf('ツール'));
  const e = env.post(Object.assign({ action: 'saveTool', tool: { id: 't06', businessIds: [], type: D_, name: '日々の過不足確認シート', url: URL('t06'), source: '' } }, K));
  check('タブ無し：0個は断る（何も書かない）', e.status === 'error' && e.message === '移し替え（「ツール_業務」タブ）の前なので、出すパネルを1つ選んでください' && JSON.stringify(env.rawRowsOf('ツール')) === s0, e);
}

finish();
