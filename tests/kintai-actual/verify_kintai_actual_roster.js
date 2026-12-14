// gas/kintai-actual/live/コード.js（DB共有_勤怠実績_データ の取込 GAS。clasp で取り込んだもの）の
// 名簿（ファーム勤務時間「整理済み_M」）との照らし合わせの検証。純粋な関数だけを Node で動かす
// 実行：node tests/kintai-actual/verify_kintai_actual_roster.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let ok = 0;
let ng = 0;
function check(label, cond, detail) {
  if (cond) { ok++; } else { ng++; console.log('NG: ' + label + (detail !== undefined ? '　→ ' + JSON.stringify(detail) : '')); }
}

// ── GAS を読み込む（シート・Drive は使わない関数だけを呼ぶ）──
const context = { console };
vm.createContext(context);
const code = fs.readFileSync(path.join(__dirname, '..', '..', 'gas', 'kintai-actual', 'live', 'コード.js'), 'utf8');
vm.runInContext(code, context);
const c = context;
// 日付の値は GAS 側と同じ Date で作る（vm の中と外では Date が別物のため）
const CDate = vm.runInContext("Date", context);

// ── 整理済み_M の形（2026-12-14 に読んだ実際の形）──
// 1行目：「〇/10締め」の印（書き方がばらばら：「10/10 締め」「11/10締め」）
// 2行目：月度の始まりの年月（getValues では日付の値のことも、文字のこともある）
// 3行目：見出し（（空）・F・雇用区分・拠点・PRJ・部門・社員番号・名前・入退社年月、月ごとに 総勤務時間・有給取得時間・実質勤務時間）
// 最後に「この3列をコピーする」見本の組（2行目に年月が無い）
// GAS は getDisplayValues（表示の文字）で読む：時間は「102:48」、使っていない古い行（F＝8 など）の月は「0:00」、空は ''
const dur = (h, m) => h + ':' + String(m || 0).padStart(2, '0');
const HEAD = ['', 'F', '雇用区分', '拠点', 'PRJ', '部門', '社員番号', '名前', '入退社年月',
  '総勤務時間', '有給取得時間', '実質勤務時間',   // 2026/09（10/10 締め）J〜L
  '総勤務時間', '有給取得時間', '実質勤務時間',   // 2026/10（11/10 締め）M〜O
  '',                                             // 空の列
  '総勤務時間', '有給取得時間', '実質勤務時間'];  // 見本の組（年月なし）
const ROW1 = ['0：ファイルなし', '', '', '', '', '', '', '', '', '10/10 締め', '', '', '11/10締め', '', '', '', '← に3列追加', 'ここに締め日を入力する', ''];
const ROW2 = ['', '1：在職中、2：入社予定、3：退職/異動予定、8：他所属、9：退職', '', '', '', '', '', '', '',
  '2026/09', '', '', '2026/10', '', '', '', '', 'この3列をコピーする', ''];
// 1人分の行：sep＝2026/09 の実質、oct＝2026/10 の実質、tpl＝見本の組の実質（'' は空）
function m(flag, site, dept, name, opt = {}) {
  const row = ['', flag, 'パート', site, site, dept, '', name, opt.ym || ''];
  row.push(opt.sep ? dur(150) : '', '', opt.sep ? dur(150) : '');
  row.push(opt.oct !== undefined ? opt.oct : '', '', opt.oct !== undefined ? opt.oct : '');
  row.push('');
  row.push('', '', opt.tpl ? dur(10) : '');
  return row;
}
const M_ROWS = [
  ROW1, ROW2, HEAD,
  m('1', 'いなべ', '栽培', '普通 太郎', { sep: true, oct: dur(160) }),
  // F＝9（退職）でも数える：山本 真之祐さん・多湖 三香子さんの形
  m('9', 'いなべ', '栽培', '山本 テスト', { ym: '2026/10', oct: dur(102, 48) }),
  m('9', '南丹', '出荷', '多湖 テスト', { ym: '2026/10' }),
  // 同じ名前：寺阪 健司さんの形（F＝9 の行に 2026/10 の時間、F＝1 の行は 2026/11 入社で時間なし）
  m('9', '南丹', '配送', '寺阪 テスト', { ym: '2026/10', oct: dur(199, 32) }),
  m('1', '南丹', '出荷', '寺阪 テスト', { ym: '2026/11' }),
  // 同じ名前：上の F＝1 の行に時間が無く、下の F＝8 の行に時間がある → その月度は F＝8 の行（①）
  m('1', '群馬', '栽培', '先頭 一', {}),
  m('8', '群馬', '出荷', '先頭 一', { oct: dur(80) }),
  // 同じ名前：F＝8 が2行、どちらも時間なし → 上の行（③）
  m('8', '群馬', '栽培', '両方 八', {}),
  m('8', '南丹', '出荷', '両方 八', {}),
  // 同じ名前：児玉 学さんの形（F＝8 群馬、F＝1 拠点が空・時間あり）→ 拠点が空の行が選ばれて入らない
  m('8', '群馬', '栽培', '児玉 テスト', {}),
  m('1', '', '事務', '児玉 テスト', { oct: dur(192, 45) }),
  // 拠点が空（技能実習生の行の形。全角空白入りの名前）
  m('1', '', '', 'PHAM　QUOC TEST', { oct: dur(160) }),
  // 同じ名前：時間が「見本の組」にだけある行は①にしない → 上の行（③）
  m('8', '群馬', '栽培', '見本 列', {}),
  m('8', '南丹', '出荷', '見本 列', { tpl: true }),
  // 石垣 理絵さんの形：上の F＝8 の行は「0:00」、下の F＝1 の行に時間 → 0:00 は「入っていない」ので F＝1 の行（①）
  m('8', 'いなべ', '出荷', 'ゼロ 時間', { oct: dur(0), sep: true }),
  m('1', 'いなべ', '栽培', 'ゼロ 時間', { oct: dur(206, 7) }),
  // 両方とも 0:00 → ② F＝1 の行
  m('8', '南丹', '出荷', 'ゼロ 両方', { oct: dur(0) }),
  m('1', '群馬', '栽培', 'ゼロ 両方', { oct: dur(0) }),
];

// ── 1. 整理済み_M を読む ──
const staff = c.adiParseStaff_(M_ROWS);
check('1 見出しを読める', !staff.error, staff.error);
check('1 月の列：2行目の年月。見本の組は使わない', JSON.stringify(staff.months) === JSON.stringify(['202609', '202610']), staff.months);
check('1 名前の無い行は読まない・全部の行', staff.rows.length === M_ROWS.length - 3, staff.rows.length);
const yama = staff.rows.find((r) => r.name === '山本 テスト');
check('1 実質勤務時間に時間が入っている月', yama.hours['202610'] === true && !yama.hours['202609'], yama.hours);
check('1 見出しが無いときは止める', /見出しがありません：名前/.test(c.adiParseStaff_([ROW1, ROW2, HEAD.map((h) => (h === '名前' ? '氏名' : h))]).error || ''), null);
check('1 年月の読み方', c.adiYmKey_('2026/10') === '202610' && c.adiYmKey_(new CDate(2026, 0, 1)) === '202601' &&
  c.adiYmKey_('2026年3月') === '202603' && c.adiYmKey_('') === '' && c.adiYmKey_('ここに') === '', null);

// ── 2. 同じ名前の行の選び方（月度ごと）──
const pick = (key, name) => c.adiStaffMap_(staff, key).map[c.adiNormalizeName_(name)];
check('2 F＝9 でも数える（時間あり）', pick('202610', '山本 テスト').flag === '9', pick('202610', '山本 テスト'));
check('2 F＝9 でも数える（時間なし・1行だけ）', pick('202610', '多湖 テスト').site === '南丹' && pick('202611', '多湖 テスト').flag === '9', null);
check('2 ① その月度に時間がある行（寺阪の形：2026/10 は F＝9 の配送）', pick('202610', '寺阪 テスト').dept === '配送', pick('202610', '寺阪 テスト'));
check('2 ② 時間で決まらなければ F が 1・2・3 の行（寺阪の形：2026/11 は F＝1 の出荷）', pick('202611', '寺阪 テスト').dept === '出荷', pick('202611', '寺阪 テスト'));
check('2 ① は F より先（F＝1 より、時間のある F＝8）', pick('202610', '先頭 一').flag === '8' && pick('202610', '先頭 一').dept === '出荷', pick('202610', '先頭 一'));
check('2 ② 時間の無い月度は F＝1', pick('202609', '先頭 一').flag === '1', pick('202609', '先頭 一'));
check('2 ③ どちらも F＝8・時間なし → 上の行', pick('202610', '両方 八').site === '群馬', pick('202610', '両方 八'));
check('2 見本の組の値は①に使わない → 上の行', pick('202610', '見本 列').site === '群馬', pick('202610', '見本 列'));
check('2 0:00 は「入っていない」（上の F＝8 の 0:00 より、下の時間のある F＝1）', pick('202610', 'ゼロ 時間').dept === '栽培', pick('202610', 'ゼロ 時間'));
check('2 ① 別の月度は、その月度に時間のある行（2026/09 は F＝8 の行）', pick('202609', 'ゼロ 時間').dept === '出荷', pick('202609', 'ゼロ 時間'));
check('2 両方 0:00 → ② F＝1 の行', pick('202610', 'ゼロ 両方').site === '群馬', pick('202610', 'ゼロ 両方'));
check('2 時間の読み方', c.adiStaffHasHours_('199:32') && c.adiStaffHasHours_('0:30') && !c.adiStaffHasHours_('0:00') && !c.adiStaffHasHours_('') &&
  !c.adiStaffHasHours_('0:00:00') && c.adiStaffHasHours_(0.5) && !c.adiStaffHasHours_(0), null);
check('2 名前のそろえ方（全角空白）', pick('202610', 'PHAM QUOC TEST') && pick('202610', 'PHAM QUOC TEST').name === 'PHAM　QUOC TEST', null);

// ── 3. CSV の行から入れる行を決める ──
// 見本（10月度）と同じ見出し・並び。全部の値を "…" で囲む
const CSV_HEAD = ['(年月日)', '姓 名', '所属グループ名', '打刻場所', '退勤実時刻', '出勤実時刻', '実労働時間', '所定内労働時間', '所定外労働時間', '休憩時間'];
function csv(lines) {
  const q = (v) => '"' + String(v).replace(/"/g, '""') + '"';
  return [CSV_HEAD].concat(lines.map(([d, n, w]) => (w
    ? [d, n, 'テンフィールズファーム', '', w.out, w.in, w.hours, '', '', w.brk == null ? '1.00' : w.brk]
    : [d, n, 'テンフィールズファーム', '', '', '', '', '', '', '']))).map((r) => r.map(q).join(',')).join('\r\n') + '\r\n';
}
const W = { in: '9:00', out: '18:00', hours: '8.00' };
const NAMES = ['普通 太郎', '山本 テスト', '多湖 テスト', '寺阪 テスト', '先頭 一', '両方 八', '児玉 テスト', 'PHAM QUOC TEST', '居ない 人'];
const lines = [];
['2026/11/10', '2026/11/11'].forEach((d) => NAMES.forEach((n) => lines.push([d, n, W])));
// 今日（12/14）：打刻が途中の行（出勤だけ）・打刻のある行・打刻の無い行 → どれも「今日の分は入れない」
lines.push(['2026/12/14', '普通 太郎', { in: '9:00', out: '', hours: '' }]);
lines.push(['2026/12/14', '山本 テスト', W]);
lines.push(['2026/12/14', '多湖 テスト', null]);
// 昨日（12/13）は入る
lines.push(['2026/12/13', '普通 太郎', W]);
const TODAY = '2026-12-14';
const p = c.adiParseCsvFile_(csv(lines), c.adiParseStaff_(M_ROWS), '2026/12/14 09:00', TODAY);
check('3 読める', !p.error, p.error);
const got = (d, n) => p.rows.find((r) => r.date === d && r.key === c.adiNormalizeName_(n));
check('3 F＝9 の人が入る（山本・多湖）', got('2026-11-10', '山本 テスト') && got('2026-11-10', '多湖 テスト') && got('2026-11-11', '山本 テスト'), null);
check('3 拠点・部門・氏名は整理済み_M の選んだ行', got('2026-11-10', '寺阪 テスト').dept === '配送' && got('2026-11-11', '寺阪 テスト').dept === '出荷' &&
  got('2026-11-10', '先頭 一').dept === '出荷' && got('2026-11-11', '先頭 一').dept === '栽培' && got('2026-11-10', 'PHAM QUOC TEST') === undefined, null);
check('3 氏名は整理済み_M の書き方', got('2026-11-10', '山本 テスト').name === '山本 テスト', null);
check('3 拠点が空の人は入らない（児玉の形・技能実習生の形）', !got('2026-11-10', '児玉 テスト') && !got('2026-11-11', '児玉 テスト') && !got('2026-11-10', 'PHAM QUOC TEST'), null);
check('3 拠点が空：4行（名前）', p.skipped.noSite === 4 && JSON.stringify(p.skippedNames.noSite) === JSON.stringify(['児玉 テスト', 'PHAM　QUOC TEST']), [p.skipped.noSite, p.skippedNames.noSite]);
check('3 整理済み_M に名前が無い：2行', p.skipped.noName === 2 && JSON.stringify(p.skippedNames.noName) === JSON.stringify(['居ない 人']), p.skipped);
check('3 今日の行は入らない（打刻の有無にかかわらず）：3行', p.skipped.today === 3 && !p.rows.some((r) => r.date === TODAY), p.skipped);
check('3 今日の行は「打刻なし」「打刻が片方だけ」に数えない', p.skipped.noPunch === 0 && p.skipped.halfPunch === 0, p.skipped);
check('3 昨日の行は入る', !!got('2026-12-13', '普通 太郎'), null);
check('3 入る行の数（2日 × 9人 − 拠点が空 4 − 名前なし 2 ＋ 昨日 1）', p.rows.length === 13, p.rows.length);
check('3 日付の範囲は CSV の全部の日（今日も含む）', p.from === '2026-11-10' && p.to === TODAY, [p.from, p.to]);
check('3 理由に「在籍の条件」は無い', p.skipped.notCounted === undefined, p.skipped);

// 実働h の決め方・④は変えない
const p2 = c.adiParseCsvFile_(csv([
  ['2026/11/10', '普通 太郎', { in: '8:00', out: '18:01', hours: '16.58', brk: '0.93' }], // ②
  ['2026/11/10', '山本 テスト', { in: '7:38', out: '17:39', hours: '', brk: '' }],        // ④
  ['2026/11/10', '多湖 テスト', { in: '9:00', out: '', hours: '' }],                      // 打刻が片方だけ
  ['2026/11/10', '寺阪 テスト', null],                                                    // 打刻なし
]), c.adiParseStaff_(M_ROWS), 's', TODAY);
check('3 ほかの決まりは今のまま（②・④・片方だけ・打刻なし）', p2.rows.length === 1 && p2.rows[0].hours === 9.09 && p2.rows[0].kind === '②' &&
  p2.skipped.emptyHours === 1 && p2.skipped.halfPunch === 1 && p2.skipped.noPunch === 1, [p2.rows, p2.skipped]);

// ── 4. 確認画面とログの文 ──
const tabs = {};
['202610', '202611', '202612'].forEach((k) => { tabs[k] = { rows: [] }; });
const plan = c.adiMakePlan_([p], tabs, TODAY);
plan.broken = [];
const t = c.adiPlanText_(plan, TODAY);
check('4 確認画面：今日の分は入れない（数だけ）', t.includes('　今日の分は入れない：3行\n'), t);
check('4 確認画面：拠点が空（数と名前）', t.includes('　拠点が空：4行（児玉 テスト、PHAM　QUOC TEST）'), t);
check('4 確認画面：整理済み_M に名前が無い', t.includes('　整理済み_M に名前が無い：2行（居ない 人）'), t);
check('4 確認画面：在籍の条件は出ない', !t.includes('在籍の条件'), t);
const logRows = [];
const logSheet = {
  getLastRow: () => logRows.length,
  setFrozenRows: () => {},
  getRange: (r) => ({ setNumberFormat() { return this; }, setValues: (v) => { v.forEach((x, i) => { logRows[r - 1 + i] = x; }); } }),
};
c.adiWriteLog_({ getSheetByName: () => logSheet, insertSheet: () => logSheet }, '2026/12/14 09:00', '手動', [Object.assign({ name: 'a.csv' }, p)], []);
check('4 ログ：入れなかった行に「今日の分は入れない」「拠点が空」', /今日の分は入れない 3/.test(logRows[0][5]) && /拠点が空 4/.test(logRows[0][5]), logRows[0]);
check('4 ログ：入れなかった名前に「拠点が空」の名前（今日の分は名前なし）', logRows[0][7].includes('拠点が空：児玉 テスト、PHAM　QUOC TEST') && !logRows[0][7].includes('今日'), logRows[0]);

console.log(`${ok} OK / ${ng} NG`);
process.exit(ng ? 1 : 0);
