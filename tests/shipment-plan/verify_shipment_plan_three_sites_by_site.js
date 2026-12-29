// 椎茸 日々の過不足確認シート（shiitake-shipment-plan.html）の「3拠点の拠点別の並び」の検証。
// 実際のスプレッドシート・GASには触れず、page.route() でCSVとGASの応答を実際のシートの形でまねる
// （モックは verify_shipment_plan_row_colors.js と同じ形。南丹だけ、11/11 からは受注計画が空欄で修正計画（MRP）に数字がある
//  ＝南丹がその日にさかのぼる）。「今日」＝2026-11-02、基準日＝2026-11-02。
// 確かめること：
//  ① 並びの切り替え（拠点別｜サイズ別の順）は3拠点のときだけ出る。3拠点は拠点別で開く（?site=3拠点。view=site・おかしい値も拠点別、
//     ボタンの「3拠点」を押したときも拠点別）。サイズ別は ?site=3拠点&view=size。拠点別の URL には view を付けない。
//     サイズ別⇄拠点別は読み直さない（拠点の画面を開き直さない）。読み込み中に切り替えても、読み終わったら選んだ並びで出る
//  ② 拠点別の並び：3拠点の合計のまとまりの下に いなべ・群馬・南丹 のまとまり。行の見出しは「いなべ M」など。行の並びはどのまとまりも同じ
//  ③ 拠点のまとまりの数字＝その拠点の画面の数字、3拠点の合計のまとまり＝サイズ別の3拠点の行（5つの表すべて）
//  ④ 行の色（サイズの行はサイズ計の色と白の中間の薄い色 #fdf8f4／#fcf7eb（在庫予測はもっと薄い #f8fbf7）、秀・優・2Lの内訳は #f4f4f2、拠点の合計はサイズ計の色、
//     基準日の列・選んだセルの色が上、在庫予測の緑・赤の字はそのまま）、まとまりの間と表の一番下（拠点別・サイズ別とも）の太い線
//  ⑤ さかのぼった印（見出しはサイズ別と同じ、拠点のまとまりはさかのぼった日のマスだけ、合計のまとまりには出さない）、
//     薄い色（合計のまとまりだけ）、コピーに印が入らない、数字を小さくする処理がまとまりにも効く
//  ⑥ 秀優・2L・3L・内訳を隠すのボタン、合計の帯の「二重に数えています」（拠点のまとまりごとに判断。サイズ別は今までどおり）
//  ⑦ 写した行に拠点の画面の目印（data-…・id・入力欄）が入らない。拠点の画面に戻ると片付き、拠点の画面の数字は同じ
//  ⑧ スマホ（390px）：トグル・表がはみ出さない、見出しの行が上に貼り付いたまま、行の見出しが幅に入る
// SHOT_DIR を指定すると、PC（1280px）とスマホ（390px）の画面の写しをそこに保存する。
// 実行：dashboard フォルダを 8812 番で配信してから
//       node tests/shipment-plan/verify_shipment_plan_three_sites_by_site.js
const { chromium } = require('playwright');

function csvCell(v) { if (v === null || v === undefined) return ''; const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function toCsvText(rows) { return '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'; }
function salesPlanMonthRows(maxDay) {
  const FORMS = ['買取', '市場', '委託', '全体'], SIZES = ['M', 'L', '2L', '袋'];
  const GROUPS = [['月初計画', FORMS], ['修正計画', FORMS], ['受注計画', FORMS], ['月初計画', SIZES], ['修正計画', SIZES], ['受注計画', SIZES], ['出荷実績', FORMS]];
  const head = [['', '拠点'], ['', '版'], ['', '販売形態/サイズ']];
  ['いなべ', '群馬', '南丹'].forEach(site => GROUPS.forEach(([ver, names]) => names.forEach((n, k) => {
    head[0].push(site); head[1].push(k === 0 ? ver : ''); head[2].push(n);
  })));
  const width = head[0].length;
  const rows = head;
  for (let day = 1; day <= maxDay; day++) { const r = new Array(width).fill(''); r[0] = day === 1 ? '日付' : ''; r[1] = String(day); rows.push(r); }
  const total = new Array(width).fill(''); total[1] = '合計'; rows.push(total);
  return rows;
}
function fixTodayTo(page, y, m, d) {
  return page.addInitScript(([y, m, d]) => {
    const FIXED = new Date(y, m, d, 9, 0, 0).getTime();
    const OrigDate = Date;
    class FixedDate extends OrigDate {
      constructor(...args) { if (args.length === 0) return new OrigDate(FIXED); return new OrigDate(...args); }
      static now() { return FIXED; }
    }
    window.Date = FixedDate;
  }, [y, m, d]);
}
function dstr(y, m, d) { return `Date(${y},${m - 1},${d})`; }
function addDays(d, n) { const r = new Date(d); r.setDate(r.getDate() + n); return r; }
function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }

let okCount = 0, ngCount = 0;
function check(name, cond, extra) {
  if (cond) okCount++; else ngCount++;
  console.log((cond ? 'OK   ' : 'NG   ') + name + (cond ? '' : '  → ' + (extra === undefined ? '' : JSON.stringify(extra))));
}

const PAGE_URL = 'http://localhost:8812/shiitake-shipment-plan.html';
const SITES = ['いなべ', '群馬', '南丹'];
const BASE_ISO = '2026-11-02';
const baseline = new Date(2026, 10, 2);
const stockDate = addDays(baseline, -1); // 在庫・収穫実績は前日（11/1）

const DB_SHARE_SHEET_ID = '1Hy74BTGp25GwOiomNeYCFQWD3jkdFKDa5aJ6FETP9Tg';
const STOCK_URL_SHEET_GID = '717295394';
const HARVEST_URL_SHEET_GID = '1996914203';
const GRADE_RATIO_SHEET_GID = '1773303848';
const SALES_SHEET_ID = '18zyC0JwVyaW3i18LQdvHQeDpEcfzM8iolhclgNocrnM';
const SALES_INDEX_GID = '538861653';
const NOV_MONTH_GID = '2057323187';
const SALES_RAW_SHEET_ID = '17DD5aRxc9bv8uZzEfnK_Q9IGOvQVH4ieJU1c-qu7dOc';
const NANTAN_ORDER_GID = '24647903';
const INABE_STOCK_SHEET_ID = 'FAKE_INABE3_STOCK_SHEET_ID';
const GUNMA_STOCK_SHEET_ID = 'FAKE_GUNMA3_STOCK_SHEET_ID';
const INABE_ALLOCATION_GID = '276290820';
const GUNMA_ALLOCATION_GID = '272244694';
const NANTAN_STOCK_SHEET_ID = 'FAKE_NANTAN3_STOCK_SHEET_ID';
const NANTAN_MASTER_GID = '1337213550';
const INABE_HARVEST_SHEET_ID = 'FAKE_INABE3_HARVEST_SHEET_ID';
const GUNMA_HARVEST_SHEET_ID = 'FAKE_GUNMA3_HARVEST_SHEET_ID';
const NANTAN_HARVEST_SHEET_ID = 'FAKE_NANTAN3_HARVEST_SHEET_ID';
const HARVEST_TARGET_GID = '676064999';
const INABE_DAILY_TOTAL_SHEET_ID = '1B7XEllKSlCEfkBPmNf_fvAz48I6XvMS3hfT_Dy4w_Tw';
const INABE_DAILY_TOTAL_GID = '1164843574';
const GUNMA_DAILY_TOTAL_SHEET_ID = '1iZK3xgGkPhXTlnx_DGunW8YQ8bZZFE-r_5Si513r46Y';
const GUNMA_DAILY_TOTAL_GID = '1272257227';
const MONTHLY_SHEET_ID = '1VtDcGx7MLKJM4gkbgP0VAdkn6EpoIfOXhZVa3u80m2c';
const MONTHLY_NOV_GID = '1898984985';
const FAKE_GAS_URL = 'https://script.google.com/macros/s/TEST_THREE_SITES/exec';

// ===== いなべ・群馬：椎茸在庫（1行目＝日付、B列＝「M製品在庫」などの行名）=====
function buildSimpleStockCsv(vals) {
  const dates = []; for (let i = -3; i <= 3; i++) dates.push(addDays(stockDate, i));
  const rows = [['', ''].concat(dates.map(d => dstr(d.getFullYear(), d.getMonth() + 1, d.getDate())))];
  function row(label, v) { const cells = ['', label]; dates.forEach(d => cells.push(sameDay(d, stockDate) ? v : '')); rows.push(cells); }
  row('M製品在庫', vals.M[0]); row('M生在庫', vals.M[1]);
  row('L製品在庫', vals.L[0]); row('L生在庫　秀Ｌ_40　優Ｌ_60', vals.L[1]);
  row('2L製品在庫', vals['2L'][0]); row('2L生在庫', vals['2L'][1]);
  row('袋製品在庫', vals['袋'][0]); row('袋生在庫', vals['袋'][1]);
  return toCsvText(rows);
}
const INABE_STOCK = { M: [50, 30], L: [100, 60], '2L': [20, 10], '袋': [15, 5] };
const GUNMA_STOCK = { M: [31.7, 400], L: [85.1, 200], '2L': [140.4, 500], '袋': [87, 400] };
function buildAllocationCsv() { return toCsvText([['key', 'include', 'exclude', 'factor', 'target']]); }

// ===== 南丹：椎茸在庫タブ（製品在庫は品目×箱数、マスターシートの1cs重量で重さにする）・マスターシート =====
const NANTAN_MASTER = [
  ['優3L6 14入', '優2L8/優3L6', '優', '3L', 'パック', '14', '200', '2.8'],
  ['優2L4', '優2L4', '優', '2L', 'パック', '30', '110', '3.3'],
  ['優2L8', '優2L8', '優', '2L', 'パック', '14', '200', '2.8'],
  ['秀L6', '秀L6 / 秀L6', '秀', 'L', 'パック', '30', '130', '3.9'],
  ['優L6', '優L6', '優', 'L', 'パック', '30', '110', '3.3'],
  ['秀M8', '秀M8 / 秀M8', '秀', 'M', 'パック', '30', '130', '3.9'],
  ['優M8', '優M8', '優', 'M', 'パック', '30', '110', '3.3'],
  ['袋150g(30入り)', '袋150g', '袋①', '―', '袋', '30', '150', '4.5'],
  ['規格外バラ3キロ', '規格外バラ3キロ', '袋②', '―', 'バラ', '1', '3000', '3'],
];
const NANTAN_STOCK_ITEMS = [ // [品目, 10/31, 11/1]
  ['優3L6 14入', '15箱', '3箱'], ['優2L4', '10箱', '4箱'], ['優2L8', '14箱', ''],
  ['秀L6', '29箱', '12箱'], ['優L6', '40箱', '1箱'], ['秀M8', '12箱', '1箱'], ['優M8', '34箱', '5箱'],
  ['袋150g(30入り)', '', '9箱'], ['規格外バラ3キロ', '13 箱', ''],
];
function buildNantanStockCsv() {
  const rows = [['', '', '10/31', '11/1', '11/2'], ['', '', '土', '日', '月']];
  NANTAN_STOCK_ITEMS.forEach((it, i) => rows.push([i === 0 ? '製品在庫\n(箱数)' : '', it[0], it[1], it[2]]));
  rows.push([]); rows.push([]);
  rows.push(['', '2L生在庫', '233.7', '33.1']);
  rows.push(['', 'L生在庫', '96.9', '153.1']);
  rows.push(['', 'M生在庫', '70.5', '131.2']);
  rows.push(['', '袋生在庫', '186.4', '209.6']);
  return toCsvText(rows);
}
function buildNantanMasterCsv() { return toCsvText([['', '表記ゆれ（ / 区切り）', '等級', 'サイズ', '梱包', '入数', '既定g', '1cs重量']].concat(NANTAN_MASTER)); }

function buildStockUrlCsv() {
  const u = (id) => 'https://docs.google.com/spreadsheets/d/' + id + '/edit?gid=0#gid=0';
  return toCsvText([['出荷量', 'いなべ', '群馬', '南丹'], ['2025'], ['2026', u(INABE_STOCK_SHEET_ID), u(GUNMA_STOCK_SHEET_ID), u(NANTAN_STOCK_SHEET_ID)], ['2027']]);
}
// opts.gunmaTwoDays：群馬だけ 10/31 にも収穫実績がある（10月の行に群馬の URL を置き、群馬の表に 10/31 の行を足す）
// → 収穫実績の日数が いなべ1・群馬2・南丹1日分 と拠点で違う
function buildHarvestUrlCsv(opts) {
  const u = (id) => 'https://docs.google.com/spreadsheets/d/' + id + '/edit?gid=' + HARVEST_TARGET_GID + '#gid=' + HARVEST_TARGET_GID;
  const oct = opts && opts.gunmaTwoDays ? u(GUNMA_HARVEST_SHEET_ID) : '';
  return toCsvText([['収穫管理表', 'いなべ', '群馬', '南丹'], ['2026/10', '', oct, ''], ['2026/11', u(INABE_HARVEST_SHEET_ID), u(GUNMA_HARVEST_SHEET_ID), u(NANTAN_HARVEST_SHEET_ID)]]);
}
function buildGradeRatioCsv() {
  return toCsvText([['パネル', '等級', '比率'], ['収穫予測', '秀', 40], ['', '優', 60], ['在庫予測', '秀', 40], ['', '優', 60]]);
}
// 収獲目標値(合計)：いなべは日付・M・L・2L・袋の形、群馬・南丹は3行目が見出しで8区分の形
function buildInabeHarvestTargetCsv() {
  return toCsvText([['日付', 'M', 'L', '2L', '袋'], [dstr(2026, 11, 1), 100, 200, 50, 50]]);
}
function buildGunmaHarvestTargetCsv(opts) {
  const rows = [[], [], ['日付', '目標値', '収穫実績値', '秀M', '優M', '秀L', '優L', '秀2L', '優2L', '袋1', '袋2', '累積目標値']];
  if (opts && opts.gunmaTwoDays) rows.push([dstr(2026, 10, 31), '', '', 60, 0, 200, 0, 240, 0, 150, 0, '']);
  rows.push([dstr(2026, 11, 1), '', '', 66.3, 0, 206.35, 0, 248.65, 0, 157.75, 0, '']);
  return toCsvText(rows);
}
function buildNantanHarvestTargetCsv() {
  return toCsvText([
    ['26/11/1/日', '←ここから入力年月を選択'], [],
    ['日付', '目標値', '収穫実績値', '1回目収穫', '2回目収穫', '3回目収穫', '日別総収量', '累計値', '出荷場廃棄', '秀M', '優M', '秀L', '優L', '秀2L', '優2L', '袋1', '袋2', '累積目標値'],
    ['26/11/1/日', '220', '495.25kg', '446.35', '0', '0', '275.25kg', '495.25kg', '0', '91.65kg', '0.00kg', '208.00kg', '0.00kg', '110.90kg', '0.00kg', '84.70kg', '0.00kg', '220'],
    ['26/11/2/月', '220', '0.00kg', '0', '0', '0', '-220.00kg', '', '0', '0.00kg', '0.00kg', '0.00kg', '0.00kg', '0.00kg', '0.00kg', '0.00kg', '0.00kg', '440'],
  ]);
}
// 「転写」タブ：1行目＝年月の見出し。いなべは全日400、群馬は 2026.11 の列に日ごとの値（11/16以降は空欄）
function buildInabeDailyTotalCsv() {
  const rows = [['', '2026.11', '2026.12']];
  for (let d = 1; d <= 31; d++) rows.push(['', d <= 30 ? 400 : '', 400]);
  return toCsvText(rows);
}
function buildGunmaDailyTotalCsv() {
  const rows = [['見込み1', '2026.11', '2026.12']];
  for (let d = 1; d <= 31; d++) rows.push(['', d <= 15 ? 900 - d * 20 : '', '']);
  return toCsvText(rows);
}
// 南丹の月ごとのシート（「南丹11月売上高＆収穫量」）：4行目が見出し（日付＝AE列・収穫見込＝AP列）
const NANTAN_PLAN = [490, 510, 550, 500, 440, 520, 480, 470, 460, 450, 430, 420];
function buildMonthlyCsv() {
  const width = 44, blank = () => new Array(width).fill('');
  const rows = [blank(), blank(), blank()];
  rows[0][0] = 'i'; rows[0][10] = 'M'; rows[0][11] = 'L'; rows[0][12] = '2L'; rows[0][13] = '袋';
  const header = blank(); header[30] = '日付'; header[31] = '出荷目標'; header[41] = '収穫見込'; header[42] = '収穫見込累計';
  rows.push(header);
  NANTAN_PLAN.forEach((kg, i) => {
    const r = blank();
    r[30] = '11/' + String(i + 1).padStart(2, '0') + '(' + '日月火水木金土'[i % 7] + ')';
    r[41] = String(kg);
    rows.push(r);
  });
  return toCsvText(rows);
}
function buildSalesIndexCsv() {
  return toCsvText([['年月', 'URL'], ['2026.11', 'https://docs.google.com/spreadsheets/d/' + SALES_SHEET_ID + '/edit#gid=' + NOV_MONTH_GID]]);
}
// 販売予実抽出シートの11月タブ：受注計画（M・L・2L・袋）＝いなべW〜Z列(22〜25)・群馬AY〜BB列(50〜53)・南丹CA〜CD列(78〜81)
function buildOrderMonthCsv() {
  const rows = salesPlanMonthRows(30);
  for (let day = 1; day <= 30; day++) {
    const row = rows[(day + 3) - 1];
    [120, 240, 60, 60].forEach((v, k) => { row[22 + k] = v + day; }); // いなべは在庫予測がマイナスになる量
    [11.1, 247.7, 136.2, 155].forEach((v, k) => { row[50 + k] = v; });
    if (day <= 10) [3.9, 205.4, 34.8, 118.5].forEach((v, k) => { row[78 + k] = v; });
    else [5, 50, 20, 30].forEach((v, k) => { row[74 + k] = v; }); // 南丹：11日からは受注計画が空欄で、修正計画（MRP）へさかのぼる
  }
  return toCsvText(rows);
}
function buildNantanRawOrderCsv() {
  const dates = ['2026/11/01', '2026/11/02', '2026/11/03'];
  const header = ['拠点', '個数/重量(kg)', '区分', '商品', '秀・優・袋・袋２', 'サイズ'].concat(dates);
  const mk = (grade, size, vals) => ['南丹', '重量', '受注', grade + size, grade, size].concat(vals);
  return toCsvText([header, mk('秀', 'L', ['', 40, 6]), mk('優', 'L', ['', 20, 8])]);
}

function csvFor(url, opts) {
  const has = (id, gid) => url.includes(id) && url.includes('gid=' + gid);
  if (has(DB_SHARE_SHEET_ID, STOCK_URL_SHEET_GID)) return buildStockUrlCsv();
  if (has(DB_SHARE_SHEET_ID, HARVEST_URL_SHEET_GID)) return buildHarvestUrlCsv(opts);
  if (has(DB_SHARE_SHEET_ID, GRADE_RATIO_SHEET_GID)) return buildGradeRatioCsv();
  if (has(INABE_STOCK_SHEET_ID, '0')) return buildSimpleStockCsv(INABE_STOCK);
  if (has(INABE_STOCK_SHEET_ID, INABE_ALLOCATION_GID)) return buildAllocationCsv();
  if (has(GUNMA_STOCK_SHEET_ID, '0')) return buildSimpleStockCsv(GUNMA_STOCK);
  if (has(GUNMA_STOCK_SHEET_ID, GUNMA_ALLOCATION_GID)) return buildAllocationCsv();
  if (has(NANTAN_STOCK_SHEET_ID, '0')) return buildNantanStockCsv();
  if (has(NANTAN_STOCK_SHEET_ID, NANTAN_MASTER_GID)) return buildNantanMasterCsv();
  if (has(INABE_HARVEST_SHEET_ID, HARVEST_TARGET_GID)) return buildInabeHarvestTargetCsv();
  if (has(GUNMA_HARVEST_SHEET_ID, HARVEST_TARGET_GID)) return buildGunmaHarvestTargetCsv(opts);
  if (has(NANTAN_HARVEST_SHEET_ID, HARVEST_TARGET_GID)) return buildNantanHarvestTargetCsv();
  if (has(INABE_DAILY_TOTAL_SHEET_ID, INABE_DAILY_TOTAL_GID)) return buildInabeDailyTotalCsv();
  if (has(GUNMA_DAILY_TOTAL_SHEET_ID, GUNMA_DAILY_TOTAL_GID)) return buildGunmaDailyTotalCsv();
  if (has(MONTHLY_SHEET_ID, MONTHLY_NOV_GID)) return buildMonthlyCsv();
  if (has(SALES_SHEET_ID, SALES_INDEX_GID)) return buildSalesIndexCsv();
  if (has(SALES_SHEET_ID, NOV_MONTH_GID)) return buildOrderMonthCsv();
  if (has(SALES_RAW_SHEET_ID, NANTAN_ORDER_GID)) return buildNantanRawOrderCsv();
  return '﻿\r\n';
}

// GAS（収穫見込・収穫比率）：いなべは 11/3 の収穫見込を手入力で 300kg、群馬は収穫比率を手入力で M20・L40・2L30・袋10
const MANUAL_KG = { 'いなべ': { '2026-11-03': 300 } };
const MANUAL_RATIO = { 'いなべ': { M: 15, L: 55, '2L': 10, '袋': 20 }, '群馬': { M: 20, L: 40, '2L': 30, '袋': 10 } };

async function setupPage(browser, query, opts) {
  opts = opts || {};
  const context = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage();
  await fixTodayTo(page, 2026, 10, 2);
  const log = { csv: {}, gasGet: [], gasPost: 0, errors: [], embed: 0 };
  page.on('pageerror', e => log.errors.push(e.message));
  // ページの GAS の URL をテスト用に差し替える（拠点の画面の iframe にも効く）
  await page.route(/shiitake-shipment-plan[.]html/, async route => {
    const url = decodeURIComponent(route.request().url());
    if (url.includes('embed=3sites')) { log.embed++; if (opts.embedDelayMs) await new Promise(r => setTimeout(r, opts.embedDelayMs)); } // 3拠点の計算用に開いた拠点の画面の数（読み直したか）。embedDelayMs：わざと遅くする
    if (opts.failSite && url.includes('embed=3sites') && url.includes('site=' + opts.failSite)) {
      await route.fulfill({ status: 500, contentType: 'text/html; charset=utf-8', body: '<!DOCTYPE html><title>error</title><p>error</p>' });
      return;
    }
    const res = await route.fetch();
    const src = await res.text();
    const re = /var HARVEST_FORECAST_GAS_URL = '[^']*';/;
    if (!re.test(src)) throw new Error('HARVEST_FORECAST_GAS_URL が見つかりません');
    await route.fulfill({ response: res, body: src.replace(re, "var HARVEST_FORECAST_GAS_URL = '" + FAKE_GAS_URL + "';") });
  });
  await page.route(FAKE_GAS_URL + '**', async route => {
    const req = route.request();
    if (req.method() === 'POST') { log.gasPost++; await route.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"ok"}' }); return; }
    const q = Object.fromEntries(new URL(req.url()).searchParams);
    log.gasGet.push(q);
    let body = { status: 'ok', values: {} };
    if (q.action === 'load') body = { status: 'ok', values: MANUAL_KG[q.site] || {} };
    if (q.action === 'loadRatio') body = { status: 'ok', ratio: MANUAL_RATIO[q.site] || null };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.route('**/export**', async route => {
    const url = decodeURIComponent(route.request().url());
    log.csv[url] = (log.csv[url] || 0) + 1;
    await route.fulfill({ status: 200, contentType: 'text/csv; charset=utf-8', body: csvFor(url, opts) });
  });
  await page.goto(PAGE_URL + query);
  await page.waitForSelector('#table1');
  return { page, log };
}

// 拠点の画面の描き終わり（最後の描き直しまで）を待つ
async function waitSiteRender(page) {
  await page.waitForFunction(() => !!window.__shipmentPlanLastRender, null, { timeout: 60000 });
  await page.evaluate(async () => { let last; do { last = window.__shipmentPlanLastRender; await last; } while (last !== window.__shipmentPlanLastRender); });
  await page.waitForTimeout(300);
  await page.evaluate(async () => { let last; do { last = window.__shipmentPlanLastRender; await last; } while (last !== window.__shipmentPlanLastRender); });
}
async function waitThreeSites(page, prevMs) {
  await page.waitForFunction(p => window.__threeSitesLoadMs != null && window.__threeSitesLoadMs !== p && !document.querySelector('#threeSitesFrames iframe'), prevMs === undefined ? null : prevMs, { timeout: 120000 });
}

// 画面のマスの文字を、コピーで期待する文字にする（テスト側の決まり）
function expectedOf(text) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (t === '－' || t === '-' || t === '—') return '';
  if (/^[+\-−－]?[\d,]*\.?\d+%?$/.test(t)) return t.replace(/,/g, '');
  return t;
}
function cellLoc(page, id, r, ci) { return page.locator('#' + id + ' tbody tr').nth(r).locator('th, td').nth(ci); }
async function cellText(page, id, r, ci) {
  return page.evaluate(([id, r, ci]) => { const c = document.getElementById(id).tBodies[0].rows[r].cells[ci]; const i = c.querySelector('input'); return i ? i.value : c.textContent.trim(); }, [id, r, ci]);
}
async function readClip(page) { return (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n'); }
async function setClip(page, t) { await page.evaluate(t => navigator.clipboard.writeText(t), t); }
async function msg(page) { return page.evaluate(() => { const e = document.getElementById('aggCopyMsg'); return e.hidden ? '' : e.textContent; }); }
async function clearSel(page) { await page.evaluate(() => window.__test.clearCellSelection()); }
async function pressCopy(page) { await page.keyboard.press('Control+c'); await page.waitForTimeout(250); }

const rgb = h => 'rgb(' + [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)).join(', ') + ')';
const TRANSPARENT = 'rgba(0, 0, 0, 0)';
const PANEL = { table1: 'sched', table2: 'harvest', table2detail: 'harvest', table3: 'stock', table3detail: 'stock' };
// 在庫・出荷予定（sched）はオレンジ系（収穫予測の黄色系と見分けるため。以前は #f3ead4・#f8f1e2・#fbf7ee・#fbecc2・#fcf8f1・太い線 #b9a27a）
const TOTAL = { sched: rgb('#f6e9dd'), harvest: rgb('#f3e6c4'), stock: rgb('#dfeadd') };
const SIZE = { sched: rgb('#faf0e8'), harvest: rgb('#f8eed6'), stock: rgb('#e9f1e7') };
const GRAY = rgb('#f4f4f2');
const SHUYU = rgb('#e8e8e2');   // 秀・優・2Lの内訳の行（拠点の画面・3拠点の合計の行）
// 拠点の行（サイズ計・全体計の下）：今までの色（変えない）。th＝サイズの見出し、fix＝左の2列、td＝日の列
const SITE_ROW = {
  sched:   { th: rgb('#fcf7f2'), fix: rgb('#fffdf8'), td: TRANSPARENT, lastTd: rgb('#fffdf8') },
  harvest: { th: rgb('#fbf3e3'), fix: rgb('#fffdf8'), td: TRANSPARENT, lastTd: rgb('#fffdf8') },
  stock:   { th: rgb('#eef4ec'), fix: rgb('#f5f9f4'), td: rgb('#f5f9f4'), lastTd: rgb('#f5f9f4') },
};
const SELECTED = 'rgb(191, 224, 251)';
const TODAY = { sched: rgb('#fdead9'), harvest: rgb('#fbecc2'), stock: rgb('#e3ede2') };
const WHITE = 'rgb(255, 255, 255)';
// 拠点別の、拠点のまとまりのサイズの行：サイズ計の色と白の中間の薄い色（拠点の画面の M・L・2L・袋 と同じ）
const LIGHT = { sched: rgb('#fdf8f4'), harvest: rgb('#fcf7eb'), stock: rgb('#f8fbf7') };
// 在庫予測（本体・詳細）の拠点別の一番上（3拠点の合計のまとまり）の M・L・2L・袋：拠点のサイズの行より濃く、合計の行より薄い（サイズ別は #e9f1e7 のまま）
const TOP_STOCK_SIZE = rgb('#f1f6ef');
const THICK = { width: '2px', color: rgb('#b9a27a') };
const THICK_SHIP = { width: '2px', color: rgb('#bfa085') }; // 在庫・出荷予定（table1・table1actual）の太い線
const thickOf = id => /^table1/.test(id) ? THICK_SHIP : THICK;
const ALL = ['table1', 'table2', 'table2detail', 'table3', 'table3detail'];
const ROWS1 = ['M', 'L', '秀', '優', '2L', '2L', '3L', '袋', '合計'];
const ROWS2 = ['M', 'L', '秀', '優', '2L', '袋', '合計'];
const ALLOWED_CELL_ATTRS = ['class', 'style', 'title', 'data-plan-mark', 'data-fit', 'data-fit-int'];

// 表の行を読む（行の種類・見出し・マスの文字・色・印など）
async function readTable(page, id) {
  return page.evaluate(([id, allowed]) => {
    const t = document.getElementById(id);
    const bg = el => el ? getComputedStyle(el).backgroundColor : null;
    return [...t.tBodies[0].rows].map(tr => {
      const tds = [...tr.querySelectorAll('td')];
      const day = tds.find(c => !c.classList.contains('today-col') && !c.classList.contains('fix-col-2') && !c.classList.contains('fix-col-3'));
      const badAttrs = [];
      [...tr.cells].forEach(c => {
        [...c.attributes].forEach(a => { if (allowed.indexOf(a.name) < 0) badAttrs.push(a.name); });
        if (c.querySelector('input, button, [id]')) badAttrs.push('child');
      });
      return {
        site: tr.getAttribute('data-site-breakdown') || '', block: tr.classList.contains('site-block-row'),
        first: tr.classList.contains('site-block-first'), total: tr.classList.contains('site-block-total'), grade: tr.classList.contains('grade-block-row'),
        cls: tr.className, label: tr.getAttribute('data-row-label') || ((tr.querySelector('th').textContent.trim().match(/^(合計|2L|秀|優|袋|M|L)/) || [])[1] || ''),
        th: tr.querySelector('th').textContent.trim(),
        cells: tds.map(td => { const i = td.querySelector('input'); return i ? (String(i.value || '').trim() || String(i.placeholder || '').trim()) : td.textContent.trim(); }),
        cellCls: tds.map(td => ['pos', 'neg', 'zero', 'no-harvest', 'harvest-manual', 'partial-sum'].filter(k => td.classList.contains(k)).join(' ')),
        marks: tds.map(td => td.getAttribute('data-plan-mark') || ''),
        partial: tds.filter(td => td.classList.contains('partial-sum')).length,
        visible: tr.getClientRects().length > 0,
        bgTh: bg(tr.querySelector('th')), bgFix: bg(tds.find(c => c.classList.contains('fix-col-2'))), bgDay: bg(day), bgToday: bg(tds.find(c => c.classList.contains('today-col'))),
        borderTop: getComputedStyle(tr.cells[1]).borderTopWidth,
        borderBottom: [...tr.cells].map(c => getComputedStyle(c).borderBottomWidth + ' ' + getComputedStyle(c).borderBottomColor),
        textStyle: tds.filter(td => td.classList.contains('pos') || td.classList.contains('neg')).map(td => ['pos', 'neg', 'no-harvest'].filter(k => td.classList.contains(k)).join(' ') + '|' + getComputedStyle(td).color),
        rowAttrs: [...tr.attributes].map(a => a.name).filter(n => ['class', 'data-site-breakdown', 'data-row-label'].indexOf(n) < 0),
        badAttrs, thOver: tr.querySelector('th').scrollWidth > tr.querySelector('th').clientWidth + 1,
      };
    });
  }, [id, ALLOWED_CELL_ATTRS]);
}
async function readAll(page) { const o = {}; for (const id of ALL) o[id] = await readTable(page, id); return o; }
async function headMarks(page) { return page.evaluate(() => [...document.querySelector('#table1 thead tr:not(.weekday)').cells].slice(3).map(th => th.getAttribute('data-plan-mark') || '')); }
async function search(page) { return decodeURIComponent(await page.evaluate(() => location.search)); }
async function viewToggle(page) {
  return page.evaluate(() => {
    const el = document.getElementById('threeViewToggle');
    const a = el.querySelector('button.active');
    return { hidden: el.hidden || getComputedStyle(el).display === 'none', active: a ? a.getAttribute('data-three-view') : null };
  });
}
// 表の行の番号（見出しの行を除く）：label＝行の名前（M・L・秀・優・2L・内訳2L・内訳3L・袋・合計）、site＝''（3拠点の合計）か拠点名
async function rowIndex(page, id, label, site) {
  return page.evaluate(([id, label, site]) => [...document.getElementById(id).tBodies[0].rows].findIndex(tr => {
    const s = tr.getAttribute('data-site-breakdown') || '';
    const th = tr.querySelector('th').textContent.trim();
    const l = tr.getAttribute('data-row-label') || (th.match(/^(合計|2L|秀|優|袋|M|L)/) || [])[1];
    return s === site && l === label;
  }), [id, label, site]);
}
// 選んだマスの合計の帯の判断（二重に数えているか）
async function aggOf(page, picks) {
  const idx = [];
  for (const [label, site] of picks) idx.push(await rowIndex(page, 'table1', label, site));
  return page.evaluate(idx => {
    const rows = document.getElementById('table1').tBodies[0].rows;
    const a = window.__test.computeSelectionAggregation(idx.map(i => rows[i].querySelectorAll('td')[3]));
    return { total: a.doubleCountTotal, grade: a.doubleCountGrade, l2: a.doubleCount2L, site: a.doubleCountSite, count: a.count };
  }, idx);
}

async function main() {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const shotDir = process.env.SHOT_DIR;

  console.log('=== 拠点の画面（比べる元） ===');
  const sitePages = {};
  for (const site of SITES) {
    const { page, log } = await setupPage(browser, '?site=' + encodeURIComponent(site) + '&base=' + BASE_ISO + '&harvestDetail=open&stockDetail=open');
    await waitSiteRender(page);
    await page.waitForTimeout(300);
    sitePages[site] = await readAll(page);
    if (site === 'いなべ') {
      const v = await viewToggle(page);
      check('いなべの画面：並びの切り替え（サイズ別｜拠点別）は出ない', v.hidden, v);
      check('いなべの画面：URL に view は付かない', !/view=/.test(await search(page)), await search(page));
    }
    check(site + 'の画面：エラーが出ない', log.errors.length === 0, log.errors);
    await page.context().close();
  }

  console.log('=== 3拠点：サイズ別 → 拠点別 → サイズ別（読み直さない） ===');
  const t = await setupPage(browser, '?site=' + encodeURIComponent('3拠点') + '&view=size&base=' + BASE_ISO + '&harvestDetail=open&stockDetail=open');
  const p3 = t.page;
  await waitThreeSites(p3);
  await p3.waitForTimeout(400);
  let v = await viewToggle(p3);
  check('?site=3拠点&view=size：並びの切り替えが出て、サイズ別が選ばれている', !v.hidden && v.active === 'size', v);
  const order = await p3.evaluate(() => [...document.querySelectorAll('#threeViewToggle button')].map(b => b.textContent.trim()).join('|'));
  check('並びの切り替えのボタンは「拠点別｜サイズ別」の順', order === '拠点別|サイズ別', order);
  const size0 = await readAll(p3);
  const sizeMarks = await headMarks(p3);
  check('サイズ別：拠点のまとまりの行は無く、今までどおり内訳の行（いなべ・群馬・南丹）が各行の下にある', ALL.every(id => !size0[id].some(r => r.block) && size0[id].filter(r => r.site).length === size0[id].filter(r => !r.site).length * 3), ALL.map(id => size0[id].length));
  check('サイズ別：URL は ?site=3拠点&view=size のまま', /site=3拠点/.test(await search(p3)) && /view=size/.test(await search(p3)), await search(p3));
  const embed0 = t.log.embed, ms0 = await p3.evaluate(() => window.__threeSitesLoadMs);
  check('3拠点の読み込みで、拠点の画面を3つ開いた', embed0 === 3, embed0);

  const tSwitch = Date.now();
  await p3.click('#threeViewToggle button[data-three-view="site"]');
  await p3.waitForFunction(() => document.querySelectorAll('#table1 tr.site-block-row').length > 0, null, { timeout: 5000 });
  const switchMs = Date.now() - tSwitch;
  await p3.waitForTimeout(300);
  v = await viewToggle(p3);
  check('「拠点別」を押すと拠点別が選ばれ、URL は ?site=3拠点（view を付けない形）になる', v.active === 'site' && /site=3拠点/.test(await search(p3)) && !/view=/.test(await search(p3)), [v, await search(p3)]);
  check('拠点別への切り替えは読み直さない（拠点の画面を開き直さない・読み込みの時間も変わらない・見えない枠も作らない）',
    t.log.embed === embed0 && (await p3.evaluate(() => window.__threeSitesLoadMs)) === ms0 && (await p3.evaluate(() => document.querySelectorAll('#threeSitesFrames iframe').length)) === 0,
    { embed: t.log.embed, ms0, now: await p3.evaluate(() => window.__threeSitesLoadMs) });
  check('拠点別への切り替えはすぐ（3秒以内）', switchMs < 3000, switchMs);
  const site0 = await readAll(p3);

  // ② 並び
  ALL.forEach(id => {
    const rows = site0[id];
    const names = id === 'table1' ? ROWS1 : ROWS2;
    const n = names.length;
    const expTh = SITES.map(s => names.map(x => s + ' ' + x)).flat();
    const top = rows.slice(0, n), blk = rows.slice(n);
    check('拠点別：' + id + ' は 3拠点の合計のまとまり（' + n + '行）の下に いなべ・群馬・南丹 のまとまり（' + n + '行ずつ）',
      rows.length === n * 4 && top.every(r => !r.site && !r.block) && blk.every(r => r.block) && JSON.stringify(blk.map(r => r.site)) === JSON.stringify(SITES.map(s => Array(n).fill(s)).flat()),
      rows.map(r => r.site + ':' + r.th));
    check('拠点別：' + id + ' の拠点のまとまりの行の見出しは「いなべ M」…「南丹 合計」（どのまとまりも同じ並び）', JSON.stringify(blk.map(r => r.th)) === JSON.stringify(expTh), blk.map(r => r.th));
    check('拠点別：' + id + ' のまとまりの最初の行（3つ）にだけ太めの線（2px）', blk.filter(r => r.first).length === 3 && blk.every((r, i) => (i % n === 0) === r.first) && blk.filter(r => r.first).every(r => r.borderTop === '2px') && blk.filter(r => !r.first).every(r => r.borderTop !== '2px'), blk.map(r => r.borderTop));
    check('拠点別：' + id + ' の写した行に、拠点の画面の目印（data-…・id・入力欄・ボタン）が入っていない', blk.every(r => r.badAttrs.length === 0 && r.rowAttrs.length === 0), blk.filter(r => r.badAttrs.length || r.rowAttrs.length).map(r => r.th + ':' + r.badAttrs.concat(r.rowAttrs).join(',')));
    check('拠点別：' + id + ' の行の見出しは幅に入る（はみ出さない）', blk.every(r => !r.thOver), blk.filter(r => r.thOver).map(r => r.th));
  });
  check('拠点別：南丹の収穫予測・在庫予測（詳細も）の秀・優の行も残っていて「－」', ['table2', 'table2detail', 'table3', 'table3detail'].every(id => {
    const g = site0[id].filter(r => r.site === '南丹' && /^(秀|優)$/.test(r.label));
    return g.length === 2 && g.every(r => r.cells.filter((c, k) => k >= 2).every(c => c === '－' || c === ''));
  }));

  // ③ 数字
  ALL.forEach(id => {
    SITES.forEach(site => {
      const blk = site0[id].filter(r => r.block && r.site === site);
      const org = sitePages[site][id];
      const bad = blk.filter((r, i) => !org[i] || JSON.stringify(r.cells) !== JSON.stringify(org[i].cells)).map(r => r.th);
      check('拠点別：' + id + ' の ' + site + ' のまとまりの数字＝' + site + 'の画面の数字（' + blk.length + '行）', blk.length === org.length && bad.length === 0, bad);
    });
    const top = site0[id].filter(r => !r.site), sz = size0[id].filter(r => !r.site);
    const bad = top.filter((r, i) => JSON.stringify(r.cells) !== JSON.stringify(sz[i].cells) || r.cellCls.join('|') !== sz[i].cellCls.join('|')).map(r => r.th);
    check('拠点別：' + id + ' の3拠点の合計のまとまり＝サイズ別の3拠点の行（数字・色の印）', top.length === sz.length && bad.length === 0, bad);
  });
  check('拠点別：拠点のまとまりの手入力の青字（いなべ 11/3 の収穫見込）が写っている', site0.table2detail.some(r => r.site === 'いなべ' && r.cellCls.some(c => /harvest-manual/.test(c))));

  // ④ 色
  ALL.forEach(id => {
    const panel = PANEL[id];
    const blk = site0[id].filter(r => r.block);
    const bad = [];
    blk.forEach(r => {
      const exp = r.total ? SIZE[panel] : r.grade ? GRAY : LIGHT[panel];
      if (r.bgTh !== exp || r.bgDay !== exp || (r.bgFix !== null && r.bgFix !== exp) || (r.bgToday !== null && r.bgToday !== TODAY[panel])) bad.push({ th: r.th, exp, got: [r.bgTh, r.bgFix, r.bgDay, r.bgToday] });
    });
    const kinds = { size: blk.filter(r => !r.total && !r.grade).length, grade: blk.filter(r => r.grade).length, total: blk.filter(r => r.total).length };
    check('拠点別：' + id + '（' + panel + '）の拠点のまとまりの色（サイズの行 サイズ計と白の中間の薄い色・秀・優・2Lの内訳 #f4f4f2・拠点の合計 サイズ計の色・基準日の列は基準日の色）（' + JSON.stringify(kinds) + '）',
      bad.length === 0 && kinds.total === 3 && kinds.grade === (id === 'table1' ? 12 : 6) && kinds.size === 12, bad.slice(0, 3));
    const top = site0[id].filter(r => !r.site), sz = size0[id].filter(r => !r.site);
    // 在庫予測（本体・詳細）の M・L・2L・袋 だけは、拠点別では #f1f6ef、サイズ別では #e9f1e7（サイズ計の色）。ほかの行・ほかの表はサイズ別と同じ色
    const stockSize = r => panel === 'stock' && /(^| )size-row( |$)/.test(r.cls);
    check('拠点別：' + id + ' の3拠点の合計のまとまりの色＝サイズ別の3拠点の行の色' + (panel === 'stock' ? '（M・L・2L・袋 だけは拠点別 #f1f6ef・サイズ別 #e9f1e7）' : ''),
      top.length === sz.length && top.every((r, i) => stockSize(r)
        ? (r.bgTh === TOP_STOCK_SIZE && r.bgDay === TOP_STOCK_SIZE && (r.bgFix === null || r.bgFix === TOP_STOCK_SIZE) && sz[i].bgTh === SIZE.stock && sz[i].bgDay === SIZE.stock && (sz[i].bgFix === null || sz[i].bgFix === SIZE.stock) && r.bgToday === TODAY.stock && sz[i].bgToday === TODAY.stock)
        : (r.bgTh === sz[i].bgTh && r.bgDay === sz[i].bgDay && r.bgFix === sz[i].bgFix && r.bgToday === sz[i].bgToday))
      && (panel !== 'stock' || top.filter(stockSize).length === 4), top.map((r, i) => [r.th, r.bgDay, sz[i].bgDay]));
  });
  // 表の一番下の太い線：拠点別は南丹の合計の行、サイズ別は合計の下の南丹の行。それより上の行には下の太い線は無い
  ALL.forEach(id => {
    [['拠点別', site0[id]], ['サイズ別', size0[id]]].forEach(([view, rows]) => {
      const last = rows[rows.length - 1], thick = b => b === thickOf(id).width + ' ' + thickOf(id).color;
      const lastName = view === '拠点別' ? '南丹 合計' : '南丹';
      check(view + '：' + id + ' の一番下の行（' + last.th + '）の下にまとまりの間と同じ太い線（2px #b9a27a、在庫・出荷予定は #bfa085。見出し・左の列も）', last.th === lastName && last.borderBottom.every(thick) && rows.slice(0, -1).every(r => !r.borderBottom.some(thick)), [last.th, last.borderBottom.slice(0, 3)]);
    });
  });
  {
    // 在庫予測の緑・赤の字は、薄い色の行（拠点のまとまりのサイズの行）でもそのまま：同じ印のマスを ふつうの行（表に足した仮の行）に置いたときの字の色と同じ
    const normal = await p3.evaluate(() => { const o = {}; const tb = document.getElementById('table3').tBodies[0]; const tr = document.createElement('tr'); tb.appendChild(tr);
      ['pos', 'neg', 'pos no-harvest', 'neg no-harvest'].forEach(k => { const td = document.createElement('td'); td.className = k; tr.appendChild(td); o[k] = getComputedStyle(td).color; }); tr.remove(); return o; });
    const styles = ['table3', 'table3detail'].map(id => site0[id].filter(r => r.block && !r.total && !r.grade).map(r => r.textStyle).flat()).flat();
    const badText = styles.filter(x => { const [k, c] = x.split('|'); return normal[k] !== c; });
    check('拠点別：在庫予測の拠点のまとまりのサイズの行（薄い色）でも、プラスは緑・マイナスは赤の字のまま（収穫0の日の薄い緑・赤も。' + styles.length + 'マス）', styles.some(x => /^pos\|/.test(x)) && styles.some(x => /^neg\|/.test(x)) && normal.pos === rgb('#3f6b4c') && normal.neg === rgb('#b3402f') && badText.length === 0, badText.slice(0, 6).concat([normal]));
  }
  {
    const r = await rowIndex(p3, 'table1', 'M', '群馬');
    await cellLoc(p3, 'table1', r, 5).scrollIntoViewIfNeeded();
    await cellLoc(p3, 'table1', r, 5).click();
    const s = await p3.evaluate(r => { const td = document.getElementById('table1').tBodies[0].rows[r].cells[5]; return [getComputedStyle(td).backgroundColor, td.classList.contains('cell-selected')]; }, r);
    check('拠点別：拠点のまとまりのマスを選ぶと、選んだ色（#bfe0fb）が上に出る', s[1] && s[0] === SELECTED, s);
    await clearSel(p3);
  }
  {
    // 在庫予測の新しい薄い色の行（一番上の3拠点の M：#f1f6ef、「群馬 L」：#f8fbf7）でも、選んだ色が上に出る。緑字・赤字の色は変わらない
    for (const [label, site] of [['M', ''], ['L', '群馬']]) {
      const r = await rowIndex(p3, 'table3', label, site);
      await cellLoc(p3, 'table3', r, 5).scrollIntoViewIfNeeded();
      const before = await p3.evaluate(r => { const td = document.getElementById('table3').tBodies[0].rows[r].cells[5]; return [getComputedStyle(td).backgroundColor, getComputedStyle(td).color, td.className]; }, r);
      await cellLoc(p3, 'table3', r, 5).click();
      const s = await p3.evaluate(r => { const td = document.getElementById('table3').tBodies[0].rows[r].cells[5]; return [getComputedStyle(td).backgroundColor, td.classList.contains('cell-selected'), getComputedStyle(td).color]; }, r);
      const want = site ? LIGHT.stock : TOP_STOCK_SIZE;
      check('拠点別：在庫予測の「' + (site ? site + ' ' : '') + label + '」の行（' + (site ? '#f8fbf7' : '#f1f6ef') + '）のマスを選ぶと選んだ色が上に出て、字の色は変わらない', before[0] === want && s[1] && s[0] === SELECTED && s[2] === before[1], [before, s]);
      await clearSel(p3);
    }
  }

  // ⑤ 印・薄い色・コピー・数字を小さくする
  const siteMarks = await headMarks(p3);
  const expMarks = Array.from({ length: 19 }, (_, o) => o >= 9 ? 'MRP' : '');
  check('列の見出しの印：サイズ別と拠点別で同じ（南丹だけ 11/11〜 MRP へさかのぼる → その日は「MRP」、ほかは印なし）', JSON.stringify(sizeMarks) === JSON.stringify(siteMarks) && JSON.stringify(siteMarks) === JSON.stringify(expMarks), [sizeMarks, siteMarks]);
  {
    const rows = site0.table1;
    const nantan = rows.filter(r => r.site === '南丹');
    const okSize = nantan.filter(r => !r.grade).every(r => r.marks.every((m, k) => (k >= 2 + 9 && r.cells[k] !== '－' && r.cells[k] !== '') ? m === 'MRP' : m === ''));
    const anyMark = nantan.filter(r => !r.grade).every(r => r.marks.filter(m => m === 'MRP').length === 10);
    check('拠点別：南丹のまとまりのサイズの行（M・L・2L・袋）と合計の行の、さかのぼった日（11/11〜）のマスに「MRP」', okSize && anyMark, nantan.map(r => r.th + ':' + r.marks.join(',')));
    check('拠点別：南丹のまとまりの秀・優・2Lの内訳の行には印を出さない', nantan.filter(r => r.grade).every(r => r.marks.every(m => !m)), nantan.filter(r => r.grade).map(r => r.marks.join(',')));
    check('拠点別：いなべ・群馬のまとまり（さかのぼっていない）と、3拠点の合計のまとまりには印を出さない', rows.filter(r => r.site !== '南丹').every(r => r.marks.every(m => !m)));
    const after = await p3.evaluate(() => { const td = document.querySelector('#table1 tr.site-block-row td[data-plan-mark]'); return td ? getComputedStyle(td, '::after').content : null; });
    check('拠点別：印はマスの左上に小さく出る（::after）', after === '"MRP"', after);
    check('拠点別：薄い色（一部の拠点だけの合計）は3拠点の合計のまとまりだけ（数はサイズ別と同じ）', ALL.every(id => site0[id].filter(r => r.block).every(r => r.partial === 0)) && ALL.reduce((a, id) => a + site0[id].filter(r => !r.site).reduce((x, r) => x + r.partial, 0), 0) === ALL.reduce((a, id) => a + size0[id].filter(r => !r.site).reduce((x, r) => x + r.partial, 0), 0) && ALL.reduce((a, id) => a + size0[id].filter(r => !r.site).reduce((x, r) => x + r.partial, 0), 0) > 0);
    // コピー：印のあるマスと、その右のマスを選んでコピー → 印の文字は入らない
    const r = await rowIndex(p3, 'table1', 'M', '南丹');
    const c = 1 + 2 + 9; // th・製品在庫・生在庫のあとの 9日後
    await cellLoc(p3, 'table1', r, c).scrollIntoViewIfNeeded();
    await cellLoc(p3, 'table1', r, c).click();
    await cellLoc(p3, 'table1', r, c + 1).click({ modifiers: ['Shift'] });
    await setClip(p3, '');
    await pressCopy(p3);
    const clip = await readClip(p3);
    const exp = [await cellText(p3, 'table1', r, c), await cellText(p3, 'table1', r, c + 1)].map(expectedOf).join('\t');
    check('拠点別：印のあるマスをコピーしても、印の文字（MRP）は入らない（' + JSON.stringify(clip) + '）', clip === exp && !/MRP/.test(clip), [clip, exp]);
    await clearSel(p3);
  }
  {
    const r = await rowIndex(p3, 'table3', '袋', '群馬');
    await p3.evaluate(r => { document.getElementById('table3').tBodies[0].rows[r].cells[5].textContent = '123456789.9'; }, r);
    await p3.waitForTimeout(300);
    const fit = await p3.evaluate(r => document.getElementById('table3').tBodies[0].rows[r].cells[5].getAttribute('data-fit'), r);
    check('拠点別：数字が幅に入らないマスは、拠点のまとまりでも文字を小さく・整数にする処理が効く', fit === 'int' || fit === 'shrink', fit);
  }

  // ⑥ ボタン・二重に数える注意
  {
    await p3.click('#table1 .row-toggle[data-row-toggle="shuyu"]');
    await p3.waitForTimeout(150);
    let rs = await readTable(p3, 'table1');
    const hiddenShuyu = rs.filter(r => /^(秀|優)$/.test(r.label) && !r.visible).length;
    check('秀優のボタン：全部のまとまり（3拠点の合計・いなべ・群馬・南丹）の秀・優の行を隠す（8行）', hiddenShuyu === 8 && rs.filter(r => /^(秀|優)$/.test(r.label)).every(r => !r.visible), hiddenShuyu);
    await p3.click('#table1 .row-toggle[data-row-toggle="shuyu"]');
    await p3.click('#table1 .row-toggle[data-row-toggle="l2"]');
    await p3.waitForTimeout(150);
    rs = await readTable(p3, 'table1');
    check('2L・3Lのボタン：全部のまとまりの2Lの内訳（2L・3L）の行を隠す（8行）', rs.filter(r => /^内訳/.test(r.label)).length === 8 && rs.filter(r => /^内訳/.test(r.label)).every(r => !r.visible) && rs.filter(r => /^(秀|優)$/.test(r.label)).every(r => r.visible));
    await p3.click('#table1 .row-toggle[data-row-toggle="l2"]');
    await p3.waitForTimeout(150);
    check('秀優・2L・3Lを表示に戻すと全部の行が出る', (await readTable(p3, 'table1')).every(r => r.visible));
    await p3.click('.breakdown-toggle[data-breakdown-panel="1"]');
    await p3.waitForTimeout(150);
    rs = await readTable(p3, 'table1');
    const rs2 = await readTable(p3, 'table2');
    check('内訳を隠す（在庫・出荷予定）：拠点のまとまりを隠し、3拠点の合計のまとまり（9行）だけになる。ほかのパネルはそのまま', rs.filter(r => r.visible).length === 9 && rs.filter(r => r.visible).every(r => !r.site) && rs2.filter(r => r.visible).length === 28);
    await p3.click('.breakdown-toggle[data-breakdown-panel="1"]');
    await p3.waitForTimeout(150);
  }
  {
    const cases = [
      ['「いなべ 合計」と「群馬 M」→ 注意なし', [['合計', 'いなべ'], ['M', '群馬']], { total: false, grade: false, l2: false, site: false }],
      ['「いなべ 合計」と「いなべ M」→ 合計の注意', [['合計', 'いなべ'], ['M', 'いなべ']], { total: true, grade: false, l2: false, site: false }],
      ['3拠点の「合計」と「いなべ M」→ 合計の注意', [['合計', ''], ['M', 'いなべ']], { total: true, grade: false, l2: false, site: false }],
      ['「いなべ 合計」と3拠点の「M」→ 合計の注意', [['合計', 'いなべ'], ['M', '']], { total: true, grade: false, l2: false, site: false }],
      ['3拠点の「M」と「いなべ M」→ 拠点の内訳の注意', [['M', ''], ['M', 'いなべ']], { total: false, grade: false, l2: false, site: true }],
      ['「いなべ L」と「群馬 秀」→ 注意なし', [['L', 'いなべ'], ['秀', '群馬']], { total: false, grade: false, l2: false, site: false }],
      ['「いなべ L」と「いなべ 秀」→ 秀・優の注意', [['L', 'いなべ'], ['秀', 'いなべ']], { total: false, grade: true, l2: false, site: false }],
      ['3拠点の「L」と「南丹 優」→ 秀・優の注意', [['L', ''], ['優', '南丹']], { total: false, grade: true, l2: false, site: false }],
      ['「群馬 2L」と「いなべ 2L（内訳）」→ 注意なし', [['2L', '群馬'], ['内訳2L', 'いなべ']], { total: false, grade: false, l2: false, site: false }],
      ['「群馬 2L」と「群馬 3L（内訳）」→ 2L・3Lの注意', [['2L', '群馬'], ['内訳3L', '群馬']], { total: false, grade: false, l2: true, site: false }],
      ['「群馬 M」と「南丹 M」→ 注意なし', [['M', '群馬'], ['M', '南丹']], { total: false, grade: false, l2: false, site: false }],
    ];
    for (const [name, picks, exp] of cases) {
      const a = await aggOf(p3, picks);
      check('拠点別の二重に数える注意：' + name, a.total === exp.total && a.grade === exp.grade && a.l2 === exp.l2 && a.site === exp.site, a);
    }
    // 画面の帯でも：「いなべ 合計」と「群馬 M」→ 帯に注意なし。「いなべ M」を足す → 合計の注意
    const i1 = await rowIndex(p3, 'table1', '合計', 'いなべ'), i2 = await rowIndex(p3, 'table1', 'M', '群馬'), i3 = await rowIndex(p3, 'table1', 'M', 'いなべ');
    await cellLoc(p3, 'table1', i1, 4).scrollIntoViewIfNeeded();
    await cellLoc(p3, 'table1', i1, 4).click();
    await cellLoc(p3, 'table1', i2, 4).click({ modifiers: ['Control'] });
    const w1 = await p3.evaluate(() => getComputedStyle(document.getElementById('aggWarnTotal')).display);
    await cellLoc(p3, 'table1', i3, 4).click({ modifiers: ['Control'] });
    const w2 = await p3.evaluate(() => getComputedStyle(document.getElementById('aggWarnTotal')).display);
    check('拠点別の帯：「いなべ 合計」＋「群馬 M」は注意なし、「いなべ M」を足すと「合計の行を含むため」が出る', w1 === 'none' && w2 !== 'none', [w1, w2]);
    await clearSel(p3);
  }

  // サイズ別に戻す → 前のサイズ別とまったく同じ
  await p3.click('#threeViewToggle button[data-three-view="size"]');
  await p3.waitForTimeout(400);
  const size1 = await readAll(p3);
  const same = ALL.every(id => JSON.stringify(size1[id].map(r => [r.cls, r.th, r.cells, r.cellCls, r.marks, r.bgTh, r.bgDay])) === JSON.stringify(size0[id].map(r => [r.cls, r.th, r.cells, r.cellCls, r.marks, r.bgTh, r.bgDay])));
  check('サイズ別に戻すと、前のサイズ別と同じ（行・見出し・数字・印・色）。URL に view=size が付き、読み直さない', same && /view=size/.test(await search(p3)) && t.log.embed === embed0, await search(p3));
  {
    // サイズ別の二重に数える注意は今までどおり（行の名前だけで判断）
    const a = await aggOf(p3, [['M', 'いなべ'], ['合計', '群馬']]);
    const b = await aggOf(p3, [['L', '群馬'], ['秀', 'いなべ']]);
    check('サイズ別の二重に数える注意は今までどおり（「M」のいなべと「合計」の群馬 → 合計の注意、「L」の群馬と「秀」のいなべ → 秀・優の注意）', a.total && b.grade, [a, b]);
  }

  // 拠点の画面に戻ると片付く／3拠点のボタンを押すと、サイズ別を選んでいても拠点別で開く（いまはサイズ別のまま、いなべへ）
  await p3.click('#siteToggle button[data-site="いなべ"]');
  await waitSiteRender(p3);
  await p3.waitForTimeout(400);
  v = await viewToggle(p3);
  const back = await readAll(p3);
  check('いなべに戻ると、並びの切り替えは消え、URL から site・view が消える', v.hidden && !/site=|view=/.test(await search(p3)), [v, await search(p3)]);
  check('いなべに戻ると、拠点のまとまり・内訳の行は全部片付き、数字はいなべの画面と同じ', ALL.every(id => back[id].every(r => !r.site && !r.block) && JSON.stringify(back[id].map(r => r.cells)) === JSON.stringify(sitePages['いなべ'][id].map(r => r.cells))), ALL.map(id => back[id].length));
  const embed1 = t.log.embed;
  const ms1 = await p3.evaluate(() => window.__threeSitesLoadMs);
  await p3.click('#siteToggle button[data-site="3拠点"]');
  await waitThreeSites(p3, ms1);
  await p3.waitForTimeout(400);
  v = await viewToggle(p3);
  check('3拠点のボタンを押すと読み直し（拠点の画面を3つ開く）、前にサイズ別を選んでいても拠点別で開く。URL は ?site=3拠点（view なし）', t.log.embed === embed1 + 3 && v.active === 'site' && (await readTable(p3, 'table1')).filter(r => r.block).length === 27 && /site=3拠点/.test(await search(p3)) && !/view=/.test(await search(p3)), [t.log.embed, v, await search(p3)]);
  // 出荷量を変えると読み直す（拠点別のまま）
  const ms2 = await p3.evaluate(() => window.__threeSitesLoadMs);
  const embed2 = t.log.embed;
  await p3.click('#shipSourceToggle button[data-ship-source="revised"]');
  await waitThreeSites(p3, ms2);
  await p3.waitForTimeout(400);
  check('拠点別で出荷量を変えると読み直し、拠点別のまま。URL に ship=mrp（view は付かない）', t.log.embed === embed2 + 3 && (await readTable(p3, 'table1')).filter(r => r.block).length === 27 && /ship=mrp/.test(await search(p3)) && !/view=/.test(await search(p3)), [t.log.embed, await search(p3)]);
  // サイズ別で基準日を変えると読み直し、サイズ別のまま（view=size も残る）
  await p3.click('#threeViewToggle button[data-three-view="size"]');
  await p3.waitForTimeout(300);
  const ms3 = await p3.evaluate(() => window.__threeSitesLoadMs);
  const embed3 = t.log.embed;
  await p3.click('#nextDay');
  await waitThreeSites(p3, ms3);
  await p3.waitForTimeout(400);
  v = await viewToggle(p3);
  check('サイズ別で基準日を変えると読み直し、サイズ別のまま。URL に view=size が残る', t.log.embed === embed3 + 3 && v.active === 'size' && (await readTable(p3, 'table1')).every(r => !r.block) && /view=size/.test(await search(p3)), [t.log.embed, v, await search(p3)]);
  check('3拠点（サイズ別・拠点別）：エラーが出ない', t.log.errors.length === 0, t.log.errors);
  await p3.context().close();

  console.log('=== URL で開く ===');
  {
    const a0 = await setupPage(browser, '?site=' + encodeURIComponent('3拠点') + '&base=' + BASE_ISO);
    await waitThreeSites(a0.page);
    await a0.page.waitForTimeout(300);
    v = await viewToggle(a0.page);
    check('?site=3拠点（view なし）で開くと拠点別（読み込みは拠点の画面3つだけ）。URL に view は付かない', v.active === 'site' && (await readTable(a0.page, 'table1')).filter(r => r.block).length === 27 && a0.log.embed === 3 && !/view=/.test(await search(a0.page)), [v, a0.log.embed, await search(a0.page)]);
    await a0.page.context().close();
    const a = await setupPage(browser, '?site=' + encodeURIComponent('3拠点') + '&view=site&base=' + BASE_ISO);
    await waitThreeSites(a.page);
    await a.page.waitForTimeout(300);
    v = await viewToggle(a.page);
    const rs = await readTable(a.page, 'table1');
    check('?site=3拠点&view=site（今までのリンク）で開いても拠点別（読み込みは拠点の画面3つだけ）', v.active === 'site' && rs.filter(r => r.block).length === 27 && a.log.embed === 3, [v, a.log.embed]);
    const pure = await a.page.evaluate(() => {
      const r = window.__test.readViewStateFromSearch;
      return [r('?site=3%E6%8B%A0%E7%82%B9&view=site'), r('?site=3%E6%8B%A0%E7%82%B9'), r('?site=3%E6%8B%A0%E7%82%B9&view=xx'), r('?site=3%E6%8B%A0%E7%82%B9&view=size'), r('?site=%E3%81%84%E3%81%AA%E3%81%B9&view=size'), r('?view=size')].map(x => x.site + '/' + x.view);
    });
    check('URL の読み方：3拠点は view=size のときだけサイズ別。無い・view=site・おかしい値は拠点別。3拠点でないときは view=size でも使わない（拠点別のまま）', JSON.stringify(pure) === JSON.stringify(['3拠点/site', '3拠点/site', '3拠点/site', '3拠点/size', 'いなべ/site', 'いなべ/site']), pure);
    await a.page.context().close();
    const b = await setupPage(browser, '?site=' + encodeURIComponent('3拠点') + '&view=xx&base=' + BASE_ISO);
    await waitThreeSites(b.page);
    v = await viewToggle(b.page);
    check('?site=3拠点&view=xx（おかしい値）で開くと拠点別', v.active === 'site' && (await readTable(b.page, 'table1')).filter(r => r.block).length === 27, v);
    await b.page.context().close();
    // 読み込み中にサイズ別を押す → 読み終わったらサイズ別
    const d = await setupPage(browser, '?site=' + encodeURIComponent('3拠点') + '&base=' + BASE_ISO, { embedDelayMs: 3000 });
    await d.page.click('#threeViewToggle button[data-three-view="size"]');
    const loadingD = await d.page.evaluate(() => window.__threeSitesLoadMs == null);
    await waitThreeSites(d.page);
    await d.page.waitForTimeout(300);
    check('読み込み中に「サイズ別」を押すと、読み終わったときにサイズ別で出る（読み込みは1回）。URL に view=size', loadingD && (await readTable(d.page, 'table1')).every(r => !r.block) && (await readTable(d.page, 'table1')).some(r => r.site) && d.log.embed === 3 && /view=size/.test(await search(d.page)), [loadingD, d.log.embed]);
    await d.page.context().close();
    // 読み込み中に拠点別を押す → 読み終わったら拠点別
    const c = await setupPage(browser, '?site=' + encodeURIComponent('3拠点') + '&view=size&base=' + BASE_ISO, { embedDelayMs: 3000 });
    await c.page.click('#threeViewToggle button[data-three-view="site"]');
    const loading = await c.page.evaluate(() => window.__threeSitesLoadMs == null);
    await waitThreeSites(c.page);
    await c.page.waitForTimeout(300);
    check('読み込み中に「拠点別」を押すと、読み終わったときに拠点別で出る（読み込みは1回）', loading && (await readTable(c.page, 'table1')).filter(r => r.block).length === 27 && c.log.embed === 3, [loading, c.log.embed]);
    await c.page.context().close();
  }

  console.log('=== スマホ（390px）・PC（1280px）の幅 ===');
  for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
    const s = await setupPage(browser, '?site=' + encodeURIComponent('3拠点') + '&base=' + BASE_ISO + '&harvestDetail=open&stockDetail=open', { viewport: vp });
    await waitThreeSites(s.page);
    await s.page.waitForTimeout(500);
    const m = await s.page.evaluate(() => {
      const r = el => el.getBoundingClientRect();
      const vw = document.documentElement.clientWidth;
      const st = r(document.getElementById('siteToggle')), tv = r(document.getElementById('threeViewToggle'));
      const btns = [...document.querySelectorAll('#siteToggle button, #threeViewToggle button')].map(r);
      return { vw, sw: document.documentElement.scrollWidth, inside: [st, tv].concat(btns).every(x => x.left >= 0 && x.right <= vw + 0.5),
        btnOverflow: [...document.querySelectorAll('#siteToggle button, #threeViewToggle button')].some(b => b.scrollWidth > b.clientWidth + 1),
        thOver: [...document.querySelectorAll('tr.site-block-row th')].filter(th => th.scrollWidth > th.clientWidth + 1).map(th => th.textContent) };
    });
    check(vp.width + 'px：画面が横にはみ出さず、拠点の切り替え・並びの切り替えのボタンが画面の中に入る', m.sw <= m.vw && m.inside && !m.btnOverflow, m);
    check(vp.width + 'px：拠点のまとまりの行の見出し（「いなべ 合計」など）が幅に入る', m.thOver.length === 0, m.thOver);
    if (shotDir) await s.page.screenshot({ path: shotDir + '/by_site_' + vp.width + '.png', fullPage: false });
    await s.page.evaluate(() => window.scrollTo(0, document.getElementById('table3').getBoundingClientRect().top + window.scrollY - 200));
    await s.page.waitForTimeout(300);
    const st = await s.page.evaluate(() => {
      const h = document.querySelector('header').getBoundingClientRect(), bar = document.getElementById('hscrollBar').getBoundingClientRect();
      return { y: window.scrollY, headerTop: h.top, headerBottom: h.bottom, barTop: bar.top, viewVisible: document.getElementById('threeViewToggle').getBoundingClientRect().top >= 0 };
    });
    check(vp.width + 'px：下までスクロールしても、タイトル・切り替えのボタン（見出し）と横スクロールのバーが上に貼り付いたまま', st.y > 500 && Math.abs(st.headerTop) < 1 && Math.abs(st.barTop - st.headerBottom) < 2 && st.viewVisible, st);
    if (shotDir) await s.page.screenshot({ path: shotDir + '/by_site_' + vp.width + '_scrolled.png', fullPage: false });
    check(vp.width + 'px：エラーが出ない', s.log.errors.length === 0, s.log.errors);
    await s.page.context().close();
  }

  await browser.close();
  console.log(ngCount === 0 ? 'すべてOK (OK ' + okCount + ' / NG 0)' : 'NGあり (OK ' + okCount + ' / NG ' + ngCount + ')');
  process.exit(ngCount === 0 ? 0 : 1);
}
main().catch(e => { console.error(e); process.exit(1); });
