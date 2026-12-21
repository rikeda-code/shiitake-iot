// 直近工数計画ダッシュボードの「出荷」の「実績」の表示と、予定の数量の読み方（受注 → MRP → 月初）の確認。
//   ・予定の数量：出荷日ごとに 受注 → MRP → 月初 の順。「入力が無い」＝その出荷日の列が無いか全商品が空欄なら次のタブ、
//     0 が入っている日は 0 として使い、切り替えない。どのタブを読んだかを列の上の印の行に出す
//   ・予定の表示：出荷日が今日より前は実績タブ（今までどおり）、今日以降は 受注 → MRP → 月初
//   ・タブは必要なものだけ1回ずつ読む（受注で足りれば MRP・月初は読まない）
//   ・実績の表示：基準日の7日前〜前日（作業日）を古い日から。作業日 D の列には出荷日 D+1 の数量
//     パネル1＝項目ごとに（予定）（実績）の2段、パネル2＝cs数（予定）・標準工数計（予定）・cs数（実績）・標準工数計（実績）、
//     パネル3＝予定3行＋労働時間（実績）・出勤人数（実績）・過不足（実績）
//   ・出荷日が実際の今日以降の列は、実績タブが入力中：今入っている数字を薄い色（ship-pending）で出して「入力中」を添える。
//     cs数（実績）・標準工数計（実績）・過不足（実績）も入っている数字で計算して薄く出す。合計の列には足さない。
//     実績タブのその日が全商品空欄なら「－」のまま。労働時間（実績）が「－」なら過不足（実績）も「－」
//   ・実績の表示の印の行は「予定：受注」など（予定の表示は「実績」「受注」のまま）
//   ・合計の列は足せた日だけの合計＋「（◯日分）」
// シートの形は 2026-12-21 に読んだ実際の形に合わせている：
//   販売抽出シート（商品別）の拠点のタブ（月初・MRP・受注・実績）：見出し「拠点,個数/重量(kg),区分,商品,秀・優・袋・袋２,サイズ,2026/09/01,…」
//     （日付は yyyy/MM/dd、0 埋め）、1行＝1商品×個数/重量。値が無い日は空欄
//   参照先一覧（DB共有 gid 1130067935）：見出し「拠点,区分,URL」、URL は「…/d/<ID>/edit?gid=<gid>#gid=<gid>」
//   日別集計：見出し「日付・拠点・部門・実働h合計・人数・更新日時」、日付は「2026-12-03」
// 実際のシート・GAS には触れない（page.route() でモック）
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
const SALES_URL_GID = '1130067935';
const KINTAI_SUMMARY = { id: '1X9s713D7PPSKTt1a9C1ZrRuaW9gGGXrkkLnJhWIS5nM', gid: '2022777774' };
const SHIFT_MASTER = { id: '1LtYb1feXR6jtIEfxaADLiTEWpPabKJDDlwoS1V-yuG0', gid: '1944296458' };
const SD_ID = '1h71qF-SAp8VJZl4TimbFrikmXAbMod4w_iEA_Yziaq8';
const SD_LIST_GID = '2065816650';
const SD_TABS = { 'SD_202611': '1138634192', 'SD_202612': '1500000012' };
const SALES_ID = 'SALES_TEST_FILE';
const TAB_GIDS = { '月初': '9001', 'MRP': '9002', '受注': '9003', '実績': '9004' };
const BASE = 'http://localhost:8811/work-hours-forecast.html';
const q = (div, site, mode) => '?div=' + encodeURIComponent(div) + '&site=' + encodeURIComponent(site) + (mode ? '&mode=' + mode : '');

// 標準工数設定：P/cs＝30。出荷：パック並べる 30秒/個、納品書・伝票作成 31h/月（12月は 1日 1h）
function buildStdWorkHoursCsv() {
  return toCsvText([
    ['', '', '', '', '', '', '', ''],
    ['cs数=(合計点数-バラ数)÷P/cs+バラ数', '', '', '', '', '', '', ''],
    ['パック・袋P/cs', '', '', '', '', '', '', ''],
    ['30', '', '', '', '', '', '', ''],
    ['栽培', '収穫', 50, '', '', '', '', 'kg/h'],
    ['出荷', 'パック並べる', '', '', '', 30, '', '秒'],
    ['', '納品書・伝票作成', '', '', '', '', 31, 'h'],
  ]);
}

// 販売抽出シートのタブ。dates：見出しに出す日付（'2026/12/05' の形）、values：{ 日付: [パック, 袋, バラ] }（null は空欄）
const PRODUCTS = [['秀L6 130g', '秀', 'L'], ['袋150g 150g', '袋', ''], ['優バラ1kg 1,000g', '優', '']];
function buildSalesTabCsv(kind, dates, values) {
  const rows = [['拠点', '個数/重量(kg)', '区分', '商品', '秀・優・袋・袋２', 'サイズ'].concat(dates)];
  PRODUCTS.forEach((p, i) => rows.push(['いなべ', '個数', kind, p[0], p[1], p[2]].concat(dates.map((d) => {
    const v = values[d]; return v && v[i] !== null && v[i] !== undefined ? v[i] : '';
  }))));
  // 重量の行（工数の計算には使わない）。個数がどれも空欄の日は重量も空欄（実際のシートと同じ）
  const anyCount = (d) => !!values[d] && values[d].some((v) => v !== null && v !== undefined);
  PRODUCTS.forEach((p) => rows.push(['いなべ', '重量', kind, p[0], p[1], p[2]].concat(dates.map((d) => (anyCount(d) ? 1.5 : '')))));
  rows.push(['', '', '', '', '', ''].concat(dates.map(() => ''))); // 末尾の空行
  return toCsvText(rows);
}
const ALL_DATES = ['2026/12/03', '2026/12/04', '2026/12/05', '2026/12/06', '2026/12/07', '2026/12/08', '2026/12/09', '2026/12/10', '2026/12/11', '2026/12/12', '2026/12/13', '2026/12/14', '2026/12/15', '2026/12/16', '2026/12/17', '2026/12/18'];
const BLANK = [null, null, null];
// 出荷日ごとの値（[パック, 袋, バラ]）
//   12/05：受注にある → 受注
//   12/06：受注は全部空欄 → MRP
//   12/07：受注・MRP とも全部空欄 → 月初
//   12/08：受注のパックが 0（ほかは空欄）→ 0 として受注のまま（MRP の 999 は使わない）
//   12/09：受注にその日の列が無い → MRP
//   12/10・12/11：受注
//   12/12〜：受注
const SALES = {
  '受注': { dates: ALL_DATES.filter((d) => d !== '2026/12/09'), values: {
    '2026/12/03': [90, 0, 0], '2026/12/04': [95, 0, 0],
    '2026/12/05': [100, 60, 10], '2026/12/06': BLANK, '2026/12/07': BLANK, '2026/12/08': [0, null, null],
    '2026/12/10': [130, 30, 3], '2026/12/11': [140, 30, 4], '2026/12/12': [150, 30, 5], '2026/12/13': [160, 30, 6],
    '2026/12/14': [170, 30, 7], '2026/12/15': BLANK, '2026/12/16': [190, 30, 9], '2026/12/17': [200, 30, 10], '2026/12/18': [210, 30, 11],
  } },
  'MRP': { dates: ALL_DATES, values: {
    '2026/12/06': [200, 90, 20], '2026/12/07': BLANK, '2026/12/08': [999, 999, 999], '2026/12/09': [300, 0, 30],
    '2026/12/15': BLANK,
  } },
  '月初': { dates: ALL_DATES, values: { '2026/12/07': [400, 120, 40], '2026/12/15': [500, 0, 0] } },
  // 実績：12/11（今日）は途中まで入っている（使わないこと）
  '実績': { dates: ALL_DATES, values: {
    '2026/12/03': [80, 0, 0], '2026/12/04': [85, 0, 0],
    '2026/12/05': [110, 66, 11], '2026/12/06': [210, 99, 22], '2026/12/07': [390, 110, 41], '2026/12/08': [0, 0, 0],
    '2026/12/09': [310, 3, 33], '2026/12/10': [120, 33, 1], '2026/12/11': [5, 0, 0],
  } },
};
function salesUrl(kind) { return `https://docs.google.com/spreadsheets/d/${SALES_ID}/edit?gid=${TAB_GIDS[kind]}#gid=${TAB_GIDS[kind]}`; }
function buildSalesListCsv(kinds) {
  return toCsvText([['拠点', '区分', 'URL']].concat(kinds.map((k) => ['いなべ', k, salesUrl(k)])));
}

// 日別集計（実際の形）。作業日 12/04〜12/09 は取り込み済み、12/10 は行が無い（まだ）。12/06 はいなべの出荷の行が無い → 0
const SUMMARY_HEAD = ['日付', '拠点', '部門', '実働h合計', '人数', '更新日時'];
const SUMMARY_ROWS = [
  ['2026-12-04', 'いなべ', '出荷', '88.23', '12'],
  ['2026-12-04', 'いなべ', '栽培', '159.56', '18'],   // 栽培は入れない
  ['2026-12-04', 'いなべ', '配送・出荷', '7.5', '1'], // 部門「出荷」だけ（配送・出荷は入れない）
  ['2026-12-05', 'いなべ', '出荷', '80.10', '11'],
  ['2026-12-06', 'いなべ', '栽培', '40.00', '5'],
  ['2026-12-07', 'いなべ', '出荷', '90.00', '12'],
  ['2026-12-08', 'いなべ', '出荷', '70.55', '10'],
  ['2026-12-09', 'いなべ', '出荷', '66.00', '9'],
  ['2026-12-09', '群馬', '出荷', '50.00', '7'],      // ほかの拠点
];
function buildSummaryCsv(extra) { return toCsvText([SUMMARY_HEAD].concat(SUMMARY_ROWS.concat(extra || []).map((r) => r.concat(['2026/12/14 18:03'])))); }

// 標準労働時間（予定）：シフト_データ。いなべの出荷の人1人、作業日 12/04〜12/10 は毎日 8h（12/06 は休み）
function buildMasterCsv() {
  return toCsvText([
    ['0：ファイルなし', '', '', '', '', '', '', '', '', '10/10 締め', '', ''],
    ['', '1：在職中', '', '', '', '', '', '', '', '2026/09', '', ''],
    ['', 'F', '雇用区分', '拠点', 'PRJ', '部門', '社員番号', '名前', '入退社年月', '総勤務時間', '有給取得時間', '実質勤務時間'],
    ['', '1', 'パート', 'いなべ', 'いなべ', '出荷', '', '出荷 花子', '', '160:00', '', '160:00'],
  ]);
}
const SD_HEAD = ['日付', '拠点', 'キー', '氏名', '部門', 'シフト', '実働h', '更新日時'];
function sdRow(iso, shift, h) { return [iso, 'いなべ', '出荷花子', '出荷 花子', '出荷', shift, h, '2026/12/01']; }
function buildSdCsv(tab) {
  const rows = [];
  if (tab === 'SD_202611') ['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'].forEach((iso) => rows.push(iso === '2026-12-06' ? sdRow(iso, '休', '0') : sdRow(iso, '8:00-17:00', '8')));
  if (tab === 'SD_202612') ['2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'].forEach((iso) => rows.push(sdRow(iso, '8:00-17:00', '8')));
  return toCsvText([SD_HEAD].concat(rows));
}
function buildSdListCsv() {
  return toCsvText([['タブ名', '開始日', '終了日', 'gid'], ['SD_202611', '2026-11-11', '2026-12-10', SD_TABS.SD_202611], ['SD_202612', '2026-12-11', '2027-01-10', SD_TABS.SD_202612]]);
}

async function setupPage(browser, opts) {
  opts = opts || {};
  const page = await browser.newPage({ viewport: { width: opts.width || 1280, height: 900 } });
  await fixTodayTo(page, 2026, 11, 11); // 今日＝2026/12/11
  const salesRequests = [];
  await page.route('**/export**', async (route) => {
    const url = decodeURIComponent(route.request().url());
    let body = '﻿\r\n';
    const has = (id, gid) => url.includes(id) && url.includes('gid=' + gid);
    if (has(DB_SHARE_SHEET_ID, STD_WORK_HOURS_GID)) body = buildStdWorkHoursCsv();
    else if (has(DB_SHARE_SHEET_ID, SALES_URL_GID)) body = buildSalesListCsv(opts.kinds || ['月初', 'MRP', '受注', '実績']);
    else if (url.includes(SALES_ID)) {
      const kind = Object.keys(TAB_GIDS).find((k) => url.includes('gid=' + TAB_GIDS[k]));
      salesRequests.push(kind);
      const s = SALES[kind];
      // actualTodayBlank：実績タブの今日（12/11）を全商品空欄にする
      const values = (kind === '実績' && opts.actualTodayBlank) ? Object.assign({}, s.values, { '2026/12/11': BLANK }) : s.values;
      body = buildSalesTabCsv(kind, s.dates, values);
    } else if (has(KINTAI_SUMMARY.id, KINTAI_SUMMARY.gid)) body = buildSummaryCsv(opts.summaryExtra);
    else if (has(SHIFT_MASTER.id, SHIFT_MASTER.gid)) body = buildMasterCsv();
    else if (has(SD_ID, SD_LIST_GID)) body = buildSdListCsv();
    else if (has(SD_ID, SD_TABS.SD_202611)) body = buildSdCsv('SD_202611');
    else if (has(SD_ID, SD_TABS.SD_202612)) body = buildSdCsv('SD_202612');
    await route.fulfill({ status: 200, contentType: 'text/csv; charset=utf-8', body });
  });
  return { page, salesRequests };
}

const rowOf = (page, key) => page.evaluate((k) => Array.from(document.querySelectorAll('[data-actual="' + k + '"]')).map((el) => el.innerText.replace(/\n/g, ' ').trim()), key);
const rawOf = (page, key) => page.evaluate((k) => Array.from(document.querySelectorAll('[data-actual="' + k + '"]')).slice(0, 7).map((el) => (el.hasAttribute('data-raw') ? Number(el.getAttribute('data-raw')) : null)), key);
const kinds = (page) => page.evaluate(() => Array.from(document.querySelectorAll('[data-kind-offset]')).map((el) => el.textContent.trim()));
const near = (a, b) => a !== null && b !== null && Math.abs(a - b) < 1e-6;
const cs = (p, b, r) => (p + b) / 30 + r; // (合計点数－バラ)÷30＋バラ
const sub = (p) => p * 30 / 3600 + 1;     // パック並べる＋納品書・伝票作成（12月は1h）
async function waitShipActual(page) {
  await page.waitForFunction(() => {
    const a = document.querySelector('[data-actual="shipqty-plan-pack"][data-actual-offset="0"]');
    const b = document.querySelector('[data-actual="shipwork-actual-sub"][data-actual-offset="0"]');
    const c = document.querySelector('[data-actual="shiplabor-hours"][data-actual-offset="0"]');
    const d = document.querySelector('[data-shiplabor-total-offset="0"]');
    return a && b && c && d && a.textContent !== '－' && b.textContent !== '－' && c.textContent !== '－' && d.textContent !== '－';
  }, null, { timeout: 20000 });
}

(async () => {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--disable-features=OverlayScrollbar'] });
  let allOk = true;
  function check(label, ok, detail) { console.log('  ' + label + ': ' + (ok ? 'OK' : 'NG') + (ok || detail === undefined ? '' : '  ' + JSON.stringify(detail))); if (!ok) allOk = false; }

  console.log('=== ①純粋関数：受注 → MRP → 月初 の選び方 ===');
  {
    const { page } = await setupPage(browser);
    await page.goto(BASE + q('栽培', 'いなべ'));
    await page.waitForFunction(() => !!window.__test);
    const r = await page.evaluate(([sales, products]) => {
      const t = window.__test;
      const g = (rows) => rows.map((cells) => ({ c: cells.map((v) => ({ v })) }));
      const tab = (kind) => {
        const s = sales[kind];
        const rows = [['拠点', '個数/重量(kg)', '区分', '商品', '秀・優・袋・袋２', 'サイズ'].concat(s.dates)];
        products.forEach((p, i) => rows.push(['いなべ', '個数', kind, p[0], p[1], p[2]].concat(s.dates.map((d) => { const v = s.values[d]; return v && v[i] !== null && v[i] !== undefined ? v[i] : ''; }))));
        return t.parseShippingSalesSheet(g(rows));
      };
      const parsed = { '受注': tab('受注'), 'MRP': tab('MRP'), '月初': tab('月初') };
      const pick = (iso, p) => { const x = t.pickShippingPlanAgg(p || parsed, iso); return x ? [x.kind, x.agg.count.pack, x.agg.count.bag, x.agg.count.bara, x.hasInput] : null; };
      return {
        order: t.SHIPPING_PLAN_KINDS,
        d05: pick('2026-12-05'), d06: pick('2026-12-06'), d07: pick('2026-12-07'), d08: pick('2026-12-08'), d09: pick('2026-12-09'),
        allBlank: pick('2026-12-15', { '受注': parsed['受注'], 'MRP': parsed['MRP'] }), // 受注・MRP とも全部空欄（月初は読んでいない）
        noColumn: pick('2027-03-01'),
        onlyOrder: pick('2026-12-06', { '受注': parsed['受注'] }),
      };
    }, [SALES, PRODUCTS]);
    check('順番は 受注 → MRP → 月初', JSON.stringify(r.order) === JSON.stringify(['受注', 'MRP', '月初']));
    check('受注に入力がある日は受注', JSON.stringify(r.d05) === JSON.stringify(['受注', 100, 60, 10, true]), r.d05);
    check('受注が全商品空欄の日は MRP', JSON.stringify(r.d06) === JSON.stringify(['MRP', 200, 90, 20, true]), r.d06);
    check('受注・MRP とも空欄の日は月初', JSON.stringify(r.d07) === JSON.stringify(['月初', 400, 120, 40, true]), r.d07);
    check('受注に 0 が入っている日は 0 のまま（MRP に切り替えない）', JSON.stringify(r.d08) === JSON.stringify(['受注', 0, 0, 0, true]), r.d08);
    check('受注にその日の列が無い日は MRP', JSON.stringify(r.d09) === JSON.stringify(['MRP', 300, 0, 30, true]), r.d09);
    check('どのタブも全部空欄なら、列があった最初のタブの 0（入力なし）', JSON.stringify(r.allBlank) === JSON.stringify(['受注', 0, 0, 0, false]), r.allBlank);
    check('どのタブにも列が無い日は null', r.noColumn === null);
    check('まだ読んでいないタブは飛ばす（受注だけなら空欄の日は受注の 0・入力なし）', JSON.stringify(r.onlyOrder) === JSON.stringify(['受注', 0, 0, 0, false]), r.onlyOrder);
    await page.close();
  }

  console.log('=== ②予定の表示（出荷・いなべ・基準日 12/04）：過去は実績タブ、今日以降は 受注 → MRP → 月初 ===');
  {
    const { page, salesRequests } = await setupPage(browser);
    await page.goto(BASE + q('出荷', 'いなべ'));
    await page.fill('#basisDateInput', '2026-12-08'); // 作業日 12/08〜12/14、出荷日 12/09〜12/15
    await page.dispatchEvent('#basisDateInput', 'change');
    await page.waitForFunction(() => document.querySelector('[data-kind-offset="6"]').textContent.trim() !== '', null, { timeout: 20000 });
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => ({
      kinds: Array.from(document.querySelectorAll('[data-kind-offset]')).map((el) => el.textContent.trim()),
      kindRowShown: getComputedStyle(document.querySelector('[data-kind-offset="0"]').closest('tr')).display !== 'none',
      pack: Array.from(document.querySelectorAll('[data-shipqty="パック数"]')).slice(0, 7).map((el) => el.textContent.trim()),
    }));
    // 出荷日 12/09・12/10 は今日（12/11）より前 → 実績。12/11〜12/14 → 受注。12/15 → 受注・MRP 空欄 → 月初
    check('印の行が出ていて、列ごとに 実績／受注／月初 が入る', r.kindRowShown && JSON.stringify(r.kinds) === JSON.stringify(['実績', '実績', '受注', '受注', '受注', '受注', '月初']), r.kinds);
    check('パック数：実績 310・120、受注 140〜170、月初 500', JSON.stringify(r.pack) === JSON.stringify(['310', '120', '140', '150', '160', '170', '500']), r.pack);
    const uniq = Array.from(new Set(salesRequests));
    check('タブは必要なものだけ1回ずつ読む（実績・受注・MRP・月初 を各1回）', salesRequests.length === uniq.length && ['実績', '受注', 'MRP', '月初'].every((k) => uniq.includes(k)), salesRequests);
    await page.close();
  }
  {
    // 受注で足りるときは MRP・月初を読まない（出荷日 12/16〜12/18 のように受注に全部ある範囲だけを見る）
    const { page, salesRequests } = await setupPage(browser);
    await page.goto(BASE + q('栽培', 'いなべ')); // 出荷の画面を開くと、その7日分のために MRP・月初を読むことがあるため栽培で開く
    await page.waitForFunction(() => !!window.__test);
    const kinds2 = await page.evaluate(async () => {
      const r = await window.__test.fetchShippingQuantities('いなべ', [new Date(2026, 11, 16), new Date(2026, 11, 17), new Date(2026, 11, 18)]);
      return Object.values(r.byDate).map((x) => x && x.source);
    });
    await page.waitForTimeout(500);
    check('受注で足りる日だけなら MRP・月初は読まない', JSON.stringify(kinds2) === JSON.stringify(['受注', '受注', '受注']) && !salesRequests.includes('MRP') && !salesRequests.includes('月初'), salesRequests);
    await page.close();
  }
  {
    // 一覧に MRP・月初が無い拠点（今までの一覧）でも、受注だけで今までどおり出る
    const { page } = await setupPage(browser, { kinds: ['受注', '実績'] });
    await page.goto(BASE + q('栽培', 'いなべ'));
    await page.waitForFunction(() => !!window.__test);
    const r = await page.evaluate(async () => {
      const x = await window.__test.fetchShippingQuantities('いなべ', [new Date(2026, 11, 14), new Date(2026, 11, 15)]);
      return Object.values(x.byDate).map((v) => v && [v.source, v.pack]);
    });
    check('一覧に MRP・月初が無いときは飛ばす（空欄の日は受注の 0）', JSON.stringify(r) === JSON.stringify([['受注', 170], ['受注', 0]]), r);
    await page.close();
  }

  console.log('=== ③実績の表示（出荷・いなべ・今日＝基準日 12/11）：作業日 12/04〜12/10、出荷日 12/05〜12/11 ===');
  {
    const { page, salesRequests } = await setupPage(browser);
    await page.goto(BASE + q('出荷', 'いなべ'));
    await page.waitForFunction(() => { const c = document.querySelector('[data-shipqty="パック数"][data-shipqty-offset="0"]'); return c && c.textContent !== '－'; }, null, { timeout: 20000 });
    const before = await page.evaluate(() => ({
      disabled: document.querySelector('#modeToggle [data-mode="actual"]').disabled,
      note: getComputedStyle(document.getElementById('modeDisabledNote')).display,
    }));
    check('出荷では「実績」を押せる（理由の注記は出ない）', !before.disabled && before.note === 'none');
    await page.click('#modeToggle [data-mode="actual"]');
    await waitShipActual(page);
    const r = await page.evaluate(() => {
      const vis = (id) => getComputedStyle(document.getElementById(id)).display !== 'none';
      return {
        url: decodeURIComponent(location.search),
        heads: Array.from(document.querySelectorAll('#table1ship thead tr:first-child th')).map((th) => th.textContent.trim()),
        dates: Array.from(document.querySelectorAll('#table1ship thead tr.weekday:not(.ship-kind-row)')[0].querySelectorAll('th')).map((th) => th.textContent.trim()),
        shipDates: Array.from(document.querySelectorAll('#table1ship thead .dcol-shipwork, #table1ship thead .dcol-shipwork-total')).map((th) => th.textContent.trim()),
        qtyHeads: Array.from(document.querySelectorAll('#table1shipBody > tr > th.sticky-1')).map((th) => th.textContent.trim()),
        workHeads: Array.from(document.querySelectorAll('#table2shipBody > tr > th.sticky-1')).map((th) => th.textContent.trim()),
        laborHeads: Array.from(document.querySelectorAll('#table3ship > tbody > tr > th.sticky-1')).map((th) => th.textContent.trim()),
        qtyDetail: vis('shipQtyDetailRows'), laborDetail: vis('shipLaborDetailRows'),
        notes: [vis('shipQtyActualNote'), vis('shipWorkActualNote'), vis('shipLaborActualNote')],
        bold: ['shipqty-plan-pack', 'shipqty-actual-pack', 'shipqty-actual-total'].map((k) => getComputedStyle(document.querySelector('[data-actual="' + k + '"][data-actual-offset="2"]')).fontWeight),
        cultActualRows: document.querySelectorAll('#table3labor tr.actual-row').length,
      };
    });
    check('URL に mode=actual', r.url === '?div=出荷&site=いなべ&mode=actual');
    check('見出しは 7日前〜前日', JSON.stringify(r.heads) === JSON.stringify(['項目', '単位', '7日前', '6日前', '5日前', '4日前', '3日前', '2日前', '前日', '合計']), r.heads);
    check('作業日は 12/04〜12/10（古い日から）', JSON.stringify(r.dates) === JSON.stringify(['日付／曜日', '', '12/04 金', '12/05 土', '12/06 日', '12/07 月', '12/08 火', '12/09 水', '12/10 木', '12/04〜12/10']), r.dates);
    check('出荷日は作業日の翌日（12/05〜12/11）', JSON.stringify(r.shipDates) === JSON.stringify(['出荷 12/05', '出荷 12/06', '出荷 12/07', '出荷 12/08', '出荷 12/09', '出荷 12/10', '出荷 12/11', '出荷 12/05〜12/11']), r.shipDates);
    check('パネル1：項目ごとに（予定）（実績）の2段', JSON.stringify(r.qtyHeads) === JSON.stringify(['パック数（予定）', 'パック数（実績）', '袋数（予定）', '袋数（実績）', 'バラ数（予定）', 'バラ数（実績）', '合計点数（予定）', '合計点数（実績）', 'cs数（予定）', 'cs数（実績）']), r.qtyHeads);
    check('パネル1：実績の段は太字（パック数（予定）は太字にしない）', r.bold[0] === '400' && r.bold[1] === '700' && r.bold[2] === '700', r.bold);
    check('パネル2：4行（作業ごとの内訳は出さない）', JSON.stringify(r.workHeads) === JSON.stringify(['cs数（予定）', '標準工数計（予定）', 'cs数（実績）', '標準工数計（実績）']), r.workHeads);
    check('パネル3：予定3行＋実績3行', JSON.stringify(r.laborHeads) === JSON.stringify(['標準労働時間合計（予定）', '出勤人数（予定）', '過不足（予定）', '労働時間（実績）', '出勤人数（実績）', '過不足（実績）']), r.laborHeads);
    check('kg の詳細・人別内訳は出さない、説明の注記を出す', !r.qtyDetail && !r.laborDetail && r.notes.every(Boolean));
    check('栽培のパネルには実績の行を足さない', r.cultActualRows === 0);

    // パネル1
    const k = await kinds(page);
    check('印の行：上の段（予定）を読んだタブを「予定：〜」で出す', JSON.stringify(k) === JSON.stringify(['予定：受注', '予定：MRP', '予定：月初', '予定：受注', '予定：MRP', '予定：受注', '予定：受注']), k);
    check('パック数（予定）：受注 → MRP → 月初（0 の日は 0）', JSON.stringify(await rowOf(page, 'shipqty-plan-pack')) === JSON.stringify(['100', '200', '400', '0', '300', '130', '140', '1,270']), await rowOf(page, 'shipqty-plan-pack'));
    const actPack = await rowOf(page, 'shipqty-actual-pack');
    check('パック数（実績）：実績タブ。出荷日が今日（12/11）の列は、今入っている 5 に「入力中」', JSON.stringify(actPack.slice(0, 6)) === JSON.stringify(['110', '210', '390', '0', '310', '120']) &&
      actPack[6] === '5 入力中', actPack);
    check('パック数（実績）の合計：入力中の列は足さず、6日分＋「（6日分）」', actPack[7] === '1,140 （6日分）', actPack[7]);
    const planTotal = await rawOf(page, 'shipqty-plan-total');
    check('合計点数（予定）＝パック＋袋＋バラ', JSON.stringify(planTotal) === JSON.stringify([170, 310, 560, 0, 330, 163, 174]), planTotal);
    const actTotal = await rawOf(page, 'shipqty-actual-total');
    check('合計点数（実績）：12/11 は入っている 5', JSON.stringify(actTotal) === JSON.stringify([187, 331, 541, 0, 346, 154, 5]), actTotal);
    check('合計点数（実績）の合計は 12/11 を足さない（6日分）', (await rowOf(page, 'shipqty-actual-total'))[7] === '1,559 （6日分）', (await rowOf(page, 'shipqty-actual-total'))[7]);
    const planCs = await rawOf(page, 'shipqty-plan-cs');
    const expPlanCs = [[100, 60, 10], [200, 90, 20], [400, 120, 40], [0, 0, 0], [300, 0, 30], [130, 30, 3], [140, 30, 4]].map((x) => cs(...x));
    check('cs数（予定）＝(合計点数－バラ)÷30＋バラ', planCs.every((v, i) => near(v, expPlanCs[i])), planCs);
    const pend = await page.evaluate(() => {
      const cells = Array.from(document.querySelectorAll('[data-actual^="shipqty-actual-"][data-actual-offset="6"]'));
      const done = document.querySelector('[data-actual="shipqty-actual-pack"][data-actual-offset="5"]');
      return {
        texts: cells.map((el) => el.innerText.replace(/\n/g, ' ').trim()),
        pendingClass: cells.every((el) => el.classList.contains('ship-pending')),
        doneClass: done.classList.contains('ship-pending'),
      };
    });
    // 入力中の列の見た目：同じ行の前日の列（入力中でない）と比べる
    const PEND_LOOK = (keys) => page.evaluate((keys) => {
      const alpha = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); const p = m ? m[1].split(',').map(Number) : []; return p.length === 4 ? p[3] : 1; };
      const op = (el) => { let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; };
      return keys.map((k) => {
        const c = document.querySelector('[data-actual="' + k + '"][data-actual-offset="6"]');
        const d = document.querySelector('[data-actual="' + k + '"][data-actual-offset="5"]');
        const n = c.querySelector('.sub-note');
        const cs = getComputedStyle(c), ds = getComputedStyle(d);
        return { key: k, weight: cs.fontWeight, doneWeight: ds.fontWeight,
          inkAlpha: alpha(cs.color) * op(c), doneAlpha: alpha(ds.color) * op(d), noteAlpha: n ? alpha(getComputedStyle(n).color) * op(n) : null,
          bg: cs.backgroundColor, doneBg: ds.backgroundColor, color: cs.color, doneColor: ds.color };
      });
    }, keys);
    const lookOk = (l) => l.weight === '400' && l.inkAlpha <= 0.5 && l.doneAlpha === 1 && l.noteAlpha !== null && l.noteAlpha <= 0.5 && l.bg === l.doneBg;
    const qtyLook = await PEND_LOOK(['shipqty-actual-pack', 'shipqty-actual-bag', 'shipqty-actual-bara', 'shipqty-actual-total', 'shipqty-actual-cs']);
    check('実績の5つの段とも、今日の列は入っている数字＋「入力中」', JSON.stringify(pend.texts) === JSON.stringify(['5 入力中', '0 入力中', '0 入力中', '5 入力中', '0.2 入力中']), pend.texts);
    check('今日の列は ship-pending、前日の列は付かない', pend.pendingClass && !pend.doneClass, pend);
    check('今日の列の数字ははっきり薄い（文字色の濃さ 0.5 以下。前日の列はふつうの濃さ 1）、小さな「入力中」も同じ薄さ', qtyLook.every(lookOk), qtyLook);
    check('太字の行（パック数（実績）〜cs数（実績））でも、今日の列だけ太字にしない（前日の列は太字のまま）', qtyLook.every((l) => l.weight === '400' && l.doneWeight === '700'), qtyLook.map((l) => [l.key, l.weight, l.doneWeight]));
    check('行の背景色は変えない（今日の列と前日の列で同じ。合計点数・cs数は色付きの背景のまま）', qtyLook.every((l) => l.bg === l.doneBg) && qtyLook.slice(3).every((l) => l.bg === 'rgb(243, 234, 212)'), qtyLook.map((l) => [l.key, l.bg, l.doneBg]));
    check('予定の段には「入力中」を付けない・薄くしない', await page.evaluate(() => { const c = document.querySelector('[data-actual="shipqty-plan-pack"][data-actual-offset="6"]'); return !c.innerText.includes('入力中') && !c.classList.contains('ship-pending'); }));

    // パネル2
    const wPlanCs = await rawOf(page, 'shipwork-plan-cs');
    check('cs数（予定）はパネル1の cs数（予定）と同じ', wPlanCs.every((v, i) => near(v, planCs[i])));
    const wPlanSub = await rawOf(page, 'shipwork-plan-sub');
    const planPacks = [100, 200, 400, 0, 300, 130, 140];
    check('標準工数計（予定）＝パック×30秒＋納品書・伝票作成 1h（7章と同じ計算）', wPlanSub.every((v, i) => near(v, sub(planPacks[i]))), wPlanSub);
    const wActSub = await rawOf(page, 'shipwork-actual-sub');
    const actPacks = [110, 210, 390, 0, 310, 120, 5];
    check('標準工数計（実績）：実績の数量で計算（今日の列は入っている 5 個で計算）', wActSub.every((v, i) => near(v, sub(actPacks[i]))), wActSub);
    const wActCsText = await rowOf(page, 'shipwork-actual-cs');
    const wActSubText = await rowOf(page, 'shipwork-actual-sub');
    const wPending = await page.evaluate(() => ['shipwork-actual-cs', 'shipwork-actual-sub'].map((k) => [6, 5].map((o) => document.querySelector('[data-actual="' + k + '"][data-actual-offset="' + o + '"]').classList.contains('ship-pending'))));
    check('cs数（実績）・標準工数計（実績）の今日の列は薄く「入力中」、合計は「（6日分）」', wActCsText[6] === '0.2 入力中' && wActSubText[6] === '1.0 入力中' &&
      JSON.stringify(wPending) === JSON.stringify([[true, false], [true, false]]) && /（6日分）$/.test(wActCsText[7]) && /（6日分）$/.test(wActSubText[7]), [wActCsText, wActSubText, wPending]);
    const workLook = await PEND_LOOK(['shipwork-actual-cs', 'shipwork-actual-sub']);
    check('パネル2の今日の列も同じ薄さで太字にしない（標準工数計（実績）の前日の列は太字のまま・背景は同じ）', workLook.every(lookOk) && workLook[1].doneWeight === '700', workLook);
    check('標準工数計（実績）の合計＝6日分の和', near(Number((await page.evaluate(() => document.querySelector('[data-actual="shipwork-actual-sub"][data-actual-offset="total"]').getAttribute('data-raw')))), actPacks.slice(0, 6).reduce((a, p) => a + sub(p), 0)));

    // パネル3
    const planLabor = await page.evaluate(() => Array.from({ length: 8 }, (_, o) => document.querySelector('[data-shiplabor-total-offset="' + (o === 7 ? 'total' : o) + '"]').innerText.replace(/\n/g, ' ').trim()));
    check('標準労働時間合計（予定）：作業日 12/04〜12/10 のシフト（12/06 は休み）', JSON.stringify(planLabor) === JSON.stringify(['8.0', '8.0', '0.0', '8.0', '8.0', '8.0', '8.0', '48.0']), planLabor);
    const planShort = await page.evaluate(() => Array.from({ length: 7 }, (_, o) => { const c = document.querySelector('[data-shipshortfall-offset="' + o + '"]'); return c.hasAttribute('data-raw') ? Number(c.getAttribute('data-raw')) : null; }));
    check('過不足（予定）＝標準労働時間合計（予定）－標準工数計（予定）', planShort.every((v, i) => near(v, Math.round(([8, 8, 0, 8, 8, 8, 8][i] - sub(planPacks[i])) * 10) / 10)), planShort);
    const hours = await rawOf(page, 'shiplabor-hours');
    const people = await rawOf(page, 'shiplabor-people');
    check('労働時間（実績）：いなべ・部門「出荷」だけ（栽培・配送・出荷・群馬は入れない）。12/06 は 0、12/10 はまだ無いので「－」', JSON.stringify(hours) === JSON.stringify([88.23, 80.1, 0, 90, 70.55, 66, null]), hours);
    check('出勤人数（実績）', JSON.stringify(people) === JSON.stringify([12, 11, 0, 12, 10, 9, null]), people);
    const short = await rawOf(page, 'shiplabor-shortfall');
    const expShort = hours.map((h, i) => (h === null || actPacks[i] === null ? null : Math.round((h - sub(actPacks[i])) * 10) / 10));
    check('過不足（実績）＝労働時間（実績）－標準工数計（実績）、労働時間（実績）が「－」の今日の列は「－」（入力中は付けない）', JSON.stringify(short) === JSON.stringify(expShort) && short[6] === null &&
      (await rowOf(page, 'shiplabor-shortfall'))[6] === '－', [short, expShort]);
    const signs = await page.evaluate(() => [2, 0].map((o) => { const c = document.querySelector('[data-actual="shiplabor-shortfall"][data-actual-offset="' + o + '"]'); return [c.classList.contains('neg'), c.classList.contains('pos')]; }));
    check('過不足（実績）：マイナスは赤（neg）、0 以上は緑（pos）', JSON.stringify(signs) === JSON.stringify([[true, false], [false, true]]), signs);
    const totals = [await rowOf(page, 'shiplabor-hours'), await rowOf(page, 'shiplabor-shortfall')].map((x) => x[7]);
    check('合計の列：まだ無い日を除いた和＋「（6日分）」', totals[0] === '394.9 （6日分）' && /（6日分）$/.test(totals[1]), totals);

    const uniq = Array.from(new Set(salesRequests));
    check('実績の表示でも、タブは1回ずつ', salesRequests.length === uniq.length, salesRequests);

    // 予定に戻す → 今の画面
    await page.click('#modeToggle [data-mode="plan"]');
    await page.waitForFunction(() => document.querySelector('[data-shipqty="パック数"][data-shipqty-offset="0"]') && document.querySelector('[data-shipqty="パック数"][data-shipqty-offset="0"]').textContent !== '－', null, { timeout: 20000 });
    const back = await page.evaluate(() => ({
      url: decodeURIComponent(location.search),
      qtyHeads: Array.from(document.querySelectorAll('#table1shipBody > tr > th.sticky-1')).map((th) => th.textContent.trim()),
      laborHeads: Array.from(document.querySelectorAll('#table3ship > tbody > tr > th.sticky-1')).map((th) => th.textContent.trim()),
      heads: Array.from(document.querySelectorAll('#table1ship thead tr:first-child th')).map((th) => th.textContent.trim()),
      detail: getComputedStyle(document.getElementById('shipQtyDetailRows')).display !== 'none' && getComputedStyle(document.getElementById('shipLaborDetailRows')).display !== 'none',
      actualRows: document.querySelectorAll('#shippingPanels tr.actual-row').length,
      modeClass: document.getElementById('shippingPanels').classList.contains('mode-actual'),
    }));
    check('予定に戻すと今の画面（5行・3行・見出し・詳細・URL）', back.url === '?div=出荷&site=いなべ' && back.detail && back.actualRows === 0 && !back.modeClass &&
      JSON.stringify(back.qtyHeads) === JSON.stringify(['パック数', '袋数', 'バラ数', '合計点数', 'cs数']) &&
      JSON.stringify(back.laborHeads) === JSON.stringify(['標準労働時間合計', '出勤人数', '過不足（標準労働時間－標準工数）']) &&
      JSON.stringify(back.heads) === JSON.stringify(['項目', '単位', '当日', '翌日', '2日後', '3日後', '4日後', '5日後', '6日後', '合計']), back);
    await page.close();
  }

  console.log('=== ③-2 今日の列：労働時間（実績）があるときの過不足（実績）は薄く出し、合計に足さない ===');
  {
    // 作業日 12/10 の日別集計も取り込み済みにする（12/10 の出荷の行 60h・8人）
    const { page } = await setupPage(browser, { summaryExtra: [['2026-12-10', 'いなべ', '出荷', '60.00', '8']] });
    await page.goto(BASE + q('出荷', 'いなべ', 'actual'));
    await waitShipActual(page);
    await page.waitForFunction(() => document.querySelector('[data-actual="shiplabor-hours"][data-actual-offset="6"]').textContent !== '－', null, { timeout: 15000 });
    const short = await rawOf(page, 'shiplabor-shortfall');
    const texts = await rowOf(page, 'shiplabor-shortfall');
    const exp = Math.round((60 - sub(5)) * 10) / 10;
    const cell = await page.evaluate(() => { const c = document.querySelector('[data-actual="shiplabor-shortfall"][data-actual-offset="6"]'); return { pending: c.classList.contains('ship-pending'), neg: c.classList.contains('neg'), pos: c.classList.contains('pos') }; });
    check('過不足（実績）の今日の列＝60h－入力中の数量の標準工数計、薄い色で「入力中」（赤・緑にしない）', near(short[6], exp) && texts[6] === exp.toFixed(1) + ' 入力中' && cell.pending && !cell.neg && !cell.pos, [short[6], texts[6], cell]);
    const sl = await page.evaluate(() => {
      const c = document.querySelector('[data-actual="shiplabor-shortfall"][data-actual-offset="6"]');
      const d = document.querySelector('[data-actual="shiplabor-shortfall"][data-actual-offset="5"]');
      const m = getComputedStyle(c).color.match(/rgba?\(([^)]+)\)/); const p = m[1].split(',').map(Number);
      return { alpha: p.length === 4 ? p[3] : 1, rgb: p.slice(0, 3).join(','), weight: getComputedStyle(c).fontWeight, doneWeight: getComputedStyle(d).fontWeight, bg: getComputedStyle(c).backgroundColor, doneBg: getComputedStyle(d).backgroundColor };
    });
    check('過不足（実績）の「入力中」も同じ薄さ（ふつうの文字色を 0.5 以下の濃さ。赤・緑ではない）・太字にしない・背景は前日の列と同じ', sl.alpha <= 0.5 && sl.rgb === '43,36,32' && sl.weight === '400' && sl.doneWeight === '700' && sl.bg === sl.doneBg, sl);
    const totalRaw = await page.evaluate(() => Number(document.querySelector('[data-actual="shiplabor-shortfall"][data-actual-offset="total"]').getAttribute('data-raw')));
    check('過不足（実績）の合計は今日の列を足さない（6日分）', near(totalRaw, short.slice(0, 6).reduce((a, b) => a + b, 0)) && /（6日分）$/.test(texts[7]), [totalRaw, texts[7]]);
    check('労働時間（実績）は今日の列も普通に出して合計に足す（入力中にしない）', (await rowOf(page, 'shiplabor-hours'))[7] === '454.9' &&
      !(await page.evaluate(() => document.querySelector('[data-actual="shiplabor-hours"][data-actual-offset="6"]').classList.contains('ship-pending'))));
    await page.close();
  }
  {
    // 実績タブの今日（12/11）が全商品空欄 → 「－」のまま（入力中を付けない）
    const { page } = await setupPage(browser, { actualTodayBlank: true });
    await page.goto(BASE + q('出荷', 'いなべ', 'actual'));
    await waitShipActual(page);
    const r = await page.evaluate(() => ['shipqty-actual-pack', 'shipqty-actual-total', 'shipqty-actual-cs', 'shipwork-actual-cs', 'shipwork-actual-sub'].map((k) => {
      const c = document.querySelector('[data-actual="' + k + '"][data-actual-offset="6"]');
      return c.innerText.replace(/\n/g, ' ').trim() + (c.classList.contains('ship-pending') ? '(薄)' : '') + (c.hasAttribute('data-raw') ? '(値)' : '');
    }));
    check('実績タブの今日が空欄なら、実績の段・cs数（実績）・標準工数計（実績）は「－」のまま', r.every((t) => t === '－'), r);
    check('予定の段は今までどおり（印も「予定：受注」）', JSON.stringify((await rowOf(page, 'shipqty-plan-pack')).slice(6)) === JSON.stringify(['140', '1,270']) && (await kinds(page))[6] === '予定：受注');
    await page.close();
  }

  console.log('=== ④基準日が過去なら、出荷日が今日より前の列は全部実績が出る ===');
  {
    const { page } = await setupPage(browser);
    await page.goto(BASE + q('出荷', 'いなべ', 'actual'));
    await waitShipActual(page);
    await page.click('#prevDay'); // 基準日 12/10 → 作業日 12/03〜12/09、出荷日 12/04〜12/10（全部今日より前）
    await page.waitForFunction(() => document.querySelector('#table1ship thead .dcol-shipwork[data-offset="0"]').textContent.trim() === '出荷 12/04' &&
      document.querySelector('[data-actual="shipqty-actual-pack"][data-actual-offset="6"]').textContent.trim() === '120', null, { timeout: 15000 });
    await page.waitForTimeout(300);
    const pack = await rowOf(page, 'shipqty-actual-pack');
    check('入力中の列は無く、合計は7日分（「（◯日分）」が付かない）', JSON.stringify(pack) === JSON.stringify(['85', '110', '210', '390', '0', '310', '120', '1,225']) &&
      (await page.evaluate(() => document.querySelectorAll('#shippingPanels td.ship-pending').length)) === 0, pack);
    await page.close();
  }

  console.log('=== ⑤配送では実績を押せない・栽培の実績は今までどおり ===');
  {
    const { page } = await setupPage(browser);
    await page.goto(BASE + q('配送', 'いなべ', 'actual'));
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => ({
      disabled: document.querySelector('#modeToggle [data-mode="actual"]').disabled,
      note: document.getElementById('modeDisabledNote').textContent,
      noteShown: getComputedStyle(document.getElementById('modeDisabledNote')).display !== 'none',
      url: decodeURIComponent(location.search),
    }));
    check('配送では押せない・理由は「実績は今は栽培・出荷だけです」', r.disabled && r.noteShown && r.note === '実績は今は栽培・出荷だけです' && !r.url.includes('mode='), r);
    await page.close();
  }

  console.log('=== ⑥スマホの幅（390px）でも表がくずれない ===');
  {
    const { page } = await setupPage(browser, { width: 390 });
    await page.goto(BASE + q('出荷', 'いなべ', 'actual'));
    await waitShipActual(page);
    const r = await page.evaluate(() => {
      const tables = ['table1ship', 'table2ship', 'table3ship'].map((id) => {
        const t = document.getElementById(id);
        const cols = Array.from(t.querySelectorAll('tbody tr')).map((tr) => tr.children.length);
        const scroller = t.closest('.table-scroll');
        return { id, sameCols: cols.every((c) => c === 10), scrollable: scroller.scrollWidth > scroller.clientWidth };
      });
      return { tables, pageOverflow: document.documentElement.scrollWidth > window.innerWidth + 1 };
    });
    check('3つの表とも、どの行も10列（見出し2＋7日＋合計）で、表の中で横にずらせる', r.tables.every((t) => t.sameCols && t.scrollable), r.tables);
    check('ページ自体は横にはみ出さない', !r.pageOverflow);
    await page.close();
  }

  await browser.close();
  console.log(allOk ? 'すべてOK' : 'NGあり');
  console.log('DONE');
  process.exit(allOk ? 0 : 1);
})();
