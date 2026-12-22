// ファーム温度集計表の GAS（gas/data-platform/50_温度集計表.gs と、比べるための 51_温度CSV取込）を
// Node で動かすための Apps Script のモック。実際のスプレッドシートには読み書きしない。
//
// 形は 2026-12-03 に読み取った本物に合わせている。
//   温度集計表「郡馬」：1行目 A=day B=時間 C〜=「10(12/2)L3」の見出し。2行目 = day1 8:00 から1時間ずつ下へ。
//                       行数 2002（getMaxRows）。温度は数値、未入力は空。
//   号機別サマリー：1・2行目は題と説明、3行目が見出し（拠点/担当者名/栽培開始日/栽培終了日/栽培日/栽培日数/号機…）、
//                   4行目から。栽培開始日・栽培終了日は日付（栽培中の終了日は =NOW() で今日）。号機は「10(12/2)七河L3」。
//   Govee の CSV：1行目「タイムスタンプの間隔は 60 min 分に1回, 温度_摂氏度,相対湿度」、
//                 2行目から「2026-11-30 10:48:00,15.3,99.9」。ファイル名「群馬　9(日立)_export_202612022300.csv」。
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const 温度集計表ID = '13-pcuNp-QHVz4RlwpdzagoC_ComuZHl5uonBBX9KvYY';
const 担当号機 = {
  'いなべ': 'summary-inabe',
  '群馬': 'summary-gunma',
  '南丹': 'summary-nantan',
};

// 列番号 → A1 の列名
function colName(i) {
  let s = '';
  while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
  return s;
}

class Sheet {
  constructor(name, rows, maxRows) {
    this.name = name;
    this.maxRows = maxRows || rows.length;
    this.rows = [];
    const width = Math.max(...rows.map(r => r.length), 1);
    for (let r = 0; r < this.maxRows; r++) {
      const src = rows[r] || [];
      const row = [];
      for (let c = 0; c < width; c++) row.push(src[c] === undefined ? '' : src[c]);
      this.rows.push(row);
    }
    this.ops = [];   // 何をしたかの記録（テストで見る）
    this.meta = this.rows.map(r => r.map(() => ({ bg: '#ffffff', note: '' })));   // セルの背景色・メモ
  }
  // 列の挿入・移動・削除を、値と色・メモの両方に同じようにする
  _each(fn) { fn(this.rows, () => ''); fn(this.meta, () => ({ bg: '#ffffff', note: '' })); }
  getName() { return this.name; }
  width() { return this.rows[0].length; }
  getMaxRows() { return this.maxRows; }
  getMaxColumns() { return this.width(); }
  getLastColumn() {
    let last = 0;
    this.rows.forEach(r => r.forEach((v, i) => { if (v !== '' && v !== null) last = Math.max(last, i + 1); }));
    return last;
  }
  getLastRow() {
    let last = 0;
    this.rows.forEach((r, i) => { if (r.some(v => v !== '' && v !== null)) last = i + 1; });
    return last;
  }
  ensure(row, col) {
    while (this.rows.length < row) {
      this.rows.push(new Array(this.width()).fill(''));
      this.meta.push(this.rows[0].map(() => ({ bg: '#ffffff', note: '' })));
    }
    if (this.rows.length > this.maxRows) this.maxRows = this.rows.length;
    if (col > this.width()) {
      this.rows.forEach(r => { while (r.length < col) r.push(''); });
      this.meta.forEach(r => { while (r.length < col) r.push({ bg: '#ffffff', note: '' }); });
    }
  }
  getRange(row, col, nr, nc) {
    if (typeof row === 'string') throw new Error('A1 表記は未対応');
    if (this.strict && (row + (nr || 1) - 1 > this.maxRows || col + (nc || 1) - 1 > this.width())) {
      throw new Error('範囲がシートの外: ' + this.name + ' ' + row + '行' + col + '列 から ' + (nr || 1) + '×' + (nc || 1) + '（シートは ' + this.maxRows + '×' + this.width() + '）');
    }
    return new Range(this, row, col, nr || 1, nc || 1);
  }
  insertColumnBefore(col) {
    this._each((g, e) => g.forEach(r => r.splice(col - 1, 0, e())));
    this.ops.push('insertColumnBefore(' + col + ')');
  }
  insertColumnAfter(col) {
    this._each((g, e) => g.forEach(r => r.splice(col, 0, e())));
    this.ops.push('insertColumnAfter(' + col + ')');
  }
  // Sheets の moveColumns：dest は動かす前の列番号で数える
  moveColumns(range, dest) {
    const s = range.col, n = range.nc;
    this._each(g => g.forEach(r => {
      const part = r.splice(s - 1, n);
      const at = dest > s ? dest - 1 - n : dest - 1;
      r.splice(at, 0, ...part);
    }));
    this.ops.push('moveColumns(' + colName(s) + ' → ' + dest + ')');
  }
  insertRowsAfter(row, n) { this.ensure(this.rows.length + n, 1); this.maxRows = this.rows.length; }
  insertColumnsAfter(col, n) { this.ensure(1, this.width() + n); }
  deleteColumn(col) {
    this._each(g => g.forEach(r => r.splice(col - 1, 1)));
    this.ops.push('deleteColumn(' + colName(col) + ')');
  }
  clear() { this.rows.forEach(r => r.fill('')); }
  clearContents() { this.rows.forEach(r => r.fill('')); }
  setFrozenRows() {}
  setColumnWidth() {}
  // テスト用：見出しのセルの色とメモ
  headerBg(header) { const c = this.colOf(header); return c > 0 ? this.meta[0][c - 1].bg : undefined; }
  headerNote(header) { const c = this.colOf(header); return c > 0 ? this.meta[0][c - 1].note : undefined; }
  // テスト用：1行目の見出し（C列から）
  headers() { return this.rows[0].slice(2).filter(v => v !== ''); }
  colOf(header) { return this.rows[0].indexOf(header) + 1; }
  column(header) {
    const c = this.colOf(header);
    if (c < 1) throw new Error('列がない: ' + header);
    return this.rows.slice(1).map(r => r[c - 1]);
  }
  countFilled(header) { return this.column(header).filter(v => v !== '' && v !== null).length; }
}

class Range {
  constructor(sheet, row, col, nr, nc) { Object.assign(this, { sheet, row, col, nr, nc }); }
  getValues() {
    this.sheet.ensure(this.row + this.nr - 1, this.col + this.nc - 1);
    const out = [];
    for (let r = 0; r < this.nr; r++) {
      const row = [];
      for (let c = 0; c < this.nc; c++) {
        const v = this.sheet.rows[this.row - 1 + r][this.col - 1 + c];
        row.push(v instanceof Date ? new v.constructor(v.getTime()) : v);
      }
      out.push(row);
    }
    return out;
  }
  getValue() { return this.getValues()[0][0]; }
  _meta(k) {
    this.sheet.ensure(this.row + this.nr - 1, this.col + this.nc - 1);
    const out = [];
    for (let r = 0; r < this.nr; r++) {
      const row = [];
      for (let c = 0; c < this.nc; c++) row.push(this.sheet.meta[this.row - 1 + r][this.col - 1 + c][k]);
      out.push(row);
    }
    return out;
  }
  _setMeta(k, v) {
    this.sheet.ensure(this.row + this.nr - 1, this.col + this.nc - 1);
    for (let r = 0; r < this.nr; r++) for (let c = 0; c < this.nc; c++) this.sheet.meta[this.row - 1 + r][this.col - 1 + c][k] = v;
    return this;
  }
  getBackgrounds() { return this._meta('bg'); }
  getNotes() { return this._meta('note'); }
  getNote() { return this._meta('note')[0][0]; }
  setBackground(v) { return this._setMeta('bg', v === null ? '#ffffff' : v); }
  setNote(v) { return this._setMeta('note', v === null ? '' : String(v)); }
  clearContent() {
    this.sheet.ensure(this.row + this.nr - 1, this.col + this.nc - 1);
    for (let r = 0; r < this.nr; r++) for (let c = 0; c < this.nc; c++) this.sheet.rows[this.row - 1 + r][this.col - 1 + c] = '';
    return this;
  }
  setValues(vals) {
    if (vals.length !== this.nr || vals[0].length !== this.nc) throw new Error('setValues の大きさが範囲と違う');
    this.sheet.ensure(this.row + this.nr - 1, this.col + this.nc - 1);
    for (let r = 0; r < this.nr; r++) for (let c = 0; c < this.nc; c++) this.sheet.rows[this.row - 1 + r][this.col - 1 + c] = vals[r][c];
    return this;
  }
  setValue(v) { return this.setValues([[v]]); }
  copyTo(dest, opt) {
    if (!(opt && opt.formatOnly)) throw new Error('書式以外の写しは未対応');
    this.sheet.ops.push('copyFormat(' + colName(this.col) + ' → ' + colName(dest.col) + ')');
  }
  setFontWeight() { return this; }
  setNumberFormat() { return this; }
}

class Spreadsheet {
  constructor(sheets) { this.sheets = sheets; }
  getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; }
  getSheets() { return this.sheets; }
  // strictSize のときは本物と同じく 1000行・26列で作り、範囲がシートの外ならエラーにする
  insertSheet(n) {
    const s = this.strictSize ? new Sheet(n, [new Array(26).fill('')], 1000) : new Sheet(n, [['']], 1);
    s.strict = !!this.strictSize;
    this.sheets.push(s); return s;
  }
  deleteSheet(s) { this.sheets = this.sheets.filter(x => x !== s); }
}

// ── データを作る ──

const HOURS = 2001;   // 2行目〜2002行目
// 温度集計表のタブ。cols = [{ h: '10(12/2)L3', temps: { 0: 12.3, ... } または 数 }]
function tempSheet(tab, cols) {
  const rows = [['day', '時間'].concat(cols.map(c => c.h))];
  for (let i = 0; i < HOURS; i++) {
    const day = Math.floor(i / 24) + 1, hour = (8 + i) % 24;
    rows.push(['day' + day, hour + ':00:00'].concat(cols.map(() => '')));
  }
  cols.forEach((c, j) => {
    const t = typeof c.temps === 'number' ? fill(c.temps, 15 + j / 10) : (c.temps || {});
    Object.keys(t).forEach(k => { rows[1 + Number(k)][2 + j] = t[k]; });
  });
  return new Sheet(tab, rows, 1 + HOURS);
}
// 先頭から n 時間分の温度
function fill(n, base) { const o = {}; for (let i = 0; i < n; i++) o[i] = Math.round((base + Math.sin(i / 5)) * 10) / 10; return o; }

function d(s) { const m = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/); return new Date(+m[1], +m[2] - 1, +m[3]); }
// 号機別サマリー。list = [['10(12/2)七河L3', '2026/12/02', 終了日 or ''（栽培中）]] を新しい順に
function summarySheet(site, list, today) {
  const rows = [
    ['号機別 収穫実績集計', '', '', '栽培終了時はD列の関数を消して終了日を入力してください'],
    ['菌床投入日の新しい順　／　B列 担当者名・I列 自社ロット は手入力　／　予定量 660g/菌床'],
    ['拠点', '担当者名', '栽培開始日', '栽培終了日/栽培日', '栽培日数', '号機', '栽培開始月', '栽培終了月', '自社ロット', '菌床数'],
  ];
  // 4つ目（省略可）は H列「栽培終了月」の値。省略すると、終了日があればその月の1日の日付（表示は「2026/11」）、無ければ空
  list.forEach(([名, 開始, 終了, 終了月]) => {
    const s = d(開始), e = 終了 ? d(終了) : new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const h = 終了月 !== undefined ? 終了月 : (終了 ? new Date(e.getFullYear(), e.getMonth(), 1) : '');
    rows.push([site, '', s, e, Math.round((e - s) / 86400000), 名, new Date(s.getFullYear(), s.getMonth(), 1), h, '', 2520]);
  });
  return new Sheet('号機別サマリー', rows, rows.length);
}

// Govee の CSV。from から n 時間、毎時 minute 分の記録
function goveeCsv(from, n, minute, base) {
  const lines = ['タイムスタンプの間隔は 60 min 分に1回, 温度_摂氏度,相対湿度'];
  for (let i = 0; i < n; i++) {
    const t = new Date(from.getTime() + i * 3600000);
    t.setMinutes(minute || 0);
    const p = x => String(x).padStart(2, '0');
    const v = Math.round((base + Math.cos(i / 7)) * 10) / 10;
    lines.push(`${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}:00,${v},95.0`);
  }
  return lines.join('\n');
}
function csvValue(from, i, base) { return Math.round((base + Math.cos(i / 7)) * 10) / 10; }

// ── GAS を読み込んで動かす ──

// files: gas/data-platform/ や tests/temperature/fixtures/ の .gs。today: 「今日」の日時
function load(files, env) {
  const today = env.today;
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length === 0) super(today.getTime()); else super(...a); }
    static now() { return today.getTime(); }
  }
  // GAS の getValues が返す日付は、そのスクリプトの Date と同じもの（instanceof Date が通る）にする
  Object.values(env.books).forEach(b => b.getSheets().forEach(s => s.rows.forEach(r => r.forEach((v, i) => {
    if (v instanceof RealDate && !(v instanceof FakeDate)) r[i] = new FakeDate(v.getTime());
  }))));
  const logs = [];
  const ctx = {
    Date: FakeDate, Math, JSON, String, Number, Object, Array, RegExp, Error, isNaN, parseFloat, parseInt,
    console,
    担当号機,
    SpreadsheetApp: {
      openById(id) { const s = env.books[id]; if (!s) throw new Error('openById: 無い ID ' + id); return s; },
      open(file) { return file.book; },
      create(n) { const b = new Spreadsheet([new Sheet('シート1', [['']], 1)]); env.logBook = b; return b; },
    },
    DriveApp: {
      getFilesByName(n) {
        const list = n === '_自動実行ログ' && env.logBook ? [{ book: env.logBook }] : [];
        let i = 0;
        return { hasNext: () => i < list.length, next: () => list[i++] };
      },
    },
    GmailApp: {
      search() {
        return (env.mails || []).map(m => ({
          getMessages: () => [{
            getDate: () => new FakeDate(m.date.getTime()),
            getAttachments: () => m.files.map(f => ({ getName: () => f.name, getDataAsString: () => f.text })),
          }],
        }));
      },
    },
    Utilities: {
      parseCsv(text) { return text.split(/\r?\n/).filter(l => l !== '').map(l => l.split(',')); },
      formatDate(dt, tz, fmt) {
        const p = x => String(x).padStart(2, '0');
        return fmt.replace('yyyy', dt.getFullYear()).replace('MM', p(dt.getMonth() + 1)).replace('dd', p(dt.getDate()))
          .replace('HH', p(dt.getHours())).replace('mm', p(dt.getMinutes()))
          .replace(/\bM\b/, dt.getMonth() + 1).replace(/\bd\b/, dt.getDate()).replace(/\bH\b/, dt.getHours());
      },
    },
    記録: msg => logs.push(String(msg)),
    PropertiesService: {
      getScriptProperties() {
        env.props = env.props || {};
        return {
          getProperty: k => (k in env.props ? env.props[k] : null),
          setProperty: (k, v) => { env.props[k] = String(v); },
          deleteProperty: k => { delete env.props[k]; },
        };
      },
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Session: { getActiveUser: () => ({ getEmail: () => 'test@example.com' }) },
    HtmlService: {
      createHtmlOutput(html) {
        return { html, getContent() { return html; }, setTitle() { return this; }, addMetaTag() { return this; } };
      },
    },
    ContentService: { createTextOutput: s => ({ getContent: () => s }) },
  };
  vm.createContext(ctx);
  files.forEach(f => vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: path.basename(f) }));
  ctx.__logs = logs;
  return ctx;
}

module.exports = { Sheet, Spreadsheet, tempSheet, summarySheet, goveeCsv, csvValue, fill, load, 温度集計表ID, 担当号機, colName, d };
