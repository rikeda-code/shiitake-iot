function autoImport() {
  // 南丹では止める：中で呼ぶ importCSVFromFolderver2 が いなべ のデータベースに書き込むため。
  // 「入力用」の C1 に今日の日付を入れる setTodayDate も含めて、何もせずに止める（下の中身は残しておく）
  nantanStopInabeOnly_('autoImport');
  return;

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