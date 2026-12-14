// gas/kintai-actual/live/コード.js（DB共有_勤怠実績_データ ＞ メニュー「🔴勤怠実績」＞「取込」）の検証
// tests/attendance-daily から移したもの（取込の流れ全体：メニュー・フォルダ・上書き・重なり・キャンセル・ロック・自動・実働h の決め方）
// 実行：node tests/kintai-actual/verify_kintai_actual_import.js
const { makeEnv, makeCsv, PEOPLE, jst, addDays } = require('./mock');

let ok = 0;
let ng = 0;
function check(label, cond, detail) {
  if (cond) { ok++; } else { ng++; console.log('NG: ' + label + (detail !== undefined ? '　→ ' + JSON.stringify(detail) : '')); }
}
const byName = (n) => PEOPLE.filter((p) => n.includes(p.name));
const ALL = PEOPLE;
// 普通の勤務：9:00〜17:30、7.50h（日によって少し変える）
const normal = (p, d) => ({ in: '9:00', out: '17:30', hours: (7 + (+d.slice(8, 10) % 3) * 0.25).toFixed(2) });
// 日曜は打刻なし
const weekday = (p, d) => (new Date(d + 'T00:00:00Z').getUTCDay() === 0 ? null : normal(p, d));
// JD タブの行（見出しの名前で）
function tabRows(env, name) {
  const s = env.tab(name);
  if (!s) return [];
  const v = s.rows();
  const h = v[0];
  return v.slice(1).filter((r) => r.some((x) => x !== '')).map((r) => { const o = {}; h.forEach((k, i) => { o[k] = r[i]; }); return o; });
}
function sumH(rows, filter) { return Math.round(rows.filter(filter || (() => true)).reduce((a, r) => a + Number(r['実働h']), 0) * 100) / 100; }
function lastAlert(env) { return env.alerts[env.alerts.length - 1]; }
function confirmAlert(env) { return env.alerts.filter((a) => a.buttons === 'OK_CANCEL').slice(-1)[0]; }
function periodList(env) { return env.db.getSheets().find((s) => s.getSheetId() === 1128608268).rows(); }

// ── 1. メニュー ──
{
  const env = makeEnv();
  env.context.onOpen();
  check('1 メニュー「🔴勤怠実績」＞「取込」', env.menus.length === 1 && env.menus[0].name === '🔴勤怠実績' &&
    env.menus[0].items[0][0] === '取込' && env.menus[0].items[0][1] === 'adiImport', env.menus);
}

// ── 2. フォルダが無いとき：作って案内するだけ ──
{
  const env = makeEnv({ noFolders: true });
  env.context.adiImport();
  check('2 「勤怠CSV」「済」フォルダを作る', env.csvFolder() && env.doneFolder(), null);
  check('2 案内を出す', /フォルダ.*作りました/.test(lastAlert(env).text), lastAlert(env).text);
  check('2 シートは変えない', env.db.writes === 0, env.db.writes);
}

// ── 3. 月度まるごと（10/11〜11/10）──
{
  const env = makeEnv();
  // 山田は 10/20 に「出勤だけ打刻」、佐藤は 11/2 に 24時越え（25:30）。日曜（10/11・10/18・10/25・11/1・11/8）は打刻なし
  const work = (p, d) => {
    const w = weekday(p, d);
    if (!w) return w;
    if (p.name === '山田 一郎' && d === '2026-10-20') return { in: '9:00', out: '', hours: '' };
    if (p.name === '佐藤 次郎' && d === '2026-11-02') return { in: '16:00', out: '25:30', hours: '8.50' };
    return w;
  };
  const f = env.put('custom_10月度.csv', makeCsv('2026-10-11', '2026-11-10', ALL, work));
  env.context.adiImport();
  const conf = confirmAlert(env);
  check('3 確認画面が出る', !!conf, env.alerts);
  const t = conf ? conf.text : '';
  check('3 確認：CSV の名前と範囲', /custom_10月度\.csv　10\/11〜11\/10（31日）/.test(t), t);
  check('3 確認：上書きする日数', /上書きする日数：31日（JD_202610：31日）/.test(t), t);
  check('3 確認：打刻なしの数', /打刻なし（出勤・退勤とも空）：50行/.test(t), t); // 日曜 5日 × 10人
  check('3 確認：片方だけ', /打刻が片方だけ：1行（山田 一郎（10\/20））/.test(t), t);
  check('3 確認：整理済み_M に無い人', /整理済み_M に名前が無い：26行（エンジ 部員）/.test(t), t);
  check('3 確認：拠点が空の人（F＝9 の 退職 済子）', /拠点が空：26行（退職 済子）/.test(t), t);
  check('3 確認：在籍の条件は無い', !t.includes('在籍の条件'), t);
  check('3 確認：日付ごとの人数', /10\/11 0人/.test(t) && /10\/12 8人/.test(t), t);
  check('3 確認：実働h の②の行は無し・④の行も無し', /②打刻を使った：なし/.test(t) && !t.includes('④実労働時間が空'), t);
  // 普通の勤務は 9:00〜17:30・休憩 1.00（打刻 7.50h）で実労働 7.00／7.25／7.50 → 7.00・7.25 の日は③（実労働時間のまま）
  check('3 確認：①の数と③の数（207行 ＝ ① 63行・③ 144行）', /実働h の決め方（①実労働時間のまま 63行）：/.test(t) && /③実労働時間が打刻より少ない（実労働時間のまま）：144行/.test(t), t);
  check('3 確認：今の月度でまだ無い日', /JD_202611）でまだデータが無い日（昨日まで）：11\/11〜12\/6（26日）/.test(t), t);
  check('3 確認：拠点の合計（前 0 → 新）', /いなべ：0\.00h（0人） → /.test(t) && /南丹：0\.00h（0人） → /.test(t), t);

  const rows = tabRows(env, 'JD_202610');
  check('3 JD_202610 を作る', !!env.tab('JD_202610'), env.db.getSheets().map((s) => s.name));
  check('3 見出し', JSON.stringify(env.tab('JD_202610').rows()[0]) === JSON.stringify(['日付', '拠点', 'キー', '氏名', '部門', '出勤', '退勤', '実働h', '決め方', '更新日時']), env.tab('JD_202610').rows()[0]);
  check('3 決め方：普通の勤務は①（実労働 7.50）か③（7.00・7.25）', rows.every((r) => (r['決め方'] === '①' && r['実働h'] === 7.5) || (r['決め方'] === '③' && r['実働h'] < 7.5) || r['キー'] === '佐藤次郎'), null);
  check('3 行数（26日 × 8人 − 片方だけ 1）', rows.length === 26 * 8 - 1, rows.length);
  check('3 日付は文字のまま', rows.every((r) => typeof r['日付'] === 'string' && /^2026-1[01]-\d\d$/.test(r['日付'])), rows[0]);
  check('3 日付の順・拠点の順', rows.every((r, i) => i === 0 || rows[i - 1]['日付'] < r['日付'] ||
    (rows[i - 1]['日付'] === r['日付'] && ['いなべ', '群馬', '南丹'].indexOf(rows[i - 1]['拠点']) <= ['いなべ', '群馬', '南丹'].indexOf(r['拠点']))), null);
  const sato = rows.find((r) => r['キー'] === '佐藤次郎' && r['日付'] === '2026-11-02');
  check('3 24時越えの退勤は文字のまま（25:30）', sato && sato['退勤'] === '25:30' && sato['出勤'] === '16:00' && sato['実働h'] === 8.5, sato);
  const yama = rows.find((r) => r['キー'] === '山田一郎' && r['日付'] === '2026-10-12');
  check('3 1行の中身（拠点・部門・氏名は整理済み_M から。キーはそろえた名前）', yama && yama['拠点'] === 'いなべ' && yama['部門'] === '栽培' &&
    yama['氏名'] === '山田 一郎' && yama['出勤'] === '9:00' && yama['退勤'] === '17:30' && yama['実働h'] === 7.0 && yama['更新日時'] === '2026/12/07 09:00', yama);
  check('3 F に関係なく入る（F＝3 の退職予定・F＝2 の新人）', rows.some((r) => r['キー'] === '退職予定子') && rows.filter((r) => r['キー'] === '新人太郎').length === 26, null);
  check('3 同じ名前が2行（F=8 は 0:00・F=1 は時間なし）なら F=1 の行（群馬・事務）', rows.filter((r) => r['キー'] === '重複名前').every((r) => r['拠点'] === '群馬' && r['部門'] === '事務'), null);
  check('3 「（2月以降）」の名前に合わせる（CSV は LY HONG TEST）', rows.filter((r) => r['キー'] === 'LYHONGTEST').length === 26 &&
    rows.find((r) => r['キー'] === 'LYHONGTEST')['氏名'] === 'LY　HONG TEST（2月以降）', null);
  check('3 全角空白の名前もそろう（NGUYEN　VAN TEST）', rows.filter((r) => r['キー'] === 'NGUYENVANTEST').length === 26, null);
  check('3 拠点が空の人・名簿に無い人は入れない', !rows.some((r) => ['退職済子', 'エンジ部員'].includes(r['キー'])), null);

  const pl = periodList(env);
  check('3 期間一覧：A1 のメモを消して見出し', JSON.stringify(pl[0]) === JSON.stringify(['タブ名', '開始日', '終了日', 'gid']), pl);
  check('3 期間一覧：JD_202610 の行（gid は作ったタブ）', pl.length === 2 && pl[1][0] === 'JD_202610' && pl[1][1] === '2026-10-11' &&
    pl[1][2] === '2026-11-10' && pl[1][3] === String(env.tab('JD_202610').getSheetId()), pl);
  check('3 JD_202611 は触らない', env.tab('JD_202611').getLastRow() === 0, null);
  check('3 CSV を「済」へ移す', env.doneFolder().files.includes(f) && !env.csvFolder().files.includes(f), null);
  check('3 Shift_JIS で読む（MS932）', f.charsets[0] === 'MS932', f.charsets);
  const log = env.tab('取込ログ').rows();
  check('3 ログ', log.length === 2 && log[1][1] === '手動' && log[1][2] === 'custom_10月度.csv' && log[1][3] === '2026-10-11〜2026-11-10' &&
    log[1][4] === 207 && /打刻なし（出勤・退勤とも空） 50/.test(log[1][5]) && /拠点が空 26/.test(log[1][5]) && /エンジ 部員/.test(log[1][7]) && /拠点が空：退職 済子/.test(log[1][7]), log);
  check('3 終わりの案内', /取り込みました（1ファイル）/.test(lastAlert(env).text), lastAlert(env).text);
}

// ── 4. 1日分 → 5. 1週間分 → 6. 同じ範囲の出し直し → 7. 月度をまたぐ（同じファイルに続けて）──
{
  const env = makeEnv();
  // 4. 1日分（11/12）：今ある JD_202611（gid 0）を使い、期間一覧に足す
  env.put('day_1112.csv', makeCsv('2026-11-12', '2026-11-12', ALL, normal));
  env.context.adiImport();
  let r11 = tabRows(env, 'JD_202611');
  check('4 1日分：JD_202611（gid 0）に書く', r11.length === 8 && r11.every((r) => r['日付'] === '2026-11-12'), r11.length);
  check('4 F に関係なく入る（新人 F=2・退職予定 F=3）',
    r11.some((r) => r['キー'] === '新人太郎') && r11.some((r) => r['キー'] === '退職予定子'), r11.map((r) => r['キー']));
  let pl = periodList(env);
  check('4 期間一覧に JD_202611・gid 0 を足す', pl.length === 2 && pl[1][0] === 'JD_202611' && pl[1][3] === '0', pl);
  check('4 確認：まだ無い日', /11\/11、11\/13〜12\/6（25日）/.test(confirmAlert(env).text), confirmAlert(env).text);

  // 5. 1週間分（11/13〜11/19）：11/12 はそのまま
  env.put('week_1113.csv', makeCsv('2026-11-13', '2026-11-19', ALL, normal));
  env.context.adiImport();
  r11 = tabRows(env, 'JD_202611');
  check('5 1週間分を足す（11/12 は残る）', r11.length === 8 * 8 && r11.filter((r) => r['日付'] === '2026-11-12').length === 8, r11.length);
  check('5 確認：上書き 7日', /上書きする日数：7日（JD_202611：7日）/.test(confirmAlert(env).text), confirmAlert(env).text);

  // 6. 同じ範囲（11/13〜11/19）の出し直し：鈴木がいなくなり、山田の時間が 6.00 に
  const before12 = JSON.stringify(tabRows(env, 'JD_202611').filter((r) => r['日付'] === '2026-11-12'));
  const people6 = ALL.filter((p) => p.name !== '鈴木 花子');
  env.put('week_1113_redo.csv', makeCsv('2026-11-13', '2026-11-19', people6, (p, d) => (p.name === '山田 一郎' ? { in: '9:00', out: '16:00', hours: '6.00' } : normal(p, d))));
  env.context.adiImport();
  r11 = tabRows(env, 'JD_202611');
  const wk = r11.filter((r) => r['日付'] >= '2026-11-13' && r['日付'] <= '2026-11-19');
  check('6 出し直し：いなくなった人の行が消える', !wk.some((r) => r['キー'] === '鈴木花子') && wk.length === 7 * 7, wk.length);
  check('6 出し直し：時間が変わる', wk.filter((r) => r['キー'] === '山田一郎').every((r) => r['実働h'] === 6), null);
  check('6 範囲の外（11/12）は触らない', JSON.stringify(r11.filter((r) => r['日付'] === '2026-11-12')) === before12, null);
  const t6 = confirmAlert(env).text;
  // いなべ：前＝山田＋鈴木の 7日分、新＝山田 6h×7
  const ina = (7 + 0.25 * 1) + (7 + 0.25 * 2) + 7 + 7.25 + 7.5 + 7 + 7.25; // 11/13〜11/19 の normal の時間
  check('6 確認：拠点の合計 前 → 新（いなべ）', t6.includes('いなべ：' + (ina * 2).toFixed(2) + 'h（2人） → 42.00h（1人）'), t6);

  // 7. 月度をまたぐ（11/8〜11/14）：JD_202610 に 11/8〜11/10、JD_202611 に 11/11〜11/14
  env.put('cross_1108.csv', makeCsv('2026-11-08', '2026-11-14', ALL, (p, d) => ({ in: '8:00', out: '17:00', hours: '8.00' })));
  env.context.adiImport();
  const r10 = tabRows(env, 'JD_202610');
  r11 = tabRows(env, 'JD_202611');
  check('7 JD_202610 を作って 11/8〜11/10 を書く', r10.length === 3 * 8 && r10.every((r) => r['日付'] >= '2026-11-08' && r['日付'] <= '2026-11-10'), r10.length);
  check('7 10月度の分：F に関係なく入る（退職予定・新人）',
    r10.some((r) => r['キー'] === '退職予定子') && r10.some((r) => r['キー'] === '新人太郎'), null);
  check('7 JD_202611：11/11〜11/14 が 8.00h に（新人も入る）',
    r11.filter((r) => r['日付'] >= '2026-11-11' && r['日付'] <= '2026-11-14').every((r) => r['実働h'] === 8) &&
    r11.filter((r) => r['日付'] === '2026-11-11').length === 8 && r11.some((r) => r['日付'] === '2026-11-11' && r['キー'] === '新人太郎'), null);
  check('7 JD_202611：11/15〜11/19 は前の出し直しのまま', r11.filter((r) => r['日付'] === '2026-11-15' && r['キー'] === '山田一郎')[0]['実働h'] === 6, null);
  check('7 JD_202611：鈴木は 11/11〜11/14 だけ（11/12 も上書き・11/15〜は出し直しで消えたまま）', r11.filter((r) => r['キー'] === '鈴木花子').map((r) => r['日付']).join() === '2026-11-11,2026-11-12,2026-11-13,2026-11-14', null);
  check('7 確認：2つのタブに分ける', /上書きする日数：7日（JD_202610：3日、JD_202611：4日）/.test(confirmAlert(env).text), confirmAlert(env).text);
  pl = periodList(env);
  check('7 期間一覧に JD_202610 を足す', pl.length === 3 && pl[2][0] === 'JD_202610', pl);
  check('7 ほかのタブの書式：日付・出勤・退勤は文字', tabRows(env, 'JD_202611').every((r) => typeof r['日付'] === 'string' && typeof r['出勤'] === 'string'), null);
  check('7 全部の CSV を「済」へ', env.csvFolder().files.length === 0 && env.doneFolder().files.length === 4, null);
}

// ── 8. 期間が重なる2つの CSV を一度に（置いた順。名前の順ではない）──
{
  const env = makeEnv();
  env.put('z_older.csv', makeCsv('2026-11-20', '2026-11-26', ALL, () => ({ in: '8:00', out: '17:00', hours: '8.00' })));
  env.put('a_newer.csv', makeCsv('2026-11-24', '2026-11-30', ALL, () => ({ in: '9:00', out: '15:00', hours: '5.00' })));
  env.context.adiImport();
  const r = tabRows(env, 'JD_202611');
  const t = confirmAlert(env).text;
  check('8 確認：置いた順に並ぶ', t.indexOf('1. z_older.csv') >= 0 && t.indexOf('2. a_newer.csv') > t.indexOf('1. z_older.csv'), t);
  check('8 確認：上書きする日数は 11/20〜11/30 の 11日', /上書きする日数：11日（JD_202611：11日）/.test(t), t);
  check('8 11/20〜11/23 は古い方（8h）', r.filter((x) => x['日付'] >= '2026-11-20' && x['日付'] <= '2026-11-23').every((x) => x['実働h'] === 8), null);
  check('8 重なる 11/24〜11/26 は新しい方（5h）', r.filter((x) => x['日付'] >= '2026-11-24').every((x) => x['実働h'] === 5) &&
    r.filter((x) => x['日付'] === '2026-11-24').length === 8, null);
  check('8 行数', r.length === 11 * 8, r.length);
  check('8 確認：拠点の合計（南丹 3人 × 4日 × 8h ＋ 3人 × 7日 × 5h）', t.includes('南丹：0.00h（0人） → 201.00h（3人）'), t);
  const log = env.tab('取込ログ').rows();
  check('8 ログは CSV ごとに1行（置いた順）', log.length === 3 && log[1][2] === 'z_older.csv' && log[2][2] === 'a_newer.csv', log.map((x) => x[2]));
}

// ── 9. キャンセル：何も変えない ──
{
  const env = makeEnv();
  const f = env.put('custom.csv', makeCsv('2026-11-12', '2026-11-12', ALL, normal));
  env.state.answer = 'CANCEL';
  env.context.adiImport();
  check('9 キャンセル：シートを変えない（期間一覧のメモも残る）', env.db.writes === 0 && periodList(env)[0][0] === '日次データ取得用', env.db.writes);
  check('9 キャンセル：CSV はフォルダに残る', env.csvFolder().files.includes(f), null);
  check('9 キャンセル：ログのシートも作らない', !env.tab('取込ログ'), null);
  check('9 キャンセル：案内', /やめました/.test(lastAlert(env).text), lastAlert(env).text);
  check('9 ロックを放す', env.state.lockHeld === false, null);
}

// ── 10. ほかの人が取込中 ──
{
  const env = makeEnv();
  env.put('custom.csv', makeCsv('2026-11-12', '2026-11-12', ALL, normal));
  env.state.lockBusy = true;
  env.context.adiImport();
  check('10 取込中なら止める', /ほかの人が取込中/.test(lastAlert(env).text) && env.db.writes === 0, lastAlert(env).text);
}

// ── 11. 読めない CSV はフォルダに残し、ほかは取込む ──
{
  const env = makeEnv();
  const bad = env.put('bad.csv', '"日付","名前"\r\n"2026/11/12","山田 一郎"\r\n');
  const good = env.put('good.csv', makeCsv('2026-11-12', '2026-11-12', ALL, normal));
  env.context.adiImport();
  check('11 読めない CSV は残す', env.csvFolder().files.includes(bad) && env.doneFolder().files.includes(good), null);
  check('11 確認・案内に理由', /bad\.csv：1行目に見出しがありません：\(年月日\)・姓 名・出勤実時刻・退勤実時刻・実労働時間・休憩時間/.test(confirmAlert(env).text) &&
    /フォルダに残した CSV/.test(lastAlert(env).text), confirmAlert(env).text);
  check('11 ほかは書く', tabRows(env, 'JD_202611').length === 8, null);
  const log = env.tab('取込ログ').rows();
  check('11 ログに「取込まず」', log.some((x) => x[2] === 'bad.csv' && /^取込まず/.test(x[6])), log);
}

// ── 12. CSV が無いとき ──
{
  const env = makeEnv();
  env.context.adiImport();
  check('12 CSV が無い：案内だけ', /まだ取込んでいない CSV がありません/.test(lastAlert(env).text) && env.db.writes === 0, lastAlert(env).text);
}

// ── 13. 自動で取込む（確認画面を出さない）──
{
  const env = makeEnv();
  env.put('auto.csv', makeCsv('2026-12-01', '2026-12-06', ALL, normal));
  const msg = env.context.adiImportAuto();
  check('13 自動：確認画面を出さない', env.alerts.length === 0, env.alerts);
  check('13 自動：書く', tabRows(env, 'JD_202611').length === 6 * 8 && /取り込みました/.test(msg), msg);
  const log = env.tab('取込ログ').rows();
  check('13 自動：ログの「方法」', log[1][1] === '自動', log[1]);
}

// ── 15. 実働h の決め方 ①〜③、④は入れない（10/22 の1日分）──
{
  const env = makeEnv();
  const work = (p, d) => {
    // ② 神宮 勝さんの 10/22 の形：8:00〜18:01・休憩 0.93h・実労働 16.58h → 打刻の 9.09h
    if (p.name === '佐藤 次郎') return { in: '8:00', out: '18:01', hours: '16.58', brk: '0.93' };
    // ① 丸めのずれだけ（打刻 9:01 − 0.97 ＝ 8.05h）
    if (p.name === '山田 一郎') return { in: '8:00', out: '17:01', hours: '8.05', brk: '0.97' };
    // ① 日をまたぐ勤務（22:00〜6:00・休憩 1.00 ＝ 7.00h）
    if (p.name === '鈴木 花子') return { in: '22:00', out: '6:00', hours: '7.00', brk: '1.00' };
    // ③ 実労働時間が 1.00h 少ない（打刻 9.00h・実労働 8.00h）
    if (p.name === 'NGUYEN VAN TEST') return { in: '8:00', out: '18:00', hours: '8.00', brk: '1.00' };
    // ④ LY HONG KHANH さんの 10/16 の形：7:38〜17:39・休憩なし・実労働が空 → 入れない
    if (p.name === 'LY HONG TEST') return { in: '7:38', out: '17:39', hours: '', brk: '' };
    // ① 休憩時間が空（0 とみなす）：9:00〜17:00・実労働 8.00
    if (p.name === '重複 名前') return { in: '9:00', out: '17:00', hours: '8.00', brk: '' };
    return normal(p, d); // 退職 予定子・新人 太郎：9:00〜17:30・休憩 1.00・実労働 7.25 → ③
  };
  env.put('day_1022.csv', makeCsv('2026-10-22', '2026-10-22', ALL, work));
  env.context.adiImport();
  const r = tabRows(env, 'JD_202610');
  const h = (k) => (r.find((x) => x['キー'] === k) || {})['実働h'];
  const kd = (k) => (r.find((x) => x['キー'] === k) || {})['決め方'];
  check('15 ② 実労働時間が多い：16.58h → 打刻の 9.09h（10:01 − 0.93h）', h('佐藤次郎') === 9.09, r);
  check('15 ① 丸めのずれ（8:00〜17:01・休憩 0.97・実労働 8.05）は実労働時間', h('山田一郎') === 8.05, r);
  check('15 ① 日をまたぐ勤務（22:00〜6:00・休憩 1.00・実労働 7.00）は実労働時間', h('鈴木花子') === 7, r);
  check('15 ③ 実労働時間が 1.00h 少ない（打刻 9.00h）は実労働時間の 8.00h', h('NGUYENVANTEST') === 8, r);
  check('15 ④ 実労働時間が空（7:38〜17:39・休憩なし）は入れない', !r.some((x) => x['キー'] === 'LYHONGTEST') && r.length === 7, r);
  check('15 決め方の列：①（丸め・日またぎ・休憩が空）', kd('山田一郎') === '①' && kd('鈴木花子') === '①' && kd('重複名前') === '①', r);
  check('15 決め方の列：②', kd('佐藤次郎') === '②', r);
  check('15 決め方の列：③', kd('NGUYENVANTEST') === '③' && kd('退職予定子') === '③' && kd('新人太郎') === '③', r);
  const raw = env.tab('JD_202610').rows();
  check('15 決め方の列は実働h の右・更新日時の左', raw[0].indexOf('決め方') === raw[0].indexOf('実働h') + 1 && raw[0].indexOf('更新日時') === raw[0].indexOf('決め方') + 1, raw[0]);
  check('15 ① 休憩時間が空（9:00〜17:00・実労働 8.00）は 0 とみなして実労働時間', h('重複名前') === 8, r);
  check('15 ③ 普通の勤務（打刻 7.50h・実労働 7.25）は実労働時間', h('退職予定子') === 7.25, r);
  const t = confirmAlert(env).text;
  check('15 確認画面：①の数', t.includes('実働h の決め方（①実労働時間のまま 3行）：'), t);
  check('15 確認画面：②の行（人・日付・実労働時間・使った時間）', t.includes('　②打刻を使った：1行\n　　佐藤 次郎 10/22 実労働 16.58h → 9.09h'), t);
  check('15 確認画面：④は入れなかった行に人・日付', t.includes('　④実労働時間が空：1行（LY HONG TEST（10/22））') && !t.includes('打刻を使った：なし'), t);
  check('15 確認画面：③は数だけ', t.includes('　③実労働時間が打刻より少ない（実労働時間のまま）：3行') && !t.includes('NGUYEN　VAN TEST 10/22'), t);
  check('15 確認画面の拠点の合計も①〜③で決めた後（群馬：佐藤 9.09＋退職予定 7.25＋重複 8.00）', t.includes('群馬：0.00h（0人） → 24.34h（3人）'), t);
  check('15 確認画面の拠点の合計（南丹：NGUYEN 8.00＋新人 7.25。④の LY は入れない）', t.includes('南丹：0.00h（0人） → 15.25h（2人）'), t);
  const log = env.tab('取込ログ').rows();
  check('15 ログに「実働h の決め方」', log[0][8] === '実働h の決め方（②の行・③の数）' &&
    log[1][8] === '②打刻を使った 1行（佐藤 次郎 10/22 実労働 16.58h → 9.09h）／③実労働時間が打刻より少ない（実労働時間のまま） 3行', log);
  check('15 ログの「入れなかった行」「入れなかった名前」に④', /④実労働時間が空 1/.test(log[1][5]) && log[1][7].includes('④実労働時間が空：LY HONG TEST（10/22）'), log[1]);
  const c = env.context;
  const w = (...a) => { const x = c.adiWorkHours_(...a); return x.kind + ':' + x.hours; };
  check('15 部品：① 差がちょうど 3分（0.05h）は実労働時間', w('9.05', '8:00', '18:00', '1.00') === '1:9.05' && w('8.95', '8:00', '18:00', '1.00') === '1:8.95', null);
  check('15 部品：② 3分を超えて多い（0.06h）は打刻', w('9.06', '8:00', '18:00', '1.00') === '2:9', null);
  check('15 部品：③ 3分を超えて少ない（−0.06h）は実労働時間', w('8.94', '8:00', '18:00', '1.00') === '3:8.94', null);
  check('15 部品：② 日をまたぐ（22:00〜7:00・休憩 1.00・実労働 9.00）は打刻の 8.00h', w('9.00', '22:00', '7:00', '1.00') === '2:8', null);
  check('15 部品：④ 実労働時間が空（休憩も空）は入れない印', w('', '7:38', '17:39', '') === '4:null' && c.adiWorkHours_('', '7:38', '17:39', '').raw === null, null);
  check('15 部品：時刻が読めないときは実労働時間のまま', w('5.00', 'x', '17:00', '') === '1:5', null);
}

// ── 14. 部品 ──
{
  const c = makeEnv().context;
  check('14 月度：11/10 は前の月度、11/11 から次', c.adiPeriodOf_('2026-11-10') === '202610' && c.adiPeriodOf_('2026-11-11') === '202611' &&
    c.adiPeriodOf_('2027-01-05') === '202612' && c.adiPeriodOf_('2026-01-10') === '202512', null);
  check('14 月度の範囲（年またぎ）', JSON.stringify(c.adiPeriodRange_('202612')) === JSON.stringify({ start: '2026-12-11', end: '2027-01-10' }), c.adiPeriodRange_('202612'));
  check('14 範囲にかかる月度', JSON.stringify(c.adiPeriodsInRange_('2026-10-30', '2027-01-11')) === JSON.stringify(['202610', '202611', '202612', '202701']), null);
  check('14 名前のそろえ方（検証ツールと同じ）', c.adiNormalizeName_('ＬＹ　hong khanh（1月まで）') === 'LYHONGKHANH' && c.adiNormalizeName_('林 さとみ') === c.adiNormalizeName_('林さとみ'), null);
  const t = c.adiParseCsvText_('"a","b,c","d""e"\r\n"1","",""\r\n\r\n');
  check('14 CSV の "…" の中のカンマ・""', JSON.stringify(t) === JSON.stringify([['a', 'b,c', 'd"e'], ['1', '', '']]), t);
  check('14 実労働時間（10進数）', c.adiHours_('5.12') === 5.12 && c.adiHours_('') === 0 && c.adiHours_('7:30') === 7.5, null);
  check('14 日付の書き方', c.adiDateKey_('2026/1/5') === '2026-01-05' && c.adiDateKey_('xx') === '', null);
}

console.log(`${ok} OK / ${ng} NG`);
process.exit(ng ? 1 : 0);
