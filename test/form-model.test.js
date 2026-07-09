import assert from "node:assert/strict";
import test from "node:test";
import { CURRENT_YEAR, PLAN_LIMITS } from "../src/domain.js";
import { buildPlanFromFormValues } from "../src/form-model.js";

const baseFields = {
  initialAssets: 100,
  annualIncome: 200,
  annualExpenses: 100,
  years: 5,
  incomeGrowthRate: 0,
  inflationRate: 0,
  investmentReturnRate: 0
};

test("住宅ローン元金が0のときは負債配列が空になる", () => {
  const plan = buildPlanFromFormValues({
    fields: baseFields,
    mortgage: { principal: 0 },
    recurringItems: [],
    events: []
  }, 2026);

  assert.deepEqual(plan.liabilities, []);
});

test("住宅ローン元金が正のときは負債が1件生成される", () => {
  const plan = buildPlanFromFormValues({
    fields: baseFields,
    mortgage: {
      principal: 3000,
      borrowedYearMonth: "2026-04",
      termYears: 35,
      annualRate: 1.2,
      repaymentMethod: "equalPayment"
    },
    recurringItems: [],
    events: []
  }, 2026);

  assert.equal(plan.liabilities.length, 1);
  const liability = plan.liabilities[0];
  assert.equal(liability.id, "mortgage-main");
  assert.equal(liability.type, "mortgage");
  assert.equal(liability.name, "住宅ローン");
  assert.equal(liability.principal, 3000);
  assert.equal(liability.borrowedYearMonth, "2026-04");
  assert.equal(liability.termYears, 35);
  assert.equal(liability.annualRate, 1.2);
  assert.equal(liability.repaymentMethod, "equalPayment");
});

test("金利変更年月が指定されるとrateTypeはscheduledになりrateScheduleへ反映する", () => {
  const plan = buildPlanFromFormValues({
    fields: baseFields,
    mortgage: {
      principal: 3000,
      borrowedYearMonth: "2026-04",
      termYears: 35,
      annualRate: 1,
      repaymentMethod: "equalPayment",
      rateChangeYearMonth: "2030-04",
      rateChangeAnnualRate: 2.5
    },
    recurringItems: [],
    events: []
  }, 2026);

  const liability = plan.liabilities[0];
  assert.equal(liability.rateType, "scheduled");
  assert.equal(liability.rateSchedule.length, 1);
  assert.equal(liability.rateSchedule[0].fromYearMonth, "2030-04");
  assert.equal(liability.rateSchedule[0].annualRate, 2.5);
});

test("金利変更年月が未指定のときはrateTypeがfixedでrateScheduleは空になる", () => {
  const plan = buildPlanFromFormValues({
    fields: baseFields,
    mortgage: {
      principal: 3000,
      borrowedYearMonth: "2026-04",
      termYears: 35,
      annualRate: 1,
      repaymentMethod: "equalPayment",
      rateChangeYearMonth: "",
      rateChangeAnnualRate: ""
    },
    recurringItems: [],
    events: []
  }, 2026);

  const liability = plan.liabilities[0];
  assert.equal(liability.rateType, "fixed");
  assert.deepEqual(liability.rateSchedule, []);
});

test("繰上返済の年月と金額が指定されると単一の繰上返済が生成される", () => {
  const plan = buildPlanFromFormValues({
    fields: baseFields,
    mortgage: {
      principal: 3000,
      borrowedYearMonth: "2026-04",
      termYears: 35,
      annualRate: 1,
      repaymentMethod: "equalPayment",
      prepaymentYearMonth: "2030-04",
      prepaymentAmount: "200",
      prepaymentType: "reduce",
      prepaymentFee: "0.5"
    },
    recurringItems: [],
    events: []
  }, 2026);

  const liability = plan.liabilities[0];
  assert.equal(liability.prepayments.length, 1);
  assert.equal(liability.prepayments[0].yearMonth, "2030-04");
  assert.equal(liability.prepayments[0].amount, 200);
  assert.equal(liability.prepayments[0].type, "reduce");
  assert.equal(liability.prepayments[0].fee, 0.5);
});

test("繰上返済の年月が空、または金額が0のときは繰上返済が空になる", () => {
  const blankYearMonth = buildPlanFromFormValues({
    fields: baseFields,
    mortgage: {
      principal: 3000,
      borrowedYearMonth: "2026-04",
      termYears: 35,
      annualRate: 1,
      repaymentMethod: "equalPayment",
      prepaymentYearMonth: "",
      prepaymentAmount: "200"
    },
    recurringItems: [],
    events: []
  }, 2026);
  assert.deepEqual(blankYearMonth.liabilities[0].prepayments, []);

  const zeroAmount = buildPlanFromFormValues({
    fields: baseFields,
    mortgage: {
      principal: 3000,
      borrowedYearMonth: "2026-04",
      termYears: 35,
      annualRate: 1,
      repaymentMethod: "equalPayment",
      prepaymentYearMonth: "2030-04",
      prepaymentAmount: "0"
    },
    recurringItems: [],
    events: []
  }, 2026);
  assert.deepEqual(zeroAmount.liabilities[0].prepayments, []);
});

test("期間付き収支は正規化され範囲外の値がクランプされる", () => {
  const plan = buildPlanFromFormValues({
    fields: baseFields,
    mortgage: { principal: 0 },
    recurringItems: [
      { id: "job", type: "income", name: "副業", startYear: "2026", endYear: "2028", annualAmount: "1e308", growthRate: "1e308" }
    ],
    events: []
  }, 2026);

  assert.equal(plan.recurringItems.length, 1);
  assert.equal(plan.recurringItems[0].annualAmount, PLAN_LIMITS.moneyMax);
  assert.equal(plan.recurringItems[0].growthRate, PLAN_LIMITS.rateMax);
});

test("重複したイベントIDは再採番される", () => {
  const plan = buildPlanFromFormValues({
    fields: baseFields,
    mortgage: { principal: 0 },
    recurringItems: [],
    events: [
      { id: "dup", year: "2026", name: "A", amount: "10" },
      { id: "dup", year: "2027", name: "B", amount: "20" }
    ]
  }, 2026);

  assert.deepEqual(plan.events.map((event) => event.id), ["dup", "dup-2"]);
  assert.equal(plan.events[0].amount, 10);
  assert.equal(plan.events[1].amount, 20);
});

test("年齢・退職・年金のフィールドが正規化済みプランへ渡る", () => {
  const plan = buildPlanFromFormValues({
    fields: {
      ...baseFields,
      currentAge: "50",
      retirementAge: "63",
      pensionStartAge: "70",
      pensionAnnualAmount: "240"
    },
    mortgage: { principal: 0 },
    recurringItems: [],
    events: []
  }, 2026);

  assert.equal(plan.currentAge, 50);
  assert.equal(plan.retirementAge, 63);
  assert.equal(plan.pensionStartAge, 70);
  assert.equal(plan.pensionAnnualAmount, 240);
});

test("baseYearを省略すると既定でCURRENT_YEARが使われる", () => {
  const plan = buildPlanFromFormValues({
    fields: baseFields,
    mortgage: { principal: 0 },
    recurringItems: [],
    events: [{ id: "no-year", name: "未指定年", amount: "1" }]
  });

  assert.equal(plan.events[0].year, CURRENT_YEAR);
});
