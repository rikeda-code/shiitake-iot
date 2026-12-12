// ── 実行順：工程表 → 号機別サマリー → 拠点ごとの収穫明細 → 温度 ──
// 2026-11-13: 収穫明細を先に回し、温度の2つは最後へ（号機別サマリーに効くのは収穫明細のほう）
var 実行順 = ['工程表', '号機別サマリー', 'いなべ', '群馬', '南丹', '鹿沼', '温度集計表', '温度CSV'];

var WORKER = 'autoRunNext';   // 5分ごとに起きて、残りのステップを続ける
var DAILY  = 'dailyKick';     // 毎朝リセットして回し直す。※ASCII名必須
var 開始時刻 = 5;              // 毎朝5時（Google の仕様で前後15分ずれることがある）
var 開始分   = 0;
var 間隔分   = 5;              // WORKER の間隔（1/5/10/15/30 のどれか）
var 続ける上限秒 = 5 * 60;     // 1回の実行でこの秒数を過ぎたら次のステップは次の WORKER に回す
var 設定版 = '2026-11-13 5:00開始・5分間隔';

// 2026-11-13 変更前は「毎朝5時台のどこか（5:51ごろ）に開始・30分ごとに1ステップ」で、
// 全部終わるのが9:15ごろだった。いまは5:00ごろ開始、終わったら間を空けずに次へ進むので6時台に終わる見込み。

function 自動実行を開始() {
  時刻だけ設定し直す();
  dailyKick();
  return '設定しました。進捗は _自動実行ログ を見てください。';
}

// 今は回さず、毎朝のトリガーだけ作り直す（明朝から新しい時刻で動く）
function 時刻だけ設定し直す() {
  トリガー削除_(DAILY);
  ScriptApp.newTrigger(DAILY).timeBased().atHour(開始時刻).nearMinute(開始分).everyDays(1).create();
  PropertiesService.getScriptProperties().setProperty('自動実行_設定版', 設定版);
  記録('=== 毎朝 ' + 開始時刻 + ':' + ('0' + 開始分).slice(-2) + 'ごろに自動実行する設定にしました（' + 設定版 + '） ===');
  return '明朝から ' + 開始時刻 + ':' + ('0' + 開始分).slice(-2) + 'ごろに開始します';
}

function dailyKick() {
  var P = PropertiesService.getScriptProperties();
  // 古い設定のトリガーで起きた日は、ここで新しい時刻のトリガーに作り直す（手作業なしで翌日から切り替わる）
  if (P.getProperty('自動実行_設定版') !== 設定版) 時刻だけ設定し直す();
  P.setProperty('進捗', '0');
  トリガー削除_(WORKER);
  ScriptApp.newTrigger(WORKER).timeBased().everyMinutes(間隔分).create();
  記録('--- 本日分の取り込みを開始 ---');
  autoRunNext();
}

function autoRunNext() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;   // 前の処理が実行中。5分ごとに起きるのでログには残さない
  try {
    var P = PropertiesService.getScriptProperties();
    var t開始 = new Date();
    while (true) {
      var i = parseInt(P.getProperty('進捗') || '0', 10);
      if (i >= 実行順.length) {
        トリガー削除_(WORKER);        // ワーカーだけ止める。毎朝トリガーは残す
        記録('=== 本日分 完了 ===');
        return;
      }
      // 長いステップ（いなべは最大20分超）の後に続けると時間切れになるので、次の WORKER に回す
      if ((new Date() - t開始) / 1000 > 続ける上限秒) return;

      var step = 実行順[i];
      P.setProperty('進捗', String(i + 1));
      記録(step + ' : 開始');
      var t0 = new Date();
      try {
        var r = (step === '工程表')         ? 正規化_工程表()
              : (step === '号機別サマリー') ? 号機別サマリー一括()
              : (step === '温度集計表')     ? 温度集計表_号機追加()
              : (step === '温度CSV')        ? 温度CSV_取込()
              :                               正規化_収穫明細(step);
        記録(step + ' : 成功 / ' + r + ' / ' + Math.round((new Date() - t0) / 1000) + '秒');
      } catch (e) {
        記録(step + ' : 失敗 / ' + e.message + ' / ' + String(e.stack || '').slice(0, 300));
      }
    }
  } finally {
    lock.releaseLock();
  }
}

function 自動実行を止める() {
  トリガー削除_(WORKER);
  トリガー削除_(DAILY);
  記録('=== 手動で停止 ===');
  return '止めました';
}

function トリガー削除_(name) {
  var ts = ScriptApp.getProjectTriggers();
  for (var i = 0; i < ts.length; i++) {
    if (ts[i].getHandlerFunction() === name) ScriptApp.deleteTrigger(ts[i]);
  }
}

function 記録(msg) {
  var name = '_自動実行ログ';
  var fs = DriveApp.getFilesByName(name);
  var ss = fs.hasNext() ? SpreadsheetApp.open(fs.next()) : SpreadsheetApp.create(name);
  // 「=== 〜 ===」が数式と解釈されて #ERROR! になっていたので、先頭が = + - @ なら文字列として書く
  msg = String(msg);
  if (/^[=+\-@]/.test(msg)) msg = "'" + msg;
  ss.getSheets()[0].appendRow([new Date(), msg]);
}
