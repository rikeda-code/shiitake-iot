/**
 * 菌床_発芽進捗_拠点別・号機別：号機のかたまりの取込（メニュー「🔴発芽進捗」＞「取込」「並べ直す」）
 *
 * 置き場所：スプレッドシート「菌床_発芽進捗_拠点別・号機別」に付ける GAS（コンテナバインド）。
 * リポジトリの gas/ に置いても本番には反映されない。Apps Script エディタに貼って保存すること。
 *
 * ── 書き込み先の形（3シート共通）─────────────────────────────
 * 1行目：見出し（A列は空、B〜Z列 day1〜day25）
 * 2行目から下：号機のかたまり（20行ずつ）。並びは開始日の新しい順（上が新しく、下が古い）。
 *   同じ開始日どうしは読む元（号機別サマリー）の並びに合わせる
 *   かたまりの1行目：A列＝号機名（20行を結合）、B列＝栽培開始日、C〜Z列＝前の列＋1日の式
 *   かたまりの2〜20行目：B〜Z列を列ごとに縦に結合（写真・メモ用。写真はセルの中に入れる）
 * いちばん下：お手本の空のかたまり（20行）。新しい号機はこれを写して作る
 * AA列（非表示）：かたまりの1行目に取込キー「号機番号|yyyy-MM-dd」。お手本には「お手本」
 *
 * ── 読む元 ────────────────────────────────────────────────
 * DB共有 ＞ URL_号機別_収穫実績集計：1行目に拠点名（いなべ・群馬・南丹）、A列に年。
 *   今年の行の URL を読む（1月の間は前の年の行も読む）。URL が空なら飛ばす
 * 各 URL の「号機別サマリー」：3行目が見出し、4行目から下がデータ
 *   C 栽培開始日、F 号機（名前）、I 自社ロット、V 号機番号。読むだけで書き込まない
 *
 * ── かたまりを動かすときの安全装置 ────────────────────────────
 * 行を動かす（moveRows）と、セルの上に浮いている画像・グラフ・図形はついて来ない（2026-12-02 に確認）。
 * そのため、動かす範囲に浮いているものが1つでもあれば、動かさずに止めて案内を出す。
 * 行を足すだけ（新しい号機）のときは、浮いているものも一緒にずれるので止めない。
 * ────────────────────────────────────────────────────────
 */

// ── 設定（日付はここ1か所でまとめる）──────────────────────────
const GCB_CUTOFF_DATE = '2026-11-29'; // 栽培開始日がこの日以降（この日を含む）の号機を取り込む

const GCB_DB_SHARE_ID = '1Hy74BTGp25GwOiomNeYCFQWD3jkdFKDa5aJ6FETP9Tg'; // DB共有
const GCB_URL_SHEET_NAME = '号機別_収穫実績集計';
const GCB_URL_SHEET_OLD_NAME = 'URL_号機別_収穫実績集計'; // 新しい名前が無いときに探す古い名前
const GCB_SOURCE_SHEET_NAME = '号機別サマリー';
const GCB_SOURCE_DATA_START_ROW = 4; // 3行目が見出し
const GCB_SITES = {
  'コンテナ/日別_いなべ': 'いなべ',
  'コンテナ/日別_群馬': '群馬',
  'コンテナ/日別_南丹': '南丹',
};
const GCB_LOG_SHEET_NAME = '取込ログ';

const GCB_BLOCK_ROWS = 20;       // かたまり1つの行数
const GCB_FIRST_BLOCK_ROW = 2;   // 最初のかたまりの行
const GCB_DAY_COLS = 25;         // B〜Z列（day1〜day25）
const GCB_KEY_COL = 27;          // AA列：取込キー（非表示）
const GCB_TEMPLATE_MARK = 'お手本';
const GCB_DATE_FIX_DAYS = 20;    // 開始日の直しとみなす日数の幅（1サイクルは40日以上なので重ならない）
const GCB_LIST_MAX = 40;         // 確認画面に出す一覧の最大行数（多いときは省略）
const GCB_SORT_NOTICE = '並びが崩れています。「並べ直す」を使ってください';

// 読む元の列（1始まり）
const GCB_COL_C = 3;  // 栽培開始日
const GCB_COL_F = 6;  // 号機（名前）
const GCB_COL_I = 9;  // 自社ロット
const GCB_COL_V = 22; // 号機番号

/** ファイルを開いたときに「🔴発芽進捗」メニューを出す */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🔴発芽進捗')
    .addItem('取込', 'gcbImport')
    .addItem('並べ直す', 'gcbSort')
    .addToUi();
}

// ════════════════════════════════════════════════════════════
// 取込
// ════════════════════════════════════════════════════════════

/** メニュー「取込」：開いているシートの拠点について、新しい号機のかたまりを足す */
function gcbImport() {
  gcbRunWithSite_(function (ctx) {
    const ui = ctx.ui;
    const plan = gcbMakePlan_(ctx.layout, ctx.source);

    const nothingToShow = plan.adds.length === 0 && plan.rewrites.length === 0 && plan.dateFixes.length === 0 &&
      plan.skips.length === 0 && plan.checks.length === 0;
    if (nothingToShow) {
      gcbWriteBasics_(ctx.sheet, ctx.layout, plan); // キーの書き足しだけ（初回）
      gcbWriteLog_(ctx.ss, ctx.site, gcbLogRows_(plan));
      ui.alert(gcbWithSortNotice_('新しい号機はありません', ctx.layout.blocks, ctx.source));
      return;
    }

    const answer = ui.alert('取込の確認（' + ctx.site + '）', gcbPlanText_(plan), ui.ButtonSet.OK_CANCEL);
    if (answer !== ui.Button.OK) return; // キャンセル：何も変えない

    // 開始日が変わった号機は1台ずつ聞く
    plan.dateFixes.forEach(function (d) {
      const q = d.block.label.split('\n')[0] + ' の開始日が ' + d.block.dateStr + ' → ' + d.src.dateStr +
        ' に変わっています。かたまりを書き換えますか？';
      d.accepted = ui.alert('開始日の書き換え（' + ctx.site + '）', q, ui.ButtonSet.YES_NO) === ui.Button.YES;
    });
    const accepted = plan.dateFixes.filter(function (d) { return d.accepted; });

    // 書き換えた号機の位置を直す動きを先に決め、浮いている画像があれば何も書かずに止める
    const moves = gcbPlanDateFixMoves_(ctx.layout, accepted, ctx.source);
    const blocker = gcbFindFloating_(ctx.sheet, moves.spanTop, moves.spanBottom);
    if (blocker) {
      gcbWriteLog_(ctx.ss, ctx.site, [['', '止めた：' + blocker.row + '行目のかたまりに浮いている写真（開始日の書き換えで位置を直せないため）']]);
      ui.alert(gcbFloatingMessage_(blocker.row) + '\n（取込は行っていません）');
      return;
    }

    gcbWriteBasics_(ctx.sheet, ctx.layout, plan);
    accepted.forEach(function (d) { gcbApplyDateFix_(ctx.sheet, d); });
    gcbDoMoves_(ctx.sheet, ctx.layout, moves.list);
    gcbInsertNew_(ctx.sheet, ctx.layout, plan.adds, ctx.source);
    SpreadsheetApp.flush();
    gcbWriteLog_(ctx.ss, ctx.site, gcbLogRows_(plan));

    let msg = plan.adds.length + '台足しました';
    const extra = [];
    if (plan.rewrites.length) extra.push('A列を書き直した号機：' + plan.rewrites.length + '台');
    if (plan.dateFixes.length) extra.push('開始日を書き換えた号機：' + accepted.length + '台');
    if (extra.length) msg += '（' + extra.join('、') + '）';
    ui.alert(gcbWithSortNotice_(msg, ctx.layout.blocks, ctx.source));
  });
}

// ════════════════════════════════════════════════════════════
// 並べ直す
// ════════════════════════════════════════════════════════════

/** メニュー「並べ直す」：開いている拠点シートのかたまりを開始日の新しい順にそろえる */
function gcbSort() {
  gcbRunWithSite_(function (ctx) {
    const ui = ctx.ui;
    const blocks = ctx.layout.blocks;
    if (blocks.some(function (b) { return !b.dateStr; })) {
      ui.alert('B列に開始日が入っていないかたまりがあるため、並べ直せません（' +
        blocks.filter(function (b) { return !b.dateStr; }).map(function (b) { return b.row + '行目'; }).join('・') + '）');
      return;
    }
    const want = gcbSorted_(blocks, ctx.source);
    const first = want.findIndex(function (b, i) { return b !== blocks[i]; });
    if (first < 0) {
      ui.alert('並びはそろっています（' + blocks.length + '台）');
      return;
    }
    let last = first;
    want.forEach(function (b, i) { if (b !== blocks[i]) last = i; });
    const top = blocks[first].row;
    const bottom = blocks[last].row + GCB_BLOCK_ROWS - 1;
    const blocker = gcbFindFloating_(ctx.sheet, top, bottom);
    if (blocker) {
      gcbWriteLog_(ctx.ss, ctx.site, [['', '止めた：' + blocker.row + '行目のかたまりに浮いている写真（並べ直し）']]);
      ui.alert(gcbFloatingMessage_(blocker.row) + '\n（並べ直しは行っていません）');
      return;
    }

    const lines = ['いまの並び → 並べ直したあと（上から）', ''];
    want.slice(0, GCB_LIST_MAX).forEach(function (b, i) {
      lines.push((i + 1) + '. ' + b.label.split('\n')[0] + '（開始 ' + b.dateStr + '）' + (b === blocks[i] ? '' : '　← ' + b.row + '行目から'));
    });
    if (want.length > GCB_LIST_MAX) lines.push('…ほか ' + (want.length - GCB_LIST_MAX) + '台');
    lines.push('', 'かたまり（20行）を中身ごと動かします。OK で並べ直します。キャンセルなら何も変えません。');
    if (ui.alert('並べ直しの確認（' + ctx.site + '）', lines.join('\n'), ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;

    const moved = gcbReorder_(ctx.sheet, blocks, want);
    SpreadsheetApp.flush();
    gcbWriteLog_(ctx.ss, ctx.site, moved.map(function (b) { return [b.label.split('\n')[0], '並べ直しで動かした（開始 ' + b.dateStr + '）']; }));
    ui.alert('並べ直しました（動かしたかたまり：' + moved.length + '個）');
  });
}

// ════════════════════════════════════════════════════════════
// 共通：拠点の確認・ロック・読み込み
// ════════════════════════════════════════════════════════════

/** 開いているシートが拠点シートか確かめ、ロックを取り、書き込み先と読む元を読んでから fn を呼ぶ */
function gcbRunWithSite_(fn) {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getActiveSheet();
  const site = GCB_SITES[sheet.getName()];
  if (!site) {
    ui.alert('拠点のシートを開いてから押してください');
    return;
  }
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(10000)) {
    ui.alert('ほかの人が取込中です。少し待ってからもう一度押してください');
    return;
  }
  try {
    const layout = gcbReadLayout_(sheet);
    if (layout.error) { ui.alert(layout.error); return; }
    const source = gcbReadSource_(site);
    if (source.error) { ui.alert(source.error); return; }
    gcbAttachRanks_(layout, source);
    fn({ ui: ui, ss: ss, sheet: sheet, site: site, layout: layout, source: source });
  } finally {
    lock.releaseLock();
  }
}

/**
 * 書き込み先のかたまりを上から読む。
 * 戻り値：{ blocks: [{row, label, keyCell, dateStr}], templateRow, templateMarked, tz }
 *         形が崩れているときは { error }
 */
function gcbReadLayout_(sheet) {
  const tz = sheet.getParent().getSpreadsheetTimeZone();
  const hasKeyCol = sheet.getMaxColumns() >= GCB_KEY_COL;
  // お手本のかたまりは中身が空なので getLastRow() では届かない。シートの最後の行まで見る
  const height = sheet.getMaxRows() - GCB_FIRST_BLOCK_ROW + 1;
  if (height < GCB_BLOCK_ROWS) return { error: 'シートの行が足りません。お手本のかたまりがあるか確かめてください' };
  const ab = sheet.getRange(GCB_FIRST_BLOCK_ROW, 1, height, 2).getValues();
  const keys = hasKeyCol ? sheet.getRange(GCB_FIRST_BLOCK_ROW, GCB_KEY_COL, height, 1).getValues() : null;

  // A列で20行を結合しているセルの開始行
  const mergeStarts = {};
  sheet.getRange(GCB_FIRST_BLOCK_ROW, 1, height, 1).getMergedRanges().forEach(function (m) {
    if (m.getNumRows() === GCB_BLOCK_ROWS) mergeStarts[m.getRow()] = true;
  });

  const blocks = [];
  for (let i = 0; i + GCB_BLOCK_ROWS <= height; i += GCB_BLOCK_ROWS) {
    const row = GCB_FIRST_BLOCK_ROW + i;
    const label = String(ab[i][0] == null ? '' : ab[i][0]).trim();
    const keyCell = keys ? String(keys[i][0] == null ? '' : keys[i][0]).trim() : '';
    if (!mergeStarts[row]) {
      return { error: row + '行目からのかたまりの形が崩れています（A列が20行の結合になっていません）。取込を止めました' };
    }
    if (keyCell === GCB_TEMPLATE_MARK || (label === '' && keyCell === '')) {
      return { blocks: blocks, templateRow: row, templateMarked: keyCell === GCB_TEMPLATE_MARK, tz: tz };
    }
    const b = ab[i][1];
    const dateStr = b instanceof Date ? Utilities.formatDate(b, tz, 'yyyy-MM-dd') : '';
    blocks.push({ row: row, label: label, keyCell: keyCell, dateStr: dateStr });
  }
  return { error: 'お手本の空のかたまりが見つかりません。いちばん下にお手本のかたまりがあるか確かめてください' };
}

/** DB共有から拠点の URL を読み、号機別サマリーの行を集める */
function gcbReadSource_(site) {
  const db = SpreadsheetApp.openById(GCB_DB_SHARE_ID);
  const urlSheet = db.getSheetByName(GCB_URL_SHEET_NAME) || db.getSheetByName(GCB_URL_SHEET_OLD_NAME);
  if (!urlSheet) return { error: 'DB共有に「' + GCB_URL_SHEET_NAME + '」シートが見つかりません' };
  const table = urlSheet.getDataRange().getValues();
  const col = table[0].map(function (v) { return String(v).trim(); }).indexOf(site);
  if (col < 0) return { error: 'DB共有の「' + GCB_URL_SHEET_NAME + '」1行目に「' + site + '」がありません' };

  const now = new Date();
  const years = [now.getFullYear()];
  if (now.getMonth() === 0) years.push(now.getFullYear() - 1); // 1月の間は前の年も読む

  const rows = [];
  let opened = 0;
  years.forEach(function (year) {
    table.slice(1).forEach(function (r) {
      if (String(r[0]).trim() !== String(year)) return;
      const url = String(r[col] == null ? '' : r[col]).trim();
      if (!url) return; // 空なら飛ばす
      const m = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
      if (!m) return;
      const src = SpreadsheetApp.openById(m[1]);
      const sh = src.getSheetByName(GCB_SOURCE_SHEET_NAME);
      if (!sh) return;
      opened++;
      const tz = src.getSpreadsheetTimeZone();
      const n = sh.getLastRow() - GCB_SOURCE_DATA_START_ROW + 1;
      if (n <= 0) return;
      const values = sh.getRange(GCB_SOURCE_DATA_START_ROW, 1, n, GCB_COL_V).getValues();
      const shows = sh.getRange(GCB_SOURCE_DATA_START_ROW, 1, n, GCB_COL_V).getDisplayValues();
      values.forEach(function (v, i) {
        rows.push(gcbParseSourceRow_(v, shows[i], year, GCB_SOURCE_DATA_START_ROW + i, tz));
      });
    });
  });
  if (opened === 0) return { error: 'DB共有に、' + site + 'の今年の読む元（URL）が見つかりません' };

  // 読む元の並び（新しい年が先、同じ年は上の行が先）。同じ開始日どうしの順に使う
  const ranked = rows.filter(function (r) { return !r.problem; })
    .sort(function (a, b) { return a.year !== b.year ? b.year - a.year : a.rowNo - b.rowNo; });
  const rankByKey = {};
  ranked.forEach(function (r, i) {
    const k = gcbKey_(r.num, r.dateStr);
    if (!(k in rankByKey)) rankByKey[k] = i;
    r.rank = rankByKey[k];
  });
  return { rows: rows, rankByKey: rankByKey };
}

/** 読む元の1行を、取込に使う形にする（空・エラーの理由も付ける） */
function gcbParseSourceRow_(v, show, year, rowNo, tz) {
  const isErr = function (s) { return /^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NUM!|NULL!|ERROR!)/.test(String(s)); };
  const text = function (x) { return String(x == null ? '' : x).trim(); };
  const c = v[GCB_COL_C - 1], f = text(v[GCB_COL_F - 1]), lot = text(v[GCB_COL_I - 1]), num = text(v[GCB_COL_V - 1]);
  const row = { year: year, rowNo: rowNo, name: f, lot: lot, num: num, dateStr: '', date: null, problem: '' };
  const cErr = isErr(show[GCB_COL_C - 1]) || isErr(c);
  if (c instanceof Date && !cErr) {
    row.date = c;
    row.dateStr = Utilities.formatDate(c, tz, 'yyyy-MM-dd');
  }
  if (!row.dateStr && !f && !num) { row.problem = 'empty'; return row; } // 何も無い行
  const reasons = [];
  if (cErr) reasons.push('C列（栽培開始日）がエラー');
  else if (!row.dateStr) reasons.push('C列（栽培開始日）が空か日付でない');
  if (isErr(show[GCB_COL_F - 1]) || isErr(f)) reasons.push('F列（号機）がエラー');
  else if (!f) reasons.push('F列（号機）が空');
  if (isErr(show[GCB_COL_V - 1]) || isErr(num)) reasons.push('V列（号機番号）がエラー');
  else if (!num) reasons.push('V列（号機番号）が空');
  if (isErr(lot)) row.lot = ''; // 自社ロットのエラーは空として扱う
  row.problem = reasons.join('・');
  return row;
}

/** yyyy-MM-dd どうしの日数の差（b − a） */
function gcbDayDiff_(a, b) {
  const t = function (s) { const p = s.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); };
  return Math.round((t(b) - t(a)) / 86400000);
}

/** 取込キー「号機番号|yyyy-MM-dd」 */
function gcbKey_(num, dateStr) { return num + '|' + dateStr; }

/** A列に入れる文字：号機名（改行）自社ロット。自社ロットが空なら号機名だけ */
function gcbLabel_(name, lot) { return lot ? name + '\n' + lot : name; }

/** 日付を m/d で（ログ用） */
function gcbMd_(dateStr) { const p = dateStr.split('-'); return (+p[1]) + '/' + (+p[2]); }

// ════════════════════════════════════════════════════════════
// 並び順
// ════════════════════════════════════════════════════════════

/** かたまりのキー（AA列か、A列の号機名と B列の日付から作ったもの）を決め、読む元の並び順を付ける */
function gcbAttachRanks_(layout, source) {
  const byName = {};
  source.rows.forEach(function (r) { if (!r.problem && !byName[r.name]) byName[r.name] = r; });
  layout.blocks.forEach(function (b, i) {
    b.pos = i;
    let key = b.keyCell;
    if (!key) {
      const firstLine = b.label.split('\n')[0].trim();
      const same = byName[firstLine];
      if (same && same.dateStr === b.dateStr) key = gcbKey_(same.num, same.dateStr);
      else {
        const m = firstLine.match(/^(.+?)\(/);
        if (m && b.dateStr) key = gcbKey_(m[1].trim(), b.dateStr);
      }
      if (key) b.newKey = true; // キーを書き足すかたまり
    }
    b.key = key || '';
    b.rank = key && (key in source.rankByKey) ? source.rankByKey[key] : null;
  });
}

/**
 * 並びの比べ方：開始日の新しい順。同じ開始日は読む元の並び（rank）、読む元に無いものは今の位置の順。
 * a が b より上に来るべきなら負の数
 */
function gcbCompare_(a, b) {
  const core = gcbCompareCore_(a, b);
  if (core) return core;
  const pa = a.pos == null ? Infinity : a.pos, pb = b.pos == null ? Infinity : b.pos;
  return pa - pb;
}

/** 開始日と読む元の並びだけで比べる（同じなら 0） */
function gcbCompareCore_(a, b) {
  if (a.dateStr !== b.dateStr) return a.dateStr > b.dateStr ? -1 : 1;
  const ra = a.rank == null ? Infinity : a.rank, rb = b.rank == null ? Infinity : b.rank;
  if (ra !== rb) return ra < rb ? -1 : 1;
  return 0;
}

/** 正しい並び（新しい配列を返す。元の配列は変えない） */
function gcbSorted_(blocks) {
  return blocks.slice().sort(gcbCompare_);
}

/** 並びがそろっていなければ、案内の文を足す */
function gcbWithSortNotice_(msg, blocks) {
  const sorted = blocks.every(function (b, i) {
    return i === 0 || !b.dateStr || !blocks[i - 1].dateStr || gcbCompareCore_(blocks[i - 1], b) <= 0;
  });
  return sorted ? msg : msg + '\n\n' + GCB_SORT_NOTICE;
}

// ════════════════════════════════════════════════════════════
// 何をするかを決める
// ════════════════════════════════════════════════════════════

/**
 * 何をするかを決める（ここではシートを変えない）。
 * adds：足す号機、rewrites：A列を書き直す号機、dateFixes：開始日が変わった号機、
 * skips：飛ばした行、checks：キーを作れないかたまり、backfills：キーを書き足すかたまり
 */
function gcbMakePlan_(layout, source) {
  const valid = source.rows.filter(function (r) { return !r.problem; });
  const byKey = {};
  valid.forEach(function (r) {
    const k = gcbKey_(r.num, r.dateStr);
    if (!byKey[k]) byKey[k] = r;
  });

  const backfills = [];
  const checks = [];
  const blockByKey = {};
  layout.blocks.forEach(function (b) {
    if (!b.key) {
      checks.push({ name: b.label.split('\n')[0] || '(空)', reason: b.row + '行目のかたまりのキーを作れません（A列の号機名か B列の日付を確かめてください）' });
      return;
    }
    if (b.newKey) backfills.push({ row: b.row, key: b.key });
    blockByKey[b.key] = b;
  });

  // 読む元に見当たらないかたまり（開始日が直された候補）
  const orphanByNum = {};
  layout.blocks.forEach(function (b) {
    if (b.key && !byKey[b.key]) {
      const num = b.key.split('|')[0];
      (orphanByNum[num] = orphanByNum[num] || []).push(b);
    }
  });

  const adds = [];
  const rewrites = [];
  const dateFixes = [];
  const skips = [];
  const usedOrphans = [];
  source.rows.forEach(function (r) {
    if (r.problem === 'empty') return;
    if (r.problem) {
      // 日付が分かって対象外のものは出さない。日付が分からないものと対象のものは出す
      if (!r.dateStr || r.dateStr >= GCB_CUTOFF_DATE) {
        skips.push({ name: r.name || '(号機名なし)', reason: r.year + '年 ' + r.rowNo + '行目：' + r.problem });
      }
      return;
    }
    if (r.dateStr < GCB_CUTOFF_DATE) return;
    const key = gcbKey_(r.num, r.dateStr);
    if (byKey[key] !== r) return; // 同じキーの2行目以降は1つとして扱う
    const label = gcbLabel_(r.name, r.lot);
    const block = blockByKey[key];
    if (block) {
      if (block.label !== label) rewrites.push({ row: block.row, key: key, name: r.name, before: block.label, label: label });
      return;
    }
    // 同じ号機番号で、読む元に見当たらないかたまりが近い日付（GCB_DATE_FIX_DAYS 日以内）にあれば、
    // 開始日が直されたとみなす（同じ号機番号は次のサイクルでも使われるので、離れた日付は別の号機）
    const orphan = (orphanByNum[r.num] || []).filter(function (o) {
      return o.dateStr && usedOrphans.indexOf(o) < 0 && Math.abs(gcbDayDiff_(o.dateStr, r.dateStr)) <= GCB_DATE_FIX_DAYS;
    })[0];
    if (orphan) {
      usedOrphans.push(orphan);
      dateFixes.push({ block: orphan, src: r, key: key, label: label });
      return;
    }
    adds.push({ key: key, name: r.name, label: label, date: r.date, dateStr: r.dateStr, rank: r.rank });
  });
  return { adds: adds, rewrites: rewrites, dateFixes: dateFixes, skips: skips, checks: checks, backfills: backfills };
}

/** 確認画面の文 */
function gcbPlanText_(plan) {
  const lines = [];
  const one = function (s) { return s.replace('\n', ' / '); };
  const list = function (title, items, fmt) {
    lines.push('■ ' + title + '（' + items.length + '件）');
    if (!items.length) { lines.push('　なし'); return; }
    items.slice(0, GCB_LIST_MAX).forEach(function (x) { lines.push('　・' + fmt(x)); });
    if (items.length > GCB_LIST_MAX) lines.push('　…ほか ' + (items.length - GCB_LIST_MAX) + '件');
  };
  list('足す号機', plan.adds.slice().sort(gcbCompare_), function (x) { return one(x.label) + '（開始 ' + x.dateStr + '）'; });
  list('A列を書き直す号機', plan.rewrites, function (x) { return one(x.before) + ' → ' + one(x.label); });
  list('開始日が変わった号機（OK のあと1台ずつ聞きます）', plan.dateFixes, function (x) {
    return x.block.label.split('\n')[0] + '：' + x.block.dateStr + ' → ' + x.src.dateStr;
  });
  list('飛ばした行と理由', plan.skips.concat(plan.checks), function (x) { return x.name + '：' + x.reason; });
  lines.push('');
  lines.push(plan.adds.length || plan.rewrites.length || plan.dateFixes.length
    ? 'OK で書き込みます。キャンセルなら何も変えません。'
    : '書き込む号機はありません（OK でキーの書き足しだけ行います）。');
  return lines.join('\n');
}

// ════════════════════════════════════════════════════════════
// 書き込み
// ════════════════════════════════════════════════════════════

/** AA列の用意、キーの書き足し、お手本の目印、A列の書き直し */
function gcbWriteBasics_(sheet, layout, plan) {
  if (sheet.getMaxColumns() < GCB_KEY_COL) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), GCB_KEY_COL - sheet.getMaxColumns());
  }
  sheet.getRange(1, GCB_KEY_COL).setValue('取込キー');
  sheet.hideColumns(GCB_KEY_COL);
  plan.backfills.forEach(function (b) { sheet.getRange(b.row, GCB_KEY_COL).setValue(b.key); });
  if (!layout.templateMarked) sheet.getRange(layout.templateRow, GCB_KEY_COL).setValue(GCB_TEMPLATE_MARK);
  plan.rewrites.forEach(function (r) { sheet.getRange(r.row, 1).setValue(r.label); });
}

/** 開始日の書き換え：A列・B列・AA列だけ。C〜Z列の式と2〜20行目の中身はそのまま */
function gcbApplyDateFix_(sheet, d) {
  const b = d.block;
  sheet.getRange(b.row, 1).setValue(d.label);
  sheet.getRange(b.row, 2).setValue(d.src.date);
  sheet.getRange(b.row, GCB_KEY_COL).setValue(d.key);
  d.before = { label: b.label, dateStr: b.dateStr };
  b.label = d.label; b.dateStr = d.src.dateStr; b.key = d.key; b.rank = d.src.rank;
}

/**
 * 書き換えた号機を正しい位置へ動かす手順を決める（シートは変えない）。
 * 書き換えた号機だけを動かし、ほかのかたまりの並びはそのまま。
 * 戻り値：{ list: [{block, toIndex}], spanTop, spanBottom }（動かさないときは spanTop = 0）
 */
function gcbPlanDateFixMoves_(layout, accepted) {
  const order = layout.blocks.slice();
  const list = [];
  let top = Infinity, bottom = 0;
  accepted.forEach(function (d) {
    const b = d.block;
    const fake = { dateStr: d.src.dateStr, rank: d.src.rank, pos: null };
    const from = order.indexOf(b);
    const rest = order.filter(function (x) { return x !== b; });
    let to = rest.findIndex(function (x) { return gcbCompare_(fake, x) < 0; });
    if (to < 0) to = rest.length;
    if (to === from) return;
    list.push({ block: b, toIndex: to });
    rest.splice(to, 0, b);
    order.length = 0; Array.prototype.push.apply(order, rest);
    top = Math.min(top, Math.min(from, to));
    bottom = Math.max(bottom, Math.max(from, to));
  });
  if (!list.length) return { list: [], spanTop: 0, spanBottom: 0 };
  const rowOf = function (i) { return GCB_FIRST_BLOCK_ROW + i * GCB_BLOCK_ROWS; };
  return { list: list, spanTop: rowOf(top), spanBottom: rowOf(bottom) + GCB_BLOCK_ROWS - 1 };
}

/** 決めた手順どおりに、かたまり（20行）を moveRows で動かす */
function gcbDoMoves_(sheet, layout, list) {
  const order = layout.blocks; // 上からの並び（動かすたびに直す）
  list.forEach(function (mv) {
    const from = order.indexOf(mv.block);
    gcbMoveBlock_(sheet, order, from, mv.toIndex);
  });
}

/** order[from] のかたまりを toIndex の位置へ動かし、order と各かたまりの row を直す */
function gcbMoveBlock_(sheet, order, from, to) {
  if (from === to) return;
  const b = order[from];
  const srcRow = GCB_FIRST_BLOCK_ROW + from * GCB_BLOCK_ROWS;
  // moveRows の行き先は「動かす前の行番号で、この行の前に入れる」
  const dest = to < from ? GCB_FIRST_BLOCK_ROW + to * GCB_BLOCK_ROWS
    : GCB_FIRST_BLOCK_ROW + (to + 1) * GCB_BLOCK_ROWS;
  sheet.moveRows(sheet.getRange(srcRow, 1, GCB_BLOCK_ROWS, 1), dest);
  order.splice(from, 1);
  order.splice(to, 0, b);
  order.forEach(function (x, i) { x.row = GCB_FIRST_BLOCK_ROW + i * GCB_BLOCK_ROWS; });
}

/** 並べ直す：上から順に、正しいかたまりを持ってくる（いつも上へ動かす）。動かしたかたまりを返す */
function gcbReorder_(sheet, blocks, want) {
  const order = blocks.slice();
  const moved = [];
  want.forEach(function (b, i) {
    const from = order.indexOf(b);
    if (from !== i) { gcbMoveBlock_(sheet, order, from, i); moved.push(b); }
  });
  return moved;
}

/** 新しい号機を、開始日の順の位置に1台ずつ足す（行の挿入なので浮いている写真もずれない） */
function gcbInsertNew_(sheet, layout, adds) {
  const order = layout.blocks; // 上からの並び（動かしたあとの並び）
  let templateRow = GCB_FIRST_BLOCK_ROW + order.length * GCB_BLOCK_ROWS;

  adds.slice().sort(gcbCompare_).forEach(function (a) {
    let idx = order.findIndex(function (x) { return gcbCompare_(a, x) < 0; });
    if (idx < 0) idx = order.length;
    const row = GCB_FIRST_BLOCK_ROW + idx * GCB_BLOCK_ROWS;
    sheet.insertRowsBefore(row, GCB_BLOCK_ROWS);
    templateRow += GCB_BLOCK_ROWS;
    sheet.getRange(templateRow, 1, GCB_BLOCK_ROWS, GCB_KEY_COL)
      .copyTo(sheet.getRange(row, 1, GCB_BLOCK_ROWS, GCB_KEY_COL)); // 形（結合・書式）を写す
    sheet.getRange(row, 1).setValue(a.label);
    sheet.getRange(row, 2).setValue(a.date);
    sheet.getRange(row, 3, 1, GCB_DAY_COLS - 1).setFormulaR1C1('=RC[-1]+1');
    sheet.getRange(row, GCB_KEY_COL).setValue(a.key);
    const blk = { row: row, label: a.label, keyCell: a.key, key: a.key, dateStr: a.dateStr, rank: a.rank, pos: null };
    order.splice(idx, 0, blk);
    order.forEach(function (x, i) { x.row = GCB_FIRST_BLOCK_ROW + i * GCB_BLOCK_ROWS; });
  });
  layout.templateRow = templateRow;
}

// ════════════════════════════════════════════════════════════
// 安全装置：浮いている画像・グラフ・図形
// ════════════════════════════════════════════════════════════

/**
 * top〜bottom 行に、セルの上に浮いている画像・グラフ・図形があれば、そのかたまりの1行目の行番号を返す。
 * 無ければ null。top が 0 なら調べない
 */
function gcbFindFloating_(sheet, top, bottom) {
  if (!top) return null;
  const rows = [];
  sheet.getImages().forEach(function (img) { rows.push(img.getAnchorCell().getRow()); });
  sheet.getCharts().forEach(function (c) { rows.push(c.getContainerInfo().getAnchorRow()); });
  sheet.getDrawings().forEach(function (d) { rows.push(d.getContainerInfo().getAnchorRow()); });
  const hit = rows.filter(function (r) { return r >= top && r <= bottom; }).sort(function (a, b) { return a - b; })[0];
  if (hit == null) return null;
  return { row: GCB_FIRST_BLOCK_ROW + Math.floor((hit - GCB_FIRST_BLOCK_ROW) / GCB_BLOCK_ROWS) * GCB_BLOCK_ROWS };
}

function gcbFloatingMessage_(row) {
  return row + '行目のかたまりに、セルの上に置いたままの写真があります。写真を右クリック →「選択したセルに画像を置く」でセルに入れてから、もう一度押してください';
}

// ════════════════════════════════════════════════════════════
// ログ
// ════════════════════════════════════════════════════════════

function gcbLogRows_(plan) {
  const rows = [];
  const one = function (s) { return s.replace('\n', ' / '); };
  plan.adds.forEach(function (a) { rows.push([a.name, '足した（開始 ' + a.dateStr + '）']); });
  plan.rewrites.forEach(function (r) { rows.push([r.name, 'A列を書き直した（' + one(r.before) + ' → ' + one(r.label) + '）']); });
  plan.dateFixes.forEach(function (d) {
    if (d.accepted) rows.push([d.src.name, '開始日を書き換えた（' + gcbMd_(d.before.dateStr) + ' → ' + gcbMd_(d.src.dateStr) + '）']);
    else rows.push([d.block.label.split('\n')[0], '書き換えなかった（開始日 ' + gcbMd_(d.block.dateStr) + ' → 読む元 ' + gcbMd_(d.src.dateStr) + '）']);
  });
  plan.backfills.forEach(function (b) { rows.push([b.key, 'キーを書き足した']); });
  plan.checks.forEach(function (c) { rows.push([c.name, c.reason]); });
  plan.skips.forEach(function (s) { rows.push([s.name, '飛ばした：' + s.reason]); });
  if (!rows.length) rows.push(['', '新しい号機なし']);
  return rows;
}

/** 「取込ログ」シートに1行ずつ残す。rows：[[号機名, したこと]] */
function gcbWriteLog_(ss, site, rows) {
  if (!rows.length) return;
  let log = ss.getSheetByName(GCB_LOG_SHEET_NAME);
  if (!log) {
    log = ss.insertSheet(GCB_LOG_SHEET_NAME);
    log.appendRow(['日時', '押した人', '拠点', '号機名', 'したこと']);
    log.setFrozenRows(1);
  }
  const now = new Date();
  const user = Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || '(不明)';
  const out = rows.map(function (r) { return [now, user, site, r[0], r[1]]; });
  log.getRange(log.getLastRow() + 1, 1, out.length, 5).setValues(out);
}
