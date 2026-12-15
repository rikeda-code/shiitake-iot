// 「基準値_考察」タブのグラフを作り直す（メニュー「基準値グラフ」→「グラフを作り直す」）
//
// 1. 1回目だけ：基準値_考察 を複製して「基準値_考察_バックアップ_1215」を作り、値だけにして隠す
// 2. 1回目だけ：今のグラフのうち、いちばん左のかたまりを使うものを見本として、隠しタブ「基準値_考察_ひな形」に置く。
//    今のグラフの並べ方の決まり（置き場所・ずらし量・大きさ）もそこに残す。2回目からは、このタブの見本と決まりを使う
// 3. F1 に 11/23 から今日までの日付、F2 に曜日の式を入れる。3〜25行目の重さの式を、日付の右端まで広げる
// 4. 63〜87行目：重さが1つでも入っている日を、古い日から順に k 番目のかたまりへ入れる（日の数だけかたまりを作る）
// 5. 基準値_考察 のグラフを全部消し、日の数だけ、古い日から順に作る（後から作ったものが上に重なる）
//
// グラフの設定は Sheets の追加サービス（Sheets API）で見本を丸ごと読み、データの範囲だけずらして使う。

const KJ = {
  SHEET: '基準値_考察',
  TEMPLATE_SHEET: '基準値_考察_ひな形',
  BACKUP_SHEET: '基準値_考察_バックアップ_1215',
  START: { y: 2026, m: 11, d: 23 }, // 計測開始日
  MAX_DAYS: 366,     // 1行目に並べる日数の上限（1年分）
  BUFFER_DAYS: 14,   // 重さの式は「今日まで＋この日数」だけ置く（計算を軽くするため）
  MAX_CHARTS: 100,   // グラフの数の上限。超えたら新しい日から100個
  DATE_COL: 6,       // F列：日付の並びの始まり
  WEIGHT_TOP: 3,     // 重さの行（3〜25行目）
  WEIGHT_BOTTOM: 25,
  BLOCK_COL: 7,      // G列：グラフ用データの1つ目のかたまりの始まり
  BLOCK_W: 5,        // 1日につき5列
  BLOCK_TOP: 63,     // 63行目：表示する日付
  BLOCK_FORMULA_BOTTOM: 65, // 63〜65行目に式（66〜87行目は65行目の式が広がったもの）
  BLOCK_BOTTOM: 87,
};

// ---------- メニューから呼ぶ ----------

function rebuildKijunCharts() {
  const ui = SpreadsheetApp.getUi();
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(10000)) {
    ui.alert('基準値グラフ', 'ほかの人がグラフを作り直しています。少し待ってから、もう一度押してください。', ui.ButtonSet.OK);
    return;
  }
  try {
    const msg = kjRebuild_(new Date());
    ui.alert('基準値グラフ', msg, ui.ButtonSet.OK);
  } catch (e) {
    ui.alert('基準値グラフ', 'うまくいきませんでした。\n' + e.message, ui.ButtonSet.OK);
    throw e;
  } finally {
    lock.releaseLock();
  }
}

// ---------- 本体 ----------

function kjRebuild_(now) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ssId = ss.getId();
  const sh = ss.getSheetByName(KJ.SHEET);
  if (!sh) throw new Error('「' + KJ.SHEET + '」タブが見つかりません。');
  const sheetId = sh.getSheetId();
  const notes = [];

  // 1. バックアップ（1回目だけ）
  if (!ss.getSheetByName(KJ.BACKUP_SHEET)) {
    kjMakeBackup_(ss, sh);
    notes.push('元に戻す用に「' + KJ.BACKUP_SHEET + '」（値だけ・隠しタブ）を作りました。');
  }

  // 2. 見本（1回目だけ作る。今のグラフを消す前に読む）
  let tpl = kjLoadTemplate_(ss, ssId);
  if (!tpl) {
    tpl = kjSaveTemplate_(ss, ssId, sh);
    notes.push('見本のグラフと並べ方を「' + KJ.TEMPLATE_SHEET + '」（隠しタブ）に保存しました。並べ方：' + kjLayoutText_(tpl.layout));
  }
  sh.activate();

  // 3. 日付・曜日・重さの式
  const plan = kjPlan_(now);
  const lastL = kjColLetter_(plan.lastCol);
  const block1 = sh.getRange(KJ.BLOCK_TOP, KJ.BLOCK_COL, KJ.BLOCK_FORMULA_BOTTOM - KJ.BLOCK_TOP + 1, KJ.BLOCK_W);
  const blockFormulas = block1.getFormulas();
  const blockValues = block1.getValues();
  kjEnsureColumns_(sh, plan.lastCol);
  let maxCol = sh.getMaxColumns();

  sh.getRange(1, KJ.DATE_COL + 1, 2, maxCol - KJ.DATE_COL).clearContent(); // G1・G2 から右の手入力を消す
  sh.getRange(1, KJ.DATE_COL).setFormula(kjFormulaF1_(plan.nCols));
  sh.getRange(2, KJ.DATE_COL).setFormula(kjFormulaF2_(lastL));
  sh.getRange(1, KJ.DATE_COL, 1, plan.nCols).setNumberFormat('m/d');

  const wRows = KJ.WEIGHT_BOTTOM - KJ.WEIGHT_TOP + 1;
  if (maxCol > plan.lastCol) sh.getRange(KJ.WEIGHT_TOP, plan.lastCol + 1, wRows, maxCol - plan.lastCol).clearContent();
  if (plan.lastCol > KJ.DATE_COL) {
    const src = sh.getRange(KJ.WEIGHT_TOP, KJ.DATE_COL, wRows, 1);
    const dst = sh.getRange(KJ.WEIGHT_TOP, KJ.DATE_COL + 1, wRows, plan.lastCol - KJ.DATE_COL);
    src.copyTo(dst, SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
    dst.setNumberFormats(kjRepeatCols_(src.getNumberFormats(), plan.lastCol - KJ.DATE_COL));
  }
  SpreadsheetApp.flush();

  // どの日をグラフにするか（63行目の式と同じ決め方）
  const nCols = plan.lastCol - KJ.DATE_COL + 1;
  const dateRow = sh.getRange(1, KJ.DATE_COL, 1, nCols).getValues()[0];
  const weights = sh.getRange(KJ.WEIGHT_TOP, KJ.DATE_COL, wRows, nCols).getValues();
  const pick = kjPickDates_(dateRow, weights, KJ.MAX_CHARTS);
  const n = pick.picked.length;

  // 4. 63〜87行目のかたまり
  const blockEnd = KJ.BLOCK_COL + KJ.BLOCK_W * Math.max(n, 1) - 1;
  kjEnsureColumns_(sh, blockEnd);
  maxCol = sh.getMaxColumns();
  const bRows = KJ.BLOCK_BOTTOM - KJ.BLOCK_TOP + 1;
  const fRows = KJ.BLOCK_FORMULA_BOTTOM - KJ.BLOCK_TOP + 1;
  const firstRight = KJ.BLOCK_COL + KJ.BLOCK_W;
  if (maxCol >= firstRight) sh.getRange(KJ.BLOCK_TOP, firstRight, bRows, maxCol - firstRight + 1).clearContent();

  const newBlock = kjRewriteBlock_(blockFormulas, blockValues, lastL, KJ.MAX_CHARTS);
  sh.getRange(KJ.BLOCK_TOP, KJ.BLOCK_COL, fRows, KJ.BLOCK_W).setValues(newBlock);
  if (n >= 2) {
    const src = sh.getRange(KJ.BLOCK_TOP, KJ.BLOCK_COL, fRows, KJ.BLOCK_W);
    const dst = sh.getRange(KJ.BLOCK_TOP, firstRight, fRows, KJ.BLOCK_W * (n - 1));
    src.copyTo(dst, SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
    const fmt = sh.getRange(KJ.BLOCK_TOP, KJ.BLOCK_COL, bRows, KJ.BLOCK_W).getNumberFormats();
    sh.getRange(KJ.BLOCK_TOP, firstRight, bRows, KJ.BLOCK_W * (n - 1)).setNumberFormats(kjRepeatCols_(fmt, KJ.BLOCK_W * (n - 1)));
  }
  SpreadsheetApp.flush();

  // 式の結果がスクリプトの決めた日と合っているか
  const mismatch = [];
  if (n > 0) {
    const row63 = sh.getRange(KJ.BLOCK_TOP, KJ.BLOCK_COL, 1, KJ.BLOCK_W * n).getValues()[0];
    pick.picked.forEach((p, i) => {
      const v = row63[i * KJ.BLOCK_W];
      if (!(v instanceof Date) || kjYmd_(v) !== kjYmd_(p.date)) mismatch.push(p.label);
    });
  }
  if (mismatch.length) {
    throw new Error('63行目の日付が、スクリプトの数えた日と合いません（' + mismatch.join('、') + '）。グラフは作っていません。');
  }

  // 5. グラフ
  const before = kjReadCharts_(ssId, sheetId);
  const positions = pick.picked.map((p, i) => i + 1);
  const widths0 = kjColumnWidths_(ssId, KJ.SHEET);
  const needCol = positions.reduce((m, k) => Math.max(m, kjPosition_(tpl.layout, k, widths0).col), 0);
  if (needCol) kjEnsureColumns_(sh, needCol + 1);
  const widths = kjColumnWidths_(ssId, KJ.SHEET);
  const requests = kjBuildChartRequests_({
    spec: tpl.spec,
    tplBlockCol: tpl.blockCol,
    sheetId: sheetId,
    layout: tpl.layout,
    widths: widths,
    labels: pick.picked.map((p) => p.label),
    deleteIds: before.map((c) => c.chartId),
  });
  if (requests.length) Sheets.Spreadsheets.batchUpdate({ requests: requests }, ssId);

  // 作ったあとの確かめ
  const after = kjReadCharts_(ssId, sheetId);
  const order = after.map((c) => kjBlockStartCol_(c.spec, sheetId));
  const ascending = order.every((c, i) => i === 0 || c > order[i - 1]);

  const lines = [];
  if (n === 0) {
    lines.push('重さの入っている日がないので、グラフは作りませんでした。');
  } else {
    lines.push('グラフを ' + after.length + ' 個作りました（' + pick.picked[0].label + ' 〜 ' + pick.picked[n - 1].label + '）。');
    if (pick.total > n) {
      lines.push('重さの入っている日は ' + pick.total + ' 日ありますが、上限の ' + KJ.MAX_CHARTS + ' 個を超えたので、新しい日から ' + n + ' 個だけ作りました（' + pick.dropped[0].label + ' 〜 ' + pick.dropped[pick.dropped.length - 1].label + ' は作っていません）。');
    }
    lines.push(ascending
      ? '重なり順：古い日から順に作ったので、新しい日のグラフが上に重なっています。'
      : '注意：グラフの並び順が日付の順になっていません。重なり方を画面で確かめてください。');
    if (after.length !== n) lines.push('注意：作るはずのグラフは ' + n + ' 個でしたが、' + after.length + ' 個あります。');
  }
  lines.push('1行目の日付：' + kjLabel_(kjStartDate_()) + ' 〜（式は ' + plan.nCols + ' 日分、' + lastL + ' 列まで）');
  lines.push('このタブのセル：' + sh.getMaxRows() + ' 行 × ' + sh.getMaxColumns() + ' 列 ＝ ' + (sh.getMaxRows() * sh.getMaxColumns()).toLocaleString() + ' セル');
  return lines.concat(notes).join('\n');
}

// ---------- バックアップ・見本 ----------

function kjMakeBackup_(ss, sh) {
  const copy = sh.copyTo(ss);
  copy.setName(KJ.BACKUP_SHEET);
  const r = copy.getDataRange();
  r.copyTo(r, { contentsOnly: true });
  copy.hideSheet();
}

function kjSaveTemplate_(ss, ssId, sh) {
  const sheetId = sh.getSheetId();
  const charts = kjReadCharts_(ssId, sheetId);
  if (!charts.length) throw new Error('「' + KJ.SHEET + '」にグラフがありません。見本にするグラフが必要です。');
  const widths = kjColumnWidths_(ssId, KJ.SHEET);
  const items = charts
    .map((c) => ({ chart: c, block: kjBlockStartCol_(c.spec, sheetId) }))
    .sort((a, b) => a.block - b.block);
  const pos = items.map((it) => kjPosFromChart_(it.chart));
  const layout = kjDetectLayout_(pos, widths);
  const first = items[0];

  const t = ss.insertSheet(KJ.TEMPLATE_SHEET, ss.getNumSheets());
  t.getRange('A1').setValue('見本のグラフ（「基準値グラフ」→「グラフを作り直す」が使います。消さないでください）');
  const saved = { version: 1, blockCol: first.block, layout: layout, original: pos, savedAt: new Date().toISOString() };
  t.getRange('A2').setValue(JSON.stringify(saved));
  Sheets.Spreadsheets.batchUpdate({
    requests: [{
      addChart: {
        chart: {
          spec: first.chart.spec,
          position: { overlayPosition: { anchorCell: { sheetId: t.getSheetId(), rowIndex: 3, columnIndex: 0 },
            widthPixels: layout.w, heightPixels: layout.h } },
        },
      },
    }],
  }, ssId);
  t.hideSheet();
  return { spec: first.chart.spec, layout: layout, blockCol: first.block };
}

function kjLoadTemplate_(ss, ssId) {
  const t = ss.getSheetByName(KJ.TEMPLATE_SHEET);
  if (!t) return null;
  let saved;
  try {
    saved = JSON.parse(t.getRange('A2').getValue());
  } catch (e) {
    throw new Error('「' + KJ.TEMPLATE_SHEET + '」の A2 にある並べ方の記録が読めません。');
  }
  const charts = kjReadCharts_(ssId, t.getSheetId());
  if (!charts.length) throw new Error('「' + KJ.TEMPLATE_SHEET + '」に見本のグラフがありません。');
  return { spec: charts[0].spec, layout: saved.layout, blockCol: saved.blockCol };
}

// ---------- Sheets API ----------

function kjReadCharts_(ssId, sheetId) {
  const res = Sheets.Spreadsheets.get(ssId, { fields: 'sheets(properties(sheetId),charts(chartId,spec,position))' });
  const s = (res.sheets || []).find((x) => x.properties.sheetId === sheetId);
  return (s && s.charts) || [];
}

// 列の幅（1始まり。widths[1] が A列）。隠した列は 0
function kjColumnWidths_(ssId, sheetName) {
  const res = Sheets.Spreadsheets.get(ssId, {
    ranges: ["'" + sheetName + "'!1:1"],
    fields: 'sheets(data(columnMetadata(pixelSize,hiddenByUser)))',
  });
  const meta = res.sheets[0].data[0].columnMetadata || [];
  return [null].concat(meta.map((m) => (m.hiddenByUser ? 0 : (m.pixelSize || 100))));
}

// ---------- ここから下は、シートに触らない関数（tests/gunma-weight で確かめる） ----------

function kjStartDate_() {
  return new Date(KJ.START.y, KJ.START.m - 1, KJ.START.d);
}

// 今日までの日数と、式を置く右端の列
function kjPlan_(now) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((today - kjStartDate_()) / 86400000) + 1;
  const nCols = Math.min(KJ.MAX_DAYS, Math.max(1, days + KJ.BUFFER_DAYS));
  return { days: days, nCols: nCols, lastCol: KJ.DATE_COL + nCols - 1 };
}

function kjColLetter_(n) {
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

// F1：11/23 から今日まで（式を置いた列の数まで）
function kjFormulaF1_(nCols) {
  const s = KJ.START;
  return '=LET(s,DATE(' + s.y + ',' + s.m + ',' + s.d + '),n,MAX(1,MIN(TODAY()-s+1,' + nCols + ')),SEQUENCE(1,n,s))';
}

// F2：曜日
function kjFormulaF2_(lastL) {
  return '=MAP($F$1:$' + lastL + '$1,LAMBDA(d,IF(d="","",CHOOSE(WEEKDAY(d),"日","月","火","水","木","金","土"))))';
}

// G63：重さが1つでも入っている日のうち、k 番目（上限を超えたら新しい日から max 個）
function kjFormulaG63_(lastL, max) {
  return '=LET(d,$F$1:$' + lastL + '$1,ok,BYCOL($F$3:$' + lastL + '$25,LAMBDA(c,COUNT(c)>0))*(d<>""),' +
    'ds,IFERROR(FILTER(d,ok),""),n,IF(INDEX(ds,1,1)="",0,COLUMNS(ds)),' +
    'k,(COLUMN()-COLUMN($G$63))/5+1+MAX(0,n-' + max + '),IF(k>n,"",INDEX(ds,1,k)))';
}

// $F$1:$BT$1・$F$3:$BT$25 の右端を新しい列に直す
function kjRewriteRanges_(formula, lastL) {
  return String(formula).replace(/\$F\$(1|3):\$[A-Z]{1,3}\$(1|25)(?![0-9])/g, (m, a, b) => '$F$' + a + ':$' + lastL + '$' + b);
}

// 1つ目のかたまり（63〜65行目 × 5列）の式を作り直す。G63 は新しい式、ほかの式は範囲だけ直す。式でない値はそのまま
function kjRewriteBlock_(formulas, values, lastL, max) {
  return formulas.map((row, r) => row.map((f, c) => {
    if (r === 0 && c === 0) return kjFormulaG63_(lastL, max);
    return f ? kjRewriteRanges_(f, lastL) : values[r][c];
  }));
}

function kjRepeatCols_(grid, width) {
  return grid.map((row) => {
    const out = [];
    for (let i = 0; i < width; i++) out.push(row[i % row.length]);
    return out;
  });
}

function kjYmd_(d) {
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}

function kjLabel_(d) {
  return (d.getMonth() + 1) + '/' + d.getDate();
}

// 1行目の日付と3〜25行目の重さから、グラフにする日を決める（古い日から順）
function kjPickDates_(dateRow, weights, max) {
  const all = [];
  dateRow.forEach((d, c) => {
    if (!(d instanceof Date)) return;
    const has = weights.some((row) => typeof row[c] === 'number');
    if (has) all.push({ date: d, label: kjLabel_(d) });
  });
  const cut = Math.max(0, all.length - max);
  return { total: all.length, picked: all.slice(cut), dropped: all.slice(0, cut) };
}

// グラフの設定の中で、このシートの G列から右を指す範囲のいちばん左の列（1始まり）を、かたまりの始まりにそろえる
function kjBlockStartCol_(spec, sheetId) {
  let min = Infinity;
  kjWalkRanges_(spec, (g) => {
    if ((g.sheetId || 0) === sheetId && g.startColumnIndex + 1 >= KJ.BLOCK_COL) min = Math.min(min, g.startColumnIndex + 1);
  });
  if (min === Infinity) return KJ.BLOCK_COL;
  return KJ.BLOCK_COL + KJ.BLOCK_W * Math.floor((min - KJ.BLOCK_COL) / KJ.BLOCK_W);
}

function kjWalkRanges_(o, fn) {
  if (Array.isArray(o)) { o.forEach((x) => kjWalkRanges_(x, fn)); return; }
  if (!o || typeof o !== 'object') return;
  if (typeof o.startColumnIndex === 'number') fn(o);
  Object.keys(o).forEach((k) => kjWalkRanges_(o[k], fn));
}

// 見本の設定をまるごと写し、G列から右の範囲だけ delta 列ずらす（F列の商品名ラベルはそのまま）
function kjShiftSpec_(spec, sheetId, delta) {
  const copy = JSON.parse(JSON.stringify(spec));
  kjWalkRanges_(copy, (g) => {
    if ((g.sheetId || 0) !== sheetId || g.startColumnIndex + 1 < KJ.BLOCK_COL) return;
    g.startColumnIndex += delta;
    if (typeof g.endColumnIndex === 'number') g.endColumnIndex += delta;
  });
  return copy;
}

// タイトルに「12/1」のような日付があれば、その日に置き換える
function kjRetitle_(title, label) {
  if (!title) return title;
  return String(title).replace(/\d{1,2}\/\d{1,2}/, label);
}

function kjPosFromChart_(chart) {
  const o = (chart.position && chart.position.overlayPosition) || {};
  const a = o.anchorCell || {};
  return {
    col: (a.columnIndex || 0) + 1,
    row: (a.rowIndex || 0) + 1,
    offX: o.offsetXPixels || 0,
    offY: o.offsetYPixels || 0,
    w: o.widthPixels || 600,
    h: o.heightPixels || 371,
  };
}

function kjLeftPx_(widths, col) {
  let x = 0;
  for (let c = 1; c < col; c++) x += (widths[c] == null ? 100 : widths[c]);
  return x;
}

// 今のグラフの置き場所から、並べ方の決まりを読み取る
//   col：同じずらし量で、決まった列数ずつ右に付いている
//   px：左端の位置（ピクセル）が決まった幅ずつ右にずれている
//   px-first2：決まりが読み取れないので、1つ目と2つ目のずれを使う
function kjDetectLayout_(pos, widths) {
  const p0 = pos[0];
  const base = { row: p0.row, offY: p0.offY, w: p0.w, h: p0.h };
  const x0 = kjLeftPx_(widths, p0.col) + p0.offX;
  if (pos.length < 2) return Object.assign(base, { mode: 'px', x0: x0, dx: p0.w });
  const dcs = [];
  for (let i = 1; i < pos.length; i++) dcs.push(pos[i].col - pos[i - 1].col);
  const sameOff = pos.every((p) => p.offX === p0.offX);
  if (sameOff && dcs[0] > 0 && dcs.every((d) => d === dcs[0])) {
    return Object.assign(base, { mode: 'col', col0: p0.col, offX: p0.offX, dc: dcs[0], x0: x0 });
  }
  const xs = pos.map((p) => kjLeftPx_(widths, p.col) + p.offX);
  const dxs = [];
  for (let i = 1; i < xs.length; i++) dxs.push(xs[i] - xs[i - 1]);
  if (dxs[0] > 0 && dxs.every((d) => Math.abs(d - dxs[0]) <= 1)) return Object.assign(base, { mode: 'px', x0: x0, dx: dxs[0] });
  return Object.assign(base, { mode: 'px-first2', x0: x0, dx: dxs[0] > 0 ? dxs[0] : p0.w });
}

function kjLayoutText_(l) {
  if (l.mode === 'col') return l.dc + ' 列ごと（ずらし ' + l.offX + 'px）';
  if (l.mode === 'px') return l.dx + 'px ごと';
  return '決まりが読み取れないため、1つ目と2つ目のずれ ' + l.dx + 'px ごと';
}

// k 番目（1始まり）のグラフの置き場所
function kjPosition_(layout, k, widths) {
  const out = { row: layout.row, offY: layout.offY, w: layout.w, h: layout.h };
  if (layout.mode === 'col') {
    out.col = layout.col0 + (k - 1) * layout.dc;
    out.offX = layout.offX;
    return out;
  }
  const x = layout.x0 + (k - 1) * layout.dx;
  let c = 1;
  let left = 0;
  while (true) {
    const w = widths[c] == null ? 100 : widths[c];
    if (left + w > x) break;
    left += w;
    c++;
  }
  out.col = c;
  out.offX = Math.round(x - left);
  return out;
}

// 今のグラフを全部消し、古い日から順に作る要求の並び
function kjBuildChartRequests_(a) {
  const reqs = a.deleteIds.map((id) => ({ deleteEmbeddedObject: { objectId: id } }));
  a.labels.forEach((label, i) => {
    const k = i + 1;
    const delta = (KJ.BLOCK_COL + KJ.BLOCK_W * (k - 1)) - a.tplBlockCol;
    const spec = kjShiftSpec_(a.spec, a.sheetId, delta);
    if (spec.title) spec.title = kjRetitle_(spec.title, label);
    const p = kjPosition_(a.layout, k, a.widths);
    reqs.push({
      addChart: {
        chart: {
          spec: spec,
          position: {
            overlayPosition: {
              anchorCell: { sheetId: a.sheetId, rowIndex: p.row - 1, columnIndex: p.col - 1 },
              offsetXPixels: p.offX,
              offsetYPixels: p.offY,
              widthPixels: p.w,
              heightPixels: p.h,
            },
          },
        },
      },
    });
  });
  return reqs;
}

function kjEnsureColumns_(sh, needCol) {
  const max = sh.getMaxColumns();
  if (needCol > max) sh.insertColumnsAfter(max, needCol - max);
}
