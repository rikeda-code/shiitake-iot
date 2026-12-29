// 椎茸 日々の過不足確認シート（shiitake-shipment-plan.html）の「3拠点」の検証。
// 実際のスプレッドシート・GASには触れず、page.route() でCSV（/export?format=csv）とGASの応答を、実際のシートの形
// （URL_在庫管理表・URL_収穫管理表・収穫_秀優比率・各拠点の椎茸在庫・南丹のマスターシート・収獲目標値(合計)・
// 「転写」タブ・南丹の月ごとのシート・販売予実抽出シートの月タブ（1拠点28列×3拠点）・南丹_受注）に合わせてモックする。
// 形は verify_shipment_plan_gunma_panel23.js（いなべ・群馬）と verify_shipment_plan_nantan.js（南丹）と同じ。
// 「今日」＝2026-11-02、基準日＝2026-11-02（URL の base=）、実績日＝前日の11/1。
// 確かめること：
//  ① 3拠点の数字＝いなべ・群馬・南丹のそれぞれの画面（?site=いなべ 等）の数字の合計（3つのパネルと2つの詳細、全部のマス）
//  ② サイズ・合計の行の下に、いなべ・群馬・南丹の順で内訳の行があり、中身がそれぞれの拠点の画面の行と同じ
//  ③ 比率の列：内訳の行＝その拠点の画面の比率、3拠点の行＝3拠点を足した実績から出した比率、合計の行＝100.00
//  ④ 「－」：収穫予測・在庫予測の秀・優は南丹の内訳が「－」で、3拠点＝いなべ＋群馬。2Lの内訳の3Lは群馬が「－」
//  ⑤ 拠点が読めなかったとき（南丹の画面が開けない）：南丹の内訳は「－」、合計はいなべ＋群馬、見出しに
//     「南丹を読めなかったため2拠点の合計」
//  ⑥ 詳細（収穫見込・収穫比率）は入力できない（入力欄が使えない・比率の知らせの行を隠す・「入力は拠点を選んでから」）。
//     計算には各拠点の保存済みの手入力（いなべの収穫見込・群馬の収穫比率）を使う。GASへの保存（POST）は起きない
//  ⑦ 「内訳を表示／隠す」：最初は表示、パネルごとに切り替わる。拠点の画面では出ない
//  ⑧ ?site=3拠点 で開く・3拠点 ⇄ いなべ の切り替えでURLと画面が変わる
//  ⑨ 3拠点で基準日・実績日を変えると描き直す。セルの選択で、内訳の行を含むと「二重に数えています」が出る
//  ⑩ 同じシートは1回だけ読む（3つの拠点の画面で使い回す）
//  ⑪ 一部の拠点だけを足したマス（ふだん数字のある拠点が、そのマスだけ「－」）は薄い色・「2拠点」の印・title に足していない拠点名。
//     いつも「－」の行（秀・優の南丹、2Lの内訳の3Lの群馬など）は印に入れない。収穫実績の日数は、3拠点とも同じなら「1日分」、
//     違えば「いなべ1・群馬2・南丹1日分」
// 実行：dashboard フォルダを 8812 番で配信してから
//       node tests/shipment-plan/verify_shipment_plan_three_sites.js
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
    [20, 40, 10, 10].forEach((v, k) => { row[22 + k] = v + day; });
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
const MANUAL_RATIO = { '群馬': { M: 20, L: 40, '2L': 30, '袋': 10 } };

async function setupPage(browser, query, opts) {
  opts = opts || {};
  const page = await browser.newPage({ viewport: opts.viewport || { width: 1280, height: 900 } });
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
const TABLES = ['table1', 'table2', 'table2detail', 'table3', 'table3detail'];
function dump(page) {
  return page.evaluate(ids => {
    const o = {};
    ids.forEach(id => {
      const t = document.getElementById(id);
      o[id] = [...t.tBodies[0].rows].map(tr => ({
        bd: tr.getAttribute('data-site-breakdown'),
        label: tr.getAttribute('data-row-label'),
        th: tr.querySelector('th') ? tr.querySelector('th').textContent.trim() : '',
        visible: !!tr.offsetParent,
        total: tr.classList.contains('total-row'),
        cells: [...tr.querySelectorAll('td')].map(td => {
          const i = td.querySelector('input');
          return { text: i ? (i.value || i.placeholder) : td.textContent.trim(), ratio: td.classList.contains('ratio-col'), manual: (i ? i : td).classList.contains('harvest-manual') };
        }),
      }));
    });
    return o;
  }, TABLES);
}
const num = s => { const t = String(s).replace(/,/g, '').replace(/%$/, ''); return /^-?\d+(\.\d+)?$/.test(t) ? +t : null; };
const r1 = v => Math.round(v * 10) / 10;
const PANEL_OF = { table1: 'パネル1（在庫・出荷予定）', table2: 'パネル2（収穫予測）', table2detail: 'パネル2の詳細（収穫見込）', table3: 'パネル3（在庫予測）', table3detail: 'パネル3の詳細' };
const mainRows = rows => rows.filter(r => !r.bd);

async function main() {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });

  // ---- 拠点ごとの画面 ----
  const perSite = {};
  for (const site of SITES) {
    const { page, log } = await setupPage(browser, '?site=' + encodeURIComponent(site) + '&base=' + BASE_ISO);
    await waitSiteRender(page);
    perSite[site] = await dump(page);
    perSite[site].toggles = await page.evaluate(() => [...document.querySelectorAll('.breakdown-toggle')].map(b => b.hidden));
    check(site + 'の画面でエラーが出ない', log.errors.length === 0, log.errors);
    check(site + 'の画面では「内訳を隠す」ボタンが出ない', perSite[site].toggles.every(h => h), perSite[site].toggles);
    await page.close();
  }

  // ---- 3拠点の画面 ----
  console.log('=== ① 3拠点＝各拠点の画面の合計 ===');
  const { page, log } = await setupPage(browser, '?site=' + encodeURIComponent('3拠点') + '&view=size&base=' + BASE_ISO);
  await waitThreeSites(page);
  const three = await dump(page);
  check('3拠点の画面でエラーが出ない', log.errors.length === 0, log.errors);
  for (const id of TABLES) {
    const rows = mainRows(three[id]);
    let n = 0, n3 = 0; const bad = [];
    rows.forEach((r, i) => r.cells.forEach((c, ci) => {
      if (c.ratio) return;
      const vals = SITES.map(s => perSite[s][id][i].cells[ci].text);
      const nums = vals.map(num).filter(v => v !== null);
      if (nums.length === 3) n3++;
      const exp = nums.length ? r1(nums.reduce((a, b) => a + b, 0)) : null;
      const got = num(c.text);
      if (exp === null ? got !== null : (got === null || Math.abs(got - exp) > 0.051)) bad.push([r.th, ci, c.text, vals]);
      n++;
    }));
    check(PANEL_OF[id] + '：全部のマス（' + n + '）が3拠点の合計と一致（うち3拠点とも数字のマス ' + n3 + '）', bad.length === 0 && n3 > 0, bad.slice(0, 5));
    check(PANEL_OF[id] + '：行の数が拠点の画面と同じ（' + rows.length + '）', rows.length === perSite['いなべ'][id].length, [rows.length, perSite['いなべ'][id].length]);
  }

  console.log('=== ② 内訳の行の並びと中身 ===');
  for (const id of TABLES) {
    const all = three[id];
    const orderBad = [], contentBad = [];
    let i = -1;
    all.forEach((r, k) => {
      if (r.bd) return;
      i++;
      const next = all.slice(k + 1, k + 4).map(x => x.bd);
      if (next.join(',') !== SITES.join(',')) orderBad.push([r.th, next]);
      SITES.forEach((s, j) => {
        const b = all[k + 1 + j];
        const site = perSite[s][id][i];
        if (!b || !site) return;
        if (b.th !== s) contentBad.push([r.th, s, 'th', b.th]);
        b.cells.forEach((c, ci) => { if (c.text !== site.cells[ci].text) contentBad.push([r.th, s, ci, c.text, site.cells[ci].text]); });
      });
    });
    check(PANEL_OF[id] + '：どの行（合計の行も）の下にも いなべ→群馬→南丹 の内訳の行', orderBad.length === 0 && all.some(r => r.bd), orderBad.slice(0, 5));
    check(PANEL_OF[id] + '：内訳の行の中身（比率の列も）＝拠点の画面の行', contentBad.length === 0, contentBad.slice(0, 5));
  }
  const bdStyle = await page.evaluate(() => {
    const main = document.querySelector('#table1 tbody tr:not([data-site-breakdown]) td');
    const bd = document.querySelector('#table1 tbody tr[data-site-breakdown] td');
    const mth = document.querySelector('#table1 tbody tr:not([data-site-breakdown]) th');
    const bth = document.querySelector('#table1 tbody tr[data-site-breakdown] th');
    const cs = e => getComputedStyle(e);
    return { mainSize: parseFloat(cs(main).fontSize), bdSize: parseFloat(cs(bd).fontSize), mainColor: cs(main).color, bdColor: cs(bd).color, mainPad: parseFloat(cs(mth).paddingLeft), bdPad: parseFloat(cs(bth).paddingLeft), bdDisplay: cs(bd).display };
  });
  check('内訳の行は文字が小さく・色が薄く・少し字下げ（セルは table-cell のまま）', bdStyle.bdSize < bdStyle.mainSize && bdStyle.bdColor !== bdStyle.mainColor && bdStyle.bdPad > bdStyle.mainPad && bdStyle.bdDisplay === 'table-cell', bdStyle);

  console.log('=== ③ 比率の列 ===');
  for (const id of ['table2', 'table2detail', 'table3', 'table3detail']) {
    const rows = mainRows(three[id]);
    const ri = rows[0].cells.findIndex(c => c.ratio);
    if (ri < 0) { check(PANEL_OF[id] + '：比率の列がある', false); continue; }
    const total = rows[rows.length - 1];
    const totalActual = num(total.cells[0].text);
    const bad = [];
    rows.slice(0, -1).forEach(r => {
      const t = r.cells[ri].text;
      if (/^[秀優]/.test(r.th)) { if (t !== '－') bad.push([r.th, t]); return; }
      const exp = Math.round(num(r.cells[0].text) / totalActual * 10000) / 100 + '%';
      if (t !== exp) bad.push([r.th, t, exp]);
    });
    check(PANEL_OF[id] + '：3拠点の行の比率＝3拠点を足した実績÷合計（秀・優は「－」）', bad.length === 0, bad);
    check(PANEL_OF[id] + '：合計の行の比率は 100.00', total.cells[ri].text === '100.00', total.cells[ri].text);
  }

  console.log('=== ④ 拠点に無い行は「－」 ===');
  for (const id of ['table2', 'table2detail', 'table3', 'table3detail']) {
    const all = three[id];
    const bad = [];
    let sumBad = [];
    all.forEach((r, k) => {
      if (r.bd || !/^[秀優]/.test(r.th)) return;
      const nantan = all[k + 3];
      if (nantan.bd !== '南丹' || nantan.cells.some(c => c.text !== '－')) bad.push([r.th, nantan.cells.map(c => c.text).slice(0, 4)]);
      r.cells.forEach((c, ci) => {
        if (c.ratio) return;
        const a = num(all[k + 1].cells[ci].text), b = num(all[k + 2].cells[ci].text);
        if (a === null && b === null) return;
        if (num(c.text) !== r1((a || 0) + (b || 0))) sumBad.push([r.th, ci, c.text, a, b]);
      });
    });
    check(PANEL_OF[id] + '：秀・優の南丹の内訳は全部「－」', bad.length === 0, bad);
    check(PANEL_OF[id] + '：秀・優の3拠点＝いなべ＋群馬', sumBad.length === 0, sumBad.slice(0, 5));
  }
  {
    const all = three.table1;
    const k = all.findIndex(r => !r.bd && r.label === '内訳3L');
    const gunma = k >= 0 ? all[k + 2] : null;
    check('パネル1：2Lの内訳の3Lは群馬の内訳が全部「－」（群馬の画面と同じ）', !!gunma && gunma.bd === '群馬' && gunma.cells.every(c => c.text === '－') && perSite['群馬'].table1.find(r => r.label === '内訳3L').cells.every(c => c.text === '－'), gunma && gunma.cells.map(c => c.text));
    const k2 = all.findIndex(r => !r.bd && r.label === '内訳2L');
    check('パネル1：2Lの内訳（2L・3L）にも内訳の行がある', k2 >= 0 && all[k2 + 1].bd === 'いなべ' && all[k2 + 3].bd === '南丹', k2);
  }

  console.log('=== ⑥ 詳細は入力できない・保存済みの手入力を使う ===');
  const detail = await page.evaluate(() => ({
    inputs: [...document.querySelectorAll('#table2detail input')].map(i => ({ disabled: i.disabled, title: i.title })),
    bar: document.getElementById('harvestRatioBar').hidden,
    status: document.getElementById('harvestDetailSaveStatus').textContent,
  }));
  check('収穫見込・収穫比率の入力欄（' + detail.inputs.length + '）が全部使えない', detail.inputs.length > 0 && detail.inputs.every(i => i.disabled), detail.inputs.filter(i => !i.disabled).length);
  check('入力欄に「入力は拠点を選んでから」の説明', detail.inputs.every(i => i.title.includes('入力は拠点を選んでから')), detail.inputs[0]);
  check('詳細の下に「3拠点の画面では入力できません。入力は拠点を選んでから」', detail.status.includes('3拠点の画面では入力できません。入力は拠点を選んでから'), detail.status);
  check('収穫比率の知らせの行は隠す', detail.bar === true, detail.bar);
  const before = await page.evaluate(() => [...document.querySelectorAll('#table2detail input')].map(i => i.value));
  await page.locator('#table2detail input').first().click({ force: true, timeout: 2000 }).catch(() => {});
  await page.keyboard.type('123');
  await page.waitForTimeout(300);
  const afterTyping = await page.evaluate(() => [...document.querySelectorAll('#table2detail input')].map(i => i.value));
  check('入力欄に打っても値が変わらない', JSON.stringify(before) === JSON.stringify(afterTyping), [before.slice(0, 3), afterTyping.slice(0, 3)]);
  check('GASへの保存（POST）が起きない', log.gasPost === 0, log.gasPost);
  const sitesLoaded = action => SITES.every(s => log.gasGet.some(q => q.action === action && q.site === s));
  check('収穫見込（action=load）を3拠点それぞれ読む', sitesLoaded('load'), log.gasGet);
  check('収穫比率（action=loadRatio）を3拠点それぞれ読む', sitesLoaded('loadRatio'), log.gasGet);
  {
    const all = three.table2detail;
    const k = all.findIndex(r => !r.bd && r.th === '合計');
    const ci = 3; // 基準日の翌日（11/3）の列：実績・比率・基準日の次
    const inabe = all[k + 1].cells[ci];
    check('いなべの保存済みの収穫見込（11/3＝300kg）が内訳に入り、手入力の色', num(inabe.text) === 300 && inabe.manual, inabe);
    check('3拠点の合計の行の11/3は手入力を含む（手入力の色）', all[k].cells[ci].manual, all[k].cells[ci]);
    const gunmaM = all[all.findIndex(r => !r.bd && r.th === 'M') + 2].cells.find(c => c.ratio);
    check('群馬の保存済みの収穫比率（M20%）が群馬の内訳に出る', gunmaM && gunmaM.text === perSite['群馬'].table2detail[0].cells.find(c => c.ratio).text && /^20(\.0+)?%$/.test(gunmaM.text), gunmaM);
  }

  console.log('=== ⑩ 同じシートは1回だけ読む ===');
  const dup = Object.entries(log.csv).filter(([, n]) => n > 1);
  check('3拠点の画面で、どのシートも1回だけ読む（' + Object.keys(log.csv).length + '件）', dup.length === 0 && Object.keys(log.csv).length > 10, dup);
  const loadMs = await page.evaluate(() => window.__threeSitesLoadMs);
  check('読み込みにかかった時間を残す（window.__threeSitesLoadMs＝' + loadMs + 'ms）', typeof loadMs === 'number' && loadMs > 0, loadMs);

  console.log('=== ⑦ 内訳を表示／隠す ===');
  const tg = () => page.evaluate(() => ({
    btn: [...document.querySelectorAll('.breakdown-toggle')].map(b => ({ hidden: b.hidden, text: b.textContent, pressed: b.getAttribute('aria-pressed') })),
    vis: ['table1', 'table2', 'table2detail', 'table3', 'table3detail'].map(id => [...document.querySelectorAll('#' + id + ' tr[data-site-breakdown]')].filter(r => r.offsetParent || r.closest('details:not([open])')).length),
  }));
  let st = await tg();
  check('3拠点では3つのパネルに「内訳を隠す」ボタン（最初は表示）', st.btn.length === 3 && st.btn.every(b => !b.hidden && b.text === '内訳を隠す' && b.pressed === 'true'), st.btn);
  await page.click('.breakdown-toggle[data-breakdown-panel="2"]');
  st = await tg();
  const hiddenRows = await page.evaluate(() => ['table1', 'table2', 'table2detail', 'table3', 'table3detail'].map(id => [...document.querySelectorAll('#' + id + ' tr[data-site-breakdown]')].filter(r => getComputedStyle(r).display === 'none').length));
  check('パネル2を押す→パネル2と詳細の内訳だけ隠れ、ボタンは「内訳を表示」', hiddenRows[0] === 0 && hiddenRows[1] > 0 && hiddenRows[2] > 0 && hiddenRows[3] === 0 && st.btn[1].text === '内訳を表示' && st.btn[1].pressed === 'false' && st.btn[0].text === '内訳を隠す', { hiddenRows, btn: st.btn });
  await page.click('.breakdown-toggle[data-breakdown-panel="2"]');
  const hiddenRows2 = await page.evaluate(() => [...document.querySelectorAll('tr[data-site-breakdown]')].filter(r => getComputedStyle(r).display === 'none').length);
  check('もう一度押す→表示に戻る', hiddenRows2 === 0, hiddenRows2);

  console.log('=== ⑨ セルの選択・基準日・実績日 ===');
  {
    const t1Main = page.locator('#table1 tbody tr:not([data-site-breakdown])').first().locator('td').nth(2);
    const t1Main2 = page.locator('#table1 tbody tr:not([data-site-breakdown])').nth(1).locator('td').nth(2);
    await t1Main.click(); await t1Main2.click({ modifiers: ['Control'] });
    const a = await page.evaluate(() => ({ warn: getComputedStyle(document.getElementById('aggWarnSite')).display, n: document.querySelectorAll('.cell-selected, td.selected, th.selected').length }));
    check('3拠点の行だけを選ぶ→「二重に数えています」は出ない', a.warn === 'none', a);
    const bdCell = page.locator('#table1 tbody tr[data-site-breakdown]').first().locator('td').nth(2);
    await bdCell.click({ modifiers: ['Control'] });
    const b = await page.evaluate(() => ({ warn: getComputedStyle(document.getElementById('aggWarnSite')).display, text: document.getElementById('aggWarnSite').textContent }));
    check('内訳の行も選ぶ→「拠点の内訳の行を含むため、二重に数えています」', b.warn !== 'none' && b.text.includes('二重に数えています'), b);
    await page.keyboard.press('Escape');
  }
  {
    const prev = await page.evaluate(() => window.__threeSitesLoadMs = -1);
    await page.evaluate(() => { const i = document.getElementById('refDateInput'); i.value = '2026-11-03'; i.dispatchEvent(new Event('change', { bubbles: true })); });
    await waitThreeSites(page, prev);
    const s = await page.evaluate(() => ({ url: decodeURIComponent(location.search), bd: document.querySelectorAll('tr[data-site-breakdown]').length, head: document.querySelector('#table1 thead').textContent }));
    check('基準日を11/3にする→3拠点のまま描き直す（URL に site=3拠点・base=2026-11-03）', s.url.includes('site=3拠点') && s.url.includes('base=2026-11-03') && s.bd > 0 && s.head.includes('11/03'), s);
    const after = await dump(page);
    const bad = [];
    TABLES.forEach(id => {
      const all = after[id];
      all.forEach((r, k) => {
        if (r.bd) return;
        r.cells.forEach((c, ci) => {
          if (c.ratio) return;
          const nums = [1, 2, 3].map(j => num(all[k + j].cells[ci].text)).filter(v => v !== null);
          const exp = nums.length ? r1(nums.reduce((x, y) => x + y, 0)) : null;
          const got = num(c.text);
          if (exp === null ? got !== null : (got === null || Math.abs(got - exp) > 0.051)) bad.push([id, r.th, ci, c.text]);
        });
      });
    });
    check('基準日を変えた後も、3拠点＝内訳の行の合計', bad.length === 0, bad.slice(0, 5));
    const prev2 = await page.evaluate(() => window.__threeSitesLoadMs = -2);
    await page.evaluate(() => { const i = document.getElementById('harvestRefDateInput'); i.value = '2026-10-31'; i.dispatchEvent(new Event('change', { bubbles: true })); });
    await waitThreeSites(page, prev2);
    const s2 = await page.evaluate(() => ({ url: decodeURIComponent(location.search), bd: document.querySelectorAll('tr[data-site-breakdown]').length }));
    check('実績日を10/31にする→3拠点のまま描き直す（URL に actual=2026-10-31）', s2.url.includes('site=3拠点') && s2.url.includes('actual=2026-10-31') && s2.bd > 0, s2);
  }

  console.log('=== ⑧ ?site=3拠点・拠点の切り替え ===');
  {
    const s = await page.evaluate(() => [...document.querySelectorAll('#siteToggle button')].map(b => b.textContent.trim() + (b.classList.contains('active') ? '*' : '')));
    check('拠点の切り替えは「いなべ｜群馬｜南丹｜3拠点」で、?site=3拠点 で3拠点が選ばれる', s.join('|') === 'いなべ|群馬|南丹|3拠点*', s);
    await page.click('#siteToggle button[data-site="いなべ"]');
    await waitSiteRender(page);
    await page.waitForTimeout(500);
    const back = await page.evaluate(() => ({
      url: decodeURIComponent(location.search), bd: document.querySelectorAll('tr[data-site-breakdown]').length,
      toggles: [...document.querySelectorAll('.breakdown-toggle')].map(b => b.hidden), enabled: [...document.querySelectorAll('#table2detail input')].filter(i => !i.disabled).length,
      status: document.getElementById('harvestDetailSaveStatus').textContent, frames: document.querySelectorAll('#threeSitesFrames iframe').length,
    }));
    check('いなべに切り替える→内訳の行・ボタン・入力できない注意が消え、入力欄が使える。URL から site=3拠点 が消える', !back.url.includes('3拠点') && back.bd === 0 && back.toggles.every(h => h) && back.enabled > 0 && !back.status.includes('3拠点') && back.frames === 0, back);
    await page.click('#siteToggle button[data-site="3拠点"]');
    await page.waitForFunction(() => decodeURIComponent(location.search).includes('site=3拠点'));
    await page.waitForFunction(() => document.querySelectorAll('tr[data-site-breakdown]').length > 0 && !document.querySelector('#threeSitesFrames iframe'), null, { timeout: 120000 });
    check('3拠点に戻す→URL に site=3拠点、内訳の行が出る', true);
    const v3 = await page.evaluate(() => ({ url: decodeURIComponent(location.search), active: (document.querySelector('#threeViewToggle button.active') || {}).textContent, blocks: document.querySelectorAll('#table1 tr.site-block-row').length }));
    check('3拠点に戻す（ボタンを押す）→いつも拠点別で開く（並びの「拠点別」が選ばれ、拠点のまとまりの行が出る。URL に view は付かない）', v3.active === '拠点別' && v3.blocks === 27 && !v3.url.includes('view='), v3);
  }
  await page.close();

  console.log('=== ⑪ 一部の拠点だけを足したマスの印（薄い色・title。「2拠点」などの文字は出さない） ===');
  {
    // 期待：その拠点の画面で、このマスが「－」で、同じ行のほかの日の列に数字がある拠点＝足していない拠点
    const p3 = await setupPage(browser, '?site=' + encodeURIComponent('3拠点') + '&view=size&base=' + BASE_ISO);
    await waitThreeSites(p3.page);
    const marks = await p3.page.evaluate(ids => {
      const o = {};
      ids.forEach(id => {
        o[id] = [...document.getElementById(id).tBodies[0].rows].filter(tr => !tr.hasAttribute('data-site-breakdown')).map(tr => [...tr.querySelectorAll('td')].map(td => ({
          mark: td.getAttribute('data-partial-mark'), title: td.title, partial: td.classList.contains('partial-sum'), text: td.textContent.trim(),
          after: getComputedStyle(td, '::after').content, color: getComputedStyle(td).color, left: td.classList.contains('fix-col-2') || td.classList.contains('fix-col-3'), ratio: td.classList.contains('ratio-col'),
        })));
      });
      return o;
    }, TABLES);
    let nMarked = 0; const bad = []; const nByTable = {};
    TABLES.forEach(id => {
      marks[id].forEach((cells, i) => cells.forEach((c, ci) => {
        if (c.ratio) return;
        const siteTexts = SITES.map(s => perSite[s][id][i].cells[ci].text);
        const summed = SITES.filter((s, k) => num(siteTexts[k]) !== null);
        const missing = SITES.filter((s, k) => {
          if (num(siteTexts[k]) !== null) return false;
          const row = perSite[s][id][i].cells;
          if (c.left) return perSite[s][id].every(r => num(r.cells[ci].text) === null);
          return row.some((x, k2) => k2 !== ci && !cells[k2].left && !cells[k2].ratio && num(x.text) !== null);
        });
        const expMark = summed.length > 0 && missing.length > 0;
        if (expMark) { nMarked++; nByTable[id] = (nByTable[id] || 0) + 1; }
        const expTitle = expMark ? missing.join('・') + 'は－のため、' + summed.join('＋') + 'の合計' : '';
        // 「N拠点」の文字（data-partial-mark・::after）はどのパネルにも出さない。薄い色の class と title は残す
        if (c.partial !== expMark || c.mark !== null || c.after !== 'none' || (expMark && c.title !== expTitle)) bad.push([id, i, ci, c.mark, c.after, c.title, expTitle]);
      }));
    });
    check('薄くするマス（' + nMarked + '：' + JSON.stringify(nByTable) + '）・しないマスが、拠点の画面の「－」と同じ決まり（title は「◯は－のため、△＋□の合計」。全部のパネルで「N拠点」の文字は出ない）', bad.length === 0 && nMarked > 0, bad.slice(0, 5));
    const t2 = marks.table2;
    const mRow = t2[0];
    // 11/13〜11/15（ci 13〜15）：南丹の月のシートが11/12まで → 2拠点。11/16〜（ci 16〜）：群馬の転写も11/15まで → 1拠点
    check('収穫予測 M の 11/13：薄い色・title「南丹は－のため、いなべ＋群馬の合計」・「2拠点」の文字は無い', mRow[13].partial && mRow[13].mark === null && mRow[13].after === 'none' && mRow[13].title === '南丹は－のため、いなべ＋群馬の合計', mRow[13]);
    check('収穫予測 M の 11/16：薄い色・title「群馬・南丹は－のため、いなべの合計」・「1拠点」の文字は無い', mRow[16].partial && mRow[16].mark === null && mRow[16].after === 'none' && mRow[16].title === '群馬・南丹は－のため、いなべの合計', mRow[16]);
    check('収穫予測 M の 11/12（3拠点とも数字）には印が無い', !mRow[12].partial && !mRow[12].mark && mRow[12].title === '', mRow[12]);
    check('薄いマスは文字が薄い色・マスの文字は数字だけ（「拠点」の文字は無い）', mRow[13].color !== mRow[12].color && /^\d+(\.\d)?$/.test(mRow[13].text) && !mRow[13].text.includes('拠点'), mRow[13]);
    const syu = t2.findIndex((r, i) => /^秀/.test(three.table2.filter(x => !x.bd)[i].th));
    check('収穫予測の秀：南丹（いつも「－」）は title に入らない（11/13 は印なし、11/16 は「群馬は－のため、いなべの合計」）', !t2[syu][13].partial && t2[syu][16].title === '群馬は－のため、いなべの合計', [t2[syu][13], t2[syu][16]]);
    const r3L = mainRows(three.table1).findIndex(r => r.label === '内訳3L');
    check('在庫・出荷予定の2Lの内訳の3L：群馬（いつも「－」）は title に入らない', marks.table1[r3L].every(c => !c.title.includes('群馬')), marks.table1[r3L].map(c => c.title).filter(Boolean));
    const t1syu = mainRows(three.table1).findIndex(r => /^秀/.test(r.th));
    check('在庫・出荷予定の秀の生在庫（南丹はいつも「－」）には印が無い', !marks.table1[t1syu][1].partial, marks.table1[t1syu][1]);
    const agg = await p3.page.evaluate(() => { const td = document.querySelector('#table2 td.partial-sum'); return window.__test.parseSelectionCellNumber(td.textContent) === parseFloat(td.textContent); });
    check('印のマスも、集計ではマスの数字として読める', agg);
    const days = await p3.page.evaluate(() => [...document.querySelectorAll('[data-harvest-actual-days]')].map(e => e.textContent));
    // 予定＋実績の収穫（table2actual）の見出しにも同じ日数が出る（左の列は上のパネルと同じ）
    check('収穫実績の日数：3拠点とも同じとき「1日分」だけ（本体・詳細・予定＋実績の収穫）', days.length === 3 && days.every(d => d === '1日分'), days);
    await p3.page.close();
    const p4 = await setupPage(browser, '?site=' + encodeURIComponent('3拠点') + '&view=size&base=' + BASE_ISO, { gunmaTwoDays: true });
    await waitThreeSites(p4.page);
    const days2 = await p4.page.evaluate(() => ({ days: [...document.querySelectorAll('[data-harvest-actual-days]')].map(e => e.textContent), period: document.querySelector('[data-harvest-actual-period]').textContent }));
    check('収穫実績の日数：拠点で違うとき「いなべ1・群馬2・南丹1日分」（期間 10/19〜11/1 はそのまま）', days2.days.every(d => d === 'いなべ1・群馬2・南丹1日分') && days2.period === '10/19〜11/1', days2);
    await p4.page.close();
  }

  console.log('=== ⑤ 拠点が読めなかったとき（南丹の画面が開けない） ===');
  {
    const { page: p2, log: log2 } = await setupPage(browser, '?site=' + encodeURIComponent('3拠点') + '&view=size&base=' + BASE_ISO, { failSite: '南丹' });
    await waitThreeSites(p2);
    const d = await dump(p2);
    const notes = await p2.evaluate(() => ['table1SiteNote', 'table2SiteNote', 'table3SiteNote'].map(id => { const e = document.getElementById(id); return e.hidden ? '' : e.textContent; }));
    check('3つのパネルの見出しに「南丹を読めなかったため2拠点の合計」', notes.every(n => n.includes('南丹を読めなかったため2拠点の合計')), notes);
    const failTitles = await p2.evaluate(() => [...document.querySelectorAll('td.partial-sum')].map(td => td.title));
    check('読めなかった南丹は、マスの印（title）には出さない（見出しの注意だけ）', failTitles.every(t => !t.includes('南丹')), failTitles.filter(t => t.includes('南丹')).slice(0, 3));
    const bad = [], sumBad = [];
    TABLES.forEach(id => {
      const all = d[id];
      all.forEach((r, k) => {
        if (r.bd) return;
        if (all[k + 3].bd !== '南丹' || all[k + 3].cells.some(c => c.text !== '－')) bad.push([id, r.th]);
        let i = mainRows(all).indexOf(r);
        r.cells.forEach((c, ci) => {
          if (c.ratio) return;
          const nums = ['いなべ', '群馬'].map(s => num(perSite[s][id][i].cells[ci].text)).filter(v => v !== null);
          const exp = nums.length ? r1(nums.reduce((x, y) => x + y, 0)) : null;
          const got = num(c.text);
          if (exp === null ? got !== null : (got === null || Math.abs(got - exp) > 0.051)) sumBad.push([id, r.th, ci, c.text]);
        });
      });
    });
    check('南丹の内訳の行は全部「－」', bad.length === 0, bad.slice(0, 5));
    check('合計はいなべ＋群馬の画面の合計', sumBad.length === 0, sumBad.slice(0, 5));
    check('エラーで止まらない', log2.errors.length === 0, log2.errors);
    await p2.close();
  }

  await browser.close();
  console.log(ngCount === 0 ? 'すべてOK (OK ' + okCount + ' / NG 0)' : 'NGあり (OK ' + okCount + ' / NG ' + ngCount + ')');
  process.exit(ngCount === 0 ? 0 : 1);
}
main().catch(e => { console.error(e); process.exit(1); });
