/**
 * K_情報管理 GAS Webアプリ（dashboard/info-hub.html のバックエンド）
 *
 * ── 役割 ──────────────────────────────────────────────
 * ・業務ごとのツール（ダッシュボード・スプレッドシート・GAS・PDF・画像など）と、その仕様・履歴・メモを
 *   スプレッドシート「K_情報管理DB」（INFO_SS_ID）に保存する
 * ・ツールの登録・変更・削除、業務の追加・名前の変更・削除のたびに「履歴」タブへ1行書き足す（出どころ＝画面）
 * ・1日1回、ツールの「ソースの場所」（GitHub のファイル）のコミットを「履歴」タブへ取り込む（出どころ＝GitHub）
 * ・自動で書いた履歴はあとから手で直せる。元の文章は「自動で書いた内容」の列に残し、「元に戻す」で戻せる
 * ・業務の並び・業務の中のツールの並びを画面から並べ替えられる（「並び順」だけ書き直す。履歴・更新日時は変えない）
 *
 * ── 保存先のタブ（1行目が見出し。列は見出しの名前で探すので、並べ替えや列の追加をしても動く）──
 *   業務：ID・業務名・並び順・更新日時・更新した人
 *   ツール：ID・業務ID・種類・ツール名・開く先URL・ソースの場所・並び順・更新日時・更新した人
 *   仕様：ツールID・目的・読むデータ・書くデータ・使い方・注意点・更新日時・更新した人
 *   履歴：ID・日時・業務ID・ツールID・出どころ・操作・内容・人・PR番号・コミット・自動で書いた内容・手修正した人・手修正日時・非表示
 *   メモ：ID・業務ID・内容・書いた人・書いた日時・更新日時
 *   設定：項目・値・説明（「編集できる人」は1行に1人、「見られるドメイン」「GitHubリポジトリ」「GitHubブランチ」「GitHub取込済み」）
 *         「GitHubブランチ」は取り込むブランチ（行がない・空欄なら main）。このリポジトリのデフォルトのブランチは main ではないため、必ずブランチを付けて読む
 *   ツール_業務：ツールID・業務ID・並び順（どのツールをどのパネル（業務）に出すか。1行が1つのつながり。並び順は業務ごと）
 *
 * ── ツールとパネル（業務）のつながり ────────────────────
 * 「ツール_業務」タブがあるときは、つながりと業務ごとの並び順をそこから読み書きする
 * （ツールタブの「業務ID」「並び順」の列は消さずに残すが、読まない・書かない）。
 * 無いときは今までどおり、ツールタブの「業務ID」「並び順」で動く（移し替える前・再デプロイの途中も壊れない）。
 * 移し替えは、エディタで toolLinksDryRun（何も書かずに確かめる）→ toolLinksMigrate（控えのタブを作ってから写す）の順に実行する。
 * 1つのツールを複数のパネルに出せる（窓のレ点で、保存のとき出すパネルを全部受け取る。linkTool は同じ URL のツールを今のパネルにも出す）。
 * 履歴：ツールの中身の変更・GitHub 取込は1行（画面では、出ている全部のパネルの履歴に出る）。パネルに足した・外したは、そのパネルの業務に1行。
 * 同じツール（開く先 URL が同じ）をまとめるときは、エディタで toolMergeDryRun（何も書かずに確かめる）→ toolMergeRun の順に実行する（組は TOOL_MERGES）。
 *
 * ── 見られる人・編集できる人 ──────────────────────────
 * 画面は Firebase の Google ログイン（拠点シフト表と同じ shiitake-iot プロジェクト）を使い、
 * リクエストごとにログインの証明（IDトークン）を送る。GAS は Google（identitytoolkit）にトークンを確かめてもらい、
 *   ・メールが「見られるドメイン」（10-ff.com）なら読める
 *   ・メールが「編集できる人」に載っていれば書ける
 * それ以外は断る。名簿はスプレッドシートの「設定」タブで直す（コードの書き換えは要らない）。
 *
 * ── デプロイ手順（Apps Script エディタで実施）──────────
 * 1. 新しいスタンドアロンの Apps Script プロジェクトを作り、このファイルを貼り付けて保存する
 * 2. 関数「setup」を1回実行（権限を許可）→ 見出しの確認・毎朝5時の GitHub 取り込みの登録・初回の取り込み
 * 3. 「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」
 *    実行ユーザー「自分」／アクセスできるユーザー「全員」（ログインの確認は上のとおり GAS が行う）
 * 4. 発行された URL を dashboard/info-hub.html の INFO_GAS_URL に設定する
 * コードを直したときは「デプロイを管理」から新しいバージョンとしてデプロイし直すこと（main へのマージだけでは反映されない）。
 * GitHub の取り込み回数が足りなくなったら（1時間に60回まで）、スクリプト プロパティ GITHUB_TOKEN に読み取り用のトークンを入れる。
 */

const INFO_SS_ID = '1nnK4G_L_RbJMvhDmlxsdUnqMjmbc8QFyTKI7EBbIP6g';
const FIREBASE_API_KEY = 'AIzaSyDUmBcQAHCnWlv5a5Lv7nS5tRBQ-LvVtjo'; // shiitake-iot（拠点シフト表と同じ。公開してよいキー）
const TZ = 'Asia/Tokyo';
const TOOL_TYPES = ['ダッシュボード', 'スプレッドシート', 'GAS', 'PDF', '画像', 'フォルダ', 'その他'];
const WHO_CACHE_SEC = 600;
const GITHUB_FIRST_DAYS = 90; // 初めて取り込むときは、さかのぼる日数

const SHEETS = {
  biz:  { name: '業務',   cols: ['ID', '業務名', '並び順', '更新日時', '更新した人'] },
  tool: { name: 'ツール', cols: ['ID', '業務ID', '種類', 'ツール名', '開く先URL', 'ソースの場所', '並び順', '更新日時', '更新した人'] },
  spec: { name: '仕様',   cols: ['ツールID', '目的', '読むデータ・書くデータ', '使い方・注意点', '更新日時', '更新した人'] },
  hist: { name: '履歴',   cols: ['ID', '日時', '業務ID', 'ツールID', '出どころ', '操作', '内容', '人', 'PR番号', 'コミット', '自動で書いた内容', '手修正した人', '手修正日時', '非表示'] },
  memo: { name: 'メモ',   cols: ['ID', '業務ID', '内容', '書いた人', '書いた日時', '更新日時'] },
  conf: { name: '設定',   cols: ['項目', '値', '説明'] },
  // optional：タブが無くてもよい（無いときは table_ が null を返す）
  link: { name: 'ツール_業務', cols: ['ツールID', '業務ID', '並び順'], optional: true },
};
// ツールの変更で、履歴に「何を変えたか」として書く項目（画面の名前 → ツールタブの列）
const TOOL_FIELDS = [['businessId', '業務ID', '業務'], ['type', '種類', '種類'], ['name', 'ツール名', 'ツール名'], ['url', '開く先URL', '開く先URL'], ['source', 'ソースの場所', 'ソースの場所']];
const SPEC_FIELDS = [['purpose', '目的', '目的'], ['data', '読むデータ・書くデータ', '読むデータ・書くデータ'], ['usage', '使い方・注意点', '使い方・注意点']];

/* ===================== 入口 ===================== */

function doGet() {
  return ContentService.createTextOutput('K_情報管理 API（画面は dashboard/info-hub.html）');
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json_({ status: 'error', message: '送られてきた内容が読めませんでした' }); }
  const write = req.action !== 'load';
  const lock = write ? LockService.getScriptLock() : null;
  let failed = false;
  try {
    const me = whoAmI_(req.idToken);
    if (!write) return json_(load_(me));
    if (!me.canEdit) throw new Error('編集できる人ではありません（見ることだけできます）');
    lock.waitLock(20000);
    switch (req.action) {
      case 'saveBusiness':  return json_(saveBusiness_(req, me));
      case 'deleteBusiness': return json_(deleteBusiness_(req, me));
      case 'saveTool':      return json_(saveTool_(req, me));
      case 'deleteTool':    return json_(deleteTool_(req, me));
      case 'addHistory':    return json_(addManualHistory_(req, me));
      case 'editHistory':   return json_(editHistory_(req, me));
      case 'revertHistory': return json_(revertHistory_(req, me));
      case 'hideHistory':   return json_(hideHistory_(req, me));
      case 'saveMemo':      return json_(saveMemo_(req, me));
      case 'deleteMemo':    return json_(deleteMemo_(req, me));
      case 'reorder':       return json_(reorder_(req, me));
      case 'linkTool':      return json_(linkTool_(req, me));
      case 'setLinks':      return json_(setLinks_(req, me));
      default: throw new Error('不明な操作です');
    }
  } catch (err) {
    failed = true;
    return json_({ status: 'error', message: String(err && err.message || err) });
  } finally {
    if (lock) {
      // 書き込みをシートに確定させてから順番待ちを解く
      let flushErr = null;
      try { SpreadsheetApp.flush(); } catch (err) { flushErr = err; }
      try { lock.releaseLock(); } catch (err) { /* 取れていなかった */ }
      if (flushErr && !failed) return json_({ status: 'error', message: String(flushErr && flushErr.message || flushErr) });
    }
  }
}

function json_(obj) {
  if (!obj.status) obj.status = 'ok';
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ===================== ログインした人 ===================== */

// { email, canEdit }。見られない人・確かめられないときはエラー
function whoAmI_(idToken) {
  if (!idToken) throw new Error('ログインしてください');
  const cache = CacheService.getScriptCache();
  const ck = 'who:' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(idToken)));
  let email = cache.get(ck);
  if (!email) {
    const res = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_API_KEY, {
      method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: String(idToken) }), muteHttpExceptions: true,
    });
    const code = res.getResponseCode();
    if (code === 400) throw new Error('ログインの期限が切れました。ページを読み込み直してください');
    if (code !== 200) throw new Error('ログインの確認ができませんでした（' + code + '）');
    const u = (JSON.parse(res.getContentText()).users || [])[0];
    if (!u || !u.email || u.emailVerified === false) throw new Error('ログインの確認ができませんでした');
    email = String(u.email).trim().toLowerCase();
    cache.put(ck, email, WHO_CACHE_SEC);
  }
  const conf = config_();
  if (!conf.domain) throw new Error('「設定」タブに「見られるドメイン」がありません');
  if (email.split('@')[1] !== conf.domain) throw new Error('@' + conf.domain + ' のアカウントでログインしてください（今は ' + email + '）');
  return { email: email, canEdit: conf.editors.indexOf(email) >= 0 };
}

function config_() {
  const t = table_('conf');
  const vals = name => t.rows.filter(r => r['項目'] === name).map(r => String(r['値']).trim()).filter(Boolean);
  return {
    editors: vals('編集できる人').map(s => s.toLowerCase()),
    domain: String(vals('見られるドメイン')[0] || '').replace(/^@/, '').toLowerCase(),
    repo: vals('GitHubリポジトリ')[0] || '',
    branch: vals('GitHubブランチ')[0] || 'main',
    imported: vals('GitHub取込済み')[0] || '',
    table: t,
  };
}

/* ===================== タブの読み書き ===================== */

// タブを見出しの名前で読む。rows は { 見出し: 値, _row: シートの行番号 }（空の行は除く）
// optional のタブ（ツール_業務）が無いときは null
function table_(key) {
  const def = SHEETS[key];
  const sh = SpreadsheetApp.openById(INFO_SS_ID).getSheetByName(def.name);
  if (!sh && def.optional) return null;
  if (!sh) throw new Error('「' + def.name + '」タブが見つかりません');
  const values = sh.getDataRange().getValues();
  const head = (values[0] || []).map(v => String(v).trim());
  const idx = {};
  def.cols.forEach(c => {
    const i = head.indexOf(c);
    if (i < 0) throw new Error('「' + def.name + '」タブに「' + c + '」の列がありません');
    idx[c] = i;
  });
  const rows = [];
  values.slice(1).forEach((r, i) => {
    const o = { _row: i + 2 };
    def.cols.forEach(c => { o[c] = cellText_(r[idx[c]]); });
    if (def.cols.some(c => o[c] !== '')) rows.push(o);
  });
  return {
    rows: rows,
    update(o, patch) {
      Object.keys(patch).forEach(c => {
        if (!(c in idx)) throw new Error('「' + def.name + '」タブに「' + c + '」の列がありません');
        sh.getRange(o._row, idx[c] + 1).setValue(safe_(patch[c]));
        o[c] = String(patch[c]);
      });
    },
    append(o) {
      const arr = head.map(() => '');
      Object.keys(o).forEach(c => { if (c in idx) arr[idx[c]] = safe_(o[c]); });
      sh.appendRow(arr);
      const row = Object.assign({ _row: rows.length ? Math.max.apply(null, rows.map(r => r._row)) + 1 : 2 }, o);
      rows.push(row);
      return row;
    },
    remove(o) {
      sh.deleteRow(o._row);
      rows.splice(rows.indexOf(o), 1);
      rows.forEach(r => { if (r._row > o._row) r._row--; });
    },
  };
}

function cellText_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, 'yyyy-MM-dd HH:mm');
  return v === null || v === undefined ? '' : String(v).trim();
}
// 「=」「+」「-」「@」で始まる文字は数式として読まれないように、先頭に ' を付けて文字のまま入れる
function safe_(v) {
  if (typeof v !== 'string') return v;
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}
function now_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'); }
function newId_(prefix) { return prefix + Utilities.getUuid().replace(/-/g, '').slice(0, 10); }
function text_(v, max) {
  const s = String(v === null || v === undefined ? '' : v).replace(/\r\n?/g, '\n').trim();
  if (s.length > (max || 2000)) throw new Error('長すぎます（' + (max || 2000) + '文字まで）');
  return s;
}
function findBy_(t, col, id) {
  const hit = t.rows.filter(r => r[col] === String(id))[0];
  return hit || null;
}
const num_ = v => (v === '' || isNaN(Number(v))) ? 9999 : Number(v);
// rows の中で一番大きい並び順 + 1（その業務の最後に入れるとき）
const nextOrder_ = rows => rows.reduce((m, r) => Math.max(m, Number(r['並び順']) || 0), 0) + 1;

/* ===================== つながり（ツール × パネル） ===================== */

// つながりの一覧 [{ toolId, businessId, order, row }]。row は書き直すときに使うシートの行
// lt（ツール_業務タブ）があればそこから、無ければツールタブの「業務ID」「並び順」から作る
function linkRows_(lt, toolT) {
  if (lt) return lt.rows.filter(r => r['ツールID'] && r['業務ID']).map(r => ({ toolId: r['ツールID'], businessId: r['業務ID'], order: r['並び順'], row: r }));
  return toolT.rows.filter(r => r['ID'] && r['業務ID']).map(r => ({ toolId: r['ID'], businessId: r['業務ID'], order: r['並び順'], row: r }));
}
// 業務ID → 業務の並び（0,1,2…）。つながりを業務の並び順で並べるときに使う
function bizRank_(bizRows) {
  const rank = {};
  bizRows.slice().sort((a, b) => num_(a['並び順']) - num_(b['並び順'])).forEach((r, i) => { rank[r['ID']] = i; });
  return rank;
}
// 業務の並び → 業務の中の並び順 の順に並べる（知らない業務は最後）
function sortLinks_(links, rank) {
  const rk = id => id in rank ? rank[id] : 1e9;
  return links.slice().sort((a, b) => (rk(a.businessId) - rk(b.businessId)) || (num_(a.order) - num_(b.order)));
}

/* ===================== 読み込み ===================== */

function load_(me) {
  const conf = config_();
  const bizT = table_('biz'), toolT = table_('tool'), lt = table_('link');
  const bizs = bizT.rows, tools = toolT.rows, specs = table_('spec').rows, hist = table_('hist').rows, memos = table_('memo').rows;
  const num = num_;
  // つながり（業務の並び → 業務の中の並び順）。業務やツールが無くなった行は出さない
  const rank = bizRank_(bizs);
  const toolIds = {};
  tools.forEach(r => { toolIds[r['ID']] = true; });
  const links = sortLinks_(linkRows_(lt, toolT).filter(l => toolIds[l.toolId] && l.businessId in rank), rank)
    .map(l => ({ toolId: l.toolId, businessId: l.businessId, order: num(l.order) }));
  const linksOf = {};
  links.forEach(l => { (linksOf[l.toolId] = linksOf[l.toolId] || []).push(l); });
  // businessId・order：今までの形（古い画面用）。つながりがあるときは、一番前のパネルのもの（どこにも出ていなければ空・9999）
  const place = r => {
    if (!lt) return { businessId: r['業務ID'], order: num(r['並び順']) };
    const first = (linksOf[r['ID']] || [])[0];
    return first ? { businessId: first.businessId, order: first.order } : { businessId: '', order: 9999 };
  };
  return {
    me: { email: me.email, canEdit: me.canEdit, canReorder: me.canEdit }, // canReorder：この版の GAS は並べ替え（reorder）ができる印
    repo: conf.repo,
    githubImported: conf.imported,
    toolTypes: TOOL_TYPES,
    linkTab: !!lt, // 「ツール_業務」タブで動いているか
    multiPanel: true, // この版の GAS は、保存で出すパネルを複数受け取れる（businessIds）・linkTool ができる印
    toolList: true,   // この版の GAS は、ツール一覧の ✓ の付け外し（setLinks）と、どのパネルにも出ていないツールの保存ができる印
    businesses: bizs.map(r => ({ id: r['ID'], name: r['業務名'], order: num(r['並び順']), updatedAt: r['更新日時'], updatedBy: r['更新した人'] }))
      .sort((a, b) => a.order - b.order),
    tools: tools.map(r => { const p = place(r); return { id: r['ID'], businessId: p.businessId, type: r['種類'], name: r['ツール名'], url: r['開く先URL'], source: r['ソースの場所'], order: p.order, updatedAt: r['更新日時'], updatedBy: r['更新した人'],
        businessIds: (linksOf[r['ID']] || []).map(l => l.businessId) }; }) // 出ている業務（パネルの並び順）
      .sort((a, b) => a.order - b.order),
    links: links, // 業務ごとのツールの並び：[{ toolId, businessId, order }]（パネルの並び → 業務の中の並び順）
    specs: specs.map(r => ({ toolId: r['ツールID'], purpose: r['目的'], data: r['読むデータ・書くデータ'], usage: r['使い方・注意点'], updatedAt: r['更新日時'], updatedBy: r['更新した人'] })),
    history: hist.map(r => ({ id: r['ID'], at: r['日時'], businessId: r['業務ID'], toolId: r['ツールID'], origin: r['出どころ'], op: r['操作'], text: r['内容'], by: r['人'], pr: r['PR番号'], commit: r['コミット'], autoText: r['自動で書いた内容'], editedBy: r['手修正した人'], editedAt: r['手修正日時'], hidden: r['非表示'] !== '' }))
      .sort((a, b) => a.at < b.at ? 1 : a.at > b.at ? -1 : 0),
    memos: memos.map(r => ({ id: r['ID'], businessId: r['業務ID'], text: r['内容'], by: r['書いた人'], at: r['書いた日時'], updatedAt: r['更新日時'] }))
      .sort((a, b) => a.at < b.at ? 1 : a.at > b.at ? -1 : 0),
  };
}

/* ===================== 履歴（自動） ===================== */

function logHistory_(me, o) {
  const text = text_(o.text, 2000);
  table_('hist').append({
    'ID': newId_('h'), '日時': now_(), '業務ID': o.businessId || '', 'ツールID': o.toolId || '',
    '出どころ': '画面', '操作': o.op, '内容': text, '人': me.email, '自動で書いた内容': text,
  });
}

/* ===================== 業務 ===================== */

function saveBusiness_(req, me) {
  const name = text_(req.name, 60);
  if (!name) throw new Error('業務名を入れてください');
  const t = table_('biz');
  if (t.rows.some(r => r['業務名'] === name && r['ID'] !== String(req.id || ''))) throw new Error('「' + name + '」はもうあります');
  if (req.id) {
    const row = findBy_(t, 'ID', req.id);
    if (!row) throw new Error('業務が見つかりません（ほかの人が消したかもしれません）');
    if (row['業務名'] === name) return { id: row['ID'], changed: false };
    const before = row['業務名'];
    t.update(row, { '業務名': name, '更新日時': now_(), '更新した人': me.email });
    logHistory_(me, { businessId: row['ID'], op: '変更', text: '業務名を「' + before + '」から「' + name + '」に変更' });
    return { id: row['ID'], changed: true };
  }
  const id = newId_('b');
  const order = t.rows.reduce((m, r) => Math.max(m, Number(r['並び順']) || 0), 0) + 1;
  t.append({ 'ID': id, '業務名': name, '並び順': order, '更新日時': now_(), '更新した人': me.email });
  logHistory_(me, { businessId: id, op: '登録', text: '業務「' + name + '」を追加' });
  return { id: id, changed: true };
}

function deleteBusiness_(req, me) {
  const t = table_('biz');
  const row = findBy_(t, 'ID', req.id);
  if (!row) throw new Error('業務が見つかりません（ほかの人が消したかもしれません）');
  const lt = table_('link');
  if (!lt) {
    if (table_('tool').rows.some(r => r['業務ID'] === row['ID'])) throw new Error('ツールが残っているので消せません。先にツールを消すか、ほかの業務に移してください');
    t.remove(row);
    logHistory_(me, { businessId: row['ID'], op: '削除', text: '業務「' + row['業務名'] + '」を削除' });
    return { id: row['ID'] };
  }
  // つながりがあるとき：ツールは消さず、この業務とのつながりだけ外す（この業務にしか出ていなかったツールは、どのパネルにも出ていないツールになる）
  const mine = lt.rows.filter(r => r['業務ID'] === row['ID']);
  const ids = mine.map(r => r['ツールID']);
  const alone = ids.filter(id => !lt.rows.some(r => r['ツールID'] === id && r['業務ID'] !== row['ID']));
  mine.slice().sort((a, b) => b._row - a._row).forEach(r => lt.remove(r));
  t.remove(row);
  const toolT = table_('tool');
  const nm = id => { const r = findBy_(toolT, 'ID', id); return '「' + (r ? r['ツール名'] : id) + '」'; };
  let text = '業務「' + row['業務名'] + '」を削除';
  if (ids.length) text += '（ツール ' + ids.length + ' 件のつながりを外しました' + (alone.length ? '。どのパネルにも出ていないツールになったもの：' + alone.map(nm).join('') : '') + '）';
  if (text.length > 1900) text = text.slice(0, 1900) + '…）';
  logHistory_(me, { businessId: row['ID'], op: '削除', text: text });
  return { id: row['ID'], unlinked: ids.length, orphaned: alone };
}

/* ===================== ツール ===================== */

// allowNone：業務が無くてもよい（どのパネルにも出ていないツール。出すパネルを複数受け取る保存のとき）
function cleanTool_(raw, bizs, allowNone) {
  const t = {
    businessId: text_(raw.businessId, 40), type: text_(raw.type, 20), name: text_(raw.name, 100),
    url: text_(raw.url, 1000), source: text_(raw.source, 300).replace(/^\/+/, ''),
  };
  if (!t.name) throw new Error('ツール名を入れてください');
  if (!(allowNone && !t.businessId) && !bizs.some(b => b['ID'] === t.businessId)) throw new Error('業務を選んでください');
  if (TOOL_TYPES.indexOf(t.type) < 0) throw new Error('種類を選んでください（' + TOOL_TYPES.join('・') + '）');
  if (t.url && !/^https?:\/\//i.test(t.url)) throw new Error('開く先URL は http:// か https:// で始めてください');
  return t;
}
function cleanSpec_(raw) {
  raw = raw || {};
  return { purpose: text_(raw.purpose, 2000), data: text_(raw.data, 2000), usage: text_(raw.usage, 4000) };
}

// 出すパネル（業務ID の一覧）を確かめる：重なりは1つにまとめ、無い業務は断る。
// 0個（どのパネルにも出さない）も受け付ける（決めたこと15。PR④から）
function cleanBizIds_(list, bizRows) {
  const out = [];
  list.forEach(v => {
    const id = text_(v, 40);
    if (!bizRows.some(b => b['ID'] === id)) throw new Error('業務が見つかりません（ほかの人が消したかもしれません）。読み直してください');
    if (out.indexOf(id) < 0) out.push(id);
  });
  return out;
}
// 仕様を保存する（中身が空なら行を作らない）。変えた項目の名前を返す
function saveSpec_(toolId, spec, stamp, me) {
  const specs = table_('spec');
  const sRow = findBy_(specs, 'ツールID', toolId);
  const specChanged = SPEC_FIELDS.filter(f => (sRow ? sRow[f[1]] : '') !== spec[f[0]]).map(f => f[2]);
  if (specChanged.length) {
    const vals = { '目的': spec.purpose, '読むデータ・書くデータ': spec.data, '使い方・注意点': spec.usage, '更新日時': stamp, '更新した人': me.email };
    if (sRow) specs.update(sRow, vals); else specs.append(Object.assign({ 'ツールID': toolId }, vals));
  }
  return specChanged;
}

// req.tool { id?, businessId, businessIds?, type, name, url, source }・req.spec { purpose, data, usage }・req.reason
// req.tool.businessIds：出すパネル（レ点の付いた業務）全部。あれば、そのとおりにつながりを足す・外す（新しく足したパネルでは最後）。
//   0個なら、どのパネルにも出ていないツールになる（ツールのタブには残る）。「ツール_業務」タブが無いとき（移し替えの前）は1つだけ受け付ける
// req.tool.businessIds が無いとき（古い画面）は今までどおり businessId を1つ受け取り、
//   req.fromBusinessId（変更の窓を開いたパネル）のつながりを付け替える
function saveTool_(req, me) {
  const bizT = table_('biz'), lt = table_('link');
  const raw = Object.assign({}, req.tool || {});
  if (Array.isArray(raw.businessIds)) {
    const bids = cleanBizIds_(raw.businessIds, bizT.rows);
    if (lt) return saveToolMulti_(req, me, bids, bizT, lt);
    if (!bids.length) throw new Error('移し替え（「ツール_業務」タブ）の前なので、出すパネルを1つ選んでください');
    if (bids.length > 1) throw new Error('移し替え（「ツール_業務」タブ）の前なので、出せるパネルは1つです');
    raw.businessId = bids[0];
  }
  const tool = cleanTool_(raw, bizT.rows);
  const spec = cleanSpec_(req.spec);
  const reason = text_(req.reason, 300);
  const tools = table_('tool');
  const stamp = now_();
  let row, prevBiz = tool.businessId;
  const isNew = !(req.tool && req.tool.id);
  const changed = [];
  if (isNew && lt) {
    // つながりがあるとき：ツールタブの業務ID・並び順は空。つながりを1行足す（その業務の最後）
    row = tools.append({ 'ID': newId_('t'), '業務ID': '', '種類': tool.type, 'ツール名': tool.name, '開く先URL': tool.url, 'ソースの場所': tool.source, '並び順': '', '更新日時': stamp, '更新した人': me.email });
    lt.append({ 'ツールID': row['ID'], '業務ID': tool.businessId, '並び順': nextOrder_(lt.rows.filter(r => r['業務ID'] === tool.businessId)) });
  } else if (isNew) {
    const order = nextOrder_(tools.rows.filter(r => r['業務ID'] === tool.businessId));
    row = tools.append({ 'ID': newId_('t'), '業務ID': tool.businessId, '種類': tool.type, 'ツール名': tool.name, '開く先URL': tool.url, 'ソースの場所': tool.source, '並び順': order, '更新日時': stamp, '更新した人': me.email });
  } else {
    row = findBy_(tools, 'ID', req.tool.id);
    if (!row) throw new Error('ツールが見つかりません（ほかの人が消したかもしれません）');
    const patch = {};
    if (lt) {
      // 業務：選んだ業務にもう出ていれば、つながりはそのまま。出ていなければ、窓を開いたパネルの（無ければ一番前のパネルの）つながりを付け替える（新しい業務では最後）
      const mine = sortLinks_(linkRows_(lt, tools).filter(l => l.toolId === row['ID']), bizRank_(bizT.rows));
      if (!mine.some(l => l.businessId === tool.businessId)) {
        const from = mine.filter(l => l.businessId === String(req.fromBusinessId || ''))[0] || mine[0];
        prevBiz = from ? from.businessId : '';
        const order = nextOrder_(lt.rows.filter(r => r['業務ID'] === tool.businessId));
        if (from) lt.update(from.row, { '業務ID': tool.businessId, '並び順': order });
        else lt.append({ 'ツールID': row['ID'], '業務ID': tool.businessId, '並び順': order });
        changed.push('業務');
      }
      TOOL_FIELDS.forEach(f => { if (f[1] !== '業務ID' && row[f[1]] !== tool[f[0]]) { patch[f[1]] = tool[f[0]]; changed.push(f[2]); } });
    } else {
      prevBiz = row['業務ID'];
      TOOL_FIELDS.forEach(f => { if (row[f[1]] !== tool[f[0]]) { patch[f[1]] = tool[f[0]]; changed.push(f[2]); } });
      if (patch['業務ID']) patch['並び順'] = nextOrder_(tools.rows.filter(r => r['業務ID'] === tool.businessId));
    }
    if (changed.length) { patch['更新日時'] = stamp; patch['更新した人'] = me.email; tools.update(row, patch); }
  }
  const specChanged = saveSpec_(row['ID'], spec, stamp, me);
  const tail = reason ? '：' + reason : '';
  if (isNew) {
    logHistory_(me, { businessId: tool.businessId, toolId: row['ID'], op: '登録', text: '「' + tool.name + '」（' + tool.type + '）を登録' + tail });
  } else if (changed.length || specChanged.length) {
    const what = changed.concat(specChanged.map(s => '仕様の' + s));
    let text = '「' + tool.name + '」を変更（' + what.join('・') + '）';
    if (prevBiz !== tool.businessId) {
      const name = id => { const b = findBy_(bizT, 'ID', id); return b ? b['業務名'] : id; };
      text += prevBiz ? '。業務を「' + name(prevBiz) + '」から「' + name(tool.businessId) + '」に移動' : '。業務「' + name(tool.businessId) + '」に出す';
    }
    logHistory_(me, { businessId: tool.businessId, toolId: row['ID'], op: '変更', text: text + tail });
  }
  return { id: row['ID'], changed: isNew || changed.length > 0 || specChanged.length > 0 };
}

// 出すパネルを複数受け取ったとき（「ツール_業務」タブがあるとき）。窓を開いたパネルは使わず、レ点のとおりにする。
// 履歴：ツールの中身の変更は1行（業務は今のパネル＝businessId。レ点が無ければ一番前のパネル）。
//       パネルに足した・外したは、そのパネルの業務の履歴に1行ずつ（操作「パネルに追加」「パネルから外す」）
function saveToolMulti_(req, me, bids, bizT, lt) {
  const rank = bizRank_(bizT.rows);
  bids = bids.slice().sort((a, b) => rank[a] - rank[b]);
  const raw = Object.assign({}, req.tool, { businessId: bids.indexOf(String(req.tool.businessId || '')) >= 0 ? String(req.tool.businessId) : (bids[0] || '') });
  const tool = cleanTool_(raw, bizT.rows, true);
  const spec = cleanSpec_(req.spec);
  const reason = text_(req.reason, 300);
  const tail = reason ? '：' + reason : '';
  const tools = table_('tool');
  const stamp = now_();
  const bizName = id => { const b = findBy_(bizT, 'ID', id); return b ? b['業務名'] : id; };
  const addLink = bid => lt.append({ 'ツールID': row['ID'], '業務ID': bid, '並び順': nextOrder_(lt.rows.filter(r => r['業務ID'] === bid)) });
  const isNew = !req.tool.id;
  let row;
  if (isNew) {
    row = tools.append({ 'ID': newId_('t'), '業務ID': '', '種類': tool.type, 'ツール名': tool.name, '開く先URL': tool.url, 'ソースの場所': tool.source, '並び順': '', '更新日時': stamp, '更新した人': me.email });
    bids.forEach(addLink);
    saveSpec_(row['ID'], spec, stamp, me);
    logHistory_(me, { businessId: tool.businessId, toolId: row['ID'], op: '登録',
      text: '「' + tool.name + '」（' + tool.type + '）を登録' + (bids.length > 1 ? '（出すパネル：' + bids.map(bizName).join('・') + '）' : bids.length ? '' : '（どのパネルにも出していません）') + tail });
    return { id: row['ID'], changed: true };
  }
  row = findBy_(tools, 'ID', req.tool.id);
  if (!row) throw new Error('ツールが見つかりません（ほかの人が消したかもしれません）');
  // 中身（種類・名前・URL・ソース・仕様）
  const changed = [], patch = {};
  TOOL_FIELDS.forEach(f => { if (f[1] !== '業務ID' && row[f[1]] !== tool[f[0]]) { patch[f[1]] = tool[f[0]]; changed.push(f[2]); } });
  if (changed.length) { patch['更新日時'] = stamp; patch['更新した人'] = me.email; tools.update(row, patch); }
  const specChanged = saveSpec_(row['ID'], spec, stamp, me);
  // つながり：レ点が付いて今は出ていないパネルに足し（最後）、レ点が外れたパネルのつながりを消す（ツールは残る）
  const mine = sortLinks_(linkRows_(lt, tools).filter(l => l.toolId === row['ID']), rank);
  const now = mine.map(l => l.businessId);
  const added = bids.filter(b => now.indexOf(b) < 0);
  const removed = mine.filter(l => bids.indexOf(l.businessId) < 0);
  added.forEach(addLink);
  removed.map(l => l.row).sort((a, b) => b._row - a._row).forEach(r => lt.remove(r));
  if (changed.length || specChanged.length) {
    const what = changed.concat(specChanged.map(s => '仕様の' + s));
    logHistory_(me, { businessId: tool.businessId, toolId: row['ID'], op: '変更', text: '「' + tool.name + '」を変更（' + what.join('・') + '）' + tail });
  }
  added.forEach(b => logHistory_(me, { businessId: b, toolId: row['ID'], op: 'パネルに追加', text: '「' + tool.name + '」を ' + bizName(b) + ' に追加' + tail }));
  removed.map(l => l.businessId).filter((b, i, a) => a.indexOf(b) === i)
    .forEach(b => logHistory_(me, { businessId: b, toolId: row['ID'], op: 'パネルから外す', text: '「' + tool.name + '」を ' + bizName(b) + ' から外す' + tail }));
  return { id: row['ID'], changed: changed.length > 0 || specChanged.length > 0 || added.length > 0 || removed.length > 0, added: added, removed: removed.map(l => l.businessId) };
}

// 同じ URL のツールがもうあるとき：そのツールを req.businessId のパネルにも出す（そのパネルの最後）。履歴はそのパネルに1行
function linkTool_(req, me) {
  const lt = table_('link');
  if (!lt) throw new Error('移し替え（「ツール_業務」タブ）の前なので、1つのツールを2つのパネルに出せません');
  const bizT = table_('biz'), tools = table_('tool');
  const row = findBy_(tools, 'ID', req.toolId);
  if (!row) throw new Error('ツールが見つかりません（ほかの人が消したかもしれません）');
  const biz = findBy_(bizT, 'ID', req.businessId);
  if (!biz) throw new Error('業務が見つかりません（ほかの人が消したかもしれません）');
  if (lt.rows.some(r => r['ツールID'] === row['ID'] && r['業務ID'] === biz['ID'])) return { id: row['ID'], changed: false };
  lt.append({ 'ツールID': row['ID'], '業務ID': biz['ID'], '並び順': nextOrder_(lt.rows.filter(r => r['業務ID'] === biz['ID'])) });
  logHistory_(me, { businessId: biz['ID'], toolId: row['ID'], op: 'パネルに追加', text: '「' + row['ツール名'] + '」を ' + biz['業務名'] + ' に追加' });
  return { id: row['ID'], changed: true };
}

// ツール一覧の ✓ の付け外しを、まとめて1回で保存する。
// req.changes：[{ toolId, businessId, on }]（on＝true は出す・false は外す）。同じマスが2回あれば後のほう。
// 出す：まだ出ていなければ、そのパネルの最後に入れる。外す：つながりを消す（ツールは残る。0個になってもよい）。
// 履歴は、実際に変わったマスごとに、そのパネルの業務に1行（「パネルに追加」「パネルから外す」）。
// 無いツール・無い業務が入っていたら、何も書かずに断る（ほかの人が消した）
function setLinks_(req, me) {
  const lt = table_('link');
  if (!lt) throw new Error('移し替え（「ツール_業務」タブ）の前なので、一覧からは付け外しできません');
  if (!Array.isArray(req.changes) || !req.changes.length) throw new Error('付け外しが送られてきませんでした');
  if (req.changes.length > 2000) throw new Error('一度に送れる付け外しは 2000 マスまでです');
  const bizT = table_('biz'), tools = table_('tool');
  const want = {}, keys = [];
  req.changes.forEach(c => {
    const tid = text_(c && c.toolId, 40), bid = text_(c && c.businessId, 40);
    if (!findBy_(tools, 'ID', tid) || !findBy_(bizT, 'ID', bid)) throw new Error('ほかの人がツールか業務を消したので読み直します');
    const k = tid + '|' + bid;
    if (!(k in want)) keys.push(k);
    want[k] = !!c.on;
  });
  const out = { added: 0, removed: 0 };
  keys.forEach(k => {
    const [tid, bid] = k.split('|');
    const mine = lt.rows.filter(r => r['ツールID'] === tid && r['業務ID'] === bid);
    const name = findBy_(tools, 'ID', tid)['ツール名'], bname = findBy_(bizT, 'ID', bid)['業務名'];
    if (want[k] && !mine.length) {
      lt.append({ 'ツールID': tid, '業務ID': bid, '並び順': nextOrder_(lt.rows.filter(r => r['業務ID'] === bid)) });
      logHistory_(me, { businessId: bid, toolId: tid, op: 'パネルに追加', text: '「' + name + '」を ' + bname + ' に追加' });
      out.added++;
    } else if (!want[k] && mine.length) {
      mine.slice().sort((a, b) => b._row - a._row).forEach(r => lt.remove(r));
      logHistory_(me, { businessId: bid, toolId: tid, op: 'パネルから外す', text: '「' + name + '」を ' + bname + ' から外す' });
      out.removed++;
    }
  });
  return out;
}

function deleteTool_(req, me) {
  const tools = table_('tool');
  const row = findBy_(tools, 'ID', req.id);
  if (!row) throw new Error('ツールが見つかりません（ほかの人が消したかもしれません）');
  const reason = text_(req.reason, 300);
  const specs = table_('spec');
  const sRow = findBy_(specs, 'ツールID', row['ID']);
  if (sRow) specs.remove(sRow);
  // つながりがあるときは、出ている全部のパネルから外す。履歴は出ていたパネルごとに1行（どのパネルにも出ていなければ業務なしで1行）
  const lt = table_('link');
  let bizIds = [row['業務ID']];
  if (lt) {
    const mine = sortLinks_(linkRows_(lt, tools).filter(l => l.toolId === row['ID']), bizRank_(table_('biz').rows));
    bizIds = mine.map(l => l.businessId).filter((id, i, a) => a.indexOf(id) === i);
    if (!bizIds.length) bizIds = [''];
    mine.map(l => l.row).sort((a, b) => b._row - a._row).forEach(r => lt.remove(r));
  }
  tools.remove(row);
  const where = row['開く先URL'] || row['ソースの場所'];
  bizIds.forEach(bid => logHistory_(me, { businessId: bid, toolId: row['ID'], op: '削除',
    text: '「' + row['ツール名'] + '」（' + row['種類'] + (where ? '・' + where : '') + '）を削除' + (reason ? '：' + reason : '') }));
  return { id: row['ID'] };
}

/* ===================== 並べ替え ===================== */

// req.kind：'biz'（業務の並び）か 'tool'（req.businessId の業務の中のツールの並び）
// req.ids：並べたい順の ID（全部）。「並び順」を 1,2,3… で書き直す。
// 履歴は残さず、「更新日時」「更新した人」も変えない（カードの「最終更新」が並べ替えで変わらないように）。
// シートの ID と合わないとき（ほかの人が足した・消した・移した）は何も書かない
function reorder_(req, me) {
  const ids = Array.isArray(req.ids) ? req.ids.map(v => String(v)) : null;
  if (!ids || !ids.length) throw new Error('並び順が送られてきませんでした');
  let t, rows, idCol = 'ID';
  if (req.kind === 'biz') {
    t = table_('biz');
    rows = t.rows.filter(r => r['ID'] !== '');
  } else if (req.kind === 'tool') {
    const bid = String(req.businessId || '');
    if (!findBy_(table_('biz'), 'ID', bid)) throw new Error('ほかの人が変えたので読み直します');
    // つながりがあるときは「ツール_業務」タブのその業務の行（ID はツールID）の並び順を書き直す
    const lt = table_('link');
    if (lt) {
      t = lt; idCol = 'ツールID';
      rows = lt.rows.filter(r => r['ツールID'] !== '' && r['業務ID'] === bid);
    } else {
      t = table_('tool');
      rows = t.rows.filter(r => r['ID'] !== '' && r['業務ID'] === bid);
    }
  } else {
    throw new Error('並べ替えるものが分かりません');
  }
  const byId = {};
  rows.forEach(r => { byId[r[idCol]] = r; });
  const uniq = {};
  ids.forEach(id => { uniq[id] = true; });
  if (ids.length !== rows.length || Object.keys(uniq).length !== ids.length || ids.some(id => !byId[id])) {
    throw new Error('ほかの人が変えたので読み直します');
  }
  let changed = 0;
  ids.forEach((id, i) => {
    const row = byId[id];
    if (row['並び順'] !== String(i + 1)) { t.update(row, { '並び順': i + 1 }); changed++; }
  });
  return { changed: changed };
}

/* ===================== 履歴（手で書く・直す） ===================== */

function addManualHistory_(req, me) {
  const text = text_(req.text, 2000);
  if (!text) throw new Error('内容を入れてください');
  if (!findBy_(table_('biz'), 'ID', req.businessId)) throw new Error('業務が見つかりません');
  const toolId = String(req.toolId || '');
  if (toolId && !findBy_(table_('tool'), 'ID', toolId)) throw new Error('ツールが見つかりません');
  const id = newId_('h');
  table_('hist').append({ 'ID': id, '日時': text_(req.at, 20) || now_(), '業務ID': req.businessId, 'ツールID': toolId, '出どころ': '手入力', '操作': text_(req.op, 20) || 'メモ', '内容': text, '人': me.email });
  return { id: id };
}

// 内容を書き換える。自動で書いた行は「自動で書いた内容」をそのまま残す
function editHistory_(req, me) {
  const t = table_('hist');
  const row = findBy_(t, 'ID', req.id);
  if (!row) throw new Error('履歴が見つかりません');
  const text = text_(req.text, 2000);
  if (!text) throw new Error('内容を入れてください（行を見えなくするときは「隠す」を使ってください）');
  if (row['内容'] === text) return { id: row['ID'], changed: false };
  const patch = { '内容': text, '手修正した人': me.email, '手修正日時': now_() };
  // 手で直す前の行（古い形式など）で「自動で書いた内容」が空なら、直す前の文章を残しておく
  if (row['出どころ'] !== '手入力' && !row['自動で書いた内容']) patch['自動で書いた内容'] = row['内容'];
  t.update(row, patch);
  return { id: row['ID'], changed: true };
}

function revertHistory_(req, me) {
  const t = table_('hist');
  const row = findBy_(t, 'ID', req.id);
  if (!row) throw new Error('履歴が見つかりません');
  if (!row['自動で書いた内容']) throw new Error('自動で書いた内容がないので、元に戻せません');
  t.update(row, { '内容': row['自動で書いた内容'], '手修正した人': '', '手修正日時': '' });
  return { id: row['ID'] };
}

function hideHistory_(req, me) {
  const t = table_('hist');
  const row = findBy_(t, 'ID', req.id);
  if (!row) throw new Error('履歴が見つかりません');
  t.update(row, { '非表示': req.hidden ? '隠す' : '' });
  return { id: row['ID'], hidden: !!req.hidden };
}

/* ===================== メモ ===================== */

function saveMemo_(req, me) {
  const text = text_(req.text, 4000);
  if (!text) throw new Error('メモを入れてください');
  const t = table_('memo');
  if (req.id) {
    const row = findBy_(t, 'ID', req.id);
    if (!row) throw new Error('メモが見つかりません（ほかの人が消したかもしれません）');
    t.update(row, { '内容': text, '更新日時': now_() });
    return { id: row['ID'] };
  }
  if (!findBy_(table_('biz'), 'ID', req.businessId)) throw new Error('業務が見つかりません');
  const id = newId_('m');
  const stamp = now_();
  t.append({ 'ID': id, '業務ID': req.businessId, '内容': text, '書いた人': me.email, '書いた日時': stamp, '更新日時': stamp });
  return { id: id };
}

function deleteMemo_(req, me) {
  const t = table_('memo');
  const row = findBy_(t, 'ID', req.id);
  if (!row) throw new Error('メモが見つかりません');
  t.remove(row);
  return { id: row['ID'] };
}

/* ===================== GitHub の履歴の取り込み（毎朝） ===================== */

// ツールの「ソースの場所」のファイルに入ったコミットを、履歴タブへ1件1行で足す（同じコミット×ツールは1回だけ）。
// どれか1つでも読めなかったときは「GitHub取込済み」を進めない（次の回にもう一度読む。重なった分は足さない）
function importGitHubCommits() {
  const conf = config_();
  if (!conf.repo) throw new Error('「設定」タブに「GitHubリポジトリ」がありません');
  const started = new Date();
  const since = conf.imported ? new Date(conf.imported.replace(' ', 'T') + ':00+09:00') : new Date(started.getTime() - GITHUB_FIRST_DAYS * 864e5);
  if (isNaN(since.getTime())) throw new Error('「GitHub取込済み」の日時が読めません：' + conf.imported);
  const toolT = table_('tool'), lt = table_('link');
  const tools = toolT.rows.filter(r => r['ソースの場所']);
  // 履歴の業務ID：つながりがあるときは一番前のパネル（どこにも出ていなければ空）。履歴はツールIDで、出ている全部のパネルに出る
  const firstBiz = {};
  if (lt) sortLinks_(linkRows_(lt, toolT), bizRank_(table_('biz').rows)).forEach(l => { if (!(l.toolId in firstBiz)) firstBiz[l.toolId] = l.businessId; });
  const bizOf = tool => lt ? (firstBiz[tool['ID']] || '') : tool['業務ID'];
  const hist = table_('hist');
  const seen = {};
  hist.rows.forEach(r => { if (r['コミット']) seen[r['コミット'] + '|' + r['ツールID']] = true; });
  const found = [];
  const errors = [];
  tools.forEach(tool => {
    try {
      fetchCommits_(conf.repo, conf.branch, tool['ソースの場所'], since).forEach(c => {
        if (seen[c.sha + '|' + tool['ID']]) return;
        seen[c.sha + '|' + tool['ID']] = true;
        found.push(Object.assign({ tool: tool }, parseCommit_(c)));
      });
    } catch (err) {
      errors.push(tool['ソースの場所'] + '：' + (err && err.message || err));
    }
  });
  found.sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0).forEach(f => {
    hist.append({
      'ID': newId_('h'), '日時': f.at, '業務ID': bizOf(f.tool), 'ツールID': f.tool['ID'], '出どころ': 'GitHub', '操作': '変更',
      '内容': f.text, '人': f.by, 'PR番号': f.pr, 'コミット': f.sha, '自動で書いた内容': f.text,
    });
  });
  if (!errors.length) {
    const stamp = Utilities.formatDate(started, TZ, 'yyyy-MM-dd HH:mm');
    const row = conf.table.rows.filter(r => r['項目'] === 'GitHub取込済み')[0];
    if (row) conf.table.update(row, { '値': stamp });
    else conf.table.append({ '項目': 'GitHub取込済み', '値': stamp, '説明': '最後に GitHub から履歴を取り込んだ日時。GAS が書く' });
  }
  console.log('GitHub から ' + found.length + ' 件取り込みました' + (errors.length ? '。読めなかったファイル：' + errors.join(' ／ ') : ''));
  return { added: found.length, errors: errors };
}

// branch：読むブランチ（sha= に付ける。付けないと GitHub はデフォルトのブランチを読む）
function fetchCommits_(repo, branch, filePath, since) {
  const token = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  const headers = { Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  const out = [];
  for (let page = 1; page <= 5; page++) {
    const url = 'https://api.github.com/repos/' + repo + '/commits?sha=' + encodeURIComponent(branch) + '&path=' + encodeURIComponent(filePath) +
      '&since=' + encodeURIComponent(since.toISOString()) + '&per_page=100&page=' + page;
    const res = UrlFetchApp.fetch(url, { headers: headers, muteHttpExceptions: true });
    const code = res.getResponseCode();
    if (code !== 200) throw new Error('GitHub が ' + code + ' を返しました');
    const list = JSON.parse(res.getContentText());
    list.forEach(c => out.push(c));
    if (list.length < 100) break;
  }
  return out;
}

// 1行目「在庫検証ダッシュボード：〜 (#594)」→ 内容「在庫検証ダッシュボード：〜」・PR番号 594
function parseCommit_(c) {
  const first = String((c.commit && c.commit.message) || '').split('\n')[0].trim();
  const m = first.match(/\s*\(#(\d+)\)\s*$/);
  const when = new Date((c.commit && c.commit.committer && c.commit.committer.date) || (c.commit && c.commit.author && c.commit.author.date));
  return {
    sha: String(c.sha || ''),
    text: m ? first.slice(0, m.index).trim() : first,
    pr: m ? m[1] : '',
    by: (c.author && c.author.login) || (c.commit && c.commit.author && c.commit.author.name) || '',
    at: Utilities.formatDate(when, TZ, 'yyyy-MM-dd HH:mm'),
  };
}

/* ===================== つながりの移し替え（エディタで1回だけ実行する） ===================== */

// ツールタブの「業務ID」「並び順」から、「ツール_業務」タブに書く行を作る（1つのツールに1行）
// stops：移し替えを止める理由（同じ ID のツールが2行ある・ID が空）
// issues：気になる点（写さない行・並び順が数でない・同じ業務の中で並び順が重なる）。写すかどうかは書いてあるとおり
function toolLinksPlan_() {
  const bizT = table_('biz'), toolT = table_('tool');
  const bizName = {};
  bizT.rows.forEach(r => { bizName[r['ID']] = r['業務名']; });
  const rank = bizRank_(bizT.rows);
  const stops = [], issues = [], seen = {}, plan = [];
  toolT.rows.forEach(r => {
    const id = r['ID'], label = '「' + r['ツール名'] + '」（' + (id || r._row + '行目') + '）';
    if (!id) { stops.push('ツールタブの ' + r._row + ' 行目：ID が空です'); return; }
    if (seen[id]) { stops.push('ツールタブに ID「' + id + '」が2行あります（' + seen[id] + ' 行目と ' + r._row + ' 行目）'); return; }
    seen[id] = r._row;
    if (!r['業務ID']) { issues.push(label + '：業務ID が空なので写しません（どのパネルにも出ていないツールになります。今の画面にも出ていません）'); return; }
    if (!(r['業務ID'] in rank)) { issues.push(label + '：業務「' + r['業務ID'] + '」が業務タブに無いので写しません（どのパネルにも出ていないツールになります。今の画面にも出ていません）'); return; }
    const n = r['並び順'] === '' || isNaN(Number(r['並び順'])) ? null : Number(r['並び順']);
    if (n === null) issues.push(label + '：並び順「' + r['並び順'] + '」が数ではありません（そのまま写します。その業務の最後に出ます）');
    plan.push({ toolId: id, businessId: r['業務ID'], order: n === null ? r['並び順'] : n, name: r['ツール名'], bizName: bizName[r['業務ID']] });
  });
  const sorted = sortLinks_(plan, rank);
  const dup = {};
  sorted.forEach(p => { const k = p.businessId + '|' + p.order; (dup[k] = dup[k] || []).push(p); });
  Object.keys(dup).forEach(k => { if (dup[k].length > 1) issues.push('業務「' + dup[k][0].bizName + '」で並び順 ' + dup[k][0].order + ' が重なっています：' + dup[k].map(p => '「' + p.name + '」').join('') + '（そのまま写します。今と同じ並びで出ます）'); });
  return { rows: sorted, stops: stops, issues: issues, toolCount: toolT.rows.length };
}

function logPlan_(p) {
  console.log('書く予定の行：' + p.rows.length + ' 行（ツールタブのツール ' + p.toolCount + ' 件）');
  p.rows.forEach((r, i) => console.log((i + 1) + '. ' + r.toolId + ' ／ ' + r.bizName + '（' + r.businessId + '）／ 並び順 ' + r.order + ' ／ ' + r.name));
  console.log('気になる点：' + (p.issues.length ? p.issues.length + ' 件' : 'なし'));
  p.issues.forEach(s => console.log('・' + s));
  if (p.stops.length) {
    console.log('移し替えを止める理由：' + p.stops.length + ' 件（ツールタブを直してから、もう一度実行してください）');
    p.stops.forEach(s => console.log('・' + s));
  }
}

// 移し替えの下見：何も書かない。書く予定の行と気になる点をログに出す
function toolLinksDryRun() {
  if (table_('link')) {
    console.log('「' + SHEETS.link.name + '」タブはもうあります。移し替えは済んでいるので、何もしません');
    return { status: 'exists' };
  }
  const p = toolLinksPlan_();
  console.log('【下見】何も書いていません');
  logPlan_(p);
  return { status: p.stops.length ? 'stopped' : 'ok', rows: p.rows.map(r => [r.toolId, r.businessId, r.order]), issues: p.issues, stops: p.stops };
}

// 移し替え：控えのタブ（ツール・履歴）を作る → 「ツール_業務」タブを作る → ツール1件につき1行を写す。
// 「ツール_業務」タブがもうあるとき・止める理由があるときは、何も書かずに止める
function toolLinksMigrate() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000); // 画面からの保存と重ならないように
  try {
    const ss = SpreadsheetApp.openById(INFO_SS_ID);
    if (ss.getSheetByName(SHEETS.link.name)) {
      console.log('「' + SHEETS.link.name + '」タブはもうあります。何もしません');
      return { status: 'exists' };
    }
    const p = toolLinksPlan_();
    if (p.stops.length) {
      console.log('【止めました】何も書いていません');
      logPlan_(p);
      return { status: 'stopped', stops: p.stops };
    }
    const backups = backupSheets_(ss, ['tool', 'hist']);
    const sh = ss.insertSheet(SHEETS.link.name);
    const values = [SHEETS.link.cols].concat(p.rows.map(r => [r.toolId, r.businessId, r.order]));
    sh.getRange(1, 1, values.length, SHEETS.link.cols.length).setValues(values);
    SpreadsheetApp.flush();
    const written = table_('link').rows.length;
    console.log('【移し替えました】控えのタブ：' + backups.join('・'));
    logPlan_(p);
    console.log('「' + SHEETS.link.name + '」タブの行：' + written + ' 行' + (written === p.rows.length ? '（予定どおり）' : '（予定の ' + p.rows.length + ' 行と合いません。確かめてください）'));
    return { status: 'ok', written: written, backups: backups, issues: p.issues };
  } finally {
    lock.releaseLock();
  }
}

// タブの控えを作る（名前：控え_ツール_20261208_1530）。同じ名前があれば止める
function backupSheets_(ss, keys) {
  const stamp = Utilities.formatDate(new Date(), TZ, 'yyyyMMdd_HHmm');
  return keys.map(k => {
    const name = '控え_' + SHEETS[k].name + '_' + stamp;
    if (ss.getSheetByName(name)) throw new Error('「' + name + '」タブがもうあります。1分待ってから実行してください');
    const src = ss.getSheetByName(SHEETS[k].name);
    if (!src) throw new Error('「' + SHEETS[k].name + '」タブが見つかりません');
    src.copyTo(ss).setName(name);
    return name;
  });
}

/* ===================== 同じツールをまとめる（エディタで実行する） ===================== */

// まとめる組：[残す方のツールID, 消す方のツールID]（開く先 URL が完全に同じ組。決めたこと2）
const TOOL_MERGES = [
  ['t14', 't012629c071'],         // 拠点シフト表 ← 拠点シフト
  ['t06', 'tca32d6127a'],         // 日々の過不足確認シート
  ['t01', 't83686f181a'],         // 収穫状況ダッシュボード Plus ← 🍄 収穫状況ダッシュボード
  ['tb5c8f6a10a', 't0a8a40e820'], // 出荷・販売予実管理
  ['t62d505c25f', 'teed9f4657c'], // 販売予実抽出シート
  ['t905d5b0f1c', 't0e2ec78eb5'], // 菌床_発芽進捗_拠点別・号機別
  ['t27d8ff8692', 'tf652676eca'], // ファーム温度集計表
];

// 組ごとに何をするかを決める（何も書かない）。
// 組の status：'ok'（まとめる）・'done'（消す方がもう無い＝まとめ済み）・'stop'（止める理由あり）
// stops：全体を止める理由（「ツール_業務」タブが無い）
function toolMergePlan_(ctx) {
  const lt = ctx.lt;
  if (!lt) return { stops: ['「' + SHEETS.link.name + '」タブがありません（先に toolLinksMigrate で移し替えてください）'], pairs: [] };
  const rank = bizRank_(ctx.bizT.rows);
  const bizName = id => { const b = findBy_(ctx.bizT, 'ID', id); return b ? b['業務名'] : id; };
  const pairs = TOOL_MERGES.map((m, i) => {
    const p = { no: i + 1, keep: m[0], drop: m[1], status: 'ok', stops: [], rewrite: [], remove: [], hist: [], specMove: null, logBiz: [] };
    const keepRow = findBy_(ctx.toolT, 'ID', p.keep), dropRow = findBy_(ctx.toolT, 'ID', p.drop);
    p.keepRow = keepRow; p.dropRow = dropRow;
    p.keepName = keepRow ? keepRow['ツール名'] : p.keep;
    p.dropName = dropRow ? dropRow['ツール名'] : p.drop;
    if (!keepRow) { p.status = 'stop'; p.stops.push('残す方のツール（' + p.keep + '）がツールタブにありません'); return p; }
    if (!dropRow) { p.status = 'done'; return p; }
    const u1 = String(keepRow['開く先URL']).trim(), u2 = String(dropRow['開く先URL']).trim();
    if (!u1 || u1 !== u2) p.stops.push('開く先 URL が完全には一致しません（残す方：' + (u1 || '空') + ' ／ 消す方：' + (u2 || '空') + '）');
    const keepSpec = findBy_(ctx.specT, 'ツールID', p.keep), dropSpec = findBy_(ctx.specT, 'ツールID', p.drop);
    if (keepSpec && dropSpec) p.stops.push('仕様が両方にあります（どちらを残すか決めて、片方の仕様の行を消してから実行してください）');
    else if (dropSpec) p.specMove = dropSpec;
    // つながり：消す方の行のツールID を残す方に書き換える（並び順はそのまま）。残す方がもうその業務に出ていれば、消す方の行は消すだけ
    const keepBiz = lt.rows.filter(r => r['ツールID'] === p.keep).map(r => r['業務ID']);
    sortLinks_(linkRows_(lt, ctx.toolT).filter(l => l.toolId === p.drop), rank).forEach(l => {
      if (keepBiz.indexOf(l.businessId) >= 0 || p.rewrite.some(x => x.businessId === l.businessId)) p.remove.push(l);
      else p.rewrite.push(l);
    });
    p.logBiz = p.rewrite.concat(p.remove).map(l => l.businessId).filter((b, k, a) => a.indexOf(b) === k);
    p.hist = ctx.histT.rows.filter(r => r['ツールID'] === p.drop);
    p.bizName = bizName;
    if (p.stops.length) p.status = 'stop';
    return p;
  });
  return { stops: [], pairs: pairs };
}

function mergeCtx_() {
  return { lt: table_('link'), bizT: table_('biz'), toolT: table_('tool'), specT: table_('spec'), histT: table_('hist') };
}

function logMergePlan_(plan) {
  plan.stops.forEach(s => console.log('止める理由：' + s));
  plan.pairs.forEach(p => {
    const head = '組' + p.no + '：「' + p.dropName + '」（' + p.drop + '）→「' + p.keepName + '」（' + p.keep + '）';
    if (p.status === 'done') { console.log(head + '：済み（消す方はもうありません）'); return; }
    console.log(head + (p.status === 'stop' ? '：止める' : ''));
    p.stops.forEach(s => console.log('  止める理由：' + s));
    if (p.status === 'stop') return;
    p.rewrite.forEach(l => console.log('  つながり：' + p.bizName(l.businessId) + '（' + l.businessId + '）の行のツールID を ' + p.keep + ' に書き換え（並び順 ' + l.order + ' のまま）'));
    p.remove.forEach(l => console.log('  つながり：' + p.bizName(l.businessId) + '（' + l.businessId + '）の行を消す（残す方がもう出ている）'));
    if (!p.rewrite.length && !p.remove.length) console.log('  つながり：なし（消す方はどのパネルにも出ていません）');
    console.log('  履歴の付け替え：' + p.hist.length + ' 件');
    console.log('  仕様：' + (p.specMove ? '消す方の仕様を残す方へ移す' : '移すものなし'));
    console.log('  まとめた記録：' + (p.logBiz.length ? p.logBiz.map(p.bizName).join('・') + ' の履歴に1行' : '業務なしで1行'));
  });
  const n = s => plan.pairs.filter(p => p.status === s).length;
  console.log('まとめる組：' + n('ok') + ' ／ 済み：' + n('done') + ' ／ 止める：' + n('stop'));
}

// まとめる下見：何も書かない。組ごとに、書き換えるつながりの行・付け替える履歴の件数・止める理由・済みかどうかをログに出す
function toolMergeDryRun() {
  const plan = toolMergePlan_(mergeCtx_());
  console.log('【下見】何も書いていません');
  logMergePlan_(plan);
  return summarizeMerge_(plan);
}

function summarizeMerge_(plan) {
  const stopped = plan.stops.length > 0 || plan.pairs.some(p => p.status === 'stop');
  return {
    status: stopped ? 'stopped' : plan.pairs.every(p => p.status === 'done') ? 'done' : 'ok',
    stops: plan.stops.concat(...plan.pairs.map(p => p.stops.map(s => '組' + p.no + '：' + s))),
    pairs: plan.pairs.map(p => ({ keep: p.keep, drop: p.drop, status: p.status, rewrite: p.rewrite.map(l => l.businessId), remove: p.remove.map(l => l.businessId), hist: p.hist.length, specMove: !!p.specMove })),
  };
}

// まとめる：止める理由が1つでもあれば、何も書かずに止める。全部済みなら何もしない。
// 書く前に「ツール」「ツール_業務」「履歴」の控えのタブを作る。画面からの保存と重ならないように鍵をかける
function toolMergeRun() {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ctx = mergeCtx_();
    const plan = toolMergePlan_(ctx);
    const sum = summarizeMerge_(plan);
    if (sum.status === 'stopped') { console.log('【止めました】何も書いていません'); logMergePlan_(plan); return sum; }
    if (sum.status === 'done') { console.log('全部の組がまとめ済みです。何もしません'); logMergePlan_(plan); return sum; }
    const backups = backupSheets_(SpreadsheetApp.openById(INFO_SS_ID), ['tool', 'link', 'hist']);
    let who = 'toolMergeRun';
    try { who = Session.getEffectiveUser().getEmail() || who; } catch (err) { /* 分からないときは関数名 */ }
    const me = { email: who };
    plan.pairs.filter(p => p.status === 'ok').forEach(p => {
      p.rewrite.forEach(l => ctx.lt.update(l.row, { 'ツールID': p.keep }));
      p.remove.forEach(l => ctx.lt.remove(l.row));
      p.hist.forEach(r => ctx.histT.update(r, { 'ツールID': p.keep }));
      if (p.specMove) ctx.specT.update(p.specMove, { 'ツールID': p.keep });
      ctx.toolT.remove(p.dropRow);
      // まとめた記録：消す方が出ていた業務の履歴に1行（業務の行として書く。ツールID を付けると、残す方が出ている全部のパネルに出てしまうため）
      (p.logBiz.length ? p.logBiz : ['']).forEach(bid => {
        const text = '「' + p.dropName + '」を「' + p.keepName + '」にまとめました';
        ctx.histT.append({ 'ID': newId_('h'), '日時': now_(), '業務ID': bid, 'ツールID': '', '出どころ': '画面', '操作': 'まとめる', '内容': text, '人': me.email, '自動で書いた内容': text });
      });
    });
    SpreadsheetApp.flush();
    console.log('【まとめました】控えのタブ：' + backups.join('・'));
    logMergePlan_(plan);
    return Object.assign(sum, { backups: backups });
  } finally {
    lock.releaseLock();
  }
}

/* ===================== 初めの準備 ===================== */

// 見出しの確認（足りない列があればエラー。「ツール_業務」タブは無くてもよい）・毎朝5時の取り込みの登録・初回の取り込み
function setup() {
  Object.keys(SHEETS).forEach(k => table_(k));
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'importGitHubCommits').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('importGitHubCommits').timeBased().everyDays(1).atHour(5).inTimezone(TZ).create();
  importGitHubCommits();
}
