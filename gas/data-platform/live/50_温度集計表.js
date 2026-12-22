// ── ファーム温度集計表に、担当号機の新しいコンテナの列を足す ──
// 温度は各列に手入力されている。見出しを数式にすると新しい号機が入るたびに
// 見出しだけがずれるので、列ごと挿入して号機名を値で書く（既存列のデータは一緒に動く）。
// 号機名はこのシートの書き方に合わせる：七河L3 → L3、自社菌床 → 志摩L3。
// 既にあるかどうかは「号機(投入日)」で判定する（ロット表記の違いは無視）。
//
// 2026-12-03: 工程表で着手日（投入日）が直されると、古い日付の列が残ったまま新しい列が足されていた
//   （群馬の10号機：11/22 → 11/29 → 12/1 → 12/2 で4列）。日付が直される前の列の温度が空なら、
//   見出しを書き換えて正しい位置へ動かすようにした。
// 2026-12-22: 群馬 3-5 で、工程表が一時的に 12/17 になり 3-5(12/17) の列が足され（12/15 の列に温度があったため）、
//   工程表が 12/15 に戻ったあとも 12/17 の列が残って、51 がそこへ温度を入れ続けた。次のように変えた。
//   ・問題のない更新（新しい投入の列を足す・温度が空の列の見出しを書き換える）は今までどおり進める
//   ・問題のある号機（下の A・B・C）は何も変えずに「保留」にし、取込ページで OK／キャンセルを選ばせる（53_温度集計表_保留）
//   ・D・E は確認だけ（一覧と見出しの色で知らせる。保留も変更もしない）
//   ・栽培中・終了は号機別サマリーの H列「栽培終了月」で決める（年月があれば終了、空なら栽培中）
//
//   パターン（号機ごと）
//     A 投入日の直しで、元の列に温度がある                       → 保留（OK なら見出しを直して温度を時刻に合わせてずらす）
//     B 直しの取り消し：サマリーの列があるのに、サマリーに無い列が20日以内に残っている → 保留（OK なら温度を移して余った列を消す）
//     C 近すぎるダブり：前のサイクルが栽培中なのに新しい投入がある → 保留（OK なら新しい列を足す）
//     D 列があるのに、サマリーに同じ号機の20日以内のサイクルが無い（2026-10-01 より前の列は見ない） → 確認だけ
//     E 栽培終了月が空のまま、栽培開始日から90日を超えた                → 確認だけ
var 温度集計表ID = '13-pcuNp-QHVz4RlwpdzagoC_ComuZHl5uonBBX9KvYY';
var 温度集計表タブ = { 'いなべ': 'いなべ', '群馬': '郡馬', '南丹': '南丹' };
var 温度集計表_取込開始 = '2026-10-01';   // これより前に投入したコンテナは足さない（D もこれより前の列は見ない）
var 温度集計表_日付直し日数 = 20;          // 着手日の直しとみなす日数の幅（1サイクルは40日以上なので次の栽培とは重ならない）
var 温度集計表_終了忘れ日数 = 90;          // E：栽培終了月が空のまま、栽培開始日からこの日数を超えたら知らせる

function 温度集計表_号機追加() {
  var ss = SpreadsheetApp.openById(温度集計表ID);
  var 帳 = 温度集計表_保留帳_();
  var out = [];
  Object.keys(温度集計表タブ).forEach(function (site) {
    try { out.push(site + ': ' + 温度集計表_拠点_(ss, site, 帳)); }
    catch (e) { out.push(site + ': 失敗 / ' + e.message); }
  });
  温度集計表_保留帳を書く_(帳);
  out.push(温度集計表_一覧を書く_(ss, 帳));
  return out.join(' / ');
}

// 1拠点分。opt.確認だけ = true なら列を足す・書き換えるはせずに、判定・保留の台帳・見出しの色だけ（取込ページの OK のあと）
function 温度集計表_拠点_(ss, site, 帳, opt) {
  opt = opt || {};
  var sh = ss.getSheetByName(温度集計表タブ[site]);
  if (!sh) throw new Error('タブ「' + 温度集計表タブ[site] + '」がありません');
  var S = 温度集計表_サマリー_(site);
  var 今日 = new Date();
  var J = 温度集計表_判定_(sh, S, 今日);

  // 保留する号機（A・B・C）は、その号機の更新を何もしない
  var 保留号機 = {};
  J.問題.forEach(function (p) { if (p.保留) 保留号機[p.号機] = true; });

  var 名前 = [], 書換 = [];
  if (!opt.確認だけ) {
    J.予定.forEach(function (x) {
      if (保留号機[x.c.号機]) return;
      if (x.種類 === '書換') { 書換.push(温度集計表_書き換え_(sh, x.元.見出し文字, x.c, 今日)); return; }
      温度集計表_列を足す_(sh, x.c, 今日);
      名前.push(x.c.見出し);
    });
  }

  if (帳) 温度集計表_保留帳_反映_(帳, site, J.問題, 今日);
  温度集計表_色_(sh, site, J.問題);

  var out = [];
  if (書換.length) out.push(書換.length + '列書き換え（' + 書換.join(', ') + '）');
  if (名前.length) out.push(名前.length + '列追加（' + 名前.join(', ') + '）');
  var 保留 = J.問題.filter(function (p) { return p.保留; });
  var 確認 = J.問題.filter(function (p) { return !p.保留; });
  if (保留.length) out.push('保留 ' + 保留.map(function (p) { return p.号機 + '（' + p.パターン.charAt(0) + '）'; }).join(', '));
  if (確認.length) out.push('確認 ' + 確認.length + '件');
  return out.length ? out.join(' / ') : '追加なし';
}

// ── 号機別サマリーを読む（50 と 51 で同じものを使う）──
// 列は3行目の見出しで探す。H列「栽培終了月」に年月があれば終了（終了日は「栽培終了日/栽培日」の日付）、空なら栽培中。
function 温度集計表_サマリー_(site) {
  var src = SpreadsheetApp.openById(担当号機[site]).getSheetByName('号機別サマリー');
  if (!src) throw new Error('号機別サマリー がありません');
  var hd = src.getRange(3, 1, 1, src.getLastColumn()).getValues()[0]
              .map(function (v) { return String(v).trim(); });
  var c号機 = hd.indexOf('号機'), c投入 = hd.indexOf('栽培開始日'), c月 = hd.indexOf('栽培終了月'), c終了 = -1;
  hd.forEach(function (h, i) { if (c終了 < 0 && h.indexOf('栽培終了日') === 0) c終了 = i; });
  var 無い = [];
  if (c号機 < 0) 無い.push('号機');
  if (c投入 < 0) 無い.push('栽培開始日');
  if (c終了 < 0) 無い.push('栽培終了日/栽培日');
  if (c月 < 0) 無い.push('栽培終了月');
  if (無い.length) throw new Error('号機別サマリーの3行目に見出し「' + 無い.join('」「') + '」がありません');
  var n = src.getLastRow() - 3;
  if (n < 1) return [];
  var out = [];
  src.getRange(4, 1, n, src.getLastColumn()).getValues().forEach(function (r, i) {
    var 名 = String(r[c号機]).trim();
    var 投入 = 温度集計表_日付_(r[c投入]);
    var m = 名.match(/^([^)]*\))(.*)$/);
    if (!名 || !投入 || !m) return;
    var 終わり = 温度集計表_年月あり_(r[c月]);
    var ロット = m[2].trim();
    if (ロット === '自社菌床') ロット = '志摩L3';
    else if (ロット.indexOf('七河') === 0) ロット = ロット.slice(2);
    out.push({
      名: 名, キー: m[1], 見出し: m[1] + ロット, 号機: 温度集計表_号機_(m[1]), 開始: 投入,
      栽培中: !終わり, 終了日: 終わり ? 温度集計表_日付_(r[c終了]) : null,
      照合: 温度集計表_照合キー_(m[1], 投入), 行: i + 4
    });
  });
  return out;
}

// 「栽培終了月」に年月が入っているか（日付の値、または数字を含む文字）
function 温度集計表_年月あり_(v) {
  if (v instanceof Date) return !isNaN(v.getTime());
  return /\d/.test(String(v === null || v === undefined ? '' : v).trim());
}

// ── 判定：号機別サマリーのサイクルと温度集計表の列を照らし合わせる ──
// 返す：予定（問題のない更新）と 問題（A〜E）。シートは変えない
function 温度集計表_判定_(sh, S, 今日) {
  var 値 = 温度集計表_表の値_(sh);
  var 開始 = new Date(温度集計表_取込開始 + 'T00:00:00');
  var 幅 = 温度集計表_日付直し日数;
  var サマリー = {};
  S.forEach(function (c) { サマリー[c.照合] = c; });

  // 列：見出しの日付・号機・サマリーのどのサイクルの列か
  var 列 = [];
  温度集計表_見出し_(sh).forEach(function (h) {
    var d = 温度集計表_見出し日付_(h.キー, 今日);
    if (!d) return;
    var x = { キー: h.キー, 列: h.列, 見出し文字: String(値[0][h.列 - 1]).trim(), 日付: d,
              号機: 温度集計表_号機_(h.キー), 照合: 温度集計表_照合キー_(h.キー, d) };
    x.サイクル = サマリー[x.照合] || null;
    if (x.サイクル && !x.サイクル.列) x.サイクル.列 = x;
    列.push(x);
  });
  var 日差 = function (a, b) { return Math.round((a - b) / 86400000); };
  var 数 = function (c) { return 温度集計表_値の数_(値, c.列); };

  var 予定 = [], 問題 = [];
  var 使った = {};

  // ① 列の無いサイクル（新しい順）：日付の直し（書き換え／A）・近すぎるダブり（C）・新しい投入
  var 候補 = S.filter(function (c) { return !c.列 && c.開始 >= 開始; });
  候補.sort(function (x, y) { return y.開始 - x.開始; });   // 同じ投入日はサマリーの並び順（sort は安定）
  候補.forEach(function (c) {
    var 近 = null;
    列.forEach(function (k) {
      if (使った[k.見出し文字] || k.サイクル || k.号機 !== c.号機) return;
      var 差 = Math.abs(日差(k.日付, c.開始));
      if (差 > 幅) return;
      if (!近 || 差 < 近.差 || (差 === 近.差 && k.列 < 近.k.列)) 近 = { k: k, 差: 差 };
    });
    if (近) {
      使った[近.k.見出し文字] = true;
      var n = 数(近.k);
      if (n === 0) { 予定.push({ 種類: '書換', c: c, 元: 近.k }); return; }
      問題.push(温度集計表_A_(近.k, c, 値, n));
      return;
    }
    var 前 = null;
    S.forEach(function (p) {
      if (p !== c && p.号機 === c.号機 && p.開始 < c.開始 && (!前 || p.開始 > 前.開始)) 前 = p;
    });
    if (前 && 前.栽培中) {
      問題.push({
        号機: c.号機, パターン: 'C 近すぎるダブり', 保留: true, 対象: c.見出し, 列: [], c: c, 前: 前,
        内容: '前のサイクル ' + 前.名 + '（' + 温度集計表_md_(前.開始) + '〜）が栽培中（栽培終了月が空）なのに、新しい投入 ' +
              c.見出し + ' がある（' + 日差(c.開始, 前.開始) + '日あと）。OK なら新しい列 ' + c.見出し + ' を足す'
      });
      return;
    }
    予定.push({ 種類: '追加', c: c });
  });

  // ② サマリーに無い列：直しの取り消し（B）・投入の取り消し・入れ間違い（D）
  列.forEach(function (k) {
    if (k.サイクル || 使った[k.見出し文字]) return;
    var 先 = null, 近い = false;
    S.forEach(function (c) {
      if (c.号機 !== k.号機) return;
      var 差 = Math.abs(日差(k.日付, c.開始));
      if (差 > 幅) return;
      近い = true;
      if (c.列 && c.列 !== k && (!先 || 差 < 先.差)) 先 = { c: c, 差: 差 };
    });
    if (先) { 問題.push(温度集計表_B_(k, 先.c.列, 値)); return; }
    if (!近い && k.日付 >= 開始) {
      問題.push({
        号機: k.号機, パターン: 'D 投入の取り消し・入れ間違いの疑い', 保留: false, 対象: k.見出し文字, 列: [k.見出し文字], 色: '黄',
        内容: k.見出し文字 + ' の列があるが、号機別サマリーに ' + k.号機 + ' の近い日付（' + 幅 + '日以内）のサイクルが無い（列の温度 ' + 数(k) + '時間）'
      });
    }
  });

  // ③ 終了の入れ忘れ（E）
  S.forEach(function (c) {
    var 日 = 日差(今日, c.開始);
    if (c.栽培中 && 日 > 温度集計表_終了忘れ日数) {
      問題.push({
        号機: c.号機, パターン: 'E 終了の入れ忘れの疑い', 保留: false, 対象: c.名, 列: [],
        内容: c.名 + '：栽培開始日（' + 温度集計表_md_(c.開始) + '）から' + 日 + '日たつが、栽培終了月が空（号機別サマリー ' + c.行 + '行目）'
      });
    }
  });
  return { 予定: 予定, 問題: 問題, 値: 値 };
}

// A：投入日の直しで、元の列に温度がある。OK なら見出しを新しい日付にして、温度を実際の時刻の行へずらす
function 温度集計表_A_(元, c, 値, n) {
  var 日 = Math.round((c.開始 - 元.日付) / 86400000);
  var 時間 = 日 * 24;   // ＋なら上へ（新しい日付が遅い）、－なら下へ
  var 消える = 0;
  if (時間 > 0) {
    for (var r = 1; r <= 時間 && r < 値.length; r++) if (温度集計表_値あり_(値[r][元.列 - 1])) 消える++;
  }
  var 内容 = 元.見出し文字 + ' → ' + c.見出し + '：見出しを直し、温度を' + Math.abs(日) + '日（' + Math.abs(時間) + '時間）' +
    (時間 > 0 ? '上へ' : '下へ') + 'ずらす（元の列の温度 ' + n + '時間）。';
  if (時間 > 0) 内容 += '新しい開始（' + 温度集計表_md_(c.開始) + ' 8:00）より前の ' + 消える + '時間は控えに写す';
  else 内容 += '空く ' + Math.abs(時間) + '時間（' + 温度集計表_md_(c.開始) + ' 8:00〜）は CSV を14日分取り込み直して埋める';
  return { 号機: c.号機, パターン: 'A 投入日の直し（元の列に温度あり）', 保留: true, 対象: 元.見出し文字,
           列: [元.見出し文字], 色: '赤', 元: 元, c: c, 時間: 時間, 内容: 内容 };
}

// B：直しの取り消し。OK なら余った列の温度を、実際の時刻が同じ行に合わせてサマリーの列の空欄へ移し、余った列を消す
function 温度集計表_B_(余, 先, 値) {
  var 時間 = Math.round((余.日付 - 先.日付) / 86400000) * 24;   // 余った列の r 行目 → サマリーの列の r＋時間 行目
  var 移す = 0, 同じ = 0, 違う = 0, 外 = 0;
  for (var r = 1; r < 値.length; r++) {
    var v = 値[r][余.列 - 1];
    if (!温度集計表_値あり_(v)) continue;
    var t = r + 時間;
    if (t < 1 || t >= 値.length) { 外++; continue; }
    var w = 値[t][先.列 - 1];
    if (!温度集計表_値あり_(w)) 移す++;
    else if (Math.abs(Number(w) - Number(v)) <= 0.05) 同じ++;
    else 違う++;
  }
  var 内容 = '余った列 ' + 余.見出し文字 + '（サマリーに無い）の温度を、サマリーの列 ' + 先.見出し文字 + ' の ' +
    Math.abs(時間) + '時間' + (時間 >= 0 ? 'あと' : 'まえ') + 'の行へ移して、余った列を消す。移す ' + 移す + '時間・同じ値 ' + 同じ + '時間';
  if (違う) 内容 += '・食い違い ' + 違う + '時間（上書きせず控えに写す）';
  if (外) 内容 += '・表の外 ' + 外 + '時間（控えに写す）';
  return { 号機: 余.号機, パターン: 'B 直しの取り消し（余った列）', 保留: true, 対象: 余.見出し文字,
           列: [余.見出し文字, 先.見出し文字], 色: '赤', 余: 余, 先: 先, 時間: 時間, 内容: 内容 };
}

// 温度が空の列：見出しを書き換えて、新しい日付の位置へ動かす。返す：「前 → 後」
function 温度集計表_書き換え_(sh, 前, c, 今日) {
  var 列 = 温度集計表_列番号_(sh, 前);
  if (!列) throw new Error('列「' + 前 + '」が見つからない');
  sh.getRange(1, 列).setValue(c.見出し);
  var 並び = 温度集計表_見出し_(sh);
  var 先 = 温度集計表_位置_(並び, c.開始, 今日, 列) ||
           (並び[並び.length - 1].列 + 1);   // 自分より古い列が無ければ見出しの右端の次
  if (先 !== 列 && 先 !== 列 + 1) {
    sh.moveColumns(sh.getRange(1, 列, 1, 1), 先);
  }
  return 前 + ' → ' + c.見出し;
}

// 新しい列を、自分より古いコンテナの列の直前へ挿入する（書式は隣の列から写す）
function 温度集計表_列を足す_(sh, c, 今日) {
  var col = 温度集計表_位置_(温度集計表_見出し_(sh), c.開始, 今日, 0);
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
  return col;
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

// 1行目の見出しの文字（前後の空白は無視）から列番号。無ければ 0
function 温度集計表_列番号_(sh, 文字) {
  var v = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0];
  for (var i = 2; i < v.length; i++) if (String(v[i]).trim() === 文字) return i + 1;
  return 0;
}

// シート全体の値（1行目 = 見出し）
function 温度集計表_表の値_(sh) {
  return sh.getRange(1, 1, sh.getMaxRows(), Math.max(sh.getLastColumn(), 1)).getValues();
}

// その列の2行目から下に入っている温度の数（＝時間数）
function 温度集計表_値の数_(値, 列) {
  var k = 0;
  for (var r = 1; r < 値.length; r++) if (温度集計表_値あり_(値[r][列 - 1])) k++;
  return k;
}
function 温度集計表_温度の数_(sh, 列) {
  return 温度集計表_値の数_(温度集計表_表の値_(sh), 列);
}
function 温度集計表_値あり_(v) { return v !== '' && v !== null && v !== undefined; }

function 温度集計表_md_(d) { return (d.getMonth() + 1) + '/' + d.getDate(); }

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
