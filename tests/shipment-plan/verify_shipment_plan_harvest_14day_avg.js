// 椎茸 日々の過不足確認シート（shiitake-shipment-plan.html）の収穫予測パネル（table2）の
// 「収穫実績（14日平均）」の検証。実際のスプレッドシート・GAS には触れず、page.route() で CSV をまねる。
// 「収獲目標値」シートは 2026-12 の本物と同じ形にする：
//   1行目「26/12/1/火,←ここから入力年月を選択」、2行目は空、3行目が見出し
//   「日付,目標値,収穫実績値,1回目収穫,2回目収穫,日別総収量,累計値,出荷場廃棄,秀M,優M,秀L,優L,秀2L,優2L,袋1,袋2,累積目標値」、
//   4行目から日別（A列「26/12/8/火」、値は「140.35kg」「1,234.50kg」の文字）
// 確かめること：
//  - 14日の範囲（実績日を含めてさかのぼる。12/21 → 12/8〜12/21。範囲の外の 12/7・12/22 は入らない）
//  - 収穫の無い日（4つの合計が0・値が空欄・「－」・行が無い）は数えず、数えた日数で割る
//  - 月をまたぐ期間（12/5 → 11/22〜12/5）は、11月・12月のシートを両方読む。どのシートも1回の計算で1回だけ読む
//  - 収穫のある日が1日も無いときは「－」（比率・秀・優・日別の予測・合計も「－」）、見出しは「0日分」
//  - 収穫比率は14日の合計の比率。基準日の日別合計（転写）をその比率で分ける
//  - 秀・優（いなべ・群馬）は平均の L × 収穫_秀優比率。南丹は「－」
//  - 見出し「収穫実績（14日平均）」に期間と数えた日数（本体・詳細の両方）。実績日を選び直すとその日から14日分になる
//  - 合計の行は平均の合計。詳細の表の実績・比率の placeholder も14日平均。説明の文「14日平均の収穫実績の比率」
// 実行：dashboard を 8812 番で配信してから node tests/shipment-plan/verify_shipment_plan_harvest_14day_avg.js
const { chromium } = require('playwright');

function csvCell(v) { if (v === null || v === undefined) return ''; const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function toCsvText(rows) { return '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'; }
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
const fmt = v => (Math.round(v * 10) / 10).toFixed(1);
const pct = v => (Math.round(v * 10000) / 100) + '%';

const DB_SHARE_SHEET_ID = '1Hy74BTGp25GwOiomNeYCFQWD3jkdFKDa5aJ6FETP9Tg';
const HARVEST_URL_SHEET_GID = '1996914203';
const GRADE_RATIO_SHEET_GID = '1773303848';
const INABE_DAILY_TOTAL = { id: '1B7XEllKSlCEfkBPmNf_fvAz48I6XvMS3hfT_Dy4w_Tw', gid: '1164843574' };
const TARGET_GID = '676064999';
const SHEETS = {   // 拠点・月 → 収獲目標値のファイルID（偽物）
  'いなべ|11': 'FAKE14_INABE_NOV', 'いなべ|12': 'FAKE14_INABE_DEC',
  '群馬|12': 'FAKE14_GUNMA_DEC', '南丹|12': 'FAKE14_NANTAN_DEC',
};
const PAGE_URL = 'http://localhost:8812/shiitake-shipment-plan.html';
const WD = '日月火水木金土';

const results = [];
function check(name, ok, detail) { results.push(ok); console.log(`${ok ? 'OK  ' : 'NG  '} ${name}${ok ? '' : '  → ' + JSON.stringify(detail)}`); }

// 日ごとの値：[M, L, 2L, 袋]（秀・優の区分はシートでは秀側・優側に分けて置く）。
// null の日は行を置かない。'blank' は値の欄が空、'dash' は「－」、'zero' は 0.00kg
const DAY = {};
function put(site, y, m, d, v) { DAY[site + '|' + y + '/' + m + '/' + d] = v; }
// いなべ 12月：12/7（範囲の外）と 12/22（範囲の外）は大きい値。12/10 は 0、12/12 は空欄、12/14 は「－」、12/16 は行なし
[[1, 10, 40, 10, 20], [7, 999, 999, 999, 999], [8, 100, 400, 120, 200], [9, 110, 360, 90, 210], [10, 'zero'], [11, 130, 470, 170, 240],
 [12, 'blank'], [13, 120, 500, 190, 220], [14, 'dash'], [15, 125, 485, 143.2, 246.7], [17, 125.8, 556.6, 105.6, 263.2],
 [18, 108, 362.4, 151.9, 227.2], [19, 107.7, 329.7, 158.1, 237.7], [20, 116.2, 351.7, 51.6, 206.7], [21, 111.1, 292.6, 103.4, 1242],
 [22, 999, 999, 999, 999]].forEach(([d, ...v]) => put('いなべ', 2026, 12, d, v.length === 1 ? v[0] : v));
// いなべ 11月：11/22〜11/30 の一部だけ（月をまたぐ確認用）。11/1〜11/19 は収穫なし（0・空欄）
for (let d = 1; d <= 19; d++) put('いなべ', 2026, 11, d, d % 2 ? 'zero' : 'blank');
[[21, 500, 500, 500, 500], [22, 90, 300, 80, 150], [24, 80, 320, 70, 160], [26, 'zero'], [30, 95, 310, 85, 155]]
  .forEach(([d, ...v]) => put('いなべ', 2026, 11, d, v.length === 1 ? v[0] : v));
// 群馬・南丹 12月：12/8〜12/21 のうち数日
[[8, 74, 228, 310.7, 110.1], [12, 141, 139.1, 95.2, 60.4], [21, 208.1, 403.2, 569.7, 102.4]].forEach(([d, ...v]) => put('群馬', 2026, 12, d, v));
[[9, 126, 319.1, 470.8, 219.4], [21, 118.3, 308.3, 369.9, 242.5]].forEach(([d, ...v]) => put('南丹', 2026, 12, d, v));

function kg(v) { return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + 'kg'; }
// 収獲目標値（本物の形）
function targetCsv(site, y, m) {
  const last = new Date(y, m, 0).getDate();
  const dl = d => `${String(y).slice(2)}/${m}/${d}/${WD[new Date(y, m - 1, d).getDay()]}`;
  const rows = [[dl(1), '←ここから入力年月を選択'], [],
    ['日付', '目標値', '収穫実績値', '1回目収穫', '2回目収穫', '日別総収量', '累計値', '出荷場廃棄', '秀M', '優M', '秀L', '優L', '秀2L', '優2L', '袋1', '袋2', '累積目標値']];
  for (let d = 1; d <= last; d++) {
    const v = DAY[site + '|' + y + '/' + m + '/' + d];
    if (v === undefined) continue;   // 行が無い日
    const r = [dl(d), '', '', '', '', '', '', ''];
    if (v === 'blank') r.push('', '', '', '', '', '', '', '');
    else if (v === 'dash') r.push('－', '－', '－', '－', '－', '－', '－', '－');
    else if (v === 'zero') r.push('0.00kg', '0.00kg', '0.00kg', '0.00kg', '0.00kg', '0.00kg', '0.00kg', '0.00kg');
    else {
      // 秀側に7割・優側に3割を置く（足すと v になる）
      v.forEach(x => { const a = Math.round(x * 0.7 * 100) / 100; r.push(kg(a), kg(Math.round((x - a) * 100) / 100)); });
    }
    r.push('');
    rows.push(r);
  }
  return toCsvText(rows);
}
// 期待値：from〜to の日で、4つの合計が0より大きい日だけ足して日数で割る
function expected(site, to) {
  const sum = { M: 0, L: 0, '2L': 0, '袋': 0 }; let n = 0;
  for (let k = 13; k >= 0; k--) {
    const d = new Date(to.getFullYear(), to.getMonth(), to.getDate() - k);
    const v = DAY[site + '|' + d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate()];
    if (!Array.isArray(v) || !(v[0] + v[1] + v[2] + v[3] > 0)) continue;
    n++; sum.M += v[0]; sum.L += v[1]; sum['2L'] += v[2]; sum['袋'] += v[3];
  }
  const total = sum.M + sum.L + sum['2L'] + sum['袋'];
  const avg = {}, ratio = {};
  Object.keys(sum).forEach(s => { avg[s] = n ? sum[s] / n : null; ratio[s] = n ? sum[s] / total : null; });
  return { n, avg, ratio };
}
function urlCsv() {
  const u = (site, m) => SHEETS[site + '|' + m] ? 'https://docs.google.com/spreadsheets/d/' + SHEETS[site + '|' + m] + '/edit?gid=' + TARGET_GID + '#gid=' + TARGET_GID : '';
  return toCsvText([['収穫管理表', 'いなべ', '群馬', '南丹'],
    ['2026/11', u('いなべ', 11), u('群馬', 11), u('南丹', 11)],
    ['2026/12', u('いなべ', 12), u('群馬', 12), u('南丹', 12)]]);
}
function gradeCsv() { return toCsvText([['パネル', '等級', '比率'], ['収穫予測', '秀', 40], ['', '優', 60], ['在庫予測', '秀', 30], ['', '優', 70]]); }
// いなべの「転写」タブ：2026.12 の列に、日ごとに 1000＋日×10 kg
function dailyTotalCsv() {
  const rows = [['', '2026.12']];
  for (let d = 1; d <= 31; d++) rows.push(['', 1000 + d * 10]);
  return toCsvText(rows);
}

async function setupPage(browser, opts) {
  opts = opts || {};
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await fixTodayTo(page, 2026, 11, 22);
  page.on('pageerror', e => check('ページでエラーが出ない', false, e.message));
  page.counts = {};
  // 収穫見込の保存先 GAS は空にする（本物の GAS に読み書きしない）
  await page.route(/shiitake-shipment-plan[.]html/, async route => {
    const res = await route.fetch();
    const html = (await res.text()).replace(/var HARVEST_FORECAST_GAS_URL = '[^']*';/, "var HARVEST_FORECAST_GAS_URL = '';");
    await route.fulfill({ response: res, body: html });
  });
  await page.route('**/export**', async route => {
    const url = decodeURIComponent(route.request().url());
    let body = '\uFEFF\r\n';
    const id = (url.match(/\/d\/([^/]+)\//) || [])[1];
    page.counts[id + (url.includes('gid=' + HARVEST_URL_SHEET_GID) ? '|url' : '')] = (page.counts[id + (url.includes('gid=' + HARVEST_URL_SHEET_GID) ? '|url' : '')] || 0) + 1;
    if (id === DB_SHARE_SHEET_ID && url.includes('gid=' + HARVEST_URL_SHEET_GID)) body = urlCsv();
    else if (id === DB_SHARE_SHEET_ID && url.includes('gid=' + GRADE_RATIO_SHEET_GID)) body = gradeCsv();
    else if (id === INABE_DAILY_TOTAL.id) body = dailyTotalCsv();
    else {
      const key = Object.keys(SHEETS).find(k => SHEETS[k] === id);
      if (key && url.includes('gid=' + TARGET_GID)) { const [site, m] = key.split('|'); body = targetCsv(site, 2026, +m); }
    }
    await route.fulfill({ status: 200, contentType: 'text/csv; charset=utf-8', body });
  });
  await page.goto(PAGE_URL + '?base=2026-12-22' + (opts.query || ''));
  await page.waitForSelector('#table2');
  await waitDays(page);
  return page;
}
// 見出しに「◯日分」が出て、値が落ち着くまで待つ
async function waitDays(page) {
  await page.waitForFunction(() => /日分$/.test(document.querySelector('#table2 [data-harvest-actual-days]').textContent), null, { timeout: 15000 });
  await page.waitForTimeout(800);
}
const T = (page, sel) => page.evaluate(s => { const el = document.querySelector(s); return el ? el.textContent.trim() : null; }, sel);
const head = (page, table) => page.evaluate(t => {
  const th = document.querySelector('#' + t + ' thead th.actual-col');
  return th.querySelector('[data-harvest-actual-period]').textContent + '・' + th.querySelector('[data-harvest-actual-days]').textContent;
}, table);
async function setActual(page, iso) {
  await page.fill('#harvestRefDateInput', iso);
  await page.dispatchEvent('#harvestRefDateInput', 'change');
  await page.waitForTimeout(2000);
}

(async () => {
  const browser = await chromium.launch({ args: ['--disable-features=OverlayScrollbar'] });

  console.log('=== ① いなべ・実績日 12/21：14日（12/8〜12/21）の平均。0・空欄・「－」・行なしの日は数えない ===');
  {
    const page = await setupPage(browser);
    const e = expected('いなべ', new Date(2026, 11, 21));
    check('数えた日数は10日（12/8〜12/21 の14日から 0・空欄・「－」・行なしの4日を除く）', e.n === 10, e.n);
    check('見出し：本体「12/8〜12/21」「10日分」', (await head(page, 'table2')) === '12/8〜12/21・10日分', await head(page, 'table2'));
    check('見出し：詳細も同じ', (await head(page, 'table2detail')) === '12/8〜12/21・10日分', await head(page, 'table2detail'));
    check('見出しの文字「収穫実績（14日平均）」', (await page.evaluate(() => document.querySelector('#table2 thead th.actual-col').textContent)).startsWith('収穫実績（14日平均）'));
    for (const s of ['M', 'L', '2L', '袋']) {
      const got = await T(page, '[data-harvest-actual="' + s + '"]');
      check(s + '：平均 ' + fmt(e.avg[s]) + '（範囲の外の 12/7・12/22 の 999 は入らない）', got === fmt(e.avg[s]), [got, fmt(e.avg[s])]);
      const r = await T(page, '[data-harvest-ratio="' + s + '"]');
      check(s + '：比率 ' + pct(e.ratio[s]) + '（数えた日の合計の比率）', r === pct(e.ratio[s]), [r, pct(e.ratio[s])]);
    }
    check('秀＝平均のL×40%・優＝平均のL×60%', (await T(page, '[data-harvest-actual="秀"]')) === fmt(e.avg.L * 0.4) && (await T(page, '[data-harvest-actual="優"]')) === fmt(e.avg.L * 0.6),
      [await T(page, '[data-harvest-actual="秀"]'), await T(page, '[data-harvest-actual="優"]')]);
    const totalRow = await page.evaluate(() => Array.from(document.querySelectorAll('#table2 tbody tr:last-child td')).slice(0, 2).map(td => td.textContent));
    const sumShown = ['M', 'L', '2L', '袋'].reduce((a, s) => a + Number(fmt(e.avg[s])), 0);
    check('合計の行の収穫実績＝4サイズの平均の合計', totalRow[0] === fmt(sumShown), [totalRow, fmt(sumShown)]);
    // 基準日 12/22 の日別合計（転写）＝1220、12/23＝1230 をその比率で分ける
    for (const [o, tot] of [[0, 1220], [1, 1230]]) {
      for (const s of ['M', 'L', '2L', '袋']) {
        const got = await T(page, '[data-harvest="' + s + '"][data-harvest-offset="' + o + '"]');
        if (got !== fmt(tot * e.ratio[s])) { check('日別の予測：' + o + '日後の ' + s, false, [got, fmt(tot * e.ratio[s])]); }
      }
    }
    check('日別の予測：基準日・翌日の M・L・2L・袋 ＝ 日別合計 × 14日平均の比率', true);
    check('日別の予測：秀＝日別合計×Lの比率×40%', (await T(page, '[data-harvest="秀"][data-harvest-offset="0"]')) === fmt(1220 * e.ratio.L * 0.4));
    // 詳細
    check('詳細の表の実績は本体と同じ（L）', (await T(page, '[data-harvest-detail-actual="L"]')) === fmt(e.avg.L));
    const ph = await page.evaluate(() => ['M', 'L', '2L', '袋'].map(s => document.querySelector('[data-harvest-ratio-input="' + s + '"]').placeholder));
    check('詳細の比率の入力欄の placeholder は14日平均の比率', JSON.stringify(ph) === JSON.stringify(['M', 'L', '2L', '袋'].map(s => pct(e.ratio[s]))), ph);
    const note = await T(page, '#harvestDetailNote');
    check('説明の文「空欄のときは14日平均の収穫実績の比率」（「前日の収穫実績の比率」は無い）', note.includes('（空欄のときは14日平均の収穫実績の比率）') && !note.includes('前日の収穫実績'), note);
    // 1回の計算で、収獲目標値のシートは1回ずつ（12月だけ。11月は読まない）
    const c = page.counts;
    check('12月のシートは計算1回につき1回だけ読む・11月は読まない', c[SHEETS['いなべ|12']] === c[DB_SHARE_SHEET_ID + '|url'] && !c[SHEETS['いなべ|11']], c);

    console.log('=== ② 実績日を選び直すと、その日から14日分（12/20 → 12/7〜12/20。12/7 が入る） ===');
    await setActual(page, '2026-12-20');
    const e2 = expected('いなべ', new Date(2026, 11, 20));
    check('見出し「12/7〜12/20」「' + e2.n + '日分」', (await head(page, 'table2')) === '12/7〜12/20・' + e2.n + '日分' && (await head(page, 'table2detail')) === '12/7〜12/20・' + e2.n + '日分', await head(page, 'table2'));
    check('M の平均に 12/7 の 999 が入る', (await T(page, '[data-harvest-actual="M"]')) === fmt(e2.avg.M), [await T(page, '[data-harvest-actual="M"]'), fmt(e2.avg.M)]);

    console.log('=== ③ 月をまたぐ期間（12/5 → 11/22〜12/5）：11月・12月の両方を1回ずつ読む ===');
    const before = Object.assign({}, page.counts);
    await setActual(page, '2026-12-05');
    const e3 = expected('いなべ', new Date(2026, 11, 5));
    const d = k => (page.counts[k] || 0) - (before[k] || 0);
    check('見出し「11/22〜12/5」「' + e3.n + '日分」（11/22・11/24・11/30・12/1。11/21 は範囲の外、11/26 は 0）', e3.n === 4 && (await head(page, 'table2')) === '11/22〜12/5・4日分', [e3.n, await head(page, 'table2')]);
    for (const s of ['M', 'L', '2L', '袋']) {
      const got = await T(page, '[data-harvest-actual="' + s + '"]');
      check('月をまたぐ平均 ' + s + ' ' + fmt(e3.avg[s]), got === fmt(e3.avg[s]), [got, fmt(e3.avg[s])]);
    }
    check('この計算で 11月・12月のシートを1回ずつ読む', d(DB_SHARE_SHEET_ID + '|url') >= 1 && d(SHEETS['いなべ|11']) === d(DB_SHARE_SHEET_ID + '|url') && d(SHEETS['いなべ|12']) === d(DB_SHARE_SHEET_ID + '|url'),
      { url: d(DB_SHARE_SHEET_ID + '|url'), nov: d(SHEETS['いなべ|11']), dec: d(SHEETS['いなべ|12']) });

    console.log('=== ④ 収穫のある日が1日も無い（11/19 → 11/6〜11/19 は 0 と空欄だけ）→「－」 ===');
    await setActual(page, '2026-11-19');
    check('見出し「11/6〜11/19」「0日分」', (await head(page, 'table2')) === '11/6〜11/19・0日分', await head(page, 'table2'));
    const dashes = await page.evaluate(() => {
      const t = s => document.querySelector(s).textContent.trim();
      const out = [];
      ['M', 'L', '2L', '袋'].forEach(s => { out.push(t('[data-harvest-actual="' + s + '"]'), t('[data-harvest-ratio="' + s + '"]'), t('[data-harvest="' + s + '"][data-harvest-offset="0"]')); });
      ['秀', '優'].forEach(s => out.push(t('[data-harvest-actual="' + s + '"]'), t('[data-harvest="' + s + '"][data-harvest-offset="0"]')));
      const tot = document.querySelectorAll('#table2 tbody tr:last-child td');
      out.push(tot[0].textContent.trim(), tot[1].textContent.trim());
      return out;
    });
    check('実績・比率・秀・優・日別の予測・合計の行がすべて「－」', dashes.every(x => x === '－'), dashes);
    check('詳細の実績も「－」', (await T(page, '[data-harvest-detail-actual="M"]')) === '－');
    await page.close();
  }

  console.log('=== ⑤ 群馬（秀・優あり）と南丹（秀・優は「－」） ===');
  for (const site of ['群馬', '南丹']) {
    const page = await setupPage(browser, { query: '&site=' + encodeURIComponent(site) });
    const e = expected(site, new Date(2026, 11, 21));
    check(site + '：見出し「12/8〜12/21」「' + e.n + '日分」', (await head(page, 'table2')) === '12/8〜12/21・' + e.n + '日分', await head(page, 'table2'));
    const got = await page.evaluate(() => ['M', 'L', '2L', '袋'].map(s => document.querySelector('[data-harvest-actual="' + s + '"]').textContent));
    check(site + '：平均', JSON.stringify(got) === JSON.stringify(['M', 'L', '2L', '袋'].map(s => fmt(e.avg[s]))), [got, ['M', 'L', '2L', '袋'].map(s => fmt(e.avg[s]))]);
    const g = [await T(page, '[data-harvest-actual="秀"]'), await T(page, '[data-harvest-actual="優"]')];
    if (site === '群馬') check('群馬：秀・優は平均のL×40%・60%', g[0] === fmt(e.avg.L * 0.4) && g[1] === fmt(e.avg.L * 0.6), g);
    else check('南丹：秀・優は「－」のまま', g[0] === '－' && g[1] === '－', g);
    await page.close();
  }

  console.log('=== ⑥ 画面の幅（PC 1280px・スマホ 375px）：見出しが列からはみ出さない・ページが横にはみ出さない ===');
  {
    const page = await setupPage(browser);
    for (const w of [1280, 375]) {
      await page.setViewportSize({ width: w, height: 800 });
      await page.waitForTimeout(400);
      const m = await page.evaluate(() => {
        const th = document.querySelector('#table2 thead th.actual-col');
        const spans = Array.from(th.querySelectorAll('.actual-sub'));
        const r = th.getBoundingClientRect();
        return { over: spans.some(s => { const b = s.getBoundingClientRect(); return b.left < r.left - 0.5 || b.right > r.right + 0.5; }),
                 page: document.documentElement.scrollWidth - window.innerWidth, w: r.width };
      });
      check(w + 'px：見出しの期間・日数が列の中に収まり、ページが横にはみ出さない', !m.over && m.page <= 0, m);
    }
    await page.close();
  }

  await browser.close();
  const ng = results.filter(x => !x).length;
  console.log(ng ? `NGあり (OK ${results.length - ng} / NG ${ng})` : `すべてOK (OK ${results.length} / NG 0)`);
  console.log('DONE');
  process.exit(ng ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
