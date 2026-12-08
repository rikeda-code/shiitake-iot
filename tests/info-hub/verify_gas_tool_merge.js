// gas/info-hub-webapp.gs の「同じツールをまとめる」関数（toolMergeDryRun・toolMergeRun）の検証（PR③）。
// シートは本番の形（2026-12-08）：業務 9 件・ツール 63 件・「ツール_業務」63 行（移し替えた1対1）・履歴はツールごとの本番の件数（304 行）。
// まとめる7組の開く先 URL は、本番と同じく組の中で完全に同じ。
// 確かめること：
//  - DryRun は何も書かない。組ごとに、書き換えるつながりの行・付け替える履歴の件数・止める理由・済みかどうかをログに出す
//  - Run：控えのタブ（ツール・ツール_業務・履歴）→ つながりのツールID を残す方に書き換え（並び順はそのまま）・履歴のツールID を付け替え
//    （業務ID はそのまま）・仕様を移す・消す方のツールの行を消す・消す方が出ていた業務の履歴に「まとめました」を1行
//  - 残す方がもうその業務に出ているときは、消す方の行を消すだけ
//  - 止める：「ツール_業務」タブが無い／残す方が無い／URL が完全に一致しない／仕様が両方にある（何も書かず、控えも作らない）
//  - まとめ済みの組（消す方が無い）は飛ばして「済み」。2回目は全部「済み」で何も書かない
//  - 鍵を取ってから書く
// 実行：node tests/info-hub/verify_gas_tool_merge.js
const { makeEnv, check, finish, HEADERS, LINK_TAB, LINK_HEAD } = require('./gas_harness');

const USERS = { kodama: 'M.Kodama@10-ff.com' };
const K = { idToken: 'kodama' };
const BIZ = [['b2d1f0deded', '朝１'], ['b03f4a75b12', '朝２'], ['b1', '栽培管理'], ['b2', '出荷・在庫'], ['b3', '工数・要員計画'], ['b4', 'シフト'], ['b5', '栽培・発芽'], ['b71b6a05b3f', 'DB_共有'], ['bf25207f340', '開発管理']];
const D_ = 'ダッシュボード', SS = 'スプレッドシート', F = 'フォルダ', G = 'GAS';
// 本番のツールタブ：[ID, 業務ID, 種類, ツール名, URL あり?, 並び順]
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
// 本番の履歴の件数（2026-12-08 に読んだ「履歴」タブのツールID ごとの行数。'' はツールなしの業務の行）
const HIST_COUNT = { t06: 68, t09: 36, t08: 42, t14: 44, t16: 24, t01: 7, t10: 1, t05: 11, t18: 2, t04: 2, t19: 1, t4247fb4513: 2, ta955f1494c: 3, '': 5, t012629c071: 1, t2185cfd6ac: 1, tebb4a07274: 1,
  tca32d6127a: 1, t83686f181a: 1, t2ad4df3c1f: 2, t19b1699ca9: 1, t0081318aa4: 1, tb7e0bd180d: 1, t345c2467d9: 1, t5f2cb4db01: 2, t3ac436761e: 2, t46787e2aee: 2, t20c33dd414: 2, t93a79ea661: 3, t3097841014: 3,
  t3dd17b5595: 2, t9d2db3a7d3: 1, tb5c8f6a10a: 1, t0a8a40e820: 1, t62d505c25f: 1, teed9f4657c: 1, t38b033fb8e: 1, t8c34c6b921: 1, tacded8d82d: 1, tcc228c09fe: 1, t569bc86f31: 1, tf94ed2d093: 1, t14df04cdc6: 1,
  t7de3926711: 1, t905d5b0f1c: 3, t9f507b96fd: 1, t0e2ec78eb5: 1, t27d8ff8692: 1, tf652676eca: 1, t9900998ae2: 2, t2c94e13671: 3, tbf8591f7a5: 1, t01fbc482b7: 1, t2fd9ef43c8: 1, tb847607df4: 1 };
// まとめる組 [残す, 消す]（GAS の TOOL_MERGES と同じ）
const PAIRS = [['t14', 't012629c071'], ['t06', 'tca32d6127a'], ['t01', 't83686f181a'], ['tb5c8f6a10a', 't0a8a40e820'], ['t62d505c25f', 'teed9f4657c'], ['t905d5b0f1c', 't0e2ec78eb5'], ['t27d8ff8692', 'tf652676eca']];
const KEEP_OF = Object.fromEntries(PAIRS.map(([k, d]) => [d, k]));
// 開く先 URL：組の中では同じ（残す方の ID で作る）
const urlOf = id => 'https://docs.google.com/spreadsheets/d/' + (KEEP_OF[id] || id) + '/edit';
const bizOf = Object.fromEntries(TOOLS.map(t => [t[0], t[1]]));

function realSheets() {
  const hist = [HEADERS['履歴']];
  let n = 0;
  Object.keys(HIST_COUNT).forEach(tid => {
    for (let i = 0; i < HIST_COUNT[tid]; i++) {
      n++;
      const day = String(1 + (n % 28)).padStart(2, '0');
      const gh = tid && i % 2 === 0;
      hist.push(['h' + String(n).padStart(4, '0'), '2026-11-' + day + ' 10:' + String(n % 60).padStart(2, '0'), tid ? bizOf[tid] : 'b2', tid, gh ? 'GitHub' : '画面', '変更', '変更 ' + n, gh ? 'mkodama-dotcom' : 'm.kodama@10-ff.com',
        gh ? String(500 + n) : '', gh ? 'sha' + n : '', '変更 ' + n, '', '', '']);
    }
  });
  return {
    '業務': [HEADERS['業務']].concat(BIZ.map(([id, name], i) => [id, name, i + 1, '2026-12-05 10:00', 'm.kodama@10-ff.com'])),
    'ツール': [HEADERS['ツール']].concat(TOOLS.map(([id, b, type, name, hasUrl, order]) => [id, b, type, name, hasUrl ? urlOf(id) : '', '', order, '2026-12-05 10:00', 'm.kodama@10-ff.com'])),
    [LINK_TAB]: [LINK_HEAD].concat(TOOLS.map(([id, b, , , , order]) => [id, b, order])),
    '仕様': [HEADERS['仕様'],
      ['t14', '拠点ごとのシフトを見る', '', '', '2026-12-05 10:00', 'm.kodama@10-ff.com'],
      ['t06', '日々の過不足を確かめる', '', '', '2026-12-05 10:00', 'm.kodama@10-ff.com'],
      ['t83686f181a', '朝会で収穫状況を見る', '収穫実績', '', '2026-12-05 10:00', 'm.kodama@10-ff.com']], // 消す方にだけある仕様（組3）
    '履歴': hist,
  };
}
const snapshot = env => JSON.stringify(Object.keys(env.sheets).sort().map(k => [k, env.sheets[k].data]));
const withLogs = env => { const logs = []; env.ctx.console.log = s => logs.push(String(s)); return logs; };

/* ---------- 本番の形：DryRun → Run → 2回目 ---------- */
{
  const env = makeEnv({ users: USERS, sheets: realSheets(), linkTab: true });
  const logs = withLogs(env);
  const before = snapshot(env);
  const toolsBefore = env.rawRowsOf('ツール');
  const histBefore = env.rawRowsOf('履歴');
  check('本番の形：履歴は 304 行・ツール 63 件・つながり 63 行', histBefore.length === 304 && toolsBefore.length === 63 && env.rawRowsOf(LINK_TAB).length === 63);

  const d = env.ctx.toolMergeDryRun();
  check('DryRun：何も書かない（タブも作らない）', snapshot(env) === before && env.calls.copied.length === 0 && env.calls.inserted.length === 0);
  check('DryRun：7組ともまとめられる（止める理由なし）', d.status === 'ok' && d.stops.length === 0 && d.pairs.every(p => p.status === 'ok'), d);
  check('DryRun：組ごとの書き換えるつながり（消す方の業務）・消す行なし・付け替える履歴 1 件', d.pairs.map(p => p.drop + ':' + p.rewrite.join('/') + ':' + p.remove.length + ':' + p.hist).join(',') ===
    't012629c071:b2d1f0deded:0:1,tca32d6127a:b2d1f0deded:0:1,t83686f181a:b2d1f0deded:0:1,t0a8a40e820:b2d1f0deded:0:1,teed9f4657c:b71b6a05b3f:0:1,t0e2ec78eb5:b5:0:1,tf652676eca:b03f4a75b12:0:1', d.pairs);
  check('DryRun：仕様を移すのは、消す方にだけ仕様がある組3だけ', d.pairs.map(p => p.specMove).join(',') === 'false,false,true,false,false,false,false', d.pairs.map(p => p.specMove));
  check('DryRun：ログに組ごとの中身を出す', logs[0] === '【下見】何も書いていません'
    && logs.includes('組1：「拠点シフト」（t012629c071）→「拠点シフト表」（t14）')
    && logs.includes('  つながり：朝１（b2d1f0deded）の行のツールID を t14 に書き換え（並び順 2 のまま）')
    && logs.includes('  履歴の付け替え：1 件') && logs.includes('  仕様：消す方の仕様を残す方へ移す') && logs.includes('  まとめた記録：朝１ の履歴に1行')
    && logs.slice(-1)[0] === 'まとめる組：7 ／ 済み：0 ／ 止める：0', logs);

  logs.length = 0;
  const order = [];
  const realLock = env.ctx.LockService.getScriptLock;
  env.ctx.LockService.getScriptLock = () => ({ waitLock: () => order.push('lock'), releaseLock: () => order.push('release') });
  const realCopy = env.calls.copied;
  const r = env.ctx.toolMergeRun();
  env.ctx.LockService.getScriptLock = realLock;
  check('Run：鍵を取ってから書き、終わったら外す', order.join(',') === 'lock,release', order);
  check('Run：先に控えのタブ（ツール・ツール_業務・履歴）を作る（PR① と同じ名前の付け方）', r.status === 'ok' && realCopy.map(c => c[0]).join(',') === 'ツール,ツール_業務,履歴'
    && r.backups.every(n => /^控え_(ツール|ツール_業務|履歴)_\d{8}_\d{4}$/.test(n)) && JSON.parse(before).find(x => x[0] === 'ツール')[1].length === env.sheets[r.backups[0]].data.length, r.backups);
  check('Run：控えは書く前の中身', JSON.stringify(env.sheets[r.backups[1]].data) === JSON.stringify(JSON.parse(before).find(x => x[0] === LINK_TAB)[1])
    && env.sheets[r.backups[2]].data.length === 305);

  const lt = env.rawRowsOf(LINK_TAB);
  check('Run：つながりは 63 行のまま。消す方の ID は無くなる', lt.length === 63 && !lt.some(l => KEEP_OF[l['ツールID']]), lt.length);
  check('Run：消す方の行のツールID が残す方に書き換わり、その業務での並び順はそのまま', PAIRS.every(([k, dId]) => {
    const t = TOOLS.find(x => x[0] === dId);
    return lt.some(l => l['ツールID'] === k && l['業務ID'] === t[1] && l['並び順'] === t[5]);
  }) && lt.findIndex(l => l['ツールID'] === 't14' && l['業務ID'] === 'b2d1f0deded') === TOOLS.findIndex(x => x[0] === 't012629c071'), lt.filter(l => ['t14', 't06'].includes(l['ツールID'])));
  check('Run：残す方のもとのつながりはそのまま（t14 はシフトの1番）', lt.some(l => l['ツールID'] === 't14' && l['業務ID'] === 'b4' && l['並び順'] === 1));
  const tools = env.rawRowsOf('ツール');
  check('Run：消す方のツールの行が消え、56 件になる', tools.length === 56 && !tools.some(t => KEEP_OF[t['ID']]));
  check('Run：残す方の名前・URL・更新日時などは変えない', PAIRS.every(([k]) => JSON.stringify(tools.find(t => t['ID'] === k)) === JSON.stringify(toolsBefore.find(t => t['ID'] === k))));
  const hist = env.rawRowsOf('履歴');
  check('Run：消す方のツールID の履歴は、残す方のツールID に付け替わる（業務ID・内容は変えない）', !hist.some(h => KEEP_OF[h['ツールID']])
    && PAIRS.every(([k, dId]) => { const was = histBefore.find(h => h['ツールID'] === dId), now = hist.find(h => h['ID'] === was['ID']); return now['ツールID'] === k && now['業務ID'] === was['業務ID'] && now['内容'] === was['内容']; })
    && hist.filter(h => h['ツールID'] === 't14').length === 45, hist.filter(h => h['ツールID'] === 't14').length);
  check('Run：ほかの履歴の行は変えない', histBefore.filter(h => !KEEP_OF[h['ツールID']]).every(h => JSON.stringify(hist.find(x => x['ID'] === h['ID'])) === JSON.stringify(h)));
  const added = hist.slice(304);
  check('Run：まとめた組ごとに、消す方が出ていた業務の履歴に1行（業務の行・操作「まとめる」・実行した人）', added.length === 7
    && added.map(h => h['業務ID'] + '|' + h['内容']).join(' / ') === [
      'b2d1f0deded|「拠点シフト」を「拠点シフト表」にまとめました',
      'b2d1f0deded|「日々の過不足確認シート」を「日々の過不足確認シート」にまとめました',
      'b2d1f0deded|「🍄 収穫状況ダッシュボード」を「収穫状況ダッシュボード Plus」にまとめました',
      'b2d1f0deded|「出荷・販売予実管理」を「出荷・販売予実管理」にまとめました',
      'b71b6a05b3f|「販売予実抽出シート」を「販売予実抽出シート」にまとめました',
      'b5|「菌床_発芽進捗_拠点別・号機別」を「菌床_発芽進捗_拠点別・号機別」にまとめました',
      'b03f4a75b12|「ファーム温度集計表」を「ファーム温度集計表」にまとめました'].join(' / ')
    && added.every(h => h['ツールID'] === '' && h['操作'] === 'まとめる' && h['人'] === 'm.kodama@10-ff.com' && h['自動で書いた内容'] === h['内容'] && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(h['日時'])), added);
  const specs = env.rawRowsOf('仕様');
  check('Run：消す方にだけあった仕様は残す方へ移る（ほかの仕様は変えない）', specs.length === 3 && specs.find(s => s['ツールID'] === 't01')['目的'] === '朝会で収穫状況を見る'
    && !specs.some(s => s['ツールID'] === 't83686f181a') && specs.find(s => s['ツールID'] === 't14')['目的'] === '拠点ごとのシフトを見る', specs);
  check('Run：業務タブは変えない', JSON.stringify(env.sheets['業務'].data) === JSON.stringify(JSON.parse(before).find(x => x[0] === '業務')[1]));
  check('Run：ログに控えのタブと組ごとの中身を出す', logs[0].startsWith('【まとめました】控えのタブ：控え_ツール_') && logs.slice(-1)[0] === 'まとめる組：7 ／ 済み：0 ／ 止める：0', logs.slice(0, 2));

  // 画面の読み込み：残す方が2つのパネルに出る
  const l = env.post(Object.assign({ action: 'load' }, K));
  const t = id => l.tools.find(x => x.id === id);
  check('読み込み：残す方が両方のパネルに出る（拠点シフト表は 朝１・シフト）', t('t14').businessIds.join(',') === 'b2d1f0deded,b4' && t('t06').businessIds.join(',') === 'b2d1f0deded,b2'
    && t('t905d5b0f1c').businessIds.join(',') === 'b03f4a75b12,b5' && !t('t012629c071') && l.tools.length === 56, [t('t14'), t('t06')]);
  check('読み込み：朝１ のパネルの並び（消す方がいた所に残す方）', l.links.filter(x => x.businessId === 'b2d1f0deded').map(x => x.toolId).join(',') === 'tb5c8f6a10a,t14,t2185cfd6ac,tebb4a07274,t06,t01,t2ad4df3c1f',
    l.links.filter(x => x.businessId === 'b2d1f0deded'));

  // 2回目：全部済み・何も書かない
  const s1 = snapshot(env);
  logs.length = 0;
  const again = env.ctx.toolMergeRun();
  check('2回目：全部「済み」で何も書かない（控えも作らない）', again.status === 'done' && again.pairs.every(p => p.status === 'done') && snapshot(env) === s1 && env.calls.copied.length === 3
    && logs[0] === '全部の組がまとめ済みです。何もしません' && logs.filter(x => x.endsWith('：済み（消す方はもうありません）')).length === 7, [again.status, logs]);
  const dry2 = env.ctx.toolMergeDryRun();
  check('2回目の DryRun も全部「済み」', dry2.status === 'done' && snapshot(env) === s1);
}

/* ---------- 残す方がもうその業務に出ているとき ---------- */
{
  const s = realSheets();
  s[LINK_TAB].push(['t14', 'b2d1f0deded', 9]); // 拠点シフト表 は PR② の窓で 朝１ にも出してある（最後）
  const env = makeEnv({ users: USERS, sheets: s, linkTab: true });
  withLogs(env);
  const d = env.ctx.toolMergeDryRun();
  check('もう出ているとき：DryRun で「消す行」になり、書き換えはしない', d.pairs[0].rewrite.length === 0 && d.pairs[0].remove.join(',') === 'b2d1f0deded', d.pairs[0]);
  const r = env.ctx.toolMergeRun();
  const lt = env.rawRowsOf(LINK_TAB);
  check('もう出ているとき：消す方の行は消すだけ。残す方の行（並び順 9）はそのまま', r.status === 'ok' && lt.length === 63 && lt.filter(l => l['ツールID'] === 't14').map(l => l['業務ID'] + ':' + l['並び順']).join(',') === 'b4:1,b2d1f0deded:9'
    && !lt.some(l => l['ツールID'] === 't012629c071'), lt.filter(l => l['ツールID'] === 't14'));
  check('もう出ているとき：まとめた記録はその業務に1行', env.rawRowsOf('履歴').filter(h => h['操作'] === 'まとめる' && h['内容'].startsWith('「拠点シフト」')).map(h => h['業務ID']).join(',') === 'b2d1f0deded');
}

/* ---------- 止める理由 ---------- */
function stopCase(name, edit, expect) {
  const s = realSheets();
  edit(s);
  const env = makeEnv({ users: USERS, sheets: s, linkTab: !!s[LINK_TAB] });
  const logs = withLogs(env);
  const before = snapshot(env);
  const d = env.ctx.toolMergeDryRun();
  const r = env.ctx.toolMergeRun();
  check('止める（' + name + '）：DryRun・Run とも止める理由を出し、何も書かない（控えも作らない）', d.status === 'stopped' && r.status === 'stopped' && r.stops.some(x => expect.test(x))
    && snapshot(env) === before && env.calls.copied.length === 0 && logs.includes('【止めました】何も書いていません'), [r.stops, logs.filter(x => x.includes('止める'))]);
}
stopCase('URL が完全に一致しない（? の後ろが違う）', s => { s['ツール'].find(r => r[0] === 'tca32d6127a')[4] = urlOf('t06') + '?usp=sharing'; }, /^組2：開く先 URL が完全には一致しません/);
stopCase('URL が両方とも空', s => { s['ツール'].filter(r => ['t14', 't012629c071'].includes(r[0])).forEach(r => { r[4] = ''; }); }, /^組1：開く先 URL が完全には一致しません（残す方：空/);
stopCase('仕様が両方にある', s => { s['仕様'].push(['tca32d6127a', '朝会で過不足を見る', '', '', '', '']); }, /^組2：仕様が両方にあります/);
stopCase('残す方のツールが無い', s => { s['ツール'] = s['ツール'].filter(r => r[0] !== 't62d505c25f'); }, /^組5：残す方のツール（t62d505c25f）がツールタブにありません/);
stopCase('「ツール_業務」タブが無い', s => { delete s[LINK_TAB]; }, /「ツール_業務」タブがありません/);

/* ---------- まとめ済みの組は飛ばす ---------- */
{
  const s = realSheets();
  // 組1 はもうまとめてある（消す方の行が無く、つながりは残す方に書き換わっている）
  s['ツール'] = s['ツール'].filter(r => r[0] !== 't012629c071');
  s[LINK_TAB].find(r => r[0] === 't012629c071')[0] = 't14';
  const env = makeEnv({ users: USERS, sheets: s, linkTab: true });
  const logs = withLogs(env);
  const r = env.ctx.toolMergeRun();
  check('済みの組は飛ばし、ログに「済み」。ほかの6組はまとめる', r.status === 'ok' && r.pairs[0].status === 'done' && r.pairs.slice(1).every(p => p.status === 'ok')
    && logs.includes('組1：「t012629c071」（t012629c071）→「拠点シフト表」（t14）：済み（消す方はもうありません）') && logs.slice(-1)[0] === 'まとめる組：6 ／ 済み：1 ／ 止める：0'
    && env.rawRowsOf('履歴').filter(h => h['操作'] === 'まとめる').length === 6 && env.rawRowsOf('ツール').length === 56, logs.filter(x => x.startsWith('組1') || x.startsWith('まとめる')));
}

finish();
