function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu('データベースにCSVインポート')
    .addItem('フォルダ内のCSVをインポートv2', 'importCSVFromFolderver2')
    .addToUi();
  ui.createMenu('◆基準値グラフ')
    .addItem('グラフを作り直す', 'rebuildKijunCharts')
    .addToUi();
}

// フィルタを「すべて表示」にリセットする
function resetFilters(sheet) {
  const filter = sheet.getFilter();
  if (filter) {
    const range = filter.getRange();
    const numColumns = range.getNumColumns();

    for (let i = 1; i <= numColumns; i++) {
      filter.removeColumnFilterCriteria(i);
    }
    console.log('フィルタを「すべて表示」にリセットしました。');
  } else {
    console.log('フィルタが設定されていません。');
  }
}

// A列からF列が空白の場合に空白行を検索
function findFirstEmptyRow(sheet) {
  const range = sheet.getRange(1, 1, sheet.getMaxRows(), 6);
  const columnValues = range.getValues();

  for (let i = 0; i < columnValues.length; i++) {
    if (columnValues[i].every(cell => cell === "")) {
      console.log(`最初の空白行は ${i + 1} 行目です。`);
      return i + 1;
    }
  }
  console.log("空白行が見つかりません。新しい行を返します。");
  return columnValues.length + 1;
}

// 日付を"YYYY/MM/DD"形式に変換
function formatDateToYMD(dateString) {
  try {
    const dateObject = new Date(dateString);
    if (!isNaN(dateObject.getTime())) {
      const year = dateObject.getFullYear();
      const month = ('0' + (dateObject.getMonth() + 1)).slice(-2);
      const day = ('0' + dateObject.getDate()).slice(-2);
      return `${year}/${month}/${day}`;
    }
  } catch (e) {
    console.log(`日付変換エラー: ${dateString} - ${e.message}`);
  }
  return dateString;
}

function importCSVFromFolderver2() {
  const folderId = '1_J29iA7tmDdqJ0O8As2D1eQbFn4hDMD_';
  const spreadsheetId = '1LNUYA5wcr21H_EwqCg5SeIT2JMRCxC-SCHio1tQgkYs';

  const ss = SpreadsheetApp.openById(spreadsheetId);
  const inputSheet = ss.getSheetByName('入力用');
  const sheet = ss.getSheetByName('データベース');

  const dateValue = inputSheet.getRange('C1').getValue();
  if (!dateValue || Object.prototype.toString.call(dateValue) !== '[object Date]') {
    console.log('C1セルに有効な日付がありません。処理を終了します。');
    return;
  }

  const year = dateValue.getFullYear();
  const month = ('0' + (dateValue.getMonth() + 1)).slice(-2);
  const day = ('0' + dateValue.getDate()).slice(-2);
  const targetDatePrefix = `${year}${month}${day}`;

  const folder = DriveApp.getFolderById(folderId);
  const files = folder.getFiles();
  const matchedFiles = [];

  while (files.hasNext()) {
    const file = files.next();
    if (file.getName().startsWith(targetDatePrefix)) {
      matchedFiles.push(file);
    }
  }
  if (matchedFiles.length === 0) {
    console.log('一致するファイルが見つかりません。処理を終了します。');
    return;
  }

  resetFilters(sheet);

  // ★【一括削除】行削除処理を最適化（連続行をまとめて削除）
  const dataValues = sheet.getDataRange().getValues();
  const backgrounds = sheet.getRange(1, 1, dataValues.length, 1).getBackgrounds();
  const rowsToDelete = [];

  for (let i = 0; i < dataValues.length; i++) {
    const cellDate = new Date(dataValues[i][0]);
    if (backgrounds[i][0].toLowerCase() === '#ffffe0' &&
        cellDate.toDateString() === dateValue.toDateString()) {
      rowsToDelete.push(i + 1);
    }
  }

  // 連続行をグループ化して削除（末尾から処理）
  if (rowsToDelete.length > 0) {
    rowsToDelete.sort((a, b) => b - a); // 降順で並び替え
    let startRow = rowsToDelete[0];
    let numRows = 1;

    for (let i = 1; i < rowsToDelete.length; i++) {
      if (rowsToDelete[i] === startRow - numRows) {
        numRows++;
      } else {
        sheet.deleteRows(startRow - numRows + 1, numRows);
        startRow = rowsToDelete[i];
        numRows = 1;
      }
    }
    sheet.deleteRows(startRow - numRows + 1, numRows); // 最後のグループ削除
  }

  console.log(`削除した合計行数: ${rowsToDelete.length}`);

  // CSVデータ収集
  const csvAllData = [];
  matchedFiles.forEach(file => {
    const csvData = Utilities.parseCsv(file.getBlob().getDataAsString());
    csvData.forEach(rowData => {
      if (rowData[0]) {
        rowData[0] = formatDateToYMD(rowData[0]);
      }
      csvAllData.push(rowData);
    });
  });

  if (csvAllData.length === 0) {
    console.log('CSVにデータがありません。終了します。');
    return;
  }

  const csvRowCount = csvAllData.length;
  const csvColCount = csvAllData[0].length;

  // 最後尾に行を一括追加
  const insertRowPos = sheet.getLastRow() + 1;
  sheet.insertRowsAfter(sheet.getLastRow(), csvRowCount);

  // 列数が不足時は追加
  if (csvColCount > sheet.getLastColumn()) {
    sheet.insertColumnsAfter(sheet.getLastColumn(), csvColCount - sheet.getLastColumn());
  }

  // データ書き込み（一括）
  sheet.getRange(insertRowPos, 1, csvRowCount, csvColCount).setValues(csvAllData);

  // 背景色を一括設定
  const bgColors = Array(csvRowCount).fill(['#FFFFE0']);
  sheet.getRange(insertRowPos, 1, csvRowCount, 1).setBackgrounds(bgColors);

  console.log('CSVファイルのインポートが正常に完了しました。');
}

// フィルタをリセット
function resetFilters(sheet) {
  const filter = sheet.getFilter();
  if (filter) {
    const range = filter.getRange();
    const numColumns = range.getNumColumns();
    for (let i = 1; i <= numColumns; i++) {
      filter.removeColumnFilterCriteria(i);
    }
    console.log('フィルタをリセットしました。');
  } else {
    console.log('フィルタがありません。');
  }
}

// 日付を"YYYY/MM/DD"形式に変換
function formatDateToYMD(dateString) {
  try {
    const dateObject = new Date(dateString);
    if (!isNaN(dateObject.getTime())) {
      const year = dateObject.getFullYear();
      const month = ('0' + (dateObject.getMonth() + 1)).slice(-2);
      const day = ('0' + dateObject.getDate()).slice(-2);
      return `${year}/${month}/${day}`;
    }
  } catch (e) {
    console.log(`日付変換エラー: ${dateString} - ${e.message}`);
  }
  return dateString;
}
