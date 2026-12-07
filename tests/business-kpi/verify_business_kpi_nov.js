// 経営ダッシュボード（dashboard/business-kpi.html）の 26/11 の扱いを確かめるテスト
//   node tests/business-kpi/verify_business_kpi_nov.js
// 画面の <script> を Node の vm で読み込み（描画は止める）、ライブ取得の fetch を
// 実際のシートの形（gviz の応答・見出し・行の並び）に合わせたモックで差し替えて確かめる。
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const HTML = path.join(__dirname, '..', '..', 'dashboard', 'business-kpi.html');
const html = fs.readFileSync(HTML, 'utf8').replace(/\r\n/g, '\n');

let ok = 0, ng = 0;
function check(name, cond, detail) {
  if (cond) { ok++; console.log(`${name}: OK`); }
  else { ng++; console.log(`${name}: NG`, detail !== undefined ? JSON.stringify(detail) : ''); }
}

// ── 画面のスクリプトを取り出す（最後の描画・ライブ取得の呼び出しは外す）──
function scriptText(source) {
  const start = source.lastIndexOf('<script>');
  const end = source.lastIndexOf('</script>');
  let js = source.slice(start + '<script>'.length, end);
  const tail = '\nrender();\nupdateLiveBanner();\nrefreshLiveData();\n';
  if (!js.endsWith(tail)) throw new Error('スクリプトの最後の形が想定と違います');
  return js.slice(0, -tail.length + 1);
}

// ── gviz の応答（実際の形：/*O_o*/ google.visualization.Query.setResponse({...});）──
const cell = (v, f) => (v === undefined ? null : (f !== undefined ? { v, f } : { v }));
const gviz = (cols, rows) =>
  `/*O_o*/\ngoogle.visualization.Query.setResponse(${JSON.stringify({
    version: '0.6', status: 'ok',
    table: { cols: cols.map((label) => ({ label, type: 'string' })), rows: rows.map((r) => ({ c: r.map((x) => (x && typeof x === 'object' ? x : cell(x))) })) },
  })});`;

// 出荷量＆出荷額シート「2026いなべ」などの形（2行目が見出し。headers=2 で列名は「(1行目) 2行目」）
// 値はグラム・円。12/7 に読み取った 2026 年の値。11月・12月の行は 0（未入力）
const SHIP_2026 = {
  'いなべ': { head: '出荷量(固定)', rows: [[15501780, 15692233, 1.01], [16248340, 16711474, 0.98], [13625240, 13847102, 0.96], [13220340, 13971265, 0.97], [13252290, 13071502, 0.95], [13650160, 14290350, 0.89], [12736240, 13289932, 0.89], [10033110, 10504745, 0.96], [13344680, 14042080, 0.99], [18892630, 20142460, 0.76]] },
  '群馬': { head: '出荷量', rows: [[18476720, 18069627, 0.88], [16252500, 16493436, 0.97], [14718200, 14894184, 0.87], [12460800, 12874015, 0.91], [13040800, 13900315, 0.96], [12431770, 12800771, 0.90], [10316630, 10121200, 0.84], [10814340, 11248802, 0.84], [11829550, 12122182, 0.91], [13726690, 14598247, 0.918]] },
  '南丹': { head: '出荷量', rows: [[12866150, 13572384, 0.95], [12009550, 12390664, 0.95], [11056152, 11141335, 0.89], [8349250, 8552330, 0.89], [8367100, 8592262, 0.97], [10067400, 10370057, 0.91], [9458050, 10112622, 0.99], [9176880, 9739035, 1.01], [10466560, 10941773, 1.00], [13830640, 15509631, 0.93]] },
};
function shipTab(site, year, nov) {
  const s = SHIP_2026[site];
  const cols = ['', s.head, '出荷量(実重量)', '出荷量(袋2除く)', '出荷額', '売上', '売上(袋2除く)', '前年比', 'g単価(出荷額ベース)', 'g単価(売上ベース)', 'g単価(実重量)'];
  const rows = [];
  for (let m = 1; m <= 12; m++) {
    const r = year === 2026 ? (s.rows[m - 1] || (m === 11 && nov ? nov : [0, 0, 0])) : [1000000 * m, 1000000 * m, 1];
    rows.push([`${m}月`, r[0], 0, r[0], r[1], 0, 0, 0, 0, r[2], 0]);
  }
  // 同じタブの下の方に「1月〜12月」の別の表がある（上の表だけを読む）
  rows.push(['', '', '']);
  for (let m = 1; m <= 12; m++) rows.push([`${m}月`, 999999999, 0, 0, 999999999, 0, 0, 0, 0, 9.99, 0]);
  return gviz(cols, rows);
}
function shipTotalTab(year, nov) {
  const cols = ['', '出荷量(規格値)', '出荷量(実重量)', '出荷量(袋2除く)', '出荷金額', '売上実績', '売上実績(袋２除く)', 'g単価(出荷額ベース)', 'g単価(売上ベース)', 'g単価(実重量)', 'g単価(袋2除く)'];
  const up = [0.94, 0.97, 0.91, 0.93, 0.96, 0.90, 0.90, 0.930, 0.965, 0.858];
  const rows = [];
  for (let m = 1; m <= 12; m++) rows.push([`${m}月`, 0, 0, 0, 0, 0, 0, 0, year === 2026 ? (up[m - 1] ?? (m === 11 && nov ? 0.95 : 0)) : 0.9, 0, 0]);
  return gviz(cols, rows);
}

// 菌床本数シート「菌床数集計」（headers=1。B列 拠点（ブロックの先頭だけ）、C列 菌床、D列 2025.1〜）。12/7 に読み取った値
const BED = {
  'いなべ': [24453, 25301, 3248, 24441, 21605, 10701, 13063, 23460, 24362, 31541, 46440, 50115, 22680, 12960, 23063, 14930, 25646, 26133, 18900, 35638, 35680, 36390, 49138, 5540, 0],
  '群馬': [22680, 17640, 2520, 10080, 12600, 10080, 14490, 14760, 18170, 22610, 45360, 47880, 27720, 22680, 20160, 17640, 23930, 18900, 20160, 20160, 22680, 29230, 37800, 2520, 0],
  '南丹': [15120, 22680, 2520, 10080, 15120, 11160, 15360, 16728, 20389, 22502, 39418, 47834, 19922, 11871, 20993, 12156, 13850, 18056, 20160, 23098, 23998, 39280, 50398, 7560, 0],
};
function bedTab() {
  const months = [];
  for (let y = 2025; y <= 2027; y++) for (let m = 1; m <= 12; m++) if (months.length < 25) months.push(`${y}.${m}`);
  const cols = ['', '拠点', '菌床', ...months];
  const rows = [];
  for (const site of ['いなべ', '群馬', '南丹']) {
    rows.push([site === 'いなべ' ? '菌床数' : '', site, '千葉七河', ...BED[site].map(() => 0)]);
    rows.push(['', '', '自社菌床', ...BED[site].map(() => 0)]);
    rows.push(['', '', '合計', ...BED[site]]);
  }
  // 下に同じ形の「金額(円)」ブロック（空）
  rows.push(['金額(円)', 'いなべ', '千葉七河']);
  rows.push(['', '', '合計']);
  return gviz(cols, rows);
}

// 損益予実管理表「26年度計画①（実績入力用）」（headers=6。列名の最後が「R8.10 実績」など）。12/7 の形：
//   R8.10 計画・着地見込・実績、R8.11 着地見込（空）、R8.12 実績（空）、合計 計画
function salesTab(opts = {}) {
  const cols = ['', 'R8.9 計画', 'R8.9 実績', 'R8.10 計画', 'R8.10 着地見込', 'R8.10 実績', 'R8.11 着地見込', ...(opts.nov11Actual ? ['R8.11 実績'] : []), 'R8.12 実績', '合計 計画'];
  const n11f = opts.nov11Forecast || {};
  const n11a = opts.nov11Actual || {};
  const row = (label, sep, f10, a10, key) => [label, 0, sep, 0, f10, a10, n11f[key] ?? null, ...(opts.nov11Actual ? [n11a[key] ?? null] : []), null, 1];
  const rows = [
    row('売上高（いなべ）', 13255374, 20160571, 14422081, 'rev_inabe'),
    row('売上高（安中）', 10720653, 14585808, 12604380, 'rev_gunma'),
    row('売上高（南丹）', 10425539, 15225094, 12815547, 'rev_nantan'),
    row('売上高（明和）', 0, 0, 0, 'x'),
    row('売上原価（いなべ）菌床代', 8372704, 8243556, 8539152, 'cost_inabe'),
    row('売上原価（安中）菌床代', 5320728, 6857358, 6857358, 'cost_gunma'),
    row('売上原価（南丹）菌床代', 5631970, 8921396, 9216992, 'cost_nantan'),
  ];
  return gviz(cols, rows);
}

function makeFetch(opts = {}) {
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    const u = new URL(url);
    const sheet = u.searchParams.get('sheet');
    let body;
    if (sheet === '菌床数集計') body = bedTab();
    else if (sheet === '26年度計画①（実績入力用）') body = salesTab(opts.sales);
    else if (/^(2025|2026)(いなべ|群馬|南丹)$/.test(sheet)) body = shipTab(sheet.slice(4), +sheet.slice(0, 4), opts.shipNov && opts.shipNov[sheet.slice(4)]);
    else if (/^(2025|2026)全拠点$/.test(sheet)) body = shipTotalTab(+sheet.slice(0, 4), !!opts.shipNov);
    else throw new Error('想定外のシート: ' + sheet);
    return { ok: true, status: 200, text: async () => body };
  };
  return { fetch, calls };
}

// ── 画面のスクリプトを読み込む ──
function load(js, opts = {}) {
  const el = () => ({ innerHTML: '', textContent: '', style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, getContext: () => ({}) });
  const els = {};
  const { fetch, calls } = makeFetch(opts);
  const ctx = {
    console: { log() {}, error() {}, warn() {} },
    document: { getElementById: (id) => (els[id] = els[id] || el()), querySelectorAll: () => [], addEventListener() {}, body: el() },
    window: {}, localStorage: { getItem: () => null, setItem() {} },
    fetch, AbortController, URL, setTimeout: (f) => setTimeout(f, 0), clearTimeout,
    Chart: function () { return { destroy() {} }; },
    Date, Math, JSON, Number, String, Array, Object, Promise, isNaN, Set, Map, Error, RegExp, encodeURIComponent,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(js, ctx);
  vm.runInContext('render = function () {};', ctx);
  return { ctx, els, calls, get: (expr) => vm.runInContext(expr, ctx) };
}

const NOV = 22; // 26/11 の位置（0 始まり）
const JS = scriptText(html);

(async () => {
  // ── 1. 表示する月・着地見込みの設定 ──
  {
    const t = load(JS);
    const labels = t.get('MONTH_LABELS');
    check('1-1 表示する月の最後が 26/11（全部で23か月）', labels[labels.length - 1] === '26/11' && t.get('N') === 23, labels.slice(-3));
    check('1-2 26/11 は着地見込みの月（月の名前に「（着地見込）」）', t.get('FORECAST_LABEL') === '26/11' && t.get(`monthLabel(${NOV})`) === '26/11（着地見込）' && t.get('monthLabel(21)') === '26/10');
    check('1-3 26/11 はもう締まった月（FORECAST_MONTH_CLOSED）', t.get('FORECAST_MONTH_CLOSED') === true);
    const lens = t.get(`(() => { const out = []; for (const [n, o] of Object.entries({ HARVEST, SHIPMENT, SHIPMENT_VALUE, UNIT_PRICE, BED_COUNT, REVENUE, SUBSTRATE_COST })) for (const [k, a] of Object.entries(o)) out.push(n + '.' + k + '=' + a.length); return out; })()`);
    check('1-4 控えの値の配列は全部 23 か月分', lens.every((x) => x.endsWith('=23')), lens.filter((x) => !x.endsWith('=23')));
  }

  // ── 2. 控えの値（ライブ取得の前）での 26/11 ──
  {
    const t = load(JS);
    const D = t.get('DATA');
    check('2-1 収穫量：11/30 時点の収穫累計（合計） いなべ 22,952.0／群馬 20,981.6／南丹 21,402.4',
      D.inabe.harvest[NOV] === 22952.0 && D.gunma.harvest[NOV] === 20981.6 && D.nantan.harvest[NOV] === 21402.4, [D.inabe.harvest[NOV], D.gunma.harvest[NOV], D.nantan.harvest[NOV]]);
    check('2-2 収穫量の全社合計 65,336.0', Math.abs(D.total.harvest[NOV] - 65336.0) < 1e-6, D.total.harvest[NOV]);
    check('2-3 菌床仕入本数 いなべ 49,138／群馬 37,800／南丹 50,398',
      D.inabe.bedCount[NOV] === 49138 && D.gunma.bedCount[NOV] === 37800 && D.nantan.bedCount[NOV] === 50398 && D.total.bedCount[NOV] === 137336);
    check('2-4 1菌床あたり収穫量（g/本）いなべ 467', D.inabe.harvestPerBed[NOV] === Math.round(22952.0 * 1000 / 49138), D.inabe.harvestPerBed[NOV]);
    check('2-5 出荷量・出荷額・売上単価・売上・菌床代は 26/11 が空（シートが未入力）',
      ['shipment', 'shipmentValue', 'unitPrice', 'revenue', 'substrateCost', 'grossProfit', 'yieldRate'].every((k) => D.total[k][NOV] == null && D.inabe[k][NOV] == null));
    check('2-6 26/10 までの値は変わらない（例：いなべ 10月 収穫量 25,341・売上 14,422,081）',
      D.inabe.harvest[21] === 25341.0 && D.inabe.revenue[21] === 14422081 && D.nantan.harvest[21] === 18072.0);
  }

  // ── 3. ライブ取得（12/7 の形：出荷量シート 11月 0、損益予実管理表 R8.11 着地見込 空）──
  {
    const t = load(JS);
    await t.get('refreshLiveData()');
    const D = t.get('DATA');
    const st = t.get('liveStatus');
    check('3-1 3つのシートとも取得できた', st.bedCount === 'ok' && st.shipment === 'ok' && st.sales === 'ok', st);
    check('3-2 菌床仕入本数は 2026.11 列を読み、2026.12 列（5,540 など）は読まない',
      D.inabe.bedCount[NOV] === 49138 && D.nantan.bedCount[NOV] === 50398 && D.inabe.bedCount.length === 23);
    check('3-3 出荷量は 11月が 0（未入力）なので空。10月はシートの値（いなべ 18,892.63 kg）',
      D.inabe.shipment[NOV] == null && D.inabe.shipment[21] === 18892.63);
    check('3-4 売上・菌床代は R8.11 着地見込が空なので空。10月は R8.10 実績（いなべ 14,422,081）',
      D.inabe.revenue[NOV] == null && D.inabe.substrateCost[NOV] == null && D.inabe.revenue[21] === 14422081);
    const banner = t.els['coverage-banner'].innerHTML;
    check('3-5 バナー：収穫量・菌床仕入本数は 2026年11月（着地見込）、出荷量は 2026年10月、売上は 2026年10月',
      banner.includes('収穫量＝2026年11月（着地見込）') && banner.includes('菌床仕入本数＝2026年11月（着地見込）') &&
      banner.includes('出荷量・出荷額＝2026年10月') && banner.includes('売上＝2026年10月'), banner.replace(/\s+/g, ' ').slice(0, 400));
    check('3-6 バナーに「確定した実績」と「売上がそろうまで表示しません」の説明', banner.includes('収穫量・出荷量・菌床仕入本数は確定した実績') && banner.includes('出荷額・売上単価は売上がそろうまで表示しません'));
  }

  // ── 4. 出荷量シートに 11月が入ったとき：出荷量は出す、出荷額・売上単価は出さない ──
  {
    const shipNov = { 'いなべ': [20357000, 21000000, 0.97], '群馬': [17102000, 17500000, 0.9], '南丹': [18791000, 19000000, 0.95] };
    const t = load(JS, { shipNov });
    await t.get('refreshLiveData()');
    const D = t.get('DATA');
    check('4-1 出荷量は 26/11 も出す（いなべ 20,357 kg・全社 56,250 kg）', D.inabe.shipment[NOV] === 20357 && Math.abs(D.total.shipment[NOV] - 56250) < 1e-6, [D.inabe.shipment[NOV], D.total.shipment[NOV]]);
    check('4-2 歩留まり（出荷量÷収穫量）も出る', D.inabe.yieldRate[NOV] === +(20357 / 22952.0 * 100).toFixed(1), D.inabe.yieldRate[NOV]);
    check('4-3 出荷額・売上単価（拠点・全社）は 26/11 を出さない',
      D.inabe.shipmentValue[NOV] == null && D.inabe.unitPrice[NOV] == null && D.total.unitPrice[NOV] == null && D.total.shipmentValue[NOV] == null);
    check('4-4 読んだ値そのものは控えに入っている（売上がそろって実績月になれば出る）', t.get(`SHIPMENT_VALUE.inabe[${NOV}]`) === 21000000 && t.get(`UNIT_PRICE.inabe[${NOV}]`) === 0.97);
  }

  // ── 5. 損益予実管理表に R8.11 が入ったとき ──
  {
    const t = load(JS, { sales: { nov11Forecast: { rev_inabe: 15000000, rev_gunma: 13000000, rev_nantan: 14000000, cost_inabe: 9000000, cost_gunma: 7000000, cost_nantan: 9500000 } } });
    await t.get('refreshLiveData()');
    const D = t.get('DATA');
    check('5-1 「R8.11 着地見込」に値が入れば、着地見込みとして売上・菌床代を出す', D.inabe.revenue[NOV] === 15000000 && D.nantan.substrateCost[NOV] === 9500000 && D.total.revenue[NOV] === 42000000);
    const t2 = load(JS, { sales: { nov11Actual: { rev_inabe: 15100000, rev_gunma: 13100000, rev_nantan: 14100000, cost_inabe: 9100000, cost_gunma: 7100000, cost_nantan: 9600000 } } });
    await t2.get('refreshLiveData()');
    check('5-2 着地見込みの月のあいだは「R8.11 実績」列は読まない（切り替えてから読む）', t2.get('DATA').inabe.revenue[NOV] == null);
  }

  // ── 6. 実績の月へ切り替えたとき（FORECAST_LABEL を null にする手順の確認）──
  {
    const switched = JS.replace("const FORECAST_LABEL = '26/11';", 'const FORECAST_LABEL = null;');
    check('6-0 切り替えの書き換えができる（FORECAST_LABEL の行が1つだけ）', switched !== JS && (JS.match(/const FORECAST_LABEL = /g) || []).length === 1);
    const shipNov = { 'いなべ': [20357000, 21000000, 0.97], '群馬': [17102000, 17500000, 0.9], '南丹': [18791000, 19000000, 0.95] };
    const t = load(switched, { shipNov, sales: { nov11Actual: { rev_inabe: 15100000, rev_gunma: 13100000, rev_nantan: 14100000, cost_inabe: 9100000, cost_gunma: 7100000, cost_nantan: 9600000 } } });
    await t.get('refreshLiveData()');
    const D = t.get('DATA');
    check('6-1 切り替えると 26/11 は実績の月（「（着地見込）」が付かない）', t.get(`monthLabel(${NOV})`) === '26/11');
    check('6-2 売上・菌床代は「R8.11 実績」列を読む', D.inabe.revenue[NOV] === 15100000 && D.gunma.substrateCost[NOV] === 7100000);
    check('6-3 出荷額・売上単価も 26/11 を出す', D.inabe.shipmentValue[NOV] === 21000000 && D.inabe.unitPrice[NOV] === 0.97 && D.total.unitPrice[NOV] === 0.95);
    check('6-4 バナーに着地見込みの説明が出ない', !t.els['coverage-banner'].innerHTML.includes('着地見込み（グラフの棒'));
  }

  // ── 7. 外部への書き込みが無い ──
  {
    const t = load(JS);
    await t.get('refreshLiveData()');
    check('7-1 読むのは gviz（docs.google.com の読み取り）だけ', t.calls.length > 0 && t.calls.every((u) => u.startsWith('https://docs.google.com/spreadsheets/d/') && u.includes('/gviz/tq?')), t.calls.slice(0, 3));
  }

  console.log(`\n${ok} OK / ${ng} NG`);
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
