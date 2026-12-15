function autoImport() {
  setTodayDate();
  Utilities.sleep(5000); // 必要なら少し待機
  importCSVFromFolderver2();
}

function setTodayDate() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("入力用");
  const today = new Date();
  const dateOnly = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  sheet.getRange("C1").setValue(dateOnly);
  sheet.getRange("C1").setNumberFormat("yyyy/MM/dd");
}