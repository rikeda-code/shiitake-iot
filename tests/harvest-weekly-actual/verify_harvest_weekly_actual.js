// gas/harvest-weekly-actual.gs（メニュー「🔴収穫予実」＞「取込」）の検証。
// 実行：node tests/harvest-weekly-actual/verify_harvest_weekly_actual.js
const { makeEnv, jst, DAILY, IDS, SITES, ACTUALS, TZ_OFFSET_H, UNIT_IDS } = require('./mock');

let ok = 0; let ng = 0;
function check(name, cond, detail) {
  if (cond) { ok++; console.log('OK  ' + name); } else { ng++; console.log('NG  ' + name + (detail !== undefined ? '\n    ' + JSON.stringify(detail) : '')); }
}
const at = (y, m, d, hh = 10) => new Date(Date.UTC(y, m - 1, d, hh - TZ_OFFSET_H));
const TOP = { 'いなべ': 2, '群馬': 12, '南丹': 22 }; // 2026-12-07 に「実績（15日まで）」の行を足した形
const ACT = (site) => TOP[site] + 4; // 実績の行
const EARLY = (site) => TOP[site] + 5; // 実績（15日まで）の行
const r2 = (x) => Math.round(x * 100) / 100;
// 読む元の今（2026-12-02）の値から出る週の合計（B=11/9週、C=11/16週、D=11/23週）。
// いなべ・群馬の3週と南丹の 11/9週は、今の実績と同じ。
// 南丹の 11/16週・11/23週だけは、12/1 に実績を入れたあとで読む元（総計）が直されていて、今の実績より多い
// （5,182.49 → 5,192.49、4,958.25 → 4,969.00。総計の 11/16〜11/22、11/23〜11/29 の日別総収量をそのまま足した値）
const FROM_SOURCE = {
  'いなべ': ACTUALS['いなべ'],
  '群馬': ACTUALS['群馬'],
  '南丹': [4543.98, 5192.49, 4969.00],
};

// ── 1. メニュー ─────────────────────────────────────
{
  const env = makeEnv();
  env.context.onOpen();
  // 2026-12-24：「最盛期の更新」（gas/harvest-rampup.gs の hwrUpdate）を2つ目に足した
  check('1-1 メニュー「🔴収穫予実」に「取込」（hwaImport）と「最盛期の更新」（hwrUpdate）がこの順にある',
    env.menus.length === 1 && env.menus[0].name === '🔴収穫予実' && JSON.stringify(env.menus[0].items) === JSON.stringify([['取込', 'hwaImport'], ['最盛期の更新', 'hwrUpdate']]), env.menus);
}

// ── 2. 11/9・11/16・11/23 週が今の値と同じになる（11/29 日曜に押した場合）──
{
  const env = makeEnv({ now: at(2026, 11, 29, 20) });
  env.context.hwaImport();
  SITES.forEach((site) => {
    ['B', 'C', 'D'].forEach((L, i) => {
      const v = env.sheet.getRange(ACT(site), i + 2).getValue();
      const same = FROM_SOURCE[site][i] === ACTUALS[site][i];
      check(`2-1 ${site} ${['11/9', '11/16', '11/23'][i]}週 = ${FROM_SOURCE[site][i]}` +
        (same ? '（今の実績と同じ）' : `（今の実績は ${ACTUALS[site][i]}。読む元が後から直された）`), v === FROM_SOURCE[site][i], v);
    });
    check(`2-2 ${site} 11/9週・11/16週のメモ「確定（11/29 取込）」`,
      env.sheet.getRange(ACT(site), 2).getNote() === '確定（11/29 取込）' && env.sheet.getRange(ACT(site), 3).getNote() === '確定（11/29 取込）',
      [env.sheet.getRange(ACT(site), 2).getNote(), env.sheet.getRange(ACT(site), 3).getNote()]);
    check(`2-3 ${site} 11/23週（今週・日曜）のメモ「〜11/29 までの合計（途中）」`, env.sheet.getRange(ACT(site), 4).getNote() === '〜11/29 までの合計（途中）');
  });
  const conf = env.alerts.find((a) => a.title === '取込の確認');
  check('2-4 確認画面に「5,097.47 → 5,097.47（変わらず）」', conf && conf.msg.includes('11/9週：5,097.47 → 5,097.47（変わらず）'), conf && conf.msg);
  check('2-6 確認画面に南丹の直された値「5,182.49 → 5,192.49」（変わらず と出さない）',
    conf && conf.msg.includes('11/16週：5,182.49 → 5,192.49') && !conf.msg.includes('5,192.49（変わらず）'), conf && conf.msg);
  check('2-5 11月だけ読む（12月のファイルは開かない）', !SITES.some((s) => env.opened.includes(IDS[s]['2026-12'])), env.opened);
}

// ── 3. 今日（12/2）に押す：11/30週に 11/30〜12/2 の合計。月をまたぐので 11月・12月を足す ──
{
  const env = makeEnv(); // 2026-12-02 10:30
  const before = {};
  SITES.forEach((s) => { before[s] = env.sheet.getRange(ACT(s), 2).getNote(); });
  env.context.hwaImport();
  const expect = { 'いなべ': 1824.79, '群馬': 1736.20, '南丹': 1740.20 };
  SITES.forEach((site) => {
    const v = env.sheet.getRange(ACT(site), 5).getValue();
    const calc = r2(DAILY[site]['2026-11'][29] + DAILY[site]['2026-12'][0] + DAILY[site]['2026-12'][1]);
    check(`3-1 ${site} 11/30週（E列）= ${expect[site]}（11/30＋12/1＋12/2）`, v === expect[site] && v === calc, [v, calc]);
    check(`3-2 ${site} 11/30週のメモ「〜12/2 までの合計（途中）」`, env.sheet.getRange(ACT(site), 5).getNote() === '〜12/2 までの合計（途中）');
    check(`3-3 ${site} 11/16週・11/23週は入れ直し、メモ「確定（12/2 取込）」`,
      env.sheet.getRange(ACT(site), 3).getValue() === FROM_SOURCE[site][1] && env.sheet.getRange(ACT(site), 4).getValue() === FROM_SOURCE[site][2] &&
      env.sheet.getRange(ACT(site), 3).getNote() === '確定（12/2 取込）' && env.sheet.getRange(ACT(site), 4).getNote() === '確定（12/2 取込）');
    check(`3-4 ${site} 11/9週（3週前）は触らない`, env.sheet.getRange(ACT(site), 2).getValue() === ACTUALS[site][0] && env.sheet.getRange(ACT(site), 2).getNote() === before[site]);
    check(`3-5 ${site} 11月と12月の2つのファイルを開いた`, env.opened.includes(IDS[site]['2026-11']) && env.opened.includes(IDS[site]['2026-12']));
  });
  // 12月のファイルの値を変えると 11/30週も変わる（12月を本当に足している）
  const daily2 = JSON.parse(JSON.stringify(DAILY));
  daily2['いなべ']['2026-12'][0] = 1000; // 12/1
  daily2['いなべ']['2026-12'][2] = 5000; // 12/3（まだ来ていない日：足さない）
  const env2 = makeEnv({ daily: daily2 });
  env2.context.hwaImport();
  check('3-7 12月のファイルの 12/1 を変えると 11/30週も変わる／12/3 は足さない', env2.sheet.getRange(ACT('いなべ'), 5).getValue() === r2(976.89 + 1000), env2.sheet.getRange(ACT('いなべ'), 5).getValue());
  // 11月の「31日」の行（11月には無い日）は読まない
  const daily3 = JSON.parse(JSON.stringify(DAILY));
  daily3['いなべ']['2026-11'][30] = 999;
  const env3 = makeEnv({ daily: daily3 });
  env3.context.hwaImport();
  check('3-8 11月の「31日」の行に値があっても足さない', env3.sheet.getRange(ACT('いなべ'), 5).getValue() === 1824.79, env3.sheet.getRange(ACT('いなべ'), 5).getValue());
  // 式の行・補助の表は変わらない
  const fresh = makeEnv();
  const keep = (e) => {
    const out = [];
    for (const [k, o] of e.sheet.cells) { const [r] = k.split(',').map(Number); if (!SITES.some((s) => ACT(s) === r || EARLY(s) === r)) out.push([k, o.f, o.v instanceof Date ? o.v.getTime() : o.v]); }
    return JSON.stringify(out.sort());
  };
  check('3-9 実績・実績（15日まで）の行以外（拠点・対象週・1回目・2回目・差・補助の表）は変わらない', keep(env) === keep(fresh));
  const conf = env.alerts.find((a) => a.title === '取込の確認');
  check('3-10 確認画面：拠点ごとに「週：今までの値 → 新しい値」', conf && conf.buttons === 'BS_OK_CANCEL' &&
    conf.msg.includes('【いなべ】') && conf.msg.includes('【群馬】') && conf.msg.includes('【南丹】') &&
    conf.msg.includes('11/30週：（空） → 1,824.79　※途中') && conf.msg.includes('11/16週：5,225.20 → 5,225.20（変わらず）'), conf && conf.msg);
  const last = env.alerts[env.alerts.length - 1];
  check('3-11 終わったら「取り込みました」', last.msg.startsWith('取り込みました（9件）'), last.msg);
  // ログ
  const log = env.target.getSheetByName('実績取込ログ');
  const rows = log ? log.getDataRange().getValues() : [];
  check('3-12 「実績取込ログ」シートを作り、見出し＋9件', rows.length === 10 && JSON.stringify(rows[0].slice(0, 5)) === JSON.stringify(['日時', '押した人', '拠点', '週', '値']), rows.length);
  check('3-13 ログの中身（押した人・拠点・週・値）', rows.some((r) => r[1] === 'tester@example.com' && r[2] === '南丹' && r[3] === '2026/11/30' && r[4] === 1740.2), rows.slice(1));
  check('3-14 ロックを取って、最後に外した', env.lock().lockReleased === 1 && !env.lock().lockHeld);
  // 2回目に押す：ログは足されていく、値は同じ
  env.context.hwaImport();
  const rows2 = log.getDataRange().getValues();
  check('3-15 2回押しても値は同じ／ログは足される', rows2.length === 19 && env.sheet.getRange(ACT('群馬'), 5).getValue() === 1736.2, rows2.length);
}

// ── 4. キャンセル：何も変えない ──────────────────────
{
  const env = makeEnv({ answers: ['CANCEL'] });
  const snap = env.target.sheets.map((s) => s.name + s.snapshot()).join('\n');
  env.context.hwaImport();
  const after = env.target.sheets.map((s) => s.name + s.snapshot()).join('\n');
  check('4-1 キャンセル：シートは何も変わらない（ログのシートも作らない）', snap === after && !env.target.getSheetByName('実績取込ログ'));
  check('4-2 キャンセル：書き込みの操作をしていない', !env.log.some((l) => ['setValue', 'setFormula', 'copyTo', 'insertSheet', 'insertColumnsAfter'].includes(l[0])), env.log);
  check('4-3 キャンセル：「取り込みました」を出さない', !env.alerts.some((a) => String(a.msg).startsWith('取り込みました')));
  check('4-4 キャンセル：ロックは外した', env.lock().lockReleased === 1);
  // 読む元は読むだけ
  const srcSnap = Object.values(env.files).map((f) => f.sheets.map((s) => s.snapshot()).join()).join();
  const env2 = makeEnv();
  env2.context.hwaImport();
  check('4-5 読む元（DB共有・収穫管理表）には書き込まない', Object.values(env2.files).map((f) => f.sheets.map((s) => s.snapshot()).join()).join() === srcSnap);
}

// ── 5. 同時に2回動かない ──────────────────────────────
{
  const env = makeEnv({ lockBusy: true });
  const snap = env.sheet.snapshot();
  env.context.hwaImport();
  check('5-1 ほかの人が取込中なら止める', env.alerts.length === 1 && env.alerts[0].msg.includes('ほかの人が取込中') && env.sheet.snapshot() === snap, env.alerts);
}

// ── 6. 今週の列が無い：右に1列足して、左の列をコピーしてから入れる ──
{
  // 12月を毎日 500kg にした形（12/21週は表に無い：表は 12/14週の G列まで）
  const daily = JSON.parse(JSON.stringify(DAILY));
  SITES.forEach((s) => { daily[s]['2026-12'] = Array(31).fill(500); });
  const env = makeEnv({ now: at(2026, 12, 23), daily });
  env.context.hwaImport();
  const conf = env.alerts.find((a) => a.title === '取込の確認');
  check('6-1 確認画面に「（列を足します）」', conf && conf.msg.includes('12/21週：（列を足します） → 1,500.00'), conf && conf.msg);
  SITES.forEach((site) => {
    const top = TOP[site];
    const d = env.sheet.getRange(top + 1, 8).getValue();
    check(`6-2 ${site} H列の対象週 = 12/21（左の列の式 =G+7 をコピー）`, d instanceof Date && d.getTime() === jst(2026, 12, 21).getTime() && env.sheet.getRange(top + 1, 8).getFormula() === `=G${top + 1}+7`, env.sheet.getRange(top + 1, 8).getFormula());
    check(`6-3 ${site} H列の1回目・2回目・差の式は G列の式をずらしたもの`,
      env.sheet.getRange(top + 2, 8).getFormula() === env.sheet.getRange(top + 2, 7).getFormula().replace(/G\$/g, 'H$') &&
      env.sheet.getRange(top + 6, 8).getFormula() === `=IF(OR(H${top + 4}="",H${top + 2}=""),"",H${top + 4}-H${top + 2})` &&
      env.sheet.getRange(top, 8).getFormula().includes(`H${top + 1}-11`), [env.sheet.getRange(top + 2, 8).getFormula(), env.sheet.getRange(top, 8).getFormula()]);
    check(`6-4 ${site} H列の実績 = 12/21〜12/23 の合計 1500、メモ「〜12/23 までの合計（途中）」`,
      env.sheet.getRange(top + 4, 8).getValue() === 1500 && env.sheet.getRange(top + 4, 8).getNote() === '〜12/23 までの合計（途中）');
    check(`6-5 ${site} 12/7週・12/14週は確定（3500）`, env.sheet.getRange(top + 4, 6).getValue() === 3500 && env.sheet.getRange(top + 4, 7).getValue() === 3500 &&
      env.sheet.getRange(top + 4, 7).getNote() === '確定（12/23 取込）');
    check(`6-6 ${site} I列には何も足さない`, !env.sheet.getRange(top + 1, 9).getFormula() && env.sheet.getRange(top + 1, 9).getValue() === '');
  });
  check('6-7 補助の表（100行目から下）は触らない', env.sheet.getRange(100, 8).getFormula() === '=IF(H3="","",H3)' && env.sheet.getRange(101, 8).getFormula() === '=H6');
  check('6-8 コピーはかたまりの行だけ（2〜10、12〜20、22〜30行）',
    env.log.filter((l) => l[0] === 'copyTo').map((l) => [l[2], l[4], l[7]].join('/')).join(',') === '2/9/8,12/9/8,22/9/8', env.log.filter((l) => l[0] === 'copyTo'));
  // もう一度押すと、足した列を使う（さらに足さない）
  env.context.hwaImport();
  check('6-9 2回目は列を足さない', env.log.filter((l) => l[0] === 'copyTo').length === 3);

  // 左の列の日付が式でなく値のとき：左＋7 の式にする
  const env2 = makeEnv({ now: at(2026, 12, 23), daily });
  [3, 13, 23].forEach((r) => env2.sheet.put(r, 7, { v: jst(2026, 12, 14) }));
  env2.context.hwaImport();
  check('6-10 左の列の日付が値でも、足した列は 12/21 になる', env2.sheet.getRange(3, 8).getFormula() === '=G3+7' && env2.sheet.getRange(6, 8).getValue() === 1500);

  // シートの右端まで列があるとき：列を足す
  const env3 = makeEnv({ now: at(2026, 12, 23), daily });
  env3.sheet.maxCols = 7;
  env3.context.hwaImport();
  check('6-11 シートの右端なら列を足してから写す', env3.log.some((l) => l[0] === 'insertColumnsAfter') && env3.sheet.getRange(ACT('南丹'), 8).getValue() === 1500);
}

// ── 7. 「総計」の列は見出しで探す ─────────────────────
{
  const env = makeEnv({ extraCol: true });
  env.context.hwaImport();
  check('7-1 「総計」に列が1つ増えても同じ値（見出し「日別総収量」で探す）', SITES.every((s) => env.sheet.getRange(ACT(s), 5).getValue() === { 'いなべ': 1824.79, '群馬': 1736.2, '南丹': 1740.2 }[s]));
  const env2 = makeEnv({ urlSheetName: 'URL_収穫管理表' });
  env2.context.hwaImport();
  check('7-2 DB共有のシート名が「URL_収穫管理表」でも読める', env2.sheet.getRange(ACT('南丹'), 5).getValue() === 1740.2);
}

// ── 8. 読めない月があるとき：その週は入れず、理由を出す ──────
{
  const env = makeEnv({ dropUrl: { site: '群馬', month: '2026-12' } });
  env.context.hwaImport();
  const conf = env.alerts.find((a) => a.title === '取込の確認');
  check('8-1 群馬の12月の URL が無い：11/30週は入れず理由を出す', conf.msg.includes('11/30週：入れません（DB共有に 2026/12 の URL がありません）') && env.sheet.getRange(ACT('群馬'), 5).getValue() === '', conf.msg);
  check('8-2 ほかの拠点・ほかの週は入れる', env.sheet.getRange(ACT('いなべ'), 5).getValue() === 1824.79 && env.sheet.getRange(ACT('群馬'), 4).getNote() === '確定（12/2 取込）');
}

// ── 9. 書き込み先の形が違うときは止める ──────────────────
{
  const env = makeEnv();
  env.sheet.put(ACT('群馬'), 1, { v: '実績値' }); // 群馬の「実績」の見出しが無い
  const snap = env.sheet.snapshot();
  env.context.hwaImport();
  check('9-1 見出し「実績」が見つからない拠点があれば、何も書かずに止める', env.alerts.length === 1 && env.alerts[0].msg.includes('群馬の「実績」の行が見つかりません') && env.sheet.snapshot() === snap, env.alerts);
}

// ── 10. 週の決め方 ──────────────────────────────────
{
  const env = makeEnv();
  const w = (s) => JSON.parse(JSON.stringify(env.context.hwaTargetWeeks_(s)));
  check('10-1 12/2（水）：11/16・11/23（確定）、11/30（12/2 まで）', JSON.stringify(w('2026-12-02')) === JSON.stringify([
    { start: '2026-11-16', end: '2026-11-22', last: '2026-11-22', done: true },
    { start: '2026-11-23', end: '2026-11-29', last: '2026-11-29', done: true },
    { start: '2026-11-30', end: '2026-12-06', last: '2026-12-02', done: false }]), w('2026-12-02'));
  check('10-2 11/30（月）：今週は 11/30 だけ', w('2026-11-30')[2].start === '2026-11-30' && w('2026-11-30')[2].last === '2026-11-30');
  check('10-3 12/6（日）：今週は 11/30〜12/6', w('2026-12-06')[2].start === '2026-11-30' && w('2026-12-06')[2].last === '2026-12-06');
  check('10-4 年またぎ 2027/1/1（金）：今週は 12/28〜', w('2027-01-01')[2].start === '2026-12-28');
}

// ── 11. 実績（15日まで）：担当号機収穫管理の明細・台帳から出す ─────────
// 明細（モックの DETAIL）を、菌床投入日を1日目として15日目までだけ足した値。群馬は2倍、南丹は3倍
//   11/16週：35号機 11/16（9日目）100 ＋ 11/22（15日目）50 ＝ 150（11/23 の16日目 40、7号機の29日目 20 は入れない）
//   11/23週：0（35号機 16日目・7号機 40日目・台帳に無い 99号機は入れない）
//   11/30週（〜12/2）：32号機 7〜9日目 120.5＋300.25＋150 ＋ 12号機 6日目 4.7 ＝ 575.45
//     （35号機 23日目 30、7号機は 12/3 投入より前なので 10/20 投入の44日目 8、まだ来ていない 12/3 の 999 は入れない）
const EARLY_EXPECT = {
  'いなべ': [150, 0, 575.45],
  '群馬': [300, 0, 1150.9],
  '南丹': [450, 0, 1726.35],
};
{
  const env = makeEnv(); // 2026-12-02 10:30
  env.context.hwaImport();
  SITES.forEach((site) => {
    ['11/16', '11/23', '11/30'].forEach((wk, i) => {
      const v = env.sheet.getRange(EARLY(site), 3 + i).getValue();
      check(`11-1 ${site} ${wk}週の実績（15日まで）= ${EARLY_EXPECT[site][i]}`, v === EARLY_EXPECT[site][i], v);
    });
    check(`11-2 ${site} 実績（15日まで）のメモは実績と同じ（確定／途中）`,
      env.sheet.getRange(EARLY(site), 3).getNote() === '確定（12/2 取込）' && env.sheet.getRange(EARLY(site), 5).getNote() === '〜12/2 までの合計（途中）');
    check(`11-3 ${site} 11/9週（3週前）の実績（15日まで）は触らない`, env.sheet.getRange(EARLY(site), 2).getValue() === '' && env.sheet.getRange(EARLY(site), 2).getNote() === '');
  });
  const conf = env.alerts.find((a) => a.title === '取込の確認');
  check('11-4 確認画面に「［15日まで （空） → 300.00］」と 15日までの説明', conf &&
    conf.msg.includes('11/16週：5,225.20 → 5,225.20（変わらず）　［15日まで （空） → 300.00］') &&
    conf.msg.includes('11/30週：（空） → 1,740.20　※途中　［15日まで （空） → 1,726.35］') &&
    conf.msg.includes('菌床投入日を1日目として 15 日目まで'), conf && conf.msg);
  const log = env.target.getSheetByName('実績取込ログ').getDataRange().getValues();
  check('11-5 ログの8列目に「実績（15日まで）」と値', log[0][7] === '実績（15日まで）' &&
    log.some((r) => r[2] === 'いなべ' && r[3] === '2026/11/30' && r[7] === 575.45), log.slice(0, 3));
  check('11-6 担当号機収穫管理（3拠点）を開いた', SITES.every((x) => env.opened.includes(UNIT_IDS[x])), env.opened);
  // 2回目：今の値が確認画面に出る
  env.context.hwaImport();
  const conf2 = env.alerts.filter((a) => a.title === '取込の確認')[1];
  check('11-7 2回目の確認画面は「［15日まで 300.00 → 300.00］」', conf2 && conf2.msg.includes('［15日まで 300.00 → 300.00］'), conf2 && conf2.msg);
}
// さかい目・同じ号機の使い回し・台帳に無い号機
{
  const one = (detail, now) => { const e = makeEnv({ detail, now }); e.context.hwaImport(); return e; };
  let e = one([['2026-11-22', '35', 50]]);
  check('11-8 投入日を1日目として15日目（11/8 投入 → 11/22）は 15日まで', e.sheet.getRange(EARLY('いなべ'), 3).getValue() === 50);
  e = one([['2026-11-23', '35', 40]]);
  check('11-9 16日目（11/23）は 15日までに入れない', e.sheet.getRange(EARLY('いなべ'), 4).getValue() === 0);
  e = one([['2026-12-04', '7', 10], ['2026-12-02', '7', 8]], at(2026, 12, 5));
  check('11-10 同じ号機を使い回したとき：その日以前のいちばん新しい投入日で数える（12/4 は 12/3 投入の2日目 → 入れる、12/2 は 10/20 投入の44日目 → 入れない）',
    e.sheet.getRange(EARLY('いなべ'), 5).getValue() === 10, e.sheet.getRange(EARLY('いなべ'), 5).getValue());
  e = one([['2026-11-30', '99', 5]]);
  check('11-11 台帳に無い号機は 15日までに入れない', e.sheet.getRange(EARLY('いなべ'), 5).getValue() === 0);
}
// 日付・号機の書き方が違っても読む
{
  const env = makeEnv();
  const d = env.files[UNIT_IDS['いなべ']].getSheetByName('_取込_明細');
  d.put(9, 1, { v: '2026-11-30' });        // 32号機 11/30 を「-」の文字で（ふだんは日付の値）
  d.put(10, 1, { v: '2026/12/01' });       // 32号機 12/1 を「/」で
  d.put(11, 3, { v: 32 });                 // 号機を数字で
  d.put(11, 14, { v: '150' });             // 合計を文字で
  env.context.hwaImport();
  check('11-12 明細の日付が「2026-11-30」「2026/12/01」の文字、号機が数字、合計が文字でも同じ値', env.sheet.getRange(EARLY('いなべ'), 5).getValue() === 575.45,
    env.sheet.getRange(EARLY('いなべ'), 5).getValue());
}
// 見出しで列を探す
{
  const env = makeEnv();
  const l = env.files[UNIT_IDS['群馬']].getSheetByName('_取込_台帳');
  // 台帳の列の並びを変える（号機と菌床投入日を入れ替える）
  for (let r = 1; r <= 6; r++) { const a = l.cell(r, 2).v; const b = l.cell(r, 5).v; l.put(r, 2, { v: b }); l.put(r, 5, { v: a }); }
  env.context.hwaImport();
  check('11-13 台帳の列の並びが変わっても見出しで探して同じ値', env.sheet.getRange(EARLY('群馬'), 5).getValue() === 1150.9, env.sheet.getRange(EARLY('群馬'), 5).getValue());
}
// 実績を入れない週は、15日までも入れない
{
  const env = makeEnv({ dropUrl: { site: '群馬', month: '2026-12' } });
  env.context.hwaImport();
  check('11-14 実績を入れない週（群馬 11/30週）は 15日までも入れない', env.sheet.getRange(EARLY('群馬'), 5).getValue() === '' && env.sheet.getRange(EARLY('いなべ'), 5).getValue() === 575.45);
}
// 列を足したとき：左の列の 15日までは写さない
{
  const daily = JSON.parse(JSON.stringify(DAILY));
  SITES.forEach((x) => { daily[x]['2026-12'] = Array(31).fill(500); });
  const env = makeEnv({ now: at(2026, 12, 23), daily });
  SITES.forEach((x) => env.sheet.put(EARLY(x), 7, { v: 777, note: '前のメモ' }));
  env.context.hwaImport();
  check('11-15 足した列（12/21週）の 15日までは 0（左の列の 777 を写さない）、メモは途中',
    SITES.every((x) => env.sheet.getRange(EARLY(x), 8).getValue() === 0 && env.sheet.getRange(EARLY(x), 8).getNote() === '〜12/23 までの合計（途中）'));
}
// 年またぎ：その年の URL が空なら前の年のファイル
{
  const env = makeEnv({ detail: [['2026-12-29', '7', 10], ['2027-01-02', '7', 20]] });
  const got = JSON.parse(JSON.stringify(env.context.hwaReadEarly_([{ start: '2026-12-28', end: '2027-01-03', last: '2027-01-03', done: true }], '2027-01-03')));
  check('11-16 2027 年の URL が空なら 2026 年のファイルを読む（止めない）', !got.error && got.early['いなべ']['2026-12-28'] === 0 && env.opened.includes(UNIT_IDS['いなべ']), got);
}
// 読む元が見つからないときは、何も書かずに止める
{
  const stops = [
    ['11-17 DB共有に「号機別_収穫実績集計」が無い', { unitUrlSheetName: null }, 'DB共有に「号機別_収穫実績集計」シートが見つかりません'],
    ['11-18 群馬の「_取込_明細」が無い', { detailName: { '群馬': '_取込_明細(旧)' } }, '群馬の担当号機収穫管理に「_取込_明細」シートが見つかりません'],
    ['11-19 南丹の「_取込_台帳」が無い', { ledgerName: { '南丹': '台帳' } }, '南丹の担当号機収穫管理に「_取込_台帳」シートが見つかりません'],
    ['11-20 南丹の URL が無い', { dropUnitUrl: '南丹' }, '南丹の 2026 年（または前の年）の URL がありません'],
  ];
  stops.forEach(([name, opts, msg]) => {
    const env = makeEnv(opts);
    const snap = env.target.sheets.map((x) => x.name + x.snapshot()).join('\n');
    env.context.hwaImport();
    check(name + '：何も書かずに止めて案内を出す', env.alerts.length === 1 && env.alerts[0].msg.includes(msg) && env.alerts[0].msg.includes('何も書き込んでいません') &&
      env.target.sheets.map((x) => x.name + x.snapshot()).join('\n') === snap, env.alerts);
  });
  const env = makeEnv({ unitUrlSheetName: 'URL_号機別_収穫実績集計' });
  env.context.hwaImport();
  check('11-21 DB共有のシートが古い名前「URL_号機別_収穫実績集計」でも読める', env.sheet.getRange(EARLY('南丹'), 5).getValue() === 1726.35);
  const env2 = makeEnv();
  env2.sheet.put(EARLY('南丹'), 1, { v: '実績(15日)' });
  const snap2 = env2.sheet.snapshot();
  env2.context.hwaImport();
  check('11-22 書き込み先に「実績（15日まで）」の行が無い拠点があれば、何も書かずに止める',
    env2.alerts.length === 1 && env2.alerts[0].msg.includes('南丹の「実績（15日まで）」の行が見つかりません') && env2.sheet.snapshot() === snap2, env2.alerts);
}

console.log(`\n${ok} OK / ${ng} NG`);
process.exit(ng ? 1 : 0);
