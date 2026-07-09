// 額面年収(手取り前の総支給額)から手取り額を概算するための、年収帯ごとの
// 平均手取り率テーブル。税金・社会保険料は累進的なため、年収が上がるほど
// 手取り率は下がる。ここでの数値は制度計算ではなく、家計計画用の概算値。
// docs/IMPROVEMENTS.md の方針に従い、出典・URL・取得日を記録する。
// 金額の単位は万円/年。

const deepFreeze = (value) => {
  if (value && typeof value === "object") Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
};

export const NET_INCOME_RATE_TABLE = deepFreeze({
  retrievedAt: "2026-07-09",
  source: "給与所得の手取り早見表等の一般的な概算値（マネーフォワード クラウド給与ほか）",
  sourceUrl: "https://biz.moneyforward.com/payroll/basic/50743/",
  note:
    "会社員（給与所得者）を想定した、年収帯ごとの平均手取り率の概算値。" +
    "実際の手取りは扶養人数・各種控除・居住する自治体の税率等により変わるため、" +
    "ここでの数値はあくまで生活設計用の目安であり、正確な税額計算ではない。" +
    "年収の単位は万円/年。",
  // 年収(万円) → 平均手取り率。この点をアンカーとして線形補間する。
  brackets: [
    { grossManYen: 300, ratio: 0.82 },
    { grossManYen: 500, ratio: 0.8 },
    { grossManYen: 700, ratio: 0.77 },
    { grossManYen: 900, ratio: 0.75 },
    { grossManYen: 1200, ratio: 0.72 },
    { grossManYen: 2000, ratio: 0.68 },
    { grossManYen: 3000, ratio: 0.62 }
  ]
});

const ANCHORS = NET_INCOME_RATE_TABLE.brackets;
const FIRST_ANCHOR = ANCHORS[0];
const LAST_ANCHOR = ANCHORS[ANCHORS.length - 1];

// 年収(万円)からアンカー間の線形補間で平均手取り率を求める純関数。
// アンカー範囲より低い場合は最初の率、高い場合は最後の率へクランプする。
function interpolateRatio(gross) {
  if (gross <= FIRST_ANCHOR.grossManYen) return FIRST_ANCHOR.ratio;
  if (gross >= LAST_ANCHOR.grossManYen) return LAST_ANCHOR.ratio;
  for (let i = 0; i < ANCHORS.length - 1; i += 1) {
    const lower = ANCHORS[i];
    const upper = ANCHORS[i + 1];
    if (gross >= lower.grossManYen && gross <= upper.grossManYen) {
      const span = upper.grossManYen - lower.grossManYen;
      const progress = span === 0 ? 0 : (gross - lower.grossManYen) / span;
      return lower.ratio + (upper.ratio - lower.ratio) * progress;
    }
  }
  return LAST_ANCHOR.ratio;
}

// 額面年収(万円)から概算の手取り率を返す。表示用に小数第3位へ丸める。
export function estimateNetRatio(grossAnnualIncome) {
  const gross = Number(grossAnnualIncome);
  if (!Number.isFinite(gross) || gross <= 0) return 0;
  return Math.round(interpolateRatio(gross) * 1000) / 1000;
}

// 額面年収(万円)から概算の手取り年収(万円)を返す純関数。非数値・0以下は0。
export function estimateNetIncome(grossAnnualIncome) {
  const gross = Number(grossAnnualIncome);
  if (!Number.isFinite(gross) || gross <= 0) return 0;
  const ratio = interpolateRatio(gross);
  return Math.round(gross * ratio * 10) / 10;
}
