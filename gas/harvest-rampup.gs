/**
 * 菌床発注量決定プロセス：号機別の収穫の立ち上がり（栽培日数ごとの累計 g/菌床）を目標と比べる
 * （メニュー「🔴収穫予実」＞「最盛期の更新」）
 *
 * 置き場所：スプレッドシート「菌床発注量決定プロセス」に付ける GAS（コンテナバインド）。
 * gas/harvest-weekly-actual.gs と同じ Apps Script のプロジェクトに、別のファイルとして貼る。
 * リポジトリの gas/ に置いても本番には反映されない。Apps Script エディタに貼って保存すること。
 * 時刻で自動に動く仕掛け（トリガー）は作らない。押したときだけ動く。
 * harvest-weekly-actual.gs の関数・設定（hwaNow_・hwaFindSheet_・hwaHeadCols_・hwaDateKey_・hwaUtc_・HWA_…）を使う
 * （同じプロジェクトなので読める。ファイルの読み込み順で困らないよう、使うのは関数の中だけ）。
 *
 * ── 読む元（読むだけ。書き込まない）────────────────────────────
 * 目標：スプレッドシート（ID 1dpQb5…）「シート1」。上から5行の中の見出し「標準工程(800g/菌床)」の列。
 *   A列が 1〜60（栽培日数）、その列が累計 g/菌床。収穫状況ダッシュボード（dashboard/harvest-v2.html の fetchTargetLine）と同じ表。
 *   開けない・見出しが無い・読める日が10日より少ないときは、予備の値（harvest-v2.html の HARDCODED_TARGET と同じ）を使う。
 *   一部の日だけ読めないときは、その日だけ予備の値を使う
 * 実績：DB共有「号機別_収穫実績集計」（無ければ古い名前「URL_号機別_収穫実績集計」）で、拠点・今日の年の URL
 *   （空なら前の年）から各拠点の「担当号機収穫管理」を開き、「経過日×号機」タブを読む。
 *   今日から59日前が前の年に入るとき（1月〜2月の終わりごろ）は、前の年のファイルも読んで足す。
 *   同じ号機・同じ投入日が両方にあれば今日の年のファイルの分を使う。前の年のファイルが読めなくても止めず、
 *   今日の年の分だけで作って、終わりの案内に「前の年のファイルを読めませんでした」と出す。
 *   上から10行の中で「号機」「菌床投入日」「菌床数」がある行を見出しとする（2026-12-24 に読み取った形では4行目）。
 *   日ごとの kg：見出し「日別kg(内部)」から右の60列（1日目〜60日目。上の「表示→」の切り替えで変わらない）。
 *     この見出しが無いときは「1日目」〜「60日目」の列を読む。ただしそのときは「表示→」の右が「1日の収穫量(kg)」のときだけ
 *     （ほかの表示では累計や g/菌床 になっているため止める）
 *   「実効終了日」（無ければ「廃棄日」）：今日より前なら終了した号機。線と比べる日は、その日（何日目か）で止める
 *   担当者などの列は読まない・出さない
 *
 * ── 書く先：このファイルの「収穫予実_進捗_最盛期」タブ（毎回作り直す）──────────
 *   無ければ作る（「収穫予実_進捗」のすぐ左。作るときだけ。人が並びを変えたあとは動かさない）
 *   1行目：最終更新 M/D H:mm　2行目：見方の説明
 *   4行目から：グラフ3つ（いなべ・群馬・南丹）を横に並べる。前のグラフは消して置き換える
 *   25行目から：拠点ごとの比較表（15日まで・16日以降の実績・目標・達成率）
 *   その下：拠点ごとのグラフの元の表（行＝栽培日数 0〜60、列＝目標・15日目の区切り・号機ごとの累計 g/菌床）
 *   ほかのシートには触らない（「実績取込ログ」に1行足すのを除く）
 * ────────────────────────────────────────────────────────
 */

// ── 設定 ────────────────────────────────────────────────
const HWR_SHEET_NAME = '収穫予実_進捗_最盛期';
const HWR_TARGET_ID = '1dpQb5V29H5LUcuMr1gDscLSKRic8k8zMbP97d-xMCFI'; // 標準工程（目標）
const HWR_TARGET_TAB = 'シート1';
const HWR_TARGET_HEAD = '標準工程(800g/菌床)';
const HWR_SOURCE_TAB = '経過日×号機';
const HWR_HEAD = { unit: '号機', start: '菌床投入日', beds: '菌床数' };
const HWR_HEAD_DAILY = '日別kg(内部)';
const HWR_HEAD_DAY1 = '1日目';
const HWR_HEAD_END = ['実効終了日', '廃棄日']; // 先の見出しから探す
const HWR_VIEW_LABEL = '表示→';
const HWR_VIEW_DAILY = '1日の収穫量(kg)';
const HWR_SOURCE_MAX_UNITS = 45;     // 「経過日×号機」に出る号機の数の上限（タブの式：ARRAY_CONSTRAIN(…,45,7)）
const HWR_DAYS = 60;
const HWR_EARLY_DAYS = 15;           // 菌床投入日を1日目として、この日目までを「15日まで」にする
const HWR_AXIS_MAX = 800;            // 縦軸の上（g/菌床）。15日目の区切りの高さにも使う
const HWR_CHART_ROW = 4;
const HWR_CHART_WIDTH = 560;
const HWR_CHART_HEIGHT = 380;
const HWR_CHART_GAP = 16;
const HWR_TABLE_ROW = 25;            // グラフの下の表の始まり
const HWR_DASH = '－';
// 予備の目標（g/菌床の累計）。添え字＝栽培日数（0〜60。0日目は0）。harvest-v2.html の HARDCODED_TARGET と同じ値
const HWR_FALLBACK_TARGET = [
  0,
  0, 0, 0, 0, 0, 0,
  15.9, 75.4, 134.9, 194.4, 254.0, 313.5, 373.0,
  393.0, 400.0, 400.0, 420.0, 440.0, 460.0, 480.0,
  500.0, 520.0, 540.0, 570.0, 600.0, 630.0, 645.0, 650.0, 655.0, 660.0,
  660.0, 660.0, 660.0, 660.0, 660.0, 660.0, 660.0, 660.0, 660.0, 660.0,
  660.0, 660.0, 660.0, 660.0, 660.0, 660.0,
  665, 675, 685, 695, 710, 725, 740, 765, 775, 780, 785, 790, 795, 800,
];

// ════════════════════════════════════════════════════════════
// 最盛期の更新
// ════════════════════════════════════════════════════════════

/** メニュー「最盛期の更新」：3拠点の号機の立ち上がりを読み、「収穫予実_進捗_最盛期」を作り直す */
function hwrUpdate() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(10000)) {
    ui.alert('ほかの人が更新中です。少し待ってからもう一度押してください');
    return;
  }
  try {
    const tz = ss.getSpreadsheetTimeZone();
    const now = hwaNow_();
    const today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');

    // 先に全部読む（読めないものがあれば、何も書かずに止める）
    const target = hwrReadTarget_();
    const sites = hwrReadSites_(today, target.values);
    if (sites.error) { ui.alert(sites.error); return; }

    const sheet = hwrGetSheet_(ss);
    hwrWriteSheet_(sheet, sites.sites, target, Utilities.formatDate(now, tz, 'M/d H:mm'));
    SpreadsheetApp.flush();

    const counts = HWA_SITES.map(function (s) { return s + ' ' + sites.sites[s].units.length + '台'; }).join('・');
    const notes = [];
    HWA_SITES.forEach(function (s) {
      const x = sites.sites[s];
      if (x.noBeds.length) notes.push(s + '：菌床数が無いので出していない号機 ' + x.noBeds.join('・'));
      if (x.full) notes.push(s + '：「' + HWR_SOURCE_TAB + '」が上限の' + HWR_SOURCE_MAX_UNITS + '台まで入っています。古い号機が抜けているかもしれません');
      (x.notes || []).forEach(function (n) { notes.push(n); });
    });
    hwrWriteLog_(ss, '最盛期の更新：' + counts + '（目標：' + target.from + '）' + (notes.length ? '／' + notes.join('／') : ''));
    ui.alert('最盛期を更新しました（「' + HWR_SHEET_NAME + '」）\n' + counts + '\n目標：' + target.from +
      (notes.length ? '\n\n' + notes.join('\n') : ''));
  } finally {
    lock.releaseLock();
  }
}

// ════════════════════════════════════════════════════════════
// 読む
// ════════════════════════════════════════════════════════════

/** 数字のセル（数字・「2,520」のような文字）を数にする。読めなければ NaN */
function hwrNum_(v) {
  if (typeof v === 'number') return v;
  const s = String(v == null ? '' : v).replace(/,/g, '').trim();
  return s === '' ? NaN : Number(s);
}

/**
 * 目標（g/菌床の累計）を読む。
 * 戻り値：{ values: [0日目〜60日目], from: '標準工程のシート' など }
 */
function hwrReadTarget_() {
  const fallback = { values: HWR_FALLBACK_TARGET.slice(), from: '予備の値（標準工程のシートが読めないため）' };
  let values;
  try {
    const sh = SpreadsheetApp.openById(HWR_TARGET_ID).getSheetByName(HWR_TARGET_TAB);
    if (!sh) return fallback;
    values = sh.getDataRange().getValues();
  } catch (e) {
    return fallback;
  }
  let hr = -1;
  let hc = -1;
  for (let r = 0; r < Math.min(5, values.length) && hc < 0; r++) {
    const h = values[r].map(function (v) { return String(v == null ? '' : v).trim(); });
    hc = h.indexOf(HWR_TARGET_HEAD);
    hr = r;
  }
  if (hc < 0) return fallback;
  const out = HWR_FALLBACK_TARGET.slice();
  let got = 0;
  for (let r = hr + 1; r < values.length; r++) {
    const day = hwrNum_(values[r][0]);
    if (!(day >= 1 && day <= HWR_DAYS && Math.floor(day) === day)) continue;
    const x = hwrNum_(values[r][hc]);
    if (!(x >= 0 && x <= 2000)) continue;
    out[day] = x;
    got++;
  }
  if (got < 10) return fallback;
  return { values: out, from: got === HWR_DAYS ? '標準工程のシート' : '標準工程のシート（読めない日は予備の値）' };
}

/**
 * 3拠点の「経過日×号機」を読む。
 * 戻り値：{ sites: {拠点: { units: [...], noBeds: [号機], full: bool }} } か { error }
 */
function hwrReadSites_(today, target) {
  const db = SpreadsheetApp.openById(HWA_DB_SHARE_ID);
  const urlSheet = hwaFindSheet_(db, HWA_UNIT_URL_SHEET_NAMES);
  if (!urlSheet) {
    return { error: 'DB共有に「' + HWA_UNIT_URL_SHEET_NAMES[0] + '」シートが見つかりません。\n' +
      'シートの名前が変わっていないか確かめてください。何も変えていません' };
  }
  const table = urlSheet.getDataRange().getValues();
  const head = table[0].map(function (v) { return String(v == null ? '' : v).trim(); });
  const year = +today.slice(0, 4);
  const out = {};
  for (let i = 0; i < HWA_SITES.length; i++) {
    const site = HWA_SITES[i];
    const col = head.indexOf(site);
    if (col < 0) return { error: 'DB共有の「' + urlSheet.getName() + '」1行目に「' + site + '」がありません。何も変えていません' };
    const idOf = function (y) {
      const row = table.slice(1).filter(function (r) { return String(r[0] == null ? '' : r[0]).trim() === String(y); })[0];
      const url = row ? String(row[col] == null ? '' : row[col]).trim() : '';
      return (url.match(/\/d\/([a-zA-Z0-9_-]+)/) || [])[1] || '';
    };
    const curId = idOf(year);
    const prevId = idOf(year - 1);
    const id = curId || prevId; // 今日の年の URL が空なら前の年のファイル
    if (!id) return { error: 'DB共有の「' + urlSheet.getName() + '」に、' + site + 'の ' + year + ' 年（または前の年）の URL がありません。何も変えていません' };
    const got = hwrReadSiteFile_(id, site, today, target);
    if (got.error) return { error: got.error };
    got.notes = [];
    // 60日前が前の年に入るとき（1月〜2月の終わりごろ）は、前の年のファイルも読む。
    // 読めなくても止めず、今日の年の分だけで作る（案内に出す）
    if (curId && prevId !== curId && hwrNeedPrevYear_(today)) {
      const prev = prevId ? hwrReadSiteFile_(prevId, site, today, target) : { error: 'DB共有の「' + urlSheet.getName() + '」に ' + (year - 1) + ' 年の URL がありません' };
      if (prev.error) {
        got.notes.push(site + '：前の年（' + (year - 1) + '）のファイルを読めませんでした（' + prev.error.replace(/。?何も変えていません$/, '') + '）。今日の年のファイルの分だけで作りました');
      } else {
        hwrMergePrev_(got, prev);
      }
    }
    out[site] = got;
  }
  return { sites: out };
}

/** 今日から59日前（60日以内の号機の最初の投入日）が、前の年に入るか */
function hwrNeedPrevYear_(today) {
  return hwaAddDays_(today, -(HWR_DAYS - 1)).slice(0, 4) < today.slice(0, 4);
}

/**
 * 前の年のファイルの号機を足す。同じ号機・同じ投入日が両方にあれば、今日の年のファイルの分を使う。
 * 足したときは投入日の新しい順に並べ直す（同じ投入日は今日の年のファイル → 前の年のファイルの順）
 */
function hwrMergePrev_(got, prev) {
  const key = function (u) { return u.unit + '|' + u.start; };
  const have = {};
  got.units.forEach(function (u) { have[key(u)] = true; });
  const add = prev.units.filter(function (u) { return !have[key(u)]; });
  prev.noBeds.forEach(function (n) { if (got.noBeds.indexOf(n) < 0) got.noBeds.push(n); });
  got.full = got.full || prev.full;
  if (!add.length) return;
  const all = got.units.concat(add);
  const order = all.map(function (u, i) { return { u: u, i: i }; });
  order.sort(function (a, b) { return a.u.start === b.u.start ? a.i - b.i : (a.u.start < b.u.start ? 1 : -1); });
  got.units = order.map(function (x) { return x.u; });
}

/** 担当号機収穫管理のファイル1つの「経過日×号機」から、60日以内の号機を読む */
function hwrReadSiteFile_(id, site, today, target) {
  const where = site + 'の担当号機収穫管理';
  let src;
  try {
    src = SpreadsheetApp.openById(id);
  } catch (e) {
    return { error: where + 'のファイルを開けません。DB共有の URL を確かめてください。何も変えていません' };
  }
  const tab = src.getSheetByName(HWR_SOURCE_TAB);
  if (!tab) return { error: where + 'に「' + HWR_SOURCE_TAB + '」シートが見つかりません。シートの名前が変わっていないか確かめてください。何も変えていません' };
  const tz = src.getSpreadsheetTimeZone();
  const values = tab.getDataRange().getValues();
  const text = function (v) { return String(v == null ? '' : v).trim(); };

  // 見出しの行（上から10行）
  let hr = -1;
  let hc = null;
  for (let r = 0; r < Math.min(10, values.length); r++) {
    const c = hwaHeadCols_(values[r], HWR_HEAD);
    if (!c.missing.length) { hr = r; hc = c; break; }
  }
  if (hr < 0) {
    return { error: where + 'の「' + HWR_SOURCE_TAB + '」の上から10行に「' + HWR_HEAD.unit + '」「' + HWR_HEAD.start + '」「' +
      HWR_HEAD.beds + '」の見出しがありません。何も変えていません' };
  }
  const h = values[hr].map(text);

  // 日ごとの kg の列（1日目の列）
  let day1 = h.indexOf(HWR_HEAD_DAILY);
  if (day1 < 0) {
    day1 = h.indexOf(HWR_HEAD_DAY1);
    for (let k = 0; day1 >= 0 && k < HWR_DAYS; k++) if (h[day1 + k] !== (k + 1) + '日目') day1 = -1;
    if (day1 < 0) {
      return { error: where + 'の「' + HWR_SOURCE_TAB + '」に「' + HWR_HEAD_DAILY + '」も「1日目」〜「60日目」の見出しもありません。何も変えていません' };
    }
    let view = '';
    for (let r = 0; r < hr; r++) {
      const at = values[r].map(text).indexOf(HWR_VIEW_LABEL);
      if (at >= 0) { view = text(values[r][at + 1]); break; }
    }
    if (view !== HWR_VIEW_DAILY) {
      return { error: where + 'の「' + HWR_SOURCE_TAB + '」の表示が「' + (view || '（空）') + '」です。「' + HWR_HEAD_DAILY +
        '」の列が無いので、表示を「' + HWR_VIEW_DAILY + '」にしてからもう一度押してください。何も変えていません' };
    }
  }
  let endCol = -1;
  for (let k = 0; k < HWR_HEAD_END.length && endCol < 0; k++) endCol = h.indexOf(HWR_HEAD_END[k]);

  const units = [];
  const noBeds = [];
  let listed = 0;
  for (let r = hr + 1; r < values.length; r++) {
    const row = values[r];
    const unit = text(row[hc.unit]);
    if (!unit) continue;
    const start = hwaDateKey_(row[hc.start], tz);
    if (!start) continue;
    listed++;
    const nth = Math.round((hwaUtc_(today) - hwaUtc_(start)) / 86400000) + 1; // 投入日が1日目
    if (nth < 1 || nth > HWR_DAYS) continue; // 60日以内（今日が投入日から60日目まで）の号機だけ
    const beds = hwrNum_(row[hc.beds]);
    if (!(beds > 0)) { noBeds.push(unit); continue; }
    // 終了した号機は、実効終了日（何日目か）で止める
    const end = endCol >= 0 ? hwaDateKey_(row[endCol], tz) : '';
    const ended = !!end && end < today && end >= start;
    const days = ended ? Math.round((hwaUtc_(end) - hwaUtc_(start)) / 86400000) + 1 : nth;
    const cum = [0]; // 0日目〜。days より後は null（空欄）
    let kg = 0;
    for (let k = 1; k <= HWR_DAYS; k++) {
      if (k > days) { cum.push(null); continue; }
      const v = hwrNum_(row[day1 + k - 1]);
      kg += v > 0 ? v : 0;
      cum.push(kg * 1000 / beds);
    }
    units.push(hwrCompare_({ unit: unit, start: start, beds: beds, days: days, ended: ended, cum: cum }, target));
  }
  return { units: units, noBeds: noBeds, full: listed >= HWR_SOURCE_MAX_UNITS };
}

/** 15日まで・16日以降の実績・目標・達成率を足す（値は丸めない。null は「－」） */
function hwrCompare_(u, target) {
  const e = HWR_EARLY_DAYS;
  const n = u.days;
  const upTo = Math.min(n, e);
  u.earlyActual = u.cum[upTo];
  u.earlyTarget = target[upTo];
  u.lateActual = n > e ? u.cum[n] - u.cum[e] : null;
  u.lateTarget = n > e ? target[n] - target[e] : null;
  u.earlyRate = u.earlyTarget > 0 ? u.earlyActual / u.earlyTarget : null;
  u.lateRate = u.lateTarget > 0 ? u.lateActual / u.lateTarget : null;
  return u;
}

// ════════════════════════════════════════════════════════════
// 書く
// ════════════════════════════════════════════════════════════

/** 「収穫予実_進捗_最盛期」を返す。無ければ「収穫予実_進捗」のすぐ左に作る（作るときだけ位置を決める） */
function hwrGetSheet_(ss) {
  const sheet = ss.getSheetByName(HWR_SHEET_NAME);
  if (sheet) return sheet;
  const next = ss.getSheetByName(HWA_TARGET_SHEET_NAME);
  return next ? ss.insertSheet(HWR_SHEET_NAME, next.getIndex() - 1) : ss.insertSheet(HWR_SHEET_NAME);
}

function hwrRound1_(x) { return x == null ? HWR_DASH : Math.round(x * 10) / 10; }
function hwrRate_(x) { return x == null ? HWR_DASH : Math.round(x * 1000) / 1000; }
function hwrMd_(s) { return (+s.slice(5, 7)) + '/' + (+s.slice(8, 10)); }

/** シートの中身を作り直す */
function hwrWriteSheet_(sheet, sites, target, nowText) {
  // 前の中身・結合・グラフを消す
  sheet.getCharts().forEach(function (c) { sheet.removeChart(c); });
  sheet.getRange(1, 1, sheet.getMaxRows(), sheet.getMaxColumns()).breakApart();
  sheet.clear();

  // 要る行・列の数を確かめる
  let rowsNeed = HWR_TABLE_ROW + 1;
  let colsNeed = 10;
  HWA_SITES.forEach(function (s) {
    const n = sites[s].units.length;
    rowsNeed += 3 + Math.max(1, n) + 1 + 2 + (HWR_DAYS + 1) + 1;
    colsNeed = Math.max(colsNeed, 3 + n);
  });
  rowsNeed += 2;
  if (sheet.getMaxRows() < rowsNeed) sheet.insertRowsAfter(sheet.getMaxRows(), rowsNeed - sheet.getMaxRows());
  if (sheet.getMaxColumns() < colsNeed) sheet.insertColumnsAfter(sheet.getMaxColumns(), colsNeed - sheet.getMaxColumns());

  // 上：最終更新と見方
  sheet.getRange(1, 1).setValue('最終更新 ' + nowText).setFontWeight('bold');
  sheet.getRange(2, 1).setValue('見方：目標（灰色の点線）＝標準工程（800g/菌床）の累計。実線＝号機ごとの累計 g/菌床（累計kg×1000÷菌床数）。' +
    '菌床投入日を1日目として数え、縦の棒が15日目の区切り（15日まで・16日以降）。終了した号機は終了した日で止める');

  // グラフの下：比較表
  let row = HWR_TABLE_ROW;
  sheet.getRange(row, 1).setValue('15日まで・16日以降の比較（g/菌床）').setFontWeight('bold');
  row += 1;
  HWA_SITES.forEach(function (s) {
    row = hwrWriteCompare_(sheet, row, s, sites[s].units) + 1;
  });

  // その下：グラフの元の表
  sheet.getRange(row, 1).setValue('グラフの元の表（栽培日数ごとの累計 g/菌床）').setFontWeight('bold');
  row += 1;
  const chartRanges = {};
  HWA_SITES.forEach(function (s) {
    const res = hwrWriteSource_(sheet, row, s, sites[s].units, target.values);
    chartRanges[s] = res.range;
    row = res.next + 1;
  });

  // グラフ（横に3つ）
  HWA_SITES.forEach(function (s, i) {
    hwrInsertChart_(sheet, s, chartRanges[s], i);
  });
}

/** 比較表を1拠点分書く。戻り値：次に書ける行 */
function hwrWriteCompare_(sheet, row, site, units) {
  const W = 10;
  sheet.getRange(row, 1).setValue(site).setFontWeight('bold');
  const g1 = ['', '', '', '', '15日まで', '', '', '16日以降', '', ''];
  const g2 = ['号機', '投入日', '菌床数', '栽培日数', '実績', '目標', '達成率', '実績', '目標', '達成率'];
  const hdr = sheet.getRange(row + 1, 1, 2, W);
  hdr.setNumberFormat('@').setValues([g1, g2]).setFontWeight('bold').setBackground('#EFEFEF').setHorizontalAlignment('center');
  sheet.getRange(row + 1, 5, 1, 3).merge();
  sheet.getRange(row + 1, 8, 1, 3).merge();
  const top = row + 3;
  if (!units.length) {
    sheet.getRange(top, 1).setValue('（60日以内の号機はありません）');
    return top + 1;
  }
  const body = units.map(function (u) {
    return [u.unit, u.start.replace(/-/g, '/'), u.beds, u.days + (u.ended ? '（終了）' : ''),
      hwrRound1_(u.earlyActual), hwrRound1_(u.earlyTarget), hwrRate_(u.earlyRate),
      hwrRound1_(u.lateActual), hwrRound1_(u.lateTarget), hwrRate_(u.lateRate)];
  });
  sheet.getRange(top, 1, body.length, 2).setNumberFormat('@');
  sheet.getRange(top, 4, body.length, 1).setNumberFormat('@');
  sheet.getRange(top, 3, body.length, 1).setNumberFormat('#,##0');
  sheet.getRange(top, 5, body.length, 2).setNumberFormat('#,##0.0');
  sheet.getRange(top, 8, body.length, 2).setNumberFormat('#,##0.0');
  sheet.getRange(top, 7, body.length, 1).setNumberFormat('0%');
  sheet.getRange(top, 10, body.length, 1).setNumberFormat('0%');
  sheet.getRange(top, 1, body.length, W).setValues(body).setHorizontalAlignment('right');
  sheet.getRange(top, 1, body.length, 1).setHorizontalAlignment('left');
  return top + body.length;
}

/** グラフの元の表を1拠点分書く。戻り値：{ range: グラフに使う範囲（見出し＋0〜60日）, next: 次に書ける行 } */
function hwrWriteSource_(sheet, row, site, units, target) {
  sheet.getRange(row, 1).setValue(site + ' 立ち上がり（g/菌床）').setFontWeight('bold');
  const hRow = row + 1;
  const width = 3 + units.length;
  const head = ['栽培日数', '目標', '15日目の区切り'].concat(units.map(function (u) { return u.unit + '(' + hwrMd_(u.start) + ')'; }));
  sheet.getRange(hRow, 1, 1, width).setNumberFormat('@').setValues([head]).setFontWeight('bold').setBackground('#EFEFEF');
  const body = [];
  for (let d = 0; d <= HWR_DAYS; d++) {
    body.push([d, target[d], d === HWR_EARLY_DAYS ? HWR_AXIS_MAX : ''].concat(units.map(function (u) {
      return u.cum[d] == null ? '' : Math.round(u.cum[d] * 10) / 10; // 今日（終了した号機は終了した日）より先は空欄
    })));
  }
  sheet.getRange(hRow + 1, 1, body.length, width).setValues(body);
  sheet.getRange(hRow + 1, 2, body.length, width - 1).setNumberFormat('0.0');
  return { range: sheet.getRange(hRow, 1, body.length + 1, width), next: hRow + body.length + 1 };
}

/** 折れ線のグラフを1つ置く（目標＝灰色の点線、15日目の区切り＝縦の細い棒、号機＝実線） */
function hwrInsertChart_(sheet, site, range, i) {
  const chart = sheet.newChart()
    .setChartType(Charts.ChartType.COMBO)
    .addRange(range)
    .setNumHeaders(1)
    .setOption('title', site + ' 立ち上がり（g/菌床）')
    .setOption('legend', { position: 'right' })
    .setOption('seriesType', 'line')
    .setOption('series', {
      0: { color: '#9E9E9E', lineWidth: 2, lineDashStyle: [6, 4] },
      1: { type: 'bars', color: '#E06666' },
    })
    .setOption('vAxis', { title: 'g/菌床', viewWindow: { min: 0, max: HWR_AXIS_MAX } })
    .setOption('hAxis', { title: '栽培日数', viewWindow: { min: 0, max: HWR_DAYS } })
    .setOption('interpolateNulls', false)
    .setOption('width', HWR_CHART_WIDTH)
    .setOption('height', HWR_CHART_HEIGHT)
    .setPosition(HWR_CHART_ROW, 1, i * (HWR_CHART_WIDTH + HWR_CHART_GAP), 0)
    .build();
  sheet.insertChart(chart);
}

/** 「実績取込ログ」に1行残す（列は取込のログと同じ。拠点・メモだけ入れる） */
function hwrWriteLog_(ss, memo) {
  let log = ss.getSheetByName(HWA_LOG_SHEET_NAME);
  if (!log) {
    log = ss.insertSheet(HWA_LOG_SHEET_NAME);
    log.appendRow(['日時', '押した人', '拠点', '週', '値', '今までの値', 'メモ', HWA_LABEL_EARLY]);
    log.setFrozenRows(1);
  }
  const user = Session.getActiveUser().getEmail() || Session.getEffectiveUser().getEmail() || '(不明)';
  log.getRange(log.getLastRow() + 1, 1, 1, 8).setValues([[hwaNow_(), user, HWA_SITES.join('・'), '', '', '', memo, '']]);
}
