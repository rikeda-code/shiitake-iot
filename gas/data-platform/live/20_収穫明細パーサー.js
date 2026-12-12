function 収穫明細_いなべ() { return 正規化_収穫明細('いなべ'); }
function 収穫明細_群馬()   { return 正規化_収穫明細('群馬'); }
function 収穫明細_南丹()   { return 正規化_収穫明細('南丹'); }
function 収穫明細_鹿沼()   { return 正規化_収穫明細('鹿沼'); }

function 正規化_収穫明細(site) {
  var 出力名 = '_正規化_収穫明細';
  var 明細 = [], 診断 = [], 警告 = {};
  var 回次なし = 0;

  // ── 対象ファイルを集める（複数フォルダ対応）──
  var folders = 月次フォルダ[site];
  if (!folders) return site + ': フォルダ未設定';
  if (typeof folders === 'string') folders = [folders];
  var files = [], 見た = {};
  for (var gi = 0; gi < folders.length; gi++) {
    var fo;
    try { fo = DriveApp.getFolderById(folders[gi]); }
    catch (e) { 診断.push('フォルダが開けません: ' + folders[gi] + ' / ' + e.message); continue; }
    var it = fo.getFilesByType(MimeType.GOOGLE_SHEETS), 採用 = 0, 除外 = 0, 古い = 0;
    while (it.hasNext()) {
      var f = it.next(), fn = f.getName();
      if (見た[f.getId()]) continue;
      見た[f.getId()] = 1;
      if (fn.indexOf('収穫管理表') < 0) continue;
      if (除外名.test(fn)) { 除外++; continue; }
      if (f.getDateCreated() < 取込開始) { 古い++; continue; }
      files.push(f); 採用++;
    }
    診断.push('[' + fo.getName() + '] 採用 ' + 採用 + ' / 除外 ' + 除外 + ' / 期間外 ' + 古い);
  }
  診断.push(site + ' : 合計 ' + files.length + ' ファイルを読み込みます');

  // ── 1ファイルずつ日タブを読む ──
  for (var fi = 0; fi < files.length; fi++) {
    var fname = files[fi].getName();
    var ss, sheets;
    try { ss = SpreadsheetApp.openById(files[fi].getId()); sheets = ss.getSheets(); }
    catch (e2) { 診断.push('  開けず: ' + fname + ' / ' + e2.message); continue; }

    var 日数 = 0, 行数 = 0, 対象外 = 0, 補完 = 0, 年月 = null, 日付不明 = [];
    // A1が日付でないタブは年月が確定してから拾いたいので2周する
    for (var pass = 0; pass < 2; pass++) {
    if (pass === 1 && !日付不明.length) break;
    for (var si = 0; si < sheets.length; si++) {
      if (pass === 1 && 日付不明.indexOf(sheets[si].getName()) < 0) continue;
      var sh = sheets[si], tab = sh.getName();
      if (!/^[0-9]{1,2}日$/.test(tab)) continue;
      var LR = Math.min(sh.getLastRow(), 40), LC = Math.min(sh.getLastColumn(), 30);
      if (LR < 3 || LC < 9) continue;
      var v = sh.getRange(1, 1, LR, LC).getValues();

      // 日付（行1列1）。A1が日付でない日タブがあるので、その場合は
      // 同じファイル内の他タブから年月を拾い、タブ名の日を足して補う。
      // （例: いなべ 2026-02-16 と 2026-05-02 はA1が空で、以前は丸ごと取りこぼしていた）
      var d = v[0][0];
      var ymd;
      if (d instanceof Date) {
        ymd = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
        if (!年月) 年月 = ymd.slice(0, 7);
      } else {
        if (!年月) { 日付不明.push(tab); continue; }   // 年月がまだ分からない。2周目で拾う
        ymd = 年月 + '-' + ('0' + parseInt(tab, 10)).slice(-2);
        補完++;
      }
      if (ymd < '2025-09-01') { 対象外++; continue; }
      日数++;

      // 行2から「号機／号基」ブロックの開始列を拾う（同じ列は一度だけ）
      var blocks = [], 済 = {};
      for (var c = 0; c < LC; c++) {
        var hd = String(v[1][c]).trim();
        if ((hd === '号機' || hd === '号基') && !済[c]) { 済[c] = 1; blocks.push(c); }
      }
      if (!blocks.length) { warn('号機/号基ヘッダなし: ' + fname + ' ' + tab); continue; }

      for (var bi = 0; bi < blocks.length; bi++) {
        var b = blocks[bi];                       // 0始まり
        var h0 = String(v[1][b + 3]).trim();      // 最初のサイズ見出し
        var 新形式 = (h0 === '秀M' || h0 === '優M');
        var 列数 = 新形式 ? 8 : 5;
        // 区分の列は「見出しが書いてある列」で決める。南丹10月は S,空,M,空,L,空,袋,規格外品 と
        // 空き列を挟むため、連続5列で読むと M を読まず袋・規格外品を落としていた（2026-10-20）。
        // 想定外の並び（見出しの数が5でも8でもない）は従来どおり連続列で読む。
        var 列 = [];
        for (var c3 = b + 3; c3 < LC; c3++) {
          var hh = String(v[1][c3]).trim();
          if (hh === '合計' || hh === '号機' || hh === '号基') break;
          if (hh) 列.push(c3);
        }
        if (列.length !== 列数) {
          列 = [];
          for (var c4 = 0; c4 < 列数; c4++) 列.push(b + 3 + c4);
        }
        if (列[列数 - 1] >= LC) { warn('列不足: ' + fname + ' ' + tab); continue; }

        for (var r = 2; r < LR; r++) {
          // 号機は "12" のような数字か "2-1" のような複合番号。
          // 複合番号はスプレッドシートが日付に変換していることがあるため 号機正規化_ で戻す。
          // 日付など別のものが入っている行は空文字が返るので弾かれる。
          var 号機 = 号機正規化_(v[r][b]);
          if (!号機) continue;

          var 回次 = String(v[r][b + 1] == null ? '' : v[r][b + 1]).trim();
          var 作業者 = String(v[r][b + 2] == null ? '' : v[r][b + 2]).trim();
          var vals = [0, 0, 0, 0, 0, 0, 0, 0];    // 秀M 優M 秀L 優L 秀2L 優2L 袋1 袋2
          var 合計 = 0;
          for (var k = 0; k < 列数; k++) {
            var x = Number(v[r][列[k]]);
            if (isNaN(x)) x = 0;
            var pos = 新形式 ? k : [0, 2, 4, 6, 7][k];   // 旧5列 → 新8列の位置
            vals[pos] += x;
            合計 += x;
          }

          // 収穫がなかった号機は行にしない。これを外すと全号機×全日の行が出る。
          if (!(合計 > 0)) continue;
          if (!回次) 回次なし++;   // 元ファイルの総計は回次でSUMIFするため集計から漏れている分

          明細.push([ymd, site, 号機, 回次, 作業者].concat(vals).concat([合計, 新形式 ? '新8列' : '旧5列']));
          行数++;
        }
      }
    }
    }
    診断.push('  ' + fname + ' : 日タブ ' + 日数 + ' / 期間外 ' + 対象外 + ' / 明細 ' + 行数 + '行' + (補完 ? ' / 日付補完 ' + 補完 + 'タブ' : ''));
  }

  function warn(s) { 警告[s] = (警告[s] || 0) + 1; }

  診断.push('回次(1/2回目)が空欄のまま収穫量が入っている行: ' + 回次なし + '件');

  // ── 出力（拠点ごとにシートを分ける）──
  var df = DriveApp.getFilesByName(出力名);
  var out = df.hasNext() ? SpreadsheetApp.open(df.next()) : SpreadsheetApp.create(出力名);
  var head = ['日付', '拠点', '号機', '回次', '作業者'].concat(区分).concat(['合計', '形式']);
  var s1 = out.getSheetByName(site) || out.insertSheet(site);
  s1.clear();
  var all = [head].concat(明細.length ? 明細 : [head.map(function () { return ''; })]);
  // 前回が多い行数だった場合に残骸が残らないよう、余った行を物理的に削る
  if (s1.getMaxRows() > all.length + 1) s1.deleteRows(all.length + 1, s1.getMaxRows() - all.length - 1);
    s1.getRange(1, 3, all.length, 1).setNumberFormat('@');   // 号機列を文字列固定（"3-1"が日付化するのを防ぐ）
  s1.getRange(1, 1, all.length, head.length).setValues(all);
  s1.setFrozenRows(1);

  var s2 = out.getSheetByName('診断_' + site) || out.insertSheet('診断_' + site);
  s2.clear();
  var dg = 診断.concat(Object.keys(警告).map(function (w) { return '警告 x' + 警告[w] + ': ' + w; }));
  s2.getRange(1, 1, dg.length, 1).setValues(dg.map(function (x) { return [x]; }));

  var def = out.getSheets()[0];
  if (['シート1', 'Sheet1'].indexOf(def.getName()) >= 0 && out.getSheets().length > 1) out.deleteSheet(def);

  return site + ': 明細 ' + 明細.length + '行 → ' + 出力名;
}
