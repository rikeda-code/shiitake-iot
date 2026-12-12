function getSheetNames() {
  // スプレッドシートのIDを指定
  var spreadsheetId = '1WutqqoLXl60Mp0XR05PeGUa6eeBxJUW5FrXwINzVp3g';

  // スプレッドシートを開く
  var spreadsheet = SpreadsheetApp.openById(spreadsheetId);

  // シート名のリストを作成
  var sheetNames = spreadsheet.getSheets().map(function(sheet) {
    return sheet.getName();
  });

  // ログにシート名のリストを出力
  Logger.log(sheetNames);

  // シート名のリストを返す
  return sheetNames;
}