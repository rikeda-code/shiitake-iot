// 椎茸 日々の過不足確認シート（shiitake-shipment-plan.html）の表示期間（基準日〜18日後の19列）と、
// 横スクロール（5つの表を同じ位置にそろえる・つまみは在庫・出荷予定の表の上の1本だけ・左の3列は固定）の検証。
//  ① 5つの表すべてが19列（＋左の3列）で、日付・曜日が正しい（月またぎ・年またぎを含む）。見出しの文も日数に合わせる
//  ② 10日後より先の列でも、合計の行・在庫予測の積み上げが正しい。シートの無い月の列は「－」
//  ③ 横スクロールのバーは1本だけ（各表のスクロールバーは隠す）。パネル1の表のすぐ上にあり、
//     下へスクロールしても画面上の見出しのすぐ下に貼り付く（見出しと重ならない）
//  ④ 表の横の動き（トラックパッドの横移動・Shift＋ホイール）、バーのつまみのドラッグ、スマートフォンの
//     指でのなぞりのどれでも、5つの表とつまみが同じ位置になる。左の3列は動かない。閉じていた詳細は開いたときに同じ位置
//  ⑤ 基準日・実績日を変えると左端に戻る
// モックは実際のシートの形（販売予実抽出シートの月タブ・転写タブ・椎茸在庫シートなど）に合わせる。
// 補助関数は verify_shipment_plan_layout_state.js と同じものをこのファイルに複製して使う（他ファイルへの依存なし）。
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

// シナリオ（today＝開いた日＝基準日。実績日＝その前日）：
//   - 在庫実績（基準日の前日・椎茸在庫シート）：M 製品50＋生30＝80 / L 100＋60＝160 / 2L 20＋10＝30 / 袋 15＋5＝20
//   - 出荷予定（販売予実抽出シートの月タブ。シート判別にあるのは基準日の月だけ）：M20・L40・2L10・袋10 を毎日
//   - 収穫実績（実績日・収獲目標値シート）：M100・L200・2L50・袋50（比率 M.25・L.5・2L.125・袋.125）
//   - 転写（日別収穫合計）：基準日の月の列だけ、毎日400kg（翌月の列は無い）
//   → 基準日の月の中では、在庫予測は M が毎日 +80（＝100−20）、L が +160、2L が +40、袋が +40 ずつ増える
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
function buildGradeRatioCsv() {
  return toCsvText([['パネル', '等級', '比率'], ['収穫予測', '秀', 60], ['', '優', 40], ['在庫予測', '秀', 30], ['', '優', 20]]);
}
function buildSalesMonthCsv(maxDay) {
  const rows = salesPlanMonthRows(maxDay);
  for (let day = 1; day <= maxDay; day++) {
    const idx = (day + 3) - 1;
    rows[idx][22] = 20; rows[idx][23] = 40; rows[idx][24] = 10; rows[idx][25] = 10;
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
  for (let day = 1; day <= 31; day++) rows.push([String(day), '', 400]);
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
    else if (url.includes(DB_SHARE_SHEET_ID) && url.includes('gid=' + GRADE_RATIO_SHEET_GID)) body = buildGradeRatioCsv();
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
const WD = ['日', '月', '火', '水', '木', '金', '土'];
// 画面の日付の書き方は「11/14 土」「12/01 火」（月・日は2桁）
function expectDateText(d) { return String(d.getMonth() + 1).padStart(2, '0') + '/' + String(d.getDate()).padStart(2, '0') + ' ' + WD[d.getDay()]; }

// 5つの表の横の位置・つまみの位置・左の列の位置をまとめて読む
function readScroll(page) {
  return page.evaluate(() => {
    // 予定＋実績のパネル（.actual-panel。最初は閉じている）の表はここでは数えない（開いたときにそろえるのは verify_shipment_plan_actual_view.js で確かめる）
    const els = Array.from(document.querySelectorAll('.table-scroll:not(.actual-panel .table-scroll)'));
    const thumb = document.getElementById('hscrollThumb');
    const row = document.querySelector('#table1 tbody tr');
    return {
      lefts: els.map(e => Math.round(e.scrollLeft)),
      thumbX: Math.round(thumb.getBoundingClientRect().left),
      fixedX: [1, 2].map(i => Math.round(row.cells[i].getBoundingClientRect().left)),
      dayX: Math.round(row.cells[3].getBoundingClientRect().left),
    };
  });
}
const allSame = a => a.every(v => v === a[0]);

(async () => {
  const browser = await chromium.launch();
  let okCount = 0, ngCount = 0;
  function check(label, ok, extra) {
    console.log('  ' + label + ': ' + (ok ? 'OK' : 'NG') + (!ok && extra !== undefined ? ' (' + JSON.stringify(extra) + ')' : ''));
    if (ok) okCount++; else ngCount++;
  }

  // ===================== ①② 列の数・日付・合計・在庫予測（今日＝2026/11/14、月またぎ） =====================
  console.log('=== ①② 19列・日付と曜日（月またぎ）・10日後より先の合計と在庫予測 ===');
  {
    const today = new Date(2026, 10, 14);
    const { page, errors } = await setupPage(browser, { today });
    await page.evaluate(() => { document.getElementById('harvestDetailSection').open = true; document.getElementById('stockDetailSection').open = true; });
    await settle(page);
    const info = await page.evaluate(() => {
      const ids = ['table1', 'table2', 'table2detail', 'table3', 'table3detail'];
      const cells = sel => Array.from(document.querySelectorAll(sel)).map(c => c.textContent.trim());
      return {
        counts: ids.map(id => Array.from(document.getElementById(id).rows).map(r => r.cells.length)),
        colSpans: ids.map(id => document.querySelector('#' + id + ' col.day-col').span),
        // 左の列（製品在庫・生在庫など）と日付の列の幅（colgroup の指定）と、実際の位置
        colWidths: ids.map(id => Array.from(document.querySelectorAll('#' + id + ' colgroup col')).slice(1).map(c => c.style.width)),
        cellWidths: ids.map(id => { const r = document.querySelector('#' + id + ' tbody tr').cells; return [r[1].getBoundingClientRect().width, r[2].getBoundingClientRect().width, r[3].getBoundingClientRect().width].map(Math.round); }),
        dayLeft: ids.map(id => document.querySelector('#' + id + ' tbody tr').cells[3].offsetLeft),
        labels: cells('#table1 thead tr:first-child th'),
        t1dates: cells('#table1 thead tr.weekday th.dcol'),
        otherDates: ['table2', 'table2detail', 'table3', 'table3detail'].map(id => cells('#' + id + ' thead th.dcol')),
        note: document.getElementById('planRangeNote') ? document.getElementById('planRangeNote').textContent : null,
        noteText: /単位：kg|基準日〜18日後の出荷予定/.test(document.body.innerText),
        offsets: ['data-shipment-offset', 'data-harvest-offset', 'data-harvest-detail-offset', 'data-harvest-input-offset', 'data-stock-forecast-offset', 'data-stock-detail-offset', 'data-harvest-total-offset']
          .map(a => Array.from(document.querySelectorAll('[' + a + ']')).reduce((m, e) => Math.max(m, Number(e.getAttribute(a))), -1)),
        todayCols: document.querySelectorAll('#table1 tbody td.today-col').length,
        shipM: cells('[data-shipment="M"]'),
        total1: Array.from(document.querySelector('#table1 tbody tr:last-child').cells).map(c => c.textContent.trim()),
        rows1: ['M', 'L', '2L', '袋'].map(s => cells('[data-shipment="' + s + '"]')),
        harvestTotal: cells('[data-harvest-total-offset]'),
        harvestM: cells('[data-harvest="M"]'),
        stock: ['M', 'L', '2L', '袋'].map(s => cells('[data-stock-forecast="' + s + '"]')),
        total3: Array.from(document.querySelector('#table3 tbody tr:last-child').cells).map(c => c.textContent.trim()),
        detailM: cells('[data-stock-detail="M"]'),
        detailTotal: cells('[data-stock-detail="合計"]'),
        detailSizes: ['M', 'L', '2L', '袋'].map(s => cells('[data-stock-detail="' + s + '"]')),
      };
    });
    check('5つの表のすべての行が 22マス（サイズ・左の2列・19日）', info.counts.every(t => t.every(n => n === 22)), info.counts);
    check('5つの表の日付の列（colgroup）の span が 19', info.colSpans.every(n => n === 19), info.colSpans);
    // 生在庫（収穫比率・在庫比率）の列は日付の列と同じ 74px（以前は 64px）。製品在庫（収穫実績・在庫実績）は 78px のまま
    check('5つの表の列の幅（colgroup）：製品在庫など 78px・生在庫など 74px・日付 74px', info.colWidths.every(w => JSON.stringify(w) === JSON.stringify(['78px', '74px', '74px'])), info.colWidths);
    check('5つの表の実際のマスの幅も 78・74・74px', info.cellWidths.every(w => JSON.stringify(w) === JSON.stringify([78, 74, 74])), info.cellWidths);
    check('5つの表とも、基準日の列は左から同じ位置（左の3列＝74＋78＋74＝226px）', info.dayLeft.every(x => x === 226), info.dayLeft);
    const expLabels = ['サイズ', '製品在庫', '生在庫', '基準日', '翌日'].concat(Array.from({ length: 17 }, (_, i) => (i + 2) + '日後'));
    check('在庫・出荷予定の見出しは 基準日・翌日・2日後…18日後', JSON.stringify(info.labels) === JSON.stringify(expLabels), info.labels);
    const exp1 = [addDays(today, -1), addDays(today, -1)].concat(Array.from({ length: 19 }, (_, i) => addDays(today, i))).map(expectDateText);
    check('在庫・出荷予定の日付と曜日（11/13 金 ×2、11/14 土〜12/2 水。11月→12月をまたぐ）', JSON.stringify(info.t1dates) === JSON.stringify(exp1), info.t1dates);
    const exp2 = exp1.slice(2);
    check('収穫予測・在庫予測とその詳細の日付も同じ19日', info.otherDates.every(d => JSON.stringify(d) === JSON.stringify(exp2)), info.otherDates);
    // 画面の上の並びを変えたときに「単位：kg」「基準日〜18日後の出荷予定」の文は消した
    check('「単位：kg」「基準日〜18日後の出荷予定」の文は出さない', info.note === null && !info.noteText, info);
    check('各セルの番号（data-…-offset）は 0〜18 まで', info.offsets.every(n => n === 18), info.offsets);
    check('基準日の色は基準日の列だけ（行ごとに1マス）', info.todayCols === 9, info.todayCols);

    // 出荷予定：11月中（0〜16）は 20、12月（17・18）はシート判別に無いので「－」
    check('出荷予定 M：11月中（基準日〜16日後）は 20.0、12/1・12/2 はシートが無いので「－」',
      info.shipM.slice(0, 17).every(t => parseNum(t) === 20) && info.shipM.slice(17).every(t => t === '－'), info.shipM);
    const total1Days = info.total1.slice(3);
    const sum1 = i => info.rows1.reduce((s, r) => s + (parseNum(r[i]) || 0), 0);
    check('在庫・出荷予定の合計：10日後〜16日後も M・L・2L・袋 の和（80.0）',
      [10, 11, 12, 13, 14, 15, 16].every(i => parseNum(total1Days[i]) === 80 && sum1(i) === 80), total1Days);
    check('在庫・出荷予定の合計：12/1・12/2 は「－」', total1Days[17] === '－' && total1Days[18] === '－', total1Days);

    check('収穫予測の合計：11月中は 400、12月は「－」',
      info.harvestTotal.slice(0, 17).every(t => parseNum(t) === 400) && info.harvestTotal.slice(17).every(t => t === '－'), info.harvestTotal);
    check('収穫予測 M：11月中は 100.0（400×0.25）', info.harvestM.slice(0, 17).every(t => parseNum(t) === 100), info.harvestM);

    // 在庫予測：実績 M80・L160・2L30・袋20 から、毎日 M+80・L+160・2L+40・袋+40
    const actual = [80, 160, 30, 20], step = [80, 160, 40, 40];
    const expStock = actual.map((a, k) => Array.from({ length: 17 }, (_, i) => Math.round((a + step[k] * (i + 1)) * 10) / 10));
    check('在庫予測 M・L・2L・袋：基準日〜16日後（10日後より先も）の積み上げが正しい',
      expStock.every((row, k) => row.every((v, i) => parseNum(info.stock[k][i]) === v)), { stock: info.stock, exp: expStock });
    check('在庫予測 M：16日後（11/30）は 1440.0', parseNum(info.stock[0][16]) === 1440, info.stock[0][16]);
    // 12月（17・18）は収穫予測も出荷予定も「－」なので、収穫0・出荷0として計算を続け、前日（16日後）と同じ値になる
    check('在庫予測：12月（収穫予測が「－」）は収穫0として計算を続ける（出荷も「－」なので16日後と同じ値）',
      info.stock.every((r, k) => parseNum(r[17]) === expStock[k][16] && parseNum(r[18]) === expStock[k][16]), info.stock.map(r => r.slice(16)));
    const total3Days = info.total3.slice(3);
    check('在庫予測の合計：10日後〜16日後も M・L・2L・袋 の和',
      [10, 11, 12, 13, 14, 15, 16].every(i => parseNum(total3Days[i]) === expStock.reduce((s, r) => s + r[i], 0)), total3Days);
    check('在庫予測の詳細 M：10日後〜16日後も本体と同じ値（収穫見込の入力なし）',
      [10, 11, 12, 13, 14, 15, 16].every(i => parseNum(info.detailM[i]) === expStock[0][i]), info.detailM);
    check('在庫予測の詳細の合計：18日後まで M・L・2L・袋 の和',
      Array.from({ length: 19 }, (_, i) => i).every(i => {
        const vals = info.detailSizes.map(r => parseNum(r[i]));
        if (vals.some(v => v === null)) return info.detailTotal[i] === '－' || parseNum(info.detailTotal[i]) !== null;
        return Math.abs(parseNum(info.detailTotal[i]) - vals.reduce((s, v) => s + v, 0)) < 0.05;
      }), { total: info.detailTotal, sizes: info.detailSizes });
    check('ページのエラーなし', errors.length === 0, errors);
    await page.close();
  }

  // ===================== ① 年またぎ（今日＝2026/12/25） =====================
  console.log('=== ① 年またぎ（2026/12/25〜2027/1/12） ===');
  {
    const today = new Date(2026, 11, 25);
    const { page, errors } = await setupPage(browser, { today });
    const info = await page.evaluate(() => ({
      dates: Array.from(document.querySelectorAll('#table1 thead tr.weekday th.dcol')).map(c => c.textContent.trim()),
      shipM: Array.from(document.querySelectorAll('[data-shipment="M"]')).map(c => c.textContent.trim()),
      harvestTotal: Array.from(document.querySelectorAll('[data-harvest-total-offset]')).map(c => c.textContent.trim()),
    }));
    const exp = [addDays(today, -1), addDays(today, -1)].concat(Array.from({ length: 19 }, (_, i) => addDays(today, i))).map(expectDateText);
    check('日付と曜日：12/24 木 ×2、12/25 金〜1/12 火', JSON.stringify(info.dates) === JSON.stringify(exp), info.dates);
    check('出荷予定 M：12月（12/25〜12/31）は 20.0、1月（シートが無い）は「－」',
      info.shipM.slice(0, 7).every(t => parseNum(t) === 20) && info.shipM.slice(7).every(t => t === '－'), info.shipM);
    check('収穫予測の合計：12月は 400、1月は「－」',
      info.harvestTotal.slice(0, 7).every(t => parseNum(t) === 400) && info.harvestTotal.slice(7).every(t => t === '－'), info.harvestTotal);
    check('ページのエラーなし', errors.length === 0, errors);
    await page.close();
  }

  // ===================== ③④⑤ 横スクロール（パソコン 1280px） =====================
  console.log('=== ③④⑤ 横スクロール（1280px） ===');
  {
    const today = new Date(2026, 10, 14);
    const { page, errors } = await setupPage(browser, { today, width: 1280, height: 700 });
    // 詳細は閉じたまま始める（収穫予測の詳細だけ開いておき、在庫予測の詳細は後で開く）
    await page.evaluate(() => { document.getElementById('harvestDetailSection').open = true; });
    await settle(page);

    const layout = await page.evaluate(() => {
      const r = el => el.getBoundingClientRect();
      const scrollers = Array.from(document.querySelectorAll('.table-scroll:not(.actual-panel .table-scroll)'));
      const bar = document.getElementById('hscrollBar');
      return {
        scrollerCount: scrollers.length,
        hiddenBars: scrollers.map(e => getComputedStyle(e).scrollbarWidth === 'none' && e.offsetHeight === e.clientHeight),
        bars: document.querySelectorAll('.hscroll-bar').length,
        barTop: r(bar).top, barBottom: r(bar).bottom, barH: r(bar).height,
        headBottom: r(document.querySelector('header')).bottom,
        table1Top: r(document.getElementById('table1').closest('section.panel')).top,
        barVisible: getComputedStyle(document.getElementById('hscrollTrack')).visibility === 'visible',
        overflow: scrollers[0].scrollWidth > scrollers[0].clientWidth,
      };
    });
    check('表は5つとも横に収まらずスクロールできる（19列）', layout.overflow, layout);
    check('各表のスクロールバーは隠れている（5つとも）', layout.scrollerCount === 5 && layout.hiddenBars.every(Boolean), layout.hiddenBars);
    check('横スクロールのバーは1本だけで、表示されている', layout.bars === 1 && layout.barVisible && layout.barH > 8, layout);
    check('バーは画面の上の見出し（1行目・2行目）のすぐ下・在庫・出荷予定のパネルのすぐ上（8px あけて）にある',
      Math.abs(layout.barTop - layout.headBottom) <= 1.5 && Math.abs(layout.table1Top - layout.barBottom - 8) <= 1.5, layout);

    const s0 = await readScroll(page);
    check('開いたときは左端（5つとも 0）', s0.lefts.every(v => v === 0), s0);

    // トラックパッドの横移動（deltaX のホイール）を在庫予測の表の上で
    await showTable(page, 'table3');
    const box3 = await page.locator('#table3 tbody tr:nth-child(1) > :nth-child(8)').boundingBox();
    await page.mouse.move(box3.x + 10, box3.y + 5);
    await page.mouse.wheel(250, 0);
    await page.waitForTimeout(400);
    const s1 = await readScroll(page);
    check('トラックパッドの横移動：在庫予測の表で動かすと、表示中の4つの表が同じ位置', s1.lefts[0] > 0 && allSame(s1.lefts.filter((_, i) => i !== 4)), s1);
    check('つまみも動く', s1.thumbX > s0.thumbX, { before: s0.thumbX, after: s1.thumbX });
    check('左の3列（サイズ・在庫・比率）は動かない', JSON.stringify(s1.fixedX) === JSON.stringify(s0.fixedX), { before: s0.fixedX, after: s1.fixedX });
    check('基準日の列は左へ動く', s1.dayX < s0.dayX, { before: s0.dayX, after: s1.dayX });

    // 閉じていた在庫予測の詳細を開くと同じ位置
    await page.evaluate(() => { document.getElementById('stockDetailSection').open = true; });
    await page.waitForTimeout(300);
    const s2 = await readScroll(page);
    check('閉じていた在庫予測の詳細を開くと、同じ位置になる', allSame(s2.lefts) && s2.lefts[0] === s1.lefts[0], s2.lefts);

    // Shift＋ホイール（収穫予測の表の上で）
    const box2 = await page.locator('#table2 tbody tr:nth-child(1) > :nth-child(8)').boundingBox();
    await showTable(page, 'table2');
    const box2b = await page.locator('#table2 tbody tr:nth-child(1) > :nth-child(8)').boundingBox();
    await page.mouse.move(box2b.x + 10, box2b.y + 5);
    await page.keyboard.down('Shift');
    await page.mouse.wheel(0, 200);
    await page.keyboard.up('Shift');
    await page.waitForTimeout(400);
    const s3 = await readScroll(page);
    check('Shift＋ホイール：5つの表が同じ位置のまま右へ動く', allSame(s3.lefts) && s3.lefts[0] > s2.lefts[0], { before: s2.lefts, after: s3.lefts });

    // つまみのドラッグ
    const tb = await page.locator('#hscrollThumb').boundingBox();
    await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2);
    await page.mouse.down();
    await page.mouse.move(tb.x + tb.width / 2 + 2000, tb.y + tb.height / 2, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const s4 = await readScroll(page);
    const maxLeft = await page.evaluate(() => { const e = document.querySelector('.table-scroll'); return e.scrollWidth - e.clientWidth; });
    check('つまみを右端までドラッグ：5つの表が右端（18日後が見える）', allSame(s4.lefts) && Math.abs(s4.lefts[0] - maxLeft) <= 1, { lefts: s4.lefts, maxLeft });
    const lastVisible = await page.evaluate(() => {
      const sc = document.getElementById('table1').parentNode.getBoundingClientRect();
      const c = document.querySelector('#table1 tbody tr:first-child').lastElementChild.getBoundingClientRect();
      return c.right <= sc.right + 1;
    });
    check('右端では18日後の列が表の枠の中に見えている', lastVisible);
    check('右端でも左の3列は動かない', JSON.stringify(s4.fixedX) === JSON.stringify(s0.fixedX), s4.fixedX);
    // 基準日の列は左の3列の下に隠れる（左の3列が手前）
    await showTable(page, 'table1');
    const covered = await page.evaluate(() => {
      const row = document.querySelector('#table1 tbody tr');
      const c3 = row.cells[2].getBoundingClientRect();
      const x = c3.left + c3.width / 2, y = c3.top + c3.height / 2;
      return document.elementFromPoint(x, y) === row.cells[2];
    });
    check('スクロールしても左の3列目（生在庫）は手前に見えている', covered);

    // 下へスクロールしても、バーは見出しのすぐ下に見えている
    await page.evaluate(() => document.getElementById('table3detail').scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(300);
    const st = await page.evaluate(() => {
      const r = el => el.getBoundingClientRect();
      const hb = r(document.querySelector('header')).bottom;
      const bar = r(document.getElementById('hscrollBar'));
      const t3 = r(document.getElementById('table3'));
      const p1 = r(document.getElementById('table1'));
      return { headerBottom: hb, barTop: bar.top, barBottom: bar.bottom, table3Top: t3.top, table1Bottom: p1.bottom, scrollY: window.scrollY };
    });
    check('下（在庫予測の詳細）までスクロールしても、バーは画面上の見出しのすぐ下に見えている',
      st.scrollY > 0 && Math.abs(st.barTop - st.headerBottom) <= 1.5 && st.table1Bottom < st.barTop, st);
    check('バーは見出し（タイトル・拠点）と重ならない', st.barTop >= st.headerBottom - 0.5, st);
    const onTop = await page.evaluate(() => {
      const b = document.getElementById('hscrollThumb').getBoundingClientRect();
      const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return el && el.id;
    });
    check('貼り付いたバーのつまみは表より手前（押せる）', onTop === 'hscrollThumb', onTop);
    // 貼り付いた状態でバーの左端（空いているところ）を押すと左へ動く
    const tr = await page.locator('#hscrollTrack').boundingBox();
    await page.mouse.click(tr.x + 3, tr.y + tr.height / 2);
    await page.waitForTimeout(300);
    const s5 = await readScroll(page);
    check('バーの左端を押すと、5つの表が左端に戻る', s5.lefts.every(v => v === 0), s5.lefts);

    // ⑤ 基準日・実績日を変えると左端
    await page.evaluate(() => window.scrollTo(0, 0));
    const resetCases = [
      ['基準日の「‹」（前日）', async () => page.click('#prevDay')],
      ['基準日の入力欄で日付を変える', async () => page.fill('#refDateInput', '2026-11-10')],
      ['実績日の「‹」（前日）', async () => page.click('#harvestPrevDay')],
      ['実績日の入力欄で日付を変える', async () => page.fill('#harvestRefDateInput', '2026-11-08')],
      ['基準日の「今日」ボタン', async () => page.click('#todayBtn')],
    ];
    for (const [label, act] of resetCases) {
      await page.evaluate(() => window.__test.setSharedScrollLeft(400));
      await page.waitForTimeout(100);
      const before = await readScroll(page);
      await act();
      await page.waitForTimeout(400);
      const after = await readScroll(page);
      check(label + '：5つの表が左端に戻る', before.lefts[0] > 0 && after.lefts.every(v => v === 0), { before: before.lefts, after: after.lefts });
    }
    check('ページのエラーなし', errors.length === 0, errors);
    await page.close();
  }

  // ===================== ④ スマートフォン（375px・指でなぞる） =====================
  console.log('=== ④ スマートフォン（375px） ===');
  {
    const today = new Date(2026, 10, 14);
    const { page, errors } = await setupPage(browser, { today, mobile: true });
    await page.evaluate(() => { document.getElementById('harvestDetailSection').open = true; document.getElementById('stockDetailSection').open = true; });
    await settle(page);
    const vis = await page.evaluate(() => {
      const b = document.getElementById('hscrollBar').getBoundingClientRect();
      const t = document.getElementById('hscrollThumb').getBoundingClientRect();
      return { barH: b.height, thumbW: t.width, visible: getComputedStyle(document.getElementById('hscrollTrack')).visibility };
    });
    check('スマートフォンでも上のバーとつまみが出ている', vis.barH > 8 && vis.thumbW > 0 && vis.visible === 'visible', vis);
    // 在庫・出荷予定の表を指で左へなぞる。まず Chromium の指でのスクロール操作（CDP）を試し、
    // ヘッドレスの Chromium で指の操作がスクロールにならない環境では、指でなぞったときにブラウザが
    // 行うのと同じ「表そのものの横の位置（scrollLeft）が変わる」操作で代わりに確かめる
    await showTable(page, 'table1');
    const sBefore = await readScroll(page);
    const box = await page.locator('#table1 tbody tr:nth-child(2) > :nth-child(5)').boundingBox();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.synthesizeScrollGesture', {
      x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2),
      xDistance: -120, yDistance: 0, gestureSourceType: 'touch', speed: 600, preventFling: true,
    }).catch(() => {});
    await page.waitForTimeout(500);
    const touched = await page.evaluate(() => document.getElementById('table1').parentNode.scrollLeft);
    if (touched === 0) {
      console.log('  （この環境では指の操作がスクロールにならないため、表の横の位置を直接動かして確かめる）');
      await page.evaluate(() => { document.getElementById('table1').parentNode.scrollLeft = 120; });
    }
    await page.waitForTimeout(500);
    const s = await readScroll(page);
    check('指でなぞると、5つの表が同じ位置で右へ動く', s.lefts[0] > 0 && allSame(s.lefts), s.lefts);
    check('指でなぞっても左の3列は動かず、基準日の列は左へ動く', JSON.stringify(s.fixedX) === JSON.stringify(sBefore.fixedX) && s.dayX < sBefore.dayX, { before: sBefore, after: s });
    const sel = await page.evaluate(() => window.__test.getCellSelection().length);
    check('なぞる操作ではセルが選択されない', sel === 0, sel);
    check('ページのエラーなし', errors.length === 0, errors);
    await page.close();
  }

  await browser.close();
  console.log(`\n${ngCount === 0 ? 'すべてOK' : 'NGあり'} (OK ${okCount} / NG ${ngCount})`);
  console.log('DONE');
  process.exit(ngCount === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
