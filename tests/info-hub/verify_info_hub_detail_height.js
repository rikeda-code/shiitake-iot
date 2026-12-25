// dashboard/info-hub.html の「右の業務の詳細の欄」の高さの検証。Playwright で開き、Firebase のログインと GAS を偽物に差し替える。
//  - ページの一番上・途中・貼り付いた（sticky）位置・一番下のどこでも、欄の下の端が画面の中にあり、
//    欄の中を本物のホイールで一番下まで回すと最後のツールが見える（外側のページは動かない）
//  - 画面の大きさを変えたとき・業務やタブを切り替えたとき・中の折りたたみを開いたときに計算し直す（.fits も）
//  - カードの下に並ぶとき（幅 800・スマホ）は上限なし。ページを動かすと最後まで見える
//  - 上限を前の calc(100vh - 24px) に戻すとはみ出すこと（このテストが本当に見張れているか）
// 業務 9 件・業務ごとのツールの数・「朝１」のツールの名前と並びは本番の形。
// 実行：node tests/info-hub/verify_info_hub_detail_height.js （dashboard の配信はこのテストが自分で行う。ポート 8817）
//       SHOT_DIR=フォルダ を付けると画面を保存する
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const PORT = 8817;
const DASH = path.join(__dirname, '..', '..', 'dashboard');
const GAS_URL = 'https://script.google.com/macros/s/TEST_INFO_HUB_HEIGHT/exec';
const SHOT = process.env.SHOT_DIR || '';
const results = [];
function check(name, ok, detail) { results.push(!!ok); console.log(`${ok ? 'OK  ' : 'NG  '} ${name}${ok ? '' : '  → ' + JSON.stringify(detail)}`); }
const wait = ms => new Promise(r => setTimeout(r, ms));

const BIZ = [['b2d1f0deded', '朝１', 7], ['b03f4a75b12', '朝２', 7], ['b1', '栽培管理', 12], ['b2', '出荷・在庫', 7], ['b3', '工数・勤怠締め', 11], ['b4', 'シフト', 6], ['b5', '栽培・発芽', 6], ['b71b6a05b3f', 'DB_共有', 5], ['bf25207f340', '開発管理', 2]];
const ASA1 = ['出荷・販売予実管理', '拠点シフト', '在庫検証ダッシュボード', '直近工数計画', '日々の過不足確認シート', '🍄 収穫状況ダッシュボード', '2026年ファーム売上高・収穫量'];
const TYPES = ['ダッシュボード', 'スプレッドシート', 'GAS', 'PDF', '画像', 'フォルダ', 'その他'];
function loadBody() {
  const links = [], tools = [];
  BIZ.forEach(([b, name, n]) => { for (let i = 1; i <= n; i++) {
    const id = `t_${b}_${i}`;
    links.push({ toolId: id, businessId: b, order: i });
    tools.push({ id, type: b === 'b2d1f0deded' ? TYPES[i === 7 ? 1 : 0] : TYPES[i % 3], name: b === 'b2d1f0deded' ? ASA1[i - 1] : `${name}のツール${i}`, url: `https://docs.google.com/spreadsheets/d/${id}/edit`, source: '', businessId: b, order: i, businessIds: [b], updatedAt: '2026-12-05 10:00', updatedBy: 'staff@example.com' });
  } });
  return { status: 'ok', me: { email: 'staff@example.com', canEdit: true, canReorder: true }, repo: 'rikeda-code/shiitake-iot', githubImported: '', toolTypes: TYPES, linkTab: true, multiPanel: true, toolList: true,
    businesses: BIZ.map(([id, name], i) => ({ id, name, order: i + 1, updatedAt: '2026-12-05 10:00', updatedBy: 'staff@example.com' })), links, tools, specs: [], history: [], memos: [] };
}
const FAKE_FIREBASE = `
window.firebase = (function () {
  const user = { email: 'staff@example.com', getIdToken: async () => 'tok' };
  const auth = { currentUser: user, onAuthStateChanged(cb) { setTimeout(() => cb(user), 0); }, signOut: async () => {} };
  const f = { initializeApp() {}, auth: () => auth };
  f.auth.GoogleAuthProvider = function () { this.setCustomParameters = () => {}; };
  return f;
})();`;
function serve() {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const p = path.join(DASH, decodeURIComponent(req.url.split('?')[0]));
      if (!p.startsWith(DASH) || !fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(fs.readFileSync(p));
    }).listen(PORT, () => resolve(srv));
  });
}
async function open(browser, size) {
  const phone = size.width < 600;
  const ctx = await browser.newContext(Object.assign({ viewport: size }, phone ? { isMobile: true, hasTouch: true } : {}));
  const page = await ctx.newPage();
  await page.addInitScript(gas => { window.__INFO_GAS_URL = gas; }, GAS_URL);
  await page.route('https://www.gstatic.com/**', r => r.fulfill({ contentType: 'text/javascript', body: r.request().url().includes('firebase-app') ? FAKE_FIREBASE : '' }));
  await page.route(GAS_URL, r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(JSON.parse(r.request().postData()).action === 'load' ? loadBody() : { status: 'ok' }) }));
  await page.goto(`http://localhost:${PORT}/info-hub.html`);
  await page.waitForSelector('article.card');
  await wait(200);
  const cdp = await ctx.newCDPSession(page);
  // 詳細の欄の上で dy だけ動かす（PC はホイール、スマホは指）
  const drive = async dy => {
    const [x, y] = await page.$eval('#detail', e => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2]; });
    if (!phone) { await page.mouse.move(x, y); for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, dy / 3); await wait(220); } return; }
    const touch = (type, yy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: yy }] });
    for (let left = Math.abs(dy); left > 0; left -= 250) {
      const d = Math.sign(dy) * Math.min(left, 250);
      await touch('touchStart', y);
      for (let i = 1; i <= 8; i++) { await touch('touchMove', y - d * i / 8); await wait(16); }
      await wait(60); await touch('touchEnd'); await wait(40);
    }
  };
  return { page, drive, close: () => ctx.close() };
}
// 欄と、欄の中の最後のツールの今の場所
const state = page => page.evaluate(() => {
  const d = document.getElementById('detail'), r = d.getBoundingClientRect(), b = [...d.querySelectorAll('.tbox')].pop(), t = b && b.getBoundingClientRect();
  return { y: Math.round(scrollY), pageH: document.documentElement.scrollHeight, vh: innerHeight, top: r.top, bottom: r.bottom, h: r.height, st: Math.round(d.scrollTop), over: d.scrollHeight - d.clientHeight,
    side: d.classList.contains('side'), fits: d.classList.contains('fits'), o: getComputedStyle(d).overscrollBehaviorY, max: getComputedStyle(d).maxHeight,
    last: b && b.querySelector('strong').textContent, lastTop: t && t.top, lastBottom: t && t.bottom };
});
const goY = async (page, y) => { await page.evaluate(v => scrollTo(0, v), y); await wait(120); };
const select = async (page, b) => { await page.$eval(`article.card[data-biz="${b}"]`, e => e.click()); await wait(120); };
const inScreen = s => s.bottom <= s.vh - 12 + 0.6;
const lastSeen = s => s.lastBottom <= Math.min(s.bottom, s.vh) && s.lastTop >= Math.max(s.top, 0);

async function testPositions(browser, size) {
  const n = `${size.width}×${size.height}`, o = await open(browser, size), { page, drive } = o;
  const s0 = await state(page), stick = Math.ceil(s0.top) - 12, end = s0.pageH - s0.vh;
  check(`${n} 前提：欄は右に並び、ページの一番上では見出しの下から始まる`, s0.side && stick > 20 && end > stick + 50, [s0, stick, end]);
  for (const [label, y] of [['ページの一番上', 0], ['途中', Math.round(stick / 2)], ['貼り付いた位置', stick + 40], ['ページの一番下', end]]) {
    await goY(page, y); await page.$eval('#detail', e => { e.scrollTop = 0; });
    const a = await state(page);
    // 中身が全部収まっているときは、回さなくても見える（上で回すと外側が動くのは #646 の決まりどおり）
    if (a.over > 0) { await drive(a.over + 300); await drive(300); }
    const b = await state(page);
    check(`${n} ${label}：欄の下の端が画面の中（12px 手前まで）`, inScreen(a) && inScreen(b), [a, b]);
    check(`${n} ${label}：中を一番下まで回すと最後のツール「${b.last}」が見え、外側は動かない`, b.last === ASA1[6] && lastSeen(b) && b.y === y && (a.over <= 0 || Math.abs(b.st - b.over) <= 1), [a, b]);
    // ページの一番下では、ページの下の余白（32px）の上で止まる
    check(`${n} ${label}：ページ全体の高さは変わらない・余計に低くしていない`, a.pageH === s0.pageH && b.pageH === s0.pageH && (a.over <= 0 || Math.abs(a.bottom - (a.vh - (y === end ? 32 : 12))) <= 1), [s0.pageH, a, b]);
    if (SHOT) await page.screenshot({ path: path.join(SHOT, `detail_${n}_${label}.png`) });
  }
  // 本物のホイールでページを少しずつ動かしても、いつも画面の中（1回ごとに確かめる）
  await goY(page, 0); await page.mouse.move(200, size.height - 60);
  const seen = [];
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 40); await wait(200); seen.push(await state(page)); }
  check(`${n} ページをホイールで少しずつ動かすあいだも、いつも下の端が画面の中`, seen[5].y > seen[0].y && seen.every(inScreen), seen.map(s => [s.y, s.top, s.bottom]));
  // 前の上限に戻すとはみ出す
  await goY(page, 0);
  await page.addStyleTag({ content: '#detail.side { max-height: calc(100vh - 24px) !important; }' });
  await page.$eval('#detail', e => { e.scrollTop = 1e6; });
  const old = await state(page);
  check(`${n} （確かめ）前の上限に戻すと、一番上で最後のツールが切れる`, !lastSeen(old) && old.bottom > old.vh, old);
  await o.close();
}

async function testRecalc(browser) {
  const o = await open(browser, { width: 1366, height: 768 }), { page } = o;
  // 画面の大きさ
  for (const h of [520, 1000, 620]) {
    await page.setViewportSize({ width: 1366, height: h }); await wait(200);
    const s = await state(page);
    check(`画面の高さを ${h} に変えると計算し直す`, s.vh === h && inScreen(s) && (s.over <= 0 ? s.fits && s.o === 'auto' : !s.fits && s.o === 'contain' && Math.abs(s.bottom - (h - 12)) <= 1), s);
  }
  // 業務の切り替え（上限を超える ⇔ 収まる）
  await select(page, 'bf25207f340'); const few = await state(page);
  check('ツールが2件の業務に切り替えると、欄は中身の高さになり .fits が付く', few.over <= 0 && few.fits && few.o === 'auto' && few.bottom < few.vh - 60, few);
  await select(page, 'b1'); const many = await state(page);
  check('ツールが12件の業務に切り替えると、画面の下までの高さになり .fits が外れる', many.over > 0 && !many.fits && many.o === 'contain' && Math.abs(many.bottom - (many.vh - 12)) <= 1, many);
  await page.$eval('#detail', e => { e.scrollTop = 1e6; });
  check('切り替えたあとも、一番下まで回すと最後のツールが見える', lastSeen(await state(page)), await state(page));
  // 収まるかどうかが、ページの位置（上限の変わり方）で入れ替わる
  const y1 = await page.evaluate(() => { const d = document.getElementById('detail'); return Math.round(d.getBoundingClientRect().top); });
  await select(page, 'b71b6a05b3f');
  const need = await page.evaluate(() => { const d = document.getElementById('detail'); return d.scrollHeight + 2; });
  await page.setViewportSize({ width: 1366, height: need + 12 + Math.round(y1 / 2) }); await wait(200);
  const p0 = await state(page); await goY(page, y1 - 12); const p1 = await state(page); await goY(page, 0); const p2 = await state(page);
  check('ページの位置で上限が変わると、.fits も付け外しされる', !p0.fits && p0.o === 'contain' && p1.fits && p1.o === 'auto' && !p2.fits && inScreen(p0) && inScreen(p1) && p0.pageH === p1.pageH, [p0, p1, p2]);
  // タブ・折りたたみ
  await page.setViewportSize({ width: 1366, height: 420 }); await wait(150);
  await page.click('[data-tab="history"]'); await wait(120);
  const h0 = await state(page); await page.$eval('#detail details summary', e => e.click()); await wait(200); const h1 = await state(page);
  check('「履歴」タブで書き足す欄を開いても、下の端が画面の中で、中を回せる', inScreen(h0) && inScreen(h1) && h1.over > h0.over && h1.over > 0 && !h1.fits, [h0, h1]);
  // 1コマに1回だけ
  const cnt = await page.evaluate(async () => {
    const d = document.getElementById('detail'), org = d.style.setProperty; let n = 0;
    d.style.setProperty = function (k, v) { if (k === '--detail-max') n++; return org.call(this, k, v); };
    await new Promise(r => requestAnimationFrame(r)); n = 0;
    for (let i = 0; i < 50; i++) window.dispatchEvent(new Event('scroll'));
    const now = n; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    delete d.style.setProperty; return [now, n];
  });
  check('スクロールの知らせが50回続いても、計算は次のコマで1回だけ', cnt[0] === 0 && cnt[1] === 1, cnt);
  // 計算した値が無いとき（JavaScript が動かないとき）は今までの上限
  const css = await page.evaluate(() => { const d = document.getElementById('detail'); d.removeAttribute('style'); return [getComputedStyle(d).maxHeight, getComputedStyle(d).marginBottom, innerHeight]; });
  check('計算した値が無いときの上限は、画面の高さ − 24px', css[0] === css[2] - 24 + 'px' && css[1] === '0px', css);
  // 並びが変わる：右 → 下 → 右
  await page.setViewportSize({ width: 800, height: 700 }); await wait(200); const st = await state(page);
  await page.setViewportSize({ width: 1366, height: 700 }); await wait(200); const bk = await state(page);
  check('幅を変えてカードの下に並ぶと上限が無くなり、右に戻ると付く', !st.side && st.max === 'none' && st.over <= 0 && bk.side && inScreen(bk), [st, bk]);
  await o.close();
}

// カードの下に並ぶとき：上限なし。欄の上で動かしてページの一番下まで行くと、最後のツールが見える
async function testStacked(browser, name, size) {
  const o = await open(browser, size), { page, drive } = o;
  await page.$eval('#detail', e => window.scrollTo(0, scrollY + e.getBoundingClientRect().top - 100)); await wait(150);
  const a = await state(page); await drive(1500); await wait(150); const b = await state(page);
  check(`${name}：欄はカードの下。上限なしで、上で動かすとページが動き、最後のツールまで見える`, !a.side && a.max === 'none' && a.over <= 0 && b.y > a.y && b.last === ASA1[6] && lastSeen(b), [a, b]);
  if (SHOT) await page.screenshot({ path: path.join(SHOT, `detail_${name}.png`) });
  await o.close();
}

(async () => {
  const srv = await serve();
  const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  try {
    await Promise.all([
      testPositions(browser, { width: 1366, height: 768 }), testPositions(browser, { width: 1366, height: 500 }),
      testRecalc(browser), testStacked(browser, '幅800', { width: 800, height: 700 }), testStacked(browser, 'スマホ390', { width: 390, height: 700 }),
    ]);
  } finally {
    await browser.close();
    srv.close();
  }
  const ng = results.filter(r => !r).length;
  console.log(`\n${results.length - ng} / ${results.length} OK`);
  process.exit(ng ? 1 : 0);
})();
