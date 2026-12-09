// dashboard/info-hub.html の「ツール一覧」の検証（PR④）。Playwright で開き、Firebase のログインと GAS を偽物に差し替える。
// GAS の偽物は、本番の形（2026-12-08、まとめる関数を動かしたあと。業務 b3 の名前は 2026-12-09 の「工数・勤怠締め」）：業務 9 件・ツール 56 件・つながり 63 行（並び順は本番どおり）。
// 偽物の GAS は中身を覚えていて、setLinks・saveTool を受けると、そのとおりに変えて次の load で返す（本物と同じく、足したパネルでは最後）。
// 確かめること：
//  - 絞り込みのボタンの並びの右端に「ツール一覧」。押すと大きな窓
//  - 一覧：全部のツール（行）・全部の業務（列、パネルの並び順）・✓ の場所・出ている数・種類のまとまり → 名前順・
//    種類のラベルはまとまりの行だけ・名前で探す・どのパネルにも出ていないツールは一番下
//  - 付け外し：押すとすぐ ✓ と出ている数が変わる（足した＝緑の ＋・外した＝赤の －）／最後に押してから約1秒でまとめて1回／
//    送るのは1つずつ／付けて外したマスは送らない／保存中…→保存しました（窓の中の上）／最後の ✓ を外すときは確かめる／
//    失敗したら元に戻して理由を出す／閉じるまで行は動かない／閉じるとき、まだ送っていない分をすぐ送る／
//    足したパネルでは最後／履歴はそのパネルにだけ出る／保存が終わる前に画面を閉じると警告
//  - 名前を押すと「変更」の窓。保存すると一覧に出る／一覧からの登録はパネル無しでよく、一覧に行が増える
//  - 登録・変更の窓：レ点を全部外して保存できる（確かめる）
//  - 見るだけの人：✓ を押せない・「＋ ツール登録」が無い／GAS が古いとき（toolList が無い）は押せない
//  - 列の幅は 90px 以上／スマホ：横にずらせる・名前の列は止まる・長い名前は2行まで
//  - 見た目：レ点は太い ✔（文字として出す・18px）／出ているマスは薄い緑・足した直後は濃い緑＋「＋」・外した直後は赤＋「－」で見分けられる／
//    行にマウスを乗せてもマスの色は消えない／業務の列は全部同じ幅で、一番長い業務名が1行に入る／表は窓いっぱいに広げない／
//    名前の列は一番長いツール名に合わせる（320px で「…」）
// 実行：node tests/info-hub/verify_info_hub_list.js （dashboard の配信はこのテストが自分で行う。ポート 8814）
//       SHOT_DIR=フォルダ を付けると画面を保存する
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const PORT = 8814;
const DASH = path.join(__dirname, '..', '..', 'dashboard');
const GAS_URL = 'https://script.google.com/macros/s/TEST_INFO_HUB_LIST/exec';
const SHOT = process.env.SHOT_DIR || '';
const results = [];
function check(name, ok, detail) { results.push(!!ok); console.log(`${ok ? 'OK  ' : 'NG  '} ${name}${ok ? '' : '  → ' + JSON.stringify(detail)}`); }
const wait = ms => new Promise(r => setTimeout(r, ms));
const CKS = String.fromCharCode(0x2714, 0xFE0E); // 画面のレ点（✔ ＋ U+FE0E）
// 見た目の測り方：業務の列の幅・業務名が1行に入るか・表の幅・名前の列の幅
const look = page => page.evaluate(() => {
  const s = document.getElementById('listScroll'), tb = s.querySelector('table.tl');
  const hs = [...s.querySelectorAll('thead tr:first-child th.hd:not(.first)')];
  const lines = e => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map(x => Math.round(x.top))).size; };
  const nm = [...s.querySelectorAll('tbody .nmbtn')], nc = s.querySelector('tbody td.nmcell');
  const textW = e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().width; }; // 業務名の文字そのものの幅
  const longest = hs.reduce((a, e) => (textW(e) > textW(a) ? e : a), hs[0]);
  return {
    cols: hs.map(e => e.getBoundingClientRect().width), fit: hs.every(e => e.scrollWidth <= e.clientWidth && textW(e) <= e.clientWidth - 12), lines: hs.map(lines),
    nowrap: hs.every(e => getComputedStyle(e).whiteSpace === 'nowrap'), longest: longest.textContent,
    tableW: tb.getBoundingClientRect().width, scrollW: s.clientWidth, tableMin: getComputedStyle(tb).minWidth,
    nameW: nc.getBoundingClientRect().width, nameNat: Math.max(...nm.map(e => e.scrollWidth)), cut: nm.filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent),
    ellipsis: getComputedStyle(nm[0]).textOverflow,
  };
});
const cellLook = (page, sel) => page.$eval(sel, b => ({ text: b.textContent, size: getComputedStyle(b).fontSize, emoji: getComputedStyle(b).fontVariantEmoji, bg: getComputedStyle(b).backgroundColor, weight: getComputedStyle(b).fontWeight }));

const TYPES = ['ダッシュボード', 'スプレッドシート', 'GAS', 'PDF', '画像', 'フォルダ', 'その他'];
const BIZ = [['b2d1f0deded', '朝１'], ['b03f4a75b12', '朝２'], ['b1', '栽培管理'], ['b2', '出荷・在庫'], ['b3', '工数・勤怠締め'], ['b4', 'シフト'], ['b5', '栽培・発芽'], ['b71b6a05b3f', 'DB_共有'], ['bf25207f340', '開発管理']];
const D_ = 'ダッシュボード', SS = 'スプレッドシート', F = 'フォルダ', G = 'GAS';
// 本番のツールタブ（まとめる前）：[ID, 業務ID, 種類, ツール名, URL あり?, 並び順]
const TOOLS = [
  ['t01', 'b1', D_, '収穫状況ダッシュボード Plus', 1, 1], ['t02', 'b1', D_, '収穫量・菌床数ダッシュボード', 1, 2], ['t03', 'b1', G, '菌床数データ配信', 0, 11], ['t04', 'b1', G, '収穫予実 実績の取込', 0, 12],
  ['t05', 'b2', D_, '在庫検証ダッシュボード', 1, 2], ['t06', 'b2', D_, '日々の過不足確認シート', 1, 1], ['t07', 'b2', D_, '出荷・在庫・収穫予測（いなべ）', 1, 3],
  ['t08', 'b3', D_, '直近工数計画ダッシュボード', 1, 2], ['t09', 'b3', D_, '勤務時間ダッシュボード', 1, 1], ['t10', 'b3', G, '収穫見込（手入力）Webアプリ', 0, 8], ['t11', 'b3', G, '要員計画 日次コンテナ数', 0, 9], ['t12', 'b3', G, '要員計画 コンテナ数', 0, 10], ['t13', 'b3', G, '要員計画 Webアプリ', 0, 11],
  ['t14', 'b4', D_, '拠点シフト表', 1, 1], ['t15', 'b4', D_, '配送シフト管理', 1, 2], ['t16', 'b4', G, '拠点シフト表 Webアプリ', 0, 3],
  ['t17', 'b5', D_, '椎茸栽培標準化プロジェクト', 1, 1], ['t18', 'b5', G, '発芽進捗 号機の取込', 0, 2], ['t19', 'b5', G, '温度集計表', 0, 3], ['t20', 'b5', G, '工程カウント', 0, 4],
  ['t4247fb4513', 'b1', F, '収穫管理表', 1, 9], ['ta955f1494c', 'b1', F, '担当号機収穫管理', 1, 10],
  ['t012629c071', 'b2d1f0deded', D_, '拠点シフト', 1, 2], ['t2185cfd6ac', 'b2d1f0deded', D_, '在庫検証ダッシュボード', 1, 3], ['tebb4a07274', 'b2d1f0deded', D_, '直近工数計画', 1, 4], ['tca32d6127a', 'b2d1f0deded', D_, '日々の過不足確認シート', 1, 5],
  ['t83686f181a', 'b2d1f0deded', D_, '🍄 収穫状況ダッシュボード', 1, 6], ['t2ad4df3c1f', 'b2d1f0deded', SS, '2026年ファーム売上高・収穫量', 1, 7],
  ['t19b1699ca9', 'b3', SS, 'ファーム勤務時間', 1, 3], ['t0081318aa4', 'b3', SS, '標準労働時間', 1, 4], ['tb7e0bd180d', 'b3', SS, '勤怠実績_検証ツール', 1, 5], ['t345c2467d9', 'b3', SS, '勤怠実績_時間確認用', 1, 6],
  ['t5f2cb4db01', 'b71b6a05b3f', SS, 'DB共有', 1, 1], ['t3ac436761e', 'b71b6a05b3f', SS, 'DB共有_拠点シフト_データ', 1, 2], ['t46787e2aee', 'b71b6a05b3f', SS, 'DB共有_勤怠実績_データ', 1, 3], ['t20c33dd414', 'b71b6a05b3f', SS, '収穫見込_手入力', 1, 4],
  ['t93a79ea661', 'b4', SS, '栽培 出荷 シフト表25.9~', 1, 4], ['t3097841014', 'b4', SS, '勤務表', 1, 5], ['t3dd17b5595', 'b4', SS, '南丹勤務表', 1, 6], ['t9d2db3a7d3', 'b3', F, '02_勤怠_管理事務', 1, 7],
  ['tb5c8f6a10a', 'b2', D_, '出荷・販売予実管理', 1, 4], ['t0a8a40e820', 'b2d1f0deded', D_, '出荷・販売予実管理', 1, 1], ['t62d505c25f', 'b2', SS, '販売予実抽出シート', 1, 5], ['teed9f4657c', 'b71b6a05b3f', SS, '販売予実抽出シート', 1, 5],
  ['t38b033fb8e', 'b2', SS, '販売抽出シート(商品別)', 1, 6], ['t8c34c6b921', 'b2', F, '10_生産関連', 1, 7], ['tacded8d82d', 'b03f4a75b12', SS, '菌床発注量決定プロセス', 1, 1],
  ['tcc228c09fe', 'b1', F, '20_総合工程表', 1, 3], ['t569bc86f31', 'b1', SS, 'いなべ栽培計画(工程表)', 1, 4], ['tf94ed2d093', 'b1', SS, '群馬　総合工程表', 1, 5], ['t14df04cdc6', 'b1', SS, '南丹工程表', 1, 6], ['t7de3926711', 'b1', SS, '2026.5いなべ収穫計画', 1, 7],
  ['t905d5b0f1c', 'b03f4a75b12', SS, '菌床_発芽進捗_拠点別・号機別', 1, 3], ['t9f507b96fd', 'b03f4a75b12', SS, '菌床発注量決定プロセス の入力サンプル', 1, 2], ['t0e2ec78eb5', 'b5', SS, '菌床_発芽進捗_拠点別・号機別', 1, 5],
  ['t27d8ff8692', 'b5', SS, 'ファーム温度集計表', 1, 6], ['tf652676eca', 'b03f4a75b12', SS, 'ファーム温度集計表', 1, 7], ['t9900998ae2', 'bf25207f340', G, 'Google Apps Script', 1, 1], ['t2c94e13671', 'bf25207f340', G, 'K_情報管理', 1, 2],
  ['tbf8591f7a5', 'b1', SS, '2026.5群馬収穫計画', 1, 8], ['t01fbc482b7', 'b03f4a75b12', SS, '26/いなべ担当号機収穫管理', 1, 4], ['t2fd9ef43c8', 'b03f4a75b12', SS, '26/群馬担当号機収穫管理', 1, 5], ['tb847607df4', 'b03f4a75b12', SS, '26/南丹担当号機収穫管理', 1, 6],
];
const PAIRS = [['t14', 't012629c071'], ['t06', 'tca32d6127a'], ['t01', 't83686f181a'], ['tb5c8f6a10a', 't0a8a40e820'], ['t62d505c25f', 'teed9f4657c'], ['t905d5b0f1c', 't0e2ec78eb5'], ['t27d8ff8692', 'tf652676eca']];
const KEEP_OF = Object.fromEntries(PAIRS.map(([k, d]) => [d, k]));

// 偽物の GAS が覚えている中身（まとめたあとの本番の形）。orphans：どのパネルにも出ていないツール（[ID, 種類, 名前]）
function makeState(opt) {
  opt = opt || {};
  return {
    me: { email: opt.canEdit ? 'm.kodama@10-ff.com' : 'staff@10-ff.com', canEdit: !!opt.canEdit, canReorder: !!opt.canEdit },
    businesses: BIZ.map(([id, name], i) => ({ id, name, order: i + 1, updatedAt: '2026-12-05 10:00', updatedBy: 'm.kodama@10-ff.com' })),
    tools: TOOLS.filter(t => !KEEP_OF[t[0]]).map(([id, b, type, name, hasUrl]) => ({ id, type, name, url: hasUrl ? 'https://docs.google.com/spreadsheets/d/' + id + '/edit' : '', source: '', updatedAt: '2026-12-05 10:00', updatedBy: 'm.kodama@10-ff.com' }))
      .concat((opt.orphans || []).map(([id, type, name]) => ({ id, type, name, url: '', source: '', updatedAt: '2026-12-08 10:00', updatedBy: 'm.kodama@10-ff.com' }))),
    links: TOOLS.map(([id, b, , , , order]) => ({ toolId: KEEP_OF[id] || id, businessId: b, order })),
    specs: [], memos: [],
    history: [{ id: 'h1', at: '2026-12-08 10:00', businessId: 'b2', toolId: 't05', origin: '画面', op: '変更', text: '「在庫検証ダッシュボード」を変更（開く先URL）', by: 'm.kodama@10-ff.com', pr: '', commit: '', autoText: '', editedBy: '', editedAt: '', hidden: false }],
    toolList: opt.toolList !== false,
  };
}
// load の返事（本物と同じ形：links はパネルの並び → 業務の中の並び順、tools に businessId・order・businessIds）
function loadBody(st) {
  const rank = Object.fromEntries(st.businesses.map((b, i) => [b.id, i]));
  const links = st.links.slice().sort((a, b) => (rank[a.businessId] - rank[b.businessId]) || (a.order - b.order));
  return {
    status: 'ok', me: st.me, repo: 'rikeda-code/shiitake-iot', githubImported: '2026-12-08 05:00', toolTypes: TYPES,
    linkTab: true, multiPanel: true, toolList: st.toolList || undefined,
    businesses: st.businesses, links,
    tools: st.tools.map(t => { const mine = links.filter(l => l.toolId === t.id); return Object.assign({}, t, { businessId: mine[0] ? mine[0].businessId : '', order: mine[0] ? mine[0].order : '', businessIds: mine.map(l => l.businessId) }); }),
    specs: st.specs, history: st.history, memos: st.memos,
  };
}
let hid = 100;
function applySetLinks(st, changes) {
  const name = id => st.tools.find(t => t.id === id).name, bname = id => st.businesses.find(b => b.id === id).name;
  const want = new Map();
  changes.forEach(c => want.set(c.toolId + '|' + c.businessId, c.on));
  want.forEach((on, k) => {
    const [tid, bid] = k.split('|'), has = st.links.some(l => l.toolId === tid && l.businessId === bid);
    if (on && !has) {
      st.links.push({ toolId: tid, businessId: bid, order: Math.max(0, ...st.links.filter(l => l.businessId === bid).map(l => l.order)) + 1 });
      st.history.unshift({ id: 'h' + (++hid), at: '2026-12-09 10:00', businessId: bid, toolId: tid, origin: '画面', op: 'パネルに追加', text: `「${name(tid)}」を ${bname(bid)} に追加`, by: 'm.kodama@10-ff.com', pr: '', commit: '', autoText: '', editedBy: '', editedAt: '', hidden: false });
    } else if (!on && has) {
      st.links = st.links.filter(l => !(l.toolId === tid && l.businessId === bid));
      st.history.unshift({ id: 'h' + (++hid), at: '2026-12-09 10:00', businessId: bid, toolId: tid, origin: '画面', op: 'パネルから外す', text: `「${name(tid)}」を ${bname(bid)} から外す`, by: 'm.kodama@10-ff.com', pr: '', commit: '', autoText: '', editedBy: '', editedAt: '', hidden: false });
    }
  });
}
function applySaveTool(st, t) {
  let tool = st.tools.find(x => x.id === t.id);
  if (!tool) { tool = { id: 'tnew' + (++hid), url: '', source: '', updatedAt: '2026-12-09 10:00', updatedBy: 'm.kodama@10-ff.com' }; st.tools.push(tool); }
  Object.assign(tool, { type: t.type, name: t.name, url: t.url, source: t.source });
  const ids = t.businessIds || [];
  st.links = st.links.filter(l => l.toolId !== tool.id || ids.includes(l.businessId));
  ids.forEach(bid => { if (!st.links.some(l => l.toolId === tool.id && l.businessId === bid)) applySetLinks(st, [{ toolId: tool.id, businessId: bid, on: true }]); });
  return tool.id;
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

// opt.state：偽物の GAS の中身／opt.handle(body, r)：テストごとに返事を変える（true を返すとそこで終わり）／opt.page：画面の大きさなど
async function open(browser, opt) {
  const page = await browser.newPage(Object.assign({ viewport: { width: 1920, height: 1080 } }, opt.page || {}));
  const st = opt.state;
  const posts = [], live = { now: 0, max: 0 };
  await page.addInitScript(([u, gas]) => { window.__FAKE_USER = u; window.__INFO_GAS_URL = gas; }, [st.me.email, GAS_URL]);
  await page.route('https://www.gstatic.com/**', r => r.fulfill({ contentType: 'text/javascript', body: r.request().url().includes('firebase-app') ? FAKE_FIREBASE : '' }));
  await page.route('https://fonts.googleapis.com/**', r => r.fulfill({ body: '' }));
  await page.route(GAS_URL, async r => {
    const body = JSON.parse(r.request().postData());
    posts.push(body);
    if (body.action === 'setLinks') { live.now++; live.max = Math.max(live.max, live.now); }
    try {
      if (opt.handle && await opt.handle(body, r)) return;
      if (body.action === 'load') return await r.fulfill({ contentType: 'application/json', body: JSON.stringify(loadBody(st)) });
      if (!st.me.canEdit) return await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'error', message: '編集できる人ではありません（見ることだけできます）' }) });
      if (body.action === 'setLinks') { applySetLinks(st, body.changes); return await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok' }) }); }
      if (body.action === 'saveTool') { const id = applySaveTool(st, body.tool); return await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok', id, changed: true }) }); }
      return await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'ok' }) });
    } finally { if (body.action === 'setLinks') live.now--; }
  });
  await page.goto(`http://localhost:${PORT}/info-hub.html`);
  await page.waitForSelector('article.card');
  return { page, posts, live };
}
const openList = async page => { await page.click('[data-list-open]'); await page.waitForSelector('#listDlg[open] table.tl'); };
const sets = posts => posts.filter(p => p.action === 'setLinks');
// 一覧の今の中身
const grid = page => page.evaluate(() => {
  const q = s => [...document.querySelectorAll(s)];
  return {
    heads: q('#listScroll thead tr:first-child th.hd:not(.first)').map(e => e.textContent),
    counts: q('#listScroll thead tr.cnt th.cn:not(.first)').map(e => Number(e.textContent)),
    rows: q('#listScroll tbody tr[data-row]').map(e => e.dataset.row),
    names: q('#listScroll tbody tr[data-row] .nmbtn').map(e => e.textContent),
    groups: q('#listScroll tbody tr.grp').map(e => e.dataset.grp + ':' + e.textContent.replace(/\s+/g, ' ').trim()),
    on: q('#listScroll [data-ck][aria-pressed="true"], #listScroll td.ck span').filter(e => e.textContent.includes(String.fromCharCode(0x2714))).map(e => e.dataset.ck || '').sort(),
    title: (document.querySelector('#listScroll thead th.first') || {}).textContent,
  };
});
const cell = (page, bid, tid) => page.locator(`#listScroll [data-ck="${bid}|${tid}"]`);
const cellInfo = (page, bid, tid) => page.evaluate(k => { const b = document.querySelector(`#listScroll [data-ck="${k}"]`); const td = b.closest('td'); return { cls: td.className, text: b.textContent, pressed: b.getAttribute('aria-pressed'), after: getComputedStyle(b, '::after').content, bg: getComputedStyle(b).backgroundColor, color: getComputedStyle(b).color }; }, bid + '|' + tid);
const saving = page => page.evaluate(() => { const e = document.getElementById('listSaving'); return e.hidden ? '' : e.textContent; });

(async () => {
  const srv = await serve();
  const browser = await chromium.launch();
  try {
    /* ---- 一覧の中身（編集できる人・1920） ---- */
    {
      const st = makeState({ canEdit: true });
      const expectOn = st.links.map(l => l.businessId + '|' + l.toolId).sort();
      const { page, posts } = await open(browser, { state: st });
      const chips = await page.evaluate(() => { const c = document.getElementById('chips'), b = c.lastElementChild; return { last: b.textContent, cls: b.className, chips: [...c.querySelectorAll('.chip')].map(x => x.textContent).join(','), gap: c.getBoundingClientRect().right - b.getBoundingClientRect().right, top: b.getBoundingClientRect().top - c.querySelector('.chip').getBoundingClientRect().top }; });
      check('「ツール一覧」は絞り込みのボタンの並びの右端（絞り込みのボタンはそのまま）', chips.last === 'ツール一覧' && chips.cls === 'listbtn' && chips.chips === 'すべて,' + TYPES.join(',') && chips.gap < 40 && Math.abs(chips.top) < 4, chips);
      await openList(page);
      const box = await page.$eval('#listDlg', d => { const r = d.getBoundingClientRect(); return { w: r.width, h: r.height }; });
      check('押すと大きな窓で開く（1920 では幅 1500・高さは画面いっぱい近く）', box.w === 1500 && box.h >= 1080 - 30, box);
      const g = await grid(page);
      check('列：全部の業務がパネルの並び順', g.heads.join(',') === BIZ.map(b => b[1]).join(','), g.heads);
      check('行：全部のツール（56 件）。見出しに件数', g.rows.length === 56 && new Set(g.rows).size === 56 && g.title === 'ツール（56件）', [g.rows.length, g.title]);
      check('✓ の場所がつながりのとおり（63 マス）', JSON.stringify(g.on) === JSON.stringify(expectOn), [g.on.length, expectOn.length]);
      check('出ている数：業務ごとのつながりの数', g.counts.join(',') === BIZ.map(([id]) => st.links.filter(l => l.businessId === id).length).join(','), g.counts);
      const tById = Object.fromEntries(st.tools.map(t => [t.id, t]));
      const order = TYPES.filter(ty => st.tools.some(t => t.type === ty));
      // 名前順は、画面と同じブラウザの日本語の並べ方で作る（Node とブラウザで漢字の並べ方が違うため）
      const want = await page.evaluate(([order, tools]) => order.flatMap(ty => tools.filter(t => t.type === ty).map(t => t.name).sort((a, b) => a.localeCompare(b, 'ja'))), [order, st.tools]);
      check('並び：種類のまとまり（種類の並び）→ 名前順', g.names.join('|') === want.join('|') && g.groups.map(x => x.split(':').slice(0, 2).join(':')).join(',') === order.map(t => 't:' + t).join(','), [g.groups, g.names.slice(0, 5)]);
      check('まとまりの行に種類と件数', g.groups.join(' / ') === order.map(ty => `t:${ty}:${ty === SS ? 'シート' : ty}${st.tools.filter(t => t.type === ty).length}件`).join(' / '), g.groups);
      check('種類のラベルはまとまりの行だけ（ツールの行には無い）', await page.$$eval('#listScroll tbody tr[data-row] .badge', e => e.length) === 0 && await page.$$eval('#listScroll tbody tr.grp .badge', e => e.length) === order.length);
      check('どのパネルにも出ていないツールが無いときは、そのまとまりは出ない', !g.groups.some(x => x.startsWith('orph')));
      check('窓の中に「＋ ツール登録」・名前で探す・使い方の説明', await page.isVisible('#listNew') && await page.isVisible('#listQ') && (await page.textContent('#listNote')).startsWith('✓ のマスを押すと'));
      const wd = await page.$$eval('#listScroll thead th.hd:not(.first)', es => es.map(e => e.getBoundingClientRect().width));
      check('列の幅は 90px 以上', wd.every(w => w >= 90), wd);
      const lk = await look(page);
      check('1920：業務の列は全部同じ幅', Math.max(...lk.cols) - Math.min(...lk.cols) < 0.5, lk.cols);
      check('1920：業務名は折り返さず1行に収まる（一番長いのは「工数・勤怠締め」）', lk.nowrap && lk.fit && lk.lines.every(n => n === 1) && lk.longest === '工数・勤怠締め', lk);
      check('1920：表は窓いっぱいに広げない（min-width 無し・表は窓より狭い）', lk.tableMin !== '100%' && lk.tableW < lk.scrollW - 100, [lk.tableMin, lk.tableW, lk.scrollW]);
      check('1920：名前の列は一番長いツール名に合わせる（320px で「…」）', lk.nameW <= 320 && (lk.nameW >= 319 ? lk.cut.length > 0 : Math.abs(lk.nameW - (lk.nameNat + 26)) <= 2) && lk.ellipsis === 'ellipsis', [lk.nameW, lk.nameNat, lk.cut]);
      // マスの見た目：出ているマス（薄い緑）・出ていないマス
      const onSel = '#listScroll [data-ck="' + st.links[0].businessId + '|' + st.links[0].toolId + '"]';
      const offSel = '#listScroll [data-ck][aria-pressed="false"]';
      const on1 = await cellLook(page, onSel), off1 = await cellLook(page, offSel);
      check('レ点は太い ✔ を文字として出す（U+FE0E・font-variant-emoji: text・18px・太字）', on1.text === CKS && on1.size === '18px' && on1.emoji === 'text' && Number(on1.weight) >= 700, on1);
      check('出ているマスは薄い緑（#f0fdf4）、出ていないマスは色なし', on1.bg === 'rgb(240, 253, 244)' && off1.bg === 'rgba(0, 0, 0, 0)' && off1.text === '', [on1, off1]);
      await page.hover('#listScroll tr[data-row="' + st.links[0].toolId + '"] td.nmcell');
      const on2 = await cellLook(page, onSel);
      check('行にマウスを乗せても、マスの色は消えない', on2.bg === on1.bg, on2);
      await page.hover(onSel);
      const on3 = await cellLook(page, onSel);
      check('マスにマウスを乗せても、マスの色は消えない（枠で示す）', on3.bg === on1.bg, on3);
      // 名前で探す
      await page.fill('#listQ', '収穫');
      const g2 = await grid(page);
      check('名前で探す：名前に入っているツールだけ（まとまりの件数も）', g2.names.length > 0 && g2.names.every(n => n.includes('収穫')) && g2.names.length === st.tools.filter(t => t.name.includes('収穫')).length
        && g2.title === `ツール（${g2.names.length}件）` && g2.counts.join(',') === g.counts.join(','), g2);
      await page.fill('#listQ', 'ありえない名前');
      check('名前で探す：無ければ「名前に合うツールはありません」', (await page.textContent('#listScroll tbody')).includes('名前に合うツールはありません'));
      await page.fill('#listQ', '');
      if (SHOT) await page.screenshot({ path: path.join(SHOT, '1_一覧_1920.png') });
      check('開いただけでは何も送らない', sets(posts).length === 0 && !tById.x);
      await page.close();
    }

    /* ---- 付け外し：まとめて保存・印・数・行は動かない・閉じるときの保存 ---- */
    {
      const st = makeState({ canEdit: true });
      const dialogs = [];
      const { page, posts, live } = await open(browser, { state: st });
      page.on('dialog', dl => { dialogs.push(dl.message()); dl.accept(); });
      await openList(page);
      const g0 = await grid(page);
      const col = bid => BIZ.findIndex(b => b[0] === bid);
      // 在庫検証ダッシュボード（t05、出荷・在庫）を シフト に出す・拠点シフト表（t14、朝１・シフト）を 朝１ から外す
      await cell(page, 'b4', 't05').click();
      await cell(page, 'b2d1f0deded', 't14').click();
      const a = await cellInfo(page, 'b4', 't05'), d = await cellInfo(page, 'b2d1f0deded', 't14');
      const g1 = await grid(page);
      check('押すとすぐ ✓ が付く。足したマスは緑で「＋」', a.cls === 'ck add' && a.text === CKS && a.pressed === 'true' && a.after.includes('＋') && a.bg === 'rgb(187, 247, 208)', a);
      check('出ているマス・足した直後・外した直後の色がそれぞれ違う', new Set(['rgb(240, 253, 244)', a.bg, d.bg]).size === 3, [a.bg, d.bg]);
      check('押すとすぐ ✓ が外れる。外したマスは赤で「－」', d.cls === 'ck del' && d.text === '' && d.pressed === 'false' && d.after.includes('－') && d.bg === 'rgb(254, 226, 226)', d);
      check('出ている数がすぐ変わる（シフト +1・朝１ −1）', g1.counts[col('b4')] === g0.counts[col('b4')] + 1 && g1.counts[col('b2d1f0deded')] === g0.counts[col('b2d1f0deded')] - 1, [g0.counts, g1.counts]);
      check('窓の中の上に「保存中…」', await saving(page) === '保存中…');
      await wait(600);
      check('最後に押してから1秒たつまでは送らない', sets(posts).length === 0);
      await page.waitForFunction(() => document.getElementById('listSaving').textContent === '保存しました');
      const s1 = sets(posts);
      check('約1秒後に、まとめて1回だけ送る（2マス）', s1.length === 1 && JSON.stringify(s1[0].changes.slice().sort((x, y) => x.toolId.localeCompare(y.toolId))) === JSON.stringify([{ toolId: 't05', businessId: 'b4', on: true }, { toolId: 't14', businessId: 'b2d1f0deded', on: false }]), s1);
      check('保存できたら「保存しました」（窓の中）', await saving(page) === '保存しました' && await page.isHidden('#toast'));
      if (SHOT) await page.screenshot({ path: path.join(SHOT, '3_マスを押した.png') });
      // 付けて外したマスは送らない
      await cell(page, 'b5', 't06').click();
      await cell(page, 'b5', 't06').click();
      await wait(1400);
      check('付けて、すぐ外したマスは送らない（印も消える）', sets(posts).length === 1 && (await cellInfo(page, 'b5', 't06')).cls === 'ck', await cellInfo(page, 'b5', 't06'));
      // 最後の ✓：取り消すと何もしない・確かめてから外す
      page.removeAllListeners('dialog');
      page.once('dialog', dl => { dialogs.push(dl.message()); dl.dismiss(); });
      await cell(page, 'b5', 't20').click();
      check('最後の ✓ を外すときは確かめる（取り消すと外さない）', dialogs.slice(-1)[0] === 'このツールはどのパネルにも出なくなります。外しますか？' && (await cellInfo(page, 'b5', 't20')).text === CKS, dialogs);
      page.once('dialog', dl => { dialogs.push(dl.message()); dl.accept(); });
      await cell(page, 'b5', 't20').click();
      check('確かめて外すと ✓ が外れる', (await cellInfo(page, 'b5', 't20')).cls === 'ck del');
      check('2つ以上のパネルに出ているツールの ✓ は確かめずに外す', dialogs.length === 2);
      const g2 = await grid(page);
      check('閉じるまで行は動かない（0個になっても GAS のまとまりのまま）', g2.rows.join(',') === g0.rows.join(',') && g2.groups.join(',') === g0.groups.join(','), g2.groups);
      // 送っている間に押す：送るのは1つずつ
      await page.waitForFunction(() => document.getElementById('listSaving').textContent === '保存しました');
      check('ここまで、同時に送ったことはない', live.max === 1, live);
      // 閉じるとき、まだ送っていない分をすぐ送る
      const before = sets(posts).length, loads = posts.filter(p => p.action === 'load').length;
      await cell(page, 'b4', 't09').click();
      const t0 = Date.now();
      await page.click('#listClose');
      await page.waitForFunction(() => document.getElementById('toast').textContent === '保存しました');
      check('閉じるとき、まだ送っていない分をすぐ送り、読み直す', sets(posts).length === before + 1 && sets(posts).slice(-1)[0].changes[0].toolId === 't09' && Date.now() - t0 < 900
        && posts.filter(p => p.action === 'load').length === loads + 1 && !(await page.$eval('#listDlg', x => x.open)), sets(posts).slice(-1));
      // 足したパネルでは最後・履歴はそのパネルにだけ出る
      const shift = await page.$$eval('article.card[data-biz="b4"] .trow .nm', es => es.map(e => e.textContent));
      check('足したパネル（シフト）では最後に入る', shift.slice(-2).join(',') === '在庫検証ダッシュボード,勤務時間ダッシュボード', shift);
      await page.click('article.card[data-biz="b4"] h2');
      await page.click('[data-tab="history"]');
      const h4 = await page.textContent('#detail .hist');
      await page.click('article.card[data-biz="b2"] h2');
      const h2 = await page.textContent('#detail .hist');
      check('履歴：パネルに追加の行は、そのパネル（シフト）にだけ出る', h4.includes('「在庫検証ダッシュボード」を シフト に追加') && h4.includes('パネルに追加') && !h2.includes('シフト に追加'), [h4.slice(0, 120)]);
      // 開き直すと、0個になったツールは一番下のまとまりへ
      await openList(page);
      const g3 = await grid(page);
      check('開き直すと、どのパネルにも出ていないツール（工程カウント）は一番下のまとまり', g3.groups.slice(-1)[0] === 'orph:⚠ どのパネルにも出ていないツール（1件）' && g3.rows.slice(-1)[0] === 't20', g3.groups);
      check('開き直すと、印（＋・－）は消えている', await page.$$eval('#listScroll td.ck.add, #listScroll td.ck.del', e => e.length) === 0);
      await page.close();
    }

    /* ---- 送るのは1つずつ・保存が終わる前の警告 ---- */
    {
      const st = makeState({ canEdit: true });
      let hold = null;
      const { page, posts, live } = await open(browser, { state: st, handle: async body => { if (body.action === 'setLinks' && !hold) { hold = wait(1500); await hold; } return false; } });
      await openList(page);
      await cell(page, 'b4', 't05').click();
      await page.waitForFunction(() => true);
      await wait(1200); // 1つ目を送っている
      check('1つ目を送っている間', sets(posts).length === 1);
      await cell(page, 'b4', 't06').click();
      const warn = await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
      check('保存が終わる前に画面を閉じようとすると警告', warn);
      await wait(1100);
      check('送っている間に押した分は、まだ送らない（同時に2つ送らない）', sets(posts).length === 1);
      await page.waitForFunction(() => document.getElementById('listSaving').textContent === '保存しました', null, { timeout: 5000 });
      check('1つ目が終わってから、押した分を送る（同時に送ったことはない）', sets(posts).length === 2 && sets(posts)[1].changes[0].toolId === 't06' && live.max === 1, [sets(posts), live]);
      const warn2 = await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
      check('保存が終わったら警告しない', !warn2);
      await page.close();
    }

    /* ---- 失敗したら戻す ---- */
    {
      const st = makeState({ canEdit: true });
      let fail = true;
      const { page, posts } = await open(browser, { state: st, handle: async (body, r) => {
        if (body.action === 'setLinks' && fail) { await r.fulfill({ contentType: 'application/json', body: JSON.stringify({ status: 'error', message: 'ほかの人がツールか業務を消したので読み直します' }) }); return true; }
        return false;
      } });
      await openList(page);
      const g0 = await grid(page);
      const loads = posts.filter(p => p.action === 'load').length;
      await cell(page, 'b4', 't05').click();
      await cell(page, 'b2', 't06').click();
      await page.waitForFunction(() => document.getElementById('listSaving').textContent.startsWith('保存できませんでした'));
      await wait(300);
      const g1 = await grid(page);
      check('失敗したら、送った分を元に戻す（✓・出ている数・印）', JSON.stringify(g1.on) === JSON.stringify(g0.on) && g1.counts.join(',') === g0.counts.join(',') && await page.$$eval('#listScroll td.ck.add, #listScroll td.ck.del', e => e.length) === 0, [g1.counts, g0.counts]);
      const msg = await page.$eval('#listSaving', e => [e.textContent, e.className, getComputedStyle(e).backgroundColor]);
      check('失敗の理由を窓の中の上に出す（赤）', msg[0] === '保存できませんでした：ほかの人がツールか業務を消したので読み直します（押した分は元に戻しました）' && msg[1].includes('bad') && msg[2] === 'rgb(185, 28, 28)', msg);
      check('失敗したら読み直す（窓は開いたまま）', posts.filter(p => p.action === 'load').length === loads + 1 && await page.$eval('#listDlg', d => d.open));
      fail = false;
      await cell(page, 'b4', 't05').click();
      await page.waitForFunction(() => document.getElementById('listSaving').textContent === '保存しました');
      check('そのあと押すと、また保存できる', sets(posts).length === 2 && sets(posts)[1].changes.length === 1);
      await page.close();
    }

    /* ---- 名前で変更の窓・一覧からの登録・どのパネルにも出ていないツール ---- */
    {
      const st = makeState({ canEdit: true, orphans: [['tor1', 'PDF', '作業手順書'], ['tor2', SS, '古い集計表']] });
      const dialogs = [];
      const { page, posts } = await open(browser, { state: st });
      page.on('dialog', dl => { dialogs.push(dl.message()); dl.accept(); });
      await openList(page);
      const g = await grid(page);
      check('どのパネルにも出ていないツールは一番下にまとめる（件数つき・名前順）', g.groups.slice(-1)[0] === 'orph:⚠ どのパネルにも出ていないツール（2件）' && g.rows.slice(-2).join(',') === 'tor2,tor1' && g.rows.length === 58, [g.groups.slice(-1), g.rows.slice(-2)]);
      const orphColor = await page.$eval('#listScroll tr.grp.orph th', e => [getComputedStyle(e).backgroundColor, getComputedStyle(e).color]);
      check('そのまとまりの行は赤みの色', orphColor[0] === 'rgb(254, 242, 242)' && orphColor[1] === 'rgb(153, 27, 27)', orphColor);
      if (SHOT) {
        await page.$eval('#listScroll', e => { e.scrollTop = e.scrollHeight; });
        await page.screenshot({ path: path.join(SHOT, '4_どこにも出ていないツール.png') });
        await page.$eval('#listScroll', e => { e.scrollTop = 0; });
      }
      // 名前を押すと変更の窓
      await page.click('#listScroll [data-open-tool="t05"]');
      await page.waitForSelector('#toolDlg[open]');
      const w = await page.evaluate(() => ({ title: document.getElementById('toolDlgTitle').textContent, name: document.querySelector('#toolForm [name=name]').value, picked: [...document.querySelectorAll('#bizPickList input:checked')].map(i => i.value).join(','), here: document.querySelectorAll('#bizPickList .nm.here').length, list: document.getElementById('listDlg').open }));
      check('名前を押すと、そのツールの「変更」の窓が開く（出ているパネルにレ点・今のパネルの太字は無い・一覧は開いたまま）', w.title === 'ツールの変更' && w.name === '在庫検証ダッシュボード' && w.picked === 'b2' && w.here === 0 && w.list, w);
      await page.fill('#toolForm [name=name]', '在庫検証ダッシュボード（新）');
      await page.check('#bizPickList input[value="b4"]');
      await page.click('#toolSaveBtn');
      await page.waitForFunction(() => !document.getElementById('toolDlg').open);
      await page.waitForFunction(() => [...document.querySelectorAll('#listScroll .nmbtn')].some(e => e.textContent === '在庫検証ダッシュボード（新）'));
      const g2 = await grid(page);
      const sv = posts.filter(p => p.action === 'saveTool').slice(-1)[0];
      check('変更の窓で保存すると、一覧に出る（名前・✓）。行の場所はそのまま', sv.tool.id === 't05' && sv.tool.businessIds.join(',') === 'b2,b4' && g2.on.includes('b4|t05') && g2.rows.join(',') === g.rows.join(',') && await saving(page) === '保存しました', [sv.tool, g2.rows.indexOf('t05'), g.rows.indexOf('t05')]);
      // 一覧からの登録：パネル無し
      await page.click('#listNew');
      await page.waitForSelector('#toolDlg[open]');
      const nw = await page.evaluate(() => ({ title: document.getElementById('toolDlgTitle').textContent, picked: document.querySelectorAll('#bizPickList input:checked').length, dis: document.getElementById('toolSaveBtn').disabled, help: document.getElementById('bizPickHelp').textContent, cls: document.getElementById('bizPickHelp').className }));
      check('一覧からの登録：レ点は付いていない。そのままで保存できる（どのパネルにも出さないと出る）', nw.title === 'ツールの登録' && nw.picked === 0 && !nw.dis && nw.help.startsWith('どのパネルにも出しません') && !nw.cls.includes('bad'), nw);
      await page.fill('#toolForm [name=name]', 'あたらしい手順書');
      await page.selectOption('#toolForm [name=type]', 'PDF');
      const nd = dialogs.length;
      await page.click('#toolSaveBtn');
      await page.waitForFunction(() => !document.getElementById('toolDlg').open);
      await page.waitForFunction(() => [...document.querySelectorAll('#listScroll .nmbtn')].some(e => e.textContent === 'あたらしい手順書'));
      const reg = posts.filter(p => p.action === 'saveTool').slice(-1)[0];
      const g3 = await grid(page);
      check('一覧からの登録：パネル無しで送る（確かめない）', !reg.tool.id && reg.tool.businessIds.length === 0 && reg.tool.businessId === '' && dialogs.length === nd, reg.tool);
      check('一覧に行が増える（どのパネルにも出ていないツールのまとまりに、名前順で）', g3.rows.length === 59 && g3.groups.slice(-1)[0] === 'orph:⚠ どのパネルにも出ていないツール（3件）' && g3.names.slice(-3).join(',') === await page.evaluate(() => ['あたらしい手順書', '古い集計表', '作業手順書'].sort((a, b) => a.localeCompare(b, 'ja')).join(',')), [g3.groups.slice(-1), g3.names.slice(-3)]);
      // 一覧から開いた登録の窓では「このパネルにも出す」は出さない
      await page.click('#listNew');
      await page.fill('#toolForm [name=url]', 'https://docs.google.com/spreadsheets/d/t05/edit');
      const dup = await page.evaluate(() => ({ shown: !document.getElementById('dupNote').hidden, link: document.querySelectorAll('#dupNote [data-dup-link]').length, nw: document.querySelectorAll('#dupNote [data-dup-new]').length }));
      check('一覧からの登録：同じ URL の知らせは出すが、「このパネルにも出す」は出さない', dup.shown && dup.link === 0 && dup.nw === 1, dup);
      await page.click('#toolDlg [data-close]');
      // ✓ を押してすぐ名前を押す：先に送ってから窓を開く
      await cell(page, 'b5', 't05').click();
      await page.click('#listScroll [data-open-tool="t06"]');
      await page.waitForSelector('#toolDlg[open]');
      check('✓ を押してすぐ名前を押すと、先に付け外しを送ってから窓を開く', sets(posts).length === 1 && sets(posts)[0].changes[0].businessId === 'b5');
      await page.click('#toolDlg [data-close]');
      await page.close();
    }

    /* ---- 登録・変更の窓：レ点を全部外して保存（確かめる） ---- */
    {
      const st = makeState({ canEdit: true });
      const dialogs = [];
      let answer = false;
      const { page, posts } = await open(browser, { state: st });
      page.on('dialog', dl => { dialogs.push(dl.message()); answer ? dl.accept() : dl.dismiss(); });
      await page.click('article.card[data-biz="b2"] h2');
      await page.click('[data-tool-edit="t06"]');
      await page.uncheck('#bizPickList input[value="b2d1f0deded"]');
      await page.uncheck('#bizPickList input[value="b2"]');
      const s = await page.evaluate(() => ({ dis: document.getElementById('toolSaveBtn').disabled, help: document.getElementById('bizPickHelp').textContent }));
      check('変更の窓：レ点を全部外しても保存ボタンは押せる', !s.dis && s.help.startsWith('どのパネルにも出しません'), s);
      await page.click('#toolSaveBtn');
      await wait(200);
      check('変更の窓：全部外して保存すると確かめる（取り消すと送らない・窓は開いたまま）', dialogs[0] === 'このツールはどのパネルにも出なくなります。外しますか？' && !posts.some(p => p.action === 'saveTool') && await page.$eval('#toolDlg', d => d.open), dialogs);
      answer = true;
      await page.click('#toolSaveBtn');
      await page.waitForFunction(() => !document.getElementById('toolDlg').open);
      const sv = posts.find(p => p.action === 'saveTool');
      check('変更の窓：確かめると、出すパネル0個で送る', sv && sv.tool.id === 't06' && sv.tool.businessIds.length === 0 && sv.tool.businessId === '', sv && sv.tool);
      await page.waitForFunction(() => !document.querySelector('#detail [data-tool="t06"]'));
      check('保存すると、そのツールはパネルから消える（今のパネルはそのまま）', await page.$eval('article.card.sel', e => e.dataset.biz) === 'b2');
      // パネルから開いた登録の窓でも、全部外せば確かめる
      await page.click('[data-tool-new]');
      await page.uncheck('#bizPickList input[value="b2"]');
      await page.fill('#toolForm [name=name]', 'メモ用シート');
      const nd = dialogs.length;
      answer = false;
      await page.click('#toolSaveBtn');
      await wait(200);
      check('パネルから開いた登録の窓：全部外して保存すると確かめる', dialogs.length === nd + 1 && posts.filter(p => p.action === 'saveTool').length === 1);
      await page.click('#toolDlg [data-close]');
      await page.close();
    }

    /* ---- 見るだけの人 ---- */
    {
      const st = makeState({ canEdit: false });
      const { page, posts } = await open(browser, { state: st });
      await openList(page);
      const v = await page.evaluate(() => ({ btn: document.querySelectorAll('#listScroll [data-ck]').length, span: document.querySelectorAll('#listScroll td.ck span').length, name: document.querySelectorAll('#listScroll [data-open-tool]').length, reg: document.getElementById('listNew').hidden, note: document.getElementById('listNote').textContent }));
      check('見るだけの人：✓ のマスは押せない（ボタンが無い）・名前も押せない・「＋ ツール登録」が無い', v.btn === 0 && v.span === 56 * 9 && v.name === 0 && v.reg && v.note === '見るだけです（付け外しは編集できる人だけ）。', v);
      const g = await grid(page);
      check('見るだけの人：✓ は出る（63 マス）', g.on.length === 63, g.on.length);
      const vo = await cellLook(page, '#listScroll td.ck.on span'), vx = await cellLook(page, '#listScroll td.ck:not(.on) span');
      check('見るだけの人：同じ ✔（18px・文字として）で、出ているマスは薄い緑', vo.text === CKS && vo.size === '18px' && vo.emoji === 'text' && vo.bg === 'rgb(240, 253, 244)' && vx.bg === 'rgba(0, 0, 0, 0)', [vo, vx]);
      await page.click('#listScroll td.ck >> nth=0');
      await wait(1300);
      check('見るだけの人：押しても何も送らない', sets(posts).length === 0 && !posts.some(p => p.action === 'saveTool'));
      if (SHOT) await page.screenshot({ path: path.join(SHOT, '5_見るだけの人.png') });
      await page.close();
    }
    {
      // GAS が古いとき（toolList を返さない）：一覧は見られるが、✓ は押せない。窓でレ点を全部外すと保存できない（今までどおり）
      const st = makeState({ canEdit: true, toolList: false });
      const { page } = await open(browser, { state: st });
      await openList(page);
      const v = await page.evaluate(() => ({ btn: document.querySelectorAll('#listScroll [data-ck]').length, note: document.getElementById('listNote').textContent, reg: document.getElementById('listNew').hidden }));
      check('GAS が古いとき：✓ は押せず、再デプロイが必要と出る（登録はできる）', v.btn === 0 && v.note.includes('再デプロイ') && !v.reg, v);
      await page.click('#listNew');
      check('GAS が古いとき：一覧からの登録でも、出すパネルを1つは選ぶ', await page.$eval('#toolSaveBtn', b => b.disabled) && (await page.textContent('#bizPickHelp')).startsWith('少なくとも1つ'));
      await page.close();
    }

    {
      // 業務名がもっと長いとき（全角と半角がまじる）：業務の列はその名前に合わせて広がり、全部同じ幅で1行に収まる
      const st = makeState({ canEdit: true });
      st.businesses[7].name = 'DB_共有 Google Drive 管理';
      const { page } = await open(browser, { state: st });
      await openList(page);
      const lk = await look(page);
      check('長い業務名（半角まじり）：業務の列は全部同じ幅で、その名前が1行に収まる', Math.max(...lk.cols) - Math.min(...lk.cols) < 0.5 && lk.cols[0] > 150 && lk.fit && lk.lines.every(n => n === 1) && lk.longest === 'DB_共有 Google Drive 管理', lk);
      await page.close();
    }

    /* ---- 1366 ---- */
    {
      const st = makeState({ canEdit: true });
      const { page } = await open(browser, { state: st, page: { viewport: { width: 1366, height: 768 } } });
      await openList(page);
      const m = await page.evaluate(() => { const s = document.getElementById('listScroll'); return { over: s.scrollWidth > s.clientWidth, w: document.getElementById('listDlg').getBoundingClientRect().width, cols: [...document.querySelectorAll('#listScroll thead th.hd:not(.first)')].map(e => e.getBoundingClientRect().width) }; });
      check('1366：窓は画面の幅に合わせ、9列が横にずらさずに入る（列は 90px 以上）', m.w > 1300 && m.w <= 1366 - 24 && !m.over && m.cols.every(w => w >= 90), m);
      const lk = await look(page);
      check('1366：業務の列は全部同じ幅で、業務名は1行に収まる', Math.max(...lk.cols) - Math.min(...lk.cols) < 0.5 && lk.fit && lk.lines.every(n => n === 1), lk);
      check('1366：名前の列は一番長いツール名に合わせる（320px まで）', lk.nameW <= 320 && lk.nameW < 1366 / 3, lk.nameW);
      const sticky = await page.evaluate(async () => {
        const s = document.getElementById('listScroll'); s.scrollTop = 600; await new Promise(r => requestAnimationFrame(r));
        return Math.round(document.querySelector('#listScroll thead th.first').getBoundingClientRect().top - s.getBoundingClientRect().top);
      });
      check('1366：下にずらしても、見出し（業務の名前）は上に止まる', sticky === 0, sticky);
      await page.$eval('#listScroll', e => { e.scrollTop = 0; });
      if (SHOT) await page.screenshot({ path: path.join(SHOT, '2_一覧_1366.png') });
      await page.close();
    }

    /* ---- スマホ ---- */
    {
      const st = makeState({ canEdit: true });
      const { page, posts } = await open(browser, { state: st, page: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } });
      await openList(page);
      const m = await page.evaluate(() => {
        const s = document.getElementById('listScroll');
        const nm = [...document.querySelectorAll('#listScroll .nmbtn')].find(e => e.textContent === '菌床発注量決定プロセス の入力サンプル');
        const lh = parseFloat(getComputedStyle(nm).lineHeight);
        return { over: s.scrollWidth > s.clientWidth, nameW: document.querySelector('#listScroll td.nmcell').getBoundingClientRect().width, lines: Math.round(nm.getBoundingClientRect().height / lh), clamp: getComputedStyle(nm).webkitLineClamp, cols: [...document.querySelectorAll('#listScroll thead th.hd:not(.first)')].map(e => e.getBoundingClientRect().width), cellH: document.querySelector('#listScroll td.ck button').getBoundingClientRect().height };
      });
      check('スマホ：横にずらして見る（列は 90px 以上）', m.over && m.cols.every(w => w >= 90), m);
      check('スマホ：名前の列は 150px、長い名前は2行まで折り返す', m.nameW === 150 && m.lines === 2 && m.clamp === '2', m);
      check('スマホ：マスは指で押しやすい高さ（36px）', m.cellH === 36, m.cellH);
      const lk = await look(page);
      check('スマホ：業務の列も全部同じ幅で、業務名は1行に収まる', Math.max(...lk.cols) - Math.min(...lk.cols) < 0.5 && lk.fit && lk.lines.every(n => n === 1), lk);
      check('スマホ：レ点は同じ ✔（文字として・18px）', (await cellLook(page, '#listScroll td.ck.on button')).text === CKS && (await cellLook(page, '#listScroll td.ck.on button')).size === '18px');
      const st2 = await page.evaluate(async () => {
        const s = document.getElementById('listScroll'); s.scrollLeft = 400; await new Promise(r => requestAnimationFrame(r));
        const sl = s.getBoundingClientRect().left;
        return { left: s.scrollLeft, name: Math.round(document.querySelector('#listScroll td.nmcell').getBoundingClientRect().left - sl), grp: Math.round(document.querySelector('#listScroll tr.grp th > div').getBoundingClientRect().left - sl) };
      });
      check('スマホ：横にずらしても、名前の列とまとまりの名前は左に止まる', st2.left > 0 && st2.name === 0 && st2.grp >= 0 && st2.grp < 30, st2);
      // 押せる（タップ）
      await page.$eval('#listScroll', e => { e.scrollLeft = 0; });
      await cell(page, 'b4', 't05').tap();
      await page.waitForFunction(() => document.getElementById('listSaving').textContent === '保存しました');
      check('スマホ：マスをタップして付け外しできる', sets(posts).length === 1);
      if (SHOT) { await page.$eval('#listScroll', e => { e.scrollLeft = 0; }); await page.screenshot({ path: path.join(SHOT, '6_スマホ.png') }); }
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
