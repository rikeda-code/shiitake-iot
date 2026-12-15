// gas/inabe-weight/live/基準値グラフ.js（【いなべ】出荷重量計測表 ＞ メニュー「◆基準値グラフ」→「グラフを作り直す」）を
// いなべの作りで確かめる。群馬と同じ中身のファイルを使うので、細かい関数の確かめは tests/gunma-weight にある。
// 形は 2026-12-15 にユーザーが実物から読んだいなべの「基準値_考察」タブ（gid 1573637388）に合わせている：
//   1行目：F1 11/23 〜 P1 12/3 に手入力の日付（その右は空）。2行目は曜日
//   3〜23行目：21商品（秀S9 〜 混載）。F列〜BT列に「集計表」から重さを読む式（群馬の F5 と同じ形）。F24 は空
//   63〜87行目・G63・G65 の式は群馬と同じ（$F$1:$BT$1、$F$3:$BT$25）
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const INABE = path.join(__dirname, '../../gas/inabe-weight/live/基準値グラフ.js');
const GUNMA = path.join(__dirname, '../../gas/gunma-weight/live/基準値グラフ.js');
const LIVE = path.join(__dirname, '../../gas/inabe-weight/live');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(INABE, 'utf8') + '\nthis.KJ = KJ;', ctx);

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('OK  ' + name); } else { fail++; console.log('NG  ' + name + (detail !== undefined ? '  → ' + JSON.stringify(detail) : '')); }
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const D = (y, m, d) => vm.runInContext(`new Date(${y},${m - 1},${d})`, ctx);
const norm = (s) => s.replace(/\r\n/g, '\n');

// ---------- 群馬と同じ中身 ----------
check('いなべの 基準値グラフ.js は群馬と同じ中身', norm(fs.readFileSync(INABE, 'utf8')) === norm(fs.readFileSync(GUNMA, 'utf8')));
check('拠点の名前・スプレッドシート ID が入っていない', !/群馬\]|いなべ\]|openById|1GliWGZdz0uLWHeSlU9nu3vZN3PFUintOQPNgu1Crq8I|1LNUYA5wcr21H_EwqCg5SeIT2JMRCxC-SCHio1tQgkYs/.test(fs.readFileSync(INABE, 'utf8')));

// ---------- メニューと追加サービス ----------
const csv = norm(fs.readFileSync(path.join(LIVE, 'CSVHHHHMMDD.js'), 'utf8'));
const onOpen = csv.slice(csv.indexOf('function onOpen()'), csv.indexOf('\n}\n', csv.indexOf('function onOpen()')) + 2);
check('onOpen：今のメニュー「データベースにCSVインポート」（◎なし）はそのまま', onOpen.includes("ui.createMenu('データベースにCSVインポート')\n    .addItem('フォルダ内のCSVをインポートv2', 'importCSVFromFolderver2')"), onOpen);
check('onOpen：「◆基準値グラフ」→「グラフを作り直す」を足した', onOpen.includes("ui.createMenu('◆基準値グラフ')\n    .addItem('グラフを作り直す', 'rebuildKijunCharts')"), onOpen);
const onOpenCount = fs.readdirSync(LIVE).filter((f) => f.endsWith('.js')).reduce((n, f) => n + (norm(fs.readFileSync(path.join(LIVE, f), 'utf8')).match(/^function onOpen\(/gm) || []).length, 0);
check('onOpen はプロジェクトに1つだけ', onOpenCount === 1, onOpenCount);
const manifest = JSON.parse(fs.readFileSync(path.join(LIVE, 'appsscript.json'), 'utf8'));
check('appsscript.json：Sheets の追加サービス（v4）', eq(manifest.dependencies.enabledAdvancedServices, [{ userSymbol: 'Sheets', version: 'v4', serviceId: 'sheets' }]));
check('appsscript.json：ほかの設定はそのまま', manifest.timeZone === 'Asia/Tokyo' && manifest.runtimeVersion === 'V8' && manifest.exceptionLogging === 'STACKDRIVER');

// ---------- バックアップのタブの名前 ----------
const P = '基準値_考察_バックアップ_';
check('バックアップがまだなければ null（いなべ：群馬にないタブがあっても）', ctx.kjFindBackup_(['集計表', '基準値_考察', 'データベース のコピー20261126', '基準設定'], P) === null);
check('群馬のように「…_1215」があれば、それを使う（新しく作らない）', ctx.kjFindBackup_(['基準値_考察', '基準値_考察_バックアップ_1215'], P) === '基準値_考察_バックアップ_1215');
check('新しく作る名前は1回目に押した日（12/16 → _1216）', ctx.kjBackupName_(P, D(2026, 12, 16)) === '基準値_考察_バックアップ_1216');
check('1月3日 → _0103', ctx.kjBackupName_(P, D(2027, 1, 3)) === '基準値_考察_バックアップ_0103');
check('「基準値_考察」や「基準値_考察_ひな形」はバックアップと数えない', ctx.kjFindBackup_(['基準値_考察', '基準値_考察_ひな形'], P) === null);

// ---------- いなべの作り ----------
// 1行目：F〜P に 11/23〜12/3（11日）、Q〜BT は空
const row1 = [];
for (let i = 0; i < 11; i++) row1.push(D(2026, 11, 23 + i));
for (let c = 17; c <= 72; c++) row1.push('');
const edge = ctx.kjFindRightEdge_(row1, 6);
check('右端は P 列（12/3）', ctx.kjColLetter_(edge.lastCol) === 'P' && edge.lastDate.getDate() === 3 && edge.ignored.length === 0, edge.lastCol);

// 3〜25行目 × G〜P：F〜BT に式があるので、G〜P にも式が入っている。F24・F25 は空（24・25行目の G〜P も空）
const F4 = '=LET(h,MATCH("商品名(パック重量)",\'集計表\'!$A:$A,0),r,h+MATCH($A4,INDEX(\'集計表\'!$A:$A,h+1):INDEX(\'集計表\'!$A:$A,ROWS(\'集計表\'!$A:$A)),0),c,MATCH(F$1,INDEX(\'集計表\'!$1:$1000,h,0),0),v,INDEX(\'集計表\'!$1:$1000,r,c),IFERROR(IF(v="","",v),""))';
const srcF = [];
for (let r = 3; r <= 25; r++) srcF.push(r <= 23 ? F4 : '');
const gF = [];
const gV = [];
for (let r = 3; r <= 25; r++) {
  const row = [];
  const vrow = [];
  for (let c = 7; c <= 16; c++) { row.push(r <= 23 ? F4 : ''); vrow.push(''); }
  gF.push(row);
  gV.push(vrow);
}
const plan = ctx.kjFillPlan_(gF, gV, 3, 7, srcF);
check('いなべ：3〜23行目は G〜P にもう式があるので、何も入れない', plan.segments.length === 0 && plan.manual.length === 0 && plan.repaired.length === 0, plan);
// もし右端より左で式が欠けていたら（例 K10 が空）、3〜23行目の中だけ入れる
gF[7][4] = '';
const plan2 = ctx.kjFillPlan_(gF, gV, 3, 7, srcF);
check('いなべ：欠けたセル（K10）にだけ式を入れ、24・25行目には入れない', eq(plan2.segments, [{ row: 10, col: 11, len: 1 }]), plan2.segments);

// 重さ：11/23〜12/3 のうち、11/25 と 11/29 だけ重さがない
const weights = [];
for (let r = 3; r <= 25; r++) {
  const row = [];
  for (let i = 0; i < 11; i++) row.push(r <= 23 && i !== 2 && i !== 6 ? 100 + r : '');
  weights.push(row);
}
const pick = ctx.kjPickDates_(row1.slice(0, 11), weights, 100);
check('グラフにする日：重さのある9日（11/25・11/29 は飛ばす）', eq(pick.picked.map((p) => p.label), ['11/23', '11/24', '11/26', '11/27', '11/28', '11/30', '12/1', '12/2', '12/3']), pick.picked.map((p) => p.label));
check('G63 の式：範囲は F1:P1・F3:P25', ctx.kjFormulaG63_('P', 100).includes('d,$F$1:$P$1') && ctx.kjFormulaG63_('P', 100).includes('BYCOL($F$3:$P$25,'));
const G65 = '=ARRAYFORMULA(LET(w,IF(G$63="",IF(ROW($A$3:$A$25),""),INDEX($F$3:$BT$25,0,MATCH(G$63,$F$1:$BT$1,0))),s,$C$3:$C$25,g,(s="")+(w=""),IF(g,0,IF(w>=s,100,0))))';
check('G65 の式：$F$3:$BT$25・$F$1:$BT$1 → P 列まで', ctx.kjRewriteRanges_(G65, 'P').includes('INDEX($F$3:$P$25,0,MATCH(G$63,$F$1:$P$1,0))'));

// グラフの置き場所：9個、見本 460×640、31行目、G列＋10px から 470px ずつ
const widths = [null, 120, 60, 60, 60, 60, 180];
for (let c = 7; c <= 72; c++) widths.push(100); // 列は BT まで
const layout = ctx.kjSpacedLayout_({ mode: 'col', x0: 550, row: 31, offY: 5, w: 460, h: 640, col0: 7, offX: 10, dc: 3 }, 10);
const need = ctx.kjChartsRightPx_(layout, 9) + 200;
check('9個の右端＋余裕＝550＋8×470＋460＋200＝4970px → BT（7140px）の中に入る（列は足さない）', need === 4970 && ctx.kjColumnsFor_(widths, need) <= 72, [need, ctx.kjColumnsFor_(widths, need)]);
const planned = pick.picked.map((p, i) => ctx.kjPosition_(layout, i + 1, widths));
check('9個の置き場所は予定どおりで重ならない', ctx.kjCheckPlacement_(planned, planned, widths, pick.picked.map((p) => p.label)).problems.length === 0);

console.log(`\n${pass} OK / ${fail} NG`);
process.exit(fail ? 1 : 0);
