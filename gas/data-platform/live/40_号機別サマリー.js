// ── 工程表の台帳から 号機別サマリー の行を作り直す ──
// 行は「値」で書くので、B列(担当者名) と I列(自社ロット) はシート上で直接入力できる。
// 既存の手入力値は 号機+菌床投入日 をキーに引き継ぐので、実行しても消えない。
// 鹿沼は工程表が無いので対象外（従来どおり手入力運用）。

// 2026-10-20: 南丹の不足21サイクルは工程表の「ta自社菌床NNN」表記が原因だった。
// 00設定 の RULES に追加して解消したので 南丹 を戻した。
// 2026-10-27: 列は3行目の見出しで探す。10/26 に H列「栽培終了月」を挿入したら、
// 列番号固定のままだったため号機がロット名の列に入り、担当者名・自社ロットが消えた。
var サマリー対象 = ['いなべ', '群馬', '南丹'];
var サマリー見出し = {   // 3行目の見出し（完全一致）。号機番号・ロット名の列は非表示
  担当者: '担当者名', 投入: '栽培開始日', 終了: '栽培終了日/栽培日',
  自社ロット: '自社ロット', 菌床数: '菌床数', 号機: '号機番号', ロット: 'ロット名'
};

function 号機別サマリー一括() {
  var out = [];
  for (var i = 0; i < サマリー対象.length; i++) {
    try { out.push(号機別サマリーを更新(サマリー対象[i])); }
    catch (e) { out.push(サマリー対象[i] + ': 失敗 / ' + e.message); }
  }
  return out.join(' / ');
}

function 号機別サマリー_いなべ() { return 号機別サマリーを更新('いなべ'); }
function 号機別サマリー_群馬()   { return 号機別サマリーを更新('群馬'); }
function 号機別サマリー_南丹()   { return 号機別サマリーを更新('南丹'); }

function 号機別サマリーを更新(site) {
  // ① 工程表の台帳を読む
  var tf = DriveApp.getFilesByName('_正規化_工程表');
  if (!tf.hasNext()) return site + ': _正規化_工程表 が見つかりません';
  var 台帳 = SpreadsheetApp.open(tf.next()).getSheetByName('コンテナ台帳');
  if (!台帳) return site + ': コンテナ台帳 タブがありません';
  var T = 台帳.getRange(2, 1, Math.max(台帳.getLastRow() - 1, 1), 12).getValues();

  var rows = [];
  for (var i = 0; i < T.length; i++) {
    if (String(T[i][0]).trim() !== site) continue;
    var 投入 = ymd_(T[i][4]);
    if (!投入) continue;                      // 「開始なし」の行は捨てる
    rows.push({
      号機: String(T[i][1]).trim(),
      ロット: String(T[i][3]).trim(),
      投入: 投入,
      廃棄: ymd_(T[i][5]),
      菌床数: num_(T[i][6])
    });
  }
  if (!rows.length) return site + ': 台帳に対象がありません';

  // ② 実効終了日 ＝ MIN(廃棄日, 次サイクルの投入日−1)。どちらも無ければ栽培中
  var by = {};
  rows.forEach(function (r) { (by[r.号機] = by[r.号機] || []).push(r); });
  Object.keys(by).forEach(function (g) {
    var a = by[g].sort(function (x, y) { return x.投入 < y.投入 ? -1 : 1; });
    for (var i = 0; i < a.length; i++) {
      var lim = (i + 1 < a.length) ? 前日_(a[i + 1].投入) : '';
      if (a[i].廃棄 && lim)   a[i].終了 = (a[i].廃棄 < lim) ? a[i].廃棄 : lim;
      else if (a[i].廃棄)     a[i].終了 = a[i].廃棄;
      else if (lim)           a[i].終了 = lim;
      else                    a[i].終了 = '';
    }
  });

  // ③ 菌床投入日の新しい順
  rows.sort(function (x, y) { return x.投入 < y.投入 ? 1 : (x.投入 > y.投入 ? -1 : 0); });

  // ④ 対象シート
  var sh = SpreadsheetApp.openById(担当号機[site]).getSheetByName('号機別サマリー');
  if (!sh) return site + ': 号機別サマリー がありません';

  // ⑤ 列の位置を3行目の見出しで決める。1つでも見つからなければ何も書かずに止める
  var hd = sh.getRange(3, 1, 1, sh.getLastColumn()).getValues()[0]
             .map(function (v) { return String(v).trim(); });
  var col = {};
  Object.keys(サマリー見出し).forEach(function (k) {
    var j = hd.indexOf(サマリー見出し[k]);
    if (j < 0) throw new Error('3行目に見出し「' + サマリー見出し[k] + '」がありません');
    col[k] = j + 1;
  });
  var 静的 = [1, col.担当者, col.投入, col.終了, col.自社ロット, col.菌床数, col.号機, col.ロット];
  var 右端 = Math.max.apply(null, 静的);   // これより右（担当者マスタ）には触らない

  // ⑥ 既存の手入力値を キー で退避
  var 手入力 = {}, 手入力数 = 0, 引継 = 0;
  var 既存数 = Math.max(sh.getLastRow() - 3, 0);
  if (既存数 > 0) {
    var cur = sh.getRange(4, 1, 既存数, 右端).getValues();
    for (var r = 0; r < cur.length; r++) {
      var 担当 = cur[r][col.担当者 - 1], 自社 = cur[r][col.自社ロット - 1];
      if (担当 === '' && 自社 === '') continue;
      手入力数++;
      var k = String(cur[r][col.号機 - 1]).trim() + '|' + ymd_(cur[r][col.投入 - 1]);
      if (k.charAt(0) !== '|') 手入力[k] = [担当, 自社];
    }
  }

  // ⑦ 数式列のテンプレートを控える（静的列以外で、4行目が数式の列をすべて）
  var f4 = sh.getRange(4, 1, 1, 右端).getFormulasR1C1()[0];
  var tpl = {};
  for (var c = 1; c <= 右端; c++) {
    if (静的.indexOf(c) < 0 && f4[c - 1]) tpl[c] = f4[c - 1];
  }

  // ⑧ 書く値を組み立てる
  var n = rows.length;
  var A = [], B = [], C = [], D = [], L = [], K = [], U = [], V = [];
  rows.forEach(function (r) {
    var m = 手入力[r.号機 + '|' + r.投入];
    if (m) 引継++;
    A.push([site]);
    B.push([m ? m[0] : '']);
    C.push([日付_(r.投入)]);
    D.push([r.終了 ? 日付_(r.終了) : '=NOW()']);
    L.push([m ? m[1] : '']);
    K.push([r.菌床数 || '']);
    U.push([r.号機]);
    V.push([r.ロット]);
  });
  // 手入力が1件も引き継げないのは列ずれの兆候。消してしまう前に止める
  if (手入力数 > 0 && 引継 === 0) {
    throw new Error('手入力 ' + 手入力数 + '件を1件も引き継げないので中止（列の並びを確認）');
  }

  // ⑨ 行数を合わせる
  if (sh.getMaxRows() < 3 + n) sh.insertRowsAfter(sh.getMaxRows(), 3 + n - sh.getMaxRows());
  if (既存数 > n) sh.getRange(4 + n, 1, 既存数 - n, 右端).clearContent();

  // ⑩ 静的列を書く
  sh.getRange(4, 1,              n, 1).setValues(A);
  sh.getRange(4, col.担当者,     n, 1).setValues(B);
  sh.getRange(4, col.投入,       n, 1).setValues(C);
  sh.getRange(4, col.終了,       n, 1).setValues(D);
  sh.getRange(4, col.自社ロット, n, 1).setValues(L);
  sh.getRange(4, col.菌床数,     n, 1).setValues(K);
  sh.getRange(4, col.号機,       n, 1).setNumberFormat('@').setValues(U);  // "3-9" が日付化しないよう文字列固定
  sh.getRange(4, col.ロット,     n, 1).setValues(V);

  // ⑪ 数式列を敷き直す
  Object.keys(tpl).forEach(function (c) {
    var f = [];
    for (var i = 0; i < n; i++) f.push([tpl[c]]);
    sh.getRange(4, +c, n, 1).setFormulasR1C1(f);
  });

  return site + ': ' + n + 'サイクル / 手入力の引き継ぎ ' + 引継 + '件';
}

function 前日_(ymd) {
  var p = ymd.split('-');
  var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function 日付_(ymd) {
  var p = ymd.split('-');
  return new Date(+p[0], +p[1] - 1, +p[2]);
}
