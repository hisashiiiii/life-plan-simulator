import {
  CURRENT_YEAR,
  DEFAULT_PLAN,
  createImprovedPlan,
  createSaveData,
  deleteScenario,
  duplicateScenario,
  getActiveScenario,
  normalizePlan,
  renameScenario,
  simulatePlan,
  updateScenarioPlan
} from "./domain.js";
import { deleteStoredData, loadStoredData, saveStoredData } from "./storage.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const form = document.querySelector("#plan-form");
const eventList = document.querySelector("#event-list");
const eventTemplate = document.querySelector("#event-template");
const scenarioNameInput = document.querySelector("#scenario-name");
const scenarioList = document.querySelector("#scenario-list");
let stored = loadStoredData(localStorage);
let state = getActiveScenario(stored.data).plan;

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
  scenarioNameInput.value = scenario.name;
  syncScenarioControls();
  Object.entries(state).forEach(([key, value]) => {
    const input = form.elements.namedItem(key);
    if (input && key !== "events") input.value = value;
  });
  eventList.replaceChildren();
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

function readForm() {
  const data = new FormData(form);
  return normalizePlan({
    ...Object.fromEntries(data.entries()),
    events: [...eventList.querySelectorAll(".event-row")].map((row) => ({
      id: row.dataset.id,
      year: row.querySelector('[data-field="year"]').value,
      name: row.querySelector('[data-field="name"]').value,
      amount: row.querySelector('[data-field="amount"]').value
    }))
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

  const svg = createSvgElement("svg", { viewBox: `0 0 ${width} ${height}`, "aria-hidden": "true" });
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
    metric(`${state.years}年後の予測資産`, formatMoney(metrics.finalAssets), `運用利回り ${state.investmentReturnRate}%`, healthy ? "positive" : "negative"),
    metric("初年度の貯蓄率", `${metrics.savingsRate}%`, "イベント・運用益を除く", metrics.savingsRate >= 20 ? "positive" : "warning"),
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
    tableRow.append(
      createElement("td", { text: row.year }),
      createElement("td", { text: formatMoney(row.income) }),
      createElement("td", { text: formatMoney(row.expenses) }),
      eventCell,
      createElement("td", { text: formatMoney(row.investmentGain, true) }),
      createElement("td", { className: row.netCashflow >= 0 ? "positive" : "negative", text: formatMoney(row.netCashflow, true) }),
      createElement("td", { text: formatMoney(row.closingAssets) })
    );
    fragment.append(tableRow);
  });
  body.replaceChildren(fragment);
}

function render() {
  const base = simulatePlan(state);
  const improved = simulatePlan(createImprovedPlan(state));
  const { metrics } = base;
  const healthy = !metrics.firstDeficitYear;
  setText("#hero-years", `${state.years}年`);
  document.querySelector("#health-badge").className = `badge ${healthy ? "good" : "danger"}`;
  setText("#health-badge", healthy ? "資産維持見込み" : `${metrics.firstDeficitYear}年に資産不足`);
  renderMetrics(metrics, healthy);
  renderInsight(metrics, healthy);
  setText("#base-final", formatMoney(metrics.finalAssets));
  setText("#alt-final", formatMoney(improved.metrics.finalAssets));
  setText("#scenario-diff", `基本プラン比 ${formatMoney(improved.metrics.finalAssets - metrics.finalAssets, true)}`);
  renderCashflow(base.rows);
  renderChart(base.rows, improved.rows);
}

function persistData(data) {
  const result = saveStoredData(localStorage, data);
  if (!result.saved) {
    document.querySelector("#save-state").textContent = result.message;
    return false;
  }
  stored.data = result.data;
  return true;
}

function persistAndRender() {
  const scenario = activeScenario();
  const nextData = updateScenarioPlan(stored.data, scenario.id, readForm());
  const saveState = document.querySelector("#save-state");
  if (persistData(nextData)) saveState.textContent = "保存しました";
  state = activeScenario().plan;
  syncScenarioControls();
  setTimeout(() => { saveState.textContent = "自動保存"; }, 800);
  render();
}

form.addEventListener("input", persistAndRender);
document.querySelector("#add-event-button").addEventListener("click", () => {
  addEventRow();
  persistAndRender();
});
eventList.addEventListener("click", (event) => {
  if (event.target.matches('[data-action="remove"]')) {
    event.target.closest(".event-row").remove();
    persistAndRender();
  }
});
scenarioNameInput.addEventListener("input", () => {
  const nextData = renameScenario(stored.data, stored.data.activeScenarioId, scenarioNameInput.value);
  if (persistData(nextData)) {
    syncScenarioControls();
    render();
    document.querySelector("#save-state").textContent = "シナリオ名を保存しました";
  }
});
scenarioList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-scenario-id]");
  if (!button) return;
  stored.data = createSaveData({ ...stored.data, activeScenarioId: button.dataset.scenarioId });
  persistData(stored.data);
  syncForm();
  render();
});
document.querySelector("#duplicate-scenario-button").addEventListener("click", () => {
  const nextData = duplicateScenario(stored.data, stored.data.activeScenarioId);
  if (nextData.activeScenarioId === stored.data.activeScenarioId && nextData.scenarios.length === stored.data.scenarios.length) {
    document.querySelector("#save-state").textContent = "シナリオ数の上限です";
    return;
  }
  if (persistData(nextData)) {
    syncForm();
    render();
    document.querySelector("#save-state").textContent = "シナリオを複製しました";
  }
});
document.querySelector("#delete-scenario-button").addEventListener("click", () => {
  const nextData = deleteScenario(stored.data, stored.data.activeScenarioId);
  if (persistData(nextData)) {
    syncForm();
    render();
    document.querySelector("#save-state").textContent = "シナリオを削除しました";
  }
});
document.querySelector("#reset-button").addEventListener("click", () => {
  const scenario = activeScenario();
  stored.data = updateScenarioPlan(stored.data, scenario.id, normalizePlan(DEFAULT_PLAN));
  persistData(stored.data);
  syncForm();
  render();
});
document.querySelector("#delete-data-button").addEventListener("click", () => {
  stored = deleteStoredData(localStorage);
  stored.data = defaultData();
  state = getActiveScenario(stored.data).plan;
  syncForm();
  render();
  document.querySelector("#save-state").textContent = "端末内データを削除しました";
});

syncForm();
document.querySelector("#save-state").textContent = stored.message;
render();
