// 在庫の検証画面（dashboard/stock-check.html）の「kg の数字は整数で表示し、比率は小数のまま」の検証。
// 実際のスプレッドシートには触れず、page.route() でCSVを実際のシートの形にモックする（今日は 2026-11-11 に固定）。
// いなべ 11/3〜11/10 は verify_stock_check_cell_sum.js と同じく、2026-11-11 に今のシートから読んだ値を差し替えで入れる。
// 確かめること：
//  ① 表示の関数：kg は整数・3桁区切り。表示が 0 になる値（±0.3）は「0」で、符号（＋／−）も色も付けない。
//     0.5 以上は符号・色が付く。値なしは「－」。率（pct）は小数1桁のまま、率の色（clsRate）は今までどおり
//  ② 表：調整を入れて「調整後の差」を +0.3・−0.3 にした日は「0」で、符号も色（pos/neg）も付かない。
//     調整合計（+0.3 など）も「0」で符号なし。計算（丸める前の値 data-raw）は小数のまま
//  ③ 比率は小数のまま：率（前）・率（後）は「−0.2%」のように小数1桁＋%、率だけ選んだ集計も小数1桁＋%。kg の集計は整数
//  ④ グラフ：差のグラフ（kg）・日別のグラフ・ギャップのグラフ（kg）の値は整数、目盛りは整数（precision 0）。% のグラフは小数のまま
//  ⑤ ギャップの内訳：表・カードの kg は整数、水分の減少率（%）・規格別の % は小数のまま
// 実行：dashboard フォルダを 8812 番で配信してから
//       node tests/stock-check/verify_stock_check_int_display.js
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
const Q_INABE = '?site=inabe&kind=day&unit=kg&from=2026-11-08&to=2026-11-10';
const D8 = 'D:2026-11-08', D9 = 'D:2026-11-09', D10 = 'D:2026-11-10';
// 列：0 期間 1 開始在庫 2 出荷 3 収穫 4 移動 5 廃棄+規格外 6 あるべき在庫 7 実際の在庫 8 調整前の差 9 調整合計 10 調整後の差
//     11 率（前） 12 率（後） 13 累計（前） 14 累計（後） 15 要確認
const cellOf = (page, id, i) => page.evaluate(([id, i]) => {
  const td = document.querySelector(`#tableWrap tbody tr[data-id="${id}"] > td:nth-child(${i + 1})`);
  return td ? { text: td.textContent.trim(), pos: td.classList.contains('pos'), neg: td.classList.contains('neg'), raw: td.getAttribute('data-raw') } : null;
}, [id, i]);
const waitRows = (page, first, last) => page.waitForFunction(([a, b]) => {
  const r = document.querySelectorAll('#tableWrap tbody tr');
  return r.length && r[0].getAttribute('data-id') === a && r[r.length - 1].getAttribute('data-id') === b;
}, [first, last]);
const isInt = v => v == null || Number.isInteger(v);

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await H.fixTodayTo(page, 2026, 10, 11);
  await H.installMocks(page, { overrides: { 'いなべ': INABE_NOV } });
  await page.goto(H.BASE_URL + Q_INABE);
  await waitRows(page, D8, D10);

  // ① 表示の関数
  const f = await page.evaluate(() => {
    const S = window.__stockCheck;
    return {
      fmt: [S.fmt(1234.56), S.fmt(0.3), S.fmt(-0.3), S.fmt(null), S.fmt(17708, 0)],
      signed: [S.signed(0.3), S.signed(-0.3), S.signed(0.49), S.signed(-0.49), S.signed(0.5), S.signed(-0.7), S.signed(-2332.5), S.signed(1332.4), S.signed(null)],
      cls: [S.cls(0.3), S.cls(-0.3), S.cls(-0.49), S.cls(0.5), S.cls(-0.7), S.cls(null)],
      pct: [S.pct(-0.0132), S.pct(0.004), S.pct(-0.0002), S.pct(null)],
      clsRate: [S.clsRate(-0.013), S.clsRate(-0.06), S.clsRate(0.06)],
    };
  });
  check('① fmt：kg は整数・3桁区切り（1234.56 → 1,235、±0.3 → 0、値なし → －）', JSON.stringify(f.fmt) === JSON.stringify(['1,235', '0', '0', '－', '17,708']), f.fmt);
  check('① signed：表示が 0 になる値（±0.3・±0.49）は「0」で符号なし。+0.5 → +1、−0.7 → −1、−2,332.5 → −2,333、+1,332.4 → +1,332',
    JSON.stringify(f.signed) === JSON.stringify(['0', '0', '0', '0', '+1', '−1', '−2,333', '+1,332', '－']), f.signed);
  check('① cls：表示が 0 になる値（±0.3・−0.49）は色なし。+0.5 は pos、−0.7 は neg', JSON.stringify(f.cls) === JSON.stringify(['', '', '', 'pos', 'neg', '']), f.cls);
  check('① pct（率）は小数1桁のまま（−1.3%・+0.4%・0.0%・－）', JSON.stringify(f.pct) === JSON.stringify(['−1.3%', '+0.4%', '0.0%', '－']), f.pct);
  check('① 率の色（clsRate）は今までどおり（|率| 0.05 未満は色なし）', JSON.stringify(f.clsRate) === JSON.stringify(['', 'neg', 'pos']), f.clsRate);

  // ② 表：調整後の差が +0.3・−0.3 になる調整を入れる
  const db = await page.evaluate(() => {
    const S = window.__stockCheck, st = S.getState();
    return ['2026-11-08', '2026-11-09', '2026-11-10'].map(d => S.computeCycle('いなべ', st.data['いなべ'], d, d, st.moves, [], null).diffBefore);
  });
  // 調整は「あるべき在庫」に足すので、調整後の差 ＝ 調整前の差 − 調整（verify_stock_check_daily.js ⑧ と同じ）
  const adj = [db[0] - 0.3, db[1] + 0.3, 0.3];
  await page.evaluate(adj => window.__stockCheck.setAdjustments([['2026-11-08', adj[0]], ['2026-11-09', adj[1]], ['2026-11-10', adj[2]]].map(([d, kg], i) => ({ id: 'z' + i, date: d, site: 'いなべ', kg, category: 'その他', reason: 'テスト', deleted: false }))), adj);
  await waitRows(page, D8, D10);
  const a8 = await cellOf(page, D8, 10), a9 = await cellOf(page, D9, 10), j10 = await cellOf(page, D10, 9);
  check('② 調整後の差 +0.3（11/8）：表示「0」、符号なし・色なし', a8 && a8.text === '0' && !a8.pos && !a8.neg, a8);
  check('② 調整後の差 −0.3（11/9）：表示「0」、符号なし・色なし', a9 && a9.text === '0' && !a9.pos && !a9.neg, a9);
  check('② 計算は小数のまま（data-raw が 0.3・−0.3）', a8 && Math.abs(Number(a8.raw) - 0.3) < 1e-9 && a9 && Math.abs(Number(a9.raw) + 0.3) < 1e-9, [a8 && a8.raw, a9 && a9.raw]);
  check('② 調整合計 +0.3（11/10）：表示「0」で符号なし', j10 && j10.text === '0', j10);
  const b10 = await cellOf(page, D10, 8);
  check('② 0 でない差は整数で符号・色が付く（11/10 調整前の差 −252、neg）', b10 && b10.text === '−252' && b10.neg, b10);
  await page.evaluate(() => window.__stockCheck.setAdjustments([]));
  await waitRows(page, D8, D10);

  // ③ 比率は小数のまま
  const rates = await page.evaluate(() => Array.from(document.querySelectorAll('#tableWrap tbody tr')).map(tr => [tr.children[11].textContent.trim(), tr.children[12].textContent.trim()]));
  check('③ 率（前）・率（後）は小数1桁＋%（' + rates.map(r => r[0]).join(' / ') + '）', rates.length === 3 && rates.every(r => r.every(t => /^[+−]?\d+\.\d%$/.test(t))), rates);
  const r9 = await cellOf(page, D9, 11);
  check('③ 11/9 の率（前）は −0.2%（差 −1.1 ÷ 収穫 598。率は丸めない）', r9 && r9.text === '−0.2%', r9);
  const kgCells = await page.evaluate(() => Array.from(document.querySelectorAll('#tableWrap tbody td.selectable-cell[data-unit="kg"]')).map(td => td.textContent.trim()));
  check('③ kg のセルはすべて整数（小数点が無い）', kgCells.length > 0 && kgCells.every(t => t === '－' || /^[+−]?[\d,]+$/.test(t)), kgCells);
  // 集計：率だけ → 小数1桁＋%、kg だけ → 整数
  await page.evaluate(() => window.scrollTo(0, 0));
  const pt = async (sel) => page.evaluate(sel => { const el = document.querySelector(sel); el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
  const tdSel = (id, i) => `#tableWrap tbody tr[data-id="${id}"] > td:nth-child(${i + 1})`;
  async function drag(a, b) {
    const p1 = await pt(tdSel(a[0], a[1]));
    const p2 = await page.evaluate(sel => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, tdSel(b[0], b[1]));
    await page.mouse.move(p1.x, p1.y); await page.mouse.down(); await page.mouse.move(p2.x, p2.y, { steps: 5 }); await page.mouse.up();
  }
  const bar = () => page.evaluate(() => ['aggSum', 'aggAvg', 'aggMin', 'aggMax'].map(id => document.getElementById(id).textContent));
  await drag([D8, 11], [D10, 12]);
  const bRate = await bar();
  check('③ 率だけを選んだ集計は小数1桁＋%（' + bRate.join(' / ') + '）', bRate.every(t => /^-?[\d,]+\.\d%$/.test(t)), bRate);
  await drag([D8, 6], [D10, 8]);
  const bKg = await bar();
  check('③ kg だけを選んだ集計は整数（' + bKg.join(' / ') + '）', bKg.every(t => /^-?[\d,]+$/.test(t)), bKg);
  await page.keyboard.press('Escape');

  // ④ グラフ
  const charts = await page.evaluate(() => ['mainChart', 'dailyChart'].map(id => { const c = Chart.getChart(id); return c ? { data: c.data.datasets.map(d => d.data), precision: c.options.scales.y.ticks.precision } : null; }));
  check('④ 差のグラフ（kg）の値は整数、目盛りは整数', charts[0] && charts[0].data.every(a => a.every(isInt)) && charts[0].precision === 0, charts[0]);
  await page.click('#tableWrap tr[data-id="' + D9 + '"] > td:first-child');
  const daily = await page.evaluate(() => { const c = Chart.getChart('dailyChart'); return c ? { data: c.data.datasets.map(d => d.data), precision: c.options.scales.y.ticks.precision } : null; });
  check('④ 日別のグラフの値は整数、目盛りは整数', daily && daily.data.every(a => a.length && a.every(isInt)) && daily.precision === 0, daily);
  await page.click('#unitSeg button:text-is("%")');
  await page.waitForFunction(() => Chart.getChart('mainChart') && Chart.getChart('mainChart').options.scales.y.title.text.indexOf('%') >= 0);
  const pctChart = await page.evaluate(() => Chart.getChart('mainChart').data.datasets[0].data);
  check('④ 差のグラフ（%）は小数のまま（例 ' + pctChart.join(' / ') + '）', pctChart.some(v => v != null && !Number.isInteger(v)), pctChart);

  // ⑤ ギャップの内訳（南丹・月）
  const p2 = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await H.fixTodayTo(p2, 2026, 10, 3);
  await H.installMocks(p2, {});
  await p2.goto(H.BASE_URL + '?site=nantan&kind=month&unit=kg&start=2026-10&end=2026-10&tab=gap');
  await p2.waitForSelector('#gapTableWrap tbody tr');
  const g = await p2.evaluate(() => {
    const oct = Array.from(document.querySelectorAll('#gapTableWrap tbody tr')).map(tr => Array.from(tr.children).map(td => td.textContent.trim())).filter(r => r[0].startsWith('2026年10月'))[0];
    const c = Chart.getChart('gapCycleChart');
    return { oct, cards: document.getElementById('gapCards').textContent, src: Array.from(document.querySelectorAll('#coefGrid .src')).map(e => e.textContent), cyc: c ? { data: c.data.datasets.map(d => d.data), precision: c.options.scales.y.ticks.precision } : null };
  });
  check('⑤ 一覧表の kg（出荷・ギャップ・水分・過積載・残り）は整数、割合は %', g.oct && g.oct.slice(1, 6).every(t => /^[+−]?[\d,]+$/.test(t)) && g.oct.slice(6, 9).every(t => /%$/.test(t)), g.oct);
  check('⑤ カードのギャップは整数（「… kg」に小数点が無い）', /[+−]?[\d,]+ kg/.test(g.cards) && !/\d\.\d+ kg/.test(g.cards), g.cards.slice(0, 200));
  check('⑤ 水分の減少率は小数2桁の %、規格別の % は小数1桁のまま', g.src.length === 3 && g.src.every(t => /累計 −\d+\.\d\d%/.test(t) && /規格別：.*\d+\.\d%/.test(t)), g.src.map(t => t.slice(0, 80)));
  check('⑤ サイクルごとの内訳のグラフ（kg）の値は整数、目盛りは整数', g.cyc && g.cyc.data.every(a => a.every(isInt)) && g.cyc.precision === 0, g.cyc);

  await browser.close();
  H.finish();
})().catch(e => { console.error(e); process.exit(1); });
