// gas/germination-container-blocks.gs（メニュー「発芽進捗」＞「取込」）の検証。
// 実際のシートには触れず、mock.js のモック（2026-12-01 時点の実際の形と値）で動かす。
// 実行：node tests/germination/verify_germination_import.js
const M = require('./mock');
const { jst } = M;

let ok = 0, ng = 0;
function check(name, cond, detail) {
  if (cond) { ok++; console.log('OK  ' + name); } else { ng++; console.log('NG  ' + name + (detail ? '  … ' + detail : '')); }
}

// 2026-12-01 に読み取った読む元（号機別サマリー）の上の方の行と、少し古い行
const SRC = {
  'いなべ': [
    { c: jst(2026, 12, 1), f: '11(12/1)七河L3', v: '11' },
    { c: jst(2026, 11, 27), f: '12(11/27)七河L3', v: '12' },
    { c: jst(2026, 11, 26), f: '16(11/26)七河L3', v: '16' },
    { c: jst(2026, 11, 25), f: '27(11/25)七河L3', v: '27' },
    { c: jst(2026, 11, 24), f: '32(11/24)七河L3', v: '32' },
    { c: jst(2026, 10, 8), f: '36(10/8)自社菌床', i: '6M', v: '36', w: '自社菌床' },
    { c: jst(2026, 9, 30), f: '34(9/30)七河L3', v: '34' },
  ],
  '群馬': [
    { c: jst(2026, 12, 1), f: '10(12/1)七河L3', v: '10' },
    { c: jst(2026, 11, 30), f: '3-6(11/30)七河L3', v: '3-6' },
    { c: jst(2026, 11, 29), f: '9(11/29)七河L3', v: '9' },
    { c: jst(2026, 11, 25), f: '3-17(11/25)七河L3', v: '3-17' },
    { c: jst(2026, 11, 23), f: '15(11/23)七河L3', v: '15' },
  ],
  '南丹': [
    { c: jst(2026, 12, 1), f: '5(12/1)七河L3', v: '5' },
    { c: jst(2026, 12, 1), f: '2-2(12/1)七河L3', v: '2-2' },
    { c: jst(2026, 11, 30), f: '4(11/30)七河L3', v: '4' },
    { c: jst(2026, 11, 30), f: '2-1(11/30)七河L3', v: '2-1' },
    { c: jst(2026, 11, 27), f: '3-5(11/27)自社菌床', i: '7A', v: '3-5', w: '自社菌床' },
    { c: jst(2026, 11, 26), f: '2-5(11/26)自社菌床', i: '7A', v: '2-5', w: '自社菌床' },
    { c: jst(2026, 11, 24), f: '1-8(11/24)七河L3', v: '1-8' },
  ],
};
// 2026-12-01 時点の書き込み先のかたまり（新しい順）と、シートの行数
const TARGET = {
  'いなべ': { rows: 967, blocks: [['11(12/1)七河L3', jst(2026, 12, 1)]] },
  '群馬': { rows: 987, blocks: [['10(12/1)七河L3', jst(2026, 12, 1)], ['3-6(11/30)七河L3', jst(2026, 11, 30)]] },
  '南丹': { rows: 1027, blocks: [['5(12/1)七河L3', jst(2026, 12, 1)], ['2-2(12/1)七河L3', jst(2026, 12, 1)], ['4(11/30)七河L3', jst(2026, 11, 30)], ['2-1(11/30)七河L3', jst(2026, 11, 30)]] },
};

function world(srcOverride) {
  const target = new M.Spreadsheet('1E6DoSyqfzVYzGW82pRcnKcA1TBdiV5WfWSD-K4Df9HY');
  const sheets = {};
  for (const site of ['いなべ', '群馬', '南丹']) {
    const t = TARGET[site];
    sheets[site] = M.makeTargetSheet(target, 'コンテナ/日別_' + site, t.blocks.map(([label, date]) => ({ label, date: new Date(date) })), t.rows);
  }
  target.addSheet('コンテナ/日別写真 6I、6J', 1045, 26);
  target.addSheet('実温度と設定温度', 949, 26);
  const files = { [M.idOf(M.URLS['いなべ'])]: null };
  const db = M.makeDbShare();
  files[db.id] = db;
  for (const site of ['いなべ', '群馬', '南丹']) {
    const rows = (srcOverride && srcOverride[site]) || SRC[site];
    files[M.idOf(M.URLS[site])] = M.makeSourceSpreadsheet(M.idOf(M.URLS[site]), site, rows.map((r) => ({ ...r, c: r.c instanceof Date ? new Date(r.c) : r.c })));
  }
  return { target, sheets, files };
}
function run(w, site, buttons, activeName) {
  w.target.active = activeName ? w.target.getSheetByName(activeName) : w.sheets[site];
  const g = M.loadGas({ target: w.target, files: w.files, buttons });
  g.api.gcbImport();
  return g.alerts;
}
const A = (sh, r, c) => sh.cell(r, c).v;
const F = (sh, r, c) => sh.cell(r, c).f;
const hasMerge = (sh, r, c, nr) => sh.merges.some((m) => m.r === r && m.c === c && m.nr === nr && m.nc === 1);
const blockOk = (sh, row) => hasMerge(sh, row, 1, 20) && [...Array(25)].every((_, i) => hasMerge(sh, row + 1, i + 2, 19));
const dstr = (d) => (d instanceof Date ? M.fmtJst(d, 'yyyy-MM-dd') : String(d));
const logRows = (w) => { const l = w.target.getSheetByName('取込ログ'); if (!l) return []; const out = []; for (let r = 2; r <= l.getLastRow(); r++) out.push([1, 2, 3, 4, 5].map((c) => A(l, r, c))); return out; };

// ── 1. メニュー ───────────────────────────────────────────────
{
  const w = world();
  w.target.active = w.sheets['いなべ'];
  const g = M.loadGas({ target: w.target, files: w.files });
  g.api.onOpen();
  const m = g.alerts.menu;
  check('メニュー「発芽進捗」に「取込」がある', m && m.name === '発芽進捗' && m.items.length === 1 && m.items[0][0] === '取込' && m.items[0][1] === 'gcbImport');
}

// ── 2. 今あるかたまりで押す → 新しい号機はありません（キーの書き足しだけ）──
const expectKeys = {
  'いなべ': [[2, '11|2026-12-01'], [22, 'お手本']],
  '群馬': [[2, '10|2026-12-01'], [22, '3-6|2026-11-30'], [42, 'お手本']],
  '南丹': [[2, '5|2026-12-01'], [22, '2-2|2026-12-01'], [42, '4|2026-11-30'], [62, '2-1|2026-11-30'], [82, 'お手本']],
};
for (const site of ['いなべ', '群馬', '南丹']) {
  const w = world();
  const sh = w.sheets[site];
  const beforeA = expectKeys[site].map(([r]) => [A(sh, r, 1), dstr(A(sh, r, 2))]);
  const alerts = run(w, site, []);
  check(`${site}：確認画面を出さずに「新しい号機はありません」`, alerts.length === 1 && alerts[0].title === '新しい号機はありません' && alerts[0].set === null, JSON.stringify(alerts));
  check(`${site}：AA列を足して隠し、見出し「取込キー」`, sh.getMaxColumns() === 27 && sh.hiddenCols.has(27) && A(sh, 1, 27) === '取込キー');
  const got = expectKeys[site].map(([r]) => [r, A(sh, r, 27)]);
  check(`${site}：各かたまりの1行目にキー、お手本に「お手本」`, JSON.stringify(got) === JSON.stringify(expectKeys[site]), JSON.stringify(got));
  const afterA = expectKeys[site].map(([r]) => [A(sh, r, 1), dstr(A(sh, r, 2))]);
  check(`${site}：A列・B列は変わらない、行も増えない`, JSON.stringify(beforeA) === JSON.stringify(afterA) && sh.getMaxRows() === TARGET[site].rows);
  const logs = logRows(w);
  check(`${site}：取込ログにキーの書き足しを残す`, logs.length === TARGET[site].blocks.length && logs.every((l) => l[1] === 'tester@example.com' && l[2] === site && l[4] === 'キーを書き足した'), JSON.stringify(logs));
  // 2回目
  const alerts2 = run(w, site, []);
  check(`${site}：2回目も「新しい号機はありません」`, alerts2.length === 1 && alerts2[0].title === '新しい号機はありません');
  const logs2 = logRows(w);
  check(`${site}：2回目のログは「新しい号機なし」1行`, logs2.length === logs.length + 1 && logs2[logs2.length - 1][4] === '新しい号機なし');
}

// ── 3. 新しい号機が1台増えた（いなべ 14(12/2)七河L3）→ OK ─────────
{
  const src = { 'いなべ': [{ c: jst(2026, 12, 2), f: '14(12/2)七河L3', v: '14' }, ...SRC['いなべ']] };
  const w = world(src);
  const sh = w.sheets['いなべ'];
  const alerts = run(w, 'いなべ', ['OK']);
  const conf = alerts[0];
  check('1台増えた：確認画面に「足す号機（1件）」と号機名', conf.set === 'OK_CANCEL' && /■ 足す号機（1件）\n　・14\(12\/2\)七河L3（開始 2026-12-02）/.test(conf.msg), conf.msg);
  check('1台増えた：確認画面の他の一覧は「なし」', /■ A列を書き直す号機（0件）\n　なし/.test(conf.msg) && /■ 飛ばした行と理由（0件）\n　なし/.test(conf.msg));
  check('1台増えた：終わりに「1台足しました」', alerts[1].title === '1台足しました', JSON.stringify(alerts[1]));
  check('1台増えた：2行目に新しいかたまり（A=号機名、B=開始日、AA=キー）', A(sh, 2, 1) === '14(12/2)七河L3' && dstr(A(sh, 2, 2)) === '2026-12-02' && A(sh, 2, 27) === '14|2026-12-02');
  check('1台増えた：C〜Z列は「前の列＋1日」の式', [...Array(24)].every((_, i) => F(sh, 2, i + 3) === 'R1C1:=RC[-1]+1'));
  check('1台増えた：新しいかたまりの結合がお手本と同じ（A列20行、B〜Z列19行）', blockOk(sh, 2));
  check('1台増えた：前のかたまりは 22行目へ（号機名・キー・式・結合）', A(sh, 22, 1) === '11(12/1)七河L3' && A(sh, 22, 27) === '11|2026-12-01' && F(sh, 22, 3) === '=B22+1' && blockOk(sh, 22));
  check('1台増えた：お手本は 42行目で空のまま「お手本」', A(sh, 42, 1) === '' && A(sh, 42, 2) === '' && A(sh, 42, 27) === 'お手本' && blockOk(sh, 42));
  check('1台増えた：行は20行だけ増える', sh.getMaxRows() === 967 + 20);
  const logs = logRows(w);
  check('1台増えた：ログに「足した」', logs.some((l) => l[3] === '14(12/2)七河L3' && l[4] === '足した（開始 2026-12-02）'), JSON.stringify(logs));
  // もう一度押すと新しい号機は無い
  const again = run(w, 'いなべ', []);
  check('1台増えた：続けて押すと「新しい号機はありません」', again.length === 1 && again[0].title === '新しい号機はありません');
}

// ── 4. 南丹：同じ日の2台が増えた → 読む元と同じ順（新しい順）で上に並ぶ ──
{
  const src = { '南丹': [{ c: jst(2026, 12, 3), f: '1-1(12/3)七河L3', v: '1-1' }, { c: jst(2026, 12, 3), f: '3-3(12/3)自社菌床', i: '7B', v: '3-3' }, ...SRC['南丹']] };
  const w = world(src);
  const sh = w.sheets['南丹'];
  const alerts = run(w, '南丹', ['OK']);
  check('同じ日に2台：「2台足しました」', alerts[1].title === '2台足しました');
  check('同じ日に2台：上から 1-1、3-3（読む元の順）、その下に今までの 5(12/1)', A(sh, 2, 1) === '1-1(12/3)七河L3' && A(sh, 22, 1) === '3-3(12/3)自社菌床\n7B' && A(sh, 42, 1) === '5(12/1)七河L3');
  check('同じ日に2台：お手本は 122行目', A(sh, 122, 27) === 'お手本' && blockOk(sh, 122) && A(sh, 102, 1) === '2-1(11/30)七河L3');
}

// ── 5. 自社ロットが後から入った（いなべ 11 に 6P）→ A列を書き直す ─────
{
  const w = world();
  run(w, 'いなべ', []); // まずキーを書き足しておく
  const src = SRC['いなべ'].map((r) => (r.v === '11' ? { ...r, i: '6P' } : r));
  const w2 = { ...w, files: { ...w.files } };
  const id = M.idOf(M.URLS['いなべ']);
  w2.files[id] = M.makeSourceSpreadsheet(id, 'いなべ', src.map((r) => ({ ...r, c: new Date(r.c) })));
  const sh = w.sheets['いなべ'];
  const alerts = run(w2, 'いなべ', ['OK']);
  check('自社ロットが後から入った：確認画面の「A列を書き直す号機（1件）」', /■ A列を書き直す号機（1件）\n　・11\(12\/1\)七河L3 → 11\(12\/1\)七河L3 \/ 6P/.test(alerts[0].msg) && /■ 足す号機（0件）/.test(alerts[0].msg), alerts[0].msg);
  check('自社ロットが後から入った：A列が「号機名（改行）6P」、行は増えない', A(sh, 2, 1) === '11(12/1)七河L3\n6P' && sh.getMaxRows() === 967 && A(sh, 2, 27) === '11|2026-12-01');
  check('自社ロットが後から入った：「0台足しました（A列を書き直した号機：1台）」', alerts[1].title === '0台足しました（A列を書き直した号機：1台）', alerts[1].title);
}

// ── 6. 開始日が直された（いなべ 11 を 12/1 → 12/2）→ 足さずに要確認 ─────
{
  const w = world();
  run(w, 'いなべ', []);
  const src = SRC['いなべ'].map((r) => (r.v === '11' ? { ...r, c: jst(2026, 12, 2), f: '11(12/2)七河L3' } : r));
  const id = M.idOf(M.URLS['いなべ']);
  w.files[id] = M.makeSourceSpreadsheet(id, 'いなべ', src.map((r) => ({ ...r, c: new Date(r.c) })));
  const sh = w.sheets['いなべ'];
  const before = sh.snapshot();
  const alerts = run(w, 'いなべ', ['OK']);
  check('開始日が直された：足さずに「要確認」として一覧に出す', /■ 足す号機（0件）/.test(alerts[0].msg) && /11\(12\/2\)七河L3：要確認：開始日が直された可能性があります（かたまり「11\(12\/1\)七河L3」の日付 2026-12-01 と、読む元の 2026-12-02 が違います）/.test(alerts[0].msg), alerts[0].msg);
  check('開始日が直された：シートは変わらない', sh.snapshot() === before);
  check('開始日が直された：ログに要確認を残す', logRows(w).some((l) => l[3] === '11(12/2)七河L3' && /^要確認/.test(l[4])));
}

// ── 7. 途中の行（V列が空）→ 飛ばして理由を出す。ほかの号機は足す ─────────
{
  const src = { '群馬': [
    { c: jst(2026, 12, 2), f: '7(12/2)七河L3', v: '7' },
    { c: jst(2026, 12, 2), f: '', v: '' }, // 入力途中（V列が空なので F列の式も空）
    ...SRC['群馬'],
  ] };
  const w = world(src);
  const sh = w.sheets['群馬'];
  const alerts = run(w, '群馬', ['OK']);
  check('V列が空の行：「飛ばした行と理由」に行番号と理由', /■ 飛ばした行と理由（1件）\n　・\(号機名なし\)：2026年 5行目：F列（号機）が空・V列（号機番号）が空/.test(alerts[0].msg), alerts[0].msg);
  check('V列が空の行：ほかの新しい号機（7）は足す', alerts[1].title === '1台足しました' && A(sh, 2, 1) === '7(12/2)七河L3' && A(sh, 22, 1) === '10(12/1)七河L3');
}

// ── 8. C列がエラー・F列がエラーの行は飛ばす。対象外の日付の行は出さない ─────
{
  const src = { 'いなべ': [{ c: '#REF!', f: '#REF!', v: '20' }, { c: jst(2026, 11, 29), f: '#N/A', v: '21' }, ...SRC['いなべ']] };
  const w = world(src);
  const alerts = run(w, 'いなべ', ['CANCEL']);
  check('エラーの行：C列がエラーの行は理由付きで出す', /C列（栽培開始日）がエラー/.test(alerts[0].msg), alerts[0].msg);
  check('エラーの行：11/29（対象外の日付）の行は一覧に出さない', !/2026年 5行目/.test(alerts[0].msg));
}

// ── 9. キャンセル → 何も変わらない ────────────────────────────
{
  const src = { 'いなべ': [{ c: jst(2026, 12, 2), f: '14(12/2)七河L3', v: '14' }, ...SRC['いなべ']] };
  const w = world(src);
  const snaps = Object.fromEntries(Object.entries(w.sheets).map(([k, s]) => [k, s.snapshot()]));
  const sheetCount = w.target.sheets.length;
  const alerts = run(w, 'いなべ', ['CANCEL']);
  check('キャンセル：確認画面のあと何も出さない', alerts.length === 1 && alerts[0].set === 'OK_CANCEL');
  check('キャンセル：3つのシートとも変わらない（AA列も足さない）', Object.entries(w.sheets).every(([k, s]) => s.snapshot() === snaps[k]));
  check('キャンセル：取込ログのシートも作らない', w.target.sheets.length === sheetCount && !w.target.getSheetByName('取込ログ'));
}

// ── 10. 拠点のシート以外で押す → 案内だけ ───────────────────────
{
  const w = world();
  const snaps = Object.fromEntries(Object.entries(w.sheets).map(([k, s]) => [k, s.snapshot()]));
  const alerts = run(w, null, [], '実温度と設定温度');
  check('拠点以外のシート：「拠点のシートを開いてから押してください」', alerts.length === 1 && alerts[0].title === '拠点のシートを開いてから押してください');
  check('拠点以外のシート：何も変わらない', Object.entries(w.sheets).every(([k, s]) => s.snapshot() === snaps[k]) && !w.target.getSheetByName('取込ログ'));
}

// ── 11. 1月は前の年の行も読む / URL が空の年は飛ばす ───────────────
{
  const w = world();
  const g = M.loadGas({ target: w.target, files: w.files, now: jst(2027, 1, 10) }); // 2027年の行は URL が空
  w.target.active = w.sheets['いなべ'];
  g.api.gcbImport();
  check('1月：2027年の URL が空でも 2026年の行を読む（新しい号機なし）', g.alerts.length === 1 && g.alerts[0].title === '新しい号機はありません', JSON.stringify(g.alerts));
  const w2 = world();
  const g2 = M.loadGas({ target: w2.target, files: w2.files, now: jst(2027, 2, 1) });
  w2.target.active = w2.sheets['いなべ'];
  g2.api.gcbImport();
  check('2月：今年（2027年）の URL が空なら案内を出して何も変えない', g2.alerts.length === 1 && /今年の読む元（URL）が見つかりません/.test(g2.alerts[0].title) && w2.sheets['いなべ'].getMaxColumns() === 26);
}

// ── 12. かたまりの形が崩れているときは止める ───────────────────────
{
  const w = world();
  const sh = w.sheets['群馬'];
  sh.merges = sh.merges.filter((m) => !(m.r === 22 && m.c === 1));
  const before = sh.snapshot();
  const alerts = run(w, '群馬', []);
  check('形が崩れている：22行目を名指しして止め、何も変えない', alerts.length === 1 && /^22行目からのかたまりの形が崩れています/.test(alerts[0].title) && sh.snapshot() === before);
}

console.log(`\n${ok} OK / ${ng} NG`);
process.exit(ng ? 1 : 0);
