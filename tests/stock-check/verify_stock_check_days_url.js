// 在庫の検証画面（dashboard/stock-check.html）の「days=7／14／30 のブックマーク」の検証。
// 例：stock-check.html?site=inabe&kind=day&unit=kg&days=7 で開くと、在庫の入力がある最新の日までの7日間になる。
// 実際のスプレッドシートには触れず、page.route() でCSVを実際のシートの形にモックする（今日は 2026-11-11 に固定）。
// いなべ 11/3〜11/10 は verify_stock_check_keep_selection.js と同じく、2026-11-11 に今のシートから読んだ値を差し替えで入れる
// （いなべの在庫の入力がある最新の日は 11/10。群馬・南丹は fixtures.js のとおり 11/2）。
// 確かめること：
//  ① days=7 で開くと いなべ・日・kg・7日・11/4〜11/10（最新の日まで）。URL は days=7 のまま（from・to は書かない）
//  ② その画面でリロードしても同じ表示（一覧の数字も同じ）
//  ③ 開始日を自分で変えると URL は from・to になり、リロードしても変えた日付のまま。終了日を最新でない日にしたときも from・to
//  ④ days=14・days=30 は その日数（月をまたいでもよい）。days が おかしな値（10・abc）のときは今までどおり30日
//  ⑤ from・to と days の両方があるときは from・to を優先する
//  ⑥ 群馬（最新の日 11/2）の days=7 は 10/27〜11/2。リロードしても同じ
//  ⑦ 週・月・すべて（南丹・群馬）は今までどおり：start・end が残り、days は書かない（付いていても無視）。何も付けないと南丹・すべて
// 実行：dashboard フォルダを 8812 番で配信してから
//       node tests/stock-check/verify_stock_check_days_url.js
const { chromium } = require('playwright');
const H = require('./helpers');
const { check } = H;

const INABE_NOV = {
  '2026-11-03': [248.4, 903, 2081, null, null],
  '2026-11-04': [925.7, 901, 2469, null, null],
  '2026-11-05': [700.1, 781, 2431, null, null],
  '2026-11-06': [1321, 688, 1736, null, null],
  '2026-11-07': [309.6, 750, 1986, null, null],
  '2026-11-08': [0, 652, 2638, null, null],
  '2026-11-09': [1373.9, 598, 1861, null, null],
  '2026-11-10': [190, 750, 2169, null, null],
};
const view = page => page.evaluate(() => {
  const a = id => { const b = document.querySelector('#' + id + ' button.active'); return b ? b.textContent : null; };
  const v = id => { const e = document.getElementById(id); return e ? e.value : null; };
  const shown = id => { const e = document.getElementById(id); return !!e && e.style.display !== 'none'; };
  const rows = Array.from(document.querySelectorAll('#tableWrap tbody tr'));
  return {
    site: a('siteSeg'), kind: a('kindSeg'), unit: a('unitSeg'), span: a('spanSeg'), tab: a('viewTabs'),
    from: v('dayFrom'), to: v('dayTo'), start: shown('startMonthPair') ? v('startMonth') : null, end: shown('endMonthPair') ? v('endMonth') : null,
    first: rows.length ? rows[0].getAttribute('data-id') : null, last: rows.length ? rows[rows.length - 1].getAttribute('data-id') : null, n: rows.length,
    q: Object.fromEntries(new URLSearchParams(location.search)),
  };
});
const rowsText = page => page.evaluate(() => Array.from(document.querySelectorAll('#tableWrap tbody tr')).map(tr => Array.from(tr.children).map(td => td.textContent.trim()).join('|')));
const waitRows = (page, first, last) => page.waitForFunction(([a, b]) => {
  const r = document.querySelectorAll('#tableWrap tbody tr');
  return r.length && r[0].getAttribute('data-id') === a && r[r.length - 1].getAttribute('data-id') === b;
}, [first, last]);
const waitTable = page => page.waitForSelector('#tableWrap table.grid', { state: 'attached' }); // ギャップの内訳タブでは隠れているので、あるかだけを待つ
async function setDate(page, id, v) {
  await page.fill('#' + id, v);
  await page.evaluate(id => document.getElementById(id).dispatchEvent(new Event('change')), id);
}
const noDates = q => q.from === undefined && q.to === undefined;
const SHOT = process.env.STOCK_CHECK_SHOT; // 指定したときだけ、①の画面を保存する（例：C:/tmp/days7.png）

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await H.fixTodayTo(page, 2026, 10, 11);
  await H.installMocks(page, { overrides: { 'いなべ': INABE_NOV } });
  const go = async (q, first, last) => { await page.goto(H.BASE_URL + q); if (first) await waitRows(page, first, last); else await waitTable(page); return view(page); };

  // ① days=7
  let v = await go('?site=inabe&kind=day&unit=kg&days=7', 'D:2026-11-04', 'D:2026-11-10');
  check('① days=7：いなべ・日・kg・「7日」・11/4〜11/10（最新の日 11/10 まで）', v.site === 'いなべ' && v.kind === '日' && v.unit === 'kg' && v.span === '7日' && v.from === '2026-11-04' && v.to === '2026-11-10' && v.n === 7, v);
  check('① URL は days=7 のまま（from・to は書かない）', v.q.days === '7' && noDates(v.q) && v.q.site === 'inabe' && v.q.kind === 'day' && v.q.unit === 'kg', v.q);
  if (SHOT) await page.screenshot({ path: SHOT, fullPage: false });
  const before = await rowsText(page);

  // ② リロード
  await page.reload();
  await waitRows(page, 'D:2026-11-04', 'D:2026-11-10');
  v = await view(page);
  check('② リロードしても いなべ・日・kg・「7日」・11/4〜11/10、URL は days=7', v.site === 'いなべ' && v.kind === '日' && v.span === '7日' && v.from === '2026-11-04' && v.to === '2026-11-10' && v.q.days === '7' && noDates(v.q), v);
  check('② 一覧の数字もリロードの前と同じ', JSON.stringify(await rowsText(page)) === JSON.stringify(before));

  // ③ 開始日を自分で変える
  await setDate(page, 'dayFrom', '2026-11-06');
  await waitRows(page, 'D:2026-11-06', 'D:2026-11-10');
  v = await view(page);
  check('③ 開始日を 11/6 にすると URL は from=2026-11-06・to=2026-11-10（days は書かない）', v.q.from === '2026-11-06' && v.q.to === '2026-11-10' && v.q.days === undefined && v.span === null, v.q);
  await page.reload();
  await waitRows(page, 'D:2026-11-06', 'D:2026-11-10');
  v = await view(page);
  check('③ リロードしても 11/6〜11/10 のまま', v.from === '2026-11-06' && v.to === '2026-11-10' && v.q.from === '2026-11-06' && v.q.days === undefined, v);
  // 終了日を最新でない日（11/9）にして「7日」：7日間でも最新の日ではないので from・to
  await setDate(page, 'dayTo', '2026-11-09');
  await waitRows(page, 'D:2026-11-06', 'D:2026-11-09');
  await page.click('#spanSeg button:text-is("7日")');
  await waitRows(page, 'D:2026-11-03', 'D:2026-11-09');
  v = await view(page);
  check('③ 終了日 11/9（最新ではない）で「7日」：URL は from=2026-11-03・to=2026-11-09', v.span === '7日' && v.q.from === '2026-11-03' && v.q.to === '2026-11-09' && v.q.days === undefined, v.q);
  // 終了日を最新の日に戻して「14日」→ days=14
  await setDate(page, 'dayTo', '2026-11-10');
  await page.click('#spanSeg button:text-is("14日")');
  await waitRows(page, 'D:2026-10-28', 'D:2026-11-10');
  v = await view(page);
  check('③ 終了日を最新の日 11/10 にして「14日」：URL は days=14', v.span === '14日' && v.q.days === '14' && noDates(v.q), v.q);

  // ④ days=14・30、おかしな値
  v = await go('?site=inabe&kind=day&unit=kg&days=14', 'D:2026-10-28', 'D:2026-11-10');
  check('④ days=14：10/28〜11/10（月をまたぐ）・「14日」・URL は days=14', v.span === '14日' && v.n === 14 && v.q.days === '14' && noDates(v.q), v);
  v = await go('?site=inabe&kind=day&unit=kg&days=30', 'D:2026-10-12', 'D:2026-11-10');
  check('④ days=30：10/12〜11/10・「30日」・URL は days=30', v.span === '30日' && v.n === 30 && v.q.days === '30', v);
  for (const bad of ['10', 'abc', '7.5', '']) {
    v = await go('?site=inabe&kind=day&unit=kg&days=' + bad, 'D:2026-10-12', 'D:2026-11-10');
    check('④ days=' + (bad || '（空）') + '（おかしな値）は今までどおり30日（10/12〜11/10）', v.span === '30日' && v.from === '2026-10-12' && v.to === '2026-11-10', v);
  }
  v = await go('?site=inabe&kind=day&unit=kg', 'D:2026-10-12', 'D:2026-11-10');
  check('④ days が無いときも今までどおり30日（URL は days=30 になる）', v.span === '30日' && v.q.days === '30', v);

  // ⑤ from・to と days の両方
  v = await go('?site=inabe&kind=day&unit=kg&from=2026-11-08&to=2026-11-10&days=7', 'D:2026-11-08', 'D:2026-11-10');
  check('⑤ from・to と days=7 の両方：from・to を優先（11/8〜11/10）、URL は from・to', v.from === '2026-11-08' && v.to === '2026-11-10' && v.n === 3 && v.q.from === '2026-11-08' && v.q.days === undefined, v);

  // ⑥ 群馬
  v = await go('?site=gunma&kind=day&unit=kg&days=7', 'D:2026-10-27', 'D:2026-11-02');
  check('⑥ 群馬 days=7：最新の日 11/2 までの 10/27〜11/2・URL は days=7', v.site === '群馬' && v.span === '7日' && v.q.days === '7' && v.q.site === 'gunma', v);
  await page.reload();
  await waitRows(page, 'D:2026-10-27', 'D:2026-11-02');
  v = await view(page);
  check('⑥ 群馬：リロードしても 10/27〜11/2・days=7', v.site === '群馬' && v.from === '2026-10-27' && v.to === '2026-11-02' && v.q.days === '7', v);

  // ⑦ 週・月・すべて
  const cases = [
    ['?site=nantan&kind=week&unit=pct&start=2026-10&end=2026-11', '南丹', '週', 'pct'],
    ['?site=gunma&kind=month&unit=kg&start=2026-09&end=2026-10&days=7', '群馬', '月', 'kg'],
    ['?site=nantan&kind=both&unit=kg&start=2026-08&end=2026-09&tab=gap', '南丹', 'すべて', 'kg'],
  ];
  for (const [q, site, kind, unit] of cases) {
    await go(q);
    const v1 = await view(page);
    await page.reload(); await waitTable(page);
    const v2 = await view(page);
    const p = Object.fromEntries(new URLSearchParams(q));
    check('⑦ ' + site + '・' + kind + '：開いた表示とリロード後が同じ・start/end が残り、days は書かない',
      v1.site === site && v1.kind === kind && v1.q.unit === unit && v1.start === p.start && v1.end === p.end && v1.q.days === undefined && JSON.stringify(v1) === JSON.stringify(v2) && (p.tab ? v2.q.tab === 'gap' : v2.q.tab === undefined), [v1, v2]);
  }
  v = await go('');
  check('⑦ 何も付けないと 南丹・すべて・%（days は書かない）', v.site === '南丹' && v.kind === 'すべて' && v.unit === '%' && v.q.days === undefined && v.start === '2026-09' && v.end === '2026-11', v);

  await browser.close();
  H.finish();
})().catch(e => { console.error(e); process.exit(1); });
