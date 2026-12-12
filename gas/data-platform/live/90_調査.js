function 結果をテキスト化() {
  var id = '14-HhrM315qehsinLE8sB8WNY6qNaGMb7JKfK_lq3q0c';  // 最新の正規化ファイル
  var ss = SpreadsheetApp.openById(id);
  var out = [];
  ['診断', '未解釈'].forEach(function (n) {
    var s = ss.getSheetByName(n);
    if (!s) { out.push('=== ' + n + ' : なし ==='); return; }
    out.push('=== ' + n + ' ===');
    s.getDataRange().getValues().forEach(function (r) {
      out.push(r.map(function (x) { return String(x); }).join('\t'));
    });
    out.push('');
  });
  var f = DriveApp.createFile('_正規化_診断_' + new Date().getTime() + '.txt',
                              out.join('\n'), MimeType.PLAIN_TEXT);
  return 'OK → ' + f.getName();
}
function 台帳の検証() {
  var 重要 = /菌床入れ|廃棄|収穫|注水|散水|芽かき/;
  var out = [];
  function 分割(s, n) {
    var a = [];
    for (var i = 0; i < s.length; i += n) a.push(s.substr(i, n));
    while (a.length < 6) a.push('');
    return a.slice(0, 6);
  }

  for (var site in 工程表) {
    var sh = SpreadsheetApp.openById(工程表[site].id).getSheetByName(工程表[site].tab);
    var LR = sh.getLastRow(), LC = sh.getLastColumn();
    var vals = sh.getRange(1, 1, LR, LC).getValues();
    var 入 = 0, 廃 = 0, 号機数 = 0, 未重要 = {};

    for (var r = 1; r < LR; r++) {
      var g = vals[r][2];
      if (g === '' || g === null || isNaN(Number(g))) continue;
      号機数++;
      for (var c = 3; c < LC; c++) {
        var t = String(vals[r][c] == null ? '' : vals[r][c]).trim();
        if (!t) continue;
        if (/菌床入れ/.test(t)) 入++;
        if (/廃棄/.test(t)) 廃++;
        var hit = false;
        for (var i = 0; i < RULES.length; i++) { if (RULES[i].re.test(t)) { hit = true; break; } }
        if (!hit && 重要.test(t)) {
          var k = t.replace(/[0-9０-９]+/g, '#');
          未重要[k] = (未重要[k] || 0) + 1;
        }
      }
    }
    out.push([site, '号機行', 号機数, '菌床入れ', 入, '廃棄', 廃, '', '', '']);
    var ks = Object.keys(未重要);
    if (!ks.length) out.push([site, '重要語を含む未解釈', 0, '', '', '', '', '', '', '']);
    ks.sort(function (a, b) { return 未重要[b] - 未重要[a]; }).forEach(function (k) {
      out.push([site, '未解釈', 未重要[k]].concat(分割(k, 12)).concat(['']));
    });
  }

  var ss = SpreadsheetApp.create('_台帳検証_' + new Date().getTime());
  var s = ss.getSheets()[0];
  var head = ['拠点', '種別', '件数', '原文1', '原文2', '原文3', '原文4', '原文5', '原文6', ''];
  s.getRange(1, 1, out.length + 1, head.length).setValues([head].concat(out));
  s.setFrozenRows(1);
  return '完了 → ' + ss.getName();
}


