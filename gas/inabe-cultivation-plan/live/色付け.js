function colorSetting() {

  const removeSs=SpreadsheetApp.openById('1X8RMzKwg_DoVMogqCRh78bcqecVgHzvRWc5FeKc1TPM');
  let monthFirst =155;　//12月：93、1月：124、2月：155、3月：183、4月：214
  let containarRow = 48;
  let monthRow = 31;
  const getScheduleColor=removeSs.getSheetByName("栽培管理").getRange(3,monthFirst,containarRow,monthRow).getBackgrounds();
  console.log(getScheduleColor);
  const setScheduleColor=removeSs.getSheetByName("収穫管理").getRange(3,monthFirst,containarRow,monthRow).setBackgrounds(getScheduleColor);
}
