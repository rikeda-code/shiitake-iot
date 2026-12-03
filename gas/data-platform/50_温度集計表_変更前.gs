// ── ファーム温度集計表に、担当号機の新しいコンテナの列を足す ──
// 温度は各列に手入力されている。見出しを数式にすると新しい号機が入るたびに
// 見出しだけがずれるので、列ごと挿入して号機名を値で書く（既存列のデータは一緒に動く）。
// 号機名はこのシートの書き方に合わせる：七河L3 → L3、自社菌床 → 志摩L3。
// 既にあるかどうかは「号機(投入日)」で判定する（ロット表記の違いは無視）。
var 温度集計表ID = '13-pcuNp-QHVz4RlwpdzagoC_ComuZHl5uonBBX9KvYY';
var 温度集計表タブ = { 'いなべ': 'いなべ', '群馬': '郡馬', '南丹': '南丹' };
var 温度集計表_取込開始 = '2026-10-01';   // これより前に投入したコンテナは足さない

function 温度集計表_号機追加() {
  var ss = SpreadsheetApp.openById(温度集計表ID);
  var out = [];
  Object.keys(温度集計表タブ).forEach(function (site) {
    try { out.push(site + ': ' + 温度集計表_拠点_(ss, site)); }
    catch (e) { out.push(site + ': 失敗 / ' + e.message); }
  });
  return out.join(' / ');
}

function 温度集計表_拠点_(ss, site) {
  // ① 号機別サマリーから 号機名・投入日 を読む（列は3行目の見出しで探す）
  var src = SpreadsheetApp.openById(担当号機[site]).getSheetByName('号機別サマリー');
  if (!src) throw new Error('号機別サマリー がありません');
  var hd = src.getRange(3, 1, 1, src.getLastColumn()).getValues()[0]
              .map(function (v) { return String(v).trim(); });
  var c号機 = hd.indexOf('号機'), c投入 = hd.indexOf('栽培開始日');
  if (c号機 < 0 || c投入 < 0) throw new Error('3行目に見出し「号機」「栽培開始日」がありません');
  var n = src.getLastRow() - 3;
  if (n < 1) return '対象なし';
  var S = src.getRange(4, 1, n, src.getLastColumn()).getValues();

  var 開始 = new Date(温度集計表_取込開始 + 'T00:00:00');
  var cand = [];
  S.forEach(function (r) {
    var 名 = String(r[c号機]).trim();
    var 投入 = 温度集計表_日付_(r[c投入]);
    if (!名 || !投入 || 投入 < 開始) return;
    var m = 名.match(/^([^)]*\))(.*)$/);
    if (!m) return;
    var ロット = m[2].trim();
    if (ロット === '自社菌床') ロット = '志摩L3';
    else if (ロット.indexOf('七河') === 0) ロット = ロット.slice(2);
    cand.push({ キー: m[1], 見出し: m[1] + ロット, 投入: 投入 });
  });

  // ② 温度集計表の1行目（C列から）にまだ無いものだけ
  var sh = ss.getSheetByName(温度集計表タブ[site]);
  if (!sh) throw new Error('タブ「' + 温度集計表タブ[site] + '」がありません');
  var 今日 = new Date();
  var 見出し = 温度集計表_見出し_(sh);
  var 既存 = {};
  見出し.forEach(function (h) { 既存[h.キー] = true; });
  var 追加 = cand.filter(function (c) { return !既存[c.キー]; });
  if (!追加.length) return '追加なし';

  // ③ 新しい順に、自分より古いコンテナの列の直前へ挿入する（同じ投入日はサマリーの並び順）
  追加.sort(function (x, y) { return y.投入 - x.投入; });
  var 名前 = [];
  追加.forEach(function (c) {
    見出し = 温度集計表_見出し_(sh);
    var col = 0;
    for (var i = 0; i < 見出し.length; i++) {
      var d = 温度集計表_見出し日付_(見出し[i].キー, 今日);
      if (d && d < c.投入) { col = 見出し[i].列; break; }
    }
    var 書式元;
    if (col) {
      sh.insertColumnBefore(col);
      書式元 = col + 1;
    } else {
      var last = Math.max(sh.getLastColumn(), 2);
      sh.insertColumnAfter(last);
      col = last + 1;
      書式元 = last;
    }
    sh.getRange(1, 書式元, sh.getMaxRows(), 1)
      .copyTo(sh.getRange(1, col, sh.getMaxRows(), 1), { formatOnly: true });
    sh.getRange(1, col).setValue(c.見出し);
    名前.push(c.見出し);
  });
  return 名前.length + '列追加（' + 名前.join(', ') + '）';
}

function 温度集計表_見出し_(sh) {
  var last = sh.getLastColumn();
  if (last < 3) return [];
  var v = sh.getRange(1, 3, 1, last - 2).getValues()[0];
  var out = [];
  for (var i = 0; i < v.length; i++) {
    var m = String(v[i]).trim().match(/^([^)]*\))/);
    if (m) out.push({ キー: m[1], 列: i + 3 });
  }
  return out;
}

// 「46(10/28)」→ 日付。年は書かれていないので、今日より1か月以上先になるなら前年とみなす
function 温度集計表_見出し日付_(キー, 今日) {
  var m = キー.match(/\((\d{1,2})\/(\d{1,2})\)$/);
  if (!m) return null;
  var d = new Date(今日.getFullYear(), Number(m[1]) - 1, Number(m[2]));
  if (d - 今日 > 31 * 24 * 3600 * 1000) d.setFullYear(d.getFullYear() - 1);
  return d;
}

function 温度集計表_日付_(v) {
  if (v instanceof Date) return new Date(v.getFullYear(), v.getMonth(), v.getDate());
  var m = String(v).match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}
