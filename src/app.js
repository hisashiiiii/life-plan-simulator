import { CURRENT_YEAR, DEFAULT_PLAN, createImprovedPlan, normalizePlan, simulatePlan } from "./domain.js";

const STORAGE_KEY = "lifeplan-mvp-v1";
const form = document.querySelector("#plan-form");
const eventList = document.querySelector("#event-list");
const eventTemplate = document.querySelector("#event-template");
let state = loadState();

function loadState() {
  try {
    return normalizePlan(JSON.parse(localStorage.getItem(STORAGE_KEY)) || DEFAULT_PLAN);
  } catch {
    return normalizePlan(DEFAULT_PLAN);
  }
}

function formatMoney(value, sign = false) {
  const rounded = Math.round(value);
  return `${sign && rounded > 0 ? "+" : ""}${rounded.toLocaleString("ja-JP")}万円`;
}

function syncForm() {
  Object.entries(state).forEach(([key, value]) => {
    const input = form.elements.namedItem(key);
    if (input && key !== "events") input.value = value;
  });
  eventList.replaceChildren();
  state.events.forEach(addEventRow);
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

function metric(label, value, note, tone = "") {
  return `<article class="metric"><span>${label}</span><strong class="${tone}">${value}</strong><small>${note}</small></article>`;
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
      return `<text x="${x(actualIndex, baseRows.length)}" y="286" text-anchor="${anchor}">${row.year}</text>`;
    }).join("");

  document.querySelector("#asset-chart").innerHTML = `
    <svg viewBox="0 0 ${width} ${height}" aria-hidden="true">
      <line class="grid-line" x1="${pad}" y1="${zeroY}" x2="${width - pad}" y2="${zeroY}" />
      <polyline class="chart-line alt-line" points="${points(altRows)}" />
      <polyline class="chart-line base-line" points="${points(baseRows)}" />
      ${labels}
    </svg>`;
}

function render() {
  const base = simulatePlan(state);
  const improved = simulatePlan(createImprovedPlan(state));
  const { metrics } = base;
  const healthy = !metrics.firstDeficitYear;
  document.querySelector("#hero-years").textContent = `${state.years}年`;
  document.querySelector("#health-badge").className = `badge ${healthy ? "good" : "danger"}`;
  document.querySelector("#health-badge").textContent = healthy ? "資産維持見込み" : `${metrics.firstDeficitYear}年に資産不足`;
  document.querySelector("#metric-grid").innerHTML = [
    metric("現在の金融資産", formatMoney(state.initialAssets), "入力時点"),
    metric(`${state.years}年後の予測資産`, formatMoney(metrics.finalAssets), `運用利回り ${state.investmentReturnRate}%`, healthy ? "positive" : "negative"),
    metric("初年度の貯蓄率", `${metrics.savingsRate}%`, "イベント・運用益を除く", metrics.savingsRate >= 20 ? "positive" : "warning"),
    metric("イベント対応率", `${metrics.eventCoverageRate}%`, `${metrics.simulatedEventCount}件を試算`, metrics.eventCoverageRate === 100 ? "positive" : "warning")
  ].join("");
  document.querySelector("#insight").innerHTML = healthy
    ? `<strong>資産は試算期間を通じてプラスです。</strong><span>最も少ない年末資産は${metrics.lowestYear}年の${formatMoney(metrics.lowestAssets)}です。前提を変えて余裕度を確認してください。</span>`
    : `<strong>${metrics.firstDeficitYear}年に資産がマイナスになります。</strong><span>支出イベントの見直し、年間収支の改善、試算期間の調整を検討してください。</span>`;
  document.querySelector("#base-final").textContent = formatMoney(metrics.finalAssets);
  document.querySelector("#alt-final").textContent = formatMoney(improved.metrics.finalAssets);
  document.querySelector("#scenario-diff").textContent = `基本プラン比 ${formatMoney(improved.metrics.finalAssets - metrics.finalAssets, true)}`;
  document.querySelector("#cashflow-body").innerHTML = base.rows.map((row) => `
    <tr class="${row.closingAssets < 0 ? "deficit" : ""}">
      <td>${row.year}</td><td>${formatMoney(row.income)}</td><td>${formatMoney(row.expenses)}</td>
      <td>${row.events.length ? row.events.map((event) => `<span class="event-chip">${event.name} ${formatMoney(event.amount, true)}</span>`).join("") : "-"}</td>
      <td>${formatMoney(row.investmentGain, true)}</td><td class="${row.netCashflow >= 0 ? "positive" : "negative"}">${formatMoney(row.netCashflow, true)}</td>
      <td>${formatMoney(row.closingAssets)}</td>
    </tr>`).join("");
  renderChart(base.rows, improved.rows);
}

function persistAndRender() {
  state = readForm();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  const saveState = document.querySelector("#save-state");
  saveState.textContent = "保存しました";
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
document.querySelector("#reset-button").addEventListener("click", () => {
  state = normalizePlan(DEFAULT_PLAN);
  localStorage.removeItem(STORAGE_KEY);
  syncForm();
  render();
});

syncForm();
render();
