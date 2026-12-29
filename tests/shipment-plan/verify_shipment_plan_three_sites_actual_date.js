// 椎茸 日々の過不足確認シート（shiitake-shipment-plan.html）の「3拠点で実績日を変えたとき」の検証。
// 実際のスプレッドシート・GASには触れず、page.route() でCSVとGASの応答を実際のシートの形でまねる
// （モックは verify_shipment_plan_three_sites_by_site.js と同じ形）。「今日」＝2026-11-02、基準日＝2026-11-02。
// 拠点の画面（見えない枠）は、わざと 0.6 秒遅く開く（読み込み中に操作するため）。
// 確かめること（3拠点の拠点別・サイズ別）：
//  ① 実績日を変えても、在庫・出荷予定の表は消えず（「－」に戻らず）・文字の書き換えも無く・数字は前と同じ。さかのぼった印・選んだセルも残る。
//     読み込み中は収穫予測・在庫予測（と2つの詳細）が「－」で、見出しに「3拠点を読み込み中…」。
//     読み終わると、収穫予測・在庫予測は、その実績日で開き直した3拠点の画面と同じ数字
//  ② 実績日を続けて変えても、最後の実績日の数字が出る（古い結果が後から出て上書きしない）
//  ③ 読み込み中に並びを変えると、在庫・出荷予定はすぐ選んだ並びで出て、読み終わると5つの表とも選んだ並びで出る
//  ④⑤⑥ 基準日・出荷量を変えたとき（実績日と同時のときも）は、今までどおり全部出し直す
//  ⑦ 3拠点から拠点の画面に戻ったあとも、実績日で在庫・出荷予定を描き直さない
// 実行：dashboard フォルダを 8812 番で配信してから
//       node tests/shipment-plan/verify_shipment_plan_three_sites_actual_date.js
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

const HARVEST_IDS = ['table2', 'table2detail', 'table3', 'table3detail'];
const Q3 = (view, actual) => '?site=' + encodeURIComponent('3拠点') + (view === 'size' ? '&view=size' : '') + '&base=' + BASE_ISO + (actual ? '&actual=' + actual : '') + '&harvestDetail=open&stockDetail=open';

// その実績日で開き直した3拠点の画面の表（比べる元）
async function freshTables(browser, view, actual) {
  const s = await setupPage(browser, Q3(view, actual));
  await waitThreeSites(s.page);
  await s.page.waitForTimeout(300);
  const o = await readAll(s.page);
  o.period = await period(s.page);
  await s.page.context().close();
  return o;
}
async function period(page) { return page.evaluate(() => (document.querySelector('#table2 [data-harvest-actual-period]') || {}).textContent || ''); }
async function planMarks(page) { return page.evaluate(() => [...document.querySelector('#table1 thead tr:not(.weekday)').cells].map(th => (th.getAttribute('data-plan-mark') || '') + '/' + (th.title || ''))); }
// 在庫・出荷予定の表の文字の書き換え・「－」に戻ったか、収穫予測・在庫予測の読み込み中の見せ方を見張る
async function watchTables(page) {
  await page.evaluate(() => {
    const t1 = document.getElementById('table1');
    window.__w = { t1Text: 0, t1Dash: false, loading2: false, loading3: false, loadingBody: false };
    const firstDayDash = id => { const r = document.getElementById(id).tBodies[0].rows[0]; return !!r && [...r.cells].slice(-3).every(c => (c.querySelector('input') ? c.querySelector('input').placeholder : c.textContent).trim() === '－'); };
    window.__wMo1 = new MutationObserver(() => { window.__w.t1Text++; if (firstDayDash('table1')) window.__w.t1Dash = true; });
    window.__wMo1.observe(t1, { subtree: true, childList: true, characterData: true });
    window.__wMo2 = new MutationObserver(() => {
      const n2 = document.getElementById('table2SiteNote'), n3 = document.getElementById('table3SiteNote');
      if (!n2.hidden && n2.textContent.includes('3拠点を読み込み中')) window.__w.loading2 = true;
      if (!n3.hidden && n3.textContent.includes('3拠点を読み込み中')) window.__w.loading3 = true;
      if (['table2', 'table3', 'table2detail', 'table3detail'].every(firstDayDash)) window.__w.loadingBody = true;
    });
    window.__wMo2.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
  });
}
async function stopWatch(page) { return page.evaluate(() => { window.__wMo1.disconnect(); window.__wMo2.disconnect(); return window.__w; }); }
async function setActual(page, iso) {
  await page.evaluate(iso => { const i = document.getElementById('harvestRefDateInput'); i.value = iso; i.dispatchEvent(new Event('change', { bubbles: true })); }, iso);
}
async function selState(page) {
  return page.evaluate(() => ({ count: document.getElementById('aggCount').textContent, sel: [...document.querySelectorAll('td.cell-selected')].map(td => td.closest('table').id + ':' + td.closest('tr').rowIndex + ':' + td.cellIndex) }));
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function main() {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const A = '2026-10-28', B = '2026-10-25';
  for (const view of ['site', 'size']) {
    const V = view === 'site' ? '3拠点（拠点別）：' : '3拠点（サイズ別）：';
    console.log('=== ' + V + '実績日を変える ===');
    const expA = await freshTables(browser, view, A), expB = await freshTables(browser, view, B), exp0 = await freshTables(browser, view, null);
    check(V + '（前提）実績日が違うと、収穫予測・在庫予測の数字が違う（モックの確認）', !same(HARVEST_IDS.map(id => expA[id]), HARVEST_IDS.map(id => exp0[id])) && expA.period !== exp0.period, [exp0.period, expA.period]);
    check(V + '（前提）実績日が違っても、開き直した画面の在庫・出荷予定の表は同じ', same(expA.table1, exp0.table1) && same(expB.table1, exp0.table1));

    const s = await setupPage(browser, Q3(view, null), { embedDelayMs: 600 });
    const page = s.page;
    await waitThreeSites(page);
    await page.waitForTimeout(300);
    // 在庫・出荷予定のセルを2つ選ぶ（3拠点の合計の行と、拠点の行）
    await page.locator('#table1 tbody tr').nth(0).locator('td').nth(3).click();
    await page.locator('#table1 tbody tr[data-site-breakdown]').nth(1).locator('td').nth(4).click({ modifiers: ['Control'] });
    const sel0 = await selState(page);
    // 比べる元（選んだ後に取る。選んだ色の印も同じであること＝選んだままであることも比べる）
    const t1Before = await readTable(page, 'table1'), marksBefore = await planMarks(page);
    check(V + '在庫・出荷予定のセルを2つ選んだ', sel0.sel.length === 2 && sel0.count === '2', sel0);

    // ① 実績日を変える（‹ ではなく日付の欄に A を入れる）
    await watchTables(page);
    let prev = await page.evaluate(() => window.__threeSitesLoadMs = -1);
    await setActual(page, A);
    await waitThreeSites(page, prev);
    await page.waitForTimeout(300);
    let w = await stopWatch(page);
    let now = await readAll(page);
    check(V + '実績日を変えても、在庫・出荷予定の表は消えず（「－」に戻らず）、文字の書き換えも無い', w.t1Text === 0 && !w.t1Dash, w);
    check(V + '読み直した後も、在庫・出荷予定の数字は前と同じ', same(now.table1, t1Before));
    check(V + '在庫・出荷予定の見出しの、さかのぼった印（と title）は前と同じ', same(await planMarks(page), marksBefore));
    const sel1 = await selState(page);
    check(V + '選んだ在庫・出荷予定のセルは選ばれたまま（帯の個数も同じ）', same(sel1, sel0), [sel0, sel1]);
    check(V + '読み込み中は、収穫予測・在庫予測（と2つの詳細）が「－」になり、見出しに「3拠点を読み込み中…」が出る', w.loadingBody && w.loading2 && w.loading3, w);
    check(V + '収穫予測・在庫予測（と2つの詳細）は、実績日 ' + A + ' で開き直した3拠点の画面と同じ数字', HARVEST_IDS.every(id => same(now[id], expA[id])) && (await period(page)) === expA.period,
      HARVEST_IDS.filter(id => !same(now[id], expA[id])));
    check(V + '読み込み中の注意は消える・出し直しは収穫予測・在庫予測だけ（在庫・出荷予定は読み直した結果で上書きしない）',
      await page.evaluate(() => document.getElementById('table2SiteNote').hidden && document.getElementById('table3SiteNote').hidden && window.__threeSitesLastRunMode === 'harvest'));
    check(V + 'URL に actual=' + A + ' が付く', decodeURIComponent(page.url()).includes('actual=' + A), page.url());

    // ② 実績日を続けて変える（A → 前の日 → B）。古い結果が後から出て上書きしない
    await watchTables(page);
    prev = await page.evaluate(() => window.__threeSitesLoadMs = -2);
    await page.click('#harvestPrevDay');
    await page.waitForTimeout(250);
    await setActual(page, B);
    await waitThreeSites(page, prev);
    await page.waitForTimeout(2500); // 古い読み込みが残っていても、出てくるまで待つ
    w = await stopWatch(page);
    now = await readAll(page);
    check(V + '続けて変えても、在庫・出荷予定の表は消えず・同じ数字', w.t1Text === 0 && !w.t1Dash && same(now.table1, t1Before), w);
    check(V + '続けて変えたときは、最後の実績日（' + B + '）の数字が出る（古い結果で上書きされない）', HARVEST_IDS.every(id => same(now[id], expB[id])) && (await period(page)) === expB.period && decodeURIComponent(page.url()).includes('actual=' + B),
      HARVEST_IDS.filter(id => !same(now[id], expB[id])));
    check(V + '続けて変えても、選んだ在庫・出荷予定のセルは選ばれたまま', same(await selState(page), sel0));

    // ③ 読み込み中に並びを変える → 読み終わったら、選んだ並びで、新しい実績日の数字
    const other = view === 'site' ? 'size' : 'site';
    const expOther = await freshTables(browser, other, A);
    prev = await page.evaluate(() => window.__threeSitesLoadMs = -3);
    await setActual(page, A);
    await page.waitForTimeout(150);
    await page.click('#threeViewToggle button[data-three-view="' + other + '"]');
    await page.waitForTimeout(100);
    const mid = await page.evaluate(() => ({ t1rows: document.getElementById('table1').tBodies[0].rows.length, note2: document.getElementById('table2SiteNote').textContent }));
    check(V + '読み込み中に並びを変えると、在庫・出荷予定はすぐ選んだ並びで出て、収穫予測・在庫予測は読み込み中のまま',
      mid.t1rows === expOther.table1.length && mid.note2.includes('3拠点を読み込み中'), mid);
    await waitThreeSites(page, prev);
    await page.waitForTimeout(300);
    now = await readAll(page);
    check(V + '読み終わると、5つの表とも選んだ並び・実績日 ' + A + ' で開き直した画面と同じ', ['table1'].concat(HARVEST_IDS).every(id => same(now[id], expOther[id])),
      ['table1'].concat(HARVEST_IDS).filter(id => !same(now[id], expOther[id])));
    await page.click('#threeViewToggle button[data-three-view="' + view + '"]');
    await page.waitForTimeout(300);

    // ④ 基準日を変えたときは、今までどおり全部（在庫・出荷予定も）出し直す
    await watchTables(page);
    prev = await page.evaluate(() => window.__threeSitesLoadMs = -4);
    await page.click('#prevDay');
    await waitThreeSites(page, prev);
    w = await stopWatch(page);
    check(V + '基準日を変えたときは、今までどおり在庫・出荷予定も「－」に戻してから全部出し直す', w.t1Dash && await page.evaluate(() => window.__threeSitesLastRunMode === 'full'), w);
    // ⑤ 出荷量を変えたときも、今までどおり全部出し直す
    await watchTables(page);
    prev = await page.evaluate(() => window.__threeSitesLoadMs = -5);
    await page.click('#shipSourceToggle button[data-ship-source="revised"]');
    await waitThreeSites(page, prev);
    w = await stopWatch(page);
    check(V + '出荷量を変えたときも、今までどおり全部出し直す', w.t1Dash && await page.evaluate(() => window.__threeSitesLastRunMode === 'full'), w);
    // ⑥ 実績日を変えた直後に基準日を変えたとき（同じ時にまとめられる）は、全部出し直す
    await watchTables(page);
    prev = await page.evaluate(() => window.__threeSitesLoadMs = -6);
    await page.evaluate(() => { const i = document.getElementById('harvestRefDateInput'); i.value = '2026-10-20'; i.dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('prevDay').click(); });
    await waitThreeSites(page, prev);
    w = await stopWatch(page);
    check(V + '実績日と基準日を同時に変えたときは、全部出し直す', w.t1Dash && await page.evaluate(() => window.__threeSitesLastRunMode === 'full'), w);
    check(V + 'エラーが出ない', s.log.errors.length === 0, s.log.errors);
    await page.context().close();
  }
  // ⑦ 拠点の画面に戻ったあとも、拠点の画面の動き（実績日で在庫・出荷予定を描き直さない）のまま
  {
    const s = await setupPage(browser, Q3('site', null));
    await waitThreeSites(s.page);
    await s.page.click('#siteToggle button[data-site="いなべ"]');
    await waitSiteRender(s.page);
    await s.page.waitForTimeout(500);
    const before = await readTable(s.page, 'table1');
    await watchTables(s.page);
    await s.page.click('#harvestPrevDay');
    await s.page.waitForTimeout(2500);
    const w = await stopWatch(s.page);
    check('3拠点 → いなべ に戻したあと：実績日を変えても在庫・出荷予定の表は変わらない', w.t1Text === 0 && same(await readTable(s.page, 'table1'), before), w);
    check('3拠点 → いなべ：エラーが出ない', s.log.errors.length === 0, s.log.errors);
    await s.page.context().close();
  }
  await browser.close();
  console.log(ngCount === 0 ? 'すべてOK (OK ' + okCount + ' / NG 0)' : 'NGあり (OK ' + okCount + ' / NG ' + ngCount + ')');
  process.exit(ngCount === 0 ? 0 : 1);
}
main().catch(e => { console.error(e); process.exit(1); });
