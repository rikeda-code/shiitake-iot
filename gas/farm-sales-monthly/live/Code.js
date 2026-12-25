/**
 * 2026年ファーム売上高・収穫量
 *  - 毎月28日以降：翌月の「○月対見込」と拠点3タブ（いなべ・群馬・南丹）を前月タブから複製して作る
 *  - 火曜4時：対見込の「見込」列を販売予実抽出シートの『受注計画』で更新
 *  - 金曜4時：対見込の「修正目標（MRP）」列を『修正計画』で更新
 *  週次更新は当日以降の日付だけを書き替え、過去の日付の数字は動かさない。
 *
 * 初回だけエディタで setup() を実行してトリガーを入れる。
 */

const CONFIG = {
  targetId: '1VtDcGx7MLKJM4gkbgP0VAdkn6EpoIfOXhZVa3u80m2c', // 2026年ファーム売上高・収穫量
  yojitsuId: '18zyC0JwVyaW3i18LQdvHQeDpEcfzM8iolhclgNocrnM', // 販売予実抽出シート（タブ名 2026.11 など）
  year: 2026,
  sites: {
    いなべ: {
      harvestFolder: '1AQ36p9eLXnG8KMLgQl9FFUGfVmeeoTcv',
      stockId: '1ecjNSdIIT3BzQpUIq5T25v1IjEV8eYwZpC1XwU5bacE', // 椎茸在庫管理表(いなべ)
      stockRows: '51:60',
      stockPick: null,
      oldStockIds: [],
      // 対見込の列（0始まり）：当初目標・修正目標・実績・実績累計・見込・見込累計・実績合計
      tm: { plan: 1, mrp: 5, actual: 9, total: 12, cum: 21, mikomi: 25, mikomiCum: 29 },
      // 販売予実抽出シートの列は見出し（拠点・版・販売形態/サイズ）から探す（srcCol_）
    },
    群馬: {
      harvestFolder: '1v7TWHjBME4_hRKCvqWvrGqUiyK-KapnG',
      stockId: '1aSu49T3YLyzvCKqpFv1DNHhgUVboOjRaoqRzE9uFOCo', // 椎茸在庫管理表(安中)
      stockRows: '52:61',
      stockPick: null,
      oldStockIds: [],
      tm: { plan: 33, mrp: 37, actual: 41, total: 44, cum: 53, mikomi: 57, mikomiCum: 61 },
    },
    南丹: {
      harvestFolder: '1-eev6WX19OOW8w9MmP1oOrQqX8MTaE1Q',
      stockId: '1hjwEeWmR9EmweQur1ZtNe5q4zWVaak2lurFXLoJTr5c', // 椎茸在庫管理表(南丹)（2026/11〜）
      stockRows: '96:105', // 12/2 元ファイルに2行増えたため 94:103 → 96:105
      stockPick: [1, 2, 3, 5, 6, 7, 8, 9, 10], // 4行目「袋」は拠点タブに列が無いので飛ばす
      oldStockIds: ['1WBnGT3tkVfGhDJ7OZ2mZE4Juvd-t7le68bUlVRHGIeM'], // 南丹工程表（2026/10まで）
      tm: { plan: 65, mrp: 69, actual: 73, total: 76, cum: 85, mikomi: 89, mikomiCum: 93 },
    },
  },
  // 収穫管理表の年月セル（収獲目標値(合計)!A1）を合わせる拠点。鹿沼は売上高タブは無いが収穫管理表はある
  harvestMonthFolders: {
    いなべ: '1AQ36p9eLXnG8KMLgQl9FFUGfVmeeoTcv',
    群馬: '1v7TWHjBME4_hRKCvqWvrGqUiyK-KapnG',
    鹿沼: '1pN6z4Pcj4NqU80SPtoFqkQLPZMkteOXq',
    南丹: '1-eev6WX19OOW8w9MmP1oOrQqX8MTaE1Q',
  },
  // グラフの見本。空の列があると複製時に系列が外れるので、毎日ここから戻す
  // 対見込は10月タブ、拠点タブは月初計画に3Lの列を足した12月タブ（2026/11/30〜）
  chartTemplates: { taimikomi: 156359832, いなべ: 422395622, 群馬: 961170751, 南丹: 1275227854 },
  firstRow: 3,   // 対見込の1日の行
  dayRows: 31,   // 3〜33行目
  supportRow: 108, // 応援記録（107行目が見出し）の最初の行
};

const SITE_NAMES = ['いなべ', '群馬', '南丹'];
const SRC_LABELS = { plan: '月初計画', mrp: '修正計画', mikomi: '受注計画' };

// ───────── トリガー入口 ─────────

function setup() {
  const handlers = ['dailyCheck', 'weeklyMikomi', 'weeklyMRP'];
  ScriptApp.getProjectTriggers()
    .filter(t => handlers.indexOf(t.getHandlerFunction()) >= 0)
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('dailyCheck').timeBased().everyDays(1).atHour(5).create();
  ScriptApp.newTrigger('weeklyMikomi').timeBased().onWeekDay(ScriptApp.WeekDay.TUESDAY).atHour(4).create();
  ScriptApp.newTrigger('weeklyMRP').timeBased().onWeekDay(ScriptApp.WeekDay.FRIDAY).atHour(4).create();
  Logger.log('トリガーを設定しました');
}

/** 毎日5時。28日以降なら翌月タブを作り、収穫管理表のつなぎ替えが残っていれば行う */
function dailyCheck() {
  const today = new Date();
  guard_('グラフの復元', () => {
    const ss = SpreadsheetApp.openById(CONFIG.targetId);
    const next = addMonth_(today.getFullYear(), today.getMonth() + 1, 1);
    [today.getMonth() + 1, next.m].forEach(m => repairCharts_(ss, m));
  });
  // 出荷量グラフの軸そろえ（matchShipAxes_）は 2026/12/2 池田さんの指示で停止。軸の範囲は画面で手設定して固定する。
  // 再開するときは下の3行のコメントを外す（手動用 matchAxesNow は残してあるが、実行すると手設定の範囲を上書きする）
  // guard_('出荷量グラフの軸そろえ', () => {
  //   matchShipAxes_(SpreadsheetApp.openById(CONFIG.targetId), today.getMonth() + 1);
  // });
  if (today.getDate() < 25) return;
  const next = addMonth_(today.getFullYear(), today.getMonth() + 1, 1);
  // 25日9時に作られた翌月の収穫管理表の年月セルを翌月にする（南丹はこれで翌月のデータを取り始める）
  guard_('収穫管理表の年月セル', () => {
    const msg = setHarvestMonth_(next.y, next.m);
    if (msg.warn.length) notify_(`${next.m}月収穫管理表の年月セル`, msg.warn.join('\n'));
  });
  if (today.getDate() < 28) return;
  guard_('翌月タブ作成', () => {
    const msg = createMonth_(next.y, next.m);
    const pending = linkHarvest_(next.y, next.m);
    if (msg !== 'exists') notify_(`${next.m}月タブを作成しました`, msg + '\n' + pendingText_(pending));
    if (pending.length && isLastDay_(today)) {
      notify_(`${next.m}月タブ：収穫管理表が未連携`, pendingText_(pending));
    }
  });
}

function weeklyMikomi() { guard_('見込の週次更新', () => runWeekly_('mikomi')); }
function weeklyMRP() { guard_('MRPの週次更新', () => runWeekly_('mrp')); }

/** 手動用：今日から見た翌月のタブを今すぐ作る */
function createNextMonthNow() {
  const t = new Date();
  const next = addMonth_(t.getFullYear(), t.getMonth() + 1, 1);
  Logger.log(createMonth_(next.y, next.m));
  Logger.log(pendingText_(linkHarvest_(next.y, next.m)));
}

/**
 * 手動用：作成済みの翌月タブに、後から足した処理（拠点タブの月初計画・日付・MRP、累計式、グラフ復元）をかけ直す。
 * 対見込の計画値（当初・MRP・見込）は触らない。
 */
function refreshNextMonthNow() {
  const t = new Date();
  const next = addMonth_(t.getFullYear(), t.getMonth() + 1, 1);
  const ss = SpreadsheetApp.openById(CONFIG.targetId);
  const tabs = findMonthTabs_(ss, next.m);
  if (!tabs.taimikomi) throw new Error(`${next.m}月タブがありません`);
  setupTaimikomi_(tabs.taimikomi, next.y, next.m, false);
  SITE_NAMES.forEach(site => setupSiteTab_(tabs[site], site, next.y, next.m, tabs.taimikomi.getName()));
  Logger.log(writeSitePlan_(ss, next.y, next.m, 1));
  repairCharts_(ss, next.m);
  Logger.log('かけ直し完了');
}

/** 手動用：収穫管理表のつなぎ替えだけ行う（翌月分） */
function linkNextMonthNow() {
  const t = new Date();
  const next = addMonth_(t.getFullYear(), t.getMonth() + 1, 1);
  Logger.log(pendingText_(linkHarvest_(next.y, next.m)));
}

/** 手動用：今月の拠点タブ「出荷量」グラフの左軸を右軸（月初計画の積み上げ）と同じ範囲にそろえる（毎朝5時の処理と同じ） */
function matchAxesNow() {
  const t = new Date();
  const ss = SpreadsheetApp.openById(CONFIG.targetId);
  const next = addMonth_(t.getFullYear(), t.getMonth() + 1, 1);
  // 月末に翌月タブを先に整えられるよう、今月と翌月の両方
  const months = [t.getMonth() + 1];
  if (next.y === CONFIG.year) months.push(next.m); // 12月に実行しても、このファイルの1月（年初）のタブは触らない
  months.forEach(m => matchShipAxes_(ss, m).forEach(s => Logger.log(`${m}月 ${s}`)));
}

/**
 * 拠点タブの出荷量グラフ（左軸の見出しが「出荷量(kg)」）の左右の軸を同じ範囲に固定する。
 * 基準は右軸（月初計画サイズ別の積み上げ）。2026/11/30 池田さん指定で左軸基準から変更。
 * 範囲は「右軸の積み上げ合計と左軸の出荷実績のうち最大」を 250 単位で切り上げた値（毎朝計算し直す）。
 * 右軸の範囲は Sheets API（updateChartSpec）では保存されないので、SpreadsheetApp の setOption で書く。
 */
function matchShipAxes_(ss, m) {
  const tabs = findMonthTabs_(ss, m);
  const res = Sheets.Spreadsheets.get(CONFIG.targetId, { fields: 'sheets(properties(sheetId),charts(chartId,spec(basicChart(axis,series))))' });
  const bySheet = {};
  res.sheets.forEach(s => { bySheet[s.properties.sheetId] = s.charts || []; });
  const out = [];
  SITE_NAMES.forEach(site => {
    const sh = tabs[site];
    if (!sh) return;
    (bySheet[sh.getSheetId()] || []).forEach(c => {
      const b = c.spec.basicChart;
      const axes = (b && b.axis) || [];
      const left = axes.find(a => a.position === 'LEFT_AXIS');
      if (!left || !/出荷量/.test(left.title || '')) return;
      const max = Math.max(250, Math.ceil(stackMax_(sh, b.series) / 250) * 250);
      const chart = sh.getCharts().find(ch => ch.getChartId() === c.chartId);
      if (!chart) return;
      const builder = chart.modify()
        .setOption('vAxes.0.viewWindow.min', 0).setOption('vAxes.0.viewWindow.max', max)
        .setOption('vAxes.1.viewWindow.min', 0).setOption('vAxes.1.viewWindow.max', max);
      sh.updateChart(builder.build());
      out.push(`${site}：左右とも 0〜${max}`);
    });
  });
  return out;
}

/** 右軸（積み上げ）の1日あたり合計と左軸の値のうち最大 */
function stackMax_(sh, series) {
  let max = 0;
  const sums = {};
  (series || []).forEach(s => {
    const g = s.series && s.series.sourceRange && s.series.sourceRange.sources && s.series.sourceRange.sources[0];
    if (!g) return;
    const vals = sh.getRange(g.startRowIndex + 1, g.startColumnIndex + 1, g.endRowIndex - g.startRowIndex, 1).getValues();
    vals.forEach((v, i) => {
      if (typeof v[0] !== 'number') return;
      if (s.targetAxis === 'RIGHT_AXIS') { sums[i] = (sums[i] || 0) + v[0]; max = Math.max(max, sums[i]); }
      else max = Math.max(max, v[0]);
    });
  });
  return max;
}

/** 手動用：今月・翌月のグラフを見本（chartTemplates）どおりに今すぐ戻す（毎朝5時の処理と同じ） */
function repairChartsNow() {
  const t = new Date();
  const ss = SpreadsheetApp.openById(CONFIG.targetId);
  const next = addMonth_(t.getFullYear(), t.getMonth() + 1, 1);
  [t.getMonth() + 1, next.m].forEach(m => Logger.log(`${m}月：${repairCharts_(ss, m)}枚を戻しました`));
}

// ───────── 月次タブ作成 ─────────

function createMonth_(y, m) {
  if (y !== CONFIG.year) throw new Error(`${y}年${m}月は対象外（年が変わるときは新しい年のファイルを用意してください）`);
  const ss = SpreadsheetApp.openById(CONFIG.targetId);
  if (findMonthTabs_(ss, m).taimikomi) return 'exists';

  const p = addMonth_(y, m, -1);
  if (p.y !== y) throw new Error('前月タブが別の年のファイルにあるため作成できません');
  const prev = findMonthTabs_(ss, p.m);
  const keys = ['taimikomi'].concat(SITE_NAMES);
  keys.forEach(k => { if (!prev[k]) throw new Error(`${p.m}月の「${k}」タブが見つかりません`); });
  const prev2 = findMonthTabs_(ss, addMonth_(y, m, -2).m);

  const newTitle = {};
  keys.forEach(k => { newTitle[k] = prev[k].getName().replace(new RegExp('^(いなべ|群馬|南丹)?' + p.m + '月'), '$1' + m + '月'); });

  // 前月タブを複製（グラフも新しいタブを指す）
  const dup = Sheets.Spreadsheets.batchUpdate({
    requests: keys.map((k, i) => ({
      duplicateSheet: { sourceSheetId: prev[k].getSheetId(), insertSheetIndex: i, newSheetName: newTitle[k] },
    })),
  }, CONFIG.targetId);
  const newIds = dup.replies.map(r => r.duplicateSheet.properties.sheetId);

  // タブ参照を1か月ずらす（前月→当月、前々月→前月）。販売予実抽出シートのタブ名も当月へ
  const fr = [];
  newIds.forEach(sid => {
    keys.forEach(k => fr.push(findReplace_(`'${prev[k].getName()}'!`, `'${newTitle[k]}'!`, sid)));
    keys.forEach(k => { if (prev2[k]) fr.push(findReplace_(`'${prev2[k].getName()}'!`, `'${prev[k].getName()}'!`, sid)); });
  });
  fr.push(findReplace_(`"${y}.${p.m}!`, `"${y}.${m}!`, newIds[0]));
  Sheets.Spreadsheets.batchUpdate({ requests: fr }, CONFIG.targetId);
  SpreadsheetApp.flush();

  const ss2 = SpreadsheetApp.openById(CONFIG.targetId);
  const tm = ss2.getSheetByName(newTitle.taimikomi);
  setupTaimikomi_(tm, y, m, true);
  SITE_NAMES.forEach(site => setupSiteTab_(ss2.getSheetByName(newTitle[site]), site, y, m, newTitle.taimikomi));
  allowImport_(CONFIG.yojitsuId);

  const notes = [];
  ['plan', 'mrp', 'mikomi'].forEach(kind => notes.push(writeFromYojitsu_(tm, y, m, kind, 1, false)));
  notes.push(writeSitePlan_(ss2, y, m, 1));
  SpreadsheetApp.flush();
  repairCharts_(ss2, m);
  return `${keys.map(k => newTitle[k]).join(' / ')} を作成\n` + notes.join('\n');
}

/** 対見込タブ：日付・計画列の初期化、累計式の作り直し、応援記録の消去 */
function setupTaimikomi_(sh, y, m, clearPlans) {
  const r0 = CONFIG.firstRow, r1 = r0 + CONFIG.dayRows - 1;
  const head = sh.getRange(2, 1, 1, sh.getLastColumn()).getValues()[0];
  sh.getRange(r0, 1).setValue(serial_(y, m, 1));

  SITE_NAMES.forEach(site => {
    const c = CONFIG.sites[site].tm;
    expectHeader_(head, c.cum, '累計', site);
    expectHeader_(head, c.mikomiCum, '見込累計', site);
    expectHeader_(head, c.mikomi, '見込', site);
    expectHeader_(head, c.mrp, '修正', site);
    expectHeader_(head, c.plan, '目標', site);

    if (clearPlans) [c.plan, c.mrp, c.mikomi].forEach(col => sh.getRange(r0, col + 1, CONFIG.dayRows, 4).clearContent());

    // 出荷実績累計：最後に出荷があった日までは0の日もつなげ、それより後は空欄（線が止まる）。
    // 1日目は必ず数字を出す（列が全部空だとグラフから系列が外れるため）
    const A = colName_(0), T = colName_(c.total);
    const last = `MAXIFS($${A}$${r0}:$${A}$${r1},$${T}$${r0}:$${T}$${r1},">0")`;
    const cum = [], mk = [];
    for (let r = r0; r <= r1; r++) {
      const cond = r === r0 ? 'FALSE' : `$${A}${r}>${last}`;
      const row = [];
      for (let i = 0; i < 3; i++) {
        const a = colName_(c.actual + i);
        row.push(`=IF(${cond},,SUM(${a}$${r0}:${a}${r}))`);
      }
      row.push(`=IF(${cond},,SUM(${colName_(c.cum)}${r}:${colName_(c.cum + 2)}${r}))`);
      cum.push(row);

      // 見込累計：最後に出荷があった日までは実績累計、その後は見込を足していく
      const mrow = [];
      for (let i = 0; i < 3; i++) {
        const v = colName_(c.cum + i), z = colName_(c.mikomi + i), ad = colName_(c.mikomiCum + i);
        const prev = r === r0 ? '0' : `${ad}${r - 1}`;
        mrow.push(`=IF($${A}${r}>${last},${z}${r}+${prev},${v}${r})`);
      }
      mk.push(mrow);
    }
    sh.getRange(r0, c.cum + 1, CONFIG.dayRows, 4).setFormulas(cum);
    sh.getRange(r0, c.mikomiCum + 1, CONFIG.dayRows, 3).setFormulas(mk);
  });

  // 応援記録（107行目見出しの下）は月ごとに空にする。J列の合計式は残す
  const max = sh.getMaxRows();
  if (clearPlans && max >= CONFIG.supportRow) {
    sh.getRange(`A${CONFIG.supportRow}:I${max}`).clearContent();
    sh.getRange(`K${CONFIG.supportRow}:P${max}`).clearContent();
  }
}

/** 拠点タブ：出荷実績累計の式と在庫の取り込み式を当月用にする */
function setupSiteTab_(sh, site, y, m, tmTitle) {
  const cfg = CONFIG.sites[site];
  const h = siteHeader_(sh);
  const r0 = h.row + 1, r1 = r0 + CONFIG.dayRows - 1;

  // 日付（1日だけ入れる。2日目以降は前日+1の式）
  sh.getRange(r0, h.col['日付'] + 1).setValue(serial_(y, m, 1));

  // 出荷目標・出荷MRP は対見込の「全体」列を参照する
  const link = (col, tmCol) => {
    const f = [];
    for (let i = 0; i < CONFIG.dayRows; i++) f.push([`='${tmTitle}'!${colName_(tmCol)}${CONFIG.firstRow + i}`]);
    sh.getRange(r0, col + 1, CONFIG.dayRows, 1).setFormulas(f);
  };
  link(h.col['出荷目標'], cfg.tm.plan + 3);
  link(h.col['出荷MRP'], cfg.tm.mrp + 3);

  // 出荷実績累計：0の日もつなげ、最後に出荷があった日より後は空欄。1日目は必ず数字を出す
  const a = colName_(h.col['出荷実績']);
  const last = `IFERROR(MAX(FILTER(ROW(${a}$${r0}:${a}$${r1}),${a}$${r0}:${a}$${r1}>0)),0)`;
  const f = [];
  for (let r = r0; r <= r1; r++) f.push([r === r0 ? `=SUM(${a}$${r0}:${a}${r})` : `=IF(ROW()>${last},,SUM(${a}$${r0}:${a}${r}))`]);
  sh.getRange(r0, h.col['出荷実績累計'] + 1, CONFIG.dayRows, 1).setFormulas(f);

  // 在庫：在庫管理表『椎茸在庫』の1行目の日付から当月分の列を探して取り込む
  const ids = [cfg.stockId].concat(cfg.oldStockIds);
  const formulas = sh.getDataRange().getFormulas();
  let hit = 0;
  for (let r = 0; r < formulas.length; r++) {
    for (let c = 0; c < formulas[r].length; c++) {
      const fx = formulas[r][c];
      if (fx && /importrange/i.test(fx) && ids.some(id => fx.indexOf(id) >= 0)) {
        sh.getRange(r + 1, c + 1).setFormula(stockFormula_(cfg, y, m));
        hit++;
      }
    }
  }
  if (!hit) throw new Error(`${sh.getName()}：在庫の取り込み式が見つかりません`);
  allowImport_(cfg.stockId);
}

function stockFormula_(cfg, y, m) {
  const days = new Date(y, m, 0).getDate();
  const imp = rng => `IMPORTRANGE("${cfg.stockId}","椎茸在庫!${rng}")`;
  const v = cfg.stockPick ? `CHOOSEROWS(${imp(cfg.stockRows)},${cfg.stockPick.join(',')})` : imp(cfg.stockRows);
  return `=LET(d,${imp('1:1')},v,${v},IFERROR(TRANSPOSE(FILTER(v,d>=DATE(${y},${m},1),d<=DATE(${y},${m},${days}))),))`;
}

/** 拠点タブの収穫管理表 IMPORTRANGE を当月ファイルへつなぎ替える。未作成の拠点名を返す */
function linkHarvest_(y, m) {
  const ss = SpreadsheetApp.openById(CONFIG.targetId);
  const tabs = findMonthTabs_(ss, m);
  if (!tabs.taimikomi) return [];
  const pm = addMonth_(y, m, -1).m;
  const nameCache = {};
  const fileName = id => {
    if (!(id in nameCache)) {
      try { nameCache[id] = DriveApp.getFileById(id).getName().trim(); } catch (e) { nameCache[id] = ''; }
    }
    return nameCache[id];
  };
  const pending = [];
  SITE_NAMES.forEach(site => {
    const sh = tabs[site];
    const name = `${m}月${site}収穫管理表`;
    const prevName = `${pm}月${site}収穫管理表`;
    const it = DriveApp.getFolderById(CONFIG.sites[site].harvestFolder).getFilesByName(name);
    const newId = it.hasNext() ? it.next().getId() : null;
    const formulas = sh.getDataRange().getFormulas();
    let stale = 0;
    for (let r = 0; r < formulas.length; r++) {
      for (let c = 0; c < formulas[r].length; c++) {
        const fx = formulas[r][c];
        const mt = fx && /importrange\(\s*"(?:https:\/\/docs\.google\.com\/spreadsheets\/d\/)?([\w-]{25,})[^"]*"\s*,\s*"収獲目標値/i.exec(fx);
        // 前月の収穫管理表を見ている式だけ付け替える（古い月のファイルを見ている式は触らない）
        if (!mt || mt[1] === newId || fileName(mt[1]) !== prevName) continue;
        stale++;
        if (newId) sh.getRange(r + 1, c + 1).setFormula(fx.split(mt[1]).join(newId));
      }
    }
    if (stale && newId) allowImport_(newId);
    if (stale && !newId) pending.push(name);
  });
  return pending;
}

/**
 * 「{m}月{拠点}収穫管理表」の 収獲目標値(合計)!A1 が前の月のままなら {y}/{m}/1 にする。
 * すでに当月以降が選ばれていれば触らない（担当者が選んだ値を上書きしない）。
 */
function setHarvestMonth_(y, m) {
  const target = serial_(y, m, 1);
  const res = { done: [], warn: [] };
  Object.keys(CONFIG.harvestMonthFolders).forEach(site => {
    const name = `${m}月${site}収穫管理表`;
    const it = DriveApp.getFolderById(CONFIG.harvestMonthFolders[site]).getFilesByName(name);
    if (!it.hasNext()) return; // まだ作られていない（25日9時より前など）
    const ss = SpreadsheetApp.openById(it.next().getId());
    const sh = ss.getSheetByName('収獲目標値(合計)');
    if (!sh) { res.warn.push(`${name}：「収獲目標値(合計)」タブがありません`); return; }
    const cell = sh.getRange('A1');
    const cur = cell.getValue();
    const curSerial = cur instanceof Date ? serial_(cur.getFullYear(), cur.getMonth() + 1, cur.getDate()) : Number(cur);
    if (curSerial >= target) return;
    const list = ss.getSheetByName('月リスト');
    const ok = list && list.getRange('A:A').getValues().some(r => {
      const v = r[0];
      return v instanceof Date && serial_(v.getFullYear(), v.getMonth() + 1, v.getDate()) === target;
    });
    if (!ok) { res.warn.push(`${name}：月リストに ${y}/${m}/1 が無いので年月セルを変えていません（月リストに追加してください）`); return; }
    cell.setValue(target);
    res.done.push(site);
  });
  return res;
}

// ───────── 週次更新 ─────────

function runWeekly_(kind) {
  const today = new Date();
  const ss = SpreadsheetApp.openById(CONFIG.targetId);
  const months = [{ y: today.getFullYear(), m: today.getMonth() + 1, from: today.getDate() }];
  const next = addMonth_(today.getFullYear(), today.getMonth() + 1, 1);
  months.push({ y: next.y, m: next.m, from: 1 });
  const log = [];
  months.forEach(t => {
    const sh = findMonthTabs_(ss, t.m).taimikomi;
    if (!sh || t.y !== CONFIG.year) return;
    log.push(writeFromYojitsu_(sh, t.y, t.m, 'plan', 1, true)); // 月初計画は空のときだけ
    log.push(writeSitePlan_(ss, t.y, t.m, 1, true));
    log.push(writeFromYojitsu_(sh, t.y, t.m, kind, t.from, false));
  });
  Logger.log(log.join('\n'));
}

/**
 * 販売予実抽出シート（タブ「年.月」）から対見込へ値で書く。
 * fromDay 以降の日だけ書く。onlyIfEmpty なら拠点の列が全部空のときだけ書く。
 */
function writeFromYojitsu_(sh, y, m, kind, fromDay, onlyIfEmpty) {
  const src = SpreadsheetApp.openById(CONFIG.yojitsuId).getSheetByName(`${y}.${m}`);
  if (!src) return `${y}.${m} タブが販売予実抽出シートにありません（${SRC_LABELS[kind]}は未反映）`;
  const data = src.getRange(1, 1, 3 + CONFIG.dayRows, src.getLastColumn()).getValues();
  const days = new Date(y, m, 0).getDate();
  const out = [];
  SITE_NAMES.forEach(site => {
    const cfg = CONFIG.sites[site];
    const sc = srcCol_(data, site, SRC_LABELS[kind], '買取'), tc = cfg.tm[kind];
    if (data[2][sc + 3] !== '全体') {
      throw new Error(`販売予実抽出シート ${y}.${m} の列がずれています（${site} ${SRC_LABELS[kind]}）`);
    }
    const rng = sh.getRange(CONFIG.firstRow, tc + 1, CONFIG.dayRows, 4);
    if (onlyIfEmpty && rng.getValues().some(r => r.some(v => v !== ''))) return;
    const vals = [];
    let filled = 0;
    for (let d = 1; d <= CONFIG.dayRows; d++) {
      const row = d <= days ? data[2 + d].slice(sc, sc + 4) : ['', '', '', ''];
      if (row.some(v => v !== '')) filled++;
      vals.push(row);
    }
    if (onlyIfEmpty && !filled) return;
    const start = Math.max(1, fromDay);
    if (start > CONFIG.dayRows) return;
    sh.getRange(CONFIG.firstRow + start - 1, tc + 1, CONFIG.dayRows - start + 1, 4).setValues(vals.slice(start - 1));
    out.push(`${site}${filled ? '' : '(元データ空)'}`);
  });
  return `${sh.getName()} ${SRC_LABELS[kind]}：${out.join('・') || '変更なし'}（${fromDay}日以降）`;
}

// ───────── 拠点タブの月初計画・グラフ ─────────

// 月初計画のサイズ（拠点タブ・販売予実抽出シートとも この順に並ぶ）。2026/12 から 3L が入った
const PLAN_SIZES = ['M', 'L', '2L', '3L', '袋'];
const SITE_HEADERS = ['日付', '出荷目標'].concat(PLAN_SIZES.map(s => '月初計画\n' + s), ['出荷MRP', '出荷実績', '出荷実績累計']);

/** 拠点タブの見出し行（「出荷実績」の右が「出荷実績累計」の行）と列位置 */
function siteHeader_(sh) {
  const vals = sh.getRange(1, 1, 15, sh.getLastColumn()).getDisplayValues();
  for (let r = 0; r < vals.length; r++) {
    const c = vals[r].indexOf('出荷実績累計');
    if (c > 0 && vals[r][c - 1] === '出荷実績') {
      const col = {};
      SITE_HEADERS.forEach(name => {
        const i = vals[r].indexOf(name);
        if (i < 0) throw new Error(`${sh.getName()}：${r + 1}行目に見出し「${name.replace('\n', '')}」がありません`);
        col[name] = i;
      });
      if (col['月初計画\n袋'] - col['月初計画\nM'] !== PLAN_SIZES.length - 1) {
        throw new Error(`${sh.getName()}：月初計画 ${PLAN_SIZES.join('・')} が並んでいません`);
      }
      return { row: r + 1, col };
    }
  }
  throw new Error(`${sh.getName()}：「出荷実績」「出荷実績累計」の見出しが見つかりません`);
}

/** 拠点タブの「月初計画 M・L・2L・3L・袋」を販売予実抽出シートの月初計画（サイズ別）で埋める */
function writeSitePlan_(ss, y, m, fromDay, onlyIfEmpty) {
  const src = SpreadsheetApp.openById(CONFIG.yojitsuId).getSheetByName(`${y}.${m}`);
  if (!src) return `${y}.${m} タブが販売予実抽出シートにありません（拠点タブの月初計画は未反映）`;
  const data = src.getRange(1, 1, 3 + CONFIG.dayRows, src.getLastColumn()).getValues();
  const days = new Date(y, m, 0).getDate();
  const tabs = findMonthTabs_(ss, m);
  const n = PLAN_SIZES.length;
  const out = [];
  SITE_NAMES.forEach(site => {
    const sc = srcCol_(data, site, '月初計画', PLAN_SIZES[0]);
    if (data[2].slice(sc, sc + n).join(',') !== PLAN_SIZES.join(',')) {
      throw new Error(`販売予実抽出シート ${y}.${m} の月初計画（サイズ別）が ${PLAN_SIZES.join('・')} の順に並んでいません（${site}）`);
    }
    const sh = tabs[site];
    const h = siteHeader_(sh);
    const rng = sh.getRange(h.row + 1, h.col['月初計画\nM'] + 1, CONFIG.dayRows, n);
    if (onlyIfEmpty && rng.getValues().some(r => r.some(v => v !== ''))) return;
    const blank = PLAN_SIZES.map(() => '');
    const vals = [];
    for (let d = 1; d <= CONFIG.dayRows; d++) vals.push(d <= days ? data[2 + d].slice(sc, sc + n) : blank);
    if (onlyIfEmpty && !vals.some(r => r.some(v => v !== ''))) return;
    const start = Math.max(1, fromDay);
    sh.getRange(h.row + start, h.col['月初計画\nM'] + 1, CONFIG.dayRows - start + 1, n).setValues(vals.slice(start - 1));
    out.push(site);
  });
  return `拠点タブ 月初計画(${PLAN_SIZES.join('/')})：${out.join('・') || '変更なし'}`;
}

/**
 * 販売予実抽出シートで「1行目=拠点・2行目=版・3行目=先頭の区分」の列を探す（0始まり）。
 * サイズ（3Lなど）が増えると後ろの拠点の列がずれるため、位置は決め打ちしない。
 */
function srcCol_(data, site, label, first) {
  for (let c = 0; c < data[0].length; c++) {
    if (data[0][c] === site && data[1][c] === label && data[2][c] === first) return c;
  }
  throw new Error(`販売予実抽出シートに「${site} ${label}（${first}〜）」の列が見つかりません`);
}

/**
 * 月のタブのグラフを見本（10月タブ）と同じ系列に戻す。
 * 列が全部空のまま複製されると、その系列がグラフから外れ、残りの系列の種類（棒/線）もずれるため。
 */
function repairCharts_(ss, m) {
  const tabs = findMonthTabs_(ss, m);
  if (!tabs.taimikomi) return;
  const res = Sheets.Spreadsheets.get(CONFIG.targetId, { fields: 'sheets(properties(sheetId),charts(chartId,position,spec))' });
  const bySheet = {};
  res.sheets.forEach(s => { bySheet[s.properties.sheetId] = s.charts || []; });
  const anchor = c => {
    const a = c.position && c.position.overlayPosition && c.position.overlayPosition.anchorCell;
    return a ? `${a.rowIndex || 0}:${a.columnIndex || 0}` : '';
  };
  const signature = spec => JSON.stringify(((spec.basicChart || {}).series || []).map(s => [s.series, s.type, s.targetAxis]));

  const requests = [];
  ['taimikomi'].concat(SITE_NAMES).forEach(k => {
    const sh = tabs[k], tplId = CONFIG.chartTemplates[k];
    if (!sh || sh.getSheetId() === tplId) return;
    const newId = sh.getSheetId();
    const values = sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).getValues();
    // 系列の範囲に数字が1つでもあるか（見出し行は除く）。数字が無い系列は書き込み時に外され、
    // 残りの系列の棒/線の指定がずれるので、こちらで先に除いておく（データが入れば翌日戻る）
    const hasNumber = src => {
      const g = src.sourceRange && src.sourceRange.sources && src.sourceRange.sources[0];
      if (!g) return false;
      for (let r = (g.startRowIndex || 0) + 1; r < g.endRowIndex && r < values.length; r++) {
        for (let c = g.startColumnIndex || 0; c < g.endColumnIndex; c++) {
          if (typeof values[r][c] === 'number') return true;
        }
      }
      return false;
    };
    const tpl = {};
    (bySheet[tplId] || []).forEach(c => { tpl[anchor(c)] = c; });
    (bySheet[newId] || []).forEach(c => {
      const t = tpl[anchor(c)];
      if (!t) return;
      const spec = JSON.parse(JSON.stringify(t.spec).split(`"sheetId":${tplId}`).join(`"sheetId":${newId}`));
      const b = spec.basicChart;
      if (!b || !b.series) return;
      b.series = b.series.filter(s => hasNumber(s.series));
      if (!b.series.length) return;
      // 軸の範囲は見本ではなく今のグラフの設定を残す（12月対見込は量が多く左軸を自動にしたため）
      if (c.spec.basicChart && c.spec.basicChart.axis) b.axis = c.spec.basicChart.axis;
      if (signature(spec) !== signature(c.spec)) requests.push({ updateChartSpec: { chartId: c.chartId, spec: cleanSpec_(spec) } });
    });
  });
  const failed = [];
  requests.forEach(rq => { if (!applyChartSpec_(rq.updateChartSpec)) failed.push(rq.updateChartSpec.chartId); });
  if (failed.length) Logger.log(`グラフを戻せなかったもの：${failed.join(', ')}`);
  return requests.length - failed.length;
}

/**
 * グラフ1つずつ書き込む。見本に残っている書き込み不可の書式で拒否されたら、
 * エラーに出た項目（例 basicChart.series[3].lineStyle）を外してやり直す。
 */
function applyChartSpec_(upd) {
  for (let i = 0; i < 10; i++) {
    try {
      Sheets.Spreadsheets.batchUpdate({ requests: [{ updateChartSpec: upd }] }, CONFIG.targetId);
      return true;
    } catch (e) {
      const mt = /chartSpec\.([\w.\[\]]+) not supported/.exec(String(e.message || e));
      if (!mt || !deletePath_(upd.spec, mt[1])) {
        Logger.log(`グラフ ${upd.chartId}：${e.message || e}`);
        return false;
      }
    }
  }
  return false;
}

/** "basicChart.series[3].lineStyle" の形の項目を消す。消せたら true */
function deletePath_(obj, path) {
  const keys = path.replace(/\[(\d+)\]/g, '.$1').split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    o = o && o[keys[i]];
    if (o === undefined || o === null) return false;
  }
  const last = keys[keys.length - 1];
  if (!(last in o)) return false;
  delete o[last];
  return true;
}

/** 見本に残っている「棒の系列に線・点の書式」は書き込み時に拒否されるので外す */
function cleanSpec_(spec) {
  const b = spec.basicChart;
  if (!b || !b.series) return spec;
  b.series.forEach(s => {
    const type = s.type || b.chartType;
    if (['LINE', 'AREA', 'STEPPED_AREA', 'SCATTER'].indexOf(type) < 0) delete s.lineStyle;
    if (['LINE', 'SCATTER'].indexOf(type) < 0) {
      delete s.pointStyle;
      (s.styleOverrides || []).forEach(o => delete o.pointStyle);
    }
  });
  if (b.chartType === 'COMBO') delete b.lineSmoothing;
  return spec;
}

// ───────── 小物 ─────────

/** 日付のシリアル値（Date で入れるとシートのタイムゾーン次第で前日になるため） */
function serial_(y, m, d) {
  return (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000;
}

function findMonthTabs_(ss, m) {
  const res = {};
  ss.getSheets().forEach(sh => {
    const t = sh.getName();
    let mt = /^(\d+)月対見込$/.exec(t);
    if (mt && +mt[1] === m) res.taimikomi = sh;
    mt = /^(いなべ|群馬|南丹)(\d+)月売上高/.exec(t);
    if (mt && +mt[2] === m) res[mt[1]] = sh;
  });
  return res;
}

function findReplace_(find, replacement, sheetId) {
  return { findReplace: { find, replacement, sheetId, matchCase: true, includeFormulas: true } };
}

/** IMPORTRANGE の「アクセスを許可」をスクリプトから行う */
function allowImport_(srcId) {
  const url = `https://docs.google.com/spreadsheets/d/${CONFIG.targetId}/externaldata/addimportrangepermissions?donorDoc=${srcId}`;
  UrlFetchApp.fetch(url, {
    method: 'post',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
  });
}

function expectHeader_(head, col, word, site) {
  if (String(head[col]).indexOf(word) < 0) {
    throw new Error(`対見込 2行目 ${colName_(col)}列「${head[col]}」に「${word}」がありません（${site}）。列の並びが変わっていないか確認してください`);
  }
}

function addMonth_(y, m, k) {
  const d = new Date(y, m - 1 + k, 1);
  return { y: d.getFullYear(), m: d.getMonth() + 1 };
}

function isLastDay_(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getDate() === 1;
}

function colName_(i) {
  let s = '';
  for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s;
  return s;
}

function pendingText_(pending) {
  return pending.length ? `収穫管理表が未作成のため旧ファイルのまま：${pending.join('・')}` : '収穫管理表：つなぎ替え済み';
}

function notify_(subject, body) {
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), `[売上高・収穫量] ${subject}`, body);
}

function guard_(label, fn) {
  try {
    fn();
  } catch (e) {
    notify_(`${label}でエラー`, String(e && e.stack || e));
    throw e;
  }
}
