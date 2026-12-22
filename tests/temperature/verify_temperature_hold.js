// ファーム温度集計表：問題のある号機を保留してアラートを出す（gas/data-platform/live/ の 50・51・52・53）の検証
// 実行: node tests/temperature/verify_temperature_hold.js
process.env.TZ = 'Asia/Tokyo';
'use strict';
const path = require('path');
const M = require('./mock');

const LIVE = path.join(__dirname, '..', '..', 'gas', 'data-platform', 'live');
const FILES = ['50_温度集計表.js', '51_温度CSV取込.js', '52_温度CSV_ボタン.js', '53_温度集計表_保留.js'].map(f => path.join(LIVE, f));

let ok = 0, ng = 0;
function check(name, cond, detail) {
  if (cond) { ok++; console.log('  OK  ' + name); }
  else { ng++; console.log('  NG  ' + name + (detail !== undefined ? '\n        → ' + JSON.stringify(detail) : '')); }
}
function at(s) { const m = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2}) (\d{1,2}):(\d{2})$/); return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]); }
const RED = '#f4c7c3', YELLOW = '#fff2cc';

// 温度集計表（郡馬・いなべ・南丹・取込）と、号機別サマリー・_自動実行ログ をそろえた環境
// 「取込」タブには今の中身の代わりに A1・A2 に文字を置く（消さない・動かさないことを確かめる）
function newEnv(gunmaCols) {
  const 取込 = new M.Sheet('取込', [['温度CSV の取込ページ', '', ''], ['https://script.google.com/macros/s/xxx/exec', '', '']], 30);
  取込.strict = true;   // 3列しかない（一覧を書く前に列を足す必要がある）
  const env = {
    books: {
      [M.温度集計表ID]: new M.Spreadsheet([M.tempSheet('郡馬', gunmaCols), M.tempSheet('いなべ', []), M.tempSheet('南丹', []), 取込]),
    },
    logBook: new M.Spreadsheet([new M.Sheet('ログ', [['']], 1)]),
    props: {},
  };
  env.logBook.strictSize = true;   // 新しいタブは 1000行・26列（温度集計表は 2002行あるので、控えは行を足さないと書けない）
  env.books._log = env.logBook;   // 日付を今日のスクリプトの Date にそろえるため
  return env;
}
function gunma(env) { return env.books[M.温度集計表ID].getSheetByName('郡馬'); }
function torikomi(env) { return env.books[M.温度集計表ID].getSheetByName('取込'); }
function ledger(env) { const s = env.logBook.getSheetByName('温度集計表_保留'); return s ? s.rows.filter((r, i) => i > 0 && r[0] !== '') : []; }
// サマリーを入れて GAS を読み込む
function boot(env, today, gunmaSummary) {
  env.today = today;
  env.books['summary-gunma'] = new M.Spreadsheet([M.summarySheet('群馬', gunmaSummary, today)]);
  env.books['summary-inabe'] = new M.Spreadsheet([M.summarySheet('いなべ', [], today)]);
  env.books['summary-nantan'] = new M.Spreadsheet([M.summarySheet('南丹', [], today)]);
  return M.load(FILES, env);
}
function mail(env, date, name, from, hours, base) {
  env.mails = [{ date, files: [{ name, text: M.goveeCsv(from, hours, 0, base) }] }];
}
function confRow(env) { return env.logBook.getSheetByName('温度CSV_確認').rows[2]; }
function keyOf(row) { return [row[0], row[1], String(row[2]).charAt(0), row[7]].join('|'); }

// ───────────────────────────────────────────────
console.log('\n■ 1. 栽培中・終了の判定（号機別サマリーの H列「栽培終了月」）');
{
  const env = newEnv([]);
  const g = boot(env, at('2026/12/22 6:00'), [
    ['1(12/1)七河L3', '2026/12/01', '2026/12/20'],                 // H = 日付（2026/12）→ 終了
    ['2(11/20)七河L3', '2026/11/20', '2026/12/10', '2026/12'],     // H = 文字「2026/12」→ 終了
    ['3(11/10)七河L3', '2026/11/10', '2026/12/05', ''],            // D に日付があっても H が空 → 栽培中
    ['4(12/5)自社菌床', '2026/12/05', ''],                          // H 空 → 栽培中
  ]);
  const S = g.温度集計表_サマリー_('群馬');
  const by = k => S.find(c => c.キー === k);
  check('H に日付 → 終了・終了日は D の日付（12/20）', !by('1(12/1)').栽培中 && by('1(12/1)').終了日.getDate() === 20, by('1(12/1)'));
  check('H に「2026/12」の文字 → 終了', !by('2(11/20)').栽培中 && by('2(11/20)').終了日.getDate() === 10);
  check('H が空なら D に過去の日付があっても栽培中（D は見ない）', by('3(11/10)').栽培中 && by('3(11/10)').終了日 === null);
  check('H が空 → 栽培中', by('4(12/5)').栽培中);
  check('見出しのロット：七河L3 → L3、自社菌床 → 志摩L3', by('1(12/1)').見出し === '1(12/1)L3' && by('4(12/5)').見出し === '4(12/5)志摩L3');

  const s2 = M.summarySheet('群馬', [], env.today);
  s2.rows[2][7] = '終了月';
  env.books['summary-gunma'] = new M.Spreadsheet([s2]);
  let err = '';
  try { g.温度集計表_サマリー_('群馬'); } catch (e) { err = e.message; }
  check('「栽培終了月」の見出しが無ければ止める（理由の文）', /栽培終了月/.test(err), err);
}

// ───────────────────────────────────────────────
console.log('\n■ 2. パターン A（投入日の直しで、元の列に温度あり）：今回の群馬 3-5 の1日目（12/15 → 12/17）・上へずらす');
{
  // 3-5(12/15) に 12/15 8:00 から60時間（12/17 19:00 まで）入っている。工程表が 12/17 に直されてサマリーは 3-5(12/17) だけ
  const env = newEnv([
    { h: '3-5(12/15)L3', temps: 60 },
    { h: '9(11/29)L3', temps: 300 },
    { h: '3-5(10/20)L3', temps: 400 },
  ]);
  const sh = gunma(env);
  sh.meta[0][sh.colOf('3-5(12/15)L3') - 1] = { bg: '#d9ead3', note: '元のメモ' };   // 元の色とメモ（戻ることを確かめる）
  const before = sh.column('3-5(12/15)L3').slice();
  const SUM = [
    ['7(12/17)七河L3', '2026/12/17', ''],          // 同じ日の新しい投入（これは今までどおり足す）
    ['3-5(12/17)七河L3', '2026/12/17', ''],
    ['9(11/29)七河L3', '2026/11/29', ''],
    ['3-5(10/20)七河L3', '2026/10/20', '2026/12/12'],
  ];
  let g = boot(env, at('2026/12/17 5:40'), SUM);
  const r = g.温度集計表_号機追加();
  check('結果：7 は足し、3-5 は保留（A）', /群馬: 1列追加（7\(12\/17\)L3） \/ 保留 3-5（A）/.test(r), r);
  check('3-5 は何も変えない（12/17 の列を足さない・12/15 の見出しと温度はそのまま）',
    sh.colOf('3-5(12/17)L3') < 1 && JSON.stringify(sh.column('3-5(12/15)L3')) === JSON.stringify(before), sh.headers());
  const L = ledger(env);
  check('保留の台帳：群馬・3-5・A・保留中・見つけた日 12/17', L.length === 1 && L[0][0] === '群馬' && L[0][1] === '3-5' && /^A /.test(L[0][2]) && L[0][5] === '保留中' && L[0][4].getDate() === 17, L);
  check('内容：前と後の日付、ずらす日数・時間数、控えに写す時間数',
    /3-5\(12\/15\)L3 → 3-5\(12\/17\)L3/.test(L[0][3]) && /2日（48時間）上へ/.test(L[0][3]) && /温度 60時間/.test(L[0][3]) && /12\/17 8:00）より前の 48時間は控え/.test(L[0][3]), L[0][3]);
  check('見出しのセル 3-5(12/15)L3 が赤・メモに理由と「取込ページで OK／キャンセルを選んでください」',
    sh.headerBg('3-5(12/15)L3') === RED && /^【保留】A /.test(sh.headerNote('3-5(12/15)L3')) && /取込ページで OK／キャンセルを選んでください/.test(sh.headerNote('3-5(12/15)L3')), [sh.headerBg('3-5(12/15)L3'), sh.headerNote('3-5(12/15)L3')]);
  const T = torikomi(env);
  check('「取込」タブ：今の中身（A1・A2）はそのまま', T.rows[0][0] === '温度CSV の取込ページ' && /^https/.test(T.rows[1][0]));
  check('「取込」タブ：一覧は今の中身の右（C列）の1行目から。見出し・行（拠点・号機・パターン・内容・見つけた日）',
    /^保留・確認の一覧（保留 1件・確認だけ 0件。最終確認 12\/17 5:40）$/.test(T.rows[0][2]) && T.rows[1].slice(2, 8).join(',') === '拠点,号機,パターン,内容,見つけた日,扱い' &&
    T.rows[2][2] === '群馬' && T.rows[2][3] === '3-5' && /^A /.test(T.rows[2][4]) && T.rows[2][6] === '12/17' && /取込ページで OK／キャンセル/.test(T.rows[2][7]), T.rows.slice(0, 3));
  check('「取込」タブ：保留の行は赤い背景', T.meta[2][2].bg === RED);

  // 次の朝も同じ形なら、行を増やさず「見つけた日」もそのまま
  g = boot(env, at('2026/12/18 5:40'), SUM);
  g.温度集計表_号機追加();
  check('次の朝：台帳は1行のまま・見つけた日は 12/17 のまま', ledger(env).length === 1 && ledger(env)[0][4].getDate() === 17, ledger(env));

  // 51：保留中の号機には入れない
  mail(env, at('2026/12/18 4:00'), '群馬　3-5 ダイキン_export_202612180400.csv', at('2026/12/15 8:00'), 70, 14);
  const r51 = g.温度CSV_取込();
  check('51：保留中の 3-5 には入れない（メモに理由）', /保留中（パターンA）/.test(confRow(env)[10]) && confRow(env)[6] === 0, confRow(env));
  check('51：3-5(12/15) の温度はそのまま', JSON.stringify(sh.column('3-5(12/15)L3')) === JSON.stringify(before));
  check('51：取込のたびに「取込」タブの一覧を書き直す（最終確認の時刻）', /最終確認 12\/18 5:40/.test(T.rows[0][2]), T.rows[0][2]);

  // 取込ページ：開いたときから一覧と OK／キャンセルが見える
  const page = g.doGet({ parameter: {} }).getContent();
  check('取込ページ：一覧に 3-5 の内容と OK／キャンセル、「決めて取り込む」は選ぶまで押せない',
    /3-5\(12\/15\)L3 → 3-5\(12\/17\)L3/.test(page) && /value="ok" data-key="群馬\|3-5\|A\|3-5\(12\/15\)L3"/.test(page) && /value="cancel"/.test(page) && /onclick="decide\(\)" disabled>▶ 決めて取り込む/.test(page));
  // メニュー（?run=1）：保留を処理せずに取り込み、件数を足す
  const menu = g.doGet({ parameter: { run: '1' } }).getContent();
  check('メニュー（?run=1）：保留は処理せずに取り込み「保留が1件あります。取込ページで確かめてください」',
    /^OK:/.test(menu) && /保留が1件あります。取込ページで確かめてください/.test(menu) && sh.colOf('3-5(12/15)L3') > 0, menu);

  // キャンセル：保留のまま
  const key = keyOf(ledger(env)[0]);
  const rc = g.tempCsvDecideRun([{ キー: key, ok: false }]);
  check('キャンセル：状態「キャンセル」で保留のまま（列・色はそのまま）',
    ledger(env)[0][5] === 'キャンセル' && /キャンセル（保留のまま）/.test(rc) && sh.headerBg('3-5(12/15)L3') === RED && sh.colOf('3-5(12/17)L3') < 1, [ledger(env)[0], rc]);
  check('キャンセルのあとも 51 は入れない', /保留中（パターンA）/.test(confRow(env)[10]), confRow(env));
  g = boot(env, at('2026/12/18 9:00'), SUM);
  check('キャンセルしたものもページでもう一度選べる', /前にキャンセル済み/.test(g.doGet({ parameter: {} }).getContent()));

  // OK：見出しを 12/17 に直し、温度を48時間上へ。はみ出した48時間は控えへ
  const ro = g.tempCsvDecideRun([{ キー: key, ok: true }]);
  check('OK：見出しが 3-5(12/17)L3 に変わる（3-5(12/15)L3 は無い）', sh.colOf('3-5(12/17)L3') > 0 && sh.colOf('3-5(12/15)L3') < 1, sh.headers());
  check('OK：左から新しい順の位置（7(12/17) の隣、9(11/29) より左）', sh.colOf('3-5(12/17)L3') < sh.colOf('9(11/29)L3'), sh.headers());
  const col = sh.column('3-5(12/17)L3');
  check('OK：12/17 8:00 の行（2行目）に、もとの 12/17 8:00 の値（49行目＝ 48時間あと）が入る', col[0] === before[48], [col[0], before[48]]);
  check('OK：もとの12時間（12/17 8:00〜19:00）が上に来る＋ 51 が CSV で続きを埋める（手入力分は上書きしない）',
    col.slice(0, 12).every((v, i) => v === before[48 + i]), col.slice(0, 14));
  const 控 = env.logBook.getSheets().find(s => /^温度集計表_控え_\d{4}_\d{4}$/.test(s.name));
  const 控h = 控 ? 控.rows[0] : [];
  check('OK：直す前に 3-5 の列を控えのタブに写す（A・B列＝ day・時間、3-5 の2本の列）',
    !!控 && 控h[0] === '（タブ・列）' && 控h.filter(h => /^郡馬 \d+列目 3-5\(/.test(h)).length === 2 && 控.rows[2][0] === 'day1', 控h);
  const 外i = 控h.findIndex(h => /はみ出した分/.test(h));
  check('OK：新しい開始より前の48時間は消さずに控えへ（元の行のまま）',
    外i > 0 && 控.rows.slice(2, 50).every((r, i) => r[外i] === before[i]) && 控.rows[50][外i] === '', 外i);
  check('OK：台帳は「OK済み」・見出しの色とメモは元に戻る', ledger(env)[0][5] === 'OK済み' && sh.headerBg('3-5(12/17)L3') === '#d9ead3' && sh.headerNote('3-5(12/17)L3') === '元のメモ',
    [ledger(env)[0][5], sh.headerBg('3-5(12/17)L3'), sh.headerNote('3-5(12/17)L3')]);
  check('OK：結果の文', /3-5\(12\/15\)L3 → 3-5\(12\/17\)L3。温度を48時間上へずらした（はみ出した 48時間は控え/.test(ro) && /取込：CSV 1件/.test(ro), ro);
  check('OK のあと：「取込」タブは「保留・確認なし」', /^保留・確認なし（最終確認 12\/18 9:00）$/.test(T.rows[0][2]) && T.rows[1][2] === '' && T.rows[2][2] === '', T.rows.slice(0, 3).map(r => r[2]));
  check('OK のあと：取込ページは「▶ 取り込む」（OK／キャンセルなし）', !/type="radio"/.test(g.doGet({ parameter: {} }).getContent()) && /onclick="go\(\)">▶ 取り込む/.test(g.doGet({ parameter: {} }).getContent()));
  check('ログ（_自動実行ログ の記録）に決めた結果を残す', g.__logs.some(l => /取込ページで決めて取り込む/.test(l)), g.__logs);
}

// ───────────────────────────────────────────────
console.log('\n■ 3. パターン A：下へずらす（新しい日付が早い）・空いた行を CSV で取り込み直す');
{
  const env = newEnv([{ h: '8(12/10)L3', temps: 100 }]);
  const sh = gunma(env);
  const before = sh.column('8(12/10)L3').slice();
  const SUM = [['8(12/8)七河L3', '2026/12/08', '']];
  let g = boot(env, at('2026/12/16 5:40'), SUM);
  g.温度集計表_号機追加();
  const L = ledger(env);
  check('保留（A）・内容「2日（48時間）下へ」「空く 48時間…取り込み直して埋める」', /^A /.test(L[0][2]) && /2日（48時間）下へ/.test(L[0][3]) && /空く 48時間（12\/8 8:00〜）は CSV を14日分取り込み直して埋める/.test(L[0][3]), L[0][3]);
  // CSV は 12/9 8:00 から（12/8 8:00〜12/9 7:00 が無い）
  mail(env, at('2026/12/16 9:00'), '群馬　8(日立)_export_202612160900.csv', at('2026/12/9 8:00'), 30, 13);
  g = boot(env, at('2026/12/16 9:10'), SUM);
  const ro = g.tempCsvDecideRun([{ キー: keyOf(ledger(env)[0]), ok: true }]);
  const col = sh.column('8(12/8)L3');
  check('見出しが 8(12/8)L3 に変わる', sh.colOf('8(12/8)L3') > 0 && sh.colOf('8(12/10)L3') < 1);
  check('元の温度は48時間下へ（12/10 8:00 の値は50行目）', col.slice(48, 148).every((v, i) => v === before[i]), [col[48], before[0]]);
  check('12/9 8:00〜12/10 7:00（24〜47時間目）は CSV で埋まる', col.slice(24, 48).every((v, i) => v === M.csvValue(null, i, 13)), col.slice(24, 48));
  check('12/8 8:00〜12/9 7:00 は空のまま（CSV に無い）', col.slice(0, 24).every(v => v === ''));
  check('結果に「CSV に 12/8〜12/9 が無い。正しい開始日時でエクスポートし直してください」',
    /群馬 8：CSV に 12\/8〜12\/9 が無い。正しい開始日時でエクスポートし直してください/.test(ro) && /CSV 14日分を取り込み直した/.test(ro), ro);
  check('はみ出しは無いので控えは 8 の列だけ', env.logBook.getSheets().filter(s => /^温度集計表_控え_/.test(s.name)).every(s => !s.rows[0].some(h => /はみ出した分/.test(h))));
}

// ───────────────────────────────────────────────
console.log('\n■ 4. パターン B（直しの取り消し）：今回の群馬 3-5 の形（12/15 に48時間、12/17 の列に続き）');
{
  // 12/15 8:00〜12/17 7:00 の48時間は 3-5(12/15)、12/17 8:00 からの続き 100時間は余った列 3-5(12/17)。サマリーは 3-5(12/15) に戻った
  const env = newEnv([
    { h: '3-5(12/17)L3', temps: 100 },
    { h: '3-5(12/15)L3', temps: 48 },
    { h: '9(11/29)L3', temps: 300 },
  ]);
  const sh = gunma(env);
  sh.rows[1 + 50][sh.colOf('3-5(12/15)L3') - 1] = 99.9;   // 12/17 10:00 に手で入れた違う値（上書きしない）
  const extra = sh.column('3-5(12/17)L3').slice();
  const main0 = sh.column('3-5(12/15)L3').slice();
  const SUM = [['3-5(12/15)七河L3', '2026/12/15', ''], ['9(11/29)七河L3', '2026/11/29', '']];
  let g = boot(env, at('2026/12/22 5:40'), SUM);
  const r = g.温度集計表_号機追加();
  check('保留（B）・列は変えない', /保留 3-5（B）/.test(r) && sh.colOf('3-5(12/17)L3') > 0 && sh.countFilled('3-5(12/15)L3') === 49, r);
  const L = ledger(env);
  check('内容：余った列・移す先・何時間あとの行・移す時間数・食い違い',
    /余った列 3-5\(12\/17\)L3（サマリーに無い）の温度を、サマリーの列 3-5\(12\/15\)L3 の 48時間あとの行へ/.test(L[0][3]) && /移す 99時間/.test(L[0][3]) && /食い違い 1時間/.test(L[0][3]), L[0][3]);
  check('見出しのセル：余った列と元の列の両方が赤・メモ付き', sh.headerBg('3-5(12/17)L3') === RED && sh.headerBg('3-5(12/15)L3') === RED && /^【保留】B /.test(sh.headerNote('3-5(12/17)L3')));

  // 51：余った列（サマリーに無い）にも、保留中の号機にも入れない
  mail(env, at('2026/12/22 5:00'), '群馬　3-5 ダイキン_export_202612220500.csv', at('2026/12/15 8:00'), 160, 14);
  g.温度CSV_取込();
  check('51：保留中の 3-5 には入れない（余った列の温度は100時間のまま）', sh.countFilled('3-5(12/17)L3') === 100 && confRow(env)[6] === 0, confRow(env));

  const ro = g.tempCsvDecideRun([{ キー: keyOf(ledger(env)[0]), ok: true }]);
  const col = sh.column('3-5(12/15)L3');
  check('OK：余った列 3-5(12/17)L3 は消える', sh.colOf('3-5(12/17)L3') < 1, sh.headers());
  check('OK：12/15 の元の48時間はそのまま', col.slice(0, 48).every((v, i) => v === main0[i]));
  check('OK：余った列の r 時間目が 3-5(12/15) の r＋48 時間目に入る（実際の時刻が同じ行）',
    col.slice(48, 148).every((v, i) => i === 2 ? v === 99.9 : v === extra[i]), col.slice(48, 54));
  check('OK：食い違い（12/17 10:00）は上書きしない', col[50] === 99.9);
  const 控 = env.logBook.getSheets().find(s => /^温度集計表_控え_/.test(s.name));
  const di = 控.rows[0].findIndex(h => /食い違いのため移さなかった/.test(h));
  check('OK：食い違いの値は控えに写す（3-5(12/15) の行＝52行目に余った列の値）', di > 0 && 控.rows[1 + 51][di] === extra[2], di > 0 ? 控.rows[1 + 51][di] : 控.rows[0]);
  check('OK：控えに 3-5 の2本の列（移す前）を写す', 控.rows[0].filter(h => /^郡馬 \d+列目 3-5\(/.test(h)).length === 2, 控.rows[0]);
  check('OK：結果の文（移した時間数・列を消した・食い違い）', /3-5\(12\/17\)L3 の温度 99時間を 3-5\(12\/15\)L3 の空欄へ移し、3-5\(12\/17\)L3 の列を消した（食い違い・表の外 1時間は上書きせず/.test(ro), ro);
  check('OK：元の列の色とメモは戻る・台帳は OK済み', sh.headerBg('3-5(12/15)L3') === '#ffffff' && sh.headerNote('3-5(12/15)L3') === '' && ledger(env)[0][5] === 'OK済み');
  check('OK のあとの取込：3-5(12/15) の空欄を CSV で埋める（12/21 15:00 まで）', sh.countFilled('3-5(12/15)L3') === 160, sh.countFilled('3-5(12/15)L3'));
}

// ───────────────────────────────────────────────
console.log('\n■ 5. パターン C（近すぎるダブり）：前のサイクルが栽培中なのに新しい投入');
{
  const env = newEnv([{ h: '6(12/1)L3', temps: 400 }]);
  const sh = gunma(env);
  const SUM = [['6(12/18)七河L3', '2026/12/18', ''], ['6(12/1)七河L3', '2026/12/01', '2026/12/17', '']];   // 6(12/1) は H が空
  let g = boot(env, at('2026/12/19 5:40'), SUM);
  const r = g.温度集計表_号機追加();
  check('新しい列 6(12/18) は足さない・保留（C）', sh.colOf('6(12/18)L3') < 1 && /保留 6（C）/.test(r), r);
  check('内容：前のサイクル・新しい投入・何日あと', /前のサイクル 6\(12\/1\)七河L3（12\/1〜）が栽培中/.test(ledger(env)[0][3]) && /17日あと/.test(ledger(env)[0][3]), ledger(env)[0][3]);
  check('C は見出しの色を付けない（保留している列が無い）', sh.headerBg('6(12/1)L3') === '#ffffff');
  mail(env, at('2026/12/19 5:00'), '群馬　6(日立)_export_202612190500.csv', at('2026/12/1 8:00'), 430, 15);
  g.温度CSV_取込();
  check('51：保留中の 6 には入れない（12/18 以降の温度が 6(12/1) に入らない）', sh.countFilled('6(12/1)L3') === 400 && /保留中（パターンC）/.test(confRow(env)[10]));
  const ro = g.tempCsvDecideRun([{ キー: keyOf(ledger(env)[0]), ok: true }]);
  check('OK：新しい列 6(12/18)L3 を左（6(12/1) より左）に足す', sh.colOf('6(12/18)L3') > 0 && sh.colOf('6(12/18)L3') < sh.colOf('6(12/1)L3') && /新しい列 6\(12\/18\)L3 を足した/.test(ro), [sh.headers(), ro]);
  check('OK のあとの取込：12/18 8:00〜12/19 5:00 の22時間は新しい列、それより前（12/18 0:00〜7:00 の8時間）は 6(12/1)',
    sh.countFilled('6(12/18)L3') === 22 && sh.column('6(12/18)L3')[0] !== '' && sh.countFilled('6(12/1)L3') === 408, [sh.countFilled('6(12/18)L3'), sh.countFilled('6(12/1)L3')]);
}

// ───────────────────────────────────────────────
console.log('\n■ 6. パターン D（列があるのにサマリーに近いサイクルが無い）・E（終了の入れ忘れ）：確認だけ');
{
  const env = newEnv([
    { h: '11(12/5)L3', temps: 50 },     // サマリーに 11 の近いサイクルが無い → D
    { h: '11(11/1)L3', temps: 700 },    // サマリーにある前のサイクル（34日前・終了）
    { h: '12(9/1)L3', temps: 100 },     // 2026-10-01 より前 → 見ない
    { h: '2(9/10)L3', temps: 200 },
  ]);
  const sh = gunma(env);
  sh.meta[0][sh.colOf('11(12/5)L3') - 1] = { bg: '#cfe2f3', note: '' };
  const SUM = [['11(11/1)七河L3', '2026/11/01', '2026/11/30'], ['2(9/10)七河L3', '2026/09/10', '']];   // 2(9/10) は H が空のまま103日
  let g = boot(env, at('2026/12/22 5:40'), SUM);
  const r = g.温度集計表_号機追加();
  check('D・E は保留しない（結果は「確認 2件」）', /群馬: 確認 2件 \/ 南丹/.test(r) && !/保留/.test(r.split(' / 一覧')[0]), r);
  const L = ledger(env);
  const D = L.find(x => /^D /.test(x[2])), E = L.find(x => /^E /.test(x[2]));
  check('D：11(12/5)L3・確認だけ', D && D[1] === '11' && D[5] === '確認だけ' && /11\(12\/5\)L3 の列があるが、号機別サマリーに 11 の近い日付（20日以内）のサイクルが無い/.test(D[3]), D);
  check('D：2026-10-01 より前の列 12(9/1) は見ない', !L.some(x => x[7] === '12(9/1)L3'));
  check('E：2(9/10)七河L3・103日・確認だけ', E && E[5] === '確認だけ' && /2\(9\/10\)七河L3：栽培開始日（9\/10）から103日たつが、栽培終了月が空/.test(E[3]), E);
  check('D の見出しのセルは黄色・メモ【確認】', sh.headerBg('11(12/5)L3') === YELLOW && /^【確認】D /.test(sh.headerNote('11(12/5)L3')));
  check('E は号機別サマリーを書き換えない', env.books['summary-gunma'].getSheetByName('号機別サマリー').rows.find(x => x[5] === '2(9/10)七河L3')[7] === '');
  const T = torikomi(env);
  check('「取込」タブ：確認だけの行（黄色）', T.rows.slice(2, 4).every(row => row[7] === '確認だけ') && T.meta[2][2].bg === YELLOW, T.rows.slice(0, 4).map(x => x.slice(2)));
  const page = g.doGet({ parameter: {} }).getContent();
  check('取込ページ：D・E は「確認だけ」と出し、OK／キャンセルは出さない・ボタンは「▶ 取り込む」',
    (page.match(/<td>確認だけ<\/td>/g) || []).length === 2 && !/type="radio"/.test(page) && /▶ 取り込む/.test(page));
  mail(env, at('2026/12/22 5:00'), '群馬　11(日立)_export_202612220500.csv', at('2026/12/5 8:00'), 60, 15);
  g.温度CSV_取込();
  check('51：サマリーに無い列 11(12/5) には入れない（11(11/1) は終わっているので「当てはまる列なし」60）', sh.countFilled('11(12/5)L3') === 50 && sh.countFilled('11(11/1)L3') === 700 && confRow(env)[9] === 60, confRow(env));
  env.books[M.温度集計表ID].sheets[0] = M.tempSheet('郡馬', [{ h: '13(12/5)L3', temps: 0 }]);
  boot(env, at('2026/12/22 5:50'), SUM);
  mail(env, at('2026/12/22 5:00'), '群馬　13(日立)_export_202612220500.csv', at('2026/12/5 8:00'), 60, 15);
  M.load(FILES, env).温度CSV_取込();
  check('51：号機のサマリーにある列が1本も無いときは「…サマリーにあるサイクルの列がない」', /号機「13」の、号機別サマリーにあるサイクルの列がない/.test(confRow(env)[10]) && env.books[M.温度集計表ID].sheets[0].countFilled('13(12/5)L3') === 0, confRow(env));
  env.books[M.温度集計表ID].sheets[0] = sh;

  // 工程表が直って 11(12/5) がサマリーに入った → D は解消、色は元へ
  g = boot(env, at('2026/12/23 5:40'), [['11(12/5)七河L3', '2026/12/05', '']].concat(SUM));
  g.温度集計表_号機追加();
  const D2 = ledger(env).find(x => /^D /.test(x[2]));
  check('D が解消：台帳は「解消」・見出しの色は元の色（#cfe2f3）・メモは空', D2[5] === '解消' && sh.headerBg('11(12/5)L3') === '#cfe2f3' && sh.headerNote('11(12/5)L3') === '', [D2, sh.headerBg('11(12/5)L3')]);
  check('「取込」タブ：E だけ残る（行が減った分は消える）', torikomi(env).rows[2][4].charAt(0) === 'E' && torikomi(env).rows[3][2] === '', torikomi(env).rows.slice(0, 4).map(x => x.slice(2, 5)));
}

// ───────────────────────────────────────────────
console.log('\n■ 7. 51：入れるのはサマリーにあるサイクルの列だけ・終わりは H列で決める');
{
  const env = newEnv([
    { h: '5(12/1)L3', temps: 0 },      // 終了（H あり、D = 12/10）
    { h: '4(12/1)L3', temps: 0 },      // H が空（D は 12/5 でも栽培中）
  ]);
  const sh = gunma(env);
  const g = boot(env, at('2026/12/22 5:40'), [
    ['5(12/1)七河L3', '2026/12/01', '2026/12/10'],
    ['4(12/1)七河L3', '2026/12/01', '2026/12/05', ''],
  ]);
  env.mails = [{ date: at('2026/12/22 5:00'), files: [
    { name: '群馬　5(日立)_export_202612220500.csv', text: M.goveeCsv(at('2026/12/1 8:00'), 400, 0, 15) },
    { name: '群馬　4(日立)_export_202612220500.csv', text: M.goveeCsv(at('2026/12/1 8:00'), 400, 0, 15) },
  ] }];
  g.温度CSV_取込();
  check('終了（H あり）：12/1 8:00 〜 12/10 23:00 の 232時間だけ（翌日0時まで）', sh.countFilled('5(12/1)L3') === 232, sh.countFilled('5(12/1)L3'));
  check('H が空：D の日付（12/5）で止めず、400時間全部', sh.countFilled('4(12/1)L3') === 400, sh.countFilled('4(12/1)L3'));
  check('手入力・入っている値は上書きしない（2回目は埋めるセル 0）', /空欄を埋める 0セル/.test(g.温度CSV_取込()));
}

// ───────────────────────────────────────────────
console.log('\n■ 8. 問題のない更新は今までどおり（新しい投入を足す・温度が空の列の見出しを書き換える）');
{
  const env = newEnv([
    { h: '10(11/29)L3', temps: 0 },
    { h: '9(11/29)L3', temps: 88 },
    { h: '10(9/21)L3', temps: 514 },
  ]);
  const sh = gunma(env);
  const g = boot(env, at('2026/12/01 5:32'), [
    ['10(12/1)七河L3', '2026/12/01', ''],
    ['7(12/1)七河L3', '2026/12/01', ''],
    ['9(11/29)七河L3', '2026/11/29', ''],
    ['10(9/21)七河L3', '2026/09/21', '2026/11/19'],
  ]);
  const r = g.温度集計表_号機追加();
  check('10 は書き換え、7 は足す（前と同じ結果の文）', /^いなべ: 追加なし \/ 群馬: 1列書き換え（10\(11\/29\)L3 → 10\(12\/1\)L3） \/ 1列追加（7\(12\/1\)L3） \/ 南丹: 追加なし \/ 一覧: 保留・確認なし$/.test(r), r);
  check('並び：10(12/1)・7(12/1)・9(11/29)・10(9/21)', JSON.stringify(sh.headers()) === JSON.stringify(['10(12/1)L3', '7(12/1)L3', '9(11/29)L3', '10(9/21)L3']), sh.headers());
  check('保留の台帳は空・「取込」タブは「保留・確認なし（最終確認 12/1 5:32）」', ledger(env).length === 0 && torikomi(env).rows[0][2] === '保留・確認なし（最終確認 12/1 5:32）', torikomi(env).rows[0]);
  check('同じ号機に保留があるときは、ほかの更新もしない（A の号機の書き換えをしない）', (() => {
    const e2 = newEnv([{ h: '3(12/3)L3', temps: 10 }, { h: '3(12/1)L3', temps: 0 }]);
    const g2 = boot(e2, at('2026/12/05 5:40'), [['3(12/5)七河L3', '2026/12/05', '']]);
    const r2 = g2.温度集計表_号機追加();
    return /保留 3（A）/.test(r2) && gunma(e2).colOf('3(12/1)L3') > 0 && gunma(e2).colOf('3(12/5)L3') < 1;
  })());
}

console.log('\n' + ok + ' OK / ' + ng + ' NG');
process.exit(ng ? 1 : 0);
