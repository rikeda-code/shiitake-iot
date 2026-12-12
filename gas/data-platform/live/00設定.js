// ── 工程表（拠点ごと）──
// 鹿沼は工程表なし（開始・終了は手入力）
var 工程表 = {
  'いなべ': { id: '1X8RMzKwg_DoVMogqCRh78bcqecVgHzvRWc5FeKc1TPM', tab: '栽培管理' },
  '群馬':   { id: '12Xa_bkHE5tw9-YgGPIONzAj9ex3jr0Au-3B1k6DSZDY', tab: '栽培管理' },
  '南丹':   { id: '1WBnGT3tkVfGhDJ7OZ2mZE4Juvd-t7le68bUlVRHGIeM', tab: '栽培管理' }
};

// ── 担当号機（拠点ごと）──
var 担当号機 = {
  'いなべ': '1TWOwAAFlV4ufYwaicbWGZ_Agv3ZF-rbDXZQDxYqHAiQ',
  '群馬':   '1oNBFKF2_mRCqs3uxHXwjCQP3ymLY42nyzTYtpRzXM0A',
  '南丹':   '1bAdmTLPGtwn6JH6C16m2nzr3RJhZpgAuSMaVtIL1aRc',
  '鹿沼':   '18it-bRqgO_kcC828X8QRJy_ox9KzZxKr7Ze2DCheZpk'
};

// ── 月次収穫管理表の置き場（拠点ごと・年度フォルダを複数指定）──
var 月次フォルダ = {
  'いなべ': ['1AQ36p9eLXnG8KMLgQl9FFUGfVmeeoTcv', '1M8Js0h-X-P651D3QAPekmfOtJ9OVpnaX'],
  '群馬':   ['1v7TWHjBME4_hRKCvqWvrGqUiyK-KapnG', '1bYkJJ9OcykXpylY9RUfdoPaCYtAvnHiK'],
  '南丹':   ['1-eev6WX19OOW8w9MmP1oOrQqX8MTaE1Q', '1VZMJgdEG1ED5WmSjKlMoPhI87AaADTkG'],
  '鹿沼':   ['1pN6z4Pcj4NqU80SPtoFqkQLPZMkteOXq', '1s6AVvI5A0w4t03GC8xnXlsfN7Yo3O0oZ']
};

// 取り込まないファイル名（テンプレートやコピーを拾わないため）
// 2026-10-20: 「切替用」を追加。いなべの10/20切替用コピーが10月分と二重計上されたため。
//   実際に切替用ファイルへ移行する日には、逆に旧10月ファイルを除外すること。
var 除外名 = /コピー|廃棄追加版|バックアップ|バックアプ|原本|テンプレ|旧|test|テスト|サンプル|切替用/i;

// ファイルを開くかどうかの粗い判定。実際の対象期間は明細側の日付で絞る。
// （月次ファイルは前月末に作られるため、作成日で期間を切ると9月分が落ちる）
var 取込開始 = new Date(2025, 6, 1);

// ── 今月の収穫管理表（参照用）──
var 月次今月 = {
  'いなべ': '1h22Nr_rrzRWMwHF6u7d2tuZXC_YM2f3MWKaSE-UUW1k',
  '群馬':   '1j40ZnXmxXqu8yl61b1WT7pPGgdRFEBn-yH6gyjtI6OY',
  '南丹':   '145crEPEFCWn5-ND2uvLaR_Q3FChEGMx8s_LcS8dKG9U',
  '鹿沼':   '1GUyjKSObLO1mBsKk6OQVkd3C2zIK6xUvE9KKlqht6eo'
};

// ── 検証用のコピー ──
var 検証用 = {
  '収穫管理表': '18VUOmhBAhBksr0fX8N5pIM-s6OcpUKLtZ3yR-pqojwo',
  '担当号機':   '14haOPMjDn9g07RIXxVErIPTkJUJuCUQ6Q5jexAyp96s'
};

// ── ロット記号 ──
var ロット名 = { ta: '七河L3', za: '自社菌床', oa: '七河L1' };

// ── 工程表セルの解釈ルール（具体的なものを先に）──
var RULES = [
  { t: '開始',   re: /菌床入れ\s*([0-9,]+)/ },
  // 南丹は自社菌床の投入を「ta自社菌床420」と書く。頭文字に関係なく自社菌床として扱う
  { t: '開始',   re: /自社菌床\s*([0-9,]+)/, 記号: 'za' },
  // 「oa廃棄」のように数字が無くても、廃棄と付いていればサイクル終了
  { t: '終了',   re: /廃棄\s*([0-9,]*)/ },
  { t: '収穫',   re: /([0-9]+)回目収穫(?:\s*\(([0-9]*)\))?/ },
  { t: '散水止', re: /散水止め/ },
  { t: '注水',   re: /注水/ },
  { t: '散水',   re: /散水(?!止)/ },
  { t: '芽かき', re: /芽かき/ },
  { t: '培養',   re: /培養\s*\(([0-9]+)\)/ },
  { t: '芽待ち', re: /芽待ち\s*\(([0-9]+)\)/ },
  { t: '成長待', re: /成長待ち\s*\(([0-9]+)\)/ },
  { t: '点検',   re: /コンテナ点検/ },
  { t: '掃除',   re: /コンテナ掃除/ }
];

// ── 8区分 ──
var 区分 = ['秀M', '優M', '秀L', '優L', '秀2L', '優2L', '袋1', '袋2'];

// 旧5列（S秀/M秀/L秀/優/規格外品）を8区分のどこに入れるか
var 旧新対応 = { 0: '秀M', 1: '秀L', 2: '秀2L', 3: '袋1', 4: '袋2' };

// ── 号機番号の正規化 ──
// 「2-4」のような複合番号をスプレッドシートが日付に変換してしまうため、
// 日付型・シリアル値のどちらで入っていても「月-日」の形に戻して号機番号として扱う。
// 「12」のような単純な番号はそのまま。それ以外（空欄・文言など）は空文字を返す。
function 号機正規化_(raw) {
  if (raw == null || raw === '') return '';
  if (Object.prototype.toString.call(raw) === '[object Date]') {
    return (raw.getMonth() + 1) + '-' + raw.getDate();
  }
  if (typeof raw === 'number' && raw > 1000) {   // 1899-12-30起点のシリアル値
    var d = new Date(Date.UTC(1899, 11, 30) + Math.round(raw) * 86400000);
    return (d.getUTCMonth() + 1) + '-' + d.getUTCDate();
  }
  var s = String(raw).trim();
  return /^[0-9]+(-[0-9]+)?$/.test(s) ? s : '';
}
