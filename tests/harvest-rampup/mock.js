// gas/harvest-rampup.gs（メニュー「🔴収穫予実」＞「最盛期の更新」）を Node で動かすための Apps Script のモック。
// gas/harvest-weekly-actual.gs と同じプロジェクトなので、2つのファイルを同じ場所に読み込む。
// 読む元は 2026-12-24 に読み取った実際の形と値に合わせている：
//   目標「シート1」（target_sheet1_2026-12-24.json）：1行目 C列「標準工程(800g/菌床)」・D列「kg換算」・J列「マイルストーン」、
//     2〜61行目の A列が 1〜60、C列が累計 g/菌床（数字）。62行目は D列だけ（25.2）。J〜M列にマイルストーンの表
//   DB共有「号機別_収穫実績集計」：1行目「（空）/いなべ/群馬/南丹」、A列は年（2025・2026・2027）、2026 の行に本物の URL
//   各拠点の担当号機収穫管理「経過日×号機」（real_units_2026-12-24.json）：
//     1行目 A「コンテナ × 経過日　立ち上がり比較（菌床投入から60日以内）」、2行目 A「表示→」B「1日の収穫量(kg)」D「注水」E「散水(8~16h)」、
//     3行目は空、4行目が見出し：A 号機・B 菌床投入日・C ロット名・D 菌床数・E 担当者・F 収穫量合計(kg)・G 1菌床当り(g)・
//     H〜BO 1日目〜60日目（「表示→」で中身が変わる）・BQ 号機・BR ロット名・BS 投入日・BT 廃棄日・BU 菌床数・BV 状態・
//     BW 実効終了日・BX 表示日数・CA「日別kg(内部)」（CA〜EH が1日目〜60日目の kg）・EK 注水散水キー(内部)・EL 種別・EN 注水散水フラグ(内部)
//     5〜49行目に号機（投入日の新しい順。最大45台）。投入日・実効終了日は「2026-12-19」の文字、菌床数は数字。
//     表示日数より後の日は空（''）。50行目から下は A列が空で EK・EL 列だけ入っている
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const TZ_OFFSET_H = 9; // Asia/Tokyo
function jst(y, m, d, hh = 0, mm = 0) { return new Date(Date.UTC(y, m - 1, d, hh - TZ_OFFSET_H, mm)); }
function fmtJst(date, fmt) {
  const t = new Date(date.getTime() + TZ_OFFSET_H * 3600000);
  const p = (n) => String(n).padStart(2, '0');
  return fmt.replace('yyyy', t.getUTCFullYear()).replace('MM', p(t.getUTCMonth() + 1)).replace('dd', p(t.getUTCDate()))
    .replace(/\bM\b/, String(t.getUTCMonth() + 1)).replace(/\bd\b/, String(t.getUTCDate()))
    .replace('H', String(t.getUTCHours())).replace('mm', p(t.getUTCMinutes()));
}
function colNum(s) { let n = 0; for (const ch of s) n = n * 26 + ch.charCodeAt(0) - 64; return n; }
function colLetter(c) { let s = ''; while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); } return s; }

// 書式が「@」（文字）でないセルに入れると、Sheets が数字・日付に変えてしまう文字
function autoConverts(v) {
  if (typeof v !== 'string') return false;
  return /^\s*[-+]?\d[\d,]*(\.\d+)?\s*%?\s*$/.test(v) || /^\s*\d{1,4}[-\/.]\d{1,2}([-\/.]\d{1,4})?\s*$/.test(v);
}

class Sheet {
  constructor(ss, name, maxRows, maxCols) {
    this.ss = ss; this.name = name; this.maxRows = maxRows; this.maxCols = maxCols;
    this.cells = new Map(); this.merges = []; this.charts = []; this.frozenRows = 0;
  }
  k(r, c) { return r + ',' + c; }
  cell(r, c) { return this.cells.get(this.k(r, c)) || { v: '', fmt: '' }; }
  put(r, c, obj) {
    if (r > this.maxRows || c > this.maxCols) throw new Error(`${this.name}: (${r},${c}) はシートの外です`);
    this.cells.set(this.k(r, c), { v: '', fmt: '', ...obj });
  }
  value(r, c) { return this.cell(r, c).v; }
  getName() { return this.name; }
  getIndex() { return this.ss.sheets.indexOf(this) + 1; }
  getParent() { return this.ss; }
  getMaxRows() { return this.maxRows; }
  getMaxColumns() { return this.maxCols; }
  insertRowsAfter(r, n) { this.ss.log.push(['insertRowsAfter', this.name, r, n]); this.maxRows += n; }
  insertColumnsAfter(c, n) { this.ss.log.push(['insertColumnsAfter', this.name, c, n]); this.maxCols += n; }
  getLastRow() { let m = 0; for (const [k, o] of this.cells) if (o.v !== '') m = Math.max(m, +k.split(',')[0]); return m; }
  getLastColumn() { let m = 0; for (const [k, o] of this.cells) if (o.v !== '') m = Math.max(m, +k.split(',')[1]); return m; }
  getRange(r, c, nr, nc) {
    if (typeof r === 'string') throw new Error('A1 表記はモック未対応');
    return new Range(this, r, c, nr || 1, nc || 1);
  }
  getDataRange() { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  clear() { this.ss.log.push(['clear', this.name]); this.cells.clear(); return this; }
  appendRow(vals) { const r = this.getLastRow() + 1; vals.forEach((v, i) => this.put(r, i + 1, { v })); }
  setFrozenRows(n) { this.frozenRows = n; }
  getCharts() { return this.charts.slice(); }
  removeChart(ch) { this.ss.log.push(['removeChart', this.name, ch.id]); this.charts = this.charts.filter((x) => x !== ch); }
  insertChart(ch) { this.ss.log.push(['insertChart', this.name, ch.id]); this.charts.push(ch); }
  newChart() {
    const sheet = this;
    const spec = { type: null, ranges: [], options: {}, numHeaders: null, position: null };
    const b = {
      setChartType(t) { spec.type = t; return b; },
      addRange(r) { if (r.s !== sheet) throw new Error('ほかのシートの範囲'); spec.ranges.push({ r: r.r, c: r.c, nr: r.nr, nc: r.nc }); return b; },
      setNumHeaders(n) { spec.numHeaders = n; return b; },
      setOption(k, v) { spec.options[k] = JSON.parse(JSON.stringify(v)); return b; },
      setPosition(row, col, ox, oy) { spec.position = [row, col, ox, oy]; return b; },
      build() { return { id: 'chart' + (++sheet.ss.chartSeq.n), ...spec }; },
    };
    return b;
  }
  // 中身・書式・結合・グラフを文字にする（触っていないことを確かめる）
  snapshot() {
    return JSON.stringify([[...this.cells.entries()].sort(), this.merges, this.charts.map((c) => c.id), this.maxRows, this.maxCols, this.frozenRows]);
  }
}

class Range {
  constructor(sheet, r, c, nr, nc) {
    if (r < 1 || c < 1 || nr < 1 || nc < 1 || r + nr - 1 > sheet.maxRows || c + nc - 1 > sheet.maxCols) {
      throw new Error(`${sheet.name}: 範囲 (${r},${c},${nr},${nc}) がシートの外です`);
    }
    this.s = sheet; this.r = r; this.c = c; this.nr = nr; this.nc = nc;
  }
  each(fn) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) fn(this.r + i, this.c + j, i, j); }
  getValues() { const out = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push(this.s.value(this.r + i, this.c + j)); out.push(row); } return out; }
  getValue() { return this.s.value(this.r, this.c); }
  getNumberFormat() { return this.s.cell(this.r, this.c).fmt; }
  write(r, c, v) {
    const o = this.s.cell(r, c);
    if (o.fmt !== '@' && autoConverts(v)) this.s.ss.autoConverted.push([this.s.name, r, c, v]);
    this.s.put(r, c, { ...o, v });
  }
  setValue(v) { this.each((r, c) => this.write(r, c, v)); return this; }
  setValues(vals) {
    if (vals.length !== this.nr || vals.some((row) => row.length !== this.nc)) {
      throw new Error(`${this.s.name}: setValues の大きさが範囲と違います（${this.nr}×${this.nc}）`);
    }
    this.each((r, c, i, j) => this.write(r, c, vals[i][j]));
    return this;
  }
  setNumberFormat(f) { this.each((r, c) => this.s.put(r, c, { ...this.s.cell(r, c), fmt: f })); return this; }
  setFontWeight(w) { this.each((r, c) => this.s.put(r, c, { ...this.s.cell(r, c), bold: w })); return this; }
  setBackground(b) { this.each((r, c) => this.s.put(r, c, { ...this.s.cell(r, c), bg: b })); return this; }
  setHorizontalAlignment(a) { this.each((r, c) => this.s.put(r, c, { ...this.s.cell(r, c), align: a })); return this; }
  overlaps(m) { return !(m.r + m.nr - 1 < this.r || this.r + this.nr - 1 < m.r || m.c + m.nc - 1 < this.c || this.c + this.nc - 1 < m.c); }
  merge() {
    if (this.s.merges.some((m) => this.overlaps(m))) throw new Error(`${this.s.name}: 結合済みのセルに重ねて結合しようとしました`);
    this.s.merges.push({ r: this.r, c: this.c, nr: this.nr, nc: this.nc });
    return this;
  }
  breakApart() { this.s.merges = this.s.merges.filter((m) => !this.overlaps(m)); return this; }
}

class Spreadsheet {
  constructor(id, name, log) { this.id = id; this.name = name; this.sheets = []; this.log = log; this.autoConverted = []; this.chartSeq = { n: 0 }; }
  add(name, rows, cols) { const s = new Sheet(this, name, rows, cols); this.sheets.push(s); return s; }
  getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
  getSheets() { return this.sheets.slice(); }
  insertSheet(n, index) {
    this.log.push(['insertSheet', n, index]);
    if (this.getSheetByName(n)) throw new Error('同じ名前のシートがあります: ' + n);
    const s = new Sheet(this, n, 1000, 26);
    if (index === undefined) this.sheets.push(s); else this.sheets.splice(index, 0, s);
    return s;
  }
  moveToEnd(n) { const s = this.getSheetByName(n); this.sheets = this.sheets.filter((x) => x !== s).concat([s]); }
  getSpreadsheetTimeZone() { return 'Asia/Tokyo'; }
  getId() { return this.id; }
}

// ── 実際の値 ──
const REAL = JSON.parse(fs.readFileSync(path.join(__dirname, 'real_units_2026-12-24.json'), 'utf8'));
const TARGET_ROWS = JSON.parse(fs.readFileSync(path.join(__dirname, 'target_sheet1_2026-12-24.json'), 'utf8'));
const DB_ID = '1Hy74BTGp25GwOiomNeYCFQWD3jkdFKDa5aJ6FETP9Tg';
const TARGET_ID = '1dpQb5V29H5LUcuMr1gDscLSKRic8k8zMbP97d-xMCFI';
const SITES = ['いなべ', '群馬', '南丹'];
const UNIT_IDS = {
  'いなべ': '1TWOwAAFlV4ufYwaicbWGZ_Agv3ZF-rbDXZQDxYqHAiQ',
  '群馬': '1oNBFKF2_mRCqs3uxHXwjCQP3ymLY42nyzTYtpRzXM0A',
  '南丹': '1bAdmTLPGtwn6JH6C16m2nzr3RJhZpgAuSMaVtIL1aRc',
};
const PREV_YEAR_IDS = { 'いなべ': 'PREV_INABE', '群馬': 'PREV_GUNMA', '南丹': 'PREV_NANTAN' };
// 2027 年の担当号機収穫管理（opts.year2027 で中身を渡したときだけ、DB共有の 2027 の行に URL を入れる）
const Y2027_IDS = { 'いなべ': 'Y2027_INABE', '群馬': 'Y2027_GUNMA', '南丹': 'Y2027_NANTAN' };
// 号機の行：[号機, 菌床投入日, ロット名, 菌床数, 廃棄日, 状態, 実効終了日, 表示日数, 日ごとの kg（1日目〜。表示日数まで）]
const ROW = { unit: 0, start: 1, lot: 2, beds: 3, discard: 4, state: 5, end: 6, shown: 7, daily: 8 };

function buildTargetFile(log, opts) {
  const ss = new Spreadsheet(TARGET_ID, '標準工程', log);
  const sh = ss.add(opts.targetTab || 'シート1', 1000, 26);
  const rows = opts.targetRows || TARGET_ROWS;
  rows.forEach((row, i) => row.forEach((v, j) => {
    if (v === '') return;
    const n = Number(v);
    sh.put(i + 1, j + 1, { v: i > 0 && j <= 3 && v.trim() !== '' && !isNaN(n) ? n : v });
  }));
  return ss;
}

function buildDb(log, opts) {
  const ss = new Spreadsheet(DB_ID, 'DB共有', log);
  ss.add('収穫管理表', 100, 10);
  const u = ss.add('号機別_収穫実績集計', 1004, 26);
  ['', ...SITES].forEach((v, j) => u.put(1, j + 1, { v }));
  [2025, 2026, 2027].forEach((y, i) => {
    u.put(2 + i, 1, { v: y });
    SITES.forEach((site, j) => {
      if (y === 2026 && !(opts.drop2026Url || []).includes(site)) u.put(2 + i, 2 + j, { v: 'https://docs.google.com/spreadsheets/d/' + UNIT_IDS[site] + '/edit?gid=378282486#gid=378282486' });
      if (y === 2027 && opts.year2027 && opts.year2027[site]) u.put(2 + i, 2 + j, { v: 'https://docs.google.com/spreadsheets/d/' + Y2027_IDS[site] + '/edit?gid=1#gid=1' });
      if (y === 2025 && opts.prevYearUrls) u.put(2 + i, 2 + j, { v: 'https://docs.google.com/spreadsheets/d/' + PREV_YEAR_IDS[site] + '/edit' });
    });
  });
  return ss;
}

// 「経過日×号機」の中身を作る。rows は REAL の形
function buildUnitTab(ss, site, rows, opts) {
  const sh = ss.add(opts.tabName && opts.tabName[site] || '経過日×号機', 1000, 144);
  const view = (opts.view && opts.view[site]) || REAL[site].view;
  sh.put(1, 1, { v: 'コンテナ × 経過日　立ち上がり比較（菌床投入から60日以内）' });
  sh.put(2, 1, { v: '表示→' }); sh.put(2, 2, { v: view }); sh.put(2, 4, { v: '注水' }); sh.put(2, 5, { v: '散水(8~16h)' });
  const head = { 1: '号機', 2: '菌床投入日', 3: 'ロット名', 4: '菌床数', 5: '担当者', 6: '収穫量合計(kg)', 7: '1菌床当り(g)',
    69: '号機', 70: 'ロット名', 71: '投入日', 72: '廃棄日', 73: '菌床数', 74: '状態', 75: '実効終了日', 76: '表示日数',
    79: '日別kg(内部)', 141: '注水散水キー(内部)', 142: '種別', 144: '注水散水フラグ(内部)' };
  for (let k = 1; k <= 60; k++) head[7 + k] = k + '日目';
  if (opts.dropDailyHead && opts.dropDailyHead[site]) delete head[79];
  if (opts.renameHead && opts.renameHead[site]) Object.assign(head, opts.renameHead[site]);
  Object.keys(head).forEach((c) => sh.put(4, +c, { v: head[c] }));
  rows.slice(0, 45).forEach((row, i) => {
    const r = 5 + i;
    const beds = row[ROW.beds];
    const shown = row[ROW.shown];
    const daily = row[ROW.daily];
    const total = daily.reduce((a, b) => a + (b === '' ? 0 : b), 0);
    const left = [row[ROW.unit], row[ROW.start], row[ROW.lot], beds, '担当者A', total, beds ? total * 1000 / beds : ''];
    left.forEach((v, j) => sh.put(r, j + 1, { v }));
    let cum = 0;
    for (let k = 1; k <= 60; k++) {
      const d = k <= shown ? (daily[k - 1] === undefined ? 0 : daily[k - 1]) : '';
      cum += d === '' ? 0 : d;
      // H〜BO：表示の切り替えで変わる
      let disp = d;
      if (d !== '') {
        if (view === '1菌床当り(g)') disp = d * 1000 / beds;
        else if (view === '累計(kg)') disp = cum;
        else if (view !== '1日の収穫量(kg)') disp = cum * 1000 / beds;
      }
      sh.put(r, 7 + k, { v: disp });
      sh.put(r, 78 + k, { v: d });
    }
    [row[ROW.unit], row[ROW.lot], row[ROW.start], row[ROW.discard], beds, row[ROW.state], row[ROW.end], shown]
      .forEach((v, j) => sh.put(r, 69 + j, { v }));
  });
  // 50行目から下：注水散水キー（内部）だけ
  for (let r = 50; r <= 60; r++) { sh.put(r, 141, { v: '9|2026-07-' + (r - 40) }); sh.put(r, 142, { v: 1 }); }
  return sh;
}

function buildUnit(id, site, log, opts) {
  const ss = new Spreadsheet(id, '26/' + site + '担当号機収穫管理', log);
  ss.add('号機別サマリー', 220, 25);
  const rows = id === Y2027_IDS[site] ? opts.year2027[site]
    : ((opts.rows && opts.rows[site]) || REAL[site].rows).concat((opts.extraRows && opts.extraRows[site]) || []);
  if (!(opts.dropTab && opts.dropTab[site]) && !(opts.dropTabIds || []).includes(id)) buildUnitTab(ss, site, rows, opts);
  ss.add('経過日×号機(旧)', 100, 30).put(1, 1, { v: '古い表' });
  ss.add('_取込_明細', 100, 23).put(1, 1, { v: '日付' });
  ss.add('_取込_台帳', 100, 15).put(1, 1, { v: '拠点' });
  return ss;
}

// 書き込み先（菌床発注量決定プロセス）。タブの並びは例（本物の並びはコードからは使わない）
function buildBook(log, opts) {
  const ss = new Spreadsheet('BOOK', '菌床発注量決定プロセス', log);
  const a = ss.add('2026.11', 50, 41); a.put(1, 1, { v: '2026.11 の表' });
  if (!opts.noProgress) {
    const p = ss.add('収穫予実_進捗', 1004, 210);
    p.put(2, 1, { v: 'いなべ' }); p.put(3, 1, { v: '対象週' }); p.put(6, 1, { v: '実績' }); p.put(6, 2, { v: 5097.47 });
    p.charts.push({ id: 'progress-chart-1' });
  }
  const l = ss.add('実績取込ログ', 1000, 8);
  ['日時', '押した人', '拠点', '週', '値', '今までの値', 'メモ', '実績（15日まで）'].forEach((v, j) => l.put(1, j + 1, { v }));
  [jst(2026, 12, 22, 9), 'someone@example.com', 'いなべ', '2026/12/21', 1234.5, 1000, '〜12/22 までの合計（途中）', 300].forEach((v, j) => l.put(2, j + 1, { v }));
  ss.add('メモ', 100, 10).put(1, 1, { v: 'ほかのシート' });
  return ss;
}

/**
 * 環境を作り、2つの GAS を読み込む。
 * opts: now(Date), lockBusy, targetFails, targetTab, targetRows, rows/extraRows {拠点: [...]}, view {拠点: 表示},
 *       dropDailyHead {拠点: true}, renameHead {拠点: {列: 見出し}}, dropTab {拠点: true}, tabName, noProgress, prevYearUrls,
 *       year2027 {拠点: 2027 年のファイルの号機の行}, drop2026Url [拠点], dropTabIds [ファイルの ID]
 */
function makeEnv(opts = {}) {
  const log = [];
  const book = buildBook(log, opts);
  const files = { [DB_ID]: buildDb(log, opts) };
  if (!opts.targetFails) files[TARGET_ID] = buildTargetFile(log, opts);
  SITES.forEach((site) => { files[UNIT_IDS[site]] = buildUnit(UNIT_IDS[site], site, log, opts); });
  SITES.forEach((site) => { files[PREV_YEAR_IDS[site]] = buildUnit(PREV_YEAR_IDS[site], site, log, opts); });
  SITES.forEach((site) => { if (opts.year2027 && opts.year2027[site]) files[Y2027_IDS[site]] = buildUnit(Y2027_IDS[site], site, log, opts); });
  const opened = [];
  const alerts = [];
  const menus = [];
  let lockReleased = 0;
  const ui = {
    ButtonSet: { OK: 'BS_OK', OK_CANCEL: 'BS_OK_CANCEL' },
    Button: { OK: 'OK', CANCEL: 'CANCEL' },
    alert(a, b, c) { alerts.push(b === undefined ? { title: '', msg: a } : { title: a, msg: b, buttons: c }); return 'OK'; },
    createMenu(name) {
      const m = { name, items: [] };
      menus.push(m);
      const api = { addItem(label, fn) { m.items.push([label, fn]); return api; }, addSeparator() { return api; }, addToUi() { return api; } };
      return api;
    },
  };
  const context = {
    console,
    Date,
    SpreadsheetApp: {
      getUi: () => ui,
      getActiveSpreadsheet: () => book,
      openById: (id) => { opened.push(id); if (!files[id]) throw new Error('開けません: ' + id); return files[id]; },
      flush: () => {},
    },
    Charts: { ChartType: { LINE: 'LINE', COMBO: 'COMBO', SCATTER: 'SCATTER' } },
    LockService: {
      getDocumentLock: () => ({
        tryLock: () => !opts.lockBusy,
        releaseLock: () => { lockReleased++; },
      }),
    },
    Session: { getActiveUser: () => ({ getEmail: () => 'tester@example.com' }), getEffectiveUser: () => ({ getEmail: () => '' }) },
    Utilities: { formatDate: (d, tz, fmt) => fmtJst(d, fmt) },
  };
  vm.createContext(context);
  // Apps Script と同じように、2つのファイルを同じ場所に読み込む（新しいファイルを先にしても動くことを確かめるため、順番を変えられる）
  const files2 = ['harvest-weekly-actual.gs', 'harvest-rampup.gs'];
  if (opts.rampupFirst) files2.reverse();
  files2.forEach((f) => vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'gas', f), 'utf8'), context, { filename: f }));
  const now = opts.now || jst(2026, 12, 24, 15, 30);
  vm.runInContext('hwaNow_ = function () { return __NOW__; };', Object.assign(context, { __NOW__: now }));
  const sources = () => Object.values(files);
  return { context, book, files, sources, opened, alerts, menus, log, lockReleased: () => lockReleased };
}

module.exports = { makeEnv, jst, colLetter, REAL, ROW, TARGET_ROWS, SITES, UNIT_IDS, PREV_YEAR_IDS, Y2027_IDS, TARGET_ID, DB_ID };
