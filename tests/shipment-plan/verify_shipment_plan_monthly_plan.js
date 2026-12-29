// 椎茸 日々の過不足確認シート（shiitake-shipment-plan.html）の「出荷量：月初計画」の検証。
// 実際のスプレッドシート・GASには触れず、page.route() でCSVとGASの応答を実際のシートの形でまねる。
// 販売予実抽出シートの月タブは 2026.12・2027.1 の形（1拠点＝販売形態の側の月初・修正・受注 → サイズの側の
// 月初・修正・受注（M・L・2L・3L・袋）→ 出荷実績。いなべ・群馬・南丹の順）。2027.1 のいなべ・群馬は
// 受注計画・修正計画が空欄で、月初計画だけ入っている（実際のシートと同じ）。
// 「今日」＝2026-12-25、基準日＝2026-12-25 → 19日分（12/25〜1/12）で 12月と1月のタブをまたぐ。
// 確かめること：
//  ① 月初計画を選ぶと、毎日 月初計画の列を読む（受注計画・修正計画への切り替えはしない）。2L＝2L＋3L、内訳の2L・3L
//  ② 秀・優は「－」（受注のときは販売抽出シート（商品別）の受注タブの値）
//  ③ URL に ship=monthly が付き、開き直しても月初計画のまま。受注に戻すと ship が消える。MRP修正は ship=mrp のまま
//  ④ 在庫予測の計算にも月初計画を使う（受注との差＝出荷予定の差の積み上げ）
//  ⑤ 月初計画の見出しが無い月・拠点：月初計画のときだけ「－」と注意。受注・MRP修正は今までどおり（注意なし）
//  ⑥ 3拠点の画面：3つの拠点の画面を ship=monthly で開き、合計が拠点ごとの月初計画の合計
//  ⑦ ボタンの title・3つのボタンでも見出しが崩れない（PC 1280px・スマホ 390px）
// 実行：dashboard フォルダを 8812 番で配信してから
//       node tests/shipment-plan/verify_shipment_plan_monthly_plan.js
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
const BASE_ISO = '2026-12-25';
const baseline = new Date(2026, 11, 25);
const stockDate = addDays(baseline, -1); // 在庫は前日（12/24）

const DB_SHARE_SHEET_ID = '1Hy74BTGp25GwOiomNeYCFQWD3jkdFKDa5aJ6FETP9Tg';
const STOCK_URL_SHEET_GID = '717295394';
const HARVEST_URL_SHEET_GID = '1996914203';
const SALES_SHEET_ID = '18zyC0JwVyaW3i18LQdvHQeDpEcfzM8iolhclgNocrnM';
const SALES_INDEX_GID = '538861653';
const DEC_MONTH_GID = '333333312';
const JAN_MONTH_GID = '333333301';
const SALES_RAW_SHEET_ID = '17DD5aRxc9bv8uZzEfnK_Q9IGOvQVH4ieJU1c-qu7dOc';
const ORDER_GID = { 'いなべ': '545062393', '群馬': '1218802781', '南丹': '24647903' };
const INABE_STOCK_SHEET_ID = 'FAKE_INABE_MP_STOCK_SHEET_ID';
const GUNMA_STOCK_SHEET_ID = 'FAKE_GUNMA_MP_STOCK_SHEET_ID';
const FAKE_GAS_URL = 'https://script.google.com/macros/s/TEST_MONTHLY_PLAN/exec';

// ===== 販売予実抽出シートの月タブ（2026.12・2027.1 の形） =====
const SIZES = ['M', 'L', '2L', '3L', '袋'];
// opts.drop：{ 拠点: ['月初計画'] } のように、見出しごと無い版（列ごと消す）
function monthSheetRows(maxDay, opts) {
  const FORMS = ['買取', '市場', '委託', '全体'];
  const GROUPS = [['月初計画', FORMS], ['修正計画', FORMS], ['受注計画', FORMS], ['月初計画', SIZES], ['修正計画', SIZES], ['受注計画', SIZES], ['出荷実績', FORMS]];
  const head = [['', '拠点'], ['', '版'], ['', '販売形態/サイズ']];
  const colOf = {};
  SITES.forEach(site => GROUPS.forEach(([ver, names]) => {
    if (opts && opts.drop && (opts.drop[site] || []).includes(ver)) return;
    names.forEach((n, k) => {
      colOf[site + '|' + ver + '|' + n] = head[0].length;
      head[0].push(k === 0 && ver === GROUPS[0][0] ? site : site); head[1].push(k === 0 ? ver : ''); head[2].push(n);
    });
  }));
  const width = head[0].length;
  const rows = head;
  for (let day = 1; day <= maxDay; day++) { const r = new Array(width).fill(''); r[0] = day === 1 ? '日付' : ''; r[1] = String(day); rows.push(r); }
  const total = new Array(width).fill(''); total[1] = '合計'; rows.push(total);
  return { rows, colOf };
}
// 値：版ごとに違う数字にして、どの版を読んだか分かるようにする（月初＝300台・修正＝200台・受注＝100台）
const VER_BASE = { '受注計画': 100, '修正計画': 200, '月初計画': 300 };
const SITE_ADD = { 'いなべ': 0, '群馬': 1000, '南丹': 2000 };
const SIZE_ADD = { M: 0, L: 10, '2L': 20, '3L': 0.5, '袋': 30 };
function planValue(site, ver, size, month, day) {
  if (site === '群馬' && size === '3L') return '';                 // 群馬の 3L は空
  if (month === 1 && site !== '南丹' && ver !== '月初計画') return ''; // 2027.1 のいなべ・群馬は月初計画だけ
  return SITE_ADD[site] + VER_BASE[ver] + SIZE_ADD[size] + day + (month === 1 ? 40 : 0);
}
function buildMonthCsv(month, opts) {
  const maxDay = 31;
  const { rows, colOf } = monthSheetRows(maxDay, opts);
  for (let day = 1; day <= maxDay; day++) {
    SITES.forEach(site => ['受注計画', '修正計画', '月初計画'].forEach(ver => SIZES.forEach(size => {
      const c = colOf[site + '|' + ver + '|' + size];
      if (c !== undefined) rows[(day + 3) - 1][c] = planValue(site, ver, size, month, day);
    })));
  }
  return toCsvText(rows);
}
function buildSalesIndexCsv() {
  const u = gid => 'https://docs.google.com/spreadsheets/d/' + SALES_SHEET_ID + '/edit#gid=' + gid;
  return toCsvText([['年月', 'URL'], ['2026.12', u(DEC_MONTH_GID)], ['2027.1', u(JAN_MONTH_GID)]]);
}
// 拠点_受注（販売抽出シート(商品別)）：1行目＝日付、B列="重量"・E列=grade・F列=サイズ。秀＝6・優＝4（毎日）
function buildRawOrderCsv() {
  const dates = []; for (let i = -1; i <= 20; i++) dates.push(addDays(baseline, i));
  const rows = [new Array(6).fill('').concat(dates.map(d => dstr(d.getFullYear(), d.getMonth() + 1, d.getDate())))];
  const row = (grade, v) => { const c = new Array(6).fill(''); c[1] = '重量'; c[4] = grade; c[5] = 'L'; dates.forEach(() => c.push(v)); rows.push(c); };
  row('秀', 6); row('優', 4);
  return toCsvText(rows);
}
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
const INABE_STOCK = { M: [5000, 3000], L: [10000, 6000], '2L': [2000, 1000], '袋': [1500, 500] };
const GUNMA_STOCK = { M: [3170, 4000], L: [8510, 2000], '2L': [1404, 5000], '袋': [870, 4000] };
function buildStockUrlCsv() {
  const u = (id) => 'https://docs.google.com/spreadsheets/d/' + id + '/edit?gid=0#gid=0';
  return toCsvText([['出荷量', 'いなべ', '群馬', '南丹'], ['2025'], ['2026', u(INABE_STOCK_SHEET_ID), u(GUNMA_STOCK_SHEET_ID), ''], ['2027']]);
}
function csvFor(url, opts) {
  const has = (id, gid) => url.includes(id) && url.includes('gid=' + gid);
  if (has(DB_SHARE_SHEET_ID, STOCK_URL_SHEET_GID)) return buildStockUrlCsv();
  if (has(INABE_STOCK_SHEET_ID, '0')) return buildSimpleStockCsv(INABE_STOCK);
  if (has(GUNMA_STOCK_SHEET_ID, '0')) return buildSimpleStockCsv(GUNMA_STOCK);
  if (has(SALES_SHEET_ID, SALES_INDEX_GID)) return buildSalesIndexCsv();
  if (has(SALES_SHEET_ID, DEC_MONTH_GID)) return buildMonthCsv(12, opts.dec);
  if (has(SALES_SHEET_ID, JAN_MONTH_GID)) return buildMonthCsv(1, opts.jan);
  if (SITES.some(s => has(SALES_RAW_SHEET_ID, ORDER_GID[s]))) return buildRawOrderCsv();
  return '﻿\r\n';
}

async function setupPage(browser, query, opts) {
  opts = opts || {};
  const context = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 900 } });
  const page = await context.newPage();
  await fixTodayTo(page, 2026, 11, 25);
  const log = { errors: [], frames: [] };
  page.on('pageerror', e => log.errors.push(e.message));
  await page.route(/shiitake-shipment-plan[.]html/, async route => {
    const url = decodeURIComponent(route.request().url());
    if (url.includes('embed=3sites')) log.frames.push(url);
    const res = await route.fetch();
    const src = await res.text();
    const re = /var HARVEST_FORECAST_GAS_URL = '[^']*';/;
    await route.fulfill({ response: res, body: src.replace(re, "var HARVEST_FORECAST_GAS_URL = '" + FAKE_GAS_URL + "';") });
  });
  await page.route(FAKE_GAS_URL + '**', async route => {
    const req = route.request();
    if (req.method() === 'POST') { await route.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"ok"}' }); return; }
    const q = Object.fromEntries(new URL(req.url()).searchParams);
    let body = { status: 'ok', values: {} };
    if (q.action === 'loadRatio') body = { status: 'ok', ratio: null };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.route('**/export**', async route => {
    const url = decodeURIComponent(route.request().url());
    await route.fulfill({ status: 200, contentType: 'text/csv; charset=utf-8', body: csvFor(url, opts) });
  });
  await page.goto(PAGE_URL + query);
  await page.waitForSelector('#table1');
  return { page, log };
}
async function waitSiteRender(page) {
  await page.waitForFunction(() => !!window.__shipmentPlanLastRender, null, { timeout: 60000 });
  await page.evaluate(async () => { let last; do { last = window.__shipmentPlanLastRender; await last; } while (last !== window.__shipmentPlanLastRender); });
  await page.waitForTimeout(400);
  await page.evaluate(async () => { let last; do { last = window.__shipmentPlanLastRender; await last; } while (last !== window.__shipmentPlanLastRender); });
}
async function waitThreeSites(page, prevMs) {
  await page.waitForFunction(p => window.__threeSitesLoadMs != null && window.__threeSitesLoadMs !== p && !document.querySelector('#threeSitesFrames iframe'), prevMs === undefined ? null : prevMs, { timeout: 120000 });
  await page.waitForTimeout(300);
}
// 出荷予定（table1）の 19日分：{ M: [...], L, 2L, sub2L, sub3L, 袋, 秀, 優 }
async function shipments(page) {
  return page.evaluate(() => {
    const out = {};
    ['M', 'L', '2L', 'sub2L', 'sub3L', '袋', '秀', '優'].forEach(s => {
      out[s] = [];
      for (let o = 0; o < 19; o++) { const el = document.querySelector('[data-shipment="' + s + '"][data-shipment-offset="' + o + '"]'); out[s].push(el ? el.textContent.trim() : null); }
    });
    return out;
  });
}
// 在庫予測（table3）の行（M・L・2L・袋）の日の列
async function stockForecast(page) {
  return page.evaluate(() => {
    const out = {};
    [...document.getElementById('table3').tBodies[0].rows].forEach(tr => {
      const t = tr.querySelector('th').textContent.trim();
      if (['M', 'L', '2L', '袋'].includes(t)) out[t] = [...tr.cells].slice(3).map(c => c.textContent.trim());
    });
    return out;
  });
}
async function clickShip(page, src) { await page.click('#shipSourceToggle button[data-ship-source="' + src + '"]'); await page.waitForTimeout(100); await waitSiteRender(page); }
// 出荷予定のマスはカンマを付けず小数1桁（画面の fmtStockNumber と同じ）
const fmt = v => v === '' || v === null ? '－' : Number(v).toFixed(1);
const num = t => t === '－' ? null : Number(String(t).replace(/,/g, ''));
const dayOf = o => addDays(baseline, o);
// 期待する出荷予定（拠点・版・オフセット）
function expectShip(site, ver, o) {
  const d = dayOf(o), m = d.getMonth() + 1, day = d.getDate();
  const v = s => planValue(site, ver, s, m, day);
  const l2 = v('2L'), l3 = v('3L');
  return { M: fmt(v('M')), L: fmt(v('L')), '袋': fmt(v('袋')), sub2L: fmt(l2), sub3L: fmt(l3), '2L': l2 === '' && l3 === '' ? '－' : fmt((Number(l2) || 0) + (Number(l3) || 0)) };
}
async function note(page) { return page.evaluate(() => { const e = document.getElementById('table1ShipmentNote'); return e.hidden ? '' : e.textContent; }); }

async function main() {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const Q = s => '?site=' + encodeURIComponent(s) + (s === '3拠点' ? '&view=size' : '') + '&base=' + BASE_ISO; // 3拠点はサイズ別（view=size）で開く

  console.log('=== ① ② ④ いなべ：受注 → 月初計画（12月と1月をまたぐ） ===');
  const { page, log } = await setupPage(browser, Q('いなべ'));
  await waitSiteRender(page);
  const btn = await page.$$eval('#shipSourceToggle button', bs => bs.map(b => [b.dataset.shipSource, b.textContent.trim(), b.title, b.classList.contains('active')]));
  check('出荷量のボタンは 受注｜MRP修正｜月初計画 の3つ（既定は受注）', btn.map(b => b[1]).join('｜') === '受注｜MRP修正｜月初計画' && btn[0][3], btn);
  check('月初計画のボタンの title', btn[2] && btn[2][2] === '月初計画（販売予実抽出シートの月初計画）で見る。秀・優は「－」になります', btn[2]);
  const ord = await shipments(page);
  const stOrd = await stockForecast(page);
  // 受注：12月は受注計画、1月（いなべは受注・修正とも空欄）は月初計画にさかのぼる
  check('受注：12/25 は受注計画の値・秀優あり（今までどおり）', ord.M[0] === expectShip('いなべ', '受注計画', 0).M && ord['秀'][0] === '6.0' && ord['優'][0] === '4.0', [ord.M[0], ord['秀'][0]]);
  // 2026-12-25 から、受注計画・修正計画が全部空欄の日は月初計画までさかのぼる（前は「－」）
  check('受注：1/1 以降（受注・修正とも空欄）は月初計画にさかのぼる（M・秀優「－」）', ord.M.slice(7).every((v, i) => v === expectShip('いなべ', '月初計画', i + 7).M) && ord['秀'].slice(7).every(v => v === '－'), ord.M.slice(7));
  check('受注のときは注意が出ない', (await note(page)) === '');
  await clickShip(page, 'monthly');
  const mon = await shipments(page);
  const bad = [];
  for (let o = 0; o < 19; o++) {
    const e = expectShip('いなべ', '月初計画', o);
    ['M', 'L', '2L', 'sub2L', 'sub3L', '袋'].forEach(s => { if (mon[s][o] !== e[s]) bad.push([o, s, mon[s][o], e[s]]); });
  }
  check('月初計画：19日分（12/25〜1/12）すべて月初計画の列の値（2L＝2L＋3L、内訳の2L・3L）', bad.length === 0, bad.slice(0, 5));
  check('月初計画：12月と1月の両方を読んでいる（12/31 と 1/1）', mon.M[6] === fmt(planValue('いなべ', '月初計画', 'M', 12, 31)) && mon.M[7] === fmt(planValue('いなべ', '月初計画', 'M', 1, 1)), [mon.M[6], mon.M[7]]);
  check('月初計画：秀・優は毎日「－」', mon['秀'].every(v => v === '－') && mon['優'].every(v => v === '－'), [mon['秀'], mon['優']]);
  check('月初計画：注意は出ない', (await note(page)) === '');
  await page.waitForTimeout(200);
  check('URL に ship=monthly が付く', /[?&]ship=monthly(&|$)/.test(page.url()), page.url());
  // 在庫予測：受注との差＝出荷予定の差の積み上げ（12月の日だけ。1月は受注が「－」）
  const stMon = await stockForecast(page);
  const badSt = [];
  ['M', 'L', '2L', '袋'].forEach(s => {
    let acc = 0;
    for (let o = 0; o < 7; o++) {
      acc += num(mon[s][o]) - num(ord[s][o]);
      const diff = Math.round((num(stMon[s][o]) - num(stOrd[s][o])) * 10) / 10;
      if (Math.abs(diff + acc) > 0.05) badSt.push([s, o, diff, -acc]);
    }
  });
  check('在庫予測も月初計画で計算する（受注との差＝出荷予定の差の積み上げ。12/25〜12/31）', badSt.length === 0 && stMon.M[0] !== stOrd.M[0], badSt.slice(0, 4));
  check('在庫予測：1月も月初計画の出荷予定を引いて続く（受注のときは「－」で止まる日も数字）', stMon.M.slice(7, 19).every(v => v !== '－' && v !== ''), stMon.M.slice(7, 19));

  console.log('=== ③ URL・開き直し・ほかの切り替え ===');
  await page.reload(); await page.waitForSelector('#table1'); await waitSiteRender(page);
  const act = await page.$eval('#shipSourceToggle button.active', b => b.textContent.trim());
  check('開き直しても月初計画のまま（ship=monthly）', act === '月初計画' && (await shipments(page)).M[0] === mon.M[0], act);
  await clickShip(page, 'revised');
  const rev = await shipments(page);
  await page.waitForTimeout(200);
  check('MRP修正：12/25 は修正計画・秀優「－」・URL は ship=mrp（今までどおり）', rev.M[0] === expectShip('いなべ', '修正計画', 0).M && rev['秀'][0] === '－' && /[?&]ship=mrp(&|$)/.test(page.url()), [rev.M[0], page.url()]);
  await clickShip(page, 'order');
  await page.waitForTimeout(200);
  const ord2 = await shipments(page);
  check('受注に戻すと受注の値・秀優ありに戻り、URL から ship が消える', JSON.stringify(ord2) === JSON.stringify(ord) && !/[?&]ship=/.test(page.url()), page.url());
  check('いなべ：エラーが出ない', log.errors.length === 0, log.errors);
  await page.context().close();

  console.log('=== ⑤ 月初計画の見出しが無い月・拠点（2027.1 の群馬） ===');
  {
    const opts = { jan: { drop: { '群馬': ['月初計画'] } } };
    const t = await setupPage(browser, Q('群馬'), opts);
    await waitSiteRender(t.page);
    const o = await shipments(t.page);
    check('受注：見出しが無くても注意は出ない（今までどおり）', (await note(t.page)) === '' && o.M[0] === expectShip('群馬', '受注計画', 0).M, [await note(t.page), o.M[0]]);
    await clickShip(t.page, 'revised');
    const r = await shipments(t.page);
    check('MRP修正：見出しが無くても注意は出ない（今までどおり）', (await note(t.page)) === '' && r.M[0] === expectShip('群馬', '修正計画', 0).M, [await note(t.page), r.M[0]]);
    await clickShip(t.page, 'monthly');
    const m = await shipments(t.page);
    const n = await note(t.page);
    check('月初計画：12月は月初計画の値', m.M.slice(0, 7).every((v, i) => v === expectShip('群馬', '月初計画', i).M), m.M.slice(0, 7));
    check('月初計画：見出しの無い1月は「－」（M・L・2L・内訳・袋）', ['M', 'L', '2L', 'sub2L', 'sub3L', '袋'].every(s => m[s].slice(7).every(v => v === '－')), m.M.slice(7));
    check('月初計画：注意「2027.1：群馬の月初計画の見出しが見つかりません」', n === '販売予実抽出シート 2027.1：群馬の月初計画の見出しが見つかりません（出荷予定を「－」にしています）', n);
    check('群馬の 3L は空（内訳の3Lは「－」、2L＝2Lだけ）', m.sub3L.slice(0, 7).every(v => v === '－') && m['2L'][0] === m.sub2L[0], [m.sub3L[0], m['2L'][0], m.sub2L[0]]);
    check('群馬：エラーが出ない', t.log.errors.length === 0, t.log.errors);
    await t.page.context().close();
  }
  {
    // 月初計画の見出しが無いのは 12月のいなべだけ（1月はある）→ 12月の日だけ「－」
    const t = await setupPage(browser, Q('いなべ') + '&ship=monthly', { dec: { drop: { 'いなべ': ['月初計画'] } } });
    await waitSiteRender(t.page);
    const m = await shipments(t.page);
    check('ship=monthly で開く → 12月（見出しなし）は「－」、1月は月初計画', m.M.slice(0, 7).every(v => v === '－') && m.M[7] === expectShip('いなべ', '月初計画', 7).M, m.M);
    check('注意「2026.12：いなべの月初計画の見出しが見つかりません」', (await note(t.page)) === '販売予実抽出シート 2026.12：いなべの月初計画の見出しが見つかりません（出荷予定を「－」にしています）', await note(t.page));
    await t.page.context().close();
  }

  console.log('=== ⑥ 3拠点の画面 ===');
  {
    const t = await setupPage(browser, Q('3拠点'));
    await waitThreeSites(t.page);
    const prev = await t.page.evaluate(() => window.__threeSitesLoadMs);
    t.log.frames.length = 0;
    await t.page.click('#shipSourceToggle button[data-ship-source="monthly"]');
    await waitThreeSites(t.page, prev);
    check('3拠点：3つの拠点の画面を ship=monthly で開く', t.log.frames.length === 3 && t.log.frames.every(u => /[?&]ship=monthly(&|$)/.test(u)), t.log.frames);
    const sum = await t.page.evaluate(() => {
      const rows = [...document.getElementById('table1').tBodies[0].rows];
      const get = (label, site) => { const tr = rows.find(r => (site ? r.getAttribute('data-site-breakdown') === site && r.dataset.rowLabel === label : !r.hasAttribute('data-site-breakdown') && r.querySelector('th').textContent.trim() === label)); return [...tr.cells].slice(3).map(c => c.textContent.trim()); };
      return { M: get('M'), Mi: get('M', 'いなべ'), Mg: get('M', '群馬'), Mn: get('M', '南丹'), s: get('秀'), y: get('優') };
    });
    const badM = [];
    for (let o = 0; o < 19; o++) {
      const e = ['いなべ', '群馬', '南丹'].map(s => expectShip(s, '月初計画', o).M);
      const total = e.reduce((a, v) => a + num(v), 0);
      if (sum.Mi[o] !== e[0] || sum.Mg[o] !== e[1] || sum.Mn[o] !== e[2] || num(sum.M[o]) !== Math.round(total * 10) / 10) badM.push([o, sum.M[o], sum.Mi[o], sum.Mg[o], sum.Mn[o], e]);
    }
    check('3拠点：M の合計と内訳（いなべ・群馬・南丹）が月初計画（12/25〜1/12）', badM.length === 0, badM.slice(0, 3));
    check('3拠点：秀・優は「－」', sum.s.every(v => v === '－') && sum.y.every(v => v === '－'), [sum.s.slice(0, 3), sum.y.slice(0, 3)]);
    await t.page.waitForTimeout(200);
    check('3拠点：URL に ship=monthly が付く', /[?&]ship=monthly(&|$)/.test(t.page.url()), t.page.url());
    check('3拠点：エラーが出ない', t.log.errors.length === 0, t.log.errors);
    await t.page.context().close();
  }

  console.log('=== ⑦ 見出しが崩れない（PC・スマホ） ===');
  for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    for (const site of ['いなべ', '3拠点']) {
      const t = await setupPage(browser, Q(site), { viewport: vp });
      if (site === '3拠点') await waitThreeSites(t.page); else await waitSiteRender(t.page);
      const m = await t.page.evaluate(() => {
        const tg = document.getElementById('shipSourceToggle');
        const bs = [...tg.querySelectorAll('button')].map(b => b.getBoundingClientRect());
        const r = tg.getBoundingClientRect(), panel = tg.closest('header').getBoundingClientRect();
        return {
          oneRow: bs.every(b => Math.abs(b.top - bs[0].top) < 2) && Math.abs(tg.querySelector('.label').getBoundingClientRect().top + tg.querySelector('.label').getBoundingClientRect().height / 2 - (bs[0].top + bs[0].height / 2)) < 4,
          inside: r.left >= panel.left - 0.5 && r.right <= panel.right + 0.5,
          noWrap: bs.every(b => b.height < 40),
          overflowX: document.documentElement.scrollWidth <= window.innerWidth,
        };
      });
      check(vp.width + 'px・' + site + '：出荷量のボタン3つが1行に並び、画面の上の見出し（2行目）の中に収まる（はみ出しなし）', m.oneRow && m.inside && m.noWrap && m.overflowX, m);
      if (process.env.SHOT_DIR) await t.page.screenshot({ path: process.env.SHOT_DIR + '/head_' + site + '_' + vp.width + '.png', clip: { x: 0, y: 0, width: vp.width, height: Math.min(560, vp.height) } });
      await t.page.context().close();
    }
  }

  await browser.close();
  console.log(ngCount === 0 ? 'すべてOK (OK ' + okCount + ' / NG 0)' : 'NGあり (OK ' + okCount + ' / NG ' + ngCount + ')');
  process.exit(ngCount === 0 ? 0 : 1);
}
main().catch(e => { console.error(e); process.exit(1); });
