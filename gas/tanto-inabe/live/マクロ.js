function CLEAR_TEMPERATURE() {
  var spreadsheet = SpreadsheetApp.getActive();
  spreadsheet.getRangeList(['S87:AP87', 'S91:AP91', 'S95:AP95', 'S99:AP99', 'S103:AP103', 'S107:AP107', 'S111:AP111']).activate()
  .clear({contentsOnly: true, skipFilteredRows: true});
};