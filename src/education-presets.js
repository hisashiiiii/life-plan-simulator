import { CURRENT_YEAR, PLAN_LIMITS } from "./domain.js";

// 教育費の制度値・統計値を計算エンジン(domain.js)から分離して保持するモジュール。
// docs/IMPROVEMENTS.md の方針に従い、公式値には出典・URL・取得日を記録する。
// 金額はすべて万円/年（今日の価格の概算・名目値）。生成する行の成長率は0を既定とし、
// 物価上昇を織り込みたい場合は利用者が行ごとに成長率を設定する。
// 学齢は4月始まりだが、年次試算に合わせて暦年へ近似する（開始年齢3/6/12/15/18歳）。

const MEXT_SURVEY_SOURCE = "文部科学省「令和5年度子供の学習費調査」（2026-01-16公表）";
const MEXT_SURVEY_URL = "https://www.mext.go.jp/b_menu/toukei/chousa03/gakushuuhi/1268091.htm";
const MEXT_SURVEY_NOTE = "学習費総額の年額を万円単位（小数第1位）へ丸めた概算。今日の価格の名目値。";

const deepFreeze = (value) => {
  if (value && typeof value === "object") Object.values(value).forEach(deepFreeze);
  return Object.freeze(value);
};

export const EDUCATION_COST_DATA = deepFreeze({
  retrievedAt: "2026-07-08",
  note: "金額は万円/年の概算（今日の価格）。学齢（4月始まり）は暦年へ近似し、生成行の成長率は0を既定とする。",
  stages: {
    kindergarten: {
      label: "幼稚園",
      startAge: 3,
      years: 3,
      source: MEXT_SURVEY_SOURCE,
      sourceUrl: MEXT_SURVEY_URL,
      note: MEXT_SURVEY_NOTE,
      variantLabels: { public: "公立", private: "私立" },
      annualAmounts: { public: 18.5, private: 34.7 }
    },
    elementary: {
      label: "小学校",
      startAge: 6,
      years: 6,
      source: MEXT_SURVEY_SOURCE,
      sourceUrl: MEXT_SURVEY_URL,
      note: MEXT_SURVEY_NOTE,
      variantLabels: { public: "公立", private: "私立" },
      annualAmounts: { public: 36.7, private: 174.2 }
    },
    juniorHigh: {
      label: "中学校",
      startAge: 12,
      years: 3,
      source: MEXT_SURVEY_SOURCE,
      sourceUrl: MEXT_SURVEY_URL,
      note: MEXT_SURVEY_NOTE,
      variantLabels: { public: "公立", private: "私立" },
      annualAmounts: { public: 54.2, private: 156.0 }
    },
    highSchool: {
      label: "高校",
      startAge: 15,
      years: 3,
      source: MEXT_SURVEY_SOURCE,
      sourceUrl: MEXT_SURVEY_URL,
      note: MEXT_SURVEY_NOTE,
      variantLabels: { public: "公立", private: "私立" },
      annualAmounts: { public: 59.7, private: 117.9 }
    },
    university: {
      label: "大学",
      startAge: 18,
      years: 4,
      source: "文部科学省「国公私立大学の授業料等の推移」「私立大学入学者に係る初年度学生納付金調査」、日本政策金融公庫「教育費に関する調査」",
      sourceUrl: "https://www.jfc.go.jp/n/finance/ippan/kyoikuhi/cost.html",
      note: "授業料+施設費等の年額概算（今日の価格の名目値）。計画用の丸め値。",
      variantLabels: { national: "国公立", privateArts: "私立文系", privateScience: "私立理系" },
      annualAmounts: { national: 65, privateArts: 120, privateScience: 160, none: 0 }
    }
  }
});

const STAGE_KEYS = Object.freeze(["kindergarten", "elementary", "juniorHigh", "highSchool", "university"]);

// UIのセレクトに表示する代表的な進路プリセット。pathはcreateEducationItemsへそのまま渡せる。
export const EDUCATION_PATH_PRESETS = deepFreeze([
  {
    id: "all-public",
    label: "オール公立（大学 国公立）",
    path: { kindergarten: "public", elementary: "public", juniorHigh: "public", highSchool: "public", university: "national" }
  },
  {
    id: "public-private-arts",
    label: "高校まで公立・私立文系大",
    path: { kindergarten: "public", elementary: "public", juniorHigh: "public", highSchool: "public", university: "privateArts" }
  },
  {
    id: "private-from-junior-high",
    label: "中学から私立・私立理系大",
    path: { kindergarten: "public", elementary: "public", juniorHigh: "private", highSchool: "private", university: "privateScience" }
  },
  {
    id: "all-private",
    label: "オール私立（私立理系大）",
    path: { kindergarten: "private", elementary: "private", juniorHigh: "private", highSchool: "private", university: "privateScience" }
  }
]);

// 誕生年として受け付ける基準年からの範囲。範囲外は生成せず空配列を返す。
export const EDUCATION_BIRTH_YEAR_OFFSET_MIN = -30;
export const EDUCATION_BIRTH_YEAR_OFFSET_MAX = 20;

const createItemId = () => globalThis.crypto?.randomUUID
  ? globalThis.crypto.randomUUID()
  : `education-${Math.random().toString(36).slice(2, 10)}`;

// 子どもの誕生年と進路から、期間付き支出(recurringItems)として使える行を生成する純関数。
// - 基準年より前に終了する段階は生成しない（既に過去）。
// - 途中まで過去の段階は開始年を基準年へ丸めて生成する。
// - 大学"none"や未知の進路は該当段階を生成しない。
// - 返す行はnormalizeRecurringItemを通しても値が変わらない範囲に収める（正規化はしない）。
export function createEducationItems({ birthYear, path = {}, childLabel = "" } = {}, baseYear = CURRENT_YEAR) {
  const year = Math.round(Number(birthYear));
  if (!Number.isFinite(year)) return [];
  if (year < baseYear + EDUCATION_BIRTH_YEAR_OFFSET_MIN || year > baseYear + EDUCATION_BIRTH_YEAR_OFFSET_MAX) return [];

  const prefix = String(childLabel || "").trim();
  const items = [];
  for (const key of STAGE_KEYS) {
    const stage = EDUCATION_COST_DATA.stages[key];
    const annualAmount = stage.annualAmounts[path?.[key]];
    if (!Number.isFinite(annualAmount) || annualAmount <= 0) continue;
    const stageStartYear = year + stage.startAge;
    const endYear = stageStartYear + stage.years - 1;
    if (endYear < baseYear) continue;
    const variantLabel = stage.variantLabels[path[key]];
    const name = `${prefix ? `${prefix} ` : ""}教育費 ${stage.label}(${variantLabel})`
      .slice(0, PLAN_LIMITS.recurringItemNameMaxLength);
    items.push({
      id: createItemId(),
      type: "expense",
      name,
      startYear: Math.max(stageStartYear, baseYear),
      endYear,
      annualAmount,
      growthRate: 0
    });
  }
  return items;
}
