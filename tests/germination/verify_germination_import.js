// gas/germination-container-blocks.gs（メニュー「🔴発芽進捗」＞「取込」「並べ直す」）の検証。
// 実際のシートには触れず、mock.js のモック（2026-12-02 時点の実際の形と値）で動かす。
// 実行：node tests/germination/verify_germination_import.js
const M = require('./mock');
const { jst } = M;

let ok = 0, ng = 0;
function check(name, cond, detail) {
  if (cond) { ok++; console.log('OK  ' + name); } else { ng++; console.log('NG  ' + name + (detail ? '  … ' + detail : '')); }
}

// ── 2026-12-02 に読み取った読む元（号機別サマリー、上から）────────────
//   群馬は 10号機の開始日が 12/1 → 12/2 に直されている（本物で起きていること）
const SRC = {
  'いなべ': [
    { c: jst(2026, 12, 2), f: '13(12/2)七河L3', v: '13' },
    { c: jst(2026, 12, 1), f: '11(12/1)七河L3', v: '11' },
    { c: jst(2026, 11, 27), f: '12(11/27)七河L3', v: '12' },
    { c: jst(2026, 11, 26), f: '16(11/26)七河L3', v: '16' },
    { c: jst(2026, 11, 25), f: '27(11/25)七河L3', v: '27' },
    { c: jst(2026, 10, 8), f: '36(10/8)自社菌床', i: '6M', v: '36', w: '自社菌床' },
  ],
  '群馬': [
    { c: jst(2026, 12, 2), f: '10(12/2)七河L3', v: '10' },
    { c: jst(2026, 12, 1), f: '7(12/1)七河L3', v: '7' },
    { c: jst(2026, 11, 30), f: '3-6(11/30)七河L3', v: '3-6' },
    { c: jst(2026, 11, 29), f: '9(11/29)七河L3', v: '9' },
    { c: jst(2026, 11, 25), f: '3-17(11/25)七河L3', v: '3-17' },
    { c: jst(2026, 11, 23), f: '15(11/23)七河L3', v: '15' },
  ],
  '南丹': [
    { c: jst(2026, 12, 2), f: '2-3(12/2)七河L3', v: '2-3' },
    { c: jst(2026, 12, 1), f: '5(12/1)七河L3', v: '5' },
    { c: jst(2026, 12, 1), f: '2-2(12/1)七河L3', v: '2-2' },
    { c: jst(2026, 11, 30), f: '4(11/30)七河L3', v: '4' },
    { c: jst(2026, 11, 30), f: '2-1(11/30)七河L3', v: '2-1' },
    { c: jst(2026, 11, 27), f: '3-5(11/27)自社菌床', i: '7A', v: '3-5', w: '自社菌床' },
    { c: jst(2026, 11, 26), f: '2-5(11/26)自社菌床', i: '7A', v: '2-5', w: '自社菌床' },
    { c: jst(2026, 11, 24), f: '1-8(11/24)七河L3', v: '1-8' },
  ],
};
// ── 2026-12-02 時点の書き込み先（上から）。いなべ・群馬は AA列にキーがある。南丹はまだ無い ──
const B = (label, y, m, d, key, memo) => ({ label, date: jst(y, m, d), key, memo });
const TARGET = {
  'いなべ': { rows: 967, keys: true, blocks: [B('11(12/1)七河L3', 2026, 12, 1, '11|2026-12-01')] },
  '群馬': { rows: 1027, keys: true, blocks: [
    B('7(12/1)七河L3', 2026, 12, 1, '7|2026-12-01', '7のメモ'),
    B('9(11/29)七河L3', 2026, 11, 29, '9|2026-11-29', '9のメモ'),
    B('10(12/1)七河L3', 2026, 12, 1, '10|2026-12-01', '10のメモ'),
    B('3-6(11/30)七河L3', 2026, 11, 30, '3-6|2026-11-30', '3-6のメモ'),
  ] },
  '南丹': { rows: 1027, keys: false, blocks: [
    B('5(12/1)七河L3', 2026, 12, 1), B('2-2(12/1)七河L3', 2026, 12, 1), B('4(11/30)七河L3', 2026, 11, 30), B('2-1(11/30)七河L3', 2026, 11, 30),
  ] },
};

const cloneDate = (d) => (d instanceof Date ? new Date(d) : d);
// over：{ src: {拠点: rows}, target: {拠点: {blocks, keys}} } で一部を差し替える
function world(over) {
  over = over || {};
  const target = new M.Spreadsheet('1E6DoSyqfzVYzGW82pRcnKcA1TBdiV5WfWSD-K4Df9HY');
  const sheets = {};
  for (const site of ['いなべ', '群馬', '南丹']) {
    const t = { ...TARGET[site], ...((over.target || {})[site] || {}) };
    sheets[site] = M.makeTargetSheet(target, 'コンテナ/日別_' + site, t.blocks.map((b) => ({ ...b, date: cloneDate(b.date) })), t.rows, t.keys);
  }
  target.addSheet('取込ログ', 1000, 26);
  target.getSheetByName('取込ログ').appendRow(['日時', '押した人', '拠点', '号機名', 'したこと']);
  target.addSheet('実温度と設定温度', 949, 26);
  const files = {};
  const db = M.makeDbShare(over.dbSheetName);
  files[db.id] = db;
  for (const site of ['いなべ', '群馬', '南丹']) {
    const rows = ((over.src || {})[site]) || SRC[site];
    files[M.idOf(M.URLS[site])] = M.makeSourceSpreadsheet(M.idOf(M.URLS[site]), site, rows.map((r) => ({ ...r, c: cloneDate(r.c) })));
  }
  return { target, sheets, files };
}
function run(w, site, buttons, fn, activeName) {
  w.target.active = activeName ? w.target.getSheetByName(activeName) : w.sheets[site];
  const g = M.loadGas({ target: w.target, files: w.files, buttons });
  g.api[fn || 'gcbImport']();
  return g.alerts;
}
const A = (sh, r, c) => sh.cell(r, c).v;
const F = (sh, r, c) => sh.cell(r, c).f;
const hasMerge = (sh, r, c, nr) => sh.merges.some((m) => m.r === r && m.c === c && m.nr === nr && m.nc === 1);
const blockOk = (sh, row) => hasMerge(sh, row, 1, 20) && [...Array(25)].every((_, i) => hasMerge(sh, row + 1, i + 2, 19));
const dstr = (d) => (d instanceof Date ? M.fmtJst(d, 'yyyy-MM-dd') : String(d));
// 上から順に [A列1行目の号機名, B列の日付, AA列] を、お手本まで並べる
function blocksOf(sh) {
  const out = [];
  for (let r = 2; r <= sh.getMaxRows(); r += 20) {
    const key = A(sh, r, 27);
    out.push([String(A(sh, r, 1)).split('\n')[0], dstr(A(sh, r, 2)), key]);
    if (key === 'お手本' || (!A(sh, r, 1) && !key)) break;
  }
  return out;
}
const names = (sh) => blocksOf(sh).map((b) => b[0] || '(お手本)');
// かたまりの中身がそろって動いたか：A列・B列の日付・式（自分の行の B を指す）・メモ・結合
function blockIntact(sh, row, name, memo) {
  const fOk = [...Array(24)].every((_, i) => { const f = F(sh, row, i + 3); return f === `=${String.fromCharCode(65 + i + 1)}${row}+1` || f === 'R1C1:=RC[-1]+1'; });
  return String(A(sh, row, 1)).split('\n')[0] === name && fOk && blockOk(sh, row) && (memo === undefined || A(sh, row + 1, 4) === memo);
}
const logRows = (w) => { const l = w.target.getSheetByName('取込ログ'); const out = []; for (let r = 2; r <= l.getLastRow(); r++) out.push([1, 2, 3, 4, 5].map((c) => A(l, r, c))); return out; };
const NOTICE = '並びが崩れています。「並べ直す」を使ってください';

// ── 1. メニュー ───────────────────────────────────────────────
{
  const w = world();
  w.target.active = w.sheets['いなべ'];
  const g = M.loadGas({ target: w.target, files: w.files });
  g.api.onOpen();
  const m = g.alerts.menu;
  check('メニュー「🔴発芽進捗」に「取込」「並べ直す」', m && m.name === '🔴発芽進捗' && JSON.stringify(m.items) === JSON.stringify([['取込', 'gcbImport'], ['並べ直す', 'gcbSort']]), JSON.stringify(m));
}

// ── 2. 新しい号機が上に入る（12/2 の本物：いなべ 13、南丹 2-3）────────────
{
  const w = world();
  const sh = w.sheets['いなべ'];
  const alerts = run(w, 'いなべ', ['OK']);
  check('いなべ 13(12/2)：確認画面に「足す号機（1件）」', /■ 足す号機（1件）\n　・13\(12\/2\)七河L3（開始 2026-12-02）/.test(alerts[0].msg), alerts[0].msg);
  check('いなべ 13(12/2)：「1台足しました」（並びの案内は出ない）', alerts[1].title === '1台足しました', alerts[1].title);
  check('いなべ 13(12/2)：一番上に入り、11 は 22行目、お手本は 42行目', JSON.stringify(blocksOf(sh)) === JSON.stringify([['13(12/2)七河L3', '2026-12-02', '13|2026-12-02'], ['11(12/1)七河L3', '2026-12-01', '11|2026-12-01'], ['', '', 'お手本']]), JSON.stringify(blocksOf(sh)));
  check('いなべ 13(12/2)：新しいかたまりの式と結合、前のかたまりの式', blockIntact(sh, 2, '13(12/2)七河L3') && blockIntact(sh, 22, '11(12/1)七河L3') && blockOk(sh, 42));
}
{
  const w = world();
  const sh = w.sheets['南丹'];
  const alerts = run(w, '南丹', ['OK']);
  check('南丹 2-3(12/2)：「1台足しました」', alerts[1].title === '1台足しました', alerts[1].title);
  check('南丹 2-3(12/2)：一番上に入り、今までの4台はその下に同じ順。キーも書き足す', JSON.stringify(blocksOf(w.sheets['南丹'])) === JSON.stringify([
    ['2-3(12/2)七河L3', '2026-12-02', '2-3|2026-12-02'], ['5(12/1)七河L3', '2026-12-01', '5|2026-12-01'], ['2-2(12/1)七河L3', '2026-12-01', '2-2|2026-12-01'],
    ['4(11/30)七河L3', '2026-11-30', '4|2026-11-30'], ['2-1(11/30)七河L3', '2026-11-30', '2-1|2026-11-30'], ['', '', 'お手本']]), JSON.stringify(blocksOf(sh)));
  check('南丹 2-3(12/2)：AA列を足して隠す', sh.getMaxColumns() === 27 && sh.hiddenCols.has(27));
}

// ── 3. 新しい号機が無い → 「新しい号機はありません」（キーの書き足しだけ）─────
{
  const src = { 'いなべ': SRC['いなべ'].slice(1), '南丹': SRC['南丹'].slice(1) };
  for (const site of ['いなべ', '南丹']) {
    const w = world({ src });
    const sh = w.sheets[site];
    const before = names(sh);
    const alerts = run(w, site, []);
    check(`${site}（新しい号機なし）：確認画面を出さずに「新しい号機はありません」`, alerts.length === 1 && alerts[0].title === '新しい号機はありません', JSON.stringify(alerts));
    check(`${site}（新しい号機なし）：並びも行数も変わらない`, JSON.stringify(names(sh)) === JSON.stringify(before) && sh.getMaxRows() === TARGET[site].rows);
    const again = run(w, site, []);
    check(`${site}（新しい号機なし）：2回目も同じ`, again.length === 1 && again[0].title === '新しい号機はありません');
  }
}

// ── 4. 開始日が変わった（群馬 10：12/1 → 12/2、本物と同じ）─────────────
{
  // はい
  const w = world();
  const sh = w.sheets['群馬'];
  const alerts = run(w, '群馬', ['OK', 'YES']);
  check('群馬 10 はい：確認画面に「開始日が変わった号機（1件）」', /■ 開始日が変わった号機（OK のあと1台ずつ聞きます）（1件）\n　・10\(12\/1\)七河L3：2026-12-01 → 2026-12-02/.test(alerts[0].msg) && /■ 足す号機（0件）/.test(alerts[0].msg), alerts[0].msg);
  check('群馬 10 はい：号機ごとの「はい／いいえ」の文', alerts[1].set === 'YES_NO' && alerts[1].msg === '10(12/1)七河L3 の開始日が 2026-12-01 → 2026-12-02 に変わっています。かたまりを書き換えますか？', JSON.stringify(alerts[1]));
  const bl = blocksOf(sh);
  check('群馬 10 はい：A列・B列・AA列が書き換わり、一番上（12/2 が一番新しい）へ動く', JSON.stringify(bl[0]) === JSON.stringify(['10(12/2)七河L3', '2026-12-02', '10|2026-12-02']), JSON.stringify(bl));
  check('群馬 10 はい：中身（メモ・式・結合）もそのまま一緒に動く', blockIntact(sh, 2, '10(12/2)七河L3', '10のメモ'));
  check('群馬 10 はい：ほかのかたまりの並びはそのまま（7・9・3-6）', JSON.stringify(names(sh)) === JSON.stringify(['10(12/2)七河L3', '7(12/1)七河L3', '9(11/29)七河L3', '3-6(11/30)七河L3', '(お手本)']) &&
    blockIntact(sh, 22, '7(12/1)七河L3', '7のメモ') && blockIntact(sh, 42, '9(11/29)七河L3', '9のメモ') && blockIntact(sh, 62, '3-6(11/30)七河L3', '3-6のメモ') && blockOk(sh, 82), JSON.stringify(names(sh)));
  check('群馬 10 はい：終わりの文に件数と「並びが崩れています」の案内（9 が 3-6 より上のため）', alerts[2].title === '0台足しました（開始日を書き換えた号機：1台）\n\n' + NOTICE, alerts[2].title);
  check('群馬 10 はい：ログに「開始日を書き換えた（12/1 → 12/2）」', logRows(w).some((l) => l[2] === '群馬' && l[3] === '10(12/2)七河L3' && l[4] === '開始日を書き換えた（12/1 → 12/2）'), JSON.stringify(logRows(w)));
  check('群馬 10 はい：行数は変わらない', sh.getMaxRows() === 1027);
}
{
  // いいえ
  const w = world();
  const sh = w.sheets['群馬'];
  const before = sh.snapshot();
  const alerts = run(w, '群馬', ['OK', 'NO']);
  check('群馬 10 いいえ：シートは何も変わらない', sh.snapshot() === before);
  check('群馬 10 いいえ：ログに「書き換えなかった」', logRows(w).some((l) => l[3] === '10(12/1)七河L3' && l[4] === '書き換えなかった（開始日 12/1 → 読む元 12/2）'), JSON.stringify(logRows(w)));
  check('群馬 10 いいえ：終わりの文に「並びが崩れています」の案内', alerts[2].title === '0台足しました（開始日を書き換えた号機：0台）\n\n' + NOTICE, alerts[2].title);
}
{
  // 書き換えで下へ動く：いなべ [13(12/2), 11(12/1)] の 13 が 11/30 に直された → 11 の下へ
  const target = { 'いなべ': { blocks: [B('13(12/2)七河L3', 2026, 12, 2, '13|2026-12-02', '13のメモ'), B('11(12/1)七河L3', 2026, 12, 1, '11|2026-12-01', '11のメモ')] } };
  const src = { 'いなべ': [SRC['いなべ'][1], { c: jst(2026, 11, 30), f: '13(11/30)七河L3', v: '13' }, ...SRC['いなべ'].slice(2)] };
  const w = world({ target, src });
  const sh = w.sheets['いなべ'];
  const alerts = run(w, 'いなべ', ['OK', 'YES']);
  check('書き換えで下へ：13 が 11 の下へ動く', JSON.stringify(blocksOf(sh)) === JSON.stringify([['11(12/1)七河L3', '2026-12-01', '11|2026-12-01'], ['13(11/30)七河L3', '2026-11-30', '13|2026-11-30'], ['', '', 'お手本']]), JSON.stringify(blocksOf(sh)));
  check('書き換えで下へ：中身もそろって動く、並びの案内は出ない', blockIntact(sh, 2, '11(12/1)七河L3', '11のメモ') && blockIntact(sh, 22, '13(11/30)七河L3', '13のメモ') && alerts[2].title === '0台足しました（開始日を書き換えた号機：1台）', alerts[2].title);
}

// ── 5. 古い日付の号機が後から来た → その日付の位置に入る ──────────────
{
  // いなべ [13(12/2), 11(12/1)] に、後から 21(11/30) と 22(12/2)（読む元で 13 より下）が来た
  const target = { 'いなべ': { blocks: [B('13(12/2)七河L3', 2026, 12, 2, '13|2026-12-02', '13のメモ'), B('11(12/1)七河L3', 2026, 12, 1, '11|2026-12-01', '11のメモ')] } };
  const src = { 'いなべ': [SRC['いなべ'][0], { c: jst(2026, 12, 2), f: '22(12/2)七河L3', v: '22' }, SRC['いなべ'][1], { c: jst(2026, 11, 30), f: '21(11/30)七河L3', v: '21' }, ...SRC['いなべ'].slice(2)] };
  const w = world({ target, src });
  const sh = w.sheets['いなべ'];
  const alerts = run(w, 'いなべ', ['OK']);
  check('古い日付が後から：確認画面の「足す号機」は新しい順', /■ 足す号機（2件）\n　・22\(12\/2\)七河L3（開始 2026-12-02）\n　・21\(11\/30\)七河L3（開始 2026-11-30）/.test(alerts[0].msg), alerts[0].msg);
  check('古い日付が後から：21(11/30) は 11 の下、22(12/2) は 13 の下（読む元の順）', JSON.stringify(names(sh)) === JSON.stringify(['13(12/2)七河L3', '22(12/2)七河L3', '11(12/1)七河L3', '21(11/30)七河L3', '(お手本)']), JSON.stringify(names(sh)));
  check('古い日付が後から：どのかたまりも中身がそろっている', blockIntact(sh, 2, '13(12/2)七河L3', '13のメモ') && blockIntact(sh, 22, '22(12/2)七河L3') && blockIntact(sh, 42, '11(12/1)七河L3', '11のメモ') && blockIntact(sh, 62, '21(11/30)七河L3') && blockOk(sh, 82) && A(sh, 82, 27) === 'お手本');
  check('古い日付が後から：「2台足しました」', alerts[1].title === '2台足しました', alerts[1].title);
}
{
  // 南丹：同じ日の 1-1(12/1) が読む元で 5 と 2-2 の間に来た
  const src = { '南丹': [SRC['南丹'][1], { c: jst(2026, 12, 1), f: '1-1(12/1)七河L3', v: '1-1' }, ...SRC['南丹'].slice(2)] };
  const w = world({ src });
  run(w, '南丹', ['OK']);
  check('同じ日の号機：読む元の並びどおり 5 と 2-2 の間に入る', JSON.stringify(names(w.sheets['南丹'])) === JSON.stringify(['5(12/1)七河L3', '1-1(12/1)七河L3', '2-2(12/1)七河L3', '4(11/30)七河L3', '2-1(11/30)七河L3', '(お手本)']), JSON.stringify(names(w.sheets['南丹'])));
}

// ── 6. 並べ直す（群馬の今の並び：7・9・10・3-6）─────────────────────
{
  // 12/1 時点の読む元（10 は 12/1 で、読む元では 7 より上）で並べ直す → 10・7（同じ 12/1、読む元の順）・3-6・9
  const src = { '群馬': [{ c: jst(2026, 12, 1), f: '10(12/1)七河L3', v: '10' }, ...SRC['群馬'].slice(1)] };
  const w = world({ src });
  const sh = w.sheets['群馬'];
  const alerts = run(w, '群馬', ['OK'], 'gcbSort');
  check('並べ直す：確認画面に並べ直したあとの順', alerts[0].set === 'OK_CANCEL' && /1\. 10\(12\/1\)七河L3（開始 2026-12-01）　← 42行目から\n2\. 7\(12\/1\)七河L3（開始 2026-12-01）　← 2行目から\n3\. 3-6\(11\/30\)七河L3（開始 2026-11-30）　← 62行目から\n4\. 9\(11\/29\)七河L3（開始 2026-11-29）　← 22行目から/.test(alerts[0].msg), alerts[0].msg);
  check('並べ直す：10・7・3-6・9 の順になる', JSON.stringify(names(sh)) === JSON.stringify(['10(12/1)七河L3', '7(12/1)七河L3', '3-6(11/30)七河L3', '9(11/29)七河L3', '(お手本)']), JSON.stringify(names(sh)));
  check('並べ直す：どのかたまりも中身（メモ・式・結合・キー）がそろって動く', blockIntact(sh, 2, '10(12/1)七河L3', '10のメモ') && blockIntact(sh, 22, '7(12/1)七河L3', '7のメモ') && blockIntact(sh, 42, '3-6(11/30)七河L3', '3-6のメモ') && blockIntact(sh, 62, '9(11/29)七河L3', '9のメモ') &&
    A(sh, 2, 27) === '10|2026-12-01' && A(sh, 62, 27) === '9|2026-11-29' && A(sh, 82, 27) === 'お手本' && blockOk(sh, 82));
  check('並べ直す：「並べ直しました（動かしたかたまり：2個）」', alerts[1].title === '並べ直しました（動かしたかたまり：2個）', alerts[1].title);
  check('並べ直す：ログに動かしたかたまり', logRows(w).filter((l) => /^並べ直しで動かした/.test(l[4])).length === 2);
  const again = run(w, '群馬', [], 'gcbSort');
  check('並べ直す：もう一度押すと「並びはそろっています（4台）」', again.length === 1 && again[0].title === '並びはそろっています（4台）', JSON.stringify(again));
  const imp = run(w, '群馬', [], 'gcbImport');
  check('並べ直したあとの取込：「新しい号機はありません」で、並びの案内は出ない', imp.length === 1 && imp[0].title === '新しい号機はありません', JSON.stringify(imp));
}
{
  const src = { '群馬': [{ c: jst(2026, 12, 1), f: '10(12/1)七河L3', v: '10' }, ...SRC['群馬'].slice(1)] };
  const w = world({ src });
  const before = w.sheets['群馬'].snapshot();
  const n = logRows(w).length;
  const alerts = run(w, '群馬', ['CANCEL'], 'gcbSort');
  check('並べ直す キャンセル：何も変わらず、ログも増えない', alerts.length === 1 && w.sheets['群馬'].snapshot() === before && logRows(w).length === n);
  // 取込で並びの崩れを案内する（新しい号機なし）
  const imp = run(w, '群馬', [], 'gcbImport');
  check('取込で並びの崩れを案内：「新しい号機はありません」＋案内', imp.length === 1 && imp[0].title === '新しい号機はありません\n\n' + NOTICE, JSON.stringify(imp));
}

// ── 7. 安全装置：浮いている画像・グラフ・図形があるときは動かさない ─────────
const GUNMA_SRC_121 = { '群馬': [{ c: jst(2026, 12, 1), f: '10(12/1)七河L3', v: '10' }, ...SRC['群馬'].slice(1)] };
for (const kind of ['image', 'chart', 'drawing']) {
  const w = world({ src: GUNMA_SRC_121 });
  const sh = w.sheets['群馬'];
  sh.floating.push({ kind, row: 47 }); // 42行目のかたまり（10）の中
  const before = sh.snapshot();
  const alerts = run(w, '群馬', [], 'gcbSort');
  check(`安全装置（並べ直す・${kind}）：動かさずに止めて案内`, alerts.length === 1 && alerts[0].title === '42行目のかたまりに、セルの上に置いたままの写真があります。写真を右クリック →「選択したセルに画像を置く」でセルに入れてから、もう一度押してください\n（並べ直しは行っていません）', JSON.stringify(alerts));
  check(`安全装置（並べ直す・${kind}）：シートは何も変わらない`, sh.snapshot() === before);
}
{
  // 動かさない範囲（一番上の 7 のかたまり）にある浮いている画像は止めない（読む元で 7 が 10 より上の場合）
  const w = world({ src: { '群馬': [SRC['群馬'][1], { c: jst(2026, 12, 1), f: '10(12/1)七河L3', v: '10' }, ...SRC['群馬'].slice(2)] } });
  const sh = w.sheets['群馬'];
  sh.floating.push({ kind: 'image', row: 5 });
  const alerts = run(w, '群馬', ['OK'], 'gcbSort');
  check('安全装置：動かさないかたまりの画像なら並べ直す', alerts[1] && alerts[1].title === '並べ直しました（動かしたかたまり：2個）' && sh.floating[0].row === 5, JSON.stringify(alerts));
}
{
  // 開始日の書き換えで位置を直すとき：動く範囲に浮いている画像 → 何も書かずに止める
  const w = world();
  const sh = w.sheets['群馬'];
  sh.floating.push({ kind: 'image', row: 30 }); // 22行目のかたまり（9）。10 が 42行目から2行目へ動くと、間の 9 もずれる
  const before = sh.snapshot();
  const n = logRows(w).length;
  const alerts = run(w, '群馬', ['OK', 'YES']);
  check('安全装置（開始日の書き換え）：止めて案内（取込は行っていません）', alerts[2].title === '22行目のかたまりに、セルの上に置いたままの写真があります。写真を右クリック →「選択したセルに画像を置く」でセルに入れてから、もう一度押してください\n（取込は行っていません）', JSON.stringify(alerts[2]));
  check('安全装置（開始日の書き換え）：シートは何も変わらない', sh.snapshot() === before);
  check('安全装置（開始日の書き換え）：ログに「止めた」', logRows(w).length === n + 1 && /^止めた：22行目のかたまりに浮いている写真/.test(logRows(w)[n][4]), JSON.stringify(logRows(w)));
}
{
  // 新しい号機を足すだけのときは、浮いている画像があっても止めない（画像は一緒に下へずれる）
  const w = world();
  const sh = w.sheets['いなべ'];
  sh.floating.push({ kind: 'image', row: 10 });
  const alerts = run(w, 'いなべ', ['OK']);
  check('安全装置：足すだけなら止めない。画像も20行下へずれて 11 のかたまりに残る', alerts[1].title === '1台足しました' && sh.floating[0].row === 30 && A(sh, 22, 1) === '11(12/1)七河L3', JSON.stringify(alerts));
}

// ── 8. 前からある確かめ（自社ロット・空の行・エラー・キャンセル・拠点以外・1月・形の崩れ）────
{
  const src = { 'いなべ': SRC['いなべ'].slice(1).map((r) => (r.v === '11' ? { ...r, i: '6P' } : r)) };
  const w = world({ src });
  const sh = w.sheets['いなべ'];
  const alerts = run(w, 'いなべ', ['OK']);
  check('自社ロットが後から入った：A列を「号機名（改行）6P」に書き直す', /■ A列を書き直す号機（1件）\n　・11\(12\/1\)七河L3 → 11\(12\/1\)七河L3 \/ 6P/.test(alerts[0].msg) && A(sh, 2, 1) === '11(12/1)七河L3\n6P' && sh.getMaxRows() === 967, alerts[0].msg);
  check('自社ロットが後から入った：「0台足しました（A列を書き直した号機：1台）」', alerts[1].title === '0台足しました（A列を書き直した号機：1台）', alerts[1].title);
}
{
  const src = { '南丹': [SRC['南丹'][0], { c: jst(2026, 12, 2), f: '', v: '' }, ...SRC['南丹'].slice(1)] };
  const w = world({ src });
  const alerts = run(w, '南丹', ['OK']);
  check('途中の行（V列が空）：理由付きで飛ばし、ほかの新しい号機は足す', /■ 飛ばした行と理由（1件）\n　・\(号機名なし\)：2026年 5行目：F列（号機）が空・V列（号機番号）が空/.test(alerts[0].msg) && alerts[1].title === '1台足しました' && A(w.sheets['南丹'], 2, 1) === '2-3(12/2)七河L3', alerts[0].msg);
}
{
  const src = { 'いなべ': [{ c: '#REF!', f: '#REF!', v: '20' }, { c: jst(2026, 11, 28), f: '#N/A', v: '21' }, ...SRC['いなべ']] };
  const w = world({ src });
  const alerts = run(w, 'いなべ', ['CANCEL']);
  check('エラーの行：C列がエラーの行は理由付きで出し、11/28（対象外）の行は出さない', /C列（栽培開始日）がエラー/.test(alerts[0].msg) && !/2026年 5行目/.test(alerts[0].msg), alerts[0].msg);
}
{
  const w = world();
  const snaps = Object.fromEntries(Object.entries(w.sheets).map(([k, s]) => [k, s.snapshot()]));
  const n = logRows(w).length;
  const alerts = run(w, '群馬', ['CANCEL']);
  check('取込 キャンセル：はい／いいえも聞かず、3シートともログも変わらない', alerts.length === 1 && Object.entries(w.sheets).every(([k, s]) => s.snapshot() === snaps[k]) && logRows(w).length === n);
}
for (const fn of ['gcbImport', 'gcbSort']) {
  const w = world();
  const snaps = Object.fromEntries(Object.entries(w.sheets).map(([k, s]) => [k, s.snapshot()]));
  const alerts = run(w, null, [], fn, '実温度と設定温度');
  check(`拠点以外のシート（${fn}）：案内だけで何も変わらない`, alerts.length === 1 && alerts[0].title === '拠点のシートを開いてから押してください' && Object.entries(w.sheets).every(([k, s]) => s.snapshot() === snaps[k]));
}
{
  const w = world({ src: { 'いなべ': SRC['いなべ'].slice(1) } });
  const g = M.loadGas({ target: w.target, files: w.files, now: jst(2027, 1, 10) });
  w.target.active = w.sheets['いなべ'];
  g.api.gcbImport();
  check('1月：2027年の URL が空でも 2026年の行を読む', g.alerts.length === 1 && g.alerts[0].title === '新しい号機はありません', JSON.stringify(g.alerts));
  const g2 = M.loadGas({ target: w.target, files: w.files, now: jst(2027, 2, 1) });
  g2.api.gcbImport();
  check('2月：今年の URL が空なら案内', g2.alerts.length === 1 && /今年の読む元（URL）が見つかりません/.test(g2.alerts[0].title));
}
{
  const w = world();
  const sh = w.sheets['群馬'];
  sh.merges = sh.merges.filter((m) => !(m.r === 22 && m.c === 1));
  const before = sh.snapshot();
  const alerts = run(w, '群馬', [], 'gcbSort');
  check('形が崩れている：22行目を名指しして止め、何も変えない', alerts.length === 1 && /^22行目からのかたまりの形が崩れています/.test(alerts[0].title) && sh.snapshot() === before);
}

// ── 9. DB共有のタブ名（2026-12 に「URL_号機別_収穫実績集計」→「号機別_収穫実績集計」）────
{
  const w = world();
  const alerts = run(w, 'いなべ', ['OK']);
  check('新しいタブ名「号機別_収穫実績集計」から読める（いなべ 13 が入る）', alerts[1] && alerts[1].title === '1台足しました' && A(w.sheets['いなべ'], 2, 1) === '13(12/2)七河L3', JSON.stringify(alerts));
}
{
  const w = world({ dbSheetName: 'URL_号機別_収穫実績集計' });
  const alerts = run(w, 'いなべ', ['OK']);
  check('古いタブ名「URL_号機別_収穫実績集計」しか無くても読める（いなべ 13 が入る）', alerts[1] && alerts[1].title === '1台足しました' && A(w.sheets['いなべ'], 2, 1) === '13(12/2)七河L3', JSON.stringify(alerts));
}
{
  // 両方あるときは新しい名前を使う（古い方は URL が空なので、古い方を読むと「URL が見つかりません」になる）
  const w = world();
  const db = w.files['1Hy74BTGp25GwOiomNeYCFQWD3jkdFKDa5aJ6FETP9Tg'];
  const old = db.addSheet('URL_号機別_収穫実績集計', 10, 26);
  ['出荷量', 'いなべ', '群馬', '南丹'].forEach((v, i) => old.put(1, i + 1, { v, f: '' }));
  old.put(2, 1, { v: 2026, f: '' });
  const alerts = run(w, 'いなべ', ['OK']);
  check('新しい名前と古い名前の両方があるときは新しい名前の方を読む', alerts[1] && alerts[1].title === '1台足しました', JSON.stringify(alerts));
}
{
  const w = world({ dbSheetName: '別の名前' });
  const snap = w.sheets['いなべ'].snapshot();
  const alerts = run(w, 'いなべ', ['OK']);
  check('どちらの名前も無い：新しい名前で「見つかりません」と出し、何も変えない', alerts.length === 1 && alerts[0].title === 'DB共有に「号機別_収穫実績集計」シートが見つかりません' && w.sheets['いなべ'].snapshot() === snap, JSON.stringify(alerts));
}

console.log(`\n${ok} OK / ${ng} NG`);
process.exit(ng ? 1 : 0);
