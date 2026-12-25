// dashboard/info-hub.html（K_情報管理の画面）の検証。Playwright で開き、Firebase のログインと GAS を偽物に差し替える。
// GAS の偽物が返す中身は、gas/info-hub-webapp.gs の load が実際の「K_情報管理DB」（2026-12-04 の初期データ）から返す形に合わせてある。
// 確かめること：
//  - ログインしていなければログイン画面を出す
//  - カードのツールの行の ↑ ↓：マウスを乗せた行・キーボードで選んだ行だけ見せる（ふだんは見えないが場所は空けておく。名前の幅・行の高さは変わらない）／
//    押すと並びが変わり約1秒で保存（右の詳細の欄も同じ並び）／押してもカードを選ばない／スマホ・絞り込み・検索・見るだけの人では出さない
//  - カードの行の空いたところを押す：詳細を「ツール」タブにして、そのツールの枠を青く囲み、詳細の欄の中で見せる
//  - 詳細の欄がカードの右にあるとき：画面に貼り付け（中だけスクロール）、カードを押してもページは動かない。下にあるときは今までどおり詳細の欄までスクロール
//  - 詳細の「ツール」タブ：枠に開く先の URL・ソースは出さない（「変更」の窓で見る）・枠が低い・ボタン（開く・変更・削除・↑ ↓）は 24px で文字が切れない／
//    マウスの無い機械では 30px（↑ ↓ は 26px）
//  - 見るだけの人：5業務のカード・種類の絞り込み・検索・「開く」（新しいタブ）・詳細の4つのタブが使え、登録・変更・削除・編集のボタンは出ない
//  - 編集できる人：ツールの変更・履歴の手修正・隠した行・メモの保存が、正しい内容で GAS に送られる
//  - 種類「フォルダ」：色つきのラベル・絞り込みボタン、開く先にドライブのフォルダの URL を入れると種類が「フォルダ」になる（ほかの URL では変わらない）
//  - カードの行：名前を押すと新しいタブで開き、詳細は切り替えない（名前以外を押すと切り替える）／「開く」「詳細」ボタンは無い／
//    URL のある名前はいつも青＋下線、マウスを当てると太字／マウスが反応するのは名前の文字の範囲だけ（行の右の空いたところは反応しない）／
//    URL 未登録の名前は灰色で押せず、「URL 未登録」の印は出さない（詳細の欄では「開く」の代わりに「URL 未登録」）／title・Tab と Enter／
//    長い名前でも行が崩れない／マウスが無い画面でも名前の見た目は同じで、行が広い／詳細の欄が見えていなければ、カードを押すと上の端までスクロールする
//  - 並べ替え：カードの ← →（1列のときは ↑ ↓）・詳細のツールの ↑ ↓ で隣とすぐ入れ替える／先頭・最後は押せない／保存中も押せる／
//    最後に押してから約1秒で、そのときの並びを1回だけ送る（業務とツールは別々。同時には送らない。保存中に押したら終わってからもう1回）／
//    「保存中…」→「並び順を保存しました」／保存が終わる前に閉じると警告／失敗したらシートの並びに戻して読み直す／見るだけの人・絞り込み中・検索中・GAS が canReorder を返さないときはボタンを出さない
//  - GAS のエラーを画面に出す／ツール名などに HTML を入れても文字のまま出る／http(s) 以外の URL はリンクにしない
//  - ツールとパネルのつながり（links）：1つのツールが2つのパネルに出る・links の方を使う・どこにも出ていないツールは出さない／
//    履歴はツールの行を出ている全部のパネルに出す（パネルに足した・外したの行はそのパネルだけ）・最終更新も同じ／
//    並べ替えはパネルごと／変更の窓は開いたパネルを送る／削除の確認に出ているパネル／業務の削除の確認の文
// 実行：node tests/info-hub/verify_info_hub_page.js （dashboard の配信はこのテストが自分で行う。ポート 8813）
//       --links を付けると、GAS が「ツール_業務」タブで動いているときの返事（links・linkTab・businessIds つき）で、同じテストを全部動かす
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const PORT = 8813;
const DASH = path.join(__dirname, '..', '..', 'dashboard');
const GAS_URL = 'https://script.google.com/macros/s/TEST_INFO_HUB/exec';
const LINKS = process.argv.includes('--links');
// 「ツール_業務」タブで動いている GAS の load の返事にする（移し替えた直後と同じ1対1。links が書いてあればそのまま）
function withLinks(d) {
  if (!d || d.status !== 'ok' || d.links) return d;
  const rank = Object.fromEntries(d.businesses.map((b, i) => [b.id, i]));
  const links = d.tools.filter(t => t.businessId in rank).map(t => ({ toolId: t.id, businessId: t.businessId, order: t.order }))
    .sort((a, b) => (rank[a.businessId] - rank[b.businessId]) || (a.order - b.order));
  return Object.assign({}, d, { linkTab: true, multiPanel: true, links, tools: d.tools.map(t => Object.assign({}, t, { businessIds: t.businessId in rank ? [t.businessId] : [] })) });
}
const results = [];
// 窓の「出すパネル」でレ点の付いている業務（PR②で業務のプルダウンをレ点の一覧にしたため、前のプルダウンの値の代わりに使う）
const picked = page => page.$$eval('#bizPickList input:checked', els => els.map(e => e.value).join(','));
function check(name, ok, detail) { results.push(!!ok); console.log(`${ok ? 'OK  ' : 'NG  '} ${name}${ok ? '' : '  → ' + JSON.stringify(detail)}`); }

// load の返事（実際の初期データ：5業務・20ツール）
function baseData(canEdit) {
  const T = (id, b, type, name, url, source, order) => ({ id, businessId: b, type, name, url, source, order, updatedAt: '', updatedBy: '' });
  return {
    status: 'ok',
    me: { email: canEdit ? 'user1@example.com' : 'staff@example.com', canEdit, canReorder: canEdit }, // GAS は編集できる人に canReorder を付ける
    repo: 'rikeda-code/shiitake-iot',
    githubImported: '2026-12-04 05:00',
    toolTypes: ['ダッシュボード', 'スプレッドシート', 'GAS', 'PDF', '画像', 'フォルダ', 'その他'],
    businesses: [['b1', '収穫管理'], ['b2', '出荷・在庫'], ['b3', '工数・要員計画'], ['b4', 'シフト'], ['b5', '栽培・発芽']].map(([id, name], i) => ({ id, name, order: i + 1, updatedAt: '', updatedBy: '' })),
    tools: [
      T('t01', 'b1', 'ダッシュボード', '収穫状況ダッシュボード Plus', 'https://shiitake-iot.web.app/harvest-v2.html', 'dashboard/harvest-v2.html', 1),
      T('t02', 'b1', 'ダッシュボード', '収穫量・菌床数ダッシュボード', 'https://shiitake-iot.web.app/harvest-dashboard.html', 'dashboard/harvest-dashboard.html', 2),
      T('t03', 'b1', 'GAS', '菌床数データ配信', '', 'gas/Code.gs', 3),
      T('t04', 'b1', 'GAS', '収穫予実 実績の取込', '', 'gas/harvest-weekly-actual.gs', 4),
      T('t05', 'b2', 'ダッシュボード', '在庫検証ダッシュボード', 'https://shiitake-iot.web.app/stock-check.html', 'dashboard/stock-check.html', 1),
      T('t06', 'b2', 'ダッシュボード', '日々の過不足確認シート', 'https://shiitake-iot.web.app/shiitake-shipment-plan.html', 'dashboard/shiitake-shipment-plan.html', 2),
      T('t07', 'b2', 'ダッシュボード', '出荷・在庫・収穫予測（いなべ）', 'https://shiitake-iot.web.app/shipment-inventory.html', 'dashboard/shipment-inventory.html', 3),
      T('t08', 'b3', 'ダッシュボード', '直近工数計画ダッシュボード', 'https://shiitake-iot.web.app/work-hours-forecast.html', 'dashboard/work-hours-forecast.html', 1),
      T('t09', 'b3', 'ダッシュボード', '勤務時間ダッシュボード', 'https://shiitake-iot.web.app/work-hours.html', 'dashboard/work-hours.html', 2),
      T('t10', 'b3', 'GAS', '収穫見込（手入力）Webアプリ', '', 'gas/harvest-forecast-webapp.gs', 3),
      T('t11', 'b3', 'GAS', '要員計画 日次コンテナ数', '', 'gas/staffing-plan-daily-container-count.gs', 4),
      T('t12', 'b3', 'GAS', '要員計画 コンテナ数', '', 'gas/staffing-plan-container-count.gs', 5),
      T('t13', 'b3', 'GAS', '要員計画 Webアプリ', '', 'gas/staffing-plan-webapp.gs', 6),
      T('t14', 'b4', 'ダッシュボード', '拠点シフト表', 'https://shiitake-iot.web.app/site-shift.html', 'dashboard/site-shift.html', 1),
      T('t15', 'b4', 'ダッシュボード', '配送シフト管理', 'https://shiitake-iot.web.app/shift.html', 'dashboard/shift.html', 2),
      T('t16', 'b4', 'GAS', '拠点シフト表 Webアプリ', '', 'gas/shift-webapp.gs', 3),
      T('t17', 'b5', 'ダッシュボード', '椎茸栽培標準化プロジェクト', 'https://shiitake-iot.web.app/shiitake-project.html', 'dashboard/shiitake-project.html', 1),
      T('t18', 'b5', 'GAS', '発芽進捗 号機の取込', '', 'gas/germination-container-blocks.gs', 2),
      T('t19', 'b5', 'GAS', '温度集計表', '', 'gas/data-platform/50_温度集計表.gs', 3),
      T('t20', 'b5', 'GAS', '工程カウント', '', 'gas/工程カウント.gs', 4),
    ],
    specs: [{ toolId: 't05', purpose: '在庫の数を確かめる', data: 'DB共有の月ごとのタブ', usage: '拠点ボタン → 日付を選ぶ', updatedAt: '2026-12-04 10:00', updatedBy: 'user1@example.com' }],
    history: [
      { id: 'h3', at: '2026-12-04 10:00', businessId: 'b2', toolId: 't05', origin: 'GitHub', op: '変更', text: '拠点ボタンの位置を変更（手で直した）', by: 'mkodama-dotcom', pr: '594', commit: 'aaa594', autoText: '在庫検証ダッシュボード：拠点の切り替えボタンをタイトルのすぐ右に並べる', editedBy: 'user1@example.com', editedAt: '2026-12-04 11:00', hidden: false },
      { id: 'h2', at: '2026-12-02 09:00', businessId: 'b2', toolId: 't05', origin: '画面', op: '変更', text: '「在庫検証ダッシュボード」を変更（開く先URL）', by: 'user1@example.com', pr: '', commit: '', autoText: '「在庫検証ダッシュボード」を変更（開く先URL）', editedBy: '', editedAt: '', hidden: true },
      { id: 'h1', at: '2026-11-16 14:30', businessId: 'b2', toolId: 't05', origin: 'GitHub', op: '変更', text: '在庫検証：群馬の過積載に A3・B8 を追加（+10.7% → +10.4%）', by: 'rikeda-code', pr: '559', commit: 'aaa559', autoText: '在庫検証：群馬の過積載に A3・B8 を追加（+10.7% → +10.4%）', editedBy: '', editedAt: '', hidden: false },
    ],
    memos: [{ id: 'm1', businessId: 'b2', text: '群馬の過積載の基準を 1月に見直す', by: 'user1@example.com', at: '2026-12-04 09:00', updatedAt: '2026-12-04 09:00' }],
  };
}

const FAKE_FIREBASE = `
window.firebase = (function () {
  const user = window.__FAKE_USER ? { email: window.__FAKE_USER, getIdToken: async () => 'tok-' + window.__FAKE_USER } : null;
  const auth = { currentUser: user, onAuthStateChanged(cb) { setTimeout(() => cb(user), 0); }, signInWithPopup: async () => {}, signInWithRedirect() {}, signOut: async () => {} };
  function GoogleAuthProvider() { this.setCustomParameters = () => {}; }
  const f = { initializeApp() {}, auth: () => auth };
  f.auth.GoogleAuthProvider = GoogleAuthProvider;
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

async function open(browser, opt) {
  const page = await browser.newPage(Object.assign({ viewport: { width: 1360, height: 900 } }, opt.page || {})); // opt.page：画面の大きさ・タッチなど
  const posts = [];
  let data = opt.data || baseData(!!opt.canEdit);
  await page.addInitScript(([u, gas]) => { window.__FAKE_USER = u; window.__INFO_GAS_URL = gas; }, [opt.user === undefined ? (opt.canEdit ? 'user1@example.com' : 'staff@example.com') : opt.user, GAS_URL]);
  await page.route('https://www.gstatic.com/**', r => r.fulfill({ contentType: 'text/javascript', body: r.request().url().includes('firebase-app') ? FAKE_FIREBASE : '' }));
  await page.route('https://fonts.googleapis.com/**', r => r.fulfill({ body: '' }));
  await page.route(GAS_URL, async r => {
    const body = JSON.parse(r.request().postData());
    posts.push(body);
    if (opt.handle) { const done = await opt.handle(body, r); if (done) return; } // テストごとに返事を変える（待たせる・失敗させる）
    if (opt.fail && body.action === opt.fail) return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'error', message: '編集できる人ではありません（見ることだけできます）' }) });
    if (body.action === 'load') return r.fulfill({ contentType: 'application/json', body: JSON.stringify(LINKS ? withLinks(data) : data) });
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok', id: body.id || 'new1' }) });
  });
  await page.goto(`http://localhost:${PORT}/info-hub.html`);
  return { page, posts, setData: d => { data = d; } };
}

(async () => {
  const srv = await serve();
  const browser = await chromium.launch();
  try {
    /* ---- ログインしていない ---- */
    {
      const { page, posts } = await open(browser, { user: null });
      await page.waitForTimeout(300);
      check('ログインしていなければログイン画面を出し、GAS は呼ばない', await page.isVisible('#login') && posts.length === 0, posts);
      await page.close();
    }

    /* ---- 見るだけの人 ---- */
    {
      const { page, posts } = await open(browser, { canEdit: false });
      await page.waitForSelector('article.card');
      check('読み込みはログインのトークンを付けて送る', posts[0].action === 'load' && posts[0].idToken === 'tok-staff@example.com', posts[0]);
      const cards = await page.$$eval('article.card', els => els.map(e => [e.querySelector('h2').textContent, e.querySelectorAll('.trow').length, e.querySelector('.row span').textContent]));
      check('5業務のカードと、それぞれのツールの数', JSON.stringify(cards) === JSON.stringify([['収穫管理', 4, '4件'], ['出荷・在庫', 3, '3件'], ['工数・要員計画', 6, '6件'], ['シフト', 3, '3件'], ['栽培・発芽', 4, '4件']]), cards);
      check('見るだけの人には「見るだけ」と出る', (await page.textContent('#who')).includes('見るだけ'));
      const editBtns = await page.$$eval('[data-tool-new],[data-tool-edit],[data-tool-delete],[data-biz-rename],[data-biz-delete],#addBizBtn:not([hidden])', e => e.length);
      check('見るだけの人には登録・変更・削除のボタンを出さない', editBtns === 0, editBtns);
      const link = await page.$eval('article.card[data-biz="b2"] a.nm', a => [a.href, a.target, a.rel]);
      check('「開く」は新しいタブで開く', link[0] === 'https://shiitake-iot.web.app/stock-check.html' && link[1] === '_blank' && link[2] === 'noopener', link);
      check('カード：URL のない GAS に「URL 未登録」の印は出さない', !(await page.textContent('article.card[data-biz="b1"]')).includes('URL 未登録') && (await page.$$('.nourl-mark')).length === 0);

      await page.click('.chip[data-filter="GAS"]');
      const gasCards = await page.$$eval('article.card', els => els.map(e => e.querySelector('h2').textContent + ':' + e.querySelectorAll('.trow').length));
      check('種類で絞り込む（GAS がない業務のカードは消える。件数は全部の数のまま）', JSON.stringify(gasCards) === JSON.stringify(['収穫管理:2', '工数・要員計画:4', 'シフト:1', '栽培・発芽:3']), gasCards);
      await page.click('.chip[data-filter="すべて"]');
      await page.fill('#q', '過不足');
      const qCards = await page.$$eval('article.card', els => els.map(e => e.querySelector('h2').textContent + ':' + e.querySelectorAll('.trow').length));
      check('検索（ツール名）', JSON.stringify(qCards) === JSON.stringify(['出荷・在庫:1']), qCards);
      await page.fill('#q', '1月に見直す');
      const mCards = await page.$$eval('article.card h2', els => els.map(e => e.textContent));
      check('検索（メモ）', JSON.stringify(mCards) === JSON.stringify(['出荷・在庫']), mCards);
      await page.fill('#q', '');

      await page.click('article.card[data-biz="b2"] h2');
      check('詳細：選んだ業務が出る', (await page.textContent('#detail h2')) === '出荷・在庫' && await page.$eval('article.card[data-biz="b2"]', e => e.classList.contains('sel')));
      check('詳細：ツールのタブに3つ', (await page.$$('#detail .tbox')).length === 3);
      await page.click('[data-tab="spec"]');
      const spec = await page.textContent('#detail dl.spec');
      check('仕様のタブ：目的・データ・使い方・ソースのリンク', spec.includes('在庫の数を確かめる') && spec.includes('DB共有の月ごとのタブ') && spec.includes('dashboard/stock-check.html')
        && await page.$eval('#detail dl.spec a[href*="github.com"]', a => a.href) === 'https://github.com/rikeda-code/shiitake-iot/blob/main/dashboard/stock-check.html', spec);
      await page.selectOption('#specSel', 't06');
      check('仕様のタブ：ツールを切り替えると、未記入は（未記入）と出る', (await page.textContent('#detail dl.spec')).includes('（未記入）'));
      await page.click('[data-tab="history"]');
      const hist = await page.$$eval('#detail .hist li', els => els.map(e => e.textContent.replace(/\s+/g, ' ')));
      check('履歴のタブ：隠した行は出ない（新しい順に2行）', hist.length === 2 && hist[0].includes('2026-12-04 10:00') && hist[1].includes('2026-11-16 14:30'), hist);
      check('履歴のタブ：自動（GitHub）・PR のリンク・手修正の印', hist[0].includes('自動（GitHub）') && hist[0].includes('手修正 user1@example.com 2026-12-04 11:00')
        && await page.$eval('#detail .hist a', a => a.href) === 'https://github.com/rikeda-code/shiitake-iot/pull/594', hist[0]);
      check('見るだけの人には履歴の編集ボタンを出さない', (await page.$$('[data-hist-edit],[data-hist-add],[data-memo-add]')).length === 0);
      await page.check('#showHidden');
      check('「隠した行も見る」で隠した行が出る', (await page.$$('#detail .hist li')).length === 3 && (await page.$$('#detail .hist li.hid')).length === 1);
      await page.click('[data-tab="memo"]');
      check('メモのタブ：メモと書いた人が出る', (await page.textContent('#detail .memo')).includes('群馬の過積載の基準を 1月に見直す') && (await page.textContent('#detail .memo')).includes('user1@example.com'));
      check('見るだけの人は GAS に読み込み以外を送っていない', posts.every(p => p.action === 'load'), posts.map(p => p.action));
      await page.close();
    }

    /* ---- 編集できる人 ---- */
    {
      const { page, posts } = await open(browser, { canEdit: true });
      await page.waitForSelector('article.card');
      check('編集できる人には「編集できる人」と登録ボタンが出る', (await page.textContent('#who')).includes('編集できる人') && await page.isVisible('#addBizBtn') && await page.isVisible('[data-tool-new]'));
      await page.click('article.card[data-biz="b2"] h2');
      if (process.env.SHOT_DIR) { // 画面を保存して目で確かめるとき：SHOT_DIR=フォルダ
        await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'info-hub-home.png'), fullPage: true });
        await page.click('[data-tab="history"]');
        await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'info-hub-history.png'), fullPage: true });
        await page.setViewportSize({ width: 390, height: 844 });
        await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'info-hub-phone.png') });
        await page.setViewportSize({ width: 1360, height: 900 });
        await page.click('[data-tab="tools"]');
      }
      // 詳細の「ツール」タブ：枠に URL・ソースは出さない。ボタンは 24px で文字が切れない。枠は低い
      await page.click('[data-tab="tools"]');
      const tb = await page.$eval('#detail .tbox[data-tool="t05"]', e => {
        const hs = [...e.querySelectorAll('a.open, .btn.small, .mv button')].map(b => ({ t: b.textContent.trim(), h: b.getBoundingClientRect().height, fs: getComputedStyle(b).fontSize,
          fit: b.scrollWidth <= b.clientWidth + 0.5 && b.scrollHeight <= b.clientHeight + 0.5 }));
        return { text: e.textContent, where: e.querySelectorAll('.where').length, h: e.getBoundingClientRect().height, btns: hs };
      });
      check('ツールの枠：開く先の URL・ソースの行が無い', tb.where === 0 && !tb.text.includes('stock-check.html') && !tb.text.includes('ソース：'), tb.text);
      check('ツールの枠：開く・仕様を見る・変更・削除・↑ ↓ は 24px（文字は 12px）、文字が切れない', tb.btns.map(b => b.t).join(',') === '↑,↓,開く ↗,仕様を見る ↗,変更,削除' &&tb.btns.every(b => b.h === 24 && b.fit) && tb.btns.filter(b => b.t.length > 1).every(b => b.fs === '12px'), tb.btns);
      check('ツールの枠：高さが低い（URL の行とボタンの余白がなくなり 80px 以下）', tb.h <= 80, tb.h);
      // 「ほかにも出ているパネル」の行（残す）がある枠はその行の分（行の高さ＋間 6px）を、名前が長くて折り返す枠は2行目の分を引いて比べる
      const tbOther = await page.$$eval('#detail .tbox', els => els.map(e => { const si = e.querySelector('.shown-in'), nm = e.querySelector('.row').getBoundingClientRect().height; return Math.round(e.getBoundingClientRect().height - (si ? si.getBoundingClientRect().height + 6 : 0) - Math.max(0, nm - 26)); }));
      check('ツールの枠：ほかの枠も同じく低い（「ほかにも出ているパネル」の行と、長い名前の2行目の分を除いて 80px 以下）', tbOther.every(h => h <= 80), tbOther);
      check('ほかのところの小さいボタン（.btn.small）は 30px のまま', await page.$eval('[data-biz-rename]', b => b.getBoundingClientRect().height) === 30);
      if (process.env.SHOT_DIR) await page.locator('#detail').screenshot({ path: path.join(process.env.SHOT_DIR, 'tool-pane-pc.png') });
      await page.click('[data-tool-edit="t05"]');
      check('変更の窓で開く先の URL とソースが見られる', await page.inputValue('#toolForm [name=url]') === 'https://shiitake-iot.web.app/stock-check.html' && await page.inputValue('#toolForm [name=source]') === 'dashboard/stock-check.html'
        && await page.isVisible('#toolForm [name=url]') && await page.isVisible('#toolForm [name=source]'));
      check('変更のダイアログに今の内容が入る', await page.inputValue('#toolForm [name=name]') === '在庫検証ダッシュボード' && await page.inputValue('#toolForm [name=purpose]') === '在庫の数を確かめる'
        && await picked(page) === 'b2' && await page.isVisible('#toolDelBtn'));
      await page.fill('#toolForm [name=url]', 'https://shiitake-iot.web.app/stock-check.html?v=2');
      await page.fill('#toolForm [name=reason]', 'URL を差し替え');
      await page.click('#toolSaveBtn');
      await page.waitForFunction(() => document.getElementById('toolDlg').open === false);
      const save = posts.find(p => p.action === 'saveTool');
      check('保存すると、ツール・仕様・理由をまとめて送る', save && save.tool.id === 't05' && save.tool.url === 'https://shiitake-iot.web.app/stock-check.html?v=2' && save.tool.businessId === 'b2'
        && save.tool.type === 'ダッシュボード' && save.spec.purpose === '在庫の数を確かめる' && save.reason === 'URL を差し替え' && save.idToken === 'tok-user1@example.com', save);
      await page.waitForTimeout(200);
      check('保存のあと読み直す', posts.filter(p => p.action === 'load').length === 2, posts.map(p => p.action));

      await page.click('[data-tool-new]');
      check('新しい登録では業務に今の業務が選ばれ、削除ボタンは出ない', await picked(page) === 'b2' && !(await page.isVisible('#toolDelBtn')) && await page.inputValue('#toolForm [name=name]') === '');
      await page.click('#toolDlg [data-close]');

      await page.click('[data-tab="history"]');
      check('手で直した行には「元に戻す」が出る、直していない行には出ない', (await page.$$('[data-hist-revert="h3"]')).length === 1 && (await page.$$('[data-hist-revert="h1"]')).length === 0);
      await page.click('[data-hist-edit="h1"]');
      await page.fill('#histText', '群馬の過積載に A3・B8 を追加（手で補足）');
      await page.click('[data-hist-save="h1"]');
      await page.waitForTimeout(200);
      const ed = posts.find(p => p.action === 'editHistory');
      check('履歴の手修正を送る', ed && ed.id === 'h1' && ed.text === '群馬の過積載に A3・B8 を追加（手で補足）', ed);
      await page.click('[data-hist-hide="h1"]');
      await page.waitForTimeout(200);
      const hd = posts.find(p => p.action === 'hideHistory');
      check('「隠す」を送る', hd && hd.id === 'h1' && hd.hidden === true, hd);
      await page.click('summary');
      await page.selectOption('#histTool', 't06');
      await page.fill('#histNew', 'Apps Script で再デプロイ');
      await page.click('[data-hist-add]');
      await page.waitForTimeout(200);
      const ad = posts.find(p => p.action === 'addHistory');
      check('履歴を手で書き足す', ad && ad.businessId === 'b2' && ad.toolId === 't06' && ad.text === 'Apps Script で再デプロイ', ad);

      await page.click('[data-tab="memo"]');
      await page.fill('#memoNew', '来月の棚卸しで確認');
      await page.click('[data-memo-add]');
      await page.waitForTimeout(200);
      const mm = posts.find(p => p.action === 'saveMemo');
      check('メモを保存する', mm && mm.businessId === 'b2' && mm.text === '来月の棚卸しで確認' && !mm.id, mm);
      await page.close();
    }

    /* ---- 種類「フォルダ」 ---- */
    {
      // 実際に登録されているフォルダ（収穫管理表フォルダ）を「フォルダ」にした状態
      const d = baseData(true);
      d.tools.push({ id: 't4247fb4513', businessId: 'b1', type: 'フォルダ', name: '収穫管理表フォルダ', url: 'https://drive.google.com/drive/folders/1PU6S5OGTJgaQ6hP07aaGmcNfGS1Kuxf4', source: '', order: 5, updatedAt: '', updatedBy: '' });
      const { page, posts } = await open(browser, { canEdit: true, data: d });
      await page.waitForSelector('article.card');
      const chips = await page.$$eval('.chip', els => els.map(e => e.textContent));
      check('フォルダ：絞り込みボタンが「画像」と「その他」の間に出る', chips.join(',') === 'すべて,ダッシュボード,スプレッドシート,GAS,PDF,画像,フォルダ,その他', chips);
      const lab = await page.$eval('article.card[data-biz="b1"] .badge.b-フォルダ', e => [e.textContent, getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
      check('フォルダ：ラベルは黄色（背景 #fef9c3・文字 #854d0e）', lab[0] === 'フォルダ' && lab[1] === 'rgb(254, 249, 195)' && lab[2] === 'rgb(133, 77, 14)', lab);
      const gasLab = await page.$eval('article.card[data-biz="b1"] .badge.b-GAS', e => getComputedStyle(e).backgroundColor);
      check('フォルダ：GAS のラベル（オレンジ）とは色が違う', gasLab !== lab[1], gasLab);
      await page.click('.chip[data-filter="フォルダ"]');
      const fCards = await page.$$eval('article.card', els => els.map(e => e.querySelector('h2').textContent + ':' + e.querySelectorAll('.trow').length));
      check('フォルダ：絞り込むと、フォルダのある業務だけが出る', JSON.stringify(fCards) === JSON.stringify(['収穫管理:1']), fCards);
      check('フォルダ：「開く」でフォルダが新しいタブに出る', await page.$eval('article.card[data-biz="b1"] .b-フォルダ + a.nm', a => a.href + '|' + a.target) === 'https://drive.google.com/drive/folders/1PU6S5OGTJgaQ6hP07aaGmcNfGS1Kuxf4|_blank');
      await page.click('.chip[data-filter="すべて"]');

      // 入力画面：URL を入れたときの種類の自動切り替え
      await page.click('[data-tool-new]');
      check('入力画面：開く先の説明に「フォルダ」が入っている', (await page.textContent('#toolForm .help')).includes('ドライブの PDF／画像／フォルダの URL'));
      const sel = () => page.inputValue('#toolForm [name=type]');
      await page.selectOption('#toolForm [name=type]', 'スプレッドシート');
      await page.fill('#toolForm [name=url]', 'https://docs.google.com/spreadsheets/d/1nnK4G_L_RbJMvhDmlxsdUnqMjmbc8QFyTKI7EBbIP6g/edit');
      check('入力画面：フォルダ以外の URL では種類を変えない', await sel() === 'スプレッドシート', await sel());
      await page.fill('#toolForm [name=url]', 'https://drive.google.com/drive/folders/1WjzId59AFIVeQRt8oo6UmAA7zEjKmrY0');
      check('入力画面：ドライブのフォルダの URL を入れると種類が「フォルダ」になる', await sel() === 'フォルダ', await sel());
      await page.selectOption('#toolForm [name=type]', 'その他');
      await page.type('#toolForm [name=url]', '?usp=sharing');
      check('入力画面：そのあと手で変えた種類は、URL を書き足しても戻さない', await sel() === 'その他', await sel());
      await page.fill('#toolForm [name=url]', '');
      await page.type('#toolForm [name=url]', 'https://drive.google.com/drive/folders/abc');
      check('入力画面：1文字ずつ打ち込んでも、フォルダの URL になった所で「フォルダ」になる', await sel() === 'フォルダ', await sel());
      await page.fill('#toolForm [name=name]', '担当号機収穫管理フォルダ');
      await page.click('#toolSaveBtn');
      await page.waitForFunction(() => document.getElementById('toolDlg').open === false);
      const sv = posts.find(p => p.action === 'saveTool');
      check('入力画面：「フォルダ」で保存を送る', sv && sv.tool.type === 'フォルダ' && sv.tool.url === 'https://drive.google.com/drive/folders/abc', sv);

      // 今「スプレッドシート」で登録されているフォルダを開いても、種類はそのまま（URL を入れたときだけ動く）
      d.tools.push({ id: 'ta955f1494c', businessId: 'b1', type: 'スプレッドシート', name: '担当号機収穫管理フォルダ', url: 'https://drive.google.com/drive/folders/1WjzId59AFIVeQRt8oo6UmAA7zEjKmrY0', source: '', order: 6, updatedAt: '', updatedBy: '' });
      await page.waitForTimeout(200);
      await page.evaluate(() => load());
      await page.click('article.card[data-biz="b1"] h2');
      await page.click('[data-tool-edit="ta955f1494c"]');
      check('変更の画面を開いただけでは、種類を変えない', await sel() === 'スプレッドシート', await sel());
      await page.click('#toolDlg [data-close]');
      await page.close();
    }
    {
      // GAS を再デプロイする前（種類の一覧に「フォルダ」がない）なら、フォルダの URL でも種類を変えない
      const d = baseData(true);
      d.toolTypes = d.toolTypes.filter(t => t !== 'フォルダ');
      const { page } = await open(browser, { canEdit: true, data: d });
      await page.waitForSelector('article.card');
      await page.click('[data-tool-new]');
      await page.fill('#toolForm [name=url]', 'https://drive.google.com/drive/folders/abc');
      check('GAS が「フォルダ」を返さないときは、種類を変えない（空にしない）', await page.inputValue('#toolForm [name=type]') === 'ダッシュボード');
      await page.close();
    }

    /* ---- カードの行（名前を押して開く）・「詳細」ボタンなし・詳細の欄へのスクロール ---- */
    {
      const d = baseData(true);
      d.tools.find(t => t.id === 't07').name = '出荷・在庫・収穫予測（いなべ）週次の見通しと過不足の確認';
      const { page, posts } = await open(browser, { canEdit: true, data: d });
      // 開いた先は通信しない
      await page.context().route(/^https:\/\/(shiitake-iot\.web\.app|docs\.google\.com|drive\.google\.com)\//, r => r.fulfill({ contentType: 'text/html', body: '<title>開いた先</title>' }));
      await page.waitForSelector('article.card');
      const detailName = () => page.textContent('#detail h2');
      const link = 'article.card[data-biz="b2"] a.nm >> nth=0';

      check('カード：「詳細」ボタンが無い', (await page.$$('[data-pick]')).length === 0 && !(await page.$$eval('article.card button', bs => bs.some(b => b.textContent.trim() === '詳細'))));
      check('カード：各行の「開く ↗」ボタンが無い（詳細の欄の大きな「開く ↗」は残る）', (await page.$$('article.card a.open')).length === 0 && (await page.$$('#detail a.open.big')).length > 0);
      const a = await page.$eval(link, e => ({ tag: e.tagName, text: e.textContent, href: e.href, target: e.target, rel: e.rel, title: e.title }));
      check('カード：URL のあるツールは名前がリンク（新しいタブ・noopener・title に名前）', a.tag === 'A' && a.text === '在庫検証ダッシュボード' && a.href === 'https://shiitake-iot.web.app/stock-check.html'
        && a.target === '_blank' && a.rel === 'noopener' && a.title === '在庫検証ダッシュボード', a);

      // 行の高さ・行の間
      const m = await page.$eval('article.card[data-biz="b2"]', c => { const r = [...c.querySelectorAll('.trow')].map(e => e.getBoundingClientRect()); return { h: r[0].height, gap: r[1].top - r[0].bottom }; });
      check('カード：1行 26px・行の間 2px', m.h === 26 && m.gap === 2, m);

      // マウスを当てたとき
      const style = () => page.$eval(link, e => { const s = getComputedStyle(e); return [s.color, s.textDecorationLine, s.cursor, s.fontWeight].join(' / '); });
      const before = await style();
      check('名前：URL があれば、ふだんから青い文字＋下線（太字ではない）', before === 'rgb(29, 78, 216) / underline / pointer / 400', before);
      // 反応する範囲：名前の文字の範囲だけ。行の右の空いたところは名前ではない
      // 名前の右に空いたところがある行（名前が短い行）で測る。右端の ↑ ↓ の場所の手前までが空いたところ
      const span = await page.$$eval('article.card a.nm', es => { const e = es.reduce((a, x) => (x.textContent.length < a.textContent.length ? x : a)), r = e.getBoundingClientRect(), tr = e.closest('.trow'), row = tr.getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(e);
        const mv = tr.querySelector('.tmv'), end = mv ? mv.getBoundingClientRect().left : row.right;
        const x = Math.round((r.right + end) / 2), y = Math.round(row.top + row.height / 2), hit = document.elementFromPoint(x, y);
        return { name: e.textContent, nameW: r.width, textW: g.getBoundingClientRect().width, end, nameRight: r.right, x, y, hitIsName: !!(hit && hit.closest('a.nm')), hitIsBtn: !!(hit && hit.closest('button')) }; });
      check('名前の幅は文字の長さだけ（行の右端まで伸びない）', Math.abs(span.nameW - span.textW) <= 1 && span.end - span.nameRight > 5, span);
      await page.mouse.move(span.x, span.y);
      const offName = await page.$$eval('article.card a.nm', es => { const e = es.reduce((a, x) => (x.textContent.length < a.textContent.length ? x : a)); return getComputedStyle(e).fontWeight; });
      check('行の右の空いたところにマウスを乗せても、名前は反応しない（太字にならない）', !span.hitIsName && !span.hitIsBtn && offName === '400', [span, offName]);
      await page.hover(link);
      const hovered = await style();
      check('名前：マウスを当てると、青＋下線に加えて太字・指の形のカーソル', hovered === 'rgb(29, 78, 216) / underline / pointer / 700', hovered);
      if (process.env.SHOT_DIR) await page.locator('article.card[data-biz="b2"]').screenshot({ path: path.join(process.env.SHOT_DIR, 'card-row-hover.png') });
      const badgeCursor = await page.$eval('article.card[data-biz="b2"] .badge', e => getComputedStyle(e).cursor);
      check('名前：ラベルにマウスを当てても指の形にはならない（押せるのは名前だけ）', badgeCursor !== 'pointer', badgeCursor);

      // 名前を押す → 新しいタブで開く。詳細は切り替わらない
      await page.click('article.card[data-biz="b3"] h2');
      check('カード：名前以外（見出し）を押すと詳細が切り替わる', await detailName() === '工数・要員計画');
      const [pop] = await Promise.all([page.waitForEvent('popup'), page.click(link)]);
      await page.waitForTimeout(200);
      check('名前を押すと新しいタブで開き、詳細は切り替わらない', pop.url() === 'https://shiitake-iot.web.app/stock-check.html' && await detailName() === '工数・要員計画', [pop.url(), await detailName()]);
      await pop.close();
      await page.click('article.card[data-biz="b2"] .badge >> nth=0');
      check('カード：名前以外（ラベル）を押すと詳細が切り替わる', await detailName() === '出荷・在庫');

      // URL 未登録
      const nu = await page.$eval('article.card[data-biz="b1"] .trow:nth-child(3)', r => {
        const nm = r.querySelector('.nm'), mk = r.querySelector('.nourl-mark'), s = getComputedStyle(nm);
        return { tag: nm.tagName, text: nm.textContent, color: s.color, cursor: s.cursor, deco: s.textDecorationLine, mark: !!mk, row: r.textContent, links: r.querySelectorAll('a').length };
      });
      check('URL 未登録：名前はリンクでなく灰色の文字だけ（下線なし）、「URL 未登録」の印は出さない', nu.tag === 'SPAN' && nu.text === '菌床数データ配信' && nu.color === 'rgb(75, 85, 99)' && nu.cursor !== 'pointer'
        && nu.deco === 'none' && !nu.mark && !nu.row.includes('URL 未登録') && nu.links === 0, nu);
      const pagesBefore = page.context().pages().length;
      await page.click('article.card[data-biz="b1"] .nm.nolink >> nth=0');
      await page.waitForTimeout(200);
      check('URL 未登録：名前を押すと何も開かず、詳細が切り替わる', await detailName() === '収穫管理' && page.context().pages().length === pagesBefore);
      const nb = await page.$eval('#detail .tbox[data-tool="t03"]', e => ({ nourl: (e.querySelector('.nourl') || {}).textContent, open: e.querySelectorAll('a.open:not(.spec)').length, spec: [...e.querySelectorAll('a.open.spec')].map(a => a.textContent.trim()), where: e.querySelectorAll('.where').length }));
      check('詳細の欄：URL の無いツールは「開く」の代わりに「URL 未登録」（URL の行は無い。仕様書があれば「仕様を見る」は出る）', nb.nourl === 'URL 未登録' && nb.open === 0 && JSON.stringify(nb.spec) === JSON.stringify(['仕様を見る ↗']) && nb.where === 0, nb);

      // 長い名前
      const ln = await page.$eval('article.card[data-biz="b2"] .trow:nth-child(3) .nm', e => ({ title: e.title, cut: e.scrollWidth > e.clientWidth }));
      check('長い名前は「…」で切れ、title に全部の名前が残る', ln.cut && ln.title === '出荷・在庫・収穫予測（いなべ）週次の見通しと過不足の確認', ln);
      const lr = await page.$eval('article.card[data-biz="b2"] .trow:nth-child(3)', r => { const b = r.getBoundingClientRect(), c = r.closest('article.card').getBoundingClientRect(), n = r.querySelector('.nm').getBoundingClientRect();
        return { h: b.height, inCard: b.right <= c.right && n.right <= b.right + 0.5, oneLine: n.height < 22 }; });
      check('長い名前でも行が崩れない（1行 26px・カードからはみ出さない）', lr.h === 26 && lr.inCard && lr.oneLine, lr);
      await page.hover('article.card[data-biz="b2"] .trow:nth-child(3) a.nm');
      const lr2 = await page.$eval('article.card[data-biz="b2"] .trow:nth-child(3)', r => ({ h: r.getBoundingClientRect().height, w: getComputedStyle(r.querySelector('.nm')).fontWeight }));
      check('長い名前にマウスを当てて太字になっても、行は崩れない（26px）', lr2.h === 26 && lr2.w === '700', lr2);

      // キーボード：Tab で名前に移り、青い枠。Enter で開く
      await page.focus('#q');
      let onLink = false;
      for (let i = 0; i < 60 && !onLink; i++) { await page.keyboard.press('Tab'); onLink = await page.evaluate(() => document.activeElement.matches('article.card a.nm')); }
      const ring = await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return [document.activeElement.textContent, s.outlineStyle, s.outlineColor].join(' / '); });
      check('キーボード：Tab で名前に移ると青い枠が出る', onLink && ring === '収穫状況ダッシュボード Plus / solid / rgb(29, 78, 216)', ring);
      const [pop2] = await Promise.all([page.waitForEvent('popup', { timeout: 3000 }).catch(() => null), page.keyboard.press('Enter')]);
      check('キーボード：Enter で新しいタブに開く', pop2 && pop2.url() === 'https://shiitake-iot.web.app/harvest-v2.html', pop2 && pop2.url());
      if (pop2) await pop2.close();
      check('カードの行の操作では GAS に読み込み以外を送っていない', posts.every(p => p.action === 'load'), posts.map(p => p.action));

      // 詳細の欄へのスクロール
      const scrollY = () => page.evaluate(() => Math.round(window.scrollY));
      const detailTop = () => page.evaluate(() => Math.round(document.getElementById('detail').getBoundingClientRect().top));
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.click('article.card[data-biz="b4"] h2');
      await page.waitForTimeout(800);
      check('スクロール：詳細の欄が見えているとき（右に出ている）は、カードを押しても動かない', await scrollY() === 0 && await detailName() === 'シフト');
      // 詳細の欄が下に出る幅
      await page.setViewportSize({ width: 800, height: 500 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(100);
      const below = await detailTop();
      await page.click('article.card[data-biz="b2"] h2');
      await page.waitForTimeout(1200);
      const t1 = await detailTop();
      // 詳細の欄が低いと、ページの一番下までスクロールしても上の端が画面の上まで来ないことがある（ページの終わりで止まる）。そのときは一番下まで動けばよい
      const atEnd = await page.evaluate(() => Math.abs(window.scrollY + window.innerHeight - document.documentElement.scrollHeight) <= 1);
      check('スクロール：詳細の欄が画面の下の外にあるときは、カードを押すと詳細の欄の上の端まで（届かなければページの一番下まで）スクロールする',
        below > 500 && t1 >= 0 && (t1 <= 20 || atEnd) && await scrollY() > 0 && await detailName() === '出荷・在庫', [below, t1, atEnd]);
      // 詳細の欄の上の端が画面の中にあるときは動かない
      await page.evaluate(() => window.scrollTo(0, window.scrollY + document.getElementById('detail').getBoundingClientRect().top - 400));
      await page.waitForTimeout(200);
      const y0 = await scrollY();
      const lastCard = await page.$$eval('article.card', els => { const r = els.map(e => [e.dataset.biz, e.getBoundingClientRect()]).filter(([, b]) => b.top >= 0 && b.bottom <= 400); return r.length ? r[r.length - 1][0] : null; });
      await page.click(`article.card[data-biz="${lastCard}"] .foot`);
      await page.waitForTimeout(800);
      check('スクロール：詳細の欄の上の端が画面の中にあるときは、カードを押しても動かない', lastCard && await scrollY() === y0 && await detailTop() === 400, [lastCard, y0, await scrollY(), await detailTop()]);
      // 広い画面（詳細の欄がカードの右）：ページを下までスクロールしてからカードを押しても、ページは動かず、詳細の欄だけ変わる
      await page.setViewportSize({ width: 1360, height: 420 });
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(200);
      const yb = await scrollY();
      const side = await page.$eval('#detail', e => ({ side: e.classList.contains('side'), pos: getComputedStyle(e).position, maxH: e.getBoundingClientRect().height <= innerHeight - 23, oy: getComputedStyle(e).overflowY }));
      check('広い画面：詳細の欄は画面に貼り付き（sticky）、高さは画面まで・中だけスクロール', side.side && side.pos === 'sticky' && side.maxH && side.oy === 'auto', side);
      const vis = await page.$$eval('article.card', els => (els.find(e => { const b = e.getBoundingClientRect(); return b.top >= 0 && b.bottom <= 420 && e.dataset.biz !== 'b2'; }) || els.find(e => e.getBoundingClientRect().top >= 0 && e.dataset.biz !== 'b2') || {}).dataset);
      await page.click(`article.card[data-biz="${vis && vis.biz}"] h2`);
      await page.waitForTimeout(1200);
      const t2 = await detailTop(), db = await page.evaluate(() => document.getElementById('detail').getBoundingClientRect().bottom);
      check('広い画面：下までスクロールしてカードを押しても、ページは動かない。詳細の欄は画面の中に見えていて、押した業務に変わる',
        yb > 0 && await scrollY() === yb && t2 >= 0 && t2 <= 20 && db <= 420 && vis && await detailName() === await page.textContent(`article.card[data-biz="${vis.biz}"] h2`), [yb, await scrollY(), t2, db, vis && vis.biz]);
      if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'card-click-scrolled.png') });
      // カードの行の空いたところを押す：詳細が「ツール」タブになり、そのツールの枠が青く囲まれて、詳細の欄の中で見える（ページは動かない）
      await page.click('[data-tab="history"]');
      const lastRow = await page.$$eval('article.card[data-biz="b1"] .trow', rs => { const r = rs[rs.length - 1], nm = r.querySelector('.nm').getBoundingClientRect(), mv = r.querySelector('.tmv'), b = r.getBoundingClientRect();
        return { id: r.dataset.rowTool, x: Math.round((nm.right + (mv ? mv.getBoundingClientRect().left : b.right)) / 2) - b.left, y: Math.round(b.height / 2) }; });
      const y1 = await scrollY();
      await page.locator(`article.card[data-biz="b1"] .trow[data-row-tool="${lastRow.id}"]`).click({ position: { x: lastRow.x, y: lastRow.y } });
      await page.waitForTimeout(300);
      const pk = await page.evaluate(id => { const d = document.getElementById('detail'), b = [...d.querySelectorAll('.tbox')].find(e => e.dataset.tool === id), r = b && b.getBoundingClientRect(), dr = d.getBoundingClientRect();
        return { tab: (d.querySelector('[aria-selected="true"]') || {}).textContent, moved: !!b && b.classList.contains('moved'), shadow: b ? getComputedStyle(b).boxShadow : '', inside: !!b && r.top >= dr.top - 0.5 && r.bottom <= dr.bottom + 0.5 && r.bottom <= innerHeight, scrolled: d.scrollTop, n: d.querySelectorAll('.tbox.moved').length }; }, lastRow.id);
      check('カードの行の空いたところを押すと、詳細が「ツール」タブになり、そのツールの枠が青く囲まれる', await detailName() === '収穫管理' && pk.tab === 'ツール' && pk.moved && pk.n === 1 && pk.shadow.includes('rgb(191, 219, 254)'), pk);
      check('カードの行の空いたところを押すと、そのツールの枠が詳細の欄の中で見える（欄の中だけスクロールし、ページは動かない）', pk.inside && pk.scrolled > 0 && await scrollY() === y1, [pk, y1, await scrollY()]);
      if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'card-row-click.png') });
      check('カードの行の空いたところを押しても、GAS に読み込み以外を送っていない', posts.every(p => p.action === 'load'), posts.map(p => p.action));
      await page.close();
    }
    {
      // マウスが無い画面（スマホ・タブレット）：名前をいつも青く、行を広く
      const { page } = await open(browser, { canEdit: true, page: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } });
      await page.waitForSelector('article.card');
      const t = await page.evaluate(() => {
        const a = document.querySelector('article.card a.nm'), r = document.querySelector('article.card .trow');
        return { hoverNone: matchMedia('(hover: none)').matches, color: getComputedStyle(a).color, deco: getComputedStyle(a).textDecorationLine, h: r.getBoundingClientRect().height, nolink: getComputedStyle(document.querySelector('article.card .nm.nolink')).color, mark: document.querySelectorAll('.nourl-mark').length };
      });
      check('マウスが無い画面：押せる名前は青＋下線、URL 未登録の名前は灰色で「URL 未登録」の印は出さない', t.hoverNone && t.color === 'rgb(29, 78, 216)' && t.deco === 'underline' && t.nolink === 'rgb(75, 85, 99)' && t.mark === 0, t);
      if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'card-row-phone.png') });
      check('マウスが無い画面：行を広げる（1行 32px）', t.h === 32, t);
      const pm = await page.$$eval('article.card .tmv', es => ({ n: es.length, shown: es.filter(e => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0).length }));
      check('マウスが無い画面：カードの行の ↑ ↓ は出さない（右の詳細の欄で並べ替える）', pm.n > 0 && pm.shown === 0, pm);
      if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'card-reorder-phone.png') });
      await page.click('article.card[data-biz="b2"] h2');
      const mb = await page.$eval('#detail .tbox[data-tool="t05"]', e => ({ where: e.querySelectorAll('.where').length, btns: [...e.querySelectorAll('a.open, .btn.small, .mv button')].map(b => ({ t: b.textContent.trim(), h: b.getBoundingClientRect().height, fit: b.scrollWidth <= b.clientWidth + 0.5 && b.scrollHeight <= b.clientHeight + 0.5 })) }));
      check('マウスが無い画面：ツールの枠のボタン（開く・仕様を見る・変更・削除）は 30px（↑ ↓ は今までどおり 26px）、URL の行は無い', mb.where === 0 && mb.btns.map(b => b.t).join(',') === '↑,↓,開く ↗,仕様を見る ↗,変更,削除' && mb.btns.every(b => b.h === (b.t === '↑' || b.t === '↓' ? 26 : 30) && b.fit), mb);
      if (process.env.SHOT_DIR) { await page.locator('#detail').scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'tool-pane-phone.png') }); }
      await page.close();
      // マウスがある画面は、幅が狭くても行は 26px（幅ではなくマウスの有無で決める）。名前の見た目は同じ（青＋下線）
      const b = await open(browser, { canEdit: true, page: { viewport: { width: 390, height: 844 } } });
      await b.page.waitForSelector('article.card');
      const n = await b.page.evaluate(() => ({ color: getComputedStyle(document.querySelector('article.card a.nm')).color, h: document.querySelector('article.card .trow').getBoundingClientRect().height }));
      check('マウスがある画面は、幅が狭くても行は 26px（名前は同じく青）', n.color === 'rgb(29, 78, 216)' && n.h === 26, n);
      await b.page.close();
    }

    /* ---- 並べ替え ---- */
    {
      let release = null; // 並べ替えの返事を待たせるとき
      let inflight = 0, maxInflight = 0; // 同時に送っている数
      const { page, posts } = await open(browser, { canEdit: true, handle: async (body, r) => {
        if (body.action !== 'reorder') return false;
        inflight++; maxInflight = Math.max(maxInflight, inflight);
        if (release) await new Promise(res => { release = res; });
        else await new Promise(res => setTimeout(res, 50));
        inflight--;
        await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok', changed: 2 }) });
        return true;
      } });
      await page.waitForSelector('article.card');
      const cardIds = () => page.$$eval('article.card', els => els.map(e => e.dataset.biz).join(','));
      const btn = (biz, dir) => `article.card[data-biz="${biz}"] [data-mv="biz"][data-dir="${dir}"]`;
      const reorders = () => posts.filter(p => p.action === 'reorder');
      const toastText = () => page.textContent('#toast');
      const waitSaved = () => page.waitForFunction(() => document.getElementById('toast').textContent === '並び順を保存しました', null, { timeout: 5000 });
      const cardBtns = await page.$$eval('article.card', els => els.map(e => [...e.querySelectorAll('[data-mv="biz"]')].map(b => b.textContent + (b.disabled ? '×' : '')).join('')));
      check('並べ替え：カードの見出しに ← → が出て、先頭の ← と最後の → は押せない', JSON.stringify(cardBtns) === JSON.stringify(['←×→', '←→', '←→', '←→', '←→×']), cardBtns);
      const greyed = await page.$eval(btn('b1', -1), b => getComputedStyle(b).color);
      check('並べ替え：押せないボタンは薄い灰色', greyed === 'rgb(209, 213, 219)', greyed);
      const loads0 = posts.filter(p => p.action === 'load').length;

      await page.click(btn('b1', 1));
      check('並べ替え：→ で後ろのカードと入れ替わる（押したらすぐ）', await cardIds() === 'b2,b1,b3,b4,b5', await cardIds());
      check('並べ替え：押したら「保存中…」と出る', await toastText() === '保存中…' && await page.isVisible('#toast'), await toastText());
      await page.waitForTimeout(600);
      check('並べ替え：最後に押してから約1秒たつまでは送らない', reorders().length === 0, reorders().length);
      await waitSaved();
      const rb = reorders()[0];
      check('並べ替え：業務の並び（ID 全部）をトークンつきで GAS に送る', reorders().length === 1 && rb.kind === 'biz' && rb.ids.join(',') === 'b2,b1,b3,b4,b5' && rb.idToken === 'tok-user1@example.com', rb);
      check('並べ替え：動いたカードを薄い青で囲む', await page.$eval('article.card[data-biz="b1"]', e => e.classList.contains('moved') && getComputedStyle(e).boxShadow.includes('rgb(191, 219, 254)'))
        && (await page.$$('article.card.moved')).length === 1);
      check('並べ替え：保存が終わったら「並び順を保存しました」と出る', await toastText() === '並び順を保存しました');
      check('並べ替え：保存のあと読み直さない（画面はもう入れ替わっている）', posts.filter(p => p.action === 'load').length === loads0);
      await page.click(btn('b3', -1));
      check('並べ替え：← で前のカードと入れ替わる', await cardIds() === 'b2,b3,b1,b4,b5', await cardIds());
      await waitSaved();
      check('並べ替え：← の並びを送る', reorders().length === 2 && reorders()[1].ids.join(',') === 'b2,b3,b1,b4,b5', reorders().map(p => p.ids.join(',')));
      check('並べ替え：先頭・最後になったカードのボタンが押せなくなる', await page.$eval(btn('b2', -1), b => b.disabled) && !(await page.$eval(btn('b1', -1), b => b.disabled)));

      // 続けて3回押す → 画面はすぐ3回動き、保存は1回だけ（中身は最後の並び）
      const seen = [];
      await page.click(btn('b1', 1)); seen.push(await cardIds());
      await page.click(btn('b1', 1)); seen.push(await cardIds());
      await page.click(btn('b2', 1)); seen.push(await cardIds());
      check('並べ替え：続けて3回押すと、画面はそのたびにすぐ入れ替わる', seen.join(' / ') === 'b2,b3,b4,b1,b5 / b2,b3,b4,b5,b1 / b3,b2,b4,b5,b1', seen);
      await waitSaved();
      check('並べ替え：続けて3回押しても、保存は1回だけ（中身は最後の並び）', reorders().length === 3 && reorders()[2].ids.join(',') === 'b3,b2,b4,b5,b1', reorders().map(p => p.ids.join(',')));

      // 保存中も押せる。今の保存が終わってから、最新の並びをもう1回送る（同時には送らない）
      const waiting = () => {};
      release = waiting;
      await page.click(btn('b1', -1)); // b3,b2,b4,b1,b5
      while (release === waiting) await page.waitForTimeout(20); // GAS への送信が届くまで待つ（約1秒）
      check('並べ替え：保存中も並べ替えのボタンは押せる', await page.$$eval('article.card [data-mv="biz"]', bs => bs.filter(b => b.disabled).length) === 2
        && await page.$$eval('#detail [data-mv]', bs => bs.filter(b => b.disabled).length) === 2 && await toastText() === '保存中…');
      await page.click(btn('b5', -1)); // b3,b2,b4,b5,b1
      check('並べ替え：保存中に押しても、画面はすぐ入れ替わる', await cardIds() === 'b3,b2,b4,b5,b1', await cardIds());
      await page.waitForTimeout(1500); // 最後に押してから1秒たっても、今の保存が終わるまでは送らない
      check('並べ替え：保存中は次の保存を送らない（同時に2つ送らない）', reorders().length === 4 && maxInflight === 1 && await toastText() === '保存中…', [reorders().length, maxInflight]);
      const r = release; release = null; r();
      await waitSaved();
      check('並べ替え：今の保存が終わったあと、最新の並びをもう1回送る', reorders().length === 5 && reorders()[3].ids.join(',') === 'b3,b2,b4,b1,b5' && reorders()[4].ids.join(',') === 'b3,b2,b4,b5,b1' && maxInflight === 1, reorders().map(p => p.ids.join(',')));
      // 最初の並びに戻しておく
      for (const [b, dir] of [['b1', -1], ['b1', -1], ['b1', -1], ['b1', -1], ['b2', -1]]) await page.click(btn(b, dir));
      await waitSaved();
      check('並べ替え：続けて5回押して元の並びに戻すと、保存は1回（元の並び）', await cardIds() === 'b1,b2,b3,b4,b5' && reorders().length === 6 && reorders()[5].ids.join(',') === 'b1,b2,b3,b4,b5', [await cardIds(), reorders().length]);

      // 業務の並びとツールの並びは別々にまとめる
      const before = reorders().length;
      await page.click('article.card[data-biz="b2"] h2');
      await page.click(btn('b2', 1));
      await page.click('#detail [data-mv="tool"][data-id="t05"][data-dir="1"]');
      await page.click('#detail [data-mv="tool"][data-id="t05"][data-dir="-1"]');
      await page.click('#detail [data-mv="tool"][data-id="t05"][data-dir="1"]');
      await waitSaved();
      const two = reorders().slice(before);
      check('並べ替え：業務の並びとツールの並びは別々に1回ずつ送る（1つずつ順番に）', two.length === 2 && two.some(p => p.kind === 'biz' && p.ids.join(',') === 'b1,b3,b2,b4,b5')
        && two.some(p => p.kind === 'tool' && p.businessId === 'b2' && p.ids.join(',') === 't06,t05,t07') && maxInflight === 1, two);
      await page.click(btn('b2', -1));
      await waitSaved();

      // カードのツールの行の ↑ ↓（ここでの「出荷・在庫」の並びは t06,t05,t07。最後は同じ並びに戻す）
      const cardToolBtns = await page.$$eval('article.card .trow', rs => rs.length * 2);
      const rowMv = await page.$$eval('article.card[data-biz="b2"] .trow', rs => rs.map(r => [...r.querySelectorAll('[data-mv="tool"]')].map(b => b.textContent + (b.disabled ? '×' : '')).join('')));
      check('カードの行：右端に ↑ ↓ があり、先頭の ↑ と最後の ↓ は押せない', JSON.stringify(rowMv) === JSON.stringify(['↑×↓', '↑↓', '↑↓×']), rowMv);
      await page.mouse.move(5, 5);
      const rowLook = () => page.$$eval('article.card[data-biz="b2"] .trow', rs => rs.map(r => ({ op: getComputedStyle(r.querySelector('.tmv')).opacity, nm: r.querySelector('.nm').getBoundingClientRect().width, h: r.getBoundingClientRect().height,
        bh: r.querySelector('.mv button').getBoundingClientRect().height, mvR: Math.round(r.querySelector('.tmv').getBoundingClientRect().right), rowR: Math.round(r.getBoundingClientRect().right) })));
      const lk0 = await rowLook();
      check('カードの行：ふだんは ↑ ↓ が見えない（場所は空けてある・右端）', lk0.every(x => x.op === '0' && x.mvR === x.rowR), lk0);
      const r2 = await page.$eval('article.card[data-biz="b2"] .trow:nth-child(2)', r => { const b = r.getBoundingClientRect(); return { x: b.left + 3, y: b.top + b.height / 2 }; });
      await page.mouse.move(r2.x, r2.y); // 行の左端（ラベルの左の余白）に乗せる
      const lk1 = await rowLook();
      check('カードの行：マウスを乗せた行（左端でも）だけ ↑ ↓ が見える', lk1.map(x => x.op).join(',') === '0,1,0', lk1.map(x => x.op));
      check('カードの行：乗せても名前の幅・行の高さは変わらない。↑ ↓ は 22px で 26px の行に収まる', lk1.every((x, i) => x.nm === lk0[i].nm && x.h === 26 && lk0[i].h === 26 && x.bh === 22), [lk0, lk1]);
      if (process.env.SHOT_DIR) await page.locator('article.card[data-biz="b2"]').screenshot({ path: path.join(process.env.SHOT_DIR, 'card-reorder-hover.png') });
      await page.click('article.card[data-biz="b1"] h2'); // 詳細は「収穫管理」
      const loadsC = posts.filter(p => p.action === 'load').length, rc = reorders().length;
      await page.hover('article.card[data-biz="b2"] .trow[data-row-tool="t05"]');
      const pagesC = page.context().pages().length;
      await page.click('article.card[data-biz="b2"] [data-mv="tool"][data-id="t05"][data-dir="1"]');
      const cn = await page.$$eval('article.card[data-biz="b2"] .trow', rs => rs.map(r => r.dataset.rowTool).join(','));
      check('カードの行：↓ を押すとすぐ下のツールと入れ替わる', cn === 't06,t07,t05', cn);
      check('カードの行：↑ ↓ を押しても、カードは選ばれず（詳細はそのまま）、リンクも開かない', await page.textContent('#detail h2') === '収穫管理' && page.context().pages().length === pagesC && !(await page.$eval('article.card[data-biz="b2"]', e => e.classList.contains('sel'))));
      await waitSaved();
      const rcc = reorders().slice(rc);
      check('カードの行：約1秒後に「並び順を保存しました」。その業務のツールの並びを1回送る', rcc.length === 1 && rcc[0].kind === 'tool' && rcc[0].businessId === 'b2' && rcc[0].ids.join(',') === 't06,t07,t05' && posts.filter(p => p.action === 'load').length === loadsC, rcc);
      await page.click('article.card[data-biz="b2"] h2');
      check('カードの行で動かすと、右の詳細の欄も同じ並びになる', await page.$$eval('#detail .tbox', els => els.map(e => e.dataset.tool).join(',')) === 't06,t07,t05');
      // キーボード：中のボタンを選んでいる行は ↑ ↓ が見え、押したあとも同じボタンを選んだまま
      await page.mouse.move(5, 5);
      await page.focus('article.card[data-biz="b2"] [data-mv="tool"][data-id="t05"][data-dir="-1"]');
      const kb = await page.$$eval('article.card[data-biz="b2"] .trow', rs => rs.map(r => getComputedStyle(r.querySelector('.tmv')).opacity).join(','));
      check('カードの行：キーボードで中のボタンを選んでいる行は ↑ ↓ が見える', kb === '0,0,1', kb);
      await page.keyboard.press('Enter');
      const kb2 = await page.evaluate(() => { const a = document.activeElement; return { id: a.dataset.id, dir: a.dataset.dir, order: [...document.querySelectorAll('article.card[data-biz="b2"] .trow')].map(r => r.dataset.rowTool).join(',') }; });
      check('カードの行：キーボードで ↑ を押すと上と入れ替わり、同じツールのボタンを選んだまま', kb2.order === 't06,t05,t07' && kb2.id === 't05', kb2);
      await waitSaved();

      // 右の詳細のツール
      const toolBtns = await page.$$eval('#detail .tbox', els => els.map(e => [...e.querySelectorAll('[data-mv="tool"]')].map(b => b.textContent + (b.disabled ? '×' : '')).join('')));
      check('並べ替え：詳細のツールごとに ↑ ↓ が出て、先頭の ↑ と最後の ↓ は押せない', JSON.stringify(toolBtns) === JSON.stringify(['↑×↓', '↑↓', '↑↓×']), toolBtns);
      await page.click('#detail [data-mv="tool"][data-id="t05"][data-dir="-1"]'); // t05,t06,t07 に戻す
      await waitSaved();
      await page.click('#detail [data-mv="tool"][data-id="t05"][data-dir="1"]');
      const detailIds = await page.$$eval('#detail .tbox', els => els.map(e => e.dataset.tool).join(','));
      const cardNames = await page.$$eval('article.card[data-biz="b2"] .trow .nm', els => els.map(e => e.textContent).join(','));
      check('並べ替え：↓ で下のツールと入れ替わる', detailIds === 't06,t05,t07', detailIds);
      check('並べ替え：詳細で動かすと、左のカードの中も同じ並びになる', cardNames === '日々の過不足確認シート,在庫検証ダッシュボード,出荷・在庫・収穫予測（いなべ）', cardNames);
      await waitSaved();
      const rt = reorders().slice(-1)[0];
      check('並べ替え：その業務のツールの並び（ID 全部）を送る', rt.kind === 'tool' && rt.businessId === 'b2' && rt.ids.join(',') === 't06,t05,t07', rt);
      check('並べ替え：動いたツールを薄い青で囲む', await page.$eval('#detail .tbox[data-tool="t05"]', e => e.classList.contains('moved')) && (await page.$$('.moved')).length === 1);
      await page.click('#detail [data-mv="tool"][data-id="t07"][data-dir="-1"]');
      check('並べ替え：↑ で上のツールと入れ替わる', await page.$$eval('#detail .tbox', els => els.map(e => e.dataset.tool).join(',')) === 't06,t07,t05');
      await waitSaved();
      check('並べ替え：ほかの業務のツールの並びは変わらない', await page.$$eval('article.card[data-biz="b1"] .trow .nm', els => els.map(e => e.textContent).join(',')) === '収穫状況ダッシュボード Plus,収穫量・菌床数ダッシュボード,菌床数データ配信,収穫予実 実績の取込');

      // 絞り込み中・検索中は出さない
      await page.click('.chip[data-filter="GAS"]');
      check('並べ替え：種類で絞り込んでいるときは、カード・ツールともボタンを出さない', (await page.$$('[data-mv]')).length === 0);
      await page.click('.chip[data-filter="すべて"]');
      check('並べ替え：「すべて」に戻すとボタンが出る（カードの ← →・カードの行の ↑ ↓・詳細の ↑ ↓）', (await page.$$('article.card [data-mv="biz"]')).length === 10 && (await page.$$('article.card [data-mv="tool"]')).length === cardToolBtns && (await page.$$('#detail [data-mv]')).length === 6);
      await page.fill('#q', '在庫');
      check('並べ替え：検索欄に文字があるときは、カード・ツールともボタンを出さない', (await page.$$('[data-mv]')).length === 0);
      await page.fill('#q', '');
      check('並べ替え：検索欄を空にするとボタンが出る', (await page.$$('article.card [data-mv="biz"]')).length === 10 && (await page.$$('article.card [data-mv="tool"]')).length === cardToolBtns && (await page.$$('#detail [data-mv]')).length === 6);

      // 1列のとき（スマホ）はカードのボタンを ↑ ↓ にする
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(200);
      const phone = await page.$$eval('article.card [data-mv="biz"]', els => els.map(b => b.textContent + ':' + b.title).slice(0, 2).join(','));
      check('並べ替え：カードが縦1列のときは ↑ 上へ／↓ 下へ になる', phone === '↑:上へ,↓:下へ', phone);
      await page.click(btn('b3', 1));
      check('並べ替え：1列のときも ↓ で後ろ（下）のカードと入れ替わる', (await cardIds()).startsWith('b1,b2,b4,b3'), await cardIds());
      await waitSaved();
      await page.setViewportSize({ width: 1360, height: 900 });
      await page.waitForTimeout(200);
      const wide = await page.$$eval('article.card [data-mv="biz"]', els => els.map(b => b.textContent + ':' + b.title).slice(0, 2).join(','));
      check('並べ替え：横に並んでいるときは ← 前へ／→ 後ろへ に戻る', wide === '←:前へ,→:後ろへ', wide);
      check('並べ替え：GAS には並べ替え以外の書き込みを送っていない', posts.every(p => p.action === 'load' || p.action === 'reorder'), posts.map(p => p.action));
      await page.close();
    }
    {
      // 幅の決め打ちではなく、実際に1列かどうかで決める（広い画面でも、カードの欄が狭くて1列なら ↑ ↓）
      const { page } = await open(browser, { canEdit: true });
      await page.waitForSelector('article.card');
      await page.addStyleTag({ content: '#cards { flex: 0 0 300px !important; }' });
      await page.waitForTimeout(200);
      const t = await page.$$eval('article.card [data-mv="biz"]', els => els.slice(0, 2).map(b => b.textContent).join(''));
      check('並べ替え：画面が広くても、カードが1列に並んでいれば ↑ ↓', t === '↑↓', t);
      await page.close();
    }
    {
      // 失敗したら元の並びに戻し、エラーを出して読み直す（読み直すと、ほかの人が足した業務も出る）
      const d = baseData(true);
      let loadHold = null;
      const { page, posts, setData } = await open(browser, { canEdit: true, data: d, handle: async (body, r) => {
        if (body.action === 'reorder') { await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'error', message: 'ほかの人が変えたので読み直します' }) }); return true; }
        if (body.action === 'load' && loadHold) { await loadHold; return false; }
        return false;
      } });
      await page.waitForSelector('article.card');
      let unhold; loadHold = new Promise(res => { unhold = res; });
      const d2 = baseData(true);
      d2.businesses.push({ id: 'b6', name: '朝1', order: 6, updatedAt: '', updatedBy: '' });
      setData(d2);
      await page.click('article.card[data-biz="b1"] [data-mv="biz"][data-dir="1"]');
      await page.waitForFunction(() => document.getElementById('toast').className === 'bad', null, { timeout: 5000 });
      const ids = await page.$$eval('article.card', els => els.map(e => e.dataset.biz).join(','));
      check('並べ替え：保存に失敗したら、読み直す前に元の並びに戻す', ids === 'b1,b2,b3,b4,b5' && (await page.$$('.moved')).length === 0, ids);
      check('並べ替え：失敗したらエラーを出す', (await page.textContent('#toast')) === 'ほかの人が変えたので読み直します' && await page.$eval('#toast', e => e.className === 'bad'));
      check('並べ替え：失敗したあとボタンはまた押せる（保存中のままにしない）', !(await page.$eval('article.card[data-biz="b1"] [data-mv][data-dir="1"]', b => b.disabled)));
      unhold();
      await page.waitForSelector('article.card[data-biz="b6"]');
      check('並べ替え：失敗したら読み直す', posts.filter(p => p.action === 'load').length === 2 && (await page.$$('article.card')).length === 6);
      // ツールの並べ替えに失敗したときも戻す
      loadHold = null;
      await page.click('article.card[data-biz="b2"] h2');
      await page.click('#detail [data-mv="tool"][data-id="t05"][data-dir="1"]');
      await page.waitForFunction(() => document.getElementById('toast').className === 'bad', null, { timeout: 5000 });
      await page.waitForTimeout(300);
      const after =await page.$$eval('#detail .tbox', els => els.map(e => e.dataset.tool).join(','));
      const card = await page.$$eval('article.card[data-biz="b2"] .trow .nm', els => els.map(e => e.textContent).join(','));
      check('並べ替え：ツールの保存に失敗したときも、詳細・カードとも元の並びに戻る', after === 't05,t06,t07' && card === '在庫検証ダッシュボード,日々の過不足確認シート,出荷・在庫・収穫予測（いなべ）', [after, card]);
      await page.close();
    }
    {
      // 1回目の保存はできて、まとめた2回目で失敗したとき → まとめた分も捨てて、シートの並び（1回目を保存した並び）に戻して読み直す
      let n = 0, loadHold = null;
      const { page, posts } = await open(browser, { canEdit: true, handle: async (body, r) => {
        if (body.action === 'reorder') {
          n++;
          await r.fulfill({ contentType: 'application/json', body: JSON.stringify(n === 1 ? { status: 'ok', changed: 2 } : { status: 'error', message: 'ほかの人が変えたので読み直します' }) });
          return true;
        }
        if (body.action === 'load' && loadHold) { await loadHold; return false; }
        return false;
      } });
      await page.waitForSelector('article.card');
      const cardIds = () => page.$$eval('article.card', els => els.map(e => e.dataset.biz).join(','));
      const btn = (biz, dir) => `article.card[data-biz="${biz}"] [data-mv="biz"][data-dir="${dir}"]`;
      await page.click(btn('b1', 1));
      await page.waitForFunction(() => document.getElementById('toast').textContent === '並び順を保存しました', null, { timeout: 5000 });
      let unhold; loadHold = new Promise(res => { unhold = res; });
      await page.click(btn('b3', -1));
      await page.click(btn('b5', -1));
      await page.click(btn('b2', 1));
      check('並べ替え：（失敗する前）画面は3回入れ替わっている', await cardIds() === 'b3,b2,b1,b5,b4', await cardIds());
      await page.waitForFunction(() => document.getElementById('toast').className === 'bad', null, { timeout: 5000 });
      check('並べ替え：まとめた保存に失敗したら、まとめた分も捨ててシートの並び（前に保存できた並び）に戻す', await cardIds() === 'b2,b1,b3,b4,b5' && posts.filter(p => p.action === 'reorder').length === 2, await cardIds());
      unhold();
      await page.waitForFunction(() => document.querySelectorAll('article.card').length === 5);
      await page.waitForTimeout(200);
      check('並べ替え：そのあと読み直す', posts.filter(p => p.action === 'load').length === 2);
      await page.close();
    }
    {
      // 保存が終わっていないうちに閉じる・読み直す → ブラウザの警告。終わったあとは出ない。
      // （この Playwright では閉じるときの警告の画面そのものは出ないため、ページを離れるときの知らせ beforeunload を
      //   ページに送り、ページが「離れるのを止める」＝ブラウザが警告を出す、と答えるかを確かめる）
      let release = null;
      const { page } = await open(browser, { canEdit: true, handle: async (body, r) => {
        if (body.action !== 'reorder' || !release) return false;
        await new Promise(res => { release = res; });
        await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok', changed: 2 }) });
        return true;
      } });
      await page.waitForSelector('article.card');
      const stops = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
      check('並べ替え：押す前は、閉じても警告は出ない', await stops() === false);
      const waiting = () => {};
      release = waiting;
      await page.click('article.card[data-biz="b1"] [data-mv="biz"][data-dir="1"]');
      check('並べ替え：押してから送るまで（約1秒の待ち）に閉じようとすると、警告が出る', await stops() === true);
      while (release === waiting) await page.waitForTimeout(20);
      check('並べ替え：送っている途中に閉じようとすると、警告が出る', await stops() === true);
      const r = release; release = null; r();
      await page.waitForFunction(() => document.getElementById('toast').textContent === '並び順を保存しました', null, { timeout: 5000 });
      check('並べ替え：保存が終わったあとは、警告は出ない', await stops() === false);
      await page.close();
    }
    {
      // ボタンを出さないとき：見るだけの人（GAS が canReorder を返しても）・GAS が canReorder を返さない（再デプロイ前）
      const v = baseData(false); v.me.canReorder = true;
      const a = await open(browser, { canEdit: false, data: v });
      await a.page.waitForSelector('article.card');
      check('並べ替え：見るだけの人にはボタンを出さない', (await a.page.$$('[data-mv]')).length === 0);
      await a.page.close();
      const old = baseData(true); delete old.me.canReorder;
      const b = await open(browser, { canEdit: true, data: old });
      await b.page.waitForSelector('article.card');
      check('並べ替え：GAS が canReorder を返さないとき（再デプロイ前）は、編集できる人にもボタンを出さない', (await b.page.$$('[data-mv]')).length === 0 && (await b.page.$$('[data-tool-edit]')).length > 0);
      await b.page.close();
    }

    /* ---- ツールとパネルのつながり（links） ---- */
    {
      // GAS が「ツール_業務」タブで動いているときの返事。t05 は 出荷・在庫（1番）と シフト（最後）に出ている。
      // t06 はツールの businessId が b2 のまま（今の形）だが、つながりでは 工数・要員計画 だけ → links の方を使う。t20 はどこにも出ていない
      const d = baseData(true);
      const rank = Object.fromEntries(d.businesses.map((b, i) => [b.id, i]));
      let links = d.tools.filter(t => !['t06', 't20'].includes(t.id)).map(t => ({ toolId: t.id, businessId: t.businessId, order: t.order }));
      links.push({ toolId: 't05', businessId: 'b4', order: 4 }, { toolId: 't06', businessId: 'b3', order: 7 });
      links = links.sort((a, b) => (rank[a.businessId] - rank[b.businessId]) || (a.order - b.order));
      d.links = links; d.linkTab = true; d.multiPanel = true; // PR② の GAS（出すパネルを複数受け取れる）
      d.tools.forEach(t => { t.businessIds = links.filter(l => l.toolId === t.id).map(l => l.businessId); });
      d.history.unshift( // GAS は新しい順で返す
        { id: 'h5', at: '2026-12-07 09:00', businessId: 'b1', toolId: '', origin: '手入力', op: 'メモ', text: '収穫管理の業務全体のこと', by: 'user1@example.com', pr: '', commit: '', autoText: '', editedBy: '', editedAt: '', hidden: false },
        { id: 'h4', at: '2026-12-06 09:00', businessId: 'b2', toolId: 't05', origin: '画面', op: 'パネルに追加', text: '「在庫検証ダッシュボード」をこのパネルに追加', by: 'user1@example.com', pr: '', commit: '', autoText: '', editedBy: '', editedAt: '', hidden: false });
      const dialogs = [];
      const { page, posts } = await open(browser, { canEdit: true, data: d });
      page.on('dialog', dl => { dialogs.push([dl.type(), dl.message()]); dl.dismiss(); });
      await page.waitForSelector('article.card');
      const names = biz => page.$$eval(`article.card[data-biz="${biz}"] .trow .nm`, els => els.map(e => e.textContent).join(','));
      const count = biz => page.textContent(`article.card[data-biz="${biz}"] .row span`);
      check('つながり：1つのツールが2つのパネルに出る（シフトでは最後）', await names('b2') === '在庫検証ダッシュボード,出荷・在庫・収穫予測（いなべ）'
        && await names('b4') === '拠点シフト表,配送シフト管理,拠点シフト表 Webアプリ,在庫検証ダッシュボード' && await count('b4') === '4件', [await names('b2'), await names('b4')]);
      check('つながり：ツールの businessId ではなく links の方を使う（t06 は 工数・要員計画 の最後）', !(await names('b2')).includes('日々の過不足確認シート') && (await names('b3')).endsWith('要員計画 Webアプリ,日々の過不足確認シート'), await names('b3'));
      check('つながり：どこにも出ていないツール（工程カウント）はどのカードにも出ない', !(await page.textContent('#cards')).includes('工程カウント') && await count('b5') === '3件');

      // 履歴：ツールの行は出ている全部のパネルに。パネルに足した行はそのパネルだけ
      await page.click('article.card[data-biz="b4"] h2');
      await page.click('[data-tab="history"]');
      const hs = await page.$$eval('#detail .hist li', els => els.map(e => e.dataset.hist).join(','));
      check('履歴：ツールの変更・GitHub 取込の行は、そのツールが出ている別のパネル（シフト）にも出る（パネルに足した行は出ない）', hs === 'h3,h1', hs);
      await page.click('article.card[data-biz="b2"] h2');
      const hs2 = await page.$$eval('#detail .hist li', els => els.map(e => e.dataset.hist).join(','));
      check('履歴：パネルに足した行は、そのパネル（出荷・在庫）には出る', hs2 === 'h4,h3,h1', hs2);
      await page.click('article.card[data-biz="b1"] h2');
      check('履歴：業務全体の行はその業務だけ', await page.$$eval('#detail .hist li', els => els.map(e => e.dataset.hist).join(',')) === 'h5');
      const foot = biz => page.textContent(`article.card[data-biz="${biz}"] .foot`);
      check('最終更新：出ているツールの履歴から決める（シフトは t05 の 2026-12-04、出荷・在庫はパネルに足した 12-06）', (await foot('b4')).includes('2026-12-04') && (await foot('b2')).includes('2026-12-06') && (await foot('b3')).includes('—'), [await foot('b4'), await foot('b2'), await foot('b3')]);

      // 並べ替え：パネルごと
      await page.click('article.card[data-biz="b4"] h2');
      await page.click('[data-tab="tools"]');
      const tb = await page.$$eval('#detail .tbox', els => els.map(e => e.dataset.tool + ':' + [...e.querySelectorAll('[data-mv]')].map(b => b.dataset.bid + (b.disabled ? '×' : '')).join('/')).join(','));
      check('並べ替え：詳細のボタンはそのパネルの中の並び（シフトでは t05 が最後なので ↓ は押せない）', tb === 't14:b4×/b4,t15:b4/b4,t16:b4/b4,t05:b4/b4×', tb);
      await page.click('#detail [data-mv="tool"][data-id="t05"][data-dir="-1"]');
      check('並べ替え：シフトの中で動かすと、シフトのカードだけ変わり、出荷・在庫の並びは変わらない', await names('b4') === '拠点シフト表,配送シフト管理,在庫検証ダッシュボード,拠点シフト表 Webアプリ'
        && await names('b2') === '在庫検証ダッシュボード,出荷・在庫・収穫予測（いなべ）');
      await page.waitForFunction(() => document.getElementById('toast').textContent === '並び順を保存しました', null, { timeout: 5000 });
      const ro = posts.filter(p => p.action === 'reorder').slice(-1)[0];
      check('並べ替え：そのパネルのツールの並びを送る', ro && ro.kind === 'tool' && ro.businessId === 'b4' && ro.ids.join(',') === 't14,t15,t05,t16', ro);

      // 変更の窓：出ているパネル全部にレ点。開いたパネルは青い太字。レ点のとおりに送る（PR②：プルダウンをレ点の一覧に変えた）
      const here = () => page.$$eval('#bizPickList .nm.here', els => els.map(e => e.closest('label').querySelector('input').value).join(','));
      await page.click('[data-tool-edit="t05"]');
      check('変更の窓：シフトから開くと、出ているパネル（出荷・在庫・シフト）にレ点、シフトが今のパネル', await picked(page) === 'b2,b4' && await here() === 'b4', [await picked(page), await here()]);
      await page.uncheck('#bizPickList input[value="b4"]');
      await page.check('#bizPickList input[value="b3"]');
      await page.click('#toolSaveBtn');
      await page.waitForFunction(() => document.getElementById('toolDlg').open === false);
      const sv = posts.find(p => p.action === 'saveTool');
      check('変更の窓：レ点のとおりの業務（businessIds）と、開いたパネル（fromBusinessId）を送る', sv && sv.fromBusinessId === 'b4' && sv.tool.businessIds.join(',') === 'b2,b3' && sv.tool.businessId === 'b2' && sv.tool.id === 't05', sv);
      await page.click('article.card[data-biz="b2"] h2');
      await page.click('[data-tool-edit="t05"]');
      check('変更の窓：出荷・在庫から開くと、出荷・在庫が今のパネル', await picked(page) === 'b2,b4' && await here() === 'b2');
      await page.click('#toolDlg [data-close]');

      // 削除の確認：出ているパネルを並べる
      await page.click('[data-tool-delete="t05"]');
      await page.waitForTimeout(100);
      check('削除の確認：2つ以上のパネルに出ているときは、出ているパネルを並べる', dialogs.length === 1 && dialogs[0][1] === '「在庫検証ダッシュボード」を削除します（出ているパネル：出荷・在庫・シフト。全部のパネルから消えます）。理由があれば書いてください（履歴に残ります）', dialogs);
      await page.click('[data-tool-delete="t07"]');
      await page.waitForTimeout(100);
      check('削除の確認：1つのパネルだけでも、出ているパネルを書く（PR②：決めたこと6）', dialogs[1][1] === '「出荷・在庫・収穫予測（いなべ）」を削除します（出ているパネル：出荷・在庫）。理由があれば書いてください（履歴に残ります）', dialogs[1]);
      await page.click('[data-biz-delete]');
      await page.waitForTimeout(100);
      check('業務の削除の確認：つながりで動いているときは「ツールは消えません」', dialogs[2][1] === '業務「出荷・在庫」を削除しますか？（ツールは消えません。この業務にしか出ていないツールは、どのパネルにも出ていないツールになります）', dialogs[2]);
      check('つながり：取り消した削除は送っていない', !posts.some(p => p.action === 'deleteTool' || p.action === 'deleteBusiness'));
      await page.close();
    }
    /* ---- 窓のレ点・二重登録の知らせ・ほかにも出ているパネル（PR②） ---- */
    // 本番の形：業務 9 件（パネルの並び順）。t05（在庫検証ダッシュボード）は 出荷・在庫 と 朝１ に出ている
    const pr2Data = () => {
      const d = baseData(true);
      d.businesses = [['b2d1f0deded', '朝１'], ['b03f4a75b12', '朝２'], ['b1', '栽培管理'], ['b2', '出荷・在庫'], ['b3', '工数・要員計画'], ['b4', 'シフト'], ['b5', '栽培・発芽'], ['b71b6a05b3f', 'DB_共有'], ['bf25207f340', '開発管理']]
        .map(([id, name], i) => ({ id, name, order: i + 1, updatedAt: '', updatedBy: '' }));
      const rank = Object.fromEntries(d.businesses.map((b, i) => [b.id, i]));
      d.links = d.tools.map(t => ({ toolId: t.id, businessId: t.businessId, order: t.order })).concat([{ toolId: 't05', businessId: 'b2d1f0deded', order: 3 }])
        .sort((a, b) => (rank[a.businessId] - rank[b.businessId]) || (a.order - b.order));
      d.tools.forEach(t => { t.businessIds = d.links.filter(l => l.toolId === t.id).map(l => l.businessId); });
      d.linkTab = true; d.multiPanel = true;
      return d;
    };
    {
      const { page, posts } = await open(browser, { canEdit: true, data: pr2Data() });
      await page.waitForSelector('article.card');
      const labels = () => page.$$eval('#bizPickList label', els => els.map(e => e.querySelector('.nm').textContent + (e.querySelector('input').checked ? '✓' : '') + e.querySelector('.mk').textContent));
      // 追加の窓
      await page.click('article.card[data-biz="b4"] h2');
      await page.click('[data-tool-new]');
      check('窓：登録されている業務が全部、パネルの並び順で並ぶ', (await labels()).map(s => s.replace(/[✓＋－].*$/, '')).join(',') === '朝１,朝２,栽培管理,出荷・在庫,工数・要員計画,シフト,栽培・発芽,DB_共有,開発管理', await labels());
      check('窓：パネルの「追加」から開くと、そのパネル（シフト）に最初からレ点', await picked(page) === 'b4');
      const hs = await page.$eval('#bizPickList .nm.here', e => [e.textContent, getComputedStyle(e).color, getComputedStyle(e).fontWeight]);
      check('窓：今のパネルは青い太字', hs[0] === 'シフト' && hs[1] === 'rgb(29, 78, 216)' && hs[2] === '700', hs);
      check('窓：追加の窓では「＋足す」「－外す」を出さない', (await labels()).every(s => !/[＋－]/.test(s)));
      const cols = await page.$eval('#bizPickList', e => getComputedStyle(e).gridTemplateColumns.split(' ').length);
      check('窓：パソコンでは4列', cols === 4, cols);
      check('窓：「業務」のプルダウンは無い', (await page.$$('#toolForm select[name=businessId]')).length === 0);
      // 全部外すと保存できない
      await page.uncheck('#bizPickList input[value="b4"]');
      const none = await page.evaluate(() => ({ dis: document.getElementById('toolSaveBtn').disabled, help: document.getElementById('bizPickHelp').textContent, cls: document.getElementById('bizPickHelp').className }));
      check('窓：レ点を全部外すと保存ボタンが押せず、「少なくとも1つ」と出る', none.dis && none.help.startsWith('少なくとも1つのパネルを選んでください') && none.cls.includes('bad'), none);
      await page.fill('#toolForm [name=name]', 'シフトの決め方');
      await page.evaluate(() => document.getElementById('toolForm').requestSubmit());
      await page.waitForTimeout(200);
      check('窓：レ点が1つも無いときは、Enter などで送ろうとしても送らない', !posts.some(p => p.action === 'saveTool') && await page.$eval('#toolDlg', d => d.open));
      await page.check('#bizPickList input[value="b4"]');
      await page.check('#bizPickList input[value="b71b6a05b3f"]');
      check('窓：レ点を付け直すと保存できる', !(await page.$eval('#toolSaveBtn', b => b.disabled)));
      await page.click('#toolSaveBtn');
      await page.waitForFunction(() => document.getElementById('toolDlg').open === false);
      const add = posts.find(p => p.action === 'saveTool');
      check('窓：登録で、レ点の業務を全部（パネルの並び順）送る。今のパネルを businessId に', add && !add.tool.id && add.tool.businessIds.join(',') === 'b4,b71b6a05b3f' && add.tool.businessId === 'b4', add);

      // 変更の窓：＋足す・－外す
      await page.click('article.card[data-biz="b2"] h2');
      await page.click('[data-tool-edit="t05"]');
      check('変更の窓：出ているパネル（朝１・出荷・在庫）にレ点、印はまだ無い', await picked(page) === 'b2d1f0deded,b2' && (await labels()).every(s => !/[＋－]/.test(s)), await labels());
      await page.check('#bizPickList input[value="b71b6a05b3f"]');
      await page.uncheck('#bizPickList input[value="b2d1f0deded"]');
      const lb = await labels();
      check('変更の窓：付けたパネルの横に「＋足す」、外したパネルの横に「－外す」', lb.includes('DB_共有✓＋足す') && lb.includes('朝１－外す') && lb.includes('出荷・在庫✓'), lb);
      const colors = await page.$$eval('#bizPickList .mk.add, #bizPickList .mk.del', els => els.map(e => e.className + ':' + getComputedStyle(e).color));
      check('変更の窓：「＋足す」は緑、「－外す」は赤', colors.includes('mk add:rgb(22, 101, 52)') && colors.includes('mk del:rgb(185, 28, 28)'), colors);
      await page.check('#bizPickList input[value="b2d1f0deded"]');
      check('変更の窓：付け直すと「－外す」は消える', !(await labels()).some(s => s.includes('－外す')));
      await page.uncheck('#bizPickList input[value="b2d1f0deded"]');
      if (process.env.SHOT_DIR) await page.locator('#toolDlg').screenshot({ path: path.join(process.env.SHOT_DIR, 'pr2-edit.png') });
      await page.click('#toolSaveBtn');
      await page.waitForFunction(() => document.getElementById('toolDlg').open === false);
      const ed = posts.filter(p => p.action === 'saveTool')[1];
      check('変更の窓：レ点のとおり（出荷・在庫・DB_共有）を送る', ed && ed.tool.id === 't05' && ed.tool.businessIds.join(',') === 'b2,b71b6a05b3f' && ed.tool.businessId === 'b2', ed);
      await page.click('[data-tool-edit="t05"]');
      await page.uncheck('#bizPickList input[value="b2d1f0deded"]');
      await page.uncheck('#bizPickList input[value="b2"]');
      check('変更の窓：全部外すと保存できない', await page.$eval('#toolSaveBtn', b => b.disabled) && (await page.textContent('#bizPickHelp')).startsWith('少なくとも1つ'));
      await page.click('#toolDlg [data-close]');

      // 詳細：ほかにも出ているパネル
      const shown = () => page.$$eval('#detail .tbox', els => els.map(e => e.dataset.tool + ':' + ((e.querySelector('.shown-in') || {}).textContent || '')));
      const s2 = await shown();
      check('詳細：ほかのパネルにも出ているツールに「ほかにも出ているパネル：朝１」', s2.includes('t05:ほかにも出ているパネル：朝１'), s2);
      check('詳細：このパネルにだけ出ているツールには出さない', s2.includes('t06:') && s2.includes('t07:'), s2);
      await page.click('article.card[data-biz="b2d1f0deded"] h2');
      check('詳細：朝１ から見ると「ほかにも出ているパネル：出荷・在庫」', (await shown()).includes('t05:ほかにも出ているパネル：出荷・在庫'), await shown());
      await page.close();
    }
    {
      // 二重登録の知らせ（追加の窓で、開く先の URL がもうあるツールと完全に一致したときだけ）
      let linkOk = true;
      const { page, posts } = await open(browser, { canEdit: true, data: pr2Data(), handle: async (body, r) => {
        if (body.action === 'linkTool' && !linkOk) { await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'error', message: 'ツールが見つかりません（ほかの人が消したかもしれません）' }) }); return true; }
        return false;
      } });
      await page.waitForSelector('article.card');
      await page.click('article.card[data-biz="b4"] h2');
      await page.click('[data-tool-new]');
      const note = () => page.evaluate(() => { const n = document.getElementById('dupNote'); return n.hidden ? '' : n.textContent.replace(/\s+/g, ' ').trim(); });
      await page.fill('#toolForm [name=url]', 'https://shiitake-iot.web.app/stock-check.html?v=2');
      check('二重登録：? の後ろが違う URL では知らせない', await note() === '', await note());
      await page.fill('#toolForm [name=url]', 'https://shiitake-iot.web.app/stock-check.htm');
      check('二重登録：途中まで同じでも知らせない', await note() === '');
      await page.fill('#toolForm [name=url]', 'https://shiitake-iot.web.app/stock-check.html');
      check('二重登録：完全に一致したら、ツール名と出ているパネルを知らせる', await note() === '同じ URL のツール「在庫検証ダッシュボード」がもうあります（出ているパネル：朝１・出荷・在庫）。そのツールを「シフト」にも出す別のツールとして登録', await note());
      if (process.env.SHOT_DIR) await page.locator('#toolDlg').screenshot({ path: path.join(process.env.SHOT_DIR, 'pr2-dup.png') });
      // 失敗したときは窓に残ってエラーを出す
      linkOk = false;
      await page.click('[data-dup-link="t05"]');
      await page.waitForFunction(() => document.getElementById('toolErr').textContent !== '');
      check('二重登録：「このパネルにも出す」に失敗したら、窓を閉じずにエラーを出す', await page.$eval('#toolDlg', d => d.open) && (await page.textContent('#toolErr')).includes('ツールが見つかりません'));
      linkOk = true;
      const loads = posts.filter(p => p.action === 'load').length;
      await page.click('[data-dup-link="t05"]');
      await page.waitForFunction(() => document.getElementById('toolDlg').open === false);
      await page.waitForTimeout(200);
      const lk = posts.filter(p => p.action === 'linkTool').slice(-1)[0];
      check('二重登録：「そのツールを「シフト」にも出す」で、そのツールにこのパネルのつながりを足すよう送り、窓を閉じて読み直す', lk && lk.toolId === 't05' && lk.businessId === 'b4'
        && !posts.some(p => p.action === 'saveTool') && posts.filter(p => p.action === 'load').length === loads + 1 && (await page.textContent('#toast')) === '「在庫検証ダッシュボード」を「シフト」にも出しました', lk);
      // もう出ているパネルから開いたとき
      await page.click('article.card[data-biz="b2"] h2');
      await page.click('[data-tool-new]');
      check('二重登録：窓を開き直すと知らせは消えている', await note() === '');
      await page.fill('#toolForm [name=url]', 'https://shiitake-iot.web.app/stock-check.html');
      check('二重登録：そのツールがもうこのパネルに出ているときは、出すボタンは押せない', (await note()).includes('「出荷・在庫」にはもう出ています') && await page.$eval('#dupNote button[disabled]', b => !!b));
      // 別のツールとして登録
      await page.fill('#toolForm [name=name]', '在庫検証ダッシュボード（群馬用）');
      await page.click('[data-dup-new]');
      await page.waitForFunction(() => document.getElementById('toolDlg').open === false);
      const sv = posts.find(p => p.action === 'saveTool');
      check('二重登録：「別のツールとして登録」で、新しいツールとして登録を送る', sv && !sv.tool.id && sv.tool.url === 'https://shiitake-iot.web.app/stock-check.html' && sv.tool.name === '在庫検証ダッシュボード（群馬用）' && sv.tool.businessIds.join(',') === 'b2', sv);
      // 変更の窓では知らせない
      await page.click('[data-tool-edit="t06"]');
      await page.fill('#toolForm [name=url]', 'https://shiitake-iot.web.app/stock-check.html');
      check('二重登録：変更の窓では知らせない', await note() === '');
      await page.click('#toolDlg [data-close]');
      await page.close();
    }
    {
      // スマホ：2列
      const { page } = await open(browser, { canEdit: true, data: pr2Data(), page: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } });
      await page.waitForSelector('article.card');
      await page.click('[data-tool-new]');
      const m = await page.$eval('#bizPickList', e => ({ cols: getComputedStyle(e).gridTemplateColumns.split(' ').length, h: e.querySelector('label').getBoundingClientRect().height, over: e.scrollWidth > e.clientWidth }));
      check('窓：スマホでは2列（横にはみ出さない・1行 40px）', m.cols === 2 && m.h === 40 && !m.over, m);
      await page.close();
    }
    {
      // 業務が多いときは、一覧の中だけスクロールする
      const d = pr2Data();
      for (let i = 10; i <= 60; i++) d.businesses.push({ id: 'bx' + i, name: '追加の業務 ' + i, order: i, updatedAt: '', updatedBy: '' });
      const { page } = await open(browser, { canEdit: true, data: d, page: { viewport: { width: 1360, height: 700 } } });
      await page.waitForSelector('article.card');
      await page.click('[data-tool-new]');
      const s = await page.$eval('#bizPickList', e => ({ sh: e.scrollHeight, ch: e.clientHeight, oy: getComputedStyle(e).overflowY, n: e.querySelectorAll('input').length }));
      check('窓：業務が多いときは、一覧の中だけスクロールする（高さは画面の 4割まで）', s.n === 60 && s.sh > s.ch && s.ch <= 280 && s.oy === 'auto', s);
      await page.close();
    }
    {
      // GAS が複数のパネルを受け取れないとき（PR① の GAS）・移し替えの前：出すパネルは1つだけ選べる。二重登録の「出す」ボタンも出さない
      const d = pr2Data(); delete d.multiPanel;
      const { page, posts } = await open(browser, { canEdit: true, data: d });
      await page.waitForSelector('article.card');
      await page.click('article.card[data-biz="b2"] h2');
      await page.click('[data-tool-edit="t05"]');
      check('1つだけ選べるとき：変更の窓では開いたパネルだけにレ点', await picked(page) === 'b2', await picked(page));
      await page.check('#bizPickList input[value="b3"]');
      check('1つだけ選べるとき：ほかにレ点を付けると、前のレ点は外れる', await picked(page) === 'b3', await picked(page));
      await page.click('#toolSaveBtn');
      await page.waitForFunction(() => document.getElementById('toolDlg').open === false);
      const sv = posts.find(p => p.action === 'saveTool');
      check('1つだけ選べるとき：選んだ業務と開いたパネルを今までの形で送る', sv && sv.tool.businessId === 'b3' && sv.fromBusinessId === 'b2' && sv.tool.businessIds.join(',') === 'b3', sv);
      await page.click('[data-tool-new]');
      await page.fill('#toolForm [name=url]', 'https://shiitake-iot.web.app/stock-check.html');
      check('1つだけ選べるとき：二重登録の知らせは出すが、「このパネルにも出す」ボタンは出さない', (await page.$$('#dupNote [data-dup-link]')).length === 0 && (await page.$$('#dupNote [data-dup-new]')).length === 1);
      await page.close();
    }

    if (!LINKS) {
      // 再デプロイ前の GAS（links・linkTab を返さない）：業務の削除の確認は今までどおり
      const dialogs = [];
      const { page } = await open(browser, { canEdit: true });
      page.on('dialog', dl => { dialogs.push(dl.message()); dl.dismiss(); });
      await page.waitForSelector('article.card');
      await page.click('[data-biz-delete]');
      await page.waitForTimeout(100);
      check('業務の削除の確認：GAS が links を返さないときは今までどおり「ツールが残っていると削除できません」', dialogs[0] === '業務「収穫管理」を削除しますか？（ツールが残っていると削除できません）', dialogs);
      await page.close();
    }

    /* ---- GAS のエラー・中身の書き方 ---- */
    {
      const d = baseData(true);
      d.tools[4].name = '<img src=x onerror="window.__xss=1">在庫';
      d.tools[5].url = 'javascript:alert(1)';
      const { page } = await open(browser, { canEdit: true, data: d, fail: 'saveMemo' });
      await page.waitForSelector('article.card');
      check('ツール名の HTML は文字のまま出る', (await page.textContent('article.card[data-biz="b2"]')).includes('<img src=x') && await page.evaluate(() => !window.__xss));
      check('http(s) 以外の URL はリンクにしない', !(await page.$$eval('a', as => as.some(a => a.href.startsWith('javascript:')))));
      await page.click('article.card[data-biz="b2"] h2');
      await page.click('[data-tab="memo"]');
      await page.fill('#memoNew', 'x');
      await page.click('[data-memo-add]');
      await page.waitForSelector('#toast:not([hidden])');
      check('GAS のエラーを画面に出す', (await page.textContent('#toast')).includes('編集できる人ではありません'));
      await page.close();
    }
    {
      const { page } = await open(browser, { canEdit: false, data: { status: 'error', message: '@example.com のアカウントでログインしてください（今は a@example.org）' } });
      await page.waitForFunction(() => document.getElementById('status').textContent.includes('example.com'));
      check('読み込みで断られたら、理由を出す', await page.isHidden('#main'));
      await page.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  const ng = results.filter(r => !r).length;
  console.log(`\n${results.length - ng} / ${results.length} OK`);
  process.exit(ng ? 1 : 0);
})();
