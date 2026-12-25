// 椎茸 日々の過不足確認シート（shiitake-shipment-plan.html）の「選んだセルのコピー」の検証。
// 実際のスプレッドシート・GASには触れず、page.route() でCSVとGASの応答を実際のシートの形でまねる
// （モックは verify_shipment_plan_three_sites.js と同じ形。いなべの出荷予定だけ多くして、在庫予測にマイナスを出す。
// いなべには保存済みの収穫比率 M15・L55・2L10・袋20 と、11/3 の収穫見込 300kg がある）。
// 「今日」＝2026-11-02、基準日＝2026-11-02。クリップボードは Playwright の権限（clipboard-read/write）で読む。
// 確かめること：
//  ① Ctrl+C で、選んだ範囲を「行は改行・列はタブ」の文字（TSV）にしてコピーする。見出し（日付・サイズ）は入れない
//  ② 数字はカンマを外す・マイナスはそのまま・比率は「%」付き・「－」は空欄・「2拠点」などの印は入れない
//  ③ 入力欄のセル（収穫比率・収穫見込の手入力）は入力欄の値
//  ④ 四角でない選び方は、選んだセルを含む一番小さい四角にして、選ばれていないセルは空欄
//  ⑤ 帯の「コピー」ボタンでもコピーでき、「コピーしました（◯行×◯列）」が2秒ほど出る。できなかったら「コピーできませんでした」
//  ⑥ 入力欄にカーソルがあるときの Ctrl+C は、ふつうのコピー（入力欄の文字）のまま
//  ⑦ 3拠点の画面：内訳の行を含めて選んだとき、隠した内訳の行は入れないこと、印のマス
//  ⑧ 合計・平均などの帯の表示は変わらない
// 実行：dashboard フォルダを 8812 番で配信してから
//       node tests/shipment-plan/verify_shipment_plan_cell_copy.js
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

async function main() {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });

  console.log('=== いなべの画面 ===');
  const { page, log } = await setupPage(browser, '?site=' + encodeURIComponent('いなべ') + '&base=' + BASE_ISO + '&harvestDetail=open&stockDetail=open');
  await waitSiteRender(page);
  await page.waitForFunction(() => [...document.querySelectorAll('#table2detail input')].some(i => !i.disabled), null, { timeout: 30000 });
  await page.waitForTimeout(300);

  console.log('--- ① 四角い範囲を Ctrl+C ---');
  await cellLoc(page, 'table1', 0, 1).click();
  await cellLoc(page, 'table1', 2, 4).click({ modifiers: ['Shift'] });
  const aggBefore = await page.evaluate(() => ['aggSum', 'aggAvg', 'aggCount', 'aggMin', 'aggMax'].map(id => document.getElementById(id).textContent));
  await setClip(page, 'SENTINEL');
  await pressCopy(page);
  let exp = [];
  for (let r = 0; r <= 2; r++) { const row = []; for (let c = 1; c <= 4; c++) row.push(expectedOf(await cellText(page, 'table1', r, c))); exp.push(row.join('\t')); }
  let clip = await readClip(page);
  check('在庫・出荷予定 M〜秀 × 製品在庫〜翌日 → 3行×4列の TSV（行は改行・列はタブ）', clip === exp.join('\n') && clip.split('\n').length === 3 && clip.split('\n').every(l => l.split('\t').length === 4), { clip, exp });
  check('見出し（サイズ・日付）は入れない', !/[MLL秀]|\/|日分|製品在庫/.test(clip), clip);
  check('「コピーしました（3行×4列）」が出る', (await msg(page)) === 'コピーしました（3行×4列）', await msg(page));
  const aggAfter = await page.evaluate(() => ['aggSum', 'aggAvg', 'aggCount', 'aggMin', 'aggMax'].map(id => document.getElementById(id).textContent));
  check('⑧ コピーしても、帯の合計・平均・個数・最小・最大は変わらない（選択もそのまま）', JSON.stringify(aggBefore) === JSON.stringify(aggAfter) && aggAfter[2] !== '0', [aggBefore, aggAfter]);
  await page.waitForTimeout(2300);
  check('知らせは2秒ほどで消える', (await msg(page)) === '', await msg(page));

  console.log('--- ② 値の形 ---');
  await clearSel(page);
  await cellLoc(page, 'table2', 0, 2).click();
  await cellLoc(page, 'table2', 1, 2).click({ modifiers: ['Shift'] });
  await pressCopy(page);
  clip = await readClip(page);
  const ratioTexts = [await cellText(page, 'table2', 0, 2), await cellText(page, 'table2', 1, 2)];
  check('比率は「%」付きのまま（' + ratioTexts.join('・') + '）', clip === ratioTexts.join('\n') && clip.split('\n').every(l => /%$/.test(l)), { clip, ratioTexts });
  const neg = await page.evaluate(() => { const rows = [...document.getElementById('table3').tBodies[0].rows]; for (let r = 0; r < rows.length; r++) for (let c = 1; c < rows[r].cells.length; c++) if (/^-/.test(rows[r].cells[c].textContent.trim())) return [r, c, rows[r].cells[c].textContent.trim()]; return null; });
  if (!neg) check('在庫予測にマイナスのマスがある（テストの前提）', false);
  else {
    await clearSel(page);
    await cellLoc(page, 'table3', neg[0], neg[1]).click();
    await pressCopy(page);
    clip = await readClip(page);
    check('マイナスはそのまま（' + neg[2] + ' → ' + clip + '）', clip === neg[2].replace(/,/g, '') && clip.startsWith('-'), { clip, neg });
  }
  const r3L = await page.evaluate(() => [...document.getElementById('table1').tBodies[0].rows].findIndex(tr => tr.dataset.rowLabel === '内訳3L'));
  await clearSel(page);
  await cellLoc(page, 'table1', r3L, 1).click();
  await cellLoc(page, 'table1', r3L, 3).click({ modifiers: ['Shift'] });
  await pressCopy(page);
  clip = await readClip(page);
  const raw3L = [await cellText(page, 'table1', r3L, 1), await cellText(page, 'table1', r3L, 2), await cellText(page, 'table1', r3L, 3)];
  check('「－」は空欄（3L の生在庫：' + raw3L.join('|') + ' → ' + JSON.stringify(clip) + '）', raw3L[1] === '－' && clip.split('\t')[1] === '' && clip === raw3L.map(expectedOf).join('\t'), { clip, raw3L });

  console.log('--- ④ 四角でない選び方 ---');
  await clearSel(page);
  await cellLoc(page, 'table1', 0, 1).click();
  await cellLoc(page, 'table1', 2, 3).click({ modifiers: ['Control'] });
  await pressCopy(page);
  clip = await readClip(page);
  const a = expectedOf(await cellText(page, 'table1', 0, 1)), b = expectedOf(await cellText(page, 'table1', 2, 3));
  check('左上と右下だけを Ctrl+クリック → 3行×3列で、選んでいないマスは空欄', clip === [a + '\t\t', '\t\t', '\t\t' + b].join('\n'), { clip, a, b });
  check('「コピーしました（3行×3列）」', (await msg(page)) === 'コピーしました（3行×3列）', await msg(page));
  // 別の表のセルも一緒に選んだとき：表を上から順に縦に並べる（列の位置は同じ）
  await clearSel(page);
  await cellLoc(page, 'table1', 0, 3).click();
  await cellLoc(page, 'table3', 0, 3).click({ modifiers: ['Control'] });
  await pressCopy(page);
  clip = await readClip(page);
  check('別の表のセル（在庫・出荷予定と在庫予測の M・基準日）→ 上から順に2行', clip === [expectedOf(await cellText(page, 'table1', 0, 3)), expectedOf(await cellText(page, 'table3', 0, 3))].join('\n'), clip);

  console.log('--- ③ 入力欄のセル ---');
  const detailRows = await page.evaluate(() => [...document.getElementById('table2detail').tBodies[0].rows].map(tr => tr.querySelector('th').textContent.trim()));
  const rBag = detailRows.indexOf('袋'), rTotal = detailRows.length - 1;
  await clearSel(page);
  await cellLoc(page, 'table2detail', rTotal, 1).click();
  await cellLoc(page, 'table2detail', rBag, 4).click({ modifiers: ['Control'] });
  await pressCopy(page);
  clip = await readClip(page);
  const ratioInput = await cellText(page, 'table2detail', rBag, 2);
  const kgInput = await cellText(page, 'table2detail', rTotal, 4);
  const lines = clip.split('\n').map(l => l.split('\t'));
  check('収穫予測の詳細：四角の中の入力欄のマスは入力欄の値（袋の収穫比率「' + ratioInput + '」・合計の行の 11/3 の収穫見込「' + kgInput + '」）',
    lines.length === 2 && lines[0][1] === ratioInput && /^20%$/.test(ratioInput) && lines[1][3] === kgInput && /^300(\.0)?$/.test(kgInput) && lines[0][0] === '' && lines[1][0] === expectedOf(await cellText(page, 'table2detail', rTotal, 1)), { clip, ratioInput, kgInput });
  const emptyInput = await cellText(page, 'table2detail', rTotal, 3);
  check('値の入っていない入力欄（合計の行の 11/2）は空欄（薄く出ている元の値は入れない）', emptyInput === '' && lines[1][2] === '', { emptyInput, line: lines[1] });

  console.log('--- ⑥ 入力欄にカーソルがあるとき ---');
  await page.waitForTimeout(2300); // 前の「コピーしました」が消えるのを待つ
  await clearSel(page);
  await cellLoc(page, 'table1', 0, 3).click();
  const sel = await page.evaluate(() => {
    const i = document.querySelector('[data-harvest-ratio-input="M"]');
    i.focus(); i.select();
    return { value: i.value, part: i.value.substring(i.selectionStart, i.selectionEnd), cells: window.__test.getCellSelection().length };
  });
  await setClip(page, 'SENTINEL');
  await pressCopy(page);
  clip = await readClip(page);
  check('セルを選んだまま、収穫比率の入力欄にカーソル → Ctrl+C は入力欄の文字（' + sel.part + '）のまま', sel.cells === 1 && clip === sel.part && sel.part !== '' && (await msg(page)) === '', { clip, sel });
  await page.evaluate(() => document.activeElement.blur());
  await page.waitForTimeout(200);

  console.log('--- ⑤ コピーのボタン ---');
  await clearSel(page);
  await cellLoc(page, 'table3', 0, 3).click();
  await cellLoc(page, 'table3', 1, 5).click({ modifiers: ['Shift'] });
  const btnVisible = await page.locator('#aggCopyBtn').isVisible();
  await setClip(page, 'SENTINEL');
  await page.click('#aggCopyBtn');
  await page.waitForTimeout(250);
  clip = await readClip(page);
  exp = [];
  for (let r = 0; r <= 1; r++) { const row = []; for (let c = 3; c <= 5; c++) row.push(expectedOf(await cellText(page, 'table3', r, c))); exp.push(row.join('\t')); }
  check('帯の「コピー」ボタン（見えている）でもコピーできる（2行×3列）', btnVisible && clip === exp.join('\n') && (await msg(page)) === 'コピーしました（2行×3列）', { clip, exp, m: await msg(page) });
  check('ボタンを押しても選択は外れない', (await page.evaluate(() => window.__test.getCellSelection().length)) === 6);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) }, configurable: true });
    document.execCommand = () => false;
  });
  await page.click('#aggCopyBtn');
  await page.waitForTimeout(250);
  check('コピーできなかったとき「コピーできませんでした」', (await msg(page)) === 'コピーできませんでした', await msg(page));
  check('いなべの画面でエラーが出ない', log.errors.length === 0, log.errors);
  await page.context().close();

  console.log('=== ⑦ 3拠点の画面 ===');
  const t = await setupPage(browser, '?site=' + encodeURIComponent('3拠点') + '&base=' + BASE_ISO);
  const p3 = t.page;
  await p3.waitForFunction(() => window.__threeSitesLoadMs != null && !document.querySelector('#threeSitesFrames iframe'), null, { timeout: 120000 });
  await p3.waitForTimeout(300);
  await cellLoc(p3, 'table1', 0, 1).click();
  await cellLoc(p3, 'table1', 3, 3).click({ modifiers: ['Shift'] });
  await pressCopy(p3);
  clip = await readClip(p3);
  exp = [];
  for (let r = 0; r <= 3; r++) { const row = []; for (let c = 1; c <= 3; c++) row.push(expectedOf(await cellText(p3, 'table1', r, c))); exp.push(row.join('\t')); }
  const labels = await p3.evaluate(() => [...document.getElementById('table1').tBodies[0].rows].slice(0, 4).map(tr => tr.querySelector('th').textContent.trim()));
  check('3拠点の M と内訳（' + labels.join('・') + '）を選ぶ → 4行×3列', clip === exp.join('\n') && labels.join('・') === 'M・いなべ・群馬・南丹', { clip, exp });
  const comma = await p3.evaluate(() => { for (const id of ['table1', 'table3']) { const rows = [...document.getElementById(id).tBodies[0].rows]; for (let r = 0; r < rows.length; r++) for (let c = 1; c < rows[r].cells.length; c++) if (rows[r].cells[c].textContent.includes(',')) return [id, r, c, rows[r].cells[c].textContent.trim()]; } return null; });
  if (!comma) check('カンマ付きのマスがある（テストの前提）', false);
  else {
    await clearSel(p3);
    await cellLoc(p3, comma[0], comma[1], comma[2]).click();
    await pressCopy(p3);
    clip = await readClip(p3);
    check('カンマを外す（' + comma[3] + ' → ' + clip + '）', clip === comma[3].replace(/,/g, '') && !clip.includes(','), { clip, comma });
  }
  const mark = await p3.evaluate(() => { const td = document.querySelector('#table2 td.partial-sum'); if (!td) return null; const tr = td.closest('tr'); return [[...tr.parentElement.children].indexOf(tr), td.cellIndex, td.textContent.trim(), td.title]; });
  if (!mark) check('一部の拠点だけを足した薄いマスがある（テストの前提）', false);
  else {
    await clearSel(p3);
    await cellLoc(p3, 'table2', mark[0], mark[1]).scrollIntoViewIfNeeded();
    await cellLoc(p3, 'table2', mark[0], mark[1]).click();
    await pressCopy(p3);
    clip = await readClip(p3);
    check('薄いマス（' + mark[3] + '）は数字だけ（' + clip + '）', clip === mark[2] && !clip.includes('拠点'), { clip, mark });
  }
  // 在庫・出荷予定の内訳の行の計画の印（受注・MRP・月初）は、コピー・合計の帯に入らない
  const pm = await p3.evaluate(() => { const rows = [...document.getElementById('table1').tBodies[0].rows]; for (let r = 0; r < rows.length; r++) for (let c = 1; c < rows[r].cells.length; c++) { const td = rows[r].cells[c]; if (td.hasAttribute('data-plan-mark')) return [r, c, td.textContent.trim(), td.getAttribute('data-plan-mark')]; } return null; });
  if (!pm) check('内訳の行に計画の印のマスがある（テストの前提）', false);
  else {
    await clearSel(p3);
    await cellLoc(p3, 'table1', pm[0], pm[1]).scrollIntoViewIfNeeded();
    await cellLoc(p3, 'table1', pm[0], pm[1]).click();
    await pressCopy(p3);
    clip = await readClip(p3);
    check('計画の印「' + pm[3] + '」のマスをコピー → 数字だけ（' + clip + '）', clip === expectedOf(pm[2]) && !/受注|MRP|月初/.test(clip), { clip, pm });
    const sum = await p3.evaluate(() => { const e = document.getElementById('aggSum'); return e ? e.textContent.trim() : null; });
    check('計画の印のマスを選ぶ → 合計の帯は数字だけ（' + sum + '）', sum !== null && parseFloat(String(sum).replace(/,/g, '')) === parseFloat(pm[2].replace(/,/g, '')) && !/受注|MRP|月初/.test(sum), { sum, pm });
  }
  await p3.click('.breakdown-toggle[data-breakdown-panel="1"]');
  await clearSel(p3);
  const lRow = await p3.evaluate(() => [...document.getElementById('table1').tBodies[0].rows].findIndex(tr => !tr.hasAttribute('data-site-breakdown') && tr.querySelector('th').textContent.trim() === 'L'));
  await cellLoc(p3, 'table1', 0, 1).click();
  await cellLoc(p3, 'table1', lRow, 1).click({ modifiers: ['Shift'] });
  await p3.click('#aggCopyBtn');
  await p3.waitForTimeout(250);
  clip = await readClip(p3);
  check('内訳を隠したとき、M〜L を選ぶ → 隠れた内訳の行は選ばれない（帯の個数 2）', (await p3.evaluate(() => document.getElementById('aggCount').textContent)) === '2');
  check('内訳を隠したとき、M〜L を選ぶ → 隠れた内訳の行は入れず2行（ボタン）', clip === [expectedOf(await cellText(p3, 'table1', 0, 1)), expectedOf(await cellText(p3, 'table1', lRow, 1))].join('\n') && (await msg(p3)) === 'コピーしました（2行×1列）', { clip, m: await msg(p3) });
  check('3拠点の画面でエラーが出ない', t.log.errors.length === 0, t.log.errors);
  await p3.context().close();

  await browser.close();
  console.log(ngCount === 0 ? 'すべてOK (OK ' + okCount + ' / NG 0)' : 'NGあり (OK ' + okCount + ' / NG ' + ngCount + ')');
  process.exit(ngCount === 0 ? 0 : 1);
}
main().catch(e => { console.error(e); process.exit(1); });
