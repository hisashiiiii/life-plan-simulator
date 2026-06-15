import assert from "node:assert/strict";
import test from "node:test";
import { CURRENT_YEAR, createImprovedPlan, normalizePlan, simulatePlan } from "../src/domain.js";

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
  const plan = normalizePlan({ years: 100, initialAssets: -10, inflationRate: -1, events: "invalid" });
  assert.equal(plan.years, 50);
  assert.equal(plan.initialAssets, 0);
  assert.equal(plan.inflationRate, 0);
  assert.deepEqual(plan.events, []);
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
