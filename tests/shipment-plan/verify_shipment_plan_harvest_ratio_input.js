// 椎茸 日々の過不足確認シート（shiitake-shipment-plan.html）の収穫予測の詳細（収穫見込：手入力）で、
// 「収穫比率」（M・L・2L・袋。拠点ごとに1組）を手入力できることの確認。
// ・入力できるのは M・L・2L・袋だけ。空欄のときは元の比率（前日の収穫実績から求めた値）を薄く出す
// ・0〜100 の整数だけ。1つでも入れると、4つそろって合計100になるまで合計の欄が赤・表の下に知らせ・保存しない
// ・4つそろって合計100で保存し、詳細の収穫見込と在庫予測の詳細をその比率で計算する（本体のパネル2・3は変えない）
// ・4つとも消す／「元に戻す」で保存した比率を消し、元の比率に戻る。拠点ごとに別の比率
// 保存先GAS(HARVEST_FORECAST_GAS_URL)はページ取得時に差し替え、GASへのGET/POSTはpage.route()でまねる
// （実際のGAS・スプレッドシートには触れない）。シートのCSVは verify_shipment_plan_harvest_detail.js と同じ
// 実際のシートの形に合わせたモック（転写タブ 400kg/日・11/20だけ空欄、実績 M100/L200/2L50/袋50 → 元の比率 25%/50%/12.5%/12.5%）
const { chromium } = require('playwright');

function csvCell(v) { if (v === null || v === undefined) return ''; const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function csvRow(cells) { return cells.map(csvCell).join(','); }
function toCsvText(rows) { return '﻿' + rows.map(csvRow).join('\r\n') + '\r\n'; }
// 販売予実抽出シートの月タブ（実際のシートと同じ形）。1〜3行目＝見出し（拠点・版・販売形態/サイズ）、
// 4行目以降＝日別（A4＝「日付」・B列＝日）、最後に「合計」行。1拠点28列（販売形態の側の月初・修正・受注 →
// サイズの側の月初・修正・受注（M・L・2L・袋）→ 出荷実績）で、いなべ・群馬・南丹の順（2026.11タブの形）。
// 数字は rows[(日+3)-1][列] に置く（いなべの受注計画＝W〜Z列(22〜25)、群馬は+28列、南丹は+56列）
function salesPlanMonthRows(maxDay) {
  const FORMS = ['買取', '市場', '委託', '全体'], SIZES = ['M', 'L', '2L', '袋'];
  const GROUPS = [['月初計画', FORMS], ['修正計画', FORMS], ['受注計画', FORMS], ['月初計画', SIZES], ['修正計画', SIZES], ['受注計画', SIZES], ['出荷実績', FORMS]];
  const head = [['', '拠点'], ['', '版'], ['', '販売形態/サイズ']];
  ['いなべ', '群馬', '南丹'].forEach(site => GROUPS.forEach(([ver, names]) => names.forEach((n, k) => {
    head[0].push(site); head[1].push(k === 0 ? ver : ''); head[2].push(n);
  })));
  const width = head[0].length; // 86列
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

const STOCK_SHEET_ID = '1ecjNSdIIT3BzQpUIq5T25v1IjEV8eYwZpC1XwU5bacE';
const STOCK_SHEET_GID = '0';
const ALLOCATION_SHEET_GID = '276290820';
const SALES_SHEET_ID = '18zyC0JwVyaW3i18LQdvHQeDpEcfzM8iolhclgNocrnM';
const SALES_INDEX_GID = '538861653';
const SALES_RAW_SHEET_ID = '17DD5aRxc9bv8uZzEfnK_Q9IGOvQVH4ieJU1c-qu7dOc';
const SALES_RAW_INABE_ORDER_GID = '545062393';
const DB_SHARE_SHEET_ID = '1Hy74BTGp25GwOiomNeYCFQWD3jkdFKDa5aJ6FETP9Tg';
const GRADE_RATIO_SHEET_GID = '1773303848';
const HARVEST_URL_SHEET_GID = '1996914203';
const STOCK_URL_SHEET_GID = '717295394'; // 「URL_在庫管理表」タブ（いなべの列・2026年の行を使う）
const HARVEST_DAILY_TOTAL_SHEET_ID = '1B7XEllKSlCEfkBPmNf_fvAz48I6XvMS3hfT_Dy4w_Tw';
const HARVEST_DAILY_TOTAL_GID = '1164843574';
const TARGET_SHEET_ID = 'FAKE_TARGET_SHEET_ID';
const TARGET_SHEET_GID = '999999999';
const SALES_MONTH_GID = '111111111';
const FAKE_GAS_URL = 'https://script.google.com/macros/s/TEST_SHIPMENT_HARVEST_FORECAST/exec';
const PAGE_URL = 'http://localhost:8812/shiitake-shipment-plan.html';
// 基準日の既定が「明日」になったため、このテストでは今までどおり基準日＝今日（fixTodayTo で決めた日）で開く
// （URL の base= で基準日を指定する。実績日の既定（前日）は変わらない）
function withBaseToday(url, y, m, d) { const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`; return url + (url.includes('?') ? '&' : '?') + 'base=' + iso; }

// 2026/11/15(基準日)〜2026/11/23(8日後)。実績日は既定で基準日の前日=11/14。
// シナリオ：
//   - 収穫実績(11/14, 収獲目標値シート): M=100,L=200,2L=50,袋=50 (合計400, 比率 M.25/L.5/2L.125/袋.125)
//   - 収穫_秀優比率: 収穫予測パネル 秀=60%,優=40%(Lに対して) / 在庫予測パネル 秀=30%,優=20%(Lの在庫実績に対して)
//   - 転写(日別収穫合計予測): 11/15〜11/23は400kg/日固定。ただし11/20(offset5)だけ空欄(未設定)
//   - 在庫実績(11/14, 椎茸在庫シート): M製品50+生30=80 / L製品100+生60=160(秀L_40 優L_60) / 2L製品20+生10=30 / 袋製品15+生5=20
//   - 出荷予定(受注シート): M=20,L=40,2L=10,袋=10 を全日固定。秀=10,優=5(いなべ_受注のRAWから)
function buildStockCsv(baseline) {
  // 列0,1はラベル列として空読みされる前提の構成とし、列2以降を日付ごとの実データ列にする
  const dates = [];
  for (let i = -3; i <= 3; i++) dates.push(addDays(baseline, i));
  const header = ['', ''].concat(dates.map(d => dstr(d.getFullYear(), d.getMonth() + 1, d.getDate())));
  const rows = [header];
  function row(label, valueAtMinus1) {
    const cells = ['', label];
    dates.forEach(d => cells.push(sameDay(d, addDays(baseline, -1)) ? valueAtMinus1 : ''));
    rows.push(cells);
  }
  row('M製品在庫', 50);
  row('M生在庫', 30);
  row('L製品在庫', 100);
  row('L生在庫　秀Ｌ_40　優Ｌ_60', 60);
  row('2L製品在庫', 20);
  row('2L生在庫', 10);
  row('袋製品在庫', 15);
  row('袋生在庫', 5);
  return toCsvText(rows);
}
function buildAllocationCsv() {
  return toCsvText([['key', 'include', 'exclude', 'factor', 'target']]);
}
function buildGradeRatioCsv() {
  return toCsvText([
    ['パネル', '等級', '比率'],
    ['収穫予測', '秀', 60],
    ['', '優', 40],
    ['在庫予測', '秀', 30],
    ['', '優', 20],
  ]);
}
function buildSalesIndexCsv(key) {
  return toCsvText([['年月', 'URL'], [key, 'https://docs.google.com/spreadsheets/d/' + SALES_SHEET_ID + '/edit#gid=' + SALES_MONTH_GID]]);
}
// 列22,23,24,25=M,L,2L,袋。行index=(day+3)-1
function buildSalesMonthCsv(maxDay) {
  const rows = salesPlanMonthRows(maxDay);
  for (let day = 1; day <= maxDay; day++) {
    const idx = (day + 3) - 1;
    rows[idx][22] = 20; rows[idx][23] = 40; rows[idx][24] = 10; rows[idx][25] = 10;
  }
  return toCsvText(rows);
}
function buildSalesRawInabeCsv(baseline) {
  const dates = [];
  for (let i = 0; i <= 8; i++) dates.push(addDays(baseline, i));
  const header = new Array(6).fill('').concat(dates.map(d => dstr(d.getFullYear(), d.getMonth() + 1, d.getDate())));
  const rows = [header];
  function row(unit, grade, size, val) {
    const cells = new Array(6).fill('');
    cells[1] = unit; cells[4] = grade; cells[5] = size;
    dates.forEach(() => cells.push(val));
    rows.push(cells);
  }
  row('重量', '秀', 'L', 10);
  row('重量', '優', 'L', 5);
  return toCsvText(rows);
}
// 「URL_在庫管理表」タブ：1行目=見出し(A列「出荷量」・B以降に拠点名)、以降の行=年×拠点のURL。
// いなべの2026年の欄に、このテストが使う椎茸在庫ファイル(STOCK_SHEET_ID)のURLを入れる
function buildStockUrlCsv() {
  return toCsvText([
    ['出荷量', 'いなべ', '群馬', '南丹'],
    [2026, 'https://docs.google.com/spreadsheets/d/' + STOCK_SHEET_ID + '/edit?gid=' + STOCK_SHEET_GID + '#gid=' + STOCK_SHEET_GID, '', ''],
  ]);
}
function buildHarvestUrlCsv() {
  return toCsvText([
    ['収穫管理表', 'いなべ', '群馬', '南丹'],
    [dstr(2026, 11, 1), 'https://docs.google.com/spreadsheets/d/' + TARGET_SHEET_ID + '/edit#gid=' + TARGET_SHEET_GID, '', ''],
  ]);
}
// 収獲目標値シート：A列が"日付"の見出し行＋サイズ見出し、以降A列=日付の行
function buildHarvestTargetCsv(actualDate) {
  const rows = [];
  rows.push(['日付', 'M', 'L', '2L', '袋']);
  rows.push([dstr(actualDate.getFullYear(), actualDate.getMonth() + 1, actualDate.getDate()), 100, 200, 50, 50]);
  return toCsvText(rows);
}
// 転写タブ：1行目=年月見出し、2行目以降=1日,2日,...。11/20(5番目のoffset)だけ空欄にする
function buildDailyTotalCsv(baseline) {
  const key = baseline.getFullYear() + '.' + (baseline.getMonth() + 1);
  const rows = [['', key]];
  for (let day = 1; day <= 30; day++) {
    const d = new Date(baseline.getFullYear(), baseline.getMonth(), day);
    const missing = sameDay(d, addDays(baseline, 5)); // offset5 = 11/20
    rows.push(['', missing ? '' : 400]);
  }
  return toCsvText(rows);
}

function addDays(d, n) { const r = new Date(d); r.setDate(r.getDate() + n); return r; }
function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
function toISO(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

// 収穫見込の保存先GASのまね。収穫見込（action=load / save）と収穫比率（action=loadRatio / saveRatio）を
// 拠点ごとに覚える（gasStore を次のページにも渡すと「リロードしても残る」を確かめられる）。
// saveRatio は gas/harvest-forecast-webapp.gs と同じく、4つとも0〜100の整数で合計100のときだけ受け付ける
function makeGasStore() { return { ratio: {}, kg: {} }; }
function gasCheckRatio(r) {
  if (!r || typeof r !== 'object') return false;
  let sum = 0;
  for (const s of ['M', 'L', '2L', '袋']) { const v = r[s]; if (!Number.isInteger(v) || v < 0 || v > 100) return false; sum += v; }
  return sum === 100;
}

async function setupPage(browser, opts) {
  opts = opts || {};
  const baseline = new Date(2026, 10, 15); // 2026/11/15
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await fixTodayTo(page, 2026, 10, 15);
  const gasStore = opts.gasStore || makeGasStore();
  const posts = [];
  const loadQueries = [];
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.route('**/shiitake-shipment-plan.html*', async route => {
    const res = await route.fetch();
    const html = await res.text();
    const re = /var HARVEST_FORECAST_GAS_URL = '[^']*';/;
    if (!re.test(html)) throw new Error('HARVEST_FORECAST_GAS_URLの定義が見つからない');
    const body = html.replace(re, "var HARVEST_FORECAST_GAS_URL = '" + (opts.noGas ? '' : FAKE_GAS_URL) + "';");
    await route.fulfill({ response: res, body });
  });
  await page.route(FAKE_GAS_URL + '**', async route => {
    const req = route.request();
    const reply = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() === 'POST') {
      const p = JSON.parse(req.postData());
      posts.push(p);
      if (p.action === 'saveRatio') {
        if (opts.failRatioSave) return reply({ status: 'error', message: 'テスト用の保存エラー' });
        if (p.ratio === null || p.ratio === undefined) { delete gasStore.ratio[p.site]; return reply({ status: 'ok', ratio: null }); }
        if (!gasCheckRatio(p.ratio)) return reply({ status: 'error', message: '収穫比率が正しくありません' });
        gasStore.ratio[p.site] = Object.assign({}, p.ratio);
        return reply({ status: 'ok', ratio: p.ratio });
      }
      return reply({ status: 'ok' });
    }
    const q = Object.fromEntries(new URL(req.url()).searchParams);
    loadQueries.push(q);
    if (q.action === 'loadRatio') {
      if (opts.ratioDelayMs) await new Promise(r => setTimeout(r, opts.ratioDelayMs));
      if (opts.failRatioLoad) return reply({ status: 'error', message: 'テスト用の読み込みエラー' });
      return reply({ status: 'ok', ratio: gasStore.ratio[q.site] || null });
    }
    return reply({ status: 'ok', values: (q.site === 'いなべ' && opts.loadValues) || {} });
  });

  const actualDate = addDays(baseline, -1); // 実績日の既定値＝基準日の前日
  await page.route('**/export**', async route => {
    const url = decodeURIComponent(route.request().url());
    let body = '﻿\r\n';
    if (url.includes(STOCK_SHEET_ID) && url.includes('gid=' + STOCK_SHEET_GID)) body = buildStockCsv(baseline);
    else if (url.includes(STOCK_SHEET_ID) && url.includes('gid=' + ALLOCATION_SHEET_GID)) body = buildAllocationCsv();
    else if (url.includes(DB_SHARE_SHEET_ID) && url.includes('gid=' + GRADE_RATIO_SHEET_GID)) body = buildGradeRatioCsv();
    else if (url.includes(DB_SHARE_SHEET_ID) && url.includes('gid=' + HARVEST_URL_SHEET_GID)) body = buildHarvestUrlCsv();
    else if (url.includes(DB_SHARE_SHEET_ID) && url.includes('gid=' + STOCK_URL_SHEET_GID)) body = buildStockUrlCsv();
    else if (url.includes(SALES_SHEET_ID) && url.includes('gid=' + SALES_INDEX_GID)) body = buildSalesIndexCsv(baseline.getFullYear() + '.' + (baseline.getMonth() + 1));
    else if (url.includes(SALES_SHEET_ID) && url.includes('gid=' + SALES_MONTH_GID)) body = buildSalesMonthCsv(31);
    else if (url.includes(SALES_RAW_SHEET_ID) && url.includes('gid=' + SALES_RAW_INABE_ORDER_GID)) body = buildSalesRawInabeCsv(baseline);
    else if (url.includes(TARGET_SHEET_ID) && url.includes('gid=' + TARGET_SHEET_GID)) body = buildHarvestTargetCsv(actualDate);
    else if (url.includes(HARVEST_DAILY_TOTAL_SHEET_ID) && url.includes('gid=' + HARVEST_DAILY_TOTAL_GID)) body = buildDailyTotalCsv(baseline);
    await route.fulfill({ status: 200, contentType: 'text/csv; charset=utf-8', body });
  });

  await page.goto(withBaseToday(PAGE_URL, 2026, 10, 15));
  await page.evaluate(() => {
    document.getElementById('harvestDetailSection').open = true;
    document.getElementById('stockDetailSection').open = true;
  });
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-harvest="M"][data-harvest-offset="0"]');
    return el && el.textContent.trim() !== '－';
  }, null, { timeout: 15000 });
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-stock-forecast="M"][data-stock-forecast-offset="0"]');
    return el && el.textContent.trim() !== '－';
  }, null, { timeout: 15000 });
  if (!opts.noGas && !opts.skipWait) {
    await page.waitForSelector('[data-harvest-input-offset="0"]:not([disabled])', { timeout: 15000 });
    await page.waitForSelector('[data-harvest-ratio-input="M"]:not([disabled])', { timeout: 15000 });
  }
  return { page, posts, loadQueries, gasStore, errors };
}

function text(page, sel) { return page.evaluate(s => { const el = document.querySelector(s); return el ? el.textContent.trim() : null; }, sel); }
function hasClass(page, sel, cls) { return page.evaluate(([s, c]) => { const el = document.querySelector(s); return !!el && el.classList.contains(c); }, [sel, cls]); }
const detailCell = (size, o) => `[data-harvest-detail="${size}"][data-harvest-detail-offset="${o}"]`;
const stockDetailCell = (size, o) => `[data-stock-detail="${size}"][data-stock-detail-offset="${o}"]`;
const mainHarvestCell = (size, o) => `[data-harvest="${size}"][data-harvest-offset="${o}"]`;
const mainStockCell = (size, o) => `[data-stock-forecast="${size}"][data-stock-forecast-offset="${o}"]`;
const ratioInput = size => `[data-harvest-ratio-input="${size}"]`;
const RATIO_TOTAL = '[data-harvest-detail-ratio="合計"]';
const SIZES4 = ['M', 'L', '2L', '袋'];
const INCOMPLETE_MSG = '収穫比率は M・L・2L・袋の4つすべてを入力してください（合計 100）。計算には元の比率を使っています';
const INVALID_NOTE = '収穫比率は 0〜100 の整数（%）で入力してください';

function ratioValues(page) { return page.evaluate(s => s.map(z => document.querySelector('[data-harvest-ratio-input="' + z + '"]').value), SIZES4); }
function ratioPosts(posts) { return posts.filter(p => p.action === 'saveRatio'); }
// 入力欄に打ち込んで Enter で確定する（Enter のあとは欄から離れる）
async function enterRatio(page, size, value) {
  await page.fill(ratioInput(size), value);
  await page.press(ratioInput(size), 'Enter');
}
// 保存（saveRatio）が n 回送られ、画面に「保存しました」が出るまで待つ
async function waitRatioPosts(page, posts, n) {
  for (let i = 0; i < 100 && ratioPosts(posts).length < n; i++) await page.waitForTimeout(100);
  await waitStatus(page, '保存しました');
}
async function waitStatus(page, s) {
  await page.waitForFunction(t => document.getElementById('harvestDetailSaveStatus').textContent.includes(t), s, { timeout: 10000 });
}
// 本体の収穫予測（パネル2）・在庫予測（パネル3）の値をまとめて読む（手入力の比率で変わらないことを確かめる）
function mainSnapshot(page) {
  return page.evaluate(() => Array.from(document.querySelectorAll('#table2 tbody td, #table3 tbody td')).map(c => c.textContent.trim()).join('|'));
}

(async () => {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--disable-features=OverlayScrollbar'] });
  let okCount = 0, ngCount = 0;
  function check(label, ok, extra) {
    console.log('  ' + label + ': ' + (ok ? 'OK' : 'NG') + (!ok && extra !== undefined ? ' (' + JSON.stringify(extra) + ')' : ''));
    if (ok) okCount++; else ngCount++;
  }

  console.log('=== ①純粋関数：入力の読み取りと、4つの状態（空欄・空欄あり・合計が100でない・OK） ===');
  {
    const { page } = await setupPage(browser, { noGas: true });
    const r = await page.evaluate(() => {
      const t = window.__test;
      return {
        parse: ['', ' 30 ', '30%', '０', '１００', '100', '101', '12.5', '-1', 'abc', '30.0', '1e2'].map(t.parseRatioInput),
        empty: t.evaluateRatioDraft({ M: null, L: null, '2L': null, '袋': null }),
        inc: t.evaluateRatioDraft({ M: 30, L: null, '2L': 20, '袋': null }),
        bad: t.evaluateRatioDraft({ M: 30, L: 38, '2L': 20, '袋': 10 }),
        ok: t.evaluateRatioDraft({ M: 30, L: 40, '2L': 20, '袋': 10 }),
        eff: t.effectiveSizeRatios({ M: 0.25, L: 0.5, '2L': 0.125, '袋': 0.125 }, { M: 30, L: 40, '2L': 20, '袋': 10 }),
        effBad: t.effectiveSizeRatios({ M: 0.25, L: 0.5, '2L': 0.125, '袋': 0.125 }, { M: 30, L: 38, '2L': 20, '袋': 10 }),
      };
    });
    check('読み取り：空欄=null、整数・末尾%・全角は可、101・小数・負・文字はundefined',
      JSON.stringify(r.parse) === JSON.stringify([null, 30, 30, 0, 100, 100, undefined, undefined, undefined, undefined, undefined, undefined]), r.parse);
    check('4つとも空欄：empty・合計0・知らせなし', r.empty.status === 'empty' && r.empty.filled === 0 && r.empty.message === '', r.empty);
    check('空欄あり：incomplete・合計は入力した2つだけ（50）', r.inc.status === 'incomplete' && r.inc.sum === 50 && r.inc.message === INCOMPLETE_MSG, r.inc);
    check('合計98：badSum・知らせに「今 98」', r.bad.status === 'badSum' && r.bad.message === '収穫比率の合計が 100 になっていません（今 98）。計算には元の比率を使っています', r.bad);
    check('合計100：ok', r.ok.status === 'ok' && r.ok.sum === 100 && r.ok.message === '', r.ok);
    check('計算に使う比率：OKなら手入力（0〜1）、それ以外は元の比率', JSON.stringify(r.eff) === JSON.stringify({ M: 0.3, L: 0.4, '2L': 0.2, '袋': 0.1 }) && r.effBad.M === 0.25, [r.eff, r.effBad]);
    await page.close();
  }

  console.log('=== ②入力できるのは M・L・2L・袋だけ。空欄のときは元の比率が薄く出る ===');
  {
    const { page, loadQueries, posts, errors } = await setupPage(browser);
    const r = await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('#table2detailBody tr'));
      const ratioCellOf = tr => tr.querySelectorAll('td')[1];
      const byLabel = {};
      rows.forEach(tr => { byLabel[tr.querySelector('th').textContent.trim()] = ratioCellOf(tr); });
      const inp = s => document.querySelector('[data-harvest-ratio-input="' + s + '"]');
      return {
        hasInput: Object.fromEntries(Object.entries(byLabel).map(([k, td]) => [k, !!td.querySelector('input')])),
        placeholders: ['M', 'L', '2L', '袋'].map(s => inp(s).placeholder),
        values: ['M', 'L', '2L', '袋'].map(s => inp(s).value),
        disabled: ['M', 'L', '2L', '袋'].map(s => inp(s).disabled),
        phColor: getComputedStyle(inp('M'), '::placeholder').color,
        kgPhColor: getComputedStyle(document.querySelector('[data-harvest-input-offset="0"]'), '::placeholder').color,
        border: [getComputedStyle(inp('M')).borderTopColor, getComputedStyle(document.querySelector('[data-harvest-input-offset="0"]')).borderTopColor],
        mainRatio: ['M', 'L', '2L', '袋'].map(s => document.querySelector('[data-harvest-ratio="' + s + '"]').textContent.trim()),
        barHidden: document.getElementById('harvestRatioBar').hidden,
        inputCount: document.querySelectorAll('.harvest-input').length,
      };
    });
    check('M・L・2L・袋の比率の欄にだけ入力欄があり、秀・優・合計には無い',
      r.hasInput.M && r.hasInput.L && r.hasInput['2L'] && r.hasInput['袋'] && !r.hasInput['秀'] && !r.hasInput['優'] && !r.hasInput['合計'], r.hasInput);
    check('空欄の欄に、元の比率（前日の収穫実績から求めた値。今と同じ表示）が薄く出る',
      JSON.stringify(r.placeholders) === JSON.stringify(['25%', '50%', '12.5%', '12.5%']) && JSON.stringify(r.placeholders) === JSON.stringify(r.mainRatio) && r.values.every(v => v === ''), r);
    check('入力欄は収穫見込の入力欄と同じ見た目（枠の色・placeholderの色）', r.border[0] === r.border[1] && r.phColor === r.kgPhColor, r);
    check('読み込みが終わると入力できる', r.disabled.every(d => !d), r.disabled);
    check('何も入力していないときは知らせ・元に戻すボタンを出さない', r.barHidden === true);
    check('収穫見込の入力欄の数（19）は変わらない', r.inputCount === 19, r.inputCount);
    check('収穫見込を先に読み（action=load）、続けて収穫比率を読む（action=loadRatio&site=いなべ）',
      loadQueries[0].action === 'load' && loadQueries.some(q => q.action === 'loadRatio' && q.site === 'いなべ'), loadQueries);
    check('開いただけでは何も保存しない', posts.length === 0, posts);
    check('ページのエラーが無い', errors.length === 0, errors);
    await page.close();
  }

  console.log('=== ③読み込み中・保存先が無いときは入力できない ===');
  {
    const { page } = await setupPage(browser, { ratioDelayMs: 2500, skipWait: true });
    await page.waitForSelector('[data-harvest-input-offset="0"]:not([disabled])', { timeout: 15000 });
    const during = await page.evaluate(() => {
      const i = document.querySelector('[data-harvest-ratio-input="M"]');
      return { disabled: i.disabled, title: i.title, reset: document.getElementById('harvestRatioReset').disabled };
    });
    check('収穫比率の読み込み中は入力できない（収穫見込と同じ）', during.disabled && during.title === '収穫比率を読み込み中です' && during.reset, during);
    await page.waitForSelector('[data-harvest-ratio-input="M"]:not([disabled])', { timeout: 15000 });
    check('読み込みが終わると入力できる', true);
    await page.close();
  }
  {
    const { page } = await setupPage(browser, { noGas: true });
    const r = await page.evaluate(() => ['M', 'L', '2L', '袋'].map(s => document.querySelector('[data-harvest-ratio-input="' + s + '"]').disabled));
    check('保存先（GAS）が無いときは入力できない（収穫見込と同じ）', r.every(Boolean), r);
    await page.close();
  }
  {
    const { page } = await setupPage(browser, { failRatioLoad: true, skipWait: true });
    await waitStatus(page, '収穫比率を取得できませんでした');
    const r = await page.evaluate(() => ({
      disabled: document.querySelector('[data-harvest-ratio-input="M"]').disabled,
      kgDisabled: document.querySelector('[data-harvest-input-offset="0"]').disabled,
      err: document.getElementById('harvestDetailSaveStatus').classList.contains('error'),
    }));
    check('収穫比率を読めないときは比率だけ入力できず、知らせを出す（収穫見込は入力できる）', r.disabled && !r.kgDisabled && r.err, r);
    await page.close();
  }

  console.log('=== ④小数や 0〜100 以外の値は入力できない ===');
  {
    const { page, posts } = await setupPage(browser);
    for (const v of ['12.5', '101', '-5', 'abc', '1e2']) {
      await page.fill(ratioInput('M'), v);
      check('「' + v + '」は受け付けない（空欄のまま）', (await page.inputValue(ratioInput('M'))) === '');
    }
    check('受け付けないときは知らせを出す', (await text(page, '#harvestDetailSaveStatus')) === INVALID_NOTE && await hasClass(page, '#harvestDetailSaveStatus', 'error'));
    // 1文字ずつ打つ：「3」「30」は受け付け、「30.」で小数点を打つと「30」に戻る。「305」も100を超えるので「30」に戻る
    await page.fill(ratioInput('M'), '');
    await page.click(ratioInput('M'));
    await page.keyboard.type('30.5');
    check('1文字ずつ打っても小数点は入らない（「30.5」→「30」）', (await page.inputValue(ratioInput('M'))) === '30', await page.inputValue(ratioInput('M')));
    await page.fill(ratioInput('L'), '５０');
    check('全角の数字は受け付ける', (await page.inputValue(ratioInput('L'))) === '５０');
    await page.press(ratioInput('L'), 'Enter');
    check('確定すると「50%」の形で表示する', (await page.inputValue(ratioInput('L'))) === '50%', await page.inputValue(ratioInput('L')));
    await page.fill(ratioInput('M'), '');
    await page.press(ratioInput('M'), 'Enter');
    await page.fill(ratioInput('L'), '');
    await page.press(ratioInput('L'), 'Enter');
    check('ここまで何も保存していない', ratioPosts(posts).length === 0, posts);
    await page.close();
  }

  console.log('=== ⑤1つでも入力すると、4つそろって合計100になるまで合計が赤くなり知らせが出て、保存されない ===');
  {
    const { page, posts } = await setupPage(browser);
    const before = await mainSnapshot(page);
    const origTotal = await text(page, RATIO_TOTAL);
    await enterRatio(page, 'M', '30');
    check('Mだけ入力：合計の欄は入力した値の合計（30%）', (await text(page, RATIO_TOTAL)) === '30%', await text(page, RATIO_TOTAL));
    check('合計の欄が赤', await hasClass(page, RATIO_TOTAL, 'ratio-sum-bad'));
    check('表の下に「4つすべてを入力してください」の知らせ', (await text(page, '#harvestRatioWarn')) === INCOMPLETE_MSG && !(await page.evaluate(() => document.getElementById('harvestRatioBar').hidden)));
    check('計算には元の比率を使う（M=400×25%=100.0）', (await text(page, detailCell('M', 0))) === '100.0' && (await text(page, stockDetailCell('M', 0))) === '160.0');
    await enterRatio(page, 'L', '40');
    await enterRatio(page, '2L', '20');
    check('3つ入力：合計は 90%・赤のまま', (await text(page, RATIO_TOTAL)) === '90%' && await hasClass(page, RATIO_TOTAL, 'ratio-sum-bad'));
    await enterRatio(page, '袋', '8');
    check('4つ入力して合計98：合計 98%・赤', (await text(page, RATIO_TOTAL)) === '98%' && await hasClass(page, RATIO_TOTAL, 'ratio-sum-bad'));
    check('知らせ「収穫比率の合計が 100 になっていません（今 98）」', (await text(page, '#harvestRatioWarn')) === '収穫比率の合計が 100 になっていません（今 98）。計算には元の比率を使っています', await text(page, '#harvestRatioWarn'));
    check('合計が100でないあいだも元の比率で計算する', (await text(page, detailCell('M', 0))) === '100.0' && (await text(page, detailCell('秀', 0))) === '120.0');
    check('このあいだは保存しない', ratioPosts(posts).length === 0, posts);
    // 入力中（確定前）でも合計はすぐ変わる
    await page.fill(ratioInput('袋'), '9');
    check('打っている途中でも合計の欄はすぐ変わる（99%）', (await text(page, RATIO_TOTAL)) === '99%');
    await page.press(ratioInput('袋'), 'Enter');
    check('合計99でも保存しない', ratioPosts(posts).length === 0, posts);
    check('本体（パネル2・パネル3）の値は変わらない', (await mainSnapshot(page)) === before);
    check('入力する前の合計の欄は元の値', origTotal !== '' && origTotal !== '30%', origTotal);
    await page.close();
  }

  console.log('=== ⑥4つそろって合計100になると保存され、詳細の収穫見込と在庫予測の詳細がその比率で計算される ===');
  const store = makeGasStore();
  {
    const { page, posts } = await setupPage(browser, { gasStore: store, loadValues: { '2026-11-15': 300 } });
    const before = await mainSnapshot(page);
    check('（前）見込300の日：M=300×25%=75.0（元の比率）', (await text(page, detailCell('M', 0))) === '75.0');
    check('（前）見込の無い日：M=本体と同じ100.0', (await text(page, detailCell('M', 1))) === (await text(page, mainHarvestCell('M', 1))) && (await text(page, detailCell('M', 1))) === '100.0');
    await enterRatio(page, 'M', '30');
    await enterRatio(page, 'L', '40');
    await enterRatio(page, '2L', '20');
    await enterRatio(page, '袋', '10');
    await waitStatus(page, '保存しました');
    const rp = ratioPosts(posts);
    check('4つまとめて1回だけ保存する（saveRatio・いなべ・M30 L40 2L20 袋10）', rp.length === 1 && rp[0].site === 'いなべ' && JSON.stringify(rp[0].ratio) === JSON.stringify({ M: 30, L: 40, '2L': 20, '袋': 10 }), rp);
    check('合計の欄は 100%・赤くない、知らせは消える', (await text(page, RATIO_TOTAL)) === '100%' && !(await hasClass(page, RATIO_TOTAL, 'ratio-sum-bad')) && (await text(page, '#harvestRatioWarn')) === '');
    check('入力欄は「30%」の形', JSON.stringify(await ratioValues(page)) === JSON.stringify(['30%', '40%', '20%', '10%']), await ratioValues(page));
    check('見込300の日：M=90.0・L=120.0・2L=60.0・袋=30.0（青字）', (await text(page, detailCell('M', 0))) === '90.0' && (await text(page, detailCell('L', 0))) === '120.0' && (await text(page, detailCell('2L', 0))) === '60.0' && (await text(page, detailCell('袋', 0))) === '30.0' && await hasClass(page, detailCell('M', 0), 'harvest-manual'));
    check('見込300の日：秀・優はLを収穫_秀優比率で分ける（120×60%=72.0・120×40%=48.0）', (await text(page, detailCell('秀', 0))) === '72.0' && (await text(page, detailCell('優', 0))) === '48.0');
    check('見込の無い日も、その日の収穫合計（400）×手入力の比率：M=120.0・L=160.0・2L=80.0・袋=40.0・秀=96.0・優=64.0',
      (await text(page, detailCell('M', 1))) === '120.0' && (await text(page, detailCell('L', 1))) === '160.0' && (await text(page, detailCell('2L', 1))) === '80.0' && (await text(page, detailCell('袋', 1))) === '40.0' && (await text(page, detailCell('秀', 1))) === '96.0' && (await text(page, detailCell('優', 1))) === '64.0');
    check('見込の無い日は青字にしない', !(await hasClass(page, detailCell('M', 1), 'harvest-manual')));
    check('収穫合計が無い日（11/20）は「－」のまま', (await text(page, detailCell('M', 5))) === '－');
    // 在庫予測の詳細：M＝80（実績）＋90−20＝150.0 → 翌日 150＋120−20＝250.0
    check('在庫予測の詳細もその比率で計算し直す（M：150.0 → 250.0）', (await text(page, stockDetailCell('M', 0))) === '150.0' && (await text(page, stockDetailCell('M', 1))) === '250.0', [await text(page, stockDetailCell('M', 0)), await text(page, stockDetailCell('M', 1))]);
    check('本体（パネル2・パネル3）の値は変わらない', (await mainSnapshot(page)) === before && (await text(page, mainHarvestCell('M', 1))) === '100.0' && (await text(page, mainStockCell('M', 0))) === '160.0');
    check('元に戻すボタンが出る', !(await page.evaluate(() => document.getElementById('harvestRatioBar').hidden)));
    // 同じ値で Enter を押し直しても、もう一度は送らない
    await page.press(ratioInput('M'), 'Enter');
    await page.waitForTimeout(300);
    check('同じ比率のまま確定しても、もう一度は保存しない', ratioPosts(posts).length === 1, ratioPosts(posts).length);
    await page.close();
  }
  {
    const { page, loadQueries } = await setupPage(browser, { gasStore: store });
    await page.waitForFunction(() => document.querySelector('[data-harvest-ratio-input="M"]').value !== '', null, { timeout: 10000 });
    check('リロードしても保存した比率が残る（入力欄に 30%・40%・20%・10%）', JSON.stringify(await ratioValues(page)) === JSON.stringify(['30%', '40%', '20%', '10%']), await ratioValues(page));
    check('リロード後も、その比率で計算する（M=120.0・在庫予測の詳細 M=180.0）', (await text(page, detailCell('M', 0))) === '120.0' && (await text(page, stockDetailCell('M', 0))) === '180.0', [await text(page, detailCell('M', 0)), await text(page, stockDetailCell('M', 0))]);
    // 基準日を変えても同じ拠点なら比率は読み直さず使い続ける
    const n = loadQueries.filter(q => q.action === 'loadRatio').length;
    await page.click('#nextDay');
    await page.waitForFunction(() => document.querySelector('[data-harvest-ratio-input="M"]').value === '30%' && !document.querySelector('[data-harvest-ratio-input="M"]').disabled, null, { timeout: 10000 });
    await page.waitForTimeout(500);
    check('基準日を変えても比率はそのまま（拠点ごとに1組・全日共通）', JSON.stringify(await ratioValues(page)) === JSON.stringify(['30%', '40%', '20%', '10%']) && loadQueries.filter(q => q.action === 'loadRatio').length === n);
    await page.close();
  }

  console.log('=== ⑦4つとも消す、または「元に戻す」で、前日の収穫実績の比率に戻る ===');
  {
    const { page, posts } = await setupPage(browser, { gasStore: store });
    await page.waitForFunction(() => document.querySelector('[data-harvest-ratio-input="M"]').value !== '', null, { timeout: 10000 });
    for (const s of SIZES4) await enterRatio(page, s, '');
    await waitStatus(page, '保存しました');
    const rp = ratioPosts(posts);
    check('4つとも消すと、保存した比率を消す（ratio:null）', rp.length === 1 && rp[0].ratio === null && !store.ratio['いなべ'], rp);
    check('途中（空欄あり）では保存しない（消すときの1回だけ）', rp.length === 1);
    check('元の比率の表示と計算に戻る（M=100.0・在庫予測の詳細 M=160.0・合計の欄は元の値・赤くない）',
      (await text(page, detailCell('M', 0))) === '100.0' && (await text(page, stockDetailCell('M', 0))) === '160.0' && (await text(page, RATIO_TOTAL)) !== '0%' && !(await hasClass(page, RATIO_TOTAL, 'ratio-sum-bad')));
    check('元の比率が薄く出る・知らせとボタンは隠れる', JSON.stringify(await page.evaluate(() => ['M', 'L', '2L', '袋'].map(s => document.querySelector('[data-harvest-ratio-input="' + s + '"]').placeholder))) === JSON.stringify(['25%', '50%', '12.5%', '12.5%']) && await page.evaluate(() => document.getElementById('harvestRatioBar').hidden));
    // もう一度入れてから「元に戻す」
    for (const [s, v] of [['M', '20'], ['L', '50'], ['2L', '20'], ['袋', '10']]) await enterRatio(page, s, v);
    await waitRatioPosts(page, posts, 2);
    check('もう一度保存した（M20 L50 2L20 袋10）', JSON.stringify(store.ratio['いなべ']) === JSON.stringify({ M: 20, L: 50, '2L': 20, '袋': 10 }));
    await page.click('#harvestRatioReset');
    await waitRatioPosts(page, posts, 3);
    const last = ratioPosts(posts).slice(-1)[0];
    check('「元に戻す」で入力を消し、保存した比率も消す', last.ratio === null && !store.ratio['いなべ'] && (await ratioValues(page)).every(v => v === ''), last);
    check('「元に戻す」のあと元の比率で計算する（M=100.0）', (await text(page, detailCell('M', 0))) === '100.0');
    // 保存していない入力（空欄あり）を「元に戻す」：入力が消えるだけで、何も送らない
    const n = ratioPosts(posts).length;
    await enterRatio(page, 'M', '50');
    await page.click('#harvestRatioReset');
    await page.waitForTimeout(300);
    check('保存していない入力を「元に戻す」と、入力が消えるだけで何も送らない', ratioPosts(posts).length === n && (await ratioValues(page)).every(v => v === '') && !(await hasClass(page, RATIO_TOTAL, 'ratio-sum-bad')));
    await page.close();
  }

  console.log('=== ⑧保存に失敗したとき（収穫見込と同じ出し方） ===');
  {
    const { page } = await setupPage(browser, { failRatioSave: true });
    for (const [s, v] of [['M', '30'], ['L', '40'], ['2L', '20'], ['袋', '10']]) await enterRatio(page, s, v);
    await waitStatus(page, '保存できませんでした');
    const r = await page.evaluate(() => ({
      err: document.getElementById('harvestDetailSaveStatus').classList.contains('error'),
      marks: ['M', 'L', '2L', '袋'].map(s => document.querySelector('[data-harvest-ratio-input="' + s + '"]').classList.contains('save-error')),
      text: document.getElementById('harvestDetailSaveStatus').textContent,
    }));
    check('「保存できませんでした…もう一度Enterで保存し直してください」を赤で出し、4つの欄に印', r.err && r.marks.every(Boolean) && r.text.includes('もう一度Enterで保存し直してください'), r);
    await page.close();
  }

  console.log('=== ⑨拠点ごとに別の比率になる ===');
  {
    const store2 = makeGasStore();
    store2.ratio['いなべ'] = { M: 30, L: 40, '2L': 20, '袋': 10 };
    store2.ratio['群馬'] = { M: 10, L: 60, '2L': 25, '袋': 5 };
    const { page, loadQueries, posts } = await setupPage(browser, { gasStore: store2 });
    await page.waitForFunction(() => document.querySelector('[data-harvest-ratio-input="M"]').value === '30%', null, { timeout: 10000 });
    await page.click('#siteToggle button[data-site="群馬"]');
    await page.waitForFunction(() => document.querySelector('[data-harvest-ratio-input="M"]').value === '10%' && !document.querySelector('[data-harvest-ratio-input="M"]').disabled, null, { timeout: 15000 });
    check('群馬に切り替えると群馬の比率を読み込む（loadRatio&site=群馬）', loadQueries.some(q => q.action === 'loadRatio' && q.site === '群馬') && JSON.stringify(await ratioValues(page)) === JSON.stringify(['10%', '60%', '25%', '5%']), await ratioValues(page));
    await enterRatio(page, 'M', '15');
    await enterRatio(page, '袋', '0');
    await waitStatus(page, '保存しました');
    check('群馬で保存しても、いなべの比率は変わらない', JSON.stringify(store2.ratio['群馬']) === JSON.stringify({ M: 15, L: 60, '2L': 25, '袋': 0 }) && JSON.stringify(store2.ratio['いなべ']) === JSON.stringify({ M: 30, L: 40, '2L': 20, '袋': 10 }) && ratioPosts(posts).every(p => p.site === '群馬'), store2.ratio);
    await page.click('#siteToggle button[data-site="いなべ"]');
    await page.waitForFunction(() => document.querySelector('[data-harvest-ratio-input="M"]').value === '30%' && !document.querySelector('[data-harvest-ratio-input="M"]').disabled, null, { timeout: 15000 });
    check('いなべに戻すと、いなべの比率を読み直す', JSON.stringify(await ratioValues(page)) === JSON.stringify(['30%', '40%', '20%', '10%']) && loadQueries.filter(q => q.action === 'loadRatio' && q.site === 'いなべ').length >= 2);
    await page.close();
  }

  console.log(ngCount === 0 ? 'すべてOK' : 'NGあり');
  console.log('OK ' + okCount + ' / NG ' + ngCount);
  console.log('DONE');
  await browser.close();
  process.exit(ngCount === 0 ? 0 : 1);
})();
