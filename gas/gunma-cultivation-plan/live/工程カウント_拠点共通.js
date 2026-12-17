/**
 * 栽培計画／実績 分析（いなべ／群馬／南丹 共通）
 * ・読み取り元シート「栽培管理」と、書き込み先シート「稼働コンテナ数」を分離。
 *   栽培管理シートへは一切書き込まず、集計結果はすべて稼働コンテナ数シートに書き出す。
 * ・工程キーワード一覧・重み付けフラグ・基準菌床数は、稼働コンテナ数シート側にあらかじめ
 *   用意されているものを参照する（栽培管理シート側では検索しない）。
 *   栽培管理シート側で検索するのは「コンテナ行の右側エリア（D列以降）」の日々の作業記録のみ。
 *
 * ①作業工程の発生回数カウント（キーワード行 × 日付列）
 *    A列（稼働コンテナ数シート）が1の工程のみ作業量係数（菌床数÷基準菌床数）で重み付け、
 *    それ以外は+1の単純カウント
 *    基準菌床数は稼働コンテナ数シートA1セル先頭の数値（2〜4桁）から取得する
 * ②日別稼働コンテナ数カウント
 * ②-2 コンテナ稼働率数式セット（稼働コンテナ数 ÷ 稼働コンテナ数シートB1）
 * ③月度サマリ（毎月10日締め。前月11日〜当月10日を1期間とする）
 * ④ 月次サマリのうちA列に転記フラグ(=1)が立っている工程だけを「コピー用」エリアに転記
 * ⑤「栽培管理」シートを開いたら本日の日付列へ自動ジャンプ（先月1日より前は非表示）
 * ⑥ 集計実行のたびに、書き込み前にC列以降の管理対象行（日付ミラー行・工程発生回数～
 *   コンテナ稼働率～廃棄+清掃・月次サマリ締め日～廃棄+清掃・コピー用エリア）を
 *   一旦クリアする。対象範囲はシート最終列まで含むため、以前より対象期間が
 *   短くなった場合の古いデータの取り残しも防げる。
 * ⑦ 「廃棄+清掃」（15行目・36行目相当）は、工程キーワード中の「廃棄」「コンテナ掃除」
 *   の値を足し合わせる数式として、スクリプトが毎回書き込む（手動管理から変更）。
 * ⑧ 工程キーワード（B2〜B12）は「/」（半角・全角どちらも可）区切りで複数名称を
 *   書けるようにし、いずれかの名称が出現すれば同じ工程としてカウントする
 *   （例："芽待ち/成長待ち"）。月次サマリ（B21〜）・コピー用エリア（B40〜）の
 *   ラベル文字列自体はスクリプトが読み書きしないため、この変更の対象外。
 *
 * ■ 2026/10/16 起動の高速化
 *   A：開くとき（onOpen）は「稼働コンテナ数」シートの月次サマリへのスクロールを行わない
 *      （シートの切り替え2回とスクロール調整1回分を削減）。
 *      月次サマリへのスクロールは、集計を実行したとき（analyzeAll の最後）だけ行う。
 *   B：栽培管理シートの列の表示・非表示は、状態が変わるときだけ行う。
 *      「先月1日より前が非表示・先月1日以降が表示」の状態になっていれば何もしない。
 *      月が変わったときなど、状態がずれているときだけ、全列再表示→非表示をやり直す。
 *      ※ 手動で途中の列を表示・非表示にした場合、次に状態がずれるまで（通常は月替わり）
 *        そのまま残ることがある。
 *
 * ※ 非表示・グループ化で折りたたまれた行は集計対象外
 *
 * 行・列番号はシートごとにズレる可能性があるため、固定値としてハードコードせず、
 * シート上の実際のラベル（「稼働コンテナ数」「月次サマリ」「コピー用」等の見出し文言）を
 * 毎回スキャンして検出する。
 *
 * ※このファイルは拠点ごとに1本ずつ配置する運用です（いなべ／群馬／南丹で3ファイル）。
 *   3ファイルとも本体ロジックは共通で、下の SHEETS / OUTPUT_SHEET_NAME の値だけが
 *   拠点ごとに異なる可能性があります（現状は各拠点共通の名称）。
 *   直すときは、3拠点のファイルを必ず同じ内容にそろえること。
 */

// ── 拠点（読み取り元シート名） ─────────────────────────
const SHEETS = [
  "栽培管理",
];

// ── 書き込み先シート名 ─────────────────────────────────
const OUTPUT_SHEET_NAME = "稼働コンテナ数";

// ── 固定できる位置関係（読み取り元：栽培管理シート）──────
// ※ A列に「稼働コンテナフラグ」が追加されたため、従来より1列右にズレている
// ※ 工程キーワード・重み付けフラグ・基準菌床数は、このシートでは検索しない
//   （検索するのは日付行・コンテナ番号終端・コンテナ行の右側エリアのみ）
const HEADER_DATE_ROW    = 1;  // 日付行
const HEADER_WEEKDAY_ROW = 2;  // 曜日行
const DATA_START_ROW     = HEADER_WEEKDAY_ROW + 1; // コンテナデータ開始行
const DATA_START_COL     = 4;  // D列（A列=稼働コンテナフラグ、B列=旧重み付け欄、C列=コンテナ番号）
const CONTAINER_NO_COL   = 3;  // C列：コンテナ番号
const BEDS_IN_PATTERN  = /菌床入れ(\d{3,4})/; // 「xx菌床入れxxx(x)」の菌床数（3〜4桁。例：980, 2520）
const BEDS_OUT_PATTERN = /廃棄(\d{3,4})/;     // 「xx廃棄xxx(x)」の菌床数（3〜4桁）

// ── 固定できる位置関係（書き込み先：稼働コンテナ数シート）─
// ・工程キーワード一覧、重み付けフラグ、基準菌床数は、すべてこちらから取得する
const OUTPUT_HEADER_DATE_ROW   = 1;  // 日付ミラー行
const OUTPUT_BASE_BEDS_CELL    = "A1"; // 基準菌床数（先頭の2〜4桁の数値部分を使用。例："2520 重み付"）
const OUTPUT_KEYWORD_START_ROW = 2;  // 工程キーワード一覧の開始行（B2〜）
const OUTPUT_WEIGHT_FLAG_COL   = 1;  // A列：キーワードと同じ行が1の工程のみ重み付けを適用
const OUTPUT_LABEL_COL   = 2;  // B列：工程名・見出しラベル
const OUTPUT_FLAG_COL    = 1;  // A列：月次サマリ内の転記フラグ／「コピー用」見出しマーカー
const OUTPUT_DATA_START_COL = 3; // C列：日付・データ開始列
const OUTPUT_TOTAL_CONTAINER_CELL = "B1"; // 総コンテナ数（='栽培管理'!A2 が手動セット済み。書込みはしない）
const TALLY_LABEL        = "稼働コンテナ数";
const SUMMARY_HEADER_KEYWORD = "月次サマリ";
const COPY_HEADER_KEYWORD    = "コピー用";
const OUTPUT_DATE_FORMAT = "yyyy/MM/dd";

// ── メニューから実行するエントリポイント ──────────────────
function analyzeAll() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const errors = [];

  const outputSheet = ss.getSheetByName(OUTPUT_SHEET_NAME);
  if (!outputSheet) {
    SpreadsheetApp.getUi().alert(`⚠️ 書き込み先「${OUTPUT_SHEET_NAME}」シートが見つかりません`);
    return;
  }

  // 押した直後に、まず稼働コンテナ数シートへ画面遷移させておく
  // （実際の集計処理はこのあとバックグラウンドで進む）
  ss.setActiveSheet(outputSheet);
  SpreadsheetApp.flush();

  for (const sheetName of SHEETS) {
    const sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      errors.push(`「${sheetName}」シートが見つかりません`);
      continue;
    }
    try {
      analyzeSchedule(sheet, outputSheet);
    } catch (e) {
      errors.push(`「${sheetName}」: ${e.message}`);
    }
  }

  // 集計完了後、稼働コンテナ数シートの月次サマリを「当月−1か月」列が
  // 先頭に来る位置までスクロールしておく（失敗しても集計結果自体には影響させない）
  try {
    jumpToLatestSummaryColumn();
  } catch (e) {
    // 表示位置調整の失敗は集計結果に影響しないため、ここでは無視する
  }

  if (errors.length > 0) {
    SpreadsheetApp.getUi().alert("⚠️ 以下のエラーがありました：\n" + errors.join("\n"));
  } else {
    SpreadsheetApp.getUi().alert("✅ 集計が完了しました！");
  }
}

// ── 共通集計ロジック（読み取り元シート・書き込み先シートを引数で受け取る）────
function analyzeSchedule(sheet, outputSheet) {

  // ── 引数チェック ──────────────────────────────────────
  if (!sheet) {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const allSheetNames = ss.getSheets().map(s => s.getName()).join("\n");
    SpreadsheetApp.getUi().alert(
      "⚠️ シートが見つかりません。\n\n" +
      "SHEETS リストのシート名と一致しているか確認してください。\n\n" +
      "【このファイルに存在するシート名】\n" + allSheetNames
    );
    return;
  }
  if (!outputSheet) {
    throw new Error(`書き込み先「${OUTPUT_SHEET_NAME}」シートが見つかりません`);
  }

  // ── ステップ0：読み取り元（栽培管理）シートの構造を自動検出 ─
  // ※ ここではキーワード検索は一切行わない（コンテナ番号終端・日付終端のみ）
  const dataEndCol = detectDataEndCol(sheet);
  const dataEndRow = detectDataEndRow(sheet);
  const numCols = dataEndCol - DATA_START_COL + 1;

  // ── ステップ1：書き込み先（稼働コンテナ数）シートから、工程キーワード一覧・
  //    重み付けフラグ・基準菌床数を取得する ──
  const keywordSection = detectOutputKeywordSection(outputSheet);
  const keywords          = keywordSection.keywords;
  const outputTallyRow    = keywordSection.tallyRow;
  const outputRateRow     = outputTallyRow + 1;

  // A列（キーワードと同じ行）が 1 の工程のみ重み付けカウントを適用する
  const weightFlags = outputSheet.getRange(OUTPUT_KEYWORD_START_ROW, OUTPUT_WEIGHT_FLAG_COL, keywords.length, 1)
    .getValues().map(r => r[0] === 1);
  const needsWeighting = weightFlags.some(Boolean);

  // 「廃棄+清掃」（廃棄＋コンテナ掃除の合計）の計算に使う行位置を、
  // 工程キーワードの検出結果から特定する（日次側15行目・月次サマリ側36行目に相当）
  // ※ keywords[k] は候補文字列の配列なので、その中に該当名称が含まれる行を探す
  const wasteIdx = keywords.findIndex(candidates => candidates.includes("廃棄"));
  const cleanIdx = keywords.findIndex(candidates => candidates.includes("コンテナ掃除"));
  if (wasteIdx === -1 || cleanIdx === -1) {
    throw new Error(`「廃棄+清掃」の計算に必要な工程キーワード（廃棄／コンテナ掃除）が${OUTPUT_SHEET_NAME}シートに見つかりません`);
  }
  const dailyWasteRow = OUTPUT_KEYWORD_START_ROW + wasteIdx;
  const dailyCleanRow = OUTPUT_KEYWORD_START_ROW + cleanIdx;
  const dailyWasteCleanRow = outputRateRow + 1; // 15行目相当

  // 基準菌床数（係数1.0となる菌床数）は稼働コンテナ数シートA1セルの先頭の数値から取得する
  let baseBeds = null;
  if (needsWeighting) {
    baseBeds = extractBaseBeds(outputSheet, OUTPUT_BASE_BEDS_CELL);
  }

  // ── 可視行のみ抽出（栽培管理シート） ──────────────────
  const visibleRowOffsets = [];
  for (let row = DATA_START_ROW; row <= dataEndRow; row++) {
    if (!sheet.isRowHiddenByUser(row) && !sheet.isRowHiddenByFilter(row)) {
      visibleRowOffsets.push(row - DATA_START_ROW);
    }
  }

  // ── データ取得（栽培管理シート：コンテナ行の右側エリア）────
  const allData = sheet.getRange(
    DATA_START_ROW, DATA_START_COL,
    dataEndRow - DATA_START_ROW + 1, numCols
  ).getValues();

  const headerDates = sheet.getRange(HEADER_DATE_ROW, DATA_START_COL, 1, numCols)
    .getValues()[0];

  // ── 栽培管理シートからの読み取りはここで終わり。
  //   このあとは書き込み処理（時間のかかる部分）が続くため、
  //   表示が栽培管理シートに留まったままにならないよう、改めて
  //   稼働コンテナ数シートへ表示を戻しておく。
  SpreadsheetApp.getActiveSpreadsheet().setActiveSheet(outputSheet);

  // ── ステップ2：書き込み先（稼働コンテナ数）シートの他の構造（月次サマリ・コピー用）を検出 ─
  const outputSummaryHeaderRow = findLabelRow(
    outputSheet, OUTPUT_LABEL_COL, outputRateRow + 1,
    v => v.includes(SUMMARY_HEADER_KEYWORD),
    `「${SUMMARY_HEADER_KEYWORD}」の見出し行が見つかりません（${OUTPUT_SHEET_NAME}シート）`
  );
  const outputSummaryStartRow = outputSummaryHeaderRow + 1;

  const outputCopyHeaderRow = findLabelRow(
    outputSheet, OUTPUT_FLAG_COL, outputSummaryStartRow,
    v => v.includes(COPY_HEADER_KEYWORD),
    `「${COPY_HEADER_KEYWORD}」の見出し行が見つかりません（${OUTPUT_SHEET_NAME}シート）`
  );
  const outputCopyStartRow = outputCopyHeaderRow; // 見出し行自体が1件目のデータ行

  // 月次サマリ内（工程行＋稼働コンテナ数合計行）の転記フラグ（A列=1）を読み取る
  // ※ このA列はスクリプトが書き込むものではなく、あらかじめ手入力されている前提
  const copyFlagCount = keywords.length + 1; // 工程行 + 稼働コンテナ数合計行
  const copyFlags = outputSheet.getRange(outputSummaryStartRow, OUTPUT_FLAG_COL, copyFlagCount, 1)
    .getValues().map(r => r[0] === 1);
  const copyRowCount = copyFlags.filter(Boolean).length;

  // ── ステップ3：起動後、C列以降の管理対象行を一旦クリアする ──
  // ※ 1行目（日付ミラー）・outputSummaryHeaderRow（締め日）は、このあとの処理で
  //   必ず数式が丸ごと上書きされるため、先にクリアしても問題ない。
  //   むしろ、以前の実行より対象期間が短くなった場合に、右側へ古いデータが
  //   残り続けてしまうことを防ぐ効果がある。
  // ※ 連続した行はまとめて1回のクリア呼び出しにする（1行ずつ個別に呼ぶと、
  //   列数の多いシートで実行時間が長くなり、実行がなかなか終わらない原因になるため）。
  clearManagedRowBlocks(outputSheet, [
    [OUTPUT_HEADER_DATE_ROW, OUTPUT_HEADER_DATE_ROW],                     // 1行目：日付ミラー
    [OUTPUT_KEYWORD_START_ROW, outputRateRow],                            // 2〜14行目：工程発生回数＋稼働コンテナ数＋コンテナ稼働率
    [dailyWasteCleanRow, dailyWasteCleanRow],                             // 15行目：廃棄+清掃
    [outputSummaryHeaderRow, outputSummaryHeaderRow],                     // 20行目：月次サマリ締め日
    [outputSummaryStartRow, outputSummaryStartRow + keywords.length + 2], // 21〜34行目：月次サマリ本体
    [outputSummaryStartRow + keywords.length + 4, outputSummaryStartRow + keywords.length + 4], // 36行目：月次サマリ側の廃棄+清掃
    [outputCopyStartRow, outputCopyStartRow + copyRowCount - 1],          // 40〜46行目：コピー用
  ]);

  // ── ① 日付ミラー（稼働コンテナ数シートの1行目に、栽培管理シートの日付を反映）──
  const dateMirrorFormulas = [];
  for (let col = DATA_START_COL; col <= dataEndCol; col++) {
    dateMirrorFormulas.push(`='${sheet.getName()}'!${columnToLetter(col)}${HEADER_DATE_ROW}`);
  }
  outputSheet.getRange(OUTPUT_HEADER_DATE_ROW, OUTPUT_DATA_START_COL, 1, numCols)
       .setFormulas([dateMirrorFormulas])
       .setNumberFormat(OUTPUT_DATE_FORMAT);

  // ── ② 作業工程の発生回数（可視行のみ、優先順位マッチ＋1セル1カウント）──
  // 重み付けフラグが1の工程のみ、+1ではなく+該当コンテナの作業量係数
  // （セル文字列に含まれる菌床数÷基準菌床数）で加算する。
  // フラグが空白／1以外の工程は従来通り単純に+1する
  const countResult = keywords.map(() => new Array(numCols).fill(0));

  for (const rowOffset of visibleRowOffsets) {
    const rowCoeffs = needsWeighting ? computeRowCoefficients(allData[rowOffset], baseBeds) : null;
    for (let c = 0; c < numCols; c++) {
      const cell = String(allData[rowOffset][c]);
      if (cell === "" || cell === "undefined") continue;
      for (let k = 0; k < keywords.length; k++) {
        if (keywords[k].length > 0 && keywords[k].some(name => cell.includes(name))) {
          countResult[k][c] += weightFlags[k] ? rowCoeffs[c] : 1;
          break;
        }
      }
    }
  }

  // 書き込みは日付×工程セル単位で小数第1位に四捨五入
  const roundedCountResult = countResult.map(row => row.map(round1));
  outputSheet.getRange(OUTPUT_KEYWORD_START_ROW, OUTPUT_DATA_START_COL, keywords.length, numCols)
       .setValues(roundedCountResult)
       .setNumberFormat("0.#"); // 整数値は小数点以下を表示しない（以前の書式が残らないよう毎回上書き）

  // ── ③ 日別稼働コンテナ数（可視行のみ）──────────────────
  const activeCount = new Array(numCols).fill(0);

  for (let c = 0; c < numCols; c++) {
    for (const rowOffset of visibleRowOffsets) {
      const cell = String(allData[rowOffset][c]).trim();
      if (cell !== "" && cell !== "undefined") {
        activeCount[c]++;
      }
    }
  }

  outputSheet.getRange(outputTallyRow, OUTPUT_DATA_START_COL, 1, numCols)
       .setValues([activeCount])
       .setNumberFormat("0.#");

  // ── ③-2 コンテナ稼働率（稼働コンテナ数シートB1＝総コンテナ数を分母にする）─
  const rateFormulas = [];
  for (let col = OUTPUT_DATA_START_COL; col < OUTPUT_DATA_START_COL + numCols; col++) {
    rateFormulas.push(`=${columnToLetter(col)}${outputTallyRow}/$${OUTPUT_TOTAL_CONTAINER_CELL.replace(/(\d+)/, "$$$1")}`);
  }
  outputSheet.getRange(outputRateRow, OUTPUT_DATA_START_COL, 1, numCols)
       .setFormulas([rateFormulas])
       .setNumberFormat("0.0%");

  // ── ③-3 廃棄+清掃（廃棄の値 ＋ コンテナ掃除の値）──────────
  const wasteCleanFormulas = [];
  for (let col = OUTPUT_DATA_START_COL; col < OUTPUT_DATA_START_COL + numCols; col++) {
    const colLetter = columnToLetter(col);
    wasteCleanFormulas.push(`=${colLetter}${dailyWasteRow}+${colLetter}${dailyCleanRow}`);
  }
  outputSheet.getRange(dailyWasteCleanRow, OUTPUT_DATA_START_COL, 1, numCols)
       .setFormulas([wasteCleanFormulas])
       .setNumberFormat("0.#");

  // ── ④ 月度サマリ（毎月10日締め。前月11日〜当月10日）──────
  const totalContainers = Number(outputSheet.getRange(OUTPUT_TOTAL_CONTAINER_CELL).getValue());

  // 日付列を「締め日（当月10日 or 翌月10日）」でグルーピング
  const periodMap = new Map();
  for (let c = 0; c < numCols; c++) {
    const d = headerDates[c];
    if (!(d instanceof Date)) continue;
    const periodEnd = getPeriodEndDate(d);
    const key = periodEnd.getTime();
    if (!periodMap.has(key)) periodMap.set(key, { end: periodEnd, cols: [] });
    periodMap.get(key).cols.push(c);
  }
  const periods = Array.from(periodMap.values()).sort((a, b) => a.end - b.end);

  const outputDataStartCell = `${columnToLetter(OUTPUT_DATA_START_COL)}${OUTPUT_HEADER_DATE_ROW}`; // 通常 "C1"

  periods.forEach((period, i) => {
    const summaryCol = OUTPUT_DATA_START_COL + i; // 期間ごとに右方向へ列を積む

    // 工程ごとの期間合計（重み付き値の合計。日付×工程セルと同様に小数第1位で四捨五入）
    const workSums = keywords.map((_, k) => {
      let sum = 0;
      for (const c of period.cols) sum += countResult[k][c];
      return round1(sum);
    });

    // 稼働コンテナ数合計
    let containerSum = 0;
    for (const c of period.cols) containerSum += activeCount[c];

    // 稼働日数（データが存在する日数。カレンダー日数ではない）
    let activeDays = 0;
    for (const c of period.cols) {
      if (activeCount[c] > 0) activeDays++;
    }

    // コンテナ稼働率 = 稼働コンテナ数合計 / (総コンテナ数 × 稼働日数)
    const containerRate = (totalContainers > 0 && activeDays > 0)
      ? containerSum / (totalContainers * activeDays)
      : 0;

    // 見出し行（締め日）：先頭列は稼働コンテナ数シート自身のC1（データ開始日）を参照して
    // 10日締め日を算出する数式、それ以降は直前の列の締め日から1ヶ月後（=EDATE）を辿る数式。
    const headerFormula = (i === 0)
      ? `=DATE(YEAR(${outputDataStartCell}), MONTH(${outputDataStartCell}) + IF(DAY(${outputDataStartCell})<=10, 0, 1), 10)`
      : `=EDATE(${columnToLetter(summaryCol - 1)}${outputSummaryHeaderRow}, 1)`;
    outputSheet.getRange(outputSummaryHeaderRow, summaryCol)
         .setFormula(headerFormula)
         .setNumberFormat(OUTPUT_DATE_FORMAT);

    const summaryData = [
      ...workSums.map(v => [v]),   // 工程ごとの合計
      [containerSum],               // 稼働コンテナ数合計
      [containerRate],              // コンテナ稼働率
      [activeDays],                 // 稼働日数
    ];

    outputSheet.getRange(outputSummaryStartRow, summaryCol, summaryData.length, 1)
         .setValues(summaryData);

    // 工程ごとの合計行・稼働コンテナ数合計行は整数値は小数点以下を表示しない
    outputSheet.getRange(outputSummaryStartRow, summaryCol, keywords.length + 1, 1)
         .setNumberFormat("0.#");

    // コンテナ稼働率の行だけパーセント書式
    outputSheet.getRange(outputSummaryStartRow + keywords.length + 1, summaryCol)
         .setNumberFormat("0.0%");

    // ── 月次サマリ側の廃棄+清掃（廃棄の値 ＋ コンテナ掃除の値）──
    const summaryWasteRow = outputSummaryStartRow + wasteIdx;
    const summaryCleanRow = outputSummaryStartRow + cleanIdx;
    const summaryWasteCleanRow = outputSummaryStartRow + keywords.length + 4; // 36行目相当
    const summaryColLetter = columnToLetter(summaryCol);
    outputSheet.getRange(summaryWasteCleanRow, summaryCol)
         .setFormula(`=${summaryColLetter}${summaryWasteRow}+${summaryColLetter}${summaryCleanRow}`)
         .setNumberFormat("0.#");

    // ── ⑤ コピー用エリアへの転記（A列フラグが立っている工程＋稼働コンテナ数合計のみ）──
    const summaryValuesForCopy = [...workSums, containerSum]; // 工程分 + 稼働コンテナ数合計
    const copyValues = [];
    for (let idx = 0; idx < summaryValuesForCopy.length; idx++) {
      if (copyFlags[idx]) copyValues.push([summaryValuesForCopy[idx]]);
    }
    if (copyValues.length > 0) {
      outputSheet.getRange(outputCopyStartRow, summaryCol, copyValues.length, 1)
           .setValues(copyValues)
           .setNumberFormat("0.#");
    }
  });
}

// ── ステップ0：構造検出ヘルパー群（読み取り元：栽培管理シート）─

// 日付行（HEADER_DATE_ROW）を右方向にスキャンし、日付が入っている最後の列を返す
function detectDataEndCol(sheet) {
  const lastCol = sheet.getLastColumn();
  const values = sheet.getRange(HEADER_DATE_ROW, DATA_START_COL, 1, lastCol - DATA_START_COL + 1)
    .getValues()[0];
  let endCol = DATA_START_COL - 1;
  for (let i = 0; i < values.length; i++) {
    if (values[i] instanceof Date) endCol = DATA_START_COL + i;
  }
  if (endCol < DATA_START_COL) {
    throw new Error(`${HEADER_DATE_ROW}行目に日付データが見つかりません`);
  }
  return endCol;
}

// コンテナ番号列（CONTAINER_NO_COL）を下方向にスキャンし、データが続く最後の行を返す
function detectDataEndRow(sheet) {
  const lastRow = sheet.getLastRow();
  const values = sheet.getRange(DATA_START_ROW, CONTAINER_NO_COL, lastRow - DATA_START_ROW + 1, 1)
    .getValues();
  let endRow = DATA_START_ROW - 1;
  for (let i = 0; i < values.length; i++) {
    if (values[i][0] === "" || values[i][0] === null) break;
    endRow = DATA_START_ROW + i;
  }
  if (endRow < DATA_START_ROW) {
    throw new Error(`${columnToLetter(CONTAINER_NO_COL)}列目にコンテナ番号データが見つかりません`);
  }
  return endRow;
}

// ── ステップ1：構造検出ヘルパー群（書き込み先：稼働コンテナ数シート）─

// OUTPUT_KEYWORD_START_ROW（B2）から下方向にスキャンし、
// TALLY_LABEL（「稼働コンテナ数」）に出会うまでの文字列を工程キーワードとして収集する
// ※ 1セルに「芽待ち/成長待ち」のように「/」（全角／も可）区切りで複数名称を
//   書いておくと、そのいずれかが出現した場合にまとめて1工程としてカウントする。
//   そのため keywords[k] は文字列ではなく「候補文字列の配列」として返す。
function detectOutputKeywordSection(outputSheet) {
  const lastRow = outputSheet.getLastRow();
  const raw = outputSheet.getRange(
    OUTPUT_KEYWORD_START_ROW, OUTPUT_LABEL_COL,
    Math.max(lastRow - OUTPUT_KEYWORD_START_ROW + 1, 1), 1
  ).getValues();

  const keywords = [];
  for (let i = 0; i < raw.length; i++) {
    const v = String(raw[i][0]).trim();
    if (v === TALLY_LABEL) {
      return { keywords, tallyRow: OUTPUT_KEYWORD_START_ROW + i };
    }
    if (v === "") {
      throw new Error(`工程キーワード列挙中に空白行があります（${OUTPUT_SHEET_NAME}シート ${OUTPUT_KEYWORD_START_ROW + i}行目）`);
    }
    keywords.push(splitKeywordCandidates(v));
  }
  throw new Error(`「${TALLY_LABEL}」の行が見つかりません（${OUTPUT_SHEET_NAME}シート）`);
}

// キーワード欄の文字列を「/」（半角・全角どちらも可）で分割し、
// 前後の空白を取り除いた候補文字列の配列を返す。
// 例："芽待ち/成長待ち" → ["芽待ち","成長待ち"]　"芽待ち／成長待ち"（全角）も同様に対応
// 区切りが無い通常の工程名（例："収穫"）は要素数1の配列になる。
function splitKeywordCandidates(raw) {
  const normalized = String(raw).trim().replace(/／/g, "/");
  return normalized.split("/").map(s => s.trim()).filter(s => s !== "");
}

// 指定セルの文字列から、先頭の2〜4桁の数値（基準菌床数）を抽出する
// 例："2520 重み付" → 2520
function extractBaseBeds(outputSheet, cellA1) {
  const raw = String(outputSheet.getRange(cellA1).getValue()).trim();
  const m = raw.match(/^(\d{2,4})/);
  if (!m) {
    throw new Error(`基準菌床数セル（${OUTPUT_SHEET_NAME}!${cellA1}）の値「${raw}」から数値を取得できません`);
  }
  return Number(m[1]);
}

// ── 起動後のクリア処理（連続行をまとめて1回でクリアする版）──────
// blocks は [開始行, 終了行(含む)] の配列。各ブロックにつき1回だけ
// getRange(...).clearContent() を呼ぶことで、API呼び出し回数を最小限に抑える。
// ※ 1行ずつ個別にクリアすると、列数の多いシートでは実行時間が大きく伸び、
//   実行がなかなか終わらない（フリーズしたように見える）原因になるため、
//   連続する行は必ずまとめて1回で処理する。
// ※ これから analyzeSchedule が書き込む範囲だけでなく、シートの最終列までを
//   対象にすることで、以前の実行より対象期間が短くなった場合に、右側に
//   残ってしまう古いデータもあわせて消去する。
function clearManagedRowBlocks(outputSheet, blocks) {
  const lastCol = outputSheet.getLastColumn();
  if (lastCol < OUTPUT_DATA_START_COL) return;
  const numColsToClear = lastCol - OUTPUT_DATA_START_COL + 1;
  blocks.forEach(([startRow, endRow]) => {
    const numRows = endRow - startRow + 1;
    if (numRows <= 0) return;
    outputSheet.getRange(startRow, OUTPUT_DATA_START_COL, numRows, numColsToClear).clearContent();
  });
}

// ── 汎用ラベル検索ヘルパー（書き込み先：稼働コンテナ数シートで使用）──
// 指定列を startRow から下方向へスキャンし、matchFn が true を返す最初の行番号を返す。
// 見つからなければ errorMessage で例外を投げる。
function findLabelRow(sheet, col, startRow, matchFn, errorMessage) {
  const lastRow = sheet.getLastRow();
  const values = sheet.getRange(startRow, col, Math.max(lastRow - startRow + 1, 1), 1).getValues();
  for (let i = 0; i < values.length; i++) {
    const v = String(values[i][0]).trim();
    if (v !== "" && matchFn(v)) {
      return startRow + i;
    }
  }
  throw new Error(errorMessage);
}

// 日付から締め日（当月10日 or 翌月10日）を計算する
// 毎月10日締め：前月11日〜当月10日を1期間とする
function getPeriodEndDate(date) {
  const y = date.getFullYear();
  const m = date.getMonth();
  const d = date.getDate();
  if (d <= 10) {
    return new Date(y, m, 10);
  }
  return new Date(y, m + 1, 10);
}

// ── 作業量係数（重み付け）────────────────────────────────
// 1行（1コンテナ）分のセル配列から、各列（日付）の係数を算出する。
// 係数 ＝ そのセルが属する栽培サイクルの菌床数 ÷ baseBeds（基準菌床数）
//   1. 自セルから左方向に遡り、途中で別サイクルの「廃棄」を挟まずに
//      最初に見つかる「菌床入れ」の菌床数を採用する
//   2. 見つからない場合は、右方向で最初に見つかる「廃棄」の菌床数を採用する
//   3. どちらも見つからない場合は、菌床数として baseBeds 自体を採用する
//      （結果的に係数は baseBeds ÷ baseBeds = 1.0 になる）
function computeRowCoefficients(rowValues, baseBeds) {
  const n = rowValues.length;
  const markers = []; // { col, type: "in" | "out", beds }
  for (let c = 0; c < n; c++) {
    const text = rowValues[c] === null ? "" : String(rowValues[c]);
    const inMatch = text.match(BEDS_IN_PATTERN);
    if (inMatch) { markers.push({ col: c, type: "in", beds: Number(inMatch[1]) }); continue; }
    const outMatch = text.match(BEDS_OUT_PATTERN);
    if (outMatch) { markers.push({ col: c, type: "out", beds: Number(outMatch[1]) }); }
  }

  const coeffs = new Array(n).fill(1.0);
  for (let c = 0; c < n; c++) {
    let beds = leftScanForBeds(markers, c);
    if (beds === null) beds = rightScanForBeds(markers, c);
    // 見つからない場合は、分子として baseBeds 自体を採用する（結果的に係数は1.0）
    coeffs[c] = (beds === null) ? (baseBeds / baseBeds) : (beds / baseBeds);
  }
  return coeffs;
}

// 自セル(col=c)を含めて左方向に遡り、別サイクルの「廃棄」を跨がずに
// 見つかる直近の「菌床入れ」の菌床数を返す。見つからなければ null
function leftScanForBeds(markers, c) {
  let idx = -1;
  for (let i = 0; i < markers.length; i++) {
    if (markers[i].col > c) break;
    idx = i;
  }
  if (idx === -1) return null; // c以前にマーカーが一つもない

  const m = markers[idx];
  if (m.type === "in") return m.beds; // 自セルが菌床入れ、または既に見つかっている

  // m.type === "out"：自セルがちょうど廃棄セルの場合は「跨いだ」扱いにせず、
  // そのサイクルを開始した直前の菌床入れを見る
  if (m.col === c) {
    const prev = markers[idx - 1];
    return (prev && prev.type === "in") ? prev.beds : null;
  }
  return null; // 自セルより前で別サイクルの廃棄を跨いでいる
}

// 自セル(col=c)を含めて右方向に、最初に見つかる「廃棄」の菌床数を返す。
// 見つからなければ null
function rightScanForBeds(markers, c) {
  for (const m of markers) {
    if (m.col >= c && m.type === "out") return m.beds;
  }
  return null;
}

// 小数第1位に四捨五入
function round1(value) {
  return Math.round(value * 10) / 10;
}

// ── ユーティリティ：列番号 → A1記法の列文字 ──────────────
function columnToLetter(col) {
  let result = "";
  while (col > 0) {
    const r = (col - 1) % 26;
    result = String.fromCharCode(65 + r) + result;
    col = Math.floor((col - 1) / 26);
  }
  return result;
}

// ── 「栽培管理」シートを開いたら本日の日付列へジャンプする ──
// ※ onOpen という名前は下記メニュー登録用 onOpen と重複するため、
//    こちらは別名の関数にして、onOpen から呼び出す形にする
// ※ このシートに限っては前回位置の復元は行わず、常に本日の日付列を優先する
// ※ 先月1日より前の列を非表示にする
// ★2026/10/16 変更（高速化 B）：
//   以前は開くたびに「日付データ列をすべて再表示 → 先月1日より前を非表示」を
//   やり直していたが、隠す範囲は通常月に1回しか変わらないため、
//   今の表示状態が正しければ列の表示・非表示には触れない。
//   状態の確認は次の3点だけで行う（列ごとに全部調べると、かえって遅くなるため）。
//     ・D列（データ開始列）が非表示になっているか
//     ・先月1日の1列手前が非表示になっているか
//     ・先月1日の列が表示されているか
//   どれか1つでも合わなければ、従来どおり全列再表示 → 非表示をやり直す。
function jumpToTodayColumn() {
  const ss = SpreadsheetApp.getActive();
  const sheetName = SHEETS[0]; // 実際のシート名："栽培管理"
  const sht = ss.getSheetByName(sheetName);
  if (!sht) return;

  ss.setActiveSheet(sht);

  const lastCol = sht.getLastColumn();

  // 1行目（日付行）を走査し、今日の日付・先月1日の日付が入っている列を検索する
  // （非表示の列も getValues で読めるため、表示状態を変える前に読んでよい）
  const dateRow = sht.getRange(HEADER_DATE_ROW, 1, 1, lastCol).getValues()[0];

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const firstOfMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1); // 先月の1日

  let todayCol = -1;
  let firstOfMonthCol = -1;

  for (let i = 0; i < dateRow.length; i++) {
    const d = dateRow[i];
    if (d instanceof Date) {
      const dd = new Date(d);
      dd.setHours(0, 0, 0, 0);
      if (+dd === +today) {
        todayCol = i + 1; // 1始まりの列番号
      }
      if (+dd === +firstOfMonth) {
        firstOfMonthCol = i + 1;
      }
    }
  }

  if (todayCol === -1) return; // 今日の日付列が見つからなければ何もしない（列の表示状態も変えない）

  // ── 先月1日より前の列を非表示にする（状態が正しくないときだけ）──
  if (firstOfMonthCol !== -1 && firstOfMonthCol > DATA_START_COL) {
    const alreadyOk =
      sht.isColumnHiddenByUser(DATA_START_COL) &&        // D列が非表示
      sht.isColumnHiddenByUser(firstOfMonthCol - 1) &&   // 先月1日の1列手前が非表示
      !sht.isColumnHiddenByUser(firstOfMonthCol);        // 先月1日の列が表示

    if (!alreadyOk) {
      // これまでに非表示にした「日付データ列」だけを再表示してから、改めて非表示にする
      // ※ A〜C列（フラグ・ラベル・コンテナ番号など、ユーザーが手動管理する列）には触れない
      sht.showColumns(DATA_START_COL, lastCol - DATA_START_COL + 1);
      sht.hideColumns(DATA_START_COL, firstOfMonthCol - DATA_START_COL);
      SpreadsheetApp.flush();
    }
  }

  // ── スクロール位置を調整する（今日の列が画面の左寄りに来るように）──
  // 一度、今日より右側のセルを選んで画面を右へ送り、そのあと今日のセルを選ぶ
  const farCol = Math.min(todayCol + 17, lastCol);
  sht.getRange(HEADER_WEEKDAY_ROW, farCol).activate();
  SpreadsheetApp.flush();

  sht.getRange(HEADER_WEEKDAY_ROW, todayCol).activate();
}

// ── 「稼働コンテナ数」シートの月次サマリを、本日基準で「当月−1か月」の
//    列が先頭に来る位置までスクロールする ──
// ※ 過去の列を非表示にはしない（シート全体のスクロール位置だけを調整する）
// ※ 稼働コンテナ数シートの構造検出に失敗した場合は、何もせず静かに終了する
//    （この機能はあくまで表示上の利便性のためであり、失敗しても集計処理自体は妨げない）
// ★2026/10/16 変更（高速化 A）：開くとき（onOpen）には呼ばず、集計実行時（analyzeAll）だけ呼ぶ
function jumpToLatestSummaryColumn() {
  const ss = SpreadsheetApp.getActive();
  const outputSheet = ss.getSheetByName(OUTPUT_SHEET_NAME);
  if (!outputSheet) return;

  let summaryHeaderRow;
  try {
    const keywordSection = detectOutputKeywordSection(outputSheet);
    const outputRateRow = keywordSection.tallyRow + 1;
    summaryHeaderRow = findLabelRow(
      outputSheet, OUTPUT_LABEL_COL, outputRateRow + 1,
      v => v.includes(SUMMARY_HEADER_KEYWORD),
      "月次サマリ見出しが見つかりません"
    );
  } catch (e) {
    return; // 構造を検出できない場合は何もしない
  }

  const lastCol = outputSheet.getLastColumn();
  if (lastCol < OUTPUT_DATA_START_COL) return;

  const headerRowValues = outputSheet
    .getRange(summaryHeaderRow, OUTPUT_DATA_START_COL, 1, lastCol - OUTPUT_DATA_START_COL + 1)
    .getValues()[0];

  // 「当月−1か月」の年・月を求める
  const today = new Date();
  const targetDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const targetYear = targetDate.getFullYear();
  const targetMonth = targetDate.getMonth();

  let targetCol = -1;
  for (let i = 0; i < headerRowValues.length; i++) {
    const d = headerRowValues[i];
    if (d instanceof Date && d.getFullYear() === targetYear && d.getMonth() === targetMonth) {
      targetCol = OUTPUT_DATA_START_COL + i;
      break;
    }
  }
  if (targetCol === -1) return; // 該当月の列が見つからなければ何もしない

  ss.setActiveSheet(outputSheet);

  // 一度、対象列より右側の列をアクティブにして画面を右方向へスクロールさせておく
  const farCol = Math.min(targetCol + 17, lastCol);
  outputSheet.getRange(summaryHeaderRow, farCol).activate();
  SpreadsheetApp.flush();

  // 改めて対象列をアクティブにする（右側から左方向へスクロールする形になるため、
  // 対象列が画面左端付近に表示される。シート全体の列位置なので、
  // 月次サマリ・コピー用エリアも含めて同じ列位置に揃って表示される）
  outputSheet.getRange(summaryHeaderRow, targetCol).activate();
}

// ── メニュー設定（1ファイル1拠点のためメニューは1項目のみ）────
// ※ 同じプロジェクト内に、別名の onOpen 相当の処理がある場合、
//    GASは同名関数の後勝ちになり片方が無視されるため、onOpen はこのファイルの1つだけにすること。
// ※ 「栽培管理」シートは常に本日の日付列を優先するため、restoreLastPosition は呼ばない。
// ★2026/10/16 変更（高速化 A）：
//   ・稼働コンテナ数シートの月次サマリへのスクロール（jumpToLatestSummaryColumn）は呼ばない
//     （集計実行時だけ行う）。シートの切り替えが「栽培管理」への1回だけになる。
//   ・jumpToTodayColumn が栽培管理シートを表示するため、最後のシート切り替えも不要になった。
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("📊 栽培計画／実績 分析")
    .addItem("栽培計画／実績 分析を実行", "analyzeAll")
    .addToUi();

  // 「栽培管理」シート：本日の日付列へ
  // 権限エラー（列の非表示/再表示に編集権限が必要）などで失敗しても止まらないよう try/catch で保護する。
  try {
    jumpToTodayColumn();
  } catch (e) {
    // 表示位置調整の失敗は無視する（権限不足等で列の表示切替ができない場合など）
    // 念のため、栽培管理シートを表示した状態にはしておく
    try {
      const ss = SpreadsheetApp.getActive();
      const mainSheet = ss.getSheetByName(SHEETS[0]);
      if (mainSheet) ss.setActiveSheet(mainSheet);
    } catch (e2) { /* 無視 */ }
  }
}