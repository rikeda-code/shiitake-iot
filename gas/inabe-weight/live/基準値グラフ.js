// 「基準値_考察」タブのグラフを作り直す（メニュー「◆基準値グラフ」→「グラフを作り直す」）
// 群馬（gas/gunma-weight/live/）といなべ（gas/inabe-weight/live/）で、同じ中身のファイルを使う。拠点ごとに変えるところは無い
//
// 1. 1回目だけ：基準値_考察 を複製して「基準値_考察_バックアップ_MMDD」（1回目に押した日）を作り、値だけにして隠す。
//    「基準値_考察_バックアップ_」で始まるタブがもうあれば作らない（群馬は 2026-12-15 に作った「…_1215」がある）
// 2. 1回目だけ：今のグラフのうち、いちばん左のかたまりを使うものを見本として、隠しタブ「基準値_考察_ひな形」に置く。
//    今のグラフの並べ方の決まり（置き場所・ずらし量・大きさ）もそこに残す。2回目からは、このタブの見本と決まりを使う
// 3. 1行目・2行目（日付・曜日）は手入力のまま。スクリプトは書き込まない。
//    範囲の右端＝1行目の F列から右で、いちばん右に日付が入っている列。日付でない値は無視、途中の空いた列は飛ばす
//    3〜25行目のうち F列に式がある行（今は 3〜23行目。24・25行目は商品の行ではない）：右端の列まで、
//    式も値も入っていないセルにだけ F列の重さの式を入れる（手で入れた値・右端より右の式は残す。F列が空・値だけの行には何も入れない）
// 4. 63〜87行目：重さが1つでも入っている日を、古い日から順に k 番目のかたまりへ入れる（日の数だけかたまりを作る）
// 5. 基準値_考察 のグラフを全部消し、日の数だけ、古い日から順に作る。
//    グラフは重ならないように「グラフの幅＋すき間」ごとに横に並べる（重なる順は Sheets API で決められないため）。
//    いちばん右のグラフの右端まで入るように、先に列を足す。作ったあと、置き場所が予定どおりかを確かめる
//
// グラフの設定は Sheets の追加サービス（Sheets API）で見本を丸ごと読み、データの範囲だけずらして使う。

const KJ = {
  SHEET: '基準値_考察',
  TEMPLATE_SHEET: '基準値_考察_ひな形',
  BACKUP_PREFIX: '基準値_考察_バックアップ_', // 後ろに1回目に押した日（MMDD）を付ける
  MAX_CHARTS: 100,   // グラフの数の上限。超えたら新しい日から100個
  MAX_LIST: 20,      // 結果の画面に出す場所の数（手入力の値・日付でない値）
  DATE_COL: 6,       // F列：日付の並びの始まり
  WEIGHT_TOP: 3,     // 重さの行を探す範囲（3〜25行目）。式を写すのは、このうち F列に式がある行だけ（今は 3〜23行目）
  WEIGHT_BOTTOM: 25,
  BLOCK_COL: 7,      // G列：グラフ用データの1つ目のかたまりの始まり
  BLOCK_W: 5,        // 1日につき5列
  BLOCK_TOP: 63,     // 63行目：表示する日付
  BLOCK_FORMULA_BOTTOM: 65, // 63〜65行目に式（66〜87行目は65行目の式が広がったもの）
  BLOCK_BOTTOM: 87,
  CHART_GAP: 10,     // 横に並べるグラフとグラフのすき間（px）
  EDGE_MARGIN: 200,  // いちばん右のグラフの右に残す余裕（px）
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
  if (!kjFindBackup_(ss.getSheets().map((x) => x.getName()), KJ.BACKUP_PREFIX)) {
    const name = kjBackupName_(KJ.BACKUP_PREFIX, now);
    kjMakeBackup_(ss, sh, name);
    notes.push('元に戻す用に「' + name + '」（値だけ・隠しタブ）を作りました。');
  }

  // 2. 見本（1回目だけ作る。今のグラフを消す前に読む）
  let tpl = kjLoadTemplate_(ss, ssId);
  if (!tpl) {
    tpl = kjSaveTemplate_(ss, ssId, sh);
    notes.push('見本のグラフと並べ方を「' + KJ.TEMPLATE_SHEET + '」（隠しタブ）に保存しました。並べ方：' + kjLayoutText_(tpl.layout));
  }
  sh.activate();

  // 3. 範囲の右端（1行目の手入力の日付から）と、重さの式
  let maxCol = sh.getMaxColumns();
  const edge = kjFindRightEdge_(sh.getRange(1, KJ.DATE_COL, 1, maxCol - KJ.DATE_COL + 1).getValues()[0], KJ.DATE_COL);
  if (!edge.lastCol) throw new Error('1行目の F列から右に日付がありません。日付を入れてから押してください。');
  const lastL = kjColLetter_(edge.lastCol);
  const block1 = sh.getRange(KJ.BLOCK_TOP, KJ.BLOCK_COL, KJ.BLOCK_FORMULA_BOTTOM - KJ.BLOCK_TOP + 1, KJ.BLOCK_W);
  const blockFormulas = block1.getFormulas();
  const blockValues = block1.getValues();

  const wRows = KJ.WEIGHT_BOTTOM - KJ.WEIGHT_TOP + 1;
  let fill = { segments: [], manual: [], repaired: [] };
  if (edge.lastCol > KJ.DATE_COL) {
    const nRight = edge.lastCol - KJ.DATE_COL;
    const srcRange = sh.getRange(KJ.WEIGHT_TOP, KJ.DATE_COL, wRows, 1);
    const srcFormulas = srcRange.getFormulas().map((r) => r[0]);
    const srcFmt = srcRange.getNumberFormats();
    const tgt = sh.getRange(KJ.WEIGHT_TOP, KJ.DATE_COL + 1, wRows, nRight);
    fill = kjFillPlan_(tgt.getFormulas(), tgt.getValues(), KJ.WEIGHT_TOP, KJ.DATE_COL + 1, srcFormulas);
    // F列の式を「コピー＆貼り付け（式だけ）」で写す。F$1 は貼った列の 1行目に、$A5 はそのままになる。
    // （前は R1C1 形式で写していたが、F列の式の LET の名前 r・c が R1C1 では「行」「列」と読まれて #ERROR! になると考えられる）
    fill.segments.forEach((s) => {
      const i = s.row - KJ.WEIGHT_TOP;
      const r = sh.getRange(s.row, s.col, s.len, 1);
      sh.getRange(s.row, KJ.DATE_COL, s.len, 1).copyTo(r, SpreadsheetApp.CopyPasteType.PASTE_FORMULA, false);
      r.setNumberFormats(srcFmt.slice(i, i + s.len));
    });
  }
  SpreadsheetApp.flush();

  // どの日をグラフにするか（63行目の式と同じ決め方）
  const nCols = edge.lastCol - KJ.DATE_COL + 1;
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
    throw new Error('63行目の日付が、スクリプトの数えた日と合いません（' + mismatch.join('、') + '）。グラフは作っていません。' +
      (edge.ignored.length ? '\n1行目に日付でない値があります：' + kjPlaces_(edge.ignored) + '。数字の場合、その列に重さがあると式は日付として数えるので、消すか日付にしてください。' : ''));
  }

  // 5. グラフ
  const before = kjReadCharts_(ssId, sheetId);
  const layout = kjSpacedLayout_(tpl.layout, KJ.CHART_GAP);
  // いちばん右のグラフの右端＋余裕まで、列を足す（足した列の幅が思ったのと違うこともあるので、読み直して確かめる）
  const needPx = kjChartsRightPx_(layout, n) + KJ.EDGE_MARGIN;
  let widths = kjColumnWidths_(ssId, KJ.SHEET);
  let colsAdded = 0;
  for (let t = 0; t < 5 && n > 0; t++) {
    const needCols = kjColumnsFor_(widths, needPx);
    const have = sh.getMaxColumns();
    if (needCols <= have && kjLeftPx_(widths, have + 1) >= needPx) break;
    const add = Math.max(needCols - have, 1);
    sh.insertColumnsAfter(have, add);
    colsAdded += add;
    widths = kjColumnWidths_(ssId, KJ.SHEET);
  }
  const sheetPx = kjLeftPx_(widths, sh.getMaxColumns() + 1);
  if (n > 0 && sheetPx < needPx) {
    throw new Error('グラフを置く列が足りません（必要 ' + needPx + 'px、タブの幅 ' + sheetPx + 'px）。グラフは消していません。');
  }
  const planned = pick.picked.map((p, i) => kjPosition_(layout, i + 1, widths));
  const requests = kjBuildChartRequests_({
    spec: tpl.spec,
    tplBlockCol: tpl.blockCol,
    sheetId: sheetId,
    layout: layout,
    widths: widths,
    labels: pick.picked.map((p) => p.label),
    deleteIds: before.map((c) => c.chartId),
  });
  if (requests.length) Sheets.Spreadsheets.batchUpdate({ requests: requests }, ssId);

  // 作ったあとの確かめ
  const after = kjReadCharts_(ssId, sheetId);
  const actual = after
    .map((c) => ({ block: kjBlockStartCol_(c.spec, sheetId), pos: kjPosFromChart_(c) }))
    .sort((a, b) => a.block - b.block);
  const check = kjCheckPlacement_(planned, actual.map((a) => a.pos), widths, pick.picked.map((p) => p.label));

  const lines = [];
  if (n === 0) {
    lines.push('重さの入っている日がないので、グラフは作りませんでした。');
  } else {
    lines.push('グラフを ' + after.length + ' 個作りました（' + pick.picked[0].label + ' 〜 ' + pick.picked[n - 1].label + '）。');
    if (pick.total > n) {
      lines.push('重さの入っている日は ' + pick.total + ' 日ありますが、上限の ' + KJ.MAX_CHARTS + ' 個を超えたので、新しい日から ' + n + ' 個だけ作りました（' + pick.dropped[0].label + ' 〜 ' + pick.dropped[pick.dropped.length - 1].label + ' は作っていません）。');
    }
    lines.push('並べ方：重ならないように、グラフの幅 ' + layout.w + 'px＋すき間 ' + KJ.CHART_GAP + 'px ごとに横に並べました（' +
      kjColLetter_(planned[0].col) + ' 列 〜 ' + kjColLetter_(planned[n - 1].col) + ' 列）。');
    if (colsAdded) lines.push('グラフの置き場所が足りないので、列を ' + colsAdded + ' 列足しました（今は ' + kjColLetter_(sh.getMaxColumns()) + ' 列まで）。');
    if (check.problems.length) {
      lines.push('注意：置き場所が予定と違うグラフがあります。画面で確かめてください。');
      check.problems.slice(0, KJ.MAX_LIST).forEach((p) => lines.push('　' + p));
    } else {
      lines.push('置き場所の確認：' + n + ' 個とも、予定どおりの列・ずらし量に置かれ、重なっていません。');
    }
  }
  lines.push('使った範囲の右端：' + lastL + ' 列（' + kjLabel_(edge.lastDate) + '）');
  if (fill.segments.length) {
    lines.push('3〜25行目の空いていたセル ' + fill.segments.reduce((s, x) => s + x.len, 0) + ' 個に、重さの式を入れました。');
  }
  if (fill.repaired.length) {
    lines.push('3〜25行目で #ERROR! になっていた式 ' + fill.repaired.length + ' 個を、F列の式で入れ直しました：' + kjPlaces_(fill.repaired) + '。');
  }
  if (fill.manual.length) {
    lines.push('3〜25行目に手で入れた値があったので、上書きしていません：' + kjPlaces_(fill.manual) + '。');
  }
  if (edge.ignored.length) {
    lines.push('1行目の日付でない値は使っていません：' + kjPlaces_(edge.ignored) + '。');
  }
  lines.push('このタブのセル：' + sh.getMaxRows() + ' 行 × ' + sh.getMaxColumns() + ' 列 ＝ ' + (sh.getMaxRows() * sh.getMaxColumns()).toLocaleString() + ' セル');
  return lines.concat(notes).join('\n');
}

// ---------- バックアップ・見本 ----------

function kjMakeBackup_(ss, sh, name) {
  const copy = sh.copyTo(ss);
  copy.setName(name);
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
  return { spec: charts[0].spec, layout: kjLayoutWithSize_(saved.layout, charts[0]), blockCol: saved.blockCol };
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

// バックアップのタブ：prefix で始まるタブがあればその名前、なければ null
function kjFindBackup_(names, prefix) {
  return names.find((n) => String(n).indexOf(prefix) === 0) || null;
}

// 新しく作るバックアップのタブの名前：prefix＋月日（MMDD。1月3日なら 0103）
function kjBackupName_(prefix, now) {
  const mm = ('0' + (now.getMonth() + 1)).slice(-2);
  const dd = ('0' + now.getDate()).slice(-2);
  return prefix + mm + dd;
}

// 範囲の右端：1行目の startCol から右（row1[0] が startCol）で、いちばん右に日付が入っている列。
// 日付でない値（文字・数字）は右端にも日付にも使わず、場所を返す。空いた列はそのまま飛ばす
function kjFindRightEdge_(row1, startCol) {
  let lastCol = 0;
  let lastDate = null;
  const ignored = [];
  row1.forEach((v, i) => {
    if (v instanceof Date) { lastCol = startCol + i; lastDate = v; return; }
    if (v !== '' && v !== null) ignored.push({ row: 1, col: startCol + i, value: v });
  });
  return { lastCol: lastCol, lastDate: lastDate, ignored: ignored };
}

// 3〜25行目：式も値も入っていないセルだけに式を入れる。列ごとに、続けて空いている行をまとめる。
// 手で入れた値（式でない値）は上書きせず、場所を返す。
// 式が #ERROR!（式の書き方の誤り）になっているセルは、前の版が壊した式なので入れ直す（repaired に場所を返す）
// srcFormulas（F列の式。行ごと）が空の行は商品の行ではないので、何もしない（入れない・入れ直さない・知らせない）
function kjFillPlan_(formulas, values, topRow, leftCol, srcFormulas) {
  const segments = [];
  const manual = [];
  const repaired = [];
  const nRows = formulas.length;
  const nCols = nRows ? formulas[0].length : 0;
  for (let c = 0; c < nCols; c++) {
    let start = -1;
    for (let r = 0; r <= nRows; r++) {
      const target = r < nRows && (!srcFormulas || !!srcFormulas[r]);
      const broken = target && !!formulas[r][c] && values[r][c] === '#ERROR!';
      if (broken) repaired.push({ row: topRow + r, col: leftCol + c, value: values[r][c] });
      const empty = broken || (target && !formulas[r][c] && (values[r][c] === '' || values[r][c] === null));
      if (target && !formulas[r][c] && !empty) manual.push({ row: topRow + r, col: leftCol + c, value: values[r][c] });
      if (empty && start < 0) start = r;
      if (!empty && start >= 0) {
        segments.push({ row: topRow + start, col: leftCol + c, len: r - start });
        start = -1;
      }
    }
  }
  return { segments: segments, manual: manual, repaired: repaired };
}

// 「AB5（98.2）、AC7（…）」のように場所を並べる（多いときは先頭だけ）
function kjPlaces_(list) {
  const shown = list.slice(0, KJ.MAX_LIST).map((p) => {
    const v = p.value instanceof Date ? kjLabel_(p.value) : String(p.value);
    return kjColLetter_(p.col) + p.row + '（' + v + '）';
  });
  return shown.join('、') + (list.length > KJ.MAX_LIST ? ' ほか ' + (list.length - KJ.MAX_LIST) + ' か所' : '');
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

// G63：1行目が日付（数値）で、重さが1つでも入っている日のうち、k 番目（上限を超えたら新しい日から max 個）
//   空いた列・文字の列は ISNUMBER で落ちる
function kjFormulaG63_(lastL, max) {
  return '=LET(d,$F$1:$' + lastL + '$1,' +
    'ds,IFERROR(FILTER(d,ISNUMBER(d),BYCOL($F$3:$' + lastL + '$25,LAMBDA(c,COUNT(c)>0))),""),' +
    'n,IF(INDEX(ds,1,1)="",0,COLUMNS(ds)),' +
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

// 大きさ（幅・高さ）は、ひな形タブに置いた見本のグラフと同じにする（記録した並べ方の数字より、見本のグラフを優先）
function kjLayoutWithSize_(layout, chart) {
  const p = kjPosFromChart_(chart);
  return Object.assign({}, layout, { w: p.w, h: p.h });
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

// 見本の並べ方から、重ならない並べ方を作る：1つ目の左端・行・大きさはそのまま、間隔は「グラフの幅＋すき間」
function kjSpacedLayout_(layout, gap) {
  return { mode: 'px', x0: layout.x0, dx: layout.w + gap, row: layout.row, offY: layout.offY, w: layout.w, h: layout.h };
}

// n 個並べたときの、いちばん右のグラフの右端（px）
function kjChartsRightPx_(layout, n) {
  if (n <= 0) return 0;
  return layout.x0 + (n - 1) * layout.dx + layout.w;
}

// 左端から px まで入るのに要る列の数（今ない列は 100px として数える）
function kjColumnsFor_(widths, px) {
  let c = 0;
  let x = 0;
  while (x < px) {
    c++;
    x += widths[c] == null ? 100 : widths[c];
  }
  return c;
}

// 作ったあとの確かめ：k 番目のグラフ（かたまりの順）が予定の列・ずらし量・行・大きさにあるか、隣と重なっていないか
function kjCheckPlacement_(planned, actual, widths, labels) {
  const problems = [];
  const where = (p) => kjColLetter_(p.col) + p.row + '＋' + p.offX + 'px';
  if (actual.length !== planned.length) problems.push('グラフの数：予定 ' + planned.length + ' 個、実際 ' + actual.length + ' 個');
  const m = Math.min(planned.length, actual.length);
  for (let i = 0; i < m; i++) {
    const p = planned[i];
    const a = actual[i];
    if (p.col !== a.col || p.offX !== a.offX || p.row !== a.row || p.offY !== a.offY || p.w !== a.w || p.h !== a.h) {
      problems.push(labels[i] + '：予定 ' + where(p) + '（' + p.w + '×' + p.h + '）、実際 ' + where(a) + '（' + a.w + '×' + a.h + '）');
    }
  }
  for (let i = 1; i < m; i++) {
    const prevRight = kjLeftPx_(widths, actual[i - 1].col) + actual[i - 1].offX + actual[i - 1].w;
    const left = kjLeftPx_(widths, actual[i].col) + actual[i].offX;
    if (left < prevRight) problems.push(labels[i] + '：左隣（' + labels[i - 1] + '）と ' + (prevRight - left) + 'px 重なっています');
  }
  return { problems: problems };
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
