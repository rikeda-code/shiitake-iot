// 椎茸 日々の過不足確認シート（shiitake-shipment-plan.html）の
//  (1) 在庫予測の詳細（table3detail）の薄い文字（no-harvest）：その日の収穫見込が「－」・空欄で収穫0として計算したマスは薄く、
//      手入力した日は普通の色。入力を変える・消すとその場で切り替わる。合計の行も同じ決まり。パネル3（table3）と同じ見た目
//  (2) 大きい数字がマスの幅（74px）に入りきらないとき：そのマスだけ文字を小さく（12px まで）、それでも入らなければ整数で見せる。
//      セルの中の文字（計算に使う値）は変えない。小さい数字のマスは今までと同じ大きさ
// の検証。モックは verify_shipment_plan_stock_no_harvest.js と同じ（実際のシートの形）。違いは、GAS の読み込みで収穫見込の
// 手入力を返せること（保存は受けるだけ）と、大きい数字を出すために袋の出荷予定を 1500 にできること。
const { chromium } = require('playwright');

function csvCell(v) { if (v === null || v === undefined) return ''; const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function csvRow(cells) { return cells.map(csvCell).join(','); }
function toCsvText(rows) { return '﻿' + rows.map(csvRow).join('\r\n') + '\r\n'; }
// 販売予実抽出シートの月タブ（実際のシートと同じ形）。1〜3行目＝見出し（拠点・版・販売形態/サイズ）、
// 4行目以降＝日別（A4＝「日付」・B列＝日）、最後に「合計」行。1拠点28列で、いなべ・群馬・南丹の順（2026.11タブの形）。
// いなべの受注計画のサイズの列＝W〜Z列(22〜25)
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
function ymKey(d) { return d.getFullYear() + '.' + (d.getMonth() + 1); }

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
const STOCK_URL_SHEET_GID = '717295394';
const HARVEST_DAILY_TOTAL_SHEET_ID = '1B7XEllKSlCEfkBPmNf_fvAz48I6XvMS3hfT_Dy4w_Tw';
const HARVEST_DAILY_TOTAL_GID = '1164843574';
const TARGET_SHEET_ID = 'FAKE_TARGET_SHEET_ID';
const TARGET_SHEET_GID = '999999999';
const SALES_MONTH_GID = '111111111';
const FAKE_GAS_URL = 'https://script.google.com/macros/s/TEST_SHIPMENT_HARVEST_FORECAST/exec';
const PAGE_URL = 'http://localhost:8812/shiitake-shipment-plan.html';

// シナリオ（today＝開いた日＝基準日 2026/12/11。実績日＝その前日）：
//   - 在庫実績（基準日の前日・椎茸在庫シート）：M 製品50＋生30＝80 / L 100＋60＝160 / 2L 20＋10＝30 / 袋 15＋5＝20
//   - 出荷予定（販売予実抽出シートの12月タブ）：M20・L40・2L10・袋60 を毎日
//   - 収穫実績（実績日・収獲目標値シート）：M100・L200・2L50・袋50（比率 M.25・L.5・2L.125・袋.125）
//   - 転写（日別収穫合計）：12月の列の 1〜20日だけ 400kg（21日から下は空欄）
//   → 12/20 までは在庫予測 M が毎日 +80、12/21 から先は収穫0で 毎日 −20
function buildStockCsv(today) {
  const dates = [];
  for (let i = -4; i <= 2; i++) dates.push(addDays(today, i));
  const header = ['', ''].concat(dates.map(d => dstr(d.getFullYear(), d.getMonth() + 1, d.getDate())));
  const rows = [header];
  function row(label, v) {
    const cells = ['', label];
    dates.forEach(d => cells.push(sameDay(d, addDays(today, -1)) ? v : ''));
    rows.push(cells);
  }
  row('M製品在庫', 50); row('M生在庫', 30);
  row('L製品在庫', 100); row('L生在庫　秀Ｌ_40　優Ｌ_60', 60);
  row('2L製品在庫', 20); row('2L生在庫', 10);
  row('袋製品在庫', 15); row('袋生在庫', 5);
  return toCsvText(rows);
}
function buildGradeRatioCsv(noStockRows) {
  if (noStockRows) return toCsvText([['パネル', '等級', '比率'], ['収穫予測', '秀', 60], ['', '優', 40]]);
  return toCsvText([['パネル', '等級', '比率'], ['収穫予測', '秀', 60], ['', '優', 40], ['在庫予測', '秀', 30], ['', '優', 20]]);
}
function buildSalesMonthCsv(maxDay, bagShipment) {
  const rows = salesPlanMonthRows(maxDay);
  for (let day = 1; day <= maxDay; day++) {
    const idx = (day + 3) - 1;
    rows[idx][22] = 20; rows[idx][23] = 40; rows[idx][24] = 10; rows[idx][25] = bagShipment || 60;
  }
  return toCsvText(rows);
}
function buildSalesRawInabeCsv(today) {
  const dates = [];
  for (let i = 0; i < 19; i++) dates.push(addDays(today, i));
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
function buildStockUrlCsv() {
  return toCsvText([
    ['出荷量', 'いなべ', '群馬', '南丹'],
    [2026, 'https://docs.google.com/spreadsheets/d/' + STOCK_SHEET_ID + '/edit?gid=' + STOCK_SHEET_GID + '#gid=' + STOCK_SHEET_GID, '', ''],
    [2027, 'https://docs.google.com/spreadsheets/d/' + STOCK_SHEET_ID + '/edit?gid=' + STOCK_SHEET_GID + '#gid=' + STOCK_SHEET_GID, '', ''],
  ]);
}
function buildHarvestUrlCsv(actualDate) {
  return toCsvText([
    ['収穫管理表', 'いなべ', '群馬', '南丹'],
    [dstr(actualDate.getFullYear(), actualDate.getMonth() + 1, 1), 'https://docs.google.com/spreadsheets/d/' + TARGET_SHEET_ID + '/edit#gid=' + TARGET_SHEET_GID, '', ''],
  ]);
}
function buildHarvestTargetCsv(actualDate) {
  return toCsvText([['日付', 'M', 'L', '2L', '袋'], [dstr(actualDate.getFullYear(), actualDate.getMonth() + 1, actualDate.getDate()), 100, 200, 50, 50]]);
}
// 転写タブ：1行目＝年月の見出し（「2026.11」）、2行目以降＝1日,2日,…。基準日の月の列だけ置く
function buildDailyTotalCsv(today) {
  const rows = [['', '見込み1', ymKey(today)]];
  for (let day = 1; day <= 31; day++) rows.push([String(day), '', day <= 20 ? 400 : '']);
  return toCsvText(rows);
}

async function setupPage(browser, opts) {
  const today = opts.today;
  const actualDate = addDays(today, -1);
  const page = opts.mobile
    ? await (await browser.newContext({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true })).newPage()
    : await browser.newPage({ viewport: { width: opts.width || 1280, height: opts.height || 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await fixTodayTo(page, today.getFullYear(), today.getMonth(), today.getDate());
  await page.route(u => new URL(u).pathname.endsWith('/shiitake-shipment-plan.html'), async route => {
    const res = await route.fetch();
    const html = await res.text();
    const re = /var HARVEST_FORECAST_GAS_URL = '[^']*';/;
    if (!re.test(html)) throw new Error('HARVEST_FORECAST_GAS_URLの定義が見つからない');
    await route.fulfill({ response: res, body: html.replace(re, "var HARVEST_FORECAST_GAS_URL = '" + FAKE_GAS_URL + "';") });
  });
  await page.route(FAKE_GAS_URL + '**', async route => {
    if (route.request().method() === 'POST') { await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok' }) }); return; }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', values: opts.loadValues || {} }) });
  });
  await page.route('**/export**', async route => {
    const url = decodeURIComponent(route.request().url());
    let body = '﻿\r\n';
    if (url.includes(STOCK_SHEET_ID) && url.includes('gid=' + STOCK_SHEET_GID)) body = buildStockCsv(today);
    else if (url.includes(STOCK_SHEET_ID) && url.includes('gid=' + ALLOCATION_SHEET_GID)) body = toCsvText([['key', 'include', 'exclude', 'factor', 'target']]);
    else if (url.includes(DB_SHARE_SHEET_ID) && url.includes('gid=' + GRADE_RATIO_SHEET_GID)) body = buildGradeRatioCsv(opts.noStockGradeRows);
    else if (url.includes(DB_SHARE_SHEET_ID) && url.includes('gid=' + HARVEST_URL_SHEET_GID)) body = buildHarvestUrlCsv(actualDate);
    else if (url.includes(DB_SHARE_SHEET_ID) && url.includes('gid=' + STOCK_URL_SHEET_GID)) body = buildStockUrlCsv();
    else if (url.includes(SALES_SHEET_ID) && url.includes('gid=' + SALES_INDEX_GID)) body = toCsvText([['年月', 'URL'], [ymKey(today), 'https://docs.google.com/spreadsheets/d/' + SALES_SHEET_ID + '/edit#gid=' + SALES_MONTH_GID]]);
    else if (url.includes(SALES_SHEET_ID) && url.includes('gid=' + SALES_MONTH_GID)) body = buildSalesMonthCsv(31, opts.bagShipment);
    else if (url.includes(SALES_RAW_SHEET_ID) && url.includes('gid=' + SALES_RAW_INABE_ORDER_GID)) body = buildSalesRawInabeCsv(today);
    else if (url.includes(TARGET_SHEET_ID) && url.includes('gid=' + TARGET_SHEET_GID)) body = buildHarvestTargetCsv(actualDate);
    else if (url.includes(HARVEST_DAILY_TOTAL_SHEET_ID) && url.includes('gid=' + HARVEST_DAILY_TOTAL_GID)) body = buildDailyTotalCsv(today);
    await route.fulfill({ status: 200, contentType: 'text/csv; charset=utf-8', body });
  });
  await page.goto(PAGE_URL);
  await page.waitForFunction(() => {
    const a = document.querySelector('[data-stock-forecast="M"][data-stock-forecast-offset="0"]');
    const b = document.querySelector('[data-shipment="M"][data-shipment-offset="0"]');
    return a && b && a.textContent.trim() !== '－' && b.textContent.trim() !== '－';
  }, null, { timeout: 15000 });
  await settle(page);
  return { page, errors };
}

async function settle(page) {
  await page.waitForLoadState('networkidle');
  let prev = null;
  for (let i = 0; i < 20; i++) {
    const snap = await page.evaluate(() => ['table1', 'table2', 'table2detail', 'table3', 'table3detail'].map(id => document.getElementById(id).tBodies[0].textContent).join('|'));
    if (snap === prev) return;
    prev = snap;
    await page.waitForTimeout(250);
  }
}

async function showTable(page, id) {
  await page.evaluate(id => { const t = document.getElementById(id); window.scrollTo(0, t.getBoundingClientRect().top + window.scrollY - 220); }, id);
  await page.waitForTimeout(200);
}

function parseNum(t) {
  t = String(t || '').trim();
  if (t === '' || t === '－') return null;
  const n = Number(t.replace(/,/g, ''));
  return isNaN(n) ? null : n;
}

// 在庫予測（table3）と詳細（table3detail）を1日ずつ読む（文字・薄い文字・プラス/マイナス・文字の色）
function readStockBoth(page) {
  return page.evaluate(() => {
    const t = el => el ? el.textContent.trim() : null;
    const cellInfo = c => ({ text: t(c), faint: c.classList.contains('no-harvest'), cls: c.classList.contains('neg') ? 'neg' : c.classList.contains('pos') ? 'pos' : '', color: getComputedStyle(c).color });
    const out = { detail: {}, main: {}, harvestDetail: {} };
    ['M', 'L', '秀', '優', '2L', '袋', '合計'].forEach(s => {
      out.detail[s] = Array.from(document.querySelectorAll('[data-stock-detail="' + s + '"]')).map(cellInfo);
      if (s !== '合計') {
        out.main[s] = Array.from(document.querySelectorAll('[data-stock-forecast="' + s + '"]')).map(cellInfo);
        out.harvestDetail[s] = Array.from(document.querySelectorAll('[data-harvest-detail="' + s + '"]')).map(t);
      }
    });
    out.main['合計'] = Array.from(document.querySelector('#table3 tbody tr:last-child').querySelectorAll('td')).slice(2).map(cellInfo);
    return out;
  });
}
const input = o => `[data-harvest-input-offset="${o}"]`;
const isNum = t => parseNum(t) !== null;
async function commitInput(page, o, value) {
  await page.fill(input(o), value);
  await page.press(input(o), 'Enter');
  await page.waitForTimeout(400);
  await settle(page);
}

// 5つの表の文字だけのマスを読む（文字・幅・文字の大きさ・収め方の印）
function readFit(page) {
  return page.evaluate(() => {
    const out = [];
    ['table1', 'table2', 'table2detail', 'table3', 'table3detail'].forEach(id => {
      document.querySelectorAll('#' + id + ' tbody td').forEach(c => {
        if (!c.clientWidth || c.children.length) return;
        const cs = getComputedStyle(c);
        const r = document.createRange(); r.selectNodeContents(c);
        const before = getComputedStyle(c, '::before');
        out.push({
          id, text: c.textContent.trim(), fit: c.getAttribute('data-fit'), fitInt: c.getAttribute('data-fit-int'),
          fontPx: parseFloat(cs.fontSize), inlinePx: c.style.fontSize, ratioCol: c.classList.contains('ratio-col'), beforeContent: before.content, beforePx: parseFloat(before.fontSize),
          room: c.clientWidth - parseFloat(cs.paddingRight) - 2, textW: r.getBoundingClientRect().width,
          width: c.offsetWidth, font: cs.fontWeight + ' ' + cs.fontFamily,
          sel: c.getAttribute('data-stock-forecast') ? '[data-stock-forecast="' + c.getAttribute('data-stock-forecast') + '"][data-stock-forecast-offset="' + c.getAttribute('data-stock-forecast-offset') + '"]' : null,
        });
      });
    });
    return out;
  });
}
// 整数にした数字の、見えている幅（::before の文字）を測る
function intTextWidth(page, text, px, weight) {
  return page.evaluate(([text, px, weight]) => {
    const c = document.querySelector('#table3 tbody td');
    const sp = document.createElement('span');
    sp.style.cssText = 'position:absolute; visibility:hidden; white-space:nowrap; font-variant-numeric:tabular-nums;';
    sp.style.fontFamily = getComputedStyle(c).fontFamily; sp.style.fontWeight = weight; sp.style.fontSize = px + 'px';
    sp.textContent = text; document.body.appendChild(sp);
    const w = sp.getBoundingClientRect().width; sp.remove(); return w;
  }, [text, px, weight]);
}
function roundAway(v) { return v < 0 ? -Math.round(-v) : Math.round(v); }

(async () => {
  const browser = await chromium.launch();
  let okCount = 0, ngCount = 0;
  function check(label, ok, extra) {
    console.log('  ' + label + ': ' + (ok ? 'OK' : 'NG') + (!ok && extra !== undefined ? ' (' + JSON.stringify(extra) + ')' : ''));
    if (ok) okCount++; else ngCount++;
  }
  const B = 10;   // 12/21（収穫予測が「－」になる最初の日）の番号
  const MAN = 12; // 12/23（収穫見込を手入力した日）

  // ===================== (1) 在庫予測の詳細の薄い文字 =====================
  console.log('=== (1) 在庫予測の詳細：収穫0で計算したマスは薄い文字、手入力した日は普通の色 ===');
  {
    const today = new Date(2026, 11, 11);
    const { page, errors } = await setupPage(browser, { today, loadValues: { '2026-12-23': 1500 } });
    await page.evaluate(() => { document.getElementById('harvestDetailSection').open = true; document.getElementById('stockDetailSection').open = true; });
    await settle(page);
    let v = await readStockBoth(page);
    const SIZES = ['M', 'L', '秀', '優', '2L', '袋'];
    check('収穫見込（詳細）M：12/20 までは数字、12/23 は手入力で数字、ほかの 12/21 から先は「－」',
      v.harvestDetail.M.every((t, o) => (o < B || o === MAN) ? isNum(t) : t === '－'), v.harvestDetail.M);
    // 共通の決まり：在庫予測が数字で、その日の収穫見込が数字でないマスだけ薄い
    check('詳細の各マス：薄いのは「在庫予測が数字で、その日の収穫見込が「－」」のマスだけ（M・L・秀・優・2L・袋、19日）',
      SIZES.every(s => v.detail[s].every((c, o) => c.faint === (isNum(c.text) && !isNum(v.harvestDetail[s][o])))), SIZES.map(s => v.detail[s].map(c => c.faint)));
    check('詳細 M：12/21・12/22・12/24〜12/29 は薄い、12/23（手入力）と 12/20 までは普通の色',
      v.detail.M.every((c, o) => c.faint === (o >= B && o !== MAN)), v.detail.M.map(c => c.faint));
    check('詳細の合計の行：12/21 から先は薄い（手入力の 12/23 は普通の色）、12/20 までは薄くない',
      v.detail['合計'].every((c, o) => c.faint === (o >= B && o !== MAN)), v.detail['合計'].map(c => c.faint));
    check('詳細：プラスは緑（pos）、マイナスは赤（neg）の決まりは今までどおり',
      SIZES.concat(['合計']).every(s => v.detail[s].every(c => c.cls === (parseNum(c.text) >= 0 ? 'pos' : 'neg'))), SIZES.map(s => v.detail[s].map(c => c.cls)));
    check('手入力の無い日（12/22 まで）は、詳細とパネル3が同じ文字・同じ薄さ・同じ色',
      SIZES.concat(['合計']).every(s => v.detail[s].slice(0, MAN).every((c, o) => c.text === v.main[s][o].text && c.faint === v.main[s][o].faint && c.color === v.main[s][o].color)),
      SIZES.map(s => ({ s, d: v.detail[s].slice(B, MAN), m: v.main[s].slice(B, MAN) })));
    check('薄い文字の色は、パネル3の薄い文字と同じ（同じ赤・緑の60%）',
      /[,/]\s*0\.6\)$/.test(v.detail.M[B].color) && v.detail.M[B].color === v.main.M[B].color && !/[,/]\s*0\.6\)$/.test(v.detail.M[MAN].color), [v.detail.M[B].color, v.main.M[B].color, v.detail.M[MAN].color]);
    check('パネル3は手入力を使わないので、12/23 も薄いまま', v.main.M[MAN].faint && v.main['合計'][MAN].faint, [v.main.M[MAN], v.main['合計'][MAN]]);

    // 手入力を足す → その場で普通の色に
    await commitInput(page, 14, '800');
    v = await readStockBoth(page);
    check('12/25 に手入力（800）すると、詳細の 12/25 はその場で普通の色になる（M・合計）', !v.detail.M[14].faint && !v.detail['合計'][14].faint && isNum(v.harvestDetail.M[14]), [v.detail.M[14], v.harvestDetail.M[14]]);
    check('12/24・12/26 は薄いまま', v.detail.M[13].faint && v.detail.M[15].faint);
    // 手入力を消す → その場で薄く戻る
    await commitInput(page, MAN, '');
    v = await readStockBoth(page);
    check('12/23 の手入力を消すと、その場で薄い文字に戻る（M・合計）', v.harvestDetail.M[MAN] === '－' && v.detail.M[MAN].faint && v.detail['合計'][MAN].faint, [v.harvestDetail.M[MAN], v.detail.M[MAN]]);
    check('手入力を変えた後も、詳細の薄いマスは「その日の収穫見込が「－」」のマスと一致',
      SIZES.every(s => v.detail[s].every((c, o) => c.faint === (isNum(c.text) && !isNum(v.harvestDetail[s][o])))));
    check('ページのエラーなし', errors.length === 0, errors);
    await page.close();
  }

  // ===================== (2) 大きい数字をマスに収める =====================
  console.log('=== (2) 大きい数字（袋の出荷予定 1500/日 で在庫予測が -27,980 まで減る）をマスの幅に収める ===');
  {
    const today = new Date(2026, 11, 11);
    const { page, errors } = await setupPage(browser, { today, bagShipment: 1500 });
    await page.evaluate(() => { document.getElementById('harvestDetailSection').open = true; document.getElementById('stockDetailSection').open = true; });
    await settle(page);
    await page.waitForTimeout(300);
    const cells = await readFit(page);
    const t3 = cells.filter(c => c.id === 'table3');
    const bag18 = await page.evaluate(() => document.querySelector('[data-stock-forecast="袋"][data-stock-forecast-offset="18"]').textContent.trim());
    check('袋の在庫予測 12/29 は -27980.0（計算に使う値・セルの文字は変えない）', bag18 === '-27980.0', bag18);

    const ints = cells.filter(c => c.fit === 'int');
    const shrinks = cells.filter(c => c.fit === 'shrink');
    check('12px でも入らない数字は整数で見せる（例がある）', ints.length > 0, cells.filter(c => c.fit).map(c => [c.id, c.text, c.fit]));
    check('整数で見せるマス：見せる値は四捨五入した整数（-11,540.6 → -11,541 と同じ丸め）で、セルの文字は小数のまま',
      ints.every(c => c.fitInt === roundAway(parseNum(c.text)).toLocaleString('en-US') && /\.\d$/.test(c.text) && c.beforeContent === '"' + c.fitInt + '"'), ints.map(c => [c.text, c.fitInt, c.beforeContent]));
    let intFits = true;
    for (const c of ints) {
      const w = await intTextWidth(page, c.fitInt, c.beforePx, c.font.split(' ')[0]);
      if (!(c.beforePx >= 12 && w <= c.room + 0.5)) { intFits = false; console.log('    ', c.text, c.fitInt, c.beforePx, w, c.room); }
    }
    check('整数で見せるマスは、12px 以上の大きさで幅に収まっている', intFits);
    check('小さくしたマスは 12px〜14px で、幅に収まっている', shrinks.length > 0 && shrinks.every(c => c.fontPx >= 12 && c.fontPx < 14.5 && c.textW <= c.room + 0.5), shrinks.map(c => [c.id, c.text, c.fontPx, c.textW, c.room]));
    check('5つの表のどのマスも、隣の列にぶつかるほどはみ出さない（整数で見せるマス以外は、文字の幅が「マスの幅−右の余白−2px」以内）',
      cells.filter(c => c.fit !== 'int').every(c => c.textW <= c.room + 0.5), cells.filter(c => c.fit !== 'int' && c.textW > c.room + 0.5).map(c => [c.id, c.text, c.textW, c.room]));
    const small = cells.filter(c => !c.fit && c.text !== '－' && c.text !== '');
    // 入りきる数字のマスは文字の大きさを書き換えない（CSS のまま：日付の列は 14.5px、比率の列は 13px）
    check('入りきる数字のマスは今までと同じ大きさ（文字の大きさを書き換えず、日付の列は 14.5px・比率の列は 13px のまま）',
      small.length > 0 && small.every(c => c.inlinePx === '' && (c.fontPx === 14.5 || (c.ratioCol && c.fontPx === 13))), small.filter(c => !(c.inlinePx === '' && (c.fontPx === 14.5 || (c.ratioCol && c.fontPx === 13)))).map(c => [c.id, c.text, c.fontPx, c.inlinePx]));
    check('在庫予測 M の 12/11（160.0）は 14.5px のまま', t3.some(c => c.sel === '[data-stock-forecast="M"][data-stock-forecast-offset="0"]' && c.text === '160.0' && !c.fit && c.fontPx === 14.5));
    const dayW = await page.evaluate(() => ['table1', 'table2', 'table2detail', 'table3', 'table3detail'].map(id => {
      const row = document.querySelector('#' + id + ' tbody tr');
      return Array.from(row.cells).slice(3).map(c => c.offsetWidth);
    }));
    check('日付の列の幅は 74px のまま（5つの表の19列とも）', dayW.every(r => r.length === 19 && r.every(w => w === 74)), dayW);
    // 合計の行は、整数で見せていても、小数のままの値で足している
    const sums = await page.evaluate(() => {
      const n = t => Number(String(t).trim().replace(/,/g, ''));
      const tot = Array.from(document.querySelector('#table3 tbody tr:last-child').querySelectorAll('td')).slice(2).map(c => n(c.textContent));
      const rows = ['M', 'L', '2L', '袋'].map(s => Array.from(document.querySelectorAll('[data-stock-forecast="' + s + '"]')).map(c => n(c.textContent)));
      return tot.map((v, o) => [v, Math.round(rows.reduce((a, r) => a + r[o], 0) * 10) / 10]);
    });
    check('在庫予測の合計の行は、小数のままの値の和（見た目を整数にしても計算は変わらない）', sums.every(([a, b]) => Math.abs(a - b) < 0.05), sums);

    // 中身が小さい数字に変わると、その場で元の大きさに戻る
    const target = ints.find(c => c.sel) || ints[0];
    const back = await page.evaluate(async (sel) => {
      const c = sel ? document.querySelector(sel) : document.querySelector('[data-fit="int"]');
      c.textContent = '12.3';
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      return { fit: c.getAttribute('data-fit'), cls: c.classList.contains('fit-int'), px: parseFloat(getComputedStyle(c).fontSize) };
    }, target ? target.sel : null);
    check('マスの数字が小さく変わると、その場で印が外れて 14.5px に戻る', back.fit === null && !back.cls && back.px === 14.5, back);
    check('ページのエラーなし', errors.length === 0, errors);
    await page.close();
  }

  // ===================== スマートフォンの幅でも収まる =====================
  console.log('=== (2) 幅375px（スマートフォン）でも、大きい数字が隣の列にぶつからない ===');
  {
    const today = new Date(2026, 11, 11);
    const { page, errors } = await setupPage(browser, { today, bagShipment: 1500, mobile: true });
    await page.evaluate(() => { document.getElementById('stockDetailSection').open = true; });
    await settle(page);
    await page.waitForTimeout(300);
    const cells = await readFit(page);
    check('どのマスもはみ出さない（整数で見せるマス以外）', cells.filter(c => c.fit !== 'int').every(c => c.textW <= c.room + 0.5), cells.filter(c => c.fit !== 'int' && c.textW > c.room + 0.5).map(c => [c.id, c.text, c.textW, c.room]));
    check('整数で見せるマスがある（在庫予測の合計の行など）', cells.some(c => c.fit === 'int'));
    check('ページのエラーなし', errors.length === 0, errors);
    await page.close();
  }

  await browser.close();
  console.log('');
  console.log((ngCount === 0 ? 'すべてOK' : 'NGあり') + ' (OK ' + okCount + ' / NG ' + ngCount + ')');
  console.log('DONE');
  process.exit(ngCount === 0 ? 0 : 1);
})();
