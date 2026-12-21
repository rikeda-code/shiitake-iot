// 直近工数計画ダッシュボードの「予定｜実績」の「実績」（栽培）の確認。出荷の実績は verify_forecast_shipping_actual.js。
//   ・切り替えボタン（最初は予定・URL の mode=actual・リロードで保つ・配送では押せない。出荷は押せる）
//   ・実績の日付（基準日の7日前〜前日）と見出し（7日前〜前日）、基準日の操作
//   ・パネル1を出さない、パネル2は4行（収穫計画・標準工数計・収穫実績・標準工数計（実績））、
//     パネル3は6行（予定3行＋労働時間（実績）・出勤人数（実績）・過不足（実績））、人別内訳は出さない
//   ・収穫実績＝_正規化_収穫明細の拠点タブのその日の「合計」の和、労働時間・出勤人数＝DB共有_勤怠実績_集計
//     「日別集計」の実働h合計・人数（部門は SHIFT_DATA_DIV_DEPTS と同じ。栽培は「栽培」だけ）
//   ・まだ無い日は「－」（0 にしない）、予定に戻すと今の画面に戻る
// シートの形は 2026-12-14 に読んだ実際の形に合わせている：
//   日別集計：見出し「日付・拠点・部門・実働h合計・人数・更新日時」、日付は「2026-12-03」、実働h合計は「163.11」
//   _正規化_収穫明細の拠点タブ：見出し「日付・拠点・号機・回次・作業者・秀M・優M・秀L・優L・秀2L・優2L・袋1・袋2・合計・形式」、
//     1行＝1号機の収穫、日付は「2026-12-10」
// 実際のシート・GAS には触れない（page.route() でモック。収穫見込の GAS URL はテスト用に差し替える）
const { chromium } = require('playwright');

function csvCell(v) { if (v === null || v === undefined) return ''; const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function toCsvText(rows) { return '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'; }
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

const DB_SHARE_SHEET_ID = '1Hy74BTGp25GwOiomNeYCFQWD3jkdFKDa5aJ6FETP9Tg';
const STD_WORK_HOURS_GID = '264266810';
const INABE_HARVEST_PLAN = { id: '1B7XEllKSlCEfkBPmNf_fvAz48I6XvMS3hfT_Dy4w_Tw', gid: '1164843574' };
const KINTAI_SUMMARY = { id: '1X9s713D7PPSKTt1a9C1ZrRuaW9gGGXrkkLnJhWIS5nM', gid: '2022777774' };
const HARVEST_ACTUAL_ID = '1p0_YyVi30UDH0c7nP3lO_qkDQ7Tw2iyUcsJ4fx-kXWk';
const HARVEST_ACTUAL_INABE_GID = '1256786931';
const FAKE_GAS_URL = 'https://script.google.com/macros/s/TEST_HARVEST_FORECAST/exec';
const BASE = 'http://localhost:8811/work-hours-forecast.html';
const q = (div, site, mode) => '?div=' + encodeURIComponent(div) + '&site=' + encodeURIComponent(site) + (mode ? '&mode=' + mode : '');

// 標準工数設定：収穫 50kg/h、その他間接業 310h/月（12月は 1日 10h）
function buildStdWorkHoursCsv() {
  const rows = [['', '', '', '', '', '', '', ''], ['', '', '', '', '', '', '', ''], ['', '', '', '', '', '', '', ''], ['', '', '', '', '', '', '', '']];
  rows.push(['栽培', '収穫', 50, '', '', '', '', 'kg/h']);
  rows.push(['', 'その他間接業', 310, '', '', '', '', 'h']);
  return toCsvText(rows);
}
// いなべの収穫計画（年月の列 × 日の行）：12月は毎日 1000kg、12/8 だけ空欄
function buildInabeHarvestPlanCsv() {
  const rows = [['', '見込み1', '2026.11', '2026.12']];
  for (let d = 1; d <= 31; d++) rows.push(['', '', 900, d === 8 ? '' : 1000]);
  return toCsvText(rows);
}
// 日別集計（実際の形）。12/4〜12/9 は取り込み済み、12/10 は行が無い（まだ取り込まれていない）。
// 12/6 はいなべの栽培の行が無い（ほかの拠点だけ）→ 0h・0人
const SUMMARY_HEAD = ['日付', '拠点', '部門', '実働h合計', '人数', '更新日時'];
const SUMMARY_ROWS = [
  ['2026-12-04', 'いなべ', '事務', '4.77', '1'],
  ['2026-12-04', 'いなべ', '出荷', '88.23', '12'],
  ['2026-12-04', 'いなべ', '栽培', '159.56', '18'],
  ['2026-12-04', 'いなべ', '配送・栽培', '12.78', '1'], // 栽培には入れない
  ['2026-12-04', '群馬', '栽培', '120.00', '15'],     // ほかの拠点
  ['2026-12-05', 'いなべ', '栽培', '148.96', '17'],
  ['2026-12-06', '群馬', '栽培', '80.50', '10'],
  ['2026-12-07', 'いなべ', '栽培', '162.84', '18'],
  ['2026-12-08', 'いなべ', '栽培', '153.61', '18'],
  ['2026-12-09', 'いなべ', '栽培', '142.27', '15'],
];
function buildSummaryCsv() { return toCsvText([SUMMARY_HEAD].concat(SUMMARY_ROWS.map((r) => r.concat(['2026/12/14 18:03'])))); }
// _正規化_収穫明細「いなべ」（実際の形）。12/4〜12/10 のうち 12/7 は行が無い
const HARVEST_HEAD = ['日付', '拠点', '号機', '回次', '作業者', '秀M', '優M', '秀L', '優L', '秀2L', '優2L', '袋1', '袋2', '合計', '形式'];
const HARVEST_ACTUAL = { '2026-12-04': [500.25, 700.05], '2026-12-05': [836.78], '2026-12-06': [400, 352], '2026-12-08': [821], '2026-12-09': [762.57], '2026-12-10': [600.13, 502.13] };
function buildHarvestActualCsv() {
  const rows = [HARVEST_HEAD];
  Object.keys(HARVEST_ACTUAL).sort().reverse().forEach((d) => {
    HARVEST_ACTUAL[d].forEach((kg, i) => rows.push([d, 'いなべ', String(i + 2), '1回目収穫（千葉産）', '偽', 1, 0, 1, 0, 1, 0, 1, 0, kg, '新8列']));
  });
  rows.push(['2025-09-01', 'いなべ', '25', '', '', 0, 0, 0, 0, 0, 0, 30, 0, 30, '旧5列']);
  return toCsvText(rows);
}
const sumKg = (d) => (HARVEST_ACTUAL[d] || []).reduce((a, b) => a + b, 0);

async function setupPage(browser, opts) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await fixTodayTo(page, 2026, 11, 11); // 今日＝2026/12/11
  const requests = [];
  await page.route('**/work-hours-forecast.html*', async (route) => {
    const res = await route.fetch();
    const html = await res.text();
    const re = /var HARVEST_FORECAST_GAS_URL = '[^']*';/;
    if (!re.test(html)) throw new Error('HARVEST_FORECAST_GAS_URLの定義が見つからない');
    await route.fulfill({ response: res, body: html.replace(re, "var HARVEST_FORECAST_GAS_URL = '" + FAKE_GAS_URL + "';") });
  });
  await page.route(FAKE_GAS_URL + '**', async (route) => {
    const req = route.request();
    requests.push(req.method());
    if (req.method() === 'POST') { await route.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"ok"}' }); return; }
    // 収穫見込（手入力）：12/5 だけ 1200kg
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', values: { '2026-12-05': 1200 } }) });
  });
  await page.route('**/export**', async (route) => {
    const url = decodeURIComponent(route.request().url());
    let body = '﻿\r\n';
    if (url.includes(DB_SHARE_SHEET_ID) && url.includes('gid=' + STD_WORK_HOURS_GID)) body = buildStdWorkHoursCsv();
    else if (url.includes(INABE_HARVEST_PLAN.id) && url.includes('gid=' + INABE_HARVEST_PLAN.gid)) body = buildInabeHarvestPlanCsv();
    else if (url.includes(KINTAI_SUMMARY.id) && url.includes('gid=' + KINTAI_SUMMARY.gid)) {
      if (opts && opts.summaryBadHead) body = toCsvText([['日付', '拠点', '部門', '時間', '人数']]);
      else body = buildSummaryCsv();
    } else if (url.includes(HARVEST_ACTUAL_ID) && url.includes('gid=' + HARVEST_ACTUAL_INABE_GID)) body = buildHarvestActualCsv();
    await route.fulfill({ status: 200, contentType: 'text/csv; charset=utf-8', body });
  });
  return { page, requests };
}
// 実績の値が入るまで待つ（offset の列に、労働時間（実績）と収穫実績の両方が入るまで）
async function waitActual(page, offset = 0) {
  await page.waitForFunction((o) => {
    const a = document.querySelector('[data-actual="labor-hours"][data-actual-offset="' + o + '"]');
    const b = document.querySelector('[data-actual="work-actual-kg"][data-actual-offset="' + o + '"]');
    return a && b && a.textContent !== '－' && b.textContent !== '－';
  }, offset, { timeout: 20000 });
}
const cellText = (page, key, o) => page.evaluate(([k, o]) => { const el = document.querySelector('[data-actual="' + k + '"][data-actual-offset="' + o + '"]'); return el ? el.innerText.replace(/\n/g, ' ').trim() : null; }, [key, o]);
const rowTexts = (page, key) => page.evaluate((k) => Array.from(document.querySelectorAll('[data-actual="' + k + '"]')).map((el) => el.innerText.replace(/\n/g, ' ').trim()), key);
const rowRaw = (page, key) => page.evaluate((k) => Array.from(document.querySelectorAll('[data-actual="' + k + '"]')).slice(0, 7).map((el) => el.hasAttribute('data-raw') ? Number(el.getAttribute('data-raw')) : null), key);
const near = (a, b) => a !== null && b !== null && Math.abs(a - b) < 1e-6;

(async () => {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--disable-features=OverlayScrollbar'] });
  let allOk = true;
  function check(label, ok) { console.log('  ' + label + ': ' + (ok ? 'OK' : 'NG')); if (!ok) allOk = false; }

  console.log('=== ①純粋関数：日別集計・収穫明細の読み方 ===');
  {
    const { page } = await setupPage(browser);
    await page.goto(BASE + q('栽培', 'いなべ'));
    await page.waitForFunction(() => !!window.__test);
    const r = await page.evaluate(([summaryHead, summaryRows, harvestHead]) => {
      const t = window.__test;
      const g = (rows) => rows.map((cells) => ({ c: cells.map((v) => ({ v })) }));
      const parsed = t.parseKintaiSummaryRows(g([summaryHead].concat(summaryRows)));
      const k = t.computeKintaiActual(parsed, 'いなべ', '栽培', new Date(2026, 11, 4));
      let badHead = null;
      try { t.parseKintaiSummaryRows(g([['日付', '拠点', '部門', '時間', '人数']])); } catch (e) { badHead = e.message; }
      // 列の並びが違っても見出しの名前で探す
      const swapped = t.parseKintaiSummaryRows(g([['人数', '実働h合計', '部門', '拠点', '日付'], ['3', '20.5', '栽培', '南丹', '2026/12/4']]));
      const byDate = t.parseHarvestActualRows(g([harvestHead, ['2026-12-10', 'いなべ', '2', '', '', 0, 0, 0, 0, 0, 0, 0, 0, '600.13', ''], ['2026-12-10', 'いなべ', '3', '', '', 0, 0, 0, 0, 0, 0, 0, 0, '502.13', ''], ['2026-12-09', 'いなべ', '3', '', '', 0, 0, 0, 0, 0, 0, 0, 0, '1,000.5', '']]));
      return {
        hours: k.hours, people: k.people, badHead,
        swapped: swapped.byKey['2026-12-04|南丹|栽培'],
        harvest: t.harvestActualKgFor(byDate, new Date(2026, 11, 4)),
        iso: ['2026-12-03', '2026/12/3', '２０２６/１２/０３', 'x'].map(t.parseActualIso),
      };
    }, [SUMMARY_HEAD, SUMMARY_ROWS, HARVEST_HEAD]);
    check('労働時間（実績）：いなべ・栽培だけ（配送・栽培・事務・出荷・群馬は入れない）', JSON.stringify(r.hours) === JSON.stringify([159.56, 148.96, 0, 162.84, 153.61, 142.27, null]));
    check('出勤人数（実績）：同じ範囲の人数の和', JSON.stringify(r.people) === JSON.stringify([18, 17, 0, 18, 18, 15, null]));
    check('取り込み済みでいなべ・栽培の行が無い日は 0、集計に行が無い日は null（－）', r.hours[2] === 0 && r.hours[6] === null);
    check('見出しが無いときは止める', /見出しがありません：実働h合計/.test(r.badHead || ''));
    check('列は見出しの名前で探す（並びが違っても読む）', r.swapped && r.swapped.hours === 20.5 && r.swapped.people === 3);
    check('収穫実績：その日の「合計」の和（カンマ入りも読む）・行が無い日は null', JSON.stringify(r.harvest) === JSON.stringify([null, null, null, null, null, 1000.5, 1102.26]));
    check('日付の読み方', JSON.stringify(r.iso) === JSON.stringify(['2026-12-03', '2026-12-03', '2026-12-03', null]));
    await page.close();
  }

  console.log('=== ②最初は予定（今の画面のまま） ===');
  {
    const { page } = await setupPage(browser);
    await page.goto(BASE + q('栽培', 'いなべ'));
    await page.waitForFunction(() => document.querySelector('[data-work-subtotal-offset="0"]') && document.querySelector('[data-work-subtotal-offset="0"]').textContent !== '－', null, { timeout: 20000 });
    const r = await page.evaluate(() => ({
      mode: Array.from(document.querySelectorAll('#modeToggle button')).map((b) => b.textContent + (b.classList.contains('active') ? '*' : '')),
      order: Array.from(document.querySelectorAll('.toggle-cluster > div')).map((el) => el.id),
      url: decodeURIComponent(location.search),
      cultShown: getComputedStyle(document.getElementById('cultPanel')).display !== 'none',
      heads: Array.from(document.querySelectorAll('#table2work thead tr:first-child th')).map((th) => th.textContent.trim()),
      laborHeads: Array.from(document.querySelectorAll('#table3labor > tbody > tr > th.sticky-1')).map((th) => th.textContent.trim()),
      actualRows: document.querySelectorAll('tr.actual-row').length,
      harvestInputs: document.querySelectorAll('.harvest-input').length,
      detailShown: getComputedStyle(document.getElementById('laborDetailRows')).display !== 'none',
      modeClass: document.getElementById('supportedPanels').classList.contains('mode-actual'),
    }));
    check('「予定｜実績」はトグルの右端・最初は予定', JSON.stringify(r.mode) === JSON.stringify(['予定*', '実績']) && JSON.stringify(r.order) === JSON.stringify(['siteToggle', 'businessToggle', 'modeToggle']));
    check('予定の URL に mode は付かない', r.url === '?div=栽培&site=いなべ');
    check('予定：パネル1・収穫見込の入力欄・人別内訳を出す', r.cultShown && r.harvestInputs === 7 && r.detailShown && !r.modeClass);
    check('予定：見出しは 当日〜6日後', JSON.stringify(r.heads) === JSON.stringify(['作業区分', '単位', '当日', '翌日', '2日後', '3日後', '4日後', '5日後', '6日後', '合計']));
    check('予定：パネル3は今の3行（実績の行なし）', JSON.stringify(r.laborHeads) === JSON.stringify(['標準労働時間合計', '出勤人数', '過不足（標準労働時間－標準工数）']) && r.actualRows === 0);
    await page.close();
  }

  console.log('=== ③実績（いなべ・栽培・今日＝基準日 12/11）：12/4〜12/10 ===');
  {
    const { page, requests } = await setupPage(browser);
    await page.goto(BASE + q('栽培', 'いなべ'));
    await page.waitForFunction(() => document.querySelector('[data-work-subtotal-offset="0"]') && document.querySelector('[data-work-subtotal-offset="0"]').textContent !== '－', null, { timeout: 20000 });
    await page.click('#modeToggle [data-mode="actual"]');
    await waitActual(page);
    const r = await page.evaluate(() => {
      const vis = (el) => !!el && getComputedStyle(el).display !== 'none';
      return {
        url: decodeURIComponent(location.search),
        mode: Array.from(document.querySelectorAll('#modeToggle button')).map((b) => b.textContent + (b.classList.contains('active') ? '*' : '')),
        heads: Array.from(document.querySelectorAll('#table3labor thead tr:first-child th')).map((th) => th.textContent.trim()),
        dates: Array.from(document.querySelectorAll('#table2work thead tr.weekday th')).map((th) => th.textContent.trim()),
        rangeNote: document.querySelector('#supportedPanels .basis-range-note').textContent,
        cultShown: vis(document.getElementById('cultPanel')),
        workHeads: Array.from(document.querySelectorAll('#table2workBody > tr > th.sticky-1')).map((th) => th.textContent.trim()),
        harvestInputs: document.querySelectorAll('.harvest-input').length,
        laborHeads: Array.from(document.querySelectorAll('#table3labor > tbody > tr > th.sticky-1')).map((th) => th.textContent.trim()),
        detailShown: vis(document.getElementById('laborDetailRows')),
        // 行の見た目（見出しの背景・文字色・太さ、日の列（4日前）と合計の列の背景・太さ）。cellSel はその行の日の列のセル
        looks: (() => {
          const look = (cellSel) => {
            const td = document.querySelector(cellSel);
            const tr = td.closest('tr');
            const th = tr.querySelector('th.sticky-1');
            const total = tr.querySelector('td.total-col');
            const cs = (el) => getComputedStyle(el);
            return { agg: tr.classList.contains('agg-row'), actualMark: tr.classList.contains('actual-row'),
              thBg: cs(th).backgroundColor, thColor: cs(th).color, thWeight: cs(th).fontWeight,
              tdBg: cs(td).backgroundColor, tdWeight: cs(td).fontWeight, totalBg: cs(total).backgroundColor, totalWeight: cs(total).fontWeight };
          };
          const a = (k) => '[data-actual="' + k + '"][data-actual-offset="3"]';
          return {
            workPlanKg: look(a('work-plan-kg')), workActualKg: look(a('work-actual-kg')),
            workPlanSub: look(a('work-plan-sub')), workActualSub: look(a('work-actual-sub')),
            laborPlanHours: look('[data-labor-total-offset="3"]'), laborActualHours: look(a('labor-hours')),
            laborPlanPeople: look('[data-attendance-offset="3"]'), laborActualPeople: look(a('labor-people')),
            laborPlanShort: look('[data-shortfall-offset="3"]'), laborActualShort: look(a('labor-shortfall')),
          };
        })(),
        col0Bg: getComputedStyle(document.querySelector('[data-labor-total-offset="0"]')).backgroundColor,
        col1Bg: getComputedStyle(document.querySelector('[data-labor-total-offset="1"]')).backgroundColor,
      };
    });
    check('実績を押すと URL に mode=actual', r.url === '?div=栽培&site=いなべ&mode=actual' && JSON.stringify(r.mode) === JSON.stringify(['予定', '実績*']));
    check('見出しは 7日前〜前日', JSON.stringify(r.heads) === JSON.stringify(['項目', '単位', '7日前', '6日前', '5日前', '4日前', '3日前', '2日前', '前日', '合計']));
    check('日付は 12/4〜12/10（古い日から）・合計の列あり', JSON.stringify(r.dates) === JSON.stringify(['日付／曜日', '', '12/04 金', '12/05 土', '12/06 日', '12/07 月', '12/08 火', '12/09 水', '12/10 木', '12/04〜12/10']));
    check('パネルの注記も 7日前〜前日・合計', r.rangeNote === '7日前〜前日・合計');
    check('パネル1は出さない', !r.cultShown);
    check('パネル2は4行だけ（作業ごとの内訳・収穫見込の入力欄は出さない）', JSON.stringify(r.workHeads) === JSON.stringify(['収穫計画', '標準工数計', '収穫実績', '標準工数計（実績）']) && r.harvestInputs === 0);
    check('パネル3は6行・人別内訳は出さない', JSON.stringify(r.laborHeads) === JSON.stringify(['標準労働時間合計（予定）', '出勤人数（予定）', '過不足（予定）', '労働時間（実績）', '出勤人数（実績）', '過不足（実績）']) && !r.detailShown);
    // 実績の行は、上の予定の行と同じ見た目（色の値は agg-row のしくみだけ。実績の行の目印 actual-row は残す）
    const L = r.looks;
    const same = (x, y) => JSON.stringify(Object.assign({}, x, { actualMark: 0 })) === JSON.stringify(Object.assign({}, y, { actualMark: 0 }));
    const AGG_BG = 'rgb(243, 234, 212)'; // agg-row の #f3ead4
    check('パネル2：収穫実績の行は収穫計画の行と同じ見た目（薄い色・太字にしない）', same(L.workActualKg, L.workPlanKg) && !L.workActualKg.agg && L.workActualKg.tdWeight === '400');
    check('パネル2：標準工数計（実績）の行は標準工数計の行と同じ見た目（agg-row の濃い黄色・太字）', same(L.workActualSub, L.workPlanSub) && L.workActualSub.agg && L.workActualSub.tdBg === AGG_BG && L.workActualSub.tdWeight === '700');
    check('パネル3：労働時間（実績）・出勤人数（実績）は予定の2行と同じ見た目', same(L.laborActualHours, L.laborPlanHours) && same(L.laborActualPeople, L.laborPlanPeople) && !L.laborActualHours.agg && !L.laborActualPeople.agg);
    check('パネル3：過不足（実績）は過不足（予定）と同じ見た目（agg-row の濃い黄色・太字）', L.laborActualShort.agg && L.laborActualShort.tdBg === L.laborPlanShort.tdBg && L.laborActualShort.tdBg === AGG_BG &&
      L.laborActualShort.thBg === L.laborPlanShort.thBg && L.laborActualShort.tdWeight === '700' && L.laborActualShort.totalBg === L.laborPlanShort.totalBg);
    check('実績の行には目印の actual-row が付いている（青系の色は付かない）', ['workActualKg', 'workActualSub', 'laborActualHours', 'laborActualPeople', 'laborActualShort'].every((k) => L[k].actualMark) &&
      !Object.values(L).some((x) => [x.thBg, x.tdBg].includes('rgb(227, 237, 246)') || [x.thBg, x.tdBg].includes('rgb(241, 246, 251)') || x.thColor === 'rgb(36, 74, 107)'));
    check('左端（7日前）の列は基準日の強調をしない', r.col0Bg === r.col1Bg);

    // パネル2
    const planKg = await rowRaw(page, 'work-plan-kg');
    check('①収穫計画：見込がある日（12/5）は見込 1200kg、空の日は計画、どちらも無い日（12/8）は－',
      JSON.stringify(planKg) === JSON.stringify([1000, 1200, 1000, 1000, null, 1000, 1000]));
    check('①見込の日は青字', await page.evaluate(() => document.querySelector('[data-actual="work-plan-kg"][data-actual-offset="1"]').classList.contains('harvest-manual') &&
      !document.querySelector('[data-actual="work-plan-kg"][data-actual-offset="0"]').classList.contains('harvest-manual')));
    const planSub = await rowRaw(page, 'work-plan-sub');
    // 標準工数＝収穫 kg÷50 ＋ その他間接業 310h÷31日＝10h
    check('②標準工数計：①の kg で計算（kg÷50＋10h。12/8 は収穫を含まない 10h）',
      [30, 34, 30, 30, 10, 30, 30].every((v, i) => near(planSub[i], v)));
    check('②収穫を含まない日に「*」', (await cellText(page, 'work-plan-sub', 4)) === '10.0*');
    const actKg = await rowRaw(page, 'work-actual-kg');
    const expKg = ['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'].map((d) => (HARVEST_ACTUAL[d] ? Math.round(sumKg(d) * 100) / 100 : null));
    check('③収穫実績：その日の「合計」の和（行が無い 12/7 は－）', JSON.stringify(actKg) === JSON.stringify(expKg) && (await cellText(page, 'work-actual-kg', 3)) === '－');
    check('③12/10 は 600.13＋502.13＝1,102.26kg', near(actKg[6], 1102.26));
    const actSub = await rowRaw(page, 'work-actual-sub');
    check('④標準工数計（実績）：収穫だけ実績の kg（kg÷50＋10h）・収穫実績が無い日は－',
      actSub.every((v, i) => (expKg[i] === null ? v === null : near(v, expKg[i] / 50 + 10))));

    // パネル3
    const hours = await rowRaw(page, 'labor-hours');
    const people = await rowRaw(page, 'labor-people');
    check('④労働時間（実績）：いなべ・栽培の実働h合計（12/6 は 0、12/10 はまだ無いので－）', JSON.stringify(hours) === JSON.stringify([159.56, 148.96, 0, 162.84, 153.61, 142.27, null]));
    check('④表示は小数1けた・まだ無い日は「－」', (await cellText(page, 'labor-hours', 0)) === '159.6' && (await cellText(page, 'labor-hours', 6)) === '－');
    check('⑤出勤人数（実績）', JSON.stringify(people) === JSON.stringify([18, 17, 0, 18, 18, 15, null]) && (await cellText(page, 'labor-people', 6)) === '－');
    const sf = await rowRaw(page, 'labor-shortfall');
    const expSf = hours.map((h, i) => (h === null || actSub[i] === null ? null : Math.round((h - actSub[i]) * 10) / 10));
    check('⑥過不足（実績）＝④－パネル2の④（どちらかが無い日は－）', JSON.stringify(sf) === JSON.stringify(expSf) && sf[3] === null && sf[6] === null);
    check('⑥マイナスは赤（neg）', await page.evaluate(() => { const c = document.querySelector('[data-actual="labor-shortfall"][data-actual-offset="2"]'); return c.classList.contains('neg') && c.textContent.startsWith('-'); }));
    const totals = { h: await cellText(page, 'labor-hours', 'total'), p: await cellText(page, 'labor-people', 'total') };
    check('合計の列：まだ無い日を除いた和と「（6日分）」', totals.h === '767.2 （6日分）' && totals.p === '86 （6日分）');
    check('実績のときは GAS に書き込まない（収穫見込は読むだけ）', !requests.includes('POST'));

    // リロードしても実績のまま
    await page.reload();
    await waitActual(page);
    check('リロードしても実績のまま', await page.evaluate(() => document.querySelector('#modeToggle [data-mode="actual"]').classList.contains('active') && location.search.includes('mode=actual')));

    // 基準日を ‹ で1日戻す → 12/3〜12/9
    await page.click('#prevDay');
    await page.waitForFunction(() => document.querySelector('#table2work thead tr.weekday th[data-offset="6"]').textContent.trim() === '12/09 水', null, { timeout: 15000 });
    await waitActual(page, 1);
    const h2 = await rowRaw(page, 'labor-hours');
    check('基準日を ‹ で戻すと 12/3〜12/9（12/3 は集計に無いので－）', JSON.stringify(h2) === JSON.stringify([null, 159.56, 148.96, 0, 162.84, 153.61, 142.27]));
    // 今日に戻る
    await page.click('#todayBtn');
    await page.waitForFunction(() => document.querySelector('#table2work thead tr.weekday th[data-offset="0"]').textContent.trim() === '12/04 金', null, { timeout: 15000 });
    check('「今日」で 7日前〜昨日（12/4〜12/10）に戻る', true);

    // 予定に戻す → 今の画面
    await page.click('#modeToggle [data-mode="plan"]');
    await page.waitForFunction(() => document.querySelector('[data-work-subtotal-offset="0"]') && document.querySelector('[data-work-subtotal-offset="0"]').textContent !== '－', null, { timeout: 20000 });
    const back = await page.evaluate(() => ({
      url: decodeURIComponent(location.search),
      cultShown: getComputedStyle(document.getElementById('cultPanel')).display !== 'none',
      laborHeads: Array.from(document.querySelectorAll('#table3labor > tbody > tr > th.sticky-1')).map((th) => th.textContent.trim()),
      heads: Array.from(document.querySelectorAll('#table3labor thead tr:first-child th')).map((th) => th.textContent.trim()),
      dates: document.querySelector('#table2work thead tr.weekday th[data-offset="0"]').textContent.trim(),
      inputs: document.querySelectorAll('.harvest-input').length,
      detailShown: getComputedStyle(document.getElementById('laborDetailRows')).display !== 'none',
      actualRows: document.querySelectorAll('tr.actual-row').length,
    }));
    check('予定に戻すと今の画面（パネル1・見出し・3行・入力欄・人別内訳・URL）', back.url === '?div=栽培&site=いなべ' && back.cultShown && back.inputs === 7 && back.detailShown && back.actualRows === 0 &&
      JSON.stringify(back.laborHeads) === JSON.stringify(['標準労働時間合計', '出勤人数', '過不足（標準労働時間－標準工数）']) &&
      JSON.stringify(back.heads) === JSON.stringify(['項目', '単位', '当日', '翌日', '2日後', '3日後', '4日後', '5日後', '6日後', '合計']) && back.dates === '12/11 金');
    await page.close();
  }

  console.log('=== ④予定の計算は、基準日を7日前にした予定と同じ ===');
  {
    const { page } = await setupPage(browser);
    await page.goto(BASE + q('栽培', 'いなべ'));
    await page.fill('#basisDateInput', '2026-12-04');
    await page.dispatchEvent('#basisDateInput', 'change');
    await page.waitForSelector('[data-harvest-input-offset="0"]:not([disabled])', { timeout: 20000 });
    const planView = await page.evaluate(() => Array.from({ length: 7 }, (_, o) => {
      const c = document.querySelector('[data-work-subtotal-offset="' + o + '"]');
      return c.hasAttribute('data-raw') ? Number(c.getAttribute('data-raw')) : null;
    }));
    await page.goto(BASE + q('栽培', 'いなべ', 'actual'));
    await waitActual(page);
    const actualView = await rowRaw(page, 'work-plan-sub');
    check('実績の②標準工数計＝基準日 12/4 の予定の「小計（栽培 標準工数合計）」', planView.every((v, i) => near(v, actualView[i])));
    await page.close();
  }

  console.log('=== ⑤配送では実績を押せない（出荷は押せる） ===');
  {
    const { page } = await setupPage(browser);
    await page.goto(BASE + q('配送', 'いなべ', 'actual'));
    await page.waitForTimeout(800);
    const r = await page.evaluate(() => ({
      disabled: document.querySelector('#modeToggle [data-mode="actual"]').disabled,
      planActive: document.querySelector('#modeToggle [data-mode="plan"]').classList.contains('active'),
      note: getComputedStyle(document.getElementById('modeDisabledNote')).display !== 'none' ? document.getElementById('modeDisabledNote').textContent : null,
      url: decodeURIComponent(location.search),
      unsupportedShown: getComputedStyle(document.getElementById('unsupportedPanel')).display !== 'none',
    }));
    check('URL に mode=actual があっても配送は予定で開く', r.planActive && r.url === '?div=配送&site=いなべ' && r.unsupportedShown);
    check('配送では「実績」を押せない・理由を小さく出す', r.disabled && r.note === '実績は今は栽培・出荷だけです');
    await page.click('#modeToggle [data-mode="actual"]', { force: true });
    await page.waitForTimeout(300);
    check('押しても予定のまま', await page.evaluate(() => document.querySelector('#modeToggle [data-mode="plan"]').classList.contains('active') && !location.search.includes('mode=')));
    await page.click('[data-business="出荷"]');
    await page.waitForTimeout(300);
    check('出荷では押せる・理由は消える', await page.evaluate(() => !document.querySelector('#modeToggle [data-mode="actual"]').disabled && getComputedStyle(document.getElementById('modeDisabledNote')).display === 'none'));
    await page.click('[data-business="栽培"]');
    await page.waitForTimeout(300);
    check('栽培に戻すと押せる・理由は消える', await page.evaluate(() => !document.querySelector('#modeToggle [data-mode="actual"]').disabled && getComputedStyle(document.getElementById('modeDisabledNote')).display === 'none'));
    // 実績のまま配送に切り替えると予定になる
    await page.click('#modeToggle [data-mode="actual"]');
    await waitActual(page);
    await page.click('[data-business="配送"]');
    await page.waitForTimeout(500);
    check('実績のまま配送に切り替えると予定になる（URL からも消える）', await page.evaluate(() => document.querySelector('#modeToggle [data-mode="plan"]').classList.contains('active') &&
      !location.search.includes('mode=') && getComputedStyle(document.getElementById('unsupportedPanel')).display !== 'none'));
    await page.close();
  }

  console.log('=== ⑥集計が読めないとき ===');
  {
    const { page } = await setupPage(browser, { summaryBadHead: true });
    await page.goto(BASE + q('栽培', 'いなべ', 'actual'));
    await page.waitForFunction(() => document.getElementById('laborError').classList.contains('show') &&
      document.getElementById('laborError').textContent.includes('勤怠実績の集計'), null, { timeout: 20000 });
    check('見出しが違うときはパネル3にエラーを出し、④⑤⑥は－', (await rowTexts(page, 'labor-hours')).every((t) => t === '－') &&
      (await page.evaluate(() => document.getElementById('laborError').textContent)).includes('実働h合計'));
    await page.close();
  }

  await browser.close();
  console.log(allOk ? 'すべてOK' : 'NGあり');
  console.log('DONE');
  process.exit(allOk ? 0 : 1);
})();
