/**
 * DB共有_勤怠実績_データ：勤怠システムの日別 CSV を取り込む（メニュー「🔴勤怠実績」＞「取込」）
 *
 * 置き場所：スプレッドシート「DB共有_勤怠実績_データ」に付ける GAS（コンテナバインド）。
 * リポジトリの gas/ に置いても本番には反映されない。Apps Script エディタに貼って保存すること。
 * 時刻で自動に動く仕掛け（トリガー）はこのコードでは作らない（adiImportAuto を後でトリガーに登録できる）。
 *
 * ── 読む元 ────────────────────────────────────────────────
 * このファイルと同じフォルダの「勤怠CSV」フォルダに置いた CSV（勤怠システムの日別データ。Shift_JIS）。
 *   見出し：(年月日)・姓 名・所属グループ名・打刻場所・退勤実時刻・出勤実時刻・実労働時間・所定内労働時間・所定外労働時間・休憩時間
 *   1人1日1行。実労働時間は10進数の時間（5.12＝5時間7分）。列は見出しの名前で探す（列の位置は使わない）
 *   使うのは (年月日)・姓 名・出勤実時刻・退勤実時刻・実労働時間・休憩時間 だけ（所属グループ名・所定内外は使わない）
 *   休憩時間は、実働h の決め方（下の「取込の決まり」）の「打刻から計算した時間」にだけ使う
 * 名簿：ファーム勤務時間 の「整理済み_M」（gid ADI_STAFF_SHEET_GID。3行目が見出し、4行目から）。
 *   勤務時間ダッシュボード（dashboard/work-hours.html の buildDataset）と同じ名簿で照らし合わせる。
 *   使う列：F・拠点・部門・名前と、月ごとの「実質勤務時間」の列
 *     月の列は 1行目「〇/10締め」・2行目「YYYY/MM」（月度の始まりの年月）・3行目「総勤務時間・有給取得時間・実質勤務時間」の
 *     3列ずつ。2行目の YYYY/MM が 2026/10 の組の実質勤務時間 ＝ JD_202610（2026/10/11〜11/10）の月度の列
 *   名前は adiNormalizeName_ でそろえて照らし合わせる（（ 以降を消す・全角英数字を半角・空白を消す・大文字）
 *   F（在籍の印）では落とさない。名前が一致した人は F が 8・9 でも数える
 *   同じ名前の行が何行もあるときは、日付ごとに次の順で1行に決める
 *     ① その日の月度の列（実質勤務時間）に時間が入っている行（0:00・空は「入っていない」。ダッシュボードの parseDuration と同じ）
 *     ② それでも決まらなければ、F が 1・2・3 の行
 *     ③ それでも決まらなければ、上の行
 *   拠点・部門・氏名は「整理済み_M」の拠点・部門・名前を使う（所属グループ名では決めない）
 *
 * ── 書き込み先 ──────────────────────────────────────────────
 * 「勤怠実績」タブ（gid ADI_PERIOD_LIST_GID）＝実績用の期間一覧。見出し：タブ名・開始日・終了日・gid
 * JD_YYYYMM タブ（月度ごと。YYYYMM は月度の始まりの年月。JD_202610 ＝ 2026/10/11〜11/10）
 *   見出し：日付・拠点・キー・氏名・部門・出勤・退勤・実働h・決め方・更新日時。日付の順に並べる
 *   決め方：実働h を決めたパターン（①・②・③。下の「取込の決まり」）
 *   タブは期間一覧の gid で探す（名前では探さない）。無い月度のタブは作って期間一覧に1行足す
 *
 * ── 集計のファイル（画面から読む用）──────────────────────────────────
 * DB共有_勤怠実績_集計（ADI_SUMMARY_SS_ID。リンクを知っている全員が閲覧できる）の「日別集計」タブ（無ければ作る。空の「シート1」は消す）
 *   見出し：日付・拠点・部門・実働h合計・人数・更新日時。1行＝1日・1拠点・1部門。直近工数計画ダッシュボードが読む
 *   実働h合計：その日・拠点・部門の実働h の合計（小数2けた）。人数：実働h が 0 より大きい人（キー）の数
 *   名前・キー・出勤・退勤の時刻は書かない（このファイル DB共有_勤怠実績_データ は非公開のまま）
 *   期間一覧にあるすべての JD_ タブから作り、毎回まるごと書き直す。日付 → 拠点（いなべ・群馬・南丹・その他）→ 部門の順。日付は文字（YYYY-MM-DD）
 *   取込で JD_ タブを書き終えたあとに書き直す。メニュー「集計だけ作り直す」でも書き直せる（CSV が無くてもよい）
 *   集計のファイルが開けないときも JD_ タブの書き込みは済ませ、確認画面とログにその旨を出す
 *
 * ── 取込の決まり ─────────────────────────────────────────────
 * ・CSV に入っている日付の範囲（いちばん早い日〜いちばん遅い日）をまるごと上書きする。
 *   その範囲の日の行をいったん全部消してから CSV の行を書く。範囲の外の日の行は触らない
 * ・CSV が何個あっても、置いた順（作成日時の古い順）に取り込み、最後に取り込んだものが正になる
 * ・取込を動かした日（今日）の日付の行は入れない（その日は打刻が途中のため）。「今日の分は入れない」として数を出す
 * ・出勤実時刻・退勤実時刻のどちらかが空の行は入れない（実労働時間が入っていても入れない）
 * ・打刻はあるのに実労働時間が空の行（④）も入れない。勤怠システムで後から取り消される（「なかったこと」になる）
 *   イレギュラーな日のため。直されて実労働時間が入れば、CSV を置き直したときに①〜③で入る
 * ・実働h は次のパターンで決め、JD_ タブの「決め方」の列に ①〜③ を書く。打刻から計算した時間＝退勤 − 出勤 − 休憩時間
 *   （休憩時間が空なら 0。退勤が出勤より前の時刻なら日をまたいだとみなす）。3分＝ADI_HOURS_TOLERANCE_H
 *     ① 実労働時間と打刻から計算した時間の差が 3分以内 → 実労働時間（丸めのずれだけ）
 *     ② 実労働時間が 3分を超えて多い → 打刻から計算した時間（時間調整休・時間有休が足されている日。
 *        例：8:00〜18:01・休憩 0.93h なのに実労働 16.58h → 9.09h）
 *     ③ 実労働時間が 3分を超えて少ない → 実労働時間（システムで自動の休憩や認めていない残業を除いた時間のため）
 *     ④ 打刻はあるのに実労働時間が空 → 入れない（上）。確認画面とログの「入れなかった行」に人・日付を出す
 *   確認画面とログに、②の行（人・日付・実労働時間・使った時間）と①・③の数を出す。
 *   検証ツールの実質勤務時間（L列＝J−K）とは、②の分だけ違うことがある
 * ・整理済み_M に名前が無い人の行は入れない
 * ・名前は一致したが、選んだ行の拠点が空の人の行は入れない（「拠点が空」として数と名前を出す。ダッシュボードも拠点が空の行は使わない）
 * ・月度をまたぐ範囲は、それぞれの JD_ タブに分けて上書きする
 * ・取り込んだ CSV は「勤怠CSV」の中の「済」フォルダに移す。結果は「取込ログ」タブに残す
 * ────────────────────────────────────────────────────────
 */

// ── 設定 ────────────────────────────────────────────────
const ADI_PERIOD_LIST_GID = 1128608268;          // 「勤怠実績」タブ（期間一覧）
const ADI_PERIOD_LIST_HEADS = ['タブ名', '開始日', '終了日', 'gid'];
const ADI_TAB_PREFIX = 'JD_';
const ADI_TAB_HEADS = ['日付', '拠点', 'キー', '氏名', '部門', '出勤', '退勤', '実働h', '決め方', '更新日時'];
const ADI_TEXT_HEADS = ['日付', '出勤', '退勤', '更新日時']; // 文字として書く列（日付・時刻に変えられないように）
const ADI_SITE_ORDER = ['いなべ', '群馬', '南丹'];
const ADI_LOG_SHEET_NAME = '取込ログ';

// 集計のファイル（DB共有_勤怠実績_集計。リンクを知っている全員が閲覧できる。名前・時刻は書かない）
const ADI_SUMMARY_SS_ID = '1X9s713D7PPSKTt1a9C1ZrRuaW9gGGXrkkLnJhWIS5nM';
const ADI_SUMMARY_SHEET_NAME = '日別集計';
const ADI_SUMMARY_BLANK_SHEET_NAME = 'シート1';     // 作ったときからある空のタブ（空なら消す）
const ADI_SUMMARY_HEADS = ['日付', '拠点', '部門', '実働h合計', '人数', '更新日時'];

const ADI_CSV_FOLDER_NAME = '勤怠CSV';
const ADI_DONE_FOLDER_NAME = '済';
const ADI_CSV_CHARSETS = ['MS932', 'Shift_JIS'];   // 先の文字コードから試す（MS932＝Windows の Shift_JIS）
const ADI_CSV_HEADS = { date: '(年月日)', name: '姓 名', inTime: '出勤実時刻', outTime: '退勤実時刻', hours: '実労働時間', breakTime: '休憩時間' };
const ADI_HOURS_TOLERANCE_H = 0.05;              // 実労働時間と「退勤 − 出勤 − 休憩」の差がこれ（3分）以内なら同じとみなす（実働h の決め方 ①〜③）
const ADI_HOURS_KIND_MARKS = { 1: '①', 2: '②', 3: '③' }; // JD_ タブの「決め方」の列に書く値
const ADI_HOURS_KIND_LABELS = {                  // 実働h の決め方（確認画面・ログ）
  2: '②打刻を使った',
  3: '③実労働時間が打刻より少ない（実労働時間のまま）',
};
const ADI_HOURS_LIST_MAX = 20;                   // 確認画面に名前を出す②の行の数（それより多いと「ほか N行」）

// 名簿（ファーム勤務時間「整理済み_M」。勤務時間ダッシュボードと同じ）
const ADI_STAFF_SS_ID = '1LtYb1feXR6jtIEfxaADLiTEWpPabKJDDlwoS1V-yuG0';
const ADI_STAFF_SHEET_GID = 1944296458;
const ADI_STAFF_SHEET_NAME = '整理済み_M';          // 案内の文に使う名前（シートは gid で探す）
const ADI_STAFF_HEADER_ROW = 3;                      // 見出しの行（1行目「〇/10締め」・2行目「YYYY/MM」は月の列の印）
const ADI_STAFF_MONTH_ROW = 2;                       // 月の列の YYYY/MM（月度の始まりの年月）がある行
const ADI_STAFF_HEADS = { flag: 'F', site: '拠点', dept: '部門', name: '名前' };
const ADI_STAFF_HOURS_HEAD = '実質勤務時間';          // 月ごとの列のうち、同じ名前の行を選ぶのに使う列
const ADI_STAFF_ACTIVE_FLAGS = ['1', '2', '3'];      // 同じ名前の行を選ぶとき、①で決まらなければこの F の行

const ADI_REASONS = {
  noPunch: '打刻なし（出勤・退勤とも空）',
  halfPunch: '打刻が片方だけ',
  emptyHours: '④実労働時間が空',
  badDate: '日付が読めない',
  today: '今日の分は入れない',
  noName: '整理済み_M に名前が無い',
  noSite: '拠点が空',
};

/** ファイルを開いたときに「🔴勤怠実績」メニューを出す */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('🔴勤怠実績')
    .addItem('取込', 'adiImport')
    .addItem('集計だけ作り直す', 'adiRebuildSummary')
    .addToUi();
}

/** 今の日時（テストで差し替えるため1か所にまとめる） */
function adiNow_() { return new Date(); }

// ════════════════════════════════════════════════════════════
// 入口
// ════════════════════════════════════════════════════════════

/** メニュー「取込」：確認画面を出してから書き込む */
function adiImport() {
  const ui = SpreadsheetApp.getUi();
  const res = adiRun_('手動', function (text) {
    return ui.alert('勤怠実績の取込（確認）', text + '\n\nOK で書き込みます。', ui.ButtonSet.OK_CANCEL) === ui.Button.OK;
  });
  ui.alert('勤怠実績の取込', res.message, ui.ButtonSet.OK);
}

/** 自動で取込む（確認画面を出さない）。時刻のトリガーに登録して使う。結果の文を返す */
function adiImportAuto() {
  const res = adiRun_('自動', function () { return true; });
  console.log(res.message);
  return res.message;
}

/** メニュー「集計だけ作り直す」：今の JD_ タブから集計のファイルを書き直す（CSV は読まない） */
function adiRebuildSummary() {
  const res = adiRebuildSummaryRun_();
  SpreadsheetApp.getUi().alert('勤怠実績の集計', res.message, SpreadsheetApp.getUi().ButtonSet.OK);
}

/** 集計だけ作り直す本体。戻り値：{ status: 'done' | 'error', message } */
function adiRebuildSummaryRun_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(10000)) {
    return { status: 'error', message: 'ほかの人が取込中です。少し待ってからもう一度動かしてください' };
  }
  try {
    const tz = ss.getSpreadsheetTimeZone();
    const stamp = Utilities.formatDate(adiNow_(), tz, 'yyyy/MM/dd HH:mm');
    const periodList = adiPeriodList_(ss);
    if (periodList.error) return { status: 'error', message: periodList.error };
    const src = adiLoadAllTabs_(ss, periodList, {}, tz);
    if (src.error) return { status: 'error', message: '集計を作れません：' + src.error };
    const rows = [];
    Object.keys(src.tabs).forEach(function (k) { src.tabs[k].rows.forEach(function (r) { rows.push(r); }); });
    const w = adiWriteSummary_(adiSummaryRows_(rows, stamp));
    const text = adiSummaryResultText_(w);
    adiWriteLog_(ss, stamp, '集計だけ', [], [], text);
    return { status: w.error ? 'error' : 'done', message: text };
  } catch (e) {
    return { status: 'error', message: 'エラーで止まりました：' + (e && e.message ? e.message : e) };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 取込の本体。confirmFn(確認の文) が true を返したときだけ書き込む。
 * 戻り値：{ status: 'done' | 'cancel' | 'none' | 'error', message }
 */
function adiRun_(mode, confirmFn) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(10000)) {
    return { status: 'error', message: 'ほかの人が取込中です。少し待ってからもう一度動かしてください' };
  }
  try {
    const tz = ss.getSpreadsheetTimeZone();
    const now = adiNow_();
    const today = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
    const stamp = Utilities.formatDate(now, tz, 'yyyy/MM/dd HH:mm');

    const folders = adiFolders_(ss);
    if (folders.created) {
      return { status: 'none', message: '「' + ADI_CSV_FOLDER_NAME + '」フォルダ（と「' + ADI_DONE_FOLDER_NAME +
        '」フォルダ）を作りました。\nCSV をそこに置いてから、もう一度動かしてください。' };
    }
    const files = adiListCsv_(folders.csv);
    if (!files.length) {
      return { status: 'none', message: '「' + ADI_CSV_FOLDER_NAME + '」フォルダに、まだ取込んでいない CSV がありません。' };
    }

    const periodList = adiPeriodList_(ss);
    if (periodList.error) return { status: 'error', message: periodList.error };

    const staff = adiReadStaff_();
    if (staff.error) return { status: 'error', message: staff.error };

    // CSV を読んで、入れる行・入れない行に分ける
    const parsed = files.map(function (f) {
      const text = adiDecode_(f.getBlob());
      const p = adiParseCsvFile_(text, staff, stamp, today);
      p.file = f;
      p.name = f.getName();
      return p;
    });
    const usable = parsed.filter(function (p) { return !p.error; });
    const broken = parsed.filter(function (p) { return p.error; });
    if (!usable.length) {
      return { status: 'error', message: '読める CSV がありません。\n' + broken.map(function (p) { return p.name + '：' + p.error; }).join('\n') };
    }

    // 書き込む前の状態を読み、CSV を古い順に重ねた後の状態を作る
    const curPeriod = adiPeriodOf_(adiAddDays_(today, -1));
    const keys = {};
    usable.forEach(function (p) { adiPeriodsInRange_(p.from, p.to).forEach(function (k) { keys[k] = true; }); });
    const touched = Object.keys(keys).sort();
    const loadKeys = touched.indexOf(curPeriod) >= 0 ? touched : touched.concat([curPeriod]);
    const tabs = {};
    for (let i = 0; i < loadKeys.length; i++) {
      const t = adiLoadTab_(ss, periodList, loadKeys[i], tz);
      if (t.error) return { status: 'error', message: t.error };
      tabs[loadKeys[i]] = t;
    }
    const plan = adiMakePlan_(usable, tabs, today);
    plan.broken = broken;
    plan.curPeriod = curPeriod;

    // 集計の行（期間一覧にあるすべての JD_ タブ。取込で変わる月度は重ねた後の行）
    const others = adiLoadAllTabs_(ss, periodList, tabs, tz);
    if (others.error) {
      plan.summaryError = others.error;
    } else {
      const all = [];
      Object.keys(plan.finalRows).forEach(function (k) { plan.finalRows[k].forEach(function (r) { all.push(r); }); });
      Object.keys(others.tabs).forEach(function (k) { others.tabs[k].rows.forEach(function (r) { all.push(r); }); });
      plan.summaryRows = adiSummaryRows_(all, stamp);
    }

    const text = adiPlanText_(plan, today);
    if (!confirmFn(text)) {
      return { status: 'cancel', message: '取込をやめました。何も変えていません。' };
    }

    // 書き込み（タブ → CSV を済へ → 集計のファイル → ログ）
    touched.forEach(function (k) { adiWriteTab_(ss, periodList, tabs[k], plan.finalRows[k]); });
    usable.forEach(function (p) { p.file.moveTo(folders.done); });
    const w = plan.summaryError ? { error: plan.summaryError } : adiWriteSummary_(plan.summaryRows);
    const summaryText = adiSummaryResultText_(w);
    adiWriteLog_(ss, stamp, mode, usable, broken, summaryText);

    let msg = '取り込みました（' + usable.length + 'ファイル）。\n' + adiSiteSummaryText_(plan) + '\n\n' + summaryText;
    if (broken.length) {
      msg += '\n\n読めなかったため取込まず、フォルダに残した CSV：\n' +
        broken.map(function (p) { return '・' + p.name + '：' + p.error; }).join('\n');
    }
    return { status: 'done', message: msg, plan: plan };
  } catch (e) {
    return { status: 'error', message: 'エラーで止まりました：' + (e && e.message ? e.message : e) };
  } finally {
    lock.releaseLock();
  }
}

// ════════════════════════════════════════════════════════════
// 日付・月度
// ════════════════════════════════════════════════════════════
function adiUtc_(s) { const p = s.split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
function adiStr_(t) { return new Date(t).toISOString().slice(0, 10); }
function adiAddDays_(s, n) { return adiStr_(adiUtc_(s) + n * 86400000); }
function adiMd_(s) { const p = s.split('-'); return (+p[1]) + '/' + (+p[2]); }
function adiDaysBetween_(a, b) { return Math.round((adiUtc_(b) - adiUtc_(a)) / 86400000) + 1; }

/** 日付（YYYY-MM-DD）の月度のキー YYYYMM（11日〜翌月10日。10日以前は前の月の月度） */
function adiPeriodOf_(s) {
  const p = s.split('-');
  let y = +p[0];
  let m = +p[1];
  if (+p[2] <= 10) { m -= 1; if (m === 0) { m = 12; y -= 1; } }
  return String(y) + (m < 10 ? '0' : '') + m;
}

/** 月度のキーから開始日・終了日 */
function adiPeriodRange_(key) {
  const y = +key.slice(0, 4);
  const m = +key.slice(4, 6);
  const start = adiStr_(Date.UTC(y, m - 1, 11));
  const end = adiStr_(Date.UTC(y, m, 10));
  return { start: start, end: end };
}

/** from〜to にかかる月度のキー（古い順） */
function adiPeriodsInRange_(from, to) {
  const out = [];
  let k = adiPeriodOf_(from);
  const last = adiPeriodOf_(to);
  while (k <= last) {
    out.push(k);
    k = adiPeriodOf_(adiAddDays_(adiPeriodRange_(k).end, 1));
  }
  return out;
}

/** CSV・シートの日付の値 → YYYY-MM-DD（読めないときは ''） */
function adiDateKey_(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  const m = String(v == null ? '' : v).trim().match(/^(\d{4})[\/\-年](\d{1,2})[\/\-月](\d{1,2})/);
  if (!m) return '';
  const mo = +m[2];
  const d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  return m[1] + '-' + (mo < 10 ? '0' : '') + mo + '-' + (d < 10 ? '0' : '') + d;
}

// ════════════════════════════════════════════════════════════
// 名簿（ファーム勤務時間「整理済み_M」。勤務時間ダッシュボードと同じ名簿）
// ════════════════════════════════════════════════════════════

/** 名前のそろえ方（検証ツールの normalizeName_ と同じ） */
function adiNormalizeName_(name) {
  let s = String(name);
  s = s.replace(/[（(].*$/g, '');
  s = s.replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
  s = s.replace(/　/g, ' ');
  s = s.replace(/\s+/g, '');
  s = s.toUpperCase();
  return s;
}

/** 年月の値（Date または「2026/10」「2026-10」「2026年10月」）→ 月度のキー YYYYMM（読めないときは ''） */
function adiYmKey_(v) {
  if (v === '' || v === null || v === undefined) return '';
  let y;
  let mo;
  if (v instanceof Date) {
    y = v.getFullYear();
    mo = v.getMonth() + 1;
  } else {
    const m = String(v).trim().match(/^(\d{4})[\/\-年](\d{1,2})/);
    if (!m) return '';
    y = parseInt(m[1], 10);
    mo = parseInt(m[2], 10);
  }
  if (mo < 1 || mo > 12) return '';
  return String(y) + (mo < 10 ? '0' : '') + mo;
}

/** 実質勤務時間のセルに時間が入っているか（「199:32」→ true、「0:00」・空 → false）。数の値（日数）にも対応 */
function adiStaffHasHours_(v) {
  if (typeof v === 'number') return v > 0;
  const t = String(v == null ? '' : v).trim().replace(/^-/, '');
  if (!t) return false;
  const hm = t.match(/^(\d+):(\d{1,2})(?::(\d{1,2}))?$/);
  if (hm) return (+hm[1]) > 0 || (+hm[2]) > 0 || (+(hm[3] || 0)) > 0;
  const n = parseFloat(t);
  return !isNaN(n) && n > 0;
}

/** 整理済み_M を読む（gid で探す）。{ rows, error } */
function adiReadStaff_() {
  let sheet = null;
  try {
    const sheets = SpreadsheetApp.openById(ADI_STAFF_SS_ID).getSheets();
    for (let i = 0; i < sheets.length; i++) {
      if (sheets[i].getSheetId() === ADI_STAFF_SHEET_GID) { sheet = sheets[i]; break; }
    }
  } catch (e) {
    return { error: 'ファーム勤務時間を開けません：' + (e && e.message ? e.message : e) };
  }
  if (!sheet) return { error: 'ファーム勤務時間に「' + ADI_STAFF_SHEET_NAME + '」シート（gid ' + ADI_STAFF_SHEET_GID + '）がありません' };
  // 表示の文字で読む（時間「199:32」・年月「2026/10」を、日付の値に変えずにそのまま読むため）
  const values = sheet.getDataRange().getDisplayValues();
  return adiParseStaff_(values);
}

/**
 * 整理済み_M の値（シート全体の表示の文字）から名簿を作る。純粋関数。
 * { rows: [{ flag, site, dept, name, norm, hours: { YYYYMM: 時間が入っているか } }], months: [YYYYMM], error }
 */
function adiParseStaff_(values) {
  const str = function (v) { return String(v == null ? '' : v).trim(); };
  const head = (values[ADI_STAFF_HEADER_ROW - 1] || []).map(str);
  const monthRow = values[ADI_STAFF_MONTH_ROW - 1] || [];
  const col = {};
  const missing = [];
  Object.keys(ADI_STAFF_HEADS).forEach(function (k) {
    col[k] = head.indexOf(ADI_STAFF_HEADS[k]);
    if (col[k] < 0) missing.push(ADI_STAFF_HEADS[k]);
  });
  if (missing.length) {
    return { error: '「' + ADI_STAFF_SHEET_NAME + '」の' + ADI_STAFF_HEADER_ROW + '行目に見出しがありません：' + missing.join('・') };
  }
  // 月の列：見出しが「実質勤務時間」の列の、同じ組（その列と左の2列）の2行目にある YYYY/MM
  // （年月の無い組＝「この3列をコピーする」の見本の列などは使わない）
  const monthCols = [];
  head.forEach(function (h, c) {
    if (h !== ADI_STAFF_HOURS_HEAD) return;
    for (let d = 0; d <= 2 && c - d >= 0; d++) {
      const key = adiYmKey_(monthRow[c - d]);
      if (key) { monthCols.push({ key: key, col: c }); return; }
    }
  });
  const rows = [];
  for (let r = ADI_STAFF_HEADER_ROW; r < values.length; r++) {
    const name = str(values[r][col.name]);
    if (!name) continue;
    const hours = {};
    monthCols.forEach(function (m) { if (adiStaffHasHours_(values[r][m.col])) hours[m.key] = true; });
    rows.push({
      flag: str(values[r][col.flag]),
      site: str(values[r][col.site]),
      dept: str(values[r][col.dept]),
      name: name,
      norm: adiNormalizeName_(name),
      hours: hours,
    });
  }
  return { rows: rows, months: monthCols.map(function (m) { return m.key; }) };
}

/**
 * その月度の名簿（そろえた名前 → 行）。F では落とさない。同じ名前が何行もあるときは
 * ① その月度の実質勤務時間に時間が入っている行 → ② F が 1・2・3 の行 → ③ 上の行 の順で1行に決める
 */
function adiStaffMap_(staff, key) {
  if (!staff.maps) staff.maps = {};
  if (staff.maps[key]) return staff.maps[key];
  const byName = {};
  staff.rows.forEach(function (s) { (byName[s.norm] = byName[s.norm] || []).push(s); });
  const map = {};
  Object.keys(byName).forEach(function (n) {
    const list = byName[n];
    map[n] = list.filter(function (s) { return s.hours[key]; })[0] ||
      list.filter(function (s) { return ADI_STAFF_ACTIVE_FLAGS.indexOf(s.flag) >= 0; })[0] ||
      list[0];
  });
  staff.maps[key] = { map: map };
  return staff.maps[key];
}

// ════════════════════════════════════════════════════════════
// CSV
// ════════════════════════════════════════════════════════════

/** CSV のファイルの中身を文字にする（Shift_JIS） */
function adiDecode_(blob) {
  let lastErr = null;
  for (let i = 0; i < ADI_CSV_CHARSETS.length; i++) {
    try {
      return String(blob.getDataAsString(ADI_CSV_CHARSETS[i])).replace(/^﻿/, '');
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('CSV の文字コードを読めません');
}

/** CSV の文字 → 行の配列（"…" で囲まれた値・中の "" ・改行に対応）。純粋関数 */
function adiParseCsvText_(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; } else { quoted = false; }
      } else { cell += ch; }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(cell); cell = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      rows.push(row); row = [];
    } else {
      cell += ch;
    }
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (c) { return String(c).trim() !== ''; }); });
}

/** 実労働時間（10進数の時間。念のため h:mm も読む）→ 時間の数。空・読めないときは 0 */
function adiHours_(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return 0;
  const hm = s.match(/^(\d+):(\d{2})$/);
  if (hm) return Math.round((+hm[1] + (+hm[2]) / 60) * 100) / 100;
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}

/** 「9:16」「25:30」→ 分（読めないときは null） */
function adiClockMin_(s) {
  const m = String(s == null ? '' : s).trim().match(/^(\d{1,2}):(\d{2})$/);
  return m ? (+m[1]) * 60 + (+m[2]) : null;
}

/**
 * 実働h の決め方（①〜④）。打刻から計算した時間＝退勤 − 出勤 − 休憩時間（休憩時間が空なら 0。退勤が出勤より前なら日をまたぐ）。
 *   ① 差が ADI_HOURS_TOLERANCE_H 以内 → 実労働時間
 *   ② 実労働時間が多い → 打刻から計算した時間（時間調整休・時間有休が足されている）
 *   ③ 実労働時間が少ない → 実労働時間（自動の休憩・認めていない残業を除いた時間）
 *   ④ 実労働時間が空 → 入れない（hours は null。呼ぶ側で除く）
 * 時刻が読めないときは実労働時間のまま（①）。{ hours（使った時間）, kind（1〜4）, raw（実労働時間。空なら null） }
 */
function adiWorkHours_(hoursText, inT, outT, breakText) {
  if (String(hoursText == null ? '' : hoursText).trim() === '') return { hours: null, kind: 4, raw: null };
  const raw = adiHours_(hoursText);
  const a = adiClockMin_(inT);
  let b = adiClockMin_(outT);
  if (a === null || b === null) return { hours: raw, kind: 1, raw: raw };
  if (b < a) b += 24 * 60;
  const punch = Math.round(Math.max(0, (b - a) / 60 - adiHours_(breakText)) * 100) / 100;
  const diff = Math.round((raw - punch) * 100) / 100;
  if (Math.abs(diff) <= ADI_HOURS_TOLERANCE_H) return { hours: raw, kind: 1, raw: raw };
  if (diff > 0) return { hours: punch, kind: 2, raw: raw };
  return { hours: raw, kind: 3, raw: raw };
}

/**
 * CSV の文字 → { from, to, rows（入れる行）, skipped（理由ごとの数）, skippedNames（理由ごとの名前）, total, error }。
 * 範囲は日付が読めた行すべて（打刻なし・数えない人の行も含む）の、いちばん早い日〜いちばん遅い日。純粋関数（staff は読み済み）
 */
function adiParseCsvFile_(text, staff, stamp, today) {
  const table = adiParseCsvText_(text);
  if (!table.length) return { error: '中身が空です' };
  const head = table[0].map(function (v) { return String(v == null ? '' : v).trim(); });
  const col = {};
  const missing = [];
  Object.keys(ADI_CSV_HEADS).forEach(function (k) {
    col[k] = head.indexOf(ADI_CSV_HEADS[k]);
    if (col[k] < 0) missing.push(ADI_CSV_HEADS[k]);
  });
  if (missing.length) return { error: '1行目に見出しがありません：' + missing.join('・') };

  const skipped = {};
  const skippedNames = {};
  Object.keys(ADI_REASONS).forEach(function (k) { skipped[k] = 0; skippedNames[k] = {}; });
  const out = [];
  const kinds = { 1: 0, 2: 0, 3: 0 };      // 実働h の決め方ごとの行数（④は入れないので skipped.emptyHours）
  const picks = [];                         // ②の行 { kind, name, date, raw, used }
  let from = '';
  let to = '';
  const cell = function (r, k) { return String(r[col[k]] == null ? '' : r[col[k]]).trim(); };

  for (let i = 1; i < table.length; i++) {
    const r = table[i];
    const name = cell(r, 'name');
    const date = adiDateKey_(cell(r, 'date'));
    if (!date) { skipped.badDate++; skippedNames.badDate[name || '(名前なし)'] = true; continue; }
    if (!from || date < from) from = date;
    if (!to || date > to) to = date;

    if (date === today) { skipped.today++; continue; } // 今日は打刻が途中のため入れない
    const inT = cell(r, 'inTime');
    const outT = cell(r, 'outTime');
    if (!inT && !outT) { skipped.noPunch++; continue; }
    if (!inT || !outT) { skipped.halfPunch++; skippedNames.halfPunch[name + '（' + adiMd_(date) + '）'] = true; continue; }
    const h = adiWorkHours_(cell(r, 'hours'), inT, outT, cell(r, 'breakTime'));
    if (h.kind === 4) { skipped.emptyHours++; skippedNames.emptyHours[name + '（' + adiMd_(date) + '）'] = true; continue; }

    const norm = adiNormalizeName_(name);
    const sm = adiStaffMap_(staff, adiPeriodOf_(date));
    const s = sm.map[norm];
    if (!s) { skipped.noName++; skippedNames.noName[name] = true; continue; }
    if (!s.site) { skipped.noSite++; skippedNames.noSite[s.name] = true; continue; }
    kinds[h.kind]++;
    if (h.kind === 2) picks.push({ kind: h.kind, name: s.name, date: date, raw: h.raw, used: h.hours });
    out.push({
      date: date, site: s.site, key: norm, name: s.name, dept: s.dept,
      inTime: inT, outTime: outT, hours: h.hours, kind: ADI_HOURS_KIND_MARKS[h.kind], stamp: stamp,
    });
  }
  if (!from) return { error: '日付の読める行がありません' };
  const names = {};
  Object.keys(skippedNames).forEach(function (k) { names[k] = Object.keys(skippedNames[k]); });
  return { from: from, to: to, rows: out, skipped: skipped, skippedNames: names, total: table.length - 1, kinds: kinds, picks: picks };
}

// ════════════════════════════════════════════════════════════
// フォルダ
// ════════════════════════════════════════════════════════════

/** 「勤怠CSV」「済」フォルダ（無ければ作る）。{ csv, done, created } */
function adiFolders_(ss) {
  const parents = DriveApp.getFileById(ss.getId()).getParents();
  if (!parents.hasNext()) throw new Error('このファイルの置き場所（フォルダ）が分かりません');
  const parent = parents.next();
  let created = false;
  const getOrMake = function (folder, name) {
    const it = folder.getFoldersByName(name);
    if (it.hasNext()) return it.next();
    created = true;
    return folder.createFolder(name);
  };
  const csv = getOrMake(parent, ADI_CSV_FOLDER_NAME);
  const done = getOrMake(csv, ADI_DONE_FOLDER_NAME);
  return { csv: csv, done: done, created: created };
}

/** 「勤怠CSV」直下の CSV（「済」の中は見ない）を、置いた順（作成日時の古い順。同じなら名前順）に */
function adiListCsv_(folder) {
  const files = [];
  const it = folder.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (/\.csv$/i.test(f.getName()) || f.getMimeType() === 'text/csv') files.push(f);
  }
  files.sort(function (a, b) {
    const d = a.getDateCreated().getTime() - b.getDateCreated().getTime();
    if (d) return d;
    return a.getName() < b.getName() ? -1 : (a.getName() > b.getName() ? 1 : 0);
  });
  return files;
}

// ════════════════════════════════════════════════════════════
// 期間一覧・JD_ タブ
// ════════════════════════════════════════════════════════════

function adiSheetById_(ss, gid) {
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) if (String(sheets[i].getSheetId()) === String(gid)) return sheets[i];
  return null;
}

/**
 * 期間一覧（「勤怠実績」タブ）を読む。見出しが無いとき（最初だけ。A1 のメモのほかに何も無いとき）は
 * needsInit を立てる（見出しは書き込むときに書く。確認でやめたときは何も変えない）
 */
function adiPeriodList_(ss) {
  const sheet = adiSheetById_(ss, ADI_PERIOD_LIST_GID);
  if (!sheet) return { error: '期間一覧のタブ（gid ' + ADI_PERIOD_LIST_GID + '）が見つかりません' };
  const values = sheet.getDataRange().getValues();
  const head = (values[0] || []).map(function (v) { return String(v == null ? '' : v).trim(); });
  if (head.indexOf(ADI_PERIOD_LIST_HEADS[0]) < 0) {
    let other = false;
    values.forEach(function (row, r) {
      row.forEach(function (v, c) { if ((r || c) && String(v == null ? '' : v).trim() !== '') other = true; });
    });
    if (other) return { error: '期間一覧のタブ（「' + sheet.getName() + '」）の1行目に見出し「タブ名・開始日・終了日・gid」がありません' };
    const col0 = {};
    ADI_PERIOD_LIST_HEADS.forEach(function (k, i) { col0[k] = i; });
    return { sheet: sheet, col: col0, byTab: {}, needsInit: true };
  }
  const h = values[0].map(function (v) { return String(v == null ? '' : v).trim(); });
  const col = {};
  const missing = [];
  ADI_PERIOD_LIST_HEADS.forEach(function (k) { col[k] = h.indexOf(k); if (col[k] < 0) missing.push(k); });
  if (missing.length) return { error: '期間一覧の1行目に見出しがありません：' + missing.join('・') };
  const byTab = {};
  for (let r = 1; r < values.length; r++) {
    const tab = String(values[r][col['タブ名']] == null ? '' : values[r][col['タブ名']]).trim();
    if (tab) byTab[tab] = String(values[r][col['gid']] == null ? '' : values[r][col['gid']]).trim();
  }
  return { sheet: sheet, col: col, byTab: byTab };
}

/** 月度のタブを読む（無いときは、書くときに作る）。{ key, name, sheet, col, rows（[{date, values}]）} */
function adiLoadTab_(ss, periodList, key, tz) {
  const name = ADI_TAB_PREFIX + key;
  let sheet = null;
  let needsRegister = false;
  if (periodList.byTab[name] !== undefined) {
    sheet = adiSheetById_(ss, periodList.byTab[name]);
    if (!sheet) return { error: '期間一覧の「' + name + '」の gid（' + periodList.byTab[name] + '）のタブが見つかりません' };
  } else {
    // 期間一覧に無い月度：同じ名前のタブがすでにあればそれを使い、書くときに期間一覧に足す（無ければ書くときに作る）
    sheet = ss.getSheetByName(name);
    needsRegister = true;
  }
  const tab = { key: key, name: name, sheet: sheet, needsRegister: needsRegister, col: null, width: ADI_TAB_HEADS.length, rows: [] };
  if (!sheet) return tab;
  const values = sheet.getDataRange().getValues();
  const head = (values[0] || []).map(function (v) { return String(v == null ? '' : v).trim(); });
  if (!head.some(function (v) { return v !== ''; })) return tab; // 見出しも無い（空のタブ）
  const col = {};
  const missing = [];
  ADI_TAB_HEADS.forEach(function (k) { col[k] = head.indexOf(k); if (col[k] < 0) missing.push(k); });
  if (missing.length) return { error: '「' + sheet.getName() + '」の1行目に見出しがありません：' + missing.join('・') };
  tab.col = col;
  tab.width = head.length;
  const asText = function (v, fmt) { return v instanceof Date ? Utilities.formatDate(v, tz, fmt) : v; };
  for (let r = 1; r < values.length; r++) {
    const date = adiDateKey_(values[r][col['日付']], tz);
    if (!date) continue; // 空の行
    // 書き直すときに文字のまま戻せるよう、日付・時刻の値になっていたら文字にそろえる
    values[r][col['日付']] = date;
    values[r][col['出勤']] = asText(values[r][col['出勤']], 'H:mm');
    values[r][col['退勤']] = asText(values[r][col['退勤']], 'H:mm');
    values[r][col['更新日時']] = asText(values[r][col['更新日時']], 'yyyy/MM/dd HH:mm');
    tab.rows.push({
      date: date, site: String(values[r][col['拠点']]).trim(), key: String(values[r][col['キー']]).trim(),
      dept: String(values[r][col['部門']]).trim(), hours: Number(values[r][col['実働h']]) || 0, values: values[r],
    });
  }
  return tab;
}

/** 新しい行（CSV から作った行）→ タブの1行の値 */
function adiRowValues_(row, col, width) {
  const v = [];
  for (let i = 0; i < width; i++) v.push('');
  const put = { '日付': row.date, '拠点': row.site, 'キー': row.key, '氏名': row.name, '部門': row.dept,
    '出勤': row.inTime, '退勤': row.outTime, '実働h': row.hours, '決め方': row.kind, '更新日時': row.stamp };
  Object.keys(put).forEach(function (k) { v[col[k]] = put[k]; });
  return v;
}

function adiSiteRank_(site) {
  const i = ADI_SITE_ORDER.indexOf(site);
  return i < 0 ? ADI_SITE_ORDER.length : i;
}

/** 日付 → 拠点（いなべ・群馬・南丹・その他）→ 部門 → キーの順 */
function adiSortRows_(rows) {
  return rows.slice().sort(function (a, b) {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    const sa = adiSiteRank_(a.site);
    const sb = adiSiteRank_(b.site);
    if (sa !== sb) return sa - sb;
    if (a.site !== b.site) return a.site < b.site ? -1 : 1;
    if (a.dept !== b.dept) return a.dept < b.dept ? -1 : 1;
    return a.key < b.key ? -1 : (a.key > b.key ? 1 : 0);
  });
}

/** 月度のキー（YYYYMM）の前の月度のキー（202701 → 202612） */
function adiPrevKey_(key) {
  const y = Number(String(key).slice(0, 4));
  const m = Number(String(key).slice(4, 6));
  return m === 1 ? (y - 1) + '12' : y + ('0' + (m - 1)).slice(-2);
}

/**
 * 新しい月度のタブを作る場所（insertSheet に渡す 0 から数えた位置）。タブは期間一覧の gid で探す（名前では探さない）
 *   ① 前の月度のタブのすぐ左
 *   ② 無ければ、期間一覧にある JD_ タブのうち、いちばん新しい月度のタブのすぐ左
 *   ③ それも無ければ、期間一覧のタブ（「勤怠実績」）のすぐ右
 * getIndex() は 1 から数えた位置なので、そのタブのすぐ左 ＝ getIndex() − 1、すぐ右 ＝ getIndex()
 */
function adiNewTabIndex_(ss, periodList, key) {
  const prevGid = periodList.byTab[ADI_TAB_PREFIX + adiPrevKey_(key)];
  const prev = prevGid !== undefined && prevGid !== '' ? adiSheetById_(ss, prevGid) : null;
  if (prev) return prev.getIndex() - 1;
  const re = new RegExp('^' + ADI_TAB_PREFIX + '\\d{6}$');
  const names = Object.keys(periodList.byTab).filter(function (n) { return re.test(n); }).sort().reverse();
  for (let i = 0; i < names.length; i++) {
    const gid = periodList.byTab[names[i]];
    const sheet = gid !== '' ? adiSheetById_(ss, gid) : null;
    if (sheet) return sheet.getIndex() - 1;
  }
  return periodList.sheet.getIndex();
}

/** タブに書く（無ければ作って期間一覧に1行足す）。行は全部書き直す */
function adiWriteTab_(ss, periodList, tab, rows) {
  let sheet = tab.sheet;
  if (periodList.needsInit) {
    // 最初だけ：期間一覧のタブ（A1 のメモ）を消して見出しを書く
    periodList.sheet.clearContents();
    periodList.sheet.getRange(1, 1, 1, ADI_PERIOD_LIST_HEADS.length).setNumberFormat('@').setValues([ADI_PERIOD_LIST_HEADS]);
    periodList.needsInit = false;
  }
  if (!sheet || tab.needsRegister) {
    if (!sheet) sheet = ss.insertSheet(tab.name, adiNewTabIndex_(ss, periodList, tab.key));
    const range = adiPeriodRange_(tab.key);
    const pl = periodList.sheet;
    const line = [];
    for (let i = 0; i < ADI_PERIOD_LIST_HEADS.length; i++) line.push('');
    line[periodList.col['タブ名']] = tab.name;
    line[periodList.col['開始日']] = range.start;
    line[periodList.col['終了日']] = range.end;
    line[periodList.col['gid']] = String(sheet.getSheetId());
    const at = pl.getLastRow() + 1;
    pl.getRange(at, 1, 1, line.length).setNumberFormat('@').setValues([line]);
    periodList.byTab[tab.name] = String(sheet.getSheetId());
    tab.sheet = sheet;
    tab.needsRegister = false;
  }
  if (!tab.col) {
    // 見出しを書く（空のタブ・作ったタブ）
    sheet.getRange(1, 1, 1, ADI_TAB_HEADS.length).setValues([ADI_TAB_HEADS]);
    if (sheet.getFrozenRows() < 1) sheet.setFrozenRows(1);
    tab.col = {};
    ADI_TAB_HEADS.forEach(function (k, i) { tab.col[k] = i; });
    tab.width = ADI_TAB_HEADS.length;
  }
  const width = tab.width;
  const values = rows.map(function (r) { return r.values || adiRowValues_(r, tab.col, width); });
  const last = sheet.getLastRow();
  if (last > 1) sheet.getRange(2, 1, last - 1, Math.max(width, sheet.getLastColumn())).clearContent();
  if (!values.length) return;
  ADI_TEXT_HEADS.forEach(function (k) { sheet.getRange(2, tab.col[k] + 1, values.length, 1).setNumberFormat('@'); });
  sheet.getRange(2, tab.col['実働h'] + 1, values.length, 1).setNumberFormat('0.00');
  sheet.getRange(2, 1, values.length, width).setValues(values);
}

// ════════════════════════════════════════════════════════════
// 計画（重ねた後の状態）と確認の文
// ════════════════════════════════════════════════════════════

/** CSV を古い順に重ねた後の、月度ごとの行と、確認画面に出す数を作る。純粋関数 */
function adiMakePlan_(usable, tabs, today) {
  const state = {};
  Object.keys(tabs).forEach(function (k) { state[k] = tabs[k].rows.slice(); });
  const covered = {};    // 上書きする日
  usable.forEach(function (p) {
    for (let d = p.from; d <= p.to; d = adiAddDays_(d, 1)) covered[d] = true;
  });
  const coveredDays = Object.keys(covered).sort();
  const sumBySite = function (rowsByKey) {
    const out = {};
    Object.keys(rowsByKey).forEach(function (k) {
      rowsByKey[k].forEach(function (r) {
        if (!covered[r.date]) return;
        if (!out[r.site]) out[r.site] = { hours: 0, people: {} };
        out[r.site].hours += r.hours;
        out[r.site].people[r.key] = true;
      });
    });
    return out;
  };
  const before = sumBySite(state);

  usable.forEach(function (p) {
    adiPeriodsInRange_(p.from, p.to).forEach(function (k) {
      state[k] = state[k].filter(function (r) { return r.date < p.from || r.date > p.to; });
    });
    p.rows.forEach(function (r) { state[adiPeriodOf_(r.date)].push(r); });
  });
  Object.keys(state).forEach(function (k) { state[k] = adiSortRows_(state[k]); });
  const after = sumBySite(state);

  // 日付ごとの人数・行数（上書きする日）
  const perDay = {};
  coveredDays.forEach(function (d) { perDay[d] = { rows: 0, people: {} }; });
  Object.keys(state).forEach(function (k) {
    state[k].forEach(function (r) {
      if (!perDay[r.date]) return;
      perDay[r.date].rows++;
      perDay[r.date].people[r.key] = true;
    });
  });

  // 今の月度で、まだデータが無い日（月度の始まり〜昨日）
  const yesterday = adiAddDays_(today, -1);
  const curKey = adiPeriodOf_(yesterday);
  const cur = adiPeriodRange_(curKey);
  const has = {};
  (state[curKey] || []).forEach(function (r) { has[r.date] = true; });
  const missingDays = [];
  for (let d = cur.start; d <= yesterday; d = adiAddDays_(d, 1)) if (!has[d]) missingDays.push(d);

  return { finalRows: state, coveredDays: coveredDays, before: before, after: after, perDay: perDay,
    missingDays: missingDays, curKey: curKey, files: usable };
}

/** 続いた日付をまとめる（["2026-11-11","2026-11-12","2026-11-14"] → "11/11〜11/12、11/14"） */
function adiDayRanges_(days) {
  const out = [];
  let s = null;
  let prev = null;
  days.forEach(function (d) {
    if (prev && adiAddDays_(prev, 1) === d) { prev = d; return; }
    if (s) out.push(s === prev ? adiMd_(s) : adiMd_(s) + '〜' + adiMd_(prev));
    s = d; prev = d;
  });
  if (s) out.push(s === prev ? adiMd_(s) : adiMd_(s) + '〜' + adiMd_(prev));
  return out.join('、');
}

function adiFmtH_(n) { return (Math.round(n * 100) / 100).toFixed(2) + 'h'; }

function adiSiteSummaryText_(plan) {
  const sites = {};
  Object.keys(plan.before).concat(Object.keys(plan.after)).forEach(function (s) { sites[s] = true; });
  const list = Object.keys(sites).sort(function (a, b) {
    const d = adiSiteRank_(a) - adiSiteRank_(b);
    return d || (a < b ? -1 : (a > b ? 1 : 0));
  });
  const lines = ['拠点ごとの合計時間（上書きする日の分。前 → 新）'];
  list.forEach(function (s) {
    const b = plan.before[s] || { hours: 0, people: {} };
    const a = plan.after[s] || { hours: 0, people: {} };
    lines.push('　' + (s || '(拠点なし)') + '：' + adiFmtH_(b.hours) + '（' + Object.keys(b.people).length + '人） → ' +
      adiFmtH_(a.hours) + '（' + Object.keys(a.people).length + '人）');
  });
  return lines.join('\n');
}

/** 実働h の決め方：CSV ごとの分をまとめる → { kinds（①〜③の行数）, picks（②の行） } */
function adiHoursKinds_(files) {
  const kinds = { 1: 0, 2: 0, 3: 0 };
  let picks = [];
  files.forEach(function (p) {
    Object.keys(kinds).forEach(function (k) { kinds[k] += p.kinds[k]; });
    picks = picks.concat(p.picks);
  });
  return { kinds: kinds, picks: picks };
}

/** ②の1行（「佐藤 次郎 10/22 実労働 16.58h → 9.09h」） */
function adiPickText_(x) {
  return x.name + ' ' + adiMd_(x.date) + ' 実労働 ' + x.raw.toFixed(2) + 'h → ' + x.used.toFixed(2) + 'h';
}

/** 確認画面の「実働h の決め方」の部分（②は行の一覧、①・③は数だけ。④は「入れなかった行」に出す） */
function adiHoursKindsText_(files) {
  const t = adiHoursKinds_(files);
  const lines = ['実働h の決め方（①実労働時間のまま ' + t.kinds[1] + '行）：'];
  [2].forEach(function (k) {
    const list = t.picks.filter(function (x) { return x.kind === k; });
    lines.push('　' + ADI_HOURS_KIND_LABELS[k] + '：' + (list.length ? list.length + '行' : 'なし'));
    list.slice(0, ADI_HOURS_LIST_MAX).forEach(function (x) { lines.push('　　' + adiPickText_(x)); });
    if (list.length > ADI_HOURS_LIST_MAX) lines.push('　　ほか ' + (list.length - ADI_HOURS_LIST_MAX) + '行');
  });
  lines.push('　' + ADI_HOURS_KIND_LABELS[3] + '：' + t.kinds[3] + '行');
  return lines.join('\n');
}

/** ログの「実働h の決め方」の欄 */
function adiHoursKindsLog_(p) {
  const t = adiHoursKinds_([p]);
  return [2].map(function (k) {
    const list = t.picks.filter(function (x) { return x.kind === k; });
    return ADI_HOURS_KIND_LABELS[k] + ' ' + list.length + '行' + (list.length ? '（' + list.map(adiPickText_).join('、') + '）' : '');
  }).concat([ADI_HOURS_KIND_LABELS[3] + ' ' + t.kinds[3] + '行']).join('／');
}

/** 確認画面の文 */
function adiPlanText_(plan, today) {
  const lines = [];
  lines.push('読む CSV（置いた順）：');
  plan.files.forEach(function (p, i) {
    const skippedAll = Object.keys(p.skipped).reduce(function (a, k) { return a + p.skipped[k]; }, 0);
    lines.push('　' + (i + 1) + '. ' + p.name + '　' + adiMd_(p.from) + '〜' + adiMd_(p.to) + '（' +
      adiDaysBetween_(p.from, p.to) + '日）　入れる ' + p.rows.length + '行・入れない ' + skippedAll + '行');
  });
  if (plan.broken && plan.broken.length) {
    lines.push('読めないため取込まない CSV：');
    plan.broken.forEach(function (p) { lines.push('　・' + p.name + '：' + p.error); });
  }
  const tabsLine = {};
  plan.coveredDays.forEach(function (d) { const k = ADI_TAB_PREFIX + adiPeriodOf_(d); tabsLine[k] = (tabsLine[k] || 0) + 1; });
  lines.push('');
  lines.push('上書きする日数：' + plan.coveredDays.length + '日（' +
    Object.keys(tabsLine).sort().map(function (k) { return k + '：' + tabsLine[k] + '日'; }).join('、') + '）');
  lines.push('');
  lines.push(adiSiteSummaryText_(plan));
  lines.push('');
  lines.push('入れなかった行：');
  let any = false;
  Object.keys(ADI_REASONS).forEach(function (k) {
    let n = 0;
    let names = [];
    plan.files.forEach(function (p) { n += p.skipped[k]; names = names.concat(p.skippedNames[k] || []); });
    if (!n) return;
    any = true;
    const uniq = names.filter(function (v, i) { return names.indexOf(v) === i; });
    let line = '　' + ADI_REASONS[k] + '：' + n + '行';
    if (uniq.length && k !== 'noPunch' && k !== 'today') {
      line += '（' + uniq.slice(0, 8).join('、') + (uniq.length > 8 ? ' ほか' + (uniq.length - 8) + '人' : '') + '）';
    }
    lines.push(line);
  });
  if (!any) lines.push('　なし');
  lines.push('');
  lines.push(adiHoursKindsText_(plan.files));
  lines.push('');
  lines.push('日付ごとの人数（行数が違うときは［行数］）：');
  let buf = [];
  plan.coveredDays.forEach(function (d) {
    const x = plan.perDay[d];
    const n = Object.keys(x.people).length;
    buf.push(adiMd_(d) + ' ' + n + '人' + (x.rows !== n ? '［' + x.rows + '］' : ''));
    if (buf.length === 5) { lines.push('　' + buf.join('　')); buf = []; }
  });
  if (buf.length) lines.push('　' + buf.join('　'));
  lines.push('');
  if (plan.summaryError || plan.summaryRows) lines.push(plan.summaryError
    ? '集計のファイルは書き直せません（JD_ タブには書きます）：' + plan.summaryError
    : '書き込んだあと、集計のファイル（' + ADI_SUMMARY_SHEET_NAME + '）を書き直します：' + plan.summaryRows.length + '行');
  if (plan.summaryError || plan.summaryRows) lines.push('');
  lines.push('今の月度（' + ADI_TAB_PREFIX + plan.curKey + '）でまだデータが無い日（昨日まで）：' +
    (plan.missingDays.length ? adiDayRanges_(plan.missingDays) + '（' + plan.missingDays.length + '日）' : 'なし'));
  return lines.join('\n');
}

// ════════════════════════════════════════════════════════════
// 集計のファイル（DB共有_勤怠実績_集計「日別集計」）
// ════════════════════════════════════════════════════════════

/** 期間一覧にある JD_YYYYMM タブのうち、loaded に無いものを読む。{ tabs: { YYYYMM: tab }, error } */
function adiLoadAllTabs_(ss, periodList, loaded, tz) {
  const out = {};
  const names = Object.keys(periodList.byTab).sort();
  for (let i = 0; i < names.length; i++) {
    const m = names[i].match(new RegExp('^' + ADI_TAB_PREFIX + '(\\d{6})$'));
    if (!m || loaded[m[1]]) continue;
    const t = adiLoadTab_(ss, periodList, m[1], tz);
    if (t.error) return { error: t.error };
    out[m[1]] = t;
  }
  return { tabs: out };
}

/**
 * JD_ の行（{ date, site, dept, key, hours }）→ 集計の行 [日付, 拠点, 部門, 実働h合計, 人数, 更新日時]。純粋関数。
 * 1行＝1日・1拠点・1部門。実働h合計は小数2けた。人数は実働h が 0 より大きい人（キー）の数。
 * 名前・キー・時刻は出さない。日付 → 拠点（いなべ・群馬・南丹・その他）→ 部門の順
 */
function adiSummaryRows_(rows, stamp) {
  const groups = {};
  rows.forEach(function (r) {
    const id = r.date + '\t' + r.site + '\t' + r.dept;
    if (!groups[id]) groups[id] = { date: r.date, site: r.site, dept: r.dept, key: '', hours: 0, people: {} };
    const h = Number(r.hours) || 0;
    groups[id].hours += h;
    if (h > 0) groups[id].people[r.key] = true;
  });
  return adiSortRows_(Object.keys(groups).map(function (id) { return groups[id]; })).map(function (g) {
    return [g.date, g.site, g.dept, Math.round(g.hours * 100) / 100, Object.keys(g.people).length, stamp];
  });
}

/** 集計のファイルの「日別集計」タブを、まるごと書き直す。{ count, gid } または { error } */
function adiWriteSummary_(rows) {
  let ss;
  try {
    ss = SpreadsheetApp.openById(ADI_SUMMARY_SS_ID);
  } catch (e) {
    return { error: '集計のファイルを開けません：' + (e && e.message ? e.message : e) };
  }
  try {
    let sheet = ss.getSheetByName(ADI_SUMMARY_SHEET_NAME);
    if (!sheet) sheet = ss.insertSheet(ADI_SUMMARY_SHEET_NAME);
    const blank = ss.getSheetByName(ADI_SUMMARY_BLANK_SHEET_NAME);
    if (blank && blank.getLastRow() === 0 && blank.getLastColumn() === 0) ss.deleteSheet(blank);
    sheet.clearContents();
    const all = [ADI_SUMMARY_HEADS].concat(rows);
    const col = function (h) { return ADI_SUMMARY_HEADS.indexOf(h) + 1; };
    // 日付・更新日時は文字のまま（日付の値に変えられないように）
    sheet.getRange(1, col('日付'), all.length, 1).setNumberFormat('@');
    sheet.getRange(1, col('更新日時'), all.length, 1).setNumberFormat('@');
    if (rows.length) sheet.getRange(2, col('実働h合計'), rows.length, 1).setNumberFormat('0.00');
    sheet.getRange(1, 1, all.length, ADI_SUMMARY_HEADS.length).setValues(all);
    if (sheet.getFrozenRows() < 1) sheet.setFrozenRows(1);
    return { count: rows.length, gid: sheet.getSheetId() };
  } catch (e) {
    return { error: '集計のファイルに書けません：' + (e && e.message ? e.message : e) };
  }
}

/** 集計のファイルを書いた結果の文（確認画面・ログ） */
function adiSummaryResultText_(w) {
  return w.error ? '集計のファイルを書き直せませんでした（JD_ タブの書き込みは済んでいます）：' + w.error
    : '集計のファイルを書き直した：' + w.count + '行';
}

// ════════════════════════════════════════════════════════════
// ログ
// ════════════════════════════════════════════════════════════
const ADI_LOG_HEADS = ['実行日時', '方法', 'CSV', '日付の範囲', '入れた行', '入れなかった行（理由）', '結果', '入れなかった名前', '実働h の決め方（②の行・③の数）', '集計'];

function adiWriteLog_(ss, stamp, mode, usable, broken, summaryText) {
  let sheet = ss.getSheetByName(ADI_LOG_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(ADI_LOG_SHEET_NAME);
    sheet.getRange(1, 1, 1, ADI_LOG_HEADS.length).setValues([ADI_LOG_HEADS]);
    sheet.setFrozenRows(1);
  } else if (sheet.getLastRow() >= 1) {
    // 前からあるログ：右端に「集計」の見出しを足す（毎回同じ値を書く）
    sheet.getRange(1, ADI_LOG_HEADS.length).setValues([[ADI_LOG_HEADS[ADI_LOG_HEADS.length - 1]]]);
  }
  const sum = summaryText || '';
  const lines = [];
  usable.forEach(function (p) {
    const reasons = Object.keys(ADI_REASONS).filter(function (k) { return p.skipped[k]; })
      .map(function (k) { return ADI_REASONS[k] + ' ' + p.skipped[k]; }).join('／');
    const names = ['halfPunch', 'emptyHours', 'noName', 'noSite', 'badDate'].filter(function (k) { return (p.skippedNames[k] || []).length; })
      .map(function (k) { return ADI_REASONS[k] + '：' + p.skippedNames[k].join('、'); }).join('／');
    lines.push([stamp, mode, p.name, p.from + '〜' + p.to, p.rows.length, reasons || 'なし', '取込（済へ移動）', names,
      adiHoursKindsLog_(p), sum]);
  });
  broken.forEach(function (p) {
    lines.push([stamp, mode, p.name, '', 0, '', '取込まず：' + p.error, '', '', sum]);
  });
  if (!usable.length && !broken.length) lines.push([stamp, mode, '', '', '', '', '集計だけ作り直し', '', '', sum]);
  if (!lines.length) return;
  const at = sheet.getLastRow() + 1;
  sheet.getRange(at, 1, lines.length, 1).setNumberFormat('@');
  sheet.getRange(at, 1, lines.length, ADI_LOG_HEADS.length).setValues(lines);
}