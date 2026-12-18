/**
 * 拠点シフト表 GAS Webアプリ（dashboard/site-shift.html のバックエンド）
 *
 * ── 役割 ──────────────────────────────────────────────
 * ・整理済み_M（手書きの従業員マスタ）から拠点ごとのメンバーを読み込む
 * ・シフト（日付×人×時間）を、DB共有_拠点シフト_データ（DATA_SS_ID）の期間ごとのタブ SD_YYYYMM に保存する
 *   （YYYYMM は期間＝月度 11日〜翌月10日 の始まりの年月。SD_202611 ＝ 2026/11/11〜12/10）
 *   タブは GAS が作り、作るたびに「期間一覧」タブ（タブ名・開始日・終了日・gid）に1行足す。
 *   期間一覧に載っていない SD タブは使わない（同じ名前のタブがあればエラー）
 * ・固定シフト（曜日ごとの基本パターン）を「シフト_固定」シート（ファーム勤務時間）に保存する
 * ・新人登録／退職を整理済み_M（ファーム勤務時間）へ直接書き込む
 * ・work-hours-forecast.html の標準労働時間に、日別・人別の実働時間を返す
 * ・旧シフト表（期間ごとのシート）から一度だけ取り込む importLegacyShift()
 * ・切り替え用：exportToSD（画面のデータベース → SD タブ）・exportToSDDryRun（書き込まずに照らし合わせだけ）
 *   戻し用：copyBackToOld（SD タブ → 古いシフト_データ）
 *
 * ── 休憩ルール（実働時間の計算）───────────────────────
 *   拘束5時間未満：休憩なし ／ 5時間以上：1時間
 *
 * ── 保存先の切り替え（ファーム勤務時間のシフト_データ → 期間ごとのタブ）──
 * 1. 拠点シフト_データのファイルに、GAS で作っていない SD_ タブがあれば名前を変える（試し_SD_202611 など）
 * 2. このファイルを Apps Script に貼り付けて保存し、関数「setup」を実行 → 「期間一覧」タブができる
 * 3. 拠点シフト表にログインした画面で IDトークンを取り、スクリプト プロパティ EXPORT_ID_TOKEN に貼る
 * 4. 「exportToSDDryRun」を実行して照らし合わせの結果を見る → 入力を止める → 「exportToSD」を実行
 *    → もう一度「exportToSDDryRun」で「（参考）今の SD タブとの違い」が 0 件、①〜④ の件数が書き出しのときと同じことを確かめる
 * 5. 「デプロイを管理」で今のデプロイを新しいバージョンにする → 「authorizeAccessCheck」を実行
 * 6. EXPORT_ID_TOKEN を消す。1セル入力して SD タブに入ることを確かめてから、入力を再開する
 * 戻すとき：スクリプト プロパティ COPY_BACK_FROM に戻す日（yyyy-MM-dd）を入れて「copyBackToOld」を実行し、
 *   前のバージョンのコードでデプロイし直す
 *
 * ── デプロイ手順（Apps Scriptエディタで実施）──────────
 * 1. 新規スタンドアロンのApps Scriptプロジェクトを作成し、このファイルを貼り付ける
 * 2. 関数「setup」を1回実行（権限を許可）→ シフト_固定シート・期間一覧タブが作られる
 * 3. 関数「importLegacyShift」を1回実行 → 旧シフト表の10/1以降を取り込む
 *    （実行ログに取り込めなかったセル・照合できなかった氏名が出る）
 * 4. 「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」
 *    実行ユーザー「自分」／アクセスできるユーザー「全員」
 * 5. 発行されたURLを dashboard/site-shift.html の SHIFT_GAS_URL と
 *    dashboard/work-hours-forecast.html の SHIFT_GAS_URL に設定する
 * コード更新時は「デプロイを管理」から新バージョンとして再デプロイすること。
 *
 * ── リクエスト ────────────────────────────────────────
 * どのリクエストにも idToken（アプリでログインした人の Firebase IDトークン）を付ける。
 * 拠点に閲覧・編集できる人の名簿があれば、読むのは名簿の人だけ、書くのは admins・editors だけ（下の「閲覧・編集できる人」）
 * GET  ?action=load&site=いなべ&month=2026-11      … メンバー・シフト・固定シフト
 * GET  ?action=members&site=いなべ                 … メンバーだけ
 * GET  ?action=legacy&site=いなべ&from=2026-10-11&to=2026-11-10 … 旧シフト表の内容（アプリの「旧シフト表から取り込む」用）
 * GET  ?action=hours&site=いなべ&from=2026-10-11&to=2026-10-18 … 日別・人別の実働時間
 * POST (Content-Type: text/plain, 本文はJSON。CORSプリフライト回避のため)
 *   { action:'saveShifts', site, month, cells:[{key,date,value}] }
 *   { action:'upsertCells', site, cells:[{key,date,value}] }   // 変わったセルだけ（valueが空なら削除）。アプリ版が保存のたびに送る
 *   { action:'saveFixed',  site, key, name, pattern:[月..日 の '8:00-17:00' or '休'] }
 *   { action:'addMember',  site, name, dept, empType, joinDate }
 *   { action:'retire',     key, site, empType, dept, date, flag }   // flagは「どちらの操作か」のみに使う:
 *                                              // 9=退職 / 3=異動。実際にF列へ書く値（3/8/9）は今のF列と日付の月度から決める
 *                                              // （1・2→3、3で月度が終わっていれば退職9・異動8）。戻り値 { flag }＝書いた値。
 *                                              // empType・deptがあれば「名前＋拠点＋雇用区分＋部門」で行を絞る（無ければ従来どおり名前＋拠点）
 *   { action:'undoRetire', key, site, empType, dept, orgTo:{empType,dept} }
 *                                              // orgToがあれば、元の行を戻した後、名前＋拠点＋orgTo(雇用区分・部門)の
 *                                              // F列1/2の行も探してF列3・入退社クリアにする（組織内の変更の取消用）
 *   { action:'changeDept', key, site, dept }   // 部門（所属）を変える。整理済み_Mの部門列を書き換える（GASの受け口のみ。画面からは呼ばない）
 *   { action:'setJoinDate', key, site, empType, dept, date }  // 入社日を変える（入社＝B列2の人だけ。dateは yyyy-MM-dd）
 *   { action:'changeOrg',   key, site, empType, dept, date, newEmpType, newDept }
 *                                              // 組織内の変更。F列2の人は同じ行の雇用区分・部門を上書き（mode:'overwrite'）。
 *                                              // F列1の人は変更日（新しい所属の初日）付きで整理済み_Mを2行にする（mode:'split'）：
 *                                              // 元の行はF列3または8（変更日の前日の月度で判定）、新しい行をF列1または2で追加する
 *   { action:'cancelJoin',  key, site, empType, dept }   // 入社取消。F列2の人をF列3・入退社クリアにする（行の削除は手動）
 */

const MASTER_SHEET_ID = '1LtYb1feXR6jtIEfxaADLiTEWpPabKJDDlwoS1V-yuG0';
const MASTER_SHEET_NAME = '整理済み_M';
const MASTER_HEADER_ROW = 3;   // 3行目が列見出し
const MASTER_FLAG_COL = 2;     // B列：1在職中 2入社 3退職/異動 8他所属 9退職
const EMP_TYPES = ['社員', 'パート', '技能実習生']; // 整理済み_Mの雇用区分の入力規則と同じ
const DATA_SHEET_NAME = 'シフト_データ'; // 古い保存先（ファーム勤務時間）。切り替え後は exportToSD の照らし合わせ・copyBackToOld だけで使う
const FIXED_SHEET_NAME = 'シフト_固定';  // ファーム勤務時間のまま
// シフトの保存先：DB共有_拠点シフト_データ の期間ごとのタブ SD_YYYYMM と「期間一覧」
const DATA_SS_ID = '1h71qF-SAp8VJZl4TimbFrikmXAbMod4w_iEA_Yziaq8';
const PERIOD_TAB_PREFIX = 'SD_';
const PERIOD_LIST_NAME = '期間一覧';
const PERIOD_LIST_HEADERS = ['タブ名', '開始日', '終了日', 'gid'];
// 切り替え用の書き出し（exportToSD）
const EXPORT_SITES = ['いなべ', '群馬', '南丹'];
const EXPORT_TOKEN_PROP = 'EXPORT_ID_TOKEN';

// 旧シフト表（いなべ）。期間ごとにシートが作られていたもの。取り込み元としてのみ使う
const LEGACY_SHEET_ID = '12xrXyXUSbiQVUWsAC7mbrExyWrIw863Oleq_1v81vRw';
const LEGACY_SHEET_GID = 872290181;
const LEGACY_SITE = 'いなべ';
// 拠点ごとの旧シフト表。gid指定のシートか、期間の始まりの日（例：10/11）を名前に含むタブをすべて読む
//   nameCol：名前の列（0始まり）。日付の行・シフトの始まりの列は自動で見つける
const LEGACY_SOURCES = {
  'いなべ': [{ id: LEGACY_SHEET_ID, gid: LEGACY_SHEET_GID, nameCol: 0 }],
  // 群馬：期間の名前を含み、かつ「収穫班」「出荷場」を含むタブだけを読む（例：「26.10/11~11/10 収穫班」「…出荷場」）
  //   社員・技能実習生は空欄が「8:00-17:00」の意味（blankAs：雇用区分に含まれる文字 → 空欄のときの値）
  '群馬':   [{ id: '1eqN5kfymPPvOOi9UbTg7ZxLn04YE7YnjrJw-jADySUM', byPeriodName: true, tabMatch: /収穫班|出荷場/, nameCol: 0,
              blankAs: { '社員': '8:00-17:00', '技能実習': '8:00-17:00' } }],
};
const LEGACY_FROM = '2026-10-01';
// 旧シフト表（いなべ）へのバックアップ書き込み。この期間のシフトは、アプリで保存するたびに旧シフト表の同じ人・同じ日のセルにも書く
// （新しい指示書への切り替え 11/11 の予備。期間が終わったら to を過ぎて自然に止まる）
const LEGACY_MIRROR = { site: 'いなべ', id: LEGACY_SHEET_ID, gid: LEGACY_SHEET_GID, nameCol: 0, from: '2026-11-11', to: '2026-12-10' };
// 旧シフト表の呼び名 → 整理済み_Mの氏名（work-hours-forecast.html と同じ対応表）
const LEGACY_NAME_ALIASES = {
  'ハイ': 'NGUYEN VAN HAI', 'ヴィン': 'HOANG VAN VINH', 'タム': 'DAO VAN TAM',
  'ギエム': 'NGUYEN THANH NGHIEM', 'ハオ': 'NGUYEN VAN HAO', 'エガ': 'EGA ADITIYA KURNIAWAN',
  'アユブ': 'MUHAMAD AYUB FAYYUQI', 'イマム': 'IMAM ADI SAPUTRA', '左右田 耀子': '左右田 煬子',
  '森さん': '森 郁美',
};
// 旧シフト表の書き方の読み替え（いなべ・群馬共通）。'' は空欄扱い（取り込まず、読めなかった一覧にも出さない）
const LEGACY_VALUE_MAP = {
  '1': '8:00-17:00',    // 1日分
  '0.5': '8:00-12:00',  // 半日
  '半': '8:00-12:00',   // 半日
  '入社': '',
};
// 拠点ごとの呼び名の対応（旧シフト表の書き方 → 整理済み_Mの氏名）。名字だけで1人に決まる人は書かなくてよい
const LEGACY_SITE_ALIASES = {
  'いなべ': { 'ネリタ オルテンシア': 'GONZALES DIAZ NELIDA HORTENSIA' },
  '群馬': { 'ソー': 'SAW MIN HTET', 'SAW': 'SAW MIN HTET', 'デスタ': 'DESTA', 'レフィン': 'REVIN', 'ティエン': 'PHAM VAN TIEN' },
};

const DATA_HEADERS = ['日付', '拠点', 'キー', '氏名', '部門', 'シフト', '実働h', '更新日時'];
const FIXED_HEADERS = ['拠点', 'キー', '氏名', '月', '火', '水', '木', '金', '土', '日', '更新日時'];
const TZ = 'Asia/Tokyo';

/* ===================== 入口 ===================== */

function doGet(e) {
  const p = e.parameter || {};
  try {
    requireAccess_([p.site], p.idToken, false);
    if (p.action === 'load') return json_(loadMonth_(p.site, p.month, p.fresh === '1'));
    if (p.action === 'hours') return json_(hoursRange_(p.site, p.from, p.to));
    if (p.action === 'legacy') {
      const r = readLegacy_(p.site, p.from, p.to);
      return json_({ cells: [].concat(...Object.keys(r.cellsByMonth).map(k => r.cellsByMonth[k])), keys: r.keys, unmatched: r.unmatched, skipped: r.skipped.slice(0, 50), from: r.from, to: r.to, sheets: r.sheets });
    }
    if (p.action === 'members') return json_({ members: readMembers_(p.fresh === '1').filter(m => m.site === p.site && m.flag !== 8) });
    return json_({ status: 'error', message: '不明なactionです' });
  } catch (err) {
    return json_({ status: 'error', message: String(err && err.message || err) });
  }
}

function doPost(e) {
  const req = JSON.parse(e.postData.contents);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let failed = false;
  try {
    requireAccess_(postSites_(req), req.idToken, true);
    switch (req.action) {
      case 'saveShifts': return json_(saveShifts_(req));
      case 'upsertCells': return json_(upsertCells_(req));
      case 'mirrorLegacyAll': return json_(mirrorLegacyAll_());
      case 'saveFixed':  return json_(saveFixed_(req));
      case 'addMember':  clearMemberCache_(); return json_(addMember_(req));
      case 'retire':     clearMemberCache_(); return json_(setRetire_(req));
      case 'undoRetire': clearMemberCache_(); return json_(undoRetire_(req));
      case 'changeDept': clearMemberCache_(); return json_(changeDept_(req));
      case 'setJoinDate': clearMemberCache_(); return json_(setJoinDate_(req));
      case 'changeOrg':  clearMemberCache_(); return json_(changeOrg_(req));
      case 'cancelJoin': clearMemberCache_(); return json_(cancelJoin_(req));
      default: return json_({ status: 'error', message: '不明なactionです' });
    }
  } catch (err) {
    failed = true;
    return json_({ status: 'error', message: String(err && err.message || err) });
  } finally {
    if (['addMember', 'retire', 'undoRetire', 'changeDept', 'setJoinDate', 'changeOrg', 'cancelJoin'].indexOf(req.action) >= 0) clearMemberCache_();
    // 書き込みをシートに確定させてから順番待ちを解く（次の人が書き込み前の内容を読んで、行が重複するのを防ぐ）。
    // flush で失敗しても順番待ちは必ず解く。成功として返すはずだったときだけ、flush の失敗をエラーとして返す
    // （すでにエラーのときは、元のエラーをそのまま返す）
    let flushErr = null;
    try { SpreadsheetApp.flush(); } catch (err) { flushErr = err; }
    lock.releaseLock();
    if (flushErr && !failed) return json_({ status: 'error', message: String(flushErr && flushErr.message || flushErr) });
  }
}

/* ===================== 閲覧・編集できる人 =====================
 * 拠点ごとの名簿は Firestore の shiftAcl/{拠点} { admins, editors, viewers:[メール] } に置く（名簿のない拠点は、ログインした人なら誰でも）。
 * admins＝名簿を直せる人（編集もできる）、editors＝編集、viewers＝閲覧だけ。
 * アプリから届いたログインの証明（Firebase の IDトークン）で、その人として名簿を読みに行く。
 * Firestore のルールが名簿に載っていない人には読ませないので、読めた＝載っている、404＝名簿なし（制限なし）になる。
 * 初めてデプロイしたときは、エディタで authorizeAccessCheck を1回実行して外部への通信を許可すること */
const FIRESTORE_DOCS = 'https://firestore.googleapis.com/v1/projects/shiitake-iot/databases/(default)/documents/';
const ACCESS_CACHE_SEC = 600;

function authorizeAccessCheck() { UrlFetchApp.fetch(FIRESTORE_DOCS.replace(/documents\/$/, ''), { muteHttpExceptions: true }); }

// その人がその拠点で何をできるか：'edit'（編集）／'view'（閲覧だけ）／'none'（見られない）
function siteRole_(site, idToken) {
  const cache = CacheService.getScriptCache();
  const ck = 'acl:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, site + '|' + idToken));
  const hit = cache.get(ck);
  if (hit) return hit;
  const res = UrlFetchApp.fetch(FIRESTORE_DOCS + 'shiftAcl/' + encodeURIComponent(site), { headers: { Authorization: 'Bearer ' + idToken }, muteHttpExceptions: true });
  const code = res.getResponseCode();
  let role;
  if (code === 404) role = 'edit';
  else if (code === 403) role = 'none';
  else if (code === 401) throw new Error('ログインの期限が切れました。ページを読み込み直してください');
  else if (code === 200) {
    const f = JSON.parse(res.getContentText()).fields || {};
    const list = name => ((f[name] && f[name].arrayValue && f[name].arrayValue.values) || []).map(v => String(v.stringValue || '').toLowerCase());
    const email = tokenEmail_(idToken);
    role = list('admins').concat(list('editors')).indexOf(email) >= 0 ? 'edit' : list('viewers').indexOf(email) >= 0 ? 'view' : 'none';
  } else throw new Error('閲覧・編集できる人の名簿を読めませんでした（' + code + '）');
  cache.put(ck, role, ACCESS_CACHE_SEC);
  return role;
}
// IDトークンに書かれたメール（トークンが本物かは、Firestore が受け付けたことで確かめている）
function tokenEmail_(idToken) {
  let s = String(idToken).split('.')[1] || '';
  while (s.length % 4) s += '=';
  return String(JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(s)).getDataAsString()).email || '').toLowerCase();
}
function requireAccess_(sites, idToken, edit) {
  if (!idToken) throw new Error('ログインの確認ができませんでした。ページを読み込み直してください');
  sites.filter((s, i) => s && sites.indexOf(s) === i).forEach(site => {
    const role = siteRole_(site, idToken);
    if (role === 'none' || (edit && role !== 'edit')) throw new Error(`${site}のシフトを${edit ? '変える' : '見る'}権限がありません`);
  });
}
// 書き込みが関わる拠点。人（key）だけで指定する操作は、整理済み_Mでその人がいる拠点すべて
function postSites_(req) {
  if (req.action === 'mirrorLegacyAll') return [LEGACY_MIRROR.site];
  const sites = req.site ? [req.site] : [];
  if (req.key && ['retire', 'undoRetire', 'changeDept', 'setJoinDate', 'changeOrg', 'cancelJoin'].indexOf(req.action) >= 0) {
    readMembers_(false).forEach(m => { if (m.key === req.key && (!req.site || m.site === req.site)) sites.push(m.site); });
  }
  if (!sites.length) throw new Error('拠点を指定してください');
  return sites;
}

function json_(obj) {
  if (!obj.status) obj.status = 'ok';
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ===================== 共通 ===================== */

function ss_() { return SpreadsheetApp.openById(MASTER_SHEET_ID); }

// シフト_固定（ファーム勤務時間）と、拠点シフト_データのファイルの「期間一覧」を用意する（シフト_データは作らない）
function setup() {
  const ss = ss_();
  let fsh = ss.getSheetByName(FIXED_SHEET_NAME);
  if (!fsh) fsh = ss.insertSheet(FIXED_SHEET_NAME);
  if (fsh.getLastRow() === 0) { fsh.appendRow(FIXED_HEADERS); fsh.setFrozenRows(1); }
  fsh.getRange('A:A').setNumberFormat('@');
  Logger.log(`${FIXED_SHEET_NAME}: gid=${fsh.getSheetId()}`);
  const ds = ssData_();
  let lsh = ds.getSheetByName(PERIOD_LIST_NAME);
  if (!lsh) lsh = ds.insertSheet(PERIOD_LIST_NAME, 0);
  if (lsh.getLastRow() === 0) { lsh.appendRow(PERIOD_LIST_HEADERS); lsh.setFrozenRows(1); }
  lsh.getRange('A:C').setNumberFormat('@'); // タブ名・開始日・終了日は文字列
  Logger.log(`${PERIOD_LIST_NAME}: gid=${lsh.getSheetId()}`);
}

function fmtDate_(d) { return Utilities.formatDate(d, TZ, 'yyyy-MM-dd'); }

function cellDate_(v) {
  if (v instanceof Date) return fmtDate_(v);
  const s = String(v || '').trim().normalize('NFKC');
  const m = s.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
  return m ? `${m[1]}-${('0' + m[2]).slice(-2)}-${('0' + m[3]).slice(-2)}` : '';
}

// 月度：11日〜翌月10日。日付（yyyy-MM-dd）の月度を 'yyyy-MM' で返す
// （日が11以上ならその年月、10以下なら前の月の年月）
function monthDegreeOf_(dateStr) {
  const [y, mo, d] = dateStr.split('-').map(Number);
  if (d >= 11) return `${y}-${('0' + mo).slice(-2)}`;
  let py = y, pm = mo - 1;
  if (pm < 1) { pm = 12; py--; }
  return `${py}-${('0' + pm).slice(-2)}`;
}

// 月度の値：その月度の1日を日本時間0時のDateで返す（セルに書く値。セルの書式は変えない）
function monthDegreeValue_(ym) { return new Date(`${ym}-01T00:00:00+09:00`); }

// 日付（yyyy-MM-dd）のn日後／前（マイナス可）を'yyyy-MM-dd'で返す。年月をまたいでも正しく計算する
// （カレンダー上の年月日だけで計算するため、サーバーのタイムゾーンに依存しない）
function addDays_(dateStr, n) {
  const [y, mo, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, mo - 1, d + n);
  const pad = x => ('0' + x).slice(-2);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}
function dayBefore_(dateStr) { return addDays_(dateStr, -1); }

// 今の月度（日本時間の今日の月度）
function currentMonthDegree_() { return monthDegreeOf_(fmtDate_(new Date())); }

function normalizeName_(raw) {
  let s = String(raw || '').normalize('NFKC');
  const cut = ['（', '('].map(c => s.indexOf(c)).filter(i => i >= 0).sort((a, b) => a - b)[0];
  if (cut !== undefined) s = s.slice(0, cut);
  return s.replace(/\s+/g, '').toUpperCase();
}

// 休みの種類（実働0時間）と、よくある書き方のそろえ先
const LEAVE_TYPES = ['休', '希望休', '代休', '有休', '季節休', '欠勤'];
const LEAVE_ALIASES = { 'やす': '休', '公休': '休', '希望': '希望休', '有': '有休', '有給': '有休', '有給休暇': '有休', '季休': '季節休', '欠': '欠勤' };

// 部門間の応援・配送の印（時間の後ろに付く。例 '8:00-17:00配送'・'8:00-17:00栽培4h'）。実働時間の計算では外して読む
const SUPPORT_TAGS = ['配送', '半日配送', '栽培8h', '栽培4h', '出荷8h', '出荷4h'];
const DELIVERY_ALIASES = { '配': '配送', '半配': '半日配送', '栽培8': '栽培8h', '栽8': '栽培8h', '栽8h': '栽培8h', '栽培4': '栽培4h', '栽4': '栽培4h', '栽4h': '栽培4h',
  '出荷8': '出荷8h', '出8': '出荷8h', '出8h': '出荷8h', '出荷4': '出荷4h', '出4': '出荷4h', '出4h': '出荷4h' };

// '8:00-17:00' 等 → 実働時間。休みの種類・空欄は0、形式不正はnull
function workHours_(value) {
  const s = String(value || '').normalize('NFKC').trim().replace(/(半日配送|配送|栽培8h|栽培4h|出荷8h|出荷4h)$/, '');
  if (!s || LEAVE_TYPES.indexOf(s) >= 0) return 0;
  const m = s.match(/^(\d{1,2})(?::(\d{2}))?-(\d{1,2})(?::(\d{2}))?$/);
  if (!m) return null;
  const span = (+m[3] + (+m[4] || 0) / 60) - (+m[1] + (+m[2] || 0) / 60);
  if (span <= 0) return null;
  return Math.round((span >= 5 ? span - 1 : span) * 100) / 100;
}

// 表記をそろえる：8:00〜17:00 → 8:00-17:00、8-17配 → 8:00-17:00配送
function normalizeShift_(value) {
  let s = String(value || '').normalize('NFKC').trim().replace(/[〜~ー―−]/g, '-').replace(/\s/g, '');
  if (LEAVE_ALIASES[s]) s = LEAVE_ALIASES[s];
  const t = s.match(/^(.+?)(半日配送|半配|配送|配|栽培[84]h?|栽[84]h?|出荷[84]h?|出[84]h?)$/i);
  const raw = t ? t[2].replace(/H$/, 'h') : '';
  const tag = SUPPORT_TAGS.indexOf(raw) >= 0 ? raw : DELIVERY_ALIASES[raw] || '';
  if (tag) s = t[1];
  const m = s.match(/^(\d{1,2})(?::(\d{2}))?-(\d{1,2})(?::(\d{2}))?$/);
  if (m) s = `${+m[1]}:${m[2] || '00'}-${+m[3]}:${m[4] || '00'}`;
  return s + tag;
}

/* ===================== 整理済み_M ===================== */

// 見出し行から列番号（1始まり）を探す
function masterCols_(sh) {
  const head = sh.getRange(MASTER_HEADER_ROW, 1, 1, sh.getLastColumn()).getValues()[0].map(v => String(v).trim());
  const find = label => { const i = head.findIndex(h => h.indexOf(label) === 0); return i >= 0 ? i + 1 : -1; };
  const cols = { flag: MASTER_FLAG_COL, empType: find('雇用区分'), site: find('拠点'), prj: find('PRJ'),
    dept: find('部門'), empNo: find('社員番号'), name: find('名前'), date: find('入退社') };
  ['site', 'dept', 'name'].forEach(k => { if (cols[k] < 0) throw new Error(`整理済み_Mに「${k}」の列が見つかりません`); });
  return cols;
}

// メンバーは5分間キャッシュする（整理済み_Mへの書き込み時と、画面の「更新」ボタンでは読み直す）
const MEMBER_CACHE_KEY = 'members_v1';
function readMembers_(fresh) {
  const cache = CacheService.getScriptCache();
  if (!fresh) {
    const hit = cache.get(MEMBER_CACHE_KEY);
    if (hit) return JSON.parse(hit);
  }
  const list = readMembersFromSheet_();
  try { cache.put(MEMBER_CACHE_KEY, JSON.stringify(list), 300); } catch (e) { /* 100KBを超えたらキャッシュしない */ }
  return list;
}
function clearMemberCache_() { CacheService.getScriptCache().remove(MEMBER_CACHE_KEY); }

function readMembersFromSheet_() {
  const sh = ss_().getSheetByName(MASTER_SHEET_NAME);
  const cols = masterCols_(sh);
  const last = sh.getLastRow();
  if (last <= MASTER_HEADER_ROW) return [];
  // 月ごとの勤務時間の列は読まず、必要な列（B〜入退社）だけを読む
  const width = Math.max(cols.flag, cols.empType, cols.site, cols.prj, cols.dept, cols.empNo, cols.name, cols.date);
  const vals = sh.getRange(MASTER_HEADER_ROW + 1, 1, last - MASTER_HEADER_ROW, width).getValues();
  const g = (row, c) => c > 0 ? row[c - 1] : '';
  const out = [];
  vals.forEach((row, i) => {
    const name = String(g(row, cols.name)).trim();
    if (!name) return;
    const flag = Number(g(row, cols.flag)) || 0;
    const date = cellDate_(g(row, cols.date));
    const empNo = String(g(row, cols.empNo) || '').trim();
    out.push({
      row: MASTER_HEADER_ROW + 1 + i,
      key: normalizeName_(name), // 氏名で1人を特定（新人に後から社員番号が付いても変わらない）
      name, empNo, flag,
      site: String(g(row, cols.site)).trim(),
      dept: String(g(row, cols.dept)).trim(),
      empType: String(g(row, cols.empType) || '').trim(),
      join: flag === 2 ? date : '',
      leave: (flag === 3 || flag === 9) ? date : '',
    });
  });
  return out;
}

// matches（readMembers_(true)を絞り込んだ配列）がちょうど1件であることを確かめて返す。
// 0件はnotFoundMsgで、2件以上は該当の行番号を添えたエラーにする（書き込み前に必ず呼ぶ）
function requireSingleRow_(matches, notFoundMsg) {
  if (!matches.length) throw new Error(notFoundMsg);
  if (matches.length > 1) throw new Error(`整理済み_Mに該当する行が複数あります（${matches.map(x => x.row).join('・')}行目）。整理済み_Mを直してください`);
  return matches[0];
}

// 行の絞り方：名前(key)＋（site指定時は拠点）＋（empTypeとdeptの両方があれば）雇用区分・部門＋F列で絞る。
// empType・deptが無いリクエスト（古い画面からの呼び出し用）は今までどおり名前・拠点・F列だけで絞る
function findMemberRows_(req, flags) {
  return readMembers_(true).filter(x => x.key === req.key
    && (!req.site || x.site === req.site)
    && (!(req.empType && req.dept) || (x.empType === req.empType && x.dept === req.dept))
    && flags.indexOf(x.flag) >= 0);
}

function addMember_(req) {
  if (!req.name || !req.site || !req.dept || !req.joinDate) throw new Error('氏名・拠点・部門・入社日は必須です');
  if (EMP_TYPES.indexOf(req.empType) < 0) throw new Error(`雇用区分は${EMP_TYPES.join('・')}のいずれかにしてください`);
  const sh = ss_().getSheetByName(MASTER_SHEET_NAME);
  const cols = masterCols_(sh);
  // 8（他所属）・9（退職）以外の行があれば二重登録とみなす（パート→社員等で元の行を8にして
  // 新しい行を足せるように、8は重複チェックから外す）
  const dup = readMembers_(true).find(m => m.site === req.site && normalizeName_(m.name) === normalizeName_(req.name) && m.flag !== 8 && m.flag !== 9);
  if (dup) throw new Error(`${req.name}さんはすでに${req.site}に登録されています`);
  // 名前が入っている最後の行の次に書く
  const names = sh.getRange(1, cols.name, sh.getLastRow(), 1).getValues();
  let lastRow = names.length;
  while (lastRow > MASTER_HEADER_ROW && !String(names[lastRow - 1][0]).trim()) lastRow--;
  const r = lastRow + 1;
  const set = (c, v) => { if (c > 0) sh.getRange(r, c).setValue(v); };
  const ym = monthDegreeOf_(req.joinDate);
  set(cols.flag, ym <= currentMonthDegree_() ? 1 : 2);
  set(cols.empType, req.empType || '');
  set(cols.site, req.site);
  set(cols.prj, req.site);
  set(cols.dept, req.dept);
  set(cols.name, req.name);
  if (cols.date > 0) sh.getRange(r, cols.date).setValue(monthDegreeValue_(ym));
  SpreadsheetApp.flush();
  return { row: r, key: normalizeName_(req.name) };
}

// 退職・異動。req.flagは「どちらの操作か」（9=退職／3=異動）としてだけ使い、実際にF列へ
// 書く値は、整理済み_Mの今のF列と日付の月度の両方で決める（2段階）：
//  ・今が1・2 → 日付の月度にかかわらず3（退職・異動予定。一覧に残る）
//  ・今が3で、月度が今の月度以降（まだ終わっていない） → 3のまま（日付と月度の列だけ直す）
//  ・今が3で、月度が前の月度以前（すでに終わっている） → 退職は9・異動は8（一覧から消える）
// 戻り値の flag は書いた値（画面のお知らせの出し分けに使う）
function setRetire_(req) {
  const { date } = req;
  const flag = req.flag || 9;
  if (!date) throw new Error('退職日を入れてください');
  const matches = findMemberRows_(req, [1, 2, 3]);
  const m = requireSingleRow_(matches, '整理済み_Mに該当する人が見つかりません');
  const sh = ss_().getSheetByName(MASTER_SHEET_NAME);
  const cols = masterCols_(sh);
  const ym = monthDegreeOf_(date);
  const isTransfer = flag === 3;
  const ended = ym < currentMonthDegree_();
  const newFlag = m.flag === 3 && ended ? (isTransfer ? 8 : 9) : 3;
  sh.getRange(m.row, cols.flag).setValue(newFlag);
  if (cols.date > 0) sh.getRange(m.row, cols.date).setValue(monthDegreeValue_(ym));
  SpreadsheetApp.flush();
  return { flag: newFlag };
}

// 入社日を変える。入退社列は在職中の人には使わない（退職・異動の日も同じ列）ため、入社（B列=2）の人だけ
function setJoinDate_(req) {
  if (!req.key || !/^\d{4}-\d{2}-\d{2}$/.test(req.date || '')) throw new Error('人と入社日を指定してください');
  const matches = findMemberRows_(req, [2]);
  const m = requireSingleRow_(matches, '入社（B列=2）の人だけ入社日を変えられます');
  const sh = ss_().getSheetByName(MASTER_SHEET_NAME);
  const cols = masterCols_(sh);
  if (cols.date < 0) throw new Error('整理済み_Mに「入退社」の列が見つかりません');
  const ym = monthDegreeOf_(req.date);
  sh.getRange(m.row, cols.flag).setValue(ym <= currentMonthDegree_() ? 1 : 2);
  sh.getRange(m.row, cols.date).setValue(monthDegreeValue_(ym));
  SpreadsheetApp.flush();
  return { before: m.join, after: req.date };
}

// 部門（所属）を変える。GASの受け口のみ残す（画面からは組織内の変更=changeOrgを使うため呼ばれない）
function changeDept_(req) {
  if (!req.key || !req.dept) throw new Error('人と新しい部門を指定してください');
  const matches = readMembers_(true).filter(x => x.key === req.key && (!req.site || x.site === req.site) && [1, 2, 3].indexOf(x.flag) >= 0);
  const m = requireSingleRow_(matches, '整理済み_Mに該当する人が見つかりません');
  const sh = ss_().getSheetByName(MASTER_SHEET_NAME);
  const cols = masterCols_(sh);
  const before = String(sh.getRange(m.row, cols.dept).getValue()).trim();
  sh.getRange(m.row, cols.dept).setValue(req.dept);
  SpreadsheetApp.flush();
  return { before, after: req.dept };
}

// 組織内の変更。F列2の人は同じ行の雇用区分・部門を上書きするだけ（mode:'overwrite'）。
// F列1の人は変更日（新しい所属の初日）付きで整理済み_Mを2行にする（mode:'split'）：
// 元の行は変更日の前日の月度で退職/異動を判定（今の月度以降ならF列3、前ならF列8）、
// 新しい行はaddMember_と同じ考え方（名前が入っている最後の行の次・変更日の月度でF列1/2判定）で追加する
function changeOrg_(req) {
  if (!req.key || !req.site || !req.empType || !req.dept || !req.newDept) throw new Error('人・拠点・今の雇用区分・部門・新しい部門を指定してください');
  if (EMP_TYPES.indexOf(req.newEmpType) < 0) throw new Error(`雇用区分は${EMP_TYPES.join('・')}のいずれかにしてください`);
  const matches = findMemberRows_(req, [1, 2]);
  const m = requireSingleRow_(matches, '整理済み_Mに該当する人が見つかりません');
  if (req.newEmpType === m.empType && req.newDept === m.dept) throw new Error('雇用区分・部門のどちらかを変えてください');
  if (m.flag === 1 && !req.date) throw new Error('変更日を指定してください');
  const sh = ss_().getSheetByName(MASTER_SHEET_NAME);
  const cols = masterCols_(sh);
  if (m.flag === 2) {
    sh.getRange(m.row, cols.empType).setValue(req.newEmpType);
    sh.getRange(m.row, cols.dept).setValue(req.newDept);
    SpreadsheetApp.flush();
    return { mode: 'overwrite' };
  }
  // F列1：元の行の前日の月度で退職/異動を判定し、新しい行を追加する
  const prevYm = monthDegreeOf_(dayBefore_(req.date));
  const oldFlag = prevYm >= currentMonthDegree_() ? 3 : 8;
  const prj = cols.prj > 0 ? String(sh.getRange(m.row, cols.prj).getValue() || '').trim() : '';
  const names = sh.getRange(1, cols.name, sh.getLastRow(), 1).getValues();
  let lastRow = names.length;
  while (lastRow > MASTER_HEADER_ROW && !String(names[lastRow - 1][0]).trim()) lastRow--;
  const newRow = lastRow + 1;
  const newYm = monthDegreeOf_(req.date);
  const newFlag = newYm <= currentMonthDegree_() ? 1 : 2;
  const set = (r, c, v) => { if (c > 0) sh.getRange(r, c).setValue(v); };
  // 書く順番：新しい行を先に追加してから元の行を書き換える
  set(newRow, cols.flag, newFlag);
  set(newRow, cols.empType, req.newEmpType);
  set(newRow, cols.site, m.site);
  set(newRow, cols.prj, prj);
  set(newRow, cols.dept, req.newDept);
  set(newRow, cols.name, m.name);
  if (cols.date > 0) sh.getRange(newRow, cols.date).setValue(monthDegreeValue_(newYm));
  sh.getRange(m.row, cols.flag).setValue(oldFlag);
  if (cols.date > 0) sh.getRange(m.row, cols.date).setValue(monthDegreeValue_(prevYm));
  SpreadsheetApp.flush();
  return { mode: 'split', newRow, oldFlag, newFlag };
}

// 入社取消：F列2の人をF列3・入退社クリアにする（行の削除は、勤務時間ダッシュボードの
// 「F列3で退職予定月が未入力」アラートで管理者が気付いて手動で行う運用）
function cancelJoin_(req) {
  if (!req.key || !req.site || !req.empType || !req.dept) throw new Error('人・拠点・雇用区分・部門を指定してください');
  const matches = findMemberRows_(req, [2]);
  const m = requireSingleRow_(matches, '入社（F列2）の人だけ入社を取り消せます');
  const sh = ss_().getSheetByName(MASTER_SHEET_NAME);
  const cols = masterCols_(sh);
  sh.getRange(m.row, cols.flag).setValue(3);
  if (cols.date > 0) sh.getRange(m.row, cols.date).clearContent();
  SpreadsheetApp.flush();
  return {};
}

// req.orgTo（{empType,dept}）があれば、元の行を戻した後、名前＋拠点＋orgTo(雇用区分・部門)の
// F列1/2の行（組織内の変更で作った新しい行）も探してF列3・入退社クリアにする
// （組織内の変更の取消＝元の所属に戻す）。見つからない・2行以上のときは元の行の書き換えだけ行い、
// 戻り値にwarningを入れる
function undoRetire_(req) {
  const matches = findMemberRows_(req, [3]);
  const m = requireSingleRow_(matches, '整理済み_Mに該当する人が見つかりません');
  const sh = ss_().getSheetByName(MASTER_SHEET_NAME);
  const cols = masterCols_(sh);
  sh.getRange(m.row, cols.flag).setValue(1);
  if (cols.date > 0) sh.getRange(m.row, cols.date).clearContent();
  const res = {};
  if (req.orgTo && req.orgTo.empType && req.orgTo.dept) {
    const newMatches = readMembers_(true).filter(x => x.row !== m.row && x.key === req.key && x.site === m.site
      && x.empType === req.orgTo.empType && x.dept === req.orgTo.dept && [1, 2].indexOf(x.flag) >= 0);
    if (newMatches.length === 1) {
      sh.getRange(newMatches[0].row, cols.flag).setValue(3);
      if (cols.date > 0) sh.getRange(newMatches[0].row, cols.date).clearContent();
    } else {
      res.warning = newMatches.length > 1
        ? '組織内の変更で作られた新しい行が複数あるため、元の行だけ在職中に戻しました。整理済み_Mを確認してください'
        : '組織内の変更で作られた新しい行が見つからないため、元の行だけ在職中に戻しました。整理済み_Mを確認してください';
    }
  }
  SpreadsheetApp.flush();
  return res;
}

/* ===================== シフト（保存先：期間ごとのタブ） =====================
 * シフトは DB共有_拠点シフト_データ（DATA_SS_ID）の期間ごとのタブ SD_YYYYMM に保存する。
 * YYYYMM は期間（月度：11日〜翌月10日）の始まりの年月。SD_202611 ＝ 2026/11/11〜12/10。
 * タブは GAS だけが作る（ensurePeriodTab_）。作るたびに「期間一覧」に1行足す。
 * 期間一覧に無い SD タブ（手で作ったもの・古い写し）は使わずにエラーにする。 */

// 固定シフト（シフト_固定）など、ファーム勤務時間（MASTER_SHEET_ID）にあるシート
function sheet_(name, headers) {
  const ss = ss_();
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.appendRow(headers); sh.setFrozenRows(1); sh.getRange('A:A').setNumberFormat('@'); }
  return sh;
}

function ssData_() { return SpreadsheetApp.openById(DATA_SS_ID); }

// 'yyyy-MM'（期間の始まりの年月）→ 'SD_yyyyMM'
function periodTabName_(ym) { return PERIOD_TAB_PREFIX + ym.replace('-', ''); }
// 期間の始まりの日・終わりの日（yyyy-MM-dd）
function periodStart_(ym) { return `${ym}-11`; }
function periodEnd_(ym) {
  let [y, m] = ym.split('-').map(Number);
  m++; if (m > 12) { m = 1; y++; }
  return `${y}-${('0' + m).slice(-2)}-10`;
}
function nextPeriod_(ym) { return monthDegreeOf_(addDays_(periodEnd_(ym), 1)); }
const isIsoDate_ = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

// from〜to（yyyy-MM-dd）にかかる期間（'yyyy-MM'）を古い順に返す
function periodsBetween_(from, to) {
  if (!isIsoDate_(from) || !isIsoDate_(to)) throw new Error(`期間の指定が正しくありません（${from}〜${to}）`);
  const out = [];
  if (from > to) return out;
  const last = monthDegreeOf_(to);
  for (let ym = monthDegreeOf_(from); ym <= last; ym = nextPeriod_(ym)) out.push(ym);
  return out;
}

// 期間一覧を読む：{ タブ名: { row, start, end, gid } }
function periodList_(ss) {
  const sh = ss.getSheetByName(PERIOD_LIST_NAME);
  if (!sh) throw new Error(`拠点シフト_データのファイルに「${PERIOD_LIST_NAME}」タブがありません。setup を実行してください`);
  const last = sh.getLastRow();
  const out = {};
  if (last >= 2) {
    sh.getRange(2, 1, last - 1, PERIOD_LIST_HEADERS.length).getValues().forEach((r, i) => {
      const name = String(r[0] || '').trim();
      if (name && !out[name]) out[name] = { row: i + 2, start: cellDate_(r[1]), end: cellDate_(r[2]), gid: Number(r[3]) };
    });
  }
  return { sh, list: out };
}

// 期間のタブを探す。期間一覧にあればそのタブ（gid で探し、名前も同じことを確かめる）。
// 期間一覧に無ければ null（同じ名前のタブがあるときはエラー）
function findPeriodTab_(ss, ym, listed) {
  const name = periodTabName_(ym);
  const sheets = ss.getSheets();
  const entry = listed.list[name];
  if (entry) {
    const sh = sheets.filter(x => x.getSheetId() === entry.gid)[0];
    if (!sh) throw new Error(`期間一覧にある「${name}」（gid ${entry.gid}）のタブが見つかりません。タブが消されていないか確かめてください`);
    if (sh.getName() !== name) throw new Error(`期間一覧の「${name}」（gid ${entry.gid}）のタブの名前が「${sh.getName()}」に変わっています。名前を戻してください`);
    return sh;
  }
  if (sheets.some(x => x.getName() === name)) {
    throw new Error(`「${name}」タブがありますが、期間一覧に載っていません。GAS で作ったタブではないため使いません（手で作ったタブや古い写しなら、名前を変えてください）`);
  }
  return null;
}

// 期間のタブ。期間一覧にあればそのタブ、無ければ作って期間一覧に1行足す。
// 新しいタブは、いちばん新しい SD タブの左に入れる（SD タブが1つも無ければいちばん右）
function ensurePeriodTab_(ym) {
  const ss = ssData_();
  const listed = periodList_(ss);
  const found = findPeriodTab_(ss, ym, listed);
  if (found) return found;
  const name = periodTabName_(ym);
  const sds = ss.getSheets().filter(x => /^SD_\d{6}$/.test(x.getName()))
    .sort((a, b) => b.getName().localeCompare(a.getName()));
  const sh = sds.length ? ss.insertSheet(name, sds[0].getIndex() - 1) : ss.insertSheet(name, ss.getSheets().length);
  sh.getRange('A:A').setNumberFormat('@'); // 日付は文字列 yyyy-MM-dd で持つ
  sh.getRange(1, 1, 1, DATA_HEADERS.length).setValues([DATA_HEADERS]);
  sh.setFrozenRows(1);
  listed.sh.appendRow([name, periodStart_(ym), periodEnd_(ym), sh.getSheetId()]);
  Logger.log(`${name} を作りました（gid=${sh.getSheetId()}）`);
  return sh;
}

// 期間のタブの行（8列。日付は yyyy-MM-dd の文字列にそろえる）。タブが無い期間は空
function readTab_(ym) {
  const ss = ssData_();
  const sh = findPeriodTab_(ss, ym, periodList_(ss));
  return sh ? readRows_(sh) : [];
}
function readRows_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, DATA_HEADERS.length).getValues().map(r => [cellDate_(r[0])].concat(r.slice(1)));
}

// 期間のタブを rows（8列）で書き直す（日付・拠点の順に並べる）。タブが無ければ作る
function writeTab_(ym, rows) {
  const sh = ensurePeriodTab_(ym);
  writeRows_(sh, rows);
}
function writeRows_(sh, rows) {
  const out = rows.slice().sort((a, b) => (a[0] + a[1]).localeCompare(b[0] + b[1]));
  const last = sh.getLastRow();
  if (last >= 2) sh.getRange(2, 1, last - 1, DATA_HEADERS.length).clearContent();
  if (out.length) sh.getRange(2, 1, out.length, DATA_HEADERS.length).setValues(out);
}

const rowObj_ = r => ({ date: r[0], site: String(r[1]), key: String(r[2]), name: String(r[3]), dept: String(r[4]), value: String(r[5]), hours: Number(r[6]) || 0 });

// from〜to（yyyy-MM-dd）のシフト。かかる期間のタブだけを読む
function readData_(from, to) {
  const out = [];
  periodsBetween_(from, to).forEach(ym => readTab_(ym).forEach(r => {
    if (r[0] >= from && r[0] <= to) out.push(rowObj_(r));
  }));
  return out;
}

// 暦の月（yyyy-MM）の1日〜末日。月度の2つの期間にかかる
function calendarMonthRange_(month) {
  if (!/^\d{4}-\d{2}$/.test(month || '')) throw new Error('月を指定してください');
  const [y, m] = month.split('-').map(Number);
  return { from: `${month}-01`, to: `${month}-${('0' + new Date(y, m, 0).getDate()).slice(-2)}` };
}

function loadMonth_(site, month, fresh) {
  const members = readMembers_(fresh).filter(m => m.site === site && m.flag !== 8);
  const { from, to } = calendarMonthRange_(month);
  const shifts = readData_(from, to).filter(r => r.site === site)
    .map(r => ({ key: r.key, date: r.date, value: r.value }));
  const fsh = sheet_(FIXED_SHEET_NAME, FIXED_HEADERS);
  const fixed = {};
  if (fsh.getLastRow() >= 2) {
    fsh.getRange(2, 1, fsh.getLastRow() - 1, FIXED_HEADERS.length).getValues().forEach(r => {
      if (String(r[0]) === site) fixed[String(r[1])] = r.slice(3, 10).map(v => String(v || '休'));
    });
  }
  return { members, shifts, fixed };
}

// 指定月（暦の月）・拠点の行を置き換える（他の月・拠点の行には触れない）。月は2つの期間のタブにかかる
function saveShifts_(req) {
  const { site, month, cells } = req;
  if (!site || !/^\d{4}-\d{2}$/.test(month || '')) throw new Error('拠点と月を指定してください');
  const { from, to } = calendarMonthRange_(month);
  const byKey = {};
  readMembers_().forEach(m => byKey[m.key] = m);
  const now = new Date();
  const bad = [];
  const addBy = {};
  let saved = 0;
  (cells || []).forEach(c => {
    const value = normalizeShift_(c.value);
    if (!value || !isIsoDate_(c.date) || c.date.indexOf(month) !== 0) return;
    const h = workHours_(value);
    if (h === null) { bad.push(`${c.date} ${value}`); return; }
    const m = byKey[c.key] || {};
    (addBy[monthDegreeOf_(c.date)] = addBy[monthDegreeOf_(c.date)] || []).push([c.date, site, c.key, m.name || c.name || '', m.dept || c.dept || '', value, h, now]);
    saved++;
  });
  // 先に2つの期間のタブを確かめる（どちらかがエラーなら、どちらにも書かない）
  const ss = ssData_(), listed = periodList_(ss);
  const periods = periodsBetween_(from, to);
  const tabs = periods.map(ym => findPeriodTab_(ss, ym, listed));
  periods.forEach((ym, pi) => {
    const sh = tabs[pi];
    const add = addBy[ym] || [];
    if (!sh && !add.length) return; // タブも書く行も無い期間は作らない
    const keep = sh ? readRows_(sh).filter(r => !(String(r[1]) === site && r[0].indexOf(month) === 0)) : [];
    writeRows_(sh || ensurePeriodTab_(ym), keep.concat(add));
  });
  return { saved, skipped: bad };
}

// 変わったセルだけを期間のタブに反映する（Firestore版のアプリが保存のたびに送る）。
// 1回の保存が2つの期間にまたがることがあるので、期間ごとに分けて、かかるタブだけを読み書きする
function upsertCells_(req) {
  const { site, cells } = req;
  if (!site || !Array.isArray(cells)) throw new Error('拠点とセルを指定してください');
  cells.forEach(c => { if (!isIsoDate_(c.date)) throw new Error(`セルの日付の形式が正しくありません（${c.date}）`); });
  const byKey = {};
  readMembers_().forEach(m => byKey[m.key] = m);
  const groups = {};
  cells.forEach(c => { const ym = monthDegreeOf_(c.date); (groups[ym] = groups[ym] || []).push(c); });
  // 先にかかる期間のタブをすべて確かめる（どれかがエラーなら、どの期間にも書かない）
  const ss = ssData_(), listed = periodList_(ss);
  const tabs = {};
  Object.keys(groups).forEach(ym => { tabs[ym] = findPeriodTab_(ss, ym, listed); });
  const now = new Date();
  let changed = 0;
  Object.keys(groups).sort().forEach(ym => {
    const sh = tabs[ym];
    const rows = sh ? readRows_(sh) : [];
    const index = {};
    rows.forEach((r, i) => { index[`${r[0]}|${r[1]}|${r[2]}`] = i; });
    const remove = {};
    let n = 0;
    groups[ym].forEach(c => {
      const id = `${c.date}|${site}|${c.key}`;
      const value = normalizeShift_(c.value);
      const i = index[id];
      if (!value) { if (i !== undefined) { remove[i] = true; n++; } return; }
      const h = workHours_(value);
      if (h === null) return;
      const m = byKey[c.key] || {};
      const row = [c.date, site, c.key, m.name || (i !== undefined ? rows[i][3] : ''), m.dept || (i !== undefined ? rows[i][4] : ''), value, h, now];
      if (i !== undefined) { rows[i] = row; delete remove[i]; } else { index[id] = rows.length; rows.push(row); }
      n++;
    });
    changed += n;
    if (!n) return; // 変わらない期間は書かない（タブも作らない）
    writeRows_(sh || ensurePeriodTab_(ym), rows.filter((r, i) => !remove[i]));
  });
  // 旧シフト表への書き込みに失敗しても、シフトの保存は成功として返す
  let mirror = null;
  if (site === LEGACY_MIRROR.site) {
    try { mirror = mirrorLegacy_(cells.map(c => ({ key: c.key, date: c.date, value: normalizeShift_(c.value) }))); }
    catch (err) { mirror = { error: String(err && err.message || err) }; }
  }
  return { changed, mirror };
}

function saveFixed_(req) {
  const { site, key, name, pattern } = req;
  if (!site || !key || !Array.isArray(pattern) || pattern.length !== 7) throw new Error('固定シフトの形式が正しくありません');
  const norm = pattern.map(v => normalizeShift_(v) || '休');
  norm.forEach(v => { if (workHours_(v) === null) throw new Error(`時間の形式が正しくありません：${v}`); });
  const sh = sheet_(FIXED_SHEET_NAME, FIXED_HEADERS);
  const last = sh.getLastRow();
  const rowVals = [site, key, name || ''].concat(norm, [new Date()]);
  if (last >= 2) {
    const ids = sh.getRange(2, 1, last - 1, 2).getValues();
    const i = ids.findIndex(r => String(r[0]) === site && String(r[1]) === key);
    if (i >= 0) { sh.getRange(i + 2, 1, 1, FIXED_HEADERS.length).setValues([rowVals]); return {}; }
  }
  sh.appendRow(rowVals);
  return {};
}

// work-hours-forecast.html 用：期間内の人別・日別の実働時間
function hoursRange_(site, from, to) {
  const members = {};
  readMembers_().forEach(m => members[m.key] = m);
  const persons = {};
  readData_(from, to).forEach(r => {
    if (r.site !== site) return;
    const p = persons[r.key] || (persons[r.key] = { name: r.name, dept: (members[r.key] || {}).dept || r.dept, days: {} });
    p.days[r.date] = r.hours;
  });
  return { persons: Object.keys(persons).map(k => persons[k]) };
}

/* ===================== 切り替え用の書き出し・戻し用 =====================
 * exportToSD：画面のデータベース（Firestore）の shiftSites/{拠点}/months/{yyyy-MM} の cells を、
 *   EXPORT_SITES の全月分読み、期間ごとのタブ SD_YYYYMM に書き出す（切り替えの日に1回）。
 *   古いシフト_データ（ファーム勤務時間）と照らし合わせた結果をログと戻り値に出す。
 *   エディタからは exportToSDDryRun（書き込まない）・exportToSD（書き込む）を選んで実行する。
 * copyBackToOld：SD タブの fromIso 以降の行を、古いシフト_データに「日付｜拠点｜キー」で上書きする（戻し用）。
 *   エディタからはスクリプト プロパティ COPY_BACK_FROM（yyyy-MM-dd）を入れて実行する。 */

function exportToSDDryRun() { return exportToSD({ dryRun: true }); }

// Firestore（REST）から1拠点の months の文書をすべて読む：{ 'yyyy-MM': { key: { iso: value } } }
function readFirestoreMonths_(site, idToken) {
  const out = {};
  let pageToken = '';
  do {
    const url = FIRESTORE_DOCS + 'shiftSites/' + encodeURIComponent(site) + '/months?pageSize=300' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
    const res = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + idToken }, muteHttpExceptions: true });
    const code = res.getResponseCode();
    if (code === 401) throw new Error('ログインの証明（EXPORT_ID_TOKEN）の期限が切れています（1時間で切れます）。取り直してスクリプト プロパティに貼り直してください');
    if (code !== 200) throw new Error(`データベースを読めませんでした（${site}・${code}）：${String(res.getContentText()).slice(0, 200)}`);
    const body = JSON.parse(res.getContentText() || '{}');
    (body.documents || []).forEach(doc => {
      const month = String(doc.name).split('/').pop();
      const cells = (((doc.fields || {}).cells || {}).mapValue || {}).fields || {};
      const m = out[month] = {};
      Object.keys(cells).forEach(key => {
        const days = ((cells[key].mapValue || {}).fields) || {};
        Object.keys(days).forEach(iso => {
          const v = days[iso];
          if (v && v.stringValue !== undefined) (m[key] = m[key] || {})[iso] = v.stringValue;
        });
      });
    });
    pageToken = body.nextPageToken || '';
  } while (pageToken);
  return out;
}

// 古いシフト_データ（ファーム勤務時間）の行（8列。日付は yyyy-MM-dd の文字列）
function oldDataSheet_() {
  const sh = ss_().getSheetByName(DATA_SHEET_NAME);
  if (!sh) throw new Error(`ファーム勤務時間に「${DATA_SHEET_NAME}」タブがありません`);
  return sh;
}

function exportToSD(opt) {
  const dryRun = !!(opt && opt.dryRun);
  const idToken = PropertiesService.getScriptProperties().getProperty(EXPORT_TOKEN_PROP);
  if (!idToken) {
    throw new Error(`スクリプト プロパティ「${EXPORT_TOKEN_PROP}」にログインの証明（Firebase の IDトークン）がありません。` +
      '拠点シフト表（https://shiitake-iot.web.app/site-shift.html）にログインした状態で、F12 の「コンソール」に ' +
      'firebase.auth().currentUser.getIdToken(true).then(t => copy(t)) と打って Enter（トークンがコピーされます）→ ' +
      'Apps Script の「プロジェクトの設定」→「スクリプト プロパティ」に、プロパティ ' + EXPORT_TOKEN_PROP + '・値に貼り付けて保存してから、もう一度実行してください');
  }
  // 整理済み_M：拠点＋キー（B列の値は問わない）。氏名・部門は B列1・2 の行を優先し、無ければ下の行
  const memberOf = {};
  readMembers_(true).forEach(m => {
    const id = `${m.site}|${m.key}`;
    const cur = memberOf[id];
    if (!cur || !([1, 2].indexOf(cur.flag) >= 0 && [1, 2].indexOf(m.flag) < 0)) memberOf[id] = m;
  });
  // 古いシフト_データ
  const oldSh = oldDataSheet_();
  const oldRows = readRows_(oldSh);
  const oldBy = {};
  oldRows.forEach(r => { const id = `${r[0]}|${r[1]}|${r[2]}`; (oldBy[id] = oldBy[id] || []).push(r); });

  const now = new Date();
  const notIn = {}, bad = [], byPeriod = {}, newBy = {};
  EXPORT_SITES.forEach(site => {
    const months = readFirestoreMonths_(site, idToken);
    Object.keys(months).sort().forEach(month => Object.keys(months[month]).forEach(key => Object.keys(months[month][key]).forEach(iso => {
      const value = normalizeShift_(months[month][key][iso]);
      if (!value) return;
      if (!isIsoDate_(iso)) { bad.push(`${site}｜${key}｜${iso}「${value}」（日付の形式）`); return; }
      const m = memberOf[`${site}|${key}`];
      if (!m) { const n = notIn[`${site}|${key}`] = notIn[`${site}|${key}`] || { site, key, count: 0 }; n.count++; return; }
      const h = workHours_(value);
      if (h === null) { bad.push(`${site}｜${m.name}｜${iso}「${value}」`); return; }
      const id = `${iso}|${site}|${key}`;
      const olds = oldBy[id] || [];
      const same = olds.filter(r => String(r[5]) === value)[0];
      const row = [iso, site, key, m.name, m.dept, value, h, same && same[7] ? same[7] : now];
      newBy[id] = row;
      const ym = monthDegreeOf_(iso);
      (byPeriod[ym] = byPeriod[ym] || []).push(row);
    })));
  });

  // 照らし合わせ（3拠点の分）
  const sites = {}; EXPORT_SITES.forEach(s => sites[s] = true);
  const oldOnly = [], dbOnly = [], diff = [], dup = [];
  Object.keys(oldBy).sort().forEach(id => {
    const olds = oldBy[id];
    if (!sites[olds[0][1]]) return;
    if (olds.length > 1) dup.push(`${id}（${olds.length}行：${olds.map(r => r[5]).join('／')}）`);
    const n = newBy[id], o = olds[olds.length - 1]; // 古い方に2行以上あるときは下の行（今の保存が上書きする行）
    if (!n) oldOnly.push(`${id}「${o[5]}」`);
    else if (String(o[5]) !== n[5]) diff.push(`${id}「${o[5]}」→「${n[5]}」`);
  });
  Object.keys(newBy).sort().forEach(id => { if (!oldBy[id]) dbOnly.push(`${id}「${newBy[id][5]}」`); });
  // 今の SD タブとの違い（書き出した後にもう一度 dryRun したとき 0 件なら、データベースと SD タブが一致している）。
  // 期間一覧に無い SD タブがあれば、ここでエラーになる（書き出す前に気づけるように）
  const sdDiff = [];
  const dss = ssData_(), listed = periodList_(dss);
  Object.keys(byPeriod).sort().forEach(ym => {
    const sh = findPeriodTab_(dss, ym, listed);
    const cur = {};
    (sh ? readRows_(sh) : []).forEach(r => { cur[`${r[0]}|${r[1]}|${r[2]}`] = String(r[5]); });
    const want = {};
    byPeriod[ym].forEach(r => { want[`${r[0]}|${r[1]}|${r[2]}`] = r[5]; });
    Object.keys(want).sort().forEach(id => {
      if (!(id in cur)) sdDiff.push(`${id}「${want[id]}」（SD タブに無い）`);
      else if (cur[id] !== want[id]) sdDiff.push(`${id}「${cur[id]}」→「${want[id]}」`);
    });
    Object.keys(cur).sort().forEach(id => { if (!(id in want)) sdDiff.push(`${id}「${cur[id]}」（SD タブにだけある）`); });
  });
  const part = list => ({ count: list.length, first: list.slice(0, 50) });
  const result = {
    dryRun,
    periods: Object.keys(byPeriod).sort().map(ym => ({ tab: periodTabName_(ym), rows: byPeriod[ym].length })),
    notInMaster: Object.keys(notIn).sort().map(k => notIn[k]),
    bad: part(bad),
    compare: { oldOnly: part(oldOnly), dbOnly: part(dbOnly), valueDiff: part(diff), oldDuplicates: part(dup), sdTabs: part(sdDiff) },
  };
  Logger.log(`${dryRun ? '【試し（書き込みません）】' : '【書き出し】'}期間ごとの行数：` + result.periods.map(p => `${p.tab} ${p.rows}行`).join('、'));
  Logger.log(`整理済み_Mにいないため書かない人：${result.notInMaster.length}人` + result.notInMaster.map(x => `\n  ${x.site}｜${x.key}：${x.count}件`).join(''));
  Logger.log(`シフトとして読めない値：${bad.length}件` + bad.slice(0, 50).map(x => '\n  ' + x).join(''));
  [['①古い方にだけある', oldOnly], ['②データベースにだけある', dbOnly], ['③値が違う', diff], ['④古い方の重複行', dup], ['（参考）今の SD タブとの違い', sdDiff]].forEach(([label, list]) => {
    Logger.log(`${label}：${list.length}件（最初の50件）` + list.slice(0, 50).map(x => '\n  ' + x).join(''));
  });
  if (dryRun) return result;

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    Object.keys(byPeriod).sort().forEach(ym => writeTab_(ym, byPeriod[ym])); // 古い期間から作る（新しいタブが左に並ぶ）
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
  Logger.log('書き出しました');
  return result;
}

// 戻し用：SD タブの fromIso 以降の行を、古いシフト_データに「日付｜拠点｜キー」で上書きする（無い行は足す）。
// 古いシフト_データにだけある fromIso 以降の行は消さずに、件数と一覧を出す
function copyBackToOld(fromIso) {
  if (typeof fromIso !== 'string') fromIso = PropertiesService.getScriptProperties().getProperty('COPY_BACK_FROM') || '';
  if (!isIsoDate_(fromIso)) throw new Error('どの日から戻すかを yyyy-MM-dd で指定してください（エディタから実行するときは、スクリプト プロパティ COPY_BACK_FROM に入れる）');
  const ss = ssData_();
  const listed = periodList_(ss);
  const from = monthDegreeOf_(fromIso);
  const sdRows = [];
  Object.keys(listed.list).sort().forEach(name => {
    const ym = name.replace(PERIOD_TAB_PREFIX, '').replace(/^(\d{4})(\d{2})$/, '$1-$2');
    if (!/^\d{4}-\d{2}$/.test(ym) || ym < from) return;
    const sh = findPeriodTab_(ss, ym, listed);
    readRows_(sh).forEach(r => { if (r[0] >= fromIso) sdRows.push(r); });
  });
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const oldSh = oldDataSheet_();
    const rows = readRows_(oldSh);
    const index = {};
    rows.forEach((r, i) => { const id = `${r[0]}|${r[1]}|${r[2]}`; (index[id] = index[id] || []).push(i); });
    let replaced = 0, added = 0;
    const sdIds = {};
    sdRows.forEach(r => {
      const id = `${r[0]}|${r[1]}|${r[2]}`;
      sdIds[id] = true;
      if (index[id]) { index[id].forEach(i => { rows[i] = r.slice(); }); replaced++; }
      else { index[id] = [rows.length]; rows.push(r.slice()); added++; }
    });
    const oldOnly = Object.keys(index).filter(id => id.slice(0, 10) >= fromIso && !sdIds[id]).sort();
    writeRows_(oldSh, rows);
    SpreadsheetApp.flush();
    Logger.log(`${fromIso}以降：上書き ${replaced}件・追加 ${added}件。古いシフト_データにだけある行（消していません）：${oldOnly.length}件` + oldOnly.slice(0, 50).map(x => '\n  ' + x).join(''));
    return { from: fromIso, replaced, added, oldOnly: { count: oldOnly.length, first: oldOnly.slice(0, 50) } };
  } finally { lock.releaseLock(); }
}

/* ===================== 旧シフト表の取り込み（1回だけ実行） ===================== */

// 旧シフト表の名前 → 整理済み_Mの人。整理済み_Mの氏名・呼び名の対応表・名字（その拠点で1人に決まるとき）の順に探す
function legacyMatcher_(site) {
  const members = readMembers_().filter(m => m.site === site);
  const aliases = Object.assign({}, LEGACY_NAME_ALIASES, LEGACY_SITE_ALIASES[site] || {});
  const pick = hits => hits.sort((a, b) => (a.flag === 9) - (b.flag === 9) || (a.flag === 3) - (b.flag === 3))[0] || null;
  const reasons = {};
  const findMember = rawName => {
    // 「野呂8」「中島5(3)」のような後ろの数字・括弧は外して照合する
    const k = normalizeName_(rawName).replace(/[0-9]+$/, '');
    const aliasKey = Object.keys(aliases).find(a => normalizeName_(a) === k);
    const target = aliasKey ? normalizeName_(aliases[aliasKey]) : k;
    const exact = members.filter(m => normalizeName_(m.name) === target);
    if (exact.length) return pick(exact);
    // 名字の照合：氏名がその文字で始まる人（「小林弘和」のように空白のない氏名も拾う）
    const starts = m => target.length >= 2 && normalizeName_(m.name).indexOf(target) === 0;
    const active = members.filter(m => starts(m) && [1, 2].indexOf(m.flag) >= 0);
    if (active.length === 1) return active[0];
    if (active.length > 1) { reasons[rawName] = `同じ名字が${active.length}人（${active.map(m => m.name).join('・')}）`; return null; }
    const others = members.filter(starts);
    reasons[rawName] = others.length ? `整理済み_MのB列が在職中・入社ではない（${others.map(m => m.name + '：B列' + m.flag).join('・')}）` : `整理済み_Mの${site}に見つからない`;
    return null;
  };
  return { findMember, reasons };
}

// 旧シフト表の fromIso〜toIso の時間・休みを読み、整理済み_Mの人に照合して返す
function readLegacy_(site, fromIso, toIso) {
  const sources = LEGACY_SOURCES[site];
  if (!sources) throw new Error(`${site}の旧シフト表は登録されていません`);
  // 日付は時差の影響を受けないよう、文字列の年・月・日から作る
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const from = new Date(fy, fm - 1, fd);
  const pad2 = n => ('0' + n).slice(-2);
  const iso = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;

  const { findMember, reasons } = legacyMatcher_(site);

  // シートを選ぶ
  const sheets = [];
  sources.forEach(src => {
    const all = SpreadsheetApp.openById(src.id).getSheets();
    const key = `${fm}/${fd}`;
    const found = src.gid ? all.filter(sh => sh.getSheetId() === src.gid)
      : all.filter(sh => { const n = String(sh.getName()).normalize('NFKC'); return n.indexOf(key) >= 0 && (!src.tabMatch || src.tabMatch.test(n)); });
    found.forEach(sh => sheets.push({ sh, src }));
  });
  if (!sheets.length) throw new Error(`${site}の旧シフト表に、${fm}/${fd}から始まる期間のタブが見つかりません`);

  const cellsByMonth = {};
  const unmatched = [], skipped = [];
  let firstDate = '', lastDate = '';
  const seen = {};
  sheets.forEach(({ sh, src }) => {
    const vals = sh.getDataRange().getValues();
    const disp = sh.getDataRange().getDisplayValues();
    // 日付の読み方：日付・「M/D」・日だけ（11、12…）のどれでもよい
    const asDate = (v, d) => {
      if (v instanceof Date) return fmtDate_(v);
      const t = String(d || '').normalize('NFKC').trim();
      const m = t.match(/^(?:(\d{4})\/)?(\d{1,2})\/(\d{1,2})/);
      if (m) {
        if (m[1]) return iso(m[1], m[2], m[3]);
        let best = '', gap = Infinity;
        [-1, 0, 1].forEach(dy => { const y = fy + dy; const g = Math.abs(new Date(y, +m[2] - 1, +m[3]) - from); if (g < gap) { gap = g; best = iso(y, m[2], m[3]); } });
        return best;
      }
      return /^\d{1,2}$/.test(t) && +t >= 1 && +t <= 31 ? 'D' + t : '';
    };
    let dateRow = 0, best = -1;
    for (let r = 0; r < Math.min(12, vals.length); r++) {
      const n = vals[r].filter((v, c) => c > src.nameCol && asDate(v, disp[r][c])).length;
      if (n > best) { best = n; dateRow = r; }
    }
    // 日だけの列は、期間の始まりの日から順に月をたどって日付にする
    let y = fy, mo = fm, prev = 0;
    const dates = vals[dateRow].map((v, c) => {
      if (c <= src.nameCol) return '';
      const d = asDate(v, disp[dateRow][c]);
      if (!d || d[0] !== 'D') return d;
      const day = +d.slice(1);
      if (prev && day < prev) { mo++; if (mo > 12) { mo = 1; y++; } }
      prev = day;
      return iso(y, mo, day);
    });
    const targetCols = dates.map((d, c) => d && d >= fromIso && (!toIso || d <= toIso) ? c : -1).filter(c => c >= 0);
    Logger.log(`${sh.getName()}：日付の行 ${dateRow + 1}行目／対象 ${targetCols.length}列（${dates[targetCols[0]] || 'なし'}〜${dates[targetCols[targetCols.length - 1]] || 'なし'}）`);
    if (!targetCols.length) return;
    if (!firstDate || dates[targetCols[0]] < firstDate) firstDate = dates[targetCols[0]];
    if (dates[targetCols[targetCols.length - 1]] > lastDate) lastDate = dates[targetCols[targetCols.length - 1]];

    for (let r = dateRow + 1; r < vals.length; r++) {
      const rawName = String(disp[r][src.nameCol] || '').trim();
      if (!rawName) continue;
      const m = findMember(rawName);
      // 空欄に意味がある人（群馬の社員＝8:00-17:00）
      const blankType = m && src.blankAs && Object.keys(src.blankAs).find(t => String(m.empType || '').indexOf(t) >= 0);
      const cells = [], bad = [];
      targetCols.forEach(c => {
        let raw = String(disp[r][c] || '').trim().normalize('NFKC'), rank = 3; // 3=時間 2=休み 1=空欄の決まり（社員の8:00-17:00）
        if (Object.prototype.hasOwnProperty.call(LEGACY_VALUE_MAP, raw)) raw = LEGACY_VALUE_MAP[raw];
        if (!raw) { if (!blankType) return; raw = src.blankAs[blankType]; rank = 1; }
        const value = normalizeShift_(raw);
        const h = workHours_(value);
        if (h === null) { bad.push(`${rawName} ${dates[c]}「${raw}」`); return; }
        if (rank === 3 && h === 0) rank = 2;
        cells.push({ date: dates[c], value, rank });
      });
      if (m) skipped.push(...bad); // 集計行の数字などは報告しない
      if (!cells.length) continue; // 時間の入っていない行は無視
      if (!m) { unmatched.push(`${rawName}（${sh.getName()}・${cells.length}日分／${reasons[rawName] || '見つからない'}）`); continue; }
      // 同じ人が複数のタブにいるときは、時間 → 休み → 空欄の決まり の順に優先する
      cells.forEach(x => {
        const id = `${m.key}|${x.date}`;
        if (seen[id] && seen[id].rank >= x.rank) return;
        seen[id] = { key: m.key, date: x.date, value: x.value, rank: x.rank };
      });
    }
  });
  if (!firstDate) throw new Error('旧シフト表に、その期間の日付が見つかりませんでした');
  Object.keys(seen).forEach(id => {
    const x = seen[id], month = x.date.slice(0, 7);
    (cellsByMonth[month] = cellsByMonth[month] || []).push({ key: x.key, date: x.date, value: x.value });
  });
  const keys = {};
  Object.keys(cellsByMonth).forEach(mo2 => cellsByMonth[mo2].forEach(c => { keys[c.key] = true; }));
  return { cellsByMonth, keys: Object.keys(keys), unmatched, skipped, from: firstDate, to: lastDate, sheets: sheets.map(x => x.sh.getName()) };
}

// 旧シフト表（いなべ）の10/1以降をシフト_データに取り込む（手動で1回だけ実行。アプリ版では画面の「旧シフト表から取り込む」を使う）
function importLegacyShift() {
  const { cellsByMonth, unmatched, skipped } = readLegacy_(LEGACY_SITE, LEGACY_FROM, '');
  Object.keys(cellsByMonth).sort().forEach(month => {
    const res = saveShifts_({ site: LEGACY_SITE, month, cells: cellsByMonth[month] });
    Logger.log(`${month}: ${res.saved}件を取り込みました`);
  });
  if (unmatched.length) Logger.log('整理済み_Mで見つからず取り込まなかった人：' + unmatched.join('、'));
  if (skipped.length) Logger.log('時間として読めず取り込まなかったセル（先頭50件）：\n' + skipped.slice(0, 50).join('\n'));
}

/* ===================== 旧シフト表へのバックアップ書き込み ===================== */

// アプリの値 → 旧シフト表の書き方。時間は「08:00-17:00」（旧の指示書が先頭・末尾5文字で読むため0埋め）、
// 社員・技能実習生の 8:00-17:00 は旧シフト表と同じ「1」。休みは「休」（有休・欠勤はそのまま）。応援・配送の印は外す
function legacyValue_(value, member) {
  const s = String(value || '').replace(/(半日配送|配送|栽培8h|栽培4h|出荷8h|出荷4h)$/, '');
  if (!s) return '';
  if (LEAVE_TYPES.indexOf(s) >= 0) return s === '有休' || s === '欠勤' ? s : '休';
  const m = s.match(/^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/);
  if (!m) return s;
  const pad = n => ('0' + n).slice(-2);
  const full = /社員|技能実習/.test(String(member && member.empType || '')) && s === '8:00-17:00';
  return full ? '1' : `${pad(m[1])}:${m[2]}-${pad(m[3])}:${m[4]}`;
}

// cells（{key, date, value}）のうち LEGACY_MIRROR の期間の分を、旧シフト表の同じ人・同じ日のセルに書く。
// 書くのは変わったセルを囲む範囲だけ（読んでから書き戻す）。旧シフト表にいない人は notFound で返す
function mirrorLegacy_(cells) {
  const M = LEGACY_MIRROR;
  const target = (cells || []).filter(c => c.date >= M.from && c.date <= M.to);
  if (!target.length) return { written: 0 };
  const sh = SpreadsheetApp.openById(M.id).getSheets().filter(x => x.getSheetId() === M.gid)[0];
  if (!sh) throw new Error('旧シフト表のタブが見つかりません');
  const lastRow = sh.getLastRow(), lastCol = sh.getLastColumn();
  // 日付の列：1行目の「11/11」「2026/11/11」など
  const head = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  const colOf = {};
  head.forEach((t, i) => {
    const m = String(t).normalize('NFKC').trim().match(/^(?:(\d{4})\/)?(\d{1,2})\/(\d{1,2})/);
    if (!m) return;
    const y = m[1] || M.from.slice(0, 4), pad = n => ('0' + n).slice(-2);
    const iso = `${y}-${pad(m[2])}-${pad(m[3])}`;
    if (iso >= M.from && iso <= M.to && !colOf[iso]) colOf[iso] = i + 1;
  });
  // 人の行：名前の列を整理済み_Mに照合（同じ人が2行あれば上の行）
  const { findMember } = legacyMatcher_(M.site);
  const names = sh.getRange(1, M.nameCol + 1, lastRow, 1).getDisplayValues();
  const rowOf = {}, memberOf = {};
  names.forEach((r, i) => {
    const raw = String(r[0] || '').trim();
    if (!raw || i === 0) return;
    const m = findMember(raw);
    if (m && !rowOf[m.key]) { rowOf[m.key] = i + 1; memberOf[m.key] = m; }
  });
  const writes = [], notFound = {};
  target.forEach(c => {
    const r = rowOf[c.key], col = colOf[c.date];
    if (!r) { notFound[c.key] = true; return; }
    if (!col) return;
    writes.push({ r, col, v: legacyValue_(c.value, memberOf[c.key]) });
  });
  if (!writes.length) return { written: 0, notFound: Object.keys(notFound) };
  const r0 = Math.min.apply(null, writes.map(w => w.r)), r1 = Math.max.apply(null, writes.map(w => w.r));
  const c0 = Math.min.apply(null, writes.map(w => w.col)), c1 = Math.max.apply(null, writes.map(w => w.col));
  const range = sh.getRange(r0, c0, r1 - r0 + 1, c1 - c0 + 1);
  const block = range.getValues();
  writes.forEach(w => { block[w.r - r0][w.col - c0] = w.v; });
  range.setValues(block);
  return { written: writes.length, notFound: Object.keys(notFound) };
}

// 期間の分をシフト_データからまとめて旧シフト表に書く（書き込みを始める前に入っていた分の取り込み用。POST action=mirrorLegacyAll）
function mirrorLegacyAll_() {
  const M = LEGACY_MIRROR;
  const cells = readData_(M.from, M.to).filter(r => r.site === M.site)
    .map(r => ({ key: r.key, date: r.date, value: r.value }));
  return mirrorLegacy_(cells);
}
