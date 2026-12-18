// 拠点シフト表（site-shift.html）の「退職・異動」2段階の画面側の検証。
// Firebase（認証・Firestore）とGASはページ内の偽物（helpers.js）に差し替え、ネットワークには出ない。
// 「今日」はhelpers.jsのopenShiftPageにより2026-10-23に固定される（今の月度=2026-10：10/11〜11/10）。
// F列（1/2/3/8/9）を実際に決めるのはGAS（setRetire_。verify_gas_master_write.js で確かめる）。
// ここでは偽のGASが返す flag（書いた値）を切り替えて、画面の動きを確かめる。
// 確かめること：
//  - F列1・2の人の入力欄：日付の初期値は今までどおり表示中のシフト表の最後の日、区分は退職、注意の文は出ない
//  - F列3の人の入力欄：日付の初期値は今の退職予定日（meta/datesの実際の日付。無ければ月度の最終日＝翌月10日）、
//    区分は今の区分（meta/datesのleaveKind、組織内の変更で分けた行＝orgToは異動、どちらも無ければ退職）
//  - F列3の人で日付が前の月度以前のとき「前の月度の日付なので、確定すると退職（9）／異動（8）になり、一覧から消えます」
//    を出し、日付・区分を変えると出す・消す・文を切り替える
//  - 確定で retire（date・flag＝区分）が送られ、meta/datesに leave と leaveKind（区分）が書かれる
//  - 確定のあとのお知らせを、GASが書いた値（3／9／8）で出し分ける。GASが flag を返さない（古い版）ときは今までの文
// 実行：dashboard をポート8811で配信してから node tests/site-shift/verify_retire_two_step.js
const { chromium } = require('playwright');
const { openShiftPage } = require('./helpers');

const URL = 'http://localhost:8811/site-shift.html';
const SITE = 'いなべ';

// 整理済み_Mのメンバー（画面が受け取る形。leave／joinは整理済み_Mの入退社の列＝月度の1日）
const MEMBERS = [
  { key: 'k1', name: '在籍 一郎', dept: '栽培', empType: '社員', flag: 1, row: 1, join: '', leave: '' },
  { key: 'k2', name: '入社 二郎', dept: '出荷', empType: 'パート', flag: 2, row: 2, join: '2026-10-01', leave: '' },
  // F列3：今の月度（2026-10）の退職予定。meta/datesに実際の日付 2026-11-05（区分の記録なし）
  { key: 'kA', name: '退職 予定子', dept: '栽培', empType: 'パート', flag: 3, row: 3, join: '', leave: '2026-10-01' },
  // F列3：前の月度（2026-09）の異動予定。meta/datesに実際の日付 2026-10-10 と区分 3（異動）
  { key: 'kP', name: '異動 過ぎ子', dept: '出荷', empType: '社員', flag: 3, row: 4, join: '', leave: '2026-09-01' },
  // F列3：前の月度（2026-09）の退職予定。meta/datesが無い → 日付は月度の最終日（2026-10-10）、区分は退職
  { key: 'kQ', name: '退職 過ぎ男', dept: '栽培', empType: '社員', flag: 3, row: 5, join: '', leave: '2026-09-01' },
  // F列3：組織内の変更で分けた元の行（meta/datesにorgTo）→ 区分は異動
  { key: 'kO', name: '組織 変更子', dept: '配送', empType: 'パート', flag: 3, row: 6, join: '', leave: '2026-10-01' },
];
const DATES = {
  'kA|パート|栽培': { leave: '2026-11-05' },
  'kP|社員|出荷': { leave: '2026-10-10', leaveKind: 3 },
  'kO|パート|配送': { leave: '2026-10-20', orgTo: { empType: 'パート', dept: '出荷' } },
};

const results = [];
function check(name, ok, detail) { results.push({ name, ok }); console.log(`${ok ? 'OK  ' : 'NG  '} ${name}${ok ? '' : '  → ' + detail}`); }

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const seed = {
    [`shiftSites/${SITE}/meta/members`]: { list: MEMBERS, updatedAt: 4102444800000 },
    [`shiftSites/${SITE}/months/2026-10`]: { cells: {} },
    [`shiftSites/${SITE}/months/2026-11`]: { cells: {} },
    [`shiftSites/${SITE}/meta/fixed`]: {},
    [`shiftSites/${SITE}/meta/dates`]: DATES,
  };
  const page = await openShiftPage(ctx, { seed, members: MEMBERS });
  page.on('pageerror', e => check('ページでエラーが出ない', false, e.message));
  // retire だけ偽のGASの答えを差し替える（nextFlag＝GASが書いた値。undefined なら flag を返さない古い版）
  let nextFlag;
  const retireCalls = [];
  await page.route(/script\.google\.com/, r => {
    let req = {}; try { req = JSON.parse(r.request().postData() || '{}'); } catch (e) { /* 無視 */ }
    if (r.request().method() !== 'POST' || req.action !== 'retire') return r.fallback();
    retireCalls.push(req);
    const body = { status: 'ok' };
    if (nextFlag !== undefined) body.flag = nextFlag;
    r.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
  });
  await page.goto(URL);
  await page.waitForSelector('#memTable tr[data-key="kA"]');

  const open = async key => { await page.click(`#memTable tr[data-key="${key}"] button[data-act="leave"]`); await page.waitForSelector('#memTable #leaveDate'); };
  const state = () => page.evaluate(() => {
    const note = document.getElementById('leaveNote');
    return { date: document.getElementById('leaveDate').value, kind: document.getElementById('leaveFlag').value,
      note: note ? (note.hidden ? '' : note.textContent.trim()) : null };
  });
  const setDate = async v => { await page.fill('#memTable #leaveDate', v); await page.dispatchEvent('#memTable #leaveDate', 'change'); };
  const confirm = async flag => {
    nextFlag = flag;
    await page.click('#memTable button[data-act="ok"]');
    await page.waitForFunction(() => !document.getElementById('leaveDate'));
    await page.waitForTimeout(200);
    return (await page.textContent('#toast')).trim();
  };
  const dates = () => page.evaluate(site => window.__db[`shiftSites/${site}/meta/dates`], SITE);
  const NOTE9 = '前の月度の日付なので、確定すると退職（9）になり、一覧から消えます';
  const NOTE8 = '前の月度の日付なので、確定すると異動（8）になり、一覧から消えます';

  /* ===================== F列1：今までどおりの初期値、注意は出ない ===================== */
  const lastCol = await page.evaluate(() => allCols[allCols.length - 1].iso);
  await open('k1');
  let s = await state();
  check('F列1：日付の初期値は表示中のシフト表の最後の日（今までどおり）', s.date === lastCol && lastCol === '2026-11-10', JSON.stringify([s, lastCol]));
  check('F列1：区分の初期値は退職', s.kind === '9', JSON.stringify(s));
  check('F列1：注意の欄は無い', s.note === null, JSON.stringify(s));
  await setDate('2026-10-05');
  s = await state();
  check('F列1：前の月度の日付を入れても注意は出ない（1回目は一覧に残るため）', s.note === null, JSON.stringify(s));
  let toastText = await confirm(3);
  const c1 = retireCalls[retireCalls.length - 1];
  check('F列1：retire が date=2026-10-05・flag=9(退職) で送られる', c1 && c1.key === 'k1' && c1.date === '2026-10-05' && c1.flag === 9, JSON.stringify(c1));
  let d = await dates();
  check('F列1：meta/datesに leave=2026-10-05・leaveKind=9 が書かれる', d['k1|社員|栽培']?.leave === '2026-10-05' && d['k1|社員|栽培']?.leaveKind === 9, JSON.stringify(d['k1|社員|栽培']));
  check('F列1→3（前の月度の日付）：お知らせは「退職予定（3）…もう一度…確定すると一覧から消えます」',
    toastText === '在籍 一郎さんを退職予定（3）にしました。もう一度「退職・異動」で確定すると一覧から消えます', toastText);

  /* ===================== F列2・異動・今の月度以降：3のお知らせ（日付つき） ===================== */
  await open('k2');
  s = await state();
  check('F列2：日付の初期値は表示中のシフト表の最後の日・区分は退職・注意の欄は無い', s.date === lastCol && s.kind === '9' && s.note === null, JSON.stringify(s));
  await page.selectOption('#memTable #leaveFlag', '3');
  await setDate('2026-12-20');
  toastText = await confirm(3);
  check('F列2→3（先の月度・異動）：お知らせは「異動予定（3）…（異動日 2026/12/20）。異動日の月度が終わったあと…」',
    toastText === '入社 二郎さんを異動予定（3）にしました（異動日 2026/12/20）。異動日の月度が終わったあと、もう一度「退職・異動」で確定すると一覧から消えます', toastText);
  d = await dates();
  check('F列2：meta/datesに leaveKind=3（異動）が書かれる', d['k2|パート|出荷']?.leaveKind === 3 && d['k2|パート|出荷']?.leave === '2026-12-20', JSON.stringify(d['k2|パート|出荷']));

  /* ===================== F列3・今の月度：今の予定日・区分が入り、注意は出ない。日付・区分で切り替わる ===================== */
  await open('kA');
  s = await state();
  check('F列3（今の月度）：日付の初期値は今の退職予定日（meta/datesの 2026-11-05）', s.date === '2026-11-05', JSON.stringify(s));
  check('F列3（区分の記録なし）：区分の初期値は退職', s.kind === '9', JSON.stringify(s));
  check('F列3（今の月度の日付）：注意は出ない', s.note === '', JSON.stringify(s));
  await setDate('2026-10-10');
  s = await state();
  check('F列3：日付を前の月度（2026-10-10）にすると退職（9）の注意が出る', s.note === NOTE9, JSON.stringify(s));
  await page.selectOption('#memTable #leaveFlag', '3');
  s = await state();
  check('F列3：区分を異動にすると注意が異動（8）に変わる', s.note === NOTE8, JSON.stringify(s));
  await page.selectOption('#memTable #leaveFlag', '9');
  s = await state();
  check('F列3：区分を退職に戻すと注意が退職（9）に戻る', s.note === NOTE9, JSON.stringify(s));
  await setDate('2026-10-11');
  s = await state();
  check('F列3：日付を今の月度の初日（2026-10-11）にすると注意が消える', s.note === '', JSON.stringify(s));
  await page.fill('#memTable #leaveDate', '2026-09-15'); // change を待たず、入力（input）だけでも切り替わる
  s = await state();
  check('F列3：日付を入力しただけ（input）でも注意が出る', s.note === NOTE9, JSON.stringify(s));
  await page.click('#memTable button[data-act="cancel"]');
  check('「やめる」で入力欄が閉じる（何も送られない）', !(await page.$('#memTable #leaveDate')) && !retireCalls.some(c => c.key === 'kA'), JSON.stringify(retireCalls));
  await open('kA');
  s = await state();
  check('開き直すと、日付・区分・注意は今の予定（2026-11-05・退職・注意なし）に戻る', s.date === '2026-11-05' && s.kind === '9' && s.note === '', JSON.stringify(s));
  toastText = await confirm(3);
  check('F列3→3のまま（今の月度）：お知らせは「退職予定（3）…（退職日 2026/11/5）…」',
    toastText === '退職 予定子さんを退職予定（3）にしました（退職日 2026/11/5）。退職日の月度が終わったあと、もう一度「退職・異動」で確定すると一覧から消えます', toastText);

  /* ===================== F列3・前の月度・異動（leaveKind=3）：2回目で8 ===================== */
  await open('kP');
  s = await state();
  check('F列3（leaveKind=3）：日付の初期値は 2026-10-10・区分は異動', s.date === '2026-10-10' && s.kind === '3', JSON.stringify(s));
  check('F列3（前の月度・異動）：開いた時点で異動（8）の注意が出ている', s.note === NOTE8, JSON.stringify(s));
  toastText = await confirm(8);
  const cP = retireCalls[retireCalls.length - 1];
  check('F列3（異動）：retire が date=2026-10-10・flag=3(異動) で送られる', cP && cP.key === 'kP' && cP.date === '2026-10-10' && cP.flag === 3, JSON.stringify(cP));
  check('F列3→8：お知らせは「異動（8）にしました。一覧から消えます…」', toastText === '異動 過ぎ子さんを異動（8）にしました。一覧から消えます（シフトのデータは残ります）', toastText);

  /* ===================== F列3・前の月度・meta/datesなし：月度の最終日・退職、2回目で9 ===================== */
  await open('kQ');
  s = await state();
  check('F列3（meta/datesなし）：日付の初期値は月度の最終日（2026-10-10）・区分は退職', s.date === '2026-10-10' && s.kind === '9', JSON.stringify(s));
  check('F列3（前の月度・退職）：開いた時点で退職（9）の注意が出ている', s.note === NOTE9, JSON.stringify(s));
  toastText = await confirm(9);
  check('F列3→9：お知らせは「退職（9）にしました。一覧から消えます…」', toastText === '退職 過ぎ男さんを退職（9）にしました。一覧から消えます（シフトのデータは残ります）', toastText);

  /* ===================== F列3・組織内の変更で分けた行（orgTo）：区分は異動 ===================== */
  await open('kO');
  s = await state();
  check('F列3（orgToあり）：日付の初期値は 2026-10-20・区分は異動・注意なし', s.date === '2026-10-20' && s.kind === '3' && s.note === '', JSON.stringify(s));
  await page.click('#memTable button[data-act="cancel"]');

  /* ===================== GASが flag を返さない（古い版）：今までの文 ===================== */
  await open('k1');
  toastText = await confirm(undefined);
  check('GASが flag を返さないときは今までのお知らせ', toastText === '在籍 一郎さんの退職日を整理済み_Mに書き込みました', toastText);

  /* ===================== 取消・組織内の変更・入社取消のボタンは今までどおり ===================== */
  const acts = await page.evaluate(() => Object.fromEntries(['k1', 'k2', 'kA'].map(k =>
    [k, Array.from(document.querySelectorAll(`#memTable tr[data-key="${k}"] button`)).map(b => b.dataset.act)])));
  check('ボタンの並びは今までどおり（F列1：組織内の変更・退職異動／F列2：＋入社取消／F列3：取消・退職異動）',
    JSON.stringify(acts) === JSON.stringify({ k1: ['org', 'leave'], k2: ['org', 'cancelJoin', 'leave'], kA: ['undo', 'leave'] }), JSON.stringify(acts));

  await browser.close();
  const ng = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - ng}/${results.length} OK`);
  process.exit(ng ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
