// gas/gunma-weight/live/基準値グラフ.js（【群馬】出荷重量計測表 ＞ メニュー「基準値グラフ」→「グラフを作り直す」）の
// シートに触らない関数を Node で確かめる。
// 形は 2026-12-15 にユーザーが実物から読んだ「基準値_考察」タブ（gid 478679182）に合わせている：
//   F1〜AB1 に手入力の日付（11/23〜12/15）、3〜23行目に商品ごとの重さ（F3〜F23 に式。F24・F25 は空、25行目の A〜E は説明の文）、C列が基準値
//   63行目：表示する日付（G63・L63…5列おき）、64行目：見出し、65〜87行目：値（G65〜K65 の ARRAYFORMULA が広がる）
//   F64〜F87：商品名＋基準値のラベル（グラフの縦軸）
//   グラフは10個。横向きの積み上げ棒。どれも 63〜87行目の5列のかたまり1つずつを使う。大きさ 460×640px、31行目あたりに横1行
// グラフの設定（spec）は Sheets API の EmbeddedChart の形（basicChart・domains・series・sourceRange.sources の GridRange）
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = path.join(__dirname, '../../gas/gunma-weight/live/基準値グラフ.js');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(SRC, 'utf8') + '\nthis.KJ = KJ;', ctx);

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('OK  ' + name); } else { fail++; console.log('NG  ' + name + (detail !== undefined ? '  → ' + JSON.stringify(detail) : '')); }
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// vm の中で作った日付（instanceof Date を合わせるため）
const D = (y, m, d) => vm.runInContext(`new Date(${y},${m - 1},${d})`, ctx);

const SHEET_ID = 478679182;
const OTHER_ID = 725389326; // 集計表

// ---------- 列の名前 ----------
check('列の名前：6→F、72→BT、27→AA、371→NG', eq([6, 72, 27, 371].map(ctx.kjColLetter_), ['F', 'BT', 'AA', 'NG']));
check('スクリプトに日付を自動で並べる式（SEQUENCE・MAP）が残っていない', !/SEQUENCE|kjFormulaF1_|kjFormulaF2_|TODAY\(\)/.test(fs.readFileSync(SRC, 'utf8')));

// ---------- 範囲の右端（1行目は手入力） ----------
// 1行目を F列から読んだ値。F〜AB に 11/23〜12/15 を手入力（実物と同じ）、その右は空
const row1 = [];
for (let i = 0; i < 23; i++) row1.push(D(2026, 11, 23 + i));
for (let i = 0; i < 49; i++) row1.push(''); // AC〜BT は空
const e1 = ctx.kjFindRightEdge_(row1, 6);
check('手入力の 11/23〜12/15（F〜AB）→ 右端は AB 列・12/15', ctx.kjColLetter_(e1.lastCol) === 'AB' && e1.lastDate.getDate() === 15 && e1.ignored.length === 0, [e1.lastCol, e1.ignored]);

// 途中に空いた列（AC〜AE）と、日付でない値（AF に「予備」・AG に数字 5）があり、AH に 12/20
const row2 = row1.slice(0, 23).concat(['', '', '', '予備', 5, D(2026, 12, 20), '', '']);
const e2 = ctx.kjFindRightEdge_(row2, 6);
check('空いた列は飛ばし、いちばん右の日付（AH・12/20）が右端', ctx.kjColLetter_(e2.lastCol) === 'AH' && e2.lastDate.getDate() === 20, e2.lastCol);
check('日付でない値（AF「予備」・AG 5）は右端に使わず、場所を返す', eq(e2.ignored.map((x) => ctx.kjColLetter_(x.col) + x.row + ':' + x.value), ['AF1:予備', 'AG1:5']));
check('日付でない値の場所を画面用に並べる', ctx.kjPlaces_(e2.ignored) === 'AF1（予備）、AG1（5）', ctx.kjPlaces_(e2.ignored));

// いちばん右が日付でない値でも、右端はその左の日付
const e3 = ctx.kjFindRightEdge_(row1.slice(0, 23).concat(['メモ']), 6);
check('いちばん右が「メモ」なら、右端は AB（12/15）', ctx.kjColLetter_(e3.lastCol) === 'AB');

// BT より右（CB 列＝80列目）に日付がある
const row4 = [];
for (let c = 6; c <= 80; c++) row4.push(c === 6 ? D(2026, 11, 23) : (c === 80 ? D(2027, 2, 10) : ''));
const e4 = ctx.kjFindRightEdge_(row4, 6);
check('BT より右の CB 列に日付 → 右端は CB（決め打ちの BT で切らない）', ctx.kjColLetter_(e4.lastCol) === 'CB' && e4.lastDate.getMonth() === 1, e4.lastCol);

check('1行目に日付が1つもない → 右端なし', ctx.kjFindRightEdge_(['', '見出し', ''], 6).lastCol === 0);

// ---------- 3〜25行目：空いたセルにだけ式 ----------
// G〜I の3列 × 3〜25行目。G はもう式がある、H は空（ただし H10 に手入力 98.2）、I は全部空
const F5 = '=LET(h,MATCH("商品名(パック重量)",\'集計表\'!$A:$A,0),r,h+MATCH($A5,INDEX(\'集計表\'!$A:$A,h+1):INDEX(\'集計表\'!$A:$A,ROWS(\'集計表\'!$A:$A)),0),c,MATCH(G$1,INDEX(\'集計表\'!$1:$1000,h,0),0),v,INDEX(\'集計表\'!$1:$1000,r,c),IFERROR(IF(v="","",v),""))';
const fF = [];
const fV = [];
for (let r = 0; r < 23; r++) {
  fF.push([F5, '', '']);
  fV.push([r === 2 ? 103.66 : '', r === 7 ? 98.2 : '', '']);
}
const plan = ctx.kjFillPlan_(fF, fV, 3, 7);
check('式が入っている列（G）には何もしない', plan.segments.every((s) => s.col !== 7));
check('H：手入力の H10 を避けて、H3〜H9・H11〜H25 の2つに分けて式を入れる', eq(plan.segments.filter((s) => s.col === 8).map((s) => [s.row, s.len]), [[3, 7], [11, 15]]), plan.segments);
check('I：全部空いているので I3〜I25 にまとめて入れる', eq(plan.segments.filter((s) => s.col === 9).map((s) => [s.row, s.len]), [[3, 23]]));
check('手で入れた値（H10 の 98.2）は上書きせず、場所を返す', plan.manual.length === 1 && ctx.kjPlaces_(plan.manual) === 'H10（98.2）', plan.manual);
check('式の結果の値（G5 の 103.66）は手入力と数えない', !plan.manual.some((m) => m.col === 7));
const many21 = [];
for (let i = 0; i < 25; i++) many21.push({ row: 3 + (i % 23), col: 8, value: i });
check('手入力の場所が多いときは20か所まで出して「ほか」', /ほか 5 か所$/.test(ctx.kjPlaces_(many21)));

// ---------- 式 ----------
const g63 = ctx.kjFormulaG63_('AB', 100);
check('G63：日付 F1:AB1、重さ F3:AB25（右端は1行目から決めた列）', g63.includes('d,$F$1:$AB$1') && g63.includes('BYCOL($F$3:$AB$25,LAMBDA(c,COUNT(c)>0))'), g63);
check('G63：1行目が数値（日付）の列だけ。空いた列・文字は落とす', g63.includes('FILTER(d,ISNUMBER(d),BYCOL('), g63);
check('G63：5列おきに k 番目、上限100を超えたら古い日を飛ばす', g63.includes('(COLUMN()-COLUMN($G$63))/5+1+MAX(0,n-100)'), g63);

// 実物の G65 の式（ユーザーが読んだもの）
const G65 = '=ARRAYFORMULA(LET(w,IF(G$63="",IF(ROW($A$3:$A$25),""),INDEX($F$3:$BT$25,0,MATCH(G$63,$F$1:$BT$1,0))),s,$C$3:$C$25,g,(s="")+(w=""),IF(g,0,IF(w>=s,100,0))))';
const g65new = ctx.kjRewriteRanges_(G65, 'AB');
check('G65：$F$3:$BT$25 → $F$3:$AB$25、$F$1:$BT$1 → $F$1:$AB$1', g65new.includes('INDEX($F$3:$AB$25,0,') && g65new.includes('MATCH(G$63,$F$1:$AB$1,0)') && !g65new.includes('$BT$'), g65new);
check('G65：$A$3:$A$25・$C$3:$C$25 は変えない', g65new.includes('ROW($A$3:$A$25)') && g65new.includes('s,$C$3:$C$25'), g65new);
check('2回目（右端が CB に広がった）も直せる', ctx.kjRewriteRanges_(g65new, 'CB').includes('INDEX($F$3:$CB$25,0,'));

const G64 = '=IF(G$63="","",TEXT(G$63,"m/d"))&" 基準値まで(%)"';
const block = ctx.kjRewriteBlock_(
  [['=LET(ds,FILTER($F$1:$BT$1,$F$1:$BT$1<>""),c,COUNT($F$1:$BT$1),i,MAX(0,c-10)+1,IF(i>c,"",INDEX(ds,1,i)))', '', '', '', ''],
    [G64, '=IF(G$63="","",TEXT(G$63,"m/d"))&" 基準値未満(%)"', '', '', ''],
    [G65, '', '', '', '']],
  [['', '', '', '', 'メモ'], ['', '', '', '', ''], ['', '', '', '', '']],
  'AB', 100);
check('かたまり：G63 は新しい式に入れ替える', block[0][0] === g63, block[0][0]);
check('かたまり：G64 の見出しの式はそのまま', block[1][0] === G64);
check('かたまり：G65 は範囲だけ直す', block[2][0] === g65new);
check('かたまり：式でない値（K63 のメモ）は消さない', block[0][4] === 'メモ');

// ---------- グラフにする日 ----------
// 1行目：F〜AB に手入力の 11/23〜12/15（右端 AB まで読む）。3〜25行目の重さは数字か ''
const dates = row1.slice(0, 23);
const blankW = (n) => {
  const w = [];
  for (let r = 0; r < 23; r++) { const row = []; for (let c = 0; c < n; c++) row.push(''); w.push(row); }
  return w;
};
const weights = blankW(23);
weights[2][0] = 83.41;   // 11/23 A3
weights[5][1] = 103.66;  // 11/24 A5
weights[0][3] = 132.2;   // 11/26 秀M8
// 11/25 は重さなし（全部 ''）
weights[14][22] = 238.78; // 12/15 2L6-8
const pk = ctx.kjPickDates_(dates, weights, 100);
check('重さが1つでもある日だけ、古い日から順（11/23・11/24・11/26・12/15）', eq(pk.picked.map((p) => p.label), ['11/23', '11/24', '11/26', '12/15']), pk.picked.map((p) => p.label));
check('重さのない日（11/25）は入らない', pk.total === 4 && pk.dropped.length === 0);

// 途中に空いた列・日付でない値がある1行目（row2：…AB 12/15、AC〜AE 空、AF「予備」、AG 5、AH 12/20）。
// AF・AG の列に手で重さを入れていても、日付でないので使わない。AH（12/20）は手入力の重さ 210.5 だけでも入る
const w2 = blankW(row2.length);
w2[14][22] = 238.78;  // AB 12/15
w2[3][26] = 99.9;     // AF（「予備」）に手入力
w2[3][27] = 88.8;     // AG（5）に手入力
w2[10][28] = 210.5;   // AH 12/20 に手入力
const pk3 = ctx.kjPickDates_(row2, w2, 100);
check('空いた列・日付でない列は飛ばし、12/15 の次は 12/20', eq(pk3.picked.map((p) => p.label).slice(-2), ['12/15', '12/20']) && pk3.total === 2, pk3.picked.map((p) => p.label));

const many = [];
const manyW = [[]];
for (let i = 0; i < 105; i++) { many.push(D(2026, 11, 23 + i)); manyW[0].push(100 + i); }
const pk2 = ctx.kjPickDates_(many, manyW, 100);
check('105日あれば、新しい日から100個（いちばん古いのは6日目の11/28）', pk2.total === 105 && pk2.picked.length === 100 && pk2.picked[0].label === '11/28' && pk2.picked[99].label === '3/7', [pk2.picked[0].label, pk2.picked[99].label]);
check('作らなかった5日は 11/23〜11/27', eq(pk2.dropped.map((p) => p.label), ['11/23', '11/24', '11/25', '11/26', '11/27']));

// ---------- グラフの設定 ----------
const gr = (sheetId, c0, c1) => ({ sheetId, startRowIndex: 63, endRowIndex: 87, startColumnIndex: c0, endColumnIndex: c1 });
function makeSpec(blockStart0, title) { // blockStart0：かたまりの始まりの列（0始まり。G＝6）
  const b = blockStart0;
  return {
    title,
    basicChart: {
      chartType: 'BAR',
      stackedType: 'STACKED',
      legendPosition: 'BOTTOM_LEGEND',
      headerCount: 1,
      axis: [{ position: 'BOTTOM_AXIS', title: '%' }, { position: 'LEFT_AXIS' }],
      domains: [{ domain: { sourceRange: { sources: [gr(SHEET_ID, 5, 6)] } } }], // F64:F87（商品名ラベル）
      series: [
        { series: { sourceRange: { sources: [gr(SHEET_ID, b, b + 1)] } }, targetAxis: 'BOTTOM_AXIS', colorStyle: { rgbColor: { green: 0.6, blue: 0.3 } },
          dataLabel: { type: 'CUSTOM', placement: 'INSIDE_END', customLabelData: { sourceRange: { sources: [gr(SHEET_ID, b + 4, b + 5)] } } } },
        { series: { sourceRange: { sources: [gr(SHEET_ID, b + 1, b + 2)] } }, targetAxis: 'BOTTOM_AXIS',
          dataLabel: { type: 'CUSTOM', customLabelData: { sourceRange: { sources: [gr(SHEET_ID, b + 3, b + 4)] } } } },
        { series: { sourceRange: { sources: [gr(SHEET_ID, b + 2, b + 3)] } }, targetAxis: 'BOTTOM_AXIS', colorStyle: { rgbColor: { red: 0.9 } } },
      ],
    },
    hiddenDimensionStrategy: 'SKIP_HIDDEN_ROWS_AND_COLUMNS',
  };
}
const spec1 = makeSpec(6, '12/6 基準値との差');
check('見本のかたまり：G列から始まる → 7', ctx.kjBlockStartCol_(spec1, SHEET_ID) === 7);
check('3つ目のかたまり（Q列から）→ 17', ctx.kjBlockStartCol_(makeSpec(16, ''), SHEET_ID) === 17);

const shifted = ctx.kjShiftSpec_(spec1, SHEET_ID, 10);
check('ずらす：系列 G→Q（+10列）', shifted.basicChart.series[0].series.sourceRange.sources[0].startColumnIndex === 16 && shifted.basicChart.series[0].series.sourceRange.sources[0].endColumnIndex === 17);
check('ずらす：データラベル（K列の重量）も +10列', shifted.basicChart.series[0].dataLabel.customLabelData.sourceRange.sources[0].startColumnIndex === 20);
check('ずらす：縦軸の商品名（F列）は動かさない', shifted.basicChart.domains[0].domain.sourceRange.sources[0].startColumnIndex === 5);
check('ずらす：色・凡例・積み上げ・軸はそのまま', eq(shifted.basicChart.series[2].colorStyle, spec1.basicChart.series[2].colorStyle) && shifted.basicChart.legendPosition === 'BOTTOM_LEGEND' && shifted.basicChart.stackedType === 'STACKED' && eq(shifted.basicChart.axis, spec1.basicChart.axis));
check('ずらす：見本そのものは変えない', spec1.basicChart.series[0].series.sourceRange.sources[0].startColumnIndex === 6);
const other = makeSpec(6, '');
other.basicChart.series[0].series.sourceRange.sources[0].sheetId = OTHER_ID;
check('ずらす：ほかのタブ（集計表）を指す範囲は動かさない', ctx.kjShiftSpec_(other, SHEET_ID, 10).basicChart.series[0].series.sourceRange.sources[0].startColumnIndex === 6);

check('タイトルの日付を置き換える', ctx.kjRetitle_('12/6 基準値との差', '11/23') === '11/23 基準値との差');
check('タイトルに日付がなければそのまま', ctx.kjRetitle_('基準値との差', '11/23') === '基準値との差');

// ---------- 並べ方 ----------
// 列の幅：A 120、B〜E 60、F 180、G から右 100（1始まり）
const widths = [null, 120, 60, 60, 60, 60, 180];
for (let c = 7; c <= 600; c++) widths.push(100);
const P = (col, offX) => ({ col, row: 31, offX, offY: 5, w: 460, h: 640 });

// (1) 3列ごと・同じずらし量（グラフ幅 460 より間隔 300 が狭く、少しずつ重なる）
const colPos = [];
for (let i = 0; i < 10; i++) colPos.push(P(7 + 3 * i, 10));
const lc = ctx.kjDetectLayout_(colPos, widths);
check('並べ方：同じずらし量で3列ごと → 列の決まり', lc.mode === 'col' && lc.dc === 3 && lc.offX === 10 && lc.col0 === 7 && lc.row === 31 && lc.w === 460 && lc.h === 640, lc);
const k12 = ctx.kjPosition_(lc, 12, widths);
check('列の決まり：12個目は G＋33列（AN 列）・ずらし10px・31行目', k12.col === 40 && k12.offX === 10 && k12.row === 31 && k12.offY === 5, k12);

// (2) 列はばらばらだが、左端が 350px ずつ
const pxPos = [P(7, 0), P(10, 50), P(14, 0), P(17, 50)];
const lp = ctx.kjDetectLayout_(pxPos, widths);
check('並べ方：左端が 350px ずつ → ピクセルの決まり', lp.mode === 'px' && lp.dx === 350, lp);
const left7 = 120 + 60 * 4 + 180; // G列の左端 540px
check('ピクセルの決まり：1つ目の左端は G列の左端', lp.x0 === left7);
const k5 = ctx.kjPosition_(lp, 5, widths);
check('ピクセルの決まり：5個目は 540＋1400＝1940px → U列（左端1940px）の0px', k5.col === 21 && k5.offX === 0, k5);

// (3) 決まりが読み取れない → 1つ目と2つ目のずれ
const odd = [P(7, 0), P(10, 0), P(15, 30), P(16, 0)];
const lo = ctx.kjDetectLayout_(odd, widths);
check('並べ方：決まりが読み取れない → 1つ目と2つ目のずれ（300px）', lo.mode === 'px-first2' && lo.dx === 300, lo);

// ---------- グラフを作る要求 ----------
const reqs = ctx.kjBuildChartRequests_({
  spec: spec1, tplBlockCol: 7, sheetId: SHEET_ID, layout: lc, widths,
  labels: ['11/23', '11/24', '11/26'], deleteIds: [111, 222],
});
check('要求：先に今のグラフを全部消す（2個）', reqs.length === 5 && reqs[0].deleteEmbeddedObject.objectId === 111 && reqs[1].deleteEmbeddedObject.objectId === 222);
const adds = reqs.slice(2).map((r) => r.addChart.chart);
check('要求：古い日から順に作る（後から作るほど上に重なる）', eq(adds.map((c) => c.spec.title), ['11/23 基準値との差', '11/24 基準値との差', '11/26 基準値との差']));
check('要求：k 番目はかたまり k（G・L・Q 列）を使う', eq(adds.map((c) => c.spec.basicChart.series[0].series.sourceRange.sources[0].startColumnIndex), [6, 11, 16]));
check('要求：縦軸の商品名はどれも F列', adds.every((c) => c.spec.basicChart.domains[0].domain.sourceRange.sources[0].startColumnIndex === 5));
const ov = adds.map((c) => c.position.overlayPosition);
check('要求：置き場所は G・J・M 列、31行目、ずらし 10px・5px、大きさ 460×640', eq(ov.map((o) => o.anchorCell.columnIndex), [6, 9, 12]) && ov.every((o) => o.anchorCell.rowIndex === 30 && o.offsetXPixels === 10 && o.offsetYPixels === 5 && o.widthPixels === 460 && o.heightPixels === 640 && o.anchorCell.sheetId === SHEET_ID));
// 見本が2つ目のかたまり（L列）を使っていた場合も、k 番目はかたまり k になる
const reqs2 = ctx.kjBuildChartRequests_({ spec: makeSpec(11, ''), tplBlockCol: 12, sheetId: SHEET_ID, layout: lc, widths, labels: ['11/23'], deleteIds: [] });
check('見本が L列のかたまりでも、1つ目は G列から', reqs2[0].addChart.chart.spec.basicChart.series[0].series.sourceRange.sources[0].startColumnIndex === 6);

// ---------- 2026-12-15 実物で動かして見つかった問題の直し ----------
// 実物：12/14 まで重さのある日が13日（11/23〜11/30、12/3、12/4、12/7、12/10、12/14）。
// 63〜87行目のかたまりは G〜BS 列（13日×5列）。タブの列も BS（71列）で終わっていた

// (A) 列が足りない（前の版は「グラフを付けるセルの列」までしか足しておらず、グラフの幅の分が入っていなかった）
const wBS = [null, 120, 60, 60, 60, 60, 180]; // A〜F。G〜BS は 80px（列は BS まで＝71列）
for (let c = 7; c <= 71; c++) wBS.push(80);
const sheetPxBS = ctx.kjLeftPx_(wBS, 72);
const lcOld = ctx.kjDetectLayout_(colPos, wBS); // 見本の10個：3列ごと・ずらし10px
const lpOld = Object.assign({}, lcOld, { mode: 'px', dx: 400 }); // 前の版の例：左端が 400px ずつ（幅 460 より狭いので少しずつ重なる）
const old13 = ctx.kjPosition_(lpOld, 13, wBS);
const old13Right = ctx.kjLeftPx_(wBS, old13.col) + old13.offX + old13.w;
check('前の版の原因：13個目を付けるセルは BS より左（列は足されない）が、グラフの右端は BS の外にはみ出す', old13.col <= 71 && old13Right > sheetPxBS, [ctx.kjColLetter_(old13.col), old13Right, sheetPxBS]);

const sp = ctx.kjSpacedLayout_(lcOld, 10);
check('重ならない並べ方：1つ目の左端・31行目・大きさ 460×640 は見本のまま、間隔は 460＋10＝470px', sp.mode === 'px' && sp.x0 === lcOld.x0 && sp.dx === 470 && sp.row === 31 && sp.offY === 5 && sp.w === 460 && sp.h === 640, sp);
const right13 = ctx.kjChartsRightPx_(sp, 13);
check('13個並べたときの右端：550＋12×470＋460＝6650px', right13 === 6650, right13);
check('グラフがない日は右端 0', ctx.kjChartsRightPx_(sp, 0) === 0);
const needCols = ctx.kjColumnsFor_(wBS, right13 + 200);
// A〜BS で 5740px。6850px までは、足す列を 100px として 12列 → 83列（CE 列）
check('列が足りないとき：右端＋余裕200px（6850px）まで入る列の数は 83（CE 列まで、12列足す）', needCols === 83 && ctx.kjColLetter_(needCols) === 'CE', needCols);
check('列が足りているときは、今ある列の数以下', ctx.kjColumnsFor_(widths, 3000) <= 600 && ctx.kjLeftPx_(widths, ctx.kjColumnsFor_(widths, 3000) + 1) >= 3000);
check('隠した列（幅 0）は数に入れても幅は増えない', ctx.kjColumnsFor_([null, 100, 0, 100], 150) === 3);

// 足したあとの幅（CE まで）で13個の置き場所を決める
const wCE = wBS.slice();
for (let c = 72; c <= 83; c++) wCE.push(100);
const labels13 = ['11/23', '11/24', '11/25', '11/26', '11/27', '11/28', '11/29', '11/30', '12/3', '12/4', '12/7', '12/10', '12/14'];
const plan13 = labels13.map((l, i) => ctx.kjPosition_(sp, i + 1, wCE));
const lefts13 = plan13.map((p) => ctx.kjLeftPx_(wCE, p.col) + p.offX);
check('13個の左端は 550px から 470px ずつ', lefts13.every((x, i) => x === 550 + 470 * i), lefts13);
check('どのグラフも、付けたセルの中のずらし量（0〜列の幅未満）で付ける', plan13.every((p) => p.offX >= 0 && p.offX < wCE[p.col]), plan13.map((p) => [p.col, p.offX]));
check('12/14 のグラフの右端がタブの右端より内側', lefts13[12] + 460 <= ctx.kjLeftPx_(wCE, 84), [lefts13[12] + 460, ctx.kjLeftPx_(wCE, 84)]);

const reqs13 = ctx.kjBuildChartRequests_({ spec: spec1, tplBlockCol: 7, sheetId: SHEET_ID, layout: sp, widths: wCE, labels: labels13, deleteIds: [] });
const ov13 = reqs13.map((r) => r.addChart.chart.position.overlayPosition);
check('要求：13個とも予定の列・ずらし量で作る', eq(ov13.map((o) => [o.anchorCell.columnIndex + 1, o.offsetXPixels]), plan13.map((p) => [p.col, p.offX])));
check('要求：k 番目のグラフはかたまり k（12/14 は BO 列から）', reqs13[12].addChart.chart.spec.basicChart.series[0].series.sourceRange.sources[0].startColumnIndex === 7 + 5 * 12 - 1);

// (B) 作ったあとの確かめ
const ok13 = ctx.kjCheckPlacement_(plan13, plan13.map((p) => Object.assign({}, p)), wCE, labels13);
check('確かめ：予定どおりなら問題なし', ok13.problems.length === 0, ok13.problems);
// 前の実物のように、はみ出したグラフがタブの右端に押し込まれた場合
const shoved = plan13.map((p) => Object.assign({}, p));
shoved[12] = Object.assign({}, plan13[12], { col: plan13[11].col, offX: plan13[11].offX + 50 });
const ng13 = ctx.kjCheckPlacement_(plan13, shoved, wCE, labels13);
check('確かめ：12/14 が予定と違う列にあれば知らせる', ng13.problems.some((s) => s.startsWith('12/14：予定 ')), ng13.problems);
check('確かめ：12/14 が左隣（12/10）と重なっていれば知らせる', ng13.problems.some((s) => /^12\/14：左隣（12\/10）と 410px 重なっています$/.test(s)), ng13.problems);
check('確かめ：グラフの数が違えば知らせる', ctx.kjCheckPlacement_(plan13, plan13.slice(0, 12), wCE, labels13).problems[0] === 'グラフの数：予定 13 個、実際 12 個');

// (C) #ERROR!（F列の式の LET の名前 r・c が R1C1 形式で写すと壊れる）。前の版が壊した式は、F列に式がある行（ここでは 22・23行目）で入れ直す
check('3〜25行目の式は R1C1 形式で写さない（コピー＆貼り付けで写す）', !/FormulasR1C1/.test(fs.readFileSync(SRC, 'utf8')) && /copyTo\(r, SpreadsheetApp\.CopyPasteType\.PASTE_FORMULA/.test(fs.readFileSync(SRC, 'utf8')));
// F列：3〜23行目に式、24・25行目は空（実物と同じ）
const srcF = [];
for (let r = 3; r <= 25; r++) srcF.push(r <= 23 ? F5 : '');
const eF = [];
const eV = [];
for (let r = 0; r < 23; r++) {
  eF.push([F5, r === 19 || r === 20 ? '=LET(h,1,R,2,C,3,R)' : F5]);
  eV.push(['', r === 19 || r === 20 ? '#ERROR!' : (r === 4 ? '#N/A' : '')]);
}
const ePlan = ctx.kjFillPlan_(eF, eV, 3, 28, srcF); // AB・AC 列
check('#ERROR! になっている式（AC22・AC23）だけを入れ直す', eq(ePlan.segments, [{ row: 22, col: 29, len: 2 }]) && eq(ePlan.repaired.map((x) => ctx.kjColLetter_(x.col) + x.row), ['AC22', 'AC23']), ePlan);
check('#ERROR! 以外（#N/A などの式の結果・正しい式）はそのまま', ePlan.manual.length === 0 && !ePlan.segments.some((s) => s.col === 28));

// (D) 式を写すのは F列に式がある行だけ（実物：重さの式は 3〜23行目。F24・F25 は空、25行目の A〜E は説明の文）
const dF = [];
const dV = [];
for (let r = 3; r <= 25; r++) {
  // AC・AD の2列。AC は全部空。AD は AD10 が #ERROR!、AD24 にも #ERROR!（F列が空の行）、AD25 に文字
  dF.push(['', r === 10 || r === 24 ? '=LET(h,1,R,2,C,3,R)' : '']);
  dV.push(['', r === 10 || r === 24 ? '#ERROR!' : (r === 25 ? '一致＝名前がそのまま見つかった' : '')]);
}
const dPlan = ctx.kjFillPlan_(dF, dV, 3, 29, srcF);
check('F列に式がある 3〜23行目だけに式を入れる（AC3〜AC23）', eq(dPlan.segments.filter((s) => s.col === 29).map((s) => [s.row, s.len]), [[3, 21]]), dPlan.segments);
check('F列が空の行（24・25行目）には何も入れない', dPlan.segments.every((s) => s.row + s.len - 1 <= 23), dPlan.segments);
check('#ERROR! の入れ直しも F列に式がある行だけ（AD10 は入れ直す、AD24 はしない）', eq(dPlan.repaired.map((x) => ctx.kjColLetter_(x.col) + x.row), ['AD10']) && eq(dPlan.segments.filter((s) => s.col === 30).map((s) => [s.row, s.len]), [[3, 21]]), [dPlan.repaired, dPlan.segments]);
check('F列が空の行の値（AD25 の文字）は手入力の値として知らせない', dPlan.manual.length === 0, dPlan.manual);
check('3〜25行目の式をコピーするとき、F列の式を読んで行を決めている', /srcFormulas = srcRange\.getFormulas\(\)/.test(fs.readFileSync(SRC, 'utf8')) && /kjFillPlan_\(tgt\.getFormulas\(\), tgt\.getValues\(\), KJ\.WEIGHT_TOP, KJ\.DATE_COL \+ 1, srcFormulas\)/.test(fs.readFileSync(SRC, 'utf8')));

// (E) グラフの大きさは見本（ひな形タブのグラフ）と同じ。実物は 460×640
const tplChart = { chartId: 9, spec: spec1, position: { overlayPosition: { anchorCell: { sheetId: 1, rowIndex: 3, columnIndex: 0 }, widthPixels: 460, heightPixels: 640 } } };
const savedLayout = Object.assign({}, lcOld, { w: 460, h: 300 }); // 記録の数字（460×300）が見本と違っていても
const sized = ctx.kjLayoutWithSize_(savedLayout, tplChart);
check('大きさ：見本のグラフの 460×640 を使う（並べ方の記録の数字より優先）', sized.w === 460 && sized.h === 640 && sized.x0 === savedLayout.x0 && sized.row === savedLayout.row, sized);
const sp640 = ctx.kjSpacedLayout_(sized, 10);
const reqs640 = ctx.kjBuildChartRequests_({ spec: spec1, tplBlockCol: 7, sheetId: SHEET_ID, layout: sp640, widths: wCE, labels: labels13, deleteIds: [] });
check('大きさ：作る13個とも 460×640', reqs640.every((r) => r.addChart.chart.position.overlayPosition.widthPixels === 460 && r.addChart.chart.position.overlayPosition.heightPixels === 640));
check('大きさ：見本の幅が変われば間隔も変わる（幅 500 → 510px ごと）', ctx.kjSpacedLayout_(ctx.kjLayoutWithSize_(savedLayout, { position: { overlayPosition: { widthPixels: 500, heightPixels: 640 } } }), 10).dx === 510);
check('見本を読むとき、大きさは見本のグラフから取る', /layout: kjLayoutWithSize_\(saved\.layout, charts\[0\]\)/.test(fs.readFileSync(SRC, 'utf8')));

console.log(`\n${pass} OK / ${fail} NG`);
process.exit(fail ? 1 : 0);
