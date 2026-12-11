// 椎茸 日々の過不足確認シート（shiitake-shipment-plan.html）の在庫予測（パネル3・table3）で、
// 収穫予測が無い日（「－」または空欄）の扱いの検証。
//  ① 収穫予測が「－」の日は収穫0として計算を続け、出荷の分だけ在庫が減っていく（在庫予測の詳細と同じ決まり）
//  ② その日から先のマスは文字を少し薄くする（no-harvest）。マイナスの赤・プラスの緑の決まりは今までどおり
//  ③ その手前の日の値は今までと同じ。合計の行も同じ決まりで計算し、薄くする
//  ④ パネル3と在庫予測の詳細（table3detail）が、同じ日で同じ値
//  ⑤ 在庫実績が無いなど計算のもとが無いときは、今までどおり「－」
// 南丹の秀・優（「－」のまま）と群馬は verify_shipment_plan_nantan.js・verify_shipment_plan_gunma_panel23.js で確かめる。
// モックは実際のシートの形（販売予実抽出シートの月タブ・転写タブ・椎茸在庫シートなど）に合わせる。
// 補助関数は verify_shipment_plan_19days.js と同じものをこのファイルに複製して使う（他ファイルへの依存なし）。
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
function buildSalesMonthCsv(maxDay) {
  const rows = salesPlanMonthRows(maxDay);
  for (let day = 1; day <= maxDay; day++) {
    const idx = (day + 3) - 1;
    rows[idx][22] = 20; rows[idx][23] = 40; rows[idx][24] = 10; rows[idx][25] = 60;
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
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', values: {} }) });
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
    else if (url.includes(SALES_SHEET_ID) && url.includes('gid=' + SALES_MONTH_GID)) body = buildSalesMonthCsv(31);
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

// 在庫予測（table3）と、その詳細（table3detail）・収穫予測・出荷予定を1日ずつ読む
function readStock(page) {
  return page.evaluate(() => {
    const SIZES = ['M', 'L', '秀', '優', '2L', '袋'];
    const t = el => el ? el.textContent.trim() : null;
    const out = {};
    SIZES.forEach(s => {
      out[s] = {
        actual: t(document.querySelector('[data-stock-forecast-actual="' + s + '"]')),
        harvest: [], shipment: [], stock: [], faint: [], cls: [], color: [], detail: [],
      };
      for (let o = 0; o < 19; o++) {
        const c = document.querySelector('[data-stock-forecast="' + s + '"][data-stock-forecast-offset="' + o + '"]');
        out[s].harvest.push(t(document.querySelector('[data-harvest="' + s + '"][data-harvest-offset="' + o + '"]')));
        out[s].shipment.push(t(document.querySelector('[data-shipment="' + s + '"][data-shipment-offset="' + o + '"]')));
        out[s].stock.push(t(c));
        out[s].faint.push(c.classList.contains('no-harvest'));
        out[s].cls.push(c.classList.contains('neg') ? 'neg' : c.classList.contains('pos') ? 'pos' : '');
        out[s].color.push(getComputedStyle(c).color);
        out[s].detail.push(t(document.querySelector('[data-stock-detail="' + s + '"][data-stock-detail-offset="' + o + '"]')));
      }
    });
    const totalRow = document.querySelector('#table3 tbody tr:last-child');
    out.total = Array.from(totalRow.querySelectorAll('td')).slice(2).map(c => ({ text: c.textContent.trim(), faint: c.classList.contains('no-harvest') }));
    out.detailTotal = Array.from(document.querySelectorAll('[data-stock-detail="合計"]')).map(c => c.textContent.trim());
    return out;
  });
}

// アプリと同じ決まりで、在庫予測を1日ずつ計算し直す（収穫予測・出荷予定が「－」の日は0）
function expectedSeries(row, gradeOff) {
  let prev = parseNum(row.actual);
  const out = [];
  for (let o = 0; o < 19; o++) {
    if (prev === null || gradeOff) { out.push(null); continue; }
    const v = Math.round((prev + (parseNum(row.harvest[o]) || 0) - (parseNum(row.shipment[o]) || 0)) * 10) / 10;
    out.push(v); prev = v;
  }
  return out;
}
function seriesMatches(row, exp) {
  return exp.every((v, o) => v === null ? row.stock[o] === '－' : parseNum(row.stock[o]) === v);
}
function totalMatches(info) {
  return info.total.every((c, o) => {
    const vals = ['M', 'L', '2L', '袋'].map(s => parseNum(info[s].stock[o])).filter(v => v !== null);
    if (!vals.length) return c.text === '－';
    return Math.abs(parseNum(c.text) - vals.reduce((a, b) => a + b, 0)) < 0.05;
  });
}

(async () => {
  const browser = await chromium.launch();
  let okCount = 0, ngCount = 0;
  function check(label, ok, extra) {
    console.log('  ' + label + ': ' + (ok ? 'OK' : 'NG') + (!ok && extra !== undefined ? ' (' + JSON.stringify(extra) + ')' : ''));
    if (ok) okCount++; else ngCount++;
  }

  // ===================== いなべ（今日＝2026/12/11。転写は 12/20 までしか値が無い） =====================
  console.log('=== いなべ：収穫予測が「－」になる 12/21 から先も在庫予測の計算を続ける ===');
  {
    const today = new Date(2026, 11, 11);
    const { page, errors } = await setupPage(browser, { today });
    await page.evaluate(() => { document.getElementById('harvestDetailSection').open = true; document.getElementById('stockDetailSection').open = true; });
    await settle(page);
    const info = await readStock(page);
    const B = 10; // 12/21 の番号（基準日 12/11 から10日後）

    check('収穫予測 M：12/20 までは 100.0、12/21 から先は「－」（転写に値が無い）',
      info.M.harvest.slice(0, B).every(t => parseNum(t) === 100) && info.M.harvest.slice(B).every(t => t === '－'), info.M.harvest);
    check('出荷予定 M：19日とも 20.0（12月の月タブ）', info.M.shipment.every(t => parseNum(t) === 20), info.M.shipment);

    // 12/20 までは今までと同じ値（実績 M80 から毎日 +80）
    const expBefore = Array.from({ length: B }, (_, i) => 80 + 80 * (i + 1));
    check('在庫予測 M：12/11〜12/20 は今までと同じ値（160.0〜880.0）',
      expBefore.every((v, i) => parseNum(info.M.stock[i]) === v), info.M.stock.slice(0, B));
    // 12/21 から先は収穫0で、出荷の分（20）ずつ減る
    const expAfter = Array.from({ length: 19 - B }, (_, i) => 880 - 20 * (i + 1));
    check('在庫予測 M：12/21 から先も数字が出て、出荷の分（20.0）ずつ減る（860.0〜700.0）',
      expAfter.every((v, i) => parseNum(info.M.stock[B + i]) === v), info.M.stock.slice(B));
    ['L', '2L', '袋', '秀', '優'].forEach(s => {
      const exp = expectedSeries(info[s], false);
      check('在庫予測 ' + s + '：19日とも「前日＋収穫予測（無い日は0）－出荷予定」', exp.every(v => v !== null) && seriesMatches(info[s], exp), { stock: info[s].stock, exp });
    });
    check('秀・優の収穫予測も 12/21 から先は「－」（その日の在庫予測は収穫0で計算している）',
      ['秀', '優'].every(s => info[s].harvest.slice(B).every(t => t === '－') && info[s].harvest.slice(0, B).every(t => parseNum(t) !== null)), [info.秀.harvest, info.優.harvest]);

    // 薄い文字
    const SIZES = ['M', 'L', '秀', '優', '2L', '袋'];
    check('12/21 から先のマスは薄い文字（no-harvest）', SIZES.every(s => info[s].faint.slice(B).every(Boolean)), SIZES.map(s => info[s].faint));
    check('12/20 までのマスは薄くしない', SIZES.every(s => info[s].faint.slice(0, B).every(f => !f)), SIZES.map(s => info[s].faint));
    check('合計の行：12/21 から先は薄い、12/20 までは薄くない',
      info.total.slice(B).every(c => c.faint) && info.total.slice(0, B).every(c => !c.faint), info.total);
    check('合計の行：19日とも M・L・2L・袋 の和（秀・優は入れない）', totalMatches(info), info.total);

    // マイナスの赤い文字（袋は出荷 60・収穫 50 で毎日減り、12/13 からマイナス）
    check('袋：マイナスの日は赤（neg）、0以上は緑（pos）の決まりは今までどおり',
      info.袋.stock.every((t, o) => info.袋.cls[o] === (parseNum(t) >= 0 ? 'pos' : 'neg')), { stock: info.袋.stock, cls: info.袋.cls });
    check('袋：12/21 から先のマイナスのマスは、赤い文字で薄い（同じ赤の60%）',
      info.袋.cls[B] === 'neg' && info.袋.faint[B] && info.袋.color[B] !== info.袋.color[B - 1] && /[,/]\s*0\.6\)$/.test(info.袋.color[B]) && info.袋.cls[B - 1] === 'neg',
      { faint: info.袋.color[B], normal: info.袋.color[B - 1] });
    check('M：12/21 から先のプラスのマスは、緑の文字で薄い（同じ緑の60%）',
      info.M.cls[B] === 'pos' && /[,/]\s*0\.6\)$/.test(info.M.color[B]) && !/[,/]\s*0\.6\)$/.test(info.M.color[B - 1]),
      { faint: info.M.color[B], normal: info.M.color[B - 1] });

    // 詳細と同じ値
    check('パネル3と在庫予測の詳細が、19日とも同じ値（M・L・秀・優・2L・袋）',
      SIZES.every(s => info[s].stock.every((t, o) => t === info[s].detail[o])), SIZES.map(s => ({ s, main: info[s].stock, detail: info[s].detail })));
    check('合計の行も、パネル3と詳細で同じ値', info.total.every((c, o) => c.text === info.detailTotal[o]), { main: info.total.map(c => c.text), detail: info.detailTotal });
    check('ページのエラーなし', errors.length === 0, errors);
    await page.close();
  }

  // ===================== 計算のもとが無いとき（秀・優の在庫実績が出せない） =====================
  console.log('=== 計算のもとが無いとき：秀優比率シートに「在庫予測」の行が無い → 秀・優の在庫予測は今までどおり「－」 ===');
  {
    const today = new Date(2026, 11, 11);
    const { page, errors } = await setupPage(browser, { today, noStockGradeRows: true });
    await settle(page);
    const info = await readStock(page);
    check('秀・優の在庫実績は「－」', info.秀.actual === '－' && info.優.actual === '－', [info.秀.actual, info.優.actual]);
    check('秀・優の在庫予測は19日とも「－」で、12/21 から先も薄い文字にしない',
      ['秀', '優'].every(s => info[s].stock.every(t => t === '－') && info[s].faint.every(f => !f) && info[s].cls.every(c => c === '')), [info.秀.stock, info.秀.faint]);
    check('M・L・2L・袋 は 12/21 から先も計算が続く（M 12/29＝700.0）', parseNum(info.M.stock[18]) === 700 && ['L', '2L', '袋'].every(s => parseNum(info[s].stock[18]) !== null), info.M.stock);
    check('合計の行は M・L・2L・袋 の和', totalMatches(info), info.total);
    check('ページのエラーなし', errors.length === 0, errors);
    await page.close();
  }

  await browser.close();
  console.log('');
  console.log((ngCount === 0 ? 'すべてOK' : 'NGあり') + ' (OK ' + okCount + ' / NG ' + ngCount + ')');
  console.log('DONE');
  process.exit(ngCount === 0 ? 0 : 1);
})();
