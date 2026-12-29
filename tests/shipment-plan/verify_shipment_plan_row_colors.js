// 椎茸 日々の過不足確認シート（shiitake-shipment-plan.html）の「表の行の背景色」の検証。
// 実際のスプレッドシート・GASには触れず、page.route() でCSVとGASの応答を実際のシートの形でまねる
// （モックは verify_shipment_plan_cell_copy.js と同じ形。いなべの出荷予定を多くして、在庫予測にマイナスを出す）。
// 「今日」＝2026-11-02、基準日＝2026-11-02。拠点の画面（いなべ）と3拠点の画面（サイズ別。?site=3拠点&view=size）で、5つの表（本体3つ・詳細2つ）を見る。
// （3拠点の拠点別の並びの色は verify_shipment_plan_three_sites_by_site.js で見る）
// 確かめること（行の種類ごとの背景色。左の固定の列＝サイズの見出し・在庫や実績・比率の列も同じ色）：
//  ① 全体計（合計の行）：在庫・出荷予定 #f6e9dd（オレンジ系。以前は黄色系の #f3ead4）／収穫予測 #f3e6c4／在庫予測 #dfeadd
//  ② サイズ計（M・L・2L・袋）：3拠点の画面（3拠点の合計の行）は #faf0e8／#f8eed6／#e9f1e7。
//     拠点の画面（いなべ）は、その色と白の中間の薄い色 #fdf8f4／#fcf7eb、在庫予測はもっと薄い #f8fbf7（文字の色・太さは変わらない）。3拠点からいなべに戻ると薄い色に戻る
//  ③ 秀・優・2Lの内訳（2L・3L）の行（3拠点の画面では3拠点の合計の行）：3つのパネルとも同じ、少し濃いグレー #e8e8e2
//  ③' 3拠点の画面の、秀・優・2Lの内訳の下の拠点の行：3つのパネルとも同じ、薄いグレー #f4f4f2
//  ④ 拠点の行（サイズ計の下のいなべ・群馬・南丹）：白 #ffffff（拠点の見出し・左の2列・日の列も）
//  ④' 全体計（合計の行）の下のいなべ・群馬・南丹（各拠点の合計。表の最後の3行）：拠点の画面の M・L・2L・袋 と同じ薄い色 #fdf8f4／#fcf7eb／#f8fbf7
//  ⑤ 基準日の列の強調・選んだセルの色（#bfe0fb が背景色より上に出る）・「2拠点」の薄い字・在庫予測のプラスの緑字・マイナスの赤字は変わらない
// SHOT_DIR を指定すると、PC（1280px）とスマホ（390px）の幅の画面の写しをそこに保存する。
// 実行：dashboard フォルダを 8812 番で配信してから
//       node tests/shipment-plan/verify_shipment_plan_row_colors.js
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
  const log = { csv: {}, gasGet: [], gasPost: 0, errors: [] };
  page.on('pageerror', e => log.errors.push(e.message));
  // ページの GAS の URL をテスト用に差し替える（拠点の画面の iframe にも効く）
  await page.route(/shiitake-shipment-plan[.]html/, async route => {
    const url = decodeURIComponent(route.request().url());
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
// 在庫・出荷予定（sched）はオレンジ系（収穫予測の黄色系と見分けるため。以前は #f3ead4・#f8f1e2・#fcf8f1・#fbecc2）
const TOTAL = { sched: rgb('#f6e9dd'), harvest: rgb('#f3e6c4'), stock: rgb('#dfeadd') };
const SIZE = { sched: rgb('#faf0e8'), harvest: rgb('#f8eed6'), stock: rgb('#e9f1e7') };
// 拠点の画面の M・L・2L・袋 の行：サイズ計の色と白の中間の薄い色
const LIGHT = { sched: rgb('#fdf8f4'), harvest: rgb('#fcf7eb'), stock: rgb('#f8fbf7') };
const GRAY = rgb('#f4f4f2');
const SHUYU = rgb('#e8e8e2');   // 秀・優・2Lの内訳の行（拠点の画面・3拠点の合計の行）
// 拠点の行（サイズ計・全体計の下）：白。th＝サイズの見出し、fix＝左の2列、td＝日の列、lastTd＝表の最後の行（合計の下の南丹）
const WHITE = rgb('#ffffff');
const SITE_ROW = {
  sched:   { th: WHITE, fix: WHITE, td: WHITE, lastTd: WHITE },
  harvest: { th: WHITE, fix: WHITE, td: WHITE, lastTd: WHITE },
  stock:   { th: WHITE, fix: WHITE, td: WHITE, lastTd: WHITE },
};
const SELECTED = 'rgb(191, 224, 251)';
const TODAY = { sched: rgb('#fdead9'), harvest: rgb('#fbecc2'), stock: rgb('#e3ede2') };

// 表の行ごとに、行の種類と、サイズの見出し・左の2列・基準日の列・日の列の背景色を読む
async function readRows(page, id) {
  return page.evaluate(id => {
    const t = document.getElementById(id);
    let parent = null;
    return [...t.tBodies[0].rows].map((tr, i, all) => {
      const site = tr.getAttribute('data-site-breakdown');
      const text = tr.querySelector('th').textContent.trim(), m = text.match(/^(合計|2L|秀|優|袋|M|L)/);
      const label = tr.dataset.rowLabel || (m ? m[1] : text);
      if (!site) parent = { label, grade: tr.classList.contains('grade-row'), total: /^合計/.test(label) };
      const bg = el => el ? getComputedStyle(el).backgroundColor : null;
      const cells = [...tr.cells];
      const day = cells.find(c => c.tagName === 'TD' && !c.classList.contains('today-col') && !c.classList.contains('fix-col-2') && !c.classList.contains('fix-col-3'));
      return {
        i, label, site, parent: Object.assign({}, parent), last: i === all.length - 1, visible: tr.getClientRects().length > 0,
        th: bg(cells[0]), fix2: bg(cells.find(c => c.classList.contains('fix-col-2'))), fix3: bg(cells.find(c => c.classList.contains('fix-col-3'))),
        today: bg(cells.find(c => c.classList.contains('today-col'))), day: bg(day),
      };
    });
  }, id);
}
function kindOf(r) {
  if (r.site) return r.parent.grade ? 'gray' : r.parent.total ? 'sitetotal' : 'site';
  if (r.parent.total) return 'total';
  return r.parent.grade ? 'shuyu' : 'size';
}
function expectOf(r, panel, screen) {
  const k = kindOf(r);
  if (k === 'total') return { th: TOTAL[panel], fix: TOTAL[panel], day: TOTAL[panel] };
  if (k === 'size') { const c = screen === '3拠点' ? SIZE[panel] : LIGHT[panel]; return { th: c, fix: c, day: c }; }
  if (k === 'gray') return { th: GRAY, fix: GRAY, day: GRAY };
  if (k === 'shuyu') return { th: SHUYU, fix: SHUYU, day: SHUYU };
  if (k === 'sitetotal') return { th: LIGHT[panel], fix: LIGHT[panel], day: LIGHT[panel] };
  const s = SITE_ROW[panel];
  return { th: s.th, fix: r.last ? s.lastTd : s.fix, day: r.last ? s.lastTd : s.td };
}
async function checkTables(page, screen, ids) {
  const seen = {};
  for (const id of ids) {
    const panel = PANEL[id];
    const rows = await readRows(page, id);
    const bad = [];
    rows.forEach(r => {
      const e = expectOf(r, panel, screen), k = kindOf(r);
      (seen[id + ':' + k] = seen[id + ':' + k] || []).push(r.site ? r.parent.label + '/' + r.site : r.label);
      const got = { th: r.th, fix2: r.fix2, fix3: r.fix3, day: r.day, today: r.today };
      const ok = r.th === e.th && r.fix2 === e.fix && r.fix3 === e.fix && r.day === e.day && (r.today === null || r.today === TODAY[panel]);   // 合計の行は基準日のマスが無い表がある
      if (!ok) bad.push({ row: r.site ? r.parent.label + '/' + r.site : r.label, kind: k, got, expect: Object.assign({ today: TODAY[panel] }, e) });
    });
    // 薄いグレーの行（秀・優・2Lの内訳の下の拠点の行）は3拠点の画面だけにある
    const kinds = ['total', 'size', 'shuyu'].concat(screen === '3拠点' ? ['gray', 'site', 'sitetotal'] : []);
    const counts = kinds.map(k => k + ' ' + (seen[id + ':' + k] || []).length).join('・');
    check(screen + '：' + id + '（' + panel + '）の行の色（' + counts + '）', bad.length === 0 && kinds.every(k => (seen[id + ':' + k] || []).length > 0), bad.slice(0, 4));
  }
  return seen;
}

async function main() {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const shotDir = process.env.SHOT_DIR;
  const ALL = ['table1', 'table2', 'table2detail', 'table3', 'table3detail'];

  console.log('=== 拠点別の画面（いなべ） ===');
  const { page, log } = await setupPage(browser, '?site=' + encodeURIComponent('いなべ') + '&base=' + BASE_ISO + '&harvestDetail=open&stockDetail=open');
  await waitSiteRender(page);
  await page.waitForTimeout(300);
  const seen1 = await checkTables(page, 'いなべ', ALL);
  check('いなべ：在庫・出荷予定の濃いグレー（#e8e8e2）の行は 秀・優・内訳2L・内訳3L', (seen1['table1:shuyu'] || []).join('・') === '秀・優・内訳2L・内訳3L', seen1['table1:shuyu']);
  check('いなべ：収穫予測・在庫予測（詳細も）の濃いグレーの行は 秀・優、薄いグレー（#f4f4f2）の行は どの表にも無い', ['table2', 'table2detail', 'table3', 'table3detail'].every(id => (seen1[id + ':shuyu'] || []).join('・') === '秀・優') && ALL.every(id => !(seen1[id + ':gray'] || []).length), ALL.map(id => seen1[id + ':shuyu']));
  check('いなべ：サイズ計は M・L・2L・袋', ALL.every(id => (seen1[id + ':size'] || []).join('・') === 'M・L・2L・袋'), ALL.map(id => seen1[id + ':size']));
  const neg = await page.evaluate(() => { const td = document.querySelector('#table3 tbody td.neg'); return td ? [getComputedStyle(td).color, getComputedStyle(document.documentElement).getPropertyValue('--red').trim()] : null; });
  check('いなべ：在庫予測のマイナスは赤字のまま', !!neg && neg[0] === rgb(neg[1]), neg);
  const pos = await page.evaluate(() => { const td = document.querySelector('#table3 tbody tr.size-row td.pos'); return td ? [getComputedStyle(td).color, getComputedStyle(document.documentElement).getPropertyValue('--green').trim()] : null; });
  check('いなべ：在庫予測の M・L・2L・袋 の行（薄い色）のプラスは緑字のまま', !!pos && pos[0] === rgb(pos[1]), pos);
  const negSize = await page.evaluate(() => { const td = document.querySelector('#table3 tbody tr.size-row td.neg'); return td ? [getComputedStyle(td).color, getComputedStyle(document.documentElement).getPropertyValue('--red').trim()] : null; });
  check('いなべ：在庫予測の M・L・2L・袋 の行（薄い色）のマイナスは赤字のまま', !!negSize && negSize[0] === rgb(negSize[1]), negSize);
  // 薄い色にしたのは背景だけ：文字の色・太さは、サイズ計の色のとき（3拠点の画面の印を付けたとき）と同じ
  const styleOf = () => page.evaluate(ids => ids.map(id => [...document.querySelectorAll('#' + id + ' tbody tr.size-row')].map(tr => [...tr.cells].map(c => { const st = getComputedStyle(c); const i = c.querySelector('input'); return [st.color, st.fontWeight, st.backgroundColor, i ? [getComputedStyle(i).backgroundColor, getComputedStyle(i).color, getComputedStyle(i).borderColor].join('/') : ''].join('|'); }))).flat(2), ALL);
  const light = await styleOf();
  await page.evaluate(() => document.body.classList.add('three-sites-view'));
  const dark = await styleOf();
  await page.evaluate(() => document.body.classList.remove('three-sites-view'));
  const sameText = light.length > 0 && light.every((x, i) => { const a = x.split('|'), b = dark[i].split('|'); return a[0] === b[0] && a[1] === b[1] && a[3] === b[3]; });
  const bgChanged = light.filter((x, i) => x.split('|')[2] !== dark[i].split('|')[2]).length;
  check('いなべ：M・L・2L・袋 の行は背景だけが薄い色で、文字の色・太さ・入力欄の見た目はサイズ計の色のときと同じ（' + light.length + 'マス）', sameText && bgChanged > 0, light.filter((x, i) => x !== dark[i]).slice(0, 3).concat(dark.slice(0, 1)));
  const lastLine = await page.evaluate(ids => ids.map(id => { const t = document.getElementById(id).tBodies[0]; return getComputedStyle(t.rows[t.rows.length - 1].cells[1]).borderBottomWidth; }), ALL);
  check('いなべ：表の一番下（合計の行）の下には太い線を引かない（今までどおり）', lastLine.every(w => w !== '2px'), lastLine);
  // 選んだセルの色が上に出る（サイズ計・グレー・全体計・基準日の列）
  const picks = [['table1', 0, 5], ['table1', 2, 5], ['table1', 5, 5], ['table1', 0, 3], ['table3', 2, 4], ['table2', 6, 5], ['table3detail', 0, 5]];
  for (const [id, r, c] of picks) {
    await page.evaluate(() => window.__test.clearCellSelection());
    await cellLoc(page, id, r, c).scrollIntoViewIfNeeded();
    await cellLoc(page, id, r, c).click();
    const s = await page.evaluate(([id, r, c]) => { const td = document.getElementById(id).tBodies[0].rows[r].cells[c]; return [getComputedStyle(td).backgroundColor, td.classList.contains('cell-selected'), td.closest('tr').querySelector('th').textContent.trim(), td.classList.contains('today-col')]; }, [id, r, c]);
    check('いなべ：選んだセルは選んだ色が上に出る（' + id + ' の ' + s[2] + (s[3] ? '・基準日' : '') + '）', s[1] && s[0] === SELECTED, s);
  }
  await page.evaluate(() => window.__test.clearCellSelection());
  check('いなべ：選びを解いたら行の色に戻る（秀の行は濃いグレー）', (await page.evaluate(() => getComputedStyle(document.getElementById('table1').tBodies[0].rows[2].cells[5]).backgroundColor)) === SHUYU);
  if (shotDir) {
    await page.screenshot({ path: shotDir + '/site_pc.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: shotDir + '/site_sp.png', fullPage: true });
  }
  check('いなべ：エラーが出ない', log.errors.length === 0, log.errors);
  await page.context().close();

  console.log('=== 3拠点の画面 ===');
  const t = await setupPage(browser, '?site=' + encodeURIComponent('3拠点') + '&view=size&base=' + BASE_ISO + '&harvestDetail=open&stockDetail=open');
  const p3 = t.page;
  await p3.waitForFunction(() => window.__threeSitesLoadMs != null && !document.querySelector('#threeSitesFrames iframe'), null, { timeout: 120000 });
  await p3.waitForTimeout(300);
  const seen3 = await checkTables(p3, '3拠点', ALL);
  check('3拠点：在庫・出荷予定の濃いグレー（#e8e8e2）の行は 秀・優・内訳2L・内訳3L の3拠点の合計の行だけ（拠点の画面と同じ色）', (seen3['table1:shuyu'] || []).join('・') === '秀・優・内訳2L・内訳3L', seen3['table1:shuyu']);
  check('3拠点：収穫予測・在庫予測（詳細も）の濃いグレーの行は 秀・優の3拠点の合計の行だけ', ['table2', 'table2detail', 'table3', 'table3detail'].every(id => (seen3[id + ':shuyu'] || []).join('・') === '秀・優'), ['table2', 'table2detail', 'table3', 'table3detail'].map(id => seen3[id + ':shuyu']));
  check('3拠点：在庫・出荷予定の薄いグレーの行は 秀・優・内訳2L・内訳3L の下の拠点の行（3×4＝12行）', (seen3['table1:gray'] || []).join('・') === '秀/いなべ・秀/群馬・秀/南丹・優/いなべ・優/群馬・優/南丹・内訳2L/いなべ・内訳2L/群馬・内訳2L/南丹・内訳3L/いなべ・内訳3L/群馬・内訳3L/南丹', seen3['table1:gray']);
  check('3拠点：収穫予測・在庫予測の薄いグレーの行は 秀・優の下の拠点の行（6行）', ['table2', 'table3'].every(id => (seen3[id + ':gray'] || []).join('・') === '秀/いなべ・秀/群馬・秀/南丹・優/いなべ・優/群馬・優/南丹'), ['table2', 'table3'].map(id => seen3[id + ':gray']));
  check('3拠点：白の拠点の行は M・L・2L・袋 の下の12行', ['table1', 'table2', 'table3'].every(id => (seen3[id + ':site'] || []).length === 12), ['table1', 'table2', 'table3'].map(id => (seen3[id + ':site'] || []).length));
  check('3拠点：薄い色の拠点の行は 合計の下の いなべ・群馬・南丹 の3行（5つの表とも）', ['table1', 'table2', 'table2detail', 'table3', 'table3detail'].every(id => (seen3[id + ':sitetotal'] || []).join('・') === '合計/いなべ・合計/群馬・合計/南丹'), ['table1', 'table2', 'table2detail', 'table3', 'table3detail'].map(id => seen3[id + ':sitetotal']));
  const gradeSite = await p3.evaluate(() => [...document.querySelectorAll('#table1 tr.grade-site-row')].map(tr => tr.dataset.rowLabel + '/' + tr.dataset.siteBreakdown));
  check('3拠点：薄いグレーの拠点の行（行の印 grade-site-row）は秀・優・内訳の下だけ', gradeSite.length === 12 && gradeSite.every(s => /^(秀|優|内訳2L|内訳3L)\//.test(s)), gradeSite);
  const partial = await p3.evaluate(() => { const td = document.querySelector('#table2 td.partial-sum, #table1 td.partial-sum'); return td ? getComputedStyle(td).color : null; });
  check('3拠点：一部の拠点だけの合計の薄い字の色は変わらない（#b3a98f）', partial === rgb('#b3a98f'), partial);
  // 選んだ色：グレーの拠点の行・サイズ計・拠点の行
  const gIdx = await p3.evaluate(() => [...document.getElementById('table1').tBodies[0].rows].findIndex(tr => tr.classList.contains('grade-site-row')));
  for (const [id, r, c] of [['table1', gIdx, 5], ['table1', 0, 5], ['table1', 1, 5], ['table3', 1, 4]]) {
    await p3.evaluate(() => window.__test.clearCellSelection());
    await cellLoc(p3, id, r, c).scrollIntoViewIfNeeded();
    await cellLoc(p3, id, r, c).click();
    const s = await p3.evaluate(([id, r, c]) => { const td = document.getElementById(id).tBodies[0].rows[r].cells[c]; const tr = td.closest('tr'); return [getComputedStyle(td).backgroundColor, (tr.dataset.rowLabel || '') + '/' + (tr.dataset.siteBreakdown || tr.querySelector('th').textContent.trim())]; }, [id, r, c]);
    check('3拠点：選んだセルは選んだ色が上に出る（' + id + ' ' + s[1] + '）', s[0] === SELECTED, s);
  }
  await p3.evaluate(() => window.__test.clearCellSelection());
  // 内訳を隠しても、サイズ計・全体計・グレーの色はそのまま
  await p3.click('.breakdown-toggle[data-breakdown-panel="1"]');
  const hidden = await readRows(p3, 'table1');
  check('3拠点：内訳を隠しても、見えている行の色は同じ', hidden.filter(r => r.visible).every(r => { const e = expectOf(r, 'sched', '3拠点'); return r.th === e.th && r.day === e.day; }) && hidden.filter(r => r.visible).length === 9);
  await p3.click('.breakdown-toggle[data-breakdown-panel="1"]');
  if (shotDir) {
    await p3.screenshot({ path: shotDir + '/three_pc.png', fullPage: true });
    await p3.setViewportSize({ width: 390, height: 844 });
    await p3.waitForTimeout(400);
    await p3.screenshot({ path: shotDir + '/three_sp.png', fullPage: true });
  }
  // 3拠点からいなべに戻ると、M・L・2L・袋 の行は薄い色に戻る（3拠点の合計の行の色が残らない）
  if (shotDir) await p3.setViewportSize({ width: 1280, height: 900 });
  await p3.click('#siteToggle button[data-site="いなべ"]');
  await waitSiteRender(p3);
  await p3.waitForTimeout(300);
  await checkTables(p3, 'いなべ（3拠点から戻った）', ALL);
  check('3拠点：エラーが出ない', t.log.errors.length === 0, t.log.errors);
  await p3.context().close();

  await browser.close();
  console.log(ngCount === 0 ? 'すべてOK (OK ' + okCount + ' / NG 0)' : 'NGあり (OK ' + okCount + ' / NG ' + ngCount + ')');
  process.exit(ngCount === 0 ? 0 : 1);
}
main().catch(e => { console.error(e); process.exit(1); });
