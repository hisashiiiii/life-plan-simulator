import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("利用者入力をHTML文字列として描画するAPIを使わない", async () => {
  const app = await readFile("src/app.js", "utf8");

  assert.equal(/\binnerHTML\b/.test(app), false);
  assert.equal(/\binsertAdjacentHTML\b/.test(app), false);
  assert.match(app, /createElement\("span", \{ className: "event-chip", text:/);
  assert.match(app, /textContent/);
});

test("開発サーバーが基本HTTPセキュリティヘッダーを返す設定を持つ", async () => {
  const server = await readFile("scripts/serve.js", "utf8");

  for (const header of ["Content-Security-Policy", "X-Content-Type-Options", "Referrer-Policy", "X-Frame-Options", "Permissions-Policy"]) {
    assert.match(server, new RegExp(header));
  }
});
