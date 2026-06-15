export const CURRENT_YEAR = 2026;

export const DEFAULT_PLAN = Object.freeze({
  initialAssets: 750,
  annualIncome: 720,
  annualExpenses: 540,
  years: 20,
  incomeGrowthRate: 1,
  inflationRate: 1.5,
  investmentReturnRate: 3,
  events: [
    { id: "move", year: 2027, name: "引越し", amount: -150 },
    { id: "car", year: 2029, name: "車購入", amount: -250 },
    { id: "school", year: 2041, name: "大学入学", amount: -480 }
  ]
});

const number = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const round = (value) => Math.round(value * 10) / 10;

export function normalizePlan(input = {}) {
  return {
    initialAssets: Math.max(0, number(input.initialAssets, DEFAULT_PLAN.initialAssets)),
    annualIncome: Math.max(0, number(input.annualIncome, DEFAULT_PLAN.annualIncome)),
    annualExpenses: Math.max(0, number(input.annualExpenses, DEFAULT_PLAN.annualExpenses)),
    years: Math.min(50, Math.max(5, Math.round(number(input.years, DEFAULT_PLAN.years)))),
    incomeGrowthRate: number(input.incomeGrowthRate, DEFAULT_PLAN.incomeGrowthRate),
    inflationRate: Math.max(0, number(input.inflationRate, DEFAULT_PLAN.inflationRate)),
    investmentReturnRate: number(input.investmentReturnRate, DEFAULT_PLAN.investmentReturnRate),
    events: Array.isArray(input.events) ? input.events
      .map((event, index) => ({
        id: String(event.id || `event-${index}`),
        year: Math.round(number(event.year, CURRENT_YEAR)),
        name: String(event.name || "名称未設定").slice(0, 40),
        amount: number(event.amount)
      }))
      .filter((event) => event.year >= CURRENT_YEAR && event.year < CURRENT_YEAR + 50) : []
  };
}

export function simulatePlan(rawPlan) {
  const plan = normalizePlan(rawPlan);
  let assets = plan.initialAssets;
  const rows = [];

  for (let index = 0; index < plan.years; index += 1) {
    const year = CURRENT_YEAR + index;
    const income = plan.annualIncome * ((1 + plan.incomeGrowthRate / 100) ** index);
    const expenses = plan.annualExpenses * ((1 + plan.inflationRate / 100) ** index);
    const yearEvents = plan.events.filter((event) => event.year === year);
    const eventAmount = yearEvents.reduce((sum, event) => sum + event.amount, 0);
    const investmentGain = assets * (plan.investmentReturnRate / 100);
    const netCashflow = income - expenses + eventAmount + investmentGain;
    assets += netCashflow;
    rows.push({
      year,
      income: round(income),
      expenses: round(expenses),
      events: yearEvents,
      eventAmount: round(eventAmount),
      investmentGain: round(investmentGain),
      netCashflow: round(netCashflow),
      closingAssets: round(assets)
    });
  }

  const lowest = rows.reduce((min, row) => row.closingAssets < min.closingAssets ? row : min, rows[0]);
  const simulatedEvents = plan.events.filter((event) => event.year < CURRENT_YEAR + plan.years);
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
      lowestYear: lowest?.year ?? CURRENT_YEAR,
      firstDeficitYear: rows.find((row) => row.closingAssets < 0)?.year ?? null,
      savingsRate: plan.annualIncome ? round(((plan.annualIncome - plan.annualExpenses) / plan.annualIncome) * 100) : 0,
      eventCoverageRate: simulatedEvents.length ? Math.round((coveredEvents / simulatedEvents.length) * 100) : 100,
      simulatedEventCount: simulatedEvents.length
    }
  };
}

export function createImprovedPlan(plan) {
  const normalized = normalizePlan(plan);
  return { ...normalized, annualIncome: normalized.annualIncome + 60 };
}
