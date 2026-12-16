// gas/nantan-weight/live/（【南丹】出荷重量計測表_手入力 の Apps Script）で、いなべ用のまま残っている処理を止めたことを確かめる。
// 南丹の Apps Script は いなべ のコピーで、次の3つは いなべ のフォルダ・スプレッドシートを開いて書き込む：
//   importCSVFromFolderver2（CSVHHHHMMDD.js。メニュー「データベースにCSVインポート」）
//   appendDataToDB（加工量入力.js。「入力用」タブのボタン）
//   autoImport（19-20オートインプット.js。importCSVFromFolderver2 を呼ぶ）
// 確かめること：
//   - 3つとも、画面から押されたとき（getUi が使える）は決まったメッセージを出して止まり、いなべ のファイル・フォルダを開かない
//   - 画面が無いとき（トリガーなど。getUi がエラー）は、ログに書いて止まり、エラーにならない
//   - 南丹のシートにも何も書かない（autoImport の setTodayDate も動かない）
//   - onOpen のメニューは「◆基準値グラフ」→「グラフを作り直す」だけで、「データベースにCSVインポート」は無い
//   - いなべ用の中身（フォルダ ID・取り込み先）は消さずに残っている
// 実際のスプレッドシートには読み書きしない（作り物の SpreadsheetApp・DriveApp で動かす）。
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const LIVE = path.join(__dirname, '../../gas/nantan-weight/live');
const norm = (s) => s.replace(/\r\n/g, '\n');
const MSG = '南丹のシートでは、この処理は使いません（いなべのファイルに書き込んでしまうため止めています）';

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('OK  ' + name); } else { fail++; console.log('NG  ' + name + (detail !== undefined ? '  → ' + JSON.stringify(detail) : '')); }
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const files = fs.readdirSync(LIVE).filter((f) => f.endsWith('.js'));
const srcOf = (f) => norm(fs.readFileSync(path.join(LIVE, f), 'utf8'));

// withUi：true＝画面から押した（getUi が使える）、false＝トリガーなど（getUi がエラー）
function makeWorld(withUi) {
  const w = { opened: [], folders: [], active: 0, alerts: [], logs: [], menus: [], sleeps: 0 };
  const ui = {
    alert: (m) => { w.alerts.push(m); },
    createMenu: (name) => {
      const menu = { name, items: [] };
      w.menus.push(menu);
      const b = { addItem: (label, fn) => { menu.items.push([label, fn]); return b; }, addSeparator: () => b, addToUi: () => {} };
      return b;
    },
  };
  const touch = () => { throw new Error('スプレッドシートの中身に触った'); };
  const fakeSs = () => ({ getSheetByName: touch, getActiveSheet: touch });
  const ctx = {
    console: { log: (...a) => w.logs.push(a.join(' ')) },
    SpreadsheetApp: {
      getUi: () => { if (!withUi) throw new Error('Cannot call SpreadsheetApp.getUi() from this context.'); return ui; },
      openById: (id) => { w.opened.push(id); return fakeSs(); },
      getActiveSpreadsheet: () => { w.active++; return fakeSs(); },
      getActive: () => { w.active++; return fakeSs(); },
    },
    DriveApp: { getFolderById: (id) => { w.folders.push(id); return { getFiles: touch }; } },
    Utilities: { sleep: () => { w.sleeps++; } },
  };
  vm.createContext(ctx);
  files.forEach((f) => vm.runInContext(srcOf(f), ctx, { filename: f }));
  w.ctx = ctx;
  return w;
}

// ---------- 3つの処理を止める ----------
for (const fn of ['importCSVFromFolderver2', 'appendDataToDB', 'autoImport']) {
  for (const withUi of [true, false]) {
    const where = withUi ? '画面から押したとき' : '画面が無いとき（トリガーなど）';
    const w = makeWorld(withUi);
    let err = null;
    try { w.ctx[fn](); } catch (e) { err = e.message; }
    check(`${fn}（${where}）：エラーにならない`, err === null, err);
    check(`${fn}（${where}）：いなべ のスプレッドシート・フォルダを開かない`, w.opened.length === 0 && w.folders.length === 0, { opened: w.opened, folders: w.folders });
    check(`${fn}（${where}）：南丹のシートにも触らず、待ちもしない`, w.active === 0 && w.sleeps === 0, { active: w.active, sleeps: w.sleeps });
    if (withUi) check(`${fn}（${where}）：メッセージを1回出す`, eq(w.alerts, [MSG]), w.alerts);
    check(`${fn}（${where}）：ログに処理の名前と止めた理由を書く`, w.logs.includes(`${fn}：${MSG}`), w.logs);
    if (!withUi) check(`${fn}（${where}）：メッセージは出さず、画面が無いことをログに書く`, w.alerts.length === 0 && w.logs.some((l) => l.startsWith(`${fn}：画面が無いので、メッセージは出さずに止めました`)), w.logs);
  }
}

// ---------- メニュー ----------
{
  const w = makeWorld(true);
  w.ctx.onOpen();
  const menus = w.menus.map((m) => [m.name, m.items]);
  check('onOpen：メニューは「◆基準値グラフ」→「グラフを作り直す」だけ', eq(menus, [['◆基準値グラフ', [['グラフを作り直す', 'rebuildKijunCharts']]]]), menus);
  check('onOpen：「データベースにCSVインポート」のメニューは無い（名前の前に印が付いたものも）', !menus.some(([n]) => n.includes('データベースにCSVインポート')) && !menus.some(([, items]) => items.some(([, f]) => f === 'importCSVFromFolderver2')), menus);
  check('onOpen：いなべ のファイルは開かない', w.opened.length === 0 && w.folders.length === 0);
}

// ---------- いなべ用の中身は残す ----------
{
  const csv = srcOf('CSVHHHHMMDD.js');
  const input = srcOf('加工量入力.js');
  const auto = srcOf('19-20オートインプット.js');
  const body = (src, name) => src.slice(src.indexOf(`function ${name}(`));
  check('importCSVFromFolderver2：フォルダ ID・取り込み先・CSV の読み込みの中身は残っている',
    /const folderId = '1_J29i[^']+';/.test(csv) && /const spreadsheetId = '1LNUYA[^']+';/.test(csv) && body(csv, 'importCSVFromFolderver2').includes('Utilities.parseCsv('));
  check('appendDataToDB：送り先と書き込み・「入力用」を空にする中身は残っている',
    /SpreadsheetApp\.openById\("1LNUYA[^"]+"\)/.test(input) && input.includes('dbSheet.getRange(lastRow + 1') && input.includes('inputSheet.getRange(4,2,38,88).clearContent()'));
  check('autoImport：setTodayDate と importCSVFromFolderver2 を呼ぶ中身は残っている', body(auto, 'autoImport').includes('setTodayDate();') && body(auto, 'autoImport').includes('importCSVFromFolderver2();'));
  // 3つとも、最初の文で止める（止める前に何もしない）
  for (const [src, name] of [[csv, 'importCSVFromFolderver2'], [input, 'appendDataToDB'], [auto, 'autoImport']]) {
    const lines = body(src, name).split('\n').slice(1).map((l) => l.trim()).filter((l) => l && !l.startsWith('//'));
    check(`${name}：最初の文で止める（止める理由のコメントつき）`, eq(lines.slice(0, 2), [`nantanStopInabeOnly_('${name}');`, 'return;']) && /\/\/ 南丹では止める/.test(body(src, name).split('\n').slice(1, 3).join('\n')), lines.slice(0, 2));
  }
  check('止める関数はプロジェクトに1つだけ', files.reduce((n, f) => n + (srcOf(f).match(/^function nantanStopInabeOnly_\(/gm) || []).length, 0) === 1);
}

console.log(`\n${pass} OK / ${fail} NG`);
process.exit(fail ? 1 : 0);
