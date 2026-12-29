// 椎茸 日々の過不足確認シート（shiitake-shipment-plan.html）の「秀優」「2L・3L」ボタン（内訳の行をまとめて隠す／表示する）の検証。
// 実際のスプレッドシート・GASには触れず、page.route() でCSVとGASの応答を実際のシートの形でまねる
// （モックは verify_shipment_plan_cell_copy.js と同じ形）。「今日」＝2026-11-02、基準日＝2026-11-02。
// 確かめること：
//  ① 秀優ボタンは5つの表（本体3つ・詳細2つ）と予定＋実績の3つの表の L の行の見出しにだけ、2L・3Lボタンは在庫・出荷予定と予定＋実績の出荷の 2L の行にだけある。
//     見出しの文字は「L」「2L」のまま。表示中は「秀優▾」「2L・3L▾」、aria-pressed="true"、title「…を隠す」
//  ② 秀優を押すと、すべての表の秀・優の行が隠れる／戻る（どの表のボタンでも）。2L・3Lを押すと在庫・出荷予定の2Lの内訳の行だけ。
//     2つは別々に動く。L・2L・合計の行の数字は変わらない
//  ③ 3拠点の画面：下の拠点の行も一緒に隠れる。「内訳を表示／隠す」との組み合わせ（秀優を表示・内訳を隠す → 秀・優の3拠点の行だけ）。
//     localStorage に隠すと覚えていても、3拠点の数字（見えない枠で拠点の画面を開いて足す）は変わらない
//  ④ 隠した行は、セルを選んだときの合計・コピーに入らない（選んでから隠したときも外れる）
//  ⑤ localStorage に覚えて、開き直しても同じ。読めないときは表示
//  ⑥ ボタンは左の固定の列の幅に入る（列の幅・行の高さは変わらない）。PC（1280px）・スマホ（390px）
// SHOT_DIR を指定すると、PC とスマホの幅の画面の写しをそこに保存する。
// 実行：dashboard フォルダを 8812 番で配信してから
//       node tests/shipment-plan/verify_shipment_plan_row_toggle.js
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

const TABLES = ['table1', 'table2', 'table2detail', 'table3', 'table3detail'];
const OPEN = '&harvestDetail=open&stockDetail=open';
const KEY_SHUYU = 'shiitakeShipmentPlan.hideShuyuRows';
const KEY_L2 = 'shiitakeShipmentPlan.hideL2Rows';

// 表ごとの行：名前（拠点の行は「親/拠点」）・見えるか・数字のマスの文字
async function rowsOf(page) {
  return page.evaluate(ids => {
    const out = {};
    ids.forEach(id => {
      let parent = '';
      out[id] = [...document.getElementById(id).tBodies[0].rows].map(tr => {
        const th = tr.querySelector('th');
        const text = th.textContent.trim(), m = text.match(/^(合計|2L|秀|優|袋|M|L|3L)/);
        const site = tr.getAttribute('data-site-breakdown');
        const label = tr.dataset.rowLabel && !site ? tr.dataset.rowLabel : (m ? m[1] : text);
        if (!site) parent = label;
        return { name: site ? parent + '/' + site : label, visible: tr.getClientRects().length > 0, vals: [...tr.cells].slice(1).map(c => { const i = c.querySelector('input'); return i ? i.value + '|' + i.placeholder : c.textContent.trim(); }).join(',') };
      });
    });
    return out;
  }, TABLES);
}
const isShuyu = n => /^(秀|優)(\/|$)/.test(n);
const isL2 = n => /^(内訳2L|内訳3L)(\/|$)/.test(n);
function hiddenNames(rows) { const o = []; Object.keys(rows).forEach(id => rows[id].forEach(r => { if (!r.visible) o.push(id + ':' + r.name); })); return o; }
function expectHidden(rows, fn) { const o = []; Object.keys(rows).forEach(id => rows[id].forEach(r => { if (fn(r.name, id)) o.push(id + ':' + r.name); })); return o; }
function sameVals(a, b) { return TABLES.every(id => a[id].length === b[id].length && a[id].every((r, i) => r.name === b[id][i].name && r.vals === b[id][i].vals)); }
async function buttons(page) {
  return page.evaluate(() => [...document.querySelectorAll('.row-toggle')].map(b => {
    const tr = b.closest('tr'), th = b.closest('th');
    return { kind: b.dataset.rowToggle, table: b.closest('table').id, th: th.textContent.trim(), cls: tr.className, text: b.dataset.text, shown: getComputedStyle(b, '::before').content, pressed: b.getAttribute('aria-pressed'), title: b.title };
  }));
}
async function clickToggle(page, kind, table) {
  const b = page.locator('#' + table + ' .row-toggle[data-row-toggle="' + kind + '"]');
  await b.scrollIntoViewIfNeeded();
  await b.click();
  await page.waitForTimeout(150);
}
// 左の列（サイズ）の幅・L/2L/M の行の高さ・ボタンが見出しのマスに入っているか
async function layout(page) {
  return page.evaluate(ids => ids.map(id => {
    const t = document.getElementById(id);
    const rows = [...t.tBodies[0].rows];
    const by = n => rows.find(tr => !tr.hasAttribute('data-site-breakdown') && tr.querySelector('th').textContent.trim() === n && !tr.dataset.rowLabel);
    const th = t.tBodies[0].rows[0].cells[0];
    const inside = [...t.querySelectorAll('.row-toggle')].map(b => { const r = b.getBoundingClientRect(), c = b.closest('th').getBoundingClientRect(); return r.left >= c.left - 0.5 && r.right <= c.right + 0.5 && r.top >= c.top - 0.5 && r.bottom <= c.bottom + 0.5; });
    const oneLine = [...t.querySelectorAll('.row-toggle')].map(b => { const r = b.getBoundingClientRect(); return r.height < 16; });
    return { id, w: Math.round(th.getBoundingClientRect().width * 10) / 10, hL: by('L').getBoundingClientRect().height, hM: by('M').getBoundingClientRect().height, h2L: by('2L').getBoundingClientRect().height, inside, oneLine };
  }), TABLES);
}

async function main() {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const shotDir = process.env.SHOT_DIR;
  const Q_SITE = '?site=' + encodeURIComponent('いなべ') + '&base=' + BASE_ISO + OPEN;
  const Q_3 = '?site=' + encodeURIComponent('3拠点') + '&view=size&base=' + BASE_ISO + OPEN;

  console.log('=== ① ボタンの場所・見た目（いなべ） ===');
  const { page, log } = await setupPage(browser, Q_SITE);
  await waitSiteRender(page);
  await page.waitForTimeout(300);
  let bs = await buttons(page);
  const g = bs.filter(b => b.kind === 'shuyu'), l = bs.filter(b => b.kind === 'l2');
  // 予定＋実績のパネル（table1actual・table2actual・table3actual）も上のパネルと同じ行なので、同じボタンがある
  const TABLES_WITH_ACTUAL = TABLES.concat(['table1actual', 'table2actual', 'table3actual']);
  check('秀優ボタンは5つの表と予定＋実績の3つの表の L の行に1つずつ', g.length === 8 && TABLES_WITH_ACTUAL.every(id => g.filter(b => b.table === id).length === 1) && g.every(b => b.th === 'L'), g);
  check('2L・3Lボタンは在庫・出荷予定と予定＋実績の出荷の 2L の行（サイズ計）にだけ', l.length === 2 && ['table1', 'table1actual'].every(id => l.filter(b => b.table === id).length === 1) && l.every(b => b.th === '2L' && /size-row/.test(b.cls)), l);
  check('見出しの文字は「L」「2L」のまま（ボタンの文字は見出しの文字に入らない）', bs.every(b => b.th === 'L' || b.th === '2L'));
  check('表示中は「秀優▾」「2L・3L▾」・aria-pressed=true・title「…を隠す」', g.every(b => b.shown === '"秀優▾"' && b.pressed === 'true' && b.title === '秀・優の行を隠す') && l[0].shown === '"2L・3L▾"' && l[0].pressed === 'true' && l[0].title === '2L・3Lの行を隠す', bs);

  console.log('=== ② 隠す／表示する（いなべ） ===');
  const before = await rowsOf(page);
  check('最初はどの行も見えている', hiddenNames(before).length === 0, hiddenNames(before));
  await clickToggle(page, 'shuyu', 'table3');
  let now = await rowsOf(page);
  let expH = expectHidden(now, isShuyu);
  check('在庫予測の秀優ボタン → 5つの表の秀・優の行（10行）が隠れる', expH.length === 10 && hiddenNames(now).join() === expH.join(), hiddenNames(now));
  check('数字は変わらない（L・2L・合計の行も）', sameVals(before, now));
  bs = await buttons(page);
  check('隠しているときは「秀優▸」・aria-pressed=false・title「秀・優の行を表示する」（全部のボタン）', bs.filter(b => b.kind === 'shuyu').every(b => b.shown === '"秀優▸"' && b.pressed === 'false' && b.title === '秀・優の行を表示する'), bs);
  check('2L・3Lボタンはそのまま（▾）', bs.find(b => b.kind === 'l2').shown === '"2L・3L▾"');
  check('localStorage に秀優を隠すと覚える', (await page.evaluate(k => localStorage.getItem(k), KEY_SHUYU)) === '1');
  await clickToggle(page, 'l2', 'table1');
  now = await rowsOf(page);
  expH = expectHidden(now, n => isShuyu(n) || isL2(n));
  check('2L・3Lボタン → 2Lの内訳の行（2L・3L）も隠れる（秀優と合わせて12行）', expH.length === 12 && hiddenNames(now).join() === expH.join(), hiddenNames(now));
  await clickToggle(page, 'shuyu', 'table2detail');
  now = await rowsOf(page);
  expH = expectHidden(now, isL2);
  check('収穫予測の詳細の秀優ボタン → 秀・優の行が戻る。2L・3Lは隠れたまま（別々に動く）', expH.length === 2 && hiddenNames(now).join() === expH.join(), hiddenNames(now));
  check('localStorage：秀優＝表示（0）・2L・3L＝隠す（1）', (await page.evaluate(ks => ks.map(k => localStorage.getItem(k)).join(), [KEY_SHUYU, KEY_L2])) === '0,1');
  check('数字は変わらない', sameVals(before, now));

  console.log('=== ④ 選択の合計・コピー ===');
  await clickToggle(page, 'shuyu', 'table1');   // 秀優も隠す
  // M〜袋（行0〜7）の翌日の列をドラッグ範囲で選ぶ → 見えている M・L・2L・袋 だけ
  await clearSel(page);
  await cellLoc(page, 'table1', 0, 4).click();
  await cellLoc(page, 'table1', 7, 4).click({ modifiers: ['Shift'] });
  let agg = await page.evaluate(() => ({ count: document.getElementById('aggCount').textContent, sum: document.getElementById('aggSum').textContent }));
  const vis = [0, 1, 4, 7];
  const expSum = (await Promise.all(vis.map(r => cellText(page, 'table1', r, 4)))).map(Number).reduce((a, b) => a + b, 0);
  check('隠した行は選んだ範囲に入らない（個数 4・合計 M＋L＋2L＋袋）', agg.count === '4' && Number(agg.sum.replace(/[^\d.\-]/g, '')) === Math.round(expSum * 10) / 10, { agg, expSum });
  await pressCopy(page);
  let clip = await readClip(page);
  const expClip = (await Promise.all(vis.map(r => cellText(page, 'table1', r, 4)))).map(expectedOf).join('\n');
  check('隠した行はコピーに入らない（4行）', clip === expClip && (await msg(page)) === 'コピーしました（4行×1列）', { clip, expClip });
  // 秀を選んでから隠す → 選択から外れる
  await clickToggle(page, 'shuyu', 'table1');  // 秀優を表示
  await clickToggle(page, 'l2', 'table1');     // 2L・3Lも表示
  await clearSel(page);
  // 生在庫の列（秀にも数字がある）で L と 秀 を選ぶ
  await cellLoc(page, 'table1', 1, 2).click();
  await cellLoc(page, 'table1', 2, 2).click({ modifiers: ['Shift'] });
  check('（前提）L と 秀 の2つを選ぶ', (await page.evaluate(() => document.getElementById('aggCount').textContent)) === '2');
  await clickToggle(page, 'shuyu', 'table1');
  agg = await page.evaluate(() => ({ count: document.getElementById('aggCount').textContent, sel: document.querySelectorAll('.cell-selected').length }));
  check('選んでから秀優を隠すと、秀のマスだけ選択から外れる（L は選んだまま・個数 1）', agg.count === '1' && agg.sel === 1, agg);
  await pressCopy(page);
  clip = await readClip(page);
  check('そのあとのコピーも L だけ', clip === expectedOf(await cellText(page, 'table1', 1, 2)), clip);
  await clearSel(page);

  console.log('=== ⑤ 開き直しても同じ ===');
  // いまは秀優＝隠す・2L・3L＝表示
  await page.reload();
  await page.waitForSelector('#table1');
  await waitSiteRender(page);
  now = await rowsOf(page);
  expH = expectHidden(now, isShuyu);
  bs = await buttons(page);
  check('開き直すと、秀優は隠したまま・2L・3Lは表示のまま（ボタンの文字も）', hiddenNames(now).join() === expH.join() && expH.length === 10 && bs.filter(b => b.kind === 'shuyu').every(b => b.shown === '"秀優▸"') && bs.find(b => b.kind === 'l2').shown === '"2L・3L▾"', hiddenNames(now));
  check('いなべの画面でエラーが出ない', log.errors.length === 0, log.errors);
  await page.context().close();

  {
    const t = await setupPage(browser, Q_SITE + '&x=1', {});
    await t.page.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }); });
    await t.page.reload();
    await t.page.waitForSelector('#table1');
    await waitSiteRender(t.page);
    const r = await rowsOf(t.page);
    check('localStorage が読めないときは表示（どの行も見える）', hiddenNames(r).length === 0, hiddenNames(r));
    await clickToggle(t.page, 'shuyu', 'table1');
    check('localStorage が読めなくても、押せば隠れる', expectHidden(await rowsOf(t.page), isShuyu).join() === hiddenNames(await rowsOf(t.page)).join() && hiddenNames(await rowsOf(t.page)).length === 10);
    check('localStorage が読めないときもエラーが出ない', t.log.errors.length === 0, t.log.errors);
    await t.page.context().close();
  }

  console.log('=== ⑥ 列の幅・行の高さ（PC・スマホ） ===');
  for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    const t = await setupPage(browser, Q_SITE, { viewport: vp });
    await waitSiteRender(t.page);
    await t.page.waitForTimeout(300);
    const withBtn = await layout(t.page);
    await t.page.addStyleTag({ content: '.row-toggle{ display:none !important; }' });
    await t.page.waitForTimeout(100);
    const without = await layout(t.page);
    check(vp.width + 'px：左の列の幅はボタンが無いときと同じ', withBtn.every((x, i) => x.w === without[i].w), withBtn.map((x, i) => x.id + ' ' + x.w + '/' + without[i].w));
    check(vp.width + 'px：L・2L の行の高さはボタンが無いときと同じ（M の行とも同じ）', withBtn.every((x, i) => Math.abs(x.hL - without[i].hL) < 0.6 && Math.abs(x.h2L - without[i].h2L) < 0.6 && Math.abs(x.hL - x.hM) < 0.6), withBtn.map((x, i) => [x.id, x.hL, without[i].hL, x.h2L, without[i].h2L, x.hM]));
    check(vp.width + 'px：ボタンは見出しのマスの中に1行で収まる', withBtn.every(x => x.inside.every(Boolean) && x.oneLine.every(Boolean)), withBtn.map(x => [x.id, x.inside, x.oneLine]));
    if (shotDir) {
      await t.page.reload(); await t.page.waitForSelector('#table1'); await waitSiteRender(t.page); await t.page.waitForTimeout(300);
      await t.page.screenshot({ path: shotDir + '/site_' + vp.width + '.png' });
    }
    await t.page.context().close();
  }

  console.log('=== ③ 3拠点の画面 ===');
  const t3 = await setupPage(browser, Q_3);
  const p3 = t3.page;
  await waitThreeSites(p3);
  await p3.waitForTimeout(300);
  const b3 = await rowsOf(p3);
  check('（前提）3拠点：内訳の行があり、どの行も見えている', b3.table1.some(r => r.name === '秀/いなべ') && hiddenNames(b3).length === 0);
  await clickToggle(p3, 'shuyu', 'table2');
  now = await rowsOf(p3);
  expH = expectHidden(now, isShuyu);
  check('3拠点：秀優 → 秀・優の行と下の拠点の行（5表×2×4＝40行）が隠れる', expH.length === 40 && hiddenNames(now).join() === expH.join(), hiddenNames(now).slice(0, 8));
  check('3拠点：数字は変わらない', sameVals(b3, now));
  await clickToggle(p3, 'l2', 'table1');
  now = await rowsOf(p3);
  expH = expectHidden(now, n => isShuyu(n) || isL2(n));
  check('3拠点：2L・3L → 2Lの内訳の行と下の拠点の行（2×4＝8行）も隠れる', expH.length === 48 && hiddenNames(now).join() === expH.join(), hiddenNames(now).length);
  await clickToggle(p3, 'shuyu', 'table1');
  await clickToggle(p3, 'l2', 'table1');
  // 秀優を表示・内訳を隠す（在庫・出荷予定）→ 秀・優の3拠点の行だけ
  await p3.click('.breakdown-toggle[data-breakdown-panel="1"]');
  now = await rowsOf(p3);
  let vis1 = now.table1.filter(r => r.visible).map(r => r.name);
  check('3拠点：秀優を表示・内訳を隠す → 在庫・出荷予定は 秀・優 の3拠点の行だけ（拠点の行なし）', vis1.join('・') === 'M・L・秀・優・2L・内訳2L・内訳3L・袋・合計', vis1);
  await clickToggle(p3, 'shuyu', 'table1');
  now = await rowsOf(p3);
  vis1 = now.table1.filter(r => r.visible).map(r => r.name);
  check('3拠点：秀優も隠す・内訳を隠す → 秀・優の行は出ない', vis1.join('・') === 'M・L・2L・内訳2L・内訳3L・袋・合計', vis1);
  await p3.click('.breakdown-toggle[data-breakdown-panel="1"]');
  now = await rowsOf(p3);
  vis1 = now.table1.filter(r => r.visible).map(r => r.name);
  check('3拠点：秀優を隠す・内訳を表示 → 秀・優の行も拠点の行も出ない（ほかの内訳は出る）', !vis1.some(isShuyu) && vis1.includes('M/いなべ') && vis1.includes('内訳2L/南丹'), vis1);
  check('3拠点：収穫予測（内訳は表示のまま）も秀・優と下の拠点の行が隠れている', now.table2.filter(r => isShuyu(r.name)).every(r => !r.visible) && now.table2.filter(r => r.name.startsWith('L/')).every(r => r.visible));
  // 選んだ範囲：L のいなべ〜2L の行（秀・優とその拠点の行は隠れている）
  await clearSel(p3);
  const iL = now.table1.findIndex(r => r.name === 'L'), i2L = now.table1.findIndex(r => r.name === '2L');
  await cellLoc(p3, 'table1', iL, 4).click();
  await cellLoc(p3, 'table1', i2L, 4).click({ modifiers: ['Shift'] });
  const cnt = await p3.evaluate(() => document.getElementById('aggCount').textContent);
  await pressCopy(p3);
  clip = await readClip(p3);
  const visRows = []; for (let r = iL; r <= i2L; r++) if (now.table1[r].visible) visRows.push(r);
  const exp3 = (await Promise.all(visRows.map(r => cellText(p3, 'table1', r, 4)))).map(expectedOf).join('\n');
  check('3拠点：L〜2L を選ぶ → 隠した秀・優（と拠点の行）は合計・コピーに入らない（L・いなべ・群馬・南丹・2L の5行）', visRows.length === 5 && cnt === '5' && clip === exp3, { cnt, clip, exp3 });
  await clearSel(p3);
  check('3拠点の画面でエラーが出ない', t3.log.errors.length === 0, t3.log.errors);
  // localStorage に「隠す」を覚えたまま3拠点を開き直す → 3拠点の数字は同じ（見えない枠の拠点の画面は隠さない）
  await p3.evaluate(([a, b]) => { localStorage.setItem(a, '1'); localStorage.setItem(b, '1'); }, [KEY_SHUYU, KEY_L2]);
  const prevMs = await p3.evaluate(() => window.__threeSitesLoadMs);
  await p3.reload();
  await p3.waitForSelector('#table1');
  await waitThreeSites(p3);
  await p3.waitForTimeout(300);
  const after = await rowsOf(p3);
  check('3拠点：隠すと覚えたまま開き直しても、3拠点の数字（内訳も）は同じ', sameVals(b3, after));
  expH = expectHidden(after, n => isShuyu(n) || isL2(n));
  check('3拠点：開き直すと秀優・2L・3Lは隠したまま（48行。内訳を表示／隠すは覚えないので拠点の行は出る）', expH.length === 48 && hiddenNames(after).join() === expH.join() && after.table1.some(r => r.name === 'M/いなべ' && r.visible), hiddenNames(after).length);
  if (shotDir) {
    await p3.evaluate(([a, b]) => { localStorage.setItem(a, '0'); localStorage.setItem(b, '0'); }, [KEY_SHUYU, KEY_L2]);
    for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
      await p3.setViewportSize(vp);
      await p3.reload(); await p3.waitForSelector('#table1'); await waitThreeSites(p3); await p3.waitForTimeout(400);
      await p3.screenshot({ path: shotDir + '/three_' + vp.width + '.png' });
      await clickToggle(p3, 'shuyu', 'table1');
      await p3.evaluate(() => window.scrollTo(0, 0));
      await p3.waitForTimeout(200);
      await p3.screenshot({ path: shotDir + '/three_' + vp.width + '_hidden.png' });
      await clickToggle(p3, 'shuyu', 'table1');
    }
  }
  await p3.context().close();

  await browser.close();
  console.log(ngCount === 0 ? 'すべてOK (OK ' + okCount + ' / NG 0)' : 'NGあり (OK ' + okCount + ' / NG ' + ngCount + ')');
  process.exit(ngCount === 0 ? 0 : 1);
}
main().catch(e => { console.error(e); process.exit(1); });
