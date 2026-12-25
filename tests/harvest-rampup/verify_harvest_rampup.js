// gas/harvest-rampup.gs（メニュー「🔴収穫予実」＞「最盛期の更新」）の検証。
// 実行：node tests/harvest-rampup/verify_harvest_rampup.js
const fs = require('fs');
const path = require('path');
const { makeEnv, jst, REAL, ROW, TARGET_ROWS, SITES, UNIT_IDS, PREV_YEAR_IDS, Y2027_IDS, TARGET_ID } = require('./mock');

let ok = 0; let ng = 0;
function check(name, cond, detail) {
  if (cond) { ok++; console.log('OK  ' + name); } else { ng++; console.log('NG  ' + name + (detail !== undefined ? '\n    ' + JSON.stringify(detail) : '')); }
}
const SHEET = '収穫予実_進捗_最盛期';
const DASH = '－';
const r1 = (x) => Math.round(x * 10) / 10;
const r3 = (x) => Math.round(x * 1000) / 1000;
const utc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const nthOf = (start, today) => Math.round((utc(today) - utc(start)) / 86400000) + 1;

// harvest-v2.html の HARDCODED_TARGET（添え字＝日。0 は null）
const V2 = fs.readFileSync(path.join(__dirname, '..', '..', 'dashboard', 'harvest-v2.html'), 'utf8');
const HARD = JSON.parse('[' + V2.match(/const HARDCODED_TARGET = \[([\s\S]*?)\];/)[1].replace(/null/, '0').replace(/,\s*$/, '') + ']');
// 目標シートの値（A列が日、C列が g/菌床）
const SHEET_T = [0];
TARGET_ROWS.slice(1, 61).forEach((r) => { SHEET_T[+r[0]] = Number(r[2]); });

// シートの中身を読みやすくする
function grid(env) {
  const sh = env.book.getSheetByName(SHEET);
  return { sh, v: (r, c) => sh.cell(r, c).v, f: (r, c) => sh.cell(r, c).fmt };
}
function findRow(g, from, text, col = 1) { for (let r = from; r <= g.sh.maxRows; r++) if (g.v(r, col) === text) return r; return -1; }
// 比較表：拠点名の行 → 見出し2行 → 号機の行
function compareRows(g, site) {
  const top = findRow(g, 25, site);
  const out = [];
  for (let r = top + 3; g.v(r, 1) !== ''; r++) { const row = []; for (let c = 1; c <= 10; c++) row.push(g.v(r, c)); out.push(row); }
  return { top, rows: out };
}
// グラフの元の表：「拠点 立ち上がり（g/菌床）」の行 → 見出し → 0〜60日
function sourceTable(g, site) {
  const top = findRow(g, 25, site + ' 立ち上がり（g/菌床）');
  const head = []; for (let c = 1; g.v(top + 1, c) !== ''; c++) head.push(g.v(top + 1, c));
  const col = (name) => { const j = head.indexOf(name); const out = []; for (let d = 0; d <= 60; d++) out.push(g.v(top + 2 + d, j + 1)); return out; };
  return { top, head, col };
}
// 本物の値から、期待する累計 g/菌床（0〜days日）を出す
function expectCum(row, days) {
  const out = [0]; let kg = 0;
  for (let k = 1; k <= 60; k++) { if (k > days) { out.push(''); continue; } const d = row[ROW.daily][k - 1]; kg += d > 0 ? d : 0; out.push(r1(kg * 1000 / row[ROW.beds])); }
  return out;
}
function realRow(site, unit, start) { return REAL[site].rows.find((r) => r[ROW.unit] === unit && r[ROW.start] === start); }
const label = (unit, start) => unit + '(' + (+start.slice(5, 7)) + '/' + (+start.slice(8, 10)) + ')';

// ── 1. メニュー ─────────────────────────────────────
{
  const env = makeEnv();
  env.context.onOpen();
  check('1-1 メニュー「🔴収穫予実」に「取込」と「最盛期の更新」（hwrUpdate）がある',
    env.menus.length === 1 && env.menus[0].name === '🔴収穫予実' &&
    JSON.stringify(env.menus[0].items) === JSON.stringify([['取込', 'hwaImport'], ['最盛期の更新', 'hwrUpdate']]), env.menus);
  const code = fs.readFileSync(path.join(__dirname, '..', '..', 'gas', 'harvest-rampup.gs'), 'utf8');
  check('1-2 トリガーを作らない（ScriptApp.newTrigger を使っていない）', !/newTrigger/.test(code));
}

// ── 2. 目標の読み込みと予備の値 ─────────────────────────
{
  const env = makeEnv();
  const t = env.context.hwrReadTarget_();
  check('2-1 目標シート「シート1」の「標準工程(800g/菌床)」の列を読む（1〜60日目）',
    t.from === '標準工程のシート' && t.values.length === 61 && t.values.every((v, d) => v === SHEET_T[d]), t);
  check('2-2 15日目 400・16日目 400・48日目 675・60日目 800、0日目は 0', t.values[15] === 400 && t.values[16] === 400 && t.values[48] === 675 && t.values[60] === 800 && t.values[0] === 0);
  check('2-3 予備の値は harvest-v2.html の HARDCODED_TARGET と同じ（1〜60日目。0日目は 0）',
    HARD.length === 61 && vm_fallback(env).length === 61 && vm_fallback(env).every((v, d) => (d === 0 ? v === 0 : v === HARD[d])), vm_fallback(env));
  check('2-4 今の目標シートの値と予備の値は同じ', vm_fallback(env).every((v, d) => v === SHEET_T[d]));
}
function vm_fallback(env) { return require('vm').runInContext('HWR_FALLBACK_TARGET.slice()', env.context); }
{
  const env = makeEnv({ targetFails: true });
  const t = env.context.hwrReadTarget_();
  check('2-5 目標シートが開けないときは予備の値', /^予備の値/.test(t.from) && t.values.every((v, d) => d === 0 ? v === 0 : v === HARD[d]), t.from);
}
{
  const env = makeEnv({ targetTab: 'シート2' });
  check('2-6 「シート1」が無いときは予備の値', /^予備の値/.test(env.context.hwrReadTarget_().from));
}
{
  const rows = TARGET_ROWS.map((r) => r.slice()); rows[0][2] = '標準(旧)';
  const env = makeEnv({ targetRows: rows });
  check('2-7 見出し「標準工程(800g/菌床)」が無いときは予備の値', /^予備の値/.test(env.context.hwrReadTarget_().from));
}
{
  const rows = TARGET_ROWS.map((r) => r.slice()); rows[15][2] = '410'; rows[20][2] = '－'; rows[48][2] = '680';
  const env = makeEnv({ targetRows: rows });
  const t = env.context.hwrReadTarget_();
  check('2-8 目標シートの値が変われば、その値を使う（15日目 410・48日目 680）', t.values[15] === 410 && t.values[48] === 680, [t.values[15], t.values[48]]);
  check('2-9 読めない日（20日目「－」）だけ予備の値にして、そう出す', t.values[20] === 480 && /読めない日は予備の値/.test(t.from), [t.values[20], t.from]);
  env.context.hwrUpdate();
  const g = grid(env);
  const c = compareRows(g, 'いなべ').rows.find((x) => x[0] === '48' && x[1] === '2026/12/10');
  check('2-10 比較表の15日まで の目標も、シートの値（410）になる', c && c[5] === 410, c);
}
{
  const rows = TARGET_ROWS.map((r, i) => (i > 0 && i < 55 ? [r[0], '', '', ''] : r));
  const env = makeEnv({ targetRows: rows });
  check('2-11 読める日が10日より少ないときは、全部予備の値', /^予備の値/.test(env.context.hwrReadTarget_().from));
}

// ── 3. 書く中身（2026-12-24 15:30 に押す。本物の値）───────────
const env = makeEnv();
const bookBefore = {};
env.book.sheets.forEach((s) => { bookBefore[s.name] = s.snapshot(); });
const srcBefore = env.sources().map((ss) => ss.sheets.map((s) => s.snapshot()).join('|'));
const orderBefore = env.book.sheets.map((s) => s.name);
env.context.hwrUpdate();
const g = grid(env);
{
  check('3-1 「収穫予実_進捗_最盛期」ができる', !!g.sh);
  check('3-2 1行目「最終更新 12/24 15:30」', g.v(1, 1) === '最終更新 12/24 15:30', g.v(1, 1));
  check('3-3 2行目に見方（標準工程 800g/菌床・15日目の区切り）', /標準工程（800g\/菌床）/.test(g.v(2, 1)) && /15日目の区切り/.test(g.v(2, 1)), g.v(2, 1));
  const counts = SITES.map((s) => REAL[s].rows.filter((r) => { const n = nthOf(r[ROW.start], '2026-12-24'); return n >= 1 && n <= 60; }).length);
  SITES.forEach((s, i) => {
    const c = compareRows(g, s);
    check(`3-4 ${s} 比較表に60日以内の号機が全部（${counts[i]}台。経過日×号機の順）`,
      c.rows.length === counts[i] && c.rows.map((x) => x[0]).join(',') === REAL[s].rows.map((r) => r[ROW.unit]).join(','), c.rows.map((x) => x[0]));
  });
  const head = []; const c0 = compareRows(g, 'いなべ');
  for (let r = c0.top + 1; r <= c0.top + 2; r++) { const row = []; for (let c = 1; c <= 10; c++) row.push(g.v(r, c)); head.push(row); }
  check('3-5 比較表の見出し（号機・投入日・菌床数・栽培日数・15日まで／16日以降の実績・目標・達成率）',
    JSON.stringify(head) === JSON.stringify([['', '', '', '', '15日まで', '', '', '16日以降', '', ''],
      ['号機', '投入日', '菌床数', '栽培日数', '実績', '目標', '達成率', '実績', '目標', '達成率']]), head);
  check('3-6 「15日まで」「16日以降」の見出しは3列ずつ結合', g.sh.merges.some((m) => m.r === c0.top + 1 && m.c === 5 && m.nc === 3) && g.sh.merges.some((m) => m.r === c0.top + 1 && m.c === 8 && m.nc === 3));
}

// ── 4. g/菌床 の計算・今日より先は空欄・終了した号機 ───────────
{
  const s = sourceTable(g, 'いなべ');
  const nUnits = compareRows(g, 'いなべ').rows.length;
  check('4-1 元の表の見出し：栽培日数・目標・15日目の区切り・号機「37(12/19)」の形',
    s.head[0] === '栽培日数' && s.head[1] === '目標' && s.head[2] === '15日目の区切り' && s.head[3] === '37(12/19)' && s.head.length === 3 + nUnits, s.head.slice(0, 6));
  check('4-2 行は栽培日数 0〜60（61行）', s.col('栽培日数').every((v, d) => v === d));
  check('4-3 目標の列＝標準工程（0日目は0）', s.col('目標').every((v, d) => v === SHEET_T[d]));
  check('4-4 15日目の区切り：15日目だけ 800、ほかは空', s.col('15日目の区切り').every((v, d) => (d === 15 ? v === 800 : v === '')));
  // いなべ 8号機（12/11 投入・今日 14日目）：累計kg×1000÷菌床数
  const u8 = realRow('いなべ', '8', '2026-12-11');
  const cum8 = s.col(label('8', '2026-12-11'));
  const kg14 = u8[ROW.daily].slice(0, 14).reduce((a, b) => a + b, 0);
  check('4-5 いなべ 8(12/11)：14日目 ＝ 累計kg×1000÷菌床数（' + r1(kg14 * 1000 / 2520) + '）', cum8[14] === r1(kg14 * 1000 / 2520), cum8.slice(0, 16));
  check('4-6 いなべ 8(12/11)：0〜14日目は本物の値どおり、15日目から先（今日より先）は空欄', JSON.stringify(cum8) === JSON.stringify(expectCum(u8, 14)), cum8);
  // 37(12/19)：今日 6日目
  const c37 = s.col(label('37', '2026-12-19'));
  check('4-7 いなべ 37(12/19)：6日目まで数字、7日目から空欄', c37.slice(0, 7).every((v) => typeof v === 'number') && c37.slice(7).every((v) => v === ''), c37.slice(0, 9));
  // 4(10/26)：今日 60日目だが 12/12（48日目）に終了
  const u4 = realRow('いなべ', '4', '2026-10-26');
  const c4 = s.col(label('4', '2026-10-26'));
  check('4-8 いなべ 4(10/26)：終了した 48日目で止まる（49日目から空欄）', JSON.stringify(c4) === JSON.stringify(expectCum(u4, 48)) && c4[48] !== '' && c4[49] === '', [c4[47], c4[48], c4[49]]);
  check('4-9 同じ号機の2回分（いなべ 37 の 12/19 と 11/2）は別の列', s.head.includes('37(12/19)') && s.head.includes('37(11/2)'));
  // 全拠点・全号機を本物の値から出した値と比べる
  let all = true; const bad = [];
  SITES.forEach((site) => {
    const st = sourceTable(g, site);
    REAL[site].rows.forEach((row) => {
      const n = nthOf(row[ROW.start], '2026-12-24');
      const ended = row[ROW.end] < '2026-12-24';
      const days = ended ? nthOf(row[ROW.start], row[ROW.end]) : n;
      const got = st.col(label(row[ROW.unit], row[ROW.start]));
      if (JSON.stringify(got) !== JSON.stringify(expectCum(row, days))) { all = false; bad.push(site + row[ROW.unit]); }
      if (days !== row[ROW.shown]) { all = false; bad.push(site + row[ROW.unit] + ' 日数' + days + '≠表示日数' + row[ROW.shown]); }
    });
  });
  check('4-10 3拠点の全号機：累計 g/菌床 が本物の日ごとの kg から出した値と同じ。止まる日＝「経過日×号機」の表示日数', all, bad);
  // 1日目〜60日目の列（表示に合わせて変わる）ではなく「日別kg(内部)」を読む
  const envV = makeEnv({ view: { 'いなべ': '累計(g/菌床)' } });
  envV.context.hwrUpdate();
  const gv = grid(envV);
  check('4-11 「表示→」を「累計(g/菌床)」にしていても、日別kg(内部) を読むので同じ値', JSON.stringify(sourceTable(gv, 'いなべ').col('8(12/11)')) === JSON.stringify(cum8));
  const envD = makeEnv({ dropDailyHead: { '群馬': true } });
  envD.context.hwrUpdate();
  const gd = grid(envD);
  check('4-12 「日別kg(内部)」が無いときは「1日目」〜「60日目」の列を読む（表示が「1日の収穫量(kg)」のとき。同じ値）',
    JSON.stringify(sourceTable(gd, '群馬').col('3-1(12/16)')) === JSON.stringify(sourceTable(g, '群馬').col('3-1(12/16)')) && sourceTable(gd, '群馬').col('3-1(12/16)')[9] !== '');
}

// ── 5. 15日まで・16日以降と「－」───────────────────────
{
  const rows = compareRows(g, 'いなべ').rows;
  const find = (unit, start) => rows.find((x) => x[0] === unit && x[1] === start.replace(/-/g, '/'));
  const cumAt = (unit, start, d) => { const r = realRow('いなべ', unit, start); return r[ROW.daily].slice(0, d).reduce((a, b) => a + b, 0) * 1000 / r[ROW.beds]; };
  // 14日目（15日より前）：今日までの実績と今日の目標
  const a = find('8', '2026-12-11');
  const e14 = cumAt('8', '2026-12-11', 14);
  check('5-1 いなべ 8（14日目）：15日まで＝今日までの実績 ÷ 今日（14日目）の目標 393', a && a[3] === '14' && a[4] === r1(e14) && a[5] === 393 && a[6] === r3(e14 / 393), a);
  check('5-2 いなべ 8（14日目）：16日以降は「－」', a && a[7] === DASH && a[8] === DASH && a[9] === DASH, a);
  // 15日目ちょうど
  const b = find('48', '2026-12-10');
  const e15 = cumAt('48', '2026-12-10', 15);
  check('5-3 いなべ 48（15日目）：15日まで＝1〜15日目の実績 ÷ 400、16日以降は「－」',
    b && b[3] === '15' && b[4] === r1(e15) && b[5] === 400 && b[6] === r3(e15 / 400) && b[7] === DASH && b[9] === DASH, b);
  // 16日目：16日以降の目標は 400−400＝0 → 達成率「－」
  const c = find('47', '2026-12-09');
  const c15 = cumAt('47', '2026-12-09', 15); const c16 = cumAt('47', '2026-12-09', 16);
  check('5-4 いなべ 47（16日目）：15日まで＝1〜15日目 ÷ 400', c && c[3] === '16' && c[4] === r1(c15) && c[5] === 400, c);
  check('5-5 いなべ 47（16日目）：16日以降＝16日目の実績、目標 0（400−400）、達成率「－」', c && c[7] === r1(c16 - c15) && c[8] === 0 && c[9] === DASH, c);
  // 6日目：目標 0 → 達成率「－」
  const d = find('37', '2026-12-19');
  check('5-6 いなべ 37（6日目）：今日の目標 0 なので達成率「－」', d && d[3] === '6' && d[5] === 0 && d[6] === DASH && d[7] === DASH, d);
  // 終了した号機：終了した日で比べる
  const e = find('4', '2026-10-26');
  const e48 = cumAt('4', '2026-10-26', 48); const e4_15 = cumAt('4', '2026-10-26', 15);
  check('5-7 いなべ 4（10/26 投入・48日目で終了）：栽培日数「48（終了）」', e && e[3] === '48（終了）', e);
  check('5-8 いなべ 4：16日以降＝16〜48日目の実績 ÷（48日目の目標 675 − 15日目 400 ＝ 275）',
    e && e[7] === r1(e48 - e4_15) && e[8] === 275 && e[9] === r3((e48 - e4_15) / 275), e);
  // 栽培中で 16日目より後
  const f = find('12', '2026-11-27');
  const f15 = cumAt('12', '2026-11-27', 15); const fn = cumAt('12', '2026-11-27', 28);
  check('5-9 いなべ 12（11/27 投入・今日 28日目）：16日以降＝16〜28日目 ÷（650 − 400）',
    f && f[3] === '28' && f[7] === r1(fn - f15) && f[8] === 250 && f[9] === r3((fn - f15) / 250), f);
  check('5-10 菌床数・投入日', f && f[2] === 2520 && f[1] === '2026/11/27', f);
  const top = compareRows(g, 'いなべ').top + 3;
  check('5-11 書式：達成率は 0%、実績・目標は #,##0.0、号機・投入日・栽培日数は文字', g.f(top, 7) === '0%' && g.f(top, 10) === '0%' && g.f(top, 5) === '#,##0.0' &&
    g.f(top, 1) === '@' && g.f(top, 2) === '@' && g.f(top, 4) === '@', [g.f(top, 7), g.f(top, 5), g.f(top, 1)]);
  check('5-12 「3-1」「2026/11/27」「15」のような文字が、数字・日付に変わる書式のまま入っていない', env.book.autoConverted.length === 0, env.book.autoConverted.slice(0, 5));
}

// ── 6. 60日以内の号機だけ ─────────────────────────────
{
  // 12/25 に押す：10/26 投入は 61日目なので出さない。12/26 投入（まだ先）も出さない
  const extra = { '群馬': [['9-9', '2026-12-26', '七河L3', 2520, '', '栽培中', '2026-12-26', 0, []]] };
  const e2 = makeEnv({ now: jst(2026, 12, 25, 8, 5), extraRows: extra });
  e2.context.hwrUpdate();
  const g2 = grid(e2);
  const ina = compareRows(g2, 'いなべ').rows; const gun = compareRows(g2, '群馬').rows;
  check('6-1 12/25：いなべ 4(10/26)（61日目）は出さない。10/27 投入（60日目）は出す',
    !ina.some((x) => x[1] === '2026/10/26') && ina.some((x) => x[1] === '2026/10/27'), ina.slice(-3));
  check('6-2 12/25：群馬 3-14(10/26) は出さない。投入日が先（12/26）の号機も出さない',
    !gun.some((x) => x[1] === '2026/10/26') && !gun.some((x) => x[0] === '9-9'), gun.slice(-2));
  check('6-3 12/25：元の表の列からも外れる', !sourceTable(g2, 'いなべ').head.includes('4(10/26)') && !sourceTable(g2, '群馬').head.includes('9-9(12/26)'));
  check('6-4 12/25 は「最終更新 12/25 8:05」', g2.v(1, 1) === '最終更新 12/25 8:05', g2.v(1, 1));
  // 12/24 では 60日目の 10/26 投入は出す
  check('6-5 12/24：60日目（10/26 投入）は出す', compareRows(g, 'いなべ').rows.some((x) => x[1] === '2026/10/26'));
}

// ── 7. グラフ（3つ・置き換え）────────────────────────────
{
  const charts = g.sh.charts;
  check('7-1 グラフが3つ', charts.length === 3, charts.length);
  SITES.forEach((site, i) => {
    const ch = charts[i];
    const st = sourceTable(g, site);
    const want = { r: st.top + 1, c: 1, nr: 62, nc: st.head.length };
    check(`7-2 ${site}：題名「${site} 立ち上がり（g/菌床）」・元の表（見出し＋0〜60日・全部の列）・見出し1行`,
      ch.options.title === site + ' 立ち上がり（g/菌床）' && JSON.stringify(ch.ranges) === JSON.stringify([want]) && ch.numHeaders === 1, [ch.options.title, ch.ranges, want]);
    check(`7-3 ${site}：上から4行目に横に並べる（${i * 576}px 右）`, JSON.stringify(ch.position) === JSON.stringify([4, 1, i * 576, 0]), ch.position);
  });
  const o = charts[0].options;
  check('7-4 折れ線（目標の線と号機の線）・縦軸 0〜800・横軸 0〜60・凡例は右', charts[0].type === 'COMBO' && o.seriesType === 'line' &&
    o.vAxis.viewWindow.min === 0 && o.vAxis.viewWindow.max === 800 && o.hAxis.viewWindow.min === 0 && o.hAxis.viewWindow.max === 60 && o.legend.position === 'right', o);
  check('7-5 目標は灰色の点線、15日目の区切りは縦の棒', o.series[0].color === '#9E9E9E' && Array.isArray(o.series[0].lineDashStyle) && o.series[1].type === 'bars', o.series);
  check('7-6 線は空欄で止まる（つながない）', o.interpolateNulls === false);
  check('7-7 グラフの下の表（25行目から）にグラフが重ならない（高さ 380px ≒ 4〜22行目）', o.height === 380 && compareRows(g, 'いなべ').top > 23);
  // もう一度押す：前のグラフを消して3つに置き換える
  const firstIds = charts.map((c) => c.id);
  env.context.hwrUpdate();
  const ids = g.sh.charts.map((c) => c.id);
  check('7-8 もう一度押すと、前の3つを消して新しい3つに置き換える', ids.length === 3 && !ids.some((x) => firstIds.includes(x)) &&
    env.log.filter((x) => x[0] === 'removeChart' && x[1] === SHEET).length === 3, ids);
  check('7-9 「収穫予実_進捗」のグラフは消さない', env.book.getSheetByName('収穫予実_進捗').charts.length === 1);
}

// ── 8. シートを作るときの位置・作り直し ─────────────────────
{
  const names = env.book.sheets.map((s) => s.name);
  const want = orderBefore.slice(); want.splice(orderBefore.indexOf('収穫予実_進捗'), 0, SHEET);
  check('8-1 「収穫予実_進捗」のすぐ左に作る', JSON.stringify(names) === JSON.stringify(want), names);
  check('8-2 シートを作るのは1回だけ（2回目は作らない）', env.log.filter((x) => x[0] === 'insertSheet').length === 1, env.log.filter((x) => x[0] === 'insertSheet'));
  // 人がタブを右端へ動かしたあとは動かさない
  env.book.moveToEnd(SHEET);
  env.context.hwrUpdate();
  check('8-3 人が並びを変えたあとは動かさない（右端のまま）', env.book.sheets[env.book.sheets.length - 1].name === SHEET);
  const e3 = makeEnv({ noProgress: true });
  e3.context.hwrUpdate();
  check('8-4 「収穫予実_進捗」が無いときは右端に作る', e3.book.sheets[e3.book.sheets.length - 1].name === SHEET);
  // 作り直し：号機が減ったら、前の行・列は残らない
  const e4 = makeEnv();
  e4.context.hwrUpdate();
  const g4 = grid(e4);
  const lastBefore = g4.sh.getLastRow(); const colsBefore = g4.sh.getLastColumn();
  vm(e4, 'hwaNow_ = function () { return __LATER__; };', { __LATER__: jst(2027, 1, 10, 9, 0) });
  e4.context.hwrUpdate();
  const ina = compareRows(g4, 'いなべ').rows;
  check('8-5 作り直すと前の中身は消える（1/10 は号機が減り、行・列も減る。結合も前の分は残らない）',
    g4.sh.getLastRow() < lastBefore && g4.sh.getLastColumn() < colsBefore && ina.every((x) => nthOf(x[1].replace(/\//g, '-'), '2027-01-10') <= 60) &&
    g4.sh.merges.length === 6, [lastBefore, g4.sh.getLastRow(), colsBefore, g4.sh.getLastColumn(), g4.sh.merges.length]);
  check('8-6 1/10：2027 の URL が空なので前の年（2026）のファイルを読む', e4.opened.includes(UNIT_IDS['いなべ']));
}
function vm(e, code, vars) { require('vm').runInContext(code, Object.assign(e.context, vars)); }

// ── 9. ほかのシートに触らない・読む元に書かない・担当者を出さない ─────────
{
  const e = makeEnv();
  const before = {}; e.book.sheets.forEach((s) => { before[s.name] = s.snapshot(); });
  const src = e.sources().map((ss) => ss.sheets.map((s) => s.snapshot()).join('|'));
  e.context.hwrUpdate();
  const changed = e.book.sheets.filter((s) => s.name !== SHEET && s.name !== '実績取込ログ' && before[s.name] !== s.snapshot()).map((s) => s.name);
  check('9-1 「収穫予実_進捗」などほかのシートは変わらない（「実績取込ログ」を除く）', changed.length === 0, changed);
  check('9-2 シートは「収穫予実_進捗_最盛期」だけ足す', e.book.sheets.length === Object.keys(before).length + 1);
  check('9-3 読む元（DB共有・目標・3拠点の担当号機収穫管理）は何も変わらない',
    e.sources().every((ss, i) => ss.sheets.map((s) => s.snapshot()).join('|') === src[i]));
  const log = e.book.getSheetByName('実績取込ログ');
  const last = log.getRange(log.getLastRow(), 1, 1, 8).getValues()[0];
  check('9-4 「実績取込ログ」に1行だけ足す（前の行はそのまま）', log.getLastRow() === 3 && log.cell(2, 3).v === 'いなべ' && log.cell(2, 7).v === '〜12/22 までの合計（途中）');
  check('9-5 ログ：拠点「いなべ・群馬・南丹」、メモ「最盛期の更新：いなべ 42台・群馬 38台・南丹 45台（目標：標準工程のシート）…」',
    last[2] === 'いなべ・群馬・南丹' && /^最盛期の更新：いなべ 42台・群馬 38台・南丹 45台（目標：標準工程のシート）/.test(last[6]) && last[4] === '' && last[7] === '', last);
  const sh = e.book.getSheetByName(SHEET);
  const texts = [...sh.cells.values()].map((o) => String(o.v));
  check('9-6 担当者の列・名前を出さない（「担当者」「担当者A」が無い）', !texts.some((t) => t.includes('担当者')), texts.filter((t) => t.includes('担当')));
  const msg = e.alerts[e.alerts.length - 1].msg;
  check('9-7 結果の案内：台数と目標の読む元', /^最盛期を更新しました/.test(msg) && msg.includes('いなべ 42台・群馬 38台・南丹 45台') && msg.includes('目標：標準工程のシート'), msg);
  check('9-8 南丹は「経過日×号機」が上限の45台まで入っているので、抜けているかもしれないと出す', msg.includes('南丹：「経過日×号機」が上限の45台') && !msg.includes('いなべ：「経過日'), msg);
  check('9-9 鍵を外す', e.lockReleased() === 1);
}

// ── 10. 止まるとき（何も変えない）──────────────────────────
function stops(name, opts, re) {
  const e = makeEnv(opts);
  const before = e.book.sheets.map((s) => s.name + s.snapshot()).join('|');
  e.context.hwrUpdate();
  const msg = (e.alerts[e.alerts.length - 1] || {}).msg || '';
  check(name, re.test(msg) && !e.book.getSheetByName(SHEET) && e.book.sheets.map((s) => s.name + s.snapshot()).join('|') === before && e.lockReleased() === (opts.lockBusy ? 0 : 1), msg);
}
stops('10-1 群馬に「経過日×号機」が無いときは止める（シートを作らない・ログも書かない）', { dropTab: { '群馬': true } }, /群馬の担当号機収穫管理に「経過日×号機」シートが見つかりません.*何も変えていません/s);
stops('10-2 見出し「菌床数」が無いときは止める', { renameHead: { '南丹': { 4: '本数', 73: '本数' } } }, /南丹.*「号機」「菌床投入日」「菌床数」の見出しがありません/);
stops('10-3 「日別kg(内部)」が無く、表示が「累計(kg)」のときは止める（表示を直す案内）', { dropDailyHead: { 'いなべ': true }, view: { 'いなべ': '累計(kg)' } }, /表示が「累計\(kg\)」です。.*「1日の収穫量\(kg\)」にしてから/);
stops('10-4 ほかの人が動かしているときは止める', { lockBusy: true }, /ほかの人が更新中です/);
{
  const e = makeEnv({ rampupFirst: true });
  e.context.hwrUpdate();
  check('10-5 Apps Script でファイルの並びが逆（harvest-rampup.gs が先）でも動く', !!e.book.getSheetByName(SHEET) && e.book.getSheetByName(SHEET).charts.length === 3);
}
{
  const e = makeEnv();
  const ids = [...new Set(e.opened)];
  e.context.hwrUpdate();
  const opened = [...new Set(e.opened)];
  check('10-6 開くのは DB共有・目標・3拠点のその年のファイルだけ', opened.length === 5 && opened.includes(TARGET_ID) && SITES.every((s) => opened.includes(UNIT_IDS[s])) &&
    !SITES.some((s) => opened.includes(PREV_YEAR_IDS[s])), opened.concat(ids));
}

// ── 11. 年の切り替わり（前の年のファイルも読む）──────────────────
// 2027 年のファイルの号機（[号機, 投入日, ロット名, 菌床数, 廃棄日, 状態, 実効終了日, 表示日数, 日ごとの kg]）。
// いなべ 39(12/19) は 2026 年のファイルにもある（2026 年のファイルでは 12/24 までの 6日分で 0kg、2027 年のファイルでは 23日分・毎日 10kg）
const Y27 = {
  'いなべ': [
    ['37', '2027-01-08', '七河L3', 2520, '', '栽培中', '2027-01-10', 3, [0, 0, 5]],
    ['3', '2027-01-05', '七河L3', 2520, '', '栽培中', '2027-01-10', 6, [1, 2, 3, 4, 5, 6]],
    ['39', '2026-12-19', '七河L3', 2520, '', '栽培中', '2027-01-10', 23, Array(23).fill(10)],
  ],
  '群馬': [['3-1', '2027-01-06', '七河L3', 2520, '', '栽培中', '2027-01-10', 5, [0, 0, 0, 0, 8]]],
  '南丹': [['1-1', '2027-01-07', '七河L3', 2520, '', '栽培中', '2027-01-10', 4, [0, 0, 0, 2]]],
};
const inWindow = (site, today) => REAL[site].rows.filter((r) => { const n = nthOf(r[ROW.start], today); return n >= 1 && n <= 60; });
{
  const e = makeEnv({ now: jst(2027, 1, 10, 9, 0), year2027: Y27 });
  e.context.hwrUpdate();
  const gg = grid(e);
  const ina = compareRows(gg, 'いなべ').rows;
  const prevIna = inWindow('いなべ', '2027-01-10').filter((r) => !(r[ROW.unit] === '39' && r[ROW.start] === '2026-12-19'));
  check('11-1 1/10：2027 年のファイルと前の年（2026）のファイルの両方を開く', SITES.every((x) => e.opened.includes(Y2027_IDS[x]) && e.opened.includes(UNIT_IDS[x])));
  check('11-2 1/10：前の年に投入した号機（11/12〜12/24 投入）も入る（いなべ ' + (3 + prevIna.length) + '台）',
    ina.length === 3 + prevIna.length && prevIna.every((r) => ina.some((x) => x[0] === r[ROW.unit] && x[1] === r[ROW.start].replace(/-/g, '/'))) &&
    !ina.some((x) => x[1] === '2026/11/11'), ina.map((x) => x[0] + ' ' + x[1]));
  const st = sourceTable(gg, 'いなべ');
  check('11-3 両方にある 39(12/19) は1つにまとめる（列も行も1つ）', st.head.filter((h) => h === '39(12/19)').length === 1 && ina.filter((x) => x[0] === '39' && x[1] === '2026/12/19').length === 1, st.head);
  const c39 = st.col('39(12/19)');
  check('11-4 まとめたときは新しい年（2027）のファイルの値を使う（23日目 ＝ 230kg×1000÷2520）', c39[23] === r1(230000 / 2520) && c39[24] === '', [c39[6], c39[23], c39[24]]);
  check('11-5 並びは投入日の新しい順（1/8・1/5 の号機が先、同じ投入日は 2027 年のファイルが先）',
    ina[0][0] === '37' && ina[0][1] === '2027/01/08' && ina[1][1] === '2027/01/05' && ina[2][0] === '39' && ina[2][1] === '2026/12/19' &&
    ina.every((x, i) => i === 0 || ina[i - 1][1] >= x[1]), ina.slice(0, 5).map((x) => x[0] + ' ' + x[1]));
  check('11-6 群馬・南丹も前の年の号機が入る', compareRows(gg, '群馬').rows.length === 1 + inWindow('群馬', '2027-01-10').length &&
    compareRows(gg, '南丹').rows.length === 1 + inWindow('南丹', '2027-01-10').length);
  const msg = e.alerts[e.alerts.length - 1].msg;
  check('11-7 両方読めたときは「前の年のファイルを読めませんでした」と出さない', !msg.includes('前の年') && /^最盛期を更新しました/.test(msg), msg);
}
{
  // 群馬：前の年（2026）のファイルに「経過日×号機」が無い。南丹：2026 の URL が無い → 止めずに今日の年の分だけで作る
  const e = makeEnv({ now: jst(2027, 1, 10, 9, 0), year2027: Y27, dropTabIds: [UNIT_IDS['群馬']], drop2026Url: ['南丹'] });
  e.context.hwrUpdate();
  const gg = grid(e);
  const msg = e.alerts[e.alerts.length - 1].msg;
  check('11-8 前の年のファイルが読めなくても止めない（シートを作り、グラフ3つ）', !!gg.sh && gg.sh.charts.length === 3 && /^最盛期を更新しました/.test(msg), msg);
  check('11-9 案内に「群馬：前の年（2026）のファイルを読めませんでした」（理由つき）',
    /群馬：前の年（2026）のファイルを読めませんでした（.*「経過日×号機」シートが見つかりません.*）。今日の年のファイルの分だけで作りました/.test(msg), msg);
  check('11-10 案内に「南丹：前の年（2026）のファイルを読めませんでした」（URL が無い）', /南丹：前の年（2026）のファイルを読めませんでした（.*2026 年の URL がありません）/.test(msg), msg);
  check('11-11 読めた いなべ は案内に出さない', !/いなべ：前の年/.test(msg), msg);
  check('11-12 群馬・南丹は今日の年のファイルの号機だけ。いなべは前の年の号機も入る',
    compareRows(gg, '群馬').rows.map((x) => x[0]).join() === '3-1' && compareRows(gg, '南丹').rows.map((x) => x[0]).join() === '1-1' &&
    compareRows(gg, 'いなべ').rows.length > 3);
  const log = e.book.getSheetByName('実績取込ログ');
  check('11-13 ログのメモにも残す', /群馬：前の年（2026）のファイルを読めませんでした/.test(log.cell(log.getLastRow(), 7).v), log.cell(log.getLastRow(), 7).v);
}
{
  // 12/24：60日前（10/26）も同じ年 → 前の年（2025）のファイルは開かない
  const e = makeEnv({ prevYearUrls: true });
  e.context.hwrUpdate();
  check('11-14 12/24：2025 の URL があっても前の年のファイルは開かない', !SITES.some((x) => e.opened.includes(PREV_YEAR_IDS[x])) && !e.alerts[e.alerts.length - 1].msg.includes('前の年'));
  // 2/28：59日前は 2026/12/31 → 前の年も読む。3/1：59日前は 2027/1/1 → 読まない
  const e2 = makeEnv({ now: jst(2027, 2, 28, 9, 0), year2027: Y27 });
  e2.context.hwrUpdate();
  check('11-15 2/28（59日前が 12/31）：前の年のファイルも開く', SITES.every((x) => e2.opened.includes(UNIT_IDS[x])));
  const e3 = makeEnv({ now: jst(2027, 3, 1, 9, 0), year2027: Y27 });
  e3.context.hwrUpdate();
  check('11-16 3/1（59日前が 1/1）：前の年のファイルは開かない', !SITES.some((x) => e3.opened.includes(UNIT_IDS[x])) && SITES.every((x) => e3.opened.includes(Y2027_IDS[x])));
  // 1/10 で 2027 の URL が空：今の決まりどおり前の年（2026）のファイルだけ。2025 は開かない・案内も出さない
  const e4 = makeEnv({ now: jst(2027, 1, 10, 9, 0), prevYearUrls: true });
  e4.context.hwrUpdate();
  check('11-17 1/10 で今日の年の URL が空：前の年（2026）のファイルだけを使う（2025 は開かない。案内も出さない）',
    SITES.every((x) => e4.opened.includes(UNIT_IDS[x])) && !SITES.some((x) => e4.opened.includes(PREV_YEAR_IDS[x])) &&
    !e4.alerts[e4.alerts.length - 1].msg.includes('前の年') && compareRows(grid(e4), 'いなべ').rows.length === inWindow('いなべ', '2027-01-10').length);
}

console.log(`\n${ok} OK / ${ng} NG`);
process.exit(ng ? 1 : 0);
