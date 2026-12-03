// ファーム温度集計表：着手日が直されたときに見出しを書き換える（gas/data-platform/50_温度集計表.gs）の検証
// 実行: node tests/temperature/verify_temperature_header.js
process.env.TZ = 'Asia/Tokyo';
'use strict';
const path = require('path');
const M = require('./mock');

const ROOT = path.join(__dirname, '..', '..');
const NEW50 = path.join(ROOT, 'gas', 'data-platform', '50_温度集計表.gs');
const OLD50 = path.join(ROOT, 'gas', 'data-platform', '50_温度集計表_変更前.gs');
const F51 = path.join(__dirname, 'fixtures', '51_温度CSV取込.gs');

let ok = 0, ng = 0;
function check(name, cond, detail) {
  if (cond) { ok++; console.log('  OK  ' + name); }
  else { ng++; console.log('  NG  ' + name + (detail !== undefined ? '\n        → ' + JSON.stringify(detail) : '')); }
}
function at(s) { const m = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2}) (\d{1,2}):(\d{2})$/); return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]); }

// 見出しの日付が左から新しい順（同じ日付は並んでいてよい）になっているか
function sorted(sh, today) {
  const ds = sh.headers().map(h => {
    const m = h.match(/\((\d{1,2})\/(\d{1,2})\)/);
    const x = new Date(today.getFullYear(), +m[1] - 1, +m[2]);
    if (x - today > 31 * 86400000) x.setFullYear(x.getFullYear() - 1);
    return x.getTime();
  });
  return ds.every((v, i) => i === 0 || ds[i - 1] >= v);
}

// 群馬（タブ名「郡馬」）の本物に近い形：12/3 に読んだ列の一部
function gunmaBase(extra) {
  return M.tempSheet('郡馬', [
    { h: '9(11/29)L3', temps: 88 },
    { h: '3-17(11/25)L3', temps: 136 },
    { h: '15(11/23)L3', temps: 219 },
    { h: '14(11/22)L3', temps: 248 },
    { h: '8(11/18)L3', temps: 321 },
    { h: '3-10(11/2)L3', temps: 0 },
    { h: '10(9/21)L3', temps: 514 },
    { h: '5(9/14)L3', temps: 561 },
  ].concat(extra || []));
}
const GUNMA_SUMMARY = [
  ['9(11/29)七河L3', '2026/11/29', ''],
  ['3-17(11/25)七河L3', '2026/11/25', ''],
  ['15(11/23)七河L3', '2026/11/23', ''],
  ['14(11/22)七河L3', '2026/11/22', ''],
  ['8(11/18)七河L3', '2026/11/18', ''],
  ['3-10(11/2)七河L3', '2026/11/02', ''],
  ['10(9/21)七河L3', '2026/09/21', '2026/11/19'],
  ['5(9/14)七河L3', '2026/09/14', '2026/11/13'],
];
function sortSummary(list) { return list.slice().sort((a, b) => M.d(b[1]) - M.d(a[1])); }

// 1日分の自動実行（50 の号機追加）。サマリーは newRows を足したもの
function runDay(file, env, today, summaryRows) {
  env.today = today;
  env.books['summary-gunma'] = new M.Spreadsheet([M.summarySheet('群馬', sortSummary(summaryRows), today)]);
  env.books['summary-inabe'] = new M.Spreadsheet([M.summarySheet('いなべ', [], today)]);
  env.books['summary-nantan'] = new M.Spreadsheet([M.summarySheet('南丹', [], today)]);
  const g = M.load([file], env);
  return g.温度集計表_拠点_(env.books[M.温度集計表ID], '群馬');
}
function newEnv(sheet) {
  return { books: { [M.温度集計表ID]: new M.Spreadsheet([sheet]) } };
}

// ───────────────────────────────────────────────
console.log('\n■ 1. 10号機のように着手日が何度も直される（11/22 → 11/29 → 12/1 → 12/2）');
{
  const sh = gunmaBase();
  const env = newEnv(sh);
  const base = sh.headers().length;
  const days = [
    ['2026/11/22 5:36', '10(11/22)七河L3', '2026/11/22'],
    ['2026/11/29 5:36', '10(11/29)七河L3', '2026/11/29'],
    ['2026/12/01 5:32', '10(12/1)七河L3', '2026/12/01'],
    ['2026/12/02 5:39', '10(12/2)七河L3', '2026/12/02'],
  ];
  const res = days.map(([t, 名, 開始]) => runDay(NEW50, env, at(t), GUNMA_SUMMARY.concat([[名, 開始, '']])));
  check('11/22：まだ無いので新しい列を足す', res[0] === '1列追加（10(11/22)L3）', res[0]);
  check('11/29：10(11/22) の列（温度は空）の見出しを書き換える', res[1] === '1列書き換え（10(11/22)L3 → 10(11/29)L3）', res[1]);
  check('12/1：もう一度書き換える', res[2] === '1列書き換え（10(11/29)L3 → 10(12/1)L3）', res[2]);
  check('12/2：もう一度書き換える', res[3] === '1列書き換え（10(12/1)L3 → 10(12/2)L3）', res[3]);
  const tens = sh.headers().filter(h => /^10\(/.test(h));
  check('10号機の列は今の 10(12/2) と前の栽培 10(9/21) の2本だけ', JSON.stringify(tens) === JSON.stringify(['10(12/2)L3', '10(9/21)L3']), tens);
  check('列の数は1本増えただけ', sh.headers().length === base + 1, sh.headers().length);
  check('10(12/2) は左端（C列）＝新しい順の位置', sh.colOf('10(12/2)L3') === 3, sh.headers());
  check('見出しは左から新しい順のまま', sorted(sh, at('2026/12/02 6:00')), sh.headers());
  check('前の栽培 10(9/21) の温度はそのまま（514時間）', sh.countFilled('10(9/21)L3') === 514);
  check('ほかの列の温度もそのまま（9(11/29) 88時間・8(11/18) 321時間）', sh.countFilled('9(11/29)L3') === 88 && sh.countFilled('8(11/18)L3') === 321);
  check('12/3：同じサマリーならもう何もしない', runDay(NEW50, env, at('2026/12/03 5:43'), GUNMA_SUMMARY.concat([['10(12/2)七河L3', '2026/12/02', '']])) === '追加なし');

  // 参考：変更前の GAS では同じ流れで4本になる（今の本物と同じ）
  const sh0 = gunmaBase();
  const env0 = newEnv(sh0);
  days.forEach(([t, 名, 開始]) => runDay(OLD50, env0, at(t), GUNMA_SUMMARY.concat([[名, 開始, '']])));
  const tens0 = sh0.headers().filter(h => /^10\(/.test(h));
  check('参考：変更前は 10(12/2)・10(12/1)・10(11/29)・10(11/22) の4本が残る（本物と同じ）',
    ['10(12/2)L3', '10(12/1)L3', '10(11/29)L3', '10(11/22)L3'].every(h => tens0.includes(h)), tens0);

  // ── 51_温度CSV取込 への影響 ──
  console.log('\n  ・書き換えのあとに 51_温度CSV取込 を動かす（10号機の温度計、11/22 8:00 〜 12/3 3:00 の CSV）');
  const csvFrom = at('2026/11/22 8:00');
  const mail = { date: at('2026/12/03 4:00'), files: [{ name: '群馬　10(日立)_export_202612030300.csv', text: M.goveeCsv(csvFrom, 260, 0, 14) }] };
  const today = at('2026/12/03 5:44');
  const sum = GUNMA_SUMMARY.concat([['10(12/2)七河L3', '2026/12/02', '']]);
  function run51(file50, envX) {
    envX.today = today;
    envX.mails = [mail];
    envX.logBook = new M.Spreadsheet([new M.Sheet('シート1', [['']], 1)]);
    envX.books['summary-gunma'] = new M.Spreadsheet([M.summarySheet('群馬', sortSummary(sum), today)]);
    const g = M.load([file50, F51], envX);
    return g.温度CSV_取込();
  }
  const r51 = run51(NEW50, env);
  check('51 が動く', /^CSV 1件（読めた 1件）/.test(r51), r51);
  const col = sh.column('10(12/2)L3');
  // 12/2 8:00 は CSV の 240 時間目。2行目（day1 8:00）に入る
  check('10(12/2) の2行目（day1 8:00 = 12/2 8:00）に 12/2 8:00 の温度が入る', col[0] === M.csvValue(csvFrom, 240, 14), [col[0], M.csvValue(csvFrom, 240, 14)]);
  check('10(12/2) に入るのは 12/2 8:00 〜 12/3 3:00 の20時間だけ', sh.countFilled('10(12/2)L3') === 20, sh.countFilled('10(12/2)L3'));
  check('12/2 8:00 より前（10号機が空だった時間）は、どの列にも入らない（前の栽培 10(9/21) も514時間のまま）', sh.countFilled('10(9/21)L3') === 514);
  const conf = env.logBook.getSheetByName('温度CSV_確認').rows[2];
  check('確認表：空欄を埋める 20・当てはまる列なし 240', conf[6] === 20 && conf[9] === 240, conf);

  // 参考：変更前の GAS のままだと、古い列に入ってしまう
  run51(OLD50, env0);
  check('参考：変更前だと 12/2 より前の温度が古い列 10(11/22)・10(11/29)・10(12/1) に入る',
    sh0.countFilled('10(11/22)L3') === 168 && sh0.countFilled('10(11/29)L3') > 0 && sh0.countFilled('10(12/1)L3') > 0,
    [sh0.countFilled('10(11/22)L3'), sh0.countFilled('10(11/29)L3'), sh0.countFilled('10(12/1)L3')]);
}

// ───────────────────────────────────────────────
console.log('\n■ 2. 古い列に温度が入っている（14号機：14(11/18) に96時間）');
{
  // 11/22 の朝：サマリーは 14(11/22) に直っている。14(11/22) の列はまだ無い
  const sh = M.tempSheet('郡馬', [
    { h: '8(11/18)L3', temps: 100 },
    { h: '14(11/18)L3', temps: 96 },
    { h: '3-3(11/16)L3', temps: 120 },
    { h: '14(10/5)L3', temps: 129 },
  ]);
  const env = newEnv(sh);
  const sum = [
    ['14(11/22)七河L3', '2026/11/22', ''],
    ['8(11/18)七河L3', '2026/11/18', ''],
    ['3-3(11/16)七河L3', '2026/11/16', ''],
    ['14(10/5)七河L3', '2026/10/05', '2026/11/20'],
  ];
  const r = runDay(NEW50, env, at('2026/11/22 5:36'), sum);
  check('書き換えずに新しい列を足し、理由を結果（ログ）に残す',
    r === '1列追加（14(11/22)L3） / 注意: 14(11/18)L3 の列に温度があるため書き換えず、新しい列 14(11/22)L3 を足した（その列の温度 96時間）', r);
  check('14(11/18) の見出しと温度はそのまま', sh.colOf('14(11/18)L3') > 0 && sh.countFilled('14(11/18)L3') === 96);
  check('14(11/22) は左端（11/18 の列より左）', sh.colOf('14(11/22)L3') === 3, sh.headers());
  check('次の日は「追加なし」（同じ注意を毎日出さない）', runDay(NEW50, env, at('2026/11/23 5:36'), sum) === '追加なし');

  // 近い列に温度があり、離れた列が空：いちばん近い列で決める（離れた空の列は書き換えない）
  const sh2 = M.tempSheet('郡馬', [
    { h: '8(11/10)L3', temps: 30 },
    { h: '8(11/2)L3', temps: 0 },
    { h: '8(8/30)L3', temps: 937 },
  ]);
  const env2 = newEnv(sh2);
  const r2 = runDay(NEW50, env2, at('2026/11/18 5:36'), [
    ['8(11/18)七河L3', '2026/11/18', ''],
    ['8(8/30)七河L3', '2026/08/30', '2026/11/16'],
  ]);
  check('いちばん近い 8(11/10) に温度がある → 新しい列を足す（8(11/2) は書き換えない）',
    /^1列追加（8\(11\/18\)L3） \/ 注意: 8\(11\/10\)L3 の列に温度があるため/.test(r2) && sh2.colOf('8(11/2)L3') > 0, r2);
}

// ───────────────────────────────────────────────
console.log('\n■ 3. 同じ日に2台（10号機は着手日の直し、7号機は新しい号機。3-10 の空の列は 10 と取り違えない）');
{
  const sh = M.tempSheet('郡馬', [
    { h: '3-6(11/30)L3', temps: 22 },
    { h: '3-10(11/29)L3', temps: 0 },   // サマリーに無い空の列（10 とは別の号機）
    { h: '10(11/29)L3', temps: 0 },     // サマリーに無い空の列（10号機の日付が直される前）
    { h: '9(11/29)L3', temps: 88 },
    { h: '3-17(11/25)L3', temps: 136 },
  ]);
  const env = newEnv(sh);
  const sum = [
    ['10(12/1)七河L3', '2026/12/01', ''],
    ['7(12/1)七河L3', '2026/12/01', ''],
    ['3-6(11/30)七河L3', '2026/11/30', ''],
    ['9(11/29)七河L3', '2026/11/29', ''],
    ['3-17(11/25)七河L3', '2026/11/25', ''],
  ];
  const r = runDay(NEW50, env, at('2026/12/01 5:32'), sum);
  check('10 は書き換え、7 は新しく足す', r === '1列書き換え（10(11/29)L3 → 10(12/1)L3） / 1列追加（7(12/1)L3）', r);
  check('3-10(11/29) はそのまま（10 と取り違えない）', sh.colOf('3-10(11/29)L3') > 0);
  check('12/1 の2台は左端に並ぶ（サマリーの順：10 → 7）',
    JSON.stringify(sh.headers().slice(0, 3)) === JSON.stringify(['10(12/1)L3', '7(12/1)L3', '3-6(11/30)L3']), sh.headers());
  check('見出しは左から新しい順のまま', sorted(sh, at('2026/12/01 6:00')), sh.headers());

  // 2台とも新しい号機（本物：南丹 11/30 の 4(11/30)・2-1(11/30)）→ サマリーの順で並ぶ
  const sh2 = M.tempSheet('南丹', [{ h: '3-5(11/27)志摩L3', temps: 26 }, { h: '2-5(11/26)志摩L3', temps: 50 }]);
  const env2 = newEnv(sh2);
  env2.today = at('2026/11/30 5:40');
  env2.books['summary-nantan'] = new M.Spreadsheet([M.summarySheet('南丹', [
    ['4(11/30)七河L3', '2026/11/30', ''],
    ['2-1(11/30)七河L3', '2026/11/30', ''],
    ['3-5(11/27)自社菌床', '2026/11/27', ''],
    ['2-5(11/26)自社菌床', '2026/11/26', ''],
  ], env2.today)]);
  env2.books['summary-gunma'] = new M.Spreadsheet([M.summarySheet('群馬', [], env2.today)]);
  env2.books['summary-inabe'] = new M.Spreadsheet([M.summarySheet('いなべ', [], env2.today)]);
  const g2 = M.load([NEW50], env2);
  const r2 = g2.温度集計表_拠点_(env2.books[M.温度集計表ID], '南丹');
  check('南丹：2台とも足す（本物のログと同じ文）', r2 === '2列追加（4(11/30)L3, 2-1(11/30)L3）', r2);
  check('南丹：サマリーの順で左から 4 → 2-1', JSON.stringify(sh2.headers()) === JSON.stringify(['4(11/30)L3', '2-1(11/30)L3', '3-5(11/27)志摩L3', '2-5(11/26)志摩L3']), sh2.headers());
}

// ───────────────────────────────────────────────
console.log('\n■ 4. 20日より離れた日付（次の栽培）と、サマリーにある列');
{
  const sh = M.tempSheet('郡馬', [
    { h: '3-1(11/3)L3', temps: 176 },
    { h: '8(11/2)L3', temps: 0 },       // サマリーに無い空の列。8(11/23) とは21日離れている
    { h: '13(11/1)L3', temps: 0 },      // サマリーに無い空の列。13(11/21) とはちょうど20日
  ]);
  const env = newEnv(sh);
  const sum = [
    ['8(11/23)七河L3', '2026/11/23', ''],
    ['13(11/21)七河L3', '2026/11/21', ''],
    ['3-1(11/3)七河L3', '2026/11/03', ''],
  ];
  const r = runDay(NEW50, env, at('2026/11/23 5:39'), sum);
  check('21日離れた 8(11/2) は別の栽培とみなして書き換えない（新しい列を足す）', sh.colOf('8(11/2)L3') > 0 && sh.colOf('8(11/23)L3') > 0, sh.headers());
  check('ちょうど20日の 13(11/1) は書き換える', sh.colOf('13(11/1)L3') < 1 && sh.colOf('13(11/21)L3') > 0, sh.headers());
  check('結果の文', r === '1列書き換え（13(11/1)L3 → 13(11/21)L3） / 1列追加（8(11/23)L3）', r);
  check('見出しは左から新しい順のまま', sorted(sh, at('2026/11/23 6:00')), sh.headers());

  // 今の正しい列（サマリーにある列）は、日付が近くても空でも書き換えない
  const sh2 = M.tempSheet('郡馬', [{ h: '6(11/10)L3', temps: 0 }]);
  const env2 = newEnv(sh2);
  const r2 = runDay(NEW50, env2, at('2026/11/25 5:39'), [
    ['6(11/25)七河L3', '2026/11/25', ''],
    ['6(11/10)七河L3', '2026/11/10', '2026/11/24'],
  ]);
  check('サマリーにある 6(11/10) は書き換えず、6(11/25) を足す', r2 === '1列追加（6(11/25)L3）' && sh2.colOf('6(11/10)L3') > 0, r2);

  // 前の年の同じ号機・同じ月日がサマリーにあっても、今年の古い列は書き換えの対象になる
  const sh3 = M.tempSheet('郡馬', [{ h: '10(12/1)L3', temps: 0 }]);
  const env3 = newEnv(sh3);
  const r3 = runDay(NEW50, env3, at('2026/12/02 5:39'), [
    ['10(12/2)七河L3', '2026/12/02', ''],
    ['10(12/1)七河L3', '2025/12/01', '2026/01/30'],   // 前の年
  ]);
  check('前の年の 10(12/1) がサマリーにあっても、今年の 10(12/1) の列は書き換える', r3 === '1列書き換え（10(12/1)L3 → 10(12/2)L3）', r3);
}

// ───────────────────────────────────────────────
console.log('\n■ 5. 変わらないこと');
{
  // 新しい号機だけのときは変更前と同じ結果・同じ並び
  const mk = () => gunmaBase();
  const sum = GUNMA_SUMMARY.concat([['7(12/1)七河L3', '2026/12/01', ''], ['3-6(11/30)七河L3', '2026/11/30', '']]);
  const a = mk(), b = mk();
  const ra = runDay(NEW50, newEnv(a), at('2026/12/01 5:32'), sum);
  const rb = runDay(OLD50, newEnv(b), at('2026/12/01 5:32'), sum);
  check('新しい号機だけなら、変更前と結果の文が同じ', ra === rb, [ra, rb]);
  check('新しい号機だけなら、変更前と見出しの並びが同じ', JSON.stringify(a.headers()) === JSON.stringify(b.headers()), [a.headers(), b.headers()]);
  check('書式は隣の列から写す（変更前と同じ）', JSON.stringify(a.ops) === JSON.stringify(b.ops), [a.ops, b.ops]);
  // 51 が使う関数は同じ動き
  const g = M.load([NEW50], { books: {}, today: at('2026/12/03 6:00') });
  const s = M.tempSheet('郡馬', [{ h: '46(10/28)L3', temps: 0 }, { h: 'メモ', temps: 0 }, { h: '10(12/2)L3', temps: 0 }]);
  check('温度集計表_見出し_ は変わらない', JSON.stringify(g.温度集計表_見出し_(s)) === JSON.stringify([{ キー: '46(10/28)', 列: 3 }, { キー: '10(12/2)', 列: 5 }]), g.温度集計表_見出し_(s));
  const dd = g.温度集計表_見出し日付_('3-3(12/28)', new Date(2026, 0, 5));
  check('温度集計表_見出し日付_ は変わらない（1月に12月の列 → 前の年）', dd.getFullYear() === 2025 && dd.getMonth() === 11 && dd.getDate() === 28);
}

console.log('\n' + ok + ' OK / ' + ng + ' NG');
process.exit(ng ? 1 : 0);
