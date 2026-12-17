function removeAllProtectionsFromSheet() {
  let ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('保護テスト用'); // 保護を解除したいシートの名前を指定

  let protections = sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE); // シートに設定された保護を取得
  console.log(protections[0].getRange().getA1Notation());
  // 各保護を削除
  for (let i = 0; i < protections.length; i++) {
    protections[i].remove();
  }
  
  // シート全体の保護も削除する場合は以下のコメントを解除
  /*
  let sheetProtection = sheet.getProtections(SpreadsheetApp.ProtectionType.SHEET);
  for (let j = 0; j < sheetProtection.length; j++) {
    sheetProtection[j].remove();
  }
  */
}
