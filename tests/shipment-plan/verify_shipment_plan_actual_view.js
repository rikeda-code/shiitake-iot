// 椎茸 日々の過不足確認シート（shiitake-shipment-plan.html）の「予定＋実績」のパネル（出荷・収穫・在庫）の検証。
// 実際のスプレッドシートには触れず、page.route() で CSV（/export?format=csv）を実際のシートの形に合わせてモックする：
//  - 販売抽出シート（商品別）の「いなべ_実績」などのタブ：1行目＝見出し（拠点・個数/重量(kg)・区分・商品・秀・優・袋・袋２・サイズ）と
//    G列から「2026/12/01」の形の日付。2行目から品目ごとに「個数」「重量」の行
//  - 収穫管理表の「収獲目標値」タブ：1〜2行目は見出しの上の行、3行目が見出し（日付・曜日・総収量・秀M…袋2）、
//    日付は「26/12/1/火」、値は「12.34kg」、まだ来ていない日は「0.00kg」
//  - 椎茸在庫のファイル：1行目の日付は「12/5」の形、B列が行の名前（M製品在庫・M生在庫…）。空欄の日がある
// 「今日」は 2026-12-11 に固定し、基準日は 2026-12-05（URL の base=）。12/05〜12/10 が実績、12/11 から予定。
// 確かめること：
//  ① ［予定｜予定＋実績］の「予定＋実績」が押せる。押すと3つのパネルが開き URL に planView=actual、「予定」で閉じて URL から消える。
//     日付を変えても開き閉じは変わらない。リロードしても開いたまま
//  ② 実績の列（今日より前の日）の見出しに「実績」の印。今日からは印なし。予定の列・左の列は上のパネルと同じ
//  ③ 出荷の実績：重量の行だけ。L・M は半分ずつ、2L・3L は 2L に全部（内訳は半分ずつ）、S は M、袋①②は袋、サイズの分からない行は入れない。
//     秀・優は今の秀・優の出荷予定と同じ決まりで、その日にほかの出荷があれば秀・優の行が空欄でも 0（12/09）。出荷の無い日（12/06）は「－」。合計の行＝M＋L＋2L＋袋
//  ④ 収穫の実績：日ごとのサイズ別の値。最後に数字が入っている日（12/08）より後は「－」、その前の 0 の日は 0。秀・優は「－」
//  ⑤ 在庫の実績：その日の列の製品在庫＋生在庫（空欄は0）。秀・優は L×在庫予測の比率。
//     今日からは、昨日の実績の合計を左の在庫比率で分けて、上のパネルの収穫予測を足し出荷予定を引く（「－」は0）
//  ⑥ 基準日＝今日なら実績の列は無く、3つの表は上のパネルと同じ
//  ⑦ 3拠点：拠点別でも予定＋実績のパネルが出て、いなべの出荷の無い日（「－」）は0として足し、薄くしない
//  ⑧ 分け方の関数（__test.splitShipActualRow）
// 実行：node tests/shipment-plan/verify_shipment_plan_actual_view.js（dashboard を 8812 番で配る静的サーバーを先に起動）
const { chromium } = require('playwright');

function csvCell(v) { if (v === null || v === undefined) return ''; const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function csvRow(cells) { return cells.map(csvCell).join(','); }
function toCsvText(rows) { return '﻿' + rows.map(csvRow).join('\r\n') + '\r\n'; }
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

const STOCK_SHEET_ID = '1ecjNSdIIT3BzQpUIq5T25v1IjEV8eYwZpC1XwU5bacE';
const STOCK_SHEET_GID = '0';
const ALLOCATION_SHEET_GID = '276290820';
const SALES_SHEET_ID = '18zyC0JwVyaW3i18LQdvHQeDpEcfzM8iolhclgNocrnM';
const SALES_INDEX_GID = '538861653';
const SALES_RAW_SHEET_ID = '17DD5aRxc9bv8uZzEfnK_Q9IGOvQVH4ieJU1c-qu7dOc';
const SALES_RAW_INABE_ORDER_GID = '545062393';
const ACTUAL_GID = { 'いなべ': '1095512122', '群馬': '1157026839', '南丹': '502246564' };
const DB_SHARE_SHEET_ID = '1Hy74BTGp25GwOiomNeYCFQWD3jkdFKDa5aJ6FETP9Tg';
const GRADE_RATIO_SHEET_GID = '1773303848';
const HARVEST_URL_SHEET_GID = '1996914203';
const STOCK_URL_SHEET_GID = '717295394';
const HARVEST_DAILY_TOTAL_SHEET_ID = '1B7XEllKSlCEfkBPmNf_fvAz48I6XvMS3hfT_Dy4w_Tw';
const HARVEST_DAILY_TOTAL_GID = '1164843574';
const TARGET_SHEET_ID = 'FAKE_TARGET_SHEET_ID';
const TARGET_SHEET_GID = '999999999';
const SALES_MONTH_GID = '111111111';
const FAKE_GAS_URL = 'https://script.google.com/macros/s/TEST_SHIPMENT_ACTUAL_VIEW/exec';
const PAGE_URL = 'http://localhost:8812/shiitake-shipment-plan.html';
const TODAY = new Date(2026, 11, 11);
const BASE = '2026-12-05';
const ACTUAL_N = 6; // 12/05〜12/10
const DAYS = 19;

const results = [];
function check(name, ok, detail) { results.push({ name, ok }); console.log(`${ok ? 'OK  ' : 'NG  '} ${name}${ok ? '' : '  → ' + JSON.stringify(detail)}`); }

// ---- モック ----
// 椎茸在庫（いなべ）。1行目＝「12/1」の形の日付（12/1〜12/20）。12/11 から先は空欄（いなべの実際のファイルと同じ）。
// 12/08 は M の製品在庫・生在庫とも空欄（→0）。2L生在庫はいつも空欄、袋生在庫は0
function buildStockCsv() {
  const days = []; for (let d = 1; d <= 20; d++) days.push(d);
  const rows = [['', ''].concat(days.map(d => '12/' + d))];
  function row(label, fn) { rows.push(['', label].concat(days.map(d => d <= 10 ? fn(d) : ''))); }
  row('M製品在庫', d => d === 8 ? '' : 50 + d);
  row('M生在庫', d => d === 8 ? '' : 30);
  row('L製品在庫', () => 100);
  row('L生在庫　秀Ｌ_40　優Ｌ_60', () => 60);
  row('2L製品在庫', () => 20);
  row('2L生在庫', () => '');
  row('袋製品在庫', () => 15);
  row('袋生在庫', () => 0);
  return toCsvText(rows);
}
function buildGradeRatioCsv() {
  return toCsvText([['パネル', '等級', '比率'], ['収穫予測', '秀', 60], ['', '優', 40], ['在庫予測', '秀', 30], ['', '優', 20]]);
}
function buildSalesMonthCsv() {
  const rows = salesPlanMonthRows(31);
  for (let day = 1; day <= 31; day++) {
    const idx = (day + 3) - 1;
    // 受注計画のサイズの列（いなべ W〜Z。群馬は+28列、南丹は+56列）。3拠点で群馬・南丹も「読めた」拠点になるように、3拠点とも同じ値
    [0, 28, 56].forEach(off => { rows[idx][22 + off] = 20; rows[idx][23 + off] = 40; rows[idx][24 + off] = 10; rows[idx][25 + off] = 60; });
  }
  return toCsvText(rows);
}
function buildSalesRawInabeOrderCsv() {
  const dates = []; for (let i = -10; i < 25; i++) dates.push(addDays(TODAY, i));
  const header = new Array(6).fill('').concat(dates.map(d => dstr(d.getFullYear(), d.getMonth() + 1, d.getDate())));
  const rows = [header];
  [['秀', 10], ['優', 5]].forEach(([g, v]) => { const c = new Array(6).fill(''); c[1] = '重量'; c[4] = g; c[5] = 'L'; dates.forEach(() => c.push(v)); rows.push(c); });
  return toCsvText(rows);
}
// 販売抽出シート（商品別）の「〇〇_実績」タブ。blankDays の日はどの行も空欄（出荷の無い日）。
// bagOnlyDays の日は「D袋」（袋②）の行だけに数字がある（秀・優の行は空欄）
function buildActualTabCsv(site, blankDays, bagOnlyDays) {
  bagOnlyDays = bagOnlyDays || [];
  const days = []; for (let d = 1; d <= 31; d++) days.push(d);
  const rows = [['拠点', '個数/重量(kg)', '区分', '商品', '秀・優・袋・袋２', 'サイズ'].concat(days.map(d => '2026/12/' + String(d).padStart(2, '0')))];
  function item(kind, name, grade, size, v) {
    const empty = d => d >= 11 || blankDays.includes(d) || (bagOnlyDays.includes(d) && name !== 'D袋');
    rows.push([site, '個数', kind, name, grade, size].concat(days.map(d => empty(d) ? '' : 99)));
    rows.push([site, '重量', kind, name, grade, size].concat(days.map(d => empty(d) ? '' : v)));
  }
  item('買取', '秀L 箱', '秀', 'L', 10);
  item('委託', '優 LM', '優', 'L・M', 8);
  item('買取', '優 2L3L', '優', '2L・3L', 6);
  item('市場', '優 S', '優', 'S', 2);
  item('市場', '袋 L', '袋①', 'L', 5);
  item('市場', 'D袋', '袋②', '', 1);
  item('市場', '25g', '', '25g', 3); // サイズが分からない行（どこにも入れない）
  return toCsvText(rows);
}
const SHIP_EXPECT = { 'M': 6, 'L': 14, '秀': 10, '優': 4, '2L': 6, '内訳2L': 3, '内訳3L': 3, '袋': 6, '合計': 32 };
function buildStockUrlCsv() {
  const u = 'https://docs.google.com/spreadsheets/d/' + STOCK_SHEET_ID + '/edit?gid=' + STOCK_SHEET_GID + '#gid=' + STOCK_SHEET_GID;
  return toCsvText([['出荷量', 'いなべ', '群馬', '南丹'], [2026, u, '', ''], [2027, u, '', '']]);
}
function buildHarvestUrlCsv() {
  return toCsvText([
    ['収穫管理表', 'いなべ', '群馬', '南丹'],
    [dstr(2026, 12, 1), 'https://docs.google.com/spreadsheets/d/' + TARGET_SHEET_ID + '/edit#gid=' + TARGET_SHEET_GID, '', ''],
  ]);
}
// 収獲目標値（実際の形）。12/1〜12/8 に数字（12/7 だけ全部 0.00kg）、12/9 から先は 0.00kg（まだ来ていない日）
const WEEK = ['日', '月', '火', '水', '木', '金', '土'];
function buildHarvestTargetCsv() {
  const rows = [['←ここから入力年月を選択', '2026/12/01'], ['収獲目標値', ''], ['日付', '曜日', '総収量', '秀M', '優M', '秀L', '優L', '秀2L', '優2L', '袋1', '袋2']];
  for (let d = 1; d <= 31; d++) {
    const w = WEEK[new Date(2026, 11, d).getDay()];
    const filled = d <= 8 && d !== 7;
    const v = filled ? [10.5, 0, 20, 0, 5, 0, 4, 1] : [0, 0, 0, 0, 0, 0, 0, 0];
    const total = v.reduce((a, b) => a + b, 0);
    rows.push([`26/12/${d}/${w}`, w, total.toFixed(2) + 'kg'].concat(v.map(x => x.toFixed(2) + 'kg')));
  }
  return toCsvText(rows);
}
const HARVEST_EXPECT = { 'M': 10.5, 'L': 20, '2L': 5, '袋': 5 };
function buildDailyTotalCsv() {
  const rows = [['', '見込み1', '2026.12']];
  for (let day = 1; day <= 31; day++) rows.push([String(day), '', 400]);
  return toCsvText(rows);
}

async function setupPage(browser, query, opts) {
  opts = opts || {};
  const context = await browser.newContext({ viewport: { width: opts.width || 1400, height: 1000 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await fixTodayTo(page, TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate());
  await page.route(u => new URL(u).pathname.endsWith('/shiitake-shipment-plan.html'), async route => {
    const res = await route.fetch();
    const html = await res.text();
    const re = /var HARVEST_FORECAST_GAS_URL = '[^']*';/;
    if (!re.test(html)) throw new Error('HARVEST_FORECAST_GAS_URLの定義が見つからない');
    await route.fulfill({ response: res, body: html.replace(re, "var HARVEST_FORECAST_GAS_URL = '" + FAKE_GAS_URL + "';") });
  });
  await page.route(FAKE_GAS_URL + '**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', values: {}, ratio: null }) }));
  await page.route('**/export**', async route => {
    const url = decodeURIComponent(route.request().url());
    let body = '﻿\r\n';
    if (url.includes(STOCK_SHEET_ID) && new RegExp('gid=' + STOCK_SHEET_GID + '(&|$)').test(url)) body = buildStockCsv();
    else if (url.includes(STOCK_SHEET_ID) && url.includes('gid=' + ALLOCATION_SHEET_GID)) body = toCsvText([['key', 'include', 'exclude', 'factor', 'target']]);
    else if (url.includes(DB_SHARE_SHEET_ID) && url.includes('gid=' + GRADE_RATIO_SHEET_GID)) body = buildGradeRatioCsv();
    else if (url.includes(DB_SHARE_SHEET_ID) && url.includes('gid=' + HARVEST_URL_SHEET_GID)) body = buildHarvestUrlCsv();
    else if (url.includes(DB_SHARE_SHEET_ID) && url.includes('gid=' + STOCK_URL_SHEET_GID)) body = buildStockUrlCsv();
    else if (url.includes(SALES_SHEET_ID) && url.includes('gid=' + SALES_INDEX_GID)) body = toCsvText([['年月', 'URL'], ['2026.12', 'https://docs.google.com/spreadsheets/d/' + SALES_SHEET_ID + '/edit#gid=' + SALES_MONTH_GID]]);
    else if (url.includes(SALES_SHEET_ID) && url.includes('gid=' + SALES_MONTH_GID)) body = buildSalesMonthCsv();
    else if (url.includes(SALES_RAW_SHEET_ID) && url.includes('gid=' + SALES_RAW_INABE_ORDER_GID)) body = buildSalesRawInabeOrderCsv();
    else if (url.includes(SALES_RAW_SHEET_ID) && url.includes('gid=' + ACTUAL_GID['いなべ'])) body = buildActualTabCsv('いなべ', [6], [9]);
    else if (url.includes(SALES_RAW_SHEET_ID) && url.includes('gid=' + ACTUAL_GID['群馬'])) body = buildActualTabCsv('群馬', []);
    else if (url.includes(SALES_RAW_SHEET_ID) && url.includes('gid=' + ACTUAL_GID['南丹'])) body = buildActualTabCsv('南丹', []);
    else if (url.includes(TARGET_SHEET_ID) && url.includes('gid=' + TARGET_SHEET_GID)) body = buildHarvestTargetCsv();
    else if (url.includes(HARVEST_DAILY_TOTAL_SHEET_ID) && url.includes('gid=' + HARVEST_DAILY_TOTAL_GID)) body = buildDailyTotalCsv();
    await route.fulfill({ status: 200, contentType: 'text/csv; charset=utf-8', body });
  });
  await page.goto(PAGE_URL + query);
  await page.waitForSelector('#table1');
  await settle(page);
  return { page, errors, context };
}

const ALL_TABLES = ['table1', 'table2', 'table2detail', 'table3', 'table3detail', 'table1actual', 'table2actual', 'table3actual'];
async function settle(page) {
  await page.waitForLoadState('networkidle');
  let prev = null;
  for (let i = 0; i < 40; i++) {
    const snap = await page.evaluate(ids => ids.map(id => { const t = document.getElementById(id); return t ? t.tBodies[0].textContent : ''; }).join('|'), ALL_TABLES);
    if (snap === prev && i >= 2) return;
    prev = snap;
    await page.waitForTimeout(300);
  }
}

// 表の行（サイズの名前 → 日の列の文字の配列。[0]＝左の在庫や実績、[1]＝比率、[2+o]＝o日後）。拠点の内訳の行は除く
async function readTable(page, id) {
  return page.evaluate(id => {
    const out = {};
    document.getElementById(id).querySelectorAll('tbody tr').forEach(tr => {
      if (tr.hasAttribute('data-site-breakdown')) return;
      const th = tr.querySelector('th');
      let label = tr.getAttribute('data-row-label') || (th ? th.textContent.trim() : '');
      const m = label.match(/^(合計|内訳2L|内訳3L|2L|秀|優|袋|M|L)/);
      label = m ? m[1] : label;
      if (label in out) return; // 3拠点の拠点別：最初（3拠点の合計のまとまり）だけ
      out[label] = Array.from(tr.querySelectorAll('td')).map(td => ({ text: td.textContent.trim(), cls: td.className }));
    });
    return out;
  }, id);
}
function num(t) { const n = parseFloat(String(t).replace(/,/g, '')); return isNaN(n) ? null : n; }
function r1(v) { return Math.round(v * 10) / 10; }
async function sectionsHidden(page) {
  return page.evaluate(() => ['shipActualSection', 'harvestActualSection', 'stockActualSection'].map(id => {
    const el = document.getElementById(id); return !el || el.hidden || getComputedStyle(el).display === 'none';
  }));
}

async function main() {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });

  // ---- ① 開き閉じと URL ----
  {
    const { page, errors, context } = await setupPage(browser, '?base=' + BASE);
    const btn = page.locator('#planViewToggle button', { hasText: '予定＋実績' });
    const info = await btn.evaluate(b => ({ disabled: b.disabled, aria: b.getAttribute('aria-disabled'), soon: b.classList.contains('soon') }));
    check('①「予定＋実績」のボタンは押せる（disabled・aria-disabled・soon なし）', !info.disabled && info.aria !== 'true' && !info.soon, info);
    check('① 開いたときは3つのパネルが閉じている', (await sectionsHidden(page)).every(Boolean), await sectionsHidden(page));
    // 表を右へずらしてから開く → 開いた表もほかの表と同じ位置
    await page.evaluate(() => window.__test.setSharedScrollLeft(200));
    await btn.click();
    await settle(page);
    const lefts = await page.evaluate(() => Array.from(document.querySelectorAll('.table-scroll')).map(e => Math.round(e.scrollLeft)));
    check('① 開いた表も、ほかの表と同じ横の位置になる', lefts.length === 8 && lefts.every(x => x === lefts[0]) && lefts[0] > 0, lefts);
    check('① 押すと3つのパネルが開く', (await sectionsHidden(page)).every(x => !x), await sectionsHidden(page));
    check('① URL に planView=actual が付く', new URL(page.url()).searchParams.get('planView') === 'actual', page.url());
    const order = await page.evaluate(() => {
      const ids = ['table1', 'table1actual', 'table2', 'table2detail', 'table2actual', 'table3', 'table3detail', 'table3actual'];
      const ys = ids.map(id => document.getElementById(id).getBoundingClientRect().top + window.scrollY);
      return ys.every((y, i) => i === 0 || y > ys[i - 1]);
    });
    check('① 出荷は在庫・出荷予定の下、収穫は収穫予測の詳細の下、在庫は在庫予測の詳細の下', order, null);
    // 基準日を変えても開いたまま
    await page.evaluate(() => { const i = document.getElementById('refDateInput'); i.value = '2026-12-06'; i.dispatchEvent(new Event('change', { bubbles: true })); });
    await settle(page);
    check('① 基準日を変えても開いたまま', (await sectionsHidden(page)).every(x => !x) && new URL(page.url()).searchParams.get('planView') === 'actual', await sectionsHidden(page));
    await page.reload();
    await page.waitForSelector('#table1');
    await settle(page);
    check('① リロードしても開いたまま', (await sectionsHidden(page)).every(x => !x), await sectionsHidden(page));
    await page.locator('#planViewToggle button', { hasText: /^予定$/ }).click();
    await page.waitForTimeout(200);
    check('①「予定」で閉じる', (await sectionsHidden(page)).every(Boolean), await sectionsHidden(page));
    check('①「予定」で URL から planView が消える', !new URL(page.url()).searchParams.has('planView'), page.url());
    await page.evaluate(() => { const i = document.getElementById('refDateInput'); i.value = '2026-12-07'; i.dispatchEvent(new Event('change', { bubbles: true })); });
    await settle(page);
    check('① 閉じたまま基準日を変えても閉じたまま', (await sectionsHidden(page)).every(Boolean), await sectionsHidden(page));
    check('① エラーが出ない', errors.length === 0, errors);
    await context.close();
  }

  // ---- ②〜⑤ 基準日 12/05、予定＋実績 ----
  {
    const { page, errors, context } = await setupPage(browser, '?base=' + BASE + '&planView=actual');
    const marks = await page.evaluate(() => {
      const tr = document.querySelector('#table1actual thead tr');
      return Array.from(tr.children).slice(3).map(th => th.getAttribute('data-actual-mark') || '');
    });
    check('② 12/05〜12/10 の見出しに「実績」の印、12/11 から印なし（出荷）',
      marks.length === DAYS && marks.every((m, o) => o < ACTUAL_N ? m === '実績' : m === ''), marks);
    const marks23 = await page.evaluate(() => ['table2actual', 'table3actual'].map(id => Array.from(document.querySelector('#' + id + ' thead tr').children).slice(3).map(th => th.getAttribute('data-actual-mark') || '')));
    check('② 収穫・在庫も同じ列に印', marks23.every(ms => ms.every((m, o) => o < ACTUAL_N ? m === '実績' : m === '')), marks23);
    const upperMarks = await page.evaluate(() => Array.from(document.querySelector('#table1 thead tr').children).filter(th => th.hasAttribute('data-actual-mark')).length);
    check('② 上のパネルには印を付けない', upperMarks === 0, upperMarks);

    const t1 = await readTable(page, 'table1'), a1 = await readTable(page, 'table1actual');
    // 色：出荷（在庫・出荷予定と予定＋実績の出荷）はオレンジ系、収穫は黄色系のまま
    const colors = await page.evaluate(() => {
      const bg = el => el ? getComputedStyle(el).backgroundColor : null;
      const of = id => { const t = document.getElementById(id); const rows = [...t.tBodies[0].rows];
        return { head: bg(t.querySelector('thead th:not(.today-col)')), today: bg(t.querySelector('thead th.today-col')), size: bg(rows[0].cells[1]), total: bg(rows[rows.length - 1].cells[1]), grade: bg(t.querySelector('tbody tr.grade-row td')) }; };
      return { t1: of('table1'), a1: of('table1actual'), t2: of('table2'), a2: of('table2actual') };
    });
    check('② 色：予定＋実績の出荷は在庫・出荷予定と同じオレンジ系（見出し #fdead9・M の行 #fdf8f4・合計 #f6e9dd・秀・優のグレーはそのまま）',
      JSON.stringify(colors.t1) === JSON.stringify(colors.a1) && colors.t1.head === 'rgb(253, 234, 217)' && colors.t1.today === 'rgb(253, 234, 217)'
      && colors.t1.size === 'rgb(253, 248, 244)' && colors.t1.total === 'rgb(246, 233, 221)' && colors.t1.grade === 'rgb(232, 232, 226)', colors);
    check('② 色：収穫（上のパネル・予定＋実績）は黄色系のまま（見出し #fbecc2）で、出荷と違う色', colors.t2.head === 'rgb(251, 236, 194)' && colors.a2.head === colors.t2.head && colors.t2.head !== colors.t1.head, colors);
    const t2 = await readTable(page, 'table2'), a2 = await readTable(page, 'table2actual');
    const t3 = await readTable(page, 'table3'), a3 = await readTable(page, 'table3actual');
    // 出荷
    const sameCols = (t, a, from) => Object.keys(t).every(l => a[l] && t[l].every((c, i) => (i < 2 || i >= from) ? a[l][i].text === c.text : true));
    check('② 出荷：左の列と予定の列（12/11〜）は上のパネルと同じ', sameCols(t1, a1, 2 + ACTUAL_N), { t1: t1['M'] && t1['M'].map(c => c.text), a1: a1['M'] && a1['M'].map(c => c.text) });
    const shipOk = [];
    for (let o = 0; o < ACTUAL_N; o++) {
      const day = 5 + o;
      Object.keys(SHIP_EXPECT).forEach(l => {
        const t = a1[l] ? a1[l][2 + o].text : '(行なし)';
        // 12/09 は D袋（袋②）だけ：袋 1・合計 1、秀・優はほかの出荷があるので 0、ほかのサイズは「－」
        const want = day === 6 ? '－' : day === 9 ? ({ '袋': 1, '合計': 1, '秀': 0, '優': 0 }[l] ?? '－') : SHIP_EXPECT[l];
        const ok = want === '－' ? t === '－' : num(t) === want;
        if (!ok) shipOk.push({ day, l, t, want });
      });
    }
    check('③ 出荷の実績：重量の行だけ、L・M は半分ずつ、2L・3L は 2L（内訳は半分ずつ）、S は M、袋①②は袋、分からないサイズは入れない、秀・優は L の決まり。12/06（出荷なし）は「－」、12/09（秀・優の行は空欄で袋②だけ）は秀・優が 0', shipOk.length === 0, shipOk.slice(0, 6));
    // 収穫
    check('② 収穫：左の列と予定の列は上のパネルと同じ', sameCols(t2, a2, 2 + ACTUAL_N), null);
    const hv = [];
    for (let o = 0; o < ACTUAL_N; o++) {
      const day = 5 + o;
      ['M', 'L', '2L', '袋', '秀', '優', '合計'].forEach(l => {
        const t = a2[l] ? a2[l][2 + o].text : '(行なし)';
        let want;
        if (l === '秀' || l === '優' || day > 8) want = '－';
        else if (day === 7) want = 0;
        else want = l === '合計' ? 40.5 : HARVEST_EXPECT[l];
        const ok = want === '－' ? t === '－' : num(t) === want;
        if (!ok) hv.push({ day, l, t, want });
      });
    }
    check('④ 収穫の実績：日ごとの値、12/07 の 0 は 0、最後に数字が入っている日（12/08）より後は「－」、秀・優は「－」', hv.length === 0, hv.slice(0, 6));
    // 在庫
    check('⑤ 在庫：左の列は上のパネルと同じ', Object.keys(t3).every(l => a3[l] && a3[l][0].text === t3[l][0].text && a3[l][1].text === t3[l][1].text), null);
    const stockWant = d => ({ 'M': d === 8 ? 0 : 80 + d, 'L': 160, '2L': 20, '袋': 15 });
    const sv = [];
    for (let o = 0; o < ACTUAL_N; o++) {
      const d = 5 + o, w = stockWant(d);
      w['秀'] = r1(w['L'] * 0.3); w['優'] = r1(w['L'] * 0.2); w['合計'] = w['M'] + w['L'] + w['2L'] + w['袋'];
      Object.keys(w).forEach(l => { const t = a3[l] ? a3[l][2 + o].text : '(行なし)'; if (num(t) !== w[l]) sv.push({ d, l, t, want: w[l] }); });
    }
    check('⑤ 在庫の実績：その日の列の製品在庫＋生在庫（空欄は0）、秀・優は L×在庫予測の比率、合計は M＋L＋2L＋袋', sv.length === 0, sv.slice(0, 6));
    // 予定の列：昨日（12/10）の合計を左の在庫比率で分けて、上のパネルの収穫予測を足し出荷予定を引く
    const yTotal = 90 + 160 + 20 + 15;
    const baseV = {}; let baseTotal = 0;
    ['M', 'L', '2L', '袋'].forEach(s => { baseV[s] = num(t3[s][0].text) || 0; baseTotal += baseV[s]; });
    check('⑤（前提）上のパネルの在庫実績（12/04）が読めている', baseV['M'] === 84 && baseV['L'] === 160, baseV);
    const pv = [];
    const prev = {};
    ['M', 'L', '2L', '袋'].forEach(s => { prev[s] = yTotal * baseV[s] / baseTotal; });
    prev['秀'] = prev['L'] * 0.3; prev['優'] = prev['L'] * 0.2;
    for (let o = ACTUAL_N; o < DAYS; o++) {
      Object.keys(prev).forEach(s => {
        const h = num(t2[s][2 + o].text) || 0, sh = num(t1[s][2 + o].text) || 0;
        const v = r1(prev[s] + h - sh);
        prev[s] = v;
        const t = a3[s][2 + o].text;
        if (num(t) !== v) pv.push({ o, s, t, want: v });
      });
      const tot = ['M', 'L', '2L', '袋'].reduce((a, s) => a + num(a3[s][2 + o].text), 0);
      if (Math.abs(num(a3['合計'][2 + o].text) - tot) > 0.05) pv.push({ o, s: '合計', t: a3['合計'][2 + o].text, want: tot });
    }
    check('⑤ 在庫の予定（12/11〜）：昨日の実績の合計を在庫比率で分け、収穫予測を足し出荷予定を引く（秀・優も）、合計は4サイズの和', pv.length === 0, pv.slice(0, 6));
    const colorOk = a3['M'].slice(2 + ACTUAL_N).every(c => /\b(pos|neg)\b/.test(c.cls) || /zero/.test(c.cls));
    check('⑤ 在庫の予定の列は在庫予測と同じくプラス・マイナスの色', colorOk, a3['M'].map(c => c.cls));
    const actColor = a3['合計'].slice(2, 2 + ACTUAL_N).every(c => !/\b(pos|neg)\b/.test(c.cls));
    check('⑤ 在庫の実績の列の合計にはプラス・マイナスの色を付けない', actColor, a3['合計'].map(c => c.cls));
    check('②〜⑤ エラーが出ない', errors.length === 0, errors);

    // ⑧ 分け方の関数
    const split = await page.evaluate(() => {
      const f = window.__test.splitShipActualRow;
      const s = r => r.map(p => p.key + ':' + p.share).join(',');
      return {
        LM: s(f('優', 'L・M')), L23: s(f('秀', '2L・3L')), S: s(f('優', 'S')), bag1: s(f('袋①', 'L')), bag2: s(f('袋②', '')),
        L: s(f('秀', 'L')), zen: s(f('秀', 'Ｌ')), unknown: s(f('', '25g')), blank: s(f('秀', '')),
      };
    });
    check('⑧ splitShipActualRow：L・M／2L・3L／S／袋①②／全角／分からないサイズ',
      split.LM === 'L:0.5,M:0.5' && split.L23 === '2L:0.5,sub2L:0.5,2L:0.5,sub3L:0.5' && split.S === 'M:1' && split.bag1 === '袋:1' && split.bag2 === '袋:1'
      && split.L === 'L:1' && split.zen === 'L:1' && split.unknown === '' && split.blank === '', split);
    await context.close();
  }

  // ---- ⑥ 基準日＝今日：実績の列なし ----
  {
    const { page, errors, context } = await setupPage(browser, '?base=2026-12-11&planView=actual');
    const marks = await page.evaluate(() => document.querySelectorAll('.actual-panel th[data-actual-mark]').length);
    check('⑥ 基準日＝今日：実績の印なし', marks === 0, marks);
    const pairs = [['table1', 'table1actual'], ['table2', 'table2actual'], ['table3', 'table3actual']];
    const diffs = [];
    for (const [a, b] of pairs) {
      const ta = await readTable(page, a), tb = await readTable(page, b);
      Object.keys(tb).forEach(l => tb[l].forEach((c, i) => { if (!ta[l] || ta[l][i].text !== c.text) diffs.push({ b, l, i, want: ta[l] && ta[l][i].text, got: c.text }); }));
    }
    check('⑥ 基準日＝今日：3つの表は上のパネルと同じ数字', diffs.length === 0, diffs.slice(0, 5));
    check('⑥ エラーが出ない', errors.length === 0, errors);
    await context.close();
  }

  // ---- ⑦ 3拠点 ----
  {
    const { page, context } = await setupPage(browser, '?site=' + encodeURIComponent('3拠点') + '&base=' + BASE + '&planView=actual');
    // 3拠点の読み込みの終わり（拠点ごとの画面の枠が消える）を待つ（verify_shipment_plan_three_sites.js と同じ）
    await page.waitForFunction(() => window.__threeSitesLoadMs != null && !document.querySelector('#threeSitesFrames iframe'), null, { timeout: 150000 });
    await settle(page);
    check('⑦ 3拠点：予定＋実績のパネルが開いている', (await sectionsHidden(page)).every(x => !x), await sectionsHidden(page));
    const a1 = await readTable(page, 'table1actual');
    const m5 = a1['M'] && a1['M'][2], m6 = a1['M'] && a1['M'][3];
    // 12/05：3拠点とも 6、12/06：いなべは出荷なし（「－」）→ 群馬・南丹の 6＋6
    check('⑦ 3拠点：12/05 の出荷の実績 M は3拠点の和（18.0）', m5 && num(m5.text) === 18, m5);
    check('⑦ 3拠点：いなべの出荷の無い日（12/06）は0として足す（12.0）、薄くしない', m6 && num(m6.text) === 12 && !/partial-sum/.test(m6.cls), m6);
    const bySite = await page.evaluate(() => document.querySelectorAll('#table1actual tr[data-site-breakdown]').length);
    check('⑦ 3拠点（拠点別）：拠点ごとの行がある', bySite > 0, bySite);
    const mark = await page.evaluate(() => Array.from(document.querySelector('#table1actual thead tr').children).slice(3).map(th => th.getAttribute('data-actual-mark') || ''));
    check('⑦ 3拠点：実績の列に印', mark.every((m, o) => o < ACTUAL_N ? m === '実績' : m === ''), mark);
    // サイズ別
    await page.goto(PAGE_URL + '?site=' + encodeURIComponent('3拠点') + '&view=size&base=' + BASE + '&planView=actual');
    // 3拠点の読み込みの終わり（拠点ごとの画面の枠が消える）を待つ（verify_shipment_plan_three_sites.js と同じ）
    await page.waitForFunction(() => window.__threeSitesLoadMs != null && !document.querySelector('#threeSitesFrames iframe'), null, { timeout: 150000 });
    await settle(page);
    const s1 = await readTable(page, 'table1actual');
    check('⑦ 3拠点（サイズ別）：12/05 の M は 18.0、12/06 は 12.0', s1['M'] && num(s1['M'][2].text) === 18 && num(s1['M'][3].text) === 12, s1['M'] && s1['M'].slice(0, 5));
    await context.close();
  }

  await browser.close();
  const ok = results.filter(r => r.ok).length, ng = results.length - ok;
  console.log(`\n${ng === 0 ? 'すべてOK' : 'NGあり'} (OK ${ok} / NG ${ng})`);
  process.exit(ng === 0 ? 0 : 1);
}
main().catch(e => { console.error(e); process.exit(1); });
