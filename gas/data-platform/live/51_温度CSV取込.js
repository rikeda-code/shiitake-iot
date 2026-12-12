// ── Govee のメール添付CSVから、ファーム温度集計表の空欄に温度を転記する ──
// Govee アプリでエクスポートすると no-reply@govee.com から1台1通でCSVが届く。
// ファイル名（＝デバイス名）から拠点と号機を読み取り、同じ号機の列のうち
// その時刻に栽培中だったサイクルの列へ入れる。行は「day1 8:00 = 投入日の8時」から1時間刻み。
// 手入力済みのセルは上書きしない（空欄だけ埋める）。
//
// 温度CSV_本番 = false の間は書き込まず、_自動実行ログ の「温度CSV_確認」タブに結果だけ出す。
// 確認表で「既存と一致」が多く「不一致」がほぼ無いことを見てから true にする。
var 温度CSV_本番 = true;   // 10/28 確認済み（一致47件・不一致は手入力側のずれ）
var 温度CSV_検索 = 'from:no-reply@govee.com has:attachment';
var 温度CSV_日数 = 3;   // 毎朝の自動実行で見るメールの範囲（空欄だけ埋めるので重なっても問題ない）

// ファイル名からの読み取りが合わないデバイスだけここに書く（キーはCSV名の「_export_」より前）
// 例：'南丹 3号基(新)': { 拠点: '南丹', 号機: '3' }
var 温度CSV_読み替え = {};

// 取り込まないCSV（ファイル名そのまま）
// 10/8 8:30 の 3-10 は同じ日の 8:00 分（全一致）と中身が違い、どの列とも一致しない（10/28 池田さん判断で除外）
var 温度CSV_除外 = ['群馬　3-10 ダイキン_export_202610080830.csv'];

function 温度CSV_取込() {
  return 温度CSV_実行_(温度CSV_日数, 温度CSV_本番);
}

// 確認表だけ出す（書き込まない）。日数を変えて過去分も見られる
function 温度CSV_確認(日数) {
  return 温度CSV_実行_(日数 || 30, false);
}

// 手入力がずれている列を CSV の値で直す（空欄も埋める）。1回だけ手で実行する。
// 直す前に、書き換える列を丸ごと _自動実行ログ の「温度集計表_控え_日付」タブに写す。
// CSV に無い時間帯の手入力はそのまま残る。
function 温度CSV_ずれ修正(日数) {
  return 温度CSV_実行_(日数 || 30, 'ずれ修正');
}

// 過去分をまとめて埋める（本番の書き込み）
function 温度CSV_過去分取込(日数) {
  return 温度CSV_実行_(日数 || 60, true);
}

function 温度CSV_実行_(日数, 書く, 詳細) {
  var 以降 = new Date(Date.now() - 日数 * 24 * 3600 * 1000);
  var csvs = 温度CSV_メール_(以降);
  if (!csvs.length) return 'CSVなし（' + 日数 + '日以内）';

  var ss = SpreadsheetApp.openById(温度集計表ID);
  var 表 = {};       // 拠点 → { sh, 値, 列: {号機: [{列, 開始, 終了}]} }
  var 確認 = [];
  var 件数 = 0, 埋 = 0;

  csvs.forEach(function (c) {
    var 行 = [c.日時, c.名前, '', '', '', '', 0, 0, 0, 0, ''];
    try {
      if (温度CSV_除外.indexOf(c.名前) >= 0) throw new Error('除外リストにあるため取り込まない');
      var 先 = 温度CSV_読み取り_(c.名前);
      if (!先) throw new Error('拠点・号機が読み取れない');
      行[2] = 先.拠点; 行[3] = 先.号機;
      if (!表[先.拠点]) 表[先.拠点] = 温度CSV_表_(ss, 先.拠点);
      var T = 表[先.拠点];
      var 読 = 温度CSV_解析_(c.中身);
      行[5] = 読.期間;
      var 列候補 = T.列[先.号機];
      if (!列候補) throw new Error('温度集計表に号機「' + 先.号機 + '」の列がない');

      var 使った列 = {};
      var 不一致 = [];
      読.値.forEach(function (v) {
        var 列 = null;
        for (var i = 0; i < 列候補.length; i++) {
          if (列候補[i].開始 <= v.時刻 && (!列候補[i].終了 || v.時刻 < 列候補[i].終了)) { 列 = 列候補[i]; break; }
        }
        if (!列) { 行[9]++; return; }
        var r = Math.floor((v.時刻 - 列.開始) / 3600000);   // 0 = day1 8:00（シートの2行目）
        if (r >= T.値.length - 1) { 行[9]++; return; }
        使った列[列.見出し] = true;
        var 今 = T.値[r + 1][列.列 - 1];
        if (今 === '' || 今 === null) {
          T.値[r + 1][列.列 - 1] = v.温度;
          T.変更.push({ 行: r + 2, 列: 列.列, 値: v.温度 });
          行[6]++;
        } else if (Math.abs(Number(今) - v.温度) <= 0.05) {
          行[7]++;
        } else {
          行[8]++;
          不一致.push({ 時刻: v.時刻, 列: 列, 行: r + 2, 今: 今, 値: v.温度 });
          if (書く === 'ずれ修正') {
            T.値[r + 1][列.列 - 1] = v.温度;
            T.変更.push({ 行: r + 2, 列: 列.列, 値: v.温度 });
            T.修正列[列.列] = true;
          }
        }
      });
      行[4] = Object.keys(使った列).join(', ');
      if (詳細 && 不一致.length) 詳細.push({ 名前: c.名前, 号機: 先.号機, 値: 読.値, 不一致: 不一致, T: T });
      件数++;
      埋 += 行[6];
    } catch (e) {
      行[10] = e.message;
    }
    確認.push(行);
  });

  if (書く === 'ずれ修正') 温度CSV_控え_(表);
  if (書く) {
    Object.keys(表).forEach(function (site) { 温度CSV_書き込み_(表[site]); });
  }
  if (詳細) return 表;
  温度CSV_確認表_(確認, 書く, csvs[0].見本);
  return (書く === 'ずれ修正' ? '【ずれ修正】' : 書く ? '' : '【確認のみ】') + 'CSV ' + csvs.length + '件（読めた ' + 件数 + '件）/ 空欄を埋める ' + 埋 + 'セル';
}

// ① Govee のメールから CSV を集める（新しい順）
function 温度CSV_メール_(以降) {
  var q = 温度CSV_検索 + ' after:' + Utilities.formatDate(以降, 'Asia/Tokyo', 'yyyy/MM/dd');
  var out = [];
  GmailApp.search(q, 0, 100).forEach(function (th) {
    th.getMessages().forEach(function (m) {
      if (m.getDate() < 以降) return;
      m.getAttachments().forEach(function (a) {
        var fn = a.getName();
        if (!/\.csv$/i.test(fn)) return;
        var s = a.getDataAsString('UTF-8').replace(/^﻿/, '');
        out.push({ 日時: m.getDate(), 名前: fn, 中身: s, 見本: s.split(/\r?\n/).slice(0, 3).join(' ⏎ ') });
      });
    });
  });
  out.sort(function (x, y) { return y.日時 - x.日時; });
  return out;
}

// ② ファイル名 → 拠点・号機
//   「群馬 3-8 ダイキン」→ 群馬 3-8 /「群馬5号機(日立)」→ 群馬 5
//   「南丹 第1セクター 5号基」→ 南丹 1-5 /「南丹 1-6(旧3-5、260501〜)」→ 南丹 1-6
//   「19号基」→ いなべ 19（拠点名が付いていないものはいなべ）
function 温度CSV_読み取り_(fn) {
  var 名 = fn.replace(/_export_[\d_]*\.csv$/i, '').trim();
  if (温度CSV_読み替え[名]) return 温度CSV_読み替え[名];
  var s = 名.normalize('NFKC').replace(/\([^)]*\)/g, ' ');
  var 拠点 = /^\s*群馬/.test(s) ? '群馬' : /^\s*南丹/.test(s) ? '南丹' : 'いなべ';
  var m = s.match(/第\s*(\d+)\s*セクター\s*(\d+)/) || s.match(/(\d+)\s*-\s*(\d+)/);
  if (m) return { 拠点: 拠点, 号機: Number(m[1]) + '-' + Number(m[2]) };
  m = s.match(/(\d+)/);
  return m ? { 拠点: 拠点, 号機: String(Number(m[1])) } : null;
}

// ③ CSV → 1時間ごとの温度。その時間の最初の記録を使う（8:25 の記録 → 8:00 の行）
//   記録が毎時ちょうどでないデバイス（:11 や :25）がある。手入力もこの扱い（10/28 確認）
function 温度CSV_解析_(text) {
  var rows = Utilities.parseCsv(text);
  if (rows.length < 2) throw new Error('CSVが空');
  var hd = rows[0].map(function (h) { return String(h); });
  var c温 = -1;
  for (var i = 1; i < hd.length; i++) {
    if (/温度|temp/i.test(hd[i]) && !/湿度|humid/i.test(hd[i])) { c温 = i; break; }
  }
  if (c温 < 0) c温 = 1;
  var 華氏 = /華氏|fahrenheit|°F|℉/i.test(hd[c温]);

  var 時 = {};   // 時刻(ms) → {分, 温度}
  var 最初 = null, 最後 = null;
  for (var r = 1; r < rows.length; r++) {
    var t = 温度CSV_時刻_(rows[r][0]);
    var v = parseFloat(rows[r][c温]);
    if (!t || isNaN(v)) continue;
    if (華氏) v = (v - 32) * 5 / 9;
    if (!最初 || t < 最初) 最初 = t;
    if (!最後 || t > 最後) 最後 = t;
    var 分 = t.getMinutes();
    var h = new Date(t.getFullYear(), t.getMonth(), t.getDate(), t.getHours()).getTime();
    if (!時[h] || 分 < 時[h].分) 時[h] = { 分: 分, 温度: Math.round(v * 10) / 10 };
  }
  if (!最初) throw new Error('時刻か温度が読めない（見出し: ' + hd.join(' | ') + '）');
  var f = function (d) { return Utilities.formatDate(d, 'Asia/Tokyo', 'M/d H:mm'); };
  return {
    期間: f(最初) + ' 〜 ' + f(最後),
    値: Object.keys(時).map(function (k) { return { 時刻: new Date(Number(k)), 温度: 時[k].温度 }; })
  };
}

// 「2026-10-07 16:00:00」「2026/10/7 16:00」「10/07/2026 16:00」に対応
function 温度CSV_時刻_(v) {
  if (v instanceof Date) return v;
  var s = String(v).trim(), m;
  if ((m = s.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})[ T](\d{1,2}):(\d{2})/)))
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})[ T](\d{1,2}):(\d{2})/)))
    return new Date(+m[3], +m[1] - 1, +m[2], +m[4], +m[5]);
  return null;
}

// ④ 拠点のタブを読み、号機ごとの列（サイクル）一覧を作る
//   開始 = 投入日の8時。終了 = 号機別サマリーの「栽培終了日」の翌日0時（栽培中なら無し）
function 温度CSV_表_(ss, site) {
  var sh = ss.getSheetByName(温度集計表タブ[site]);
  if (!sh) throw new Error('タブ「' + 温度集計表タブ[site] + '」がありません');
  var 値 = sh.getRange(1, 1, sh.getMaxRows(), sh.getLastColumn()).getValues();
  var 終了 = 温度CSV_終了日_(site);
  var 今日 = new Date();
  var 列 = {};
  温度集計表_見出し_(sh).forEach(function (h) {
    var d = 温度集計表_見出し日付_(h.キー, 今日);
    if (!d) return;
    var キー = 温度CSV_キー_(h.キー);
    var 号機 = キー.replace(/\(.*$/, '');
    (列[号機] = 列[号機] || []).push({
      列: h.列,
      見出し: 値[0][h.列 - 1],
      開始: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 8),
      終了: 温度CSV_終了を探す_(終了[号機], d)
    });
  });
  // 新しいサイクルから当てる。サマリーで終了日が分からない列は、次のサイクルの開始までにする
  Object.keys(列).forEach(function (k) {
    列[k].sort(function (x, y) { return y.開始 - x.開始; });
    for (var i = 1; i < 列[k].length; i++) {
      if (列[k][i].終了 === undefined) 列[k][i].終了 = 列[k][i - 1].開始;
    }
    if (列[k][0].終了 === undefined) 列[k][0].終了 = null;
  });
  return { sh: sh, 値: 値, 列: 列, 変更: [], 修正列: {} };
}

// 列の投入日に近い（3日以内）サマリーのサイクルの終了。見つからなければ undefined
//   温度集計表「9(7/10)」とサマリー「9(7/8)」のように日付が少し違うことがある
function 温度CSV_終了を探す_(候補, d) {
  var 近 = null;
  (候補 || []).forEach(function (c) {
    var 差 = Math.abs(c.開始 - d);
    if (差 <= 3 * 24 * 3600 * 1000 && (!近 || 差 < Math.abs(近.開始 - d))) 近 = c;
  });
  return 近 ? 近.終了 : undefined;
}

// 号機別サマリー → 号機ごとの [{開始, 終了}]。終了は栽培終了日の翌日0時、栽培中（終了日＝今日以降）は null
//   号機名に年が無いので、前年の同じ「1-6(9/28)」と混ざらないよう栽培開始日（年付き）で区別する
function 温度CSV_終了日_(site) {
  var out = {};
  var src = SpreadsheetApp.openById(担当号機[site]).getSheetByName('号機別サマリー');
  if (!src || src.getLastRow() < 4) return out;
  var hd = src.getRange(3, 1, 1, src.getLastColumn()).getValues()[0]
              .map(function (v) { return String(v).trim(); });
  var c号機 = hd.indexOf('号機'), c開始 = hd.indexOf('栽培開始日');
  var c終了 = -1;
  hd.forEach(function (h, i) { if (c終了 < 0 && h.indexOf('栽培終了日') === 0) c終了 = i; });
  if (c号機 < 0 || c開始 < 0 || c終了 < 0) return out;
  var 今日 = new Date(); 今日.setHours(0, 0, 0, 0);
  src.getRange(4, 1, src.getLastRow() - 3, src.getLastColumn()).getValues().forEach(function (r) {
    var m = String(r[c号機]).trim().match(/^([^(]*)\(/);
    var s = 温度集計表_日付_(r[c開始]);
    if (!m || !s) return;
    var k = 温度CSV_キー_(m[1]);
    var d = 温度集計表_日付_(r[c終了]);
    (out[k] = out[k] || []).push({
      開始: s,
      終了: (!d || d >= 今日) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)
    });
  });
  return out;
}

// 「1−6(9/28)」のようにハイフンや数字の文字種が違っても同じ号機として扱う
function 温度CSV_キー_(s) {
  return String(s).normalize('NFKC').replace(/[‐-―−ーｰ]/g, '-').replace(/\s/g, '');
}

// ⑤ 変更したセルを、列ごとに連続した範囲でまとめて書く
function 温度CSV_書き込み_(T) {
  if (!T.変更.length) return;
  var 列別 = {};
  T.変更.forEach(function (c) { (列別[c.列] = 列別[c.列] || []).push(c); });
  Object.keys(列別).forEach(function (k) {
    var a = 列別[k].sort(function (x, y) { return x.行 - y.行; });
    var i = 0;
    while (i < a.length) {
      var j = i;
      while (j + 1 < a.length && a[j + 1].行 === a[j].行 + 1) j++;
      var vals = a.slice(i, j + 1).map(function (c) { return [c.値]; });
      T.sh.getRange(a[i].行, Number(k), vals.length, 1).setValues(vals);
      i = j + 1;
    }
  });
}

// 上書きする列を、書き換える前の状態で _自動実行ログ に丸ごと写す（タブ名・列番号付き）
function 温度CSV_控え_(表) {
  var ss = SpreadsheetApp.open(DriveApp.getFilesByName('_自動実行ログ').next());
  var 名 = '温度集計表_控え_' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'MMdd_HHmm');
  var sh = ss.getSheetByName(名) || ss.insertSheet(名);
  var out = null, 見出し = [];
  Object.keys(表).forEach(function (site) {
    var T = 表[site];
    var 元 = T.sh.getRange(1, 1, T.sh.getMaxRows(), T.sh.getLastColumn()).getValues();
    if (!out) out = 元.map(function (r) { return [r[0], r[1]]; });
    Object.keys(T.修正列).forEach(function (c) {
      見出し.push(T.sh.getName() + ' ' + c + '列目');
      for (var i = 0; i < out.length; i++) out[i].push(i < 元.length ? 元[i][c - 1] : '');
    });
  });
  if (!out || !見出し.length) { ss.deleteSheet(sh); return; }
  sh.getRange(1, 1, 1, 見出し.length + 2).setValues([['（タブ・列）', ''].concat(見出し)]);
  sh.getRange(2, 1, out.length, out[0].length).setValues(out);
}

// ⑥ _自動実行ログ の「温度CSV_確認」タブに、CSVごとの結果を書く
function 温度CSV_確認表_(行, 書いた, 見本) {
  var fs = DriveApp.getFilesByName('_自動実行ログ');
  var ss = fs.hasNext() ? SpreadsheetApp.open(fs.next()) : SpreadsheetApp.create('_自動実行ログ');
  var sh = ss.getSheetByName('温度CSV_確認') || ss.insertSheet('温度CSV_確認');
  sh.clear();
  sh.getRange(1, 1, 1, 2).setValues([[
    Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy/MM/dd HH:mm') + (書いた === 'ずれ修正' ? ' ずれ修正（不一致も上書き）' : 書いた ? ' 書き込み済み' : ' 確認のみ（書き込みなし）'),
    'CSVの先頭: ' + 見本
  ]]);
  var hd = ['メール日時', 'ファイル名', '拠点', '号機', '書き込み先の列', 'CSVの期間',
            '空欄を埋める', '既存と一致', '既存と不一致', '当てはまる列なし', 'メモ'];
  sh.getRange(2, 1, 1, hd.length).setValues([hd]).setFontWeight('bold');
  if (行.length) sh.getRange(3, 1, 行.length, hd.length).setValues(行);
  sh.setFrozenRows(2);
}

// ── 調査用：「既存と不一致」が出たCSVについて、ずれ方を調べる ──
// 不一致の最初と最後の時刻から6時間分のCSVの値を、同じ拠点のタブの全列から探す。
// 見つかった列・行が「本来入るはずの行」から何時間ずれているかを「温度CSV_不一致」タブに出す。
function 温度CSV_不一致調査(日数) {
  var 詳細 = [];
  温度CSV_実行_(日数 || 30, false, 詳細);
  var out = [['ファイル名', '号機', '書き込み先の列', '不一致件数', '不一致の期間',
              '最初の不一致（行: シート値 / CSV値）', '同じ6時間の並びが見つかった場所']];
  var f = function (d) { return Utilities.formatDate(d, 'Asia/Tokyo', 'M/d H:mm'); };
  詳細.forEach(function (x) {
    var 時 = {};
    x.値.forEach(function (v) { 時[v.時刻.getTime()] = v.温度; });
    var a = x.不一致[0], z = x.不一致[x.不一致.length - 1];
    var 例 = x.不一致.slice(0, 3).map(function (m) { return m.行 + '行: ' + m.今 + ' / ' + m.値; }).join('、');
    var 場所 = [a, z].map(function (m) {
      var 並び = [];
      for (var k = 0; k < 6; k++) {
        var t = m.時刻.getTime() + k * 3600000;
        if (時[t] === undefined) return f(m.時刻) + '〜: CSVに6時間続く記録なし';
        並び.push(時[t]);
      }
      var hits = 温度CSV_並び検索_(x.T.値, 並び);
      if (!hits.length) return f(m.時刻) + '〜: どの列にもなし';
      return f(m.時刻) + '〜: ' + hits.slice(0, 4).map(function (h) {
        var 見 = x.T.値[0][h.列 - 1];
        var ずれ = (h.列 === m.列.列) ? '（同じ列で ' + (h.行 - m.行 > 0 ? '+' : '') + (h.行 - m.行) + '時間ずれ）' : '';
        return 見 + ' ' + h.行 + '行' + ずれ;
      }).join(' / ') + (hits.length > 4 ? ' ほか' + (hits.length - 4) + '件' : '');
    }).join('\n');
    out.push([x.名前, x.号機, x.不一致[0].列.見出し, x.不一致.length,
              f(a.時刻) + ' 〜 ' + f(z.時刻), 例, 場所]);
  });
  var ss = SpreadsheetApp.open(DriveApp.getFilesByName('_自動実行ログ').next());
  var sh = ss.getSheetByName('温度CSV_不一致') || ss.insertSheet('温度CSV_不一致');
  sh.clear();
  sh.getRange(1, 1, out.length, out[0].length).setValues(out);
  sh.getRange(1, 1, 1, out[0].length).setFontWeight('bold');
  sh.setFrozenRows(1);
  return '不一致のあるCSV ' + 詳細.length + '件';
}

// 2行目以降・C列以降で、並び（6個）と連続して一致する場所を探す
function 温度CSV_並び検索_(値, 並び) {
  var hits = [];
  for (var c = 2; c < 値[0].length; c++) {
    for (var r = 1; r + 並び.length <= 値.length; r++) {
      var ok = true;
      for (var k = 0; k < 並び.length; k++) {
        var x = 値[r + k][c];
        if (x === '' || x === null || Math.abs(Number(x) - 並び[k]) > 0.05) { ok = false; break; }
      }
      if (ok) hits.push({ 列: c + 1, 行: r + 1 });
    }
  }
  return hits;
}
