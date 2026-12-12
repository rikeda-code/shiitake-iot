// ── 温度CSVをボタンで取り込む（Webアプリ）──
// CSV のメールは池田さんの受信箱にしか届かないので、押した人ではなく
// デプロイした人（池田さん）の権限で動かす（appsscript.json の webapp.executeAs = USER_DEPLOYING）。
// 温度集計表の「取込」タブにこのページへのリンクを置いている。毎朝5時台の自動取り込みも残す。
// ?run=1 で呼ばれたら（温度集計表のメニューから）取り込んで結果の文字だけ返す
function doGet(e) {
  if (e && e.parameter && e.parameter.run === '1') {
    return ContentService.createTextOutput('OK:' + tempCsvButtonRun());
  }
  return HtmlService.createHtmlOutput(温度CSV_ボタン画面_())
    .setTitle('温度CSV 取り込み')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function tempCsvButtonRun() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return 'ほかの処理が実行中です。1〜2分おいてもう一度押してください。';
  try {
    var r = 温度CSV_取込();
    var who = Session.getActiveUser().getEmail() || '不明';
    記録('温度CSV（ボタン: ' + who + '） : ' + r);
    return r;
  } catch (e) {
    記録('温度CSV（ボタン） : 失敗 / ' + e.message);
    return '失敗しました: ' + e.message;
  } finally {
    lock.releaseLock();
  }
}

function 温度CSV_ボタン画面_() {
  return '<!doctype html><html><head><meta charset="utf-8"><style>' +
    'body{font-family:sans-serif;margin:24px;line-height:1.7;color:#222}' +
    'button{font-size:18px;padding:12px 28px;border:0;border-radius:8px;background:#1a73e8;color:#fff;cursor:pointer}' +
    'button:disabled{background:#9bb8e8;cursor:default}' +
    '#out{margin-top:20px;padding:12px;background:#f3f6fb;border-radius:8px;white-space:pre-wrap;display:none}' +
    'small{color:#666}</style></head><body>' +
    '<h2>温度CSV 取り込み</h2>' +
    '<p>Govee アプリからエクスポートしたCSV（直近' + 温度CSV_日数 + '日分のメール）を、ファーム温度集計表の空欄に入れます。<br>' +
    '<small>手入力済みのセルは上書きしません。メールが届いてから押してください。</small></p>' +
    '<button id="b" onclick="go()">▶ 取り込む</button>' +
    '<div id="out"></div>' +
    '<script>function go(){var b=document.getElementById("b"),o=document.getElementById("out");' +
    'b.disabled=true;b.textContent="取り込み中…（1分ほどかかります）";o.style.display="none";' +
    'google.script.run.withSuccessHandler(function(r){o.textContent="完了: "+r+"\\n詳しくは _自動実行ログ の「温度CSV_確認」タブ";o.style.display="block";b.disabled=false;b.textContent="▶ もう一度取り込む";})' +
    '.withFailureHandler(function(e){o.textContent="失敗: "+e.message;o.style.display="block";b.disabled=false;b.textContent="▶ 取り込む";})' +
    '.tempCsvButtonRun();}</script></body></html>';
}
