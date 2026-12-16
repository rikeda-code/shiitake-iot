function appendDataToDB() {
  // 南丹では止める：送り先が いなべ のスプレッドシートのまま。押すと いなべ の「入力用」を いなべ のデータベースに送り、
  // いなべ の「入力用」を空にしてしまう。「入力用」タブのボタンはシートに残っていてよい（押すとメッセージが出て止まる）。
  // 下の中身は、将来 南丹用に直すときのために残しておく（止める関数 nantanStopInabeOnly_ は CSVHHHHMMDD.js にある）
  nantanStopInabeOnly_('appendDataToDB');
  return;

  const spreadsheet = SpreadsheetApp.openById("1LNUYA5wcr21H_EwqCg5SeIT2JMRCxC-SCHio1tQgkYs");
  
  // "入力用"シートと"DB"シートを取得
  const inputSheet = spreadsheet.getSheetByName("入力用");
  const dbSheet = spreadsheet.getSheetByName("データベース");
  var appendData = [];
  
  // "入力用"シートからデータを取得
  const inputDate = inputSheet.getRange(1,3,1,1).getValue(); // 1行3列目のデータを取得
  const inputColumnName = inputSheet.getRange(2,2,1,88).getValues().flat(); // 3行2列目から3行35列目のデータを取得
  console.log(inputDate);
  console.log(inputColumnName);

  const inputData_SyuS9 = inputSheet.getRange(4,2,38,4).getValues();
  const inputData_SyuM8 = inputSheet.getRange(4,6,38,4).getValues();
  const inputData_SyuL6 = inputSheet.getRange(4,10,38,4).getValues();
  const inputData_Syu2L4 = inputSheet.getRange(4,14,38,4).getValues();
  const inputData_YuM8 = inputSheet.getRange(4,18,38,4).getValues();
  const inputData_YuL6 = inputSheet.getRange(4,22,38,4).getValues();
  const inputData_Yu2L4 = inputSheet.getRange(4,26,38,4).getValues();
  const inputData_Dai_Syu2L8 = inputSheet.getRange(4,30,38,4).getValues();
  const inputData_Dai_Syu3L6 = inputSheet.getRange(4,34,38,4).getValues();
  const inputData_Dai_Yu2L8 = inputSheet.getRange(4,38,38,4).getValues();
  const inputData_Dai_Yu3L6 = inputSheet.getRange(4,42,38,4).getValues();
  const inputData_Fukuro200 = inputSheet.getRange(4,46,38,4).getValues();
  const inputData_Fukuro150 = inputSheet.getRange(4,50,38,4).getValues();
  const inputData_Dai_Fukuro500 = inputSheet.getRange(4,54,38,4).getValues();
  const inputData_Yu2L_Fukuro = inputSheet.getRange(4,58,38,4).getValues();
  const inputData_Houju_6 = inputSheet.getRange(4,62,38,4).getValues();
  const inputData_Houju_8 = inputSheet.getRange(4,66,38,4).getValues();
  const inputData_SyuBara = inputSheet.getRange(4,70,38,4).getValues();
  const inputData_YuBara = inputSheet.getRange(4,74,38,4).getValues();
  const inputData_Mixed = inputSheet.getRange(4,78,38,4).getValues();
  const inputData_Free1 = inputSheet.getRange(4,82,38,4).getValues();
  const inputData_Free2 = inputSheet.getRange(4,86,38,4).getValues();
  // "DB"シートのデータの最後の行を取得
  const lastRow = dbSheet.getLastRow();

  // "DB"シートに書き込むデータを準備
   let dataToAppend = [
  [inputDate, inputColumnName[0], inputData_SyuS9],
  [inputDate, inputColumnName[4], inputData_SyuM8],
  [inputDate, inputColumnName[8], inputData_SyuL6],
  [inputDate, inputColumnName[12], inputData_Syu2L4],
  [inputDate, inputColumnName[16], inputData_YuM8],
  [inputDate, inputColumnName[20], inputData_YuL6],
  [inputDate, inputColumnName[24], inputData_Yu2L4],
  [inputDate, inputColumnName[28], inputData_Dai_Syu2L8],
  [inputDate, inputColumnName[32], inputData_Dai_Syu3L6],
  [inputDate, inputColumnName[36], inputData_Dai_Yu2L8],
  [inputDate, inputColumnName[40], inputData_Dai_Yu3L6],
  [inputDate, inputColumnName[44], inputData_Fukuro200],
  [inputDate, inputColumnName[48], inputData_Fukuro150],
  [inputDate, inputColumnName[52], inputData_Dai_Fukuro500],
  [inputDate, inputColumnName[56], inputData_Yu2L_Fukuro],
  [inputDate, inputColumnName[60], inputData_Houju_6],
  [inputDate, inputColumnName[64], inputData_Houju_8],
  [inputDate, inputColumnName[68], inputData_SyuBara],
  [inputDate, inputColumnName[72], inputData_YuBara],
  [inputDate, inputColumnName[76], inputData_Mixed],
  [inputDate, inputColumnName[80], inputData_Free1],
  [inputDate, inputColumnName[84], inputData_Free2]];

// 各データをチェックし、空でない場合のみappendDataに追加
  dataToAppend.forEach(item => {
      const result = MakingAppendData(item[0], item[1], item[2]);
      if (result.length > 0) {
          appendData = appendData.concat(result);
      }
  });

// データを "DB" シートに書き込み
console.log(appendData);
if (appendData.length > 0 && appendData[0].length > 0) {
  dbSheet.getRange(lastRow + 1, 1, appendData.length, appendData[0].length).setValues(appendData);
console.log("入力シートをクリアします");
// "入力用"シートをクリア
inputSheet.getRange(4,2,38,88).clearContent();
console.log("入力シートをクリアしました");
}
}

function MakingAppendData(date, productName, weightCaseData) {
// "DB"シートに書き込むデータを準備
var appendData_test = weightCaseData
  .filter(row => row[0] !== "") // "重量"と"ケース数"の両方が入力されている行のみを対象
  .map(row => [date, productName, row[0], row[1], row[2], row[3]]); // 日付、商品名、重量、ケース数、合計重量、合計ケース数の順にデータを並べ替え
console.log(appendData_test);
return appendData_test; // データを返す
}