// gas/kintai-actual/live/コード.js の「集計のファイル」（DB共有_勤怠実績_集計「日別集計」）の検証
//   ・純粋な関数 adiSummaryRows_（JD_ の行 → 集計の行）：人数の数え方・小数2けた・並び順・名前が出ないこと
//   ・取込のあとに集計のファイルを書き直す流れ（空の「シート1」を消す・まるごと書き直す・開けないとき）
//   ・メニュー「集計だけ作り直す」（CSV が無くても今の JD_ タブから書き直す）
// 実行：node tests/kintai-actual/verify_kintai_actual_summary.js
const { makeEnv, makeCsv, PEOPLE, STAFF_ROWS } = require('./mock');

let ok = 0;
let ng = 0;
function check(label, cond, detail) {
  if (cond) { ok++; } else { ng++; console.log('NG: ' + label + (detail !== undefined ? '　→ ' + JSON.stringify(detail) : '')); }
}
const HEADS = ['日付', '拠点', '部門', '実働h合計', '人数', '更新日時'];
// 普通の勤務：9:00〜17:30、7.00／7.25／7.50h（日によって変える）
const normal = (p, d) => ({ in: '9:00', out: '17:30', hours: (7 + (+d.slice(8, 10) % 3) * 0.25).toFixed(2) });
function tabRows(sheet) {
  if (!sheet) return [];
  const v = sheet.rows();
  const h = v[0];
  return v.slice(1).filter((r) => r.some((x) => x !== '')).map((r) => { const o = {}; h.forEach((k, i) => { o[k] = r[i]; }); return o; });
}
function lastAlert(env) { return env.alerts[env.alerts.length - 1]; }
function confirmAlert(env) { return env.alerts.filter((a) => a.buttons === 'OK_CANCEL').slice(-1)[0]; }
// JD_ タブの行から、日・拠点・部門ごとの合計と人数を数え直す（テスト側の計算）
function expectFromJd(env) {
  const out = {};
  env.db.getSheets().filter((s) => /^JD_\d{6}$/.test(s.name)).forEach((s) => {
    tabRows(s).forEach((r) => {
      const id = r['日付'] + '|' + r['拠点'] + '|' + r['部門'];
      if (!out[id]) out[id] = { h: 0, keys: new Set() };
      out[id].h += Number(r['実働h']);
      if (Number(r['実働h']) > 0) out[id].keys.add(r['キー']);
    });
  });
  return out;
}
// 名前・キーの文字（偽の名前の全部と、そろえたキー）
const NAME_WORDS = [];
PEOPLE.forEach((p) => { NAME_WORDS.push(p.name, p.name.replace(/\s/g, '')); });
STAFF_ROWS.slice(3).forEach((r) => { NAME_WORDS.push(r[7]); });

// ── 1. 純粋な関数 adiSummaryRows_ ──
{
  const env = makeEnv();
  const c = env.context;
  const rows = [
    // 群馬を先に置いても、いなべ → 群馬 → 南丹 → その他 の順になる
    { date: '2026-12-04', site: '群馬', dept: '栽培', key: 'A', name: '偽 A', hours: 8 },
    { date: '2026-12-04', site: 'いなべ', dept: '栽培', key: 'B', name: '偽 B', hours: 0.1 },
    { date: '2026-12-04', site: 'いなべ', dept: '栽培', key: 'C', name: '偽 C', hours: 0.2 },
    { date: '2026-12-04', site: 'いなべ', dept: '栽培', key: 'D', name: '偽 D', hours: 0 },       // 0h は人数に入れない
    { date: '2026-12-04', site: 'いなべ', dept: '出荷', key: 'E', name: '偽 E', hours: 7.333 },
    { date: '2026-12-04', site: 'その他拠点', dept: '栽培', key: 'F', name: '偽 F', hours: 5 },
    { date: '2026-12-04', site: '南丹', dept: '栽培', key: 'G', name: '偽 G', hours: 6 },
    { date: '2026-12-03', site: '南丹', dept: '栽培', key: 'G', name: '偽 G', hours: 6.5 },      // 日付が先
    { date: '2026-12-05', site: 'いなべ', dept: '栽培', key: 'B', name: '偽 B', hours: 0 },       // 全員 0h の組
  ];
  const s = c.adiSummaryRows_(rows, '2026/12/14 09:00');
  check('1 1行＝1日・1拠点・1部門（7組）', s.length === 7, s);
  check('1 並び：日付 → 拠点（いなべ・群馬・南丹・その他）→ 部門', JSON.stringify(s.map((r) => r.slice(0, 3))) === JSON.stringify([
    ['2026-12-03', '南丹', '栽培'],
    ['2026-12-04', 'いなべ', '出荷'],
    ['2026-12-04', 'いなべ', '栽培'],
    ['2026-12-04', '群馬', '栽培'],
    ['2026-12-04', '南丹', '栽培'],
    ['2026-12-04', 'その他拠点', '栽培'],
    ['2026-12-05', 'いなべ', '栽培'],
  ]), s);
  const inabe = s.find((r) => r[0] === '2026-12-04' && r[1] === 'いなべ' && r[2] === '栽培');
  check('1 実働h合計は小数2けた（0.1＋0.2＋0 ＝ 0.3）', inabe[3] === 0.3, inabe);
  check('1 人数は実働h が 0 より大きい人（0h の D は数えない）', inabe[4] === 2, inabe);
  check('1 小数2けたに丸める（7.333 → 7.33）', s.find((r) => r[2] === '出荷')[3] === 7.33, s);
  const zero = s.find((r) => r[0] === '2026-12-05');
  check('1 全員 0h の組は 0h・0人', zero[3] === 0 && zero[4] === 0, zero);
  check('1 列は 日付・拠点・部門・実働h合計・人数・更新日時 の6つ', s.every((r) => r.length === 6 && r[5] === '2026/12/14 09:00'), s);
  check('1 名前・キーは出ない', !s.some((r) => r.some((v) => /^偽 /.test(String(v)) || ['A', 'B', 'C', 'D', 'E', 'F', 'G'].includes(String(v)))), s);
  // 同じ人が同じ組に2行あっても1人（念のため）
  const s2 = c.adiSummaryRows_([
    { date: '2026-12-04', site: 'いなべ', dept: '栽培', key: 'A', hours: 4 },
    { date: '2026-12-04', site: 'いなべ', dept: '栽培', key: 'A', hours: 3.5 },
  ], 'x');
  check('1 同じキーは1人として数える', s2.length === 1 && s2[0][3] === 7.5 && s2[0][4] === 1, s2);
  check('1 行が無ければ空', c.adiSummaryRows_([], 'x').length === 0, null);
}

// ── 2. 取込のあとに集計のファイルを書き直す（1か月分）──
{
  const env = makeEnv();
  env.put('custom_10月度.csv', makeCsv('2026-10-11', '2026-11-10', PEOPLE, normal));
  env.context.adiImport();
  const sum = env.summary();
  check('2 「日別集計」タブを作る', !!sum, env.summarySs.getSheets().map((s) => s.name));
  check('2 空の「シート1」は消す', !env.summarySs.getSheetByName('シート1') && env.summarySs.getSheets().length === 1, env.summarySs.getSheets().map((s) => s.name));
  const v = sum.rows();
  check('2 見出し', JSON.stringify(v[0]) === JSON.stringify(HEADS), v[0]);
  const rows = tabRows(sum);
  // 8人（いなべ 栽培・出荷、群馬 栽培・出荷・事務、南丹 栽培×2・出荷）× 31日 → 組は 1日 7組
  const exp = expectFromJd(env);
  check('2 行数 ＝ JD_ の日・拠点・部門の組の数', rows.length === Object.keys(exp).length && rows.length === 31 * 7, [rows.length, Object.keys(exp).length]);
  check('2 実働h合計・人数が JD_ の行から数え直した値と合う', rows.every((r) => {
    const e = exp[r['日付'] + '|' + r['拠点'] + '|' + r['部門']];
    return e && Math.abs(e.h - r['実働h合計']) < 0.005 && e.keys.size === r['人数'];
  }), rows.slice(0, 3));
  const nantan = rows.find((r) => r['日付'] === '2026-10-12' && r['拠点'] === '南丹' && r['部門'] === '栽培');
  check('2 南丹・栽培 10/12：新人 太郎 と LY の2人・7.00h × 2', nantan && nantan['人数'] === 2 && nantan['実働h合計'] === 14, nantan);
  check('2 日付は文字（YYYY-MM-DD）のまま', rows.every((r) => typeof r['日付'] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r['日付'])), rows[0]);
  check('2 更新日時は取込の日時（文字）', rows.every((r) => r['更新日時'] === '2026/12/07 09:00'), rows[0]);
  check('2 並び：日付 → 拠点（いなべ・群馬・南丹）→ 部門', rows.every((r, i) => {
    if (i === 0) return true;
    const a = rows[i - 1];
    const rk = (s) => ['いなべ', '群馬', '南丹'].indexOf(s);
    if (a['日付'] !== r['日付']) return a['日付'] < r['日付'];
    if (a['拠点'] !== r['拠点']) return rk(a['拠点']) < rk(r['拠点']);
    return a['部門'] < r['部門'];
  }), null);
  const allCells = v.flat().map(String);
  check('2 名前・キー・出勤・退勤の時刻は書かない', !allCells.some((x) => NAME_WORDS.includes(x)) && !allCells.some((x) => /^\d{1,2}:\d{2}$/.test(x)), null);
  check('2 確認画面：集計のファイルに書く行数', confirmAlert(env).text.includes('書き込んだあと、集計のファイル（日別集計）を書き直します：217行'), confirmAlert(env).text);
  check('2 終わりの案内：集計のファイルを書き直した：〇行', lastAlert(env).text.includes('集計のファイルを書き直した：217行'), lastAlert(env).text);
  const log = env.tab('取込ログ').rows();
  check('2 ログ：見出し「集計」と「集計のファイルを書き直した：217行」', log[0][9] === '集計' && log[1][9] === '集計のファイルを書き直した：217行', log);
}

// ── 3. ほかの月度の JD_ タブも入れる・まるごと書き直す・メニュー「集計だけ作り直す」──
{
  const env = makeEnv();
  env.context.onOpen();
  check('3 メニューに「集計だけ作り直す」', env.menus[0].items.some((x) => x[0] === '集計だけ作り直す' && x[1] === 'adiRebuildSummary') &&
    env.menus[0].items[0][0] === '取込', env.menus);
  // 10月度をまるごと → 11月度の1日分（11/12）：集計には両方の月度が入る
  env.put('m10.csv', makeCsv('2026-10-11', '2026-11-10', PEOPLE, normal));
  env.context.adiImport();
  env.put('d1112.csv', makeCsv('2026-11-12', '2026-11-12', PEOPLE, normal));
  env.context.adiImport();
  let rows = tabRows(env.summary());
  check('3 期間一覧にある全部の JD_ タブ（JD_202610 と JD_202611）を集計する', rows.length === 32 * 7 &&
    rows.some((r) => r['日付'] === '2026-10-11') && rows.some((r) => r['日付'] === '2026-11-12'), rows.length);
  // 集計のファイルに手で余計な行を足しても、作り直しで消える（まるごと書き直す）
  const sum = env.summary();
  sum.getRange(500, 1, 1, 3).setValues([['ごみ', 'ごみ', 'ごみ']]);
  // JD_202611 の行を1行だけ減らして（11/12 の 山田 一郎 を消す）、集計だけ作り直す
  const jd = env.tab('JD_202611');
  const before = jd.rows();
  const yamaRow = before.findIndex((r) => r[2] === '山田一郎');
  jd.clearContents();
  before.filter((r, i) => i !== yamaRow).forEach((r, i) => {
    jd.getRange(i + 1, 1, 1, r.length).setNumberFormat('@').setValues([r]);
  });
  env.state.now = new Date(Date.UTC(2026, 11, 14, 1, 30)); // 2026/12/14 10:30
  const csvBefore = env.csvFolder().files.length;
  const res = env.context.adiRebuildSummaryRun_();
  check('3 集計だけ作り直す：結果', res.status === 'done' && res.message === '集計のファイルを書き直した：223行', res);
  rows = tabRows(env.summary());
  check('3 集計だけ作り直す：余計な行は消える', !env.summary().rows().flat().includes('ごみ') && env.summary().getLastRow() === 224, env.summary().getLastRow());
  const inabe = rows.find((r) => r['日付'] === '2026-11-12' && r['拠点'] === 'いなべ' && r['部門'] === '栽培');
  check('3 集計だけ作り直す：今の JD_ タブから数え直す（11/12 のいなべ・栽培は山田さんだけだったので、その組の行が無くなる）', inabe === undefined &&
    rows.length === 32 * 7 - 1, [inabe, rows.length]);
  check('3 集計だけ作り直す：更新日時は作り直した日時', rows.every((r) => r['更新日時'] === '2026/12/14 10:30'), rows[0]);
  check('3 集計だけ作り直す：CSV は読まない・JD_ タブは変えない', env.csvFolder().files.length === csvBefore && jd.getLastRow() === before.length - 1, null);
  const log = env.tab('取込ログ').rows();
  const last = log[log.length - 1];
  check('3 集計だけ作り直す：ログ', last[1] === '集計だけ' && last[6] === '集計だけ作り直し' && last[9] === '集計のファイルを書き直した：223行', last);
  // 画面に出す関数（メニュー）
  env.context.adiRebuildSummary();
  check('3 メニューから動かすと結果を出す', lastAlert(env).title === '勤怠実績の集計' && lastAlert(env).text === '集計のファイルを書き直した：223行', lastAlert(env));
}

// ── 4. CSV も JD_ タブも無いときの「集計だけ作り直す」：見出しだけ ──
{
  const env = makeEnv();
  const res = env.context.adiRebuildSummaryRun_();
  check('4 JD_ タブが無いとき：見出しだけ（0行）', res.status === 'done' && res.message === '集計のファイルを書き直した：0行' &&
    JSON.stringify(env.summary().rows()) === JSON.stringify([HEADS]), [res, env.summary() && env.summary().rows()]);
  check('4 ロックを放す', env.state.lockHeld === false, null);
}

// ── 5. 集計のファイルが開けないとき：JD_ タブは書き、確認画面とログにその旨 ──
{
  const env = makeEnv({ noSummary: true });
  env.put('d1112.csv', makeCsv('2026-11-12', '2026-11-12', PEOPLE, normal));
  env.context.adiImport();
  check('5 JD_ タブには書く', tabRows(env.tab('JD_202611')).length === 8, null);
  check('5 CSV は「済」へ', env.csvFolder().files.length === 0, null);
  const t = lastAlert(env).text;
  check('5 終わりの案内：取り込んだうえで、集計のファイルを書き直せなかった旨', /取り込みました（1ファイル）/.test(t) &&
    t.includes('集計のファイルを書き直せませんでした（JD_ タブの書き込みは済んでいます）：集計のファイルを開けません'), t);
  const log = env.tab('取込ログ').rows();
  check('5 ログにもその旨', /^集計のファイルを書き直せませんでした/.test(log[1][9]), log[1]);
  const res = env.context.adiRebuildSummaryRun_();
  check('5 集計だけ作り直す：開けないときは error', res.status === 'error' && /集計のファイルを開けません/.test(res.message), res);
}

// ── 6. キャンセル：集計のファイルも変えない ──
{
  const env = makeEnv();
  env.state.answer = 'CANCEL';
  env.put('d1112.csv', makeCsv('2026-11-12', '2026-11-12', PEOPLE, normal));
  env.context.adiImport();
  check('6 キャンセル：「日別集計」を作らず「シート1」も残す', !env.summary() && !!env.summarySs.getSheetByName('シート1'), env.summarySs.getSheets().map((s) => s.name));
}

// ── 7. 「シート1」に何か書いてあれば消さない ──
{
  const env = makeEnv();
  env.summarySs.getSheetByName('シート1').getRange(1, 1).setValues([['メモ']]);
  env.context.adiRebuildSummaryRun_();
  check('7 中身のある「シート1」は消さない', !!env.summarySs.getSheetByName('シート1') && !!env.summary(), env.summarySs.getSheets().map((s) => s.name));
}

console.log(`${ok} OK / ${ng} NG`);
process.exit(ng ? 1 : 0);
