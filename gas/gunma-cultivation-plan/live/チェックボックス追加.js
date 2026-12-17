//　これは使用されていないと思われる　20260903
function createCheckBox() {
  
  const SPREAD_SHEET_ID='12Xa_bkHE5tw9-YgGPIONzAj9ex3jr0Au-3B1k6DSZDY';
  const spreadsheet = SpreadsheetApp.openById(SPREAD_SHEET_ID);

  const sheet = spreadsheet.getSheetByName('栽培管理');

  let today = new Date(); // 今日の日付を取得
  today.setHours(0,0,0,0);
  let yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  const datesRow = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];

  let todayColumn = datesRow.findIndex(
    function(date) {
    const spreadsheetDate = new Date(date); // スプレッドシートの日付をDate型に変換
    spreadsheetDate.setHours(0,0,0,0);
    return +spreadsheetDate === +today; // 日付を比較
  });

  todayColumn ++; // 0から始まるので1を足す

  console.log("todayColumn:",todayColumn);
  //q:findIndex(function(date) {について
  //a:findIndex()は、配列の要素をテストする関数を実行し、最初に見つかった要素のインデックスを返します。

  let yesterdayColumn = todayColumn-1; // 0から始まるので1を足す
  console.log("yesterdayColumn:",yesterdayColumn);


  let checkBoxValues = sheet.getRange(3, yesterdayColumn-1, 48, 1).getValues();
  console.log("checkBoxValues:",checkBoxValues);
  let yesterdayRange = sheet.getRange(3, yesterdayColumn, 48, 1);
  adjustCellColors(yesterdayRange,checkBoxValues)


  // 本日の日付の列の右側の1列を削除
  if (todayColumn < sheet.getLastColumn()) {
    sheet.deleteColumn(yesterdayColumn - 1);
  }

  todayColumn --; // 0から始まるので1を足す

  // 左側に1列を追加
  sheet.insertColumnBefore(todayColumn);
  sheet.setColumnWidth(todayColumn, 24); // 列の幅を24ピクセルに設定

  // 追加した列の3:50の範囲にチェックボックスを挿入
  const checkboxRange = sheet.getRange(3, todayColumn, 48, 1);
  sheet.getRange(1, todayColumn, 1, 1).setValue(yesterday);
  //checkboxRangeの背景色を白色にする
  checkboxRange.setBackgrounds([["#ffffff"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],
  ["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],
  ["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],
  ["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],
  ["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],
  ["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"],["#ffffFF"]]);
  checkboxRange.insertCheckboxes();
}

//関数adjustCellColors()は、チェックボックスの値に応じてセルの色を変更する
function adjustCellColors(yesterdayRange,checkBoxValues) {

  const bgColors = yesterdayRange.getBackgrounds();
  console.log("bgColors:",bgColors);
  console.log("bgColors数:",bgColors.length);  

    for (let j = 0; j < bgColors.length; j++) {
      if (checkBoxValues[j][0]===true) {
      let rgb = bgColors[j][0];

      let hsl = rgbToHsl(rgb);

      hsl[2] = Math.max(0, hsl[2] - 0.2);

      rgb = hslToRgb(hsl);

      bgColors[j][0] = rgb;
      }
    }

  yesterdayRange.setBackgrounds(bgColors);
}

//関数rgbToHsl()は、RGB値をHSL値に変換する
function rgbToHsl(color) {
  let r = parseInt(color.slice(1, 3), 16) / 255;
  let g = parseInt(color.slice(3, 5), 16) / 255;
  let b = parseInt(color.slice(5, 7), 16) / 255;
  
  let max = Math.max(r, g, b);
  let min = Math.min(r, g, b);
  let h, s, l = (max + min) / 2;

  if (max === min) {
    h = s = 0;
  } else {
    let d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h /= 6;
  }

  return [h, s, l];
}

//関数hslToRgb()は、HSL値をRGB値に変換する
function hslToRgb(hsl) {
  let h = hsl[0], s = hsl[1], l = hsl[2];
  let r, g, b;

  if (s === 0) {
    r = g = b = l;
  } else {
    let hue2rgb = function hue2rgb(p, q, t) {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1/6) return p + (q - p) * 6 * t;
      if (t < 1/2) return q;
      if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
      return p;
    };

    let q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    let p = 2 * l - q;
    r = hue2rgb(p, q, h + 1/3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1/3);
  }

  r = Math.round(r * 255).toString(16);
  g = Math.round(g * 255).toString(16);
  b = Math.round(b * 255).toString(16);

  return "#" + r.padStart(2, '0') + g.padStart(2, '0') + b.padStart(2, '0');
}