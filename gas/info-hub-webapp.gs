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
function table_(key) {
  const def = SHEETS[key];
  const sh = SpreadsheetApp.openById(INFO_SS_ID).getSheetByName(def.name);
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

/* ===================== 読み込み ===================== */

function load_(me) {
  const conf = config_();
  const bizs = table_('biz').rows, tools = table_('tool').rows, specs = table_('spec').rows, hist = table_('hist').rows, memos = table_('memo').rows;
  const num = v => (v === '' || isNaN(Number(v))) ? 9999 : Number(v);
  return {
    me: { email: me.email, canEdit: me.canEdit, canReorder: me.canEdit }, // canReorder：この版の GAS は並べ替え（reorder）ができる印
    repo: conf.repo,
    githubImported: conf.imported,
    toolTypes: TOOL_TYPES,
    businesses: bizs.map(r => ({ id: r['ID'], name: r['業務名'], order: num(r['並び順']), updatedAt: r['更新日時'], updatedBy: r['更新した人'] }))
      .sort((a, b) => a.order - b.order),
    tools: tools.map(r => ({ id: r['ID'], businessId: r['業務ID'], type: r['種類'], name: r['ツール名'], url: r['開く先URL'], source: r['ソースの場所'], order: num(r['並び順']), updatedAt: r['更新日時'], updatedBy: r['更新した人'] }))
      .sort((a, b) => a.order - b.order),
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
  if (table_('tool').rows.some(r => r['業務ID'] === row['ID'])) throw new Error('ツールが残っているので消せません。先にツールを消すか、ほかの業務に移してください');
  t.remove(row);
  logHistory_(me, { businessId: row['ID'], op: '削除', text: '業務「' + row['業務名'] + '」を削除' });
  return { id: row['ID'] };
}

/* ===================== ツール ===================== */

function cleanTool_(raw, bizs) {
  const t = {
    businessId: text_(raw.businessId, 40), type: text_(raw.type, 20), name: text_(raw.name, 100),
    url: text_(raw.url, 1000), source: text_(raw.source, 300).replace(/^\/+/, ''),
  };
  if (!t.name) throw new Error('ツール名を入れてください');
  if (!bizs.some(b => b['ID'] === t.businessId)) throw new Error('業務を選んでください');
  if (TOOL_TYPES.indexOf(t.type) < 0) throw new Error('種類を選んでください（' + TOOL_TYPES.join('・') + '）');
  if (t.url && !/^https?:\/\//i.test(t.url)) throw new Error('開く先URL は http:// か https:// で始めてください');
  return t;
}
function cleanSpec_(raw) {
  raw = raw || {};
  return { purpose: text_(raw.purpose, 2000), data: text_(raw.data, 2000), usage: text_(raw.usage, 4000) };
}

// req.tool { id?, businessId, type, name, url, source }・req.spec { purpose, data, usage }・req.reason
function saveTool_(req, me) {
  const bizT = table_('biz');
  const tool = cleanTool_(req.tool || {}, bizT.rows);
  const spec = cleanSpec_(req.spec);
  const reason = text_(req.reason, 300);
  const tools = table_('tool'), specs = table_('spec');
  const stamp = now_();
  let row, prevBiz = tool.businessId;
  const isNew = !(req.tool && req.tool.id);
  const changed = [];
  if (isNew) {
    const order = tools.rows.filter(r => r['業務ID'] === tool.businessId).reduce((m, r) => Math.max(m, Number(r['並び順']) || 0), 0) + 1;
    row = tools.append({ 'ID': newId_('t'), '業務ID': tool.businessId, '種類': tool.type, 'ツール名': tool.name, '開く先URL': tool.url, 'ソースの場所': tool.source, '並び順': order, '更新日時': stamp, '更新した人': me.email });
  } else {
    row = findBy_(tools, 'ID', req.tool.id);
    if (!row) throw new Error('ツールが見つかりません（ほかの人が消したかもしれません）');
    prevBiz = row['業務ID'];
    const patch = {};
    TOOL_FIELDS.forEach(f => { if (row[f[1]] !== tool[f[0]]) { patch[f[1]] = tool[f[0]]; changed.push(f[2]); } });
    if (patch['業務ID']) patch['並び順'] = tools.rows.filter(r => r['業務ID'] === tool.businessId).reduce((m, r) => Math.max(m, Number(r['並び順']) || 0), 0) + 1;
    if (changed.length) { patch['更新日時'] = stamp; patch['更新した人'] = me.email; tools.update(row, patch); }
  }
  // 仕様（中身が空なら行を作らない）
  const sRow = findBy_(specs, 'ツールID', row['ID']);
  const specChanged = SPEC_FIELDS.filter(f => (sRow ? sRow[f[1]] : '') !== spec[f[0]]).map(f => f[2]);
  if (specChanged.length) {
    const vals = { '目的': spec.purpose, '読むデータ・書くデータ': spec.data, '使い方・注意点': spec.usage, '更新日時': stamp, '更新した人': me.email };
    if (sRow) specs.update(sRow, vals); else specs.append(Object.assign({ 'ツールID': row['ID'] }, vals));
  }
  const tail = reason ? '：' + reason : '';
  if (isNew) {
    logHistory_(me, { businessId: tool.businessId, toolId: row['ID'], op: '登録', text: '「' + tool.name + '」（' + tool.type + '）を登録' + tail });
  } else if (changed.length || specChanged.length) {
    const what = changed.concat(specChanged.map(s => '仕様の' + s));
    let text = '「' + tool.name + '」を変更（' + what.join('・') + '）';
    if (prevBiz !== tool.businessId) {
      const name = id => { const b = findBy_(bizT, 'ID', id); return b ? b['業務名'] : id; };
      text += '。業務を「' + name(prevBiz) + '」から「' + name(tool.businessId) + '」に移動';
    }
    logHistory_(me, { businessId: tool.businessId, toolId: row['ID'], op: '変更', text: text + tail });
  }
  return { id: row['ID'], changed: isNew || changed.length > 0 || specChanged.length > 0 };
}

function deleteTool_(req, me) {
  const tools = table_('tool');
  const row = findBy_(tools, 'ID', req.id);
  if (!row) throw new Error('ツールが見つかりません（ほかの人が消したかもしれません）');
  const reason = text_(req.reason, 300);
  const specs = table_('spec');
  const sRow = findBy_(specs, 'ツールID', row['ID']);
  if (sRow) specs.remove(sRow);
  tools.remove(row);
  const where = row['開く先URL'] || row['ソースの場所'];
  logHistory_(me, { businessId: row['業務ID'], toolId: row['ID'], op: '削除',
    text: '「' + row['ツール名'] + '」（' + row['種類'] + (where ? '・' + where : '') + '）を削除' + (reason ? '：' + reason : '') });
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
  let t, rows;
  if (req.kind === 'biz') {
    t = table_('biz');
    rows = t.rows.filter(r => r['ID'] !== '');
  } else if (req.kind === 'tool') {
    const bid = String(req.businessId || '');
    if (!findBy_(table_('biz'), 'ID', bid)) throw new Error('ほかの人が変えたので読み直します');
    t = table_('tool');
    rows = t.rows.filter(r => r['ID'] !== '' && r['業務ID'] === bid);
  } else {
    throw new Error('並べ替えるものが分かりません');
  }
  const byId = {};
  rows.forEach(r => { byId[r['ID']] = r; });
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
  const tools = table_('tool').rows.filter(r => r['ソースの場所']);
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
      'ID': newId_('h'), '日時': f.at, '業務ID': f.tool['業務ID'], 'ツールID': f.tool['ID'], '出どころ': 'GitHub', '操作': '変更',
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

/* ===================== 初めの準備 ===================== */

// 見出しの確認（足りない列があればエラー）・毎朝5時の取り込みの登録・初回の取り込み
function setup() {
  Object.keys(SHEETS).forEach(k => table_(k));
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'importGitHubCommits').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('importGitHubCommits').timeBased().everyDays(1).atHour(5).inTimezone(TZ).create();
  importGitHubCommits();
}
