import {
  CURRENT_YEAR,
  DEFAULT_LIABILITY_ANNUAL_RATE,
  DEFAULT_PLAN,
  PLAN_LIMITS,
  createImprovedPlan,
  createMonthlyRepaymentSchedule,
  createSaveData,
  createStressVariants,
  deleteScenario,
  duplicateScenario,
  getActiveScenario,
  normalizePlan,
  renameScenario,
  simulatePlan,
  toRealRows,
  updateScenarioPlan
} from "./domain.js";
import { buildPlanFromFormValues } from "./form-model.js";
import {
  EDUCATION_BIRTH_YEAR_OFFSET_MAX,
  EDUCATION_BIRTH_YEAR_OFFSET_MIN,
  EDUCATION_PATH_PRESETS,
  createEducationItems
} from "./education-presets.js";
import { estimateNetIncome, estimateNetRatio } from "./net-income.js";
import {
  createBrowserStorageAdapter,
  deleteStoredData,
  exportCashflowCsv,
  exportEncryptedSaveData,
  exportSaveData,
  importEncryptedSaveData,
  importSaveData
} from "./storage.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const form = document.querySelector("#plan-form");
const eventList = document.querySelector("#event-list");
const eventTemplate = document.querySelector("#event-template");
const recurringList = document.querySelector("#recurring-list");
const recurringTemplate = document.querySelector("#recurring-template");
const scenarioNameInput = document.querySelector("#scenario-name");
const scenarioList = document.querySelector("#scenario-list");
const importJsonInput = document.querySelector("#import-json-input");
const importEncryptedInput = document.querySelector("#import-encrypted-input");
const educationBirthYearInput = document.querySelector("#education-birth-year");
const educationPathSelect = document.querySelector("#education-path-select");
const grossIncomeInput = document.querySelector("#gross-income-input");
const storageAdapter = await createBrowserStorageAdapter({ indexedDB, localStorage });
let stored = await storageAdapter.load();
let state = getActiveScenario(stored.data).plan;
// 表示モードは保存しない表示専用の設定。リロード時は常に名目へ戻る。
// "nominal" = 名目値、"real" = 基準年（試算初年）の購買力へ割り引いた実質値。
let displayMode = "nominal";

function defaultData() {
  return createSaveData({ scenarios: [{ id: "scenario-default", name: "基本プラン", plan: DEFAULT_PLAN }] });
}

function formatMoney(value, sign = false) {
  const rounded = Number.isFinite(Number(value)) ? Math.round(Number(value)) : 0;
  return `${sign && rounded > 0 ? "+" : ""}${rounded.toLocaleString("ja-JP")}万円`;
}

function setText(selector, value) {
  document.querySelector(selector).textContent = value;
}

function createElement(tagName, options = {}) {
  const element = document.createElement(tagName);
  if (options.className) element.className = options.className;
  if (options.text !== undefined) element.textContent = options.text;
  return element;
}

function activeScenario() {
  return getActiveScenario(stored.data);
}

function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--";
  return new Intl.DateTimeFormat("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

function syncForm() {
  const scenario = activeScenario();
  state = scenario.plan;
  const mortgage = state.liabilities[0];
  scenarioNameInput.value = scenario.name;
  syncScenarioControls();
  Object.entries(state).forEach(([key, value]) => {
    const input = form.elements.namedItem(key);
    if (input && key !== "events") input.value = value;
  });
  form.elements.namedItem("mortgagePrincipal").value = mortgage?.principal ?? 0;
  form.elements.namedItem("mortgageBorrowedYearMonth").value = mortgage?.borrowedYearMonth ?? `${CURRENT_YEAR}-01`;
  form.elements.namedItem("mortgageTermYears").value = mortgage?.termYears ?? 35;
  form.elements.namedItem("mortgageAnnualRate").value = mortgage?.annualRate ?? DEFAULT_LIABILITY_ANNUAL_RATE;
  form.elements.namedItem("mortgageRepaymentMethod").value = mortgage?.repaymentMethod ?? "equalPayment";
  const rateChange = mortgage?.rateSchedule?.[0];
  form.elements.namedItem("mortgageRateChangeYearMonth").value = rateChange?.fromYearMonth ?? "";
  form.elements.namedItem("mortgageRateChangeAnnualRate").value = rateChange?.annualRate ?? "";
  const prepayment = mortgage?.prepayments?.[0];
  form.elements.namedItem("mortgagePrepaymentYearMonth").value = prepayment?.yearMonth ?? "";
  form.elements.namedItem("mortgagePrepaymentAmount").value = prepayment?.amount ?? "";
  form.elements.namedItem("mortgagePrepaymentType").value = prepayment?.type ?? "shorten";
  form.elements.namedItem("mortgagePrepaymentFee").value = prepayment?.fee ?? "";
  eventList.replaceChildren();
  recurringList.replaceChildren();
  state.recurringItems.forEach(addRecurringRow);
  state.events.forEach(addEventRow);
}

function syncScenarioControls() {
  const scenario = activeScenario();
  document.querySelector("#scenario-updated").textContent = formatDateTime(scenario.updatedAt);
  renderScenarioList();
}

function addEventRow(event = { id: crypto.randomUUID(), year: CURRENT_YEAR + 1, name: "新しいイベント", amount: -100 }) {
  const row = eventTemplate.content.firstElementChild.cloneNode(true);
  row.dataset.id = event.id;
  row.querySelectorAll("[data-field]").forEach((input) => { input.value = event[input.dataset.field]; });
  eventList.append(row);
}

function addRecurringRow(item = { id: crypto.randomUUID(), type: "income", name: "期間収入", startYear: CURRENT_YEAR, endYear: CURRENT_YEAR + 4, annualAmount: 120, growthRate: 0 }) {
  const row = recurringTemplate.content.firstElementChild.cloneNode(true);
  row.dataset.id = item.id;
  row.querySelectorAll("[data-field]").forEach((input) => { input.value = item[input.dataset.field]; });
  recurringList.append(row);
}

function readForm() {
  const data = new FormData(form);
  const mortgage = {
    principal: Number(data.get("mortgagePrincipal")),
    borrowedYearMonth: data.get("mortgageBorrowedYearMonth"),
    termYears: data.get("mortgageTermYears"),
    annualRate: data.get("mortgageAnnualRate"),
    repaymentMethod: data.get("mortgageRepaymentMethod"),
    rateChangeYearMonth: data.get("mortgageRateChangeYearMonth"),
    rateChangeAnnualRate: data.get("mortgageRateChangeAnnualRate"),
    prepaymentYearMonth: data.get("mortgagePrepaymentYearMonth"),
    prepaymentAmount: data.get("mortgagePrepaymentAmount"),
    prepaymentType: data.get("mortgagePrepaymentType"),
    prepaymentFee: data.get("mortgagePrepaymentFee")
  };
  const recurringItems = [...recurringList.querySelectorAll(".recurring-row")].map((row) => ({
    id: row.dataset.id,
    type: row.querySelector('[data-field="type"]').value,
    name: row.querySelector('[data-field="name"]').value,
    startYear: row.querySelector('[data-field="startYear"]').value,
    endYear: row.querySelector('[data-field="endYear"]').value,
    annualAmount: row.querySelector('[data-field="annualAmount"]').value,
    growthRate: row.querySelector('[data-field="growthRate"]').value
  }));
  const events = [...eventList.querySelectorAll(".event-row")].map((row) => ({
    id: row.dataset.id,
    year: row.querySelector('[data-field="year"]').value,
    name: row.querySelector('[data-field="name"]').value,
    amount: row.querySelector('[data-field="amount"]').value
  }));
  return buildPlanFromFormValues({
    fields: Object.fromEntries(data.entries()),
    mortgage,
    recurringItems,
    events
  });
}

function renderScenarioList() {
  const activeId = stored.data.activeScenarioId;
  const fragment = document.createDocumentFragment();
  stored.data.scenarios.forEach((scenario) => {
    const button = createElement("button", {
      className: `scenario-tab${scenario.id === activeId ? " active" : ""}`,
      text: scenario.name
    });
    button.type = "button";
    button.dataset.scenarioId = scenario.id;
    button.setAttribute("role", "listitem");
    button.setAttribute("aria-pressed", scenario.id === activeId ? "true" : "false");
    fragment.append(button);
  });
  scenarioList.replaceChildren(fragment);
}

function metric(label, value, note, tone = "") {
  const article = createElement("article", { className: "metric" });
  article.append(
    createElement("span", { text: label }),
    createElement("strong", { className: tone, text: value }),
    createElement("small", { text: note })
  );
  return article;
}

function createSvgElement(tagName, attributes = {}) {
  const element = document.createElementNS(SVG_NS, tagName);
  Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, String(value)));
  return element;
}

function renderChart(baseRows, altRows) {
  const values = [...baseRows, ...altRows].map((row) => row.closingAssets);
  const min = Math.min(0, ...values);
  const max = Math.max(1, ...values);
  const width = 920;
  const height = 300;
  const pad = 42;
  const x = (index, count) => pad + (index / Math.max(1, count - 1)) * (width - pad * 2);
  const y = (value) => height - pad - ((value - min) / (max - min || 1)) * (height - pad * 2);
  const points = (rows) => rows.map((row, index) => `${x(index, rows.length)},${y(row.closingAssets)}`).join(" ");
  const zeroY = y(0);
  const labels = baseRows.filter((_, index) => index === 0 || index === baseRows.length - 1 || index % 5 === 0)
    .map((row, index, shown) => {
      const actualIndex = baseRows.indexOf(row);
      const anchor = index === 0 ? "start" : index === shown.length - 1 ? "end" : "middle";
      const label = createSvgElement("text", { x: x(actualIndex, baseRows.length), y: 286, "text-anchor": anchor });
      label.textContent = row.year;
      return label;
    });

  const firstYear = baseRows[0]?.year ?? CURRENT_YEAR;
  const lastYear = baseRows[baseRows.length - 1]?.year ?? firstYear;
  const baseFinal = baseRows[baseRows.length - 1]?.closingAssets ?? 0;
  const altFinal = altRows[altRows.length - 1]?.closingAssets ?? 0;
  const chartLabel = `${firstYear}年から${lastYear}年までの年末金融資産の推移。` +
    `基本プランの最終資産は${formatMoney(baseFinal)}、改善プランは${formatMoney(altFinal)}。` +
    `期間中の資産は${formatMoney(Math.min(...values))}から${formatMoney(Math.max(...values))}の範囲で推移します。`;
  const svg = createSvgElement("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": chartLabel });
  svg.append(
    createSvgElement("line", { class: "grid-line", x1: pad, y1: zeroY, x2: width - pad, y2: zeroY }),
    createSvgElement("polyline", { class: "chart-line alt-line", points: points(altRows) }),
    createSvgElement("polyline", { class: "chart-line base-line", points: points(baseRows) }),
    ...labels
  );
  document.querySelector("#asset-chart").replaceChildren(svg);
}

function renderMetrics(metrics, healthy) {
  document.querySelector("#metric-grid").replaceChildren(
    metric("現在の金融資産", formatMoney(state.initialAssets), "入力時点"),
    metric(`${state.years}年後の純資産`, formatMoney(metrics.finalNetWorth), `年末負債 ${formatMoney(metrics.finalDebt)}`, healthy ? "positive" : "negative"),
    metric("ローン総利息", formatMoney(metrics.totalLiabilityInterest), `返済総額 ${formatMoney(metrics.totalLiabilityPayments)}`, metrics.totalLiabilityInterest === 0 ? "positive" : "warning"),
    metric("イベント対応率", `${metrics.eventCoverageRate}%`, `${metrics.simulatedEventCount}件を試算`, metrics.eventCoverageRate === 100 ? "positive" : "warning")
  );
}

function renderInsight(metrics, healthy) {
  const insight = document.querySelector("#insight");
  const strong = createElement("strong", {
    text: healthy ? "資産は試算期間を通じてプラスです。" : `${metrics.firstDeficitYear}年に資産がマイナスになります。`
  });
  const detail = createElement("span", {
    text: healthy
      ? `最も少ない年末資産は${metrics.lowestYear}年の${formatMoney(metrics.lowestAssets)}です。前提を変えて余裕度を確認してください。`
      : "支出イベントの見直し、年間収支の改善、試算期間の調整を検討してください。"
  });
  insight.replaceChildren(strong, detail);
}

function renderCashflow(rows) {
  const body = document.querySelector("#cashflow-body");
  const fragment = document.createDocumentFragment();
  rows.forEach((row) => {
    const tableRow = createElement("tr", { className: row.closingAssets < 0 ? "deficit" : "" });
    const eventCell = createElement("td");
    if (row.events.length) {
      row.events.forEach((event) => {
        eventCell.append(createElement("span", { className: "event-chip", text: `${event.name} ${formatMoney(event.amount, true)}` }));
      });
    } else {
      eventCell.textContent = "-";
    }
    const yearCell = createElement("td", { text: row.year });
    if (Number.isFinite(Number(row.age))) {
      yearCell.append(createElement("span", { className: "age-note", text: `${row.age}歳` }));
    }
    tableRow.append(
      yearCell,
      createElement("td", { text: formatMoney(row.income) }),
      createElement("td", { text: formatMoney(row.expenses) }),
      eventCell,
      createElement("td", { text: formatMoney(row.liabilityPayment) }),
      createElement("td", { text: formatMoney(row.investmentGain, true) }),
      createElement("td", { className: row.netCashflow >= 0 ? "positive" : "negative", text: formatMoney(row.netCashflow, true) }),
      createElement("td", { text: formatMoney(row.closingAssets) }),
      createElement("td", { text: formatMoney(row.closingDebt) }),
      createElement("td", { text: formatMoney(row.netWorth) })
    );
    fragment.append(tableRow);
  });
  body.replaceChildren(fragment);
}

function renderMortgageSchedule() {
  const body = document.querySelector("#mortgage-body");
  const liability = state.liabilities[0];
  if (!liability) {
    const tableRow = createElement("tr");
    const cell = createElement("td", { text: "住宅ローンは未入力です。" });
    cell.colSpan = 7;
    tableRow.append(cell);
    body.replaceChildren(tableRow);
    return;
  }

  const fragment = document.createDocumentFragment();
  createMonthlyRepaymentSchedule(liability).forEach((row) => {
    const tableRow = createElement("tr");
    const prepaymentCell = createElement("td");
    if (row.prepayment > 0) {
      prepaymentCell.textContent = row.prepaymentFee > 0
        ? `${formatMoney(row.prepayment)}（手数料${row.prepaymentFee}万円）`
        : formatMoney(row.prepayment);
    } else {
      prepaymentCell.textContent = "-";
    }
    tableRow.append(
      createElement("td", { text: row.yearMonth }),
      createElement("td", { text: `${row.annualRate}%` }),
      createElement("td", { text: formatMoney(row.payment) }),
      createElement("td", { text: formatMoney(row.principal) }),
      createElement("td", { text: formatMoney(row.interest) }),
      prepaymentCell,
      createElement("td", { text: formatMoney(row.balance) })
    );
    fragment.append(tableRow);
  });
  body.replaceChildren(fragment);
}

// 表示モードに応じた表示用ビューを返す。名目はそのまま、実質は行を基準年価値へ
// 割り引き、行から導出される指標だけ再計算する（赤字初年などの判定は名目と同一）。
function toDisplayView(result, baseYear) {
  if (displayMode !== "real") return result;
  const rows = toRealRows(result.rows, result.plan.inflationRate, baseYear);
  const lowest = rows.reduce((min, row) => (row.closingAssets < min.closingAssets ? row : min), rows[0]);
  return {
    ...result,
    rows,
    metrics: {
      ...result.metrics,
      finalAssets: rows.at(-1)?.closingAssets ?? result.metrics.finalAssets,
      finalDebt: rows.at(-1)?.closingDebt ?? result.metrics.finalDebt,
      finalNetWorth: rows.at(-1)?.netWorth ?? result.metrics.finalNetWorth,
      lowestAssets: lowest?.closingAssets ?? result.metrics.lowestAssets,
      lowestYear: lowest?.year ?? result.metrics.lowestYear,
      totalLiabilityPayments: rows.reduce((sum, row) => sum + row.liabilityPayment, 0),
      totalLiabilityInterest: rows.reduce((sum, row) => sum + row.liabilityInterest, 0)
    }
  };
}

// トグルの押下状態と「実質表示中」バッジ、チャート副題を表示モードへ同期する。
function renderDisplayMode(baseYear) {
  const isReal = displayMode === "real";
  const nominalButton = document.querySelector("#display-nominal-button");
  const realButton = document.querySelector("#display-real-button");
  nominalButton.className = isReal ? "" : "active";
  nominalButton.setAttribute("aria-pressed", String(!isReal));
  realButton.className = isReal ? "active" : "";
  realButton.setAttribute("aria-pressed", String(isReal));
  const modeLabel = `実質表示中（${baseYear}年の価値）`;
  [document.querySelector("#display-mode-badge"), document.querySelector("#cashflow-mode-badge")].forEach((badge) => {
    badge.hidden = !isReal;
    badge.textContent = modeLabel;
  });
  setText("#chart-subtitle", isReal ? `年末時点の金融資産（実質・${baseYear}年価値）` : "年末時点の金融資産");
}

// 基本プランと単一要因ストレスバリアント（運用0%・インフレ+1%・収入-10%・金利+1%）を
// 並べて表示する。基本プランはrender()側で既に計算済みのbaseViewを再利用し、
// バリアントだけをsimulatePlanで追加計算する（決定的・少数回のみ）。
function renderStressTest(baseView, plan, baseYear) {
  const body = document.querySelector("#stress-test-body");
  const rows = [
    { label: "基本プラン", metrics: baseView.metrics },
    ...createStressVariants(plan, baseYear).map((variant) => ({
      label: variant.label,
      metrics: toDisplayView(simulatePlan(variant.plan, baseYear), baseYear).metrics
    }))
  ];
  const fragment = document.createDocumentFragment();
  rows.forEach(({ label, metrics }) => {
    const deficit = Boolean(metrics.firstDeficitYear);
    const tableRow = createElement("tr", { className: deficit ? "deficit" : "" });
    tableRow.append(
      createElement("td", { text: label }),
      createElement("td", { className: metrics.finalNetWorth >= 0 ? "positive" : "negative", text: formatMoney(metrics.finalNetWorth) }),
      createElement("td", { text: `${formatMoney(metrics.lowestAssets)}（${metrics.lowestYear}年）` }),
      createElement("td", { className: deficit ? "negative" : "positive", text: deficit ? `${metrics.firstDeficitYear}年` : "なし" })
    );
    fragment.append(tableRow);
  });
  body.replaceChildren(fragment);
}

function render() {
  const base = simulatePlan(state);
  const improved = simulatePlan(createImprovedPlan(state));
  const baseYear = base.rows[0]?.year ?? CURRENT_YEAR;
  const baseView = toDisplayView(base, baseYear);
  const improvedView = toDisplayView(improved, baseYear);
  const { metrics } = baseView;
  const healthy = !metrics.firstDeficitYear;
  setText("#hero-years", `${state.years}年`);
  document.querySelector("#health-badge").className = `badge ${healthy ? "good" : "danger"}`;
  setText("#health-badge", healthy ? "資産維持見込み" : `${metrics.firstDeficitYear}年に資産不足`);
  renderDisplayMode(baseYear);
  renderMetrics(metrics, healthy);
  renderInsight(metrics, healthy);
  setText("#base-final", formatMoney(metrics.finalAssets));
  setText("#alt-final", formatMoney(improvedView.metrics.finalAssets));
  setText("#scenario-diff", `基本プラン比 ${formatMoney(improvedView.metrics.finalAssets - metrics.finalAssets, true)}`);
  renderCashflow(baseView.rows);
  renderMortgageSchedule();
  renderChart(baseView.rows, improvedView.rows);
  renderStressTest(baseView, state, baseYear);
}

let saveStateResetTimer;
function setSaveState(message, reset = false) {
  const saveState = document.querySelector("#save-state");
  clearTimeout(saveStateResetTimer);
  saveState.textContent = message;
  if (reset) saveStateResetTimer = setTimeout(() => { saveState.textContent = "自動保存"; }, 800);
}

function downloadTextFile(filename, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const link = createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

// Saves are serialized behind a single chain promise, and each save is tagged with a
// monotonically increasing token. Even if two saves are somehow in flight, a result is
// only committed to `stored.data` when it is still the most recent request, so a
// slower/older save can never clobber a newer one that already landed.
let saveChain = Promise.resolve();
let saveToken = 0;

async function persistData(data) {
  const token = ++saveToken;
  const run = saveChain.then(() => storageAdapter.save(data));
  saveChain = run.catch(() => {});
  const result = await run;
  if (!result.saved) {
    setSaveState(result.message);
    return false;
  }
  if (token === saveToken) stored.data = result.data;
  return true;
}

async function persistAndRender() {
  const scenario = activeScenario();
  const nextData = updateScenarioPlan(stored.data, scenario.id, readForm());
  if (await persistData(nextData)) setSaveState("保存しました", true);
  state = activeScenario().plan;
  syncScenarioControls();
  render();
}

// Small trailing-edge debounce helper. `cancel()` drops any pending call without
// running it (used by change/button handlers so an immediate persist+render isn't
// followed by a stale, redundant call from a delayed input handler).
function debounce(fn, wait) {
  let timer = null;
  const debounced = (...args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      fn(...args);
    }, wait);
  };
  debounced.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return debounced;
}

const debouncedPersistAndRender = debounce(() => { persistAndRender(); }, 200);

// Cancels any pending debounced input call, then runs persistAndRender immediately.
// Used by change events and explicit button actions so state stays consistent
// (no double-render race with a still-pending debounced input call).
async function flushAndPersistAndRender() {
  debouncedPersistAndRender.cancel();
  await persistAndRender();
}

form.addEventListener("input", () => {
  debouncedPersistAndRender();
});
form.addEventListener("change", () => {
  // change fires on blur/commit; cancel any pending debounced input call and persist
  // immediately so the latest form state is saved and rendered exactly once.
  flushAndPersistAndRender();
});
document.querySelector("#add-event-button").addEventListener("click", async () => {
  addEventRow();
  await flushAndPersistAndRender();
});
document.querySelector("#add-recurring-button").addEventListener("click", async () => {
  addRecurringRow();
  await flushAndPersistAndRender();
});
document.querySelector("#education-preset-button").addEventListener("click", async () => {
  const preset = EDUCATION_PATH_PRESETS.find((item) => item.id === educationPathSelect.value) || EDUCATION_PATH_PRESETS[0];
  const items = createEducationItems({ birthYear: educationBirthYearInput.value, path: preset.path });
  if (!items.length) {
    setSaveState("誕生年を確認してください（生成できる教育費がありません）");
    return;
  }
  const currentCount = recurringList.querySelectorAll(".recurring-row").length;
  if (currentCount + items.length > PLAN_LIMITS.recurringItemMaxCount) {
    setSaveState(`期間付き収支の上限${PLAN_LIMITS.recurringItemMaxCount}件を超えるため追加できません`);
    return;
  }
  items.forEach(addRecurringRow);
  await flushAndPersistAndRender();
  setSaveState(`教育費${items.length}件を期間付き支出へ追加しました`, true);
});
document.querySelector("#net-income-button").addEventListener("click", async () => {
  const gross = grossIncomeInput.value;
  const net = estimateNetIncome(gross);
  if (net <= 0) {
    setSaveState("額面年収を確認してください");
    return;
  }
  const ratio = estimateNetRatio(gross);
  form.elements.namedItem("annualIncome").value = net;
  await flushAndPersistAndRender();
  setSaveState(`額面${gross}万円 → 手取り約${net}万円（概算${Math.round(ratio * 100)}%）を年間収入へ反映しました`, true);
});
recurringList.addEventListener("click", async (event) => {
  if (event.target.matches('[data-action="remove"]')) {
    event.target.closest(".recurring-row").remove();
    await flushAndPersistAndRender();
  }
});
eventList.addEventListener("click", async (event) => {
  if (event.target.matches('[data-action="remove"]')) {
    event.target.closest(".event-row").remove();
    await flushAndPersistAndRender();
  }
});
scenarioNameInput.addEventListener("input", async () => {
  debouncedPersistAndRender.cancel();
  const nextData = renameScenario(stored.data, stored.data.activeScenarioId, scenarioNameInput.value);
  if (await persistData(nextData)) {
    syncScenarioControls();
    render();
    setSaveState("シナリオ名を保存しました");
  }
});
scenarioList.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-scenario-id]");
  if (!button) return;
  debouncedPersistAndRender.cancel();
  stored.data = createSaveData({ ...stored.data, activeScenarioId: button.dataset.scenarioId });
  await persistData(stored.data);
  syncForm();
  render();
});
document.querySelector("#duplicate-scenario-button").addEventListener("click", async () => {
  debouncedPersistAndRender.cancel();
  const nextData = duplicateScenario(stored.data, stored.data.activeScenarioId);
  if (nextData.activeScenarioId === stored.data.activeScenarioId && nextData.scenarios.length === stored.data.scenarios.length) {
    setSaveState("シナリオ数の上限です");
    return;
  }
  if (await persistData(nextData)) {
    syncForm();
    render();
    setSaveState("シナリオを複製しました");
  }
});
document.querySelector("#delete-scenario-button").addEventListener("click", async () => {
  debouncedPersistAndRender.cancel();
  const nextData = deleteScenario(stored.data, stored.data.activeScenarioId);
  if (await persistData(nextData)) {
    syncForm();
    render();
    setSaveState("シナリオを削除しました");
  }
});
document.querySelector("#reset-button").addEventListener("click", async () => {
  debouncedPersistAndRender.cancel();
  const scenario = activeScenario();
  stored.data = updateScenarioPlan(stored.data, scenario.id, normalizePlan(DEFAULT_PLAN));
  await persistData(stored.data);
  syncForm();
  render();
});
document.querySelector("#delete-data-button").addEventListener("click", async () => {
  debouncedPersistAndRender.cancel();
  stored = await storageAdapter.delete();
  deleteStoredData(localStorage);
  stored.data = defaultData();
  state = getActiveScenario(stored.data).plan;
  syncForm();
  render();
  setSaveState("端末内データを削除しました");
});
document.querySelector("#export-json-button").addEventListener("click", () => {
  downloadTextFile(`lifeplan-backup-${new Date().toISOString().slice(0, 10)}.json`, exportSaveData(stored.data), "application/json");
  setSaveState("平文JSONを退避しました");
});
document.querySelector("#import-json-button").addEventListener("click", () => {
  importJsonInput.click();
});
importJsonInput.addEventListener("change", async () => {
  const file = importJsonInput.files?.[0];
  if (!file) return;
  debouncedPersistAndRender.cancel();
  const imported = importSaveData(await file.text());
  importJsonInput.value = "";
  if (imported.status !== "imported") {
    setSaveState("JSONを復元できませんでした");
    return;
  }
  if (await persistData(imported.data)) {
    syncForm();
    render();
    setSaveState("JSONを復元しました");
  }
});
document.querySelector("#export-encrypted-button").addEventListener("click", async () => {
  const passphrase = prompt("暗号化バックアップのパスフレーズを入力してください");
  if (!passphrase) {
    setSaveState("暗号化を中止しました");
    return;
  }
  try {
    const encrypted = await exportEncryptedSaveData(stored.data, passphrase);
    downloadTextFile(`lifeplan-encrypted-${new Date().toISOString().slice(0, 10)}.json`, encrypted, "application/json");
    setSaveState("暗号化JSONを退避しました");
  } catch {
    setSaveState("暗号化JSONを作成できませんでした");
  }
});
document.querySelector("#import-encrypted-button").addEventListener("click", () => {
  importEncryptedInput.click();
});
importEncryptedInput.addEventListener("change", async () => {
  const file = importEncryptedInput.files?.[0];
  if (!file) return;
  debouncedPersistAndRender.cancel();
  const passphrase = prompt("暗号化バックアップのパスフレーズを入力してください");
  importEncryptedInput.value = "";
  if (!passphrase) {
    setSaveState("暗号化JSONの復元を中止しました");
    return;
  }
  const imported = await importEncryptedSaveData(await file.text(), passphrase);
  if (imported.status !== "decrypted") {
    setSaveState("暗号化JSONを復元できませんでした");
    return;
  }
  if (await persistData(imported.data)) {
    syncForm();
    render();
    setSaveState("暗号化JSONを復元しました");
  }
});
function setDisplayMode(mode) {
  if (displayMode === mode) return;
  displayMode = mode;
  render();
}
document.querySelector("#display-nominal-button").addEventListener("click", () => setDisplayMode("nominal"));
document.querySelector("#display-real-button").addEventListener("click", () => setDisplayMode("real"));
// CSV出力はデータ忠実性のため表示モードに関わらず常に名目値の行を出力する。
document.querySelector("#export-csv-button").addEventListener("click", () => {
  downloadTextFile(`lifeplan-cashflow-${new Date().toISOString().slice(0, 10)}.csv`, exportCashflowCsv(simulatePlan(state).rows), "text/csv");
  setSaveState("CSVを出力しました");
});
document.querySelector("#print-report-button").addEventListener("click", () => {
  window.print();
});

EDUCATION_PATH_PRESETS.forEach((preset) => {
  const option = document.createElement("option");
  option.value = preset.id;
  option.textContent = preset.label;
  educationPathSelect.append(option);
});
educationBirthYearInput.min = CURRENT_YEAR + EDUCATION_BIRTH_YEAR_OFFSET_MIN;
educationBirthYearInput.max = CURRENT_YEAR + EDUCATION_BIRTH_YEAR_OFFSET_MAX;
educationBirthYearInput.value = CURRENT_YEAR;

syncForm();
setSaveState(`${stored.message} (${storageAdapter.type})`);
render();

// オフライン利用・ホーム画面インストール（PWA）のためのService Worker登録。
// localhostやHTTPSなどのセキュアコンテキストで有効。登録失敗でもアプリは通常動作する。
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {
    // オフライン対応は任意機能。登録失敗でもアプリは通常動作する。
  });
}
