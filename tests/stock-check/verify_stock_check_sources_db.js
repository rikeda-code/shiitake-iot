// 在庫の検証画面（dashboard/stock-check.html）の「月ごとのタブの URL を DB共有の表から読む」検証。
// DB共有「URL_ファーム売上高・収穫量」タブ（gid 1551878149）を、2026-12-02 の実際の表の形でモックする：
//   A1「ファーム売上高」、見出し「対見込・いなべ・群馬・南丹」、A列が年月（2025/10〜2027/1、「2026/12」の形）、
//   各セルはタブの URL（…/spreadsheets/d/<ファイルID>/edit?gid=<gid>#gid=<gid>）。URL の無い月は空欄。
// 実際のスプレッドシートには触れず、page.route() でCSVを返す（今日は 2026-12-02 に固定）。
// 確かめること：
//  ① 表から読めたとき：6〜12月が登録され（6月は開始在庫を読むためだけ）、12月が選べる。12月のタブ（実際の gid）を読み、
//     11/30〜12/6 の週に 12/1 の日が入る（暫定〜12/1）。サイクル「日」でも 12/1 の行が出る。お知らせは出ない
//  ② DB共有が読めないとき：予備の一覧（6〜11月）で表示を続け、「DB共有が読めないため、登録済みの月だけ表示しています」と、
//     12月が登録されていないお知らせを出す。見出しに拠点の列が無い表も「読めない」と同じ扱い
//  ③ URL が空の月：12月の行で拠点の URL がそろっていなければ「登録なし」（11月までを表示し、お知らせを出す）。
//     対見込だけが空の月は、拠点のタブは読み、移動表は読まない（エラーにしない）
//  ④ 対見込の列が別の位置（いちばん右）にあっても、見出しで探して同じように読む
//  ⑤ ファイル ID も行ごとに読む（2027年の別のファイルを想定して、12月だけ別のファイル ID にしても、そのファイルを読む）
// 実行：dashboard フォルダを 8812 番で配信してから
//       node tests/stock-check/verify_stock_check_sources_db.js
const { chromium } = require('playwright');
const H = require('./helpers');
const { check } = H;

// 11/29〜12/1 のいなべの値（[出荷, 収穫, 合計在庫, 廃棄, 規格外]）。fixtures.js は 11/2 までなので足す
const INABE = {
  '2026-11-29': [500, 600, 2000, null, null],
  '2026-11-30': [700, 650, 1950, null, null],
  '2026-12-01': [800, 700, 1800, null, null],
};
// 11/30〜12/1：あるべき ＝ 2000 −700＋650 −800＋700 ＝ 1850、実際 1800、差 −50
const readRows = page => page.evaluate(() => Array.from(document.querySelectorAll('#tableWrap tbody tr')).map(tr => ({
  id: tr.getAttribute('data-id'), cells: Array.from(tr.children).map(td => td.textContent.trim()),
})));
const byId = (rows, id) => rows.filter(r => r.id === id)[0];
const info = page => page.evaluate(() => {
  const S = window.__stockCheck, src = S.SOURCES;
  return {
    keys: Object.keys(src).sort(), anchor: Object.keys(src).filter(k => src[k].anchorOnly),
    dec: src['2026-12'] || null, nov: src['2026-11'] || null, fallback: S.isSourcesFallback(), months: S.selectableMonths(),
    endOpts: Array.from(document.querySelectorAll('#endMonth option')).map(o => o.value),
    msg: document.getElementById('msg').textContent,
    moves: S.getState().moves.map(m => m.date),
  };
});

async function open(browser, opts, query) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await H.fixTodayTo(page, 2026, 11, 2);
  const log = await H.installMocks(page, Object.assign({ overrides: { 'いなべ': INABE } }, opts));
  await page.goto(H.BASE_URL + (query || '?site=inabe'));
  await page.waitForSelector('#tableWrap table.grid');
  return { page, log };
}
const DEC_GIDS = [H.DEC_SOURCES.sites['いなべ'], H.DEC_SOURCES.sites['群馬'], H.DEC_SOURCES.sites['南丹']];
const NOTE_FALLBACK = 'DB共有が読めないため、登録済みの月だけ表示しています';
const NOTE_DEC = '2026年12月の URL が DB共有（URL_ファーム売上高・収穫量）に登録されていないため、2026年11月までを表示します';

(async () => {
  const browser = await chromium.launch();

  // ① 表から読めたとき（12月まで登録）
  {
    const { page, log } = await open(browser, { db: { sources: { '2026-12': H.DEC_SOURCES } } });
    const s = await info(page);
    check('① DB共有の表（URL_ファーム売上高・収穫量、gid 1551878149）を読む', log.csvFiles.indexOf(H.DB_SHARE_FILE_ID + ':' + H.DB_SOURCES_GID) >= 0, log.csvFiles.slice(0, 3));
    check('① 登録は 6〜12月（URL の無い 2025/10〜2026/5・2027/1 は入らない）、6月だけが開始在庫用', JSON.stringify(s.keys) === JSON.stringify(['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']) && JSON.stringify(s.anchor) === JSON.stringify(['2026-06']), s);
    check('① 12月は表の URL の ファイルID・gid（いなべ 422395622・群馬 961170751・南丹 1275227854・対見込 2142588144）',
      s.dec && s.dec.sites['いなべ'].id === H.SALES_FILE_ID && s.dec.sites['いなべ'].gid === '422395622' && s.dec.sites['群馬'].gid === '961170751' && s.dec.sites['南丹'].gid === '1275227854' && s.dec.taimi.gid === '2142588144', s.dec);
    check('① 選べる月は 7〜12月、終了月の選択肢に 12月があり、初期表示の終了月は 12月', JSON.stringify(s.months) === JSON.stringify(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']) && s.endOpts.indexOf('2026-12') >= 0 && (await page.inputValue('#endMonth')) === '2026-12', [s.months, s.endOpts]);
    check('① お知らせ（DB共有が読めない・12月が未登録）は出ない', s.msg.indexOf(NOTE_FALLBACK) < 0 && s.msg.indexOf('登録されていない') < 0, s.msg);
    check('① 12月の拠点3つと対見込のタブを読む', DEC_GIDS.concat(['2142588144']).every(g => log.csvGids.indexOf(g) >= 0), log.csvGids);
    const rows = await readRows(page), w = byId(rows, 'W:2026-11-30'), dm = byId(rows, 'M:2026-12');
    check('① 11/30〜12/6 の週に 12/1 が入る：暫定〜12/1・あるべき 1,850.0・実際 1,800.0・差 −50.0',
      w && w.cells[0].indexOf('暫定〜12/1') >= 0 && w.cells[6] === '1,850.0' && w.cells[7] === '1,800.0' && w.cells[8] === '−50.0', w);
    check('① 12月の月の行が出る', !!dm, rows.map(r => r.id).slice(-4));
    await page.click('#kindSeg button:text-is("日")');
    await page.waitForFunction(() => document.querySelector('#tableWrap tbody tr:last-child') && document.querySelector('#tableWrap tbody tr:last-child').getAttribute('data-id') === 'D:2026-12-01');
    const drows = await readRows(page), d1 = byId(drows, 'D:2026-12-01');
    check('① サイクル「日」：最後の行が 12/1（前日 11/30 の在庫 1,950 から、差 −50.0）', d1 && d1.cells[1] === '1,950.0' && d1.cells[8] === '−50.0', d1);
    await page.close();
  }

  // ② DB共有が読めないとき
  {
    const { page, log } = await open(browser, { db: 'fail' });
    const s = await info(page);
    check('② 読めないときは予備の一覧（6〜11月）で表示を続ける', s.fallback && JSON.stringify(s.keys) === JSON.stringify(['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']) && JSON.stringify(s.anchor) === JSON.stringify(['2026-06']), s);
    check('② 「DB共有が読めないため、登録済みの月だけ表示しています」と 12月が未登録のお知らせを出す', s.msg.indexOf(NOTE_FALLBACK) >= 0 && s.msg.indexOf(NOTE_DEC) >= 0, s.msg);
    const rows = await readRows(page);
    check('② 表は 11月まで出る（11月の月の行がある）・終了月は 11月', !!byId(rows, 'M:2026-11') && !byId(rows, 'M:2026-12') && (await page.inputValue('#endMonth')) === '2026-11', rows.map(r => r.id).slice(-3));
    check('② 予備の一覧のファイル（2026年ファーム売上高・収穫量）の11月のタブを読む', log.csvFiles.indexOf(H.SALES_FILE_ID + ':140203273') >= 0, log.csvFiles);
    await page.close();
    // 見出しに拠点の列が無い表（群馬の列が無い）も、読めないときと同じ扱い
    const r2 = await open(browser, { db: { header: ['ファーム売上高', '対見込', 'いなべ', '南丹'] } });
    const s2 = await info(r2.page);
    check('② 見出しに群馬の列が無い表は使わず、予備の一覧で表示してお知らせを出す', s2.fallback && s2.msg.indexOf(NOTE_FALLBACK) >= 0 && s2.months.length === 5, s2);
    await r2.page.close();
  }

  // ③ URL が空の月
  {
    // 12月の行は いなべ だけ URL があり、群馬・南丹・対見込は空
    const { page, log } = await open(browser, { db: { sources: { '2026-12': { sites: { 'いなべ': H.DEC_SOURCES.sites['いなべ'] } } } } });
    const s = await info(page);
    check('③ 拠点の URL がそろっていない 12月は「登録なし」（選べる月は 7〜11月）', !s.dec && JSON.stringify(s.months) === JSON.stringify(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11']), s);
    check('③ 12月が未登録のお知らせは出す。DB共有は読めているので「読めない」のお知らせは出さない', s.msg.indexOf(NOTE_DEC) >= 0 && s.msg.indexOf(NOTE_FALLBACK) < 0 && !s.fallback, s.msg);
    check('③ 12月のタブは読まない', DEC_GIDS.every(g => log.csvGids.indexOf(g) < 0), log.csvGids);
    await page.close();
    // 11月の対見込だけ空
    const nov = Object.assign({}, H.DB_DEFAULT_SOURCES['2026-11'], { taimi: undefined });
    const r2 = await open(browser, { db: { sources: { '2026-11': nov } } });
    const s2 = await info(r2.page);
    check('③ 対見込だけ空の 11月は登録あり（移動表なし）', s2.nov && s2.nov.taimi === null && s2.months.indexOf('2026-11') >= 0, s2.nov);
    check('③ 11月の対見込（760891261）は読まず、読み込みエラーのお知らせも出さない。11月の拠点のタブは読む', r2.log.csvGids.indexOf('760891261') < 0 && s2.msg.indexOf('読み込めなかった') < 0 && r2.log.csvGids.indexOf('140203273') >= 0, [s2.msg, r2.log.csvGids]);
    check('③ 11月の移動は入らない（10月の移動は入る）', !s2.moves.some(d => d.slice(0, 7) === '2026-11') && s2.moves.some(d => d.slice(0, 7) === '2026-10'), s2.moves);
    await r2.page.close();
  }

  // ④ 対見込の列が別の位置（いちばん右）
  {
    const base = await open(browser, { db: { sources: { '2026-12': H.DEC_SOURCES } } });
    const want = await info(base.page);
    await base.page.close();
    const { page } = await open(browser, { db: { sources: { '2026-12': H.DEC_SOURCES }, header: ['ファーム売上高', 'いなべ', '群馬', '南丹', '対見込'] } });
    const s = await info(page);
    const srcOf = p => p.evaluate(() => JSON.stringify(window.__stockCheck.SOURCES));
    check('④ 見出しの並びが「いなべ・群馬・南丹・対見込」でも、読み取り結果は同じ', !s.fallback && JSON.stringify(s.keys) === JSON.stringify(want.keys) && s.dec && s.dec.taimi.gid === '2142588144' && s.nov.taimi.gid === '760891261' && s.dec.sites['南丹'].gid === '1275227854', s);
    check('④ 移動表も同じく読む（移動の日が同じ）', JSON.stringify(s.moves.slice().sort()) === JSON.stringify(want.moves.slice().sort()) && s.moves.length > 0, [s.moves.length, want.moves.length]);
    await page.close();
  }

  // ⑤ 12月だけ別のファイル（2027年の別ファイルを想定）
  {
    const OTHER = '1OtherSalesFileForTest_2027xxxxxxxxxxxxxxxx';
    const { page, log } = await open(browser, { db: { sources: { '2026-12': Object.assign({ file: OTHER }, H.DEC_SOURCES) } } });
    const s = await info(page);
    check('⑤ 12月のファイル ID は表の URL のもの', s.dec && s.dec.sites['いなべ'].id === OTHER && s.dec.taimi.id === OTHER && s.nov.sites['いなべ'].id === H.SALES_FILE_ID, s.dec);
    check('⑤ 12月のタブはそのファイルから読み、11月は今までのファイルから読む', DEC_GIDS.every(g => log.csvFiles.indexOf(OTHER + ':' + g) >= 0) && log.csvFiles.indexOf(H.SALES_FILE_ID + ':140203273') >= 0, log.csvFiles);
    const w = byId(await readRows(page), 'W:2026-11-30');
    check('⑤ 11/30〜12/6 の週は同じ数字（差 −50.0）', w && w.cells[8] === '−50.0', w);
    await page.close();
  }

  await browser.close();
  H.finish();
})().catch(e => { console.error(e); process.exit(1); });
