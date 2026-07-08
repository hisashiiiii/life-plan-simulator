import { CURRENT_YEAR, normalizePlan } from "./domain.js";

// フォーム由来の生値（DOM非依存のプレーンオブジェクト）を正規化済みプランへ変換する。
// readForm() 側でDOMから読み取った値をそのまま渡せる形にしてあるため、
// ブラウザ環境がなくても単体テストできる。
export function buildPlanFromFormValues({ fields = {}, mortgage = {}, recurringItems = [], events = [] } = {}, baseYear = CURRENT_YEAR) {
  const mortgagePrincipal = Number(mortgage.principal);
  const liabilities = mortgagePrincipal > 0 ? [{
    id: "mortgage-main",
    type: "mortgage",
    name: "住宅ローン",
    principal: mortgagePrincipal,
    borrowedYearMonth: mortgage.borrowedYearMonth,
    termYears: mortgage.termYears,
    annualRate: mortgage.annualRate,
    repaymentMethod: mortgage.repaymentMethod,
    rateType: mortgage.rateChangeYearMonth ? "scheduled" : "fixed",
    rateSchedule: mortgage.rateChangeYearMonth ? [{
      fromYearMonth: mortgage.rateChangeYearMonth,
      annualRate: mortgage.rateChangeAnnualRate
    }] : []
  }] : [];

  return normalizePlan({
    ...fields,
    liabilities,
    recurringItems,
    events
  }, baseYear);
}
