// gas/harvest-weekly-actual.gs を Node で動かすための Apps Script のモック。
// 実際のシートの形に合わせている（2026-12-02 に読み取った形。2026-12-07 に「実績（15日まで）」の行を足した形）：
//   書き込み先「収穫予実_進捗」：いなべ 2〜10行、群馬 12〜20行、南丹 22〜30行（1行あけ）。
//     かたまりの行：拠点名（m/dMRP の式）／対象週（B=2026/11/9 の日付、C から右は「=B3+7」の式）／１回目・２回目（式）／
//     実績（値。B〜D に入っている）／実績（15日まで）（値。空）／差異/１回目・差異/２回目・差/1回目−2回目（式）。
//     B〜G 列（11/9〜12/14）まで。列は 210 列
//     100行目から下：補助の表（メインを式で読む）
//   DB共有「収穫管理表」（URL 一覧）：1行目「収穫管理表/いなべ/群馬/南丹」、A列は年月の1日の日付、B〜D に URL
//   各月の収穫管理表「総計」：1行目「総収穫量表」、2行目「月目標…」、3行目見出し「日付,,秀品(kg),優品(kg),袋品(kg),日別総収量,パック品率」、
//     4〜34行目が 1〜31日（A列は 2022/10/1 などの古い日付で、日だけを使う）、35行目は空、36行目「合計(kg)」
//   DB共有「号機別_収穫実績集計」：1行目「（空）/いなべ/群馬/南丹」、A列は年（2025・2026・2027 の文字）、2026 の行に本物の URL
//   各拠点の担当号機収穫管理（2026-12-07 に読み取った形）：
//     「_取込_明細」1行目見出し（日付・拠点・号機・回次・作業者・秀M…袋2・合計・形式・キー・日付値・秀品計…袋計の23列）。
//       日付は日付の値（2026/12/01）、号機は「11」の文字、合計は数字
//     「_取込_台帳」1行目見出し（拠点・号機・ロット記号・ロット名・菌床投入日・廃棄日・菌床数…の15列）。菌床投入日は「2026-11-24」の文字
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const TZ_OFFSET_H = 9; // Asia/Tokyo
function jst(y, m, d) { return new Date(Date.UTC(y, m - 1, d, -TZ_OFFSET_H)); }
function fmtJst(date, fmt) {
  const t = new Date(date.getTime() + TZ_OFFSET_H * 3600000);
  const p = (n) => String(n).padStart(2, '0');
  if (fmt === 'd') return String(t.getUTCDate());
  return fmt.replace('yyyy', t.getUTCFullYear()).replace('MM', p(t.getUTCMonth() + 1)).replace('dd', p(t.getUTCDate()));
}
function colNum(s) { let n = 0; for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64; return n; }
function colLetter(c) { let s = ''; while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; }
// 式の相対参照の列を dc だけずらす（$ 付きの列はずらさない）。"..." の中は触らない
function shiftFormula(f, dc) {
  return f.split('"').map((part, i) => (i % 2 ? part : part.replace(/(?<![A-Za-z_$])(\$?)([A-Z]{1,3})(\$?)(\d+)(?![A-Za-z_(])/g,
    (all, d1, col, d2, row) => (d1 ? all : colLetter(colNum(col) + dc) + d2 + row)))).join('"');
}

class Sheet {
  constructor(ss, name, maxRows, maxCols) {
    this.ss = ss; this.name = name; this.maxRows = maxRows; this.maxCols = maxCols;
    this.cells = new Map(); this.frozenRows = 0;
  }
  k(r, c) { return r + ',' + c; }
  cell(r, c) { return this.cells.get(this.k(r, c)) || { v: '', f: '', note: '' }; }
  put(r, c, obj) {
    if (r > this.maxRows || c > this.maxCols) throw new Error(`${this.name}: (${r},${c}) はシートの外です`);
    this.cells.set(this.k(r, c), { v: '', f: '', note: '', fmt: '', ...obj });
  }
  // 「=B3+7」の形だけ計算する（ほかの式は入れておいた値をそのまま返す）
  value(r, c, depth = 0) {
    const o = this.cell(r, c);
    const m = o.f && o.f.match(/^=\$?([A-Z]+)\$?(\d+)\+(\d+)$/);
    if (m && depth < 300) {
      const base = this.value(+m[2], colNum(m[1]), depth + 1);
      return base instanceof Date ? new Date(base.getTime() + (+m[3]) * 86400000) : '';
    }
    return o.v;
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
  insertColumnsAfter(col, n) {
    this.ss.log.push(['insertColumnsAfter', this.name, col, n]);
    if (col !== this.maxCols) throw new Error('モックはいちばん右に足すときだけ対応');
    this.maxCols += n;
  }
  appendRow(vals) { const r = this.getLastRow() + 1; vals.forEach((v, i) => this.put(r, i + 1, { v })); }
  setFrozenRows(n) { this.frozenRows = n; }
  snapshot() { return JSON.stringify([...this.cells.entries()].sort()) + '|' + this.maxCols; }
}

class Range {
  constructor(sheet, r, c, nr, nc) {
    if (r < 1 || c < 1 || r + nr - 1 > sheet.maxRows || c + nc - 1 > sheet.maxCols) throw new Error(`${sheet.name}: 範囲 (${r},${c},${nr},${nc}) がシートの外です`);
    this.s = sheet; this.r = r; this.c = c; this.nr = nr; this.nc = nc;
  }
  each(fn) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) fn(this.r + i, this.c + j, i, j); }
  getValues() { const out = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.s.value(this.r + i, this.c + j)); out.push(row); } return out; }
  getValue() { return this.s.value(this.r, this.c); }
  getNote() { return this.s.cell(this.r, this.c).note; }
  getFormula() { return this.s.cell(this.r, this.c).f; }
  setValue(v) { this.s.ss.log.push(['setValue', this.s.name, this.r, this.c, v]); this.each((r, c) => this.s.put(r, c, { ...this.s.cell(r, c), v, f: '' })); return this; }
  setValues(vals) { this.each((r, c, i, j) => this.s.put(r, c, { ...this.s.cell(r, c), v: vals[i][j], f: '' })); return this; }
  setFormula(f) { this.s.ss.log.push(['setFormula', this.s.name, this.r, this.c, f]); this.each((r, c) => this.s.put(r, c, { ...this.s.cell(r, c), v: '', f })); return this; }
  setNote(n) { this.each((r, c) => this.s.put(r, c, { ...this.s.cell(r, c), note: n })); return this; }
  clearContent() { this.each((r, c) => this.s.put(r, c, { ...this.s.cell(r, c), v: '', f: '' })); return this; }
  clearNote() { this.each((r, c) => this.s.put(r, c, { ...this.s.cell(r, c), note: '' })); return this; }
  // 値・式（相対参照はずらす）・メモ・書式を写す
  copyTo(dest) {
    this.s.ss.log.push(['copyTo', this.s.name, this.r, this.c, this.nr, this.nc, dest.r, dest.c]);
    const dc = dest.c - this.c; const dr = dest.r - this.r;
    if (dr !== 0) throw new Error('モックは同じ行への写しだけ対応');
    const src = []; this.each((r, c) => src.push([r, c, { ...this.s.cell(r, c) }]));
    src.forEach(([r, c, o]) => dest.s.put(r, c + dc, { ...o, f: o.f ? shiftFormula(o.f, dc) : '' }));
  }
}

class Spreadsheet {
  constructor(id, name, log) { this.id = id; this.name = name; this.sheets = []; this.log = log; }
  add(name, rows, cols) { const s = new Sheet(this, name, rows, cols); this.sheets.push(s); return s; }
  getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
  insertSheet(n) { this.log.push(['insertSheet', n]); return this.add(n, 1000, 26); }
  getSpreadsheetTimeZone() { return 'Asia/Tokyo'; }
  getId() { return this.id; }
}

// ── 実際の値（2026-12-02 に読み取った「総計」の日別総収量。1〜31日）──
const DAILY = {
  'いなべ': {
    '2026-11': [704.35, 780.11, 902.75, 901.05, 781.05, 687.70, 749.55, 651.50, 598.43, 750.20, 814.80, 727.71, 720.55, 844.37, 641.41,
      612.54, 852.65, 1030.00, 1046.76, 743.55, 641.69, 709.70, 658.15, 502.95, 850.68, 630.43, 743.50, 494.49, 779.50, 976.89, 0],
    '2026-12': [847.90].concat(Array(30).fill(0)),
  },
  '群馬': {
    '2026-11': [665.10, 791.30, 564.20, 430.70, 549.10, 489.40, 519.10, 538.90, 692.00, 665.05, 666.90, 855.95, 976.65, 865.75, 917.70,
      984.40, 1020.30, 685.50, 920.10, 752.95, 410.10, 451.85, 550.65, 721.35, 838.90, 875.85, 921.65, 557.80, 590.50, 511.85, 0],
    '2026-12': [846.10, 378.25].concat(Array(29).fill(0)),
  },
  '南丹': {
    '2026-11': [525.50, 524.20, 770.60, 845.20, 1003.75, 847.45, 965.40, 669.08, 566.70, 604.63, 692.70, 767.20, 686.60, 635.80, 590.35,
      716.55, 908.05, 702.95, 755.90, 845.00, 717.64, 546.40, 477.85, 736.45, 734.50, 803.60, 855.85, 720.85, 639.90, 627.30, 0],
    '2026-12': [1112.90].concat(Array(30).fill(0)),
  },
};
// 本物の URL の ID（DB共有「収穫管理表」の 2026/11・2026/12 の行）
const IDS = {
  'いなべ': { '2026-11': '112uC5NkTslp_O0bpDFUR8HXGJ9IwK9seRMSAunv2sPs', '2026-12': '1eoaBMdV3nojDeV-gk6u1-V_wyurw-auoquQuAKse_yc' },
  '群馬': { '2026-11': '1yPWnAAf9L7_BG_E9LvUIhl72xW6-xAaKJePEsPGEFdo', '2026-12': '1BiptWzW7hxsn9U-UypsDW5tonqveHQh-TULRsw_OPw8' },
  '南丹': { '2026-11': '1tgwohUlhAtUdZbenHmMZk9WM7YyDgWyNqB5eX-If7m4', '2026-12': '1hLK_4SN5HSt9Sn4ykw7KcnAzN37sq6P_krZEER0r7qs' },
};
const DB_ID = '1Hy74BTGp25GwOiomNeYCFQWD3jkdFKDa5aJ6FETP9Tg';
const SITES = ['いなべ', '群馬', '南丹'];

// 実績の今の値（B=11/9週、C=11/16週、D=11/23週）
const ACTUALS = {
  'いなべ': [5097.47, 5636.89, 4659.70],
  '群馬': [5640.00, 5225.20, 5056.70],
  '南丹': [4543.98, 5182.49, 4958.25],
};

function buildTarget(ss) {
  const sh = ss.add('収穫予実_進捗', 1004, 210);
  SITES.forEach((site, i) => {
    const top = 2 + i * 10; // 2, 12, 22
    const wk = top + 1;
    const labels = [site, '対象週', '１回目', '２回目', '実績', '実績（15日まで）', '差異/１回目', '差異/２回目', '差/1回目−2回目'];
    labels.forEach((l, j) => sh.put(top + j, 1, { v: l }));
    sh.put(top + 4, 1, { v: '実績', note: '出典：DB共有「URL_収穫管理表」…（元からあるメモ）' });
    for (let c = 2; c <= 7; c++) {
      const L = colLetter(c); const P = colLetter(c - 1);
      sh.put(top, c, { f: `=IF(${L}${top + 2}="","",TEXT(${L}${wk}-11,"m/d")&"MRP")`, v: 'x/xMRP' });
      if (c === 2) sh.put(wk, c, { v: jst(2026, 11, 9), fmt: 'yyyy/m/d' });
      else sh.put(wk, c, { f: `=${P}${wk}+7`, fmt: 'yyyy/m/d' });
      sh.put(top + 2, c, { f: `=LET(wk,${L}$${wk},rowA,8,dt,wk-11,nm,TEXT(dt,"m/d")&"MRP",IF(nm="","",1))`, v: 6000 });
      sh.put(top + 3, c, { f: `=LET(wk,${L}$${wk},rowA,8,dt,wk-4,nm,TEXT(dt,"m/d")&"MRP",IF(nm="","",1))`, v: 5000 });
      const a = ACTUALS[site][c - 2];
      sh.put(top + 4, c, { v: a == null ? '' : a, fmt: '#,##0.00' });
      sh.put(top + 5, c, { v: '', fmt: '#,##0.00' });
      sh.put(top + 6, c, { f: `=IF(OR(${L}${top + 4}="",${L}${top + 2}=""),"",${L}${top + 4}-${L}${top + 2})` });
      sh.put(top + 7, c, { f: `=IF(OR(${L}${top + 4}="",${L}${top + 3}=""),"",${L}${top + 4}-${L}${top + 3})` });
      sh.put(top + 8, c, { f: `=IF(OR(${L}${top + 2}="",${L}${top + 3}=""),"",${L}${top + 2}-${L}${top + 3})` });
    }
  });
  // 補助の表（100行目から下）：メインの表を式で読む
  sh.put(100, 1, { v: '補助：週' });
  sh.put(101, 1, { v: 'いなべ 実績' });
  for (let c = 2; c <= 30; c++) { sh.put(100, c, { f: `=IF(${colLetter(c)}3="","",${colLetter(c)}3)` }); sh.put(101, c, { f: `=${colLetter(c)}6` }); }
  return sh;
}

function buildMonth(id, site, month, log, opts) {
  const ss = new Spreadsheet(id, `収穫管理表 ${site} ${month}`, log);
  const extra = opts.extraCol ? 1 : 0; // 見出しで列を探すことを確かめるため、列を1つ足した形も作れる
  const sh = ss.add('総計', 1000, 30);
  sh.put(1, 1, { v: '総収穫量表' });
  sh.put(2, 1, { v: '月目標「1日600kg」' });
  const head = ['日付', '', '秀品(kg)', '優品(kg)', '袋品(kg)'].concat(extra ? ['メモ'] : []).concat(['日別総収量', 'パック品率']);
  head.forEach((h, j) => sh.put(3, j + 1, { v: h }));
  const days = (opts.daily || DAILY)[site][month];
  for (let d = 1; d <= 31; d++) {
    const r = 3 + d;
    sh.put(r, 1, { v: jst(2022, 10, d) }); // 古い年月のまま。日だけ使う
    const total = days[d - 1];
    sh.put(r, 3, { v: Math.round(total * 0.75 * 100) / 100, f: '=IFERROR(INDIRECT(...P35),0)' });
    sh.put(r, 4, { v: 0, f: '=IFERROR(INDIRECT(...R35),0)' });
    sh.put(r, 5, { v: Math.round((total - Math.round(total * 0.75 * 100) / 100) * 100) / 100, f: '=IFERROR(...T35)+IFERROR(...V35)' });
    if (extra) sh.put(r, 6, { v: 'x' });
    sh.put(r, 6 + extra, { v: total, f: `=C${r}+D${r}+E${r}` });
    sh.put(r, 7 + extra, { v: total ? 0.75 : '', f: `=IF(F${r}=0,"",(C${r}+D${r})/F${r})` });
  }
  sh.put(36, 1, { v: '合計(kg)' });
  sh.put(36, 3, { v: 16694.49 });
  sh.put(37, 1, { v: '現状総合合計(kg)' });
  return ss;
}

function buildDb(log, opts) {
  const ss = new Spreadsheet(DB_ID, 'DB共有', log);
  ss.add('収穫_秀優比率', 10, 10);
  if (opts.unitUrlSheetName !== null) {
    const u = ss.add(opts.unitUrlSheetName || '号機別_収穫実績集計', 1004, 26);
    ['', ...SITES].forEach((v, j) => u.put(1, j + 1, { v }));
    ['2025', '2026', '2027'].forEach((y, i) => {
      u.put(2 + i, 1, { v: y });
      if (y !== '2026') return;
      SITES.forEach((site, j) => {
        if (opts.dropUnitUrl === site) return;
        u.put(2 + i, 2 + j, { v: 'https://docs.google.com/spreadsheets/d/' + UNIT_IDS[site] + '/edit?gid=1#gid=1' });
      });
    });
  }
  const sh = ss.add(opts.urlSheetName || '収穫管理表', 100, 10);
  ['収穫管理表'].concat(SITES).forEach((v, j) => sh.put(1, j + 1, { v }));
  const months = [['2026-10', 2026, 10], ['2026-11', 2026, 11], ['2026-12', 2026, 12], ['2027-01', 2027, 1]];
  months.forEach(([key, y, m], i) => {
    sh.put(2 + i, 1, { v: jst(y, m, 1) });
    SITES.forEach((site, j) => {
      const id = (IDS[site] || {})[key];
      if (!id) return;
      if (opts.dropUrl && opts.dropUrl.site === site && opts.dropUrl.month === key) return;
      sh.put(2 + i, 2 + j, { v: `https://docs.google.com/spreadsheets/d/${id}/edit?gid=676064999#gid=676064999` });
    });
  });
  return ss;
}

// ── 担当号機収穫管理（_取込_明細・_取込_台帳）──
const UNIT_IDS = {
  'いなべ': '1TWOwAAFlV4ufYwaicbWGZ_Agv3ZF-rbDXZQDxYqHAiQ',
  '群馬': '1oNBFKF2_mRCqs3uxHXwjCQP3ymLY42nyzTYtpRzXM0A',
  '南丹': '1bAdmTLPGtwn6JH6C16m2nzr3RJhZpgAuSMaVtIL1aRc',
};
const DETAIL_HEAD = ['日付', '拠点', '号機', '回次', '作業者', '秀M', '優M', '秀L', '優L', '秀2L', '優2L', '袋1', '袋2', '合計', '形式', 'キー',
  '日付値', '秀品計', '優品計', 'M計', 'L計', '2L計', '袋計'];
const LEDGER_HEAD = ['拠点', '号機', 'ロット記号', 'ロット名', '菌床投入日', '廃棄日', '菌床数', '廃棄数', '栽培日数', '状態', '異常', '1回目開始',
  '選択キー', '実効終了日', '選択キー(新しい順)'];
// 台帳：[号機, 菌床投入日, 廃棄日]。号機 7 は同じ号機を2回使っている（10/20 投入の古い分と 12/3 投入の新しい分）
const LEDGER = [
  ['7', '2026-10-20', '2026-12-02'],
  ['7', '2026-12-03', ''],
  ['12', '2026-11-27', ''],
  ['32', '2026-11-24', ''],
  ['35', '2026-11-08', ''],
];
// 明細：[日付, 号機, 合計kg]。（ ）は投入日を1日目とした日目
const DETAIL = [
  ['2026-11-16', '35', 100],      // 35：9日目 → 15日まで
  ['2026-11-22', '35', 50],       // 35：15日目 → 15日まで（さかい目）
  ['2026-11-23', '35', 40],       // 35：16日目 → 16日以降
  ['2026-11-17', '7', 20],        // 7（10/20 投入）：29日目
  ['2026-11-28', '7', 10],        // 7：40日目
  ['2026-11-25', '99', 5],        // 台帳に無い号機 → 15日までに入れない
  ['2026-11-30', '35', 30],       // 35：23日目
  ['2026-11-30', '32', 120.5],    // 32（11/24 投入）：7日目
  ['2026-12-01', '32', 300.25],   // 8日目
  ['2026-12-02', '32', 150],      // 9日目
  ['2026-12-02', '12', 4.7],      // 12（11/27 投入）：6日目
  ['2026-12-02', '7', 8],         // 7：12/3 投入より前なので 10/20 投入の分（44日目）
  ['2026-12-03', '32', 999],      // まだ来ていない日（12/2 に押したときは足さない）
  ['2026-11-15', '35', 70],       // 前の週（8日目）。11/16週には入らない
];
// 拠点ごとに値を変える（群馬は2倍、南丹は3倍）
const UNIT_SCALE = { 'いなべ': 1, '群馬': 2, '南丹': 3 };

function buildUnit(site, log, opts) {
  const ss = new Spreadsheet(UNIT_IDS[site], '26/' + site + '担当号機収穫管理', log);
  ss.add('号機別サマリー', 220, 25);
  const dName = (opts.detailName && opts.detailName[site]) || '_取込_明細';
  const lName = (opts.ledgerName && opts.ledgerName[site]) || '_取込_台帳';
  const d = ss.add(dName, 26000, 23);
  DETAIL_HEAD.forEach((h, j) => d.put(1, j + 1, { v: h }));
  (opts.detail || DETAIL).forEach(([day, unit, kg], i) => {
    const v = Math.round(kg * UNIT_SCALE[site] * 100) / 100;
    const date = jst(+day.slice(0, 4), +day.slice(5, 7), +day.slice(8, 10));
    const row = [date, site, unit, '1回目収穫（日本産）', '担当', 0, 0, 0, 0, 0, 0, 0, 0, v, '新8列', unit + '|' + day,
      jst(+day.slice(0, 4), +day.slice(5, 7), +day.slice(8, 10)), v, 0, 0, 0, 0, 0];
    row.forEach((x, j) => d.put(2 + i, j + 1, { v: x }));
  });
  const l = ss.add(lName, 3000, 15);
  LEDGER_HEAD.forEach((h, j) => l.put(1, j + 1, { v: h }));
  LEDGER.forEach(([unit, start, end], i) => {
    const row = [site, unit, '', '七河L3', start, end, '2,520', '', '', end ? '終了' : '栽培中', '', '', unit + ' (' + start + ') 七河L3', end || '2026-12-07', ''];
    row.forEach((x, j) => l.put(2 + i, j + 1, { v: x }));
  });
  return ss;
}

/**
 * 環境を作り、GAS を読み込む。
 * opts: now(Date), answers(['OK'|'CANCEL'…]), lockBusy, daily(上書きの値), extraCol, dropUrl{site,month}, urlSheetName,
 *       unitUrlSheetName（null で作らない）, dropUnitUrl(拠点), detailName/ledgerName {拠点: シート名}, detail(明細の上書き)
 */
function makeEnv(opts = {}) {
  const log = [];
  const target = new Spreadsheet('TARGET', '菌床発注量決定プロセス', log);
  const sheet = buildTarget(target);
  target.add('2026.11', 50, 41);
  const files = { [DB_ID]: buildDb(log, opts) };
  SITES.forEach((site) => Object.keys(IDS[site]).forEach((m) => { files[IDS[site][m]] = buildMonth(IDS[site][m], site, m, log, opts); }));
  SITES.forEach((site) => { files[UNIT_IDS[site]] = buildUnit(site, log, opts); });
  const opened = [];
  const alerts = [];
  const answers = (opts.answers || ['OK']).slice();
  const menus = [];
  let lockHeld = false;
  let lockReleased = 0;

  const Button = { OK: 'OK', CANCEL: 'CANCEL', YES: 'YES', NO: 'NO' };
  const ui = {
    ButtonSet: { OK: 'BS_OK', OK_CANCEL: 'BS_OK_CANCEL', YES_NO: 'BS_YES_NO' },
    Button,
    alert(a, b, c) {
      const rec = b === undefined ? { title: '', msg: a, buttons: null } : { title: a, msg: b, buttons: c };
      alerts.push(rec);
      if (rec.buttons === 'BS_OK_CANCEL') return Button[answers.shift() || 'OK'];
      return Button.OK;
    },
    createMenu(name) {
      const m = { name, items: [] };
      menus.push(m);
      const api = { addItem(label, fn) { m.items.push([label, fn]); return api; }, addSeparator() { return api; }, addToUi() { return api; } };
      return api;
    },
  };
  const context = {
    console,
    Date, // モックの日付と GAS の instanceof Date をそろえる
    SpreadsheetApp: {
      getUi: () => ui,
      getActiveSpreadsheet: () => target,
      openById: (id) => { opened.push(id); if (!files[id]) throw new Error('開けません: ' + id); return files[id]; },
      flush: () => {},
    },
    LockService: {
      getDocumentLock: () => ({
        tryLock: () => { if (opts.lockBusy) return false; lockHeld = true; return true; },
        releaseLock: () => { lockHeld = false; lockReleased++; },
      }),
    },
    Session: { getActiveUser: () => ({ getEmail: () => 'tester@example.com' }), getEffectiveUser: () => ({ getEmail: () => '' }) },
    Utilities: { formatDate: (d, tz, fmt) => fmtJst(d, fmt) },
  };
  vm.createContext(context);
  const code = fs.readFileSync(path.join(__dirname, '..', '..', 'gas', 'harvest-weekly-actual.gs'), 'utf8');
  vm.runInContext(code, context);
  const now = opts.now || new Date(Date.UTC(2026, 11, 2, 10 - TZ_OFFSET_H, 30)); // 2026-12-02 10:30 JST
  vm.runInContext('hwaNow_ = function () { return __NOW__; };', Object.assign(context, { __NOW__: now }));
  return { context, target, sheet, files, opened, alerts, menus, log, ui, lock: () => ({ lockHeld, lockReleased }) };
}

module.exports = { makeEnv, jst, fmtJst, colLetter, DAILY, IDS, SITES, ACTUALS, TZ_OFFSET_H, UNIT_IDS, UNIT_SCALE, DETAIL };
