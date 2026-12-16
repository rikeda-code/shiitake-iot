// gas/kintai-actual/live/コード.js：新しい月度のタブ（JD_YYYYMM）を作る場所の検証
//   ① 前の月度のタブ（期間一覧の gid で探す）のすぐ左
//   ② 無ければ、期間一覧にある JD_ タブのうち、いちばん新しい月度のタブのすぐ左
//   ③ JD_ タブが1つも無ければ、期間一覧のタブ（「勤怠実績」）のすぐ右
//   今あるタブは動かさない。場所が変わっても取込み・集計の結果は変わらない
// 実行：node tests/kintai-actual/verify_kintai_actual_tab_position.js
const { makeEnv, makeCsv, PEOPLE, jst } = require('./mock');

let ok = 0;
let ng = 0;
function check(label, cond, detail) {
  if (cond) { ok++; } else { ng++; console.log('NG: ' + label + (detail !== undefined ? '　→ ' + JSON.stringify(detail) : '')); }
}
const PERIOD_GID = 1128608268;
const normal = () => ({ in: '9:00', out: '17:30', hours: '7.50' });
const order = (env) => env.db.getSheets().map((s) => s.getName());
const ids = (env) => env.db.getSheets().map((s) => s.getSheetId());
const periodRows = (env) => env.db.getSheets().find((s) => s.getSheetId() === PERIOD_GID).rows();
function tabRows(sheet) {
  if (!sheet) return [];
  const v = sheet.rows();
  const h = v[0];
  return v.slice(1).filter((r) => r.some((x) => x !== '')).map((r) => { const o = {}; h.forEach((k, i) => { o[k] = r[i]; }); return o; });
}
const RANGE = { '202609': ['2026-09-11', '2026-10-10'], '202610': ['2026-10-11', '2026-11-10'], '202611': ['2026-11-11', '2026-12-10'] };

/**
 * DB共有_勤怠実績_データ のタブを、実際の並び（2026-12-16 に読んだ形）のように作り直す。
 * tabs：左から順に { name, id, reg }。reg があれば期間一覧にその名前で載せる（reg が文字ならその名前で載せる）
 */
function layout(env, tabs) {
  const db = env.db;
  db.sheets = [];
  const lines = [['タブ名', '開始日', '終了日', 'gid']];
  tabs.forEach((t) => {
    if (t.id === PERIOD_GID) return;
    if (t.reg) {
      const name = typeof t.reg === 'string' ? t.reg : t.name;
      const key = name.slice(3);
      lines.push([name, RANGE[key][0], RANGE[key][1], String(t.id)]);
    }
  });
  tabs.forEach((t) => {
    if (t.id === PERIOD_GID) db.addSheet('勤怠実績', PERIOD_GID, t.memo ? [['日次データ取得用']] : lines);
    else db.addSheet(t.name, t.id, []);
  });
}
function importDec(env) {
  env.state.now = jst(2026, 12, 16, 9, 0);
  env.put('day_1211_1215.csv', makeCsv('2026-12-11', '2026-12-15', PEOPLE, normal));
  env.context.adiImport();
}
function newGidOf(env, name) {
  const row = periodRows(env).find((r) => r[0] === name);
  return row ? String(row[3]) : null;
}

// ── 1. 部品：前の月度のキー ──
{
  const c = makeEnv().context;
  check('1 前の月度：202701 → 202612（年をまたぐ）', c.adiPrevKey_('202701') === '202612', c.adiPrevKey_('202701'));
  check('1 前の月度：202612 → 202611', c.adiPrevKey_('202612') === '202611', c.adiPrevKey_('202612'));
  check('1 前の月度：202610 → 202609', c.adiPrevKey_('202610') === '202609', c.adiPrevKey_('202610'));
}

// ── 2. 前の月度のタブがある（今の実際の並び）：JD_202612 は JD_202611 のすぐ左 ──
{
  const env = makeEnv();
  layout(env, [
    { id: PERIOD_GID },
    { name: 'JD_202611', id: 300, reg: true },
    { name: 'JD_202610', id: 200, reg: true },
    { name: 'JD_202609', id: 100, reg: true },
    { name: '取込ログ', id: 900 },
  ]);
  importDec(env);
  check('2 JD_202612 は JD_202611 のすぐ左（勤怠実績｜JD_202612｜JD_202611｜…）',
    JSON.stringify(order(env)) === JSON.stringify(['勤怠実績', 'JD_202612', 'JD_202611', 'JD_202610', 'JD_202609', '取込ログ']), order(env));
  const s = env.tab('JD_202612');
  check('2 期間一覧に JD_202612 の行（12/11〜1/10・作ったタブの gid）', newGidOf(env, 'JD_202612') === String(s.getSheetId()) &&
    JSON.stringify(periodRows(env).find((r) => r[0] === 'JD_202612').slice(1, 3)) === JSON.stringify(['2026-12-11', '2027-01-10']), periodRows(env));
  const rows = tabRows(s);
  check('2 JD_202612 に 12/11〜12/15 の行が入る', rows.length > 0 && rows.every((r) => r['日付'] >= '2026-12-11' && r['日付'] <= '2026-12-15'), rows.length);
  check('2 前からあるタブの gid・並びは変わらない', JSON.stringify(ids(env).filter((x) => x !== s.getSheetId())) === JSON.stringify([PERIOD_GID, 300, 200, 100, 900]), ids(env));
}

// ── 3. 前の月度のタブが離れた場所にある：その場所のすぐ左（いちばん左ではない）──
{
  const env = makeEnv();
  layout(env, [
    { id: PERIOD_GID },
    { name: 'JD_202610', id: 200, reg: true },
    { name: 'メモ', id: 800 },
    { name: 'JD_202611', id: 300, reg: true },
    { name: '取込ログ', id: 900 },
  ]);
  importDec(env);
  check('3 JD_202612 は JD_202611 のすぐ左（メモ と JD_202611 のあいだ）',
    JSON.stringify(order(env)) === JSON.stringify(['勤怠実績', 'JD_202610', 'メモ', 'JD_202612', 'JD_202611', '取込ログ']), order(env));
}

// ── 4. 前の月度のタブは名前ではなく gid で探す ──
{
  const env = makeEnv();
  // 期間一覧の JD_202611（gid 300）は「11月度」に名前が変わっている。「JD_202611」という名前のタブ（gid 700）は期間一覧に無い
  layout(env, [
    { id: PERIOD_GID },
    { name: 'JD_202611', id: 700 },
    { name: 'JD_202610', id: 200, reg: true },
    { name: '11月度', id: 300, reg: 'JD_202611' },
    { name: '取込ログ', id: 900 },
  ]);
  importDec(env);
  check('4 gid 300 のタブ（名前は「11月度」）のすぐ左に作る。同じ名前の JD_202611（期間一覧に無い）は見ない',
    JSON.stringify(order(env)) === JSON.stringify(['勤怠実績', 'JD_202611', 'JD_202610', 'JD_202612', '11月度', '取込ログ']), order(env));
}

// ── 5. 前の月度のタブが無い：期間一覧にある JD_ タブのうち、いちばん新しい月度のタブのすぐ左 ──
{
  const env = makeEnv();
  layout(env, [
    { id: PERIOD_GID },
    { name: '取込ログ', id: 900 },
    { name: 'JD_202609', id: 100, reg: true },
    { name: 'JD_202610', id: 200, reg: true },
    { name: 'JD_202611', id: 700 }, // 期間一覧に無い（名前だけ）。いちばん新しい月度として見ない
  ]);
  importDec(env);
  check('5 JD_202612 は JD_202610（期間一覧でいちばん新しい月度）のすぐ左',
    JSON.stringify(order(env)) === JSON.stringify(['勤怠実績', '取込ログ', 'JD_202609', 'JD_202612', 'JD_202610', 'JD_202611']), order(env));
  check('5 期間一覧に JD_202612 の行', newGidOf(env, 'JD_202612') === String(env.tab('JD_202612').getSheetId()), periodRows(env));
}

// ── 6. 期間一覧の前の月度の gid のタブが無い（消された）：いちばん新しい月度のうち、あるタブのすぐ左 ──
//    （JD_202611 の gid のタブが無いと、集計で読むときに止まるので、取込の範囲を JD_202612 だけにして場所を決める部品を直接試す）
{
  const env = makeEnv();
  layout(env, [
    { id: PERIOD_GID },
    { name: 'JD_202610', id: 200, reg: true },
    { name: 'JD_202609', id: 100, reg: true },
  ]);
  const c = env.context;
  const pl = c.adiPeriodList_(env.db);
  pl.byTab['JD_202611'] = '300'; // 期間一覧にはあるが、gid 300 のタブは無い
  check('6 前の月度のタブが無い → JD_202610 のすぐ左（位置 1）', c.adiNewTabIndex_(env.db, pl, '202612') === 1, c.adiNewTabIndex_(env.db, pl, '202612'));
  pl.byTab['JD_202611'] = '';
  check('6 gid が空でも同じ（JD_202610 のすぐ左）', c.adiNewTabIndex_(env.db, pl, '202612') === 1, c.adiNewTabIndex_(env.db, pl, '202612'));
}

// ── 7. JD_ タブが1つも無い：期間一覧のタブ（「勤怠実績」）のすぐ右 ──
{
  const env = makeEnv();
  // 期間一覧の左にもタブがある（「勤怠実績」が先頭でなくても、そのすぐ右）。期間一覧は見出しだけ
  layout(env, [
    { name: '説明', id: 800 },
    { id: PERIOD_GID },
    { name: '取込ログ', id: 900 },
  ]);
  importDec(env);
  check('7 JD_202612 は「勤怠実績」のすぐ右',
    JSON.stringify(order(env)) === JSON.stringify(['説明', '勤怠実績', 'JD_202612', '取込ログ']), order(env));
  check('7 期間一覧に JD_202612 の行', newGidOf(env, 'JD_202612') === String(env.tab('JD_202612').getSheetId()), periodRows(env));
}

// ── 8. 最初の取込（期間一覧が A1 のメモだけ）：「勤怠実績」のすぐ右 ──
{
  const env = makeEnv();
  layout(env, [
    { id: PERIOD_GID, memo: true },
    { name: '取込ログ', id: 900 },
  ]);
  importDec(env);
  check('8 期間一覧が A1 のメモだけでも「勤怠実績」のすぐ右', JSON.stringify(order(env)) === JSON.stringify(['勤怠実績', 'JD_202612', '取込ログ']), order(env));
  check('8 期間一覧は見出し＋JD_202612 の行', periodRows(env).length === 2 && periodRows(env)[0][0] === 'タブ名' && periodRows(env)[1][0] === 'JD_202612', periodRows(env));
}

// ── 9. 1回の取込で2つの月度を作る（11/20〜12/15。JD_ タブが無い）：JD_202611 は「勤怠実績」のすぐ右、JD_202612 はその左 ──
{
  const env = makeEnv();
  layout(env, [
    { id: PERIOD_GID },
    { name: '取込ログ', id: 900 },
  ]);
  env.state.now = jst(2026, 12, 16, 9, 0);
  env.put('cross.csv', makeCsv('2026-11-20', '2026-12-15', PEOPLE, normal));
  env.context.adiImport();
  check('9 並び：勤怠実績｜JD_202612｜JD_202611｜取込ログ',
    JSON.stringify(order(env)) === JSON.stringify(['勤怠実績', 'JD_202612', 'JD_202611', '取込ログ']), order(env));
  const r11 = tabRows(env.tab('JD_202611'));
  const r12 = tabRows(env.tab('JD_202612'));
  check('9 月度ごとに分けて入る（JD_202611 は 12/10 まで、JD_202612 は 12/11 から）',
    r11.length > 0 && r12.length > 0 && r11.every((r) => r['日付'] <= '2026-12-10') && r12.every((r) => r['日付'] >= '2026-12-11'), [r11.length, r12.length]);
}

// ── 10. すでにある同じ名前のタブ（期間一覧に無い）を使うときは動かさない ──
{
  const env = makeEnv();
  layout(env, [
    { id: PERIOD_GID },
    { name: 'JD_202611', id: 300, reg: true },
    { name: '取込ログ', id: 900 },
    { name: 'JD_202612', id: 400 }, // 期間一覧に無い・いちばん後ろ
  ]);
  importDec(env);
  check('10 すでにある JD_202612 はそのまま使い、場所を動かさない',
    JSON.stringify(order(env)) === JSON.stringify(['勤怠実績', 'JD_202611', '取込ログ', 'JD_202612']) && env.tab('JD_202612').getSheetId() === 400, order(env));
  check('10 期間一覧に gid 400 で足す', newGidOf(env, 'JD_202612') === '400', periodRows(env));
}

// ── 11. 場所が変わっても取込み・集計の結果は同じ（いちばん後ろに作ったときと比べる）──
{
  const run = (atEnd) => {
    const env = makeEnv();
    layout(env, [
      { id: PERIOD_GID },
      { name: 'JD_202611', id: 300, reg: true },
      { name: '取込ログ', id: 900 },
    ]);
    if (atEnd) env.context.adiNewTabIndex_ = function () { return env.db.getSheets().length; }; // 前の動き（いちばん後ろ）
    env.state.now = jst(2026, 12, 16, 9, 0);
    env.put('cross.csv', makeCsv('2026-12-01', '2026-12-15', PEOPLE, normal));
    env.context.adiImport();
    return env;
  };
  const a = run(false);
  const b = run(true);
  check('11 前の動きはいちばん後ろ（比べる相手の確認）', JSON.stringify(order(b)) === JSON.stringify(['勤怠実績', 'JD_202611', '取込ログ', 'JD_202612']), order(b));
  check('11 新しい動きは JD_202611 のすぐ左', JSON.stringify(order(a)) === JSON.stringify(['勤怠実績', 'JD_202612', 'JD_202611', '取込ログ']), order(a));
  const strip = (rows) => JSON.stringify(rows.map((r) => { const o = Object.assign({}, r); delete o['更新日時']; return o; }));
  check('11 JD_202611 の行が同じ', strip(tabRows(a.tab('JD_202611'))) === strip(tabRows(b.tab('JD_202611'))), null);
  check('11 JD_202612 の行が同じ', tabRows(a.tab('JD_202612')).length > 0 && strip(tabRows(a.tab('JD_202612'))) === strip(tabRows(b.tab('JD_202612'))), null);
  const sum = (env) => JSON.stringify(tabRows(env.summary()).map((r) => [r['日付'], r['拠点'], r['部門'], r['実働h合計'], r['人数']]));
  check('11 集計（日別集計）が同じで、JD_202611・JD_202612 の両方の日がある', sum(a) === sum(b) && /2026-12-10/.test(sum(a)) && /2026-12-11/.test(sum(a)), null);
  const pl = (env) => JSON.stringify(periodRows(env).map((r) => r.slice(0, 3)));
  check('11 期間一覧（タブ名・開始日・終了日）が同じ', pl(a) === pl(b), [pl(a), pl(b)]);
}

console.log(`${ok} OK / ${ng} NG`);
process.exit(ng ? 1 : 0);
