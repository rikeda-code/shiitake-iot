// gas/germination-container-blocks.gs を Node で動かすための Apps Script のモック。
// 実際のシートの形に合わせている（2026-12-01 に読み取った形）：
//   書き込み先「コンテナ/日別_○○」：1行目見出し、2行目から20行ずつの号機のかたまり、いちばん下にお手本の空のかたまり。
//     かたまりは A列20行の結合と、B〜Z列の2〜20行目の縦の結合。1行目は B=開始日、C〜Z=「=B2+1」…の式。列は Z（26列）まで。
//   読む元「号機別サマリー」：3行目見出し、4行目から。C=開始日(日付)、F=号機名(式の結果の文字)、I=自社ロット、V=号機番号(文字)。
//   DB共有「号機別_収穫実績集計」（2026-12 に「URL_号機別_収穫実績集計」から名前が変わった）：1行目「出荷量/いなべ/群馬/南丹」、A列に年(数値)、2026年の行に URL。
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const TZ_OFFSET_H = 9; // Asia/Tokyo
function jst(y, m, d) { return new Date(Date.UTC(y, m - 1, d, -TZ_OFFSET_H)); }
function fmtJst(date, fmt) {
  const t = new Date(date.getTime() + TZ_OFFSET_H * 3600000);
  const p = (n) => String(n).padStart(2, '0');
  return fmt.replace('yyyy', t.getUTCFullYear()).replace('MM', p(t.getUTCMonth() + 1)).replace('dd', p(t.getUTCDate()));
}
function colLetter(c) { let s = ''; while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; }

class Sheet {
  constructor(ss, name, maxRows, maxCols) {
    this.ss = ss; this.name = name; this.maxRows = maxRows; this.maxCols = maxCols;
    this.cells = new Map(); this.merges = []; this.floating = []; this.hiddenCols = new Set(); this.frozenRows = 0;
  }
  k(r, c) { return r + ',' + c; }
  cell(r, c) { return this.cells.get(this.k(r, c)) || { v: '', f: '' }; }
  put(r, c, obj) {
    if (r > this.maxRows || c > this.maxCols) throw new Error(`${this.name}: (${r},${c}) はシートの外です`);
    if ((obj.v === '' || obj.v == null) && !obj.f) this.cells.delete(this.k(r, c)); else this.cells.set(this.k(r, c), obj);
  }
  getName() { return this.name; }
  getParent() { return this.ss; }
  getMaxRows() { return this.maxRows; }
  getMaxColumns() { return this.maxCols; }
  getLastRow() { let m = 0; for (const [k, o] of this.cells) if (o.v !== '' || o.f) m = Math.max(m, +k.split(',')[0]); return m; }
  getLastColumn() { let m = 0; for (const [k, o] of this.cells) if (o.v !== '' || o.f) m = Math.max(m, +k.split(',')[1]); return m; }
  getRange(r, c, nr, nc) {
    if (typeof r === 'string') throw new Error('A1 表記はモック未対応');
    return new Range(this, r, c, nr || 1, nc || 1);
  }
  getDataRange() { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  // 行番号の付け替え（セル・結合・式の行番号を、Sheets と同じく一緒に直す）。map(旧行) → 新行
  remapRows(map) {
    const fix = (f) => (f && !f.startsWith('R1C1:') ? f.replace(/([A-Z]+)(\d+)/g, (_, col, rr) => col + map(+rr)) : f);
    const moved = new Map();
    for (const [k, o] of this.cells) { const [r, c] = k.split(',').map(Number); moved.set(this.k(map(r), c), { ...o, f: fix(o.f) }); }
    this.cells = moved;
    this.merges.forEach((m) => { m.r = map(m.r); });
  }
  insertRowsBefore(row, n) {
    this.ss.log.push(['insertRowsBefore', this.name, row, n]);
    this.merges.forEach((m) => { if (m.r < row && m.r + m.nr > row) throw new Error('結合の途中に行を足しています'); });
    this.remapRows((r) => (r >= row ? r + n : r));
    this.maxRows += n;
    // 行を足すと、浮いている物も一緒にずれる（2026-12-02 に本物で確認）
    this.floating.forEach((f) => { if (f.row >= row) f.row += n; });
  }
  // Sheets の moveRows：range の行を、動かす前の行番号 dest の前へ動かす
  moveRows(range, dest) {
    const r = range.r, n = range.nr;
    this.ss.log.push(['moveRows', this.name, r, n, dest]);
    if (dest >= r && dest <= r + n) throw new Error('moveRows の行き先が動かす範囲の中です');
    this.merges.forEach((m) => {
      const inside = m.r >= r && m.r + m.nr <= r + n, outside = m.r + m.nr <= r || m.r >= r + n;
      if (!inside && !outside) throw new Error('結合をまたいで行を動かしています');
    });
    const map = dest < r
      ? (x) => (x >= r && x < r + n ? dest + (x - r) : x >= dest && x < r ? x + n : x)
      : (x) => (x >= r && x < r + n ? dest - n + (x - r) : x >= r + n && x < dest ? x - n : x);
    this.remapRows(map);
    // 浮いている物はついて来ない（2026-12-02 に本物で確認）ので、ここでは何もしない
  }
  getImages() { return this.floating.filter((f) => f.kind === 'image').map((f) => ({ getAnchorCell: () => ({ getRow: () => f.row }) })); }
  getCharts() { return this.floating.filter((f) => f.kind === 'chart').map((f) => ({ getContainerInfo: () => ({ getAnchorRow: () => f.row }) })); }
  getDrawings() { return this.floating.filter((f) => f.kind === 'drawing').map((f) => ({ getContainerInfo: () => ({ getAnchorRow: () => f.row }) })); }
  insertColumnsAfter(col, n) { this.ss.log.push(['insertColumnsAfter', this.name, col, n]); if (col !== this.maxCols) throw new Error('モックは右端への追加だけ'); this.maxCols += n; }
  hideColumns(c) { this.hiddenCols.add(c); }
  appendRow(vals) { const r = this.getLastRow() + 1; vals.forEach((v, i) => this.put(r, i + 1, { v, f: '' })); }
  setFrozenRows(n) { this.frozenRows = n; }
  // テスト用：状態のコピー
  snapshot() {
    return JSON.stringify({ cells: [...this.cells.entries()].sort().map(([k, o]) => [k, o.v instanceof Date ? 'D' + o.v.toISOString() : o.v, o.f]),
      merges: this.merges.map((m) => [m.r, m.c, m.nr, m.nc]).sort(), floating: this.floating.map((f) => [f.kind, f.row]), maxRows: this.maxRows, maxCols: this.maxCols, hidden: [...this.hiddenCols] });
  }
  addMerge(r, c, nr, nc) { this.merges.push({ r, c, nr, nc }); }
}

class Range {
  constructor(sheet, r, c, nr, nc) { Object.assign(this, { sheet, r, c, nr, nc }); }
  getRow() { return this.r; }
  getNumRows() { return this.nr; }
  each(fn) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) fn(this.r + i, this.c + j, i, j); }
  getValues() { const out = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.sheet.cell(this.r + i, this.c + j).v); out.push(row); } return out; }
  getDisplayValues() { return this.getValues().map((row) => row.map((v) => (v instanceof Date ? fmtJst(v, 'yyyy/MM/dd') : String(v)))); }
  setValue(v) { this.each((r, c) => this.sheet.put(r, c, { v, f: '' })); return this; }
  setValues(vals) { this.each((r, c, i, j) => this.sheet.put(r, c, { v: vals[i][j], f: '' })); return this; }
  setFormulaR1C1(f) { this.each((r, c) => this.sheet.put(r, c, { v: '', f: 'R1C1:' + f })); return this; }
  getMergedRanges() {
    return this.sheet.merges.filter((m) => m.r < this.r + this.nr && m.r + m.nr > this.r && m.c < this.c + this.nc && m.c + m.nc > this.c)
      .map((m) => new Range(this.sheet, m.r, m.c, m.nr, m.nc));
  }
  copyTo(dest) {
    const s = this.sheet; const d = dest.sheet;
    if (s !== d) throw new Error('モックは同じシート内のコピーだけ');
    const dr = dest.r - this.r, dc = dest.c - this.c;
    const tmp = [];
    this.each((r, c) => tmp.push([r + dr, c + dc, { ...s.cell(r, c) }]));
    // 貼り付け先の結合を外し、元の範囲の中にある結合を写す（Sheets の PASTE_NORMAL と同じ）
    d.merges = d.merges.filter((m) => !(m.r >= dest.r && m.r < dest.r + this.nr && m.c >= dest.c && m.c < dest.c + this.nc));
    const inside = s.merges.filter((m) => m.r >= this.r && m.r + m.nr <= this.r + this.nr && m.c >= this.c && m.c + m.nc <= this.c + this.nc);
    inside.forEach((m) => d.merges.push({ r: m.r + dr, c: m.c + dc, nr: m.nr, nc: m.nc }));
    tmp.forEach(([r, c, o]) => d.put(r, c, o.f && !o.f.startsWith('R1C1:') ? { v: '', f: shiftA1(o.f, dr, dc) } : o));
  }
}
function shiftA1(f, dr) { return f.replace(/([A-Z]+)(\d+)/g, (_, col, row) => col + (+row + dr)); }

class Spreadsheet {
  constructor(id, tz) { this.id = id; this.tz = tz || 'Asia/Tokyo'; this.sheets = []; this.log = []; this.active = null; }
  addSheet(name, maxRows, maxCols) { const s = new Sheet(this, name, maxRows, maxCols); this.sheets.push(s); return s; }
  getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
  getSpreadsheetTimeZone() { return this.tz; }
  getActiveSheet() { return this.active; }
  insertSheet(name) { return this.addSheet(name, 1000, 26); }
}

// ── 実際の形に合わせた書き込み先のシート ─────────────────────────
// blocks: [{label, date, key?, memo?}]（上から）。お手本はその下。maxRows は実際の行数。
// withKeys：AA列（取込キー、非表示）がある形（いなべ・群馬は 2026-12-02 時点でこの形）
function makeTargetSheet(ss, name, blocks, maxRows, withKeys) {
  const sh = ss.addSheet(name, maxRows, withKeys ? 27 : 26);
  sh.put(1, 1, { v: '', f: '' });
  for (let d = 1; d <= 25; d++) sh.put(1, d + 1, { v: 'day' + d, f: '' });
  if (withKeys) { sh.put(1, 27, { v: '取込キー', f: '' }); sh.hiddenCols.add(27); }
  const addBlock = (row, b) => {
    sh.addMerge(row, 1, 20, 1);
    for (let c = 2; c <= 26; c++) sh.addMerge(row + 1, c, 19, 1);
    if (b.label) sh.put(row, 1, { v: b.label, f: '' });
    if (b.date) {
      sh.put(row, 2, { v: b.date, f: '' });
      for (let c = 3; c <= 26; c++) sh.put(row, c, { v: '', f: `=${colLetter(c - 1)}${row}+1` });
    }
    if (withKeys && b.key) sh.put(row, 27, { v: b.key, f: '' });
    if (b.memo) sh.put(row + 1, 4, { v: b.memo, f: '' }); // かたまりの中のメモ（写真の代わり。セルの中身として一緒に動く）
  };
  blocks.forEach((b, i) => addBlock(2 + i * 20, b));
  addBlock(2 + blocks.length * 20, { key: 'お手本' }); // お手本
  return sh;
}

// ── 読む元（号機別サマリー）──────────────────────────────────
// rows: [{c: Date|''|'#REF!', f, i, v}]
function makeSourceSpreadsheet(id, site, rows) {
  const ss = new Spreadsheet(id);
  const sh = ss.addSheet('号機別サマリー', 220, 25);
  const head = ['拠点', '担当者名', '栽培開始日', '栽培終了日/栽培日', '栽培日数', '号機', '栽培開始月', '栽培終了月', '自社ロット'];
  head.forEach((h, i) => sh.put(3, i + 1, { v: h, f: '' }));
  sh.put(3, 22, { v: '号機番号', f: '' }); sh.put(3, 23, { v: 'ロット名', f: '' });
  rows.forEach((r, i) => {
    const row = 4 + i;
    sh.put(row, 1, { v: site, f: '' });
    sh.put(row, 3, { v: r.c, f: '' });
    sh.put(row, 4, { v: r.c instanceof Date ? r.c : '', f: '' });
    sh.put(row, 6, { v: r.f, f: '' });
    sh.put(row, 9, { v: r.i || '', f: '' });
    sh.put(row, 10, { v: 2520, f: '' });
    sh.put(row, 22, { v: r.v, f: '' });
    sh.put(row, 23, { v: r.w || '七河L3', f: '' });
  });
  return ss;
}

const URLS = {
  'いなべ': 'https://docs.google.com/spreadsheets/d/1TWOwAAFlV4ufYwaicbWGZ_Agv3ZF-rbDXZQDxYqHAiQ/edit?gid=378282486#gid=378282486',
  '群馬': 'https://docs.google.com/spreadsheets/d/1oNBFKF2_mRCqs3uxHXwjCQP3ymLY42nyzTYtpRzXM0A/edit?gid=656600112#gid=656600112',
  '南丹': 'https://docs.google.com/spreadsheets/d/1bAdmTLPGtwn6JH6C16m2nzr3RJhZpgAuSMaVtIL1aRc/edit?gid=112178575#gid=112178575',
};
// sheetName：DB共有のタブ名（古い名前で試すときに渡す）
function makeDbShare(sheetName) {
  const ss = new Spreadsheet('1Hy74BTGp25GwOiomNeYCFQWD3jkdFKDa5aJ6FETP9Tg');
  const sh = ss.addSheet(sheetName || '号機別_収穫実績集計', 1004, 26);
  ['出荷量', 'いなべ', '群馬', '南丹'].forEach((v, i) => sh.put(1, i + 1, { v, f: '' }));
  sh.put(2, 1, { v: 2025, f: '' });
  sh.put(3, 1, { v: 2026, f: '' });
  sh.put(3, 2, { v: URLS['いなべ'], f: '' }); sh.put(3, 3, { v: URLS['群馬'], f: '' }); sh.put(3, 4, { v: URLS['南丹'], f: '' });
  sh.put(4, 1, { v: 2027, f: '' });
  return ss;
}
function idOf(url) { return url.match(/\/d\/([a-zA-Z0-9_-]+)/)[1]; }

// ── GAS を読み込んで動かす ─────────────────────────────────────
// opts: { target, files: {id: Spreadsheet}, buttons: ['OK'|'CANCEL'...], now: Date }
function loadGas(opts) {
  const alerts = [];
  const buttons = (opts.buttons || []).slice();
  const ui = {
    ButtonSet: { OK_CANCEL: 'OK_CANCEL', YES_NO: 'YES_NO' },
    Button: { OK: 'OK', CANCEL: 'CANCEL', YES: 'YES', NO: 'NO' },
    alert(title, msg, set) {
      alerts.push({ title, msg: msg === undefined ? null : msg, set: set || null });
      if (set === 'OK_CANCEL' || set === 'YES_NO') { const b = buttons.shift(); if (!b) throw new Error('確認画面が出たがボタンの指定が無い：' + title); if ((set === 'YES_NO') !== (b === 'YES' || b === 'NO')) throw new Error('ボタンの種類が違う：' + set + ' / ' + b); return b; }
      return 'OK';
    },
    createMenu(name) { const m = { name, items: [], addItem(l, f) { m.items.push([l, f]); return m; }, addToUi() { alerts.menu = m; } }; return m; },
  };
  let locked = false;
  const RealDate = Date;
  const now = opts.now || jst(2026, 12, 1);
  class FakeDate extends RealDate { constructor(...a) { if (a.length === 0) super(now.getTime()); else super(...a); } static now() { return now.getTime(); } }
  const ctx = {
    Date: FakeDate,
    SpreadsheetApp: {
      getUi: () => ui,
      getActiveSpreadsheet: () => opts.target,
      openById: (id) => { if (!opts.files[id]) throw new Error('openById: ' + id + ' はモックに無い'); return opts.files[id]; },
      flush() {},
    },
    LockService: { getDocumentLock: () => ({ tryLock: () => (locked ? false : (locked = true)), releaseLock: () => { locked = false; } }) },
    Session: { getActiveUser: () => ({ getEmail: () => 'tester@example.com' }), getEffectiveUser: () => ({ getEmail: () => 'tester@example.com' }) },
    Utilities: { formatDate: (d, tz, fmt) => { if (tz !== 'Asia/Tokyo') throw new Error('tz'); return fmtJst(d, fmt); } },
    console,
  };
  // 読む元の Date をモックの Date と同じものに見せる（instanceof のため）
  for (const f of Object.values(opts.files)) for (const s of f.sheets) for (const [, o] of s.cells) if (o.v instanceof RealDate) Object.setPrototypeOf(o.v, FakeDate.prototype);
  for (const s of opts.target.sheets) for (const [, o] of s.cells) if (o.v instanceof RealDate) Object.setPrototypeOf(o.v, FakeDate.prototype);
  vm.createContext(ctx);
  const code = fs.readFileSync(path.join(__dirname, '..', '..', 'gas', 'germination-container-blocks.gs'), 'utf8');
  vm.runInContext(code + '\n;this.__api = { onOpen, gcbImport, gcbSort };', ctx);
  return { api: ctx.__api, alerts, jst: (y, m, d) => { const x = jst(y, m, d); Object.setPrototypeOf(x, FakeDate.prototype); return x; } };
}

module.exports = { Spreadsheet, makeTargetSheet, makeSourceSpreadsheet, makeDbShare, URLS, idOf, loadGas, jst, fmtJst };
