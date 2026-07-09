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

// PWA（Service Worker / manifest）は外部送信境界の明示的な例外として扱う。
// sw.jsは同一オリジンのキャッシュ管理のみを許可し、ネットワークアクセスは
// 正準形 fetch(event.request) だけに限定する。絶対URLは禁止（相対・同一オリジンのみ）。
const pwaFiles = ["sw.js", "manifest.webmanifest"];
const pwaContents = await Promise.all(pwaFiles.map(async (file) => [file, await readFile(file, "utf8").catch(() => "")]));
const pwaEmpty = pwaContents.filter(([, content]) => content.trim().length === 0).map(([file]) => file);
if (pwaEmpty.length) throw new Error(`Missing or empty PWA files: ${pwaEmpty.join(", ")}`);

const sw = pwaContents.find(([file]) => file === "sw.js")[1];
for (const forbidden of ["XMLHttpRequest", "WebSocket", "EventSource", "sendBeacon", "openai", "apiKey", "http://", "https://"]) {
  if (sw.includes(forbidden)) throw new Error(`Service Worker external-send boundary violated: ${forbidden}`);
}
const fetchCalls = sw.split("fetch(").length - 1;
const canonicalFetchCalls = sw.split("fetch(event.request").length - 1;
if (fetchCalls < 1) throw new Error("Service Worker must contain the canonical fetch(event.request) call.");
if (fetchCalls !== canonicalFetchCalls) throw new Error("Service Worker must only use the canonical fetch(event.request) pattern.");
for (const token of ["CACHE_NAME", "caches.match", "./index.html"]) {
  if (!sw.includes(token)) throw new Error(`Service Worker missing required token: ${token}`);
}

const manifest = JSON.parse(pwaContents.find(([file]) => file === "manifest.webmanifest")[1]);
if (!manifest.start_url) throw new Error("manifest.webmanifest missing start_url.");
if (!manifest.display) throw new Error("manifest.webmanifest missing display.");
if (!Array.isArray(manifest.icons) || manifest.icons.length === 0) throw new Error("manifest.webmanifest must declare at least one icon.");
if (!manifest.icons.some((icon) => typeof icon.src === "string" && !icon.src.startsWith("http"))) {
  throw new Error("manifest.webmanifest must include an icon whose src is a relative path.");
}
if (!html.includes('rel="manifest"')) throw new Error("index.html must link the web app manifest (rel=\"manifest\").");
if (!app.includes("serviceWorker") || !app.includes("sw.js")) throw new Error("src/app.js must register the service worker (serviceWorker + sw.js).");

console.log(`Static checks passed (${requiredFiles.length} required files, ${pwaFiles.length} PWA files).`);
