// gas/nantan-weight/live/基準値グラフ.js（【南丹】出荷重量計測表_手入力 ＞ メニュー「◆基準値グラフ」→「グラフを作り直す」）を
// 南丹の作りで確かめる。群馬・いなべと同じ中身のファイルを使う（細かい関数の確かめは tests/gunma-weight にある）。
// 南丹は「重さがすべて手入力で、F列に式のある行が1つもない」ので、ここでは本体（kjRebuild_）を
// 作り物のシートと Sheets API で最後まで動かし、エラーにならないこと・重さの行に何も書き込まないことを確かめる。
// 形は 2026-12-15 にユーザーが実物から読んだ南丹の「基準値_考察」タブ（gid 1573637388。いなべのコピーなので同じ gid）に合わせている：
//   1行目：F1 11/23 〜 M1 11/30 に手入力の日付（その右は空）。2行目は曜日
//   3〜8行目：6商品（M8(A)・M8(B)・L6(A)・L6(B)・2L4(A)・2L4(B)）の重さ。すべて手入力の数字で、F列に式はない。9〜25行目は空
//   重さがあるのは 11/23〜11/29 の7日（11/30 の M列は空）
//   63〜87行目：いなべと同じ作り（G63 は最新10日の式、G65 は $F$3:$BT$25 を見る式）。今のグラフは 11/23〜11/30 の8個
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '../..');
const NANTAN = path.join(ROOT, 'gas/nantan-weight/live/基準値グラフ.js');
const LIVE = path.join(ROOT, 'gas/nantan-weight/live');
const norm = (s) => s.replace(/\r\n/g, '\n');

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('OK  ' + name); } else { fail++; console.log('NG  ' + name + (detail !== undefined ? '  → ' + JSON.stringify(detail) : '')); }
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------- 3拠点で同じ中身 ----------
const src = norm(fs.readFileSync(NANTAN, 'utf8'));
check('南丹の 基準値グラフ.js は群馬と同じ中身', src === norm(fs.readFileSync(path.join(ROOT, 'gas/gunma-weight/live/基準値グラフ.js'), 'utf8')));
check('南丹の 基準値グラフ.js はいなべと同じ中身', src === norm(fs.readFileSync(path.join(ROOT, 'gas/inabe-weight/live/基準値グラフ.js'), 'utf8')));

// ---------- メニューと追加サービス ----------
const csv = norm(fs.readFileSync(path.join(LIVE, 'CSVHHHHMMDD.js'), 'utf8'));
const onOpen = csv.slice(csv.indexOf('function onOpen()'), csv.indexOf('\n}\n', csv.indexOf('function onOpen()')) + 2);
check('onOpen：メニュー「データベースにCSVインポート」は出さない（いなべ のファイルに書き込むため南丹では止めた。verify_nantan_inabe_disabled.js）', !onOpen.includes('データベースにCSVインポート') && !onOpen.includes('importCSVFromFolderver2'), onOpen);
check('onOpen：「◆基準値グラフ」→「グラフを作り直す」を足した', onOpen.includes("ui.createMenu('◆基準値グラフ')\n    .addItem('グラフを作り直す', 'rebuildKijunCharts')"), onOpen);
const onOpenCount = fs.readdirSync(LIVE).filter((f) => f.endsWith('.js')).reduce((n, f) => n + (norm(fs.readFileSync(path.join(LIVE, f), 'utf8')).match(/^function onOpen\(/gm) || []).length, 0);
check('onOpen はプロジェクトに1つだけ', onOpenCount === 1, onOpenCount);
const manifest = JSON.parse(fs.readFileSync(path.join(LIVE, 'appsscript.json'), 'utf8'));
check('appsscript.json：Sheets の追加サービス（v4）', eq(manifest.dependencies.enabledAdvancedServices, [{ userSymbol: 'Sheets', version: 'v4', serviceId: 'sheets' }]));

// ---------- 作り物のシート ----------
const SHEET_ID = 1573637388;
function makeWorld(ctx) {
  const D = (m, d) => vm.runInContext(`new Date(2026,${m - 1},${d})`, ctx);
  const writes = []; // 書き込んだ範囲（基準値_考察 だけ）
  let nextSheetId = 900;
  let nextChartId = 5000;
  const charts = {}; // sheetId → [chart]

  function makeSheet(name, id, maxCols) {
    const cells = new Map(); // 'r,c' → { v, f }
    const sheet = {
      name, id, maxRows: 1000, maxCols, hidden: false, cells,
      getName: () => sheet.name,
      getSheetId: () => sheet.id,
      getMaxColumns: () => sheet.maxCols,
      getMaxRows: () => sheet.maxRows,
      setName: (n) => { sheet.name = n; },
      hideSheet: () => { sheet.hidden = true; },
      activate: () => {},
      insertColumnsAfter: (after, n) => { if (sheet === kj) writes.push({ op: 'insertColumnsAfter', after, n }); sheet.maxCols += n; },
      copyTo: () => { const c = makeSheet('のコピー', nextSheetId++, sheet.maxCols); sheets.push(c); return c; },
      getDataRange: () => range(sheet, 1, 1, 1, 1),
      getRange: (r, c, nr, nc) => (typeof r === 'string' ? range(sheet, +r.slice(1), 1, 1, 1) : range(sheet, r, c, nr || 1, nc || 1)),
    };
    return sheet;
  }
  const get = (sh, r, c) => sh.cells.get(r + ',' + c) || { v: '', f: '' };
  function range(sh, r, c, nr, nc) {
    const grid = (fn) => { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) row.push(fn(r + i, c + j)); out.push(row); } return out; };
    const log = (op) => { if (sh === kj) writes.push({ op, r, c, nr, nc }); };
    return {
      getValues: () => grid((rr, cc) => (sh === kj && rr === 63 ? row63(cc) : get(sh, rr, cc).v)),
      getFormulas: () => grid((rr, cc) => get(sh, rr, cc).f),
      getNumberFormats: () => grid(() => '0.00'),
      getValue: () => get(sh, r, c).v,
      setValue: (v) => { log('setValue'); sh.cells.set(r + ',' + c, { v, f: '' }); },
      setValues: (vals) => { log('setValues'); vals.forEach((row, i) => row.forEach((v, j) => sh.cells.set((r + i) + ',' + (c + j), String(v).startsWith('=') ? { v: '', f: v } : { v, f: '' }))); },
      setNumberFormats: () => log('setNumberFormats'),
      setFormulasR1C1: () => log('setFormulasR1C1'),
      clearContent: () => log('clearContent'),
      copyTo: (dst) => { if (dst && dst.__r) { if (sh === kj) writes.push({ op: 'copyTo', r: dst.__r, c: dst.__c, nr: dst.__nr, nc: dst.__nc }); } },
      __r: r, __c: c, __nr: nr, __nc: nc,
    };
  }

  // 基準値_考察：列は BT（72列）まで
  const kj = makeSheet('基準値_考察', SHEET_ID, 72);
  const dates = [];
  for (let i = 0; i < 8; i++) { dates.push(D(11, 23 + i)); kj.cells.set('1,' + (6 + i), { v: dates[i], f: '' }); }
  // 3〜8行目：F〜L（11/23〜11/29）に手入力の重さ。M（11/30）は空。F列に式はない
  for (let r = 3; r <= 8; r++) for (let i = 0; i < 7; i++) kj.cells.set(r + ',' + (6 + i), { v: 100 + r + i / 10, f: '' });
  for (let r = 3; r <= 8; r++) kj.cells.set(r + ',1', { v: ['M8(A)', 'M8(B)', 'L6(A)', 'L6(B)', '2L4(A)', '2L4(B)'][r - 3], f: '' });
  kj.cells.set('63,7', { v: '', f: '=LET(ds,FILTER($F$1:$BT$1,$F$1:$BT$1<>""),c,COUNT($F$1:$BT$1),i,MAX(0,c-10)+1,IF(i>c,"",INDEX(ds,1,i)))' });
  kj.cells.set('65,7', { v: '', f: '=ARRAYFORMULA(LET(w,IF(G$63="",IF(ROW($A$3:$A$25),""),INDEX($F$3:$BT$25,0,MATCH(G$63,$F$1:$BT$1,0))),s,$C$3:$C$25,g,(s="")+(w=""),IF(g,0,IF(w>=s,100,0))))' });
  // 63行目：G63 の式の結果のまね（1行目が日付で、3〜25行目に数字がある列だけ、古い順に5列おき）
  function row63(cc) {
    if ((cc - 7) % 5 !== 0 || cc < 7) return '';
    const k = (cc - 7) / 5;
    const ds = [];
    for (let col = 6; col <= kj.maxCols; col++) {
      const d = get(kj, 1, col).v;
      if (!(d instanceof ctx.Date)) continue;
      let has = false;
      for (let r = 3; r <= 25; r++) if (typeof get(kj, r, col).v === 'number') has = true;
      if (has) ds.push(d);
    }
    return k < ds.length ? ds[k] : '';
  }

  const sheets = [makeSheet('入力用', 1, 26), makeSheet('データベース', 2, 26), makeSheet('集計表', 3, 100), kj];
  ctx.Date = vm.runInContext('Date', ctx);

  // 今のグラフ：8個（11/23〜11/30。かたまり G・L・Q…）。30行目、460×640、左端が 409px ずつ
  const widths = [null, 120, 60, 60, 60, 60, 180];
  for (let c = 7; c <= 400; c++) widths.push(100);
  const gr = (c0, c1) => ({ sheetId: SHEET_ID, startRowIndex: 63, endRowIndex: 87, startColumnIndex: c0, endColumnIndex: c1 });
  const spec = (b, title) => ({
    title,
    basicChart: {
      chartType: 'BAR', stackedType: 'STACKED',
      domains: [{ domain: { sourceRange: { sources: [gr(5, 6)] } } }],
      series: [0, 1, 2].map((s) => ({ series: { sourceRange: { sources: [gr(b + s, b + s + 1)] } } })),
    },
  });
  charts[SHEET_ID] = [];
  for (let i = 0; i < 8; i++) {
    const x = 540 + 10 + 409 * i;
    let col = 1;
    let left = 0;
    while (left + widths[col] <= x) { left += widths[col]; col++; }
    charts[SHEET_ID].push({ chartId: 100 + i, spec: spec(6 + 5 * i, (11) + '/' + (23 + i) + ' 基準値との差'),
      position: { overlayPosition: { anchorCell: { sheetId: SHEET_ID, rowIndex: 29, columnIndex: col - 1 }, offsetXPixels: x - left, offsetYPixels: 0, widthPixels: 460, heightPixels: 640 } } });
  }

  const ss = {
    getId: () => '10hy_wkpqKY25Hqs8g-o-OZpFkHgJwLy-o0c3qWtlXxs',
    getSheetByName: (n) => sheets.find((s) => s.name === n) || null,
    getSheets: () => sheets.slice(),
    getNumSheets: () => sheets.length,
    insertSheet: (n) => { const s = makeSheet(n, nextSheetId++, 26); sheets.push(s); return s; },
  };
  ctx.SpreadsheetApp = { getActiveSpreadsheet: () => ss, flush: () => {}, CopyPasteType: { PASTE_FORMULA: 'PASTE_FORMULA' } };
  ctx.Sheets = { Spreadsheets: {
    get: (id, opt) => {
      if (opt.ranges) return { sheets: [{ data: [{ columnMetadata: widths.slice(1, kj.maxCols + 1).map((w) => ({ pixelSize: w })) }] }] };
      return { sheets: sheets.map((s) => ({ properties: { sheetId: s.id }, charts: JSON.parse(JSON.stringify(charts[s.id] || [])) })) };
    },
    batchUpdate: (body) => {
      body.requests.forEach((q) => {
        if (q.deleteEmbeddedObject) Object.keys(charts).forEach((k) => { charts[k] = charts[k].filter((c) => c.chartId !== q.deleteEmbeddedObject.objectId); });
        if (q.addChart) {
          const sid = q.addChart.chart.position.overlayPosition.anchorCell.sheetId;
          (charts[sid] = charts[sid] || []).push(Object.assign({ chartId: nextChartId++ }, JSON.parse(JSON.stringify(q.addChart.chart))));
        }
      });
    },
  } };
  return { kj, sheets, charts, writes, D };
}

function load() {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(src + '\nthis.KJ = KJ;', ctx);
  return ctx;
}

// ---------- 1回目（バックアップ・見本も作る） ----------
const ctx = load();
const w = makeWorld(ctx);
let msg = '';
let err = null;
try { msg = ctx.kjRebuild_(w.D(12, 16)); } catch (e) { err = e; }
check('南丹の作り（F列に式のある行が1つもない）でもエラーにならない', !err, err && err.message);
const weightWrites = w.writes.filter((x) => x.r !== undefined && x.r <= 25 && x.r + (x.nr || 1) - 1 >= 3);
check('重さの行（3〜25行目）には何も書き込まない', weightWrites.length === 0, weightWrites);
check('1・2行目にも書き込まない', !w.writes.some((x) => x.r !== undefined && x.r <= 2), w.writes);
check('式を R1C1 で入れる処理も、重さの式のコピーも動かない', !w.writes.some((x) => x.op === 'setFormulasR1C1') && !w.writes.some((x) => x.op === 'copyTo' && x.r < 63));
const lines = msg.split('\n');
check('結果：グラフを 7 個作りました（11/23 〜 11/29）', lines.includes('グラフを 7 個作りました（11/23 〜 11/29）。'), lines);
check('結果：7 個とも予定どおりで重なっていない', lines.includes('置き場所の確認：7 個とも、予定どおりの列・ずらし量に置かれ、重なっていません。'), lines);
check('結果：使った範囲の右端は M 列（11/30）', lines.includes('使った範囲の右端：M 列（11/30）'), lines);
check('結果：「重さの式を入れました」「手で入れた値」「#ERROR!」の文は出ない', !/重さの式を入れました|手で入れた値|#ERROR!/.test(msg), lines);
check('結果：バックアップ「基準値_考察_バックアップ_1216」を作った（押した日）', msg.includes('「基準値_考察_バックアップ_1216」') && w.sheets.some((s) => s.name === '基準値_考察_バックアップ_1216' && s.hidden));
check('結果：見本と並べ方を保存（409px ごと）', msg.includes('見本のグラフと並べ方を「基準値_考察_ひな形」') && msg.includes('409px ごと'), lines);

const after = w.charts[SHEET_ID];
check('今の8個は消え、7個だけ残る', after.length === 7 && after.every((c) => c.chartId >= 5000));
const blocks = after.map((c) => c.spec.basicChart.series[0].series.sourceRange.sources[0].startColumnIndex + 1);
check('k 番目のグラフはかたまり k（G・L・Q・V・AA・AF・AK 列）', eq(blocks, [7, 12, 17, 22, 27, 32, 37]), blocks);
check('タイトルは 11/23〜11/29', eq(after.map((c) => c.spec.title), ['11/23', '11/24', '11/25', '11/26', '11/27', '11/28', '11/29'].map((d) => d + ' 基準値との差')));
check('大きさは見本と同じ 460×640、30行目', after.every((c) => c.position.overlayPosition.widthPixels === 460 && c.position.overlayPosition.heightPixels === 640 && c.position.overlayPosition.anchorCell.rowIndex === 29));
const W = [null, 120, 60, 60, 60, 60, 180];
for (let c = 7; c <= 400; c++) W.push(100);
const lefts = after.map((c) => ctx.kjLeftPx_(W, c.position.overlayPosition.anchorCell.columnIndex + 1) + c.position.overlayPosition.offsetXPixels);
check('左端は 550px から 470px ずつ（重ならない）', eq(lefts, [0, 1, 2, 3, 4, 5, 6].map((i) => 550 + 470 * i)), lefts);
check('列は BT の中に収まるので足さない', !w.writes.some((x) => x.op === 'insertColumnsAfter'));
const g63 = w.kj.cells.get('63,7').f;
check('G63 は新しい式（範囲は F1:M1・F3:M25）', g63.includes('d,$F$1:$M$1') && g63.includes('BYCOL($F$3:$M$25,'), g63);
check('G65 は範囲だけ M 列までに直す', w.kj.cells.get('65,7').f.includes('INDEX($F$3:$M$25,0,MATCH(G$63,$F$1:$M$1,0))'));
check('手入力の重さ（F3〜L8）はそのまま', w.kj.cells.get('3,6').v === 103 && w.kj.cells.get('8,12').v === 108.6 && !w.kj.cells.has('3,13'));

// ---------- 2回目（見本・バックアップはもうある。12/1 に重さを手で入れた） ----------
w.kj.cells.set('1,14', { v: w.D(12, 1), f: '' });
w.kj.cells.set('5,14', { v: 110.5, f: '' });
w.writes.length = 0;
let msg2 = '';
let err2 = null;
try { msg2 = ctx.kjRebuild_(w.D(12, 17)); } catch (e) { err2 = e; }
check('2回目もエラーにならない（見本のタブを使う）', !err2, err2 && err2.message);
check('2回目：バックアップは新しく作らない', !msg2.includes('元に戻す用に') && w.sheets.filter((s) => s.name.startsWith('基準値_考察_バックアップ_')).length === 1);
check('2回目：11/30 は飛ばし、12/1 まで8個（11/23 〜 12/1）', msg2.includes('グラフを 8 個作りました（11/23 〜 12/1）。') && w.charts[SHEET_ID].length === 8, msg2.split('\n'));
check('2回目：重さの行には書き込まない', !w.writes.some((x) => x.r !== undefined && x.r <= 25 && x.r + (x.nr || 1) - 1 >= 3));
check('2回目：大きさは見本の 460×640 のまま', w.charts[SHEET_ID].every((c) => c.position.overlayPosition.heightPixels === 640));

console.log(`\n${pass} OK / ${fail} NG`);
process.exit(fail ? 1 : 0);
