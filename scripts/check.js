import { readFile } from "node:fs/promises";

const requiredFiles = ["index.html", "src/app.js", "src/domain.js", "src/styles.css", "README.md", "docs/ARCHITECTURE.md", "docs/IMPROVEMENTS.md"];
const contents = await Promise.all(requiredFiles.map(async (file) => [file, await readFile(file, "utf8")]));
const empty = contents.filter(([, content]) => content.trim().length === 0).map(([file]) => file);
if (empty.length) throw new Error(`Empty required files: ${empty.join(", ")}`);

const html = contents.find(([file]) => file === "index.html")[1];
for (const id of ["plan-form", "event-list", "metric-grid", "asset-chart", "cashflow-body"]) {
  if (!html.includes(`id="${id}"`)) throw new Error(`Missing required UI element: ${id}`);
}
console.log(`Static checks passed (${requiredFiles.length} required files).`);
