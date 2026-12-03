// 椎茸 日々の過不足確認シート（shiitake-shipment-plan.html）：南丹の収穫予測（月ごとのタブ「南丹◯月売上高 ＆ 収穫量」
// の収穫見込）の場所を、DB共有「ファーム売上高・収穫量」タブ（gid 1551878149）の「南丹」列から読むことの検証。
// 実際のスプレッドシートには触れず、page.route() で CSV（/export?format=csv）を実際のシートの形でモックする：
//   ・DB共有「ファーム売上高・収穫量」：2026-12-03 に読み取った形（A1「ファーム売上高」、見出し「対見込・いなべ・群馬・南丹」、
//     A列は「2026/6」〜「2027/1」、セルはタブの URL。2027/1 は空欄）
//   ・「南丹11月売上高 ＆ 収穫量」：4行目が見出し（日付＝AE列・収穫見込＝AP列）
//   ・「南丹12月売上高 ＆ 収穫量」：4行目が見出し（月初計画に3Lの列が増えたため、収穫見込＝AQ列）。
//     収穫見込は 12/01 750、12/02〜12/03 1,000、12/04〜12/05 920、12/06 750、12/07〜 空欄（2026-12-03 の実データ）
//   ・南丹収穫管理表の「収獲目標値(合計)」：11/29 の収穫実績（収穫予測の比率に使う）
// 確かめること（今日＝基準日＝2026/11/30。収穫予測は 11/30〜12/08）：
//  ① 純粋関数 parseFarmSalesSources：年月→{id, gid}、URL の無い月は登録なし、列の位置が違っても見出しで探す、
//     拠点の列が無い・URL のある月が無いときはエラー
//  ② DB共有から読めたとき：12月の実際の gid（1275227854）のタブを読み、12/01〜12/06 の収穫合計＝収穫見込、
//     12/01 の M＝750×Mの比率、12/07・12/08（収穫見込が空欄）は「－」
//  ③ 12月だけ別のファイル ID（2027年の別ファイルを想定）でも、DB共有に書いてあるファイルを読む（予備の一覧の gid は読まない）
//  ④ DB共有が読めないとき（エラーの応答・見出しに南丹の列が無い）：予備の一覧（2026.12＝1275227854）で 12月が出る
//  ⑤ DB共有は読めるが 12月の南丹の URL が空欄：12月は「－」（予備の一覧には切り替えない）、11/30 は出る
// 実行：dashboard フォルダを 8812 番で配信してから
//       node tests/shipment-plan/verify_shipment_plan_nantan_sources_db.js
const { chromium } = require('playwright');

function csvCell(v) { if (v === null || v === undefined) return ''; const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function toCsvText(rows) { return '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'; }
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
let allOk = true;
function check(name, cond, extra) {
  const ok = !!cond;
  if (!ok) allOk = false;
  console.log((ok ? 'OK   ' : 'NG   ') + name + (ok ? '' : '  → ' + (extra === undefined ? '' : JSON.stringify(extra))));
}

const PAGE_URL = 'http://localhost:8812/shiitake-shipment-plan.html?site=' + encodeURIComponent('南丹') + '&base=2026-11-30';
const DB_SHARE_SHEET_ID = '1Hy74BTGp25GwOiomNeYCFQWD3jkdFKDa5aJ6FETP9Tg';
const FARM_SALES_URL_GID = '1551878149';
const HARVEST_URL_SHEET_GID = '1996914203';
const SALES_FILE_ID = '1VtDcGx7MLKJM4gkbgP0VAdkn6EpoIfOXhZVa3u80m2c'; // 2026年ファーム売上高・収穫量
const NOV_GID = '1898984985';
const DEC_GID = '1275227854';
const OTHER_FILE_ID = '1ZZZtest2027FarmSalesFileXXXXXXXXXXXXXXXXXX'; // ③ 2027年の別ファイルを想定
const OTHER_DEC_GID = '555000111';
const NANTAN_HARVEST_SHEET_ID = '1tgwohUlhAtUdZbenHmMZk9WM7YyDgWyNqB5eX-If7m4';
const HARVEST_TARGET_GID = '676064999';

const sheetUrl = (file, gid) => 'https://docs.google.com/spreadsheets/d/' + file + '/edit?gid=' + gid + '#gid=' + gid;
// DB共有「ファーム売上高・収穫量」の実際の gid（2026-12-03 に読み取り）
const DB_ROWS_REAL = {
  '2026/6':  ['658403180', '790288201', '1365732734', '1827976353'],
  '2026/7':  ['2010023692', '893422909', '449316865', '2085953171'],
  '2026/8':  ['1072966250', '1717849701', '1821704623', '1035249366'],
  '2026/9':  ['1257806650', '889530489', '1980683578', '859682596'],
  '2026/10': ['156359832', '131485865', '1913253722', '1061657376'],
  '2026/11': ['760891261', '140203273', '60188881', '1898984985'],
  '2026/12': ['2142588144', '422395622', '961170751', '1275227854'],
};
// opts.header：見出し（列の位置を変えるとき）、opts.decNantan：12月の南丹のセル（'' で空欄、{file, gid} で別ファイル）
function buildFarmSalesRows(opts) {
  opts = opts || {};
  const header = opts.header || ['ファーム売上高', '対見込', 'いなべ', '群馬', '南丹'];
  const std = ['対見込', 'いなべ', '群馬', '南丹'];
  const rows = [header.slice()];
  Object.keys(DB_ROWS_REAL).concat(['2027/1']).forEach(ym => {
    const gids = DB_ROWS_REAL[ym];
    rows.push(header.map((h, i) => {
      if (i === 0) return ym;
      if (!gids) return '';
      const k = std.indexOf(h);
      if (k < 0) return '';
      if (ym === '2026/12' && h === '南丹' && opts.decNantan !== undefined) {
        return opts.decNantan === '' ? '' : sheetUrl(opts.decNantan.file, opts.decNantan.gid);
      }
      return sheetUrl(SALES_FILE_ID, gids[k]);
    }));
  });
  return rows;
}
// 月ごとのタブ（4行目が見出し）。dateCol＝日付の列（AE＝30）、kgCol＝収穫見込の列
function buildMonthlyCsv(month, days, kgCol, kgByDay) {
  const width = kgCol + 6;
  const blank = () => new Array(width).fill('');
  const rows = [blank(), blank(), blank()];
  rows[0][0] = 'i'; rows[0][10] = 'M'; rows[0][11] = 'L'; rows[0][12] = '2L'; rows[0][13] = '袋';
  const header = blank(); header[30] = '日付'; header[31] = '出荷目標'; header[kgCol] = '収穫見込'; header[kgCol + 1] = '収穫見込累計';
  rows.push(header);
  for (let d = 1; d <= days; d++) {
    const r = blank();
    const dow = '日月火水木金土'[new Date(2026, month - 1, d).getDay()];
    r[30] = String(month).padStart(2, '0') + '/' + String(d).padStart(2, '0') + '(' + dow + ')';
    const kg = kgByDay[d];
    r[kgCol] = kg === undefined ? '' : kg;
    rows.push(r);
  }
  return toCsvText(rows);
}
const NOV_KG = { 29: '880', 30: '620' };
const DEC_KG = { 1: '750', 2: '1,000', 3: '1,000', 4: '920', 5: '920', 6: '750' }; // 12/07〜 空欄
const DEC_EXPECT_TOTAL = ['750.0', '1000.0', '1000.0', '920.0', '920.0', '750.0'];
function buildNovCsv() { return buildMonthlyCsv(11, 30, 41, NOV_KG); }
function buildDecCsv() { return buildMonthlyCsv(12, 31, 42, DEC_KG); } // 12月は3Lの列が増えて収穫見込が1列右（AQ）
function buildHarvestUrlCsv() {
  return toCsvText([
    ['収穫管理表', 'いなべ', '群馬', '南丹'],
    ['2026/11', '', '', sheetUrl(NANTAN_HARVEST_SHEET_ID, HARVEST_TARGET_GID)],
  ]);
}
// 南丹収穫管理表の「収獲目標値(合計)」：11/29 の実績（M＝秀M＋優M＝100、L＝300、2L＝400、袋＝200、合計 1,000）
const ACT = { M: 100, L: 300, '2L': 400, '袋': 200 }, ACT_TOTAL = 1000;
function buildHarvestTargetCsv() {
  return toCsvText([
    ['26/11/1/日', '←ここから入力年月を選択'],
    [],
    ['日付', '目標値', '収穫実績値', '1回目収穫', '2回目収穫', '3回目収穫', '日別総収量', '累計値', '出荷場廃棄', '秀M', '優M', '秀L', '優L', '秀2L', '優2L', '袋1', '袋2', '累積目標値'],
    ['26/11/29/日', '800', '1,000.00kg', '1000', '0', '0', '200.00kg', '1,000.00kg', '0', '60.00kg', '40.00kg', '200.00kg', '100.00kg', '250.00kg', '150.00kg', '150.00kg', '50.00kg', '800'],
    ['26/11/30/月', '800', '0.00kg', '0', '0', '0', '-800.00kg', '', '0', '0.00kg', '0.00kg', '0.00kg', '0.00kg', '0.00kg', '0.00kg', '0.00kg', '0.00kg', '1600'],
  ]);
}

// opts.db：'real'（既定）| 'error'（HTTP 500）| 'noSiteColumn' | 'decBlank' | 'otherFile'
async function setupPage(browser, opts) {
  opts = opts || {};
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await fixTodayTo(page, 2026, 10, 30);
  const errors = [];
  const requested = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/script\.google\.com/, async route => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', values: {} }) });
  });
  await page.route('**/export**', async route => {
    const url = decodeURIComponent(route.request().url());
    const id = (/\/d\/([^/]+)\//.exec(url) || [])[1], gid = (/gid=(\d+)/.exec(url) || [])[1];
    requested.push(id + ':' + gid);
    let body = '﻿\r\n', status = 200;
    if (id === DB_SHARE_SHEET_ID && gid === FARM_SALES_URL_GID) {
      if (opts.db === 'error') { status = 500; body = 'Internal Server Error'; }
      else if (opts.db === 'noSiteColumn') body = toCsvText(buildFarmSalesRows({ header: ['ファーム売上高', '対見込', 'いなべ', '群馬'] }));
      else if (opts.db === 'decBlank') body = toCsvText(buildFarmSalesRows({ decNantan: '' }));
      else if (opts.db === 'otherFile') body = toCsvText(buildFarmSalesRows({ decNantan: { file: OTHER_FILE_ID, gid: OTHER_DEC_GID } }));
      else body = toCsvText(buildFarmSalesRows());
    }
    else if (id === DB_SHARE_SHEET_ID && gid === HARVEST_URL_SHEET_GID) body = buildHarvestUrlCsv();
    else if (id === NANTAN_HARVEST_SHEET_ID && gid === HARVEST_TARGET_GID) body = buildHarvestTargetCsv();
    else if (id === SALES_FILE_ID && gid === NOV_GID) body = buildNovCsv();
    else if (id === SALES_FILE_ID && gid === DEC_GID) body = buildDecCsv();
    else if (id === OTHER_FILE_ID && gid === OTHER_DEC_GID) body = buildDecCsv();
    await route.fulfill({ status, contentType: 'text/csv; charset=utf-8', body });
  });
  await page.goto(PAGE_URL);
  await page.waitForSelector('#table2');
  return { page, errors, requested };
}
function text(page, sel) { return page.evaluate(s => { const el = document.querySelector(s); return el ? el.textContent.trim() : null; }, sel); }
const totalSel = o => '[data-harvest-total-offset="' + o + '"]';
const harv = (s, o) => '[data-harvest="' + s + '"][data-harvest-offset="' + o + '"]';
// 収穫予測の 11/30（offset 0）〜12/06（offset 6）の合計が出るまで待つ（出ないときは時間切れで今の値を返す）
async function readTotals(page, wantFilled) {
  for (let i = 0; i < 60; i++) {
    const t = await page.evaluate(() => Array.from({ length: 9 }, (_, o) => {
      const el = document.querySelector('[data-harvest-total-offset="' + o + '"]');
      return el ? el.textContent.trim() : null;
    }));
    if (t[0] === '620.0' && (!wantFilled || t[1] !== '－')) { await page.waitForTimeout(300); return page.evaluate(() => Array.from({ length: 9 }, (_, o) => document.querySelector('[data-harvest-total-offset="' + o + '"]').textContent.trim())); }
    await page.waitForTimeout(200);
  }
  return page.evaluate(() => Array.from({ length: 9 }, (_, o) => { const el = document.querySelector('[data-harvest-total-offset="' + o + '"]'); return el ? el.textContent.trim() : null; }));
}
const f1 = v => (Math.round(v * 10) / 10).toFixed(1);
// CSV行 → gviz形式
function toJson(rows) { return { table: { rows: rows.map(cells => ({ c: cells.map(v => ({ v })) })) } }; }

(async () => {
  const browser = await chromium.launch();

  console.log('=== ① 純粋関数 parseFarmSalesSources ===');
  {
    const { page } = await setupPage(browser, {});
    const r = await page.evaluate(([real, moved, noSite, empty]) => {
      const p = window.__test.parseFarmSalesSources;
      const err = (j) => { try { p(j, '南丹'); return null; } catch (e) { return e.message; } };
      return { real: p(real, '南丹'), moved: p(moved, '南丹'), inabe: p(real, 'いなべ'), noSite: err(noSite), empty: err(empty) };
    }, [
      toJson(buildFarmSalesRows()),
      toJson(buildFarmSalesRows({ header: ['ファーム売上高', '南丹', '群馬', 'いなべ', '対見込'] })),
      toJson(buildFarmSalesRows({ header: ['ファーム売上高', '対見込', 'いなべ', '群馬'] })),
      toJson([['ファーム売上高', '対見込', 'いなべ', '群馬', '南丹'], ['2026/12', '', '', '', ''], ['2027/1']]),
    ]);
    check('①-1 年月「2026/12」→"2026.12"、URL からファイル ID と gid を取り出す（12月＝1275227854）',
      r.real['2026.12'] && r.real['2026.12'].id === SALES_FILE_ID && r.real['2026.12'].gid === DEC_GID, r.real['2026.12']);
    check('①-2 6〜12月の7か月が登録・URL の無い 2027/1 は登録なし',
      JSON.stringify(Object.keys(r.real)) === JSON.stringify(['2026.6', '2026.7', '2026.8', '2026.9', '2026.10', '2026.11', '2026.12']), Object.keys(r.real));
    check('①-3 列の位置が違っても見出し「南丹」で探す（同じ結果）', JSON.stringify(r.moved) === JSON.stringify(r.real));
    check('①-4 拠点の列ごとに読める（いなべの12月＝422395622）', r.inabe['2026.12'] && r.inabe['2026.12'].gid === '422395622', r.inabe['2026.12']);
    check('①-5 見出しに南丹の列が無いときはエラー', r.noSite && r.noSite.indexOf('南丹') >= 0, r.noSite);
    check('①-6 URL のある月が1つも無いときはエラー', !!r.empty, r.empty);
    await page.close();
  }

  console.log('=== ② DB共有から読めたとき：12月の実際の gid のタブを読む ===');
  {
    const { page, errors, requested } = await setupPage(browser, {});
    const t = await readTotals(page, true);
    check('②-1 DB共有「ファーム売上高・収穫量」（gid 1551878149）を読む', requested.indexOf(DB_SHARE_SHEET_ID + ':' + FARM_SALES_URL_GID) >= 0, requested);
    check('②-2 12月のタブ（1275227854）を読む', requested.indexOf(SALES_FILE_ID + ':' + DEC_GID) >= 0, requested);
    check('②-3 11/30 の収穫合計＝11月のタブの収穫見込 620.0', t[0] === '620.0', t);
    check('②-4 12/01〜12/06 の収穫合計＝12月のタブの収穫見込（750・1,000・1,000・920・920・750）',
      JSON.stringify(t.slice(1, 7)) === JSON.stringify(DEC_EXPECT_TOTAL), t);
    check('②-5 12/07・12/08（収穫見込が空欄）は「－」', t[7] === '－' && t[8] === '－', t);
    const m1 = await text(page, harv('M', 1)), l2 = await text(page, harv('L', 2));
    check('②-6 12/01 の M＝750×Mの比率（100÷1,000）＝75.0、12/02 の L＝1,000×（300÷1,000）＝300.0',
      m1 === f1(750 * ACT.M / ACT_TOTAL) && l2 === f1(1000 * ACT.L / ACT_TOTAL), [m1, l2]);
    check('②-7 ページでエラーが出ない', errors.length === 0, errors);
    await page.close();
  }

  console.log('=== ③ 12月だけ別のファイル ID でも、DB共有に書いてあるファイルを読む ===');
  {
    const { page, errors, requested } = await setupPage(browser, { db: 'otherFile' });
    const t = await readTotals(page, true);
    check('③-1 DB共有に書いてある別ファイルの 12月のタブを読む', requested.indexOf(OTHER_FILE_ID + ':' + OTHER_DEC_GID) >= 0, requested);
    check('③-2 予備の一覧の 12月（1275227854）は読まない', requested.indexOf(SALES_FILE_ID + ':' + DEC_GID) < 0, requested);
    check('③-3 12/01〜12/06 の収穫合計が出る', JSON.stringify(t.slice(1, 7)) === JSON.stringify(DEC_EXPECT_TOTAL), t);
    check('③-4 ページでエラーが出ない', errors.length === 0, errors);
    await page.close();
  }

  for (const [label, db] of [['エラーの応答（HTTP 500）', 'error'], ['見出しに南丹の列が無い', 'noSiteColumn']]) {
    console.log('=== ④ DB共有が読めないとき（' + label + '）：予備の一覧で 12月が出る ===');
    const { page, errors, requested } = await setupPage(browser, { db });
    const t = await readTotals(page, true);
    check('④-1 予備の一覧の 12月（1275227854）を読む（' + label + '）', requested.indexOf(SALES_FILE_ID + ':' + DEC_GID) >= 0, requested);
    check('④-2 11/30＝620.0、12/01〜12/06 の収穫合計が出る（' + label + '）',
      t[0] === '620.0' && JSON.stringify(t.slice(1, 7)) === JSON.stringify(DEC_EXPECT_TOTAL), t);
    check('④-3 ページでエラーが出ない（' + label + '）', errors.length === 0, errors);
    await page.close();
  }

  console.log('=== ⑤ DB共有は読めるが 12月の南丹の URL が空欄 ===');
  {
    const { page, errors, requested } = await setupPage(browser, { db: 'decBlank' });
    const t = await readTotals(page, false);
    check('⑤-1 11/30 は 620.0（11月は登録あり）', t[0] === '620.0', t);
    check('⑤-2 12/01〜12/08 は「－」（予備の一覧には切り替えない）', t.slice(1).every(v => v === '－'), t);
    check('⑤-3 12月のタブ（1275227854）は読まない', requested.indexOf(SALES_FILE_ID + ':' + DEC_GID) < 0, requested);
    check('⑤-4 ページでエラーが出ない', errors.length === 0, errors);
    await page.close();
  }

  await browser.close();
  console.log(allOk ? '\nすべてOK' : '\nNGあり');
  process.exit(allOk ? 0 : 1);
})();
