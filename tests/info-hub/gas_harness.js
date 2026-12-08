// gas/info-hub-webapp.gs を Node の vm でそのまま動かすための偽物一式。
// スプレッドシート「K_情報管理DB」の実際の形（2026-12-04 に作ったタブ・見出し・初期データ）に合わせてある。
// 本物のシートと同じく、'yyyy-MM-dd HH:mm' の文字は日時として読まれ、先頭の ' は「文字のまま」の印として消える。
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

const DEFAULT_BRANCH = 'claude/gallant-hopper-GeggO'; // このリポジトリの GitHub 上のデフォルトのブランチ（main ではない）
const GS_PATH =path.join(__dirname, '..', '..', 'gas', 'info-hub-webapp.gs');
// --links を付けて動かすと、移し替えたあとの形（「ツール_業務」タブがある）で動かす。
// そのときは makeEnv が、ツールタブの「業務ID」「並び順」から「ツール_業務」タブを作り（toolLinksMigrate と同じ1対1）、
// ツールタブの2列は移し替えたときの値のまま残す（GAS はもう読まない・書かない）。
// rowsOf('ツール') は、前からのテストがそのまま使えるよう「業務ID」「並び順」を「ツール_業務」タブの値（一番前のパネル）で返す。
// ツールタブそのものを見たいときは rawRowsOf を使う
const LINKS_ARG = process.argv.includes('--links');
const LINK_TAB = 'ツール_業務';
const LINK_HEAD = ['ツールID', '業務ID', '並び順'];

// 実際のタブの見出し（並びも実物どおり）
const HEADERS = {
  '業務': ['ID', '業務名', '並び順', '更新日時', '更新した人'],
  'ツール': ['ID', '業務ID', '種類', 'ツール名', '開く先URL', 'ソースの場所', '並び順', '更新日時', '更新した人'],
  '仕様': ['ツールID', '目的', '読むデータ・書くデータ', '使い方・注意点', '更新日時', '更新した人'],
  '履歴': ['ID', '日時', '業務ID', 'ツールID', '出どころ', '操作', '内容', '人', 'PR番号', 'コミット', '自動で書いた内容', '手修正した人', '手修正日時', '非表示'],
  'メモ': ['ID', '業務ID', '内容', '書いた人', '書いた日時', '更新日時'],
  '設定': ['項目', '値', '説明'],
};
// 実際の初期データ（一部）。並び順は数値で入っている
function seedSheets() {
  return {
    '業務': [HEADERS['業務'], ['b1', '収穫管理', 1, '', ''], ['b2', '出荷・在庫', 2, '', ''], ['b3', '工数・要員計画', 3, '', ''], ['b4', 'シフト', 4, '', ''], ['b5', '栽培・発芽', 5, '', '']],
    'ツール': [HEADERS['ツール'],
      ['t05', 'b2', 'ダッシュボード', '在庫検証ダッシュボード', 'https://shiitake-iot.web.app/stock-check.html', 'dashboard/stock-check.html', 1, '', ''],
      ['t06', 'b2', 'ダッシュボード', '日々の過不足確認シート', 'https://shiitake-iot.web.app/shiitake-shipment-plan.html', 'dashboard/shiitake-shipment-plan.html', 2, '', ''],
      ['t16', 'b4', 'GAS', '拠点シフト表 Webアプリ', '', 'gas/shift-webapp.gs', 3, '', ''],
    ],
    '仕様': [HEADERS['仕様']],
    '履歴': [HEADERS['履歴']],
    'メモ': [HEADERS['メモ']],
    '設定': [HEADERS['設定'],
      ['編集できる人', 'm.kodama@10-ff.com', '登録・変更・削除・メモができる人のメールアドレス。1行に1人。増やすときは行を足す'],
      ['編集できる人', '', 'rikeda-code さんの Google アカウントのメールアドレスを入れる'],
      ['見られるドメイン', '10-ff.com', 'この後ろのメールアドレスでログインした人は見られる'],
      ['GitHubリポジトリ', 'rikeda-code/shiitake-iot', '履歴を取り込むリポジトリ'],
      ['GitHub取込済み', '', '最後に GitHub から履歴を取り込んだ日時。GAS が書く。空欄なら90日前から取り込む'],
    ],
  };
}

// Sheets の入力の読み方をまねる：' で始まれば文字のまま、日時の形なら Date（JST）。
// RealmDate は GAS を動かす vm の中の Date（外の Date だと gs の「instanceof Date」が効かないため）
function sheetValue(v, RealmDate) {
  if (typeof v !== 'string') return v;
  if (v.startsWith("'")) return v.slice(1);
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/);
  if (m) return new RealmDate(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00`);
  if (/^[=+@]/.test(v) || /^-\D/.test(v)) return '#FORMULA:' + v; // 数式として読まれてしまった印
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);                 // 数字だけの文字（PR番号など）は数値になる
  return v;
}

function fakeSheet(rows, RealmDate) {
  const sv = v => sheetValue(v, RealmDate);
  const data = rows.map(r => r.map(sv));
  const width = () => Math.max(0, ...data.map(r => r.length));
  const put = (r, c, v) => { while (data.length < r) data.push([]); while (data[r - 1].length < c) data[r - 1].push(''); data[r - 1][c - 1] = v; };
  return {
    data,
    getDataRange: () => ({ getValues: () => data.map(r => { const a = r.slice(); while (a.length < width()) a.push(''); return a; }) }),
    getRange: (r, c, nr, nc) => ({
      setValue: v => put(r, c, sv(v)),
      // setValues は数式・日時の読み替えをしない（本物も、値そのものとして入る。数字の文字は数値になる）
      setValues: vals => {
        if (vals.length !== (nr || 1) || vals.some(row => row.length !== (nc || 1))) throw new Error('setValues の大きさが範囲と合いません');
        vals.forEach((row, i) => row.forEach((v, j) => put(r + i, c + j, typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v)));
      },
    }),
    // 人がシートに手で打ち込んだのと同じに入れる（テスト用）
    type: (r, c, v) => { data[r - 1][c - 1] = sv(v); },
    appendRow: arr => { data.push(arr.map(sv)); },
    deleteRow: r => { data.splice(r - 1, 1); },
  };
}

// ツールタブ（見出しつきの行）から「ツール_業務」タブの行を作る（toolLinksMigrate と同じ1対1。業務ID が空の行は写さない）
function linksFromTools(toolRows) {
  const [head, ...rest] = toolRows;
  const i = h => head.indexOf(h);
  return [LINK_HEAD].concat(rest.filter(r => r[i('ID')] && r[i('業務ID')]).map(r => [r[i('ID')], r[i('業務ID')], r[i('並び順')]]));
}

const JST = 9 * 3600e3;
function formatDate(d, tz, fmt) {
  const j = new Date(d.getTime() + JST);
  const p = n => String(n).padStart(2, '0');
  return fmt.replace('yyyy', j.getUTCFullYear()).replace('MM', p(j.getUTCMonth() + 1)).replace('dd', p(j.getUTCDate()))
    .replace('HH', p(j.getUTCHours())).replace('mm', p(j.getUTCMinutes()));
}

// opts.users：{ トークン: メール }（'expired' は期限切れ）・opts.commits：{ ファイルのパス: [GitHub のコミット] }・opts.githubFail：[失敗させるパス]
// opts.linkTab：true＝「ツール_業務」タブを作る（opts.sheets に無ければツールタブから作る）／false＝作らない／省略＝ --links のときだけ作る
function makeEnv(opts) {
  opts = opts || {};
  const raw = Object.assign(seedSheets(), opts.sheets || {});
  const linkMode = opts.linkTab === undefined ? LINKS_ARG : !!opts.linkTab;
  if (linkMode && !raw[LINK_TAB]) raw[LINK_TAB] = linksFromTools(raw['ツール']);
  if (!linkMode) delete raw[LINK_TAB];
  const sheets = {};
  const calls = { lookup: 0, github: [], inserted: [], copied: [] };
  // タブに名前を付けて登録し、copyTo（控えを作る）を付ける。控えは中身をそのまま写す（値の読み替えはしない）
  const addApi = (name, sh) => {
    sheets[name] = sh;
    sh.copyTo = () => {
      const c = fakeSheet([], null);
      sh.data.forEach(r => c.data.push(r.slice()));
      c.setName = n => { if (sheets[n]) throw new Error('同じ名前のタブがあります：' + n); calls.copied.push([name, n]); addApi(n, c); return c; };
      return c;
    };
    return sh;
  };
  const cache = {};
  const UrlFetchApp = {
    fetch(url, o) {
      const res = (code, body) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(body) });
      if (url.startsWith('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=')) {
        calls.lookup++;
        const tok = JSON.parse(o.payload).idToken;
        if (tok === 'expired' || !(opts.users || {})[tok]) return res(400, { error: { message: 'INVALID_ID_TOKEN' } });
        return res(200, { users: [{ email: opts.users[tok], emailVerified: true }] });
      }
      if (url.startsWith('https://api.github.com/repos/')) {
        const u = new URL(url);
        const p = u.searchParams.get('path'), since = new Date(u.searchParams.get('since'));
        // 本物と同じく、sha（ブランチ）がなければデフォルトのブランチ（claude/gallant-hopper-GeggO）を読む
        const branch = u.searchParams.get('sha') || DEFAULT_BRANCH;
        calls.github.push({ path: p, since: u.searchParams.get('since'), auth: o.headers.Authorization || '', sha: u.searchParams.get('sha'), url });
        if ((opts.githubFail || []).includes(p)) return res(500, {});
        const list = ((opts.commits || {})[p] || []).filter(c => new Date(c.commit.committer.date) >= since && c.branches.includes(branch));
        return res(200, Number(u.searchParams.get('page')) > 1 ? [] : list);
      }
      throw new Error('想定していない通信：' + url);
    },
  };
  const ctx = {
    console: { log: () => {} },
    UrlFetchApp,
    SpreadsheetApp: {
      openById: id => {
        if (id !== '1nnK4G_L_RbJMvhDmlxsdUnqMjmbc8QFyTKI7EBbIP6g') throw new Error('違うファイル');
        const ss = {
          getSheetByName: n => sheets[n] || null,
          insertSheet: n => { if (sheets[n]) throw new Error('同じ名前のタブがあります：' + n); calls.inserted.push(n); return addApi(n, fakeSheet([], RealmDate)); },
        };
        return ss;
      },
      flush: () => {},
    },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (opts.props || {})[k] || null }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ content: s, setMimeType() { return this; } }) },
    Utilities: {
      formatDate, getUuid: () => crypto.randomUUID(),
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (alg, s) => Array.from(crypto.createHash('sha256').update(s).digest()),
      base64EncodeWebSafe: b => Buffer.from(b).toString('base64url'),
    },
    // エディタで関数を実行した人（opts.runner。省略すると m.kodama@10-ff.com）
    Session: { getEffectiveUser: () => ({ getEmail: () => opts.runner === undefined ? 'm.kodama@10-ff.com' : opts.runner }) },
    ScriptApp: { getProjectTriggers: () => [], newTrigger: () => ({ timeBased() { return this; }, everyDays() { return this; }, atHour() { return this; }, inTimezone() { return this; }, create() {} }) },
  };
  vm.createContext(ctx);
  const RealmDate = vm.runInContext('Date', ctx);
  Object.keys(raw).forEach(k => { addApi(k, fakeSheet(raw[k], RealmDate)); });
  vm.runInContext(fs.readFileSync(GS_PATH, 'utf8'), ctx);
  const post = body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).content);
  // タブを見出しつきのオブジェクトで読む（日時は表示どおりの文字にする）
  const rawRowsOf = name => {
    const [head, ...rest] = sheets[name].data;
    return rest.map(r => Object.fromEntries(head.map((h, i) => [h, Object.prototype.toString.call(r[i]) === '[object Date]' ? formatDate(r[i], '', 'yyyy-MM-dd HH:mm') : (r[i] === undefined ? '' : r[i])])));
  };
  // 「ツール_業務」タブがあるときのツールタブ：業務ID・並び順は「ツール_業務」タブの一番前のパネル（業務の並び順で一番前）のもの
  const rowsOf = name => {
    const rows = rawRowsOf(name);
    if (name !== 'ツール' || !linkMode || !sheets[LINK_TAB]) return rows;
    const bizOrder = {};
    rawRowsOf('業務').forEach(b => { bizOrder[b['ID']] = Number(b['並び順']); });
    const links = rawRowsOf(LINK_TAB).filter(l => l['ツールID'] !== '');
    return rows.map(r => {
      const mine = links.filter(l => l['ツールID'] === r['ID']).sort((a, b) => (bizOrder[a['業務ID']] - bizOrder[b['業務ID']]) || (Number(a['並び順']) - Number(b['並び順'])));
      return Object.assign({}, r, mine.length ? { '業務ID': mine[0]['業務ID'], '並び順': mine[0]['並び順'] } : { '業務ID': '', '並び順': '' });
    });
  };
  return { ctx, sheets, calls, post, rowsOf, rawRowsOf, linkMode };
}

// GitHub の API が返す形のコミット
// branches：そのコミットが入っているブランチ（テスト用。省略すると main だけ）
function commit(sha, msg, date, login, name, branches) {
  return { sha, branches: branches || ['main'], commit: { message: msg, author: { name: name || login, date }, committer: { name: 'GitHub', date } }, author: login ? { login } : null };
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? 'OK  ' : 'NG  '} ${name}${ok ? '' : '  → ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))}`);
}
function finish() {
  const ng = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - ng} / ${results.length} OK`);
  process.exit(ng ? 1 : 0);
}

module.exports = { makeEnv, commit, check, finish, HEADERS, formatDate, LINKS_ARG, LINK_TAB, LINK_HEAD };
