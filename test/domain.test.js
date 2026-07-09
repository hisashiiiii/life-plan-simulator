import assert from "node:assert/strict";
import test from "node:test";
import {
  CURRENT_YEAR,
  DEFAULT_LIABILITY_ANNUAL_RATE,
  DEFAULT_PLAN,
  MODEL_LIMITS,
  PLAN_LIMITS,
  SCHEMA_VERSION,
  createImprovedPlan,
  createMonthlyRepaymentSchedule,
  createSaveData,
  createStressVariants,
  deleteScenario,
  duplicateScenario,
  getActiveScenario,
  normalizeLiability,
  normalizePrepayments,
  normalizePlan,
  summarizeRecurringItemsByYear,
  normalizeSaveData,
  renameScenario,
  summarizeLiabilitiesByYear,
  simulatePlan,
  toRealRows,
  toRealValue,
  updateScenarioPlan
} from "../src/domain.js";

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

test("保存データ契約はメタデータ、世帯、シナリオ配列を持つ", () => {
  const data = createSaveData({
    household: { name: "テスト世帯" },
    scenarios: [{ id: "base", name: "基本", plan: { annualIncome: 800, events: [] } }]
  });

  assert.equal(data.schemaVersion, SCHEMA_VERSION);
  assert.equal(data.appVersion, "0.1.0");
  assert.equal(data.currencyUnit, "JPY_10000");
  assert.equal(data.household.name, "テスト世帯");
  assert.equal(data.activeScenarioId, "base");
  assert.equal(data.scenarios[0].plan.annualIncome, 800);
  assert.match(data.createdAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.match(data.updatedAt, /^\d{4}-\d{2}-\d{2}T/);
});

test("保存データ契約は未知バージョンを拒否する", () => {
  assert.throws(() => normalizeSaveData({ schemaVersion: 999, currencyUnit: "JPY_10000" }), /Unsupported schemaVersion/);
});

test("シナリオの更新、名称変更、複製、削除を正規化して扱う", () => {
  const data = createSaveData({
    scenarios: [{ id: "base", name: "基本", plan: { annualIncome: 700, events: [] } }]
  });
  const updated = updateScenarioPlan(data, "base", { annualIncome: "1e308", events: [] }, "2026-06-16T00:00:00.000Z");
  assert.equal(getActiveScenario(updated).plan.annualIncome, PLAN_LIMITS.moneyMax);

  const renamed = renameScenario(updated, "base", "長い名前".repeat(20), "2026-06-16T00:00:01.000Z");
  assert.equal(getActiveScenario(renamed).name.length, MODEL_LIMITS.scenarioNameMaxLength);

  const duplicated = duplicateScenario(renamed, "base", "2026-06-16T00:00:02.000Z");
  assert.equal(duplicated.scenarios.length, 2);
  assert.equal(getActiveScenario(duplicated).name.includes("コピー"), true);

  const deleted = deleteScenario(duplicated, duplicated.activeScenarioId, "2026-06-16T00:00:03.000Z");
  assert.equal(deleted.scenarios.length, 1);
  assert.equal(deleted.scenarios[0].id, "base");
});

test("インポートされた重複IDはシナリオとイベントの単位で再採番する", () => {
  const data = createSaveData({
    activeScenarioId: "same",
    scenarios: [
      {
        id: "same",
        name: "A",
        plan: { events: [{ id: "dup", year: CURRENT_YEAR, name: "A", amount: 10 }, { id: "dup", year: CURRENT_YEAR + 1, name: "B", amount: 20 }] }
      },
      {
        id: "same",
        name: "B",
        plan: { events: [{ id: "dup", year: CURRENT_YEAR, name: "C", amount: 30 }] }
      }
    ]
  });

  assert.deepEqual(data.scenarios.map((scenario) => scenario.id), ["same", "same-2"]);
  assert.deepEqual(data.scenarios[0].plan.events.map((event) => event.id), ["dup", "dup-2"]);
  assert.equal(data.scenarios[1].plan.events[0].id, "dup");
  assert.equal(data.activeScenarioId, "same");
});

test("金利未指定の負債はフォーム表示と同じ既定金利に正規化される", () => {
  const liability = normalizeLiability({ principal: 3000 });
  assert.equal(liability.annualRate, DEFAULT_LIABILITY_ANNUAL_RATE);
});

test("0%固定金利ローンは元金を均等に返済し総元金が一致する", () => {
  const schedule = createMonthlyRepaymentSchedule({
    principal: 1200,
    borrowedYearMonth: "2026-01",
    termYears: 1,
    annualRate: 0,
    repaymentMethod: "equalPayment"
  });

  assert.equal(schedule.length, 12);
  assert.equal(schedule[0].payment, 100);
  assert.equal(schedule.reduce((sum, row) => sum + row.interest, 0), 0);
  assert.equal(Math.round(schedule.reduce((sum, row) => sum + row.principal, 0)), 1200);
  assert.equal(schedule.at(-1).balance, 0);
});

test("金利スケジュールは指定月から返済利息へ反映される", () => {
  const schedule = createMonthlyRepaymentSchedule({
    principal: 1200,
    borrowedYearMonth: "2026-01",
    termYears: 1,
    annualRate: 0,
    rateSchedule: [{ fromYearMonth: "2026-07", annualRate: 12 }]
  });

  assert.equal(schedule[5].annualRate, 0);
  assert.equal(schedule[6].annualRate, 12);
  assert.equal(schedule[6].interest > schedule[5].interest, true);
  assert.equal(schedule.at(-1).balance, 0);
});

test("年次試算は負債返済をキャッシュフローへ統合し純資産を分離する", () => {
  const result = simulatePlan({
    initialAssets: 1000,
    annualIncome: 600,
    annualExpenses: 300,
    years: 5,
    investmentReturnRate: 0,
    liabilities: [{
      principal: 1200,
      borrowedYearMonth: "2026-01",
      termYears: 1,
      annualRate: 0
    }],
    events: []
  }, 2026);

  assert.equal(result.rows[0].liabilityPayment, 1200);
  assert.equal(result.rows[0].closingDebt, 0);
  assert.equal(result.rows[0].closingAssets, 100);
  assert.equal(result.rows[0].netWorth, 100);
  assert.equal(result.metrics.totalLiabilityPayments, 1200);
  assert.equal(result.metrics.finalDebt, 0);
});

test("年次負債サマリーは途中開始と完済後の残高を扱う", () => {
  const rows = summarizeLiabilitiesByYear([{
    principal: 2400,
    borrowedYearMonth: "2027-01",
    termYears: 1,
    annualRate: 0
  }], 3, 2026);

  assert.equal(rows[0].closingDebt, 2400);
  assert.equal(rows[1].liabilityPayment, 2400);
  assert.equal(rows[1].closingDebt, 0);
  assert.equal(rows[2].liabilityPayment, 0);
  assert.equal(rows[2].closingDebt, 0);
});

test("複数負債・金利変更を含む年次集計は月次スケジュールと一致する", () => {
  const liabilities = [
    {
      principal: 3600,
      borrowedYearMonth: "2026-01",
      termYears: 3,
      annualRate: 1,
      rateSchedule: [{ fromYearMonth: "2027-07", annualRate: 4 }]
    },
    {
      principal: 1200,
      borrowedYearMonth: "2027-01",
      termYears: 1,
      annualRate: 0
    }
  ];
  const rows = summarizeLiabilitiesByYear(liabilities, 4, 2026);

  // 参照実装: 各負債の月次スケジュールを直接集計して比較する
  const round = (value) => Math.round(value * 10) / 10;
  const monthIndexOf = (yearMonth) => {
    const [y, m] = yearMonth.split("-").map(Number);
    return y * 12 + m - 1;
  };
  const expected = Array.from({ length: 4 }, (_, index) => ({
    year: 2026 + index,
    liabilityPayment: 0,
    liabilityPrincipal: 0,
    liabilityInterest: 0,
    closingDebt: 0
  }));
  for (const liability of liabilities) {
    const schedule = createMonthlyRepaymentSchedule(liability);
    for (const row of expected) {
      const months = schedule.filter((item) => item.year === row.year);
      row.liabilityPayment += months.reduce((sum, item) => sum + item.payment, 0);
      row.liabilityPrincipal += months.reduce((sum, item) => sum + item.principal, 0);
      row.liabilityInterest += months.reduce((sum, item) => sum + item.interest, 0);
      const last = schedule.filter((item) => item.year <= row.year).at(-1);
      row.closingDebt += last?.balance
        ?? (monthIndexOf(liability.borrowedYearMonth) > row.year * 12 + 11 ? liability.principal : 0);
    }
  }

  for (let index = 0; index < rows.length; index += 1) {
    assert.equal(rows[index].liabilityPayment, round(expected[index].liabilityPayment));
    assert.equal(rows[index].liabilityPrincipal, round(expected[index].liabilityPrincipal));
    assert.equal(rows[index].liabilityInterest, round(expected[index].liabilityInterest));
    assert.equal(rows[index].closingDebt, round(expected[index].closingDebt));
  }
});

test("繰上返済（期間短縮型）は返済額を据え置き完済を早める", () => {
  const schedule = createMonthlyRepaymentSchedule({
    principal: 1200,
    borrowedYearMonth: "2026-01",
    termYears: 1,
    annualRate: 0,
    repaymentMethod: "equalPayment",
    prepayments: [{ yearMonth: "2026-03", amount: 200, type: "shorten" }]
  });

  // 当初12回 → 繰上200万で2回分早く完済
  assert.equal(schedule.length, 10);
  // 3か月目は通常返済100 + 繰上200 = 元金300・返済額300
  assert.equal(schedule[2].prepayment, 200);
  assert.equal(schedule[2].principal, 300);
  assert.equal(schedule[2].payment, 300);
  // 繰上後も月次返済額は100で据え置き（軽減されない）
  assert.deepEqual(schedule.slice(3).map((row) => row.payment), [100, 100, 100, 100, 100, 100, 100]);
  // 総元金は借入額と一致し、完済
  assert.equal(Math.round(schedule.reduce((sum, row) => sum + row.principal, 0)), 1200);
  assert.equal(schedule.at(-1).balance, 0);
});

test("繰上返済（返済額軽減型）は残期間を保ち月次返済額を引き下げる", () => {
  const schedule = createMonthlyRepaymentSchedule({
    principal: 1200,
    borrowedYearMonth: "2026-01",
    termYears: 1,
    annualRate: 0,
    repaymentMethod: "equalPayment",
    prepayments: [{ yearMonth: "2026-03", amount: 200, type: "reduce" }]
  });

  // 期間は当初どおり（12か月目で残高0に到達）
  assert.equal(schedule.length, 12);
  assert.equal(schedule[2].prepayment, 200);
  assert.equal(schedule[2].balance, 700);
  // 繰上後は残高700を残り9回で割った約77.8へ返済額が低下する
  assert.equal(schedule[3].payment, 77.8);
  assert.equal(schedule.at(-1).payment, 77.8);
  assert.equal(schedule.at(-1).balance, 0);
});

test("有利子ローンでは期間短縮型が返済額軽減型より総利息を圧縮する", () => {
  const base = {
    principal: 2400,
    borrowedYearMonth: "2026-01",
    termYears: 5,
    annualRate: 1,
    repaymentMethod: "equalPayment"
  };
  const totalInterest = (prepayments) =>
    Math.round(createMonthlyRepaymentSchedule({ ...base, prepayments }).reduce((sum, row) => sum + row.interest, 0) * 10) / 10;
  const none = totalInterest([]);
  const shorten = totalInterest([{ yearMonth: "2026-12", amount: 300, type: "shorten" }]);
  const reduce = totalInterest([{ yearMonth: "2026-12", amount: 300, type: "reduce" }]);

  assert.equal(none, 61);
  assert.equal(shorten, 50.4);
  assert.equal(reduce, 55.3);
  assert.equal(shorten < reduce, true);
  assert.equal(reduce < none, true);
});

test("繰上返済の手数料は年間返済額へ計上され元本・利息とは分離される", () => {
  const liability = {
    principal: 1200,
    borrowedYearMonth: "2026-01",
    termYears: 1,
    annualRate: 0,
    repaymentMethod: "equalPayment",
    prepayments: [{ yearMonth: "2026-03", amount: 200, type: "shorten", fee: 0.5 }]
  };
  const schedule = createMonthlyRepaymentSchedule(liability);
  const feeRow = schedule[2];
  assert.equal(feeRow.prepaymentFee, 0.5);
  // 手数料は元本・利息・残高には含めない
  assert.equal(feeRow.principal, 300);
  assert.equal(feeRow.interest, 0);

  const rows = summarizeLiabilitiesByYear([liability], 1, 2026);
  // 手数料は年間返済額へ計上、元本・利息とは分離
  assert.equal(rows[0].liabilityPrepaymentFee, 0.5);
  assert.equal(rows[0].liabilityPayment, 1200.5);
  assert.equal(rows[0].liabilityPrincipal, 1200);
  assert.equal(rows[0].liabilityInterest, 0);
});

test("繰上返済の正規化は不正値の破棄、整列、件数制限、型の既定を扱う", () => {
  assert.deepEqual(normalizePrepayments(undefined), []);
  assert.deepEqual(normalizePrepayments("invalid"), []);
  // 金額0以下は破棄する
  assert.deepEqual(normalizePrepayments([{ yearMonth: "2026-05", amount: 0 }]), []);

  // 月次インデックス順に整列し、型は既定でshorten
  const sorted = normalizePrepayments([
    { yearMonth: "2027-01", amount: 100 },
    { yearMonth: "2026-03", amount: 50, type: "reduce", fee: 1 },
    { yearMonth: "2026-08", amount: 0, type: "shorten" }
  ]);
  assert.deepEqual(sorted.map((item) => item.yearMonth), ["2026-03", "2027-01"]);
  assert.equal(sorted[0].type, "reduce");
  assert.equal(sorted[0].fee, 1);
  assert.equal(sorted[1].type, "shorten");
  assert.equal(sorted[1].fee, 0);

  // 件数はprepaymentMaxCountで切り詰める
  const many = normalizePrepayments(Array.from({ length: PLAN_LIMITS.prepaymentMaxCount + 5 }, (_, index) => ({
    yearMonth: `${2026 + index}-01`,
    amount: 10
  })));
  assert.equal(many.length, PLAN_LIMITS.prepaymentMaxCount);

  // 手数料はprepaymentFeeMaxで頭打ち
  const clamped = normalizePrepayments([{ yearMonth: "2026-05", amount: 10, fee: "1e308" }]);
  assert.equal(clamped[0].fee, PLAN_LIMITS.prepaymentFeeMax);
});

test("繰上返済のないプランは従来と同一の月次スケジュールと年次集計を返す", () => {
  const liability = {
    principal: 3600,
    borrowedYearMonth: "2026-01",
    termYears: 3,
    annualRate: 1,
    repaymentMethod: "equalPayment",
    rateSchedule: [{ fromYearMonth: "2027-07", annualRate: 4 }]
  };
  const schedule = createMonthlyRepaymentSchedule(liability);
  // 追加フィールドは常に0で、繰上返済なしでは他フィールドに影響しない
  assert.equal(schedule.every((row) => row.prepayment === 0 && row.prepaymentFee === 0), true);
  const rows = summarizeLiabilitiesByYear([liability], 3, 2026);
  assert.equal(rows.every((row) => row.liabilityPrepaymentFee === 0), true);
});

test("期間付き収入と支出を既存の年収・生活支出へ合算する", () => {
  const result = simulatePlan({
    initialAssets: 0,
    annualIncome: 100,
    annualExpenses: 50,
    years: 4,
    incomeGrowthRate: 0,
    inflationRate: 0,
    investmentReturnRate: 0,
    recurringItems: [
      { id: "job", type: "income", name: "副業", startYear: CURRENT_YEAR + 1, endYear: CURRENT_YEAR + 2, annualAmount: 20, growthRate: 10 },
      { id: "school", type: "expense", name: "教育費", startYear: CURRENT_YEAR + 2, endYear: CURRENT_YEAR + 3, annualAmount: 30, growthRate: 0 }
    ],
    events: []
  });

  assert.equal(result.rows[0].income, 100);
  assert.equal(result.rows[1].income, 120);
  assert.equal(result.rows[2].income, 122);
  assert.equal(result.rows[2].expenses, 80);
  assert.equal(result.rows[3].recurringIncome, 0);
  assert.equal(result.rows[3].expenses, 80);
});

test("期間付き収支は境界値、重複ID、ゼロ、負値、極端値を正規化する", () => {
  const plan = normalizePlan({
    recurringItems: [
      { id: "dup", type: "income", name: "A", startYear: CURRENT_YEAR, endYear: CURRENT_YEAR + 1, annualAmount: 0, growthRate: 0 },
      { id: "dup", type: "expense", name: "B", startYear: CURRENT_YEAR + 3, endYear: CURRENT_YEAR + 2, annualAmount: -10, growthRate: -100 },
      { id: "huge", type: "income", name: "C", startYear: "1e308", endYear: "1e308", annualAmount: "1e308", growthRate: "1e308" }
    ]
  });

  assert.deepEqual(plan.recurringItems.map((item) => item.id), ["dup", "dup-2", "huge"]);
  assert.equal(plan.recurringItems[0].annualAmount, 0);
  assert.equal(plan.recurringItems[1].type, "expense");
  assert.equal(plan.recurringItems[1].annualAmount, 0);
  assert.equal(plan.recurringItems[1].growthRate, PLAN_LIMITS.rateMin);
  assert.equal(plan.recurringItems[1].endYear, plan.recurringItems[1].startYear);
  assert.equal(plan.recurringItems[2].annualAmount, PLAN_LIMITS.moneyMax);
  assert.equal(plan.recurringItems[2].growthRate, PLAN_LIMITS.rateMax);
});

test("期間外の期間付き収支は年次キャッシュフローへ反映しない", () => {
  const rows = summarizeRecurringItemsByYear([
    { type: "income", startYear: CURRENT_YEAR - 10, endYear: CURRENT_YEAR - 1, annualAmount: 100, growthRate: 0 },
    { type: "expense", startYear: CURRENT_YEAR + 10, endYear: CURRENT_YEAR + 12, annualAmount: 100, growthRate: 0 }
  ], 5);

  assert.equal(rows.every((row) => row.income === 0), true);
  assert.equal(rows.every((row) => row.expenses === 0), true);
  assert.equal(rows.every((row) => row.items.length === 0), true);
});

test("基準年は実年に依存せずbaseYear引数で決定でき、相対的な形が一致する", () => {
  const plan = {
    initialAssets: 100,
    annualIncome: 200,
    annualExpenses: 100,
    years: 5,
    incomeGrowthRate: 0,
    inflationRate: 0,
    investmentReturnRate: 10,
    events: []
  };
  const run2026 = simulatePlan(plan, 2026);
  const run2030 = simulatePlan(plan, 2030);

  // 先頭行の年はbaseYearに一致する
  assert.equal(run2026.rows[0].year, 2026);
  assert.equal(run2030.rows[0].year, 2030);

  // 年を除いた相対的な形（資産推移など）はbaseYearに関わらず同一
  assert.equal(run2030.rows[0].closingAssets, run2026.rows[0].closingAssets);
  assert.equal(run2030.metrics.finalAssets, run2026.metrics.finalAssets);
  assert.deepEqual(
    run2030.rows.map((row) => row.year - 2030),
    run2026.rows.map((row) => row.year - 2026)
  );
});

test("資産が赤字の年は運用益をマイナスにせず0にする", () => {
  const result = simulatePlan({
    initialAssets: 100,
    annualIncome: 0,
    annualExpenses: 150,
    years: 3,
    incomeGrowthRate: 0,
    inflationRate: 0,
    investmentReturnRate: 10,
    events: []
  }, 2026);

  // 1年目: 資産100は正なので運用益が乗る (100 * 10% = 10)
  assert.equal(result.rows[0].investmentGain, 10);
  assert.equal(result.rows[0].closingAssets, -40); // 100 + 0 - 150 + 10

  // 2年目以降: 資産がマイナスなので運用益は0（マイナスの運用益で赤字を拡大させない）
  assert.equal(result.rows[1].investmentGain, 0);
  assert.equal(result.rows[1].closingAssets, -190); // -40 + 0 - 150 + 0
  assert.equal(result.rows[2].investmentGain, 0);
  assert.equal(result.rows[2].closingAssets, -340); // -190 + 0 - 150 + 0
});

test("給与は退職年齢の到達年から停止する", () => {
  const result = simulatePlan({
    initialAssets: 0,
    annualIncome: 600,
    annualExpenses: 0,
    years: 5,
    incomeGrowthRate: 0,
    inflationRate: 0,
    investmentReturnRate: 0,
    currentAge: 63,
    retirementAge: 65,
    pensionStartAge: 75,
    pensionAnnualAmount: 0,
    events: []
  }, 2026);

  assert.deepEqual(result.rows.map((row) => row.age), [63, 64, 65, 66, 67]);
  assert.equal(result.rows[0].income, 600); // 63歳: 就労中
  assert.equal(result.rows[1].income, 600); // 64歳: 就労中
  assert.equal(result.rows[2].income, 0);   // 65歳: 退職で給与停止
  assert.equal(result.rows[3].income, 0);
  assert.equal(result.rows[4].income, 0);
});

test("年金は年金開始年齢から名目固定で加算される", () => {
  const result = simulatePlan({
    initialAssets: 0,
    annualIncome: 600,
    annualExpenses: 0,
    years: 6,
    incomeGrowthRate: 0,
    inflationRate: 0,
    investmentReturnRate: 0,
    currentAge: 63,
    retirementAge: 65,
    pensionStartAge: 68,
    pensionAnnualAmount: 120,
    events: []
  }, 2026);

  assert.equal(result.rows[0].income, 600); // 63歳: 給与
  assert.equal(result.rows[1].income, 600); // 64歳: 給与
  assert.equal(result.rows[2].income, 0);   // 65歳: 退職済み・年金前の空白
  assert.equal(result.rows[3].income, 0);   // 66歳
  assert.equal(result.rows[4].income, 0);   // 67歳
  assert.equal(result.rows[5].income, 120); // 68歳: 年金開始
  assert.equal(result.rows[5].pensionIncome, 120);
});

test("既に退職済み（退職年齢<=現在年齢）なら給与は一切計上されない", () => {
  const result = simulatePlan({
    initialAssets: 0,
    annualIncome: 600,
    annualExpenses: 0,
    years: 5,
    incomeGrowthRate: 0,
    inflationRate: 0,
    investmentReturnRate: 0,
    currentAge: 70,
    retirementAge: 65,
    pensionStartAge: 70,
    pensionAnnualAmount: 200,
    events: []
  }, 2026);

  assert.deepEqual(result.rows.map((row) => row.age), [70, 71, 72, 73, 74]);
  // 退職済みなので給与成分は0、70歳から年金のみ
  assert.equal(result.rows[0].baseIncome, 0);
  assert.equal(result.rows[0].income, 200);
  assert.equal(result.rows[4].income, 200);
});

test("年齢・年金の正規化は範囲外を境界へ丸め、非数値は既定値へ戻す", () => {
  const plan = normalizePlan({
    currentAge: 999,
    retirementAge: "invalid",
    pensionStartAge: 40,
    pensionAnnualAmount: "1e308"
  });
  assert.equal(plan.currentAge, PLAN_LIMITS.ageMax); // 999 -> 100
  assert.equal(plan.retirementAge, DEFAULT_PLAN.retirementAge); // 非数値 -> 65
  assert.equal(plan.pensionStartAge, PLAN_LIMITS.pensionStartAgeMin); // 40 -> 60
  assert.equal(plan.pensionAnnualAmount, PLAN_LIMITS.moneyMax);

  const roundtrip = normalizePlan(DEFAULT_PLAN);
  assert.equal(roundtrip.currentAge, 40);
  assert.equal(roundtrip.retirementAge, 65);
  assert.equal(roundtrip.pensionStartAge, 65);
  assert.equal(roundtrip.pensionAnnualAmount, 180);
});

test("過去の絶対年イベントは正規化で保持されるが試算件数には含めない", () => {
  const normalized = normalizePlan({
    events: [{ id: "past", year: 1990, name: "過去イベント", amount: -100 }]
  }, 2030);
  // 現在年より前でも絶対的な妥当年の範囲内なら破棄しない
  assert.equal(normalized.events.length, 1);
  assert.equal(normalized.events[0].year, 1990);

  const result = simulatePlan({
    initialAssets: 100,
    annualIncome: 100,
    annualExpenses: 100,
    years: 5,
    investmentReturnRate: 0,
    events: [{ id: "past", year: 1990, name: "過去イベント", amount: -100 }]
  }, 2030);
  // 試算ウィンドウ外（過去）のイベントは対応率の母数に含めない
  assert.equal(result.metrics.simulatedEventCount, 0);
  assert.equal(result.metrics.eventCoverageRate, 100);
});

test("実質値はインフレ率で基準年の購買力へ割り引く", () => {
  // 100万円・インフレ2%・10年後 → 100 / 1.02^10 ≈ 82.03万円
  assert.equal(toRealValue(100, 2, 10), 100 / 1.02 ** 10);
  assert.equal(Math.round(toRealValue(100, 2, 10) * 100) / 100, 82.03);
});

test("実質値は経過0年・インフレ0%で名目値と一致し、負の入力でも破綻しない", () => {
  assert.equal(toRealValue(100, 2, 0), 100);
  assert.equal(toRealValue(100, 0, 10), 100);
  // 正規化後のプランではインフレ率は0以上だが、負値が来ても割引せずそのまま返す
  assert.equal(toRealValue(100, -1, 10), 100);
  // 基準年より前の年（負の経過年数）は割り引かない
  assert.equal(toRealValue(100, 2, -5), 100);
});

test("実質行変換は各年の金額を割り引き、元の行を変更しない", () => {
  const result = simulatePlan({
    initialAssets: 100,
    annualIncome: 200,
    annualExpenses: 100,
    years: 3,
    incomeGrowthRate: 0,
    inflationRate: 2,
    investmentReturnRate: 0,
    currentAge: 40,
    retirementAge: 65,
    events: [{ id: "car", year: 2031, name: "車購入", amount: -50 }]
  }, 2030);
  const snapshot = JSON.stringify(result.rows);
  const realRows = toRealRows(result.rows, 2, 2030);
  const round = (value) => Math.round(value * 10) / 10;

  assert.notEqual(realRows, result.rows);
  result.rows.forEach((row, index) => {
    const factor = 1.02 ** index;
    assert.equal(realRows[index].closingAssets, round(row.closingAssets / factor));
    assert.equal(realRows[index].netWorth, round(row.netWorth / factor));
    assert.equal(realRows[index].income, round(row.income / factor));
    assert.equal(realRows[index].netCashflow, round(row.netCashflow / factor));
    // 非金額フィールドは変更しない
    assert.equal(realRows[index].year, row.year);
    assert.equal(realRows[index].age, row.age);
    assert.deepEqual(realRows[index].events, row.events);
  });
  // 基準年（経過0年）は名目値と一致する
  assert.equal(realRows[0].closingAssets, result.rows[0].closingAssets);
  // 元の行配列・行オブジェクトは変更されていない
  assert.equal(JSON.stringify(result.rows), snapshot);
});

test("実質行変換はインフレ0%で名目行と同じ金額を返す", () => {
  const result = simulatePlan({
    initialAssets: 100,
    annualIncome: 200,
    annualExpenses: 100,
    years: 3,
    inflationRate: 0,
    investmentReturnRate: 0,
    events: []
  }, 2030);
  const realRows = toRealRows(result.rows, 0, 2030);
  result.rows.forEach((row, index) => {
    assert.equal(realRows[index].closingAssets, row.closingAssets);
    assert.equal(realRows[index].netWorth, row.netWorth);
  });
});

test("ストレスバリアントは単一要因だけを悪化させ、他の前提は基本プランと一致する", () => {
  const rawPlan = {
    initialAssets: 500,
    annualIncome: 720,
    annualExpenses: 540,
    years: 10,
    incomeGrowthRate: 1,
    inflationRate: 1.5,
    investmentReturnRate: 5,
    currentAge: 40,
    retirementAge: 65,
    pensionStartAge: 65,
    pensionAnnualAmount: 180,
    liabilities: [{
      id: "mortgage-1",
      type: "mortgage",
      principal: 3000,
      borrowedYearMonth: "2030-01",
      termYears: 30,
      repaymentMethod: "equalPayment",
      rateType: "scheduled",
      annualRate: 1,
      rateSchedule: [{ fromYearMonth: "2032-01", annualRate: 2 }]
    }],
    events: []
  };
  const snapshot = JSON.parse(JSON.stringify(rawPlan));
  const baseYear = 2030;
  const basePlan = normalizePlan(rawPlan, baseYear);
  const variants = createStressVariants(rawPlan, baseYear);

  assert.deepEqual(rawPlan, snapshot);
  assert.equal(variants.length, 4);
  assert.deepEqual(variants.map((variant) => variant.id), ["return-zero", "inflation-up", "income-down", "rate-up"]);
  assert.deepEqual(variants.map((variant) => variant.label), ["運用0%", "インフレ+1%", "収入-10%", "金利+1%"]);

  const returnZero = variants.find((variant) => variant.id === "return-zero");
  assert.equal(returnZero.plan.investmentReturnRate, 0);
  assert.deepEqual({ ...returnZero.plan, investmentReturnRate: basePlan.investmentReturnRate }, basePlan);

  const inflationUp = variants.find((variant) => variant.id === "inflation-up");
  assert.equal(inflationUp.plan.inflationRate, basePlan.inflationRate + 1);
  assert.deepEqual({ ...inflationUp.plan, inflationRate: basePlan.inflationRate }, basePlan);

  const incomeDown = variants.find((variant) => variant.id === "income-down");
  assert.equal(incomeDown.plan.annualIncome, Math.round(basePlan.annualIncome * 0.9 * 10) / 10);
  assert.equal(incomeDown.plan.pensionAnnualAmount, basePlan.pensionAnnualAmount);
  assert.deepEqual({ ...incomeDown.plan, annualIncome: basePlan.annualIncome }, basePlan);

  const rateUp = variants.find((variant) => variant.id === "rate-up");
  assert.equal(rateUp.plan.liabilities[0].annualRate, basePlan.liabilities[0].annualRate + 1);
  assert.equal(rateUp.plan.liabilities[0].rateSchedule[0].annualRate, basePlan.liabilities[0].rateSchedule[0].annualRate + 1);
  assert.deepEqual({ ...rateUp.plan, liabilities: basePlan.liabilities }, basePlan);
});

test("負債がないプランではストレスバリアントは3件で金利上昇は含まれない", () => {
  const rawPlan = { ...DEFAULT_PLAN, liabilities: [] };
  const variants = createStressVariants(rawPlan, 2030);
  assert.equal(variants.length, 3);
  assert.deepEqual(variants.map((variant) => variant.id), ["return-zero", "inflation-up", "income-down"]);
});

test("インフレ+1%バリアントは上限到達時にrateMaxで頭打ちになる", () => {
  const rawPlan = { ...DEFAULT_PLAN, inflationRate: PLAN_LIMITS.rateMax, liabilities: [] };
  const variants = createStressVariants(rawPlan, 2030);
  const inflationUp = variants.find((variant) => variant.id === "inflation-up");
  assert.equal(inflationUp.plan.inflationRate, PLAN_LIMITS.rateMax);
});
