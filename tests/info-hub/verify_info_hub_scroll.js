// dashboard/info-hub.html のスクロールの検証。Playwright で開き、Firebase のログインと GAS を偽物に差し替える。
// 本物のホイール（PC 1366）と指の動き（スマホ 390。CDP で、指を置く → 動かす → 離すを送る）で端まで動かして確かめる。
//  - 内側の枠（詳細の欄・登録／変更の窓・業務の一覧・ツール一覧・入力欄）に overscroll-behavior が付いていて、上下の端まで動かしても外側が動かない
//  - 中身が入りきっている枠の上では、今までどおり外側が動く
//  - 窓を開いているあいだ後ろの画面は動かない。閉じ方ごとに元に戻り、位置と幅が変わらない
//  - overscroll-behavior を外すと外側が動くこと（このテストが本当に見張れているか）
// 業務 9 件の ID・名前・並びは本番の形。業務の一覧があふれる場面だけ 60 件に増やす。
// 実行：node tests/info-hub/verify_info_hub_scroll.js （dashboard の配信はこのテストが自分で行う。ポート 8816）
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const PORT = 8816;
const DASH = path.join(__dirname, '..', '..', 'dashboard');
const GAS_URL = 'https://script.google.com/macros/s/TEST_INFO_HUB_SCROLL/exec';
const results = [];
function check(name, ok, detail) { results.push(!!ok); console.log(`${ok ? 'OK  ' : 'NG  '} ${name}${ok ? '' : '  → ' + JSON.stringify(detail)}`); }
const wait = ms => new Promise(r => setTimeout(r, ms));

const BIZ = [['b2d1f0deded', '朝１'], ['b03f4a75b12', '朝２'], ['b1', '栽培管理'], ['b2', '出荷・在庫'], ['b3', '工数・勤怠締め'], ['b4', 'シフト'], ['b5', '栽培・発芽'], ['b71b6a05b3f', 'DB_共有'], ['bf25207f340', '開発管理']];
const TYPES = ['ダッシュボード', 'スプレッドシート', 'GAS', 'PDF', '画像', 'フォルダ', 'その他'];
const COUNT = { b2d1f0deded: 7, b03f4a75b12: 7, b1: 12, b2: 7, b3: 11, b4: 6, b5: 6, b71b6a05b3f: 5, bf25207f340: 2 }; // 業務ごとのツールの数（本番と同じ）
const urlOf = id => `https://docs.google.com/spreadsheets/d/${id}/edit`;
function loadBody(many) {
  const biz = BIZ.concat(Array.from({ length: many ? 51 : 0 }, (_, i) => ['x' + i, '増やした業務' + (i + 1)]));
  const links = [], tools = [];
  BIZ.forEach(([b, name]) => { for (let i = 1; i <= COUNT[b]; i++) {
    const id = `t_${b}_${i}`;
    links.push({ toolId: id, businessId: b, order: i });
    tools.push({ id, type: TYPES[i % 3], name: `${name}のツール${i}`, url: urlOf(id), source: '', businessId: b, order: i, businessIds: [b], updatedAt: '2026-12-05 10:00', updatedBy: 'staff@example.com' });
  } });
  return { status: 'ok', me: { email: 'staff@example.com', canEdit: true, canReorder: true }, repo: 'rikeda-code/shiitake-iot', githubImported: '', toolTypes: TYPES, linkTab: true, multiPanel: true, toolList: true,
    businesses: biz.map(([id, name], i) => ({ id, name, order: i + 1, updatedAt: '2026-12-05 10:00', updatedBy: 'staff@example.com' })), links, tools, specs: [], history: [], memos: [] };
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
async function open(browser, size, many) {
  const phone = size.width < 600;
  // 本物の PC と同じくスクロールバーに幅がある形で開く（Playwright は、ふつうはバーを隠す）
  const ctx = await browser.newContext(Object.assign({ viewport: size }, phone ? { isMobile: true, hasTouch: true } : {}));
  const page = await ctx.newPage();
  const posts = [];
  await page.addInitScript(gas => { window.__INFO_GAS_URL = gas; }, GAS_URL);
  await page.route('https://www.gstatic.com/**', r => r.fulfill({ contentType: 'text/javascript', body: r.request().url().includes('firebase-app') ? FAKE_FIREBASE : '' }));
  await page.route(GAS_URL, r => {
    const b = JSON.parse(r.request().postData()); posts.push(b.action);
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify(b.action === 'load' ? loadBody(many) : { status: 'ok' }) });
  });
  page.on('dialog', d => d.accept());
  await page.goto(`http://localhost:${PORT}/info-hub.html`);
  await page.waitForSelector('article.card');
  await wait(150);
  const cdp = await ctx.newCDPSession(page);
  // 指で dy だけ動かす（置く所は枠の中。1回は 250px まで）
  const swipe = async (x, y, dy) => {
    const touch = (type, yy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: yy }] });
    await touch('touchStart', y);
    for (let i = 1; i <= 8; i++) { await touch('touchMove', y - dy * i / 8); await wait(16); }
    await wait(60); // 止めてから離す（勢いで流れないように）
    await touch('touchEnd');
    await wait(40);
  };
  // 枠の見えているところの真ん中で動かす（dy が正なら下へ）
  const drive = async (sel, dy, at) => {
    const [x, y] = at || await page.$eval(sel, e => { const r = e.getBoundingClientRect(), t = Math.max(r.top, 0), b = Math.min(r.bottom, innerHeight); return [r.left + r.width / 2, (t + b) / 2]; });
    if (phone) for (let left = Math.abs(dy); left > 0; left -= 250) await swipe(x, y, Math.sign(dy) * Math.min(left, 250));
    else { await page.mouse.move(x, y); for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, dy / 4); await wait(250); } }
    await wait(150);
  };
  return { page, posts, drive, close: () => ctx.close() };
}
const Y = page => page.evaluate(() => Math.round(window.scrollY));
const pos = (page, sel) => page.$eval(sel, e => ({ top: Math.round(e.scrollTop), max: e.scrollHeight - e.clientHeight, o: getComputedStyle(e).overscrollBehaviorY, fits: e.classList.contains('fits') }));
const setTop = (page, sel, v) => page.$eval(sel, (e, t) => { e.scrollTop = t; }, v);
const locked = page => page.evaluate(() => getComputedStyle(document.documentElement).overflowY === 'hidden');
const layout = page => page.evaluate(() => ({ y: Math.round(scrollY), w: document.querySelector('header').getBoundingClientRect().width, side: document.getElementById('detail').className }));
const selectBiz = (page, b) => page.$eval(`article.card[data-biz="${b}"]`, e => e.click());

// 内側の枠 sel を上下の端まで動かして、外側 outer（'' ならページ）が動かないこと
async function edges(o, label, sel, outer) {
  const { page, drive } = o, out = async () => outer ? (await pos(page, outer)).top : await Y(page);
  if (outer) await setTop(page, outer, 40); else await page.evaluate(() => scrollTo(0, 60));
  await wait(100);
  const before = await out(), a = await pos(page, sel);
  await drive(sel, a.max + 400); await drive(sel, 600);
  const dn = await pos(page, sel), o1 = await out();
  await drive(sel, -(a.max + 400)); await drive(sel, -600);
  const up = await pos(page, sel), o2 = await out();
  check(`${label}：overscroll-behavior が contain で、下と上の端まで動かしても外側は動かない`,
    a.max > 5 && a.o === 'contain' && before > 0 && Math.abs(dn.top - dn.max) <= 1 && up.top === 0 && o1 === before && o2 === before, { a, dn, up, before, o1, o2 });
}
// contain を外すと外側が動く（上と同じ動かし方で）
async function control(o, label, sel, outer) {
  const { page, drive } = o;
  const st = await page.addStyleTag({ content: '#detail, dialog, .list, textarea { overscroll-behavior: auto !important; }' });
  if (outer) await setTop(page, outer, 0); else await page.evaluate(() => scrollTo(0, 0));
  await setTop(page, sel, 1e6); await wait(100);
  await drive(sel, 600);
  const v = outer ? (await pos(page, outer)).top : await Y(page);
  check(`${label}：（確かめ）overscroll-behavior を外すと外側が動く`, v > 0, v);
  await st.evaluate(e => e.remove());
}

async function testFrames(browser, name, size) {
  const phone = size.width < 600;
  const o = await open(browser, size, true), { page, drive } = o;
  if (!phone) {
    await selectBiz(page, 'b1'); await wait(100);
    await edges(o, `${name} 詳細の欄`, '#detail');
    await control(o, `${name} 詳細の欄`, '#detail');
  } else {
    const d = await pos(page, '#detail');
    check(`${name} 詳細の欄：カードの下に並ぶときは欄の中でスクロールしない（contain を付けない）`, d.o === 'auto', d);
    await page.$eval('#detail', e => e.scrollIntoView()); await wait(100);
    const y0 = await Y(page); await drive('#detail', -300);
    check(`${name} 詳細の欄：上を指で動かすと、今までどおりページが動く`, await Y(page) < y0, [y0, await Y(page)]);
  }
  // 登録・変更の窓
  await page.evaluate(() => scrollTo(0, 60));
  await page.evaluate(() => openToolDlg('t_b1_1')); await wait(150);
  await edges(o, `${name} 登録・変更の窓の中の業務の一覧（60件）`, '#bizPickList', '#toolDlg');
  await control(o, `${name} 登録・変更の窓の中の業務の一覧`, '#bizPickList', '#toolDlg');
  await page.fill('#toolForm [name=usage]', Array.from({ length: 30 }, (_, i) => '行' + i).join('\n'));
  await page.$eval('#toolDlg', e => { e.scrollTop = 0; });
  // 入力欄：窓の下の方にあるので、見える所まで動かしてから
  await page.$eval('#toolForm [name=usage]', e => e.scrollIntoView({ block: 'center' })); await wait(100);
  const dTop = (await pos(page, '#toolDlg')).top;
  await setTop(page, '#toolForm [name=usage]', 0);
  await drive('#toolForm [name=usage]', -600);
  const ta = await pos(page, '#toolForm [name=usage]');
  check(`${name} 入力欄：文があふれているときは contain で、端まで動かしても窓は動かない`, ta.o === 'contain' && ta.max > 0 && (await pos(page, '#toolDlg')).top === dTop, [ta, dTop, await pos(page, '#toolDlg')]);
  await page.fill('#toolForm [name=usage]', '');
  check(`${name} 入力欄：空にすると contain が外れる`, (await pos(page, '#toolForm [name=usage]')).o === 'auto', null);
  // 窓そのもの・窓の外（後ろの暗い所）
  await setTop(page, '#toolDlg', 0);
  const y = await Y(page);
  // 窓の左の余白で動かす（中の一覧や入力欄に当たらないように）
  const edge = await page.$eval('#toolDlg', e => [e.getBoundingClientRect().left + 8, innerHeight / 2]);
  await drive('', 3000, edge); const dl = await pos(page, '#toolDlg'); await drive('', 600, edge);
  check(`${name} 登録・変更の窓：contain で、下の端まで動かしても後ろの画面は動かない`, dl.o === 'contain' && dl.max > 0 && Math.abs(dl.top - dl.max) <= 1 && y === 60 && await Y(page) === y, [dl, y, await Y(page)]);
  await drive('', 600, [3, size.height / 2]);
  check(`${name} 窓の外の暗い所で動かしても、後ろの画面は動かない`, await Y(page) === y, [y, await Y(page)]);
  await page.$eval('#toolForm [data-close]', e => e.click()); await wait(100);
  // ツール一覧
  await page.evaluate(() => openList()); await wait(150);
  await setTop(page, '#listScroll', (await pos(page, '#listScroll')).max - 200); await wait(50); // 端の少し手前から
  await drive('#listScroll', 600); await drive('#listScroll', 600);
  const l1 = await pos(page, '#listScroll'), y1 = await Y(page);
  await setTop(page, '#listScroll', 200); await wait(50);
  await drive('#listScroll', -600); await drive('#listScroll', -600);
  const l2 = await pos(page, '#listScroll');
  check(`${name} ツール一覧：contain で、上下の端まで動かしても後ろの画面は動かない`, l1.o === 'contain' && l1.max > 0 && Math.abs(l1.top - l1.max) <= 1 && l2.top === 0 && y1 === 60 && await Y(page) === 60, [l1, l2, y1, await Y(page)]);
  await o.close();
}

// 中身が入りきっている枠の上では、外側が動く（本番の業務 9 件）
async function testFits(browser, name, size) {
  const o = await open(browser, size, false), { page, drive } = o;
  if (size.width >= 600) {
    await selectBiz(page, 'bf25207f340'); await page.evaluate(() => scrollTo(0, 0)); await wait(100);
    const d = await pos(page, '#detail'); await drive('#detail', 300);
    check(`${name} 詳細の欄が短いとき：上で動かすと、今までどおりページが動く`, d.max <= 0 && d.fits && await Y(page) > 0, [d, await Y(page)]);
  }
  await page.evaluate(() => openToolDlg('t_b1_1')); await wait(150);
  const l = await pos(page, '#bizPickList'); await drive('#bizPickList', 300);
  const dlg = await pos(page, '#toolDlg');
  check(`${name} 業務の一覧が入りきるとき（9件）：上で動かすと窓が動く`, l.max <= 0 && l.fits && dlg.top > 0, [l, dlg]);
  await o.close();
}

// 閉じ方ごと：開いているあいだ止まる・閉じたら戻る・位置と幅が変わらない
async function testClose(browser, name, size) {
  const o = await open(browser, size, false), { page, posts, drive } = o;
  const tool = () => page.evaluate(() => openToolDlg('t_b1_1'));
  const ways = [
    ['変更の窓・×', tool, () => page.click('#toolDlg [aria-label="閉じる"]')],
    ['変更の窓・キャンセル', tool, () => page.click('#toolForm button:text-is("キャンセル")')],
    ['変更の窓・Esc', tool, () => page.keyboard.press('Escape')],
    ['変更の窓・保存', tool, () => page.click('#toolSaveBtn'), 'saveTool'],
    ['変更の窓・削除', tool, () => page.click('#toolDelBtn'), 'deleteTool'],
    ['登録の窓・同じ URL のツールをこのパネルにも出す', async () => { await page.evaluate(() => { S.sel = 'b1'; openToolDlg(''); }); await page.fill('#toolForm [name=url]', urlOf('t_b2_1')); }, () => page.click('[data-dup-link]'), 'linkTool'],
    ['ツール一覧・×', () => page.evaluate(() => openList()), () => page.click('#listClose')],
    ['ツール一覧・Esc', () => page.evaluate(() => openList()), () => page.keyboard.press('Escape')],
  ];
  for (const [label, opn, cls, action] of ways) {
    await page.evaluate(() => scrollTo(0, 150)); await wait(50);
    const a = await layout(page), n = posts.length;
    await opn(); await wait(100);
    const on = await locked(page), b = await layout(page);
    await drive('', 400, [3, size.height / 2]);
    const c = await layout(page);
    await cls(); await page.waitForFunction(() => !document.querySelector('dialog[open]')); await wait(200);
    const off = await locked(page), d = await layout(page);
    await drive('', 200, [3, size.height / 2]);
    const y2 = await Y(page);
    const same = [b, c, d].every(v => JSON.stringify(v) === JSON.stringify(a));
    check(`${name} ${label}：開いているあいだ後ろは止まり、閉じると戻る（位置・幅はそのまま）`, a.y === 150 && on && !off && same && y2 > 150 && (!action || posts.slice(n).includes(action)), { a, b, c, d, on, off, y2, posts: posts.slice(n) });
  }
  // 一覧の上に変更の窓
  await page.evaluate(() => scrollTo(0, 150));
  await page.evaluate(() => { openList(); openToolDlg('t_b1_1', { fromList: true }); }); await wait(100);
  await page.keyboard.press('Escape'); await wait(150);
  const mid = [await locked(page), await page.evaluate(() => document.getElementById('listDlg').open && !document.getElementById('toolDlg').open)];
  await page.click('#listClose'); await wait(200);
  check(`${name} 一覧の上の変更の窓だけ閉じたときは止めたまま、一覧も閉じると戻る`, mid[0] && mid[1] && !await locked(page) && await Y(page) === 150, [mid, await locked(page), await Y(page)]);
  await o.close();
}

(async () => {
  const srv = await serve();
  const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  try {
    const PC = { width: 1366, height: 600 }, SP = { width: 390, height: 700 };
    await Promise.all([['PC', PC], ['スマホ', SP]].flatMap(([n, s]) => [testFrames, testFits, testClose].map(f => f(browser, n, s))));
  } finally {
    await browser.close();
    srv.close();
  }
  const ng = results.filter(r => !r).length;
  console.log(`\n${results.length - ng} / ${results.length} OK`);
  process.exit(ng ? 1 : 0);
})();
