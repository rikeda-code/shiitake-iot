function ontext() {
  SpreadsheetApp.getUi()
      .createMenu('カスタムメニュー')
      .addItem('日付選択', 'selectDateColumn')
      .addItem('色を転写する', 'colorSetting')
      .addToUi();
}

function selectDateColumn() {
// 日付の書式を入力するためのダイアログボックスの表示
  var dateFormat = Browser.inputBox("Enter the date format (e.g. '/' for YYYY/MM/DD):");

  // データの取得
  var data = SpreadsheetApp.getActiveSheet().getDataRange().getValues();
  // 日付の列の探索
  var dateColumnIndex;
  for (var i = 0; i < data[0].length; i++) {
    if (data[0][i].toString().match(dateFormat)) {
      dateColumnIndex = i + 1;
      break;
    }
  }
  
  if (!dateColumnIndex) {
    SpreadsheetApp.getUi().alert('No date column found.');
    return;
  }
  
  // Select the entire column
  sheet.getRange(1, dateColumnIndex, sheet.getLastRow(), 1).activate();
}
