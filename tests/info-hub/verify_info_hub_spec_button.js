// K_情報管理（dashboard/info-hub.html）の「仕様を見る」ボタンと、仕様書のページ（dashboard/specs/）の検証。Playwright。
// 確かめること：
//  - ソースの場所 → 仕様書のページの名前の決まり（dashboard/xxx.html → xxx.html、gas/〇〇/live/… → gas-〇〇.html、gas/〇〇.gs → gas-〇〇.html、sheet/〇〇 → sheet-〇〇.html）
//  - ソースの場所が sheet/〇〇（スプレッドシート）のツール：「仕様を見る」で sheet-〇〇.html が開く。「仕様」タブのソースは GitHub へのリンクにしない
//  - 仕様書があるツール（specs/specs.json に載っている）だけ、詳細の「ツール」タブの枠に「仕様を見る」を出す。押すと新しいタブで仕様書が開く
//  - 仕様書が無いツール・ソースの場所が空のツールには出さない。specs.json が読めないときは、どのツールにも出さない（ほかは今までどおり）
//  - 見るだけの人にも出る。ボタンの並び（開く → 仕様を見る → 変更 → 削除）・高さ（24px／マウスの無い機械は 30px）
//  - specs.json に載っているページは全部あり、共通の spec.css を読む。スマホの幅でもページが横にはみ出さない（表は枠の中で横にずらす）
//  - 仕様書に、キー・長い ID・テストで使う偽の名前が入っていない
// 偽物の GAS の返事は、本番の形（業務「工数・勤怠締め」に 直近工数計画ダッシュボード・DB共有_勤怠実績_データ が出ている）に合わせた
// 実行：node tests/info-hub/verify_info_hub_spec_button.js （dashboard の配信はこのテストが自分で行う。ポート 8815）
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const PORT = 8815;
const DASH = path.join(__dirname, '..', '..', 'dashboard');
const GAS_URL = 'https://script.google.com/macros/s/TEST_INFO_HUB_SPEC/exec';
const results = [];
function check(name, ok, detail) { results.push(!!ok); console.log(`${ok ? 'OK  ' : 'NG  '} ${name}${ok ? '' : '  → ' + JSON.stringify(detail)}`); }

function baseData(canEdit, extraTools) {
  const T = (id, type, name, url, source) => ({ id, businessId: 'b3', type, name, url, source, order: 0, updatedAt: '', updatedBy: '' });
  const tools = [
    T('t08', 'ダッシュボード', '直近工数計画ダッシュボード', 'https://shiitake-iot.web.app/work-hours-forecast.html', 'dashboard/work-hours-forecast.html'),
    T('t09', 'ダッシュボード', '勤務時間ダッシュボード', 'https://shiitake-iot.web.app/work-hours.html', 'dashboard/work-hours.html'),
    T('t30', 'スプレッドシート', 'DB共有_勤怠実績_データ', 'https://docs.google.com/spreadsheets/d/TEST/edit', 'gas/kintai-actual/live/コード.js'),
    T('t13', 'GAS', '要員計画 Webアプリ', '', 'gas/staffing-plan-webapp.gs'),
    T('t40', 'その他', 'ソースの無いツール', 'https://example.com/', ''),
  ].concat((extraTools || []).map(a => T(...a)));
  tools.forEach((t, i) => { t.order = i + 1; });
  return {
    status: 'ok',
    me: { email: canEdit ? 'editor@example.com' : 'staff@example.com', canEdit, canReorder: canEdit },
    repo: 'rikeda-code/shiitake-iot', githubImported: '2026-12-16 05:00',
    toolTypes: ['ダッシュボード', 'スプレッドシート', 'GAS', 'PDF', '画像', 'フォルダ', 'その他'],
    businesses: [['b1', '収穫管理'], ['b3', '工数・勤怠締め']].map(([id, name], i) => ({ id, name, order: i + 1, updatedAt: '', updatedBy: '' })),
    tools, specs: [], history: [], memos: [],
    links: tools.map(t => ({ toolId: t.id, businessId: 'b3', order: t.order })), linkTab: true, multiPanel: true, toolList: true,
  };
}
const FAKE_FIREBASE = `
window.firebase = (function () {
  const user = window.__FAKE_USER ? { email: window.__FAKE_USER, getIdToken: async () => 'tok' } : null;
  const auth = { currentUser: user, onAuthStateChanged(cb) { setTimeout(() => cb(user), 0); }, signInWithPopup: async () => {}, signInWithRedirect() {}, signOut: async () => {} };
  function GoogleAuthProvider() { this.setCustomParameters = () => {}; }
  const f = { initializeApp() {}, auth: () => auth };
  f.auth.GoogleAuthProvider = GoogleAuthProvider;
  return f;
})();`;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8' };
function serve() {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const p = path.join(DASH, decodeURIComponent(req.url.split('?')[0]));
      if (!p.startsWith(DASH) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
      res.end(fs.readFileSync(p));
    }).listen(PORT, () => resolve(srv));
  });
}
// opt.specs：'missing'（specs.json が 404）・配列（specs.json の pages を差し替える）
// opt.extraTools：足すツール（[id, 種類, 名前, URL, ソースの場所] の配列）
async function open(ctx, opt) {
  const page = await ctx.newPage();
  await page.addInitScript(([u, gas]) => { window.__FAKE_USER = u; window.__INFO_GAS_URL = gas; }, [opt.canEdit ? 'editor@example.com' : 'staff@example.com', GAS_URL]);
  await page.route('https://www.gstatic.com/**', r => r.fulfill({ contentType: 'text/javascript', body: r.request().url().includes('firebase-app') ? FAKE_FIREBASE : '' }));
  await page.route(GAS_URL, r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(baseData(!!opt.canEdit, opt.extraTools)) }));
  if (opt.specs === 'missing') await page.route('**/specs/specs.json', r => r.fulfill({ status: 404, body: '' }));
  else if (Array.isArray(opt.specs)) await page.route('**/specs/specs.json', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ pages: opt.specs }) }));
  await page.goto(`http://localhost:${PORT}/info-hub.html`);
  await page.waitForSelector('article.card');
  await page.click('article.card[data-biz="b3"] h2');
  await page.waitForSelector('#detail .tbox');
  await page.waitForTimeout(300); // specs.json を読み終わるのを待つ
  return page;
}
const specBtns = page => page.$$eval('#detail .tbox', bs => bs.map(b => { const a = b.querySelector('a.open.spec'); return [b.dataset.tool, a ? a.getAttribute('href') : '']; }));

(async () => {
  const srv = await serve();
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });

    /* ---- 名前の決まり ---- */
    {
      const page = await open(ctx, { canEdit: true });
      const r = await page.evaluate(() => [
        'dashboard/work-hours-forecast.html', 'gas/kintai-actual/live/コード.js', 'gas/staffing-plan-webapp.gs', 'gas/data-platform/50_温度集計表.gs',
        './dashboard/stock-check.html', ' dashboard\\info-hub.html ', '', 'https://shiitake-iot.web.app/x.html', 'dashboard/sub/x.html', 'gas/a/live/b/c.js', 'README.md',
      ].map(specPageOf));
      check('名前の決まり（dashboard → 同じ名前、gas/〇〇/live → gas-〇〇、gas の .gs → gas-…、それ以外は無し）', JSON.stringify(r) === JSON.stringify([
        'work-hours-forecast.html', 'gas-kintai-actual.html', 'gas-staffing-plan-webapp.html', 'gas-data-platform-50_温度集計表.html',
        'stock-check.html', 'info-hub.html', '', '', '', 'gas-a-live-b-c.html', '',
      ]), r);

      const rs = await page.evaluate(() => ['sheet/ファーム勤務時間', ' ./sheet/ファーム勤務時間 ', 'sheet\\ファーム勤務時間', 'sheet/', 'sheet/a/b', 'sheets/ファーム勤務時間', 'dashboard/sheet/x.html'].map(specPageOf));
      check('名前の決まり（sheet/〇〇 → sheet-〇〇.html。sheet/ の下にさらに / があるもの・sheet/ だけ・sheets/ は無し）', JSON.stringify(rs) === JSON.stringify([
        'sheet-ファーム勤務時間.html', 'sheet-ファーム勤務時間.html', 'sheet-ファーム勤務時間.html', '', '', '', '',
      ]), rs);

      /* ---- 編集できる人 ---- */
      const b = await specBtns(page);
      check('「仕様を見る」は仕様書があるツールだけ（直近工数計画・勤務時間・勤怠実績の取込・要員計画 Webアプリ。ソースの無いツールには出さない）', JSON.stringify(b) === JSON.stringify([
        ['t08', 'specs/work-hours-forecast.html'], ['t09', 'specs/work-hours.html'], ['t30', 'specs/gas-kintai-actual.html'], ['t13', 'specs/gas-staffing-plan-webapp.html'], ['t40', ''],
      ]), b);
      const attrs = await page.$eval('#detail .tbox[data-tool="t08"] a.open.spec', a => [a.textContent.trim(), a.target, a.rel]);
      check('ボタンの文字と、新しいタブで開く（noopener）', JSON.stringify(attrs) === JSON.stringify(['仕様を見る ↗', '_blank', 'noopener']), attrs);
      const order = await page.$$eval('#detail .tbox[data-tool="t08"] .row:last-child > *', es => es.map(e => e.textContent.trim()));
      check('並び：開く → 仕様を見る → 変更 → 削除', JSON.stringify(order) === JSON.stringify(['開く ↗', '仕様を見る ↗', '変更', '削除']), order);
      const h = await page.$eval('#detail .tbox[data-tool="t08"] a.open.spec', a => Math.round(a.getBoundingClientRect().height));
      const hOpen = await page.$eval('#detail .tbox[data-tool="t08"] a.open.big', a => Math.round(a.getBoundingClientRect().height));
      check('高さは「開く」と同じ 24px', h === 24 && hOpen === 24, [h, hOpen]);
      const oneLine = await page.$eval('#detail .tbox[data-tool="t08"] a.open.spec', a => a.scrollWidth <= a.clientWidth + 1 && a.getBoundingClientRect().height < 30);
      check('文字が切れず1行', oneLine);

      const [pop] = await Promise.all([page.waitForEvent('popup'), page.click('#detail .tbox[data-tool="t30"] a.open.spec')]);
      await pop.waitForLoadState();
      check('押すと新しいタブで勤怠実績の取込の仕様書が開く', pop.url().endsWith('/specs/gas-kintai-actual.html') && (await pop.title()).includes('仕様書'), [pop.url(), await pop.title()]);
      check('元の画面はそのまま（詳細のツールのタブ）', page.url().endsWith('/info-hub.html') && await page.isVisible('#detail .tbox[data-tool="t30"]'));
      await pop.close();

      // ほかのタブ（仕様）は今までどおり：入力欄の3つと、ボタンは出さない
      await page.click('.tab[data-tab="spec"]');
      const dts = await page.$$eval('#detail dl.spec dt', es => es.map(e => e.textContent));
      check('「仕様」タブの項目は今までどおり（ボタンは足していない）', JSON.stringify(dts) === JSON.stringify(['種類', '目的', '読むデータ・書くデータ', '使い方・注意点', '開く先', 'ソース', '仕様の更新']) && !(await page.$('#detail a.open.spec')), dts);
      await page.click('.tab[data-tab="tools"]');
      await page.click('#detail [data-tool-edit="t08"]');
      const fields = await page.$$eval('#toolForm [name]', es => es.map(e => e.name).filter(n => n !== 'pickBiz'));
      check('変更の窓の入力欄は今までどおり', JSON.stringify(fields) === JSON.stringify(['type', 'name', 'url', 'source', 'purpose', 'data', 'usage', 'reason']), fields);
      await page.close();
    }

    /* ---- スプレッドシート（ソースの場所が sheet/〇〇）---- */
    {
      const page = await open(ctx, { canEdit: true, extraTools: [['t31', 'スプレッドシート', 'ファーム勤務時間', 'https://docs.google.com/spreadsheets/d/TEST/edit', 'sheet/ファーム勤務時間']] });
      const b = await specBtns(page);
      check('ソースの場所が sheet/ファーム勤務時間 のツールに「仕様を見る」が出る（ほかのツールは今までどおり）', JSON.stringify(b) === JSON.stringify([
        ['t08', 'specs/work-hours-forecast.html'], ['t09', 'specs/work-hours.html'], ['t30', 'specs/gas-kintai-actual.html'], ['t13', 'specs/gas-staffing-plan-webapp.html'], ['t40', ''],
        ['t31', 'specs/sheet-ファーム勤務時間.html'],
      ]), b);
      const [pop] = await Promise.all([page.waitForEvent('popup'), page.click('#detail .tbox[data-tool="t31"] a.open.spec')]);
      await pop.waitForLoadState();
      const ttl = await pop.title();
      check('押すと新しいタブでファーム勤務時間の仕様書が開く', decodeURIComponent(pop.url()).endsWith('/specs/sheet-ファーム勤務時間.html') && ttl.includes('仕様書') && ttl.includes('ファーム勤務時間'), [pop.url(), ttl]);
      await pop.close();
      await page.click('.tab[data-tab="spec"]');
      const src = async id => { await page.selectOption('#specSel', id); return page.$eval('#detail dl.spec', dl => { const dts = [...dl.querySelectorAll('dt')]; const dd = dts.find(d => d.textContent === 'ソース').nextElementSibling; const a = dd.querySelector('a'); return [dd.textContent, a ? a.getAttribute('href') : '']; }); };
      const sSheet = await src('t31');
      check('「仕様」タブのソース：sheet/〇〇 は GitHub へのリンクにしない（文字だけ）', JSON.stringify(sSheet) === JSON.stringify(['sheet/ファーム勤務時間', '']), sSheet);
      const sDash = await src('t08');
      check('「仕様」タブのソース：dashboard/… は今までどおり GitHub の main のファイルへのリンク', JSON.stringify(sDash) === JSON.stringify(['dashboard/work-hours-forecast.html', 'https://github.com/rikeda-code/shiitake-iot/blob/main/dashboard/work-hours-forecast.html']), sDash);
      await page.close();
    }

    /* ---- スプレッドシート「2026年ファーム売上高・収穫量」（ツールの名前とソースの場所の名前が違う・名前に「・」がある）---- */
    {
      const page = await open(ctx, { canEdit: true, extraTools: [['t32', 'スプレッドシート', '2026年ファーム売上高・収穫量', 'https://docs.google.com/spreadsheets/d/TEST/edit', 'sheet/ファーム売上高・収穫量']] });
      const b = await specBtns(page);
      check('ソースの場所が sheet/ファーム売上高・収穫量 のツールに「仕様を見る」が出る', JSON.stringify(b.filter(x => x[0] === 't32')) === JSON.stringify([['t32', 'specs/sheet-ファーム売上高・収穫量.html']]), b);
      const [pop] = await Promise.all([page.waitForEvent('popup'), page.click('#detail .tbox[data-tool="t32"] a.open.spec')]);
      await pop.waitForLoadState();
      const h1 = await pop.$eval('h1', e => e.textContent).catch(() => '');
      check('押すと新しいタブでファーム売上高・収穫量の仕様書が開く', decodeURIComponent(pop.url()).endsWith('/specs/sheet-ファーム売上高・収穫量.html') && h1.includes('ファーム売上高・収穫量'), [pop.url(), h1]);
      await pop.close();
      await page.close();
    }

    /* ---- GAS「売上高・収穫量 月次タブ作成・対見込週次更新」（gas/farm-sales-monthly/live/Code.js）---- */
    {
      const page = await open(ctx, { canEdit: true, extraTools: [['t33', 'GAS', '売上高・収穫量 月次タブ作成・対見込週次更新', '', 'gas/farm-sales-monthly/live/Code.js']] });
      const b = await specBtns(page);
      check('ソースの場所が gas/farm-sales-monthly/live/Code.js のツールに「仕様を見る」が出る', JSON.stringify(b.filter(x => x[0] === 't33')) === JSON.stringify([['t33', 'specs/gas-farm-sales-monthly.html']]), b);
      const [pop] = await Promise.all([page.waitForEvent('popup'), page.click('#detail .tbox[data-tool="t33"] a.open.spec')]);
      await pop.waitForLoadState();
      const h1 = await pop.$eval('h1', e => e.textContent).catch(() => '');
      check('押すと新しいタブで月次タブ作成・対見込週次更新の仕様書が開く', pop.url().endsWith('/specs/gas-farm-sales-monthly.html') && h1.includes('月次タブ作成・対見込週次更新'), [pop.url(), h1]);
      await pop.close();
      await page.close();
    }

    /* ---- 見るだけの人 ---- */
    {
      const page = await open(ctx, { canEdit: false });
      const b = await specBtns(page);
      check('見るだけの人にも「仕様を見る」が出る', b.filter(x => x[1]).length === 4, b);
      const order = await page.$$eval('#detail .tbox[data-tool="t08"] .row:last-child > *', es => es.map(e => e.textContent.trim()));
      check('見るだけの人：開く → 仕様を見る（変更・削除は出ない）', JSON.stringify(order) === JSON.stringify(['開く ↗', '仕様を見る ↗']), order);
      await page.close();
    }

    /* ---- specs.json が読めない・載っていない ---- */
    {
      const page = await open(ctx, { canEdit: true, specs: 'missing' });
      check('specs.json が読めないときは、どのツールにも出さない（画面はふつうに出る）', (await page.$$('#detail a.open.spec')).length === 0 && (await page.$$('#detail .tbox')).length === 5);
      await page.close();
      const page2 = await open(ctx, { canEdit: true, specs: ['work-hours-forecast.html'] });
      const b = await specBtns(page2);
      check('一覧に載っていないページのツールには出さない', JSON.stringify(b.filter(x => x[1])) === JSON.stringify([['t08', 'specs/work-hours-forecast.html']]), b);
      await page2.close();
    }

    /* ---- マウスの無い機械（スマホ） ---- */
    {
      const m = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const page = await open(m, { canEdit: true });
      const h = await page.$eval('#detail .tbox[data-tool="t08"] a.open.spec', a => Math.round(a.getBoundingClientRect().height));
      check('マウスの無い機械では 30px（「開く」と同じ）', h === 30, h);
      await page.close();
      await m.close();
    }

    /* ---- 仕様書のページ ---- */
    {
      const list = JSON.parse(fs.readFileSync(path.join(DASH, 'specs', 'specs.json'), 'utf8')).pages;
      check('specs.json の一覧に29のページ', JSON.stringify(list) === JSON.stringify(['work-hours-forecast.html', 'gas-kintai-actual.html',
        'harvest-v2.html', 'stock-check.html', 'shiitake-shipment-plan.html', 'work-hours.html', 'site-shift.html', 'shift.html', 'shiitake-project.html', 'info-hub.html',
        'gas-Code.html', 'gas-harvest-weekly-actual.html', 'gas-harvest-forecast-webapp.html', 'gas-staffing-plan-daily-container-count.html',
        'gas-staffing-plan-container-count.html', 'gas-staffing-plan-webapp.html', 'gas-shift-webapp.html', 'gas-germination-container-blocks.html',
        'gas-data-platform-50_温度集計表.html', 'gas-工程カウント.html', 'gas-info-hub-webapp.html', 'gas-data-platform.html', 'gas-tanto-inabe.html',
        'gas-inabe-cultivation-plan.html', 'gas-gunma-cultivation-plan.html', 'gas-nantan-cultivation-plan.html', 'sheet-ファーム勤務時間.html', 'sheet-ファーム売上高・収穫量.html', 'gas-farm-sales-monthly.html']), list);
      // 一覧のページの名前は、ソースの場所から specPageOf で決まる名前と同じ（日本語の名前のページも、ボタンのリンクで開ける）
      {
        const page = await open(ctx, { canEdit: true });
        const names = await page.evaluate(() => ['gas/data-platform/50_温度集計表.gs', 'gas/工程カウント.gs', 'gas/data-platform/live/80_自動実行.js', 'gas/tanto-inabe/live/タブ追加自動.js', 'gas/Code.gs',
          'gas/inabe-cultivation-plan/live/工程カウント_拠点共通.js', 'gas/gunma-cultivation-plan/live/工程カウント_拠点共通.js', 'gas/nantan-cultivation-plan/live/工程カウント_拠点共通.js'].map(specPageOf));
        check('GAS のソースの場所 → 仕様書の名前（日本語の名前・live のフォルダ・Code.gs・3拠点の工程表）', JSON.stringify(names) === JSON.stringify(['gas-data-platform-50_温度集計表.html', 'gas-工程カウント.html', 'gas-data-platform.html', 'gas-tanto-inabe.html', 'gas-Code.html',
          'gas-inabe-cultivation-plan.html', 'gas-gunma-cultivation-plan.html', 'gas-nantan-cultivation-plan.html']) && names.every(n => list.includes(n)), names);
        for (const n of ['gas-工程カウント.html', 'gas-data-platform-50_温度集計表.html']) {
          const st = await page.evaluate(async u => { const r = await fetch(u); return [r.status, (await r.text()).includes('<h1>')]; }, 'specs/' + n);
          check(`日本語の名前のページを、ボタンと同じリンク（specs/${n}）で開ける`, st[0] === 200 && st[1], st);
        }
        await page.close();
      }
      const { PEOPLE, STAFF_ROWS } = require('../kintai-actual/mock');
      const fakeNames = new Set();
      PEOPLE.forEach(p => { fakeNames.add(p.name); fakeNames.add(p.name.replace(/\s/g, '')); });
      STAFF_ROWS.slice(3).forEach(r => { if (r[7]) fakeNames.add(String(r[7])); });
      fakeNames.delete('');
      const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      for (const name of list) {
        const file = path.join(DASH, 'specs', name);
        check(`${name}：ファイルがある`, fs.existsSync(file));
        if (!fs.existsSync(file)) continue;
        const html = fs.readFileSync(file, 'utf8');
        check(`${name}：共通の spec.css を読む・スクリプトは無い`, html.includes('<link rel="stylesheet" href="spec.css">') && !/<script/i.test(html));
        const longId = html.match(/[A-Za-z0-9_-]{25,}/);
        check(`${name}：キー・長い ID（25文字以上の英数字）が無い`, !longId && !/AIza|script\.google\.com\/macros\/s\//.test(html), longId && longId[0]);
        const names = [...fakeNames].filter(n => html.includes(n));
        check(`${name}：テストの偽の名前が入っていない`, names.length === 0, names);
        check(`${name}：先頭にツール名・種類・ソースの場所・書いた日・目的`, /<h1>[^<]+<span class="kind (screen|batch|sheet)">/.test(html) && html.includes('<dt>ソースの場所</dt>') && html.includes('<dt>この仕様書を書いた日</dt>') && html.includes('class="purpose"'));
        check(`${name}：「反映・動くタイミング」「全体の注意点」がある`, html.includes('反映・動くタイミング') && html.includes('全体の注意点'));
        const page = await m.newPage();
        await page.goto(`http://localhost:${PORT}/specs/${name}`);
        const r = await page.evaluate(() => ({
          bg: getComputedStyle(document.body).backgroundColor,
          over: document.documentElement.scrollWidth - window.innerWidth,
          tbls: [...document.querySelectorAll('.tbl')].map(t => [getComputedStyle(t).overflowX, t.scrollWidth > t.clientWidth]),
          bare: [...document.querySelectorAll('table')].filter(t => !t.closest('.tbl')).length,
        }));
        check(`${name}：spec.css が効いている（地の色）`, r.bg === 'rgb(247, 242, 231)', r.bg);
        check(`${name}：スマホの幅でもページが横にはみ出さない`, r.over <= 0, r.over);
        check(`${name}：表は全部、枠（.tbl）の中で横にずらして読める`, r.bare === 0 && r.tbls.length > 0 && r.tbls.every(x => x[0] === 'auto') && r.tbls.some(x => x[1]), r);
        await page.close();
      }
      await m.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  const ng = results.filter(x => !x).length;
  console.log(`\n${results.length - ng} OK / ${ng} NG`);
  process.exit(ng ? 1 : 0);
})();
