/**
 * 菌床_発芽進捗_拠点別・号機別：号機のかたまりの取込（メニュー「発芽進捗」＞「取込」）
 *
 * 置き場所：スプレッドシート「菌床_発芽進捗_拠点別・号機別」に付ける GAS（コンテナバインド）。
 * リポジトリの gas/ に置いても本番には反映されない。Apps Script エディタに貼って保存すること。
 *
 * ── 書き込み先の形（3シート共通）─────────────────────────────
 * 1行目：見出し（A列は空、B〜Z列 day1〜day25）
 * 2行目から下：号機のかたまり（20行ずつ、新しい順）
 *   かたまりの1行目：A列＝号機名（20行を結合）、B列＝栽培開始日、C〜Z列＝前の列＋1日の式
 *   かたまりの2〜20行目：B〜Z列を列ごとに縦に結合（写真・メモ用）
 * いちばん下：お手本の空のかたまり（20行）。新しい号機はこれを写して作る
 * AA列（非表示）：かたまりの1行目に取込キー「号機番号|yyyy-MM-dd」。お手本には「お手本」
 *
 * ── 読む元 ────────────────────────────────────────────────
 * DB共有 ＞ URL_号機別_収穫実績集計：1行目に拠点名（いなべ・群馬・南丹）、A列に年。
 *   今年の行の URL を読む（1月の間は前の年の行も読む）。URL が空なら飛ばす
 * 各 URL の「号機別サマリー」：3行目が見出し、4行目から下がデータ
 *   C 栽培開始日、F 号機（名前）、I 自社ロット、V 号機番号。読むだけで書き込まない
 * ────────────────────────────────────────────────────────
 */

// ── 設定（日付はここ1か所でまとめる）──────────────────────────
const GCB_CUTOFF_DATE = '2026-11-29'; // 栽培開始日がこの日以降（この日を含む）の号機を取り込む

const GCB_DB_SHARE_ID = '1Hy74BTGp25GwOiomNeYCFQWD3jkdFKDa5aJ6FETP9Tg'; // DB共有
const GCB_URL_SHEET_NAME = 'URL_号機別_収穫実績集計';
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
const GCB_LIST_MAX = 40;        // 確認画面に出す一覧の最大行数（多いときは省略）

// 読む元の列（1始まり）
const GCB_COL_C = 3;  // 栽培開始日
const GCB_COL_F = 6;  // 号機（名前）
const GCB_COL_I = 9;  // 自社ロット
const GCB_COL_V = 22; // 号機番号

/** ファイルを開いたときに「発芽進捗」メニューを出す */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🔴発芽進捗')
    .addItem('取込', 'gcbImport')
    .addToUi();
}

/** メニュー「取込」：開いているシートの拠点について、新しい号機のかたまりを足す */
function gcbImport() {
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
    if (layout.error) {
      ui.alert(layout.error);
      return;
    }
    const source = gcbReadSource_(site);
    if (source.error) {
      ui.alert(source.error);
      return;
    }
    const plan = gcbMakePlan_(layout, source);

    const nothingToShow = plan.adds.length === 0 && plan.rewrites.length === 0 &&
      plan.skips.length === 0 && plan.checks.length === 0;
    if (nothingToShow) {
      gcbWrite_(sheet, layout, plan); // キーの書き足しだけ（初回）
      gcbWriteLog_(ss, site, plan);
      ui.alert('新しい号機はありません');
      return;
    }

    const answer = ui.alert('取込の確認（' + site + '）', gcbPlanText_(plan), ui.ButtonSet.OK_CANCEL);
    if (answer !== ui.Button.OK) return; // キャンセル：何も変えない

    gcbWrite_(sheet, layout, plan);
    gcbWriteLog_(ss, site, plan);
    let msg = plan.adds.length + '台足しました';
    if (plan.rewrites.length) msg += '（A列を書き直した号機：' + plan.rewrites.length + '台）';
    ui.alert(msg);
  } finally {
    lock.releaseLock();
  }
}

/**
 * 書き込み先のかたまりを上から読む。
 * 戻り値：{ blocks: [{row, label, keyCell, key, dateStr}], templateRow, templateMarked, hasKeyCol, tz }
 *         形が崩れているときは { error }
 */
function gcbReadLayout_(sheet) {
  const tz = sheet.getParent().getSpreadsheetTimeZone();
  const maxCols = sheet.getMaxColumns();
  const hasKeyCol = maxCols >= GCB_KEY_COL;
  // お手本のかたまりは中身が空なので getLastRow() では届かない。シートの最後の行まで見る
  const height = sheet.getMaxRows() - GCB_FIRST_BLOCK_ROW + 1;
  if (height < GCB_BLOCK_ROWS) return { error: 'シートの行が足りません。お手本のかたまりがあるか確かめてください' };
  const ab = sheet.getRange(GCB_FIRST_BLOCK_ROW, 1, height, 2).getValues();
  const keys = hasKeyCol
    ? sheet.getRange(GCB_FIRST_BLOCK_ROW, GCB_KEY_COL, height, 1).getValues()
    : null;

  // A列で20行を結合しているセルの開始行
  const mergeStarts = {};
  sheet.getRange(GCB_FIRST_BLOCK_ROW, 1, height, 1).getMergedRanges().forEach(function (m) {
    if (m.getNumRows() === GCB_BLOCK_ROWS) mergeStarts[m.getRow()] = true;
  });

  const blocks = [];
  for (let i = 0; i < height; i += GCB_BLOCK_ROWS) {
    const row = GCB_FIRST_BLOCK_ROW + i;
    const label = String(ab[i][0] == null ? '' : ab[i][0]).trim();
    const keyCell = keys ? String(keys[i][0] == null ? '' : keys[i][0]).trim() : '';
    if (!mergeStarts[row]) {
      return { error: row + '行目からのかたまりの形が崩れています（A列が20行の結合になっていません）。取込を止めました' };
    }
    if (keyCell === GCB_TEMPLATE_MARK || (label === '' && keyCell === '')) {
      return { blocks: blocks, templateRow: row, templateMarked: keyCell === GCB_TEMPLATE_MARK, hasKeyCol: hasKeyCol, tz: tz };
    }
    const b = ab[i][1];
    const dateStr = b instanceof Date ? Utilities.formatDate(b, tz, 'yyyy-MM-dd') : '';
    blocks.push({ row: row, label: label, keyCell: keyCell, dateStr: dateStr });
  }
  return { error: 'お手本の空のかたまりが見つかりません。いちばん下にお手本のかたまりがあるか確かめてください' };
}

/** DB共有から拠点の URL を読み、号機別サマリーの行を集める */
function gcbReadSource_(site) {
  const urlSheet = SpreadsheetApp.openById(GCB_DB_SHARE_ID).getSheetByName(GCB_URL_SHEET_NAME);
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
  return { rows: rows };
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

/**
 * 何をするかを決める（ここではシートを変えない）。
 * adds：足す号機、rewrites：A列を書き直す号機、skips：飛ばした行、checks：要確認、
 * backfills：キーを書き足すかたまり
 */
function gcbMakePlan_(layout, source) {
  const valid = source.rows.filter(function (r) { return !r.problem; });
  const byKey = {};
  const byName = {};
  valid.forEach(function (r) {
    const k = gcbKey_(r.num, r.dateStr);
    if (!byKey[k]) byKey[k] = r;
    if (!byName[r.name]) byName[r.name] = r;
  });

  // 今あるかたまりのキー（無ければ A列の号機名と B列の日付から作る）
  const backfills = [];
  const checks = [];
  const blockByKey = {};
  layout.blocks.forEach(function (b) {
    let key = b.keyCell;
    if (!key) {
      const firstLine = b.label.split('\n')[0].trim();
      const same = byName[firstLine];
      if (same && same.dateStr === b.dateStr) {
        key = gcbKey_(same.num, same.dateStr);
      } else {
        const m = firstLine.match(/^(.+?)\(/);
        if (m && b.dateStr) key = gcbKey_(m[1].trim(), b.dateStr);
      }
      if (!key) {
        checks.push({ name: firstLine || '(空)', reason: b.row + '行目のかたまりのキーを作れません（A列の号機名か B列の日付を確かめてください）' });
        return;
      }
      backfills.push({ row: b.row, key: key });
    }
    b.key = key;
    blockByKey[key] = b;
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
  const skips = [];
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
    const orphans = (orphanByNum[r.num] || []).filter(function (o) {
      return o.dateStr && Math.abs(gcbDayDiff_(o.dateStr, r.dateStr)) <= GCB_DATE_FIX_DAYS;
    });
    if (orphans.length) {
      checks.push({
        name: r.name,
        reason: '要確認：開始日が直された可能性があります（かたまり「' + orphans[0].label.split('\n')[0] + '」の日付 ' +
          orphans[0].dateStr + ' と、読む元の ' + r.dateStr + ' が違います）。足していません',
      });
      return;
    }
    adds.push({ key: key, name: r.name, label: label, date: r.date, dateStr: r.dateStr, rowNo: r.rowNo, year: r.year });
  });

  // 古い順（同じ日は読む元の下の行から）に並べる。1台ずつ一番上に足すので、最後は新しい順になる
  adds.sort(function (a, b) {
    if (a.dateStr !== b.dateStr) return a.dateStr < b.dateStr ? -1 : 1;
    if (a.year !== b.year) return a.year - b.year;
    return b.rowNo - a.rowNo;
  });
  return { adds: adds, rewrites: rewrites, skips: skips, checks: checks, backfills: backfills };
}

/** 確認画面の文 */
function gcbPlanText_(plan) {
  const lines = [];
  const list = function (title, items, fmt) {
    lines.push('■ ' + title + '（' + items.length + '件）');
    if (!items.length) { lines.push('　なし'); return; }
    items.slice(0, GCB_LIST_MAX).forEach(function (x) { lines.push('　・' + fmt(x)); });
    if (items.length > GCB_LIST_MAX) lines.push('　…ほか ' + (items.length - GCB_LIST_MAX) + '件');
  };
  // 新しい順に見せる（足すのは古い順）
  list('足す号機', plan.adds.slice().reverse(), function (x) { return x.label.replace('\n', ' / ') + '（開始 ' + x.dateStr + '）'; });
  list('A列を書き直す号機', plan.rewrites, function (x) {
    return x.before.replace('\n', ' / ') + ' → ' + x.label.replace('\n', ' / ');
  });
  list('飛ばした行と理由', plan.skips.concat(plan.checks), function (x) { return x.name + '：' + x.reason; });
  lines.push('');
  lines.push(plan.adds.length || plan.rewrites.length ? 'OK で書き込みます。キャンセルなら何も変えません。' : '書き込む号機はありません（OK でキーの書き足しだけ行います）。');
  return lines.join('\n');
}

/** シートに書き込む（キーの書き足し → A列の書き直し → 新しい号機を古い順に一番上へ） */
function gcbWrite_(sheet, layout, plan) {
  // AA列（キー）を用意して隠す
  if (sheet.getMaxColumns() < GCB_KEY_COL) {
    sheet.insertColumnsAfter(sheet.getMaxColumns(), GCB_KEY_COL - sheet.getMaxColumns());
  }
  sheet.getRange(1, GCB_KEY_COL).setValue('取込キー');
  sheet.hideColumns(GCB_KEY_COL);

  plan.backfills.forEach(function (b) { sheet.getRange(b.row, GCB_KEY_COL).setValue(b.key); });
  if (!layout.templateMarked) sheet.getRange(layout.templateRow, GCB_KEY_COL).setValue(GCB_TEMPLATE_MARK);
  plan.rewrites.forEach(function (r) { sheet.getRange(r.row, 1).setValue(r.label); });

  let templateRow = layout.templateRow;
  plan.adds.forEach(function (a) {
    sheet.insertRowsBefore(GCB_FIRST_BLOCK_ROW, GCB_BLOCK_ROWS);
    templateRow += GCB_BLOCK_ROWS;
    const width = GCB_KEY_COL;
    sheet.getRange(templateRow, 1, GCB_BLOCK_ROWS, width)
      .copyTo(sheet.getRange(GCB_FIRST_BLOCK_ROW, 1, GCB_BLOCK_ROWS, width)); // 形（結合・書式）を写す
    sheet.getRange(GCB_FIRST_BLOCK_ROW, 1).setValue(a.label);
    sheet.getRange(GCB_FIRST_BLOCK_ROW, 2).setValue(a.date);
    sheet.getRange(GCB_FIRST_BLOCK_ROW, 3, 1, GCB_DAY_COLS - 1).setFormulaR1C1('=RC[-1]+1');
    sheet.getRange(GCB_FIRST_BLOCK_ROW, GCB_KEY_COL).setValue(a.key);
  });
  SpreadsheetApp.flush();
}

/** 「取込ログ」シートに1行ずつ残す */
function gcbWriteLog_(ss, site, plan) {
  let log = ss.getSheetByName(GCB_LOG_SHEET_NAME);
  if (!log) {
    log = ss.insertSheet(GCB_LOG_SHEET_NAME);
    log.appendRow(['日時', '押した人', '拠点', '号機名', 'したこと']);
    log.setFrozenRows(1);
  }
  const now = new Date();
  const user = Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || '(不明)';
  const rows = [];
  plan.adds.forEach(function (a) { rows.push([now, user, site, a.name, '足した（開始 ' + a.dateStr + '）']); });
  plan.rewrites.forEach(function (r) { rows.push([now, user, site, r.name, 'A列を書き直した（' + r.before.replace('\n', ' / ') + ' → ' + r.label.replace('\n', ' / ') + '）']); });
  plan.backfills.forEach(function (b) { rows.push([now, user, site, b.key, 'キーを書き足した']); });
  plan.checks.forEach(function (c) { rows.push([now, user, site, c.name, c.reason]); });
  plan.skips.forEach(function (s) { rows.push([now, user, site, s.name, '飛ばした：' + s.reason]); });
  if (!rows.length) rows.push([now, user, site, '', '新しい号機なし']);
  log.getRange(log.getLastRow() + 1, 1, rows.length, 5).setValues(rows);
}
