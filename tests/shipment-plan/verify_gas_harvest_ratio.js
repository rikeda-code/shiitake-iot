// gas/harvest-forecast-webapp.gs を Node の vm でそのまま動かし、収穫比率（loadRatio・saveRatio）と、
// 今までの収穫見込（load・save。直近工数計画 work-hours-forecast.html も使う）の動きを確かめる。
// 本物の GAS・スプレッドシートには触れない（SpreadsheetApp などはこのファイルの偽物）。
// 偽物のスプレッドシートは、本物の「収穫見込_手入力」の形に合わせてある：
//   「収穫見込」タブ … 見出し 日付・拠点・収穫見込kg・更新日時。日付は「2026-10-21」の文字（A列は書式 @）
//   「収穫比率」タブ … 見出し 拠点・M・L・2L・袋・更新日時（はじめて読み書きしたときに GAS が作る）
// getDisplayValues は本物と同じく、数値を「130」「12.5」、日時を「2026/10/21 9:00:00」の文字で返す。
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const GS_PATH = path.join(__dirname, '..', '..', 'gas', 'harvest-forecast-webapp.gs');

function display(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date || (v && typeof v.getTime === 'function' && typeof v.getFullYear === 'function')) {
    const p = n => String(n).padStart(2, '0');
    return v.getFullYear() + '/' + (v.getMonth() + 1) + '/' + v.getDate() + ' ' + v.getHours() + ':' + p(v.getMinutes()) + ':' + p(v.getSeconds());
  }
  return String(v);
}

function fakeSheet(name, rows) {
  const data = rows.map(r => r.slice());
  const sh = {
    name, data, frozen: 0, bold: false,
    getName: () => sh.name,
    setName: n => { sh.name = n; return sh; },
    getLastRow: () => data.length,
    setFrozenRows: n => { sh.frozen = n; },
    appendRow: rec => { data.push(rec.slice()); return sh; },
    deleteRow: r => { if (r < 1 || r > data.length) throw new Error('deleteRow の行が範囲外: ' + r); data.splice(r - 1, 1); },
    getRange: (a, c, nr, nc) => {
      if (typeof a === 'string') return { setNumberFormat: () => {} };
      nr = nr || 1; nc = nc || 1;
      const range = {
        getDisplayValues: () => {
          const out = [];
          for (let i = 0; i < nr; i++) {
            const row = data[a - 1 + i] || [];
            const o = [];
            for (let j = 0; j < nc; j++) o.push(display(row[c - 1 + j]));
            out.push(o);
          }
          return out;
        },
        setValues: vals => {
          if (vals.length !== nr || vals.some(r => r.length !== nc)) throw new Error('setValues の大きさが範囲と合いません');
          vals.forEach((row, i) => {
            while (data.length < a + i) data.push([]);
            row.forEach((v, j) => { data[a - 1 + i][c - 1 + j] = v; });
          });
          return range;
        },
        setFontWeight: () => { sh.bold = true; return range; },
      };
      return range;
    },
  };
  return sh;
}

function makeEnv(opts) {
  opts = opts || {};
  const sheets = [];
  sheets.push(fakeSheet('収穫見込', [['日付', '拠点', '収穫見込kg', '更新日時']].concat(opts.harvestRows || [])));
  if (opts.ratioRows) sheets.push(fakeSheet('収穫比率', [['拠点', 'M', 'L', '2L', '袋', '更新日時']].concat(opts.ratioRows)));
  const ss = {
    getId: () => 'FAKE_SS_ID',
    getUrl: () => 'https://example.invalid/fake',
    getSheets: () => sheets,
    getSheetByName: n => sheets.find(s => s.name === n) || null,
    insertSheet: n => { const s = fakeSheet(n, []); sheets.push(s); return s; },
  };
  const props = { HARVEST_FORECAST_SPREADSHEET_ID: 'FAKE_SS_ID' };
  const ctx = {
    console,
    SpreadsheetApp: {
      openById: id => { if (id !== 'FAKE_SS_ID') throw new Error('知らないID'); return ss; },
      create: () => ss,
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: text => ({ text, setMimeType() { return this; } }),
    },
    Logger: { log: () => {} },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(GS_PATH, 'utf8'), ctx, { filename: 'harvest-forecast-webapp.gs' });
  const get = params => JSON.parse(ctx.doGet({ parameter: params }).text);
  const post = body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).text);
  const tab = n => ss.getSheetByName(n);
  return { ctx, ss, get, post, tab, sheets };
}

let okCount = 0, ngCount = 0;
function check(label, ok, extra) {
  console.log('  ' + label + ': ' + (ok ? 'OK' : 'NG') + (!ok && extra !== undefined ? ' (' + JSON.stringify(extra) + ')' : ''));
  if (ok) okCount++; else ngCount++;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── 1. 今までの収穫見込（load・save）の動きは変わらない ──
console.log('■ 収穫見込（load・save）は今までどおり');
{
  const env = makeEnv({ harvestRows: [
    ['2026-10-21', 'いなべ', 130, new Date(2026, 9, 20, 9, 0, 0)],
    ['2026-10-22', 'いなべ', 12.5, new Date(2026, 9, 20, 9, 0, 0)],
    ['2026-10-21', '群馬', 80, new Date(2026, 9, 20, 9, 0, 0)],
    ['2026-10-30', 'いなべ', 99, new Date(2026, 9, 20, 9, 0, 0)],
  ] });
  const r = env.get({ action: 'load', site: 'いなべ', from: '2026-10-21', to: '2026-10-27' });
  check('load：期間内のいなべの見込だけを返す', r.status === 'ok' && same(r.values, { '2026-10-21': 130, '2026-10-22': 12.5 }), r);
  const s1 = env.post({ action: 'save', site: 'いなべ', date: '2026-10-23', kg: 140 });
  check('save：新しい日は行を足す', s1.status === 'ok' && s1.kg === 140 && env.tab('収穫見込').data.length === 6, s1);
  const s2 = env.post({ action: 'save', site: 'いなべ', date: '2026-10-21', kg: 150 });
  const row21 = env.tab('収穫見込').data.find(r => r[0] === '2026-10-21' && r[1] === 'いなべ');
  check('save：同じ日・拠点は上書きする（行は増えない）', s2.status === 'ok' && row21[2] === 150 && env.tab('収穫見込').data.length === 6, env.tab('収穫見込').data.length);
  const s3 = env.post({ action: 'save', site: 'いなべ', date: '2026-10-22', kg: null });
  check('save：kg が null ならその日の行を消す', s3.status === 'ok' && s3.kg === null && !env.tab('収穫見込').data.some(r => r[0] === '2026-10-22' && r[1] === 'いなべ'));
  const r2 = env.get({ action: 'load', site: 'いなべ', from: '2026-10-21', to: '2026-10-27' });
  check('load：保存・削除が反映される', same(r2.values, { '2026-10-21': 150, '2026-10-23': 140 }), r2);
  const bad = env.post({ action: 'save', site: 'いなべ', date: '2026-10-24', kg: -1 });
  check('save：負の kg は断る（今までどおり）', bad.status === 'error', bad);
  check('収穫見込の読み書きでは「収穫比率」タブを作らない', !env.tab('収穫比率'), env.sheets.map(s => s.name));
  const unknown = env.get({ action: 'xxx' });
  check('知らない action は今までどおりエラー', unknown.status === 'error' && unknown.message === '不明なactionです', unknown);
}

// ── 2. 収穫比率：タブが無いときは自動で作る ──
console.log('■ 収穫比率：loadRatio');
{
  const env = makeEnv();
  const r = env.get({ action: 'loadRatio', site: 'いなべ' });
  check('タブが無いとき { ratio: null } を返す', r.status === 'ok' && r.ratio === null, r);
  const t = env.tab('収穫比率');
  check('「収穫比率」タブを自動で作る（見出し：拠点・M・L・2L・袋・更新日時）', !!t && same(t.data[0], ['拠点', 'M', 'L', '2L', '袋', '更新日時']) && t.frozen === 1, t && t.data);
  const bad = env.get({ action: 'loadRatio', site: '東京' });
  check('知らない拠点はエラー', bad.status === 'error', bad);
}
{
  const env = makeEnv({ ratioRows: [['群馬', 25, 45, 20, 10, new Date(2026, 11, 1, 10, 0, 0)]] });
  const g = env.get({ action: 'loadRatio', site: '群馬' });
  check('保存してある拠点はその比率を返す（数値）', g.status === 'ok' && same(g.ratio, { M: 25, L: 45, '2L': 20, '袋': 10 }), g);
  const i = env.get({ action: 'loadRatio', site: 'いなべ' });
  check('保存していない拠点は null', i.status === 'ok' && i.ratio === null, i);
}

// ── 3. 収穫比率：saveRatio ──
console.log('■ 収穫比率：saveRatio');
{
  const env = makeEnv({ harvestRows: [['2026-10-21', 'いなべ', 130, new Date(2026, 9, 20, 9, 0, 0)]] });
  const s1 = env.post({ action: 'saveRatio', site: 'いなべ', ratio: { M: 30, L: 40, '2L': 20, '袋': 10 } });
  const t = env.tab('収穫比率');
  check('4つとも整数で合計100なら保存する（タブが無ければ作る）', s1.status === 'ok' && !!t && t.data.length === 2, s1);
  check('行は 拠点・M・L・2L・袋・更新日時 の順', t && t.data[1][0] === 'いなべ' && same(t.data[1].slice(1, 5), [30, 40, 20, 10]) && typeof t.data[1][5].getTime === 'function', t && t.data[1]);
  const r1 = env.get({ action: 'loadRatio', site: 'いなべ' });
  check('保存した比率を loadRatio で読める', same(r1.ratio, { M: 30, L: 40, '2L': 20, '袋': 10 }), r1);

  const s2 = env.post({ action: 'saveRatio', site: 'いなべ', ratio: { M: 35, L: 35, '2L': 20, '袋': 10 } });
  check('同じ拠点は上書きする（拠点ごとに1行）', s2.status === 'ok' && t.data.length === 2 && same(t.data[1].slice(0, 5), ['いなべ', 35, 35, 20, 10]), t.data);
  const s3 = env.post({ action: 'saveRatio', site: '群馬', ratio: { M: 0, L: 100, '2L': 0, '袋': 0 } });
  check('別の拠点は別の行（0 と 100 も受け付ける）', s3.status === 'ok' && t.data.length === 3, t.data);
  check('拠点ごとに別の比率を読める', same(env.get({ action: 'loadRatio', site: 'いなべ' }).ratio, { M: 35, L: 35, '2L': 20, '袋': 10 }) && same(env.get({ action: 'loadRatio', site: '群馬' }).ratio, { M: 0, L: 100, '2L': 0, '袋': 0 }));

  const before = JSON.stringify(t.data);
  const cases = [
    ['小数（30.5）', { M: 30.5, L: 39.5, '2L': 20, '袋': 10 }],
    ['100 を超える', { M: 101, L: 0, '2L': 0, '袋': 0 }],
    ['負の値', { M: -10, L: 70, '2L': 30, '袋': 10 }],
    ['合計が100でない（98）', { M: 30, L: 38, '2L': 20, '袋': 10 }],
    ['合計が100でない（101）', { M: 30, L: 41, '2L': 20, '袋': 10 }],
    ['1つ足りない', { M: 30, L: 50, '2L': 20 }],
    ['空欄（null）がある', { M: 30, L: 50, '2L': 20, '袋': null }],
    ['数字でない文字', { M: 'abc', L: 50, '2L': 40, '袋': 10 }],
    ['小数の文字（"30.0"）', { M: '30.0', L: 40, '2L': 20, '袋': 10 }],
    ['ratio が数値そのもの', 100],
  ];
  cases.forEach(([label, ratio]) => {
    const r = env.post({ action: 'saveRatio', site: 'いなべ', ratio });
    check('断る：' + label, r.status === 'error' && JSON.stringify(t.data) === before, r);
  });
  const sumMsg = env.post({ action: 'saveRatio', site: 'いなべ', ratio: { M: 30, L: 38, '2L': 20, '袋': 10 } });
  check('合計が100でないときの知らせに今の合計が入る', /合計が 100 になっていません（今 98）/.test(sumMsg.message), sumMsg);
  const badSite = env.post({ action: 'saveRatio', site: '東京', ratio: { M: 30, L: 40, '2L': 20, '袋': 10 } });
  check('断る：知らない拠点', badSite.status === 'error' && JSON.stringify(t.data) === before, badSite);
  const strOk = env.post({ action: 'saveRatio', site: '南丹', ratio: { M: '25', L: '45', '2L': '20', '袋': '10' } });
  check('整数の文字（"25"）は数値にして保存する', strOk.status === 'ok' && same(env.get({ action: 'loadRatio', site: '南丹' }).ratio, { M: 25, L: 45, '2L': 20, '袋': 10 }), strOk);

  const d1 = env.post({ action: 'saveRatio', site: 'いなべ', ratio: null });
  check('ratio が null ならその拠点の行を消す', d1.status === 'ok' && d1.ratio === null && !t.data.some(r => r[0] === 'いなべ') && t.data.some(r => r[0] === '群馬'), t.data);
  check('消したあとは loadRatio が null', env.get({ action: 'loadRatio', site: 'いなべ' }).ratio === null);
  const d2 = env.post({ action: 'saveRatio', site: 'いなべ', ratio: null });
  check('行が無い拠点を null で消してもエラーにならない', d2.status === 'ok', d2);
  const d3 = env.post({ action: 'saveRatio', site: '群馬' });
  check('ratio が無い（undefined）ときも、その拠点の行を消す', d3.status === 'ok' && !t.data.some(r => r[0] === '群馬'), t.data);

  check('収穫比率の読み書きは「収穫見込」タブを変えない', same(env.tab('収穫見込').data.slice(1).map(r => r.slice(0, 3)), [['2026-10-21', 'いなべ', 130]]));
  const l = env.get({ action: 'load', site: 'いなべ', from: '2026-10-21', to: '2026-10-21' });
  check('収穫比率を保存したあとも load は今までどおり', same(l.values, { '2026-10-21': 130 }), l);
}
{
  // シートに手で小数・文字を入れてしまった行は使わない（null を返す）
  const env = makeEnv({ ratioRows: [['いなべ', 30.5, 39.5, 20, 10, ''], ['群馬', 'あ', 50, 40, 10, '']] });
  check('シートの値が整数でない行は null を返す（小数）', env.get({ action: 'loadRatio', site: 'いなべ' }).ratio === null);
  check('シートの値が整数でない行は null を返す（文字）', env.get({ action: 'loadRatio', site: '群馬' }).ratio === null);
}
{
  // 保存先が作られていない（setup 前）ときは、今までと同じくエラーを返す
  const env = makeEnv();
  env.ctx.PropertiesService.getScriptProperties = () => ({ getProperty: () => null, setProperty: () => {} });
  const r = env.get({ action: 'loadRatio', site: 'いなべ' });
  check('setup 前は loadRatio もエラー（setup を実行してください）', r.status === 'error' && /setup/.test(r.message), r);
}

console.log(ngCount === 0 ? 'すべてOK' : 'NGあり');
console.log('OK ' + okCount + ' / NG ' + ngCount);
console.log('DONE');
process.exit(ngCount === 0 ? 0 : 1);
