// 収穫状況ダッシュボード（dashboard/harvest-v2.html）の「温度分析」のグラフの吹き出し（ツールチップ）の検証。Playwright。
// 確かめること：
//  - 横幅が狭く、同じ線（コンテナ）の隣り合う時刻が同じ位置に重なっても、吹き出しは1本の線につき1行だけ
//  - 出す点は、その線の点のうちカーソルの位置（栽培日数）に一番近い点。見出し「N日H:00」もその点の時刻
//  - 線ごとに1行ずつ出る。並びは温度の高い順、ラベルは「群馬3-1: 22.4℃」の形
//  - サムネイル（週別グループ）・コンテナ指定・拡大画面・保存グラフ（frozen）のどれでも同じ。PC とスマホの幅で確かめ、画面の写しを残す
//  - 変更前と同じ当たり判定（'x' モード）だと、この形のデータで同じ線が2行以上出る（＝テストが問題を再現している）こと
// 温度集計表のモックは本物の「郡馬」タブの形（1行目 A=day B=時間 C〜=「3-1(12/16)L3」の見出し、2行目 = day1 8:00 から1時間ずつ）に合わせた。
// gviz の JSON（headers=1）で返す。時間は timeofday（v=[8,0,0], f="8:00:00"）、day は「day1」の文字。
// 実行：node tests/harvest-v2/verify_harvest_v2_temp_tooltip.js （dashboard の配信はこのテストが自分で行う。ポート 8821）
// 画面の写しは OS の一時フォルダの harvest-v2-temp-tooltip/ に保存する（リポジトリには置かない）
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { chromium } = require('playwright');

const PORT = 8821;
const DASH = path.join(__dirname, '..', '..', 'dashboard');
const SHOT = path.join(os.tmpdir(), 'harvest-v2-temp-tooltip');
const results = [];
function check(name, ok, detail) { results.push(!!ok); console.log(`${ok ? 'OK  ' : 'NG  '} ${name}${ok ? '' : '  → ' + JSON.stringify(detail)}`); }

// ── 温度集計表「郡馬」のモック（gviz JSON） ─────────────────────────────
const DAYS = 60; // 60日 × 24時間 = 1440行
const CONTAINERS = [
  { h: '3-1(12/16)L3', base: 21 },
  { h: '3-2(12/16)L3', base: 18 },
  { h: '5(12/18)L3', base: 15 },
];
function tempAt(base, i) { return +(base + 1.5 * Math.sin(i / 5) + (i % 7) * 0.1).toFixed(1); }
function gunmaTable() {
  const cols = [
    { id: 'A', label: 'day', type: 'string' },
    { id: 'B', label: '時間', type: 'timeofday' },
  ].concat(CONTAINERS.map((c, k) => ({ id: String.fromCharCode(67 + k), label: c.h, type: 'number' })));
  const rows = [];
  for (let i = 0; i < DAYS * 24; i++) {
    const day = Math.floor(i / 24) + 1, hour = (8 + i) % 24;
    rows.push({ c: [{ v: 'day' + day }, { v: [hour, 0, 0], f: `${hour}:00:00` }].concat(CONTAINERS.map(c => ({ v: tempAt(c.base, i) }))) });
  }
  return { cols, rows, parsedNumHeaders: 1 };
}
// 2章のコンテナ（号機別サマリー由来）のうち、温度の突き合わせに使う項目だけ
const CONTAINER_DATA = [
  { siteName: '群馬', name: '3-1(12/16)L3', startDate: '2026/12/16', lot: 'L3', isJisha: false },
  { siteName: '群馬', name: '3-2(12/16)L3', startDate: '2026/12/16', lot: 'L3', isJisha: false },
  { siteName: '群馬', name: '5(12/18)L3', startDate: '2026/12/18', lot: 'L3', isJisha: false },
];

function serve() {
  return http.createServer((req, res) => {
    const p = path.join(DASH, decodeURIComponent(req.url.split('?')[0]));
    if (!p.startsWith(DASH) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  }).listen(PORT);
}

// 吹き出しの中身を、カーソルを置いた位置で読む
async function hoverAndRead(page, canvasSel, getChartJs, xValue) {
  const pos = await page.evaluate(({ canvasSel, getChartJs, xValue }) => {
    const chart = (new Function('return ' + getChartJs))();
    // カーソルを置く位置が画面の中に入るように、グラフを画面の真ん中に寄せる
    document.querySelector(canvasSel).scrollIntoView({ block: 'center', inline: 'center' });
    const r = document.querySelector(canvasSel).getBoundingClientRect();
    const px = chart.scales.x.getPixelForValue(xValue);
    const py = chart.scales.y.getPixelForValue(15);
    // マウスの位置は整数の px に丸めてから置き、その位置をカーソルの位置として期待値を計算する
    // スマホでは画面が横にずれている（visualViewport の offset）ことがあり、マウスの位置はその分を引いて渡す
    const vv = window.visualViewport || { offsetLeft: 0, offsetTop: 0 };
    const x = Math.round(r.left + px), y = Math.round(r.top + py);
    return { x: x - vv.offsetLeft, y: y - vv.offsetTop, px: x - r.left };
  }, { canvasSel, getChartJs, xValue });
  await page.mouse.move(pos.x - 30, pos.y);
  await page.mouse.move(pos.x, pos.y);
  await page.waitForTimeout(150);
  return page.evaluate(({ getChartJs, cursorPx }) => {
    const chart = (new Function('return ' + getChartJs))();
    const tt = chart.tooltip;
    const items = (tt.dataPoints || []).map(d => ({ ds: d.datasetIndex, idx: d.index, x: d.parsed.x, y: d.parsed.y, px: d.element.x }));
    // 線ごとに、カーソルの横位置に一番近い点（=期待値）を全点から探す
    const expected = chart.data.datasets.map((ds, di) => {
      const meta = chart.getDatasetMeta(di);
      let best = null, bd = Infinity;
      meta.data.forEach((el, i) => { const d = Math.abs(el.x - cursorPx); if (d < bd) { bd = d; best = { idx: i, d }; } });
      return best;
    });
    return {
      opacity: tt.opacity, title: tt.title, body: (tt.body || []).map(b => b.lines.join('')),
      items, expected, labels: chart.data.datasets.map(d => d.label), cursorPx,
    };
  }, { getChartJs, cursorPx: pos.px });
}

function verifyTooltip(name, t, nDatasets) {
  check(`${name}：吹き出しが出る`, t.opacity > 0 && t.items.length > 0, t);
  const perDs = {};
  t.items.forEach(it => { perDs[it.ds] = (perDs[it.ds] || 0) + 1; });
  check(`${name}：1本の線につき1行だけ`, Object.values(perDs).every(n => n === 1), perDs);
  check(`${name}：線ごとに1行ずつ（${nDatasets}本）`, Object.keys(perDs).length === nDatasets, perDs);
  check(`${name}：どの線もカーソルに一番近い点`, t.items.every(it => Math.abs(Math.abs(it.px - t.cursorPx) - t.expected[it.ds].d) < 1e-6), { items: t.items, expected: t.expected });
  const ys = t.items.map(it => it.y);
  check(`${name}：温度の高い順`, ys.every((y, i) => i === 0 || ys[i - 1] >= y), ys);
  check(`${name}：ラベルの形「群馬3-1: 22.4℃」`, t.body.every(s => /^群馬[\d-]+: \d+(\.\d)?℃$/.test(s)), t.body);
  // 見出しはカーソルに一番近い点の時刻
  let near = null;
  t.items.forEach(it => { if (!near || Math.abs(it.px - t.cursorPx) < Math.abs(near.px - t.cursorPx)) near = it; });
  const fmt = x => { let d = Math.floor(x), h = Math.round((x - d) * 24); if (h >= 24) { h -= 24; d += 1; } return `${d}日${h}:00`; };
  check(`${name}：見出しは一番近い点の時刻（${fmt(near.x)}）`, t.title.length === 1 && t.title[0] === fmt(near.x), { title: t.title, near });
}

async function readAt(page, canvasSel, getChartJs, xValue) {
  return hoverAndRead(page, canvasSel, getChartJs, xValue);
}

(async () => {
  fs.mkdirSync(SHOT, { recursive: true });
  const server = serve();
  const browser = await chromium.launch();
  try {
    for (const vp of [{ name: 'PC', width: 1366, height: 900, mobile: false }, { name: 'スマホ', width: 390, height: 844, mobile: true }]) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile, deviceScaleFactor: vp.mobile ? 2 : 1 });
      const page = await ctx.newPage();
      const pageErrors = [];
      page.on('pageerror', e => pageErrors.push(e.message));
      await page.route('https://docs.google.com/**', route => {
        const u = decodeURIComponent(route.request().url());
        if (u.includes('/gviz/') && u.includes('tqx=out:json') && u.includes('sheet=郡馬')) {
          return route.fulfill({ status: 200, contentType: 'text/javascript', body: `/*O_o*/\ngoogle.visualization.Query.setResponse(${JSON.stringify({ version: '0.6', status: 'ok', table: gunmaTable() })});` });
        }
        return route.fulfill({ status: 200, contentType: 'text/javascript', body: `google.visualization.Query.setResponse(${JSON.stringify({ version: '0.6', status: 'ok', table: { cols: [], rows: [] } })});` });
      });
      await page.route(/firebase|googleapis|gstatic|script\.google/, route => route.abort());
      await page.goto(`http://localhost:${PORT}/harvest-v2.html`);
      await page.waitForFunction(() => typeof Chart !== 'undefined' && typeof renderTempTab === 'function');
      // 温度タブを開く（2章の読み込みは使わず、突き合わせに使うコンテナだけを入れる）
      await page.evaluate(async (containerData) => {
        localStorage.clear();
        weeklyState = { containerData, targetData: {}, siteFetchErrors: [] };
        tempDataset = null;
        const btn = [...document.querySelectorAll('.tab-btn')].find(b => b.textContent === '温度分析');
        if (btn) btn.click(); else { tempTabActive = true; await renderTempTab(); }
      }, CONTAINER_DATA);
      await page.waitForFunction(() => document.querySelector('#temp-group-0') && tempCharts.length > 0, null, { timeout: 15000 });
      await page.waitForTimeout(500);

      const nItems = await page.evaluate(() => tempDataset.length);
      check(`[${vp.name}] モックから温度のコンテナを3つ読めた`, nItems === 3, nItems);

      // ── サムネイル（週別グループ。12/13〜12/19 の週に3コンテナ）──
      const thumb = { sel: '#temp-group-0', js: 'tempCharts[0]' };
      await page.locator(thumb.sel).scrollIntoViewIfNeeded();
      const thumbW = await page.evaluate(() => tempCharts[0].chartArea.width);
      // 変更前の当たり判定（'x' モード）なら同じ線が2行以上出ることを確かめる（テストが問題を再現している）
      const oldDup = await page.evaluate(() => {
        const ch = tempCharts[0];
        const px = ch.scales.x.getPixelForValue(30.2);
        const els = Chart.Interaction.modes.x(ch, { type: 'mousemove', x: px, y: ch.chartArea.top + 10, native: null }, { intersect: false, axis: 'x' }, false);
        const per = {}; els.forEach(e => { per[e.datasetIndex] = (per[e.datasetIndex] || 0) + 1; });
        return Math.max(0, ...Object.values(per));
      });
      check(`[${vp.name}] サムネイル（幅 ${Math.round(thumbW)}px）：変更前の 'x' モードだと同じ線が2行以上になる位置がある`, oldDup >= 2, oldDup);
      for (const xv of [3.13, 30.2, 45.5]) {
        verifyTooltip(`[${vp.name}] サムネイル x=${xv}`, await readAt(page, thumb.sel, thumb.js, xv), 3);
      }
      await page.screenshot({ path: path.join(SHOT, `${vp.mobile ? 'sp' : 'pc'}_thumbnail.png`) });

      // ── 拡大画面 ──
      await page.evaluate(() => tempOpenZoomGroup(0));
      await page.waitForTimeout(600);
      const zoom = { sel: '#temp-zoom-canvas', js: 'tempZoomChartInstance' };
      for (const xv of [3.13, 20.6, 52.25]) {
        verifyTooltip(`[${vp.name}] 拡大 x=${xv}`, await readAt(page, zoom.sel, zoom.js, xv), 3);
      }
      await page.screenshot({ path: path.join(SHOT, `${vp.mobile ? 'sp' : 'pc'}_zoom.png`) });
      await page.evaluate(() => tempCloseZoom());

      // ── コンテナ指定（2つ選ぶ）──
      await page.evaluate(() => { tempSetMode('container'); });
      await page.waitForTimeout(200);
      await page.evaluate(() => { tempDataset.filter(c => c.no !== '5').forEach(c => tempSelected.add(c.key)); renderTempTab(); });
      await page.waitForFunction(() => document.querySelector('#temp-container-canvas') && tempCharts.length > 0);
      await page.waitForTimeout(500);
      await page.locator('#temp-container-canvas').scrollIntoViewIfNeeded();
      verifyTooltip(`[${vp.name}] コンテナ指定 x=40.4`, await readAt(page, '#temp-container-canvas', 'tempCharts[0]', 40.4), 2);

      // ── 保存グラフ（frozen=true）：保存の形（x・temp だけ）にした点で作る ──
      await page.evaluate(() => {
        const box = document.createElement('div');
        box.id = 'test-frozen-box';
        box.style.cssText = 'position:fixed;left:0;top:0;width:300px;height:200px;background:#13151f;z-index:2000';
        box.innerHTML = '<canvas id="test-frozen-canvas"></canvas>';
        document.body.appendChild(box);
        const frozenItems = tempDataset.map(c => ({ key: c.key, siteName: c.siteName, no: c.no, name: c.name, startDate: c.startDate, lot: c.lot, points: tempFilterPoints(c.points).map(p => ({ x: p.x, temp: p.temp })) }));
        window.__frozenChart = new Chart(document.getElementById('test-frozen-canvas'), tempChartConfig(frozenItems, true));
      });
      await page.waitForTimeout(500);
      verifyTooltip(`[${vp.name}] 保存グラフ x=25.7`, await readAt(page, '#test-frozen-canvas', 'window.__frozenChart', 25.7), 3);

      check(`[${vp.name}] ページのエラーが出ていない`, pageErrors.length === 0, pageErrors);
      await ctx.close();
    }

    // ── 関数だけの確かめ（tempNearestPerDataset・tempTitleItem）──
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.route(/docs\.google|firebase|googleapis|gstatic|script\.google/, r => r.abort());
    await page.goto(`http://localhost:${PORT}/harvest-v2.html`);
    await page.waitForFunction(() => typeof tempNearestPerDataset === 'function');
    const u = await page.evaluate(() => {
      const it = (ds, x, tag) => ({ datasetIndex: ds, element: { x }, tag });
      const items = [it(0, 100, 'a0'), it(0, 101, 'a1'), it(1, 100.4, 'b0'), it(1, 99.2, 'b1'), it(2, 102, 'c0')];
      const r = tempNearestPerDataset(items, 100.6).map(i => i.tag);
      const same = tempNearestPerDataset([it(0, 100, 'p'), it(0, 102, 'q')], 101).map(i => i.tag); // 同じ距離なら先の点
      const title = tempTitleItem(items, 100.6).tag;
      return { r, same, title, empty: tempNearestPerDataset([], 5).length };
    });
    check('関数：同じ線の近い2点は1つになる・一番近い点が残る（a1・b0・c0）', JSON.stringify(u.r) === JSON.stringify(['a1', 'b0', 'c0']), u.r);
    check('関数：同じ距離なら先の点', JSON.stringify(u.same) === JSON.stringify(['p']), u.same);
    check('関数：見出しの点はカーソルに一番近い点（b0）', u.title === 'b0', u.title);
    check('関数：点が無いときは空', u.empty === 0, u.empty);
    await ctx.close();
  } finally {
    await browser.close();
    server.close();
  }
  const ok = results.filter(Boolean).length, ng = results.length - ok;
  console.log(`\n${ok} OK / ${ng} NG`);
  console.log(`画面の写し: ${SHOT}`);
  process.exit(ng ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
