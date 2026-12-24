/**
 * 菌床発注量決定プロセス：収穫予実の週次報告の「実績」を取り込む（メニュー「🔴収穫予実」＞「取込」）
 *
 * 置き場所：スプレッドシート「菌床発注量決定プロセス」に付ける GAS（コンテナバインド）。
 * リポジトリの gas/ に置いても本番には反映されない。Apps Script エディタに貼って保存すること。
 * 時刻で自動に動く仕掛け（トリガー）は作らない。押したときだけ動く。
 *
 * ── 書き込み先「収穫予実_進捗」の形（2026-12-02 に読み取った形）─────────────
 * メインの表（100行目より上）：拠点ごとのかたまり（いなべ・群馬・南丹）。A列が見出し
 *   かたまりの1行目：A列＝拠点名、B列から右＝「m/dMRP」の式
 *   「対象週」の行：B列＝週の月曜の日付、C列から右＝「=B3+7」のような式
 *   「１回目」「２回目」「差異…」の行：式。ここは変えない
 *   「実績」の行：週の合計（kg、値で入れる）
 *   「実績（15日まで）」の行：週の収穫のうち、菌床投入日から15日目までの号機の分（kg、値で入れる）
 *   書き込むのはこの2行だけ。16日以降の分は補助の表で「実績 − 実績（15日まで）」の式で出す
 *   （実績と明細の合計がずれたときは実績を正とし、ずれた分は16日以降に入る）
 * 行番号・列番号は決めず、A列の見出し（拠点名・「対象週」・「実績」・「実績（15日まで）」）と、対象週の行の日付で探す。
 * 補助の表（100行目から下）とグラフはメインの表を式で読むので触らない。
 *
 * ── 読む元 ────────────────────────────────────────────────
 * DB共有 ＞「URL_収穫管理表」シート（無ければ「収穫管理表」）：1行目に拠点名、A列に年月（2026/11 の1日の日付）。
 *   各拠点・各月の収穫管理表の URL
 * 各収穫管理表の「総計」シート：見出しの行に「日付」「日別総収量」。下の行の A列＝日（日付の「日」だけ使う）、
 *   日別総収量＝秀品＋優品＋袋品（規格外は含まない）。列は見出しで探す。読むだけで書き込まない
 * 「実績（15日まで）」の読む元：
 *   DB共有 ＞「号機別_収穫実績集計」シート（無ければ古い名前「URL_号機別_収穫実績集計」）：1行目に拠点名、A列に年。
 *     各拠点・各年の「担当号機収穫管理」の URL（その年の URL が空なら前の年のファイルを使う）
 *   担当号機収穫管理の「_取込_明細」：1行目が見出し。「日付」「号機」「合計」（秀＋優＋袋）を見出しで探す
 *   担当号機収穫管理の「_取込_台帳」：1行目が見出し。「号機」「菌床投入日」を見出しで探す
 *   明細の1行ごとに、同じ号機で、その日以前のいちばん新しい菌床投入日を台帳から選び、
 *   投入日を1日目として15日目までなら「15日まで」に足す。台帳に無い号機の分は足さない（16日以降に入る）
 *   シートが見つからないときは何も書かずに止めて、案内を出す。読むだけで書き込まない
 *
 * ── 押したときの動き ─────────────────────────────────────────
 * 今週（今日を含む月〜日の週）は月曜〜今日の合計（途中）、その前の2週は月〜日の合計（確定）を入れ直す。
 * 月をまたぐ週は2か月分のファイルを足す。今週の列が無ければ右に1列足し、左の列をコピーしてから入れる。
 * 確認画面で OK のときだけ書き込む。結果は「実績取込ログ」シートに残す。
 * ────────────────────────────────────────────────────────
 */

// ── 設定 ────────────────────────────────────────────────
const HWA_TARGET_SHEET_NAME = '収穫予実_進捗';
const HWA_SITES = ['いなべ', '群馬', '南丹'];
const HWA_MAIN_LAST_ROW = 99;        // メインの表はこの行まで（100行目から下は補助の表）
const HWA_LABEL_WEEK = '対象週';
const HWA_LABEL_ACTUAL = '実績';
const HWA_PAST_WEEKS = 2;            // 今週のほかに入れ直す、前の週の数
const HWA_MAX_ADD_COLS = 8;          // 今週の列を探して足す列の上限（式の崩れで止まらなくなるのを防ぐ）

const HWA_DB_SHARE_ID = '1Hy74BTGp25GwOiomNeYCFQWD3jkdFKDa5aJ6FETP9Tg'; // DB共有
const HWA_URL_SHEET_NAMES = ['URL_収穫管理表', '収穫管理表'];
const HWA_SOURCE_SHEET_NAME = '総計';
const HWA_HEAD_DATE = '日付';
const HWA_HEAD_TOTAL = '日別総収量';
const HWA_HEAD_SEARCH_ROWS = 10;     // 見出しの行を探す範囲（上から）
const HWA_LOG_SHEET_NAME = '実績取込ログ';

// 「実績（15日まで）」
const HWA_LABEL_EARLY = '実績（15日まで）';
const HWA_EARLY_DAYS = 15;           // 菌床投入日を1日目として、この日目までを「15日まで」にする
const HWA_UNIT_URL_SHEET_NAMES = ['号機別_収穫実績集計', 'URL_号機別_収穫実績集計']; // 先の名前から探す（後ろは古い名前）
const HWA_DETAIL_SHEET_NAMES = ['_取込_明細'];
const HWA_LEDGER_SHEET_NAMES = ['_取込_台帳'];
const HWA_DETAIL_HEADS = { date: '日付', unit: '号機', total: '合計' };
const HWA_LEDGER_HEADS = { unit: '号機', start: '菌床投入日' };

/** ファイルを開いたときに「🔴収穫予実」メニューを出す（ヘルプの右に出る） */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🔴収穫予実')
    .addItem('取込', 'hwaImport')
    .addItem('最盛期の更新', 'hwrUpdate') // gas/harvest-rampup.gs
    .addToUi();
}

/** 今の日時（テストで差し替えるため1か所にまとめる） */
function hwaNow_() { return new Date(); }

// ════════════════════════════════════════════════════════════
// 取込
// ════════════════════════════════════════════════════════════

/** メニュー「取込」：3拠点の今週と前の2週の実績を入れ直す */
function hwaImport() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(HWA_TARGET_SHEET_NAME);
  if (!sheet) { ui.alert('「' + HWA_TARGET_SHEET_NAME + '」シートが見つかりません'); return; }

  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(10000)) {
    ui.alert('ほかの人が取込中です。少し待ってからもう一度押してください');
    return;
  }
  try {
    const tz = ss.getSpreadsheetTimeZone();
    const today = Utilities.formatDate(hwaNow_(), tz, 'yyyy-MM-dd');
    const weeks = hwaTargetWeeks_(today);

    const blocks = hwaFindBlocks_(sheet, tz);
    if (blocks.error) { ui.alert(blocks.error); return; }

    const source = hwaReadSource_(weeks, today);
    if (source.error) { ui.alert(source.error); return; }

    const early = hwaReadEarly_(weeks, today);
    if (early.error) { ui.alert(early.error); return; }

    const plan = hwaMakePlan_(blocks, source, weeks, today, early);
    if (!plan.items.length) {
      ui.alert('取込の確認', hwaPlanText_(plan, today) + '\n\n書き込めるものがありません', ui.ButtonSet.OK);
      return;
    }
    const answer = ui.alert('取込の確認', hwaPlanText_(plan, today), ui.ButtonSet.OK_CANCEL);
    if (answer !== ui.Button.OK) return; // キャンセル：何も変えない

    const done = [];
    const failed = [];
    plan.items.forEach(function (it) {
      const col = it.col || hwaAddWeekColumn_(sheet, it.block, it.week, tz);
      if (!col) { failed.push(it); return; }
      const cell = sheet.getRange(it.block.actualRow, col);
      cell.setValue(it.value);
      cell.setNote(it.note);
      const eCell = sheet.getRange(it.block.earlyRow, col);
      eCell.setValue(it.early);
      eCell.setNote(it.note);
      done.push(it);
    });
    SpreadsheetApp.flush();
    hwaWriteLog_(ss, done, failed);

    let msg = '取り込みました（' + done.length + '件）';
    if (failed.length) {
      msg += '\n\n書き込めなかったもの：\n' + failed.map(function (it) {
        return '　・' + it.site + ' ' + hwaMd_(it.week) + '週：今週の列を足せませんでした（対象週の行の日付を確かめてください）';
      }).join('\n');
    }
    ui.alert(msg);
  } finally {
    lock.releaseLock();
  }
}

// ════════════════════════════════════════════════════════════
// 日付
// ════════════════════════════════════════════════════════════

function hwaUtc_(s) { const p = s.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
function hwaStr_(t) { return new Date(t).toISOString().slice(0, 10); }
function hwaAddDays_(s, n) { return hwaStr_(hwaUtc_(s) + n * 86400000); }
function hwaMd_(s) { const p = s.split('-'); return (+p[1]) + '/' + (+p[2]); }

/** その日を含む週の月曜 */
function hwaMonday_(s) {
  const dow = new Date(hwaUtc_(s)).getUTCDay(); // 0=日
  return hwaAddDays_(s, -((dow + 6) % 7));
}

/** 入れ直す週（古い順）：[{start, end, last, done}]。last＝合計する最後の日、done＝週が終わっているか */
function hwaTargetWeeks_(today) {
  const thisMon = hwaMonday_(today);
  const out = [];
  for (let i = HWA_PAST_WEEKS; i >= 0; i--) {
    const start = hwaAddDays_(thisMon, -7 * i);
    const end = hwaAddDays_(start, 6);
    const done = end < today;
    out.push({ start: start, end: end, last: done ? end : today, done: done });
  }
  return out;
}

// ════════════════════════════════════════════════════════════
// 書き込み先：拠点のかたまりを探す
// ════════════════════════════════════════════════════════════

/**
 * メインの表から拠点ごとのかたまりを探す。
 * 戻り値：{ いなべ: {site, top, bottom, weekRow, actualRow, cols: {'yyyy-MM-dd': 列}, lastDateCol}, … } か { error }
 */
function hwaFindBlocks_(sheet, tz) {
  const height = Math.min(HWA_MAIN_LAST_ROW, sheet.getMaxRows());
  const width = sheet.getMaxColumns();
  const values = sheet.getRange(1, 1, height, width).getValues();
  const label = function (r) { return String(values[r - 1][0] == null ? '' : values[r - 1][0]).trim(); };
  const out = {};
  const errors = [];

  HWA_SITES.forEach(function (site) {
    let top = 0;
    for (let r = 1; r <= height; r++) if (label(r) === site) { top = r; break; }
    if (!top) { errors.push('A列に「' + site + '」が見つかりません'); return; }
    // かたまりの終わり：A列が空になる前の行、またはほかの拠点の行の前
    let bottom = top;
    while (bottom + 1 <= height && label(bottom + 1) !== '' && HWA_SITES.indexOf(label(bottom + 1)) < 0) bottom++;
    let weekRow = 0;
    let actualRow = 0;
    let earlyRow = 0;
    for (let r = top + 1; r <= bottom; r++) {
      if (!weekRow && label(r) === HWA_LABEL_WEEK) weekRow = r;
      if (!actualRow && label(r) === HWA_LABEL_ACTUAL) actualRow = r;
      if (!earlyRow && label(r) === HWA_LABEL_EARLY) earlyRow = r;
    }
    if (!weekRow) { errors.push(site + 'の「' + HWA_LABEL_WEEK + '」の行が見つかりません'); return; }
    if (!actualRow) { errors.push(site + 'の「' + HWA_LABEL_ACTUAL + '」の行が見つかりません'); return; }
    if (!earlyRow) { errors.push(site + 'の「' + HWA_LABEL_EARLY + '」の行が見つかりません（「実績」の下に、A列が「' + HWA_LABEL_EARLY + '」の行があるか確かめてください）'); return; }

    const cols = {};
    let lastDateCol = 0;
    for (let c = 2; c <= width; c++) {
      const v = values[weekRow - 1][c - 1];
      if (v instanceof Date) {
        cols[Utilities.formatDate(v, tz, 'yyyy-MM-dd')] = c;
        lastDateCol = c;
      }
    }
    if (!lastDateCol) { errors.push(site + 'の「' + HWA_LABEL_WEEK + '」の行に日付がありません'); return; }
    out[site] = {
      site: site, top: top, bottom: bottom, weekRow: weekRow, actualRow: actualRow, earlyRow: earlyRow, cols: cols, lastDateCol: lastDateCol,
      actuals: values[actualRow - 1], earlies: values[earlyRow - 1],
    };
  });
  if (errors.length) return { error: '「' + HWA_TARGET_SHEET_NAME + '」の形が想定と違うため、止めました。\n' + errors.join('\n') };
  return out;
}

/**
 * 週の列が無いとき、右に1列ずつ足して（左の列をコピー）週の列を作る。作れた列番号を返す。作れなければ 0
 * コピーするのはその拠点のかたまりの行だけ（ほかの拠点や補助の表には触らない）
 */
function hwaAddWeekColumn_(sheet, block, week, tz) {
  for (let n = 0; n < HWA_MAX_ADD_COLS; n++) {
    const left = block.lastDateCol;
    const col = left + 1;
    if (col > sheet.getMaxColumns()) sheet.insertColumnsAfter(sheet.getMaxColumns(), 1);
    const height = block.bottom - block.top + 1;
    sheet.getRange(block.top, left, height, 1).copyTo(sheet.getRange(block.top, col, height, 1));
    // 実績・実績（15日まで）の行は、コピーした左の値・メモを消しておく（あとで書く）
    sheet.getRange(block.actualRow, col).clearContent().clearNote();
    sheet.getRange(block.earlyRow, col).clearContent().clearNote();
    SpreadsheetApp.flush();
    let v = sheet.getRange(block.weekRow, col).getValue();
    const leftV = sheet.getRange(block.weekRow, left).getValue();
    const want = leftV instanceof Date ? hwaAddDays_(Utilities.formatDate(leftV, tz, 'yyyy-MM-dd'), 7) : '';
    if (!(v instanceof Date) || Utilities.formatDate(v, tz, 'yyyy-MM-dd') !== want) {
      // 左の列の日付が式でなく値だったとき：左＋7 の式にする
      sheet.getRange(block.weekRow, col).setFormula('=' + hwaA1_(block.weekRow, left) + '+7');
      SpreadsheetApp.flush();
      v = sheet.getRange(block.weekRow, col).getValue();
    }
    if (!(v instanceof Date)) return 0;
    const got = Utilities.formatDate(v, tz, 'yyyy-MM-dd');
    if (got !== want) return 0;
    block.cols[got] = col;
    block.lastDateCol = col;
    if (got === week) return col;
    if (got > week) return 0;
  }
  return 0;
}

function hwaA1_(row, col) {
  let s = '';
  for (let c = col; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s;
  return s + row;
}

// ════════════════════════════════════════════════════════════
// 読む元：収穫管理表の「総計」
// ════════════════════════════════════════════════════════════

/**
 * 入れ直す週にかかる月の「総計」を、拠点ごとに読む。
 * 戻り値：{ daily: {拠点: {'yyyy-MM-dd': kg}}, problems: {拠点: {'yyyy-MM': 理由}} } か { error }
 */
function hwaReadSource_(weeks, today) {
  const db = SpreadsheetApp.openById(HWA_DB_SHARE_ID);
  let urlSheet = null;
  HWA_URL_SHEET_NAMES.forEach(function (n) { if (!urlSheet) urlSheet = db.getSheetByName(n); });
  if (!urlSheet) return { error: 'DB共有に「' + HWA_URL_SHEET_NAMES[0] + '」シートが見つかりません' };
  const dbTz = db.getSpreadsheetTimeZone();
  const table = urlSheet.getDataRange().getValues();
  const head = table[0].map(function (v) { return String(v == null ? '' : v).trim(); });

  // 読む月（週の最初の日から今日まで）
  const months = [];
  for (let d = weeks[0].start; d <= today; d = hwaAddDays_(d, 1)) {
    const m = d.slice(0, 7);
    if (months.indexOf(m) < 0) months.push(m);
  }

  const daily = {};
  const problems = {};
  HWA_SITES.forEach(function (site) {
    daily[site] = {};
    problems[site] = {};
    const col = head.indexOf(site);
    months.forEach(function (m) {
      if (col < 0) { problems[site][m] = 'DB共有の1行目に「' + site + '」がありません'; return; }
      const row = table.slice(1).filter(function (r) { return hwaMonthKey_(r[0], dbTz) === m; })[0];
      const url = row ? String(row[col] == null ? '' : row[col]).trim() : '';
      const id = (url.match(/\/d\/([a-zA-Z0-9_-]+)/) || [])[1];
      if (!id) { problems[site][m] = 'DB共有に ' + m.replace('-', '/') + ' の URL がありません'; return; }
      const got = hwaReadMonth_(id, m);
      if (got.error) { problems[site][m] = got.error; return; }
      Object.keys(got.days).forEach(function (k) { daily[site][k] = got.days[k]; });
    });
  });
  return { daily: daily, problems: problems };
}

/** URL 一覧の A列（日付か「2026/11」の文字）を 'yyyy-MM' にする */
function hwaMonthKey_(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM');
  const m = String(v == null ? '' : v).trim().match(/^(\d{4})[\/\-.年](\d{1,2})/);
  return m ? m[1] + '-' + ('0' + m[2]).slice(-2) : '';
}

/**
 * 1か月分のファイルの「総計」から日別総収量を読む。
 * 戻り値：{ days: {'yyyy-MM-dd': kg} } か { error }。その月に無い日（11月の31日など）は読まない
 */
function hwaReadMonth_(id, month) {
  let src;
  try {
    src = SpreadsheetApp.openById(id);
  } catch (e) {
    return { error: month.replace('-', '/') + ' の収穫管理表を開けません' };
  }
  const sh = src.getSheetByName(HWA_SOURCE_SHEET_NAME);
  if (!sh) return { error: month.replace('-', '/') + ' の収穫管理表に「' + HWA_SOURCE_SHEET_NAME + '」シートがありません' };
  const tz = src.getSpreadsheetTimeZone();
  const values = sh.getDataRange().getValues();

  let headRow = -1;
  let dateCol = -1;
  let totalCol = -1;
  for (let r = 0; r < Math.min(HWA_HEAD_SEARCH_ROWS, values.length); r++) {
    const h = values[r].map(function (v) { return String(v == null ? '' : v).trim(); });
    if (h.indexOf(HWA_HEAD_DATE) >= 0 && h.indexOf(HWA_HEAD_TOTAL) >= 0) {
      headRow = r; dateCol = h.indexOf(HWA_HEAD_DATE); totalCol = h.indexOf(HWA_HEAD_TOTAL);
      break;
    }
  }
  if (headRow < 0) return { error: month.replace('-', '/') + ' の「' + HWA_SOURCE_SHEET_NAME + '」に「' + HWA_HEAD_TOTAL + '」の見出しがありません' };

  const p = month.split('-');
  const monthDays = new Date(Date.UTC(+p[0], +p[1], 0)).getUTCDate();
  const days = {};
  for (let r = headRow + 1; r < values.length; r++) {
    const a = values[r][dateCol];
    let day = 0;
    if (a instanceof Date) day = +Utilities.formatDate(a, tz, 'd'); // 日付の「日」だけ使う（年・月は古いままのことがある）
    else if (typeof a === 'number') day = a;
    else if (/^\d{1,2}$/.test(String(a).trim())) day = +String(a).trim();
    if (!day) break; // 日の並びが終わった（空の行・合計の行）
    if (day < 1 || day > monthDays) continue;
    const v = values[r][totalCol];
    const key = month + '-' + ('0' + day).slice(-2);
    if (v === '' || v == null) { days[key] = 0; continue; }
    if (typeof v !== 'number') return { error: month.replace('-', '/') + ' の「' + HWA_SOURCE_SHEET_NAME + '」' + day + '日の日別総収量が数字ではありません（' + v + '）' };
    days[key] = v;
  }
  return { days: days };
}

// ════════════════════════════════════════════════════════════
// 読む元：担当号機収穫管理の「_取込_明細」「_取込_台帳」（実績（15日まで））
// ════════════════════════════════════════════════════════════

/**
 * 入れ直す週の「15日まで」を拠点ごとに出す。
 * 戻り値：{ early: {拠点: {週の月曜 'yyyy-MM-dd': kg}} } か { error }（シートが見つからないときは止める）
 */
function hwaReadEarly_(weeks, today) {
  const db = SpreadsheetApp.openById(HWA_DB_SHARE_ID);
  const urlSheet = hwaFindSheet_(db, HWA_UNIT_URL_SHEET_NAMES);
  if (!urlSheet) {
    return { error: 'DB共有に「' + HWA_UNIT_URL_SHEET_NAMES[0] + '」シートが見つかりません。\n' +
      'シートの名前が変わっていないか確かめてください（「実績（15日まで）」を出すのに使います）。何も書き込んでいません' };
  }
  const table = urlSheet.getDataRange().getValues();
  const head = table[0].map(function (v) { return String(v == null ? '' : v).trim(); });

  // 読む日（週の最初の日から今日まで）の年
  const years = [];
  for (let d = weeks[0].start; d <= today; d = hwaAddDays_(d, 1)) {
    const y = +d.slice(0, 4);
    if (years.indexOf(y) < 0) years.push(y);
  }

  const early = {};
  for (let i = 0; i < HWA_SITES.length; i++) {
    const site = HWA_SITES[i];
    const col = head.indexOf(site);
    if (col < 0) return { error: 'DB共有の「' + urlSheet.getName() + '」1行目に「' + site + '」がありません。何も書き込んでいません' };
    const idOf = function (y) {
      const row = table.slice(1).filter(function (r) { return String(r[0] == null ? '' : r[0]).trim() === String(y); })[0];
      const url = row ? String(row[col] == null ? '' : row[col]).trim() : '';
      return (url.match(/\/d\/([a-zA-Z0-9_-]+)/) || [])[1] || '';
    };
    // 年ごとに読むファイル（その年の URL が空なら前の年のファイル）
    const files = {};
    for (let j = 0; j < years.length; j++) {
      const y = years[j];
      const id = idOf(y) || idOf(y - 1);
      if (!id) return { error: 'DB共有の「' + urlSheet.getName() + '」に、' + site + 'の ' + y + ' 年（または前の年）の URL がありません。何も書き込んでいません' };
      files[y] = id;
    }
    const cache = {};
    early[site] = {};
    for (let k = 0; k < weeks.length; k++) {
      const w = weeks[k];
      let sum = 0;
      for (let d = w.start; d <= w.last; d = hwaAddDays_(d, 1)) {
        const id = files[+d.slice(0, 4)];
        if (!cache[id]) {
          cache[id] = hwaReadUnitFile_(id, site);
          if (cache[id].error) return { error: cache[id].error };
        }
        sum += cache[id].early[d] || 0;
      }
      early[site][w.start] = Math.round(sum * 100) / 100;
    }
  }
  return { early: early };
}

/** names の順にシートを探す（先の名前が無ければ後ろの古い名前） */
function hwaFindSheet_(ss, names) {
  for (let i = 0; i < names.length; i++) {
    const sh = ss.getSheetByName(names[i]);
    if (sh) return sh;
  }
  return null;
}

/** 1行目の見出しから列（0始まり）を探す。heads は {キー: 見出し}。無ければ missing に見出しを入れる */
function hwaHeadCols_(row, heads) {
  const h = row.map(function (v) { return String(v == null ? '' : v).trim(); });
  const out = { missing: [] };
  Object.keys(heads).forEach(function (k) {
    out[k] = h.indexOf(heads[k]);
    if (out[k] < 0) out.missing.push(heads[k]);
  });
  return out;
}

/** 日付のセル（日付・「2026-11-20」「2026/11/20」の文字）を 'yyyy-MM-dd' にする。読めなければ '' */
function hwaDateKey_(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  const m = String(v == null ? '' : v).trim().match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
  return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : '';
}

/**
 * 担当号機収穫管理のファイル1つから、日ごとの「15日まで」の合計を出す。
 * 戻り値：{ early: {'yyyy-MM-dd': kg} } か { error }
 */
function hwaReadUnitFile_(id, site) {
  let src;
  try {
    src = SpreadsheetApp.openById(id);
  } catch (e) {
    return { error: site + 'の担当号機収穫管理のファイルを開けません。DB共有の URL を確かめてください。何も書き込んでいません' };
  }
  const where = site + 'の担当号機収穫管理';
  const detail = hwaFindSheet_(src, HWA_DETAIL_SHEET_NAMES);
  if (!detail) return { error: where + 'に「' + HWA_DETAIL_SHEET_NAMES[0] + '」シートが見つかりません。シートの名前が変わっていないか確かめてください。何も書き込んでいません' };
  const ledger = hwaFindSheet_(src, HWA_LEDGER_SHEET_NAMES);
  if (!ledger) return { error: where + 'に「' + HWA_LEDGER_SHEET_NAMES[0] + '」シートが見つかりません。シートの名前が変わっていないか確かめてください。何も書き込んでいません' };
  const tz = src.getSpreadsheetTimeZone();

  // 台帳：号機ごとの菌床投入日（古い順）
  const lv = ledger.getDataRange().getValues();
  const lc = hwaHeadCols_(lv[0] || [], HWA_LEDGER_HEADS);
  if (lc.missing.length) return { error: where + 'の「' + ledger.getName() + '」1行目に「' + lc.missing.join('」「') + '」の見出しがありません。何も書き込んでいません' };
  const starts = {};
  for (let r = 1; r < lv.length; r++) {
    const unit = String(lv[r][lc.unit] == null ? '' : lv[r][lc.unit]).trim();
    const start = hwaDateKey_(lv[r][lc.start], tz);
    if (!unit || !start) continue;
    (starts[unit] = starts[unit] || []).push(start);
  }
  Object.keys(starts).forEach(function (u) { starts[u].sort(); });

  // 明細：日ごとに「15日まで」を足す
  const dv = detail.getDataRange().getValues();
  const dc = hwaHeadCols_(dv[0] || [], HWA_DETAIL_HEADS);
  if (dc.missing.length) return { error: where + 'の「' + detail.getName() + '」1行目に「' + dc.missing.join('」「') + '」の見出しがありません。何も書き込んでいません' };
  const early = {};
  for (let r = 1; r < dv.length; r++) {
    const day = hwaDateKey_(dv[r][dc.date], tz);
    if (!day) continue;
    const kg = typeof dv[r][dc.total] === 'number' ? dv[r][dc.total] : parseFloat(String(dv[r][dc.total]).replace(/,/g, ''));
    if (!kg) continue;
    const list = starts[String(dv[r][dc.unit] == null ? '' : dv[r][dc.unit]).trim()] || [];
    let start = '';
    for (let i = list.length - 1; i >= 0; i--) if (list[i] <= day) { start = list[i]; break; }
    if (!start) continue; // 台帳に無い号機：15日までに入れない
    const nth = Math.round((hwaUtc_(day) - hwaUtc_(start)) / 86400000) + 1; // 投入日が1日目
    if (nth <= HWA_EARLY_DAYS) early[day] = (early[day] || 0) + kg;
  }
  return { early: early };
}

// ════════════════════════════════════════════════════════════
// 書く内容を決める・確認画面
// ════════════════════════════════════════════════════════════

/**
 * 戻り値：{ items: [{site, block, week, col, before, value, early, earlyBefore, note, done}], skips: [{site, week, reason}] }
 * col が 0 のものは、OK のあとで列を足す。early は「実績（15日まで）」に入れる値
 */
function hwaMakePlan_(blocks, source, weeks, today, early) {
  const items = [];
  const skips = [];
  const todayMd = hwaMd_(today);
  HWA_SITES.forEach(function (site) {
    const block = blocks[site];
    const isLast = function (w) { return w === weeks[weeks.length - 1]; };
    weeks.forEach(function (w) {
      let col = block.cols[w.start] || 0;
      if (!col && !isLast(w)) { skips.push({ site: site, week: w.start, reason: '表に週の列がありません' }); return; }
      if (!col && w.start <= hwaColDate_(block)) { skips.push({ site: site, week: w.start, reason: '表に週の列がありません' }); return; }
      let sum = 0;
      const missing = [];
      for (let d = w.start; d <= w.last; d = hwaAddDays_(d, 1)) {
        const m = d.slice(0, 7);
        if (source.problems[site][m]) { if (missing.indexOf(source.problems[site][m]) < 0) missing.push(source.problems[site][m]); continue; }
        const v = source.daily[site][d];
        if (v == null) { missing.push(hwaMd_(d) + ' の行がありません'); continue; }
        sum += v;
      }
      if (missing.length) { skips.push({ site: site, week: w.start, reason: missing.join('／') }); return; }
      const before = col ? block.actuals[col - 1] : '';
      items.push({
        site: site, block: block, week: w.start, col: col,
        before: before, value: Math.round(sum * 100) / 100, done: w.done,
        early: early.early[site][w.start], earlyBefore: col ? block.earlies[col - 1] : '',
        note: w.done ? '確定（' + todayMd + ' 取込）' : '〜' + hwaMd_(w.last) + ' までの合計（途中）',
      });
    });
  });
  return { items: items, skips: skips };
}

/** 表のいちばん右の週の日付 */
function hwaColDate_(block) {
  let best = '';
  Object.keys(block.cols).forEach(function (k) { if (block.cols[k] === block.lastDateCol) best = k; });
  return best;
}

function hwaNum_(v) {
  if (v === '' || v == null) return '（空）';
  if (typeof v !== 'number') return String(v);
  const s = v.toFixed(2).split('.');
  return s[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + s[1];
}

function hwaPlanText_(plan, today) {
  const lines = ['今日 ' + hwaMd_(today) + ' までの収穫を、実績・' + HWA_LABEL_EARLY + 'の行に入れます。OK で書き込みます。',
    '（' + HWA_LABEL_EARLY + '：菌床投入日を1日目として ' + HWA_EARLY_DAYS + ' 日目までの号機の分。16日以降＝実績−15日まで）', ''];
  HWA_SITES.forEach(function (site) {
    const its = plan.items.filter(function (x) { return x.site === site; });
    const sks = plan.skips.filter(function (x) { return x.site === site; });
    lines.push('【' + site + '】');
    its.forEach(function (x) {
      const same = typeof x.before === 'number' && Math.round(x.before * 100) === Math.round(x.value * 100);
      lines.push('　' + hwaMd_(x.week) + '週：' + (x.col ? hwaNum_(x.before) : '（列を足します）') + ' → ' + hwaNum_(x.value) +
        (same ? '（変わらず）' : '') + (x.done ? '' : '　※途中') +
        '　［15日まで ' + (x.col ? hwaNum_(x.earlyBefore) : '（空）') + ' → ' + hwaNum_(x.early) + '］');
    });
    sks.forEach(function (x) { lines.push('　' + hwaMd_(x.week) + '週：入れません（' + x.reason + '）'); });
  });
  return lines.join('\n');
}

// ════════════════════════════════════════════════════════════
// ログ
// ════════════════════════════════════════════════════════════

/** 「実績取込ログ」シートに1件ずつ残す */
function hwaWriteLog_(ss, done, failed) {
  let log = ss.getSheetByName(HWA_LOG_SHEET_NAME);
  if (!log) {
    log = ss.insertSheet(HWA_LOG_SHEET_NAME);
    log.appendRow(['日時', '押した人', '拠点', '週', '値', '今までの値', 'メモ', HWA_LABEL_EARLY]);
    log.setFrozenRows(1);
  }
  if (!log.getRange(1, 8).getValue()) log.getRange(1, 8).setValue(HWA_LABEL_EARLY); // 前からあるログに見出しを足す
  const now = hwaNow_();
  const user = Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || '(不明)';
  const out = done.map(function (x) { return [now, user, x.site, x.week.replace(/-/g, '/'), x.value, x.before, x.note, x.early]; })
    .concat(failed.map(function (x) { return [now, user, x.site, x.week.replace(/-/g, '/'), '', x.before, '書き込めなかった（今週の列を足せない）', '']; }));
  if (!out.length) return;
  log.getRange(log.getLastRow() + 1, 1, out.length, 8).setValues(out);
}
