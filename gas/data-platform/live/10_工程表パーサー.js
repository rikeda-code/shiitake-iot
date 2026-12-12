function 正規化_工程表() {
  var 数値のみ = /^[\s0-9０-９.,/~\-()]*(kg|箱|個|枚|℃|時|h)?[\s]*$/i;
  var 履歴対象 = { '注水': 1, '散水': 1, '芽かき': 1, '点検': 1, '掃除': 1, '散水止': 1 };
  var 台帳 = [], 作業 = [], 未解釈 = {}, 診断 = [];

  for (var site in 工程表) {
    var sh = SpreadsheetApp.openById(工程表[site].id).getSheetByName(工程表[site].tab);
    if (!sh) { 診断.push(site + ': タブ「' + 工程表[site].tab + '」が見つかりません'); continue; }
    var LR = sh.getLastRow(), LC = sh.getLastColumn();
    var vals = sh.getRange(1, 1, LR, LC).getValues();

    // 1行目の日付ヘッダを解釈（Date型と "M/D" 文字列の両方に対応）
    var 日付 = [], 型 = {}, 基準年 = null, 前月 = null;
    for (var c = 3; c < LC; c++) {
      var h = vals[0][c];
      if (h instanceof Date) {
        日付[c] = new Date(h.getFullYear(), h.getMonth(), h.getDate());
        型['日付型'] = (型['日付型'] || 0) + 1;
      } else if (h !== '' && h !== null) {
        var m = String(h).match(/^([0-9]{1,2})[\/月]([0-9]{1,2})/);
        if (m) {
          型['文字列(年は推定)'] = (型['文字列(年は推定)'] || 0) + 1;
          var mo = parseInt(m[1], 10), da = parseInt(m[2], 10);
          if (基準年 === null) 基準年 = new Date().getFullYear();
          if (前月 !== null && mo < 前月) 基準年++;
          前月 = mo;
          日付[c] = new Date(基準年, mo - 1, da);
        } else {
          var kk = '不明「' + String(h).slice(0, 10) + '」';
          型[kk] = (型[kk] || 0) + 1;
        }
      }
    }
    var 日付数 = 日付.filter(function (x) { return x; }).length;
    var 最初 = null, 最後 = null;
    for (var k = 0; k < 日付.length; k++) if (日付[k]) { if (!最初) 最初 = 日付[k]; 最後 = 日付[k]; }
    診断.push(site + ': 行' + LR + ' 列' + LC + ' / 日付列 ' + 日付数 +
      ' (' + fmt(最初) + '〜' + fmt(最後) + ') / ヘッダ型 ' + JSON.stringify(型));

    // 号機行ごとに走査
    // 今日より後のセルは「予定」。予定の菌床入れ・廃棄でサイクルを開始・終了させない（2026-10-20）
    var 今日 = new Date(); 今日.setHours(0, 0, 0, 0);
    var 号機数 = 0;
    for (var r = 1; r < LR; r++) {
      // 号機は "12" のような数字か "2-1" のような複合番号。
      // 複合番号はスプレッドシートが日付に変換していることがあるため 号機正規化_ で戻す。
      var 号機 = 号機正規化_(vals[r][2]);
      if (!号機) continue;
      号機数++;
      var cyc = null, cycles = [];

      for (var c2 = 3; c2 < LC; c2++) {
        var raw = vals[r][c2];
        if (raw === '' || raw === null) continue;
        var txt = String(raw).trim();
        if (!txt || !日付[c2]) continue;

        var pm = txt.match(/^(ta|za|oa)/);
        var pre = pm ? pm[1] : '';
        var hit = false;

        for (var i = 0; i < RULES.length; i++) {
          var mm = txt.match(RULES[i].re);
          if (!mm) continue;
          hit = true;
          var ty = RULES[i].t;
          // 予定の菌床入れ・廃棄は読まない。サイクルが無いところへの予定作業も読まない（開始なしの偽サイクルになるため）
          if (日付[c2] > 今日 && (ty === '開始' || ty === '終了' || !cyc)) break;

          if (ty === '開始') {
            if (cyc) { cyc.異常 = (cyc.異常 ? cyc.異常 + '/' : '') + '前サイクル未終了'; cycles.push(cyc); }
            cyc = { 開始: 日付[c2], 菌床数: num(mm[1]), 記号: RULES[i].記号 || pre, 注水: 0, 散水: 0, 芽かき: 0, 回次: {} };
          } else if (ty === '終了') {
            if (!cyc) cyc = { 開始: null, 菌床数: '', 記号: pre, 注水: 0, 散水: 0, 芽かき: 0, 回次: {}, 異常: '開始なし' };
            cyc.終了 = 日付[c2];
            cyc.廃棄数 = num(mm[1]);
            if (!cyc.記号 && pre) cyc.記号 = pre;
            cycles.push(cyc);
            cyc = null;
          } else {
            if (!cyc) cyc = { 開始: null, 菌床数: '', 記号: pre, 注水: 0, 散水: 0, 芽かき: 0, 回次: {}, 異常: '開始なし' };
            if (ty === '注水') cyc.注水++;
            else if (ty === '散水') cyc.散水++;
            else if (ty === '芽かき') cyc.芽かき++;
            else if (ty === '収穫') {
              var n = mm[1];
              if (!cyc.回次[n]) cyc.回次[n] = { 初: 日付[c2], 終: 日付[c2] };
              else cyc.回次[n].終 = 日付[c2];
            }
            if (!cyc.記号 && pre) cyc.記号 = pre;
          }

          if (履歴対象[ty]) 作業.push([fmt(日付[c2]), site, 号機, pre, ロット名[pre] || '', ty, txt]);
          if (ty === '開始' || ty === '終了') break;   // 開始・終了は単独イベント
        }

        if (!hit && !数値のみ.test(txt)) {
          var key = txt.replace(/[0-9０-９]+/g, '#');
          if (!未解釈[key]) 未解釈[key] = { n: 0, 例: site + ' ' + 号機 + '号機 ' + fmt(日付[c2]) + ' 「' + txt + '」' };
          未解釈[key].n++;
        }
      }

      if (cyc) { cyc.異常 = (cyc.異常 ? cyc.異常 + '/' : '') + '栽培中'; cycles.push(cyc); }

      for (var z = 0; z < cycles.length; z++) {
        var y = cycles[z];
        台帳.push([site, 号機, y.記号 || '', ロット名[y.記号] || '', fmt(y.開始), fmt(y.終了),
          y.菌床数 || '', y.廃棄数 || '',
          (y.開始 && y.終了) ? Math.round((y.終了 - y.開始) / 86400000) : '',
          y.終了 ? '終了' : '栽培中', y.異常 || '',
          fmt(pick(y, '1', '初')), fmt(pick(y, '1', '終')),
          fmt(pick(y, '2', '初')), fmt(pick(y, '2', '終')),
          fmt(pick(y, '3', '初')), fmt(pick(y, '3', '終')),
          y.注水, y.散水, y.芽かき]);
      }
    }
    診断.push('   └ 号機行 ' + 号機数 + ' 件を走査');
  }

  function num(s) { return parseInt(String(s).replace(/,/g, ''), 10) || ''; }
  function pick(y, n, k) { return (y.回次 && y.回次[n]) ? y.回次[n][k] : null; }
  function fmt(d) {
    if (!d) return '';
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  // 出力は固定名で上書きする（毎回別ファイルだとダッシュボードから参照先を固定できない）
  var 既存 = DriveApp.getFilesByName('_正規化_工程表');
  var ss = 既存.hasNext() ? SpreadsheetApp.open(既存.next()) : SpreadsheetApp.create('_正規化_工程表');
  function put(name, head, rows) {
    var s = ss.getSheetByName(name) || ss.insertSheet(name);
    s.clear();
    // 号機の "3-1" を書き込むとスプレッドシートが日付と解釈し、
    // 同じ列の "1" が日付として読めずに空になってしまう。全列を文字列固定にして防ぐ。
    s.getRange(1, 1, s.getMaxRows(), s.getMaxColumns()).setNumberFormat('@');
    var all = [head].concat(rows.length ? rows : [head.map(function () { return ''; })]);
    s.getRange(1, 1, all.length, head.length).setValues(all);
    s.setFrozenRows(1);
  }
  put('診断', ['内容'], 診断.map(function (x) { return [x]; }));
  put('コンテナ台帳', ['拠点', '号機', 'ロット記号', 'ロット名', '菌床投入日', '廃棄日', '菌床数', '廃棄数',
    '栽培日数', '状態', '異常', '1回目開始', '1回目終了', '2回目開始', '2回目終了', '3回目開始', '3回目終了',
    '注水回数', '散水回数', '芽かき回数'], 台帳);
  put('作業履歴', ['日付', '拠点', '号機', 'ロット記号', 'ロット名', '作業', '原文'], 作業);
  var un = Object.keys(未解釈).map(function (k) { return [k, 未解釈[k].n, 未解釈[k].例]; })
    .sort(function (a, b) { return b[1] - a[1]; });
  put('未解釈', ['パターン', '件数', '例'], un);
  var def = ss.getSheets()[0];
  if (def && ['シート1', 'Sheet1'].indexOf(def.getName()) >= 0 && ss.getSheets().length > 1) ss.deleteSheet(def);

  return '台帳 ' + 台帳.length + '件 / 作業 ' + 作業.length + '件 / 未解釈 ' + un.length + 'パターン → ' + ss.getName();
}
