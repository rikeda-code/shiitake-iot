// gas/harvest-weekly-actual.gs（メニュー「🔴収穫予実」＞「取込」）の検証。
// 実行：node tests/harvest-weekly-actual/verify_harvest_weekly_actual.js
const { makeEnv, jst, DAILY, IDS, SITES, ACTUALS, TZ_OFFSET_H } = require('./mock');

let ok = 0; let ng = 0;
function check(name, cond, detail) {
  if (cond) { ok++; console.log('OK  ' + name); } else { ng++; console.log('NG  ' + name + (detail !== undefined ? '\n    ' + JSON.stringify(detail) : '')); }
}
const at = (y, m, d, hh = 10) => new Date(Date.UTC(y, m - 1, d, hh - TZ_OFFSET_H));
const TOP = { 'いなべ': 2, '群馬': 11, '南丹': 20 };
const ACT = (site) => TOP[site] + 4; // 実績の行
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
  check('1-1 メニュー「🔴収穫予実」に「取込」（hwaImport）がある',
    env.menus.length === 1 && env.menus[0].name === '🔴収穫予実' && JSON.stringify(env.menus[0].items) === JSON.stringify([['取込', 'hwaImport']]), env.menus);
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
    for (const [k, o] of e.sheet.cells) { const [r] = k.split(',').map(Number); if (!SITES.some((s) => ACT(s) === r)) out.push([k, o.f, o.v instanceof Date ? o.v.getTime() : o.v]); }
    return JSON.stringify(out.sort());
  };
  check('3-9 実績の行以外（拠点・対象週・1回目・2回目・差・補助の表）は変わらない', keep(env) === keep(fresh));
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
      env.sheet.getRange(top + 5, 8).getFormula() === `=IF(OR(H${top + 4}="",H${top + 2}=""),"",H${top + 4}-H${top + 2})` &&
      env.sheet.getRange(top, 8).getFormula().includes(`H${top + 1}-11`), [env.sheet.getRange(top + 2, 8).getFormula(), env.sheet.getRange(top, 8).getFormula()]);
    check(`6-4 ${site} H列の実績 = 12/21〜12/23 の合計 1500、メモ「〜12/23 までの合計（途中）」`,
      env.sheet.getRange(top + 4, 8).getValue() === 1500 && env.sheet.getRange(top + 4, 8).getNote() === '〜12/23 までの合計（途中）');
    check(`6-5 ${site} 12/7週・12/14週は確定（3500）`, env.sheet.getRange(top + 4, 6).getValue() === 3500 && env.sheet.getRange(top + 4, 7).getValue() === 3500 &&
      env.sheet.getRange(top + 4, 7).getNote() === '確定（12/23 取込）');
    check(`6-6 ${site} I列には何も足さない`, !env.sheet.getRange(top + 1, 9).getFormula() && env.sheet.getRange(top + 1, 9).getValue() === '');
  });
  check('6-7 補助の表（100行目から下）は触らない', env.sheet.getRange(100, 8).getFormula() === '=IF(H3="","",H3)' && env.sheet.getRange(101, 8).getFormula() === '=H6');
  check('6-8 コピーはかたまりの行だけ（2〜9、11〜18、20〜27行）',
    env.log.filter((l) => l[0] === 'copyTo').map((l) => [l[2], l[4], l[7]].join('/')).join(',') === '2/8/8,11/8/8,20/8/8', env.log.filter((l) => l[0] === 'copyTo'));
  // もう一度押すと、足した列を使う（さらに足さない）
  env.context.hwaImport();
  check('6-9 2回目は列を足さない', env.log.filter((l) => l[0] === 'copyTo').length === 3);

  // 左の列の日付が式でなく値のとき：左＋7 の式にする
  const env2 = makeEnv({ now: at(2026, 12, 23), daily });
  [3, 12, 21].forEach((r) => env2.sheet.put(r, 7, { v: jst(2026, 12, 14) }));
  env2.context.hwaImport();
  check('6-10 左の列の日付が値でも、足した列は 12/21 になる', env2.sheet.getRange(3, 8).getFormula() === '=G3+7' && env2.sheet.getRange(6, 8).getValue() === 1500);

  // シートの右端まで列があるとき：列を足す
  const env3 = makeEnv({ now: at(2026, 12, 23), daily });
  env3.sheet.maxCols = 7;
  env3.context.hwaImport();
  check('6-11 シートの右端なら列を足してから写す', env3.log.some((l) => l[0] === 'insertColumnsAfter') && env3.sheet.getRange(24, 8).getValue() === 1500);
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
  env.sheet.put(15, 1, { v: '実績値' }); // 群馬の「実績」の見出しが無い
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

console.log(`\n${ok} OK / ${ng} NG`);
process.exit(ng ? 1 : 0);
