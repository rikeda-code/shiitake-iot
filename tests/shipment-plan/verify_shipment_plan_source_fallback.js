// 椎茸 日々の過不足確認シート（shiitake-shipment-plan.html）の「出荷量」の、計画のさかのぼりの検証。
// 受注＝受注計画 → 修正計画 → 月初計画、MRP修正＝修正計画 → 月初計画、月初計画＝月初計画だけ。
// 拠点ごと・日ごとに、M・L・2L・3L・袋 が全部空欄のときだけ次の計画を見る（0 はさかのぼらない）。
// 実際のスプレッドシート・GASには触れず、page.route() でCSVを実際のシートの形でまねる
// （販売予実抽出シートの 2026.12・2027.1 タブの形。verify_shipment_plan_monthly_plan.js と同じ）。
// 「今日」＝基準日＝2026-12-25 → 19日分（12/25〜1/12）。日ごとの入れ方（いなべ・群馬・南丹とも同じ形。2027.1 だけ拠点で違う）：
//   12/25〜12/29 受注あり（修正・月初もあり）／12/28 は修正だけ空欄（月初あり）／12/30 受注は M＝0 だけ（ほかは空欄）／
//   12/31 受注は空欄・修正あり／1/1〜1/3 は3つとも空欄（お正月）／1/4〜 いなべ・群馬は月初だけ、南丹は3つともあり
// 確かめること：
//  ① 受注：日ごとに 受注 → 修正 → 月初 とさかのぼる（0 はさかのぼらない）。秀・優は受注計画の日だけ
//  ② MRP修正：修正 → 月初。月初計画：月初だけ（今のまま）
//  ③ 見出し（列の名前）の印：さかのぼった日だけ「MRP」「月初」（ボタンの最初の計画の日・数字が無い日は出さない）。
//     title は数字のある日は全部。見出しの高さは変わらない
//  ④ 在庫予測も、さかのぼったあとの出荷予定で計算する
//  ⑤ ある計画の見出しが無い拠点は、その計画を飛ばす。どれも無いときだけ「－」と注意
//  ⑥ 3拠点：拠点ごとに違う計画を足す。見出しの印は、どこもさかのぼらない日は無し・さかのぼった拠点の計画が同じならその1つ・
//     違えば「混在」。title は全拠点。内訳の行の印もさかのぼったマスだけ
//  ⑦ PC（1280px）・スマホ（390px）で印が見出しのマスの中に入り、見出しの高さが変わらない
// SHOT_DIR を指定すると、画面の写しを保存する。
// 実行：dashboard フォルダを 8812 番で配信してから
//       node tests/shipment-plan/verify_shipment_plan_source_fallback.js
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
// 値：版ごとに違う数字（月初＝300台・修正＝200台・受注＝100台、拠点で +1000・+2000）。空欄にする日は下の決まり
const VER_BASE = { '受注計画': 100, '修正計画': 200, '月初計画': 300 };
const SITE_ADD = { 'いなべ': 0, '群馬': 1000, '南丹': 2000 };
const SIZE_ADD = { M: 0, L: 10, '2L': 20, '3L': 0.5, '袋': 30 };
function planValue(site, ver, size, month, day) {
  if (site === '群馬' && size === '3L') return '';                       // 群馬の 3L は空
  const v = SITE_ADD[site] + VER_BASE[ver] + SIZE_ADD[size] + day + (month === 1 ? 40 : 0);
  if (month === 12) {
    if (ver === '受注計画' && day === 30) return size === 'M' ? 0 : '';    // 12/30 受注は M＝0 だけ
    if (ver === '受注計画' && day === 31) return '';                       // 12/31 受注は空欄
    if (ver === '修正計画' && day === 28) return '';                       // 12/28 修正は空欄
    // 12/29：いなべは受注が空欄（→ 修正）、群馬は受注・修正とも空欄（→ 月初）。3拠点の見出しは「混在」になる
    if (day === 29 && ver === '受注計画' && site !== '南丹') return '';
    if (day === 29 && ver === '修正計画' && site === '群馬') return '';
    return v;
  }
  if (day <= 3) return '';                                                  // 1/1〜1/3 お正月
  if (site !== '南丹' && ver !== '月初計画') return '';                     // 1月のいなべ・群馬は月初だけ
  return v;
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
  const context = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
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
const CHAINS = { order: ['受注計画', '修正計画', '月初計画'], revised: ['修正計画', '月初計画'], monthly: ['月初計画'] };
const SHORT = { '受注計画': '受注', '修正計画': 'MRP', '月初計画': '月初' };
const LABEL = { '受注計画': '受注計画', '修正計画': 'MRP修正計画', '月初計画': '月初計画' };
// テスト側の決まり：その日に使う計画（全部空欄なら null）。drop＝{ 月: [見出しの無い計画] }
function usedPlan(site, src, o, drop) {
  const d = dayOf(o), m = d.getMonth() + 1, day = d.getDate();
  for (const ver of CHAINS[src]) {
    if (drop && (drop[m] || []).includes(ver)) continue;
    if (SIZES.some(s => planValue(site, ver, s, m, day) !== '')) return ver;
  }
  return null;
}
function expectShip(site, ver, o) {
  if (!ver) return { M: '－', L: '－', '袋': '－', sub2L: '－', sub3L: '－', '2L': '－' };
  const d = dayOf(o), m = d.getMonth() + 1, day = d.getDate();
  const v = s => planValue(site, ver, s, m, day);
  const l2 = v('2L'), l3 = v('3L');
  return { M: fmt(v('M')), L: fmt(v('L')), '袋': fmt(v('袋')), sub2L: fmt(l2), sub3L: fmt(l3), '2L': l2 === '' && l3 === '' ? '－' : fmt((Number(l2) || 0) + (Number(l3) || 0)) };
}
async function note(page) { return page.evaluate(() => { const e = document.getElementById('table1ShipmentNote'); return e.hidden ? '' : e.textContent; }); }
// 3拠点の在庫・出荷予定の内訳の行：{ '拠点|行': [19日分の { text, mark, after, title }] }
async function breakdownMarks(page) {
  return page.evaluate(() => {
    const o = {};
    [...document.getElementById('table1').tBodies[0].rows].filter(r => r.hasAttribute('data-site-breakdown')).forEach(r => {
      const tds = [...r.querySelectorAll('td')];
      o[r.getAttribute('data-site-breakdown') + '|' + r.dataset.rowLabel] = tds.slice(tds.length - 19).map(td => ({ text: td.textContent.trim(), mark: td.getAttribute('data-plan-mark'), after: getComputedStyle(td, '::after').content, title: td.title }));
    });
    return o;
  });
}
async function marks(page) {
  return page.evaluate(() => [...document.querySelector('#table1 thead tr:not(.weekday)').cells].slice(3).map(th => ({ mark: th.getAttribute('data-plan-mark'), title: th.title, after: getComputedStyle(th, '::after').content })));
}
// 拠点の画面：19日分、出荷予定と印と秀・優が決まりどおりか
async function checkSite(page, site, src, label, drop) {
  const got = await shipments(page);
  const mk = await marks(page);
  const bad = [];
  for (let o = 0; o < 19; o++) {
    const ver = usedPlan(site, src, o, drop), e = expectShip(site, ver, o);
    ['M', 'L', '2L', 'sub2L', 'sub3L', '袋'].forEach(s => { if (got[s][o] !== e[s]) bad.push([o, s, got[s][o], e[s], ver]); });
    const gradeOk = ver === '受注計画' ? got['秀'][o] === '6.0' && got['優'][o] === '4.0' : got['秀'][o] === '－' && got['優'][o] === '－';
    if (!gradeOk) bad.push([o, '秀優', got['秀'][o], got['優'][o], ver]);
    // 印はさかのぼった日（ボタンの最初の計画でない日）だけ。title は数字のある日は全部
    const fell = ver && ver !== CHAINS[src][0];
    const markOk = fell ? mk[o].mark === SHORT[ver] && mk[o].after === '"' + SHORT[ver] + '"' && mk[o].title === '出荷予定：' + LABEL[ver]
      : ver ? mk[o].mark === null && mk[o].after === 'none' && mk[o].title === '出荷予定：' + LABEL[ver]
      : mk[o].mark === null && mk[o].after === 'none' && mk[o].title === '';
    if (!markOk) bad.push([o, '印', mk[o], ver]);
  }
  check(label, bad.length === 0, bad.slice(0, 5));
  return got;
}

async function main() {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  const Q = s => '?site=' + encodeURIComponent(s) + (s === '3拠点' ? '&view=size' : '') + '&base=' + BASE_ISO; // 3拠点はサイズ別（view=size）で開く
  const shotDir = process.env.SHOT_DIR;

  console.log('=== ① ② ③ いなべ：受注・MRP修正・月初計画 ===');
  const { page, log } = await setupPage(browser, Q('いなべ'));
  await waitSiteRender(page);
  const vers = [0, 3, 5, 6, 7, 10].map(o => usedPlan('いなべ', 'order', o));
  check('（テストの前提）受注のとき 12/25 受注・12/28 受注・12/30 受注（M＝0）・12/31 修正・1/1 なし・1/4 月初', vers.join() === '受注計画,受注計画,受注計画,修正計画,,月初計画', vers);
  const ord = await checkSite(page, 'いなべ', 'order', '受注：19日分 受注 → 修正 → 月初 とさかのぼる・秀優は受注の日だけ・見出しの印はさかのぼった日だけ「MRP」「月初」（受注の日・数字の無い日は印なし、title は数字のある日全部）');
  check('受注：12/30 は M＝0 だけ → 受注計画のまま（0 はさかのぼらない。ほかのサイズは「－」）', ord.M[5] === '0.0' && ord.L[5] === '－' && ord['秀'][5] === '6.0', [ord.M[5], ord.L[5], ord['秀'][5]]);
  check('受注：お正月（1/1〜1/3）は「－」のまま・印なし', ['M', 'L', '2L', '袋'].every(s => ord[s].slice(7, 10).every(v => v === '－')), ord.M.slice(7, 10));
  check('受注：注意は出ない', (await note(page)) === '');
  // 見出しの高さ：印があってもなくても同じ
  const h = () => page.evaluate(() => { const t = document.getElementById('table1'); return [...t.tHead.rows].map(r => r.getBoundingClientRect().height).concat([t.tBodies[0].getBoundingClientRect().top - t.getBoundingClientRect().top]); });
  const hWith = await h();
  await page.evaluate(() => window.__setShipmentPlanMarks(null));
  const hWithout = await h();
  check('印があっても見出しの行の高さ・表の位置は同じ', JSON.stringify(hWith) === JSON.stringify(hWithout), [hWith, hWithout]);
  const stOrd = await stockForecast(page);
  await clickShip(page, 'revised');
  await checkSite(page, 'いなべ', 'revised', 'MRP修正：修正 → 月初（12/28 修正が空欄 → 月初・1/4〜 月初）・秀優「－」・印は「月初」の日だけ（「MRP」は出ない）');
  await clickShip(page, 'monthly');
  const mon = await checkSite(page, 'いなべ', 'monthly', '月初計画：月初だけ（今のまま）・秀優「－」・印は出ない（title は残る）');
  // ④ 在庫予測：受注と月初計画の差＝出荷予定の差の積み上げ（1月の日も、受注は月初にさかのぼるので差は 0）
  const stMon = await stockForecast(page);
  const badSt = [];
  ['M', 'L', '2L', '袋'].forEach(s => {
    let acc = 0;
    for (let o = 0; o < 19; o++) {
      acc += (num(mon[s][o]) || 0) - (num(ord[s][o]) || 0);
      const diff = Math.round((num(stMon[s][o]) - num(stOrd[s][o])) * 10) / 10;
      if (Math.abs(diff + acc) > 0.05) badSt.push([s, o, diff, -acc]);
    }
  });
  check('在庫予測もさかのぼったあとの出荷予定で計算（受注と月初計画の差＝出荷予定の差の積み上げ。19日分）', badSt.length === 0, badSt.slice(0, 4));
  check('在庫予測：1月の日（受注 → 月初にさかのぼった日）も数字で続く', stOrd.M.slice(10, 19).every(v => v !== '－' && v !== ''), stOrd.M.slice(10, 19));
  await clickShip(page, 'order');
  await page.waitForTimeout(200);
  check('URL：受注は ship なし（今のまま）', !/[?&]ship=/.test(page.url()), page.url());
  if (shotDir) await page.screenshot({ path: shotDir + '/site_1280.png', clip: { x: 0, y: 0, width: 1280, height: 520 } });
  check('いなべ：エラーが出ない', log.errors.length === 0, log.errors);
  await page.context().close();

  console.log('=== ⑤ 見出しの無い計画を飛ばす（2027.1 の群馬） ===');
  {
    const t = await setupPage(browser, Q('群馬'), { jan: { drop: { '群馬': ['受注計画'] } } });
    await waitSiteRender(t.page);
    // 1月の群馬は月初だけ入っているので、受注の見出しが無くても 修正（空欄）→ 月初 と進む。12月は受注のまま
    await checkSite(t.page, '群馬', 'order', '1月の受注計画の見出しが無い → 受注を飛ばして修正・月初（12月はそのまま受注）', { 1: ['受注計画'] });
    check('受注計画の見出しが無くても、ほかの計画が読めるので注意は出ない', (await note(t.page)) === '', await note(t.page));
    await t.page.context().close();
  }
  {
    const t = await setupPage(browser, Q('南丹'), { jan: { drop: { '南丹': ['受注計画'] } } });
    await waitSiteRender(t.page);
    await checkSite(t.page, '南丹', 'order', '南丹：1月の受注計画の見出しが無い → 1/4〜 は修正計画（印「MRP」・title「MRP修正計画」・秀優「－」）', { 1: ['受注計画'] });
    check('南丹：受注計画を飛ばしても、ほかの計画が読めるので注意は出ない', (await note(t.page)) === '', await note(t.page));
    await t.page.context().close();
  }
  {
    const t = await setupPage(browser, Q('群馬'), { jan: { drop: { '群馬': ['受注計画', '修正計画', '月初計画'] } } });
    await waitSiteRender(t.page);
    const g = await shipments(t.page);
    const mk = await marks(t.page);
    check('3つとも見出しが無い 1月は「－」・印なし（12月は読める）', g.M.slice(7).every(v => v === '－') && mk.slice(7).every(m => m.mark === null) && g.M[0] === expectShip('群馬', '受注計画', 0).M, g.M);
    // 3つの計画の列がみな無い（群馬のサイズの列が1つも無い）ので、今と同じ「群馬の見出しが見つかりません」。
    // 計画ごとの見出しが無いときの文（「群馬の受注計画（袋）の…」）は verify_shipment_plan_sales_plan_columns.js で確かめる
    check('注意「2027.1：群馬の見出しが見つかりません」（今と同じ形）', (await note(t.page)) === '販売予実抽出シート 2027.1：群馬の見出しが見つかりません（出荷予定を「－」にしています）', await note(t.page));
    await t.page.context().close();
  }

  console.log('=== ⑥ 3拠点 ===');
  {
    const t = await setupPage(browser, Q('3拠点'));
    await waitThreeSites(t.page);
    const r = await t.page.evaluate(() => {
      const rows = [...document.getElementById('table1').tBodies[0].rows];
      const get = (site) => { const tr = rows.find(r => (site ? r.getAttribute('data-site-breakdown') === site && r.dataset.rowLabel === 'M' : !r.hasAttribute('data-site-breakdown') && r.querySelector('th').textContent.trim() === 'M')); return [...tr.cells].slice(3).map(c => c.textContent.trim()); };
      return { M: get(), い: get('いなべ'), 群: get('群馬'), 南: get('南丹') };
    });
    const bad = [];
    for (let o = 0; o < 19; o++) {
      const e = SITES.map(s => expectShip(s, usedPlan(s, 'order', o), o).M);
      const total = e.filter(v => v !== '－').reduce((a, v) => a + num(v), 0);
      const gotTotal = num(r.M[o]);
      if (r.い[o] !== e[0] || r.群[o] !== e[1] || r.南[o] !== e[2] || (e.every(v => v === '－') ? r.M[o] !== '－' : Math.abs(gotTotal - total) > 0.05)) bad.push([o, r.M[o], r.い[o], r.群[o], r.南[o], e]);
    }
    check('3拠点（受注）：拠点ごとにさかのぼった M を足す（1/4〜 いなべ・群馬は月初、南丹は受注）', bad.length === 0, bad.slice(0, 3));
    const mk = await marks(t.page);
    check('3拠点の見出し：12/25（全拠点が指定どおりの受注）は印なし・title は全拠点', mk[0].mark === null && mk[0].after === 'none' && mk[0].title === '出荷予定：いなべ＝受注計画　群馬＝受注計画　南丹＝受注計画', mk[0]);
    check('3拠点の見出し：1/1（数字なし）は印も title も無し', mk[7].mark === null && mk[7].title === '', mk[7]);
    check('3拠点の見出し：1/4（いなべ・群馬がさかのぼって月初、南丹は指定どおり受注）は「月初」・title は全拠点', mk[10].mark === '月初' && mk[10].title === '出荷予定：いなべ＝月初計画　群馬＝月初計画　南丹＝受注計画', mk[10]);
    check('3拠点の見出し：12/31（3拠点ともさかのぼって MRP）は「MRP」', mk[6].mark === 'MRP' && mk[6].title === '出荷予定：いなべ＝MRP修正計画　群馬＝MRP修正計画　南丹＝MRP修正計画', mk[6]);
    check('3拠点の見出し：12/29（いなべ MRP・群馬 月初にさかのぼり、南丹は受注）は「混在」・title は全拠点', mk[4].mark === '混在' && mk[4].title === '出荷予定：いなべ＝MRP修正計画　群馬＝月初計画　南丹＝受注計画', mk[4]);
    // 内訳の行の印：サイズの行（M・L・2L・袋）と合計の行の内訳（いなべ・群馬・南丹）の、数字のあるマスだけ。
    // 秀・優と2Lの内訳（2L・3L）の行には出さない
    const bd = await breakdownMarks(t.page);
    const badBd = [];
    let nBd = 0;
    Object.keys(bd).forEach(key => {
      const [site, label] = key.split('|');
      bd[key].forEach((c, o) => {
        const ver = usedPlan(site, 'order', o);
        const showRow = ['M', 'L', '2L', '袋', '合計'].includes(label) && c.text !== '－' && ver;
        const want = showRow && ver !== CHAINS.order[0] ? SHORT[ver] : null;
        if (want) nBd++;
        const ok = want ? c.mark === want && c.after === '"' + want + '"' && c.title === site + 'の出荷予定：' + LABEL[ver]
          : c.mark === null && c.after === 'none' && (showRow ? c.title === site + 'の出荷予定：' + LABEL[ver] : true);
        if (!ok) badBd.push([key, o, c, ver]);
      });
    });
    const labels = [...new Set(Object.keys(bd).map(k => k.split('|')[1]))];
    check('内訳の行の印（' + nBd + 'マス）：サイズの行と合計の行の内訳の、数字のあるマスで、さかのぼったマスだけに「MRP」「月初」（受注のマスは印なし・title あり。行：' + labels.join('・') + '）', badBd.length === 0 && nBd > 0 && ['秀', '優', '内訳2L', '内訳3L'].every(l => labels.includes(l)), badBd.slice(0, 4));
    check('内訳の行の印：1/4 いなべ・群馬「月初」、南丹（指定どおりの受注）は印なし・title「南丹の出荷予定：受注計画」（M の行と合計の行）', ['M', '合計'].every(l => bd['いなべ|' + l][10].mark === '月初' && bd['群馬|' + l][10].mark === '月初' && bd['南丹|' + l][10].mark === null && bd['南丹|' + l][10].title === '南丹の出荷予定：受注計画'), ['いなべ', '群馬', '南丹'].map(s => bd[s + '|M'][10]));
    check('内訳の行の印：12/25（全拠点が受注）は印なし', ['いなべ', '群馬', '南丹'].every(s => bd[s + '|M'][0].mark === null && bd[s + '|合計'][0].mark === null), bd['いなべ|M'][0]);
    check('内訳の行の印：12/29 いなべ「MRP」・群馬「月初」・南丹は印なし', bd['いなべ|M'][4].mark === 'MRP' && bd['群馬|M'][4].mark === '月初' && bd['南丹|M'][4].mark === null, ['いなべ', '群馬', '南丹'].map(s => bd[s + '|M'][4]));
    // 印の無いマスは、長い数字でも文字を小さくしない（12px のまま）
    const plainFs = await t.page.evaluate(() => [...new Set([...document.querySelectorAll('#table1 tr.site-breakdown-row td:not([data-plan-mark])')].map(td => td.style.fontSize || getComputedStyle(td).fontSize))]);
    check('印の無い内訳のマスは文字を小さくしない（' + plainFs.join('・') + '）', plainFs.join() === '12px', plainFs);
    check('内訳の行の印：1/1（数字なし「－」）には出さない', ['いなべ', '群馬', '南丹'].every(s => bd[s + '|M'][7].mark === null && bd[s + '|M'][7].text === '－'), bd['群馬|M'][7]);
    check('内訳の行のマスの文字は数字だけ（印は CSS で重ねる）', Object.values(bd).every(cs => cs.every(c => !/受注|MRP|月初/.test(c.text))));
    // 印のあるマスをコピー（Ctrl+C）・合計の帯 → 数字だけ（印の文字は入らない）
    const pm = await t.page.evaluate(() => { const rows = [...document.getElementById('table1').tBodies[0].rows]; for (let r = 0; r < rows.length; r++) for (let c = 1; c < rows[r].cells.length; c++) { const td = rows[r].cells[c]; if (td.hasAttribute('data-plan-mark') && td.textContent.includes('.')) return [r, c, td.textContent.trim(), td.getAttribute('data-plan-mark')]; } return null; });
    if (!pm) check('内訳の行に印のマスがある（テストの前提）', false);
    else {
      const loc = t.page.locator('#table1 tbody tr').nth(pm[0]).locator('th, td').nth(pm[1]);
      await loc.scrollIntoViewIfNeeded();
      await loc.click();
      await t.page.keyboard.press('Control+c'); await t.page.waitForTimeout(250);
      const clip = (await t.page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');
      check('印「' + pm[3] + '」のマスをコピー → 数字だけ（' + clip + '）', clip === pm[2].replace(/,/g, '') && !/受注|MRP|月初/.test(clip), { clip, pm });
      const sum = await t.page.evaluate(() => document.getElementById('aggSum').textContent.trim());
      check('印「' + pm[3] + '」のマスを選ぶ → 合計の帯は数字だけ（' + sum + '）', parseFloat(sum.replace(/,/g, '')) === parseFloat(pm[2].replace(/,/g, '')) && !/受注|MRP|月初/.test(sum), { sum, pm });
      await t.page.evaluate(() => window.__test.clearCellSelection());
    }
    check('合計の行（3拠点の合計）には内訳の印を出さない', await t.page.evaluate(() => [...document.getElementById('table1').tBodies[0].rows].filter(r => !r.hasAttribute('data-site-breakdown')).every(r => ![...r.cells].some(c => c.hasAttribute('data-plan-mark')))));
    const fit = await t.page.evaluate(() => { const th = document.querySelector('#table1 thead tr:not(.weekday)').cells[13]; const r = th.getBoundingClientRect(); return { w: r.width }; });
    check('3拠点の印：見出しのマスの幅は変わらない（74px）', Math.abs(fit.w - 74) < 1.5, fit);
    // MRP修正：12/28 いなべ・群馬・南丹とも修正が空欄 → 月初（同じなので1つ）
    await t.page.click('#shipSourceToggle button[data-ship-source="revised"]');
    await waitThreeSites(t.page, await t.page.evaluate(() => window.__threeSitesLoadMs));
    const mk2 = await marks(t.page);
    check('3拠点（MRP修正）：12/28 は3拠点ともさかのぼって月初 → 「月初」、12/25（全拠点が指定どおりの MRP修正）は印なし・title は全拠点', mk2[3].mark === '月初' && mk2[0].mark === null && mk2[0].title === '出荷予定：いなべ＝MRP修正計画　群馬＝MRP修正計画　南丹＝MRP修正計画', [mk2[0], mk2[3]]);
    check('3拠点（MRP修正）：1/4（いなべ・群馬がさかのぼって月初、南丹は指定どおり）は「月初」・title は全拠点', mk2[10].mark === '月初' && mk2[10].title === '出荷予定：いなべ＝月初計画　群馬＝月初計画　南丹＝MRP修正計画', mk2[10]);
    check('3拠点（MRP修正）：「MRP」の印はどの日にも出ない', mk2.every(m => m.mark !== 'MRP'), mk2.map(m => m.mark));
    const bd2 = await breakdownMarks(t.page);
    check('3拠点（MRP修正）：内訳の行は 12/25 南丹「MRP」を出さない（title は MRP修正計画）、1/4 いなべ「月初」・南丹は印なし', bd2['南丹|M'][0].mark === null && bd2['南丹|M'][0].title === '南丹の出荷予定：MRP修正計画' && bd2['南丹|合計'][10].mark === null && bd2['いなべ|合計'][10].mark === '月初', [bd2['南丹|M'][0], bd2['南丹|合計'][10], bd2['いなべ|合計'][10]]);
    check('3拠点（MRP修正）：内訳の行に「MRP」の印は無い', Object.values(bd2).every(cs => cs.every(c => c.mark !== 'MRP')));
    // 月初計画：印はどこにも出ない（title は残る）
    await t.page.click('#shipSourceToggle button[data-ship-source="monthly"]');
    await waitThreeSites(t.page, await t.page.evaluate(() => window.__threeSitesLoadMs));
    const mk3 = await marks(t.page), bd3 = await breakdownMarks(t.page);
    check('3拠点（月初計画）：見出し・内訳の行とも印は出ない（title は残る）', mk3.every(m => m.mark === null) && Object.values(bd3).every(cs => cs.every(c => c.mark === null)) && mk3[10].title === '出荷予定：いなべ＝月初計画　群馬＝月初計画　南丹＝月初計画', [mk3[10], mk3.map(m => m.mark).filter(Boolean)]);
    if (shotDir) await t.page.screenshot({ path: shotDir + '/three_1280.png', clip: { x: 0, y: 0, width: 1280, height: 520 } });
    check('3拠点：エラーが出ない', t.log.errors.length === 0, t.log.errors);
    await t.page.context().close();
  }

  console.log('=== ⑦ 印が見出しのマスに入る（PC・スマホ） ===');
  for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    for (const site of ['いなべ', '3拠点']) {
      const t = await setupPage(browser, Q(site), { viewport: vp });
      if (site === '3拠点') await waitThreeSites(t.page); else await waitSiteRender(t.page);
      const m = await t.page.evaluate(() => {
        const row = document.querySelector('#table1 thead tr:not(.weekday)');
        const out = [];
        [...row.cells].slice(3).forEach(th => {
          if (!th.getAttribute('data-plan-mark')) return;
          const r = th.getBoundingClientRect(), a = getComputedStyle(th, '::after');
          // ::after の幅を同じ文字で測る
          const s = document.createElement('span'); s.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font-size:' + a.fontSize + ';font-weight:' + a.fontWeight + ';font-family:' + a.fontFamily; s.textContent = th.getAttribute('data-plan-mark'); document.body.appendChild(s);
          const w = s.getBoundingClientRect().width; s.remove();
          out.push({ mark: th.getAttribute('data-plan-mark'), w, cell: r.width, h: r.height });
        });
        const t = document.getElementById('table1');
        // 印のあるマスで、見出しの文字（右端）と印（左端）が重ならない
        const overlap = [...row.cells].slice(3).filter(th => th.getAttribute('data-plan-mark')).filter(th => { const rg = document.createRange(); rg.selectNodeContents(th); const tr = rg.getBoundingClientRect(); const a = getComputedStyle(th, '::after'); const s = document.createElement('span'); s.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font-size:' + a.fontSize + ';font-weight:' + a.fontWeight + ';font-family:' + a.fontFamily; s.textContent = th.getAttribute('data-plan-mark'); document.body.appendChild(s); const w = s.getBoundingClientRect().width; s.remove(); const markLeft = th.getBoundingClientRect().right - parseFloat(a.right) - w; return tr.right > markLeft + 0.5; }).map(th => th.textContent + '/' + th.getAttribute('data-plan-mark'));
        const widths = [...row.cells].slice(3).map(th => Math.round(th.getBoundingClientRect().width * 10) / 10);
        return { out, overlap, widths, heads: [...t.tHead.rows].map(r => Math.round(r.getBoundingClientRect().height * 10) / 10) };
      });
      const tooWide = m.out.filter(x => x.w > x.cell - 2);
      check(vp.width + 'px・' + site + '：印（' + m.out.length + '日）は見出しのマスの幅に入る', m.out.length > 0 && tooWide.length === 0, tooWide.slice(0, 3));
      check(vp.width + 'px・' + site + '：印と見出しの文字（基準日・翌日…）が重ならない', m.overlap.length === 0, m.overlap);
      check(vp.width + 'px・' + site + '：日の列の幅は 74px のまま（19列）', m.widths.length === 19 && m.widths.every(w => Math.abs(w - 74) < 1.5), m.widths);
      if (site === '3拠点') {
        // 内訳の行の印（左上）と数字（右寄せ）が重ならない。印の有無で行の高さが変わらない
        const measure = () => t.page.evaluate(() => {
          const res = { n: 0, overlap: [], outside: [], heights: [], small: 0, minFs: 99, plainFs: [...new Set([...document.querySelectorAll('#table1 tr.site-breakdown-row td:not([data-plan-mark])')].map(td => getComputedStyle(td).fontSize))] };
          [...document.getElementById('table1').tBodies[0].rows].forEach(r => res.heights.push(Math.round(r.getBoundingClientRect().height * 10) / 10));
          document.querySelectorAll('#table1 tr.site-breakdown-row td[data-plan-mark]').forEach(td => {
            res.n++;
            const fs = parseFloat(getComputedStyle(td).fontSize); if (fs < 12) res.small++; res.minFs = Math.min(res.minFs, fs);
            const a = getComputedStyle(td, '::after');
            const s = document.createElement('span'); s.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font-size:' + a.fontSize + ';font-weight:' + a.fontWeight + ';font-family:' + a.fontFamily; s.textContent = td.getAttribute('data-plan-mark'); document.body.appendChild(s);
            const w = s.getBoundingClientRect().width, h = s.getBoundingClientRect().height; s.remove();
            const cr = td.getBoundingClientRect();
            const markRight = cr.left + parseFloat(a.left) + w, markBottom = cr.top + parseFloat(a.top) + h;
            const rg = document.createRange(); rg.selectNodeContents(td); const tr = rg.getBoundingClientRect();
            if (tr.left < markRight + 1) res.overlap.push(td.textContent.trim() + '/' + td.getAttribute('data-plan-mark') + ' 数字の左' + tr.left.toFixed(1) + ' 印の右' + markRight.toFixed(1));
            if (markRight > cr.right || markBottom > cr.bottom + 0.5) res.outside.push(td.getAttribute('data-plan-mark'));
          });
          return res;
        });
        const b1 = await measure();
        check(vp.width + 'px・3拠点：内訳の行の印（' + b1.n + 'マス）が数字と重ならない（数字の左端が印の右端より右）', b1.n > 0 && b1.overlap.length === 0, b1.overlap.slice(0, 4));
        check(vp.width + 'px・3拠点：内訳の行の印がマスの中に入る', b1.outside.length === 0, b1.outside.slice(0, 4));
        check(vp.width + 'px・3拠点：数字が長いマス（' + b1.small + '）だけ数字を小さくする（' + b1.minFs + 'px 以上 9.5px まで。ほかの内訳のマスは ' + b1.plainFs.join('・') + '）', b1.minFs >= 9.5 && b1.small < b1.n && b1.plainFs.join() === '12px', b1);
        await t.page.evaluate(() => document.querySelectorAll('#table1 tr.site-breakdown-row td[data-plan-mark]').forEach(td => { td.dataset.keepMark = td.getAttribute('data-plan-mark'); td.removeAttribute('data-plan-mark'); }));
        const b0 = await measure();
        check(vp.width + 'px・3拠点：内訳の行の印があっても行の高さは同じ', JSON.stringify(b0.heights) === JSON.stringify(b1.heights), [b1.heights.slice(0, 6), b0.heights.slice(0, 6)]);
        await t.page.evaluate(() => document.querySelectorAll('#table1 tr.site-breakdown-row td[data-keep-mark]').forEach(td => { td.setAttribute('data-plan-mark', td.dataset.keepMark); delete td.dataset.keepMark; }));
      }
      await t.page.evaluate(() => window.__setShipmentPlanMarks(null));
      const h2 = await t.page.evaluate(() => [...document.getElementById('table1').tHead.rows].map(r => Math.round(r.getBoundingClientRect().height * 10) / 10));
      check(vp.width + 'px・' + site + '：印があっても見出しの高さは同じ', JSON.stringify(h2) === JSON.stringify(m.heads), [m.heads, h2]);
      if (shotDir && vp.width === 390) {
        await t.page.reload(); await t.page.waitForSelector('#table1');
        if (site === '3拠点') await waitThreeSites(t.page); else await waitSiteRender(t.page);
        await t.page.screenshot({ path: shotDir + '/' + (site === '3拠点' ? 'three' : 'site') + '_390.png', clip: { x: 0, y: 0, width: 390, height: 760 } });
      }
      await t.page.context().close();
    }
  }

  await browser.close();
  console.log(ngCount === 0 ? 'すべてOK (OK ' + okCount + ' / NG 0)' : 'NGあり (OK ' + okCount + ' / NG ' + ngCount + ')');
  process.exit(ngCount === 0 ? 0 : 1);
}
main().catch(e => { console.error(e); process.exit(1); });
