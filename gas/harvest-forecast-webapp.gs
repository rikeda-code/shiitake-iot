/**
 * 収穫見込（手入力）GAS Webアプリ（dashboard/work-hours-forecast.html のバックエンド）
 *
 * ── 役割 ──────────────────────────────────────────────
 * ・直近工数計画（栽培）の標準工数パネルで手入力した「収穫見込kg」を、日付×拠点ごとに保存する
 * ・ダッシュボードは、収穫見込が入っている日は見込kg、空欄の日は収穫計画kgで収穫工数を計算する
 * ・椎茸 日々の過不足確認シート（dashboard/shiitake-shipment-plan.html）の「詳細（収穫見込：手入力）」も
 *   同じ収穫見込を読み書きする。あわせて、その画面で手入力した「収穫比率」（M・L・2L・袋。拠点ごとに1組）を
 *   同じスプレッドシートの「収穫比率」タブに保存する（直近工数計画は収穫比率を使わない）
 * ・拠点シフト表GAS（shift-webapp.gs）とは別のスタンドアロンプロジェクトとして作る
 *   （シフト表の運用に影響を出さないため）
 *
 * ── デプロイ手順（Apps Scriptエディタで実施）──────────
 * 1. 新規スタンドアロンのApps Scriptプロジェクトを作成し、このファイルを貼り付ける
 * 2. 関数「setup」を1回実行（権限を許可）
 *    → 保存用スプレッドシート「収穫見込_手入力」がマイドライブに作られ、IDがスクリプトプロパティに入る
 *    （実行ログにスプレッドシートのURLが出る）
 * 3. 「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」
 *    実行ユーザー「自分」／アクセスできるユーザー「全員」
 * 4. 発行されたURLを dashboard/work-hours-forecast.html の HARVEST_FORECAST_GAS_URL に設定する
 * コード更新時は「デプロイを管理」から新バージョンとして再デプロイすること。
 *
 * ── 収穫比率（loadRatio・saveRatio）を足したときの更新手順 ──
 * 1. Apps Scriptエディタで、このファイルの中身を新しいものに置き換えて保存する
 * 2. 「デプロイ」→「デプロイを管理」→ いまのウェブアプリのデプロイを編集 → バージョン「新バージョン」→「デプロイ」
 *    （URLは変わらない。新しいデプロイを作るとURLが変わるので、作らない）
 * 3. 「収穫比率」タブは、はじめて読み書きしたときに自動で作られる（setup の再実行は不要。実行しても問題ない）
 * 4. 確認：ブラウザで <ウェブアプリのURL>?action=loadRatio&site=いなべ を開き、{"ratio":null,"status":"ok"} が出ればよい
 *
 * ── リクエスト ────────────────────────────────────────
 * GET  ?action=load&site=いなべ&from=2026-10-21&to=2026-10-27 … { values: { '2026-10-21': 130, ... } }
 * POST (Content-Type: text/plain, 本文はJSON。CORSプリフライト回避のため)
 *   { action:'save', site, date:'2026-10-21', kg:130 }   // kgがnull・空なら、その日の見込を削除する
 *
 * 収穫比率（過不足確認シートの詳細で使う。拠点ごとに1組で、19日すべてに同じ比率を使う）
 * GET  ?action=loadRatio&site=いなべ … { ratio: { M:30, L:40, '2L':20, '袋':10 } }（保存していなければ { ratio: null }）
 * POST { action:'saveRatio', site, ratio:{ M:30, L:40, '2L':20, '袋':10 } }
 *      // 4つとも 0〜100 の整数で、合計がちょうど 100 のときだけ保存する（それ以外は断る）
 *      // ratio が null なら、その拠点の行を消す（元の比率＝前日の収穫実績の比率に戻す）
 */

const SPREADSHEET_NAME = '収穫見込_手入力';
const DATA_SHEET_NAME = '収穫見込';
const DATA_HEADERS = ['日付', '拠点', '収穫見込kg', '更新日時'];
const PROP_SPREADSHEET_ID = 'HARVEST_FORECAST_SPREADSHEET_ID';
const VALID_SITES = ['いなべ', '群馬', '南丹'];
const RATIO_SHEET_NAME = '収穫比率';
const RATIO_SIZES = ['M', 'L', '2L', '袋'];
const RATIO_HEADERS = ['拠点'].concat(RATIO_SIZES).concat(['更新日時']);

function doGet(e) {
  const p = e.parameter || {};
  try {
    if (p.action === 'load') return json_(load_(p.site, p.from, p.to));
    if (p.action === 'loadRatio') return json_(loadRatio_(p.site));
    return json_({ status: 'error', message: '不明なactionです' });
  } catch (err) {
    return json_({ status: 'error', message: String(err && err.message || err) });
  }
}

function doPost(e) {
  const req = JSON.parse(e.postData.contents);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (req.action === 'save') return json_(save_(req));
    if (req.action === 'saveRatio') return json_(saveRatio_(req));
    return json_({ status: 'error', message: '不明なactionです' });
  } catch (err) {
    return json_({ status: 'error', message: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function json_(obj) {
  if (!obj.status) obj.status = 'ok';
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ===================== 共通 ===================== */

function setup() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty(PROP_SPREADSHEET_ID);
  let ss = id ? SpreadsheetApp.openById(id) : null;
  if (!ss) {
    ss = SpreadsheetApp.create(SPREADSHEET_NAME);
    props.setProperty(PROP_SPREADSHEET_ID, ss.getId());
  }
  let sh = ss.getSheetByName(DATA_SHEET_NAME);
  if (!sh) {
    sh = ss.getSheets()[0];
    sh.setName(DATA_SHEET_NAME);
  }
  sh.getRange(1, 1, 1, DATA_HEADERS.length).setValues([DATA_HEADERS]).setFontWeight('bold');
  sh.setFrozenRows(1);
  // 日付は「2026-10-21」の文字列のまま保存する（日付型に変換されると読み戻しで時差がずれるため）
  sh.getRange('A:A').setNumberFormat('@');
  Logger.log('保存先: ' + ss.getUrl());
}

function sheet_() {
  const id = PropertiesService.getScriptProperties().getProperty(PROP_SPREADSHEET_ID);
  if (!id) throw new Error('保存先が未作成です。setupを実行してください');
  const sh = SpreadsheetApp.openById(id).getSheetByName(DATA_SHEET_NAME);
  if (!sh) throw new Error('「' + DATA_SHEET_NAME + '」シートがありません。setupを実行してください');
  return sh;
}

function checkSite_(site) {
  if (VALID_SITES.indexOf(site) === -1) throw new Error('拠点が正しくありません: ' + site);
}

function checkISODate_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) throw new Error('日付が正しくありません: ' + s);
}

// 2行目以降を [日付, 拠点, kg] の表示値で読む（日付は文字列のまま比較するため）
function readRows_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 3).getDisplayValues();
}

/* ===================== 読み込み・保存 ===================== */

function load_(site, from, to) {
  checkSite_(site);
  checkISODate_(from);
  checkISODate_(to);
  const values = {};
  readRows_(sheet_()).forEach(function(r) {
    if (r[1] !== site || r[0] < from || r[0] > to) return;
    const kg = parseFloat(String(r[2]).replace(/,/g, ''));
    if (!isNaN(kg)) values[r[0]] = kg;
  });
  return { values: values };
}

function save_(req) {
  checkSite_(req.site);
  checkISODate_(req.date);
  const kg = (req.kg === null || req.kg === undefined || req.kg === '') ? null : Number(req.kg);
  if (kg !== null && (isNaN(kg) || kg < 0)) throw new Error('収穫見込kgが正しくありません: ' + req.kg);

  const sh = sheet_();
  const rows = readRows_(sh);
  let rowNo = -1;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i][0] === req.date && rows[i][1] === req.site) { rowNo = i + 2; break; }
  }
  if (kg === null) {
    if (rowNo > 0) sh.deleteRow(rowNo);
    return { date: req.date, kg: null };
  }
  const record = [req.date, req.site, kg, new Date()];
  if (rowNo > 0) sh.getRange(rowNo, 1, 1, record.length).setValues([record]);
  else sh.appendRow(record);
  return { date: req.date, kg: kg };
}

/* ===================== 収穫比率（拠点ごとに1組） ===================== */

// 「収穫比率」タブ（同じスプレッドシート）。無ければ見出しをつけて作る
function ratioSheet_() {
  const id = PropertiesService.getScriptProperties().getProperty(PROP_SPREADSHEET_ID);
  if (!id) throw new Error('保存先が未作成です。setupを実行してください');
  const ss = SpreadsheetApp.openById(id);
  let sh = ss.getSheetByName(RATIO_SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(RATIO_SHEET_NAME);
    sh.getRange(1, 1, 1, RATIO_HEADERS.length).setValues([RATIO_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

// 2行目以降を [拠点, M, L, 2L, 袋] の表示値で読む
function readRatioRows_(sh) {
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, 1 + RATIO_SIZES.length).getDisplayValues();
}

function loadRatio_(site) {
  checkSite_(site);
  const rows = readRatioRows_(ratioSheet_());
  for (let i = 0; i < rows.length; i++) {
    if (rows[i][0] !== site) continue;
    const ratio = {};
    let ok = true;
    RATIO_SIZES.forEach(function(size, j) {
      const s = String(rows[i][j + 1]).trim();
      const v = /^\d{1,3}$/.test(s) ? Number(s) : NaN;
      if (isNaN(v) || v > 100) ok = false;
      ratio[size] = v;
    });
    return { ratio: ok ? ratio : null };
  }
  return { ratio: null };
}

// 4つとも 0〜100 の整数で、合計がちょうど 100 か確かめて、{ M, L, 2L, 袋 } の数値にして返す
function checkRatio_(ratio) {
  if (!ratio || typeof ratio !== 'object') throw new Error('収穫比率が正しくありません');
  let sum = 0;
  const out = {};
  RATIO_SIZES.forEach(function(size) {
    const raw = ratio[size];
    const v = (typeof raw === 'number') ? raw : (typeof raw === 'string' && /^\d{1,3}$/.test(raw.trim()) ? Number(raw) : NaN);
    if (!Number.isInteger(v) || v < 0 || v > 100) throw new Error('収穫比率の' + size + 'は 0〜100 の整数で入力してください: ' + raw);
    out[size] = v;
    sum += v;
  });
  if (sum !== 100) throw new Error('収穫比率の合計が 100 になっていません（今 ' + sum + '）');
  return out;
}

function saveRatio_(req) {
  checkSite_(req.site);
  const ratio = (req.ratio === null || req.ratio === undefined) ? null : checkRatio_(req.ratio);

  const sh = ratioSheet_();
  const rows = readRatioRows_(sh);
  let rowNo = -1;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i][0] === req.site) { rowNo = i + 2; break; }
  }
  if (ratio === null) {
    if (rowNo > 0) sh.deleteRow(rowNo);
    return { ratio: null };
  }
  const record = [req.site].concat(RATIO_SIZES.map(function(size) { return ratio[size]; })).concat([new Date()]);
  if (rowNo > 0) sh.getRange(rowNo, 1, 1, record.length).setValues([record]);
  else sh.appendRow(record);
  return { ratio: ratio };
}
