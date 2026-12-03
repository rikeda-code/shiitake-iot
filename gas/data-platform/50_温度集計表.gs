// ── ファーム温度集計表に、担当号機の新しいコンテナの列を足す ──
// 温度は各列に手入力されている。見出しを数式にすると新しい号機が入るたびに
// 見出しだけがずれるので、列ごと挿入して号機名を値で書く（既存列のデータは一緒に動く）。
// 号機名はこのシートの書き方に合わせる：七河L3 → L3、自社菌床 → 志摩L3。
// 既にあるかどうかは「号機(投入日)」で判定する（ロット表記の違いは無視）。
//
// 2026-12-03: 工程表で着手日（投入日）が直されると、古い日付の列が残ったまま新しい列が足されていた
//   （群馬の10号機：11/22 → 11/29 → 12/1 → 12/2 で4列）。次のように変えた。
//   同じ号機番号で、号機別サマリーに無い列（＝日付が直される前の列）が 温度集計表_日付直し日数 日以内にあれば、
//   ・その列の温度が空なら、新しい列は足さずに、その列の見出しを新しい日付に書き換えて正しい位置へ動かす
//   ・その列に温度が入っていれば、書き換えずに新しい列を足し、結果に「〇〇の列に温度があるため…」と残す
//   （結果の文は 80_自動実行 が _自動実行ログ に書く）
var 温度集計表ID = '13-pcuNp-QHVz4RlwpdzagoC_ComuZHl5uonBBX9KvYY';
var 温度集計表タブ = { 'いなべ': 'いなべ', '群馬': '郡馬', '南丹': '南丹' };
var 温度集計表_取込開始 = '2026-10-01';   // これより前に投入したコンテナは足さない
var 温度集計表_日付直し日数 = 20;          // 着手日の直しとみなす日数の幅（1サイクルは40日以上なので次の栽培とは重ならない）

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
  var サマリー = {};   // 「号機|年-月-日」→ true。サマリーにある列（今の正しい列）は書き換えない
  S.forEach(function (r) {
    var 名 = String(r[c号機]).trim();
    var 投入 = 温度集計表_日付_(r[c投入]);
    if (!名 || !投入) return;
    var m = 名.match(/^([^)]*\))(.*)$/);
    if (!m) return;
    サマリー[温度集計表_照合キー_(m[1], 投入)] = true;
    if (投入 < 開始) return;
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

  // ③ 新しい順に処理する（同じ投入日はサマリーの並び順）
  追加.sort(function (x, y) { return y.投入 - x.投入; });
  var 名前 = [], 書換 = [], メモ = [];
  var 使った = {};   // 書き換えに使った列（見出しのキー）。1つの列を2台に使わない
  追加.forEach(function (c) {
    見出し = 温度集計表_見出し_(sh);

    // ③-1 日付が直される前の列を探す：同じ号機番号・サマリーに無い・日付の差が 温度集計表_日付直し日数 日以内
    var 号機 = 温度集計表_号機_(c.キー);
    var 候補 = [];
    見出し.forEach(function (h) {
      if (使った[h.キー] || 温度集計表_号機_(h.キー) !== 号機) return;
      var d = 温度集計表_見出し日付_(h.キー, 今日);
      if (!d || サマリー[温度集計表_照合キー_(h.キー, d)]) return;
      var 差 = Math.round(Math.abs(d - c.投入) / 86400000);
      if (差 > 温度集計表_日付直し日数) return;
      候補.push({ h: h, 差: 差, 時間数: 温度集計表_温度の数_(sh, h.列) });
    });
    // いちばん日付の近い列で決める（同じ差なら左の列）
    候補.sort(function (x, y) { return x.差 - y.差 || x.h.列 - y.h.列; });
    var 近 = 候補[0];
    var 空 = (近 && 近.時間数 === 0) ? 近 : null;

    if (空) {
      // ③-2 温度が空の列：見出しを書き換えて、新しい日付の位置へ動かす
      使った[空.h.キー] = true;
      var 前 = String(sh.getRange(1, 空.h.列).getValue()).trim();
      sh.getRange(1, 空.h.列).setValue(c.見出し);
      var 並び = 温度集計表_見出し_(sh);
      var 先 = 温度集計表_位置_(並び, c.投入, 今日, 空.h.列) ||
               (並び[並び.length - 1].列 + 1);   // 自分より古い列が無ければ見出しの右端の次
      if (先 !== 空.h.列 && 先 !== 空.h.列 + 1) {
        sh.moveColumns(sh.getRange(1, 空.h.列, 1, 1), 先);
      }
      書換.push(前 + ' → ' + c.見出し);
      return;
    }
    if (近) {
      使った[近.h.キー] = true;
      メモ.push(String(sh.getRange(1, 近.h.列).getValue()).trim() + ' の列に温度があるため書き換えず、新しい列 ' +
                c.見出し + ' を足した（その列の温度 ' + 近.時間数 + '時間）');
    }

    // ③-3 新しい列を、自分より古いコンテナの列の直前へ挿入する
    var col = 温度集計表_位置_(見出し, c.投入, 今日, 0);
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

  var out = [];
  if (書換.length) out.push(書換.length + '列書き換え（' + 書換.join(', ') + '）');
  if (名前.length) out.push(名前.length + '列追加（' + 名前.join(', ') + '）');
  if (メモ.length) out.push('注意: ' + メモ.join(' / '));
  return out.join(' / ');
}

// 新しい列を入れる位置（列番号）。左から見て、投入日が自分より古い最初の列の位置。
// 無ければ 0（右端に足す）。除く列（動かす列そのもの）は数えない
function 温度集計表_位置_(見出し, 投入, 今日, 除く列) {
  for (var i = 0; i < 見出し.length; i++) {
    if (見出し[i].列 === 除く列) continue;
    var d = 温度集計表_見出し日付_(見出し[i].キー, 今日);
    if (d && d < 投入) return 見出し[i].列;
  }
  return 0;
}

// その列の2行目から下に入っている温度の数（＝時間数）
function 温度集計表_温度の数_(sh, 列) {
  var n = sh.getMaxRows() - 1;
  if (n < 1) return 0;
  var v = sh.getRange(2, 列, n, 1).getValues();
  var k = 0;
  for (var i = 0; i < v.length; i++) if (v[i][0] !== '' && v[i][0] !== null) k++;
  return k;
}

// 「10(12/2)」→「10」。「3−10」のようにハイフンや数字の文字種が違っても同じ号機として扱う
function 温度集計表_号機_(キー) {
  return String(キー).normalize('NFKC').replace(/[‐-―−ーｰ]/g, '-').replace(/\s/g, '').replace(/\(.*$/, '');
}

// サマリーの行と温度集計表の列を比べるためのキー（号機|年-月-日）
function 温度集計表_照合キー_(キー, d) {
  return 温度集計表_号機_(キー) + '|' + d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}

// ↓ ここから下は変更なし（51_温度CSV取込 からも使う）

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
