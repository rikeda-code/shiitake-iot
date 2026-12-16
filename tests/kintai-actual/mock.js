// gas/kintai-actual/live/コード.js（DB共有_勤怠実績_データ の取込 GAS を clasp で取り込んだもの）を
// Node で動かすための Apps Script のモック（tests/attendance-daily から移したもの）。
// 実際の形に合わせている（2026-12-07・12-14 に読み取った形）：
//   DB共有_勤怠実績_データ：「勤怠実績」タブ（gid 1128608268。A1 にメモ「日次データ取得用」だけ）、
//     「JD_202611」タブ（gid 0。空）
//   ファーム勤務時間「整理済み_M」（gid 1944296458）：1行目「〇/10締め」、2行目「1：在職中、2：入社予定…」と月度の年月「2026/10」、
//     3行目が見出し（（空）・F・雇用区分・拠点・PRJ・部門・社員番号・名前・入退社年月、月ごとに 総勤務時間・有給取得時間・実質勤務時間）、
//     最後に年月の無い見本の組。GAS は getDisplayValues で読む（時間は「160:00」、使っていない古い行は「0:00」）
//   勤怠システムの日別 CSV：見出し「(年月日)」「姓 名」「所属グループ名」「打刻場所」「退勤実時刻」「出勤実時刻」
//     「実労働時間」「所定内労働時間」「所定外労働時間」「休憩時間」。全部の値を "…" で囲む。1人1日1行。
//     打刻の無い日も行がある（時刻・時間は空）。実労働時間は 5.12 のような10進数
//   DB共有_勤怠実績_集計：作ったときの空の「シート1」（gid 0）だけ（2026-12-14 に読み取った形）
//   シートは、書式が「@」（書式なしテキスト）でないセルに「2026-10-11」「9:16」のような文字を書くと、日付・時刻の値に変わる
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const TZ_OFFSET_H = 9; // Asia/Tokyo
function jst(y, m, d, hh = 0, mi = 0) { return new Date(Date.UTC(y, m - 1, d, hh - TZ_OFFSET_H, mi)); }
function fmtJst(date, fmt) {
  const t = new Date(date.getTime() + TZ_OFFSET_H * 3600000);
  const p = (n) => String(n).padStart(2, '0');
  return fmt.replace('yyyy', t.getUTCFullYear()).replace('MM', p(t.getUTCMonth() + 1)).replace('dd', p(t.getUTCDate()))
    .replace('HH', p(t.getUTCHours())).replace(/\bH\b/, String(t.getUTCHours())).replace('mm', p(t.getUTCMinutes()));
}

// 書式が「@」でないセルに書いた文字を、シートと同じように日付・時刻に変える
function autoConvert(v) {
  if (typeof v !== 'string') return v;
  let m = v.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})$/);
  if (m) return jst(+m[1], +m[2], +m[3]);
  m = v.match(/^(\d{1,2}):(\d{2})$/);
  if (m) return new Date(Date.UTC(1899, 11, 30, +m[1] - TZ_OFFSET_H, +m[2]));
  return v;
}

class Range {
  constructor(sheet, r, c, nr, nc) { Object.assign(this, { sheet, r, c, nr, nc }); }
  getDisplayValues() { return this.getValues().map((row) => row.map((v) => (v instanceof Date ? fmtJst(v, 'yyyy/MM/dd') : String(v)))); }
  getValues() {
    const out = [];
    for (let i = 0; i < this.nr; i++) {
      const row = [];
      for (let j = 0; j < this.nc; j++) row.push(this.sheet.get(this.r + i, this.c + j));
      out.push(row);
    }
    return out;
  }
  setValues(vals) {
    if (vals.length !== this.nr || vals.some((row) => row.length !== this.nc)) throw new Error(`${this.sheet.name}: setValues の大きさが合いません`);
    vals.forEach((row, i) => row.forEach((v, j) => this.sheet.set(this.r + i, this.c + j, v)));
    this.sheet.ss.writes++;
    return this;
  }
  setNumberFormat(f) {
    for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sheet.fmt.set((this.r + i) + ',' + (this.c + j), f);
    return this;
  }
  clearContent() {
    for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sheet.cells.delete((this.r + i) + ',' + (this.c + j));
    this.sheet.ss.writes++;
    return this;
  }
}

class Sheet {
  constructor(ss, name, id) { Object.assign(this, { ss, name, id }); this.cells = new Map(); this.fmt = new Map(); this.frozen = 0; }
  get(r, c) { const v = this.cells.get(r + ',' + c); return v === undefined ? '' : v; }
  set(r, c, v) {
    if (v === '' || v === null) { this.cells.delete(r + ',' + c); return; }
    this.cells.set(r + ',' + c, this.fmt.get(r + ',' + c) === '@' ? v : autoConvert(v));
  }
  getName() { return this.name; }
  getSheetId() { return this.id; }
  getIndex() { return this.ss.sheets.indexOf(this) + 1; } // 1 から数えた位置（本物と同じ）
  getLastRow() { let m = 0; for (const k of this.cells.keys()) m = Math.max(m, +k.split(',')[0]); return m; }
  getLastColumn() { let m = 0; for (const k of this.cells.keys()) m = Math.max(m, +k.split(',')[1]); return m; }
  getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
  getDataRange() { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  clearContents() { this.cells.clear(); this.ss.writes++; return this; }
  getFrozenRows() { return this.frozen; }
  setFrozenRows(n) { this.frozen = n; }
  // テスト用：値の表（1行目から）
  rows() { return this.getDataRange().getValues(); }
}

class Spreadsheet {
  constructor(id, name) { this.id = id; this.name = name; this.sheets = []; this.nextId = 500000; this.writes = 0; }
  getId() { return this.id; }
  getSpreadsheetTimeZone() { return 'Asia/Tokyo'; }
  getSheets() { return this.sheets.slice(); }
  getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
  // insertSheet(名前, 位置)：位置は 0 から数える（本物と同じ）。位置を省くといちばん後ろ
  insertSheet(n, index) {
    if (this.getSheetByName(n)) throw new Error('同じ名前のシートがあります：' + n);
    const s = new Sheet(this, n, this.nextId++);
    if (index === undefined) this.sheets.push(s);
    else {
      if (!Number.isInteger(index) || index < 0 || index > this.sheets.length) throw new Error('位置が範囲の外です：' + index);
      this.sheets.splice(index, 0, s);
    }
    return s;
  }
  deleteSheet(sh) { if (this.sheets.length === 1) throw new Error('最後のシートは消せません'); this.sheets = this.sheets.filter((x) => x !== sh); }
  addSheet(n, id, rows) { const s = new Sheet(this, n, id); (rows || []).forEach((row, i) => row.forEach((v, j) => { if (v !== '') s.cells.set((i + 1) + ',' + (j + 1), v); })); this.sheets.push(s); return s; }
}

// ── Drive ──
let fileSeq = 0;
class DFile {
  constructor(name, text, created, mime = 'text/csv') { Object.assign(this, { name, text, created, mime }); this.id = 'f' + (++fileSeq); this.parent = null; this.charsets = []; }
  getName() { return this.name; }
  getId() { return this.id; }
  getMimeType() { return this.mime; }
  getDateCreated() { return this.created; }
  getBlob() { const f = this; return { getDataAsString(cs) { f.charsets.push(cs); return f.text; } }; }
  moveTo(folder) { this.parent.files = this.parent.files.filter((x) => x !== this); folder.files.push(this); this.parent = folder; return this; }
}
class DFolder {
  constructor(name) { this.name = name; this.files = []; this.folders = []; }
  getName() { return this.name; }
  getFoldersByName(n) { return iter(this.folders.filter((f) => f.name === n)); }
  createFolder(n) { const f = new DFolder(n); this.folders.push(f); return f; }
  getFiles() { return iter(this.files.slice()); }
  addFile(f) { f.parent = this; this.files.push(f); return f; }
  sub(n) { return this.folders.find((f) => f.name === n); }
}
function iter(list) { let i = 0; return { hasNext: () => i < list.length, next: () => list[i++] }; }

// ── 実際の形の偽のデータ ──
const DB_ID = '1V9TW_gFlgczeT0DxVwa6yX_p4Kfu3-WOxGYSpNJkHVg';
const STAFF_ID = '1LtYb1feXR6jtIEfxaADLiTEWpPabKJDDlwoS1V-yuG0';
const STAFF_GID = 1944296458;
const SUMMARY_ID = '1X9s713D7PPSKTt1a9C1ZrRuaW9gGGXrkkLnJhWIS5nM';

// 整理済み_M（3行目が見出し）。名前は偽。並びと書き方は実際の形（全角空白・（1月まで）・同じ名前が2行・F＝8 の古い行は「0:00」）
// 月の列：2026/09（10/10 締め）・2026/10（11/10締め）・空の列・見本の組（年月なし）
const M_HEAD = ['', 'F', '雇用区分', '拠点', 'PRJ', '部門', '社員番号', '名前', '入退社年月',
  '総勤務時間', '有給取得時間', '実質勤務時間', '総勤務時間', '有給取得時間', '実質勤務時間', '', '総勤務時間', '有給取得時間', '実質勤務時間'];
// sep・oct：2026/09・2026/10 の実質勤務時間（'' は空）
function mRow(flag, emp, site, dept, no, name, ym, sep, oct) {
  return ['', flag, emp, site, site, dept, no, name, ym, sep, '', sep, oct, '', oct, '', '', '', ''];
}
const STAFF_ROWS = [
  ['0：ファイルなし', '', '', '', '', '', '', '', '', '10/10 締め', '', '', '11/10締め', '', '', '', '← に3列追加', 'ここに締め日を入力する', ''],
  ['', '1：在職中、2：入社予定、3：退職/異動予定、8：他所属、9：退職', '', '', '', '', '', '', '', '2026/09', '', '', '2026/10', '', '', '', '', 'この3列をコピーする', ''],
  M_HEAD,
  mRow('1', 'パート', 'いなべ', '栽培', '900001', '山田 一郎', '', '150:00', '160:00'),
  mRow('1', 'パート', 'いなべ', '出荷', '900002', '鈴木 花子', '', '150:00', '160:00'),
  // F＝9 で拠点が空（拠点が空なので入らない）
  mRow('9', 'パート', '', '栽培', '', '退職 済子', '2026/9', '80:00', ''),
  mRow('1', '社員', '群馬', '栽培', '900003', '佐藤 次郎', '', '170:00', '175:00'),
  mRow('3', 'パート', '群馬', '出荷', '900004', '退職 予定子', '2026/10', '120:00', '100:00'),
  // 同じ名前：F＝8 の古い行（0:00）と F＝1 の行（時間なし）→ F＝1 の行（群馬・事務）
  mRow('8', 'パート', 'いなべ', '栽培', '', '重複 名前', '2026/8', '0:00', '0:00'),
  mRow('1', '社員', '群馬', '事務', '900005', '重複 名前', '', '', ''),
  mRow('2', 'パート', '南丹', '栽培', '', '新人 太郎', '2026/11', '', ''),
  mRow('1', '技能実習生', '南丹', '出荷', '900006', 'NGUYEN　VAN TEST', '', '160:00', '160:00'),
  mRow('8', '技能実習生', 'いなべ', '栽培', '', 'LY　HONG TEST（1月まで）', '', '0:00', '0:00'),
  mRow('1', '技能実習生', '南丹', '栽培', 'V900007', 'LY　HONG TEST（2月以降）', '', '160:00', '160:00'),
];

const GROUP = {
  'いなべ栽培': 'テンフィールズファーム->テンフィールズファーム三重いなべ->テンフィールズファーム三重いなべ（栽培社員）',
  'いなべ出荷': 'テンフィールズファーム->テンフィールズファーム三重いなべ->テンフィールズファーム三重いなべ（出荷パート）',
  '群馬': 'テンフィールズファーム->テンフィールズファーム群馬安中->テンフィールズファーム群馬安中（栽培社員）',
  '南丹': 'テンフィールズファーム->テンフィールズファーム京都南丹->テンフィールズファーム京都南丹（栽培社員）',
  'エンジ': 'エンジニアリング事業部->エンジニアリング事業部（社員）',
};
// CSV の人（CSV の「姓 名」の書き方。CT と空白の入り方が違う人もいる）
const PEOPLE = [
  { name: '山田 一郎', group: GROUP['いなべ栽培'] },
  { name: '鈴木 花子', group: GROUP['いなべ出荷'] },
  { name: '退職 済子', group: GROUP['いなべ栽培'] },
  { name: '佐藤 次郎', group: GROUP['群馬'] },
  { name: '退職 予定子', group: GROUP['群馬'] },
  { name: '重複 名前', group: GROUP['群馬'] },
  { name: '新人 太郎', group: GROUP['南丹'] },
  { name: 'NGUYEN VAN TEST', group: GROUP['南丹'] },
  { name: 'LY HONG TEST', group: GROUP['南丹'] },
  { name: 'エンジ 部員', group: GROUP['エンジ'] },
];
const CSV_HEAD = ['(年月日)', '姓 名', '所属グループ名', '打刻場所', '退勤実時刻', '出勤実時刻', '実労働時間', '所定内労働時間', '所定外労働時間', '休憩時間'];

function ymdSlash(s) { return s.replace(/-/g, '/'); }
function addDays(s, n) { const p = s.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)).toISOString().slice(0, 10); }

/**
 * 見本の CSV の形の文字を作る。from〜to の毎日、people の全員に1行。
 * work(person, date) → null（打刻なし：時刻・時間は空）／{ in, out, hours, brk }（in・out の片方だけ空もあり。brk＝休憩時間、無ければ 1.00）
 */
function makeCsv(from, to, people, work) {
  const q = (v) => '"' + String(v).replace(/"/g, '""') + '"';
  const lines = [CSV_HEAD.map(q).join(',')];
  for (const p of people) {
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const w = work(p, d);
      const row = w
        ? [ymdSlash(d), p.name, p.group, '', w.out || '', w.in || '', w.hours == null ? '' : w.hours, '', '', w.brk != null ? w.brk : (w.hours ? '1.00' : '')]
        : [ymdSlash(d), p.name, p.group, '', '', '', '', '', '', ''];
      lines.push(row.map(q).join(','));
    }
  }
  return lines.join('\r\n') + '\r\n';
}

function makeEnv(opts = {}) {
  const db = new Spreadsheet(DB_ID, 'DB共有_勤怠実績_データ');
  db.addSheet('勤怠実績', 1128608268, [['日次データ取得用']]);
  db.addSheet('JD_202611', 0, []);
  const staffSs = new Spreadsheet(STAFF_ID, 'ファーム勤務時間');
  staffSs.addSheet('整理済み_増減', 11111, [['x']]);
  staffSs.addSheet('整理済み_M', STAFF_GID, STAFF_ROWS);
  const summarySs = new Spreadsheet(SUMMARY_ID, 'DB共有_勤怠実績_集計');
  summarySs.addSheet('シート1', 0, []);

  const parent = new DFolder('勤怠実績');
  if (!opts.noFolders) { const c = parent.createFolder('勤怠CSV'); c.createFolder('済'); }

  const alerts = [];
  const menus = [];
  const state = { answer: 'OK', lockBusy: false, lockHeld: false, now: opts.now || jst(2026, 12, 7, 9, 0) };
  const ui = {
    Button: { OK: 'OK', CANCEL: 'CANCEL' },
    ButtonSet: { OK: 'OK', OK_CANCEL: 'OK_CANCEL' },
    alert(a, b, c) {
      const rec = c === undefined && b === undefined ? { title: '', text: a } : { title: a, text: b, buttons: c };
      alerts.push(rec);
      return rec.buttons === 'OK_CANCEL' ? state.answer : 'OK';
    },
    createMenu(name) { const m = { name, items: [] }; menus.push(m); const o = { addItem(l, f) { m.items.push([l, f]); return o; }, addToUi() {} }; return o; },
  };
  const logs = [];
  const context = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => db,
      openById: (id) => {
        if (id === STAFF_ID) return staffSs;
        if (id === SUMMARY_ID && !opts.noSummary) return summarySs; // opts.noSummary：集計のファイルが開けない
        throw new Error('開けない ID：' + id); },
      getUi: () => ui,
    },
    DriveApp: { getFileById: (id) => { if (id !== DB_ID) throw new Error('知らない ID'); return { getParents: () => iter([parent]) }; } },
    LockService: { getDocumentLock: () => ({ tryLock: () => { if (state.lockBusy) return false; state.lockHeld = true; return true; }, releaseLock: () => { state.lockHeld = false; } }) },
    Utilities: { formatDate: (d, tz, fmt) => fmtJst(d, fmt) },
    console: { log: (m) => logs.push(m) },
  };
  vm.createContext(context);
  const code = fs.readFileSync(path.join(__dirname, '..', '..', 'gas', 'kintai-actual', 'live', 'コード.js'), 'utf8');
  vm.runInContext(code + '\n;this.__adiNow = function(f){ adiNow_ = f; };', context);
  context.__adiNow(() => state.now);

  let created = jst(2026, 12, 1, 8, 0).getTime();
  const csvFolder = () => parent.sub('勤怠CSV');
  return {
    context, db, staffSs, summarySs, parent, alerts, menus, state, logs,
    csvFolder,
    doneFolder: () => csvFolder() && csvFolder().sub('済'),
    /** 「勤怠CSV」に CSV を置く（置いた順に作成日時が進む。at を渡すとその日時） */
    put(name, text, at) { created += 60000; const f = new DFile(name, text, at || new Date(created)); csvFolder().addFile(f); return f; },
    tab: (name) => db.getSheetByName(name),
    summary: () => summarySs.getSheetByName('日別集計'),
  };
}

module.exports = { makeEnv, makeCsv, PEOPLE, GROUP, jst, addDays, STAFF_ROWS };
