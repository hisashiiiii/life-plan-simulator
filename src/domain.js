export const CURRENT_YEAR = 2026;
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
  eventNameMaxLength: 40,
  eventIdMaxLength: 80,
  eventMaxCount: 30
});

export const DEFAULT_HOUSEHOLD = Object.freeze({
  id: "household-default",
  name: "匿名世帯"
});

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

export function normalizePlan(input = {}) {
  const eventIds = new Set();
  return {
    initialAssets: clampNumber(input.initialAssets, PLAN_LIMITS.moneyMin, PLAN_LIMITS.moneyMax, DEFAULT_PLAN.initialAssets),
    annualIncome: clampNumber(input.annualIncome, PLAN_LIMITS.moneyMin, PLAN_LIMITS.moneyMax, DEFAULT_PLAN.annualIncome),
    annualExpenses: clampNumber(input.annualExpenses, PLAN_LIMITS.moneyMin, PLAN_LIMITS.moneyMax, DEFAULT_PLAN.annualExpenses),
    years: clamp(Math.round(number(input.years, DEFAULT_PLAN.years)), PLAN_LIMITS.yearsMin, PLAN_LIMITS.yearsMax),
    incomeGrowthRate: clampNumber(input.incomeGrowthRate, PLAN_LIMITS.rateMin, PLAN_LIMITS.rateMax, DEFAULT_PLAN.incomeGrowthRate),
    inflationRate: clampNumber(input.inflationRate, PLAN_LIMITS.inflationRateMin, PLAN_LIMITS.rateMax, DEFAULT_PLAN.inflationRate),
    investmentReturnRate: clampNumber(input.investmentReturnRate, PLAN_LIMITS.rateMin, PLAN_LIMITS.rateMax, DEFAULT_PLAN.investmentReturnRate),
    events: Array.isArray(input.events) ? input.events
      .slice(0, PLAN_LIMITS.eventMaxCount)
      .map((event, index) => ({
        id: uniqueId(event.id || `event-${index}`, eventIds, "event"),
        year: Math.round(number(event.year, CURRENT_YEAR)),
        name: normalizeText(event.name, "名称未設定", PLAN_LIMITS.eventNameMaxLength),
        amount: clampNumber(event.amount, PLAN_LIMITS.eventAmountMin, PLAN_LIMITS.eventAmountMax)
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
