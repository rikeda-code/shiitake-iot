// ── 温度CSVをボタンで取り込む（Webアプリ）──
// CSV のメールは池田さんの受信箱にしか届かないので、押した人ではなく
// デプロイした人（池田さん）の権限で動かす（appsscript.json の webapp.executeAs = USER_DEPLOYING）。
// 温度集計表の「取込」タブにこのページへのリンクを置いている。毎朝5時台の自動取り込みも残す。
// ?run=1 で呼ばれたら（温度集計表のメニューから）取り込んで結果の文字だけ返す
//
// 2026-12-22: ページを開いたときに、温度集計表の保留・確認の一覧（53_温度集計表_保留）を出す。
//   保留中の号機があれば号機ごとに OK／キャンセルを選び、「決めて取り込む」で OK の号機を直してから、いつもの取込をする。
//   ?run=1 は保留を処理せずに取り込み、保留があれば「保留が◯件あります。取込ページで確かめてください」を結果に足す。
function doGet(e) {
  if (e && e.parameter && e.parameter.run === '1') {
    return ContentService.createTextOutput('OK:' + tempCsvButtonRun(true));
  }
  return HtmlService.createHtmlOutput(温度CSV_ボタン画面_())
    .setTitle('温度CSV 取り込み')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// 保留を処理せずに取り込む（保留が無いときのボタン・?run=1）
function tempCsvButtonRun(メニュー) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return 'ほかの処理が実行中です。1〜2分おいてもう一度押してください。';
  try {
    var r = 温度CSV_取込();
    var n = 温度集計表_保留の数_(温度集計表_保留帳_());
    if (n) r += ' / 保留が' + n + '件あります。取込ページで確かめてください';
    var who = Session.getActiveUser().getEmail() || '不明';
    記録('温度CSV（' + (メニュー === true ? 'メニュー' : 'ボタン') + ': ' + who + '） : ' + r);
    return r;
  } catch (e) {
    記録('温度CSV（ボタン） : 失敗 / ' + e.message);
    return '失敗しました: ' + e.message;
  } finally {
    lock.releaseLock();
  }
}

// 「決めて取り込む」：決め = [{ キー: 拠点|号機|パターンの記号|対象, ok: true/false }]
// OK の号機を直し（A で下へずらしたものは CSV を14日分取り込み直す）、キャンセルは保留のまま。そのあといつもの取込
function tempCsvDecideRun(決め) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return 'ほかの処理が実行中です。1〜2分おいてもう一度押してください。';
  try {
    var ss = SpreadsheetApp.openById(温度集計表ID);
    var 帳 = 温度集計表_保留帳_();
    var 控えタブ = 温度集計表_控えタブ名_();
    var 文 = [], 取り直し = [], 拠点 = {};
    (決め || []).forEach(function (k) {
      var row = 帳.行.filter(function (x) {
        return 温度集計表_保留中.indexOf(x.状態) >= 0 && 温度集計表_保留キー_(x) === k.キー;
      })[0];
      if (!row) { 文.push(k.キー + '：もう保留ではないので何もしない'); return; }
      if (!k.ok) {
        row.状態 = 'キャンセル'; row.決めた日時 = new Date();
        文.push(row.拠点 + ' ' + row.号機 + '（' + row.パターン.charAt(0) + '）：キャンセル（保留のまま）');
        return;
      }
      try {
        var r = 温度集計表_OK_(ss, row, 控えタブ);
        文.push(r.文);
        if (r.取り直し) 取り直し.push(r.取り直し);
        拠点[row.拠点] = true;
      } catch (e) {
        文.push(row.拠点 + ' ' + row.号機 + '（' + row.パターン.charAt(0) + '）：失敗 / ' + e.message);
      }
    });
    // 直した拠点は、もう一度判定して台帳と見出しの色を新しくする（列を足す・書き換えるはしない）
    Object.keys(拠点).forEach(function (site) {
      try { 温度集計表_拠点_(ss, site, 帳, { 確認だけ: true }); }
      catch (e) { 文.push(site + '：判定のやり直しに失敗 / ' + e.message); }
    });
    温度集計表_保留帳を書く_(帳);
    // A で下へずらした号機：その号機の CSV を14日分取り込み直し、まだ空いている日を知らせる
    var 保留 = 温度集計表_保留中の号機_(帳);
    取り直し.forEach(function (x) {
      var r = 温度CSV_実行_(温度集計表_CSV取り直し日数, 温度CSV_本番, null,
                            { 保留: 保留, 拠点: x.拠点, 号機: x.号機, 確認表なし: true });
      文.push(x.拠点 + ' ' + x.号機 + '：CSV ' + 温度集計表_CSV取り直し日数 + '日分を取り込み直した（' + r + '）');
      var 無い = 温度集計表_埋まったか_(ss, x);
      if (無い) 文.push(無い);
    });
    var r2 = 温度CSV_取込();
    var n = 温度集計表_保留の数_(温度集計表_保留帳_());
    if (n) r2 += ' / 保留が' + n + '件あります';
    文.push('取込：' + r2);
    var who = Session.getActiveUser().getEmail() || '不明';
    記録('温度CSV（取込ページで決めて取り込む: ' + who + '） : ' + 文.join(' / '));
    return 文.join('\n');
  } catch (e) {
    記録('温度CSV（取込ページで決めて取り込む） : 失敗 / ' + e.message);
    return '失敗しました: ' + e.message;
  } finally {
    lock.releaseLock();
  }
}

function 温度CSV_ボタン画面_() {
  var 帳 = null, 読めない = '';
  try { 帳 = 温度集計表_保留帳_(); } catch (e) { 読めない = e.message; }
  var 行 = 帳 ? 帳.行.filter(function (x) { return 温度集計表_続く状態.indexOf(x.状態) >= 0; }) : [];
  var 保 = 行.filter(function (x) { return 温度集計表_保留中.indexOf(x.状態) >= 0; });
  var 確 = 行.filter(function (x) { return 温度集計表_保留中.indexOf(x.状態) < 0; });
  var h = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var 日 = function (d) { return d instanceof Date ? Utilities.formatDate(d, 'Asia/Tokyo', 'M/d') : h(d); };

  var 一覧 = '<h3>保留・確認の一覧</h3>';
  if (読めない) 一覧 += '<p class="warn">一覧を読めませんでした: ' + h(読めない) + '</p>';
  else if (!行.length) 一覧 += '<p>保留・確認なし</p>';
  else {
    一覧 += '<table><tr><th>拠点</th><th>号機</th><th>パターン</th><th>内容</th><th>見つけた日</th><th>選ぶ</th></tr>';
    保.forEach(function (x, i) {
      var k = h(温度集計表_保留キー_(x));
      一覧 += '<tr class="hold"><td>' + h(x.拠点) + '</td><td>' + h(x.号機) + '</td><td>' + h(x.パターン) + '</td><td>' + h(x.内容) +
        (x.状態 === 'キャンセル' ? '<br><small>（前にキャンセル済み）</small>' : '') + '</td><td>' + 日(x.見つけた日) + '</td>' +
        '<td class="pick"><label><input type="radio" name="p' + i + '" value="ok" data-key="' + k + '" onchange="chk()"> OK</label><br>' +
        '<label><input type="radio" name="p' + i + '" value="cancel" data-key="' + k + '" onchange="chk()"> キャンセル</label></td></tr>';
    });
    確.forEach(function (x) {
      一覧 += '<tr class="info"><td>' + h(x.拠点) + '</td><td>' + h(x.号機) + '</td><td>' + h(x.パターン) + '</td><td>' + h(x.内容) +
        '</td><td>' + 日(x.見つけた日) + '</td><td>確認だけ</td></tr>';
    });
    一覧 += '</table>';
  }

  var ボタン = 保.length
    ? '<p>保留が ' + 保.length + '件あります。号機ごとに OK／キャンセルを選んでから押してください。<br>' +
      '<small>OK：内容のとおりに直します（直す前にその号機の列を _自動実行ログ の「温度集計表_控え_日時」タブに写します）。' +
      'キャンセル：何も変えずに保留のまま（その号機には温度を入れません）。</small></p>' +
      '<button id="b" onclick="decide()" disabled>▶ 決めて取り込む</button>'
    : '<button id="b" onclick="go()">▶ 取り込む</button>';

  return '<!doctype html><html><head><meta charset="utf-8"><style>' +
    'body{font-family:sans-serif;margin:24px;line-height:1.7;color:#222}' +
    'button{font-size:18px;padding:12px 28px;border:0;border-radius:8px;background:#1a73e8;color:#fff;cursor:pointer}' +
    'button:disabled{background:#9bb8e8;cursor:default}' +
    '#out{margin-top:20px;padding:12px;background:#f3f6fb;border-radius:8px;white-space:pre-wrap;display:none}' +
    'table{border-collapse:collapse;margin:8px 0 16px;font-size:14px}th,td{border:1px solid #ccc;padding:4px 8px;vertical-align:top;text-align:left}' +
    'tr.hold td{background:#fce8e6}tr.info td{background:#fff8e1}td.pick{white-space:nowrap}.warn{color:#c5221f}' +
    'small{color:#666}</style></head><body>' +
    '<h2>温度CSV 取り込み</h2>' +
    '<p>Govee アプリからエクスポートしたCSV（直近' + 温度CSV_日数 + '日分のメール）を、ファーム温度集計表の空欄に入れます。<br>' +
    '<small>手入力済みのセルは上書きしません。メールが届いてから押してください。</small></p>' +
    一覧 + ボタン +
    '<div id="out"></div>' +
    '<script>' +
    'function chk(){var n=' + 保.length + ',k=0,r=document.querySelectorAll("input[type=radio]");' +
    'for(var i=0;i<r.length;i++)if(r[i].checked)k++;document.getElementById("b").disabled=(k<n);}' +
    'function busy(){var b=document.getElementById("b"),o=document.getElementById("out");' +
    'b.disabled=true;b.textContent="取り込み中…（1分ほどかかります）";o.style.display="none";return o;}' +
    'function done(o,t){o.textContent=t;o.style.display="block";var b=document.getElementById("b");b.textContent="終わりました（ページを開き直すと一覧が新しくなります）";}' +
    'function go(){var o=busy();google.script.run.withSuccessHandler(function(r){o.textContent="完了: "+r+"\\n詳しくは _自動実行ログ の「温度CSV_確認」タブ";o.style.display="block";var b=document.getElementById("b");b.disabled=false;b.textContent="▶ もう一度取り込む";})' +
    '.withFailureHandler(function(e){o.textContent="失敗: "+e.message;o.style.display="block";var b=document.getElementById("b");b.disabled=false;b.textContent="▶ 取り込む";})' +
    '.tempCsvButtonRun();}' +
    'function decide(){var r=document.querySelectorAll("input[type=radio]:checked"),d=[];' +
    'for(var i=0;i<r.length;i++)d.push({キー:r[i].getAttribute("data-key"),ok:r[i].value==="ok"});var o=busy();' +
    'google.script.run.withSuccessHandler(function(t){done(o,"完了:\\n"+t+"\\n詳しくは _自動実行ログ の「温度集計表_保留」「温度CSV_確認」タブ");})' +
    '.withFailureHandler(function(e){done(o,"失敗: "+e.message);})' +
    '.tempCsvDecideRun(d);}' +
    '</script></body></html>';
}
