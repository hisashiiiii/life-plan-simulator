import { readFile } from "node:fs/promises";

const requiredFiles = ["index.html", "src/app.js", "src/domain.js", "src/storage.js", "src/styles.css", "README.md", "docs/ARCHITECTURE.md", "docs/IMPROVEMENTS.md", "package.json"];
const contents = await Promise.all(requiredFiles.map(async (file) => [file, await readFile(file, "utf8")]));
const empty = contents.filter(([, content]) => content.trim().length === 0).map(([file]) => file);
if (empty.length) throw new Error(`Empty required files: ${empty.join(", ")}`);

const html = contents.find(([file]) => file === "index.html")[1];
for (const id of ["plan-form", "event-list", "scenario-name", "scenario-list", "export-json-button", "import-json-button", "export-encrypted-button", "import-encrypted-button", "export-csv-button", "print-report-button", "metric-grid", "asset-chart", "cashflow-body", "mortgage-body"]) {
  if (!html.includes(`id="${id}"`)) throw new Error(`Missing required UI element: ${id}`);
}
if (!html.includes('id="delete-data-button"')) throw new Error("Missing explicit local data deletion control.");

const app = contents.find(([file]) => file === "src/app.js")[1];
if (/\binnerHTML\b/.test(app) || /\binsertAdjacentHTML\b/.test(app)) {
  throw new Error("Unsafe HTML string rendering API found in src/app.js.");
}
const sourceText = contents
  .filter(([file]) => file.startsWith("src/") || file === "index.html")
  .map(([, content]) => content)
  .join("\n");
for (const networkApi of ["fetch(", "XMLHttpRequest", "WebSocket", "EventSource", "sendBeacon", "openai", "apiKey"]) {
  if (sourceText.includes(networkApi)) throw new Error(`External-send boundary violated: ${networkApi}`);
}
for (const safeRenderer of ["textContent", "createElement", "createElementNS", "replaceChildren"]) {
  if (!app.includes(safeRenderer)) throw new Error(`Missing safe rendering primitive in src/app.js: ${safeRenderer}`);
}
if (!app.includes("createBrowserStorageAdapter") || !app.includes("exportSaveData") || !app.includes("importSaveData") || !app.includes("exportEncryptedSaveData") || !app.includes("exportCashflowCsv")) {
  throw new Error("src/app.js must use the storage guard module.");
}
const storage = contents.find(([file]) => file === "src/storage.js")[1];
for (const storageGuard of ["STORAGE_MAX_BYTES", "storage.removeItem", "JSON.parse", "normalizePlan", "schemaVersion", "LEGACY_STORAGE_KEY", "createIndexedDbAdapter", "exportSaveData", "importSaveData", "exportEncryptedSaveData", "importEncryptedSaveData", "escapeCsvCell"]) {
  if (!storage.includes(storageGuard)) throw new Error(`Missing storage guard in src/storage.js: ${storageGuard}`);
}

const domain = contents.find(([file]) => file === "src/domain.js")[1];
for (const limit of ["PLAN_LIMITS", "moneyMax", "rateMin", "rateMax", "eventMaxCount", "liabilityMaxCount", "SCHEMA_VERSION", "createSaveData", "createMonthlyRepaymentSchedule"]) {
  if (!domain.includes(limit)) throw new Error(`Missing normalization limit in src/domain.js: ${limit}`);
}

const server = await readFile("scripts/serve.js", "utf8");
for (const header of ["Content-Security-Policy", "X-Content-Type-Options", "Referrer-Policy", "X-Frame-Options", "Permissions-Policy"]) {
  if (!server.includes(header)) throw new Error(`Missing security header in scripts/serve.js: ${header}`);
}
const pkg = JSON.parse(contents.find(([file]) => file === "package.json")[1]);
if (pkg.dependencies || pkg.devDependencies) {
  throw new Error("Phase 4 keeps the app dependency-light; unexpected package dependencies found.");
}
console.log(`Static checks passed (${requiredFiles.length} required files).`);
