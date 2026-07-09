export const CURRENT_YEAR = new Date().getFullYear();
export const getCurrentYear = () => new Date().getFullYear();
// 保持してよい年の絶対的な広い範囲。現在年に依存しないため、実時間が進んでも
// イベントや期間付き収支・ローン日付が黙って破棄されない。
export const MIN_PLAUSIBLE_YEAR = 1900;
export const MAX_PLAUSIBLE_YEAR = 2200;
export const APP_VERSION = "0.1.0";
export const SCHEMA_VERSION = 1;
export const CURRENCY_UNIT = "JPY_10000";

export const DEFAULT_PLAN = Object.freeze({
  initialAssets: 750,
  annualIncome: 720,
  annualExpenses: 540,
  years: 20,
  incomeGrowthRate: 1,
  inflationRate: 1.5,
  investmentReturnRate: 3,
  currentAge: 40,
  retirementAge: 65,
  pensionStartAge: 65,
  pensionAnnualAmount: 180,
  liabilities: [],
  recurringItems: [],
  events: [
    { id: "move", year: 2027, name: "引越し", amount: -150 },
    { id: "car", year: 2029, name: "車購入", amount: -250 },
    { id: "school", year: 2041, name: "大学入学", amount: -480 }
  ]
});

export const PLAN_LIMITS = Object.freeze({
  moneyMin: 0,
  moneyMax: 100000,
  eventAmountMin: -100000,
  eventAmountMax: 100000,
  yearsMin: 5,
  yearsMax: 50,
  rateMin: -20,
  rateMax: 20,
  inflationRateMin: 0,
  ageMin: 0,
  ageMax: 100,
  pensionStartAgeMin: 60,
  pensionStartAgeMax: 75,
  eventNameMaxLength: 40,
  eventIdMaxLength: 80,
  eventMaxCount: 30,
  recurringItemMaxCount: 20,
  recurringItemNameMaxLength: 40,
  liabilityMaxCount: 10,
  liabilityNameMaxLength: 40,
  liabilityPrincipalMax: 100000,
  liabilityTermYearsMin: 1,
  liabilityTermYearsMax: 50,
  liabilityRateMax: 20,
  rateScheduleMaxCount: 20,
  prepaymentMaxCount: 12,
  prepaymentFeeMax: 100
});

export const DEFAULT_HOUSEHOLD = Object.freeze({
  id: "household-default",
  name: "匿名世帯"
});

// 住宅ローン金利が未指定のときの既定値(%)。フォーム表示(syncForm)と
// 正規化(normalizeLiability)の両方で同じ値を使い、UIと計算の解釈を一致させる。
export const DEFAULT_LIABILITY_ANNUAL_RATE = 1;

export const MODEL_LIMITS = Object.freeze({
  scenarioNameMaxLength: 40,
  scenarioMaxCount: 12,
  householdNameMaxLength: 40
});

const number = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const clampNumber = (value, min, max, fallback = 0) => clamp(number(value, fallback), min, max);
const round = (value) => Math.round(number(value, 0) * 10) / 10;
const normalizeText = (value, fallback, maxLength) => String(value || fallback).trim().slice(0, maxLength) || fallback;
const isoTimestamp = (value, fallback = new Date().toISOString()) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date.toISOString();
};
const createId = (prefix) => {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
};
const uniqueId = (id, seen, prefix) => {
  const base = normalizeText(id, createId(prefix), PLAN_LIMITS.eventIdMaxLength);
  let candidate = base;
  let count = 2;
  while (seen.has(candidate)) {
    const suffix = `-${count}`;
    candidate = `${base.slice(0, PLAN_LIMITS.eventIdMaxLength - suffix.length)}${suffix}`;
    count += 1;
  }
  seen.add(candidate);
  return candidate;
};

export function normalizePlan(input = {}, baseYear = CURRENT_YEAR) {
  const eventIds = new Set();
  const liabilityIds = new Set();
  const recurringItemIds = new Set();
  return {
    initialAssets: clampNumber(input.initialAssets, PLAN_LIMITS.moneyMin, PLAN_LIMITS.moneyMax, DEFAULT_PLAN.initialAssets),
    annualIncome: clampNumber(input.annualIncome, PLAN_LIMITS.moneyMin, PLAN_LIMITS.moneyMax, DEFAULT_PLAN.annualIncome),
    annualExpenses: clampNumber(input.annualExpenses, PLAN_LIMITS.moneyMin, PLAN_LIMITS.moneyMax, DEFAULT_PLAN.annualExpenses),
    years: clamp(Math.round(number(input.years, DEFAULT_PLAN.years)), PLAN_LIMITS.yearsMin, PLAN_LIMITS.yearsMax),
    incomeGrowthRate: clampNumber(input.incomeGrowthRate, PLAN_LIMITS.rateMin, PLAN_LIMITS.rateMax, DEFAULT_PLAN.incomeGrowthRate),
    inflationRate: clampNumber(input.inflationRate, PLAN_LIMITS.inflationRateMin, PLAN_LIMITS.rateMax, DEFAULT_PLAN.inflationRate),
    investmentReturnRate: clampNumber(input.investmentReturnRate, PLAN_LIMITS.rateMin, PLAN_LIMITS.rateMax, DEFAULT_PLAN.investmentReturnRate),
    currentAge: clamp(Math.round(number(input.currentAge, DEFAULT_PLAN.currentAge)), PLAN_LIMITS.ageMin, PLAN_LIMITS.ageMax),
    retirementAge: clamp(Math.round(number(input.retirementAge, DEFAULT_PLAN.retirementAge)), PLAN_LIMITS.ageMin, PLAN_LIMITS.ageMax),
    pensionStartAge: clamp(Math.round(number(input.pensionStartAge, DEFAULT_PLAN.pensionStartAge)), PLAN_LIMITS.pensionStartAgeMin, PLAN_LIMITS.pensionStartAgeMax),
    pensionAnnualAmount: clampNumber(input.pensionAnnualAmount, PLAN_LIMITS.moneyMin, PLAN_LIMITS.moneyMax, DEFAULT_PLAN.pensionAnnualAmount),
    liabilities: Array.isArray(input.liabilities) ? input.liabilities
      .slice(0, PLAN_LIMITS.liabilityMaxCount)
      .map((liability, index) => normalizeLiability(liability, `liability-${index}`, liabilityIds)) : [],
    recurringItems: Array.isArray(input.recurringItems) ? input.recurringItems
      .slice(0, PLAN_LIMITS.recurringItemMaxCount)
      .map((item, index) => normalizeRecurringItem(item, `recurring-${index}`, recurringItemIds, baseYear)) : [],
    events: Array.isArray(input.events) ? input.events
      .slice(0, PLAN_LIMITS.eventMaxCount)
      .map((event, index) => ({
        id: uniqueId(event.id || `event-${index}`, eventIds, "event"),
        year: Math.round(number(event.year, baseYear)),
        name: normalizeText(event.name, "名称未設定", PLAN_LIMITS.eventNameMaxLength),
        amount: clampNumber(event.amount, PLAN_LIMITS.eventAmountMin, PLAN_LIMITS.eventAmountMax)
      }))
      // 現在年に依存しない絶対的な妥当年の範囲で保持する。試算期間外のイベントは
      // simulatePlan が対象年のみを描画するので、ここでは破棄しない。
      .filter((event) => Number.isFinite(event.year) && event.year >= MIN_PLAUSIBLE_YEAR && event.year <= MAX_PLAUSIBLE_YEAR) : []
  };
}

export function normalizeRecurringItem(input = {}, fallbackId = "recurring-0", seen = new Set(), baseYear = CURRENT_YEAR) {
  const startYear = clamp(Math.round(number(input.startYear, baseYear)), MIN_PLAUSIBLE_YEAR, MAX_PLAUSIBLE_YEAR);
  const endYear = clamp(Math.round(number(input.endYear, startYear)), MIN_PLAUSIBLE_YEAR, MAX_PLAUSIBLE_YEAR);
  return {
    id: uniqueId(input.id || fallbackId, seen, "recurring"),
    type: input.type === "expense" ? "expense" : "income",
    name: normalizeText(input.name, input.type === "expense" ? "期間支出" : "期間収入", PLAN_LIMITS.recurringItemNameMaxLength),
    startYear,
    endYear: Math.max(startYear, endYear),
    annualAmount: clampNumber(input.annualAmount, PLAN_LIMITS.moneyMin, PLAN_LIMITS.moneyMax),
    growthRate: clampNumber(input.growthRate, PLAN_LIMITS.rateMin, PLAN_LIMITS.rateMax)
  };
}

export function summarizeRecurringItemsByYear(rawItems = [], years = DEFAULT_PLAN.years, baseYear = CURRENT_YEAR) {
  const itemIds = new Set();
  const items = Array.isArray(rawItems)
    ? rawItems.slice(0, PLAN_LIMITS.recurringItemMaxCount).map((item, index) => normalizeRecurringItem(item, `recurring-${index}`, itemIds, baseYear))
    : [];
  return Array.from({ length: years }, (_, index) => {
    const year = baseYear + index;
    const activeItems = items.filter((item) => item.startYear <= year && item.endYear >= year);
    const incomeItems = activeItems.filter((item) => item.type === "income");
    const expenseItems = activeItems.filter((item) => item.type === "expense");
    const amountAtYear = (item) => item.annualAmount * ((1 + item.growthRate / 100) ** Math.max(0, year - item.startYear));
    return {
      year,
      income: round(incomeItems.reduce((sum, item) => sum + amountAtYear(item), 0)),
      expenses: round(expenseItems.reduce((sum, item) => sum + amountAtYear(item), 0)),
      items: activeItems
    };
  });
}

function normalizeYearMonth(value, fallback = `${CURRENT_YEAR}-01`) {
  const match = String(value || fallback).match(/^(\d{4})-(\d{1,2})$/);
  if (!match) return fallback;
  const year = clamp(Math.round(number(match[1], CURRENT_YEAR)), MIN_PLAUSIBLE_YEAR, MAX_PLAUSIBLE_YEAR);
  const month = clamp(Math.round(number(match[2], 1)), 1, 12);
  return `${year}-${String(month).padStart(2, "0")}`;
}

function monthIndex(yearMonth) {
  const [year, month] = normalizeYearMonth(yearMonth).split("-").map(Number);
  return year * 12 + month - 1;
}

function yearMonthFromIndex(index) {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${String(month).padStart(2, "0")}`;
}

function paymentForBalance(balance, monthlyRate, monthsRemaining) {
  if (monthsRemaining <= 0) return balance;
  if (monthlyRate === 0) return balance / monthsRemaining;
  const factor = (1 + monthlyRate) ** monthsRemaining;
  return balance * monthlyRate * factor / (factor - 1);
}

function rateAtMonth(liability, currentMonthIndex) {
  const applicable = liability.rateSchedule
    .findLast((item) => monthIndex(item.fromYearMonth) <= currentMonthIndex);
  return (applicable?.annualRate ?? liability.annualRate) / 100 / 12;
}

export function normalizeRateSchedule(input = []) {
  return Array.isArray(input) ? input
    .slice(0, PLAN_LIMITS.rateScheduleMaxCount)
    .map((item) => ({
      fromYearMonth: normalizeYearMonth(item.fromYearMonth),
      annualRate: clampNumber(item.annualRate, 0, PLAN_LIMITS.liabilityRateMax)
    }))
    .sort((a, b) => monthIndex(a.fromYearMonth) - monthIndex(b.fromYearMonth)) : [];
}

// 繰上返済（期間短縮型・返済額軽減型）を正規化する。手数料は元本・利息と分離した
// 別コストとして保持する。金額が0以下の入力は破棄し、月次インデックス順に整列して
// 上限件数まで残す。未指定・不正な入力は空配列（後方互換・schemaVersionは1のまま）。
export function normalizePrepayments(input = []) {
  return Array.isArray(input) ? input
    .map((item) => ({
      yearMonth: normalizeYearMonth(item.yearMonth),
      amount: clampNumber(item.amount, 0, PLAN_LIMITS.liabilityPrincipalMax),
      type: item.type === "reduce" ? "reduce" : "shorten",
      fee: clampNumber(item.fee, 0, PLAN_LIMITS.prepaymentFeeMax)
    }))
    .filter((item) => item.amount > 0)
    .sort((a, b) => monthIndex(a.yearMonth) - monthIndex(b.yearMonth))
    .slice(0, PLAN_LIMITS.prepaymentMaxCount) : [];
}

export function normalizeLiability(input = {}, fallbackId = "liability-0", seen = new Set()) {
  return {
    id: uniqueId(input.id || fallbackId, seen, "liability"),
    type: input.type === "other" ? "other" : "mortgage",
    name: normalizeText(input.name, "住宅ローン", PLAN_LIMITS.liabilityNameMaxLength),
    principal: clampNumber(input.principal, 0, PLAN_LIMITS.liabilityPrincipalMax),
    borrowedYearMonth: normalizeYearMonth(input.borrowedYearMonth),
    termYears: clamp(Math.round(number(input.termYears, 35)), PLAN_LIMITS.liabilityTermYearsMin, PLAN_LIMITS.liabilityTermYearsMax),
    repaymentMethod: input.repaymentMethod === "equalPrincipal" ? "equalPrincipal" : "equalPayment",
    rateType: input.rateType === "variable" || input.rateType === "scheduled" ? input.rateType : "fixed",
    annualRate: clampNumber(input.annualRate, 0, PLAN_LIMITS.liabilityRateMax, DEFAULT_LIABILITY_ANNUAL_RATE),
    rateSchedule: normalizeRateSchedule(input.rateSchedule),
    prepayments: normalizePrepayments(input.prepayments)
  };
}

export function createMonthlyRepaymentSchedule(rawLiability) {
  const liability = normalizeLiability(rawLiability);
  const totalMonths = liability.termYears * 12;
  const start = monthIndex(liability.borrowedYearMonth);
  const isEqualPrincipal = liability.repaymentMethod === "equalPrincipal";
  // 繰上返済を月次インデックスで引けるようにまとめる。
  const prepaymentsByMonth = new Map();
  for (const prepayment of liability.prepayments) {
    const key = monthIndex(prepayment.yearMonth);
    const list = prepaymentsByMonth.get(key) ?? [];
    list.push(prepayment);
    prepaymentsByMonth.set(key, list);
  }
  let balance = liability.principal;
  // 元金均等の毎月元金と、元利均等の返済額。元利均等の返済額は毎月ではなく金利変更と
  // 返済額軽減型の繰上返済のときだけ再計算する。これにより期間短縮型では返済額が
  // 据え置かれて完済が早まり（繰上分が返済額へ吸収されない）、返済額軽減型では
  // 残期間を保ったまま返済額が下がる。金利一定区間では毎月再計算と同一の結果になる。
  let fixedPrincipal = totalMonths ? liability.principal / totalMonths : liability.principal;
  let scheduledPayment = null;
  let previousRate = null;
  const rows = [];

  for (let offset = 0; offset < totalMonths && balance > 0; offset += 1) {
    const currentIndex = start + offset;
    const monthsRemaining = totalMonths - offset;
    const monthlyRate = rateAtMonth(liability, currentIndex);
    const interest = balance * monthlyRate;
    if (!isEqualPrincipal && (scheduledPayment === null || monthlyRate !== previousRate)) {
      scheduledPayment = paymentForBalance(balance, monthlyRate, monthsRemaining);
    }
    previousRate = monthlyRate;
    const payment = isEqualPrincipal ? fixedPrincipal + interest : scheduledPayment;
    const principalPayment = Math.min(balance, Math.max(0, payment - interest));
    balance = Math.max(0, balance - principalPayment);

    // 当月の繰上返済を通常返済後の残高へ適用する。手数料は残高を減らさない別コスト。
    let prepaymentApplied = 0;
    let prepaymentFee = 0;
    let reduceTriggered = false;
    for (const prepayment of prepaymentsByMonth.get(currentIndex) ?? []) {
      const extraPrincipal = Math.min(balance, prepayment.amount);
      balance = Math.max(0, balance - extraPrincipal);
      prepaymentApplied += extraPrincipal;
      prepaymentFee += prepayment.fee;
      if (prepayment.type === "reduce") reduceTriggered = true;
    }
    // 返済額軽減型: 残りの当初期間を保ったまま次月以降の返済額を再計算して引き下げる。
    // 期間短縮型: 返済額は据え置き（再計算しない）、残高減少で完済が早まる。
    if (reduceTriggered && balance > 0) {
      const monthsAfter = monthsRemaining - 1;
      if (isEqualPrincipal) {
        fixedPrincipal = monthsAfter > 0 ? balance / monthsAfter : balance;
      } else {
        scheduledPayment = paymentForBalance(balance, monthlyRate, monthsAfter);
      }
    }

    rows.push({
      yearMonth: yearMonthFromIndex(currentIndex),
      year: Math.floor(currentIndex / 12),
      month: (currentIndex % 12) + 1,
      annualRate: round(monthlyRate * 12 * 100),
      payment: round(principalPayment + interest + prepaymentApplied),
      principal: round(principalPayment + prepaymentApplied),
      interest: round(interest),
      balance: round(balance),
      prepayment: round(prepaymentApplied),
      prepaymentFee: round(prepaymentFee)
    });
  }

  return rows;
}

export function summarizeLiabilitiesByYear(rawLiabilities = [], years = DEFAULT_PLAN.years, baseYear = CURRENT_YEAR) {
  const liabilities = Array.isArray(rawLiabilities) ? rawLiabilities.map((liability) => normalizeLiability(liability)) : [];
  const rows = Array.from({ length: years }, (_, index) => ({
    year: baseYear + index,
    liabilityPayment: 0,
    liabilityPrincipal: 0,
    liabilityInterest: 0,
    liabilityPrepaymentFee: 0,
    closingDebt: 0
  }));

  for (const liability of liabilities) {
    const schedule = createMonthlyRepaymentSchedule(liability);
    // Single pass over the schedule: fold each monthly row into its year bucket
    // and remember the last balance seen per year (rows are chronological).
    const balanceByYear = new Map();
    for (const item of schedule) {
      const bucket = rows[item.year - baseYear];
      if (!bucket) continue;
      // 繰上返済の元本は item.payment / item.principal に含まれる。手数料は元本・利息へ
      // 混ぜず、実際の現金支出として年間返済額（liabilityPayment）にだけ加える。
      bucket.liabilityPayment += item.payment + item.prepaymentFee;
      bucket.liabilityPrincipal += item.principal;
      bucket.liabilityInterest += item.interest;
      bucket.liabilityPrepaymentFee += item.prepaymentFee;
      balanceByYear.set(item.year, item.balance);
    }

    // Walk years in order, carrying forward the last-known balance. Years before
    // the schedule's first row keep the full principal; years after payoff keep 0.
    let lastBalance;
    for (const row of rows) {
      if (balanceByYear.has(row.year)) lastBalance = balanceByYear.get(row.year);
      row.closingDebt += lastBalance ?? (monthIndex(liability.borrowedYearMonth) > row.year * 12 + 11 ? liability.principal : 0);
    }
  }

  return rows.map((row) => ({
    ...row,
    liabilityPayment: round(row.liabilityPayment),
    liabilityPrincipal: round(row.liabilityPrincipal),
    liabilityInterest: round(row.liabilityInterest),
    liabilityPrepaymentFee: round(row.liabilityPrepaymentFee),
    closingDebt: round(row.closingDebt)
  }));
}

export function simulatePlan(rawPlan, baseYear = CURRENT_YEAR) {
  const plan = normalizePlan(rawPlan, baseYear);
  let assets = plan.initialAssets;
  const rows = [];
  const liabilityRows = summarizeLiabilitiesByYear(plan.liabilities, plan.years, baseYear);
  const recurringRows = summarizeRecurringItemsByYear(plan.recurringItems, plan.years, baseYear);

  for (let index = 0; index < plan.years; index += 1) {
    const year = baseYear + index;
    const age = plan.currentAge + index;
    const recurringRow = recurringRows[index];
    // 給与は退職年齢の到達年から停止し、年金は年金開始年齢から名目固定で加算する。
    const salary = age < plan.retirementAge ? plan.annualIncome * ((1 + plan.incomeGrowthRate / 100) ** index) : 0;
    const pensionIncome = age >= plan.pensionStartAge ? plan.pensionAnnualAmount : 0;
    const baseIncome = salary;
    const baseExpenses = plan.annualExpenses * ((1 + plan.inflationRate / 100) ** index);
    const income = salary + pensionIncome + (recurringRow?.income ?? 0);
    const expenses = baseExpenses + (recurringRow?.expenses ?? 0);
    const yearEvents = plan.events.filter((event) => event.year === year);
    const eventAmount = yearEvents.reduce((sum, event) => sum + event.amount, 0);
    const liabilityRow = liabilityRows[index];
    // 運用益は正の資産にのみ適用する。資産がマイナス（赤字）の年は借入コストであり、
    // 運用利回りを掛けて赤字を複利で拡大させる挙動を避けるため運用益を0にする。
    const investmentGain = Math.max(0, assets) * (plan.investmentReturnRate / 100);
    const liabilityPayment = liabilityRow?.liabilityPayment ?? 0;
    const netCashflow = income - expenses + eventAmount + investmentGain - liabilityPayment;
    assets += netCashflow;
    rows.push({
      year,
      age,
      income: round(income),
      expenses: round(expenses),
      baseIncome: round(baseIncome),
      pensionIncome: round(pensionIncome),
      baseExpenses: round(baseExpenses),
      recurringIncome: recurringRow?.income ?? 0,
      recurringExpenses: recurringRow?.expenses ?? 0,
      recurringItems: recurringRow?.items ?? [],
      events: yearEvents,
      eventAmount: round(eventAmount),
      liabilityPayment: round(liabilityPayment),
      liabilityPrincipal: liabilityRow?.liabilityPrincipal ?? 0,
      liabilityInterest: liabilityRow?.liabilityInterest ?? 0,
      investmentGain: round(investmentGain),
      netCashflow: round(netCashflow),
      closingAssets: round(assets),
      closingDebt: liabilityRow?.closingDebt ?? 0,
      netWorth: round(assets - (liabilityRow?.closingDebt ?? 0))
    });
  }

  const lowest = rows.reduce((min, row) => row.closingAssets < min.closingAssets ? row : min, rows[0]);
  const simulatedEvents = plan.events.filter((event) => event.year >= baseYear && event.year < baseYear + plan.years);
  const coveredEvents = simulatedEvents.filter((event) => {
    const row = rows.find((item) => item.year === event.year);
    return row && row.closingAssets >= 0;
  }).length;

  return {
    plan,
    rows,
    metrics: {
      finalAssets: rows.at(-1)?.closingAssets ?? plan.initialAssets,
      lowestAssets: lowest?.closingAssets ?? plan.initialAssets,
      lowestYear: lowest?.year ?? baseYear,
      firstDeficitYear: rows.find((row) => row.closingAssets < 0)?.year ?? null,
      finalDebt: rows.at(-1)?.closingDebt ?? 0,
      finalNetWorth: rows.at(-1)?.netWorth ?? plan.initialAssets,
      totalLiabilityPayments: round(rows.reduce((sum, row) => sum + row.liabilityPayment, 0)),
      totalLiabilityInterest: round(rows.reduce((sum, row) => sum + row.liabilityInterest, 0)),
      savingsRate: plan.annualIncome ? round(((plan.annualIncome - plan.annualExpenses) / plan.annualIncome) * 100) : 0,
      eventCoverageRate: simulatedEvents.length ? Math.round((coveredEvents / simulatedEvents.length) * 100) : 100,
      simulatedEventCount: simulatedEvents.length
    }
  };
}

// 名目値をインフレ率で割り引き、基準年の購買力（実質値）へ換算する。
// インフレ率0%以下や経過年数0以下では名目値をそのまま返す（割引しない）。
export function toRealValue(value, inflationRate, yearsFromBase) {
  const amount = number(value, 0);
  const rate = number(inflationRate, 0);
  if (rate <= 0) return amount;
  return amount / ((1 + rate / 100) ** Math.max(0, number(yearsFromBase, 0)));
}

// simulatePlanの行のうち万円単位の金額フィールド。実質換算ではこれらだけを割り引き、
// 年・年齢・イベント・期間付き収支の一覧などの非金額フィールドは変更しない。
const REAL_MONEY_ROW_FIELDS = Object.freeze([
  "income", "expenses", "baseIncome", "pensionIncome", "baseExpenses",
  "recurringIncome", "recurringExpenses", "eventAmount",
  "liabilityPayment", "liabilityPrincipal", "liabilityInterest",
  "investmentGain", "netCashflow", "closingAssets", "closingDebt", "netWorth"
]);

// 年次行の金額フィールドを基準年価値の実質値へ換算した新しい配列を返す。
// 入力の行配列・行オブジェクトは変更しない（表示用の純関数）。
export function toRealRows(rows, inflationRate, baseYear) {
  if (!Array.isArray(rows)) return [];
  const base = number(baseYear, rows[0]?.year ?? CURRENT_YEAR);
  return rows.map((row) => {
    const yearsFromBase = number(row.year, base) - base;
    const next = { ...row };
    for (const field of REAL_MONEY_ROW_FIELDS) {
      if (field in next) next[field] = round(toRealValue(next[field], inflationRate, yearsFromBase));
    }
    return next;
  });
}

export function createImprovedPlan(plan) {
  const normalized = normalizePlan(plan);
  return { ...normalized, annualIncome: normalized.annualIncome + 60 };
}

// 主要な前提を1項目ずつ悪化させた、決定的なストレス試算のバリアントを作る。
// モンテカルロのような確率的シナリオではなく、単一要因を動かした説明可能な比較を返す。
// 各バリアントはnormalizePlan(rawPlan, baseYear)を基点にし、入力プランは変更しない。
export function createStressVariants(rawPlan, baseYear = CURRENT_YEAR) {
  const base = normalizePlan(rawPlan, baseYear);
  const variants = [
    {
      id: "return-zero",
      label: "運用0%",
      plan: normalizePlan({ ...base, investmentReturnRate: 0 }, baseYear)
    },
    {
      id: "inflation-up",
      label: "インフレ+1%",
      plan: normalizePlan({ ...base, inflationRate: base.inflationRate + 1 }, baseYear)
    },
    {
      id: "income-down",
      label: "収入-10%",
      plan: normalizePlan({ ...base, annualIncome: base.annualIncome * 0.9 }, baseYear)
    }
  ];

  const hasMortgage = base.liabilities.some((liability) => liability.principal > 0);
  if (hasMortgage) {
    variants.push({
      id: "rate-up",
      label: "金利+1%",
      plan: normalizePlan({
        ...base,
        liabilities: base.liabilities.map((liability) => ({
          ...liability,
          annualRate: liability.annualRate + 1,
          rateSchedule: liability.rateSchedule.map((item) => ({ ...item, annualRate: item.annualRate + 1 }))
        }))
      }, baseYear)
    });
  }

  return variants;
}

export function normalizeHousehold(input = {}) {
  return {
    id: normalizeText(input.id, DEFAULT_HOUSEHOLD.id, PLAN_LIMITS.eventIdMaxLength),
    name: normalizeText(input.name, DEFAULT_HOUSEHOLD.name, MODEL_LIMITS.householdNameMaxLength)
  };
}

export function createScenario({ id = createId("scenario"), name = "基本プラン", plan = DEFAULT_PLAN, createdAt, updatedAt } = {}) {
  const now = new Date().toISOString();
  return normalizeScenario({ id, name, plan, createdAt: createdAt || now, updatedAt: updatedAt || now });
}

export function normalizeScenario(input = {}, fallbackName = "基本プラン") {
  const now = new Date().toISOString();
  return {
    id: normalizeText(input.id, createId("scenario"), PLAN_LIMITS.eventIdMaxLength),
    name: normalizeText(input.name, fallbackName, MODEL_LIMITS.scenarioNameMaxLength),
    plan: normalizePlan(input.plan || input),
    createdAt: isoTimestamp(input.createdAt, now),
    updatedAt: isoTimestamp(input.updatedAt, now)
  };
}

export function createSaveData({ household = DEFAULT_HOUSEHOLD, scenarios, appVersion = APP_VERSION, createdAt, updatedAt, activeScenarioId } = {}) {
  const now = new Date().toISOString();
  const scenarioIds = new Set();
  const normalizedScenarios = Array.isArray(scenarios) && scenarios.length
    ? scenarios.slice(0, MODEL_LIMITS.scenarioMaxCount).map((scenario, index) => {
      const normalized = normalizeScenario(scenario, index === 0 ? "基本プラン" : `シナリオ${index + 1}`);
      return { ...normalized, id: uniqueId(normalized.id, scenarioIds, "scenario") };
    })
    : [createScenario({ createdAt: createdAt || now, updatedAt: updatedAt || now })];
  const activeId = normalizedScenarios.some((scenario) => scenario.id === activeScenarioId)
    ? activeScenarioId
    : normalizedScenarios[0].id;

  return {
    schemaVersion: SCHEMA_VERSION,
    appVersion: normalizeText(appVersion, APP_VERSION, 20),
    createdAt: isoTimestamp(createdAt, now),
    updatedAt: isoTimestamp(updatedAt, now),
    currencyUnit: CURRENCY_UNIT,
    household: normalizeHousehold(household),
    activeScenarioId: activeId,
    scenarios: normalizedScenarios
  };
}

export function normalizeSaveData(input = {}) {
  if (input.schemaVersion !== SCHEMA_VERSION) {
    throw new Error(`Unsupported schemaVersion: ${input.schemaVersion ?? "missing"}`);
  }
  if (input.currencyUnit && input.currencyUnit !== CURRENCY_UNIT) {
    throw new Error(`Unsupported currencyUnit: ${input.currencyUnit}`);
  }
  return createSaveData(input);
}

export function getActiveScenario(data) {
  const normalized = normalizeSaveData(data);
  return normalized.scenarios.find((scenario) => scenario.id === normalized.activeScenarioId) || normalized.scenarios[0];
}

export function updateScenarioPlan(data, scenarioId, plan, timestamp = new Date().toISOString()) {
  const normalized = normalizeSaveData(data);
  const scenarios = normalized.scenarios.map((scenario) => scenario.id === scenarioId
    ? { ...scenario, plan: normalizePlan(plan), updatedAt: isoTimestamp(timestamp) }
    : scenario);
  return createSaveData({ ...normalized, scenarios, updatedAt: timestamp, activeScenarioId: scenarioId });
}

export function renameScenario(data, scenarioId, name, timestamp = new Date().toISOString()) {
  const normalized = normalizeSaveData(data);
  const scenarios = normalized.scenarios.map((scenario) => scenario.id === scenarioId
    ? { ...scenario, name, updatedAt: isoTimestamp(timestamp) }
    : scenario);
  return createSaveData({ ...normalized, scenarios, updatedAt: timestamp, activeScenarioId: scenarioId });
}

export function duplicateScenario(data, scenarioId, timestamp = new Date().toISOString()) {
  const normalized = normalizeSaveData(data);
  const source = normalized.scenarios.find((scenario) => scenario.id === scenarioId) || normalized.scenarios[0];
  if (normalized.scenarios.length >= MODEL_LIMITS.scenarioMaxCount) return normalized;
  const suffix = " コピー";
  const copyName = `${source.name.slice(0, MODEL_LIMITS.scenarioNameMaxLength - suffix.length)}${suffix}`;
  const copy = createScenario({
    id: createId("scenario"),
    name: copyName,
    plan: source.plan,
    createdAt: timestamp,
    updatedAt: timestamp
  });
  return createSaveData({
    ...normalized,
    updatedAt: timestamp,
    activeScenarioId: copy.id,
    scenarios: [...normalized.scenarios, copy]
  });
}

export function deleteScenario(data, scenarioId, timestamp = new Date().toISOString()) {
  const normalized = normalizeSaveData(data);
  const remaining = normalized.scenarios.filter((scenario) => scenario.id !== scenarioId);
  const scenarios = remaining.length ? remaining : [createScenario({ createdAt: timestamp, updatedAt: timestamp })];
  return createSaveData({
    ...normalized,
    updatedAt: timestamp,
    activeScenarioId: scenarios[0].id,
    scenarios
  });
}
