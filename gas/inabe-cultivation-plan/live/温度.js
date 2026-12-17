function copyData() {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("温度シート");
    const sourceRange = sheet.getRange(10, 1, 1, sheet.getLastColumn());
    const sourceData = sourceRange.getValues();
    console.log("sourceData:",sourceData);
    
    // Translate the data to the first row, with a 2-cell gap
    for (var i = 0; i < sourceData[0].length; i++) {
        var targetCell = sheet.getRange(1, 2 + i*3);  // Starts from B1 (column number 2), and adds 3 for every subsequent cell
        targetCell.setValue(sourceData[0][i]);
      }
    }