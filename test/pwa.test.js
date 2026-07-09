import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

// src/app.js を起点に、相対import（"./x.js"）を辿って直接・間接に読み込む
// モジュール名の集合を返す。プリキャッシュ漏れ（新モジュールの登録忘れ）を防ぐため、
// この集合と sw.js のプリキャッシュ一覧を突き合わせる。
async function collectModuleGraph(entry) {
  const seen = new Set();
  const queue = [entry];
  while (queue.length) {
    const name = queue.shift();
    if (seen.has(name)) continue;
    seen.add(name);
    const source = await readFile(`src/${name}`, "utf8");
    for (const match of source.matchAll(/from\s+["']\.\/([\w-]+\.js)["']/g)) {
      queue.push(match[1]);
    }
  }
  return seen;
}

test("manifest.webmanifestが必須項目を持つJSONとして解釈できる", async () => {
  const manifest = JSON.parse(await readFile("manifest.webmanifest", "utf8"));
  assert.equal(manifest.name, "LifePlan Simulator");
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.display, "standalone");
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0, "iconsは1件以上");
  for (const icon of manifest.icons) {
    assert.equal(typeof icon.src, "string");
    assert.equal(icon.src.startsWith("http"), false, `アイコンsrcは相対パス: ${icon.src}`);
  }
});

test("sw.jsはCACHE_NAMEを定義し、app.jsのimportグラフ全体をプリキャッシュする", async () => {
  const sw = await readFile("sw.js", "utf8");
  assert.match(sw, /CACHE_NAME/);
  assert.ok(sw.includes("./index.html"), "index.htmlをプリキャッシュする");
  assert.ok(sw.includes("./src/styles.css"), "styles.cssをプリキャッシュする");

  const modules = await collectModuleGraph("app.js");
  // 起点のapp.js自身も含め、依存する全モジュールが ./src/<name> として登録されていること。
  for (const name of modules) {
    assert.ok(sw.includes(`./src/${name}`), `sw.jsのプリキャッシュに ./src/${name} が必要`);
  }
});

test("sw.jsのネットワークアクセスは正準形 fetch(event.request) だけを使う", async () => {
  const sw = await readFile("sw.js", "utf8");
  const fetchCalls = sw.split("fetch(").length - 1;
  const canonicalFetchCalls = sw.split("fetch(event.request").length - 1;
  assert.ok(fetchCalls >= 1, "fetch(event.request) が少なくとも1回必要");
  assert.equal(fetchCalls, canonicalFetchCalls, "全ての fetch( は fetch(event.request の一部であること");
});

test("sw.jsは絶対URL（http/https）を含まない", async () => {
  const sw = await readFile("sw.js", "utf8");
  assert.equal(sw.includes("http://"), false);
  assert.equal(sw.includes("https://"), false);
});
