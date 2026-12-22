// ── ファーム温度集計表の「保留」と「確認」（2026-12-22）──
// 50_温度集計表 の判定で見つかった問題（A〜E）を、次の3か所で知らせる。メールは送らない。
//   ・_自動実行ログ の「温度集計表_保留」タブ：保留の状態を持つ台帳（拠点・号機・パターン・内容・見つけた日・状態…）
//   ・ファーム温度集計表の「取込」タブの上の行（今の中身より右の列）：保留と確認の一覧。毎朝の自動実行と取込のたびに書き直す
//   ・温度集計表の見出しのセル：保留の列は赤、確認（D）の列は黄色の背景とメモ。解けたら元の色とメモに戻す
// 保留（A・B・C）は、取込ページ（52_温度CSV_ボタン）で号機ごとに OK／キャンセルを選ぶ。
//   OK → この下の 温度集計表_OK_ で直す（直す前にその号機の列を「温度集計表_控え_MMdd_HHmm」タブに写す）
//   キャンセル → 状態を「キャンセル」にして保留のまま（51 はその号機に温度を入れない）
var 温度集計表_保留タブ = '温度集計表_保留';
var 温度集計表_取込タブ = '取込';
var 温度集計表_保留見出し = ['拠点', '号機', 'パターン', '内容', '見つけた日', '状態', '決めた日時', '対象'];
var 温度集計表_保留中 = ['保留中', 'キャンセル'];          // この状態の行は保留（51 は入れない・取込ページで選ぶ）
var 温度集計表_続く状態 = ['保留中', 'キャンセル', '確認だけ'];   // 一覧に出す状態
var 温度集計表_赤 = '#f4c7c3', 温度集計表_黄 = '#fff2cc';
var 温度集計表_印 = ['【保留】', '【確認】'];             // 見出しのセルのメモの頭（自分で付けた印かどうか）
var 温度集計表_CSV取り直し日数 = 14;                     // A で下へずらしたときに取り込み直すメールの日数
var 温度集計表_履歴日数 = 60;                           // OK済み・解消の行をこの日数で台帳から消す

// ── 台帳 ──

function 温度集計表_ログ_() {
  var fs = DriveApp.getFilesByName('_自動実行ログ');
  return fs.hasNext() ? SpreadsheetApp.open(fs.next()) : SpreadsheetApp.create('_自動実行ログ');
}

function 温度集計表_保留帳_() {
  var ss = 温度集計表_ログ_();
  var sh = ss.getSheetByName(温度集計表_保留タブ);
  var 行 = [];
  if (sh && sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 温度集計表_保留見出し.length).getValues().forEach(function (r) {
      if (!String(r[0]).trim()) return;
      行.push({ 拠点: String(r[0]).trim(), 号機: String(r[1]).trim(), パターン: String(r[2]).trim(), 内容: String(r[3]),
                見つけた日: r[4], 状態: String(r[5]).trim(), 決めた日時: r[6], 対象: String(r[7]).trim() });
    });
  }
  return { ss: ss, 行: 行 };
}

function 温度集計表_保留キー_(r) { return [r.拠点, r.号機, r.パターン.charAt(0), r.対象].join('|'); }

// 判定の結果を台帳に入れる。続いている問題は「見つけた日」と状態をそのままにし、内容だけ新しくする。
// その拠点で見つからなくなった問題は「解消」にする
function 温度集計表_保留帳_反映_(帳, site, 問題, 今日) {
  var 見た = {};
  問題.forEach(function (p) {
    var r = { 拠点: site, 号機: p.号機, パターン: p.パターン, 対象: p.対象 };
    var k = 温度集計表_保留キー_(r);
    見た[k] = true;
    var 今 = 帳.行.filter(function (x) { return 温度集計表_続く状態.indexOf(x.状態) >= 0 && 温度集計表_保留キー_(x) === k; })[0];
    if (今) { 今.内容 = p.内容; 今.パターン = p.パターン; return; }
    r.内容 = p.内容;
    r.見つけた日 = new Date(今日.getFullYear(), 今日.getMonth(), 今日.getDate());
    r.状態 = p.保留 ? '保留中' : '確認だけ';
    r.決めた日時 = '';
    帳.行.push(r);
  });
  帳.行.forEach(function (x) {
    if (x.拠点 !== site || 温度集計表_続く状態.indexOf(x.状態) < 0 || 見た[温度集計表_保留キー_(x)]) return;
    x.状態 = '解消';
    x.決めた日時 = new Date();
  });
}

function 温度集計表_保留帳を書く_(帳) {
  var 古い = new Date(Date.now() - 温度集計表_履歴日数 * 86400000);
  帳.行 = 帳.行.filter(function (x) {
    return 温度集計表_続く状態.indexOf(x.状態) >= 0 || !(x.決めた日時 instanceof Date) || x.決めた日時 >= 古い;
  });
  var sh = 帳.ss.getSheetByName(温度集計表_保留タブ) || 帳.ss.insertSheet(温度集計表_保留タブ);
  sh.clearContents();
  var hd = 温度集計表_保留見出し;
  var out = [hd].concat(帳.行.map(function (x) {
    return [x.拠点, x.号機, x.パターン, x.内容, x.見つけた日, x.状態, x.決めた日時, x.対象];
  }));
  sh.getRange(1, 1, out.length, hd.length).setValues(out);
  sh.getRange(1, 1, 1, hd.length).setFontWeight('bold');
  sh.setFrozenRows(1);
}

// 保留中の号機：{ 拠点: { 号機: 'A' } }（51 が使う）
function 温度集計表_保留中の号機_(帳) {
  var out = {};
  (帳 ? 帳.行 : []).forEach(function (x) {
    if (温度集計表_保留中.indexOf(x.状態) < 0) return;
    (out[x.拠点] = out[x.拠点] || {})[x.号機] = x.パターン.charAt(0);
  });
  return out;
}

function 温度集計表_保留の数_(帳) {
  return 帳.行.filter(function (x) { return 温度集計表_保留中.indexOf(x.状態) >= 0; }).length;
}

// ── 「取込」タブの一覧 ──
// 今の中身より右（中身の右端から1列あけた列）の、1行目から書く。2回目からは1行目の「保留・確認」で始まるセルの列に書き直す。
// 今の中身（取込ページへのリンクなど）は動かさない・消さない
function 温度集計表_一覧を書く_(ss, 帳) {
  var sh = ss.getSheetByName(温度集計表_取込タブ);
  if (!sh) return '一覧: タブ「' + 温度集計表_取込タブ + '」が無いので書かない';
  var 幅 = 6;
  var last = sh.getLastColumn();
  var 一行 = last ? sh.getRange(1, 1, 1, last).getValues()[0] : [];
  var c = 0;
  for (var i = 0; i < 一行.length; i++) if (/^保留・確認/.test(String(一行[i]))) { c = i + 1; break; }
  if (!c) c = last ? last + 2 : 1;
  温度集計表_広げる_(sh, 0, c + 幅 - 1);
  var 範囲 = sh.getRange(1, c, sh.getMaxRows(), 幅);
  範囲.clearContent();
  範囲.setBackground(null);
  範囲.setFontWeight('normal');

  var 時 = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'M/d H:mm');
  var 行 = 帳.行.filter(function (x) { return 温度集計表_続く状態.indexOf(x.状態) >= 0; });
  行.sort(function (a, b) {
    var ka = 温度集計表_保留中.indexOf(a.状態) >= 0 ? 0 : 1, kb = 温度集計表_保留中.indexOf(b.状態) >= 0 ? 0 : 1;
    return ka - kb || (a.拠点 < b.拠点 ? -1 : a.拠点 > b.拠点 ? 1 : 0) || (a.パターン < b.パターン ? -1 : 1);
  });
  if (!行.length) {
    sh.getRange(1, c, 1, 1).setValues([['保留・確認なし（最終確認 ' + 時 + '）']]);
    return '一覧: 保留・確認なし';
  }
  var 保 = 行.filter(function (x) { return 温度集計表_保留中.indexOf(x.状態) >= 0; }).length;
  var out = [
    ['保留・確認の一覧（保留 ' + 保 + '件・確認だけ ' + (行.length - 保) + '件。最終確認 ' + 時 + '）', '', '', '', '', ''],
    ['拠点', '号機', 'パターン', '内容', '見つけた日', '扱い']
  ];
  行.forEach(function (x) {
    var 日 = x.見つけた日 instanceof Date ? Utilities.formatDate(x.見つけた日, 'Asia/Tokyo', 'M/d') : String(x.見つけた日);
    out.push([x.拠点, x.号機, x.パターン, x.内容, 日,
              温度集計表_保留中.indexOf(x.状態) >= 0 ? '保留（' + x.状態 + '）取込ページで OK／キャンセル' : '確認だけ']);
  });
  sh.getRange(1, c, out.length, 幅).setValues(out);
  sh.getRange(1, c, 2, 幅).setFontWeight('bold');
  行.forEach(function (x, j) {
    sh.getRange(3 + j, c, 1, 幅).setBackground(温度集計表_保留中.indexOf(x.状態) >= 0 ? 温度集計表_赤 : 温度集計表_黄);
  });
  return '一覧: 保留 ' + 保 + '件・確認 ' + (行.length - 保) + '件';
}

// ── 見出しのセルの色とメモ ──
// 付ける前の色とメモは スクリプトのプロパティ「温度集計表_色の控え」に { 拠点: { 見出し: {色, メモ} } } で持ち、解けたら戻す
function 温度集計表_色_(sh, site, 問題) {
  var 付ける = {};
  問題.forEach(function (p) {
    if (!p.色) return;
    p.列.forEach(function (h) {
      var 前 = 付ける[h];
      if (前 && 前.色 === '赤') { 前.メモ += '\n' + p.パターン + '：' + p.内容; return; }
      付ける[h] = {
        色: p.色,
        メモ: (p.色 === '赤' ? 温度集計表_印[0] : 温度集計表_印[1]) + p.パターン + '：' + p.内容 +
              (p.色 === '赤' ? '\n取込ページで OK／キャンセルを選んでください' : '\n（確認だけ。直すときは工程表か温度集計表を直してください）')
      };
    });
  });
  var P = PropertiesService.getScriptProperties();
  var 控 = JSON.parse(P.getProperty('温度集計表_色の控え') || '{}');
  var 元 = 控[site] = 控[site] || {};
  var last = sh.getLastColumn();
  if (last < 1) return;
  var r = sh.getRange(1, 1, 1, last);
  var 見 = r.getValues()[0], 色 = r.getBackgrounds()[0], メモ = r.getNotes()[0];
  var ある = {};
  for (var i = 2; i < last; i++) {
    var h = String(見[i]).trim();
    if (!h) continue;
    ある[h] = true;
    var セル = sh.getRange(1, i + 1);
    if (付ける[h]) {
      if (!元[h]) 元[h] = { 色: 色[i], メモ: 温度集計表_自分の印_(メモ[i]) ? '' : メモ[i] };
      if (色[i] !== (付ける[h].色 === '赤' ? 温度集計表_赤 : 温度集計表_黄)) セル.setBackground(付ける[h].色 === '赤' ? 温度集計表_赤 : 温度集計表_黄);
      if (メモ[i] !== 付ける[h].メモ) セル.setNote(付ける[h].メモ);
    } else if (元[h]) {
      セル.setBackground(元[h].色 || null);
      セル.setNote(元[h].メモ || '');
      delete 元[h];
    }
  }
  Object.keys(元).forEach(function (h) { if (!ある[h]) delete 元[h]; });   // 列が消えた・見出しが変わった
  P.setProperty('温度集計表_色の控え', JSON.stringify(控));
}

function 温度集計表_自分の印_(メモ) {
  return 温度集計表_印.some(function (s) { return String(メモ || '').indexOf(s) === 0; });
}

// 見出しの文字が変わる・列を消す前に、その列の色とメモを元に戻す
function 温度集計表_色を戻す_(sh, site, 見出し) {
  var P = PropertiesService.getScriptProperties();
  var 控 = JSON.parse(P.getProperty('温度集計表_色の控え') || '{}');
  var 元 = (控[site] || {})[見出し];
  if (!元) return;
  var 列 = 温度集計表_列番号_(sh, 見出し);
  if (列) {
    sh.getRange(1, 列).setBackground(元.色 || null);
    sh.getRange(1, 列).setNote(元.メモ || '');
  }
  delete 控[site][見出し];
  P.setProperty('温度集計表_色の控え', JSON.stringify(控));
}

// ── 取込ページで OK を押した号機を直す ──
// 今のシートとサマリーでもう一度判定し、同じ問題がまだあれば直す。無ければ「解消」にする。
// 返す：{ 文: 結果の文, 取り直し: A で下へずらしたときの { 拠点, 号機, 列見出し, 開始, 時間 } }
function 温度集計表_OK_(ss, row, 控えタブ) {
  var site = row.拠点;
  var sh = ss.getSheetByName(温度集計表タブ[site]);
  if (!sh) throw new Error('タブ「' + 温度集計表タブ[site] + '」がありません');
  var 今日 = new Date();
  var J = 温度集計表_判定_(sh, 温度集計表_サマリー_(site), 今日);
  var k = 温度集計表_保留キー_(row);
  var p = J.問題.filter(function (q) { return q.保留 && 温度集計表_保留キー_({ 拠点: site, 号機: q.号機, パターン: q.パターン, 対象: q.対象 }) === k; })[0];
  var 名 = site + ' ' + row.号機 + '（' + row.パターン.charAt(0) + '）';
  if (!p) {
    row.状態 = '解消'; row.決めた日時 = new Date();
    return { 文: 名 + '：今の温度集計表と号機別サマリーでは当てはまらないので、何もしない（解消）' };
  }
  // 直す前に、その号機の列を控えに写す
  var 写す = [];
  温度集計表_見出し_(sh).forEach(function (h) {
    if (温度集計表_号機_(h.キー) === p.号機) 写す.push({ 列: h.列, 名: sh.getName() + ' ' + h.列 + '列目 ' + String(J.値[0][h.列 - 1]).trim() });
  });
  var 足す = 写す.map(function (w) { return { 名: w.名, 値: J.値.map(function (r) { return r[w.列 - 1]; }) }; });
  var 文 = '', 取り直し = null;
  var n = J.値.length - 1;   // 2行目から下の行数

  if (p.パターン.charAt(0) === 'A') {
    var 元列 = 温度集計表_列番号_(sh, p.対象);
    var 新 = [], 外 = [], 外数 = 0;
    for (var r = 0; r < n; r++) { 新.push(['']); 外.push(''); }
    for (r = 0; r < n; r++) {
      var v = J.値[r + 1][元列 - 1];
      if (!温度集計表_値あり_(v)) continue;
      var t = r - p.時間;
      if (t < 0 || t >= n) { 外[r] = v; 外数++; } else 新[t][0] = v;
    }
    if (外数) 足す.push({ 名: sh.getName() + ' ' + p.対象 + '：新しい開始より前・表の外にはみ出した分（元の行のまま）', 値: [''].concat(外) });
    温度集計表_控えに写す_(sh, 足す, 控えタブ);
    sh.getRange(2, 元列, n, 1).setValues(新);
    温度集計表_色を戻す_(sh, site, p.対象);
    温度集計表_書き換え_(sh, p.対象, p.c, 今日);
    文 = 名 + '：' + p.対象 + ' → ' + p.c.見出し + '。温度を' + Math.abs(p.時間) + '時間' + (p.時間 > 0 ? '上へ' : '下へ') + 'ずらした';
    if (外数) 文 += '（はみ出した ' + 外数 + '時間は控え「' + 控えタブ + '」に写した）';
    if (p.時間 < 0) 取り直し = { 拠点: site, 号機: p.号機, 列見出し: p.c.見出し, 開始: p.c.開始, 時間: -p.時間 };
  } else if (p.パターン.charAt(0) === 'B') {
    var 余列 = 温度集計表_列番号_(sh, p.余.見出し文字), 先列 = 温度集計表_列番号_(sh, p.先.見出し文字);
    var 変更 = [], 食い違い = [], 違う = 0, 移した = 0;
    for (r = 0; r <= n; r++) 食い違い.push('');
    for (r = 1; r <= n; r++) {
      var x = J.値[r][余列 - 1];
      if (!温度集計表_値あり_(x)) continue;
      var u = r + p.時間;
      if (u < 1 || u > n) { 食い違い[r] = '表の外: ' + x; 違う++; continue; }
      var w = J.値[u][先列 - 1];
      if (!温度集計表_値あり_(w)) { 変更.push({ 行: u + 1, 列: 先列, 値: x }); 移した++; }
      else if (Math.abs(Number(w) - Number(x)) > 0.05) { 食い違い[u] = x; 違う++; }
    }
    if (違う) 足す.push({ 名: sh.getName() + ' ' + p.先.見出し文字 + '：食い違いのため移さなかった ' + p.余.見出し文字 + ' の値（' + p.先.見出し文字 + ' の行）', 値: 食い違い });
    温度集計表_控えに写す_(sh, 足す, 控えタブ);
    温度CSV_書き込み_({ sh: sh, 変更: 変更 });
    温度集計表_色を戻す_(sh, site, p.余.見出し文字);
    温度集計表_色を戻す_(sh, site, p.先.見出し文字);
    sh.deleteColumn(余列);
    文 = 名 + '：' + p.余.見出し文字 + ' の温度 ' + 移した + '時間を ' + p.先.見出し文字 + ' の空欄へ移し、' + p.余.見出し文字 + ' の列を消した';
    if (違う) 文 += '（食い違い・表の外 ' + 違う + '時間は上書きせず、控え「' + 控えタブ + '」に写した）';
  } else {
    温度集計表_控えに写す_(sh, 足す, 控えタブ);
    温度集計表_列を足す_(sh, p.c, 今日);
    文 = 名 + '：新しい列 ' + p.c.見出し + ' を足した';
  }
  row.状態 = 'OK済み'; row.決めた日時 = new Date();
  return { 文: 文, 取り直し: 取り直し };
}

// A で下へずらしたあと、空いた行（新しい開始から 時間 時間）が CSV で埋まったかを見る
function 温度集計表_埋まったか_(ss, x) {
  var sh = ss.getSheetByName(温度集計表タブ[x.拠点]);
  var 列 = 温度集計表_列番号_(sh, x.列見出し);
  if (!列) return '';
  var v = sh.getRange(2, 列, x.時間, 1).getValues();
  var 最初 = null, 最後 = null;
  for (var i = 0; i < v.length; i++) {
    if (温度集計表_値あり_(v[i][0])) continue;
    var t = new Date(x.開始.getFullYear(), x.開始.getMonth(), x.開始.getDate(), 8 + i);
    if (!最初) 最初 = t;
    最後 = t;
  }
  if (!最初) return '';
  return x.拠点 + ' ' + x.号機 + '：CSV に ' + 温度集計表_md_(最初) + '〜' + 温度集計表_md_(最後) +
         ' が無い。正しい開始日時でエクスポートし直してください';
}

// 控えのタブ（_自動実行ログ「温度集計表_控え_MMdd_HHmm」。51 の「ずれ修正」と同じ形）に列を足す。
// 1行目 = 「（タブ・列）」と列の名前、2行目から = シートの1行目から（A・B列は day・時間）
function 温度集計表_控えに写す_(sh, 列, タブ名) {
  if (!列.length) return;
  var ss = 温度集計表_ログ_();
  var 控 = ss.getSheetByName(タブ名);
  var 行数 = sh.getMaxRows();
  if (!控) {
    控 = ss.insertSheet(タブ名);
    温度集計表_広げる_(控, 行数 + 1, 2);
    var 元 = sh.getRange(1, 1, 行数, 2).getValues();
    控.getRange(1, 1, 1, 2).setValues([['（タブ・列）', '']]);
    控.getRange(2, 1, 行数, 2).setValues(元);
  }
  var c = Math.max(控.getLastColumn(), 2) + 1;
  温度集計表_広げる_(控, 行数 + 1, c + 列.length - 1);
  列.forEach(function (x, j) {
    var out = [[x.名]];
    for (var r = 0; r < 行数; r++) out.push([r < x.値.length ? x.値[r] : '']);
    控.getRange(1, c + j, out.length, 1).setValues(out);
  });
}

// シートの行・列が足りなければ足す（範囲がシートの外になるとエラーになるため。新しいタブは 1000行・26列）
function 温度集計表_広げる_(sh, 行, 列) {
  if (行 && sh.getMaxRows() < 行) sh.insertRowsAfter(sh.getMaxRows(), 行 - sh.getMaxRows());
  if (列 && sh.getMaxColumns() < 列) sh.insertColumnsAfter(sh.getMaxColumns(), 列 - sh.getMaxColumns());
}

function 温度集計表_控えタブ名_() {
  return '温度集計表_控え_' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'MMdd_HHmm');
}
