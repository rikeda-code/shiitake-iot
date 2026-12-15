// 椎茸 日々の過不足確認シート（shiitake-shipment-plan.html）パネル1の「出荷量：受注／MRP修正」の切り替えの検証。
// MRP修正にすると、受注計画の入力の有無にかかわらず毎日 修正計画（販売予実抽出シートの月タブ）の値を出し、
// 秀・優は「－」。URL に ship=mrp が付き、リロードしても MRP修正 のまま。受注に戻すと元の表示に戻る。
// モックは verify_shipment_plan_revised_plan_fallback.js と同じ（群馬、今日＝2026-10-28）。
// 実行：python3 -m http.server 8812 --directory dashboard を起動してから
//       node tests/shipment-plan/verify_shipment_plan_ship_source_toggle.js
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
function addDays(d, n) { const r = new Date(d); r.setDate(r.getDate() + n); return r; }

const SALES_SHEET_ID = '18zyC0JwVyaW3i18LQdvHQeDpEcfzM8iolhclgNocrnM';
const SALES_INDEX_GID = '538861653'; // 「シート判別」タブ
const SALES_RAW_SHEET_ID = '17DD5aRxc9bv8uZzEfnK_Q9IGOvQVH4ieJU1c-qu7dOc';
const GUNMA_ORDER_GID = '1218802781'; // 「群馬_受注」タブ
const OCT_MONTH_GID = '222222221';
const NOV_MONTH_GID = '222222222';
const PAGE_URL = 'http://localhost:8812/shiitake-shipment-plan.html';
// 基準日の既定が「明日」になったため、このテストでは今までどおり基準日＝今日（fixTodayTo で決めた日）で開く
// （URL の base= で基準日を指定する。実績日の既定（前日）は変わらない）
function withBaseToday(url, y, m, d) { const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`; return url + (url.includes('?') ? '&' : '?') + 'base=' + iso; }

const results = [];
function check(name, ok, detail) { results.push({ name, ok }); console.log(`${ok ? 'OK  ' : 'NG  '} ${name}${ok ? '' : '  → ' + JSON.stringify(detail)}`); }

function buildSalesIndexCsv(baseline) {
  const octKey = baseline.getFullYear() + '.' + (baseline.getMonth() + 1);
  const nextMonth = new Date(baseline.getFullYear(), baseline.getMonth() + 1, 1);
  const novKey = nextMonth.getFullYear() + '.' + (nextMonth.getMonth() + 1);
  return toCsvText([
    ['年月', 'URL'],
    [octKey, 'https://docs.google.com/spreadsheets/d/' + SALES_SHEET_ID + '/edit#gid=' + OCT_MONTH_GID],
    [novKey, 'https://docs.google.com/spreadsheets/d/' + SALES_SHEET_ID + '/edit#gid=' + NOV_MONTH_GID],
  ]);
}
// 月シート。修正計画=S〜V列(18〜21)・受注計画=W〜Z列(22〜25)に、群馬は+28列。
// valuesByDay={ day: { revised: [M,L,2L,袋], order: [M,L,2L,袋] } }（無い側は空欄）
function buildMonthCsv(maxDay, valuesByDay, colOffset) {
  const rows = salesPlanMonthRows(maxDay);
  Object.keys(valuesByDay).forEach(dayStr => {
    const idx = (Number(dayStr) + 3) - 1;
    const v = valuesByDay[dayStr];
    (v.revised || []).forEach((x, i) => { rows[idx][18 + colOffset + i] = x; });
    (v.order || []).forEach((x, i) => { rows[idx][22 + colOffset + i] = x; });
  });
  return toCsvText(rows);
}
// 群馬_受注（販売抽出シート(商品別)）：B列="重量"・E列=grade・F列=サイズ。日付はG列以降
function buildGunmaRawOrderCsv(dates, syuVal, yuuVal) {
  const header = new Array(6).fill('').concat(dates.map(d => dstr(d.getFullYear(), d.getMonth() + 1, d.getDate())));
  const rows = [header];
  function row(grade, size, val) {
    const cells = new Array(6).fill('');
    cells[1] = '重量'; cells[4] = grade; cells[5] = size;
    dates.forEach(() => cells.push(val));
    rows.push(cells);
  }
  row('秀', 'L', syuVal);
  row('優', 'L', yuuVal);
  return toCsvText(rows);
}

const baseline = new Date(2026, 9, 28);

// 群馬：10/28〜11/1（月シートは10月・11月）
const GUNMA_OCT = {
  28: { revised: [1, 2, 3, 4], order: [15, 25, 8, 5] },
  29: { revised: [11, 22, 33, 44] },
  30: { revised: [7, 8, 9, 10], order: [12, '', '', ''] },
  31: { revised: [7, 8, 9, 10], order: [0, 0, 0, 0] },
};
const GUNMA_NOV = {}; // 11/1は両方空欄
// いなべ：10/29がW〜Z空欄・S〜V入力
const INABE_OCT = {
  28: { revised: [1, 2, 3, 4], order: [15, 25, 8, 5] },
  29: { revised: [11, 22, 33, 44] },
};

async function setupPage(browser, query, octValues, novValues, colOffset) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await fixTodayTo(page, 2026, 9, 28);
  page.on('pageerror', e => check('ページでエラーが出ない', false, e.message));
  await page.route('**/export**', async route => {
    const url = decodeURIComponent(route.request().url());
    let body = '﻿\r\n';
    if (url.includes(SALES_SHEET_ID) && url.includes('gid=' + SALES_INDEX_GID)) body = buildSalesIndexCsv(baseline);
    else if (url.includes(SALES_SHEET_ID) && url.includes('gid=' + OCT_MONTH_GID)) body = buildMonthCsv(31, octValues, colOffset);
    else if (url.includes(SALES_SHEET_ID) && url.includes('gid=' + NOV_MONTH_GID)) body = buildMonthCsv(30, novValues, colOffset);
    else if (url.includes(SALES_RAW_SHEET_ID) && url.includes('gid=' + GUNMA_ORDER_GID)) {
      const dates = []; for (let i = 0; i <= 8; i++) dates.push(addDays(baseline, i));
      body = buildGunmaRawOrderCsv(dates, 6, 4);
    }
    await route.fulfill({ status: 200, contentType: 'text/csv; charset=utf-8', body });
  });
  await page.goto(withBaseToday(PAGE_URL + query, 2026, 9, 28));
  await page.waitForSelector('#table1');
  return page;
}

async function shipment(page, size, offset) {
  return page.evaluate(([s, o]) => {
    const el = document.querySelector('[data-shipment="' + s + '"][data-shipment-offset="' + o + '"]');
    return el ? el.textContent.trim() : null;
  }, [size, offset]);
}
async function waitShipment(page) {
  // 当日（10/28）のMが「－」以外になるまで待つ（描画完了の目印）
  for (let i = 0; i < 40; i++) {
    const v = await shipment(page, 'M', 0);
    if (v && v !== '－' && v !== '−') { await page.waitForTimeout(400); return; }
    await page.waitForTimeout(150);
  }
}
const DASH = /^[－−-]$/;
function isDash(v) { return v !== null && DASH.test(v); }

(async () => {
  const browser = await chromium.launch();

  const row = async (page, offset) => [await shipment(page, 'M', offset), await shipment(page, 'L', offset), await shipment(page, '2L', offset), await shipment(page, '袋', offset), await shipment(page, '秀', offset), await shipment(page, '優', offset)];
  const waitFor = async (page, offset, want) => { for (let i = 0; i < 40; i++) { if ((await shipment(page, 'M', offset)) === want) { await page.waitForTimeout(300); return; } await page.waitForTimeout(150); } };

  console.log('=== ①群馬：受注（既定）→ MRP修正 → 受注 ===');
  {
    const page = await setupPage(browser, '?site=' + encodeURIComponent('群馬'), GUNMA_OCT, GUNMA_NOV, 28);
    await waitShipment(page);
    const active0 = await page.$eval('#shipSourceToggle button.active', b => b.textContent.trim());
    check('既定は「受注」', active0 === '受注', active0);
    const d28 = await row(page, 0);
    check('受注：10/28 受注計画の値・秀優あり', JSON.stringify(d28) === JSON.stringify(['15.0', '25.0', '8.0', '5.0', '6.0', '4.0']), d28);

    await page.click('#shipSourceToggle button[data-ship-source="revised"]');
    await waitFor(page, 0, '1.0');
    const m28 = await row(page, 0), m30 = await row(page, 2), m31 = await row(page, 3);
    check('MRP修正：10/28 修正計画の値（1.0/2.0/3.0/4.0）、秀・優は「－」', JSON.stringify(m28.slice(0, 4)) === JSON.stringify(['1.0', '2.0', '3.0', '4.0']) && isDash(m28[4]) && isDash(m28[5]), m28);
    check('MRP修正：10/30（受注はMだけ入力）も修正計画（7.0/8.0/9.0/10.0）', JSON.stringify(m30.slice(0, 4)) === JSON.stringify(['7.0', '8.0', '9.0', '10.0']), m30);
    check('MRP修正：10/31（受注は0）も修正計画', JSON.stringify(m31.slice(0, 4)) === JSON.stringify(['7.0', '8.0', '9.0', '10.0']), m31);
    await page.waitForTimeout(200);
    const url = decodeURIComponent(page.url());
    check('URL に ship=mrp が付く', /[?&]ship=mrp/.test(url), url);
    // 見出しの説明は受注のときと同じ文のまま（長くすると見出しが2行になるため）。
    // 秀・優が「－」になることは、MRP修正のボタンの title（マウスを当てたときの説明）に出す
    const note = await page.$eval('#planRangeNote', e => e.textContent);
    check('MRP修正でも見出しの説明は「単位：kg　/　基準日〜18日後の出荷予定」のまま', note === '単位：kg　/　基準日〜18日後の出荷予定', note);
    const revisedTitle = await page.$eval('#shipSourceToggle button[data-ship-source="revised"]', b => b.title);
    check('MRP修正のボタンの title に「秀・優は「－」になります」と出る', revisedTitle === 'MRP修正（販売予実抽出シートの修正計画）で見る。秀・優は「－」になります', revisedTitle);

    await page.reload();
    await waitFor(page, 0, '1.0');
    const activeR = await page.$eval('#shipSourceToggle button.active', b => b.textContent.trim());
    const r28 = await row(page, 0);
    check('リロード後も MRP修正 のまま', activeR === 'MRP修正' && r28[0] === '1.0', [activeR, r28]);

    await page.click('#shipSourceToggle button[data-ship-source="order"]');
    await waitFor(page, 0, '15.0');
    const b28 = await row(page, 0);
    check('受注に戻すと 10/28 受注計画の値・秀優あり', JSON.stringify(b28) === JSON.stringify(['15.0', '25.0', '8.0', '5.0', '6.0', '4.0']), b28);
    await page.waitForTimeout(200);
    check('受注に戻すと URL から ship が消える', !/[?&]ship=/.test(page.url()), page.url());
    await page.close();
  }
  console.log('=== ②右へスクロールした状態で 受注 → MRP修正 → 受注 と切り替えても横の位置は変わらない。基準日を変えたら左端に戻る ===');
  {
    const page = await setupPage(browser, '?site=' + encodeURIComponent('群馬'), GUNMA_OCT, GUNMA_NOV, 28);
    await waitShipment(page);
    await page.evaluate(() => { document.getElementById('harvestDetailSection').open = true; document.getElementById('stockDetailSection').open = true; });
    // 5つの表（在庫・出荷予定、収穫予測とその詳細、在庫予測とその詳細）の横の位置と、共通の位置
    const lefts = () => page.evaluate(() => ({
      shared: Math.round(window.__test.getSharedScrollLeft()),
      tables: ['table1', 'table2', 'table2detail', 'table3', 'table3detail'].map(id => Math.round(document.getElementById(id).parentNode.scrollLeft)),
    }));
    const same = (r, x) => r.shared === x && r.tables.every(v => v === x);
    // 横スクロールのバーのつまみをドラッグして右へ動かす（人が動かすのと同じ操作）
    const thumb = await page.locator('#hscrollThumb').boundingBox();
    await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
    await page.mouse.down();
    await page.mouse.move(thumb.x + thumb.width / 2 + 200, thumb.y + thumb.height / 2, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    const r0 = await lefts();
    const x = r0.shared;
    check('つまみのドラッグで右へスクロールした（5つの表が同じ位置）', x > 100 && same(r0, x), r0);

    await page.click('#shipSourceToggle button[data-ship-source="revised"]');
    await waitFor(page, 0, '1.0');
    const r1 = await lefts();
    check('MRP修正に切り替えても横の位置はそのまま（5つの表とも）', same(r1, x), [x, r1]);
    check('MRP修正の値で描き直されている（10/28 M＝1.0）', (await shipment(page, 'M', 0)) === '1.0');
    await page.waitForTimeout(200);
    check('URL に ship=mrp が付く（今までどおり）', /[?&]ship=mrp/.test(decodeURIComponent(page.url())), page.url());

    await page.click('#shipSourceToggle button[data-ship-source="order"]');
    await waitFor(page, 0, '15.0');
    const r2 = await lefts();
    check('受注に戻しても横の位置はそのまま（5つの表とも）', same(r2, x), [x, r2]);
    await page.waitForTimeout(200);
    check('受注に戻すと URL から ship が消える（今までどおり）', !/[?&]ship=/.test(page.url()), page.url());

    // 基準日を変えたら左端に戻す動きは残す（› ボタン・日付の入力欄）
    await page.click('#nextDay');
    await page.waitForTimeout(300);
    check('基準日を › で変えると左端に戻る', same(await lefts(), 0), await lefts());
    await page.evaluate(() => window.__test.setSharedScrollLeft(300));
    check('（もう一度右へ動かす）', (await lefts()).shared === 300);
    await page.fill('#refDateInput', '2026-10-27');
    await page.dispatchEvent('#refDateInput', 'change');
    await page.waitForTimeout(300);
    check('基準日を日付の入力欄で変えると左端に戻る', same(await lefts(), 0), await lefts());
    await page.close();
  }
  console.log('=== ③受注 → MRP修正 → 受注・拠点の切り替えで、在庫・出荷予定パネルの見出しの高さと表の位置が変わらない（いつも1行） ===');
  // 1000px：このテストの環境（ヘッドレスの Chromium）では、以前の長い説明の文だと MRP修正 のときだけ2行になっていた幅
  for (const width of [1280, 1000]) {
    const page = await setupPage(browser, '?site=' + encodeURIComponent('群馬'), GUNMA_OCT, GUNMA_NOV, 28);
    await page.setViewportSize({ width, height: 900 });
    await waitShipment(page);
    // 見出し（.panel-head）の高さ、表（table1）の上の位置（ページの上から）、説明の文の行数
    const measure = () => page.evaluate(() => {
      const head = document.getElementById('planRangeNote').closest('.panel-head');
      const note = document.getElementById('planRangeNote');
      const lh = parseFloat(getComputedStyle(note).lineHeight) || 20;
      const btn = document.querySelector('#shipSourceToggle button');
      return {
        headH: Math.round(head.getBoundingClientRect().height * 10) / 10,
        tableTop: Math.round((document.getElementById('table1').getBoundingClientRect().top + window.scrollY) * 10) / 10,
        noteLines: Math.round(note.getBoundingClientRect().height / lh),
        // 説明の文とボタンが同じ行にある（縦の位置が重なる）
        sameRow: Math.abs((note.getBoundingClientRect().top + note.getBoundingClientRect().bottom) / 2 - (btn.getBoundingClientRect().top + btn.getBoundingClientRect().bottom) / 2) < 8,
      };
    });
    const m0 = await measure();
    check('幅' + width + 'px：受注のとき、説明の文は1行でボタンと同じ行', m0.noteLines === 1 && m0.sameRow, m0);
    await page.click('#shipSourceToggle button[data-ship-source="revised"]');
    await waitFor(page, 0, '1.0');
    const m1 = await measure();
    check('幅' + width + 'px：MRP修正にしても見出しの高さ・表の上の位置が同じ（説明は1行）', m1.headH === m0.headH && m1.tableTop === m0.tableTop && m1.noteLines === 1 && m1.sameRow, [m0, m1]);
    await page.click('#shipSourceToggle button[data-ship-source="order"]');
    await waitFor(page, 0, '15.0');
    const m2 = await measure();
    check('幅' + width + 'px：受注に戻しても見出しの高さ・表の上の位置が同じ', m2.headH === m0.headH && m2.tableTop === m0.tableTop, [m0, m2]);
    await page.click('#shipSourceToggle button[data-ship-source="revised"]');
    await waitFor(page, 0, '1.0');
    for (const site of ['いなべ', '南丹', '群馬']) {
      await page.click('#siteToggle button[data-site="' + site + '"]');
      await page.waitForTimeout(600);
      const m = await measure();
      check('幅' + width + 'px：MRP修正のまま拠点を' + site + 'に切り替えても見出しの高さ・表の上の位置が同じ', m.headH === m0.headH && m.tableTop === m0.tableTop && m.noteLines === 1, [m0, m]);
    }
    await page.close();
  }
  await browser.close();
  const ng = results.filter(r => !r.ok).length;
  console.log(ng === 0 ? 'すべてOK' : `NGあり（${ng}件）`);
  console.log('DONE');
  process.exit(ng === 0 ? 0 : 1);
})();
