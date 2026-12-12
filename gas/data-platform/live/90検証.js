// 90_検証 の 検証_収穫明細() だけを差し替える。
// ファイル末尾の z_ / rd_ / num_ / ymd_ / 書く_ はそのまま残すこと。

function 検証_収穫明細() {
  var 出力名 = '_検証_収穫明細';
  var 結果 = [['拠点', '日付', '項目', '正規化', '収穫管理表', '差']];
  var 概要 = [['拠点', '結果', '備考']];

  var sf = DriveApp.getFilesByName('_正規化_収穫明細');
  if (!sf.hasNext()) return '_正規化_収穫明細 が見つかりません';
  var norm = SpreadsheetApp.open(sf.next());

  var 拠点順 = ['いなべ', '群馬', '南丹', '鹿沼'];
  for (var si = 0; si < 拠点順.length; si++) {
    var site = 拠点順[si];

    // ── 正規化側を日別に集計（秀品 / 優品 / 袋品 / 合計）──
    var N = {};
    var sh = norm.getSheetByName(site);
    if (!sh || sh.getLastRow() < 2) { 概要.push([site, '正規化データなし', '']); continue; }
    var v = sh.getRange(2, 1, sh.getLastRow() - 1, 14).getValues();
    for (var r = 0; r < v.length; r++) {
      var key = ymd_(v[r][0]);
      if (!key) continue;
      if (!N[key]) N[key] = [0, 0, 0, 0];
      N[key][0] += num_(v[r][5])  + num_(v[r][7]) + num_(v[r][9]);   // 秀M+秀L+秀2L
      N[key][1] += num_(v[r][6])  + num_(v[r][8]) + num_(v[r][10]);  // 優M+優L+優2L
      N[key][2] += num_(v[r][11]) + num_(v[r][12]);                  // 袋1+袋2
      N[key][3] += num_(v[r][13]);                                   // 合計
    }

    // ── 収穫管理表の「総計」タブを日別に取得 ──
    var S = {}, 読んだ = 0, 旧 = 0;
    var folders = 月次フォルダ[site];
    if (typeof folders === 'string') folders = [folders];
    var 見た = {};
    for (var gi = 0; gi < folders.length; gi++) {
      var fo;
      try { fo = DriveApp.getFolderById(folders[gi]); } catch (e) { continue; }
      var it = fo.getFilesByType(MimeType.GOOGLE_SHEETS);
      while (it.hasNext()) {
        var f = it.next(), nm = f.getName();
        if (見た[f.getId()]) continue;
        見た[f.getId()] = 1;
        if (nm.indexOf('収穫管理表') < 0) continue;
        if (除外名.test(nm)) continue;
        if (f.getDateCreated() < 取込開始) continue;
        var ss;
        try { ss = SpreadsheetApp.openById(f.getId()); } catch (e2) { continue; }
        var d1 = ss.getSheetByName('1日'), sg = ss.getSheetByName('総計');
        if (!d1 || !sg) { 概要.push([site, 'タブ不足', nm]); continue; }
        var base = d1.getRange(1, 1).getValue();
        if (!(base instanceof Date)) { 概要.push([site, '1日タブの日付が不正', nm]); continue; }

        var LC = Math.min(sg.getLastColumn(), 20);
        var hdr = sg.getRange(3, 1, 1, LC).getValues()[0];
        var iP = -1, iY = -1, iB = -1, iT = -1;
        for (var c = 0; c < LC; c++) {
          var t = String(hdr[c]).trim();
          if (t === '秀品(kg)') iP = c;
          else if (t === '優品(kg)') iY = c;
          else if (t === '袋品(kg)') iB = c;
          else if (t === '日別総収量') iT = c;
        }
        if (iP < 0 || iT < 0) { 概要.push([site, '総計タブの見出しが想定外', nm]); continue; }
        if (iB < 0) 旧++;

        var y = base.getFullYear(), mo = base.getMonth() + 1;
        var g = sg.getRange(4, 1, 31, LC).getValues();
        for (var r2 = 0; r2 < g.length; r2++) {
          var day = num_(g[r2][0]);
          if (!day || day > 31) continue;
          var k = y + '-' + z_(mo) + '-' + z_(day);
          if (iB >= 0) {
            S[k] = [num_(g[r2][iP]), num_(g[r2][iY]), num_(g[r2][iB]), num_(g[r2][iT])];
          } else {
            // 旧レイアウト：優品(kg)列は実際には袋1。袋2は総計タブに無い
            S[k] = [num_(g[r2][iP]), 0, num_(g[r2][iY]), num_(g[r2][iT])];
          }
        }
        読んだ++;
      }
    }

    // ── 突き合わせ ──
    var ks = {}, a;
    for (a in N) ks[a] = 1;
    for (a in S) ks[a] = 1;
    ks = Object.keys(ks).sort();
    var ok = 0, ng = 0;
    var 項目 = ['秀品', '優品', '袋品', '合計'];
    for (var i = 0; i < ks.length; i++) {
      var d = ks[i];
      var n = N[d] || [0, 0, 0, 0], s = S[d] || [0, 0, 0, 0];
      var bad = false;
      for (var j = 0; j < 4; j++) {
        var diff = rd_(n[j] - s[j]);
        if (Math.abs(diff) > 0.01) { 結果.push([site, d, 項目[j], rd_(n[j]), rd_(s[j]), diff]); bad = true; }
      }
      if (bad) ng++; else ok++;
    }
    概要.push([site, '一致 ' + ok + '日 / 不一致 ' + ng + '日',
      '収穫管理表 ' + 読んだ + 'ファイル' + (旧 ? '（うち旧レイアウト ' + 旧 + '）' : '')]);
  }

  var of = DriveApp.getFilesByName(出力名);
  var out = of.hasNext() ? SpreadsheetApp.open(of.next()) : SpreadsheetApp.create(出力名);
  書く_(out, '概要', 概要);
  書く_(out, '差異', 結果);
  var def = out.getSheets()[0];
  if (['シート1', 'Sheet1'].indexOf(def.getName()) >= 0 && out.getSheets().length > 1) out.deleteSheet(def);
  return '検証完了: 差異 ' + (結果.length - 1) + '件 → ' + 出力名;
}

function z_(n) { return ('0' + n).slice(-2); }
function rd_(x) { return Math.round(x * 100) / 100; }

function num_(x) {
  if (typeof x === 'number') return x;
  var s = String(x == null ? '' : x).replace(/[^0-9.\-]/g, '');
  return s === '' || isNaN(Number(s)) ? 0 : Number(s);
}

function ymd_(x) {
  if (x instanceof Date) return x.getFullYear() + '-' + z_(x.getMonth() + 1) + '-' + z_(x.getDate());
  var s = String(x == null ? '' : x).slice(0, 10);
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s) ? s : '';
}

function 書く_(ss, name, rows) {
  var s = ss.getSheetByName(name) || ss.insertSheet(name);
  s.clear();
  if (!rows.length) return;
  var w = 0;
  for (var i = 0; i < rows.length; i++) w = Math.max(w, rows[i].length);
  for (var j = 0; j < rows.length; j++) while (rows[j].length < w) rows[j].push('');
  s.getRange(1, 1, rows.length, w).setValues(rows);
  s.setFrozenRows(1);
}
