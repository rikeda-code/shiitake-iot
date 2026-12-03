// 直近工数計画（work-hours-forecast.html）：南丹の収穫計画kg（月ごとのタブ「南丹◯月売上高 ＆ 収穫量」の収穫見込）の
// 場所を、DB共有「ファーム売上高・収穫量」タブ（gid 1551878149）の「南丹」列から読むことの検証。
// 実際のスプレッドシート・GAS には触れず、page.route() で CSV を実際のシートの形でモックする：
//   ・DB共有「ファーム売上高・収穫量」：2026-12-03 に読み取った形（A1「ファーム売上高」、見出し「対見込・いなべ・群馬・南丹」、
//     A列は「2026/6」〜「2027/1」、セルはタブの URL。2027/1 は空欄）
//   ・「南丹11月売上高 ＆ 収穫量」：4行目が見出し（日付＝AE列・収穫見込＝AP列）
//   ・「南丹12月売上高 ＆ 収穫量」：4行目が見出し（3Lの列が増えたため収穫見込＝AQ列）。12/01 750、12/02〜12/03 1,000、
//     12/04〜12/05 920、12/06 750（2026-12-03 の実データ）
// 確かめること（今日＝基準日＝2026/11/30、栽培×南丹。収穫計画の行は 11/30〜12/06 の7日）：
//  ① DB共有から読めたとき：12月の実際の gid（1275227854）を読み、収穫計画 11/30＝620.0、12/01〜12/06＝収穫見込。注意は出ない
//  ② 12月だけ別のファイル ID（2027年の別ファイルを想定）でも、DB共有に書いてあるファイルを読む
//  ③ DB共有が読めないとき（エラーの応答）：予備の一覧（2026.12＝1275227854）で 12月が出る
//  ④ DB共有は読めるが 12月の南丹の URL が空欄：12月は「－」（予備の一覧には切り替えない）
//  ⑤ 純粋関数 parseFarmSalesSources（過不足確認シートと同じ読み方）
// 実行：dashboard フォルダを 8811 番で配信してから
//       node tests/forecast/verify_forecast_nantan_harvest_sources_db.js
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

const PAGE_URL = 'http://localhost:8811/work-hours-forecast.html?div=' + encodeURIComponent('栽培') + '&site=' + encodeURIComponent('南丹');
const DB_SHARE_SHEET_ID = '1Hy74BTGp25GwOiomNeYCFQWD3jkdFKDa5aJ6FETP9Tg';
const STD_WORK_HOURS_GID = '264266810';
const FARM_SALES_URL_GID = '1551878149';
const SALES_FILE_ID = '1VtDcGx7MLKJM4gkbgP0VAdkn6EpoIfOXhZVa3u80m2c';
const NOV_GID = '1898984985';
const DEC_GID = '1275227854';
const OTHER_FILE_ID = '1ZZZtest2027FarmSalesFileXXXXXXXXXXXXXXXXXX';
const OTHER_DEC_GID = '555000111';

const sheetUrl = (file, gid) => 'https://docs.google.com/spreadsheets/d/' + file + '/edit?gid=' + gid + '#gid=' + gid;
const DB_ROWS_REAL = {
  '2026/6':  ['658403180', '790288201', '1365732734', '1827976353'],
  '2026/7':  ['2010023692', '893422909', '449316865', '2085953171'],
  '2026/8':  ['1072966250', '1717849701', '1821704623', '1035249366'],
  '2026/9':  ['1257806650', '889530489', '1980683578', '859682596'],
  '2026/10': ['156359832', '131485865', '1913253722', '1061657376'],
  '2026/11': ['760891261', '140203273', '60188881', '1898984985'],
  '2026/12': ['2142588144', '422395622', '961170751', '1275227854'],
};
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
const DEC_KG = { 1: '750', 2: '1,000', 3: '1,000', 4: '920', 5: '920', 6: '750' };
const EXPECT_PLAN = ['620.0', '750.0', '1000.0', '1000.0', '920.0', '920.0', '750.0'];
// 収穫：50kg/h
function buildStdWorkHoursCsv() {
  const rows = [['', '', '', '', '', '', '', ''], ['', '', '', '', '', '', '', ''], ['', '', '', '', '', '', '', ''], ['', '', '', '', '', '', '', '']];
  rows.push(['栽培', '収穫', 50, '', '', '', '', 'kg/h']);
  return toCsvText(rows);
}

async function setupPage(browser, opts) {
  opts = opts || {};
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  await fixTodayTo(page, 2026, 10, 30);
  const errors = [], requested = [];
  page.on('pageerror', e => errors.push(e.message));
  // 本番のGAS（収穫見込の保存先）に触れないよう、HARVEST_FORECAST_GAS_URL は空にする
  await page.route('**/work-hours-forecast.html*', async route => {
    const res = await route.fetch();
    const html = await res.text();
    const re = /var HARVEST_FORECAST_GAS_URL = '[^']*';/;
    if (!re.test(html)) throw new Error('HARVEST_FORECAST_GAS_URLの定義が見つからない');
    await route.fulfill({ response: res, body: html.replace(re, "var HARVEST_FORECAST_GAS_URL = '';") });
  });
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
      else if (opts.db === 'decBlank') body = toCsvText(buildFarmSalesRows({ decNantan: '' }));
      else if (opts.db === 'otherFile') body = toCsvText(buildFarmSalesRows({ decNantan: { file: OTHER_FILE_ID, gid: OTHER_DEC_GID } }));
      else body = toCsvText(buildFarmSalesRows());
    }
    else if (id === DB_SHARE_SHEET_ID && gid === STD_WORK_HOURS_GID) body = buildStdWorkHoursCsv();
    else if (id === SALES_FILE_ID && gid === NOV_GID) body = buildMonthlyCsv(11, 30, 41, NOV_KG);
    else if ((id === SALES_FILE_ID && gid === DEC_GID) || (id === OTHER_FILE_ID && gid === OTHER_DEC_GID)) body = buildMonthlyCsv(12, 31, 42, DEC_KG);
    await route.fulfill({ status, contentType: 'text/csv; charset=utf-8', body });
  });
  await page.goto(PAGE_URL);
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-harvest="収穫計画"][data-harvest-offset="0"]');
    return el && el.textContent.trim() === '620.0';
  }, null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(300);
  return { page, errors, requested };
}
function planRow(page) {
  return page.evaluate(() => Array.from({ length: 7 }, (_, o) => {
    const el = document.querySelector('[data-harvest="収穫計画"][data-harvest-offset="' + o + '"]');
    return el ? el.textContent.trim() : null;
  }));
}
function warningsText(page) {
  return page.evaluate(() => { const b = document.getElementById('workHarvestWarnings'); return b && b.style.display !== 'none' ? b.textContent.trim() : ''; });
}
function toJson(rows) { return { table: { rows: rows.map(cells => ({ c: cells.map(v => ({ v })) })) } }; }

(async () => {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium' });
  let allOk = true;
  function check(label, ok, extra) { console.log('  ' + label + ': ' + (ok ? 'OK' : 'NG') + (ok || extra === undefined ? '' : '  → ' + JSON.stringify(extra))); if (!ok) allOk = false; }

  console.log('=== ① DB共有から読めたとき：12月の実際の gid のタブを読む ===');
  {
    const { page, errors, requested } = await setupPage(browser, {});
    const plan = await planRow(page);
    check('①-1 DB共有「ファーム売上高・収穫量」（gid 1551878149）を読む', requested.indexOf(DB_SHARE_SHEET_ID + ':' + FARM_SALES_URL_GID) >= 0, requested);
    check('①-2 12月のタブ（1275227854）を読む', requested.indexOf(SALES_FILE_ID + ':' + DEC_GID) >= 0, requested);
    check('①-3 収穫計画 11/30＝620.0、12/01〜12/06＝750・1,000・1,000・920・920・750', JSON.stringify(plan) === JSON.stringify(EXPECT_PLAN), plan);
    check('①-4 収穫見込を取得できなかった注意は出ない', (await warningsText(page)) === '', await warningsText(page));
    check('①-5 ページでエラーが出ない', errors.length === 0, errors);
    await page.close();
  }

  console.log('=== ② 12月だけ別のファイル ID でも、DB共有に書いてあるファイルを読む ===');
  {
    const { page, errors, requested } = await setupPage(browser, { db: 'otherFile' });
    const plan = await planRow(page);
    check('②-1 別ファイルの 12月のタブを読み、予備の一覧の 12月は読まない',
      requested.indexOf(OTHER_FILE_ID + ':' + OTHER_DEC_GID) >= 0 && requested.indexOf(SALES_FILE_ID + ':' + DEC_GID) < 0, requested);
    check('②-2 収穫計画 12/01〜12/06 が出る', JSON.stringify(plan) === JSON.stringify(EXPECT_PLAN), plan);
    check('②-3 ページでエラーが出ない', errors.length === 0, errors);
    await page.close();
  }

  console.log('=== ③ DB共有が読めないとき（エラーの応答）：予備の一覧で 12月が出る ===');
  {
    const { page, errors, requested } = await setupPage(browser, { db: 'error' });
    const plan = await planRow(page);
    check('③-1 予備の一覧の 12月（1275227854）を読む', requested.indexOf(SALES_FILE_ID + ':' + DEC_GID) >= 0, requested);
    check('③-2 収穫計画 11/30〜12/06 が出る', JSON.stringify(plan) === JSON.stringify(EXPECT_PLAN), plan);
    check('③-3 ページでエラーが出ない', errors.length === 0, errors);
    await page.close();
  }

  console.log('=== ④ DB共有は読めるが 12月の南丹の URL が空欄 ===');
  {
    const { page, errors, requested } = await setupPage(browser, { db: 'decBlank' });
    const plan = await planRow(page);
    check('④-1 収穫計画 11/30＝620.0、12/01〜12/06 は「－」（予備の一覧には切り替えない）',
      plan[0] === '620.0' && plan.slice(1).every(v => v === '－'), plan);
    check('④-2 12月のタブ（1275227854）は読まない', requested.indexOf(SALES_FILE_ID + ':' + DEC_GID) < 0, requested);
    check('④-3 ページでエラーが出ない', errors.length === 0, errors);
    await page.close();
  }

  console.log('=== ⑤ 純粋関数 parseFarmSalesSources ===');
  {
    const { page } = await setupPage(browser, {});
    const r = await page.evaluate(([real, moved, noSite]) => {
      const p = window.__test.parseFarmSalesSources;
      let err = null; try { p(noSite, '南丹'); } catch (e) { err = e.message; }
      return { real: p(real, '南丹'), moved: p(moved, '南丹'), err, src: window.__test.FORECAST_HARVEST_SOURCES['南丹'] };
    }, [
      toJson(buildFarmSalesRows()),
      toJson(buildFarmSalesRows({ header: ['ファーム売上高', '南丹', '群馬', 'いなべ', '対見込'] })),
      toJson(buildFarmSalesRows({ header: ['ファーム売上高', '対見込', 'いなべ', '群馬'] })),
    ]);
    check('⑤-1 6〜12月が登録・12月＝1275227854・URL の無い 2027/1 は登録なし',
      JSON.stringify(Object.keys(r.real)) === JSON.stringify(['2026.6', '2026.7', '2026.8', '2026.9', '2026.10', '2026.11', '2026.12']) &&
      r.real['2026.12'].id === SALES_FILE_ID && r.real['2026.12'].gid === DEC_GID, r.real);
    check('⑤-2 列の位置が違っても見出し「南丹」で探す', JSON.stringify(r.moved) === JSON.stringify(r.real));
    check('⑤-3 見出しに南丹の列が無いときはエラー', !!r.err && r.err.indexOf('南丹') >= 0, r.err);
    check('⑤-4 予備の一覧に 2026.12＝1275227854 がある', r.src.gids['2026.12'] === DEC_GID && r.src.sourceColumn === '南丹', r.src);
    await page.close();
  }

  await browser.close();
  console.log(allOk ? '\nすべてOK' : '\nNGあり');
  process.exit(allOk ? 0 : 1);
})();
