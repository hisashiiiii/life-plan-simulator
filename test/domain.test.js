import assert from "node:assert/strict";
import test from "node:test";
import { CURRENT_YEAR, PLAN_LIMITS, createImprovedPlan, normalizePlan, simulatePlan } from "../src/domain.js";

test("収支と運用益を年次資産へ反映する", () => {
  const result = simulatePlan({
    initialAssets: 100,
    annualIncome: 200,
    annualExpenses: 100,
    years: 5,
    incomeGrowthRate: 0,
    inflationRate: 0,
    investmentReturnRate: 10,
    events: []
  });

  assert.equal(result.rows[0].investmentGain, 10);
  assert.equal(result.rows[0].closingAssets, 210);
  assert.equal(result.metrics.firstDeficitYear, null);
  assert.equal(result.metrics.savingsRate, 50);
});

test("ライフイベントを対象年だけに反映する", () => {
  const result = simulatePlan({
    initialAssets: 100,
    annualIncome: 100,
    annualExpenses: 100,
    years: 5,
    investmentReturnRate: 0,
    events: [{ id: "car", year: CURRENT_YEAR + 1, name: "車", amount: -150 }]
  });

  assert.equal(result.rows[0].eventAmount, 0);
  assert.equal(result.rows[1].eventAmount, -150);
  assert.equal(result.metrics.firstDeficitYear, CURRENT_YEAR + 1);
  assert.equal(result.metrics.eventCoverageRate, 0);
});

test("入力値を安全な範囲へ正規化する", () => {
  const plan = normalizePlan({
    years: 100,
    initialAssets: -10,
    annualIncome: "1e308",
    annualExpenses: Number.POSITIVE_INFINITY,
    incomeGrowthRate: -100,
    inflationRate: -1,
    investmentReturnRate: 100,
    events: "invalid"
  });
  assert.equal(plan.years, PLAN_LIMITS.yearsMax);
  assert.equal(plan.initialAssets, 0);
  assert.equal(plan.annualIncome, PLAN_LIMITS.moneyMax);
  assert.equal(plan.annualExpenses, 540);
  assert.equal(plan.incomeGrowthRate, PLAN_LIMITS.rateMin);
  assert.equal(plan.inflationRate, 0);
  assert.equal(plan.investmentReturnRate, PLAN_LIMITS.rateMax);
  assert.deepEqual(plan.events, []);
});

test("異常なイベント値を安全な範囲と件数へ正規化する", () => {
  const plan = normalizePlan({
    events: Array.from({ length: PLAN_LIMITS.eventMaxCount + 5 }, (_, index) => ({
      id: `event-${index}`,
      year: CURRENT_YEAR + index,
      name: index === 0 ? "<img src=x onerror=alert(1)>".repeat(3) : `イベント${index}`,
      amount: index % 2 ? "1e308" : "-1e308"
    }))
  });

  assert.equal(plan.events.length, PLAN_LIMITS.eventMaxCount);
  assert.equal(plan.events[0].name.includes("<img"), true);
  assert.equal(plan.events[0].name.length, PLAN_LIMITS.eventNameMaxLength);
  assert.equal(plan.events[0].amount, PLAN_LIMITS.eventAmountMin);
  assert.equal(plan.events[1].amount, PLAN_LIMITS.eventAmountMax);
});

test("極端な数値でも試算行に非数値や無限大を返さない", () => {
  const result = simulatePlan({
    initialAssets: "1e308",
    annualIncome: "1e308",
    annualExpenses: "1e308",
    years: "1e308",
    incomeGrowthRate: "1e308",
    inflationRate: "1e308",
    investmentReturnRate: "1e308",
    events: [{ year: CURRENT_YEAR, name: "極端値", amount: "1e308" }]
  });

  for (const row of result.rows) {
    for (const value of [row.income, row.expenses, row.eventAmount, row.investmentGain, row.netCashflow, row.closingAssets]) {
      assert.equal(Number.isFinite(value), true);
    }
  }
  for (const value of [result.metrics.finalAssets, result.metrics.lowestAssets, result.metrics.savingsRate, result.metrics.eventCoverageRate]) {
    assert.equal(Number.isFinite(value), true);
  }
});

test("改善プランは元の入力を変更せず年収を増やす", () => {
  const source = normalizePlan({ annualIncome: 500, events: [] });
  const improved = createImprovedPlan(source);
  assert.equal(source.annualIncome, 500);
  assert.equal(improved.annualIncome, 560);
});

test("試算期間外のイベントは対応率の母数に含めない", () => {
  const result = simulatePlan({
    initialAssets: 100,
    annualIncome: 100,
    annualExpenses: 100,
    years: 5,
    investmentReturnRate: 0,
    events: [{ id: "future", year: CURRENT_YEAR + 10, name: "将来イベント", amount: -1000 }]
  });
  assert.equal(result.metrics.simulatedEventCount, 0);
  assert.equal(result.metrics.eventCoverageRate, 100);
});
